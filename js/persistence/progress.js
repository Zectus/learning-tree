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

   WRITE BATCHING: autoSaveProgress() runs on every done toggle, quiz answer
   and (debounced upstream) notes edit or scroll — far too often to write
   each time, and a synchronous localStorage write mid-scroll shows up as
   stutter. persistProgress() only marks a write pending; the actual write
   happens when the tab is hidden or unloaded, or immediately through
   persistProgressNow() for one-off deliberate actions (seeding a new
   account, reset). A failed write leaves the write pending so a later flush
   retries it.

   FIREBASE KEY SAFETY: progressCache is keyed by tree signature and then by
   node label — arbitrary text that may contain characters ('.', '#', '$',
   '[', ']', '/') Firebase keys reject. localStorage doesn't care, so only
   the object sent to / read from the cloud goes through
   encodeProgressForCloud/decodeProgressFromCloud.

   Depends on state.js, toast.js, and viewer.js (closeViewer — only called on
   a click, after everything has loaded).
═══════════════════════════════════════════════════════════ */
const PROGRESS_KEY = 'tree-progress';
const PROGRESS_BATCH_SIZE = 4;

let progressCache  = {};      // in-memory mirror of whichever source is active
let progressSource = 'local'; // 'local' | 'cloud'
let progressReady = false;
let progressLoadFailed = false;
let progressLoadGen = 0;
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

/* ── Firebase key sanitization (cloud storage only) ──
   encodeURIComponent escapes '#', '$', '[', ']', '/'; '.' survives it, so it
   needs its own pass. */
function toFirebaseKey(k)   { return encodeURIComponent(String(k)).replace(/\./g, '%2E'); }
function fromFirebaseKey(k) { try { return decodeURIComponent(k); } catch { return k; } }
function encodeTreeProgressForCloud(treeRec) {
  const perNode = {};
  for (const label of Object.keys(treeRec || {})) {
    // Records can hold `undefined` fields; JSON.stringify drops them for
    // localStorage, but Firebase's set()/update() rejects them, so round-trip here.
    perNode[toFirebaseKey(label)] = JSON.parse(JSON.stringify(treeRec[label]));
  }
  return perNode;
}
function encodeProgressForCloud(cache) {
  const out = {};
  for (const sig of Object.keys(cache)) {
    out[toFirebaseKey(sig)] = encodeTreeProgressForCloud(cache[sig]);
  }
  return out;
}
function decodeTreeProgressFromCloud(treeObj) {
  const perNode = {};
  for (const encLabel of Object.keys(treeObj || {})) perNode[fromFirebaseKey(encLabel)] = treeObj[encLabel];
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
        notesTa.value = openNode._notes || '';
      }
      if (JSON.stringify(openNode._drawing || null) !== beforeDrawing && typeof renderNotesDrawing === 'function') {
        renderNotesDrawing();
      }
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

/* ── source switching ──
   Called once at load (guest view, so progress works before Firebase has
   resolved a persisted session) and by handleCloudAuthChange on every
   sign-in/out. */
