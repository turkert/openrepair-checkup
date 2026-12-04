// The OpenRepairPOS link: puts a checkup's results on the matching OpenRepairPOS ticket.
//
// How it works:
// - An admin pastes the shop's own OpenRepairPOS address and an API key (orp_...) made
//   there. Nothing is sent until the link is switched on.
// - When the customer signs a checkup that has a ticket reference, onSigned() queues one
//   send. Staff can also send a completed checkup by hand from the checkup screen.
// - A send finds the ticket by its number (GET /api/tickets/:number), merges the passed and
//   failed items into the ticket's pre-repair check (drop-off) or post-repair check (pickup)
//   with PUT /api/tickets/:id, and adds one note with POST /api/tickets/:id/notes. These
//   routes exist in OpenRepairPOS 0.5.0; nothing has to change there.
// - Sends wait in an outbox in the shop's own database, like webhook messages, and are
//   tried again after 1, 5, 30, 120 and 480 minutes when OpenRepairPOS cannot be reached.
//
// What it never does (AGENTS.md rule 21): it sends only to the one address an admin typed
// in, never the customer's name or phone number, photos or the signature, and never a
// parts link, because a diagnostic note shows on the customer's tracking page. It is not a
// supplier connector and has no field that could name or change a parts supplier.
const db = require('./db');
const { AppError, version } = require('./services');
const { cleanUrl, RETRY_MINUTES, MAX_ATTEMPTS } = require('./webhooks');

const FIELDS = Object.freeze(['url', 'api_key', 'note_type', 'active']);
const NOTE_TYPES = Object.freeze(['internal', 'diagnostic']);
const KEY_FORM = /^orp_[A-Za-z0-9_-]{16,120}$/;
const TIMEOUT_MS = 10000;
const MAX_ANSWER = 2000000; // a ticket with its notes; anything larger is refused
const MAX_ITEMS = 200;
const NOTE_MAX = 3000;
const KEEP_DAYS = 90;
const STAGE_FIELD = Object.freeze({ intake: 'pre_checklist', pickup: 'post_checklist' });

const tidy = (v, max) => String(v ?? '').replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max);
const nowIso = () => new Date().toISOString();

// ---- the link (admin)
const row = () => db.get('SELECT * FROM pos_link WHERE id = 1') || { url: '', api_key: '', note_type: 'internal', active: 0, updated_by: '', updated_at: null };

// The API key is never sent back; only its last four characters.
function config() {
  const r = row();
  const counts = db.get(`SELECT SUM(state = 'pending') AS pending, SUM(state = 'failed') AS failed, MAX(sent_at) AS last_sent FROM pos_pushes`) || {};
  return {
    url: r.url, key_set: !!r.api_key, key_hint: r.api_key ? '...' + r.api_key.slice(-4) : '',
    note_type: r.note_type, active: !!r.active, updated_by: r.updated_by, updated_at: r.updated_at,
    pending: Number(counts.pending || 0), failed: Number(counts.failed || 0), last_sent_at: counts.last_sent || null,
  };
}

