/* ═══════════════════════════════════════════════════════════
   catalog.js — lazy loader for built-in static trees under catalog/.
   Nothing in catalog/ is downloaded on initial page load:
     1. catalog/index.json (~3 KB) loads when Explore trees or My Trees
        needs to know which collection subjects have built-in trees.
     2. catalog/<dir>/tree.json (~5-15 KB) loads only when the user opens
        that built-in tree.
     3. catalog/<dir>/lessons/<nodeId>.txt (~5-15 KB) loads only when the
        user opens (or hovers) a specific node with a built-in lesson.

   Built-in trees save as lightweight pointer entries in My Trees
   ({ builtinId }) instead of duplicating full tree/lesson payloads into
   localStorage or Firebase. If the user edits the tree, library.js forks
   it into a normal full snapshot automatically (copy-on-write).

   Depends on state.js, io.js (loadFromJSON, buildTreeJSON), nodes.js
   (refreshNodeLessonIndicator), viewer.js (continueViewer), toast.js.
═══════════════════════════════════════════════════════════ */
const CATALOG_INDEX_URL = 'catalog/index.json';

let catalogIndex = null;
let catalogIndexPromise = null;
const catalogTreeCache = new Map();   // id → Promise<treeObj>
const catalogLessonCache = new Map(); // "id::slug" → Promise<string>

function catalogDirFor(id, meta) {
  return (meta && meta.dir) || id;
}

function catalogVersionSuffix(meta) {
  return meta && meta.v != null ? `?v=${encodeURIComponent(meta.v)}` : '';
}

function catalogHasLocale(meta, lang) {
  return !!(lang && lang !== 'en' && meta?.locales && Object.hasOwn(meta.locales, lang));
}

function catalogLocaleFor(meta) {
  const lang = typeof uiLanguage === 'string' ? uiLanguage : 'en';
  if (catalogHasLocale(meta, lang)) return lang;
  return 'en';
}

function catalogLessonSetFor(meta, locale) {
  const raw = locale !== 'en' ? meta?.locales?.[locale]?.lessons : meta?.lessons;
  return new Set(Array.isArray(raw) ? raw : []);
}

function getCatalogSignature(meta) {
  if (!meta) return null;
  const locale = catalogLocaleFor(meta);
  return (locale !== 'en' ? meta.locales?.[locale]?.signature : null) || meta.signature || null;
}

function getCatalogTreeId(id, meta) {
  const m = meta || getCatalogEntry(id);
  if (m && typeof m.treeId === 'string' && m.treeId.trim()) return m.treeId.trim();
  return id ? `builtin:${id}` : null;
}

function getCatalogEntry(id) {
  if (!id || !catalogIndex?.trees) return null;
  return Object.hasOwn(catalogIndex.trees, id) ? catalogIndex.trees[id] : null;
}

function loadCatalogIndex() {
  if (catalogIndex) return Promise.resolve(catalogIndex);
  if (catalogIndexPromise) return catalogIndexPromise;
  if (typeof fetch !== 'function') {
    catalogIndex = { version: 1, trees: {} };
    return Promise.resolve(catalogIndex);
  }
  catalogIndexPromise = fetch(CATALOG_INDEX_URL)
    .then(res => {
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      return res.json();
    })
    .then(data => {
      catalogIndex = (data && typeof data === 'object' && data.trees && typeof data.trees === 'object')
        ? data
        : { version: 1, trees: {} };
      document.dispatchEvent(new CustomEvent('catalog-loaded'));
      return catalogIndex;
    })
    .catch(() => {
      // Offline, file://, or test environments without an HTTP server degrade cleanly.
      catalogIndexPromise = null;
      return { version: 1, trees: {} };
    });
  return catalogIndexPromise;
}

