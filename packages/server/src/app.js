import deliveries from './routes/deliveries.routes.js';
import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import morgan from 'morgan';

import env from './config/env.js';
import { cookieToken } from './services/access.js';
import errorHandler from './middleware/errorHandler.js';
import { apiLimiter } from './middleware/rateLimit.js';

// Route imports
import providerRoutes from './routes/providers.routes.js';
import handoverRoutes from './routes/handovers.routes.js';
import authRoutes from './routes/auth.routes.js';
import repoRoutes, { readRun } from './routes/repo.routes.js';
import queryRoutes from './routes/query.routes.js';
import githubRoutes, { webhook } from './routes/github.routes.js';
import workspaceRoutes from './routes/workspaces.routes.js';

import adminRoutes from './routes/admin.routes.js';

const app = express();
if (env.hosted) app.set('trust proxy', 1);

// ─── Middleware ──────────────────────────────────────
app.use(helmet());
const origins = env.NODE_ENV === 'production'
  ? [process.env.APP_ORIGIN || 'https://repobrain.io']
  : ['http://127.0.0.1:5173', 'http://localhost:5173', 'http://localhost:3000'];
app.use(cors({
  origin: origins,
  credentials: true,
}));
app.post(['/api/integrations/github/webhooks', '/api/v1/integrations/github/webhooks'], express.raw({ type: 'application/json', limit: '10mb' }), webhook);
app.use(express.json({ limit: env.hosted ? '48kb' : '10mb' }));
app.use(express.urlencoded({ extended: true }));
app.use(morgan(env.NODE_ENV === 'production' ? 'combined' : 'dev'));
app.use('/api', apiLimiter);

// ─── Routes ──────────────────────────────────────────
app.use('/api', (req, res, next) => {
  res.set('Cache-Control', 'no-store');
  const sameHost = env.hosted && req.get('Origin') === 'https://' + req.get('host');
  if (req.get('Origin') && !sameHost && !origins.includes(req.get('Origin'))) {
    return res.status(403).json({ message: 'Untrusted browser origin.' });
  }
  // Require a non-simple request header on browser mutations, including login.
  if (!['GET', 'HEAD', 'OPTIONS'].includes(req.method) &&
      (req.get('Origin') || cookieToken(req)) && req.get('X-RepoBrain') !== 'browser') {
    return res.status(403).json({ message: 'Missing browser request header.' });
  }
  next();
});
app.use('/api/v1/deliveries', deliveries);
app.use('/api/v1/providers', providerRoutes);
app.use('/api/v1/handovers', handoverRoutes);
app.use('/api/workspaces', workspaceRoutes);
app.use('/api/auth', authRoutes);
app.use('/api/integrations/github', githubRoutes);
app.use(['/api/repos', '/api/v1/repositories'], repoRoutes);
app.get('/api/v1/index-runs/:runId', readRun);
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

export default app;
