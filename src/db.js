// Database layer. The app talks to SQLite through a small driver so the same code runs
// on Node.js (src/drivers/node.js) and on Cloudflare (src/drivers/durable.js).
// A driver provides all(sql, params), get(sql, params), run(sql, params), exec(sql)
// and transaction(fn).
let driver = null;
function setDriver(d) { driver = d; }
function need() { if (!driver) throw new Error('Database driver not set'); return driver; }

// SQLite cannot bind undefined or booleans, so tidy the values once here for every driver.
const norm = (p) => p.map((v) => (v === undefined ? null : typeof v === 'boolean' ? (v ? 1 : 0) : v));
const all = (sql, ...p) => need().all(sql, norm(p));
const get = (sql, ...p) => need().get(sql, norm(p));
const run = (sql, ...p) => need().run(sql, norm(p));
const tx = (fn) => need().transaction(fn);

// Each entry runs once, in order. Add new ones at the end. Never edit or reorder an old one.
const MIGRATIONS = [
  `
  CREATE TABLE settings (key TEXT PRIMARY KEY, value TEXT);
  `,
];

// Brings the database up to date and returns the schema version it is now at.
function migrate() {
  const d = need();
  d.exec('CREATE TABLE IF NOT EXISTS schema_version (id INTEGER PRIMARY KEY CHECK (id = 1), version INTEGER NOT NULL)');
  if (!get('SELECT version FROM schema_version WHERE id = 1')) run('INSERT INTO schema_version (id, version) VALUES (1, 0)');
  let version = schemaVersion();
  for (; version < MIGRATIONS.length; version++) {
    const next = version + 1;
    tx(() => {
      d.exec(MIGRATIONS[version]);
      run('UPDATE schema_version SET version = ? WHERE id = 1', next);
    });
  }
  return version;
}

const schemaVersion = () => Number(get('SELECT version FROM schema_version WHERE id = 1').version);

module.exports = { setDriver, all, get, run, tx, migrate, schemaVersion, MIGRATIONS };
