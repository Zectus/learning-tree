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
const LIBRARY_PENDING_KEY = 'tree-library-local-pending';
const LIBRARY_SYNC_KEY = 'tree-library-sync';
const LIBRARY_IDB_NAME = 'learning-tree-local';
const LIBRARY_IDB_STORE = 'library';
const LIBRARY_CHANNEL_NAME = 'learning-tree-local-library';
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
let localLibraryDbPromise = null;
let localLibraryIdbFailed = false;
let localLibraryChannel = null;
let lastLocalSyncNonce = '';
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

/* ── IndexedDB guest library storage (with pagehide staging + cross-tab sync) ──
   Real browsers store guest trees in IndexedDB so full lessons aren't capped by
   localStorage's ~5 MB quota. Because IDB writes are asynchronous, pagehide
   synchronously stages the single modified entry in localStorage as a fallback
   outbox, and cross-tab updates broadcast via BroadcastChannel + a tiny storage
   ping. Environments without IndexedDB (e.g. restricted private modes or jsdom)
   fall back cleanly to localStorage above. */
function localLibrarySupportsIdb() {
  return !localLibraryIdbFailed && typeof indexedDB !== 'undefined' && typeof indexedDB.open === 'function';
}
function readLocalPendingSaves() {
  try {
    const parsed = JSON.parse(localStorage.getItem(LIBRARY_PENDING_KEY) || '{}');
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch { return {}; }
}
function writeLocalPendingSaves(pending) {
  try {
    if (pending && Object.keys(pending).length) localStorage.setItem(LIBRARY_PENDING_KEY, JSON.stringify(pending));
    else localStorage.removeItem(LIBRARY_PENDING_KEY);
    return true;
  } catch { return false; }
}
function clearLocalPendingEntry(id, entry) {
  const pending = readLocalPendingSaves();
  if (Object.hasOwn(pending, id) && JSON.stringify(pending[id]) === JSON.stringify(entry)) {
    delete pending[id];
    writeLocalPendingSaves(pending);
  }
}
function broadcastLocalLibraryChange() {
  const nonce = `${Date.now()}:${Math.random().toString(36).slice(2, 7)}`;
  lastLocalSyncNonce = nonce;
  try { localStorage.setItem(LIBRARY_SYNC_KEY, nonce); } catch {}
  try { localLibraryChannel?.postMessage({ type: 'library-changed', nonce }); } catch {}
}
function openLocalLibraryDb() {
  if (!localLibrarySupportsIdb()) return Promise.resolve(null);
  if (localLibraryDbPromise) return localLibraryDbPromise;
  localLibraryDbPromise = new Promise(resolve => {
    let req;
    try { req = indexedDB.open(LIBRARY_IDB_NAME, 1); }
    catch {
      localLibraryIdbFailed = true;
      localLibraryDbPromise = null;
      resolve(null);
      return;
    }
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(LIBRARY_IDB_STORE)) {
        db.createObjectStore(LIBRARY_IDB_STORE);
      }
    };
    req.onsuccess = () => {
      const db = req.result;
      db.onversionchange = () => {
        try { db.close(); } catch {}
        localLibraryDbPromise = null;
      };
      resolve(db);
    };
    req.onerror = () => {
      localLibraryIdbFailed = true;
      localLibraryDbPromise = null;
      resolve(null);
    };
    req.onblocked = () => {
      localLibraryDbPromise = null;
      resolve(null);
    };
  });
  return localLibraryDbPromise;
}
function idbGetAllLibraryEntries(db) {
  return new Promise((resolve, reject) => {
    const out = {};
    const tx = db.transaction(LIBRARY_IDB_STORE, 'readonly');
    const store = tx.objectStore(LIBRARY_IDB_STORE);
    const req = store.openCursor();
    req.onsuccess = () => {
      const cursor = req.result;
      if (cursor) {
        if (cursor.value && typeof cursor.value === 'object') out[String(cursor.key)] = cursor.value;
        cursor.continue();
      } else {
        resolve(out);
      }
    };
    req.onerror = () => reject(req.error || new Error('IndexedDB read failed'));
  });
}
function idbWriteLibraryEntries(db, entriesMap) {
  return new Promise((resolve, reject) => {
    const tx = db.transaction(LIBRARY_IDB_STORE, 'readwrite');
    const store = tx.objectStore(LIBRARY_IDB_STORE);
    for (const [id, entry] of Object.entries(entriesMap || {})) {
      if (entry === null) store.delete(id);
      else store.put(serializeLibraryEntry(entry), id);
    }
    tx.oncomplete = () => resolve(true);
    tx.onerror = () => reject(tx.error || new Error('IndexedDB write failed'));
    tx.onabort = () => reject(tx.error || new Error('IndexedDB transaction aborted'));
  });
}
function idbReplaceLibrary(db, map) {
  return new Promise((resolve, reject) => {
    const tx = db.transaction(LIBRARY_IDB_STORE, 'readwrite');
    const store = tx.objectStore(LIBRARY_IDB_STORE);
    store.clear();
    for (const [id, entry] of Object.entries(map || {})) {
      if (entry) store.put(serializeLibraryEntry(entry), id);
    }
    tx.oncomplete = () => resolve(true);
    tx.onerror = () => reject(tx.error || new Error('IndexedDB write failed'));
    tx.onabort = () => reject(tx.error || new Error('IndexedDB transaction aborted'));
  });
}
async function readLocalLibraryAsync() {
  const legacy = readLocalLibrary();
  const pending = readLocalPendingSaves();
  if (!localLibrarySupportsIdb()) {
    return Object.keys(pending).length ? { ...legacy, ...pending } : legacy;
  }
  const db = await openLocalLibraryDb();
  if (!db) return Object.keys(pending).length ? { ...legacy, ...pending } : legacy;
  let stored;
  try { stored = await idbGetAllLibraryEntries(db); }
  catch {
    localLibraryIdbFailed = true;
    localLibraryDbPromise = null;
    return Object.keys(pending).length ? { ...legacy, ...pending } : legacy;
  }
  const merged = { ...stored };
  const toPersist = {};
  for (const source of [legacy, pending]) {
    for (const [id, entry] of Object.entries(source)) {
      if (!entry || typeof entry !== 'object') continue;
      const cur = merged[id];
      if (!cur || (entry.savedAt || 0) >= (cur.savedAt || 0)) {
        merged[id] = entry;
        toPersist[id] = entry;
      }
    }
  }
  if (Object.keys(toPersist).length) {
    try {
      await idbWriteLibraryEntries(db, toPersist);
      if (Object.keys(legacy).length) {
        try { localStorage.removeItem(LIBRARY_KEY); } catch {}
      }
      if (Object.keys(pending).length) {
        writeLocalPendingSaves({});
      }
    } catch {
      // Keep legacy/pending intact if IDB write fails so nothing is lost.
    }
  } else if (Object.keys(legacy).length) {
    try { localStorage.removeItem(LIBRARY_KEY); } catch {}
  }
  return merged;
}
async function writeLocalLibraryEntry(id, entry) {
  if (localLibrarySupportsIdb()) {
    const db = await openLocalLibraryDb();
    if (db) {
      try {
        await idbWriteLibraryEntries(db, { [id]: entry });
        const pending = readLocalPendingSaves();
        if (Object.hasOwn(pending, id)) {
          delete pending[id];
          writeLocalPendingSaves(pending);
        }
        broadcastLocalLibraryChange();
        return true;
      } catch (e) {
        console.error('IndexedDB library save failed:', e);
        showToast("Couldn't save — this browser's storage is full or blocked. Export the tree as JSON instead, or sign in to store it in your account.");
        return false;
      }
    }
  }
  return writeLocalLibrary(libraryCache);
}
async function writeLocalLibraryBatch(entriesMap, fullCache) {
  if (localLibrarySupportsIdb()) {
    const db = await openLocalLibraryDb();
    if (db) {
      try {
        await idbWriteLibraryEntries(db, entriesMap);
        broadcastLocalLibraryChange();
        return true;
      } catch (e) {
        console.error('IndexedDB library batch save failed:', e);
        showToast("Couldn't save — this browser's storage is full or blocked. Export the tree as JSON instead, or sign in to store it in your account.");
        return false;
      }
    }
  }
  return writeLocalLibrary(fullCache);
}
async function writeLocalLibraryAll(map) {
  if (localLibrarySupportsIdb()) {
    const db = await openLocalLibraryDb();
    if (db) {
      try {
        await idbReplaceLibrary(db, map);
        writeLocalPendingSaves({});
        broadcastLocalLibraryChange();
        return true;
      } catch (e) {
        console.error('IndexedDB library write failed:', e);
        showToast("Couldn't save — this browser's storage is full or blocked. Export the tree as JSON instead, or sign in to store it in your account.");
        return false;
      }
    }
  }
  return writeLocalLibrary(map);
}
try {
  if (typeof BroadcastChannel === 'function') {
    localLibraryChannel = new BroadcastChannel(LIBRARY_CHANNEL_NAME);
    localLibraryChannel.addEventListener('message', ev => {
      if (ev.data?.type === 'library-changed' && ev.data.nonce !== lastLocalSyncNonce && !state.accountUser) {
        void refreshLibraryFromSource();
      }
    });
  }
} catch {}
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
  if (typeof data.treeId === 'string' && data.treeId && !summary.builtinId) summary.treeId = data.treeId.slice(0, 120);

  if (Array.isArray(data.nodes)) {
    summary.nodeCount = data.nodes.length;
    if (data.nodes.length > 0 && !summary.builtinId) {
      const sig = signatureFromNodes(data.nodes);
      if (sig && sig.length <= 2000) summary.signature = sig;
      const labels = data.nodes.map(n => String(n.label ?? ''));
      if (labels.length) summary.nodeLabels = labels;
      const ids = data.nodes.map(n => String(n.id ?? ''));
      if (ids.length) summary.nodeIds = ids;
    }
  } else if (entry._meta) {
    if (typeof entry._meta.treeId === 'string' && entry._meta.treeId && !summary.builtinId) summary.treeId = entry._meta.treeId.slice(0, 120);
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
  if (typeof summary?.treeId === 'string' && summary.treeId && !builtinId) data.treeId = summary.treeId;
  if (isDraft) data.nodes = [];

  const entry = { name, savedAt, data };
  if (customName) entry.customName = true;
  if (builtinId) entry.builtinId = builtinId;
  if (!builtinId && !isDraft) {
    entry._summaryOnly = true;
    entry._meta = {
      treeId: typeof summary?.treeId === 'string' && summary.treeId ? summary.treeId : null,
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

function countDoneNodesInRecord(rec, nodeIds, nodeLabels) {
  if (!rec || typeof rec !== 'object') return 0;
  const count = Math.max(Array.isArray(nodeIds) ? nodeIds.length : 0, Array.isArray(nodeLabels) ? nodeLabels.length : 0);
  let done = 0;
  for (let i = 0; i < count; i++) {
    const slug = Array.isArray(nodeIds) ? nodeIds[i] : null;
    const label = Array.isArray(nodeLabels) ? nodeLabels[i] : null;
    const item = (slug && Object.hasOwn(rec, slug) ? rec[slug] : null)
      || (label && Object.hasOwn(rec, label) ? rec[label] : null);
    if (item?.done) done++;
  }
  return done;
}

function libraryProgressFor(entryOrData, activeTreeId = null) {
  if (!entryOrData) return { done: 0, total: 0 };
  if (entryOrData._summaryOnly) {
    const meta = entryOrData._meta || {};
    const total = typeof meta.nodeCount === 'number' ? meta.nodeCount : null;
    if (!total) return { done: 0, total };
    const treeId = meta.treeId || entryOrData.data?.treeId || activeTreeId;
    if (treeId && (Array.isArray(meta.nodeIds) || Array.isArray(meta.nodeLabels))) {
      const rec = progressCache[`tree:${treeId}`];
      if (rec) return { done: countDoneNodesInRecord(rec, meta.nodeIds, meta.nodeLabels), total };
    }
    if (meta.signature && (Array.isArray(meta.nodeIds) || Array.isArray(meta.nodeLabels))) {
      const rec = progressCache[meta.signature];
      if (rec) return { done: countDoneNodesInRecord(rec, meta.nodeIds, meta.nodeLabels), total };
    }
    const bySlug = entryOrData.data?.collectionId
      ? progressCache[typeof getCatalogTreeId === 'function' ? getCatalogTreeId(entryOrData.data.collectionId) : `builtin:${entryOrData.data.collectionId}`]
      : null;
    if (bySlug && Array.isArray(meta.nodeIds)) {
      return { done: meta.nodeIds.filter(id => bySlug[id]?.done).length, total };
    }
    return { done: 0, total };
  }
  const entryData = (entryOrData.data && !Array.isArray(entryOrData.nodes)) ? entryOrData.data : entryOrData;
  const total = entryData.nodes?.length || 0;
  if (!total) return { done: 0, total: 0 };
  const nodeIds = entryData.nodes.map(n => String(n.id ?? ''));
  const nodeLabels = entryData.nodes.map(n => String(n.label ?? ''));
  const treeId = entryData.treeId || activeTreeId;
  if (treeId) {
    const byId = progressCache[`tree:${treeId}`];
    if (byId) return { done: countDoneNodesInRecord(byId, nodeIds, nodeLabels), total };
  }
  const rec = progressCache[signatureFromNodes(entryData.nodes)];
  if (rec) return { done: countDoneNodesInRecord(rec, nodeIds, nodeLabels), total };
  const bySlug = entryData.collectionId
    ? progressCache[typeof getCatalogTreeId === 'function' ? getCatalogTreeId(entryData.collectionId) : `builtin:${entryData.collectionId}`]
    : null;
  if (bySlug) return { done: entryData.nodes.filter(n => bySlug[n.id]?.done).length, total };
  return { done: 0, total };
}

/* ── source switching ──
   Called at load (guest view, before Firebase resolves a persisted session)
   and by handleCloudAuthChange (account.js) on every sign-in/out. */
async function refreshLibraryFromSource() {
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
    const hadLibrary = !switchedUid && libraryLastFetchedAt > 0;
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
              let batchChanged = false;
              for (const { id, summary } of results) {
                if (!summary) {
                  if (Object.hasOwn(libraryCache, id)) { delete libraryCache[id]; batchChanged = true; }
                  continue;
                }
                const cached = localMeta[id];
                if (cached && cached.savedAt === summary.savedAt) {
                  if (!summary.treeId && cached.treeId) summary.treeId = cached.treeId;
                  if (summary.nodeCount == null && typeof cached.nodeCount === 'number') summary.nodeCount = cached.nodeCount;
                  if (!summary.signature && cached.signature) summary.signature = cached.signature;
                  if (!summary.nodeLabels && Array.isArray(cached.nodeLabels)) summary.nodeLabels = cached.nodeLabels;
                  if (!summary.nodeIds && Array.isArray(cached.nodeIds)) summary.nodeIds = cached.nodeIds;
                }
                libraryCache[id] = entryFromLibrarySummary(summary, prevFullEntries[id]);
                batchChanged = true;
                if (summary.builtinId || summary.nodeCount === 0 || summary.signature || summary.treeId) {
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
          libraryCache = data && typeof data === 'object' ? data : {};
        }

        await retryTreeExitSaves(uid);
        if (isStale()) return;
      } catch (e) {
        if (isStale()) return;
        console.error('Could not load cloud library:', e);
        libraryLoadFailed = true;
        libraryLoading = false;
        if (hadLibrary) libraryReady = true; // a failed refresh leaves the list from last time usable
        else {
          libraryCache = {};
          showToast("Couldn't load your saved trees from your account.");
        }
        notifyLibraryChanged();
        return;
      }
      // Trees made in this browser before signing in come along: always into an
      // empty account, otherwise once per sign-in. The guest copies stay put.
      const isEmptyAccount = Object.keys(libraryCache).length === 0;
      if (isEmptyAccount || state.accountUser.isNewSignIn) {
        const local = await readLocalLibraryAsync();
        if (isStale()) return;
        const broughtBefore = isEmptyAccount ? new Set() : readBroughtGuestTrees(uid);
        const bring = Object.fromEntries(Object.entries(local).filter(([id]) => !libraryCache[id] && !broughtBefore.has(id)));
        const count = Object.keys(bring).length;
        if (count > 0) {
          const seeded = await seedCloudLibrary(uid, bring);
          if (isStale()) return;
          if (seeded) {
            Object.assign(libraryCache, bring);
            rememberBroughtGuestTrees(uid, Object.keys(bring));
            if (!isEmptyAccount) showToast(count === 1 ? 'Added 1 tree from this browser to your account.' : t('Added {n} trees from this browser to your account.', { n: count }), 5000);
          }
        }
        state.accountUser.isNewSignIn = false;
      }
      if (isStale()) return;
      persistCloudLibraryMetaSnapshot(uid);
      libraryLastFetchedAt = Date.now();
      libraryReady = true;
      libraryLoading = false;
      libraryLoadFailed = false;
      notifyLibraryChanged();
      void syncOpenTreeWithLibrary();
      scheduleRestoreLastSession();
    })();
    libraryCloudInFlight = { uid, promise };
    try { await promise; } finally {
      if (libraryCloudInFlight?.promise === promise) libraryCloudInFlight = null;
    }
    return;
  } else {
    const gen = ++libraryLoadGen;
    libraryCacheUid = null;
    libraryReady = false;
    libraryLoading = false;
    libraryLoadFailed = false;
    libraryLastFetchedAt = 0;
    librarySource = 'local';
    const syncEntries = readLocalLibrary();
    const pendingEntries = localLibrarySupportsIdb() ? readLocalPendingSaves() : {};
    libraryCache = Object.keys(pendingEntries).length ? { ...syncEntries, ...pendingEntries } : syncEntries;
    if (localLibrarySupportsIdb()) {
      libraryReady = true;
      notifyLibraryChanged();
      const hydrated = await readLocalLibraryAsync();
      if (gen !== libraryLoadGen || state.accountUser || librarySource !== 'local') return;
      libraryCache = hydrated;
      notifyLibraryChanged();
      void syncOpenTreeWithLibrary();
      scheduleRestoreLastSession();
      return;
    }
  }
  libraryReady = true;
  notifyLibraryChanged();
  scheduleRestoreLastSession();
}

