// The "what this check cannot prove" box: in the report data for staff and the customer's
// copy, drawn and printed on the report page, and never carrying a link.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { start, call, login, ownerCookie } = require('./helpers');
const { cannotCheck, NEVER } = require('../src/cannot-check');

const ctx = start('cannot-check');
let base; let owner; let tech; let phone;
const uniq = `${Date.now().toString(36)}${Math.floor(Math.random() * 1e6).toString(36)}`;
const ROOT = path.join(__dirname, '..');
const read = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8');
const as = (cookie) => (method, p, body) => call(base, method, p, body, { cookie });
const INK = [[[0.1, 0.6], [0.2, 0.3], [0.3, 0.7], [0.4, 0.35], [0.5, 0.6]], [[0.55, 0.5], [0.65, 0.45], [0.75, 0.55], [0.85, 0.4]]];
const ok = async (r) => { const res = await r; assert.equal(res.status, 200, JSON.stringify(res.body)); return res.body; };

test.before(async () => {
  await ctx.before(); base = ctx.base;
  owner = await ownerCookie(base);
  const email = `tech-${uniq}@shop.test`;
  await ok(as(owner)('POST', '/api/users', { name: 'Cal Limits', email, password: 'tech password 1', role: 'tech' }));
  tech = await login(base, email, 'tech password 1');
  phone = (await ok(as(owner)('GET', '/api/templates'))).find((t) => t.name === 'Phone' && t.device_type === 'phone');
});
test.after(() => ctx.after());

test('the box sorts items into checked by hand and not checked, and always names what no browser can prove', () => {
  const r = cannotCheck([
    { key: 'touch', label: 'Touch', kind: 'web', outcome: 'pass' },
    { key: 'ear', label: 'Ear speaker', kind: 'manual', outcome: 'fail' },
    { key: 'bh', label: 'Battery health', kind: 'value', outcome: 'pass' },
    { key: 'vib', label: 'Vibration', kind: 'web', outcome: 'not_supported' },
    { key: 'nfc', label: 'NFC', kind: 'manual', outcome: 'not_tested' },
    { key: 'bt', label: 'Bluetooth', kind: 'manual', outcome: null },
  ]);
  assert.deepEqual(r.by_hand, { labels: ['Ear speaker', 'Battery health'], more: 0 });
  assert.deepEqual(r.not_checked, { labels: ['Vibration', 'NFC', 'Bluetooth'], more: 0 });
  assert.deepEqual(r.never, [...NEVER]);
  for (const topic of [/original/i, /battery health/i, /blacklist/i, /Activation Lock/, /liquid/i, /come and go/i]) {
    assert.ok(NEVER.some((t) => topic.test(t)), `the fixed list covers ${topic}`);
  }
  const many = cannotCheck(Array.from({ length: 70 }, (_, i) => ({ key: `k${i}`, label: `Item ${i}`, kind: 'manual', outcome: 'pass' })));
  assert.equal(many.by_hand.labels.length, 60);
  assert.equal(many.by_hand.more, 10);
});

