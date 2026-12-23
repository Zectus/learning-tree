// An in-memory stand-in for window.cloud (js/persistence/cloud.js) that several
// simulated devices can share, plus the small helpers those tests need.
const copy = v => (v === undefined || v === null ? null : JSON.parse(JSON.stringify(v)));

const newAccount = () => ({ library: {}, index: {}, progress: {}, writes: [] });

function fakeCloud(db) {
  return {
    getUsername: async () => 'u',
    getLibraryKeys: async () => Object.keys(db.library),
    getLibraryIndex: async () => copy(db.index) || {},
    getLibraryEntry: async (uid, id) => copy(db.library[id]),
    getLibraryEntryMeta: async (uid, id) => (db.library[id] ? { name: db.library[id].name, savedAt: db.library[id].savedAt } : null),
    getLibrary: async () => copy(db.library) || {},
    setLibraryEntry: async (uid, id, entry) => { db.library[id] = copy(entry); db.writes.push(`tree ${id}`); },
    removeLibraryEntry: async (uid, id) => { delete db.library[id]; },
    updateLibraryEntries: async (uid, entries) => { Object.assign(db.library, copy(entries)); },
    setLibraryIndexEntry: async (uid, id, summary) => { if (summary) db.index[id] = copy(summary); else delete db.index[id]; },
    updateLibraryIndexEntries: async (uid, map) => {
      for (const [id, summary] of Object.entries(map)) { if (summary) db.index[id] = copy(summary); else delete db.index[id]; }
    },
    getProgressKeys: async () => Object.keys(db.progress),
    getProgressForTree: async (uid, key) => copy(db.progress[key]),
    getProgress: async () => copy(db.progress) || {},
    setProgress: async (uid, all) => { db.progress = copy(all) || {}; db.writes.push('progress all'); },
    // Same meaning as Firebase's multi-path update().
    patchProgress: async (uid, patch) => {
      db.writes.push('progress');
      for (const [path, value] of Object.entries(patch)) {
        const keys = path.split('/');
        let at = db.progress;
        for (const key of keys.slice(0, -1)) at = at[key] && typeof at[key] === 'object' ? at[key] : (at[key] = {});
        if (value === null) delete at[keys.at(-1)]; else at[keys.at(-1)] = copy(value);
      }
    },
    getTracks: async () => ({}),
  };
}

const wait = (ms = 0) => new Promise(resolve => setTimeout(resolve, ms));
async function signIn(app, db, uid = 'u1') {
  app.window.cloud = fakeCloud(db);
  await app.ev(`handleCloudAuthChange({ uid: '${uid}', email: 'u@example.com' })`);
  await wait(30);
}
const storageOf = app => Object.fromEntries(Object.keys(app.window.localStorage).map(k => [k, app.window.localStorage.getItem(k)]));
const leave = app => app.window.dispatchEvent(new app.window.Event('pagehide'));
function setVisible(app, visible) {
  Object.defineProperty(app.document, 'visibilityState', { value: visible ? 'visible' : 'hidden', configurable: true });
  app.document.dispatchEvent(new app.window.Event('visibilitychange'));
}

module.exports = { newAccount, fakeCloud, signIn, storageOf, leave, setVisible, wait };
