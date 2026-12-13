/* Subject discovery: branch prerequisite sub-trees + local neighborhood graph
   (with dashed cross-branch prerequisites and unlocks) + full prerequisite path.
   A collection leaf is a scope. Adding it saves a draft in the existing library;
   the existing AI tree designer supplies its eventual learning-node structure. */
const mathItems = new Map();
const MATH_STAGES = { elementary:'Elementary', secondary:'Secondary', university:'University', advanced:'Upper undergraduate', graduate:'Graduate' };
const MATH_BANDS = { elementary:'Foundations', secondary:'Intermediate', university:'Core', advanced:'Advanced', graduate:'Research' };
const MATH_STAGE_BASE = { elementary:1, secondary:3, university:5, advanced:7, graduate:9 };
const MATH_BAR_HEIGHTS = [0.22, 0.28, 0.34, 0.4, 0.47, 0.54, 0.62, 0.71, 0.8, 0.9];
const MATH_COLORS = ['#73aa91','#c09bcb','#d2ad78','#83a8d0','#b6ae72','#bc9687','#83b7bb','#c894a2','#9b9bce','#a0b48b'];

function indexMathCollection(node, parent = null, family = 0, branch = null) {
  node.parent = parent;
  node.family = family;
  node.branch = parent ? (branch || node) : null;
  node.ancestors = parent ? [...parent.ancestors, node] : [node];
  node.path = parent ? [...parent.path, node.name] : [node.name];
  node.depth = parent ? parent.depth + 1 : 0;
  node.count = 0;
  node.leaves = [];
  node.leadsInto = [];
  mathItems.set(node.id, node);
  if (node.children) {
    node.children.forEach((child, i) => {
      const nextFamily = parent ? family : i;
      const nextBranch = parent ? (branch || node) : child;
      indexMathCollection(child, node, nextFamily, nextBranch);
      node.count += child.count;
      node.leaves.push(...child.leaves);
    });
  } else {
    node.count = 1;
    node.leaves.push(node);
  }
}
indexMathCollection(MATH_COLLECTION);

function mathName(node, lang = typeof uiLanguage === 'string' ? uiLanguage : 'en') {
  if (!node) return '';
  if (lang === 'es' && typeof MATH_COLLECTION_ES !== 'undefined' && MATH_COLLECTION_ES[node.id]?.name) {
    return MATH_COLLECTION_ES[node.id].name;
  }
  return node.name;
}
function mathScope(node, lang = typeof uiLanguage === 'string' ? uiLanguage : 'en') {
  if (!node) return '';
  if (lang === 'es' && typeof MATH_COLLECTION_ES !== 'undefined' && MATH_COLLECTION_ES[node.id]?.scope) {
    return MATH_COLLECTION_ES[node.id].scope;
  }
  return node.scope || '';
}
function mathPath(node, lang = typeof uiLanguage === 'string' ? uiLanguage : 'en') {
  if (!node) return [];
  return (node.ancestors || [node]).map(item => mathName(item, lang));
}
function mathAllNames(node) {
  if (!node) return [];
  const names = [node.name];
  const esName = typeof MATH_COLLECTION_ES !== 'undefined' ? MATH_COLLECTION_ES[node.id]?.name : null;
  if (esName && !names.includes(esName)) names.push(esName);
  return names;
}
function mathMatchesName(node, value) {
  const target = String(value || '').trim().toLowerCase();
  if (!node || !target) return false;
  return mathAllNames(node).some(name => name.trim().toLowerCase() === target);
}

// Build reverse prerequisite links (leadsInto) and 1-10 difficulty ratings across the collection.
for (const leaf of MATH_COLLECTION.leaves) {
  for (const prepId of (leaf.recommendedPreparation || [])) {
    const prep = mathItems.get(prepId);
    if (prep && !prep.children) prep.leadsInto.push(leaf.id);
  }
}
(() => {
  const prepDepth = new Map();
  function getDepth(id) {
    if (prepDepth.has(id)) return prepDepth.get(id);
    const ps = mathItems.get(id)?.recommendedPreparation || [];
    const d = ps.length ? 1 + Math.max(...ps.map(getDepth)) : 0;
    prepDepth.set(id, d);
    return d;
  }
  MATH_COLLECTION.leaves.forEach(l => getDepth(l.id));
  const stageSplit = {};
  for (const st of Object.keys(MATH_STAGE_BASE)) {
    const ds = MATH_COLLECTION.leaves.filter(l => l.stage === st).map(l => prepDepth.get(l.id)).sort((a, b) => a - b);
    stageSplit[st] = ds[Math.floor(ds.length * 0.52)] ?? 0;
  }
  for (const leaf of MATH_COLLECTION.leaves) {
    const base = MATH_STAGE_BASE[leaf.stage] || 1;
    leaf.difficulty = prepDepth.get(leaf.id) >= stageSplit[leaf.stage] ? base + 1 : base;
  }
})();

const mathMiniCollections = new Map();
if (typeof MATH_MINI_COLLECTIONS !== 'undefined' && Array.isArray(MATH_MINI_COLLECTIONS)) {
  for (const def of MATH_MINI_COLLECTIONS) {
    const leaves = (def.treeIds || []).map(id => mathItems.get(id)).filter(n => n && !n.children);
    mathMiniCollections.set(def.id, {
      ...def,
      leaves,
      leafSet: new Set(leaves.map(l => l.id)),
      count: leaves.length
    });
  }
}

function renderDifficultyBars(level, { compact = false } = {}) {
  const scale = compact ? 0.86 : 1;
  const bars = MATH_BAR_HEIGHTS.map((h, i) => {
    const on = i < level;
    const alpha = (0.54 + (i / 9) * 0.42).toFixed(2);
    const rem = +(h * scale).toFixed(3);
    return `<i${on ? ` class="on" style="height:${rem}rem;--bar-a:${alpha}"` : ` style="height:${rem}rem"`}></i>`;
  }).join('');
  return `<span class="explorer-bars${compact ? ' explorer-bars-sm' : ''}" aria-hidden="true">${bars}</span>`;
}

function difficultyLabel(leaf) {
  return t('Level {n}/10 · {band}', { n: leaf.difficulty, band: t(MATH_BANDS[leaf.stage]) });
}

function builtinLessonCountFor(id) {
  const meta = typeof getCatalogEntry === 'function' ? getCatalogEntry(id) : null;
  if (!meta) return null;
  const loc = typeof catalogLocaleFor === 'function' ? catalogLocaleFor(meta) : 'en';
  const raw = loc !== 'en' ? meta.locales?.[loc]?.lessons : meta.lessons;
  return Array.isArray(raw) ? raw.length : 0;
}

const mathAtlas = {
  branchId: MATH_COLLECTION.children[0].id,
  miniId: null,
  selectedId: null,
  subFocusId: null,
  mode: 'branch', // 'branch' | 'mini' | 'neighbors' | 'path'
  stage: '',
  returnTo: null,
  returnHash: '',
  busy: false
};
let mathBuilderSelection = null;

const mathEl = id => document.getElementById(id);
const mathOwner = () => state.accountUser ? 'cloud:' + state.accountUser.uid : 'local';
const mathNormalize = value => String(value).normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
const mathIsOpen = () => mathEl('explorer-backdrop').classList.contains('open');
const mathEntry = id => Object.entries(libraryCache).find(([, entry]) => entry.data?.collectionId === id);
function mathMatchesStage(node) {
  return !mathAtlas.stage || (node.children ? node.children.some(mathMatchesStage) : node.stage === mathAtlas.stage);
}
function mathCurrentBranch() {
  const b = mathItems.get(mathAtlas.branchId);
  return (b && b.depth === 1) ? b : MATH_COLLECTION.children[0];
}
function getCustomTracksList() {
  return typeof getCustomTrackMinis === 'function' ? getCustomTrackMinis() : [];
}
function getMiniCollection(id) {
  if (!id) return null;
  return mathMiniCollections.get(id) || (typeof getCustomTrackMini === 'function' ? getCustomTrackMini(id) : null);
}
function mathCurrentMini() {
  return mathAtlas.miniId ? getMiniCollection(mathAtlas.miniId) : null;
}
function resolveExplorerNode(id, mini = mathCurrentMini()) {
  if (!id) return null;
  if (mini?.leafMap?.has(id)) return mini.leafMap.get(id);
  if (mathItems.has(id)) return mathItems.get(id);
  for (const track of getCustomTracksList()) {
    if (track.leafMap?.has(id)) return track.leafMap.get(id);
  }
  return null;
}

// ── DAG helpers ──────────────────────────────────────────────
function transitiveReduce(ids, parentsOf) {
  const idSet = new Set(ids);
  const ancCache = new Map();
  function ancestors(id) {
    if (ancCache.has(id)) return ancCache.get(id);
    const set = new Set();
    for (const p of parentsOf(id)) {
      if (!idSet.has(p)) continue;
      set.add(p);
      for (const a of ancestors(p)) set.add(a);
    }
    ancCache.set(id, set);
    return set;
  }
  const edges = [];
  for (const id of ids) {
    const direct = parentsOf(id).filter(p => idSet.has(p));
    for (const p of direct) {
      const redundant = direct.some(other => other !== p && ancestors(other).has(p));
      if (!redundant) edges.push([p, id]);
    }
  }
  return edges;
}

function layoutDagColumns(nodes, parentsOf) {
  const ids = nodes.map(n => n.id);
  const idSet = new Set(ids);
  const nodeMap = new Map(nodes.map(n => [n.id, n]));
  const orderIndex = new Map(ids.map((id, i) => [id, i]));
  const edges = transitiveReduce(ids, parentsOf);

  // Longest-path column assignment
  const colOf = new Map();
  function getCol(id) {
    if (colOf.has(id)) return colOf.get(id);
    const ps = parentsOf(id).filter(p => idSet.has(p));
    const c = ps.length ? 1 + Math.max(...ps.map(getCol)) : 0;
    colOf.set(id, c);
    return c;
  }
  ids.forEach(getCol);

  const numCols = Math.max(1, ...ids.map(id => colOf.get(id) + 1));
  const cols = Array.from({ length: numCols }, () => []);
  ids.forEach(id => cols[colOf.get(id)].push(id));

  // Build reduced adjacency & weakly-connected components so unrelated sub-branches never interleave
  const inAdj = new Map(ids.map(id => [id, []]));
  const outAdj = new Map(ids.map(id => [id, []]));
  const undir = new Map(ids.map(id => [id, []]));
  for (const [u, v] of edges) {
    outAdj.get(u).push(v);
    inAdj.get(v).push(u);
    undir.get(u).push(v);
    undir.get(v).push(u);
  }

  const compOf = new Map();
  const comps = [];
  for (const id of ids) {
    if (compOf.has(id)) continue;
    const group = [];
    const q = [id];
    compOf.set(id, comps.length);
    while (q.length) {
      const cur = q.pop();
      group.push(cur);
      for (const nb of undir.get(cur)) {
        if (!compOf.has(nb)) { compOf.set(nb, comps.length); q.push(nb); }
      }
    }
    const minDiff = Math.min(...group.map(x => nodeMap.get(x)?.difficulty || mathItems.get(x)?.difficulty || 1));
    const minOrder = Math.min(...group.map(x => orderIndex.get(x)));
    comps.push({ group, minDiff, minOrder });
  }
  comps.sort((a, b) => a.minDiff - b.minDiff || a.minOrder - b.minOrder);
  const compRank = new Map();
  comps.forEach((comp, idx) => comp.group.forEach(id => compRank.set(id, idx)));

  // Forward + backward barycenter sweeps within each component band
  const rowIndex = new Map();
  const refreshRows = () => cols.forEach(col => col.forEach((id, r) => rowIndex.set(id, r)));
  cols.forEach(col => col.sort((a, b) => compRank.get(a) - compRank.get(b) || orderIndex.get(a) - orderIndex.get(b)));
  refreshRows();

  const sortByNeighbors = (col, adjMap) => {
    col.sort((a, b) => {
      const ca = compRank.get(a), cb = compRank.get(b);
      if (ca !== cb) return ca - cb;
      const na = adjMap.get(a), nb = adjMap.get(b);
      const ba = na.length ? na.reduce((s, p) => s + rowIndex.get(p), 0) / na.length : Infinity;
      const bb = nb.length ? nb.reduce((s, p) => s + rowIndex.get(p), 0) / nb.length : Infinity;
      if (ba !== bb) return ba - bb;
      return orderIndex.get(a) - orderIndex.get(b);
    });
  };
  for (let pass = 0; pass < 2; pass++) {
    for (let c = 1; c < numCols; c++) { sortByNeighbors(cols[c], inAdj); refreshRows(); }
    for (let c = numCols - 2; c >= 0; c--) { sortByNeighbors(cols[c], outAdj); refreshRows(); }
  }

  return { cols, edges, colOf };
}

const mathScale = () => (typeof UI_SCALE === 'number' && UI_SCALE > 0 ? UI_SCALE : 1);

