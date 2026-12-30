/* ═══════════════════════════════════════════════════════════
   cloud.js — the only file that talks to Firebase directly.
   Sets up the app/auth/database once, then exposes a small
   surface (window.cloud) for everything else to call:
     cloud.signUp(email, password)      → resolves with the UserCredential
     cloud.signIn(email, password)
     cloud.signOutUser()
     cloud.claimUsername(uid, username) → true if claimed, false if taken
     cloud.getUsername(uid)             → this user's claimed username, or null
     cloud.sendPasswordReset(email)     → emails a link to choose a new password
     cloud.signsInWithPassword()        → false for Google accounts
     cloud.deleteAccount({password, username}) → erases the account and its data
     cloud.deleteCurrentUser()          → used to roll back a signup whose
                                           chosen username turned out taken
     cloud.getLibrary(uid)              → whole "My Trees" blob (legacy fallback)
     cloud.getLibraryIndex(uid)         → lightweight metadata map for "My Trees"
     cloud.setLibraryIndexEntry(uid,i,s)→ best-effort write/delete one metadata entry
     cloud.updateLibraryIndexEntries(..)→ best-effort merge multiple metadata entries
     cloud.getLibraryKeys(uid)          → shallow list of saved tree ids (no payloads)
     cloud.getLibraryEntryMeta(uid, id) → header metadata + shallow node count for one tree
     cloud.getLibraryEntry(uid, id)     → full payload for one saved tree (on-demand)
     cloud.patchLibraryEntryMeta(u,i,p) → patch lightweight fields (e.g. rename) in place
     cloud.setLibrary(uid, obj)         → overwrite it (legacy fallback)
     cloud.setLibraryEntry(uid, id, e)  → write one library entry
     cloud.removeLibraryEntry(uid, id)  → delete one library entry
     cloud.updateLibraryEntries(uid, p) → merge multiple library entries
     cloud.getProgress(uid)             → whole per-node progress blob (fallback)
     cloud.getProgressKeys(uid)         → shallow list of encoded tree keys with progress
     cloud.getProgressForTree(uid, s)   → read one tree's progress
     cloud.setProgress(uid, obj)        → overwrite it (reset-all)
     cloud.patchProgress(uid, patch)    → write single fields: {"tree/topic/field": value}
   and calls window.handleCloudAuthChange(user) — defined in
   account.js — on every auth-state change, including once right
   after load with whatever session Firebase already had
   persisted, so account.js never has to poll for it.

   USERNAME UNIQUENESS: real email/password auth (unlike the
   username-as-fake-email trick this was adapted from) doesn't
   give username uniqueness for free, so this reserves one
   explicitly at /usernames/{lowercased} via a transaction that
   only succeeds if that key doesn't already hold a uid — the
   Realtime Database equivalent of an atomic "insert if absent."
   /users/{uid}/username stores the *display* casing separately,
   since that's what's actually shown; the lowercase index exists
   purely to make collisions impossible regardless of casing.

   Loaded as a module (see index.html) so it can use Firebase's
   ES-module SDK straight from the CDN, same as the file these
   credentials were copied from. Module scripts always execute
   after every classic <script> on the page has already run,
   regardless of tag order — so it's safe for this file to assume
   account.js and library.js have already defined everything it
   calls into by the time this runs.

   The apiKey/appId/etc. in firebase-config.js are the client-side Firebase
   config for this project — these are not secrets (Firebase's own docs
   are explicit about this); access is actually controlled by the
   database's security rules, not by hiding this object.

   ⚠ This introduces a new top-level /usernames path alongside the
   existing /users path — your database rules need to allow an
   authenticated user to read any /usernames/{key} (to check
   availability) and write only a key that doesn't already exist,
   e.g.:
     "usernames": {
       "$key": {
         ".read": "auth != null",
         ".write": "auth != null && ((!data.exists() && newData.val() === auth.uid) || (data.val() === auth.uid && !newData.exists()))"
       }
     }

   ⚠ getProgress/setProgress read and write /users/{uid}/progress.
   progress.js is responsible for sanitizing the keys it puts in that
   object before ever calling setProgress (tree signatures and node
   labels are arbitrary text that can contain characters — '.', '#',
   '$', '[', ']', '/' — that Firebase RTDB keys reject outright); this
   file just stores whatever object it's handed under that path.
═══════════════════════════════════════════════════════════ */
import { initializeApp } from "https://www.gstatic.com/firebasejs/12.18.0/firebase-app.js";
import {
  getAuth,
  createUserWithEmailAndPassword,
  signInWithEmailAndPassword,
  signOut,
  deleteUser,
  onAuthStateChanged,
  GoogleAuthProvider,
  EmailAuthProvider,
  signInWithPopup,
  signInWithCredential,
  sendPasswordResetEmail,
  reauthenticateWithCredential,
  reauthenticateWithPopup,
} from "https://www.gstatic.com/firebasejs/12.18.0/firebase-auth.js";
import {
  getDatabase,
  ref,
  set,
  get,
  remove,
  update,
  runTransaction,
} from "https://www.gstatic.com/firebasejs/12.18.0/firebase-database.js";
import { firebaseConfig } from './firebase-config.js';
import { newAppKey, decryptFromBrowser } from './app-crypto.js';

