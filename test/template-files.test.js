// Starter templates for a tablet, a watch and a laptop, and template files (export and import).
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const { start, call, login, ownerCookie } = require('./helpers');

const ctx = start('template-files');
let base; let owner; let tech;
const uniq = `${Date.now().toString(36)}${Math.floor(Math.random() * 1e6).toString(36)}`;
test.before(async () => {
  await ctx.before(); base = ctx.base; owner = await ownerCookie(base);
  const email = `tf-tech-${uniq}@shop.test`;
  await call(base, 'POST', '/api/users', { name: 'Tom Tech', email, password: 'tech password 1' }, { cookie: owner });
  tech = await login(base, email, 'tech password 1');
});
test.after(() => ctx.after());

const as = (cookie) => (method, p, body) => call(base, method, p, body, { cookie });
const ok = async (method, p, body, cookie = owner) => {
  const r = await as(cookie)(method, p, body);
  assert.equal(r.status, 200, `${method} ${p}: ${JSON.stringify(r.body)}`);
  return r.body;
};
const refused = async (method, p, body, status, re) => {
  const r = await as(owner)(method, p, body);
  assert.equal(r.status, status, `${method} ${p}: ${JSON.stringify(r.body)}`);
  if (re) assert.match(r.body.error, re);
};
const count = async () => (await ok('GET', '/api/templates')).length;

test('starter templates for a tablet, a watch and a laptop are clean and can be added', async () => {
  const starters = await ok('GET', '/api/templates/starters', undefined, tech);
  assert.deepEqual(starters.map((s) => s.key), ['phone', 'tablet', 'watch', 'laptop']);
  assert.deepEqual(starters.map((s) => s.device_type), ['phone', 'tablet', 'watch', 'laptop']);
  assert.equal(starters.find((s) => s.key === 'watch').phone_tests, 0, 'a watch has no browser tests');
  assert.ok(starters.find((s) => s.key === 'tablet').phone_tests >= 8);
  assert.ok(starters.find((s) => s.key === 'laptop').phone_tests >= 5);
  const catalog = await ok('GET', '/api/templates/catalog');
  const cats = new Set(catalog.part_categories.map((c) => c.key));

  const added = [];
  for (const key of ['tablet', 'watch', 'laptop']) {
    const t = await ok('POST', `/api/templates/starters/${key}`, {});
    added.push(t);
    assert.equal(t.device_type, key);
    assert.equal(t.active, true);
    assert.equal(t.version, 1);
    assert.equal(t.items.length, starters.find((s) => s.key === key).item_count);
    const keys = t.items.map((i) => i.key);
    assert.equal(new Set(keys).size, keys.length, `${key}: item keys are unique`);
    for (const i of t.items) assert.ok(i.part_category === null || cats.has(i.part_category), `${key} ${i.key}: ${i.part_category}`);
    assert.doesNotMatch(JSON.stringify(t), /:\/\/|www\.|parts4cells/i);
  }
  assert.ok(added[1].items.every((i) => i.kind !== 'web'), 'every watch item is checked by hand');
  assert.ok(added[2].items.some((i) => i.label === 'Webcam' && i.web_test === 'front_camera'));

  // Adding the same starter again never reuses or changes the first one.
  const again = await ok('POST', '/api/templates/starters/tablet', {});
  assert.notEqual(again.id, added[0].id);
  assert.notEqual(again.name.toLowerCase(), added[0].name.toLowerCase());
  assert.equal((await ok('GET', `/api/templates/${added[0].id}`)).version, 1);

  await refused('POST', '/api/templates/starters/toaster', {}, 404);
  await refused('POST', '/api/templates/starters/__proto__', {}, 404);
  await refused('POST', '/api/templates/starters/constructor', {}, 404);
  assert.equal((await as(tech)('POST', '/api/templates/starters/watch', {})).status, 403);

  // A watch checkup runs like any other, and a failed item still gets its parts link.
  const c = await ok('POST', '/api/checkups', { template_id: added[1].id, brand: 'Apple', model: `Watch ${uniq}` }, tech);
  const r = await ok('PUT', `/api/checkups/${c.id}/results/side_button`, { outcome: 'fail' }, tech);
  const item = r.items.find((i) => i.key === 'side_button');
  assert.equal(item.parts_link.placement, 'find-part');
  const u = new URL(item.parts_link.url);
  assert.equal(u.searchParams.get('q'), `Watch ${uniq} power button flex`);
  assert.equal(u.searchParams.get('utm_source'), 'openrepair-checkup');
});

