// Webhooks: the shop's outgoing connector. Admin only, https addresses only, signed
// messages, a delivery log with retries, and no way to add a supplier or change a parts link.
//
// The delivery tests post to a small receiver on 127.0.0.1, so they need
// WEBHOOK_ALLOW_LOCAL=1 in the app. On Node this file sets it. Against wrangler dev, start it
// with `npx wrangler dev --var WEBHOOK_ALLOW_LOCAL:1` and set TEST_WEBHOOK_LOCAL=1.
process.env.WEBHOOK_ALLOW_LOCAL = '1';
const test = require('node:test');
const assert = require('node:assert');
const http = require('node:http');
const crypto = require('node:crypto');
const { start, call, login, ownerCookie } = require('./helpers');

const ctx = start('webhooks');
const local = !process.env.TEST_URL || process.env.TEST_WEBHOOK_LOCAL === '1';
let base; let owner; let tech; let key; let phone;
const uniq = `${Date.now().toString(36)}${Math.floor(Math.random() * 1e6).toString(36)}`;

const as = (cookie) => (method, p, body) => call(base, method, p, body, { cookie });
const ok = async (r) => { const res = await r; assert.equal(res.status, 200, JSON.stringify(res.body)); return res.body; };
const refused = async (r, status, msg) => {
  const res = await r;
  assert.equal(res.status, status, JSON.stringify(res.body));
  if (msg) assert.match(res.body.error, msg);
  return res.body;
};

// Written out here on purpose, not imported from src/parts.js (see test/parts.test.js).
function assertPartsLink(link) {
  const u = new URL(link);
  assert.equal(u.origin, 'https://parts4cells.com');
  assert.deepEqual([...u.searchParams.keys()].sort(), ['q', 'utm_campaign', 'utm_medium', 'utm_source']);
  assert.equal(u.searchParams.get('utm_source'), 'openrepair-checkup');
  assert.equal(u.searchParams.get('utm_medium'), 'referral');
  assert.equal(u.searchParams.get('utm_campaign'), 'app_parts_links');
}

// A receiver that records every message and answers with the next planned status (200
// when nothing is planned).
const got = []; const plan = [];
const receiver = http.createServer((req, res) => {
  const chunks = [];
  req.on('data', (c) => chunks.push(c));
  req.on('end', () => {
    got.push({ path: req.url, headers: req.headers, body: Buffer.concat(chunks).toString('utf8') });
    const status = plan.shift() || 200;
    res.writeHead(status, status >= 300 && status < 400 ? { Location: 'https://example.invalid/' } : {});
    res.end('ok');
  });
});
let hookBase;
const waitFor = async (fn, ms = 8000) => {
  const until = Date.now() + ms;
  for (;;) {
    const v = await fn();
    if (v) return v;
    if (Date.now() > until) throw new Error('timed out waiting');
    await new Promise((r) => setTimeout(r, 50));
  }
};
const messages = (path) => got.filter((g) => g.path === path).map((g) => ({ ...g, json: JSON.parse(g.body) }));

test.before(async () => {
  await ctx.before(); base = ctx.base;
  owner = await ownerCookie(base);
  const email = `tech-${uniq}@shop.test`;
  await ok(as(owner)('POST', '/api/users', { name: 'Wes Webhook', email, password: 'tech password 1', role: 'tech' }));
  tech = await login(base, email, 'tech password 1');
  key = (await ok(as(owner)('POST', '/api/api-keys', { name: `hooks ${uniq}` }))).key;
  phone = (await ok(as(owner)('GET', '/api/templates'))).find((t) => t.name === 'Phone' && t.device_type === 'phone');
  receiver.listen(0, '127.0.0.1');
  await new Promise((r) => receiver.once('listening', r));
  hookBase = `http://127.0.0.1:${receiver.address().port}`;
});
test.after(async () => {
  // Remove this file's webhooks so a shared wrangler dev database stays quiet.
  for (const w of (await call(base, 'GET', '/api/webhooks', undefined, { cookie: owner })).body || []) {
    if (String(w.url).startsWith(hookBase)) await call(base, 'DELETE', `/api/webhooks/${w.id}`, undefined, { cookie: owner });
  }
  receiver.close(); ctx.after();
});

