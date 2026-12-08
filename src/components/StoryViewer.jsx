import { useCallback, useEffect, useRef, useState } from 'react';
import Avatar from './Avatar.jsx';
import { postForm } from '../lib/api.js';
import { formatStoryTime } from '../lib/format.js';
import { CloseIcon, TrashIcon } from './icons.jsx';
import { CrownIcon } from './icons-extra.jsx';

const STORY_MS = 6000;

export default function StoryViewer({ groups, startIndex = 0, onClose, onSeen, onDelete }) {
  const [groupIndex, setGroupIndex] = useState(startIndex);
  const [storyIndex, setStoryIndex] = useState(0);
  const [progress, setProgress] = useState(0);
  const [paused, setPaused] = useState(false);
  const [muted, setMuted] = useState(true);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const raf = useRef(null);
  const videoRef = useRef(null);
  const startedAt = useRef(Date.now());
  const pausedTotal = useRef(0);
  const pausedAt = useRef(null);

  const group = groups[groupIndex];
  const story = group?.stories?.[storyIndex];

  const advance = useCallback(() => {
    setConfirmDelete(false);
    setProgress(0);
    pausedTotal.current = 0;
    pausedAt.current = null;
    if (!group) return;
    if (storyIndex + 1 < group.stories.length) {
      setStoryIndex(storyIndex + 1);
      return;
    }
    if (groupIndex + 1 < groups.length) {
      setGroupIndex(groupIndex + 1);
      setStoryIndex(0);
      return;
    }
    onClose?.();
  }, [group, groupIndex, groups.length, onClose, storyIndex]);

  const back = useCallback(() => {
    setConfirmDelete(false);
    setProgress(0);
    pausedTotal.current = 0;
    pausedAt.current = null;
    if (storyIndex > 0) {
      setStoryIndex(storyIndex - 1);
      return;
    }
    if (groupIndex > 0) {
      const previous = groups[groupIndex - 1];
      setGroupIndex(groupIndex - 1);
      setStoryIndex(Math.max(0, (previous?.stories?.length || 1) - 1));
    }
  }, [groupIndex, groups, storyIndex]);

  const togglePause = () => {
    if (!story) return;
    setPaused((value) => {
      const next = !value;
      const video = videoRef.current;
      if (video) {
        if (next) video.pause();
        else video.play().catch(() => {});
      }
      if (next) {
        pausedAt.current = Date.now();
      } else if (pausedAt.current) {
        pausedTotal.current += Date.now() - pausedAt.current;
        pausedAt.current = null;
      }
      return next;
    });
  };

  // Text and photo stories advance on a timer; video stories advance on "ended".
  useEffect(() => {
    if (!story) return undefined;
    onSeen?.(story.id);
    startedAt.current = Date.now();
    pausedTotal.current = 0;
    pausedAt.current = null;
    setProgress(0);
    setPaused(false);
    if (story.kind === 'video') return undefined;

    let cancelled = false;
    const tick = () => {
      if (cancelled) return;
      const elapsed = Date.now() - startedAt.current - pausedTotal.current;
      const ratio = Math.min(1, elapsed / STORY_MS);
      setProgress(ratio);
      if (ratio >= 1) {
        advance();
        return;
      }
      raf.current = requestAnimationFrame(tick);
    };
    raf.current = requestAnimationFrame(tick);
    return () => {
      cancelled = true;
      if (raf.current) cancelAnimationFrame(raf.current);
    };
  }, [advance, onSeen, story]);

  useEffect(() => {
    const onKey = (event) => {
      if (event.key === 'Escape') onClose?.();
      if (event.key === 'ArrowRight') advance();
      if (event.key === 'ArrowLeft') back();
      if (event.key === ' ') {
        event.preventDefault();
        togglePause();
      }
    };
    window.addEventListener('keydown', onKey);
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      window.removeEventListener('keydown', onKey);
      document.body.style.overflow = previousOverflow;
    };
  });

  useEffect(() => {
    const video = videoRef.current;
    if (video) video.muted = muted;
  }, [muted, story?.id]);

  if (!story) return null;

  const deleteStory = async () => {
    await postForm(`/stories/${story.id}`, new FormData(), 'DELETE');
    onDelete?.(story.id);
    onClose?.();
  };

  return (
    <div className="story-viewer" role="dialog" aria-modal="true" aria-label={`Story by ${group.user.fullName}`}>
      <div className="story-stage">
        <div className="story-progress">
          {group.stories.map((item, index) => (
            <span key={item.id} className="story-progress-bar">
              <span
                style={{
                  width: index < storyIndex ? '100%' : index === storyIndex ? `${Math.round(progress * 100)}%` : '0%',
                }}
              />
            </span>
          ))}
        </div>

        <header className="story-top">
          <Avatar user={group.user} size={36} />
          <div>
            <strong>
              {group.user.fullName}
              {group.user.isOwner ? <CrownIcon size={13} /> : null}
            </strong>
            <small>
              {formatStoryTime(story.createdAt)}
              {paused ? ' · Paused' : ''}
            </small>
          </div>
          <div className="story-top-actions">
            {story.kind === 'video' ? (
              <button
                type="button"
                className="icon-btn"
                aria-label={muted ? 'Turn story sound on' : 'Turn story sound off'}
                onClick={() => setMuted((value) => !value)}
              >
                {muted ? (
                  <svg viewBox="0 0 24 24" width="17" height="17" fill="currentColor">
                    <path d="M4 9v6h4l5 4V5L8 9H4zm12.5 3 2.5 2.5-1.5 1.5L15 13.5 12.5 16 11 14.5 13.5 12 11 9.5 12.5 8 15 10.5 17.5 8 19 9.5 16.5 12z" />
                  </svg>
                ) : (
                  <svg viewBox="0 0 24 24" width="17" height="17" fill="currentColor">
                    <path d="M4 9v6h4l5 4V5L8 9H4zm12 3a4 4 0 0 0-2-3.46v6.92A4 4 0 0 0 16 12zm-2-7.5v2.06a6 6 0 0 1 0 10.88v2.06a8 8 0 0 0 0-15z" />
                  </svg>
                )}
              </button>
            ) : null}
            <button type="button" className="icon-btn" aria-label={paused ? 'Resume story' : 'Pause story'} onClick={togglePause}>
              {paused ? (
                <svg viewBox="0 0 24 24" width="17" height="17" fill="currentColor">
                  <path d="M8 5v14l11-7z" />
                </svg>
              ) : (
                <svg viewBox="0 0 24 24" width="17" height="17" fill="currentColor">
                  <path d="M6 5h4v14H6zM14 5h4v14h-4z" />
                </svg>
              )}
            </button>
            {group.isMine ? (
              <button type="button" className="icon-btn" aria-label="Delete this story" onClick={() => setConfirmDelete(true)}>
                <TrashIcon size={17} />
              </button>
            ) : null}
            <button type="button" className="icon-btn" aria-label="Close story" onClick={onClose}>
              <CloseIcon size={18} />
            </button>
          </div>
        </header>

        <div className="story-body" onClick={togglePause} role="presentation">
          {story.kind === 'photo' && story.mediaUrl ? (
            <img src={story.mediaUrl} alt={story.text || 'Story photo'} />
          ) : null}
          {story.kind === 'video' && story.videoUrl ? (
            <video
              key={story.id}
              ref={videoRef}
              src={story.videoUrl}
              poster={story.posterUrl || undefined}
              autoPlay={!paused}
              muted={muted}
              playsInline
              controls={false}
              onEnded={advance}
              onTimeUpdate={(event) => {
                const node = event.currentTarget;
                if (!node.duration) return;
                setProgress((node.currentTime / node.duration) * 100 / 100);
              }}
              onError={advance}
            />
          ) : null}
          {story.kind === 'text' ? (
            <div className="story-text" style={{ background: story.background || '#0b6b3a' }}>
              {story.text}
            </div>
          ) : null}
          {story.kind !== 'text' && story.text ? <p className="story-caption">{story.text}</p> : null}
          {paused ? <span className="story-paused-badge">Paused</span> : null}
        </div>

        <button type="button" className="story-nav prev" aria-label="Previous story" onClick={back} />
        <button type="button" className="story-nav next" aria-label="Next story" onClick={advance} />

        {confirmDelete ? (
          <div className="story-confirm">
            <p>Delete this story?</p>
            <div>
              <button type="button" className="btn btn-ghost btn-sm" onClick={() => setConfirmDelete(false)}>
                Cancel
              </button>
              <button type="button" className="btn btn-danger btn-sm" onClick={deleteStory}>
                Delete
              </button>
            </div>
          </div>
        ) : null}
      </div>
    </div>
  );
}
