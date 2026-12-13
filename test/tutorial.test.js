const test = require('node:test');
const assert = require('node:assert/strict');
const { loadApp } = require('./harness');
const tick = () => new Promise(resolve => setTimeout(resolve, 0));
const el = (app, id) => app.document.getElementById(id);
const active = app => app.ev('state.tutorialActive');
const { stepIndex, stepCount, goToStep: jump } = require('./tutorial-navigation');
async function next(app) { el(app, 'tutorial-next').click(); await tick(); }
async function dispose(app) { if (active(app)) el(app, 'tutorial-skip').click(); await tick(); app.window.close(); }

// Step indices matching the streamlined 6-step tour in js/core/tutorial.js
const STEP = {
  MAP: 0,
  LEARN: 1,
  LESSON: 2,
  TOOLBAR: 3,
  EXPLORER: 4,
  LIBRARY: 5,
};

function fresh(options) {
  const app = loadApp(options);
  app.errors = [];
  app.window.addEventListener('error', e => app.errors.push(e.error));
  return app;
}

test('first visit opens a concise 6-step tour; skipping reveals replay and remembers dismissal', async () => {
  const app = fresh({ tutorialSeen: false });
  try {
    assert.equal(active(app), true);
    assert.equal(stepCount(app), 6);
    assert.equal(el(app, 'tutorial-layer').hidden, false);
    assert.equal(el(app, 'menu-tutorial').hidden, true);
    assert.equal(app.ev('state.nodes.size'), 3);
    assert.equal(el(app, 'canvas').hasAttribute('inert'), false);
    await tick();
    assert.equal(app.document.activeElement.id, 'tutorial-card');
    el(app, 'tutorial-skip').click(); await tick();
    assert.equal(active(app), false);
    assert.equal(app.ev('state.nodes.size'), 0);
    assert.equal(el(app, 'menu-tutorial').hidden, false);
    assert.equal(el(app, 'account-menu').classList.contains('open'), true);
    assert.equal(app.window.localStorage.getItem('tree-tutorial-seen'), '1');
    assert.match(app.toasts().join(' '), /View tutorial/);
    assert.deepEqual(app.errors, []);
  } finally { await dispose(app); }
});

test('every stage can be skipped; replay resets the tour and never saves demo data or URL hash', async () => {
  const app = fresh();
  try {
    const storageBefore = JSON.stringify(app.window.localStorage);
    el(app, 'menu-tutorial').click();
    const count = stepCount(app);
    assert.equal(count, 6);
    el(app, 'tutorial-skip').click(); await tick();
    for (let i = 0; i < count; i++) {
      el(app, 'menu-tutorial').click();
      assert.equal(stepIndex(app), 0);
      await jump(app, i);
      el(app, 'tutorial-skip').click(); await tick();
      assert.equal(active(app), false);
      assert.equal(app.ev('state.nodes.size'), 0);
      assert.equal(app.ev('Object.keys(libraryCache).length'), 0);
      assert.equal(app.ev('Object.keys(progressCache).length'), 0);
      assert.equal(app.window.location.hash, '');
      assert.equal(app.document.body.classList.contains('tutorial-docked'), false);
      assert.equal(JSON.stringify(app.window.localStorage), storageBefore);
      assert.equal(el(app, 'menu-tutorial').hidden, false);
    }
    assert.deepEqual(app.errors, []);
  } finally { await dispose(app); }
});

test('Next walks through all 6 connected steps cleanly and Finish closes the tour', async () => {
  const app = fresh({ tutorialSeen: false });
  try {
    // 0: Map
    assert.equal(stepIndex(app), STEP.MAP);
    assert.equal(el(app, 'tutorial-next').textContent, 'Open topic →');
    // 0 -> 1: Single-lesson modal with short tutorial-exclusive prompt
    await next(app);
    assert.equal(el(app, 'modal-backdrop').classList.contains('open'), true);
    assert.equal(el(app, 'single-prompt-details').open, false);
    assert.match(el(app, 'prompt-box').value, /TUTORIAL DEMO PROMPT/);
    assert.ok(el(app, 'prompt-box').value.length < 600);
    // 1 -> 2: Sample lesson viewer
    await next(app);
    assert.equal(el(app, 'session-viewer').classList.contains('sv-open'), true);
    assert.equal(app.ev('viewer.total'), 1);
    // 2 -> 3: Toolbar overview (shows real controls before opening Explore)
    await next(app);
    assert.equal(el(app, 'session-viewer').classList.contains('sv-open'), false);
    assert.equal(el(app, 'toolbar').hasAttribute('inert'), false);
    assert.equal(el(app, 'tutorial-next').textContent, 'Open Explore →');
    // 3 -> 4: Explore trees (docked bottom bar so zero pixels of Explore are covered)
    await next(app);
    assert.equal(el(app, 'explorer-backdrop').classList.contains('open'), true);
    assert.equal(app.document.body.classList.contains('tutorial-docked'), true);
    assert.equal(el(app, 'explorer-collection-picker').hidden, true);
    assert.equal(el(app, 'explorer-rail').querySelectorAll('.explorer-branch-btn').length, 10);
    // 4 -> 5: My Trees (Save, build & sync)
    await next(app);
    assert.equal(el(app, 'explorer-backdrop').classList.contains('open'), false);
    assert.equal(el(app, 'library-modal-backdrop').classList.contains('open'), true);
    assert.equal(el(app, 'tutorial-next').textContent, 'Finish ✓');
    // Finish closes cleanly
    await next(app);
    assert.equal(active(app), false);
    assert.equal(el(app, 'library-modal-backdrop').classList.contains('open'), false);
    assert.equal(app.document.body.classList.contains('tutorial-docked'), false);
    assert.deepEqual(app.errors, []);
  } finally { await dispose(app); }
});

