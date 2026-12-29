/* ═══════════════════════════════════════════════════════════
   progress.js — persistence of per-node progress (done flag, quiz/bonus
   answers, notes, scroll position), independent of the tree's own JSON
   (see io.js): a tree's structure and a learner's progress through it are
   saved separately on purpose (see treeSignature). Also owns the "reset
   progress" control, including its shift-click / long-press "reset every
   tree" variant.

   STORAGE SOURCE: signed out, progress lives in this browser's
   localStorage (PROGRESS_KEY); signed in (account.js/cloud.js) it lives
   under the user's uid in Firebase. refreshProgressFromSource() and
   writeProgressNow() are the only functions that know which is active
   (progressSource); everything else works on the in-memory progressCache.
   window.handleCloudAuthChange (account.js) triggers a refresh on every
   sign-in/out. library.js reads progressCache too, so its done/total
   counts are right for either source.

   MORE THAN ONE DEVICE OR TAB: progressBase remembers what the active source
   held when it was last read or written. Only the difference between that and
   progressCache is ever sent, field by field ("this topic, this question"),
   so a laptop left open since yesterday can't overwrite what a phone did in
   the meantime. mergeProgressChange() decides the rare case where both
   changed the very same field.

   WRITE BATCHING: autoSaveProgress() runs on every done toggle, quiz answer
   and (debounced upstream) notes edit or scroll — far too often to write
   each time, and a synchronous localStorage write mid-scroll shows up as
   stutter. persistProgress() only marks a write pending; the actual write
   happens when the tab is hidden or unloaded, or immediately through
   persistProgressNow() for one-off deliberate actions (seeding a new
   account, reset). Signed in, the unsent changes are first kept in
   localStorage and dropped once Firebase confirms them, so closing the tab,
   losing the network or a failed load never loses them.

   FIREBASE KEY SAFETY: progressCache is keyed by tree signature and then by
   node label — arbitrary text that may contain characters ('.', '#', '$',
   '[', ']', '/') Firebase keys reject. localStorage doesn't care, so only
   the object sent to / read from the cloud goes through
   toFirebaseKey/decodeProgressFromCloud.

   Depends on state.js, toast.js, and viewer.js (closeViewer — only called on
   a click, after everything has loaded).
═══════════════════════════════════════════════════════════ */
const PROGRESS_KEY = 'tree-progress';
const PROGRESS_BATCH_SIZE = 4;
const PROGRESS_REFRESH_TTL_MS = 30000;
const MAX_CLOUD_NOTES = 100000; // database.rules.json rejects longer notes, and one rejected field blocks the whole update

let progressCache  = {};      // in-memory mirror of whichever source is active
let progressBase   = {};      // what that source is known to hold; the difference is what still has to be written
let progressSource = 'local'; // 'local' | 'cloud'
let progressOwner  = null;    // uid that progressCache belongs to, or null for this browser's guest progress
let progressReady = false;
let progressLoadFailed = false;
let progressLoadGen = 0;
let progressLastFetchedAt = 0;
const dirtyProgressTrees = new Set();
let resetAllProgressPending = false;

function readLocalProgress() {
  try { return JSON.parse(localStorage.getItem(PROGRESS_KEY) || '{}'); } catch { return {}; }
}
function writeLocalProgress(obj) {
  try { localStorage.setItem(PROGRESS_KEY, JSON.stringify(obj)); return true; }
  catch {
    showToast("Couldn't save your progress — this browser's storage is full or blocked. Signing in stores it in your account instead.");
    return false;
  }
}

/* ── field-by-field changes ──
   A change is { path, from, value }: path is [tree, topic, field] or, for
   answers, [tree, topic, field, question]; value null means removed. */
