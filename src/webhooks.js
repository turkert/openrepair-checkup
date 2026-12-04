// Webhooks: the shop's own outgoing connector. When something happens to a checkup, the
// app sends a signed JSON message to the addresses an admin added on the Webhooks page.
//
// How it works:
// - emit() runs right after the action. It writes one delivery row per webhook that wants
//   the event (an outbox in the shop's own database) and never fails the action itself.
// - deliverDue() sends the rows that are due. On Cloudflare a Durable Object alarm wakes it,
//   on Node.js a timer (setWaker below). A failed send is tried again later, up to 6 times.
// - Every attempt is kept in the delivery log, which an admin can read and send again.
//
// What a webhook can never do (AGENTS.md rule 19): there is one connector type here, the
// webhook. It has no supplier type, cannot register a parts supplier and cannot change a
// parts link: the parts links in a message are the ones src/checkups.js built for staff.
// Messages carry no customer name or phone number. Addresses are only the ones the shop's
// admin typed in; the app sends nothing anywhere else.
const crypto = require('node:crypto');
const db = require('./db');
const { AppError, getSettings, version } = require('./services');

const EVENTS = Object.freeze([
  Object.freeze({ key: 'checkup.started', label: 'A checkup was started (drop-off or pickup)' }),
  Object.freeze({ key: 'test.failed', label: 'A test or check failed' }),
  Object.freeze({ key: 'checkup.completed', label: 'A checkup was completed' }),
  Object.freeze({ key: 'checkup.reopened', label: 'A completed checkup was reopened' }),
  Object.freeze({ key: 'checkup.signed', label: 'The customer signed' }),
]);
const EVENT_KEYS = Object.freeze(EVENTS.map((e) => e.key));
const PING = 'ping'; // the "Send a test" button; goes only to the webhook it was sent from

const MAX_WEBHOOKS = 10;
const MAX_URL = 500;
const NAME_MAX = 60;
const TIMEOUT_MS = 10000;
// Minutes to wait after failed attempt 1, 2, 3, 4, 5. Attempt 6 is the last.
const RETRY_MINUTES = Object.freeze([1, 5, 30, 120, 480]);
const MAX_ATTEMPTS = RETRY_MINUTES.length + 1;
const KEEP_DAYS = 30;
const KEEP_ROWS = 2000;
const FIELDS = Object.freeze(['name', 'url', 'events', 'active']);
const SECRET_PREFIX = 'whsec_';
const HEADER = 'X-OpenRepair-Checkup';

const tidy = (v, max) => String(v ?? '').replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max);
const nowIso = () => new Date().toISOString();

// ---- addresses
// https only. Addresses inside the shop's own network (localhost, private and link-local
// ranges, raw IPv6) are refused, unless WEBHOOK_ALLOW_LOCAL=1 is set for development, which
// also allows plain http to those addresses.
const allowLocal = () => process.env.WEBHOOK_ALLOW_LOCAL === '1';
function isLocalHost(host) {
  const h = host.toLowerCase();
  if (h === 'localhost' || h.endsWith('.localhost') || h.endsWith('.local') || h.endsWith('.internal')) return true;
  if (h.startsWith('[')) return true; // IPv6 literal: never needed for a public service
  const m = h.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
  if (!m) return /^\d+$/.test(h) || /^0x/i.test(h); // numeric host forms such as 2130706433
  const [a, b] = [Number(m[1]), Number(m[2])];
  return a === 0 || a === 10 || a === 127 || (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || (a === 100 && b >= 64 && b <= 127) || a >= 224;
}
function cleanUrl(v) {
  const s = String(v ?? '').trim();
  if (!s) throw new AppError('Enter the address to send to');
  if (s.length > MAX_URL) throw new AppError(`The address is too long. The limit is ${MAX_URL} characters.`);
  let u; try { u = new URL(s); } catch { throw new AppError('The address must start with https://'); }
  if (u.username || u.password) throw new AppError('The address must not contain a user name or password. Use the signing secret instead.');
  const local = isLocalHost(u.hostname);
  if (local && !allowLocal()) throw new AppError('That address is inside a private network. Use a public https:// address.');
  if (!(u.protocol === 'https:' || (u.protocol === 'http:' && local && allowLocal()))) throw new AppError('The address must start with https://');
  u.hash = '';
  return u.href;
}
function cleanEvents(v) {
  if (v === undefined) return ['*'];
  if (!Array.isArray(v) || !v.length) throw new AppError('Pick at least one event, or "*" for all events');
  const out = [];
  for (const e of v) {
    const k = String(e);
    if (k !== '*' && !EVENT_KEYS.includes(k)) throw new AppError(`Unknown event: ${k.slice(0, 40)}`);
    if (!out.includes(k)) out.push(k);
  }
  return out.includes('*') ? ['*'] : out;
}
function checkFields(input) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) throw new AppError('Send the webhook as a JSON object');
  for (const f of Object.keys(input)) if (!FIELDS.includes(f)) throw new AppError(`Unknown webhook field: ${String(f).slice(0, 40)}`);
}

