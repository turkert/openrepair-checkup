// All business logic lives here. Routes in api.js stay thin.
const db = require('./db');
const { version } = require('../package.json');

// Throw this for anything the user can fix. The API returns its message and status.
class AppError extends Error {
  constructor(message, status = 400) { super(message); this.status = status; }
}

// Used by /health and, later, by the admin health page. Each check is "ok" or a short reason.
// It reports nothing about the shop or its data.
function health() {
  const checks = {};
  try {
    const at = db.schemaVersion();
    checks.database = at === db.MIGRATIONS.length ? 'ok' : `schema at ${at}, expected ${db.MIGRATIONS.length}`;
  } catch {
    checks.database = 'not reachable';
  }
  const ok = Object.values(checks).every((v) => v === 'ok');
  return { ok, version, checks };
}

module.exports = { AppError, health };
