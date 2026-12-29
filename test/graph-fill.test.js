const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { loadApp, ROOT } = require('./harness');

function boardApp(raw) {
  const app = loadApp();
  const objects = [];
  const board = {
    containerObj: null,
    create(type, parents, attrs) {
      const object = { type, parents, attrs };
      objects.push(object);
      return object;
    },
    on() {},
    suspendUpdate() {},
    unsuspendUpdate() { this.update(); },
    update() { objects.forEach(o => o.updateDataArray?.()); },
  };
  app.window.JXG = { JSXGraph: { initBoard: (id, options) => { board.options = options; return board; }, freeBoard() {} } };
  app.window.rawGraph = raw;
  app.ev('var testGraph = parseGraphBody(rawGraph)');
  app.document.body.insertAdjacentHTML('beforeend', app.ev('renderGraph(testGraph, "test")'));
  board.containerObj = app.document.getElementById('sv-graph-test');
  app.ev('mountBoard2d(testGraph, document.getElementById("sv-graph-test"), "test")');
  return { app, objects, board };
}

function area(region) {
  let twice = 0;
  for (let i = 1; i < region.dataX.length; i++) {
    if ([region.dataX[i - 1], region.dataY[i - 1], region.dataX[i], region.dataY[i]].every(Number.isFinite))
      twice += region.dataX[i - 1] * region.dataY[i] - region.dataX[i] * region.dataY[i - 1];
  }
  return Math.abs(twice) / 2;
}

test('filled regions have the expected area between curves below the axis and resize with sliders', () => {
  const { app, objects, board } = boardApp(`type: function2d
xrange: 0, 3
fill: -1, -3 | range: 0, b | label: Between curves | color: #388c46 | opacity: 0.3
slider: b | range: 0, 3 | init: 2 | step: 0.1`);
  const region = objects.find(o => o.type === 'curve' && o.attrs.fillColor);
  assert.ok(Math.abs(area(region) - 4) < 1e-8);
  assert.equal(region.attrs.fillOpacity, 0.3);
  assert.equal(region.attrs.layer, 1);
  assert.ok(board.options.boundingbox[1] > -1);
  assert.ok(board.options.boundingbox[3] < -3);
  assert.match(app.document.getElementById('sv-graph-legend-test').textContent, /Between curves/);
  const input = app.document.querySelector('#sv-graph-controls-test input');
  input.value = '3';
  input.dispatchEvent(new app.window.Event('input'));
  assert.ok(Math.abs(area(region) - 6) < 1e-8);
  input.value = '0';
  input.dispatchEvent(new app.window.Event('input'));
  assert.equal(region.dataX.length, 0);
});

test('fills split at undefined sampled boundaries and reject missing ranges', () => {
  const { objects } = boardApp(`type: function2d
xrange: -1, 1
fill: sqrt(x^2-0.25), 0 | range: -1, 1`);
  const region = objects.find(o => o.type === 'curve' && o.attrs.fillColor);
  assert.equal(region.dataX.filter(Number.isNaN).length, 2);
  assert.ok(region.dataX.filter(Number.isFinite).every(x => Math.abs(x) >= 0.5));
  assert.throws(() => boardApp('fill: x, 0'), /range/);
  assert.throws(() => boardApp('type: parametric2d\nfill: x, 0 | range: 0, 1'), /function2d/);
});

test('the updated Spanish tree renders every new fill in the five revised lessons', () => {
  const tree = JSON.parse(fs.readFileSync(path.join(ROOT, 'examples/spanishcalc.json'), 'utf8'));
  const ids = [];
  for (const node of tree.nodes) {
    if (!node.content?.includes('fill:')) continue;
    ids.push(node.id);
    for (const match of node.content.matchAll(/\[GRAPH\]([\s\S]*?)\[\/GRAPH\]/g)) {
      if (!match[1].includes('fill:')) continue;
      const { objects } = boardApp(match[1]);
      const regions = objects.filter(o => o.type === 'curve' && o.attrs.fillColor);
      assert.ok(regions.length > 0);
      regions.forEach(region => assert.ok(area(region) > 0, node.id));
      if (node.id === 'sigma_notation') {
        const areas = regions.map(area);
        [2, 6, 4].forEach((expected, i) => assert.ok(Math.abs(areas[i] - expected) < 1e-8));
      }
    }
  }
  assert.deepEqual(ids, ['sigma_notation', 'riemann_sums', 'definite_integral', 'integral_properties', 'ftc_accumulation']);
});