function save(input, by = '') {
  if (!input || typeof input !== 'object' || Array.isArray(input)) throw new AppError('Send the OpenRepairPOS link as a JSON object');
  for (const f of Object.keys(input)) if (!FIELDS.includes(f)) throw new AppError(`Unknown OpenRepairPOS field: ${String(f).slice(0, 40)}`);
  const r = row();
  const next = { url: r.url, api_key: r.api_key, note_type: r.note_type, active: r.active };
  if (input.url !== undefined) next.url = baseUrl(input.url);
  if (input.api_key !== undefined && input.api_key !== '') {
    const k = String(input.api_key).trim();
    if (!KEY_FORM.test(k)) throw new AppError('Paste the API key from OpenRepairPOS. It starts with orp_');
    next.api_key = k;
  }
  if (input.note_type !== undefined) {
    if (!NOTE_TYPES.includes(input.note_type)) throw new AppError('The note type must be internal or diagnostic');
    next.note_type = input.note_type;
  }
  if (input.active !== undefined) {
    if (typeof input.active !== 'boolean') throw new AppError('active must be true or false');
    next.active = input.active ? 1 : 0;
  }
  if (next.active && (!next.url || !next.api_key)) throw new AppError('Enter the OpenRepairPOS address and API key before switching the link on');
  db.tx(() => {
    db.run(`INSERT INTO pos_link (id, url, api_key, note_type, active, updated_by, updated_at) VALUES (1, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(id) DO UPDATE SET url = excluded.url, api_key = excluded.api_key, note_type = excluded.note_type, active = excluded.active,
      updated_by = excluded.updated_by, updated_at = excluded.updated_at`, next.url, next.api_key, next.note_type, next.active, tidy(by, 100), nowIso());
    // Waiting sends are not sent to a switched off link or to an old address.
    const why = !next.active ? 'Not sent: the OpenRepairPOS link was switched off' : next.url !== r.url ? 'Not sent: the OpenRepairPOS address was changed' : '';
    if (why) db.run("UPDATE pos_pushes SET state = 'failed', next_attempt_at = NULL, last_error = ? WHERE state = 'pending'", why);
  });
  return config();
}

// Forgets the address and the key. The send log stays.
function remove() {
  db.tx(() => {
    db.run('DELETE FROM pos_link WHERE id = 1');
    db.run("UPDATE pos_pushes SET state = 'failed', next_attempt_at = NULL, last_error = 'Not sent: the OpenRepairPOS link was removed' WHERE state = 'pending'");
  });
  return config();
}

// The address of the OpenRepairPOS copy, kept with a trailing slash so api/ joins under it.
function baseUrl(v) {
  try { const t = new URL(String(v ?? '').trim()); if (t.username || t.password) throw new AppError('The address must not contain a user name or password'); } catch (e) { if (e instanceof AppError) throw e; }
  const u = new URL(cleanUrl(v));
  if (u.search) throw new AppError('Enter only the OpenRepairPOS address, with nothing after a question mark');
  if (!u.pathname.endsWith('/')) u.pathname += '/';
  return u.href;
}

