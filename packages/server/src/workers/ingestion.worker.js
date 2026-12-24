import { Worker } from 'bullmq';
import getRedis from '../config/redis.js';
import connectDB from '../config/db.js';
import IngestionService from '../services/ingestion.service.js';

/**
 * BullMQ worker that processes repository ingestion jobs in the background.
 * 
 * Usage: Run as a separate process or imported by the main server.
 * Job data: { repositoryId: string }
 */

let worker = null;

export function startIngestionWorker() {
  const connection = getRedis('worker');

  if (!connection) {
    throw new Error('REDIS_URL is required to start the ingestion worker.');
  }

  worker = new Worker(
    'repo-ingestion',
    async (job) => {
      const { repositoryId, generation } = job.data;
      if (!generation) return { superseded: true };
      console.log(`🔧 Worker processing job ${job.id} for repo ${repositoryId}`);

      try {
        await job.updateProgress(0);

        const result = await IngestionService.ingestRepository(repositoryId, generation);

        await job.updateProgress(100);
        console.log(`✅ Worker completed job ${job.id}: ${result.totalChunks} chunks`);

        return result;
      } catch (error) {
        console.error(`❌ Worker job ${job.id} failed:`, error.message);
        throw error;
      }
    },
    {
      connection,
      concurrency: 2, // Process 2 repos at a time
      limiter: {
        max: 5,
        duration: 60000, // Max 5 jobs per minute
      },
    }
  );

  worker.on('completed', (job, result) => {
    console.log(`✅ Ingestion job ${job.id} completed:`, result);
  });

  worker.on('failed', (job, error) => {
    console.error(`❌ Ingestion job ${job?.id} failed:`, error.message);
  });

  worker.on('error', (error) => {
    console.error('Worker error:', error.message);
  });

  console.log('🔧 Ingestion worker started');

  return worker;
}

export async function stopIngestionWorker() {
  if (worker) {
    await worker.close();
    worker = null;
    console.log('🔧 Ingestion worker stopped');
  }
}
