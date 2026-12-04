// The OpenRepairPOS link: admin only setup, the key never sent back, results put on the
// ticket when the customer signs, no customer details and no parts links in what is sent.
//
// The sends go to a small stand-in for OpenRepairPOS on 127.0.0.1, so they need
// WEBHOOK_ALLOW_LOCAL=1 in the app (the same switch as for webhooks). On Node this file sets
// it. Against wrangler dev, start it with `npx wrangler dev --var WEBHOOK_ALLOW_LOCAL:1` and
// set TEST_WEBHOOK_LOCAL=1.
process.env.WEBHOOK_ALLOW_LOCAL = '1';
const test = require('node:test');
const assert = require('node:assert');
const http = require('node:http');
const { start, call, login, ownerCookie } = require('./helpers');

const ctx = start('openrepairpos');
const local = !process.env.TEST_URL || process.env.TEST_WEBHOOK_LOCAL === '1';
let base; let owner; let tech; let manager; let key; let tpl;
const uniq = `${Date.now().toString(36)}${Math.floor(Math.random() * 1e6).toString(36)}`;
const POS_KEY = 'orp_' + 'k'.repeat(32);
const INK = [[[0.1, 0.6], [0.2, 0.3], [0.3, 0.7], [0.4, 0.35], [0.5, 0.6]], [[0.55, 0.5], [0.65, 0.45], [0.75, 0.55], [0.85, 0.4]]];

const as = (cookie) => (method, p, body) => call(base, method, p, body, { cookie });
const ok = async (r) => { const res = await r; assert.equal(res.status, 200, JSON.stringify(res.body)); return res.body; };
const refused = async (r, status, msg) => {
  const res = await r;
  assert.equal(res.status, status, JSON.stringify(res.body));
  if (msg) assert.match(res.body.error, msg);
  return res.body;
};
const itemKey = (c, label) => c.items.find((i) => i.label === label).key;
const waitFor = async (fn, ms = 8000) => {
  const until = Date.now() + ms;
  for (;;) {
    const v = await fn();
    if (v) return v;
    if (Date.now() > until) throw new Error('timed out waiting');
    await new Promise((r) => setTimeout(r, 50));
  }
};

// A stand-in for OpenRepairPOS 0.5.0: the three ticket routes the link uses and the ticket
// list used by "Check the link". Tickets are found by number, as OpenRepairPOS does.
const got = [];
const tickets = new Map();
let nextId = 40;
const pos = http.createServer((req, res) => {
  const chunks = [];
  req.on('data', (c) => chunks.push(c));
  req.on('end', () => {
    const body = Buffer.concat(chunks).toString('utf8');
    got.push({ method: req.method, path: req.url, headers: req.headers, body });
    const send = (status, data) => { res.writeHead(status, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(data)); };
    if (req.headers.authorization !== `Bearer ${POS_KEY}`) return send(401, { error: 'Not signed in' });
    const u = new URL(req.url, 'http://x');
    const m = u.pathname.match(/^\/pos\/api\/tickets(?:\/([^/]+))?(\/notes)?$/);
    if (!m) return send(404, { error: 'Not found' });
    if (!m[1] && req.method === 'GET') return send(200, [...tickets.values()].slice(0, 1));
    const ref = decodeURIComponent(m[1] || '');
    const t = [...tickets.values()].find((x) => String(x.id) === ref || x.number === ref);
    if (!t) return send(404, { error: 'Ticket not found' });
    if (req.method === 'GET' && !m[2]) return send(200, { ...t, customer_name: 'Casey Customer', customer_phone: '555 0199' });
    if (req.method === 'PUT' && !m[2] && t.number.startsWith('BUSY')) return send(503, { error: 'Busy' });
    if (req.method === 'PUT' && !m[2]) { Object.assign(t, JSON.parse(body)); return send(200, t); }
    if (req.method === 'POST' && m[2]) { t.notes.push(JSON.parse(body)); return send(200, t); }
    return send(405, { error: 'Method not allowed' });
  });
});
let posBase;
const addTicket = (number) => { const t = { id: nextId++, number, pre_checklist: { 'Powers on': true, 'Wi-Fi': false }, post_checklist: {}, notes: [] }; tickets.set(number, t); return t; };
const sentTo = (t) => got.filter((g) => g.path.includes(`/tickets/${t.id}`) || g.path.includes(`/tickets/${encodeURIComponent(t.number)}`));

