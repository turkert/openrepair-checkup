// REST API used by the web app (cookie session) and by integrations
// (Authorization: Bearer orc_...). Framework free: takes a standard Request and returns a
// standard Response, so it runs on Node.js and on Cloudflare.
const S = require('./services');
const A = require('./auth');
const T = require('./templates');
const C = require('./checkups');
const D = require('./history');
const P = require('./sessions');
const F = require('./photos');
const G = require('./signatures');
const R = require('./reports');
const K = require('./pickup');
const H = require('./shares');
const E = require('./exports');
const Z = require('./retention');
const W = require('./webhooks');
const O = require('./openrepairpos');
const B = require('./branding');
const N = require('./stats');

const COOKIE = 'orc_session';
const rank = { tech: 1, manager: 2, admin: 3 };
const routes = [];
// access: 'public' | 'tech' | 'manager' | 'admin'
// opts.photo: the body is a JPEG image (Content-Type image/jpeg), handed over as c.bytes.
// opts.logo: the body is a PNG or JPEG logo, handed over as c.bytes with its type as c.type.
const add = (method, path, access, fn, opts = {}) => {
  const keys = [];
  const re = new RegExp('^' + path.replace(/:(\w+)/g, (_, k) => { keys.push(k); return '([^/]+)'; }) + '$');
  routes.push({ method, re, keys, access, fn, photo: !!opts.photo, logo: !!opts.logo });
};

// ---- public (no login)
add('GET', '/status', 'public', () => {
  const setup = A.needsSetup();
  const settings = S.getSettings();
  // staff_language is here so the sign in page is already in the shop's language.
  return { name: 'OpenRepair Checkup', version: S.version, setup_required: setup, setup_code_required: setup && !!process.env.SETUP_CODE, shop_name: settings.shop_name, staff_language: settings.staff_language };
});
// The first person to open a new copy creates the admin account. Set SETUP_CODE in the
// environment to make sure that person is you.
add('POST', '/setup', 'public', (c) => {
  if (!A.needsSetup()) throw new S.AppError('This copy is already set up', 403);
  if (process.env.SETUP_CODE && String(c.body.setup_code || '') !== process.env.SETUP_CODE) throw new S.AppError('Wrong setup code', 403);
  const patch = {};
  if (c.body.shop_name) patch.shop_name = c.body.shop_name;
  if (c.body.timezone) patch.timezone = c.body.timezone;
  // The address used for setup becomes the public address for QR codes and report links.
  if (c.origin && !/^https?:\/\/(localhost|127\.|\[::1\])/.test(c.origin)) patch.public_url = c.origin;
  const u = S.setup(() => A.saveUser({ name: c.body.name, email: c.body.email, password: c.body.password, role: 'admin' }), patch);
  c.login(u.id);
  return u;
});
// The customer's phone, through the one-time link in the QR code. The token is the only
// key; these routes show no customer details and no parts links (src/sessions.js).
add('GET', '/t/:token', 'public', (c) => P.view(c.params.token, c.userAgent));
add('POST', '/t/:token/results/:key', 'public', (c) => P.record(c.params.token, c.params.key, c.body));
add('POST', '/t/:token/finish', 'public', (c) => P.finish(c.params.token));
// Only a camera test's photo, and only when the customer chose to send it.
add('POST', '/t/:token/photos/:key', 'public', (c) => P.photo(c.params.token, c.params.key, c.bytes), { photo: true });
// The customer's copy of a report, through a private share link made by staff. The code is
// the only key; a wrong, ended or revoked code is always the same 404 (src/shares.js).
add('GET', '/r/:code', 'public', (c) => H.view(c.params.code));
add('GET', '/r/:code/photos/:pid', 'public', (c) => H.photo(c.params.code, c.params.pid));
add('POST', '/login', 'public', (c) => { const u = A.login(c.body.email, c.body.password, c.ip); c.login(u.id); return u; });

// ---- signed in
add('POST', '/logout', 'tech', (c) => { if (c.user.id) A.endSessions(c.user.id); c.logout(); return { ok: true }; });
add('GET', '/me', 'tech', (c) => c.user);
add('PUT', '/me/password', 'tech', (c) => {
  if (!c.user.id) throw new S.AppError('An API key has no password', 400);
  const u = A.changeOwnPassword(c.user.id, c.body.current_password, c.body.new_password);
  c.login(u.id); // every other session of this user is now signed out
  return u;
});

add('GET', '/settings', 'tech', () => S.getSettings());
add('PUT', '/settings', 'admin', (c) => S.updateSettings(c.body));
add('GET', '/settings/logo', 'tech', () => B.logoInfo());
add('PUT', '/settings/logo', 'admin', (c) => B.setLogo(c.bytes, c.type, who(c)), { logo: true });
add('DELETE', '/settings/logo', 'admin', () => B.removeLogo());

