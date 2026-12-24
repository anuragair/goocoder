import { Router } from 'express';
import { Types } from 'mongoose';
import Organization from '../models/Organization.js';
import User from '../models/User.js';
import Repository from '../models/Repository.js';
import auth, { allow } from '../middleware/auth.js';
import { route, secret, digest, fail, validId, signIn, membership } from '../services/access.js';

const router = Router();
router.use(auth);

function role(value) {
  if (!['admin', 'member', 'viewer'].includes(value)) fail(400, 'Choose a valid role.');
  return value;
}

function activity(req, action, target) {
  const event = { actor: req.userId, action, target, at: new Date() };
  return { $each: [event], $slice: -100 };
}

router.post('/', route(async (req, res) => {
  const { name } = req.body;
  if (typeof name !== 'string' || !name.trim()) fail(400, 'Enter a workspace name.');
  const org = await Organization.create({ ownerId: req.userId, name, accessInitialized: true });
  await signIn(req, res, req.user, org, 201);
}));

router.post('/switch', route(async (req, res) => {
  const { workspaceId } = req.body;
  const org = validId(workspaceId) && await Organization.findById(workspaceId);
  if (!org || !membership(org, req.userId)) fail(404, 'Workspace unavailable.');
  await signIn(req, res, req.user, org);
}));

router.post('/join', route(async (req, res) => {
  const { code } = req.body;
  if (typeof code !== 'string' || !/^[a-f0-9]{64}$/.test(code)) fail(400, 'Invalid invitation code.');
  const match = { digest: digest(code), email: req.user.email, expiresAt: { $gt: new Date() } };
  const candidate = await Organization.findOne({ invites: { $elemMatch: match } });
  const invite = candidate?.invites.find(item => item.digest === match.digest);
  if (!invite) fail(404, 'Invitation expired, already used or for another email.');
  const org = await Organization.findOneAndUpdate({
    _id: candidate.id, 'members.userId': { $ne: req.userId }, ownerId: { $ne: req.userId },
    invites: { $elemMatch: { ...match, _id: invite.id, expiresAt: { $gt: new Date() } } },
  }, {
    $pull: { invites: { _id: invite.id } },
    $push: {
      members: { userId: req.userId, role: invite.role, repositories: [] },
      activity: activity(req, 'Joined as ' + invite.role, req.user.id),
    },
  }, { new: true });
  if (!org) fail(409, 'Invitation no longer available.');
  await signIn(req, res, req.user, org);
}));

router.use(allow('owner'));
router.get('/team', route(async (req, res) => {
  const { members, invites, activity } = req.workspace;
  const users = await User.find({ _id: { $in: members.map(member => member.userId) } }).select('name email');
  const byId = new Map(users.map(user => [user.id, user]));
  res.json({ success: true, data: {
    members: members.map(member => ({ ...member.toObject(), user: byId.get(String(member.userId)) })),
    invites: invites.filter(i => i.expiresAt > new Date()).map(({ id, email, role, expiresAt }) =>
      ({ id, email, role, expiresAt })),
    activity: activity.slice(-10).reverse(),
  } });
}));

router.post('/invites', route(async (req, res) => {
  const email = typeof req.body.email === 'string' && req.body.email.trim().toLowerCase();
  if (!email || !/^\S+@\S+\.\S+$/.test(email) || email.length > 254) fail(400, 'Enter a valid email.');
  const inviteRole = role(req.body.role);
  const user = await User.findOne({ email });
  if (user && membership(req.workspace, user.id)) fail(409, 'Already a workspace member.');
  const code = secret();
  const invite = { email, role: inviteRole, digest: digest(code), expiresAt: new Date(Date.now() + 86400000) };
  const result = await Organization.updateOne({
    _id: req.organizationId,
    invites: { $not: { $elemMatch: { email, expiresAt: { $gt: new Date() } } } },
    ...(user && { 'members.userId': { $ne: user._id } }),
  }, { $push: { invites: invite, activity: activity(req, 'Invited as ' + inviteRole, email) } });
  if (!result.matchedCount) fail(409, 'Member or pending invitation already exists.');
  res.status(201).json({ success: true, data: { code } });
}));

router.delete('/invites/:id', route(async (req, res) => {
  const { id } = req.params;
  if (!validId(id)) fail(404, 'Invitation unavailable.');
  const result = await Organization.updateOne({ _id: req.organizationId, 'invites._id': id }, {
    $pull: { invites: { _id: id } }, $push: { activity: activity(req, 'Cancelled invitation', id) },
  });
  if (!result.matchedCount) fail(404, 'Invitation unavailable.');
  res.sendStatus(204);
}));

router.patch('/members/:id', route(async (req, res) => {
  const { id } = req.params;
  const member = validId(id) && req.workspace.members.id(id);
  if (!member) fail(404, 'Member unavailable. Refresh your workspace.');
  const nextRole = role(req.body.role);
  const repositories = req.body.repositories;
  if (!Array.isArray(repositories) || !repositories.every(validId) ||
      await Repository.countDocuments({ organizationId: req.organizationId, _id: { $in: repositories } }) !== repositories.length) {
    fail(400, 'Choose repositories in this workspace.');
  }
  // Changing the membership ID invalidates active sessions on this grant.
  const result = await Organization.updateOne({ _id: req.organizationId, 'members._id': id }, {
    $set: { 'members.$': { _id: new Types.ObjectId(), userId: member.userId, role: nextRole, repositories } },
    $push: { activity: activity(req, 'Updated access to ' + nextRole, String(member.userId)) },
  });
  if (!result.matchedCount) fail(409, 'Membership changed. Refresh your workspace.');
  res.sendStatus(204);
}));

router.delete('/members/:id', route(async (req, res) => {
  const { id } = req.params;
  const member = validId(id) && req.workspace.members.id(id);
  if (!member) fail(404, 'Member unavailable.');
  await Organization.updateOne({ _id: req.organizationId, 'members._id': id }, {
    $pull: { members: { _id: id } },
    $push: { activity: activity(req, 'Removed member', String(member.userId)) },
  });
  res.sendStatus(204);
}));

export default router;