async function refreshProgressFromSource() {
  if (state.tutorialActive) return;
  const gen = ++progressLoadGen;
  if (state.accountUser) {
    const uid = state.accountUser.uid;
    const isStale = () => gen !== progressLoadGen || state.accountUser?.uid !== uid;
    progressSource = 'cloud';
    progressReady = false;
    progressLoadFailed = false;
    dirtyProgressTrees.clear();
    resetAllProgressPending = false;
    let restoredActiveTree = false;
    try {
      const hasGranular = typeof window.cloud?.getProgressKeys === 'function'
        && typeof window.cloud?.getProgressForTree === 'function';
      let loadedGranular = false;

      if (hasGranular) {
        let keys = null;
        try { keys = await window.cloud.getProgressKeys(uid); } catch { keys = null; }
        if (isStale()) return;
        if (state.tutorialActive) { state.tutorialRefreshProgress = true; return; }
        if (Array.isArray(keys)) {
          loadedGranular = true;
          progressCache = {};
          const keySet = new Set(keys);
          const activeEncoded = [];
          if (state.nodes.size) {
            const candidates = [progressTreeKey(), ...legacyProgressTreeKeys()];
            for (const c of candidates) {
              const enc = toFirebaseKey(c);
              if (keySet.has(enc) && !activeEncoded.includes(enc)) activeEncoded.push(enc);
            }
          }
          if (activeEncoded.length) {
            const activeResults = await Promise.all(activeEncoded.map(enc =>
              window.cloud.getProgressForTree(uid, enc).then(val => ({ enc, val }))
            ));
            if (isStale()) return;
            if (state.tutorialActive) { state.tutorialRefreshProgress = true; return; }
            for (const { enc, val } of activeResults) {
              const sig = fromFirebaseKey(enc);
              if (val && typeof val === 'object' && !dirtyProgressTrees.has(sig)) {
                progressCache[sig] = decodeTreeProgressFromCloud(val);
              }
            }
            applyProgressToActiveTree({ preserveViewer: true });
            restoredActiveTree = true;
            refreshLibraryGridIfOpen();
          } else if (state.nodes.size) {
            applyProgressToActiveTree({ preserveViewer: true });
            restoredActiveTree = true;
          }

          const remaining = keys.filter(enc => !activeEncoded.includes(enc));
          for (let i = 0; i < remaining.length; i += PROGRESS_BATCH_SIZE) {
            const batch = remaining.slice(i, i + PROGRESS_BATCH_SIZE);
            const results = await Promise.all(batch.map(enc =>
              window.cloud.getProgressForTree(uid, enc).then(val => ({ enc, val }))
            ));
            if (isStale()) return;
            if (state.tutorialActive) { state.tutorialRefreshProgress = true; return; }
            for (const { enc, val } of results) {
              const sig = fromFirebaseKey(enc);
              if (val && typeof val === 'object' && !dirtyProgressTrees.has(sig)) {
                progressCache[sig] = decodeTreeProgressFromCloud(val);
              }
            }
            refreshLibraryGridIfOpen();
          }
          progressReady = true;
        }
      }

      if (!loadedGranular) {
        const data = await window.cloud.getProgress(uid);
        if (isStale()) return;
        if (state.tutorialActive) { state.tutorialRefreshProgress = true; return; }
        progressCache = decodeProgressFromCloud(data);
        progressReady = true;
      }
    } catch (e) {
      if (isStale()) return;
      if (state.tutorialActive) { state.tutorialRefreshProgress = true; return; }
      console.error('Could not load cloud progress:', e);
      progressLoadFailed = true;
      progressReady = false;
      progressCache = {};
      showToast("Couldn't load your progress from your account — changes won't sync until it reconnects.");
      return;
    }
    // A fresh account with no cloud progress (confirmed by a successful load)
    // gets local guest progress merged up per tree rather than orphaned.
    if (Object.keys(progressCache).length === 0) {
      const local = readLocalProgress();
      const localSigs = Object.keys(local);
      if (localSigs.length > 0) {
        progressCache = local;
        localSigs.forEach(sig => dirtyProgressTrees.add(sig));
        await persistProgressNow();
        if (isStale()) return;
        restoredActiveTree = false;
      }
    }
    if (isStale()) return;
    if (state.tutorialActive) { state.tutorialRefreshProgress = true; return; }
    if (!restoredActiveTree) applyProgressToActiveTree({ preserveViewer: true });
    refreshLibraryGridIfOpen();
    return;
  } else {
    progressSource = 'local';
    progressReady = true;
    progressLoadFailed = false;
    dirtyProgressTrees.clear();
    resetAllProgressPending = false;
    progressCache = readLocalProgress();
  }

  if (state.tutorialActive) { state.tutorialRefreshProgress = true; return; }
  // The data may have just changed under the tree on screen (e.g. signing in
  // mid-session): clear every node's in-memory progress, then restore from the
  // new source, so a node done under the old source doesn't stay stuck done.
  applyProgressToActiveTree();
  refreshLibraryGridIfOpen();
}

