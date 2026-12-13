/* ═══════════════════════════════════════════════════════════
   tracks.js — persistence, validation, sync, and designer modal for
   user-generated Study Tracks (personalized multi-tree collections).
   Tracks are hybrid: they can reference existing Mathematics catalog
   trees ("math_...") AND/OR define custom-scoped trees for any subject.

   STORAGE SOURCE: signed out, tracks live in localStorage (TRACKS_KEY);
   signed in, they sync under /users/{uid}/tracks in Firebase. Tracks are
   lightweight (~1-3 KB each) and appear alongside curated mini-collections
   in Explore Trees.

   Depends on state.js, escape.js, toast.js, io.js (slugify, readJSONFile,
   loadFromJSON), track-prompt.js (buildTrackPrompt, buildTrackPromptFromFile),
   and math.js/math-recommendations.js (mathItems).
═══════════════════════════════════════════════════════════ */
const TRACKS_KEY = 'tree-tracks';
const VALID_TRACK_STAGES = new Set(['elementary', 'secondary', 'university', 'advanced', 'graduate']);
const TRACK_STAGE_BASE = { elementary: 1, secondary: 3, university: 5, advanced: 7, graduate: 9 };

let tracksCache = {};      // trackId -> normalized track record
let tracksSource = 'local'; // 'local' | 'cloud'
let tracksReady = false;
let tracksLoadGen = 0;

