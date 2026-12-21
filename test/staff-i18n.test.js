// Translations part 4a: the staff app shell (sign in, first run setup, the header and
// section names, Home and My account) takes its words from the language files, in the
// language the shop picks under Language for staff.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const { start, call, ownerCookie } = require('./helpers');
const { CUSTOMER_LANGUAGES } = require('../src/services');

const ROOT = path.join(__dirname, '..');
const read = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8');
const words = (code) => require(path.join(ROOT, 'public', 'locales', `${code}.js`));
const app = read('public/app.js');
// The source of one function of app.js, up to the next function at the same depth.
const fnSource = (name) => {
  const at = app.search(new RegExp(`\\n  (async )?function ${name}\\(`));
  assert.ok(at > 0, `app.js has ${name}`);
  const next = app.slice(at + 1).search(/\n {2}(async )?function \w+\(|\n {2}const [A-Z_]+ = /);
  return app.slice(at, next > 0 ? at + 1 + next : undefined);
};
const MOVED = ['setupView', 'loginView', 'shell', 'homeView', 'accountView',
  // part 4b: the Checkups page (list, start form, checklist, before and after, pickup)
  'checkupsView', 'checkupDetail', 'resultItemHtml', 'drawHistoryLine', 'reportBlockHtml', 'pickupBlockHtml', 'drawCompare'];

const ctx = start('staff-i18n');
let base; let owner;
test.before(async () => { await ctx.before(); base = ctx.base; owner = await ownerCookie(base); });
test.after(() => ctx.after());

test('the staff page loads the language files before app.js', () => {
  const html = read('public/index.html');
  const order = [...html.matchAll(/<script src="\/([^"]+)"><\/script>/g)].map((m) => m[1]);
  const at = (f) => order.indexOf(f);
  assert.ok(at('i18n.js') >= 0 && at('i18n.js') < at('locales/en.js'));
  for (const code of CUSTOMER_LANGUAGES) assert.ok(at(`locales/${code}.js`) > at('i18n.js') && at(`locales/${code}.js`) < at('app.js'), `locales/${code}.js before app.js`);
  assert.ok(at('parts.js') < at('app.js'), 'parts.js still loads before app.js');
});

test('the staff app asks only for words that exist, including the ones it builds', () => {
  const en = words('en');
  const has = (k) => Object.prototype.hasOwnProperty.call(en, k);
  const used = [...app.matchAll(/\bt\('([\w.]+)'/g)].map((m) => m[1]);
  assert.ok(used.length >= 30);
  for (const k of used) assert.ok(has(k), `app.js asks for ${k}`);
  // Built keys: every section, role and staff language choice has its word.
  const pages = [...app.match(/const PAGES = (\[[^\n]+\]);/)[1].matchAll(/\['(\w+)', '[^']+', '(\w+)'\]/g)];
  assert.equal(pages.length, 11);
  for (const [, id, role] of pages) { assert.ok(has(`nav.${id}`), `nav.${id}`); assert.ok(has(`role.${role}`), `role.${role}`); }
  for (const v of [...CUSTOMER_LANGUAGES, 'auto']) assert.ok(has(`settings.staff_language.${v}`), `settings.staff_language.${v}`);
  assert.match(app, /const STAFF_LANGUAGES = \['en', 'tr', 'auto'\];/);
  const BUILT = ['nav.', 'role.', 'settings.staff_language.', 'compare.change.', 'checkup.report.waits_', 'checkup.report.open_', 'checkup.report.title_', 'checkup.report.text_'];
  for (const m of app.matchAll(/\bt\(`([\w.]*)\$\{/g)) {
    if (m[1] === '' && /const tn = \(key, n, vars\) => t\(`\$\{key\}_\$\{n === 1 \? 'one' : 'other'\}`/.test(app)) continue; // the counted words helper
    assert.ok(BUILT.includes(m[1]), `app.js builds a key from ${m[1]}`);
  }
  for (const kind of ['intake', 'pickup']) for (const p of BUILT.filter((b) => b.startsWith('checkup.report.'))) assert.ok(has(`${p}${kind}`), `${p}${kind}`);
  for (const v of ['same', 'better', 'flagged', 'changed']) assert.ok(has(`compare.change.${v}`), `compare.change.${v}`);
  // Keys kept in lists (filters, outcomes) and counted words.
  for (const m of app.matchAll(/(?<!\btn\()'((?:checkups|checkup|compare)\.[a-z_]+(?:\.[a-z_]+)*)'/g)) if (!/\.(json|csv)$/.test(m[1])) assert.ok(has(m[1]), `app.js lists ${m[1]}`);
  for (const m of app.matchAll(/\btn\('([\w.]+)'/g)) for (const n of ['one', 'other']) assert.ok(has(`${m[1]}_${n}`), `${m[1]}_${n}`);
  // Without the language files a word shows as its key, never as nothing.
  assert.match(app, /window\.OrcI18n \? window\.OrcI18n\.t\(key, vars\) : key/);
});

test('the moved screens hold no English words of their own', () => {
  for (const name of MOVED) {
    const src = fnSource(name).replace(/^\s*\/\/.*$/gm, '');
    // Text between tags is always a ${...} expression, never words typed into the markup.
    // Arrows and comparisons in the code (=>, a < b) are not tags.
    const markup = src.replace(/\$\{[^{}]*(\{[^{}]*\}[^{}]*)*\}/g, '').replace(/=>|\s[<>]=?\s/g, ' ');
    for (const m of markup.matchAll(/>([^<>`]*[A-Za-z]{2,}[^<>`]*)</g)) {
      if (m[1].trim() === 'OpenRepair Checkup') continue; // the app's name is never translated
      assert.fail(`${name} has the words "${m[1].trim()}" in its markup`);
    }
    assert.doesNotMatch(src, /notice\('[A-Z]/, `${name} has an English notice`);
    assert.doesNotMatch(src, /aria-label="[A-Z]/, `${name} has an English aria-label`);
    assert.doesNotMatch(src, /(let|const) \w+ = '[A-Z][a-z]+ [a-z]/, `${name} has an English line`);
  }
});

test('Language for staff is a setting with English by default, and the sign in page is told it', async () => {
  const as = (m, p, b) => call(base, m, p, b, { cookie: owner });
  assert.equal((await as('GET', '/api/settings')).body.staff_language, 'en', 'nothing changes for a shop until it picks');
  assert.equal((await call(base, 'GET', '/api/status')).body.staff_language, 'en');
  for (const v of ['tr', 'auto', ' EN ']) {
    const r = await as('PUT', '/api/settings', { staff_language: v });
    assert.equal(r.status, 200, v);
    assert.equal(r.body.staff_language, v.trim().toLowerCase());
  }
  for (const v of ['de', '', 'parts4cells', '<b>']) assert.equal((await as('PUT', '/api/settings', { staff_language: v })).status, 400, `refuses ${JSON.stringify(v)}`);
  await as('PUT', '/api/settings', { staff_language: 'tr' });
  const status = (await call(base, 'GET', '/api/status')).body;
  assert.equal(status.staff_language, 'tr', 'the status (no sign in needed) carries the language');
  assert.deepEqual(Object.keys(status).sort(), ['name', 'setup_code_required', 'setup_required', 'shop_name', 'staff_language', 'version'], 'the status tells nothing else');
  assert.equal((await as('GET', '/api/settings')).body.customer_language, 'en', 'the customer language is separate');
  await as('PUT', '/api/settings', { staff_language: 'en' });
});

test('the staff words follow the shop setting, and auto follows the browser', () => {
  const I18n = require('../public/i18n.js');
  I18n.add('en', words('en'));
  I18n.add('tr', words('tr'));
  I18n.use(I18n.pick('tr', ['en-US']));
  assert.equal(I18n.t('nav.settings'), 'Dükkan ayarları');
  assert.equal(I18n.t('account.who', { name: '<b>Ali</b>', email: 'a@b.c', role: I18n.t('role.tech') }), '<b>Ali</b>, a@b.c, rol: teknisyen.', 'values go in as given; app.js escapes the whole line');
  I18n.use(I18n.pick('auto', ['tr-TR', 'en']));
  assert.equal(I18n.t('login.sign_in'), 'Giriş yap');
  I18n.use(I18n.pick('auto', ['de-DE']));
  assert.equal(I18n.t('login.sign_in'), 'Sign in');
  I18n.use('en');
  // Every moved screen escapes what it shows.
  for (const name of MOVED) assert.doesNotMatch(fnSource(name), /\$\{t\(/, `${name} puts words in without esc()`);
});

test('the Checkups page counts and compares in the staff language', () => {
  const I18n = require('../public/i18n.js');
  I18n.add('en', words('en'));
  I18n.add('tr', words('tr'));
  I18n.use('en');
  assert.equal(I18n.tn('checkups.seen_before', 1, { date: 'today' }), 'Seen before: 1 checkup here, last on today.');
  assert.equal(I18n.tn('compare.unexplained', 2).split('.')[0], '2 items passed at drop-off and do not pass now');
  assert.equal(I18n.t('checkup.saved_line', { outcome: 'Fail', who: I18n.t('checkup.by_staff', { name: 'Ali' }) }), 'Fail. Saved by Ali.');
  I18n.use('tr');
  assert.equal(I18n.t('checkup.outcome.fail'), 'Geçmedi');
  assert.equal(I18n.tn('checkup.hours', 24), '24 saat');
  assert.equal(I18n.t('compare.change.flagged'), 'Teslim almada geçti, şimdi geçmiyor');
  I18n.use('en');
  // The shop's own words for pass and fail still win over the language files.
  assert.match(app, /item\.pass_word && item\.fail_word && \(o === 'pass' \|\| o === 'fail'\) \? item\[`\$\{o\}_word`\] : t\(OUTCOME_LABEL\[o\]\)/);
  // The supplier link on a failed item is still drawn by parts.js, untouched by the language files.
  assert.match(fnSource('resultItemHtml'), /window\.OrcParts\.findPartHtml\(item\.parts_link\)/);
  for (const code of ['en', 'tr']) for (const [k, v] of Object.entries(words(code))) if (/^(checkups?|compare)\./.test(k)) assert.doesNotMatch(v, /parts4cells|https?:|<|>/i, `${code} ${k}`);
});
