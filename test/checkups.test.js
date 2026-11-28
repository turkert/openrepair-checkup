// Checkups and the manual checklist: starting one, recording results, completing it, the
// "find this part" link on failed items, and the guards around them.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const { start, call, login, ownerCookie } = require('./helpers');

const ctx = start('checkups');
let base; let owner; let tech; let phone;
const uniq = `${Date.now().toString(36)}${Math.floor(Math.random() * 1e6).toString(36)}`;
const ROOT = path.join(__dirname, '..');

const as = (cookie) => (method, p, body) => call(base, method, p, body, { cookie });
const ok = async (r) => { const res = await r; assert.equal(res.status, 200, JSON.stringify(res.body)); return res.body; };
const refused = async (r, status, msg) => {
  const res = await r;
  assert.equal(res.status, status, JSON.stringify(res.body));
  if (msg) assert.match(res.body.error, msg);
  return res.body;
};

// Written out here on purpose, not imported from src/parts.js (see test/parts.test.js).
function assertPartsLink(link, q) {
  const u = new URL(link);
  assert.equal(u.origin, 'https://parts4cells.com');
  assert.equal(u.pathname, '/catalogsearch/result/');
  assert.deepEqual([...u.searchParams.keys()].sort(), ['q', 'utm_campaign', 'utm_medium', 'utm_source']);
  assert.equal(u.searchParams.get('utm_source'), 'openrepair-checkup');
  assert.equal(u.searchParams.get('utm_medium'), 'referral');
  assert.equal(u.searchParams.get('utm_campaign'), 'app_parts_links');
  if (q !== undefined) assert.equal(u.searchParams.get('q'), q);
}

test.before(async () => {
  await ctx.before(); base = ctx.base;
  owner = await ownerCookie(base);
  const email = `tech-${uniq}@shop.test`;
  await ok(as(owner)('POST', '/api/users', { name: 'Tess Tech', email, password: 'tech password 1', role: 'tech' }));
  tech = await login(base, email, 'tech password 1');
  const list = await ok(as(owner)('GET', '/api/templates'));
  phone = list.find((t) => t.name === 'Phone' && t.device_type === 'phone');
  assert.ok(phone, 'default phone template');
});
test.after(() => ctx.after());

const newCheckup = (extra = {}) => ok(as(tech)('POST', '/api/checkups', { template_id: phone.id, brand: 'Apple', model: `iPhone 13 ${uniq}`, ...extra }));

test('a tech starts a checkup from the current template version, with no answers filled in', async () => {
  const tpl = await ok(as(tech)('GET', `/api/templates/${phone.id}`));
  const c = await newCheckup({ imei_serial: '490154203237518', ticket_ref: 'T-100', customer_name: 'Ada Customer', customer_phone: '+1 555 0100' });
  assert.equal(c.stage, 'intake');
  assert.equal(c.status, 'open');
  assert.equal(c.created_by, 'Tess Tech');
  assert.equal(c.imei_serial, '490154203237518');
  assert.deepEqual(c.template, { id: tpl.id, name: tpl.name, version: tpl.version });
  assert.deepEqual(c.items.map((i) => i.key), tpl.items.map((i) => i.key));
  // Nothing is ever pre-filled: every item starts with no answer, never as a pass.
  for (const i of c.items) { assert.equal(i.outcome, null, i.key); assert.equal(i.parts_link, undefined, i.key); }
  assert.equal(c.summary.no_answer, c.items.length);
  assert.equal(c.summary.pass, 0);
  assert.ok(c.summary.required_missing.length > 0);
});

test('bad checkup input is refused with a plain message', async () => {
  const post = (body) => as(tech)('POST', '/api/checkups', body);
  await refused(post({ template_id: phone.id }), 400, /model/);
  await refused(post({ template_id: phone.id, model: 'x', colour: 'red' }), 400, /Unknown checkup field/);
  await refused(post({ template_id: phone.id, model: 'x', parts_url: 'https://other.example' }), 400, /Unknown checkup field/);
  await refused(post({ template_id: 999999, model: 'x' }), 404);
  await refused(post({ model: 'x' }), 400, /template/);
  await refused(post({ template_id: phone.id, model: 'x', stage: 'pickup' }), 400, /signed intake checkup/);
  await refused(post({ template_id: phone.id, model: 'x', stage: 'other' }), 400, /stage/);
  await refused(post({ template_id: phone.id, model: { a: 1 } }), 400, /text/);
  // A 15 digit IMEI must pass its check digit; a serial number is kept as typed, in capitals.
  await refused(post({ template_id: phone.id, model: 'x', imei_serial: '490154203237519' }), 400, /check digit/);
  await refused(post({ template_id: phone.id, model: 'x', imei_serial: 'abc def!' }), 400, /letters, digits/);
  const c = await newCheckup({ imei_serial: ' f17xk0abcd12 ' });
  assert.equal(c.imei_serial, 'F17XK0ABCD12');
});

