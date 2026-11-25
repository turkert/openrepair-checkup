// Photo store for Node.js: a second SQLite file next to the main database, with one row per
// photo. The bucket column plays the part of the monthly Durable Object on Cloudflare.
const { DatabaseSync } = require('node:sqlite');
const fs = require('node:fs');
const path = require('node:path');

function nodeMediaStore(file) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const db = new DatabaseSync(file);
  db.exec(`PRAGMA journal_mode = WAL;
    CREATE TABLE IF NOT EXISTS blobs (bucket TEXT NOT NULL, key TEXT NOT NULL, data BLOB NOT NULL,
      created_at TEXT DEFAULT CURRENT_TIMESTAMP, PRIMARY KEY (bucket, key));`);
  return {
    async put(bucket, key, bytes) { db.prepare('INSERT OR REPLACE INTO blobs (bucket, key, data) VALUES (?, ?, ?)').run(bucket, key, bytes); },
    async get(bucket, key) {
      const r = db.prepare('SELECT data FROM blobs WHERE bucket = ? AND key = ?').get(bucket, key);
      return r ? new Uint8Array(r.data) : null;
    },
    async del(bucket, key) { db.prepare('DELETE FROM blobs WHERE bucket = ? AND key = ?').run(bucket, key); },
  };
}

module.exports = { nodeMediaStore };
