const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { loadApp, ROOT } = require('./harness');

const tick = (ms = 0) => new Promise(resolve => setTimeout(resolve, ms));

function loadTree(app, fixture) {
  app.window.__json = app.fixture(fixture);
  return app.ev('loadFromJSON(JSON.parse(__json))');
}

/* ── H1: Failed cloud library load must never overwrite account library ── */
test('H1: failed cloud library load blocks writes, retries load, and never wipes cloud library', async () => {
  const app = loadApp();
  try {
    loadTree(app, 'mini-tree.json');
    let getCalls = 0;
    const writes = [];
    app.window.cloud = {
      getLibrary: async () => { getCalls++; throw new Error('offline'); },
      setLibrary: async (...args) => { writes.push(['setLibrary', ...args]); },
      setLibraryEntry: async (...args) => { writes.push(['setLibraryEntry', ...args]); },
      removeLibraryEntry: async (...args) => { writes.push(['removeLibraryEntry', ...args]); },
      updateLibraryEntries: async (...args) => { writes.push(['updateLibraryEntries', ...args]); },
    };
    app.ev("state.accountUser = { uid: 'u1', email: 'a@b.co' }");
    await app.ev('refreshLibraryFromSource()');
    assert.equal(app.ev('libraryReady'), false);
    assert.equal(app.ev('libraryLoadFailed'), true);
    assert.equal(getCalls, 1);

    // Attempting to save while cloud load is failed retries getLibrary, still fails, and performs zero writes.
    await app.ev('saveCurrentTreeToLibrary()');
    assert.equal(getCalls, 2);
    assert.deepEqual(writes, []);
    assert.equal(app.ev('state.libraryId'), null);
    assert.match(app.toasts().join(' '), /Couldn't reach your saved trees/);

    // Once connection recovers, save retries load, preserves existing cloud trees, and writes only the new entry.
    app.window.cloud.getLibrary = async () => ({
      existing1: { name: 'Other Device Tree', savedAt: 100, data: { topic: 'Other', nodes: [{ id: 'a', label: 'A' }] } },
    });
    const saveP = app.ev('saveCurrentTreeToLibrary()');
    await new Promise(resolve => setImmediate(resolve));
    app.submitDialog('Recovered Save');
    await saveP;
    assert.equal(app.ev('libraryReady'), true);
    assert.equal(app.ev('libraryLoadFailed'), false);
    assert.equal(writes.length, 1);
    assert.equal(writes[0][0], 'setLibraryEntry');
    assert.equal(writes[0][1], 'u1');
    const savedId = writes[0][2];
    assert.equal(writes[0][3].name, 'Recovered Save');
    assert.ok(app.ev('libraryCache.existing1'));

    // Rename, duplicate, and delete each touch only a single entry (no whole-library setLibrary).
    const renameP = app.ev(`renameLibraryEntry(${JSON.stringify(savedId)})`);
    await new Promise(resolve => setImmediate(resolve));
    app.submitDialog('Renamed Save');
    await renameP;
    assert.equal(writes[1][0], 'setLibraryEntry');
    assert.equal(writes[1][2], savedId);
    assert.equal(writes[1][3].name, 'Renamed Save');

    await app.ev(`duplicateLibraryEntry(${JSON.stringify(savedId)})`);
    assert.equal(writes[2][0], 'setLibraryEntry');
    const dupId = writes[2][2];
    assert.notEqual(dupId, savedId);

    const delP = app.ev(`deleteLibraryEntry(${JSON.stringify(dupId)})`);
    await new Promise(resolve => setImmediate(resolve));
    app.submitDialog(true);
    await delP;
    assert.equal(writes[3][0], 'removeLibraryEntry');
    assert.equal(writes[3][2], dupId);
    assert.equal(writes.some(w => w[0] === 'setLibrary'), false);
  } finally {
    app.dom.window.close();
  }
});

/* ── H2: Failed cloud progress load must never seed local data or overwrite cloud ── */
test('H2: failed cloud progress load shows error, skips local seeding, and blocks cloud flush', async () => {
  const app = loadApp();
  try {
    // Seed local guest progress before signing in.
    app.window.localStorage.setItem('tree-progress', JSON.stringify({
      alpha: { Alpha: { done: true } },
    }));
    const writes = [];
    app.window.cloud = {
      getProgress: async () => { throw new Error('network down'); },
      setProgress: async (...args) => { writes.push(['setProgress', ...args]); },
      updateProgressTrees: async (...args) => { writes.push(['updateProgressTrees', ...args]); },
      setProgressForTree: async (...args) => { writes.push(['setProgressForTree', ...args]); },
    };
    app.ev("state.accountUser = { uid: 'u1', email: 'a@b.co' }");
    await app.ev('refreshProgressFromSource()');
    assert.equal(app.ev('progressReady'), false);
    assert.equal(app.ev('progressLoadFailed'), true);
    assert.deepEqual(writes, []);
    assert.match(app.toasts().join(' '), /Couldn't load your progress/);

    // Subsequent edits and tab-hide flush must NOT overwrite cloud while progressReady is false.
    loadTree(app, 'mini-tree.json');
    app.ev('state.nodes.get(1).done = true; autoSaveProgress()');
    await app.ev('flushProgress()');
    assert.deepEqual(writes, []);
    assert.equal(app.ev('progressPending'), true);
  } finally {
    app.dom.window.close();
  }
});

/* ── H3: Per-tree progress writes and fresh-account merge avoid whole-blob clobbering ── */
test('H3: cloud progress flush updates only dirty trees and fresh-account seeding merges per entry', async () => {
  const app = loadApp();
  try {
    const progressPatches = [];
    const libraryMerges = [];
    app.window.cloud = {
      getProgress: async () => ({
        other_tree: { Root: { done: true } },
      }),
      updateProgressTrees: async (uid, patch) => { progressPatches.push({ uid, patch }); },
      setProgress: async () => { throw new Error('Should not overwrite whole progress blob'); },
      getLibrary: async () => ({}),
      updateLibraryEntries: async (uid, entries) => { libraryMerges.push({ uid, entries }); },
      setLibrary: async () => { throw new Error('Should not overwrite whole library blob'); },
    };
    app.window.localStorage.setItem('tree-library', JSON.stringify({
      local1: { name: 'Local Tree', savedAt: 10, data: { topic: 'Local', nodes: [{ id: 'a', label: 'A' }] } },
    }));
    app.ev("state.accountUser = { uid: 'u2', email: 'b@b.co' }");
    await app.ev('refreshProgressFromSource()');
    await app.ev('refreshLibraryFromSource()');

    // Fresh-account library seeding uses updateLibraryEntries instead of setLibrary.
    assert.equal(libraryMerges.length, 1);
    assert.equal(libraryMerges[0].uid, 'u2');
    assert.ok(libraryMerges[0].entries.local1);

    // Modifying mini-tree progress flushes ONLY mini-tree's stable treeId key, leaving other_tree untouched.
    loadTree(app, 'mini-tree.json');
    app.ev('state.nodes.get(1).done = true; autoSaveProgress()');
    await app.ev('flushProgress()');
    assert.equal(progressPatches.length, 1);
    assert.equal(progressPatches[0].uid, 'u2');
    const expectedKey = app.ev('toFirebaseKey(progressTreeKey())');
    assert.match(expectedKey, /^tree%3A[0-9a-f-]+$/);
    assert.deepEqual(Object.keys(progressPatches[0].patch), [expectedKey]);
    assert.equal(progressPatches[0].patch[expectedKey].a.done, true);
  } finally {
    app.dom.window.close();
  }
});

/* ── M1 & L1: Non-string node labels and HTML attribute escaping ── */
test('M1 & L1: non-string labels coerce safely and svEsc escapes quotes and non-strings', () => {
  const app = loadApp();
  try {
    const ok = app.ev("loadFromJSON({ topic: 'Numbers', nodes: [{ id: '1', label: 42 }, { id: '2', label: null, requires: ['1'] }] })");
    assert.equal(ok, true);
    assert.equal(app.ev('state.nodes.get(1).label'), '42');
    assert.equal(app.ev('state.nodes.get(2).label'), '');
    assert.equal(app.ev('treeSignature()'), '42');

    assert.equal(app.ev(`svEsc('a"b\\'c<d>&')`), 'a&quot;b&#39;c&lt;d&gt;&amp;');
    assert.equal(app.ev('svEsc(null)'), '');
    assert.equal(app.ev('svEsc(123)'), '123');
  } finally {
    app.dom.window.close();
  }
});

/* ── M3: Unsaved edits to a linked tree are preserved before another tree replaces the canvas ── */
test('M3: opening another saved tree preserves unsaved edits on the currently linked tree', async () => {
  const app = loadApp();
  try {
    app.ev(`libraryCache = {
      t1: { name: 'Tree One', savedAt: 100, data: { topic: 'One', nodes: [{ id: 'a', label: 'A' }] } },
      t2: { name: 'Tree Two', savedAt: 200, data: { topic: 'Two', nodes: [{ id: 'b', label: 'B' }] } },
    }; writeLocalLibrary(libraryCache);`);

    app.ev("openLibraryEntry('t1')");
    assert.equal(app.ev('state.libraryId'), 't1');
    app.ev("state.nodes.get(1)._sessionTxt = 'Edited lesson content'");

    // Switching to t2 must preserve t1's edited lesson instead of discarding it.
    app.ev("openLibraryEntry('t2')");
    assert.equal(app.ev('state.libraryId'), 't2');
    assert.equal(app.ev('state.topic'), 'Two');
    const stored = JSON.parse(app.window.localStorage.getItem('tree-library'));
    assert.equal(stored.t1.data.nodes[0].content, 'Edited lesson content');
  } finally {
    app.dom.window.close();
  }
});

/* ── M4: Pinned JSXGraph version and SRI + crossOrigin on CDN loaders ── */
test('M4: CDN scripts and stylesheets use pinned versions, SRI hashes, and anonymous CORS', () => {
  const app = loadApp();
  try {
    assert.doesNotMatch(app.ev('JSXGRAPH_URL'), /jsxgraph@1\//);
    assert.match(app.ev('JSXGRAPH_URL'), /jsxgraph@1\.\d+\.\d+\//);
    assert.match(app.ev('JSXGRAPH_CSS'), /jsxgraph@1\.\d+\.\d+\//);

    // Trigger KaTeX and graph lib injection and verify integrity + crossOrigin attributes.
    app.ev('loadKatex().catch(() => {})');
    app.ev("loadGraphLibs('function2d').catch(() => {})");
    app.ev("loadGraphLibs('surface3d').catch(() => {})");

    const externalTags = [...app.document.head.querySelectorAll('script[src^="https://"], link[href^="https://"]')];
    assert.ok(externalTags.length >= 6);
    for (const tag of externalTags) {
      assert.match(tag.integrity, /^sha384-[A-Za-z0-9+/=]+$/, `missing SRI on ${tag.src || tag.href}`);
      assert.equal(tag.crossOrigin, 'anonymous', `missing crossOrigin on ${tag.src || tag.href}`);
    }
  } finally {
    app.dom.window.close();
  }
});

/* ── M5: Firebase Realtime Database rules are committed and enforce isolation/validation ── */
test('M5: database.rules.json and firebase.json enforce per-user access control and schema validation', () => {
  const fb = JSON.parse(fs.readFileSync(path.join(ROOT, 'firebase.json'), 'utf8'));
  assert.equal(fb.database.rules, 'database.rules.json');

  const rules = JSON.parse(fs.readFileSync(path.join(ROOT, 'database.rules.json'), 'utf8'));
  assert.equal(rules.rules['.read'], false);
  assert.equal(rules.rules['.write'], false);
  assert.equal(rules.rules.users.$uid['.read'], 'auth != null && auth.uid === $uid');
  assert.equal(rules.rules.users.$uid['.write'], 'auth != null && auth.uid === $uid');
  assert.equal(rules.rules.usernames['.read'], undefined, 'root /usernames must not be enumerable');
  assert.equal(rules.rules.usernames.$key['.read'], 'auth != null');
  assert.match(rules.rules.usernames.$key['.write'], /!data\.exists\(\)/);
  assert.ok(rules.rules.users.$uid.library.$treeId['.validate']);
  assert.ok(rules.rules.users.$uid.library.$treeId.customName['.validate']);
  assert.ok(rules.rules.users.$uid.libraryIndex.$treeId['.validate']);
  assert.ok(rules.rules.users.$uid.progress.$treeSig.$nodeKey['.validate']);
});

/* ── L2: Export defers URL.revokeObjectURL instead of revoking synchronously ── */
test('L2: exportToJSON defers blob URL revocation so large downloads are not aborted', async () => {
  const app = loadApp();
  try {
    loadTree(app, 'mini-tree.json');
    let revoked = false;
    app.window.URL.createObjectURL = () => 'blob:export-test';
    app.window.URL.revokeObjectURL = () => { revoked = true; };
    app.window.HTMLAnchorElement.prototype.click = () => {};

    app.ev('exportToJSON(false)');
    assert.equal(revoked, false, 'URL should not be revoked synchronously during click');
  } finally {
    app.dom.window.close();
  }
});

/* ── Stable treeId UUID + node slugs + backward-compatible migration ── */
test('stable treeId UUIDs and node slugs isolate colliding roots, survive renames, and migrate legacy progress', async () => {
  const app = loadApp();
  try {
    // Seed legacy signature + node-label progress as written by older versions.
    app.window.localStorage.setItem('tree-progress', JSON.stringify({
      intro: { Intro: { done: true, notes: 'legacy note' }, 'Topic A': { done: true } },
    }));
    await app.ev('refreshProgressFromSource()');

    // Load a legacy tree (no treeId): restores legacy progress by signature + label.
    app.ev("loadFromJSON({ topic: 'Course 1', nodes: [{ id: 'n_root', label: 'Intro' }, { id: 'n_a', label: 'Topic A', requires: ['n_root'] }] })");
    assert.equal(app.ev('state.nodes.get(1).done'), true);
    assert.equal(app.ev('state.nodes.get(1)._notes'), 'legacy note');
    assert.equal(app.ev('state.nodes.get(2).done'), true);

    // Saving progress mints a stable UUID treeId and writes under tree:<uuid> + node slugs.
    app.ev("state.nodes.get(1)._notes = 'updated note'; autoSaveProgress()");
    const treeId1 = app.ev('state.treeId');
    assert.match(treeId1, /^[0-9a-f-]{36}$/);
    assert.equal(app.ev('progressTreeKey()'), `tree:${treeId1}`);
    assert.equal(app.ev('progressCache[progressTreeKey()].n_root.notes'), 'updated note');

    // Save to My Trees, rename BOTH the root node and child node, save again, and reload: progress stays intact!
    const saveP = app.ev('saveCurrentTreeToLibrary()');
    await new Promise(resolve => setImmediate(resolve));
    app.submitDialog('Course 1');
    await saveP;
    const libId1 = app.ev('state.libraryId');
    assert.equal(app.ev(`libraryCache[${JSON.stringify(libId1)}].data.treeId`), treeId1);

    app.ev("state.nodes.get(1).label = 'Renamed Root'; state.nodes.get(2).label = 'Renamed Child';");
    await app.ev('saveCurrentTreeToLibrary()');
    app.ev('clearMap()');
    app.ev(`openLibraryEntry(${JSON.stringify(libId1)})`);
    assert.equal(app.ev('state.treeId'), treeId1);
    assert.equal(app.ev('state.nodes.get(1).done'), true);
    assert.equal(app.ev('state.nodes.get(1)._notes'), 'updated note');
    assert.equal(app.ev('state.nodes.get(2).done'), true);

    // Duplicating a saved tree mints a distinct treeId so progress is independent.
    await app.ev(`duplicateLibraryEntry(${JSON.stringify(libId1)})`);
    const ids = JSON.parse(app.ev('JSON.stringify(Object.keys(libraryCache))'));
    const dupId = ids.find(id => id !== libId1);
    const dupTreeId = app.ev(`libraryCache[${JSON.stringify(dupId)}].data.treeId`);
    assert.match(dupTreeId, /^[0-9a-f-]{36}$/);
    assert.notEqual(dupTreeId, treeId1);

    // Two distinct custom trees sharing the exact same root label do not collide on progress.
    app.ev("loadFromJSON({ treeId: '11111111-1111-4111-8111-111111111111', topic: 'Tree A', nodes: [{ id: 'start', label: 'Foundations' }] })");
    app.ev('state.nodes.get(1).done = true; autoSaveProgress()');
    app.ev("loadFromJSON({ treeId: '22222222-2222-4222-8222-222222222222', topic: 'Tree B', nodes: [{ id: 'start', label: 'Foundations' }] })");
    assert.equal(app.ev('state.nodes.get(1).done'), false);

    // Interactively added nodes receive a stable slug that survives renaming.
    const addedSlug = app.ev("const n = doAddNode(); n.label = 'First Name'; n.done = true; autoSaveProgress(); n.label = 'Second Name'; n.slug");
    assert.ok(addedSlug && addedSlug.startsWith('node_'));
    assert.equal(app.ev(`progressCache[progressTreeKey()][${JSON.stringify(addedSlug)}].done`), true);
  } finally {
    app.dom.window.close();
  }
});

/* ── CSP hardening & zero inline scripts/handlers in index.html ── */
test('CSP meta tag restricts script sources with zero inline scripts or event handlers in index.html', () => {
  const html = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
  const cspMatch = html.match(/<meta\s+http-equiv="Content-Security-Policy"\s+content="([^"]+)"/i);
  assert.ok(cspMatch, 'index.html must include a Content-Security-Policy meta tag');
  const csp = cspMatch[1];
  const scriptSrc = csp.match(/script-src\s+([^;]+)/)?.[1] || '';
  assert.ok(scriptSrc.includes("'self'"));
  assert.ok(scriptSrc.includes('https://cdn.jsdelivr.net'));
  assert.ok(scriptSrc.includes('https://cdn.plot.ly'));
  assert.ok(scriptSrc.includes('https://www.gstatic.com'));
  assert.equal(scriptSrc.includes("'unsafe-inline'"), false, 'script-src must not allow unsafe-inline');
  assert.equal(scriptSrc.includes("'unsafe-eval'"), false, 'script-src must not allow unsafe-eval');
  assert.match(csp, /object-src\s+'none'/);
  assert.match(csp, /base-uri\s+'self'/);

  // Every <script> in index.html must load an external file (no inline script bodies).
  const scripts = [...html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/gi)];
  assert.ok(scripts.length > 0);
  for (const [, attrs, body] of scripts) {
    assert.match(attrs, /\bsrc="/, 'inline <script> found in index.html');
    assert.equal(body.trim(), '', 'non-empty <script> body found in index.html');
  }
  // No inline on* event handlers (such as onload="this.media='all'").
  assert.equal(/\son[a-z]+\s*=/i.test(html), false, 'inline event handler attribute found in index.html');

  // Deferred stylesheets still flip to media="all" when their load event fires.
  const app = loadApp();
  try {
    const deferred = [...app.document.querySelectorAll('link[data-defer-css]')];
    assert.ok(deferred.length >= 6);
    assert.equal(deferred[0].media, 'print');
    deferred[0].dispatchEvent(new app.window.Event('load'));
    assert.equal(deferred[0].media, 'all');
  } finally {
    app.dom.window.close();
  }
});

/* ── Tightened node-prompt.js size and contract checks ── */
test('node-prompt.js stays compact while retaining all format, graph, callout, and review rules', () => {
  const promptPath = path.join(ROOT, 'js/learn/node-prompt.js');
  const size = fs.statSync(promptPath).size;
  assert.ok(size < 28000, `Expected node-prompt.js < 28 KB, got ${size} bytes`);

  const app = loadApp();
  try {
    loadTree(app, 'mini-tree.json');
    const prompt = app.ev("buildPrompt(2, '')");
    for (const token of [
      '=== SECTION 1:', '=== SECTION N:', '[QUESTION N]', '[ANSWER: X]', '[BONUS 1]',
      '[TABLE]', '[TIMELINE]', '[CALLOUT]', '[REF:', '[GRAPH]',
      'function2d', 'parametric2d', 'surface3d', 'vectorfield2d',
      'aspect: equal', 'point:', 'segment:', 'slider:', 'fill:',
      'PLAN FIRST', 'DOCUMENT STRUCTURE', 'QUESTION CONSTRUCTION RULES', 'FINAL REVIEW',
      'they are the default',
    ]) {
      assert.ok(prompt.includes(token), `Missing expected prompt rule/token: ${token}`);
    }
  } finally {
    app.dom.window.close();
  }
});

/* ── IndexedDB guest local library with migration, pagehide staging, and cross-tab sync ── */
function createFakeIndexedDB(initialStores = {}) {
  const dbs = new Map();
  if (Object.keys(initialStores).length) {
    dbs.set('learning-tree-local', new Map([['library', new Map(Object.entries(initialStores))]]));
  }
  const schedule = fn => setTimeout(fn, 0);
  let failOpen = false;
  let failWrites = false;

  const api = {
    _dbs: dbs,
    _setFailOpen(v) { failOpen = v; },
    _setFailWrites(v) { failWrites = v; },
    open(name) {
      const req = { result: null, error: null, onupgradeneeded: null, onsuccess: null, onerror: null, onblocked: null };
      schedule(() => {
        if (failOpen) {
          req.error = new Error('IDB blocked');
          req.onerror?.({ target: req });
          return;
        }
        const existed = dbs.has(name);
        if (!existed) dbs.set(name, new Map());
        const stores = dbs.get(name);
        const db = {
          objectStoreNames: { contains: s => stores.has(s) },
          createObjectStore(s) { stores.set(s, new Map()); return {}; },
          close() {},
          transaction(storeName) {
            const tx = { oncomplete: null, onerror: null, onabort: null, error: null };
            const map = stores.get(storeName);
            const ops = [];
            let scheduled = false;
            const finish = () => {
              if (scheduled) return;
              scheduled = true;
              schedule(() => {
                if (failWrites && ops.some(o => o.kind !== 'cursor')) {
                  tx.error = new Error('QuotaExceededError');
                  tx.onerror?.({ target: tx });
                  return;
                }
                for (const op of ops) {
                  if (op.kind === 'put') map.set(op.key, structuredClone(op.val));
                  else if (op.kind === 'delete') map.delete(op.key);
                  else if (op.kind === 'clear') map.clear();
                }
                tx.oncomplete?.({ target: tx });
              });
            };
            tx.objectStore = () => ({
              put(val, key) { ops.push({ kind: 'put', key, val }); finish(); return {}; },
              delete(key) { ops.push({ kind: 'delete', key }); finish(); return {}; },
              clear() { ops.push({ kind: 'clear' }); finish(); return {}; },
              openCursor() {
                const creq = { result: null, onsuccess: null, onerror: null };
                const entries = [...map.entries()];
                let idx = 0;
                const step = () => {
                  schedule(() => {
                    if (idx < entries.length) {
                      const [key, value] = entries[idx++];
                      creq.result = { key, value: structuredClone(value), continue: step };
                    } else {
                      creq.result = null;
                    }
                    creq.onsuccess?.({ target: creq });
                  });
                };
                step();
                return creq;
              },
            });
            return tx;
          },
        };
        req.result = db;
        if (!existed) req.onupgradeneeded?.({ target: req });
        req.onsuccess?.({ target: req });
      });
      return req;
    },
  };
  return api;
}

test('IndexedDB guest library migrates localStorage entries, stages pagehide saves, syncs across tabs, and falls back if blocked', async () => {
  const app = loadApp();
  try {
    const fakeIdb = createFakeIndexedDB();
    app.window.indexedDB = fakeIdb;
    const posted = [];
    app.ev(`localLibraryChannel = { postMessage: msg => window.__posted.push(msg) }`);
    app.window.__posted = posted;

    // Seed legacy localStorage library entry; refreshing migrates it to IDB and clears localStorage['tree-library'].
    app.window.localStorage.setItem('tree-library', JSON.stringify({
      legacy1: { name: 'Legacy Tree', savedAt: 100, data: { topic: 'Legacy', nodes: [{ id: 'a', label: 'A' }] } },
    }));
    await app.ev('refreshLibraryFromSource()');
    assert.equal(app.ev('libraryCache.legacy1.name'), 'Legacy Tree');
    assert.equal(app.window.localStorage.getItem('tree-library'), null, 'localStorage quota should be freed after IDB migration');
    assert.equal(fakeIdb._dbs.get('learning-tree-local').get('library').get('legacy1').name, 'Legacy Tree');

    // Interactive save writes to IDB and broadcasts cross-tab sync (both BroadcastChannel and storage ping).
    loadTree(app, 'mini-tree.json');
    const saveP = app.ev('saveCurrentTreeToLibrary()');
    await new Promise(resolve => setImmediate(resolve));
    app.submitDialog('Saved In IDB');
    await saveP;
    const savedId = app.ev('state.libraryId');
    assert.equal(fakeIdb._dbs.get('learning-tree-local').get('library').get(savedId).name, 'Saved In IDB');
    assert.equal(app.window.localStorage.getItem('tree-library'), null);
    assert.ok(app.window.localStorage.getItem('tree-library-sync'));
    assert.ok(posted.some(m => m.type === 'library-changed'));

    // Simulate an interrupted pagehide save (only synchronous pending buffer survived tab kill).
    app.ev("state.nodes.get(1)._sessionTxt = 'Autosaved on exit'");
    fakeIdb._setFailWrites(true);
    app.window.dispatchEvent(new app.window.Event('pagehide'));
    const pending = JSON.parse(app.window.localStorage.getItem('tree-library-local-pending'));
    assert.equal(pending[savedId].data.nodes[0].content, 'Autosaved on exit');

    // On next reload (IDB healthy again), pending buffer replays into IDB and clears itself.
    fakeIdb._setFailWrites(false);
    await app.ev('refreshLibraryFromSource()');
    assert.equal(app.window.localStorage.getItem('tree-library-local-pending'), null);
    assert.equal(
      fakeIdb._dbs.get('learning-tree-local').get('library').get(savedId).data.nodes[0].content,
      'Autosaved on exit'
    );

    // Signing into a fresh cloud account seeds guest trees directly from IndexedDB.
    const cloudSeeded = [];
    app.window.cloud = {
      getLibrary: async () => ({}),
      updateLibraryEntries: async (uid, entries) => { cloudSeeded.push({ uid, entries }); },
    };
    app.ev("state.accountUser = { uid: 'new_user', email: 'new@example.com' }");
    await app.ev('refreshLibraryFromSource()');
    assert.equal(cloudSeeded.length, 1);
    assert.ok(cloudSeeded[0].entries.legacy1);
    assert.ok(cloudSeeded[0].entries[savedId]);
  } finally {
    app.dom.window.close();
  }

  // Fallback: if indexedDB.open fails, guest saves fall back cleanly to localStorage.
  const app2 = loadApp();
  try {
    const brokenIdb = createFakeIndexedDB();
    brokenIdb._setFailOpen(true);
    app2.window.indexedDB = brokenIdb;
    loadTree(app2, 'mini-tree.json');
    const save2P = app2.ev('saveCurrentTreeToLibrary()');
    await new Promise(resolve => setImmediate(resolve));
    app2.submitDialog('Fallback Tree');
    await save2P;
    const ls = JSON.parse(app2.window.localStorage.getItem('tree-library'));
    assert.equal(Object.values(ls)[0].name, 'Fallback Tree');
  } finally {
    app2.dom.window.close();
  }
});

/* ── Firebase emulator rules test wiring in firebase.json & CI ── */
test('firebase.json, package.json, and CI configure live RTDB emulator rules tests', () => {
  const fb = JSON.parse(fs.readFileSync(path.join(ROOT, 'firebase.json'), 'utf8'));
  assert.ok(fb.emulators?.database?.port);

  const rules = JSON.parse(fs.readFileSync(path.join(ROOT, 'database.rules.json'), 'utf8'));
  assert.ok(rules.rules.users.$uid.libraryIndex.$treeId.treeId['.validate']);

  const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'));
  assert.match(pkg.scripts['test:rules'], /firebase emulators:exec --only database/);

  const ci = fs.readFileSync(path.join(ROOT, '.github/workflows/test.yml'), 'utf8');
  assert.match(ci, /npm run test:rules/);
  assert.ok(fs.existsSync(path.join(ROOT, 'test/emulator/database-rules.test.js')));
});
