/* ═══════════════════════════════════════════════════════════
   cloud-boot.js — lazy loader for Firebase (cloud.js).
   Loads Firebase immediately only when a persisted signed-in session
   may exist; signed-out guests incur zero third-party Firebase requests
   until they open the Account modal or click Sign in.
   Kept as an external module so index.html needs zero inline scripts
   under its Content-Security-Policy.
═══════════════════════════════════════════════════════════ */
let cloudLoad = null;
window.ensureCloudLoaded = () => {
  if (window.cloud) return Promise.resolve();
  if (!cloudLoad) {
    cloudLoad = import('./cloud.js').catch(err => {
      cloudLoad = null;
      throw err;
    });
  }
  return cloudLoad;
};

let sessionHint = null;
try { sessionHint = localStorage.getItem('tree-cloud-session'); } catch {}
if (sessionHint === '1') {
  window.ensureCloudLoaded().catch(() => {});
} else if (sessionHint === null) {
  // First visit after the hint was introduced: only load Firebase on startup
  // if an existing Firebase Auth IndexedDB store is present (or if this
  // browser cannot inspect IndexedDB names, so existing sign-ins stay intact).
  if (typeof indexedDB !== 'undefined' && typeof indexedDB.databases === 'function') {
    indexedDB.databases().then(dbs => {
      if (dbs.some(db => db.name === 'firebaseLocalStorageDb')) {
        window.ensureCloudLoaded().catch(() => {});
      } else {
        try { localStorage.setItem('tree-cloud-session', '0'); } catch {}
      }
    }).catch(() => { window.ensureCloudLoaded().catch(() => {}); });
  } else {
    window.ensureCloudLoaded().catch(() => {});
  }
}