function edgeDefsMarkup() {
  return `<defs>
    <marker id="explorer-arrow-solid" markerWidth="7" markerHeight="7" refX="6" refY="3.5" orient="auto">
      <path d="M0,1 L6.5,3.5 L0,6 z" fill="var(--line-h)"/>
    </marker>
    <marker id="explorer-arrow-ext" markerWidth="7" markerHeight="7" refX="6" refY="3.5" orient="auto">
      <path d="M0,1 L6.5,3.5 L0,6 z" fill="var(--text-m)"/>
    </marker>
    <marker id="explorer-arrow-active" markerWidth="7" markerHeight="7" refX="6" refY="3.5" orient="auto">
      <path d="M0,1 L6.5,3.5 L0,6 z" fill="var(--text)"/>
    </marker>
  </defs>`;
}

function bezierPath(x1, y1, x2, y2, skipCols = 1) {
  const s = mathScale();
  const dx = Math.max(36 * s, (x2 - x1) * 0.44);
  if (skipCols > 1 && Math.abs(y1 - y2) < 16 * s) {
    const lift = 36 * s;
    return `M${x1},${y1} C${x1 + dx},${y1 - lift} ${x2 - dx},${y2 - lift} ${x2},${y2}`;
  }
  return `M${x1},${y1} C${x1 + dx},${y1} ${x2 - dx},${y2} ${x2},${y2}`;
}

/* ── Explorer Canvas Viewport (mirrors viewport.js controls) ── */
const explorerViewport = { x: 0, y: 0, scale: 1 };
let explorerBounds = { width: 0, height: 0 };
let explorerPositions = new Map();
let explorerCurrentTransform = '', explorerTransformTimer = null, explorerWillChangeTimer = null, explorerPanRafId = 0;
let explorerDrag = null, explorerTouchState = null, explorerSuppressTouchClickUntil = 0;

function clearExplorerWillChangeIfIdle() {
  const graph = mathEl('explorer-graph');
  if (!graph) return;
  if (!explorerDrag && !explorerTouchState?.moved && !explorerTransformTimer && !explorerWillChangeTimer) {
    graph.style.willChange = '';
  }
}

function scheduleExplorerWillChangeClear(delay = 120) {
  clearTimeout(explorerWillChangeTimer);
  explorerWillChangeTimer = setTimeout(() => {
    explorerWillChangeTimer = null;
    clearExplorerWillChangeIfIdle();
  }, delay);
}

function applyExplorerTransform(animated) {
  const graph = mathEl('explorer-graph');
  if (!graph) return;
  if (explorerPanRafId) { cancelAnimationFrame(explorerPanRafId); explorerPanRafId = 0; }
  const { x, y, scale } = explorerViewport;
  explorerCurrentTransform = `translate(${x}px,${y}px) scale(${scale})`;
  clearTimeout(explorerTransformTimer);
  explorerTransformTimer = null;
  if (animated) {
    graph.style.willChange = 'transform';
    graph.style.transition = 'transform .32s cubic-bezier(.4,0,.2,1)';
    requestAnimationFrame(() => { graph.style.transform = explorerCurrentTransform; });
    explorerTransformTimer = setTimeout(() => {
      explorerTransformTimer = null;
      graph.style.transition = '';
      clearExplorerWillChangeIfIdle();
    }, 360);
  } else {
    graph.style.transition = '';
    graph.style.transform = explorerCurrentTransform;
    clearExplorerWillChangeIfIdle();
  }
}

function scheduleExplorerPanTransform() {
  if (explorerPanRafId) return;
  explorerPanRafId = requestAnimationFrame(() => {
    explorerPanRafId = 0;
    applyExplorerTransform(false);
  });
}

function zoomExplorerAbout(mx, my, base, newScale, deferFrame = false) {
  const ns = Math.min(10, Math.max(0.01, newScale));
  explorerViewport.x = mx - (mx - base.x) * (ns / base.scale);
  explorerViewport.y = my - (my - base.y) * (ns / base.scale);
  explorerViewport.scale = ns;
  if (deferFrame) scheduleExplorerPanTransform();
  else applyExplorerTransform(false);
}

function fitExplorerView(animated = false) {
  const canvas = mathEl('explorer-canvas');
  if (!canvas || !explorerBounds.width || !explorerBounds.height) return;
  const rect = canvas.getBoundingClientRect();
  const vw = rect.width || window.innerWidth;
  const vh = rect.height || window.innerHeight;
  const s = mathScale();
  const mobile = typeof isMobileViewport === 'function' ? isMobileViewport() : vw <= 700;
  const margin = mobile ? 20 : Math.round(36 * s);

  let minX = 0, minY = 0, maxX = explorerBounds.width, maxY = explorerBounds.height;

  if (mathAtlas.subFocusId) {
    const subLeaves = mathItems.get(mathAtlas.subFocusId)?.leaves || [];
    const boxes = subLeaves.map(l => explorerPositions.get(l.id)).filter(Boolean);
    if (boxes.length) {
      minX = Math.min(...boxes.map(b => b.x)) - Math.round(28 * s);
      minY = Math.min(...boxes.map(b => b.y)) - Math.round(28 * s);
      maxX = Math.max(...boxes.map(b => b.x + b.w)) + Math.round(28 * s);
      maxY = Math.max(...boxes.map(b => b.y + b.h)) + Math.round(28 * s);
    }
  }

  const boxW = Math.max(1, maxX - minX);
  const boxH = Math.max(1, maxY - minY);

  const selectedBox = mathAtlas.selectedId ? explorerPositions.get(mathAtlas.selectedId) : null;

  if (mobile) {
    if (selectedBox) {
      const maxCardFit = (vw - margin * 2) / selectedBox.w;
      const scale = Math.min(1.0, maxCardFit, Math.max(0.72, Math.min(maxCardFit, (vh - margin * 2) / boxH)));
      explorerViewport.scale = scale;
      explorerViewport.x = vw / 2 - (selectedBox.x + selectedBox.w / 2) * scale;
      explorerViewport.y = vh / 2 - (selectedBox.y + selectedBox.h / 2) * scale;
      applyExplorerTransform(animated);
      return;
    }
    const allBoxes = [...explorerPositions.values()];
    if (allBoxes.length) {
      const leftX = Math.min(...allBoxes.map(b => b.x));
      const leftCol = allBoxes.filter(b => b.x === leftX);
      const colW = leftCol[0].w;
      const leftMinY = Math.min(...leftCol.map(b => b.y));
      const leftMaxY = Math.max(...leftCol.map(b => b.y + b.h));
      const maxCardFit = (vw - margin * 2) / colW;
      const scale = Math.min(1.0, maxCardFit, Math.max(0.72, Math.min(maxCardFit, (vh - margin * 2) / boxH)));
      explorerViewport.scale = scale;
      explorerViewport.x = vw / 2 - (leftX + colW / 2) * scale;
      explorerViewport.y = (vh - (leftMaxY - leftMinY) * scale) / 2 - leftMinY * scale;
      applyExplorerTransform(animated);
      return;
    }
  }

  // Keep cards comfortably readable by default instead of shrinking wide branches
  // or tracks down to tiny unreadable tiles; users can pan or zoom out freely.
  const MIN_DESKTOP_SCALE = 0.85;
  const fitScale = Math.min((vw - margin * 2) / boxW, (vh - margin * 2) / boxH, 1.0);
  const scale = Math.min(1.0, Math.max(fitScale, MIN_DESKTOP_SCALE));
  explorerViewport.scale = scale;

  const scaledW = boxW * scale;
  const scaledH = boxH * scale;
  if (scaledW <= vw - margin * 2) {
    explorerViewport.x = (vw - scaledW) / 2 - minX * scale;
  } else if (selectedBox) {
    const rawX = mathAtlas.mode === 'path'
      ? vw - margin - (selectedBox.x + selectedBox.w) * scale
      : vw / 2 - (selectedBox.x + selectedBox.w / 2) * scale;
    const minAllowedX = vw - margin - maxX * scale;
    const maxAllowedX = margin - minX * scale;
    explorerViewport.x = Math.max(minAllowedX, Math.min(maxAllowedX, rawX));
  } else {
    explorerViewport.x = margin - minX * scale;
  }

  if (scaledH <= vh - margin * 2) {
    explorerViewport.y = (vh - scaledH) / 2 - minY * scale;
  } else {
    let focusCy = minY + boxH / 2;
    if (selectedBox) {
      focusCy = selectedBox.y + selectedBox.h / 2;
    } else {
      const allBoxes = [...explorerPositions.values()];
      if (allBoxes.length) {
        const leftX = Math.min(...allBoxes.map(b => b.x));
        const leftCol = allBoxes.filter(b => b.x === leftX);
        const leftMinY = Math.min(...leftCol.map(b => b.y));
        const leftMaxY = Math.max(...leftCol.map(b => b.y + b.h));
        focusCy = (leftMinY + leftMaxY) / 2;
      }
    }
    const rawY = vh / 2 - focusCy * scale;
    const minAllowedY = vh - margin - maxY * scale;
    const maxAllowedY = margin - minY * scale;
    explorerViewport.y = Math.max(minAllowedY, Math.min(maxAllowedY, rawY));
  }
  applyExplorerTransform(animated);
}

function externalLinkCount(leaf) {
  if (!leaf || leaf._isCustomTree) return 0;
  const branchId = leaf.branch?.id;
  let count = 0;
  for (const p of leaf.recommendedPreparation) if (mathItems.get(p)?.branch?.id !== branchId) count++;
  for (const u of leaf.leadsInto) if (mathItems.get(u)?.branch?.id !== branchId) count++;
  return count;
}

function inducedParentsOf(subsetIds) {
  const idSet = new Set(subsetIds);
  const ancCache = new Map();
  function subsetAncestors(id) {
    if (ancCache.has(id)) return ancCache.get(id);
    const result = new Set();
    ancCache.set(id, result);
    for (const p of (mathItems.get(id)?.recommendedPreparation || [])) {
      if (idSet.has(p)) result.add(p);
      else for (const a of subsetAncestors(p)) result.add(a);
    }
    return result;
  }
  return id => [...subsetAncestors(id)];
}

function mathLeafProgress(leaf) {
  if (!leaf) return { saved: false, built: false, done: 0, total: 0, completed: false, started: false };
  const entryPair = mathEntry(leaf.id);
  const entry = entryPair?.[1] || null;
  const builtinMeta = !leaf._isCustomTree && typeof getCatalogEntry === 'function' ? getCatalogEntry(leaf.id) : null;

  let done = 0;
  let total = 0;
  let built = false;

  if (entry) {
    if (entry.builtinId && builtinMeta) {
      total = builtinMeta.nodeCount || 0;
      built = total > 0;
    } else if (Array.isArray(entry.data?.nodes) && entry.data.nodes.length > 0) {
      total = entry.data.nodes.length;
      built = true;
    } else if (entry._summaryOnly && typeof entry._meta?.nodeCount === 'number' && entry._meta.nodeCount > 0) {
      total = entry._meta.nodeCount;
      built = true;
    }
    if (built && typeof libraryProgressFor === 'function') {
      const activeTreeId = entryPair[0] === state.libraryId && state.treeId ? state.treeId : null;
      done = libraryProgressFor(entry, activeTreeId).done || 0;
    }
  }

  if (builtinMeta && typeof progressCache !== 'undefined') {
    const btTotal = builtinMeta.nodeCount || 0;
    let btDone = 0;
    const canonicalKey = typeof getCatalogTreeId === 'function' ? getCatalogTreeId(leaf.id, builtinMeta) : `builtin:${leaf.id}`;
    const canonical = progressCache[canonicalKey];
    if (canonical) {
      btDone = Object.values(canonical).filter(r => r?.done).length;
    } else {
      const sigs = [];
      if (typeof getCatalogSignature === 'function') {
        const curSig = getCatalogSignature(builtinMeta);
        if (curSig) sigs.push(curSig);
      }
      if (builtinMeta.signature && !sigs.includes(builtinMeta.signature)) sigs.push(builtinMeta.signature);
      for (const loc of Object.values(builtinMeta.locales || {})) {
        if (loc?.signature && !sigs.includes(loc.signature)) sigs.push(loc.signature);
      }
      for (const sig of sigs) {
        const rec = progressCache[sig];
        if (rec) { btDone = Object.values(rec).filter(r => r?.done).length; break; }
      }
    }
    if (btDone > done || (!total && btTotal > 0)) {
      done = Math.max(done, btDone);
      if (!total) total = btTotal;
    }
  }

  const completed = total > 0 && done >= total;
  const started = !!(entry || done > 0);
  return { saved: !!entry, built: built || !!builtinMeta, done, total, completed, started };
}

function mathMiniProgress(mini) {
  let completed = 0;
  let started = 0;
  for (const leaf of (mini?.leaves || [])) {
    const p = mathLeafProgress(leaf);
    if (p.completed) completed++;
    if (p.started) started++;
  }
  return { completed, started, total: mini?.count || 0 };
}

