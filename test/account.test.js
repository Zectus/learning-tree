const test = require('node:test');
const assert = require('node:assert/strict');
const { loadApp } = require('./harness');

function cloudSession(app, getUsername) {
  const reads = [];
  app.window.cloud = {
    getUsername,
    getLibrary: async uid => { reads.push('library:' + uid); return {}; },
    getProgress: async uid => { reads.push('progress:' + uid); return {}; },
  };
  return reads;
}

test('restored session shows signed in and starts sync before the username arrives', async () => {
  const app = loadApp();
  try {
    let resolveUsername;
    const reads = cloudSession(app, () => new Promise(resolve => { resolveUsername = resolve; }));
    const restored = app.window.handleCloudAuthChange({ uid: 'u1', email: 'a@b.co' });
    assert.equal(app.ev('state.accountUser.uid'), 'u1');
    assert.equal(app.document.getElementById('account-name-display').textContent, 'a@b.co');
    assert.equal(app.document.getElementById('account-form-panel').classList.contains('hidden'), true);
    assert.deepEqual(reads, ['library:u1', 'progress:u1']);

    resolveUsername('bob');
    await restored;
    assert.equal(app.document.getElementById('account-name-display').textContent, 'bob');
    assert.match(app.document.querySelector('#btn-account-menu .toolbar-label').textContent, /bob/);
    assert.deepEqual(reads, ['library:u1', 'progress:u1']);
  } finally {
    await new Promise(resolve => setImmediate(resolve));
    app.dom.window.close();
  }
});

test('username lookup failure keeps the restored session signed in', async () => {
  const app = loadApp();
  try {
    cloudSession(app, async () => { throw new Error('offline'); });
    await app.window.handleCloudAuthChange({ uid: 'u1', email: 'a@b.co' });
    assert.equal(app.ev('state.accountUser.uid'), 'u1');
    assert.equal(app.document.getElementById('account-name-display').textContent, 'a@b.co');
  } finally {
    await new Promise(resolve => setImmediate(resolve));
    app.dom.window.close();
  }
});

test('late usernames cannot replace a newer account or restore a signed-out session', async () => {
  const app = loadApp();
  try {
    const pending = {};
    cloudSession(app, uid => new Promise(resolve => { pending[uid] = resolve; }));
    const first = app.window.handleCloudAuthChange({ uid: 'u1', email: 'a@b.co' });
    const second = app.window.handleCloudAuthChange({ uid: 'u2', email: 'b@b.co' });
    pending.u1('old-name');
    await first;
    assert.equal(app.ev('state.accountUser.uid'), 'u2');
    assert.equal(app.document.getElementById('account-name-display').textContent, 'b@b.co');

    await app.window.handleCloudAuthChange(null);
    pending.u2('late-name');
    await second;
    assert.equal(app.ev('state.accountUser'), null);
    assert.equal(app.document.getElementById('account-form-panel').classList.contains('hidden'), false);
  } finally {
    await new Promise(resolve => setImmediate(resolve));
    app.dom.window.close();
  }
});

test('auth session hint persists, avoids redundant refreshes, and loads cloud on demand for guests', async () => {
  const app = loadApp();
  try {
    let localReads = 0;
    const origGetItem = app.window.Storage.prototype.getItem;
    app.window.Storage.prototype.getItem = function (key) {
      if (key === 'tree-library' || key === 'tree-progress') localReads++;
      return origGetItem.call(this, key);
    };
    await app.window.handleCloudAuthChange(null);
    assert.equal(localReads, 0);
    assert.equal(app.window.localStorage.getItem('tree-cloud-session'), '0');
    app.window.Storage.prototype.getItem = origGetItem;

    // Guest opening account triggers lazy cloud loader and sign-in awaits it.
    let loadCalls = 0;
    const reads = [];
    app.window.ensureCloudLoaded = async () => {
      loadCalls++;
      app.window.cloud = {
        getUsername: async () => 'bob',
        getLibrary: async uid => { reads.push('library:' + uid); return { t1: { name: 'Saved', savedAt: 1, data: { nodes: [] } } }; },
        getProgress: async uid => { reads.push('progress:' + uid); return {}; },
        signIn: async () => {},
      };
    };
    app.document.getElementById('btn-account-menu').click();
    assert.equal(loadCalls, 1);
    await new Promise(resolve => setImmediate(resolve));

    await app.window.handleCloudAuthChange({ uid: 'u1', email: 'a@b.co' });
    assert.equal(app.window.localStorage.getItem('tree-cloud-session'), '1');
    assert.deepEqual(reads, ['library:u1', 'progress:u1']);

    // Re-applying the same signed-in user (e.g. username update) must not re-fetch cloud blobs.
    app.ev("applyAccountUser({ uid: 'u1', email: 'a@b.co', username: 'bob2' })");
    assert.deepEqual(reads, ['library:u1', 'progress:u1']);

    // Opening My Trees shortly after cloud fetch renders immediately without re-downloading.
    await app.ev('openLibraryModal()');
    assert.deepEqual(reads, ['library:u1', 'progress:u1']);
    assert.equal(app.document.querySelectorAll('#library-grid .library-card').length, 1);
  } finally {
    await new Promise(resolve => setImmediate(resolve));
    app.dom.window.close();
  }
});

