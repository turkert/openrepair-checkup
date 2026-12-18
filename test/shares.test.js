// Private share links: the customer's copy of a report by link. Made by staff from a
// completed checkup, read only, revocable, with no supplier links, no staff-only data and the
// same 404 for a guessed, ended or revoked code.
const test = require('node:test');
const assert = require('node:assert');
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { start, call, login, ownerCookie } = require('./helpers');

const ctx = start('shares');
let base; let owner; let tech; let tpl;
const uniq = `${Date.now().toString(36)}${Math.floor(Math.random() * 1e6).toString(36)}`;
const ROOT = path.join(__dirname, '..');
const read = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8');
const app = !process.env.TEST_URL;

const as = (cookie) => (method, p, body) => call(base, method, p, body, { cookie });
const ok = async (r) => { const res = await r; assert.equal(res.status, 200, JSON.stringify(res.body)); return res.body; };
const refused = async (r, status, msg) => {
  const res = await r;
  assert.equal(res.status, status, JSON.stringify(res.body));
  if (msg) assert.match(res.body.error, msg);
  return res.body;
};
const INK = [[[0.1, 0.6], [0.2, 0.3], [0.3, 0.7], [0.4, 0.35], [0.5, 0.6]], [[0.55, 0.5], [0.65, 0.45], [0.75, 0.55], [0.85, 0.4]]];
const PLAIN = Buffer.from('/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDABALDA4MChAODQ4SERATGCgaGBYWGDEjJR0oOjM9PDkzODdASFxOQERXRTc4UG1RV19iZ2hnPk1xeXBkeFxlZ2P/2wBDARESEhgVGC8aGi9jQjhCY2NjY2NjY2NjY2NjY2NjY2NjY2NjY2NjY2NjY2NjY2NjY2NjY2NjY2NjY2NjY2NjY2P/wAARCAAeACgDASIAAhEBAxEB/8QAHwAAAQUBAQEBAQEAAAAAAAAAAAECAwQFBgcICQoL/8QAtRAAAgEDAwIEAwUFBAQAAAF9AQIDAAQRBRIhMUEGE1FhByJxFDKBkaEII0KxwRVS0fAkM2JyggkKFhcYGRolJicoKSo0NTY3ODk6Q0RFRkdISUpTVFVWV1hZWmNkZWZnaGlqc3R1dnd4eXqDhIWGh4iJipKTlJWWl5iZmqKjpKWmp6ipqrKztLW2t7i5usLDxMXGx8jJytLT1NXW19jZ2uHi4+Tl5ufo6erx8vP09fb3+Pn6/8QAHwEAAwEBAQEBAQEBAQAAAAAAAAECAwQFBgcICQoL/8QAtREAAgECBAQDBAcFBAQAAQJ3AAECAxEEBSExBhJBUQdhcRMiMoEIFEKRobHBCSMzUvAVYnLRChYkNOEl8RcYGRomJygpKjU2Nzg5OkNERUZHSElKU1RVVldYWVpjZGVmZ2hpanN0dXZ3eHl6goOEhYaHiImKkpOUlZaXmJmaoqOkpaanqKmqsrO0tba3uLm6wsPExcbHyMnK0tPU1dbX2Nna4uPk5ebn6Onq8vP09fb3+Pn6/9oADAMBAAIRAxEAPwDHooorhPqAooooAKKKKACiiigAooooAKKKKAP/2Q==', 'base64');
const key = (c, label) => c.items.find((i) => i.label === label).key;
const codeOf = (url) => /\/r\/([A-Za-z0-9_-]{32})$/.exec(url)[1];
const shared = (code) => call(base, 'GET', `/api/r/${code}`);
const GONE = /This report link does not work/;

test.before(async () => {
  await ctx.before(); base = ctx.base;
  owner = await ownerCookie(base);
  const email = `tech-${uniq}@shop.test`;
  await ok(as(owner)('POST', '/api/users', { name: 'Sam Share', email, password: 'tech password 1', role: 'tech' }));
  tech = await login(base, email, 'tech password 1');
  tpl = await ok(as(owner)('POST', '/api/templates', {
    name: `Share test ${uniq}`, device_type: 'phone',
    items: [{ kind: 'web', web_test: 'touch' }, { label: 'Loudspeaker', part_category: 'loudspeaker' }, { label: 'Wi-Fi' }],
  }));
});
test.after(() => ctx.after());