function fetchBuiltinTree(id, locale) {
  const meta = getCatalogEntry(id);
  if (!meta) return Promise.reject(new Error(`No built-in tree for ${id}`));
  const loc = locale || catalogLocaleFor(meta);
  const cacheKey = `${id}@${meta.v ?? 1}::${loc}`;
  if (!catalogTreeCache.has(cacheKey)) {
    const fileName = loc === 'en' ? 'tree.json' : `tree.${encodeURIComponent(loc)}.json`;
    const url = `catalog/${catalogDirFor(id, meta)}/${fileName}${catalogVersionSuffix(meta)}`;
    const p = fetch(url)
      .then(res => {
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        return res.json();
      })
      .catch(err => {
        catalogTreeCache.delete(cacheKey);
        throw err;
      });
    catalogTreeCache.set(cacheKey, p);
  }
  return catalogTreeCache.get(cacheKey).then(raw => {
    const item = typeof mathItems !== 'undefined' ? mathItems.get(id) : null;
    const subjectName = item ? (typeof mathName === 'function' ? mathName(item, loc) : item.name) : null;
    return {
      ...raw,
      topic: raw.topic || subjectName || '',
      collectionId: id,
    };
  });
}

function fetchBuiltinLesson(builtinId, slug, locale) {
  const meta = getCatalogEntry(builtinId);
  if (!meta) return Promise.reject(new Error(`No built-in tree for ${builtinId}`));
  const loc = locale || catalogLocaleFor(meta);
  const cacheKey = `${builtinId}@${meta.v ?? 1}::${loc}::${slug}`;
  if (!catalogLessonCache.has(cacheKey)) {
    const lessonPath = loc === 'en'
      ? `lessons/${encodeURIComponent(slug)}.txt`
      : `lessons/${encodeURIComponent(loc)}/${encodeURIComponent(slug)}.txt`;
    const url = `catalog/${catalogDirFor(builtinId, meta)}/${lessonPath}${catalogVersionSuffix(meta)}`;
    const p = fetch(url)
      .then(res => {
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        return res.text();
      })
      .catch(err => {
        catalogLessonCache.delete(cacheKey);
        throw err;
      });
    catalogLessonCache.set(cacheKey, p);
  }
  return catalogLessonCache.get(cacheKey);
}

function builtinStructureKey(data) {
  if (!data) return '';
  const nodes = (data.nodes || []).map(n => ({
    id: String(n.id), label: n.label, explanation: n.explanation || '',
    optional: !!n.optional,
    requires: [...(n.requires || [])].map(String).sort(),
  })).sort((a, b) => a.id.localeCompare(b.id));
  return JSON.stringify({ topic: data.topic || '', language: data.language || '', collectionId: data.collectionId || '', nodes });
}

// True while the live canvas still matches the built-in tree as loaded (allowing
// lazy-loaded built-in lessons that haven't been replaced or deleted by the user).
function isUnmodifiedBuiltinTree() {
  if (!state.builtinId || !state.builtinBaseKey) return false;
  const current = buildTreeJSON(false);
  if (!current || builtinStructureKey(current) !== state.builtinBaseKey) return false;
  for (const node of state.nodes.values()) {
    const bl = node._builtinLesson;
    if (bl) {
      if (node._sessionTxt && node._sessionTxt !== bl.loadedTxt) return false;
    } else if (node._sessionTxt) {
      return false;
    }
  }
  return true;
}

/* ── catalog lessons inside other trees ──
   A tree that started as a built-in one and was then edited is stored in full,
   but its untouched lessons stay references: { id, locale, slugs }. */
