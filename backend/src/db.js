import Database from 'better-sqlite3';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

// Resolve the db file relative to THIS file, not the process cwd, so it works
// no matter which folder you launch the server / ingest script from.
const __dirname = dirname(fileURLToPath(import.meta.url));
const DB_PATH = join(__dirname, '..', 'data', 'typeahead.db');

export const db = new Database(DB_PATH);

// WAL (write-ahead logging): readers don't block the writer and vice-versa,
// and we fsync less often than the default rollback journal -> much faster
// bulk inserts. (Referenced again in Phase 5: WAL also shrinks the window of
// "increments lost on crash".)
db.pragma('journal_mode = WAL');

// Primary store schema. `query` is the PRIMARY KEY because:
//   (1) it dedupes — exactly one row per distinct query, and
//   (2) it's the upsert target for POST /search's insert-or-increment
//       (INSERT ... ON CONFLICT(query) ...), which is O(log n).
// count is INTEGER (SQLite stores it as a 64-bit integer).
db.exec(`
  CREATE TABLE IF NOT EXISTS queries (
    query TEXT PRIMARY KEY,
    count INTEGER NOT NULL
  );
`);

// Index on count so "top all-time popular" is a fast indexed scan, not a full
// sort of 333k rows on every request.
db.exec('CREATE INDEX IF NOT EXISTS idx_queries_count ON queries(count DESC);');

// Hourly activity buckets for trending. One row per (query, hour). This is the
// durable backing for the recency score; the in-memory copy is rebuilt from
// here on boot (same durability-vs-speed split as the trie).
db.exec(`
  CREATE TABLE IF NOT EXISTS query_activity (
    query TEXT NOT NULL,
    hour  INTEGER NOT NULL,
    count INTEGER NOT NULL,
    PRIMARY KEY (query, hour)
  );
`);

// Shared normalization — the ONLY definition. ingest, /suggest and /search all
// import this, so text typed in the box maps to the same key that was ingested.
// trim + lowercase, and collapse internal whitespace runs to a single space.
export function normalize(q) {
  return q.trim().toLowerCase().replace(/\s+/g, ' ');
}
