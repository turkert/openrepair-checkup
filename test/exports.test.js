// Data export (JSON, CSV, photos ZIP) and the keep-photos rule.
const test = require('node:test');
const assert = require('node:assert');
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const { start, call, login, ownerCookie } = require('./helpers');

const ctx = start('exports');
let base; let owner; let tech; let manager; let tpl;
const uniq = `${Date.now().toString(36)}${Math.floor(Math.random() * 1e6).toString(36)}`;
const ROOT = path.join(__dirname, '..');
const read = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8');
const app = !process.env.TEST_URL;

const as = (cookie) => (method, p, body) => call(base, method, p, body, { cookie });
const ok = async (r) => { const res = await r; assert.equal(res.status, 200, JSON.stringify(res.body)); return res.body; };
const raw = (p, cookie) => fetch(base + p, { headers: cookie ? { Cookie: cookie } : {} });
const INK = [[[0.1, 0.6], [0.2, 0.3], [0.3, 0.7], [0.4, 0.35], [0.5, 0.6]], [[0.55, 0.5], [0.65, 0.45], [0.75, 0.55], [0.85, 0.4]]];
const PLAIN = Buffer.from('/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDABALDA4MChAODQ4SERATGCgaGBYWGDEjJR0oOjM9PDkzODdASFxOQERXRTc4UG1RV19iZ2hnPk1xeXBkeFxlZ2P/2wBDARESEhgVGC8aGi9jQjhCY2NjY2NjY2NjY2NjY2NjY2NjY2NjY2NjY2NjY2NjY2NjY2NjY2NjY2NjY2NjY2NjY2P/wAARCAAeACgDASIAAhEBAxEB/8QAHwAAAQUBAQEBAQEAAAAAAAAAAAECAwQFBgcICQoL/8QAtRAAAgEDAwIEAwUFBAQAAAF9AQIDAAQRBRIhMUEGE1FhByJxFDKBkaEII0KxwRVS0fAkM2JyggkKFhcYGRolJicoKSo0NTY3ODk6Q0RFRkdISUpTVFVWV1hZWmNkZWZnaGlqc3R1dnd4eXqDhIWGh4iJipKTlJWWl5iZmqKjpKWmp6ipqrKztLW2t7i5usLDxMXGx8jJytLT1NXW19jZ2uHi4+Tl5ufo6erx8vP09fb3+Pn6/8QAHwEAAwEBAQEBAQEBAQAAAAAAAAECAwQFBgcICQoL/8QAtREAAgECBAQDBAcFBAQAAQJ3AAECAxEEBSExBhJBUQdhcRMiMoEIFEKRobHBCSMzUvAVYnLRChYkNOEl8RcYGRomJygpKjU2Nzg5OkNERUZHSElKU1RVVldYWVpjZGVmZ2hpanN0dXZ3eHl6goOEhYaHiImKkpOUlZaXmJmaoqOkpaanqKmqsrO0tba3uLm6wsPExcbHyMnK0tPU1dbX2Nna4uPk5ebn6Onq8vP09fb3+Pn6/9oADAMBAAIRAxEAPwDHooorhPqAooooAKKKKACiiigAooooAKKKKAP/2Q==', 'base64');
const key = (c, label) => c.items.find((i) => i.label === label).key;
const today = () => new Date().toISOString().slice(0, 10);

test.before(async () => {
  await ctx.before(); base = ctx.base;
  owner = await ownerCookie(base);
  for (const [role, name] of [['tech', 'Tia Export'], ['manager', 'Max Export']]) {
    const email = `${role}-${uniq}@shop.test`;
    await ok(as(owner)('POST', '/api/users', { name, email, password: `${role} password 1`, role }));
    if (role === 'tech') tech = await login(base, email, 'tech password 1'); else manager = await login(base, email, 'manager password 1');
  }
  tpl = await ok(as(owner)('POST', '/api/templates', {
    name: `Export test ${uniq}`, device_type: 'phone',
    items: [{ label: 'Loudspeaker', part_category: 'loudspeaker' }, { label: 'Wi-Fi' }],
  }));
});
test.after(async () => {
  await as(owner)('PUT', '/api/settings', { photo_retention_months: 0 });
  ctx.after();
});

