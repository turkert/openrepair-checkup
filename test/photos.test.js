// Condition photos, damage marks, and the camera test photo the customer may choose to send.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const { start, call, login, ownerCookie } = require('./helpers');
const { cleanJpeg } = require('../src/media');

const ctx = start('photos');
let base; let owner; let tech; let phone;
const uniq = `${Date.now().toString(36)}${Math.floor(Math.random() * 1e6).toString(36)}`;
const ROOT = path.join(__dirname, '..');

const as = (cookie) => (method, p, body) => call(base, method, p, body, { cookie });
const ok = async (r) => { const res = await r; assert.equal(res.status, 200, JSON.stringify(res.body)); return res.body; };
const refused = async (r, status, msg) => {
  const res = await r;
  assert.equal(res.status, status, JSON.stringify(res.body));
  if (msg) assert.match(res.body.error, msg);
  return res.body;
};

// A real 40 by 30 JPEG, and the same picture with an EXIF block and a comment added, as a
// phone camera would write them.
const PLAIN = Buffer.from('/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDABALDA4MChAODQ4SERATGCgaGBYWGDEjJR0oOjM9PDkzODdASFxOQERXRTc4UG1RV19iZ2hnPk1xeXBkeFxlZ2P/2wBDARESEhgVGC8aGi9jQjhCY2NjY2NjY2NjY2NjY2NjY2NjY2NjY2NjY2NjY2NjY2NjY2NjY2NjY2NjY2NjY2NjY2P/wAARCAAeACgDASIAAhEBAxEB/8QAHwAAAQUBAQEBAQEAAAAAAAAAAAECAwQFBgcICQoL/8QAtRAAAgEDAwIEAwUFBAQAAAF9AQIDAAQRBRIhMUEGE1FhByJxFDKBkaEII0KxwRVS0fAkM2JyggkKFhcYGRolJicoKSo0NTY3ODk6Q0RFRkdISUpTVFVWV1hZWmNkZWZnaGlqc3R1dnd4eXqDhIWGh4iJipKTlJWWl5iZmqKjpKWmp6ipqrKztLW2t7i5usLDxMXGx8jJytLT1NXW19jZ2uHi4+Tl5ufo6erx8vP09fb3+Pn6/8QAHwEAAwEBAQEBAQEBAQAAAAAAAAECAwQFBgcICQoL/8QAtREAAgECBAQDBAcFBAQAAQJ3AAECAxEEBSExBhJBUQdhcRMiMoEIFEKRobHBCSMzUvAVYnLRChYkNOEl8RcYGRomJygpKjU2Nzg5OkNERUZHSElKU1RVVldYWVpjZGVmZ2hpanN0dXZ3eHl6goOEhYaHiImKkpOUlZaXmJmaoqOkpaanqKmqsrO0tba3uLm6wsPExcbHyMnK0tPU1dbX2Nna4uPk5ebn6Onq8vP09fb3+Pn6/9oADAMBAAIRAxEAPwDHooorhPqAooooAKKKKACiiigAooooAKKKKAP/2Q==', 'base64');
const segment = (marker, text) => { const body = Buffer.from(text, 'latin1'); const len = body.length + 2; return Buffer.concat([Buffer.from([0xff, marker, len >> 8, len & 0xff]), body]); };
const WITH_META = Buffer.concat([PLAIN.subarray(0, 20), segment(0xe1, 'Exif\0\0SECRET-GPS-48.8566,2.3522'), segment(0xfe, 'SECRET-COMMENT'), PLAIN.subarray(20)]);

async function sendPhoto(p, bytes, opts = {}) {
  const headers = { 'Content-Type': opts.type || 'image/jpeg', ...(opts.headers || {}) };
  if (opts.cookie) headers.Cookie = opts.cookie;
  const res = await fetch(base + p, { method: 'POST', headers, body: bytes });
  let body = null; try { body = await res.json(); } catch { /* none */ }
  return { status: res.status, body, res };
}
const getImage = (p, cookie) => fetch(base + p, { headers: cookie ? { Cookie: cookie } : {} });

test.before(async () => {
  await ctx.before(); base = ctx.base;
  owner = await ownerCookie(base);
  const email = `tech-${uniq}@shop.test`;
  await ok(as(owner)('POST', '/api/users', { name: 'Pat Photo', email, password: 'tech password 1', role: 'tech' }));
  tech = await login(base, email, 'tech password 1');
  phone = (await ok(as(owner)('GET', '/api/templates'))).find((t) => t.name === 'Phone' && t.device_type === 'phone');
});
test.after(() => ctx.after());

