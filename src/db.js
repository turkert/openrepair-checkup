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
  // Staff logins and API keys. kv holds values the app keeps for itself (for example the
  // session secret); it is not reachable through the settings screen or the API.
  `
  CREATE TABLE users (
    id INTEGER PRIMARY KEY, name TEXT NOT NULL, email TEXT UNIQUE NOT NULL,
    password_hash TEXT NOT NULL, role TEXT NOT NULL DEFAULT 'tech', active INTEGER NOT NULL DEFAULT 1,
    session_version INTEGER NOT NULL DEFAULT 0, created_at TEXT DEFAULT CURRENT_TIMESTAMP);
  CREATE TABLE api_keys (
    id INTEGER PRIMARY KEY, name TEXT NOT NULL, prefix TEXT NOT NULL, key_hash TEXT NOT NULL UNIQUE,
    created_at TEXT DEFAULT CURRENT_TIMESTAMP, last_used_at TEXT);
  CREATE TABLE kv (key TEXT PRIMARY KEY, value TEXT);
  `,
  // Test templates. Each save of the items is a new row in template_versions; old rows are
  // never changed, so a checkup can point at the exact list it ran.
  `
  CREATE TABLE templates (
    id INTEGER PRIMARY KEY, name TEXT NOT NULL, device_type TEXT NOT NULL DEFAULT 'phone',
    active INTEGER NOT NULL DEFAULT 1, version INTEGER NOT NULL DEFAULT 1,
    created_at TEXT DEFAULT CURRENT_TIMESTAMP, updated_at TEXT DEFAULT CURRENT_TIMESTAMP);
  CREATE TABLE template_versions (
    id INTEGER PRIMARY KEY, template_id INTEGER NOT NULL REFERENCES templates(id),
    version INTEGER NOT NULL, items TEXT NOT NULL, created_by TEXT NOT NULL DEFAULT '',
    created_at TEXT DEFAULT CURRENT_TIMESTAMP, UNIQUE (template_id, version));
  `,
  // Checkups and their results. A checkup points at the template version it ran, which
  // never changes. One result row per item; no row means "no answer yet".
  `
  CREATE TABLE checkups (
    id INTEGER PRIMARY KEY, stage TEXT NOT NULL DEFAULT 'intake' CHECK (stage IN ('intake', 'pickup')),
    pair_id INTEGER REFERENCES checkups(id),
    status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'completed')),
    template_id INTEGER NOT NULL REFERENCES templates(id), template_version INTEGER NOT NULL,
    brand TEXT NOT NULL DEFAULT '', model TEXT NOT NULL, imei_serial TEXT NOT NULL DEFAULT '',
    ticket_ref TEXT NOT NULL DEFAULT '', customer_name TEXT NOT NULL DEFAULT '', customer_phone TEXT NOT NULL DEFAULT '',
    created_by TEXT NOT NULL DEFAULT '', created_at TEXT DEFAULT CURRENT_TIMESTAMP,
    updated_at TEXT DEFAULT CURRENT_TIMESTAMP, completed_at TEXT);
  CREATE INDEX checkups_imei ON checkups(imei_serial);
  CREATE TABLE results (
    checkup_id INTEGER NOT NULL REFERENCES checkups(id), item_key TEXT NOT NULL,
    outcome TEXT CHECK (outcome IS NULL OR outcome IN ('pass', 'fail', 'not_tested', 'not_supported')),
    value REAL, note TEXT NOT NULL DEFAULT '', source TEXT NOT NULL DEFAULT 'staff' CHECK (source IN ('staff', 'device')),
    updated_by TEXT NOT NULL DEFAULT '', updated_at TEXT DEFAULT CURRENT_TIMESTAMP,
    PRIMARY KEY (checkup_id, item_key));
  `,
  // Test sessions: the one-time links behind the QR code that let the customer's phone run
  // the phone tests without a login. Only a hash of the token is stored. detail holds what
  // a phone test measured (for example the touch cells that never responded).
  `
  CREATE TABLE test_sessions (
    id INTEGER PRIMARY KEY, checkup_id INTEGER NOT NULL REFERENCES checkups(id),
    token_hash TEXT NOT NULL UNIQUE, created_by TEXT NOT NULL DEFAULT '',
    created_at TEXT DEFAULT CURRENT_TIMESTAMP, expires_at TEXT NOT NULL,
    opened_at TEXT, ended_at TEXT, end_reason TEXT, device_summary TEXT NOT NULL DEFAULT '');
  CREATE INDEX test_sessions_checkup ON test_sessions(checkup_id);
  ALTER TABLE results ADD COLUMN detail TEXT NOT NULL DEFAULT '{}';
  `,
  // Condition photos. The image bytes live in the photo store (src/media.js), in one bucket
  // per month; this table holds what the app needs to list and find them. damage_marks is
  // the list of marks staff put on the plain front and back outline of the device.
  `
  CREATE TABLE photos (
    id INTEGER PRIMARY KEY, checkup_id INTEGER NOT NULL REFERENCES checkups(id),
    slot TEXT NOT NULL, source TEXT NOT NULL DEFAULT 'staff' CHECK (source IN ('staff', 'device')),
    bucket TEXT NOT NULL, blob_key TEXT NOT NULL, bytes INTEGER NOT NULL, width INTEGER NOT NULL, height INTEGER NOT NULL,
    created_by TEXT NOT NULL DEFAULT '', created_at TEXT DEFAULT CURRENT_TIMESTAMP,
    UNIQUE (bucket, blob_key));
  CREATE INDEX photos_checkup ON photos(checkup_id);
  ALTER TABLE checkups ADD COLUMN damage_marks TEXT NOT NULL DEFAULT '[]';
  `,
  // Customer signature, locking and the audit log. A signed checkup is locked: signed_at is
  // set, and the triggers below refuse any change to it, its results, its signature or the
  // audit log, even from code that forgot to check. Corrections after signing are added
  // as notes in the audit log. photos.sha256 lets the signature cover the photo bytes.
  `
  ALTER TABLE checkups ADD COLUMN signed_at TEXT;
  ALTER TABLE photos ADD COLUMN sha256 TEXT NOT NULL DEFAULT '';
  CREATE TABLE signatures (
    id INTEGER PRIMARY KEY, checkup_id INTEGER NOT NULL UNIQUE REFERENCES checkups(id),
    signer_name TEXT NOT NULL, strokes TEXT NOT NULL, terms_text TEXT NOT NULL,
    content_hash TEXT NOT NULL, signed_by TEXT NOT NULL DEFAULT '', signed_at TEXT NOT NULL);
  CREATE TABLE audit_log (
    id INTEGER PRIMARY KEY, checkup_id INTEGER NOT NULL REFERENCES checkups(id),
    action TEXT NOT NULL CHECK (action IN ('completed', 'reopened', 'signed', 'note')),
    detail TEXT NOT NULL DEFAULT '', actor TEXT NOT NULL DEFAULT '', created_at TEXT DEFAULT CURRENT_TIMESTAMP);
  CREATE INDEX audit_log_checkup ON audit_log(checkup_id);
  CREATE TRIGGER signatures_no_update BEFORE UPDATE ON signatures BEGIN SELECT RAISE(ABORT, 'Signed checkups are locked'); END;
  CREATE TRIGGER signatures_no_delete BEFORE DELETE ON signatures BEGIN SELECT RAISE(ABORT, 'Signed checkups are locked'); END;
  CREATE TRIGGER audit_log_no_update BEFORE UPDATE ON audit_log BEGIN SELECT RAISE(ABORT, 'The audit log cannot be changed'); END;
  CREATE TRIGGER audit_log_no_delete BEFORE DELETE ON audit_log BEGIN SELECT RAISE(ABORT, 'The audit log cannot be changed'); END;
  CREATE TRIGGER checkups_locked BEFORE UPDATE ON checkups WHEN OLD.signed_at IS NOT NULL BEGIN SELECT RAISE(ABORT, 'Signed checkups are locked'); END;
  CREATE TRIGGER results_locked_insert BEFORE INSERT ON results WHEN (SELECT signed_at FROM checkups WHERE id = NEW.checkup_id) IS NOT NULL BEGIN SELECT RAISE(ABORT, 'Signed checkups are locked'); END;
  CREATE TRIGGER results_locked_update BEFORE UPDATE ON results WHEN (SELECT signed_at FROM checkups WHERE id = OLD.checkup_id) IS NOT NULL BEGIN SELECT RAISE(ABORT, 'Signed checkups are locked'); END;
  CREATE TRIGGER results_locked_delete BEFORE DELETE ON results WHEN (SELECT signed_at FROM checkups WHERE id = OLD.checkup_id) IS NOT NULL BEGIN SELECT RAISE(ABORT, 'Signed checkups are locked'); END;
  CREATE TRIGGER photos_locked_insert BEFORE INSERT ON photos WHEN (SELECT signed_at FROM checkups WHERE id = NEW.checkup_id) IS NOT NULL BEGIN SELECT RAISE(ABORT, 'Signed checkups are locked'); END;
  `,
  // Pickup checkups. A pickup checkup points at its signed intake checkup through pair_id;
  // each intake checkup has at most one. When an item passed at drop-off and does not pass
  // at pickup, staff write an explanation before the customer signs for the pickup. The
  // explanations are part of what the customer signs, so they lock with the checkup.
  `
  CREATE UNIQUE INDEX checkups_one_pickup ON checkups(pair_id) WHERE stage = 'pickup';
  CREATE TABLE pickup_explanations (
    checkup_id INTEGER NOT NULL REFERENCES checkups(id), item_key TEXT NOT NULL,
    text TEXT NOT NULL, written_by TEXT NOT NULL DEFAULT '', written_at TEXT NOT NULL,
    PRIMARY KEY (checkup_id, item_key));
  CREATE TRIGGER explanations_locked_insert BEFORE INSERT ON pickup_explanations WHEN (SELECT signed_at FROM checkups WHERE id = NEW.checkup_id) IS NOT NULL BEGIN SELECT RAISE(ABORT, 'Signed checkups are locked'); END;
  CREATE TRIGGER explanations_locked_update BEFORE UPDATE ON pickup_explanations WHEN (SELECT signed_at FROM checkups WHERE id = OLD.checkup_id) IS NOT NULL BEGIN SELECT RAISE(ABORT, 'Signed checkups are locked'); END;
  CREATE TRIGGER explanations_locked_delete BEFORE DELETE ON pickup_explanations WHEN (SELECT signed_at FROM checkups WHERE id = OLD.checkup_id) IS NOT NULL BEGIN SELECT RAISE(ABORT, 'Signed checkups are locked'); END;
  `,
  // Private share links for the customer's copy of a report. Only the SHA-256 of the code is
  // kept. A link is never deleted: it is revoked, and once revoked it stays revoked. What a
  // link shows (which checkup, with or without photos, until when) is fixed when it is made.
  `
  CREATE TABLE share_links (
    id INTEGER PRIMARY KEY, checkup_id INTEGER NOT NULL REFERENCES checkups(id),
    code_hash TEXT NOT NULL UNIQUE, with_photos INTEGER NOT NULL DEFAULT 0 CHECK (with_photos IN (0, 1)),
    expires_at TEXT, created_by TEXT NOT NULL DEFAULT '', created_at TEXT NOT NULL,
    revoked_at TEXT, revoked_by TEXT NOT NULL DEFAULT '', opened_count INTEGER NOT NULL DEFAULT 0, last_opened_at TEXT);
  CREATE INDEX share_links_checkup ON share_links(checkup_id);
  CREATE TRIGGER share_links_no_delete BEFORE DELETE ON share_links BEGIN SELECT RAISE(ABORT, 'Share links are revoked, never deleted'); END;
  CREATE TRIGGER share_links_fixed BEFORE UPDATE ON share_links
    WHEN NEW.checkup_id IS NOT OLD.checkup_id OR NEW.code_hash IS NOT OLD.code_hash OR NEW.with_photos IS NOT OLD.with_photos
      OR NEW.expires_at IS NOT OLD.expires_at OR NEW.created_at IS NOT OLD.created_at OR NEW.created_by IS NOT OLD.created_by
      OR (OLD.revoked_at IS NOT NULL AND (NEW.revoked_at IS NOT OLD.revoked_at OR NEW.revoked_by IS NOT OLD.revoked_by))
    BEGIN SELECT RAISE(ABORT, 'Share links are revoked, never deleted'); END;
  `,
  // The keep-photos rule. When a photo's bytes are removed under the shop's rule, its row
  // stays with purged_at set, so the signed record (which covers the SHA-256, not the bytes)
  // still checks. On a signed checkup the only change allowed to a photo row is setting
  // purged_at once, and a signed photo row is never deleted.
  `
  ALTER TABLE photos ADD COLUMN purged_at TEXT;
  CREATE INDEX photos_created ON photos(created_at) WHERE purged_at IS NULL;
  CREATE TRIGGER photos_locked_update BEFORE UPDATE ON photos
    WHEN (SELECT signed_at FROM checkups WHERE id = OLD.checkup_id) IS NOT NULL
      AND NOT (OLD.purged_at IS NULL AND NEW.purged_at IS NOT NULL
        AND NEW.id IS OLD.id AND NEW.checkup_id IS OLD.checkup_id AND NEW.slot IS OLD.slot AND NEW.source IS OLD.source
        AND NEW.bucket IS OLD.bucket AND NEW.blob_key IS OLD.blob_key AND NEW.bytes IS OLD.bytes AND NEW.width IS OLD.width
        AND NEW.height IS OLD.height AND NEW.sha256 IS OLD.sha256 AND NEW.created_by IS OLD.created_by AND NEW.created_at IS OLD.created_at)
    BEGIN SELECT RAISE(ABORT, 'Signed checkups are locked'); END;
  CREATE TRIGGER photos_locked_delete BEFORE DELETE ON photos WHEN (SELECT signed_at FROM checkups WHERE id = OLD.checkup_id) IS NOT NULL BEGIN SELECT RAISE(ABORT, 'Signed checkups are locked'); END;
  `,
  // Webhooks, the shop's outgoing connector, and their delivery log (src/webhooks.js).
  // There is one connector type and no column for a supplier. next_attempt_at is in ms.
  `
  CREATE TABLE webhooks (
    id INTEGER PRIMARY KEY,
    name TEXT NOT NULL DEFAULT '',
    url TEXT NOT NULL,
    events TEXT NOT NULL DEFAULT '["*"]',
    secret TEXT NOT NULL,
    active INTEGER NOT NULL DEFAULT 1 CHECK (active IN (0, 1)),
    created_by TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  );
  CREATE TABLE webhook_deliveries (
    id INTEGER PRIMARY KEY,
    webhook_id INTEGER NOT NULL,
    event TEXT NOT NULL,
    event_id TEXT NOT NULL,
    payload TEXT NOT NULL,
    state TEXT NOT NULL DEFAULT 'pending' CHECK (state IN ('pending', 'delivered', 'failed')),
    attempts INTEGER NOT NULL DEFAULT 0,
    next_attempt_at INTEGER,
    last_status INTEGER,
    last_error TEXT NOT NULL DEFAULT '',
    last_duration_ms INTEGER,
    last_attempt_at TEXT,
    attempt_log TEXT NOT NULL DEFAULT '[]',
    created_at TEXT NOT NULL
  );
  CREATE INDEX webhook_deliveries_due ON webhook_deliveries(next_attempt_at) WHERE state = 'pending';
  CREATE INDEX webhook_deliveries_hook ON webhook_deliveries(webhook_id, id);
  `,
  // The OpenRepairPOS link (src/openrepairpos.js): one row with the shop's own address and
  // API key, and the outbox of sends to tickets. A send is a log entry, not part of the
  // signed record: only its state columns change, never what it is for or what it carries.
  // next_attempt_at is in ms.
  `
  CREATE TABLE pos_link (
    id INTEGER PRIMARY KEY CHECK (id = 1),
    url TEXT NOT NULL DEFAULT '',
    api_key TEXT NOT NULL DEFAULT '',
    note_type TEXT NOT NULL DEFAULT 'internal' CHECK (note_type IN ('internal', 'diagnostic')),
    active INTEGER NOT NULL DEFAULT 0 CHECK (active IN (0, 1)),
    updated_by TEXT NOT NULL DEFAULT '',
    updated_at TEXT
  );
  CREATE TABLE pos_pushes (
    id INTEGER PRIMARY KEY,
    checkup_id INTEGER NOT NULL,
    ticket_ref TEXT NOT NULL,
    reason TEXT NOT NULL CHECK (reason IN ('signed', 'staff')),
    payload TEXT NOT NULL,
    state TEXT NOT NULL DEFAULT 'pending' CHECK (state IN ('pending', 'sent', 'failed')),
    step INTEGER NOT NULL DEFAULT 0,
    ticket_id INTEGER,
    attempts INTEGER NOT NULL DEFAULT 0,
    next_attempt_at INTEGER,
    last_error TEXT NOT NULL DEFAULT '',
    last_attempt_at TEXT,
    sent_at TEXT,
    attempt_log TEXT NOT NULL DEFAULT '[]',
    created_by TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL
  );
  CREATE INDEX pos_pushes_due ON pos_pushes(next_attempt_at) WHERE state = 'pending';
  CREATE INDEX pos_pushes_checkup ON pos_pushes(checkup_id, id);
  CREATE TRIGGER pos_pushes_fixed BEFORE UPDATE ON pos_pushes
    WHEN NEW.id IS NOT OLD.id OR NEW.checkup_id IS NOT OLD.checkup_id OR NEW.ticket_ref IS NOT OLD.ticket_ref OR NEW.reason IS NOT OLD.reason
      OR NEW.payload IS NOT OLD.payload OR NEW.created_by IS NOT OLD.created_by OR NEW.created_at IS NOT OLD.created_at
    BEGIN SELECT RAISE(ABORT, 'A send to OpenRepairPOS cannot be changed'); END;
  `,
  // Remote self-test: a phone test link the customer opens at home before drop-off. mode
  // tells it apart from the QR code at the counter, and results.remote marks an answer the
  // customer's phone sent through such a link, so the report can say so.
  `
  ALTER TABLE test_sessions ADD COLUMN mode TEXT NOT NULL DEFAULT 'counter' CHECK (mode IN ('counter', 'remote'));
  ALTER TABLE results ADD COLUMN remote INTEGER NOT NULL DEFAULT 0 CHECK (remote IN (0, 1));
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

// Small private store for values the app keeps for itself.
const kvGet = (key) => get('SELECT value FROM kv WHERE key = ?', key)?.value ?? null;
const kvSet = (key, value) => run('INSERT INTO kv (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value', key, String(value));

const schemaVersion = () => Number(get('SELECT version FROM schema_version WHERE id = 1').version);

module.exports = { setDriver, all, get, run, tx, migrate, schemaVersion, kvGet, kvSet, MIGRATIONS };
