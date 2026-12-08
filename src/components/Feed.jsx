import { useCallback, useEffect, useRef, useState } from 'react';
import PostCard from './PostCard.jsx';
import { get, postJson } from '../lib/api.js';

export default function Feed({ viewer, author = null, refreshToken = 0, onOpenProfile, emptyMessage }) {
  const [items, setItems] = useState([]);
  const [cursor, setCursor] = useState(null);
  const [loading, setLoading] = useState(false);
  const [initial, setInitial] = useState(true);
  const [error, setError] = useState('');
  const cursorRef = useRef(null);
  const loadingRef = useRef(false);
  const sentinelRef = useRef(null);
  const seenRef = useRef(new Set());

  const load = useCallback(
    async (reset) => {
      if (loadingRef.current) return;
      loadingRef.current = true;
      setLoading(true);
      setError('');
      try {
        const params = new URLSearchParams({ limit: '10' });
        if (!reset && cursorRef.current) params.set('cursor', cursorRef.current);
        if (author) params.set('author', author);
        const data = await get(`/feed?${params.toString()}`);
        setItems((prev) => (reset ? data.items : [...prev, ...data.items]));
        cursorRef.current = data.nextCursor;
        setCursor(data.nextCursor);

        // Record which posts this student has actually been shown, so the
        // ranking stops repeating them and the feed stays balanced.
        const fresh = (data.items || []).map((item) => item.id).filter((id) => !seenRef.current.has(id));
        fresh.forEach((id) => seenRef.current.add(id));
        if (fresh.length) {
          postJson('/posts/seen', { postIds: fresh }).catch(() => {});
        }
      } catch (err) {
        setError(err.message);
      } finally {
        loadingRef.current = false;
        setLoading(false);
        setInitial(false);
      }
    },
    [author],
  );

  useEffect(() => {
    cursorRef.current = null;
    setCursor(null);
    setItems([]);
    setInitial(true);
    load(true);
  }, [load, refreshToken]);

  useEffect(() => {
    const node = sentinelRef.current;
    if (!node || !cursor) return undefined;
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries[0]?.isIntersecting) load(false);
      },
      { rootMargin: '320px 0px' },
    );
    observer.observe(node);
    return () => observer.disconnect();
  }, [cursor, load]);

  function handleDeleted(id) {
    setItems((prev) => prev.filter((item) => item.id !== id));
  }

  if (initial) {
    return (
      <div className="feed-loading">
        <div className="skeleton post-skeleton" />
        <div className="skeleton post-skeleton" />
      </div>
    );
  }

  if (!items.length) {
    return (
      <div className="card empty-state">
        <h3>No posts yet</h3>
        <p>{emptyMessage || 'Be the first to share something with the society.'}</p>
      </div>
    );
  }

  return (
    <div className="feed">
      {items.map((post) => (
        <PostCard key={post.id} post={post} viewer={viewer} onDeleted={handleDeleted} onOpenProfile={onOpenProfile} />
      ))}
      {error ? <p className="form-error">Could not load more posts: {error}</p> : null}
      <div ref={sentinelRef} className="feed-sentinel" aria-hidden="true" />
      {loading ? <p className="feed-loading-text">Loading more posts…</p> : null}
      {!cursor && !loading ? <p className="feed-end">You are all caught up with the society.</p> : null}
    </div>
  );
}
