// Device history by IMEI or serial number, and the search filters on the checkups list.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const { start, call, login, ownerCookie } = require('./helpers');

const ctx = start('history');
let base; let owner; let tech; let tpl;
const uniq = `${Date.now().toString(36)}${Math.floor(Math.random() * 1e6).toString(36)}`;
const SERIAL = `HX-${uniq}`.toUpperCase();
const PHONE = `555 ${Math.floor(Math.random() * 9000) + 1000}`;
const ROOT = path.join(__dirname, '..');
const read = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8');
const INK = [[[0.1, 0.6], [0.2, 0.3], [0.3, 0.7], [0.4, 0.35], [0.5, 0.6]], [[0.55, 0.5], [0.65, 0.45], [0.75, 0.55], [0.85, 0.4]]];

const as = (cookie) => (method, p, body) => call(base, method, p, body, { cookie });
const ok = async (r) => { const res = await r; assert.equal(res.status, 200, JSON.stringify(res.body)); return res.body; };
const refused = async (r, status, msg) => {
  const res = await r;
  assert.equal(res.status, status, JSON.stringify(res.body));
  if (msg) assert.match(res.body.error, msg);
  return res.body;
};
const key = (c, label) => c.items.find((i) => i.label === label).key;
const history = (s) => ok(as(tech)('GET', `/api/devices/history?imei_serial=${encodeURIComponent(s)}`));
const find = (qs) => ok(as(tech)('GET', `/api/checkups?${new URLSearchParams(qs)}`));

// A valid IMEI made for this run, so runs against a shared copy never mix.
function imei() {
  const d = ['3', '5', ...Array.from({ length: 12 }, () => String(Math.floor(Math.random() * 10)))];
  for (let c = 0; c < 10; c++) {
    const s = d.join('') + c;
    let sum = 0;
    for (let i = 0; i < 15; i++) { let n = Number(s[14 - i]); if (i % 2) { n *= 2; if (n > 9) n -= 9; } sum += n; }
    if (sum % 10 === 0) return s;
  }
  throw new Error('no check digit');
}

async function run(id, answers, sign) {
  const c = await ok(as(tech)('GET', `/api/checkups/${id}`));
  for (const [label, outcome] of Object.entries(answers)) await ok(as(tech)('PUT', `/api/checkups/${id}/results/${key(c, label)}`, { outcome }));
  await ok(as(tech)('POST', `/api/checkups/${id}/complete`, {}));
  if (sign) await ok(as(tech)('POST', `/api/checkups/${id}/signature`, { signer_name: 'Jo Customer', strokes: INK, agree: true }));
  return ok(as(tech)('GET', `/api/checkups/${id}`));
}

let first; let firstPickup; let second; let other;
const ALL_PASS = { 'Loudspeaker': 'pass', 'Wi-Fi': 'pass', 'Face ID': 'pass' };

test.before(async () => {
  await ctx.before(); base = ctx.base;
  owner = await ownerCookie(base);
  const email = `tech-${uniq}@shop.test`;
  await ok(as(owner)('POST', '/api/users', { name: 'Hal History', email, password: 'tech password 1', role: 'tech' }));
  tech = await login(base, email, 'tech password 1');
  tpl = await ok(as(owner)('POST', '/api/templates', {
    name: `History test ${uniq}`, device_type: 'phone',
    items: [{ label: 'Loudspeaker', part_category: 'loudspeaker' }, { label: 'Wi-Fi' }, { label: 'Face ID' }],
  }));
  const dev = { template_id: tpl.id, brand: 'Apple', model: `iPhone 12 ${uniq}`, imei_serial: SERIAL.toLowerCase(), customer_phone: PHONE };

  // First repair: speaker failed at drop-off, all good at pickup.
  first = await ok(as(tech)('POST', '/api/checkups', { ...dev, ticket_ref: `A-${uniq}`, customer_name: 'Jo First' }));
  first = await run(first.id, { ...ALL_PASS, Loudspeaker: 'fail' }, true);
  firstPickup = await ok(as(tech)('POST', `/api/checkups/${first.id}/pickup`, {}));
  firstPickup = await run(firstPickup.id, ALL_PASS, true);
  // Second repair months later, a new owner: Face ID now fails after passing before.
  second = await ok(as(tech)('POST', '/api/checkups', { ...dev, ticket_ref: `B-${uniq}`, customer_name: 'Sam Second' }));
  second = await run(second.id, { ...ALL_PASS, 'Face ID': 'fail' }, false);
  await ok(as(tech)('POST', `/api/checkups/${first.id}/notes`, { text: 'Customer called about the speaker.' }));
  // Another device, never part of the history above.
  other = await ok(as(tech)('POST', '/api/checkups', { template_id: tpl.id, model: `Pixel 8 ${uniq}`, imei_serial: imei() }));
});
test.after(() => ctx.after());

