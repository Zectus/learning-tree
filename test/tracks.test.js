const test = require('node:test');
const assert = require('node:assert/strict');
const { loadApp } = require('./harness');

const el = (app, id) => app.document.getElementById(id);
const tick = () => new Promise(resolve => setTimeout(resolve, 0));

test('validateAndNormalizeTrack handles hybrid catalog + custom trees, shorthand IDs, and repairs graph issues', () => {
  const app = loadApp();
  try {
    const res = app.ev(`validateAndNormalizeTrack({
      kind: 'track',
      name: 'Applied Fourier & Quantum Bridge',
      tagline: 'Bridge from calculus to PDEs and quantum signals',
      description: 'Mixes catalog math trees with a custom physics-flavored tree.',
      trees: [
        'math_classical_fourier_series_and_transforms',
        { id: 'math_classical_fourier_series_and_transforms', note: 'duplicate should be dropped' },
        { id: 'math_classical_linear_partial_differential_equations', note: 'Heat and wave equations', optional: true, requires: ['math_classical_fourier_series_and_transforms', 'nonexistent_id', 'math_classical_linear_partial_differential_equations'] },
        { id: 'custom_quantum_fourier_lab', name: 'Quantum Wavepackets Lab', stage: 'advanced', scope: 'Wavepackets, dispersion, and uncertainty bounds.', requires: ['math_classical_fourier_series_and_transforms', 'custom_quantum_fourier_lab'] },
        { id: 'custom_cycle_check', name: 'Spectral Applications', stage: 'graduate', scope: 'Follow-up applications.', requires: ['custom_quantum_fourier_lab'] }
      ]
    })`);

    assert.equal(res.valid, true);
    assert.equal(res.track.kind, 'track');
    assert.equal(res.track.trees.length, 4);
    assert.equal(res.track.trees[0].id, 'math_classical_fourier_series_and_transforms');
    assert.equal(res.track.trees[1].optional, true);
    assert.equal(res.track.trees[2].custom, true);
    assert.equal(res.track.trees[2].stage, 'advanced');
    assert.deepEqual(Array.from(res.track.trees[2].requires), ['math_classical_fourier_series_and_transforms']);
    assert.ok(res.warnings.some(w => /duplicate/.test(w)));
    assert.ok(res.warnings.some(w => /unknown prerequisite/.test(w)));
    assert.ok(res.warnings.some(w => /self-link/.test(w)));

    // Cyclic requires between two custom trees breaks the back-edge cleanly without failing.
    const cyclic = app.ev(`validateAndNormalizeTrack({
      kind: 'track',
      name: 'Cycle test',
      trees: [
        { id: 'custom_a', name: 'A', stage: 'university', scope: 'Scope A', requires: ['custom_b'] },
        { id: 'custom_b', name: 'B', stage: 'university', scope: 'Scope B', requires: ['custom_a'] }
      ]
    })`);
    assert.equal(cyclic.valid, true);
    assert.ok(cyclic.warnings.some(w => /cyclic/.test(w)));

    // Unknown catalog ID without custom name+scope is rejected with a clear typo error and fix prompt.
    const typo = app.ev(`validateAndNormalizeTrack({
      kind: 'track',
      name: 'Typo Track',
      trees: ['math_not_a_real_id']
    })`);
    assert.equal(typo.valid, false);
    assert.match(typo.errors[0], /Unknown catalog tree ID "math_not_a_real_id"/);
    const fixPrompt = app.ev(`buildTrackFixPrompt(${JSON.stringify(typo.errors)})`);
    assert.match(fixPrompt, /math_not_a_real_id/);
    assert.match(fixPrompt, /"kind": "track"/);
  } finally { app.dom.window.close(); }
});