function readLocalTracks() {
  try {
    const parsed = JSON.parse(localStorage.getItem(TRACKS_KEY) || '{}');
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch { return {}; }
}
function writeLocalTracks(map) {
  try {
    localStorage.setItem(TRACKS_KEY, JSON.stringify(map || {}));
    return true;
  } catch {
    showToast("Couldn't save your study tracks — this browser's storage is full or blocked.");
    return false;
  }
}
function genTrackId() {
  return 'trk_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
}
function notifyTracksChanged() {
  document.dispatchEvent(new CustomEvent('tracks-updated'));
}

/* ── Detection, validation, and normalization ── */
function isTrackJSON(obj) {
  if (!obj || typeof obj !== 'object' || Array.isArray(obj)) return false;
  if (Array.isArray(obj.nodes)) return false;
  return obj.kind === 'track' || Array.isArray(obj.trees) || Array.isArray(obj.treeIds);
}

function validateAndNormalizeTrack(raw) {
  const errors = [];
  const warnings = [];
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return { valid: false, errors: ['Expected a JSON object with "kind": "track", "name", and "trees".'], warnings, track: null };
  }
  const name = String(raw.name || raw.title || '').trim().slice(0, 200);
  if (!name) errors.push('Missing a non-empty "name" for the study track.');

  const rawList = Array.isArray(raw.trees) ? raw.trees : (Array.isArray(raw.treeIds) ? raw.treeIds : null);
  if (!rawList || rawList.length === 0) {
    errors.push('Expected a non-empty "trees" list.');
    return { valid: false, errors, warnings, track: null };
  }

  const hasCatalog = typeof mathItems !== 'undefined';
  const isCatalogLeaf = id => !!(hasCatalog && mathItems.has(id) && !mathItems.get(id).children);

  const normalized = [];
  const seenIds = new Set();
  const rawReqs = new Map();

  rawList.forEach((entry, idx) => {
    const item = typeof entry === 'string' ? { id: entry } : entry;
    if (!item || typeof item !== 'object') {
      errors.push(`Entry #${idx + 1} in "trees" must be an object or tree ID string.`);
      return;
    }
    let id = String(item.id || '').trim();
    const itemName = String(item.name || item.label || '').trim().slice(0, 200);
    const itemScope = String(item.scope || item.explanation || '').trim().slice(0, 1000);
    const itemNote = String(item.note || '').trim().slice(0, 500);
    const itemOptional = !!item.optional;

    if (!id) {
      if (!itemName) {
        errors.push(`Entry #${idx + 1} is missing both "id" and "name".`);
        return;
      }
      id = 'custom_' + (typeof slugify === 'function' ? slugify(itemName) : itemName.toLowerCase().replace(/[^a-z0-9]+/g, '_'));
    }
    if (seenIds.has(id)) {
      warnings.push(`duplicate tree id "${id}"`);
      return;
    }

    if (isCatalogLeaf(id)) {
      seenIds.add(id);
      const rec = { id };
      if (itemNote) rec.note = itemNote;
      if (itemOptional) rec.optional = true;
      normalized.push(rec);
      rawReqs.set(id, Array.isArray(item.requires) ? item.requires.map(r => String(r).trim()).filter(Boolean) : []);
      return;
    }

    // Not in the Mathematics catalog: must supply name + scope to be a valid custom tree.
    if (!itemName || !itemScope) {
      errors.push(
        `Unknown catalog tree ID "${id}" — use an exact ID from the Mathematics catalog, or provide both "name" and "scope" for a custom tree.`
      );
      return;
    }
    const rawStage = String(item.stage || 'university').trim().toLowerCase();
    const stage = VALID_TRACK_STAGES.has(rawStage) ? rawStage : 'university';
    seenIds.add(id);
    const rec = { id, name: itemName, stage, scope: itemScope, custom: true };
    if (itemNote) rec.note = itemNote;
    if (itemOptional) rec.optional = true;
    normalized.push(rec);
    rawReqs.set(id, Array.isArray(item.requires) ? item.requires.map(r => String(r).trim()).filter(Boolean) : []);
  });

  if (errors.length || normalized.length === 0) {
    if (!errors.length) errors.push('No valid trees remained in "trees".');
    return { valid: false, errors, warnings, track: null };
  }

  // Validate and sanitize `requires` (drop unknown IDs, self-links, and cycles).
  const idSet = new Set(normalized.map(t => t.id));
  const adj = new Map(normalized.map(t => [t.id, []]));
  let unknownReq = 0, selfReq = 0, cycleReq = 0;

  function reaches(from, target, visited = new Set()) {
    if (from === target) return true;
    if (visited.has(from)) return false;
    visited.add(from);
    for (const prev of (adj.get(from) || [])) {
      if (reaches(prev, target, visited)) return true;
    }
    return false;
  }

  for (const t of normalized) {
    const cleanReqs = [];
    for (const r of (rawReqs.get(t.id) || [])) {
      if (!idSet.has(r)) { unknownReq++; continue; }
      if (r === t.id) { selfReq++; continue; }
      if (cleanReqs.includes(r)) continue;
      if (reaches(r, t.id)) { cycleReq++; continue; }
      cleanReqs.push(r);
      adj.get(t.id).push(r);
    }
    if (cleanReqs.length) t.requires = cleanReqs;
  }
  if (unknownReq) warnings.push(`${unknownReq} unknown prerequisite${unknownReq > 1 ? 's' : ''}`);
  if (selfReq) warnings.push(`${selfReq} self-link${selfReq > 1 ? 's' : ''}`);
  if (cycleReq) warnings.push(`${cycleReq} cyclic link${cycleReq > 1 ? 's' : ''}`);

  const track = {
    kind: 'track',
    name,
    tagline: String(raw.tagline || '').trim().slice(0, 240) || `${normalized.length} learning trees`,
    description: String(raw.description || '').trim().slice(0, 1200) || name,
    language: String(raw.language || '').trim().slice(0, 100),
    savedAt: typeof raw.savedAt === 'number' ? raw.savedAt : Date.now(),
    trees: normalized,
  };
  const background = String(raw.background || '').trim().slice(0, 1500);
  if (background) track.background = background;
  if (typeof raw.targetId === 'string' && raw.targetId.trim()) track.targetId = raw.targetId.trim().slice(0, 120);
  return { valid: true, errors: [], warnings, track };
}

function buildTrackFixPrompt(errors) {
  return `The study track JSON you returned could not be loaded:\n${errors.map(e => `- ${e}`).join('\n')}\n\nPlease fix these issues and return ONLY the corrected downloadable .json file (valid JSON with "kind": "track", "name", and "trees").`;
}

