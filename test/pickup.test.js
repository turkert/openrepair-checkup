// Pickup checkups and the before and after report: pairing, the flag rule, the staff
// explanations, locking of both checkups, and no supplier links on the report.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { start, call, login, ownerCookie } = require('./helpers');

const ctx = start('pickup');
let base; let owner; let tech; let tpl;
const uniq = `${Date.now().toString(36)}${Math.floor(Math.random() * 1e6).toString(36)}`;
const ROOT = path.join(__dirname, '..');
const read = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8');
const app = !process.env.TEST_URL;

const as = (cookie) => (method, p, body) => call(base, method, p, body, { cookie });
const ok = async (r) => { const res = await r; assert.equal(res.status, 200, JSON.stringify(res.body)); return res.body; };
const refused = async (r, status, msg) => {
  const res = await r;
  assert.equal(res.status, status, JSON.stringify(res.body));
  if (msg) assert.match(res.body.error, msg);
  return res.body;
};
const INK = [[[0.1, 0.6], [0.2, 0.3], [0.3, 0.7], [0.4, 0.35], [0.5, 0.6]], [[0.55, 0.5], [0.65, 0.45], [0.75, 0.55], [0.85, 0.4]]];
const key = (c, label) => c.items.find((i) => i.label === label).key;

test.before(async () => {
  await ctx.before(); base = ctx.base;
  owner = await ownerCookie(base);
  const email = `tech-${uniq}@shop.test`;
  await ok(as(owner)('POST', '/api/users', { name: 'Pat Pickup', email, password: 'tech password 1', role: 'tech' }));
  tech = await login(base, email, 'tech password 1');
  tpl = await ok(as(owner)('POST', '/api/templates', {
    name: `Pickup test ${uniq}`, device_type: 'phone',
    items: [
      { kind: 'web', web_test: 'touch' },
      { label: 'Loudspeaker', part_category: 'loudspeaker' },
      { label: 'Wi-Fi' },
      { label: 'Face ID' },
      { kind: 'value', label: 'Battery health', unit: '%', required: false },
      { label: 'Bluetooth', required: false },
    ],
  }));
});
test.after(() => ctx.after());

// Answers every listed item, completes the checkup and, when asked, has the customer sign.
async function run(id, answers, sign = true) {
  for (const [k, body] of Object.entries(answers)) await ok(as(tech)('PUT', `/api/checkups/${id}/results/${k}`, body));
  await ok(as(tech)('POST', `/api/checkups/${id}/complete`, {}));
  if (sign) await ok(as(tech)('POST', `/api/checkups/${id}/signature`, { signer_name: 'Jo Customer', strokes: INK, agree: true }));
  return ok(as(tech)('GET', `/api/checkups/${id}`));
}

async function signedIntake(model = `iPhone 12 ${uniq}`) {
  const c = await ok(as(tech)('POST', '/api/checkups', { template_id: tpl.id, brand: 'Apple', model, imei_serial: '490154203237518', ticket_ref: `T-${uniq}`, customer_name: 'Jo <b>Customer</b>', customer_phone: '555 0101' }));
  return run(c.id, {
    [key(c, 'Touch screen and multitouch')]: { outcome: 'pass' },
    [key(c, 'Loudspeaker')]: { outcome: 'fail', note: 'no sound' },
    [key(c, 'Wi-Fi')]: { outcome: 'pass' },
    [key(c, 'Face ID')]: { outcome: 'pass' },
    [key(c, 'Battery health')]: { outcome: 'pass', value: 91 },
  });
}

test('a remote self-test link is only for a drop-off checkup', async () => {
  const intake = await signedIntake(`iPhone 13 remote ${uniq}`);
  const p = await ok(as(tech)('POST', `/api/checkups/${intake.id}/pickup`, {}));
  await refused(as(tech)('POST', `/api/checkups/${p.id}/session`, { remote: true }), 400, /only for a drop-off checkup/);
  const qr = await ok(as(tech)('POST', `/api/checkups/${p.id}/session`, {}));
  assert.equal(qr.mode, 'counter');
});

