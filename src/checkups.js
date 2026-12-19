// Checkups: one run through a template for one device, at intake (and later at pickup).
//
// A checkup points at the exact template version it was started with. Template versions
// are never changed, so the list a checkup shows never moves under it, even if the shop
// edits the template later.
//
// Each item gets one result: pass, fail, not tested or not supported, an optional note,
// and for value items the number read off the device. Nothing is ever filled in for the
// technician: an item with no result shows as "no answer yet", never as a pass.
//
// Every failed item carries its "find this part" link, built by src/parts.js from the
// device model and the item's part category. Nothing a caller sends can change that link.
const db = require('./db');
const parts = require('./parts');
const T = require('./templates');
const W = require('./webhooks');
const { AppError } = require('./services');

const STAGES = Object.freeze(['intake', 'pickup']);
const OUTCOMES = Object.freeze(['pass', 'fail', 'not_tested', 'not_supported']);
const SOURCES = Object.freeze(['staff', 'device']);
const LIMITS = Object.freeze({ brand: 60, model: 80, imei_serial: 40, ticket_ref: 40, customer_name: 100, customer_phone: 40, note: 1000 });
const DEVICE_FIELDS = Object.freeze(['brand', 'model', 'imei_serial', 'ticket_ref', 'customer_name', 'customer_phone']);
const START_FIELDS = Object.freeze(['template_id', 'stage', ...DEVICE_FIELDS]);

const tidy = (v, max) => String(v ?? '').replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max);

// A 15 digit number is treated as an IMEI and must pass its check digit (Luhn), which
// catches most typing mistakes. Anything else is kept as a serial number.
function luhnOk(digits) {
  let sum = 0;
  for (let i = 0; i < digits.length; i++) {
    let d = Number(digits[digits.length - 1 - i]);
    if (i % 2 === 1) { d *= 2; if (d > 9) d -= 9; }
    sum += d;
  }
  return sum % 10 === 0;
}
function cleanImeiSerial(v) {
  const s = tidy(v, LIMITS.imei_serial).replace(/\s+/g, '');
  if (!s) return '';
  if (!/^[A-Za-z0-9-]+$/.test(s)) throw new AppError('IMEI or serial number may use only letters, digits and -');
  if (/^\d{15}$/.test(s) && !luhnOk(s)) throw new AppError('That IMEI does not pass its check digit. Please check it again.');
  return s.toUpperCase();
}

function checkFields(input, allowed, what) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) throw new AppError(`Send the ${what} as a JSON object`);
  for (const f of Object.keys(input)) if (!allowed.includes(f)) throw new AppError(`Unknown ${what} field: ${String(f).slice(0, 40)}`);
  for (const f of allowed) {
    const v = input[f];
    if (v !== undefined && v !== null && typeof v === 'object') throw new AppError(`${f} must be text`);
  }
}

function cleanDevice(input) {
  const out = {};
  for (const f of DEVICE_FIELDS) {
    if (input[f] === undefined) continue;
    out[f] = f === 'imei_serial' ? cleanImeiSerial(input[f]) : tidy(input[f], LIMITS[f]);
  }
  return out;
}

const row = (id) => db.get('SELECT * FROM checkups WHERE id = ?', id);
const need = (id) => { const c = row(id); if (!c) throw new AppError('Checkup not found', 404); return c; };

// The plain reason a checkup cannot change: signed and locked, or completed (reopen it).
function notOpen(c, what = 'change it') {
  if (c.signed_at) return new AppError('This checkup is signed and locked. Add a correction note instead.', 409);
  return new AppError(`This checkup is completed. Reopen it to ${what}.`, 409);
}

// The audit log of a checkup: completed, reopened, signed, and correction notes. Entries are
// only ever added; the database refuses to change or delete them (src/db.js migration 7).
const AUDIT_ACTIONS = Object.freeze(['completed', 'reopened', 'signed', 'note']);
function audit(checkupId, action, detail = '', actor = '') {
  if (!AUDIT_ACTIONS.includes(action)) throw new Error(`Unknown audit action ${action}`);
  db.run('INSERT INTO audit_log (checkup_id, action, detail, actor, created_at) VALUES (?, ?, ?, ?, ?)',
    checkupId, action, String(detail).slice(0, 2000), tidy(actor, 100), new Date().toISOString());
}
function auditLog(checkupId) {
  need(checkupId);
  return db.all('SELECT id, action, detail, actor, created_at FROM audit_log WHERE checkup_id = ? ORDER BY id', checkupId);
}