async function photo(id) {
  const res = await fetch(`${base}/api/checkups/${id}/photos/front`, { method: 'POST', headers: { 'Content-Type': 'image/jpeg', Cookie: tech }, body: PLAIN });
  assert.equal(res.status, 200);
  return res.json();
}

// A completed intake checkup with a failed loudspeaker (so the staff report has a parts
// needed panel), a photo, and optionally the customer's signature.
async function intake(sign = true) {
  const c = await ok(as(tech)('POST', '/api/checkups', { template_id: tpl.id, brand: 'Apple', model: `iPhone 14 ${uniq}`, imei_serial: '490154203237518', ticket_ref: `T-${uniq}`, customer_name: 'Jo <b>Customer</b>', customer_phone: '555 0199' }));
  await photo(c.id);
  for (const [label, outcome] of [['Touch screen and multitouch', 'pass'], ['Loudspeaker', 'fail'], ['Wi-Fi', 'pass']]) await ok(as(tech)('PUT', `/api/checkups/${c.id}/results/${key(c, label)}`, { outcome, note: label === 'Loudspeaker' ? 'no sound' : '' }));
  await ok(as(tech)('POST', `/api/checkups/${c.id}/complete`, {}));
  if (sign) await ok(as(tech)('POST', `/api/checkups/${c.id}/signature`, { signer_name: 'Jo Customer', strokes: INK, agree: true }));
  return ok(as(tech)('GET', `/api/checkups/${c.id}`));
}

test('staff makes a link from a completed checkup only; bad input is refused; the code is shown once', async () => {
  const open = await ok(as(tech)('POST', '/api/checkups', { template_id: tpl.id, model: `Pixel 7 ${uniq}` }));
  await refused(as(tech)('POST', `/api/checkups/${open.id}/shares`, {}), 409, /Complete the checkup/);
  await refused(as(tech)('POST', '/api/checkups/999999/shares', {}), 404);
  assert.equal((await call(base, 'POST', `/api/checkups/${open.id}/shares`, {})).status, 401);
  const c = await intake();
  for (const body of [{ days: 2 }, { days: '30' }, { days: -1 }, { photos: 'yes' }, { url: 'https://other.example' }, { code: 'a'.repeat(32) }, { checkup_id: open.id }]) {
    await refused(as(tech)('POST', `/api/checkups/${c.id}/shares`, body), 400);
  }
  const made = await ok(as(tech)('POST', `/api/checkups/${c.id}/shares`, {}));
  assert.match(made.url, /\/r\/[A-Za-z0-9_-]{32}$/);
  assert.equal(made.photos, false, 'photos start off');
  assert.equal(made.state, 'live');
  const days = (Date.parse(made.expires_at) - Date.now()) / 86400000;
  assert.ok(days > 29.9 && days <= 30, 'the default is 30 days');
  const forever = await ok(as(tech)('POST', `/api/checkups/${c.id}/shares`, { days: 0, photos: true }));
  assert.equal(forever.expires_at, null);
  assert.equal(forever.photos, true);
  const list = await ok(as(tech)('GET', `/api/checkups/${c.id}/shares`));
  assert.deepEqual(list.map((l) => l.id), [forever.id, made.id]);
  const text = JSON.stringify(list);
  assert.ok(!text.includes(codeOf(made.url)) && !text.includes(codeOf(forever.url)), 'the list never shows a code');
  assert.ok(list.every((l) => !('url' in l) && !('code_hash' in l)));
  if (app) {
    const db = require('../src/db');
    const row = db.get('SELECT * FROM share_links WHERE id = ?', made.id);
    assert.equal(row.code_hash, crypto.createHash('sha256').update(codeOf(made.url)).digest('hex'), 'only the hash is stored');
    assert.ok(!JSON.stringify(row).includes(codeOf(made.url)));
  }
});

