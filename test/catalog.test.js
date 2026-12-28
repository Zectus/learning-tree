const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { loadApp, ROOT } = require('./harness');

const tick = () => new Promise(resolve => setTimeout(resolve, 0));

function installCatalogFetch(app) {
  const fetched = [];
  app.window.fetch = async url => {
    const clean = String(url).split('?')[0];
    fetched.push(clean);
    const full = path.join(ROOT, clean);
    if (!fs.existsSync(full)) return { ok: false, status: 404, text: async () => '', json: async () => ({}) };
    const text = fs.readFileSync(full, 'utf8');
    return { ok: true, status: 200, text: async () => text, json: async () => JSON.parse(text) };
  };
  return fetched;
}

test('built-in catalog loads lazily: 0 fetches on startup, tree.json on open, lesson .txt on click, pointer-only My Trees save, copy-on-write on edit', async () => {
  const app = loadApp();
  try {
    const fetched = installCatalogFetch(app);
    assert.deepEqual(fetched, []);

    const builtinId = 'math_banach_spaces_and_bounded_operators';

    // Opening Explore trees fetches only catalog/index.json; unbuilt subjects stay "Build tree"
    app.ev("openMathAtlas({ target: 'math_integration_techniques' })");
    await tick();
    assert.deepEqual(fetched, ['catalog/index.json']);
    assert.equal(app.document.getElementById('explorer-tree-action').textContent, 'Build tree');

    // Built-in subject shows "Open tree"
    app.ev(`focusMathItem('${builtinId}')`);
    assert.equal(app.document.getElementById('explorer-tree-action').textContent, 'Open tree');

    // Clicking Open tree fetches only tree.json (no lessons yet) and stamps lesson indicators only for built-in lessons
    app.document.getElementById('explorer-tree-action').click();
    await tick();
    assert.deepEqual(fetched, ['catalog/index.json', `catalog/${builtinId}/tree.json`]);
    assert.equal(app.ev('state.topic'), 'Banach Spaces and Bounded Operators');
    assert.equal(app.ev('state.builtinId'), builtinId);
    assert.equal(app.ev('state.nodes.size'), 20);
    assert.equal(app.document.querySelectorAll('.node-lesson-indicator').length, 2);

    // Clicking the built-in lesson node lazily fetches its single .txt file and opens the viewer
    app.ev('state.nodes.get(1).el.click()');
    await tick();
    assert.deepEqual(fetched, [
      'catalog/index.json',
      `catalog/${builtinId}/tree.json`,
      `catalog/${builtinId}/lessons/normed_spaces_and_equivalence.txt`,
    ]);
    assert.ok(app.document.getElementById('session-viewer').classList.contains('sv-open'));
    assert.equal(app.ev('viewer.total'), 7);
    app.ev('closeViewer()');

    // Clicking the second built-in root lesson lazily fetches baire_category_theorem.txt
    app.ev('state.nodes.get(2).el.click()');
    await tick();
    assert.equal(fetched[fetched.length - 1], `catalog/${builtinId}/lessons/baire_category_theorem.txt`);
    assert.ok(app.document.getElementById('session-viewer').classList.contains('sv-open'));
    assert.equal(app.ev('viewer.total'), 5);
    app.ev('closeViewer()');

    // Clicking an unlocked skeleton node without a built-in lesson opens the Learn modal
    app.ev('state.nodes.get(1).done = true; updateAllStatuses(); const sk = [...state.nodes.values()].find(n => !n._builtinLesson && !n._sessionTxt && nodeStatus(n.id) === "available"); sk.el.click();');
    assert.ok(app.document.getElementById('modal-backdrop').classList.contains('open'));
    app.ev('closeModal()');

    // Even after reading a built-in lesson, saving on page exit writes only a lightweight pointer (no nodes/lessons)
    app.window.dispatchEvent(new app.window.Event('pagehide'));
    const savedId = app.ev('state.libraryId');
    assert.ok(savedId);
    const stored = JSON.parse(app.window.localStorage.getItem('tree-library'));
    assert.equal(stored[savedId].builtinId, builtinId);
    assert.equal(stored[savedId].data.nodes, undefined);

    // My Trees renders the pointer entry with node count and Open action, and reopens it cleanly
    await app.ev('openLibraryModal()');
    assert.match(app.document.querySelector('.library-card .lc-meta').textContent, /20 nodes/);
    assert.equal(app.document.querySelector('.library-card .lc-open').textContent, 'Open');
    app.document.querySelector('.library-card .lc-open').click();
    await tick();
    assert.equal(app.ev('state.builtinId'), builtinId);
    assert.equal(app.ev('state.libraryId'), savedId);

    // Editing the built-in tree forks it into a full snapshot (copy-on-write) on save
    app.ev('doAddNode()');
    assert.equal(app.ev('isUnmodifiedBuiltinTree()'), false);
    app.window.dispatchEvent(new app.window.Event('pagehide'));
    const forked = JSON.parse(app.window.localStorage.getItem('tree-library'));
    assert.equal(forked[savedId].builtinId, undefined);
    assert.equal(forked[savedId].data.nodes.length, 21);
  } finally {
    app.dom.window.close();
  }
});

