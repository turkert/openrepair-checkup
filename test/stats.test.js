// Reports and statistics: fail rates by test and model, per technician and per day.
const test = require('node:test');
const assert = require('node:assert');
const { start, call, login, ownerCookie } = require('./helpers');

const ctx = start('stats');
let base; let owner; let tech; let key; let tpl;
const uniq = `${Date.now().toString(36)}${Math.floor(Math.random() * 1e6).toString(36)}`;
const TECH = `Sam Stats ${uniq}`;
// Starts like a spreadsheet formula on purpose, to check the CSV quoting.
const MODEL = `=Stat ${uniq}`;
const CUSTOMER = `Cora Customer ${uniq}`;
const PHONE = `555 ${Math.floor(Math.random() * 9000) + 1000}`;
const SERIAL = `ST-${uniq}`.toUpperCase();
const L = { speaker: `Speaker ${uniq}`, wifi: `WiFi ${uniq}`, face: `Face ${uniq}` };
const INK = [[[0.1, 0.6], [0.2, 0.3], [0.3, 0.7], [0.4, 0.35], [0.5, 0.6]], [[0.55, 0.5], [0.65, 0.45], [0.75, 0.55], [0.85, 0.4]]];

const as = (cookie) => (method, p, body) => call(base, method, p, body, { cookie });
const ok = async (r) => { const res = await r; assert.equal(res.status, 200, JSON.stringify(res.body)); return res.body; };
const refused = async (r, status, msg) => {
  const res = await r;
  assert.equal(res.status, status, JSON.stringify(res.body));
  if (msg) assert.match(res.body.error, msg);
  return res.body;
};
const keyOf = (c, label) => c.items.find((i) => i.label === label).key;
const stats = (qs = {}) => ok(as(owner)('GET', `/api/stats?${new URLSearchParams(qs)}`));
const techRow = (r) => r.technicians.find((t) => t.name === TECH);
const testRow = (r, label) => r.tests.find((t) => t.label === label);

async function answer(id, answers) {
  const c = await ok(as(tech)('GET', `/api/checkups/${id}`));
  for (const [label, outcome] of Object.entries(answers)) await ok(as(tech)('PUT', `/api/checkups/${id}/results/${keyOf(c, label)}`, { outcome }));
}

test.before(async () => {
  await ctx.before(); base = ctx.base;
  owner = await ownerCookie(base);
  const email = `stats-${uniq}@shop.test`;
  await ok(as(owner)('POST', '/api/users', { name: TECH, email, password: 'tech password 1', role: 'tech' }));
  tech = await login(base, email, 'tech password 1');
  key = (await ok(as(owner)('POST', '/api/api-keys', { name: `Stats key ${uniq}` }))).key;
  tpl = await ok(as(owner)('POST', '/api/templates', {
    name: `Stats test ${uniq}`, device_type: 'phone',
    items: [{ label: L.speaker, part_category: 'loudspeaker' }, { label: L.wifi }, { label: L.face }],
  }));

  // 1: drop-off with one fail and one not tested, signed; then its pickup, where the
  // Wi-Fi item that passed at drop-off fails (flagged).
  const a = await ok(as(tech)('POST', '/api/checkups', { template_id: tpl.id, model: MODEL, imei_serial: SERIAL, customer_name: CUSTOMER, customer_phone: PHONE }));
  await answer(a.id, { [L.speaker]: 'fail', [L.wifi]: 'pass', [L.face]: 'not_tested' });
  await ok(as(tech)('POST', `/api/checkups/${a.id}/complete`, {}));
  await ok(as(tech)('POST', `/api/checkups/${a.id}/signature`, { signer_name: CUSTOMER, strokes: INK, agree: true }));
  const p = await ok(as(tech)('POST', `/api/checkups/${a.id}/pickup`, {}));
  await answer(p.id, { [L.speaker]: 'pass', [L.wifi]: 'fail', [L.face]: 'pass' });
  await ok(as(tech)('POST', `/api/checkups/${p.id}/complete`, {}));
  // 2: a drop-off still open.
  const b = await ok(as(tech)('POST', '/api/checkups', { template_id: tpl.id, model: MODEL, customer_name: CUSTOMER }));
  await answer(b.id, { [L.speaker]: 'pass' });
});
test.after(() => ctx.after());

test('only managers, admins and API keys see the reports', async () => {
  await refused(as(tech)('GET', '/api/stats'), 403, /manager/);
  await refused(as(tech)('GET', '/api/stats.csv'), 403, /manager/);
  const r = await call(base, 'GET', '/api/stats', undefined, { key });
  assert.equal(r.status, 200);
});

