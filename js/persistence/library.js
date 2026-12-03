/* ═══════════════════════════════════════════════════════════
   library.js — "My Trees": a save/load library for whole trees (structure
   + each node's generated lesson content), separate from the manual JSON
   import/export in io.js and the progress tracking in progress.js.

   An entry is a stored snapshot in the exact shape loadFromJSON() reads
   (what buildTreeJSON() produces). Progress is deliberately not stored a
   second time: it already persists via progress.js, keyed by
   treeSignature(), so opening an entry restores its progress for free, and
   this file reads progressCache (not localStorage) so the done/total counts
   are right whichever source is active.

   STORAGE SOURCE: signed out, the library is this browser's localStorage
   (LIBRARY_KEY); signed in (account.js/cloud.js) it lives under the user's
   uid in Firebase. Cloud listings use lightweight metadata summaries
   (libraryIndex + shallow key/header reads + a local metadata cache) so
   loading "My Trees" never downloads every saved tree's full lesson text
   upfront; opening a custom tree fetches only that single tree on demand.

   state.libraryId tracks which entry the tree on the canvas came from, so
   "save" can update it in place. clearMap() resets it; openLibraryEntry()
   re-links it, the one place a load counts as "this IS that entry".

   Depends on state.js, io.js (buildTreeJSON, loadFromJSON), progress.js
   (progressCache), tools.js (svEsc), escape.js, toast.js, and — once
   signed in — window.cloud (cloud.js, a module that runs after this file).
═══════════════════════════════════════════════════════════ */
const LIBRARY_KEY = 'tree-library';
const LIBRARY_REFRESH_TTL_MS = 15000;
const LIBRARY_META_BATCH_SIZE = 6;

let libraryCache  = {};      // in-memory mirror of whichever source is active
let libraryCacheUid = null;  // cloud uid currently represented by libraryCache, or null
let libraryReady = false;
let libraryLoading = false;
let libraryLoadFailed = false;
let libraryLastFetchedAt = 0;
let libraryLoadGen = 0;
let libraryCloudInFlight = null;
let libraryCloudWrites = Promise.resolve();
const openingLibraryIds = new Set();
let openLibraryRequestGen = 0;

function queueLibraryCloudWrite(write) {
  libraryCloudWrites = libraryCloudWrites.catch(() => {}).then(write);
  return libraryCloudWrites;
}
let librarySource = 'local'; // 'local' | 'cloud'

function readLocalLibrary() {
  try { return JSON.parse(localStorage.getItem(LIBRARY_KEY) || '{}'); } catch { return {}; }
}
function writeLocalLibrary(lib) {
  const clean = {};
  for (const [id, entry] of Object.entries(lib || {})) {
    clean[id] = serializeLibraryEntry(entry);
  }
  try { localStorage.setItem(LIBRARY_KEY, JSON.stringify(clean)); return true; }
  catch {
    showToast("Couldn't save — this browser's storage is full or blocked. Export the tree as JSON instead, or sign in to store it in your account.");
    return false;
  }
}
function genLibraryId() {
  return 't' + Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
}

