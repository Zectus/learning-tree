const test = require('node:test');
const assert = require('node:assert/strict');
const {loadApp} = require('./harness');
const el = (app,id) => app.document.getElementById(id);
const tick = () => new Promise(resolve => setTimeout(resolve,0));
const integration = 'math_integration_techniques';

test('the complete math hierarchy has unique IDs, bounded scopes, monotonic 1-10 difficulty, and navigable branch sub-trees', () => {
  const app=loadApp();
  try {
    assert.equal(app.ev('MATH_COLLECTION.count'),149);
    assert.equal(app.ev('[...mathItems.values()].filter(n=>!n.children).every(n=>!!n.scope && !!MATH_STAGES[n.stage] && n.difficulty>=1 && n.difficulty<=10)'),true);
    assert.equal(app.ev('MATH_COLLECTION.leaves.every(l=>l.recommendedPreparation.every(p=>mathItems.get(p).difficulty<=l.difficulty))'),true);
    assert.equal(app.ev('mathItems.size'),app.ev('(function count(n){return 1+(n.children||[]).reduce((s,c)=>s+count(c),0)})(MATH_COLLECTION)'));
    app.ev('openMathAtlas()');
    assert.equal(el(app,'explorer-rail').querySelectorAll('.explorer-branch-btn').length,10);
    el(app,'explorer-rail').querySelector('[data-math-id="math_calculus_and_analysis"]').click();
    assert.equal(el(app,'explorer-detail-title').textContent,'Calculus and Analysis');
    assert.equal(el(app,'explorer-nodes').querySelectorAll('.explorer-node').length,31);
    assert.equal(el(app,'explorer-nodes').querySelector(`[data-math-id="${integration}"]`).querySelectorAll('.explorer-bars i.on').length,5);
    assert.ok(el(app,'explorer-edges').querySelectorAll('.explorer-edge').length > 20);
    el(app,'explorer-nodes').querySelector(`[data-math-id="${integration}"]`).click();
    assert.equal(el(app,'explorer-detail-title').textContent,'Integration Techniques');
    assert.equal(app.ev('mathAtlas.mode'),'neighbors');
    el(app,'explorer-back-branch').click();
    assert.equal(app.ev('mathAtlas.selectedId'),null);
    assert.equal(el(app,'explorer-detail-title').textContent,'Calculus and Analysis');
  } finally {app.dom.window.close();}
});

test('local neighborhood shows solid same-branch and dashed cross-branch prerequisites and unlocks, plus full path', () => {
  const app=loadApp();
  try {
    app.ev("openMathAtlas({target:'math_complex_numbers'})");
    assert.equal(app.ev('mathAtlas.mode'),'neighbors');
    assert.ok(el(app,'explorer-nodes').querySelector('.explorer-node-selected[data-math-id="math_complex_numbers"]'));
    // Trigonometric Functions is a cross-branch prep (Geometry and Topology -> Algebra and Functions), so it must be dashed
    const extPrep=el(app,'explorer-nodes').querySelector('.explorer-preparation [data-math-id="math_trigonometric_functions"]');
    assert.ok(extPrep);
    assert.ok(extPrep.classList.contains('explorer-node-external'));
    assert.ok(el(app,'explorer-edges').querySelector('.explorer-edge-external[data-from="math_trigonometric_functions"][data-to="math_complex_numbers"]'));
    // Determinants and Eigenstructure is a same-branch unlock (Algebra and Functions), so it must be solid
    const sameUnlock=el(app,'explorer-nodes').querySelector('.explorer-unlocks [data-math-id="math_determinants_and_eigenstructure"]');
    assert.ok(sameUnlock);
    assert.equal(sameUnlock.classList.contains('explorer-node-external'),false);
    // Complex Differentiation is a cross-branch unlock (Calculus and Analysis), so it must be dashed
    const extUnlock=el(app,'explorer-nodes').querySelector('.explorer-unlocks [data-math-id="math_complex_differentiation"]');
    assert.ok(extUnlock);
    assert.ok(extUnlock.classList.contains('explorer-node-external'));
    // Toggle Full path to inspect transitive ancestors with cross-branch ancestors dashed
    el(app,'explorer-mode-path').click();
    assert.equal(app.ev('mathAtlas.mode'),'path');
    assert.ok(el(app,'explorer-nodes').querySelectorAll('.explorer-node').length > 5);
    assert.ok(el(app,'explorer-nodes').querySelector('.explorer-node-external[data-math-id="math_trigonometric_functions"]'));
    // Clicking a cross-branch node walks there and updates the active branch in the rail
    el(app,'explorer-mode-neighbors').click();
    el(app,'explorer-nodes').querySelector('[data-math-id="math_trigonometric_functions"]').click();
    assert.equal(app.ev('mathAtlas.selectedId'),'math_trigonometric_functions');
    assert.equal(app.ev('mathAtlas.branchId'),'math_geometry_and_topology');
    assert.equal(el(app,'explorer-rail').querySelector('[data-math-id="math_geometry_and_topology"]').getAttribute('aria-current'),'true');
  } finally {app.dom.window.close();}
});

