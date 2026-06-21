// Demonstrates WHY consistent hashing + virtual nodes beats naive hash % N.
// Run: node src/ring-demo.js   (pure logic — no Redis needed)
import { createHash } from 'node:crypto';
import { ConsistentHashRing } from './ring.js';

const NODES = ['localhost:6379', 'localhost:6380', 'localhost:6381'];
const SAMPLES = 100_000;
const keys = Array.from({ length: SAMPLES }, (_, i) => `prefix:${i}`);

// --- 1. Load distribution across the 3 nodes -------------------------------
const ring = new ConsistentHashRing(NODES);
const dist = {};
const original = new Map();
for (const k of keys) {
  const node = ring.getNode(k);
  dist[node] = (dist[node] || 0) + 1;
  original.set(k, node);
}
console.log('Distribution across 3 nodes (virtual nodes = even load):');
for (const n of NODES) console.log(`  ${n}: ${((100 * dist[n]) / SAMPLES).toFixed(1)}%`);

// --- 2. Remove one node: how many keys move? -------------------------------
ring.removeNode('localhost:6381');
let moved = 0;
for (const k of keys) if (ring.getNode(k) !== original.get(k)) moved++;
console.log(
  `\nRemoved 1 of 3 nodes -> ${((100 * moved) / SAMPLES).toFixed(1)}% of keys remapped`,
);
console.log('  (ideal ~33%: only the dead node\'s keys move, the rest stay put)');

// --- 3. Naive hash % N for contrast ----------------------------------------
const mod = (key, n) =>
  parseInt(createHash('md5').update(key).digest('hex').slice(0, 8), 16) % n;
let movedMod = 0;
for (const k of keys) if (mod(k, 3) !== mod(k, 2)) movedMod++;
console.log(
  `\nNaive hash % N -> ${((100 * movedMod) / SAMPLES).toFixed(1)}% remapped going 3 -> 2 nodes`,
);
console.log('  (this is the cache-stampede consistent hashing exists to prevent)');
