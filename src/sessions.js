// Test sessions: how the customer's phone runs the phone tests with no app and no login.
//
// Staff starts a session on an open checkup. The app makes a random one-time token, stores
// only its SHA-256 hash, and shows the link as a QR code. The phone opens /t/<token>, runs
// the phone tests of that checkup and posts each result straight away, so a dropped
// connection loses nothing already sent.
//
// A session ends after 30 minutes, when staff ends it or starts a new one, when the phone
// says it is finished, or when the checkup is completed. An ended link never works again.
//
// A remote self-test is the same link with a longer life (1 to 72 hours, 24 by default), for
// a drop-off checkup only. Staff sends it to the customer by their own means (the app sends
// nothing), the customer runs the phone tests at home before drop-off, and each answer is
// marked remote so the report says it was run before the shop had the device.
//
// The phone sees only what it needs: the shop name, the device model and its list of phone
// tests. It never sees customer details, staff notes or parts links, and it can only answer
// phone test items. It never changes an answer staff already gave.
const crypto = require('node:crypto');
const db = require('./db');
const C = require('./checkups');
const { AppError, getSettings } = require('./services');

const TTL_MINUTES = 30;
const REMOTE_HOURS = Object.freeze({ min: 1, max: 72, default: 24 });
const START_FIELDS = Object.freeze(['remote', 'hours']);
const TOKEN_RE = /^[A-Za-z0-9_-]{43}$/; // 32 random bytes, base64url
const DEVICE_OUTCOMES = Object.freeze(['pass', 'fail', 'not_supported']);
const MAX_DETAIL = 4000; // characters of JSON
const MAX_NOTE = 300;

const sha = (s) => crypto.createHash('sha256').update(s).digest('hex');
const now = () => new Date();
const isLive = (s, at = now()) => s && !s.ended_at && Date.parse(s.expires_at) > at.getTime();

function end(id, reason) {
  db.run('UPDATE test_sessions SET ended_at = ?, end_reason = ? WHERE id = ? AND ended_at IS NULL', now().toISOString(), reason, id);
}
function endAll(checkupId, reason) {
  db.run('UPDATE test_sessions SET ended_at = ?, end_reason = ? WHERE checkup_id = ? AND ended_at IS NULL', now().toISOString(), reason, checkupId);
}

// The address the phone should open. The shop's public address when set, else the address
// staff is using right now.
function baseUrl(origin) {
  const set = getSettings().public_url;
  return (set || origin || '').replace(/\/+$/, '');
}

// Staff: starts a session for an open checkup that has phone tests. Any earlier session of
// the same checkup ends, so only one phone link works at a time. The token is returned
// once, inside the link, and never stored.
// options: { remote: true, hours } makes a remote self-test link instead of the counter QR.
function startOptions(input) {
  if (input === undefined || input === null) return { remote: false, minutes: TTL_MINUTES };
  if (typeof input !== 'object' || Array.isArray(input)) throw new AppError('Send the options as a JSON object');
  for (const f of Object.keys(input)) if (!START_FIELDS.includes(f)) throw new AppError(`Unknown field: ${String(f).slice(0, 40)}`);
  if (input.remote !== undefined && input.remote !== null && typeof input.remote !== 'boolean') throw new AppError('remote must be true or false');
  const remote = input.remote === true;
  if (!remote) {
    if (input.hours !== undefined && input.hours !== null) throw new AppError('hours is only for a remote self-test link');
    return { remote: false, minutes: TTL_MINUTES };
  }
  const hours = input.hours === undefined || input.hours === null || input.hours === '' ? REMOTE_HOURS.default : Number(input.hours);
  if (!Number.isInteger(hours) || hours < REMOTE_HOURS.min || hours > REMOTE_HOURS.max) throw new AppError(`hours must be a whole number from ${REMOTE_HOURS.min} to ${REMOTE_HOURS.max}`);
  return { remote: true, minutes: hours * 60 };
}

