/* ═══════════════════════════════════════════════════════════
   nodes.js — node DOM construction, the linking gesture, add/delete,
   and the touch "tap ⋯ to reveal actions" mechanism (opening in buildEl,
   closing at the bottom of this file). Depends on state.js and layout.js.
═══════════════════════════════════════════════════════════ */

/* ═══════════════════════════════════════════════════════════
   NODE DOM
═══════════════════════════════════════════════════════════ */
function makeIconSvg(href, extraClass = '') {
  const ns = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(ns, 'svg');
  svg.setAttribute('class', extraClass ? `ui-ico ${extraClass}` : 'ui-ico');
  svg.setAttribute('aria-hidden', 'true');
  const use = document.createElementNS(ns, 'use');
  use.setAttribute('href', href);
  svg.appendChild(use);
  return svg;
}
function setIconButton(btn, href, label) {
  const span = document.createElement('span');
  uiText(span, label);
  btn.replaceChildren(makeIconSvg(href, 'ui-ico-sm'), span);
}
function syncOptionalButton(btn, optional) {
  const use = btn?.querySelector('use');
  if (use) use.setAttribute('href', optional ? '#ico-star-filled' : '#ico-star');
  else if (btn) setIconButton(btn, optional ? '#ico-star-filled' : '#ico-star', 'Optional');
  btn?.classList.toggle('active', !!optional);
}
function selectEditNode(id) {
  document.querySelectorAll('.node.editing-selected').forEach(el => {
    if (id === null || Number(el.dataset.id) !== id) el.classList.remove('editing-selected');
  });
  if (id !== null && state.mode === 'edit') {
    state.nodes.get(id)?.el?.classList.add('editing-selected');
  }
}