test('interactive controls work inside the tour (click topic, paste lesson, answer quiz, inspect toolbar, click Explore, click My Trees, save)', async () => {
  const app = fresh({ tutorialSeen: false });
  try {
    // Click blue node directly on step 0 advances to step 1
    app.ev('state.nodes.get(2).el.click()'); await tick();
    assert.equal(stepIndex(app), STEP.LEARN);
    // Typing in language input keeps the short tutorial prompt intact
    el(app, 'node-language-input').value = 'French';
    el(app, 'node-language-input').dispatchEvent(new app.window.Event('input', { bubbles: true }));
    assert.match(el(app, 'prompt-box').value, /TUTORIAL DEMO PROMPT/);
    // Clicking Paste from clipboard on step 1 substitutes sample lesson and advances to step 2
    el(app, 'btn-paste-single-lesson').click(); await tick();
    assert.equal(stepIndex(app), STEP.LESSON);
    assert.equal(el(app, 'session-viewer').classList.contains('sv-open'), true);
    // Answer quiz live & toggle Notes
    app.document.querySelector('.q-opt[data-letter="' + app.ev('viewer.questions.get(1).correct') + '"]').click(); await tick();
    assert.equal(app.ev('viewer.score'), 1);
    assert.equal(app.document.querySelector('.q-feedback').textContent, '✓ Correct');
    el(app, 'btn-toggle-notes').click(); await tick();
    assert.equal(el(app, 'sv-notes-panel').classList.contains('open'), true);
    // Step 3: Toolbar lets user open Mode dropdown to inspect Browse / Mark known / Edit, then click Explore
    await next(app);
    assert.equal(stepIndex(app), STEP.TOOLBAR);
    el(app, 'btn-mode').click(); await tick();
    assert.equal(el(app, 'mode-menu').classList.contains('open'), true);
    el(app, 'btn-explore').click(); await tick();
    assert.equal(stepIndex(app), STEP.EXPLORER);
    assert.equal(el(app, 'explorer-backdrop').classList.contains('open'), true);
    // Step 4: Explore trees lets user click a card into Neighbors, then click My Trees in header
    el(app, 'explorer-nodes').querySelector('.explorer-node').click(); await tick();
    assert.equal(app.ev('mathAtlas.mode'), 'neighbors');
    el(app, 'explorer-library').click(); await tick();
    assert.equal(stepIndex(app), STEP.LIBRARY);
    assert.equal(el(app, 'library-modal-backdrop').classList.contains('open'), true);
    // Step 5: Save current tree stays in memory only
    el(app, 'btn-save-current-tree').click(); await tick();
    assert.equal(app.ev('Object.keys(libraryCache).length'), 1);
    assert.equal(app.window.localStorage.getItem('tree-library'), null);
    assert.deepEqual(app.errors, []);
  } finally { await dispose(app); }
});

