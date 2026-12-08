import { useCallback, useEffect, useState } from 'react';
import PostCard from '../components/PostCard.jsx';
import { get } from '../lib/api.js';

export default function PostPage({ user, postId, navigate }) {
  const [post, setPost] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const data = await get(`/posts/${postId}`);
      setPost(data.post);
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }, [postId]);

  useEffect(() => {
    load();
  }, [load]);

  return (
    <div className="page-stack">
      <div className="page-head">
        <button type="button" className="link-btn" onClick={() => navigate('/')}>
          ← Back to feed
        </button>
        <h2>Post</h2>
      </div>
      {loading ? <p className="empty-note">Loading post…</p> : null}
      {error ? (
        <div className="card">
          <p className="form-error">{error}</p>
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