test('every entry in catalog/index.json matches its tree.json, collection item, signature, and DAG invariants', () => {
  const index = JSON.parse(fs.readFileSync(path.join(ROOT, 'catalog', 'index.json'), 'utf8'));
  const app = loadApp();
  try {
    const ids = Object.keys(index.trees);
    assert.ok(ids.length >= 16);
    for (const id of ids) {
      const meta = index.trees[id];
      assert.equal(meta.treeId, `builtin:${id}`, `Missing or mismatched treeId for ${id}`);
      const item = JSON.parse(app.ev(`JSON.stringify(mathItems.get(${JSON.stringify(id)}) ? { name: mathItems.get(${JSON.stringify(id)}).name, isLeaf: !mathItems.get(${JSON.stringify(id)}).children } : null)`));
      assert.ok(item && item.isLeaf, `Unknown or non-leaf collectionId: ${id}`);
      const treePath = path.join(ROOT, 'catalog', meta.dir || id, 'tree.json');
      assert.ok(fs.existsSync(treePath), `Missing tree.json for ${id}`);
      const tree = JSON.parse(fs.readFileSync(treePath, 'utf8'));
      assert.equal(tree.collectionId, id);
      assert.equal(tree.topic, item.name);
      assert.equal(tree.language, 'English');
      assert.equal(tree.nodes.length, meta.nodeCount);
      for (const n of tree.nodes) {
        assert.match(n.id, /^[a-z][a-z0-9_]*$/);
        assert.ok(n.label && n.label.trim());
        assert.ok(n.explanation && n.explanation.trim());
        assert.equal('done' in n, false);
        if ('requires' in n) assert.ok(Array.isArray(n.requires) && n.requires.length > 0);
        if ('optional' in n) assert.equal(n.optional, true);
      }
      app.window.__tree = tree;
      assert.equal(app.ev('loadFromJSON(__tree)'), true, `loadFromJSON failed for ${id}`);
      assert.equal(app.ev('state.nodes.size'), meta.nodeCount);
      assert.equal(app.ev('treeSignature()'), meta.signature, `Signature mismatch for ${id}`);
      const rawEdgeCount = tree.nodes.reduce((s, n) => s + (n.requires ? n.requires.length : 0), 0);
      const liveEdgeCount = app.ev('buildTreeJSON(false).nodes.reduce((s, n) => s + (n.requires ? n.requires.length : 0), 0)');
      assert.equal(liveEdgeCount, rawEdgeCount, `Dropped or redundant edge in ${id}`);
      for (const n of tree.nodes) {
        const hasEdge = (n.requires && n.requires.length > 0) || tree.nodes.some(m => (m.requires || []).includes(n.id));
        assert.ok(hasEdge, `Isolated node ${n.id} in ${id}`);
      }
      for (const slug of (meta.lessons || [])) {
        assert.ok(fs.existsSync(path.join(ROOT, 'catalog', meta.dir || id, 'lessons', `${slug}.txt`)), `Missing lesson ${slug} in ${id}`);
      }
      if (meta.locales && typeof meta.locales === 'object') {
        const expectedLang = { es: 'Español' };
        for (const [loc, locMeta] of Object.entries(meta.locales)) {
          const locTreePath = path.join(ROOT, 'catalog', meta.dir || id, `tree.${loc}.json`);
          assert.ok(fs.existsSync(locTreePath), `Missing tree.${loc}.json for ${id}`);
          const locTree = JSON.parse(fs.readFileSync(locTreePath, 'utf8'));
          assert.equal(locTree.collectionId, id);
          if (expectedLang[loc]) assert.equal(locTree.language, expectedLang[loc]);
          assert.ok(locTree.topic && locTree.topic.trim());
          assert.equal(locTree.nodes.length, meta.nodeCount);
          for (let i = 0; i < tree.nodes.length; i++) {
            const enNode = tree.nodes[i], locNode = locTree.nodes[i];
            assert.equal(locNode.id, enNode.id, `Node id mismatch in ${id} (${loc}) at index ${i}`);
            assert.deepEqual(locNode.requires || [], enNode.requires || [], `Edges mismatch for ${enNode.id} in ${id} (${loc})`);
            assert.equal(Boolean(locNode.optional), Boolean(enNode.optional), `Optional flag mismatch for ${enNode.id} in ${id} (${loc})`);
            assert.ok(locNode.label && locNode.label.trim());
            assert.ok(locNode.explanation && locNode.explanation.trim());
            assert.equal('done' in locNode, false);
          }
          app.window.__tree = locTree;
          assert.equal(app.ev('loadFromJSON(__tree)'), true, `loadFromJSON failed for ${id} (${loc})`);
          assert.equal(app.ev('state.nodes.size'), meta.nodeCount);
          assert.equal(app.ev('treeSignature()'), locMeta.signature, `Signature mismatch for ${id} (${loc})`);
          for (const slug of (locMeta.lessons || [])) {
            assert.ok(
              fs.existsSync(path.join(ROOT, 'catalog', meta.dir || id, 'lessons', loc, `${slug}.txt`)),
              `Missing localized lesson ${loc}/${slug} in ${id}`
            );
          }
        }
      }
    }
  } finally {
    app.dom.window.close();
  }
});

