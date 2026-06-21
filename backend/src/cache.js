import Redis from 'ioredis';
import { CACHE_NODES, CACHE_TTL_SECONDS } from './config.js';
import { ConsistentHashRing } from './ring.js';

// One Redis client per physical node, keyed by "host:port".
const clients = new Map();
for (const { host, port } of CACHE_NODES) {
  const id = `${host}:${port}`;
  clients.set(
    id,
    new Redis({ host, port, maxRetriesPerRequest: 2, enableOfflineQueue: true }),
  );
}

// The ring is built over the physical node ids; it decides which node owns a key.
const ring = new ConsistentHashRing([...clients.keys()]);

const keyFor = (prefix) => `suggest:${prefix}`;

// Hit-rate metrics for the performance report.
const metrics = { hits: 0, misses: 0 };
export function getCacheStats() {
  const total = metrics.hits + metrics.misses;
  return {
    ...metrics,
    hitRate: total ? Number((metrics.hits / total).toFixed(3)) : 0,
  };
}

// Which node owns this prefix (used by /cache/debug and invalidation).
export function nodeFor(prefix) {
  return ring.getNode(prefix);
}

// Cache-aside read:
//   1. route the prefix to its node via the ring
//   2. try the cache; on HIT return the cached value
//   3. on MISS, run compute(), write it back with a TTL, return it
// Redis errors never break suggestions — we just fall through to compute().
export async function cacheAside(prefix, compute) {
  const nodeId = ring.getNode(prefix);
  const client = clients.get(nodeId);
  const key = keyFor(prefix);

  try {
    const cached = await client.get(key);
    if (cached !== null) {
      metrics.hits++;
      return { value: JSON.parse(cached), hit: true, node: nodeId };
    }
  } catch {
    /* cache down -> treat as miss */
  }

  metrics.misses++;
  const value = compute();
  try {
    await client.set(key, JSON.stringify(value), 'EX', CACHE_TTL_SECONDS);
  } catch {
    /* best-effort write */
  }
  return { value, hit: false, node: nodeId };
}

// When `query`'s count changes, every prefix of it (i, in, int, ...) may now
// have a stale cached suggestion list. Delete them all. Deletes are grouped
// per owning node and pipelined so it's a few round-trips, not one-per-prefix.
export async function invalidateQuery(query) {
  const pipelines = new Map();
  for (let i = 1; i <= query.length; i++) {
    const prefix = query.slice(0, i);
    const nodeId = ring.getNode(prefix);
    if (!pipelines.has(nodeId)) pipelines.set(nodeId, clients.get(nodeId).pipeline());
    pipelines.get(nodeId).del(keyFor(prefix));
  }
  try {
    await Promise.all([...pipelines.values()].map((p) => p.exec()));
  } catch {
    /* best effort */
  }
}

// Is this prefix currently cached on its owning node? (debug endpoint)
export async function isCached(prefix) {
  const nodeId = ring.getNode(prefix);
  try {
    return (await clients.get(nodeId).exists(keyFor(prefix))) === 1;
  } catch {
    return false;
  }
}

export { ring, clients };
