// Dropping files on the page: each goes where its id says, and nothing stored is lost.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { loadApp, ROOT } = require('./harness');
const { newAccount, signIn, storageOf, leave, wait } = require('./fake-cloud');

const VS = 'math_vector_spaces_and_linear_maps';
const lesson = (title, n = 2) => `=== SECTION 1: ${title} ===\n\ntext\n\n` + Array.from({ length: n }, (_, i) => `[QUESTION ${i + 1}]\n[ANSWER: A]\n${title} ${i + 1}?\n\n(A) yes\n(B) no\n[/QUESTION]`).join('\n\n');
const tree = (extra = {}, nodes = [{ id: 'spaces', label: 'Spaces' }, { id: 'span', label: 'Span', requires: ['spaces'] }]) =>
  ({ topic: 'Vector Spaces and Linear Maps', language: 'English', collectionId: VS, nodes, ...extra });
const track = { kind: 'track', name: 'Semester', trees: [{ id: VS, note: 'first' }, { id: 'lab', name: 'Signals Lab', stage: 'university', scope: 'Signals.' }] };

function open(t, options) {
  const app = loadApp(options);
  app.window.fetch = async url => {
    const file = path.join(ROOT, String(url).split('?')[0]);
    if (!fs.existsSync(file)) return { ok: false, status: 404 };
    const text = fs.readFileSync(file, 'utf8');
    return { ok: true, status: 200, text: async () => text, json: async () => JSON.parse(text) };
  };
  t.after(() => app.dom.window.close());
  return app;
}
function dragEvent(app, type, files, types = ['Files']) {
  const e = new app.window.Event(type, { bubbles: true, cancelable: true });
  e.dataTransfer = { types, files, dropEffect: 'none' };
  return e;
}
async function drop(app, files, target = app.document.body) {
  app.document.getElementById('toast-host')?.replaceChildren();
  const list = Object.entries(files).map(([name, body]) => new app.window.File([typeof body === 'string' ? body : JSON.stringify(body)], name));
  const e = dragEvent(app, 'drop', list);
  target.dispatchEvent(e);
  await app.ev('dropQueue');
  await wait(5);
  assert.equal(e.defaultPrevented, true);
  return app.toasts();
}
const action = app => app.document.querySelector('.toast-action');
const read = (app, code) => JSON.parse(app.ev(`JSON.stringify(${code}) ?? 'null'`));
const library = app => Object.values(read(app, 'libraryCache'));
const load = (app, data) => { app.window.__tree = JSON.stringify(data); app.ev('loadFromJSON(JSON.parse(__tree))'); };
const nodeOf = slug => `[...state.nodes.values()].find(n => n.slug === '${slug}')`;

test('a track, its tree and a lesson dropped together, in any order, end up inside each other', async t => {
  const app = open(t);
  load(app, { topic: 'Something else', nodes: [{ id: 'x', label: 'X' }] });
  const toasts = await drop(app, { 'span (1).txt': lesson('Span'), 'tree.json': tree(), 'track.json': track });
  assert.deepEqual(toasts.length, 1);
  assert.match(toasts[0], /Placed 3 files/);
  assert.equal(read(app, 'Object.values(tracksCache)').length, 1);
  const saved = library(app).find(e => e.data.collectionId === VS);
  assert.match(saved.data.nodes[1].content, /SECTION 1: Span/);
  assert.equal(app.ev('state.topic'), 'Something else'); // the open tree stayed open
});

test('one tree says which track it went to; dropping it again, or an older copy, adds nothing', async t => {
  const app = open(t);
  await drop(app, { 'track.json': track });
  assert.match((await drop(app, { 'track.json': track }))[0], /"Semester" is already here/);
  assert.match((await drop(app, { 'a.json': tree() }))[0], /Added "Vector Spaces and Linear Maps" to "Semester"/);
  assert.equal(app.ev('state.collectionId'), VS); // the canvas was empty, so it opened
  assert.match((await drop(app, { 'a.json': tree() }))[0], /already here/);
  // Redundant links are pruned on load; that must not look like a different tree.
  const chain = [{ id: 'spaces', label: 'Spaces' }, { id: 'span', label: 'Span', requires: ['spaces'] }, { id: 'basis', label: 'Basis', requires: ['spaces', 'span'] }];
  assert.match((await drop(app, { 'b.json': tree({}, chain) }))[0], /Updated/);
  assert.match((await drop(app, { 'b.json': tree({}, chain) }))[0], /already here/);
  assert.match((await drop(app, { 'a.json': tree() }))[0], /already here/);
  assert.equal(library(app).length, 1);
});