test('bilingual built-in catalog loads Spanish tree & lessons when UI is Spanish and falls back to English for English-only trees', async () => {
  const app = loadApp();
  try {
    const fetched = installCatalogFetch(app);
    app.ev("setUILanguage('es', false)");

    const bilingualId = 'math_logic_and_proof_methods';
    const openedEs = await app.ev(`openBuiltinTree('${bilingualId}')`);
    assert.equal(openedEs, true);
    assert.deepEqual(fetched, [
      'catalog/index.json',
      `catalog/${bilingualId}/tree.es.json`,
    ]);
    assert.equal(app.ev('state.language'), 'Español');
    assert.equal(app.ev('state.collectionId'), bilingualId);
    assert.equal(app.ev('state.builtinId'), bilingualId);
    assert.equal(app.ev('state.nodes.size'), 14);
    assert.equal(app.document.querySelectorAll('.node-lesson-indicator').length, 14);

    // Clicking the first node lazily fetches its Spanish lesson and opens the viewer
    app.ev('state.nodes.get(1).el.click()');
    await tick();
    assert.deepEqual(fetched, [
      'catalog/index.json',
      `catalog/${bilingualId}/tree.es.json`,
      `catalog/${bilingualId}/lessons/es/statements_and_propositional_connectives.txt`,
    ]);
    assert.ok(app.document.getElementById('session-viewer').classList.contains('sv-open'));
    assert.ok(app.ev('viewer.total') >= 3);
    app.ev('closeViewer()');

    // English-only tree falls back cleanly to English tree.json and lessons/<slug>.txt
    const enOnlyId = 'math_banach_spaces_and_bounded_operators';
    const openedEn = await app.ev(`openBuiltinTree('${enOnlyId}')`);
    assert.equal(openedEn, true);
    assert.equal(app.ev('state.language'), 'English');
    assert.equal(app.ev('state.collectionId'), enOnlyId);
    assert.equal(fetched[fetched.length - 1], `catalog/${enOnlyId}/tree.json`);
    app.ev('state.nodes.get(1).el.click()');
    await tick();
    assert.equal(fetched[fetched.length - 1], `catalog/${enOnlyId}/lessons/normed_spaces_and_equivalence.txt`);
  } finally {
    app.dom.window.close();
  }
});