// Guest trees already copied into an account, so deleting one there keeps it deleted.
function broughtGuestTreesKey(uid) { return 'tree-library-brought-' + uid; }
function readBroughtGuestTrees(uid) {
  try { return new Set(JSON.parse(localStorage.getItem(broughtGuestTreesKey(uid)) || '[]')); }
  catch { return new Set(); }
}
function rememberBroughtGuestTrees(uid, ids) {
  try { localStorage.setItem(broughtGuestTreesKey(uid), JSON.stringify([...readBroughtGuestTrees(uid), ...ids])); } catch {}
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
  return librarySource !== 'cloud' || !state.accountUser || libraryReady;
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
  return writeLocalLibraryEntry(id, entry);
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
  return writeLocalLibraryAll(libraryCache);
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
  const catalogSlugs = [...(data.catalogLessons?.slugs || [])].sort();
  return JSON.stringify({ treeId: data.treeId || '', topic: data.topic || '', language: data.language || '', collectionId: data.collectionId || '', catalogSlugs, nodes });
}

/* ── what the canvas is a copy of ──
   state.savedTree describes the stored version the canvas last matched:
   { savedAt, key, lessons }. Autosave writes only when the canvas has moved away
   from it. Comparing against the library instead would mistake a newer version
   from another device for an unsaved edit here, and overwrite it.
   null means the tree was never stored; key null means "edited since". */