test('only an admin can see or change webhooks; an API key cannot', async () => {
  for (const [m, p] of [['GET', '/api/webhooks'], ['GET', '/api/webhooks/events'], ['POST', '/api/webhooks']]) {
    await refused(call(base, m, p, m === 'POST' ? { url: 'https://hooks.example.com/x' } : undefined, { cookie: tech }), 403, /admin/);
    await refused(call(base, m, p, m === 'POST' ? { url: 'https://hooks.example.com/x' } : undefined, { key }), 403, /admin/);
  }
  await refused(call(base, 'GET', '/api/webhooks'), 401);
  const evs = await ok(as(owner)('GET', '/api/webhooks/events'));
  assert.deepEqual(evs.map((e) => e.key), ['checkup.started', 'test.failed', 'checkup.completed', 'checkup.reopened', 'checkup.signed']);
});

test('addresses must be public https, fields are a whitelist, and the secret is shown once', async () => {
  for (const [url, msg] of [
    ['', /Enter the address/], ['ftp://hooks.example.com/', /https:\/\//], ['http://hooks.example.com/', /https:\/\//],
    ['https://user:pass@hooks.example.com/', /user name or password/], ['not a url', /https:\/\//],
    ['https://hooks.example.com/' + 'a'.repeat(600), /too long/],
  ]) await refused(as(owner)('POST', '/api/webhooks', { url }), 400, msg);
  // No supplier type, no link rewriting, no transform: unknown fields are refused, and
  // nothing is stored.
  for (const extra of [{ type: 'supplier' }, { supplier: 'Other' }, { parts_url: 'https://other.example/?q=' }, { parts_base: 'x' }, { transform: 'x' }, { headers: { a: 1 } }, { secret: 'mine' }]) {
    await refused(as(owner)('POST', '/api/webhooks', { url: 'https://hooks.example.com/a', ...extra }), 400, /Unknown webhook field/);
  }
  await refused(as(owner)('POST', '/api/webhooks', { url: 'https://hooks.example.com/a', events: ['parts.ordered'] }), 400, /Unknown event/);
  await refused(as(owner)('POST', '/api/webhooks', { url: 'https://hooks.example.com/a', events: [] }), 400, /at least one event/);

  const w = await ok(as(owner)('POST', '/api/webhooks', { name: `Zapier ${uniq}`, url: 'https://hooks.example.com/catch#frag', events: ['checkup.signed', 'checkup.signed'] }));
  assert.match(w.secret, /^whsec_[A-Za-z0-9_-]{32}$/);
  assert.equal(w.url, 'https://hooks.example.com/catch');
  assert.deepEqual(w.events, ['checkup.signed']);
  assert.equal(w.secret_hint, '...' + w.secret.slice(-4));
  const listed = (await ok(as(owner)('GET', '/api/webhooks'))).find((x) => x.id === w.id);
  assert.equal(listed.secret, undefined);
  assert.equal((await ok(as(owner)('GET', `/api/webhooks/${w.id}`))).secret, undefined);
  const rotated = await ok(as(owner)('POST', `/api/webhooks/${w.id}/secret`, {}));
  assert.notEqual(rotated.secret, w.secret);
  await refused(as(owner)('PUT', `/api/webhooks/${w.id}`, { active: 'no' }), 400, /true or false/);
  await refused(as(owner)('PUT', `/api/webhooks/${w.id}`, { supplier: 'Other' }), 400, /Unknown webhook field/);
  assert.deepEqual((await ok(as(owner)('PUT', `/api/webhooks/${w.id}`, { events: ['*', 'test.failed'] }))).events, ['*']);
  await ok(as(owner)('DELETE', `/api/webhooks/${w.id}`));
  await refused(as(owner)('GET', `/api/webhooks/${w.id}`), 404);
});

test('private network addresses are refused unless WEBHOOK_ALLOW_LOCAL is set', { skip: !!process.env.TEST_URL }, () => {
  const W = require('../src/webhooks');
  for (const h of ['localhost', 'a.localhost', 'printer.local', 'db.internal', '127.0.0.1', '10.1.2.3', '172.16.0.1', '172.31.255.255', '192.168.1.1', '169.254.169.254', '100.64.0.1', '0.0.0.0', '224.0.0.1', '[::1]', '2130706433', '0x7f000001']) assert.equal(W.isLocalHost(h), true, h);
  for (const h of ['hooks.example.com', '8.8.8.8', '172.32.0.1', '11.0.0.1', '192.169.0.1']) assert.equal(W.isLocalHost(h), false, h);
  process.env.WEBHOOK_ALLOW_LOCAL = '';
  try {
    assert.throws(() => W.create({ url: 'https://127.0.0.1/hook' }), /private network/);
    assert.throws(() => W.create({ url: 'http://localhost:8080/hook' }), /private network/);
  } finally { process.env.WEBHOOK_ALLOW_LOCAL = '1'; }
});

test('the test button sends a signed ping, and the delivery log records it', { skip: !local }, async () => {
  const w = await ok(as(owner)('POST', '/api/webhooks', { name: 'ping', url: `${hookBase}/ping-${uniq}` }));
  const d = await ok(as(owner)('POST', `/api/webhooks/${w.id}/test`, {}));
  assert.equal(d.event, 'ping');
  const [m] = await waitFor(() => { const x = messages(`/ping-${uniq}`); return x.length ? x : null; });
  assert.equal(m.headers['content-type'], 'application/json');
  assert.equal(m.headers['x-openrepair-checkup-event'], 'ping');
  assert.equal(m.headers['x-openrepair-checkup-delivery'], String(d.id));
  assert.match(m.headers['user-agent'], /^OpenRepair-Checkup-Webhook\//);
  const ts = m.headers['x-openrepair-checkup-timestamp'];
  assert.ok(Math.abs(Number(ts) - Date.now() / 1000) < 60);
  // The receiver checks the signature with the secret it was given.
  const expect = 'sha256=' + crypto.createHmac('sha256', w.secret).update(`${ts}.${m.body}`).digest('hex');
  assert.equal(m.headers['x-openrepair-checkup-signature'], expect);
  assert.equal(m.json.event, 'ping');
  assert.match(m.json.id, /^evt_[0-9a-f]{24}$/);
  assert.equal(m.json.data.webhook_id, w.id);
  const log = await waitFor(async () => { const l = await ok(as(owner)('GET', `/api/webhooks/${w.id}/deliveries`)); return l[0]?.state === 'delivered' ? l : null; });
  assert.equal(log[0].last_status, 200);
  assert.equal(log[0].attempts, 1);
  assert.equal(log[0].payload, undefined); // the list stays small; one delivery shows all
  const full = await ok(as(owner)('GET', `/api/webhooks/${w.id}/deliveries/${d.id}`));
  assert.deepEqual(full.payload, m.json);
  assert.equal(full.attempt_log.length, 1);
  assert.equal((await ok(as(owner)('GET', `/api/webhooks/${w.id}`))).last_delivered_at, full.last_attempt_at);
});

test('checkup events carry the device, the counts and server-built parts links, but no customer details', { skip: !local }, async () => {
  const path = `/flow-${uniq}`;
  const all = await ok(as(owner)('POST', '/api/webhooks', { url: hookBase + path }));
  const onlySigned = await ok(as(owner)('POST', '/api/webhooks', { url: `${hookBase}/signed-${uniq}`, events: ['checkup.signed'] }));
  const model = `Pixel 8 ${uniq}&utm_source=other https://other.example/`;
  const c = await ok(as(tech)('POST', '/api/checkups', { template_id: phone.id, brand: 'Google', model, imei_serial: '490154203237518', ticket_ref: 'T-77', customer_name: 'Casey Customer', customer_phone: '+1 555 0199' }));
  await ok(as(tech)('PUT', `/api/checkups/${c.id}/results/microphone`, { outcome: 'fail', note: 'quiet' }));
  await ok(as(tech)('PUT', `/api/checkups/${c.id}/results/microphone`, { outcome: 'fail', note: 'still quiet' })); // already failed: no second message
  for (const k of c.summary.required_missing) if (k !== 'microphone') await ok(as(tech)('PUT', `/api/checkups/${c.id}/results/${k}`, { outcome: 'pass' }));
  await ok(as(tech)('POST', `/api/checkups/${c.id}/complete`, {}));

  const ms = await waitFor(() => { const x = messages(path); return x.length >= 3 ? x : null; });
  assert.deepEqual(ms.map((m) => m.json.event), ['checkup.started', 'test.failed', 'checkup.completed']);
  for (const m of ms) {
    assert.doesNotMatch(m.body, /Casey Customer|555 0199|customer_name|customer_phone/);
    const ch = m.json.data.checkup;
    assert.equal(ch.id, c.id);
    assert.deepEqual(ch.device, { brand: 'Google', model, imei_serial: '490154203237518' });
    assert.equal(ch.ticket_ref, 'T-77');
    assert.equal(ch.api.report, `/api/checkups/${c.id}/report`);
    assert.equal(m.json.shop.name, (await ok(as(owner)('GET', '/api/settings'))).shop_name);
  }
  const failed = ms[1].json.data.item;
  assert.equal(failed.key, 'microphone');
  assert.equal(failed.note, 'quiet');
  assertPartsLink(failed.parts_link.url);
  const done = ms[2].json.data.checkup;
  assert.equal(done.status, 'completed');
  assert.equal(done.summary.fail, 1);
  assert.equal(done.failed.length, 1);
  assertPartsLink(done.failed[0].parts_link.url);
  // Every parts link in any message carries the fixed tag.
  for (const m of ms) for (const u of m.body.match(/https:\/\/parts4cells\.com[^"\\]*/g) || []) assertPartsLink(u.replace(/\\u0026/g, '&'));
  assert.equal(messages(`/signed-${uniq}`).length, 0, 'a webhook gets only the events it picked');
  await ok(as(owner)('DELETE', `/api/webhooks/${all.id}`));
  await ok(as(owner)('DELETE', `/api/webhooks/${onlySigned.id}`));
});

test('a failed send waits to be tried again, and Send again makes a new delivery with the same event id', { skip: !local }, async () => {
  const path = `/retry-${uniq}`;
  const w = await ok(as(owner)('POST', '/api/webhooks', { url: hookBase + path }));
  plan.push(500);
  const d = await ok(as(owner)('POST', `/api/webhooks/${w.id}/test`, {}));
  const first = await waitFor(async () => { const x = await ok(as(owner)('GET', `/api/webhooks/${w.id}/deliveries/${d.id}`)); return x.attempts === 1 ? x : null; });
  assert.equal(first.state, 'pending');
  assert.equal(first.last_status, 500);
  assert.match(first.last_error, /answered 500/);
  const wait = new Date(first.next_attempt_at).getTime() - Date.now();
  assert.ok(wait > 30000 && wait <= 60000, `next try in about a minute, was ${wait} ms`);
  assert.equal((await ok(as(owner)('GET', `/api/webhooks/${w.id}`))).pending, 1);

  const again = await ok(as(owner)('POST', `/api/webhooks/${w.id}/deliveries/${d.id}/redeliver`, {}));
  assert.notEqual(again.id, d.id);
  assert.equal(again.event_id, first.event_id);
  await waitFor(async () => (await ok(as(owner)('GET', `/api/webhooks/${w.id}/deliveries/${again.id}`))).state === 'delivered');
  const both = messages(path);
  assert.equal(both.length, 2);
  assert.equal(both[0].body, both[1].body, 'the same message is sent again');

  // Switching the webhook off: nothing new is queued and the waiting message is not sent.
  const off = await ok(as(owner)('PUT', `/api/webhooks/${w.id}`, { active: false }));
  assert.equal(off.active, false);
  assert.equal(off.pending, 0);
  const old = await ok(as(owner)('GET', `/api/webhooks/${w.id}/deliveries/${d.id}`));
  assert.equal(old.state, 'failed');
  assert.match(old.last_error, /switched off/);
  await refused(as(owner)('POST', `/api/webhooks/${w.id}/deliveries/${d.id}/redeliver`, {}), 409, /Switch the webhook on/);
  const before = (await ok(as(owner)('GET', `/api/webhooks/${w.id}/deliveries`))).length;
  await ok(as(tech)('POST', '/api/checkups', { template_id: phone.id, model: `Moto ${uniq}` }));
  assert.equal((await ok(as(owner)('GET', `/api/webhooks/${w.id}/deliveries`))).length, before);
  await ok(as(owner)('DELETE', `/api/webhooks/${w.id}`));
});

test('redirects are not followed', { skip: !local }, async () => {
  const path = `/redirect-${uniq}`;
  const w = await ok(as(owner)('POST', '/api/webhooks', { url: hookBase + path }));
  plan.push(302);
  const d = await ok(as(owner)('POST', `/api/webhooks/${w.id}/test`, {}));
  const x = await waitFor(async () => { const r = await ok(as(owner)('GET', `/api/webhooks/${w.id}/deliveries/${d.id}`)); return r.attempts === 1 ? r : null; });
  assert.equal(x.last_status, 302);
  assert.match(x.last_error, /redirect/);
  assert.equal(messages(path).length, 1);
  await ok(as(owner)('DELETE', `/api/webhooks/${w.id}`));
});

test('a webhook problem never stops the checkup', { skip: !!process.env.TEST_URL }, async () => {
  const W = require('../src/webhooks');
  // An event the app does not know, or a checkup that does not exist, is logged and skipped.
  const w = await ok(as(owner)('POST', '/api/webhooks', { url: 'https://hooks.example.com/never' }));
  assert.equal(W.emit('made.up', 1), 0);
  assert.equal(W.emit('checkup.started', 999999999), 0);
  await ok(as(owner)('DELETE', `/api/webhooks/${w.id}`));
  assert.equal(W.signature('whsec_x', 1700000000, '{}'), 'sha256=' + crypto.createHmac('sha256', 'whsec_x').update('1700000000.{}').digest('hex'));
});
