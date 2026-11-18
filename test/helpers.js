// Shared by the test files: starts the app and signs in.
// Runs against a fresh Node server by default, or against a running copy with TEST_URL
// (for example `npx wrangler dev`, then `TEST_URL=http://localhost:8787 npm test`).
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const OWNER = { name: 'Test Owner', email: 'owner@shop.test', password: 'correct horse battery', shop_name: 'Test Shop', timezone: 'Europe/London' };

function start(tag) {
  process.env.DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), `orc-${tag}-`));
  const app = process.env.TEST_URL ? null : require('../server');
  const ctx = { app, base: null, server: null };
  ctx.before = async () => {
    if (!app) { ctx.base = process.env.TEST_URL.replace(/\/$/, ''); return; }
    ctx.server = app.listen(0);
    await new Promise((r) => ctx.server.once('listening', r));
    ctx.base = `http://127.0.0.1:${ctx.server.address().port}`;
  };
  ctx.after = () => ctx.server?.close();
  return ctx;
}

const cookieFrom = (res) => (res.headers.get('set-cookie') || '').split(';')[0];

// JSON request. opts: { cookie, key, headers }. Returns { status, body, res }.
async function call(base, method, p, body, opts = {}) {
  const headers = { ...(opts.headers || {}) };
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  if (opts.cookie) headers.Cookie = opts.cookie;
  if (opts.key) headers.Authorization = `Bearer ${opts.key}`;
  const res = await fetch(base + p, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
  let data = null;
  try { data = await res.json(); } catch { /* no JSON body */ }
  return { status: res.status, body: data, res };
}

async function login(base, email, password) {
  const r = await call(base, 'POST', '/api/login', { email, password });
  if (r.status !== 200) throw new Error(`login failed for ${email}: ${r.status}`);
  return cookieFrom(r.res);
}

// Signs in as the owner, setting the copy up first if it is new.
async function ownerCookie(base) {
  const status = (await call(base, 'GET', '/api/status')).body;
  if (status.setup_required) {
    const r = await call(base, 'POST', '/api/setup', { ...OWNER, setup_code: process.env.SETUP_CODE });
    if (r.status === 200) return cookieFrom(r.res);
  }
  return login(base, OWNER.email, OWNER.password);
}

module.exports = { OWNER, start, call, login, ownerCookie, cookieFrom };
