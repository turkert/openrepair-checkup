// The shop's look on reports and labels: the logo check, the branding settings, the QR code
// addresses and the printable label. No supplier links anywhere in them.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const zlib = require('node:zlib');
const { start, call, login, ownerCookie } = require('./helpers');

const ctx = start('branding');
const app = ctx.app;
let base; let owner; let tech; let phone;
const uniq = `${Date.now().toString(36)}${Math.floor(Math.random() * 1e6).toString(36)}`;
const ROOT = path.join(__dirname, '..');
const read = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8');
const as = (cookie) => (method, p, body) => call(base, method, p, body, { cookie });
const ok = async (r) => { const res = await r; assert.equal(res.status, 200, JSON.stringify(res.body)); return res.body; };

// A real 3 by 2 PNG, built here, with text and EXIF chunks a picture editor might add.
const chunk = (type, data) => {
  const body = Buffer.concat([Buffer.from(type, 'latin1'), data]);
  const len = Buffer.alloc(4); len.writeUInt32BE(data.length);
  const crc = Buffer.alloc(4); crc.writeUInt32BE(zlib.crc32(body));
  return Buffer.concat([len, body, crc]);
};
function png(extra = []) {
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(3, 0); ihdr.writeUInt32BE(2, 4); ihdr[8] = 8; ihdr[9] = 6;
  const raw = Buffer.alloc(2 * (1 + 3 * 4), 0x7f); raw[0] = 0; raw[13] = 0;
  return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk('IHDR', ihdr), ...extra, chunk('IDAT', zlib.deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]);
}
const PLAIN_PNG = png();
const META_PNG = png([chunk('tEXt', Buffer.from('Author\0SECRET-AUTHOR', 'latin1')), chunk('eXIf', Buffer.from('SECRET-GPS-48.85', 'latin1'))]);
const JPEG = Buffer.from('/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDABALDA4MChAODQ4SERATGCgaGBYWGDEjJR0oOjM9PDkzODdASFxOQERXRTc4UG1RV19iZ2hnPk1xeXBkeFxlZ2P/2wBDARESEhgVGC8aGi9jQjhCY2NjY2NjY2NjY2NjY2NjY2NjY2NjY2NjY2NjY2NjY2NjY2NjY2NjY2NjY2NjY2NjY2P/wAARCAAeACgDASIAAhEBAxEB/8QAHwAAAQUBAQEBAQEAAAAAAAAAAAECAwQFBgcICQoL/8QAtRAAAgEDAwIEAwUFBAQAAAF9AQIDAAQRBRIhMUEGE1FhByJxFDKBkaEII0KxwRVS0fAkM2JyggkKFhcYGRolJicoKSo0NTY3ODk6Q0RFRkdISUpTVFVWV1hZWmNkZWZnaGlqc3R1dnd4eXqDhIWGh4iJipKTlJWWl5iZmqKjpKWmp6ipqrKztLW2t7i5usLDxMXGx8jJytLT1NXW19jZ2uHi4+Tl5ufo6erx8vP09fb3+Pn6/8QAHwEAAwEBAQEBAQEBAQAAAAAAAAECAwQFBgcICQoL/8QAtREAAgECBAQDBAcFBAQAAQJ3AAECAxEEBSExBhJBUQdhcRMiMoEIFEKRobHBCSMzUvAVYnLRChYkNOEl8RcYGRomJygpKjU2Nzg5OkNERUZHSElKU1RVVldYWVpjZGVmZ2hpanN0dXZ3eHl6goOEhYaHiImKkpOUlZaXmJmaoqOkpaanqKmqsrO0tba3uLm6wsPExcbHyMnK0tPU1dbX2Nna4uPk5ebn6Onq8vP09fb3+Pn6/9oADAMBAAIRAxEAPwDHooorhPqAooooAKKKKACiiigAooooAKKKKAP/2Q==', 'base64');

async function sendLogo(bytes, type, cookie) {
  const headers = { 'Content-Type': type };
  if (cookie) headers.Cookie = cookie;
  const res = await fetch(`${base}/api/settings/logo`, { method: 'PUT', headers, body: bytes });
  let body = null; try { body = await res.json(); } catch { /* none */ }
  return { status: res.status, body };
}
const fromDataUrl = (u) => Buffer.from(u.split(',')[1], 'base64');