function renderNodeCard(leaf, { x, y, w, h, selected = false, external = false, showBranchTag = false, dim = false, subFocus = false, showExtBadge = false }) {
  const prog = mathLeafProgress(leaf);
  const saved = prog.saved;
  const hasBuiltin = !leaf._isCustomTree && typeof getCatalogEntry === 'function' && !!getCatalogEntry(leaf.id);
  const extCount = showExtBadge ? externalLinkCount(leaf) : 0;
  const color = leaf._isCustomTree ? 'var(--text-m)' : MATH_COLORS[leaf.family];
  const classes = ['explorer-node'];
  if (selected) classes.push('explorer-node-selected');
  if (external) classes.push('explorer-node-external');
  if (dim) classes.push('explorer-dim');
  if (subFocus) classes.push('explorer-subfocus');
  if (leaf._trackOptional) classes.push('explorer-node-optional-card');

  const diffTitle = difficultyLabel(leaf);
  const leafName = leaf._isCustomTree ? leaf.name : mathName(leaf);
  const branchName = leaf._isCustomTree ? t('Custom tree') : mathName(leaf.branch);
  const branchTag = external || showBranchTag;
  const metaLeft = branchTag
    ? `<span class="explorer-node-branch-tag"><span class="explorer-branch-dot" style="background:${color}"></span>${svEsc(branchName)}</span>`
    : `<span class="explorer-diff" title="${svEsc(diffTitle)}">${renderDifficultyBars(leaf.difficulty)}<span class="explorer-diff-num">${leaf.difficulty}</span></span>`;

  const badges = [];
  if (leaf._trackOptional) badges.push(`<span class="explorer-node-optional" title="${svEsc(t('Optional in this track'))}">${uiHTML('Optional')}</span>`);
  if (branchTag) badges.push(`<span class="explorer-diff" title="${svEsc(diffTitle)}">${renderDifficultyBars(leaf.difficulty, { compact: true })}</span>`);
  if (prog.completed) {
    badges.push(`<span class="explorer-node-completed" title="${svEsc(t('{done}/{total} lessons completed', { done: prog.done, total: prog.total }))}">✓</span>`);
  } else if (prog.done > 0 && prog.total > 0) {
    badges.push(`<span class="explorer-node-prog" title="${svEsc(t('{done}/{total} lessons completed', { done: prog.done, total: prog.total }))}">${prog.done}/${prog.total}</span>`);
  } else if (saved) {
    badges.push(`<span class="explorer-node-saved" title="${svEsc(t('✓ In My Trees'))}">✓</span>`);
  } else if (hasBuiltin) {
    badges.push(`<span class="explorer-node-ready" title="${svEsc(t('Built-in tree ready to open'))}"></span>`);
  }
  if (extCount > 0) badges.push(`<span class="explorer-node-ext-badge" title="${svEsc(t('{n} cross-branch links', { n: extCount }))}">+${extCount}</span>`);

  const ariaLabel = branchTag
    ? `${leafName}, ${branchName}, ${diffTitle}`
    : `${leafName}, ${diffTitle}`;

  return `<button class="${classes.join(' ')}" data-math-id="${leaf.id}" style="left:${x}px;top:${y}px;width:${w}px;height:${h}px" aria-label="${svEsc(ariaLabel)}"${selected ? ' aria-current="true"' : ''}>
    <span class="explorer-node-top">
      <span class="explorer-node-dot" style="background:${color}" aria-hidden="true"></span>
      <span class="explorer-node-title">${svEsc(leafName)}</span>
    </span>
    <span class="explorer-node-meta">
      ${metaLeft}
      ${badges.length ? `<span class="explorer-node-badges">${badges.join('')}</span>` : ''}
    </span>
  </button>`;
}

// ── Renderers ────────────────────────────────────────────────
function renderCollectionPicker() {
  const mathCountEl = mathEl('explorer-math-card-count');
  if (mathCountEl) uiText(mathCountEl, `${MATH_COLLECTION.count} learning trees`);

  const tracksGrid = mathEl('explorer-user-tracks-grid');
  if (tracksGrid) {
    const tracks = getCustomTracksList();
    if (!tracks.length) {
      tracksGrid.innerHTML = `<p class="collection-picker-empty">${uiHTML('No study tracks yet. Design a personalized multi-tree roadmap from a goal or syllabus.')}</p>`;
    } else {
      tracksGrid.innerHTML = tracks.map(track => {
        const readyCount = typeof getCatalogEntry === 'function'
          ? track.leaves.filter(l => !l._isCustomTree && !!getCatalogEntry(l.id)).length
          : 0;
        const art = (track.art || ['◈', '✦', '→', '◎']).map(sym => `<span>${svEsc(sym)}</span>`).join('');
        return `<button class="collection-picker-card" data-mini-id="${track.id}">
          <span class="collection-card-art collection-card-art-mini" aria-hidden="true">${art}</span>
          <span class="collection-card-body">
            <strong>${svEsc(track.name)}</strong>
            <span>${svEsc(track.tagline)}</span>
            <span class="collection-card-footer">
              <span class="collection-card-meta">
                <span>${uiHTML('{n} learning trees', { n: track.count })}</span>
                ${track.customCount > 0 ? `<span>· ${uiHTML('{n} custom', { n: track.customCount })}</span>` : ''}
                ${readyCount > 0 ? `<span class="collection-card-ready">· ${uiHTML('{n} ready to open', { n: readyCount })}</span>` : ''}
              </span>
              <span aria-hidden="true">↗</span>
            </span>
          </span>
        </button>`;
      }).join('');
    }
  }

  const section = mathEl('explorer-mini-picker-section');
  const grid = mathEl('explorer-mini-picker-grid');
  if (!section || !grid) return;
  const minis = [...mathMiniCollections.values()];
  section.hidden = minis.length === 0;
  grid.innerHTML = minis.map(mini => {
    const readyCount = typeof getCatalogEntry === 'function'
      ? mini.leaves.filter(l => !!getCatalogEntry(l.id)).length
      : 0;
    const art = (mini.art || ['◈', '∑', '∠', 'ℝ']).map(sym => `<span>${svEsc(sym)}</span>`).join('');
    return `<button class="collection-picker-card" data-mini-id="${mini.id}">
      <span class="collection-card-art collection-card-art-mini" aria-hidden="true">${art}</span>
      <span class="collection-card-body">
        <strong>${uiHTML(mini.name)}</strong>
        <span>${uiHTML(mini.tagline)}</span>
        <span class="collection-card-footer">
          <span class="collection-card-meta">
            <span>${uiHTML('{n} learning trees', { n: mini.count })}</span>
            ${readyCount > 0 ? `<span class="collection-card-ready">· ${uiHTML('{n} ready to open', { n: readyCount })}</span>` : ''}
          </span>
          <span aria-hidden="true">↗</span>
        </span>
      </span>
    </button>`;
  }).join('');
}

function renderBranchRail() {
  const activeMini = mathCurrentMini();
  const activeBranchId = activeMini ? null : mathCurrentBranch().id;
  const parts = [];
  const tracks = getCustomTracksList();
  parts.push(`<div class="explorer-rail-heading">${uiHTML('My study tracks')}</div>`);
  parts.push(`<button id="explorer-rail-new-track" class="explorer-rail-action" type="button">
    <span class="explorer-mini-icon" aria-hidden="true">＋</span>
    <span class="explorer-branch-name">${uiHTML('New study track')}</span>
  </button>`);
  for (const track of tracks) {
    const matching = track.leaves.filter(mathMatchesStage).length;
    const active = activeMini?.id === track.id;
    const dim = mathAtlas.stage && matching === 0;
    parts.push(`<button class="explorer-mini-btn${dim ? ' explorer-dim' : ''}" data-mini-id="${track.id}" aria-current="${active ? 'true' : 'false'}">
      <span class="explorer-mini-icon explorer-track-icon" aria-hidden="true">✦</span>
      <span class="explorer-branch-name">${svEsc(track.name)}</span>
      <span class="explorer-branch-count">${mathAtlas.stage ? matching : track.count}</span>
    </button>`);
  }
  parts.push('<div class="explorer-rail-divider" role="separator"></div>');

  const minis = [...mathMiniCollections.values()];
  if (minis.length) {
    parts.push(`<div class="explorer-rail-heading">${uiHTML('Selected collections')}</div>`);
    for (const mini of minis) {
      const matching = mini.leaves.filter(mathMatchesStage).length;
      const active = activeMini?.id === mini.id;
      const dim = mathAtlas.stage && matching === 0;
      parts.push(`<button class="explorer-mini-btn${dim ? ' explorer-dim' : ''}" data-mini-id="${mini.id}" aria-current="${active ? 'true' : 'false'}">
        <span class="explorer-mini-icon" aria-hidden="true">◈</span>
        <span class="explorer-branch-name">${uiHTML(mini.name)}</span>
        <span class="explorer-branch-count">${mathAtlas.stage ? matching : mini.count}</span>
      </button>`);
    }
    parts.push('<div class="explorer-rail-divider" role="separator"></div>');
    parts.push(`<div class="explorer-rail-heading">${uiHTML('Branches')}</div>`);
  }
  for (const branch of MATH_COLLECTION.children) {
    const matching = branch.leaves.filter(mathMatchesStage).length;
    const active = branch.id === activeBranchId;
    const dim = mathAtlas.stage && matching === 0;
    const color = MATH_COLORS[branch.family];
    parts.push(`<button class="explorer-branch-btn${dim ? ' explorer-dim' : ''}" data-math-id="${branch.id}" aria-current="${active ? 'true' : 'false'}">
      <span class="explorer-branch-dot" style="background:${color}" aria-hidden="true"></span>
      <span class="explorer-branch-name">${svEsc(mathName(branch))}</span>
      <span class="explorer-branch-count">${mathAtlas.stage ? matching : branch.count}</span>
    </button>`);
  }
  mathEl('explorer-rail').innerHTML = parts.join('');
}

function renderGraphBar() {
  const bar = mathEl('explorer-graph-bar');
  const mini = mathCurrentMini();
  const branch = mathCurrentBranch();
  if (!mathAtlas.selectedId) {
    if (mini) {
      const matching = mini.leaves.filter(mathMatchesStage).length;
      const prog = mathMiniProgress(mini);
      const readyCount = typeof getCatalogEntry === 'function'
        ? mini.leaves.filter(l => !l._isCustomTree && !!getCatalogEntry(l.id)).length
        : 0;
      const pills = [];
      if (readyCount > 0) pills.push(`<span class="explorer-bar-pill explorer-bar-pill-ready">${uiHTML('{n} ready to open', { n: readyCount })}</span>`);
      if (prog.completed > 0) pills.push(`<span class="explorer-bar-pill explorer-bar-pill-ready">${uiHTML('{done}/{total} completed', { done: prog.completed, total: prog.total })}</span>`);
      else if (prog.started > 0) pills.push(`<span class="explorer-bar-pill">${uiHTML('{started}/{total} started', { started: prog.started, total: prog.total })}</span>`);
      const icon = mini.isCustom ? '✦' : '◈';
      const iconCls = mini.isCustom ? 'explorer-mini-icon explorer-track-icon' : 'explorer-mini-icon';
      const titleHtml = mini.isCustom ? svEsc(mini.name) : uiHTML(mini.name);
      bar.innerHTML = `<div class="explorer-bar-left">
        <span class="${iconCls}" aria-hidden="true">${icon}</span>
        <span class="explorer-bar-title">${titleHtml}</span>
        <span class="explorer-bar-hint">${uiHTML('{n} learning trees', { n: mathAtlas.stage ? matching : mini.count })} · ${uiHTML('Click any tree to see its prerequisites and what it unlocks')}</span>
      </div>${pills.length ? `<div class="explorer-bar-right">${pills.join('')}</div>` : ''}`;
      return;
    }
    const matching = branch.leaves.filter(mathMatchesStage).length;
    bar.innerHTML = `<div class="explorer-bar-left">
      <span class="explorer-branch-dot" style="background:${MATH_COLORS[branch.family]}" aria-hidden="true"></span>
      <span class="explorer-bar-title">${svEsc(mathName(branch))}</span>
      <span class="explorer-bar-hint">${uiHTML('{n} learning trees', { n: mathAtlas.stage ? matching : branch.count })} · ${uiHTML('Click any tree to see its prerequisites and what it unlocks')}</span>
    </div>`;
    return;
  }

  const node = resolveExplorerNode(mathAtlas.selectedId, mini);
  if (!node) return;
  const home = (!node._isCustomTree && node.branch) ? node.branch : branch;
  const isNeighbors = mathAtlas.mode !== 'path';
  const backBtn = mini && mini.leafSet.has(node.id)
    ? `<button id="explorer-back-branch" class="btn explorer-back-btn" data-mini-id="${mini.id}">← ${mini.isCustom ? svEsc(mini.name) : uiHTML(mini.name)}</button>`
    : `<button id="explorer-back-branch" class="btn explorer-back-btn" data-math-id="${home.id}">← ${svEsc(mathName(home))}</button>`;
  bar.innerHTML = `<div class="explorer-bar-left">
      ${backBtn}
    </div>
    <div class="explorer-bar-right">
      <span class="explorer-legend" aria-hidden="true">
        <span class="explorer-legend-item"><span class="explorer-legend-swatch"></span>${uiHTML('Same branch')}</span>
        <span class="explorer-legend-item"><span class="explorer-legend-swatch dashed"></span>${uiHTML('Other branch')}</span>
      </span>
      <div class="explorer-mode-switch" role="group" aria-label="${svEsc(t('Graph view'))}">
        <button id="explorer-mode-neighbors" class="btn" aria-pressed="${isNeighbors}">${uiHTML('Neighbors')}</button>
        <button id="explorer-mode-path" class="btn" aria-pressed="${!isNeighbors}">${uiHTML('Full path')}</button>
      </div>
    </div>`;

  mathEl('explorer-mode-neighbors').addEventListener('click', () => {
    if (mathAtlas.mode === 'neighbors') return;
    mathAtlas.mode = 'neighbors';
    renderMathExplorer();
    fitExplorerView(false);
  });
  mathEl('explorer-mode-path').addEventListener('click', () => {
    if (mathAtlas.mode === 'path') return;
    mathAtlas.mode = 'path';
    renderMathExplorer();
    fitExplorerView(false);
  });
}

