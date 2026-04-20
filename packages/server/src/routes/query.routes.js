import { Router } from 'express';
import authMiddleware from '../middleware/auth.js';
import { queryLimiter } from '../middleware/rateLimit.js';
import QueryService from '../services/query.service.js';

const router = Router();

router.use(authMiddleware);

/**
 * POST /api/query
 * Ask a natural language question about the codebase
 */
router.post('/', queryLimiter, async (req, res, next) => {
  try {
    const { query, repositoryIds } = req.body;

    if (!query || query.trim().length === 0) {
      return res.status(400).json({
        success: false,
        message: 'Query is required.',
      });
    }

    const result = await QueryService.ask({
      query: query.trim(),
      userId: req.userId,
      organizationId: req.organizationId,
      repositoryIds: repositoryIds || [],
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
    
    const logs = await QueryLog.find({ userId: req.userId })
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