test('counts per technician, test and model for the last 30 days', async () => {
  const r = await stats();
  assert.equal(r.days, 30);
  assert.equal(r.by_day.length, 30);
  assert.equal(r.by_day[29].day, r.to);
  assert.equal(r.stage, 'all');
  assert.ok(r.totals.checkups >= 3);
  assert.ok(r.by_day[29].checkups >= 3, 'today has the checkups made by this test');

  const t = techRow(r);
  assert.ok(t, 'the technician has a row');
  assert.equal(t.checkups, 3);
  assert.equal(t.intake, 2);
  assert.equal(t.pickup, 1);
  assert.equal(t.completed, 2);
  assert.equal(t.open, 1);
  assert.equal(t.signed, 1);
  assert.equal(t.with_fail, 2);
  assert.equal(t.with_fail_rate, 100);
  assert.deepEqual(t.items, { answered: 7, pass: 4, fail: 2, not_tested: 1, not_supported: 0 });
  assert.equal(t.fail_rate, 33.3, 'failed / (passed + failed), not tested left out');
  assert.equal(t.not_tested_rate, 14.3);
  assert.equal(t.flagged_at_pickup, 1);
  assert.equal(typeof t.median_minutes, 'number');

  const sp = testRow(r, L.speaker);
  assert.equal(sp.tested, 3);
  assert.equal(sp.fail, 1);
  assert.equal(sp.fail_rate, 33.3);
  assert.equal(sp.few, true, 'three tests are too few for a meaningful rate');
  const wifi = testRow(r, L.wifi);
  assert.equal(wifi.fail, 1);
  assert.equal(wifi.flagged_at_pickup, 1);
  const face = testRow(r, L.face);
  assert.equal(face.not_tested, 1);
  assert.equal(face.tested, 1);
  assert.equal(face.fail_rate, 0);

  const m = r.models.find((x) => x.model === MODEL);
  assert.ok(m, 'the model has a row');
  assert.equal(m.checkups, 3);
  assert.equal(m.with_fail, 2);
  assert.deepEqual(m.top_fails.map((f) => f.label).sort(), [L.speaker, L.wifi].sort());
});

test('stage and period filters', async () => {
  let r = await stats({ stage: 'intake' });
  assert.equal(r.stage, 'intake');
  let t = techRow(r);
  assert.equal(t.checkups, 2);
  assert.equal(t.pickup, 0);
  assert.equal(t.flagged_at_pickup, 0);
  assert.equal(testRow(r, L.wifi).fail, 0);

  r = await stats({ stage: 'pickup' });
  t = techRow(r);
  assert.equal(t.checkups, 1);
  assert.equal(t.flagged_at_pickup, 1);

  r = await stats({ from: '2020-01-01', to: '2020-01-31' });
  assert.equal(r.days, 31);
  assert.equal(techRow(r), undefined, 'nothing from today in an old period');
  assert.equal(testRow(r, L.speaker), undefined);

  await refused(as(owner)('GET', '/api/stats?from=2026-12-10&to=2026-12-01'), 400, /from day/);
  await refused(as(owner)('GET', '/api/stats?from=2024-01-01&to=2026-01-01'), 400, /at most 366 days/);
  await refused(as(owner)('GET', '/api/stats?from=2026-02-30'), 400, /date like/);
  await refused(as(owner)('GET', '/api/stats?stage=repair'), 400, /stage/);
});

test('no customer details, serial numbers or parts links in the numbers', async () => {
  const text = JSON.stringify(await stats());
  for (const secret of [CUSTOMER, PHONE, SERIAL, 'parts4cells', 'parts_link']) assert.ok(!text.includes(secret), `${secret} must not be in the report`);
});

test('CSV download with formula-safe cells', async () => {
  const res = await fetch(`${base}/api/stats.csv?stage=intake`, { headers: { Cookie: owner } });
  assert.equal(res.status, 200);
  assert.match(res.headers.get('content-type'), /^text\/csv/);
  assert.match(res.headers.get('content-disposition'), /attachment; filename="checkup-report-\d{4}-\d{2}-\d{2}-to-\d{4}-\d{2}-\d{2}\.csv"/);
  assert.equal(res.headers.get('cache-control'), 'no-store');
  const body = await res.text();
  assert.match(body, /^Report,/);
  assert.match(body, /stage: intake/);
  assert.ok(body.includes(`'${MODEL}`), 'a model that starts with = is quoted');
  assert.ok(!body.split('\n').some((l) => l.startsWith('=')), 'no line starts like a formula');
  assert.ok(body.includes(TECH));
  for (const secret of [CUSTOMER, PHONE, SERIAL, 'parts4cells']) assert.ok(!body.includes(secret));
});

test('the MCP tool gives the same numbers', async () => {
  const r = await call(base, 'POST', '/mcp', { jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'shop_stats', arguments: { stage: 'pickup' } } }, { key });
  assert.equal(r.status, 200);
  assert.equal(r.body.result.isError, false, JSON.stringify(r.body));
  const data = r.body.result.structuredContent;
  assert.equal(data.stage, 'pickup');
  assert.equal(data.technicians.find((t) => t.name === TECH).flagged_at_pickup, 1);
  const bad = await call(base, 'POST', '/mcp', { jsonrpc: '2.0', id: 2, method: 'tools/call', params: { name: 'shop_stats', arguments: { supplier: 'x' } } }, { key });
  assert.equal(bad.body.result.isError, true);
});
