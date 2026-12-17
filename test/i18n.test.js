// Translations of the pages customers see (public/i18n.js and public/locales/): every
// language has the same words as English, the shop picks the language, and the phone
// page takes every word from the language files.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const { start, call, ownerCookie } = require('./helpers');
const I18n = require('../public/i18n.js');
const { CUSTOMER_LANGUAGES } = require('../src/services');

const ROOT = path.join(__dirname, '..');
const read = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8');
const LOCALES = path.join(ROOT, 'public', 'locales');
const files = fs.readdirSync(LOCALES).filter((f) => f.endsWith('.js'));
const words = (code) => require(path.join(LOCALES, `${code}.js`));
const holes = (s) => [...String(s).matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort();

const ctx = start('i18n');
let base; let owner;
test.before(async () => { await ctx.before(); base = ctx.base; owner = await ownerCookie(base); });
test.after(() => ctx.after());

test('every language the shop can pick has a file, and every file can be picked', () => {
  assert.deepEqual(files.map((f) => f.replace(/\.js$/, '')).sort(), [...CUSTOMER_LANGUAGES].sort());
  assert.ok(CUSTOMER_LANGUAGES.includes('en'));
  const html = read('public/test.html');
  const order = [...html.matchAll(/<script src="\/([^"]+)"><\/script>/g)].map((m) => m[1]);
  const at = (f) => order.indexOf(f);
  assert.ok(at('i18n.js') >= 0 && at('i18n.js') < at('locales/en.js'), 'i18n.js loads before the language files');
  for (const code of CUSTOMER_LANGUAGES) assert.ok(at(`locales/${code}.js`) > at('i18n.js') && at(`locales/${code}.js`) < at('test.js'), `locales/${code}.js loads before test.js`);
  const app = read('public/app.js');
  for (const code of [...CUSTOMER_LANGUAGES, 'auto']) assert.match(app, new RegExp(`\\['${code}', '`), `Shop settings offers ${code}`);
});

test('every language has exactly the English words and the same placeholders', () => {
  const en = words('en');
  assert.ok(Object.keys(en).length >= 40);
  for (const code of CUSTOMER_LANGUAGES) {
    const w = words(code);
    assert.deepEqual(Object.keys(w).sort(), Object.keys(en).sort(), `${code} has the same keys as en`);
    for (const [k, v] of Object.entries(w)) {
      assert.equal(typeof v, 'string');
      assert.ok(v.trim(), `${code} ${k} is empty`);
      assert.deepEqual(holes(v), holes(en[k]), `${code} ${k} keeps the placeholders`);
      // Public text rules hold in every language, and the words never carry a link or markup.
      assert.doesNotMatch(v, /[–—]/, `${code} ${k} has a long dash`);
      assert.doesNotMatch(v, /\p{Extended_Pictographic}/u, `${code} ${k} has an emoji`);
      assert.doesNotMatch(v, /https?:|www\.|parts4cells|<|>/i, `${code} ${k} has a link or markup`);
    }
  }
  for (const f of files) {
    const src = read(`public/locales/${f}`);
    assert.doesNotMatch(src, /\bfetch\(|XMLHttpRequest|localStorage|sessionStorage|document\.cookie/, `${f} only holds words`);
  }
});

test('the phone page asks only for words that exist, and holds no English sentences of its own', () => {
  const js = read('public/test.js');
  const en = words('en');
  const used = [...js.matchAll(/\bt\('([\w.]+)'/g)].map((m) => m[1]);
  const counted = [...js.matchAll(/\btn\('([\w.]+)'/g)].map((m) => m[1]);
  assert.ok(used.length >= 25);
  for (const k of used) assert.ok(Object.prototype.hasOwnProperty.call(en, k), `test.js asks for ${k}`);
  for (const k of counted) for (const end of ['one', 'other']) assert.ok(Object.prototype.hasOwnProperty.call(en, `${k}_${end}`), `test.js counts ${k}_${end}`);
  for (const k of [...js.matchAll(/t\(`outcome\.\$\{outcome\}`\)/g)]) assert.ok(k);
  for (const o of ['pass', 'fail', 'not_supported', 'not_tested']) assert.ok(en[`outcome.${o}`]);
  // Quoted text in the code is keys, markup, CSS selectors or code words, never a sentence.
  const code = js.replace(/^\s*\/\/.*$/gm, '');
  for (const m of code.matchAll(/'([^'\n]*)'/g)) assert.doesNotMatch(m[1], /^[A-Z][a-z]+ [a-z]+ [a-z]+/, `test.js has the sentence '${m[1]}'`);
});

test('the screen tests take their on-screen words from the language files; notes to the shop stay English', () => {
  const js = read('public/tests-screen.js');
  const en = words('en');
  const used = [...js.matchAll(/\bt\('([\w.]+)'/g)].map((m) => m[1]);
  assert.ok(used.length >= 20);
  for (const k of used) assert.ok(Object.prototype.hasOwnProperty.call(en, k), `tests-screen.js asks for ${k}`);
  // Every colour the display test shows has a name in every language.
  const colours = [...js.matchAll(/\['(\w+)', '[A-Z]\w+', '#[0-9a-f]{6}'\]/g)].map((m) => m[1]);
  assert.deepEqual(colours, ['black', 'white', 'red', 'green', 'blue', 'grey']);
  for (const c of colours) assert.ok(en[`colour.${c}`], `colour.${c}`);
  // Buttons, panels and lines on the screen never get an English sentence of their own.
  assert.doesNotMatch(js, /button\(\s*'[A-Z]/, 'a button with English words');
  assert.doesNotMatch(js, /panel\(\s*'[A-Z]/, 'a panel with English words');
  assert.doesNotMatch(js, /textContent\s*=\s*(message \|\| )?['`][A-Z]/, 'a line with English words');
  assert.doesNotMatch(js, /\[\s*'[A-Z][a-z]+( [a-z]+)*', '(plain|primary)'/, 'a button list with English words');
  // Without the language files (the Node tests) a word shows as its key, never as nothing.
  assert.match(js, /root\.OrcI18n \? root\.OrcI18n\.t\(key, vars\) : key/);
});

test('the sound, camera and sensor tests take their on-screen words from the language files; notes to the shop stay English', () => {
  const en = words('en');
  const has = (k) => Object.prototype.hasOwnProperty.call(en, k);
  // Keys built from a part (camera side, sensor, connection) are listed here in full.
  const built = {
    'public/tests-media.js': ['camera.front_title', 'camera.rear_title', 'camera.front_point', 'camera.rear_point', 'camera.front_unsure', 'camera.rear_unsure'],
    'public/tests-sensors.js': [
      ...['none', 'still', 'moved', 'odd'].map((k) => `motion.state.${k}`),
      ...['accelerometer', 'gyroscope', 'orientation'].map((k) => `motion.sensor.${k}`),
      ...['wifi', 'mobile_data'].flatMap((k) => [`network.${k}_works`, `network.ask_${k}`, `network.skip_${k}`, `network.still_${k}`, `network.failed_${k}_title`, `network.failed_${k}`, `network.mark_${k}`]),
    ],
  };
  for (const [file, extra] of Object.entries(built)) {
    const js = read(file);
    const used = [...js.matchAll(/\bt\('([\w.]+)'/g)].map((m) => m[1]);
    assert.ok(used.length >= 25, `${file} uses the language files`);
    for (const k of [...used, ...extra]) assert.ok(has(k), `${file} asks for ${k}`);
    // Every key built from a part comes from a prefix this test knows about.
    for (const m of js.matchAll(/\bt\(`([\w.]*)\$\{/g)) assert.ok(extra.some((k) => k.startsWith(m[1])), `${file} builds a key from ${m[1]}`);
    // Buttons, panels and lines on the screen never get an English sentence of their own.
    assert.doesNotMatch(js, /\[\s*['`][A-Z][\w ,:.']*['`],\s*'(plain|primary)/, `${file}: a button with English words`);
    assert.doesNotMatch(js, /panel\([\w.]+, ['`][A-Z]/, `${file}: a panel with English words`);
    assert.doesNotMatch(js, /panel\([\w.]+, [^)]*, (message \|\| )?['`][A-Z]/, `${file}: panel text with English words`);
    assert.doesNotMatch(js, /textContent\s*=\s*['`][A-Z]/, `${file}: a line with English words`);
    assert.doesNotMatch(js, /status\(box, ['`][A-Z]/, `${file}: a status line with English words`);
    assert.doesNotMatch(js, /kit\(\)\.el\('p', '', ['`][A-Z]/, `${file}: a line with English words`);
    assert.doesNotMatch(js, /intro\(['`][A-Z]/, `${file}: an intro with English words`);
    assert.match(js, /root\.OrcI18n \? root\.OrcI18n\.t\(key, vars\) : key/);
    // The note for the shop is still English, so records and reports read the same.
    assert.match(js, /note: note\('[A-Z]/);
  }
});

test('words fall back to English, fill placeholders as text and pick the browser language', () => {
  I18n.add('en', words('en'));
  I18n.add('tr', words('tr'));
  I18n.add('xx', { 'phone.title': 'Only this one' });
  assert.equal(I18n.pick('tr', ['en-US']), 'tr', 'the shop\'s choice wins');
  assert.equal(I18n.pick('de', ['tr-TR']), 'en', 'a language we do not have falls back to English');
  assert.equal(I18n.pick('auto', ['de-DE', 'tr-TR', 'en']), 'tr', 'auto takes the first language we have');
  assert.equal(I18n.pick('auto', ['de-DE']), 'en');
  assert.equal(I18n.pick('auto', []), 'en');
  I18n.use('xx');
  assert.equal(I18n.t('phone.title'), 'Only this one');
  assert.equal(I18n.t('button.finish'), 'Finish', 'a missing word comes from English');
  assert.equal(I18n.t('no.such.key'), 'no.such.key');
  I18n.use('tr');
  assert.equal(I18n.t('result.line', { label: '<b>Touch</b>', outcome: I18n.t('outcome.pass') }), '<b>Touch</b>: Geçti.', 'values go in as given; the page escapes the whole line');
  assert.equal(I18n.tn('conn.sending', 1), 'Bir sonuç gönderiliyor...');
  assert.equal(I18n.tn('conn.sending', 3), '3 sonuç gönderiliyor...');
  assert.equal(I18n.t('expiry.remote', {}), 'O zamana kadar çıkıp geri gelebilirsiniz; {done} ile sona erer.', 'a missing value leaves the placeholder');
  assert.equal(I18n.use('zz'), 'en');
});

test('the shop picks the customer language; the phone page is told it', async () => {
  const as = (method, p, body) => call(base, method, p, body, { cookie: owner });
  const s0 = await as('GET', '/api/settings');
  assert.equal(s0.body.customer_language, 'en', 'English by default, so nothing changes for a shop until it picks');
  for (const v of ['tr', 'auto', 'en']) {
    const r = await as('PUT', '/api/settings', { customer_language: v });
    assert.equal(r.status, 200, JSON.stringify(r.body));
    assert.equal(r.body.customer_language, v);
  }
  for (const v of ['de', 'https://example.com', '', 'parts4cells']) {
    const r = await as('PUT', '/api/settings', { customer_language: v });
    assert.equal(r.status, 400);
    assert.match(r.body.error, /Pick a customer language/);
  }
  await as('PUT', '/api/settings', { customer_language: 'tr' });
  const phone = (await as('GET', '/api/templates')).body.find((x) => x.name === 'Phone' && x.device_type === 'phone');
  const c = (await as('POST', '/api/checkups', { template_id: phone.id, brand: 'Apple', model: 'iPhone 12' })).body;
  const s = (await as('POST', `/api/checkups/${c.id}/session`, {})).body;
  const view = await call(base, 'GET', `/api/t/${new URL(s.url).pathname.split('/')[2]}`);
  assert.equal(view.status, 200);
  assert.equal(view.body.language, 'tr');
  await as('PUT', '/api/settings', { customer_language: 'en' });
  for (const f of ['/i18n.js', '/locales/en.js', '/locales/tr.js']) {
    const r = await fetch(base + f);
    assert.equal(r.status, 200, f);
    assert.match(r.headers.get('content-type') || '', /javascript/, f);
  }
});