/* ── Materialize a stored track into Explorer's mini-collection shape ── */
function materializeCustomTrack(trackId, rawTrack) {
  if (!rawTrack || !Array.isArray(rawTrack.trees)) return null;
  const hasCatalog = typeof mathItems !== 'undefined';
  const leafList = [];
  const leafMap = new Map();
  const treeNotes = new Map();
  const optionalSet = new Set();
  const explicitReqs = new Map();
  const catalogIds = [];

  for (const item of rawTrack.trees) {
    if (!item || !item.id) continue;
    if (item.note) treeNotes.set(item.id, item.note);
    if (item.optional) optionalSet.add(item.id);
    explicitReqs.set(item.id, Array.isArray(item.requires) ? item.requires : []);

    const catLeaf = hasCatalog ? mathItems.get(item.id) : null;
    if (catLeaf && !catLeaf.children) {
      catalogIds.push(catLeaf.id);
      const copy = {
        ...catLeaf,
        _trackId: trackId,
        _trackNote: item.note || '',
        _trackOptional: !!item.optional,
        _isCustomTree: false,
      };
      leafList.push(copy);
      leafMap.set(copy.id, copy);
    } else if (item.name) {
      const stage = VALID_TRACK_STAGES.has(item.stage) ? item.stage : 'university';
      const customLeaf = {
        id: item.id,
        name: item.name,
        stage,
        scope: item.scope || '',
        difficulty: TRACK_STAGE_BASE[stage] || 5,
        family: 0,
        branch: { id: trackId, name: rawTrack.name, family: 0 },
        ancestors: [],
        path: [rawTrack.name, item.name],
        recommendedPreparation: [],
        leadsInto: [],
        _trackId: trackId,
        _trackNote: item.note || '',
        _trackOptional: !!item.optional,
        _isCustomTree: true,
      };
      customLeaf.ancestors = [customLeaf.branch, customLeaf];
      leafList.push(customLeaf);
      leafMap.set(customLeaf.id, customLeaf);
    }
  }
  if (!leafList.length) return null;

  // Build merged prerequisite map: induced catalog edges + explicit requires (acyclic).
  const prereqMap = new Map(leafList.map(l => [l.id, []]));
  const catalogParentsFn = (typeof inducedParentsOf === 'function' && catalogIds.length)
    ? inducedParentsOf(catalogIds)
    : () => [];

  function reachesInTrack(from, target, visited = new Set()) {
    if (from === target) return true;
    if (visited.has(from)) return false;
    visited.add(from);
    for (const p of (prereqMap.get(from) || [])) {
      if (reachesInTrack(p, target, visited)) return true;
    }
    return false;
  }

  for (const leaf of leafList) {
    const candidates = [
      ...(leaf._isCustomTree ? [] : catalogParentsFn(leaf.id)),
      ...(explicitReqs.get(leaf.id) || []),
    ];
    for (const p of candidates) {
      if (!leafMap.has(p) || p === leaf.id) continue;
      if (prereqMap.get(leaf.id).includes(p)) continue;
      if (reachesInTrack(p, leaf.id)) continue;
      prereqMap.get(leaf.id).push(p);
    }
  }

  // Assign custom leaf recommendedPreparation, leadsInto, and 1-10 difficulty within stage.
  const depthMemo = new Map();
  const trackDepth = id => {
    if (depthMemo.has(id)) return depthMemo.get(id);
    const ps = prereqMap.get(id) || [];
    const d = ps.length ? 1 + Math.max(...ps.map(trackDepth)) : 0;
    depthMemo.set(id, d);
    return d;
  };
  for (const leaf of leafList) {
    if (leaf._isCustomTree) {
      leaf.recommendedPreparation = [...(prereqMap.get(leaf.id) || [])];
      const base = TRACK_STAGE_BASE[leaf.stage] || 5;
      leaf.difficulty = Math.min(10, base + (trackDepth(leaf.id) > 0 ? 1 : 0));
    }
  }
  for (const leaf of leafList) {
    for (const p of (prereqMap.get(leaf.id) || [])) {
      const parentLeaf = leafMap.get(p);
      if (parentLeaf && parentLeaf._isCustomTree && !parentLeaf.leadsInto.includes(leaf.id)) {
        parentLeaf.leadsInto.push(leaf.id);
      }
    }
  }

  const customCount = leafList.filter(l => l._isCustomTree).length;
  return {
    id: trackId,
    name: rawTrack.name,
    tagline: rawTrack.tagline || `${leafList.length} learning trees`,
    description: rawTrack.description || rawTrack.name,
    background: rawTrack.background || '',
    language: rawTrack.language || '',
    art: ['◈', '✦', '→', '◎'],
    keywords: [rawTrack.name, rawTrack.tagline || '', rawTrack.description || ''].filter(Boolean),
    leaves: leafList,
    leafMap,
    leafSet: new Set(leafList.map(l => l.id)),
    count: leafList.length,
    customCount,
    savedAt: rawTrack.savedAt || 0,
    isCustom: true,
    treeNotes,
    optionalSet,
    prereqMap,
    raw: rawTrack,
  };
}