test('username lookup fires before library/progress and cached username renders immediately on return', async () => {
  const app = loadApp();
  try {
    const order = [];
    app.window.cloud = {
      getUsername: async uid => { order.push('username:' + uid); return 'ada'; },
      getLibrary: async uid => { order.push('library:' + uid); return {}; },
      getProgress: async uid => { order.push('progress:' + uid); return {}; },
      signOutUser: async () => {},
    };
    await app.window.handleCloudAuthChange({ uid: 'u1', email: 'ada@example.com' });
    assert.deepEqual(order, ['username:u1', 'library:u1', 'progress:u1']);
    assert.equal(app.document.getElementById('account-name-display').textContent, 'ada');

    // Simulate a fresh page reload with the persisted username cache: toolbar shows username before RTDB resolves.
    let resolveUsername;
    app.ev('state.accountUser = null;');
    app.window.cloud.getUsername = () => new Promise(resolve => { resolveUsername = resolve; });
    const restore = app.window.handleCloudAuthChange({ uid: 'u1', email: 'ada@example.com' });
    assert.equal(app.document.getElementById('account-name-display').textContent, 'ada');
    assert.match(app.document.querySelector('#btn-account-menu .toolbar-label').textContent, /ada/);
    resolveUsername('ada');
    await restore;

    // Sign-out clears the cached profile.
    await app.window.handleCloudAuthChange(null);
    assert.equal(app.window.localStorage.getItem('tree-cloud-profile'), null);
  } finally {
    await new Promise(resolve => setImmediate(resolve));
    app.dom.window.close();
  }
});