function renderMiniCollectionTree(mini) {
  const leaves = mini.leaves;
  const parentsOf = mini.prereqMap
    ? (id => mini.prereqMap.get(id) || [])
    : inducedParentsOf(leaves.map(l => l.id));
  const { cols, edges, colOf } = layoutDagColumns(leaves, parentsOf);

  const s = mathScale();
  const CARD_W = Math.round(244 * s), CARD_H = Math.round(96 * s);
  const COL_GAP = Math.round(96 * s), ROW_GAP = Math.round(32 * s);
  const PAD_X = Math.round(48 * s), PAD_Y = Math.round(44 * s);
  const maxRows = Math.max(1, ...cols.map(c => c.length));
  const contentH = maxRows * CARD_H + (maxRows - 1) * ROW_GAP;
  const totalW = PAD_X * 2 + cols.length * CARD_W + Math.max(0, cols.length - 1) * COL_GAP;
  const totalH = PAD_Y * 2 + contentH;

  const pos = new Map();
  cols.forEach((col, c) => {
    const colH = col.length * CARD_H + Math.max(0, col.length - 1) * ROW_GAP;
    const startY = PAD_Y + Math.round((contentH - colH) / 2);
    const x = PAD_X + c * (CARD_W + COL_GAP);
    col.forEach((id, r) => pos.set(id, { x, y: startY + r * (CARD_H + ROW_GAP), w: CARD_W, h: CARD_H }));
  });

  explorerBounds = { width: totalW, height: totalH };
  explorerPositions = pos;

  const graph = mathEl('explorer-graph');
  graph.style.width = totalW + 'px';
  graph.style.height = totalH + 'px';

  const svg = mathEl('explorer-edges');
  svg.setAttribute('viewBox', `0 0 ${totalW} ${totalH}`);
  svg.innerHTML = edgeDefsMarkup() + edges.map(([u, v]) => {
    const a = pos.get(u), b = pos.get(v);
    const d = bezierPath(a.x + a.w, a.y + a.h / 2, b.x - 2, b.y + b.h / 2, colOf.get(v) - colOf.get(u));
    return `<path class="explorer-edge" data-from="${u}" data-to="${v}" d="${d}" marker-end="url(#explorer-arrow-solid)"/>`;
  }).join('');

  mathEl('explorer-nodes').innerHTML = leaves.map(leaf => {
    const p = pos.get(leaf.id);
    return renderNodeCard(leaf, {
      ...p,
      dim: !mathMatchesStage(leaf),
      showBranchTag: true,
      showExtBadge: true
    });
  }).join('');
}

function renderBranchTree(branch) {
  const leaves = branch.leaves;
  const { cols, edges, colOf } = layoutDagColumns(leaves, id => mathItems.get(id).recommendedPreparation);

  const s = mathScale();
  const CARD_W = Math.round(232 * s), CARD_H = Math.round(94 * s);
  const COL_GAP = Math.round(92 * s), ROW_GAP = Math.round(32 * s);
  const PAD_X = Math.round(48 * s), PAD_Y = Math.round(44 * s);
  const maxRows = Math.max(1, ...cols.map(c => c.length));
  const contentH = maxRows * CARD_H + (maxRows - 1) * ROW_GAP;
  const totalW = PAD_X * 2 + cols.length * CARD_W + Math.max(0, cols.length - 1) * COL_GAP;
  const totalH = PAD_Y * 2 + contentH;

  const pos = new Map();
  const subFocusSet = mathAtlas.subFocusId ? new Set(mathItems.get(mathAtlas.subFocusId)?.leaves.map(l => l.id) || []) : null;

  cols.forEach((col, c) => {
    const colH = col.length * CARD_H + Math.max(0, col.length - 1) * ROW_GAP;
    const startY = PAD_Y + Math.round((contentH - colH) / 2);
    const x = PAD_X + c * (CARD_W + COL_GAP);
    col.forEach((id, r) => pos.set(id, { x, y: startY + r * (CARD_H + ROW_GAP), w: CARD_W, h: CARD_H }));
  });

  explorerBounds = { width: totalW, height: totalH };
  explorerPositions = pos;

  const graph = mathEl('explorer-graph');
  graph.style.width = totalW + 'px';
  graph.style.height = totalH + 'px';

  const svg = mathEl('explorer-edges');
  svg.setAttribute('viewBox', `0 0 ${totalW} ${totalH}`);
  svg.innerHTML = edgeDefsMarkup() + edges.map(([u, v]) => {
    const a = pos.get(u), b = pos.get(v);
    const d = bezierPath(a.x + a.w, a.y + a.h / 2, b.x - 2, b.y + b.h / 2, colOf.get(v) - colOf.get(u));
    return `<path class="explorer-edge" data-from="${u}" data-to="${v}" d="${d}" marker-end="url(#explorer-arrow-solid)"/>`;
  }).join('');

  mathEl('explorer-nodes').innerHTML = leaves.map(leaf => {
    const p = pos.get(leaf.id);
    return renderNodeCard(leaf, {
      ...p,
      dim: !mathMatchesStage(leaf),
      subFocus: !!subFocusSet?.has(leaf.id),
      showExtBadge: true
    });
  }).join('');
}

function renderNeighborhood(node) {
  const mini = mathCurrentMini() || (node._trackId ? getMiniCollection(node._trackId) : null);
  const prepIds = node._isCustomTree
    ? (mini?.prereqMap?.get(node.id) || node.recommendedPreparation || [])
    : (node.recommendedPreparation || []);
  const preps = prepIds.map(id => resolveExplorerNode(id, mini)).filter(Boolean);

  const unlockIds = [...(node.leadsInto || [])];
  if (mini?.isCustom && !node._isCustomTree) {
    for (const leaf of mini.leaves) {
      if (leaf._isCustomTree && (mini.prereqMap?.get(leaf.id) || []).includes(node.id) && !unlockIds.includes(leaf.id)) {
        unlockIds.push(leaf.id);
      }
    }
  }
  const unlocks = unlockIds
    .map(id => resolveExplorerNode(id, mini))
    .filter(Boolean)
    .sort((a, b) => {
      const aSame = a.branch?.id === node.branch?.id ? 0 : 1;
      const bSame = b.branch?.id === node.branch?.id ? 0 : 1;
      return aSame - bSame || (a.family || 0) - (b.family || 0);
    });

  const s = mathScale();
  const COL_W = Math.round(260 * s), CENTER_W = Math.round(280 * s), CARD_H = Math.round(98 * s);
  const COL_GAP = Math.round(108 * s), ROW_GAP = Math.round(28 * s);
  const PAD_X = Math.round(48 * s), PAD_Y = Math.round(36 * s), HEADER_H = Math.round(42 * s);
  const leftCount = Math.max(1, preps.length);
  const rightCount = Math.max(1, unlocks.length);
  const maxRows = Math.max(1, leftCount, rightCount);
  const contentH = maxRows * CARD_H + (maxRows - 1) * ROW_GAP;
  const totalW = PAD_X * 2 + COL_W + COL_GAP + CENTER_W + COL_GAP + COL_W;
  const totalH = PAD_Y * 2 + HEADER_H + contentH;

  const leftX = PAD_X;
  const centerX = PAD_X + COL_W + COL_GAP;
  const rightX = centerX + CENTER_W + COL_GAP;
  const bodyTop = PAD_Y + HEADER_H;

  const centerY = bodyTop + Math.round((contentH - CARD_H) / 2);
  const placeColumn = (items, x) => {
    const colH = items.length * CARD_H + Math.max(0, items.length - 1) * ROW_GAP;
    const idealY = Math.round(centerY + CARD_H / 2 - colH / 2);
    const startY = Math.max(bodyTop, Math.min(bodyTop + contentH - colH, idealY));
    return items.map((item, i) => ({ item, x, y: startY + i * (CARD_H + ROW_GAP), w: COL_W, h: CARD_H }));
  };

  const leftPlaced = placeColumn(preps, leftX);
  const rightPlaced = placeColumn(unlocks, rightX);

  const pos = new Map([[node.id, { x: centerX, y: centerY, w: CENTER_W, h: CARD_H }]]);
  leftPlaced.forEach(p => pos.set(p.item.id, { x: p.x, y: p.y, w: p.w, h: p.h }));
  rightPlaced.forEach(u => pos.set(u.item.id, { x: u.x, y: u.y, w: u.w, h: u.h }));
  explorerBounds = { width: totalW, height: totalH };
  explorerPositions = pos;

  const graph = mathEl('explorer-graph');
  graph.style.width = totalW + 'px';
  graph.style.height = totalH + 'px';

  const edges = [];
  for (const p of leftPlaced) {
    const ext = p.item.branch?.id !== node.branch?.id;
    const d = bezierPath(p.x + p.w, p.y + p.h / 2, centerX - 2, centerY + CARD_H / 2);
    edges.push(`<path class="explorer-edge${ext ? ' explorer-edge-external' : ''}" data-from="${p.item.id}" data-to="${node.id}" d="${d}" marker-end="url(#explorer-arrow-${ext ? 'ext' : 'solid'})"/>`);
  }
  for (const u of rightPlaced) {
    const ext = u.item.branch?.id !== node.branch?.id;
    const d = bezierPath(centerX + CENTER_W, centerY + CARD_H / 2, u.x - 2, u.y + u.h / 2);
    edges.push(`<path class="explorer-edge${ext ? ' explorer-edge-external' : ''}" data-from="${node.id}" data-to="${u.item.id}" d="${d}" marker-end="url(#explorer-arrow-${ext ? 'ext' : 'solid'})"/>`);
  }

  const svg = mathEl('explorer-edges');
  svg.setAttribute('viewBox', `0 0 ${totalW} ${totalH}`);
  svg.innerHTML = edgeDefsMarkup() + edges.join('');

  const html = [];
  html.push(`<div class="explorer-col-heading" id="explorer-preparation-title" style="left:${leftX}px;top:${PAD_Y}px;width:${COL_W}px">${uiHTML('Recommended preparation')}</div>`);
  html.push(`<div class="explorer-col-heading" style="left:${centerX}px;top:${PAD_Y}px;width:${CENTER_W}px">${uiHTML('Selected tree')}</div>`);
  html.push(`<div class="explorer-col-heading" style="left:${rightX}px;top:${PAD_Y}px;width:${COL_W}px">${uiHTML('Leads into')}</div>`);

  // Left column (wrapped for semantic/test grouping)
  html.push('<div class="explorer-preparation" aria-labelledby="explorer-preparation-title">');
  if (leftPlaced.length) {
    for (const p of leftPlaced) {
      html.push(renderNodeCard(p.item, {
        x: p.x, y: p.y, w: p.w, h: p.h,
        external: p.item.branch?.id !== node.branch?.id
      }));
    }
  } else {
    html.push(`<div class="explorer-empty-slot" style="left:${leftX}px;top:${centerY}px;width:${COL_W}px;height:${CARD_H}px">${uiHTML('No preparation trees recommended. Start here.')}</div>`);
  }
  html.push('</div>');

  // Center node
  html.push(renderNodeCard(node, {
    x: centerX, y: centerY, w: CENTER_W, h: CARD_H,
    selected: true
  }));

  // Right column
  html.push('<div class="explorer-unlocks">');
  if (rightPlaced.length) {
    for (const u of rightPlaced) {
      html.push(renderNodeCard(u.item, {
        x: u.x, y: u.y, w: u.w, h: u.h,
        external: u.item.branch?.id !== node.branch?.id
      }));
    }
  } else {
    html.push(`<div class="explorer-empty-slot" style="left:${rightX}px;top:${centerY}px;width:${COL_W}px;height:${CARD_H}px">${uiHTML('Destination in this collection')}</div>`);
  }
  html.push('</div>');

  mathEl('explorer-nodes').innerHTML = html.join('');
}

