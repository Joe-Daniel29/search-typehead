import { db, normalize } from './db.js';

// One node = one character position in the tree.
class TrieNode {
  constructor() {
    this.children = new Map(); // char -> TrieNode
    this.isWord = false;       // true if a real query ends exactly here
    this.word = null;          // the full normalized query string (only on terminal nodes)
    this.count = 0;            // that query's count (only on terminal nodes)
  }
}

export class Trie {
  constructor() {
    this.root = new TrieNode();
  }

  // Insert one query and its count into the tree.
  //
  // TODO (you write this):
  //   start at this.root.
  //   for each character of `query`:
  //       if the current node has no child for that char, create one.
  //       move into that child.
  //   when characters are exhausted, you are on the terminal node:
  //       mark it isWord = true, and store word + count on it.
  insert(query, count) {
    let node = this.root;
    for (const ch of query) {
      if (!node.children.has(ch)) node.children.set(ch, new TrieNode());
      node = node.children.get(ch);
    }
    node.isWord = true;
    node.word = query;
    node.count = count;
  }

  // Add `delta` to a query's count, creating the path/terminal if it's new.
  // Used by the batch writer so live searches are reflected in suggestions.
  increment(query, delta) {
    let node = this.root;
    for (const ch of query) {
      if (!node.children.has(ch)) node.children.set(ch, new TrieNode());
      node = node.children.get(ch);
    }
    if (!node.isWord) {
      node.isWord = true;
      node.word = query;
      node.count = 0;
    }
    node.count += delta;
  }

  // Return up to `limit` suggestions for `prefix`, sorted by count DESC.
  //
  // TODO (you write this):
  //   1. normalize(prefix). If it's empty -> decide what to return (see note).
  //   2. WALK: from root, follow one child per character of the prefix.
  //        if at any point the child doesn't exist -> no matches -> return [].
  //   3. COLLECT: from the node you landed on, DFS the whole subtree and gather
  //        every terminal node's { word, count } into an array.
  //        (a small recursive helper is the clean way to do this.)
  //   4. SORT that array by count DESC, then slice the first `limit`.
  //
  // Edge cases the rubric checks: empty prefix, no-match prefix, mixed case
  //   (normalize already handles case). Decide: empty prefix -> [] is simplest
  //   and defensible ("nothing typed yet, nothing to suggest").
  // Collect EVERY {query, count} whose key starts with `prefix`, unranked.
  // (Shared by basic ranking and trending ranking.)
  collect(prefix) {
    const p = normalize(prefix);
    if (!p) return [];

    // WALK to the prefix node.
    let node = this.root;
    for (const ch of p) {
      node = node.children.get(ch);
      if (!node) return []; // a char had no child -> no query has this prefix
    }

    // COLLECT terminals under it. Iterative DFS (explicit stack) so a very long
    // word can't blow the call stack.
    const results = [];
    const stack = [node];
    while (stack.length > 0) {
      const n = stack.pop();
      if (n.isWord) results.push({ query: n.word, count: n.count });
      for (const child of n.children.values()) stack.push(child);
    }
    return results;
  }

  // Basic ranking: prefix matches sorted by all-time count.
  getSuggestions(prefix, limit = 10) {
    const results = this.collect(prefix);
    results.sort((a, b) => b.count - a.count);
    return results.slice(0, limit);
  }
}

// --- Boot loader (plumbing — provided) ---------------------------------------
// Build the in-memory trie from the durable SQLite store on startup. This is
// the "rebuildable index" half of the durability-vs-readspeed split: if the
// process restarts, we lose nothing — we just reload from `queries`.
export function buildTrieFromDb() {
  const trie = new Trie();
  const rows = db.prepare('SELECT query, count FROM queries').all();
  for (const row of rows) trie.insert(row.query, row.count);
  console.log(`Trie built from ${rows.length} queries.`);
  return trie;
}
