// SQLite driver for Node.js 22.5+ (the SQLite that ships with Node, nothing to compile).
const { DatabaseSync } = require('node:sqlite');
const fs = require('node:fs');
const path = require('node:path');

function nodeDriver(file) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const db = new DatabaseSync(file);
  db.exec('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON;');
  let depth = 0; // nested tx() calls become savepoints
  return {
    all: (sql, p) => db.prepare(sql).all(...p),
    get: (sql, p) => db.prepare(sql).get(...p),
    run(sql, p) {
      const r = db.prepare(sql).run(...p);
      return { lastInsertRowid: Number(r.lastInsertRowid), changes: Number(r.changes) };
    },
    exec: (sql) => db.exec(sql),
    transaction(fn) {
      const name = `sp${depth}`;
      db.exec(depth === 0 ? 'BEGIN' : `SAVEPOINT ${name}`);
      depth++;
      try {
        const out = fn();
        depth--;
        db.exec(depth === 0 ? 'COMMIT' : `RELEASE ${name}`);
        return out;
      } catch (e) {
        depth--;
        db.exec(depth === 0 ? 'ROLLBACK' : `ROLLBACK TO ${name}`);
        throw e;
      }
    },
  };
}

module.exports = { nodeDriver };
