const test = require('node:test');
const assert = require('node:assert/strict');
const {loadApp} = require('./harness');
const el = (app, id) => app.document.getElementById(id);
const tick = () => new Promise(resolve => setTimeout(resolve, 0));
function mobileApp() {
  const app = loadApp({innerWidth:390});
  app.ev(`loadFromJSON({nodes:[{id:'a',label:'Foundation'}, {id:'b',label:'Next',requires:['a']}, {id:'c',label:'Advanced',requires:['b']}]}); setMode('edit');`);
  return app;
}
async function dispose(app) { await tick(); app.window.close(); }

test('mobile topic edits update the real tree without editing inside the zoomed canvas', async () => {
  const app = mobileApp();
  try {
    app.ev('state.nodes.get(2).el.click()');
    assert.equal(el(app,'node-editor-backdrop').classList.contains('open'),true);
    assert.equal(app.ev('state.nodes.get(2).el.querySelector(".node-text").contentEditable'),'false');
    el(app,'node-editor-name').value='Renamed topic';
    el(app,'node-editor-name').dispatchEvent(new app.window.Event('input'));
    el(app,'node-editor-scope').value='Private scope';
    el(app,'node-editor-scope').dispatchEvent(new app.window.Event('input'));
    el(app,'node-editor-optional').click();
    assert.equal(app.ev('state.nodes.get(2).label'),'Renamed topic');
    assert.equal(app.ev('state.nodes.get(2).explanation'),'Private scope');
    assert.equal(app.ev('state.nodes.get(2).optional'),true);
    assert.equal(app.ev('state.nodes.get(2).el.querySelector(".node-text").textContent'),'Renamed topic');
    app.ev("setUILanguage('es')");
    assert.equal(el(app,'node-editor-name').value,'Renamed topic');
    assert.equal(el(app,'node-editor-title').textContent,'Editar tema');
    el(app,'node-editor-done').click();
    assert.equal(el(app,'node-editor-backdrop').classList.contains('open'),false);
    app.ev("setMode('browse')");
    assert.equal(app.ev('state.nodes.get(2).label'),'Renamed topic');
  } finally {await dispose(app);}
});

test('mobile prerequisites prevent cycles and keep both adjacency maps consistent when removed and added', async () => {
  const app = mobileApp();
  try {
    app.ev('openNodeEditor(2)');
    const checkbox = id => app.document.querySelector('#node-editor-links input[data-node-id="'+id+'"]');
    assert.equal(el(app,'node-editor-prerequisites').open,false);
    el(app,'node-editor-links-summary').click();
    assert.equal(el(app,'node-editor-prerequisites').open,true);
    assert.equal(checkbox(1).checked,true);
    assert.equal(checkbox(2),null);
    assert.equal(checkbox(3),null);
    assert.equal(app.document.querySelector('#node-editor-links input:disabled'),null);
    checkbox(1).click();
    assert.equal(app.ev('hasEdge(1,2)'),false);
    assert.equal(app.ev('prereqsOf(2).length'),0);
    assert.equal(app.ev('dependentsOf(1).length'),0);
    checkbox(1).click();
    assert.equal(app.ev('hasEdge(1,2)'),true);
    assert.equal(app.ev('prereqsOf(2)[0]'),1);
    assert.equal(app.ev('dependentsOf(1)[0]'),2);
    assert.equal(checkbox(3),null);
    assert.equal(el(app,'node-editor-links-summary').textContent,'Prerequisites (1 selected)');
    app.ev("setMode('browse')");
    assert.equal(el(app,'node-editor-backdrop').classList.contains('open'),false);
  } finally {await dispose(app);}
});

test('adding a mobile topic opens its editor and changing trees closes the stale editor', async () => {
  const app = mobileApp();
  try {
    el(app,'btn-add-node').click();
    assert.equal(app.ev('mobileEditId'),4);
    assert.equal(el(app,'node-editor-name').value,'');
    assert.equal(app.ev('state.nodes.size'),4);
    el(app,'node-editor-delete').click();
    assert.equal(app.ev('state.nodes.size'),3);
    assert.equal(el(app,'node-editor-backdrop').classList.contains('open'),false);
    app.ev('openNodeEditor(2); loadFromJSON({nodes:[{id:1,label:"New tree"}]})');
    assert.equal(app.ev('mobileEditId'),null);
    assert.equal(el(app,'node-editor-backdrop').classList.contains('open'),false);
  } finally {await dispose(app);}
});