function isCatalogLessonText(node) {
  return !!(node._builtinLesson && node._sessionTxt && node._sessionTxt === node._builtinLesson.loadedTxt);
}
function describeCatalogLessons() {
  const linked = [...state.nodes.values()].filter(n => n._builtinLesson && (!n._sessionTxt || isCatalogLessonText(n)));
  if (!linked.length) return null;
  const { builtinId, locale } = linked[0]._builtinLesson;
  return { id: builtinId, locale, slugs: linked.map(n => n.slug) };
}
function attachCatalogLessons(ref) {
  if (typeof ref?.id !== 'string' || !Array.isArray(ref.slugs)) return;
  const slugs = new Set(ref.slugs);
  state.nodes.forEach(node => {
    if (!slugs.has(node.slug) || node._sessionTxt) return;
    node._builtinLesson = { builtinId: ref.id, slug: node.slug, locale: ref.locale || 'en', loadedTxt: null };
    refreshNodeLessonIndicator(node);
  });
}
async function ensureCatalogLessonsLoaded() {
  const missing = [...state.nodes.values()].filter(n => n._builtinLesson && !n._sessionTxt);
  if (!missing.length) return true;
  try {
    await loadCatalogIndex();
    await Promise.all(missing.map(async node => {
      const { builtinId, slug, locale } = node._builtinLesson;
      node._builtinLesson.loadedTxt = await fetchBuiltinLesson(builtinId, slug, locale);
      node._sessionTxt = node._builtinLesson.loadedTxt;
    }));
    return true;
  } catch {
    showToast("Couldn't load this tree's lessons — check your connection and try again.");
    return false;
  }
}

/* Older versions stored a full copy of a built-in tree in cases where nothing
   had been edited, without the lessons that hadn't been opened yet. Hook those
   lessons up again, and if the copy still matches the catalog, go back to
   following the catalog. */
async function reconnectCatalogTree(data) {
  const id = state.collectionId, libraryId = state.libraryId;
  if (!id || state.builtinId || data?.catalogLessons) return;
  await loadCatalogIndex();
  const meta = getCatalogEntry(id);
  const stillOpen = () => state.libraryId === libraryId && state.collectionId === id && !state.builtinId;
  if (!meta || !stillOpen()) return;
  const nodes = [...state.nodes.values()];
  for (const locale of ['en', ...Object.keys(meta.locales || {})]) {
    let tree;
    try { tree = await fetchBuiltinTree(id, locale); } catch { continue; }
    if (!stillOpen()) return;
    const labels = new Map((tree.nodes || []).map(n => [String(n.id), String(n.label ?? '')]));
    const shared = nodes.filter(n => labels.get(n.slug) === n.label);
    if (shared.length < labels.size / 2) continue; // someone's own tree on the same subject
    const lessons = catalogLessonSetFor(meta, locale);
    const backed = shared.filter(n => lessons.has(n.slug));
    const texts = await Promise.all(backed.map(n => (n._sessionTxt ? fetchBuiltinLesson(id, n.slug, locale).catch(() => null) : null)));
    if (!stillOpen()) return;
    let changed = false;
    backed.forEach((node, i) => {
      if (node._sessionTxt && node._sessionTxt !== texts[i]) return;
      node._builtinLesson = { builtinId: id, slug: node.slug, locale, loadedTxt: texts[i] };
      refreshNodeLessonIndicator(node);
      changed = true;
    });
    if (!changed) return;
    const own = nodes.some(n => n._sessionTxt && !isCatalogLessonText(n));
    if (!own && builtinStructureKey(tree) === builtinStructureKey(buildTreeJSON(false))) {
      Object.assign(state, { builtinId: id, builtinLocale: locale, builtinVersion: meta.v ?? 1, builtinBaseKey: builtinStructureKey(buildTreeJSON(false)), treeId: null });
      autoSaveProgress(); // progress moves to the built-in tree's own key
    }
    if (state.savedTree) state.savedTree.key = null; // store the lighter form on the way out
    return;
  }
}

