// End to end tests: npm test
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');

const { start } = require('./helpers');

const ctx = start('app');
const { app } = ctx;
const ROOT = path.join(__dirname, '..');
let base;
test.before(async () => { await ctx.before(); base = ctx.base; });
test.after(() => ctx.after());

test('health reports a working database and gives nothing else away', async () => {
  const r = await fetch(base + '/health');
  assert.equal(r.status, 200);
  assert.equal(r.headers.get('cache-control'), 'no-store');
  const h = await r.json();
  assert.deepEqual(Object.keys(h).sort(), ['checks', 'ok', 'version']);
  assert.equal(h.ok, true);
  assert.equal(h.checks.database, 'ok');
  assert.deepEqual(Object.keys(h.checks).sort(), ['database', 'parts']);
  assert.equal(h.version, require('../package.json').version);
});

test('API answers JSON, with plain errors for unknown routes and wrong methods', async () => {
  let r = await fetch(base + '/api/status');
  assert.equal(r.status, 200);
  assert.equal((await r.json()).name, 'OpenRepair Checkup');
  r = await fetch(base + '/api/nope');
  assert.equal(r.status, 404);
  assert.deepEqual(await r.json(), { error: 'Not found' });
  r = await fetch(base + '/api/status', { method: 'POST', body: '{}' });
  assert.equal(r.status, 405);
});

test('pages are served with security headers and no inline scripts', async () => {
  const r = await fetch(base + '/');
  assert.equal(r.status, 200);
  const csp = r.headers.get('content-security-policy');
  assert.match(csp, /script-src 'self'(;|$)/);
  assert.match(csp, /connect-src 'self'(;|$)/);
  assert.doesNotMatch(csp, /unsafe-inline|unsafe-eval/);
  assert.equal(r.headers.get('x-content-type-options'), 'nosniff');
  const html = await r.text();
  assert.match(html, /OpenRepair Checkup/);
  assert.doesNotMatch(html, /<script(?![^>]*\bsrc=)[^>]*>/i);
  assert.doesNotMatch(html, /\son[a-z]+\s*=/i);
  assert.equal((await fetch(base + '/app.js')).status, 200);
});

test('files outside public/ are never served', { skip: !app }, async () => {
  for (const p of ['/..%2Fpackage.json', '/%2e%2e/server.js', '/..%5Csrc%5Cdb.js', '/_headers', '/missing.html']) {
    assert.equal((await fetch(base + p)).status, 404, p);
  }
});

test('migrations are safe to run twice', { skip: !app }, () => {
  const db = require('../src/db');
  assert.equal(db.migrate(), db.MIGRATIONS.length);
  assert.equal(db.schemaVersion(), db.MIGRATIONS.length);
});