function start(checkupId, by = '', origin = '', options = undefined) {
  const opt = startOptions(options);
  const c = C.get(checkupId);
  if (c.status !== 'open') throw C.notOpen(c, 'run phone tests');
  if (!c.items.some((i) => i.kind === 'web')) throw new AppError('This checkup has no phone tests. Add them to the template to use the QR code.');
  if (opt.remote && c.stage !== 'intake') throw new AppError('A self-test at home is only for a drop-off checkup. At pickup the device is at the counter: use the QR code.');
  const token = crypto.randomBytes(32).toString('base64url');
  const expires = new Date(now().getTime() + opt.minutes * 60000).toISOString();
  const mode = opt.remote ? 'remote' : 'counter';
  const r = db.tx(() => {
    endAll(c.id, 'replaced');
    return db.run('INSERT INTO test_sessions (checkup_id, token_hash, created_by, expires_at, mode) VALUES (?, ?, ?, ?, ?)', c.id, sha(token), String(by).slice(0, 100), expires, mode);
  });
  return { id: Number(r.lastInsertRowid), checkup_id: c.id, mode, url: `${baseUrl(origin)}/t/${token}`, expires_at: expires, minutes: opt.minutes };
}

// Staff: the state of the newest session of a checkup, without its token.
function status(checkupId) {
  C.get(checkupId); // 404 when the checkup does not exist
  const s = db.get('SELECT * FROM test_sessions WHERE checkup_id = ? ORDER BY id DESC LIMIT 1', checkupId);
  if (!s) return { active: false };
  return {
    active: isLive(s), id: s.id, mode: s.mode || 'counter', created_by: s.created_by, created_at: s.created_at, expires_at: s.expires_at,
    opened_at: s.opened_at, ended_at: s.ended_at, end_reason: s.end_reason || (isLive(s) ? null : 'expired'), device: s.device_summary,
  };
}

// Staff: ends the live session of a checkup, if there is one.
function stop(checkupId) {
  C.get(checkupId);
  endAll(checkupId, 'staff');
  return status(checkupId);
}

// Finds the live session for a token, or explains plainly why the link does not work.
function find(token) {
  const gone = () => new AppError('This test link has ended. Ask the shop for a new QR code.', 410);
  if (!TOKEN_RE.test(String(token || ''))) throw gone();
  const s = db.get('SELECT * FROM test_sessions WHERE token_hash = ?', sha(String(token)));
  if (!isLive(s)) throw gone();
  const c = db.get('SELECT status FROM checkups WHERE id = ?', s.checkup_id);
  if (!c || c.status !== 'open') { end(s.id, 'completed'); throw gone(); }
  return s;
}

// A short description of the phone for the staff screen: browser family and system only.
function deviceSummary(ua) {
  const u = String(ua || '');
  const os = /iPhone|iPad|iPod/.test(u) ? 'iOS' : /Android/.test(u) ? 'Android' : /Windows/.test(u) ? 'Windows' : /Mac OS X/.test(u) ? 'macOS' : /Linux/.test(u) ? 'Linux' : 'Unknown system';
  const br = /SamsungBrowser/.test(u) ? 'Samsung Internet' : /EdgA?\//.test(u) ? 'Edge' : /FxiOS|Firefox/.test(u) ? 'Firefox' : /CriOS|Chrome/.test(u) ? 'Chrome' : /Safari/.test(u) ? 'Safari' : 'Unknown browser';
  return `${br} on ${os}`;
}

// Phone: what the test page needs. Opening the link is recorded so staff sees the phone
// has connected.
function view(token, ua = '') {
  const s = find(token);
  if (!s.opened_at) db.run('UPDATE test_sessions SET opened_at = ?, device_summary = ? WHERE id = ?', now().toISOString(), deviceSummary(ua), s.id);
  const c = C.get(s.checkup_id);
  const settings = getSettings();
  return {
    shop_name: settings.shop_name,
    language: settings.customer_language,
    device: [c.brand, c.model].filter(Boolean).join(' '),
    stage: c.stage,
    remote: s.mode === 'remote',
    expires_at: s.expires_at,
    tests: c.items.filter((i) => i.kind === 'web').map((i) => ({
      key: i.key, label: i.label, web_test: i.web_test, help: i.help, required: i.required,
      outcome: i.outcome, done_by: i.outcome ? i.source : null,
    })),
  };
}