test('search uses scope and hierarchy, supports keyboard selection, and respects stage filters', () => {
  const app=loadApp();
  try {
    app.ev('openMathAtlas()');
    el(app,'explorer-search').value='partial fractions';
    el(app,'explorer-search').dispatchEvent(new app.window.Event('input'));
    assert.equal(el(app,'explorer-results').querySelectorAll('button').length,1);
    app.press('Enter',el(app,'explorer-search'));
    assert.equal(el(app,'explorer-detail-title').textContent,'Integration Techniques');
    assert.match(el(app,'explorer-detail').textContent,/substitution/i);
    assert.match(app.window.location.hash,/math_integration_techniques/);
    el(app,'explorer-search').value='integration';
    el(app,'explorer-stage').value='graduate';
    el(app,'explorer-stage').dispatchEvent(new app.window.Event('change'));
    assert.equal(el(app,'explorer-results').querySelector(`[data-math-id="${integration}"]`),null);
    assert.ok(el(app,'explorer-results').querySelector('[data-math-id="math_lebesgue_integration"]'));
  } finally {app.dom.window.close();}
});

test('adding a scope persists once, leaves the active tree intact, and reopens as a scoped builder', async () => {
  const app=loadApp();
  try {
    app.ev('loadFromJSON({topic:"Existing",nodes:[{id:"a",label:"Keep me"}]})');
    const before=app.ev('JSON.stringify(buildTreeJSON(true))');
    const id=await app.ev(`addMathTreeToLibrary('${integration}')`);
    assert.ok(id);
    assert.equal(await app.ev(`addMathTreeToLibrary('${integration}')`),id);
    assert.equal(app.ev('Object.keys(libraryCache).length'),1);
    assert.equal(app.ev('JSON.stringify(buildTreeJSON(true))'),before);
    const stored=JSON.parse(app.window.localStorage.getItem('tree-library'));
    assert.equal(stored[id].data.collectionId,integration);
    assert.deepEqual(stored[id].data.nodes,[]);
    await app.ev('refreshLibraryFromSource()');
    app.window.__id=id;
    app.ev('openLibraryEntry(__id)');
    assert.equal(el(app,'tree-topic-input').value,'Integration Techniques');
    // Default collection build mode calibrates to the learner's background while preserving collection scope & collectionId
    assert.equal(el(app,'tree-collection-mode-calibrated').classList.contains('active'),true);
    assert.match(el(app,'tree-prompt-box').value,/MATHEMATICS COLLECTION SCOPE/);
    assert.match(el(app,'tree-prompt-box').value,/partial fractions/);
    assert.match(el(app,'tree-prompt-box').value,/CALIBRATE THE STARTING KNOWLEDGE/);
    assert.match(el(app,'tree-prompt-box').value,/fold those 1–3 bridge nodes/);
    assert.match(el(app,'tree-prompt-box').value,/"collectionId": "math_integration_techniques"/);
    // Switching to Exact collection scope restores the fixed non-calibrated bounded-block prompt
    el(app,'tree-collection-mode-fixed').click();
    assert.equal(el(app,'tree-collection-mode-fixed').classList.contains('active'),true);
    assert.match(el(app,'tree-prompt-box').value,/state them explicitly in the relevant root teaching briefs/);
    assert.doesNotMatch(el(app,'tree-prompt-box').value,/calibrat|wait for learner answers/i);
    assert.match(el(app,'tree-prompt-box').value,/"collectionId": "math_integration_techniques"/);
    assert.equal(app.ev('JSON.stringify(buildTreeJSON(true))'),before);
    app.ev('closeTreeModal(); openTreeModal()');
    assert.doesNotMatch(el(app,'tree-prompt-box').value,/MATHEMATICS COLLECTION SCOPE/);
    assert.match(app.ev("buildTreePrompt('Optics', 'English')"),/CALIBRATE THE STARTING KNOWLEDGE/);
    assert.match(app.ev('buildTreePromptFromFile()'),/CALIBRATE THE PERSON/);
  } finally {app.dom.window.close();}
});

