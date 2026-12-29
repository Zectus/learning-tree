// Answering: the explanation appears, and a finished lesson leads somewhere.
const test = require('node:test');
const assert = require('node:assert/strict');
const { loadApp } = require('./harness');

const question = (n, why) => `[QUESTION ${n}]\n[ANSWER: A]\nQuestion ${n}?\n\n(A) yes\n(B) no\n${why ? `[WHY]\n${why}\n[/WHY]\n` : ''}[/QUESTION]`;
const lesson = `=== SECTION 1: One ===\n\nText.\n\n${question(1, 'Because \\(1+1=2\\).')}\n\n${question(2)}`;
const tree = {
  topic: 'T', treeId: 't', nodes: [
    { id: 'a', label: 'First', content: lesson },
    { id: 'b', label: 'Second', requires: ['a'], content: lesson },
    { id: 'c', label: 'Unrelated' },
  ],
};

function start(t) {
  const app = loadApp();
  t.after(() => app.dom.window.close());
  app.window.__tree = JSON.stringify(tree);
  app.ev('loadFromJSON(JSON.parse(__tree))');
  app.ev('openTopic(state.nodes.get(1))');
  const pick = (qn, text) => [...app.document.querySelectorAll(`.q-opt[data-qn="${qn}"]`)].find(b => b.querySelector('.q-text').textContent === text).click();
  return { app, pick, finish: app.document.getElementById('sv-finish') };
}

test('the explanation of a question stays hidden until it is answered', t => {
  const { app, pick } = start(t);
  const why = app.document.querySelector('.q-why');
  assert.equal(app.document.querySelectorAll('.q-why').length, 1, 'older questions without one still work');
  assert.equal(why.hidden, true);
  assert.doesNotMatch(app.document.querySelector('.q-body').textContent, /Because/);
  pick(1, 'no');
  assert.equal(why.hidden, false);
  assert.match(why.textContent, /Because/);
});

test('a finished lesson shows the score, offers the missed questions again, and opens the next topic', t => {
  const { app, pick, finish } = start(t);
  assert.equal(finish.hidden, true);
  pick(1, 'no');
  pick(2, 'yes');
  assert.equal(finish.hidden, false);
  assert.match(finish.textContent, /1 of 2 right/);
  assert.match(finish.querySelector('.sv-finish-next').textContent, /Second/, 'what this lesson unlocks comes before unrelated topics');
  assert.match(finish.querySelector('.sv-finish-others').textContent, /Unrelated/);

  finish.querySelector('[data-retry-missed]').click();
  assert.equal(finish.hidden, true);
  assert.equal(app.document.querySelector('.q-why').hidden, true);
  assert.equal(app.ev('JSON.stringify(Object.keys(state.nodes.get(1)._sessionAnswers))'), '["2"]');
  assert.equal(app.ev('state.nodes.get(1).done'), true, 'retrying does not lock what was already unlocked');
  pick(1, 'yes');
  assert.match(finish.textContent, /All 2 right/);
  assert.equal(finish.querySelector('[data-retry-missed]'), null);

  finish.querySelector('.sv-finish-next').click();
  assert.equal(app.document.getElementById('sv-topic').textContent, 'Second');
  assert.ok(app.document.getElementById('session-viewer').classList.contains('sv-open'));
});

test('the lesson checker accepts [WHY] only inside a question and never requires it', t => {
  const { app } = start(t);
  const errors = text => { app.window.__l = text; return JSON.parse(app.ev('JSON.stringify(validateLessonStructure(__l).errors)')); };
  assert.deepEqual(errors(lesson), []);
  assert.match(errors(lesson + '\n\n[WHY]\nloose\n[/WHY]').join(), /inside a \[QUESTION\]/);
  assert.match(errors(lesson.replace('Because \\(1+1=2\\).', '')).join(), /empty \[WHY\]/);
});

test('graphs in explanations are drawn once, when the explanation is on screen', t => {
  const app = loadApp();
  t.after(() => app.dom.window.close());
  const graph = title => `[GRAPH]\ntype: function2d\ntitle: ${title}\nxrange: -2, 2\ntrace: x\n[/GRAPH]`;
  const text = `=== SECTION 1: One ===\n\n${graph('prose')}\n\n${question(1, `Look here.\n${graph('why')}\nSo it fails.`)}\n\n${question(2)}\n\n`
    + question(1, graph('bonus')).replace(/QUESTION/g, 'BONUS');
  app.window.__tree = JSON.stringify({ topic: 'T', treeId: 't', nodes: [{ id: 'a', label: 'First', content: text }] });
  app.ev(`globalThis.__drawn = []; BLOCK_TOOLS.find(b => b.key === 'graphs').mount = async g => { __drawn.push(g.title); };
    loadFromJSON(JSON.parse(__tree)); openTopic(state.nodes.get(1))`);
  const drawn = () => app.ev('[...__drawn].sort().join()');
  const pick = (attr, n) => app.document.querySelector(`.q-opt[data-${attr}="${n}"]`).click();
  assert.equal(app.ev('validateLessonStructure(state.nodes.get(1)._sessionTxt).errors.length'), 0);
  assert.equal(drawn(), 'prose');
  const why = app.document.querySelector('.q-card[data-qn="1"] .q-why');
  assert.deepEqual([...why.children].map(el => el.tagName), ['P', 'DIV', 'P']);
  assert.equal(new Set([...app.document.querySelectorAll('.sv-graph-plot')].map(el => el.id)).size, 3);
  pick('qn', 1);
  assert.equal(drawn(), 'prose,why');
  pick('qn', 2);
  assert.equal(drawn(), 'prose,why');
  const recap = app.document.getElementById('sv-recap');
  recap.open = true;
  pick('bn', 1);
  assert.equal(drawn(), 'bonus,prose,why');

  // Reopened with the answers saved: the bonus waits for its section to be opened.
  app.ev('__drawn.length = 0; closeViewer(); openViewer(state.nodes.get(1)._sessionTxt, 1)');
  assert.equal(drawn(), 'prose,why');
  const reopened = app.document.getElementById('sv-recap');
  reopened.open = true;
  reopened.dispatchEvent(new app.window.Event('toggle'));
  assert.equal(drawn(), 'bonus,prose,why');
});

test('clicking the progress bar scrolls the lesson to that point', t => {
  const { app } = start(t);
  const wrap = app.document.getElementById('sv-progress-wrap');
  wrap.getBoundingClientRect = () => ({ left: 100, width: 200 });
  app.ev(`viewer.checkpoints = [{ qn: 1, top: 400 }, { qn: 2, top: 1000 }]; renderCheckpointDots(); globalThis.__to = [];
    document.getElementById('sv-body').scrollTo = o => __to.push(o.top)`);
  const click = (el, x) => el.dispatchEvent(new app.window.MouseEvent('click', { clientX: x, bubbles: true }));
  click(wrap, 100);
  click(wrap, 150);
  click(wrap, 300);
  click(app.document.querySelector('.sv-checkpoint[data-qn="1"]'), 181);
  assert.equal(app.ev('__to.join()'), '0,250,1000,376');
});
