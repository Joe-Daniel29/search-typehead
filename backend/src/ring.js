import { createHash } from 'node:crypto';
import { VNODES_PER_NODE } from './config.js';

// Hash an arbitrary string to a position on a 0 .. 2^32-1 ring.
// (md5 is fine here — we want good *distribution*, not cryptographic security.)
function hashToInt(key) {
  const hex = createHash('md5').update(key).digest('hex').slice(0, 8); // 32 bits
  return parseInt(hex, 16);
}

export class ConsistentHashRing {
  constructor(nodeIds = [], vnodes = VNODES_PER_NODE) {
    this.vnodes = vnodes;
    this.ring = []; // sorted array of { hash, nodeId }
    for (const id of nodeIds) this.addNode(id);
  }

  // Place a physical node at `vnodes` positions around the ring so its load is
  // spread evenly and, when it leaves, its arcs hand off to many neighbours.
  addNode(nodeId) {
    for (let i = 0; i < this.vnodes; i++) {
      this.ring.push({ hash: hashToInt(`${nodeId}#${i}`), nodeId });
    }
    this.ring.sort((a, b) => a.hash - b.hash);
  }

  removeNode(nodeId) {
    this.ring = this.ring.filter((v) => v.nodeId !== nodeId);
  }

  // The core operation: hash the key, then walk CLOCKWISE to the first vnode
  // whose position is >= the key's position. Binary search does the walk in
  // O(log V). If the key is past the last vnode, it wraps to the first (0).
  getNode(key) {
    if (this.ring.length === 0) return null;
    const h = hashToInt(key);
    if (h > this.ring[this.ring.length - 1].hash) return this.ring[0].nodeId; // wrap

    let lo = 0;
    let hi = this.ring.length - 1;
    let ans = 0;
    while (lo <= hi) {
      const mid = (lo + hi) >> 1;
      if (this.ring[mid].hash >= h) {
        ans = mid;
        hi = mid - 1;
      } else {
        lo = mid + 1;
      }
    }
    return this.ring[ans].nodeId;
  }
}