test('a generated structure replaces its scope draft and preserves collection identity on export and reopening', async () => {
  const app=loadApp();
  try {
    const id=await app.ev(`addMathTreeToLibrary('${integration}')`);
    app.window.__id=id;
    app.ev(`openLibraryEntry(__id); loadFromJSON({topic:'Integration Techniques',nodes:[{id:'a',label:'An imported topic'}]}); closeTreeModal()`);
    await tick();
    assert.equal(app.ev('state.libraryId'),id);
    assert.equal(app.ev('state.collectionId'),integration);
    assert.equal(app.ev('buildTreeJSON(true).collectionId'),integration);
    assert.equal(app.ev('libraryCache[__id].data.nodes.length'),1);
    app.ev('clearMap(); openLibraryEntry(__id)');
    assert.equal(app.ev('state.collectionId'),integration);
    assert.equal(app.ev('state.nodes.size'),1);
    app.ev('openMathAtlas({target:state.collectionId})');
    assert.equal(el(app,'explorer-tree-action').textContent,'Open tree');
    el(app,'explorer-tree-action').click();
    assert.equal(app.ev('state.libraryId'),id);
    assert.equal(el(app,'explorer-backdrop').classList.contains('open'),false);
  } finally {app.dom.window.close();}
});

test('clicking Build tree on an unsaved scope saves it and opens the tree designer in one click', async () => {
  const app=loadApp();
  try {
    app.ev(`openMathAtlas({target:'${integration}'})`);
    assert.equal(el(app,'explorer-tree-action').textContent,'Build tree');
    assert.equal(el(app,'explorer-tree-save').textContent,'Add to my trees');
    el(app,'explorer-tree-action').click();
    await tick();
    assert.equal(el(app,'explorer-backdrop').classList.contains('open'),false);
    assert.equal(el(app,'tree-topic-input').value,'Integration Techniques');
    assert.equal(app.ev('Object.keys(libraryCache).length'),1);
  } finally {app.dom.window.close();}
});

test('unrelated imports never inherit a selected collection draft', async () => {
  const app=loadApp();
  try {
    const id=await app.ev(`addMathTreeToLibrary('${integration}')`);
    app.window.__id=id;
    app.ev(`openLibraryEntry(__id); loadFromJSON({topic:'Other',nodes:[{id:'a',label:'Other'}]}); closeTreeModal()`);
    assert.equal(app.ev('state.collectionId'),null);
    assert.equal(app.ev('state.libraryId'),null);
    assert.equal(app.ev('libraryCache[__id].data.nodes.length'),0);
    assert.equal(app.ev('loadFromJSON({nodes:[]})'),false);
  } finally {app.dom.window.close();}
});

test('failed persistence rolls back a scope and does not claim it was added', async () => {
  const app=loadApp();
  try {
    app.ev('writeLocalLibrary=()=>false');
    assert.equal(await app.ev(`addMathTreeToLibrary('${integration}')`),null);
    assert.equal(app.ev('Object.keys(libraryCache).length'),0);
    assert.equal(app.ev('mathAtlas.busy'),false);
    assert.equal(app.toasts().some(message=>message.includes('Added')),false);
  } finally {app.dom.window.close();}
});

test('collection drafts use account storage and cannot leak into another source during a save', async () => {
  const app=loadApp();
  try {
    app.ev(`state.accountUser={uid:'first'}; librarySource='cloud'; libraryReady=true;
      window.cloud={setLibrary:async(uid,data)=>{window.savedUid=uid;window.savedCollection=Object.values(data)[0].data.collectionId}}`);
    await app.ev(`addMathTreeToLibrary('${integration}')`);
    assert.equal(app.window.savedUid,'first');
    assert.equal(app.window.savedCollection,integration);
    assert.equal(app.window.localStorage.getItem('tree-library'),null);
    app.ev(`libraryCache={}; window.cloud.setLibrary=()=>new Promise(resolve=>window.finishMathSave=resolve)`);
    const pending=app.ev(`addMathTreeToLibrary('${integration}')`);
    await tick();
    app.ev(`state.accountUser=null; librarySource='local'; libraryCache={}; window.finishMathSave()`);
    assert.equal(await pending,null);
    assert.equal(app.ev('Object.keys(libraryCache).length'),0);
  } finally {app.dom.window.close();}
});

test('the tutorial restores the active collection identity', () => {
  const app=loadApp();
  try {
    app.ev(`loadFromJSON({topic:'Integration Techniques',collectionId:'${integration}',nodes:[{id:'a',label:'Existing'}]})`);
    el(app,'menu-tutorial').click();
    el(app,'tutorial-skip').click();
    assert.equal(app.ev('state.collectionId'),integration);
    assert.equal(app.ev('buildTreeJSON(true).collectionId'),integration);
  } finally {app.dom.window.close();}
});

