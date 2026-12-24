import test from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { once } from 'node:events';
import mongoose from 'mongoose';
import { testDatabase } from './test-database.js';
import app from './src/app.js';
import { profile } from './src/services/ingestion.service.js';
import Repository from './src/models/Repository.js';
import CodeChunk from './src/models/CodeChunk.js';
import Embedding from './src/services/embedding.service.js';
import { processDraft, topics } from './src/services/documentation.js';
import { personalProvider } from './src/services/providers.js';
import { generate, lexicalRank, manifest } from './src/services/grounding.js';
import env from './src/config/env.js';

test('Gemini uses Flash-Lite by default and respects server and personal overrides', t => {
  const previous = { ...env };
  t.after(() => Object.assign(env, previous));
  Object.assign(env, { AI_PROVIDER: 'gemini', LLM_MODEL: '', NODE_ENV: 'production', hosted: false });
  assert.equal(manifest().model, 'gemini-3.1-flash-lite');
  env.LLM_MODEL = 'server-override';
  assert.equal(manifest().model, 'server-override');
  env.hosted = true;
  assert.equal(manifest().provider, 'local');
  assert.equal(manifest({ provider: 'gemini', model: 'personal-override' }).model, 'personal-override');
});

test('setup retrieval includes runtime declarations alongside CI versions', () => {
  const [, , query] = topics.find(([key]) => key === 'setup');
  const sources = [
    { filePath: 'package.json', content: '{"engines":{"node":">=20"}}' },
    { filePath: '.github/workflows/ci.yml', content: 'matrix: { node: [20, 22, 24] }' },
  ];
  const matches = lexicalRank(query, sources);
  assert.deepEqual(matches.map(item => item.filePath).sort(), sources.map(item => item.filePath).sort());
});

test('citation repair, fail closed and abstention', async () => {
  const source = [{ id: 'E1', metadata: { linesStart: 1, linesEnd: 1 }, content: 'hello' }];
  const output = id => ({ text: JSON.stringify({ claims: [{ text: 'hello', evidenceIds: [id] }], questions: [] }) });
  const guard = async () => {};
  const config = { provider: 'fixture' };
  let calls = 0;
  const result = await generate('hello', source, guard, config, async () => output(++calls === 1 ? 'E2' : 'E1'));
  assert.equal(result.attempts, 2);
  assert.equal(result.evidence.length, 1);
  await assert.rejects(generate('hello', source, guard, config, async () => output('E2')), { statusCode: 502 });
  await assert.rejects(generate('hello', source, guard, config, async () => { throw Error(); }), { statusCode: 503 });
  assert.equal((await generate('unknown', [], guard, config)).claims.length, 0);
});

test('Gemini overload retries recheck access and preserve the citation repair', async () => {
  const evidence = [{ id: 'E1', metadata: { linesStart: 1, linesEnd: 1 }, content: 'Start here' }];
  const config = { provider: 'gemini' };
  let checks = 0;
  const prompts = [];
  const result = await generate('setup', evidence, async () => { checks++; }, config, async system => {
    prompts.push(system);
    assert.equal(checks, prompts.length);
    if (prompts.length === 1) throw Object.assign(new Error(), { status: 503 });
    const reference = prompts.length === 2 ? 'missing' : 'E1';
    return { text: JSON.stringify({ claims: [{ text: 'Start here', evidenceIds: [reference] }], questions: [] }), tokens: 10 };
  });
  assert.equal(prompts[0], prompts[1]);
  assert.notEqual(prompts[1], prompts[2]);
  assert.equal(result.attempts, 3);
  assert.equal(result.tokens, 20);
  assert.equal(checks, 4);
});

test('Gemini stops after two overload retries and does not retry credentials or quota', async () => {
  const evidence = [{ id: 'E1', metadata: { linesStart: 1, linesEnd: 1 }, content: 'Start here' }];
  for (const status of [401, 403, 429, 503]) {
    let calls = 0;
    await assert.rejects(generate('setup', evidence, async () => {}, { provider: 'gemini' }, async () => {
      calls++;
      throw Object.assign(new Error('private provider detail'), { status });
    }), error => error.statusCode === 503 && !error.message.includes('private provider detail'));
    assert.equal(calls, status === 503 ? 3 : 1);
  }
});