function cloudLibraryMetaKey(uid) { return 'tree-library-meta-' + uid; }
function readCloudLibraryMetaCache(uid) {
  if (!uid) return {};
  try {
    const parsed = JSON.parse(localStorage.getItem(cloudLibraryMetaKey(uid)) || '{}');
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch { return {}; }
}
function writeCloudLibraryMetaCache(uid, metaMap) {
  if (!uid) return;
  try {
    if (metaMap && Object.keys(metaMap).length) {
      localStorage.setItem(cloudLibraryMetaKey(uid), JSON.stringify(metaMap));
    } else {
      localStorage.removeItem(cloudLibraryMetaKey(uid));
    }
  } catch {}
}
function clearCloudLibraryMetaCache(uid) {
  if (!uid) return;
  try { localStorage.removeItem(cloudLibraryMetaKey(uid)); } catch {}
}

function serializeLibraryEntry(entry) {
  if (!entry || typeof entry !== 'object') return null;
  const out = {
    name: entry.name,
    savedAt: entry.savedAt,
    data: entry.data,
  };
  if (entry.customName) out.customName = true;
  if (entry.builtinId) out.builtinId = entry.builtinId;
  return JSON.parse(JSON.stringify(out));
}

function buildLibrarySummary(entry) {
  if (!entry || typeof entry !== 'object') return null;
  const summary = {
    name: String(entry.name || '').slice(0, 200),
    savedAt: typeof entry.savedAt === 'number' ? entry.savedAt : Date.now(),
  };
  if (entry.customName) summary.customName = true;
  if (entry.builtinId) summary.builtinId = String(entry.builtinId).slice(0, 120);
  const data = entry.data || {};
  if (typeof data.topic === 'string' && data.topic) summary.topic = data.topic.slice(0, 200);
  if (typeof data.language === 'string' && data.language) summary.language = data.language.slice(0, 100);
  if (typeof data.collectionId === 'string' && data.collectionId) summary.collectionId = String(data.collectionId).slice(0, 120);

  if (Array.isArray(data.nodes)) {
    summary.nodeCount = data.nodes.length;
    if (data.nodes.length > 0 && !summary.builtinId) {
      const sig = signatureFromNodes(data.nodes);
      if (sig && sig.length <= 2000) summary.signature = sig;
      const labels = data.nodes.map(n => String(n.label ?? ''));
      if (labels.length) summary.nodeLabels = labels;
      if (summary.collectionId) {
        const ids = data.nodes.map(n => String(n.id ?? ''));
        if (ids.length) summary.nodeIds = ids;
      }
    }
  } else if (entry._meta) {
    if (typeof entry._meta.nodeCount === 'number') summary.nodeCount = entry._meta.nodeCount;
    if (typeof entry._meta.signature === 'string' && entry._meta.signature) summary.signature = entry._meta.signature.slice(0, 2000);
    if (Array.isArray(entry._meta.nodeLabels) && entry._meta.nodeLabels.length) summary.nodeLabels = entry._meta.nodeLabels;
    if (Array.isArray(entry._meta.nodeIds) && entry._meta.nodeIds.length) summary.nodeIds = entry._meta.nodeIds;
  }
  return summary;
}

function entryFromLibrarySummary(summary, prevFull = null) {
  const name = typeof summary?.name === 'string' ? summary.name : '';
  const savedAt = typeof summary?.savedAt === 'number' ? summary.savedAt : 0;
  const builtinId = typeof summary?.builtinId === 'string' && summary.builtinId ? summary.builtinId : null;
  const customName = !!summary?.customName;

  if (prevFull && !prevFull._summaryOnly && prevFull.data?.nodes && prevFull.savedAt === savedAt) {
    const kept = {
      name,
      savedAt,
      data: prevFull.data,
    };
    if (customName) kept.customName = true;
    if (builtinId) kept.builtinId = builtinId;
    return kept;
  }

  const nodeCount = typeof summary?.nodeCount === 'number' ? summary.nodeCount : null;
  const isDraft = !builtinId && nodeCount === 0;
  const data = {};
  if (typeof summary?.topic === 'string' && summary.topic) data.topic = summary.topic;
  if (typeof summary?.language === 'string' && summary.language) data.language = summary.language;
  if (typeof summary?.collectionId === 'string' && summary.collectionId) data.collectionId = summary.collectionId;
  if (isDraft) data.nodes = [];

  const entry = { name, savedAt, data };
  if (customName) entry.customName = true;
  if (builtinId) entry.builtinId = builtinId;
  if (!builtinId && !isDraft) {
    entry._summaryOnly = true;
    entry._meta = {
      nodeCount,
      signature: typeof summary?.signature === 'string' && summary.signature ? summary.signature : null,
      nodeLabels: Array.isArray(summary?.nodeLabels) ? summary.nodeLabels : null,
      nodeIds: Array.isArray(summary?.nodeIds) ? summary.nodeIds : null,
    };
  }
  return entry;
}

function persistCloudLibraryMetaSnapshot(uid) {
  if (!uid) return;
  const metaMap = {};
  for (const [id, entry] of Object.entries(libraryCache)) {
    const summary = buildLibrarySummary(entry);
    if (summary) metaMap[id] = summary;
  }
  writeCloudLibraryMetaCache(uid, metaMap);
}

function syncLibraryIndexEntry(uid, id, entryOrNull) {
  if (!uid) return Promise.resolve();
  const metaMap = readCloudLibraryMetaCache(uid);
  const summary = entryOrNull ? buildLibrarySummary(entryOrNull) : null;
  if (summary) metaMap[id] = summary;
  else delete metaMap[id];
  writeCloudLibraryMetaCache(uid, metaMap);
  if (typeof window.cloud?.setLibraryIndexEntry === 'function') {
    return window.cloud.setLibraryIndexEntry(uid, id, summary).catch(() => {});
  }
  return Promise.resolve();
}

function syncLibraryIndexEntries(uid, entriesMap) {
  if (!uid || !entriesMap || typeof entriesMap !== 'object') return Promise.resolve();
  const metaMap = readCloudLibraryMetaCache(uid);
  const summaries = {};
  for (const [id, entry] of Object.entries(entriesMap)) {
    const summary = entry ? buildLibrarySummary(entry) : null;
    summaries[id] = summary;
    if (summary) metaMap[id] = summary;
    else delete metaMap[id];
  }
  writeCloudLibraryMetaCache(uid, metaMap);
  if (typeof window.cloud?.updateLibraryIndexEntries === 'function' && Object.keys(summaries).length) {
    return window.cloud.updateLibraryIndexEntries(uid, summaries).catch(() => {});
  }
  return Promise.resolve();
}

function notifyLibraryChanged() {
  document.dispatchEvent(new CustomEvent('library-updated'));
  if (document.getElementById('library-modal-backdrop')?.classList.contains('open')) renderLibraryGrid();
}

/* Mirrors treeSignature() in progress.js (sorted, lowercased root labels) over
   a plain node array, so a stored entry's progress can be found without
   loading it onto the canvas. */
function signatureFromNodes(nodesArr) {
  const roots = (nodesArr || [])
    .filter(n => !n.requires || !n.requires.length)
    .map(n => String(n.label || '').trim().toLowerCase());
  return roots.sort().join('|') || '(empty)';
}

function resolvedBuiltinIdForEntry(entry) {
  if (!entry || entry.data?.nodes?.length || entry._summaryOnly) return null;
  if (entry.builtinId) return entry.builtinId;
  const cid = entry.data?.collectionId;
  if (cid && typeof getCatalogEntry === 'function' && getCatalogEntry(cid)) return cid;
  return null;
}

function libraryEntryDisplayName(entry) {
  if (!entry) return '';
  if (!entry.customName) {
    const cid = entry.builtinId || entry.data?.collectionId;
    if (cid && typeof mathItems !== 'undefined' && typeof mathName === 'function') {
      const item = mathItems.get(cid);
      if (item && (!entry.name || (typeof mathMatchesName === 'function' ? mathMatchesName(item, entry.name) : entry.name === item.name))) {
        return mathName(item);
      }
    }
  }
  return entry.name;
}

function libraryProgressFor(entryOrData) {
  if (!entryOrData) return { done: 0, total: 0 };
  if (entryOrData._summaryOnly) {
    const meta = entryOrData._meta || {};
    const total = typeof meta.nodeCount === 'number' ? meta.nodeCount : null;
    if (!total) return { done: 0, total };
    if (meta.signature && Array.isArray(meta.nodeLabels)) {
      const rec = progressCache[meta.signature];
      if (rec) return { done: meta.nodeLabels.filter(label => rec[label]?.done).length, total };
    }
    const bySlug = entryOrData.data?.collectionId ? progressCache[`builtin:${entryOrData.data.collectionId}`] : null;
    if (bySlug && Array.isArray(meta.nodeIds)) {
      return { done: meta.nodeIds.filter(id => bySlug[id]?.done).length, total };
    }
    return { done: 0, total };
  }
  const entryData = (entryOrData.data && !Array.isArray(entryOrData.nodes)) ? entryOrData.data : entryOrData;
  const total = entryData.nodes?.length || 0;
  if (!total) return { done: 0, total: 0 };
  const rec = progressCache[signatureFromNodes(entryData.nodes)];
  if (rec) return { done: entryData.nodes.filter(n => rec[n.label]?.done).length, total };
  const bySlug = entryData.collectionId ? progressCache[`builtin:${entryData.collectionId}`] : null;
  if (bySlug) return { done: entryData.nodes.filter(n => bySlug[n.id]?.done).length, total };
  return { done: 0, total };
}

/* ── source switching ──
   Called at load (guest view, before Firebase resolves a persisted session)
   and by handleCloudAuthChange (account.js) on every sign-in/out. */
async function refreshLibraryFromSource() {
  if (state.tutorialActive) { state.tutorialRefreshLibrary = true; return; }
  if (state.accountUser) {
    const uid = state.accountUser.uid;
    if (libraryCloudInFlight && libraryCloudInFlight.uid === uid) return libraryCloudInFlight.promise;
    const gen = ++libraryLoadGen;
    const prevFullEntries = {};
    if (libraryCacheUid === uid) {
      for (const [id, entry] of Object.entries(libraryCache)) {
        if (entry && !entry._summaryOnly && Array.isArray(entry.data?.nodes)) prevFullEntries[id] = entry;
      }
    }
    librarySource = 'cloud';
    const switchedUid = libraryCacheUid !== uid;
    libraryCacheUid = uid;
    const localMeta = readCloudLibraryMetaCache(uid);
    if (switchedUid) {
      libraryCache = {};
      for (const [id, summary] of Object.entries(localMeta)) {
        if (summary && typeof summary === 'object') libraryCache[id] = entryFromLibrarySummary(summary);
      }
    }
    const isStale = () => gen !== libraryLoadGen || state.accountUser?.uid !== uid;
    const promise = (async () => {
      libraryReady = false;
      libraryLoading = true;
      libraryLoadFailed = false;
      if (switchedUid && Object.keys(libraryCache).length) notifyLibraryChanged();
      else if (document.getElementById('library-modal-backdrop')?.classList.contains('open')) renderLibraryGrid();
      try {
        const hasGranular = typeof window.cloud?.getLibraryKeys === 'function'
          && typeof window.cloud?.getLibraryEntryMeta === 'function';
        let loadedViaGranular = false;

        if (hasGranular) {
          const keysPromise = window.cloud.getLibraryKeys(uid);
          const indexPromise = typeof window.cloud.getLibraryIndex === 'function'
            ? window.cloud.getLibraryIndex(uid)
            : Promise.resolve({});
          const [keysRes, indexRes] = await Promise.allSettled([keysPromise, indexPromise]);
          if (isStale()) return;
          if (state.tutorialActive) { state.tutorialRefreshLibrary = true; return; }

          const keysOk = keysRes.status === 'fulfilled' && Array.isArray(keysRes.value);
          const indexOk = indexRes.status === 'fulfilled' && indexRes.value && typeof indexRes.value === 'object';
          const remoteIndex = indexOk ? indexRes.value : {};

          if (keysOk) {
            loadedViaGranular = true;
            const remoteKeys = keysRes.value;
            const remoteKeySet = new Set(remoteKeys);
            const nextCache = {};
            const missingIds = [];
            for (const id of remoteKeys) {
              if (Object.hasOwn(remoteIndex, id) && remoteIndex[id] && typeof remoteIndex[id] === 'object') {
                nextCache[id] = entryFromLibrarySummary(remoteIndex[id], prevFullEntries[id]);
              } else {
                missingIds.push(id);
                if (Object.hasOwn(localMeta, id) && localMeta[id] && typeof localMeta[id] === 'object') {
                  nextCache[id] = entryFromLibrarySummary(localMeta[id], prevFullEntries[id]);
                }
              }
            }
            libraryCache = nextCache;
            if (Object.keys(nextCache).length || !missingIds.length) notifyLibraryChanged();

            // Clean up any stale index entries removed by an older client.
            const staleIndexIds = Object.keys(remoteIndex).filter(id => !remoteKeySet.has(id));
            if (staleIndexIds.length && typeof window.cloud.updateLibraryIndexEntries === 'function') {
              const removals = {};
              staleIndexIds.forEach(id => { removals[id] = null; });
              void window.cloud.updateLibraryIndexEntries(uid, removals).catch(() => {});
            }

            // Stream lightweight header metadata for unindexed trees in small batches
            // (never downloading full lesson content).
            const backfill = {};
            for (let i = 0; i < missingIds.length; i += LIBRARY_META_BATCH_SIZE) {
              const batch = missingIds.slice(i, i + LIBRARY_META_BATCH_SIZE);
              const results = await Promise.all(batch.map(id =>
                window.cloud.getLibraryEntryMeta(uid, id).then(summary => ({ id, summary }))
              ));
              if (isStale()) return;
              if (state.tutorialActive) { state.tutorialRefreshLibrary = true; return; }
              let batchChanged = false;
              for (const { id, summary } of results) {
                if (!summary) {
                  if (Object.hasOwn(libraryCache, id)) { delete libraryCache[id]; batchChanged = true; }
                  continue;
                }
                const cached = localMeta[id];
                if (cached && cached.savedAt === summary.savedAt) {
                  if (summary.nodeCount == null && typeof cached.nodeCount === 'number') summary.nodeCount = cached.nodeCount;
                  if (!summary.signature && cached.signature) summary.signature = cached.signature;
                  if (!summary.nodeLabels && Array.isArray(cached.nodeLabels)) summary.nodeLabels = cached.nodeLabels;
                  if (!summary.nodeIds && Array.isArray(cached.nodeIds)) summary.nodeIds = cached.nodeIds;
                }
                libraryCache[id] = entryFromLibrarySummary(summary, prevFullEntries[id]);
                batchChanged = true;
                if (summary.builtinId || summary.nodeCount === 0 || summary.signature) {
                  backfill[id] = buildLibrarySummary(libraryCache[id]);
                }
              }
              if (batchChanged) notifyLibraryChanged();
            }
            if (Object.keys(backfill).length && typeof window.cloud.updateLibraryIndexEntries === 'function') {
              void window.cloud.updateLibraryIndexEntries(uid, backfill).catch(() => {});
            }
          } else if (indexOk && Object.keys(remoteIndex).length > 0) {
            loadedViaGranular = true;
            const nextCache = {};
            for (const [id, summary] of Object.entries(remoteIndex)) {
              if (summary && typeof summary === 'object') {
                nextCache[id] = entryFromLibrarySummary(summary, prevFullEntries[id]);
              }
            }
            libraryCache = nextCache;
          } else if (keysRes.status === 'rejected' && indexRes.status === 'rejected') {
            throw indexRes.reason || keysRes.reason;
          }
        }

        if (!loadedViaGranular) {
          const data = await window.cloud.getLibrary(uid);
          if (isStale()) return;
          if (state.tutorialActive) { state.tutorialRefreshLibrary = true; return; }
          libraryCache = data && typeof data === 'object' ? data : {};
        }

        await retryTreeExitSaves(uid);
        if (isStale()) return;
        if (state.tutorialActive) { state.tutorialRefreshLibrary = true; return; }
      } catch (e) {
        if (isStale()) return;
        if (state.tutorialActive) { state.tutorialRefreshLibrary = true; return; }
        console.error('Could not load cloud library:', e);
        showToast("Couldn't load your saved trees from your account.");
        libraryLoadFailed = true;
        libraryLoading = false;
        libraryCache = {};
        notifyLibraryChanged();
        return;
      }
      // A fresh account with an empty cloud library but trees saved locally
      // before signing in gets those merged up via per-entry writes rather
      // than a whole-blob overwrite.
      if (Object.keys(libraryCache).length === 0) {
        const local = readLocalLibrary();
        if (Object.keys(local).length > 0) {
          const seeded = await seedCloudLibrary(uid, local);
          if (isStale()) return;
          if (seeded) libraryCache = local;
        }
      }
      if (isStale()) return;
      if (state.tutorialActive) { state.tutorialRefreshLibrary = true; return; }
      persistCloudLibraryMetaSnapshot(uid);
      libraryLastFetchedAt = Date.now();
      libraryReady = true;
      libraryLoading = false;
      libraryLoadFailed = false;
      notifyLibraryChanged();
    })();
    libraryCloudInFlight = { uid, promise };
    try { await promise; } finally {
      if (libraryCloudInFlight?.promise === promise) libraryCloudInFlight = null;
    }
    return;
  } else {
    libraryLoadGen++;
    libraryCacheUid = null;
    libraryReady = false;
    libraryLoading = false;
    libraryLoadFailed = false;
    libraryLastFetchedAt = 0;
    librarySource = 'local';
    libraryCache = readLocalLibrary();
  }
  if (state.tutorialActive) { state.tutorialRefreshLibrary = true; return; }
  libraryReady = true;
  notifyLibraryChanged();
}

async function seedCloudLibrary(uid, localEntries) {
  const snapshot = {};
  for (const [id, entry] of Object.entries(localEntries || {})) {
    snapshot[id] = serializeLibraryEntry(entry);
  }
  try {
    await queueLibraryCloudWrite(async () => {
      if (typeof window.cloud.updateLibraryEntries === 'function') {
        await window.cloud.updateLibraryEntries(uid, snapshot);
      } else if (typeof window.cloud.setLibraryEntry === 'function') {
        for (const [id, entry] of Object.entries(snapshot)) {
          await window.cloud.setLibraryEntry(uid, id, entry);
        }
      } else if (typeof window.cloud.setLibrary === 'function') {
        await window.cloud.setLibrary(uid, snapshot);
      }
    });
    void syncLibraryIndexEntries(uid, snapshot);
    return true;
  } catch (e) {
    console.error('Could not seed cloud library:', e);
    showToast("Couldn't save to your account — check your connection and try again.");
    return false;
  }
}

function isLibraryReadyForWrite() {
  return state.tutorialActive || librarySource !== 'cloud' || !state.accountUser || libraryReady;
}

async function ensureLibraryReadyForWrite() {
  if (isLibraryReadyForWrite()) return true;
  await refreshLibraryFromSource();
  if (libraryReady) return true;
  showToast("Couldn't reach your saved trees — check your connection and try again.");
  return false;
}

async function ensureFullLibraryEntry(id) {
  const entry = libraryCache[id];
  if (!entry) return null;
  if (!entry._summaryOnly) return entry;
  if (librarySource !== 'cloud' || !state.accountUser || typeof window.cloud?.getLibraryEntry !== 'function') {
    return entry;
  }
  const uid = state.accountUser.uid;
  const full = await window.cloud.getLibraryEntry(uid, id);
  if (!full || !full.data) return null;
  if (state.accountUser?.uid !== uid || !libraryCache[id]) return null;
  const hydrated = serializeLibraryEntry(full);
  libraryCache[id] = hydrated;
  void syncLibraryIndexEntry(uid, id, hydrated);
  return hydrated;
}

// Writes or deletes a single library entry (entry === null deletes). Resolves to
// whether the write succeeded; failures are reported to the person.
async function persistLibraryEntry(id, entry) {
  if (state.tutorialActive) return true; // demo saves stay in the temporary cache
  if (librarySource === 'cloud' && state.accountUser) {
    if (!libraryReady) {
      showToast("Couldn't reach your saved trees — check your connection and try again.");
      return false;
    }
    const uid = state.accountUser.uid;
    const snapshot = entry === null ? null : serializeLibraryEntry(entry);
    const queuedBefore = readTreeExitQueue(uid);
    try {
      await queueLibraryCloudWrite(async () => {
        if (snapshot === null) {
          if (typeof window.cloud.removeLibraryEntry === 'function') {
            await window.cloud.removeLibraryEntry(uid, id);
          } else if (typeof window.cloud.setLibraryEntry === 'function') {
            await window.cloud.setLibraryEntry(uid, id, null);
          } else {
            await window.cloud.setLibrary(uid, serializeLibraryMap(libraryCache));
          }
        } else {
          if (typeof window.cloud.setLibraryEntry === 'function') {
            await window.cloud.setLibraryEntry(uid, id, snapshot);
          } else {
            await window.cloud.setLibrary(uid, serializeLibraryMap(libraryCache));
          }
        }
      });
      void syncLibraryIndexEntry(uid, id, snapshot);
      // Explicit saves/deletes supersede older exit backups for this entry, but not newer ones.
      if (Object.hasOwn(queuedBefore, id)) {
        const queue = readTreeExitQueue(uid);
        if (JSON.stringify(queue[id]) === JSON.stringify(queuedBefore[id])) {
          delete queue[id];
          writeTreeExitQueue(uid, queue);
        }
      }
      return true;
    } catch (e) {
      console.error('Cloud save failed:', e);
      showToast("Couldn't save to your account — check your connection and try again.");
      return false;
    }
  }
  return writeLocalLibrary(libraryCache);
}

function serializeLibraryMap(map) {
  const out = {};
  for (const [id, entry] of Object.entries(map || {})) {
    if (entry) out[id] = serializeLibraryEntry(entry);
  }
  return out;
}

// Resolves to whether the write succeeded; guarded so an unready cloud cache can
// never overwrite the account library.
async function persistLibrary() {
  if (state.tutorialActive) return true; // demo saves stay in the temporary cache
  if (librarySource === 'cloud' && state.accountUser) {
    if (!libraryReady) {
      showToast("Couldn't reach your saved trees — check your connection and try again.");
      return false;
    }
    const uid = state.accountUser.uid;
    const snapshot = serializeLibraryMap(libraryCache);
    const queuedBefore = readTreeExitQueue(uid);
    try {
      await queueLibraryCloudWrite(() => window.cloud.setLibrary(uid, snapshot));
      void syncLibraryIndexEntries(uid, snapshot);
      // Explicit saves/deletes supersede older exit backups, but not newer ones.
      const queue = readTreeExitQueue(uid);
      for (const id of Object.keys(queuedBefore)) {
        if (JSON.stringify(queue[id]) === JSON.stringify(queuedBefore[id])) delete queue[id];
      }
      writeTreeExitQueue(uid, queue);
      return true;
    }
    catch (e) {
      console.error('Cloud save failed:', e);
      showToast("Couldn't save to your account — check your connection and try again.");
      return false;
    }
  }
  return writeLocalLibrary(libraryCache);
}

/* Tree autosave is intentionally pagehide-only: focus/visibility changes do
   not save the tree. Compare structure/content, excluding learner progress. */
function treeContentKey(data) {
  if (!data) return '';
  const nodes = (data.nodes || []).map(n => ({
    id: String(n.id), label: n.label, explanation: n.explanation || '',
    optional: !!n.optional, content: n.content || '',
    requires: [...(n.requires || [])].map(String).sort(),
  })).sort((a, b) => a.id.localeCompare(b.id));
  return JSON.stringify({ topic: data.topic || '', language: data.language || '', collectionId: data.collectionId || '', nodes });
}

// A per-account outbox survives interrupted network writes on page exit.
// Only the changed entry is sent, avoiding overwriting other saved trees.
function treeExitQueueKey(uid) { return 'tree-library-exit-' + uid; }
function readTreeExitQueue(uid) {
  try { return JSON.parse(localStorage.getItem(treeExitQueueKey(uid)) || '{}'); }
  catch { return {}; }
}
function writeTreeExitQueue(uid, queue) {
  try {
    if (Object.keys(queue).length) localStorage.setItem(treeExitQueueKey(uid), JSON.stringify(queue));
    else localStorage.removeItem(treeExitQueueKey(uid));
    return true;
  } catch { return false; }
}
async function sendTreeExitSave(uid, id, entry) {
  const clean = serializeLibraryEntry(entry);
  try {
    await queueLibraryCloudWrite(() => window.cloud.setLibraryEntry(uid, id, clean));
    void syncLibraryIndexEntry(uid, id, clean);
    const queue = readTreeExitQueue(uid);
    // A newer queued edit must survive completion of an earlier request.
    if (JSON.stringify(queue[id]) === JSON.stringify(entry)) {
      delete queue[id];
      writeTreeExitQueue(uid, queue);
    }
    return true;
  } catch { return false; } // Retain the outbox for the next page load.
}
async function retryTreeExitSaves(uid) {
  const queue = readTreeExitQueue(uid);
  for (const [id, entry] of Object.entries(queue)) {
    if (state.tutorialActive) { state.tutorialRefreshLibrary = true; return; }
    libraryCache[id] = entry;
    await sendTreeExitSave(uid, id, entry);
  }
}
function buildLibraryEntryPayload(name, savedAt = Date.now()) {
  if (typeof isUnmodifiedBuiltinTree === 'function' && isUnmodifiedBuiltinTree()) {
    return {
      name,
      savedAt,
      builtinId: state.builtinId,
      data: { topic: state.topic || name, collectionId: state.collectionId || state.builtinId },
    };
  }
  const snapshot = buildTreeJSON(true);
  if (!snapshot) return null;
  return { name, savedAt, data: snapshot };
}

function autosaveTreeOnPageExit() {
  if (state.tutorialActive || !libraryReady) return;
  if (!state.nodes.size) return;
  const previous = state.libraryId && libraryCache[state.libraryId];
  const unmodifiedBuiltin = typeof isUnmodifiedBuiltinTree === 'function' && isUnmodifiedBuiltinTree();
  if (unmodifiedBuiltin) {
    // Pointer already saved for this built-in tree: nothing changed, zero bytes to write.
    if (previous && previous.builtinId === state.builtinId && !previous.data?.nodes?.length) return;
  }
  const entry = buildLibraryEntryPayload(previous ? previous.name : (state.topic || t('Untitled tree')));
  if (!entry) return;
  if (!unmodifiedBuiltin && previous && !previous.builtinId && !previous._summaryOnly && treeContentKey(previous.data) === treeContentKey(entry.data)) return;
  const id = previous ? state.libraryId : genLibraryId();
  if (librarySource === 'cloud' && state.accountUser) {
    const uid = state.accountUser.uid;
    const queue = readTreeExitQueue(uid);
    queue[id] = entry;
    if (!writeTreeExitQueue(uid, queue)) {
      showToast("Couldn't keep a backup of your tree. Save it manually before closing.");
      return;
    }
    libraryCache[id] = entry;
    state.libraryId = id;
    void sendTreeExitSave(uid, id, entry);
  } else {
    const next = { ...libraryCache, [id]: entry };
    if (writeLocalLibrary(next)) {
      libraryCache = next;
      state.libraryId = id;
    }
  }
}
window.addEventListener('pagehide', autosaveTreeOnPageExit);

// Preserves unsaved edits to the active tree before another tree replaces the
// canvas (My Trees → Open, Load JSON, catalog open, or tree designer import).
// Uses the same structural diff as pagehide autosave so unmodified trees do zero work.
function preserveCurrentTreeBeforeReplace() {
  autosaveTreeOnPageExit();
}

/* ── save ──
   If the tree is already linked to an entry, overwrite it in place ("I edited
   a tree I opened from here, save my changes back"); otherwise it's a first
   save, so ask for a name. A failed write is rolled back so the grid never
   shows something that isn't actually stored. */
async function saveCurrentTreeToLibrary() {
  if (!state.nodes.size) { showToast('Add a topic before saving the tree.', 3000); return; }
  if (!isLibraryReadyForWrite() && !(await ensureLibraryReadyForWrite())) return;

  if (state.libraryId && libraryCache[state.libraryId]) {
    const id = state.libraryId;
    const entry = libraryCache[id];
    const next = buildLibraryEntryPayload(entry.name);
    if (!next) return;
    const before = { data: entry.data, savedAt: entry.savedAt, builtinId: entry.builtinId, _summaryOnly: entry._summaryOnly, _meta: entry._meta };
    entry.data = next.data;
    entry.savedAt = next.savedAt;
    delete entry._summaryOnly;
    delete entry._meta;
    if (next.builtinId) entry.builtinId = next.builtinId; else delete entry.builtinId;
    if (!(await persistLibraryEntry(id, entry))) {
      entry.data = before.data;
      entry.savedAt = before.savedAt;
      if (before.builtinId) entry.builtinId = before.builtinId; else delete entry.builtinId;
      if (before._summaryOnly) entry._summaryOnly = before._summaryOnly;
      if (before._meta) entry._meta = before._meta;
    } else showToast(`Saved changes to "${libraryEntryDisplayName(entry)}".`, 3000);
    renderLibraryGrid();
    return;
  }

  const name = state.tutorialActive ? t('Tutorial tree') : (window.prompt(t('Name this tree:'), state.topic || t('Untitled tree')) || '').trim();
  if (!name) return;
  const entry = buildLibraryEntryPayload(name);
  if (!entry) return;
  const id = genLibraryId();
  libraryCache[id] = entry;
  if (await persistLibraryEntry(id, entry)) state.libraryId = id;
  else delete libraryCache[id];
  renderLibraryGrid();
}

/* "Save as new copy" — only offered once the tree is linked to an entry:
   branch off the saved version without overwriting it. */
async function saveCurrentTreeAsNewCopy() {
  if (!state.nodes.size) { showToast('Add a topic before saving the tree.', 3000); return; }
  if (!isLibraryReadyForWrite() && !(await ensureLibraryReadyForWrite())) return;
  const name = (window.prompt(t('Name this copy:'), (state.topic || t('Untitled tree')) + t(' copy')) || '').trim();
  if (!name) return;
  const entry = buildLibraryEntryPayload(name);
  if (!entry) return;
  const id = genLibraryId();
  libraryCache[id] = entry;
  if (await persistLibraryEntry(id, entry)) state.libraryId = id;
  else delete libraryCache[id];
  renderLibraryGrid();
}

/* ── open / rename / duplicate / delete ── */
function openLibraryEntry(id) {
  const entry = libraryCache[id];
  if (!entry) return;
  const builtinId = resolvedBuiltinIdForEntry(entry);
  if (builtinId && typeof openBuiltinTree === 'function') {
    closeLibraryModal();
    void openBuiltinTree(builtinId, id);
    return;
  }
  if (!entry._summaryOnly && !entry.data?.nodes?.length && typeof mathItems !== 'undefined' && mathItems.get(entry.data?.collectionId)?.scope) {
    closeLibraryModal();
    openMathTreeBuilder(entry.data.collectionId, id);
    return;
  }
  if (entry._summaryOnly) {
    if (openingLibraryIds.has(id)) return;
    const reqGen = ++openLibraryRequestGen;
    const uid = state.accountUser?.uid || null;
    openingLibraryIds.add(id);
    renderLibraryGrid();
    return (async () => {
      let hydrated = null;
      try {
        hydrated = await ensureFullLibraryEntry(id);
      } catch (e) {
        console.error('Could not load saved tree:', e);
      } finally {
        openingLibraryIds.delete(id);
      }
      if (reqGen !== openLibraryRequestGen || (state.accountUser?.uid || null) !== uid || state.tutorialActive) {
        if (document.getElementById('library-modal-backdrop')?.classList.contains('open')) renderLibraryGrid();
        return;
      }
      if (!hydrated) {
        showToast("Couldn't load this tree — check your connection and try again.");
        renderLibraryGrid();
        return;
      }
      const hydratedBuiltin = resolvedBuiltinIdForEntry(hydrated);
      if (hydratedBuiltin && typeof openBuiltinTree === 'function') {
        closeLibraryModal();
        void openBuiltinTree(hydratedBuiltin, id);
        return;
      }
      if (!hydrated.data?.nodes?.length && typeof mathItems !== 'undefined' && mathItems.get(hydrated.data?.collectionId)?.scope) {
        closeLibraryModal();
        openMathTreeBuilder(hydrated.data.collectionId, id);
        return;
      }
      if (state.libraryId !== id) preserveCurrentTreeBeforeReplace();
      if (!loadFromJSON(hydrated.data)) { renderLibraryGrid(); return; }
      state.libraryId = id;
      closeLibraryModal();
    })();
  }
  if (state.libraryId !== id) preserveCurrentTreeBeforeReplace();
  if (!loadFromJSON(entry.data)) return; // clearMap() inside resets state.libraryId to null…
  state.libraryId = id;                  // …so re-link it: this load really is that entry
  closeLibraryModal();
}

async function renameLibraryEntry(id) {
  if (!isLibraryReadyForWrite() && !(await ensureLibraryReadyForWrite())) return;
  let entry = libraryCache[id];
  if (!entry) return;
  const name = (window.prompt(t('Rename tree:'), libraryEntryDisplayName(entry)) || '').trim();
  if (!name) return;

  if (entry._summaryOnly && librarySource === 'cloud' && state.accountUser) {
    const uid = state.accountUser.uid;
    if (typeof window.cloud?.patchLibraryEntryMeta === 'function') {
      const before = entry.name, beforeCustom = entry.customName;
      entry.name = name;
      entry.customName = true;
      try {
        await queueLibraryCloudWrite(() => window.cloud.patchLibraryEntryMeta(uid, id, { name, customName: true }));
        void syncLibraryIndexEntry(uid, id, entry);
      } catch (e) {
        console.error('Cloud rename failed:', e);
        entry.name = before;
        if (beforeCustom === undefined) delete entry.customName; else entry.customName = beforeCustom;
        showToast("Couldn't save to your account — check your connection and try again.");
      }
      renderLibraryGrid();
      return;
    }
    try {
      entry = await ensureFullLibraryEntry(id);
    } catch {
      entry = null;
    }
    if (!entry) {
      showToast("Couldn't save to your account — check your connection and try again.");
      return;
    }
  }

  const before = entry.name, beforeCustom = entry.customName;
  entry.name = name;
  entry.customName = true;
  if (!(await persistLibraryEntry(id, entry))) {
    entry.name = before;
    if (beforeCustom === undefined) delete entry.customName; else entry.customName = beforeCustom;
  }
  renderLibraryGrid();
}

async function duplicateLibraryEntry(id) {
  if (!isLibraryReadyForWrite() && !(await ensureLibraryReadyForWrite())) return;
  let entry = libraryCache[id];
  if (!entry) return;
  if (entry._summaryOnly) {
    try {
      entry = await ensureFullLibraryEntry(id);
    } catch {
      entry = null;
    }
    if (!entry) {
      showToast("Couldn't load this tree — check your connection and try again.");
      return;
    }
  }
  const newId = genLibraryId();
  const copy = { name: libraryEntryDisplayName(entry) + t(' copy'), customName: true, savedAt: Date.now(), data: entry.data };
  if (entry.builtinId) copy.builtinId = entry.builtinId;
  libraryCache[newId] = copy;
  if (!(await persistLibraryEntry(newId, copy))) delete libraryCache[newId];
  renderLibraryGrid();
}

async function deleteLibraryEntry(id) {
  if (!isLibraryReadyForWrite() && !(await ensureLibraryReadyForWrite())) return;
  const entry = libraryCache[id];
  if (!entry) return;
  if (!window.confirm(t(`Delete "${libraryEntryDisplayName(entry)}"? This can't be undone.`))) return;
  delete libraryCache[id];
  if (!(await persistLibraryEntry(id, null))) libraryCache[id] = entry;
  else if (state.libraryId === id) state.libraryId = null;
  renderLibraryGrid();
}

/* ── rendering ── */
function formatSavedAt(ts) {
  const mins = Math.floor((Date.now() - ts) / 60000);
  if (mins < 1)  return 'just now';
  if (mins < 60) return `${mins}m ago`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24)  return `${hrs}h ago`;
  const days = Math.floor(hrs / 24);
  if (days < 7)  return `${days}d ago`;
  return new Date(ts).toLocaleDateString(uiLanguage);
}

