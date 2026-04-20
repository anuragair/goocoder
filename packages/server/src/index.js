import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import morgan from 'morgan';

import env from './config/env.js';
import connectDB from './config/db.js';
import errorHandler from './middleware/errorHandler.js';
import { apiLimiter } from './middleware/rateLimit.js';

// Route imports
import authRoutes from './routes/auth.routes.js';
import repoRoutes from './routes/repo.routes.js';
import queryRoutes from './routes/query.routes.js';
import adminRoutes from './routes/admin.routes.js';

const app = express();

// ─── Middleware ──────────────────────────────────────
app.use(helmet());
app.use(cors({
  origin: env.NODE_ENV === 'production'
    ? 'https://repobrain.io'
    : ['http://localhost:5173', 'http://localhost:3000'],
  credentials: true,
}));
app.use(express.json({ limit: '10mb' }));
app.use(express.urlencoded({ extended: true }));
app.use(morgan(env.NODE_ENV === 'production' ? 'combined' : 'dev'));
app.use('/api', apiLimiter);

// ─── Routes ──────────────────────────────────────────
app.use('/api/auth', authRoutes);
app.use('/api/repos', repoRoutes);
app.use('/api/query', queryRoutes);
app.use('/api/admin', adminRoutes);

// Health check
app.get('/api/health', (_req, res) => {
  res.status(200).json({
    success: true,
    message: 'RepoBrain API is running',
    environment: env.NODE_ENV,
    timestamp: new Date().toISOString(),
  });
});

// 404 handler
app.use((_req, res) => {
  res.status(404).json({
    success: false,
    message: 'Route not found.',
  });
});

// Error handler (must be last)
app.use(errorHandler);

// ─── Start Server ────────────────────────────────────
const start = async () => {
  await connectDB();

  // Start background ingestion worker
  try {
    const { startIngestionWorker } = await import('./workers/ingestion.worker.js');
    startIngestionWorker();
  } catch (err) {
    console.warn('⚠️  Could not start ingestion worker (Redis may be unavailable):', err.message);
  }

  app.listen(env.PORT, () => {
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
};

start().catch((err) => {
  console.error('❌ Failed to start server:', err);
  process.exit(1);
});

export default app;
