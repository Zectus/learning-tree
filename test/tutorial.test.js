const test = require('node:test');
const assert = require('node:assert/strict');
const { loadApp } = require('./harness');
const tick = () => new Promise(resolve => setTimeout(resolve, 0));
const el = (app, id) => app.document.getElementById(id);
const active = app => app.ev('state.tutorialActive');
const { stepIndex, stepCount, goToStep: jump } = require('./tutorial-navigation');
async function next(app) { el(app, 'tutorial-next').click(); await tick(); }
async function dispose(app) { if (active(app)) el(app, 'tutorial-skip').click(); await tick(); app.window.close(); }

// Step indices matching js/core/tutorial.js
const STEP = {
  TREE_MENU: 0,
  EXPLORE_ITEM: 1,
  EXPLORE_BRANCH: 2,
  EXPLORE_NODE: 3,
  TOPIC_PROMPT: 4,
  FILE_PROMPT: 5,
  TREE_IMPORT: 6,
  CANVAS: 7,
  CHOOSE_TOPIC: 8,
  SINGLE_LESSON: 9,
  BATCH_LESSONS: 10,
  TRY_QUESTION: 11,
  PROGRESS: 12,
  OPEN_NOTES: 13,
  WRITE_NOTE: 14,
  EDIT_MODE: 15,
  TRY_EDITING: 16,
  MARK_KNOWN_MODE: 17,
  MARK_TOPIC: 18,
  UNLOCK: 19,
  SAVE_TREE: 20,
  SAVED_TREES: 21,
  EXPORT: 22,
  ACCOUNT_SETTINGS: 23,
  ACCOUNT_SYNC: 24,
};

// Observe genuine app errors rather than allowing jsdom console errors to pass.
function fresh(options) {
  const app = loadApp(options);
  app.errors = [];
  app.window.addEventListener('error', e => app.errors.push(e.error));
  return app;
}

test('first visit opens a UI tour; skipping reveals replay and remembers dismissal', async () => {
  const app = fresh({ tutorialSeen: false });
  try {
    assert.equal(active(app), true);
    assert.equal(el(app, 'tutorial-layer').hidden, false);
    assert.equal(el(app, 'menu-tutorial').hidden, true);
    assert.equal(app.ev('state.nodes.size'), 3);
    assert.equal(el(app, 'btn-tree-menu').hasAttribute('inert'), false);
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
    assert.equal(count, 25);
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
      assert.equal(JSON.stringify(app.window.localStorage), storageBefore);
      assert.equal(el(app, 'menu-tutorial').hidden, false);
    }
    assert.deepEqual(app.errors, []);
  } finally { await dispose(app); }
});

