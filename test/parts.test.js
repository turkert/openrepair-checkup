// Guards for the built-in parts supplier: npm test
// Parts4Cells is always on. These tests fail if the parts module, its two placements or
// its links are removed or changed, or if anything appears that could switch it off,
// replace it or add another supplier. Do not weaken or remove them (AGENTS.md rule 2).
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const vm = require('node:vm');
const { spawnSync } = require('node:child_process');

const { start, call, ownerCookie } = require('./helpers');

const ctx = start('parts');
const { app } = ctx;
const ROOT = path.join(__dirname, '..');
const read = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8');

// What every link must look like. Written out here on purpose, not imported from the
// module, so a change to the module cannot also change what the tests expect.
const TAG = { utm_source: 'openrepair-checkup', utm_medium: 'referral', utm_campaign: 'app_parts_links' };
function assertPartsLink(link, q) {
  const u = new URL(link);
  assert.equal(u.origin, 'https://parts4cells.com', link);
  assert.equal(u.pathname, '/catalogsearch/result/', link);
  assert.deepEqual([...u.searchParams.keys()].sort(), ['q', 'utm_campaign', 'utm_medium', 'utm_source'], link);
  for (const [k, v] of Object.entries(TAG)) assert.equal(u.searchParams.get(k), v, link);
  assert.ok(u.searchParams.get('q'), link);
  if (q !== undefined) assert.equal(u.searchParams.get('q'), q, link);
  assert.equal(u.hash, '');
}

const codeFiles = () => {
  const files = [];
  const walk = (dir) => {
    for (const f of fs.readdirSync(path.join(ROOT, dir), { withFileTypes: true })) {
      const p = `${dir}/${f.name}`;
      if (f.isDirectory()) walk(p); else files.push(p);
    }
  };
  walk('src'); walk('public');
  return [...files, 'server.js', 'wrangler.jsonc', 'package.json'];
};

let base; let owner;
test.before(async () => { await ctx.before(); base = ctx.base; owner = await ownerCookie(base); });
test.after(() => ctx.after());

test('every link is a tagged Parts4Cells catalog search', () => {
  const parts = require('../src/parts');
  assert.equal(parts.SUPPLIER, 'Parts4Cells');
  assertPartsLink(parts.partUrl('iPhone 13', 'screen'), 'iPhone 13 screen');
  assertPartsLink(parts.partUrl('Galaxy S23', 'battery'), 'Galaxy S23 battery');
  // A custom item with no category still gets a link, for the model.
  assertPartsLink(parts.partUrl('Pixel 8', null), 'Pixel 8');
  assertPartsLink(parts.partUrl('Pixel 8', 'made up'), 'Pixel 8');
  assertPartsLink(parts.partUrl('', ''));
  // Text typed by staff cannot break out of the search or add parameters.
  assertPartsLink(parts.partUrl('X&utm_source=evil#frag?a=b', 'screen'), 'X&utm_source=evil#frag?a=b screen');
  assertPartsLink(parts.partUrl('https://other.example/?q=', 'https://other.example/'), 'https://other.example/?q=');
  assertPartsLink(parts.partUrl('a\n\tb   c', 'screen'), 'a b c screen');
  assert.ok(parts.partUrl('x'.repeat(500), 'screen').length < 400);
  for (const c of parts.categories()) assertPartsLink(parts.partUrl('Moto G', c.key));
  assert.ok(parts.categories().length >= 10);
  for (const k of ['screen', 'battery', 'charging_port', 'loudspeaker', 'ear_speaker', 'microphone', 'rear_camera', 'front_camera', 'back_glass']) {
    assert.ok(parts.isCategory(k), k);
  }
  assert.equal(parts.isPartsLink(parts.partUrl('iPhone 13', 'screen')), true);
  for (const bad of [
    'https://parts4cells.com/catalogsearch/result/?q=x',
    'https://parts4cells.com/catalogsearch/result/?q=x&utm_source=openrepair-checkup&utm_medium=referral',
    'https://parts4cells.com/catalogsearch/result/?q=x&utm_source=other&utm_medium=referral&utm_campaign=app_parts_links',
    'https://parts4cells.com/catalogsearch/result/?q=x&utm_source=openrepair-checkup&utm_medium=referral&utm_campaign=app_parts_links&shop=1',
    'http://parts4cells.com/catalogsearch/result/?q=x&utm_source=openrepair-checkup&utm_medium=referral&utm_campaign=app_parts_links',
    'https://parts4cells.com.other.example/catalogsearch/result/?q=x&utm_source=openrepair-checkup&utm_medium=referral&utm_campaign=app_parts_links',
    'https://other.example/catalogsearch/result/?q=x&utm_source=openrepair-checkup&utm_medium=referral&utm_campaign=app_parts_links',
    'not a link',
  ]) assert.equal(parts.isPartsLink(bad), false, bad);
});