// Only plain values, at most two levels deep, so a phone cannot store anything else.
function cleanDetail(d) {
  if (d === undefined || d === null) return {};
  if (typeof d !== 'object' || Array.isArray(d)) throw new AppError('detail must be a JSON object');
  const plain = (v, depth) => {
    if (v === null || typeof v === 'number' || typeof v === 'boolean') return Number.isNaN(v) ? null : v;
    if (typeof v === 'string') return v.slice(0, 200);
    if (depth >= 2) throw new AppError('detail is nested too deeply');
    if (Array.isArray(v)) return v.slice(0, 500).map((x) => plain(x, depth + 1));
    if (typeof v === 'object') return Object.fromEntries(Object.entries(v).slice(0, 50).map(([k, x]) => [String(k).slice(0, 40), plain(x, depth + 1)]));
    throw new AppError('detail holds a value that is not allowed');
  };
  const out = plain(d, 0);
  if (JSON.stringify(out).length > MAX_DETAIL) throw new AppError('detail is too large');
  return out;
}

const RESULT_FIELDS = Object.freeze(['outcome', 'note', 'detail']);

// Phone: records the result of one phone test. The item key comes from the route.
function record(token, key, input) {
  const s = find(token);
  if (!input || typeof input !== 'object' || Array.isArray(input)) throw new AppError('Send the result as a JSON object');
  for (const f of Object.keys(input)) if (!RESULT_FIELDS.includes(f)) throw new AppError(`Unknown result field: ${String(f).slice(0, 40)}`);
  const outcome = String(input.outcome ?? '');
  if (!DEVICE_OUTCOMES.includes(outcome)) throw new AppError(`outcome must be one of ${DEVICE_OUTCOMES.join(', ')}`);
  if (input.note !== undefined && input.note !== null && typeof input.note !== 'string') throw new AppError('note must be text');
  const detail = cleanDetail(input.detail);
  const note = String(input.note ?? '').slice(0, MAX_NOTE);
  const c = C.get(s.checkup_id);
  const item = c.items.find((i) => i.key === String(key));
  if (!item || item.kind !== 'web') throw new AppError('That is not a phone test in this checkup', 404);
  // An answer staff gave at the counter always stands.
  if (item.outcome && item.source === 'staff') return { key: item.key, saved: false, reason: 'answered_by_staff' };
  const remote = s.mode === 'remote';
  C.setResult(c.id, item.key, { outcome, note }, remote ? 'Customer phone, before drop-off' : 'Customer phone', 'device', detail, remote);
  return { key: item.key, saved: true, outcome };
}

// Phone: the photo a camera test took, sent only when the customer chose to send it with
// the result. One photo per camera test; a new one replaces the old one. Nothing else the
// phone sends is kept as a photo.
const CAMERA_TESTS = Object.freeze(['front_camera', 'rear_camera']);
async function photo(token, key, bytes) {
  const s = find(token);
  const c = C.get(s.checkup_id);
  const item = c.items.find((i) => i.key === String(key));
  if (!item || item.kind !== 'web' || !CAMERA_TESTS.includes(item.web_test)) throw new AppError('Only a camera test can send a photo', 404);
  const p = await require('./photos').add(c.id, `test:${item.key}`, bytes, 'Customer phone', 'device');
  return { key: item.key, saved: true, bytes: p.bytes };
}

// Phone: the customer is done. The link stops working.
function finish(token) {
  const s = find(token);
  end(s.id, 'finished');
  return { ok: true };
}

module.exports = { TTL_MINUTES, REMOTE_HOURS, DEVICE_OUTCOMES, CAMERA_TESTS, start, status, stop, view, record, photo, finish, deviceSummary, cleanDetail, _sha: sha };