test('cloud library uses lightweight index + on-demand single-tree fetch instead of downloading every tree upfront', async () => {
  const app = loadApp();
  try {
    const fullTrees = {
      t1: {
        name: 'Quantum Mechanics',
        savedAt: 200,
        data: {
          topic: 'Quantum Mechanics',
          language: 'English',
          nodes: [
            { id: 'n1', label: 'Wavefunctions', content: '=== SECTION 1: Big lesson ===' },
            { id: 'n2', label: 'Operators', requires: ['n1'], content: '=== SECTION 1: Another big lesson ===' },
          ],
        },
      },
      t2: {
        name: 'Linear Algebra',
        savedAt: 100,
        data: {
          topic: 'Linear Algebra',
          language: 'English',
          nodes: [{ id: 'v1', label: 'Vectors', content: '=== SECTION 1: Vectors ===' }],
        },
      },
    };
    const fetchedFull = [];
    const indexWrites = [];
    app.window.cloud = {
      getUsername: async () => 'ada',
      getLibrary: async () => { throw new Error('Should not download whole library blob'); },
      getLibraryKeys: async () => ['t1', 't2'],
      getLibraryIndex: async () => ({
        t1: {
          name: 'Quantum Mechanics',
          savedAt: 200,
          topic: 'Quantum Mechanics',
          language: 'English',
          nodeCount: 2,
          signature: 'wavefunctions',
          nodeLabels: ['Wavefunctions', 'Operators'],
        },
        t2: {
          name: 'Linear Algebra',
          savedAt: 100,
          topic: 'Linear Algebra',
          language: 'English',
          nodeCount: 1,
          signature: 'vectors',
          nodeLabels: ['Vectors'],
        },
      }),
      getLibraryEntryMeta: async () => { throw new Error('Should not fetch header when index is present'); },
      getLibraryEntry: async (uid, id) => { fetchedFull.push(id); return fullTrees[id]; },
      setLibraryIndexEntry: async (uid, id, summary) => { indexWrites.push({ id, summary }); return true; },
      getProgress: async () => ({
        wavefunctions: { Wavefunctions: { done: true } },
      }),
    };

    await app.window.handleCloudAuthChange({ uid: 'u1', email: 'ada@example.com' });
    await app.ev('libraryCloudInFlight?.promise');
    assert.deepEqual(fetchedFull, []);
    assert.equal(app.ev('libraryReady'), true);

    await app.ev('openLibraryModal()');
    const cards = [...app.document.querySelectorAll('#library-grid .library-card')];
    assert.equal(cards.length, 2);
    assert.match(cards[0].textContent, /Quantum Mechanics/);
    assert.match(cards[0].textContent, /2 nodes/);
    assert.match(cards[0].textContent, /1\/2 complete/);
    assert.deepEqual(fetchedFull, [], 'Rendering My Trees must not download full trees');

    // Clicking Open fetches ONLY the selected tree (t1), never t2.
    await app.ev("openLibraryEntry('t1')");
    assert.deepEqual(fetchedFull, ['t1']);
    assert.equal(app.ev('state.libraryId'), 't1');
    assert.equal(app.ev('state.topic'), 'Quantum Mechanics');
    assert.equal(app.ev('state.nodes.size'), 2);
    assert.equal(app.ev('libraryCache.t1._summaryOnly'), undefined);
    assert.equal(app.ev('libraryCache.t2._summaryOnly'), true);

    // Reopening the same already-loaded tree reuses the in-memory copy with zero extra fetches.
    app.ev("openLibraryEntry('t1')");
    assert.deepEqual(fetchedFull, ['t1']);
    assert.ok(indexWrites.some(w => w.id === 't1' && w.summary.signature === 'wavefunctions'));
  } finally {
    await new Promise(resolve => setImmediate(resolve));
    app.dom.window.close();
  }
});

test('unindexed cloud trees stream progressively in batches without flashing empty state', async () => {
  const app = loadApp();
  try {
    const keys = ['t1', 't2', 't3', 't4', 't5', 't6', 't7', 't8'];
    const pendingMeta = new Map();
    const indexBackfills = [];
    app.window.cloud = {
      getUsername: async () => 'ada',
      getLibrary: async () => { throw new Error('Should not download whole library blob'); },
      getLibraryKeys: async () => keys,
      getLibraryIndex: async () => ({}),
      getLibraryEntryMeta: (uid, id) => new Promise(resolve => { pendingMeta.set(id, resolve); }),
      updateLibraryIndexEntries: async (uid, summaries) => { indexBackfills.push(summaries); return true; },
      getProgress: async () => ({}),
    };

    app.ev("state.accountUser = { uid: 'u1', email: 'ada@example.com', username: 'ada' }");
    const openPromise = app.ev('openLibraryModal()');
    await new Promise(resolve => setImmediate(resolve));

    // While batches are still in flight, modal shows loading status rather than "No saved trees yet".
    assert.equal(app.document.getElementById('library-empty').classList.contains('hidden'), true);
    assert.ok(app.document.querySelector('#library-grid .library-loading'));
    assert.equal(pendingMeta.size, 6, 'First batch requests 6 headers at a time');

    // Resolving the first batch renders those 6 cards immediately before batch 2 even completes.
    for (let i = 1; i <= 6; i++) {
      pendingMeta.get('t' + i)({ name: 'Tree ' + i, savedAt: i * 10, language: 'English', nodeCount: i });
    }
    await new Promise(resolve => setImmediate(resolve));
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(app.document.querySelectorAll('#library-grid .library-card').length, 6);
    assert.equal(pendingMeta.size, 8, 'Second batch started for remaining 2 keys');

    // Resolving the remaining 2 completes the list.
    pendingMeta.get('t7')({ name: 'Tree 7', savedAt: 70, builtinId: 'math_banach_spaces_and_bounded_operators', collectionId: 'math_banach_spaces_and_bounded_operators' });
    pendingMeta.get('t8')({ name: 'Tree 8', savedAt: 80, language: 'Español', nodeCount: 3 });
    await openPromise;

    assert.equal(app.ev('libraryReady'), true);
    assert.equal(app.document.querySelectorAll('#library-grid .library-card').length, 8);
    assert.ok(indexBackfills.some(b => b.t7 && b.t7.builtinId === 'math_banach_spaces_and_bounded_operators'));
  } finally {
    await new Promise(resolve => setImmediate(resolve));
    app.dom.window.close();
  }
});