test('returning to My Trees and reopening preserves atlas selection and mode', async () => {
  const app=loadApp();
  try {
    await app.ev('openLibraryModal()');
    el(app,'btn-explore-trees').click();
    app.ev(`focusMathItem('${integration}')`);
    el(app,'explorer-mode-path').click();
    app.press('Escape');
    await tick();
    assert.ok(el(app,'library-modal-backdrop').classList.contains('open'));
    assert.equal(app.window.location.hash,'');
    el(app,'btn-explore-trees').click();
    assert.equal(app.ev('mathAtlas.selectedId'),integration);
    assert.equal(app.ev('mathAtlas.mode'),'path');
  } finally {app.dom.window.close();}
});

test('Explore trees localizes branches, cards, paths, scopes, search, and tree building cleanly in Spanish', async () => {
  const app=loadApp();
  try {
    // Every node in MATH_COLLECTION has a Spanish name, and every leaf has a Spanish scope
    assert.equal(app.ev('[...mathItems.values()].every(n => !!MATH_COLLECTION_ES[n.id]?.name && (n.children || !!MATH_COLLECTION_ES[n.id]?.scope))'), true);

    app.ev(`openMathAtlas({target:'${integration}'}); setUILanguage('es',false)`);
    assert.equal(el(app,'explorer-title').textContent,'Explorar árboles');
    assert.equal(el(app,'explorer-tree-action').textContent,'Crear el árbol');
    assert.equal(el(app,'explorer-tree-save').textContent,'Añadir a mis árboles');
    assert.match(el(app,'explorer-detail').textContent,/5\/10 · Base universitaria/);
    assert.equal(el(app,'explorer-detail-title').textContent,'Técnicas de integración');
    assert.match(el(app,'explorer-detail').querySelector('.explorer-detail-path').textContent,/Matemáticas › Cálculo y análisis/);
    assert.match(el(app,'explorer-detail').textContent,/fracciones parciales/i);
    assert.equal(el(app,'explorer-rail').querySelector('[data-math-id="math_calculus_and_analysis"] .explorer-branch-name').textContent,'Cálculo y análisis');
    assert.equal(el(app,'explorer-back-branch').textContent,'← Cálculo y análisis');

    // Spanish search finds subjects by Spanish name and scope (with or without accents), while English queries still work
    el(app,'explorer-search').value='fracciones parciales';
    el(app,'explorer-search').dispatchEvent(new app.window.Event('input'));
    assert.equal(el(app,'explorer-results').querySelectorAll('button').length,1);
    assert.equal(el(app,'explorer-results').querySelector('button').dataset.mathId,integration);
    assert.equal(el(app,'explorer-results').querySelector('button strong').textContent,'Técnicas de integración');

    el(app,'explorer-search').value='numeros complejos';
    el(app,'explorer-search').dispatchEvent(new app.window.Event('input'));
    assert.ok(el(app,'explorer-results').querySelector('[data-math-id="math_complex_numbers"]'));

    el(app,'explorer-search').value='partial fractions';
    el(app,'explorer-search').dispatchEvent(new app.window.Event('input'));
    assert.ok(el(app,'explorer-results').querySelector(`[data-math-id="${integration}"]`));

    // Building an unbuilt tree in Spanish prefills the Spanish topic & scope and accepts the Spanish JSON back
    const libId = await app.ev(`addMathTreeToLibrary('${integration}')`);
    assert.ok(libId);
    app.window.__libId = libId;
    app.ev('openLibraryEntry(__libId)');
    assert.equal(el(app,'tree-topic-input').value,'Técnicas de integración');
    assert.match(el(app,'tree-collection-description').textContent,/fracciones parciales/i);
    assert.match(el(app,'tree-prompt-box').value,/MATHEMATICS COLLECTION SCOPE/);
    assert.match(el(app,'tree-prompt-box').value,/"Técnicas de integración"/);
    assert.match(el(app,'tree-prompt-box').value,/"collectionId": "math_integration_techniques"/);
    app.ev(`loadFromJSON({topic:'Técnicas de integración',language:'Español',collectionId:'${integration}',nodes:[{id:'sustitucion',label:'Sustitución'}]}); closeTreeModal()`);
    await tick();
    assert.equal(app.ev('state.collectionId'),integration);
    assert.equal(app.ev('state.libraryId'),libId);
    assert.equal(app.ev('libraryCache[__libId].data.nodes.length'),1);
  } finally {app.dom.window.close();}
});

test('My Trees opens Mathematics directly by default, with Collections still reachable from the header', async () => {
  const app=loadApp();
  try {
    await app.ev('openLibraryModal()');
    assert.ok(el(app,'btn-explore-trees').closest('.modal-header-bar'));
    assert.equal(app.document.querySelector('.library-collection'),null);
    el(app,'btn-explore-trees').click();
    assert.equal(el(app,'explorer-collection-picker').hidden,true);
    assert.equal(el(app,'explorer-shell').classList.contains('explorer-picking'),false);
    el(app,'explorer-collections').click();
    assert.equal(el(app,'explorer-collection-picker').hidden,false);
    assert.ok(el(app,'explorer-shell').classList.contains('explorer-picking'));
    el(app,'explorer-open-math').click();
    assert.equal(el(app,'explorer-collection-picker').hidden,true);
    el(app,'explorer-collections').click();
    app.press('Escape');
    await tick();
    assert.ok(el(app,'library-modal-backdrop').classList.contains('open'));
  } finally {app.dom.window.close();}
});

