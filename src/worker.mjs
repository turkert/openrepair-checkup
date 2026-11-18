// OpenRepair Checkup on Cloudflare (the one click "Deploy to Cloudflare" version).
// Files in public/ are served by Cloudflare directly; the API and /health come here.
// All data lives in one Durable Object with built-in SQLite: one shop per deployment,
// no database to set up.
import { DurableObject } from 'cloudflare:workers';
import { setDriver } from './db.js';
import { startup } from './services.js';
import { durableDriver } from './drivers/durable.js';
import { handle } from './app.js';

export class Shop extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    setDriver(durableDriver(ctx.storage));
    startup(); // migrations, then the parts module check
  }

  fetch(request) {
    return handle(request, (pathname) => this.env.ASSETS.fetch(new URL(pathname, request.url)), request.headers.get('cf-connecting-ip') || '');
  }
}

export default {
  fetch(request, env) {
    return env.SHOP.get(env.SHOP.idFromName('shop')).fetch(request);
  },
};
