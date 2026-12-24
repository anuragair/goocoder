import User from '../models/User.js';
import Session from '../models/Session.js';
import Organization from '../models/Organization.js';
import { cookieToken, digest, membership, fail } from '../services/access.js';

// Recheck long-running requests before external processing and delivery.
export async function recheckAccess(req) {
  const [session, workspace] = await Promise.all([
    Session.exists({ digest: req.session.digest, expiresAt: { $gt: new Date() } }),
    Organization.findById(req.organizationId).select('ownerId members'),
  ]);
  const current = workspace && membership(workspace, req.userId);
  if (!session || !current || String(current._id ?? null) !== String(req.session.membershipId)) {
    fail(401, 'Access changed. Sign in again.');
  }
}

export default async function authMiddleware(req, res, next) {
  try {
    const token = req.get('Authorization')?.match(/^Bearer ([a-f0-9]{64})$/)?.[1] || cookieToken(req);
    if (!token) fail(401, 'Access denied. Sign in to continue.');
    const session = await Session.findOne({ digest: digest(token), expiresAt: { $gt: new Date() } });
    if (!session) fail(401, 'Session expired. Sign in again.');
    const [user, workspace] = await Promise.all([
      User.findById(session.userId), Organization.findById(session.workspaceId),
    ]);
    const access = workspace && membership(workspace, session.userId);
    if (!user || !access || String(access._id ?? null) !== String(session.membershipId)) {
      fail(401, 'Access changed. Sign in again.');
    }
    if (req.get('X-Workspace') && req.get('X-Workspace') !== workspace.id) {
      fail(409, 'Workspace changed. Reload this tab.');
    }
    const manages = ['owner', 'admin'].includes(access.role);
    Object.assign(req, {
      user, userId: user._id, workspace, session, access, organizationId: workspace._id,
      repoFilter: manages ? {} : { _id: { $in: access.repositories } },
    });
    next();
  } catch (error) {
    next(error);
  }
}

export const allow = (...roles) => (req, res, next) => {
  if (roles.includes(req.access.role)) return next();
  res.status(403).json({ success: false, message: 'Your workspace role cannot perform this action.' });
};