test('a pickup checkup starts only from a signed intake checkup, once, with the same list and device', async () => {
  const open = await ok(as(tech)('POST', '/api/checkups', { template_id: tpl.id, model: `Pixel 8 ${uniq}` }));
  await refused(as(tech)('POST', `/api/checkups/${open.id}/pickup`, {}), 409, /has to sign the intake checkup/);
  await refused(as(tech)('POST', '/api/checkups/999999/pickup', {}), 404);
  await refused(call(base, 'POST', `/api/checkups/${open.id}/pickup`, {}), 401);
  await refused(as(tech)('POST', '/api/checkups', { template_id: tpl.id, model: 'x', stage: 'pickup' }), 400, /signed intake checkup/);

  const intake = await signedIntake();
  // The shop changes the template after drop-off; the pickup still runs the version used then.
  const changed = await ok(as(owner)('PUT', `/api/templates/${tpl.id}`, { items: [...tpl.items, { label: 'Ear speaker' }] }));
  assert.ok(changed.version > intake.template.version);

  const p = await ok(as(tech)('POST', `/api/checkups/${intake.id}/pickup`, { stage: 'intake', model: 'ignored' }));
  assert.equal(p.stage, 'pickup');
  assert.equal(p.status, 'open');
  assert.equal(p.intake_id, intake.id);
  assert.equal(p.pair_id, intake.id);
  assert.deepEqual(p.template, intake.template, 'same template version as at drop-off');
  assert.deepEqual(p.items.map((i) => i.key), intake.items.map((i) => i.key));
  for (const f of ['brand', 'model', 'imei_serial', 'ticket_ref', 'customer_name', 'customer_phone']) assert.equal(p[f], intake[f], f);
  assert.ok(p.items.every((i) => i.outcome === null), 'nothing is copied over from drop-off answers');
  assert.equal(p.created_by, 'Pat Pickup');

  const again = await ok(as(tech)('GET', `/api/checkups/${intake.id}`));
  assert.equal(again.pickup_id, p.id);
  assert.equal(again.pair_id, p.id);
  await refused(as(tech)('POST', `/api/checkups/${intake.id}/pickup`, {}), 409, /already has pickup checkup/);
  await refused(as(tech)('POST', `/api/checkups/${p.id}/pickup`, {}), 409, /from an intake checkup/);
  // The device details stay those of drop-off.
  await refused(as(tech)('PUT', `/api/checkups/${p.id}`, { model: 'Other phone' }), 409, /keeps the device details/);
  await ok(as(owner)('PUT', `/api/templates/${tpl.id}`, { items: tpl.items })); // back to the list the other tests use
  const list = await ok(as(tech)('GET', `/api/checkups?q=${encodeURIComponent(`iPhone 12 ${uniq}`)}`));
  assert.deepEqual(list.map((c) => [c.id, c.stage, c.pair_id]), [[p.id, 'pickup', intake.id], [intake.id, 'intake', null]]);
});

test('the comparison flags every item that passed at drop-off and does not pass at pickup', async () => {
  const intake = await signedIntake();
  const p = await ok(as(tech)('POST', `/api/checkups/${intake.id}/pickup`, {}));
  await ok(as(tech)('PUT', `/api/checkups/${p.id}/results/${key(p, 'Touch screen and multitouch')}`, { outcome: 'fail' }));
  await ok(as(tech)('PUT', `/api/checkups/${p.id}/results/${key(p, 'Loudspeaker')}`, { outcome: 'pass' }));
  await ok(as(tech)('PUT', `/api/checkups/${p.id}/results/${key(p, 'Wi-Fi')}`, { outcome: 'pass' }));
  await ok(as(tech)('PUT', `/api/checkups/${p.id}/results/${key(p, 'Face ID')}`, { outcome: 'not_tested' }));
  await ok(as(tech)('PUT', `/api/checkups/${p.id}/results/${key(p, 'Bluetooth')}`, { outcome: 'pass' }));
  // Battery health passed at drop-off and has no answer now: flagged too.
  const cmp = await ok(as(tech)('GET', `/api/checkups/${p.id}/compare`));
  const change = Object.fromEntries(cmp.items.map((i) => [i.label, i.change]));
  assert.deepEqual(change, { 'Touch screen and multitouch': 'flagged', Loudspeaker: 'better', 'Wi-Fi': 'same', 'Face ID': 'flagged', 'Battery health': 'flagged', Bluetooth: 'changed' });
  assert.deepEqual(cmp.counts, { same: 1, better: 1, flagged: 3, changed: 1 });
  assert.deepEqual(cmp.unexplained, cmp.flagged);
  assert.equal(cmp.intake_id, intake.id);
  const battery = cmp.items.find((i) => i.label === 'Battery health');
  assert.equal(battery.intake.value, 91);
  assert.equal(battery.pickup.value, null);
  assert.doesNotMatch(JSON.stringify(cmp), /parts4cells|parts_link/i, 'the comparison carries no supplier links');
  await refused(as(tech)('GET', `/api/checkups/${intake.id}/compare`), 409, /not a pickup checkup/);

  // A value that changes while both pass is "changed", not flagged.
  await ok(as(tech)('PUT', `/api/checkups/${p.id}/results/${key(p, 'Battery health')}`, { outcome: 'pass', value: 90 }));
  const c2 = await ok(as(tech)('GET', `/api/checkups/${p.id}/compare`));
  assert.equal(c2.items.find((i) => i.label === 'Battery health').change, 'changed');
  assert.equal(c2.counts.flagged, 2);
});