test('bilingual built-in trees in My Trees and on the canvas swap languages automatically while preserving progress, answers, notes, and custom edits', async () => {
  const app = loadApp();
  try {
    const fetched = installCatalogFetch(app);
    const id = 'math_complex_numbers';

    // Add bilingual built-in tree to My Trees while in English
    const libId = await app.ev(`addMathTreeToLibrary('${id}')`);
    assert.ok(libId);
    await app.ev('openLibraryModal()');
    assert.equal(app.document.querySelector('.library-card .lc-name').textContent, 'Complex Numbers');
    assert.match(app.document.querySelector('.library-card .lc-meta').textContent, /12 nodes · English/);

    // Switching UI to Spanish updates My Trees card title and language automatically
    app.ev("setUILanguage('es', false)");
    assert.equal(app.document.querySelector('.library-card .lc-name').textContent, 'Números complejos');
    assert.match(app.document.querySelector('.library-card .lc-meta').textContent, /12 nodos · Español/);

    // Opening it from My Trees in Spanish loads the Spanish tree & lessons
    app.document.querySelector('.library-card .lc-open').click();
    await tick();
    await tick();
    assert.equal(app.ev('state.builtinId'), id);
    assert.equal(app.ev('state.builtinLocale'), 'es');
    assert.equal(app.ev('state.language'), 'Español');
    assert.equal(app.ev('state.nodes.get(1).label'), 'La unidad imaginaria y la aritmética compleja');

    // Open node 1 lesson in Spanish, answer Q1, write a note, and mark node 1 complete
    app.ev('state.nodes.get(1).el.click()');
    await tick();
    await tick();
    assert.ok(app.document.getElementById('session-viewer').classList.contains('sv-open'));
    assert.match(app.document.getElementById('sv-body').textContent, /Por qué los números reales no bastan/);
    app.document.querySelector('#sv-body .q-card[data-qn="1"] .q-opt').click();
    app.ev("state.nodes.get(1)._notes = 'Nota importante'; state.nodes.get(1).done = true; updateAllStatuses(); autoSaveProgress();");
    const savedAns = app.ev('state.nodes.get(1)._sessionAnswers[1]');
    assert.ok(savedAns);

    // Switch UI back to English while the tree AND lesson viewer are open:
    // both the tree nodes and the open lesson swap to English in place, keeping answers, notes, and completion!
    app.ev("setUILanguage('en', false)");
    await tick();
    await tick();
    assert.equal(app.ev('state.builtinLocale'), 'en');
    assert.equal(app.ev('state.language'), 'English');
    assert.equal(app.ev('state.nodes.get(1).label'), 'The Imaginary Unit and Complex Arithmetic');
    assert.equal(app.ev('state.nodes.get(1).done'), true);
    assert.equal(app.ev('state.nodes.get(1)._notes'), 'Nota importante');
    assert.equal(app.ev('state.nodes.get(1)._sessionAnswers[1]'), savedAns);
    assert.ok(app.document.getElementById('session-viewer').classList.contains('sv-open'));
    assert.equal(app.document.getElementById('sv-topic').textContent, 'The Imaginary Unit and Complex Arithmetic');
    assert.match(app.document.getElementById('sv-body').textContent, /Why the real numbers are not enough/);
    assert.equal(app.ev('viewer.answers.has(1)'), true);
    app.ev('closeViewer()');

    // Progress persists in My Trees in both languages and across closing + reopening in Spanish
    await app.ev('openLibraryModal()');
    assert.match(app.document.querySelectorAll('.library-card .lc-meta')[1].textContent, /1\/12 complete/);
    app.ev("setUILanguage('es', false)");
    await tick();
    assert.match(app.document.querySelectorAll('.library-card .lc-meta')[1].textContent, /1\/12 completados/);
    app.ev('clearMap()');
    app.document.querySelector('.library-card .lc-open').click();
    await tick();
    await tick();
    assert.equal(app.ev('state.builtinLocale'), 'es');
    assert.equal(app.ev('state.nodes.get(1).done'), true);
    assert.equal(app.ev('state.nodes.get(1)._notes'), 'Nota importante');

    // Custom renaming in My Trees sticks even when toggling language
    await app.ev('openLibraryModal()');
    app.document.querySelector('.library-card .lc-rename').click();
    await tick();
    app.submitDialog('Mi curso de complejos');
    await tick();
    assert.equal(app.document.querySelector('.library-card .lc-name').textContent, 'Mi curso de complejos');
    app.ev("setUILanguage('en', false)");
    await tick();
    assert.equal(app.document.querySelector('.library-card .lc-name').textContent, 'Mi curso de complejos');

    // Editing the live built-in tree forks it so later language switches never overwrite user edits
    app.ev("closeLibraryModal(); state.nodes.get(1).label = 'Custom Edited Node';");
    assert.equal(app.ev('isUnmodifiedBuiltinTree()'), false);
    app.ev("setUILanguage('es', false)");
    await tick();
    await tick();
    assert.equal(app.ev('state.nodes.get(1).label'), 'Custom Edited Node');
    assert.ok(fetched.includes(`catalog/${id}/tree.es.json`));
    assert.ok(fetched.includes(`catalog/${id}/tree.json`));
  } finally {
    app.dom.window.close();
  }
});