test('2D graph label de-overlapper nudges colliding point and segment labels without moving clean ones', () => {
  const app = loadApp();
  try {
    const bounds = { l: 4, t: 4, r: 400, b: 300 };
    const axisLabel = { l: 110, t: 10, r: 132, b: 30 };
    const dot = { l: 93, t: 23, r: 107, b: 37 };
    const basePt = { l: 110, t: 12, r: 158, b: 32, w: 48, h: 20 };
    const ptCandidates = [
      { l: basePt.l, t: basePt.t },
      { l: 110, t: 40 },
      { l: 42, t: 2 },
    ];
    app.window.__args = { basePt, ptCandidates, axisLabel, dot, bounds };
    const chosen = JSON.parse(app.ev('JSON.stringify(pickLabelPlacement(__args.basePt, __args.ptCandidates, [__args.axisLabel], [__args.dot], [], __args.bounds))'));
    // Must dodge the y-axis label at (110, 10) and pick the clean candidate below-right at (110, 40).
    assert.deepEqual(chosen, { l: 110, t: 40 });

    // When there is no collision, the default placement stays completely unchanged.
    const clean = JSON.parse(app.ev('JSON.stringify(pickLabelPlacement(__args.basePt, __args.ptCandidates, [], [], [], __args.bounds))'));
    assert.deepEqual(clean, { l: basePt.l, t: basePt.t });
  } finally { app.window.close(); }
});

test('surface3d strips LaTeX delimiters to Unicode axis titles, preserves theme fonts, snaps partial-domain rims, and uses proportional aspect ratios', () => {
  const app = loadApp();
  try {
    // plainMathText handles delimiters, Greek letters, scripts, fractions, roots, and blackboard bold
    assert.equal(app.ev("plainMathText('\\\\(x\\\\)')"), 'x');
    assert.equal(app.ev("plainMathText('\\\\(y\\\\)')"), 'y');
    assert.equal(app.ev("plainMathText('\\\\(\\\\theta\\\\) (rad)')"), 'θ (rad)');
    assert.equal(app.ev("plainMathText('\\\\(x^2 + y_1\\\\)')"), 'x² + y₁');
    assert.equal(app.ev("plainMathText('\\\\(\\\\mathbb{R}^3\\\\)')"), 'ℝ³');

    const calls = [];
    app.window.Plotly = {
      newPlot(el, traces, layout) {
        calls.push({ traces, layout });
        el.classList.add('js-plotly-plot');
        return Promise.resolve();
      },
      relayout(el, patch) { calls.push({ relayout: patch }); },
      restyle() {},
    };
    app.window.raw3d = `type: surface3d
title: Upper hemisphere \\(z = \\sqrt{4 - x^2 - y^2}\\)
xlabel: \\(x\\)
ylabel: \\(y\\)
zlabel: \\(z\\)
xrange: -2.2, 2.2
yrange: -2.2, 2.2
z: x^2 + y^2 <= 4 ? sqrt(4 - x^2 - y^2) : 0/0`;
    app.ev('var g3 = parseGraphBody(raw3d)');
    app.document.body.insertAdjacentHTML('beforeend', app.ev('renderGraph(g3, "s3d")'));
    app.ev('mountSurface3d(g3, document.getElementById("sv-graph-s3d"))');

    const { traces, layout } = calls[0];
    // Axis titles must be clean plain text without raw \( \) delimiters and with Plotly 3 title.font
    assert.equal(layout.scene.xaxis.title.text, 'x');
    assert.equal(layout.scene.yaxis.title.text, 'y');
    assert.equal(layout.scene.zaxis.title.text, 'z');
    assert.equal(layout.scene.xaxis.titlefont, undefined);
    assert.ok(layout.scene.xaxis.title.font.size > 0);

    // Partial-domain hemisphere rim snaps smoothly down near z = 0 with 2D x/y coordinate grids
    const tr = traces[0];
    assert.ok(Array.isArray(tr.x[0]), 'partial-domain surface uses 2D coordinate matrices');
    const flatZ = tr.z.flat().filter(v => v !== null);
    const minZ = Math.min(...flatZ);
    const maxZ = Math.max(...flatZ);
    assert.ok(minZ < 0.05, `expected snapped rim near z=0, got ${minZ}`);
    assert.ok(maxZ > 1.98 && maxZ <= 2.0001);

    // Proportional aspect ratio reflects the 2:4.4 hemisphere height instead of stretching into a cube
    assert.equal(layout.scene.aspectmode, 'manual');
    assert.equal(layout.scene.aspectratio.x, 1);
    assert.equal(layout.scene.aspectratio.y, 1);
    assert.ok(layout.scene.aspectratio.z > 0.42 && layout.scene.aspectratio.z < 0.50);

    // Theme refresh patches title.font without clobbering axis title.text
    app.ev('refreshGraphThemes()');
    const relayout = calls.find(c => c.relayout)?.relayout;
    assert.ok(relayout['scene.xaxis.title.font']);
    assert.equal(relayout['scene.xaxis.title'], undefined);
  } finally { app.window.close(); }
});

test('y = f(x) curves are plain functions, so the page security policy cannot blank them', () => {
  const { app, objects, board } = boardApp('type: function2d\nxrange: -3, 3\ntrace: x^2');
  board.getBoundingBox = () => [-3, 9, 3, 0];
  const curve = objects.find(o => o.attrs.strokeWidth === 3.25);
  assert.equal(curve.type, 'curve');
  assert.ok(curve.parents.every(p => typeof p === 'function'), 'a string term would have to be compiled');
  const [x, y, lo, hi] = curve.parents;
  assert.deepEqual([x(2), y(2), lo(), hi()], [2, 4, -3, 3]);
  app.dom.window.close();
});