test('skip restores object identity, unsaved edits, lesson DOM, notes, mode, explorer state, and viewport', async () => {
  const app = fresh();
  try {
    app.window.__tree = app.fixture('mini-tree.json');
    app.ev(`loadFromJSON(JSON.parse(__tree)); state.nodes.get(1).label = 'Unsaved edit';
      state.nodes.get(1).el.querySelector('.node-text').textContent = 'Unsaved edit';
      state.nodes.get(2)._notes = 'Real note'; state.viewport = { x: 123, y: 45, scale: 0.8 };
      setMode('edit'); openViewer(state.nodes.get(2)._sessionTxt, 2);
      mathAtlas.branchId = 'math_number_theory'; mathAtlas.selectedId = 'math_divisibility_and_modular_arithmetic';`);
    const nodes = app.ev('state.nodes'), node = app.ev('state.nodes.get(1)'), nodeDOM = node.el;
    const lessonDOM = el(app, 'sv-body').firstChild;
    const before = app.ev('JSON.stringify({tree:buildTreeJSON(true), viewport:state.viewport, mode:state.mode, notes:state.nodes.get(2)._notes})');
    const modeLabel = el(app, 'btn-mode').textContent;
    const storage = JSON.stringify(app.window.localStorage);
    el(app, 'menu-tutorial').click();
    await jump(app, STEP.EXPLORER);
    await jump(app, STEP.LIBRARY);
    el(app, 'btn-save-current-tree').click(); await tick();
    el(app, 'tutorial-skip').click(); await tick();
    assert.equal(app.ev('state.nodes'), nodes);
    assert.equal(app.ev('state.nodes.get(1)'), node);
    assert.equal(app.ev('state.nodes.get(1).el'), nodeDOM);
    assert.equal(el(app, 'sv-body').firstChild, lessonDOM);
    assert.equal(el(app, 'session-viewer').classList.contains('sv-open'), true);
    assert.equal(el(app, 'btn-mode').textContent, modeLabel);
    assert.equal(app.ev('mathAtlas.branchId'), 'math_number_theory');
    assert.equal(app.ev('mathAtlas.selectedId'), 'math_divisibility_and_modular_arithmetic');
    assert.equal(before, app.ev('JSON.stringify({tree:buildTreeJSON(true), viewport:state.viewport, mode:state.mode, notes:state.nodes.get(2)._notes})'));
    assert.equal(JSON.stringify(app.window.localStorage), storage);
    assert.deepEqual(app.errors, []);
  } finally { await dispose(app); }
});

test('unrelated actions are blocked, and Escape only exits the tutorial', async () => {
  const app = fresh();
  try {
    el(app, 'menu-tutorial').click();
    const event = new app.window.MouseEvent('click', { bubbles: true, cancelable: true });
    el(app, 'menu-reset-progress').dispatchEvent(event);
    assert.equal(event.defaultPrevented, true);
    app.press('Escape'); await tick();
    assert.equal(active(app), false);
    assert.equal(el(app, 'menu-tutorial').hidden, false);
    assert.deepEqual(app.errors, []);
  } finally { await dispose(app); }
});

test('auth that resolves during the tour is applied after restoring the real page', async () => {
  const app = fresh();
  try {
    el(app, 'menu-tutorial').click();
    app.ev(`applyAccountUser(null);`);
    assert.equal(app.ev('!!state.tutorialPendingAuth'), true);
    el(app, 'tutorial-skip').click(); await tick();
    assert.equal(app.ev('state.tutorialPendingAuth'), undefined);
    assert.equal(app.ev('state.accountUser'), null);
    assert.equal(app.ev('Object.keys(libraryCache).length'), 0);
    assert.deepEqual(app.errors, []);
  } finally { await dispose(app); }
});

test('storage failures do not prevent skip and replay', async () => {
  const app = fresh({ tutorialSeen: false, storageUnavailable: true, innerWidth: 390 });
  try {
    assert.equal(active(app), true);
    app.press('Escape'); await tick();
    assert.equal(active(app), false);
    el(app, 'menu-tutorial').click();
    assert.equal(active(app), true);
    assert.deepEqual(app.errors, []);
  } finally { await dispose(app); }
});

test('in-flight cloud reads are deferred without replacing the demo or saving it to the account', async () => {
  const app = fresh();
  try {
    app.window.__tree = app.fixture('mini-tree.json');
    app.ev(`loadFromJSON(JSON.parse(__tree)); state.accountUser = {uid:'real-user',email:'a@b.co'};
      window.cloud = {
        getProgress: () => new Promise(resolve => window.resolveProgress = resolve),
        getLibrary: () => new Promise(resolve => window.resolveLibrary = resolve),
        setProgress: () => { throw new Error('No demo cloud writes'); },
        setLibrary: () => { throw new Error('No demo cloud writes'); }
      };`);
    const progress = app.ev('refreshProgressFromSource()');
    const library = app.ev('refreshLibraryFromSource()');
    el(app, 'menu-tutorial').click();
    await jump(app, STEP.LIBRARY);
    el(app, 'btn-save-current-tree').click(); await tick();
    app.window.resolveProgress({}); app.window.resolveLibrary({});
    await Promise.all([progress, library]);
    assert.equal(app.ev('state.nodes.size'), 3);
    assert.equal(app.ev('Object.keys(libraryCache).length'), 1);
    assert.equal(app.ev('state.tutorialRefreshProgress'), true);
    assert.equal(app.ev('state.tutorialRefreshLibrary'), true);
    app.ev('window.cloud.getProgress = window.cloud.getLibrary = async () => ({});');
    el(app, 'tutorial-skip').click(); await tick();
    assert.equal(app.ev('state.nodes.size'), 4);
    assert.equal(app.ev('Object.keys(libraryCache).length'), 0);
    assert.equal(app.ev('Object.keys(progressCache).length'), 0);
    assert.deepEqual(app.errors, []);
  } finally { await dispose(app); }
});

