// The phone tests themselves (public/tests-*.js): grid maths, how the files are loaded,
// what each test registers, and that their results fit what the server accepts.
// The tests run in a browser; a smoke test in a real browser covers the screens.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const kit = require('../public/tests-kit.js');
const { WEB_TESTS } = require('../src/templates');
const { cleanDetail } = require('../src/sessions');

const ROOT = path.join(__dirname, '..');
const testFiles = fs.readdirSync(path.join(ROOT, 'public')).filter((n) => /^tests-.*\.js$/.test(n) && n !== 'tests-kit.js');

// Loads the test files into a fake browser window and returns what they registered.
function load(win) {
  const w = { navigator: { maxTouchPoints: 5, userAgent: 'test' }, PointerEvent: function PointerEvent() {}, ...win };
  w.window = w;
  const context = vm.createContext(w);
  for (const f of ['tests-kit.js', ...testFiles]) vm.runInContext(fs.readFileSync(path.join(ROOT, 'public', f), 'utf8'), context, { filename: f });
  return w;
}

test('touch grid: squares of about 48 pixels, with sensible limits', () => {
  assert.deepEqual({ ...kit.gridSize(390, 844), cellW: undefined, cellH: undefined }, { cols: 8, rows: 18, cellW: undefined, cellH: undefined });
  assert.equal(kit.gridSize(100, 100).cols, 6, 'never fewer than 6 across');
  assert.equal(kit.gridSize(100, 100).rows, 8, 'never fewer than 8 down');
  assert.equal(kit.gridSize(5000, 9000).cols, 30);
  assert.equal(kit.gridSize(5000, 9000).rows, 40);
  const g = kit.gridSize(390, 844);
  assert.ok(Math.abs(g.cellW * g.cols - 390) < 1e-9 && Math.abs(g.cellH * g.rows - 844) < 1e-9, 'the grid covers the whole screen');
});

test('touch grid: points map to the right square, edges included', () => {
  const g = kit.gridSize(400, 800); // 8 x 17
  assert.equal(kit.cellAt(g, 0, 0), 0);
  assert.equal(kit.cellAt(g, 399.9, 0), g.cols - 1);
  assert.equal(kit.cellAt(g, 0, 799.9), (g.rows - 1) * g.cols);
  assert.equal(kit.cellAt(g, 399.9, 799.9), g.cols * g.rows - 1);
  assert.equal(kit.cellAt(g, -1, 10), -1);
  assert.equal(kit.cellAt(g, 400, 10), -1);
  assert.equal(kit.cellAt(g, 10, 800), -1);
});

test('touch grid: a fast swipe fills in every square it crossed', () => {
  const g = kit.gridSize(400, 800);
  // Two points only, from the left edge to the right edge of the first row.
  const row = kit.cellsOnLine(g, 1, 1, 399, 1).sort((a, b) => a - b);
  assert.deepEqual(row, Array.from({ length: g.cols }, (_, i) => i));
  // A diagonal from corner to corner touches both corners and nothing off the grid.
  const diag = kit.cellsOnLine(g, 0, 0, 399.9, 799.9);
  assert.ok(diag.includes(0) && diag.includes(g.cols * g.rows - 1));
  assert.ok(diag.every((k) => k >= 0 && k < g.cols * g.rows));
  // A line that runs off the screen keeps only the squares on it.
  assert.ok(kit.cellsOnLine(g, 390, 10, 900, 10).every((k) => k >= 0));
});

