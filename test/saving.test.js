// What must never happen to saved work: leaving, coming back, or opening the
// site on a second device may not lose or roll back trees, lessons or progress.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { loadApp, ROOT } = require('./harness');
const { newAccount, fakeCloud, signIn, storageOf, leave, setVisible, wait } = require('./fake-cloud');

const question = (kind, n) => `[${kind} ${n}]\n[ANSWER: A]\n${kind}${n}?\n\n(A) yes\n(B) no\n[/${kind}]`;
const lesson = (title, size = 0) => `=== SECTION 1: ${title} ===\n\n${'x'.repeat(size)}\n\n${[1, 2, 3].map(n => question('QUESTION', n)).join('\n\n')}\n\n${question('BONUS', 1)}`;
const treeOf = (nodes, extra = {}) => ({ topic: 'T', treeId: 'tid', nodes, ...extra });
const bigTree = () => treeOf(Array.from({ length: 30 }, (_, i) => ({ id: 'n' + i, label: 'N' + i, content: lesson('L' + i, 45000) })));

const catalogFetch = async url => {
  const file = path.join(ROOT, String(url).split('?')[0]);
  if (!fs.existsSync(file)) return { ok: false, status: 404 };
  const text = fs.readFileSync(file, 'utf8');
  return { ok: true, status: 200, text: async () => text, json: async () => JSON.parse(text) };
};
function open(t, options = {}) {
  const app = loadApp(options);
  app.window.fetch = catalogFetch;
  t.after(() => app.dom.window.close());
  return app;
}
const load = (app, tree) => { app.window.__tree = JSON.stringify(tree); return app.ev('loadFromJSON(JSON.parse(__tree))'); };
const read = (app, code) => JSON.parse(app.ev(`JSON.stringify(${code}) ?? 'null'`));
const guestLibrary = storage => Object.values(JSON.parse(storage['tree-library'] || '{}'));
const cloudTree = (db, id, savedAt, data) => {
  db.library[id] = { name: 'T', savedAt, data };
  db.index[id] = { name: 'T', savedAt, nodeCount: data.nodes.length, treeId: data.treeId };
};
const openLessonOf = (app, id) => app.ev(`openViewer(state.nodes.get(${id})._sessionTxt, ${id})`);
const answer = (app, kind, n) => app.document.querySelector(`.q-opt[data-${kind}="${n}"]`).click();

/* Visit, leave, come back, leave again without touching anything: storage must
   read the same after the second visit as after the first. */
for (const [name, start] of Object.entries({
  'a small tree': async app => load(app, treeOf([{ id: 'a', label: 'A', content: lesson('a') }, { id: 'b', label: 'B', requires: ['a'] }])),
  'a tree too big for the session cache': async app => load(app, bigTree()),
  'a built-in tree with an opened lesson': async app => {
    await app.ev("openBuiltinTree('math_complex_numbers')");
    app.ev('state.nodes.get(1).el.click()');
    await wait(20);
    app.ev('closeViewer()');
  },
  'an edited built-in tree': async app => {
    await app.ev("openBuiltinTree('math_complex_numbers')");
    app.ev('state.nodes.get(2).explanation = "my own note about scope"');
  },
})) {
  test(`coming back without editing changes nothing: ${name}`, async t => {
    const first = open(t);
    await start(first);
    leave(first);
    const before = storageOf(first);
    assert.equal(guestLibrary(before).length, 1);
    const lessonCount = '[...state.nodes.values()].filter(n => n._sessionTxt || n._builtinLesson).length';
    const lessons = first.ev(lessonCount);

    const second = open(t, { initialStorage: before });
    await wait(40);
    assert.equal(second.ev(lessonCount), lessons, 'every lesson is reachable again');
    assert.equal(second.ev('hasPendingLessons()'), false);
    leave(second);
    assert.equal(storageOf(second)['tree-library'], before['tree-library']);

    const third = open(t, { initialStorage: { 'tree-library': before['tree-library'] } });
    third.ev('openLibraryEntry(Object.keys(libraryCache)[0])');
    await wait(40);
    assert.equal(third.ev(lessonCount), lessons, 'and from My Trees');
  });
}

