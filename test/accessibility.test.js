// Accessibility checks that do not need a browser: damage marks can be placed and read
// without a pointer, the staff app has a skip link and moves focus on a change of section,
// and every picture the app draws has a text alternative.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const ROOT = path.join(__dirname, '..');
const read = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8');

function loadPhotos() {
  const window = {};
  vm.runInNewContext(read('public/photos.js'), { window });
  return window.OrcPhotos;
}

test('nine areas cover the outline and each names itself back', () => {
  const P = loadPhotos();
  assert.equal(P.AREAS.length, 9);
  assert.equal(new Set(P.AREAS.map((a) => a.key)).size, 9);
  for (const a of P.AREAS) {
    assert.ok(a.x > 0 && a.x < 1 && a.y > 0 && a.y < 1, a.key);
    assert.equal(P.areaLabel({ x: a.x, y: a.y }), a.label.toLowerCase());
  }
  // The edges of the outline still fall in an area.
  assert.equal(P.areaLabel({ x: 0, y: 0 }), 'top left');
  assert.equal(P.areaLabel({ x: 1, y: 1 }), 'bottom right');
  assert.equal(P.areaLabel({ x: 0.5, y: 0.99 }), 'bottom middle');
});

test('a mark is described in words with its kind, side, area and note', () => {
  const P = loadPhotos();
  assert.equal(P.markText({ kind: 'crack', side: 'front', x: 0.1, y: 0.1, note: '' }), 'Crack, front, top left');
  assert.equal(P.markText({ kind: 'dent', side: 'back', x: 0.9, y: 0.5, note: 'near the camera' }), 'Dent, back, middle right: near the camera');
  const svg = P.outlineSvg('back', [{ kind: 'dent', side: 'back', x: 0.5, y: 0.5 }], false);
  assert.match(svg, /role="img" aria-label="Back of the device with 1 damage mark, listed below"/);
  assert.match(P.outlineSvg('front', [], false), /aria-label="Front of the device with 0 damage marks, listed below"/);
});

test('damage marks can be added without a pointer', () => {
  const src = read('public/photos.js');
  assert.match(src, /<select name="side">/);
  assert.match(src, /<select name="area">/);
  assert.match(src, /<button type="submit">Add mark<\/button>/);
  assert.match(src, /form\.addEventListener\('submit'/);
  // Remove buttons say which mark they remove, and focus is kept after a change.
  assert.match(src, /aria-label="Remove mark \$\{i \+ 1\}/);
  assert.match(read('public/app.js'), /target\.focus\(\)/);
  // The report lists marks with their area too.
  assert.match(read('public/report.js'), /P\.markText\(m\)/);
});

test('the staff app has a skip link and moves focus to the new section', () => {
  const app = read('public/app.js');
  assert.match(app, /<a class="skip" href="#main">Skip to main content<\/a>/);
  assert.match(app, /<main id="main" tabindex="-1">/);
  assert.match(app, /state\.focusMain = true/);
  const css = read('public/app.css');
  assert.match(css, /\.skip:focus \{/);
  assert.match(css, /a:focus-visible/);
});

test('every picture the app draws has a text alternative', () => {
  const files = fs.readdirSync(path.join(ROOT, 'public')).filter((f) => /\.(js|html)$/.test(f));
  for (const f of files) {
    const src = read(`public/${f}`).replace(/^\s*\/\/.*$/gm, ''); // comments aside
    for (const m of src.matchAll(/<img\b[^>]*>/g)) assert.match(m[0], /\balt=/, `${f}: ${m[0].slice(0, 80)}`);
    for (const m of src.matchAll(/<svg\b[^>]*>/g)) assert.match(m[0], /aria-label=|aria-hidden="true"/, `${f}: ${m[0].slice(0, 80)}`);
    assert.doesNotMatch(src, /<html(?![^>]*\blang=)/, `${f} has an html element without lang`);
  }
});
