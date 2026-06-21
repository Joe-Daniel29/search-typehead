import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { db, normalize } from './db.js';

const __dirname = dirname(fileURLToPath(import.meta.url));
const DATA_FILE = join(__dirname, '..', 'data', 'count_1w.txt');

// Idempotency guard: makes re-runs (e.g. every Docker container restart) safe.
// Without this, the ON CONFLICT "count = count + excluded.count" upsert would
// DOUBLE every count on a second run.
const existing = db.prepare('SELECT COUNT(*) AS n FROM queries').get().n;
if (existing > 0) {
  console.log(`queries table already has ${existing} rows — skipping ingest.`);
  process.exit(0);
}

// Each line of count_1w.txt looks like:  word<TAB>count
// We split on any whitespace and take the first two tokens.
const text = readFileSync(DATA_FILE, 'utf8');
const lines = text.split('\n');

// Insert-or-merge. ON CONFLICT handles the case where two RAW words normalize
// to the same key (e.g. "The" and "the") — we add their counts together rather
// than letting the second insert fail or overwrite.
const upsert = db.prepare(`
  INSERT INTO queries (query, count) VALUES (?, ?)
  ON CONFLICT(query) DO UPDATE SET count = count + excluded.count
`);

// All inserts in ONE transaction. Without this, better-sqlite3 auto-commits
// (an fsync) per row — 333k fsyncs = very slow. One transaction = one commit.
// This is the SAME insight as Phase 5 batch writes: amortize the expensive
// durable write across many logical operations.
const ingestAll = db.transaction((rows) => {
  for (const [query, count] of rows) upsert.run(query, count);
});

const rows = [];
let skipped = 0;
for (const line of lines) {
  if (!line.trim()) continue;                 // blank lines
  const parts = line.split(/\s+/);
  const query = normalize(parts[0] ?? '');
  const count = Number(parts[1]);
  if (!query || !Number.isFinite(count)) {    // garbage lines
    skipped++;
    continue;
  }
  rows.push([query, count]);
}

const t0 = performance.now();
ingestAll(rows);
const ms = (performance.now() - t0).toFixed(0);

const total = db.prepare('SELECT COUNT(*) AS n FROM queries').get().n;
console.log(`Ingested ${rows.length} rows (skipped ${skipped}) in ${ms}ms.`);
console.log(`Table now has ${total} distinct queries.`);
