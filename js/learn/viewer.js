/* ═══════════════════════════════════════════════════════════
   viewer.js — session viewer: .txt parsing, question UI, answer
   handling, score tracking, notes, drag/resize.
   Depends on state.js, layout.js, io.js, toast.js, escape.js and tools.js
   (svEsc, renderMath, collapseMathNewlines, shuffleOptions, and the
   BLOCK_TOOLS registry that TABLE/TIMELINE/GRAPH blocks go through).
═══════════════════════════════════════════════════════════ */

const viewer = { nodeId: null, answers: new Map(), total: 0, bonusAnswers: new Map(), checkpoints: [], questions: new Map(), bonuses: new Map(), pendingMounts: [] };
let svUserPositioned = false; // set once the window is dragged; stops auto-centering on resize

/* ── Session progress bar ──
   "Progress" is scroll position through the lesson, rescaled so the last
   question is 100%. Each question is a checkpoint; one completes when it's
   answered (right or wrong). The fill is clamped between the last checkpoint
   completed in order and the next one to come, so it can't run ahead of an
   unanswered question, and answering out of order doesn't skip ahead. */
function computeCheckpoints() {
  const body = document.getElementById('sv-body');
  const bodyRect = body.getBoundingClientRect();
  viewer.checkpoints = [...body.querySelectorAll('.q-card[data-qn]')]
    .map(el => ({ qn: parseInt(el.dataset.qn), top: el.getBoundingClientRect().top - bodyRect.top + body.scrollTop }))
    .sort((a, b) => a.qn - b.qn);
  renderCheckpointDots();
}
function renderCheckpointDots() {
  const wrap = document.getElementById('sv-progress-checkpoints');
  wrap.innerHTML = '';
  const cps = viewer.checkpoints;
  if (!cps.length) return;
  const lastTop = cps[cps.length - 1].top || 1;
  cps.forEach(cp => {
    const dot = document.createElement('div');
    dot.className = 'sv-checkpoint';
    dot.dataset.qn = cp.qn;
    dot.style.left = Math.min(100, (cp.top / lastTop) * 100) + '%';
    wrap.appendChild(dot);
  });
}
function updateSessionProgress() {
  const cps = viewer.checkpoints;
  const bar = document.getElementById('sv-progress-bar');
  if (!cps.length) { bar.style.width = '0%'; return; }
  const lastTop = cps[cps.length - 1].top || 1;
  const body = document.getElementById('sv-body');
  const raw  = Math.min(100, (body.scrollTop / lastTop) * 100);

  let lastDoneIdx = -1;
  for (let i = 0; i < cps.length; i++) {
    if (viewer.answers.has(cps[i].qn)) lastDoneIdx = i; else break;
  }
  const floorPct = lastDoneIdx >= 0 ? Math.min(100, (cps[lastDoneIdx].top / lastTop) * 100) : 0;
  const nextIdx  = lastDoneIdx + 1;
  const ceilPct  = nextIdx < cps.length ? Math.min(100, (cps[nextIdx].top / lastTop) * 100) : 100;
  bar.style.width = Math.min(ceilPct, Math.max(floorPct, raw)) + '%';

  document.querySelectorAll('#sv-progress-checkpoints .sv-checkpoint').forEach(dot => {
    dot.classList.toggle('done', viewer.answers.has(parseInt(dot.dataset.qn)));
  });
}

// Clicking the bar goes to that point: the same scale the dots and the fill use.
document.getElementById('sv-progress-wrap').addEventListener('click', e => {
  const lastTop = viewer.checkpoints.at(-1)?.top;
  const r = e.currentTarget.getBoundingClientRect();
  if (!lastTop || !r.width) return;
  const dot = e.target.closest('.sv-checkpoint');
  const top = dot ? viewer.checkpoints.find(cp => cp.qn === Number(dot.dataset.qn)).top - 24 // a little air above the card
    : Math.min(1, Math.max(0, (e.clientX - r.left) / r.width)) * lastTop;
  document.getElementById('sv-body').scrollTo({ top: Math.max(0, top), behavior: 'smooth' });
});

/* ── Parser ──
   Each question and bonus carries its own correct answer inline
   ([ANSWER: X]). shuffleOptions (tools.js) reorders the options on screen,
   seeded off the question text, so the on-screen letter of the correct
   answer is randomized by the app rather than left to the model.

   Saved answers are stored by the option's ORIGINAL letter, not the
   on-screen one, and translated back through origOf/newOf, so a reshuffle
   can never turn a saved correct answer into a wrong one. */

function parseTxtSession(raw) {
  raw = collapseMathNewlines(raw);
  const questions = new Map(), bonuses = new Map();
  const blockMaps = {};
  BLOCK_TOOLS.forEach(t => { blockMaps[t.key] = new Map(); });

  // Graphs inside a question or its explanation join the lesson's other graphs,
  // leaving a token that renderChoiceProse turns back into the plot.
  const graphTool = BLOCK_TOOLS.find(t => t.key === 'graphs');
  const liftGraphs = body => body.replace(/\[GRAPH\]([\s\S]*?)\[\/GRAPH\]/gi, (_, spec) => {
    const id = blockMaps.graphs.size + 1;
    blockMaps.graphs.set(id, graphTool.parse(spec));
    return `\n\x00G:${id}\x00\n`;
  });

  let cleaned = raw.replace(/\[QUESTION\s+(\d+)\]([\s\S]*?)\[\/QUESTION\]/gi, (_, n, body) => {
    questions.set(parseInt(n), parseQuestionBody(parseInt(n), liftGraphs(body)));
    return `\x00Q:${n}\x00`;
  });
  cleaned = cleaned.replace(/\[BONUS\s+(\d+)\]([\s\S]*?)\[\/BONUS\]/gi, (_, n, body) => {
    bonuses.set(parseInt(n), parseBonusBody(parseInt(n), liftGraphs(body)));
    return ''; // bonus blocks are pulled out of the main flow
  });

  // Every other block type follows the same extract / placeholder / store pattern.
  BLOCK_TOOLS.forEach(tool => {
    let id = blockMaps[tool.key].size;
    const re = new RegExp(`\\[${tool.tag}\\]([\\s\\S]*?)\\[/${tool.tag}\\]`, 'gi');
    cleaned = cleaned.replace(re, (_, body) => {
      id++;
      blockMaps[tool.key].set(id, tool.parse(body));
      return `\x00${tool.code}:${id}\x00`;
    });
  });

  const parts = cleaned.split(/^===\s*(?:SECTION|SECCI[OÓ]N)\s+(\d+)[:.]\s*(.+?)\s*===/im);
  // Text before the first section header would otherwise vanish; fold it into Section 1.
  const leading = (parts[0] || '').trim();
  const sections = [];
  for (let i = 1; i < parts.length; i += 3)
    sections.push({ num: parts[i], title: parts[i+1].trim(), body: (parts[i+2] || '').trim() });
  if (leading && sections.length)
    sections[0].body = sections[0].body ? `${leading}\n\n${sections[0].body}` : leading;
  return { sections, questions, bonuses, ...blockMaps };
}

/* Shared by questions and bonuses: pulls out [ANSWER: X] and the raw (A)-(E)
   options, shuffles them, and reports whether the block is scoreable (`valid`:
   its answer letter names one of its own options). */
