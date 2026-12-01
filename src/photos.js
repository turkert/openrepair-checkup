// Condition photos and damage marks for a checkup.
//
// Staff takes photos at the counter (front, back, the sides and close-ups of damage). The
// staff screen shrinks each photo on the device before it is sent, so a photo is usually
// about 150 KB. The server checks that it really is a JPEG, removes its metadata (EXIF can
// hold where it was taken) and stores the bytes in the photo store (src/media.js).
//
// The customer's phone may send one photo per camera test, and only when the customer
// chose to send it (src/sessions.js).
//
// Damage marks are points on a plain outline of the front and back of the device, each with
// a kind (crack, scratch, dent, chip, missing part, other) and a short note.
//
// Photos and marks can change while the checkup is open. Once the customer signs they are
// locked with the rest of the checkup, and the signature covers each photo's SHA-256.
const crypto = require('node:crypto');
const db = require('./db');
const media = require('./media');
const C = require('./checkups');
const { AppError } = require('./services');

const STAFF_SLOTS = Object.freeze(['front', 'back', 'left', 'right', 'top', 'bottom', 'damage', 'other']);
const SLOT_LABEL = Object.freeze({ front: 'Front', back: 'Back', left: 'Left side', right: 'Right side', top: 'Top edge', bottom: 'Bottom edge', damage: 'Damage close-up', other: 'Other' });
const DEVICE_SLOT_RE = /^test:[a-z0-9_]{1,40}$/; // a photo from a camera test on the customer's phone
const MAX_PHOTOS = 24; // per checkup
const MARK_KINDS = Object.freeze(['crack', 'scratch', 'dent', 'chip', 'missing', 'other']);
const MARK_SIDES = Object.freeze(['front', 'back']);
const MARK_FIELDS = Object.freeze(['side', 'x', 'y', 'kind', 'note']);
const MAX_MARKS = 40;

const meta = (p) => ({ id: p.id, slot: p.slot, source: p.source, width: p.width, height: p.height, bytes: p.bytes, created_by: p.created_by, created_at: p.created_at, purged: !!p.purged_at, purged_at: p.purged_at || null });
const month = () => new Date().toISOString().slice(0, 7);

function needOpen(checkupId) {
  const c = db.get('SELECT id, status, signed_at FROM checkups WHERE id = ?', checkupId);
  if (!c) throw new AppError('Checkup not found', 404);
  if (c.status !== 'open') throw C.notOpen(c, 'change its photos');
  return c;
}

function list(checkupId) {
  C.get(checkupId); // 404 when the checkup does not exist
  return db.all('SELECT * FROM photos WHERE checkup_id = ? ORDER BY id', checkupId).map(meta);
}

// Stores one photo. slot comes from the route. bytes is the raw request body.
async function add(checkupId, slot, bytes, by = '', source = 'staff') {
  const s = String(slot || '');
  if (source === 'staff' ? !STAFF_SLOTS.includes(s) : !DEVICE_SLOT_RE.test(s)) throw new AppError(`Pick a photo slot: ${STAFF_SLOTS.join(', ')}`);
  needOpen(checkupId);
  if (!bytes || !bytes.length) throw new AppError('Send the photo as the request body');
  if (bytes.length > media.MAX_BYTES) throw new AppError('That photo is too large. The limit is 1 MB.', 413);
  const img = media.cleanJpeg(bytes);
  if (!img) throw new AppError('Send the photo as a JPEG image');
  const earlier = source === 'device' ? db.all('SELECT * FROM photos WHERE checkup_id = ? AND slot = ?', checkupId, s) : [];
  const count = Number(db.get('SELECT COUNT(*) AS n FROM photos WHERE checkup_id = ?', checkupId).n) - earlier.length;
  if (count >= MAX_PHOTOS) throw new AppError(`A checkup can hold up to ${MAX_PHOTOS} photos. Delete one first.`, 409);

  const bucket = month();
  const key = crypto.randomBytes(16).toString('hex');
  await media.put(bucket, key, img.bytes);
  let id;
  try {
    id = db.tx(() => {
      needOpen(checkupId); // the checkup may have been completed while the photo was stored
      const r = db.run('INSERT INTO photos (checkup_id, slot, source, bucket, blob_key, bytes, width, height, sha256, created_by) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
        checkupId, s, source, bucket, key, img.bytes.length, img.width, img.height, crypto.createHash('sha256').update(img.bytes).digest('hex'), String(by).slice(0, 100));
      for (const e of earlier) db.run('DELETE FROM photos WHERE id = ?', e.id); // a phone's new photo replaces its old one
      db.run('UPDATE checkups SET updated_at = CURRENT_TIMESTAMP WHERE id = ?', checkupId);
      return r.lastInsertRowid;
    });
  } catch (e) {
    await media.del(bucket, key).catch(() => {});
    throw e;
  }
  for (const e of earlier) await media.del(e.bucket, e.blob_key).catch(() => {});
  return meta(db.get('SELECT * FROM photos WHERE id = ?', id));
}

