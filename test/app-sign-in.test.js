const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

test('the app sign-in token survives the round trip and only its own key opens it', async () => {
  const code = fs.readFileSync(path.join(__dirname, '../js/persistence/app-crypto.js'), 'utf8');
  const { newAppKey, encryptForApp, decryptFromBrowser } = await import('data:text/javascript,' + encodeURIComponent(code));
  const key = newAppKey();
  const token = 'header.' + 'x'.repeat(1500) + '.signature';
  const sealed = await encryptForApp(key, token);
  assert.match(sealed, /^[\w-]+\.[\w-]+$/); // safe inside a link
  assert.equal(await decryptFromBrowser(key, sealed), token);
  await assert.rejects(decryptFromBrowser(newAppKey(), sealed));
});