async function photo(id) {
  const res = await fetch(`${base}/api/checkups/${id}/photos/front`, { method: 'POST', headers: { 'Content-Type': 'image/jpeg', Cookie: tech }, body: PLAIN });
  assert.equal(res.status, 200);
  return res.json();
}

// A signed intake checkup with a failed loudspeaker, a note that looks like a formula and a photo.
async function signed(name = 'Jo Export') {
  const c = await ok(as(tech)('POST', '/api/checkups', { template_id: tpl.id, brand: 'Apple', model: `iPhone 13 ${uniq}`, imei_serial: '490154203237518', ticket_ref: `E-${uniq}`, customer_name: name, customer_phone: '555 0142' }));
  await photo(c.id);
  await ok(as(tech)('PUT', `/api/checkups/${c.id}/results/${key(c, 'Loudspeaker')}`, { outcome: 'fail', note: '=HYPERLINK("x") no sound, "quiet"' }));
  await ok(as(tech)('PUT', `/api/checkups/${c.id}/results/${key(c, 'Wi-Fi')}`, { outcome: 'pass' }));
  await ok(as(tech)('POST', `/api/checkups/${c.id}/complete`, {}));
  await ok(as(tech)('POST', `/api/checkups/${c.id}/signature`, { signer_name: name, strokes: INK, agree: true }));
  return ok(as(tech)('GET', `/api/checkups/${c.id}`));
}

// Reads a stored ZIP: every entry's name and bytes, checking each CRC.
function unzip(buf) {
  const E = require('../src/exports');
  const out = new Map();
  let i = 0;
  while (buf.readUInt32LE(i) === 0x04034b50) {
    const crc = buf.readUInt32LE(i + 14); const size = buf.readUInt32LE(i + 18);
    const n = buf.readUInt16LE(i + 26); const extra = buf.readUInt16LE(i + 28);
    const name = buf.subarray(i + 30, i + 30 + n).toString('utf8');
    const data = buf.subarray(i + 30 + n + extra, i + 30 + n + extra + size);
    assert.equal(E.crc32(data), crc, `CRC of ${name}`);
    out.set(name, data);
    i += 30 + n + extra + size;
  }
  assert.equal(buf.readUInt32LE(buf.length - 22), 0x06054b50, 'end of central directory');
  assert.equal(buf.readUInt16LE(buf.length - 12), out.size, 'entry count');
  return out;
}

test('only managers, admins and API keys export; files come as attachments that are never cached', async () => {
  await signed();
  for (const f of ['checkups.json', 'checkups.csv', 'photos.zip']) {
    assert.equal((await raw(`/api/export/${f}`)).status, 401);
    assert.equal((await raw(`/api/export/${f}`, tech)).status, 403);
    const res = await raw(`/api/export/${f}`, manager);
    assert.equal(res.status, 200, f);
    assert.match(res.headers.get('content-disposition'), new RegExp(`^attachment; filename="openrepair-checkup-(photos-)?\\d{4}-\\d{2}-\\d{2}\\.${f.split('.')[1]}"$`));
    assert.equal(res.headers.get('cache-control'), 'no-store');
    await res.arrayBuffer();
  }
  const keyRes = await ok(as(owner)('POST', '/api/api-keys', { name: `export ${uniq}` }));
  const viaKey = await fetch(`${base}/api/export/checkups.json`, { headers: { Authorization: `Bearer ${keyRes.key}` } });
  assert.equal(viaKey.status, 200);
  await viaKey.arrayBuffer();
  assert.equal((await raw('/api/retention', tech)).status, 403);
  assert.equal((await ok(as(manager)('GET', '/api/retention'))).months, 0);
  assert.equal((await as(manager)('POST', '/api/retention/run', {})).status, 403, 'running the rule needs an admin');
});