const ANSWER_FIELDS = ['sessionAnswers', 'bonusAnswers'];
const cloneProgress = v => (v == null ? v : JSON.parse(JSON.stringify(v)));
// Key order differs between this browser and Firebase, so compare with sorted keys.
function progressValueKey(value) {
  return JSON.stringify(value ?? null, (_, v) => (v && typeof v === 'object' && !Array.isArray(v)
    ? Object.fromEntries(Object.entries(v).sort(([a], [b]) => (a < b ? -1 : 1))) : v));
}
function diffProgress(base, current, treeKeys) {
  const changes = [];
  const walk = (from, value, path) => {
    const splits = path.length < 3 || (path.length === 3 && ANSWER_FIELDS.includes(path[2]));
    if (splits && value && typeof value === 'object') {
      const before = from && typeof from === 'object' ? from : {};
      for (const key of new Set([...Object.keys(before), ...Object.keys(value)])) walk(before[key], value[key], [...path, key]);
    } else if (progressValueKey(from) !== progressValueKey(value)) {
      changes.push({ path, from: cloneProgress(from) ?? null, value: cloneProgress(value) ?? null });
    }
  };
  for (const key of treeKeys) walk(base[key], current[key], [key]);
  return changes;
}
function setProgressAt(root, path, value) {
  if (value == null) {
    const parents = [root];
    for (const key of path.slice(0, -1)) {
      const next = parents.at(-1)[key];
      if (!next || typeof next !== 'object') return;
      parents.push(next);
    }
    // Drop containers this leaves empty, the way Firebase does.
    for (let i = path.length - 1; i >= 0; i--) {
      delete parents[i][path[i]];
      if (Object.keys(parents[i]).length) break;
    }
    return;
  }
  let at = root;
  for (const key of path.slice(0, -1)) {
    if (!at[key] || typeof at[key] !== 'object') at[key] = {};
    at = at[key];
  }
  at[path.at(-1)] = cloneProgress(value);
}
// Applies a change to a copy that may have moved on since the change was made.
function mergeProgressChange(root, { path, from, value }) {
  const theirs = path.reduce((at, key) => at?.[key], root) ?? null;
  const changedByBoth = theirs !== null && progressValueKey(theirs) !== progressValueKey(from) && progressValueKey(theirs) !== progressValueKey(value);
  setProgressAt(root, path, changedByBoth ? combineProgressValues(path[2], theirs, value) : value);
}
function combineProgressValues(field, theirs, mine) {
  if (mine == null) return theirs; // never let an old removal delete something newer
  if (field === 'done') return theirs || mine;
  if (field === 'scrollTop') return mine;
  if (field === 'notes') {
    if (theirs.includes(mine)) return theirs;
    return mine.includes(theirs) ? mine : `${theirs}\n\n${mine}`;
  }
  if (field === 'drawing' && Array.isArray(theirs) && Array.isArray(mine)) {
    const known = new Set(theirs.map(progressValueKey));
    return [...theirs, ...mine.filter(stroke => !known.has(progressValueKey(stroke)))];
  }
  return theirs;
}

/* ── changes waiting for the account ── */
function unsentProgressKey(uid) { return 'tree-progress-unsent-' + uid; }
function readUnsentProgress(uid) {
  try {
    const list = JSON.parse(localStorage.getItem(unsentProgressKey(uid)) || '[]');
    return Array.isArray(list) ? list.filter(c => Array.isArray(c?.path) && c.path.length) : [];
  } catch { return []; }
}
function keepUnsentProgress(uid) {
  if (!uid) return;
  // Until the account's progress has loaded, earlier leftovers haven't been merged in yet, so keep them too.
  const byPath = new Map((progressReady ? [] : readUnsentProgress(uid)).map(c => [c.path.join('\n'), c]));
  for (const change of diffProgress(progressBase, progressCache, dirtyProgressTrees)) {
    const key = change.path.join('\n');
    byPath.set(key, byPath.has(key) ? { ...change, from: byPath.get(key).from } : change);
  }
  try {
    if (byPath.size) localStorage.setItem(unsentProgressKey(uid), JSON.stringify([...byPath.values()]));
    else localStorage.removeItem(unsentProgressKey(uid));
  } catch {}
}

/* ── Firebase key sanitization (cloud storage only) ──
   encodeURIComponent escapes '#', '$', '[', ']', '/'; '.' survives it, so it
   needs its own pass. */
function toFirebaseKey(k)   { return encodeURIComponent(String(k)).replace(/\./g, '%2E'); }
function fromFirebaseKey(k) { try { return decodeURIComponent(k); } catch { return k; } }
function decodeTreeProgressFromCloud(treeObj) {
  const perNode = {};
  for (const [encLabel, rec] of Object.entries(treeObj || {})) {
    if (!rec || typeof rec !== 'object') continue;
    const out = { ...rec };
    // Firebase hands maps keyed 1, 2, 3 back as sparse arrays.
    for (const field of ANSWER_FIELDS) {
      if (Array.isArray(out[field])) out[field] = Object.fromEntries(Object.entries(out[field]).filter(([, v]) => v != null));
    }
    perNode[fromFirebaseKey(encLabel)] = out;
  }
  return perNode;
}
function decodeProgressFromCloud(obj) {
  const out = {};
  for (const encSig of Object.keys(obj || {})) {
    out[fromFirebaseKey(encSig)] = decodeTreeProgressFromCloud(obj[encSig]);
  }
  return out;
}

