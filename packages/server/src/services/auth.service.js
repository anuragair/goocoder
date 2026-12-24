import User from '../models/User.js';
import Organization from '../models/Organization.js';
import { fail } from './access.js';

export function credentials({ email, password }) {
  if (typeof email !== 'string' || typeof password !== 'string' || !password || !email.trim()) {
    fail(400, 'Email and password are required.');
  }
  return { email: email.trim().toLowerCase(), password };
}

export async function register(body) {
  const { email, password } = credentials(body);
  if (typeof body.name !== 'string' || !body.name.trim() || Buffer.byteLength(password) > 72) {
    fail(400, 'Enter a name and a password of 8 characters to 72 bytes.');
  }
  const name = body.name.trim();
  const user = new User({ name, email, password, role: 'admin' });
  const workspace = new Organization({
    name: body.orgName || name.slice(0, 90) + "'s Team", ownerId: user.id, accessInitialized: true,
  });
  await workspace.validate();
  user.organizationId = workspace._id;
  await user.save();
  try {
    await workspace.save();
  } catch (error) {
    await User.deleteOne({ _id: user.id });
    throw error;
  }
  return { user, workspace };
}

export async function login(body) {
  const { email, password } = credentials(body);
  const user = await User.findOne({ email }).select('+password');
  if (!user || !(await user.comparePassword(password))) fail(401, 'Invalid email or password.');
  const workspace = await Organization.findOne({
    _id: user.organizationId, $or: [{ ownerId: user.id }, { 'members.userId': user.id }],
  }) || await Organization.findOne({ ownerId: user.id });
  if (!workspace) fail(403, 'Contact your workspace owner to restore access.');
  user.lastLogin = new Date();
  await user.save();
  return { user, workspace };
}
