const test = require('node:test');
const assert = require('node:assert/strict');
const { loadApp } = require('./harness');

const el = (app, id) => app.document.getElementById(id);
const tick = () => new Promise(resolve => setTimeout(resolve, 0));

function forbidNativeDialogs(app) {
  app.window.alert = () => { throw new Error('Native window.alert should never be called'); };
  app.window.confirm = () => { throw new Error('Native window.confirm should never be called'); };
  app.window.prompt = () => { throw new Error('Native window.prompt should never be called'); };
}

test('site-styled prompt and confirm dialogs replace all native browser dialogs and stack cleanly with Escape', async () => {
  const app = loadApp();
  forbidNativeDialogs(app);
  try {
    app.ev('loadFromJSON({ topic: "Linear Algebra", nodes: [{ id: "vec", label: "Vectors" }] })');
    await app.ev('openLibraryModal()');

    // Save via site-styled prompt (Enter key submits)
    const saveP = app.ev('saveCurrentTreeToLibrary()');
    await tick();
    assert.equal(el(app, 'app-dialog-backdrop').classList.contains('open'), true);
    assert.equal(el(app, 'app-dialog-input').value, 'Linear Algebra');
    el(app, 'app-dialog-input').value = 'My Linear Algebra';
    app.press('Enter', el(app, 'app-dialog-input'));
    await saveP;
    assert.equal(el(app, 'app-dialog-backdrop').classList.contains('open'), false);
    assert.equal(app.ev('Object.keys(libraryCache).length'), 1);

    // Clicking Delete without Shift opens site-styled confirm with explicit Shift-bypass hint
    const delBtn = app.document.querySelector('.library-card .lc-del');
    assert.match(delBtn.title, /hold Shift/i);
    delBtn.click();
    await tick();
    assert.equal(el(app, 'app-dialog-backdrop').classList.contains('open'), true);
    assert.equal(el(app, 'app-dialog-hint').classList.contains('hidden'), false);
    assert.match(el(app, 'app-dialog-hint').textContent, /Shift/);

    // Pressing Escape closes ONLY the confirmation dialog, keeping My Trees open underneath
    app.press('Escape');
    await tick();
    assert.equal(el(app, 'app-dialog-backdrop').classList.contains('open'), false);
    assert.equal(el(app, 'library-modal-backdrop').classList.contains('open'), true);
    assert.equal(app.ev('Object.keys(libraryCache).length'), 1);
  } finally { app.dom.window.close(); }
});

test('holding Shift bypasses confirmation automatically on Delete tree and Delete study track', async () => {
  const app = loadApp();
  forbidNativeDialogs(app);
  try {
    // Seed 2 trees in My Trees
    app.ev(`
      libraryCache = {
        a: { name: 'Tree A', savedAt: 200, data: { topic: 'Tree A', nodes: [{ id: 'n1', label: 'N1' }] } },
        b: { name: 'Tree B', savedAt: 100, data: { topic: 'Tree B', nodes: [{ id: 'n1', label: 'N1' }] } },
      };
      libraryReady = true;
    `);
    await app.ev('openLibraryModal()');

    // 1. Shift+click bypasses confirmation immediately (via event.shiftKey)
    const delButtons = app.document.querySelectorAll('.library-card .lc-del');
    delButtons[0].dispatchEvent(new app.window.MouseEvent('click', { shiftKey: true, bubbles: true }));
    await tick();
    assert.equal(el(app, 'app-dialog-backdrop').classList.contains('open'), false);
    assert.equal(app.ev('Object.keys(libraryCache).length'), 1);
    assert.match(app.toasts().join(' '), /Deleted "Tree A"/);

    // 2. Holding Shift key globally adds body.shift-held and bypasses confirmation on plain click too
    app.window.dispatchEvent(new app.window.KeyboardEvent('keydown', { key: 'Shift', shiftKey: true }));
    assert.equal(app.document.body.classList.contains('shift-held'), true);
    app.document.querySelector('.library-card .lc-del').click();
    await tick();
    assert.equal(el(app, 'app-dialog-backdrop').classList.contains('open'), false);
    assert.equal(app.ev('Object.keys(libraryCache).length'), 0);
    app.window.dispatchEvent(new app.window.KeyboardEvent('keyup', { key: 'Shift', shiftKey: false }));
    assert.equal(app.document.body.classList.contains('shift-held'), false);

    // 3. Shift+click on Delete study track in Explore Trees also bypasses confirmation
    const track = await app.ev(`importTrackJSONObject({
      kind: 'track',
      name: 'Temp Track',
      trees: ['math_complex_numbers']
    })`);
    assert.equal(track.valid, true);
    const trackDel = el(app, 'explorer-track-delete');
    assert.ok(trackDel);
    assert.match(trackDel.title, /hold Shift/i);
    trackDel.dispatchEvent(new app.window.MouseEvent('click', { shiftKey: true, bubbles: true }));
    await tick();
    assert.equal(el(app, 'app-dialog-backdrop').classList.contains('open'), false);
    assert.equal(app.ev('getCustomTrackMinis().length'), 0);
    assert.match(app.toasts().join(' '), /Deleted study track "Temp Track"/);
  } finally { app.dom.window.close(); }
});