function getCustomTrackMinis() {
  return Object.entries(tracksCache)
    .sort((a, b) => (b[1]?.savedAt || 0) - (a[1]?.savedAt || 0))
    .map(([id, raw]) => materializeCustomTrack(id, raw))
    .filter(Boolean);
}

function getCustomTrackMini(id) {
  if (!id || !Object.hasOwn(tracksCache, id)) return null;
  return materializeCustomTrack(id, tracksCache[id]);
}

/* ── Source switching & persistence ── */
async function refreshTracksFromSource() {
  if (state.tutorialActive) return;
  const gen = ++tracksLoadGen;
  if (state.accountUser) {
    const uid = state.accountUser.uid;
    tracksSource = 'cloud';
    tracksReady = false;
    if (typeof window.cloud?.getTracks !== 'function') {
      tracksCache = {};
      tracksReady = true;
      notifyTracksChanged();
      return;
    }
    try {
      const data = await window.cloud.getTracks(uid);
      if (gen !== tracksLoadGen || state.accountUser?.uid !== uid || state.tutorialActive) return;
      tracksCache = data && typeof data === 'object' ? data : {};
      // Seed local guest tracks into a brand-new account with no cloud tracks yet.
      if (Object.keys(tracksCache).length === 0) {
        const local = readLocalTracks();
        if (Object.keys(local).length > 0) {
          if (typeof window.cloud.updateTracks === 'function') {
            await window.cloud.updateTracks(uid, JSON.parse(JSON.stringify(local)));
            if (gen !== tracksLoadGen || state.accountUser?.uid !== uid) return;
            tracksCache = local;
          }
        }
      }
      tracksReady = true;
      notifyTracksChanged();
    } catch (e) {
      if (gen !== tracksLoadGen || state.accountUser?.uid !== uid) return;
      console.error('Could not load cloud tracks:', e);
      tracksReady = false;
    }
  } else {
    tracksSource = 'local';
    tracksCache = readLocalTracks();
    tracksReady = true;
    notifyTracksChanged();
  }
}

async function persistTrackEntry(id, trackOrNull) {
  if (state.tutorialActive) return true;
  if (tracksSource === 'cloud' && state.accountUser) {
    if (!tracksReady) {
      showToast("Couldn't reach your saved study tracks — check your connection and try again.");
      return false;
    }
    const uid = state.accountUser.uid;
    try {
      if (trackOrNull === null) {
        if (typeof window.cloud?.removeTrack === 'function') await window.cloud.removeTrack(uid, id);
      } else {
        if (typeof window.cloud?.setTrack === 'function') {
          await window.cloud.setTrack(uid, id, JSON.parse(JSON.stringify(trackOrNull)));
        }
      }
      return true;
    } catch (e) {
      console.error('Cloud track save failed:', e);
      showToast("Couldn't save your study track — check your connection and try again.");
      return false;
    }
  }
  return writeLocalTracks(tracksCache);
}

async function saveCustomTrack(track, existingId = null) {
  const id = existingId || genTrackId();
  const prev = Object.hasOwn(tracksCache, id) ? tracksCache[id] : null;
  const entry = { ...track, savedAt: Date.now() };
  tracksCache[id] = entry;
  if (!(await persistTrackEntry(id, entry))) {
    if (prev) tracksCache[id] = prev; else delete tracksCache[id];
    return null;
  }
  notifyTracksChanged();
  return id;
}

