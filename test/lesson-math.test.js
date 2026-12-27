// KaTeX arrives in the background; a lesson opened first never shows raw LaTeX
// unless KaTeX fails or takes too long.
const test = require('node:test');
const assert = require('node:assert/strict');
const { loadApp } = require('./harness');

const LESSON = '=== SECTION 1: One ===\n\nTake \\(x^2\\).\n\n[QUESTION 1]\n[ANSWER: B]\nWhat is \\(1+1\\)?\n\n(A) 1\n(B) 2\n[/QUESTION]';
const settle = () => new Promise(resolve => setTimeout(resolve, 0));

function openLesson() {
  const app = loadApp();
  app.window.__txt = LESSON;
  app.ev(`loadFromJSON({ topic: 'T', nodes: [{ id: 1, slug: 'a', label: 'A', prereqs: [] }] })`);
  app.id = app.ev('[...state.nodes.keys()][0]');
  // Typesetting stands in for KaTeX: it only has to consume the delimiters.
  app.window.__typeset = el => { el.innerHTML = el.innerHTML.replace(/\\[()]/g, ''); };
  app.body = app.document.getElementById('sv-body');
  app.held = () => app.body.classList.contains('sv-math-pending');
  app.tag = name => [...app.document.head.querySelectorAll('script, link[rel="stylesheet"]')].filter(t => (t.src || t.href).endsWith(name)).pop();
  app.fire = async (name, type) => { app.tag(name).dispatchEvent(new app.window.Event(type)); await settle(); };
  app.finishKatex = async () => {
    await app.fire('katex.min.js', 'load');
    app.ev('window.renderMathInElement = __typeset');
    await app.fire('auto-render.min.js', 'load');
  };
  app.open = () => app.ev(`openViewer(__txt, ${app.id})`);
  return app;
}

test('KaTeX loads in the background once the page is idle, without a lesson', async () => {
  const app = loadApp();
  try {
    let idle = null;
    app.window.requestIdleCallback = cb => { idle = cb; };
    const tags = () => app.document.head.querySelectorAll('[href*="katex"], [src*="katex"]').length;
    if (app.document.readyState !== 'complete') await new Promise(r => app.window.addEventListener('load', r, { once: true }));
    await settle();
    assert.equal(tags(), 0, 'nothing before the page is idle');
    assert.ok(idle);
    idle();
    assert.equal(tags(), 3);
  } finally { app.dom.window.close(); }
});

test('a lesson stays hidden until scripts and stylesheet are both in, then resumes its place', async () => {
  const app = openLesson();
  try {
    app.ev(`state.nodes.get(${app.id})._scrollTop = 300`);
    app.open();
    assert.equal(app.held(), true);
    app.body.scrollTop = 40; // the browser clamping the hidden, shorter layout
    app.body.dispatchEvent(new app.window.Event('scroll'));
    await app.finishKatex();
    assert.equal(app.held(), true, 'unstyled KaTeX output would show its LaTeX source');
    await app.fire('katex.min.css', 'load');
    assert.equal(app.held(), false);
    assert.equal(app.body.getAttribute('aria-busy'), 'false');
    assert.doesNotMatch(app.body.textContent, /\\\(/);
    assert.equal(app.body.scrollTop, 300);
  } finally { app.dom.window.close(); }
});

test('a failed KaTeX download shows the lesson at once, and reopening tries again', async () => {
  const app = openLesson();
  try {
    app.open();
    await app.fire('katex.min.js', 'error');
    assert.equal(app.held(), false);
    assert.match(app.body.textContent, /\\\(/);

    app.ev(`closeViewer(); continueViewer(${app.id})`);
    assert.equal(app.held(), true);
    await app.finishKatex();
    await app.fire('katex.min.css', 'load');
    assert.equal(app.held(), false);
    assert.doesNotMatch(app.body.textContent, /\\\(/);
  } finally { app.dom.window.close(); }
});

test('a stalled KaTeX download gives up hiding the lesson, then typesets it on arrival', async () => {
  const app = openLesson();
  try {
    let giveUp = null;
    const realSetTimeout = app.window.setTimeout;
    app.window.setTimeout = (fn, ms, ...rest) => (ms === app.ev('MATH_HOLD_MS') ? (giveUp = fn, 0) : realSetTimeout(fn, ms, ...rest));
    app.open();
    assert.equal(app.held(), true);
    giveUp();
    assert.equal(app.held(), false);
    await app.finishKatex();
    await app.fire('katex.min.css', 'load');
    assert.doesNotMatch(app.body.textContent, /\\\(/);
  } finally { app.dom.window.close(); }
});