// Zero data collection: the app's own code may not name any outside host, and the only
// network calls allowed in this version are the browser asking its own app for /health.
test('no telemetry: source files contain no outside addresses', () => {
  const files = [];
  const walk = (dir) => {
    for (const f of fs.readdirSync(dir, { withFileTypes: true })) {
      const p = path.join(dir, f.name);
      if (f.isDirectory()) walk(p); else if (/\.(m?js|html|css)$/.test(f.name)) files.push(p);
    }
  };
  walk(path.join(ROOT, 'src')); walk(path.join(ROOT, 'public')); files.push(path.join(ROOT, 'server.js'));
  for (const f of files) {
    const text = fs.readFileSync(f, 'utf8');
    const hosts = (text.match(/\b(?:https?:)?\/\/[a-z0-9.-]+\.[a-z]{2,}/gi) || []);
    // The one exception is the built-in parts supplier, and only inside src/parts.js.
    // Those are links for staff to click; the app itself never calls them.
    const rel = path.relative(ROOT, f).split(path.sep).join('/');
    let allowed = rel === 'src/parts.js' ? hosts.filter((h) => h !== 'https://parts4cells.com') : hosts;
    // The SVG namespace is a fixed name the browser needs to draw the QR code, not an
    // address anything is sent to. It is allowed only in public/qr.js.
    if (rel === 'public/qr.js') allowed = allowed.filter((h) => h !== 'http://www.w3.org');
    assert.deepEqual(allowed, [], `${rel} names an outside address`);
    assert.doesNotMatch(rel === 'src/parts.js' ? text : '', /fetch\(|require\(|process\.|import /, 'src/parts.js must not call out, load other code or read the environment');
    assert.doesNotMatch(text, /sendBeacon|WebSocket|EventSource|XMLHttpRequest/, path.relative(ROOT, f));
  }
});

// Public text rules: plain English, no long dashes, no emojis.
test('public text has no em or en dashes and no emojis', () => {
  const files = ['README.md', 'CHANGELOG.md', 'AGENTS.md', 'docs/PRODUCT.md', 'docs/limits.md', 'docs/webhooks.md', 'docs/mcp.md', 'public/index.html', 'public/app.js', 'public/app.css', 'public/parts.js', 'public/qr.js', 'public/photos.js', 'public/signature.js', 'public/report.html', 'public/share.html', 'public/report.js', 'public/report.css', 'public/tests-media.js', 'public/tests-sensors.js', 'public/test.html', 'public/test.js', 'public/i18n.js', 'public/locales/en.js', 'public/locales/tr.js', 'docs/translations.md', 'public/tests-kit.js', 'public/tests-screen.js', 'wrangler.jsonc']
    .map((f) => path.join(ROOT, f)).filter((f) => fs.existsSync(f));
  assert.ok(files.length >= 3);
  for (const f of files) {
    const text = fs.readFileSync(f, 'utf8');
    assert.doesNotMatch(text, /[–—]/, `${path.relative(ROOT, f)} has a long dash`);
    assert.doesNotMatch(text, /\p{Extended_Pictographic}/u, `${path.relative(ROOT, f)} has an emoji`);
  }
});

test('the Deploy to Cloudflare button points at this repository and its config is complete', () => {
  const readme = fs.readFileSync(path.join(ROOT, 'README.md'), 'utf8');
  assert.ok(readme.includes('[![Deploy to Cloudflare](https://deploy.workers.cloudflare.com/button)](https://deploy.workers.cloudflare.com/?url=https://github.com/turkert/openrepair-checkup)'));
  const raw = fs.readFileSync(path.join(ROOT, 'wrangler.jsonc'), 'utf8').replace(/^\s*\/\/.*$/gm, '');
  const cfg = JSON.parse(raw);
  assert.equal(cfg.name, 'openrepair-checkup');
  assert.ok(fs.existsSync(path.join(ROOT, cfg.main)), 'the Worker entry file exists');
  assert.ok(fs.statSync(path.join(ROOT, cfg.assets.directory)).isDirectory(), 'the assets directory exists');
  const worker = fs.readFileSync(path.join(ROOT, cfg.main), 'utf8');
  const migrated = cfg.migrations.flatMap((m) => m.new_sqlite_classes || []);
  for (const b of cfg.durable_objects.bindings) {
    assert.ok(migrated.includes(b.class_name), `${b.class_name} has a SQLite migration, which the free plan needs`);
    assert.match(worker, new RegExp(`export class ${b.class_name}\\b`));
  }
  // Nothing tied to one Cloudflare account: no account id, no route, no fixed database or bucket ids.
  for (const key of ['account_id', 'routes', 'route', 'd1_databases', 'kv_namespaces', 'r2_buckets']) assert.equal(cfg[key], undefined, key);
  const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'));
  assert.equal(pkg.scripts.deploy, 'wrangler deploy');
  assert.ok(pkg.devDependencies.wrangler);
});

test('files Cloudflare serves directly get the same security headers as the app', async () => {
  const lines = fs.readFileSync(path.join(ROOT, 'public', '_headers'), 'utf8').split('\n').filter((l) => l.trim() && !l.startsWith('#'));
  assert.equal(lines.shift(), '/*');
  const listed = Object.fromEntries(lines.map((l) => { const i = l.indexOf(':'); return [l.slice(0, i).trim().toLowerCase(), l.slice(i + 1).trim()]; }));
  assert.deepEqual(Object.keys(listed).sort(), ['content-security-policy', 'referrer-policy', 'x-content-type-options', 'x-frame-options']);
  for (const p of ['/', '/index.html', '/report.html', '/label.html', '/app.js']) {
    const res = await fetch(base + p);
    assert.equal(res.status, 200, p);
    for (const [k, v] of Object.entries(listed)) assert.equal(res.headers.get(k), v, `${p} ${k}`);
  }
});