test('Next demonstrates the whole redesigned workflow including Explore trees, single-lesson, and batch modals', async () => {
  const app = fresh({ tutorialSeen: false });
  try {
    // 0 -> 1: Tree menu open
    await next(app);
    assert.equal(el(app, 'tree-menu').classList.contains('open'), true);
    // 1 -> 2: Explore trees opens Mathematics directly with branch rail & DAG
    await next(app);
    assert.equal(el(app, 'explorer-backdrop').classList.contains('open'), true);
    assert.equal(el(app, 'explorer-collection-picker').hidden, true);
    assert.equal(el(app, 'explorer-rail').querySelectorAll('.explorer-branch-btn').length, 10);
    assert.ok(el(app, 'explorer-nodes').querySelectorAll('.explorer-bars i.on').length > 0);
    // 2 -> 3: Local Neighborhood with solid/dashed cross-branch links & Full path toggle
    await next(app);
    assert.equal(app.ev('mathAtlas.mode'), 'neighbors');
    assert.ok(el(app, 'explorer-mode-path'));
    assert.ok(el(app, 'explorer-edges').querySelector('.explorer-edge-external'));
    // 3 -> 4: Design a custom tree (From a topic) with collapsed View prompt
    await next(app);
    assert.equal(el(app, 'explorer-backdrop').classList.contains('open'), false);
    assert.equal(el(app, 'tree-modal-backdrop').classList.contains('open'), true);
    assert.equal(el(app, 'tree-prompt-details').open, false);
    assert.match(el(app, 'tree-prompt-box').value, /Learning something new/);
    // 4 -> 5: From a file
    await next(app);
    assert.equal(el(app, 'tree-mode-tab-file').classList.contains('active'), true);
    assert.equal(el(app, 'tree-file-prompt-details').open, false);
    // 5 -> 6 -> 7: Bring your tree back (clipboard/upload/manual) -> sample tree on canvas
    await next(app);
    assert.equal(el(app, 'tree-json-manual').open, false);
    assert.ok(el(app, 'btn-paste-tree-json'));
    await next(app);
    assert.equal(el(app, 'tree-modal-backdrop').classList.contains('open'), false);
    // 7 -> 8 -> 9: Open topic -> redesigned Single-lesson modal
    await next(app); await next(app);
    assert.equal(el(app, 'modal-backdrop').classList.contains('open'), true);
    assert.equal(el(app, 'single-prompt-details').open, false);
    assert.equal(el(app, 'single-lesson-manual').open, false);
    assert.ok(el(app, 'btn-paste-single-lesson'));
    // 9 -> 10: Batch generation modal
    await next(app);
    assert.equal(el(app, 'generation-modal-backdrop').classList.contains('open'), true);
    // 10 -> 11: Prepared sample lesson opens viewer
    await next(app);
    assert.equal(el(app, 'session-viewer').classList.contains('sv-open'), true);
    assert.equal(app.ev('viewer.total'), 1);
    // 11 -> 12: Answer question
    await next(app);
    assert.equal(app.ev('viewer.score'), 1);
    assert.equal(app.document.querySelector('.q-feedback').textContent, '✓ Correct');
    // 12 -> 13 -> 14: Notes panel
    await next(app); await next(app);
    assert.equal(el(app, 'sv-notes-panel').classList.contains('open'), true);
    // 14 -> 15 -> 16: Edit mode
    await next(app); await next(app);
    assert.equal(app.ev('state.mode'), 'edit');
    // 16 -> 17 -> 18: Mark known mode
    await next(app); await next(app);
    assert.equal(app.ev('state.mode'), 'markKnown');
    // 18 -> 19: Mark topic complete unlocks node 3
    await next(app);
    assert.equal(app.ev('nodeStatus(3)'), 'available');
    // 19 -> 20: My Trees modal
    await next(app);
    assert.equal(el(app, 'library-modal-backdrop').classList.contains('open'), true);
    // 20 -> 21: Save sample tree (in-memory only)
    await next(app);
    assert.equal(app.document.querySelectorAll('#library-grid .library-card').length, 1);
    assert.equal(app.window.localStorage.getItem('tree-library'), null);
    // 21 -> 22 -> 23 -> 24 -> end
    await next(app); await next(app); await next(app); await next(app);
    assert.equal(active(app), false);
    assert.equal(app.ev('state.nodes.size'), 0);
    assert.equal(app.ev('Object.keys(libraryCache).length'), 0);
    assert.equal(app.window.localStorage.getItem('tree-progress'), null);
    assert.equal(app.window.location.hash, '');
    assert.deepEqual(app.errors, []);
  } finally { await dispose(app); }
});