test.before(async () => {
  await ctx.before(); base = ctx.base;
  owner = await ownerCookie(base);
  for (const role of ['tech', 'manager']) {
    const email = `${role}-${uniq}@shop.test`;
    await ok(as(owner)('POST', '/api/users', { name: `Pos ${role}`, email, password: 'staff password 1', role }));
    if (role === 'tech') tech = await login(base, email, 'staff password 1');
    else manager = await login(base, email, 'staff password 1');
  }
  key = (await ok(as(owner)('POST', '/api/api-keys', { name: `pos ${uniq}` }))).key;
  tpl = await ok(as(owner)('POST', '/api/templates', {
    name: `POS link ${uniq}`, device_type: 'phone',
    items: [{ label: 'Wi-Fi' }, { label: 'Loudspeaker', part_category: 'loudspeaker' }, { label: 'Face ID' }, { kind: 'web', web_test: 'vibration', required: false }],
  }));
  pos.listen(0, '127.0.0.1');
  await new Promise((r) => pos.once('listening', r));
  posBase = `http://127.0.0.1:${pos.address().port}/pos`;
});
test.after(async () => {
  await call(base, 'DELETE', '/api/openrepairpos', undefined, { cookie: owner }); // a shared wrangler dev database stays quiet
  pos.close(); ctx.after();
});

// A completed checkup with one pass, one fail, one not supported, signed when asked.
async function checkup(ticketRef, { stage = 'intake', from = null, sign = true, answers = null } = {}) {
  const c = from
    ? await ok(as(tech)('POST', `/api/checkups/${from}/pickup`, {}))
    : await ok(as(tech)('POST', '/api/checkups', { template_id: tpl.id, brand: 'Apple', model: `iPhone 13 ${uniq}`, imei_serial: '490154203237518', ticket_ref: ticketRef, customer_name: 'Casey Customer', customer_phone: '555 0199' }));
  const a = answers || { 'Wi-Fi': { outcome: 'pass' }, Loudspeaker: { outcome: 'fail', note: 'crackles' }, 'Face ID': { outcome: 'pass' } };
  for (const [label, body] of Object.entries(a)) await ok(as(tech)('PUT', `/api/checkups/${c.id}/results/${itemKey(c, label)}`, body));
  await ok(as(tech)('PUT', `/api/checkups/${c.id}/results/${c.items.find((i) => i.web_test === 'vibration').key}`, { outcome: 'not_supported', note: 'This browser cannot vibrate' }));
  if (stage === 'pickup') {
    const cmp = await ok(as(tech)('GET', `/api/checkups/${c.id}/compare`));
    for (const k of cmp.flagged) await ok(as(tech)('PUT', `/api/checkups/${c.id}/explanations/${k}`, { text: 'Was fine at the counter, checked again' }));
  }
  await ok(as(tech)('POST', `/api/checkups/${c.id}/complete`, {}));
  if (sign) await ok(as(tech)('POST', `/api/checkups/${c.id}/signature`, { signer_name: 'Casey', strokes: INK, agree: true }));
  return c;
}
const settle = (id) => waitFor(async () => { const r = await ok(as(tech)('GET', `/api/checkups/${id}/openrepairpos`)); return r.sends.length && r.sends.every((s) => s.state !== 'pending') ? r : null; });

