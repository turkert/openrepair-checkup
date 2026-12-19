// Pickup checkups and the before and after comparison.
//
// When the customer comes back, staff start the pickup checkup from the signed intake
// checkup. It runs the same template version, so every item lines up, and it copies the
// device and customer details, which then stay fixed: it is the same device. The phone
// tests, photos and damage marks work as at intake.
//
// The comparison puts the two answers for each item side by side. An item that passed at
// drop-off and does not pass at pickup (it failed, was not tested, was not possible on the
// phone or has no answer) is flagged. Before the customer signs for the pickup, staff write
// a short explanation for every flagged item, so the signed record says what changed and
// why. Staff can always write one, so a shop is never stuck.
const db = require('./db');
const C = require('./checkups');
const T = require('./templates');
const W = require('./webhooks');
const { AppError } = require('./services');

const EXPLANATION_MAX = 1000;
const CHANGES = Object.freeze(['same', 'better', 'flagged', 'changed']);

const tidyText = (v) => String(v ?? '').replace(/[\u0000-\u0009\u000b-\u001f\u007f]/g, ' ').trim().slice(0, EXPLANATION_MAX);

function intakeOf(pickup) {
  if (pickup.stage !== 'pickup') throw new AppError('This is not a pickup checkup', 409);
  return C.get(pickup.pair_id);
}

// Staff: start the pickup checkup for a signed intake checkup. Only one per intake checkup.
function start(intakeId, by = '') {
  const intake = C.get(intakeId); // 404 when it does not exist
  if (intake.stage !== 'intake') throw new AppError('Start a pickup checkup from an intake checkup', 409);
  if (!intake.signed_at) throw new AppError('The customer has to sign the intake checkup before the pickup checkup can start', 409);
  if (intake.pickup_id) throw new AppError(`This intake checkup already has pickup checkup ${intake.pickup_id}`, 409);
  const r = db.run(`INSERT INTO checkups (stage, pair_id, status, template_id, template_version, brand, model, imei_serial, ticket_ref, customer_name, customer_phone, created_by)
    VALUES ('pickup', ?, 'open', ?, ?, ?, ?, ?, ?, ?, ?, ?)`, intake.id, intake.template.id, intake.template.version,
  intake.brand, intake.model, intake.imei_serial, intake.ticket_ref, intake.customer_name, intake.customer_phone, String(by).slice(0, 100));
  W.emit('checkup.started', r.lastInsertRowid);
  return C.get(r.lastInsertRowid);
}

// How one item moved from drop-off to pickup.
function changeOf(a, b) {
  if (a.outcome === 'pass' && b.outcome !== 'pass') return 'flagged';
  if (a.outcome === 'fail' && b.outcome === 'pass') return 'better';
  if (a.outcome !== b.outcome || (a.value ?? null) !== (b.value ?? null)) return 'changed';
  return 'same';
}

// An answer carries its item's own words for pass and fail, when it has them.
const answer = (i) => ({ outcome: i.outcome, value: i.value, note: i.note, source: i.source, updated_by: i.updated_by, remote: !!i.remote, ...T.answerWordsOf(i) });

function explanations(pickupId) {
  return db.all('SELECT item_key, text, written_by, written_at FROM pickup_explanations WHERE checkup_id = ? ORDER BY item_key', pickupId);
}

// Staff: the side by side comparison of a pickup checkup with its intake checkup.
// No parts links: the comparison goes on the customer's copy of the report.
function compare(pickupId) {
  const pickup = C.get(pickupId);
  const intake = intakeOf(pickup);
  const before = new Map(intake.items.map((i) => [i.key, i]));
  const notes = new Map(explanations(pickup.id).map((e) => [e.item_key, e]));
  const items = pickup.items.map((p) => {
    const a = before.get(p.key) || { outcome: null, value: null, note: '', source: null, updated_by: null, remote: false };
    const change = changeOf(a, p);
    const e = notes.get(p.key);
    return {
      key: p.key, label: p.label, kind: p.kind, unit: p.unit, required: p.required,
      intake: answer(a), pickup: answer(p), change,
      explanation: change === 'flagged' && e ? { text: e.text, written_by: e.written_by, written_at: e.written_at } : null,
    };
  });
  const flagged = items.filter((i) => i.change === 'flagged');
  return {
    intake_id: intake.id, pickup_id: pickup.id,
    counts: Object.fromEntries(CHANGES.map((k) => [k, items.filter((i) => i.change === k).length])),
    flagged: flagged.map((i) => i.key),
    unexplained: flagged.filter((i) => !i.explanation).map((i) => i.key),
    items,
  };
}

// Staff: write, change or clear (empty text) the explanation for one flagged item. Allowed
// until the customer signs for the pickup. key comes from the route.
function explain(pickupId, key, input, by = '') {
  if (!input || typeof input !== 'object' || Array.isArray(input)) throw new AppError('Send the explanation as a JSON object');
  for (const f of Object.keys(input)) if (f !== 'text') throw new AppError(`Unknown explanation field: ${String(f).slice(0, 40)}`);
  if (input.text !== undefined && input.text !== null && typeof input.text !== 'string') throw new AppError('The explanation must be text');
  const pickup = C.get(pickupId);
  intakeOf(pickup);
  if (pickup.signed_at) throw C.notOpen(pickup);
  const item = compare(pickupId).items.find((i) => i.key === String(key));
  if (!item) throw new AppError('That item is not in this checkup', 404);
  if (item.change !== 'flagged') throw new AppError('Only items that passed at drop-off and do not pass now need an explanation');
  const text = tidyText(input.text);
  if (!text) db.run('DELETE FROM pickup_explanations WHERE checkup_id = ? AND item_key = ?', pickupId, item.key);
  else {
    db.run(`INSERT INTO pickup_explanations (checkup_id, item_key, text, written_by, written_at) VALUES (?, ?, ?, ?, ?)
      ON CONFLICT(checkup_id, item_key) DO UPDATE SET text = excluded.text, written_by = excluded.written_by, written_at = excluded.written_at`,
    pickupId, item.key, text, String(by).slice(0, 100), new Date().toISOString());
  }
  return compare(pickupId);
}

// For src/signatures.js: the plain reason a pickup checkup cannot be signed yet, or null.
function signBlocker(pickupId) {
  const cmp = compare(pickupId);
  if (!cmp.unexplained.length) return null;
  const labels = cmp.items.filter((i) => cmp.unexplained.includes(i.key)).map((i) => i.label);
  return new AppError(`Explain every item that passed at drop-off and does not pass now before the customer signs: ${labels.slice(0, 5).join(', ')}${labels.length > 5 ? ` and ${labels.length - 5} more` : ''}`, 409);
}

// For src/signatures.js: what the pickup signature covers besides the checkup itself. The
// intake record hash ties the two signed records together.
function signedExtra(pickupId) {
  const pickup = C.get(pickupId);
  const s = db.get('SELECT content_hash FROM signatures WHERE checkup_id = ?', pickup.pair_id);
  // Only the explanations of items flagged now: one left over from an item that passes again is not shown, so it is not signed.
  const shown = compare(pickupId).items.filter((i) => i.explanation).map((i) => ({ item_key: i.key, text: i.explanation.text, written_by: i.explanation.written_by }));
  return { intake_id: pickup.pair_id, intake_hash: s ? s.content_hash : '', explanations: shown };
}

module.exports = { EXPLANATION_MAX, CHANGES, changeOf, start, compare, explain, signBlocker, signedExtra };