function parseChoiceBlock(prefix, n, raw) {
  const ansMatch = raw.match(/\[ANSWER:\s*([A-Ea-e])\]/i);
  const correctRaw = ansMatch ? ansMatch[1].toUpperCase() : null;
  const why = raw.match(/\[WHY\]([\s\S]*?)\[\/WHY\]/i)?.[1].trim() || '';
  const cleaned = raw.replace(/\[ANSWER:[^\]]+\]/gi, '').replace(/\[WHY\][\s\S]*?\[\/WHY\]/gi, '');
  const rawOptions = {}, textLines = [];
  for (const line of cleaned.split('\n')) {
    const m = line.match(/^\(([A-Ea-e])\)\s+(.*)/);
    if (m) rawOptions[m[1].toUpperCase()] = m[2].trim();
    else   textLines.push(line);
  }
  const text = textLines.join('\n').trim();
  const { options, correct, origOf, newOf } = shuffleOptions(rawOptions, correctRaw, `${prefix}${n}|${text}`);
  return { n, text, options, correct, origOf, newOf, correctOrig: correctRaw, why, valid: correct !== null };
}
const parseQuestionBody = (n, raw) => parseChoiceBlock('Q', n, raw);
const parseBonusBody    = (n, raw) => parseChoiceBlock('B', n, raw);

/* ── Renderer ── */

/* Makes an existing "Section N" mention in prose clickable (the lesson text
   refers back to earlier sections on its own; this only adds the jump). Works
   on already-escaped text and accepts English and Spanish references.
   It's a <span role="link">, not an <a href>: an anchor's default fragment
   navigation and focus-scroll fight #sv-window's fixed positioning and blew
   its layout out. The keydown handler near the bottom adds Enter/Space. */
function linkifySectionRefs(escapedHtml) {
  return escapedHtml.replace(/\b(?:Section|Secci[oó]n)\s+(\d+)\b/gi,
    (whole, num) => `<span class="sv-sec-ref" data-sec="${num}" role="link" tabindex="0">${whole}</span>`);
}

/* Inline prose formatter: preserves KaTeX display-math spacing, escapes HTML,
   turns [REF: target | text] into peekable reference triggers, and linkifies
   "Section N" mentions outside [REF] tags so spans never nest. */
const SV_REF_TAG_RE = /\[REF:\s*([a-zA-Z0-9_-]+(?:\.[a-zA-Z0-9_-]+)?)(?:\s*\|\s*([^\]]+?))?\s*\]/gi;
function formatInlineProse(raw) {
  const normalized = raw.replace(/\n+(?=\\\[)/g, '').replace(/(\\\])\n+/g, '$1');
  let out = '', last = 0;
  for (const m of normalized.matchAll(SV_REF_TAG_RE)) {
    if (m.index > last) out += linkifySectionRefs(svEsc(normalized.slice(last, m.index)));
    const target = m[1].toLowerCase();
    const visible = (m[2] || m[1]).trim();
    out += `<span class="sv-ref" data-ref="${svEsc(target)}" role="button" tabindex="0" aria-expanded="false">${svEsc(visible)}</span>`;
    last = m.index + m[0].length;
  }
  if (last < normalized.length) out += linkifySectionRefs(svEsc(normalized.slice(last)));
  return out.replace(/\n/g, '<br>');
}

function matchListItemLine(line) {
  let m = line.match(/^\((\d{1,3})\)\s+(.+)$/);
  if (m) return { kind: 'paren', num: m[1], marker: `(${m[1]})`, text: m[2] };
  m = line.match(/^(\d{1,3})\.\s+(.+)$/);
  if (m) return { kind: 'dot', num: m[1], marker: `${m[1]}.`, text: m[2] };
  m = line.match(/^-\s+(.+)$/);
  if (m) return { kind: 'dash', num: null, marker: '•', text: m[1] };
  return null;
}

/* Splits a non-table prose segment into paragraphs, standalone display-math
   blocks, and structured lists (both tight lists and loose lists with a blank
   line between consecutive items). Single stray lines stay plain paragraphs
   unless they are a numbered "(1)" inside an anchored callout. */
function parseProseBlocks(text, anchorPrefix = '') {
  const lines = String(text || '').replace(/\r\n?/g, '\n').split('\n');
  const blocks = [];
  let para = [];
  const flushPara = () => {
    const joined = para.join('\n').trim();
    para = [];
    if (!joined) return;
    if (/^\\\[[\s\S]*?\\\]$/.test(joined)) blocks.push({ type: 'math', text: joined });
    else blocks.push({ type: 'p', text: joined });
  };

  let i = 0;
  while (i < lines.length) {
    const rawLine = lines[i];
    const trimmed = rawLine.trim();
    if (!trimmed) { flushPara(); i++; continue; }
    if (/^\\\[[\s\S]*?\\\]$/.test(trimmed)) {
      flushPara();
      blocks.push({ type: 'math', text: trimmed });
      i++;
      continue;
    }
    const firstItem = matchListItemLine(trimmed);
    if (firstItem) {
      flushPara();
      const listKind = firstItem.kind;
      const items = [{ num: firstItem.num, marker: firstItem.marker, lines: [firstItem.text], rawLines: [trimmed] }];
      i++;
      while (i < lines.length) {
        if (!lines[i].trim()) {
          // Look ahead across blank lines: merge a loose list if the next non-blank
          // line continues the same list kind.
          let j = i;
          while (j < lines.length && !lines[j].trim()) j++;
          const nextItem = j < lines.length ? matchListItemLine(lines[j].trim()) : null;
          if (nextItem && nextItem.kind === listKind) {
            items.push({ num: nextItem.num, marker: nextItem.marker, lines: [nextItem.text], rawLines: [lines[j].trim()] });
            i = j + 1;
            continue;
          }
          break;
        }
        const curTrim = lines[i].trim();
        const nextItem = matchListItemLine(curTrim);
        if (nextItem && nextItem.kind === listKind) {
          items.push({ num: nextItem.num, marker: nextItem.marker, lines: [nextItem.text], rawLines: [curTrim] });
          i++;
        } else if (nextItem) {
          break;
        } else {
          items[items.length - 1].lines.push(curTrim);
          items[items.length - 1].rawLines.push(curTrim);
          i++;
        }
      }
      const isRealList = items.length >= 2 || (anchorPrefix && listKind === 'paren' && items[0].num === '1');
      if (isRealList) {
        blocks.push({ type: 'list', kind: listKind, items: items.map(it => ({ num: it.num, marker: it.marker, text: it.lines.join('\n') })) });
      } else {
        blocks.push({ type: 'p', text: items[0].rawLines.join('\n') });
      }
      continue;
    }
    para.push(trimmed);
    i++;
  }
  flushPara();
  return blocks;
}

function renderProse(text, { anchorPrefix = '' } = {}) {
  // Choice bodies are extracted before session-level tools, so their tables
  // must be rendered here. Keep block markup outside paragraph elements.
  return String(text || '').split(/\[TABLE\]([\s\S]*?)\[\/TABLE\]/gi).map((part, i) => {
    if (i % 2) return renderTable(parseTableBody(part));
    return parseProseBlocks(part, anchorPrefix).map(b => {
      if (b.type === 'math') return `<div class="sv-math-display">${svEsc(b.text)}</div>`;
      if (b.type === 'list') {
        const tag = b.kind === 'dash' ? 'ul' : 'ol';
        const cls = b.kind === 'dash' ? 'sv-list sv-list-bullet' : 'sv-list sv-list-num';
        const lis = b.items.map(it => {
          const anchor = (anchorPrefix && it.num) ? ` data-anchor="${svEsc(`${anchorPrefix}.${it.num}`)}"` : '';
          return `<li class="sv-list-item"${anchor}><span class="sv-list-marker" aria-hidden="true">${svEsc(it.marker)}</span><span class="sv-list-text">${formatInlineProse(it.text)}</span></li>`;
        }).join('');
        return `<${tag} class="${cls}">${lis}</${tag}>`;
      }
      return `<p>${formatInlineProse(b.text)}</p>`;
    }).join('');
  }).join('');
}

