import { useCallback, useEffect, useState } from 'react';
import Avatar from './Avatar.jsx';
import { postJson } from '../lib/api.js';
import { timeAgo } from '../lib/format.js';
import { CloseIcon } from './icons.jsx';

export default function StoryViewer({ groups, startIndex = 0, onClose, onSeen }) {
  const [groupIndex, setGroupIndex] = useState(startIndex);
  const [storyIndex, setStoryIndex] = useState(0);

  const group = groups[groupIndex];
  const story = group?.stories?.[storyIndex];

  const markSeen = useCallback(
    async (storyId) => {
      onSeen?.(storyId);
      try {
        await postJson(`/stories/${storyId}/view`, {});
      } catch {
        /* viewing is best-effort; never block the viewer */
      }
    },
    [onSeen],
  );

  const next = useCallback(() => {
    if (!group) return onClose();
    if (storyIndex < group.stories.length - 1) {
      setStoryIndex(storyIndex + 1);
    } else if (groupIndex < groups.length - 1) {
      setGroupIndex(groupIndex + 1);
      setStoryIndex(0);
    } else {
      onClose();
    }
  }, [group, groupIndex, groups.length, onClose, storyIndex]);

  const prev = useCallback(() => {
    if (storyIndex > 0) {
      setStoryIndex(storyIndex - 1);
    } else if (groupIndex > 0) {
      const previousGroup = groups[groupIndex - 1];
      setGroupIndex(groupIndex - 1);
      setStoryIndex(Math.max(0, previousGroup.stories.length - 1));
    }
  }, [groupIndex, groups, storyIndex]);

  useEffect(() => {
    if (!story) return;
    markSeen(story.id);
  }, [story?.id]);

  useEffect(() => {
    if (!story) return undefined;
    const timer = setTimeout(next, 6000);
    return () => clearTimeout(timer);
  }, [story?.id, next]);

  useEffect(() => {
    const onKey = (event) => {
      if (event.key === 'Escape') onClose();
      if (event.key === 'ArrowRight') next();
      if (event.key === 'ArrowLeft') prev();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [next, prev, onClose]);

  if (!group || !story) return null;

  return (
    <div className="story-viewer" role="dialog" aria-modal="true" aria-label={`${group.user.fullName}'s story`}>
      <div className="story-stage" style={{ background: story.kind === 'image' ? '#04150c' : story.background }}>
        {story.kind === 'image' && story.imageUrl ? (
          <img src={story.imageUrl} alt="Story" className="story-image" />
        ) : null}
        {story.text ? <p className="story-text">{story.text}</p> : null}

        <div className="story-progress">
          {group.stories.map((item, index) => (
            <span
              key={item.id}
              className={`story-progress-bar ${index < storyIndex ? 'is-done' : ''} ${
                index === storyIndex ? 'is-active' : ''
              }`.trim()}
            />
          ))}
        </div>

        <header className="story-header">
          <Avatar user={group.user} size={36} />
          <div>
            <strong>{group.user.fullName}</strong>
            <small>{timeAgo(story.createdAt)}</small>
          </div>
          <button type="button" className="icon-btn story-close" onClick={onClose} aria-label="Close story">
            <CloseIcon size={20} />
          </button>
        </header>

        <button type="button" className="story-zone story-zone-prev" onClick={prev} aria-label="Previous story" />
        <button type="button" className="story-zone story-zone-next" onClick={next} aria-label="Next story" />
      </div>
    </div>
  );
}