function canvasTreeJSON() { return buildTreeJSON(true, { catalogText: false }); }
function markTreeSaved(savedAt = null) {
  const lessons = new Map();
  state.nodes.forEach(n => { if (n._sessionTxt && !isCatalogLessonText(n)) lessons.set(n.slug, n._sessionTxt); });
  state.savedTree = { savedAt, key: treeContentKey(canvasTreeJSON()), lessons };
}
function treeHasUnsavedChanges() {
  if (!state.nodes.size) return false;
  return !state.savedTree || state.savedTree.key !== treeContentKey(canvasTreeJSON());
}
function hasPendingLessons() {
  for (const node of state.nodes.values()) if (node._lessonPending) return true;
  return false;
}

/* A tree too big for the session cache comes back without the lesson text the
   library already holds (node._lessonPending). This puts it back. */
function fillPendingLessons(data) {
  if (!data?.nodes || !hasPendingLessons()) return;
  const wasClean = !treeHasUnsavedChanges();
  const stored = new Map(data.nodes.map(n => [String(n.id ?? ''), n.content]));
  let opening = null;
  state.nodes.forEach(node => {
    if (!node._lessonPending) return;
    if (node._lessonPending === 'open') opening = node;
    delete node._lessonPending;
    const text = stored.get(node.slug);
    if (!node._sessionTxt && typeof text === 'string' && text) {
      node._sessionTxt = text;
      state.savedTree?.lessons.set(node.slug, text);
    }
    refreshNodeLessonIndicator(node);
  });
  if (wasClean) markTreeSaved(state.savedTree.savedAt);
  if (opening?._sessionTxt) continueViewer(opening.id);
}
function openPendingLesson(node) {
  state.nodes.forEach(n => { if (n._lessonPending) n._lessonPending = true; });
  node._lessonPending = 'open'; // fillPendingLessons() opens it on arrival
  showToast('Loading this lesson…', 2500);
  void syncOpenTreeWithLibrary();
}

/* Puts a stored tree on the canvas and links the two. */
function showLibraryTree(id, entry) {
  if (!loadFromJSON(entry.data)) return false; // clearMap() inside resets state.libraryId to null…
  state.libraryId = id;                        // …so re-link it: this load really is that entry
  markTreeSaved(entry.savedAt);
  if (typeof reconnectCatalogTree === 'function') void reconnectCatalogTree(entry.data);
  return true;
}