function buildEl(node, parent = world) {
  const editing = state.mode === 'edit';
  const el = document.createElement('div');
  el.className = 'node status-locked';
  el.dataset.id = node.id;
  el.tabIndex = 0;

  const inner = document.createElement('div');
  inner.className = 'node-inner';

  const badge = document.createElement('div');
  badge.className = 'node-badge';
  uiText(badge, '○ Locked');

  const textEl = document.createElement('div');
  textEl.className = 'node-text';
  textEl.contentEditable = editing && !isMobileViewport() ? 'true' : 'false';
  textEl.spellcheck = false;
  uiAttr(textEl, 'data-placeholder', node.depth === 0 ? 'Root concept…' : 'Topic name…');
  textEl.textContent = node.label;

  const actions = document.createElement('div');
  actions.className = 'node-actions';

  const linkBtn = document.createElement('button');
  linkBtn.className = 'btn node-link-btn';
  setIconButton(linkBtn, '#ico-link', 'Link');
  uiAttr(linkBtn, 'title', 'Link or unlink a prerequisite');
  linkBtn.addEventListener('click', e => {
    e.stopPropagation();
    if (state.linkSource === node.id) cancelLink();
    else startLink(node.id);
  });

  const optBtn = document.createElement('button');
  optBtn.className = 'btn';
  setIconButton(optBtn, node.optional ? '#ico-star-filled' : '#ico-star', 'Optional');
  optBtn.classList.toggle('active', !!node.optional);
  optBtn.addEventListener('click', e => {
    e.stopPropagation();
    node.optional = !node.optional;
    syncOptionalButton(optBtn, node.optional);
    refreshTag(el, node);
    updateTreeIcon();
  });

  const delTxtBtn = document.createElement('button');
  delTxtBtn.className = 'btn danger node-del-txt-btn';
  setIconButton(delTxtBtn, '#ico-trash', 'Clear lesson');
  uiAttr(delTxtBtn, 'title', "Clear this node's generated lesson & quiz progress");
  delTxtBtn.addEventListener('click', e => { e.stopPropagation(); deleteNodeTxt(node.id); });

  const delBtn = document.createElement('button');
  delBtn.className = 'btn danger node-del-btn';
  setIconButton(delBtn, '#ico-x', 'Delete');
  uiAttr(delBtn, 'title', 'Delete topic');
  delBtn.addEventListener('click', e => { e.stopPropagation(); deleteNode(node.id); });

  actions.append(linkBtn, optBtn, delTxtBtn, delBtn);

  const explWrap = document.createElement('div');
  explWrap.className = 'node-explanation-wrap';

  const explLabel = document.createElement('div');
  explLabel.className = 'node-explanation-label';
  uiText(explLabel, 'Scope (for AI prompt)');

  const explTa = document.createElement('textarea');
  explTa.className = 'node-explanation-ta';
  explTa.spellcheck = false;
  explTa.readOnly = !editing;
  uiAttr(explTa, 'placeholder', 'Pin down exactly what this node covers and where its edges are…');
  explTa.value = node.explanation || '';

  explWrap.append(explLabel, explTa);

  explTa.addEventListener('click', e => e.stopPropagation());
  explTa.addEventListener('input', () => { node.explanation = explTa.value; });
  explTa.addEventListener('keydown', e => {
    e.stopPropagation();
    if (e.key === 'Escape') explTa.blur();
  });

  // Touch equivalent of hover (hidden on real-hover devices — see .node-more-btn
  // in nodes.css). stopPropagation keeps the tap from also reaching el's click
  // handler below, which would focus the label or start a link.
  const moreBtn = document.createElement('button');
  moreBtn.className = 'node-more-btn';
  uiText(moreBtn, '⋯');
  uiAttr(moreBtn, 'title', 'Show actions');
  uiAttr(moreBtn, 'aria-label', 'Show actions');
  moreBtn.addEventListener('click', e => {
    e.stopPropagation();
    const opening = !el.classList.contains('actions-open');
    document.querySelectorAll('.node.actions-open').forEach(n => { if (n !== el) n.classList.remove('actions-open'); });
    el.classList.toggle('actions-open', opening);
  });

  inner.append(badge, textEl, actions, explWrap);
  el.append(inner, moreBtn);

  // A label is a single plain-text line: no pasted markup, no line breaks.
  textEl.addEventListener('input', () => {
    node.label = textEl.textContent;
    if (node.h && measureNodeHeight(node) !== node.h) layout();
  });
  textEl.addEventListener('paste', e => {
    e.preventDefault();
    const text = (e.clipboardData || window.clipboardData).getData('text/plain').replace(/\s*[\r\n]+\s*/g, ' ');
    document.execCommand('insertText', false, text);
  });
  textEl.addEventListener('drop', e => e.preventDefault());
  textEl.addEventListener('keydown', e => {
    if (state.mode !== 'edit') return;
    if (e.key === 'Enter')  { e.preventDefault(); textEl.blur(); }
    if (e.key === 'Escape') { textEl.blur(); cancelLink(); }
    if (e.key === 'Tab')    { e.preventDefault(); doAddNode(); }
  });

  el.addEventListener('mouseenter', () => {
    highlightEdges(node.id);
    if (node._builtinLesson && !node._sessionTxt && typeof prefetchBuiltinNodeLesson === 'function') prefetchBuiltinNodeLesson(node);
  });
  el.addEventListener('focus', () => {
    if (node._builtinLesson && !node._sessionTxt && typeof prefetchBuiltinNodeLesson === 'function') prefetchBuiltinNodeLesson(node);
  });
  el.addEventListener('mouseleave', clearEdgeHighlight);
  el.addEventListener('click', e => {
    if (e.target.closest('.node-actions')) return;
    if (state.mode === 'edit') {
      if (state.linkSource !== null) finishLink(node.id);
      else if (isMobileViewport()) openNodeEditor(node.id);
      else {
        selectEditNode(node.id);
        if (!e.target.closest('.node-explanation-wrap')) textEl.focus();
      }
    } else if (state.mode === 'markKnown') {
      if (nodeStatus(node.id) === 'locked') {
        const markAncestors = id => {
          for (const pid of prereqsOf(id)) {
            const p = state.nodes.get(pid);
            if (p && !p.done) {
              p.done = true;
              markAncestors(pid);
            }
          }
        };
        markAncestors(node.id);
        node.done = true;
      } else {
        node.done = !node.done;
        if (!node.done) cascadeUncomplete(node.id);
      }
      updateAllStatuses();
      autoSaveProgress();
    } else if (nodeStatus(node.id) !== 'locked') {
      if (node._sessionTxt) continueViewer(node.id);
      else if (node._builtinLesson && typeof openBuiltinNodeLesson === 'function') void openBuiltinNodeLesson(node);
      else openLearnModal(node.id);
    } else {
      if (typeof nudgeModeButton === 'function') nudgeModeButton();
      showToast('Complete its prerequisites first, or switch to Mark known to skip ahead.', 4500, {
        actionLabel: 'Mark known',
        onAction: () => { if (typeof setMode === 'function') setMode('markKnown'); },
      });
    }
  });
  // Keyboard equivalent of clicking the card (only when the card itself has focus).
  el.addEventListener('keydown', e => {
    if (e.target !== el || (e.key !== 'Enter' && e.key !== ' ')) return;
    e.preventDefault();
    el.click();
  });

  node.el = el;
  refreshNodeLessonIndicator(node);
  refreshTag(el, node);
  parent.appendChild(el);
}

