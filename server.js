#!/usr/bin/env node
// OpenRepair Checkup on Node.js. Start with: npm start
// For the one click Cloudflare version see src/worker.mjs and wrangler.jsonc.
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const { setDriver } = require('./src/db');
const { nodeDriver } = require('./src/drivers/node');

const DATA_DIR = process.env.DATA_DIR || path.join(__dirname, 'data');
setDriver(nodeDriver(process.env.DB_FILE || path.join(DATA_DIR, 'openrepair-checkup.db')));
// Photo bytes go to a second SQLite file, like the monthly Media objects on Cloudflare.
require('./src/media').setStore(require('./src/drivers/node-media').nodeMediaStore(path.join(DATA_DIR, 'openrepair-checkup-photos.db')));
// Webhook messages and sends to OpenRepairPOS tickets go out on a timer here (a Durable
// Object alarm on Cloudflare). One timer each, set for the earliest one that is due.
function timerWaker(run) {
  let timer = null; let due = Infinity;
  return (at) => {
    if (timer && due <= at) return;
    clearTimeout(timer);
    due = at;
    timer = setTimeout(() => { timer = null; due = Infinity; run(); }, Math.min(Math.max(0, at - Date.now()), 2 ** 31 - 1));
    timer.unref();
  };
}
const webhooks = require('./src/webhooks');
webhooks.setWaker(timerWaker(() => webhooks.deliverDue()));
const pos = require('./src/openrepairpos');
pos.setWaker(timerWaker(() => pos.deliverDue()));
require('./src/services').startup(); // migrations, then the parts module check

const { handle } = require('./src/app');

const PUBLIC = path.join(__dirname, 'public');
const TYPES = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.png': 'image/png', '.svg': 'image/svg+xml', '.ico': 'image/x-icon', '.json': 'application/json',
  '.webmanifest': 'application/manifest+json',
};
const notFound = () => new Response('Not found', { status: 404 });

async function serveAsset(pathname) {
  let decoded;
  try { decoded = decodeURIComponent(pathname); } catch { return new Response('Bad request', { status: 400 }); }
  const file = path.join(PUBLIC, path.normalize(decoded));
  if (!file.startsWith(PUBLIC + path.sep)) return notFound(); // never serve outside public/
  if (path.basename(file).startsWith('_')) return notFound(); // Cloudflare config files such as _headers
  try {
    const data = await fs.promises.readFile(file);
    return new Response(data, { headers: { 'Content-Type': TYPES[path.extname(file)] || 'application/octet-stream', 'Cache-Control': 'no-cache' } });
  } catch { return notFound(); }
}

// Behind a reverse proxy set TRUST_PROXY=1 so the real scheme and host are used.
// Without it, forwarded headers are ignored because anyone can forge them.
const TRUST_PROXY = process.env.TRUST_PROXY === '1';
const MAX_BODY = 6 * 1024 * 1024;

// Translate Node's request and response objects to the standard Request and Response the app uses.
const server = http.createServer(async (req, res) => {
  try {
    const first = (h) => String(req.headers[h] || '').split(',')[0].trim();
    const proto = (TRUST_PROXY && first('x-forwarded-proto')) || 'http';
    const host = (TRUST_PROXY && first('x-forwarded-host')) || req.headers.host || 'localhost';
    let url;
    try { url = new URL(`${proto}://${host}${req.url}`).href; } catch { res.writeHead(400); return res.end('Bad request'); }
    const chunks = []; let size = 0;
    for await (const c of req) {
      size += c.length;
      if (size > MAX_BODY) { res.writeHead(413); res.end('Request too large'); req.destroy(); return; }
      chunks.push(c);
    }
    const body = chunks.length && !['GET', 'HEAD'].includes(req.method) ? Buffer.concat(chunks) : undefined;
    const headers = new Headers();
    for (const [k, v] of Object.entries(req.headers)) headers.set(k, Array.isArray(v) ? v.join(', ') : v);
    const ip = (TRUST_PROXY && first('x-forwarded-for')) || req.socket.remoteAddress || '';
    const response = await handle(new Request(url, { method: req.method, headers, body }), serveAsset, ip);
    res.writeHead(response.status, Object.fromEntries(response.headers));
    res.end(Buffer.from(await response.arrayBuffer()));
  } catch (e) {
    console.error(e);
    if (!res.headersSent) res.writeHead(500);
    res.end('Server error');
  }
});

const PORT = Number(process.env.PORT || 3000);
if (require.main === module) {
  server.listen(PORT, process.env.HOST || '0.0.0.0', () => {
    console.log(`OpenRepair Checkup running at http://localhost:${PORT}`);
  });
  // The keep-photos rule: 5 minutes after start, then every 12 hours (a Cron Trigger does
  // this on Cloudflare). unref() lets the process end normally.
  const retention = () => require('./src/retention').run({ by: 'schedule' }).catch((e) => console.error(e));
  setTimeout(retention, 5 * 60 * 1000).unref();
  setInterval(retention, 12 * 60 * 60 * 1000).unref();
}
module.exports = server;