test('bad export options are refused with a plain message', async () => {
  for (const q of ['from=2026-02-30', 'from=yesterday', 'to=2026-13-01', 'from=2026-05-02&to=2026-05-01', 'after_id=-1', 'after_id=x', 'limit=0', 'limit=501', 'limit=2.5', 'format=xml', 'model=iPhone']) {
    const res = await raw(`/api/export/checkups.json?${q}`, manager);
    assert.equal(res.status, 400, q);
    assert.ok((await res.json()).error, q);
  }
  const res = await raw('/api/export/checkups.csv?from=2026-03-01&to=2026-03-01', manager);
  assert.equal(res.status, 200, 'a single day is fine');
  await res.arrayBuffer();
});

test('the JSON export holds every part of a checkup and no supplier links', async () => {
  const c = await signed('Ann Json');
  await ok(as(tech)('POST', `/api/checkups/${c.id}/notes`, { text: 'Corner dent was already there' }));
  await ok(as(tech)('POST', `/api/checkups/${c.id}/shares`, {}));
  const res = await raw(`/api/export/checkups.json?from=${today()}&to=${today()}`, manager);
  const text = await res.text();
  assert.doesNotMatch(text, /parts4cells/i, 'no supplier text in the export');
  assert.doesNotMatch(text, /"parts_link"/);
  const d = JSON.parse(text);
  assert.equal(d.format, 'openrepair-checkup-export');
  assert.equal(d.format_version, 1);
  assert.equal(d.exported_by, 'Max Export');
  assert.ok(d.settings && d.settings.shop_name, 'settings come in the first page');
  const t = d.templates.find((x) => x.id === tpl.id);
  assert.ok(t && t.versions.length === 1 && t.versions[0].items.length === 2, 'templates with every version');
  const e = d.checkups.find((x) => x.id === c.id);
  assert.ok(e, 'the checkup is in the export');
  assert.equal(e.customer_name, 'Ann Json');
  assert.equal(e.customer_phone, '555 0142');
  assert.equal(e.items.find((i) => i.label === 'Loudspeaker').outcome, 'fail');
  assert.equal(e.photos.length, 1);
  assert.match(e.photos[0].sha256, /^[0-9a-f]{64}$/);
  assert.equal(e.photos[0].purged, false);
  assert.equal(e.signature.signer_name, 'Ann Json');
  assert.equal(e.signature.intact, true);
  assert.ok(Array.isArray(e.signature.strokes));
  assert.ok(e.audit_log.some((a) => a.action === 'note' && /Corner dent/.test(a.detail)));
  assert.equal(e.share_links.length, 1);
  assert.equal(e.share_links[0].url, undefined, 'never the share code');
  assert.ok(Array.isArray(e.explanations));
  // Nothing on a day with no checkups.
  const none = await (await raw('/api/export/checkups.json?from=2001-01-01&to=2001-01-02', manager)).json();
  assert.equal(none.checkups.length, 0);
});

test('exports come in pages with X-Next-After-Id; later pages skip the settings and templates', async () => {
  await signed(); await signed();
  const first = await raw('/api/export/checkups.json?limit=1', manager);
  const next = first.headers.get('x-next-after-id');
  assert.match(next, /^\d+$/);
  const one = await first.json();
  assert.equal(one.checkups.length, 1);
  assert.equal(String(one.next_after_id), next);
  const second = await (await raw(`/api/export/checkups.json?limit=1&after_id=${next}`, manager)).json();
  assert.equal(second.checkups.length, 1);
  assert.ok(second.checkups[0].id > Number(next));
  assert.equal(second.settings, undefined);
  assert.equal(second.templates, undefined);
  const all = await (await raw('/api/export/checkups.json?limit=500', manager)).json();
  const last = all.checkups[all.checkups.length - 1].id;
  const end = await raw(`/api/export/checkups.json?after_id=${last}`, manager);
  assert.equal(end.headers.get('x-next-after-id'), null, 'no header on the last page');
  assert.equal((await end.json()).checkups.length, 0);
});

