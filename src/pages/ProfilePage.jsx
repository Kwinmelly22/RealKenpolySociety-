import { useCallback, useEffect, useState } from 'react';
import Avatar from '../components/Avatar.jsx';
import Feed from '../components/Feed.jsx';
import Modal from '../components/Modal.jsx';
import { get, patchForm } from '../lib/api.js';
import { formatCount } from '../lib/format.js';
import { CalendarIcon, PhotoIcon, SchoolIcon } from '../components/icons.jsx';

function memberSince(value) {
  if (!value) return '';
  return new Date(value).toLocaleDateString(undefined, { month: 'long', year: 'numeric' });
}

export default function ProfilePage({ viewer, nickname, meta, onUserUpdate, navigate }) {
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  const [editing, setEditing] = useState(false);
  const [form, setForm] = useState({ bio: '', department: '', level: '' });
  const [avatarFile, setAvatarFile] = useState(null);
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState('');
  const [refreshToken, setRefreshToken] = useState(0);

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const result = await get(`/users/${encodeURIComponent(nickname)}`);
      setData(result);
      setForm({
        bio: result.user.bio || '',
        department: result.user.department,
        level: result.user.level,
      });
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }, [nickname]);

  useEffect(() => {
    load();
  }, [load]);

  async function saveProfile(event) {
    event.preventDefault();
    if (saving) return;
    setSaving(true);
    setFormError('');
    try {
      const body = new FormData();
      body.append('bio', form.bio);
      body.append('department', form.department);
      body.append('level', form.level);
      if (avatarFile) body.append('avatar', avatarFile);
      const result = await patchForm('/me', body);
      onUserUpdate?.(result.user);
      setAvatarFile(null);
      setEditing(false);
      await load();
      setRefreshToken((token) => token + 1);
    } catch (err) {
      setFormError(err.message);
    } finally {
      setSaving(false);
    }
  }

  if (loading && !data) {
    return <div className="card skeleton profile-skeleton" />;
  }

  if (error || !data) {
    return (
      <div className="card empty-state">
        <h2>Student not found</h2>
        <p>{error || 'This profile does not exist on the society.'}</p>
        <button type="button" className="btn btn-primary" onClick={() => navigate('/')}>
          Back to home
        </button>
      </div>
    );
  }

  const { user, stats, isMe } = data;

  return (
    <div className="page profile-page">
      <section className="card profile-header">
        <div className="profile-cover">
          <span className="profile-cover-mark">Real Kenpoly Society</span>
        </div>
        <div className="profile-body">
          <div className="profile-avatar">
            <Avatar user={user} size={112} ring />
          </div>
          <div className="profile-title">
            <h1>{user.fullName}</h1>
            <p className="profile-nick">@{user.nickname}</p>
            <p className="profile-meta">
              <SchoolIcon size={15} /> {user.department} · {user.level}
            </p>
            <p className="profile-meta">
              <CalendarIcon size={15} /> Joined {memberSince(user.createdAt)}
            </p>
            {user.bio ? <p className="profile-bio">{user.bio}</p> : null}
          </div>
          <div className="profile-actions">
            {isMe ? (
              <button type="button" className="btn btn-primary" onClick={() => setEditing(true)}>
                Edit profile
              </button>
            ) : (
              <button type="button" className="btn btn-soft" onClick={() => navigate('/explore')}>
                Find more students
              </button>
            )}
          </div>
        </div>
        <dl className="profile-stats">
          <div>
            <dt>Posts</dt>
            <dd>{formatCount(stats.posts)}</dd>
          </div>
          <div>
            <dt>Likes received</dt>
            <dd>{formatCount(stats.likes)}</dd>
          </div>
          <div>
            <dt>Comments</dt>
            <dd>{formatCount(stats.comments)}</dd>
          </div>
          <div>
            <dt>Active stories</dt>
            <dd>{formatCount(stats.stories)}</dd>
          </div>
        </dl>
      </section>

      <div className="section-head">
        <h2>{isMe ? 'Your posts' : `${user.fullName.split(' ')[0]}'s posts`}</h2>
      </div>

      <Feed
        viewer={viewer}
        author={user.nickname}
        refreshToken={refreshToken}
        onOpenProfile={(nick) => navigate(`/u/${encodeURIComponent(nick)}`)}
        emptyMessage={isMe ? 'You have not posted yet. Share something from the home page.' : 'This student has not posted yet.'}
      />

      {editing ? (
        <Modal title="Edit profile" onClose={() => setEditing(false)}>
          <form className="profile-form" onSubmit={saveProfile}>
            <div className="avatar-picker">
              <Avatar user={{ ...user, avatarUrl: avatarFile ? URL.createObjectURL(avatarFile) : user.avatarUrl }} size={64} ring />
              <label className="btn btn-ghost btn-sm">
                <PhotoIcon size={16} /> Change photo
                <input
                  type="file"
                  accept="image/*"
                  hidden
                  onChange={(event) => {
                    const file = (event.target.files || [])[0];
                    if (file) setAvatarFile(file);
                    event.target.value = '';
                  }}
                />
              </label>
            </div>
            <label className="field">
              <span>Bio</span>
              <textarea
                value={form.bio}
                onChange={(event) => setForm((prev) => ({ ...prev, bio: event.target.value }))}
                placeholder="Tell the society about yourself…"
                maxLength={240}
                rows={3}
              />
            </label>
            <label className="field">
              <span>Department</span>
              <select
                value={form.department}
                onChange={(event) => setForm((prev) => ({ ...prev, department: event.target.value }))}
              >
                {(meta?.departments || []).map((department) => (
                  <option key={department} value={department}>
                    {department}
                  </option>
                ))}
              </select>
            </label>
            <label className="field">
              <span>Academic level</span>
              <select value={form.level} onChange={(event) => setForm((prev) => ({ ...prev, level: event.target.value }))}>
                {(meta?.levels || []).map((level) => (
                  <option key={level} value={level}>
                    {level}
                  </option>
                ))}
              </select>
            </label>
            {formError ? <p className="form-error">{formError}</p> : null}
            <div className="story-actions">
              <button type="button" className="btn btn-ghost" onClick={() => setEditing(false)}>
                Cancel
              </button>
              <button type="submit" className="btn btn-primary" disabled={saving}>
                {saving ? 'Saving…' : 'Save changes'}
              </button>
            </div>
          </form>
        </Modal>
      ) : null}
    </div>
  );
}
