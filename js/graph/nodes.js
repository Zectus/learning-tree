/* ═══════════════════════════════════════════════════════════
   nodes.js — node DOM construction, the linking gesture, and add/delete.
   Edit controls live in the Topic Inspector (node-editor.js) so node cards
   stay clean and compact at every zoom level. Depends on state.js and layout.js.
═══════════════════════════════════════════════════════════ */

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

  inner.append(badge, textEl);
  el.appendChild(inner);

  // A label is a single plain-text line: no pasted markup, no line breaks.
  textEl.addEventListener('input', () => {
    node.label = textEl.textContent;
    if (typeof mobileEditId !== 'undefined' && mobileEditId === node.id) {
      const nameInput = document.getElementById('node-editor-name');
      if (nameInput && nameInput.value !== node.label) nameInput.value = node.label;
    }
    if (node.h && measureNodeHeight(node) !== node.h) layout();
    updateAllStatuses();
    if (state.linkSource === node.id && typeof updateModeStatusBar === 'function') updateModeStatusBar();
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
    if (e.key === 'Escape') { textEl.blur(); }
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
    if (state.mode === 'edit') {
      if (state.linkSource !== null) finishLink(node.id);
      else openNodeEditor(node.id);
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
      openTopic(node);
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

// Opens a topic's lesson, or the window for getting one written.
function openTopic(node) {
  if (node._sessionTxt) continueViewer(node.id);
  else if (node._builtinLesson) void openBuiltinNodeLesson(node);
  else if (node._lessonPending) openPendingLesson(node);
  else openLearnModal(node.id);
}

// Keep lesson availability separate from prerequisite/completion status.
function refreshNodeLessonIndicator(node) {
  const badge = node.el?.querySelector('.node-badge');
  const hasLesson = !!(node._sessionTxt?.trim() || node._builtinLesson || node._lessonPending);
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
function syncLinkButtonUI() {
  const btn = document.getElementById('node-editor-link-btn');
  if (!btn) return;
  const active = state.linkSource !== null && typeof mobileEditId !== 'undefined' && state.linkSource === mobileEditId;
  btn.classList.toggle('active', active);
  const label = btn.querySelector('span');
  if (label) uiText(label, active ? 'Stop linking' : 'Link on canvas');
}

function startLink(sourceId) {
  cancelLink();
  state.linkSource = sourceId;
  selectEditNode(sourceId);
  const srcEl = state.nodes.get(sourceId)?.el;
  srcEl?.classList.add('link-source');
  prereqsOf(sourceId).forEach(pid => state.nodes.get(pid)?.el?.classList.add('link-existing'));
  document.body.classList.add('linking-mode');
  syncLinkButtonUI();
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
    if (typeof renderNodeEditorLinks === 'function' && typeof mobileEditId !== 'undefined' && mobileEditId === src) renderNodeEditorLinks();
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
  if (typeof renderNodeEditorLinks === 'function' && typeof mobileEditId !== 'undefined' && mobileEditId === src) renderNodeEditorLinks();
}

function cancelLink() {
  if (state.linkSource !== null) {
    const srcEl = state.nodes.get(state.linkSource)?.el;
    srcEl?.classList.remove('link-source');
    state.linkSource = null;
  }
  document.querySelectorAll('.node.link-existing').forEach(el => el.classList.remove('link-existing'));
  document.body.classList.remove('linking-mode');
  syncLinkButtonUI();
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
    openNodeEditor(id);
    setTimeout(() => document.getElementById('node-editor-name')?.focus(), 40);
  }
  return node;
}

function deleteNode(id) {
  if (state.nodes.has(id)) forgetNodeProgress(state.nodes.get(id));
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
  if (!node._sessionTxt?.trim() && !node._builtinLesson && !node._lessonPending) {
    showToast('This topic has no TXT to delete.', 3000);
    return;
  }
  delete node._sessionTxt;
  delete node._builtinLesson;
  delete node._lessonPending;
  delete node._sessionAnswers;
  delete node._bonusAnswers;
  delete node._scrollTop;
  delete node._notes;
  delete node._drawing;
  if (node.done) { node.done = false; cascadeUncomplete(id); }
  if (viewer.nodeId === id) { closeViewer(); viewer.nodeId = null; }
  refreshNodeLessonIndicator(node);
  if (typeof mobileEditId !== 'undefined' && mobileEditId === id) {
    const clearBtn = document.getElementById('node-editor-delete-lesson');
    if (clearBtn) clearBtn.disabled = true;
  }
  updateAllStatuses();
  autoSaveProgress();
  showToast(`TXT and lesson progress cleared for "${node.label || t('Untitled topic')}".`, 3500);
}

/* ═══════════════════════════════════════════════════════════
   EDIT SELECTION CLEANUP — clicking empty canvas on desktop closes the
   non-blocking Topic Inspector cleanly.
═══════════════════════════════════════════════════════════ */
document.addEventListener('click', e => {
  if (state.mode === 'edit' && !isMobileViewport() && state.linkSource === null
    && !e.target.closest('.node')
    && !e.target.closest('#node-editor-shell')
    && !e.target.closest('#toolbar')
    && !e.target.closest('#mode-status-bar')
    && !e.target.closest('#toast-host')) {
    if (typeof closeNodeEditor === 'function') closeNodeEditor();
    else selectEditNode(null);
  }
});