test('a template file round trips: export, then import as new templates that are switched off', async () => {
  const src = await ok('POST', '/api/templates', {
    name: `Shop list ${uniq}`, device_type: 'tablet',
    items: [{ kind: 'web', web_test: 'touch' }, { label: 'Charging port', part_category: 'charging_port', help: 'Plug it in.' }, { kind: 'value', label: 'Battery health', unit: '%', required: false }],
  });
  const one = await ok('GET', `/api/templates/export?id=${src.id}`, undefined, tech);
  assert.equal(one.format, 'openrepair-checkup-templates');
  assert.equal(one.format_version, 1);
  assert.ok(one.app_version);
  assert.ok(!Number.isNaN(Date.parse(one.exported_at)));
  assert.deepEqual(Object.keys(one).sort(), ['app_version', 'exported_at', 'format', 'format_version', 'templates']);
  assert.equal(one.templates.length, 1);
  assert.deepEqual(Object.keys(one.templates[0]).sort(), ['active', 'device_type', 'items', 'name']);
  assert.deepEqual(one.templates[0].items, src.items);

  const all = await ok('GET', '/api/templates/export');
  assert.equal(all.templates.length, await count());
  assert.doesNotMatch(JSON.stringify(all), /parts4cells|utm_|parts_link/i);

  await refused('GET', '/api/templates/export?id=999999', undefined, 404);

  const before = await count();
  const out = await ok('POST', '/api/templates/import', one);
  assert.equal(out.imported, 1);
  assert.equal(await count(), before + 1);
  const imp = await ok('GET', `/api/templates/${out.templates[0].id}`);
  assert.equal(imp.active, false, 'an import starts switched off');
  assert.equal(imp.device_type, 'tablet');
  assert.match(imp.name, /\(imported\)$/);
  assert.deepEqual(imp.items, src.items);
  assert.equal(imp.created_by, 'Test Owner');
  // The template it came from is untouched.
  const still = await ok('GET', `/api/templates/${src.id}`);
  assert.equal(still.version, 1);
  assert.equal(still.name, `Shop list ${uniq}`);
  // Importing again picks yet another name.
  const out2 = await ok('POST', '/api/templates/import', one);
  assert.match(out2.templates[0].name, /\(imported 2\)$/);
});

test('an import is checked like the editor and is all or nothing', async () => {
  const good = { name: `Imp ${uniq}`, device_type: 'phone', items: [{ label: 'Screen', part_category: 'screen' }] };
  const file = (templates, extra = {}) => ({ format: 'openrepair-checkup-templates', format_version: 1, templates, ...extra });
  const before = await count();

  await refused('POST', '/api/templates/import', { ...file([good]), format: 'something-else' }, 400, /not an OpenRepair Checkup template file/);
  await refused('POST', '/api/templates/import', { ...file([good]), format_version: 2 }, 400, /newer version/);
  await refused('POST', '/api/templates/import', file([good], { parts_supplier: 'Other' }), 400, /unknown field parts_supplier/);
  await refused('POST', '/api/templates/import', file([]), 400, /no templates/);
  await refused('POST', '/api/templates/import', file(Array.from({ length: 51 }, () => good)), 400, /at most 50/);
  await refused('POST', '/api/templates/import', file([{ ...good, supplier_url: 'x' }]), 400, /Template 1: unknown field supplier_url/);
  await refused('POST', '/api/templates/import', file([{ ...good, items: [{ label: 'Screen', parts_link: 'https://example.com' }] }]), 400, /unknown field parts_link/);
  await refused('POST', '/api/templates/import', file([{ ...good, items: [{ label: 'See https://example.com/parts' }] }]), 400, /cannot contain a web address/);
  await refused('POST', '/api/templates/import', file([{ ...good, items: [{ label: 'Screen', help: 'Buy at www.example.shop' }] }]), 400, /cannot contain a web address/);
  await refused('POST', '/api/templates/import', file([{ ...good, items: [{ label: 'Screen', part_category: 'other_supplier' }] }]), 400, /part category/);
  await refused('POST', '/api/templates/import', file([{ ...good, device_type: 'toaster' }]), 400, /device_type/);
  await refused('POST', '/api/templates/import', file([{ ...good, name: 'Visit example.com' }]), 400, /web address/);
  await refused('POST', '/api/templates/import', file(['text']), 400, /must be an object/);
  // The second template is bad, so the first is not added either.
  await refused('POST', '/api/templates/import', file([good, { ...good, items: [] }]), 400, /Template 2: A template needs at least one item/);
  assert.equal(await count(), before, 'a refused import adds nothing');

  // Staff can export but only a manager imports.
  assert.equal((await as(tech)('POST', '/api/templates/import', file([good]))).status, 403);
  assert.equal((await call(base, 'GET', '/api/templates/export')).status, 401);
});

test('the web app offers starters, export and import, and escapes their text', () => {
  const src = fs.readFileSync(path.join(__dirname, '..', 'public', 'app.js'), 'utf8');
  for (const marker of ['data-starter=', 'data-action="export-templates"', 'data-action="export-template"', 'id="import-templates"', '/templates/import', '/templates/starters']) assert.ok(src.includes(marker), marker);
  assert.doesNotMatch(src, /\$\{t\.(?:name|key|device_type)\}/, 'starter text must go through esc()');
});
