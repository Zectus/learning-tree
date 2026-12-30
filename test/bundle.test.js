const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const vm = require('node:vm');
const { pathToFileURL } = require('node:url');
const { JSDOM } = require('jsdom');
const { ROOT } = require('./harness');

async function loadBuildBundle() {
  const mod = await import(pathToFileURL(path.join(ROOT, 'scripts', 'build-bundle.mjs')).href);
  return mod.buildBundle;
}

test('buildBundle collapses ~47 local CSS/JS assets into 2 hashed bundles and boots cleanly in jsdom', async () => {
  const buildBundle = await loadBuildBundle();
  const result = buildBundle();

  assert.ok(result.sourceAssetCount >= 40, `expected >=40 local assets, got ${result.sourceAssetCount}`);
  assert.equal(result.bundleAssetCount, 2, 'expected local CSS + JS to collapse into exactly 2 bundle files');
  assert.match(result.cssFile, /^app\.[0-9a-f]{8}\.css$/);
  assert.match(result.jsFile, /^app\.[0-9a-f]{8}\.js$/);
  assert.ok(fs.existsSync(result.cssPath));
  assert.ok(fs.existsSync(result.jsPath));
  assert.ok(fs.existsSync(result.htmlPath));

  // Verify copied static assets and lazy Firebase module exist in dist/.
  assert.ok(fs.existsSync(path.join(result.outDir, 'assets', 'tree-icon.svg')));
  assert.ok(fs.existsSync(path.join(result.outDir, 'catalog', 'index.json')));
  assert.ok(fs.existsSync(path.join(result.outDir, 'js', 'persistence', 'cloud.js')));
  // Files loaded outside index.html must reach dist/ along with everything they import.
  for (const page of ['js/persistence/cloud.js', 'js/persistence/app-sign-in.js']) {
    const code = fs.readFileSync(path.join(result.outDir, page), 'utf8');
    for (const [, spec] of code.matchAll(/from '(\.\/[^']+)'/g)) {
      assert.ok(fs.existsSync(path.join(result.outDir, path.dirname(page), spec)), `${page} imports ${spec}`);
    }
  }
  const signInPage = fs.readFileSync(path.join(result.outDir, 'app-sign-in.html'), 'utf8');
  for (const [, ref] of signInPage.matchAll(/(?:href|src)="([^"]+)"/g)) {
    assert.ok(fs.existsSync(path.join(result.outDir, ref)), `app-sign-in.html uses ${ref}`);
  }
  assert.ok(fs.existsSync(path.join(result.outDir, '.nojekyll')));

  const srcHtml = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
  const distHtml = fs.readFileSync(result.htmlPath, 'utf8');
  const distCss = fs.readFileSync(result.cssPath, 'utf8');
  const distJs = fs.readFileSync(result.jsPath, 'utf8');

  // Verify dist/index.html references only the single CSS bundle and single JS bundle.
  const localStyles = [...distHtml.matchAll(/<link\b[^>]*rel="stylesheet"[^>]*href="([^"]+)"[^>]*>/gi)]
    .map(m => m[1])
    .filter(h => !/^https?:/.test(h));
  const localScripts = [...distHtml.matchAll(/<script\b[^>]*src="([^"]+)"[^>]*>\s*<\/script>/gi)]
    .map(m => m[1])
    .filter(s => !/^https?:/.test(s));
  assert.deepEqual(localStyles, [result.cssFile]);
  assert.deepEqual(localScripts, [result.jsFile]);

  // Verify strict CSP meta tag is preserved verbatim and no inline <script> blocks exist.
  const srcCsp = srcHtml.match(/<meta\s+http-equiv="Content-Security-Policy"\s+content="([^"]+)"/i)?.[1];
  const distCsp = distHtml.match(/<meta\s+http-equiv="Content-Security-Policy"\s+content="([^"]+)"/i)?.[1];
  assert.ok(srcCsp && distCsp, 'CSP meta tag must exist in both source and dist HTML');
  assert.equal(distCsp, srcCsp, 'strict CSP policy must be preserved verbatim');
  assert.match(distCsp, /script-src\s+'self'/);
  assert.doesNotMatch(distCsp, /script-src[^;]*'unsafe-inline'/);
  const inlineScripts = [...distHtml.matchAll(/<script(?![^>]*\bsrc=)[^>]*>[\s\S]*?<\/script>/gi)];
  assert.equal(inlineScripts.length, 0, 'dist/index.html must contain zero inline scripts under strict CSP');

  // Verify mobile.css media query wrapper is preserved in the single CSS bundle.
  assert.match(distCss, /@media\s+\(max-width:\s*700px\),\s*\(pointer:\s*coarse\)/);

  // Verify cloud-boot dynamic import path was rewritten for dist/.
  assert.match(distJs, /import\(['"]\.\/js\/persistence\/cloud\.js['"]\)/);

  // Boot dist/index.html + dist/app.<hash>.js in jsdom (matching test/harness.js) with zero uncaught errors.
  const dom = new JSDOM(distHtml, { runScripts: 'outside-only', pretendToBeVisual: true, url: 'http://localhost/' });
  const { window } = dom;
  const uncaught = [];
  window.addEventListener('error', e => uncaught.push(e.error || e.message));
  window.localStorage.setItem('tree-ui-language', 'en');
  window.localStorage.setItem('tree-cloud-session', '0');
  window.innerWidth = 1280;
  window.renderMathInElement = undefined;
  window.document.execCommand = () => false;

  const style = window.document.createElement('style');
  style.textContent = distCss;
  window.document.head.appendChild(style);

  try {
    const ctx = dom.getInternalVMContext();
    new vm.Script(fs.readFileSync(path.join(ROOT, 'node_modules/mathjs/lib/browser/math.js'), 'utf8'), { filename: 'mathjs' }).runInContext(ctx);
    new vm.Script(distJs, { filename: result.jsFile }).runInContext(ctx);

    assert.deepEqual(uncaught, [], `expected zero uncaught errors, got: ${uncaught.join('; ')}`);

    // Verify key globals exist in the single bundled realm.
    assert.equal(vm.runInContext('typeof UI_ES', ctx), 'object');
    assert.equal(vm.runInContext('Array.isArray(BLOCK_TOOLS)', ctx), true);
    assert.equal(vm.runInContext('typeof svEsc', ctx), 'function');
    assert.equal(vm.runInContext('typeof renderEdges', ctx), 'function');
    assert.equal(vm.runInContext('typeof renderSession', ctx), 'function');
    assert.equal(vm.runInContext('typeof layout', ctx), 'function');
    assert.equal(vm.runInContext('typeof window.ensureCloudLoaded', ctx), 'function');

    // Smoke-test loading a tree, switching language, and opening the Topic Inspector from the bundle.
    const miniTree = fs.readFileSync(path.join(__dirname, 'fixtures', 'mini-tree.json'), 'utf8');
    window.__tree = miniTree;
    vm.runInContext('loadFromJSON(JSON.parse(__tree))', ctx);
    assert.equal(vm.runInContext('state.nodes.size', ctx), JSON.parse(miniTree).nodes.length);

    vm.runInContext("setMode('edit')", ctx);
    vm.runInContext('state.nodes.get(2).el.click()', ctx);
    assert.equal(window.document.getElementById('node-editor-backdrop').classList.contains('open'), true);
    assert.equal(window.document.getElementById('node-editor-name').value, 'Beta');

    vm.runInContext("setUILanguage('es')", ctx);
    assert.equal(window.document.getElementById('node-editor-title').textContent, 'Editar tema');
    assert.deepEqual(uncaught, []);
  } finally {
    window.close();
  }
});

test('buildBundle rewrites relative CSS url(...) paths so assets resolve from dist/', async () => {
  const buildBundle = await loadBuildBundle();
  const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'lt-bundle-test-'));
  try {
    fs.mkdirSync(path.join(tmpRoot, 'css', 'nested'), { recursive: true });
    fs.mkdirSync(path.join(tmpRoot, 'assets'), { recursive: true });
    fs.mkdirSync(path.join(tmpRoot, 'js'), { recursive: true });
    fs.writeFileSync(path.join(tmpRoot, 'assets', 'bg.svg'), '<svg/>', 'utf8');
    fs.writeFileSync(
      path.join(tmpRoot, 'css', 'nested', 'theme.css'),
      '.hero { background: url("../../assets/bg.svg#icon"); mask: url("data:image/svg+xml,<svg/>"); }\n',
      'utf8'
    );
    fs.writeFileSync(path.join(tmpRoot, 'js', 'app.js'), 'window.__ok = true;\n', 'utf8');
    fs.writeFileSync(
      path.join(tmpRoot, 'index.html'),
      '<!DOCTYPE html><html><head><link rel="stylesheet" href="css/nested/theme.css"></head><body><script defer src="js/app.js"></script></body></html>',
      'utf8'
    );

    const res = buildBundle({ rootDir: tmpRoot, outDir: path.join(tmpRoot, 'dist') });
    const css = fs.readFileSync(res.cssPath, 'utf8');
    assert.match(css, /url\("assets\/bg\.svg#icon"\)/);
    assert.match(css, /url\("data:image\/svg\+xml,<svg\/>"\)/);
    assert.ok(fs.existsSync(path.join(res.outDir, 'assets', 'bg.svg')));
  } finally {
    fs.rmSync(tmpRoot, { recursive: true, force: true });
  }
});
