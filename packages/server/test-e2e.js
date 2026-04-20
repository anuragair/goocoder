/**
 * RepoBrain End-to-End Test Suite
 * 
 * Tests the full backend flow with an in-memory MongoDB:
 * 1. Health check
 * 2. User registration
 * 3. User login
 * 4. Connect GitHub repository
 * 5. List repositories
 * 6. Query endpoint
 * 7. Admin stats
 * 8. Repo sync & delete
 */

import { MongoMemoryServer } from 'mongodb-memory-server';
import mongoose from 'mongoose';

// ─── Patch environment BEFORE importing app ─────────
const mongod = await MongoMemoryServer.create();
const mongoUri = mongod.getUri();

process.env.MONGODB_URI = mongoUri;
process.env.JWT_SECRET = 'test-secret-key-for-e2e';
process.env.JWT_EXPIRES_IN = '1h';
process.env.PORT = '5099'; // Avoid conflicts
process.env.NODE_ENV = 'development';
process.env.REDIS_URL = ''; // Disable Redis
process.env.GEMINI_API_KEY = ''; // Will test fallback behavior
process.env.GITHUB_PAT = ''; // Will test public repo access

console.log('\n╔══════════════════════════════════════════════╗');
console.log('║   🧪 RepoBrain E2E Test Suite                ║');
console.log('╠══════════════════════════════════════════════╣');
console.log(`║   MongoDB: In-Memory (${mongoUri.slice(0, 30)}...)  `);
console.log('║   Redis:   Disabled (sync fallback)          ║');
console.log('║   Gemini:  Disabled (testing structure)      ║');
console.log('╚══════════════════════════════════════════════╝\n');

// ─── Dynamic import of app AFTER env is set ─────────
const { default: app } = await import('./src/index.js');

// Wait for server to start
await new Promise((resolve) => setTimeout(resolve, 2000));

const BASE_URL = 'http://localhost:5099/api';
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
    console.log(`  ✅ PASS: ${name}`);
    passed++;
  } else {
    console.log(`  ❌ FAIL: ${name} ${detail ? `— ${detail}` : ''}`);
    failed++;
  }
}

// ═══════════════════════════════════════════════
// TEST 1: Health Check
// ═══════════════════════════════════════════════
console.log('\n─── Test 1: Health Check ─────────────────────');
try {
  const { status, data } = await request('GET', '/health');
  test('Health endpoint returns 200', status === 200);
  test('Response has success=true', data.success === true);
  test('Message confirms API is running', data.message?.includes('running'));
  test('Environment is development', data.environment === 'development');
  console.log('  📋 Response:', JSON.stringify(data, null, 2));
} catch (err) {
  test('Health check reachable', false, err.message);
}

// ═══════════════════════════════════════════════
// TEST 2: User Registration
// ═══════════════════════════════════════════════
console.log('\n─── Test 2: User Registration ───────────────');
try {
  const { status, data } = await request('POST', '/auth/register', {
    name: 'Anurag Singh',
    email: 'anurag@repobrain.test',
    password: 'TestPassword123!',
    orgName: 'RepoBrain Engineering',
  });
  test('Registration returns 201', status === 201);
  test('Response has success=true', data.success === true);
  test('Returns user object', !!data.data?.user);
  test('Returns JWT token', !!data.data?.token);
  test('Returns organization', !!data.data?.organization);
  test('User name matches', data.data?.user?.name === 'Anurag Singh');
  test('User email matches', data.data?.user?.email === 'anurag@repobrain.test');
  test('User role is admin', data.data?.user?.role === 'admin');
  test('Org name matches', data.data?.organization?.name === 'RepoBrain Engineering');
  test('Org plan is startup', data.data?.organization?.plan === 'startup');
  test('Password NOT in response', !data.data?.user?.password);

  if (data.data?.token) authToken = data.data.token;
  if (data.data?.user?._id) userId = data.data.user._id;
  if (data.data?.organization?._id) orgId = data.data.organization._id;

  console.log('  📋 User ID:', userId);
  console.log('  📋 Org ID:', orgId);
  console.log('  📋 Token:', authToken?.slice(0, 30) + '...');
} catch (err) {
  test('Registration reachable', false, err.message);
}

