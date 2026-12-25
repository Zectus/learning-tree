/* ═══════════════════════════════════════════════════════════
   drop.js — drop files anywhere on the page and each one goes where it belongs.
     study track (.json)  → your study tracks
     tree (.json)         → My Trees, which is also what fills its place in
                            every track or subject that lists its collectionId
     lesson (.txt, or .json with "id" + "content") → the topic with that id;
                            a .txt is named after its topic, so the name is the id
   Rules:
   - A drop files things away. It never moves the person off what they are
     looking at, except when the canvas is empty or they are waiting on that lesson.
   - Nothing stored is lost. A tree is only updated in place when everything in
     the stored one survives; otherwise both are kept. Replacing a lesson can be undone.
   - Nothing on the page advertises this. While a file is being dragged, the
     window gets a thin outline (css/toast.css); that is all.
   Depends on io.js, library.js, tracks.js, explorer.js, prompts.js, viewer.js,
   lesson-validator.js, progress.js and toast.js.
═══════════════════════════════════════════════════════════ */
const DROP_MAX_BYTES = 20 * 1024 * 1024;
const DROP_ORDER = { track: 0, tree: 1, lesson: 2 }; // so files dropped together can land inside each other

/* ── what is this file? ── */
// "span_and_independence (1).txt" and "span_and_independence - Copy.txt" are still span_and_independence.
function dropFileKey(name) {
  return slugify(String(name || '').replace(/\.[^.]+$/, '').replace(/\s*(?:\(\d+\)|-\s*(?:copy|copia))\s*$/i, ''));
}
function classifyDrop(name, raw) {
  const text = String(raw || '').replace(/^\uFEFF/, '').trim();
  const asLesson = (body, key) => {
    const lesson = extractLessonText(body);
    return /^===\s*(?:SECTION|SECCI[OÓ]N)\s+1[:.]/i.test(lesson) ? { kind: 'lesson', name, key, lesson } : null;
  };
  // A lesson can quote braces and a tree can contain whole lessons, so the first character decides.
  if (/^(?:```[^\r\n]*\s*)?\{/.test(text)) {
    const parsed = extractTreeJSON(text);
    if (!parsed.ok) return { kind: 'unknown', name };
    const obj = parsed.obj;
    if (isTrackJSON(obj)) return { kind: 'track', name, obj };
    if (Array.isArray(obj?.nodes)) return { kind: 'tree', name, obj };
    if (obj && typeof obj.content === 'string') {
      const found = asLesson(obj.content, slugify(obj.id ?? obj.label ?? dropFileKey(name)));
      if (found) return found;
    }
    return { kind: 'unknown', name };
  }
  return asLesson(text, dropFileKey(name)) || { kind: 'unknown', name };
}

/* ── study tracks ── */
async function placeDroppedTrack({ obj }) {
  const res = validateAndNormalizeTrack(obj);
  if (!res.valid) return { problem: res.errors[0] };
  if (!tracksReady) await refreshTracksFromSource();
  const same = tr => JSON.stringify([tr.name, tr.tagline, tr.description, tr.background || '', tr.trees]);
  const open = id => () => openMathAtlas({ target: id });
  // Read back from the cloud, keys can come in another order, so compare normalized copies.
  const existing = Object.entries(tracksCache).find(([, tr]) => {
    const stored = validateAndNormalizeTrack(tr);
    return stored.valid && same(stored.track) === same(res.track);
  });
  if (existing) return { status: 'same', name: res.track.name, open: open(existing[0]) };
  const id = await saveCustomTrack(res.track);
  return id ? { status: 'track', name: res.track.name, open: open(id) } : { failed: true };
}

/* ── trees ── */
function cleanDroppedTree(obj) {
  const nodes = obj.nodes.filter(n => n && typeof n === 'object').map(n => {
    const label = String(n.label ?? '');
    const out = { id: String(n.id ?? slugify(label)), label };
    if (typeof n.explanation === 'string' && n.explanation.trim()) out.explanation = n.explanation.trim();
    if (Array.isArray(n.requires) && n.requires.length) out.requires = n.requires.map(String);
    if (n.optional) out.optional = true;
    if (n.done) out.done = true;
    if (typeof n.content === 'string' && n.content.trim()) out.content = n.content;
    return out;
  });
  const tree = { nodes };
  for (const key of ['treeId', 'topic', 'language']) if (typeof obj[key] === 'string' && obj[key].trim()) tree[key] = obj[key].trim();
  if (obj.catalogLessons) tree.catalogLessons = obj.catalogLessons;
  return tree;
}
// The subject or track entry this tree belongs to: by collectionId, or by exact name when it has none.
function collectionLeafFor(obj) {
  const byId = obj.collectionId ? resolveExplorerNode(obj.collectionId) : null;
  if (byId && !byId.children && (!obj.topic || builderMatchesTopic(byId, obj.topic))) return byId;
  if (!obj.topic) return null;
  for (const item of mathItems.values()) if (!item.children && builderMatchesTopic(item, obj.topic)) return item;
  for (const track of getCustomTracksList()) {
    const leaf = track.leaves.find(l => l._isCustomTree && builderMatchesTopic(l, obj.topic));
    if (leaf) return leaf;
  }
  return null;
}
const libraryNodeIds = entry => entry.data?.nodes?.map(n => String(n.id)) || entry._meta?.nodeIds || [];
function storedTreeFor(tree) {
  // A pointer to a ready-made tree holds no topics of its own; it is never the target.
  const entries = Object.entries(libraryCache).filter(([, e]) => !resolvedBuiltinIdForEntry(e));
  const treeIdOf = e => e.data?.treeId || e._meta?.treeId;
  const sameId = tree.treeId && entries.find(([, e]) => treeIdOf(e) === tree.treeId);
  if (sameId) return sameId;
  if (tree.collectionId) {
    const linked = entries.filter(([, e]) => e.data?.collectionId === tree.collectionId);
    return linked.find(([id]) => id === state.libraryId) || linked[0] || null;
  }
  const ids = new Set(tree.nodes.map(n => n.id));
  return entries.find(([, e]) => {
    const theirs = libraryNodeIds(e);
    return tree.topic && e.data?.topic === tree.topic && theirs.length && theirs.every(id => ids.has(id));
  }) || null;
}
// Which topics come before which. Loading a tree drops redundant links, so links can't be compared one by one.
function treeOrderKey(tree, ids) {
  const requires = new Map(tree.nodes.map(n => [String(n.id), (n.requires || []).map(String)]));
  return JSON.stringify([...ids].sort().map(id => {
    const before = new Set(), stack = [...(requires.get(id) || [])];
    while (stack.length) {
      const next = stack.pop();
      if (before.has(next) || !requires.has(next)) continue;
      before.add(next);
      stack.push(...requires.get(next));
    }
    return [id, [...before].filter(b => ids.has(b)).sort()];
  }));
}
function hasNothingNew(stored, given) {
  const old = new Map(stored.nodes.map(n => [String(n.id), n.content]));
  const tree = { nodes: given.nodes.map(n => (sameLesson(n.content, old.get(n.id)) ? { ...n, content: old.get(n.id) } : n)) };
  const ids = new Set(tree.nodes.map(n => n.id));
  return treeContains(stored, tree) && treeOrderKey(stored, ids) === treeOrderKey(tree, ids);
}
// The dropped tree, with the lessons already written for its topics.
function withStoredLessons(tree, stored) {
  const old = new Map(stored.nodes.map(n => [String(n.id), n]));
  const merged = { ...tree, treeId: stored.treeId || tree.treeId || generateTreeId() };
  merged.nodes = tree.nodes.map(n => {
    const kept = old.get(n.id)?.content;
    return kept && (!n.content || sameLesson(n.content, kept)) ? { ...n, content: kept } : n;
  });
  if (!merged.catalogLessons && stored.catalogLessons) merged.catalogLessons = stored.catalogLessons;
  return merged;
}
async function storeDroppedEntry(id, entry) {
  const before = libraryCache[id];
  libraryCache[id] = entry;
  if (await persistLibraryEntry(id, entry)) { notifyLibraryChanged(); return true; }
  if (before) libraryCache[id] = before; else delete libraryCache[id];
  return false;
}
function openStoredTree(id) {
  if (mathIsOpen()) closeMathAtlas(false);
  openLibraryEntry(id);
}
async function placeDroppedTree({ obj }) {
  const tree = cleanDroppedTree(obj);
  if (!tree.nodes.length) return { problem: t('That tree has no nodes.') };
  await loadCatalogIndex();
  const leaf = collectionLeafFor(obj);
  if (leaf) {
    tree.collectionId = leaf.id;
    if (!tree.topic) tree.topic = leaf._isCustomTree ? leaf.name : mathName(leaf);
  }
  // If it may be the open tree, store what is on the canvas before comparing.
  if (state.nodes.size && ((tree.treeId && state.treeId === tree.treeId) || (leaf && state.collectionId === leaf.id))) preserveCurrentTreeBeforeReplace();

  const name = (leaf && (leaf._isCustomTree ? leaf.name : mathName(leaf))) || tree.topic || t('Untitled tree');
  const homes = leaf ? getCustomTracksList().filter(track => track.leafSet.has(leaf.id)) : [];
  const placed = id => ({ status: 'added', name, place: homes.length === 1 ? homes[0].name : null, open: () => openStoredTree(id), treeEntry: id });

  const match = storedTreeFor(tree);
  if (match) {
    const id = match[0], uid = state.accountUser?.uid;
    let stored = null;
    try { stored = await ensureFullLibraryEntry(id); } catch {}
    if (!stored?.data || stored._summaryOnly || state.accountUser?.uid !== uid) return { problem: t("Couldn't load this tree — check your connection and try again.") };
    const keep = { name: stored.name, savedAt: Date.now(), ...(stored.customName ? { customName: true } : {}) };
    if (!stored.data.nodes?.length) { // added to My Trees earlier, still waiting for its topics
      return await storeDroppedEntry(id, { ...keep, data: { ...tree, treeId: tree.treeId || generateTreeId() } }) ? placed(id) : { failed: true };
    }
    if (hasNothingNew(stored.data, tree)) return { status: 'same', name, open: () => openStoredTree(id) };
    const merged = withStoredLessons(tree, stored.data);
    if (treeContains(merged, stored.data)) {
      if (!(await storeDroppedEntry(id, { ...keep, data: merged }))) return { failed: true };
      if (state.libraryId === id) await syncOpenTreeWithLibrary();
      return { status: 'updated', name, open: state.libraryId === id ? null : () => openStoredTree(id) };
    }
    const copyId = genLibraryId();
    const copy = { name: otherVersionName(stored.name), customName: true, savedAt: Date.now(), data: { ...tree, treeId: generateTreeId() } };
    return await storeDroppedEntry(copyId, copy) ? { status: 'both', name, open: () => openStoredTree(copyId) } : { failed: true };
  }
  const id = genLibraryId();
  const entry = { name, savedAt: Date.now(), data: { ...tree, treeId: tree.treeId || generateTreeId() } };
  return await storeDroppedEntry(id, entry) ? placed(id) : { failed: true };
}

/* ── lessons ── */
// Line endings and blank lines around the text don't make it another lesson.
const sameLesson = (a, b) => { const plain = s => String(s || '').replace(/\r\n?/g, '\n').trim(); return plain(a) === plain(b); };
const viewerShows = node => viewer.nodeId === node.id && document.getElementById('session-viewer').classList.contains('sv-open');
function setCanvasLesson(node, { text, answers, bonus, scrollTop }) {
  const showing = viewerShows(node);
  const put = (key, value) => { if (value === undefined) delete node[key]; else node[key] = value; };
  put('_sessionTxt', text);
  put('_sessionAnswers', answers);
  put('_bonusAnswers', bonus);
  put('_scrollTop', scrollTop);
  refreshNodeLessonIndicator(node);
  if (showing) { if (text) openViewer(text, node.id); else openTopic(node); }
  autoSaveProgress();
}
// Same questions, options and keys in the same order: a corrected text, so the answers still count.
function sameQuestions(a, b) {
  const questions = text => JSON.stringify((String(text || '').replace(/\r\n?/g, '\n').match(/\[(QUESTION|BONUS)\s+\d+\][\s\S]*?\[\/\1\]/gi) || [])
    .map(q => q.replace(/\[WHY\][\s\S]*?\[\/WHY\]/gi, '').replace(/\s+/g, ' ')));
  return questions(a) === questions(b);
}
async function placeOnCanvas(node, lesson, waiting) {
  if (!(await ensurePendingLessonsLoaded())) return { failed: true };
  const name = node.label || t('Untitled topic');
  const open = () => { if (state.nodes.get(node.id) === node) openTopic(node); };
  const done = result => { if (waiting) { open(); result.open = null; } return result; };
  if (sameLesson(node._sessionTxt, lesson)) return done({ status: 'same', name, open });
  const before = { text: node._sessionTxt, answers: node._sessionAnswers, bonus: node._bonusAnswers, scrollTop: node._scrollTop };
  const replaces = !!(before.text || node._builtinLesson);
  // Answers belong to the questions they were given to; notes and drawings belong to the topic, so they stay.
  setCanvasLesson(node, sameQuestions(before.text, lesson) ? { ...before, text: lesson } : { text: lesson });
  preserveCurrentTreeBeforeReplace();
  if (!replaces) return done({ status: 'added', name, place: state.topic || null, open });
  return done({
    status: 'updated', name,
    undo: () => {
      if (state.nodes.get(node.id) !== node) return;
      setCanvasLesson(node, before);
      preserveCurrentTreeBeforeReplace();
    },
  });
}
async function placeDroppedLesson({ key, lesson, name: fileName }) {
  const check = validateLessonStructure(lesson);
  if (!check.valid) return { problem: check.errors[0] };
  const waitingId = document.getElementById('modal-backdrop').classList.contains('open') ? _modalNodeId : null;
  const onCanvas = [...state.nodes.values()].find(n => slugify(n.slug || n.label) === key);
  if (onCanvas) return placeOnCanvas(onCanvas, lesson, onCanvas.id === waitingId);

  const homes = Object.entries(libraryCache).filter(([, e]) => libraryNodeIds(e).some(id => slugify(id) === key));
  if (!homes.length) {
    // Dropped while the "get this lesson" window is open: it is for that topic, whatever the chat named the file.
    const waiting = waitingId !== null && state.nodes.get(waitingId);
    if (waiting) return placeOnCanvas(waiting, lesson, true);
    return { problem: t('No topic in your trees has the ID "{id}".', { id: key }) };
  }
  if (homes.length > 1) return { problem: t('Several of your trees have this topic. Open the one you want and drop the file again.') };

  const id = homes[0][0], uid = state.accountUser?.uid;
  let stored = null;
  try { stored = await ensureFullLibraryEntry(id); } catch {}
  if (!stored?.data?.nodes || state.accountUser?.uid !== uid) return { problem: t("Couldn't load this tree — check your connection and try again.") };
  const topic = stored.data.nodes.find(n => slugify(n.id) === key);
  const treeName = libraryEntryDisplayName(stored);
  if (!topic) return { problem: t('No topic in your trees has the ID "{id}".', { id: key }) };
  if (sameLesson(topic.content, lesson)) return { status: 'same', name: topic.label, open: () => openStoredTree(id) };
  // Replacing one also means clearing its answers, which only the open tree can do (and undo).
  if (topic.content) return { problem: t('"{name}" already has a different lesson. Open "{tree}" and drop the file again to replace it.', { name: topic.label, tree: treeName }) };
  const data = { ...stored.data, nodes: stored.data.nodes.map(n => (n === topic ? { ...n, content: lesson } : n)) };
  if (!(await storeDroppedEntry(id, { ...stored, savedAt: Date.now(), data }))) return { failed: true };
  return { status: 'added', name: topic.label, place: treeName, open: () => openStoredTree(id) };
}

/* ── one drop, one message ── */
function dropMessage({ status, name, place }) {
  if (status === 'track') return t('Saved study track "{name}"{note}.', { name, note: '' });
  if (status === 'same') return t('"{name}" is already here.', { name });
  if (status === 'updated') return t('Updated "{name}".', { name });
  if (status === 'both') return t('Kept both versions of "{name}" in My Trees.', { name });
  return place ? t('Added "{name}" to "{place}".', { name, place }) : t('Added "{name}" to My Trees.', { name });
}
function reportDrop(results) {
  const placed = results.filter(r => r.status), problems = results.filter(r => r.problem);
  if (results.length === 1) {
    const [r] = results;
    if (r.problem) showToast(`"${r.file}": ${t(r.problem)}`);
    if (!r.status) return; // a failed write has already said so
    const action = r.undo ? { actionLabel: 'Undo', onAction: r.undo } : (r.open ? { actionLabel: 'Open', onAction: r.open } : null);
    showToast(dropMessage(r), r.undo ? 8000 : 4000, action);
    return;
  }
  const changed = placed.filter(r => r.status !== 'same').length;
  if (changed) showToast(t('Placed {n} files.', { n: changed }), 4000);
  else if (placed.length && !problems.length) showToast('Those files are already here.', 4000);
  if (problems.length === 1) showToast(`"${problems[0].file}": ${t(problems[0].problem)}`);
  else if (problems.length) showToast(t("These files didn't fit anywhere: {names}.", { names: problems.map(r => r.file).join(', ') }));
}
const PLACE_DROP = { track: placeDroppedTrack, tree: placeDroppedTree, lesson: placeDroppedLesson };
async function placeDroppedFiles(files) {
  const items = await Promise.all(files.map(async file => {
    if (file.size > DROP_MAX_BYTES) return { kind: 'unknown', name: file.name };
    try { return classifyDrop(file.name, await readDroppedText(file)); } catch { return { kind: 'unknown', name: file.name }; }
  }));
  if (items.some(i => i.kind === 'tree' || i.kind === 'lesson')) {
    if (!libraryReady) await refreshLibraryFromSource();
    if (!(await ensureLibraryReadyForWrite())) return;
  }
  items.sort((a, b) => (DROP_ORDER[a.kind] ?? 9) - (DROP_ORDER[b.kind] ?? 9));
  const results = [];
  for (const item of items) {
    const result = PLACE_DROP[item.kind]
      ? await PLACE_DROP[item.kind](item)
      : { problem: "This isn't a tree, study track or lesson." };
    results.push({ ...result, file: item.name });
  }
  const only = results.length === 1 ? results[0] : null;
  const idle = !state.nodes.size && !mathIsOpen() && !document.getElementById('library-modal-backdrop').classList.contains('open');
  if (only?.treeEntry && idle) { openStoredTree(only.treeEntry); only.open = null; }
  reportDrop(results);
}
function readDroppedText(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.onerror = () => reject(reader.error);
    reader.readAsText(file);
  });
}

/* ── the page as a drop target ── only for files: dragged text and links keep working as usual. */
let dropQueue = Promise.resolve(); // a second drop waits for the first
let dropOutlineTimer = null;
const dragHasFiles = e => [...(e.dataTransfer?.types || [])].includes('Files');
function hideDropOutline() {
  clearTimeout(dropOutlineTimer);
  document.documentElement.classList.remove('file-drag');
}
window.addEventListener('dragover', e => {
  if (!dragHasFiles(e)) return;
  e.preventDefault();
  e.dataTransfer.dropEffect = 'copy';
  document.documentElement.classList.add('file-drag');
  // dragover repeats while a file is over the page; when it stops, the file has left.
  clearTimeout(dropOutlineTimer);
  dropOutlineTimer = setTimeout(hideDropOutline, 400);
});
window.addEventListener('drop', e => {
  if (!dragHasFiles(e)) return;
  e.preventDefault(); // otherwise the browser leaves the page to show the file
  hideDropOutline();
  const files = [...(e.dataTransfer.files || [])];
  if (!files.length) return;
  dropQueue = dropQueue.then(() => placeDroppedFiles(files)).catch(err => {
    console.error('Drop failed:', err);
    showToast("Something went wrong while adding those files. Check My Trees before trying again.");
  });
});