function renderChoiceProse(text, graphs) {
  return text.split(/\x00G:(\d+)\x00/).map((part, i) =>
    i % 2 ? renderGraph(graphs.get(Number(part)), part) : renderProse(part)).join('');
}

/* One card for a main question (kind 'q') or a bonus (kind 'b'). A block with
   no valid answer key is shown, disabled and flagged, but not scored and not a
   progress checkpoint (it carries no data-qn / data-bn). */
function renderChoiceCard(kind, q, graphs) {
  const attr  = kind === 'q' ? 'qn' : 'bn';
  const label = kind === 'q' ? 'Question' : 'Bonus';
  const keyAttr = q.valid ? ` data-${attr}="${q.n}"` : '';
  const opts = ['A','B','C','D','E'].filter(l => q.options[l] !== undefined)
    .map(l => `<button class="q-opt"${keyAttr} data-letter="${l}"${q.valid ? '' : ' disabled'}>
      <span class="q-letter">${l}</span><span class="q-text">${svEsc(q.options[l])}</span>
    </button>`).join('');
  const note = q.valid ? '' : `<div class="q-feedback fb-wrong">${uiHTML(`This ${label.toLowerCase()} has no valid answer key, so it can't be scored.`)}</div>`;
  return `<div class="q-card${q.valid ? '' : ' q-card-invalid'}"${keyAttr}>
    <div class="q-num">${uiHTML(label+' {n}',{n:q.n})}</div>
    <div class="q-body">${renderChoiceProse(q.text, graphs)}</div>
    <div class="q-opts">${opts}</div>
    <div class="q-feedback" id="${kind}fb-${q.n}"></div>${note}
    ${q.why && q.valid ? `<div class="q-why" hidden>${renderChoiceProse(q.why, graphs)}</div>` : ''}
  </div>`;
}

// One token regex for every block type's placeholder code plus 'Q' for questions.
const SV_TOKEN_RE      = new RegExp(`\\x00(Q|${BLOCK_TOOLS.map(t => t.code).join('|')}):(\\d+)\\x00`);
const SV_TOOLS_BY_CODE = Object.fromEntries(BLOCK_TOOLS.map(t => [t.code, t]));
function renderSession(parsed) {
  return parsed.sections.map(sec => {
    const parts = sec.body.split(SV_TOKEN_RE);
    let inner = '';
    for (let i = 0; i < parts.length; i += 3) {
      const plain = parts[i];
      if (plain && plain.trim()) inner += `<div class="sv-prose">${renderProse(plain.trim())}</div>`;
      const type = parts[i+1], id = parseInt(parts[i+2]);
      if (type === 'Q') {
        const q = parsed.questions.get(id); if (q) inner += renderChoiceCard('q', q, parsed.graphs);
      } else if (type && SV_TOOLS_BY_CODE[type]) {
        const tool = SV_TOOLS_BY_CODE[type];
        const item = parsed[tool.key].get(id);
        if (item) inner += tool.render(item, id);
      }
    }
    // id="sv-section-N" is the scroll target for the "Section N" links.
    return `<div class="sv-section" id="sv-section-${sec.num}"><div class="sv-section-label">${uiHTML('Section {n}',{n:sec.num})}</div><div class="sv-section-title">${svEsc(sec.title)}</div>${inner}</div>`;
  }).join('');
}
function buildBonusSection(bonuses, graphs) {
  if (!bonuses.size) return '';
  const nums = [...bonuses.keys()].sort((a, b) => a - b);
  const cards = nums.map(n => renderChoiceCard('b', bonuses.get(n), graphs)).join('');
  return `<details id="sv-recap">
    <summary><span class="recap-arrow">▶</span> ${uiHTML(nums.length===1?'Bonus Practice — {n} extra question':'Bonus Practice — {n} extra questions',{n:nums.length})}</summary>
    <div id="sv-recap-body">${cards}</div>
  </details>`;
}

/* Marks a card as answered: disables its options, highlights the correct and
   any wrong pick, and writes the feedback line. */
function showResult(card, letter, correct) {
  card.querySelectorAll('.q-opt').forEach(b => {
    b.disabled = true;
    if (b.dataset.letter === correct) b.classList.add('q-correct');
    if (b.dataset.letter === letter && letter !== correct) b.classList.add('q-wrong');
  });
  const fb = card.querySelector('.q-feedback');
  if (fb) {
    uiText(fb, letter === correct ? '✓ Correct' : `✗  Correct answer: ${correct}`);
    fb.className = 'q-feedback ' + (letter === correct ? 'fb-correct' : 'fb-wrong');
  }
  card.querySelector('.q-why')?.removeAttribute('hidden');
}

/* Graphs must measure a laid-out element, so one inside an unanswered question's
   explanation or the closed bonus section waits here until it is on screen. */
function mountShownBlocks() {
  const mounts = [];
  viewer.pendingMounts = viewer.pendingMounts.filter(({ tool, item, id }) => {
    if (document.getElementById(`sv-graph-${id}`)?.closest('[hidden], details:not([open])')) return true;
    mounts.push(tool.mount(item, id));
    return false;
  });
  return mounts;
}

/* ── after the last question ──
   The learner sees how it went, can go over the ones they missed, and moves on
   to the next topic without having to find it on the map. */
