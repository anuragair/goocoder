import { personalProvider } from './providers.js';
import { randomUUID } from 'node:crypto';
import Handover from '../models/Handover.js';
import Organization from '../models/Organization.js';
import Repository from '../models/Repository.js';
import { membership, fail, digest } from './access.js';
import { profile } from './ingestion.service.js';
import { manifest, generate } from './grounding.js';
import QueryService from './query.service.js';

export const topics = [
  ['architecture', 'System architecture', 'Explain entry points, server, API, database, worker, dependencies and how components communicate.'],
  ['setup', 'Local setup', [
    'List prerequisites, install, configuration variable names, npm scripts, development startup and test steps.',
    'Cite declared runtime requirements from project metadata such as package.json engines or pyproject.toml requires-python.',
    'Preserve version ranges. Describe CI matrix versions only as tested versions.',
  ].join(' ')],
  ['deployment', 'Deployment and rollback', 'Describe Dockerfile, compose, production build, deploy, health checks and rollback instructions.'],
  ['workflow', 'Primary user workflow', 'Follow the main user action from UI form through route and service to persistence.'],
  ['secondary', 'Background or secondary workflow', 'Trace a different workflow such as queue, worker, webhook, notifications or authentication.'],
  ['troubleshooting', 'Troubleshooting', 'Identify error cases, logs, failure handling, retries and recovery steps.'],
];

export function releaseManifest(personal) {
  return { ...manifest(personal), profile: profile(), topicsHash: digest(JSON.stringify(topics)), dataset: 'pilot-v1' };
}

async function verify(pack, fence) {
  const [org, repo, current] = await Promise.all([
    Organization.findById(pack.organizationId).select('ownerId members'),
    Repository.exists({ _id: pack.repoId, organizationId: pack.organizationId, 'active._id': pack.snapshotId }),
    Handover.exists(fence),
  ]);
  const access = org && membership(org, pack.author);
  if (!current || !repo || !access || access.role === 'viewer' ||
      String(access._id ?? null) !== String(pack.membershipId ?? null) ||
      (access.role === 'member' && !access.repositories.some(id => id.equals(pack.repoId)))) {
    fail(409, 'Access or revision changed. Generate a new draft.');
  }
}

export async function processDraft(id) {
  const lease = randomUUID();
  const pack = await Handover.findOneAndUpdate({
    ...(id && { _id: id }),
    $or: [{ status: 'queued' }, { status: 'generating', leaseUntil: { $lt: new Date() } }],
  }, { $set: { status: 'generating', progress: 0, lease, leaseUntil: new Date(Date.now() + 180000) } },
  { new: true, sort: { createdAt: 1 } });
  if (!pack) return;
  const fence = { _id: pack._id, lease };
  const start = Date.now();
  const guard = () => verify(pack, fence);
  const sections = [];
  try {
    const config = releaseManifest(await personalProvider(pack.author));
    if (Object.keys(config).some(key => config[key] !== pack.manifest[key])) {
      fail(409, 'Generation configuration changed. Generate a new draft.');
    }
    const corpus = {};
    for (const [key, heading, query] of topics) {
      await guard();
      const sources = await QueryService.retrieve(query, pack.organizationId, [pack.snapshotId], corpus);
      const selected = await personalProvider(pack.author);
      if (selected?.provider !== (config.personal ? config.provider : undefined) ||
          (selected && selected.model !== config.model)) fail(409, 'Provider changed. Generate a new draft.');
      const section = await generate(query, sources, guard, config, undefined, selected?.key);
      sections.push({ key, heading, ...section });
      await Handover.updateOne(fence, { progress: sections.length, leaseUntil: new Date(Date.now() + 180000) });
    }
    await guard();
    await Handover.updateOne(fence, {
      $set: { sections, status: 'draft', elapsedMs: Date.now() - start },
      $unset: { lease: 1, leaseUntil: 1 },
    });
  } catch (error) {
    const failure = error.statusCode ? error.message : 'Retrieval failed. Check the active index and provider configuration.';
    await Handover.updateOne(fence, {
      $set: { status: 'failed', failure }, $unset: { lease: 1, leaseUntil: 1 },
    });
  }
}
