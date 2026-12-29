const test = require('node:test');
const assert = require('node:assert/strict');
const { loadApp } = require('./harness');

const tick = (ms = 0) => new Promise(r => setTimeout(r, ms));

// Loads a fixture tree by name through the real loadFromJSON.
function loadTree(app, fixture) {
  app.window.__json = app.fixture(fixture);
  return app.ev('loadFromJSON(JSON.parse(__json))');
}
const nodeIdByLabel = (app, label) => app.ev(`[...state.nodes.values()].find(n => n.label === ${JSON.stringify(label)}).id`);
const optionByText = (app, qn, text, attr = 'qn') =>
  [...app.document.querySelectorAll(`.q-card[data-${attr}="${qn}"] .q-opt`)].find(b => b.querySelector('.q-text').textContent === text);

/* ── account panel ── */
test('signed-in panel is hidden until someone is signed in', () => {
  const app = loadApp();
  const panel = app.document.getElementById('account-signed-in-panel');
  assert.equal(app.window.getComputedStyle(panel).display, 'none');
  app.ev("showSignedInPanel({ email: 'a@b.co', username: 'bob' })");
  assert.equal(app.window.getComputedStyle(panel).display, 'flex');
  app.ev('showSignedOutPanel()');
  assert.equal(app.window.getComputedStyle(panel).display, 'none');
});

test('password field switches autocomplete hint between sign-in and sign-up', () => {
  const app = loadApp();
  const pw = app.document.getElementById('account-password-input');
  assert.equal(pw.autocomplete, 'current-password');
  app.ev("setAccountMode('signup')");
  assert.equal(pw.autocomplete, 'new-password');
});

/* ── loading trees ── */
test('a valid tree loads, lays out by depth, and drops the implied edge', () => {
  const app = loadApp();
  assert.equal(loadTree(app, 'mini-tree.json'), true);
  assert.equal(app.ev('state.nodes.size'), 4);
  assert.equal(app.ev('state.topic'), 'Mini');
  assert.equal(app.ev('state.language'), 'English');
  const depths = app.ev('[...state.nodes.values()].map(n => n.label + ":" + n.depth).join(",")');
  assert.equal(depths, 'Alpha:0,Beta:1,Gamma:2,Delta:3');
  // a→c is implied by a→b→c and removed; edge elements are cached one per edge
  assert.equal(app.ev('state.edges.size'), 3);
  assert.equal(app.ev('edgeEls.size'), 3);
  assert.deepEqual(app.toasts(), []);
});

test('edges run from the right edge of the prerequisite to the left edge of the dependent', () => {
  const app = loadApp();
  loadTree(app, 'mini-tree.json');
  const bad = app.ev(`
    const out = [];
    forEachEdge((f, t, key) => {
      const from = state.nodes.get(f), to = state.nodes.get(t);
      const m = edgeEls.get(key).getAttribute('d').match(/^M([-\\d.]+),([-\\d.]+) C.* ([-\\d.]+),([-\\d.]+)$/);
      if (+m[1] !== from.x + nodeW() || +m[3] !== to.x) out.push(key);
    });
    out.join(',')`);
  assert.equal(bad, '');
});

test('tall nodes in the same column are spaced by their measured heights and keep centered edges', () => {
  const app = loadApp();
  app.ev(`loadFromJSON({
    topic: 'Tall cards',
    nodes: [
      { id: 'a', label: 'Determinants via Alternating Multilinearity and Row Operations' },
      { id: 'b', label: 'Eigenvalues, Eigenvectors, Eigenspaces, and Invariant Lines' },
      { id: 'c', label: 'Multiplicativity, Invertibility, Transpose, and Similarity Invariance', requires: ['a', 'b'] }
    ]
  })`);
  app.ev(`
    const nodes = [...state.nodes.values()];
    const heights = [140, 130, 96];
    nodes.forEach((n, i) => Object.defineProperty(n.el, 'offsetHeight', { configurable: true, get: () => heights[i] }));
    layout();
  `);
  const [a, b, c] = app.ev(`[...state.nodes.values()].map(n => ({ y: n.y, h: n.h, cy: n._cy }))`);
  const gap = app.ev('ROW_GAP');
  assert.equal(a.h, 140);
  assert.equal(b.h, 130);
  assert.equal(b.y - (a.y + a.h), Math.round(gap));
  assert.equal(a.cy, a.y + 70);
  assert.equal(b.cy, b.y + 65);
  assert.equal(c.cy, c.y + 48);
  const edgeStartY = app.ev(`(() => {
    const [a, , c] = [...state.nodes.values()];
    const m = edgeEls.get(edgeKey(a.id, c.id)).getAttribute('d').match(/^M[-\\d.]+,([-\\d.]+) C.* [-\\d.]+,([-\\d.]+)$/);
    return [+m[1], +m[2]];
  })()`);
  assert.deepEqual([...edgeStartY], [a.cy, c.cy]);

  // Edit mode measures resting text height cleanly without inflating node heights.
  app.ev(`(() => {
    setMode('edit');
    const first = [...state.nodes.values()][0];
    const inner = first.el.querySelector('.node-inner');
    const textEl = first.el.querySelector('.node-text');
    Object.defineProperty(first.el, 'offsetHeight', { configurable: true, get: () => 260 });
    Object.defineProperty(first.el, 'clientHeight', { configurable: true, get: () => 257 });
    Object.defineProperty(textEl, 'offsetParent', { configurable: true, get: () => inner });
    Object.defineProperty(textEl, 'offsetTop', { configurable: true, get: () => 28 });
    Object.defineProperty(textEl, 'offsetHeight', { configurable: true, get: () => 90 });
    layout();
  })()`);
  assert.equal(app.ev('[...state.nodes.values()][0].h'), app.ev('Math.ceil(28 + 90 + Math.round(11 * LAYOUT_SCALE) + 3)'));
});

test('repairable problems in a tree file are dropped and reported', () => {
  const app = loadApp();
  assert.equal(loadTree(app, 'bad-tree.json'), true);
  assert.equal(app.ev('state.nodes.size'), 5);
  assert.equal(app.ev('state.edges.size'), 2); // x→y, and one direction of the p/q pair
  const [msg] = app.toasts();
  for (const part of ['1 prerequisite pointing at a topic that doesn\'t exist', '1 topic listing itself', '1 link that would form a loop', '1 repeated id'])
    assert.ok(msg.includes(part), `missing "${part}" in: ${msg}`);
  // and the graph is still acyclic, so every node got a depth
  assert.equal(app.ev('[...state.nodes.values()].every(n => Number.isInteger(n.depth))'), true);
});

test('a file that is not a tree is rejected and leaves the current tree alone', () => {
  const app = loadApp();
  loadTree(app, 'mini-tree.json');
  assert.equal(app.ev('loadFromJSON({ hello: 1 })'), false);
  assert.equal(app.ev('loadFromJSON({ nodes: [] })'), false);
  assert.equal(app.ev('state.nodes.size'), 4);
  assert.equal(app.toasts().length, 2);
});

test('deleting a node removes its edges and edge elements', () => {
  const app = loadApp();
  loadTree(app, 'mini-tree.json');
  app.ev(`deleteNode(${nodeIdByLabel(app, 'Beta')})`);
  // a→b and b→c went with it; c→d is untouched
  assert.equal(app.ev('state.edges.size'), 1);
  assert.equal(app.ev('edgeEls.size'), 1);
  assert.equal(app.ev(`dependentsOf(${nodeIdByLabel(app, 'Alpha')}).length`), 0);
  assert.equal(app.ev(`prereqsOf(${nodeIdByLabel(app, 'Gamma')}).length`), 0);
});