test.before(async () => {
  await ctx.before(); base = ctx.base;
  owner = await ownerCookie(base);
  const email = `tech-${uniq}@shop.test`;
  await ok(as(owner)('POST', '/api/users', { name: 'Lee Label', email, password: 'tech password 1', role: 'tech' }));
  tech = await login(base, email, 'tech password 1');
  phone = (await ok(as(owner)('GET', '/api/templates'))).find((t) => t.name === 'Phone' && t.device_type === 'phone');
});
test.after(async () => {
  // Against a shared running copy (TEST_URL) the look is put back for the other test files.
  await call(base, 'DELETE', '/api/settings/logo', undefined, { cookie: owner });
  await call(base, 'PUT', '/api/settings', { report_accent: '', report_footer: '', report_qr: true, label_size: '62x29mm', public_url: '' }, { cookie: owner });
  ctx.after();
});

test('the PNG check keeps the picture chunks and drops text, EXIF and broken files', () => {
  if (!app) return;
  const B = require('../src/branding');
  const clean = B.cleanPng(META_PNG);
  assert.ok(clean);
  assert.equal(clean.width, 3); assert.equal(clean.height, 2);
  assert.deepEqual(Buffer.from(clean.bytes), PLAIN_PNG, 'only the picture is left');
  assert.ok(!Buffer.from(clean.bytes).includes('SECRET'));
  const broken = Buffer.from(PLAIN_PNG); broken[40] ^= 0xff; // a checksum no longer matches
  assert.equal(B.cleanPng(broken), null);
  assert.equal(B.cleanPng(PLAIN_PNG.subarray(0, PLAIN_PNG.length - 12)), null, 'no end chunk');
  assert.equal(B.cleanPng(Buffer.from('<svg onload="x"></svg>')), null);
  const big = Buffer.from(PLAIN_PNG); big.writeUInt32BE(5000, 16); // a width over the limit, with a fixed checksum
  big.writeUInt32BE(zlib.crc32(big.subarray(12, 29)), 29);
  assert.equal(B.cleanPng(big), null);
});