test('a full copy of a built-in tree made by an older version gets its lessons back and follows the catalog again', async t => {
  const first = open(t);
  await first.ev("openBuiltinTree('math_complex_numbers')");
  first.ev('state.nodes.get(1).el.click()');
  await wait(20);
  const copy = read(first, 'buildTreeJSON(true)');
  assert.equal(copy.nodes.filter(n => n.content).length, 1);

  const storage = { 'tree-library': JSON.stringify({ x: { name: 'Complex Numbers', savedAt: 5, data: copy } }), 'tree-progress': JSON.stringify({ 'builtin:math_complex_numbers': { [copy.nodes[0].id]: { done: true } } }) };
  const app = open(t, { initialStorage: storage });
  app.ev("openLibraryEntry('x')");
  await wait(60);
  assert.equal(app.ev('state.builtinId'), 'math_complex_numbers');
  assert.equal(app.ev('[...state.nodes.values()].filter(n => n._builtinLesson).length'), 12);
  assert.equal(app.ev('state.nodes.get(1).done'), true);
  leave(app);
  assert.equal(guestLibrary(storageOf(app))[0].builtinId, 'math_complex_numbers');

  // The learner's own lesson is never swapped for the catalog's.
  copy.nodes[0].content = lesson('my own');
  const own = open(t, { initialStorage: { 'tree-library': JSON.stringify({ x: { name: 'Mine', savedAt: 5, data: copy } }) } });
  own.ev("openLibraryEntry('x')");
  await wait(60);
  assert.match(own.ev('state.nodes.get(1)._sessionTxt'), /my own/);
  assert.equal(own.ev('state.builtinId'), null);
  assert.equal(own.ev('[...state.nodes.values()].filter(n => n._builtinLesson).length'), 11);
});

test('a device that was away shows the newer tree from the account and never writes its old copy back', async t => {
  const db = newAccount();
  const v1 = treeOf([{ id: 'a', label: 'A', content: lesson('old') }]);
  cloudTree(db, 'x', 1000, v1);
  const laptop = open(t);
  await signIn(laptop, db);
  await laptop.ev("openLibraryEntry('x')");
  leave(laptop);
  await wait(20);
  assert.deepEqual(db.writes, [], 'opening a tree is not a reason to save it');

  const v2 = treeOf([...v1.nodes, { id: 'b', label: 'B', content: lesson('phone') }, { id: 'c', label: 'C' }]);
  cloudTree(db, 'x', 5000, v2);
  const back = open(t, { initialStorage: storageOf(laptop) });
  await signIn(back, db);
  assert.equal(back.ev('state.nodes.size'), 3);
  assert.equal(back.ev('state.libraryId'), 'x');
  leave(back);
  await wait(20);
  assert.equal(db.library.x.data.nodes.length, 3);

  // The same while the tab simply stays open in the background.
  cloudTree(db, 'x', 9000, treeOf([...v2.nodes, { id: 'd', label: 'D' }]));
  setVisible(back, false);
  back.ev('libraryLastFetchedAt = 1');
  setVisible(back, true);
  await wait(30);
  assert.equal(back.ev('state.nodes.size'), 4);
});

test('edits made on two devices are both kept', async t => {
  const db = newAccount();
  const v1 = treeOf([{ id: 'a', label: 'A' }]);
  cloudTree(db, 'x', 1000, v1);
  const laptop = open(t);
  await signIn(laptop, db);
  await laptop.ev("openLibraryEntry('x')");
  laptop.ev("state.nodes.get(1).explanation = 'edited on the laptop'");
  setVisible(laptop, false); // discarded in the background: no pagehide

  cloudTree(db, 'x', 5000, treeOf([...v1.nodes, { id: 'b', label: 'B' }]));
  const back = open(t, { initialStorage: storageOf(laptop) });
  await signIn(back, db);
  assert.equal(back.ev('state.nodes.get(1).explanation'), 'edited on the laptop');
  leave(back);
  await wait(40);
  assert.equal(db.library.x.data.nodes.length, 2, "the phone's version is untouched");
  const other = Object.entries(db.library).find(([id]) => id !== 'x')?.[1];
  assert.equal(other.data.nodes[0].explanation, 'edited on the laptop');
  assert.equal(other.name, 'T (other version)');
  assert.match(back.toasts().join(' '), /changed in two places/);
});

test('an exit save whose confirmation got lost does not roll the account back or revive a deleted tree', async t => {
  const db = newAccount();
  const v1 = treeOf([{ id: 'a', label: 'A' }]);
  cloudTree(db, 'x', 1000, v1);
  const laptop = open(t);
  await signIn(laptop, db);
  await laptop.ev("openLibraryEntry('x')");
  laptop.ev("state.nodes.get(1).explanation = 'laptop edit'");
  laptop.window.cloud.setLibraryEntry = (uid, id, entry) => { db.library[id] = JSON.parse(JSON.stringify(entry)); return new Promise(() => {}); };
  leave(laptop);
  await wait(20);
  const storage = storageOf(laptop);
  assert.ok(storage['tree-library-exit-u1']);

  cloudTree(db, 'x', Date.now() + 60000, treeOf([...db.library.x.data.nodes, { id: 'b', label: 'B' }]));
  const back = open(t, { initialStorage: storage });
  await signIn(back, db);
  assert.equal(db.library.x.data.nodes.length, 2);
  assert.equal(Object.keys(db.library).length, 1, 'the edit is already in there, so no second copy');
  assert.equal(storageOf(back)['tree-library-exit-u1'], undefined);

  db.library = {}; db.index = {};
  db.library.other = { name: 'Other', savedAt: 1, data: treeOf([{ id: 'z', label: 'Z' }]) };
  const later = open(t, { initialStorage: storage });
  await signIn(later, db);
  leave(later);
  await wait(20);
  assert.deepEqual(Object.keys(db.library), ['other']);
});