test('loading a new tree closes the viewer and cancels link mode', () => {
  const app = loadApp();
  loadTree(app, 'mini-tree.json');
  const id = nodeIdByLabel(app, 'Beta');
  app.ev(`openViewer(state.nodes.get(${id})._sessionTxt, ${id})`);
  assert.ok(app.document.getElementById('session-viewer').classList.contains('sv-open'));
  app.ev(`startLink(${id})`);
  assert.ok(app.document.body.classList.contains('linking-mode'));

  loadTree(app, 'mini-tree.json'); // ids restart at 1, so a stale viewer would point at the wrong node
  assert.equal(app.ev('viewer.nodeId'), null);
  assert.ok(!app.document.getElementById('session-viewer').classList.contains('sv-open'));
  assert.ok(!app.document.body.classList.contains('linking-mode'));
});

/* ── viewer ── */
test('viewer marks answers, saves them by original letter, and restores them', () => {
  const app = loadApp();
  loadTree(app, 'mini-tree.json');
  const id = nodeIdByLabel(app, 'Beta');
  app.ev(`openViewer(state.nodes.get(${id})._sessionTxt, ${id})`);
  assert.equal(app.ev('viewer.total'), 2);

  optionByText(app, 1, '7').click();
  assert.equal(app.document.querySelectorAll('.sv-checkpoint.done').length, 1);
  assert.equal(app.document.querySelector('.q-card[data-qn="1"] .q-correct .q-text').textContent, '7');
  assert.equal(app.ev(`state.nodes.get(${id})._sessionAnswers[1]`), 'C'); // original letter in the .txt
  assert.equal(app.ev(`state.nodes.get(${id}).done`), false);

  optionByText(app, 2, '5').click(); // wrong
  assert.match(app.document.getElementById('qfb-2').textContent, /Correct answer: [A-D]/);
  assert.equal(app.ev(`state.nodes.get(${id}).done`), true); // all scoreable questions answered

  // bonus
  optionByText(app, 1, 'yes', 'bn').click();
  assert.ok(app.document.querySelector('.q-card[data-bn="1"] .q-correct'));
  assert.equal(app.ev(`state.nodes.get(${id})._bonusAnswers[1]`), 'B');

  // reopen from scratch: answers come back attached to the same options
  app.ev('viewer.nodeId = null');
  app.ev(`continueViewer(${id})`);
  assert.equal(app.document.querySelector('.q-card[data-qn="1"] .q-correct .q-text').textContent, '7');
  assert.equal(app.document.querySelector('.q-card[data-qn="2"] .q-wrong .q-text').textContent, '5');
  assert.ok(optionByText(app, 1, '7').disabled);
});

test('a saved answer stays attached to its option however the options get shuffled', () => {
  const app = loadApp();
  loadTree(app, 'mini-tree.json');
  const id = nodeIdByLabel(app, 'Beta');
  // Save "C" (the prime, 7) as the original letter, then open under a different shuffle seed
  // by editing the question text slightly — the *option* must still be the one marked right.
  app.ev(`state.nodes.get(${id})._sessionAnswers = { 1: 'C' }`);
  app.ev(`state.nodes.get(${id})._sessionTxt = state.nodes.get(${id})._sessionTxt.replace('Which of these is prime?', 'Which of these numbers is prime?')`);
  app.ev(`openViewer(state.nodes.get(${id})._sessionTxt, ${id})`);
  assert.equal(app.document.querySelector('.q-card[data-qn="1"] .q-correct .q-text').textContent, '7');
  assert.equal(app.document.querySelectorAll('.q-card[data-qn="1"] .q-wrong').length, 0);
});

test('a question without a valid answer key is flagged, not scored', () => {
  const app = loadApp();
  loadTree(app, 'mini-tree.json');
  const id = nodeIdByLabel(app, 'Beta');
  // One good question, one whose tag names a letter that isn't an option.
  const txt = app.fixture('mini-lesson.txt').replace('[ANSWER: A]', '[ANSWER: E]');
  app.window.__txt = txt;
  app.ev(`openViewer(__txt, ${id})`);
  assert.equal(app.ev('viewer.total'), 1);
  assert.equal(app.document.querySelectorAll('.q-card-invalid').length, 1);
  assert.ok(app.document.querySelector('.q-card-invalid .q-opt').disabled);
  assert.equal(app.document.querySelectorAll('.sv-checkpoint').length, 1);
  assert.match(app.toasts().join(' '), /no valid answer key/);
});

test('a lesson with no usable answers does not open, and says why', () => {
  const app = loadApp();
  loadTree(app, 'mini-tree.json');
  const id = nodeIdByLabel(app, 'Beta');
  app.window.__txt = app.fixture('no-answers-lesson.txt');
  app.ev(`openViewer(__txt, ${id})`);
  assert.ok(!app.document.getElementById('session-viewer').classList.contains('sv-open'));
  assert.match(app.toasts()[0], /valid answer key/);

  app.ev(`openViewer('just some text', ${id})`);
  assert.match(app.toasts()[1], /no \[QUESTION\] blocks/);
});

/* ── graphs ── */
test('graph expressions compile in a sandbox that blocks reaching outside', () => {
  const app = loadApp();
  assert.equal(app.ev("compileGraphExpr('x^2 - 3*x').evaluate({ x: 3 })"), 0);
  assert.ok(app.ev("Number.isFinite(compileGraphExpr('sin(x) + sqrt(x^2 + y^2) + atan2(y, x) + abs(-x)').evaluate({ x: 1, y: 1 }))"));
  for (const bad of ["evaluate('1+1')", "import({ a: 1 })", "parse('1')", "simplify('x+x')", "createUnit('foo')"])
    assert.throws(() => app.ev(`compileGraphExpr(${JSON.stringify(bad)}).evaluate()`), /disabled/, bad);
});

/* ── modes, keyboard, escape ── */
test('modes are mutually exclusive', () => {
  const app = loadApp();
  const click = id => app.document.getElementById(id).click();
  click('mode-edit-item');
  assert.equal(app.ev('state.mode'), 'edit');
  assert.ok(app.document.body.classList.contains('edit-mode'));
  click('mode-mark-known-item');
  assert.equal(app.ev('state.mode'), 'markKnown');
  assert.ok(!app.document.body.classList.contains('edit-mode'));
  assert.ok(app.document.body.classList.contains('mark-known-mode'));
  click('mode-mark-known-item'); // toggles off
  assert.equal(app.ev('state.mode'), 'browse');
});

test('one Escape closes one thing: a modal first, then mark-known mode', async () => {
  const app = loadApp();
  app.document.getElementById('mode-mark-known-item').click();
  app.document.getElementById('btn-my-trees').click();
  await tick();
  assert.ok(app.document.getElementById('library-modal-backdrop').classList.contains('open'));

  app.press('Escape');
  assert.ok(!app.document.getElementById('library-modal-backdrop').classList.contains('open'));
  assert.equal(app.ev('state.mode'), 'markKnown'); // survived the press that closed the modal

  app.press('Escape');
  assert.equal(app.ev('state.mode'), 'browse');
});

test('opening a modal moves focus in, and closing returns it', async () => {
  const app = loadApp();
  const opener = app.document.getElementById('btn-my-trees');
  opener.focus();
  opener.click();
  await tick();
  assert.equal(app.document.activeElement.getAttribute('role'), 'dialog');
  app.press('Escape');
  await tick();
  assert.equal(app.document.activeElement, opener);
});