function missedQuestions() {
  return [...viewer.answers].filter(([qn, letter]) => viewer.questions.get(qn)?.correct !== letter).map(([qn]) => qn).sort((a, b) => a - b);
}
function nextTopicsAfter(nodeId) {
  const direct = new Set(dependentsOf(nodeId));
  return [...state.nodes.values()]
    .filter(n => n.id !== nodeId && nodeStatus(n.id) === 'available')
    .sort((a, b) => direct.has(b.id) - direct.has(a.id) || !!a.optional - !!b.optional || a.depth - b.depth || a.y - b.y);
}
function renderLessonFinish() {
  const box = document.getElementById('sv-finish');
  if (!box) return;
  box.hidden = !viewer.total || viewer.answers.size < viewer.total;
  if (box.hidden) { box.replaceChildren(); return; }
  const missed = missedQuestions().length;
  const [next, ...others] = nextTopicsAfter(viewer.nodeId);
  const allDone = [...state.nodes.values()].every(n => n.done);
  const topicName = node => svEsc(node.label || t('Untitled topic'));
  box.innerHTML = `<div class="sv-finish-head">
      <span class="sv-finish-title">${missed
        ? uiHTML('{right} of {total} right', { right: viewer.total - missed, total: viewer.total })
        : uiHTML('All {total} right', { total: viewer.total })}</span>
      ${missed ? `<button class="sv-finish-link" type="button" data-retry-missed>${uiHTML(missed === 1 ? 'Try the one I missed again' : 'Try the {n} I missed again', { n: missed })}</button>` : ''}
    </div>
    ${next
      ? `<button class="sv-finish-next" type="button" data-next-topic="${next.id}">
          <span class="sv-finish-text"><span class="sv-finish-label">${uiHTML('Next topic')}</span><span class="sv-finish-name">${topicName(next)}</span></span>
          <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 3.5 10.5 8 6 12.5"/></svg>
        </button>`
      : `<p>${uiHTML(allDone ? 'That was the last topic in this tree.' : 'Nothing else is unlocked yet.')}</p>`}
    ${others.length ? `<div class="sv-finish-others"><span>${uiHTML('Also open:')}</span>${others.slice(0, 3).map(n => `<button class="sv-finish-link" type="button" data-next-topic="${n.id}">${topicName(n)}</button>`).join('')}</div>` : ''}`;
}
function retryMissedQuestions() {
  const node = state.nodes.get(viewer.nodeId), missed = missedQuestions();
  if (!missed.length) return;
  missed.forEach(qn => {
    viewer.answers.delete(qn);
    if (node?._sessionAnswers) delete node._sessionAnswers[qn];
    document.querySelectorAll(`.q-card[data-qn="${qn}"]`).forEach(card => {
      card.querySelectorAll('.q-opt').forEach(b => { b.disabled = false; b.classList.remove('q-correct', 'q-wrong'); });
      const fb = card.querySelector('.q-feedback');
      if (fb) { uiText(fb, ''); fb.className = 'q-feedback'; }
      card.querySelector('.q-why')?.setAttribute('hidden', '');
    });
  });
  autoSaveProgress();
  renderLessonFinish();
  computeCheckpoints();
  updateSessionProgress();
  scrollViewerTo(document.querySelector(`.q-card[data-qn="${missed[0]}"]`), 24);
}
document.getElementById('sv-body').addEventListener('click', e => {
  if (e.target.closest('[data-retry-missed]')) { retryMissedQuestions(); return; }
  const node = state.nodes.get(Number(e.target.closest('[data-next-topic]')?.dataset.nextTopic));
  if (!node) return;
  closeViewer();
  openTopic(node);
});
function applyAnswer(qn, letter, correct) {
  viewer.answers.set(qn, letter);
  document.querySelectorAll(`.q-card[data-qn="${qn}"]`).forEach(card => showResult(card, letter, correct));
}
function handleOptionClick(btn) {
  const qn = parseInt(btn.dataset.qn), letter = btn.dataset.letter; // letter = this render's on-screen letter
  if (viewer.answers.has(qn)) return;
  const q = viewer.questions.get(qn);
  if (!q?.valid) return;
  const node = state.nodes.get(viewer.nodeId);
  // Persist by the ORIGINAL letter (see the Parser comment above).
  if (node) { if (!node._sessionAnswers) node._sessionAnswers = {}; node._sessionAnswers[qn] = q.origOf?.[letter] ?? letter; }
  applyAnswer(qn, letter, q.correct);
  mountShownBlocks();
  // All scoreable questions answered → mark the topic done (taken in good faith).
  if (viewer.answers.size === viewer.total && node && !node.done) {
    node.done = true; updateAllStatuses();
  }
  renderLessonFinish();
  computeCheckpoints();
  updateSessionProgress();
  if (node) autoSaveProgress();
}
function handleBonusClick(btn) {
  const bn = parseInt(btn.dataset.bn), letter = btn.dataset.letter;
  if (viewer.bonusAnswers.has(bn)) return;
  const bonus = viewer.bonuses.get(bn);
  if (!bonus?.valid) return;
  const origLetter = bonus.origOf?.[letter] ?? letter;
  viewer.bonusAnswers.set(bn, origLetter);
  const node = state.nodes.get(viewer.nodeId);
  if (node) { if (!node._bonusAnswers) node._bonusAnswers = {}; node._bonusAnswers[bn] = origLetter; autoSaveProgress(); }
  document.querySelectorAll(`.q-card[data-bn="${bn}"]`).forEach(card => showResult(card, letter, bonus.correct));
  mountShownBlocks();
}

/* ── Open / Close ── */
function centerViewerWindow() {
  const win = document.getElementById('sv-window');
  if (!win || !document.getElementById('session-viewer')?.classList.contains('sv-open')) return false;
  const w = win.offsetWidth;
  const h = win.offsetHeight;
  if (!w || !h) {
    win.style.left = '';
    win.style.top = '';
    return false;
  }
  win.style.left = Math.max(0, (window.innerWidth  - w) / 2) + 'px';
  win.style.top  = Math.max(0, (window.innerHeight - h) / 2) + 'px';
  syncNotesPanelPosition();
  return true;
}

/* Typesets the open lesson. If KaTeX isn't here yet the lesson stays hidden, so
   raw LaTeX never flashes by, until the math is ready, KaTeX fails, or
   MATH_HOLD_MS runs out. Math that arrives after that is still typeset in place. */
const MATH_HOLD_MS = 8000;
let mathHoldTimer = null;
let lessonMathFailed = false; // reopening the same lesson tries again
function typesetLesson(body) {
  clearTimeout(mathHoldTimer);
  lessonMathFailed = false;
  const pending = renderMath(body);
  setLessonHeld(body, !!pending);
  if (!pending) return;
  const nodeId = viewer.nodeId;
  const reveal = () => {
    clearTimeout(mathHoldTimer);
    if (!body.classList.contains('sv-math-pending')) return;
    setLessonHeld(body, false);
    body.scrollTop = state.nodes.get(nodeId)?._scrollTop || 0; // typesetting changed the heights
    computeCheckpoints();
    updateSessionProgress();
  };
  mathHoldTimer = setTimeout(reveal, MATH_HOLD_MS);
  pending.then(ok => {
    if (viewer.nodeId !== nodeId) return; // another lesson took over, with its own hold
    lessonMathFailed = !ok;
    reveal();
  });
}
function setLessonHeld(body, held) {
  body.classList.toggle('sv-math-pending', held);
  body.setAttribute('aria-busy', String(held));
}