/* Runs after every library load. The canvas may hold a cached copy of a tree
   that has changed since (another device, another tab), or one whose lesson
   text was left out of the cache. */
async function syncOpenTreeWithLibrary() {
  const id = state.libraryId;
  const entry = id && libraryCache[id];
  if (!entry || entry.builtinId || !state.nodes.size) return;
  if (!hasPendingLessons() && state.savedTree && state.savedTree.savedAt === entry.savedAt) return;
  let full = null;
  try { full = entry._summaryOnly ? await ensureFullLibraryEntry(id) : entry; } catch {}
  if (!full?.data?.nodes?.length || state.libraryId !== id) return;
  fillPendingLessons(full.data);
  if (state.savedTree?.savedAt === full.savedAt) return;
  if (treeContentKey(canvasTreeJSON()) === treeContentKey(full.data)) { markTreeSaved(full.savedAt); return; }
  if (treeHasUnsavedChanges()) return; // edited on both sides: autosave will keep both versions
  const open = describeOpenNode(), viewport = { ...state.viewport };
  if (typeof flushViewerSaves === 'function') flushViewerSaves();
  if (!showLibraryTree(id, full)) return;
  Object.assign(state.viewport, viewport);
  applyTransform(false);
  restoreOpenNodeFromSession(open);
}

/* ── saving on the way out, signed in ──
   A per-account outbox survives interrupted network writes on page exit.
   Only the changed entry is sent, avoiding overwriting other saved trees.
   Each queued entry carries baseSavedAt, the version it was edited from. */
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
function dropQueuedTree(uid, id, queued) {
  const queue = readTreeExitQueue(uid);
  // A newer queued edit must survive completion of an earlier request.
  if (JSON.stringify(queue[id]) !== JSON.stringify(queued)) return;
  delete queue[id];
  writeTreeExitQueue(uid, queue);
}
async function sendQueuedTree(uid, id, queued, targetId = id) {
  const clean = serializeLibraryEntry(queued);
  try {
    await queueLibraryCloudWrite(() => window.cloud.setLibraryEntry(uid, targetId, clean));
    void syncLibraryIndexEntry(uid, targetId, clean);
    dropQueuedTree(uid, id, queued);
    return true;
  } catch { return false; } // Retain the outbox for the next page load.
}
// True when every topic and lesson of `older` is still there, unchanged, in `newer`.
function treeContains(newer, older) {
  const byId = new Map((newer?.nodes || []).map(n => [String(n.id), n]));
  return (older?.nodes || []).every(n => {
    const m = byId.get(String(n.id));
    return m && m.label === n.label && (m.explanation || '') === (n.explanation || '') && (!n.content || m.content === n.content);
  });
}
function otherVersionName(name) { return t('{name} (other version)', { name }); }
function announceOtherVersion(name) {
  showToast(t('"{name}" was changed in two places. Both versions are in My Trees.', { name }), 7000);
}
/* The account's copy may have changed (or been deleted) since a queued edit was
   made, so check before writing over it. */
async function settleQueuedTree(uid, id, queued) {
  const current = libraryCache[id];
  const base = queued.baseSavedAt;
  if (!current) {
    if (base) { dropQueuedTree(uid, id, queued); return; } // saved before, gone now: deleted on another device
    if (await sendQueuedTree(uid, id, queued)) libraryCache[id] = serializeLibraryEntry(queued);
    return;
  }
  let stored = null;
  try { stored = await window.cloud.getLibraryEntry(uid, id); } catch { return; }
  if (state.accountUser?.uid !== uid) return;
  const storedAt = stored?.savedAt ?? current.savedAt;
  if (storedAt === queued.savedAt) { dropQueuedTree(uid, id, queued); return; } // it did arrive
  if (base ? storedAt === base : storedAt < queued.savedAt) {
    libraryCache[id] = serializeLibraryEntry(queued);
    await sendQueuedTree(uid, id, queued);
    return;
  }
  if (treeContains(stored?.data, queued.data)) { dropQueuedTree(uid, id, queued); return; }
  const copyId = genLibraryId(), name = queued.name;
  const copy = { ...queued, name: otherVersionName(name), customName: true };
  if (copy.data?.treeId) copy.data = { ...copy.data, treeId: generateTreeId() };
  try {
    const clean = serializeLibraryEntry(copy);
    await queueLibraryCloudWrite(() => window.cloud.setLibraryEntry(uid, copyId, clean));
    void syncLibraryIndexEntry(uid, copyId, clean);
    libraryCache[copyId] = clean;
    dropQueuedTree(uid, id, queued);
    announceOtherVersion(name);
  } catch {}
}
async function retryTreeExitSaves(uid) {
  for (const [id, queued] of Object.entries(readTreeExitQueue(uid))) await settleQueuedTree(uid, id, queued);
}
function buildLibraryEntryPayload(name, savedAt = Date.now(), { ensureId = true } = {}) {
  if (typeof isUnmodifiedBuiltinTree === 'function' && isUnmodifiedBuiltinTree()) {
    return {
      name,
      savedAt,
      builtinId: state.builtinId,
      data: { topic: state.topic || name, collectionId: state.collectionId || state.builtinId },
    };
  }
  if (ensureId && typeof ensureTreeId === 'function') ensureTreeId();
  const snapshot = canvasTreeJSON();
  if (!snapshot) return null;
  return { name, savedAt, data: snapshot };
}

function autosaveTreeOnPageExit() {
  if (!libraryReady || !state.nodes.size) return;
  const previous = state.libraryId ? libraryCache[state.libraryId] : null;
  if (hasPendingLessons()) {
    if (!previous || previous._summaryOnly) return; // the session cache still says what's missing
    fillPendingLessons(previous.data);
  }
  const unmodifiedBuiltin = typeof isUnmodifiedBuiltinTree === 'function' && isUnmodifiedBuiltinTree();
  const newBuiltin = unmodifiedBuiltin && !state.libraryId && !state.savedTree?.deleted;
  if (!newBuiltin && !treeHasUnsavedChanges()) return;
  const entry = buildLibraryEntryPayload(previous ? previous.name : (state.topic || t('Untitled tree')), Date.now(), { ensureId: false });
  if (!entry) return;
  if (previous?.customName) entry.customName = true;
  if (!unmodifiedBuiltin && typeof ensureTreeId === 'function') {
    const treeId = ensureTreeId();
    if (treeId) entry.data.treeId = treeId;
  }
  const base = previous ? (state.savedTree?.savedAt ?? null) : null;
  const changedElsewhere = !!previous && base !== previous.savedAt;
  let id = previous ? state.libraryId : genLibraryId();
  if (librarySource === 'cloud' && state.accountUser) {
    const uid = state.accountUser.uid;
    const queue = readTreeExitQueue(uid);
    // An edit still waiting to be sent keeps the version it started from.
    const queued = { ...entry, baseSavedAt: queue[id] && Object.hasOwn(queue[id], 'baseSavedAt') ? queue[id].baseSavedAt : base };
    queue[id] = queued;
    if (!writeTreeExitQueue(uid, queue)) {
      showToast("Couldn't keep a backup of your tree. Save it manually before closing.");
      return;
    }
    state.libraryId = id;
    if (changedElsewhere) void settleQueuedTree(uid, id, queued).then(notifyLibraryChanged);
    else {
      libraryCache[id] = entry;
      void sendQueuedTree(uid, id, queued);
    }
    markTreeSaved(entry.savedAt);
    return;
  }
  if (changedElsewhere) {
    id = genLibraryId();
    announceOtherVersion(previous.name);
    entry.name = otherVersionName(previous.name);
    entry.customName = true;
  }
  if (localLibrarySupportsIdb()) {
    const clean = serializeLibraryEntry(entry);
    const pending = readLocalPendingSaves();
    pending[id] = clean;
    writeLocalPendingSaves(pending);
    libraryCache = { ...libraryCache, [id]: entry };
    state.libraryId = id;
    markTreeSaved(entry.savedAt);
    void openLocalLibraryDb().then(db => {
      if (!db) {
        if (writeLocalLibrary(libraryCache)) clearLocalPendingEntry(id, clean);
        return;
      }
      return idbWriteLibraryEntries(db, { [id]: clean }).then(() => {
        clearLocalPendingEntry(id, clean);
        broadcastLocalLibraryChange();
      });
    }).catch(() => {});
  } else {
    const next = { ...libraryCache, [id]: entry };
    if (writeLocalLibrary(next)) {
      libraryCache = next;
      state.libraryId = id;
      markTreeSaved(entry.savedAt);
    }
  }
}
const LAST_SESSION_KEY = 'tree-last-session';
const LAST_SESSION_CACHE_KEY = 'tree-last-session-cache';
const LAST_SESSION_CACHE_MAX_CHARS = 1200000;
let lastSessionRestoring = false;
let lastSessionRestored = false;
let lastSessionTimer = null;
let sessionRestoredFromCache = null; // { uid, libraryId, builtinId }