test('all collection scopes have explicit preparation links to valid trees without cycles', () => {
  const app=loadApp();
  try {
    const trees=JSON.parse(app.ev('JSON.stringify([...mathItems.values()].filter(n=>!n.children).map(n=>({id:n.id,links:n.recommendedPreparation})))'));
    const index=new Map(trees.map(tree=>[tree.id,tree]));
    const visited=new Set(),path=new Set();
    function visit(tree) {
      assert.equal(path.has(tree.id),false,'Preparation cycle at '+tree.id);
      if (visited.has(tree.id)) return;
      assert.ok(Array.isArray(tree.links));
      assert.equal(new Set(tree.links).size,tree.links.length);
      path.add(tree.id);
      for (const id of tree.links) {
        assert.notEqual(id,tree.id);
        assert.ok(index.has(id),'Unknown preparation tree '+id);
        visit(index.get(id));
      }
      path.delete(tree.id); visited.add(tree.id);
    }
    trees.forEach(visit);
    assert.deepEqual(index.get('math_counting_and_quantity').links,[]);
    assert.deepEqual(index.get('math_shapes_and_spatial_relationships').links,[]);
  } finally {app.dom.window.close();}
});

test('preparation links navigate across subjects and stages without requiring completion', async () => {
  const app=loadApp();
  try {
    app.ev("loadFromJSON({topic:'Current',nodes:[{id:'a',label:'Keep this'}]}); mathAtlas.stage='graduate'; openMathAtlas({target:'math_banach_spaces_and_bounded_operators'})");
    const before=app.ev('JSON.stringify(buildTreeJSON(true))');
    assert.match(el(app,'explorer-detail').textContent,/Suggestions, not requirements/);
    el(app,'explorer-nodes').querySelector('.explorer-preparation [data-math-id="math_metric_spaces"]').click();
    assert.equal(el(app,'explorer-detail-title').textContent,'Metric Spaces');
    assert.equal(app.ev('mathAtlas.stage'),'');
    assert.equal(el(app,'explorer-stage').value,'');
    assert.equal(el(app,'explorer-tree-action').disabled,false);
    const id=await app.ev("addMathTreeToLibrary('math_metric_spaces')");
    assert.ok(id);
    assert.equal(app.ev('Object.keys(libraryCache).length'),1);
    assert.equal(app.ev('JSON.stringify(buildTreeJSON(true))'),before);
  } finally {app.dom.window.close();}
});

test('tree design includes optional preparation scopes without assuming mastery or adding hard dependencies', async () => {
  const app=loadApp();
  try {
    const id=await app.ev(`addMathTreeToLibrary('${integration}')`);
    app.window.__id=id;
    app.ev('openLibraryEntry(__id)');
    const prompt=el(app,'tree-prompt-box').value;
    assert.match(prompt,/RECOMMENDED PREPARATION \(OPTIONAL\)/);
    assert.match(prompt,/Definite Integrals and Antiderivatives \(University\) — Accumulation/);
    assert.match(prompt,/Do not assume the learner has completed them/);
    assert.match(prompt,/Do not add these collection links as mandatory learning-node dependencies/);
    assert.equal(app.ev('libraryCache[__id].data.nodes.length'),0);
  } finally {app.dom.window.close();}
});

test('starting trees describe the absence of preparation and localize recommendation labels', () => {
  const app=loadApp();
  try {
    app.ev("openMathAtlas({target:'math_counting_and_quantity'})");
    assert.match(el(app,'explorer-detail').textContent,/No preparation trees recommended. Start here./);
    assert.equal(el(app,'explorer-nodes').querySelectorAll('.explorer-preparation [data-math-id]').length,0);
    app.ev("setUILanguage('es',false)");
    assert.equal(el(app,'explorer-preparation-title').textContent,'Preparación recomendada');
    assert.match(el(app,'explorer-detail').textContent,/No se recomiendan árboles previos/);
  } finally {app.dom.window.close();}
});