test('catalog lessons have no raw [REF:] in [CALLOUT] titles and no unescaped $ in [GRAPH] axis labels', () => {
  const catalogDir = path.join(ROOT, 'catalog');
  const lessonFiles = [];
  (function walk(dir) {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) walk(full);
      else if (entry.name.endsWith('.txt')) lessonFiles.push(full);
    }
  })(catalogDir);

  assert.ok(lessonFiles.length > 0, 'Expected at least one catalog lesson file');

  const calloutHeaderRe = /^(id|label|title|tone|collapsed):\s*(.*)$/i;
  const rawTitleRefs = [];
  const unescapedAxisDollars = [];

  for (const file of lessonFiles) {
    const rel = path.relative(ROOT, file).replace(/\\/g, '/');
    const content = fs.readFileSync(file, 'utf8');

    for (const [, rawBody] of content.matchAll(/\[CALLOUT\]([\s\S]*?)\[\/CALLOUT\]/gi)) {
      const lines = rawBody.replace(/\r\n?/g, '\n').split('\n');
      let i = 0;
      while (i < lines.length && !lines[i].trim()) i++;
      while (i < lines.length) {
        const trimmed = lines[i].trim();
        if (!trimmed) { i++; continue; }
        const m = trimmed.match(calloutHeaderRe);
        if (!m) break;
        if (m[1].toLowerCase() === 'title' && /\[REF:/i.test(m[2])) {
          rawTitleRefs.push(`${rel}: title: ${m[2].trim()}`);
        }
        i++;
      }
    }

    for (const [, body] of content.matchAll(/\[GRAPH\]([\s\S]*?)\[\/GRAPH\]/gi)) {
      for (const [, axis, val] of body.matchAll(/^(xlabel|ylabel):\s*(.*)$/gim)) {
        if (/(^|[^\\])\$/.test(val)) {
          unescapedAxisDollars.push(`${rel}: ${axis.toLowerCase()}: ${val.trim()}`);
        }
      }
    }
  }

  assert.deepEqual(
    rawTitleRefs,
    [],
    `Found raw [REF:] markup in [CALLOUT] title:\n${rawTitleRefs.join('\n')}`
  );
  assert.deepEqual(
    unescapedAxisDollars,
    [],
    `Found unescaped "$" in [GRAPH] xlabel/ylabel (stripped by plainMathText()):\n${unescapedAxisDollars.join('\n')}`
  );
});