const newCheckup = () => ok(as(tech)('POST', '/api/checkups', { template_id: phone.id, brand: 'Apple', model: `iPhone 12 ${uniq}` }));

test('the JPEG check keeps the picture, drops metadata and refuses anything else', () => {
  const clean = cleanJpeg(WITH_META);
  assert.ok(clean);
  assert.equal(clean.width, 40);
  assert.equal(clean.height, 30);
  assert.ok(!Buffer.from(clean.bytes).includes('SECRET'), 'EXIF and comments are removed');
  assert.deepEqual(Buffer.from(clean.bytes), PLAIN, 'the picture itself is unchanged');
  assert.deepEqual(Buffer.from(cleanJpeg(PLAIN).bytes), PLAIN);
  const png = Buffer.from('89504e470d0a1a0a0000000d49484452', 'hex');
  for (const bad of [Buffer.alloc(0), png, PLAIN.subarray(0, 300), Buffer.concat([PLAIN.subarray(0, 2), Buffer.from([0xff, 0xd9])]), Buffer.from('<svg></svg>')]) {
    assert.equal(cleanJpeg(bad), null);
  }
  // A size beyond 4096 pixels is refused.
  const big = Buffer.from(PLAIN);
  const sof = big.indexOf(Buffer.from([0xff, 0xc0]));
  big.writeUInt16BE(5000, sof + 7);
  assert.equal(cleanJpeg(big), null);
});

test('staff adds a photo; it is stored without metadata and served only to signed in staff', async () => {
  const c = await newCheckup();
  const r = await sendPhoto(`/api/checkups/${c.id}/photos/front`, WITH_META, { cookie: tech });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  const p = r.body;
  assert.deepEqual({ slot: p.slot, source: p.source, width: p.width, height: p.height, by: p.created_by }, { slot: 'front', source: 'staff', width: 40, height: 30, by: 'Pat Photo' });
  assert.equal(p.bytes, PLAIN.length);
  assert.equal(p.blob_key, undefined, 'where the bytes live is never shown');
  const list = await ok(as(tech)('GET', `/api/checkups/${c.id}/photos`));
  assert.deepEqual(list.map((x) => x.id), [p.id]);
  const full = await ok(as(tech)('GET', `/api/checkups/${c.id}`));
  assert.deepEqual(full.photos.map((x) => x.id), [p.id]);
  assert.deepEqual(full.damage_marks, []);

  const img = await getImage(`/api/checkups/${c.id}/photos/${p.id}/image`, tech);
  assert.equal(img.status, 200);
  assert.equal(img.headers.get('content-type'), 'image/jpeg');
  assert.equal(img.headers.get('cache-control'), 'no-store');
  assert.equal(img.headers.get('x-content-type-options'), 'nosniff');
  assert.deepEqual(Buffer.from(await img.arrayBuffer()), PLAIN);

  assert.equal((await getImage(`/api/checkups/${c.id}/photos/${p.id}/image`)).status, 401);
  assert.equal((await sendPhoto(`/api/checkups/${c.id}/photos/back`, PLAIN)).status, 401);
  // A photo is found only through its own checkup.
  const other = await newCheckup();
  assert.equal((await getImage(`/api/checkups/${other.id}/photos/${p.id}/image`, tech)).status, 404);
  await refused(as(tech)('DELETE', `/api/checkups/${other.id}/photos/${p.id}`), 404);
});

test('bad photo uploads are refused with a plain message', async () => {
  const c = await newCheckup();
  const at = (slot) => `/api/checkups/${c.id}/photos/${slot}`;
  await refused(sendPhoto(at('front'), PLAIN, { cookie: tech, type: 'image/png' }), 415, /image\/jpeg/);
  await refused(sendPhoto(at('front'), Buffer.from('not a picture'), { cookie: tech }), 400, /JPEG/);
  await refused(sendPhoto(at('front'), Buffer.alloc(0), { cookie: tech }), 400);
  await refused(sendPhoto(at('front'), Buffer.concat([PLAIN, Buffer.alloc(1000001)]), { cookie: tech }), 413, /1 MB/);
  await refused(sendPhoto(at('selfie'), PLAIN, { cookie: tech }), 400, /slot/);
  await refused(sendPhoto(at('test:front_camera'), PLAIN, { cookie: tech }), 400, /slot/);
  await refused(sendPhoto('/api/checkups/999999/photos/front', PLAIN, { cookie: tech }), 404);
  await refused(sendPhoto(at('front'), PLAIN, { cookie: tech, headers: { Origin: 'https://other.example' } }), 403, /Cross-site/);
  assert.deepEqual(await ok(as(tech)('GET', `/api/checkups/${c.id}/photos`)), [], 'nothing was stored');
});

