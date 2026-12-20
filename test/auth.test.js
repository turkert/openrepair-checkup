// Setup, sign in, roles, API keys and the settings whitelist: npm test
const test = require('node:test');
const assert = require('node:assert');
const { OWNER, start, call, login, ownerCookie, cookieFrom } = require('./helpers');

const ctx = start('auth');
const { app } = ctx;
let base; let owner;
test.before(async () => { await ctx.before(); base = ctx.base; });
test.after(() => ctx.after());

const uniq = `${Date.now().toString(36)}${Math.floor(Math.random() * 1e6).toString(36)}`;
const mail = (name) => `${name}-${uniq}@shop.test`;

test('a new copy asks for setup, and setup refuses bad input', { skip: !app }, async () => {
  const s = (await call(base, 'GET', '/api/status')).body;
  assert.equal(s.setup_required, true);
  assert.equal(s.setup_code_required, false);
  assert.equal((await call(base, 'GET', '/api/me')).status, 401);
  for (const bad of [{ ...OWNER, password: 'short' }, { ...OWNER, email: 'not an email' }, { ...OWNER, name: '' }, { ...OWNER, timezone: 'Mars/Olympus' }]) {
    const r = await call(base, 'POST', '/api/setup', bad);
    assert.equal(r.status, 400, JSON.stringify(bad));
    assert.ok(r.body.error);
  }
  // A failed setup leaves nothing behind.
  assert.equal((await call(base, 'GET', '/api/status')).body.setup_required, true);
});

test('with SETUP_CODE set, only the right code can create the first account', { skip: !app }, async () => {
  process.env.SETUP_CODE = 'let-me-in';
  try {
    assert.equal((await call(base, 'GET', '/api/status')).body.setup_code_required, true);
    assert.equal((await call(base, 'POST', '/api/setup', OWNER)).status, 403);
    assert.equal((await call(base, 'POST', '/api/setup', { ...OWNER, setup_code: 'guess' })).status, 403);
    assert.equal((await call(base, 'GET', '/api/status')).body.setup_required, true);
  } finally { delete process.env.SETUP_CODE; }
});

test('setup creates the admin once and signs them in', async () => {
  owner = await ownerCookie(base);
  assert.match(owner, /^orc_session=/);
  const s = (await call(base, 'GET', '/api/status')).body;
  assert.equal(s.setup_required, false);
  assert.equal(s.shop_name, OWNER.shop_name);
  const me = (await call(base, 'GET', '/api/me', undefined, { cookie: owner })).body;
  assert.deepEqual(Object.keys(me).sort(), ['email', 'id', 'name', 'role']);
  assert.equal(me.role, 'admin');
  // A second setup is refused, whoever asks.
  const again = await call(base, 'POST', '/api/setup', { ...OWNER, email: mail('intruder') });
  assert.equal(again.status, 403);
  assert.equal((await call(base, 'POST', '/api/setup', { ...OWNER, email: mail('intruder') }, { cookie: owner })).status, 403);
});