function find(checkupId, photoId) {
  const p = db.get('SELECT * FROM photos WHERE id = ? AND checkup_id = ?', photoId, checkupId);
  if (!p) throw new AppError('Photo not found', 404);
  return p;
}

// The photo itself, as a JPEG response that browsers and caches never keep.
async function image(checkupId, photoId) {
  const p = find(checkupId, photoId);
  // Removed under the shop's keep-photos rule (src/retention.js). The row stays for the record.
  if (p.purged_at) throw new AppError('This photo was removed under the shop\'s keep-photos rule', 410);
  const bytes = await media.get(p.bucket, p.blob_key);
  if (!bytes) throw new AppError('Photo not found', 404);
  return new Response(bytes, { headers: { 'Content-Type': 'image/jpeg', 'Content-Disposition': `inline; filename="checkup-${Number(checkupId)}-photo-${p.id}.jpg"` } });
}

async function remove(checkupId, photoId) {
  needOpen(checkupId);
  const p = find(checkupId, photoId);
  db.run('DELETE FROM photos WHERE id = ?', p.id);
  db.run('UPDATE checkups SET updated_at = CURRENT_TIMESTAMP WHERE id = ?', checkupId);
  await media.del(p.bucket, p.blob_key).catch(() => {}); // the row is gone, so the photo is gone for the app
  return { ok: true };
}

// Replaces the whole list of damage marks. x and y run from 0 to 1 across the outline.
function setMarks(checkupId, body) {
  if (!body || typeof body !== 'object' || Array.isArray(body)) throw new AppError('Send the marks as a JSON object');
  for (const f of Object.keys(body)) if (f !== 'marks') throw new AppError(`Unknown field: ${String(f).slice(0, 40)}`);
  const input = body.marks;
  if (!Array.isArray(input)) throw new AppError('marks must be a list');
  if (input.length > MAX_MARKS) throw new AppError(`Up to ${MAX_MARKS} damage marks`);
  const marks = input.map((m, i) => {
    if (!m || typeof m !== 'object' || Array.isArray(m)) throw new AppError(`Mark ${i + 1} must be an object`);
    for (const f of Object.keys(m)) if (!MARK_FIELDS.includes(f)) throw new AppError(`Unknown mark field: ${String(f).slice(0, 40)}`);
    if (!MARK_SIDES.includes(m.side)) throw new AppError(`Mark ${i + 1}: side must be front or back`);
    if (!MARK_KINDS.includes(m.kind)) throw new AppError(`Mark ${i + 1}: kind must be one of ${MARK_KINDS.join(', ')}`);
    const xy = [m.x, m.y].map((v) => (typeof v === 'number' && v >= 0 && v <= 1 ? Math.round(v * 1000) / 1000 : NaN));
    if (xy.some(Number.isNaN)) throw new AppError(`Mark ${i + 1}: x and y must be numbers from 0 to 1`);
    if (m.note !== undefined && m.note !== null && typeof m.note !== 'string') throw new AppError(`Mark ${i + 1}: note must be text`);
    const note = String(m.note ?? '').replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 80);
    return { side: m.side, x: xy[0], y: xy[1], kind: m.kind, note };
  });
  needOpen(checkupId);
  db.run('UPDATE checkups SET damage_marks = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?', JSON.stringify(marks), checkupId);
  return C.get(checkupId);
}

module.exports = { STAFF_SLOTS, SLOT_LABEL, MAX_PHOTOS, MARK_KINDS, MARK_SIDES, MAX_MARKS, list, add, image, remove, setMarks };