// ---- webhooks (admin)
const newSecret = () => SECRET_PREFIX + crypto.randomBytes(24).toString('base64url');
const parseEvents = (t) => { try { const e = JSON.parse(t); return Array.isArray(e) ? e : ['*']; } catch { return ['*']; } };

function shape(w) {
  const counts = db.get(`SELECT SUM(state = 'pending') AS pending, SUM(state = 'failed') AS failed, MAX(CASE WHEN state = 'delivered' THEN last_attempt_at END) AS last_ok
    FROM webhook_deliveries WHERE webhook_id = ?`, w.id) || {};
  return {
    id: w.id, name: w.name, url: w.url, events: parseEvents(w.events), active: !!w.active,
    secret_hint: '...' + String(w.secret).slice(-4),
    pending: Number(counts.pending || 0), failed: Number(counts.failed || 0), last_delivered_at: counts.last_ok || null,
    created_by: w.created_by, created_at: w.created_at, updated_at: w.updated_at,
  };
}
function need(id) {
  const w = db.get('SELECT * FROM webhooks WHERE id = ?', Number(id));
  if (!w) throw new AppError('Webhook not found', 404);
  return w;
}

const events = () => EVENTS.map((e) => ({ ...e }));
const list = () => db.all('SELECT * FROM webhooks ORDER BY id').map(shape);
const get = (id) => shape(need(id));

// The signing secret is shown once, when the webhook is made or the secret is replaced.
function create(input, by = '') {
  checkFields(input);
  if (Number(db.get('SELECT COUNT(*) AS n FROM webhooks').n) >= MAX_WEBHOOKS) throw new AppError(`A shop can have up to ${MAX_WEBHOOKS} webhooks`);
  const url = cleanUrl(input.url);
  const evs = cleanEvents(input.events);
  const secret = newSecret();
  const at = nowIso();
  const r = db.run('INSERT INTO webhooks (name, url, events, secret, active, created_by, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
    tidy(input.name, NAME_MAX), url, JSON.stringify(evs), secret, input.active === false ? 0 : 1, tidy(by, 100), at, at);
  return { ...get(r.lastInsertRowid), secret };
}

function update(id, input) {
  checkFields(input);
  const w = need(id);
  const next = {
    name: input.name === undefined ? w.name : tidy(input.name, NAME_MAX),
    url: input.url === undefined ? w.url : cleanUrl(input.url),
    events: input.events === undefined ? w.events : JSON.stringify(cleanEvents(input.events)),
    active: input.active === undefined ? w.active : (input.active === true ? 1 : input.active === false ? 0 : (() => { throw new AppError('active must be true or false'); })()),
  };
  db.tx(() => {
    db.run('UPDATE webhooks SET name = ?, url = ?, events = ?, active = ?, updated_at = ? WHERE id = ?', next.name, next.url, next.events, next.active, nowIso(), w.id);
    // Messages waiting for a switched off webhook, or for its old address, are not sent.
    const why = !next.active ? 'Not sent: the webhook was switched off' : next.url !== w.url ? 'Not sent: the address was changed' : '';
    if (why) db.run("UPDATE webhook_deliveries SET state = 'failed', next_attempt_at = NULL, last_error = ? WHERE webhook_id = ? AND state = 'pending'", why, w.id);
  });
  return get(w.id);
}

