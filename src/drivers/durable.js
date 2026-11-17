// SQLite driver for Cloudflare: the SQLite storage built into a Durable Object.
// It is synchronous, so the business logic is the same as on Node.js.
function durableDriver(storage) {
  const sql = storage.sql;
  let depth = 0;
  return {
    all: (q, p) => sql.exec(q, ...p).toArray(),
    get: (q, p) => sql.exec(q, ...p).toArray()[0],
    run(q, p) {
      const cursor = sql.exec(q, ...p);
      cursor.toArray(); // drain the cursor so the statement finishes
      const id = sql.exec('SELECT last_insert_rowid() AS id').toArray()[0].id;
      return { lastInsertRowid: Number(id), changes: cursor.rowsWritten };
    },
    exec: (q) => { sql.exec(q).toArray(); },
    // Durable Objects do not allow BEGIN or SAVEPOINT. transactionSync wraps the outermost
    // call; an error anywhere inside rolls the whole thing back.
    transaction(fn) {
      if (depth > 0) return fn();
      depth++;
      try { return storage.transactionSync(fn); } finally { depth--; }
    },
  };
}

module.exports = { durableDriver };