/* Identifies "this tree" across re-exports and small edits without matching
   labels against every other tree ever loaded: the sorted set of root labels.
   Without it a node named "Chain Rule" could show as complete on an unrelated
   tree that once used the same label. */
function treeSignature() {
  const roots = [];
  state.nodes.forEach((n, id) => { if (prereqsOf(id).length === 0) roots.push(String(n.label ?? '').trim().toLowerCase()); });
  return roots.sort().join('|') || '(empty)';
}

/* Built-in catalog trees use their stable builtinId ("builtin:<id>") and node
   slugs across languages; custom trees use a stable UUID ("tree:<treeId>") and
   node slugs so renaming a root or topic never orphans progress. Legacy
   root-label signatures and node labels remain supported on read for
   backward-compatible migration. */
function progressTreeKey() {
  if (state.builtinId) {
    return typeof getCatalogTreeId === 'function' ? getCatalogTreeId(state.builtinId) : `builtin:${state.builtinId}`;
  }
  if (state.treeId) return `tree:${state.treeId}`;
  return treeSignature();
}
function progressNodeKey(node) {
  return typeof ensureNodeSlug === 'function' ? ensureNodeSlug(node) : (node.slug || node.label);
}
function legacyProgressTreeKeys() {
  const keys = [];
  const add = k => { if (k && !keys.includes(k)) keys.push(k); };
  add(treeSignature());
  if (state.builtinId && typeof getCatalogEntry === 'function') {
    const meta = getCatalogEntry(state.builtinId);
    if (meta?.signature) add(meta.signature);
    for (const loc of Object.values(meta?.locales || {})) {
      if (loc?.signature) add(loc.signature);
    }
  }
  if (!state.builtinId && state.collectionId) {
    add(typeof getCatalogTreeId === 'function' ? getCatalogTreeId(state.collectionId) : `builtin:${state.collectionId}`);
  }
  return keys;
}
function lookupNodeProgress(treeRec, node) {
  if (!treeRec || typeof treeRec !== 'object') return null;
  if (node.slug && Object.hasOwn(treeRec, node.slug)) return treeRec[node.slug];
  if (node.label && Object.hasOwn(treeRec, node.label)) return treeRec[node.label];
  return null;
}

function applyProgressToActiveTree({ preserveViewer = false } = {}) {
  if (!state.nodes.size) return;
  const viewerEl = document.getElementById('session-viewer');
  const viewerWasOpen = preserveViewer && !!viewerEl?.classList.contains('sv-open')
    && typeof viewer !== 'undefined' && viewer.nodeId != null && state.nodes.has(viewer.nodeId);
  const openId = viewerWasOpen ? viewer.nodeId : null;
  const openNode = viewerWasOpen ? state.nodes.get(openId) : null;
  const beforeAnswers = openNode ? JSON.stringify({
    a: openNode._sessionAnswers || null,
    b: openNode._bonusAnswers || null,
  }) : null;
  const beforeNotes = openNode ? (openNode._notes || '') : null;
  const beforeDrawing = openNode ? JSON.stringify(openNode._drawing || null) : null;

  state.nodes.forEach(clearNodeProgressFields);
  autoRestoreProgress();
  if (viewerWasOpen && openNode) {
    const afterAnswers = JSON.stringify({
      a: openNode._sessionAnswers || null,
      b: openNode._bonusAnswers || null,
    });
    if (afterAnswers !== beforeAnswers && openNode._sessionTxt && typeof openViewer === 'function') {
      openViewer(openNode._sessionTxt, openId);
    } else {
      const notesTa = document.getElementById('sv-notes-ta');
      if (notesTa && (openNode._notes || '') !== beforeNotes && document.activeElement !== notesTa) {
        showNotesText(openNode._notes || '');
      }
      if (JSON.stringify(openNode._drawing || null) !== beforeDrawing && typeof renderNotesDrawing === 'function') {
        renderNotesDrawing();
      }
      if (typeof fitNotesPaper === 'function') fitNotesPaper();
    }
  } else {
    if (typeof closeViewer === 'function') closeViewer();
    if (typeof viewer !== 'undefined') viewer.nodeId = null; // see the reset handler below
  }
  updateAllStatuses();
}