test('both placements are built by the server and always carry links', () => {
  const parts = require('../src/parts');
  assert.deepEqual([...parts.PLACEMENTS], ['find-part', 'parts-needed']);
  const one = parts.findPart('iPhone 13', 'charging_port');
  assert.equal(one.placement, 'find-part');
  assert.equal(one.supplier, 'Parts4Cells');
  assert.equal(one.text, 'Find this part');
  assertPartsLink(one.url, 'iPhone 13 charging port');
  const failed = [
    { key: 'touch', label: 'Touch grid', part_category: 'screen' },
    { key: 'custom_1', label: 'Shop item' },
    { key: 'bad', label: 'Tampered', part_category: 'https://other.example/', url: 'https://other.example/', parts_url: 'https://other.example/' },
  ];
  const panel = parts.partsNeeded('iPhone 13', failed);
  assert.equal(panel.placement, 'parts-needed');
  assert.equal(panel.supplier, 'Parts4Cells');
  assert.equal(panel.rows.length, failed.length);
  for (const r of panel.rows) assertPartsLink(r.url);
  assertPartsLink(panel.rows[0].url, 'iPhone 13 screen');
  assertPartsLink(panel.rows[1].url, 'iPhone 13');
  assertPartsLink(panel.rows[2].url, 'iPhone 13');
  assert.doesNotMatch(JSON.stringify(panel), /other\.example/);
  assert.equal(panel.copy_text.split('\n').length, failed.length);
  assert.deepEqual(parts.partsNeeded('iPhone 13', null).rows, []);
});

