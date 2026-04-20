import { Router } from 'express';
import authMiddleware from '../middleware/auth.js';
import Repository from '../models/Repository.js';
import CodeChunk from '../models/CodeChunk.js';
import QueryLog from '../models/QueryLog.js';
import User from '../models/User.js';

const router = Router();

router.use(authMiddleware);

/**
 * GET /api/admin/stats
 * Get dashboard statistics for the organization
 */
router.get('/stats', async (req, res, next) => {
  try {
    const orgId = req.organizationId;

    const [repoCount, chunkCount, queryCount, recentQueries, members] = await Promise.all([
      Repository.countDocuments({ organizationId: orgId }),
      CodeChunk.countDocuments({ organizationId: orgId }),
      QueryLog.countDocuments({ organizationId: orgId }),
      QueryLog.find({ organizationId: orgId })
        .sort({ createdAt: -1 })
        .limit(10)
        .populate('userId', 'name email avatar'),
      User.countDocuments({ organizationId: orgId }),
    ]);

    // Queries this week
    const weekAgo = new Date();
    weekAgo.setDate(weekAgo.getDate() - 7);
    const weeklyQueries = await QueryLog.countDocuments({
      organizationId: orgId,
      createdAt: { $gte: weekAgo },
    });

    res.status(200).json({
      success: true,
      data: {
        stats: {
          totalRepos: repoCount,
          totalChunks: chunkCount,
          totalQueries: queryCount,
          weeklyQueries,
          teamMembers: members,
        },
        recentQueries,
      },
    });
  } catch (error) {
    next(error);
  }
});

export default router;
