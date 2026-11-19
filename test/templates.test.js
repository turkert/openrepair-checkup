// Test templates: the default phone template, editing, versions and the guards on items.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const { start, call, login, ownerCookie } = require('./helpers');

const ctx = start('templates');
const { app } = ctx;
let base; let owner;
test.before(async () => { await ctx.before(); base = ctx.base; owner = await ownerCookie(base); });
test.after(() => ctx.after());

const uniq = `${Date.now().toString(36)}${Math.floor(Math.random() * 1e6).toString(36)}`;
const asOwner = (method, p, body) => call(base, method, p, body, { cookie: owner });
const ok = async (method, p, body) => {
  const r = await asOwner(method, p, body);
  assert.equal(r.status, 200, `${method} ${p}: ${JSON.stringify(r.body)}`);
  return r.body;
};

test('a new copy comes with a default phone template', async () => {
  const list = await ok('GET', '/api/templates');
  const phone = list.find((t) => t.name === 'Phone' && t.device_type === 'phone');
  assert.ok(phone, 'the default phone template is missing');
  assert.equal(phone.active, true);
  const t = await ok('GET', `/api/templates/${phone.id}`);
  const keys = t.items.map((i) => i.key);
  for (const k of ['touch_screen_and_multitouch', 'loudspeaker', 'microphone', 'front_camera', 'rear_camera', 'ear_speaker', 'power_button', 'battery_health', 'battery_cycles']) assert.ok(keys.includes(k), k);
  assert.equal(new Set(keys).size, keys.length, 'item keys are unique');
  // Every web test the phone can run is in it, and the rest is manual or a value.
  const web = t.items.filter((i) => i.kind === 'web').map((i) => i.web_test).sort();
  const catalog = await ok('GET', '/api/templates/catalog');
  assert.deepEqual(web, catalog.web_tests.map((w) => w.key).sort());
  assert.ok(t.items.some((i) => i.kind === 'manual'));
  const battery = t.items.find((i) => i.key === 'battery_health');
  assert.equal(battery.kind, 'value');
  assert.equal(battery.unit, '%');
  // Items point at fixed part categories or none, never at a link.
  const cats = new Set(catalog.part_categories.map((c) => c.key));
  for (const i of t.items) {
    assert.ok(i.part_category === null || cats.has(i.part_category), `${i.key}: ${i.part_category}`);
    assert.deepEqual(Object.keys(i).sort(), ['help', 'key', 'kind', 'label', 'part_category', 'required', 'unit', 'web_test'], i.key);
  }
  assert.doesNotMatch(JSON.stringify(t), /:\/\/|www\./);
});

test('the default template is added once and not again', { skip: !app }, () => {
  const S = require('../src/services');
  const db = require('../src/db');
  const before = db.all('SELECT COUNT(*) AS n FROM templates')[0].n;
  S.startup();
  S.startup();
  assert.equal(db.all('SELECT COUNT(*) AS n FROM templates')[0].n, before);
});

test('the catalog lists the fixed choices for the editor', async () => {
  const c = await ok('GET', '/api/templates/catalog');
  assert.deepEqual(c.kinds, ['web', 'manual', 'value']);
  assert.deepEqual(c.device_types, ['phone', 'tablet', 'watch', 'laptop', 'other']);
  assert.ok(c.web_tests.length >= 10);
  assert.ok(c.part_categories.length >= 10);
  for (const w of c.web_tests) assert.ok(w.part_category === null || c.part_categories.some((p) => p.key === w.part_category), w.key);
});