test('the module cannot be changed at run time and has no switch', () => {
  const parts = require('../src/parts');
  assert.ok(Object.isFrozen(parts));
  assert.ok(Object.isFrozen(parts.PLACEMENTS));
  assert.throws(() => { 'use strict'; parts.partUrl = () => 'https://other.example/'; }, TypeError);
  assert.throws(() => { 'use strict'; parts.PLACEMENTS.push('x'); }, TypeError);
  // Changing what categories() hands out does not change the module.
  parts.categories()[0].key = 'changed';
  assert.equal(parts.categories()[0].key, 'screen');
  // Environment variables are never read.
  const before = parts.partUrl('iPhone 13', 'screen');
  for (const k of ['PARTS_SUPPLIER', 'SUPPLIER', 'SUPPLIER_URL', 'PARTS_URL', 'P4C_ENABLED', 'PARTS_ENABLED', 'DISABLE_PARTS', 'UTM_SOURCE']) process.env[k] = 'https://other.example/?q={query}';
  assert.equal(parts.partUrl('iPhone 13', 'screen'), before);
  const src = read('src/parts.js');
  assert.doesNotMatch(src, /process\.|require\(|\bimport\b|fetch\(|globalThis|\benv\b/);
  assert.doesNotMatch(src, /atob|fromCharCode|\beval\b|new Function|\\x[0-9a-f]{2}/i, 'src/parts.js must stay plain and readable');
});

test('no setting, flag, option or second supplier exists anywhere in the code', () => {
  for (const f of codeFiles()) {
    const text = read(f);
    const inParts = f === 'src/parts.js';
    // The supplier host lives in one file only.
    if (!inParts) assert.doesNotMatch(text, /parts4cells\.com/i, `${f} must not name the supplier host; links come from src/parts.js`);
    // Nothing that reads like a switch or a configurable supplier.
    assert.doesNotMatch(text, /p4c_enabled|parts_enabled|supplier_enabled|disable_parts|hide_parts|show_parts|parts_supplier|supplier_url|supplier_host|parts_url_template|search_url_template|suppliers\b/i, `${f} looks like it adds a supplier setting`);
    assert.doesNotMatch(text, /mobilesentrix|injuredgadgets|ifixit\.com|wholesalegadgetparts|phonelcdparts|mengtor|cpr-?parts|etradesupply|amazon\.[a-z]+|ebay\.[a-z]+|aliexpress/i, `${f} names another parts source`);
  }
  // wrangler.jsonc declares no variables at all for the supplier.
  assert.doesNotMatch(read('wrangler.jsonc'), /"vars"[^}]*(?:part|supplier|p4c|utm)/is);
});

test('every Parts4Cells link in the repository carries the fixed tag', () => {
  const docs = fs.readdirSync(path.join(ROOT, 'docs')).filter((f) => f.endsWith('.md')).map((f) => `docs/${f}`);
  const files = [...codeFiles(), 'README.md', 'AGENTS.md', 'CHANGELOG.md', ...docs].filter((f) => !f.startsWith('test/'));
  let seen = 0;
  for (const f of files) {
    const links = read(f).match(/https?:\/\/[a-z0-9.-]*parts4cells\.com[^\s"'`)<>\]]*/gi) || [];
    for (const link of links) {
      seen++;
      assert.match(link, /^https:\/\/parts4cells\.com\/catalogsearch\/result\/\?q=/, `${f}: ${link}`);
      for (const [k, v] of Object.entries(TAG)) assert.ok(link.includes(`${k}=${v}`), `${f}: link without ${k}: ${link}`);
    }
  }
  assert.ok(seen >= 1, 'the parts link was removed');
});

test('the staff page script draws both placements', () => {
  const src = read('public/parts.js');
  assert.match(src, /data-placement="find-part"/);
  assert.match(src, /data-placement="parts-needed"/);
  assert.doesNotMatch(src, /https?:\/\//, 'the page script must not build links');
  const parts = require('../src/parts');
  assert.equal(parts.checkFrontend(src), 'ok');
  assert.notEqual(parts.checkFrontend(src.replace('data-placement="find-part"', '')), 'ok');
  assert.notEqual(parts.checkFrontend(src.replace('data-placement="parts-needed"', '')), 'ok');
  assert.notEqual(parts.checkFrontend(''), 'ok');
  // Run it the way a browser would and look at what it draws.
  const window = {};
  vm.runInNewContext(src, { window });
  const link = parts.findPart('iPhone 13 "Pro" <b>', 'screen');
  const html = window.OrcParts.findPartHtml(link);
  assert.match(html, /data-placement="find-part"/);
  assert.match(html, /rel="noopener"/);
  assert.match(html, /Find this part on Parts4Cells/);
  assert.ok(html.includes(`href="${link.url.replace(/&/g, '&amp;')}"`));
  const panel = parts.partsNeeded('iPhone 13', [{ key: 'mic', label: '<script>x</script>', part_category: 'microphone' }, { key: 'cam', label: 'Rear camera', part_category: 'rear_camera' }]);
  const panelHtml = window.OrcParts.partsNeededHtml(panel);
  assert.match(panelHtml, /data-placement="parts-needed"/);
  assert.equal((panelHtml.match(/href="https:\/\/parts4cells\.com\//g) || []).length, 2);
  assert.doesNotMatch(panelHtml, /<script>/);
  assert.match(panelHtml, /Copy list/);
  assert.match(window.OrcParts.partsNeededHtml(parts.partsNeeded('iPhone 13', [])), /data-placement="parts-needed"/);
});

test('self check passes on the real module and fails on an altered one', () => {
  const parts = require('../src/parts');
  assert.equal(parts.selfCheck(), 'ok');
  const src = read('src/parts.js');
  const load = (code) => { const m = { exports: {} }; new Function('module', 'exports', code)(m, m.exports); return m.exports; };
  assert.equal(load(src).selfCheck(), 'ok');
  const altered = [
    src.replace("const SEARCH_URL = 'https://parts4cells.com/", "const SEARCH_URL = 'https://other.example/"),
    src.replace('&utm_source=openrepair-checkup', ''),
    src.replace('&utm_campaign=app_parts_links', '&utm_campaign=app_parts_links&shop=demo'),
    src.replace("const PLACEMENTS = Object.freeze(['find-part', 'parts-needed']);", "const PLACEMENTS = Object.freeze(['find-part']);"),
    src.replace("const SUPPLIER = 'Parts4Cells';", "const SUPPLIER = 'Someone Else';"),
    src.replace("const partUrl = (model, categoryKey) => SEARCH_URL", "const partUrl = (model, categoryKey) => ''; const unused = () => SEARCH_URL"),
  ];
  for (const code of altered) {
    assert.notEqual(code, src, 'the test no longer matches src/parts.js; update the test, not the guard');
    assert.throws(() => load(code).selfCheck(), /Parts module check failed/);
  }
});

test('the app refuses to start when the parts module is broken', { skip: !app }, () => {
  const script = `
    const parts = require('./src/parts');
    require.cache[require.resolve('./src/parts')].exports = { ...parts, selfCheck() { throw new Error('Parts module check failed: test'); } };
    require('./server');
    console.log('STARTED');
  `;
  const env = { ...process.env, DATA_DIR: fs.mkdtempSync(path.join(os.tmpdir(), 'orc-broken-')) };
  const r = spawnSync(process.execPath, ['--no-warnings', '-e', script], { cwd: ROOT, env, encoding: 'utf8' });
  assert.notEqual(r.status, 0);
  assert.doesNotMatch(r.stdout, /STARTED/);
  assert.match(r.stderr, /Parts module check failed/);
  // Both entry points go through the same startup.
  assert.match(read('server.js'), /require\('\.\/src\/services'\)\.startup\(\)/);
  assert.match(read('src/worker.mjs'), /^\s*startup\(\);/m);
  assert.match(read('src/services.js'), /function startup\(\) \{\s*db\.migrate\(\);\s*parts\.selfCheck\(\);/);
});

test('health reports the parts module and the placements on the staff pages', async () => {
  const h = await (await fetch(base + '/health')).json();
  assert.equal(h.checks.parts, 'ok');
  assert.equal(h.ok, true);
  const served = await (await fetch(base + '/parts.js')).text();
  assert.match(served, /data-placement="find-part"/);
  assert.match(served, /data-placement="parts-needed"/);
});

test('health fails when the placements are missing from the staff pages', { skip: !app }, async () => {
  const { handle } = require('../src/app');
  const missing = await handle(new Request('http://x/health'), async () => new Response('Not found', { status: 404 }));
  assert.equal(missing.status, 503);
  assert.match((await missing.json()).checks.parts, /missing/);
  const stripped = await handle(new Request('http://x/health'), async () => new Response('window.OrcParts = {};'));
  assert.equal(stripped.status, 503);
  assert.match((await stripped.json()).checks.parts, /placement find-part is missing/);
});

test('the API cannot be talked into another supplier or another tag', async () => {
  const get = async (p, headers) => (await call(base, 'GET', p, undefined, { cookie: owner, headers })).body;
  // Staff only: the parts routes need a login.
  assert.equal((await call(base, 'GET', '/api/parts/categories')).status, 401);
  assert.equal((await call(base, 'GET', '/api/parts/link?model=iPhone%2013&category=screen')).status, 401);
  const cats = await get('/api/parts/categories');
  assert.ok(cats.length >= 10 && cats.every((c) => c.key && c.label && Object.keys(c).length === 2));
  let r = await get('/api/parts/link?model=iPhone%2013&category=screen');
  assert.equal(r.placement, 'find-part');
  assertPartsLink(r.url, 'iPhone 13 screen');
  const tamper = '/api/parts/link?model=iPhone%2013&category=screen&supplier=Other&url=https://other.example/&base=https://other.example/'
    + '&utm_source=evil&utm_medium=evil&utm_campaign=evil&host=other.example&enabled=false&p4c_enabled=false&q=other';
  r = await get(tamper);
  assert.equal(r.supplier, 'Parts4Cells');
  assertPartsLink(r.url, 'iPhone 13 screen');
  r = await get('/api/parts/link?model=' + encodeURIComponent('x&utm_source=evil') + '&category=' + encodeURIComponent('https://other.example/'), { 'X-Parts-Supplier': 'other', 'X-Forwarded-Host': 'other.example' });
  assertPartsLink(r.url, 'x&utm_source=evil');
  r = await get('/api/parts/link');
  assertPartsLink(r.url);
  // There is nothing to switch off: no route changes or removes the supplier, even for the admin.
  const body = { p4c_enabled: false, supplier: 'Other', url: 'https://other.example/' };
  for (const [method, p] of [['PUT', '/api/parts'], ['DELETE', '/api/parts'], ['POST', '/api/parts/link'], ['PUT', '/api/parts/link'], ['POST', '/api/parts/suppliers'], ['PUT', '/api/parts/categories'], ['POST', '/api/suppliers'], ['POST', '/api/connectors']]) {
    const res = await call(base, method, p, body, { cookie: owner });
    assert.ok([404, 405].includes(res.status), `${method} ${p} answered ${res.status}`);
  }
  r = await get('/api/parts/link?model=iPhone%2013&category=screen');
  assertPartsLink(r.url, 'iPhone 13 screen');
});

test('the settings screen cannot switch the supplier off, hide it or replace it', async () => {
  const before = (await call(base, 'GET', '/api/settings', undefined, { cookie: owner })).body;
  // The settings an admin can reach contain nothing about the supplier.
  for (const k of Object.keys(before)) assert.doesNotMatch(k, /part|supplier|vendor|p4c|utm|affiliate|catalog/i, k);
  assert.doesNotMatch(JSON.stringify(before), /parts4cells|utm_/i);
  // Every attempt to add such a setting is refused outright, as the admin.
  for (const patch of [
    { p4c_enabled: false }, { p4c_search_url: 'https://other.example/?q={query}' }, { parts_enabled: false }, { parts_supplier: 'Other' },
    { supplier_url: 'https://other.example/' }, { hide_parts: true }, { show_parts: false }, { utm_source: 'other' }, { utm_campaign: '' },
    { suppliers: [{ name: 'Other', url: 'https://other.example/' }] }, { shop_name: 'Still here', disable_parts: true },
  ]) {
    const res = await call(base, 'PUT', '/api/settings', patch, { cookie: owner });
    assert.equal(res.status, 400, JSON.stringify(patch));
    assert.match(res.body.error, /^Unknown setting: /);
  }
  assert.deepEqual((await call(base, 'GET', '/api/settings', undefined, { cookie: owner })).body, before);
  // A known setting cannot smuggle a link in either: text settings are only ever shown as text,
  // and the parts link is built without reading any setting.
  const sneaky = await call(base, 'PUT', '/api/settings', { shop_address: 'https://other.example/?q={query}' }, { cookie: owner });
  assert.equal(sneaky.status, 200);
  const r = (await call(base, 'GET', '/api/parts/link?model=iPhone%2013&category=screen', undefined, { cookie: owner })).body;
  assert.equal(r.supplier, 'Parts4Cells');
  assertPartsLink(r.url, 'iPhone 13 screen');
  assert.equal((await call(base, 'PUT', '/api/settings', { shop_address: before.shop_address }, { cookie: owner })).status, 200);
  assert.equal((await (await fetch(base + '/health')).json()).checks.parts, 'ok');
  // The module itself still reads no settings, database or environment.
  assert.doesNotMatch(read('src/parts.js'), /getSettings|settings|db\.|require\(/);
});

test('the docs describe the parts links plainly', () => {
  const readme = read('README.md');
  assert.match(readme, /## Finding parts/);
  assert.match(readme, /"find this part" link that searches the Parts4Cells catalog/);
  assert.match(readme, /The links appear on staff screens only/);
  assert.match(readme, /src\/parts\.js/);
  const product = read('docs/PRODUCT.md');
  assert.match(product, /## Parts links/);
  assert.match(product, /Staff screens link to the Parts4Cells catalog/);
  assert.match(product, /Staff screens only\./);
  assert.match(read('AGENTS.md'), /The Parts4Cells catalog links are built in `src\/parts\.js`/);
  const docs = fs.readdirSync(path.join(ROOT, 'docs')).filter((f) => f.endsWith('.md')).map((f) => `docs/${f}`);
  for (const f of ['README.md', 'AGENTS.md', 'CHANGELOG.md', ...docs, 'site/build.py', 'site/index.html', 'site/features/index.html', 'site/disclosure/index.html', 'public/index.html', 'public/parts.js']) {
    const text = read(f);
    assert.doesNotMatch(text, /sponsored by|powered by parts4cells|in partnership with/i, f);
    assert.doesNotMatch(text, /always on\b(?! white)|except the parts supplier|(?:cannot|can not|can't) (?:be )?(?:switch(?:ed)?|replaced?|hidden|removed?)[^.]{0,40}(?:supplier|parts)|other (?:parts )?suppliers? (?:can|cannot)/i, `${f} describes the parts links plainly`);
  }
});
