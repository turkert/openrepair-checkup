// OpenRepair Checkup on Cloudflare (the one click "Deploy to Cloudflare" version).
// Files in public/ are served by Cloudflare directly; the API and /health come here.
// All data lives in one Durable Object with built-in SQLite: one shop per deployment,
// no database to set up. Photo bytes go to a second class, Media, one object per month.
import { DurableObject } from 'cloudflare:workers';
import { setDriver } from './db.js';
import { setStore } from './media.js';
import { startup } from './services.js';
import { run as runRetention } from './retention.js';
import { setWaker, deliverDue } from './webhooks.js';
import { setWaker as setPosWaker, deliverDue as deliverPos } from './openrepairpos.js';
import { durableDriver } from './drivers/durable.js';
import { durableMediaStore, mediaTable } from './drivers/durable-media.js';
import { handle } from './app.js';

export class Shop extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    setDriver(durableDriver(ctx.storage));
    setStore(durableMediaStore(env.MEDIA));
    // Webhook messages and sends to OpenRepairPOS tickets go out when this object's alarm
    // rings. An alarm that already rang (cur in the past) counts as none, so a new one is
    // always set.
    const wake = (at) => {
      ctx.storage.getAlarm().then((cur) => {
        if (cur === null || cur > at || cur <= Date.now()) return ctx.storage.setAlarm(Math.max(at, Date.now()));
      }).catch((e) => console.error('alarm not set:', e.message));
    };
    setWaker(wake);
    setPosWaker(wake);
    startup(); // migrations, the parts module check, then waiting webhook messages
  }

  // The daily keep-photos rule, called by the Cron Trigger below.
  retention() { return runRetention({ by: 'schedule' }); }

  // Daily jobs: the keep-photos rule, then anything still waiting to be sent.
  async daily() {
    const out = await this.retention();
    await deliverDue();
    await deliverPos();
    return out;
  }

  // Sends what is due; each deliverDue() sets the next alarm itself.
  async alarm() {
    await deliverDue();
    await deliverPos();
  }

  fetch(request) {
    return handle(request, (pathname) => this.env.ASSETS.fetch(new URL(pathname, request.url)), request.headers.get('cf-connecting-ip') || '');
  }
}

// Photo bytes for one month. Only the Shop object above calls it.
export class Media extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    this.table = mediaTable(ctx.storage.sql);
  }

  put(key, data) { this.table.put(key, data); }
  read(key) { return this.table.read(key); }
  remove(key) { this.table.remove(key); }
}

export default {
  fetch(request, env) {
    return env.SHOP.get(env.SHOP.idFromName('shop')).fetch(request);
  },
  // Cron Trigger (wrangler.jsonc "triggers"): once a day, runs the shop's keep-photos rule
  // and sends any webhook message still waiting.
  async scheduled(event, env, ctx) {
    ctx.waitUntil(env.SHOP.get(env.SHOP.idFromName('shop')).daily());
  },
};
