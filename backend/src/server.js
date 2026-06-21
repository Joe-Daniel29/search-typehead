import Fastify from 'fastify';
import cors from '@fastify/cors';
import { buildTrieFromDb } from './trie.js';
import { db, normalize } from './db.js';
import { cacheAside, nodeFor, isCached, getCacheStats } from './cache.js';
import { initBatchWriter, enqueueSearch, getBatchStats } from './batch.js';
import { loadActivityFromDb, getTrending, blendedScore } from './recency.js';
import { PORT } from './config.js';

const app = Fastify({ logger: true });

// Allow the Vite dev server (and the dockerized frontend) to call this API.
await app.register(cors, { origin: true });

// Build the in-memory index once, at boot, from the durable SQLite store.
const trie = buildTrieFromDb();

// Rebuild the recency buckets from the durable table.
loadActivityFromDb();

// Start the background batch-write worker (flushes the search queue to SQLite).
initBatchWriter(trie);

// GET /suggest?q=<prefix>
// Cache-aside over the consistent-hashing ring: hash prefix -> node -> check
// cache -> on miss compute from the trie and write back with a TTL.
app.get('/suggest', async (request) => {
  const raw = (request.query.q ?? '').toString();
  const prefix = normalize(raw);
  if (!prefix) return { query: raw, suggestions: [], cached: false };

  // Enhanced ranking: blend all-time count with decayed recent activity.
  // Computed fresh (not cached) because scores change every hour as activity
  // decays — caching them would serve stale rankings.
  if (request.query.mode === 'trending') {
    const ranked = trie
      .collect(prefix)
      .map((c) => ({ ...c, score: blendedScore(c.query, c.count) }))
      .sort((a, b) => b.score - a.score)
      .slice(0, 10);
    return { query: raw, mode: 'trending', suggestions: ranked, cached: false };
  }

  // Basic ranking: all-time count, served through the consistent-hash cache.
  const { value, hit, node } = await cacheAside(prefix, () =>
    trie.getSuggestions(prefix, 10),
  );
  return { query: raw, suggestions: value, cached: hit, node };
});

// GET /trending -> top queries by decayed recent activity (no prefix).
app.get('/trending', async () => ({ trending: getTrending(10) }));

// GET /popular -> top queries by all-time count (uses the count index).
const popularStmt = db.prepare(
  'SELECT query, count FROM queries ORDER BY count DESC LIMIT 10',
);
app.get('/popular', async () => ({ popular: popularStmt.all() }));

// POST /search  { query }  -> records the search (batched) and returns a dummy
// response. We do NOT write to SQLite synchronously here — we enqueue and the
// background worker flushes. The request returns immediately.
app.post('/search', async (request) => {
  const query = normalize((request.body?.query ?? '').toString());
  if (query) enqueueSearch(query);
  return { message: 'Searched' };
});

// GET /stats -> batch-writer + cache counters (for the performance report).
app.get('/stats', async () => ({ batch: getBatchStats(), cache: getCacheStats() }));

// GET /cache/debug?prefix=<x>  -> which node owns it + whether it's cached now.
app.get('/cache/debug', async (request) => {
  const prefix = normalize((request.query.prefix ?? '').toString());
  return { prefix, node: nodeFor(prefix), cached: await isCached(prefix) };
});

app.get('/health', async () => ({ ok: true }));

try {
  await app.listen({ port: PORT, host: '0.0.0.0' });
} catch (err) {
  app.log.error(err);
  process.exit(1);
}
