// Device history: every checkup this shop has run on one IMEI or serial number, newest
// first, and each checklist item across those checkups.
//
// Why: in a dispute the shop needs to show what the device was like each time it came in,
// not only on this visit. The history reads only this shop's own records; nothing is looked
// up anywhere else.
//
// What it leaves out: the customer's phone number, the signature drawing and parts links.
// A device can change hands, so each checkup keeps its own customer name, and staff see
// the name that was given on that visit.
const db = require('./db');
const C = require('./checkups');
const { AppError } = require('./services');

const MAX = 100; // checkups shown for one device

// The same cleaning as when a checkup is started, so "4901 5420 3237 518" finds
// 490154203237518 and a lower case serial finds its upper case form.
function cleanKey(v) {
  const s = String(v ?? '').replace(/\s+/g, '').toUpperCase().slice(0, C.LIMITS.imei_serial);
  if (!s) throw new AppError('Enter an IMEI or serial number');
  if (!/^[A-Z0-9-]+$/.test(s)) throw new AppError('IMEI or serial number may use only letters, digits and -');
  return s;
}

// One checkup as the history shows it.
function visit(id) {
  const c = C.get(id);
  const notes = db.get("SELECT COUNT(*) AS n FROM audit_log WHERE checkup_id = ? AND action = 'note'", id).n;
  return {
    id: c.id, stage: c.stage, status: c.status, intake_id: c.intake_id, pickup_id: c.pickup_id,
    signed_at: c.signed_at, locked: c.locked,
    brand: c.brand, model: c.model, ticket_ref: c.ticket_ref, customer_name: c.customer_name,
    template: c.template, created_by: c.created_by, created_at: c.created_at, completed_at: c.completed_at,
    summary: { items: c.summary.items, pass: c.summary.pass, fail: c.summary.fail, not_tested: c.summary.not_tested, not_supported: c.summary.not_supported, no_answer: c.summary.no_answer },
    failed: c.items.filter((i) => i.outcome === 'fail').map((i) => ({ key: i.key, label: i.label, note: i.note })),
    correction_notes: Number(notes),
    photos: c.photos.length,
    items: c.items.map((i) => ({ key: i.key, label: i.label, outcome: i.outcome })),
  };
}

function device(imeiSerial) {
  const key = cleanKey(imeiSerial);
  const ids = db.all('SELECT id FROM checkups WHERE imei_serial = ? ORDER BY id DESC LIMIT ?', key, MAX + 1).map((r) => Number(r.id));
  const more = ids.length > MAX;
  const visits = ids.slice(0, MAX).map(visit);

  // Each item across the checkups, newest first. Items keep the order of the newest
  // checkup's list; items only older lists had come after it.
  const byKey = new Map();
  for (const v of visits) {
    for (const it of v.items) {
      if (!byKey.has(it.key)) byKey.set(it.key, { key: it.key, label: it.label, results: [] });
      byKey.get(it.key).results.push({ checkup_id: v.id, stage: v.stage, outcome: it.outcome });
    }
  }
  const items = [...byKey.values()].map((it) => {
    const done = it.results.filter((r) => r.outcome);
    return {
      ...it,
      times_failed: done.filter((r) => r.outcome === 'fail').length,
      // Passed on an earlier checkup and failed on a later one: worth a look in a dispute.
      failed_after_pass: done.some((r, i) => r.outcome === 'fail' && done.slice(i + 1).some((o) => o.outcome === 'pass')),
    };
  });
  for (const v of visits) delete v.items;

  const models = [...new Set(visits.map((v) => [v.brand, v.model].filter(Boolean).join(' ')).filter(Boolean))];
  return {
    imei_serial: key,
    checkups: visits,
    count: visits.length,
    more,
    repairs: visits.filter((v) => v.stage === 'intake').length,
    models,
    first_seen: visits.length ? visits[visits.length - 1].created_at : null,
    last_seen: visits.length ? visits[0].created_at : null,
    items,
  };
}

module.exports = { device, cleanKey, MAX };