test('personal credentials, snapshot drafts, access and review concurrency', async t => {
  process.env.LOCAL_INDEX = 'true';
  process.env.PROVIDER_ENCRYPTION_KEY = randomBytes(32).toString('hex');
  await testDatabase(t);
  const server = app.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => server.close());
  const url = 'http://127.0.0.1:' + server.address().port + '/api';
  async function api(token, path, method = 'GET', body, expected = 200, version = 0) {
    const res = await fetch(url + path, {
      method, headers: { authorization: 'Bearer ' + token, 'content-type': 'application/json',
        'Idempotency-Key': 'test', 'If-Match': String(version) },
      body: JSON.stringify(body),
    });
    assert.equal(res.status, expected, path);
    if (expected !== 204) return res.json();
  }
  const register = email => api('', '/auth/register', 'POST', { name: 'test', email, password: 'pass-test' }, 201);
  const { data: owner } = await register('one@example.org');
  const { data: other } = await register('two@example.org');
  const user = owner.token;
  const key = randomBytes(32).toString('hex');
  const initial = await api(user, '/v1/providers');
  assert.equal(initial.providers.find(p => p.id === 'gemini').model, 'gemini-3.1-flash-lite');
  for (const id of ['openai', 'gemini', 'anthropic']) {
    await api(user, '/v1/providers/' + id, 'PUT', { key }, 204);
    const prefs = await api(user, '/v1/providers');
    assert.equal(prefs.active, id);
    assert.equal(JSON.stringify(prefs).includes(key), false);
    assert.equal((await personalProvider(owner.user._id)).key, key);
    if (id === 'gemini') assert.equal((await personalProvider(owner.user._id)).model, 'gemini-3.1-flash-lite');
  }
  assert.equal((await api(other.token, '/v1/providers')).active, null);
  assert(!JSON.stringify(await mongoose.model('ProviderPreferences').find()).includes(key));
  await api(user, '/v1/providers/openai/activate', 'POST', {}, 204);
  await api(user, '/v1/providers/openai', 'DELETE', undefined, 204);
  assert.equal(await personalProvider(owner.user._id), null);
  const organizationId = owner.organization._id;
  const commit = 'a'.repeat(40);
  const repo = await Repository.create({ organizationId, owner: 'foo', fullName: 'foo/shop',
    name: 'shop', url: 'https://github.com/foo/shop', active: { profile: profile(), commit } });
  const snapshotId = repo.active._id;
  const content = 'Install using npm ci';
  await CodeChunk.create({ organizationId, repositoryId: repo.id, snapshotId, commit, filePath: 'setup.md',
    content, metadata: { linesStart: 1, linesEnd: 1 }, embedding: await Embedding.embedText(content) });
  const body = { repoId: repo.id, snapshotId };
  const endpoint = '/v1/handovers';
  const { id } = await api(user, endpoint, 'POST', body, 202);
  assert.equal((await api(user, endpoint, 'POST', body, 202)).id, id);
  await processDraft();
  const path = endpoint + '/' + id;
  const { draft } = await api(user, path);
  assert.equal(draft.status, 'draft');
  assert.equal(draft.sections.length, 6);
  assert.equal(draft.sections[1].evidence[0].commit, commit);
  assert.equal(draft.sections[1].evidence[0].id, draft.sections[1].claims[0].evidenceIds[0]);
  await api(other.token, path, 'GET', undefined, 404);
  const review = { note: 'Verified setup', reviewed: true };
  await api(user, path + '/sections/setup', 'PATCH', review);
  await api(user, path + '/sections/setup', 'PATCH', review, 412);
  const deliveries = '/v1/deliveries';
  const email = 'two@example.org';
  const invitation = await api(user, '/workspaces/invites', 'POST', { email, role: 'viewer' }, 201);
  const joined = await api(other.token, '/workspaces/join', 'POST', { code: invitation.data.code });
  const buyer = joined.data.token;
  const assignment = { draftId: id, clientEmail: email, developerEmail: 'one@example.org',
    support: 'Support desk', transfers: ['DNS'] };
  await api(user, deliveries, 'POST', assignment, 409, 1);
  let version = 1;
  for (const section of draft.sections) {
    const edit = path + '/sections/' + section.key;
    if (section.key === 'setup') {
      const result = await api(user, edit, 'PATCH', { ...review, reviewed: false }, 200, version++);
      assert.equal(result.draft.sections[1].review, null);
    }
    await api(user, edit, 'PATCH', { ...review, clientText: 'Approved ' + section.heading }, 200, version++);
  }
  await api(user, deliveries, 'POST', { ...assignment, support: 'password=secret' }, 400, version);
  const previous = process.env.DELIVERY_WORKSPACES;
  t.after(() => {
    if (previous === undefined) delete process.env.DELIVERY_WORKSPACES;
    else process.env.DELIVERY_WORKSPACES = previous;
  });
  process.env.DELIVERY_WORKSPACES = 'off';
  await api(user, deliveries, 'POST', assignment, 403, version);
  process.env.DELIVERY_WORKSPACES = organizationId;
  await api(buyer, deliveries + '/pilot', 'GET', undefined, 403);
  const delivery = await api(user, deliveries, 'POST', assignment, 201, version);
  const address = deliveries + '/' + delivery.id;
  await api(user, deliveries, 'POST', assignment, 409, version);
  await api(buyer, path, 'GET', undefined, 403);
  const [view] = await api(buyer, deliveries);
  assert.equal(view.canDecide, true);
  assert.equal(view.sections.length, 6);
  assert.doesNotMatch(JSON.stringify(view), /Verified setup|Install using npm ci|evidenceIds|setup.md|manifest/);
  const verify = { minutes: 12, details: 'Missing prerequisite', outcome: 'blocked' };
  const consent = { confirmed: true };
  const task = { transferId: view.transfers[0]._id, reference: 'DNS-72' };
  await api(buyer, address + '/export', 'GET', undefined, 409);
  const { data: outsider } = await register('three@example.org');
  await api(outsider.token, address + '/export', 'GET', undefined, 404);
  await api(buyer, address + '/verify', 'POST', verify, 403);
  await api(user, address + '/confirm', 'POST', task, 403);
  await api(buyer, address + '/accept', 'POST', consent, 409);
  await api(user, address + '/verify', 'POST', verify, 204);
  assert.equal((await api(user, deliveries + '/pilot')).alerts.length, 1);
  await api(buyer, address + '/confirm', 'POST', task, 412);
  await api(buyer, address + '/confirm', 'POST', task, 204, 1);
  await api(buyer, address + '/accept', 'POST', consent, 409, 2);
  await api(user, address + '/verify', 'POST', { ...verify, outcome: 'exception', details: 'Resolved, minor warning' }, 204, 2);
  await api(buyer, address + '/accept', 'POST', consent, 409, 3);
  await api(buyer, address + '/accept', 'POST', { ...consent, exceptions: true }, 204, 3);
  const exported = await api(buyer, address + '/export');
  const metrics = await api(user, deliveries + '/pilot');
  assert.equal(metrics.accepted, 1);
  assert.equal(metrics.drafts, 1);
  assert.equal(metrics.alerts.length, 0);
  assert.equal(exported.decision.exceptions, true);
  assert.equal(exported.transfers[0].reference, task.reference);
  await api(user, address + '/verify', 'POST', verify, 409, 4);
  const second = await api(user, deliveries, 'POST', assignment, 201, version);
  await api(buyer, deliveries + '/' + second.id + '/return', 'POST', { reason: 'Update domain' }, 204);
  const third = await api(user, deliveries, 'POST', assignment, 201, version);
  await api(user, deliveries + '/' + third.id + '/withdraw', 'POST', {}, 204);
  assert.equal((await api(buyer, deliveries)).length, 2);
  await Repository.updateOne({ _id: repo.id }, { 'active._id': new mongoose.Types.ObjectId() });
  process.env.DELIVERY_WORKSPACES = 'off';
  assert.deepEqual(await api(buyer, address + '/export'), exported);
  const start = performance.now();
  const reads = await Promise.all(Array.from({ length: 12 }, () => api(buyer, address + '/export')));
  reads.forEach(copy => assert.deepEqual(copy, exported));
  t.diagnostic('12 parallel local export reads in ' + Math.round(performance.now() - start) + ' ms');
  // Exercise BSON recovery only on the isolated MongoMemoryServer fixture.
  const collection = mongoose.connection.collection('deliveries');
  const filter = { _id: new mongoose.Types.ObjectId(delivery.id) };
  const backup = mongoose.mongo.BSON.serialize(await collection.findOne(filter));
  await collection.deleteOne(filter);
  await api(buyer, address + '/export', 'GET', undefined, 404);
  await collection.insertOne(mongoose.mongo.BSON.deserialize(backup));
  assert.deepEqual(await api(buyer, address + '/export'), exported);
  await api(outsider.token, address + '/export', 'GET', undefined, 404);
  assert((await api(buyer, deliveries)).every(entry => entry.stale));
  assert.equal((await api(user, path)).stale, true);
  await api(user, path + '/sections/setup', 'PATCH', review, 409);
});