const app  = initializeApp(firebaseConfig);
const auth = getAuth(app);
const db   = getDatabase(app);
const googleProvider = new GoogleAuthProvider();

/* Inside the Android app (window.AndroidApp) Google blocks its popup, so the app
   opens app-sign-in.html in the phone's browser and passes back what that page
   returns: Google's ID token, encrypted with a key made here for this one use.
   An empty answer means the person came back without signing in. */
const inAndroidApp = () => typeof window.AndroidApp?.googleSignIn === 'function';
async function googleCredentialFromApp() {
  const key = newAppKey();
  const sealed = await new Promise(resolve => {
    window.finishAppSignIn = resolve;
    window.AndroidApp.googleSignIn(key, document.documentElement.lang || 'en');
  });
  if (!sealed) throw Object.assign(new Error('Sign-in cancelled'), { code: 'auth/popup-closed-by-user' });
  return GoogleAuthProvider.credential(await decryptFromBrowser(key, sealed));
}

/* Google sign-in creates the Firebase account automatically on first use —
   there's no separate "sign up" step the way email/password has one. What
   it does NOT give us for free is a claimed username (see claimUsername
   above): a brand-new Google user has an auth record but no /users/{uid}/
   username yet. account.js checks for that after this resolves and, if
   missing, shows an inline "choose a username" step before treating the
   sign-in as fully complete — same uniqueness guarantee as the
   email/password path, just triggered from a different place. */
async function signInWithGoogle() {
  const result = inAndroidApp()
    ? await signInWithCredential(auth, await googleCredentialFromApp())
    : await signInWithPopup(auth, googleProvider);
  const u = result.user;
  return { uid: u.uid, email: u.email, displayName: u.displayName || '' };
}

async function claimUsername(uid, username) {
  const key = username.toLowerCase();
  const result = await runTransaction(ref(db, `usernames/${key}`), current => {
    if (current !== null) return; // already claimed — returning undefined aborts the transaction, no write happens
    return uid;
  });
  if (!result.committed) return false;
  await set(ref(db, `users/${uid}/username`), username); // display casing, separate from the lowercase uniqueness key above
  return true;
}

async function getShallowKeys(uid, subPath) {
  const user = auth.currentUser;
  if (!user || user.uid !== uid) return null;
  const token = await user.getIdToken();
  const base = firebaseConfig.databaseURL.replace(/\/+$/, '');
  const url = `${base}/users/${encodeURIComponent(uid)}/${subPath}.json?shallow=true&auth=${encodeURIComponent(token)}`;
  const res = await fetch(url);
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const data = await res.json();
  return data && typeof data === 'object' ? Object.keys(data) : [];
}