add('GET', '/users', 'manager', () => A.listUsers());
add('POST', '/users', 'admin', (c) => A.saveUser(c.body));
add('PUT', '/users/:id', 'admin', (c) => { const u = A.saveUser(c.body, c.id); if (c.user.id === c.id) c.login(c.id); return u; });
add('GET', '/api-keys', 'admin', () => A.listApiKeys());
add('POST', '/api-keys', 'admin', (c) => A.createApiKey(c.body.name));
add('DELETE', '/api-keys/:id', 'admin', (c) => A.deleteApiKey(c.id));

// Test templates. Everyone signed in can read them; a manager or an API key can change
// them. Saving new items makes a new version; old versions stay readable.
const who = (c) => c.user.name || '';
add('GET', '/templates/catalog', 'tech', () => T.catalog());
add('GET', '/templates', 'tech', (c) => T.list({ includeInactive: c.query.get('active') !== '1' }));
add('POST', '/templates', 'manager', (c) => T.create(c.body, who(c)));
// Starter templates for a tablet, a watch and a laptop (and the phone one again), and
// template files. An import adds new templates, switched off, and never changes one here.
add('GET', '/templates/starters', 'tech', () => T.starters());
add('POST', '/templates/starters/:key', 'manager', (c) => T.addStarter(c.params.key, who(c)));
add('GET', '/templates/export', 'tech', (c) => T.exportFile(c.query.get('id'), S.version));
add('POST', '/templates/import', 'manager', (c) => T.importFile(c.body, who(c)));
add('GET', '/templates/:id', 'tech', (c) => T.get(c.id, c.query.get('version')));
add('PUT', '/templates/:id', 'manager', (c) => T.update(c.id, c.body, who(c)));
add('GET', '/templates/:id/versions', 'tech', (c) => T.versions(c.id));
add('POST', '/templates/:id/copy', 'manager', (c) => T.copy(c.id, who(c)));

// Checkups. Every signed in staff member can run them. The item key and the checkup id
// come from the route, never from the body.
const LIST_QUERY = ['q', 'status', 'stage', 'signed', 'failed', 'from', 'to', 'limit'];
add('GET', '/checkups', 'tech', (c) => C.list(Object.fromEntries(LIST_QUERY.map((k) => [k, c.query.get(k) || '']))));
// Device history: every checkup of one IMEI or serial number (src/history.js).
add('GET', '/devices/history', 'tech', (c) => D.device(c.query.get('imei_serial')));
add('POST', '/checkups', 'tech', (c) => C.start(c.body, who(c)));
add('GET', '/checkups/:id', 'tech', (c) => C.get(c.id));
add('PUT', '/checkups/:id', 'tech', (c) => C.updateDevice(c.id, c.body));
add('PUT', '/checkups/:id/results/:key', 'tech', (c) => C.setResult(c.id, c.params.key, c.body, who(c), 'staff'));
add('POST', '/checkups/:id/complete', 'tech', (c) => C.complete(c.id, who(c)));
add('POST', '/checkups/:id/reopen', 'tech', (c) => C.reopen(c.id, who(c)));
// The customer signs on the staff device at the counter. Signing locks the checkup; after
// that, corrections go in the audit log as notes.
add('POST', '/checkups/:id/signature', 'tech', (c) => G.sign(c.id, c.body, who(c)));
add('GET', '/checkups/:id/signature', 'tech', (c) => G.get(c.id));
add('GET', '/checkups/:id/audit', 'tech', (c) => C.auditLog(c.id));
add('POST', '/checkups/:id/notes', 'tech', (c) => G.addNote(c.id, c.body, who(c)));
// The body may ask for a remote self-test link: { remote: true, hours } (src/sessions.js).
add('POST', '/checkups/:id/session', 'tech', (c) => P.start(c.id, who(c), c.origin, c.body));
add('GET', '/checkups/:id/session', 'tech', (c) => P.status(c.id));
add('DELETE', '/checkups/:id/session', 'tech', (c) => P.stop(c.id));
add('GET', '/checkups/:id/parts-needed', 'tech', (c) => C.partsNeeded(c.id));
// The report of a completed checkup, for staff. The intake report includes the parts needed
// panel, which the report page shows on screen only and hides when printed. The before and
// after report of a pickup checkup has no supplier links.
add('GET', '/checkups/:id/report', 'tech', (c) => R.report(c.id, c.origin));
add('GET', '/checkups/:id/label', 'tech', (c) => B.label(c.id, c.origin));
// Private share links for the customer's copy of a completed checkup's report. The link is
// shown once when made; staff can list and revoke links.
add('POST', '/checkups/:id/shares', 'tech', (c) => H.create(c.id, c.body, who(c), c.origin));
add('GET', '/checkups/:id/shares', 'tech', (c) => H.list(c.id));
add('DELETE', '/checkups/:id/shares/:sid', 'tech', (c) => H.revoke(c.id, Number(c.params.sid), who(c)));
// Pickup: started from a signed intake checkup; the before and after comparison; the staff
// explanation for an item that passed at drop-off and does not pass now.
add('POST', '/checkups/:id/pickup', 'tech', (c) => K.start(c.id, who(c)));
add('GET', '/checkups/:id/compare', 'tech', (c) => K.compare(c.id));
add('PUT', '/checkups/:id/explanations/:key', 'tech', (c) => K.explain(c.id, c.params.key, c.body, who(c)));
// Condition photos and damage marks. A photo is sent as the raw JPEG body; the slot comes
// from the route.
add('GET', '/checkups/:id/photos', 'tech', (c) => F.list(c.id));
add('POST', '/checkups/:id/photos/:slot', 'tech', (c) => F.add(c.id, c.params.slot, c.bytes, who(c)), { photo: true });
add('GET', '/checkups/:id/photos/:pid/image', 'tech', (c) => F.image(c.id, Number(c.params.pid)));
add('DELETE', '/checkups/:id/photos/:pid', 'tech', (c) => F.remove(c.id, Number(c.params.pid)));
add('PUT', '/checkups/:id/marks', 'tech', (c) => F.setMarks(c.id, c.body));