function openViewer(txtContent, nodeId) {
  const node = state.nodes.get(nodeId);
  const parsed = parseTxtSession(txtContent);

  const scoreable = [...parsed.questions.values()].filter(q => q.valid);
  if (!scoreable.length) {
    showToast(parsed.questions.size
      ? 'None of this lesson\'s questions has a valid answer key ([ANSWER: X]), so it can\'t be opened. Regenerate it with the current prompt.'
      : 'That file has no [QUESTION] blocks, so it isn\'t a lesson this viewer can open.');
    return;
  }
  const skipped = parsed.questions.size - scoreable.length;
  if (skipped) showToast(`${skipped} question${skipped > 1 ? 's' : ''} in this lesson ${skipped > 1 ? 'have' : 'has'} no valid answer key and won't be scored.`);

  if (node) {
    node._sessionTxt = txtContent;
    refreshNodeLessonIndicator(node);
  }
  Object.assign(viewer, {
    nodeId, answers: new Map(), total: scoreable.length, bonusAnswers: new Map(), checkpoints: [],
    // Kept for this render so click handlers (which only see a number and an on-screen letter) can look up origOf/correct.
    questions: parsed.questions, bonuses: parsed.bonuses,
  });
  svUserPositioned = false; // this open re-centres the window, so auto-centering on resize applies again
  if (node?.label) userText(document.getElementById('sv-topic'), node.label); else uiText(document.getElementById('sv-topic'), 'Session');

  closeRefPopover();
  const body = document.getElementById('sv-body');
  body.innerHTML = renderSession(parsed) + '<div id="sv-finish" hidden></div>' + buildBonusSection(parsed.bonuses, parsed.graphs);
  typesetLesson(body);
  // Any [REF] whose target doesn't exist in this lesson degrades to plain text
  // rather than showing a dead clickable trigger.
  const anchors = new Set([...body.querySelectorAll('[data-anchor]')].map(el => el.dataset.anchor));
  body.querySelectorAll('.sv-ref[data-ref]').forEach(el => {
    if (!anchors.has(el.dataset.ref)) el.replaceWith(...el.childNodes);
  });
  body.querySelectorAll('details.sv-callout').forEach(det => {
    det.addEventListener('toggle', () => {
      syncHorizontalScrollHints(det);
      computeCheckpoints();
      updateSessionProgress();
    });
  });

  body.querySelectorAll('.q-opt[data-qn]').forEach(btn => btn.addEventListener('click', () => handleOptionClick(btn)));
  body.querySelectorAll('.q-opt[data-bn]').forEach(btn => btn.addEventListener('click', () => handleBonusClick(btn)));

  // Restore saved answers. Stored values are ORIGINAL letters; newOf says where
  // that option landed in THIS render.
  for (const [qn, origLetter] of Object.entries(node?._sessionAnswers || {})) {
    const q = parsed.questions.get(parseInt(qn));
    if (!q?.valid) continue;
    applyAnswer(q.n, q.newOf?.[origLetter] ?? origLetter, q.correct);
  }
  for (const [bn, origLetter] of Object.entries(node?._bonusAnswers || {})) {
    const bonus = parsed.bonuses.get(parseInt(bn));
    if (!bonus?.valid) continue;
    viewer.bonusAnswers.set(bonus.n, origLetter);
    const letter = bonus.newOf?.[origLetter] ?? origLetter;
    document.querySelectorAll(`.q-card[data-bn="${bonus.n}"]`).forEach(card => showResult(card, letter, bonus.correct));
  }
  renderLessonFinish();

  document.getElementById('modal-backdrop').classList.remove('open');
  document.getElementById('session-viewer').classList.add('sv-open');

  // Everything below measures layout, so it must run after the viewer is visible
  // (a display:none ancestor makes every size read as 0). If opened before
  // stylesheets/layout settle (e.g. instant session restore), leave CSS default
  // centering in place and re-measure on the next frame and on window load.
  centerViewerWindow();
  body.scrollTop = node?._scrollTop || 0; // resume this node's own reading position

  // Tools that attach a live widget (Plotly) mount now that they can measure.
  viewer.pendingMounts = BLOCK_TOOLS.filter(tool => tool.mount)
    .flatMap(tool => [...parsed[tool.key]].map(([id, item]) => ({ tool, item, id })));
  const mounts = mountShownBlocks();
  document.getElementById('sv-recap')?.addEventListener('toggle', mountShownBlocks);

  computeCheckpoints();
  updateSessionProgress();
  syncHorizontalScrollHints(body);
  const settleLayout = () => {
    if (viewer.nodeId !== nodeId || !document.getElementById('session-viewer')?.classList.contains('sv-open')) return;
    if (!svUserPositioned) centerViewerWindow();
    if (!body.scrollTop && node?._scrollTop) body.scrollTop = node._scrollTop;
    computeCheckpoints();
    updateSessionProgress();
    syncHorizontalScrollHints(body);
  };
  if (typeof requestAnimationFrame === 'function') requestAnimationFrame(settleLayout);
  if (document.readyState !== 'complete') window.addEventListener('load', settleLayout, { once: true });
  // Graphs load their libraries asynchronously; re-measure once they've settled.
  Promise.allSettled(mounts).then(() => {
    if (viewer.nodeId === nodeId) { computeCheckpoints(); updateSessionProgress(); }
  });

  loadNotesForCurrentNode();
  syncNotesPanelPosition();
  if (typeof saveLastSession === 'function') saveLastSession();
}

// Reopen a node's session. If the viewer already shows this node, just
// re-reveal it (keeps scroll position); otherwise rebuild for that node.
function continueViewer(nodeId) {
  const node = state.nodes.get(nodeId);
  if (!node?._sessionTxt) return;
  document.getElementById('modal-backdrop').classList.remove('open');
  if (viewer.nodeId === nodeId) {
    document.getElementById('session-viewer').classList.add('sv-open');
    if (lessonMathFailed) typesetLesson(document.getElementById('sv-body'));
    updateSessionProgress();
    syncNotesPanelPosition();
    scheduleHorizontalScrollHints(document.getElementById('sv-body'));
    if (typeof saveLastSession === 'function') saveLastSession();
  } else {
    openViewer(node._sessionTxt, nodeId);
  }
}

function closeViewer() {
  // viewer state is kept: answers and scroll position live on in the DOM
  closeRefPopover();
  document.getElementById('session-viewer').classList.remove('sv-open');
  if (typeof saveLastSession === 'function') saveLastSession();
}

onEscape(60, () => {
  if (!document.getElementById('session-viewer').classList.contains('sv-open')) return false;
  if (closeRefPopover({ restoreFocus: true })) return true;
  closeViewer();
  return true;
});

/* ── Per-node notes ──
   Text and sketches on the right edge of the session window, saved per node
   alongside its progress. Its left/top track the session window; its own
   size is independent and user-resizable. */
let notesSaveTimer = null;
const notesOffset = { x: 0, y: 0 };

function syncNotesPanelPosition() {
  const panel = document.getElementById('sv-notes-panel');
  if (!panel.classList.contains('open')) return;
  const r = document.getElementById('sv-window').getBoundingClientRect();
  panel.style.left = (r.right + 10 + notesOffset.x) + 'px';
  panel.style.top  = (r.top + notesOffset.y) + 'px';
}

// Pads the textarea with blank lines so every visible row is a line a click can
// land on, instead of dead space that dumps the cursor at the end. Trimmed off
// again before saving.
const NOTES_PAD_LINES = 60;
function padNotes(text) {
  const lines = text.split('\n').length;
  return lines >= NOTES_PAD_LINES ? text : text + '\n'.repeat(NOTES_PAD_LINES - lines);
}

function loadNotesForCurrentNode() {
  const node = state.nodes.get(viewer.nodeId);
  showNotesText(node?._notes || '');
  drawingGesture = null;
  renderNotesDrawing();
  fitNotesPaper();
}
function showNotesText(text) {
  const ta = document.getElementById('sv-notes-ta');
  ta.value = padNotes(text);
  ta.setSelectionRange(text.length, text.length); // not after the padding
}

/* Text and ink share one sheet and scroll together. The text wraps to the panel;
   the sheet is full size while drawing, and otherwise only as wide and tall as
   what is on it, so plain notes never scroll sideways. */
function fitNotesPaper() {
  const scroll = document.getElementById('sv-drawing-scroll'), ta = document.getElementById('sv-notes-ta');
  if (!scroll.clientWidth) return;
  const { scrollTop, scrollLeft } = scroll;
  ta.style.width = scroll.clientWidth + 'px';
  ta.style.height = '0';
  ta.style.height = Math.max(ta.scrollHeight, scroll.clientHeight) + 'px';
  let right = 0, bottom = 0;
  if (notesDrawing) [right, bottom] = [1600, 2400];
  else for (const stroke of state.nodes.get(viewer.nodeId)?._drawing || []) {
    if (stroke.color === 'eraser') continue;
    for (const [x, y] of Array.isArray(stroke) ? stroke : stroke.points || []) {
      right = Math.max(right, x + 4);
      bottom = Math.max(bottom, y + 4);
    }
  }
  const paper = document.getElementById('sv-notes-paper');
  paper.style.width = Math.max(scroll.clientWidth, right) + 'px';
  paper.style.height = Math.max(ta.offsetHeight, bottom) + 'px';
  Object.assign(scroll, { scrollTop, scrollLeft });
}

function toggleNotesPanel() {
  const panel = document.getElementById('sv-notes-panel');
  const open  = !panel.classList.contains('open');
  panel.classList.toggle('open', open);
  document.getElementById('btn-toggle-notes').classList.toggle('active', open);
  if (open) {
    loadNotesForCurrentNode();
    // Default height on first open only; a manual resize (inline style) is kept.
    if (!panel.style.height) panel.style.height = document.getElementById('sv-window').getBoundingClientRect().height + 'px';
    syncNotesPanelPosition();
  }
  if (typeof saveLastSession === 'function') saveLastSession();
}