test('dropdown triggers report expanded state', () => {
  const app = loadApp();
  const trigger = app.document.getElementById('btn-tree-menu');
  assert.equal(trigger.getAttribute('aria-expanded'), 'false');
  trigger.click();
  assert.equal(trigger.getAttribute('aria-expanded'), 'true');
  app.press('Escape');
  assert.equal(trigger.getAttribute('aria-expanded'), 'false');
});

test('a node card is keyboard-operable and named for screen readers', () => {
  const app = loadApp();
  loadTree(app, 'mini-tree.json');
  const el = app.ev(`state.nodes.get(${nodeIdByLabel(app, 'Alpha')}).el`);
  assert.equal(el.tabIndex, 0);
  assert.equal(el.getAttribute('role'), 'button');
  assert.equal(el.getAttribute('aria-label'), 'Alpha, available');
  const locked = app.ev(`state.nodes.get(${nodeIdByLabel(app, 'Gamma')}).el`);
  assert.equal(locked.getAttribute('aria-disabled'), 'true');
  app.press('Enter', el);
  assert.ok(app.document.getElementById('modal-backdrop').classList.contains('open'));
});

test('Enter in a node label commits it instead of inserting a line break', () => {
  const app = loadApp();
  loadTree(app, 'mini-tree.json');
  app.document.getElementById('mode-edit-item').click();
  const text = app.ev(`state.nodes.get(${nodeIdByLabel(app, 'Alpha')}).el`).querySelector('.node-text');
  const ev = new app.window.KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true });
  text.dispatchEvent(ev);
  assert.equal(ev.defaultPrevented, true);
});

/* ── prompts / language ── */
test('the learn modal never carries one tree\'s language into another', () => {
  const app = loadApp();
  const input = app.document.getElementById('node-language-input');
  const open = () => app.ev('openLearnModal([...state.nodes.keys()][0])');
  const withLang = lang => { app.window.__t = { language: lang, nodes: [{ id: 'a', label: 'A' }] }; app.ev('loadFromJSON(JSON.parse(JSON.stringify(__t)))'); };

  withLang('Spanish'); open();
  assert.equal(input.value, 'Spanish');
  withLang('French'); open();
  assert.equal(input.value, 'French');           // prefilled value is replaced…
  input.value = 'German';
  withLang('Italian'); open();
  assert.equal(input.value, 'German');           // …but a language typed by hand is kept
});

test('tree prompts: language example is templated, and the file-only rule is scoped to the final message', () => {
  const app = loadApp();
  const topic = app.ev(`renderTreePrompt({ topic: 'Optics', fileSlug: 'optics', language: 'English', languageClause: '' })`);
  const file  = app.ev('renderTreePromptFromFile()');
  assert.ok(topic.includes('"language": "English"'));
  assert.ok(!topic.includes('"language": "Spanish"') && !file.includes('"language": "Spanish"'));
  assert.ok(!topic.includes('isSpanish') && !file.includes('isSpanish'));
  for (const p of [topic, file]) {
    assert.ok(p.includes('once the tree is built, your final message should contain nothing but the file itself'));
    assert.ok(!p.includes('your visible output should contain nothing but the file itself'));
  }
  const principles = app.ev('TREE_DESIGN_PRINCIPLES');
  assert.ok(topic.includes(principles) && file.includes(principles));
});

/* ── small units ── */
test('slugify keeps non-Latin text', () => {
  const app = loadApp();
  assert.equal(app.ev("slugify('微积分 入门')"), '微积分_入门');
  assert.equal(app.ev("slugify('Ünïcode  Topic!')"), 'ünïcode_topic');
  assert.equal(app.ev("slugify('!!!')"), 'node');
});

test('shuffleOptions is a deterministic permutation with consistent lookups', () => {
  const app = loadApp();
  const r = JSON.parse(app.ev(`JSON.stringify(shuffleOptions({ A: 'a', B: 'b', C: 'c', D: 'd' }, 'B', 'seed'))`));
  const again = JSON.parse(app.ev(`JSON.stringify(shuffleOptions({ A: 'a', B: 'b', C: 'c', D: 'd' }, 'B', 'seed'))`));
  assert.deepEqual(r, again);
  assert.deepEqual(Object.values(r.options).sort(), ['a', 'b', 'c', 'd']);
  assert.equal(r.options[r.correct], 'b');
  for (const [nl, ol] of Object.entries(r.origOf)) assert.equal(r.newOf[ol], nl);
  assert.equal(JSON.parse(app.ev(`JSON.stringify(shuffleOptions({ A: 'a', B: 'b' }, 'F', 'x'))`)).correct, null);
});

test('mobile breakpoint is one shared, inclusive definition', () => {
  assert.equal(loadApp({ innerWidth: 700 }).ev('isMobileViewport()'), true);
  assert.equal(loadApp({ innerWidth: 701 }).ev('isMobileViewport()'), false);
  assert.equal(loadApp({ innerWidth: 700 }).ev('window.UI_SCALE'), 1);
});

/* ── viewport ── */
test('portrait guard ignores keyboard viewport resizing but follows device rotation', () => {
  const { window: orientationWindow } = new (require('jsdom').JSDOM)();
  const orientation = new orientationWindow.EventTarget();
  orientation.type = 'portrait-primary';
  const app = loadApp({ innerWidth: 400, screenOrientation: orientation });
  const guarded = () => app.document.documentElement.hasAttribute('data-screen-landscape');
  app.window.innerHeight = 250;
  app.window.dispatchEvent(new app.window.Event('resize'));
  assert.equal(guarded(), false);
  orientation.type = 'landscape-primary';
  orientation.dispatchEvent(new orientationWindow.Event('change'));
  assert.equal(guarded(), true);
  orientation.type = 'portrait-secondary';
  app.window.dispatchEvent(new app.window.Event('orientationchange'));
  assert.equal(guarded(), false);
});

test('portrait guard supports legacy device angles and screen dimensions', () => {
  const app = loadApp({ deviceOrientation: 0, screenWidth: 800, screenHeight: 400 });
  assert.equal(app.document.documentElement.hasAttribute('data-screen-landscape'), false);
  app.window.orientation = -90;
  app.window.dispatchEvent(new app.window.Event('orientationchange'));
  assert.equal(app.document.documentElement.hasAttribute('data-screen-landscape'), true);
  assert.equal(loadApp({ screenWidth: 400, screenHeight: 800 }).document.documentElement.hasAttribute('data-screen-landscape'), false);
  assert.equal(loadApp({ screenWidth: 800, screenHeight: 400 }).document.documentElement.hasAttribute('data-screen-landscape'), true);
});

test('a non-animated transform is not overwritten by an animated one still in flight', async () => {
  const app = loadApp();
  app.ev('state.viewport = { x: 10, y: 10, scale: 1 }; applyTransform(true)');
  app.ev('state.viewport = { x: 99, y: 99, scale: 2 }; applyTransform(false)');
  await tick(60);
  assert.equal(app.document.getElementById('world').style.transform.replace(/\s/g, ''), 'translate(99px,99px)scale(2)');
  assert.equal(app.document.getElementById('world').style.transition, '');
});

test('wheel zoom is proportional to the wheel delta and clears will-change after settling', async () => {
  const app = loadApp();
  const canvas = app.document.getElementById('canvas');
  const world = app.document.getElementById('world');
  const wheel = deltaY => canvas.dispatchEvent(new app.window.WheelEvent('wheel', { deltaY, clientX: 0, clientY: 0, cancelable: true, bubbles: true }));
  app.ev('state.viewport = { x: 0, y: 0, scale: 1 }');
  wheel(-100);                        // one classic mouse notch
  assert.ok(Math.abs(app.ev('state.viewport.scale') - 1.07) < 1e-9);
  assert.equal(world.style.willChange, 'transform');
  app.ev('state.viewport.scale = 1');
  wheel(-10);                         // a trackpad-sized delta zooms far less
  const s = app.ev('state.viewport.scale');
  assert.ok(s > 1 && s < 1.01);
  await tick(160);
  assert.equal(world.style.willChange, '');
});

