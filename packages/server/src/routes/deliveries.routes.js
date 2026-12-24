import { Router } from 'express';
import Delivery from '../models/Delivery.js';
import Handover from '../models/Handover.js';
import Repository from '../models/Repository.js';
import User from '../models/User.js';
import auth, { allow } from '../middleware/auth.js';
import { fail, route, membership, validId } from '../services/access.js';

const router = Router();
router.use(auth);

function text(value, length = 2000) {
  if (typeof value !== 'string' || !value.trim() || value.length > length) fail(400, 'Check required fields and lengths.');
  if (/-----BEGIN .*PRIVATE KEY|\b(?:sk-|gh[pousr]_|github_pat_|AIza)[\w-]{12,}|(?:password|api[_ -]?key|token)\s*[:=]\s*\S+|Bearer\s+\S+/i.test(value)) {
    fail(400, 'Remove credentials before sharing.');
  }
  return value.trim();
}

function party(user, access) {
  return { user: user._id, membership: access._id, name: user.name };
}
function manages(req) {
  return ['owner', 'admin'].includes(req.access.role);
}
function assigned(req, record) {
  return record.user.equals(req.userId) && String(record.membership) === String(req.access._id);
}
function scope(req) {
  const filter = { organizationId: req.organizationId };
  if (manages(req)) return filter;
  if (req.access.role === 'viewer') return { ...filter, 'client.membership': req.access._id, status: { $ne: 'withdrawn' } };
  return { ...filter, 'developer.membership': req.access._id, status: { $ne: 'withdrawn' } };
}

// Keep source data and internal user identifiers out of receipts.
function receipt(item) {
  const { title, commit, revision, support, sections, transfers, checks, decision, status, createdAt } = item;
  return { id: item.id, title, commit, revision, support, sections, transfers, checks, decision, status, createdAt,
    client: item.client.name, developer: item.developer.name, publisher: item.publisher.name };
}

// A disabled pilot freezes new decisions while preserving history and withdrawal.
function enabled(req) {
  const ids = process.env.DELIVERY_WORKSPACES?.split(',').map(id => id.trim());
  return ids ? ids.includes(String(req.organizationId)) : process.env.NODE_ENV !== 'production' || process.env.VERCEL === '1';
}
router.use((req, res, next) => {
  if (req.method === 'POST' && !enabled(req) && !req.path.endsWith('/withdraw')) {
    return res.status(403).json({ message: 'Client delivery is paused for this workspace.' });
  }
  next();
});

router.get('/pilot', allow('owner', 'admin'), route(async (req, res) => {
  const organizationId = req.organizationId;
  const [drafts, recent, jobs] = await Promise.all([
    Handover.aggregate([
      { $match: { organizationId } },
      { $group: { _id: null, count: { $sum: 1 }, tokens: { $sum: { $sum: '$sections.tokens' } } } },
    ]),
    Handover.find({ organizationId, status: { $in: ['draft', 'failed'] } })
      .sort({ createdAt: -1 }).limit(3).select('status').lean(),
    Delivery.find({ organizationId }).select('status checks.outcome createdAt decision.at').lean(),
  ]);
  const pending = jobs.filter(job => job.status === 'pending');
  const accepted = jobs.filter(job => job.status === 'accepted');
  const alerts = [];
  if (recent.length === 3 && recent.every(job => job.status === 'failed')) alerts.push('Three consecutive drafts failed. Check worker and provider health.');
  const blocked = pending.filter(job => job.checks.at(-1)?.outcome === 'blocked').length;
  if (blocked) alerts.push('Critical setup blockers on ' + blocked + ' pending deliveries.');
  res.json({ enabled: enabled(req), drafts: drafts[0]?.count || 0, tokens: drafts[0]?.tokens || 0,
    pending: pending.length, accepted: accepted.length, alerts,
    averageMinutes: accepted.length ? Math.round(accepted.reduce((sum, job) =>
      sum + (job.decision.at - job.createdAt), 0) / accepted.length / 60000) : null });
}));