test('the shared page and its data need no login, are never cached, indexed or sent on as a referrer', async () => {
  const c = await intake();
  const code = codeOf((await ok(as(tech)('POST', `/api/checkups/${c.id}/shares`, {}))).url);
  const page = await fetch(`${base}/r/${code}`);
  assert.equal(page.status, 200);
  const html = await page.text();
  assert.equal(html, read('public/share.html'));
  for (const res of [page, (await shared(code)).res]) {
    assert.equal(res.headers.get('cache-control'), 'no-store');
    assert.equal(res.headers.get('referrer-policy'), 'no-referrer');
    assert.match(res.headers.get('x-robots-tag'), /noindex/);
  }
  assert.match(html, /<meta name="robots" content="noindex/);
  assert.doesNotMatch(html, /parts\.js/, 'the customer page never loads the parts script');
  assert.deepEqual([...html.matchAll(/<script src="([^"]+)"/g)].map((m) => m[1]), ['/qr.js', '/photos.js', '/signature.js', '/i18n.js', '/locales/en.js', '/locales/tr.js', '/report.js']);
});

test('the customer copy has no supplier links, no parts panel, no phone number and a masked IMEI', async () => {
  const c = await intake();
  const staff = await ok(as(tech)('GET', `/api/checkups/${c.id}/report`));
  assert.ok(staff.parts_needed.rows.length >= 1, 'the staff report does have the panel');
  const code = codeOf((await ok(as(tech)('POST', `/api/checkups/${c.id}/shares`, {}))).url);
  const r = await ok(shared(code));
  const text = JSON.stringify(r);
  assert.equal(r.kind, 'intake');
  assert.doesNotMatch(text, /parts4cells|parts_needed|parts_link|utm_/i);
  assert.doesNotMatch(text, /555 0199/, 'no customer phone');
  assert.ok(!('customer_phone' in r.checkup));
  assert.equal(r.checkup.imei_serial, '***********7518');
  assert.ok(!text.includes('490154203237518'));
  assert.equal(r.checkup.customer_name, 'Jo <b>Customer</b>');
  assert.equal(r.signature.intact, true);
  assert.equal(r.checkup.items.length, 3);
  assert.deepEqual(r.checkup.photos, [], 'no photos unless staff ticked the box');
  assert.equal(r.share.photos, false);
  const pid = staff.checkup.photos[0].id;
  await refused(call(base, 'GET', `/api/r/${code}/photos/${pid}`), 404, GONE);
  const list = await ok(as(tech)('GET', `/api/checkups/${c.id}/shares`));
  assert.equal(list[0].opened_count, 1);
  assert.ok(list[0].last_opened_at);
});

test('with photos ticked the customer sees that checkup\'s photos and nothing else', async () => {
  const c = await intake();
  const other = await intake();
  const code = codeOf((await ok(as(tech)('POST', `/api/checkups/${c.id}/shares`, { photos: true }))).url);
  const r = await ok(shared(code));
  assert.equal(r.checkup.photos.length, 1);
  const img = await fetch(`${base}/api/r/${code}/photos/${r.checkup.photos[0].id}`);
  assert.equal(img.status, 200);
  assert.equal(img.headers.get('content-type'), 'image/jpeg');
  assert.equal(img.headers.get('cache-control'), 'no-store');
  assert.equal(Buffer.from(await img.arrayBuffer()).length > 100, true);
  await refused(call(base, 'GET', `/api/r/${code}/photos/${other.photos[0].id}`), 404, GONE);
  for (const bad of ['0', 'abc', '1e3', '-1', '99999999']) await refused(call(base, 'GET', `/api/r/${code}/photos/${bad}`), 404, GONE);
});

test('revoking ends the link for good; a guessed, revoked or ended code all read the same', async () => {
  const c = await intake();
  const made = await ok(as(tech)('POST', `/api/checkups/${c.id}/shares`, { photos: true }));
  const code = codeOf(made.url);
  const pid = (await ok(shared(code))).checkup.photos[0].id;
  assert.equal((await call(base, 'DELETE', `/api/checkups/${c.id}/shares/${made.id}`)).status, 401);
  const gone = await ok(as(tech)('DELETE', `/api/checkups/${c.id}/shares/${made.id}`));
  assert.equal(gone.state, 'revoked');
  assert.equal(gone.revoked_by, 'Sam Share');
  const again = await ok(as(tech)('DELETE', `/api/checkups/${c.id}/shares/${made.id}`));
  assert.equal(again.revoked_at, gone.revoked_at, 'revoking twice changes nothing');
  await refused(as(tech)('DELETE', `/api/checkups/999999/shares/${made.id}`), 404);
  const revoked = await refused(shared(code), 404, GONE);
  await refused(call(base, 'GET', `/api/r/${code}/photos/${pid}`), 404, GONE);
  const guesses = [crypto.randomBytes(24).toString('base64url'), 'a'.repeat(32), 'short', `${code}x`, code.toLowerCase() === code ? code.toUpperCase() : code.toLowerCase()];
  for (const g of guesses) assert.deepEqual(await refused(shared(g), 404), revoked, 'every failure reads the same');
  const page = await fetch(`${base}/r/${crypto.randomBytes(24).toString('base64url')}`);
  assert.equal(page.status, 200, 'the page itself loads and then says the link does not work');
  assert.equal((await fetch(`${base}/r/a/b`)).status, 404);
});

test('a reopened checkup hides its links until it is completed again', async () => {
  const c = await intake(false);
  const code = codeOf((await ok(as(tech)('POST', `/api/checkups/${c.id}/shares`, {}))).url);
  await ok(shared(code));
  await ok(as(tech)('POST', `/api/checkups/${c.id}/reopen`, {}));
  await refused(shared(code), 404, GONE);
  await ok(as(tech)('POST', `/api/checkups/${c.id}/complete`, {}));
  await ok(shared(code));
});

test('a pickup link shows the before and after report with no supplier links and no phone number', async () => {
  const c = await intake();
  const p = await ok(as(tech)('POST', `/api/checkups/${c.id}/pickup`, {}));
  for (const label of ['Touch screen and multitouch', 'Loudspeaker', 'Wi-Fi']) await ok(as(tech)('PUT', `/api/checkups/${p.id}/results/${key(p, label)}`, { outcome: 'pass' }));
  await ok(as(tech)('POST', `/api/checkups/${p.id}/complete`, {}));
  await ok(as(tech)('POST', `/api/checkups/${p.id}/signature`, { signer_name: 'Jo Customer', strokes: INK, agree: true }));
  const code = codeOf((await ok(as(tech)('POST', `/api/checkups/${p.id}/shares`, { days: 7, photos: true }))).url);
  const r = await ok(shared(code));
  const text = JSON.stringify(r);
  assert.equal(r.kind, 'pickup');
  assert.doesNotMatch(text, /parts4cells|parts_needed|parts_link|utm_|555 0199|490154203237518/i);
  assert.equal(r.comparison.counts.better, 1);
  assert.equal(r.intake.checkup.photos.length, 1, 'the drop-off photo is part of a pickup link with photos');
  const img = await fetch(`${base}/api/r/${code}/photos/${r.intake.checkup.photos[0].id}`);
  assert.equal(img.status, 200);
  assert.ok(r.intake.signature.intact && r.pickup.signature.intact);
});

test('a checkup has at most 20 live links', async () => {
  const c = await intake(false);
  for (let i = 0; i < 20; i++) await ok(as(tech)('POST', `/api/checkups/${c.id}/shares`, {}));
  await refused(as(tech)('POST', `/api/checkups/${c.id}/shares`, {}), 409, /20 live links/);
  const first = (await ok(as(tech)('GET', `/api/checkups/${c.id}/shares`)))[0];
  await ok(as(tech)('DELETE', `/api/checkups/${c.id}/shares/${first.id}`));
  await ok(as(tech)('POST', `/api/checkups/${c.id}/shares`, {}));
});

test('database triggers keep links fixed and never deleted; an ended link reads like any other', { skip: !app }, async () => {
  const db = require('../src/db');
  const c = await intake();
  const made = await ok(as(tech)('POST', `/api/checkups/${c.id}/shares`, {}));
  for (const sql of [
    'DELETE FROM share_links WHERE id = ?', 'UPDATE share_links SET with_photos = 1 WHERE id = ?', 'UPDATE share_links SET expires_at = NULL WHERE id = ?',
    "UPDATE share_links SET code_hash = 'x' WHERE id = ?", 'UPDATE share_links SET checkup_id = checkup_id + 1 WHERE id = ?',
  ]) assert.throws(() => db.run(sql, made.id), /revoked, never deleted/, sql);
  await ok(as(tech)('DELETE', `/api/checkups/${c.id}/shares/${made.id}`));
  assert.throws(() => db.run('UPDATE share_links SET revoked_at = NULL WHERE id = ?', made.id), /revoked, never deleted/, 'a revoked link stays revoked');
  // An ended link, written straight into the database with a code we know.
  const code = crypto.randomBytes(24).toString('base64url');
  db.run('INSERT INTO share_links (checkup_id, code_hash, expires_at, created_at) VALUES (?, ?, ?, ?)', c.id, crypto.createHash('sha256').update(code).digest('hex'), new Date(Date.now() - 1000).toISOString(), new Date().toISOString());
  await refused(shared(code), 404, GONE);
  const list = await ok(as(tech)('GET', `/api/checkups/${c.id}/shares`));
  assert.equal(list[0].state, 'expired');
});

test('the shared report page draws the customer copy: escaped, no parts panel, no staff links', async () => {
  const nodes = {};
  const el = (name) => (nodes[name] = nodes[name] || { innerHTML: '', textContent: '', addEventListener() {}, querySelector: (s) => el(s) });
  const box = el('report');
  const evil = '<img src=x onerror=alert(1)>';
  const code = 'A'.repeat(32);
  const data = {
    kind: 'intake', generated_at: '2026-11-29T10:00:00.000Z', share: { photos: true, expires_at: '2026-12-29T10:00:00.000Z' },
    shop: { name: evil, phone: '', email: '', address: '', timezone: 'Europe/London' },
    checkup: {
      id: 9, stage: 'intake', status: 'completed', locked: true, signed_at: '2026-11-29T10:00:00.000Z',
      brand: evil, model: evil, imei_serial: '***7518', ticket_ref: evil, customer_name: evil,
      template: { id: 1, name: evil, version: 1 }, created_by: evil, created_at: '2026-11-29 09:00:00', completed_at: '2026-11-29 09:30:00',
      summary: { pass: 0, fail: 1, not_tested: 0, not_supported: 0, no_answer: 0 }, damage_marks: [],
      photos: [{ id: 3, slot: 'front', source: 'staff', width: 10, height: 10 }],
      items: [{ key: 'touch', label: evil, kind: 'web', required: true, unit: '', outcome: 'fail', value: null, note: evil, source: 'device', updated_by: '', detail: {} }],
    },
    signature: null, history: [],
  };
  const asked = [];
  const context = {
    URLSearchParams, Number, Date, Intl, JSON, String, Object, Array, Math,
    location: { search: '', pathname: `/r/${code}` },
    document: { getElementById: () => box, title: '' },
    fetch: async (u, o) => { asked.push([u, o]); return { status: 200, ok: true, json: async () => data }; },
    navigator: {},
    print() {},
  };
  context.window = context;
  vm.createContext(context);
  for (const f of ['photos.js', 'signature.js', 'i18n.js', 'locales/en.js', 'report.js']) vm.runInContext(read(`public/${f}`), context, { filename: f });
  await new Promise((r) => setImmediate(r));
  assert.deepEqual(asked.map((a) => a[0]), [`/api/r/${code}`]);
  assert.equal(asked[0][1].credentials, 'omit');
  const page = box.innerHTML;
  assert.match(page, /Device check at drop-off/);
  assert.doesNotMatch(page, /<img src=x/);
  assert.doesNotMatch(page, /data-parts|parts4cells|Back to the app|href="\/"/);
  assert.match(page, /Your copy of this report/);
  assert.ok(page.includes(`src="/api/r/${code}/photos/3"`));
  assert.ok(!nodes['[data-parts]'], 'no parts panel box is ever looked up');
});

test('the staff screen offers share links and the docs describe them', () => {
  const src = read('public/app.js');
  for (const m of ['data-revoke-share', 'data-action="copy-share"', '/shares`', 'It is shown only once']) assert.ok(src.includes(m), m);
  assert.doesNotMatch(read('src/shares.js'), /require\('\.\/parts'\)|parts4cells/, 'share links never build a supplier link');
  assert.match(read('wrangler.jsonc'), /"\/r\/\*"/);
  assert.match(read('docs/PRODUCT.md'), /share link/i);
  assert.match(read('README.md'), /share link/i);
});
