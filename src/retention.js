// The keep-photos rule. The shop sets photo_retention_months in its settings (0, the
// default, keeps photos until the shop deletes them). Once a day (a Cron Trigger on
// Cloudflare, a timer on Node.js) the rule removes the bytes of photos older than that many
// calendar months from the photo store.
//
// The photo's row stays with purged_at set: its slot, size and SHA-256 are kept, so the
// customer's signed record (which covers the SHA-256, not the bytes) still checks. Each
// checkup that lost photos gets one note in its history saying how many and why.
const db = require('./db');
const media = require('./media');
const C = require('./checkups');
const { getSettings } = require('./services');

const BATCH = 200; // photos per run; the next run carries on
const ACTOR = 'Keep-photos rule';
const LAST_RUN = 'retention_last_run';

// Photos taken before this moment are due. Calendar months: one month before 31 March is
// 28 or 29 February, never 3 March.
function cutoff(months, now = new Date()) {
  const d = new Date(now.getTime());
  const day = d.getUTCDate();
  d.setUTCDate(1);
  d.setUTCMonth(d.getUTCMonth() - months);
  const last = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0)).getUTCDate();
  d.setUTCDate(Math.min(day, last));
  return d;
}

// photos.created_at is SQLite's CURRENT_TIMESTAMP, 'YYYY-MM-DD HH:MM:SS' in UTC.
const sqlTime = (d) => d.toISOString().slice(0, 19).replace('T', ' ');

const monthsSetting = () => Number(getSettings().photo_retention_months) || 0;

function lastRun() {
  try { return JSON.parse(db.kvGet(LAST_RUN) || 'null'); } catch { return null; }
}

// For the Export page: the rule, how many photos are due now, kept and removed so far.
function status(now = new Date()) {
  const months = monthsSetting();
  const cut = months ? cutoff(months, now) : null;
  const n = (sql, ...p) => Number(db.get(sql, ...p).n);
  return {
    months,
    cutoff: cut ? cut.toISOString() : null,
    due: cut ? n('SELECT COUNT(*) AS n FROM photos WHERE purged_at IS NULL AND created_at < ?', sqlTime(cut)) : 0,
    kept: n('SELECT COUNT(*) AS n FROM photos WHERE purged_at IS NULL'),
    removed: n('SELECT COUNT(*) AS n FROM photos WHERE purged_at IS NOT NULL'),
    last_run: lastRun(),
  };
}

// Runs the rule once. by says what started it: 'schedule', or the name of the admin who
// pressed Run it now. Returns how many photos were removed and whether more are due.
async function run({ now = new Date(), by = 'schedule' } = {}) {
  const months = monthsSetting();
  const out = { months, removed: 0, more: false, checkups: 0 };
  if (months) {
    const cut = sqlTime(cutoff(months, now));
    const due = db.all('SELECT id, checkup_id, bucket, blob_key FROM photos WHERE purged_at IS NULL AND created_at < ? ORDER BY id LIMIT ?', cut, BATCH + 1);
    out.more = due.length > BATCH;
    const per = new Map();
    for (const p of due.slice(0, BATCH)) {
      // The bytes go first. If that fails the row is left as it was and the next run tries again.
      try { await media.del(p.bucket, p.blob_key); } catch { out.more = true; continue; }
      const r = db.run('UPDATE photos SET purged_at = ? WHERE id = ? AND purged_at IS NULL', now.toISOString(), p.id);
      if (r.changes) { out.removed++; per.set(p.checkup_id, (per.get(p.checkup_id) || 0) + 1); }
    }
    for (const [checkupId, count] of per) {
      C.audit(checkupId, 'note', `${count} photo${count === 1 ? '' : 's'} removed under the keep-photos rule (${months} month${months === 1 ? '' : 's'}). Their SHA-256 values are kept, so the signed record still checks.`, ACTOR);
    }
    out.checkups = per.size;
  }
  db.kvSet(LAST_RUN, JSON.stringify({ at: now.toISOString(), by: String(by).slice(0, 100), removed: out.removed, more: out.more }));
  return out;
}

module.exports = { BATCH, ACTOR, cutoff, status, run };