function refreshLibraryGridIfOpen() {
  if (document.getElementById('library-modal-backdrop')?.classList.contains('open') && typeof renderLibraryGrid === 'function') {
    renderLibraryGrid();
  }
}

/* Takes one tree's progress as the source has it now and re-applies whatever
   this tab (or an earlier visit that never got through) changed on top. */
function adoptTreeProgress(key, stored, unsent = []) {
  const merged = { [key]: cloneProgress(stored) || {} };
  const changes = [...unsent.filter(c => c.path[0] === key), ...diffProgress(progressBase, progressCache, [key])];
  changes.forEach(change => mergeProgressChange(merged, change));
  progressBase[key] = cloneProgress(stored) || {};
  progressCache[key] = merged[key] || {};
  if (!Object.keys(progressCache[key]).length) delete progressCache[key];
  if (diffProgress(progressBase, progressCache, [key]).length) dirtyProgressTrees.add(key);
  else dirtyProgressTrees.delete(key);
}

// Which progress records the open tree reads from: its own key, then older ones.
function activeProgressKeys() {
  return state.nodes.size ? [...new Set([progressTreeKey(), ...legacyProgressTreeKeys()])] : [];
}
function activeProgressSnapshot() {
  return progressValueKey(activeProgressKeys().map(k => progressCache[k]));
}

/* A signed-in session drawn from the local cache starts with the progress that
   was on screen last time, before the account's own copy has arrived. */
function startWithCachedProgress(uid, treeRecord) {
  progressSource = 'cloud';
  progressOwner = uid;
  progressReady = false;
  dirtyProgressTrees.clear();
  progressCache = {};
  if (treeRecord && Object.keys(treeRecord).length) progressCache[progressTreeKey()] = cloneProgress(treeRecord);
  progressBase = cloneProgress(progressCache);
}

/* ── source switching ──
   Called once at load (guest view, so progress works before Firebase has
   resolved a persisted session), by handleCloudAuthChange on every
   sign-in/out, and again when a signed-in tab comes back into view. */
