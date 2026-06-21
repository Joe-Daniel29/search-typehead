// Central config. Everything that differs between "local dev" and "inside
// Docker" is an environment variable, so the SAME code runs in both places.

// Cache nodes: a comma-separated host:port list.
//   - Local dev  -> the 3 portable Redis instances on localhost.
//   - Docker     -> compose sets CACHE_NODES=redis1:6379,redis2:6379,redis3:6379
const rawNodes =
  process.env.CACHE_NODES || 'localhost:6379,localhost:6380,localhost:6381';

export const CACHE_NODES = rawNodes.split(',').map((entry) => {
  const [host, port] = entry.trim().split(':');
  return { host, port: Number(port) };
});

// How long a cached suggestion list lives before it must be recomputed.
export const CACHE_TTL_SECONDS = Number(process.env.CACHE_TTL_SECONDS || 60);

// Virtual nodes per physical node on the consistent-hashing ring.
export const VNODES_PER_NODE = Number(process.env.VNODES_PER_NODE || 150);

export const PORT = Number(process.env.PORT || 3000);
