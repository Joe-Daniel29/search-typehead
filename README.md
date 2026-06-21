# Search Typeahead System
**Demo** - https://drive.google.com/file/d/1kL7jFS4KSM5ja0o85tQ6fvEVLxp2Lzmx/view?usp=sharing
<img width="1468" height="592" alt="image" src="https://github.com/user-attachments/assets/318f7e43-ca59-4f2c-a7dc-3b2ac48c0d07" />

A prefix-suggestion search system with search-count tracking, a distributed cache
using **consistent hashing**, **trending** (recency-aware) ranking, and **batched**
write-backs.

## Features (mapped to the rubric)

| Requirement | Where |
|---|---|
| Dataset ingestion (>100k rows) | `backend/src/ingest.js` (333,333 rows) |
| `GET /suggest` — prefix matches, sorted by count, top 10 | `backend/src/trie.js`, `server.js` |
| `POST /search` — dummy response + count update | `backend/src/server.js`, `batch.js` |
| Distributed cache w/ consistent hashing | `backend/src/ring.js`, `cache.js` |
| Trending searches (recency ranking) | `backend/src/recency.js` |
| Batch writes | `backend/src/batch.js` |
| Frontend (debounce, dropdown, keyboard nav, trending) | `frontend/src/App.jsx` |

## Architecture

```
                    ┌─────────────────────────────────────────────┐
   Browser          │                 Backend (Fastify)            │
  ┌────────┐        │                                              │
  │ React  │ GET /suggest   ┌──────────┐  miss   ┌─────────────┐   │
  │  +Vite │───────────────▶│  Cache   │────────▶│    Trie     │   │
  │        │◀───────────────│ (aside)  │◀────────│ (in-memory) │   │
  └────────┘   suggestions  └────┬─────┘  compute └──────▲──────┘   │
       │                         │ consistent-hash ring   │ rebuild │
       │ POST /search            │ (150 vnodes/node)      │ on boot │
       ▼                    ┌────┴────┬─────────┐    ┌────┴──────┐  │
  ┌─────────┐  enqueue      │ redis1  │ redis2  │..  │  SQLite   │  │
  │ batch   │◀──────────────┤ :6379   │ :6380   │    │ (durable) │  │
  │ queue   │  flush(2s/100)└─────────┴─────────┘    └───────────┘  │
  └─────────┘  → SQLite + trie.increment + recordActivity + invalidate
                    └─────────────────────────────────────────────┘
```

**Two-tier data model.** SQLite is the durable source of truth. The trie is a
read-optimized in-memory index *rebuilt from SQLite on boot* — if the process
dies we lose nothing, we just reload. The Redis layer is a third tier: it skips
recomputation for *hot* prefixes specifically.

## Tech stack

- **Backend:** Node.js + Fastify, `better-sqlite3` (durable store), `ioredis`.
- **Cache:** 3 independent Redis nodes + a hand-written consistent-hashing ring.
- **Frontend:** React + Vite.

## Setup — local (Windows)

> Local Redis uses a portable Windows build placed in `./redis/` (a
> `redis-server.exe`, e.g. from the `tporadowski/redis` releases). It's
> git-ignored — on a fresh clone, drop the binaries there, or just use Docker.

```powershell
# 1. Start the 3 Redis cache nodes (portable build, no Docker needed)
./scripts/start-redis.ps1

# 2. Backend
cd backend
npm install
npm run ingest      # loads count_1w.txt -> SQLite (one-time, idempotent)
npm start           # http://localhost:3000

# 3. Frontend (new terminal)
cd frontend
npm install
npm run dev         # http://localhost:5173
```

Stop Redis with `./scripts/stop-redis.ps1`.

## Setup — Docker (portable, any machine)

```bash
docker compose up --build
# frontend -> http://localhost:8080 , backend -> http://localhost:3000
```

Brings up 3 `redis:7` containers + backend + frontend. The only difference from
local dev is the `CACHE_NODES` env var (compose points it at the redis services);
the application code is identical. *Authored without Docker on the dev machine —
validate on a Docker-enabled host.*