test('summary-only cloud entries rename and delete without downloading full data, and duplicate on demand', async () => {
  const app = loadApp();
  try {
    const ops = [];
    app.window.cloud = {
      getLibraryKeys: async () => ['t1'],
      getLibraryIndex: async () => ({
        t1: { name: 'Original', savedAt: 100, topic: 'Original', nodeCount: 2, signature: 'a', nodeLabels: ['A', 'B'] },
      }),
      getLibraryEntryMeta: async () => null,
      getLibraryEntry: async (uid, id) => {
        ops.push(['getLibraryEntry', id]);
        return { name: 'Renamed', savedAt: 100, data: { topic: 'Original', nodes: [{ id: 'a', label: 'A' }, { id: 'b', label: 'B', requires: ['a'] }] } };
      },
      patchLibraryEntryMeta: async (uid, id, patch) => { ops.push(['patchLibraryEntryMeta', id, patch]); },
      setLibraryEntry: async (uid, id, entry) => { ops.push(['setLibraryEntry', id, entry.name]); },
      removeLibraryEntry: async (uid, id) => { ops.push(['removeLibraryEntry', id]); },
      setLibraryIndexEntry: async (uid, id, summary) => { ops.push(['setLibraryIndexEntry', id, summary ? summary.name : null]); return true; },
    };

    app.ev("state.accountUser = { uid: 'u1', email: 'ada@example.com' }");
    await app.ev('refreshLibraryFromSource()');
    assert.equal(app.ev('libraryCache.t1._summaryOnly'), true);

    // Rename patches metadata in place without fetching full data.
    const renameP = app.ev("renameLibraryEntry('t1')");
    await new Promise(resolve => setImmediate(resolve));
    app.submitDialog('Renamed');
    await renameP;
    assert.equal(ops.some(o => o[0] === 'getLibraryEntry'), false);
    assert.equal(ops.some(o => o[0] === 'patchLibraryEntryMeta' && o[1] === 't1' && o[2].name === 'Renamed'), true);

    // Duplicate fetches only t1 on demand and saves the copy.
    await app.ev("duplicateLibraryEntry('t1')");
    assert.equal(ops.filter(o => o[0] === 'getLibraryEntry').length, 1);
    const dupWrite = ops.find(o => o[0] === 'setLibraryEntry');
    assert.ok(dupWrite);
    const dupId = dupWrite[1];

    // Delete removes the entry directly without fetching full data.
    app.ev(`libraryCache[${JSON.stringify(dupId)}]._summaryOnly = true`);
    const delP = app.ev(`deleteLibraryEntry(${JSON.stringify(dupId)})`);
    await new Promise(resolve => setImmediate(resolve));
    app.submitDialog(true);
    await delP;
    assert.equal(ops.filter(o => o[0] === 'getLibraryEntry').length, 1);
    assert.equal(ops.some(o => o[0] === 'removeLibraryEntry' && o[1] === dupId), true);
  } finally {
    await new Promise(resolve => setImmediate(resolve));
    app.dom.window.close();
  }
});