test('the CSV has one row per item, a fixed header and formula-safe cells', async () => {
  const c = await signed('=cmd|evil');
  const res = await raw(`/api/export/checkups.csv?from=${today()}`, manager);
  assert.match(res.headers.get('content-type'), /^text\/csv/);
  const bytes = Buffer.from(await res.arrayBuffer());
  assert.deepEqual([...bytes.subarray(0, 3)], [0xef, 0xbb, 0xbf], 'byte order mark');
  const text = bytes.subarray(3).toString('utf8');
  const lines = text.split('\r\n');
  assert.equal(lines[lines.length - 1], '', 'ends with CRLF');
  const head = lines[0].split(',');
  assert.equal(head.length, 27);
  assert.equal(head[0], 'checkup_id');
  const rows = lines.filter((l) => l.startsWith(`${c.id},`));
  assert.equal(rows.length, 2, 'one row per item');
  const speaker = rows.find((l) => l.includes('Loudspeaker'));
  assert.match(speaker, /"'=HYPERLINK\(""x""\) no sound, ""quiet"""/, 'quoted and the formula made plain text');
  assert.match(speaker, /,'=cmd\|evil,/, 'a name that looks like a formula is made plain text');
  assert.doesNotMatch(text, /parts4cells/i);
});

test('the photos ZIP opens, every CRC matches and the manifest SHA-256 matches each file', async () => {
  const c = await signed();
  const res = await raw(`/api/export/photos.zip?from=${today()}`, manager);
  assert.equal(res.headers.get('content-type'), 'application/zip');
  const files = unzip(Buffer.from(await res.arrayBuffer()));
  assert.ok(files.has('manifest.csv'));
  const manifest = files.get('manifest.csv').toString('utf8').split('\r\n').filter(Boolean);
  assert.equal(manifest[0].split(',')[8], 'sha256');
  const p = c.photos[0];
  const name = `checkup-${c.id}/photo-${p.id}-front.jpg`;
  assert.ok(files.has(name), 'named by checkup and photo');
  const row = manifest.find((l) => l.startsWith(`${name},`)).split(',');
  assert.equal(crypto.createHash('sha256').update(files.get(name)).digest('hex'), row[8]);
  assert.equal(files.get(name)[0], 0xff, 'a JPEG');
});

test('with the rule at 0 nothing is removed', async () => {
  await ok(as(owner)('PUT', '/api/settings', { photo_retention_months: 0 }));
  const out = await ok(as(owner)('POST', '/api/retention/run', {}));
  assert.equal(out.months, 0);
  assert.equal(out.removed, 0);
  const s = await ok(as(owner)('GET', '/api/retention'));
  assert.equal(s.due, 0);
  assert.equal(s.last_run.by, 'Test Owner');
});

test('the calendar cut-off counts whole months', () => {
  const R = require('../src/retention');
  const at = (s, m) => R.cutoff(m, new Date(s)).toISOString().slice(0, 10);
  assert.equal(at('2026-03-31T10:00:00Z', 1), '2026-02-28');
  assert.equal(at('2028-03-31T10:00:00Z', 1), '2028-02-29');
  assert.equal(at('2026-01-15T10:00:00Z', 1), '2025-12-15');
  assert.equal(at('2026-05-31T10:00:00Z', 3), '2026-02-28');
  assert.equal(at('2026-12-01T00:00:00Z', 12), '2025-12-01');
});

test('the rule removes old photo bytes, keeps the record, notes it and the signature still checks', { skip: !app }, async () => {
  const db = require('../src/db');
  const R = require('../src/retention');
  const c = await signed('Rae Rule');
  const p = c.photos[0];
  const link = await ok(as(tech)('POST', `/api/checkups/${c.id}/shares`, { photos: true }));
  const code = /\/r\/([A-Za-z0-9_-]{32})$/.exec(link.url)[1];
  assert.equal((await fetch(`${base}/api/r/${code}/photos/${p.id}`)).status, 200);
  // The triggers: on a signed checkup only purged_at may change, once; rows are never deleted.
  assert.throws(() => db.run('UPDATE photos SET slot = ? WHERE id = ?', 'back', p.id), /locked/);
  assert.throws(() => db.run('UPDATE photos SET sha256 = ?, purged_at = ? WHERE id = ?', 'x', 'now', p.id), /locked/);
  assert.throws(() => db.run('DELETE FROM photos WHERE id = ?', p.id), /locked/);

  await ok(as(owner)('PUT', '/api/settings', { photo_retention_months: 1 }));
  const later = new Date(Date.now() + 62 * 86400000);
  assert.ok(R.status(later).due >= 1, 'due two months on');
  const out = await R.run({ now: later, by: 'schedule' });
  assert.ok(out.removed >= 1);
  assert.equal(out.more, false);
  assert.throws(() => db.run('UPDATE photos SET purged_at = ? WHERE id = ?', 'again', p.id), /locked/, 'set once only');

  const after = await ok(as(tech)('GET', `/api/checkups/${c.id}`));
  assert.equal(after.photos[0].purged, true);
  assert.ok(after.photos[0].purged_at);
  assert.equal((await raw(`/api/checkups/${c.id}/photos/${p.id}/image`, tech)).status, 410);
  assert.equal((await fetch(`${base}/api/r/${code}/photos/${p.id}`)).status, 404, 'the share link gives the usual 404');
  const sig = await ok(as(tech)('GET', `/api/checkups/${c.id}/signature`));
  assert.equal(sig.intact, true, 'the signed record still checks');
  const log = await ok(as(tech)('GET', `/api/checkups/${c.id}/audit`));
  const note = log.find((a) => a.actor === 'Keep-photos rule');
  assert.match(note.detail, /^1 photo removed under the keep-photos rule \(1 month\)\. Their SHA-256 values are kept/);
  const report = await ok(as(tech)('GET', `/api/checkups/${c.id}/report`));
  assert.equal(report.checkup.photos[0].purged, true);

  const json = await (await raw(`/api/export/checkups.json?from=${today()}`, manager)).json();
  assert.equal(json.checkups.find((x) => x.id === c.id).photos[0].purged, true);
  const zip = unzip(Buffer.from(await (await raw(`/api/export/photos.zip?from=${today()}`, manager)).arrayBuffer()));
  assert.ok(![...zip.keys()].some((n) => n.startsWith(`checkup-${c.id}/`)), 'removed photos are not in the ZIP');
  const again = await R.run({ now: later });
  assert.equal(again.removed, 0, 'nothing left to remove');
  const s = await ok(as(owner)('GET', '/api/retention'));
  assert.ok(s.removed >= 1);
  await ok(as(owner)('PUT', '/api/settings', { photo_retention_months: 0 }));
});

test('the schedule, the routes and the docs are in place', () => {
  const wrangler = read('wrangler.jsonc');
  assert.match(wrangler, /"triggers":\s*\{\s*"crons":\s*\["23 3 \* \* \*"\]\s*\}/);
  const worker = read('src/worker.mjs');
  assert.match(worker, /async scheduled\(event, env, ctx\)/);
  assert.match(worker, /retention\(\) \{ return runRetention/);
  assert.match(read('server.js'), /require\('\.\/src\/retention'\)\.run/);
  const exportsSrc = read('src/exports.js');
  assert.doesNotMatch(exportsSrc, /require\('\.\/parts'\)|parts4cells/i, 'the export never loads the parts module');
  assert.doesNotMatch(read('src/retention.js'), /require\('\.\/parts'\)|parts4cells/i);
  const appJs = read('public/app.js');
  assert.match(appJs, /\['export', 'Export', 'manager'\]/);
  assert.match(appJs, /data-action="run-retention"/);
  assert.match(read('public/photos.js'), /Photo removed/);
  assert.match(read('public/report.js'), /removedBox\(t\('report\.photo_removed'\), t\('report\.photo_removed_label'\)\)/);
  assert.match(read('docs/PRODUCT.md'), /Data export/);
  assert.match(read('AGENTS.md'), /src\/exports\.js/);
  assert.match(read('CHANGELOG.md'), /Export page/);
});