test('iPhone is recognised, because pages there cannot go fully fullscreen', () => {
  const w = load({ navigator: { maxTouchPoints: 5, userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_4 like Mac OS X) AppleWebKit/605.1.15' } });
  assert.equal(w.OrcTestKit.isIPhone(), true);
  const a = load({ navigator: { maxTouchPoints: 5, userAgent: 'Mozilla/5.0 (Linux; Android 15; Pixel 7) Chrome/157.0' } });
  assert.equal(a.OrcTestKit.isIPhone(), false);
  // Without a document there is no fullscreen, and asking for it says so instead of failing.
  assert.equal(a.OrcTestKit.fullscreen({}), false);
});

test('the phone test files register only tests from the fixed list, each with supported and run', () => {
  const w = load({});
  const keys = Object.keys(w.OrcPhoneTests);
  assert.ok(keys.includes('touch') && keys.includes('display'), 'batch 1 is registered');
  const known = new Set(WEB_TESTS.map((t) => t.key));
  for (const k of keys) {
    assert.ok(known.has(k), `${k} is not in the fixed phone test list`);
    assert.equal(typeof w.OrcPhoneTests[k].supported, 'function');
    assert.equal(typeof w.OrcPhoneTests[k].run, 'function');
  }
});

test('touch test says plainly when it cannot run', () => {
  assert.equal(load({}).OrcPhoneTests.touch.supported(), true);
  const desk = load({ navigator: { maxTouchPoints: 0, userAgent: 'desk' } });
  assert.match(desk.OrcPhoneTests.touch.supported(), /no touch screen/);
  const old = load({ PointerEvent: undefined });
  assert.match(old.OrcPhoneTests.touch.supported(), /too old/);
  assert.equal(load({}).OrcPhoneTests.display.supported(), true);
});

test('display test shows six plain colours, black and white first', () => {
  const c = load({}).OrcPhoneTests.display.COLOURS.map((x) => x[0]);
  assert.deepEqual(c, ['black', 'white', 'red', 'green', 'blue', 'grey']);
});

test('the biggest result a test can send fits what the server accepts', () => {
  // Largest grid, every square missed (the test keeps the first 400 square numbers).
  const missed = Array.from({ length: 1200 }, (_, i) => i).slice(0, 400);
  const touch = { cols: 30, rows: 40, squares: 1200, squares_missed: 1200, missed, most_fingers: 10, touch_points_reported: 10, fullscreen: false, restarted: true, viewport: '1440x3200' };
  assert.deepEqual(cleanDetail(touch), touch);
  const display = { colours: ['black', 'white', 'red', 'green', 'blue', 'grey'], problem_on: ['black', 'white', 'red', 'green', 'blue', 'grey'], fullscreen: true, rounds: 3 };
  assert.deepEqual(cleanDetail(display), display);
  const src = fs.readFileSync(path.join(ROOT, 'public/tests-screen.js'), 'utf8');
  assert.match(src, /\.slice\(0, 400\)/, 'the touch test caps the list of missed squares');
  assert.match(src, /\.slice\(0, NOTE_MAX\)/, 'notes are capped');
});

test('test.html loads the helpers, then every phone test file, then the runner', () => {
  const html = fs.readFileSync(path.join(ROOT, 'public/test.html'), 'utf8');
  const order = [...html.matchAll(/<script src="\/([^"]+)"><\/script>/g)].map((m) => m[1]);
  assert.equal(order[0], 'tests-kit.js');
  assert.equal(order[order.length - 1], 'test.js');
  for (const f of testFiles) assert.ok(order.includes(f), `${f} is not loaded by test.html`);
  assert.equal(new Set(order).size, order.length);
});

test('phone test files make no network calls, write no inline markup from results and keep no data', () => {
  for (const f of ['tests-kit.js', ...testFiles]) {
    const src = fs.readFileSync(path.join(ROOT, 'public', f), 'utf8');
    assert.doesNotMatch(src, /\bfetch\(|XMLHttpRequest|sendBeacon|WebSocket|EventSource/, `${f} must not talk to the network; test.js sends results`);
    assert.doesNotMatch(src, /localStorage|sessionStorage|indexedDB|document\.cookie/, `${f} must not keep data on the phone`);
    assert.doesNotMatch(src, /setAttribute\(\s*'style'|\.style\.cssText|style="/, `${f} must not use inline style attributes (the CSP blocks them)`);
    // innerHTML is only ever cleared, never filled.
    for (const m of src.matchAll(/innerHTML\s*=\s*([^;]+);/g)) assert.equal(m[1].trim(), "''", `${f} fills innerHTML`);
  }
});

test('the honest limits are stated where a test cannot cover the whole screen', () => {
  const src = fs.readFileSync(path.join(ROOT, 'public/tests-screen.js'), 'utf8');
  assert.match(src, /under the browser bars/);
  const limits = fs.readFileSync(path.join(ROOT, 'docs/limits.md'), 'utf8');
  assert.match(limits, /Touch grid and multitouch/);
  assert.match(limits, /A person looks and confirms/);
});
