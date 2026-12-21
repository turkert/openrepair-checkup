// Phone test sessions: the one-time link behind the QR code, what the phone may see and
// send, and the QR code maker itself.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const { start, call, login, ownerCookie } = require('./helpers');
const QR = require('../public/qr.js');

const ctx = start('sessions');
let base; let owner; let tech; let phone;
const uniq = `${Date.now().toString(36)}${Math.floor(Math.random() * 1e6).toString(36)}`;
const ROOT = path.join(__dirname, '..');

const as = (cookie) => (method, p, body) => call(base, method, p, body, { cookie });
const anon = (method, p, body, headers) => call(base, method, p, body, { headers });
const ok = async (r) => { const res = await r; assert.equal(res.status, 200, JSON.stringify(res.body)); return res.body; };
const refused = async (r, status, msg) => {
  const res = await r;
  assert.equal(res.status, status, JSON.stringify(res.body));
  if (msg) assert.match(res.body.error, msg);
  return res.body;
};
const tokenOf = (url) => new URL(url).pathname.split('/')[2];

test.before(async () => {
  await ctx.before(); base = ctx.base;
  owner = await ownerCookie(base);
  const email = `tech-${uniq}@shop.test`;
  await ok(as(owner)('POST', '/api/users', { name: 'Pat Tech', email, password: 'tech password 1', role: 'tech' }));
  tech = await login(base, email, 'tech password 1');
  phone = (await ok(as(owner)('GET', '/api/templates'))).find((t) => t.name === 'Phone' && t.device_type === 'phone');
  assert.ok(phone, 'default phone template');
});
test.after(() => ctx.after());

const newCheckup = () => ok(as(tech)('POST', '/api/checkups', {
  template_id: phone.id, brand: 'Apple', model: `iPhone 12 ${uniq}`, imei_serial: '490154203237518', customer_name: 'Secret Customer', customer_phone: '+1 555 0199',
}));
const webItems = (c) => c.items.filter((i) => i.kind === 'web');

test('staff starts a session and gets a one-time link that is never stored', async () => {
  const c = await newCheckup();
  const s = await ok(as(tech)('POST', `/api/checkups/${c.id}/session`, {}));
  assert.equal(s.checkup_id, c.id);
  assert.equal(s.minutes, 30);
  const u = new URL(s.url);
  assert.match(u.pathname, /^\/t\/[A-Za-z0-9_-]{43}$/);
  const left = Date.parse(s.expires_at) - Date.now();
  assert.ok(left > 29 * 60000 && left <= 30 * 60000 + 5000, `expires in ${left} ms`);
  // The status call never shows the token or the link again.
  const st = await ok(as(tech)('GET', `/api/checkups/${c.id}/session`));
  assert.equal(st.active, true);
  assert.equal(st.opened_at, null);
  assert.doesNotMatch(JSON.stringify(st), new RegExp(tokenOf(s.url)));
  assert.equal(st.url, undefined);
});

test('the phone page loads with no login and no referrer, and is never cached', async () => {
  const c = await newCheckup();
  const s = await ok(as(tech)('POST', `/api/checkups/${c.id}/session`, {}));
  const res = await fetch(`${base}/t/${tokenOf(s.url)}`);
  assert.equal(res.status, 200);
  assert.equal(res.headers.get('referrer-policy'), 'no-referrer');
  assert.equal(res.headers.get('cache-control'), 'no-store');
  const html = await res.text();
  assert.match(html, /<script src="\/test\.js"><\/script>/);
  assert.doesNotMatch(html, /parts\.js|app\.js/, 'the phone page loads no staff script');
});

