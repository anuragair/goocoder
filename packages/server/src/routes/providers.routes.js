import { Router } from 'express';
import auth from '../middleware/auth.js';
import { route } from '../services/access.js';
import { activate, removeProvider, saveProvider, settings } from '../services/providers.js';

const router = Router();
router.use(auth);
router.get('/', route(async (req, res) => res.json(await settings(req.userId))));
router.put('/:provider', route(async (req, res) => {
  await saveProvider(req.userId, req.params.provider, req.body);
  res.sendStatus(204);
}));
router.post('/:provider/activate', route(async (req, res) => {
  await activate(req.userId, req.params.provider);
  res.sendStatus(204);
}));
router.delete('/:provider', route(async (req, res) => {
  await removeProvider(req.userId, req.params.provider);
  res.sendStatus(204);
}));
export default router;
