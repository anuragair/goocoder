import app from './app.js';
import { migrateAccess } from './services/access.js';
import env from './config/env.js';
import connectDB, { closeDB } from './config/db.js';
import { closeRedis } from './config/redis.js';
import { closeIngestionQueue } from './services/ingestionQueue.service.js';
// ─── Start Server ────────────────────────────────────
const start = async () => {
  await connectDB();
  await migrateAccess();

  const server = app.listen(env.PORT, process.env.BIND_HOST, () => {
    console.log(`
╔══════════════════════════════════════════╗
║         🧠 RepoBrain API Server         ║
║──────────────────────────────────────────║
║  Port:        ${String(env.PORT).padEnd(27)}║
║  Environment: ${env.NODE_ENV.padEnd(27)}║
║  MongoDB:     Connected                 ║
╚══════════════════════════════════════════╝
    `);
  });

  const shutdown = async () => {
    await new Promise((resolve, reject) => {
      server.close((error) => error ? reject(error) : resolve());
    });
    await closeIngestionQueue();
    closeRedis();
    await closeDB();
  };

  for (const signal of ['SIGINT', 'SIGTERM']) {
    process.once(signal, () => {
      shutdown().catch((error) => {
        console.error('❌ API shutdown failed:', error);
        process.exitCode = 1;
      });
    });
  }
};

start().catch((err) => {
  console.error('❌ Failed to start server:', err);
  process.exit(1);
});

export default app;