function renderLibraryGrid() {
  const grid  = document.getElementById('library-grid');
  const empty = document.getElementById('library-empty');
  const ids   = Object.keys(libraryCache).sort((a, b) => (libraryCache[b].savedAt || 0) - (libraryCache[a].savedAt || 0));

  uiText(document.getElementById('library-modal-meta'), state.accountUser
    ? (libraryLoadFailed
        ? "Couldn't load your saved trees — check your connection and reopen My Trees."
        : (libraryLoading
            ? `Syncing with ${state.accountUser.username || state.accountUser.email}…`
            : `Synced to ${state.accountUser.username || state.accountUser.email}`))
    : 'Saved locally in this browser — sign in to sync across devices');

  const hasCurrentTree = state.nodes.size > 0;
  const linkedToOpen   = !!(state.libraryId && libraryCache[state.libraryId]);

  const saveBtn = document.getElementById('btn-save-current-tree');
  saveBtn.classList.toggle('hidden', !hasCurrentTree);
  uiText(saveBtn, linkedToOpen ? '💾 Update saved copy' : '💾 Save current tree');
  document.getElementById('btn-save-current-tree-copy').classList.toggle('hidden', !(hasCurrentTree && linkedToOpen));

  empty.classList.toggle('hidden', ids.length !== 0 || libraryLoading);
  grid.innerHTML = '';

  if (ids.length === 0 && libraryLoading) {
    const loadingEl = document.createElement('div');
    loadingEl.className = 'library-loading';
    loadingEl.setAttribute('role', 'status');
    uiText(loadingEl, 'Loading your saved trees…');
    grid.appendChild(loadingEl);
    return;
  }

  let needsCatalogIndex = false;
  ids.forEach(id => {
    const entry = libraryCache[id];
    const resolvedBuiltinId = resolvedBuiltinIdForEntry(entry);
    const builtinPointer = !!resolvedBuiltinId;
    const builtinMeta = builtinPointer && typeof getCatalogEntry === 'function' ? getCatalogEntry(resolvedBuiltinId) : null;
    if ((builtinPointer || (!entry._summaryOnly && !entry.data?.nodes?.length && entry.data?.collectionId)) && !builtinMeta && typeof loadCatalogIndex === 'function') needsCatalogIndex = true;
    const summaryUnknownCount = !!(entry._summaryOnly && typeof entry._meta?.nodeCount !== 'number');
    const total = builtinPointer
      ? (builtinMeta?.nodeCount || 0)
      : (entry._summaryOnly ? (typeof entry._meta?.nodeCount === 'number' ? entry._meta.nodeCount : null) : (entry.data?.nodes?.length || 0));
    const collectionDraft = !builtinPointer && !entry._summaryOnly && !total && entry.data?.collectionId;
    let done = 0;
    let showProgress = !collectionDraft && !summaryUnknownCount;
    if (builtinPointer) {
      const canonical = progressCache[`builtin:${resolvedBuiltinId}`];
      if (canonical) {
        done = Object.values(canonical).filter(r => r?.done).length;
      } else {
        const sigs = [];
        if (typeof getCatalogSignature === 'function') {
          const curSig = getCatalogSignature(builtinMeta);
          if (curSig) sigs.push(curSig);
        }
        if (builtinMeta?.signature && !sigs.includes(builtinMeta.signature)) sigs.push(builtinMeta.signature);
        for (const loc of Object.values(builtinMeta?.locales || {})) {
          if (loc?.signature && !sigs.includes(loc.signature)) sigs.push(loc.signature);
        }
        for (const sig of sigs) {
          const rec = progressCache[sig];
          if (rec) { done = Object.values(rec).filter(r => r?.done).length; break; }
        }
      }
    } else if (entry._summaryOnly) {
      if (entry._meta?.signature && Array.isArray(entry._meta?.nodeLabels)) {
        done = libraryProgressFor(entry).done;
      } else if (entry.data?.collectionId && Array.isArray(entry._meta?.nodeIds)) {
        done = libraryProgressFor(entry).done;
      } else {
        showProgress = false;
      }
    } else {
      done = libraryProgressFor(entry).done;
    }
    const pct = total ? Math.round((done / total) * 100) : 0;
    const isOpen = state.libraryId === id;
    const isOpening = openingLibraryIds.has(id);
    const displayName = libraryEntryDisplayName(entry);
    const entryLanguage = builtinPointer && builtinMeta
      ? (typeof catalogLocaleFor === 'function' && catalogLocaleFor(builtinMeta) === 'es' ? 'Español' : 'English')
      : entry.data?.language;

    const topMeta = collectionDraft
      ? uiHTML('Collection scope · ready to build')
      : (summaryUnknownCount
          ? (entryLanguage ? svEsc(entryLanguage) : '')
          : `${uiHTML(total === 1 ? '{n} node' : '{n} nodes', {n:total})}${entryLanguage ? ' · ' + svEsc(entryLanguage) : ''}`);
    const bottomMeta = showProgress
      ? `${uiHTML('{done}/{total} complete · saved {time}', {done,total,time:formatSavedAt(entry.savedAt)})}${isOpen ? uiHTML(' · currently open') : ''}`
      : `${uiHTML('Saved {time}', {time:formatSavedAt(entry.savedAt)})}${isOpen ? uiHTML(' · currently open') : ''}`;

    const card = document.createElement('div');
    card.className = 'library-card' + (isOpen ? ' library-card-open' : '');
    card.innerHTML = `
      <div class="lc-name">${svEsc(displayName)}</div>
      ${topMeta ? `<div class="lc-meta">${topMeta}</div>` : ''}
      ${showProgress ? `<div class="lc-progress-track"><div class="lc-progress-bar" style="width:${pct}%"></div></div>` : ''}
      <div class="lc-meta">${bottomMeta}</div>
      <div class="lc-actions">
        <button class="btn lc-open"${isOpening ? ' disabled' : ''}>${uiHTML(isOpening ? 'Opening…' : (collectionDraft ? 'Build tree' : 'Open'))}</button>
        <button class="btn lc-rename">${uiHTML('Rename')}</button>
        <button class="btn lc-dup">${uiHTML('Duplicate')}</button>
        <button class="btn danger lc-del">${uiHTML('Delete')}</button>
      </div>
    `;
    card.querySelector('.lc-open').addEventListener('click', () => openLibraryEntry(id));
    card.querySelector('.lc-rename').addEventListener('click', () => renameLibraryEntry(id));
    card.querySelector('.lc-dup').addEventListener('click', () => duplicateLibraryEntry(id));
    card.querySelector('.lc-del').addEventListener('click', () => deleteLibraryEntry(id));
    grid.appendChild(card);
  });
  if (needsCatalogIndex) void loadCatalogIndex();
}

