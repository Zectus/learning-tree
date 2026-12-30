import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const DEFAULT_ROOT = path.resolve(__dirname, '..');

function normalizeNewlines(text) {
  return text.replace(/\r\n?/g, '\n');
}

function sha256Short(text, len = 8) {
  return crypto.createHash('sha256').update(text, 'utf8').digest('hex').slice(0, len);
}

function isLocalRef(ref) {
  if (!ref) return false;
  const trimmed = ref.trim();
  if (!trimmed) return false;
  return !/^(?:https?:|\/\/|data:|blob:|mailto:|javascript:|#)/i.test(trimmed);
}

function stripQueryHash(ref) {
  const idx = ref.search(/[?#]/);
  return idx === -1 ? { clean: ref, suffix: '' } : { clean: ref.slice(0, idx), suffix: ref.slice(idx) };
}

function rewriteCssUrls(css, cssRelPath, discoveredAssets) {
  const cssDir = path.posix.dirname(cssRelPath.replace(/\\/g, '/'));
  return css.replace(/url\(\s*(['"]?)([^'")]+)\1\s*\)/g, (full, quote, rawUrl) => {
    const trimmed = rawUrl.trim();
    if (!isLocalRef(trimmed) || trimmed.startsWith('/')) return full;
    const { clean, suffix } = stripQueryHash(trimmed);
    const resolved = path.posix.normalize(path.posix.join(cssDir, clean));
    if (!resolved.startsWith('..')) {
      discoveredAssets.add(resolved);
    }
    const q = quote || '';
    return `url(${q}${resolved}${suffix}${q})`;
  });
}

function parseAttributes(tag) {
  const attrs = {};
  const attrRe = /([a-zA-Z0-9_:-]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+)))?/g;
  // Skip tag name
  const body = tag.replace(/^<[a-zA-Z0-9_:-]+\s*/, '').replace(/\/?>$/, '');
  for (const m of body.matchAll(attrRe)) {
    const name = m[1].toLowerCase();
    const val = m[2] ?? m[3] ?? m[4] ?? '';
    attrs[name] = val;
  }
  return attrs;
}

function hasStaticModuleSyntax(code) {
  // Strip block and line comments before checking for top-level static import/export.
  const stripped = code
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/(^|[^:])\/\/.*$/gm, '$1');
  return /(?:^|[;\n])\s*(?:import\s+(?:[\w*{'"`])|export\s+(?:default|const|let|var|function|class|\*|\{))/m.test(stripped);
}

function rewriteDynamicImports(code, scriptRelPath, discoveredAssets) {
  const scriptDir = path.posix.dirname(scriptRelPath.replace(/\\/g, '/'));
  return code.replace(/\bimport\(\s*(['"])([^'"]+)\1\s*\)/g, (full, quote, spec) => {
    if (!spec.startsWith('./') && !spec.startsWith('../')) return full;
    const { clean, suffix } = stripQueryHash(spec);
    const resolved = path.posix.normalize(path.posix.join(scriptDir, clean));
    if (!resolved.startsWith('..')) {
      discoveredAssets.add(resolved);
    }
    return `import(${quote}./${resolved}${suffix}${quote})`;
  });
}

function copyFileEnsured(srcPath, destPath) {
  fs.mkdirSync(path.dirname(destPath), { recursive: true });
  fs.copyFileSync(srcPath, destPath);
}

export function buildBundle({ rootDir = DEFAULT_ROOT, outDir = path.join(rootDir, 'dist') } = {}) {
  const indexPath = path.join(rootDir, 'index.html');
  const rawHtml = fs.readFileSync(indexPath, 'utf8');
  const html = normalizeNewlines(rawHtml);

  // Locate <noscript> blocks that only duplicate deferred <link rel="stylesheet"> tags.
  const noscriptCssBlocks = [];
  const htmlWithoutNoscriptCss = html.replace(/<noscript>[\s\S]*?<\/noscript>/gi, block => {
    const inner = block.replace(/^<noscript>|<\/noscript>$/gi, '').trim();
    const withoutLinks = inner.replace(/<link\b[^>]*rel=["']stylesheet["'][^>]*>/gi, '').trim();
    if (!withoutLinks) {
      noscriptCssBlocks.push(block);
      return '';
    }
    return block;
  });

  // Extract local <link rel="stylesheet"> tags in exact load order.
  const cssEntries = [];
  const seenCss = new Set();
  const linkRe = /<link\b[^>]*>/gi;
  for (const m of htmlWithoutNoscriptCss.matchAll(linkRe)) {
    const tag = m[0];
    const attrs = parseAttributes(tag);
    if ((attrs.rel || '').toLowerCase() !== 'stylesheet') continue;
    const href = attrs.href;
    if (!isLocalRef(href)) continue;
    const normHref = href.replace(/\\/g, '/');
    if (seenCss.has(normHref)) continue;
    seenCss.add(normHref);
    cssEntries.push({
      tag,
      href: normHref,
      media: attrs.media || '',
      deferred: Object.hasOwn(attrs, 'data-defer-css'),
    });
  }

  // Extract local <script ... src="..."></script> tags in exact load order.
  const classicScripts = [];
  const moduleScripts = [];
  const scriptRe = /<script\b[^>]*>\s*<\/script>/gi;
  for (const m of htmlWithoutNoscriptCss.matchAll(scriptRe)) {
    const tag = m[0];
    const attrs = parseAttributes(tag);
    const src = attrs.src;
    if (!isLocalRef(src)) continue;
    const normSrc = src.replace(/\\/g, '/');
    const isModule = (attrs.type || '').toLowerCase() === 'module';
    const entry = { tag, src: normSrc, isModule };
    if (isModule) moduleScripts.push(entry);
    else classicScripts.push(entry);
  }

  const discoveredAssets = new Set();

  // Discover any other local icon/preload assets in index.html.
  for (const m of htmlWithoutNoscriptCss.matchAll(linkRe)) {
    const attrs = parseAttributes(m[0]);
    if ((attrs.rel || '').toLowerCase() === 'stylesheet') continue;
    if (isLocalRef(attrs.href)) {
      const { clean } = stripQueryHash(attrs.href.replace(/\\/g, '/'));
      discoveredAssets.add(clean);
    }
  }

  // Build single CSS bundle.
  const cssParts = [];
  for (const entry of cssEntries) {
    const fullPath = path.join(rootDir, entry.href);
    const raw = normalizeNewlines(fs.readFileSync(fullPath, 'utf8')).trimEnd();
    let content = rewriteCssUrls(raw, entry.href, discoveredAssets);
    const media = entry.media.trim();
    if (!entry.deferred && media && !/^(all|screen)$/i.test(media)) {
      content = `@media ${media} {\n${content}\n}`;
    }
    cssParts.push(`/* ── ${entry.href} ── */\n${content}`);
  }
  const cssBundle = cssParts.join('\n\n') + '\n';
  const cssHash = sha256Short(cssBundle);
  const cssFile = `app.${cssHash}.css`;

  // Build single JS bundle (classic scripts in document order, then compatible module boot scripts).
  const jsParts = [];
  const bundledJsEntries = [];
  const keptModuleEntries = [];

  for (const entry of classicScripts) {
    const fullPath = path.join(rootDir, entry.src);
    const content = normalizeNewlines(fs.readFileSync(fullPath, 'utf8')).trimEnd();
    jsParts.push(`/* ── ${entry.src} ── */\n${content}`);
    bundledJsEntries.push(entry);
  }

  for (const entry of moduleScripts) {
    const fullPath = path.join(rootDir, entry.src);
    const raw = normalizeNewlines(fs.readFileSync(fullPath, 'utf8')).trimEnd();
    if (hasStaticModuleSyntax(raw)) {
      keptModuleEntries.push(entry);
      discoveredAssets.add(entry.src);
      continue;
    }
    const rewritten = rewriteDynamicImports(raw, entry.src, discoveredAssets);
    jsParts.push(`/* ── ${entry.src} ── */\n(function () {\n${rewritten}\n})();`);
    bundledJsEntries.push(entry);
  }

  const jsBundle = jsParts.join('\n;\n') + '\n';
  const jsHash = sha256Short(jsBundle);
  const jsFile = `app.${jsHash}.js`;

  // Rewrite dist/index.html: replace local stylesheets & bundled scripts with the 2 single bundles.
  let outHtml = htmlWithoutNoscriptCss;
  let injectedBundleTags = false;
  const bundleTags = `<link rel="stylesheet" href="${cssFile}">\n<script defer src="${jsFile}"></script>`;

  for (const entry of cssEntries) {
    if (!injectedBundleTags) {
      outHtml = outHtml.replace(entry.tag, bundleTags);
      injectedBundleTags = true;
    } else {
      outHtml = outHtml.replace(entry.tag, '');
    }
  }
  if (!injectedBundleTags) {
    outHtml = outHtml.replace(/<\/head>/i, `${bundleTags}\n</head>`);
  }

  for (const entry of bundledJsEntries) {
    outHtml = outHtml.replace(entry.tag, '');
  }

  // Collapse runs of blank lines created where removed tags used to sit.
  outHtml = outHtml.replace(/\n{3,}/g, '\n\n');

  // Clean and populate outDir.
  fs.rmSync(outDir, { recursive: true, force: true });
  fs.mkdirSync(outDir, { recursive: true });

  const cssPath = path.join(outDir, cssFile);
  const jsPath = path.join(outDir, jsFile);
  const htmlPath = path.join(outDir, 'index.html');

  fs.writeFileSync(cssPath, cssBundle, 'utf8');
  fs.writeFileSync(jsPath, jsBundle, 'utf8');
  fs.writeFileSync(htmlPath, outHtml, 'utf8');

  // Copy static directories & files.
  const copiedAssets = [];
  for (const dirName of ['assets', 'catalog']) {
    const srcDir = path.join(rootDir, dirName);
    if (fs.existsSync(srcDir)) {
      fs.cpSync(srcDir, path.join(outDir, dirName), { recursive: true });
      copiedAssets.push(`${dirName}/`);
    }
  }

  const nojekyll = path.join(rootDir, '.nojekyll');
  if (fs.existsSync(nojekyll)) {
    copyFileEnsured(nojekyll, path.join(outDir, '.nojekyll'));
    copiedAssets.push('.nojekyll');
  }

  // Copy any root favicon* files if present.
  for (const entry of fs.readdirSync(rootDir, { withFileTypes: true })) {
    if (entry.isFile() && /^favicon/i.test(entry.name)) {
      copyFileEnsured(path.join(rootDir, entry.name), path.join(outDir, entry.name));
      copiedAssets.push(entry.name);
    }
  }

  // The Android app's sign-in page stands alone; two of its modules also serve cloud.js.
  for (const rel of ['app-sign-in.html', 'css/app-sign-in.css', 'js/persistence/app-sign-in.js',
    'js/persistence/firebase-config.js', 'js/persistence/app-crypto.js']) discoveredAssets.add(rel);

  // Copy any other discovered local assets (e.g. lazy dynamic import js/persistence/cloud.js).
  for (const rel of discoveredAssets) {
    const src = path.join(rootDir, rel);
    const dest = path.join(outDir, rel);
    if (fs.existsSync(src) && !fs.existsSync(dest)) {
      copyFileEnsured(src, dest);
      copiedAssets.push(rel);
    }
  }

  return {
    outDir,
    cssFile,
    jsFile,
    cssPath,
    jsPath,
    htmlPath,
    sourceCssFiles: cssEntries.map(e => e.href),
    sourceJsFiles: bundledJsEntries.map(e => e.src),
    keptModuleFiles: keptModuleEntries.map(e => e.src),
    sourceAssetCount: cssEntries.length + bundledJsEntries.length + keptModuleEntries.length,
    bundleAssetCount: 2 + keptModuleEntries.length,
    cssBytes: Buffer.byteLength(cssBundle, 'utf8'),
    jsBytes: Buffer.byteLength(jsBundle, 'utf8'),
    htmlBytes: Buffer.byteLength(outHtml, 'utf8'),
    copiedAssets,
  };
}

export default buildBundle;

if (process.argv[1] && path.resolve(process.argv[1]) === __filename) {
  const result = buildBundle();
  const kb = n => `${(n / 1024).toFixed(1)} KB`;
  console.log(
    `Built dist/: ${result.sourceAssetCount} local assets (${result.sourceCssFiles.length} CSS + ${result.sourceJsFiles.length} JS) -> ${result.bundleAssetCount} bundles\n` +
    `  ${result.cssFile}: ${kb(result.cssBytes)}\n` +
    `  ${result.jsFile}: ${kb(result.jsBytes)}\n` +
    `  index.html: ${kb(result.htmlBytes)}\n` +
    `  copied: ${result.copiedAssets.join(', ')}`
  );
}
