// The shop's own look on its reports and labels: the logo, the accent colour, the footer
// text, the QR code and the printable label.
//
// The logo is a small PNG or JPEG. It is checked like a photo and its metadata is removed
// before it is kept (JPEG through src/media.js, PNG here: only the chunks that draw the
// picture stay). It is not a photo of a customer's device, so it is kept in the app's own
// kv table, limited to LOGO_MAX bytes, and handed to the report pages inside their data.
// SVG is refused because it can carry script.
//
// The QR codes on the report and on the label point to the checkup in this app's staff
// screen (/?checkup=N). Opening it needs a staff sign in, so the code gives a customer or
// anyone else nothing. The address is built here from the shop's public address setting.
//
// The label carries no parts links and no customer phone number, and only the last four
// characters of the IMEI or serial.
const crypto = require('node:crypto');
const db = require('./db');
const media = require('./media');
const C = require('./checkups');
const { AppError, getSettings } = require('./services');

const LOGO_KEY = 'brand_logo';
const LOGO_MAX = 150000; // bytes, after the check
const LOGO_MAX_EDGE = 2000;
const LOGO_TYPES = Object.freeze(['image/png', 'image/jpeg']);

// ---- PNG check
const PNG_SIG = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
// The chunks that draw the picture. Everything else (text, time, EXIF, colour profiles with
// names in them) is dropped.
const PNG_KEEP = new Set(['IHDR', 'PLTE', 'tRNS', 'IDAT', 'IEND']);
const CRC_TABLE = (() => {
  const t = new Int32Array(256);
  for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c; }
  return t;
})();
function crc32(u8, start, end) {
  let c = -1;
  for (let i = start; i < end; i++) c = CRC_TABLE[(c ^ u8[i]) & 0xff] ^ (c >>> 8);
  return (c ^ -1) >>> 0;
}

// Reads a PNG, checks every chunk and its checksum, and gives back a copy with only the
// picture chunks, plus its width and height. Returns null for anything else.
function cleanPng(input) {
  const u8 = input instanceof Uint8Array ? input : new Uint8Array(input);
  if (u8.length < 8 + 25 + 12 || PNG_SIG.some((b, i) => u8[i] !== b)) return null;
  const keep = [u8.subarray(0, 8)];
  let width = 0; let height = 0; let i = 8; let first = true; let ended = false; let idat = false;
  while (i + 12 <= u8.length) {
    const len = ((u8[i] << 24) | (u8[i + 1] << 16) | (u8[i + 2] << 8) | u8[i + 3]) >>> 0;
    const end = i + 12 + len;
    if (len > u8.length || end > u8.length) return null;
    const type = String.fromCharCode(u8[i + 4], u8[i + 5], u8[i + 6], u8[i + 7]);
    if (!/^[A-Za-z]{4}$/.test(type)) return null;
    const crc = ((u8[end - 4] << 24) | (u8[end - 3] << 16) | (u8[end - 2] << 8) | u8[end - 1]) >>> 0;
    if (crc32(u8, i + 4, end - 4) !== crc) return null;
    if (first) {
      if (type !== 'IHDR' || len !== 13) return null;
      width = ((u8[i + 8] << 24) | (u8[i + 9] << 16) | (u8[i + 10] << 8) | u8[i + 11]) >>> 0;
      height = ((u8[i + 12] << 24) | (u8[i + 13] << 16) | (u8[i + 14] << 8) | u8[i + 15]) >>> 0;
      first = false;
    } else if (type === 'IHDR') return null;
    if (type === 'IDAT') idat = true;
    if (PNG_KEEP.has(type)) keep.push(u8.subarray(i, end));
    i = end;
    if (type === 'IEND') { ended = true; break; }
  }
  if (!ended || !idat || !width || !height || width > LOGO_MAX_EDGE || height > LOGO_MAX_EDGE) return null;
  const out = new Uint8Array(keep.reduce((s, p) => s + p.length, 0));
  let at = 0;
  for (const p of keep) { out.set(p, at); at += p.length; }
  return { bytes: out, width, height };
}