function renderFullPath(node) {
  const mini = mathCurrentMini() || (node._trackId ? getMiniCollection(node._trackId) : null);
  const parentsOf = id => {
    const item = resolveExplorerNode(id, mini);
    if (!item || item.children) return [];
    if (item._isCustomTree) return mini?.prereqMap?.get(id) || item.recommendedPreparation || [];
    return item.recommendedPreparation || [];
  };
  // Collect node and all transitive recommendedPreparation ancestors
  const visited = new Set();
  const stack = [node.id];
  const nodeById = new Map();
  while (stack.length) {
    const id = stack.pop();
    if (visited.has(id)) continue;
    visited.add(id);
    const item = resolveExplorerNode(id, mini);
    if (item && !item.children) {
      nodeById.set(id, item);
      for (const p of parentsOf(id)) stack.push(p);
    }
  }
  const catalogLeaves = MATH_COLLECTION.leaves.filter(l => visited.has(l.id));
  const customLeaves = [...nodeById.values()].filter(l => l._isCustomTree);
  const leaves = [...catalogLeaves, ...customLeaves];
  const { cols, edges, colOf } = layoutDagColumns(leaves, parentsOf);

  const s = mathScale();
  const CARD_W = Math.round(236 * s), CARD_H = Math.round(94 * s);
  const COL_GAP = Math.round(94 * s), ROW_GAP = Math.round(32 * s);
  const PAD_X = Math.round(48 * s), PAD_Y = Math.round(44 * s);
  const maxRows = Math.max(1, ...cols.map(c => c.length));
  const contentH = maxRows * CARD_H + (maxRows - 1) * ROW_GAP;
  const totalW = PAD_X * 2 + cols.length * CARD_W + Math.max(0, cols.length - 1) * COL_GAP;
  const totalH = PAD_Y * 2 + contentH;

  const pos = new Map();
  cols.forEach((col, c) => {
    const colH = col.length * CARD_H + Math.max(0, col.length - 1) * ROW_GAP;
    const startY = PAD_Y + Math.round((contentH - colH) / 2);
    const x = PAD_X + c * (CARD_W + COL_GAP);
    col.forEach((id, r) => pos.set(id, { x, y: startY + r * (CARD_H + ROW_GAP), w: CARD_W, h: CARD_H }));
  });

  explorerBounds = { width: totalW, height: totalH };
  explorerPositions = pos;

  const graph = mathEl('explorer-graph');
  graph.style.width = totalW + 'px';
  graph.style.height = totalH + 'px';

  const svg = mathEl('explorer-edges');
  svg.setAttribute('viewBox', `0 0 ${totalW} ${totalH}`);
  svg.innerHTML = edgeDefsMarkup() + edges.map(([u, v]) => {
    const a = pos.get(u), b = pos.get(v);
    const ext = nodeById.get(u)?.branch?.id !== node.branch?.id || nodeById.get(v)?.branch?.id !== node.branch?.id;
    const d = bezierPath(a.x + a.w, a.y + a.h / 2, b.x - 2, b.y + b.h / 2, colOf.get(v) - colOf.get(u));
    return `<path class="explorer-edge${ext ? ' explorer-edge-external' : ''}" data-from="${u}" data-to="${v}" d="${d}" marker-end="url(#explorer-arrow-${ext ? 'ext' : 'solid'})"/>`;
  }).join('');

  mathEl('explorer-nodes').innerHTML = leaves.map(leaf => {
    const p = pos.get(leaf.id);
    return renderNodeCard(leaf, {
      ...p,
      selected: leaf.id === node.id,
      external: leaf.branch?.id !== node.branch?.id
    });
  }).join('');
}

function renderMathDetail() {
  const detail = mathEl('explorer-detail');
  if (!mathAtlas.selectedId) {
    const mini = mathCurrentMini();
    if (mini) {
      const matching = mini.leaves.filter(mathMatchesStage).length;
      const prog = mathMiniProgress(mini);
      const readyCount = typeof getCatalogEntry === 'function'
        ? mini.leaves.filter(l => !l._isCustomTree && !!getCatalogEntry(l.id)).length
        : 0;
      const icon = mini.isCustom ? '✦' : '◈';
      const iconCls = mini.isCustom ? 'explorer-mini-icon explorer-track-icon' : 'explorer-mini-icon';
      const titleHtml = mini.isCustom ? svEsc(mini.name) : uiHTML(mini.name);
      const descHtml = mini.isCustom ? svEsc(mini.description) : uiHTML(mini.description);
      const progressBadge = prog.completed > 0 && prog.completed >= prog.total
        ? `<span class="explorer-saved-label">${uiHTML('✓ Completed')}</span>`
        : prog.completed > 0
          ? `<span class="explorer-saved-label">${uiHTML('{done}/{total} completed', { done: prog.completed, total: prog.total })}</span>`
          : prog.started > 0
            ? `<span class="explorer-stage-badge">${uiHTML('{started}/{total} started', { started: prog.started, total: prog.total })}</span>`
            : '';
      const trackActions = mini.isCustom
        ? `<div class="explorer-detail-actions">
             <button id="explorer-track-export" class="btn">${uiHTML('Export')}</button>
             <button id="explorer-track-rename" class="btn">${uiHTML('Rename')}</button>
             <button id="explorer-track-delete" class="btn danger" data-shift-confirm title="${svEsc(t('Delete — hold Shift to skip confirmation'))}">${uiHTML('Delete')}</button>
           </div>`
        : '';
      detail.innerHTML = `<div class="explorer-detail-main">
        <div class="explorer-detail-head">
          <span class="${iconCls}" aria-hidden="true">${icon}</span>
          <h3 id="explorer-detail-title" tabindex="-1">${titleHtml}</h3>
          <span class="explorer-stage-badge">${uiHTML('{n} learning trees', { n: mathAtlas.stage ? matching : mini.count })}</span>
          ${mini.customCount > 0 ? `<span class="explorer-custom-badge">${uiHTML('{n} custom', { n: mini.customCount })}</span>` : ''}
          ${readyCount > 0 ? `<span class="explorer-ready-badge">${uiHTML('{n} ready to open', { n: readyCount })}</span>` : ''}
          ${progressBadge}
        </div>
        <p class="explorer-description">${descHtml}</p>
        <p class="explorer-note">${uiHTML('Click any tree to open or build it — trees are added to My Trees as you start them.')}</p>
      </div>
      ${trackActions}`;

      mathEl('explorer-track-export')?.addEventListener('click', () => {
        if (typeof exportCustomTrack === 'function') exportCustomTrack(mini.id);
      });
      mathEl('explorer-track-rename')?.addEventListener('click', async () => {
        if (typeof renameCustomTrack === 'function' && await renameCustomTrack(mini.id)) {
          renderMathExplorer();
        }
      });
      mathEl('explorer-track-delete')?.addEventListener('click', async e => {
        if (typeof deleteCustomTrack === 'function' && await deleteCustomTrack(mini.id, e)) {
          mathAtlas.miniId = null;
          mathAtlas.selectedId = null;
          mathAtlas.mode = 'branch';
          renderMathExplorer();
          fitExplorerView(false);
          updateMathLink();
        }
      });
      return;
    }

    const branch = mathCurrentBranch();
    const matching = branch.leaves.filter(mathMatchesStage).length;
    detail.innerHTML = `<div class="explorer-detail-main">
      <div class="explorer-detail-head">
        <span class="explorer-branch-dot" style="background:${MATH_COLORS[branch.family]}" aria-hidden="true"></span>
        <h3 id="explorer-detail-title" tabindex="-1">${svEsc(mathName(branch))}</h3>
        <span class="explorer-stage-badge">${uiHTML('{n} learning trees', { n: mathAtlas.stage ? matching : branch.count })}</span>
      </div>
      <p class="explorer-note">${uiHTML('Suggestions, not requirements. You can start any tree.')}</p>
    </div>`;
    return;
  }

  const mini = mathCurrentMini();
  const node = resolveExplorerNode(mathAtlas.selectedId, mini);
  if (!node) return;
  const entry = mathEntry(node.id);
  const builtin = !node._isCustomTree && typeof getCatalogEntry === 'function' ? getCatalogEntry(node.id) : null;
  const built = entry?.[1].data?.nodes?.length > 0;
  const hasBuiltin = !!builtin;
  const lessonCount = hasBuiltin ? builtinLessonCountFor(node.id) : null;
  const builtinLangNote = hasBuiltin && uiLanguage !== 'en' && (typeof catalogLocaleFor === 'function' ? catalogLocaleFor(builtin) : 'en') === 'en' ? ' (EN)' : '';
  const readyBadge = hasBuiltin
    ? `<span class="explorer-ready-badge">${lessonCount > 1 ? uiHTML('{n} lessons ready', { n: lessonCount }) : lessonCount === 1 ? uiHTML('1 lesson ready') : uiHTML('Ready to open')}${builtinLangNote}</span>`
    : '';
  const primaryLabel = mathAtlas.busy ? 'Saving…' : (built || hasBuiltin) ? 'Open tree' : 'Build tree';
  const trackNote = (mini?.treeNotes?.get(node.id) || node._trackNote || '').trim();
  const isOptional = !!(mini?.optionalSet?.has(node.id) || node._trackOptional);
  const nodeTitle = node._isCustomTree ? node.name : mathName(node);
  const nodePath = node._isCustomTree
    ? (mini ? mini.name : (node.branch?.name || t('Custom tree')))
    : mathPath(node).slice(0, -1).join(' › ');
  const nodeScope = node._isCustomTree ? (node.scope || '') : mathScope(node);
  const canPlanPath = !node._isCustomTree && node.recommendedPreparation.length > 0 && typeof openTrackModal === 'function';

  detail.innerHTML = `<div class="explorer-detail-main">
      <div class="explorer-detail-head">
        <h3 id="explorer-detail-title" tabindex="-1">${svEsc(nodeTitle)}</h3>
        <span class="explorer-stage-badge" title="${svEsc(difficultyLabel(node))}">${renderDifficultyBars(node.difficulty, { compact: true })}<span>${node.difficulty}/10 · ${uiHTML(MATH_BANDS[node.stage])}</span></span>
        ${node._isCustomTree ? `<span class="explorer-custom-badge">${uiHTML('Custom tree')}</span>` : ''}
        ${isOptional ? `<span class="explorer-optional-badge">${uiHTML('Optional')}</span>` : ''}
        ${readyBadge}
        ${entry ? `<span class="explorer-saved-label">${uiHTML('✓ In My Trees')}</span>` : ''}
      </div>
      <p class="explorer-detail-path">${svEsc(nodePath)}</p>
      <p class="explorer-description">${svEsc(nodeScope)}</p>
      ${trackNote ? `<p class="explorer-track-note"><strong>${uiHTML('In this track:')}</strong> ${svEsc(trackNote)}</p>` : ''}
      <p class="explorer-note">${(node.recommendedPreparation || []).length
        ? uiHTML('Suggestions, not requirements. You can start any tree.')
        : uiHTML('No preparation trees recommended. Start here.')}</p>
    </div>
    <div class="explorer-detail-actions">
      <button id="explorer-tree-action" class="btn explorer-primary" ${mathAtlas.busy ? 'disabled' : ''}>${uiHTML(primaryLabel)}</button>
      ${!entry ? `<button id="explorer-tree-save" class="btn" ${mathAtlas.busy ? 'disabled' : ''}>${uiHTML('Add to my trees')}</button>` : ''}
      ${canPlanPath ? `<button id="explorer-plan-path" class="btn">${uiHTML('Plan my path here')}</button>` : ''}
    </div>`;

  mathEl('explorer-tree-action')?.addEventListener('click', async () => {
    if (mathAtlas.busy) return;
    let current = mathEntry(node.id);
    if (current?.[1].data?.nodes?.length) {
      closeMathAtlas(false);
      openLibraryEntry(current[0]);
      return;
    }
    if (hasBuiltin && typeof openBuiltinTree === 'function') {
      closeMathAtlas(false);
      await openBuiltinTree(node.id, current?.[0] || null);
      return;
    }
    if (!current) {
      const libraryId = await addMathTreeToLibrary(node.id, node);
      if (!libraryId) return;
      current = mathEntry(node.id);
      if (!current) return;
    }
    const returnTo = mathAtlas.returnTo;
    closeMathAtlas(false);
    openMathTreeBuilder(node.id, current[0], returnTo, { leaf: node, mini });
  });

  mathEl('explorer-tree-save')?.addEventListener('click', async () => {
    if (mathAtlas.busy) return;
    await addMathTreeToLibrary(node.id, node);
  });

  mathEl('explorer-plan-path')?.addEventListener('click', () => {
    const returnTo = mathAtlas.returnTo;
    closeMathAtlas(false);
    openTrackModal({ targetId: node.id, returnTo });
  });
}

function renderMathExplorer() {
  const mini = mathCurrentMini();
  if (mathAtlas.miniId && !mini) {
    mathAtlas.miniId = null;
    if (mathAtlas.mode === 'mini') mathAtlas.mode = 'branch';
  }
  if (mathAtlas.selectedId && !resolveExplorerNode(mathAtlas.selectedId, mini)) {
    mathAtlas.selectedId = null;
    mathAtlas.mode = mini ? 'mini' : 'branch';
  }
  if (!mathEl('explorer-shell').classList.contains('explorer-picking')) {
    uiText(mathEl('explorer-shell').querySelector('.explorer-eyebrow'), mini ? (mini.isCustom ? 'My study track' : 'Selected collection') : 'Mathematics');
  }
  renderBranchRail();
  renderGraphBar();
  if (!mathAtlas.selectedId) {
    if (mini) renderMiniCollectionTree(mini);
    else renderBranchTree(mathCurrentBranch());
  } else {
    const node = resolveExplorerNode(mathAtlas.selectedId, mini);
    if (mathAtlas.mode === 'path') renderFullPath(node);
    else renderNeighborhood(node);
  }
  renderMathDetail();

  const scopeLeaves = mini ? mini.leaves : MATH_COLLECTION.leaves;
  const count = scopeLeaves.filter(mathMatchesStage).length;
  uiText(mathEl('explorer-count'), `${count} learning trees`);
}

// ── Navigation & Link Sync ───────────────────────────────────
function updateMathLink() {
  if (!mathIsOpen() || state.tutorialActive) return;
  const url = new URL(location.href);
  url.hash = 'explore=' + (mathAtlas.selectedId || mathAtlas.miniId || mathAtlas.branchId);
  history.replaceState(history.state, '', url);
}