// Keep lesson availability separate from prerequisite/completion status.
function refreshNodeLessonIndicator(node) {
  const badge = node.el?.querySelector('.node-badge');
  const hasLesson = !!(node._sessionTxt?.trim() || node._builtinLesson);
  node.el?.classList.toggle('node-has-lesson', hasLesson);
  if (!badge) return;
  badge.querySelector('.node-lesson-indicator')?.remove();
  if (!hasLesson) return;
  const indicator = document.createElement('span');
  indicator.className = 'node-lesson-indicator';
  indicator.textContent = '▤';
  indicator.setAttribute('role', 'img');
  uiAttr(indicator, 'title', 'Lesson available');
  uiAttr(indicator, 'aria-label', 'Lesson available');
  badge.appendChild(indicator);
}

function refreshTag(el, node) {
  let tag = el.querySelector('.node-tag');
  if (node.optional) {
    if (!tag) {
      tag = document.createElement('div');
      tag.className = 'node-tag';
      el.querySelector('.node-inner').appendChild(tag);
    }
    uiText(tag, 'Optional');
  } else if (tag) {
    tag.remove();
  }
}

/* ═══════════════════════════════════════════════════════════
   COMPLETION
═══════════════════════════════════════════════════════════ */
function cascadeUncomplete(id) {
  dependentsOf(id).forEach(dep => {
    const d = state.nodes.get(dep);
    if (d?.done) { d.done = false; cascadeUncomplete(dep); }
  });
}

/* ═══════════════════════════════════════════════════════════
   LINKING
═══════════════════════════════════════════════════════════ */
function startLink(sourceId) {
  cancelLink();
  state.linkSource = sourceId;
  selectEditNode(sourceId);
  const srcEl = state.nodes.get(sourceId)?.el;
  srcEl?.classList.add('link-source');
  srcEl?.querySelector('.node-link-btn')?.classList.add('active');
  prereqsOf(sourceId).forEach(pid => state.nodes.get(pid)?.el?.classList.add('link-existing'));
  document.body.classList.add('linking-mode');
  if (typeof updateModeStatusBar === 'function') updateModeStatusBar();
}

function finishLink(targetId) {
  const src = state.linkSource;
  if (src === null) return;
  if (src === targetId) { cancelLink(); return; }

  // src = dependent, targetId = prereq → edge goes prereq→dependent
  const from = targetId, to = src;

  if (hasEdge(from, to)) {
    removeEdge(from, to);
    renderEdges();
    cancelLink();
    layout();
    updateAllStatuses();
    return;
  }
  if (wouldCycle(from, to)) {
    showToast("That link would create a loop — a topic can't depend, even indirectly, on something that depends on it.");
    cancelLink();
    return;
  }

  addEdge(from, to);
  layout();
  updateAllStatuses();
  cancelLink();
}

function cancelLink() {
  if (state.linkSource !== null) {
    const srcEl = state.nodes.get(state.linkSource)?.el;
    srcEl?.classList.remove('link-source');
    srcEl?.querySelector('.node-link-btn')?.classList.remove('active');
    state.linkSource = null;
  }
  document.querySelectorAll('.node.link-existing').forEach(el => el.classList.remove('link-existing'));
  document.body.classList.remove('linking-mode');
  if (typeof updateModeStatusBar === 'function') updateModeStatusBar();
}

// Would adding from→to create a cycle? Only if `from` is already reachable from `to`.
function wouldCycle(from, to) {
  const visited = new Set(), stack = [to];
  while (stack.length) {
    const cur = stack.pop();
    if (cur === from) return true;
    if (visited.has(cur)) continue;
    visited.add(cur);
    dependentsOf(cur).forEach(d => stack.push(d));
  }
  return false;
}

