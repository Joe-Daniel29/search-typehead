import { useState, useEffect, useRef, useCallback } from 'react';
import {
  fetchSuggestions,
  submitSearch,
  fetchTrending,
  fetchPopular,
} from './api.js';

const DEBOUNCE_MS = 300;

// Small inline magnifier (matches the Google autocomplete look).
function SearchIcon({ className }) {
  return (
    <svg className={className} viewBox="0 0 24 24" width="20" height="20" aria-hidden="true">
      <path
        fill="currentColor"
        d="M15.5 14h-.79l-.28-.27a6.5 6.5 0 1 0-.7.7l.27.28v.79l5 4.99L20.49 19l-4.99-5zm-6 0A4.5 4.5 0 1 1 14 9.5 4.5 4.5 0 0 1 9.5 14z"
      />
    </svg>
  );
}

export default function App() {
  const [query, setQuery] = useState('');
  const [suggestions, setSuggestions] = useState([]);
  const [meta, setMeta] = useState(null);
  const [activeIndex, setActiveIndex] = useState(-1);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [mode, setMode] = useState('basic'); // 'basic' | 'trending'
  const [searchResult, setSearchResult] = useState(null);
  const [trending, setTrending] = useState([]);
  const [popular, setPopular] = useState([]);
  const [open, setOpen] = useState(false);

  const reqId = useRef(0);

  const loadTrending = useCallback(async () => {
    try {
      const data = await fetchTrending();
      setTrending(data.trending);
    } catch {
      /* non-critical */
    }
  }, []);

  const loadPopular = useCallback(async () => {
    try {
      const data = await fetchPopular();
      setPopular(data.popular);
    } catch {
      /* non-critical */
    }
  }, []);

  useEffect(() => {
    loadTrending();
    loadPopular();
  }, [loadTrending, loadPopular]);

  // Debounced suggestions.
  useEffect(() => {
    const prefix = query.trim();
    if (!prefix) {
      setSuggestions([]);
      setMeta(null);
      setError('');
      setOpen(false);
      return;
    }

    setLoading(true);
    const myId = ++reqId.current;
    const timer = setTimeout(async () => {
      try {
        const data = await fetchSuggestions(prefix, mode);
        if (myId !== reqId.current) return;
        setSuggestions(data.suggestions);
        setMeta({ cached: data.cached, node: data.node, mode: data.mode });
        setActiveIndex(-1);
        setOpen(true);
        setError('');
      } catch {
        if (myId !== reqId.current) return;
        setError('Could not reach the suggestions service.');
        setSuggestions([]);
      } finally {
        if (myId === reqId.current) setLoading(false);
      }
    }, DEBOUNCE_MS);

    return () => clearTimeout(timer);
  }, [query, mode]);

  async function runSearch(text) {
    const q = text.trim();
    if (!q) return;
    setOpen(false);
    try {
      const res = await submitSearch(q);
      setSearchResult({ query: q, message: res.message });
      loadTrending();
      loadPopular();
    } catch {
      setError('Search submission failed.');
    }
  }

  // "I'm Feeling Lucky": jump straight to the top suggestion.
  function feelingLucky() {
    const top = suggestions[0]?.query || query;
    if (top) {
      setQuery(top);
      runSearch(top);
    }
  }

  function onKeyDown(e) {
    if (!open || suggestions.length === 0) {
      if (e.key === 'Enter') runSearch(query);
      return;
    }
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setActiveIndex((i) => (i + 1) % suggestions.length);
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setActiveIndex((i) => (i <= 0 ? suggestions.length - 1 : i - 1));
    } else if (e.key === 'Enter') {
      e.preventDefault();
      const chosen = activeIndex >= 0 ? suggestions[activeIndex].query : query;
      setQuery(chosen);
      runSearch(chosen);
    } else if (e.key === 'Escape') {
      setOpen(false);
    }
  }

  function selectSuggestion(s) {
    setQuery(s.query);
    runSearch(s.query);
  }

  const showDropdown = open && (loading || suggestions.length > 0);

  return (
    <div className="page">
      <header className="topbar">
        <button
          className={`pill ${mode === 'basic' ? 'on' : ''}`}
          onClick={() => setMode('basic')}
        >
          Basic
        </button>
        <button
          className={`pill ${mode === 'trending' ? 'on' : ''}`}
          onClick={() => setMode('trending')}
        >
          Trending
        </button>
      </header>

      <main className="home">
        <h1 className="logo">
          <span className="c1">T</span>
          <span className="c2">y</span>
          <span className="c3">p</span>
          <span className="c1">e</span>
          <span className="c4">a</span>
          <span className="c5">h</span>
          <span className="c2">e</span>
          <span className="c1">a</span>
          <span className="c4">d</span>
        </h1>

        <div className={`searchbar ${showDropdown ? 'open' : ''}`}>
          <div className="searchbar-row">
            <SearchIcon className="lead-icon" />
            <input
              className="search-input"
              value={query}
              placeholder="Search the typeahead"
              onChange={(e) => setQuery(e.target.value)}
              onKeyDown={onKeyDown}
              onFocus={() => suggestions.length && setOpen(true)}
              autoFocus
            />
            {query && (
              <button
                className="clear"
                aria-label="Clear"
                onMouseDown={(e) => {
                  e.preventDefault();
                  setQuery('');
                  setOpen(false);
                }}
              >
                ×
              </button>
            )}
          </div>

          {showDropdown && (
            <ul className="dropdown">
              {loading && suggestions.length === 0 && (
                <li className="hint">Loading…</li>
              )}
              {suggestions.map((s, i) => (
                <li
                  key={s.query}
                  className={i === activeIndex ? 'row active' : 'row'}
                  onMouseDown={() => selectSuggestion(s)}
                  onMouseEnter={() => setActiveIndex(i)}
                >
                  <SearchIcon className="row-icon" />
                  <span className="row-q">{s.query}</span>
                  <span className="row-c">{s.count.toLocaleString()}</span>
                </li>
              ))}
            </ul>
          )}
        </div>

        <div className="buttons">
          <button className="gbtn" onMouseDown={() => runSearch(query)}>
            Typeahead Search
          </button>
          <button className="gbtn" onMouseDown={feelingLucky}>
            I'm Feeling Lucky
          </button>
        </div>

        {meta && (
          <div className="meta">
            {meta.mode === 'trending'
              ? 'trending ranking · computed fresh'
              : `cache ${meta.cached ? 'HIT' : 'MISS'} · node ${meta.node}`}
          </div>
        )}

        {error && <div className="error">{error}</div>}

        {searchResult && (
          <div className="result">
            Searched “<b>{searchResult.query}</b>” → server says{' '}
            <code>{searchResult.message}</code>
          </div>
        )}

        <div className="panels">
          <section className="panel">
            <h2>Popular</h2>
            {popular.length === 0 ? (
              <p className="hint">—</p>
            ) : (
              <div className="chips">
                {popular.map((p) => (
                  <button
                    key={p.query}
                    className="chip"
                    onClick={() => {
                      setQuery(p.query);
                      runSearch(p.query);
                    }}
                  >
                    <SearchIcon className="chip-icon" />
                    {p.query}
                  </button>
                ))}
              </div>
            )}
          </section>

          <section className="panel">
            <h2>Trending now</h2>
            {trending.length === 0 ? (
              <p className="hint">No recent activity yet — search something!</p>
            ) : (
              <div className="chips">
                {trending.map((t) => (
                  <button
                    key={t.query}
                    className="chip"
                    onClick={() => {
                      setQuery(t.query);
                      runSearch(t.query);
                    }}
                  >
                    <SearchIcon className="chip-icon" />
                    {t.query}
                    <span className="chip-score">{t.score}</span>
                  </button>
                ))}
              </div>
            )}
          </section>
        </div>
      </main>
    </div>
  );
}
