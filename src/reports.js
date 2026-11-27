// The intake report: everything about one completed checkup on one page, for staff to
// read, print or save as PDF and hand to the customer.
//
// The report is for signed in staff. It carries the parts needed panel (placement
// parts-needed from src/parts.js) for the technician on screen. The printed copy that goes
// to the customer must carry no supplier links, so public/report.css hides the panel with
// @media print and public/report.js never draws a parts link anywhere else on the page.
//
// Nothing here changes the checkup: reading a report is allowed before and after signing.
const C = require('./checkups');
const G = require('./signatures');
const { AppError, getSettings } = require('./services');

// The shop details printed at the top. Only these settings are read.
const SHOP_FIELDS = Object.freeze(['shop_name', 'shop_phone', 'shop_email', 'shop_address', 'timezone']);

function intake(id) {
  const c = C.get(id); // 404 when the checkup does not exist
  if (c.stage !== 'intake') throw new AppError('This is not an intake checkup', 409);
  if (c.status !== 'completed') throw new AppError('Complete the checkup before you open its report', 409);
  const settings = getSettings();
  const shop = {};
  for (const k of SHOP_FIELDS) shop[k.replace(/^shop_/, '')] = settings[k];

  let signature = null;
  if (c.signed_at) signature = G.get(id); // includes intact: the record hash checked again now

  // The report lists the results without links. The only supplier links on the report
  // are in the parts needed panel, which is hidden when printed.
  const items = c.items.map((i) => ({ key: i.key, label: i.label, kind: i.kind, required: i.required, unit: i.unit, outcome: i.outcome, value: i.value, note: i.note, source: i.source, updated_by: i.updated_by, detail: i.detail }));

  return {
    kind: 'intake',
    generated_at: new Date().toISOString(),
    shop,
    checkup: {
      id: c.id, stage: c.stage, status: c.status, locked: c.locked, signed_at: c.signed_at,
      brand: c.brand, model: c.model, imei_serial: c.imei_serial, ticket_ref: c.ticket_ref,
      customer_name: c.customer_name, customer_phone: c.customer_phone,
      template: c.template, created_by: c.created_by, created_at: c.created_at, completed_at: c.completed_at,
      summary: c.summary, damage_marks: c.damage_marks,
      photos: c.photos.map((p) => ({ id: p.id, slot: p.slot, source: p.source, width: p.width, height: p.height, created_by: p.created_by, created_at: p.created_at })),
      items,
    },
    signature,
    history: C.auditLog(id),
    parts_needed: C.partsNeeded(id),
  };
}

module.exports = { SHOP_FIELDS, intake };