document.getElementById('btn-toggle-notes').addEventListener('click', toggleNotesPanel);
document.getElementById('sv-notes-ta').addEventListener('input', e => {
  const node = state.nodes.get(viewer.nodeId);
  if (!node) return;
  node._notes = e.target.value.replace(/\n+$/, ''); // strip the padding before persisting
  clearTimeout(notesSaveTimer);
  notesSaveTimer = setTimeout(autoSaveProgress, 500);
  fitNotesPaper();
});
document.getElementById('sv-notes-ta').addEventListener('keydown', e => {
  if (e.key !== 'Tab' || notesDrawing) return;
  e.preventDefault();
  const ta = e.target;
  const start = ta.selectionStart, end = ta.selectionEnd;
  ta.value = ta.value.slice(0, start) + '\t' + ta.value.slice(end);
  ta.selectionStart = ta.selectionEnd = start + 1;
  ta.dispatchEvent(new Event('input', { bubbles: true }));
});

/* Sketches use vector points so resizing never erases the drawing. */
const drawingPad = document.getElementById('sv-drawing-pad');
let drawingGesture = null;
let drawingTool = 'default';
let notesDrawing = false; // the brush is on: the sheet takes ink, not typing
const drawingColors = { default: 'currentColor', red: '#ef4444', blue: '#38bdf8' };
for (const button of document.querySelectorAll('[data-drawing-tool]')) {
  button.addEventListener('click', () => {
    drawingTool = button.dataset.drawingTool;
    drawingPad.classList.toggle('erasing', drawingTool === 'eraser');
    for (const other of document.querySelectorAll('[data-drawing-tool]')) {
      other.setAttribute('aria-pressed', String(other === button));
    }
  });
}
function setNotesMode(draw) {
  const ta = document.getElementById('sv-notes-ta'), scroll = document.getElementById('sv-drawing-scroll');
  notesDrawing = draw;
  document.getElementById('sv-notes-panel').classList.toggle('drawing', draw);
  document.getElementById('sv-drawing-tools').hidden = !draw;
  document.getElementById('sv-notes-write').setAttribute('aria-pressed', String(!draw));
  document.getElementById('sv-notes-draw').setAttribute('aria-pressed', String(draw));
  ta.readOnly = draw;
  ta.tabIndex = draw ? -1 : 0;
  scroll.tabIndex = draw ? 0 : -1;
  fitNotesPaper();
  if (draw) ta.blur();
  else ta.focus({ preventScroll: true });
}
document.getElementById('sv-notes-write').addEventListener('click', () => setNotesMode(false));
document.getElementById('sv-notes-draw').addEventListener('click', () => setNotesMode(true));
// A wider or narrower panel wraps the text differently.
if (typeof ResizeObserver === 'function') new ResizeObserver(fitNotesPaper).observe(document.getElementById('sv-drawing-scroll'));
function drawingElement(tag, attrs = {}) {
  const element = document.createElementNS('http://www.w3.org/2000/svg', tag);
  for (const [name, value] of Object.entries(attrs)) element.setAttribute(name, value);
  return element;
}
function drawingStrokePath(stroke) {
  // Older sketches are arrays of points; new sketches also remember their ink.
  const points = Array.isArray(stroke) ? stroke : stroke.points;
  if (!Array.isArray(points) || !points.length) return null;
  const visible = points.length === 1 ? [points[0], [points[0][0] + .01, points[0][1]]] : points;
  return drawingElement('polyline', {
    points: visible.map(p => p.join(',')).join(' '), fill: 'none',
    stroke: stroke.color === 'eraser' ? 'black' : (drawingColors[stroke.color] || 'currentColor'),
    'stroke-width': stroke.color === 'eraser' ? 40 : 2.5,
    'stroke-linecap': 'round', 'stroke-linejoin': 'round',
  });
}
function renderNotesDrawing() {
  drawingPad.replaceChildren();
  const strokes = state.nodes.get(viewer.nodeId)?._drawing || [];
  const defs = drawingElement('defs');
  drawingPad.appendChild(defs);
  let group = drawingElement('g');
  drawingPad.appendChild(group);
  strokes.forEach((stroke, index) => {
    const path = drawingStrokePath(stroke);
    if (!path) return;
    if (stroke.color === 'eraser') {
      // Mask earlier ink, leaving transparent paper and later strokes intact.
      const id = 'notes-erase-' + index;
      const mask = drawingElement('mask', { id, maskUnits: 'userSpaceOnUse', x: 0, y: 0, width: 1600, height: 2400, 'mask-type': 'luminance' });
      mask.appendChild(drawingElement('rect', { width: 1600, height: 2400, fill: 'white' }));
      mask.appendChild(path);
      defs.appendChild(mask);
      const erased = drawingElement('g', { mask: 'url(#' + id + ')' });
      erased.appendChild(group);
      group = drawingElement('g');
      group.appendChild(erased);
      drawingPad.appendChild(group);
    } else group.appendChild(path);
    if (drawingGesture?.stroke === stroke) drawingGesture.path = path;
  });
  document.getElementById('sv-drawing-undo').disabled = !strokes.length;
  document.getElementById('sv-drawing-clear').disabled = !strokes.length;
}
function drawingPoint(e) {
  const r = drawingPad.getBoundingClientRect();
  if (!r.width || !r.height) return null;
  // Fixed CSS-pixel coordinates: a larger panel exposes more paper, never scales ink.
  return [Math.round(Math.max(0, Math.min(1600, e.clientX - r.left))),
          Math.round(Math.max(0, Math.min(2400, e.clientY - r.top)))];
}
drawingPad.addEventListener('pointerdown', e => {
  if (e.button !== 0 || drawingGesture) return;
  const node = state.nodes.get(viewer.nodeId), point = drawingPoint(e);
  if (!node || !point) return;
  e.preventDefault();
  const stroke = { points: [point], color: drawingTool };
  (node._drawing ||= []).push(stroke);
  drawingGesture = { pointerId: e.pointerId, stroke };
  drawingPad.setPointerCapture(e.pointerId);
  renderNotesDrawing();
  autoSaveProgress();
});
drawingPad.addEventListener('pointermove', e => {
  if (!drawingGesture || drawingGesture.pointerId !== e.pointerId) return;
  const point = drawingPoint(e);
  if (!point) return;
  const last = drawingGesture.stroke.points.at(-1);
  if (last[0] === point[0] && last[1] === point[1]) return;
  drawingGesture.stroke.points.push(point);
  const path = drawingGesture.path;
  path.setAttribute('points', drawingGesture.stroke.points.map(p => p.join(',')).join(' '));
  // The cache shares this stroke array; the save marked pending at pointerdown
  // includes new points even if the page hides mid-stroke.
});
function finishNotesDrawing(e) {
  if (!drawingGesture || drawingGesture.pointerId !== e.pointerId) return;
  drawingGesture = null;
  if (drawingPad.hasPointerCapture(e.pointerId)) drawingPad.releasePointerCapture(e.pointerId);
  autoSaveProgress();
}
for (const event of ['pointerup', 'pointercancel', 'lostpointercapture']) {
  drawingPad.addEventListener(event, finishNotesDrawing);
}
for (const action of ['undo', 'clear']) {
  document.getElementById('sv-drawing-' + action).addEventListener('click', () => {
    const node = state.nodes.get(viewer.nodeId);
    if (!node || drawingGesture) return;
    if (action === 'undo') node._drawing?.pop();
    else delete node._drawing;
    renderNotesDrawing();
    autoSaveProgress();
  });
}

// Drawing never takes focus, so the shortcut is heard page-wide while the brush is on.
document.addEventListener('keydown', e => {
  if (!(e.ctrlKey || e.metaKey) || e.shiftKey || e.altKey || e.key.toLowerCase() !== 'z') return;
  if (!document.getElementById('session-viewer').classList.contains('sv-open')
      || !document.getElementById('sv-notes-panel').classList.contains('open')
      || !notesDrawing
      || e.target.closest?.('input, textarea, [contenteditable="true"], .modal-shell')) return;
  e.preventDefault(); // or the browser undoes typing in the text underneath
  document.getElementById('sv-drawing-undo').click();
});

