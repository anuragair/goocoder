import { createHash, randomBytes } from 'node:crypto';
import Organization from '../models/Organization.js';
import User from '../models/User.js';
import Session from '../models/Session.js';
import env from '../config/env.js';

export const secret = () => randomBytes(32).toString('hex');
export const digest = value => createHash('sha256').update(value).digest('hex');
export const validId = id => typeof id === 'string' && /^[a-f\d]{24}$/i.test(id);
export function fail(statusCode, message) {
  throw Object.assign(new Error(message), { statusCode });
}

export function route(handler) {
  return (req, res, next) => Promise.resolve(handler(req, res)).catch(next);
}

// One conditional write per legacy workspace prevents re-adding removed users.
export async function migrateAccess() {
  const pending = { accessInitialized: { $ne: true } };
  for await (const org of Organization.find(pending)) {
    const users = await User.find({ organizationId: org.id, _id: { $ne: org.ownerId } });
    const members = users.map(user => ({ userId: user.id, role: user.role }));
    await Organization.updateOne({ _id: org.id, ...pending }, {
      $set: { members, accessInitialized: true },
    });
  }
}

export function membership(org, userId) {
  if (org.ownerId.equals(userId)) return { role: 'owner' };
  return org.members.find(member => member.userId.equals(userId));
}

export function workspaceInfo(org, userId) {
  const { role } = membership(org, userId);
  return { _id: org.id, name: org.name, plan: org.plan, role };
}

export async function profile(user, active) {
  const workspaces = await Organization.find({
    $or: [{ ownerId: user.id }, { 'members.userId': user.id }],
  }).select('name plan ownerId members');
  const organization = workspaceInfo(active, user.id);
  return {
    user: { ...user.toJSON(), role: organization.role, organizationId: organization },
    organization,
    workspaces: workspaces.map(org => workspaceInfo(org, user.id)),
  };
}

const cookieOptions = {
  httpOnly: true, sameSite: 'lax', secure: env.NODE_ENV === 'production', path: '/api',
};

export function cookieToken(req) {
  return req.headers.cookie?.match(/(?:^|;\s*)rb_session=([a-f0-9]{64})(?:;|$)/)?.[1];
}

export async function signIn(req, res, user, workspace, status = 200) {
  const data = await profile(user, workspace);
  const token = secret();
  const maxAge = 7 * 86400000;
  const session = {
    digest: digest(token), userId: user.id, workspaceId: workspace.id,
    membershipId: membership(workspace, user.id)._id ?? null,
    expiresAt: new Date(Date.now() + maxAge),
  };
  if (req.session) {
    const result = await Session.replaceOne({ digest: req.session.digest }, session);
    if (!result.matchedCount) fail(401, 'Session expired. Sign in again.');
  } else {
    await Session.create(session);
    const previous = cookieToken(req);
    if (previous) await Session.deleteOne({ digest: digest(previous) });
  }
  if (req.get('X-RepoBrain') === 'browser') {
    res.cookie('rb_session', token, { ...cookieOptions, maxAge });
  } else {
    data.token = token;
  }
  res.status(status).json({ success: true, data });
}

export async function logout(req, res) {
  await Session.deleteOne({ digest: req.session.digest });
  res.clearCookie('rb_session', cookieOptions).sendStatus(204);
}