test('selected mini-collection for PUCP 1st semester renders induced DAG, preserves context on node clicks, and is reachable from rail, picker, and search', () => {
  const app=loadApp();
  try {
    // Every mini-collection entry maps cleanly to valid unique leaf trees
    assert.equal(app.ev("mathMiniCollections.get('pucp_eng_sem1').count"),15);
    assert.equal(app.ev("mathMiniCollections.get('pucp_eng_sem1').leafSet.size"),15);

    // Rail displays the mini-collection above the 10 branches
    app.ev('openMathAtlas()');
    const railBtn=el(app,'explorer-rail').querySelector('.explorer-mini-btn[data-mini-id="pucp_eng_sem1"]');
    assert.ok(railBtn);
    railBtn.click();
    assert.equal(app.ev('mathAtlas.miniId'),'pucp_eng_sem1');
    assert.equal(railBtn.getAttribute('aria-current'),'false'); // rail was re-rendered
    assert.equal(el(app,'explorer-rail').querySelector('.explorer-mini-btn[data-mini-id="pucp_eng_sem1"]').getAttribute('aria-current'),'true');
    assert.equal(el(app,'explorer-detail-title').textContent,'PUCP Engineering · 1st Semester');
    assert.equal(el(app,'explorer-nodes').querySelectorAll('.explorer-node').length,15);
    assert.equal(el(app,'explorer-count').textContent,'15 learning trees');
    assert.match(app.window.location.hash,/explore=pucp_eng_sem1/);

    // Induced prerequisite DAG connects Linear Systems -> Determinants (bridging Vector Spaces) and Trig -> Complex Numbers
    assert.ok(el(app,'explorer-edges').querySelector('.explorer-edge[data-from="math_linear_systems_and_matrix_computation"][data-to="math_determinants_and_eigenstructure"]'));
    assert.ok(el(app,'explorer-edges').querySelector('.explorer-edge[data-from="math_trigonometric_functions"][data-to="math_complex_numbers"]'));

    // Clicking a tree inside the mini-collection keeps the mini-collection context and back button
    el(app,'explorer-nodes').querySelector('[data-math-id="math_complex_numbers"]').click();
    assert.equal(app.ev('mathAtlas.miniId'),'pucp_eng_sem1');
    assert.equal(app.ev('mathAtlas.selectedId'),'math_complex_numbers');
    assert.equal(el(app,'explorer-back-branch').dataset.miniId,'pucp_eng_sem1');
    assert.match(el(app,'explorer-back-branch').textContent,/PUCP Engineering · 1st Semester/);

    // Navigating to a neighbor outside the mini-collection exits mini-collection context into its home branch
    el(app,'explorer-nodes').querySelector('.explorer-unlocks [data-math-id="math_complex_differentiation"]').click();
    assert.equal(app.ev('mathAtlas.miniId'),null);
    assert.equal(app.ev('mathAtlas.branchId'),'math_calculus_and_analysis');
    assert.equal(el(app,'explorer-back-branch').dataset.mathId,'math_calculus_and_analysis');

    // Collections picker lists Mathematics + PUCP mini-collection card and opens it on click
    el(app,'explorer-collections').click();
    const miniCard=el(app,'explorer-mini-picker-grid').querySelector('[data-mini-id="pucp_eng_sem1"]');
    assert.ok(miniCard);
    assert.equal(el(app,'explorer-math-card-count').textContent,'149 learning trees');
    miniCard.click();
    assert.equal(el(app,'explorer-collection-picker').hidden,true);
    assert.equal(app.ev('mathAtlas.miniId'),'pucp_eng_sem1');

    // Search finds the mini-collection by keyword ("pucp") and opens it on Enter
    el(app,'explorer-rail').querySelector('[data-math-id="math_numbers_and_arithmetic"]').click();
    assert.equal(app.ev('mathAtlas.miniId'),null);
    el(app,'explorer-search').value='pucp';
    el(app,'explorer-search').dispatchEvent(new app.window.Event('input'));
    assert.ok(el(app,'explorer-results').querySelector('[data-mini-id="pucp_eng_sem1"]'));
    app.press('Enter',el(app,'explorer-search'));
    assert.equal(app.ev('mathAtlas.miniId'),'pucp_eng_sem1');

    // Spanish localization translates mini-collection chrome and descriptions cleanly
    app.ev("setUILanguage('es',false)");
    assert.equal(el(app,'explorer-detail-title').textContent,'Ingeniería PUCP · 1.er ciclo');
    assert.equal(el(app,'explorer-mini-add-all').textContent,'Añadir todos a Mis árboles');
    assert.equal(el(app,'explorer-count').textContent,'15 árboles de aprendizaje');
  } finally {app.dom.window.close();}
});

