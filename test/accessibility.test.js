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
  assert.match(read('public/report.js'), /esc\(markText\(m\)\)/); // the report names marks in its own language (mark.* words)
});

test('the staff app has a skip link and moves focus to the new section', () => {
  const app = read('public/app.js');
  // The link's words come from the language files (translations part 4).
  assert.match(app, /<a class="skip" href="#main">\$\{esc\(t\('staff\.skip'\)\)\}<\/a>/);
  assert.equal(require('../public/locales/en.js')['staff.skip'], 'Skip to main content');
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

// ---- Part 2: the phone test pages and the reports

// WCAG contrast ratio of two #rrggbb colours.
function contrast(a, b) {
  const lum = (hex) => {
    const c = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
    return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
  };
  const x = lum(a);
  const y = lum(b);
  return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
}
function vars(block) {
  const out = {};
  for (const m of block.matchAll(/--([a-z]+):\s*(#[0-9a-f]{6})/gi)) out[m[1]] = m[2].toLowerCase();
  return out;
}

test('text and focus colours pass WCAG AA contrast in light and dark', () => {
  const css = read('public/app.css');
  const light = vars(css.match(/^:root \{[^}]*\}/m)[0]);
  const dark = vars(css.match(/@media \(prefers-color-scheme: dark\) \{ :root \{[^}]*\}/)[0]);
  for (const k of ['line', 'accent', 'bad', 'good', 'soft']) { assert.ok(light[k], `light --${k}`); assert.ok(dark[k], `dark --${k}`); }
  // Pages have no background of their own, so they sit on the browser's: white in light mode,
  // and at its darkest #121212 or at its lightest #23272e (our --soft) in dark mode.
  const text = [
    [light.bad, '#ffffff'], [light.good, '#ffffff'], [light.accent, '#ffffff'],
    [light.bad, light.soft], [light.good, light.soft], [light.accent, light.soft],
    ['#ffffff', light.accent], // primary button text
    [dark.bad, '#121212'], [dark.good, '#121212'], [dark.accent, '#121212'],
    [dark.bad, dark.soft], [dark.good, dark.soft], [dark.accent, dark.soft],
    ['#10131a', dark.accent], // primary button text in dark mode
    ['#ffffff', '#1b1d22'], ['#ffffff', '#2b2f37'], // full screen tests and their plain buttons
  ];
  for (const [fg, bg] of text) assert.ok(contrast(fg, bg) >= 4.5, `${fg} on ${bg} is ${contrast(fg, bg).toFixed(2)}`);
  // Focus outlines need 3 to 1 against what they sit on, including the dark test screens.
  assert.ok(contrast(light.accent, '#ffffff') >= 3);
  assert.ok(contrast(dark.accent, '#121212') >= 3);
  assert.match(css, /\.test-full :focus-visible, \.test-ask :focus-visible \{ outline-color: (#[0-9a-f]{6}); \}/);
  const testOutline = css.match(/\.test-full :focus-visible, \.test-ask :focus-visible \{ outline-color: (#[0-9a-f]{6}); \}/)[1];
  assert.ok(contrast(testOutline, '#1b1d22') >= 3, 'focus outline on the full screen tests');
  assert.ok(contrast(light.accent, '#1b1d22') < 3, 'the default accent alone would not show there, which is why the rule exists');
});

test('movement stops when the device asks for reduced motion', () => {
  const css = read('public/app.css');
  const block = css.slice(css.indexOf('@media (prefers-reduced-motion: reduce)'));
  assert.ok(block.length > 0, 'app.css has a reduced motion rule');
  assert.match(block, /transition-duration: 0s !important/);
  assert.match(block, /animation-duration: 0s !important/);
  assert.match(block, /scroll-behavior: auto !important/);
  // No test flashes the screen by itself: colour changes on the display test follow a tap.
  for (const f of ['tests-screen.js', 'tests-media.js', 'tests-sensors.js']) {
    assert.doesNotMatch(read(`public/${f}`), /setInterval\([^)]*(backgroundColor|fillStyle)/, `${f} changes colours on a timer`);
  }
});

test('the phone test page names each test, labels each button and keeps focus in the right place', () => {
  const js = read('public/test.js');
  assert.match(js, /<h2 class="test-name">\$\{esc\(x\.label\)\}<\/h2>/, 'each test is a heading, so a screen reader can jump between them');
  // Changed on purpose with translations: the words come from public/locales/, and in every
  // language the button's visible words stay at the start of its name.
  assert.match(js, /aria-label="\$\{esc\(t\('button\.start_label', \{ label: x\.label \}\)\)\}">\$\{esc\(t\('button\.start'\)\)\}<\/button>/);
  for (const code of require('../src/services').CUSTOMER_LANGUAGES) {
    const w = require(`../public/locales/${code}.js`);
    assert.ok(w['button.start_label'].startsWith(`${w['button.start']}: `), `${code}: the visible words stay at the start of the name`);
  }
  assert.match(js, /tabindex="-1" data-message>/);
  assert.match(js, /function focusLost\(\)/);
  assert.match(js, /a\.closest\('\[hidden\]'\)/, 'focus on a hidden button counts as lost');
  assert.match(js, /function followFocus\(stage, label\)/);
  assert.match(js, /stage\.setAttribute\('role', 'region'\)/);
  assert.match(js, /new MutationObserver/);
  assert.match(js, /const stopFollow = followFocus\(stage, x\.label\);[\s\S]*stopFollow\(\);/);
  assert.match(read('public/test.html'), /<html lang="en">/);
  assert.match(js, /document\.documentElement\.lang = lang;/, 'the page says which language it is in');
});

test('report tables say what each header cell is for', () => {
  const js = read('public/report.js');
  const ths = [...js.matchAll(/<th\b[^>]*>/g)].map((m) => m[0]);
  assert.ok(ths.length >= 10);
  for (const th of ths) assert.match(th, /scope="(row|col)"/, th);
});

test('a light shop colour never colours report headings', () => {
  const context = {
    URLSearchParams, Number, Date, Intl, JSON, String, Object, Array, Math,
    location: { search: '', pathname: '/report.html' },
    document: { getElementById: () => ({ innerHTML: '', querySelector: () => null }), title: '' },
    fetch: async () => ({ status: 500, ok: false, json: async () => null }),
  };
  context.window = context;
  vm.createContext(context);
  vm.runInContext(read('public/report.js'), context);
  const c = context.OrcReport.contrast;
  assert.equal(c('#000000', '#ffffff').toFixed(1), '21.0');
  assert.ok(c('#1d5fd1', '#ffffff') >= 4.5);
  assert.ok(c('#ffd400', '#ffffff') < 4.5);
  const js = read('public/report.js');
  assert.match(js, /style\.setProperty\('--brand', shop\.accent\);\s*if \(contrast\(shop\.accent, '#ffffff'\) >= 4\.5\) style\.setProperty\('--brand-text', shop\.accent\);/);
  const css = read('public/report.css');
  assert.match(css, /\.report-page h1, \.report-page h2 \{ color: var\(--brand-text, inherit\); \}/);
  assert.match(css, /@media screen and \(prefers-color-scheme: dark\) \{ \.report-page h1, \.report-page h2 \{ color: inherit; \} \}/);
  assert.doesNotMatch(css, /color: var\(--brand[,)]/, 'the plain brand colour is never used for text');
});

test('a wide table with no button in it can be scrolled from the keyboard', () => {
  const src = fs.readFileSync(path.join(__dirname, '..', 'public', 'app.js'), 'utf8');
  assert.match(src, /querySelectorAll\('\.table-wrap'\)/);
  assert.match(src, /w\.tabIndex = 0;/);
  // Once for each page, and again for the comparison table, which is drawn later.
  assert.equal(src.match(/ scrollTables\(\);/g).length, 2);
  assert.match(src, /w\.setAttribute\('aria-label'/);
});
