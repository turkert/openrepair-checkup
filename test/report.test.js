// The intake report: the API, the parts needed panel (staff only, never printed) and the
// report page itself.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { start, call, login, ownerCookie } = require('./helpers');
const parts = require('../src/parts');

const ctx = start('report');
let base; let owner; let tech; let phone;
const uniq = `${Date.now().toString(36)}${Math.floor(Math.random() * 1e6).toString(36)}`;
const ROOT = path.join(__dirname, '..');
const read = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8');

const as = (cookie) => (method, p, body) => call(base, method, p, body, { cookie });
const ok = async (r) => { const res = await r; assert.equal(res.status, 200, JSON.stringify(res.body)); return res.body; };
const INK = [[[0.1, 0.6], [0.2, 0.3], [0.3, 0.7], [0.4, 0.35], [0.5, 0.6]], [[0.55, 0.5], [0.65, 0.45], [0.75, 0.55], [0.85, 0.4]]];

test.before(async () => {
  await ctx.before(); base = ctx.base;
  owner = await ownerCookie(base);
  const email = `tech-${uniq}@shop.test`;
  await ok(as(owner)('POST', '/api/users', { name: 'Rey Report', email, password: 'tech password 1', role: 'tech' }));
  tech = await login(base, email, 'tech password 1');
  phone = (await ok(as(owner)('GET', '/api/templates'))).find((t) => t.name === 'Phone' && t.device_type === 'phone');
});
test.after(() => ctx.after());

async function completed(model) {
  const c = await ok(as(tech)('POST', '/api/checkups', { template_id: phone.id, brand: 'Apple', model, imei_serial: '490154203237518', ticket_ref: `T-${uniq}`, customer_name: 'Jo <b>Customer</b>' }));
  await ok(as(tech)('PUT', `/api/checkups/${c.id}/marks`, { marks: [{ side: 'back', x: 0.5, y: 0.5, kind: 'crack', note: 'corner' }] }));
  for (const key of c.summary.required_missing) {
    const fail = key === 'loudspeaker' || key.startsWith('touch');
    await ok(as(tech)('PUT', `/api/checkups/${c.id}/results/${key}`, { outcome: fail ? 'fail' : 'pass', note: fail ? 'no sound <i>at all</i>' : '' }));
  }
  return ok(as(tech)('POST', `/api/checkups/${c.id}/complete`, {}));
}

test('the report needs a signed in user and a completed intake checkup', async () => {
  const open = await ok(as(tech)('POST', '/api/checkups', { template_id: phone.id, model: `Pixel 6 ${uniq}` }));
  const r1 = await as(tech)('GET', `/api/checkups/${open.id}/report`);
  assert.equal(r1.status, 409);
  assert.match(r1.body.error, /Complete the checkup/);
  assert.equal((await as(tech)('GET', '/api/checkups/999999/report')).status, 404);
  assert.equal((await call(base, 'GET', `/api/checkups/${open.id}/report`)).status, 401);
});