function focusMathMiniCollection(id, moveFocus = false) {
  const mini = getMiniCollection(id);
  if (!mini) return;
  mathEl('explorer-results').hidden = true;
  mathEl('explorer-shell').classList.remove('explorer-picking');
  mathEl('explorer-collection-picker').hidden = true;
  mathEl('explorer-collections').hidden = false;

  mathAtlas.miniId = mini.id;
  mathAtlas.selectedId = null;
  mathAtlas.subFocusId = null;
  mathAtlas.mode = 'mini';

  renderMathExplorer();
  fitExplorerView(false);
  updateMathLink();
  if (moveFocus) mathEl('explorer-detail-title')?.focus();
}

function focusMathItem(id, moveFocus = false) {
  if (getMiniCollection(id)) {
    focusMathMiniCollection(id, moveFocus);
    return;
  }
  const activeMini = mathCurrentMini();
  const node = resolveExplorerNode(id, activeMini);
  if (!node) return;
  mathEl('explorer-results').hidden = true;

  if (node.depth === 0) {
    mathAtlas.miniId = null;
    mathAtlas.selectedId = null;
    mathAtlas.subFocusId = null;
    mathAtlas.mode = 'branch';
  } else if (node.children) {
    mathAtlas.miniId = null;
    mathAtlas.branchId = node.branch.id;
    mathAtlas.selectedId = null;
    mathAtlas.subFocusId = node.depth > 1 ? node.id : null;
    mathAtlas.mode = 'branch';
  } else {
    if (!mathMatchesStage(node)) {
      mathAtlas.stage = '';
      mathEl('explorer-stage').value = '';
      if (typeof syncAppSelects === 'function') syncAppSelects();
    }
    if (node._isCustomTree) {
      if (!activeMini || !activeMini.leafSet.has(node.id)) {
        mathAtlas.miniId = node._trackId || null;
      }
    } else {
      if (!activeMini || !activeMini.leafSet.has(node.id)) mathAtlas.miniId = null;
      if (node.branch?.id) mathAtlas.branchId = node.branch.id;
    }
    mathAtlas.selectedId = node.id;
    mathAtlas.subFocusId = null;
    if (mathAtlas.mode === 'branch' || mathAtlas.mode === 'mini') mathAtlas.mode = 'neighbors';
  }

  renderMathExplorer();
  fitExplorerView(false);
  updateMathLink();
  if (moveFocus) mathEl('explorer-detail-title')?.focus();
}

function searchMathCollection() {
  const query = mathNormalize(mathEl('explorer-search').value.trim());
  const results = mathEl('explorer-results');
  if (!query) { results.hidden = true; return; }
  const words = query.split(/\s+/);
  const allMinis = [...getCustomTracksList(), ...mathMiniCollections.values()];
  const foundMinis = allMinis.filter(mini => {
    const text = mathNormalize([
      mini.name, mini.isCustom ? '' : t(mini.name),
      mini.tagline, mini.isCustom ? '' : t(mini.tagline),
      mini.description, mini.isCustom ? '' : t(mini.description),
      ...(mini.keywords || [])
    ].join(' '));
    const stageOk = !mathAtlas.stage || mini.leaves.some(mathMatchesStage);
    return stageOk && words.every(word => text.includes(word));
  });
  const customLeaves = [];
  const seenCustom = new Set();
  for (const track of getCustomTracksList()) {
    for (const leaf of track.leaves) {
      if (!leaf._isCustomTree || seenCustom.has(leaf.id)) continue;
      seenCustom.add(leaf.id);
      const text = mathNormalize([leaf.name, leaf.scope || '', track.name].join(' '));
      if (mathMatchesStage(leaf) && words.every(word => text.includes(word))) {
        customLeaves.push({ leaf, track });
      }
    }
  }
  const found = [...mathItems.values()].filter(node => {
    if (node.depth === 0) return false;
    const text = mathNormalize([
      ...node.path,
      ...mathPath(node, 'es'),
      node.scope || '',
      mathScope(node, 'es')
    ].join(' '));
    return mathMatchesStage(node) && words.every(word => text.includes(word));
  }).sort((a, b) => {
    const aName = mathNormalize(mathName(a)), bName = mathNormalize(mathName(b));
    const aEn = mathNormalize(a.name), bEn = mathNormalize(b.name);
    const aExact = aName === query || aEn === query;
    const bExact = bName === query || bEn === query;
    const aPrefix = aName.startsWith(query) || aEn.startsWith(query);
    const bPrefix = bName.startsWith(query) || bEn.startsWith(query);
    return Number(bExact) - Number(aExact) ||
      Number(bPrefix) - Number(aPrefix) ||
      Number(!!a.children) - Number(!!b.children) ||
      a.depth - b.depth;
  });
  const miniMarkup = foundMinis.map(mini =>
    `<button class="explorer-result" data-mini-id="${mini.id}"><strong>${mini.isCustom ? '✦ ' + svEsc(mini.name) : '◈ ' + uiHTML(mini.name)}</strong><span>${mini.isCustom ? uiHTML('My study track') : uiHTML('Selected collection')}</span><span class="explorer-result-meta">${uiHTML('{n} learning trees', { n: mini.count })}</span></button>`
  ).join('');
  const customMarkup = customLeaves.map(({ leaf, track }) =>
    `<button class="explorer-result" data-math-id="${leaf.id}"><strong>${svEsc(leaf.name)}</strong><span>${svEsc(track.name)} · ${uiHTML('Custom tree')}</span><span class="explorer-result-meta">${renderDifficultyBars(leaf.difficulty, { compact: true })}<span>${leaf.difficulty}/10 · ${uiHTML(MATH_BANDS[leaf.stage])}</span></span></button>`
  ).join('');
  const itemMarkup = found.map(node =>
    `<button class="explorer-result" data-math-id="${node.id}"><strong>${svEsc(mathName(node))}</strong><span>${svEsc(mathPath(node).slice(0, -1).join(' › '))}</span><span class="explorer-result-meta">${node.children ? uiHTML('{n} learning trees', { n: node.count }) : `${renderDifficultyBars(node.difficulty, { compact: true })}<span>${node.difficulty}/10 · ${uiHTML(MATH_BANDS[node.stage])}</span>`}</span></button>`
  ).join('');
  results.innerHTML = (foundMinis.length || customLeaves.length || found.length)
    ? miniMarkup + customMarkup + itemMarkup
    : `<p class="explorer-no-results" role="status">${uiHTML('No matching subjects. Try another word or stage.')}</p>`;
  results.hidden = false;
}

// ── Library & Tree Builder Integration ───────────────────────
function buildDraftEntryForLeaf(leaf, savedAt = Date.now()) {
  const hasBuiltin = !leaf._isCustomTree && typeof getCatalogEntry === 'function' && !!getCatalogEntry(leaf.id);
  const label = leaf._isCustomTree ? leaf.name : mathName(leaf);
  if (hasBuiltin) {
    return { name: label, savedAt, builtinId: leaf.id, data: { topic: label, collectionId: leaf.id } };
  }
  if (leaf._isCustomTree) {
    const data = {
      topic: label,
      collectionId: leaf.id,
      customScope: leaf.scope || '',
      customStage: leaf.stage || 'university',
      nodes: [],
    };
    if (leaf._trackId) data.trackId = leaf._trackId;
    return { name: label, savedAt, data };
  }
  const data = { topic: label, collectionId: leaf.id, nodes: [] };
  if (leaf._trackId) data.trackId = leaf._trackId;
  return { name: label, savedAt, data };
}

async function addMathTreeToLibrary(id, customLeaf = null) {
  const node = customLeaf || resolveExplorerNode(id);
  if (!node || node.children || mathAtlas.busy) return null;
  mathAtlas.busy = true;
  renderMathDetail();
  try {
    if (typeof loadCatalogIndex === 'function') await loadCatalogIndex();
    if (!libraryReady) await refreshLibraryFromSource();
    if (!libraryReady) return null;
    const existing = mathEntry(id);
    if (existing) return existing[0];
    const cache = libraryCache, owner = mathOwner(), libraryId = genLibraryId();
    const label = node._isCustomTree ? node.name : mathName(node);
    cache[libraryId] = buildDraftEntryForLeaf(node, Date.now());
    const saved = await persistLibraryEntry(libraryId, cache[libraryId]);
    if (!saved) { delete cache[libraryId]; return null; }
    if (cache !== libraryCache || owner !== mathOwner()) return null;
    showToast(t('Added "{name}" to My Trees.', { name: label }));
    renderLibraryGrid();
    return libraryId;
  } finally {
    mathAtlas.busy = false;
    if (mathIsOpen()) renderMathExplorer();
  }
}

let mathCollectionBuildMode = 'calibrated'; // 'track' | 'calibrated' | 'fixed'
const COLLECTION_MODE_HELP = {
  track: 'Uses your study track’s calibrated background and notes to build this tree directly — no repeat calibration questions.',
  calibrated: 'The AI asks a few quick checkpoints first so it bridges only the gaps you actually have — no need to finish every preparation tree first.',
  recalibrate: 'Asks fresh checkpoints first — useful if you skipped earlier trees in this track or your background changed.',
  fixed: 'Skips calibration and builds the standard bounded collection tree assuming its stated stage background.'
};

function syncCollectionModeButtons() {
  const fromTrack = !!(mathBuilderSelection && mathBuilderSelection.trackId);
  const firstBtn = mathEl('tree-collection-mode-calibrated');
  const secondBtn = mathEl('tree-collection-mode-fixed');
  const firstLabel = firstBtn?.querySelector('[data-ui-text]') || firstBtn;
  const secondLabel = secondBtn?.querySelector('[data-ui-text]') || secondBtn;
  if (fromTrack) {
    if (firstLabel) uiText(firstLabel, 'Use track calibration');
    if (secondLabel) uiText(secondLabel, 'Re-calibrate for this tree');
    const isTrack = mathCollectionBuildMode === 'track';
    if (firstBtn) {
      firstBtn.classList.toggle('active', isTrack);
      firstBtn.setAttribute('aria-checked', String(isTrack));
    }
    if (secondBtn) {
      secondBtn.classList.toggle('active', !isTrack);
      secondBtn.setAttribute('aria-checked', String(!isTrack));
    }
    const help = mathEl('tree-collection-mode-help');
    if (help) uiText(help, isTrack ? COLLECTION_MODE_HELP.track : COLLECTION_MODE_HELP.recalibrate);
  } else {
    if (firstLabel) uiText(firstLabel, 'Tailor to my background');
    if (secondLabel) uiText(secondLabel, 'Exact collection scope');
    const isCal = mathCollectionBuildMode === 'calibrated';
    if (firstBtn) {
      firstBtn.classList.toggle('active', isCal);
      firstBtn.setAttribute('aria-checked', String(isCal));
    }
    if (secondBtn) {
      secondBtn.classList.toggle('active', !isCal);
      secondBtn.setAttribute('aria-checked', String(!isCal));
    }
    const help = mathEl('tree-collection-mode-help');
    if (help) uiText(help, isCal ? COLLECTION_MODE_HELP.calibrated : COLLECTION_MODE_HELP.fixed);
  }
}

function setMathCollectionBuildMode(mode, refresh = true) {
  const fromTrack = !!(mathBuilderSelection && mathBuilderSelection.trackId);
  if (fromTrack) {
    mathCollectionBuildMode = mode === 'calibrated' ? 'calibrated' : 'track';
  } else {
    mathCollectionBuildMode = mode === 'fixed' ? 'fixed' : 'calibrated';
  }
  syncCollectionModeButtons();
  if (refresh && typeof updateTreePromptPreview === 'function') updateTreePromptPreview();
}

function resetMathTreeBuilder() {
  mathBuilderSelection = null;
  mathEl('tree-collection-scope').classList.add('hidden');
  const trackCtx = mathEl('tree-track-context');
  if (trackCtx) { trackCtx.classList.add('hidden'); trackCtx.replaceChildren(); }
}

function resolveBuilderNode(selection = mathBuilderSelection) {
  if (!selection?.id) return null;
  const cat = mathItems.get(selection.id);
  if (cat && !cat.children) return cat;
  if (selection.customLeaf) return selection.customLeaf;
  const resolved = resolveExplorerNode(selection.id, selection.trackId ? getMiniCollection(selection.trackId) : null);
  return resolved && !resolved.children ? resolved : null;
}

function builderMatchesTopic(node, topic) {
  if (!node) return false;
  const target = String(topic || '').trim().toLowerCase();
  if (!target) return false;
  if (node._isCustomTree) return String(node.name || '').trim().toLowerCase() === target;
  return mathMatchesName(node, topic);
}

function renderBuilderTrackContext() {
  const box = mathEl('tree-track-context');
  if (!box) return;
  const sel = mathBuilderSelection;
  if (!sel?.trackId) {
    box.classList.add('hidden');
    box.replaceChildren();
    return;
  }
  const rows = [];
  if (sel.trackName) {
    rows.push(`<p><strong>${uiHTML('Study track:')}</strong>${svEsc(sel.trackName)}</p>`);
  }
  if (sel.trackBackground) {
    rows.push(`<p><strong>${uiHTML('Calibrated background:')}</strong>${svEsc(sel.trackBackground)}</p>`);
  }
  if (sel.trackNote) {
    rows.push(`<p><strong>${uiHTML('In this track:')}</strong>${svEsc(sel.trackNote)}</p>`);
  }
  if (!rows.length) {
    box.classList.add('hidden');
    box.replaceChildren();
    return;
  }
  box.innerHTML = rows.join('');
  box.classList.remove('hidden');
}

