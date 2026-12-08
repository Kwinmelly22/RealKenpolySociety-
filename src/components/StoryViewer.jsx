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
  const [confirmDelete, setConfirmDelete] = useState(false);
  const raf = useRef(null);
  const startedAt = useRef(Date.now());

  const group = groups[groupIndex];
  const story = group?.stories?.[storyIndex];

  const advance = useCallback(() => {
    setConfirmDelete(false);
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

  useEffect(() => {
    if (!story) return;
    onSeen?.(story.id);
    startedAt.current = Date.now();
    setProgress(0);
    const isVideo = story.kind === 'video';
    let cancelled = false;
    const tick = () => {
      if (cancelled) return;
      const elapsed = Date.now() - startedAt.current;
      const ratio = isVideo ? 0 : Math.min(1, elapsed / STORY_MS);
      setProgress(ratio);
      if (!isVideo && ratio >= 1) {
        advance();
        return;
      }
      raf.current = requestAnimationFrame(tick);
    };
    if (!isVideo) raf.current = requestAnimationFrame(tick);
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
    };
    window.addEventListener('keydown', onKey);
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      window.removeEventListener('keydown', onKey);
      document.body.style.overflow = previousOverflow;
    };
  }, [advance, back, onClose]);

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
            <small>{formatStoryTime(story.createdAt)}</small>
          </div>
          <div className="story-top-actions">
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

        <div className="story-body">
          {story.kind === 'photo' && story.mediaUrl ? (
            <img src={story.mediaUrl} alt={story.text || 'Story photo'} />
          ) : null}
          {story.kind === 'video' && story.videoUrl ? (
            <video
              src={story.videoUrl}
              autoPlay
              playsInline
              controls={false}
              onEnded={advance}
              onLoadedMetadata={() => {
                startedAt.current = Date.now();
              }}
            />
          ) : null}
          {story.kind === 'text' ? (
            <div className="story-text" style={{ background: story.background || '#0b6b3a' }}>
              {story.text}
            </div>
          ) : null}
          {story.kind !== 'text' && story.text ? <p className="story-caption">{story.text}</p> : null}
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
