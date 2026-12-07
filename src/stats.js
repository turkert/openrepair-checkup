// Reports and statistics for the shop owner: how many checkups were run, which tests fail
// most, which models come in with the most faults, and how each technician works.
//
// Why: paid diagnostic tools keep these dashboards in their higher plans. A shop wants to
// know which parts it should keep in stock (the tests that fail most on the models it
// sees) and whether staff skip tests ("not tested") or run checkups the same way.
//
// What it reads: only this shop's own checkups and results, counted by the day a checkup
// was started, in the shop's time zone. What it leaves out: customer names and phone
// numbers, IMEI and serial numbers, notes, photos and parts links. Nothing here is sent
// anywhere; the numbers are worked out when asked for.
//
// Honest numbers: a fail rate is failed / (passed + failed). "Not tested" and "not
// supported" are counted on their own and never as a pass or a fail. Rates from only a
// few tests carry few: true, so screens can say the number is not yet meaningful.
const db = require('./db');
const C = require('./checkups');
const T = require('./templates');
const { AppError } = require('./services');

const DEFAULT_DAYS = 30;
const MAX_DAYS = 366;
const FEW = 5; // fewer tests than this and a rate is marked few
const TOP = 50; // rows kept in the model list

const QUERY_FIELDS = Object.freeze(['from', 'to', 'stage']);

// "2026-12-08" for a stored UTC time ("2026-12-08 09:30:00") in the shop time zone.
const localDay = (utc, timeZone) => new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' })
  .format(new Date(String(utc).replace(' ', 'T') + 'Z'));
const today = (timeZone) => new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
const addDays = (day, n) => new Date(Date.parse(day + 'T00:00:00Z') + n * 86400000).toISOString().slice(0, 10);
const daysBetween = (a, b) => Math.round((Date.parse(b + 'T00:00:00Z') - Date.parse(a + 'T00:00:00Z')) / 86400000) + 1;

const rate = (part, whole) => (whole ? Math.round((part / whole) * 1000) / 10 : null); // percent, one decimal
const minutes = (a, b) => (Date.parse(String(b).replace(' ', 'T') + 'Z') - Date.parse(String(a).replace(' ', 'T') + 'Z')) / 60000;
function median(list) {
  if (!list.length) return null;
  const s = [...list].sort((x, y) => x - y);
  const m = s.length >> 1;
  return Math.round(s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2);
}

// The period asked for: both days inclusive, the last 30 days when left out.
function period(input, timeZone) {
  const t = input.to ? C.cleanDay(input.to, 'to') : today(timeZone);
  const f = input.from ? C.cleanDay(input.from, 'from') : addDays(t, -(DEFAULT_DAYS - 1));
  if (f > t) throw new AppError('The from day must come before the to day');
  const days = daysBetween(f, t);
  if (days > MAX_DAYS) throw new AppError(`Pick at most ${MAX_DAYS} days`);
  return { from: f, to: t, days, start: C.dayStartUtc(f, timeZone), end: C.dayStartUtc(C.nextDay(t), timeZone) };
}

// The label of each item key, from the newest template version used in the period. Keys
// are kept across template versions, so one key is one test even after an edit.
function labels(where, vals) {
  const versions = db.all(`SELECT c.template_id, c.template_version, MAX(c.id) AS last FROM checkups c WHERE ${where}
    GROUP BY c.template_id, c.template_version ORDER BY last DESC`, ...vals);
  const out = new Map();
  for (const v of versions) {
    let tpl;
    try { tpl = T.get(Number(v.template_id), Number(v.template_version)); } catch { continue; }
    for (const it of tpl.items) if (!out.has(it.key)) out.set(it.key, { label: it.label, kind: it.kind });
  }
  return out;
}

const blank = () => ({ checkups: 0, open: 0, completed: 0, signed: 0, intake: 0, pickup: 0, with_fail: 0, pass: 0, fail: 0, not_tested: 0, not_supported: 0, flagged: 0, times: [] });
function finish(g) {
  const answered = g.pass + g.fail + g.not_tested + g.not_supported;
  const out = {
    checkups: g.checkups, open: g.open, completed: g.completed, signed: g.signed, intake: g.intake, pickup: g.pickup,
    with_fail: g.with_fail, with_fail_rate: rate(g.with_fail, g.completed),
    items: { answered, pass: g.pass, fail: g.fail, not_tested: g.not_tested, not_supported: g.not_supported },
    fail_rate: rate(g.fail, g.pass + g.fail),
    not_tested_rate: rate(g.not_tested, answered),
    flagged_at_pickup: g.flagged,
    median_minutes: median(g.times),
  };
  return out;
}