test('the report has the shop, the device, every item, the history and the parts needed panel', async () => {
  const before = await ok(as(owner)('GET', '/api/settings'));
  // Against a shared running copy (TEST_URL) other test files read the shop name, so it is put back.
  await ok(as(owner)('PUT', '/api/settings', { shop_name: `Fix Shop ${uniq}`, shop_phone: '555 0100', shop_address: '1 Main Street' }));
  const model = `iPhone 13 ${uniq}`;
  const c = await completed(model);
  const r = await ok(as(tech)('GET', `/api/checkups/${c.id}/report`));
  await ok(as(owner)('PUT', '/api/settings', { shop_name: before.shop_name, shop_phone: before.shop_phone, shop_address: before.shop_address }));
  assert.equal(r.kind, 'intake');
  assert.equal(r.shop.name, `Fix Shop ${uniq}`);
  assert.equal(r.shop.phone, '555 0100');
  assert.deepEqual(Object.keys(r.shop).sort(), ['accent', 'address', 'email', 'footer', 'language', 'logo', 'logo_height', 'logo_width', 'name', 'phone', 'show_qr', 'timezone']);
  assert.equal(r.checkup.id, c.id);
  assert.equal(r.checkup.imei_serial, '490154203237518');
  assert.equal(r.checkup.items.length, c.items.length);
  assert.equal(r.checkup.damage_marks.length, 1);
  assert.equal(r.signature, null);
  assert.deepEqual(r.history.map((e) => e.action), ['completed']);

  // The only supplier links in the report are in the parts needed panel.
  const panel = r.parts_needed;
  assert.equal(panel.placement, 'parts-needed');
  assert.equal(panel.supplier, 'Parts4Cells');
  assert.deepEqual(panel.rows.map((x) => x.item_key).sort(), ['loudspeaker', 'touch_screen_and_multitouch']);
  for (const row of panel.rows) assert.ok(parts.isPartsLink(row.url), row.url);
  assert.ok(panel.rows.find((x) => x.item_key.startsWith('touch')).query.endsWith('screen'));
  const withoutPanel = JSON.stringify({ ...r, parts_needed: null });
  assert.doesNotMatch(withoutPanel, /parts4cells|parts_link/i);

  // An API key can read it too.
  const key = (await ok(as(owner)('POST', '/api/api-keys', { name: `report ${uniq}` }))).key;
  assert.equal((await call(base, 'GET', `/api/checkups/${c.id}/report`, undefined, { key })).status, 200);
});

test('after signing the report carries the signature and the record hash, and reading it changes nothing', async () => {
  const c = await completed(`Galaxy A54 ${uniq}`);
  await ok(as(tech)('POST', `/api/checkups/${c.id}/signature`, { signer_name: 'Jo Customer', strokes: INK, agree: true }));
  const r1 = await ok(as(tech)('GET', `/api/checkups/${c.id}/report`));
  assert.equal(r1.signature.signer_name, 'Jo Customer');
  assert.match(r1.signature.content_hash, /^[0-9a-f]{64}$/);
  assert.equal(r1.signature.intact, true);
  assert.equal(r1.checkup.locked, true);
  assert.deepEqual(r1.history.map((e) => e.action), ['completed', 'signed']);
  const r2 = await ok(as(tech)('GET', `/api/checkups/${c.id}/report`));
  assert.equal(r2.signature.content_hash, r1.signature.content_hash);
  assert.equal(r2.signature.intact, true);
  assert.equal(r2.history.length, 2, 'reading the report adds nothing to the history');
});