test('dragging on a mobile topic pans the canvas without opening its editor', async () => {
  const app = mobileApp();
  try {
    const node = app.ev('state.nodes.get(2).el');
    const touch = (type, x, y) => {
      const event = new app.window.Event(type,{bubbles:true});
      event.touches = type === 'touchend' ? [] : [{clientX:x,clientY:y}];
      node.dispatchEvent(event);
    };
    const initial = app.ev('state.viewport.x');
    touch('touchstart',100,100); touch('touchmove',160,100); touch('touchend',160,100);
    node.click();
    assert.equal(app.ev('state.viewport.x'),initial+60);
    assert.equal(el(app,'node-editor-backdrop').classList.contains('open'),false);
  } finally {await dispose(app);}
});

test('desktop Topic Inspector Escape priority, re-click preservation, Clear lesson sync, and breakpoint transitions', async () => {
  const app = loadApp({innerWidth:1280});
  try {
    app.ev(`loadFromJSON({nodes:[{id:'a',label:'Foundation'}, {id:'b',label:'Next',requires:['a'],content:'=== SECTION 1: S ===\\nBody\\n[QUESTION 1]\\nQ?\\n(A) Yes\\n[ANSWER: A]\\n[/QUESTION]\\n'}]}); setMode('edit');`);
    // Open desktop Topic Inspector on node 2 and expand prerequisites.
    app.ev('state.nodes.get(2).el.click()');
    assert.equal(el(app,'node-editor-backdrop').classList.contains('open'),true);
    assert.equal(el(app,'node-editor-shell').getAttribute('aria-modal'),'false');
    el(app,'node-editor-prerequisites').open = true;

    // Re-clicking the same node preserves the expanded prerequisites disclosure.
    app.ev('state.nodes.get(2).el.click()');
    assert.equal(el(app,'node-editor-prerequisites').open,true);

    // If a blocking modal opens over the non-blocking desktop inspector, Escape closes the modal first.
    app.ev('openAccountModal()');
    assert.equal(el(app,'account-modal-backdrop').classList.contains('open'),true);
    app.press('Escape');
    assert.equal(el(app,'account-modal-backdrop').classList.contains('open'),false);
    assert.equal(el(app,'node-editor-backdrop').classList.contains('open'),true);

    // Clicking a toast does not dismiss the desktop Topic Inspector.
    app.ev(`showToast('Heads up')`);
    app.document.querySelector('#toast-host .toast').click();
    assert.equal(el(app,'node-editor-backdrop').classList.contains('open'),true);

    // Start linking: renaming the link source updates the mode status pill live.
    el(app,'node-editor-link-btn').click();
    assert.equal(app.ev('state.linkSource'),2);
    el(app,'node-editor-name').value = 'Renamed Next';
    el(app,'node-editor-name').dispatchEvent(new app.window.Event('input'));
    assert.match(el(app,'mode-status-text').textContent,/Renamed Next/);

    // Pressing Escape while focused in inline .node-text cancels linking without closing the inspector on the same keypress.
    const textEl = app.ev('state.nodes.get(2).el.querySelector(".node-text")');
    textEl.focus();
    app.press('Escape', textEl);
    assert.equal(app.ev('state.linkSource'),null);
    assert.equal(el(app,'node-editor-backdrop').classList.contains('open'),true);

    // Resizing from desktop to mobile while linking cancels linking, flips aria-modal, and updates mode pill copy.
    el(app,'node-editor-link-btn').click();
    assert.equal(app.ev('state.linkSource'),2);
    app.window.innerWidth = 390;
    app.window.dispatchEvent(new app.window.Event('resize'));
    assert.equal(app.ev('state.linkSource'),null);
    assert.equal(el(app,'node-editor-shell').getAttribute('aria-modal'),'true');
    assert.match(el(app,'mode-status-text').textContent,/Tap a topic to edit/);

    // Resizing back to desktop restores desktop mode pill copy and non-blocking aria-modal.
    app.window.innerWidth = 1280;
    app.window.dispatchEvent(new app.window.Event('resize'));
    assert.equal(el(app,'node-editor-shell').getAttribute('aria-modal'),'false');
    assert.match(el(app,'mode-status-text').textContent,/Click a topic to rename/);

    // Clear lesson clears the lesson and disables the Clear lesson button.
    assert.equal(el(app,'node-editor-delete-lesson').disabled,false);
    el(app,'node-editor-delete-lesson').click();
    assert.equal(el(app,'node-editor-delete-lesson').disabled,true);
    assert.equal(app.ev('state.nodes.get(2)._sessionTxt'),undefined);
  } finally {await dispose(app);}
});
