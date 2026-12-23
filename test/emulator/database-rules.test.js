// Live Firebase Realtime Database Emulator tests for database.rules.json.
// Run via: npm run test:rules
const test = require('node:test');
const assert = require('node:assert/strict');

const EMULATOR_HOST = process.env.FIREBASE_DATABASE_EMULATOR_HOST || '127.0.0.1:9000';
const PROJECT_ID = process.env.GCLOUD_PROJECT || 'demo-learning-tree';
const NAMESPACE = `${PROJECT_ID}-default-rtdb`;

function b64url(obj) {
  return Buffer.from(JSON.stringify(obj)).toString('base64url');
}

// Unsigned JWT accepted by the local Firebase RTDB emulator to simulate an
// authenticated Firebase Auth user with the given uid.
function emulatorToken(uid) {
  const now = Math.floor(Date.now() / 1000);
  const header = b64url({ alg: 'none', typ: 'JWT' });
  const payload = b64url({
    iss: `https://securetoken.google.com/${PROJECT_ID}`,
    aud: PROJECT_ID,
    sub: uid,
    user_id: uid,
    auth_time: now,
    iat: now,
    exp: now + 3600,
    firebase: { sign_in_provider: 'password' },
  });
  return `${header}.${payload}.`;
}

async function rtdb(method, dbPath, { auth = null, body } = {}) {
  const cleanPath = dbPath.replace(/^\/+/, '');
  const params = new URLSearchParams({ ns: NAMESPACE });
  const headers = {};
  if (auth === 'owner') headers.Authorization = 'Bearer owner';
  else if (typeof auth === 'string') params.set('auth', emulatorToken(auth));
  const url = `http://${EMULATOR_HOST}/${cleanPath}.json?${params.toString()}`;
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  const res = await fetch(url, {
    method,
    headers,
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  let json = null;
  try { json = JSON.parse(text); } catch {}
  return { status: res.status, ok: res.ok, json, text };
}

test.beforeEach(async () => {
  const res = await rtdb('DELETE', '/', { auth: 'owner' });
  assert.equal(res.ok, true, `Failed to clear emulator DB: ${res.status} ${res.text}`);
});

test('unauthenticated requests are denied everywhere', async () => {
  assert.equal((await rtdb('GET', '/')).status, 401);
  assert.equal((await rtdb('GET', '/users/u1')).status, 401);
  assert.equal((await rtdb('PUT', '/users/u1/username', { body: 'alice' })).status, 401);
  assert.equal((await rtdb('GET', '/usernames/alice')).status, 401);
  assert.equal((await rtdb('PUT', '/usernames/alice', { body: 'u1' })).status, 401);
});

test('per-user isolation blocks cross-user reads and writes', async () => {
  const seed = await rtdb('PUT', '/users/u1/username', { auth: 'u1', body: 'Alice' });
  assert.equal(seed.ok, true, seed.text);

  const selfRead = await rtdb('GET', '/users/u1/username', { auth: 'u1' });
  assert.equal(selfRead.ok, true);
  assert.equal(selfRead.json, 'Alice');

  // Another user cannot read or write u1's subtree.
  assert.equal((await rtdb('GET', '/users/u1', { auth: 'u2' })).status, 401);
  assert.equal((await rtdb('GET', '/users/u1/username', { auth: 'u2' })).status, 401);
  assert.equal((await rtdb('PUT', '/users/u1/username', { auth: 'u2', body: 'Mallory' })).status, 401);
  assert.equal((await rtdb('PUT', '/users/u1/unknownField', { auth: 'u1', body: 'nope' })).status, 401);
});

test('username claims enforce non-enumeration, uniqueness, ownership, and format', async () => {
  // Root /usernames is not readable even when signed in.
  assert.equal((await rtdb('GET', '/usernames', { auth: 'u1' })).status, 401);

  // Valid individual read + claim for own uid succeeds.
  assert.equal((await rtdb('GET', '/usernames/alice_1', { auth: 'u1' })).ok, true);
  assert.equal((await rtdb('PUT', '/usernames/alice_1', { auth: 'u1', body: 'u1' })).ok, true);

  // Claiming an already taken username fails (even by the same or another user).
  assert.equal((await rtdb('PUT', '/usernames/alice_1', { auth: 'u2', body: 'u2' })).status, 401);
  assert.equal((await rtdb('PUT', '/usernames/alice_1', { auth: 'u1', body: 'u1' })).status, 401);

  // Only its owner can give a username back (deleting an account does this).
  assert.equal((await rtdb('PUT', '/usernames/leaving_1', { auth: 'u1', body: 'u1' })).ok, true);
  assert.equal((await rtdb('DELETE', '/usernames/leaving_1', { auth: 'u2' })).status, 401);
  assert.equal((await rtdb('DELETE', '/usernames/leaving_1', { auth: 'u1' })).ok, true);

  // Cannot claim a username for someone else's uid.
  assert.equal((await rtdb('PUT', '/usernames/bob_1', { auth: 'u1', body: 'u2' })).status, 401);

  // Invalid username key formats are rejected.
  assert.equal((await rtdb('PUT', '/usernames/ab', { auth: 'u1', body: 'u1' })).status, 401);
  assert.equal((await rtdb('PUT', '/usernames/UpperCase', { auth: 'u1', body: 'u1' })).status, 401);

  // Display username validation under /users/$uid/username.
  assert.equal((await rtdb('PUT', '/users/u1/username', { auth: 'u1', body: 'Alice_1' })).ok, true);
  assert.equal((await rtdb('PUT', '/users/u1/username', { auth: 'u1', body: 'ab' })).status, 401);
  assert.equal((await rtdb('PUT', '/users/u1/username', { auth: 'u1', body: 'bad name!' })).status, 401);
});

test('library and libraryIndex enforce schema validation and reject unexpected fields', async () => {
  const validTree = {
    name: 'Calculus',
    savedAt: 1700000000000,
    customName: true,
    data: {
      treeId: '11111111-2222-4333-8444-555555555555',
      topic: 'Calculus',
      nodes: [{ id: 'limits', label: 'Limits' }],
    },
  };
  assert.equal((await rtdb('PUT', '/users/u1/library/t1', { auth: 'u1', body: validTree })).ok, true);

  const validBuiltin = {
    name: 'Complex Numbers',
    savedAt: 1700000000001,
    builtinId: 'math_complex_numbers',
    data: { topic: 'Complex Numbers', collectionId: 'math_complex_numbers' },
  };
  assert.equal((await rtdb('PUT', '/users/u1/library/t2', { auth: 'u1', body: validBuiltin })).ok, true);

  // Reject missing required fields, overly long name, or extra properties.
  assert.equal((await rtdb('PUT', '/users/u1/library/bad1', { auth: 'u1', body: { name: 'Missing data', savedAt: 1 } })).status, 401);
  assert.equal((await rtdb('PUT', '/users/u1/library/bad2', { auth: 'u1', body: { ...validTree, name: 'x'.repeat(201) } })).status, 401);
  assert.equal((await rtdb('PUT', '/users/u1/library/bad3', { auth: 'u1', body: { ...validTree, injected: true } })).status, 401);

  // Valid libraryIndex summary (including stable treeId and nodeIds) succeeds.
  const validSummary = {
    name: 'Calculus',
    savedAt: 1700000000000,
    customName: true,
    topic: 'Calculus',
    language: 'English',
    treeId: '11111111-2222-4333-8444-555555555555',
    nodeCount: 1,
    signature: 'limits',
    nodeLabels: ['Limits'],
    nodeIds: ['limits'],
  };
  assert.equal((await rtdb('PUT', '/users/u1/libraryIndex/t1', { auth: 'u1', body: validSummary })).ok, true);
  assert.equal((await rtdb('PUT', '/users/u1/libraryIndex/bad', { auth: 'u1', body: { ...validSummary, unknownProp: 1 } })).status, 401);
  assert.equal((await rtdb('PUT', '/users/u1/libraryIndex/badLen', { auth: 'u1', body: { ...validSummary, treeId: 'a'.repeat(121) } })).status, 401);
});

test('progress rules allow stable treeId/builtinId node records and reject malformed payloads', async () => {
  const validProgress = {
    done: true,
    notes: 'Remember epsilon-delta.',
    scrollTop: 420,
    updatedAt: 1700000000000,
    sessionAnswers: { 1: 'A' },
    bonusAnswers: { 1: 'B' },
    drawing: [{ color: 'default', points: [[10, 20], [30, 40]] }],
  };
  const treeKey = encodeURIComponent('tree:11111111-2222-4333-8444-555555555555');
  assert.equal((await rtdb('PUT', `/users/u1/progress/${treeKey}/limits`, { auth: 'u1', body: validProgress })).ok, true);

  const builtinKey = encodeURIComponent('builtin:math_complex_numbers');
  assert.equal((await rtdb('PUT', `/users/u1/progress/${builtinKey}/imaginary_unit`, { auth: 'u1', body: { done: true } })).ok, true);

  // Malformed progress payloads are rejected.
  assert.equal((await rtdb('PUT', `/users/u1/progress/${treeKey}/bad_done`, { auth: 'u1', body: { done: 'yes' } })).status, 401);
  assert.equal((await rtdb('PUT', `/users/u1/progress/${treeKey}/bad_notes`, { auth: 'u1', body: { notes: 'a'.repeat(100001) } })).status, 401);
  assert.equal((await rtdb('PUT', `/users/u1/progress/${treeKey}/bad_field`, { auth: 'u1', body: { done: true, extra: 123 } })).status, 401);

  // Another user cannot read or tamper with u1's progress.
  assert.equal((await rtdb('GET', `/users/u1/progress/${treeKey}`, { auth: 'u2' })).status, 401);
  assert.equal((await rtdb('PUT', `/users/u1/progress/${treeKey}/limits`, { auth: 'u2', body: { done: false } })).status, 401);
});

test('tracks rules validate study track schema and enforce per-user isolation', async () => {
  const validTrack = {
    kind: 'track',
    name: 'Fourier Analysis for Physics Majors',
    tagline: 'From calculus + QM to rigorous Fourier transforms',
    description: 'A 4-tree bridge from classical Fourier transforms to functional analysis.',
    background: 'Comfortable with calculus and QM; needs formal rigor on convergence and inner products.',
    language: 'English',
    targetId: 'math_fourier_transforms_and_convolution',
    savedAt: 1700000000000,
    trees: [
      { id: 'math_classical_fourier_series_and_transforms', note: 'Formalize the transforms you use in QM.' },
      { id: 'custom_signal_processing', name: 'Signal Processing Bridge', stage: 'university', scope: 'Sampling and discrete transforms.', custom: true, requires: ['math_classical_fourier_series_and_transforms'] },
    ],
  };
  assert.equal((await rtdb('PUT', '/users/u1/tracks/trk1', { auth: 'u1', body: validTrack })).ok, true);

  const readBack = await rtdb('GET', '/users/u1/tracks/trk1', { auth: 'u1' });
  assert.equal(readBack.ok, true);
  assert.equal(readBack.json.name, validTrack.name);

  // Reject missing required fields, wrong kind, oversized fields, and extra properties.
  assert.equal((await rtdb('PUT', '/users/u1/tracks/bad1', { auth: 'u1', body: { name: 'No trees', savedAt: 1 } })).status, 401);
  assert.equal((await rtdb('PUT', '/users/u1/tracks/bad2', { auth: 'u1', body: { ...validTrack, kind: 'not-track' } })).status, 401);
  assert.equal((await rtdb('PUT', '/users/u1/tracks/bad3', { auth: 'u1', body: { ...validTrack, name: 'x'.repeat(201) } })).status, 401);
  assert.equal((await rtdb('PUT', '/users/u1/tracks/bad4', { auth: 'u1', body: { ...validTrack, extraField: true } })).status, 401);

  // Another user cannot read or tamper with u1's tracks.
  assert.equal((await rtdb('GET', '/users/u1/tracks/trk1', { auth: 'u2' })).status, 401);
  assert.equal((await rtdb('PUT', '/users/u1/tracks/trk1', { auth: 'u2', body: validTrack })).status, 401);
});