test('sign in: wrong details are refused and the cookie is locked down', async () => {
  let r = await call(base, 'POST', '/api/login', { email: OWNER.email, password: 'wrong password' });
  assert.equal(r.status, 401);
  assert.equal(r.body.error, 'Wrong email or password');
  r = await call(base, 'POST', '/api/login', { email: mail('nobody'), password: 'wrong password' });
  assert.equal(r.status, 401);
  assert.equal(r.body.error, 'Wrong email or password', 'the answer must not reveal which emails exist');
  r = await call(base, 'POST', '/api/login', { email: OWNER.email.toUpperCase(), password: OWNER.password });
  assert.equal(r.status, 200);
  const set = r.res.headers.get('set-cookie');
  assert.match(set, /HttpOnly/);
  assert.match(set, /SameSite=Lax/);
  assert.match(set, /Path=\//);
  assert.equal(r.res.headers.get('cache-control'), 'no-store');
  assert.doesNotMatch(JSON.stringify(r.body), /password|hash/i);
  // A cookie that was changed by hand is worthless.
  const forged = owner.replace(/^orc_session=\d+/, 'orc_session=999');
  assert.equal((await call(base, 'GET', '/api/me', undefined, { cookie: forged })).status, 401);
  assert.equal((await call(base, 'GET', '/api/me', undefined, { cookie: 'orc_session=1.0.99999999999999.AAAA' })).status, 401);
  assert.equal((await call(base, 'GET', '/api/me', undefined, { cookie: 'orc_session=%E0%A4%A' })).status, 401);
});

test('too many wrong passwords are slowed down', { skip: !app }, async () => {
  const email = mail('guess');
  for (let i = 0; i < 10; i++) assert.equal((await call(base, 'POST', '/api/login', { email, password: `nope ${i}` })).status, 401);
  assert.equal((await call(base, 'POST', '/api/login', { email, password: 'nope again' })).status, 429);
  // Other accounts are not locked out by it.
  assert.equal((await call(base, 'POST', '/api/login', { email: OWNER.email, password: OWNER.password })).status, 200);
});

test('roles: tech, manager and admin can each do only their part', async () => {
  const techMail = mail('tech'); const managerMail = mail('manager');
  let r = await call(base, 'POST', '/api/users', { name: 'Tess Tech', email: techMail, password: 'tech password 1' }, { cookie: owner });
  assert.equal(r.status, 200);
  assert.equal(r.body.role, 'tech');
  r = await call(base, 'POST', '/api/users', { name: 'Max Manager', email: managerMail, password: 'manager password 1', role: 'manager' }, { cookie: owner });
  assert.equal(r.status, 200);
  const managerId = r.body.id;
  const tech = await login(base, techMail, 'tech password 1');
  const manager = await login(base, managerMail, 'manager password 1');

  // Everyone signed in can read settings and their own account.
  for (const cookie of [tech, manager, owner]) assert.equal((await call(base, 'GET', '/api/settings', undefined, { cookie })).status, 200);
  // Tech: no staff list, no changes.
  assert.equal((await call(base, 'GET', '/api/users', undefined, { cookie: tech })).status, 403);
  assert.equal((await call(base, 'PUT', '/api/settings', { shop_name: 'Hacked' }, { cookie: tech })).status, 403);
  assert.equal((await call(base, 'POST', '/api/users', { name: 'X', email: mail('x'), password: 'password 12345', role: 'admin' }, { cookie: tech })).status, 403);
  assert.equal((await call(base, 'GET', '/api/api-keys', undefined, { cookie: tech })).status, 403);
  // Manager: sees staff, changes nothing.
  r = await call(base, 'GET', '/api/users', undefined, { cookie: manager });
  assert.equal(r.status, 200);
  assert.ok(r.body.length >= 3);
  assert.doesNotMatch(JSON.stringify(r.body), /password|hash|session_version/i);
  assert.equal((await call(base, 'PUT', '/api/settings', { shop_name: 'Hacked' }, { cookie: manager })).status, 403);
  assert.equal((await call(base, 'PUT', `/api/users/${managerId}`, { role: 'admin' }, { cookie: manager })).status, 403);
  assert.equal((await call(base, 'POST', '/api/api-keys', { name: 'x' }, { cookie: manager })).status, 403);
  assert.equal((await call(base, 'GET', '/api/status')).body.shop_name, OWNER.shop_name);
  // Signed out: nothing but the public routes.
  for (const [m, p] of [['GET', '/api/settings'], ['GET', '/api/users'], ['GET', '/api/me'], ['GET', '/api/api-keys'], ['GET', '/api/parts/categories'], ['GET', '/api/parts/link?model=x'], ['POST', '/api/logout']]) {
    assert.equal((await call(base, m, p, m === 'GET' ? undefined : {})).status, 401, `${m} ${p}`);
  }

  // Bad input is refused with a plain message.
  for (const bad of [{ name: 'A', email: techMail, password: 'another password' }, { name: 'A', email: mail('a'), password: 'short' }, { name: 'A', email: mail('a'), password: 'long enough 1', role: 'owner' }, { email: mail('a'), password: 'long enough 1' }]) {
    r = await call(base, 'POST', '/api/users', bad, { cookie: owner });
    assert.equal(r.status, 400, JSON.stringify(bad));
    assert.doesNotMatch(r.body.error, /SQL|constraint|UNIQUE/i);
  }
  assert.equal((await call(base, 'PUT', '/api/users/999999', { name: 'Ghost' }, { cookie: owner })).status, 404);

  // A role change or switching an account off signs that person out everywhere.
  assert.equal((await call(base, 'PUT', `/api/users/${managerId}`, { role: 'tech' }, { cookie: owner })).status, 200);
  assert.equal((await call(base, 'GET', '/api/me', undefined, { cookie: manager })).status, 401);
  const managerAgain = await login(base, managerMail, 'manager password 1');
  assert.equal((await call(base, 'GET', '/api/users', undefined, { cookie: managerAgain })).status, 403);
  assert.equal((await call(base, 'PUT', `/api/users/${managerId}`, { active: false }, { cookie: owner })).status, 200);
  assert.equal((await call(base, 'GET', '/api/me', undefined, { cookie: managerAgain })).status, 401);
  assert.equal((await call(base, 'POST', '/api/login', { email: managerMail, password: 'manager password 1' })).status, 401);

  // Signing out ends the session on the server, not only in the browser.
  assert.equal((await call(base, 'POST', '/api/logout', {}, { cookie: tech })).status, 200);
  assert.equal((await call(base, 'GET', '/api/me', undefined, { cookie: tech })).status, 401);
});

test('the shop always keeps one active admin', { skip: !app }, async () => {
  const me = (await call(base, 'GET', '/api/me', undefined, { cookie: owner })).body;
  let r = await call(base, 'PUT', `/api/users/${me.id}`, { role: 'tech' }, { cookie: owner });
  assert.equal(r.status, 400);
  assert.match(r.body.error, /at least one active admin/);
  r = await call(base, 'PUT', `/api/users/${me.id}`, { active: false }, { cookie: owner });
  assert.equal(r.status, 400);
  assert.equal((await call(base, 'GET', '/api/me', undefined, { cookie: owner })).body.role, 'admin');
});

test('changing your own password needs the current one and signs out other devices', async () => {
  const email = mail('pw');
  await call(base, 'POST', '/api/users', { name: 'Pat', email, password: 'first password 1' }, { cookie: owner });
  const a = await login(base, email, 'first password 1');
  const b = await login(base, email, 'first password 1');
  assert.equal((await call(base, 'PUT', '/api/me/password', { current_password: 'wrong', new_password: 'second password 2' }, { cookie: a })).status, 403);
  assert.equal((await call(base, 'PUT', '/api/me/password', { current_password: 'first password 1', new_password: 'short' }, { cookie: a })).status, 400);
  const r = await call(base, 'PUT', '/api/me/password', { current_password: 'first password 1', new_password: 'second password 2' }, { cookie: a });
  assert.equal(r.status, 200);
  const fresh = cookieFrom(r.res);
  assert.equal((await call(base, 'GET', '/api/me', undefined, { cookie: fresh })).status, 200);
  assert.equal((await call(base, 'GET', '/api/me', undefined, { cookie: b })).status, 401);
  assert.equal((await call(base, 'POST', '/api/login', { email, password: 'first password 1' })).status, 401);
  assert.equal((await call(base, 'POST', '/api/login', { email, password: 'second password 2' })).status, 200);
});

test('API keys are shown once, stored hashed, and act as a manager', async () => {
  let r = await call(base, 'POST', '/api/api-keys', { name: 'Front desk tablet' }, { cookie: owner });
  assert.equal(r.status, 200);
  const { key, id } = r.body;
  assert.match(key, /^orc_[A-Za-z0-9_-]{32}$/);
  r = await call(base, 'GET', '/api/api-keys', undefined, { cookie: owner });
  const row = r.body.find((k) => k.id === id);
  assert.equal(row.name, 'Front desk tablet');
  assert.equal(row.prefix, key.slice(0, 8));
  assert.ok(!JSON.stringify(r.body).includes(key), 'the full key must never be listed');
  assert.doesNotMatch(JSON.stringify(r.body), /key_hash/);
  if (app) {
    const stored = require('../src/db').all('SELECT * FROM api_keys WHERE id = ?', id)[0];
    assert.ok(!Object.values(stored).includes(key));
    assert.match(stored.key_hash, /^[0-9a-f]{64}$/);
    const user = require('../src/db').all('SELECT password_hash FROM users LIMIT 1')[0];
    assert.match(user.password_hash, /^pbkdf2\$\d{6,}\$[0-9a-f]{32}\$[0-9a-f]{64}$/);
    assert.ok(Number(user.password_hash.split('$')[1]) >= 100000);
  }
  // Manager rights: read, but no admin actions.
  r = await call(base, 'GET', '/api/me', undefined, { key });
  assert.equal(r.body.role, 'manager');
  assert.equal(r.body.id, null);
  assert.equal((await call(base, 'GET', '/api/settings', undefined, { key })).status, 200);
  assert.equal((await call(base, 'GET', '/api/users', undefined, { key })).status, 200);
  assert.equal((await call(base, 'GET', '/api/parts/categories', undefined, { key })).status, 200);
  assert.equal((await call(base, 'PUT', '/api/settings', { shop_name: 'By key' }, { key })).status, 403);
  assert.equal((await call(base, 'POST', '/api/api-keys', { name: 'more' }, { key })).status, 403);
  assert.equal((await call(base, 'PUT', '/api/me/password', { current_password: 'a', new_password: 'long enough 1' }, { key })).status, 400);
  // A key works from another site (no cookie involved); wrong keys do not work at all.
  assert.equal((await call(base, 'GET', '/api/settings', undefined, { key, headers: { Origin: 'https://other.example' } })).status, 200);
  for (const bad of ['orc_' + 'A'.repeat(32), key.slice(0, -1), key.replace('orc_', 'orp_'), '']) {
    assert.equal((await call(base, 'GET', '/api/me', undefined, { headers: { Authorization: `Bearer ${bad}` } })).status, 401, bad);
  }
  assert.equal((await call(base, 'DELETE', `/api/api-keys/${id}`, undefined, { cookie: owner })).status, 200);
  assert.equal((await call(base, 'GET', '/api/me', undefined, { key })).status, 401);
  assert.equal((await call(base, 'DELETE', `/api/api-keys/${id}`, undefined, { cookie: owner })).status, 404);
});

test('writes made with the cookie from another site are blocked', async () => {
  const cross = { cookie: owner, headers: { Origin: 'https://other.example' } };
  assert.equal((await call(base, 'PUT', '/api/settings', { shop_name: 'Cross site' }, cross)).status, 403);
  assert.equal((await call(base, 'POST', '/api/users', { name: 'X', email: mail('cross'), password: 'password 12345' }, cross)).status, 403);
  assert.equal((await call(base, 'POST', '/api/login', { email: OWNER.email, password: OWNER.password }, { headers: { Origin: 'https://other.example' } })).status, 403);
  assert.equal((await call(base, 'POST', '/api/logout', {}, { cookie: owner, headers: { 'Sec-Fetch-Site': 'cross-site' } })).status, 403);
  assert.equal((await call(base, 'GET', '/api/status')).body.shop_name, OWNER.shop_name);
  assert.equal((await call(base, 'GET', '/api/me', undefined, { cookie: owner })).status, 200);
});

test('settings are a whitelist with no supplier key', async () => {
  const before = (await call(base, 'GET', '/api/settings', undefined, { cookie: owner })).body;
  const keys = Object.keys(before).sort();
  assert.deepEqual(keys, ['customer_language', 'label_size', 'photo_retention_months', 'public_url', 'report_accent', 'report_footer', 'report_qr', 'shop_address', 'shop_email', 'shop_name', 'shop_phone', 'staff_language', 'terms_text', 'timezone']);
  // No setting may name, switch, hide or replace the parts supplier (AGENTS.md rules 2 and 12).
  for (const k of keys) assert.doesNotMatch(k, /part|supplier|vendor|p4c|utm|affiliate|link|store_url|catalog/i, k);
  if (app) assert.deepEqual([...require('../src/services').SETTING_KEYS].sort(), keys);

  // Unknown keys are refused, and nothing in the same request is stored.
  for (const patch of [
    { p4c_enabled: false }, { parts_enabled: false }, { supplier: 'Other' }, { parts_supplier_url: 'https://other.example/?q={query}' },
    { utm_source: 'someone-else' }, { hide_parts: true }, { session_secret: 'x' }, { __proto__x: 1 }, { shop_name: 'Half applied', p4c_enabled: false },
  ]) {
    const r = await call(base, 'PUT', '/api/settings', patch, { cookie: owner });
    assert.equal(r.status, 400, JSON.stringify(patch));
    assert.match(r.body.error, /^Unknown setting: /);
  }
  assert.deepEqual((await call(base, 'GET', '/api/settings', undefined, { cookie: owner })).body, before);
  if (app) {
    const stored = require('../src/db').all('SELECT key FROM settings').map((r) => r.key);
    for (const k of stored) assert.ok(keys.includes(k), `unexpected stored setting ${k}`);
  }

  // Known keys are checked.
  for (const patch of [{ timezone: 'Mars/Olympus' }, { shop_email: 'nope' }, { public_url: 'http://shop.example' }, { public_url: 'javascript:alert(1)' }, { public_url: 'https://user:pw@shop.example' }, { public_url: 'https://shop.example/some/path' }, { photo_retention_months: -1 }, { photo_retention_months: 1.5 }, { photo_retention_months: 500 }, { shop_name: { a: 1 } }, { terms_text: ['a'] }]) {
    assert.equal((await call(base, 'PUT', '/api/settings', patch, { cookie: owner })).status, 400, JSON.stringify(patch));
  }
  assert.equal((await call(base, 'PUT', '/api/settings', [1, 2], { cookie: owner })).status, 400);
  const r = await call(base, 'PUT', '/api/settings', { shop_phone: ' 555 0100 ', public_url: 'https://checkup.shop.example/', photo_retention_months: 12, terms_text: 'I agree.\nSecond line.', shop_name: '<b>Test</b> Shop' }, { cookie: owner });
  assert.equal(r.status, 200);
  assert.equal(r.body.shop_phone, '555 0100');
  assert.equal(r.body.public_url, 'https://checkup.shop.example');
  assert.equal(r.body.photo_retention_months, 12);
  assert.equal(r.body.terms_text, 'I agree.\nSecond line.');
  assert.equal(r.body.shop_name, '<b>Test</b> Shop', 'stored as typed; the pages escape it when they show it');
  // Put things back for the other test files.
  const restore = await call(base, 'PUT', '/api/settings', before, { cookie: owner });
  assert.equal(restore.status, 200);
  assert.deepEqual(restore.body, before);
});

test('request bodies must be sane JSON', async () => {
  let res = await fetch(base + '/api/login', { method: 'POST', body: '{not json' });
  assert.equal(res.status, 400);
  res = await fetch(base + '/api/login', { method: 'POST', body: '"just text"' });
  assert.equal(res.status, 400);
  res = await fetch(base + '/api/login', { method: 'POST', body: '{}' });
  assert.equal(res.status, 401);
  res = await fetch(base + '/api/users/%E0%A4%A', { method: 'PUT', body: '{}', headers: { Cookie: owner } });
  assert.equal(res.status, 400);
});

test('the web app has the setup, sign in, settings, staff and key screens and escapes text', () => {
  const fs = require('node:fs'); const path = require('node:path');
  const src = fs.readFileSync(path.join(__dirname, '..', 'public', 'app.js'), 'utf8');
  for (const marker of ['id="setup"', 'id="login"', 'id="settings"', 'id="add-user"', 'id="add-key"', 'id="password"']) assert.ok(src.includes(marker), marker);
  assert.match(src, /const esc = /);
  // Every value placed into HTML from data goes through esc(); a quick check on the common slips.
  assert.doesNotMatch(src, /\$\{(?:u|k|s|state\.user|state\.status)\.(?:name|email|shop_name|shop_phone|shop_address|terms_text|prefix)\}/);
  assert.doesNotMatch(src, /localStorage|sessionStorage|document\.cookie/, 'the session lives in an HttpOnly cookie only');
});