// Data export for managers and API keys: JSON, CSV and the photos as a ZIP, in pages
// (X-Next-After-Id). The keep-photos rule: its state, and an admin can run it now.
add('GET', '/export/checkups.json', 'manager', (c) => E.json(c.query, who(c)));
add('GET', '/export/checkups.csv', 'manager', (c) => E.csv(c.query));
add('GET', '/export/photos.zip', 'manager', (c) => E.photos(c.query));
// Reports and statistics for managers: fail rates by test and model, per technician and per
// day (src/stats.js). Days in the shop time zone; no customer details, no parts links.
const STATS_QUERY = ['from', 'to', 'stage'];
const statsQuery = (c) => Object.fromEntries(STATS_QUERY.filter((k) => c.query.get(k)).map((k) => [k, c.query.get(k)]));
add('GET', '/stats', 'manager', (c) => N.report(statsQuery(c)));
add('GET', '/stats.csv', 'manager', (c) => N.csv(statsQuery(c)));
add('GET', '/retention', 'manager', () => Z.status());
add('POST', '/retention/run', 'admin', (c) => Z.run({ by: who(c) || 'API key' }));

// Webhooks: the shop's outgoing connector, admin only. The signing secret is shown once,
// when a webhook is made or its secret replaced. The delivery log keeps every attempt.
add('GET', '/webhooks/events', 'admin', () => W.events());
add('GET', '/webhooks', 'admin', () => W.list());
add('POST', '/webhooks', 'admin', (c) => W.create(c.body, who(c)));
add('GET', '/webhooks/:id', 'admin', (c) => W.get(c.id));
add('PUT', '/webhooks/:id', 'admin', (c) => W.update(c.id, c.body));
add('DELETE', '/webhooks/:id', 'admin', (c) => W.remove(c.id));
add('POST', '/webhooks/:id/secret', 'admin', (c) => W.rotateSecret(c.id));
add('POST', '/webhooks/:id/test', 'admin', (c) => W.test(c.id));
add('GET', '/webhooks/:id/deliveries', 'admin', (c) => W.deliveries(c.id, { limit: c.query.get('limit') }));
add('GET', '/webhooks/:id/deliveries/:did', 'admin', (c) => W.delivery(c.id, Number(c.params.did)));
add('POST', '/webhooks/:id/deliveries/:did/redeliver', 'admin', (c) => W.redeliver(c.id, Number(c.params.did)));

// The OpenRepairPOS link: an admin sets the address and API key; staff see the sends for a
// checkup and can send a completed one to its ticket. The API key is never sent back.
add('GET', '/openrepairpos', 'admin', () => O.config());
add('PUT', '/openrepairpos', 'admin', (c) => O.save(c.body, who(c)));
add('DELETE', '/openrepairpos', 'admin', () => O.remove());
add('POST', '/openrepairpos/check', 'admin', () => O.check());
add('GET', '/openrepairpos/log', 'admin', (c) => O.log({ limit: c.query.get('limit') }));
add('GET', '/checkups/:id/openrepairpos', 'tech', (c) => O.forCheckup(c.id));
add('POST', '/checkups/:id/openrepairpos', 'tech', (c) => O.sendNow(c.id, who(c)));

// Parts links, for staff. The server builds the link from the model and a category key;
// no other parameter is read.
add('GET', '/parts/categories', 'tech', () => S.partCategories());
add('GET', '/parts/link', 'tech', (c) => S.partLink(c.query.get('model'), c.query.get('category')));

