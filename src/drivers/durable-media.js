// Photo store for Cloudflare: one Media Durable Object per month (src/worker.mjs), each with
// its own built-in SQLite. A photo is one row; a row can hold up to 2 MB, and photos are
// limited to 1 MB before they get here.
function durableMediaStore(namespace) {
  const at = (bucket) => namespace.get(namespace.idFromName(bucket));
  return {
    async put(bucket, key, bytes) { await at(bucket).put(key, bytes.slice().buffer); },
    async get(bucket, key) {
      const data = await at(bucket).read(key);
      return data ? new Uint8Array(data) : null;
    },
    async del(bucket, key) { await at(bucket).remove(key); },
  };
}

// The body of the Media class, kept here so it can be read next to the store above.
// sql is ctx.storage.sql of that object.
function mediaTable(sql) {
  sql.exec('CREATE TABLE IF NOT EXISTS blobs (key TEXT PRIMARY KEY, data BLOB NOT NULL, created_at TEXT DEFAULT CURRENT_TIMESTAMP)');
  return {
    put(key, data) { sql.exec('INSERT OR REPLACE INTO blobs (key, data) VALUES (?, ?)', String(key), data); },
    read(key) { const r = sql.exec('SELECT data FROM blobs WHERE key = ?', String(key)).toArray()[0]; return r ? r.data : null; },
    remove(key) { sql.exec('DELETE FROM blobs WHERE key = ?', String(key)); },
  };
}

module.exports = { durableMediaStore, mediaTable };