function scheduleRestoreLastSession() {
  if (lastSessionRestored || lastSessionRestoring) return;
  if (lastSessionTimer !== null) clearTimeout(lastSessionTimer);
  lastSessionTimer = setTimeout(() => {
    lastSessionTimer = null;
    void restoreLastSession();
  }, 0);
}

function readLastSession() {
  try {
    const raw = JSON.parse(localStorage.getItem(LAST_SESSION_KEY) || 'null');
    return raw && typeof raw === 'object' ? raw : null;
  } catch { return null; }
}

function readLastSessionCache() {
  try {
    const raw = JSON.parse(localStorage.getItem(LAST_SESSION_CACHE_KEY) || 'null');
    return raw && typeof raw === 'object' ? raw : null;
  } catch { return null; }
}

function clearLastSession() {
  sessionRestoredFromCache = null;
  try {
    localStorage.removeItem(LAST_SESSION_KEY);
    localStorage.removeItem(LAST_SESSION_CACHE_KEY);
  } catch {}
}

function writeLastSessionCache(meta, activeNode) {
  if (typeof buildTreeJSON !== 'function') return;
  const progress = {};
  state.nodes.forEach(n => {
    const rec = nodeProgressRecord(n);
    if (!isEmptyProgressRecord(rec)) progress[progressNodeKey(n)] = rec;
  });
  const payload = {
    v: 2,
    uid: meta.uid,
    libraryId: meta.libraryId,
    builtinId: meta.builtinId,
    builtinLocale: state.builtinLocale || null,
    builtinVersion: state.builtinVersion ?? null,
    builtinBaseKey: state.builtinBaseKey || null,
    nodeSlug: meta.nodeSlug,
    activeLesson: activeNode?._sessionTxt || null,
    progress,
    saved: state.savedTree ? { savedAt: state.savedTree.savedAt, edited: treeHasUnsavedChanges() } : null,
    tree: canvasTreeJSON(),
    pending: [...state.nodes.values()].filter(n => n._lessonPending).map(n => n.slug),
  };
  let text = JSON.stringify(payload);
  if (text.length > LAST_SESSION_CACHE_MAX_CHARS) {
    // Leave out lesson text the library already holds; it's filled back in on return.
    for (const node of payload.tree.nodes) {
      if (node.content && state.savedTree?.lessons.get(node.id) === node.content) {
        delete node.content;
        payload.pending.push(node.id);
      }
    }
    text = JSON.stringify(payload);
  }
  try { localStorage.setItem(LAST_SESSION_CACHE_KEY, text); }
  catch {
    try { localStorage.removeItem(LAST_SESSION_CACHE_KEY); } catch {}
    if (!state.savedTree) autosaveTreeOnPageExit(); // too big to stage here and stored nowhere else
  }
}

function describeOpenNode() {
  const viewerOpen = !!document.getElementById('session-viewer')?.classList.contains('sv-open')
    && typeof viewer !== 'undefined' && viewer.nodeId != null && state.nodes.has(viewer.nodeId);
  const learnOpen = !viewerOpen && !!document.getElementById('modal-backdrop')?.classList.contains('open')
    && typeof _modalNodeId !== 'undefined' && _modalNodeId != null && state.nodes.has(_modalNodeId);
  const node = viewerOpen ? state.nodes.get(viewer.nodeId) : (learnOpen ? state.nodes.get(_modalNodeId) : null);
  const notesOpen = viewerOpen && !!document.getElementById('sv-notes-panel')?.classList.contains('open');
  return { nodeSlug: node?.slug || null, viewerOpen, learnOpen, notesOpen };
}

function saveLastSession() {
  if (lastSessionRestoring) return;
  try {
    if (!state.nodes.size || (state.savedTree?.deleted && !treeHasUnsavedChanges())) {
      clearLastSession();
      return;
    }
    const libraryId = state.libraryId || null;
    const builtinId = state.builtinId || null;
    const open = describeOpenNode();
    // Keep the cached signed-in uid while Firebase auth is still booting so an
    // early click doesn't downgrade a signed-in session pointer to guest (null).
    const uid = state.accountUser?.uid
      || (sessionRestoredFromCache?.uid && sessionRestoredFromCache.libraryId === libraryId && sessionRestoredFromCache.builtinId === builtinId
        ? sessionRestoredFromCache.uid
        : null);
    const meta = { uid, libraryId, builtinId, ...open, savedAt: Date.now() };
    localStorage.setItem(LAST_SESSION_KEY, JSON.stringify(meta));
    const activeNode = open.nodeSlug ? [...state.nodes.values()].find(n => n.slug === open.nodeSlug) : null;
    writeLastSessionCache(meta, activeNode);
  } catch {}
}

function restoreOpenNodeFromSession(saved, activeLesson = null) {
  if (!state.nodes.size || !saved?.nodeSlug) return false;
  const node = [...state.nodes.values()].find(n => n.slug === saved.nodeSlug);
  if (!node) return false;
  if (saved.viewerOpen) {
    if (!node._sessionTxt && activeLesson) {
      node._sessionTxt = activeLesson;
      if (node._builtinLesson) node._builtinLesson.loadedTxt = activeLesson;
    }
    if (node._sessionTxt && typeof openViewer === 'function') {
      openViewer(node._sessionTxt, node.id);
    } else if (node._builtinLesson && typeof openBuiltinNodeLesson === 'function') {
      void openBuiltinNodeLesson(node);
    }
    if (saved.notesOpen
      && document.getElementById('session-viewer')?.classList.contains('sv-open')
      && !document.getElementById('sv-notes-panel')?.classList.contains('open')
      && typeof toggleNotesPanel === 'function') {
      toggleNotesPanel();
    }
    return true;
  }
  if (saved.learnOpen && typeof openLearnModal === 'function') {
    openLearnModal(node.id);
    return true;
  }
  return false;
}

