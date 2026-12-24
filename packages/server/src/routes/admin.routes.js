import { Router } from 'express';
import authMiddleware, { allow } from '../middleware/auth.js';
import Repository from '../models/Repository.js';

import QueryLog from '../models/QueryLog.js';


const router = Router();

router.use(authMiddleware, allow('owner', 'admin'));

/**
 * GET /api/admin/stats
 * Get dashboard statistics for the organization
 */
router.get('/stats', async (req, res, next) => {
  try {
    const orgId = req.organizationId;

    const [repoCount, chunkCount, queryCount, recentQueries, members] = await Promise.all([
      Repository.countDocuments({ organizationId: orgId }),
      Repository.aggregate([
        { $match: { organizationId: orgId } },
        { $group: { _id: null, count: { $sum: '$active.chunks' } } },
      ]).then(rows => rows[0]?.count || 0),
      QueryLog.countDocuments({ organizationId: orgId }),
      QueryLog.find({ organizationId: orgId, userId: req.userId }).select('userId query createdAt latencyMs')
        .sort({ createdAt: -1 })
        .limit(10)
        .populate('userId', 'name email avatar'),
      req.workspace.members.length + 1,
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
