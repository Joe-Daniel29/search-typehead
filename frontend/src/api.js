// API base is configurable so the same build works in local dev and in Docker.
const API_BASE = import.meta.env.VITE_API_BASE || 'http://localhost:3000';

export async function fetchSuggestions(prefix, mode) {
  const url = new URL(`${API_BASE}/suggest`);
  url.searchParams.set('q', prefix);
  if (mode === 'trending') url.searchParams.set('mode', 'trending');
  const res = await fetch(url);
  if (!res.ok) throw new Error(`suggest failed: ${res.status}`);
  return res.json();
}

export async function submitSearch(query) {
  const res = await fetch(`${API_BASE}/search`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ query }),
  });
  if (!res.ok) throw new Error(`search failed: ${res.status}`);
  return res.json();
}

export async function fetchTrending() {
  const res = await fetch(`${API_BASE}/trending`);
  if (!res.ok) throw new Error(`trending failed: ${res.status}`);
  return res.json();
}

export async function fetchPopular() {
  const res = await fetch(`${API_BASE}/popular`);
  if (!res.ok) throw new Error(`popular failed: ${res.status}`);
  return res.json();
}