// Instant 0ms restore from localStorage snapshot — runs immediately after
// scripts load, before IndexedDB, Firebase auth, or catalog HTTP fetches finish.
function tryRestoreLastSessionFromCache() {
  if (lastSessionRestored || lastSessionRestoring) return false;
  if (state.nodes.size > 0) { lastSessionRestored = true; return false; }
  if (location.hash && location.hash.startsWith('#explore=')) { lastSessionRestored = true; return false; }
  const saved = readLastSession();
  const cache = readLastSessionCache();
  if (!saved || !cache || !cache.tree || !Array.isArray(cache.tree.nodes) || !cache.tree.nodes.length) return false;
  if (cache.uid !== saved.uid || cache.libraryId !== saved.libraryId || cache.builtinId !== saved.builtinId) return false;
  // Caches from before v2 can't tell catalog lesson text from the learner's own; reopen those trees normally.
  if (cache.v !== 2 && (cache.builtinId || cache.partial)) return false;
  let cloudHint = false;
  try { cloudHint = localStorage.getItem('tree-cloud-session') === '1'; } catch {}
  const curUid = state.accountUser?.uid || null;
  if (saved.uid) {
    if (curUid && curUid !== saved.uid) return false;
    if (!curUid && !cloudHint) return false;
  } else {
    if (curUid || cloudHint) return false;
  }

  lastSessionRestored = true;
  lastSessionRestoring = true;
  try {
    if (!loadFromJSON(cache.tree)) return false;
    state.libraryId = cache.libraryId || null;
    if (cache.builtinId) {
      state.collectionId = cache.builtinId;
      state.builtinId = cache.builtinId;
      state.builtinLocale = cache.builtinLocale || null;
      state.builtinVersion = cache.builtinVersion ?? null;
      state.builtinBaseKey = cache.builtinBaseKey || null;
      if (typeof loadCatalogIndex === 'function') void loadCatalogIndex();
    }
    const pending = new Set(cache.pending || []);
    if (pending.size) state.nodes.forEach(node => {
      if (!pending.has(node.slug) || node._sessionTxt) return;
      node._lessonPending = true;
      refreshNodeLessonIndicator(node);
    });
    if (cache.v !== 2 && cache.libraryId) state.savedTree = { savedAt: null, key: null, lessons: new Map() };
    else if (cache.saved) {
      markTreeSaved(cache.saved.savedAt);
      if (cache.saved.edited) Object.assign(state.savedTree, { key: null, lessons: new Map() });
    }
    if (saved.uid) {
      // Signed-in progress hasn't arrived from Firebase yet: start from what was
      // on screen last time so completions, answers and notes show at once.
      startWithCachedProgress(saved.uid, cache.progress);
      applyProgressToActiveTree();
    }
    restoreOpenNodeFromSession(saved, cache.activeLesson || null);
    sessionRestoredFromCache = {
      uid: saved.uid || null,
      libraryId: cache.libraryId || null,
      builtinId: cache.builtinId || null,
    };
    if (libraryReady) void syncOpenTreeWithLibrary();
    return true;
  } catch (e) {
    console.error('Could not restore cached session:', e);
    lastSessionRestored = false;
    return false;
  } finally {
    lastSessionRestoring = false;
  }
}

function reconcileCachedSessionForUser(user) {
  if (!sessionRestoredFromCache) return;
  const nextUid = user?.uid || null, cachedUid = sessionRestoredFromCache.uid;
  if (cachedUid === nextUid) return;
  sessionRestoredFromCache = null;
  if (!cachedUid) return; // a guest signing in keeps the tree they are studying
  // Auth resolved to a different user (or session expired -> signed out):
  // discard the speculatively rendered cached tree and clear stale cache.
  if (treeHasUnsavedChanges() && !hasPendingLessons()) {
    // Edits that were never sent wait for that account's next sign-in.
    const queue = readTreeExitQueue(cachedUid);
    const id = state.libraryId || genLibraryId();
    const entry = buildLibraryEntryPayload(state.topic || t('Untitled tree'));
    if (entry) writeTreeExitQueue(cachedUid, { ...queue, [id]: { ...entry, baseSavedAt: state.savedTree?.savedAt ?? null } });
  }
  lastSessionRestored = false;
  try {
    if (typeof closeViewer === 'function') closeViewer();
    if (typeof closeModal === 'function') closeModal();
    clearMap();
  } catch {}
  clearLastSession();
}

async function restoreLastSession() {
  if (lastSessionRestored || lastSessionRestoring) return;
  if (tryRestoreLastSessionFromCache()) return;
  if (state.nodes.size > 0) { lastSessionRestored = true; return; }
  if (location.hash && location.hash.startsWith('#explore=')) { lastSessionRestored = true; return; }
  const saved = readLastSession();
  if (!saved || (!saved.libraryId && !saved.builtinId)) { lastSessionRestored = true; return; }
  const curUid = state.accountUser?.uid || null;
  if (saved.uid !== curUid) {
    let cloudPending = false;
    try { cloudPending = localStorage.getItem('tree-cloud-session') === '1'; } catch {}
    if (saved.uid && !curUid && cloudPending) return; // wait for Firebase auth to resolve
    lastSessionRestored = true;
    return;
  }
  lastSessionRestored = true;
  lastSessionRestoring = true;
  try {
    if (saved.libraryId && libraryCache[saved.libraryId]) {
      await openLibraryEntry(saved.libraryId);
    } else if (saved.builtinId && typeof openBuiltinTree === 'function') {
      await openBuiltinTree(saved.builtinId);
    }
    restoreOpenNodeFromSession(saved);
  } catch (e) {
    console.error('Could not restore last session:', e);
  } finally {
    lastSessionRestoring = false;
    saveLastSession();
  }
}

window.addEventListener('pagehide', () => {
  autosaveTreeOnPageExit();
  saveLastSession();
});
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'hidden') saveLastSession();
  else refreshCloudLibraryIfStale();
});
window.addEventListener('online', refreshCloudLibraryIfStale);
// Coming back to a signed-in tab picks up what other devices saved meanwhile.
function refreshCloudLibraryIfStale() {
  if (!state.accountUser || libraryLoading) return;
  if (libraryLoadFailed || Date.now() - libraryLastFetchedAt > LIBRARY_REFRESH_TTL_MS) void refreshLibraryFromSource();
}

// Preserves unsaved edits to the active tree before another tree replaces the
// canvas (My Trees → Open, Load JSON, catalog open, or tree designer import).
// Uses the same structural diff as pagehide autosave so unmodified trees do zero work.
function preserveCurrentTreeBeforeReplace() {
  autosaveTreeOnPageExit();
}

// Saving or exporting needs every lesson's text on the canvas first.
async function ensurePendingLessonsLoaded() {
  if (hasPendingLessons()) await syncOpenTreeWithLibrary();
  if (!hasPendingLessons()) return true;
  showToast("Couldn't load this tree's lessons — check your connection and try again.");
  return false;
}

/* ── save ──
   If the tree is already linked to an entry, overwrite it in place ("I edited
   a tree I opened from here, save my changes back"); otherwise it's a first
   save, so ask for a name. A failed write is rolled back so the grid never
   shows something that isn't actually stored. */
