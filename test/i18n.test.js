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

// ---- translations part 3: the reports and the customer's copy behind a share link

test('the report page asks only for words that exist and holds no English sentences of its own', () => {
  const js = read('public/report.js');
  const en = words('en');
  const has = (k) => Object.prototype.hasOwnProperty.call(en, k);
  const used = [...js.matchAll(/\bt\('([\w.]+)'/g)].map((m) => m[1]);
  assert.ok(used.length >= 60);
  for (const k of used) assert.ok(has(k), `report.js asks for ${k}`);
  for (const k of [...js.matchAll(/\btn\('([\w.]+)'/g)].map((m) => m[1])) for (const end of ['one', 'other']) assert.ok(has(`${k}_${end}`), `report.js counts ${k}_${end}`);
  // Words built from a fixed list in the code: every one has its key.
  for (const o of ['pass', 'fail', 'not_tested', 'not_supported']) assert.ok(has(`report.outcome.${o}`));
  for (const a of ['completed', 'reopened', 'signed', 'note']) assert.ok(has(`report.action.${a}`));
  for (const c of ['same', 'better', 'flagged', 'changed']) assert.ok(has(`report.change.${c}`));
  for (const side of ['front', 'back']) for (const end of ['one', 'other']) assert.ok(has(`report.outline_${side}_${end}`));
  for (const side of ['front', 'back']) assert.ok(has(`mark.side.${side}`) && has(`mark.side_title.${side}`));
  // The marks and photo names come from public/photos.js: every kind, area and slot has a word.
  const window = {};
  require('node:vm').runInNewContext(read('public/photos.js'), { window });
  const P = window.OrcPhotos;
  for (const [k] of P.KINDS) assert.ok(has(`mark.kind.${k}`), `mark.kind.${k}`);
  for (const a of P.AREAS) assert.ok(has(`mark.area.${a.key.replace('-', '_')}`), `mark.area.${a.key}`);
  for (const [k] of P.SLOTS) assert.ok(has(`report.slot.${k}`), `report.slot.${k}`);
  // Quoted text and the text between tags is keys, markup or code words, never a sentence.
  const code = js.replace(/^\s*\/\/.*$/gm, '');
  for (const m of code.matchAll(/'([^'\n]*)'/g)) assert.doesNotMatch(m[1], /^[A-Z][a-z]+ [a-z]+ [a-z]+/, `report.js has the sentence '${m[1]}'`);
  for (const m of code.matchAll(/>([^<>$`{}'"()=\n]+)</g)) assert.doesNotMatch(m[1].trim(), /[A-Za-z]{3,}/, `report.js has the words '${m[1]}' in its markup`);
});

test('the fixed "cannot prove" lines have an id each, and the English words match the data', () => {
  const { NEVER, NEVER_IDS, cannotCheck } = require('../src/cannot-check');
  assert.equal(NEVER_IDS.length, NEVER.length);
  assert.equal(new Set(NEVER_IDS).size, NEVER_IDS.length);
  const en = words('en');
  NEVER_IDS.forEach((id, i) => assert.equal(en[`report.never.${id}`], NEVER[i], `report.never.${id} says the same as the data`));
  assert.deepEqual(cannotCheck([]).never_ids, [...NEVER_IDS]);
});

// Runs the report page with a tiny stand-in for the DOM, in the language the shop picked.
function drawReport(report, pathname, asked = []) {
  const nodes = {};
  const el = (name) => (nodes[name] = nodes[name] || { innerHTML: '', textContent: '', value: '', listeners: {}, addEventListener(ev, fn) { this.listeners[ev] = fn; }, focus() {}, querySelector: (s) => el(s) });
  const box = el('report');
  box.querySelector = (s) => (s === '[data-action="language"]' && !/data-action="language"/.test(box.innerHTML) ? null : el(s));
  const html = { lang: 'en' };
  const context = {
    URLSearchParams, Number, Date, Intl, JSON, String, Object, Array, Math,
    location: { search: '?id=7', pathname, origin: 'https://shop.example' },
    document: { getElementById: () => box, title: '', documentElement: html },
    fetch: async () => ({ status: 200, ok: true, json: async () => report }),
    navigator: { languages: asked },
    print() {},
  };
  context.window = context;
  require('node:vm').createContext(context);
  for (const f of ['photos.js', 'signature.js', 'i18n.js', 'locales/en.js', 'locales/tr.js', 'report.js']) require('node:vm').runInContext(read(`public/${f}`), context, { filename: f });
  return { box, el, html, context };
}

function sampleReport(language) {
  const { cannotCheck } = require('../src/cannot-check');
  const evil = '<img src=x onerror=alert(1)>';
  const items = [
    { key: 'touch', label: `Dokunmatik ${evil}`, kind: 'web', required: true, unit: '', outcome: 'fail', value: null, note: `left edge dead ${evil}`, source: 'device', remote: true, updated_by: '', detail: { missed: 3, ok: false } },
    { key: 'face', label: 'Face ID', kind: 'manual', required: false, unit: '', outcome: 'pass', value: null, note: '', source: 'staff', updated_by: 'Ali', detail: null },
  ];
  return {
    kind: 'intake', generated_at: '2026-12-18T10:00:00.000Z',
    shop: { name: `Fix ${evil}`, phone: '', email: '', address: '', timezone: 'Europe/Istanbul', language, footer: 'Our own footer words' },
    checkup: {
      id: 7, stage: 'intake', status: 'completed', brand: 'Apple', model: 'iPhone 13', imei_serial: '****1234', ticket_ref: '', customer_name: 'Ayse',
      template: { id: 1, name: 'Phone', version: 2 }, created_by: 'Ali', created_at: '2026-12-18 09:00:00', completed_at: '2026-12-18 09:30:00',
      summary: { pass: 1, fail: 1, not_tested: 0, not_supported: 0, no_answer: 0 },
      damage_marks: [{ side: 'back', x: 0.1, y: 0.9, kind: 'crack', note: '' }], photos: [], items,
    },
    signature: null, history: [{ id: 1, action: 'completed', detail: '', actor: 'Ali', created_at: '2026-12-18T09:30:00.000Z' }],
    parts_needed: null, cannot_check: cannotCheck(items), share: { photos: false, expires_at: '2027-01-17T10:00:00.000Z' },
  };
}
const settle = () => new Promise((r) => setImmediate(r));

test('the customer copy follows the shop language; the shop\'s own words stay as written and escaped', async () => {
  const code = 'A'.repeat(32);
  const tr = drawReport(sampleReport('tr'), `/r/${code}`);
  await settle();
  let page = tr.box.innerHTML;
  assert.equal(tr.html.lang, 'tr');
  for (const w of ['Teslim alırken cihaz kontrolü', 'Bu kontrolün kanıtlayamadıkları', 'Geçmedi', 'Müşterinin telefonu, teslimden önce evde', 'Çatlak, arka, sol alt', 'Henüz imzalanmadı.', 'Etkinleştirme Kilidi', '1 geçti, 1 geçmedi', 'Tamamlandı', 'kimseyle paylaşmayın'.replace('k', 'K')]) assert.ok(page.includes(w), `Turkish page shows ${w}`);
  for (const w of ['Device check at drop-off', 'What this check cannot prove', 'Not signed yet', 'Back to the app']) assert.ok(!page.includes(w), `no English ${w}`);
  // The shop's words: item names, notes, the footer and the measurement names stay as written.
  assert.ok(page.includes('Dokunmatik &lt;img') && page.includes('left edge dead &lt;img') && page.includes('Our own footer words') && page.includes('missed: 3'));
  assert.ok(page.includes('ok: hayır'), 'yes and no are words of the page');
  assert.doesNotMatch(page, /<img src=x/);
  assert.doesNotMatch(page, /data-action="language"/, 'the customer copy has no language box');
  assert.match(tr.context.document.title, /^Kontrol 7 raporu$/);

  const en = drawReport(sampleReport('en'), `/r/${code}`, ['tr-TR']);
  await settle();
  page = en.box.innerHTML;
  assert.equal(en.html.lang, 'en', 'English stays English even when the phone asks for Turkish');
  for (const w of ['Device check at drop-off', 'What this check cannot prove', 'Crack, back, bottom left', "Customer's phone, at home before drop-off", 'Whether Activation Lock or another account lock is on.']) assert.ok(page.includes(w.replace(/'/g, '&#39;')), `English page shows ${w}`);

  const auto = drawReport(sampleReport('auto'), `/r/${code}`, ['tr-TR', 'en']);
  await settle();
  assert.equal(auto.html.lang, 'tr', 'auto follows the phone');
  const autoDe = drawReport(sampleReport('auto'), `/r/${code}`, ['de-DE']);
  await settle();
  assert.equal(autoDe.html.lang, 'en', 'auto falls back to English');
});

test('the staff copy has a Report language box that redraws the page and is never printed', async () => {
  const staff = drawReport(sampleReport('en'), '/report.html');
  await settle();
  const page = staff.box.innerHTML;
  assert.match(page, /<div class="report-tools no-print">[\s\S]*<select data-action="language"><option value="en" selected>English<\/option><option value="tr">Türkçe<\/option><\/select>/);
  const pick = staff.el('[data-action="language"]');
  assert.equal(typeof pick.listeners.change, 'function');
  pick.value = 'tr';
  pick.listeners.change();
  assert.equal(staff.html.lang, 'tr');
  assert.match(staff.box.innerHTML, /Teslim alırken cihaz kontrolü/);
  assert.match(staff.box.innerHTML, /<option value="tr" selected>Türkçe<\/option>/);
  assert.match(staff.box.innerHTML, /Uygulamaya dön/);
  // Nothing is kept: the next report opens in the shop's language again.
  const again = drawReport(sampleReport('en'), '/report.html');
  await settle();
  assert.equal(again.html.lang, 'en');
  assert.doesNotMatch(read('public/report.js'), /localStorage|sessionStorage|document\.cookie/);
});

test('both report pages load the language files before report.js; the customer page still loads no parts script', () => {
  for (const f of ['public/report.html', 'public/share.html']) {
    const order = [...read(f).matchAll(/<script src="\/([^"]+)"><\/script>/g)].map((m) => m[1]);
    const at = (x) => order.indexOf(x);
    assert.ok(at('i18n.js') >= 0 && at('i18n.js') < at('locales/en.js'), `${f}: i18n.js first`);
    for (const code of CUSTOMER_LANGUAGES) assert.ok(at(`locales/${code}.js`) > at('i18n.js') && at(`locales/${code}.js`) < at('report.js'), `${f}: locales/${code}.js before report.js`);
  }
  assert.doesNotMatch(read('public/share.html'), /parts\.js/);
});

test('an item with the shop\'s own words for pass and fail shows them as written, in every language', async () => {
  const code = 'B'.repeat(32);
  const r = sampleReport('tr');
  const face = r.checkup.items.find((i) => i.key === 'face');
  Object.assign(face, { pass_word: 'Calisiyor <b>', fail_word: 'Calismiyor' });
  const tr = drawReport(r, `/r/${code}`);
  await settle();
  const row = tr.box.innerHTML.match(/<tr class="is-pass" data-item="face">[\s\S]*?<\/tr>/);
  assert.ok(row, 'the face row is drawn');
  assert.match(row[0], /<strong>Calisiyor &lt;b&gt;<\/strong>/, 'the shop word, escaped and not translated');
  assert.doesNotMatch(row[0], /Geçti/);
  assert.match(tr.box.innerHTML, /<tr class="is-fail" data-item="touch">[\s\S]*?<strong>Geçmedi<\/strong>/, 'items without own words keep the page words');
});