test('right-click does not start a canvas pan', () => {
  const app = loadApp();
  const canvas = app.document.getElementById('canvas');
  canvas.setPointerCapture = () => {};
  const PointerEvt = app.window.PointerEvent || app.window.MouseEvent;
  canvas.dispatchEvent(new PointerEvt('pointerdown', { button: 2, bubbles: true }));
  assert.equal(app.ev('state.drag.active'), false);
  canvas.dispatchEvent(new PointerEvt('pointerdown', { button: 0, bubbles: true }));
  assert.equal(app.ev('state.drag.active'), true);
});

/* ── autoscroll ── */
test('autoscroll speed scales with frame time and carries fractional pixels', () => {
  const app = loadApp();
  app.ev('mca.target = { scrollTop: 0 }');
  // 100px from the anchor is ~15 px per 60Hz frame; two half-frames (a 120Hz display) must add up to the same.
  app.ev("mca.remY = stepAxis('scrollTop', 100, 0, 0.5)");
  app.ev("mca.remY = stepAxis('scrollTop', 100, mca.remY, 0.5)");
  const half = app.ev('mca.target.scrollTop');
  app.ev('mca.target = { scrollTop: 0 }');
  app.ev("stepAxis('scrollTop', 100, 0, 1)");
  assert.equal(half, app.ev('mca.target.scrollTop'));
  // just outside the dead zone the step is under a pixel, but it isn't lost
  app.ev('mca.target = { scrollTop: 0 }; mca.remY = 0');
  for (let i = 0; i < 10; i++) app.ev("mca.remY = stepAxis('scrollTop', 16, mca.remY, 1)");
  assert.ok(app.ev('mca.target.scrollTop') >= 2);
});