test('deleting the open tree does not save it again on the way out', async t => {
  const app = open(t);
  load(app, treeOf([{ id: 'a', label: 'A' }]));
  leave(app);
  const deleted = app.ev('deleteLibraryEntry(state.libraryId)');
  await wait();
  app.submitDialog(true);
  await deleted;
  leave(app);
  assert.deepEqual(guestLibrary(storageOf(app)), []);
});

test('progress: an old tab only sends what changed in it', async t => {
  const db = newAccount();
  cloudTree(db, 'x', 1000, treeOf(['a', 'b', 'c', 'd'].map(id => ({ id, label: id.toUpperCase(), content: lesson(id) }))));
  const laptop = open(t);
  await signIn(laptop, db);
  await laptop.ev("openLibraryEntry('x')");
  openLessonOf(laptop, 1);
  db.progress['tree%3Atid'] = { a: { done: true, sessionAnswers: { 1: 'A' } }, b: { done: true }, c: { done: true, notes: 'phone notes' } };
  laptop.document.getElementById('sv-body').dispatchEvent(new laptop.window.Event('scroll'));
  answer(laptop, 'qn', 2);
  setVisible(laptop, false);
  await wait(20);
  const saved = db.progress['tree%3Atid'];
  assert.deepEqual(['a', 'b', 'c'].map(id => saved[id].done), [true, true, true]);
  assert.equal(saved.c.notes, 'phone notes');
  assert.deepEqual(Object.keys(saved.a.sessionAnswers), ['1', '2'], 'answers from both devices');

  laptop.ev('progressLastFetchedAt = 1');
  setVisible(laptop, true);
  await wait(30);
  assert.equal(laptop.ev('state.nodes.get(2).done'), true, 'coming back to the tab picks up the phone');
  assert.equal(laptop.document.getElementById('session-viewer').classList.contains('sv-open'), true);

  laptop.ev('state.nodes.get(2).done = false; autoSaveProgress()');
  setVisible(laptop, false);
  await wait(20);
  assert.equal(db.progress['tree%3Atid'].b.done, false, 'un-marking still goes through');
});

test('progress: notes written on both sides are both kept', t => {
  const app = open(t);
  const merge = (theirs, from, mine) => {
    app.window.__m = JSON.stringify({ root: { t: { n: { notes: theirs } } }, change: { path: ['t', 'n', 'notes'], from, value: mine } });
    return app.ev('(() => { const { root, change } = JSON.parse(__m); mergeProgressChange(root, change); return root.t?.n?.notes ?? null; })()');
  };
  assert.equal(merge('old', 'old', 'mine'), 'mine');
  assert.equal(merge('theirs', 'old', 'mine'), 'theirs\n\nmine');
  assert.equal(merge('old and more', 'x', 'old'), 'old and more');
  assert.equal(merge('theirs', 'old', null), 'theirs');
  assert.equal(merge('old', 'old', null), null);
});

test('progress: a failed load is retried, and what happened meanwhile is sent', async t => {
  const db = newAccount();
  db.progress['tree%3Atid'] = { b: { done: true } };
  const app = open(t);
  app.window.cloud = fakeCloud(db);
  const { getProgressKeys, getProgress } = app.window.cloud;
  const fail = async () => { throw new Error('offline'); };
  Object.assign(app.window.cloud, { getProgressKeys: fail, getProgress: fail });
  await app.ev("handleCloudAuthChange({ uid: 'u1', email: 'u@example.com' })");
  await wait(20);
  load(app, treeOf([{ id: 'a', label: 'A' }, { id: 'b', label: 'B' }]));
  app.ev('state.nodes.get(1).done = true; autoSaveProgress()');
  setVisible(app, false);
  await wait(20);
  assert.deepEqual(db.writes, []);
  const storage = storageOf(app);

  Object.assign(app.window.cloud, { getProgressKeys, getProgress });
  app.window.dispatchEvent(new app.window.Event('online'));
  await wait(30);
  assert.deepEqual(db.progress['tree%3Atid'], { b: { done: true }, a: { done: true } });
  assert.equal(app.ev('state.nodes.get(2).done'), true);

  // Or on the next visit, if the tab was closed first.
  db.progress = {};
  const next = open(t, { initialStorage: storage });
  await signIn(next, db);
  assert.equal(db.progress['tree%3Atid'].a.done, true);
  assert.equal(storageOf(next)['tree-progress-unsent-u1'], undefined);
});