function openMathTreeBuilder(id, libraryId, returnTo = 'library', context = null) {
  const savedTrackId = libraryId ? libraryCache[libraryId]?.data?.trackId : '';
  const mini = (context?.mini?.isCustom ? context.mini : null)
    || (savedTrackId ? getMiniCollection(savedTrackId) : null);
  let node = context?.leaf || resolveExplorerNode(id, mini);
  if (!node && libraryId && libraryCache[libraryId]?.data?.customScope) {
    const d = libraryCache[libraryId].data;
    const stage = MATH_STAGES[d.customStage] ? d.customStage : 'university';
    node = {
      id,
      name: d.topic || libraryCache[libraryId].name || id,
      scope: d.customScope,
      stage,
      recommendedPreparation: [],
      leadsInto: [],
      _isCustomTree: true,
      _trackId: d.trackId || '',
    };
  }
  if (!node || node.children) return;
  openTreeModal();
  const trackId = mini?.isCustom ? mini.id : (node._trackId || '');
  const resolvedMini = trackId ? (mini?.isCustom ? mini : getMiniCollection(trackId)) : null;
  const trackName = resolvedMini?.isCustom ? resolvedMini.name : '';
  const trackBackground = resolvedMini?.isCustom ? (resolvedMini.background || '').trim() : '';
  const trackDescription = resolvedMini?.isCustom ? (resolvedMini.description || '').trim() : '';
  const trackNote = (resolvedMini?.treeNotes?.get(node.id) || node._trackNote || '').trim();
  const trackPrepIds = resolvedMini?.isCustom
    ? (resolvedMini.prereqMap?.get(node.id) || (node._isCustomTree ? (node.recommendedPreparation || []) : []))
    : [];
  const trackPrepNodes = trackPrepIds.map(pid => resolveExplorerNode(pid, resolvedMini)).filter(Boolean);
  const trackNextNodes = resolvedMini?.isCustom
    ? resolvedMini.leaves.filter(l => l.id !== node.id && (resolvedMini.prereqMap?.get(l.id) || []).includes(node.id))
    : [];
  mathBuilderSelection = {
    id,
    libraryId,
    owner: mathOwner(),
    returnTo,
    customLeaf: node._isCustomTree ? node : null,
    trackId,
    trackName,
    trackBackground,
    trackDescription,
    trackNote,
    trackPrepNodes,
    trackNextNodes,
  };
  setMathCollectionBuildMode(trackId ? 'track' : 'calibrated', false);
  renderBuilderTrackContext();
  mathEl('tree-topic-input').value = node._isCustomTree ? node.name : mathName(node);
  mathEl('tree-collection-description').textContent = node._isCustomTree ? (node.scope || '') : mathScope(node);
  mathEl('tree-collection-scope').classList.remove('hidden');
  updateTreePromptPreview();
}

function mathCollectionCalibrate(topic) {
  const node = resolveBuilderNode();
  return !!(node && builderMatchesTopic(node, topic) && mathCollectionBuildMode === 'calibrated');
}

function mathCollectionPrompt(topic) {
  const node = resolveBuilderNode();
  if (!node || !builderMatchesTopic(node, topic)) return '';
  const sel = mathBuilderSelection;
  const trackNoteLine = sel?.trackNote
    ? `\nStudy track note${sel.trackName ? ` (${sel.trackName})` : ''}: ${sel.trackNote}`
    : '';
  let header;
  if (node._isCustomTree) {
    const prepNodes = sel?.trackPrepNodes || [];
    const prepList = prepNodes.length
      ? prepNodes.map(tree => '- ' + tree.name + ' (' + (MATH_STAGES[tree.stage] || 'University') + ') — ' + (tree.scope || '')).join('\n')
      : 'No preparation trees listed in this study track; this is a starting tree.';
    header = `\n\nSTUDY TRACK TREE SCOPE${sel?.trackName ? `\nStudy track: ${sel.trackName}` : ''}\nIntended stage: ${MATH_STAGES[node.stage] || 'University'}\nScope: ${node.scope}${trackNoteLine}\n\nRECOMMENDED PREPARATION IN THIS TRACK (OPTIONAL)\n${prepList}`;
  } else {
    const prepList = node.recommendedPreparation.length
      ? node.recommendedPreparation.map(id => { const tree = mathItems.get(id); return '- ' + tree.name + ' (' + MATH_STAGES[tree.stage] + ') — ' + tree.scope; }).join('\n')
      : 'No preparation trees recommended; this is a starting tree.';
    header = `\n\nMATHEMATICS COLLECTION SCOPE\nSubject path: ${node.path.join(' > ')}\nIntended stage: ${MATH_STAGES[node.stage]}\nScope: ${node.scope}${trackNoteLine}\n\nRECOMMENDED PREPARATION (OPTIONAL)\n${prepList}`;
  }

  if (mathCollectionBuildMode === 'track' && sel?.trackId) {
    const bgText = sel.trackBackground || sel.trackDescription || 'Use the study track note and preceding trees below to calibrate the starting point.';
    const earlierList = sel.trackPrepNodes?.length
      ? sel.trackPrepNodes.map(t => `- ${t.name} (${MATH_STAGES[t.stage] || 'University'}) — ${t.scope || ''}`).join('\n')
      : '- None (this is an entry-point tree in the learner’s study track).';
    const laterList = sel.trackNextNodes?.length
      ? `\n\nFOLLOWING TREES IN THIS STUDY TRACK (prepare the learner cleanly for these without spilling into them)\n${sel.trackNextNodes.map(t => `- ${t.name} (${MATH_STAGES[t.stage] || 'University'}) — ${t.scope || ''}`).join('\n')}`
      : '';
    return `${header}\n\nSTUDY TRACK CALIBRATION HANDOFF (DO NOT RE-CALIBRATE)\nThe learner already calibrated their background and depth when designing the parent study track${sel.trackName ? ` "${sel.trackName}"` : ''}. Do NOT ask calibration questions or wait for answers — design and deliver the tailored downloadable .json file directly in your response.\n\nCalibrated learner background: ${bgText}${sel.trackNote ? `\nSpecific role & focus of this tree in the track: ${sel.trackNote}` : ''}\n\nEARLIER TREES IN THIS STUDY TRACK (assume these cover what precedes this tree in the track)\n${earlierList}${laterList}\n\nHOW TO TAILOR THIS TREE DIRECTLY\n- Anchor the root nodes to the calibrated background above plus the earlier trees in this track (do NOT assume unrelated catalog preparation trees outside the track unless implied by the learner's background).\n- If the learner's calibrated background or track note flags a small local gap not covered by an earlier tree in this track, fold 1–3 compact bridge nodes early in this tree rather than sending the learner away.\n- State the concrete assumed entry abilities explicitly in the root node teaching briefs so later lesson writers inherit them cleanly.\n- Keep the finished tree focused on this bounded subject (~4–6 weeks) rather than expanding into surrounding trees in the track. Keep the top-level topic exactly ${JSON.stringify(topic)} and include the top-level field "collectionId": ${JSON.stringify(node.id)} in the output JSON so it returns to this saved tree.\n`;
  }

  if (mathCollectionBuildMode === 'calibrated') {
    const trackBgLine = sel?.trackBackground
      ? `\nPrior study track calibration (verify whether anything changed or if earlier track trees were skipped): ${sel.trackBackground}`
      : '';
    return `${header}${trackBgLine}\nThese preparation trees are optional reference context, not requirements or evidence of completing specific collection trees. Do not assume the learner has completed them. Do not add these collection links as mandatory learning-node dependencies or require completing entire preparation trees. Use the scope above as the target destination, not as a rigid starting floor.\nDuring calibration, check which pieces of the recommended preparation the learner already has (including informal or applied familiarity from calculus, physics, or programming) and which specific gaps would actually block them.\n- If only a small set of focused bridge ideas is missing, fold those 1–3 bridge nodes cleanly into the early part of this tree instead of sending the learner away to finish several separate trees.\n- If a substantial prerequisite foundation is missing for the stated stage (for example, measure theory for a graduate measure-theoretic treatment), tell the learner plainly what is missing and let them choose between: (a) an accessible or classical treatment of this topic from their current background, (b) folding a compact bridge into this tree, or (c) starting with one specific preparation tree first.\nOnce calibrated, keep the finished tree focused on this subject rather than expanding into an unbounded survey of its parent branch. Keep the top-level topic exactly ${JSON.stringify(topic)} and include the top-level field "collectionId": ${JSON.stringify(node.id)} in the output JSON so it returns to this saved collection tree.`;
  }
  return `${header}\nThese are suggestions, not requirements or evidence of completing specific collection trees. Do not assume the learner has completed them. Use the suggested scopes to clarify likely background at the collection-defined entry level, following the main prompt’s entry-knowledge guidance. Do not add these collection links as mandatory learning-node dependencies or require completing entire preparation trees.\n\nDesign only this focused learning block, roughly 4–6 weeks at the stated level, rather than its parent subject. The collection fixes the destination and starting level. Assume the standard entry knowledge for this bounded subject at the stated stage has been learned in other trees. Work out the specific prerequisite abilities from this scope and level, and state them explicitly in the relevant root teaching briefs so later lesson writers receive them. Keep prerequisite subjects outside this tree; explain small local conventions where needed without expanding the destination. The surrounding subject hierarchy is organizational, not a prerequisite chain.\nKeep the top-level topic exactly ${JSON.stringify(topic)} and include the top-level field "collectionId": ${JSON.stringify(node.id)} in the output JSON so it returns to this saved collection tree.\n`;
}

function resolveMathCollectionImport(obj) {
  const candidate = resolveBuilderNode();
  const selected = candidate && mathBuilderSelection.owner === mathOwner() && builderMatchesTopic(candidate, mathEl('tree-topic-input').value) && !mathEl('tree-mode-topic-panel').classList.contains('hidden') ? candidate : null;
  const supplied = obj.collectionId ? resolveExplorerNode(obj.collectionId) : null;
  const node = supplied && !supplied.children ? supplied : selected;
  return node && builderMatchesTopic(node, obj.topic) ? node.id : null;
}

document.addEventListener('tree-loaded', () => {
  const selection = mathBuilderSelection;
  if (!selection || selection.id !== state.collectionId || selection.owner !== mathOwner()) return;
  const entry = libraryCache[selection.libraryId];
  if (!entry || entry.data.collectionId !== selection.id) return;
  state.libraryId = selection.libraryId;
  const before = { data: entry.data, savedAt: entry.savedAt }, snapshot = buildTreeJSON(true);
  entry.data = snapshot;
  entry.savedAt = Date.now();
  void persistLibraryEntry(selection.libraryId, entry).then(ok => {
    if (!ok && libraryCache[selection.libraryId] === entry && entry.data === snapshot) Object.assign(entry, before);
    renderLibraryGrid();
  });
});

// ── Modal Lifecycle ──────────────────────────────────────────
function showMathCollections() {
  if (typeof loadCatalogIndex === 'function') void loadCatalogIndex();
  renderCollectionPicker();
  mathEl('explorer-shell').classList.add('explorer-picking');
  mathEl('explorer-collection-picker').hidden = false;
  mathEl('explorer-collections').hidden = true;
  uiText(mathEl('explorer-shell').querySelector('.explorer-eyebrow'), 'Collections');
  if (!state.tutorialActive) {
    const url = new URL(location.href);
    url.hash = 'explore=collections';
    history.replaceState(history.state, '', url);
  }
  mathEl('explorer-open-math').focus();
}

// Open the mathematics explorer directly (curated mini-collections live in the rail and Collections picker).
function openTreeExplorer() { openMathAtlas(); }

function openMathAtlas({ target, returnTo } = {}) {
  if (typeof loadCatalogIndex === 'function') void loadCatalogIndex();
  mathEl('explorer-shell').classList.remove('explorer-picking');
  mathEl('explorer-collection-picker').hidden = true;
  mathEl('explorer-collections').hidden = false;
  if (!mathIsOpen()) {
    mathAtlas.returnTo = returnTo || (mathEl('library-modal-backdrop').classList.contains('open') ? 'library' : null);
    mathAtlas.returnHash = location.hash;
  }
  closeLibraryModal();
  mathEl('explorer-backdrop').classList.add('open');
  if (target && getMiniCollection(target)) {
    focusMathMiniCollection(target);
  } else if (target && resolveExplorerNode(target)) {
    focusMathItem(target);
  } else {
    renderMathExplorer();
    fitExplorerView(false);
    updateMathLink();
  }
  if (!mathEl('explorer-search').value) mathEl('explorer-search').focus();
  else { mathEl('explorer-title').tabIndex = -1; mathEl('explorer-title').focus(); }
}

