import assert from 'node:assert/strict';
import { test } from 'node:test';
import { once } from 'node:events';
import { testDatabase } from './test-database.js';
import mongoose from 'mongoose';
import app from './src/app.js';
import Repository from './src/models/Repository.js';
import Organization from './src/models/Organization.js';
import User from './src/models/User.js';
import { profile } from './src/services/ingestion.service.js';
import QueryService from './src/services/query.service.js';
import EmbeddingService from './src/services/embedding.service.js';
import QueryLog from './src/models/QueryLog.js';
import { migrateAccess } from './src/services/access.js';

test('workspace membership, repository scope, invitation lifecycle and session revocation', async t => {
  await testDatabase(t);
  const server = app.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => server.close());
  const base = 'http://127.0.0.1:' + server.address().port + '/api';
  async function request(path, cookie, body, status = 200, method = body ? 'POST' : 'GET', browser = true) {
    const response = await fetch(base + path, {
      method, headers: {
        cookie, 'Content-Type': 'application/json', ...(browser && { 'X-RepoBrain': 'browser' }),
      },
      body: JSON.stringify(body),
    });
    const result = status === 204 ? {} : await response.json();
    assert.equal(response.status, status, path + ' ' + result.message);
    const session = response.headers.get('set-cookie');
    if (session) assert.match(session, /HttpOnly/);
    assert.equal(result.data?.token, undefined);
    return { ...result.data, session: session?.split(';')[0] };
  }

  const account = { name: 'Tester', email: 'staff@example.org', password: 'test-pass123' };
  const first = await request('/auth/register', '', { ...account, email: 'owner@example.org' }, 201);
  const second = await request('/auth/register', '', account, 201);
  assert.equal(first.user.role, 'owner');
  const owner = first.session;
  const workspaceId = first.organization._id;
  const repository = await Repository.create({
    active: { profile: profile() }, organizationId: workspaceId, owner: 'test', name: 'shop', fullName: 'test/shop', url: 'https://github.com/test/shop',
  });
  const other = await Repository.create({
    organizationId: second.organization._id, owner: 'test', name: 'other', fullName: 'test/other', url: 'https://github.com/test/other',
  });
  await request('/workspaces/switch', second.session, { workspaceId }, 404);
  await request('/workspaces', owner, { name: 'Example' }, 403, 'POST', false);
  const invite = { email: account.email, role: 'viewer' };
  const cancelled = await request('/workspaces/invites', owner, invite, 201);
  const pending = await request('/workspaces/team', owner);
  await request('/workspaces/invites/' + pending.invites[0].id, owner, undefined, 204, 'DELETE');
  await request('/workspaces/join', second.session, { code: cancelled.code }, 404);
  const expired = await request('/workspaces/invites', owner, invite, 201);
  await Organization.updateOne({ _id: workspaceId }, { $set: { 'invites.0.expiresAt': new Date(0) } });
  await request('/workspaces/join', second.session, { code: expired.code }, 404);
  const { code } = await request('/workspaces/invites', owner, invite, 201);
  await request('/workspaces/join', owner, { code }, 404);
  const viewer = await request('/workspaces/join', second.session, { code });
  await request('/workspaces/join', viewer.session, { code }, 404);
  await request('/auth/me', second.session, undefined, 401);
  await request('/workspaces/team', viewer.session, undefined, 403);
  await request('/query', viewer.session, { query: 'hello' }, 403);
  await request('/repos/' + repository.id, viewer.session, undefined, 404);

  async function change(role, repositories, status = 204) {
    const team = await request('/workspaces/team', owner);
    await request('/workspaces/members/' + team.members[0]._id, owner, { role, repositories }, status, 'PATCH');
  }
  await change('member', [other.id], 400);
  await change('member', [repository.id]);
  await request('/auth/me', viewer.session, undefined, 401);
  async function enter() {
    const login = await request('/auth/login', '', account);
    return (await request('/workspaces/switch', login.session, { workspaceId })).session;
  }
  const member = await enter();
  assert.equal((await request('/repos', member)).count, 1);
  await request('/repos/' + repository.id, member, undefined, 403, 'DELETE');
  await request('/query', member, { query: 'hello', repositoryIds: [other.id] }, 404);
  for (const repo of [repository, other]) {
    await QueryLog.create({ userId: second.user._id, organizationId: workspaceId, repositoryIds: [repo.id], query: 'test' });
  }
  assert.equal((await request('/query/history', member)).logs.length, 1);
  t.mock.method(EmbeddingService, 'embedQuery', async () => [1]);
  t.mock.method(QueryService, 'vectorSearch', async () => {
    await change('admin', []);
    return [];
  });
  const generate = t.mock.method(QueryService, 'generateAnswer', async () => 'unexpected');
  await request('/query', member, { query: 'check session during search' }, 401);
  assert.equal(generate.mock.callCount(), 0);
  const admin = await enter();
  await request('/admin/stats', admin);
  await request('/workspaces/invites', admin, invite, 403);
  const team = await request('/workspaces/team', owner);
  await request('/workspaces/members/' + team.members[0]._id, owner, undefined, 204, 'DELETE');
  await request('/repos', admin, undefined, 401);
  await request('/auth/logout', owner, undefined, 204, 'POST');
  await request('/auth/me', owner, undefined, 401);

  await User.updateOne({ _id: second.user._id }, { organizationId: workspaceId, role: 'viewer' });
  await Organization.updateOne({ _id: workspaceId }, { $unset: { accessInitialized: 1 } });
  await migrateAccess();
  await migrateAccess();
  const migrated = await Organization.findById(workspaceId);
  assert.equal(migrated.members.length, 1);
  assert.equal(migrated.members[0].role, 'viewer');
});