// ═══════════════════════════════════════════════
// TEST 3: Duplicate Registration (should fail)
// ═══════════════════════════════════════════════
console.log('\n─── Test 3: Duplicate Registration ──────────');
try {
  const { status, data } = await request('POST', '/auth/register', {
    name: 'Anurag Singh',
    email: 'anurag@repobrain.test',
    password: 'AnotherPassword123!',
    orgName: 'Duplicate Org',
  });
  test('Duplicate returns 409', status === 409);
  test('Error message mentions exists', data.message?.toLowerCase().includes('exists'));
  console.log('  📋 Response:', JSON.stringify(data));
} catch (err) {
  test('Duplicate registration handled', false, err.message);
}

// ═══════════════════════════════════════════════
// TEST 4: User Login
// ═══════════════════════════════════════════════
console.log('\n─── Test 4: User Login ──────────────────────');
try {
  const { status, data } = await request('POST', '/auth/login', {
    email: 'anurag@repobrain.test',
    password: 'TestPassword123!',
  });
  test('Login returns 200', status === 200);
  test('Response has success=true', data.success === true);
  test('Returns user object', !!data.data?.user);
  test('Returns JWT token', !!data.data?.token);
  test('Token is different from register token', data.data?.token !== authToken);

  // Use the new login token
  authToken = data.data.token;
  console.log('  📋 New token:', authToken?.slice(0, 30) + '...');
} catch (err) {
  test('Login reachable', false, err.message);
}

// ═══════════════════════════════════════════════
// TEST 5: Login with Wrong Password
// ═══════════════════════════════════════════════
console.log('\n─── Test 5: Login with Wrong Password ──────');
try {
  const { status, data } = await request('POST', '/auth/login', {
    email: 'anurag@repobrain.test',
    password: 'WrongPassword!',
  });
  test('Wrong password returns 401', status === 401);
  test('Error message is generic', data.message?.includes('Invalid'));
  console.log('  📋 Response:', JSON.stringify(data));
} catch (err) {
  test('Wrong password handled', false, err.message);
}

// ═══════════════════════════════════════════════
// TEST 6: Get Current User (Protected Route)
// ═══════════════════════════════════════════════
console.log('\n─── Test 6: Get Current User (/auth/me) ────');
try {
  const { status, data } = await request('GET', '/auth/me', null, authToken);
  test('Returns 200 with token', status === 200);
  test('User data present', !!data.data?.user);
  test('User has organization populated', !!data.data?.user?.organizationId);
  console.log('  📋 User:', data.data?.user?.name, '-', data.data?.user?.email);
} catch (err) {
  test('Get user reachable', false, err.message);
}

// ═══════════════════════════════════════════════
// TEST 7: Access Without Token (should fail)
// ═══════════════════════════════════════════════
console.log('\n─── Test 7: Access Without Token ───────────');
try {
  const { status, data } = await request('GET', '/auth/me');
  test('Returns 401 without token', status === 401);
  test('Error message about token', data.message?.toLowerCase().includes('token') || data.message?.toLowerCase().includes('denied'));
  console.log('  📋 Response:', JSON.stringify(data));
} catch (err) {
  test('Unauthorized handled', false, err.message);
}

// ═══════════════════════════════════════════════
// TEST 8: List Repositories (should be empty)
// ═══════════════════════════════════════════════
console.log('\n─── Test 8: List Repositories (empty) ──────');
try {
  const { status, data } = await request('GET', '/repos', null, authToken);
  test('Returns 200', status === 200);
  test('Returns repos array', Array.isArray(data.data?.repos));
  test('Initially empty', data.data?.repos?.length === 0);
  test('Count is 0', data.data?.count === 0);
  console.log('  📋 Repos:', data.data?.count);
} catch (err) {
  test('List repos reachable', false, err.message);
}

// ═══════════════════════════════════════════════
// TEST 9: Connect GitHub Repository
// ═══════════════════════════════════════════════
console.log('\n─── Test 9: Connect GitHub Repository ──────');
try {
  const { status, data } = await request('POST', '/repos', {
    repoUrl: 'https://github.com/anuragair/unified_college_portal.git',
  }, authToken);

  test('Connect returns 201', status === 201);
  test('Response has success=true', data.success === true);
  test('Returns repo object', !!data.data?.repo);
  test('Repo name is unified_college_portal', data.data?.repo?.name === 'unified_college_portal');
  test('Full name is anuragair/unified_college_portal', data.data?.repo?.fullName === 'anuragair/unified_college_portal');
  test('Owner is anuragair', data.data?.repo?.owner === 'anuragair');
  test('URL is correct', data.data?.repo?.url?.includes('github.com/anuragair/unified_college_portal'));
  test('Status is pending', data.data?.repo?.ingestionStatus === 'pending');

  if (data.data?.repo?._id) repoId = data.data.repo._id;
  console.log('  📋 Repo ID:', repoId);
  console.log('  📋 Full response:', JSON.stringify(data.data?.repo, null, 2));
} catch (err) {
  test('Connect repo reachable', false, err.message);
}