test('keyboard navigation includes highlighted controls, and Back restores the right UI', async () => {
  const app = fresh({ tutorialSeen: false });
  try {
    await next(app); // Step 1: Learn modal
    for (const id of ['btn-copy-prompt', 'tutorial-skip', 'tutorial-back', 'tutorial-next']) {
      el(app, id).getClientRects = () => el(app, id).disabled ? [] : [{}];
    }
    el(app, 'tutorial-card').focus();
    app.press('Tab', el(app, 'tutorial-card'));
    assert.equal(app.document.activeElement.id, 'tutorial-skip');
    await next(app); // Step 2: Lesson viewer
    assert.equal(el(app, 'session-viewer').classList.contains('sv-open'), true);
    el(app, 'tutorial-back').click(); await tick();
    assert.equal(stepIndex(app), STEP.LEARN);
    assert.equal(el(app, 'modal-backdrop').classList.contains('open'), true);
    assert.equal(el(app, 'session-viewer').classList.contains('sv-open'), false);
    app.press('Escape'); await tick();
    assert.equal(app.document.activeElement.id, 'btn-account-menu');
    assert.deepEqual(app.errors, []);
  } finally { await dispose(app); }
});

test('notes drawing controls work during the lesson step and restore the original sketch and tool', async () => {
  const app = fresh();
  try {
    app.window.__tree = app.fixture('mini-tree.json');
    app.ev(`loadFromJSON(JSON.parse(__tree)); state.nodes.get(2)._drawing = [{color:'red',points:[[10,20],[30,40]]}];
      openViewer(state.nodes.get(2)._sessionTxt, 2); toggleNotesPanel(); setNotesMode(true);`);
    app.document.querySelector('[data-drawing-tool="red"]').click();
    const drawingDOM = el(app, 'sv-drawing-pad').firstChild;
    const drawing = app.ev('state.nodes.get(2)._drawing');
    el(app, 'menu-tutorial').click();
    await jump(app, STEP.LESSON);
    el(app, 'btn-toggle-notes').click(); await tick();
    assert.equal(el(app, 'sv-notes-ta').hidden, false);
    el(app, 'sv-notes-draw-tab').click();
    assert.equal(el(app, 'sv-notes-drawing').hidden, false);
    app.document.querySelector('[data-drawing-tool="blue"]').click();
    assert.equal(app.ev('drawingTool'), 'blue');
    app.ev(`state.nodes.get(2)._drawing=[{color:'blue',points:[[1,2],[3,4]]}]; renderNotesDrawing();`);
    el(app, 'sv-drawing-undo').click();
    assert.equal(app.ev('state.nodes.get(2)._drawing.length'), 0);
    el(app, 'tutorial-skip').click(); await tick();
    assert.equal(app.ev('state.nodes.get(2)._drawing'), drawing);
    assert.equal(el(app, 'sv-drawing-pad').firstChild, drawingDOM);
    assert.equal(el(app, 'sv-notes-drawing').hidden, false);
    assert.equal(el(app, 'sv-notes-draw-tab').getAttribute('aria-selected'), 'true');
    assert.equal(app.ev('drawingTool'), 'red');
    assert.equal(app.document.querySelector('[data-drawing-tool="red"]').getAttribute('aria-pressed'), 'true');
    assert.deepEqual(app.errors, []);
  } finally { await dispose(app); }
});

test('page exit restores and saves real unsaved work rather than tutorial examples', async () => {
  const app = fresh();
  try {
    app.window.__tree = app.fixture('mini-tree.json');
    app.ev(`loadFromJSON(JSON.parse(__tree)); state.topic='My unsaved work'; state.nodes.get(1).label='My edited topic';`);
    el(app, 'menu-tutorial').click();
    await jump(app, STEP.LIBRARY);
    el(app, 'btn-save-current-tree').click(); await tick();
    app.ev('autosaveTreeOnPageExit()');
    assert.equal(app.window.localStorage.getItem('tree-library'), null);
    app.window.dispatchEvent(new app.window.Event('pagehide'));
    assert.equal(active(app), false);
    const entries = Object.values(JSON.parse(app.window.localStorage.getItem('tree-library')));
    assert.equal(entries.length, 1);
    assert.equal(entries[0].data.topic, 'My unsaved work');
    assert.ok(entries[0].data.nodes.some(n => n.label === 'My edited topic'));
    assert.ok(!JSON.stringify(entries).includes('Tutorial tree'));
    assert.deepEqual(app.errors, []);
  } finally { await dispose(app); }
});
