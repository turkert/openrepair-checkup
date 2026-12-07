// repaircheckup.com: serves the website from the site/ folder of the public
// turkert/openrepair-checkup repository (main branch), cached at the edge for 5 minutes.
// No cookies, no analytics, no logging of visitors.
//
// Deployed as the Worker "repaircheckup-site" on the project owner's Cloudflare account,
// with repaircheckup.com and www.repaircheckup.com as its custom domains. A push to main
// that changes site/ is live within about 5 minutes; nothing else needs deploying.
// This file is kept here so anyone can read exactly what the website runs.
const ORIGIN = 'https://raw.githubusercontent.com/turkert/openrepair-checkup/main/site';
const TYPES = { html: 'text/html; charset=utf-8', css: 'text/css; charset=utf-8', js: 'text/javascript; charset=utf-8', svg: 'image/svg+xml', webp: 'image/webp', png: 'image/png', jpg: 'image/jpeg', xml: 'application/xml; charset=utf-8', txt: 'text/plain; charset=utf-8', ico: 'image/x-icon' };
const HEADERS = { 'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'strict-origin-when-cross-origin', 'X-Frame-Options': 'DENY', 'Content-Security-Policy': "default-src 'self'; img-src 'self' data:; style-src 'self' 'unsafe-inline'; script-src 'none'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'", 'Strict-Transport-Security': 'max-age=31536000' };
async function get(path) {
  return fetch(ORIGIN + path, { cf: { cacheTtl: 300, cacheEverything: true } });
}
export default {
  async fetch(request) {
    const url = new URL(request.url);
    if (url.hostname.startsWith('www.') || url.protocol === 'http:') return Response.redirect('https://repaircheckup.com' + url.pathname + url.search, 301);
    if (!['GET', 'HEAD'].includes(request.method)) return new Response('Method not allowed', { status: 405 });
    let path = decodeURIComponent(url.pathname);
    if (path.includes('..') || path.includes('//') || /\/(build\.py|CNAME)$/.test(path)) return notFound();
    if (path.endsWith('/')) path += 'index.html';
    let ext = (path.split('/').pop().split('.')[1] || '').toLowerCase();
    if (!ext) return Response.redirect('https://repaircheckup.com' + url.pathname + '/', 301);
    if (!TYPES[ext]) return notFound();
    const res = await get(path);
    if (!res.ok) return notFound();
    return out(res.body, 200, ext);
  },
};
async function notFound() {
  const res = await get('/404.html');
  return out(res.ok ? res.body : 'Page not found', 404, 'html');
}
function out(body, status, ext) {
  const h = new Headers(HEADERS);
  h.set('Content-Type', TYPES[ext]);
  h.set('Cache-Control', ext === 'html' || ext === 'xml' || ext === 'txt' ? 'public, max-age=300' : 'public, max-age=86400');
  return new Response(body, { status, headers: h });
}