test('adding a selected mini-collection to My Trees saves all missing trees as built-in pointers once and rolls back on failure', async () => {
  const fs = require('node:fs');
  const path = require('node:path');
  const { ROOT } = require('./harness');
  const app=loadApp();
  try {
    const indexJson = fs.readFileSync(path.join(ROOT, 'catalog', 'index.json'), 'utf8');
    app.window.fetch = async url => {
      if (String(url).startsWith('catalog/index.json')) {
        return { ok: true, status: 200, text: async () => indexJson, json: async () => JSON.parse(indexJson) };
      }
      return { ok: false, status: 404, text: async () => '', json: async () => ({}) };
    };

    app.ev("openMathAtlas({target:'pucp_eng_sem1'})");
    await tick();
    // Pre-add one tree to confirm partial add only adds the remaining 14
    await app.ev("addMathTreeToLibrary('math_complex_numbers')");
    assert.equal(app.ev('Object.keys(libraryCache).length'),1);
    assert.equal(el(app,'explorer-mini-add-all').textContent,'Add remaining (14) to My Trees');

    // Rollback on storage failure leaves the existing single entry untouched
    app.ev('const __origWrite = writeLocalLibrary; writeLocalLibrary = () => false');
    const failed = await app.ev("addMiniCollectionToLibrary('pucp_eng_sem1')");
    assert.equal(failed.length,0);
    assert.equal(app.ev('Object.keys(libraryCache).length'),1);

    // Restore storage and click Add remaining (14) to My Trees
    app.ev('writeLocalLibrary = __origWrite');
    el(app,'explorer-mini-add-all').click();
    await tick();
    await tick();
    assert.equal(app.ev('Object.keys(libraryCache).length'),15);
    const stored = JSON.parse(app.window.localStorage.getItem('tree-library'));
    assert.equal(Object.keys(stored).length,15);
    assert.equal(Object.values(stored).every(e => !!e.builtinId && e.data.nodes === undefined),true);
    assert.equal(el(app,'explorer-mini-add-all'),null);
    assert.match(el(app,'explorer-detail').textContent,/✓ All in My Trees/);
    assert.ok(app.toasts().some(m => m.includes('Added 14 trees from "PUCP Engineering · 1st Semester" to My Trees.')));

    // Cloud bulk save uses updateLibraryEntries with only the newly added entries
    let cloudPayload = null;
    app.window.cloud = {
      updateLibraryEntries: async (uid, entries) => { cloudPayload = { uid, entries }; }
    };
    app.ev("state.accountUser={uid:'pucp_u1'}; librarySource='cloud'; libraryReady=true; libraryCache={}");
    const cloudAdded = await app.ev("addMiniCollectionToLibrary('pucp_eng_sem1')");
    assert.equal(cloudAdded.length,15);
    assert.equal(cloudPayload.uid,'pucp_u1');
    assert.equal(Object.keys(cloudPayload.entries).length,15);
  } finally {app.dom.window.close();}
});

test('explorer canvas uses the same pan, wheel-zoom, touch, fit, and spacious layout controls as the main tree', async () => {
  const app = loadApp();
  try {
    app.ev('openMathAtlas()');
    const canvas = el(app, 'explorer-canvas');
    const graph = el(app, 'explorer-graph');
    canvas.setPointerCapture = () => {};
    canvas.hasPointerCapture = () => false;
    canvas.getBoundingClientRect = () => ({ left: 0, top: 0, width: 1000, height: 600, right: 1000, bottom: 600 });

    // Opening a branch fits and centers the graph cleanly in the viewport
    el(app, 'explorer-rail').querySelector('[data-math-id="math_calculus_and_analysis"]').click();
    const fitScale = app.ev('explorerViewport.scale');
    assert.ok(fitScale > 0 && fitScale <= 1);
    assert.match(graph.style.transform, /translate\(.+\) scale\(.+\)/);

    // Spacious vertical spacing between cards in the same column
    const minRowGap = app.ev(`(() => {
      const byCol = new Map();
      explorerPositions.forEach(p => {
        if (!byCol.has(p.x)) byCol.set(p.x, []);
        byCol.get(p.x).push(p);
      });
      let minGap = Infinity;
      byCol.forEach(list => {
        list.sort((a, b) => a.y - b.y);
        for (let i = 1; i < list.length; i++) minGap = Math.min(minGap, list[i].y - (list[i - 1].y + list[i - 1].h));
      });
      return minGap;
    })()`);
    assert.ok(minRowGap >= Math.round(28 * app.ev('mathScale()')));

    // Wheel zoom matches main canvas zoom rate and clears will-change after settling
    app.ev('explorerViewport.x = 0; explorerViewport.y = 0; explorerViewport.scale = 1; applyExplorerTransform(false)');
    canvas.dispatchEvent(new app.window.WheelEvent('wheel', { deltaY: -100, clientX: 200, clientY: 100, cancelable: true, bubbles: true }));
    assert.ok(Math.abs(app.ev('explorerViewport.scale') - 1.07) < 1e-9);
    assert.equal(graph.style.willChange, 'transform');
    await new Promise(r => setTimeout(r, 160));
    assert.equal(graph.style.willChange, '');

    // Right-click does not pan; left-click and middle-click both pan
    const PointerEvt = app.window.PointerEvent || app.window.MouseEvent;
    canvas.dispatchEvent(new PointerEvt('pointerdown', { button: 2, clientX: 10, clientY: 10, bubbles: true }));
    assert.equal(app.ev('explorerDrag'), null);
    canvas.dispatchEvent(new PointerEvt('pointerdown', { button: 1, clientX: 10, clientY: 10, bubbles: true, cancelable: true }));
    assert.ok(app.ev('!!explorerDrag'));
    const startX = app.ev('explorerViewport.x');
    canvas.dispatchEvent(new PointerEvt('pointermove', { clientX: 70, clientY: 30, bubbles: true }));
    assert.equal(app.ev('explorerViewport.x'), startX + 60);
    canvas.dispatchEvent(new PointerEvt('pointerup', { bubbles: true }));
    assert.equal(app.ev('explorerDrag'), null);
    assert.equal(graph.style.willChange, '');

    // Stage filtering preserves the user's pan/zoom instead of yanking the viewport
    const beforeFilter = app.ev('JSON.stringify(explorerViewport)');
    el(app, 'explorer-stage').value = 'university';
    el(app, 'explorer-stage').dispatchEvent(new app.window.Event('change'));
    assert.equal(app.ev('JSON.stringify(explorerViewport)'), beforeFilter);
  } finally { app.dom.window.close(); }
});

