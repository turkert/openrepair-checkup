// All business logic lives here. Routes in api.js stay thin.
const db = require('./db');
const parts = require('./parts');
const { version } = require('../package.json');

// Throw this for anything the user can fix. The API returns its message and status.
class AppError extends Error {
  constructor(message, status = 400) { super(message); this.status = status; }
}

// Database errors a user can fix become plain messages. Anything else returns null and is
// answered as a server error without detail.
function friendlyError(e) {
  if (e instanceof AppError) return e;
  const m = String(e?.message || '');
  if (/UNIQUE constraint failed: users\.email/i.test(m)) return new AppError('That email is already in use');
  if (/checkups_one_pickup|UNIQUE constraint failed: checkups\.pair_id/i.test(m)) return new AppError('This intake checkup already has a pickup checkup', 409);
  if (/UNIQUE constraint failed/i.test(m)) return new AppError('That record already exists');
  // Raised by the database triggers that guard signed checkups (src/db.js migration 7).
  if (/Signed checkups are locked/.test(m)) return new AppError('This checkup is signed and locked. Add a correction note instead.', 409);
  if (/The audit log cannot be changed/.test(m)) return new AppError('The audit log cannot be changed', 409);
  if (/Share links are revoked, never deleted/.test(m)) return new AppError('A share link cannot be changed. Revoke it and make a new one.', 409);
  if (/NOT NULL constraint failed|CHECK constraint failed|datatype mismatch/i.test(m)) return new AppError('Some required information is missing or invalid');
  return null;
}

// Runs once when the app starts, on both runtimes. A copy whose parts module is missing
// or altered refuses to start.
function startup() {
  db.migrate();
  parts.selfCheck();
  require('./templates').ensureDefault(); // loaded here because templates.js uses AppError from this file
  require('./webhooks').resume(); // messages still waiting from before a restart
  require('./openrepairpos').resume(); // sends to OpenRepairPOS tickets still waiting
}

// Used by /health and, later, by the admin health page. Each check is "ok" or a short reason.
// It reports nothing about the shop or its data. partsScript is the text of the served
// public/parts.js, so the check also proves the placements reach the staff pages.
function health(partsScript) {
  const checks = {};
  try {
    const at = db.schemaVersion();
    checks.database = at === db.MIGRATIONS.length ? 'ok' : `schema at ${at}, expected ${db.MIGRATIONS.length}`;
  } catch {
    checks.database = 'not reachable';
  }
  try {
    parts.selfCheck();
    checks.parts = parts.checkFrontend(partsScript);
  } catch (e) {
    checks.parts = e.message;
  }
  const ok = Object.values(checks).every((v) => v === 'ok');
  return { ok, version, checks };
}

