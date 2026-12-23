/* ═══════════════════════════════════════════════════════════
   io.js — JSON import/export: serializing the tree to the on-disk
   format and parsing it back, with validation on the way in.
   Depends on state.js, layout.js, nodes.js (buildEl, wouldCycle,
   removeRedundantEdges), viewport.js (resetViewportForTreeLoad),
   progress.js (autoRestoreProgress), toast.js. library.js builds on
   buildTreeJSON and loadFromJSON below.

   Format: { "topic": "...", "language": "Spanish", "nodes": [
     { "id":"a", "label":"...", "explanation":"...", "requires":["b","c"], "optional":true, "content":"..." } ] }
   - `content` is the node's generated lesson .txt; it is only written by the
     "Structure + content" export. On import it goes straight into
     node._sessionTxt so the session reopens with no re-upload. Correct
     answers live inline in that text ([ANSWER: X]) and are re-derived, with a
     fresh deterministic option shuffle, whenever a session is opened.
   - `language` is the tree-wide default; it prefills (never locks) each
     node's language field in the learn modal.
   - `topic` names the exported file and is quoted in each node's prompt.
═══════════════════════════════════════════════════════════ */
function clearMap() {
  closeNodeEditor();
  cancelLink();
  // Node ids restart at 1 on every load, so a viewer left pointing at "node 1"
  // would otherwise be re-revealed for the wrong tree.
  closeViewer();
  viewer.nodeId = null;
  state.nodes.forEach(n => n.el?.remove());
  clearEdgeEls();
  clearEdges();
  state.nodes.clear();
  state.nextId = 1;
  state.language = '';
  state.topic = '';
  state.treeId = null;
  state.libraryId = null; // a fresh load starts unlinked; openLibraryEntry() re-links it if that's where the load came from
  state.savedTree = null;
  state.collectionId = null;
  state.builtinId = null;
  state.builtinLocale = null;
  state.builtinVersion = null;
  state.builtinBaseKey = '';
  updateProgress();
}