/* ── persistence failures ── */
test('a failed progress write is reported and stays pending for the next flush', async () => {
  const app = loadApp();
  loadTree(app, 'mini-tree.json');
  app.ev('autoSaveProgress()');
  assert.equal(app.ev('progressPending'), true);

  const proto = app.window.Storage.prototype, real = proto.setItem;
  proto.setItem = () => { throw new app.window.Error('QuotaExceededError'); };
  await app.ev('flushProgress()');
  assert.equal(app.ev('progressPending'), true);
  assert.match(app.toasts().join(' '), /Couldn't save your progress/);

  proto.setItem = real;
  await app.ev('flushProgress()');
  assert.equal(app.ev('progressPending'), false);
  assert.ok(app.window.localStorage.getItem('tree-progress'));
});

test('a failed library save is rolled back instead of shown as saved', async () => {
  const app = loadApp();
  loadTree(app, 'mini-tree.json');
  const proto = app.window.Storage.prototype, real = proto.setItem;
  proto.setItem = () => { throw new app.window.Error('QuotaExceededError'); };
  const saveP = app.ev('saveCurrentTreeToLibrary()');
  await tick();
  app.submitDialog('My tree');
  await saveP;
  proto.setItem = real;
  assert.equal(app.ev('Object.keys(libraryCache).length'), 0);
  assert.equal(app.ev('state.libraryId'), null);
  assert.match(app.toasts().join(' '), /storage is full/);
});

test('"reset all progress" asks first', async () => {
  const app = loadApp();
  loadTree(app, 'mini-tree.json');
  app.ev(`progressCache = { keep: { Alpha: { done: true } } }`);
  const btn = app.document.getElementById('btn-reset-all-progress');
  const click = () => btn.click();

  click(); await tick();
  assert.equal(app.document.getElementById('app-dialog-backdrop').classList.contains('open'), true);
  app.submitDialog(false); await tick();
  assert.deepEqual(Object.keys(app.ev('progressCache')), ['keep']);

  click(); await tick();
  assert.equal(app.document.getElementById('app-dialog-backdrop').classList.contains('open'), true);
  app.submitDialog(true); await tick();
  assert.deepEqual(Object.keys(app.ev('progressCache')), []);
});

test('sign-out flushes pending progress before revoking auth', async () => {
  const app = loadApp();
  const order = [];
  app.window.cloud = { signOutUser: async () => { order.push('signOut'); } };
  app.ev(`state.accountUser = { uid: 'u1', email: 'a@b.co', username: 'bob' }; progressSource = 'cloud'; progressOwner = 'u1'; progressReady = true;`);
  loadTree(app, 'mini-tree.json');
  app.ev('state.nodes.get(1).done = true; autoSaveProgress()');
  app.window.cloud.patchProgress = async () => { order.push('flush'); };
  await app.ev('submitSignOut()');
  assert.deepEqual(order, ['flush', 'signOut']);
});

test('sign-up rolls the account back if claiming the username throws', async () => {
  const app = loadApp();
  const calls = [];
  app.window.cloud = {
    signUp: async () => ({ user: { uid: 'u1', email: 'a@b.co' } }),
    claimUsername: async () => { throw new app.window.Error('permission denied'); },
    deleteCurrentUser: async () => { calls.push('deleted'); },
  };
  app.ev("setAccountMode('signup')");
  app.document.getElementById('account-email-input').value = 'a@b.co';
  app.document.getElementById('account-password-input').value = 'secret1';
  app.document.getElementById('account-username-input').value = 'bob';
  await app.ev('submitAccountForm()');
  assert.deepEqual(calls, ['deleted']);
  assert.match(app.document.getElementById('account-error').textContent, /permission denied/);
});

/* ── theme ── */
test('dark mode toggles on the root element', () => {
  const app = loadApp();
  app.ev('setDarkMode(true, false)');
  assert.ok(app.document.documentElement.classList.contains('dark'));
  app.ev('setDarkMode(false, false)');
  assert.ok(!app.document.documentElement.classList.contains('dark'));
});

test('notes drawings support pointer input, per-topic restore, undo, clear and progress reset', () => {
  const app = loadApp();
  loadTree(app, 'mini-tree.json');
  const alpha = nodeIdByLabel(app, 'Alpha');
  const beta = nodeIdByLabel(app, 'Beta');
  app.ev(`viewer.nodeId = ${JSON.stringify(alpha)}; loadNotesForCurrentNode()`);
  app.document.getElementById('sv-notes-draw').click();
  assert.equal(app.document.getElementById('sv-notes-ta').readOnly, true);
  const pad = app.document.getElementById('sv-drawing-pad');
  pad.getBoundingClientRect = () => ({ left: 0, top: 0, width: 200, height: 200 });
  let captured = false;
  pad.setPointerCapture = () => { captured = true; };
  pad.hasPointerCapture = () => captured;
  pad.releasePointerCapture = () => { captured = false; };
  const pointer = (type, x, y) => {
    const event = new app.window.MouseEvent(type, { clientX: x, clientY: y, button: 0, bubbles: true });
    Object.defineProperty(event, 'pointerId', { value: 1 });
    pad.dispatchEvent(event);
  };
  pointer('pointerdown', 20, 40);
  pointer('pointermove', 100, 120);
  pointer('pointerup', 100, 120);
  assert.equal(pad.querySelector('polyline').getAttribute('points'), '20,40 100,120');
  assert.equal(app.ev('progressCache[progressTreeKey()].a.drawing[0].points.length'), 2);
  app.ev(`viewer.nodeId = ${JSON.stringify(beta)}; loadNotesForCurrentNode()`);
  assert.equal(pad.querySelectorAll('polyline').length, 0);
  app.ev(`delete state.nodes.get(${JSON.stringify(alpha)})._drawing; autoRestoreProgress(); viewer.nodeId = ${JSON.stringify(alpha)}; loadNotesForCurrentNode()`);
  assert.equal(pad.querySelectorAll('polyline').length, 1);
  // Colors are fixed; the default ink keeps following the active theme.
  app.document.querySelector('[data-drawing-tool="red"]').click();
  pointer('pointerdown', 10, 10);
  pointer('pointerup', 10, 10);
  assert.equal(pad.querySelectorAll('polyline')[1].getAttribute('stroke'), '#ef4444');
  app.document.querySelector('[data-drawing-tool="blue"]').click();
  pointer('pointerdown', 50, 50);
  pointer('pointerup', 50, 50);
  app.ev('setDarkMode(true, false)');
  assert.equal(pad.querySelectorAll('polyline')[0].getAttribute('stroke'), 'currentColor');
  assert.equal(pad.querySelectorAll('polyline')[2].getAttribute('stroke'), '#38bdf8');
  app.document.querySelector('[data-drawing-tool="eraser"]').click();
  pointer('pointerdown', 50, 50);
  pointer('pointermove', 60, 60);
  pointer('pointerup', 60, 60);
  assert.equal(pad.querySelectorAll('mask').length, 1);
  assert.equal(pad.querySelector('mask polyline').getAttribute('points'), '50,50 60,60');
  assert.equal(pad.querySelector('mask polyline').getAttribute('stroke-width'), '40');
  assert.equal(app.ev('progressCache[progressTreeKey()].a.drawing.at(-1).color'), 'eraser');
  app.document.getElementById('sv-drawing-undo').click();
  assert.equal(pad.querySelectorAll('mask').length, 0);
  app.document.getElementById('sv-drawing-undo').click();
  app.document.getElementById('sv-drawing-undo').click();
  app.document.querySelector('[data-drawing-tool="default"]').click();
  // Panel resizing and scrolling change the visible area, not stored coordinates.
  pad.getBoundingClientRect = () => ({ left: -100, top: -200, width: 1600, height: 2400 });
  assert.equal(app.ev('JSON.stringify(drawingPoint({ clientX: 20, clientY: 40 }))'), '[120,240]');
  assert.equal(pad.querySelector('polyline').getAttribute('points'), '20,40 100,120');
  pad.getBoundingClientRect = () => ({ left: 0, top: 0, width: 1600, height: 2400 });
  const style = app.document.createElement('style');
  style.textContent = require('node:fs').readFileSync(require('node:path').join(__dirname, '../css/viewer.css'), 'utf8');
  app.document.head.appendChild(style);
  assert.equal(app.window.getComputedStyle(pad).width, '1600px');
  const swatchStyle = app.window.getComputedStyle(app.document.querySelector('.drawing-swatch'));
  assert.equal(swatchStyle.width, swatchStyle.height);
  assert.equal(swatchStyle.flexBasis, '1rem');
  assert.equal(app.window.getComputedStyle(app.document.getElementById('sv-drawing-scroll')).overflow, 'auto');
  pointer('pointerdown', 80, 80);
  pointer('pointercancel', 80, 80);
  assert.equal(pad.querySelectorAll('polyline').length, 2);
  app.document.getElementById('sv-drawing-undo').click();
  assert.equal(pad.querySelectorAll('polyline').length, 1);
  app.document.getElementById('sv-drawing-clear').click();
  assert.equal(pad.querySelectorAll('polyline').length, 0);
  assert.equal(app.ev('progressCache[progressTreeKey()].a.drawing'), undefined);
  pointer('pointerdown', 30, 30);
  pointer('pointerup', 30, 30);
  app.ev(`state.nodes.get(${JSON.stringify(alpha)})._drawing = [[[15, 25], [35, 45]]]; loadNotesForCurrentNode()`);
  assert.equal(pad.querySelector('polyline').getAttribute('points'), '15,25 35,45');
  app.ev(`clearNodeProgressFields(state.nodes.get(${JSON.stringify(alpha)})); autoSaveProgress(); loadNotesForCurrentNode()`);
  assert.equal(pad.querySelectorAll('polyline').length, 0);
  assert.equal(app.ev('progressCache[progressTreeKey()].a.drawing'), undefined);
  app.dom.window.close();
});

test('Ctrl+Z undoes the last stroke only while the brush is on', () => {
  const app = loadApp();
  loadTree(app, 'mini-tree.json');
  const alpha = JSON.stringify(nodeIdByLabel(app, 'Alpha'));
  const $ = id => app.document.getElementById(id);
  app.ev(`state.nodes.get(${alpha})._drawing = [1, 2, 3, 4].map(n => [[n, n], [n + 9, n]]); viewer.nodeId = ${alpha}`);
  $('session-viewer').classList.add('sv-open');
  app.ev('toggleNotesPanel()');
  const count = () => $('sv-drawing-pad').querySelectorAll('polyline').length;
  const press = (target, init = { ctrlKey: true }) => {
    const event = new app.window.KeyboardEvent('keydown', { key: 'z', bubbles: true, cancelable: true, ...init });
    target.dispatchEvent(event);
    return event.defaultPrevented;
  };
  assert.equal(press(app.document.body), false, 'text mode keeps the normal undo');
  $('sv-notes-draw').click();
  assert.equal(press($('sv-notes-ta')), false);
  assert.equal(press($('app-dialog-confirm')), false);
  assert.equal(press(app.document.body, { ctrlKey: true, shiftKey: true }), false);
  assert.equal(press(app.document.body, {}), false);
  assert.equal(count(), 4);
  assert.equal(press(app.document.body), true);
  assert.equal(count(), 3);
  assert.equal(app.ev('progressCache[progressTreeKey()].a.drawing.length'), 3);
  press($('btn-toggle-notes'));
  press($('sv-drawing-scroll'), { metaKey: true });
  assert.equal(count(), 1);
  $('session-viewer').classList.remove('sv-open');
  assert.equal(press(app.document.body), false);
  assert.equal(count(), 1);
  app.dom.window.close();
});

test('notes are one sheet: the brush and the T swap input and both layers stay', () => {
  const app = loadApp();
  loadTree(app, 'mini-tree.json');
  const alpha = JSON.stringify(nodeIdByLabel(app, 'Alpha'));
  const $ = id => app.document.getElementById(id);
  app.ev(`Object.assign(state.nodes.get(${alpha}), { _notes: 'two lines', _drawing: [[[5, 5], [700, 90]]] }); viewer.nodeId = ${alpha}; toggleNotesPanel()`);
  Object.defineProperty($('sv-drawing-scroll'), 'clientWidth', { value: 300 });
  const both = () => {
    assert.match($('sv-notes-ta').value, /^two lines/);
    assert.equal($('sv-drawing-pad').querySelectorAll('polyline').length, 1);
    assert.ok($('sv-notes-paper').contains($('sv-notes-ta')) && $('sv-notes-paper').contains($('sv-drawing-pad')));
  };
  assert.equal($('sv-drawing-tools').hidden, true);
  assert.equal($('sv-notes-ta').readOnly, false);
  assert.equal($('sv-notes-ta').selectionStart, 'two lines'.length);
  both();
  $('sv-notes-draw').click();
  assert.equal($('sv-drawing-tools').hidden, false);
  assert.equal($('sv-notes-ta').readOnly, true);
  assert.equal($('sv-notes-draw').getAttribute('aria-pressed'), 'true');
  assert.equal($('sv-notes-paper').style.width, '1600px');
  both();
  $('sv-notes-write').click();
  assert.equal($('sv-drawing-tools').hidden, true);
  assert.equal($('sv-notes-ta').readOnly, false);
  assert.equal(app.document.activeElement, $('sv-notes-ta'));
  assert.equal($('sv-notes-paper').style.width, '704px', 'ink past the panel edge can still be scrolled to');
  both();
  app.dom.window.close();
});

test('desktop notes drag independently and retain their offset when the viewer moves', () => {
  const app = loadApp();
  const win = app.document.getElementById('sv-window');
  const panel = app.document.getElementById('sv-notes-panel');
  win.style.left = '100px';
  win.style.top = '100px';
  win.getBoundingClientRect = () => ({ left: parseFloat(win.style.left), top: parseFloat(win.style.top), right: parseFloat(win.style.left) + 300, height: 400 });
  panel.getBoundingClientRect = () => ({ left: parseFloat(panel.style.left), top: parseFloat(panel.style.top) });
  panel.classList.add('open');
  app.ev('syncNotesPanelPosition()');
  function pointer(el, type, x, y, pointerType = 'mouse') {
    el.setPointerCapture = () => {};
    el.hasPointerCapture = () => false;
    const e = new app.window.MouseEvent(type, { clientX: x, clientY: y, button: 0, bubbles: true });
    Object.defineProperties(e, { pointerId: { value: 1 }, pointerType: { value: pointerType } });
    el.dispatchEvent(e);
  }
  const header = app.document.getElementById('sv-notes-label');
  pointer(header, 'pointerdown', 410, 100);
  pointer(header, 'pointermove', 460, 130);
  pointer(header, 'pointerup', 460, 130);
  assert.equal(panel.style.left, '460px');
  assert.equal(panel.style.top, '130px');
  assert.equal(win.style.left, '100px');
  assert.equal(win.style.top, '100px');
  const viewerHeader = app.document.getElementById('sv-header');
  pointer(viewerHeader, 'pointerdown', 100, 100);
  pointer(viewerHeader, 'pointermove', 120, 140);
  pointer(viewerHeader, 'pointerup', 120, 140);
  assert.equal(panel.style.left, '480px');
  assert.equal(panel.style.top, '170px');
  app.ev('toggleNotesPanel(); toggleNotesPanel()');
  assert.equal(panel.style.left, '480px');
  assert.equal(panel.style.top, '170px');
  // Clicking the mode icons, touch input, and the mobile layout must not move notes.
  for (const [target, pointerType, width] of [
    [app.document.getElementById('sv-notes-draw'), 'mouse', 1280],
    [header, 'touch', 1280], [header, 'mouse', 700],
  ]) {
    app.window.innerWidth = width;
    pointer(target, 'pointerdown', 480, 170, pointerType);
    pointer(header, 'pointermove', 580, 270, pointerType);
    pointer(header, 'pointerup', 580, 270, pointerType);
    assert.equal(panel.style.left, '480px');
    assert.equal(panel.style.top, '170px');
  }
  for (const tool of ['default', 'red', 'blue']) {
    const button = app.document.querySelector(`[data-drawing-tool="${tool}"]`);
    assert.equal(button.textContent, '');
    assert.ok(button.querySelector('.drawing-swatch'));
    assert.ok(button.getAttribute('aria-label'));
  }
  assert.ok(app.document.querySelector('[data-drawing-tool="eraser"] svg'));
  app.dom.window.close();
});

test('tree autosave runs on page exit, saves new trees and skips unchanged trees and focus loss', async () => {
  const app = loadApp();
  loadTree(app, 'mini-tree.json');
  let writes = 0;
  const storage = app.window.localStorage;
  const original = app.window.Storage.prototype.setItem;
  app.window.Storage.prototype.setItem = function(key, value) {
    if (key === 'tree-library') writes++;
    return original.call(this, key, value);
  };
  app.window.dispatchEvent(new app.window.Event('blur'));
  Object.defineProperty(app.document, 'visibilityState', { value: 'hidden', configurable: true });
  app.document.dispatchEvent(new app.window.Event('visibilitychange'));
  assert.equal(writes, 0);
  app.window.dispatchEvent(new app.window.Event('pagehide'));
  assert.equal(writes, 1);
  const id = app.ev('state.libraryId');
  const saved = JSON.parse(storage.getItem('tree-library'));
  assert.equal(saved[id].name, 'Mini');
  app.window.dispatchEvent(new app.window.Event('pagehide'));
  assert.equal(writes, 1);
  app.ev('state.nodes.values().next().value.done = true; state.nodes.values().next().value._notes = "progress only"');
  app.window.dispatchEvent(new app.window.Event('pagehide'));
  assert.equal(writes, 1);
  app.ev('state.nodes.values().next().value._sessionTxt = "new lesson"');
  app.window.dispatchEvent(new app.window.Event('pagehide'));
  assert.equal(writes, 2);
  assert.equal(app.ev('Object.keys(libraryCache).length'), 1);
  assert.equal(JSON.parse(storage.getItem('tree-library'))[id].data.nodes[0].content, 'new lesson');
  const copyP = app.ev('saveCurrentTreeAsNewCopy()');
  await tick();
  app.submitDialog('Branch');
  await copyP;
  const copyId = app.ev('state.libraryId');
  app.ev('state.topic = "Changed branch"');
  app.window.dispatchEvent(new app.window.Event('pagehide'));
  const branched = JSON.parse(storage.getItem('tree-library'));
  assert.equal(branched[id].data.topic, 'Mini');
  assert.equal(branched[copyId].data.topic, 'Changed branch');
  assert.equal(branched[copyId].name, 'Branch');
  app.dom.window.close();
});

test('cloud tree exit saves retain interrupted writes and retry only the changed entry', async () => {
  const app = loadApp();
  loadTree(app, 'mini-tree.json');
  const sent = [];
  app.window.cloud = {
    getLibrary: async () => ({}),
    setLibraryEntry: async (uid, id, entry) => { sent.push({ uid, id, entry }); throw new Error('offline'); },
  };
  app.ev('state.accountUser = { uid: "tree-test-user" }; librarySource = "cloud"');
  app.window.dispatchEvent(new app.window.Event('pagehide'));
  await app.ev('libraryCloudWrites.catch(() => {})');
  await tick();
  const id = app.ev('state.libraryId');
  assert.equal(sent.length, 1);
  assert.ok(JSON.parse(app.window.localStorage.getItem('tree-library-exit-tree-test-user'))[id]);
  app.window.dispatchEvent(new app.window.Event('pagehide'));
  await tick();
  assert.equal(sent.length, 1);
  app.window.cloud.setLibraryEntry = async (uid, id, entry) => { sent.push({ uid, id, entry }); };
  await app.ev('refreshLibraryFromSource()');
  assert.equal(sent.length, 2);
  assert.equal(app.window.localStorage.getItem('tree-library-exit-tree-test-user'), null);
  assert.equal(app.ev(`libraryCache[${JSON.stringify(id)}].name`), 'Mini');
  assert.equal(sent[1].uid, 'tree-test-user');
  assert.equal(sent[1].id, id);
  app.dom.window.close();
});

test('design a new tree modal hides prompts by default and supports clipboard and manual JSON import with error feedback', async () => {
  const app = loadApp();
  try {
    app.ev('openTreeModal()');
    const doc = app.document;
    assert.equal(doc.getElementById('tree-prompt-details').open, false);
    assert.equal(doc.getElementById('tree-json-manual').open, false);
    assert.equal(doc.getElementById('btn-copy-tree-prompt').disabled, true);

    const topicInput = doc.getElementById('tree-topic-input');
    topicInput.value = 'Graph Theory';
    topicInput.dispatchEvent(new app.window.Event('input'));
    assert.equal(doc.getElementById('btn-copy-tree-prompt').disabled, false);

    // Invalid pasted JSON shows inline error feedback and leaves modal open
    const pasteBox = doc.getElementById('tree-json-paste');
    pasteBox.value = '{not valid json';
    pasteBox.dispatchEvent(new app.window.Event('input'));
    assert.equal(doc.getElementById('btn-load-pasted-tree').disabled, false);
    doc.getElementById('btn-load-pasted-tree').click();
    assert.equal(doc.getElementById('tree-import-feedback').classList.contains('hidden'), false);
    assert.equal(doc.getElementById('tree-modal-backdrop').classList.contains('open'), true);

    // Clipboard import unwraps fenced JSON, loads the tree, and closes the modal
    const fenced = 'Here is your tree:\n```json\n{"topic":"Graph Theory","nodes":[{"id":"v","label":"Vertices"},{"id":"e","label":"Edges","requires":["v"]}]}\n```';
    Object.defineProperty(app.window.navigator, 'clipboard', {
      configurable: true,
      value: { readText: async () => fenced }
    });
    doc.getElementById('btn-paste-tree-json').click();
    await tick();
    assert.equal(doc.getElementById('tree-modal-backdrop').classList.contains('open'), false);
    assert.equal(app.ev('state.topic'), 'Graph Theory');
    assert.equal(app.ev('state.nodes.size'), 2);
  } finally {
    app.dom.window.close();
  }
});

test('opening a lesson before KaTeX is in loads it only if the lesson has math', () => {
  const app = loadApp();
  try {
    const katexTags = () => [...app.document.head.querySelectorAll('link[href*="katex"], script[src*="katex"]')];
    assert.equal(katexTags().length, 0);

    const plain = app.document.createElement('div');
    plain.textContent = 'Plain prose with no math delimiters.';
    app.document.body.appendChild(plain);
    app.window.__el = plain;
    app.ev('renderMath(__el)');
    assert.equal(katexTags().length, 0);

    const withMath = app.document.createElement('div');
    withMath.textContent = 'Inline math \\( x^2 + 1 \\).';
    app.document.body.appendChild(withMath);
    app.window.__el = withMath;
    app.ev('renderMath(__el)');
    // katex.min.css, katex.min.js and the auto-render download start together.
    assert.deepEqual(katexTags().map(t => (t.src || t.href).split('/').pop()).sort(),
      ['auto-render.min.js', 'katex.min.css', 'katex.min.js']);
  } finally {
    app.dom.window.close();
  }
});

test('empty canvas shows landing card until a tree loads and top-level Explore button opens Explorer directly', () => {
  const app = loadApp();
  try {
    const empty = app.document.getElementById('canvas-empty-state');
    assert.equal(empty.classList.contains('hidden'), false);
    app.document.getElementById('btn-explore').click();
    assert.equal(app.document.getElementById('explorer-backdrop').classList.contains('open'), true);
    app.document.getElementById('explorer-close').click();
    loadTree(app, 'mini-tree.json');
    assert.equal(empty.classList.contains('hidden'), true);
    app.ev('clearMap()');
    assert.equal(empty.classList.contains('hidden'), false);
  } finally {
    app.dom.window.close();
  }
});

test('horizontal scroll hints mark only overflowing display equations and track scroll position', () => {
  const app = loadApp();
  try {
    const body = app.document.getElementById('sv-body');
    const fits = app.document.createElement('span');
    fits.className = 'katex-display';
    Object.defineProperties(fits, { clientWidth: { value: 400 }, scrollWidth: { value: 400 } });

    const wide = app.document.createElement('span');
    wide.className = 'katex-display';
    let scrollLeft = 0;
    Object.defineProperties(wide, {
      clientWidth: { value: 400 },
      scrollWidth: { value: 650 },
      scrollLeft: { get: () => scrollLeft, set: v => { scrollLeft = v; } },
    });
    body.append(fits, wide);

    app.ev("syncHorizontalScrollHints(document.getElementById('sv-body'))");
    assert.equal(fits.classList.contains('sv-scroll-x'), false);
    assert.equal(fits.classList.contains('sv-scroll-x-right'), false);

    assert.equal(wide.classList.contains('sv-scroll-x'), true);
    assert.equal(wide.classList.contains('sv-scroll-x-left'), false);
    assert.equal(wide.classList.contains('sv-scroll-x-right'), true);

    scrollLeft = 100;
    wide.dispatchEvent(new app.window.Event('scroll'));
    assert.equal(wide.classList.contains('sv-scroll-x-left'), true);
    assert.equal(wide.classList.contains('sv-scroll-x-right'), true);

    scrollLeft = 250;
    wide.dispatchEvent(new app.window.Event('scroll'));
    assert.equal(wide.classList.contains('sv-scroll-x-left'), true);
    assert.equal(wide.classList.contains('sv-scroll-x-right'), false);
  } finally {
    app.dom.window.close();
  }
});

test('leaving and re-entering restores the open tree, open lesson viewer, and notes panel', async () => {
  const first = loadApp();
  let snapshot;
  try {
    loadTree(first, 'mini-tree.json');
    first.ev('openViewer(state.nodes.get(2)._sessionTxt, 2); toggleNotesPanel();');
    first.window.dispatchEvent(new first.window.Event('pagehide'));
    await tick(10);
    snapshot = Object.fromEntries(Object.keys(first.window.localStorage).map(k => [k, first.window.localStorage.getItem(k)]));
    assert.ok(snapshot['tree-last-session']);
  } finally {
    first.dom.window.close();
  }

  const second = loadApp({ initialStorage: snapshot });
  try {
    await tick(20);
    assert.equal(second.ev('state.nodes.size'), 4);
    assert.equal(second.document.getElementById('session-viewer').classList.contains('sv-open'), true);
    assert.equal(second.document.getElementById('sv-window').style.left, '');
    assert.equal(second.document.getElementById('sv-window').style.top, '');
    assert.equal(second.ev('state.nodes.get(viewer.nodeId).slug'), 'b');
    assert.equal(second.document.getElementById('sv-notes-panel').classList.contains('open'), true);
  } finally {
    second.dom.window.close();
  }

  // Deep link to #explore=... must not be stomped by session restore.
  const deepLinked = loadApp({ initialStorage: snapshot, url: 'http://localhost/#explore=math_algebra_and_functions' });
  try {
    await tick(20);
    assert.equal(deepLinked.ev('state.nodes.size'), 0);
    assert.equal(deepLinked.document.getElementById('session-viewer').classList.contains('sv-open'), false);
  } finally {
    deepLinked.dom.window.close();
  }
});

test('leaving and re-entering restores an open node learn modal', async () => {
  const first = loadApp();
  let snapshot;
  try {
    loadTree(first, 'mini-tree.json');
    first.ev('openLearnModal(1)');
    first.window.dispatchEvent(new first.window.Event('pagehide'));
    await tick(10);
    snapshot = Object.fromEntries(Object.keys(first.window.localStorage).map(k => [k, first.window.localStorage.getItem(k)]));
  } finally {
    first.dom.window.close();
  }

  const second = loadApp({ initialStorage: snapshot });
  try {
    assert.equal(second.ev('state.nodes.size'), 4);
    assert.equal(second.document.getElementById('modal-backdrop').classList.contains('open'), true);
    assert.equal(second.ev('state.nodes.get(_modalNodeId).slug'), 'a');
  } finally {
    second.dom.window.close();
  }
});

test('signed-in session restores instantly from cache before Firebase resolves, keeps viewer open on cloud sync, and clears on expired auth', async () => {
  const first = loadApp();
  let snapshot;
  try {
    first.ev("state.accountUser = { uid: 'u_fast', email: 'fast@test.co', username: 'fast' }; librarySource = 'cloud'; libraryReady = true; progressSource = 'cloud'; progressReady = true; localStorage.setItem('tree-cloud-session', '1');");
    loadTree(first, 'mini-tree.json');
    first.ev("state.libraryId = 'cloud_tree_1'; state.nodes.get(1).done = true; openViewer(state.nodes.get(2)._sessionTxt, 2); toggleNotesPanel(); saveLastSession();");
    snapshot = Object.fromEntries(Object.keys(first.window.localStorage).map(k => [k, first.window.localStorage.getItem(k)]));
    assert.ok(snapshot['tree-last-session-cache']);
  } finally {
    first.dom.window.close();
  }

  // Re-enter BEFORE Firebase loads: tree, green completion, open lesson, and Notes are already on screen synchronously!
  const second = loadApp({ initialStorage: snapshot });
  try {
    assert.equal(second.ev('state.nodes.size'), 4);
    assert.equal(second.ev('state.nodes.get(1).done'), true);
    assert.equal(second.document.getElementById('session-viewer').classList.contains('sv-open'), true);
    assert.equal(second.document.getElementById('sv-window').style.left, '');
    assert.equal(second.document.getElementById('sv-window').style.top, '');
    assert.equal(second.ev('state.nodes.get(viewer.nodeId).slug'), 'b');
    assert.equal(second.document.getElementById('sv-notes-panel').classList.contains('open'), true);

    // When Firebase resolves for the same user and streams cloud progress, the open viewer stays open seamlessly.
    const treeKey = second.ev('progressTreeKey()');
    second.window.cloud = {
      getUsername: async () => 'fast',
      getLibraryIndex: async () => ({ cloud_tree_1: { name: 'Mini', savedAt: 1, nodeCount: 4 } }),
      getLibraryKeys: async () => ['cloud_tree_1'],
      getLibraryEntry: async () => null,
      getProgressKeys: async () => [second.ev(`toFirebaseKey(${JSON.stringify(treeKey)})`)],
      getProgressForTree: async () => ({ a: { done: true } }),
      getTracks: async () => ({}),
    };
    await second.ev("handleCloudAuthChange({ uid: 'u_fast', email: 'fast@test.co' })");
    await tick(20);
    assert.equal(second.document.getElementById('session-viewer').classList.contains('sv-open'), true);
    assert.equal(second.ev('state.nodes.get(1).done'), true);
  } finally {
    second.dom.window.close();
  }

  // If Firebase resolves to signed-out (expired session), the cached signed-in tree is cleared cleanly.
  const expired = loadApp({ initialStorage: snapshot });
  try {
    assert.equal(expired.ev('state.nodes.size'), 4);
    await expired.ev('handleCloudAuthChange(null)');
    await tick(20);
    assert.equal(expired.ev('state.nodes.size'), 0);
    assert.equal(expired.document.getElementById('session-viewer').classList.contains('sv-open'), false);
    assert.equal(expired.window.localStorage.getItem('tree-last-session-cache'), null);
  } finally {
    expired.dom.window.close();
  }
});

test('clicking a locked node nudges Mode, offers inline Mark known action, and Mark known cascades prerequisites', () => {
  const app = loadApp();
  try {
    loadTree(app, 'mini-tree.json');
    const gammaId = nodeIdByLabel(app, 'Gamma');
    assert.equal(app.ev(`nodeStatus(${gammaId})`), 'locked');
    // In Browse mode, clicking a locked node lights up #btn-mode and shows a toast with a Mark known action button.
    app.ev(`state.nodes.get(${gammaId}).el.click()`);
    assert.equal(app.document.getElementById('btn-mode').classList.contains('tbtn-nudge'), true);
    assert.match(app.toasts().join(' '), /Mark known/);
    assert.equal(app.ev(`state.nodes.get(${gammaId}).done`), false);
    // Clicking the inline toast action switches straight to Mark known and shows the bottom mode pill.
    app.document.querySelector('#toast-host .toast-action').click();
    assert.equal(app.ev('state.mode'), 'markKnown');
    assert.equal(app.document.getElementById('mode-status-bar').classList.contains('hidden'), false);
    // In Mark known mode, clicking a locked node auto-marks its prerequisites + itself as done.
    app.ev(`state.nodes.get(${gammaId}).el.click()`);
    assert.equal(app.ev(`state.nodes.get(${nodeIdByLabel(app, 'Alpha')}).done`), true);
    assert.equal(app.ev(`state.nodes.get(${nodeIdByLabel(app, 'Beta')}).done`), true);
    assert.equal(app.ev(`state.nodes.get(${gammaId}).done`), true);
    // Clicking Done on the mode pill returns to Browse mode.
    app.document.getElementById('mode-status-action').click();
    assert.equal(app.ev('state.mode'), 'browse');
    assert.equal(app.document.getElementById('mode-status-bar').classList.contains('hidden'), true);
  } finally {
    app.dom.window.close();
  }
});

test('desktop Edit mode opens the Topic Inspector on click, syncs edits, and highlights prerequisites while linking', () => {
  const app = loadApp();
  try {
    loadTree(app, 'mini-tree.json');
    const alphaId = nodeIdByLabel(app, 'Alpha');
    const betaId = nodeIdByLabel(app, 'Beta');
    app.ev("setMode('edit')");
    assert.equal(app.document.getElementById('mode-status-bar').classList.contains('hidden'), false);
    // Node cards stay clean — no cramped in-node action tray or textarea.
    assert.equal(app.document.querySelector('.node-actions'), null);
    assert.equal(app.document.querySelector('.node-explanation-ta'), null);
    // Clicking Beta selects Beta and opens the non-blocking right-side Topic Inspector.
    app.ev(`state.nodes.get(${betaId}).el.click()`);
    assert.equal(app.ev(`state.nodes.get(${betaId}).el.classList.contains('editing-selected')`), true);
    assert.equal(app.document.getElementById('node-editor-backdrop').classList.contains('open'), true);
    assert.equal(app.document.getElementById('node-editor-name').value, 'Beta');
    assert.equal(app.document.getElementById('node-editor-delete-lesson').disabled, false);
    // Switching directly to Alpha updates the inspector (and Alpha has no lesson so Clear lesson is disabled).
    app.ev(`state.nodes.get(${alphaId}).el.click()`);
    assert.equal(app.document.getElementById('node-editor-name').value, 'Alpha');
    assert.equal(app.document.getElementById('node-editor-delete-lesson').disabled, true);
    // Back to Beta: clicking Link on canvas highlights its existing prerequisite Alpha and updates the status pill.
    app.ev(`state.nodes.get(${betaId}).el.click()`);
    app.document.getElementById('node-editor-link-btn').click();
    assert.equal(app.ev(`state.nodes.get(${betaId}).el.classList.contains('link-source')`), true);
    assert.equal(app.ev(`state.nodes.get(${alphaId}).el.classList.contains('link-existing')`), true);
    assert.match(app.document.getElementById('mode-status-text').textContent, /Beta/);
    // First Escape cancels linking; second Escape closes the Topic Inspector while staying in Edit mode.
    app.press('Escape');
    assert.equal(app.ev('state.linkSource'), null);
    assert.equal(app.document.getElementById('node-editor-backdrop').classList.contains('open'), true);
    app.press('Escape');
    assert.equal(app.document.getElementById('node-editor-backdrop').classList.contains('open'), false);
    assert.equal(app.ev(`state.nodes.get(${betaId}).el.classList.contains('editing-selected')`), false);
    assert.equal(app.ev('state.mode'), 'edit');
  } finally {
    app.dom.window.close();
  }
});
