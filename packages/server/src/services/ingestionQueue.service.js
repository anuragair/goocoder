import { Queue } from 'bullmq';
import getRedis from '../config/redis.js';
import Repository from '../models/Repository.js';
import CodeChunk from '../models/CodeChunk.js';

let queue;
let dispatching;

// The pending repository generation is the durable outbox. Redis can be rebuilt.
export async function dispatch() {
  if (dispatching) return dispatching;
  dispatching = dispatchPending().finally(() => { dispatching = null; });
  return dispatching;
}

async function dispatchPending() {
  const now = new Date();
  await Repository.updateMany({ ingestionStatus: 'in_progress', leaseUntil: { $lt: now } }, {
    $set: { ingestionStatus: 'pending', nextAttempt: now },
    $unset: { lease: 1, leaseUntil: 1 }, $inc: { generation: 1 },
  });
  const pending = await Repository.find({
    ingestionStatus: 'pending', generation: { $exists: true },
    $or: [{ nextAttempt: { $lte: now } }, { nextAttempt: null }],
  }).select('generation attempts').sort({ updatedAt: 1 }).limit(100);
  if (!pending.length) return;
  queue ??= new Queue('repo-ingestion', { connection: getRedis('producer') });
  for (const repo of pending) {
    const jobId = [repo.id, repo.generation, repo.attempts || 0].join('-');
    await queue.add('ingest', { repositoryId: repo.id, generation: repo.generation }, {
      jobId, removeOnComplete: true, removeOnFail: true,
    });
  }
}

export async function cleanSnapshots() {
  const cutoff = new Date(Date.now() - 7 * 86400000);
  const ids = await CodeChunk.distinct('snapshotId', { createdAt: { $lt: cutoff } });
  for (const snapshotId of ids) {
    if (!await Repository.exists({ 'active._id': snapshotId })) {
      await CodeChunk.deleteMany({ snapshotId });
    }
  }
}

export async function closeIngestionQueue() {
  await queue?.close();
  queue = null;
}
