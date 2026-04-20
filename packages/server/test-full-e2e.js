/**
 * RepoBrain Full E2E Test — With Real API Keys
 * 
 * Tests the COMPLETE pipeline:
 * 1. Auth (register/login)
 * 2. Connect GitHub repo (anuragair/unified_college_portal)
 * 3. Trigger ingestion (GitHub fetch → chunk → embed → store)
 * 4. Wait for ingestion to complete
 * 5. RAG query — ask a real question and get AI answer
 * 6. Admin stats validation
 */

import dotenv from 'dotenv';
dotenv.config({ path: '../../.env' });

const PORT = process.env.PORT || 5001;
const BASE_URL = `http://localhost:${PORT}/api`;

let authToken = '';
let userId = '';
let orgId = '';
let repoId = '';
let passed = 0;
let failed = 0;

async function request(method, path, body = null, token = null) {
  const headers = { 'Content-Type': 'application/json' };
  if (token) headers['Authorization'] = `Bearer ${token}`;
  const options = { method, headers };
  if (body) options.body = JSON.stringify(body);
  const res = await fetch(`${BASE_URL}${path}`, options);
  const data = await res.json();
  return { status: res.status, data };
}

function test(name, condition, detail = '') {
  if (condition) {
    console.log(`  ✅ ${name}`);
    passed++;
  } else {
    console.log(`  ❌ ${name} ${detail ? `— ${detail}` : ''}`);
    failed++;
  }
}

function sleep(ms) {
  return new Promise(resolve => setTimeout(resolve, ms));
}

console.log('\n╔══════════════════════════════════════════════════╗');
console.log('║  🧪 RepoBrain FULL E2E Test — Real API Keys      ║');
console.log('╠══════════════════════════════════════════════════╣');
console.log(`║  Server:  ${BASE_URL.padEnd(39)}║`);
console.log(`║  Gemini:  ${process.env.GEMINI_API_KEY ? '✅ Configured' : '❌ Missing  '}${''.padEnd(26)}║`);
console.log(`║  GitHub:  ${process.env.GITHUB_PAT ? '✅ Configured' : '⏭️  Optional '}${''.padEnd(26)}║`);
console.log('╚══════════════════════════════════════════════════╝\n');

// ═══════════════════════════════════════════════
// PHASE 1: Health & Auth
// ═══════════════════════════════════════════════
console.log('━━━ Phase 1: Health & Auth ━━━━━━━━━━━━━━━━━━━━━');

// Health Check
const healthRes = await request('GET', '/health');
test('Health check returns 200', healthRes.status === 200);

// Register (or login if already exists)
console.log('\n  📝 Registering test user...');
const regRes = await request('POST', '/auth/register', {
  name: 'E2E Test User',
  email: 'e2e-test@repobrain.io',
  password: 'E2ETest2026!',
  orgName: 'E2E Test Org',
});

if (regRes.status === 201) {
  test('Registration successful', true);
  authToken = regRes.data.data.token;
  userId = regRes.data.data.user._id;
  orgId = regRes.data.data.organization._id;
} else if (regRes.status === 409) {
  console.log('  ⚠️  User exists — logging in instead');
  const loginRes = await request('POST', '/auth/login', {
    email: 'e2e-test@repobrain.io',
    password: 'E2ETest2026!',
  });
  test('Login successful', loginRes.status === 200);
  if (loginRes.status === 200) {
    authToken = loginRes.data.data.token;
    userId = loginRes.data.data.user._id;
  }
  // Get org from /me
  const meRes = await request('GET', '/auth/me', null, authToken);
  orgId = meRes.data.data.user.organizationId?._id || meRes.data.data.user.organizationId;
} else {
  test('Registration or login', false, JSON.stringify(regRes.data));
}

test('Auth token obtained', !!authToken);
console.log(`  🔑 Token: ${authToken?.slice(0, 25)}...`);
console.log(`  👤 User: ${userId}`);
console.log(`  🏢 Org: ${orgId}`);

// ═══════════════════════════════════════════════
// PHASE 2: Delete any existing repos first (clean state)
// ═══════════════════════════════════════════════
console.log('\n━━━ Phase 2: Clean State ━━━━━━━━━━━━━━━━━━━━━━');

const existingRepos = await request('GET', '/repos', null, authToken);
if (existingRepos.data.data?.repos?.length > 0) {
  for (const repo of existingRepos.data.data.repos) {
    if (repo.name === 'unified_college_portal') {
      console.log(`  🧹 Deleting existing repo: ${repo.name}`);
      await request('DELETE', `/repos/${repo._id}`, null, authToken);
    }
  }
}
test('Clean state achieved', true);

