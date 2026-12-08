import { useCallback, useEffect, useRef, useState } from 'react';
import Avatar from './Avatar.jsx';
import Modal from './Modal.jsx';
import StoryViewer from './StoryViewer.jsx';
import { get, postForm } from '../lib/api.js';
import { PlusIcon } from './icons.jsx';
import { CameraIcon, CrownIcon, TextIcon, VideoIcon } from './icons-extra.jsx';

const FALLBACK_BACKGROUNDS = ['#0b6b3a', '#1d4ed8', '#b91c1c', '#7c3aed', '#0f766e', '#b45309'];

export default function Stories({ user }) {
  const [groups, setGroups] = useState([]);
  const [backgrounds, setBackgrounds] = useState(FALLBACK_BACKGROUNDS);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [creating, setCreating] = useState(false);
  const [mode, setMode] = useState(null);
  const [text, setText] = useState('');
  const [background, setBackground] = useState(FALLBACK_BACKGROUNDS[0]);
  const [file, setFile] = useState(null);
  const [preview, setPreview] = useState('');
  const [busy, setBusy] = useState(false);
  const [formError, setFormError] = useState('');
  const [viewerIndex, setViewerIndex] = useState(null);
  const fileInput = useRef(null);

  const load = useCallback(async () => {
    setError('');
    try {
      const data = await get('/stories');
      setGroups(data.groups || []);
      if (Array.isArray(data.backgrounds) && data.backgrounds.length) setBackgrounds(data.backgrounds);
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const resetDraft = () => {
    if (preview) URL.revokeObjectURL(preview);
    setPreview('');
    setFile(null);
    setText('');
    setMode(null);
    setFormError('');
  };

  const openCreate = () => {
    resetDraft();
    setCreating(true);
  };

  const chooseFile = (kind) => {
    setMode(kind);
    setFormError('');
    if (fileInput.current) {
      fileInput.current.accept = kind === 'video' ? 'video/*' : 'image/*';
      fileInput.current.click();
    }
  };

  const pickFile = (event) => {
    const chosen = (event.target.files || [])[0];
    event.target.value = '';
    if (!chosen) return;
    const wanted = mode === 'video' ? 'video/' : 'image/';
    if (!chosen.type.startsWith(wanted)) {
      setFormError(mode === 'video' ? 'Choose a video file.' : 'Choose an image file.');
      return;
    }
    if (preview) URL.revokeObjectURL(preview);
    setFile(chosen);
    setPreview(URL.createObjectURL(chosen));
  };

  const publish = async (event) => {
    event.preventDefault();
    setFormError('');
    const body = text.trim();
    if (mode === 'text' && !body) {
      setFormError('Write something for your text story.');
      return;
    }
    if ((mode === 'photo' || mode === 'video') && !file) {
      setFormError(mode === 'photo' ? 'Select one photo.' : 'Select one video.');
      return;
    }
    setBusy(true);
    try {
      const form = new FormData();
      form.append('kind', mode);
      if (body) form.append('text', body);
      if (mode === 'text') form.append('background', background);
      if (file) form.append('media', file);
      await postForm('/stories', form);
      resetDraft();
      setCreating(false);
      await load();
    } catch (err) {
      setFormError(err.message);
    } finally {
      setBusy(false);
    }
  };

  const removeStory = async (storyId) => {
    try {
      await postForm(`/stories/${storyId}`, new FormData(), 'DELETE');
    } catch {
      /* deletion of an expired story is not an error for the viewer */
    }
    await load();
  };

  const markSeen = (storyId) => {
    setGroups((prev) =>
      prev.map((group) => ({
        ...group,
        stories: group.stories.map((story) => (story.id === storyId ? { ...story, seen: true } : story)),
      }))
    );
    fetch(`/api/stories/${storyId}/seen`, { method: 'POST', credentials: 'same-origin' }).catch(() => {});
  };

  return (
    <section className="card stories-card">
      <div className="stories-head">
        <h2>Stories</h2>
        <button type="button" className="link-btn" onClick={openCreate}>
          <PlusIcon size={14} /> Add story
        </button>
      </div>

      {error ? <p className="form-error">{error}</p> : null}

      <div className="stories-rail">
        <button type="button" className="story-tile story-add" onClick={openCreate}>
          <span className="story-add-plus">
            <PlusIcon size={18} />
          </span>
          <span className="story-add-label">Add story</span>
        </button>

        {loading ? <span className="empty-note">Loading stories…</span> : null}

        {!loading && groups.length === 0 ? (
          <span className="empty-note">No active stories yet. Yours will appear here for 24 hours.</span>
        ) : null}

        {groups.map((group, index) => {
          const first = group.stories[0];
          const unseen = group.stories.some((story) => !story.seen);
          return (
            <button
              type="button"
              key={group.user.id}
              className={`story-tile ${unseen ? 'is-unseen' : ''}`.trim()}
              onClick={() => setViewerIndex(index)}
            >
              <span
                className="story-thumb"
                style={
                  first.kind === 'text'
                    ? { background: first.background || '#0b6b3a' }
                    : undefined
                }
              >
                {first.kind === 'photo' && first.mediaUrl ? <img src={first.mediaUrl} alt="" /> : null}
                {first.kind === 'video' && first.videoUrl ? <video src={first.videoUrl} muted playsInline preload="metadata" /> : null}
                {first.kind === 'text' ? <span className="story-thumb-text">{first.text?.slice(0, 40)}</span> : null}
              </span>
              <span className="story-owner">
                <Avatar user={group.user} size={26} />
                <span>
                  {group.isMine ? 'Your story' : group.user.fullName.split(' ')[0]}
                  {group.user.isOwner ? <CrownIcon size={11} /> : null}
                </span>
              </span>
            </button>
          );
        })}
      </div>

      {creating ? (
        <Modal title="Create a story" onClose={() => { resetDraft(); setCreating(false); }}>
          <form className="story-form" onSubmit={publish}>
            {!mode ? (
              <div className="story-choices">
                <button type="button" className="story-choice" onClick={() => chooseFile('photo')}>
                  <CameraIcon size={22} />
                  <strong>Photo</strong>
                  <small>One photo</small>
                </button>
                <button type="button" className="story-choice" onClick={() => chooseFile('video')}>
                  <VideoIcon size={22} />
                  <strong>Video</strong>
                  <small>One video</small>
                </button>
                <button type="button" className="story-choice" onClick={() => { setMode('text'); setFormError(''); }}>
                  <TextIcon size={22} />
                  <strong>Text</strong>
                  <small>Words only</small>
                </button>
              </div>
            ) : null}

            {mode === 'photo' || mode === 'video' ? (
              <div className="story-preview">
                {preview && mode === 'photo' ? <img src={preview} alt="Story preview" /> : null}
                {preview && mode === 'video' ? <video src={preview} controls playsInline /> : null}
                {!preview ? <p className="empty-note">No {mode} selected yet.</p> : null}
                <button type="button" className="btn btn-ghost btn-sm" onClick={() => chooseFile(mode)}>
                  {preview ? `Choose another ${mode}` : `Choose ${mode}`}
                </button>
              </div>
            ) : null}

            {mode === 'text' ? (
              <div className="story-text-editor">
                <div className="story-text-preview" style={{ background }}>
                  {text || 'Your text story'}
                </div>
                <div className="story-backgrounds">
                  {backgrounds.map((color) => (
                    <button
                      key={color}
                      type="button"
                      className={`bg-swatch ${background === color ? 'is-active' : ''}`.trim()}
                      style={{ background: color }}
                      aria-label={`Background ${color}`}
                      onClick={() => setBackground(color)}
                    />
                  ))}
                </div>
              </div>
            ) : null}

            {mode ? (
              <label className="field field-wide">
                <span>{mode === 'text' ? 'Story text' : 'Caption (optional)'}</span>
                <textarea
                  value={text}
                  onChange={(event) => setText(event.target.value)}
                  rows={3}
                  maxLength={mode === 'text' ? 600 : 200}
                  placeholder={mode === 'text' ? 'Say something…' : 'Add a short caption…'}
                />
              </label>
            ) : null}

            {formError ? <p className="form-error">{formError}</p> : null}

            {mode ? (
              <div className="settings-actions">
                <button type="button" className="btn btn-ghost btn-sm" onClick={resetDraft} disabled={busy}>
                  Back
                </button>
                <button type="submit" className="btn btn-primary" disabled={busy}>
                  {busy ? 'Publishing…' : 'Publish story'}
                </button>
              </div>
            ) : null}
          </form>
          <input ref={fileInput} type="file" hidden onChange={pickFile} />
        </Modal>
      ) : null}

      {viewerIndex !== null && groups[viewerIndex] ? (
        <StoryViewer
          groups={groups}
          startIndex={viewerIndex}
          onClose={() => setViewerIndex(null)}
          onSeen={markSeen}
          onDelete={removeStory}
        />
      ) : null}
    </section>
  );
}