function remove(id) {
  const w = need(id);
  db.tx(() => {
    db.run('DELETE FROM webhook_deliveries WHERE webhook_id = ?', w.id);
    db.run('DELETE FROM webhooks WHERE id = ?', w.id);
  });
  return { ok: true };
}

function rotateSecret(id) {
  const w = need(id);
  const secret = newSecret();
  db.run('UPDATE webhooks SET secret = ?, updated_at = ? WHERE id = ?', secret, nowIso(), w.id);
  return { ...get(w.id), secret };
}

// ---- messages
// What a checkup message says. Built by the server from the saved checkup; nothing a
// caller sends is copied in. Failed items carry the staff "find this part" link that
// src/checkups.js built. No customer name or phone number.
function checkupData(id) {
  const c = require('./checkups').get(id); // loaded here: checkups.js loads this file
  return {
    id: c.id, stage: c.stage, status: c.status, intake_id: c.intake_id, pickup_id: c.pickup_id,
    device: { brand: c.brand, model: c.model, imei_serial: c.imei_serial },
    ticket_ref: c.ticket_ref,
    template: c.template,
    created_by: c.created_by, created_at: c.created_at, completed_at: c.completed_at || null, signed_at: c.signed_at,
    summary: { items: c.summary.items, pass: c.summary.pass, fail: c.summary.fail, not_tested: c.summary.not_tested, not_supported: c.summary.not_supported, no_answer: c.summary.no_answer },
    failed: c.items.filter((i) => i.outcome === 'fail').map((i) => ({ key: i.key, label: i.label, source: i.source, note: i.note, part_category: i.part_category, parts_link: i.parts_link })),
    api: { checkup: `/api/checkups/${c.id}`, report: `/api/checkups/${c.id}/report` },
  };
}

function message(event, data) {
  return { id: 'evt_' + crypto.randomBytes(12).toString('hex'), event, created_at: nowIso(), app: { name: 'OpenRepair Checkup', version }, shop: { name: getSettings().shop_name }, data };
}

function queue(hookIds, msg) {
  const body = JSON.stringify(msg);
  const at = Date.now();
  const ids = [];
  db.tx(() => {
    for (const hid of hookIds) {
      ids.push(db.run(`INSERT INTO webhook_deliveries (webhook_id, event, event_id, payload, state, attempts, next_attempt_at, attempt_log, created_at)
        VALUES (?, ?, ?, ?, 'pending', 0, ?, '[]', ?)`, hid, msg.event, msg.id, body, at, nowIso()).lastInsertRowid);
    }
  });
  if (ids.length) wake(at);
  return ids;
}

const wants = (w, event) => { const e = parseEvents(w.events); return e.includes('*') || e.includes(event); };

// Called right after an action. Never throws: a webhook problem must not stop a checkup.
// extra: { item_key } for test.failed.
function emit(event, checkupId, extra = {}) {
  try {
    if (!EVENT_KEYS.includes(event)) throw new Error(`Unknown webhook event ${event}`);
    const hooks = db.all('SELECT id, events FROM webhooks WHERE active = 1').filter((w) => wants(w, event));
    if (!hooks.length) return 0; // nothing to build when no webhook wants it
    const data = { checkup: checkupData(checkupId) };
    if (event === 'test.failed') {
      const item = data.checkup.failed.find((i) => i.key === extra.item_key);
      if (!item) return 0;
      data.item = item;
    }
    return queue(hooks.map((w) => w.id), message(event, data)).length;
  } catch (e) {
    console.error('webhook not queued:', e.message);
    return 0;
  }
}

// The "Send a test" button: one ping to this webhook only, even if it is switched off.
function test(id) {
  const w = need(id);
  const [did] = queue([w.id], message(PING, { message: 'Test message from OpenRepair Checkup', webhook_id: w.id }));
  return delivery(w.id, did);
}