## Dataset

Google Web Trillion Word Corpus unigram counts (Norvig's `count_1w.txt`):
333,333 rows of `word <TAB> count`. The occurrence count is the popularity signal.
Ingestion normalizes (trim + lowercase + collapse whitespace) and inserts in a
single transaction; an `ON CONFLICT` upsert merges any normalization collisions.

## API

| Method | Endpoint | Description |
|---|---|---|
| GET | `/suggest?q=<prefix>` | Top 10 prefix matches by count. Cache-aside. |
| GET | `/suggest?q=<prefix>&mode=trending` | Blended count + recency ranking (uncached). |
| POST | `/search` `{ "query": "..." }` | Records search (batched). Returns `{ "message": "Searched" }`. |
| GET | `/trending` | Top queries by decayed recent activity. |
| GET | `/cache/debug?prefix=<x>` | Which node owns the prefix + whether it's cached. |
| GET | `/stats` | Batch-writer + cache hit-rate counters. |
| GET | `/health` | Liveness. |

## Consistent hashing

Keys and nodes are hashed onto a 2³² ring; a key belongs to the first node
clockwise. Each physical node owns **150 virtual nodes** so load is even and a
departing node's keys spread across many neighbours instead of one.

`node backend/src/ring-demo.js` output:

```
Distribution across 3 nodes:  33.4% / 34.9% / 31.7%   (even, thanks to vnodes)
Removed 1 of 3 nodes -> 31.7% of keys remapped         (only the dead node's keys)
Naive hash % N        -> 66.6% remapped going 3 -> 2   (the stampede we avoid)
```

## Batch writes

`POST /search` enqueues the query and returns immediately. A worker flushes every
**2s or at 100 queued items**, aggregating duplicates (N searches → one `+N`
upsert) inside a single transaction, then updating the trie, recency buckets, and
invalidating affected cache keys.

**Failure trade-off:** the queue is in-memory, so a crash before a flush loses
those increments. Mitigations: WAL is enabled; shorten the flush interval (less
loss, more writes); or persist the queue to an append-only log / Redis list and
replay on restart. For this assignment we accept eventual consistency with a small
flush window.

## Trending / recency ranking

Searches go into hourly buckets. Recency = Σ `count × e^(−λ·ageHours)` with a
**6-hour half-life** over a **48-hour window**, so a one-time spike decays away
instead of permanently over-ranking. Blended score = `log10(1+count) + 2·recency`
(the `log10` stops billions-scale historical counts from drowning recent signal).
Trending results are computed fresh (never cached) because scores change hourly.

**Window trade-off:** longer window/half-life = smoother but slower to react;
shorter = fresher but noisier and more compute.

## Performance (measured: `node backend/src/perf.js`, 2000 requests)

| Metric | Value |
|---|---|
| p50 latency | 0.93 ms |
| p95 latency | 1.53 ms |
| p99 latency | 2.95 ms |
| Cache hit-rate | 99.5% (hot-prefix workload) |

The hit-rate reflects repeated hot prefixes; a uniform-random prefix mix would be
lower. Latency is dominated by the cache path; cold misses add the trie DFS + sort.

## Project structure

```
search-typehead/
├── backend/src/
│   ├── db.js        # SQLite + schema + shared normalize()
│   ├── ingest.js    # dataset -> SQLite (idempotent, transactional)
│   ├── trie.js      # in-memory prefix index
│   ├── ring.js      # consistent-hashing ring (vnodes)
│   ├── cache.js     # Redis clients + cache-aside + invalidation
│   ├── recency.js   # trending / decay scoring
│   ├── batch.js     # background batch-write worker
│   ├── server.js    # Fastify API
│   ├── ring-demo.js # consistent-hashing demonstration
│   └── perf.js      # latency / hit-rate benchmark
├── frontend/src/    # React + Vite UI
├── scripts/         # start/stop local Redis
└── docker-compose.yml
```
