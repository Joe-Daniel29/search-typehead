// Measures /suggest latency (p50/p95/p99) and reports the cache hit rate.
// Usage: node src/perf.js   (server must be running on :3000)
const BASE = process.env.BASE || 'http://localhost:3000';
const N = 2000;

// A spread of prefixes; repeats let the cache warm up so hit-rate is realistic.
const seeds = ['a', 'in', 'the', 'pro', 'com', 'inte', 'app', 'sys', 'data', 'qu'];
const prefixes = Array.from({ length: N }, (_, i) => seeds[i % seeds.length]);

const times = [];
for (const p of prefixes) {
  const t0 = performance.now();
  await fetch(`${BASE}/suggest?q=${p}`);
  times.push(performance.now() - t0);
}

times.sort((a, b) => a - b);
const pct = (q) => times[Math.floor(q * times.length)].toFixed(2);

console.log(`Requests:      ${N}`);
console.log(`p50 latency:   ${pct(0.5)} ms`);
console.log(`p95 latency:   ${pct(0.95)} ms`);
console.log(`p99 latency:   ${pct(0.99)} ms`);

const stats = await (await fetch(`${BASE}/stats`)).json();
console.log('Cache:', JSON.stringify(stats.cache));