test('the fixed wording is plain: no links, no dashes, no supplier', () => {
  const src = read('src/cannot-check.js');
  assert.doesNotMatch(src, /https?:\/\/|parts4cells|require\(/i, 'no links and no other modules');
  for (const t of NEVER) assert.doesNotMatch(t, /[–—]/, 'no en or em dashes');
});

test('the intake report, the before and after report and the customer copy carry the box', async () => {
  const c = await ok(as(tech)('POST', '/api/checkups', { template_id: phone.id, brand: 'Apple', model: 'iPhone 13', imei_serial: '490154203237518', ticket_ref: `L-${uniq}` }));
  for (const key of c.summary.required_missing) await ok(as(tech)('PUT', `/api/checkups/${c.id}/results/${key}`, { outcome: 'pass' }));
  await ok(as(tech)('POST', `/api/checkups/${c.id}/complete`, {}));
  const r = await ok(as(tech)('GET', `/api/checkups/${c.id}/report`));
  assert.ok(r.cannot_check, 'intake report has the box');
  const full = await ok(as(tech)('GET', `/api/checkups/${c.id}`));
  const handLabels = full.items.filter((i) => i.kind !== 'web' && (i.outcome === 'pass' || i.outcome === 'fail')).map((i) => i.label);
  assert.ok(handLabels.length > 0);
  assert.deepEqual(r.cannot_check.by_hand.labels, handLabels);
  assert.ok(r.cannot_check.not_checked.labels.length > 0, 'optional items left open are listed as not checked');
  assert.doesNotMatch(JSON.stringify(r.cannot_check), /https?:|parts4cells/i);

  const made = await ok(as(tech)('POST', `/api/checkups/${c.id}/shares`, {}));
  const code = /\/r\/([A-Za-z0-9_-]{32})$/.exec(made.url)[1];
  const shared = await ok(call(base, 'GET', `/api/r/${code}`));
  assert.deepEqual(shared.cannot_check, r.cannot_check, 'the customer copy has the same box');

  await ok(as(tech)('POST', `/api/checkups/${c.id}/signature`, { signer_name: 'Jo Customer', strokes: INK, agree: true }));
  const p = await ok(as(tech)('POST', `/api/checkups/${c.id}/pickup`, {}));
  for (const key of p.summary.required_missing) await ok(as(tech)('PUT', `/api/checkups/${p.id}/results/${key}`, { outcome: 'pass' }));
  await ok(as(tech)('POST', `/api/checkups/${p.id}/complete`, {}));
  const after = await ok(as(tech)('GET', `/api/checkups/${p.id}/report`));
  assert.equal(after.kind, 'pickup');
  assert.ok(after.cannot_check.by_hand.labels.length > 0, 'before and after report has the box, from the pickup checkup');
  assert.deepEqual(after.cannot_check.never, [...NEVER]);
  const pcode = /\/r\/([A-Za-z0-9_-]{32})$/.exec((await ok(as(tech)('POST', `/api/checkups/${p.id}/shares`, {}))).url)[1];
  assert.deepEqual((await ok(call(base, 'GET', `/api/r/${pcode}`))).cannot_check, after.cannot_check);
});

test('the report page draws the box before the signature, escaped, and keeps it on paper', async () => {
  const js = read('public/report.js');
  const intake = js.indexOf('${cannotCheckHtml(r.cannot_check)}\n      ${signatureHtml(r.signature');
  assert.ok(intake > 0, 'intake report: box before the signature');
  assert.equal(js.split('${cannotCheckHtml(r.cannot_check)}').length - 1, 2, 'drawn on both reports');
  const css = read('public/report.css');
  const printPart = css.slice(css.indexOf('@media print'));
  assert.doesNotMatch(printPart.split('}')[0] + printPart, /\.report-limits[^{]*\{[^}]*display:\s*none/, 'never hidden when printed');

  const context = { window: {}, document: { getElementById: () => ({ innerHTML: '' }) }, location: { pathname: '/report.html', search: '' }, URLSearchParams, Number, String, Date };
  context.window = context;
  vm.createContext(context);
  vm.runInContext(read('public/i18n.js'), context);
  vm.runInContext(read('public/locales/en.js'), context);
  vm.runInContext(js, context);
  const evil = '<img src=x onerror=alert(1)>';
  const html = context.OrcReport.cannotCheckHtml({ by_hand: { labels: [evil], more: 2 }, not_checked: { labels: [], more: 0 }, never: [...NEVER] });
  assert.match(html, /What this check cannot prove/);
  assert.match(html, /and 2 more/);
  assert.doesNotMatch(html, /<img src=x/);
  assert.doesNotMatch(html, /data-limits="not-checked"/, 'an empty group is left out');
  assert.equal(context.OrcReport.cannotCheckHtml(undefined), '');
});