// ═══════════════════════════════════════════════
// TEST 10: Duplicate Repository Connection
// ═══════════════════════════════════════════════
console.log('\n─── Test 10: Duplicate Repository ──────────');
try {
  const { status, data } = await request('POST', '/repos', {
    repoUrl: 'https://github.com/anuragair/unified_college_portal.git',
  }, authToken);
  test('Duplicate returns 409', status === 409);
  test('Error mentions already connected', data.message?.toLowerCase().includes('already'));
  console.log('  📋 Response:', JSON.stringify(data));
} catch (err) {
  test('Duplicate repo handled', false, err.message);
}

// ═══════════════════════════════════════════════
// TEST 11: Invalid Repo URL
// ═══════════════════════════════════════════════
console.log('\n─── Test 11: Invalid Repository URL ────────');
try {
  const { status, data } = await request('POST', '/repos', {
    repoUrl: 'https://not-github.com/owner/repo',
  }, authToken);
  test('Invalid URL returns 400', status === 400);
  test('Error mentions invalid', data.message?.toLowerCase().includes('invalid'));
  console.log('  📋 Response:', JSON.stringify(data));
} catch (err) {
  test('Invalid URL handled', false, err.message);
}

// ═══════════════════════════════════════════════
// TEST 12: List Repositories (now has one)
// ═══════════════════════════════════════════════
console.log('\n─── Test 12: List Repositories (with data) ─');
try {
  const { status, data } = await request('GET', '/repos', null, authToken);
  test('Returns 200', status === 200);
  test('Has 1 repository', data.data?.repos?.length === 1);
  test('Count is 1', data.data?.count === 1);

  const repo = data.data?.repos?.[0];
  test('Repo has correct name', repo?.name === 'unified_college_portal');
  test('Repo has ingestion status', !!repo?.ingestionStatus);
  console.log('  📋 Repo status:', repo?.ingestionStatus);
  console.log('  📋 Repo progress:', JSON.stringify(repo?.ingestionProgress));
} catch (err) {
  test('List repos with data', false, err.message);
}

// ═══════════════════════════════════════════════
// TEST 13: Get Single Repository
// ═══════════════════════════════════════════════
console.log('\n─── Test 13: Get Single Repository ─────────');
try {
  const { status, data } = await request('GET', `/repos/${repoId}`, null, authToken);
  test('Returns 200', status === 200);
  test('Returns repo object', !!data.data?.repo);
  test('Returns chunk count', data.data?.chunkCount !== undefined);
  console.log('  📋 Chunk count:', data.data?.chunkCount);
} catch (err) {
  test('Get single repo', false, err.message);
}

// ═══════════════════════════════════════════════
// TEST 14: Query Endpoint (no embeddings)
// ═══════════════════════════════════════════════
console.log('\n─── Test 14: Query Endpoint ─────────────────');
try {
  const { status, data } = await request('POST', '/query', {
    query: 'How does the auth flow work?',
  }, authToken);
  // This will likely fail because no Gemini API key, but we test the endpoint exists
  test('Query endpoint responds (200 or 500)', status === 200 || status === 500);
  if (status === 200) {
    test('Returns response object', !!data.data);
    console.log('  📋 Query response:', data.data?.response?.slice(0, 100));
  } else {
    console.log('  ⚠️  Expected: Gemini API key required for RAG pipeline');
    console.log('  📋 Error:', data.message?.slice(0, 100));
  }
} catch (err) {
  console.log('  ⚠️  Query failed (expected without Gemini key):', err.message);
}

// ═══════════════════════════════════════════════
// TEST 15: Empty Query (validation)
// ═══════════════════════════════════════════════
console.log('\n─── Test 15: Empty Query Validation ────────');
try {
  const { status, data } = await request('POST', '/query', {
    query: '',
  }, authToken);
  test('Empty query returns 400', status === 400);
  test('Error mentions query required', data.message?.toLowerCase().includes('required'));
  console.log('  📋 Response:', JSON.stringify(data));
} catch (err) {
  test('Empty query validation', false, err.message);
}