router.post('/', allow('owner', 'admin'), route(async (req, res) => {
  const { draftId, transfers, clientEmail, developerEmail, support } = req.body;
  const pack = validId(draftId) && await Handover.findOne({ _id: draftId, organizationId: req.organizationId });
  if (!pack) fail(404, 'Draft unavailable.');
  if (pack.__v !== Number(req.get('If-Match'))) fail(412, 'Draft changed. Reload before sharing.');
  if (pack.status !== 'draft' || pack.sections.length !== 6 ||
      !pack.sections.every(section => section.review?.at && section.clientText?.trim()) ||
      !await Repository.exists({ _id: pack.repoId, organizationId: req.organizationId, 'active._id': pack.snapshotId })) {
    fail(409, 'Approve client text for all six sections of the current revision.');
  }
  const find = email => User.findOne({ email: text(email, 254).toLowerCase() }).select('name');
  const [client, developer] = await Promise.all([find(clientEmail), find(developerEmail)]);
  const buyer = client && membership(req.workspace, client._id);
  const verifier = developer && membership(req.workspace, developer._id);
  if (buyer?.role !== 'viewer' || !verifier || verifier.role === 'viewer') {
    fail(400, 'Choose a workspace viewer as client and an owner, admin or member as developer.');
  }
  if (!Array.isArray(transfers) || transfers.length > 20) fail(400, 'Provide up to 20 transfers.');
  const reviewers = await User.find({ _id: { $in: pack.sections.map(s => s.review.actor) } }).select('name');
  const names = new Map(reviewers.map(u => [u.id, u.name]));
  try {
    const delivery = await Delivery.create({
      organizationId: req.organizationId, repoId: pack.repoId, snapshotId: pack.snapshotId, draft: pack._id,
      revision: pack.__v, commit: pack.commit, title: pack.title, support: text(support, 150),
      publisher: party(req.user, req.access), client: party(client, buyer), developer: party(developer, verifier),
      sections: pack.sections.map(s => ({ heading: s.heading, text: text(s.clientText, 5000),
        approved: { actor: names.get(String(s.review.actor)) || 'Former reviewer', at: s.review.at } })),
      transfers: transfers.map(value => ({ provider: text(value, 80) })),
    });
    res.status(201).json({ id: delivery.id });
  } catch (error) {
    if (error.code === 11000) fail(409, 'This revision already awaits this client.');
    throw error;
  }
}));

router.get('/', route(async (req, res) => {
  const items = await Delivery.find(scope(req)).sort({ createdAt: -1 });
  const repos = await Repository.find({ organizationId: req.organizationId }).select('active._id');
  const active = new Set(repos.map(repo => String(repo.active?._id)));
  res.json(items.map(item => ({
    ...receipt(item), paused: !enabled(req), version: item.__v, stale: !active.has(String(item.snapshotId)),
    canVerify: assigned(req, item.developer), canDecide: assigned(req, item.client),
  })));
}));

async function read(req) {
  const item = validId(req.params.id) && await Delivery.findOne({ ...scope(req), _id: req.params.id });
  if (!item) fail(404, 'Delivery unavailable.');
  return item;
}

router.get('/:id/export', route(async (req, res) => {
  const item = await read(req);
  if (item.status !== 'accepted') fail(409, 'Acceptance required.');
  res.attachment('handover-' + item.id + '.json').json(receipt(item));
}));

router.post('/:id/:action', route(async (req, res) => {
  const item = await read(req);
  const action = req.params.action;
  if (item.status !== 'pending') fail(409, 'This decision is final.');
  if (item.__v !== Number(req.get('If-Match'))) fail(412, 'Delivery changed. Refresh and review the latest version.');
  const stamp = { actor: req.user.name, at: new Date() };
  const { outcome, minutes, details, transferId, reference, exceptions, reason } = req.body;
  if (action === 'withdraw') {
    if (!manages(req)) fail(403, 'Manager required.');
    item.status = 'withdrawn';
    item.decision = stamp;
  } else {
    if (!await Repository.exists({ _id: item.repoId, organizationId: req.organizationId, 'active._id': item.snapshotId })) {
      fail(409, 'Revision superseded. Request a new delivery.');
    }
    if (action === 'verify') {
      if (!assigned(req, item.developer)) fail(403, 'Assigned developer required.');
      if (!['passed', 'blocked', 'exception'].includes(outcome) || !Number.isInteger(minutes) || minutes < 1 || minutes > 10080) {
        fail(400, 'Choose a result and enter 1–10080 whole minutes.');
      }
      item.checks.push({ ...stamp, outcome, minutes, details: text(details) });
    } else {
      if (!assigned(req, item.client)) fail(403, 'Assigned client required.');
      if (action === 'confirm') {
        const task = validId(transferId) && item.transfers.id(transferId);
        if (!task || task.confirmed?.at) fail(409, 'Transfer unavailable.');
        const pointer = text(reference, 80);
        if (!/^[a-z0-9][a-z0-9 ._-]*$/i.test(pointer)) fail(400, 'Use a ticket reference without links or credentials.');
        task.reference = pointer;
        task.confirmed = stamp;
      } else if (action === 'return') {
        item.status = 'returned';
        item.decision = { ...stamp, reason: text(reason) };
      } else if (action === 'accept') {
        const last = item.checks.at(-1);
        if (!last || last.outcome === 'blocked' || item.transfers.some(t => !t.confirmed?.at) ||
            (last.outcome === 'exception' && exceptions !== true) || req.body.confirmed !== true) {
          fail(409, 'Complete setup, transfers and required acknowledgments first.');
        }
        item.status = 'accepted';
        item.decision = { ...stamp, exceptions: last.outcome === 'exception' };
      } else fail(404, 'Unknown action.');
    }
  }
  try {
    await item.save();
  } catch (error) {
    if (error.name === 'VersionError') fail(412, 'Delivery changed. Refresh before retrying.');
    throw error;
  }
  res.sendStatus(204);
}));
export default router;