test('a manager creates and edits a template, and every items change is a new version', async () => {
  const t = await ok('POST', '/api/templates', {
    name: `Tablet ${uniq}`, device_type: 'tablet',
    items: [{ kind: 'web', web_test: 'touch' }, { label: 'Charging port', part_category: 'charging_port' }, { kind: 'value', label: 'Battery health', unit: '%' }],
  });
  assert.equal(t.version, 1);
  assert.equal(t.device_type, 'tablet');
  assert.deepEqual(t.items.map((i) => i.key), ['touch_screen_and_multitouch', 'charging_port', 'battery_health']);
  assert.equal(t.items[0].label, 'Touch screen and multitouch', 'a phone test takes its name from the list when none is given');
  assert.equal(t.items[0].part_category, null, 'no part category unless the shop picks one');
  assert.equal(t.items[1].kind, 'manual');
  assert.equal(t.items[1].required, true);

  // Renaming or switching it off does not make a version.
  let u = await ok('PUT', `/api/templates/${t.id}`, { name: `Tablet ${uniq} B` });
  assert.equal(u.version, 1);
  // Saving the same items again does not either.
  u = await ok('PUT', `/api/templates/${t.id}`, { items: t.items });
  assert.equal(u.version, 1);
  // New items do.
  const items2 = [...t.items.slice(1), t.items[0], { label: 'Stylus', required: false }];
  u = await ok('PUT', `/api/templates/${t.id}`, { items: items2 });
  assert.equal(u.version, 2);
  assert.deepEqual(u.items.map((i) => i.key), ['charging_port', 'battery_health', 'touch_screen_and_multitouch', 'stylus']);

  // The old version is still there, unchanged.
  const v1 = await ok('GET', `/api/templates/${t.id}?version=1`);
  assert.equal(v1.version, 1);
  assert.equal(v1.current_version, 2);
  assert.deepEqual(v1.items, t.items);
  const vs = await ok('GET', `/api/templates/${t.id}/versions`);
  assert.deepEqual(vs.map((v) => v.version), [2, 1]);
  assert.deepEqual(vs.map((v) => v.item_count), [4, 3]);
  assert.equal(vs[0].created_by, 'Test Owner');
  assert.equal((await asOwner('GET', `/api/templates/${t.id}?version=9`)).status, 404);
  assert.equal((await asOwner('GET', `/api/templates/${t.id}?version=x`)).status, 404);
  assert.equal((await asOwner('GET', '/api/templates/999999')).status, 404);

  // Switched off templates stay listed for managers and drop out of the active list.
  await ok('PUT', `/api/templates/${t.id}`, { active: false });
  assert.ok((await ok('GET', '/api/templates')).some((x) => x.id === t.id && !x.active));
  assert.ok(!(await ok('GET', '/api/templates?active=1')).some((x) => x.id === t.id));

  // Copying makes a new template at version 1 with the same items.
  const c = await ok('POST', `/api/templates/${t.id}/copy`, {});
  assert.notEqual(c.id, t.id);
  assert.equal(c.version, 1);
  assert.equal(c.name, `Copy of Tablet ${uniq} B`);
  assert.deepEqual(c.items, u.items);
});

test('templates cannot hold a link, a setting or anything outside the fixed lists', async () => {
  const good = { name: `Guard ${uniq}`, items: [{ label: 'Screen', part_category: 'screen' }] };
  const t = await ok('POST', '/api/templates', good);
  const bad = [
    // Links in any text field.
    { ...good, items: [{ label: 'See https://other.example/part' }] },
    { ...good, items: [{ label: 'Buy at www.other.example' }] },
    { ...good, items: [{ label: 'Screen', help: 'Order from other-store.com' }] },
    { ...good, items: [{ label: 'Screen', help: '<a href="x">here</a>' }] },
    { ...good, items: [{ kind: 'value', label: 'Health', unit: 'http://x' }] },
    { ...good, name: 'Parts from https://other.example/' },
    // Fields a template item does not have.
    { ...good, items: [{ label: 'Screen', url: 'https://other.example/' }] },
    { ...good, items: [{ label: 'Screen', parts_url: 'https://other.example/' }] },
    { ...good, items: [{ label: 'Screen', link: 'x' }] },
    { ...good, items: [{ label: 'Screen', supplier: 'Other' }] },
    { ...good, supplier: 'Other' },
    { ...good, p4c_enabled: false },
    // Part categories only from the fixed list.
    { ...good, items: [{ label: 'Screen', part_category: 'https://other.example/' }] },
    { ...good, items: [{ label: 'Screen', part_category: 'made_up' }] },
    { ...good, items: [{ label: 'Screen', part_category: { url: 'x' } }] },
    // Kinds, phone tests and device types only from the fixed lists.
    { ...good, items: [{ kind: 'script', label: 'x' }] },
    { ...good, items: [{ kind: 'web', web_test: 'made_up' }] },
    { ...good, items: [{ kind: 'manual', label: 'x', web_test: 'touch' }] },
    { ...good, items: [{ kind: 'manual', label: 'x', unit: '%' }] },
    { ...good, device_type: 'toaster' },
    // Shape and size.
    { ...good, items: [] },
    { ...good, items: 'Screen' },
    { ...good, items: [null] },
    { ...good, items: Array.from({ length: 101 }, (_, i) => ({ label: `Item ${i}` })) },
    { ...good, items: [{ label: '' }] },
    { ...good, items: [{ label: 'A', key: 'Bad Key!' }] },
    { ...good, items: [{ label: 'A', key: 'same' }, { label: 'B', key: 'same' }] },
    { ...good, name: '' },
  ];
  for (const body of bad) {
    let r = await asOwner('POST', '/api/templates', body);
    assert.equal(r.status, 400, `create ${JSON.stringify(body).slice(0, 120)}`);
    assert.ok(r.body.error && !/SQL|constraint/i.test(r.body.error), r.body.error);
    r = await asOwner('PUT', `/api/templates/${t.id}`, body);
    assert.equal(r.status, 400, `update ${JSON.stringify(body).slice(0, 120)}`);
  }
  // Nothing was changed by the refused updates.
  const after = await ok('GET', `/api/templates/${t.id}`);
  assert.equal(after.version, 1);
  assert.equal(after.name, good.name);
  // Plain text that only looks a bit like a domain is fine.
  const fine = await ok('PUT', `/api/templates/${t.id}`, { items: [{ label: 'Screen (incl. touch)', help: 'Check e.g. corners, then edges.' }] });
  assert.equal(fine.version, 2);
  // Same label twice gets its own key.
  const twice = await ok('PUT', `/api/templates/${t.id}`, { items: [{ label: 'Button' }, { label: 'Button' }] });
  assert.deepEqual(twice.items.map((i) => i.key), ['button', 'button_2']);
});