test('highlighted controls perform actual actions across Explore trees, redesigned modals, lesson, notes, edit, and library', async () => {
  const app = fresh({ tutorialSeen: false });
  try {
    // Tree -> Explore trees -> click a card in branch DAG -> toggle Full path
    el(app, 'btn-tree-menu').click(); await tick();
    assert.equal(stepIndex(app), STEP.EXPLORE_ITEM);
    el(app, 'menu-explore-trees').click(); await tick();
    assert.equal(stepIndex(app), STEP.EXPLORE_BRANCH);
    el(app, 'explorer-nodes').querySelector('[data-math-id="math_complex_numbers"]').click(); await tick();
    assert.equal(stepIndex(app), STEP.EXPLORE_NODE);
    assert.equal(app.ev('mathAtlas.selectedId'), 'math_complex_numbers');
    el(app, 'explorer-mode-path').click();
    assert.equal(app.ev('mathAtlas.mode'), 'path');

    // Topic prompt: editing topic and expanding View prompt works
    await jump(app, STEP.TOPIC_PROMPT);
    el(app, 'tree-topic-input').value = 'Algebra';
    el(app, 'tree-topic-input').dispatchEvent(new app.window.Event('input'));
    assert.match(el(app, 'tree-prompt-box').value, /Algebra/);
    el(app, 'tree-prompt-details').open = true;
    assert.equal(el(app, 'tree-prompt-details').closest('[inert]'), null);

    // Tree import: clicking Paste from clipboard or Upload .json file loads sample cleanly
    await jump(app, STEP.TREE_IMPORT);
    assert.equal(app.document.querySelector('#tree-modal-backdrop .upload-dropzone'), null);
    app.document.querySelector('#tree-modal-backdrop .single-upload-btn').click(); await tick();
    assert.equal(stepIndex(app), STEP.CANVAS);

    // Clicking blue node opens single-lesson modal; Paste from clipboard jumps to sample lesson
    await jump(app, STEP.CHOOSE_TOPIC);
    app.ev('state.nodes.get(2).el.click()'); await tick();
    assert.equal(stepIndex(app), STEP.SINGLE_LESSON);
    assert.equal(el(app, 'modal-backdrop').classList.contains('open'), true);
    el(app, 'btn-paste-single-lesson').click(); await tick();
    assert.equal(stepIndex(app), STEP.TRY_QUESTION);
    assert.equal(el(app, 'session-viewer').classList.contains('sv-open'), true);

    // Also verify Generate multiple lessons… advances from Single-lesson to Batch lessons
    await jump(app, STEP.SINGLE_LESSON);
    el(app, 'btn-generate-tree-lessons').click(); await tick();
    assert.equal(stepIndex(app), STEP.BATCH_LESSONS);
    assert.equal(el(app, 'generation-modal-backdrop').classList.contains('open'), true);

    // Lesson quiz, notes, editing, mark-known, and My Trees save
    await next(app);
    app.document.querySelector('#sv-body .q-opt').click(); await tick();
    assert.equal(stepIndex(app), STEP.PROGRESS);
    assert.equal(app.ev('viewer.answers.size'), 1);
    await jump(app, STEP.OPEN_NOTES);
    el(app, 'btn-toggle-notes').click(); await tick();
    assert.equal(stepIndex(app), STEP.WRITE_NOTE);
    el(app, 'sv-notes-ta').value = 'Temporary note';
    el(app, 'sv-notes-ta').dispatchEvent(new app.window.Event('input'));
    assert.equal(app.ev('state.nodes.get(2)._notes'), 'Temporary note');
    await jump(app, STEP.TRY_EDITING);
    el(app, 'btn-add-node').click();
    assert.equal(app.ev('state.nodes.size'), 4);
    await jump(app, STEP.MARK_TOPIC);
    app.ev('state.nodes.get(2).el.click()'); await tick();
    assert.equal(app.ev('nodeStatus(3)'), 'available');
    await jump(app, STEP.SAVE_TREE);
    el(app, 'btn-save-current-tree').click(); await tick();
    assert.equal(stepIndex(app), STEP.SAVED_TREES);
    assert.equal(app.document.querySelectorAll('#library-grid .library-card').length, 1);
    assert.deepEqual(app.errors, []);
  } finally { await dispose(app); }
});