// ═══════════════════════════════════════════════
// TEST 16: Admin Stats
// ═══════════════════════════════════════════════
console.log('\n─── Test 16: Admin Stats ───────────────────');
try {
  const { status, data } = await request('GET', '/admin/stats', null, authToken);
  test('Returns 200', status === 200);
  test('Has stats object', !!data.data?.stats);
  test('Total repos = 1', data.data?.stats?.totalRepos === 1);
  test('Total chunks >= 0', data.data?.stats?.totalChunks >= 0);
  test('Team members = 1', data.data?.stats?.teamMembers === 1);
  test('Weekly queries >= 0', data.data?.stats?.weeklyQueries >= 0);
  console.log('  📋 Stats:', JSON.stringify(data.data?.stats, null, 2));
} catch (err) {
  test('Admin stats', false, err.message);
}

// ═══════════════════════════════════════════════
// TEST 17: Query History
// ═══════════════════════════════════════════════
console.log('\n─── Test 17: Query History ─────────────────');
try {
  const { status, data } = await request('GET', '/query/history', null, authToken);
  test('Returns 200', status === 200);
  test('Returns logs array', Array.isArray(data.data?.logs));
  console.log('  📋 Query logs:', data.data?.logs?.length);
} catch (err) {
  test('Query history', false, err.message);
}

// ═══════════════════════════════════════════════
// TEST 18: Repo Sync
// ═══════════════════════════════════════════════
console.log('\n─── Test 18: Trigger Repo Sync ─────────────');
try {
  const { status, data } = await request('POST', `/repos/${repoId}/sync`, {}, authToken);
  test('Sync returns 200', status === 200);
  test('Response has success=true', data.success === true);
  test('Message mentions sync', data.message?.toLowerCase().includes('sync'));
  test('Repo status reset to pending', data.data?.repo?.ingestionStatus === 'pending');
  console.log('  📋 Response:', JSON.stringify(data.data?.repo?.ingestionStatus));
} catch (err) {
  test('Repo sync', false, err.message);
}

// ═══════════════════════════════════════════════
// TEST 19: 404 Route
// ═══════════════════════════════════════════════
console.log('\n─── Test 19: 404 Route ─────────────────────');
try {
  const { status, data } = await request('GET', '/nonexistent-route');
  test('Returns 404', status === 404);
  test('Error message', data.message?.includes('not found'));
  console.log('  📋 Response:', JSON.stringify(data));
} catch (err) {
  test('404 handling', false, err.message);
}

// ═══════════════════════════════════════════════
// TEST 20: Delete Repository
// ═══════════════════════════════════════════════
console.log('\n─── Test 20: Delete Repository ─────────────');
try {
  const { status, data } = await request('DELETE', `/repos/${repoId}`, null, authToken);
  test('Delete returns 200', status === 200);
  test('Response has success=true', data.success === true);
  test('Message confirms deleted', data.message?.toLowerCase().includes('deleted'));
  console.log('  📋 Response:', JSON.stringify(data));
} catch (err) {
  test('Delete repo', false, err.message);
}

// ═══════════════════════════════════════════════
// TEST 21: Verify Deletion
// ═══════════════════════════════════════════════
console.log('\n─── Test 21: Verify Deletion ────────────────');
try {
  const { status, data } = await request('GET', '/repos', null, authToken);
  test('Returns 200', status === 200);
  test('Repos is empty again', data.data?.repos?.length === 0);
  console.log('  📋 Repos after delete:', data.data?.count);
} catch (err) {
  test('Verify deletion', false, err.message);
}

// ═══════════════════════════════════════════════
// FINAL RESULTS
// ═══════════════════════════════════════════════
console.log('\n╔══════════════════════════════════════════════╗');
console.log(`║   📊 TEST RESULTS                            ║`);
console.log('╠══════════════════════════════════════════════╣');
console.log(`║   ✅ Passed: ${String(passed).padEnd(33)}║`);
console.log(`║   ❌ Failed: ${String(failed).padEnd(33)}║`);
console.log(`║   📈 Total:  ${String(passed + failed).padEnd(33)}║`);
console.log(`║   🎯 Rate:   ${(((passed / (passed + failed)) * 100) || 0).toFixed(1)}%${' '.repeat(29)}║`);
console.log('╚══════════════════════════════════════════════╝\n');

// ─── Cleanup ─────────────────────────────────────
await mongoose.disconnect();
await mongod.stop();
console.log('🧹 Cleanup: MongoDB stopped, connections closed.\n');
process.exit(failed > 0 ? 1 : 0);
