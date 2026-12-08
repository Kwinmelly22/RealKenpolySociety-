import { useCallback, useEffect, useState } from 'react';
import PostCard from '../components/PostCard.jsx';
import { get } from '../lib/api.js';

/**
 * A single post, reachable by its permanent share link (/p/:token) or by id.
 * Access is decided by the backend, so a copied link never exposes a
 * departmental-group or otherwise restricted post to someone who may not read it.
 */
export default function PostPage({ user, postId, token, navigate }) {
  const [post, setPost] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [restricted, setRestricted] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    setRestricted(false);
    try {
      const data = token ? await get(`/posts/by-token/${encodeURIComponent(token)}`) : await get(`/posts/${postId}`);
      setPost(data.post);
    } catch (err) {
      if (err.status === 403 || /private|restricted|member|access/i.test(err.message)) setRestricted(true);
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }, [postId, token]);

  useEffect(() => {
    load();
  }, [load]);

  return (
    <div className="page-stack">
      <div className="page-head">
        <button type="button" className="link-btn" onClick={() => navigate('/')}>
          ← Back to feed
        </button>
        <h2>Shared post</h2>
      </div>

      {loading ? <p className="empty-note">Loading post…</p> : null}

      {error ? (
        <div className="card empty-state">
          <h3>{restricted ? 'This post is not public' : 'Post unavailable'}</h3>
          <p>
            {restricted
              ? 'The link points to a departmental-group or private post. Only verified members of that group can read it.'
              : error}
          </p>
          <button type="button" className="btn btn-ghost btn-sm" onClick={() => navigate('/')}>
            Back to feed
          </button>
        </div>
      ) : null}

      {post ? (
        <PostCard
          post={post}
          viewer={user}
          onOpenProfile={(nickname) => navigate(`/u/${nickname}`)}
          onDeleted={() => navigate('/')}
        />
      ) : null}
    </div>
  );
}