// ---- settings
// The settings a shop can change. This is a whitelist: a key that is not listed here is
// refused and never stored. There is no key for the parts supplier and none may be added
// (AGENTS.md rules 2 and 12). Each entry has a default and a function that tidies a new
// value or throws.
const text = (max) => (v) => String(v ?? '').replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, '').trim().slice(0, max);
// Label sizes the label page knows (public/label.css): Brother 62 mm tape, the common
// 2.25 by 1.25 inch thermal label, the large address label, the 60 by 40 mm thermal label
// and the 4 by 2 inch thermal label.
const LABEL_SIZES = Object.freeze(['62x29mm', '57x32mm', '89x36mm', '60x40mm', '102x51mm']);
// Languages of the pages customers see. Each one is a file in public/locales/ (see
// public/i18n.js); "auto" follows the language the customer's browser asks for.
const CUSTOMER_LANGUAGES = Object.freeze(['en', 'tr']);
const SETTINGS = Object.freeze({
  shop_name: { def: 'My Repair Shop', tidy: (v) => text(100)(v) || 'My Repair Shop' },
  shop_phone: { def: '', tidy: text(40) },
  shop_email: { def: '', tidy: (v) => { const s = text(200)(v); if (s && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(s)) throw new AppError('Please enter a valid shop email address'); return s; } },
  shop_address: { def: '', tidy: text(300) },
  timezone: { def: 'America/Chicago', tidy: (v) => { try { new Intl.DateTimeFormat('en-US', { timeZone: String(v) }); } catch { throw new AppError('Unknown time zone'); } return String(v); } },
  // The address customers reach this app at. Used for QR codes and report links.
  public_url: { def: '', tidy: (v) => {
    const s = text(200)(v).replace(/\/+$/, '');
    if (!s) return '';
    let u; try { u = new URL(s); } catch { throw new AppError('The public address must start with https://'); }
    const local = ['localhost', '127.0.0.1', '[::1]'].includes(u.hostname);
    if (!(u.protocol === 'https:' || (u.protocol === 'http:' && local)) || u.username || u.password || u.search || u.hash || u.pathname !== '/') throw new AppError('The public address must start with https:// and have no path');
    return u.origin;
  } },
  // Shown to the customer above the signature.
  terms_text: { def: 'I confirm that the test results and the condition notes describe my device as it is now.', tidy: text(5000) },
  // Months to keep photos. 0 keeps them until the shop deletes them.
  photo_retention_months: { def: 0, tidy: (v) => { const n = Number(v); if (!Number.isInteger(n) || n < 0 || n > 120) throw new AppError('Photo retention must be a whole number of months from 0 to 120'); return n; } },
  // The look of the reports and labels (src/branding.js). The accent colour is a plain
  // #rrggbb value or empty for the app's own colours.
  report_accent: { def: '', tidy: (v) => {
    const s = text(20)(v).toLowerCase();
    if (s && !/^#[0-9a-f]{6}$/.test(s)) throw new AppError('The accent colour must look like #1a6bcc');
    return s;
  } },
  // Printed at the foot of every report, for example the shop's warranty terms.
  report_footer: { def: '', tidy: text(1000) },
  // A QR code on the report and the label that opens the checkup on the staff screen.
  report_qr: { def: true, tidy: (v) => {
    if (v === true || v === false) return v;
    const s = String(v ?? '').trim().toLowerCase();
    if (['1', 'true', 'on', 'yes'].includes(s)) return true;
    if (['0', 'false', 'off', 'no', ''].includes(s)) return false;
    throw new AppError('report_qr must be true or false');
  } },
  label_size: { def: '62x29mm', tidy: (v) => {
    const s = String(v ?? '');
    if (!LABEL_SIZES.includes(s)) throw new AppError(`Pick a label size: ${LABEL_SIZES.join(', ')}`);
    return s;
  } },
  customer_language: { def: 'en', tidy: (v) => {
    const s = String(v ?? '').trim().toLowerCase();
    if (s !== 'auto' && !CUSTOMER_LANGUAGES.includes(s)) throw new AppError(`Pick a customer language: auto, ${CUSTOMER_LANGUAGES.join(', ')}`);
    return s;
  } },
  // The words of the staff app. Same languages as for customers; auto follows each
  // staff member's own browser, so a mixed team can each read their own language.
  staff_language: { def: 'en', tidy: (v) => {
    const s = String(v ?? '').trim().toLowerCase();
    if (s !== 'auto' && !CUSTOMER_LANGUAGES.includes(s)) throw new AppError(`Pick a staff language: auto, ${CUSTOMER_LANGUAGES.join(', ')}`);
    return s;
  } },
});
const SETTING_KEYS = Object.freeze(Object.keys(SETTINGS));

function getSettings() {
  const out = {};
  for (const k of SETTING_KEYS) out[k] = SETTINGS[k].def;
  for (const r of db.all('SELECT key, value FROM settings')) {
    if (!Object.prototype.hasOwnProperty.call(SETTINGS, r.key)) continue; // rows the app does not know are ignored
    try { out[r.key] = JSON.parse(r.value); } catch { /* keep the default */ }
  }
  return out;
}

// Changes the given settings. Nothing is stored unless every key is known and valid.
function updateSettings(patch) {
  if (!patch || typeof patch !== 'object' || Array.isArray(patch)) throw new AppError('Send the settings to change as a JSON object');
  const clean = {};
  for (const [k, v] of Object.entries(patch)) {
    if (!Object.prototype.hasOwnProperty.call(SETTINGS, k)) throw new AppError(`Unknown setting: ${String(k).slice(0, 60)}`);
    if (v !== null && typeof v === 'object') throw new AppError(`${k} must be text or a number`);
    clean[k] = SETTINGS[k].tidy(v);
  }
  db.tx(() => {
    for (const [k, v] of Object.entries(clean)) {
      db.run('INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value', k, JSON.stringify(v));
    }
  });
  return getSettings();
}

// First run: creates the admin account and stores the first settings together, so a bad
// value leaves the copy untouched and setup can be tried again.
function setup(createAdmin, patch) {
  return db.tx(() => { const user = createAdmin(); updateSettings(patch); return user; });
}

// The fixed part categories a template item can point at.
const partCategories = () => parts.categories();

// The "find this part" link for a model and a part category. Only those two values are
// read; anything else a caller sends is ignored.
const partLink = (model, category) => parts.findPart(model, category);

module.exports = { LABEL_SIZES, CUSTOMER_LANGUAGES, AppError, friendlyError, version, startup, health, SETTING_KEYS, getSettings, updateSettings, setup, partCategories, partLink };
