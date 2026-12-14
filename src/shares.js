// Private share links: the customer's copy of a report, opened by a link instead of on paper.
//
// Staff makes a link from a completed checkup. For an intake checkup the link shows the
// intake report; for a pickup checkup it shows the before and after report. The app makes a
// random code, keeps only its SHA-256 hash and shows the link once. Anyone with the link can
// read that one report, so it is read only, can end on a date the shop picks, and can be
// revoked at any time. A revoked or ended link answers exactly like a code that never
// existed: 404, with no hint of which it was.
//
// What the link shows is the customer's copy: the same report staff prints, without the
// parts needed panel and without any supplier link (src/parts.js is never used here). The
// customer's phone number is left out and the IMEI or serial shows only its last four
// characters, because a link can be forwarded. Photos are shown only when staff ticked the
// box when making the link; that choice is fixed for the life of the link.
const crypto = require('node:crypto');
const db = require('./db');
const C = require('./checkups');
const R = require('./reports');
const F = require('./photos');
const { AppError, getSettings } = require('./services');

const CODE_RE = /^[A-Za-z0-9_-]{32}$/; // 24 random bytes, base64url
const DAY_CHOICES = Object.freeze([1, 7, 30, 90, 365, 0]); // 0: no end date
const DEFAULT_DAYS = 30;
const MAX_LIVE = 20; // live links per checkup
const FIELDS = Object.freeze(['days', 'photos']);

const sha = (s) => crypto.createHash('sha256').update(s).digest('hex');
const now = () => new Date();
const gone = () => new AppError('This report link does not work. It may have ended or been revoked. Ask the shop for a new link.', 404);

const stateOf = (l, at = now()) => (l.revoked_at ? 'revoked' : l.expires_at && Date.parse(l.expires_at) <= at.getTime() ? 'expired' : 'live');

// A link as staff sees it in the list. Never the code: it is shown once, when made.
const meta = (l) => ({
  id: l.id, checkup_id: l.checkup_id, photos: !!l.with_photos, expires_at: l.expires_at, created_by: l.created_by, created_at: l.created_at,
  revoked_at: l.revoked_at, revoked_by: l.revoked_by, opened_count: l.opened_count, last_opened_at: l.last_opened_at, state: stateOf(l),
});

function baseUrl(origin) {
  const set = getSettings().public_url;
  return (set || origin || '').replace(/\/+$/, '');
}

// Staff: makes a link for a completed checkup. body: { days, photos }.
function create(checkupId, body, by = '', origin = '') {
  const b = body && typeof body === 'object' && !Array.isArray(body) ? body : {};
  for (const f of Object.keys(b)) if (!FIELDS.includes(f)) throw new AppError(`Unknown field: ${String(f).slice(0, 40)}`);
  const days = b.days === undefined || b.days === null ? DEFAULT_DAYS : b.days;
  if (!DAY_CHOICES.includes(days)) throw new AppError('days must be one of 1, 7, 30, 90, 365, or 0 for no end date');
  if (b.photos !== undefined && typeof b.photos !== 'boolean') throw new AppError('photos must be true or false');
  R.report(checkupId); // 404 when missing, 409 until the checkup is completed
  const live = db.all('SELECT * FROM share_links WHERE checkup_id = ?', checkupId).filter((l) => stateOf(l) === 'live').length;
  if (live >= MAX_LIVE) throw new AppError(`This checkup already has ${MAX_LIVE} live links. Revoke one first.`, 409);
  const code = crypto.randomBytes(24).toString('base64url');
  const t = now();
  const expires = days ? new Date(t.getTime() + days * 86400000).toISOString() : null;
  const r = db.run('INSERT INTO share_links (checkup_id, code_hash, with_photos, expires_at, created_by, created_at) VALUES (?, ?, ?, ?, ?, ?)',
    checkupId, sha(code), b.photos ? 1 : 0, expires, String(by).slice(0, 100), t.toISOString());
  return { ...meta(db.get('SELECT * FROM share_links WHERE id = ?', r.lastInsertRowid)), url: `${baseUrl(origin)}/r/${code}` };
}