// The same masking as the share link: only the last four characters stay.
const lastFour = (v) => {
  const s = String(v || '');
  return s.length > 4 ? `${'*'.repeat(Math.min(s.length - 4, 11))}${s.slice(-4)}` : s;
};

// ---- the logo
function stored() {
  const raw = db.kvGet(LOGO_KEY);
  if (!raw) return null;
  try { const v = JSON.parse(raw); return v && v.data && LOGO_TYPES.includes(v.type) ? v : null; } catch { return null; }
}

const dataUrl = (v) => (v ? `data:${v.type};base64,${v.data}` : null);

// For the settings page: the logo and who set it.
function logoInfo() {
  const v = stored();
  if (!v) return { logo: null };
  return { logo: dataUrl(v), type: v.type, width: v.width, height: v.height, bytes: v.bytes, sha256: v.sha256, updated_by: v.updated_by, updated_at: v.updated_at };
}

// Admin: sets the logo from the raw request body. type is the request's Content-Type.
function setLogo(bytes, type, by = '') {
  if (!bytes || !bytes.length) throw new AppError('Send the logo as the request body');
  if (bytes.length > LOGO_MAX) throw new AppError(`That logo is too large. The limit is ${LOGO_MAX / 1000} KB.`, 413);
  const img = type === 'image/png' ? cleanPng(bytes) : type === 'image/jpeg' ? media.cleanJpeg(bytes) : null;
  if (!img) throw new AppError(`Send the logo as a PNG or JPEG image, at most ${LOGO_MAX_EDGE} pixels on each side`);
  if (img.width > LOGO_MAX_EDGE || img.height > LOGO_MAX_EDGE) throw new AppError(`The logo can be at most ${LOGO_MAX_EDGE} pixels on each side`);
  const buf = Buffer.from(img.bytes);
  db.kvSet(LOGO_KEY, JSON.stringify({
    type, data: buf.toString('base64'), width: img.width, height: img.height, bytes: buf.length,
    sha256: crypto.createHash('sha256').update(buf).digest('hex'),
    updated_by: String(by || '').slice(0, 100), updated_at: new Date().toISOString(),
  }));
  return logoInfo();
}

function removeLogo() {
  db.run('DELETE FROM kv WHERE key = ?', LOGO_KEY);
  return { logo: null };
}

// ---- what the report and label pages draw
function look(settings = getSettings()) {
  const v = stored();
  return {
    logo: dataUrl(v), logo_width: v ? v.width : null, logo_height: v ? v.height : null,
    accent: settings.report_accent || '', footer: settings.report_footer || '', show_qr: settings.report_qr !== false,
  };
}

// The staff screen address of one checkup. The public address setting wins over the address
// the request came in on.
function recordUrl(id, origin, settings = getSettings()) {
  const base = settings.public_url || String(origin || '').replace(/\/+$/, '');
  return base ? `${base}/?checkup=${Number(id)}` : null;
}

// The data for the printable label of one checkup, open or completed.
function label(id, origin) {
  const c = C.get(id); // 404 when the checkup does not exist
  const settings = getSettings();
  return {
    size: settings.label_size,
    shop_name: settings.shop_name,
    timezone: settings.timezone,
    show_qr: settings.report_qr !== false,
    checkup: {
      id: c.id, stage: c.stage, status: c.status, signed: !!c.signed_at,
      brand: c.brand, model: c.model, imei_last4: lastFour(c.imei_serial), ticket_ref: c.ticket_ref,
      customer_name: c.customer_name, created_at: c.created_at,
      summary: { pass: c.summary.pass, fail: c.summary.fail, not_tested: c.summary.not_tested, not_supported: c.summary.not_supported, no_answer: c.summary.no_answer },
    },
    record_url: recordUrl(c.id, origin, settings),
  };
}

module.exports = { LOGO_MAX, LOGO_MAX_EDGE, LOGO_TYPES, cleanPng, logoInfo, setLogo, removeLogo, look, recordUrl, label };
