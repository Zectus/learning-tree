/* tutorial.js — a tour of REAL controls with a disposable in-memory tree.
   The user's DOM nodes, lesson, explorer state, viewport and tree objects are
   put aside intact. Persistence/auth hooks defer changes while
   state.tutorialActive is true. */
(function () {
  const KEY = 'tree-tutorial-seen';
  const $ = id => document.getElementById(id);
  const layer = $('tutorial-layer'), card = $('tutorial-card'), replay = $('menu-tutorial');
  const next = $('tutorial-next'), back = $('tutorial-back');
  const demoLesson = `=== SECTION 1: A small first step ===
A prerequisite is something you learn before a topic that builds on it. Follow the arrows from foundations to more advanced ideas.

[QUESTION 1]
What should you learn before a topic that builds on it?
(A) Its prerequisites
(B) An unrelated topic
(C) Only the most advanced topic
[ANSWER: A]
[/QUESTION]

=== SECTION 2: Keep going ===
Your answer is saved with this topic. Answering every regular question completes the topic, even if some answers were wrong. Bonus practice is optional.
`;
  const demoPromptEn = `TUTORIAL DEMO PROMPT (short on purpose so any AI replies in seconds).
Output ONLY this tiny plain-text lesson, with no commentary:

=== SECTION 1: Quick demo ===
Prerequisites come before topics that build on them. Follow the arrows from left to right.

[QUESTION 1]
[ANSWER: A]
What should you learn before a topic that builds on it?
(A) Its prerequisites
(B) An unrelated topic
[/QUESTION]`;
  const demoPromptEs = `PROMPT DE DEMOSTRACIÓN DEL TUTORIAL (breve a propósito para que cualquier IA responda en segundos).
Devuelve SOLO esta breve lección en texto plano, sin comentarios:

=== SECTION 1: Demostración rápida ===
Los requisitos previos van antes de los temas que se apoyan en ellos. Sigue las flechas de izquierda a derecha.

[QUESTION 1]
[ANSWER: A]
¿Qué debes aprender antes de un tema que depende de él?
(A) Sus requisitos previos
(B) Un tema sin relación
[/QUESTION]`;
  const demoTree = { topic: 'Tutorial sample', language: 'English', nodes: [
    { id: 'foundations', label: 'Foundations', done: true, explanation: 'The starting ideas.' },
    { id: 'next', label: 'Your next topic', requires: ['foundations'], explanation: 'Build on the foundations.' },
    { id: 'advanced', label: 'The next unlock', requires: ['next'] }
  ] };
  const menu = id => setMenuOpen($(id), true);
  const nodeSelector = '#world .node[data-id="2"]';
  const lessonImportButtons = '#btn-paste-single-lesson, #modal-backdrop .single-upload-btn';

  const steps = [
    {
      name: 'How a learning tree works',
      title: 'How a learning tree works',
      text: 'Topics build on their prerequisites. Green is complete, blue is ready to learn, and faded topics unlock next. Click the blue topic to open it.',
      mobileText: 'Topics build on their prerequisites. Green is done, blue is ready, and faded topics unlock next. Tap the blue topic.',
      target: '#canvas',
      allow: '#canvas',
      advance: nodeSelector,
      map: true,
      nextLabel: 'Open topic →'
    },
    {
      name: 'Generate a lesson',
      title: 'Generate a lesson with any AI',
      text: 'Normally you copy this prompt into any AI chat and bring the .txt back here (this demo uses a tiny sample prompt). No need to leave the tour—click Try sample lesson below.',
      mobileText: 'Normally you copy this prompt into an AI chat and bring the .txt back. No need now—tap Try sample lesson below.',
      phase: 'learn',
      target: '#modal-backdrop .modal-shell',
      allow: `#node-language-input, #btn-copy-prompt, #single-prompt-details, #prompt-box, ${lessonImportButtons}, #single-lesson-manual, #single-lesson-input, #btn-open-single-lesson`,
      advance: lessonImportButtons,
      substitute: true,
      nextLabel: 'Try sample lesson →'
    },
    {
      name: 'Read and answer',
      title: 'Read, answer, and take notes',
      text: 'Answer questions to complete a topic—progress saves as you go, and Notes lets you write or sketch beside the lesson. Try answering Question 1, then click See toolbar.',
      mobileText: 'Tap an answer to try the quiz—progress saves as you go, and Notes lets you write or sketch beside it.',
      phase: 'lesson',
      target: '#sv-window, #sv-notes-panel.open',
      allow: '#sv-body, #btn-toggle-notes, #sv-notes-panel, #sv-notes-ta, #sv-notes-tabs, #sv-notes-drawing',
      nextLabel: 'See toolbar →'
    },
    {
      name: 'Your toolbar',
      title: 'Everything lives on the toolbar',
      text: 'Mode switches Browse / Mark known / Edit, Tree creates or imports custom trees, Account handles sync & settings, and Explore opens ready-made math trees. Click Explore next.',
      mobileText: 'Use the top bar for Mode, Explore (ready-made trees), My Trees, Tree (new / import), and Account. Tap Explore next.',
      phase: 'toolbar',
      target: '#toolbar, .dropdown-menu.open',
      allow: '#btn-mode, #mode-menu, #mode-menu .dropdown-item, #btn-explore, #btn-tree-menu, #btn-account-menu',
      advance: '#btn-explore',
      substitute: true,
      nextLabel: 'Open Explore →'
    },
    {
      name: 'Explore trees',
      title: 'Explore trees & study tracks',
      text: 'Pick a branch or Study Track on the left, filter by difficulty, or click any card to inspect preparation links. Click My Trees in the top-right next.',
      mobileText: 'Pick a branch or Study Track, or tap any card to see preparation links. Tap My Trees in the top-right next.',
      phase: 'explorer',
      target: '#explorer-shell',
      allow: '#explorer-rail button, #explorer-nodes .explorer-node, #explorer-search, #explorer-results button, #explorer-stage, #explorer-mode-neighbors, #explorer-mode-path, #explorer-back-branch, #explorer-collections, #explorer-open-math, #explorer-library',
      advance: '#explorer-library',
      substitute: true,
      dockBottom: true,
      nextLabel: 'Open My Trees →'
    },
    {
      name: 'Save and sync',
      title: 'Save, build & sync',
      text: 'My Trees holds your saved trees and study tracks (edits to saved trees sync automatically). Use Tree → New tree for any subject or file, and Account to sync across devices or replay this tour.',
      mobileText: 'My Trees holds your trees and study tracks. Use Tree → New tree for any subject, and Account to sync or replay this tour.',
      phase: 'library',
      target: '#library-modal-shell',
      allow: '#btn-save-current-tree, #library-grid .lc-actions .btn'
    }
  ];

  let index = 0, saved = null, inert = [], busy = false, frame = null, advanceTimer = null, demoAnswer = null, runId = 0;
  const targetElement = () => document.querySelector(steps[index].target);
  const treeKeys = ['nodes', 'edges', 'prereqs', 'dependents', 'nextId', 'viewport', 'drag', 'mode', 'linkSource', 'language', 'topic', 'treeId', 'libraryId', 'collectionId', 'builtinId', 'builtinLocale', 'builtinVersion', 'builtinBaseKey'];
  let seen = false;
  try { seen = localStorage.getItem(KEY) === '1'; } catch {}
  replay.hidden = !seen;

  const stash = el => { const fragment = document.createDocumentFragment(); while (el && el.firstChild) fragment.appendChild(el.firstChild); return fragment; };
  function clearInert() { inert.forEach(el => el.removeAttribute('inert')); inert = []; }
  function protectPage() {
    clearInert();
    const step = steps[index];
    const selectProxies = step.allow ? [...document.querySelectorAll(step.allow)].filter(n => n.tagName === 'SELECT' && n.id).map(n => `.app-select-trigger[data-select-for="${n.id}"]`).join(',') : '';
    const roots = [layer, ...document.querySelectorAll([step.target, step.allow, selectProxies, '#app-dialog-backdrop.open', '#app-select-menu.open', step.edit && isMobileViewport() ? '#node-editor-backdrop' : ''].filter(Boolean).join(','))];
    function visit(el) {
      if (el.tagName === 'SCRIPT' || roots.some(root => root === el || root.contains(el))) return;
      if (roots.some(root => el.contains(root))) [...el.children].forEach(visit);
      else if (!el.hasAttribute('inert')) { el.setAttribute('inert', ''); inert.push(el); }
    }
    [...document.body.children].forEach(visit);
  }
  function prepareSample() {
    loadFromJSON({ ...demoTree, topic:t(demoTree.topic), language:uiLanguage==='es'?'Español':'English', nodes:demoTree.nodes.map(node=>({...node,label:t(node.label),explanation:node.explanation?t(node.explanation):undefined})) });
    if (isMobileViewport()) return; // Use the same readable, pannable tree view as the app.
    // Demo nodes use the real layout. Center them in the space above the card.
    const width = window.innerWidth, height = window.innerHeight - card.getBoundingClientRect().height - 110;
    const bounds = [...state.nodes.values()];
    const right = Math.max(...bounds.map(n => n.x + nodeW()));
    const top = Math.min(...bounds.map(n => n.y));
    const bottom = Math.max(...bounds.map(n => n.y + nodeH(n)));
    const scale = Math.min(1, (width - 32) / right, Math.max(80, height) / (bottom - top));
    state.viewport = { x: (width - right * scale) / 2, y: 100 + (Math.max(80, height) - (bottom - top) * scale) / 2 - top * scale, scale };
    applyTransform(false);
  }
  function resetPanels() {
    closeNodeEditor();
    closeAllDropdowns();
    if (typeof closeAppDialog === 'function') closeAppDialog();
    if (typeof closeAppSelectMenu === 'function') closeAppSelectMenu(false);
    document.querySelectorAll('.modal-backdrop').forEach(el => el.classList.remove('open'));
    if ($('explorer-results')) $('explorer-results').hidden = true;
    closeModal(); closeViewer();
    $('sv-notes-panel').classList.remove('open'); $('btn-toggle-notes').classList.remove('active');
    cancelLink(); setMode('browse');
  }
  function setDockedMode(docked) {
    if (docked && !isMobileViewport()) {
      document.body.classList.add('tutorial-docked');
      card.style.cssText = '';
      const h = card.getBoundingClientRect().height;
      document.body.style.setProperty('--tutorial-dock-h', Math.ceil(Math.max(80, h) + 24) + 'px');
    } else {
      document.body.classList.remove('tutorial-docked');
      document.body.style.removeProperty('--tutorial-dock-h');
    }
  }
  function enterStep(step, resetSample) {
    resetPanels(); setNotesMode(false);
    setDockedMode(!!step.dockBottom);
    if (resetSample || !state.nodes.has(2)) prepareSample();
    const phase = step.phase;
    if (phase === 'learn') {
      openLearnModal(2);
      $('prompt-box').value = uiLanguage === 'es' ? demoPromptEs : demoPromptEn;
    }
    if (phase === 'lesson') {
      if (demoAnswer) state.nodes.get(2)._sessionAnswers = { 1: demoAnswer };
      openViewer(t(demoLesson), 2);
    }
    if (phase === 'explorer') {
      mathAtlas.miniId = null;
      mathAtlas.branchId = 'math_algebra_and_functions';
      mathAtlas.selectedId = null;
      mathAtlas.subFocusId = null;
      mathAtlas.mode = 'branch';
      mathAtlas.stage = '';
      if ($('explorer-search')) $('explorer-search').value = '';
      if ($('explorer-stage')) $('explorer-stage').value = '';
      openMathAtlas();
    }
    if (phase === 'library') {
      state.nodes.get(2)._sessionTxt = t(demoLesson);
      $('library-modal-backdrop').classList.add('open');
      renderLibraryGrid();
    }
    // The tour exposes real dialog controls alongside its coachmark.
    document.querySelectorAll('[aria-modal="true"]').forEach(el => el.setAttribute('aria-modal', 'false'));
  }
  function placeCard(target, r) {
    card.style.cssText = '';
    if (isMobileViewport()) {
      setDockedMode(false);
      const inset = parseFloat(document.documentElement.style.getPropertyValue('--mobile-keyboard-inset')) || 0;
      const height = Math.ceil(card.getBoundingClientRect().height + inset);
      document.body.style.setProperty('--tutorial-height', height + 'px');
      return;
    }
    document.body.style.removeProperty('--tutorial-height');
    if (steps[index].dockBottom) {
      setDockedMode(true);
      return;
    }
    setDockedMode(false);
    const width = window.innerWidth, height = window.innerHeight, margin = 12, gap = 12;
    // Freeze the measured width before switching from right/bottom anchors to
    // left/top; mobile's width:auto would otherwise grow to its content width.
    card.style.width = Math.min(card.getBoundingClientRect().width, width - margin * 2) + 'px';
    const panel = target.closest('.modal-shell, #sv-window, #sv-notes-panel, .dropdown-menu');
    const pr = panel ? panel.getBoundingClientRect() : null;
    const obstacle = pr ? {
      left: Math.min(pr.left, r.left),
      top: Math.min(pr.top, r.top),
      right: Math.max(pr.right, r.right),
      bottom: Math.max(pr.bottom, r.bottom),
    } : r;
    const overlap = (a, b) => Math.max(0, Math.min(a.right, b.right) - Math.max(a.left, b.left)) * Math.max(0, Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top));
    const clamp = (v, low, high) => Math.max(low, Math.min(v, Math.max(low, high)));
    // A narrower hint can fit beside a full-size dialog on a laptop.
    const sideSpace = Math.max(obstacle.left - margin - gap, width - obstacle.right - margin - gap);
    if (panel && sideSpace >= 280) {
      card.style.width = Math.min(card.getBoundingClientRect().width, sideSpace) + 'px';
      card.style.maxHeight = (height - margin * 2) + 'px';
    }
    function candidates(bounds) {
      const c = card.getBoundingClientRect(), w = c.width, h = c.height;
      const x = clamp((bounds.left + bounds.right - w) / 2, margin, width - w - margin);
      const y = clamp(bounds.top, margin, height - h - margin);
      return [
        [bounds.right + gap, y], [bounds.left - gap - w, y],
        [x, bounds.bottom + gap], [x, bounds.top - gap - h],
        [width - w - margin, height - h - margin], [margin, height - h - margin],
        [width - w - margin, margin], [margin, margin]
      ].map(([left, top]) => ({left, top, right: left + w, bottom: top + h}));
    }
    const fits = c => c.left >= margin && c.top >= margin && c.right <= width - margin + 1 && c.bottom <= height - margin + 1;
    const clear = bounds => candidates(bounds).find(c => fits(c) && !overlap(c, bounds));
    let chosen = clear(obstacle);
    if (!chosen) {
      card.style.maxHeight = '';
      chosen = clear(obstacle);
    }
    // If a modal or viewer leaves no unobstructed side/vertical room, dock the
    // card as a slim bottom bar and lift the modal above it so nothing is covered.
    if (!chosen && panel) {
      setDockedMode(true);
      return;
    }
    if (!chosen) chosen = clear(r) || clear(target.getBoundingClientRect());
    if (!chosen) {
      const controls = steps[index].allow ? [...document.querySelectorAll(steps[index].allow)].filter(el => el.getClientRects().length).map(el => el.getBoundingClientRect()) : [];
      chosen = candidates(r).filter(fits).sort((a, b) => {
        const score = c => overlap(c, r) + controls.reduce((sum, rect) => sum + overlap(c, rect) * 4, 0);
        return score(a) - score(b);
      })[0];
    }
    if (!chosen) chosen = { left: margin, top: margin };
    card.style.left = chosen.left + 'px'; card.style.top = chosen.top + 'px';
    card.style.right = 'auto'; card.style.bottom = 'auto';
  }
  function position() {
    if (!state.tutorialActive) return;
    const target = targetElement();
    if (!target) return;
    const targets = steps[index].edit ? [target] : [...document.querySelectorAll(steps[index].target)].filter(el => el.getClientRects().length);
    const rects = (targets.length ? targets : [target]).map(el => el.getBoundingClientRect());
    const r = { left: Math.min(...rects.map(r => r.left)), top: Math.min(...rects.map(r => r.top)),
      right: Math.max(...rects.map(r => r.right)), bottom: Math.max(...rects.map(r => r.bottom)) };
    placeCard(target, r);
    // Each target gets its own hole and border. Never illuminate the space
    // between a tab and its panel (which includes the other tab).
    document.querySelectorAll('.tutorial-extra-spotlight').forEach(el => el.remove());
    (targets.length ? targets : [target]).forEach((element, i) => {
      const bounds = element.getBoundingClientRect();
      const padding = element.id === 'tree-mode-tab-file' ? 0 : 6;
      let left = Math.max(6, bounds.left - padding), top = Math.max(6, bounds.top - padding);
      let right = Math.min(window.innerWidth - 6, bounds.right + padding), bottom = Math.min(window.innerHeight - 6, bounds.bottom + padding);
      if (isMobileViewport() || document.body.classList.contains('tutorial-docked')) bottom = Math.min(bottom, card.getBoundingClientRect().top - 6);
      for (let parent = element.parentElement; parent && parent !== document.body; parent = parent.parentElement) {
        if (['auto', 'scroll'].includes(getComputedStyle(parent).overflowY)) {
          const pr = parent.getBoundingClientRect(); top = Math.max(top, pr.top); bottom = Math.min(bottom, pr.bottom);
        }
      }
      if (steps[index].map) { left = 8; top = 110; right = window.innerWidth - 8; }
      for (const id of ['tutorial-hole', 'tutorial-ring']) {
        const base = $(id), rect = i ? base.cloneNode(false) : base;
        if (i) { rect.id = id + '-' + i; rect.classList.add('tutorial-extra-spotlight'); base.parentElement.appendChild(rect); }
        rect.setAttribute('x', left); rect.setAttribute('y', top);
        rect.setAttribute('width', Math.max(0, right - left)); rect.setAttribute('height', Math.max(0, bottom - top));
      }
    });
  }
  function schedulePosition() {
    if (!state.tutorialActive || frame !== null) return;
    frame = requestAnimationFrame(() => { frame = null; position(); });
  }
  function go(i) {
    if (!state.tutorialActive) return;
    clearTimeout(advanceTimer); clearInert();
    if (steps[index].phase === 'lesson') demoAnswer = state.nodes.get(2)?._sessionAnswers?.[1] || null;
    const resetSample = !saved || i !== index + 1;
    index = i;
    uiText($('tutorial-title'), steps[i].title);
    uiText($('tutorial-intro'), isMobileViewport() && steps[i].mobileText ? steps[i].mobileText : steps[i].text);
    uiText($('tutorial-skip'), isMobileViewport() ? 'Skip ✕' : 'Skip tutorial ✕');
    uiText($('tutorial-count'), `${i + 1} / ${steps.length}`);
    back.disabled = i === 0;
    uiText(next, i === steps.length - 1 ? 'Finish ✓' : steps[i].nextLabel || (isMobileViewport() ? 'Next →' : steps[i].show || steps[i].advance ? 'Show me →' : 'Next →'));
    position(); enterStep(steps[i], resetSample); protectPage();
    const target = document.querySelector(steps[i].target);
    if (target?.closest('.modal-body, #sv-body')) target.scrollIntoView?.({ block: 'nearest' });
    card.focus({ preventScroll: true }); position(); schedulePosition();
  }
  function openTutorial() {
    if (state.tutorialActive) return;
    runId++;
    // Finish an already-scheduled save of the real lesson before swapping it.
    if (notesSaveTimer || scrollSaveTimer) autoSaveProgress();
    clearTimeout(notesSaveTimer); clearTimeout(scrollSaveTimer);
    notesSaveTimer = scrollSaveTimer = null;
    // Snapshot live elements instead of serializing/reloading: listeners, notes,
    // quiz state, unsaved edits, explorer state, and node identity survive replay unchanged.
    saved = {
      tree: Object.fromEntries(treeKeys.map(key => [key, state[key]])),
      viewer: { ...viewer }, library: libraryCache, edges: new Map(edgeEls),
      modalNode: _modalNodeId, positioned: svUserPositioned, scroll: $('sv-body').scrollTop,
      editorNode: mobileEditId,
      editorPrerequisitesOpen: editorPrerequisites.open,
      mathAtlas: typeof mathAtlas !== 'undefined' ? { ...mathAtlas } : null,
      explorerViewport: typeof explorerViewport !== 'undefined' ? { ...explorerViewport } : null,
      mathBuilderSelection: typeof mathBuilderSelection !== 'undefined' ? mathBuilderSelection : null,
      url: location.href,
      dark: document.documentElement.classList.contains('dark'),
      uiLanguage, drawingTool, drawingGesture, notesOffset: { ...notesOffset },
      attrs: [...document.body.querySelectorAll('*'), document.body].map(el => ({ el,
        className: el.getAttribute('class'), style: el.getAttribute('style'), aria: el.getAttribute('aria-modal'),
        hidden: el.hidden, open: el.open, selected: el.getAttribute('aria-selected'), pressed: el.getAttribute('aria-pressed'), disabled: el.disabled, uiSource: el.getAttribute('data-ui-text'), uiAttrs: el.getAttribute('data-ui-attrs'),
        value: 'value' in el && !['file', 'password'].includes(el.type) ? el.value : undefined,
        checked: 'checked' in el ? el.checked : undefined,
        text: ['library-modal-meta', 'tree-modal-meta', 'modal-title', 'modal-meta', 'prompt-box', 'sv-topic', 'sv-score', 'explorer-count', 'explorer-math-card-count'].includes(el.id) ? el.textContent : undefined
      }))
    };
    saved.world = stash(world); saved.svg = stash(svgWorld); saved.body = stash($('sv-body')); saved.checkpoints = stash($('sv-progress-checkpoints')); saved.libraryDOM = stash($('library-grid')); saved.drawingDOM = stash(drawingPad); saved.editorLinks = stash($('node-editor-links'));
    saved.explorerRail = stash($('explorer-rail')); saved.explorerGraphBar = stash($('explorer-graph-bar')); saved.explorerEdges = stash($('explorer-edges')); saved.explorerNodes = stash($('explorer-nodes')); saved.explorerDetail = stash($('explorer-detail')); saved.explorerResults = stash($('explorer-results')); saved.explorerMiniGrid = stash($('explorer-mini-picker-grid'));
    drawingGesture = null; Object.assign(notesOffset, { x: 0, y: 0 });
    edgeEls.clear(); libraryCache = {};
    for (const key of ['nodes', 'prereqs', 'dependents']) state[key] = new Map();
    state.edges = new Set(); state.viewport = { ...state.viewport }; state.drag = { ...state.drag, active: false };
    state.tutorialActive = true; document.body.classList.add('tutorial-active');
    layer.hidden = false; demoAnswer = null; busy = false;
    go(0);
  }
  function endTutorial() {
    if (!state.tutorialActive) return;
    runId++;
    clearTimeout(advanceTimer); clearTimeout(notesSaveTimer); clearTimeout(scrollSaveTimer); clearTimeout(transformTimer);
    notesSaveTimer = scrollSaveTimer = null;
    clearInert(); resetPanels(); setDockedMode(false);
    document.body.style.removeProperty('--tutorial-height');
    const pendingAuth = state.tutorialPendingAuth;
    const refreshProgress = state.tutorialRefreshProgress, refreshLibrary = state.tutorialRefreshLibrary;
    delete state.tutorialPendingAuth; delete state.tutorialRefreshProgress; delete state.tutorialRefreshLibrary;
    world.replaceChildren(saved.world); svgWorld.replaceChildren(saved.svg);
    $('sv-body').replaceChildren(saved.body); $('sv-progress-checkpoints').replaceChildren(saved.checkpoints);
    $('library-grid').replaceChildren(saved.libraryDOM); drawingPad.replaceChildren(saved.drawingDOM);
    $('node-editor-links').replaceChildren(saved.editorLinks);
    if ($('explorer-rail')) $('explorer-rail').replaceChildren(saved.explorerRail);
    if ($('explorer-graph-bar')) $('explorer-graph-bar').replaceChildren(saved.explorerGraphBar);
    if ($('explorer-edges')) $('explorer-edges').replaceChildren(saved.explorerEdges);
    if ($('explorer-nodes')) $('explorer-nodes').replaceChildren(saved.explorerNodes);
    if ($('explorer-detail')) $('explorer-detail').replaceChildren(saved.explorerDetail);
    if ($('explorer-results')) $('explorer-results').replaceChildren(saved.explorerResults);
    if ($('explorer-mini-picker-grid')) $('explorer-mini-picker-grid').replaceChildren(saved.explorerMiniGrid);
    if (saved.mathAtlas && typeof mathAtlas !== 'undefined') Object.assign(mathAtlas, saved.mathAtlas);
    if (saved.explorerViewport && typeof explorerViewport !== 'undefined') Object.assign(explorerViewport, saved.explorerViewport);
    if (typeof mathBuilderSelection !== 'undefined') mathBuilderSelection = saved.mathBuilderSelection;
    if (saved.url && location.href !== saved.url) {
      try { history.replaceState(history.state, '', saved.url); } catch {}
    }
    drawingTool = saved.drawingTool; drawingGesture = saved.drawingGesture; Object.assign(notesOffset, saved.notesOffset);
    Object.assign(state, saved.tree); Object.assign(viewer, saved.viewer); libraryCache = saved.library;
    edgeEls.clear(); saved.edges.forEach((path, key) => edgeEls.set(key, path));
    _modalNodeId = saved.modalNode; svUserPositioned = saved.positioned;
    mobileEditId = saved.editorNode;
    editorPrerequisites.open = saved.editorPrerequisitesOpen;
    saved.attrs.forEach(({ el, className, style, aria, value, checked, text, hidden, open, selected, pressed, disabled, uiSource, uiAttrs }) => {
      for (const [attr, val] of [['class', className], ['style', style], ['aria-modal', aria], ['aria-selected', selected], ['aria-pressed', pressed], ['data-ui-text', uiSource], ['data-ui-attrs', uiAttrs]]) {
        if (val === null) el.removeAttribute(attr); else el.setAttribute(attr, val);
      }
      if (hidden !== undefined) el.hidden = hidden;
      if (open !== undefined) el.open = open;
      if (disabled !== undefined) el.disabled = disabled;
      if (value !== undefined && el.type !== 'file') el.value = value;
      if (checked !== undefined) el.checked = checked;
      if (text !== undefined) el.textContent = text;
    });
    state.tutorialActive = false;
    updateModeLabel();
    refreshInterfaceLanguage(); updateAllStatuses();
    if (saved.uiLanguage !== uiLanguage) document.dispatchEvent(new CustomEvent('ui-language-change'));
    setDarkMode(saved.dark, false);
    $('sv-body').scrollTop = saved.scroll; applyTransform(false);
    layer.hidden = true; replay.hidden = false; seen = true;
    try { localStorage.setItem(KEY, '1'); } catch {}
    if (pendingAuth) applyAccountUser(pendingAuth.user);
    else { if (refreshProgress) refreshProgressFromSource(); if (refreshLibrary) refreshLibraryFromSource(); }
    saved = null;
    // Reveal replay immediately, unless we restored a lesson/modal above it.
    if (!document.querySelector('.modal-backdrop.open, #session-viewer.sv-open')) menu('account-menu');
    $('btn-account-menu').focus();
    showToast('Tour ended. Account dropdown → View tutorial replays it.', 7000);
  }
  async function showNext() {
    if (busy || !state.tutorialActive) return;
    if (index === steps.length - 1) { endTutorial(); return; }
    const origin = index, run = runId; busy = true;
    try {
      if (steps[index].show) await steps[index].show();
      if (state.tutorialActive && index === origin && runId === run) go(origin + 1);
    } finally { if (runId === run) busy = false; }
  }
  function allowed(target) {
    const trigger = target.closest?.('.app-select-trigger[data-select-for]');
    const selectAllowed = !!(trigger && steps[index].allow && document.getElementById(trigger.dataset.selectFor)?.matches(steps[index].allow));
    return card.contains(target) || !!target.closest('#app-dialog-backdrop.open') || !!target.closest('#app-select-menu.open') || selectAllowed || !!(steps[index].edit && isMobileViewport() && target.closest('#node-editor-backdrop')) || !!(steps[index].allow && target.closest(steps[index].allow));
  }
  document.addEventListener('click', e => {
    if (!state.tutorialActive || card.contains(e.target)) return;
    if (!allowed(e.target)) { e.preventDefault(); e.stopImmediatePropagation(); return; }
    const step = steps[index];
    if (step.advance && e.target.closest(step.advance)) {
      if (step.substitute) { e.preventDefault(); e.stopImmediatePropagation(); }
      const origin = index, run = runId;
      clearTimeout(advanceTimer);
      advanceTimer = setTimeout(() => { if (state.tutorialActive && index === origin && runId === run && !busy) go(origin + 1); }, 0);
    }
    const origin = index;
    setTimeout(() => { if (state.tutorialActive && index === origin) { protectPage(); schedulePosition(); } }, 0);
    schedulePosition();
  }, true);
  document.addEventListener('pointerdown', e => {
    if (state.tutorialActive && !allowed(e.target)) { e.preventDefault(); e.stopImmediatePropagation(); }
  }, true);
  document.addEventListener('keydown', e => {
    if (!state.tutorialActive || e.key === 'Escape') return;
    if (e.key !== 'Tab') {
      if (!allowed(e.target)) { e.preventDefault(); e.stopImmediatePropagation(); }
      return;
    }
    const focusable = 'button:not([disabled]), summary, input:not([disabled]):not([type="file"]), textarea, select, [tabindex="0"], [contenteditable="true"]';
    const controls = [...document.querySelectorAll(focusable)].filter(el => allowed(el) && !el.closest('[inert]') && el.getClientRects().length);
    const current = controls.indexOf(document.activeElement);
    const target = controls[current < 0 ? (e.shiftKey ? controls.length - 1 : 0) : (current + (e.shiftKey ? -1 : 1) + controls.length) % controls.length];
    e.preventDefault(); e.stopImmediatePropagation(); target?.focus();
  }, true);
  document.addEventListener('scroll', schedulePosition, true);
  document.addEventListener('pointermove', schedulePosition);
  window.addEventListener('resize', schedulePosition);
  window.visualViewport?.addEventListener('resize', schedulePosition);
  window.visualViewport?.addEventListener('scroll', schedulePosition);
  document.addEventListener('ui-language-change', () => { if (state.tutorialActive) schedulePosition(); });
  // Restore the real tree before the library's page-exit save runs.
  window.addEventListener('pagehide', () => { if (state.tutorialActive) endTutorial(); }, { capture: true });
  if (typeof ResizeObserver !== 'undefined') new ResizeObserver(schedulePosition).observe(card);
  onEscape(200, e => { if (!state.tutorialActive) return false; e.preventDefault(); endTutorial(); return true; });
  $('tutorial-skip').addEventListener('click', endTutorial);
  card.addEventListener('click', e => e.stopPropagation());
  next.addEventListener('click', showNext);
  back.addEventListener('click', () => { if (!busy && index > 0) go(index - 1); });
  replay.addEventListener('click', openTutorial);
  // A user deliberately bringing a tree from the hosted app should first see
  // the handoff confirmation. The tutorial remains available from the menu.
  if (!seen && !/^[\w-]{16,80}$/.test(new URLSearchParams(location.search).get('lt_handoff') || '')) openTutorial();
  else if (typeof tryRestoreLastSessionFromCache === 'function') tryRestoreLastSessionFromCache();
})();