test('catalog lessons contain no drafting notes left by the author', () => {
  // Phrases that only appear when a draft changes its mind in the middle of the text.
  const leftovers = [
    /(\.\.\.|[;—–-])\s*(wait|esper[ae])\b/i,
    /\b(wait|esper[ae])\s*[—–-]\s*(even|here|which|incluso|aquí|¿)/i,
    /\(E?sper[ae]:|\(Wait/,
    /\blet us replace \([A-E]\)|\breemplacemos \([A-E]\)/i,
    /\bonly \([A-E]\) works|\bsolo funcione \([A-E]\)/i
  ];
  const walk = dir => fs.readdirSync(dir, { withFileTypes: true }).flatMap(e => e.isDirectory() ? walk(path.join(dir, e.name)) : e.name.endsWith('.txt') ? [path.join(dir, e.name)] : []);
  const found = [];
  for (const file of walk(path.join(__dirname, '..', 'catalog'))) {
    fs.readFileSync(file, 'utf8').split(/\r?\n/).forEach((line, i) => {
      if (leftovers.some(re => re.test(line))) found.push(`${path.basename(file)}:${i + 1}`);
    });
  }
  assert.deepEqual(found, []);
});

test('PUCP lessons keep the calm voice: no shouting, one Spanish register and one name per idea', () => {
  const curated = fs.readFileSync(path.join(ROOT, 'js', 'collection', 'curated.js'), 'utf8');
  const ids = [...new Set(curated.match(/'math_\w+'/g).map(id => id.slice(1, -1)))];
  assert.equal(ids.length, 15);
  const found = [];
  for (const id of ids) {
    for (const loc of ['', 'es']) {
      const dir = path.join(ROOT, 'catalog', id, 'lessons', loc);
      for (const name of fs.readdirSync(dir).filter(n => n.endsWith('.txt'))) {
        const text = fs.readFileSync(path.join(dir, name), 'utf8').replace(/\r\n/g, '\n');
        const flag = (why, re, source = text) => {
          for (const m of source.matchAll(re)) found.push(`${id}/${loc}/${name}: ${why}: ${m[0].trim().slice(0, 60)}`);
        };
        // A closing "!" on a displayed formula reads as a factorial. "n! = …" and "= 5!" on counting pages are real ones.
        if (!name.startsWith('permutations_')) flag('formula ends in "!"', /[^\n]*!\s*\\\]/g);
        // Question stems may stress a NOT; explanations, answers and prose may not.
        const prose = text
          .replace(/\[GRAPH\][\s\S]*?\[\/GRAPH\]/g, '')
          .replace(/^\[(QUESTION|BONUS) \d+\]\n[\s\S]*?(?=^\([A-Z]\) )/gm, '')
          .replace(/\\\([\s\S]*?\\\)|\\\[[\s\S]*?\\\]/g, '§');
        flag('typed arrow', /.{0,20} -> /g, prose);
        flag('shouted word', loc
          ? /(?<![\p{L}"«])(NO|SÍ|NUNCA|VERDADER[OA]|FALS[OA])(?![\p{L}"»])/gu
          : /(?<![\w"])(NOT|NO|AND|TRUE|FALSE|NEVER|CANNOT)(?![\w"])/g, prose);
        if (!loc) continue;
        flag('formal "usted"', /\b[Uu]sted(es)?\b|(?:^|[.:] |\) )(Considere|Observe|Suponga|Calcule|Verifique|Determine|Recuerde|Halle|Clasifique|Tome|Sustituya|Resuelva|Elija|Escriba)\b/gm, prose);
        flag('mixed term', /círculo unitario|traspuest[ao]|Error común/gi);
      }
    }
  }
  assert.deepEqual(found, []);
});

test('every PUCP question explains its answer, in English and in Spanish', () => {
  const curated = fs.readFileSync(path.join(ROOT, 'js', 'collection', 'curated.js'), 'utf8');
  const ids = [...new Set(curated.match(/'math_\w+'/g).map(id => id.slice(1, -1)))];
  const found = [];
  let questions = 0;
  for (const id of ids) {
    const dir = path.join(ROOT, 'catalog', id, 'lessons');
    for (const name of fs.readdirSync(dir).filter(n => n.endsWith('.txt'))) {
      const answers = {};
      for (const loc of ['', 'es']) {
        const text = fs.readFileSync(path.join(dir, loc, name), 'utf8').replace(/\r\n/g, '\n');
        answers[loc] = [];
        for (const [block, label] of text.matchAll(/^\[((?:QUESTION|BONUS) \d+)\]\n[\s\S]*?^\[\/(?:QUESTION|BONUS)\]/gm)) {
          questions++;
          answers[loc].push(label + ' ' + (block.match(/^\[ANSWER: (\w)\]/m) || [])[1]);
          const why = (block.match(/\[WHY\]([\s\S]*?)\[\/WHY\]/) || ['', ''])[1];
          if (why.trim().split(/\s+/).length < 15) found.push(`${id}/${loc}/${name}: ${label} has no real explanation`);
          // Options are shuffled on screen, so a letter points at the wrong one.
          if (/\b(?:[Oo]ption|[Cc]hoice|[Oo]pción|[Aa]lternativa) \(?[A-E]\b/.test(why)) found.push(`${id}/${loc}/${name}: ${label} names an option by its letter`);
        }
        // A question mark alone after a displayed formula drops to its own line.
        if (/^\\\]\?/m.test(text)) found.push(`${id}/${loc}/${name}: "?" stranded after a formula`);
      }
      if (answers[''].join() !== answers.es.join()) found.push(`${id}/${name}: answers differ between languages`);
    }
  }
  assert.ok(questions > 1000, `only ${questions} questions were read`);
  assert.deepEqual(found, []);
});
