// Customer signature and locking.
//
// After the technician completes a checkup (intake or pickup), the customer reads the shop's terms text and
// signs with a finger or a mouse on the staff device at the counter. The signature is kept
// as the stroke points (a few KB of JSON in the main database), together with the signer's
// name, an exact copy of the terms text shown, who handed the device over and when.
//
// Signing locks the checkup for good: results, device details, photos and damage marks
// can no longer change, and it cannot be reopened. Database triggers enforce the same
// thing (src/db.js migration 7). A mistake found later is recorded as a correction note in
// the audit log, next to the original record, never written over it.
//
// content_hash is the SHA-256 of everything the customer signed for: device details, every
// item and its answer, the damage marks, each photo's SHA-256, the signer's name, the terms
// text and the time. The staff screen recomputes it to show the record is unchanged.
const crypto = require('node:crypto');
const db = require('./db');
const C = require('./checkups');
const T = require('./templates');
const W = require('./webhooks');
const K = require('./pickup');
const { AppError, getSettings } = require('./services');

const PAD_ASPECT = 3; // the signature pad is three times as wide as it is tall
const MAX_STROKES = 60;
const MAX_POINTS = 4000;
const MIN_POINTS = 8;
const NOTE_MAX = 1000;
const SIGN_FIELDS = Object.freeze(['signer_name', 'strokes', 'agree']);

const tidy = (v, max) => String(v ?? '').replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max);
const sha256 = (text) => crypto.createHash('sha256').update(text).digest('hex');

// JSON with object keys in a fixed order, so the same content always gives the same hash.
function canonical(v) {
  if (Array.isArray(v)) return `[${v.map(canonical).join(',')}]`;
  if (v && typeof v === 'object') return `{${Object.keys(v).sort().map((k) => `${JSON.stringify(k)}:${canonical(v[k])}`).join(',')}}`;
  return JSON.stringify(v === undefined ? null : v);
}

// What the signature covers. Times the app changes on its own (updated_at) and the parts
// links (built from the model, which is covered) are left out.
function content(id) {
  const c = C.get(id);
  return {
    id: c.id, stage: c.stage, completed_at: c.completed_at,
    brand: c.brand, model: c.model, imei_serial: c.imei_serial, ticket_ref: c.ticket_ref,
    customer_name: c.customer_name, customer_phone: c.customer_phone,
    template: c.template,
    // remote and the answer words are added only when set, so records signed before they
    // existed keep their hash.
    items: c.items.map((i) => ({ key: i.key, label: i.label, kind: i.kind, required: i.required, unit: i.unit, outcome: i.outcome, value: i.value, note: i.note, source: i.source, detail: i.detail, ...(i.remote ? { remote: true } : {}), ...T.answerWordsOf(i) })),
    damage_marks: c.damage_marks,
    photos: db.all('SELECT id, slot, source, bytes, width, height, sha256 FROM photos WHERE checkup_id = ? ORDER BY id', id),
    // A pickup signature also covers the staff explanations and the intake record hash.
    ...(c.stage === 'pickup' ? { pickup: K.signedExtra(id) } : {}),
  };
}
const hashOf = (id, s) => sha256(canonical({ checkup: content(id), signer_name: s.signer_name, terms_text: s.terms_text, signed_at: s.signed_at, signed_by: s.signed_by }));

// Stroke points arrive as fractions of the pad's width and height (0 to 1).
function cleanStrokes(input) {
  if (!Array.isArray(input) || !input.length) throw new AppError('The customer has not signed yet');
  if (input.length > MAX_STROKES) throw new AppError('The signature has too many strokes. Clear it and sign again.');
  let total = 0;
  let minX = 1; let maxX = 0; let minY = 1; let maxY = 0;
  const out = input.map((stroke) => {
    if (!Array.isArray(stroke) || !stroke.length) throw new AppError('Each signature stroke must be a list of points');
    return stroke.map((p) => {
      if (!Array.isArray(p) || p.length !== 2 || !p.every((n) => typeof n === 'number' && n >= 0 && n <= 1)) throw new AppError('Signature points must be pairs of numbers from 0 to 1');
      if (++total > MAX_POINTS) throw new AppError('The signature is too long. Clear it and sign again.');
      const [x, y] = p.map((n) => Math.round(n * 1000) / 1000);
      minX = Math.min(minX, x); maxX = Math.max(maxX, x); minY = Math.min(minY, y); maxY = Math.max(maxY, y);
      return [x, y];
    });
  });
  if (total < MIN_POINTS || (maxX - minX < 0.05 && maxY - minY < 0.05)) throw new AppError('The signature is too small. Ask the customer to sign again.');
  return out;
}