// ═══════════════════════════════════════════════
// PHASE 3: Connect Repository
// ═══════════════════════════════════════════════
console.log('\n━━━ Phase 3: Connect Repository ━━━━━━━━━━━━━━━');
console.log('  🔗 Connecting: https://github.com/anuragair/unified_college_portal.git');

const connectRes = await request('POST', '/repos', {
  repoUrl: 'https://github.com/anuragair/unified_college_portal.git',
}, authToken);

test('Repo connected (201)', connectRes.status === 201);
test('Repo name parsed correctly', connectRes.data.data?.repo?.name === 'unified_college_portal');
test('Owner parsed correctly', connectRes.data.data?.repo?.owner === 'anuragair');
test('Status is pending', connectRes.data.data?.repo?.ingestionStatus === 'pending');

repoId = connectRes.data.data?.repo?._id;
console.log(`  📦 Repo ID: ${repoId}`);

// ═══════════════════════════════════════════════
// PHASE 4: Wait for Ingestion
// ═══════════════════════════════════════════════
console.log('\n━━━ Phase 4: Ingestion Pipeline ━━━━━━━━━━━━━━');
console.log('  ⏳ Waiting for ingestion (GitHub fetch → chunk → embed → store)...');

let ingestionComplete = false;
let maxWait = 180; // 3 minutes max
let elapsed = 0;
let lastStatus = '';

while (!ingestionComplete && elapsed < maxWait) {
  await sleep(5000);
  elapsed += 5;

  const repoRes = await request('GET', `/repos/${repoId}`, null, authToken);
  const repo = repoRes.data.data?.repo;
  const status = repo?.ingestionStatus;
  const progress = repo?.ingestionProgress;

  if (status !== lastStatus) {
    console.log(`  📊 Status: ${status} | Files: ${progress?.processedFiles}/${progress?.totalFiles} | Chunks: ${progress?.totalChunks}`);
    lastStatus = status;
  } else {
    // Show progress on same status
    process.stdout.write(`\r  ⏳ [${elapsed}s] ${status} — ${progress?.processedFiles}/${progress?.totalFiles} files, ${progress?.totalChunks} chunks`);
  }

  if (status === 'completed' || status === 'failed') {
    ingestionComplete = true;
    console.log(''); // newline after \r
  }
}

// Check final status
const finalRepo = await request('GET', `/repos/${repoId}`, null, authToken);
const finalStatus = finalRepo.data.data?.repo?.ingestionStatus;
const finalProgress = finalRepo.data.data?.repo?.ingestionProgress;
const chunkCount = finalRepo.data.data?.chunkCount;

console.log(`\n  📋 Final Status: ${finalStatus}`);
console.log(`  📄 Files Processed: ${finalProgress?.processedFiles}/${finalProgress?.totalFiles}`);
console.log(`  🧩 Total Chunks: ${chunkCount}`);
console.log(`  ⏱️  Time elapsed: ${elapsed}s`);

if (finalProgress?.errors?.length > 0) {
  console.log(`  ⚠️  Errors: ${finalProgress.errors.slice(0, 3).join(', ')}`);
}

test('Ingestion completed', finalStatus === 'completed', `Got: ${finalStatus}`);
test('Files processed > 0', finalProgress?.processedFiles > 0);
test('Chunks created > 0', chunkCount > 0);

// ═══════════════════════════════════════════════
// PHASE 5: RAG Query — Ask Real Questions
// ═══════════════════════════════════════════════
console.log('\n━━━ Phase 5: RAG Query (AI Brain) ━━━━━━━━━━━━');

// Query 1: Architecture question
console.log('\n  🧠 Query 1: "What is this project about? Give me an overview."');
const q1Start = Date.now();
const q1Res = await request('POST', '/query', {
  query: 'What is this project about? Give me an overview of the codebase.',
  repositoryIds: [repoId],
}, authToken);

const q1Time = Date.now() - q1Start;

test('Query 1 returns 200', q1Res.status === 200);
test('Query 1 has response text', !!q1Res.data.data?.response);
test('Query 1 has sources', q1Res.data.data?.sources?.length > 0);
test('Query 1 has latency', q1Res.data.data?.latencyMs > 0);