test('photos can be deleted while open, and a completed checkup takes no photo changes', async () => {
  const c = await newCheckup();
  const a = (await sendPhoto(`/api/checkups/${c.id}/photos/back`, PLAIN, { cookie: tech })).body;
  const b = (await sendPhoto(`/api/checkups/${c.id}/photos/damage`, PLAIN, { cookie: tech })).body;
  await ok(as(tech)('DELETE', `/api/checkups/${c.id}/photos/${a.id}`));
  assert.equal((await getImage(`/api/checkups/${c.id}/photos/${a.id}/image`, tech)).status, 404);
  for (const i of c.items) if (i.required) await ok(as(tech)('PUT', `/api/checkups/${c.id}/results/${i.key}`, { outcome: 'not_tested' }));
  await ok(as(tech)('POST', `/api/checkups/${c.id}/complete`, {}));
  await refused(sendPhoto(`/api/checkups/${c.id}/photos/front`, PLAIN, { cookie: tech }), 409, /completed/);
  await refused(as(tech)('DELETE', `/api/checkups/${c.id}/photos/${b.id}`), 409, /completed/);
  await refused(as(tech)('PUT', `/api/checkups/${c.id}/marks`, { marks: [] }), 409, /completed/);
  assert.equal((await getImage(`/api/checkups/${c.id}/photos/${b.id}/image`, tech)).status, 200, 'photos stay readable');
});

test('a checkup holds up to 24 photos', async () => {
  const c = await newCheckup();
  for (let i = 0; i < 24; i++) assert.equal((await sendPhoto(`/api/checkups/${c.id}/photos/other`, PLAIN, { cookie: tech })).status, 200);
  await refused(sendPhoto(`/api/checkups/${c.id}/photos/other`, PLAIN, { cookie: tech }), 409, /up to 24/);
});

test('damage marks are points on the front or back outline, checked field by field', async () => {
  const c = await newCheckup();
  const put = (body) => as(tech)('PUT', `/api/checkups/${c.id}/marks`, body);
  const saved = await ok(put({ marks: [{ side: 'front', x: 0.51234, y: 0.2, kind: 'crack', note: '  top left\ncorner ' }, { side: 'back', x: 0, y: 1, kind: 'dent' }] }));
  assert.deepEqual(saved.damage_marks, [{ side: 'front', x: 0.512, y: 0.2, kind: 'crack', note: 'top left corner' }, { side: 'back', x: 0, y: 1, kind: 'dent', note: '' }]);
  for (const [body, msg] of [
    [{ marks: 'x' }, /list/],
    [{ marks: [], extra: 1 }, /Unknown field/],
    [{ marks: [{ side: 'top', x: 0, y: 0, kind: 'crack' }] }, /side/],
    [{ marks: [{ side: 'front', x: 1.5, y: 0, kind: 'crack' }] }, /0 to 1/],
    [{ marks: [{ side: 'front', x: '0.5', y: 0, kind: 'crack' }] }, /0 to 1/],
    [{ marks: [{ side: 'front', x: 0, y: 0, kind: 'burn' }] }, /kind/],
    [{ marks: [{ side: 'front', x: 0, y: 0, kind: 'crack', link: 'https://other.example' }] }, /Unknown mark field/],
    [{ marks: [{ side: 'front', x: 0, y: 0, kind: 'crack', note: { a: 1 } }] }, /text/],
    [{ marks: Array.from({ length: 41 }, () => ({ side: 'front', x: 0, y: 0, kind: 'chip' })) }, /Up to 40/],
  ]) await refused(put(body), 400, msg);
  assert.equal((await ok(as(tech)('GET', `/api/checkups/${c.id}`))).damage_marks.length, 2, 'refused changes store nothing');
  assert.equal((await call(base, 'PUT', `/api/checkups/${c.id}/marks`, { marks: [] })).status, 401);
});