// The part category used for an item's link: the item's own, else the default for its
// phone test, else none (the link then searches for the model alone).
function partCategoryOf(item) {
  if (item.part_category) return item.part_category;
  if (item.kind === 'web') return T.WEB_TESTS.find((w) => w.key === item.web_test)?.part || null;
  return null;
}

const parseMarks = (t) => { try { const m = JSON.parse(t || '[]'); return Array.isArray(m) ? m : []; } catch { return []; } };
const parseDetail = (t) => { try { const d = JSON.parse(t || '{}'); return d && typeof d === 'object' ? d : {}; } catch { return {}; } };

// The full checkup: device details, the items of its template version, and each item's
// result. Failed items carry parts_link (placement find-part).
function get(id) {
  const c = need(id);
  const tpl = T.get(c.template_id, c.template_version);
  const results = new Map(db.all('SELECT * FROM results WHERE checkup_id = ?', id).map((r) => [r.item_key, r]));
  const items = tpl.items.map((it) => {
    const r = results.get(it.key);
    const out = {
      key: it.key, label: it.label, kind: it.kind, web_test: it.web_test, required: it.required, help: it.help, unit: it.unit, ...T.answerWordsOf(it),
      part_category: partCategoryOf(it),
      outcome: r ? r.outcome : null,
      value: r && r.value !== null && r.value !== undefined ? Number(r.value) : null,
      note: r ? r.note : '',
      source: r ? r.source : null,
      detail: r ? parseDetail(r.detail) : null,
      updated_by: r ? r.updated_by : null,
      updated_at: r ? r.updated_at : null,
      remote: r ? Number(r.remote) === 1 : false,
    };
    if (out.outcome === 'fail') out.parts_link = parts.findPart(c.model, out.part_category);
    return out;
  });
  const count = (o) => items.filter((i) => i.outcome === o).length;
  const missing = items.filter((i) => i.required && !i.outcome).map((i) => i.key);
  // The other half of the pair: an intake checkup's pickup checkup, or a pickup's intake.
  const pickupId = c.stage === 'intake' ? db.get("SELECT id FROM checkups WHERE pair_id = ? AND stage = 'pickup'", id)?.id ?? null : null;
  return {
    id: c.id, stage: c.stage, status: c.status, signed_at: c.signed_at || null, locked: !!c.signed_at,
    intake_id: c.stage === 'pickup' ? c.pair_id : null, pickup_id: pickupId, pair_id: c.stage === 'pickup' ? c.pair_id : pickupId,
    brand: c.brand, model: c.model, imei_serial: c.imei_serial, ticket_ref: c.ticket_ref,
    customer_name: c.customer_name, customer_phone: c.customer_phone,
    template: { id: tpl.id, name: tpl.name, version: tpl.version },
    created_by: c.created_by, created_at: c.created_at, updated_at: c.updated_at, completed_at: c.completed_at,
    damage_marks: parseMarks(c.damage_marks),
    photos: db.all('SELECT id, slot, source, width, height, bytes, created_by, created_at, purged_at FROM photos WHERE checkup_id = ? ORDER BY id', id)
      .map((p) => ({ ...p, purged: !!p.purged_at, purged_at: p.purged_at || null })),
    summary: { items: items.length, pass: count('pass'), fail: count('fail'), not_tested: count('not_tested'), not_supported: count('not_supported'), no_answer: items.filter((i) => !i.outcome).length, required_missing: missing },
    items,
  };
}

