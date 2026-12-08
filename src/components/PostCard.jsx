import { useState } from 'react';
import Avatar from './Avatar.jsx';
import SmartVideo from './SmartVideo.jsx';
import ShareMenu from './ShareMenu.jsx';
import { get, postJson, remove } from '../lib/api.js';
import { formatCount, timeAgo } from '../lib/format.js';
import { CommentIcon, GlobeIcon, HeartIcon, SendIcon, TrashIcon } from './icons.jsx';
import { CrownIcon } from './icons-extra.jsx';

function MediaBlock({ post }) {
  const images = post.media.filter((item) => item.kind === 'image');
  const video = post.media.find((item) => item.kind === 'video');

  if (video) {
    return (
      <div className="post-video">
        <SmartVideo
          src={video.url}
          poster={video.posterUrl || video.poster || undefined}
          caption={post.content || ''}
        />
      </div>
    );
  }
  if (!images.length) return null;

  return (
    <div className={`post-media media-${images.length}`}>
      {images.map((image) => (
        <a key={image.id} href={image.url} target="_blank" rel="noreferrer" className="post-media-item">
          <img src={image.url} alt="Post attachment" loading="lazy" />
        </a>
      ))}
    </div>
  );
}

export default function PostCard({ post, viewer, onDeleted, onOpenProfile }) {
  const [liked, setLiked] = useState(post.likedByMe);
  const [likeCount, setLikeCount] = useState(post.likeCount);
  const [comments, setComments] = useState(post.comments || []);
  const [commentCount, setCommentCount] = useState(post.commentCount);
  const [shareCount, setShareCount] = useState(post.shareCount ?? 0);
  const [sharing, setSharing] = useState(false);
  const [expanded, setExpanded] = useState(false);
  const [likeBusy, setLikeBusy] = useState(false);
  const [draft, setDraft] = useState('');
  const [sending, setSending] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [error, setError] = useState('');

  const isMine = Boolean(viewer && post.author && viewer.id === post.author.id);
  const isOfficial = Boolean(post.author?.isOwner);

  async function toggleLike() {
    if (likeBusy) return;
    const nextLiked = !liked;
    setLikeBusy(true);
    setError('');
    setLiked(nextLiked);
    setLikeCount((count) => Math.max(0, count + (nextLiked ? 1 : -1)));
    try {
      const data = await postJson(`/posts/${post.id}/like`, {});
      setLiked(data.liked);
      setLikeCount(data.likeCount);
    } catch (err) {
      setLiked(!nextLiked);
      setLikeCount((count) => Math.max(0, count + (nextLiked ? -1 : 1)));
      setError(err.message);
    } finally {
      setLikeBusy(false);
    }
  }

  async function toggleComments() {
    const next = !expanded;
    setExpanded(next);
    if (next && commentCount > comments.length) {
      try {
        const data = await get(`/posts/${post.id}/comments`);
        setComments(data.comments);
      } catch (err) {
        setError(err.message);
      }
    }
  }

  async function submitComment(event) {
    event.preventDefault();
    const body = draft.trim();
    if (!body || sending) return;
    setSending(true);
    setError('');
    try {
      const data = await postJson(`/posts/${post.id}/comments`, { body });
      setComments((prev) => [...prev, data.comment]);
      setCommentCount(data.commentCount);
      setDraft('');
      setExpanded(true);
    } catch (err) {
      setError(err.message);
    } finally {
      setSending(false);
    }
  }

  async function handleDelete() {
    if (deleting) return;
    if (!window.confirm('Delete this post? This cannot be undone.')) return;
    setDeleting(true);
    setError('');
    try {
      await remove(`/posts/${post.id}`);
      onDeleted?.(post.id);
    } catch (err) {
      setError(err.message);
      setDeleting(false);
    }
  }

  const visibleComments = expanded ? comments : comments.slice(-2);

  return (
    <article className={`card post-card ${isOfficial ? 'is-official' : ''}`.trim()}>
      <header className="post-head">
        <button type="button" className="post-author" onClick={() => onOpenProfile?.(post.author.nickname)}>
          <Avatar user={post.author} size={42} />
          <span className="post-author-text">
            <strong>
              {post.author.fullName}
              {isOfficial ? (
                <span className="official-tag" title="Owner of Real Kenpoly Society">
                  <CrownIcon size={12} />
                  Official
                </span>
              ) : null}
            </strong>
            <small>
              @{post.author.nickname} · {post.author.level}
            </small>
            <small className="post-meta-line">
              {timeAgo(post.createdAt)} · <GlobeIcon size={12} />
            </small>
          </span>
        </button>
        {isMine ? (
          <button
            type="button"
            className="icon-btn icon-btn-muted"
            onClick={handleDelete}
            disabled={deleting}
            aria-label="Delete post"
          >
            <TrashIcon size={18} />
          </button>
        ) : null}
      </header>

      {post.content ? <p className="post-content">{post.content}</p> : null}
      <MediaBlock post={post} />

      <div className="post-stats">
        <span>{formatCount(likeCount)} like{likeCount === 1 ? '' : 's'}</span>
        <div className="post-stats-right">
          <button type="button" className="link-btn" onClick={toggleComments}>
            {formatCount(commentCount)} comment{commentCount === 1 ? '' : 's'}
          </button>
          <span className="post-stat-share">
            {formatCount(shareCount)} share{shareCount === 1 ? '' : 's'}
          </span>
        </div>
      </div>

      <div className="post-actions">
        <button type="button" className={`post-action ${liked ? 'is-liked' : ''}`.trim()} onClick={toggleLike}>
          <HeartIcon size={20} filled={liked} />
          Like
        </button>
        <button type="button" className="post-action" onClick={toggleComments}>
          <CommentIcon size={20} />
          Comment
        </button>
        <button type="button" className="post-action" onClick={() => setSharing(true)}>
          <svg viewBox="0 0 24 24" width="20" height="20" fill="currentColor" aria-hidden="true">
            <path d="M18 16.08a2.9 2.9 0 0 0-1.9.72l-6.9-4.02a3.4 3.4 0 0 0 0-1.56l6.82-3.98A2.98 2.98 0 1 0 15 5c0 .18.02.35.05.52L8.2 9.5a3 3 0 1 0 0 5l6.88 4a2.99 2.99 0 1 0 2.92-2.42z" />
          </svg>
          Share
        </button>
      </div>

      {error ? <p className="form-error form-error-inline">{error}</p> : null}

      {commentCount > 0 || expanded ? (
        <div className="post-comments">
          {!expanded && commentCount > comments.length ? (
            <button type="button" className="link-btn" onClick={toggleComments}>
              View all {commentCount} comments
            </button>
          ) : null}
          {visibleComments.map((comment) => (
            <div className="comment" key={comment.id}>
              <Avatar user={comment.author} size={30} />
              <div className="comment-bubble">
                <strong>{comment.author.fullName}</strong>
                <p>{comment.body}</p>
                <small>{timeAgo(comment.createdAt)}</small>
              </div>
            </div>
          ))}
          <form className="comment-form" onSubmit={submitComment}>
            <Avatar user={viewer} size={30} />
            <input
              value={draft}
              onChange={(event) => setDraft(event.target.value)}
              placeholder="Write a comment…"
              maxLength={600}
              aria-label="Write a comment"
            />
            <button type="submit" className="icon-btn send-btn" disabled={!draft.trim() || sending} aria-label="Send comment">
              <SendIcon size={18} />
            </button>
          </form>
        </div>
      ) : null}

      {sharing ? (
        <ShareMenu
          post={post}
          viewer={viewer}
          onClose={() => setSharing(false)}
          onShared={(count) => setShareCount(count)}
        />
      ) : null}
    </article>
  );
}