function list(checkupId) {
  C.get(checkupId); // 404 when the checkup does not exist
  return db.all('SELECT * FROM share_links WHERE checkup_id = ? ORDER BY id DESC', checkupId).map(meta);
}

// Staff: revokes a link. A revoked link never works again; revoking twice changes nothing.
function revoke(checkupId, linkId, by = '') {
  const l = db.get('SELECT * FROM share_links WHERE id = ? AND checkup_id = ?', linkId, checkupId);
  if (!l) throw new AppError('Share link not found', 404);
  if (!l.revoked_at) db.run('UPDATE share_links SET revoked_at = ?, revoked_by = ? WHERE id = ? AND revoked_at IS NULL', now().toISOString(), String(by).slice(0, 100), l.id);
  return meta(db.get('SELECT * FROM share_links WHERE id = ?', l.id));
}

// The live link for a code, or the same 404 for every kind of failure.
function find(code) {
  if (!CODE_RE.test(String(code || ''))) throw gone();
  const l = db.get('SELECT * FROM share_links WHERE code_hash = ?', sha(String(code)));
  if (!l || stateOf(l) !== 'live') throw gone();
  return l;
}

const lastFour = (v) => {
  const s = String(v || '');
  return s.length > 4 ? `${'*'.repeat(Math.min(s.length - 4, 11))}${s.slice(-4)}` : s;
};

// One checkup as the customer's copy shows it.
function customerCheckup(c, withPhotos) {
  const out = { ...c, imei_serial: lastFour(c.imei_serial), photos: withPhotos ? c.photos : [] };
  delete out.customer_phone;
  return out;
}

// The customer's copy of the report behind a link.
function reportFor(l) {
  let r;
  try { r = R.report(l.checkup_id); } catch { throw gone(); } // for example reopened since the link was made
  const photos = !!l.with_photos;
  const base = { kind: r.kind, generated_at: r.generated_at, shop: r.shop, share: { photos, expires_at: l.expires_at } };
  if (r.kind === 'pickup') {
    return {
      ...base,
      intake: { ...r.intake, checkup: customerCheckup(r.intake.checkup, photos) },
      pickup: { ...r.pickup, checkup: customerCheckup(r.pickup.checkup, photos) },
      comparison: r.comparison,
      cannot_check: r.cannot_check,
    };
  }
  // The intake report without the parts needed panel.
  return { ...base, checkup: customerCheckup(r.checkup, photos), signature: r.signature, history: r.history, cannot_check: r.cannot_check };
}

// Public: the report behind a code. Counts the opening for staff.
function view(code) {
  const l = find(code);
  const out = reportFor(l);
  db.run('UPDATE share_links SET opened_count = opened_count + 1, last_opened_at = ? WHERE id = ?', now().toISOString(), l.id);
  return out;
}

// Public: one photo of the report, only when the link was made with photos.
async function photo(code, photoId) {
  const l = find(code);
  if (!l.with_photos || !/^[1-9]\d{0,15}$/.test(String(photoId))) throw gone();
  const c = db.get('SELECT id, stage, pair_id FROM checkups WHERE id = ?', l.checkup_id);
  const ids = c.stage === 'pickup' ? [c.id, c.pair_id] : [c.id];
  const p = db.get('SELECT checkup_id, purged_at FROM photos WHERE id = ?', Number(photoId));
  if (!p || p.purged_at || !ids.includes(p.checkup_id)) throw gone(); // a removed photo gets the same 404
  reportFor(l); // the report itself must still be available
  return F.image(p.checkup_id, Number(photoId));
}

module.exports = { CODE_RE, DAY_CHOICES, DEFAULT_DAYS, MAX_LIVE, create, list, revoke, view, photo, lastFour, _sha: sha };