test('the pickup signature needs a staff explanation for each flagged item, and both records lock', async () => {
  const intake = await signedIntake();
  const p = await ok(as(tech)('POST', `/api/checkups/${intake.id}/pickup`, {}));
  const touch = key(p, 'Touch screen and multitouch');
  const done = await run(p.id, {
    [touch]: { outcome: 'fail', note: 'top row dead' },
    [key(p, 'Loudspeaker')]: { outcome: 'pass' },
    [key(p, 'Wi-Fi')]: { outcome: 'pass' },
    [key(p, 'Face ID')]: { outcome: 'pass' },
    [key(p, 'Battery health')]: { outcome: 'pass', value: 91 },
  }, false);
  assert.equal(done.status, 'completed', 'a pickup with flags can still be completed');
  // The failed item still offers its parts link to staff on the checkup screen.
  assert.match(done.items.find((i) => i.key === touch).parts_link.url, /^https:\/\/parts4cells\.com\//);

  const sign = (body = { signer_name: 'Jo Customer', strokes: INK, agree: true }) => as(tech)('POST', `/api/checkups/${p.id}/signature`, body);
  await refused(sign(), 409, /Explain every item.*Touch screen and multitouch/);

  const url = (k) => `/api/checkups/${p.id}/explanations/${k}`;
  await refused(as(tech)('PUT', url(key(p, 'Wi-Fi')), { text: 'x' }), 400, /Only items that passed/);
  await refused(as(tech)('PUT', url('nope'), { text: 'x' }), 404);
  await refused(as(tech)('PUT', url(touch), { text: 'x', written_by: 'someone else' }), 400, /Unknown explanation field/);
  await refused(as(tech)('PUT', url(touch), { text: 5 }), 400, /must be text/);
  await refused(as(tech)('PUT', `/api/checkups/${intake.id}/explanations/${touch}`, { text: 'x' }), 409, /not a pickup checkup/);
  await refused(call(base, 'PUT', url(touch), { text: 'x' }), 401);

  let cmp = await ok(as(tech)('PUT', url(touch), { text: '  The top row of the screen stopped responding after the battery job.  ' }));
  assert.deepEqual(cmp.unexplained, []);
  assert.equal(cmp.items.find((i) => i.key === touch).explanation.text, 'The top row of the screen stopped responding after the battery job.');
  assert.equal(cmp.items.find((i) => i.key === touch).explanation.written_by, 'Pat Pickup');
  cmp = await ok(as(tech)('PUT', url(touch), { text: '' }));
  assert.deepEqual(cmp.unexplained, [touch], 'empty text clears it');
  await refused(sign(), 409, /Explain every item/);
  await ok(as(tech)('PUT', url(touch), { text: 'Screen was replaced under warranty; customer agreed to wait for the part.' }));

  const signed = await ok(sign());
  assert.equal(signed.locked, true);
  const sig = await ok(as(tech)('GET', `/api/checkups/${p.id}/signature`));
  assert.equal(sig.intact, true);
  assert.equal((await ok(as(tech)('GET', `/api/checkups/${intake.id}/signature`))).intact, true, 'the intake record is unchanged');

  // After signing nothing on the pickup changes, the explanation included.
  await refused(as(tech)('PUT', url(touch), { text: 'changed later' }), 409, /signed and locked/);
  await refused(as(tech)('PUT', `/api/checkups/${p.id}/results/${touch}`, { outcome: 'pass' }), 409, /signed and locked/);
  await refused(as(tech)('POST', `/api/checkups/${p.id}/reopen`, {}), 409, /signed and locked/);
  await refused(as(tech)('POST', `/api/checkups/${intake.id}/pickup`, {}), 409, /already has/);
  const log = await ok(as(tech)('GET', `/api/checkups/${p.id}/audit`));
  assert.deepEqual(log.map((e) => e.action), ['completed', 'signed']);
});

test('a pickup with no flagged items signs without explanations', async () => {
  const intake = await signedIntake();
  const p = await ok(as(tech)('POST', `/api/checkups/${intake.id}/pickup`, {}));
  const answers = Object.fromEntries(p.items.filter((i) => i.required).map((i) => [i.key, { outcome: 'pass' }]));
  answers[key(p, 'Battery health')] = { outcome: 'pass', value: 91 };
  await run(p.id, answers, false);
  const cmp = await ok(as(tech)('GET', `/api/checkups/${p.id}/compare`));
  assert.deepEqual(cmp.flagged, []);
  assert.equal(cmp.counts.better, 1, 'the loudspeaker was fixed');
  const signed = await ok(as(tech)('POST', `/api/checkups/${p.id}/signature`, { signer_name: 'Jo Customer', strokes: INK, agree: true }));
  assert.equal(signed.locked, true);
});

test('the before and after report has both checkups side by side and no supplier links', async () => {
  const intake = await signedIntake();
  const p = await ok(as(tech)('POST', `/api/checkups/${intake.id}/pickup`, {}));
  await refused(as(tech)('GET', `/api/checkups/${p.id}/report`), 409, /Complete the checkup/);
  const touch = key(p, 'Touch screen and multitouch');
  await run(p.id, {
    [touch]: { outcome: 'fail' },
    [key(p, 'Loudspeaker')]: { outcome: 'pass' },
    [key(p, 'Wi-Fi')]: { outcome: 'pass' },
    [key(p, 'Face ID')]: { outcome: 'pass' },
    [key(p, 'Battery health')]: { outcome: 'pass', value: 90 },
  }, false);
  await ok(as(tech)('PUT', `/api/checkups/${p.id}/explanations/${touch}`, { text: 'Dropped by the customer at the counter.' }));
  const before = await ok(as(tech)('GET', `/api/checkups/${p.id}/report`));
  assert.equal(before.pickup.signature, null);
  await ok(as(tech)('POST', `/api/checkups/${p.id}/signature`, { signer_name: 'Jo Customer', strokes: INK, agree: true }));

  const r = await ok(as(tech)('GET', `/api/checkups/${p.id}/report`));
  assert.equal(r.kind, 'pickup');
  assert.equal(r.intake.checkup.id, intake.id);
  assert.equal(r.pickup.checkup.id, p.id);
  assert.equal(r.intake.signature.intact, true);
  assert.equal(r.pickup.signature.intact, true);
  assert.deepEqual(r.comparison.flagged, [touch]);
  assert.equal(r.comparison.items.find((i) => i.key === touch).explanation.text, 'Dropped by the customer at the counter.');
  assert.deepEqual(r.pickup.history.map((e) => e.action), ['completed', 'signed']);
  assert.equal(r.parts_needed, undefined, 'no parts needed panel on the before and after report');
  assert.doesNotMatch(JSON.stringify(r), /parts4cells|parts_link|utm_/i, 'no supplier links anywhere in the report');
  // The intake report points at the pickup and still has its staff panel.
  const ir = await ok(as(tech)('GET', `/api/checkups/${intake.id}/report`));
  assert.equal(ir.kind, 'intake');
  assert.equal(ir.checkup.pickup_id, p.id);
  assert.equal(ir.parts_needed.placement, 'parts-needed');
});

// Node only: opens the same database the test server uses.
test('database triggers lock the explanations of a signed pickup; tampering shows', { skip: !app }, async () => {
  const db = require('../src/db');
  const intake = await signedIntake();
  const p = await ok(as(tech)('POST', `/api/checkups/${intake.id}/pickup`, {}));
  const touch = key(p, 'Touch screen and multitouch');
  await run(p.id, {
    [touch]: { outcome: 'fail' }, [key(p, 'Loudspeaker')]: { outcome: 'pass' }, [key(p, 'Wi-Fi')]: { outcome: 'pass' },
    [key(p, 'Face ID')]: { outcome: 'pass' }, [key(p, 'Battery health')]: { outcome: 'pass', value: 91 },
  }, false);
  await ok(as(tech)('PUT', `/api/checkups/${p.id}/explanations/${touch}`, { text: 'Original explanation.' }));
  await ok(as(tech)('POST', `/api/checkups/${p.id}/signature`, { signer_name: 'Jo', strokes: INK, agree: true }));
  const blocked = [
    ["UPDATE pickup_explanations SET text = 'x' WHERE checkup_id = ?", p.id],
    ['DELETE FROM pickup_explanations WHERE checkup_id = ?', p.id],
    ["INSERT INTO pickup_explanations (checkup_id, item_key, text, written_at) VALUES (?, 'other', 'x', 'now')", p.id],
    ["UPDATE checkups SET pair_id = NULL WHERE id = ?", p.id],
  ];
  for (const [sql, id] of blocked) assert.throws(() => db.run(sql, id), /Signed checkups are locked/, sql);
  // A second pickup for the same intake is refused by the database too.
  assert.throws(() => db.run("INSERT INTO checkups (stage, pair_id, template_id, template_version, model) VALUES ('pickup', ?, ?, ?, 'x')", intake.id, tpl.id, intake.template.version), /UNIQUE/);
  db.run('DROP TRIGGER explanations_locked_update');
  try {
    db.run("UPDATE pickup_explanations SET text = 'Rewritten later.' WHERE checkup_id = ?", p.id);
    assert.equal((await ok(as(tech)('GET', `/api/checkups/${p.id}/signature`))).intact, false, 'the signature covers the explanation');
  } finally {
    db.run("UPDATE pickup_explanations SET text = 'Original explanation.' WHERE checkup_id = ?", p.id);
    db.run("CREATE TRIGGER explanations_locked_update BEFORE UPDATE ON pickup_explanations WHEN (SELECT signed_at FROM checkups WHERE id = OLD.checkup_id) IS NOT NULL BEGIN SELECT RAISE(ABORT, 'Signed checkups are locked'); END");
  }
  assert.equal((await ok(as(tech)('GET', `/api/checkups/${p.id}/signature`))).intact, true);
  // The intake signature is covered too: the pickup hash includes it.
  const G = require('../src/signatures');
  assert.equal(G._content(p.id).pickup.intake_hash, (await ok(as(tech)('GET', `/api/checkups/${intake.id}/signature`))).content_hash);
});

test('the before and after page escapes every text, shows the flags and draws no parts links', async () => {
  const nodes = {};
  const el = (name) => (nodes[name] = nodes[name] || { innerHTML: '', textContent: '', addEventListener() {}, querySelector: (s) => el(s) });
  const box = el('report');
  const evil = '<img src=x onerror=alert(1)>';
  const part = (id, stage) => ({
    id, stage, status: 'completed', locked: true, signed_at: '2026-11-28T10:00:00.000Z', intake_id: stage === 'pickup' ? 7 : null, pickup_id: stage === 'intake' ? 8 : null,
    brand: evil, model: evil, imei_serial: evil, ticket_ref: evil, customer_name: evil, customer_phone: evil,
    template: { id: 1, name: evil, version: 1 }, created_by: evil, created_at: '2026-11-28 09:00:00', completed_at: '2026-11-28 09:30:00',
    summary: { pass: 1, fail: 1, not_tested: 0, not_supported: 0, no_answer: 0 },
    damage_marks: [{ side: 'front', x: 0.5, y: 0.5, kind: 'crack', note: evil }], photos: [], items: [],
  });
  const sig = { signer_name: evil, strokes: INK, aspect: 3, terms_text: evil, signed_by: evil, signed_at: '2026-11-28T10:00:00.000Z', content_hash: 'b'.repeat(64), intact: true };
  const report = {
    kind: 'pickup', generated_at: '2026-11-28T10:00:00.000Z',
    shop: { name: evil, phone: '', email: '', address: '', timezone: 'Europe/London' },
    intake: { checkup: part(7, 'intake'), signature: sig, history: [] },
    pickup: { checkup: part(8, 'pickup'), signature: { ...sig, content_hash: 'c'.repeat(64) }, history: [{ id: 1, action: 'signed', detail: evil, actor: evil, created_at: '2026-11-28T10:00:00.000Z' }] },
    comparison: {
      intake_id: 7, pickup_id: 8, counts: { same: 0, better: 1, flagged: 1, changed: 0 }, flagged: ['touch'], unexplained: [],
      items: [
        { key: 'touch', label: evil, kind: 'web', unit: '', required: true, intake: { outcome: 'pass', value: null, note: evil, source: 'device' }, pickup: { outcome: 'fail', value: null, note: evil, source: 'staff', updated_by: evil }, change: 'flagged', explanation: { text: evil, written_by: evil } },
        { key: 'spk', label: 'Loudspeaker', kind: 'manual', unit: '', required: true, intake: { outcome: 'fail', value: null, note: '' }, pickup: { outcome: 'pass', value: null, note: '' }, change: 'better', explanation: null },
      ],
    },
  };
  const context = {
    URLSearchParams, Number, Date, Intl, JSON, String, Object, Array, Math,
    location: { search: '?id=8' },
    document: { getElementById: () => box, title: '' },
    fetch: async () => ({ status: 200, ok: true, json: async () => report }),
    navigator: {},
    print() {},
  };
  context.window = context;
  vm.createContext(context);
  for (const f of ['parts.js', 'photos.js', 'signature.js', 'i18n.js', 'locales/en.js', 'report.js']) vm.runInContext(read(`public/${f}`), context, { filename: f });
  await new Promise((r) => setImmediate(r));
  const page = box.innerHTML;
  assert.match(page, /Device check before and after the repair/);
  assert.match(page, /At drop-off/);
  assert.match(page, /At pickup/);
  assert.match(page, /class="is-flagged"/);
  assert.match(page, /Passed at drop-off, not now/);
  assert.match(page, /Staff explanation/);
  assert.match(page, /1 item passed at drop-off and did not pass at pickup/);
  assert.match(page, /1 item that failed at drop-off now passes\./);
  assert.match(page, /b{64}/);
  assert.match(page, /c{64}/);
  assert.doesNotMatch(page, /<img src=x/, 'user text is escaped');
  assert.doesNotMatch(page, /parts4cells|data-placement|utm_/i, 'no supplier links on the before and after report');
  assert.equal(nodes['[data-parts]'], undefined, 'no parts panel is drawn');
  assert.match(nodes['[data-signature-intake]'].innerHTML, /<svg class="signature-image"/);
  assert.match(nodes['[data-signature-pickup]'].innerHTML, /<svg class="signature-image"/);
  assert.equal(context.OrcReport.answerText({ outcome: 'pass', value: 90 }, '%'), 'Pass, 90 %');
});

test('the staff screen offers the pickup and the explanations, with no supplier links in them', () => {
  const src = read('public/app.js');
  for (const marker of ['data-action="start-pickup"', '/pickup`', '/compare`', '/explanations/', 'id="compare"', 'data-explain=', 'drawCompare(', 'data-open-pair=']) assert.ok(src.includes(marker), marker);
  const block = src.slice(src.indexOf('function reportBlockHtml'), src.indexOf('// Condition photos and damage marks'));
  assert.ok(block.length > 500);
  assert.doesNotMatch(block, /parts4cells|data-placement|findPartHtml|parts_link|style=|onclick=/i);
  const api = read('src/api.js');
  assert.match(api, /add\('POST', '\/checkups\/:id\/pickup', 'tech'/);
  assert.match(api, /add\('PUT', '\/checkups\/:id\/explanations\/:key', 'tech'/);
  assert.doesNotMatch(read('src/pickup.js'), /parts4cells|require\('\.\/parts'\)/, 'the comparison never builds supplier links');
});