test('custom hybrid study tracks persist, render in Explorer with DAG edges and notes, and build custom drafts back into My Trees', async () => {
  const app = loadApp();
  try {
    const imported = await app.ev(`importTrackJSONObject({
      kind: 'track',
      name: 'Fourier to Quantum Signals',
      tagline: 'Bridging calculus + QM into rigorous Fourier analysis',
      description: 'Starts with classical Fourier transforms, adds a custom signal bridge, and connects to PDEs.',
      background: 'Comfortable with multivariable calculus and QM Dirac notation; needs formal rigor around inner products and convergence.',
      trees: [
        { id: 'math_classical_fourier_series_and_transforms', note: 'Formalizes the transforms you already use mechanically.' },
        { id: 'math_classical_linear_partial_differential_equations', note: 'Applies Fourier methods to heat and wave equations.', optional: true },
        { id: 'custom_qm_fourier_bridge', name: 'Momentum Space & Wavepackets', stage: 'university', scope: 'Gaussian wavepackets, Plancherel in physics notation, and dispersion.', note: 'Connects directly to your QM background.', requires: ['math_classical_fourier_series_and_transforms'] }
      ]
    })`);
    assert.equal(imported.valid, true);
    assert.ok(imported.id);

    // Persisted in localStorage and immediately opened in Explorer.
    const stored = JSON.parse(app.window.localStorage.getItem('tree-tracks'));
    assert.equal(stored[imported.id].name, 'Fourier to Quantum Signals');
    assert.equal(el(app, 'explorer-backdrop').classList.contains('open'), true);
    assert.equal(app.ev('mathAtlas.miniId'), imported.id);
    assert.equal(el(app, 'explorer-detail-title').textContent, 'Fourier to Quantum Signals');

    // Rail shows My study tracks + New study track button + the saved track.
    assert.ok(el(app, 'explorer-rail').querySelector('#explorer-rail-new-track'));
    assert.ok(el(app, 'explorer-rail').querySelector(`[data-mini-id="${imported.id}"]`));

    // Hybrid DAG renders all 3 trees and edges (induced catalog edge + explicit custom edge).
    assert.equal(el(app, 'explorer-nodes').querySelectorAll('.explorer-node').length, 3);
    assert.ok(el(app, 'explorer-edges').querySelector('[data-from="math_classical_fourier_series_and_transforms"][data-to="math_classical_linear_partial_differential_equations"]'));
    assert.ok(el(app, 'explorer-edges').querySelector('[data-from="math_classical_fourier_series_and_transforms"][data-to="custom_qm_fourier_bridge"]'));
    assert.ok(el(app, 'explorer-nodes').querySelector('[data-math-id="math_classical_linear_partial_differential_equations"] .explorer-node-optional'));

    // Clicking the custom tree shows its detail, track note, custom badge, and prerequisite neighbor.
    el(app, 'explorer-nodes').querySelector('[data-math-id="custom_qm_fourier_bridge"]').click();
    assert.equal(el(app, 'explorer-detail-title').textContent, 'Momentum Space & Wavepackets');
    assert.match(el(app, 'explorer-detail').textContent, /Connects directly to your QM background/);
    assert.ok(el(app, 'explorer-detail').querySelector('.explorer-custom-badge'));
    assert.ok(el(app, 'explorer-nodes').querySelector('.explorer-preparation [data-math-id="math_classical_fourier_series_and_transforms"]'));

    // Switching to Full path on the custom tree traces through the catalog tree's ancestors too.
    el(app, 'explorer-mode-path').click();
    assert.equal(app.ev('mathAtlas.mode'), 'path');
    assert.ok(el(app, 'explorer-nodes').querySelector('[data-math-id="custom_qm_fourier_bridge"]'));
    assert.ok(el(app, 'explorer-nodes').querySelector('[data-math-id="math_classical_fourier_series_and_transforms"]'));
    assert.ok(el(app, 'explorer-nodes').querySelectorAll('.explorer-node').length > 2);

    // Clicking Build tree on a tree from a Study Track defaults to "Use track calibration"
    // (no repeat calibration Q&A!), displays the track's calibrated background, and embeds it in the prompt.
    el(app, 'explorer-tree-action').click();
    await tick();
    assert.equal(el(app, 'tree-modal-backdrop').classList.contains('open'), true);
    assert.equal(el(app, 'tree-topic-input').value, 'Momentum Space & Wavepackets');
    assert.equal(el(app, 'tree-collection-mode-calibrated').textContent, 'Use track calibration');
    assert.equal(el(app, 'tree-collection-mode-fixed').textContent, 'Re-calibrate for this tree');
    assert.equal(el(app, 'tree-collection-mode-calibrated').classList.contains('active'), true);
    assert.equal(el(app, 'tree-track-context').classList.contains('hidden'), false);
    assert.match(el(app, 'tree-track-context').textContent, /QM Dirac notation/);
    assert.match(el(app, 'tree-prompt-box').value, /STUDY TRACK TREE SCOPE/);
    assert.match(el(app, 'tree-prompt-box').value, /STUDY TRACK CALIBRATION HANDOFF \(DO NOT RE-CALIBRATE\)/);
    assert.match(el(app, 'tree-prompt-box').value, /QM Dirac notation/);
    assert.match(el(app, 'tree-prompt-box').value, /Connects directly to your QM background/);
    assert.match(el(app, 'tree-prompt-box').value, /Classical Fourier Series and Transforms/);
    assert.doesNotMatch(el(app, 'tree-prompt-box').value, /CALIBRATE THE STARTING KNOWLEDGE/);
    assert.match(el(app, 'tree-prompt-box').value, /"collectionId": "custom_qm_fourier_bridge"/);

    // Switching to "Re-calibrate for this tree" re-enables calibration checkpoints while keeping track context.
    el(app, 'tree-collection-mode-fixed').click();
    assert.equal(el(app, 'tree-collection-mode-fixed').classList.contains('active'), true);
    assert.match(el(app, 'tree-prompt-box').value, /CALIBRATE THE STARTING KNOWLEDGE/);
    assert.match(el(app, 'tree-prompt-box').value, /Prior study track calibration/);
    el(app, 'tree-collection-mode-calibrated').click();

    // Importing the AI-built tree JSON links back to the saved custom draft in My Trees.
    el(app, 'tree-json-paste').value = JSON.stringify({
      topic: 'Momentum Space & Wavepackets',
      collectionId: 'custom_qm_fourier_bridge',
      nodes: [
        { id: 'gauss', label: 'Gaussian Wavepackets', explanation: 'Transform of a Gaussian.' },
        { id: 'disp', label: 'Dispersion', explanation: 'Phase vs group velocity.', requires: ['gauss'] }
      ]
    });
    el(app, 'btn-load-pasted-tree').disabled = false;
    el(app, 'btn-load-pasted-tree').click();
    await tick();
    assert.equal(app.ev('state.collectionId'), 'custom_qm_fourier_bridge');
    assert.equal(app.ev('state.nodes.size'), 2);
    const libEntries = Object.values(app.ev('libraryCache'));
    const savedCustom = libEntries.find(e => e.data?.collectionId === 'custom_qm_fourier_bridge');
    assert.ok(savedCustom);
    assert.equal(savedCustom.data.nodes.length, 2);

    // Track IS the folder: My Trees keeps only the 1 tree actually started/built,
    // and shows the study track in its compact Study tracks folder row (clicking opens the track DAG).
    assert.equal(app.ev('Object.keys(libraryCache).length'), 1);
    assert.equal(el(app, 'explorer-mini-add-all'), null);
    await app.ev('openLibraryModal()');
    assert.equal(el(app, 'library-tracks-section').classList.contains('hidden'), false);
    const folderCard = el(app, 'library-tracks-row').querySelector(`[data-library-track-id="${imported.id}"]`);
    assert.ok(folderCard);
    assert.match(folderCard.textContent, /Fourier to Quantum Signals/);
    assert.match(folderCard.textContent, /1\/3 started/);
    folderCard.click();
    assert.equal(el(app, 'library-modal-backdrop').classList.contains('open'), false);
    assert.equal(el(app, 'explorer-backdrop').classList.contains('open'), true);
    assert.equal(app.ev('mathAtlas.miniId'), imported.id);

    app.ev('showMathCollections()');
    assert.ok(el(app, 'explorer-user-tracks-grid').querySelector(`[data-mini-id="${imported.id}"]`));

    // Search finds both the custom track and its custom tree.
    el(app, 'explorer-search').value = 'Wavepackets';
    el(app, 'explorer-search').dispatchEvent(new app.window.Event('input'));
    assert.ok(el(app, 'explorer-results').querySelector('[data-math-id="custom_qm_fourier_bridge"]'));

    // Deleting the track removes it from storage without deleting saved trees in My Trees.
    app.ev(`openMathAtlas({ target: '${imported.id}' })`);
    el(app, 'explorer-track-delete').click();
    await tick();
    assert.equal(el(app, 'app-dialog-backdrop').classList.contains('open'), true);
    app.submitDialog(true);
    await tick();
    assert.equal(app.ev('getCustomTrackMinis().length'), 0);
    assert.equal(app.ev('Object.keys(libraryCache).length'), 1);
  } finally { app.dom.window.close(); }
});

