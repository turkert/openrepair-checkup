// Staff logins, sessions (signed cookies) and API keys. Uses only the crypto module, so it
// runs on Node.js and on Cloudflare.
const crypto = require('node:crypto');
const { all, get, run, kvGet, kvSet } = require('./db');
const { AppError } = require('./services');

const ROLES = ['admin', 'manager', 'tech'];
const SESSION_DAYS = 14;
const KEY_PREFIX = 'orc_';

// The secret that signs session cookies: from the environment, or made once and kept in
// the database.
let SECRET = null;
function secret() {
  if (SECRET) return SECRET;
  SECRET = process.env.SESSION_SECRET || kvGet('session_secret');
  if (!SECRET) { SECRET = crypto.randomBytes(32).toString('hex'); kvSet('session_secret', SECRET); }
  return SECRET;
}

// PBKDF2-SHA256. The iteration count is stored with each hash, so it can be raised later
// without breaking existing logins. It can be tuned with PASSWORD_ITERATIONS but never
// below the floor.
const MIN_ITERATIONS = 100000;
const ITERATIONS = Math.max(MIN_ITERATIONS, Math.floor(Number(process.env.PASSWORD_ITERATIONS)) || 210000);
function hashPassword(pw) {
  const salt = crypto.randomBytes(16).toString('hex');
  return `pbkdf2$${ITERATIONS}$${salt}$${crypto.pbkdf2Sync(pw, salt, ITERATIONS, 32, 'sha256').toString('hex')}`;
}
function checkPassword(pw, stored) {
  const [scheme, iter, salt, hash] = String(stored).split('$');
  if (scheme !== 'pbkdf2' || !Number(iter) || !salt || !hash) return false;
  const test = crypto.pbkdf2Sync(pw, salt, Number(iter), 32, 'sha256');
  const want = Buffer.from(hash, 'hex');
  return want.length === test.length && crypto.timingSafeEqual(test, want);
}
const DUMMY_HASH = `pbkdf2$${ITERATIONS}$00000000000000000000000000000000$${'0'.repeat(64)}`;

// Guessing protection: 10 failed logins per email and network address in 15 minutes. It is
// keyed on both so someone elsewhere cannot lock the owner out. The map is capped.
const failures = new Map();
function throttle(email, ip = '') {
  const k = `${email.toLowerCase()}|${ip}`; const now = Date.now();
  const list = (failures.get(k) || []).filter((t) => now - t < 15 * 60e3);
  if (list.length) failures.set(k, list); else failures.delete(k);
  if (list.length >= 10) throw new AppError('Too many attempts. Try again in 15 minutes.', 429);
  return () => {
    if (failures.size > 5000) failures.delete(failures.keys().next().value);
    list.push(now); failures.set(k, list);
  };
}

const sha = (s) => crypto.createHash('sha256').update(s).digest('hex');
const sign = (v) => crypto.createHmac('sha256', secret()).update(v).digest('base64url');
const publicUser = (u) => (u ? { id: u.id, name: u.name, email: u.email, role: u.role } : null);

// Session token: userId.sessionVersion.expiry.signature. Raising a user's session_version
// (sign out, password or role change, deactivation) ends all of that user's sessions.
function makeSession(userId) {
  const v = get('SELECT session_version FROM users WHERE id = ?', userId)?.session_version ?? 0;
  const payload = `${userId}.${v}.${Date.now() + SESSION_DAYS * 864e5}`;
  return `${payload}.${sign(payload)}`;
}
function readSession(token) {
  if (!token) return null;
  const parts = String(token).split('.');
  if (parts.length !== 4) return null;
  const payload = parts.slice(0, 3).join('.');
  const good = Buffer.from(sign(payload));
  const given = Buffer.from(parts[3]);
  if (good.length !== given.length || !crypto.timingSafeEqual(good, given)) return null;
  if (!(Number(parts[2]) > Date.now())) return null;
  const u = get('SELECT * FROM users WHERE id = ? AND active = 1', Number(parts[0]));
  if (!u || u.session_version !== Number(parts[1])) return null;
  return publicUser(u);
}
function endSessions(userId) { run('UPDATE users SET session_version = session_version + 1 WHERE id = ?', userId); }

function needsSetup() { return get('SELECT COUNT(*) AS n FROM users').n === 0; }

function login(email, password, ip = '') {
  const fail = throttle(String(email || ''), ip);
  const u = get('SELECT * FROM users WHERE lower(email) = lower(?) AND active = 1', String(email || ''));
  // Always run the hash, so the response time does not reveal which emails have accounts.
  const ok = checkPassword(String(password || ''), u ? u.password_hash : DUMMY_HASH);
  if (!u || !ok) { fail(); throw new AppError('Wrong email or password', 401); }
  return publicUser(u);
}