test('cloud progress loads the active tree first and streams remaining trees progressively', async () => {
  const app = loadApp();
  try {
    app.window.__json = app.fixture('mini-tree.json');
    app.ev('loadFromJSON(JSON.parse(__json))');

    const requested = [];
    const pending = new Map();
    app.window.cloud = {
      getProgress: async () => { throw new Error('Should not download whole progress blob'); },
      getProgressKeys: async () => ['other_tree_1', 'alpha', 'other_tree_2'],
      getProgressForTree: (uid, encSig) => {
        requested.push(encSig);
        return new Promise(resolve => { pending.set(encSig, resolve); });
      },
    };

    app.ev("state.accountUser = { uid: 'u1', email: 'ada@example.com' }");
    const refresh = app.ev('refreshProgressFromSource()');
    await new Promise(resolve => setImmediate(resolve));

    // Active tree ('alpha') is requested FIRST, before other trees.
    assert.deepEqual(requested, ['alpha']);
    pending.get('alpha')({ Alpha: { done: true } });
    await new Promise(resolve => setImmediate(resolve));
    await new Promise(resolve => setImmediate(resolve));

    // Active tree progress is already restored on screen while other trees are still in flight!
    assert.equal(app.ev('state.nodes.get(1).done'), true);
    assert.deepEqual(requested, ['alpha', 'other_tree_1', 'other_tree_2']);

    pending.get('other_tree_1')({ Root1: { done: true } });
    pending.get('other_tree_2')({ Root2: { done: true } });
    await refresh;

    assert.equal(app.ev('progressReady'), true);
    assert.equal(app.ev('progressCache.other_tree_1.Root1.done'), true);
    assert.equal(app.ev('progressCache.other_tree_2.Root2.done'), true);
  } finally {
    await new Promise(resolve => setImmediate(resolve));
    app.dom.window.close();
  }
});

test('a forgotten password can be reset by email, without revealing which emails have accounts', async () => {
  const app = loadApp();
  try {
    const sent = [];
    app.window.cloud = { sendPasswordReset: async email => { sent.push(email); if (email === 'nobody@example.com') throw Object.assign(new Error('x'), { code: 'auth/user-not-found' }); } };
    const press = () => app.ev('submitPasswordReset()');
    await press();
    assert.deepEqual(sent, []);
    assert.match(app.document.getElementById('account-error').textContent, /Type your email/);
    for (const email of ['ada@example.com', 'nobody@example.com']) {
      app.document.getElementById('account-email-input').value = email;
      await press();
      assert.equal(app.document.getElementById('account-error').classList.contains('hidden'), true);
    }
    assert.deepEqual(sent, ['ada@example.com', 'nobody@example.com']);
    assert.match(app.toasts().join(' '), /If that email has an account/);
  } finally { app.dom.window.close(); }
});

test('deleting an account asks twice, erases it, and leaves nothing of it in the browser', async () => {
  const app = loadApp();
  const settle = () => new Promise(resolve => setTimeout(resolve, 5));
  try {
    const calls = [];
    app.window.cloud = { signsInWithPassword: () => true, deleteAccount: async args => { calls.push({ ...args }); if (args.password !== 'right') throw Object.assign(new Error('x'), { code: 'auth/wrong-password' }); } };
    app.ev("state.accountUser = { uid: 'u1', email: 'a@example.com', username: 'Ada' }; showSignedInPanel(state.accountUser)");
    assert.equal(app.document.getElementById('btn-delete-account').classList.contains('hidden'), false);
    app.window.localStorage.setItem('tree-library-exit-u1', '{}');
    app.window.localStorage.setItem('tree-progress-unsent-u1', '[]');
    app.ev("loadFromJSON({ nodes: [{ id: 'a', label: 'A' }] })");

    let done = app.ev('submitDeleteAccount()');
    await settle(); app.submitDialog(false); await done;
    assert.deepEqual(calls, []);

    for (const password of ['wrong', 'right']) {
      done = app.ev('submitDeleteAccount()');
      await settle(); app.submitDialog(true);
      await settle();
      assert.equal(app.document.getElementById('app-dialog-input').type, 'password');
      app.submitDialog(password);
      await done;
      if (password === 'wrong') {
        assert.match(app.document.getElementById('account-error').textContent, /incorrect/);
        assert.equal(app.ev('state.nodes.size'), 1);
      }
    }
    assert.deepEqual(calls.at(-1), { password: 'right', username: 'Ada' });
    assert.equal(app.ev('state.nodes.size'), 0);
    assert.equal(app.window.localStorage.getItem('tree-library-exit-u1'), null);
    assert.equal(app.window.localStorage.getItem('tree-progress-unsent-u1'), null);
    app.ev("showSignedOutPanel()");
    assert.equal(app.document.getElementById('btn-delete-account').classList.contains('hidden'), true);
  } finally { app.dom.window.close(); }
});
