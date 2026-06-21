import { db } from './db.js';
import { invalidateQuery } from './cache.js';
import { recordActivity } from './recency.js';

// Flush triggers: whichever comes first.
const FLUSH_INTERVAL_MS = 2000; // time-based: bound staleness
const FLUSH_SIZE = 100;         // size-based: bound memory / burst latency

let queue = [];
let trieRef = null;
const stats = { enqueued: 0, flushes: 0, distinctRowsWritten: 0 };

const upsert = db.prepare(`
  INSERT INTO queries (query, count) VALUES (?, ?)
  ON CONFLICT(query) DO UPDATE SET count = count + excluded.count
`);

// One transaction for the whole batch (same amortization insight as ingest).
const applyBatch = db.transaction((entries) => {
  for (const [query, delta] of entries) upsert.run(query, delta);
});

export function initBatchWriter(trie) {
  trieRef = trie;
  setInterval(() => {
    if (queue.length > 0) flush();
  }, FLUSH_INTERVAL_MS);
}

export function enqueueSearch(query) {
  queue.push(query);
  stats.enqueued++;
  if (queue.length >= FLUSH_SIZE) flush();
}

function flush() {
  const batch = queue;
  queue = []; // swap out immediately so new searches collect into a fresh queue

  // Aggregate duplicates: N searches for the same query -> one +N write.
  const counts = new Map();
  for (const q of batch) counts.set(q, (counts.get(q) || 0) + 1);
  const entries = [...counts];

  // 1. durable store: one transaction, one row per DISTINCT query.
  applyBatch(entries);

  // 2. in-memory index + cache: reflect the change so suggestions update.
  for (const [query, delta] of entries) {
    trieRef.increment(query, delta);
    recordActivity(query, delta); // feed the trending/recency buckets
    invalidateQuery(query); // async, fire-and-forget
  }

  stats.flushes++;
  stats.distinctRowsWritten += entries.length;
}

export function getBatchStats() {
  return { ...stats, queued: queue.length };
}