async function openBuiltinTree(id, libraryId = null) {
  await loadCatalogIndex();
  const meta = getCatalogEntry(id);
  if (!meta) {
    showToast("Couldn't find this built-in tree.");
    return false;
  }
  const locale = catalogLocaleFor(meta);
  let treeData;
  try {
    treeData = await fetchBuiltinTree(id, locale);
  } catch (e) {
    console.error('Could not load built-in tree:', e);
    showToast("Couldn't load this tree — check your connection and try again.");
    return false;
  }
  if (typeof preserveCurrentTreeBeforeReplace === 'function') preserveCurrentTreeBeforeReplace();
  if (!loadFromJSON(treeData)) return false;
  const lessonSet = catalogLessonSetFor(meta, locale);
  state.collectionId = id;
  state.builtinId = id;
  state.builtinLocale = locale;
  state.builtinVersion = meta.v ?? 1;
  state.builtinBaseKey = builtinStructureKey(buildTreeJSON(false));
  if (typeof autoRestoreProgress === 'function') autoRestoreProgress(false);
  state.nodes.forEach(node => {
    if (lessonSet.has(node.slug) && !node._sessionTxt) {
      node._builtinLesson = { builtinId: id, slug: node.slug, locale, loadedTxt: null };
      refreshNodeLessonIndicator(node);
    }
  });
  if (libraryId) state.libraryId = libraryId;
  markTreeSaved(libraryId ? libraryCache[libraryId]?.savedAt ?? null : null);
  if (typeof saveLastSession === 'function') saveLastSession();
  return true;
}

let catalogSwapSeq = 0;

// When the user switches the interface language while viewing an unmodified
// bilingual built-in tree, swap the tree labels/explanations, lazy lesson
// pointers, and any open built-in lesson viewer in place without losing
// progress, quiz answers, notes, sketches, or library linkage.
async function swapActiveBuiltinTreeLanguage() {
  if (!state.builtinId) return false;
  const id = state.builtinId;
  const meta = getCatalogEntry(id);
  if (!meta) return false;
  const targetLocale = catalogLocaleFor(meta);
  if (targetLocale === state.builtinLocale) return false;
  if (!isUnmodifiedBuiltinTree()) return false;

  const seq = ++catalogSwapSeq;
  let treeData;
  try {
    treeData = await fetchBuiltinTree(id, targetLocale);
  } catch (e) {
    console.error('Could not switch built-in tree language:', e);
    return false;
  }
  if (seq !== catalogSwapSeq || state.builtinId !== id) return false;
  if (catalogLocaleFor(meta) !== targetLocale || !isUnmodifiedBuiltinTree()) return false;

  const bySlug = new Map((treeData.nodes || []).map(n => [String(n.id), n]));
  const lessonSet = catalogLessonSetFor(meta, targetLocale);

  const viewerEl = document.getElementById('session-viewer');
  const viewerOpen = !!viewerEl?.classList.contains('sv-open');
  const activeViewerNodeId = viewerOpen && typeof viewer !== 'undefined' ? viewer.nodeId : null;
  const openScrollTop = viewerOpen ? document.getElementById('sv-body')?.scrollTop : null;

  state.topic = typeof treeData.topic === 'string' ? treeData.topic.trim() : state.topic;
  state.language = typeof treeData.language === 'string' ? treeData.language.trim() : '';
  state.builtinLocale = targetLocale;

  state.nodes.forEach(node => {
    const raw = bySlug.get(node.slug);
    if (raw) {
      node.label = String(raw.label ?? node.label);
      node.explanation = typeof raw.explanation === 'string' ? raw.explanation.trim() : '';
      const textEl = node.el?.querySelector('.node-text');
      if (textEl) textEl.textContent = node.label;
      if (typeof mobileEditId !== 'undefined' && mobileEditId === node.id) {
        const nameEl = document.getElementById('node-editor-name');
        const scopeEl = document.getElementById('node-editor-scope');
        if (nameEl) nameEl.value = node.label;
        if (scopeEl) scopeEl.value = node.explanation;
      }
    }
    if (node._builtinLesson && node._sessionTxt === node._builtinLesson.loadedTxt) {
      delete node._sessionTxt;
    }
    if (lessonSet.has(node.slug)) {
      node._builtinLesson = { builtinId: id, slug: node.slug, locale: targetLocale, loadedTxt: null };
    } else {
      delete node._builtinLesson;
    }
    refreshNodeLessonIndicator(node);
    if (typeof mobileEditId !== 'undefined' && mobileEditId === node.id) {
      const clearBtn = document.getElementById('node-editor-delete-lesson');
      if (clearBtn) clearBtn.disabled = !(node._sessionTxt?.trim() || node._builtinLesson);
    }
  });

  if (typeof renderNodeEditorLinks === 'function' && typeof mobileEditId !== 'undefined' && mobileEditId !== null) {
    renderNodeEditorLinks();
  }
  if (typeof updateModeStatusBar === 'function') updateModeStatusBar();

  state.builtinBaseKey = builtinStructureKey(buildTreeJSON(false));
  markTreeSaved(state.savedTree?.savedAt ?? null);
  layout();
  updateAllStatuses();

  if (typeof _modalNodeId === 'number' && state.nodes.has(_modalNodeId) && document.getElementById('modal-backdrop')?.classList.contains('open')) {
    const modalNode = state.nodes.get(_modalNodeId);
    const titleEl = document.getElementById('modal-title');
    if (titleEl) titleEl.textContent = modalNode.label;
    const langInput = document.getElementById('node-language-input');
    if (langInput && typeof _languagePrefill === 'string' && (!langInput.value.trim() || langInput.value.trim() === _languagePrefill)) {
      langInput.value = state.language || '';
      _languagePrefill = state.language || '';
    }
    const promptBox = document.getElementById('prompt-box');
    if (promptBox && typeof buildPrompt === 'function') {
      promptBox.value = buildPrompt(_modalNodeId, langInput ? langInput.value.trim() : '');
    }
  }

  if (!viewerOpen) {
    if (typeof viewer !== 'undefined') viewer.nodeId = null;
    return true;
  }

  const openNode = state.nodes.get(activeViewerNodeId);
  if (openNode?._builtinLesson) {
    if (openScrollTop != null) openNode._scrollTop = openScrollTop;
    try {
      const txt = await fetchBuiltinLesson(id, openNode.slug, targetLocale);
      if (seq !== catalogSwapSeq || state.builtinId !== id) return false;
      if (!viewerEl?.classList.contains('sv-open') || viewer.nodeId !== activeViewerNodeId) return true;
      if (state.nodes.get(activeViewerNodeId) !== openNode || !openNode._builtinLesson) return true;
      openNode._builtinLesson.loadedTxt = txt;
      openNode._sessionTxt = txt;
      openViewer(txt, activeViewerNodeId);
    } catch (e) {
      console.error('Could not switch built-in lesson language:', e);
      showToast("Couldn't load this lesson — check your connection and try again.");
    }
  } else if (openNode) {
    userText(document.getElementById('sv-topic'), openNode.label);
  }
  return true;
}