async function refreshProgressFromSource() {
  const gen = ++progressLoadGen;
  if (!state.accountUser) {
    progressSource = 'local';
    progressOwner = null;
    progressReady = true;
    progressLoadFailed = false;
    dirtyProgressTrees.clear();
    resetAllProgressPending = false;
    progressCache = readLocalProgress();
    progressBase = cloneProgress(progressCache);
    // The data may have just changed under the tree on screen (e.g. signing out
    // mid-session): clear every node's in-memory progress, then restore from the
    // new source, so a node done under the old source doesn't stay stuck done.
    applyProgressToActiveTree();
    refreshLibraryGridIfOpen();
    return;
  }

  const uid = state.accountUser.uid;
  const isStale = () => gen !== progressLoadGen || state.accountUser?.uid !== uid;
  const firstLoad = progressSource !== 'cloud' || progressOwner !== uid || !progressLastFetchedAt;
  if (progressSource !== 'cloud' || progressOwner !== uid) {
    progressCache = {};
    progressBase = {};
    dirtyProgressTrees.clear();
    resetAllProgressPending = false;
    progressLastFetchedAt = 0;
  }
  progressSource = 'cloud';
  progressOwner = uid;
  if (resetAllProgressPending) {
    await persistProgressNow();
    if (isStale() || resetAllProgressPending) return;
  }
  progressReady = false;
  progressLoadFailed = false;
  if (typeof flushViewerSaves === 'function') flushViewerSaves(); // notes typed a moment ago count as local changes
  const unsent = readUnsentProgress(uid);
  const seen = new Set();
  const adopt = (key, stored) => { seen.add(key); adoptTreeProgress(key, stored, unsent); };
  const redraw = before => { if (firstLoad || activeProgressSnapshot() !== before) applyProgressToActiveTree({ preserveViewer: true }); };

  try {
    let keys = null;
    if (typeof window.cloud?.getProgressKeys === 'function') {
      try { keys = await window.cloud.getProgressKeys(uid); } catch { keys = null; }
      if (isStale()) return;
    }
    if (Array.isArray(keys)) {
      const loadBatch = async batch => {
        const results = await Promise.all(batch.map(enc => window.cloud.getProgressForTree(uid, enc).then(val => [enc, val])));
        if (isStale()) return false;
        for (const [enc, val] of results) adopt(fromFirebaseKey(enc), decodeTreeProgressFromCloud(val));
        return true;
      };
      // The open tree first, so its completions show without waiting for every other tree.
      const active = [...new Set(activeProgressKeys().map(toFirebaseKey))].filter(enc => keys.includes(enc));
      const before = activeProgressSnapshot();
      if (active.length && !(await loadBatch(active))) return;
      redraw(before);
      refreshLibraryGridIfOpen();
      const remaining = keys.filter(enc => !active.includes(enc));
      for (let i = 0; i < remaining.length; i += PROGRESS_BATCH_SIZE) {
        if (!(await loadBatch(remaining.slice(i, i + PROGRESS_BATCH_SIZE)))) return;
        refreshLibraryGridIfOpen();
      }
    } else {
      const data = decodeProgressFromCloud(await window.cloud.getProgress(uid));
      if (isStale()) return;
      const before = activeProgressSnapshot();
      for (const key of Object.keys(data)) adopt(key, data[key]);
      redraw(before);
    }
  } catch (e) {
    if (isStale()) return;
    console.error('Could not load cloud progress:', e);
    progressLoadFailed = true;
    if (firstLoad) showToast("Couldn't load your progress from your account. What you do now is kept in this browser and synced once it reconnects.");
    return;
  }

  const before = activeProgressSnapshot();
  const isEmptyAccount = !seen.size;
  // Trees the account has nothing for: either only changed here, or reset on another device.
  for (const key of new Set([...Object.keys(progressCache), ...unsent.map(c => c.path[0])])) {
    if (!seen.has(key)) adoptTreeProgress(key, null, unsent);
  }
  // Signing in brings along what was done in this browser as a guest.
  if (isEmptyAccount || (state.accountUser.isNewSignIn && !state.accountUser.guestProgressMerged)) {
    state.accountUser.guestProgressMerged = true;
    const guest = readLocalProgress();
    for (const change of diffProgress({}, guest, Object.keys(guest))) {
      mergeProgressChange(progressCache, change);
      dirtyProgressTrees.add(change.path[0]);
    }
  }
  progressReady = true;
  progressLastFetchedAt = Date.now();
  if (activeProgressSnapshot() !== before) applyProgressToActiveTree({ preserveViewer: true });
  refreshLibraryGridIfOpen();
  if (dirtyProgressTrees.size) await persistProgressNow();
}

function refreshProgressIfStale() {
  if (!state.accountUser || progressSource !== 'cloud') return;
  if (!progressReady && !progressLoadFailed) return; // already loading
  if (progressReady && Date.now() - progressLastFetchedAt < PROGRESS_REFRESH_TTL_MS) return;
  void refreshProgressFromSource();
}

// After a write, whatever was sent is what the source holds.
function settleWrittenProgress(sent) {
  for (const [key, record] of sent) {
    if (record) progressBase[key] = record; else delete progressBase[key];
    if (!diffProgress(progressBase, progressCache, [key]).length) dirtyProgressTrees.delete(key);
  }
}

async function writeProgressToCloud() {
  const uid = progressOwner;
  if (!resetAllProgressPending) keepUnsentProgress(uid);
  // Never write to an account whose progress hasn't loaded: there is nothing to compare against yet.
  if (!state.accountUser || state.accountUser.uid !== uid || !progressReady) return false;
  try {
    if (resetAllProgressPending) {
      await window.cloud.setProgress(uid, {});
      resetAllProgressPending = false;
      progressBase = {};
      keepUnsentProgress(uid);
      if (!dirtyProgressTrees.size) return true;
    }
    const sent = [...dirtyProgressTrees].map(key => [key, cloneProgress(progressCache[key])]);
    const patch = {};
    for (const { path, value } of diffProgress(progressBase, progressCache, dirtyProgressTrees)) {
      patch[path.map(toFirebaseKey).join('/')] = path[2] === 'notes' && value ? value.slice(0, MAX_CLOUD_NOTES) : value;
    }
    if (Object.keys(patch).length) await window.cloud.patchProgress(uid, patch);
    if (progressOwner !== uid) return true;
    settleWrittenProgress(sent);
    keepUnsentProgress(uid);
    return true;
  } catch (e) {
    console.error('Cloud progress save failed:', e);
    showToast("Couldn't sync your progress to your account. It's kept in this browser and will be sent next time.");
    return false;
  }
}

