import { processDraft } from './services/documentation.js';
import connectDB, { closeDB } from './config/db.js';
import getRedis, { closeRedis } from './config/redis.js';
import { startIngestionWorker, stopIngestionWorker } from './workers/ingestion.worker.js';

import { dispatch, cleanSnapshots, closeIngestionQueue } from './services/ingestionQueue.service.js';

let draftTimer;
let generating;
let timer;
let cleanupTimer;
let isShuttingDown = false;

const shutdown = async () => {
  if (isShuttingDown) return;
  isShuttingDown = true;

  clearInterval(draftTimer);
  await generating;
  clearInterval(timer);
  clearInterval(cleanupTimer);
  await stopIngestionWorker();
  await closeIngestionQueue();
  closeRedis();
  await closeDB();
};

for (const signal of ['SIGINT', 'SIGTERM']) {
  process.once(signal, () => {
    shutdown().catch((error) => {
      console.error('❌ Worker shutdown failed:', error);
      process.exitCode = 1;
    });
  });
}

const start = async () => {
  await connectDB();
  if (!getRedis('worker')) {
    throw new Error('REDIS_URL is required to start the ingestion worker.');
  }
  startIngestionWorker();
  draftTimer = setInterval(() => {
    if (generating || isShuttingDown) return;
    generating = processDraft().catch(() => console.error('Draft worker unavailable.'))
      .finally(() => { generating = null; });
  }, 2000);
  const poll = () => dispatch().catch(() => console.error('Index dispatch failed. Retrying.'));
  const clean = () => cleanSnapshots().catch(() => console.error('Snapshot cleanup failed.'));
  timer = setInterval(poll, 3000);
  cleanupTimer = setInterval(clean, 3600000);
  poll();
  clean();
};

start().catch((error) => {
  console.error('❌ Failed to start ingestion worker:', error);
  process.exitCode = 1;
});