/* ── Per-node scroll position ── remembered per node so switching sessions and back resumes where you were. */
let scrollSaveTimer = null;
document.getElementById('sv-body').addEventListener('scroll', e => {
  const node = state.nodes.get(viewer.nodeId);
  if (!node || e.target.classList.contains('sv-math-pending')) return; // hidden: not a reading position
  node._scrollTop = e.target.scrollTop;
  updateSessionProgress();
  clearTimeout(scrollSaveTimer);
  scrollSaveTimer = setTimeout(autoSaveProgress, 500);
});

// Notes and scrolling save half a second after they stop; leaving can't wait for that.
function flushViewerSaves() {
  if (!notesSaveTimer && !scrollSaveTimer) return;
  clearTimeout(notesSaveTimer);
  clearTimeout(scrollSaveTimer);
  notesSaveTimer = scrollSaveTimer = null;
  autoSaveProgress();
}

/* Safe scroll within #sv-body only. Deliberately not scrollIntoView(): in this
   nested fixed-position structure the browser picked the wrong scroll container
   and distorted #sv-window. Shared by "Section N" links and [REF] jump buttons. */
function scrollViewerTo(target, offset = 0) {
  const body = document.getElementById('sv-body');
  if (!body || !target) return;
  const targetTop = Math.max(0, target.getBoundingClientRect().top - body.getBoundingClientRect().top + body.scrollTop - offset);
  if (typeof body.scrollTo === 'function') body.scrollTo({ top: targetTop, behavior: 'smooth' });
  else body.scrollTop = targetTop;
}

function scrollToSectionRef(link) {
  scrollViewerTo(document.getElementById(`sv-section-${link.dataset.sec}`));
}

/* ── Inline [REF] peek popover + jump-to-source ──
   Clicking a .sv-ref opens a compact floating card anchored above (or below)
   the trigger showing the referenced callout or numbered item with its already-
   rendered KaTeX. The jump button scrolls #sv-body to the original statement
   and flashes a brief highlight ring. */
let activeRefTrigger = null;
let refHighlightTimer = null;

function findRefAnchor(refId) {
  const body = document.getElementById('sv-body');
  if (!body || !refId) return null;
  for (const el of body.querySelectorAll('[data-anchor]')) {
    if (el.closest('#sv-ref-popover')) continue;
    if (el.dataset.anchor === refId) return el;
  }
  return null;
}

function closeRefPopover({ restoreFocus = false } = {}) {
  const pop = document.getElementById('sv-ref-popover');
  const prev = activeRefTrigger;
  if (prev) prev.setAttribute('aria-expanded', 'false');
  activeRefTrigger = null;
  if (!pop) return false;
  pop.remove();
  if (restoreFocus && prev && prev.isConnected) prev.focus();
  return true;
}

function cloneSanitizedForPopover(node) {
  const clone = node.cloneNode(true);
  const strip = el => {
    el.removeAttribute('id');
    el.removeAttribute('data-anchor');
    el.classList.remove('sv-ref-highlight');
  };
  if (clone.nodeType === 1) {
    strip(clone);
    clone.querySelectorAll('[id], [data-anchor], .sv-ref-highlight').forEach(strip);
    clone.querySelectorAll('.sv-ref').forEach(r => r.replaceWith(...r.childNodes));
  }
  return clone;
}

function flashRefTarget(target) {
  clearTimeout(refHighlightTimer);
  document.querySelectorAll('#sv-body .sv-ref-highlight').forEach(el => el.classList.remove('sv-ref-highlight'));
  target.classList.add('sv-ref-highlight');
  refHighlightTimer = setTimeout(() => target.classList.remove('sv-ref-highlight'), 1800);
}

function jumpToRefTarget(target) {
  if (!target || !target.isConnected) return;
  closeRefPopover();
  const details = target.closest('details.sv-callout');
  if (details && !details.open) {
    details.open = true;
    computeCheckpoints();
    updateSessionProgress();
  }
  scrollViewerTo(target, 28);
  flashRefTarget(target);
}

function positionRefPopover(pop, trigger) {
  const body = document.getElementById('sv-body');
  if (!body) return;
  const bodyRect = body.getBoundingClientRect();
  const refRect = trigger.getBoundingClientRect();
  const pad = 12;
  const gap = 10;
  const popW = pop.offsetWidth || 320;
  const popH = pop.offsetHeight || 120;
  const availW = body.clientWidth || bodyRect.width || 600;
  const refCenterX = refRect.left - bodyRect.left + refRect.width / 2;
  const left = Math.max(pad, Math.min(availW - popW - pad, refCenterX - popW / 2));
  const spaceAbove = refRect.top - bodyRect.top;
  const placeBelow = spaceAbove < popH + gap + 8;
  const refTopInBody = refRect.top - bodyRect.top + body.scrollTop;
  const refBottomInBody = refRect.bottom - bodyRect.top + body.scrollTop;
  const top = placeBelow ? refBottomInBody + gap : Math.max(8, refTopInBody - popH - gap);
  const arrowX = Math.max(16, Math.min(popW - 16, refCenterX - left));

  pop.classList.toggle('sv-ref-popover-below', placeBelow);
  pop.style.left = left + 'px';
  pop.style.top = top + 'px';
  pop.style.setProperty('--arrow-x', arrowX + 'px');
}

function openRefPopover(trigger) {
  const refId = trigger?.dataset?.ref;
  if (!refId) return;
  if (activeRefTrigger === trigger) { closeRefPopover(); return; }
  const target = findRefAnchor(refId);
  if (!target) return;
  closeRefPopover();

  const body = document.getElementById('sv-body');
  const pop = document.createElement('div');
  pop.id = 'sv-ref-popover';
  pop.className = 'sv-ref-popover';
  pop.setAttribute('role', 'dialog');
  pop.dataset.ref = refId;

  const jumpBtn = document.createElement('button');
  jumpBtn.type = 'button';
  jumpBtn.className = 'sv-ref-pop-jump';
  uiAttr(jumpBtn, 'title', 'Jump to source');
  uiAttr(jumpBtn, 'aria-label', 'Jump to source');
  jumpBtn.innerHTML = '<svg viewBox="0 0 16 16" width="13" height="13" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3.5 9.5 8 5l4.5 4.5"/><path d="M5.25 12.25 8 9.5l2.75 2.75"/></svg>';
  jumpBtn.addEventListener('click', e => {
    e.stopPropagation();
    jumpToRefTarget(target);
  });

  const callout = target.closest('.sv-callout');
  const heading = callout?.querySelector('.sv-callout-heading');
  const hasHeader = !!(heading && heading.childNodes.length);
  if (hasHeader) {
    const headEl = document.createElement('div');
    headEl.className = 'sv-ref-pop-head';
    headEl.appendChild(cloneSanitizedForPopover(heading));
    headEl.appendChild(jumpBtn);
    pop.appendChild(headEl);
  } else {
    pop.classList.add('sv-ref-popover-headless');
  }

  const contentEl = document.createElement('div');
  contentEl.className = 'sv-ref-pop-body';
  const innerWrap = hasHeader ? contentEl : document.createElement('div');
  if (!hasHeader) innerWrap.className = 'sv-ref-pop-content';
  if (target.classList.contains('sv-list-item')) {
    const row = document.createElement('div');
    row.className = 'sv-ref-pop-item';
    for (const child of target.childNodes) row.appendChild(cloneSanitizedForPopover(child));
    innerWrap.appendChild(row);
  } else {
    const calloutBody = target.querySelector('.sv-callout-body');
    if (calloutBody) {
      for (const child of calloutBody.childNodes) innerWrap.appendChild(cloneSanitizedForPopover(child));
    }
  }
  if (!hasHeader) {
    contentEl.appendChild(innerWrap);
    contentEl.appendChild(jumpBtn);
  }
  pop.appendChild(contentEl);

  body.appendChild(pop);
  activeRefTrigger = trigger;
  trigger.setAttribute('aria-expanded', 'true');
  positionRefPopover(pop, trigger);
  syncHorizontalScrollHints(pop);
}