test('a switched off template cannot start a checkup', async () => {
  const t = await ok(as(owner)('POST', '/api/templates', { name: `Off ${uniq}`, items: [{ label: 'Screen' }] }));
  await ok(as(owner)('PUT', `/api/templates/${t.id}`, { active: false }));
  await refused(as(tech)('POST', '/api/checkups', { template_id: t.id, model: 'x' }), 400, /switched off/);
});

test('results are saved per item; failed items get a find this part link built by the server', async () => {
  const c = await newCheckup();
  const put = (key, body) => as(tech)('PUT', `/api/checkups/${c.id}/results/${key}`, body);
  let r = await ok(put('loudspeaker', { outcome: 'pass' }));
  let item = r.items.find((i) => i.key === 'loudspeaker');
  assert.equal(item.outcome, 'pass');
  assert.equal(item.source, 'staff');
  assert.equal(item.updated_by, 'Tess Tech');
  assert.equal(item.parts_link, undefined, 'a passed item has no parts link');

  // A failed phone test uses the default part for that test (touch: screen).
  r = await ok(put('touch_screen_and_multitouch', { outcome: 'fail', note: 'Dead zone top left' }));
  item = r.items.find((i) => i.key === 'touch_screen_and_multitouch');
  assert.equal(item.note, 'Dead zone top left');
  assert.equal(item.parts_link.placement, 'find-part');
  assert.equal(item.parts_link.supplier, 'Parts4Cells');
  assertPartsLink(item.parts_link.url, `iPhone 13 ${uniq} screen`);

  // A manual item uses its own part category.
  r = await ok(put('ear_speaker', { outcome: 'fail' }));
  assertPartsLink(r.items.find((i) => i.key === 'ear_speaker').parts_link.url, `iPhone 13 ${uniq} ear speaker`);

  // An item with no part category still gets a link, for the model alone.
  r = await ok(put('face_id_or_fingerprint', { outcome: 'fail' }));
  assertPartsLink(r.items.find((i) => i.key === 'face_id_or_fingerprint').parts_link.url, `iPhone 13 ${uniq}`);

  assert.equal(r.summary.fail, 3);
  assert.equal(r.summary.pass, 1);

  // Changing to pass removes the link; clearing goes back to no answer.
  r = await ok(put('ear_speaker', { outcome: 'pass' }));
  assert.equal(r.items.find((i) => i.key === 'ear_speaker').parts_link, undefined);
  r = await ok(put('ear_speaker', { outcome: null, note: '' }));
  assert.equal(r.items.find((i) => i.key === 'ear_speaker').outcome, null);
  assert.equal(r.items.find((i) => i.key === 'ear_speaker').updated_by, null);
  // A note on its own is kept without an outcome.
  r = await ok(put('ear_speaker', { note: 'Customer says it crackles' }));
  assert.equal(r.items.find((i) => i.key === 'ear_speaker').outcome, null);
  assert.equal(r.items.find((i) => i.key === 'ear_speaker').note, 'Customer says it crackles');
});

test('bad results are refused, and the body cannot set the source, the item or the link', async () => {
  const c = await newCheckup();
  const put = (key, body) => as(tech)('PUT', `/api/checkups/${c.id}/results/${key}`, body);
  await refused(put('no_such_item', { outcome: 'pass' }), 404);
  await refused(put('loudspeaker', { outcome: 'great' }), 400, /outcome/);
  await refused(put('loudspeaker', { outcome: 'fail', source: 'device' }), 400, /Unknown result field/);
  await refused(put('loudspeaker', { outcome: 'fail', item_key: 'microphone' }), 400, /Unknown result field/);
  await refused(put('loudspeaker', { outcome: 'fail', parts_link: { url: 'https://other.example' } }), 400, /Unknown result field/);
  await refused(put('loudspeaker', { outcome: 'pass', value: 5 }), 400, /Only number items/);
  // A number on its own is not a pass: the technician decides.
  await refused(put('battery_health', { value: 81 }), 400, /pass or fail/);
  await refused(put('battery_health', { value: 81, outcome: 'not_tested' }), 400, /pass or fail/);
  await refused(put('battery_health', { value: 'lots', outcome: 'pass' }), 400, /number/);
  await refused(put('battery_health', { value: -1, outcome: 'pass' }), 400, /number/);
  const r = await ok(put('battery_health', { value: 78, outcome: 'fail', note: 'Below 80' }));
  const b = r.items.find((i) => i.key === 'battery_health');
  assert.equal(b.value, 78);
  assert.equal(b.unit, '%');
  assertPartsLink(b.parts_link.url, `iPhone 13 ${uniq} battery`);
  await refused(as(tech)('PUT', `/api/checkups/999999/results/loudspeaker`, { outcome: 'pass' }), 404);
});