test('the customer\'s phone may send one photo per camera test, and nothing else', async () => {
  const c = await newCheckup();
  const s = await ok(as(tech)('POST', `/api/checkups/${c.id}/session`, {}));
  const t = new URL(s.url).pathname.split('/').pop();
  const cam = c.items.find((i) => i.web_test === 'rear_camera');
  const touch = c.items.find((i) => i.web_test === 'touch');
  const first = await sendPhoto(`/api/t/${t}/photos/${cam.key}`, WITH_META);
  assert.equal(first.status, 200, JSON.stringify(first.body));
  assert.deepEqual(first.body, { key: cam.key, saved: true, bytes: PLAIN.length });
  await ok(Promise.resolve(await sendPhoto(`/api/t/${t}/photos/${cam.key}`, PLAIN)));
  const list = await ok(as(tech)('GET', `/api/checkups/${c.id}/photos`));
  assert.equal(list.length, 1, 'a new photo from the same test replaces the old one');
  assert.deepEqual({ slot: list[0].slot, source: list[0].source, by: list[0].created_by }, { slot: `test:${cam.key}`, source: 'device', by: 'Customer phone' });
  await refused(sendPhoto(`/api/t/${t}/photos/${touch.key}`, PLAIN), 404, /camera test/);
  await refused(sendPhoto(`/api/t/${t}/photos/front`, PLAIN), 404);
  await refused(sendPhoto(`/api/t/${t}/photos/${cam.key}`, PLAIN, { type: 'text/plain' }), 415);
  await refused(sendPhoto(`/api/t/${t}/photos/${cam.key}`, PLAIN, { headers: { Origin: 'https://other.example' } }), 403);
  // The phone can never read photos back, and they are not in what the phone sees.
  const v = await ok(call(base, 'GET', `/api/t/${t}`));
  assert.doesNotMatch(JSON.stringify(v), /photo|damage/);
  assert.equal((await getImage(`/api/checkups/${c.id}/photos/${list[0].id}/image`)).status, 401);
  await ok(as(tech)('DELETE', `/api/checkups/${c.id}/session`));
  await refused(sendPhoto(`/api/t/${t}/photos/${cam.key}`, PLAIN), 410, /ended/);
});

test('photo bytes are kept out of the main database', { skip: !ctx.app }, () => {
  const db = require('../src/db');
  const cols = db.all('PRAGMA table_info(photos)').map((r) => r.name);
  assert.ok(!cols.some((n) => /data|blob$|bytes_/.test(n) && n !== 'blob_key'), cols.join(','));
  assert.ok(fs.existsSync(path.join(process.env.DATA_DIR, 'openrepair-checkup-photos.db')));
});

test('the staff screen shrinks photos before sending and draws the damage outline', () => {
  const src = fs.readFileSync(path.join(ROOT, 'public/photos.js'), 'utf8');
  assert.match(src, /const MAX_EDGE = 1280;/);
  assert.match(src, /toBlob\(resolve, 'image\/jpeg', q\)/);
  assert.match(src, /'Content-Type': 'image\/jpeg'/);
  assert.doesNotMatch(src, /innerHTML = [^;]*\$\{(?!esc\()/, 'every inserted value is escaped or built from fixed text');
  assert.doesNotMatch(src, /\sstyle=|\son[a-z]+=/i, 'no inline styles or handlers under the CSP');
  assert.doesNotMatch(src, /parts4cells|parts_link|find-part/i, 'no supplier links in the photo section');
  const html = fs.readFileSync(path.join(ROOT, 'public/index.html'), 'utf8');
  assert.ok(html.indexOf('/photos.js') > -1 && html.indexOf('/photos.js') < html.indexOf('/app.js'), 'photos.js loads before app.js');
  const app = fs.readFileSync(path.join(ROOT, 'public/app.js'), 'utf8');
  assert.match(app, /window\.OrcPhotos\.mount\(/);
});

test('wrangler config declares the Media class for photo bytes', () => {
  const w = fs.readFileSync(path.join(ROOT, 'wrangler.jsonc'), 'utf8');
  assert.match(w, /\{ "name": "MEDIA", "class_name": "Media" \}/);
  assert.match(w, /\{ "tag": "v2", "new_sqlite_classes": \["Media"\] \}/);
  assert.match(w, /\{ "tag": "v1", "new_sqlite_classes": \["Shop"\] \}/, 'the first migration tag never changes');
  const worker = fs.readFileSync(path.join(ROOT, 'src/worker.mjs'), 'utf8');
  assert.match(worker, /export class Media extends DurableObject/);
});