async function renameCustomTrack(id) {
  const cur = tracksCache[id];
  if (!cur) return false;
  const rawName = await appPrompt({
    title: t('Rename study track'),
    message: t('Rename study track:'),
    defaultValue: cur.name,
    confirmLabel: t('Rename'),
  });
  const nextName = (rawName || '').trim();
  if (!nextName || nextName === cur.name) return false;
  if (tracksCache[id] !== cur) return false;
  const before = cur.name;
  cur.name = nextName.slice(0, 200);
  if (!(await persistTrackEntry(id, cur))) {
    cur.name = before;
    return false;
  }
  notifyTracksChanged();
  return true;
}

async function deleteCustomTrack(id, event = null) {
  const cur = tracksCache[id];
  if (!cur) return false;
  const ok = await appConfirm({
    title: t('Delete study track'),
    message: t('Delete study track "{name}"? Saved trees in My Trees stay intact.', { name: cur.name }),
    confirmLabel: t('Delete'),
    danger: true,
    shiftBypass: true,
    event,
  });
  if (!ok) return false;
  if (tracksCache[id] !== cur) return false;
  delete tracksCache[id];
  if (!(await persistTrackEntry(id, null))) {
    tracksCache[id] = cur;
    return false;
  }
  if (isShiftBypassActive(event)) showToast(t('Deleted study track "{name}".', { name: cur.name }), 2500);
  notifyTracksChanged();
  return true;
}