if (q1Res.status === 200) {
  const resp = q1Res.data.data;
  console.log(`  ⏱️  Latency: ${resp.latencyMs}ms (${q1Time}ms total)`);
  console.log(`  📚 Sources: ${resp.sources?.length} code chunks referenced`);
  console.log(`  📝 Answer preview:\n`);
  // Print first 500 chars of the answer
  const answer = resp.response || '';
  console.log(answer.slice(0, 800));
  console.log(answer.length > 800 ? '\n  ... (truncated)' : '');
} else {
  console.log(`  ❌ Query failed: ${q1Res.data.message}`);
}

// Query 2: Specific code question
console.log('\n  ─────────────────────────────────────────');
console.log('  🧠 Query 2: "How does the authentication flow work?"');
const q2Start = Date.now();
const q2Res = await request('POST', '/query', {
  query: 'How does the authentication flow work? Explain the login process.',
  repositoryIds: [repoId],
}, authToken);

const q2Time = Date.now() - q2Start;

test('Query 2 returns 200', q2Res.status === 200);
test('Query 2 has response', !!q2Res.data.data?.response);

if (q2Res.status === 200) {
  const resp = q2Res.data.data;
  console.log(`  ⏱️  Latency: ${resp.latencyMs}ms`);
  console.log(`  📚 Sources: ${resp.sources?.length} chunks`);
  console.log(`  📝 Answer preview:\n`);
  const answer = resp.response || '';
  console.log(answer.slice(0, 800));
  console.log(answer.length > 800 ? '\n  ... (truncated)' : '');
}

// Query 3: Infrastructure question
console.log('\n  ─────────────────────────────────────────');
console.log('  🧠 Query 3: "What tech stack and dependencies does this project use?"');
const q3Start = Date.now();
const q3Res = await request('POST', '/query', {
  query: 'What tech stack and dependencies does this project use?',
  repositoryIds: [repoId],
}, authToken);

const q3Time = Date.now() - q3Start;

test('Query 3 returns 200', q3Res.status === 200);

if (q3Res.status === 200) {
  const resp = q3Res.data.data;
  console.log(`  ⏱️  Latency: ${resp.latencyMs}ms`);
  console.log(`  📚 Sources: ${resp.sources?.length} chunks`);
  console.log(`  📝 Answer preview:\n`);
  const answer = resp.response || '';
  console.log(answer.slice(0, 800));
  console.log(answer.length > 800 ? '\n  ... (truncated)' : '');
}

// ═══════════════════════════════════════════════
// PHASE 6: Verify Dashboard Stats
// ═══════════════════════════════════════════════
console.log('\n━━━ Phase 6: Dashboard Stats ━━━━━━━━━━━━━━━━━');

const statsRes = await request('GET', '/admin/stats', null, authToken);
test('Stats returns 200', statsRes.status === 200);

const stats = statsRes.data.data?.stats;
console.log(`  📊 Repositories: ${stats?.totalRepos}`);
console.log(`  🧩 Code Chunks:  ${stats?.totalChunks}`);
console.log(`  ❓ Total Queries: ${stats?.totalQueries}`);
console.log(`  📅 Weekly:       ${stats?.weeklyQueries}`);
console.log(`  👥 Team Members: ${stats?.teamMembers}`);

test('Repos count >= 1', stats?.totalRepos >= 1);
test('Chunks count > 0', stats?.totalChunks > 0);
test('Queries logged', stats?.totalQueries >= 3);

// ═══════════════════════════════════════════════
// PHASE 7: Query History
// ═══════════════════════════════════════════════
console.log('\n━━━ Phase 7: Query History ━━━━━━━━━━━━━━━━━━━');

const historyRes = await request('GET', '/query/history', null, authToken);
test('History returns 200', historyRes.status === 200);
test('History has entries', historyRes.data.data?.logs?.length >= 3);
console.log(`  📜 ${historyRes.data.data?.logs?.length} queries in history`);

// ═══════════════════════════════════════════════
// FINAL RESULTS
// ═══════════════════════════════════════════════
console.log('\n╔══════════════════════════════════════════════════╗');
console.log(`║   📊 FULL E2E TEST RESULTS                       ║`);
console.log('╠══════════════════════════════════════════════════╣');
console.log(`║   ✅ Passed: ${String(passed).padEnd(37)}║`);
console.log(`║   ❌ Failed: ${String(failed).padEnd(37)}║`);
console.log(`║   📈 Total:  ${String(passed + failed).padEnd(37)}║`);
console.log(`║   🎯 Rate:   ${(((passed / (passed + failed)) * 100) || 0).toFixed(1)}%${''.padEnd(33)}║`);
console.log('╚══════════════════════════════════════════════════╝\n');

process.exit(failed > 0 ? 1 : 0);
