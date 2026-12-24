import { Router } from 'express';
import { register, login } from '../services/auth.service.js';
import { route, signIn, logout, profile } from '../services/access.js';
import authMiddleware from '../middleware/auth.js';
import { authLimiter } from '../middleware/rateLimit.js';

const router = Router();
router.post('/register', authLimiter, route(async (req, res) => {
  const { user, workspace } = await register(req.body);
  await signIn(req, res, user, workspace, 201);
}));
router.post('/login', authLimiter, route(async (req, res) => {
  const { user, workspace } = await login(req.body);
  await signIn(req, res, user, workspace);
}));
router.get('/me', authMiddleware, route(async (req, res) => {
  res.json({ success: true, data: await profile(req.user, req.workspace) });
}));
router.post('/logout', authMiddleware, route(logout));
export default router;
