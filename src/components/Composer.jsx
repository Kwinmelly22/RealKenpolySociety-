import { useRef, useState } from 'react';
import Avatar from './Avatar.jsx';
import { postForm } from '../lib/api.js';
import { CloseIcon, GlobeIcon, PhotoIcon, VideoIcon } from './icons.jsx';

const MAX_PHOTOS = 5;

export default function Composer({ user, onCreated, endpoint = '/posts' }) {
  const [text, setText] = useState('');
  const [photos, setPhotos] = useState([]);
  const [video, setVideo] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const photoInput = useRef(null);
  const videoInput = useRef(null);

  function addPhotos(event) {
    const files = Array.from(event.target.files || []);
    event.target.value = '';
    if (!files.length) return;
    if (video) {
      setError('A post can have photos or one video, not both. Remove the video first.');
      return;
    }
    setError('');
    setPhotos((prev) => {
      const next = [...prev];
      for (const file of files) {
        if (next.length >= MAX_PHOTOS) break;
        if (!file.type.startsWith('image/')) continue;
        next.push({ file, preview: URL.createObjectURL(file) });
      }
      return next;
    });
  }

  function addVideo(event) {
    const file = (event.target.files || [])[0];
    event.target.value = '';
    if (!file) return;
    if (photos.length) {
      setError('A post can have photos or one video, not both. Remove the photos first.');
      return;
    }
    if (!file.type.startsWith('video/')) {
      setError('That file is not a video.');
      return;
    }
    setError('');
    setVideo({ file, preview: URL.createObjectURL(file) });
  }

  function removePhoto(index) {
    setPhotos((prev) => {
      const next = [...prev];
      const [removed] = next.splice(index, 1);
      if (removed) URL.revokeObjectURL(removed.preview);
      return next;
    });
  }

  function removeVideo() {
    if (video) URL.revokeObjectURL(video.preview);
    setVideo(null);
  }

  function reset() {
    photos.forEach((photo) => URL.revokeObjectURL(photo.preview));
    if (video) URL.revokeObjectURL(video.preview);
    setPhotos([]);
    setVideo(null);
    setText('');
  }

  async function submit(event) {
    event.preventDefault();
    const content = text.trim();
    if (busy) return;
    if (!content && !photos.length && !video) {
      setError('Write something, or add a photo or video.');
      return;
    }
    if (video && !content) {
      setError('Add a short caption for your video.');
      return;
    }
    setBusy(true);
    setError('');
    try {
      const form = new FormData();
      form.append('content', content);
      photos.forEach((photo) => form.append('media', photo.file));
      if (video) form.append('media', video.file);
      const data = await postForm(endpoint, form);
      reset();
      onCreated?.(data.post);
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="card composer">
      <div className="composer-top">
        <Avatar user={user} size={42} />
        <textarea
          value={text}
          onChange={(event) => setText(event.target.value)}
          placeholder={`What's happening around campus, ${user.fullName.split(' ')[0]}?`}
          rows={text.length > 90 ? 4 : 2}
          maxLength={4000}
          aria-label="Write a post"
        />
      </div>

      {photos.length ? (
        <div className={`composer-previews media-${photos.length}`}>
          {photos.map((photo, index) => (
            <div className="composer-preview" key={photo.preview}>
              <img src={photo.preview} alt={`Selected photo ${index + 1}`} />
              <button type="button" className="preview-remove" onClick={() => removePhoto(index)} aria-label="Remove photo">
                <CloseIcon size={14} />
              </button>
            </div>
          ))}
        </div>
      ) : null}

      {video ? (
        <div className="composer-video">
          <video src={video.preview} controls playsInline preload="metadata" />
          <button type="button" className="preview-remove" onClick={removeVideo} aria-label="Remove video">
            <CloseIcon size={14} />
          </button>
        </div>
      ) : null}

      {error ? <p className="form-error">{error}</p> : null}

      <div className="composer-bar">
        <div className="composer-tools">
          <button
            type="button"
            className="tool-btn"
            onClick={() => photoInput.current?.click()}
            disabled={Boolean(video) || photos.length >= MAX_PHOTOS}
          >
            <PhotoIcon size={19} />
            <span>Photo</span>
          </button>
          <button
            type="button"
            className="tool-btn"
            onClick={() => videoInput.current?.click()}
            disabled={photos.length > 0 || Boolean(video)}
          >
            <VideoIcon size={19} />
            <span>Video</span>
          </button>
          <span className="composer-visibility">
            <GlobeIcon size={14} />
            Society
          </span>
        </div>
        <button type="submit" className="btn btn-primary" onClick={submit} disabled={busy}>
          {busy ? 'Posting…' : 'Post'}
        </button>
      </div>

      <input ref={photoInput} type="file" accept="image/*" multiple hidden onChange={addPhotos} />
      <input ref={videoInput} type="file" accept="video/*" hidden onChange={addVideo} />
      <p className="composer-hint">Up to {MAX_PHOTOS} photos, or one video with a caption.</p>
    </section>
  );
}
