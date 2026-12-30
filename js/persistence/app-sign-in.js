/* ═══════════════════════════════════════════════════════════
   app-sign-in.js — Google sign-in for the Android app.
   Google refuses to sign people in inside an app's web view, so the app opens
   this page in the phone's browser instead. It signs in here, encrypts Google's
   ID token with the one-time key the app put in the address (#key=…), and
   hands it back through an intent only the app's package can receive.
   cloud.js (googleCredentialFromApp) made the key and does the decrypting.
   Nothing is kept: this browser is not left signed in to Learning Tree.
═══════════════════════════════════════════════════════════ */
import { initializeApp } from 'https://www.gstatic.com/firebasejs/12.18.0/firebase-app.js';
import {
  initializeAuth, inMemoryPersistence, browserPopupRedirectResolver, GoogleAuthProvider, signInWithPopup,
} from 'https://www.gstatic.com/firebasejs/12.18.0/firebase-auth.js';
import { firebaseConfig } from './firebase-config.js';
import { encryptForApp } from './app-crypto.js';

const params = new URLSearchParams(location.hash.slice(1));
history.replaceState(null, '', location.pathname); // keep the key out of the address bar
const spanish = (params.get('lang') || navigator.language).startsWith('es');
document.documentElement.lang = spanish ? 'es' : 'en';
const say = (en, es) => (spanish ? es : en);

const message = document.getElementById('message');
const button = document.getElementById('continue');
const back = document.getElementById('return');
button.textContent = say('Continue with Google', 'Continuar con Google');
back.textContent = say('Return to the app', 'Volver a la app');

const key = params.get('key');
if (!key) {
  message.textContent = say('Start from the Learning Tree app: Account → Continue with Google.', 'Empieza desde la app Learning Tree: Cuenta → Continuar con Google.');
} else {
  message.textContent = say('Sign in here, then you go back to the app.', 'Inicia sesión aquí y luego vuelves a la app.');
  const auth = initializeAuth(initializeApp(firebaseConfig), {
    persistence: inMemoryPersistence, popupRedirectResolver: browserPopupRedirectResolver,
  });
  const provider = new GoogleAuthProvider();
  provider.setCustomParameters({ prompt: 'select_account' });
  button.hidden = false;
  button.addEventListener('click', async () => {
    button.disabled = true;
    try {
      const result = await signInWithPopup(auth, provider);
      const { idToken } = GoogleAuthProvider.credentialFromResult(result);
      const sealed = await encryptForApp(key, idToken);
      back.href = `intent://signed-in?d=${sealed}#Intent;scheme=learningtree;package=io.github.zectus.learningtree;end`;
      button.hidden = true;
      back.hidden = false;
      message.textContent = say('You are signed in.', 'Has iniciado sesión.');
      location.href = back.href; // some browsers want a tap for this, hence the link
    } catch (err) {
      console.error(err);
      button.disabled = false;
      message.textContent = say("That didn't work. Try again.", 'No funcionó. Inténtalo de nuevo.');
    }
  });
}