test('the phone sees only the shop, the model and its phone tests: no customer details and no parts links', async () => {
  const c = await newCheckup();
  // A failed manual item has a parts link on the staff side; the phone must not see it.
  const manual = c.items.find((i) => i.kind === 'manual');
  await ok(as(tech)('PUT', `/api/checkups/${c.id}/results/${manual.key}`, { outcome: 'fail', note: 'staff only note' }));
  const s = await ok(as(tech)('POST', `/api/checkups/${c.id}/session`, {}));
  const v = await ok(anon('GET', `/api/t/${tokenOf(s.url)}`, undefined, { 'User-Agent': 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_4 like Mac OS X) AppleWebKit/605.1.15 Version/18.4 Mobile/15E148 Safari/604.1' }));
  assert.equal(v.shop_name, 'Test Shop');
  assert.equal(v.device, `Apple iPhone 12 ${uniq}`);
  assert.deepEqual(v.tests.map((t) => t.key), webItems(c).map((i) => i.key));
  const text = JSON.stringify(v);
  for (const secret of ['Secret Customer', '555 0199', '490154203237518', 'staff only note', 'parts4cells', 'parts_link', 'Pat Tech']) assert.ok(!text.includes(secret), `phone view leaks ${secret}`);
  const st = await ok(as(tech)('GET', `/api/checkups/${c.id}/session`));
  assert.ok(st.opened_at, 'opening the link is shown to staff');
  assert.equal(st.device, 'Safari on iOS');
});

test('the phone records phone test results with detail, marked as sent by the device', async () => {
  const c = await newCheckup();
  const [a, b] = webItems(c);
  const s = await ok(as(tech)('POST', `/api/checkups/${c.id}/session`, {}));
  const t = tokenOf(s.url);
  const r1 = await ok(anon('POST', `/api/t/${t}/results/${a.key}`, { outcome: 'fail', detail: { missed: [3, 7, 12], cells: 48 } }));
  assert.deepEqual(r1, { key: a.key, saved: true, outcome: 'fail' });
  assert.equal(JSON.stringify(r1).includes('parts'), false, 'no parts link goes back to the phone');
  await ok(anon('POST', `/api/t/${t}/results/${b.key}`, { outcome: 'not_supported', note: 'This browser has no vibration' }));
  const after = await ok(as(tech)('GET', `/api/checkups/${c.id}`));
  const ra = after.items.find((i) => i.key === a.key);
  assert.equal(ra.outcome, 'fail');
  assert.equal(ra.source, 'device');
  assert.equal(ra.updated_by, 'Customer phone');
  assert.deepEqual(ra.detail, { missed: [3, 7, 12], cells: 48 });
  // Staff still gets the find this part link for a failed phone test.
  assert.match(ra.parts_link.url, /^https:\/\/parts4cells\.com\/catalogsearch\/result\/\?q=/);
  const rb = after.items.find((i) => i.key === b.key);
  assert.equal(rb.outcome, 'not_supported');
  assert.equal(rb.note, 'This browser has no vibration');
  // Staff can still change a phone answer; the detail the phone stored is kept.
  await ok(as(tech)('PUT', `/api/checkups/${c.id}/results/${a.key}`, { outcome: 'pass', note: 'retested at the counter' }));
  const again = (await ok(as(tech)('GET', `/api/checkups/${c.id}`))).items.find((i) => i.key === a.key);
  assert.equal(again.source, 'staff');
  assert.deepEqual(again.detail, { missed: [3, 7, 12], cells: 48 });
});

test('the phone never overwrites an answer staff already gave', async () => {
  const c = await newCheckup();
  const [a] = webItems(c);
  await ok(as(tech)('PUT', `/api/checkups/${c.id}/results/${a.key}`, { outcome: 'pass', note: 'checked by hand' }));
  const t = tokenOf((await ok(as(tech)('POST', `/api/checkups/${c.id}/session`, {}))).url);
  const r = await ok(anon('POST', `/api/t/${t}/results/${a.key}`, { outcome: 'fail' }));
  assert.deepEqual(r, { key: a.key, saved: false, reason: 'answered_by_staff' });
  const item = (await ok(as(tech)('GET', `/api/checkups/${c.id}`))).items.find((i) => i.key === a.key);
  assert.equal(item.outcome, 'pass');
  assert.equal(item.source, 'staff');
  assert.equal(item.note, 'checked by hand');
});

test('the phone can only answer phone tests, with a plain outcome and small plain detail', async () => {
  const c = await newCheckup();
  const [a] = webItems(c);
  const manual = c.items.find((i) => i.kind === 'manual');
  const value = c.items.find((i) => i.kind === 'value');
  const t = tokenOf((await ok(as(tech)('POST', `/api/checkups/${c.id}/session`, {}))).url);
  const post = (key, body) => anon('POST', `/api/t/${t}/results/${encodeURIComponent(key)}`, body);
  await refused(post(manual.key, { outcome: 'pass' }), 404, /not a phone test/);
  if (value) await refused(post(value.key, { outcome: 'pass' }), 404, /not a phone test/);
  await refused(post('no_such_item', { outcome: 'pass' }), 404);
  for (const outcome of ['not_tested', '', null, 'PASS', 'ok']) await refused(post(a.key, { outcome }), 400, /outcome/);
  await refused(post(a.key, { outcome: 'pass', source: 'staff' }), 400, /Unknown result field/);
  await refused(post(a.key, { outcome: 'pass', value: 5 }), 400, /Unknown result field/);
  await refused(post(a.key, { outcome: 'pass', updated_by: 'Boss' }), 400, /Unknown result field/);
  await refused(post(a.key, { outcome: 'pass', note: { x: 1 } }), 400, /note/);
  await refused(post(a.key, { outcome: 'pass', detail: [1, 2] }), 400, /detail/);
  await refused(post(a.key, { outcome: 'pass', detail: { a: { b: { c: 1 } } } }), 400, /deeply/);
  await refused(post(a.key, { outcome: 'pass', detail: { big: Array.from({ length: 400 }, () => 'x'.repeat(30)) } }), 400, /too large/);
  // Nothing was stored by any of those.
  const item = (await ok(as(tech)('GET', `/api/checkups/${c.id}`))).items.find((i) => i.key === a.key);
  assert.equal(item.outcome, null);
});

test('a link ends when staff ends it, starts a new one, the phone finishes, or the checkup is completed', async () => {
  const c = await newCheckup();
  const [a] = webItems(c);
  const gone = (t) => refused(anon('GET', `/api/t/${t}`), 410, /ended/);

  const t1 = tokenOf((await ok(as(tech)('POST', `/api/checkups/${c.id}/session`, {}))).url);
  const t2 = tokenOf((await ok(as(tech)('POST', `/api/checkups/${c.id}/session`, {}))).url);
  assert.notEqual(t1, t2);
  await gone(t1); // replaced
  await ok(anon('GET', `/api/t/${t2}`));

  const st = await ok(as(tech)('DELETE', `/api/checkups/${c.id}/session`));
  assert.equal(st.active, false);
  assert.equal(st.end_reason, 'staff');
  await gone(t2);
  await refused(anon('POST', `/api/t/${t2}/results/${a.key}`, { outcome: 'pass' }), 410);

  const t3 = tokenOf((await ok(as(tech)('POST', `/api/checkups/${c.id}/session`, {}))).url);
  await ok(anon('POST', `/api/t/${t3}/finish`, {}));
  await gone(t3);
  assert.equal((await ok(as(tech)('GET', `/api/checkups/${c.id}/session`))).end_reason, 'finished');

  // Completing the checkup ends the live link.
  const t4 = tokenOf((await ok(as(tech)('POST', `/api/checkups/${c.id}/session`, {}))).url);
  const full = await ok(as(tech)('GET', `/api/checkups/${c.id}`));
  for (const i of full.items) await ok(as(tech)('PUT', `/api/checkups/${c.id}/results/${i.key}`, i.kind === 'value' ? { outcome: 'pass', value: 90 } : { outcome: 'not_tested' }));
  await ok(as(tech)('POST', `/api/checkups/${c.id}/complete`, {}));
  await gone(t4);
  await refused(as(tech)('POST', `/api/checkups/${c.id}/session`, {}), 409, /completed/);
});

test('made up, malformed and expired tokens all get the same plain answer', async () => {
  for (const t of ['x', 'A'.repeat(43), 'A'.repeat(44), '../../api/me', '%00']) {
    const r = await anon('GET', `/api/t/${encodeURIComponent(t)}`);
    assert.ok([404, 410].includes(r.status), `${t}: ${r.status}`);
    if (r.status === 410) assert.match(r.body.error, /ended/);
  }
  if (!ctx.app) return; // the expiry check below changes the database directly (Node only)
  const c = await newCheckup();
  const t = tokenOf((await ok(as(tech)('POST', `/api/checkups/${c.id}/session`, {}))).url);
  require('../src/db').run('UPDATE test_sessions SET expires_at = ? WHERE checkup_id = ?', new Date(Date.now() - 1000).toISOString(), c.id);
  await refused(anon('GET', `/api/t/${t}`), 410, /ended/);
  const st = await ok(as(tech)('GET', `/api/checkups/${c.id}/session`));
  assert.equal(st.active, false);
  assert.equal(st.end_reason, 'expired');
});

test('only a hash of the token is stored', { skip: !ctx.app }, async () => {
  const c = await newCheckup();
  const t = tokenOf((await ok(as(tech)('POST', `/api/checkups/${c.id}/session`, {}))).url);
  const rows = require('../src/db').all('SELECT * FROM test_sessions WHERE checkup_id = ?', c.id);
  assert.equal(rows.length, 1);
  assert.ok(!JSON.stringify(rows).includes(t));
  assert.equal(rows[0].token_hash, require('node:crypto').createHash('sha256').update(t).digest('hex'));
});

test('starting a session needs a staff login, an open checkup and phone tests', async () => {
  const c = await newCheckup();
  await refused(anon('POST', `/api/checkups/${c.id}/session`, {}), 401);
  await refused(anon('GET', `/api/checkups/${c.id}/session`), 401);
  await refused(as(tech)('POST', '/api/checkups/999999/session', {}), 404);
  // A cookie request from another site is blocked.
  await refused(call(base, 'POST', `/api/checkups/${c.id}/session`, {}, { cookie: tech, headers: { Origin: 'https://other.example' } }), 403);
  // A template with no phone tests has nothing for the phone to do.
  const tpl = await ok(as(owner)('POST', '/api/templates', { name: `Manual only ${uniq}`, device_type: 'phone', items: [{ key: 'screen', label: 'Screen', kind: 'manual' }] }));
  const m = await ok(as(tech)('POST', '/api/checkups', { template_id: tpl.id, model: 'Pixel 7' }));
  await refused(as(tech)('POST', `/api/checkups/${m.id}/session`, {}), 400, /no phone tests/);
});

test('the link uses the public address from Settings when it is set', async () => {
  const before = (await ok(as(owner)('GET', '/api/settings'))).public_url;
  await ok(as(owner)('PUT', '/api/settings', { public_url: 'https://checkup.shop.example' }));
  try {
    const c = await newCheckup();
    const s = await ok(as(tech)('POST', `/api/checkups/${c.id}/session`, {}));
    assert.match(s.url, /^https:\/\/checkup\.shop\.example\/t\/[A-Za-z0-9_-]{43}$/);
  } finally {
    await ok(as(owner)('PUT', '/api/settings', { public_url: before }));
  }
});

test('the phone page and its script carry no parts links, no customer fields and no outside calls', () => {
  for (const f of ['public/test.html', 'public/test.js', ...fs.readdirSync(path.join(ROOT, 'public')).filter((n) => /^tests-.*\.js$/.test(n)).map((n) => `public/${n}`)]) {
    const text = fs.readFileSync(path.join(ROOT, f), 'utf8');
    assert.doesNotMatch(text, /parts4cells|OrcParts|data-placement|parts_link/i, `${f} must not show supplier links`);
    assert.doesNotMatch(text, /customer_name|customer_phone|imei/i, `${f} must not show customer details`);
  }
  const js = fs.readFileSync(path.join(ROOT, 'public/test.js'), 'utf8');
  assert.match(js, /fetch\(`\/api\/t\//, 'the phone page talks only to its own app');
  assert.match(js, /esc\(/);
});

test('the staff screen shows the QR code from our own encoder', () => {
  const html = fs.readFileSync(path.join(ROOT, 'public/index.html'), 'utf8');
  assert.match(html, /<script src="\/qr\.js"><\/script>/);
  const app = fs.readFileSync(path.join(ROOT, 'public/app.js'), 'utf8');
  assert.match(app, /OrcQr\.svg\(/);
  assert.match(app, /\/session`/);
});

// ---- the QR code maker

test('QR: picks the smallest version that fits, at level M', () => {
  assert.equal(QR.matrix('HELLO').version, 1);
  assert.equal(QR.matrix('a'.repeat(14)).version, 1);
  assert.equal(QR.matrix('a'.repeat(15)).version, 2);
  assert.equal(QR.matrix('a'.repeat(213)).version, 10);
  assert.throws(() => QR.matrix('a'.repeat(214)), /too long/);
  // A typical phone test link fits comfortably.
  const link = `https://openrepair-checkup.your-name.workers.dev/t/${'A'.repeat(43)}`;
  const q = QR.matrix(link);
  assert.ok(q.version <= 6, `version ${q.version}`);
  assert.equal(q.size, q.version * 4 + 17);
});

test('QR: data capacity and error correction match the standard for level M', () => {
  const want = [16, 28, 44, 64, 86, 108, 124, 154, 182, 216]; // data codewords, versions 1 to 10
  assert.deepEqual(want.map((_, i) => QR._internal.dataCodewords(i + 1)), want);
  assert.deepEqual([1, 2, 7, 10].map(QR._internal.totalCodewords), [26, 44, 196, 346]);
  assert.deepEqual(QR._internal.alignmentCenters(7), [6, 22, 38]);
  assert.deepEqual(QR._internal.alignmentCenters(2), [6, 18]);
  // Format bits for level M, masks 0 to 7, from the standard's table.
  assert.deepEqual([0, 1, 2, 3, 4, 5, 6, 7].map(QR._internal.formatBits), [0x5412, 0x5125, 0x5e7c, 0x5b4b, 0x45f9, 0x40ce, 0x4f97, 0x4aa0]);
  // Reed-Solomon: the worked example from the standard (version 1-M, "01234567").
  const data = [0x10, 0x20, 0x0c, 0x56, 0x61, 0x80, 0xec, 0x11, 0xec, 0x11, 0xec, 0x11, 0xec, 0x11, 0xec, 0x11];
  assert.deepEqual(QR._internal.remainder(data, QR._internal.generator(10)), [0xa5, 0x24, 0xd4, 0xc1, 0xed, 0x36, 0xc7, 0x87, 0x2c, 0x55]);
});

test('QR: finder patterns, timing lines and the dark module are in place', () => {
  const q = QR.matrix(`https://checkup.shop.example/t/${'Z'.repeat(43)}`);
  const n = q.size;
  const finderOk = (x0, y0) => {
    for (let dy = 0; dy < 7; dy++) for (let dx = 0; dx < 7; dx++) {
      const ring = Math.max(Math.abs(dx - 3), Math.abs(dy - 3));
      assert.equal(q.dark(x0 + dx, y0 + dy), ring !== 2, `finder at ${x0},${y0} cell ${dx},${dy}`);
    }
  };
  finderOk(0, 0); finderOk(n - 7, 0); finderOk(0, n - 7);
  for (let i = 8; i < n - 8; i++) { assert.equal(q.dark(i, 6), i % 2 === 0); assert.equal(q.dark(6, i), i % 2 === 0); }
  assert.equal(q.dark(8, n - 8), true);
  // Both copies of the format information agree.
  const first = []; const second = [];
  for (let i = 0; i <= 5; i++) first.push(q.dark(8, i));
  first.push(q.dark(8, 7), q.dark(8, 8), q.dark(7, 8));
  for (let i = 9; i < 15; i++) first.push(q.dark(14 - i, 8));
  for (let i = 0; i < 8; i++) second.push(q.dark(n - 1 - i, 8));
  for (let i = 8; i < 15; i++) second.push(q.dark(8, n - 15 + i));
  assert.deepEqual(first, second);
  const bits = first.reduce((a, b, i) => a | ((b ? 1 : 0) << i), 0);
  assert.equal(bits, QR._internal.formatBits(q.mask));
});

test('a remote self-test link works for hours, marks its answers and ends when the counter QR starts', async () => {
  const c = await newCheckup();
  const [a, b] = webItems(c);
  const t0 = Date.now();
  const s = await ok(as(tech)('POST', `/api/checkups/${c.id}/session`, { remote: true }));
  assert.equal(s.mode, 'remote');
  assert.equal(s.minutes, 24 * 60);
  const hrs = (Date.parse(s.expires_at) - t0) / 3600000;
  assert.ok(hrs > 23.9 && hrs < 24.1, `expires in ${hrs} hours`);
  const st = await ok(as(tech)('GET', `/api/checkups/${c.id}/session`));
  assert.equal(st.mode, 'remote');
  assert.equal(st.active, true);
  assert.equal(JSON.stringify(st).includes(tokenOf(s.url)), false, 'the token is never shown again');

  const t = tokenOf(s.url);
  const view = await ok(anon('GET', `/api/t/${t}`));
  assert.equal(view.remote, true);
  assert.equal(JSON.stringify(view).includes('Secret Customer'), false);
  assert.equal(JSON.stringify(view).includes('490154203237518'), false);
  await ok(anon('POST', `/api/t/${t}/results/${a.key}`, { outcome: 'pass' }));
  await ok(anon('POST', `/api/t/${t}/results/${b.key}`, { outcome: 'fail' }));
  let now = await ok(as(tech)('GET', `/api/checkups/${c.id}`));
  const ra = now.items.find((i) => i.key === a.key);
  assert.equal(ra.source, 'device');
  assert.equal(ra.remote, true);
  assert.equal(ra.updated_by, 'Customer phone, before drop-off');

  // Staff answering at the counter clears the mark; a counter QR answer is not remote.
  await ok(as(tech)('PUT', `/api/checkups/${c.id}/results/${a.key}`, { outcome: 'pass', note: 'checked again' }));
  now = await ok(as(tech)('GET', `/api/checkups/${c.id}`));
  assert.equal(now.items.find((i) => i.key === a.key).remote, false);
  assert.equal(now.items.find((i) => i.key === b.key).remote, true);

  const qr = await ok(as(tech)('POST', `/api/checkups/${c.id}/session`, {}));
  assert.equal(qr.mode, 'counter');
  assert.equal(qr.minutes, 30);
  await refused(anon('GET', `/api/t/${t}`), 410, /ended/);
  const t2 = tokenOf(qr.url);
  assert.equal((await ok(anon('GET', `/api/t/${t2}`))).remote, false);
  await ok(anon('POST', `/api/t/${t2}/results/${b.key}`, { outcome: 'pass' }));
  const item = (await ok(as(tech)('GET', `/api/checkups/${c.id}`))).items.find((i) => i.key === b.key);
  assert.equal(item.remote, false);
  assert.equal(item.updated_by, 'Customer phone');
});

test('a remote link takes 1 to 72 whole hours and no other options', async () => {
  const c = await newCheckup();
  const post = (body) => as(tech)('POST', `/api/checkups/${c.id}/session`, body);
  const s = await ok(post({ remote: true, hours: 72 }));
  assert.equal(s.minutes, 72 * 60);
  assert.equal((await ok(post({ remote: true, hours: 1 }))).minutes, 60);
  for (const hours of [0, 73, 1.5, 'x', -2]) await refused(post({ remote: true, hours }), 400, /hours must be a whole number from 1 to 72/);
  await refused(post({ remote: 'yes' }), 400, /remote must be true or false/);
  await refused(post({ hours: 5 }), 400, /only for a remote/);
  await refused(post({ remote: true, url: 'https://example.com' }), 400, /Unknown field/);
  await refused(post({ remote: true, checkup_id: 1 }), 400, /Unknown field/);
});

test('the phone page and staff screen say when a test was run at home', () => {
  const page = fs.readFileSync(path.join(ROOT, 'public', 'test.js'), 'utf8');
  assert.match(page, /'phone\.intro_remote'/);
  assert.match(require('../public/locales/en.js')['phone.intro_remote'], /before you bring it in/);
  const app = fs.readFileSync(path.join(ROOT, 'public', 'app.js'), 'utf8');
  // The staff words moved to the language files in translations part 4b.
  const en = require('../public/locales/en.js');
  assert.match(app, /'checkup\.remote_hint'/);
  assert.match(en['checkup.remote_hint'], /this app sends nothing/);
  assert.match(app, /'checkup\.by_phone_home'/);
  assert.match(en['checkup.by_phone_home'], /at home, before drop-off/);
  assert.doesNotMatch(app, /sms:|mailto:|wa\.me/, 'staff sends the link with their own app; we build no messaging links');
  const report = fs.readFileSync(path.join(ROOT, 'public', 'report.js'), 'utf8');
  assert.match(report, /'report\.source_remote'/);
  assert.match(require('../public/locales/en.js')['report.source_remote'], /at home before drop-off/);
});