document.getElementById('sv-body').addEventListener('click', e => {
  const ref = e.target.closest('.sv-ref');
  if (ref && !ref.closest('#sv-ref-popover')) { openRefPopover(ref); return; }
  const link = e.target.closest('.sv-sec-ref');
  if (link) { closeRefPopover(); scrollToSectionRef(link); return; }
  if (!e.target.closest('#sv-ref-popover')) closeRefPopover();
});
document.getElementById('session-viewer').addEventListener('click', e => {
  if (!activeRefTrigger) return;
  if (!e.target.closest('#sv-ref-popover') && !e.target.closest('.sv-ref')) closeRefPopover();
});
document.getElementById('sv-body').addEventListener('keydown', e => {
  if (e.key !== 'Enter' && e.key !== ' ') return;
  const ref = e.target.closest?.('.sv-ref');
  if (ref && !ref.closest('#sv-ref-popover')) {
    e.preventDefault();
    openRefPopover(ref);
    return;
  }
  const link = e.target.closest?.('.sv-sec-ref');
  if (!link) return;
  e.preventDefault(); // Space would otherwise also scroll #sv-body
  closeRefPopover();
  scrollToSectionRef(link);
});

/* ── Drag / resize ──
   Pointer events with capture (not mouse events), so dragging and resizing
   also work with a finger or pen on a tablet wide enough to get the
   floating window instead of the fullscreen mobile layout. */
function bindPointerDrag(el, { start, move, ignore }) {
  let active = false;
  el.addEventListener('pointerdown', e => {
    if (e.button !== 0 || (ignore && ignore(e))) return;
    active = true;
    el.setPointerCapture(e.pointerId);
    start(e);
    e.preventDefault(); e.stopPropagation();
  });
  el.addEventListener('pointermove', e => { if (active) move(e); });
  const end = e => {
    if (!active) return;
    active = false;
    if (el.hasPointerCapture(e.pointerId)) el.releasePointerCapture(e.pointerId);
  };
  el.addEventListener('pointerup', end);
  el.addEventListener('pointercancel', end);
}

const svDrag = { startX: 0, startY: 0, winX: 0, winY: 0 };
bindPointerDrag(document.getElementById('sv-header'), {
  ignore: e => e.target.closest('button'),
  start: e => {
    const r = document.getElementById('sv-window').getBoundingClientRect();
    Object.assign(svDrag, { startX: e.clientX, startY: e.clientY, winX: r.left, winY: r.top });
  },
  move: e => {
    svUserPositioned = true;
    const win = document.getElementById('sv-window');
    win.style.left = Math.max(0, Math.min(window.innerWidth  - 80, svDrag.winX + e.clientX - svDrag.startX)) + 'px';
    win.style.top  = Math.max(0, Math.min(window.innerHeight - 40, svDrag.winY + e.clientY - svDrag.startY)) + 'px';
    syncNotesPanelPosition();
  },
});

const svResize = { startX: 0, startY: 0, startW: 0, startH: 0 };
bindPointerDrag(document.getElementById('sv-resize'), {
  start: e => {
    const win = document.getElementById('sv-window');
    Object.assign(svResize, { startX: e.clientX, startY: e.clientY, startW: win.offsetWidth, startH: win.offsetHeight });
  },
  move: e => {
    const win = document.getElementById('sv-window');
    win.style.width  = Math.max(380, svResize.startW + e.clientX - svResize.startX) + 'px';
    win.style.height = Math.max(280, svResize.startH + e.clientY - svResize.startY) + 'px';
    syncNotesPanelPosition();
  },
});

// Desktop notes dragging changes only the offset from the viewer. Subsequent
// viewer movement carries that offset along rather than snapping back beside it.
const notesDrag = { startX: 0, startY: 0, panelX: 0, panelY: 0 };
bindPointerDrag(document.getElementById('sv-notes-label'), {
  ignore: e => isMobileViewport() || (e.pointerType && e.pointerType !== 'mouse') || e.target.closest('button'),
  start: e => {
    const r = document.getElementById('sv-notes-panel').getBoundingClientRect();
    Object.assign(notesDrag, { startX: e.clientX, startY: e.clientY, panelX: r.left, panelY: r.top });
  },
  move: e => {
    const r = document.getElementById('sv-window').getBoundingClientRect();
    const left = Math.max(0, Math.min(window.innerWidth - 80, notesDrag.panelX + e.clientX - notesDrag.startX));
    const top = Math.max(0, Math.min(window.innerHeight - 40, notesDrag.panelY + e.clientY - notesDrag.startY));
    notesOffset.x = left - (r.right + 10);
    notesOffset.y = top - r.top;
    syncNotesPanelPosition();
  },
});

const notesResize = { startX: 0, startY: 0, startW: 0, startH: 0 };
bindPointerDrag(document.getElementById('sv-notes-resize'), {
  start: e => {
    const panel = document.getElementById('sv-notes-panel');
    Object.assign(notesResize, { startX: e.clientX, startY: e.clientY, startW: panel.offsetWidth, startH: panel.offsetHeight });
  },
  move: e => {
    const panel = document.getElementById('sv-notes-panel');
    panel.style.width  = Math.max(200, notesResize.startW + e.clientX - notesResize.startX) + 'px';
    panel.style.height = Math.max(200, notesResize.startH + e.clientY - notesResize.startY) + 'px';
  },
});

/* Keep the window centred through viewport changes (F11, DevTools opening):
   it was centred once in openViewer() using the height at that moment, so a
   later resize leaves it too high with a dead gap below. Re-centre on resize
   unless the person has dragged it somewhere on purpose. */
window.addEventListener('resize', () => {
  const win = document.getElementById('sv-window');
  if (!win.style.top && !win.style.left) return; // never opened yet
  if (svUserPositioned) return;
  win.style.left = Math.max(0, (window.innerWidth  - win.offsetWidth)  / 2) + 'px';
  win.style.top  = Math.max(0, (window.innerHeight - win.offsetHeight) / 2) + 'px';
  syncNotesPanelPosition();
});

/* ── Wiring ── */
document.getElementById('session-file-input').addEventListener('change', e => {
  const file = e.target.files?.[0];
  if (file) {
    const reader = new FileReader();
    reader.onload  = ev => typeof openSingleLessonText === 'function'
      ? openSingleLessonText(ev.target.result)
      : openViewer(ev.target.result, _modalNodeId);
    reader.onerror = () => showToast(`Couldn't read "${file.name}".`);
    reader.readAsText(file);
  }
  e.target.value = '';
});
document.getElementById('btn-close-viewer').addEventListener('click', closeViewer);
const svBodyScrollSync = () => {
  if (document.getElementById('session-viewer').classList.contains('sv-open')) {
    syncHorizontalScrollHints(document.getElementById('sv-body'));
  }
};
if (typeof ResizeObserver !== 'undefined') {
  new ResizeObserver(svBodyScrollSync).observe(document.getElementById('sv-body'));
}
document.fonts?.addEventListener?.('loadingdone', svBodyScrollSync);
