// The whole app as one handler: (Request) -> Response.
// server.js (Node.js) and src/worker.mjs (Cloudflare) are thin wrappers around it.
const { handleApi } = require('./api');
const S = require('./services');

const SECURITY_HEADERS = {
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'same-origin',
  'X-Frame-Options': 'SAMEORIGIN',
  // Only our own scripts may run. This blocks injected <script> tags and inline event handlers.
  'Content-Security-Policy': "default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' data: blob:; media-src 'self' blob:; connect-src 'self'; frame-ancestors 'self'; base-uri 'none'; form-action 'self'; object-src 'none'",
};

// serveAsset(pathname, request) returns a Response for a file in public/.
// ip is the caller's network address, used only to slow down password guessing.
async function handle(request, serveAsset, ip = '') {
  const path = new URL(request.url).pathname;

  let res;
  if (path === '/health') {
    let partsScript = '';
    try {
      const asset = await serveAsset('/parts.js', request);
      if (asset.ok) partsScript = await asset.text();
    } catch { /* reported by the health check as missing */ }
    const h = S.health(partsScript);
    res = Response.json(h, { status: h.ok ? 200 : 503 });
  } else if (path.startsWith('/api/')) res = await handleApi(request, path.slice(4), ip);
  else res = await serveAsset(path === '/' ? '/index.html' : path, request);

  const out = new Response(res.body, res);
  for (const [k, v] of Object.entries(SECURITY_HEADERS)) out.headers.set(k, v);
  if (path === '/health' || path.startsWith('/api/')) out.headers.set('Cache-Control', 'no-store');
  return out;
}

module.exports = { handle };