/* ═══════════════════════════════════════════════════════════
   TRANSITIVE REDUCTION
   An edge A→C is redundant if C is already reachable from A through
   another path (e.g. A→B→C); removing it loses no information.
═══════════════════════════════════════════════════════════ */
function pruneRedundantEdges() {
  const redundant = [];
  forEachEdge((from, to) => {
    // Search from `from`'s *other* neighbours; reaching `to` means the direct edge is implied.
    const seen = new Set(), queue = [];
    state.dependents.get(from)?.forEach(nb => { if (nb !== to) { seen.add(nb); queue.push(nb); } });
    for (let i = 0; i < queue.length; i++) {
      const cur = queue[i];
      if (cur === to) { redundant.push([from, to]); return; }
      state.dependents.get(cur)?.forEach(nb => { if (!seen.has(nb)) { seen.add(nb); queue.push(nb); } });
    }
  });
  if (!redundant.length) return false;
  redundant.forEach(([f, t]) => removeEdge(f, t));
  return true;
}

function removeRedundantEdges() {
  if (!pruneRedundantEdges()) return;
  layout();
  updateAllStatuses();
}

/* ═══════════════════════════════════════════════════════════
   ADD / DELETE
═══════════════════════════════════════════════════════════ */
function doAddNode() {
  const id   = state.nextId++;
  const slug = typeof uniqueNodeSlug === 'function' ? uniqueNodeSlug(`node_${id}`) : `node_${id}`;
  const node = { id, slug, label:'', explanation:'', optional:false, done:false, depth:0, x:0, y:0, el:null };
  state.nodes.set(id, node);
  buildEl(node);
  layout();
  updateAllStatuses();
  if (isMobileViewport()) {
    const scale = state.viewport.scale;
    state.viewport.x = window.innerWidth / 2 - (node.x + nodeW() / 2) * scale;
    state.viewport.y = canvas.getBoundingClientRect().height / 2 - (node.y + nodeH(node) / 2) * scale;
    applyTransform(false);
    openNodeEditor(id);
  } else {
    selectEditNode(id);
    setTimeout(() => node.el?.querySelector('.node-text')?.focus(), 40);
  }
  return node;
}

function deleteNode(id) {
  removeEdgesOf(id);
  state.nodes.get(id)?.el?.remove();
  state.nodes.delete(id);
  if (state.linkSource === id) cancelLink();
  layout();
  updateAllStatuses();
}

/* Clears a node's stored lesson and everything tied to it — answers, scroll
   position, notes, and the done flag. Closes the viewer if it's showing this node. */
function deleteNodeTxt(id) {
  const node = state.nodes.get(id);
  if (!node) return;
  if (!node._sessionTxt && !node._builtinLesson) {
    showToast('This topic has no TXT to delete.', 3000);
    return;
  }
  delete node._sessionTxt;
  delete node._builtinLesson;
  delete node._sessionAnswers;
  delete node._bonusAnswers;
  delete node._scrollTop;
  delete node._notes;
  delete node._drawing;
  if (node.done) { node.done = false; cascadeUncomplete(id); }
  if (viewer.nodeId === id) { closeViewer(); viewer.nodeId = null; }
  refreshNodeLessonIndicator(node);
  updateAllStatuses();
  autoSaveProgress();
  showToast(`TXT and lesson progress cleared for "${node.label || 'Untitled topic'}".`, 3500);
}

/* ═══════════════════════════════════════════════════════════
   EDIT SELECTION & TOUCH ACTION-ROW CLEANUP — clicking outside a selected
   node, or pressing Escape, closes its inline edit tray cleanly.
═══════════════════════════════════════════════════════════ */
document.addEventListener('click', e => {
  if (!e.target.closest('.node.actions-open')) {
    document.querySelectorAll('.node.actions-open').forEach(el => el.classList.remove('actions-open'));
  }
  if (state.mode === 'edit' && state.linkSource === null && !e.target.closest('.node') && !e.target.closest('#toolbar') && !e.target.closest('#mode-status-bar')) {
    selectEditNode(null);
  }
});
onEscape(10, () => {
  const open = document.querySelectorAll('.node.actions-open');
  open.forEach(el => el.classList.remove('actions-open'));
  const selected = document.querySelectorAll('.node.editing-selected');
  if (selected.length) selectEditNode(null);
  return open.length > 0 || selected.length > 0;
});