async function saveCurrentTreeToLibrary() {
  if (!state.nodes.size) { showToast('Add a topic before saving the tree.', 3000); return; }
  if (!isLibraryReadyForWrite() && !(await ensureLibraryReadyForWrite())) return;
  if (!(await ensurePendingLessonsLoaded())) return;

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
    } else {
      markTreeSaved(entry.savedAt);
      showToast(`Saved changes to "${libraryEntryDisplayName(entry)}".`, 3000);
    }
    renderLibraryGrid();
    return;
  }

  const rawName = await appPrompt({
    title: t('Save tree'),
    message: t('Name this tree:'),
    defaultValue: state.topic || t('Untitled tree'),
    confirmLabel: t('Save'),
  });
  const name = (rawName || '').trim();
  if (!name) return;
  const entry = buildLibraryEntryPayload(name);
  if (!entry) return;
  const id = genLibraryId();
  libraryCache[id] = entry;
  if (await persistLibraryEntry(id, entry)) {
    state.libraryId = id;
    markTreeSaved(entry.savedAt);
    saveLastSession();
  }
  else delete libraryCache[id];
  renderLibraryGrid();
}

/* "Save as new copy" — only offered once the tree is linked to an entry:
   branch off the saved version without overwriting it. */
async function saveCurrentTreeAsNewCopy() {
  if (!state.nodes.size) { showToast('Add a topic before saving the tree.', 3000); return; }
  if (!isLibraryReadyForWrite() && !(await ensureLibraryReadyForWrite())) return;
  if (!(await ensurePendingLessonsLoaded())) return;
  const rawName = await appPrompt({
    title: t('Save as new copy'),
    message: t('Name this copy:'),
    defaultValue: (state.topic || t('Untitled tree')) + t(' copy'),
    confirmLabel: t('Save'),
  });
  const name = (rawName || '').trim();
  if (!name) return;
  const entry = buildLibraryEntryPayload(name, Date.now(), { ensureId: false });
  if (!entry) return;
  const prevTreeId = state.treeId;
  if (!entry.builtinId && typeof generateTreeId === 'function') {
    entry.data.treeId = generateTreeId();
  }
  const id = genLibraryId();
  libraryCache[id] = entry;
  if (await persistLibraryEntry(id, entry)) {
    state.libraryId = id;
    if (!entry.builtinId && entry.data.treeId) state.treeId = entry.data.treeId;
    markTreeSaved(entry.savedAt);
    saveLastSession();
  } else {
    delete libraryCache[id];
    state.treeId = prevTreeId;
  }
  renderLibraryGrid();
}

/* ── open / rename / duplicate / delete ── */
function canOpenAsCollectionDraft(entry) {
  if (!entry || entry.data?.nodes?.length) return false;
  const cid = entry.data?.collectionId;
  if (!cid) return false;
  if (typeof mathItems !== 'undefined' && mathItems.get(cid)?.scope) return true;
  if (typeof resolveExplorerNode === 'function' && resolveExplorerNode(cid)?.scope) return true;
  return !!entry.data?.customScope;
}