test('the printed copy carries no supplier links: the panel and buttons are hidden for print', () => {
  const css = read('public/report.css');
  const print = css.slice(css.indexOf('@media print'));
  assert.ok(css.includes('@media print'), 'report.css has a print section');
  assert.match(print, /\[data-placement="parts-needed"\][^{]*\{[^}]*display:\s*none\s*!important/);
  assert.match(print, /\[data-placement="find-part"\]/);
  assert.match(print, /\.no-print/);
  assert.doesNotMatch(css, /@page\s*\{[^}]*size/, 'no fixed paper size, so A4 and Letter both work');
  const js = read('public/report.js');
  assert.doesNotMatch(js, /parts4cells|https?:\/\//i, 'the report page builds no links of its own');
  assert.match(js, /class="no-print" data-parts/);
  assert.match(js, /OrcParts\.partsNeededHtml/);
  assert.doesNotMatch(js, /findPartHtml|parts_link/, 'no find-part links on the report');
  const html = read('public/report.html');
  const order = [...html.matchAll(/<script src="\/([^"]+)"><\/script>/g)].map((m) => m[1]);
  assert.deepEqual(order, ['parts.js', 'qr.js', 'photos.js', 'signature.js', 'i18n.js', 'locales/en.js', 'locales/tr.js', 'report.js']);
  assert.doesNotMatch(html, /<script>|onclick=|style="/);
  assert.match(read('public/app.js'), /href="\/report\.html\?id=\$\{esc\(c\.id\)\}"/);
});

// Runs the page the way a browser would, with a tiny stand-in for the DOM, and checks what
// it draws.
test('the report page escapes every text and draws the panel only in the staff-only box', async () => {
  const nodes = {};
  const el = (name) => (nodes[name] = nodes[name] || { innerHTML: '', textContent: '', addEventListener() {}, querySelector: (s) => el(s) });
  const box = el('report');
  box.querySelector = (s) => el(s);
  const evil = '<img src=x onerror=alert(1)>';
  const panel = parts.partsNeeded('iPhone 13', [{ key: 'touch', label: evil, part_category: 'screen' }]);
  const report = {
    kind: 'intake', generated_at: '2026-11-27T10:00:00.000Z',
    shop: { name: evil, phone: evil, email: '', address: '', timezone: 'Europe/London' },
    checkup: {
      id: 7, stage: 'intake', status: 'completed', locked: true, signed_at: '2026-11-27T10:00:00.000Z',
      brand: evil, model: evil, imei_serial: evil, ticket_ref: evil, customer_name: evil, customer_phone: '',
      template: { id: 1, name: evil, version: 1 }, created_by: evil, created_at: '2026-11-27 09:00:00', completed_at: '2026-11-27 09:30:00',
      summary: { pass: 0, fail: 1, not_tested: 0, not_supported: 0, no_answer: 0 },
      damage_marks: [{ side: 'front', x: 0.5, y: 0.5, kind: 'crack', note: evil }],
      photos: [{ id: 3, slot: 'front', source: 'staff', width: 10, height: 10 }],
      items: [{ key: 'touch', label: evil, kind: 'web', required: true, unit: '', outcome: 'fail', value: null, note: evil, source: 'device', updated_by: '', detail: { missed: 3, [evil]: evil } }],
    },
    signature: { signer_name: evil, strokes: INK, aspect: 3, terms_text: evil, signed_by: evil, signed_at: '2026-11-27T10:00:00.000Z', content_hash: 'a'.repeat(64), intact: true },
    history: [{ id: 1, action: 'note', detail: evil, actor: evil, created_at: '2026-11-27T10:05:00.000Z' }],
    parts_needed: panel,
  };
  const context = {
    URLSearchParams, Number, Date, Intl, JSON, String, Object, Array, Math,
    location: { search: '?id=7' },
    document: { getElementById: () => box, title: '' },
    fetch: async () => ({ status: 200, ok: true, json: async () => report }),
    navigator: {},
    print() {},
  };
  context.window = context;
  vm.createContext(context);
  for (const f of ['parts.js', 'qr.js', 'photos.js', 'signature.js', 'i18n.js', 'locales/en.js', 'report.js']) vm.runInContext(read(`public/${f}`), context, { filename: f });
  await new Promise((r) => setImmediate(r));
  const page = box.innerHTML;
  assert.match(page, /Device check at drop-off/);
  assert.doesNotMatch(page, /<img src=x/, 'user text is escaped');
  assert.ok(page.includes('&lt;img src=x onerror=alert(1)&gt;'));
  assert.doesNotMatch(page, /parts4cells/i, 'the report body carries no supplier link');
  assert.match(page, /a{64}/, 'the full record hash is shown');
  const staffBox = nodes['[data-parts]'].innerHTML;
  assert.match(staffBox, /data-placement="parts-needed"/);
  assert.match(staffBox, /utm_source=openrepair-checkup/);
  assert.doesNotMatch(staffBox, /<img src=x/);
  assert.match(nodes['[data-signature]'].innerHTML, /<svg class="signature-image"/);
  assert.equal(context.OrcReport.detailText({ missed: 3, ok: true, list: [1, 2], deep: { a: 1 } }), 'missed: 3, ok: yes, list: 2 listed');
  assert.equal(context.OrcReport.when('2026-11-27 09:00:00', 'UTC').includes('2026'), true);
});