test('a tree without an ID is matched by its exact name, including custom trees of a track', async t => {
  const app = open(t);
  await drop(app, { 'track.json': track });
  await drop(app, { 'a.json': { topic: 'Signals Lab', nodes: [{ id: 's', label: 'S' }] }, 'b.json': tree({ collectionId: undefined }) });
  assert.deepEqual(library(app).map(e => e.data.collectionId).sort(), ['lab', VS]);
  await drop(app, { 'c.json': { topic: 'My own thing', nodes: [{ id: 'q', label: 'Q' }] } });
  assert.match((await drop(app, { 'c.json': { topic: 'My own thing', nodes: [{ id: 'q', label: 'Q' }] } }))[0], /already here/);
  assert.equal(library(app).length, 3);
});

test('a tree fills the empty entry that was waiting for it', async t => {
  const app = open(t);
  await app.ev('refreshLibraryFromSource()');
  await app.ev(`addMathTreeToLibrary('${VS}')`);
  assert.equal(library(app)[0].data.nodes.length, 0);
  await drop(app, { 'a.json': tree() });
  assert.equal(library(app).length, 1);
  assert.equal(library(app)[0].data.nodes.length, 2);
});

test('updating the open tree keeps its lessons, answers and unsaved edits', async t => {
  const app = open(t);
  await drop(app, { 'a.json': tree() });
  await drop(app, { 'spaces.txt': lesson('Spaces') });
  app.ev(`openTopic(${nodeOf('spaces')})`);
  app.document.querySelector('.q-opt[data-qn="1"]').click();
  const id = app.ev('state.treeId');
  const bigger = tree({}, [...tree().nodes, { id: 'basis', label: 'Basis', requires: ['span'] }]);
  assert.match((await drop(app, { 'new.json': bigger }))[0], /Updated/);
  assert.equal(app.ev('state.nodes.size'), 3);
  assert.equal(app.ev('state.treeId'), id);
  assert.match(app.ev(`${nodeOf('spaces')}._sessionTxt`), /SECTION 1: Spaces/);
  assert.equal(read(app, `Object.keys(${nodeOf('spaces')}._sessionAnswers)`).length, 1);
  assert.equal(app.ev(`viewer.nodeId === ${nodeOf('spaces')}.id`), true); // still reading the same lesson
  assert.equal(library(app).length, 1);
});

test('a tree that would lose something stored is kept next to it instead', async t => {
  const app = open(t);
  await drop(app, { 'a.json': tree({}, [{ id: 'spaces', label: 'Spaces', content: lesson('Mine') }, { id: 'span', label: 'Span' }]) });
  const other = tree({}, [{ id: 'spaces', label: 'Spaces', content: lesson('Other') }]);
  assert.match((await drop(app, { 'b.json': other }))[0], /Kept both versions/);
  const texts = library(app).map(e => e.data.nodes[0].content);
  assert.equal(texts.some(x => /Mine/.test(x)) && texts.some(x => /Other/.test(x)), true);
  assert.equal(new Set(library(app).map(e => e.data.treeId)).size, 2);
});

test('replacing a lesson clears its answers, keeps notes, survives a visit, and can be undone', async t => {
  const app = open(t);
  await drop(app, { 'a.json': tree() });
  await drop(app, { 'spaces.txt': lesson('First') });
  app.ev(`openTopic(${nodeOf('spaces')})`);
  app.document.querySelector('.q-opt[data-qn="1"]').click();
  app.ev(`${nodeOf('spaces')}._notes = 'my notes'`);
  assert.match((await drop(app, { 'spaces.txt': lesson('Second') }))[0], /Updated "Spaces"/);
  assert.equal(app.ev(`${nodeOf('spaces')}._sessionAnswers`), undefined);
  assert.equal(app.ev(`${nodeOf('spaces')}._notes`), 'my notes');
  assert.match(app.document.getElementById('sv-body').textContent, /Second/);
  assert.match(library(app)[0].data.nodes[0].content, /Second/);
  action(app).click();
  assert.match(app.ev(`${nodeOf('spaces')}._sessionTxt`), /First/);
  assert.equal(read(app, `Object.keys(${nodeOf('spaces')}._sessionAnswers)`).length, 1);
  leave(app);
  const next = open(t, { initialStorage: storageOf(app) });
  await next.ev('refreshLibraryFromSource()');
  assert.match(library(next)[0].data.nodes[0].content, /First/);
});