document.addEventListener('ui-language-change', () => {
  void swapActiveBuiltinTreeLanguage();
});

function prefetchBuiltinNodeLesson(node) {
  if (!node?._builtinLesson || node._sessionTxt) return;
  const { builtinId, slug, locale } = node._builtinLesson;
  const ready = getCatalogEntry(builtinId) ? Promise.resolve() : loadCatalogIndex();
  ready.then(() => fetchBuiltinLesson(builtinId, slug, locale)).then(txt => {
    if (node._builtinLesson && !node._sessionTxt) {
      node._builtinLesson.loadedTxt = txt;
    }
  }).catch(() => {});
}

async function openBuiltinNodeLesson(node) {
  if (!node?._builtinLesson) return;
  if (node._sessionTxt) { continueViewer(node.id); return; }
  const { builtinId, slug, locale } = node._builtinLesson;
  try {
    if (!getCatalogEntry(builtinId)) await loadCatalogIndex();
    const txt = node._builtinLesson.loadedTxt || await fetchBuiltinLesson(builtinId, slug, locale);
    if (!state.nodes.has(node.id) || state.nodes.get(node.id) !== node) return;
    node._builtinLesson.loadedTxt = txt;
    node._sessionTxt = txt;
    continueViewer(node.id);
  } catch (e) {
    console.error('Could not load built-in lesson:', e);
    showToast("Couldn't load this lesson — check your connection and try again.");
  }
}