test('only an admin sets the logo; it is checked, stripped and refused when it is not PNG or JPEG', async () => {
  assert.equal((await sendLogo(PLAIN_PNG, 'image/png', tech)).status, 403);
  assert.equal((await sendLogo(PLAIN_PNG, 'image/png')).status, 401);
  const svg = await sendLogo(Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>'), 'image/svg+xml', owner);
  assert.equal(svg.status, 415);
  assert.match(svg.body.error, /image\/png or image\/jpeg/);
  const fake = await sendLogo(Buffer.from('not a picture at all'), 'image/png', owner);
  assert.equal(fake.status, 400);
  const tooBig = await sendLogo(Buffer.alloc(150001, 1), 'image/png', owner);
  assert.equal(tooBig.status, 413);

  const saved = await sendLogo(META_PNG, 'image/png', owner);
  assert.equal(saved.status, 200, JSON.stringify(saved.body));
  assert.equal(saved.body.width, 3);
  assert.equal(saved.body.updated_by, 'Test Owner');
  assert.match(saved.body.logo, /^data:image\/png;base64,/);
  const bytes = fromDataUrl(saved.body.logo);
  assert.deepEqual(bytes, PLAIN_PNG);
  assert.ok(!bytes.includes('SECRET'));
  // Staff can see it; only an admin removes it.
  assert.equal((await ok(as(tech)('GET', '/api/settings/logo'))).logo, saved.body.logo);
  assert.equal((await as(tech)('DELETE', '/api/settings/logo')).status, 403);

  const jpeg = await sendLogo(JPEG, 'image/jpeg', owner);
  assert.equal(jpeg.status, 200, JSON.stringify(jpeg.body));
  assert.match(jpeg.body.logo, /^data:image\/jpeg;base64,/);
  assert.equal(jpeg.body.width, 40);
  assert.equal((await ok(as(owner)('DELETE', '/api/settings/logo'))).logo, null);
  assert.equal((await ok(as(tech)('GET', '/api/settings/logo'))).logo, null);
});

test('the branding settings are checked', async () => {
  for (const [patch, msg] of [
    [{ report_accent: 'red' }, /#1a6bcc/], [{ report_accent: '#12345' }, /#1a6bcc/], [{ report_accent: '#1a6bcc;x' }, /#1a6bcc/],
    [{ report_qr: 'maybe' }, /true or false/], [{ label_size: 'A4' }, /label size/],
  ]) {
    const r = await as(owner)('PUT', '/api/settings', patch);
    assert.equal(r.status, 400, JSON.stringify(patch));
    assert.match(r.body.error, msg);
  }
  assert.equal((await as(tech)('PUT', '/api/settings', { report_accent: '#000000' })).status, 403);
  const s = await ok(as(owner)('PUT', '/api/settings', { report_accent: '#1A6BCC', report_footer: '  90 day warranty on parts.  ', report_qr: 'false', label_size: '57x32mm' }));
  assert.equal(s.report_accent, '#1a6bcc');
  assert.equal(s.report_footer, '90 day warranty on parts.');
  assert.equal(s.report_qr, false);
  assert.equal(s.label_size, '57x32mm');
  assert.equal((await ok(as(owner)('PUT', '/api/settings', { report_qr: true, report_accent: '' }))).report_accent, '');
});

async function completed(model) {
  const c = await ok(as(tech)('POST', '/api/checkups', { template_id: phone.id, brand: 'Samsung', model, imei_serial: '356938035643809', ticket_ref: `L-${uniq}`, customer_name: 'Sam <b>Label</b>', customer_phone: '555 0199' }));
  for (const key of c.summary.required_missing) await ok(as(tech)('PUT', `/api/checkups/${c.id}/results/${key}`, { outcome: key === 'loudspeaker' ? 'fail' : 'pass' }));
  return ok(as(tech)('POST', `/api/checkups/${c.id}/complete`, {}));
}

test('the report carries the look and a QR address to the staff screen; the share copy has no staff address', async () => {
  await ok(as(owner)('PUT', '/api/settings', { report_accent: '#aa3300', report_footer: 'Warranty: 90 days.', public_url: '' }));
  await sendLogo(PLAIN_PNG, 'image/png', owner);
  const c = await completed(`Galaxy S21 ${uniq}`);
  const r = await ok(as(tech)('GET', `/api/checkups/${c.id}/report`));
  assert.equal(r.shop.accent, '#aa3300');
  assert.equal(r.shop.footer, 'Warranty: 90 days.');
  assert.equal(r.shop.show_qr, true);
  assert.match(r.shop.logo, /^data:image\/png;base64,/);
  assert.equal(r.shop.logo_width, 3);
  assert.equal(r.record_url, `${base}/?checkup=${c.id}`);

  // The public address setting wins over the address the request came in on.
  await ok(as(owner)('PUT', '/api/settings', { public_url: 'https://checkup.fixshop.example' }));
  assert.equal((await ok(as(tech)('GET', `/api/checkups/${c.id}/report`))).record_url, `https://checkup.fixshop.example/?checkup=${c.id}`);
  await ok(as(owner)('PUT', '/api/settings', { public_url: '' }));

  const link = await ok(as(tech)('POST', `/api/checkups/${c.id}/shares`, {}));
  const code = link.url.split('/r/')[1];
  const shared = await ok(call(base, 'GET', `/api/r/${code}`));
  assert.equal(shared.shop.logo, r.shop.logo, 'the customer sees the shop logo');
  assert.equal(shared.shop.footer, 'Warranty: 90 days.');
  assert.equal(shared.record_url, undefined, 'no staff screen address on the customer copy');
  assert.equal(shared.parts_needed, undefined);
  assert.doesNotMatch(JSON.stringify(shared), /parts4cells/i);
});

test('the label has what the counter needs and no phone number, full IMEI or parts links', async () => {
  await ok(as(owner)('PUT', '/api/settings', { label_size: '89x36mm', report_qr: true }));
  const open = await ok(as(tech)('POST', '/api/checkups', { template_id: phone.id, brand: 'Apple', model: `iPhone 14 ${uniq}`, imei_serial: '490154203237518', ticket_ref: `L2-${uniq}`, customer_name: 'Alex Label', customer_phone: '555 0123' }));
  await ok(as(tech)('PUT', `/api/checkups/${open.id}/results/loudspeaker`, { outcome: 'fail' }));
  const l = await ok(as(tech)('GET', `/api/checkups/${open.id}/label`));
  assert.equal(l.size, '89x36mm');
  assert.equal(l.show_qr, true);
  assert.equal(l.checkup.id, open.id);
  assert.equal(l.checkup.status, 'open');
  assert.equal(l.checkup.imei_last4, '***********7518');
  assert.equal(l.checkup.customer_name, 'Alex Label');
  assert.equal(l.checkup.summary.fail, 1);
  assert.equal(l.record_url, `${base}/?checkup=${open.id}`);
  const text = JSON.stringify(l);
  assert.doesNotMatch(text, /555 0123|490154203237518|parts4cells|https?:\/\/(?!127\.0\.0\.1|localhost)/i);
  assert.equal((await call(base, 'GET', `/api/checkups/${open.id}/label`)).status, 401);
  assert.equal((await as(tech)('GET', '/api/checkups/999999/label')).status, 404);
});

test('the label and report pages draw no supplier links and follow the page rules', () => {
  const html = read('public/label.html');
  assert.deepEqual([...html.matchAll(/<script src="\/([^"]+)"><\/script>/g)].map((m) => m[1]), ['qr.js', 'label.js']);
  assert.doesNotMatch(html, /parts\.js|<script>|onclick=|style="/);
  const js = read('public/label.js');
  assert.doesNotMatch(js, /parts4cells|OrcParts|findPart|parts_link|https?:\/\//i);
  assert.doesNotMatch(js, /customer_phone|style="/);
  const css = read('public/label.css');
  for (const size of require('../src/services').LABEL_SIZES) {
    assert.match(css, new RegExp(`@page label-${size} \\{ size: `), size);
    assert.match(js + read('public/app.js'), new RegExp(`'${size}'`), size);
  }
  const report = read('public/report.js');
  assert.match(report, /setProperty\('--brand'/, 'the colour goes through the style object, not an inline style');
  assert.match(report, /\^data:image\\\/\(png\|jpeg\);base64,/, 'only a PNG or JPEG data address is drawn as the logo');
  const appJs = read('public/app.js');
  assert.match(appJs, /href="\/label\.html\?id=/);
  assert.match(appJs, /get\('checkup'\)/, 'the QR address opens the checkup after sign in');
});

test('every label size is offered, saved and has its own printed page size', async () => {
  const m = read('src/services.js').match(/const LABEL_SIZES = Object\.freeze\(\[([^\]]+)\]\)/);
  assert.ok(m, 'LABEL_SIZES is in src/services.js');
  const sizes = [...m[1].matchAll(/'([^']+)'/g)].map((x) => x[1]);
  for (const want of ['62x29mm', '57x32mm', '89x36mm', '60x40mm', '102x51mm']) assert.ok(sizes.includes(want), `${want} is a label size`);
  const css = read('public/label.css'); const js = read('public/label.js'); const appJs = read('public/app.js');
  for (const size of sizes) {
    const [w, h] = size.replace('mm', '').split('x');
    assert.match(css, new RegExp(`@page label-${size} \\{ size: ${w}mm ${h}mm; margin: 0; \\}`), `${size} has a named page`);
    assert.match(css, new RegExp(`body\\.size-${size} \\{ page: label-${size}; \\}`), `${size} prints on its page`);
    assert.match(css, new RegExp(`body\\.size-${size} article\\.label \\{ width: ${w}mm; height: ${h}mm;`), `${size} shows at real size`);
    assert.ok(js.includes(`'${size}':`), `the label page knows ${size}`);
    assert.ok(appJs.includes(`['${size}',`), `Shop settings offer ${size}`);
    const s = await ok(as(owner)('PUT', '/api/settings', { label_size: size }));
    assert.equal(s.label_size, size);
  }
  await ok(as(owner)('PUT', '/api/settings', { label_size: '62x29mm' }));
});
