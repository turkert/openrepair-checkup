// The reports: the intake report of one completed intake checkup, and the before and
// after report of a completed pickup checkup. For staff to read, print or save as PDF and
// hand to the customer.
//
// The report is for signed in staff. It carries the parts needed panel (placement
// parts-needed from src/parts.js) for the technician on screen. The printed copy that goes
// to the customer must carry no supplier links, so public/report.css hides the panel with
// @media print and public/report.js never draws a parts link anywhere else on the page.
//
// Nothing here changes the checkup: reading a report is allowed before and after signing.
const C = require('./checkups');
const T = require('./templates');
const G = require('./signatures');
const K = require('./pickup');
const B = require('./branding');
const { cannotCheck } = require('./cannot-check');
const { AppError, getSettings } = require('./services');

// The shop details printed at the top. Only these settings are read.
const SHOP_FIELDS = Object.freeze(['shop_name', 'shop_phone', 'shop_email', 'shop_address', 'timezone']);

// Also the shop's look: logo, accent colour, footer text and whether to draw the QR code.
function shopDetails() {
  const settings = getSettings();
  const shop = {};
  for (const k of SHOP_FIELDS) shop[k.replace(/^shop_/, '')] = settings[k];
  // language: the shop's Language for customers setting (en, tr or auto). The report page
  // shows its own words in it; the shop's own words (item names, notes, terms) stay as written.
  return { ...shop, ...B.look(settings), language: settings.customer_language };
}

// One checkup as the report shows it. The results carry no links.
function checkupPart(c) {
  return {
    id: c.id, stage: c.stage, status: c.status, locked: c.locked, signed_at: c.signed_at,
    intake_id: c.intake_id, pickup_id: c.pickup_id,
    brand: c.brand, model: c.model, imei_serial: c.imei_serial, ticket_ref: c.ticket_ref,
    customer_name: c.customer_name, customer_phone: c.customer_phone,
    template: c.template, created_by: c.created_by, created_at: c.created_at, completed_at: c.completed_at,
    summary: c.summary, damage_marks: c.damage_marks,
    photos: c.photos.map((p) => ({ id: p.id, slot: p.slot, source: p.source, width: p.width, height: p.height, created_by: p.created_by, created_at: p.created_at, purged: !!p.purged, purged_at: p.purged_at || null })),
    items: c.items.map((i) => ({ key: i.key, label: i.label, kind: i.kind, required: i.required, unit: i.unit, ...T.answerWordsOf(i), outcome: i.outcome, value: i.value, note: i.note, source: i.source, updated_by: i.updated_by, detail: i.detail, remote: i.remote })),
  };
}

// includes intact: the record hash checked again now
const signatureOf = (c) => (c.signed_at ? G.get(c.id) : null);

function intake(id, origin = '') {
  const c = C.get(id); // 404 when the checkup does not exist
  if (c.stage !== 'intake') throw new AppError('This is not an intake checkup', 409);
  if (c.status !== 'completed') throw new AppError('Complete the checkup before you open its report', 409);
  // The only supplier links on the report are in the parts needed panel, which is hidden
  // when printed.
  return {
    kind: 'intake',
    generated_at: new Date().toISOString(),
    shop: shopDetails(),
    checkup: checkupPart(c),
    signature: signatureOf(c),
    history: C.auditLog(id),
    parts_needed: C.partsNeeded(id),
    // What this checkup did not and cannot prove. Printed; no links.
    cannot_check: cannotCheck(c.items),
    // The QR code on the staff copy: this checkup on the staff screen (needs a sign in).
    record_url: B.recordUrl(id, origin),
  };
}

// The before and after report of a completed pickup checkup: both checkups, the side by
// side comparison with the staff explanations, and both signatures. It has no parts
// needed panel and no supplier links at all, so the whole page can go to the customer.
function pickup(id, origin = '') {
  const p = C.get(id);
  if (p.stage !== 'pickup') throw new AppError('This is not a pickup checkup', 409);
  if (p.status !== 'completed') throw new AppError('Complete the checkup before you open its report', 409);
  const i = C.get(p.intake_id);
  return {
    kind: 'pickup',
    generated_at: new Date().toISOString(),
    shop: shopDetails(),
    intake: { checkup: checkupPart(i), signature: signatureOf(i), history: C.auditLog(i.id) },
    pickup: { checkup: checkupPart(p), signature: signatureOf(p), history: C.auditLog(p.id) },
    comparison: K.compare(id),
    // Taken from the pickup checkup: what the report at handover did not and cannot prove.
    cannot_check: cannotCheck(p.items),
    record_url: B.recordUrl(id, origin),
  };
}

// The report of any completed checkup: the intake report or the before and after report.
function report(id, origin = '') {
  return C.get(id).stage === 'pickup' ? pickup(id, origin) : intake(id, origin);
}

module.exports = { SHOP_FIELDS, intake, pickup, report };
