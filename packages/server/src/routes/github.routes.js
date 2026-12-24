import { Router } from 'express';
import { createHmac, timingSafeEqual } from 'node:crypto';
import auth, { allow } from '../middleware/auth.js';
import { route, fail, secret, digest } from '../services/access.js';
import { configured, githubApp } from '../services/githubApp.js';
import { runIndex } from '../services/hosted.js';
import { schedule, disconnect } from '../services/revisions.js';
import Installation from '../models/Installation.js';
import Session from '../models/Session.js';
import Repository from '../models/Repository.js';

const router = Router();
router.use(auth, allow('owner', 'admin'));
router.get('/', route(async (req, res) => {
  const installations = await Installation.find({ organizationId: req.organizationId }).select('account');
  res.json({ configured: configured(), installations });
}));

router.get('/:id/repositories', route(async (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isSafeInteger(id) || !await Installation.exists({ _id: id, organizationId: req.organizationId })) {
    fail(404, 'Installation unavailable.');
  }
  const items = await githubApp.repositories(id);
  res.json(items.filter(item => !item.private || process.env.ALLOW_PRIVATE_INDEXING === 'true')
    .map(item => ({ id: item.id, name: item.full_name, private: item.private })));
}));

router.use(allow('owner'));
router.post('/start', route(async (req, res) => {
  if (!configured()) fail(503, 'GitHub App is not configured.');
  const state = secret();
  await Session.updateOne({ digest: req.session.digest }, {
    githubState: digest(state), githubUntil: new Date(Date.now() + 600000),
  });
  res.json({ url: 'https://github.com/apps/' + process.env.GITHUB_APP_SLUG + '/installations/new?state=' + state });
}));

router.post('/callback', route(async (req, res) => {
  const { state, code, installationId } = req.body;
  if (!Number.isSafeInteger(installationId) || typeof code !== 'string' || typeof state !== 'string') {
    fail(400, 'GitHub authorization incomplete.');
  }
  const result = await Session.updateOne({
    digest: req.session.digest, githubState: digest(state), githubUntil: { $gt: new Date() },
  }, { $unset: { githubState: 1, githubUntil: 1 } });
  if (!result.modifiedCount) fail(403, 'Authorization expired. Restart installation.');
  const account = await githubApp.authorize(code, installationId);
  await Installation.updateOne({ _id: installationId, organizationId: req.organizationId },
    { $set: { account } }, { upsert: true });
  res.sendStatus(204);
}));

async function revoke(installationId, organizationId) {
  const scope = { installationId, organizationId };
  await Installation.deleteOne({ _id: installationId, organizationId });
  for (const repo of await Repository.find(scope).select('_id')) {
    await disconnect({ ...scope, _id: repo.id });
  }
}

router.delete('/:id', route(async (req, res) => {
  await revoke(Number(req.params.id), req.organizationId);
  res.sendStatus(204);
}));

export const webhook = route(async (req, res) => {
  const key = process.env.GITHUB_WEBHOOK_SECRET;
  if (!key || !Buffer.isBuffer(req.body)) fail(403, 'Webhook unavailable.');
  const expected = Buffer.from('sha256=' + createHmac('sha256', key).update(req.body).digest('hex'));
  const received = Buffer.from(req.get('x-hub-signature-256') || '');
  if (received.length !== expected.length || !timingSafeEqual(received, expected)) fail(401, 'Invalid signature.');
  const delivery = req.get('x-github-delivery');
  if (!delivery || delivery.length > 100) fail(400, 'Invalid delivery ID.');
  const event = req.get('x-github-event');
  const payload = JSON.parse(req.body.toString());
  const installationId = payload.installation?.id;
  if (!Number.isSafeInteger(installationId)) return res.sendStatus(204);
  const installation = await Installation.findById(installationId);
  if (!installation) return res.sendStatus(204);
  const scope = { installationId, organizationId: installation.organizationId };
  if (event === 'installation' && ['deleted', 'suspend'].includes(payload.action)) {
    await revoke(installationId, installation.organizationId);
  } else if (event === 'installation_repositories') {
    for (const item of payload.repositories_removed || []) await disconnect({ ...scope, githubId: item.id });
  } else if (event === 'repository' && ['deleted', 'transferred', 'privatized'].includes(payload.action)) {
    await disconnect({ ...scope, githubId: payload.repository.id });
  } else if (event === 'push' && payload.ref === 'refs/heads/' + payload.repository.default_branch) {
    runIndex(await schedule({ ...scope, githubId: payload.repository.id }, 'github-' + delivery));
  }
  res.sendStatus(204);
});

export default router;