// ---- sending
let waker = null;
// The runtime tells this file how to be woken at a time (ms since 1970): a Durable Object
// alarm on Cloudflare, a timer on Node.js.
function setWaker(fn) { waker = fn; }
function wake(at) { try { waker?.(at); } catch (e) { console.error('webhook wake failed:', e.message); } }
// After a restart: wake for anything still waiting.
function resume() {
  const next = db.get("SELECT MIN(next_attempt_at) AS at FROM webhook_deliveries WHERE state = 'pending'")?.at;
  if (next !== null && next !== undefined) wake(Number(next));
}

const signature = (secret, timestamp, body) => 'sha256=' + crypto.createHmac('sha256', secret).update(`${timestamp}.${body}`).digest('hex');

// One attempt. Returns { status, error, ms }; never throws.
async function send(d) {
  const timestamp = Math.floor(Date.now() / 1000);
  const started = Date.now();
  const headers = {
    'Content-Type': 'application/json',
    'User-Agent': `OpenRepair-Checkup-Webhook/${version}`,
    [`${HEADER}-Event`]: d.event,
    [`${HEADER}-Delivery`]: String(d.id),
    [`${HEADER}-Timestamp`]: String(timestamp),
    [`${HEADER}-Signature`]: signature(d.secret, timestamp, d.payload),
  };
  try {
    cleanUrl(d.url); // the rules may be stricter than when the address was saved
    const r = await fetch(d.url, { method: 'POST', headers, body: d.payload, redirect: 'manual', signal: AbortSignal.timeout(TIMEOUT_MS) });
    try { await r.body?.cancel(); } catch { /* the answer's body is never read or kept */ }
    const ms = Date.now() - started;
    if (r.status >= 200 && r.status < 300) return { status: r.status, error: '', ms };
    if (r.status >= 300 && r.status < 400) return { status: r.status, error: 'The address answered with a redirect. Redirects are not followed; use the final address.', ms };
    return { status: r.status, error: `The address answered ${r.status}`, ms };
  } catch (e) {
    const ms = Date.now() - started;
    const why = e instanceof AppError ? e.message : e?.name === 'TimeoutError' || e?.name === 'AbortError' ? `No answer within ${TIMEOUT_MS / 1000} seconds` : 'Could not connect to the address';
    return { status: null, error: why, ms };
  }
}

function record(d, res) {
  const attempts = Number(d.attempts) + 1;
  const log = (() => { try { return JSON.parse(d.attempt_log || '[]'); } catch { return []; } })();
  log.push({ at: nowIso(), status: res.status, error: res.error, ms: res.ms });
  const ok = !res.error;
  const state = ok ? 'delivered' : attempts >= MAX_ATTEMPTS ? 'failed' : 'pending';
  const next = state === 'pending' ? Date.now() + RETRY_MINUTES[attempts - 1] * 60000 : null;
  db.run(`UPDATE webhook_deliveries SET state = ?, attempts = ?, next_attempt_at = ?, last_status = ?, last_error = ?, last_duration_ms = ?, last_attempt_at = ?, attempt_log = ?
    WHERE id = ? AND state = 'pending'`, state, attempts, next, res.status, res.error, res.ms, log[log.length - 1].at, JSON.stringify(log.slice(-MAX_ATTEMPTS)), d.id);
}