test('skip restores object identity, unsaved edits, lesson DOM, notes, mode, explorer state, and viewport', async () => {
  const app = fresh();
  try {
    app.window.__tree = app.fixture('mini-tree.json');
    app.ev(`loadFromJSON(JSON.parse(__tree)); state.nodes.get(1).label = 'Unsaved label';
      state.nodes.get(2)._notes = 'Real notes'; openViewer(state.nodes.get(2)._sessionTxt, 2);
      state.viewport = {x: 42, y: 99, scale: 1.4}; applyTransform(false); setMode('edit');
      mathAtlas.branchId = 'math_number_theory'; mathAtlas.selectedId = 'math_divisibility_and_modular_arithmetic';`);
    const nodes = app.ev('state.nodes'), node = app.ev('state.nodes.get(1)'), nodeDOM = node.el;
    const lessonDOM = el(app, 'sv-body').firstChild;
    const before = app.ev('JSON.stringify({tree:buildTreeJSON(true), viewport:state.viewport, mode:state.mode, notes:state.nodes.get(2)._notes})');
    const modeLabel = el(app, 'btn-mode').textContent;
    const storage = JSON.stringify(app.window.localStorage);
    el(app, 'menu-tutorial').click(); await jump(app, STEP.EXPLORE_NODE); await jump(app, STEP.SAVE_TREE); await next(app);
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

test('storage failures do not prevent skip/replay and theme demos do not persist', async () => {
  const app = fresh({ tutorialSeen: false, storageUnavailable: true, innerWidth: 390 });
  try {
    const dark = app.document.documentElement.classList.contains('dark');
    await jump(app, STEP.ACCOUNT_SETTINGS);
    el(app, 'menu-dark-mode').click();
    assert.equal(app.document.documentElement.classList.contains('dark'), !dark);
    app.press('Escape'); await tick();
    assert.equal(active(app), false);
    assert.equal(app.document.documentElement.classList.contains('dark'), dark);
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
    el(app, 'menu-tutorial').click(); await jump(app, STEP.SAVE_TREE); await next(app);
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
  const app = fresh({tutorialSeen:false});
  try {
    for (const id of ['btn-tree-menu','tutorial-skip','tutorial-back','tutorial-next']) {
      el(app,id).getClientRects = () => el(app,id).disabled ? [] : [{}];
    }
    el(app,'tutorial-card').focus();
    app.press('Tab', el(app,'tutorial-card'));
    assert.equal(app.document.activeElement.id,'btn-tree-menu');
    app.press('Tab', el(app,'btn-tree-menu'));
    assert.equal(app.document.activeElement.id,'tutorial-skip');
    await next(app); await next(app);
    el(app,'tutorial-back').click(); await tick();
    assert.equal(stepIndex(app), STEP.EXPLORE_ITEM);
    assert.equal(el(app,'tree-menu').classList.contains('open'),true);
    assert.equal(el(app,'explorer-backdrop').classList.contains('open'),false);
    app.press('Escape'); await tick();
    assert.equal(app.document.activeElement.id,'btn-account-menu');
    assert.deepEqual(app.errors,[]);
  } finally { await dispose(app); }
});

test('visible tutorial instructions preserve normal dialog sizing and edited prompt fields', async () => {
  const app = fresh({tutorialSeen:false});
  try {
    await jump(app, STEP.TOPIC_PROMPT);
    const shell = app.document.querySelector('#tree-modal-backdrop .modal-shell');
    const sizing = () => {
      const css = app.window.getComputedStyle(shell);
      return {width:css.width, maxHeight:css.maxHeight};
    };
    const duringTour = sizing();
    app.document.body.classList.remove('tutorial-active');
    assert.deepEqual(sizing(), duringTour);
    app.document.body.classList.add('tutorial-active');
    el(app,'tree-topic-input').value = 'My custom topic';
    el(app,'tree-topic-input').dispatchEvent(new app.window.Event('input'));
    const prompt = el(app,'tree-prompt-box').value;
    app.window.dispatchEvent(new app.window.Event('resize'));
    await new Promise(resolve => app.window.requestAnimationFrame(resolve));
    assert.notEqual(app.window.getComputedStyle(el(app,'tutorial-content')).display, 'none');
    assert.deepEqual(sizing(), duringTour);
    assert.equal(el(app,'tree-topic-input').value, 'My custom topic');
    assert.equal(el(app,'tree-prompt-box').value, prompt);
    assert.equal(stepIndex(app), STEP.TOPIC_PROMPT);
    assert.deepEqual(app.errors,[]);
  } finally { await dispose(app); }
});

test('progress step starts expanded even when the viewer fills the available space', async () => {
  const app = fresh({tutorialSeen:false});
  try {
    const box = (left, top, right, bottom) => ({left, top, right, bottom, width:right-left, height:bottom-top});
    el(app,'sv-window').getBoundingClientRect = () => box(12, 12, 1268, 756);
    el(app,'tutorial-card').getBoundingClientRect = () => box(0, 0, 350, 250);
    const score = el(app,'sv-score'), progress = el(app,'sv-progress-wrap');
    score.getClientRects = progress.getClientRects = () => [{}];
    score.getBoundingClientRect = () => box(1000, 40, 1150, 70);
    progress.getBoundingClientRect = () => box(32, 80, 1248, 96);
    await jump(app, STEP.PROGRESS);
    assert.notEqual(app.window.getComputedStyle(el(app,'tutorial-content')).display,'none');
    assert.equal(app.document.querySelectorAll('#tutorial-mask rect[id^="tutorial-hole"]').length,2);
    assert.deepEqual(app.errors,[]);
  } finally { await dispose(app); }
});

test('mobile instructions stay visible without hint or step selection controls', async () => {
  const app = fresh({tutorialSeen:false,innerWidth:390});
  try {
    await jump(app, STEP.BATCH_LESSONS);
    assert.equal(el(app,'tutorial-toggle'),null);
    assert.equal(el(app,'tutorial-section'),null);
    assert.notEqual(app.window.getComputedStyle(el(app,'tutorial-content')).display,'none');
    assert.match(el(app,'tutorial-intro').textContent,/Tap Try lesson/);
    assert.equal(el(app,'tutorial-next').textContent,'Try lesson →');
    await next(app);
    assert.notEqual(app.window.getComputedStyle(el(app,'tutorial-content')).display,'none');
    assert.deepEqual(app.errors,[]);
  } finally {await dispose(app);}
});

test('unlock, My Trees, save, and reopening steps explain and perform the actual navigation', async () => {
  const app = fresh({tutorialSeen:false,innerWidth:390});
  try {
    await jump(app, STEP.UNLOCK);
    assert.equal(app.ev('nodeStatus(3)'),'available');
    assert.equal(el(app,'tutorial-next').textContent,'My Trees →');
    assert.match(el(app,'tutorial-intro').textContent,/Tap My Trees/);
    assert.equal(el(app,'btn-my-trees').hasAttribute('inert'),false);
    el(app,'btn-my-trees').click(); await tick();
    assert.equal(stepIndex(app), STEP.SAVE_TREE);
    assert.equal(el(app,'library-modal-backdrop').classList.contains('open'),true);
    assert.equal(el(app,'tutorial-next').textContent,'Save sample →');
    assert.match(el(app,'tutorial-intro').textContent,/name this sample Tutorial tree/);
    await next(app);
    assert.equal(stepIndex(app), STEP.SAVED_TREES);
    assert.equal(app.document.querySelector('.lc-name').textContent,'Tutorial tree');
    assert.equal(el(app,'tutorial-next').textContent,'Open tree →');
    assert.equal(app.window.localStorage.getItem('tree-library'),null);
    const rename = app.document.querySelector('.lc-rename');
    assert.equal(rename.closest('[inert]'),null);
    rename.click(); await tick();
    assert.equal(el(app,'app-dialog-backdrop').classList.contains('open'),true);
    app.submitDialog('My renamed sample'); await tick();
    assert.equal(app.document.querySelector('.lc-name').textContent,'My renamed sample');
    app.document.querySelector('.lc-dup').click(); await tick();
    assert.equal(app.document.querySelectorAll('.library-card').length,2);
    assert.equal(app.window.localStorage.getItem('tree-library'),null);
    await next(app);
    assert.equal(stepIndex(app), STEP.EXPORT);
    assert.equal(el(app,'library-modal-backdrop').classList.contains('open'),false);
    assert.equal(el(app,'tree-menu').classList.contains('open'),true);
    assert.equal(app.ev('state.libraryId !== null'),true);
    assert.deepEqual(app.errors,[]);
  } finally {await dispose(app);}
});

test('advancing through the tutorial keeps practice edits until the tour ends', async () => {
  const app = fresh({tutorialSeen:false});
  try {
    await jump(app, STEP.TRY_EDITING);
    const label = app.ev('state.nodes.get(2).el.querySelector(".node-text")');
    label.textContent='My practice topic';
    label.dispatchEvent(new app.window.Event('input'));
    await next(app);
    assert.equal(app.ev('state.nodes.get(2).label'),'My practice topic');
    await next(app);
    assert.equal(app.ev('state.nodes.get(2).label'),'My practice topic');
    el(app,'tutorial-skip').click();
    assert.equal(app.ev('state.nodes.size'),0);
    assert.deepEqual(app.errors,[]);
  } finally {await dispose(app);}
});

test('the saved-tree step keeps the copy just saved when the demo library already has entries', async () => {
  const app = fresh({tutorialSeen:false});
  try {
    app.ev("libraryCache={older:{name:'Earlier example',savedAt:1,data:buildTreeJSON(true)}}");
    await jump(app, STEP.SAVE_TREE);
    await next(app);
    const savedId = app.ev('state.libraryId');
    assert.notEqual(savedId,'older');
    assert.equal(app.ev('libraryCache[state.libraryId].name'),'Tutorial tree');
    assert.equal(app.document.querySelector('.library-card-open .lc-name').textContent,'Tutorial tree');
    await next(app);
    assert.equal(app.ev('state.libraryId'),savedId);
    assert.equal(el(app,'library-modal-backdrop').classList.contains('open'),false);
    assert.deepEqual(app.errors,[]);
  } finally {await dispose(app);}
});

test('file tab and prompt have separate spotlights that leave the topic tab shaded', async () => {
  const app = fresh({tutorialSeen:false});
  try {
    await jump(app, STEP.FILE_PROMPT);
    const box = (left, top, right, bottom) => ({left, top, right, bottom, width:right-left, height:bottom-top});
    const tab = el(app, 'tree-mode-tab-file'), panel = el(app, 'tree-mode-file-panel');
    tab.getClientRects = panel.getClientRects = () => [{}];
    tab.getBoundingClientRect = () => box(300, 100, 500, 140);
    panel.getBoundingClientRect = () => box(100, 170, 500, 400);
    app.window.dispatchEvent(new app.window.Event('resize'));
    await new Promise(resolve => app.window.requestAnimationFrame(resolve));
    const holes = [...app.document.querySelectorAll('#tutorial-mask rect[id^="tutorial-hole"]')];
    assert.equal(holes.length, 2);
    assert.equal(+holes[0].getAttribute('x'), 300);
    assert.equal(+holes[0].getAttribute('width'), 200);
    assert.equal(+holes[1].getAttribute('y'), 164);
    assert.ok(holes.every(h => !(150 >= +h.getAttribute('x') && 150 <= +h.getAttribute('x') + +h.getAttribute('width') && 120 >= +h.getAttribute('y') && 120 <= +h.getAttribute('y') + +h.getAttribute('height'))));
    await jump(app, STEP.TREE_IMPORT);
    assert.equal(app.document.querySelectorAll('.tutorial-extra-spotlight').length, 0);
    assert.deepEqual(app.errors, []);
  } finally { await dispose(app); }
});

test('notes drawing controls work during the tour and restore the original sketch and tool', async () => {
  const app = fresh();
  try {
    app.window.__tree = app.fixture('mini-tree.json');
    app.ev(`loadFromJSON(JSON.parse(__tree)); state.nodes.get(2)._drawing = [{color:'red',points:[[10,20],[30,40]]}];
      openViewer(state.nodes.get(2)._sessionTxt, 2); toggleNotesPanel(); setNotesMode(true);`);
    app.document.querySelector('[data-drawing-tool="red"]').click();
    const drawingDOM = el(app,'sv-drawing-pad').firstChild;
    const drawing = app.ev('state.nodes.get(2)._drawing');
    el(app,'menu-tutorial').click(); await jump(app, STEP.WRITE_NOTE);
    assert.equal(el(app,'sv-notes-ta').hidden,false);
    assert.doesNotMatch(el(app,'tutorial-intro').textContent,/Draw with a mouse/);
    el(app,'sv-notes-draw-tab').click();
    assert.equal(el(app,'sv-notes-drawing').hidden,false);
    app.document.querySelector('[data-drawing-tool="blue"]').click();
    assert.equal(app.ev('drawingTool'),'blue');
    app.ev(`state.nodes.get(2)._drawing=[{color:'blue',points:[[1,2],[3,4]]}]; renderNotesDrawing();`);
    el(app,'sv-drawing-undo').click();
    assert.equal(app.ev('state.nodes.get(2)._drawing.length'),0);
    el(app,'tutorial-skip').click(); await tick();
    assert.equal(app.ev('state.nodes.get(2)._drawing'),drawing);
    assert.equal(el(app,'sv-drawing-pad').firstChild,drawingDOM);
    assert.equal(el(app,'sv-notes-drawing').hidden,false);
    assert.equal(el(app,'sv-notes-draw-tab').getAttribute('aria-selected'),'true');
    assert.equal(app.ev('drawingTool'),'red');
    assert.equal(app.document.querySelector('[data-drawing-tool="red"]').getAttribute('aria-pressed'),'true');
    assert.deepEqual(app.errors, []);
  } finally { await dispose(app); }
});

test('page exit restores and saves real unsaved work rather than tutorial examples', async () => {
  const app = fresh();
  try {
    app.window.__tree = app.fixture('mini-tree.json');
    app.ev(`loadFromJSON(JSON.parse(__tree)); state.topic='My unsaved work'; state.nodes.get(1).label='My edited topic';`);
    el(app,'menu-tutorial').click(); await jump(app, STEP.SAVE_TREE); await next(app);
    app.ev('autosaveTreeOnPageExit()');
    assert.equal(app.window.localStorage.getItem('tree-library'), null);
    app.window.dispatchEvent(new app.window.Event('pagehide'));
    assert.equal(active(app),false);
    const entries=Object.values(JSON.parse(app.window.localStorage.getItem('tree-library')));
    assert.equal(entries.length,1);
    assert.equal(entries[0].data.topic,'My unsaved work');
    assert.ok(entries[0].data.nodes.some(n=>n.label==='My edited topic'));
    assert.ok(!JSON.stringify(entries).includes('Tutorial tree'));
    assert.deepEqual(app.errors, []);
  } finally { await dispose(app); }
});
