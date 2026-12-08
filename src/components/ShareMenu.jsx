import { useEffect, useState } from 'react';
import Avatar from './Avatar.jsx';
import Modal from './Modal.jsx';
import { get, postJson } from '../lib/api.js';
import { SendIcon } from './icons.jsx';
import { CrownIcon, UsersIcon } from './icons-extra.jsx';

/**
 * Share sheet for a post: the phone's native share menu, copying the
 * permanent link, or sending the post as a private message.
 * Every successful channel is reported to the backend so the share count
 * reflects real shares only.
 */
export default function ShareMenu({ post, viewer, onClose, onShared }) {
  const [busy, setBusy] = useState('');
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');
  const [mode, setMode] = useState('menu');
  const [query, setQuery] = useState('');
  const [people, setPeople] = useState([]);
  const [searching, setSearching] = useState(false);

  const canNativeShare = typeof navigator !== 'undefined' && typeof navigator.share === 'function';

  const link = `${window.location.origin}/p/${post.shareToken || post.id}`;

  useEffect(() => {
    if (mode !== 'people') return undefined;
    let active = true;
    const timer = setTimeout(async () => {
      setSearching(true);
      setError('');
      try {
        const params = new URLSearchParams();
        if (query.trim()) params.set('q', query.trim());
        const data = await get(`/users?${params.toString()}`);
        if (active) {
          setPeople((data.users || []).filter((person) => person.id !== viewer?.id).slice(0, 20));
        }
      } catch (err) {
        if (active) setError(err.message);
      } finally {
        if (active) setSearching(false);
      }
    }, 250);
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [mode, query, viewer?.id]);

  async function recordShare(channel, extra = {}) {
    const data = await postJson(`/posts/${post.id}/share`, { channel, ...extra });
    if (typeof data.shareCount === 'number') onShared?.(data.shareCount);
    return data;
  }

  async function nativeShare() {
    if (busy) return;
    setBusy('native');
    setError('');
    try {
      await navigator.share({
        title: `${post.author?.fullName || 'Real Kenpoly Society'} on Real Kenpoly Society`,
        text: (post.content || 'A post from Real Kenpoly Society').slice(0, 160),
        url: link,
      });
      await recordShare('native');
      setNotice('Shared successfully.');
    } catch (err) {
      if (err?.name !== 'AbortError') setError('The share menu could not open. Copy the link instead.');
    } finally {
      setBusy('');
    }
  }

  async function copyLink() {
    if (busy) return;
    setBusy('copy');
    setError('');
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(link);
      } else {
        const helper = document.createElement('textarea');
        helper.value = link;
        document.body.appendChild(helper);
        helper.select();
        document.execCommand('copy');
        document.body.removeChild(helper);
      }
      await recordShare('link');
      setNotice('Link copied to your clipboard.');
    } catch {
      setError('Could not copy the link on this device.');
    } finally {
      setBusy('');
    }
  }

  async function sendTo(person) {
    if (busy) return;
    setBusy(`dm-${person.id}`);
    setError('');
    try {
      await recordShare('message', { userId: person.id });
      setNotice(`Sent to ${person.fullName}.`);
      setMode('menu');
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy('');
    }
  }

  return (
    <Modal title="Share post" onClose={onClose}>
      <div className="share-menu">
        <p className="share-preview">
          <strong>{post.author?.fullName || 'Student'}</strong>
          <span>{(post.content || 'Photo post').slice(0, 90)}</span>
        </p>

        {mode === 'menu' ? (
          <div className="share-options">
            {canNativeShare ? (
              <button type="button" className="share-option" onClick={nativeShare} disabled={busy === 'native'}>
                <span className="share-option-icon">
                  <UsersIcon size={18} />
                </span>
                <span>
                  <strong>Share to other apps</strong>
                  <small>WhatsApp, Instagram, Telegram and more</small>
                </span>
              </button>
            ) : null}

            <button type="button" className="share-option" onClick={copyLink} disabled={busy === 'copy'}>
              <span className="share-option-icon">
                <svg viewBox="0 0 24 24" width="18" height="18" fill="currentColor" aria-hidden="true">
                  <path d="M10 13a5 5 0 0 0 7.07 0l2.12-2.12a5 5 0 0 0-7.07-7.07l-1.13 1.13 1.41 1.41 1.13-1.13a3 3 0 1 1 4.24 4.24L15.65 11.6A3 3 0 0 1 11.4 11.6L10 13zm4-2a5 5 0 0 0-7.07 0L4.8 13.12a5 5 0 0 0 7.07 7.07l1.13-1.13-1.41-1.41-1.13 1.13a3 3 0 1 1-4.24-4.24l2.12-2.12a3 3 0 0 1 4.25 0L14 11z" />
                </svg>
              </span>
              <span>
                <strong>{busy === 'copy' ? 'Copying…' : 'Copy post link'}</strong>
                <small>{link.replace(/^https?:\/\//, '')}</small>
              </span>
            </button>

            <button type="button" className="share-option" onClick={() => { setMode('people'); setError(''); }}>
              <span className="share-option-icon">
                <SendIcon size={18} />
              </span>
              <span>
                <strong>Send in a message</strong>
                <small>Share privately with a student</small>
              </span>
            </button>
          </div>
        ) : (
          <div className="share-people">
            <input
              className="share-search"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder="Search people by name or nickname…"
              aria-label="Search people to share with"
            />
            {searching ? <p className="empty-note">Searching…</p> : null}
            {!searching && !people.length ? <p className="empty-note">No students found.</p> : null}
            <div className="share-people-list">
              {people.map((person) => (
                <button
                  key={person.id}
                  type="button"
                  className="share-person"
                  onClick={() => sendTo(person)}
                  disabled={busy === `dm-${person.id}`}
                >
                  <Avatar user={person} size={38} />
                  <span>
                    <strong>
                      {person.fullName}
                      {person.isOwner ? <CrownIcon size={12} /> : null}
                    </strong>
                    <small>@{person.nickname}</small>
                  </span>
                  <SendIcon size={16} />
                </button>
              ))}
            </div>
            <button type="button" className="btn btn-ghost btn-sm" onClick={() => setMode('menu')}>
              Back
            </button>
          </div>
        )}

        {notice ? <p className="share-notice">{notice}</p> : null}
        {error ? <p className="form-error">{error}</p> : null}
      </div>
    </Modal>
  );
}