function openLibraryEntry(id) {
  const entry = libraryCache[id];
  if (!entry) return;
  const builtinId = resolvedBuiltinIdForEntry(entry);
  if (builtinId && typeof openBuiltinTree === 'function') {
    closeLibraryModal();
    void openBuiltinTree(builtinId, id);
    return;
  }
  if (!entry._summaryOnly && canOpenAsCollectionDraft(entry)) {
    closeLibraryModal();
    openMathTreeBuilder(entry.data.collectionId, id);
    return;
  }
  const needsCloudHydration = entry._summaryOnly
    || (!entry.data?.nodes?.length && entry.data?.collectionId && librarySource === 'cloud' && state.accountUser && typeof window.cloud?.getLibraryEntry === 'function');
  if (needsCloudHydration) {
    if (openingLibraryIds.has(id)) return;
    const reqGen = ++openLibraryRequestGen;
    const uid = state.accountUser?.uid || null;
    openingLibraryIds.add(id);
    renderLibraryGrid();
    return (async () => {
      let hydrated = null;
      try {
        if (!entry._summaryOnly) entry._summaryOnly = true;
        hydrated = await ensureFullLibraryEntry(id);
      } catch (e) {
        console.error('Could not load saved tree:', e);
      } finally {
        openingLibraryIds.delete(id);
      }
      if (reqGen !== openLibraryRequestGen || (state.accountUser?.uid || null) !== uid) {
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
      if (canOpenAsCollectionDraft(hydrated)) {
        closeLibraryModal();
        openMathTreeBuilder(hydrated.data.collectionId, id);
        return;
      }
      preserveCurrentTreeBeforeReplace();
      if (!showLibraryTree(id, libraryCache[id]?._summaryOnly ? hydrated : (libraryCache[id] || hydrated))) { renderLibraryGrid(); return; }
      saveLastSession();
      closeLibraryModal();
    })();
  }
  preserveCurrentTreeBeforeReplace();
  if (!showLibraryTree(id, libraryCache[id] || entry)) return;
  saveLastSession();
  closeLibraryModal();
}

async function renameLibraryEntry(id) {
  if (!isLibraryReadyForWrite() && !(await ensureLibraryReadyForWrite())) return;
  let entry = libraryCache[id];
  if (!entry) return;
  const rawName = await appPrompt({
    title: t('Rename tree'),
    message: t('Rename tree:'),
    defaultValue: libraryEntryDisplayName(entry),
    confirmLabel: t('Rename'),
  });
  const name = (rawName || '').trim();
  if (!name) return;

  if (librarySource === 'cloud' && state.accountUser && (entry._summaryOnly || typeof window.cloud?.patchLibraryEntryMeta === 'function')) {
    const uid = state.accountUser.uid;
    // Only the name goes out: this browser's copy of the tree itself may be out of date.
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
  const clonedData = entry.data ? JSON.parse(JSON.stringify(entry.data)) : {};
  if (!entry.builtinId && typeof generateTreeId === 'function') {
    clonedData.treeId = generateTreeId();
  }
  const copy = { name: libraryEntryDisplayName(entry) + t(' copy'), customName: true, savedAt: Date.now(), data: clonedData };
  if (entry.builtinId) copy.builtinId = entry.builtinId;
  libraryCache[newId] = copy;
  if (!(await persistLibraryEntry(newId, copy))) delete libraryCache[newId];
  renderLibraryGrid();
}

async function deleteLibraryEntry(id, event = null) {
  if (!isLibraryReadyForWrite() && !(await ensureLibraryReadyForWrite())) return;
  const entry = libraryCache[id];
  if (!entry) return;
  const displayName = libraryEntryDisplayName(entry);
  const ok = await appConfirm({
    title: t('Delete tree'),
    message: t('Delete "{name}"? This can\'t be undone.', { name: displayName }),
    confirmLabel: t('Delete'),
    danger: true,
    shiftBypass: true,
    event,
  });
  if (!ok) return;
  if (libraryCache[id] !== entry) return;
  delete libraryCache[id];
  if (!(await persistLibraryEntry(id, null))) libraryCache[id] = entry;
  else {
    if (state.libraryId === id) {
      state.libraryId = null;
      if (state.savedTree) state.savedTree.deleted = true; // leaving must not save it right back
      const saved = readLastSession();
      if (saved?.libraryId === id) clearLastSession();
    }
    if (isShiftBypassActive(event)) showToast(t('Deleted "{name}".', { name: displayName }), 2500);
  }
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

function renderLibraryTracks(hasSavedTrees) {
  const section = document.getElementById('library-tracks-section');
  const row = document.getElementById('library-tracks-row');
  const treesHeading = document.getElementById('library-trees-heading');
  if (!section || !row) return;
  const tracks = typeof getCustomTrackMinis === 'function' ? getCustomTrackMinis() : [];
  section.classList.toggle('hidden', tracks.length === 0);
  if (treesHeading) treesHeading.classList.toggle('hidden', tracks.length === 0 || !hasSavedTrees);
  if (!tracks.length) {
    row.replaceChildren();
    return;
  }
  row.innerHTML = tracks.map(track => {
    const prog = typeof mathMiniProgress === 'function'
      ? mathMiniProgress(track)
      : { completed: 0, started: 0, total: track.count };
    const pct = prog.total ? Math.round((prog.completed / prog.total) * 100) : 0;
    const statusText = prog.completed > 0 && prog.completed >= prog.total
      ? uiHTML('✓ Completed')
      : prog.completed > 0
        ? uiHTML('{done}/{total} completed', { done: prog.completed, total: prog.total })
        : prog.started > 0
          ? uiHTML('{started}/{total} started', { started: prog.started, total: prog.total })
          : uiHTML('{n} learning trees', { n: track.count });
    const meta = prog.started > 0 || prog.completed > 0
      ? `${uiHTML('{n} learning trees', { n: track.count })} · ${statusText}`
      : statusText;
    return `<button class="library-track-card" type="button" data-library-track-id="${svEsc(track.id)}">
      <span class="lt-top">
        <span class="lt-icon" aria-hidden="true">✦</span>
        <span class="lt-name">${svEsc(track.name)}</span>
        <span class="lt-arrow" aria-hidden="true">↗</span>
      </span>
      ${prog.completed > 0 ? `<span class="lc-progress-track"><span class="lc-progress-bar" style="width:${pct}%"></span></span>` : ''}
      <span class="lt-meta">${meta}</span>
    </button>`;
  }).join('');
  row.querySelectorAll('.library-track-card').forEach(btn => {
    btn.addEventListener('click', () => {
      const trackId = btn.dataset.libraryTrackId;
      if (trackId && typeof openMathAtlas === 'function') {
        openMathAtlas({ target: trackId, returnTo: 'library' });
      }
    });
  });
}

function renderLibraryGrid() {
  const grid  = document.getElementById('library-grid');
  const empty = document.getElementById('library-empty');
  const ids   = Object.keys(libraryCache).sort((a, b) => (libraryCache[b].savedAt || 0) - (libraryCache[a].savedAt || 0));

  renderLibraryTracks(ids.length > 0);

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
  saveBtn.classList.toggle('hidden', !(hasCurrentTree && !linkedToOpen));
  uiText(saveBtn.querySelector('[data-ui-text]') || saveBtn, 'Save current tree');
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
    const isOpen = state.libraryId === id;
    const activeTreeId = isOpen && state.treeId ? state.treeId : null;
    let done = 0;
    let showProgress = !collectionDraft && !summaryUnknownCount;
    if (builtinPointer) {
      const canonicalKey = typeof getCatalogTreeId === 'function' ? getCatalogTreeId(resolvedBuiltinId, builtinMeta) : `builtin:${resolvedBuiltinId}`;
      const canonical = progressCache[canonicalKey];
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
      if ((entry._meta?.treeId || activeTreeId) && (Array.isArray(entry._meta?.nodeIds) || Array.isArray(entry._meta?.nodeLabels))) {
        done = libraryProgressFor(entry, activeTreeId).done;
      } else if (entry._meta?.signature && (Array.isArray(entry._meta?.nodeIds) || Array.isArray(entry._meta?.nodeLabels))) {
        done = libraryProgressFor(entry, activeTreeId).done;
      } else if (entry.data?.collectionId && Array.isArray(entry._meta?.nodeIds)) {
        done = libraryProgressFor(entry, activeTreeId).done;
      } else {
        showProgress = false;
      }
    } else {
      done = libraryProgressFor(entry, activeTreeId).done;
    }
    const pct = total ? Math.round((done / total) * 100) : 0;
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
        <button class="btn danger lc-del" data-shift-confirm title="${svEsc(t('Delete — hold Shift to skip confirmation'))}">${uiHTML('Delete')}</button>
      </div>
    `;
    card.querySelector('.lc-open').addEventListener('click', () => openLibraryEntry(id));
    card.querySelector('.lc-rename').addEventListener('click', () => renameLibraryEntry(id));
    card.querySelector('.lc-dup').addEventListener('click', () => duplicateLibraryEntry(id));
    card.querySelector('.lc-del').addEventListener('click', e => deleteLibraryEntry(id, e));
    grid.appendChild(card);
  });
  if (needsCatalogIndex) void loadCatalogIndex();
}

/* ── modal open/close ── */
async function openLibraryModal() {
  // The ready-made tree being studied belongs in the list from the start; a tree
  // someone is still building gets there through "Save current tree", with a name.
  if (state.libraryId ? libraryCache[state.libraryId] : isUnmodifiedBuiltinTree()) preserveCurrentTreeBeforeReplace();
  document.getElementById('library-modal-backdrop').classList.add('open');
  const expectedSource = state.accountUser ? 'cloud' : 'local';
  if (libraryReady && librarySource === expectedSource) {
    renderLibraryGrid();
    refreshCloudLibraryIfStale();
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
document.getElementById('empty-my-trees-btn')?.addEventListener('click', openLibraryModal);
document.getElementById('library-modal-close').addEventListener('click', closeLibraryModal);
document.getElementById('library-modal-backdrop').addEventListener('click', e => {
  if (e.target === document.getElementById('library-modal-backdrop')) closeLibraryModal();
});
document.getElementById('btn-save-current-tree').addEventListener('click', saveCurrentTreeToLibrary);
document.getElementById('btn-save-current-tree-copy').addEventListener('click', saveCurrentTreeAsNewCopy);
document.getElementById('library-new-track')?.addEventListener('click', () => {
  closeLibraryModal();
  if (typeof openTrackModal === 'function') openTrackModal({ returnTo: 'library' });
});

onEscape(100, () => {
  if (!document.getElementById('library-modal-backdrop').classList.contains('open')) return false;
  closeLibraryModal();
  return true;
});

// Instant restore from local session cache right after scripts finish executing
// (before IndexedDB, Firebase, or catalog fetches complete).
setTimeout(() => { tryRestoreLastSessionFromCache(); }, 0);
// Guest view is available immediately; refreshed again when Firebase reports a signed-in session.
refreshLibraryFromSource();

window.addEventListener('storage', e => {
  if ((e.key === LIBRARY_KEY || e.key === LIBRARY_SYNC_KEY) && !state.accountUser) {
    if (e.key === LIBRARY_SYNC_KEY && e.newValue === lastLocalSyncNonce) return;
    void refreshLibraryFromSource();
  }
});

document.addEventListener('ui-language-change', renderLibraryGrid);
document.addEventListener('tracks-updated', () => {
  if (document.getElementById('library-modal-backdrop')?.classList.contains('open')) renderLibraryGrid();
});
document.addEventListener('catalog-loaded', () => {
  if (document.getElementById('library-modal-backdrop')?.classList.contains('open')) renderLibraryGrid();
});