function report(input = {}) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) throw new AppError('Send the report options as an object');
  for (const k of Object.keys(input)) if (!QUERY_FIELDS.includes(k)) throw new AppError(`Unknown report option: ${String(k).slice(0, 40)}`);
  const stage = input.stage ? String(input.stage) : '';
  if (stage && !C.STAGES.includes(stage)) throw new AppError('stage must be intake or pickup');
  const timeZone = require('./services').getSettings().timezone;
  const p = period(input, timeZone);

  const where = `c.created_at >= ? AND c.created_at < ?${stage ? ' AND c.stage = ?' : ''}`;
  const vals = stage ? [p.start, p.end, stage] : [p.start, p.end];

  // One row per checkup with its counts; a busy shop runs a few thousand a year.
  const rows = db.all(`SELECT c.id, c.stage, c.status, c.signed_at, c.brand, c.model, c.created_by, c.created_at, c.completed_at,
      SUM(CASE WHEN r.outcome = 'pass' THEN 1 ELSE 0 END) AS pass,
      SUM(CASE WHEN r.outcome = 'fail' THEN 1 ELSE 0 END) AS fail,
      SUM(CASE WHEN r.outcome = 'not_tested' THEN 1 ELSE 0 END) AS not_tested,
      SUM(CASE WHEN r.outcome = 'not_supported' THEN 1 ELSE 0 END) AS not_supported
    FROM checkups c LEFT JOIN results r ON r.checkup_id = c.id
    WHERE ${where} GROUP BY c.id ORDER BY c.id`, ...vals);

  // Pickup items that passed at drop-off and do not pass at pickup (the flag rule of
  // src/pickup.js), on completed pickups only, so an unfinished pickup is not counted.
  const flags = stage === 'intake' ? [] : db.all(`SELECT c.id, c.created_by, i.item_key FROM checkups c
      JOIN results i ON i.checkup_id = c.pair_id AND i.outcome = 'pass'
      LEFT JOIN results r ON r.checkup_id = c.id AND r.item_key = i.item_key
    WHERE c.created_at >= ? AND c.created_at < ? AND c.stage = 'pickup' AND c.status = 'completed'
      AND (r.outcome IS NULL OR r.outcome <> 'pass')`, p.start, p.end);
  const flagsByCheckup = new Map();
  for (const f of flags) flagsByCheckup.set(Number(f.id), (flagsByCheckup.get(Number(f.id)) || 0) + 1);

  const total = blank();
  const techs = new Map();
  const models = new Map();
  const days = new Map();
  for (let d = p.from; d <= p.to; d = addDays(d, 1)) days.set(d, { day: d, checkups: 0, with_fail: 0 });

  for (const r of rows) {
    const n = { pass: Number(r.pass) || 0, fail: Number(r.fail) || 0, not_tested: Number(r.not_tested) || 0, not_supported: Number(r.not_supported) || 0 };
    const done = r.status === 'completed';
    const tech = r.created_by || 'Unknown';
    if (!techs.has(tech)) techs.set(tech, blank());
    const modelName = [r.brand, r.model].filter(Boolean).join(' ').trim() || 'Unknown';
    const mk = modelName.toLowerCase();
    if (!models.has(mk)) models.set(mk, { name: modelName, g: blank(), fails: new Map() });
    const m = models.get(mk);
    for (const g of [total, techs.get(tech), m.g]) {
      g.checkups++;
      g[done ? 'completed' : 'open']++;
      if (r.signed_at) g.signed++;
      g[r.stage]++;
      if (done && n.fail) g.with_fail++;
      for (const k of Object.keys(n)) g[k] += n[k];
      g.flagged += flagsByCheckup.get(Number(r.id)) || 0;
      if (done && r.completed_at) { const t = minutes(r.created_at, r.completed_at); if (t >= 0) g.times.push(t); }
    }
    const day = days.get(localDay(r.created_at, timeZone));
    if (day) { day.checkups++; if (done && n.fail) day.with_fail++; }
  }

  // Each test across all checkups of the period.
  const names = labels(where, vals);
  const perItem = db.all(`SELECT r.item_key, r.outcome, r.source, COUNT(*) AS n FROM results r JOIN checkups c ON c.id = r.checkup_id
    WHERE ${where} AND r.outcome IS NOT NULL GROUP BY r.item_key, r.outcome, r.source`, ...vals);
  const items = new Map();
  for (const x of perItem) {
    if (!items.has(x.item_key)) items.set(x.item_key, { key: x.item_key, label: names.get(x.item_key)?.label || x.item_key, kind: names.get(x.item_key)?.kind || null, pass: 0, fail: 0, not_tested: 0, not_supported: 0, by_phone: 0, flagged_at_pickup: 0 });
    const it = items.get(x.item_key);
    it[x.outcome] += Number(x.n);
    if (x.source === 'device') it.by_phone += Number(x.n);
  }
  for (const f of flags) if (items.has(f.item_key)) items.get(f.item_key).flagged_at_pickup++;
  const tests = [...items.values()].map((it) => {
    const tested = it.pass + it.fail;
    return { ...it, tested, fail_rate: rate(it.fail, tested), few: tested < FEW };
  }).sort((a, b) => (Number(a.few) - Number(b.few)) || ((b.fail_rate ?? -1) - (a.fail_rate ?? -1)) || (b.fail - a.fail) || a.label.localeCompare(b.label));

  // The tests that fail most on each model: what to keep in stock.
  const modelFails = db.all(`SELECT c.brand, c.model, r.item_key, COUNT(*) AS n FROM results r JOIN checkups c ON c.id = r.checkup_id
    WHERE ${where} AND r.outcome = 'fail' GROUP BY c.brand, c.model, r.item_key`, ...vals);
  for (const x of modelFails) {
    const m = models.get(([x.brand, x.model].filter(Boolean).join(' ').trim() || 'Unknown').toLowerCase());
    if (m) m.fails.set(x.item_key, (m.fails.get(x.item_key) || 0) + Number(x.n));
  }
  const modelList = [...models.values()].map((m) => ({
    model: m.name, ...finish(m.g),
    few: m.g.pass + m.g.fail < FEW,
    top_fails: [...m.fails.entries()].sort((a, b) => b[1] - a[1]).slice(0, 3).map(([key, n]) => ({ key, label: names.get(key)?.label || key, fails: n })),
  })).sort((a, b) => b.checkups - a.checkups || (b.with_fail - a.with_fail) || a.model.localeCompare(b.model));

  const techList = [...techs.entries()].map(([name, g]) => ({ name, ...finish(g) }))
    .sort((a, b) => b.checkups - a.checkups || a.name.localeCompare(b.name));

  return {
    from: p.from, to: p.to, days: p.days, time_zone: timeZone, stage: stage || 'all',
    totals: finish(total),
    by_day: [...days.values()],
    tests,
    models: modelList.slice(0, TOP),
    models_total: modelList.length,
    technicians: techList,
    few_below: FEW,
  };
}

