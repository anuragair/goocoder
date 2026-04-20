import { Router } from 'express';
import { Queue } from 'bullmq';
import authMiddleware from '../middleware/auth.js';
import Repository from '../models/Repository.js';
import Organization from '../models/Organization.js';
import CodeChunk from '../models/CodeChunk.js';
import IngestionService from '../services/ingestion.service.js';
import getRedis from '../config/redis.js';

const router = Router();

// All repo routes require authentication
router.use(authMiddleware);

/**
 * GET /api/repos
 * List all repositories for the user's organization
 */
router.get('/', async (req, res, next) => {
  try {
    const repos = await Repository.find({ organizationId: req.organizationId })
      .sort({ updatedAt: -1 });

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
router.post('/', async (req, res, next) => {
  try {
    const { repoUrl, githubToken } = req.body;

    if (!repoUrl) {
      return res.status(400).json({
        success: false,
        message: 'Repository URL is required.',
      });
    }

    // Parse GitHub URL: https://github.com/owner/repo
    const urlMatch = repoUrl.match(/(?:https?:\/\/)(?:www\.)?github\.com\/([^/]+)\/([^/\s.]+)/);
    if (!urlMatch) {
      return res.status(400).json({
        success: false,
        message: 'Invalid GitHub repository URL.',
      });
    }

    const [, owner, name] = urlMatch;
    const cleanName = name.replace(/\.git$/, '');

    // Check if repo already connected
    const existing = await Repository.findOne({
      organizationId: req.organizationId,
      fullName: `${owner}/${cleanName}`,
    });
    if (existing) {
      return res.status(409).json({
        success: false,
        message: 'Repository is already connected.',
      });
    }

    // Optionally save org-level GitHub token
    if (githubToken) {
      await Organization.findByIdAndUpdate(req.organizationId, {
        githubToken,
      });
    }

    // Create repository record
    const repo = await Repository.create({
      organizationId: req.organizationId,
      name: cleanName,
      fullName: `${owner}/${cleanName}`,
      owner,
      url: repoUrl,
      ingestionStatus: 'pending',
    });

    // Queue ingestion job
    const redisConn = getRedis();
    if (redisConn) {
      try {
        const queue = new Queue('repo-ingestion', { connection: redisConn });
        await queue.add('ingest', { repositoryId: repo._id.toString() }, {
          attempts: 3,
          backoff: { type: 'exponential', delay: 5000 },
        });
      } catch (queueErr) {
        console.warn('⚠️  BullMQ unavailable, running ingestion synchronously');
        IngestionService.ingestRepository(repo._id).catch(console.error);
      }
    } else {
      // No Redis — run sync (fire-and-forget)
      console.log('📦 Running ingestion synchronously (no Redis)');
      IngestionService.ingestRepository(repo._id).catch(console.error);
    }

    res.status(201).json({
      success: true,
      data: { repo },
    });
  } catch (error) {
    next(error);
  }
});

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
    const chunkCount = await CodeChunk.countDocuments({ repositoryId: repo._id });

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
router.post('/:id/sync', async (req, res, next) => {
  try {
    const repo = await Repository.findOneAndUpdate(
      { _id: req.params.id, organizationId: req.organizationId },
      {
        ingestionStatus: 'pending',
        ingestionProgress: { totalFiles: 0, processedFiles: 0, totalChunks: 0, errors: [] },
      },
      { new: true }
    );

    if (!repo) {
      return res.status(404).json({
        success: false,
        message: 'Repository not found.',
      });
    }

    // Queue re-ingestion
    const redisConn = getRedis();
    if (redisConn) {
      try {
        const queue = new Queue('repo-ingestion', { connection: redisConn });
        await queue.add('ingest', { repositoryId: repo._id.toString() }, {
          attempts: 3,
          backoff: { type: 'exponential', delay: 5000 },
        });
      } catch (queueErr) {
        console.warn('⚠️  BullMQ unavailable, running sync synchronously');
        IngestionService.ingestRepository(repo._id).catch(console.error);
      }
    } else {
      console.log('📦 Running sync ingestion synchronously (no Redis)');
      IngestionService.ingestRepository(repo._id).catch(console.error);
    }

    res.status(200).json({
      success: true,
      data: { repo },
      message: 'Re-sync queued.',
    });
  } catch (error) {
    next(error);
  }
});

/**
 * DELETE /api/repos/:id
 * Remove a repository and its chunks
 */
router.delete('/:id', async (req, res, next) => {
  try {
    const repo = await Repository.findOneAndDelete({
      _id: req.params.id,
      organizationId: req.organizationId,
    });

    if (!repo) {
      return res.status(404).json({
        success: false,
        message: 'Repository not found.',
      });
    }

    // Delete all chunks for this repo
    await CodeChunk.deleteMany({ repositoryId: repo._id });

    res.status(200).json({
      success: true,
      message: 'Repository and all associated data deleted.',
    });
  } catch (error) {
    next(error);
  }
});

export default router;