test('only an admin can set up the link; the API key is never sent back', async () => {
  for (const [m, p] of [['GET', '/api/openrepairpos'], ['PUT', '/api/openrepairpos'], ['DELETE', '/api/openrepairpos'], ['POST', '/api/openrepairpos/check'], ['GET', '/api/openrepairpos/log']]) {
    const body = m === 'PUT' || m === 'POST' ? {} : undefined;
    await refused(call(base, m, p, body, { cookie: tech }), 403, /admin/);
    await refused(call(base, m, p, body, { cookie: manager }), 403, /admin/);
    await refused(call(base, m, p, body, { key }), 403, /admin/);
    await refused(call(base, m, p, body), 401);
  }
  for (const [input, msg] of [
    [{ url: 'ftp://pos.example.com/' }, /https:\/\//], [{ url: 'http://pos.example.com/' }, /https:\/\//],
    [{ url: 'https://me:pw@pos.example.com/' }, /user name or password/], [{ url: 'https://pos.example.com/?x=1' }, /only the OpenRepairPOS address/],
    [{ api_key: 'not a key' }, /starts with orp_/], [{ api_key: 'orc_' + 'x'.repeat(32) }, /starts with orp_/],
    [{ note_type: 'public' }, /internal or diagnostic/], [{ active: 'yes' }, /true or false/],
    // No supplier, no link rewriting, nothing else: unknown fields are refused.
    [{ supplier: 'Other' }, /Unknown OpenRepairPOS field/], [{ parts_url: 'https://other.example/?q=' }, /Unknown OpenRepairPOS field/], [{ type: 'supplier' }, /Unknown OpenRepairPOS field/],
  ]) await refused(as(owner)('PUT', '/api/openrepairpos', input), 400, msg);
  await ok(as(owner)('DELETE', '/api/openrepairpos'));
  await refused(as(owner)('PUT', '/api/openrepairpos', { url: 'https://pos.example.com', active: true }), 400, /API key before switching/);
  const saved = await ok(as(owner)('PUT', '/api/openrepairpos', { url: 'https://pos.example.com/shop', api_key: POS_KEY }));
  assert.equal(saved.url, 'https://pos.example.com/shop/');
  assert.equal(saved.key_set, true);
  assert.equal(saved.key_hint, '...kkkk');
  assert.equal(saved.active, false);
  assert.equal(saved.note_type, 'internal');
  const read = await ok(as(owner)('GET', '/api/openrepairpos'));
  assert.doesNotMatch(JSON.stringify(read), /kkkkkkkk|api_key/);
  // Leaving the key out keeps the one saved.
  assert.equal((await ok(as(owner)('PUT', '/api/openrepairpos', { note_type: 'diagnostic', api_key: '' }))).key_set, true);
  const gone = await ok(as(owner)('DELETE', '/api/openrepairpos'));
  assert.equal(gone.key_set, false);
  assert.equal(gone.url, '');
});

test('private network addresses are refused unless WEBHOOK_ALLOW_LOCAL is set', { skip: !!process.env.TEST_URL }, () => {
  const O = require('../src/openrepairpos');
  process.env.WEBHOOK_ALLOW_LOCAL = '';
  try {
    for (const url of ['https://127.0.0.1/', 'https://192.168.1.20/', 'http://localhost:3000/']) assert.throws(() => O.save({ url }), /private network/);
  } finally { process.env.WEBHOOK_ALLOW_LOCAL = '1'; }
});

test('Check the link says plainly whether OpenRepairPOS accepts the key', { skip: !local }, async () => {
  addTicket(`CHK-${uniq}`);
  await ok(as(owner)('PUT', '/api/openrepairpos', { url: posBase, api_key: 'orp_' + 'w'.repeat(32), active: false }));
  const bad = await ok(as(owner)('POST', '/api/openrepairpos/check', {}));
  assert.equal(bad.ok, false);
  assert.match(bad.error, /did not accept the API key/);
  await ok(as(owner)('PUT', '/api/openrepairpos', { api_key: POS_KEY }));
  const good = await ok(as(owner)('POST', '/api/openrepairpos/check', {}));
  assert.equal(good.ok, true, JSON.stringify(good));
  await ok(as(owner)('PUT', '/api/openrepairpos', { url: posBase.replace('/pos', '/elsewhere') }));
  const wrong = await ok(as(owner)('POST', '/api/openrepairpos/check', {}));
  assert.equal(wrong.ok, false);
  assert.match(wrong.error, /404/);
});

test('when the customer signs, the results go on the ticket with one note, and nothing private or any parts link', { skip: !local }, async () => {
  await ok(as(owner)('PUT', '/api/openrepairpos', { url: posBase, api_key: POS_KEY, note_type: 'internal', active: true }));
  const t = addTicket(`T-${uniq}`);
  const c = await checkup(t.number);
  const r = await settle(c.id);
  assert.equal(r.link_active, true);
  assert.equal(r.ticket_ref, t.number);
  assert.equal(r.sends.length, 1);
  assert.equal(r.sends[0].state, 'sent', JSON.stringify(r.sends[0]));
  assert.equal(r.sends[0].reason, 'signed');
  // The shop's own checks stay; ours are added or updated by name. Not supported is left out.
  assert.deepEqual(t.pre_checklist, { 'Powers on': true, 'Wi-Fi': true, Loudspeaker: false, 'Face ID': true });
  assert.deepEqual(t.post_checklist, {});
  assert.equal(t.notes.length, 1);
  assert.equal(t.notes[0].type, 'internal');
  const note = t.notes[0].body;
  assert.match(note, new RegExp(`drop-off checkup ${c.id}, signed by the customer`));
  assert.match(note, /2 passed, 1 failed, 1 could not be tested on the phone/);
  assert.match(note, /Failed: Loudspeaker\./);
  assert.match(note, /Could not be tested on the phone: Vibration/);
  assert.match(note, /Record SHA-256: [0-9a-f]{64}/);
  for (const g of sentTo(t)) {
    assert.equal(g.headers.authorization, `Bearer ${POS_KEY}`);
    assert.match(g.headers['user-agent'], /^OpenRepair-Checkup\//);
    assert.doesNotMatch(g.body, /Casey|555 0199|parts4cells|utm_|strokes|data:image/i);
  }
  assert.deepEqual(sentTo(t).map((g) => g.method), ['GET', 'PUT', 'POST']);

  // At pickup the same goes on the post-repair check, and the note names what changed.
  await ok(as(owner)('PUT', '/api/openrepairpos', { note_type: 'diagnostic' }));
  const p = await checkup(null, { stage: 'pickup', from: c.id, answers: { 'Wi-Fi': { outcome: 'fail' }, Loudspeaker: { outcome: 'pass' }, 'Face ID': { outcome: 'pass' } } });
  const rp = await settle(p.id);
  assert.equal(rp.sends[0].state, 'sent', JSON.stringify(rp.sends[0]));
  assert.deepEqual(t.post_checklist, { 'Wi-Fi': false, Loudspeaker: true, 'Face ID': true });
  assert.equal(t.notes.length, 2);
  assert.equal(t.notes[1].type, 'diagnostic');
  assert.match(t.notes[1].body, /pickup checkup/);
  assert.match(t.notes[1].body, /Passed at drop-off and not at pickup: Wi-Fi \(staff note: Was fine at the counter, checked again\)/);
  assert.doesNotMatch(t.notes[1].body, /parts4cells|Casey|555 0199/i);

  // The admin log shows what was sent.
  const log = await ok(as(owner)('GET', '/api/openrepairpos/log'));
  const entry = log.find((x) => x.checkup_id === p.id);
  assert.equal(entry.payload.field, 'post_checklist');
  assert.equal(entry.payload.note, t.notes[1].body);
});

test('no ticket reference, an unknown ticket or a switched off link: nothing is sent and the checkup is not held up', { skip: !local }, async () => {
  await ok(as(owner)('PUT', '/api/openrepairpos', { url: posBase, api_key: POS_KEY, note_type: 'internal', active: true }));
  const before = got.length;
  const none = await checkup('');
  assert.equal((await ok(as(tech)('GET', `/api/checkups/${none.id}/openrepairpos`))).sends.length, 0);
  await refused(as(tech)('POST', `/api/checkups/${none.id}/openrepairpos`, {}), 409, /ticket number/);
  assert.equal(got.length, before);

  const unknown = await checkup(`NOPE-${uniq}`);
  const r = await settle(unknown.id);
  assert.equal(r.sends[0].state, 'failed');
  assert.equal(r.sends[0].attempts, 1, 'a missing ticket is not tried again');
  assert.match(r.sends[0].last_error, /No ticket NOPE-/);

  await ok(as(owner)('PUT', '/api/openrepairpos', { active: false }));
  const t = addTicket(`OFF-${uniq}`);
  const off = await checkup(t.number);
  assert.equal((await ok(as(tech)('GET', `/api/checkups/${off.id}/openrepairpos`))).sends.length, 0);
  await refused(as(tech)('POST', `/api/checkups/${off.id}/openrepairpos`, {}), 409, /not switched on/);
  assert.equal(sentTo(t).length, 0);
});

test('staff can send a completed checkup by hand; a send already waiting is not doubled', { skip: !local }, async () => {
  await ok(as(owner)('PUT', '/api/openrepairpos', { url: posBase, api_key: POS_KEY, note_type: 'internal', active: true }));
  const t = addTicket(`HAND-${uniq}`);
  const open = await ok(as(tech)('POST', '/api/checkups', { template_id: tpl.id, model: `Pixel ${uniq}`, ticket_ref: t.number }));
  await refused(as(tech)('POST', `/api/checkups/${open.id}/openrepairpos`, {}), 409, /Complete the checkup/);
  await refused(as(tech)('POST', '/api/checkups/999999/openrepairpos', {}), 404);
  const c = await checkup(t.number, { sign: false });
  const sent = await ok(as(tech)('POST', `/api/checkups/${c.id}/openrepairpos`, {}));
  assert.equal(sent.sends.length, 1);
  assert.equal(sent.sends[0].reason, 'staff');
  const r = await settle(c.id);
  assert.equal(r.sends[0].state, 'sent', JSON.stringify(r.sends[0]));
  assert.match(t.notes[0].body, /completed, not signed by the customer/);
  assert.doesNotMatch(t.notes[0].body, /SHA-256/);
  // An API key acts as a manager and may send too.
  await ok(call(base, 'POST', `/api/checkups/${c.id}/openrepairpos`, {}, { key }));
  await settle(c.id);
  assert.equal(t.notes.length, 2);
});

test('when OpenRepairPOS is busy the send waits to be tried again, without a note yet', { skip: !local }, async () => {
  await ok(as(owner)('PUT', '/api/openrepairpos', { url: posBase, api_key: POS_KEY, note_type: 'internal', active: true }));
  const t = addTicket(`BUSY-${uniq}`);
  const c = await checkup(t.number);
  const r = await waitFor(async () => { const x = await ok(as(tech)('GET', `/api/checkups/${c.id}/openrepairpos`)); return x.sends[0]?.attempts === 1 ? x : null; });
  assert.equal(r.sends[0].state, 'pending');
  assert.match(r.sends[0].last_error, /answered 503: Busy/);
  const wait = new Date(r.sends[0].next_attempt_at).getTime() - Date.now();
  assert.ok(wait > 30000 && wait <= 60000, `next try in about a minute, was ${wait} ms`);
  assert.equal(t.notes.length, 0);
  assert.equal((await ok(as(owner)('GET', '/api/openrepairpos'))).pending, 1);
  // Switching the link off drops what is waiting.
  await ok(as(owner)('PUT', '/api/openrepairpos', { active: false }));
  const after = await ok(as(tech)('GET', `/api/checkups/${c.id}/openrepairpos`));
  assert.equal(after.sends[0].state, 'failed');
  assert.match(after.sends[0].last_error, /switched off/);
});

test('a send log entry cannot be changed, only its state', { skip: !!process.env.TEST_URL }, () => {
  const db = require('../src/db');
  const row = db.get('SELECT id FROM pos_pushes ORDER BY id LIMIT 1');
  assert.ok(row, 'earlier tests made a send');
  assert.throws(() => db.run('UPDATE pos_pushes SET payload = ? WHERE id = ?', '{}', row.id), /cannot be changed/);
  assert.throws(() => db.run('UPDATE pos_pushes SET ticket_ref = ? WHERE id = ?', 'X', row.id), /cannot be changed/);
  db.run('UPDATE pos_pushes SET last_error = last_error WHERE id = ?', row.id);
  // onSigned never throws, even for a checkup that does not exist.
  assert.equal(require('../src/openrepairpos').onSigned(999999999), 0);
});
