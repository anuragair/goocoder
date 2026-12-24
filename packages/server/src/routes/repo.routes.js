import { runIndex } from '../services/hosted.js';
import env from '../config/env.js';
import { Router } from 'express';
import authMiddleware, { allow } from '../middleware/auth.js';
import Repository from '../models/Repository.js';
import Installation from '../models/Installation.js';
import { route, fail, validId, digest } from '../services/access.js';
import { githubApp } from '../services/githubApp.js';
import { disconnect, schedule } from '../services/revisions.js';



const router = Router();

// All repo routes require authentication
router.use(authMiddleware);
const manage = allow('owner', 'admin');
router.param('id', (req, res, next, id) => {
  if (!/^[a-f0-9]{24}$/i.test(id) ||
      (req.repoFilter._id && !req.access.repositories.some(repo => repo.equals(id)))) {
    return res.status(404).json({ message: 'Repository not found.' });
  }
  next();
});

/**
 * GET /api/repos
 * List all repositories for the user's organization
 */
router.get('/', async (req, res, next) => {
  try {
    const repos = await Repository.find({ ...req.repoFilter, organizationId: req.organizationId })
      .sort({ updatedAt: -1 });

    repos.forEach(runIndex);
    res.status(200).json({
      success: true,
      data: { repos, count: repos.length },
    });
  } catch (error) {
    next(error);
  }
});

/**
 * POST /api/repos
 * Connect a new repository for ingestion
 */
router.post('/', manage, route(async (req, res) => {
  const { installationId, repoUrl } = req.body;
  const githubId = req.body.githubId ?? req.body.providerRepoId;
  const organizationId = req.organizationId;
  let fields;
  if (installationId || githubId) {
    if (!Number.isSafeInteger(installationId) || !Number.isSafeInteger(githubId) ||
        !await Installation.exists({ _id: installationId, organizationId })) fail(404, 'Installation unavailable.');
    const items = await githubApp.repositories(installationId);
    const item = items.find(repository => repository.id === githubId);
    if (!item || (item.private && process.env.ALLOW_PRIVATE_INDEXING !== 'true')) fail(403, 'Repository unavailable.');
    fields = { installationId, githubId, owner: item.owner.login, name: item.name,
      fullName: item.full_name, url: item.html_url, defaultBranch: item.default_branch };
  } else {
    if (req.body.githubToken) fail(400, 'Connect private repositories through the GitHub App.');
    const match = typeof repoUrl === 'string' &&
      /^https:\/\/(?:www\.)?github\.com\/([\w-]+)\/([\w.-]+?)(?:\.git)?\/?$/i.exec(repoUrl.trim());
    if (!match || /^\.+$/.test(match[2])) fail(400, 'Invalid GitHub repository URL.');
    const [, owner, name] = match;
    fields = { owner, name, fullName: owner + '/' + name, url: repoUrl.trim() };
  }
  if (await Repository.exists({ organizationId, fullName: fields.fullName })) fail(409, 'Repository already connected.');
  if (env.hosted && await Repository.countDocuments({ organizationId }) >= 5) fail(409, 'Disconnect a repository before adding another. Limit 5.');
  const repo = await Repository.create({ organizationId, ...fields });
  if (installationId && !await Installation.exists({ _id: installationId, organizationId })) {
    await disconnect({ _id: repo.id });
    fail(409, 'Installation disconnected.');
  }
  runIndex(repo);
  res.status(201).json({ success: true, data: { repo, repositoryId: repo.id, runId: repo.runId } });
}));

/**
 * GET /api/repos/:id
 * Get single repository details
 */
router.get('/:id', async (req, res, next) => {
  try {
    const repo = await Repository.findOne({
      _id: req.params.id,
      organizationId: req.organizationId,
    });

    if (!repo) {
      return res.status(404).json({
        success: false,
        message: 'Repository not found.',
      });
    }

    // Get chunk count
    const chunkCount = repo.active?.chunks || 0;

    res.status(200).json({
      success: true,
      data: { repo, chunkCount },
    });
  } catch (error) {
    next(error);
  }
});

/**
 * POST /api/repos/:id/sync
 * Trigger re-sync / re-ingestion of a repository
 */
router.post('/:id/index-runs', manage, route(async (req, res) => {
  const filter = { organizationId: req.organizationId, _id: req.params.id };
  const key = req.get('Idempotency-Key');
  if (Object.keys(req.body || {}).length) fail(400, 'Index runs use the default branch. Send an empty object.');
  const delivery = key && 'request-' + digest(req.user.id + '/' + key);
  const repo = await schedule(filter, delivery);
  if (!repo) fail(404, 'Repository unavailable.');
  runIndex(repo);
  res.status(202).json({ data: { runId: repo.runId, repositoryId: repo.id } });
}));

export const readRun = [authMiddleware, route(async (req, res) => {
  const id = req.params.runId;
  const repo = validId(id) && await Repository.findOne({
    $or: [{ runId: id }, { 'receipts.runId': id }],
    organizationId: req.organizationId, ...req.repoFilter,
  });
  if (!repo) fail(404, 'Run unavailable or superseded.');
  if (!repo.runId.equals(id)) return res.json({ data: { runId: id, repositoryId: repo.id, phase: 'superseded' } });
  res.json({ data: {
    runId: repo.runId, repositoryId: repo.id, phase: repo.ingestionStatus,
    attempts: repo.attempts || 0, progress: repo.ingestionProgress,
    active: repo.active, retryable: repo.ingestionStatus === 'failed',
  } });
})];

router.post('/:id/sync', manage, route(async (req, res) => {
  const repo = await schedule({ _id: req.params.id, organizationId: req.organizationId });
  if (!repo) fail(404, 'Repository unavailable.');
  runIndex(repo);
  res.json({ success: true, data: { repo }, message: 'Sync scheduled.' });
}));

router.delete('/:id', manage, route(async (req, res) => {
  const removed = await disconnect({ _id: req.params.id, organizationId: req.organizationId });
  if (!removed) fail(404, 'Repository unavailable.');
  res.json({ success: true, message: 'Repository deleted.' });
}));

export default router;