// Sends what is due, oldest first, one at a time. Only one run at once; a call during a run
// waits for it. Returns how many attempts were made.
let running = null;
function deliverDue({ max = 50 } = {}) {
  if (running) return running;
  running = (async () => {
    let sent = 0;
    const tried = new Set();
    while (sent < max) {
      const due = db.all(`SELECT d.*, w.url, w.secret FROM webhook_deliveries d JOIN webhooks w ON w.id = d.webhook_id
        WHERE d.state = 'pending' AND d.next_attempt_at <= ? ORDER BY d.next_attempt_at, d.id LIMIT 10`, Date.now()).filter((d) => !tried.has(d.id));
      if (!due.length) break;
      for (const d of due) {
        tried.add(d.id);
        // Checked again: the webhook may have been switched off or changed while an earlier
        // message in this run was being sent.
        const now = db.get('SELECT d.state, w.url, w.secret FROM webhook_deliveries d JOIN webhooks w ON w.id = d.webhook_id WHERE d.id = ?', d.id);
        if (!now || now.state !== 'pending') continue;
        record(d, await send({ ...d, url: now.url, secret: now.secret }));
        sent++;
      }
    }
    prune();
    resume();
    return sent;
  })().catch((e) => { console.error('webhook run failed:', e.message); return 0; }).finally(() => { running = null; });
  return running;
}

// The log keeps 30 days and at most 2,000 finished messages. Waiting ones are never dropped.
function prune() {
  const cutoff = new Date(Date.now() - KEEP_DAYS * 86400000).toISOString();
  db.run("DELETE FROM webhook_deliveries WHERE state != 'pending' AND created_at < ?", cutoff);
  db.run(`DELETE FROM webhook_deliveries WHERE state != 'pending' AND id NOT IN
    (SELECT id FROM webhook_deliveries WHERE state != 'pending' ORDER BY id DESC LIMIT ${KEEP_ROWS})`);
}

// ---- delivery log (admin)
function shapeDelivery(d, full = false) {
  const out = {
    id: d.id, webhook_id: d.webhook_id, event: d.event, event_id: d.event_id, state: d.state, attempts: d.attempts,
    next_attempt_at: d.next_attempt_at ? new Date(Number(d.next_attempt_at)).toISOString() : null,
    last_status: d.last_status ?? null, last_error: d.last_error || '', last_duration_ms: d.last_duration_ms ?? null,
    last_attempt_at: d.last_attempt_at || null, created_at: d.created_at,
  };
  if (full) {
    try { out.attempt_log = JSON.parse(d.attempt_log || '[]'); } catch { out.attempt_log = []; }
    try { out.payload = JSON.parse(d.payload); } catch { out.payload = null; }
  }
  return out;
}
function deliveries(webhookId, { limit = 50 } = {}) {
  need(webhookId);
  const n = Math.min(Math.max(Number(limit) || 50, 1), 200);
  return db.all(`SELECT * FROM webhook_deliveries WHERE webhook_id = ? ORDER BY id DESC LIMIT ${n}`, Number(webhookId)).map((d) => shapeDelivery(d));
}
function delivery(webhookId, id) {
  const d = db.get('SELECT * FROM webhook_deliveries WHERE id = ? AND webhook_id = ?', Number(id), Number(webhookId));
  if (!d) throw new AppError('Delivery not found', 404);
  return shapeDelivery(d, true);
}
// Sends the same message again as a new delivery with the same event id, so the receiver
// can tell it is a repeat. The old entry stays in the log as it was.
function redeliver(webhookId, id) {
  const w = need(webhookId);
  if (!w.active) throw new AppError('Switch the webhook on first', 409);
  const d = db.get('SELECT * FROM webhook_deliveries WHERE id = ? AND webhook_id = ?', Number(id), w.id);
  if (!d) throw new AppError('Delivery not found', 404);
  const at = Date.now();
  const r = db.run(`INSERT INTO webhook_deliveries (webhook_id, event, event_id, payload, state, attempts, next_attempt_at, attempt_log, created_at)
    VALUES (?, ?, ?, ?, 'pending', 0, ?, '[]', ?)`, w.id, d.event, d.event_id, d.payload, at, nowIso());
  wake(at);
  return delivery(w.id, r.lastInsertRowid);
}

module.exports = {
  EVENT_KEYS, PING, MAX_WEBHOOKS, MAX_ATTEMPTS, RETRY_MINUTES, HEADER,
  events, list, get, create, update, remove, rotateSecret, test, emit,
  setWaker, resume, deliverDue, deliveries, delivery, redeliver, prune, signature, isLocalHost, cleanUrl,
};