test('Reset ALL progress still confirms with site-styled dialog (no Shift-bypass conflict, no native confirm)', async () => {
  const app = loadApp();
  forbidNativeDialogs(app);
  try {
    app.ev('loadFromJSON({ topic: "Mini", nodes: [{ id: "a", label: "A" }] })');
    app.ev('progressCache = { keep: { a: { done: true } } }');
    const btn = el(app, 'menu-reset-progress');
    btn.dispatchEvent(new app.window.MouseEvent('click', { shiftKey: true, bubbles: true }));
    await tick();
    assert.equal(el(app, 'app-dialog-backdrop').classList.contains('open'), true);
    // Reset ALL hides the Shift-bypass tip since Shift is what selects Reset ALL
    assert.equal(el(app, 'app-dialog-hint').classList.contains('hidden'), true);
    app.submitDialog(false);
    await tick();
    assert.deepEqual(Object.keys(app.ev('progressCache')), ['keep']);
  } finally { app.dom.window.close(); }
});

test('custom site-styled selects enhance all native selects, sync two-way with value/i18n, and close on Escape without closing the modal', () => {
  const app = loadApp();
  try {
    // All 3 selects in the app are progressively enhanced
    const triggers = app.document.querySelectorAll('.app-select-trigger');
    assert.equal(triggers.length, 3);

    app.ev('openMathAtlas()');
    const stageSelect = el(app, 'explorer-stage');
    const stageTrigger = app.document.querySelector('.app-select-trigger[data-select-for="explorer-stage"]');
    assert.ok(stageTrigger);
    assert.equal(stageTrigger.querySelector('.app-select-label').textContent, 'All levels');

    // Open menu, pick Graduate -> updates native select, filters Explorer, updates trigger label
    stageTrigger.click();
    const menu = el(app, 'app-select-menu');
    assert.ok(menu && menu.classList.contains('open'));
    assert.equal(menu.querySelectorAll('.app-select-option').length, 6);
    menu.querySelector('.app-select-option[data-value="graduate"]').click();
    assert.equal(stageSelect.value, 'graduate');
    assert.equal(app.ev('mathAtlas.stage'), 'graduate');
    assert.equal(stageTrigger.querySelector('.app-select-label').textContent, '9–10 · Research');
    assert.equal(menu.classList.contains('open'), false);

    // Escape closes ONLY an open select menu, keeping Explorer open underneath
    stageTrigger.click();
    assert.equal(menu.classList.contains('open'), true);
    app.press('Escape');
    assert.equal(menu.classList.contains('open'), false);
    assert.equal(el(app, 'explorer-backdrop').classList.contains('open'), true);

    // Programmatic value reset + change/sync updates the custom button
    stageSelect.value = '';
    stageSelect.dispatchEvent(new app.window.Event('change', { bubbles: true }));
    assert.equal(stageTrigger.querySelector('.app-select-label').textContent, 'All levels');

    // Language switch updates the custom trigger label
    app.ev("setUILanguage('es', false)");
    assert.equal(stageTrigger.querySelector('.app-select-label').textContent, 'Todos los niveles');

    // Generation effort range slider updates --slider-fill for custom track styling
    app.ev('loadFromJSON({ topic: "Test", nodes: [{ id: "a", label: "A" }] })');
    const effort = el(app, 'generation-effort');
    effort.value = '2';
    effort.dispatchEvent(new app.window.Event('input', { bubbles: true }));
    assert.equal(effort.style.getPropertyValue('--slider-fill'), '67%');
  } finally { app.dom.window.close(); }
});