test('the device history lists every checkup of one IMEI or serial, newest first', async () => {
  const h = await history(` ${SERIAL.toLowerCase().slice(0, 4)} ${SERIAL.toLowerCase().slice(4)} `);
  assert.equal(h.imei_serial, SERIAL);
  assert.deepEqual(h.checkups.map((c) => c.id), [second.id, firstPickup.id, first.id]);
  assert.equal(h.count, 3);
  assert.equal(h.repairs, 2);
  assert.equal(h.more, false);
  assert.deepEqual(h.models, [`Apple iPhone 12 ${uniq}`]);
  assert.equal(h.first_seen, first.created_at);
  assert.equal(h.last_seen, second.created_at);

  const [s, p, f] = h.checkups;
  assert.equal(f.stage, 'intake');
  assert.equal(f.pickup_id, firstPickup.id);
  assert.equal(p.intake_id, first.id);
  assert.ok(f.signed_at && f.locked);
  assert.equal(s.signed_at, null);
  assert.equal(f.customer_name, 'Jo First');
  assert.equal(s.customer_name, 'Sam Second');
  assert.deepEqual(f.failed.map((x) => x.label), ['Loudspeaker']);
  assert.deepEqual(s.failed.map((x) => x.label), ['Face ID']);
  assert.equal(f.correction_notes, 1);
  assert.equal(f.summary.fail, 1);
  assert.equal(p.summary.pass, 3);

  // Each item across the checkups.
  const item = (label) => h.items.find((i) => i.label === label);
  assert.deepEqual(item('Face ID').results.map((r) => r.outcome), ['fail', 'pass', 'pass']);
  assert.equal(item('Face ID').failed_after_pass, true, 'passed before, failed later');
  assert.equal(item('Loudspeaker').failed_after_pass, false, 'failed first, fixed later');
  assert.equal(item('Loudspeaker').times_failed, 1);
  assert.equal(item('Wi-Fi').times_failed, 0);

  // Staff screen only, and still no phone number, drawing or parts link in it.
  assert.doesNotMatch(JSON.stringify(h), new RegExp(`${PHONE}|customer_phone|strokes|parts4cells|parts_link`));
});

test('the device history checks its input and needs a staff login', async () => {
  await refused(as(tech)('GET', '/api/devices/history'), 400, /Enter an IMEI or serial number/);
  await refused(as(tech)('GET', '/api/devices/history?imei_serial=%3Cb%3E'), 400, /only letters, digits/);
  await refused(call(base, 'GET', `/api/devices/history?imei_serial=${SERIAL}`), 401);
  const none = await history(`NONE-${uniq}`);
  assert.equal(none.count, 0);
  assert.deepEqual(none.checkups, []);
  assert.equal(none.first_seen, null);
});

test('the checkups list counts visits and takes filters', async () => {
  let rows = await find({ q: uniq });
  const row = (id) => rows.find((r) => r.id === id);
  assert.equal(row(first.id).visits, 3);
  assert.equal(row(second.id).visits, 3);
  assert.equal(row(other.id).visits, 1);
  assert.ok(row(first.id).signed_at);
  assert.equal(row(second.id).signed_at, null);

  const ids = (list) => list.map((r) => r.id).filter((id) => [first.id, firstPickup.id, second.id, other.id].includes(id)).sort((a, b) => a - b);
  assert.deepEqual(ids(await find({ q: uniq, stage: 'pickup' })), [firstPickup.id]);
  assert.deepEqual(ids(await find({ q: uniq, signed: 'yes' })), [first.id, firstPickup.id]);
  assert.deepEqual(ids(await find({ q: uniq, signed: 'no' })), [second.id, other.id]);
  assert.deepEqual(ids(await find({ q: uniq, failed: 'yes' })), [first.id, second.id]);
  assert.deepEqual(ids(await find({ q: uniq, failed: 'no', status: 'completed' })), [firstPickup.id]);
  // Days are in the shop time zone and include both ends. Today holds everything made now.
  const tz = (await ok(as(owner)('GET', '/api/settings'))).timezone;
  const today = new Intl.DateTimeFormat('en-CA', { timeZone: tz }).format(new Date());
  assert.equal(ids(await find({ q: uniq, from: today, to: today })).length, 4);
  assert.equal(ids(await find({ q: uniq, to: '2020-01-01' })).length, 0);
  assert.equal(ids(await find({ q: uniq, from: '2999-01-01' })).length, 0);
  // An IMEI or serial typed with spaces still finds it.
  rows = await find({ q: `${SERIAL.slice(0, 3)} ${SERIAL.slice(3)}` });
  assert.ok(rows.some((r) => r.id === first.id));

  await refused(as(tech)('GET', '/api/checkups?stage=repair'), 400, /stage must be/);
  await refused(as(tech)('GET', '/api/checkups?signed=maybe'), 400, /signed must be/);
  await refused(as(tech)('GET', '/api/checkups?failed=1'), 400, /failed must be/);
  await refused(as(tech)('GET', '/api/checkups?from=2026-02-30'), 400, /from must be a date/);
  await refused(as(tech)('GET', '/api/checkups?from=2026-12-02&to=2026-12-01'), 400, /must come before/);
});

test('the staff app shows the history and the filters, escaped and with no parts link', () => {
  const app = read('public/app.js');
  assert.match(app, /\/devices\/history\?imei_serial=/);
  const view = app.slice(app.indexOf('async function historyView'), app.indexOf('// end of device history'));
  assert.ok(view.length > 200, 'historyView is there');
  assert.doesNotMatch(view, /OrcParts|parts_link|parts4cells/);
  assert.doesNotMatch(view, /\$\{(?!esc\()(?:c|v|h|it|r)\.[a-z_]+\}/, 'record text goes through esc()');
  for (const f of ['status', 'stage', 'signed', 'failed']) assert.match(app, new RegExp(`\\['${f}', '`), `filter ${f}`);
  for (const f of ['from', 'to']) assert.match(app, new RegExp(`name="${f}" type="date"`));
});

test('the docs describe the device history', () => {
  assert.match(read('docs/PRODUCT.md'), /Device history/);
  assert.match(read('docs/mcp.md'), /device_history/);
  assert.match(read('AGENTS.md'), /src\/history\.js/);
  assert.match(read('CHANGELOG.md'), /history/i);
});
