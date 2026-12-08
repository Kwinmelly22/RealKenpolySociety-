import { useCallback, useEffect, useState } from 'react';
import Avatar from './Avatar.jsx';
import Modal from './Modal.jsx';
import StoryViewer from './StoryViewer.jsx';
import { get, postForm } from '../lib/api.js';
import { PlusIcon, PhotoIcon, CloseIcon } from './icons.jsx';

export const STORY_BACKGROUNDS = ['#0b6b3a', '#1d4ed8', '#7c3aed', '#db2777', '#ea580c', '#0f766e'];

export default function Stories({ user }) {
  const [groups, setGroups] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [creating, setCreating] = useState(false);
  const [viewerIndex, setViewerIndex] = useState(null);
  const [draft, setDraft] = useState('');
  const [background, setBackground] = useState(STORY_BACKGROUNDS[0]);
  const [file, setFile] = useState(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    try {
      const data = await get('/stories');
      setGroups(data.groups || []);
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const myGroupIndex = groups.findIndex((group) => group.isMe);

  function markSeen(storyId) {
    setGroups((prev) =>
      prev.map((group) => ({
        ...group,
        stories: group.stories.map((story) => (story.id === storyId ? { ...story, seen: true } : story)),
      })),
    );
  }

  async function createStory(event) {
    event.preventDefault();
    if (busy) return;
    if (!draft.trim() && !file) {
      setError('Add some text or a photo for your story.');
      return;
    }
    setBusy(true);
    setError('');
    try {
      const form = new FormData();
      form.append('text', draft.trim());
      form.append('background', background);
      if (file) form.append('media', file);
      await postForm('/stories', form);
      setCreating(false);
      setDraft('');
      setFile(null);
      await load();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="card stories-card" aria-label="Stories">
      <div className="stories-head">
        <h2>Stories</h2>
        <span className="stories-sub">24 hours on campus</span>
      </div>
      <div className="stories-rail">
        <button
          type="button"
          className="story-tile story-create"
          onClick={() => {
            if (myGroupIndex >= 0) setViewerIndex(myGroupIndex);
            else setCreating(true);
          }}
        >
          <span className="story-ring story-ring-create">
            <Avatar user={user} size={58} />
            <span className="story-plus">
              <PlusIcon size={14} />
            </span>
          </span>
          <span className="story-name">{myGroupIndex >= 0 ? 'Your story' : 'Create story'}</span>
        </button>

        {loading ? <div className="story-skeleton skeleton" /> : null}

        {groups.map((group, index) => {
          if (group.isMe) return null;
          return (
            <button
              type="button"
              key={group.user.id}
              className="story-tile"
              onClick={() => setViewerIndex(index)}
            >
              <span className={`story-ring ${group.allSeen ? 'is-seen' : ''}`.trim()}>
                <Avatar user={group.user} size={58} />
              </span>
              <span className="story-name">{group.user.fullName.split(' ')[0]}</span>
            </button>
          );
        })}

        {!loading && groups.length === 0 ? (
          <p className="stories-empty">No stories yet — start the first one.</p>
        ) : null}
      </div>

      {viewerIndex !== null && groups[viewerIndex] ? (
        <StoryViewer
          groups={groups}
          startIndex={viewerIndex}
          onClose={() => setViewerIndex(null)}
          onSeen={markSeen}
        />
      ) : null}

      {creating ? (
        <Modal title="Create a story" onClose={() => setCreating(false)}>
          <form className="story-form" onSubmit={createStory}>
            <div className="story-preview" style={{ background }}>
              {file ? <img src={URL.createObjectURL(file)} alt="Story preview" /> : null}
              <textarea
                value={draft}
                onChange={(event) => setDraft(event.target.value)}
                placeholder="Say something to the society…"
                maxLength={280}
                rows={3}
              />
            </div>
            <div className="story-bg-row" role="group" aria-label="Story background">
              {STORY_BACKGROUNDS.map((color) => (
                <button
                  key={color}
                  type="button"
                  className={`story-bg ${background === color ? 'is-active' : ''}`.trim()}
                  style={{ background: color }}
                  onClick={() => setBackground(color)}
                  aria-label={`Background ${color}`}
                />
              ))}
            </div>
            <label className="btn btn-ghost story-photo-btn">
              <PhotoIcon size={18} />
              {file ? 'Change photo' : 'Add a photo (optional)'}
              <input
                type="file"
                accept="image/*"
                hidden
                onChange={(event) => {
                  const next = (event.target.files || [])[0];
                  if (next) setFile(next);
                  event.target.value = '';
                }}
              />
            </label>
            {file ? (
              <button type="button" className="link-btn story-remove" onClick={() => setFile(null)}>
                <CloseIcon size={14} /> Remove photo
              </button>
            ) : null}
            {error ? <p className="form-error">{error}</p> : null}
            <div className="story-actions">
              <button type="button" className="btn btn-ghost" onClick={() => setCreating(false)}>
                Cancel
              </button>
              <button type="submit" className="btn btn-primary" disabled={busy}>
                {busy ? 'Posting…' : 'Share story'}
              </button>
            </div>
          </form>
        </Modal>
      ) : null}
    </section>
  );
}