function generateTreeId() {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  const bytes = new Uint8Array(16);
  if (typeof crypto !== 'undefined' && typeof crypto.getRandomValues === 'function') {
    crypto.getRandomValues(bytes);
  } else {
    for (let i = 0; i < 16; i++) bytes[i] = Math.floor(Math.random() * 256);
  }
  bytes[6] = (bytes[6] & 0x0f) | 0x40;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const hex = [...bytes].map(b => b.toString(16).padStart(2, '0')).join('');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

function ensureTreeId() {
  if (state.builtinId) return null;
  if (!state.treeId) state.treeId = generateTreeId();
  return state.treeId;
}

function uniqueNodeSlug(base, excludeNodeId = null) {
  const used = new Set();
  state.nodes.forEach((n, id) => {
    if (id !== excludeNodeId && n.slug) used.add(n.slug);
  });
  const root = String(base || '').trim() || 'node';
  if (!used.has(root)) return root;
  let i = 2;
  while (used.has(`${root}_${i}`)) i++;
  return `${root}_${i}`;
}

function ensureNodeSlug(node) {
  if (!node) return 'node';
  if (typeof node.slug === 'string' && node.slug.trim()) return node.slug;
  const base = (node.label && String(node.label).trim()) ? slugify(node.label) : `node_${node.id ?? 1}`;
  node.slug = uniqueNodeSlug(base, node.id);
  return node.slug;
}

// Unicode-aware, so a non-Latin topic still gets a usable filename/id
// instead of collapsing to "node".
function slugify(label) {
  const s = String(label || '').toLowerCase().trim()
    .replace(/[^\p{L}\p{N}]+/gu, '_')
    .replace(/^_+|_+$/g, '');
  return s || 'node';
}

/* Reads a picked .json file and hands the parsed object to onLoad; a file
   that can't be read or parsed is reported instead of silently ignored. */
function readJSONFile(file, onLoad) {
  const reader = new FileReader();
  reader.onload = ev => {
    let obj;
    try { obj = JSON.parse(ev.target.result); }
    catch { showToast(`"${file.name}" isn't valid JSON.`); return; }
    onLoad(obj);
  };
  reader.onerror = () => showToast(`Couldn't read "${file.name}".`);
  reader.readAsText(file);
}

/* Loads a tree object. Returns true on success. Problems that can be
   repaired (unknown prerequisites, self-links, links that would form a loop,
   repeated ids) are dropped and reported; a file that isn't a tree at all is
   rejected without touching whatever is currently on the canvas. */
function loadFromJSON(obj) {
  if (!obj || !Array.isArray(obj.nodes)) {
    showToast('That file isn\'t a tree — expected a JSON object with a "nodes" list.');
    return false;
  }
  const rawNodes = obj.nodes.filter(n => n && typeof n === 'object');
  if (!rawNodes.length) { showToast('That tree has no nodes.'); return false; }

  const collectionId = typeof resolveMathCollectionImport === 'function' ? resolveMathCollectionImport(obj) : null;
  clearMap();
  state.collectionId = collectionId;
  state.treeId   = (typeof obj.treeId === 'string' && obj.treeId.trim()) ? obj.treeId.trim() : null;
  state.language = typeof obj.language === 'string' ? obj.language.trim() : '';
  state.topic    = typeof obj.topic === 'string' ? obj.topic.trim() : '';

  const problems = { unknown: 0, self: 0, loop: 0, dupId: 0 };
  const idMap = new Map(); // string id → numeric id (first occurrence wins)
  const usedSlugs = new Set();
  const created = [];
  const frag = document.createDocumentFragment();

  rawNodes.forEach(n => {
    const numId = state.nextId++;
    const label = String(n.label ?? '');
    const rawKey = String(n.id ?? slugify(label));
    if (idMap.has(rawKey)) problems.dupId++; else idMap.set(rawKey, numId);
    let slug = rawKey || slugify(label);
    if (usedSlugs.has(slug)) {
      let i = 2;
      while (usedSlugs.has(`${slug}_${i}`)) i++;
      slug = `${slug}_${i}`;
    }
    usedSlugs.add(slug);
    const node = { id:numId, slug, label, explanation:typeof n.explanation === 'string' ? n.explanation.trim() : '', optional:!!n.optional, done:!!n.done, depth:0, x:0, y:0, el:null };
    if (typeof n.content === 'string' && n.content.trim()) node._sessionTxt = n.content;
    state.nodes.set(numId, node);
    buildEl(node, frag);
    created.push({ n, numId });
  });
  world.appendChild(frag);
  attachCatalogLessons(obj.catalogLessons);

  created.forEach(({ n, numId }) => {
    (Array.isArray(n.requires) ? n.requires : []).forEach(r => {
      const fromId = idMap.get(String(r));
      if (fromId === undefined)          { problems.unknown++; return; }
      if (fromId === numId)              { problems.self++;    return; }
      if (hasEdge(fromId, numId))        return;
      if (wouldCycle(fromId, numId))     { problems.loop++;    return; }
      addEdge(fromId, numId);
    });
  });

  pruneRedundantEdges();
  autoRestoreProgress(true);
  layout();
  updateAllStatuses();
  resetViewportForTreeLoad();

  const notes = [];
  if (problems.unknown) notes.push(`${problems.unknown} prerequisite${problems.unknown > 1 ? 's' : ''} pointing at a topic that doesn't exist`);
  if (problems.self)    notes.push(`${problems.self} topic${problems.self > 1 ? 's' : ''} listing itself as a prerequisite`);
  if (problems.loop)    notes.push(`${problems.loop} link${problems.loop > 1 ? 's' : ''} that would form a loop`);
  if (problems.dupId)   notes.push(`${problems.dupId} repeated id${problems.dupId > 1 ? 's' : ''}`);
  if (notes.length) showToast(`Loaded, but ignored: ${notes.join('; ')}.`);
  document.dispatchEvent(new CustomEvent('tree-loaded'));
  return true;
}

/* Exportable JSON shape from the live nodes/edges — shared by exportToJSON
   (file download) and library.js (local/cloud save). With catalogText false,
   lessons that come from the built-in catalog are listed in catalogLessons
   instead of copied, and loadFromJSON() hooks them up again. */
function buildTreeJSON(includeContent, { catalogText = true } = {}) {
  if (!state.nodes.size) return null;
  const idToStr = new Map(), used = new Set();
  state.nodes.forEach((n, id) => {
    const base = n.slug || slugify(n.label);
    let s = base, i = 2;
    while (used.has(s)) s = `${base}_${i++}`;
    used.add(s);
    idToStr.set(id, s);
  });
  const nodes = [];
  state.nodes.forEach((n, id) => {
    const obj = { id: idToStr.get(id), label: n.label };
    if (n.explanation) obj.explanation = n.explanation;
    const reqs = prereqsOf(id).map(p => idToStr.get(p)).filter(Boolean);
    if (reqs.length) obj.requires = reqs;
    if (n.optional) obj.optional = true;
    if (includeContent && n._sessionTxt && (catalogText || !isCatalogLessonText(n))) obj.content = n._sessionTxt;
    nodes.push(obj);
  });
  const out = {};
  if (state.treeId && !state.builtinId) out.treeId = state.treeId;
  if (state.topic)    out.topic = state.topic;
  if (state.language) out.language = state.language;
  if (state.collectionId) out.collectionId = state.collectionId;
  if (!catalogText) {
    const lessons = describeCatalogLessons();
    if (lessons) out.catalogLessons = lessons;
  }
  out.nodes = nodes;
  return out;
}

async function exportToJSON(includeContent) {
  if (!state.nodes.size) { showToast('Add a topic before exporting the tree.', 3000); return; }
  if (includeContent && !(await ensurePendingLessonsLoaded() && await ensureCatalogLessonsLoaded())) return;
  if (!state.builtinId) ensureTreeId();
  const out = buildTreeJSON(includeContent);
  if (!out) { showToast('Add a topic before exporting the tree.', 3000); return; }
  const blob = new Blob([JSON.stringify(out, null, 2)], { type:'application/json' });
  const url  = URL.createObjectURL(blob);
  const a    = document.createElement('a');
  const base = state.topic ? slugify(state.topic) : 'progress-tree';
  a.href = url;
  a.download = includeContent ? `${base}-with-content.json` : `${base}.json`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

document.getElementById('file-input').addEventListener('change', e => {
  const file = e.target.files?.[0];
  if (file) readJSONFile(file, obj => {
    if (typeof isTrackJSON === 'function' && isTrackJSON(obj) && typeof importTrackJSONObject === 'function') {
      void importTrackJSONObject(obj, { openExplorer: true }).then(res => {
        if (!res.valid) showToast(res.errors[0] || "Couldn't load that study track.");
      });
      return;
    }
    if (obj && Array.isArray(obj.nodes) && obj.nodes.some(n => n && typeof n === 'object') && typeof preserveCurrentTreeBeforeReplace === 'function') {
      preserveCurrentTreeBeforeReplace();
    }
    loadFromJSON(obj);
  });
  e.target.value = '';
});
document.getElementById('menu-export-structure').addEventListener('click', () => exportToJSON(false));
document.getElementById('menu-export-content').addEventListener('click', () => exportToJSON(true));