// ---- talking to OpenRepairPOS
// One request. Answers { status, data } or throws a PosError with a plain reason. The
// answer is read only to find the ticket; nothing from it is kept but the ticket's id.
class PosError extends Error {
  constructor(message, retry) { super(message); this.retry = retry; }
}
async function request(link, method, path, body) {
  let res;
  try {
    const url = new URL(path, baseUrl(link.url)); // checked again: the rules may be stricter than when it was saved
    res = await fetch(url, {
      method,
      headers: { Authorization: `Bearer ${link.api_key}`, Accept: 'application/json', 'User-Agent': `OpenRepair-Checkup/${version}`, ...(body ? { 'Content-Type': 'application/json' } : {}) },
      body: body ? JSON.stringify(body) : undefined,
      redirect: 'manual',
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
  } catch (e) {
    if (e instanceof AppError) throw new PosError(e.message, false);
    throw new PosError(e?.name === 'TimeoutError' || e?.name === 'AbortError' ? `OpenRepairPOS did not answer within ${TIMEOUT_MS / 1000} seconds` : 'Could not connect to OpenRepairPOS', true);
  }
  if (res.status >= 300 && res.status < 400) {
    try { await res.body?.cancel(); } catch { /* not read */ }
    throw new PosError('OpenRepairPOS answered with a redirect. Enter its final address.', false);
  }
  const text = await res.text().catch(() => '');
  if (text.length > MAX_ANSWER) throw new PosError('The answer from OpenRepairPOS was too large', false);
  let data = null;
  try { data = text ? JSON.parse(text) : null; } catch { data = null; }
  if (res.status >= 200 && res.status < 300) {
    if (data === null) throw new PosError('The address did not answer like OpenRepairPOS. Check the address.', false);
    return { status: res.status, data };
  }
  const said = data && typeof data.error === 'string' ? `: ${tidy(data.error, 200)}` : '';
  if (res.status === 401) throw new PosError('OpenRepairPOS did not accept the API key', false);
  if (res.status === 403) throw new PosError(`OpenRepairPOS refused the API key${said}`, false);
  throw new PosError(`OpenRepairPOS answered ${res.status}${said}`, res.status >= 500 || res.status === 408 || res.status === 429);
}

// The Check the link button: reads one ticket list entry with the key, nothing else.
async function check() {
  const link = row();
  if (!link.url || !link.api_key) throw new AppError('Enter the OpenRepairPOS address and API key first');
  try {
    const r = await request(link, 'GET', 'api/tickets?limit=1');
    if (!Array.isArray(r.data)) return { ok: false, error: 'The address did not answer like OpenRepairPOS. Check the address.' };
    return { ok: true, message: 'Connected. OpenRepairPOS accepted the API key.' };
  } catch (e) {
    if (e instanceof PosError) return { ok: false, error: e.message };
    throw e;
  }
}

// ---- what is sent
// Built by the server from the saved checkup when the send is queued. Passed items are true
// and failed items false in the ticket's checklist; items not tested, not supported or with
// no answer are left out of it and named in the note instead.
const STAGE_NAME = { intake: 'drop-off', pickup: 'pickup' };
function payload(id) {
  const C = require('./checkups'); // loaded here: checkups.js loads files that load this one
  const c = C.get(id);
  const checklist = {};
  for (const i of c.items.slice(0, MAX_ITEMS)) {
    if (i.outcome !== 'pass' && i.outcome !== 'fail') continue;
    let label = tidy(i.label, 100) || i.key;
    for (let n = 2; Object.hasOwn(checklist, label); n++) label = `${tidy(i.label, 95)} (${n})`;
    checklist[label] = i.outcome === 'pass';
  }
  const names = (o) => c.items.filter((i) => i.outcome === o).map((i) => tidy(i.label, 100));
  const lines = [`OpenRepair Checkup: ${STAGE_NAME[c.stage]} checkup ${c.id}, ${c.signed_at ? `signed by the customer on ${c.signed_at.slice(0, 10)}` : 'completed, not signed by the customer'}.`];
  const device = [c.brand, c.model].map((x) => tidy(x, 80)).filter(Boolean).join(' ');
  if (device) lines.push(`Device: ${device}.`);
  const s = c.summary;
  lines.push(`Results: ${s.pass} passed, ${s.fail} failed, ${s.not_supported} could not be tested on the phone, ${s.not_tested} not tested.`);
  for (const [o, title] of [['fail', 'Failed'], ['not_supported', 'Could not be tested on the phone'], ['not_tested', 'Not tested']]) {
    const n = names(o);
    if (n.length) lines.push(`${title}: ${n.join(', ')}.`);
  }
  if (c.stage === 'pickup') {
    const cmp = require('./pickup').compare(c.id);
    const flagged = cmp.items.filter((i) => i.change === 'flagged');
    if (flagged.length) lines.push(`Passed at drop-off and not at pickup: ${flagged.map((i) => `${tidy(i.label, 100)}${i.explanation ? ` (staff note: ${tidy(i.explanation.text, 200)})` : ''}`).join('; ')}.`);
    else lines.push('Nothing that passed at drop-off fails now.');
  }
  if (c.signed_at) {
    const sig = db.get('SELECT content_hash FROM signatures WHERE checkup_id = ?', c.id);
    if (sig) lines.push(`Record SHA-256: ${sig.content_hash}`);
  }
  let note = lines.join('\n');
  if (note.length > NOTE_MAX) note = note.slice(0, NOTE_MAX - 3) + '...';
  return { field: STAGE_FIELD[c.stage], checklist, note };
}

// ---- the outbox
function queue(checkupId, reason, by) {
  const c = db.get('SELECT ticket_ref FROM checkups WHERE id = ?', checkupId);
  const at = Date.now();
  const id = db.run(`INSERT INTO pos_pushes (checkup_id, ticket_ref, reason, payload, state, step, attempts, next_attempt_at, attempt_log, created_by, created_at)
    VALUES (?, ?, ?, ?, 'pending', 0, 0, ?, '[]', ?, ?)`, checkupId, c.ticket_ref, reason, JSON.stringify(payload(checkupId)), at, tidy(by, 100), nowIso()).lastInsertRowid;
  wake(at);
  return id;
}

// Called right after the customer signs. Never throws: the link must not stop a checkup.
function onSigned(checkupId) {
  try {
    if (!row().active) return 0;
    const c = db.get('SELECT ticket_ref FROM checkups WHERE id = ?', checkupId);
    if (!c || !tidy(c.ticket_ref, 40)) return 0;
    return queue(checkupId, 'signed', 'Customer signature') ? 1 : 0;
  } catch (e) {
    console.error('OpenRepairPOS send not queued:', e.message);
    return 0;
  }
}

// Staff: send a completed checkup to its ticket now. A send already waiting is not doubled.
function sendNow(checkupId, by) {
  const C = require('./checkups');
  const c = C.get(checkupId);
  if (!row().active) throw new AppError('The OpenRepairPOS link is not switched on. An admin can set it up on the OpenRepairPOS page.', 409);
  if (c.status !== 'completed') throw new AppError('Complete the checkup first', 409);
  if (!tidy(c.ticket_ref, 40)) throw new AppError('Enter the OpenRepairPOS ticket number in the ticket reference first', 409);
  if (!db.get("SELECT id FROM pos_pushes WHERE checkup_id = ? AND state = 'pending'", c.id)) queue(c.id, 'staff', by);
  return forCheckup(c.id);
}

let waker = null;
// The runtime tells this file how to be woken at a time (ms since 1970), as for webhooks.
function setWaker(fn) { waker = fn; }
function wake(at) { try { waker?.(at); } catch (e) { console.error('OpenRepairPOS wake failed:', e.message); } }
function resume() {
  const next = db.get("SELECT MIN(next_attempt_at) AS at FROM pos_pushes WHERE state = 'pending'")?.at;
  if (next !== null && next !== undefined) wake(Number(next));
}

// One attempt, carrying on from the last step that worked, so a retry never adds the note
// twice. Returns { step, ticket_id, error, retry }.
async function attempt(p, link) {
  let step = Number(p.step); let ticketId = p.ticket_id;
  try {
    const body = JSON.parse(p.payload);
    if (step === 0) {
      let t;
      try {
        t = (await request(link, 'GET', `api/tickets/${encodeURIComponent(p.ticket_ref)}`)).data;
      } catch (e) {
        if (e instanceof PosError && /answered 404/.test(e.message)) throw new PosError(`No ticket ${tidy(p.ticket_ref, 40)} in OpenRepairPOS. Check the ticket reference.`, false);
        throw e;
      }
      if (!t || !Number.isInteger(t.id)) throw new PosError('The address did not answer like OpenRepairPOS. Check the address.', false);
      ticketId = t.id;
      // The shop's own checks on the ticket stay; ours are added or updated by name.
      const had = t[body.field] && typeof t[body.field] === 'object' && !Array.isArray(t[body.field]) ? t[body.field] : {};
      const merged = {};
      for (const [k, v] of Object.entries(had)) merged[k] = v === true;
      Object.assign(merged, body.checklist);
      await request(link, 'PUT', `api/tickets/${ticketId}`, { [body.field]: merged });
      step = 1;
    }
    if (step === 1) {
      await request(link, 'POST', `api/tickets/${ticketId}/notes`, { type: link.note_type, body: body.note });
      step = 2;
    }
    return { step, ticket_id: ticketId, error: '', retry: false };
  } catch (e) {
    const known = e instanceof PosError;
    if (!known) console.error('OpenRepairPOS send failed:', e.message);
    return { step, ticket_id: ticketId, error: known ? e.message : 'Something went wrong while sending', retry: known ? e.retry : true };
  }
}

function record(p, res) {
  const attempts = Number(p.attempts) + 1;
  let log; try { log = JSON.parse(p.attempt_log || '[]'); } catch { log = []; }
  log.push({ at: nowIso(), error: res.error });
  const state = !res.error ? 'sent' : res.retry && attempts < MAX_ATTEMPTS ? 'pending' : 'failed';
  const next = state === 'pending' ? Date.now() + RETRY_MINUTES[attempts - 1] * 60000 : null;
  db.run(`UPDATE pos_pushes SET state = ?, step = ?, ticket_id = ?, attempts = ?, next_attempt_at = ?, last_error = ?, last_attempt_at = ?, sent_at = ?, attempt_log = ?
    WHERE id = ? AND state = 'pending'`, state, res.step, res.ticket_id ?? null, attempts, next, res.error, log[log.length - 1].at,
  state === 'sent' ? log[log.length - 1].at : null, JSON.stringify(log.slice(-MAX_ATTEMPTS)), p.id);
}

let running = null;
function deliverDue({ max = 50 } = {}) {
  if (running) return running;
  running = (async () => {
    let sent = 0;
    const tried = new Set();
    while (sent < max) {
      const due = db.all("SELECT * FROM pos_pushes WHERE state = 'pending' AND next_attempt_at <= ? ORDER BY next_attempt_at, id LIMIT 10", Date.now()).filter((p) => !tried.has(p.id));
      if (!due.length) break;
      for (const p of due) {
        tried.add(p.id);
        const link = row();
        const now = db.get('SELECT state FROM pos_pushes WHERE id = ?', p.id);
        if (!now || now.state !== 'pending') continue;
        if (!link.active) { record(p, { step: p.step, ticket_id: p.ticket_id, error: 'Not sent: the OpenRepairPOS link is switched off', retry: false }); continue; }
        record(p, await attempt(p, link));
        sent++;
      }
    }
    prune();
    resume();
    return sent;
  })().catch((e) => { console.error('OpenRepairPOS run failed:', e.message); return 0; }).finally(() => { running = null; });
  return running;
}

// The log keeps 90 days. Waiting sends are never dropped.
function prune() {
  db.run("DELETE FROM pos_pushes WHERE state != 'pending' AND created_at < ?", new Date(Date.now() - KEEP_DAYS * 86400000).toISOString());
}

// ---- the log
const STATE = Object.freeze({ pending: 'pending', sent: 'sent', failed: 'failed' });
function shape(p) {
  return {
    id: p.id, checkup_id: p.checkup_id, ticket_ref: p.ticket_ref, reason: p.reason, state: STATE[p.state] || p.state,
    attempts: p.attempts, next_attempt_at: p.next_attempt_at ? new Date(Number(p.next_attempt_at)).toISOString() : null,
    last_error: p.last_error || '', last_attempt_at: p.last_attempt_at || null, sent_at: p.sent_at || null,
    created_by: p.created_by, created_at: p.created_at,
  };
}
// Staff, on the checkup screen.
function forCheckup(checkupId) {
  require('./checkups').get(checkupId); // 404 when the checkup does not exist
  const c = db.get('SELECT ticket_ref FROM checkups WHERE id = ?', checkupId);
  return {
    link_active: !!row().active, ticket_ref: c.ticket_ref,
    sends: db.all('SELECT * FROM pos_pushes WHERE checkup_id = ? ORDER BY id DESC LIMIT 20', checkupId).map(shape),
  };
}
// Admin: the last sends, with what was sent.
function log({ limit = 50 } = {}) {
  const n = Math.min(Math.max(Number(limit) || 50, 1), 200);
  return db.all(`SELECT * FROM pos_pushes ORDER BY id DESC LIMIT ${n}`).map((p) => {
    let sent = null; try { sent = JSON.parse(p.payload); } catch { /* shown as nothing */ }
    return { ...shape(p), payload: sent };
  });
}

module.exports = { FIELDS, NOTE_TYPES, config, save, remove, check, payload, onSigned, sendNow, setWaker, resume, deliverDue, forCheckup, log, prune };
