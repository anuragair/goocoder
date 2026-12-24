import { test } from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { createHmac } from 'node:crypto';
import { testDatabase } from './test-database.js';
import mongoose from 'mongoose';
import app from './src/app.js';
import Repository from './src/models/Repository.js';
import CodeChunk from './src/models/CodeChunk.js';
import Installation from './src/models/Installation.js';
import { githubApp } from './src/services/githubApp.js';
import Ingestion from './src/services/ingestion.service.js';
import Embedding from './src/services/embedding.service.js';
import Query from './src/services/query.service.js';
import { schedule } from './src/services/revisions.js';

test('installation and revision lifecycle', async t => {
  await testDatabase(t);
  const server = app.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => server.close());
  const base = 'http://127.0.0.1:' + server.address().port + '/api';
  const github = '/integrations/github';
  for (const name of ['APP_ID','PRIVATE_KEY','WEBHOOK_SECRET','CLIENT_ID','CLIENT_SECRET','APP_SLUG']) {
    process.env['GITHUB_' + name] = 'fixture';
  }
  process.env.ATLAS_VECTOR_INDEX = 'false';
  process.env.LOCAL_INDEX = 'true';
  let token;
  async function post(path, body, expected = 200) {
    const response = await fetch(base + path, {
      method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + token },
      body: JSON.stringify(body),
    });
    assert.equal(response.status, expected, path);
    if (expected !== 204) return response.json();
  }
  const auth = await post('/auth/register', { name: 'owner', email: 'a@test.org', password: 'test-pass' }, 201);
  token = auth.data.token;
  const state = new URL((await post(github + '/start', {})).url).searchParams.get('state');
  const callback = { code: 'sample', state, installationId: 13 };
  t.mock.method(githubApp, 'authorize', async () => 'agency');
  await post(github + '/callback', { ...callback, state: 'wrong' }, 403);
  await post(github + '/callback', callback, 204);
  await post(github + '/callback', callback, 403);
  const item = { owner: { login: 'agency' }, id: 12, name: 'coffee', full_name: 'agency/coffee',
    html_url: 'https://github.com/agency/coffee', default_branch: 'main' };
  t.mock.method(githubApp, 'repositories', async () => [item]);
  await post('/repos', { installationId: 13, githubId: 99 }, 403);
  const { data } = await post('/repos', { installationId: 13, githubId: 12 }, 201);
  const id = data.repo._id;
  const filter = { _id: id };
  const read = () => Repository.findById(id);
  let revision = 'a';
  const vector = Array(Embedding.getDimensions()).fill(1);
  const source = {
    async getRepoInfo() { return { id: 12, name: 'coffee', fullName: item.full_name, url: item.html_url, defaultBranch: 'main' }; },
    async getRepoTree() {
      return { sha: revision.repeat(40), files: [
        { path: 'config.js', sha: revision, size: 100 }, { path: '.env', sha: 'secret', size: 1 },
        { path: 'README.md', sha: 'stable', size: 40 },
        ...(revision === 'a' ? [{ path: 'old.js', sha: 'old', size: 8 }] : []),
      ] };
    },
    async getFileContent(owner, name, sha) {
      assert.notEqual(sha, 'secret');
      return 'export const value = "' + sha + '";';
    },
  };
  t.mock.method(githubApp, 'source', async () => source);
  let onEmbed = async () => [vector];
  t.mock.method(Embedding, 'embedBatch', texts => onEmbed(texts));
  const ingest = generation => Ingestion.ingestRepository(id, generation);
  await ingest(1);
  const first = (await read()).active;
  assert.equal(first.chunks, 3);
  assert.equal(first.skipped, 1);
  async function deliver(event, payload, signature) {
    const body = JSON.stringify({ ...payload, installation: { id: 13 } });
    const response = await fetch(base + github + '/webhooks', {
      method: 'POST', body, headers: { 'Content-Type': 'application/json',
        'x-github-delivery': event + '-id', 'x-github-event': event,
        'x-hub-signature-256': signature || 'sha256=' + createHmac('sha256', 'fixture').update(body).digest('hex'),
      },
    });
    return response.status;
  }
  const push = { ref: 'refs/heads/main', repository: item };
  assert.equal(await deliver('push', push, 'bad'), 401);
  assert.equal(await deliver('push', push), 204);
  await deliver('push', push);
  assert.equal((await read()).generation, 2);
  revision = 'b';
  onEmbed = async () => [vector.map(() => 0)];
  await assert.rejects(ingest(2), /Embedding failed/);
  assert.equal((await read()).active.commit, first.commit);
  onEmbed = async () => [vector];
  await ingest(2);
  const second = (await read()).active;
  assert.equal(second.reused, 1);
  assert.equal(second.chunks, 2);
  assert.equal(await CodeChunk.countDocuments(), 5);
  t.mock.method(Embedding, 'embedQuery', async () => vector);
  process.env.LOCAL_INDEX = 'true';
  const answer = await Query.ask({ userId: auth.data.user._id, organizationId: (await read()).organizationId, query: 'export const' });
  assert.equal(answer.sources.length, 2);
  assert(answer.sources.every(s => s.commit === second.commit && s.linesStart === 1));
  revision = 'c';
  async function requestRun() {
    const response = await fetch(base + '/v1/repositories/' + id + '/index-runs', {
      method: 'POST', headers: { Authorization: 'Bearer ' + token, 'Idempotency-Key': 'sample' },
    });
    assert.equal(response.status, 202);
    return (await response.json()).data.runId;
  }
  const runId = await requestRun();
  assert.equal(await requestRun(), runId);
  onEmbed = async () => { await schedule(filter); return [vector]; };
  assert((await ingest(3)).superseded);
  assert.equal(await requestRun(), runId);
  const status = await fetch(base + '/v1/index-runs/' + runId, { headers: { Authorization: 'Bearer ' + token } });
  assert.equal((await status.json()).data.phase, 'superseded');
  assert.equal((await read()).active.commit, second.commit);
  onEmbed = async () => {
    await deliver('installation', { action: 'deleted' });
    return [vector];
  };
  assert((await ingest(4)).superseded);
  assert.equal(await read(), null);
  assert.equal(await Installation.countDocuments(), 0);
  assert.equal(await CodeChunk.countDocuments(), 0);
});

test('code chunks preserve line ranges and syntax metadata', async () => {
  const { split } = await import('./src/services/sourceParser.js');
  for (const [path, source] of [
    ['coffee.ts', "import { db } from './db';\nexport function pickup(id: number) { return db.get(id); }"],
    ['coffee.py', 'import db\ndef pickup(id):\n    return db.get(id)'],
  ]) {
    const chunks = split(source, { path, sha: 'sample' });
    assert.equal(chunks[1].name, 'pickup');
    assert.equal(chunks[1].metadata.linesStart, 2);
    assert.equal(chunks[1].metadata.imports.length, 1);
    assert.equal(chunks.map(chunk => chunk.content).join('\n'), source);
  }
});