// ---- dispatcher
const json = (data, status = 200, headers = {}) => new Response(JSON.stringify(data ?? { ok: true }), { status, headers: { 'Content-Type': 'application/json', ...headers } });

// Browsers send Origin on every POST, PUT and DELETE. Older ones send Sec-Fetch-Site.
function sameOrigin(request, url) {
  const origin = request.headers.get('origin');
  if (origin) { try { return new URL(origin).host === url.host; } catch { return false; } }
  const site = request.headers.get('sec-fetch-site');
  return !site || site === 'same-origin' || site === 'none';
}
const cookieOf = (req, name) => (req.headers.get('cookie') || '').split(';').map((x) => x.trim()).find((x) => x.startsWith(name + '='))?.slice(name.length + 1);
const MAX_BODY = 5e6;
const MAX_PHOTO_BODY = 1000000;

async function handleApi(request, path, ip = '') {
  const url = new URL(request.url);
  const route = routes.find((r) => r.method === request.method && r.re.test(path));
  if (!route) {
    await request.arrayBuffer().catch(() => {});
    return routes.some((r) => r.re.test(path)) ? json({ error: 'Method not allowed' }, 405) : json({ error: 'Not found' }, 404);
  }

  const headers = {};
  const secure = url.protocol === 'https:' ? '; Secure' : '';
  let params;
  try { params = Object.fromEntries(route.keys.map((k, i) => [k, decodeURIComponent(path.match(route.re)[i + 1])])); } catch { return json({ error: 'Bad request' }, 400); }
  const c = {
    params,
    query: url.searchParams,
    body: {},
    origin: url.origin,
    ip,
    userAgent: request.headers.get('user-agent') || '',
    login: (id) => { headers['Set-Cookie'] = `${COOKIE}=${encodeURIComponent(A.makeSession(id))}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${14 * 86400}${secure}`; },
    logout: () => { headers['Set-Cookie'] = `${COOKIE}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0${secure}`; },
  };
  c.id = Number(params.id);

  try {
    if (route.photo) {
      const type = (request.headers.get('content-type') || '').split(';')[0].trim().toLowerCase();
      if (type !== 'image/jpeg') { await request.arrayBuffer().catch(() => {}); throw new S.AppError('Send the photo as image/jpeg', 415); }
      const buf = await request.arrayBuffer();
      if (buf.byteLength > MAX_PHOTO_BODY) throw new S.AppError('That photo is too large. The limit is 1 MB.', 413);
      c.bytes = new Uint8Array(buf);
    } else if (route.logo) {
      const type = (request.headers.get('content-type') || '').split(';')[0].trim().toLowerCase();
      if (!B.LOGO_TYPES.includes(type)) { await request.arrayBuffer().catch(() => {}); throw new S.AppError('Send the logo as image/png or image/jpeg', 415); }
      const buf = await request.arrayBuffer();
      if (buf.byteLength > B.LOGO_MAX) throw new S.AppError(`That logo is too large. The limit is ${B.LOGO_MAX / 1000} KB.`, 413);
      c.bytes = new Uint8Array(buf);
      c.type = type;
    } else if (!['GET', 'HEAD'].includes(request.method)) {
      const raw = await request.text();
      if (raw.length > MAX_BODY) throw new S.AppError('Request too large', 413);
      if (raw) {
        try { c.body = JSON.parse(raw); } catch { throw new S.AppError('The request body must be JSON'); }
        if (!c.body || typeof c.body !== 'object' || Array.isArray(c.body)) throw new S.AppError('The request body must be a JSON object');
      }
    }
    if (route.access !== 'public') {
      const auth = request.headers.get('authorization') || '';
      const bearer = auth.startsWith('Bearer ');
      let cookie = ''; try { cookie = decodeURIComponent(cookieOf(request, COOKIE) || ''); } catch { /* treated as signed out */ }
      c.user = bearer ? A.checkApiKey(auth.slice(7).trim()) : A.readSession(cookie);
      if (!c.user) return json({ error: 'Sign in first' }, 401);
      if (rank[c.user.role] < rank[route.access]) return json({ error: `This needs the ${route.access} role` }, 403);
      // Writes made with the cookie must come from our own pages.
      if (!bearer && request.method !== 'GET' && !sameOrigin(request, url)) return json({ error: 'Cross-site request blocked' }, 403);
    } else if (request.method !== 'GET' && !sameOrigin(request, url)) return json({ error: 'Cross-site request blocked' }, 403);
    const out = await route.fn(c);
    if (out instanceof Response) return out; // a photo
    return json(out, 200, headers);
  } catch (e) {
    const f = S.friendlyError(e);
    if (!f) { console.error(e); return json({ error: 'Something went wrong' }, 500); } // never leak SQL or stack traces
    return json({ error: f.message }, f.status || 400);
  }
}

module.exports = { handleApi };