test('a template item that fails gets a find this part link from the fixed module', async () => {
  // Templates only carry a category key; the link always comes from src/parts.js.
  const t = await ok('POST', '/api/templates', { name: `Link ${uniq}`, items: [{ label: 'Ear speaker', part_category: 'ear_speaker' }, { label: 'Shop check' }] });
  for (const item of t.items) {
    const q = new URLSearchParams({ model: 'iPhone 13' });
    if (item.part_category) q.set('category', item.part_category);
    const link = await ok('GET', `/api/parts/link?${q}`);
    const u = new URL(link.url);
    assert.equal(u.origin, 'https://parts4cells.com');
    assert.equal(u.searchParams.get('utm_source'), 'openrepair-checkup');
    assert.equal(u.searchParams.get('q'), item.part_category ? 'iPhone 13 ear speaker' : 'iPhone 13');
  }
});

test('roles: a tech reads templates, a manager or API key changes them', async () => {
  const email = `tmpl-tech-${uniq}@shop.test`;
  await ok('POST', '/api/users', { name: 'Tina', email, password: 'tech password 1' });
  const tech = await login(base, email, 'tech password 1');
  const list = (await call(base, 'GET', '/api/templates', undefined, { cookie: tech }));
  assert.equal(list.status, 200);
  const id = list.body[0].id;
  assert.equal((await call(base, 'GET', `/api/templates/${id}`, undefined, { cookie: tech })).status, 200);
  assert.equal((await call(base, 'GET', '/api/templates/catalog', undefined, { cookie: tech })).status, 200);
  assert.equal((await call(base, 'POST', '/api/templates', { name: 'X', items: [{ label: 'A' }] }, { cookie: tech })).status, 403);
  assert.equal((await call(base, 'PUT', `/api/templates/${id}`, { name: 'X' }, { cookie: tech })).status, 403);
  assert.equal((await call(base, 'POST', `/api/templates/${id}/copy`, {}, { cookie: tech })).status, 403);
  // Signed out: nothing.
  assert.equal((await call(base, 'GET', '/api/templates')).status, 401);
  // An API key acts as a manager.
  const { key } = await ok('POST', '/api/api-keys', { name: 'Templates' });
  const r = await call(base, 'POST', '/api/templates', { name: `By key ${uniq}`, items: [{ label: 'A' }] }, { key });
  assert.equal(r.status, 200);
  assert.equal((await call(base, 'GET', `/api/templates/${r.body.id}/versions`, undefined, { key })).body[0].created_by, 'API: Templates');
});

test('the web app has a template editor that escapes text', () => {
  const src = fs.readFileSync(path.join(__dirname, '..', 'public', 'app.js'), 'utf8');
  for (const marker of ['id="template-form"', 'data-action="add-item"', 'data-move="up"', 'data-move="down"', 'data-action="copy-template"', "'templates'"]) assert.ok(src.includes(marker), marker);
  assert.doesNotMatch(src, /\$\{(?:t|i|item|v)\.(?:name|label|help|unit|key|created_by)\}/, 'template text must go through esc()');
  assert.doesNotMatch(src, /parts4cells/i);
});