async function writeProgressToCloud() {
  if (!state.accountUser) return false;
  if (!progressReady) return false; // never overwrite cloud after a failed/incomplete load
  const uid = state.accountUser.uid;
  try {
    if (resetAllProgressPending) {
      await window.cloud.setProgress(uid, {});
      resetAllProgressPending = false;
      return true;
    }
    if (dirtyProgressTrees.size > 0) {
      const sigs = [...dirtyProgressTrees];
      const patch = {};
      const sentSnapshots = new Map();
      for (const sig of sigs) {
        const hasTree = Object.hasOwn(progressCache, sig);
        sentSnapshots.set(sig, JSON.stringify(hasTree ? progressCache[sig] : null));
        patch[toFirebaseKey(sig)] = hasTree ? encodeTreeProgressForCloud(progressCache[sig]) : null;
      }
      if (typeof window.cloud.updateProgressTrees === 'function') {
        await window.cloud.updateProgressTrees(uid, patch);
      } else if (typeof window.cloud.setProgressForTree === 'function') {
        for (const sig of sigs) {
          const encSig = toFirebaseKey(sig);
          if (patch[encSig] === null && typeof window.cloud.removeProgressForTree === 'function') {
            await window.cloud.removeProgressForTree(uid, encSig);
          } else {
            await window.cloud.setProgressForTree(uid, encSig, patch[encSig]);
          }
        }
      } else {
        await window.cloud.setProgress(uid, encodeProgressForCloud(progressCache));
      }
      for (const sig of sigs) {
        const current = JSON.stringify(Object.hasOwn(progressCache, sig) ? progressCache[sig] : null);
        if (current === sentSnapshots.get(sig)) dirtyProgressTrees.delete(sig);
      }
      return true;
    }
    await window.cloud.setProgress(uid, encodeProgressForCloud(progressCache));
    return true;
  } catch (e) {
    console.error('Cloud progress save failed:', e);
    showToast("Couldn't sync your progress to your account. It will retry the next time the page is hidden or closed.");
    return false;
  }
}

/* Writes to whichever source is active; resolves to whether it succeeded.
   The local branch runs synchronously, which matters on pagehide. */
function writeProgressNow() {
  if (progressSource === 'cloud' && state.accountUser) return writeProgressToCloud();
  return Promise.resolve(writeLocalProgress(progressCache));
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
// local write is synchronous.
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'hidden') flushProgress();
});
window.addEventListener('pagehide', () => { flushProgress(); });

/* Serializes every node into its record under this tree's stable key, then
   marks a write pending. Called on any change worth remembering. */
function autoSaveProgress() {
  if (state.tutorialActive) return;
  if (!state.builtinId && typeof ensureTreeId === 'function') ensureTreeId();
  const perNode = {};
  state.nodes.forEach(node => {
    perNode[progressNodeKey(node)] = {
      done:           !!node.done,
      sessionAnswers: node._sessionAnswers || undefined,
      bonusAnswers:   node._bonusAnswers   || undefined,
      notes:          node._notes          || undefined,
      drawing:        node._drawing?.length ? node._drawing : undefined,
      scrollTop:      node._scrollTop,
    };
  });
  const key = progressTreeKey();
  progressCache[key] = perNode;
  dirtyProgressTrees.add(key);
  resetAllProgressPending = false;
  persistProgress();
}

/* Restores each node's record (done flag, answers, notes, scroll) from progressCache,
   checking stable treeId/builtinId keys first and falling back to legacy signature
   and label keys for seamless backward-compatible migration. */
function autoRestoreProgress(skipStatusUpdate = false) {
  if (state.tutorialActive) return;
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
    showToast("Couldn't load your progress from your account — changes won't sync until it reconnects.");
    return;
  }
  if (resetAll) {
    progressCache = {};
    dirtyProgressTrees.clear();
    resetAllProgressPending = true;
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