test('every answer, bonus answer and note is saved at once, not when the lesson is finished', async t => {
  const app = open(t);
  load(app, treeOf([{ id: 'a', label: 'A', content: lesson('a') }]));
  openLessonOf(app, 1);
  answer(app, 'qn', 1);
  answer(app, 'bn', 1);
  app.ev("toggleNotesPanel(); document.getElementById('sv-notes-ta').value = 'typed just now'; document.getElementById('sv-notes-ta').dispatchEvent(new Event('input'))");
  leave(app);
  const record = JSON.parse(storageOf(app)['tree-progress'])['tree:tid'].a;
  assert.deepEqual(Object.keys(record.sessionAnswers), ['1']);
  assert.deepEqual(Object.keys(record.bonusAnswers), ['1']);
  assert.equal(record.notes, 'typed just now');
});

test('two guest tabs do not undo each other', t => {
  const app = open(t);
  load(app, treeOf([{ id: 'a', label: 'A' }, { id: 'b', label: 'B' }]));
  app.window.localStorage.setItem('tree-progress', JSON.stringify({ 'tree:tid': { b: { done: true } }, 'tree:else': { z: { done: true } } }));
  app.ev('state.nodes.get(1).done = true; autoSaveProgress()');
  leave(app);
  assert.deepEqual(JSON.parse(storageOf(app)['tree-progress']), { 'tree:tid': { b: { done: true }, a: { done: true } }, 'tree:else': { z: { done: true } } });
});

test('a never-saved tree survives a phone discarding the background tab', async t => {
  const app = open(t, { innerWidth: 390 });
  load(app, { topic: 'New', nodes: [{ id: 'a', label: 'A', content: lesson('made on the phone') }] });
  setVisible(app, false);
  const storage = storageOf(app);
  assert.equal(storage['tree-library'], undefined, 'only leaving puts it in My Trees');
  const back = open(t, { innerWidth: 390, initialStorage: storage });
  await wait(20);
  assert.match(back.ev('state.nodes.get(1)._sessionTxt'), /made on the phone/);
  leave(back);
  assert.equal(guestLibrary(storageOf(back)).length, 1);
});

test('signing in brings guest trees and progress along, once, and keeps the open tree on screen', async t => {
  const db = newAccount();
  cloudTree(db, 'z', 1, treeOf([{ id: 'z', label: 'Z' }], { treeId: 'zz' }));
  db.progress['tree%3Azz'] = { z: { done: true } };
  const app = open(t);
  load(app, { topic: 'Guest tree', treeId: 'g1', nodes: [{ id: 'g', label: 'G' }] });
  app.ev('state.nodes.get(1).done = true; autoSaveProgress()');
  await signIn(app, db);
  assert.deepEqual(Object.values(db.library).map(e => e.name).sort(), ['Guest tree', 'T']);
  assert.equal(db.progress['tree%3Ag1'].g.done, true);
  assert.equal(db.progress['tree%3Azz'].z.done, true);
  assert.equal(app.ev('state.topic'), 'Guest tree');
  assert.match(app.toasts().join(' '), /Added 1 tree from this browser/);

  // Deleted from the account afterwards, it stays deleted.
  const guestId = Object.keys(db.library).find(id => id !== 'z');
  delete db.library[guestId]; delete db.index[guestId];
  const storage = storageOf(app);
  for (const session of ['1', '0']) {
    const back = open(t, { initialStorage: { ...storage, 'tree-cloud-session': session } });
    await signIn(back, db);
    leave(back);
    await wait(10);
    assert.deepEqual(Object.keys(db.library), ['z']);
  }
});

test('exporting a built-in tree with its lessons includes the ones never opened', async t => {
  const app = open(t);
  await app.ev("openBuiltinTree('math_complex_numbers')");
  let exported = null;
  app.window.Blob = function (parts) { exported = JSON.parse(parts[0]); };
  app.window.URL.createObjectURL = () => 'blob:x';
  app.window.URL.revokeObjectURL = () => {};
  app.window.HTMLAnchorElement.prototype.click = () => {};
  await app.ev('exportToJSON(true)');
  assert.equal(exported.nodes.filter(n => n.content).length, 12);
});
