// REST API used by the web app. Framework free: takes a standard Request and returns a
// standard Response, so it runs on Node.js and on Cloudflare.
const S = require('./services');

const routes = [];
// access: 'public' for now. Roles (tech, manager, admin) arrive with logins.
const add = (method, path, access, fn) => {
  const keys = [];
  const re = new RegExp('^' + path.replace(/:(\w+)/g, (_, k) => { keys.push(k); return '([^/]+)'; }) + '$');
  routes.push({ method, re, keys, access, fn });
};

add('GET', '/status', 'public', () => ({ name: 'OpenRepair Checkup', version: S.version }));

// Parts links. Staff only once logins exist. The server builds the link from the model and
// a category key; no other parameter is read.
add('GET', '/parts/categories', 'public', () => S.partCategories());
add('GET', '/parts/link', 'public', ({ query }) => S.partLink(query.get('model'), query.get('category')));

const json = (body, status = 200) => Response.json(body, { status });

async function handleApi(request, path) {
  try {
    let pathFound = false;
    for (const r of routes) {
      const m = r.re.exec(path);
      if (!m) continue;
      pathFound = true;
      if (r.method !== request.method) continue;
      if (r.access !== 'public') throw new S.AppError('Sign in first', 401);
      const params = {};
      r.keys.forEach((k, i) => { params[k] = decodeURIComponent(m[i + 1]); });
      let body = {};
      if (!['GET', 'HEAD'].includes(request.method)) {
        try { body = await request.json(); } catch { throw new S.AppError('The request body must be JSON'); }
      }
      return json(await r.fn({ params, body, request, query: new URL(request.url).searchParams }));
    }
    throw pathFound ? new S.AppError('Method not allowed', 405) : new S.AppError('Not found', 404);
  } catch (e) {
    if (e instanceof S.AppError) return json({ error: e.message }, e.status);
    console.error(e);
    return json({ error: 'Something went wrong' }, 500); // never leak SQL or stack traces
  }
}

module.exports = { handleApi };