function writeProgressToBrowser() {
  // Read again right before writing: another tab may have saved since.
  const stored = resetAllProgressPending ? {} : readLocalProgress();
  if (resetAllProgressPending) progressBase = {};
  diffProgress(progressBase, progressCache, dirtyProgressTrees).forEach(change => mergeProgressChange(stored, change));
  if (!writeLocalProgress(stored)) return false;
  resetAllProgressPending = false;
  settleWrittenProgress([...dirtyProgressTrees].map(key => [key, cloneProgress(progressCache[key])]));
  return true;
}

/* Writes to whichever source is active; resolves to whether it succeeded.
   The local branch runs synchronously, which matters on pagehide. */
function writeProgressNow() {
  if (progressSource === 'cloud') return writeProgressToCloud();
  return Promise.resolve(writeProgressToBrowser());
}

let progressPending = false;

/* Sends the pending write now — on tab-hide/unload, before sign-out, and
   safe to call when nothing is pending. A failure re-marks it pending. */
async function flushProgress() {
  if (!progressPending) return;
  progressPending = false;
  if (!(await writeProgressNow())) progressPending = true;
}

function persistProgress() { progressPending = true; }

async function persistProgressNow() {
  progressPending = false;
  if (!(await writeProgressNow())) progressPending = true;
}

// pagehide is more reliable than beforeunload on mobile/Safari, so wire both
// events that mean "this tab is going away or out of view". Neither guarantees
// a network write finishes (there's no sendBeacon for Firebase RTDB), but the
// local copy is written synchronously first.
function saveProgressBeforeLeaving() {
  if (typeof flushViewerSaves === 'function') flushViewerSaves();
  void flushProgress();
}
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'hidden') saveProgressBeforeLeaving();
  else refreshProgressIfStale();
});
window.addEventListener('pagehide', saveProgressBeforeLeaving);
window.addEventListener('online', () => { if (progressLoadFailed || progressPending) refreshProgressIfStale(); });
// Another tab of this browser saved guest progress.
window.addEventListener('storage', e => {
  if (e.key !== PROGRESS_KEY || progressSource !== 'local') return;
  if (typeof flushViewerSaves === 'function') flushViewerSaves();
  const stored = readLocalProgress(), before = activeProgressSnapshot();
  for (const key of new Set([...Object.keys(progressCache), ...Object.keys(stored)])) adoptTreeProgress(key, stored[key]);
  if (activeProgressSnapshot() !== before) applyProgressToActiveTree({ preserveViewer: true });
  refreshLibraryGridIfOpen();
});

function nodeProgressRecord(node) {
  const rec = {};
  if (node.done) rec.done = true;
  if (node._sessionAnswers && Object.keys(node._sessionAnswers).length) rec.sessionAnswers = node._sessionAnswers;
  if (node._bonusAnswers && Object.keys(node._bonusAnswers).length) rec.bonusAnswers = node._bonusAnswers;
  if (node._notes) rec.notes = node._notes;
  if (node._drawing?.length) rec.drawing = node._drawing;
  if (node._scrollTop != null) rec.scrollTop = node._scrollTop;
  return rec;
}
const isEmptyProgressRecord = rec => !Object.keys(rec).length;

/* Serializes every node into its record under this tree's stable key, then
   marks a write pending. Called on any change worth remembering. */
function autoSaveProgress() {
  if (!state.nodes.size) return;
  if (!state.builtinId && typeof ensureTreeId === 'function') ensureTreeId();
  const key = progressTreeKey();
  const older = legacyProgressTreeKeys().map(k => progressCache[k]).filter(Boolean);
  // Records for topics this copy of the tree doesn't have (added on another device) stay as they are.
  const perNode = { ...progressCache[key] };
  state.nodes.forEach(node => {
    const slug = progressNodeKey(node), rec = nodeProgressRecord(node);
    // "Not done" is only worth stating where some record says otherwise and has to be
    // overruled; sent on its own it would undo a completion from another device.
    const recorded = [progressCache[key], ...older].some(tree => lookupNodeProgress(tree, node)?.done !== undefined);
    if (!rec.done && recorded) rec.done = false;
    if (!isEmptyProgressRecord(rec) || perNode[slug]) perNode[slug] = rec;
  });
  progressCache[key] = perNode;
  dirtyProgressTrees.add(key);
  persistProgress();
}

