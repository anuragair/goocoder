import { randomUUID } from 'node:crypto';
import { Types } from 'mongoose';
import GitHubService from './github.service.js';
import { githubApp } from './githubApp.js';
import EmbeddingService from './embedding.service.js';
import Repository from '../models/Repository.js';
import CodeChunk from '../models/CodeChunk.js';
import env from '../config/env.js';
import { split } from './sourceParser.js';
import { disconnect } from './revisions.js';

export function profile() {
  if (EmbeddingService.local) return 'local-hash/768/lezer-v1';
  const model = env.EMBEDDING_MODEL || (env.AI_PROVIDER === 'openai' ? 'text-embedding-3-small' : 'gemini-embedding-001');
  return [env.AI_PROVIDER, model, EmbeddingService.getDimensions(), 'lezer-v1'].join('/');
}

const sensitivePath = /(^|\/)(\.env.*|\.npmrc|\.netrc|\.ssh|credentials[^/]*|secrets?[^/]*|id_rsa|.*\.(pem|p12|key|pfx))($|\/)/i;
const sensitiveText = /-----BEGIN [A-Z ]*PRIVATE KEY-----|github_pat_\w+|gh[pousr]_\w{20,}|AKIA[A-Z0-9]{16}|(?:password|secret|api[_-]?key|token)["']?\s*[:=]\s*["']?[^\s"']{8,}/i;

function exclusion(file) {
  if (sensitivePath.test(file.path)) return 'sensitive';
  if (!GitHubService.shouldProcessFile(file.path) || file.mode === '120000') return 'excluded';
  if (file.size > 256000) return 'oversized';
}

function validVector(vector) {
  return vector?.length === EmbeddingService.getDimensions() &&
    vector.every(Number.isFinite) && vector.some(value => value !== 0);
}

async function embed(chunks, guard) {
  for (let start = 0; start < chunks.length; start += 12) {
    await guard();
    const batch = chunks.slice(start, start + 12);
    const vectors = await EmbeddingService.embedBatch(batch.map(chunk => chunk.filePath + '\n' + chunk.content));
    if (vectors.length !== batch.length || !vectors.every(validVector)) throw new Error('Invalid embeddings');
    batch.forEach((chunk, index) => { chunk.embedding = vectors[index]; });
  }
}