test('Plan my path here builds a rich catalog-contextualized track prompt, Copy prompt works, and loose safeguards route seamlessly', async () => {
  const app = loadApp();
  const copied = [];
  Object.defineProperty(app.window.navigator, 'clipboard', {
    value: { writeText: async text => { copied.push(text); } },
    configurable: true,
  });
  try {
    // Seed a private saved tree in My Trees and verify it does NOT leak into track prompts
    app.ev(`
      libraryCache = {
        c1: { name: 'Private Scratch Tree', savedAt: 100, data: { topic: 'Private Scratch Tree', nodes: [{ id: 'a', label: 'A' }] } }
      };
      libraryReady = true;
    `);

    // 1. Open Fourier Transforms and Convolution in Explorer -> click "Plan my path here"
    app.ev("openMathAtlas({ target: 'math_fourier_transforms_and_convolution' })");
    const planBtn = el(app, 'explorer-plan-path');
    assert.ok(planBtn);
    planBtn.click();
    assert.equal(el(app, 'explorer-backdrop').classList.contains('open'), false);
    assert.equal(el(app, 'track-modal-backdrop').classList.contains('open'), true);
    assert.equal(el(app, 'track-target-banner').classList.contains('hidden'), false);
    assert.equal(el(app, 'track-goal-input').value, 'Fourier Transforms and Convolution');

    const targetedPrompt = el(app, 'track-prompt-box').value;
    assert.match(targetedPrompt, /TARGET TREE IN THE MATHEMATICS COLLECTION/);
    assert.match(targetedPrompt, /Subject path: Mathematics > Calculus and Analysis > Fourier Analysis > Fourier Transforms and Convolution/);
    assert.match(targetedPrompt, /DIRECT RECOMMENDED PREPARATION/);
    assert.match(targetedPrompt, /NEARBY ALTERNATIVES IN "Fourier Analysis"/);
    assert.match(targetedPrompt, /PREREQUISITE LADDER BY STAGE/);
    assert.doesNotMatch(targetedPrompt, /Private Scratch Tree|EXISTING TREES IN THIS APP/);
    assert.match(targetedPrompt, /math_fourier_transforms_and_convolution/);
    assert.match(targetedPrompt, /math_fourier_series_and_convergence/);
    assert.match(targetedPrompt, /math_classical_fourier_series_and_transforms/);
    // No leftover single-tree wording inside the Study Track prompt
    assert.doesNotMatch(targetedPrompt, /node briefs|once the tree is built/i);
    // Loose safeguard (Track -> Single Tree) is present in both Goal and File track prompts
    assert.match(targetedPrompt, /SCOPE CHECK \(STUDY TRACK VS\. SINGLE TREE/);
    assert.match(app.ev('buildTrackPromptFromFile()'), /SCOPE CHECK \(STUDY TRACK VS\. SINGLE TREE/);

    // Copy prompt button works in both Goal and File tabs
    el(app, 'btn-copy-track-prompt').click();
    await tick();
    assert.equal(copied.length, 1);
    assert.equal(copied[0], targetedPrompt);
    assert.equal(el(app, 'btn-copy-track-prompt').textContent, 'Copied ✓');

    el(app, 'track-mode-tab-file').click();
    el(app, 'btn-copy-track-file-prompt').click();
    await tick();
    assert.equal(copied.length, 2);
    assert.match(copied[1], /AVAILABLE MATHEMATICS CATALOG TREES/);
    assert.equal(el(app, 'btn-copy-track-file-prompt').textContent, 'Copied ✓');

    // Typing an exact math catalog tree name without targetId auto-enriches the prompt with full collection context + downstream unlocks
    const autoEnriched = app.ev("buildTrackPrompt('Classical Fourier Series and Transforms', 'English')");
    assert.match(autoEnriched, /TARGET TREE IN THE MATHEMATICS COLLECTION/);
    assert.match(autoEnriched, /IMMEDIATE NEXT STEPS THIS TREE UNLOCKS/);
    assert.match(autoEnriched, /math_classical_linear_partial_differential_equations/);

    // CSP allows gstatic.com in connect-src so DevTools Firebase source maps do not trigger console errors
    const csp = app.document.querySelector('meta[http-equiv="Content-Security-Policy"]')?.getAttribute('content') || '';
    const connectSrc = csp.match(/connect-src[^;]+/)?.[0] || '';
    assert.match(connectSrc, /https:\/\/www\.gstatic\.com/);

    // 2. Loose safeguard (Tree -> Track) is present in free-form and file single-tree prompts, and NOT in fixed collection builds
    assert.match(app.ev("buildTreePrompt('Quantum Computing', 'English')"), /SCOPE CHECK \(SINGLE TREE VS\. STUDY TRACK/);
    assert.match(app.ev('buildTreePromptFromFile()'), /SCOPE CHECK \(SINGLE TREE VS\. STUDY TRACK/);

    // 3. Universal smart import: pasting a single tree JSON into the Track modal loads it directly onto the canvas!
    el(app, 'track-json-paste').value = JSON.stringify({
      topic: 'Classical Fourier Crash Course',
      nodes: [
        { id: 'series', label: 'Fourier Series', explanation: 'Periodic decomposition.' },
        { id: 'transform', label: 'Fourier Transform', explanation: 'Continuous limit.', requires: ['series'] }
      ]
    });
    el(app, 'btn-load-pasted-track').disabled = false;
    el(app, 'btn-load-pasted-track').click();
    await tick();
    assert.equal(el(app, 'track-modal-backdrop').classList.contains('open'), false);
    assert.equal(app.ev('state.topic'), 'Classical Fourier Crash Course');
    assert.equal(app.ev('state.nodes.size'), 2);

    // 4. Universal smart import (reverse direction): pasting a kind:"track" JSON into the New Tree modal saves & opens it in Explorer!
    app.ev('openTreeModal()');
    el(app, 'tree-json-paste').value = JSON.stringify({
      kind: 'track',
      name: 'Routed From New Tree Modal',
      tagline: 'AI upgraded a broad topic into a 2-tree track',
      description: 'Two catalog trees.',
      trees: [
        { id: 'math_classical_fourier_series_and_transforms', note: 'Start here.' },
        { id: 'math_classical_linear_partial_differential_equations', note: 'Apply to PDEs.' }
      ]
    });
    el(app, 'btn-load-pasted-tree').disabled = false;
    el(app, 'btn-load-pasted-tree').click();
    await tick();
    assert.equal(el(app, 'tree-modal-backdrop').classList.contains('open'), false);
    assert.equal(el(app, 'explorer-backdrop').classList.contains('open'), true);
    assert.equal(el(app, 'explorer-detail-title').textContent, 'Routed From New Tree Modal');
    assert.equal(app.ev('getCustomTrackMinis().length'), 1);
  } finally { app.dom.window.close(); }
});

test('signed-in tracks sync via window.cloud and seed local tracks into an empty account', async () => {
  const cloudTracks = {};
  const app = loadApp();
  app.window.cloud = {
    getTracks: async () => ({ ...cloudTracks }),
    setTrack: async (_uid, id, data) => { cloudTracks[id] = data; },
    removeTrack: async (_uid, id) => { delete cloudTracks[id]; },
    updateTracks: async (_uid, map) => { Object.assign(cloudTracks, map); },
  };
  try {
    // Save one track while signed out.
    const localRes = await app.ev(`importTrackJSONObject({
      kind: 'track',
      name: 'Local Track Before Sign In',
      trees: ['math_complex_numbers', 'math_applied_complex_variables_and_residues']
    }, { openExplorer: false })`);
    assert.equal(localRes.valid, true);

    // Sign in -> fresh cloud account gets seeded with the local track.
    app.ev(`state.accountUser = { uid: 'u1', email: 'a@b.com' }`);
    await app.ev('refreshTracksFromSource()');
    assert.equal(Object.keys(cloudTracks).length, 1);
    assert.equal(cloudTracks[localRes.id].name, 'Local Track Before Sign In');

    // Creating a second track while signed in writes to cloud.
    const cloudRes = await app.ev(`importTrackJSONObject({
      kind: 'track',
      name: 'Cloud Track',
      trees: [{ id: 'custom_ml_math', name: 'ML Optimization', stage: 'advanced', scope: 'Convexity and SGD.' }]
    }, { openExplorer: false })`);
    assert.equal(cloudRes.valid, true);
    assert.equal(cloudTracks[cloudRes.id].name, 'Cloud Track');

    // Deleting removes from cloud.
    const delP = app.ev(`deleteCustomTrack('${cloudRes.id}')`);
    await tick();
    app.submitDialog(true);
    await delP;
    assert.equal(Object.hasOwn(cloudTracks, cloudRes.id), false);
  } finally { app.dom.window.close(); }
});

test('ids from a shared track file are text, never markup', async () => {
  const app = loadApp();
  try {
    app.window.__track = { kind: 'track', name: 'Shared', trees: [
      { id: 'x"><b id="injected">hi</b><i a="', name: 'First', scope: 'S' },
      { id: 'y', name: 'Second', scope: 'S', requires: ['x"><b id="injected">hi</b><i a="'] },
    ] };
    await app.ev('importTrackJSONObject(__track, { openExplorer: true })');
    await new Promise(resolve => setTimeout(resolve, 20));
    app.ev("document.querySelector('#explorer-nodes .explorer-node').click()");
    app.document.getElementById('explorer-search').value = 'first';
    app.ev('searchMathCollection(); openLibraryModal()');
    assert.equal(app.document.getElementById('injected'), null);
    assert.equal(app.ev("[...document.querySelectorAll('#explorer-nodes .explorer-node')].some(n => n.dataset.mathId.startsWith('x\"'))"), true, 'the card still works under its odd id');
  } finally { app.dom.window.close(); }
});

test('only the exact CDN files the app uses may run', () => {
  const fs = require('node:fs'), path = require('node:path');
  const root = path.join(__dirname, '..');
  const scriptSrc = fs.readFileSync(path.join(root, 'index.html'), 'utf8').match(/script-src ([^;]+)/)[1].split(' ');
  assert.equal(scriptSrc.some(src => /^https:\/\/cdn\.[^/]+\/?$/.test(src)), false, 'a whole public CDN would let anyone host a script there');
  const tools = fs.readFileSync(path.join(root, 'js/learn/tools.js'), 'utf8');
  for (const [, url] of tools.matchAll(/_(?:JS|URL)\s*=\s*'(https:[^']+)'/g)) {
    assert.ok(scriptSrc.some(src => (src.endsWith('/') ? url.startsWith(src) : url === src)), url);
  }
});