// The first moment of a calendar day in the shop's time zone, as a UTC time in the form the
// database keeps (YYYY-MM-DD HH:MM:SS). Staff pick days on their own clock, not in UTC.
function dayStartUtc(day, timeZone) {
  const [y, m, d] = day.split('-').map(Number);
  const guess = Date.UTC(y, m - 1, d);
  const offset = (t) => {
    const p = Object.fromEntries(new Intl.DateTimeFormat('en-US', { timeZone, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit' })
      .formatToParts(new Date(t)).map((x) => [x.type, x.value]));
    return Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour, +p.minute, +p.second) - t;
  };
  let t = guess - offset(guess);
  t = guess - offset(t); // once more, for days when the clocks change
  return new Date(t).toISOString().slice(0, 19).replace('T', ' ');
}
function cleanDay(v, name) {
  const s = String(v);
  const ok = /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(Date.parse(s + 'T00:00:00Z')) && new Date(s + 'T00:00:00Z').toISOString().startsWith(s);
  if (!ok) throw new AppError(`${name} must be a date like 2026-12-31`);
  return s;
}
const nextDay = (day) => new Date(Date.parse(day + 'T00:00:00Z') + 86400000).toISOString().slice(0, 10);

const LIST_FILTERS = Object.freeze({ stage: ['intake', 'pickup'], signed: ['yes', 'no'], failed: ['yes', 'no'] });

// Search: words (model, IMEI or serial, ticket, customer name or phone, checkup number) and
// filters: status, stage, signed, failed, and days from and to (inclusive, shop time zone).
// Each row says how many checkups this shop has for the same IMEI or serial (visits).
function list({ q = '', status = '', stage = '', signed = '', failed = '', from = '', to = '', limit = 50 } = {}) {
  const where = []; const vals = [];
  if (status) {
    if (!['open', 'completed'].includes(status)) throw new AppError('status must be open or completed');
    where.push('c.status = ?'); vals.push(status);
  }
  for (const [name, v] of Object.entries({ stage, signed, failed })) {
    if (v && !LIST_FILTERS[name].includes(v)) throw new AppError(`${name} must be ${LIST_FILTERS[name].join(' or ')}`);
  }
  if (stage) { where.push('c.stage = ?'); vals.push(stage); }
  if (signed) where.push(signed === 'yes' ? 'c.signed_at IS NOT NULL' : 'c.signed_at IS NULL');
  if (failed) where.push(`${failed === 'yes' ? '' : 'NOT '}EXISTS (SELECT 1 FROM results r WHERE r.checkup_id = c.id AND r.outcome = 'fail')`);
  if (from || to) {
    const tz = require('./services').getSettings().timezone;
    const f = from ? cleanDay(from, 'from') : ''; const t = to ? cleanDay(to, 'to') : '';
    if (f && t && f > t) throw new AppError('The from day must come before the to day');
    if (f) { where.push('c.created_at >= ?'); vals.push(dayStartUtc(f, tz)); }
    if (t) { where.push('c.created_at < ?'); vals.push(dayStartUtc(nextDay(t), tz)); }
  }
  const term = tidy(q, 60);
  if (term) {
    const like = `%${term.replace(/[\\%_]/g, (m) => '\\' + m)}%`;
    // An IMEI typed with spaces ("4901 5420 3237 518") still finds the stored one.
    const compact = term.replace(/\s+/g, '').toUpperCase();
    const likeCompact = `%${compact.replace(/[\\%_]/g, (m) => '\\' + m)}%`;
    where.push("(c.brand LIKE ? ESCAPE '\\' OR c.model LIKE ? ESCAPE '\\' OR c.imei_serial LIKE ? ESCAPE '\\' OR c.imei_serial LIKE ? ESCAPE '\\' OR c.ticket_ref LIKE ? ESCAPE '\\' OR c.customer_name LIKE ? ESCAPE '\\' OR c.customer_phone LIKE ? ESCAPE '\\' OR CAST(c.id AS TEXT) = ?)");
    vals.push(like, like, like, likeCompact, like, like, like, term.replace(/^#/, ''));
  }
  const n = Math.min(Math.max(Number(limit) || 50, 1), 200);
  return db.all(`SELECT c.*, (SELECT COUNT(*) FROM results r WHERE r.checkup_id = c.id AND r.outcome = 'fail') AS failed,
      CASE WHEN c.imei_serial = '' THEN 0 ELSE (SELECT COUNT(*) FROM checkups d WHERE d.imei_serial = c.imei_serial) END AS visits
    FROM checkups c ${where.length ? 'WHERE ' + where.join(' AND ') : ''} ORDER BY c.id DESC LIMIT ${n}`, ...vals)
    .map((c) => ({ id: c.id, stage: c.stage, pair_id: c.pair_id ?? null, status: c.status, signed_at: c.signed_at || null, brand: c.brand, model: c.model, imei_serial: c.imei_serial, ticket_ref: c.ticket_ref, customer_name: c.customer_name, failed: Number(c.failed), visits: Number(c.visits), created_by: c.created_by, created_at: c.created_at, completed_at: c.completed_at }));
}

// Starts a checkup from the current version of an active template.
function start(input, by = '') {
  checkFields(input, START_FIELDS, 'checkup');
  const stage = input.stage === undefined ? 'intake' : String(input.stage);
  if (!STAGES.includes(stage)) throw new AppError(`stage must be one of ${STAGES.join(', ')}`);
  // A pickup checkup starts from its signed intake checkup (src/pickup.js), never from here.
  if (stage !== 'intake') throw new AppError('Start a pickup checkup from its signed intake checkup');
  const tid = Number(input.template_id);
  if (!Number.isInteger(tid) || tid < 1) throw new AppError('Pick a template');
  const tpl = T.get(tid);
  if (!tpl.active) throw new AppError('That template is switched off. Pick another one.');
  const dev = cleanDevice(input);
  if (!dev.model) throw new AppError('Enter the device model');
  const r = db.run(`INSERT INTO checkups (stage, status, template_id, template_version, brand, model, imei_serial, ticket_ref, customer_name, customer_phone, created_by)
    VALUES (?, 'open', ?, ?, ?, ?, ?, ?, ?, ?, ?)`, stage, tid, tpl.version, dev.brand || '', dev.model, dev.imei_serial || '', dev.ticket_ref || '', dev.customer_name || '', dev.customer_phone || '', tidy(by, 100));
  W.emit('checkup.started', r.lastInsertRowid);
  return get(r.lastInsertRowid);
}

// Device and customer details can be corrected while the checkup is open.
function updateDevice(id, input) {
  checkFields(input, DEVICE_FIELDS, 'checkup');
  const c = need(id);
  if (c.status !== 'open') throw notOpen(c);
  if (c.stage === 'pickup') throw new AppError('A pickup checkup keeps the device details of its intake checkup. Add a correction note if something is wrong.', 409);
  const dev = cleanDevice(input);
  if (dev.model !== undefined && !dev.model) throw new AppError('Enter the device model');
  const keys = Object.keys(dev);
  if (keys.length) db.run(`UPDATE checkups SET ${keys.map((k) => `${k} = ?`).join(', ')}, updated_at = CURRENT_TIMESTAMP WHERE id = ?`, ...keys.map((k) => dev[k]), id);
  return get(id);
}

const RESULT_FIELDS = Object.freeze(['outcome', 'value', 'note']);

// Records the result of one item. key comes from the route, never from the body.
// source is 'staff' for the staff route and 'device' for the phone test pages
// (src/sessions.js), which also pass detail: what the phone test measured. Staff answers
// keep any detail the phone stored, so the report can still show what the phone saw.
// remote is true only for an answer the customer's phone sent through a remote self-test link
// (src/sessions.js), before the device reached the shop.
function setResult(id, key, input, by = '', source = 'staff', detail = null, remote = false) {
  checkFields(input, RESULT_FIELDS, 'result');
  if (!SOURCES.includes(source)) throw new AppError('Unknown result source');
  const c = need(id);
  if (c.status !== 'open') throw notOpen(c);
  const tpl = T.get(c.template_id, c.template_version);
  const item = tpl.items.find((i) => i.key === String(key));
  if (!item) throw new AppError('That item is not in this checkup', 404);

  const outcome = input.outcome === null || input.outcome === '' || input.outcome === undefined ? null : String(input.outcome);
  if (outcome !== null && !OUTCOMES.includes(outcome)) throw new AppError(`outcome must be one of ${OUTCOMES.join(', ')}`);

  let value = null;
  if (input.value !== undefined && input.value !== null && input.value !== '') {
    if (item.kind !== 'value') throw new AppError('Only number items take a value');
    value = Number(input.value);
    if (!Number.isFinite(value) || value < 0 || value > 1e6) throw new AppError('Enter the value as a number');
  }
  // A number on its own is not a pass. The technician says whether it passes.
  if (value !== null && outcome === null) throw new AppError('Choose pass or fail for this value');
  if (value !== null && !['pass', 'fail'].includes(outcome)) throw new AppError('A value can only go with pass or fail');

  const note = tidy(input.note, LIMITS.note);
  if (source === 'device' && item.kind !== 'web') throw new AppError('A phone can only answer phone tests', 403);
  const detailText = source === 'device' ? JSON.stringify(detail || {}) : null;
  const before = db.get('SELECT outcome FROM results WHERE checkup_id = ? AND item_key = ?', id, item.key)?.outcome ?? null;
  if (outcome === null && !note) {
    db.run('DELETE FROM results WHERE checkup_id = ? AND item_key = ?', id, item.key); // cleared back to "no answer yet"
  } else {
    db.run(`INSERT INTO results (checkup_id, item_key, outcome, value, note, source, updated_by, detail, remote, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, COALESCE(?, '{}'), ?, CURRENT_TIMESTAMP)
      ON CONFLICT(checkup_id, item_key) DO UPDATE SET outcome = excluded.outcome, value = excluded.value, note = excluded.note, source = excluded.source, updated_by = excluded.updated_by,
        detail = CASE WHEN ? IS NULL THEN results.detail ELSE excluded.detail END, remote = excluded.remote, updated_at = CURRENT_TIMESTAMP`,
    id, item.key, outcome, value, note, source, tidy(by, 100), detailText, source === 'device' && remote ? 1 : 0, detailText);
  }
  db.run('UPDATE checkups SET updated_at = CURRENT_TIMESTAMP WHERE id = ?', id);
  if (outcome === 'fail' && before !== 'fail') W.emit('test.failed', id, { item_key: item.key });
  return get(id);
}

// Completes the checkup once every required item has an answer. "Not tested" counts as an
// answer, so the technician can always finish, but it is never shown as a pass.
function complete(id, by = '') {
  const c = need(id);
  if (c.status !== 'open') throw new AppError('This checkup is already completed', 409);
  const now = get(id);
  if (now.summary.required_missing.length) {
    const labels = now.items.filter((i) => now.summary.required_missing.includes(i.key)).map((i) => i.label);
    throw new AppError(`Answer every required item first: ${labels.slice(0, 5).join(', ')}${labels.length > 5 ? ` and ${labels.length - 5} more` : ''}`);
  }
  db.tx(() => {
    db.run("UPDATE checkups SET status = 'completed', completed_at = CURRENT_TIMESTAMP, updated_at = CURRENT_TIMESTAMP WHERE id = ?", id);
    // A finished checkup takes no more answers from a phone.
    db.run("UPDATE test_sessions SET ended_at = ?, end_reason = 'completed' WHERE checkup_id = ? AND ended_at IS NULL", new Date().toISOString(), id);
    audit(id, 'completed', '', by);
  });
  W.emit('checkup.completed', id);
  return get(id);
}

// Until the customer signs, a completed checkup can be reopened for a fix. After signing it
// is locked for good (src/signatures.js); corrections go in the audit log as notes.
function reopen(id, by = '') {
  const c = need(id);
  if (c.signed_at) throw notOpen(c);
  if (c.status !== 'completed') throw new AppError('This checkup is not completed', 409);
  db.tx(() => {
    db.run("UPDATE checkups SET status = 'open', completed_at = NULL, updated_at = CURRENT_TIMESTAMP WHERE id = ?", id);
    audit(id, 'reopened', '', by);
  });
  W.emit('checkup.reopened', id);
  return get(id);
}

// Staff view: the parts needed for every failed item (placement parts-needed). The intake
// report (src/reports.js) shows it on screen for staff.
function partsNeeded(id) {
  const c = get(id);
  return parts.partsNeeded(c.model, c.items.filter((i) => i.outcome === 'fail').map((i) => ({ key: i.key, label: i.label, part_category: i.part_category })));
}

module.exports = { STAGES, OUTCOMES, LIMITS, AUDIT_ACTIONS, luhnOk, dayStartUtc, cleanDay, nextDay, list, get, start, updateDevice, setResult, complete, reopen, partsNeeded, notOpen, audit, auditLog };