test('a corrected text with the same questions keeps the answers', async t => {
  const app = open(t);
  await drop(app, { 'a.json': tree() });
  await drop(app, { 'spaces.txt': lesson('First') });
  app.ev(`openTopic(${nodeOf('spaces')})`);
  app.document.querySelector('.q-opt[data-qn="1"]').click();
  await drop(app, { 'spaces.txt': lesson('First').replace('text', 'better text').replace('[/QUESTION]', '[WHY]\nBecause.\n[/WHY]\n[/QUESTION]') });
  assert.match(app.ev(`${nodeOf('spaces')}._sessionTxt`), /better text/);
  assert.equal(read(app, `Object.keys(${nodeOf('spaces')}._sessionAnswers)`).length, 1);
});

test('signed in, a lesson reaches a tree that is not open, and an existing one there is not replaced', async t => {
  const db = newAccount();
  const stored = tree({ treeId: 'tid' });
  db.library.L = { name: 'Vector Spaces and Linear Maps', savedAt: 5, data: stored };
  db.index.L = { name: 'Vector Spaces and Linear Maps', savedAt: 5, nodeCount: 2, treeId: 'tid', collectionId: VS, topic: stored.topic, nodeIds: ['spaces', 'span'], nodeLabels: ['Spaces', 'Span'] };
  const app = open(t);
  await signIn(app, db);
  assert.equal(app.ev('libraryCache.L._summaryOnly'), true);
  assert.match((await drop(app, { 'whatever.json': { id: 'span', content: lesson('Span') } }))[0], /Added "Span" to "Vector Spaces/);
  assert.match(db.library.L.data.nodes[1].content, /SECTION 1: Span/);
  assert.match((await drop(app, { 'span.txt': lesson('Different') }))[0], /already has a different lesson/);
  assert.match(db.library.L.data.nodes[1].content, /SECTION 1: Span/);
  assert.match((await drop(app, { 't.json': tree() }))[0], /already here/);
});

test('the lesson already inside a tree is recognised despite line endings and blank lines', async t => {
  const app = open(t);
  load(app, { topic: 'Something else', nodes: [{ id: 'x', label: 'X' }] });
  const text = lesson('Spaces');
  const withText = body => tree({}, [{ id: 'spaces', label: 'Spaces', content: body }, { id: 'span', label: 'Span', requires: ['spaces'] }]);
  await drop(app, { 'a.json': withText(text + '\n') });
  const windows = text.replace(/\n/g, '\r\n') + '\r\n\r\n';
  assert.match((await drop(app, { 'spaces.txt': windows }))[0], /already here/);
  assert.match((await drop(app, { 'a.json': withText(windows) }))[0], /already here/);
  assert.equal(library(app).filter(e => e.data.collectionId === VS).length, 1);
  // With several files, a single misfit still gives its reason.
  const toasts = await drop(app, { 'spaces.txt': lesson('Changed'), 'track.json': track });
  assert.equal(toasts.length, 2);
  assert.match(toasts[1], /already has a different lesson/);
});

test('signed in, Explore opens a saved tree this device has not downloaded yet', async t => {
  const db = newAccount();
  db.library.L = { name: 'Vector Spaces and Linear Maps', savedAt: 5, data: tree({ treeId: 'tid' }) };
  db.index.L = { name: 'Vector Spaces and Linear Maps', savedAt: 5, nodeCount: 2, treeId: 'tid', collectionId: VS, topic: 'Vector Spaces and Linear Maps', nodeIds: ['spaces', 'span'], nodeLabels: ['Spaces', 'Span'] };
  const app = open(t);
  await signIn(app, db);
  assert.equal(app.ev('libraryCache.L._summaryOnly'), true);
  app.ev(`openMathAtlas({ target: '${VS}' })`);
  const button = app.document.getElementById('explorer-tree-action');
  assert.equal(button.textContent, 'Open tree');
  button.click();
  await wait(20);
  assert.equal(app.ev('state.nodes.size'), 2);
  assert.equal(app.document.getElementById('tree-modal-backdrop').classList.contains('open'), false);
});

test('a failed save changes nothing', async t => {
  const db = newAccount();
  const app = open(t);
  await signIn(app, db);
  app.window.cloud.setLibraryEntry = async () => { throw new Error('offline'); };
  app.window.console.error = () => {};
  const toasts = await drop(app, { 'a.json': tree() });
  assert.equal(toasts.length, 1);
  assert.match(toasts[0], /Couldn't save to your account/);
  assert.equal(library(app).length, 0);
});

test('the window waiting for a lesson accepts it under any file name, but an ID wins', async t => {
  const app = open(t);
  await drop(app, { 'a.json': tree() });
  app.ev(`openLearnModal(${nodeOf('spaces')}.id)`);
  await drop(app, { 'lesson from chat.txt': lesson('Named badly') });
  assert.match(app.ev(`${nodeOf('spaces')}._sessionTxt`), /Named badly/);
  assert.equal(app.document.getElementById('session-viewer').classList.contains('sv-open'), true);
  app.ev('closeViewer()');
  app.ev(`openLearnModal(${nodeOf('spaces')}.id)`);
  await drop(app, { 'span.txt': lesson('For span') });
  assert.match(app.ev(`${nodeOf('span')}._sessionTxt`), /For span/);
});

test('files that fit nowhere say so once and change nothing', async t => {
  const app = open(t);
  load(app, tree());
  assert.match((await drop(app, { 'photo.png': '\u0089PNG' }))[0], /isn't a tree, study track or lesson/);
  assert.match((await drop(app, { 'nope.txt': lesson('Nope') }))[0], /No topic in your trees has the ID "nope"/);
  assert.match((await drop(app, { 'span.txt': '=== SECTION 1: Broken ===\n\nno questions' }))[0], /at least one \[QUESTION/);
  const both = await drop(app, { 'a.png': 'x', 'b.json': '{"nodes": [' });
  assert.equal(both.length, 1);
  assert.match(both[0], /a\.png, b\.json/);
  assert.equal(app.ev(`${nodeOf('span')}._sessionTxt`), undefined);
});

test('two trees with the same topic: a lesson waits for one of them to be open', async t => {
  const app = open(t);
  load(app, { topic: 'Open one', nodes: [{ id: 'x', label: 'X' }] });
  await drop(app, { 'a.json': { topic: 'A', nodes: [{ id: 'same', label: 'Same' }] }, 'b.json': { topic: 'B', nodes: [{ id: 'same', label: 'Same' }] } });
  assert.match((await drop(app, { 'same.txt': lesson('Same') }))[0], /Several of your trees/);
  assert.equal(library(app).some(e => e.data.nodes.some(n => n.content)), false);
});

test('only file drags are handled, and the outline goes away by itself', async t => {
  const app = open(t);
  const root = app.document.documentElement;
  for (const type of ['dragover', 'drop']) {
    const text = dragEvent(app, type, [], ['text/plain']);
    app.document.body.dispatchEvent(text);
    assert.equal(text.defaultPrevented, false);
  }
  const over = dragEvent(app, 'dragover', []);
  app.document.body.dispatchEvent(over);
  assert.equal(over.dataTransfer.dropEffect, 'copy');
  assert.equal(root.classList.contains('file-drag'), true);
  await wait(450);
  assert.equal(root.classList.contains('file-drag'), false);
});

test('messages follow the interface language', async t => {
  const app = open(t, { uiLanguage: 'es' });
  await drop(app, { 'track.json': track });
  assert.match((await drop(app, { 'a.json': tree() }))[0], /Se ha añadido «.+» a «Semester»/);
  assert.match((await drop(app, { 'a.png': 'x' }))[0], /"a\.png": Esto no es un árbol/);
});