export default class IngestionService {
  static async ingestRepository(repositoryId, generation) {
    const lease = randomUUID();
    const claim = { _id: repositoryId };
    if (generation !== undefined) {
      Object.assign(claim, { generation, ingestionStatus: 'pending' });
    } else {
      claim.ingestionStatus = { $ne: 'in_progress' };
    }
    const repo = await Repository.findOneAndUpdate(claim, {
      $set: { lease, leaseUntil: new Date(Date.now() + 180000), ingestionStatus: 'in_progress' },
      $inc: { attempts: 1 },
    }, { new: true });
    if (!repo) return { superseded: true };

    const fence = { _id: repo._id, lease };
    const snapshotId = new Types.ObjectId();
    const scope = { organizationId: repo.organizationId, repositoryId: repo._id };
    const progress = { skipped: 0, reused: 0, processedFiles: 0, totalChunks: 0, exclusions: {}, errors: [] };
    function skip(reason) {
      progress.skipped++;
      progress.exclusions[reason] = (progress.exclusions[reason] || 0) + 1;
    }
    async function guard() {
      const result = await Repository.updateOne(fence, {
        leaseUntil: new Date(Date.now() + 180000), ingestionProgress: progress,
      });
      if (!result.matchedCount) throw new Error('Superseded');
    }

    let failure = 'GitHub access failed. Check installation permissions and retry.';
    try {
      const github = await githubApp.source(repo);
      const info = await github.getRepoInfo(repo.owner, repo.name, repo.githubId);
      if ((repo.githubId && repo.githubId !== info.id) ||
          (info.private && (!repo.installationId || process.env.ALLOW_PRIVATE_INDEXING !== 'true'))) {
        await disconnect(fence);
        return { revoked: true };
      }
      const [owner, name] = info.fullName.split('/');
      const tree = await github.getRepoTree(owner, name, info.defaultBranch);
      const currentProfile = profile();
      const previous = repo.active?.profile === currentProfile ? repo.active : null;
      progress.commit = tree.sha;
      progress.totalFiles = tree.files.length;
      const metadata = {
        githubId: info.id, owner, name, fullName: info.fullName, url: info.url,
        defaultBranch: info.defaultBranch, description: info.description,
      };
      if (previous?.commit === tree.sha) {
        await Repository.updateOne(fence, {
          $set: { ...metadata, ingestionStatus: 'completed', lastSyncedAt: new Date(),
            ingestionProgress: { ...progress, processedFiles: tree.files.length, totalChunks: previous.chunks,
              reused: previous.files, skipped: previous.skipped } },
          $unset: { lease: 1, leaseUntil: 1 },
        });
        return { totalChunks: previous.chunks, processedFiles: previous.files };
      }

      failure = 'Repository exceeds the pilot file or size budget.';
      const eligible = tree.files.filter(file => !exclusion(file));
      if (env.hosted && (eligible.length > 150 || eligible.reduce((n, f) => n + f.size, 0) > 1500000)) {
        failure = 'Choose a smaller repository with up to 150 eligible files and 1.5 MB of source.';
        throw Error(failure);
      }
      if (eligible.length > 1000 || eligible.reduce((sum, file) => sum + file.size, 0) > 10000000) {
        throw new Error(failure);
      }
      const languages = new Set();
      for (const file of tree.files) {
        progress.processedFiles++;
        const reason = exclusion(file);
        if (reason) {
          skip(reason);
          continue;
        }
        await guard();
        let chunks = previous ? await CodeChunk.find({
          ...scope, snapshotId: previous._id, filePath: file.path, blobSha: file.sha,
        }).select('+embedding -_id -createdAt -updatedAt').lean() : [];
        if (chunks.length && chunks.every(chunk => validVector(chunk.embedding))) {
          progress.reused++;
        } else {
          failure = 'A source file could not be read.';
          const content = await github.getFileContent(owner, name, file.sha, tree.sha, file.path);
          if (typeof content !== 'string') throw new Error(failure);
          if (!content.trim() || /[\x00\uFFFD]/.test(content) || /[^\n]{2400}/.test(content)) {
            skip('emptyOrBinaryOrMinified');
            continue;
          }
          if (sensitiveText.test(content)) {
            skip('sensitive');
            continue;
          }
          failure = 'Source parsing failed.';
          chunks = split(content, file);
          if (chunks.length + progress.totalChunks > (env.hosted ? 600 : 8000)) {
            failure = 'Repository exceeds the chunk limit. Choose a smaller repository.';
            throw new Error(failure);
          }
          failure = 'Embedding failed. Check provider access, model and dimensions.';
          await embed(chunks, guard);
        }
        languages.add(chunks[0].language);
        failure = 'Snapshot storage failed.';
        await CodeChunk.insertMany(chunks.map(chunk => ({ ...chunk, ...scope, snapshotId, commit: tree.sha })));
        progress.totalChunks += chunks.length;
      }
      await guard();
      failure = 'Snapshot coverage check failed. No searchable files or incomplete index.';
      if (!progress.totalChunks || await CodeChunk.countDocuments({ ...scope, snapshotId }) !== progress.totalChunks) {
        throw new Error(failure);
      }
      if (process.env.ATLAS_VECTOR_INDEX === 'true') {
        failure = 'Atlas index is not yet searchable.';
        const sample = await CodeChunk.findOne({ snapshotId }).select('+embedding');
        const results = await CodeChunk.aggregate([{ $vectorSearch: {
          index: 'vector_index', path: 'embedding', queryVector: sample.embedding,
          numCandidates: 10, limit: 1, filter: { snapshotId },
        } }]);
        if (!results.length) throw new Error(failure);
        const lexical = await CodeChunk.aggregate([
          { $search: { index: 'source_index', equals: { path: 'snapshotId', value: snapshotId } } },
          { $limit: 1 },
        ]);
        if (!lexical.length) throw new Error(failure);
      }
      const active = {
        _id: snapshotId, commit: tree.sha, profile: currentProfile, branch: info.defaultBranch,
        publishedAt: new Date(), chunks: progress.totalChunks, files: tree.files.length - progress.skipped,
        reused: progress.reused, skipped: progress.skipped,
      };
      failure = 'Snapshot publication failed.';
      const published = await Repository.updateOne(fence, {
        $set: { ...metadata, active, ingestionStatus: 'completed', ingestionProgress: progress,
          languages: [...languages], fileCount: active.files, lastSyncedAt: active.publishedAt },
        $unset: { lease: 1, leaseUntil: 1 },
        $push: { history: { $each: [active], $slice: -10 } },
      });
      if (!published.matchedCount) throw new Error('Superseded');
      return { totalChunks: active.chunks, processedFiles: active.files };
    } catch (error) {
      const retry = !env.hosted && generation !== undefined && repo.attempts < 3;
      const result = await Repository.updateOne(fence, {
        $set: { ingestionStatus: retry ? 'pending' : 'failed',
          nextAttempt: new Date(Date.now() + 5000 * 2 ** repo.attempts),
          ingestionProgress: { ...progress, errors: [failure] } },
        $unset: { lease: 1, leaseUntil: 1 },
      });
      if (!await Repository.exists({ _id: repositoryId, 'active._id': snapshotId })) {
        await CodeChunk.deleteMany({ ...scope, snapshotId });
      }
      if (!result.matchedCount) return { superseded: true };
      throw new Error(failure, { cause: error });
    }
  }
}