test('medium-level bridges, re-staged subjects, Spanish localizations, and calibrated collection builds work across the math collection', async () => {
  const app = loadApp();
  try {
    // Every leaf has a Spanish name + scope in MATH_COLLECTION_ES
    assert.equal(app.ev('MATH_COLLECTION.leaves.every(l => !!MATH_COLLECTION_ES[l.id]?.name && !!MATH_COLLECTION_ES[l.id]?.scope)'), true);

    // 6 medium-level bridges sit at university/advanced with zero graduate recommended preparation
    const bridges = [
      ['math_classical_fourier_series_and_transforms', 'university'],
      ['math_applied_complex_variables_and_residues', 'university'],
      ['math_laplace_transforms_and_series_solutions', 'university'],
      ['math_function_spaces_and_orthogonal_expansions', 'advanced'],
      ['math_matrix_groups_and_symmetries', 'advanced'],
      ['math_calculus_of_variations', 'advanced'],
    ];
    for (const [id, stage] of bridges) {
      assert.equal(app.ev(`mathItems.get(${JSON.stringify(id)})?.stage`), stage, `Unexpected stage for ${id}`);
      assert.equal(app.ev(`mathItems.get(${JSON.stringify(id)}).recommendedPreparation.every(p => mathItems.get(p).stage !== 'graduate')`), true, `Bridge ${id} should not require graduate prep`);
    }

    // 6 previously graduate-only subjects with undergraduate prep now sit at advanced (Stage 7-8)
    for (const id of [
      'math_first_order_partial_differential_equations',
      'math_classical_linear_partial_differential_equations',
      'math_markov_chains_and_jump_processes',
      'math_likelihood_and_asymptotic_inference',
      'math_formal_theories_and_completeness',
      'math_computability',
    ]) {
      assert.equal(app.ev(`mathItems.get(${JSON.stringify(id)})?.stage`), 'advanced', `Expected advanced stage for ${id}`);
    }

    // Classical Linear PDEs connects to Classical Fourier (not graduate Hilbert-space Fourier)
    assert.equal(app.ev("mathItems.get('math_classical_linear_partial_differential_equations').recommendedPreparation.includes('math_classical_fourier_series_and_transforms')"), true);

    // Opening a graduate collection tree defaults to calibrated mode with stage-labeled prep and Spanish UI support
    app.ev("openMathTreeBuilder('math_fourier_transforms_and_convolution', null, 'explorer')");
    assert.equal(el(app, 'tree-collection-mode-calibrated').getAttribute('aria-checked'), 'true');
    assert.match(el(app, 'tree-prompt-box').value, /Signed Measures and Lᵖ Spaces \(Graduate\)/);
    assert.match(el(app, 'tree-prompt-box').value, /CALIBRATE THE STARTING KNOWLEDGE/);
    assert.match(el(app, 'tree-prompt-box').value, /accessible or classical treatment/);

    app.ev("setUILanguage('es', false)");
    assert.equal(el(app, 'tree-collection-mode-calibrated').textContent, 'Adaptar a mi base');
    assert.equal(el(app, 'tree-collection-mode-fixed').textContent, 'Alcance exacto de la colección');
  } finally { app.dom.window.close(); }
});
