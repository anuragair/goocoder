import { Router } from 'express';
import Repository from '../models/Repository.js';
import { validId, fail } from '../services/access.js';
import authMiddleware, { allow, recheckAccess } from '../middleware/auth.js';
import { queryLimiter } from '../middleware/rateLimit.js';
import QueryService from '../services/query.service.js';

const router = Router();

router.use(authMiddleware, allow('owner', 'admin', 'member'));

async function scopedRepositories(req, requested = []) {
  if (!Array.isArray(requested) || !requested.every(validId)) fail(400, 'Invalid repository selection.');
  const allowed = await Repository.find({ organizationId: req.organizationId, ...req.repoFilter }).distinct('_id');
  const selected = requested.length ? allowed.filter(id => requested.some(value => id.equals(value))) : allowed;
  if (requested.length && selected.length !== requested.length) fail(404, 'Repository unavailable.');
  return selected;
}

/**
 * POST /api/query
 * Ask a natural language question about the codebase
 */
router.post('/', queryLimiter, async (req, res, next) => {
  try {
    const { query, repositoryIds } = req.body;

    if (typeof query !== 'string' || query.trim().length === 0 || query.length > 2000) {
      return res.status(400).json({
        success: false,
        message: 'Enter a question of up to 2,000 characters.',
      });
    }

    const selected = await scopedRepositories(req, repositoryIds);
    if (!selected.length) fail(403, 'Ask the workspace owner for repository access.');
    const result = await QueryService.ask({
      query: query.trim(),
      userId: req.userId,
      organizationId: req.organizationId,
      repositoryIds: selected,
      checkAccess: async () => {
        await recheckAccess(req);
        await scopedRepositories(req, selected.map(String));
      },
    });

    res.status(200).json({
      success: true,
      data: result,
    });
  } catch (error) {
    next(error);
  }
});

/**
 * GET /api/query/history
 * Get query history for the user
 */
router.get('/history', async (req, res, next) => {
  try {
    const { default: QueryLog } = await import('../models/QueryLog.js');
    
    const allowed = await scopedRepositories(req);
    const logs = await QueryLog.find({
      userId: req.userId, organizationId: req.organizationId,
      'repositoryIds.0': { $exists: true },
      repositoryIds: { $not: { $elemMatch: { $nin: allowed } } },
    })
      .sort({ createdAt: -1 })
      .limit(50)
      .select('-response');

    res.status(200).json({
      success: true,
      data: { logs },
    });
  } catch (error) {
    next(error);
  }
});

export default router;