test('provider adapters use the selected key and model and return generation usage', async t => {
  const { complete } = await import('./src/services/grounding.js');
  const calls = [];
  t.mock.method(globalThis, 'fetch', async (url, options) => {
    const request = new Request(url, options);
    calls.push({ url: request.url, headers: request.headers, body: await request.json() });
    return Response.json({
      choices: [{ message: { content: 'ok' } }],
      usage: { total_tokens: 5, input_tokens: 3, output_tokens: 2 },
      candidates: [{ content: { parts: [{ text: 'ok' }] } }],
      usageMetadata: { totalTokenCount: 5 },
      content: [{ type: 'text', text: 'ok' }],
    });
  });
  for (const provider of ['openai', 'gemini', 'anthropic']) {
    const key = 'test-only-' + provider;
    const result = await complete('Return JSON', {}, { provider, model: 'test-model' }, key);
    assert.deepEqual(result, { text: 'ok', tokens: 5 });
    const { headers, body, url } = calls.at(-1);
    assert.ok(body.model === 'test-model' || url.includes('test-model'));
    assert.equal(headers.get({ openai: 'authorization', gemini: 'x-goog-api-key', anthropic: 'x-api-key' }[provider]),
      provider === 'openai' ? 'Bearer ' + key : key);
  }
  assert.equal(calls.length, 3);
});