/* ── modal open/close ── */
async function openLibraryModal() {
  document.getElementById('library-modal-backdrop').classList.add('open');
  if (state.tutorialActive) { renderLibraryGrid(); return; }
  const expectedSource = state.accountUser ? 'cloud' : 'local';
  if (libraryReady && librarySource === expectedSource) {
    renderLibraryGrid();
    if (state.accountUser && Date.now() - libraryLastFetchedAt > LIBRARY_REFRESH_TTL_MS) {
      void refreshLibraryFromSource();
    }
    return;
  }
  renderLibraryGrid();
  await refreshLibraryFromSource();
  renderLibraryGrid();
}
function closeLibraryModal() {
  document.getElementById('library-modal-backdrop').classList.remove('open');
}

document.getElementById('btn-my-trees').addEventListener('click', openLibraryModal);
document.getElementById('library-modal-close').addEventListener('click', closeLibraryModal);
document.getElementById('library-modal-backdrop').addEventListener('click', e => {
  if (e.target === document.getElementById('library-modal-backdrop')) closeLibraryModal();
});
document.getElementById('btn-save-current-tree').addEventListener('click', saveCurrentTreeToLibrary);
document.getElementById('btn-save-current-tree-copy').addEventListener('click', saveCurrentTreeAsNewCopy);

onEscape(100, () => {
  if (!document.getElementById('library-modal-backdrop').classList.contains('open')) return false;
  closeLibraryModal();
  return true;
});

// Guest view is available immediately; refreshed again when Firebase reports a signed-in session.
refreshLibraryFromSource();

window.addEventListener('storage', e => {
  if (e.key === LIBRARY_KEY && !state.accountUser && !state.tutorialActive) void refreshLibraryFromSource();
});

document.addEventListener('ui-language-change', renderLibraryGrid);
document.addEventListener('catalog-loaded', () => {
  if (document.getElementById('library-modal-backdrop')?.classList.contains('open')) renderLibraryGrid();
});