// A deleted topic takes its progress with it, so a new topic with the same name starts clean.
function forgetNodeProgress(node) {
  const record = progressCache[progressTreeKey()];
  const slug = progressNodeKey(node);
  if (!record || !Object.hasOwn(record, slug)) return;
  const { [slug]: _, ...rest } = record;
  progressCache[progressTreeKey()] = rest;
  dirtyProgressTrees.add(progressTreeKey());
  persistProgress();
}

/* Restores each node's record (done flag, answers, notes, scroll) from progressCache,
   checking stable treeId/builtinId keys first and falling back to legacy signature
   and label keys for seamless backward-compatible migration. */
function autoRestoreProgress(skipStatusUpdate = false) {
  const candidateRecs = [];
  const seen = new Set();
  for (const k of [progressTreeKey(), ...legacyProgressTreeKeys()]) {
    if (!k || seen.has(k)) continue;
    seen.add(k);
    if (progressCache[k]) candidateRecs.push(progressCache[k]);
  }
  if (!candidateRecs.length) return;
  let changed = false;
  state.nodes.forEach(node => {
    let rec = null;
    for (const treeRec of candidateRecs) {
      rec = lookupNodeProgress(treeRec, node);
      if (rec) break;
    }
    if (!rec) return;
    if (rec.done) { node.done = true; changed = true; }
    if (rec.sessionAnswers) node._sessionAnswers = rec.sessionAnswers;
    if (rec.bonusAnswers)   node._bonusAnswers   = rec.bonusAnswers;
    if (rec.notes)          node._notes          = rec.notes;
    if (Array.isArray(rec.drawing)) node._drawing = rec.drawing;
    if (rec.scrollTop != null) node._scrollTop   = rec.scrollTop;
  });
  if (changed && !skipStatusUpdate) updateAllStatuses();
}

/* ── reset progress ──
   Account dropdown -> Reset tree progress resets only the open tree.
   Resetting every tree across the browser/account lives explicitly in the
   Account modal (#btn-reset-all-progress) behind a confirmation dialog. */
const btnResetProgress = document.getElementById('menu-reset-progress');
const btnResetAllProgress = document.getElementById('btn-reset-all-progress');

function clearNodeProgressFields(node) {
  node.done = false;
  delete node._sessionAnswers;
  delete node._bonusAnswers;
  delete node._notes;
  delete node._drawing;
  delete node._scrollTop;
}

async function performProgressReset(resetAll, event = null) {
  if (resetAll) {
    const ok = await appConfirm({
      title: t('Reset all progress'),
      message: t(`Reset progress on every tree${state.accountUser ? ', including the copy synced to your account' : ''}? This can't be undone.`),
      confirmLabel: t('Reset all'),
      danger: true,
      shiftBypass: false,
      event,
    });
    if (!ok) return;
  }

  if (progressSource === 'cloud' && state.accountUser && !progressReady) {
    showToast("Your account's progress hasn't loaded yet — check your connection and try again.");
    return;
  }
  if (resetAll) {
    progressCache = {};
    dirtyProgressTrees.clear();
    resetAllProgressPending = true;
    if (progressSource === 'cloud') writeLocalProgress({}); // or the guest copy would come back at the next sign-in
  } else {
    const keys = new Set([progressTreeKey(), ...legacyProgressTreeKeys()]);
    for (const k of keys) {
      if (Object.hasOwn(progressCache, k) || k === progressTreeKey()) {
        delete progressCache[k];
        dirtyProgressTrees.add(k);
      }
    }
  }
  state.nodes.forEach(clearNodeProgressFields);
  await persistProgressNow();
  closeViewer();
  // closeViewer() leaves viewer.nodeId alone so reopening the SAME session
  // normally skips a rebuild. After a reset that shortcut would re-reveal the
  // stale answers/notes still in the DOM, so force a real rebuild next time.
  viewer.nodeId = null;
  updateAllStatuses();
  if (resetAll && typeof closeAccountModal === 'function') closeAccountModal();
}

btnResetProgress.addEventListener('click', e => { void performProgressReset(false, e); });
if (btnResetAllProgress) {
  btnResetAllProgress.addEventListener('click', e => { void performProgressReset(true, e); });
}

// Guest view is available immediately; refreshed again when Firebase reports
// a signed-in session (see handleCloudAuthChange in account.js).
refreshProgressFromSource();
