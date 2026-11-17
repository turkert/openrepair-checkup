// All business logic lives here. Routes in api.js stay thin.
const db = require('./db');
const parts = require('./parts');
const { version } = require('../package.json');

// Throw this for anything the user can fix. The API returns its message and status.
class AppError extends Error {
  constructor(message, status = 400) { super(message); this.status = status; }
}

// Runs once when the app starts, on both runtimes. A copy whose parts module is missing
// or altered refuses to start.
function startup() {
  db.migrate();
  parts.selfCheck();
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

// The fixed part categories a template item can point at.
const partCategories = () => parts.categories();

// The "find this part" link for a model and a part category. Only those two values are
// read; anything else a caller sends is ignored.
const partLink = (model, category) => parts.findPart(model, category);

module.exports = { AppError, version, startup, health, partCategories, partLink };
