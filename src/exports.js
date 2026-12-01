// Data export for the shop: everything it keeps, in files it can open anywhere.
//
//   checkups.json  every checkup with its results, photos list, signature, explanations,
//                  history and share links, plus the settings and every template version
//   checkups.csv   one row per checklist item, for a spreadsheet
//   photos.zip     the photo files with a manifest.csv of their SHA-256 values
//
// Each file covers the checkups started between from and to (days in UTC, both included)
// and comes in pages. When there is more, the answer carries X-Next-After-Id; ask again
// with after_id set to it. Exports carry no parts links and this file never loads the
// parts module: the export is the shop's record, not a staff screen.
const db = require('./db');
const media = require('./media');
const C = require('./checkups');
const T = require('./templates');
const G = require('./signatures');
const H = require('./shares');
const { AppError, getSettings, version } = require('./services');

const FORMAT = 'openrepair-checkup-export';
const FORMAT_VERSION = 1;
const MAX_LIMIT = 500;
const DEFAULT_LIMIT = 200;
const ZIP_MAX_PHOTOS = 200;
const ZIP_MAX_BYTES = 40 * 1024 * 1024;
const OPTIONS = Object.freeze(['from', 'to', 'after_id', 'limit']);

const realDay = (s) => {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
  const d = new Date(`${s}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === s;
};

// Reads the export options from the query string. Anything else is refused.
function range(query) {
  const q = {};
  for (const [k, v] of query) {
    if (!OPTIONS.includes(k)) throw new AppError(`Unknown export option: ${String(k).slice(0, 40)}`);
    q[k] = v;
  }
  const out = { from: '', to: '', after_id: 0, limit: DEFAULT_LIMIT };
  for (const k of ['from', 'to']) {
    if (q[k] === undefined || q[k] === '') continue;
    if (!realDay(q[k])) throw new AppError(`${k} must be a date written as YYYY-MM-DD`);
    out[k] = q[k];
  }
  if (out.from && out.to && out.from > out.to) throw new AppError('The from date must not be after the to date');
  if (q.after_id !== undefined && q.after_id !== '') {
    if (!/^\d{1,15}$/.test(q.after_id)) throw new AppError('after_id must be a whole number');
    out.after_id = Number(q.after_id);
  }
  if (q.limit !== undefined && q.limit !== '') {
    const n = Number(q.limit);
    if (!/^\d{1,4}$/.test(q.limit) || n < 1 || n > MAX_LIMIT) throw new AppError(`limit must be a whole number from 1 to ${MAX_LIMIT}`);
    out.limit = n;
  }
  return out;
}

function dayFilter(r, column = 'created_at') {
  const where = []; const params = [];
  if (r.from) { where.push(`substr(${column}, 1, 10) >= ?`); params.push(r.from); }
  if (r.to) { where.push(`substr(${column}, 1, 10) <= ?`); params.push(r.to); }
  return { where, params };
}

// One page of checkup ids in the range, and the id to continue after when there is more.
function page(r) {
  const f = dayFilter(r);
  const where = ['id > ?', ...f.where];
  const rows = db.all(`SELECT id FROM checkups WHERE ${where.join(' AND ')} ORDER BY id LIMIT ?`, r.after_id, ...f.params, r.limit + 1);
  const more = rows.length > r.limit;
  const ids = rows.slice(0, r.limit).map((x) => x.id);
  return { ids, next: more ? ids[ids.length - 1] : null };
}

const stamp = () => new Date().toISOString().slice(0, 10);
function attachment(body, type, name, next) {
  const headers = { 'Content-Type': type, 'Content-Disposition': `attachment; filename="${name}"`, 'Cache-Control': 'no-store' };
  if (next) headers['X-Next-After-Id'] = String(next);
  return new Response(body, { headers });
}

function signatureOf(id) {
  try { return G.get(id); } catch { return null; }
}

// One checkup as the export shows it: everything the app keeps about it, without parts links.
function fullCheckup(id) {
  const c = C.get(id);
  return {
    ...c,
    items: c.items.map(({ parts_link, ...rest }) => rest), // eslint-disable-line no-unused-vars
    photos: db.all('SELECT id, slot, source, width, height, bytes, sha256, created_by, created_at, purged_at FROM photos WHERE checkup_id = ? ORDER BY id', id)
      .map((p) => ({ ...p, purged: !!p.purged_at, purged_at: p.purged_at || null })),
    signature: signatureOf(id),
    explanations: db.all('SELECT item_key, text, written_by, written_at FROM pickup_explanations WHERE checkup_id = ? ORDER BY item_key', id),
    audit_log: C.auditLog(id),
    share_links: H.list(id),
  };
}

function json(query, by = '') {
  const r = range(query);
  const p = page(r);
  const out = {
    format: FORMAT, format_version: FORMAT_VERSION, app_version: version,
    exported_at: new Date().toISOString(), exported_by: String(by).slice(0, 100),
    filter: { from: r.from || null, to: r.to || null, after_id: r.after_id || null, limit: r.limit },
    next_after_id: p.next,
  };
  // Settings and templates come once, in the first page.
  if (!r.after_id) {
    out.settings = getSettings();
    out.templates = T.list().map((t) => ({ ...t, versions: T.versions(t.id).map((v) => T.get(t.id, v.version)) }));
  }
  out.checkups = p.ids.map(fullCheckup);
  const name = `openrepair-checkup-${stamp()}${r.after_id ? `-after-${r.after_id}` : ''}.json`;
  return attachment(JSON.stringify(out, null, 2), 'application/json; charset=utf-8', name, p.next);
}

const CSV_COLUMNS = Object.freeze([
  'checkup_id', 'stage', 'status', 'intake_id', 'created_at', 'completed_at', 'signed_at',
  'brand', 'model', 'imei_serial', 'ticket_ref', 'customer_name', 'customer_phone',
  'template_name', 'template_version', 'created_by',
  'item_key', 'item_label', 'item_kind', 'required', 'outcome', 'value', 'unit', 'note', 'source', 'updated_by', 'updated_at',
]);

// A cell a spreadsheet will not run as a formula: text starting with = + - @ tab or CR
// gets a leading apostrophe.
function cell(v) {
  let s = v === null || v === undefined ? '' : String(v);
  if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

function csv(query) {
  const r = range(query);
  const p = page(r);
  const lines = [CSV_COLUMNS.join(',')];
  for (const id of p.ids) {
    const c = C.get(id);
    for (const i of c.items) {
      const row = {
        checkup_id: c.id, stage: c.stage, status: c.status, intake_id: c.intake_id, created_at: c.created_at, completed_at: c.completed_at, signed_at: c.signed_at,
        brand: c.brand, model: c.model, imei_serial: c.imei_serial, ticket_ref: c.ticket_ref, customer_name: c.customer_name, customer_phone: c.customer_phone,
        template_name: c.template.name, template_version: c.template.version, created_by: c.created_by,
        item_key: i.key, item_label: i.label, item_kind: i.kind, required: i.required ? 'yes' : 'no', outcome: i.outcome || '', value: i.value,
        unit: i.unit, note: i.note, source: i.source, updated_by: i.updated_by, updated_at: i.updated_at,
      };
      lines.push(CSV_COLUMNS.map((k) => cell(row[k])).join(','));
    }
  }
  // The byte order mark lets spreadsheet apps read the names with accents correctly.
  const name = `openrepair-checkup-${stamp()}${r.after_id ? `-after-${r.after_id}` : ''}.csv`;
  return attachment(`﻿${lines.join('\r\n')}\r\n`, 'text/csv; charset=utf-8', name, p.next);
}

// ---- a small ZIP writer (stored, no compression: JPEG does not shrink further)
const CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();
function crc32(bytes) {
  let c = 0xffffffff;
  for (let i = 0; i < bytes.length; i++) c = CRC_TABLE[(c ^ bytes[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

// files: [{ name, bytes }]. Returns one Uint8Array.
function zip(files) {
  const enc = new TextEncoder();
  const parts = []; const central = [];
  let offset = 0;
  const dosTime = 0; const dosDate = (2026 - 1980) << 9 | 1 << 5 | 1; // fixed: the manifest has the real times
  for (const f of files) {
    const name = enc.encode(f.name);
    const crc = crc32(f.bytes);
    const local = new DataView(new ArrayBuffer(30));
    local.setUint32(0, 0x04034b50, true); local.setUint16(4, 20, true); local.setUint16(6, 0x0800, true); // UTF-8 names
    local.setUint16(8, 0, true); local.setUint16(10, dosTime, true); local.setUint16(12, dosDate, true);
    local.setUint32(14, crc, true); local.setUint32(18, f.bytes.length, true); local.setUint32(22, f.bytes.length, true);
    local.setUint16(26, name.length, true); local.setUint16(28, 0, true);
    parts.push(new Uint8Array(local.buffer), name, f.bytes);
    const cd = new DataView(new ArrayBuffer(46));
    cd.setUint32(0, 0x02014b50, true); cd.setUint16(4, 20, true); cd.setUint16(6, 20, true); cd.setUint16(8, 0x0800, true);
    cd.setUint16(10, 0, true); cd.setUint16(12, dosTime, true); cd.setUint16(14, dosDate, true);
    cd.setUint32(16, crc, true); cd.setUint32(20, f.bytes.length, true); cd.setUint32(24, f.bytes.length, true);
    cd.setUint16(28, name.length, true); cd.setUint32(42, offset, true);
    central.push(new Uint8Array(cd.buffer), name);
    offset += 30 + name.length + f.bytes.length;
  }
  const cdSize = central.reduce((s, p) => s + p.length, 0);
  const end = new DataView(new ArrayBuffer(22));
  end.setUint32(0, 0x06054b50, true); end.setUint16(8, files.length, true); end.setUint16(10, files.length, true);
  end.setUint32(12, cdSize, true); end.setUint32(16, offset, true);
  const all = [...parts, ...central, new Uint8Array(end.buffer)];
  const out = new Uint8Array(all.reduce((s, p) => s + p.length, 0));
  let at = 0;
  for (const p of all) { out.set(p, at); at += p.length; }
  return out;
}

// Photos of the checkups in the range, in pages of up to 200 photos or 40 MB. after_id here
// is a photo id. Removed photos are left out (their SHA-256 is in checkups.json).
async function photos(query) {
  const r = range(query);
  const f = dayFilter(r, 'c.created_at');
  const where = ['p.id > ?', 'p.purged_at IS NULL', ...f.where];
  const rows = db.all(`SELECT p.* FROM photos p JOIN checkups c ON c.id = p.checkup_id WHERE ${where.join(' AND ')} ORDER BY p.id LIMIT ?`, r.after_id, ...f.params, ZIP_MAX_PHOTOS + 1);
  const files = [];
  const manifest = ['file,checkup_id,photo_id,slot,source,width,height,bytes,sha256,created_by,created_at'];
  let size = 0; let next = null;
  for (let i = 0; i < rows.length; i++) {
    const p = rows[i];
    if (i >= ZIP_MAX_PHOTOS || (files.length && size + p.bytes > ZIP_MAX_BYTES)) { next = rows[i - 1].id; break; }
    const bytes = await media.get(p.bucket, p.blob_key);
    if (!bytes) continue; // gone from the store; the manifest of the next export will not list it either
    const name = `checkup-${p.checkup_id}/photo-${p.id}-${p.slot.replace(/[^a-z0-9_-]/gi, '_')}.jpg`;
    files.push({ name, bytes });
    size += bytes.length;
    manifest.push([name, p.checkup_id, p.id, p.slot, p.source, p.width, p.height, p.bytes, p.sha256, p.created_by, p.created_at].map(cell).join(','));
  }
  files.push({ name: 'manifest.csv', bytes: new TextEncoder().encode(`${manifest.join('\r\n')}\r\n`) });
  const name = `openrepair-checkup-photos-${stamp()}${r.after_id ? `-after-${r.after_id}` : ''}.zip`;
  return attachment(zip(files), 'application/zip', name, next);
}

module.exports = { FORMAT, FORMAT_VERSION, CSV_COLUMNS, MAX_LIMIT, ZIP_MAX_PHOTOS, ZIP_MAX_BYTES, range, json, csv, photos, crc32, zip };