const publicView = (s) => ({ signer_name: s.signer_name, strokes: JSON.parse(s.strokes), aspect: PAD_ASPECT, terms_text: s.terms_text, signed_by: s.signed_by, signed_at: s.signed_at, content_hash: s.content_hash });

// Staff: the customer signs a completed checkup. by is the signed in staff member. Returns
// the checkup, now locked.
function sign(id, input, by = '') {
  if (!input || typeof input !== 'object' || Array.isArray(input)) throw new AppError('Send the signature as a JSON object');
  for (const f of Object.keys(input)) if (!SIGN_FIELDS.includes(f)) throw new AppError(`Unknown signature field: ${String(f).slice(0, 40)}`);
  const c = C.get(id);
  if (c.signed_at) throw new AppError('This checkup is already signed', 409);
  if (c.status !== 'completed') throw new AppError('Complete the checkup before the customer signs', 409);
  if (c.stage === 'pickup') { const why = K.signBlocker(id); if (why) throw why; }
  if (typeof input.signer_name !== 'string' || !tidy(input.signer_name, 100)) throw new AppError('Enter the name of the person signing');
  if (input.agree !== true) throw new AppError('Tick the box to confirm the customer read and accepts the text above the signature');
  const strokes = cleanStrokes(input.strokes);
  const s = { signer_name: tidy(input.signer_name, 100), terms_text: String(getSettings().terms_text || ''), signed_by: tidy(by, 100), signed_at: new Date().toISOString() };
  db.tx(() => {
    const now = db.get('SELECT status, signed_at FROM checkups WHERE id = ?', id); // may have changed since the read above
    if (now.signed_at) throw new AppError('This checkup is already signed', 409);
    if (now.status !== 'completed') throw new AppError('Complete the checkup before the customer signs', 409);
    if (c.stage === 'pickup') { const why = K.signBlocker(id); if (why) throw why; }
    s.content_hash = hashOf(id, s);
    db.run('INSERT INTO signatures (checkup_id, signer_name, strokes, terms_text, content_hash, signed_by, signed_at) VALUES (?, ?, ?, ?, ?, ?, ?)',
      id, s.signer_name, JSON.stringify(strokes), s.terms_text, s.content_hash, s.signed_by, s.signed_at);
    db.run('UPDATE checkups SET signed_at = ? WHERE id = ?', s.signed_at, id);
    C.audit(id, 'signed', `Signed by ${s.signer_name}. Record SHA-256 ${s.content_hash}`, by);
  });
  W.emit('checkup.signed', id);
  require('./openrepairpos').onSigned(id); // loaded here: openrepairpos.js loads checkups.js
  return C.get(id);
}

// Staff: the signature, and whether the checkup still matches what was signed.
function get(id) {
  C.get(id); // 404 when the checkup does not exist
  const s = db.get('SELECT * FROM signatures WHERE checkup_id = ?', id);
  if (!s) throw new AppError('This checkup is not signed yet', 404);
  return { ...publicView(s), intact: hashOf(id, s) === s.content_hash };
}

// Staff: a correction note in the audit log. It never changes the checkup itself.
function addNote(id, input, by = '') {
  if (!input || typeof input !== 'object' || Array.isArray(input)) throw new AppError('Send the note as a JSON object');
  for (const f of Object.keys(input)) if (f !== 'text') throw new AppError(`Unknown note field: ${String(f).slice(0, 40)}`);
  if (input.text !== undefined && typeof input.text !== 'string') throw new AppError('The note must be text');
  const text = String(input.text ?? '').replace(/[\u0000-\u0009\u000b-\u001f\u007f]/g, ' ').trim().slice(0, NOTE_MAX);
  if (!text) throw new AppError('Write the note first');
  C.get(id);
  C.audit(id, 'note', text, by);
  return C.auditLog(id);
}

module.exports = { PAD_ASPECT, MAX_STROKES, MAX_POINTS, NOTE_MAX, canonical, cleanStrokes, sign, get, addNote, _content: content };
