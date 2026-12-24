import { runDraft } from '../services/hosted.js';
import { Router } from 'express';
import Handover from '../models/Handover.js';
import Repository from '../models/Repository.js';
import { digest, route, fail, validId } from '../services/access.js';
import { releaseManifest } from '../services/documentation.js';
import { personalProvider } from '../services/providers.js';
import auth, { allow } from '../middleware/auth.js';
import { queryLimiter } from '../middleware/rateLimit.js';

const router = Router();
router.use(auth, allow('owner', 'admin', 'member'));

async function authorized(req, id) {
  if (!validId(id)) fail(404, 'Repository unavailable.');
  const repo = await Repository.findOne({ organizationId: req.organizationId, ...req.repoFilter })
    .and([{ _id: id }]);
  if (!repo) fail(404, 'Repository unavailable.');
  return repo;
}

router.get('/', route(async (req, res) => {
  const repo = await authorized(req, req.query.repoId);
  const drafts = await Handover.find({ organizationId: req.organizationId, repoId: repo.id })
    .select('title commit status createdAt snapshotId').sort({ createdAt: -1 }).limit(30);
  res.json({ drafts, manifest: releaseManifest(await personalProvider(req.userId)) });
}));

router.post('/', queryLimiter, route(async (req, res) => {
  const { repoId, snapshotId } = req.body;
  const repo = await authorized(req, repoId);
  const manifest = releaseManifest(await personalProvider(req.userId));
  if (!validId(snapshotId) || !repo.active?._id.equals(snapshotId) || repo.active.profile !== manifest.profile) {
    fail(409, 'Sync the repository and refresh before generating.');
  }
  const key = req.get('Idempotency-Key');
  if (!key || key.length > 128) fail(400, 'A request key is required.');
  const scope = { organizationId: req.organizationId, author: req.userId, generationKey: digest(key) };
  const draft = await Handover.findOneAndUpdate(scope, { $setOnInsert: {
    ...scope, membershipId: req.access._id, repoId, snapshotId, manifest,
    commit: repo.active.commit, fullName: repo.fullName, title: repo.name + ' handover',
  } }, { upsert: true, new: true });
  if (!draft.snapshotId.equals(snapshotId) || !draft.repoId.equals(repoId)) fail(409, 'Request key already used.');
  runDraft(draft);
  res.status(202).json({ id: draft.id });
}));

async function getDraft(req) {
  const draft = validId(req.params.id) && await Handover.findOne({
    _id: req.params.id, organizationId: req.organizationId,
  }).select('-generationKey -membershipId');
  if (!draft) fail(404, 'Draft unavailable.');
  const repo = await authorized(req, draft.repoId.toString());
  runDraft(draft);
  return { draft, stale: !repo.active?._id.equals(draft.snapshotId) };
}

router.get('/:id', route(async (req, res) => res.json(await getDraft(req))));
router.patch('/:id/sections/:key', allow('owner', 'admin'), route(async (req, res) => {
  const { draft, stale } = await getDraft(req);
  const section = draft.sections.find(item => item.key === req.params.key);
  if (!section || draft.status !== 'draft' || stale) fail(409, 'Review the current draft.');
  const { note, reviewed, clientText = section.clientText || '' } = req.body;
  if (typeof note !== 'string' || note.length > 1500 || typeof reviewed !== 'boolean') fail(400, 'Invalid review.');
  if (typeof clientText !== 'string' || clientText.length > 5000) fail(400, 'Invalid client text.');
  if (draft.__v !== Number(req.get('If-Match'))) fail(412, 'Another reviewer updated this draft. Reload before saving.');
  if (reviewed && section.review?.at) fail(409, 'Reopen the review before editing.');
  if (reviewed && section.questions.length && !note.trim()) fail(400, 'Record the verification outcome first.');
  const result = await Handover.updateOne({
    _id: draft.id, __v: Number(req.get('If-Match')), 'sections._id': section._id,
  }, { $set: {
    'sections.$.note': note.trim(), 'sections.$.clientText': clientText.trim(),
    'sections.$.review': reviewed ? { actor: req.userId, at: new Date() } : null,
  }, $inc: { __v: 1 } });
  if (!result.matchedCount) fail(412, 'Another reviewer updated this draft. Reload before saving.');
  res.json(await getDraft(req));
}));
export default router;