test('the device model cannot steer the parts link anywhere else', async () => {
  const model = 'Galaxy S23&utm_source=other#x https://other.example/?q=1';
  const c = await ok(as(tech)('POST', '/api/checkups', { template_id: phone.id, model }));
  const r = await ok(as(tech)('PUT', `/api/checkups/${c.id}/results/microphone`, { outcome: 'fail' }));
  const link = r.items.find((i) => i.key === 'microphone').parts_link.url;
  assertPartsLink(link);
  assert.ok(new URL(link).searchParams.get('q').startsWith('Galaxy S23&utm_source=other#x'));
});

test('a checkup completes only when every required item has an answer, then it is read only until reopened', async () => {
  const c = await newCheckup();
  await refused(as(tech)('POST', `/api/checkups/${c.id}/complete`, {}), 400, /Answer every required item first/);
  // "Not tested" is an answer: the technician can always finish, but it is not a pass.
  for (const key of c.summary.required_missing) await ok(as(tech)('PUT', `/api/checkups/${c.id}/results/${key}`, { outcome: key === 'microphone' ? 'fail' : 'not_tested' }));
  const done = await ok(as(tech)('POST', `/api/checkups/${c.id}/complete`, {}));
  assert.equal(done.status, 'completed');
  assert.ok(done.completed_at);
  assert.equal(done.summary.pass, 0);
  assert.deepEqual(done.summary.required_missing, []);
  await refused(as(tech)('POST', `/api/checkups/${c.id}/complete`, {}), 409);
  await refused(as(tech)('PUT', `/api/checkups/${c.id}/results/loudspeaker`, { outcome: 'pass' }), 409, /completed/);
  await refused(as(tech)('PUT', `/api/checkups/${c.id}`, { model: 'Other' }), 409);
  const again = await ok(as(tech)('POST', `/api/checkups/${c.id}/reopen`, {}));
  assert.equal(again.status, 'open');
  assert.equal(again.completed_at, null);
  await refused(as(tech)('POST', `/api/checkups/${c.id}/reopen`, {}), 409);
  await ok(as(tech)('PUT', `/api/checkups/${c.id}/results/loudspeaker`, { outcome: 'pass' }));
});

test('device details can be corrected while the checkup is open', async () => {
  const c = await newCheckup();
  const r = await ok(as(tech)('PUT', `/api/checkups/${c.id}`, { model: 'iPhone 13 Pro', imei_serial: '356938035643809', customer_name: 'Bo' }));
  assert.equal(r.model, 'iPhone 13 Pro');
  assert.equal(r.imei_serial, '356938035643809');
  assert.equal(r.customer_name, 'Bo');
  assert.equal(r.brand, 'Apple', 'fields not sent stay as they were');
  await refused(as(tech)('PUT', `/api/checkups/${c.id}`, { model: '' }), 400, /model/);
  await refused(as(tech)('PUT', `/api/checkups/${c.id}`, { template_id: 1 }), 400, /Unknown checkup field/);
  await refused(as(tech)('PUT', `/api/checkups/${c.id}`, { status: 'completed' }), 400, /Unknown checkup field/);
});

test('editing the template later does not change a checkup that already started', async () => {
  const t = await ok(as(owner)('POST', '/api/templates', { name: `Pinned ${uniq}`, items: [{ label: 'Screen', part_category: 'screen' }, { label: 'Buttons' }] }));
  const c = await ok(as(tech)('POST', '/api/checkups', { template_id: t.id, model: 'Pixel 8' }));
  await ok(as(owner)('PUT', `/api/templates/${t.id}`, { items: [{ label: 'Only this one' }] }));
  const again = await ok(as(tech)('GET', `/api/checkups/${c.id}`));
  assert.deepEqual(again.items.map((i) => i.label), ['Screen', 'Buttons']);
  assert.equal(again.template.version, 1);
  const fresh = await ok(as(tech)('POST', '/api/checkups', { template_id: t.id, model: 'Pixel 8' }));
  assert.deepEqual(fresh.items.map((i) => i.label), ['Only this one']);
  assert.equal(fresh.template.version, 2);
});