const validEmail = (v) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v) && v.length <= 200;
const validPassword = (v) => typeof v === 'string' && v.length >= 8 && v.length <= 200;
const activeAdmins = () => get("SELECT COUNT(*) AS n FROM users WHERE role = 'admin' AND active = 1").n;

function listUsers() { return all('SELECT id, name, email, role, active, created_at FROM users ORDER BY id'); }

// Creates a user, or updates one when id is given. Only the fields listed here are read.
function saveUser(input, id = null) {
  const src = input && typeof input === 'object' ? input : {};
  const name = src.name === undefined ? undefined : String(src.name).trim().slice(0, 100);
  const email = src.email === undefined ? undefined : String(src.email).trim();
  const { password, role } = src;
  const active = src.active === undefined ? undefined : !!src.active;
  if (role !== undefined && !ROLES.includes(role)) throw new AppError(`role must be one of ${ROLES.join(', ')}`);
  if (email !== undefined && !validEmail(email)) throw new AppError('Please enter a valid email address');
  if (password !== undefined && !validPassword(password)) throw new AppError('The password must be at least 8 characters');
  if (name !== undefined && !name) throw new AppError('Please enter a name');

  if (id) {
    const cur = get('SELECT * FROM users WHERE id = ?', id);
    if (!cur) throw new AppError('User not found', 404);
    if (email && get('SELECT 1 FROM users WHERE lower(email) = lower(?) AND id <> ?', email, id)) throw new AppError('That email is already in use');
    const losingAdmin = cur.role === 'admin' && cur.active && ((role && role !== 'admin') || active === false);
    if (losingAdmin && activeAdmins() <= 1) throw new AppError('You need at least one active admin');
    const sets = []; const vals = [];
    if (name) { sets.push('name = ?'); vals.push(name); }
    if (email) { sets.push('email = ?'); vals.push(email); }
    if (role) { sets.push('role = ?'); vals.push(role); }
    if (active !== undefined) { sets.push('active = ?'); vals.push(active ? 1 : 0); }
    if (password) { sets.push('password_hash = ?'); vals.push(hashPassword(password)); }
    // Sign the user out everywhere when the password, the role or the active flag changes.
    if (password || (role && role !== cur.role) || (active !== undefined && active !== !!cur.active)) sets.push('session_version = session_version + 1');
    if (sets.length) run(`UPDATE users SET ${sets.join(', ')} WHERE id = ?`, ...vals, id);
    return publicUser(get('SELECT * FROM users WHERE id = ?', id));
  }

  if (!name || !email || !password) throw new AppError('Name, email and password are required');
  if (get('SELECT 1 FROM users WHERE lower(email) = lower(?)', email)) throw new AppError('That email is already in use');
  const r = run('INSERT INTO users (name, email, password_hash, role) VALUES (?,?,?,?)', name, email, hashPassword(password), role || 'tech');
  return publicUser(get('SELECT * FROM users WHERE id = ?', r.lastInsertRowid));
}

// A signed in user changes their own password. The current one must be given.
function changeOwnPassword(userId, current, next) {
  const u = get('SELECT * FROM users WHERE id = ? AND active = 1', userId);
  if (!u) throw new AppError('User not found', 404);
  if (!checkPassword(String(current || ''), u.password_hash)) throw new AppError('The current password is wrong', 403);
  return saveUser({ password: next }, userId);
}

// API keys are shown once and stored only as a hash. A key acts as a manager.
function createApiKey(name) {
  const key = KEY_PREFIX + crypto.randomBytes(24).toString('base64url');
  const label = String(name || '').trim().slice(0, 60) || 'API key';
  const r = run('INSERT INTO api_keys (name, prefix, key_hash) VALUES (?,?,?)', label, key.slice(0, 8), sha(key));
  return { id: r.lastInsertRowid, name: label, key };
}
function listApiKeys() { return all('SELECT id, name, prefix, created_at, last_used_at FROM api_keys ORDER BY id DESC'); }
function deleteApiKey(id) {
  if (!run('DELETE FROM api_keys WHERE id = ?', id).changes) throw new AppError('API key not found', 404);
  return { ok: true };
}
function checkApiKey(key) {
  if (!key || !key.startsWith(KEY_PREFIX)) return null;
  const k = get('SELECT * FROM api_keys WHERE key_hash = ?', sha(key));
  if (!k) return null;
  run('UPDATE api_keys SET last_used_at = CURRENT_TIMESTAMP WHERE id = ?', k.id);
  return { id: null, name: `API: ${k.name}`, email: null, role: 'manager', api_key_id: k.id };
}

module.exports = {
  ROLES, makeSession, readSession, endSessions, login, needsSetup, listUsers, saveUser, changeOwnPassword,
  createApiKey, listApiKeys, deleteApiKey, checkApiKey,
};