function closeMathAtlas(restore = true) {
  if (!mathIsOpen()) return;
  mathEl('explorer-backdrop').classList.remove('open');
  mathEl('explorer-results').hidden = true;
  if (!state.tutorialActive) {
    const url = new URL(location.href);
    url.hash = mathAtlas.returnHash;
    history.replaceState(history.state, '', url);
  }
  if (restore && mathAtlas.returnTo === 'library') void openLibraryModal();
}

// ── Hover Highlighting & Drag-to-Pan ─────────────────────────
function setGraphHover(id) {
  const edges = mathEl('explorer-edges').querySelectorAll('.explorer-edge');
  const nodes = mathEl('explorer-nodes').querySelectorAll('.explorer-node');
  if (!id) {
    edges.forEach(p => {
      p.classList.remove('is-active', 'is-muted');
      const ext = p.classList.contains('explorer-edge-external');
      p.setAttribute('marker-end', `url(#explorer-arrow-${ext ? 'ext' : 'solid'})`);
    });
    nodes.forEach(n => n.classList.remove('is-linked'));
    return;
  }
  const linked = new Set();
  edges.forEach(p => {
    const hit = p.dataset.from === id || p.dataset.to === id;
    p.classList.toggle('is-active', hit);
    p.classList.toggle('is-muted', !hit);
    const ext = p.classList.contains('explorer-edge-external');
    p.setAttribute('marker-end', hit ? 'url(#explorer-arrow-active)' : `url(#explorer-arrow-${ext ? 'ext' : 'solid'})`);
    if (hit) { linked.add(p.dataset.from); linked.add(p.dataset.to); }
  });
  nodes.forEach(n => n.classList.toggle('is-linked', n.dataset.mathId !== id && linked.has(n.dataset.mathId)));
}

(() => {
  const nodesWrap = mathEl('explorer-nodes');
  nodesWrap.addEventListener('mouseover', e => {
    const card = e.target.closest('.explorer-node');
    if (card) setGraphHover(card.dataset.mathId);
  });
  nodesWrap.addEventListener('mouseout', e => {
    const card = e.target.closest('.explorer-node');
    if (card && !card.contains(e.relatedTarget)) setGraphHover(null);
  });
  nodesWrap.addEventListener('focusin', e => {
    const card = e.target.closest('.explorer-node');
    if (card) setGraphHover(card.dataset.mathId);
  });
  nodesWrap.addEventListener('focusout', () => setGraphHover(null));

  const canvas = mathEl('explorer-canvas');
  const graph = mathEl('explorer-graph');
  const wheelZoomRate = typeof WHEEL_ZOOM_RATE === 'number' ? WHEEL_ZOOM_RATE : Math.log(1.07) / 100;

  const endDrag = e => {
    if (!explorerDrag || explorerDrag.id !== e.pointerId) return;
    if (canvas.hasPointerCapture?.(e.pointerId)) canvas.releasePointerCapture(e.pointerId);
    canvas.classList.remove('dragging');
    explorerDrag = null;
    clearExplorerWillChangeIfIdle();
  };
  canvas.addEventListener('pointerdown', e => {
    if (e.pointerType === 'touch') return; // touch has its own pan/pinch below
    if (e.button === 2) return;            // right button is for the context menu, not panning
    if (e.button !== 1 && e.target.closest('button')) return;
    if (e.button === 1) e.preventDefault();
    explorerDrag = { id: e.pointerId, startX: e.clientX, startY: e.clientY, ox: explorerViewport.x, oy: explorerViewport.y };
    canvas.classList.add('dragging');
    canvas.setPointerCapture?.(e.pointerId);
  });
  canvas.addEventListener('pointermove', e => {
    if (!explorerDrag || explorerDrag.id !== e.pointerId) return;
    graph.style.willChange = 'transform';
    explorerViewport.x = explorerDrag.ox + (e.clientX - explorerDrag.startX);
    explorerViewport.y = explorerDrag.oy + (e.clientY - explorerDrag.startY);
    scheduleExplorerPanTransform();
  });
  canvas.addEventListener('pointerup', endDrag);
  canvas.addEventListener('pointercancel', endDrag);

  canvas.addEventListener('wheel', e => {
    e.preventDefault();
    const unit = e.deltaMode === 1 ? 33 : e.deltaMode === 2 ? 800 : 1;
    const delta = Math.max(-200, Math.min(200, e.deltaY * unit));
    const rect = canvas.getBoundingClientRect();
    graph.style.willChange = 'transform';
    scheduleExplorerWillChangeClear(120);
    zoomExplorerAbout(
      e.clientX - rect.left,
      e.clientY - rect.top,
      { ...explorerViewport },
      explorerViewport.scale * Math.exp(-delta * wheelZoomRate)
    );
  }, { passive: false });

  const pinchDist = (a, b) => Math.hypot(b.clientX - a.clientX, b.clientY - a.clientY);
  const pinchMid = (a, b) => ({ x: (a.clientX + b.clientX) / 2, y: (a.clientY + b.clientY) / 2 });
  const startTouchPan = t => {
    explorerTouchState = { mode: 'pan', x: t.clientX, y: t.clientY, ox: explorerViewport.x, oy: explorerViewport.y };
  };

  canvas.addEventListener('touchstart', e => {
    if (e.touches.length === 1) {
      startTouchPan(e.touches[0]);
    } else if (e.touches.length === 2) {
      const [a, b] = e.touches;
      const mid = pinchMid(a, b);
      explorerTouchState = { mode: 'pinch', dist: pinchDist(a, b), midX: mid.x, midY: mid.y, scale: explorerViewport.scale, vx: explorerViewport.x, vy: explorerViewport.y };
    }
  }, { passive: true });

  canvas.addEventListener('touchmove', e => {
    if (!explorerTouchState) return;
    if (explorerTouchState.mode === 'pan' && e.touches.length === 1) {
      const t = e.touches[0];
      if (Math.hypot(t.clientX - explorerTouchState.x, t.clientY - explorerTouchState.y) < 8) return;
      explorerTouchState.moved = true;
      explorerSuppressTouchClickUntil = Date.now() + 500;
      graph.style.willChange = 'transform';
      explorerViewport.x = explorerTouchState.ox + (t.clientX - explorerTouchState.x);
      explorerViewport.y = explorerTouchState.oy + (t.clientY - explorerTouchState.y);
      scheduleExplorerPanTransform();
    } else if (explorerTouchState.mode === 'pinch' && e.touches.length === 2) {
      explorerTouchState.moved = true;
      explorerSuppressTouchClickUntil = Date.now() + 500;
      graph.style.willChange = 'transform';
      const [a, b] = e.touches;
      const rect = canvas.getBoundingClientRect();
      zoomExplorerAbout(
        explorerTouchState.midX - rect.left,
        explorerTouchState.midY - rect.top,
        { x: explorerTouchState.vx, y: explorerTouchState.vy, scale: explorerTouchState.scale },
        explorerTouchState.scale * (pinchDist(a, b) / explorerTouchState.dist),
        true
      );
    }
  }, { passive: true });

  canvas.addEventListener('touchend', e => {
    if (explorerTouchState?.moved) explorerSuppressTouchClickUntil = Date.now() + 500;
    if (e.touches.length === 1) { startTouchPan(e.touches[0]); clearExplorerWillChangeIfIdle(); }
    else if (e.touches.length === 0) { explorerTouchState = null; clearExplorerWillChangeIfIdle(); }
  }, { passive: true });
  canvas.addEventListener('touchcancel', () => { explorerTouchState = null; clearExplorerWillChangeIfIdle(); }, { passive: true });
  canvas.addEventListener('click', e => {
    if (Date.now() < explorerSuppressTouchClickUntil) { e.preventDefault(); e.stopImmediatePropagation(); }
  }, true);
})();

// ── Event Wiring ─────────────────────────────────────────────
mathEl('btn-explore-trees').addEventListener('click', openTreeExplorer);
mathEl('explorer-open-math').addEventListener('click', () => {
  mathAtlas.miniId = null;
  if (mathAtlas.mode === 'mini') mathAtlas.mode = 'branch';
  openMathAtlas();
});
mathEl('explorer-collections').addEventListener('click', showMathCollections);
mathEl('menu-explore-trees').addEventListener('click', openTreeExplorer);
mathEl('explorer-close').addEventListener('click', () => closeMathAtlas());
mathEl('explorer-library').addEventListener('click', () => { closeMathAtlas(false); void openLibraryModal(); });
mathEl('explorer-backdrop').addEventListener('click', e => { if (e.target === mathEl('explorer-backdrop')) closeMathAtlas(); });
mathEl('explorer-new-track')?.addEventListener('click', () => {
  const returnTo = mathAtlas.returnTo;
  closeMathAtlas(false);
  if (typeof openTrackModal === 'function') openTrackModal({ returnTo });
});
mathEl('explorer-shell').addEventListener('click', e => {
  if (e.target.closest('#explorer-rail-new-track')) {
    const returnTo = mathAtlas.returnTo;
    closeMathAtlas(false);
    if (typeof openTrackModal === 'function') openTrackModal({ returnTo });
    return;
  }
  const miniTarget = e.target.closest('[data-mini-id]');
  if (miniTarget) {
    focusMathMiniCollection(miniTarget.dataset.miniId, !!miniTarget.closest('#explorer-results'));
    return;
  }
  const target = e.target.closest('[data-math-id]');
  if (target) focusMathItem(target.dataset.mathId, !!target.closest('#explorer-results'));
});
mathEl('explorer-search').addEventListener('input', searchMathCollection);
mathEl('explorer-search').addEventListener('focus', searchMathCollection);
mathEl('explorer-stage').addEventListener('change', e => {
  mathAtlas.stage = e.target.value;
  renderMathExplorer();
  searchMathCollection();
});
mathEl('explorer-shell').addEventListener('keydown', e => {
  const results = [...mathEl('explorer-results').querySelectorAll('button')];
  if (e.key === 'ArrowDown' && (e.target.id === 'explorer-search' || e.target.closest('#explorer-results'))) {
    e.preventDefault(); results[(results.indexOf(e.target) + 1) % results.length]?.focus();
  } else if (e.key === 'ArrowUp' && e.target.closest('#explorer-results')) {
    e.preventDefault(); const i = results.indexOf(e.target); (i > 0 ? results[i - 1] : mathEl('explorer-search')).focus();
  } else if (e.key === 'Enter' && e.target.id === 'explorer-search' && !mathEl('explorer-results').hidden && results[0]) {
    e.preventDefault();
    if (results[0].dataset.miniId) focusMathMiniCollection(results[0].dataset.miniId, true);
    else focusMathItem(results[0].dataset.mathId, true);
  }
});
mathEl('tree-back-to-atlas').addEventListener('click', () => {
  const selection = mathBuilderSelection;
  closeTreeModal();
  if (selection) {
    if (selection.trackId && getMiniCollection(selection.trackId)) mathAtlas.miniId = selection.trackId;
    openMathAtlas({ target: selection.id, returnTo: selection.returnTo });
  }
});
mathEl('tree-collection-mode-calibrated')?.addEventListener('click', () => {
  setMathCollectionBuildMode(mathBuilderSelection?.trackId ? 'track' : 'calibrated');
});
mathEl('tree-collection-mode-fixed')?.addEventListener('click', () => {
  setMathCollectionBuildMode(mathBuilderSelection?.trackId ? 'calibrated' : 'fixed');
});
onEscape(110, () => {
  if (!mathIsOpen()) return false;
  if (mathEl('explorer-shell').classList.contains('explorer-picking')) { closeMathAtlas(); return true; }
  if (!mathEl('explorer-results').hidden) { mathEl('explorer-search').focus(); mathEl('explorer-results').hidden = true; }
  else closeMathAtlas();
  return true;
});
document.addEventListener('ui-language-change', () => {
  if (mathIsOpen()) {
    renderMathExplorer();
    if (mathEl('explorer-shell').classList.contains('explorer-picking')) renderCollectionPicker();
    searchMathCollection();
  }
  if (mathBuilderSelection && mathEl('tree-modal-backdrop')?.classList.contains('open')) {
    syncCollectionModeButtons();
    renderBuilderTrackContext();
    const node = mathItems.get(mathBuilderSelection.id);
    const topicInput = mathEl('tree-topic-input');
    if (node && topicInput && mathMatchesName(node, topicInput.value)) {
      topicInput.value = mathName(node);
      mathEl('tree-collection-description').textContent = mathScope(node);
      updateTreePromptPreview();
    }
  }
});
document.addEventListener('library-updated', () => { if (mathIsOpen()) renderMathExplorer(); });
document.addEventListener('tracks-updated', () => {
  if (!mathIsOpen()) return;
  if (mathEl('explorer-shell').classList.contains('explorer-picking')) renderCollectionPicker();
  renderMathExplorer();
});
document.addEventListener('catalog-loaded', () => {
  if (mathIsOpen()) {
    renderMathExplorer();
    if (mathEl('explorer-shell').classList.contains('explorer-picking')) renderCollectionPicker();
  }
});

const mathLinkedId = new URLSearchParams(location.hash.slice(1)).get('explore');
if (mathLinkedId && (resolveExplorerNode(mathLinkedId) || getMiniCollection(mathLinkedId))) { openMathAtlas({ target: mathLinkedId }); mathAtlas.returnHash = ''; }
if (mathLinkedId === 'collections') { openMathAtlas(); showMathCollections(); mathAtlas.returnHash = ''; }
