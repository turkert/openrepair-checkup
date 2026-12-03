// The whole app as one handler: (Request) -> Response.
// server.js (Node.js) and src/worker.mjs (Cloudflare) are thin wrappers around it.
const { handleApi } = require('./api');
const { handleMcp } = require('./mcp');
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
  else if (path === '/mcp' || /^\/mcp\/[^/]+$/.test(path)) res = await handleMcp(request, path); // assistants, with an API key
  else if (/^\/t\/[^/]+$/.test(path)) res = await serveAsset('/test.html', request); // the phone test page
  else if (/^\/r\/[^/]+$/.test(path)) res = await serveAsset('/share.html', request); // the customer's copy by share link
  else res = await serveAsset(path === '/' ? '/index.html' : path, request);

  const out = new Response(res.body, res);
  for (const [k, v] of Object.entries(SECURITY_HEADERS)) out.headers.set(k, v);
  // /mcp/<key> carries an API key in the address, so it is treated like a link page.
  const mcp = path === '/mcp' || path.startsWith('/mcp/');
  const linkPage = mcp || path.startsWith('/t/') || path.startsWith('/api/t/') || path.startsWith('/r/') || path.startsWith('/api/r/');
  if (path === '/health' || path.startsWith('/api/') || linkPage) out.headers.set('Cache-Control', 'no-store');
  // The phone test link and the report share link carry their code in the address, so it is
  // never sent on as a referrer.
  if (linkPage) out.headers.set('Referrer-Policy', 'no-referrer');
  // A shared report is private: search engines must never list it.
  if (mcp || path.startsWith('/r/') || path.startsWith('/api/r/') || path === '/share.html') out.headers.set('X-Robots-Tag', 'noindex, nofollow, noarchive');
  return out;
}

module.exports = { handle };