// The same numbers as rows for a spreadsheet: one section per table, with a blank line
// between. Cells that start like a formula are quoted, as in src/exports.js.
function csv(input = {}) {
  const r = report(input);
  const cell = (v) => {
    let s = v === null || v === undefined ? '' : String(v);
    if (/^[=+\-@\t\r]/.test(s)) s = "'" + s;
    return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  const line = (a) => a.map(cell).join(',');
  const out = [
    line(['Report', `${r.from} to ${r.to}`, r.time_zone, `stage: ${r.stage}`]), '',
    line(['Tests']),
    line(['Test', 'Tested', 'Passed', 'Failed', 'Fail rate %', 'Not tested', 'Not supported', 'Answered by the phone', 'Flagged at pickup']),
    ...r.tests.map((t) => line([t.label, t.tested, t.pass, t.fail, t.fail_rate, t.not_tested, t.not_supported, t.by_phone, t.flagged_at_pickup])), '',
    line(['Models']),
    line(['Model', 'Checkups', 'Completed', 'With a failed item', 'Share with a failed item %', 'Fail rate %', 'Most failed tests']),
    ...r.models.map((m) => line([m.model, m.checkups, m.completed, m.with_fail, m.with_fail_rate, m.fail_rate, m.top_fails.map((f) => `${f.label} (${f.fails})`).join('; ')])), '',
    line(['Technicians']),
    line(['Technician', 'Checkups', 'Completed', 'Signed', 'Drop-off', 'Pickup', 'Failed items found', 'Fail rate %', 'Not tested', 'Not tested %', 'Flagged at pickup', 'Median minutes to complete']),
    ...r.technicians.map((t) => line([t.name, t.checkups, t.completed, t.signed, t.intake, t.pickup, t.items.fail, t.fail_rate, t.items.not_tested, t.not_tested_rate, t.flagged_at_pickup, t.median_minutes])), '',
    line(['Days']),
    line(['Day', 'Checkups', 'With a failed item']),
    ...r.by_day.map((d) => line([d.day, d.checkups, d.with_fail])),
  ];
  return new Response(out.join('\r\n') + '\r\n', {
    headers: { 'Content-Type': 'text/csv; charset=utf-8', 'Content-Disposition': `attachment; filename="checkup-report-${r.from}-to-${r.to}.csv"`, 'Cache-Control': 'no-store' },
  });
}

module.exports = { report, csv, FEW, MAX_DAYS, DEFAULT_DAYS };