test('checkups can be listed and found by model, IMEI, ticket, customer or number', async () => {
  const c = await newCheckup({ imei_serial: '353456789012348', ticket_ref: `JOB-${uniq}`, customer_name: `Finder ${uniq}` });
  await ok(as(tech)('PUT', `/api/checkups/${c.id}/results/microphone`, { outcome: 'fail' }));
  for (const q of [uniq, '353456789012348', `JOB-${uniq}`, `Finder ${uniq}`, `#${c.id}`, String(c.id)]) {
    const list = await ok(as(tech)('GET', `/api/checkups?q=${encodeURIComponent(q)}`));
    const hit = list.find((x) => x.id === c.id);
    assert.ok(hit, `not found by ${q}`);
    if (q === uniq) assert.equal(hit.failed, 1);
  }
  const none = await ok(as(tech)('GET', `/api/checkups?q=${encodeURIComponent('100%_nothing')}`));
  assert.ok(!none.some((x) => x.id === c.id));
  const open = await ok(as(tech)('GET', '/api/checkups?status=open'));
  assert.ok(open.every((x) => x.status === 'open'));
  await refused(as(tech)('GET', '/api/checkups?status=lost'), 400);
  await refused(as(tech)('GET', '/api/checkups/abc'), 404);
});

test('the parts needed list holds every failed item with its link', async () => {
  const c = await newCheckup();
  await ok(as(tech)('PUT', `/api/checkups/${c.id}/results/rear_camera`, { outcome: 'fail' }));
  await ok(as(tech)('PUT', `/api/checkups/${c.id}/results/loudspeaker`, { outcome: 'pass' }));
  await ok(as(tech)('PUT', `/api/checkups/${c.id}/results/wired_charging`, { outcome: 'fail' }));
  const p = await ok(as(tech)('GET', `/api/checkups/${c.id}/parts-needed`));
  assert.equal(p.placement, 'parts-needed');
  assert.equal(p.supplier, 'Parts4Cells');
  assert.deepEqual(p.rows.map((r) => r.item_key).sort(), ['rear_camera', 'wired_charging']);
  for (const r of p.rows) assertPartsLink(r.url);
  assert.equal(new URL(p.rows.find((r) => r.item_key === 'wired_charging').url).searchParams.get('q'), `iPhone 13 ${uniq} charging port`);
});

test('checkups need a staff login or an API key', async () => {
  const c = await newCheckup();
  await refused(call(base, 'GET', '/api/checkups'), 401);
  await refused(call(base, 'GET', `/api/checkups/${c.id}`), 401);
  await refused(call(base, 'POST', '/api/checkups', { template_id: phone.id, model: 'x' }), 401);
  await refused(call(base, 'PUT', `/api/checkups/${c.id}/results/loudspeaker`, { outcome: 'pass' }), 401);
  // Writes with a cookie must come from the app's own pages.
  await refused(call(base, 'PUT', `/api/checkups/${c.id}/results/loudspeaker`, { outcome: 'pass' }, { cookie: tech, headers: { Origin: 'https://other.example' } }), 403);
  const key = (await ok(as(owner)('POST', '/api/api-keys', { name: `Bench ${uniq}` }))).key;
  const r = await call(base, 'PUT', `/api/checkups/${c.id}/results/loudspeaker`, { outcome: 'pass' }, { key });
  assert.equal(r.status, 200);
  assert.equal(r.body.items.find((i) => i.key === 'loudspeaker').updated_by, `API: Bench ${uniq}`);
});

test('the staff app has the checklist screen, and draws parts links only through public/parts.js', () => {
  const src = fs.readFileSync(path.join(ROOT, 'public', 'app.js'), 'utf8');
  for (const marker of ["'checkups'", 'id="start-checkup"', 'id="find-checkup"', 'data-action="complete"', 'window.OrcParts.findPartHtml(item.parts_link)']) assert.ok(src.includes(marker), marker);
  assert.doesNotMatch(src, /parts4cells/i);
  assert.doesNotMatch(src, /\$\{(?:c|item|i)\.(?:model|brand|label|note|help|imei_serial|customer_name|created_by)\}/, 'checkup text must go through esc()');
  const html = fs.readFileSync(path.join(ROOT, 'public', 'index.html'), 'utf8');
  assert.ok(html.indexOf('src="/parts.js"') > 0 && html.indexOf('src="/parts.js"') < html.indexOf('src="/app.js"'), 'the staff page loads parts.js before app.js');
});