function exportCustomTrack(id) {
  const cur = tracksCache[id];
  if (!cur) return;
  const payload = {
    kind: 'track',
    name: cur.name,
    tagline: cur.tagline || '',
    description: cur.description || '',
    ...(cur.background ? { background: cur.background } : {}),
    ...(cur.language ? { language: cur.language } : {}),
    trees: cur.trees,
  };
  const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  const base = typeof slugify === 'function' ? slugify(cur.name) : 'study-track';
  a.href = url;
  a.download = `${base}-track.json`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/* ── Track Designer modal controller + universal smart import ── */
let trackModalTargetId = null;
let trackModalReturnTo = null;
let _pendingTrackErrors = [];

function clearTrackImportFeedback() {
  _pendingTrackErrors = [];
  const box = document.getElementById('track-import-feedback');
  if (box) box.classList.add('hidden');
  const list = document.getElementById('track-import-errors');
  if (list) list.replaceChildren();
}

function showTrackImportErrors(errors) {
  _pendingTrackErrors = errors;
  const box = document.getElementById('track-import-feedback');
  const list = document.getElementById('track-import-errors');
  if (!box || !list) return;
  list.replaceChildren(...errors.map(msg => {
    const li = document.createElement('li');
    li.textContent = msg;
    return li;
  }));
  box.classList.remove('hidden');
}

function updateTrackPromptPreview() {
  const goalInput = document.getElementById('track-goal-input');
  const langInput = document.getElementById('track-language-input');
  const box = document.getElementById('track-prompt-box');
  const copyBtn = document.getElementById('btn-copy-track-prompt');
  if (!goalInput || !box) return;
  const goal = goalInput.value.trim();
  const lang = langInput ? langInput.value.trim() : '';
  box.value = goal
    ? buildTrackPrompt(goal, lang, trackModalTargetId)
    : t('Describe your learning goal above to generate the prompt.');
  if (copyBtn) copyBtn.disabled = !goal;
  if (typeof resetCopyButton === 'function') resetCopyButton('btn-copy-track-prompt');
}

function setTrackMode(mode) {
  const isGoal = mode !== 'file';
  document.getElementById('track-mode-tab-goal')?.classList.toggle('active', isGoal);
  document.getElementById('track-mode-tab-file')?.classList.toggle('active', !isGoal);
  document.getElementById('track-mode-goal-panel')?.classList.toggle('hidden', !isGoal);
  document.getElementById('track-mode-file-panel')?.classList.toggle('hidden', isGoal);
  const fileBox = document.getElementById('track-file-prompt-box');
  if (!isGoal && fileBox) fileBox.value = buildTrackPromptFromFile();
}

function openTrackModal({ targetId = null, returnTo = null } = {}) {
  trackModalTargetId = (targetId && typeof mathItems !== 'undefined' && mathItems.has(targetId) && !mathItems.get(targetId).children)
    ? targetId
    : null;
  trackModalReturnTo = returnTo;
  clearTrackImportFeedback();

  const targetBanner = document.getElementById('track-target-banner');
  const targetDesc = document.getElementById('track-target-description');
  const goalInput = document.getElementById('track-goal-input');
  const langInput = document.getElementById('track-language-input');
  const pasteBox = document.getElementById('track-json-paste');
  const loadBtn = document.getElementById('btn-load-pasted-track');

  if (pasteBox) pasteBox.value = '';
  if (loadBtn) loadBtn.disabled = true;
  if (langInput && !langInput.value.trim() && typeof uiLanguage === 'string' && uiLanguage === 'es') {
    langInput.value = 'Español';
  }
  const goalDetails = document.getElementById('track-prompt-details');
  if (goalDetails) goalDetails.open = false;
  const fileDetails = document.getElementById('track-file-prompt-details');
  if (fileDetails) fileDetails.open = false;
  const manualDetails = document.getElementById('track-json-manual');
  if (manualDetails) manualDetails.open = false;

  if (trackModalTargetId && targetBanner && targetDesc && goalInput) {
    const target = mathItems.get(trackModalTargetId);
    const label = typeof mathName === 'function' ? mathName(target) : target.name;
    goalInput.value = label;
    targetDesc.textContent = typeof mathScope === 'function' ? mathScope(target) : target.scope;
    targetBanner.classList.remove('hidden');
  } else if (targetBanner) {
    targetBanner.classList.add('hidden');
    if (goalInput) goalInput.value = '';
  }

  setTrackMode('goal');
  updateTrackPromptPreview();
  document.getElementById('track-modal-backdrop')?.classList.add('open');
}

function closeTrackModal() {
  document.getElementById('track-modal-backdrop')?.classList.remove('open');
  clearTrackImportFeedback();
}

async function importTrackJSONObject(obj, { openExplorer = true } = {}) {
  const res = validateAndNormalizeTrack(obj);
  if (!res.valid) return res;
  if (trackModalTargetId && !res.track.targetId) res.track.targetId = trackModalTargetId;
  const savedId = await saveCustomTrack(res.track);
  if (!savedId) return { valid: false, errors: ["Couldn't save your study track."], warnings: [], track: null };
  closeTrackModal();
  if (typeof closeTreeModal === 'function') closeTreeModal();
  if (openExplorer && typeof openMathAtlas === 'function') {
    openMathAtlas({ target: savedId, returnTo: trackModalReturnTo });
  }
  const warnNote = res.warnings.length ? ` (${res.warnings.join('; ')} ignored)` : '';
  showToast(t('Saved study track "{name}"{note}.', { name: res.track.name, note: warnNote }), 4000);
  return { ...res, id: savedId };
}

async function importTrackJSONText(raw) {
  let obj;
  if (typeof extractTreeJSON === 'function') {
    const parsed = extractTreeJSON(raw);
    if (!parsed.ok) {
      showTrackImportErrors([parsed.error]);
      return false;
    }
    obj = parsed.obj;
  } else {
    const cleaned = String(raw || '').replace(/^\uFEFF/, '').trim();
    if (!cleaned) { showTrackImportErrors(['No JSON found.']); return false; }
    try { obj = JSON.parse(cleaned); }
    catch {
      showTrackImportErrors(['That text is not valid JSON.']);
      return false;
    }
  }

  // Loose safeguard universal routing: if the AI returned a single tree JSON instead of a track, load it cleanly!
  if (Array.isArray(obj?.nodes)) {
    clearTrackImportFeedback();
    if (typeof preserveCurrentTreeBeforeReplace === 'function') preserveCurrentTreeBeforeReplace();
    if (loadFromJSON(obj)) {
      closeTrackModal();
      showToast(t('Loaded single tree "{name}".', { name: obj.topic || t('Untitled tree') }), 3500);
      return true;
    }
    return false;
  }

  const res = await importTrackJSONObject(obj, { openExplorer: true });
  if (!res.valid) {
    showTrackImportErrors(res.errors);
    return false;
  }
  return true;
}

document.getElementById('track-modal-close')?.addEventListener('click', closeTrackModal);
document.getElementById('track-modal-backdrop')?.addEventListener('click', e => {
  if (e.target === document.getElementById('track-modal-backdrop')) closeTrackModal();
});
document.getElementById('track-mode-tab-goal')?.addEventListener('click', () => setTrackMode('goal'));
document.getElementById('track-mode-tab-file')?.addEventListener('click', () => setTrackMode('file'));
document.getElementById('track-goal-input')?.addEventListener('input', updateTrackPromptPreview);
document.getElementById('track-language-input')?.addEventListener('input', updateTrackPromptPreview);
document.getElementById('btn-copy-track-prompt')?.addEventListener('click', () => {
  if (typeof copyFromTextarea === 'function') copyFromTextarea('track-prompt-box', 'btn-copy-track-prompt');
});
document.getElementById('btn-copy-track-file-prompt')?.addEventListener('click', () => {
  const box = document.getElementById('track-file-prompt-box');
  if (box) box.value = buildTrackPromptFromFile();
  if (typeof copyFromTextarea === 'function') copyFromTextarea('track-file-prompt-box', 'btn-copy-track-file-prompt');
});
document.getElementById('btn-paste-track-json')?.addEventListener('click', async () => {
  if (!navigator.clipboard?.readText) {
    const manual = document.getElementById('track-json-manual');
    if (manual) manual.open = true;
    document.getElementById('track-json-paste')?.focus();
    showToast("Couldn't read clipboard automatically — paste the JSON below.");
    return;
  }
  try {
    const text = await navigator.clipboard.readText();
    if (!String(text || '').trim()) {
      showToast("Your clipboard is empty. Copy the AI's finished track JSON first.");
      return;
    }
    await importTrackJSONText(text);
  } catch {
    const manual = document.getElementById('track-json-manual');
    if (manual) manual.open = true;
    document.getElementById('track-json-paste')?.focus();
    showToast("Couldn't read clipboard automatically — paste the JSON below.");
  }
});
document.getElementById('track-json-input')?.addEventListener('change', e => {
  const file = e.target.files?.[0];
  if (file) {
    const reader = new FileReader();
    reader.onload = ev => { void importTrackJSONText(ev.target.result); };
    reader.onerror = () => showToast(`Couldn't read "${file.name}".`);
    reader.readAsText(file);
  }
  e.target.value = '';
});
document.getElementById('track-json-paste')?.addEventListener('input', e => {
  const btn = document.getElementById('btn-load-pasted-track');
  if (btn) btn.disabled = !e.target.value.trim();
});
document.getElementById('btn-load-pasted-track')?.addEventListener('click', () => {
  void importTrackJSONText(document.getElementById('track-json-paste')?.value || '');
});
document.getElementById('btn-copy-track-fix')?.addEventListener('click', () => {
  if (!_pendingTrackErrors.length) return;
  const msg = buildTrackFixPrompt(_pendingTrackErrors);
  if (navigator.clipboard?.writeText) {
    navigator.clipboard.writeText(msg).then(() => showToast('Copied fix prompt.', 2500)).catch(() => {});
  }
});
document.getElementById('empty-new-track-btn')?.addEventListener('click', () => { openTrackModal(); });
document.getElementById('track-back-to-atlas')?.addEventListener('click', () => {
  const target = trackModalTargetId;
  const ret = trackModalReturnTo;
  closeTrackModal();
  if (typeof openMathAtlas === 'function') openMathAtlas({ target, returnTo: ret });
});

onEscape(105, () => {
  if (!document.getElementById('track-modal-backdrop')?.classList.contains('open')) return false;
  closeTrackModal();
  return true;
});

window.addEventListener('storage', e => {
  if (e.key === TRACKS_KEY && !state.accountUser && !state.tutorialActive) void refreshTracksFromSource();
});

refreshTracksFromSource();