window.cloud = {
  signUp:      (email, password) => createUserWithEmailAndPassword(auth, email, password),
  signIn:      (email, password) => signInWithEmailAndPassword(auth, email, password),
  signOutUser: () => signOut(auth),
  deleteCurrentUser: () => (auth.currentUser ? deleteUser(auth.currentUser) : Promise.resolve()),
  signInWithGoogle,
  sendPasswordReset: email => sendPasswordResetEmail(auth, email),
  signsInWithPassword: () => !!auth.currentUser?.providerData.some(p => p.providerId === 'password'),
  async deleteAccount({ password = '', username = '' } = {}) {
    const user = auth.currentUser;
    if (!user) throw new Error('Not signed in');
    // Firebase only deletes an account right after its owner proves who they are.
    // Doing that first means nothing is erased when it fails.
    if (window.cloud.signsInWithPassword()) {
      await reauthenticateWithCredential(user, EmailAuthProvider.credential(user.email, password));
    } else if (inAndroidApp()) {
      await reauthenticateWithCredential(user, await googleCredentialFromApp());
    } else {
      await reauthenticateWithPopup(user, googleProvider);
    }
    if (username) await remove(ref(db, `usernames/${username.toLowerCase()}`)).catch(() => {});
    await remove(ref(db, `users/${user.uid}`));
    await deleteUser(user);
  },

  claimUsername,
  async getUsername(uid) {
    const snap = await get(ref(db, `users/${uid}/username`));
    return snap.exists() ? snap.val() : null;
  },

  /* Whole-library reads/writes — same {id: {name, savedAt, data}} shape as
     the localStorage 'tree-library' blob library.js already knows how to
     render (see LIBRARY_KEY there), just living under this user's own uid
     in the database instead of in this one browser. Prefer the lightweight
     index + per-entry methods below so listing "My Trees" never downloads
     every saved tree's full lesson payloads upfront. */
  async getLibrary(uid) {
    const snap = await get(ref(db, `users/${uid}/library`));
    return snap.exists() ? snap.val() : {};
  },
  async getLibraryIndex(uid) {
    const snap = await get(ref(db, `users/${uid}/libraryIndex`));
    return snap.exists() ? snap.val() : {};
  },
  async setLibraryIndexEntry(uid, id, summary) {
    try {
      const target = ref(db, `users/${uid}/libraryIndex/${id}`);
      if (summary === null) await remove(target);
      else await set(target, summary);
      return true;
    } catch {
      return false;
    }
  },
  async updateLibraryIndexEntries(uid, summaries) {
    try {
      await update(ref(db, `users/${uid}/libraryIndex`), summaries);
      return true;
    } catch {
      return false;
    }
  },
  async getLibraryKeys(uid) {
    return getShallowKeys(uid, 'library');
  },
  async getLibraryEntryMeta(uid, id) {
    const base = `users/${uid}/library/${id}`;
    const [nameSnap, customSnap, savedAtSnap, builtinSnap, topicSnap, langSnap, colSnap, treeIdSnap] = await Promise.all([
      get(ref(db, `${base}/name`)),
      get(ref(db, `${base}/customName`)),
      get(ref(db, `${base}/savedAt`)),
      get(ref(db, `${base}/builtinId`)),
      get(ref(db, `${base}/data/topic`)),
      get(ref(db, `${base}/data/language`)),
      get(ref(db, `${base}/data/collectionId`)),
      get(ref(db, `${base}/data/treeId`)),
    ]);
    if (!nameSnap.exists() && !savedAtSnap.exists() && !builtinSnap.exists()) return null;
    const summary = {
      name: nameSnap.exists() ? nameSnap.val() : '',
      savedAt: savedAtSnap.exists() ? savedAtSnap.val() : 0,
    };
    if (customSnap.exists() && customSnap.val()) summary.customName = true;
    if (builtinSnap.exists() && builtinSnap.val()) summary.builtinId = builtinSnap.val();
    if (topicSnap.exists() && topicSnap.val()) summary.topic = topicSnap.val();
    if (langSnap.exists() && langSnap.val()) summary.language = langSnap.val();
    if (colSnap.exists() && colSnap.val()) summary.collectionId = colSnap.val();
    if (treeIdSnap.exists() && treeIdSnap.val()) summary.treeId = treeIdSnap.val();
    if (!summary.builtinId) {
      try {
        const nodeKeys = await getShallowKeys(uid, `library/${encodeURIComponent(id)}/data/nodes`);
        if (Array.isArray(nodeKeys)) summary.nodeCount = nodeKeys.length;
      } catch {}
    }
    return summary;
  },
  async getLibraryEntry(uid, id) {
    const snap = await get(ref(db, `users/${uid}/library/${id}`));
    return snap.exists() ? snap.val() : null;
  },
  async patchLibraryEntryMeta(uid, id, patch) {
    const target = ref(db, `users/${uid}/library/${id}`);
    try {
      await update(target, patch);
    } catch (err) {
      // Older deployed database rules may not yet allow `customName` under library/$treeId.
      if (patch && Object.hasOwn(patch, 'customName')) {
        const fallback = { ...patch };
        delete fallback.customName;
        if (Object.keys(fallback).length) {
          await update(target, fallback);
          return;
        }
      }
      throw err;
    }
  },
  async setLibrary(uid, libraryObj) {
    await set(ref(db, `users/${uid}/library`), libraryObj);
  },

  async setLibraryEntry(uid, id, entry) {
    const target = ref(db, `users/${uid}/library/${id}`);
    try {
      await set(target, entry);
    } catch (err) {
      if (entry && Object.hasOwn(entry, 'customName')) {
        const fallback = { ...entry };
        delete fallback.customName;
        await set(target, fallback);
        return;
      }
      throw err;
    }
  },
  async removeLibraryEntry(uid, id) {
    await remove(ref(db, `users/${uid}/library/${id}`));
  },
  async updateLibraryEntries(uid, entries) {
    await update(ref(db, `users/${uid}/library`), entries);
  },

  /* Progress reads/writes — same {signature: {label: record}} shape
     as the localStorage 'tree-progress' blob (see PROGRESS_KEY in
     progress.js), just living under this user's own uid instead of in
     this one browser. Keys are pre-sanitized by progress.js before ever
     reaching here — see this file's header for why that has to happen
     on that side, not this one. */
  async getProgress(uid) {
    const snap = await get(ref(db, `users/${uid}/progress`));
    return snap.exists() ? snap.val() : {};
  },
  async getProgressKeys(uid) {
    return getShallowKeys(uid, 'progress');
  },
  async getProgressForTree(uid, encodedSig) {
    const snap = await get(ref(db, `users/${uid}/progress/${encodedSig}`));
    return snap.exists() ? snap.val() : null;
  },
  async setProgress(uid, progressObj) {
    await set(ref(db, `users/${uid}/progress`), progressObj);
  },
  async patchProgress(uid, patch) {
    await update(ref(db, `users/${uid}/progress`), patch);
  },

  /* Custom study tracks (hybrid catalog + custom multi-tree collections). */
  async getTracks(uid) {
    const snap = await get(ref(db, `users/${uid}/tracks`));
    return snap.exists() ? snap.val() : {};
  },
  async setTrack(uid, id, track) {
    await set(ref(db, `users/${uid}/tracks/${id}`), track);
  },
  async removeTrack(uid, id) {
    await remove(ref(db, `users/${uid}/tracks/${id}`));
  },
  async updateTracks(uid, patch) {
    await update(ref(db, `users/${uid}/tracks`), patch);
  },
};

onAuthStateChanged(auth, user => {
  if (typeof window.handleCloudAuthChange === 'function') window.handleCloudAuthChange(user);
});
