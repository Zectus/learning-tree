/* One-time AES-GCM encryption between the Android app and app-sign-in.html, so
   the sign-in token is unreadable to anything else that might see the link. */
const toText = bytes => btoa(String.fromCharCode(...new Uint8Array(bytes))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const toBytes = text => Uint8Array.from(atob(text.replace(/-/g, '+').replace(/_/g, '/')), c => c.charCodeAt(0));
const importKey = (key, use) => crypto.subtle.importKey('raw', toBytes(key), 'AES-GCM', false, [use]);

export const newAppKey = () => toText(crypto.getRandomValues(new Uint8Array(32)));

export async function encryptForApp(key, text) {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const data = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, await importKey(key, 'encrypt'), new TextEncoder().encode(text));
  return `${toText(iv)}.${toText(data)}`;
}

export async function decryptFromBrowser(key, sealed) {
  const [iv, data] = sealed.split('.');
  return new TextDecoder().decode(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: toBytes(iv) }, await importKey(key, 'decrypt'), toBytes(data)));
}
