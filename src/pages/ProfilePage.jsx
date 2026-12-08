import { useCallback, useEffect, useState } from 'react';
import Avatar from '../components/Avatar.jsx';
import Confirm from '../components/Confirm.jsx';
import Feed from '../components/Feed.jsx';
import Modal from '../components/Modal.jsx';
import { get, postJson, remove } from '../lib/api.js';
import { timeAgo } from '../lib/format.js';
import { ChatIcon, CrownIcon, SettingsIcon } from '../components/icons-extra.jsx';

export default function ProfilePage({ user, nickname = null, navigate, onUserUpdate }) {
  const target = nickname || user.nickname;
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [people, setPeople] = useState(null);
  const [peopleTitle, setPeopleTitle] = useState('');
  const [peopleLoading, setPeopleLoading] = useState(false);
  const [confirmBlock, setConfirmBlock] = useState(false);
  const [actionError, setActionError] = useState('');

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const result = await get(`/users/${encodeURIComponent(target)}`);
      setData(result);
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }, [target]);

  useEffect(() => {
    load();
  }, [load]);

  const toggleFollow = async () => {
    if (!data || busy) return;
    setBusy(true);
    setActionError('');
    try {
      if (data.isFollowing) await remove(`/users/${target}/follow`);
      else await postJson(`/users/${target}/follow`, {});
      await load();
    } catch (err) {
      setActionError(err.message);
    } finally {
      setBusy(false);
    }
  };

  const startConversation = async () => {
    setActionError('');
    try {
      const result = await postJson('/conversations', { nickname: target });
      navigate(`/messages/${result.conversationId}`);
    } catch (err) {
      setActionError(err.message);
    }
  };

  const toggleBlock = async () => {
    setActionError('');
    try {
      if (data.isBlocked) await remove(`/users/${target}/block`);
      else await postJson(`/users/${target}/block`, {});
      setConfirmBlock(false);
      await load();
    } catch (err) {
      setActionError(err.message);
    }
  };

  const openPeople = async (kind) => {
    setPeopleTitle(kind === 'followers' ? 'Followers' : 'Following');
    setPeople([]);
    setPeopleLoading(true);
    try {
      const result = await get(`/users/${target}/${kind}`);
      setPeople(result.users || []);
    } catch (err) {
      setActionError(err.message);
      setPeople([]);
    } finally {
      setPeopleLoading(false);
    }
  };

  if (loading) {
    return (
      <div className="page-stack">
        <p className="empty-note">Loading profile…</p>
      </div>
    );
  }

  if (error) {
    return (
      <div className="page-stack">
        <div className="card">
          <p className="form-error">{error}</p>
          <button type="button" className="btn btn-ghost btn-sm" onClick={() => navigate('/')}>
            Back to feed
          </button>
        </div>
      </div>
    );
  }

  const profile = data.user;
  const isMe = data.isMe;

  return (
    <div className="page-stack profile-page">
      <section className="card profile-hero">
        <div className="profile-cover" aria-hidden="true" />
        <div className="profile-identity">
          <Avatar user={profile} size={92} ring />
          <div className="profile-name">
            <h2>
              {profile.fullName}
              {profile.isOwner ? (
                <span className="crown" title="Platform owner">
                  <CrownIcon size={18} />
                </span>
              ) : null}
            </h2>
            <p className="profile-nick">@{profile.nickname}</p>
            <p className="profile-meta">
              {profile.department} · {profile.level}
              {profile.online ? <span className="presence is-online">Online</span> : <span className="presence">Offline</span>}
            </p>
          </div>
        </div>

        {profile.bio ? <p className="profile-bio">{profile.bio}</p> : null}
        <p className="profile-since">Member since {new Date(profile.createdAt).toLocaleDateString()}</p>

        <div className="profile-stats">
          <div>
            <strong>{data.stats.posts}</strong>
            <span>Posts</span>
          </div>
          <button type="button" className="stat-btn" onClick={() => openPeople('followers')}>
            <strong>{data.stats.followers}</strong>
            <span>Followers</span>
          </button>
          <button type="button" className="stat-btn" onClick={() => openPeople('following')}>
            <strong>{data.stats.following}</strong>
            <span>Following</span>
          </button>
        </div>

        {actionError ? <p className="form-error">{actionError}</p> : null}

        <div className="profile-actions">
          {isMe ? (
            <button type="button" className="btn btn-ghost" onClick={() => navigate('/settings')}>
              <SettingsIcon size={16} /> Settings
            </button>
          ) : (
            <>
              {data.canFollow ? (
                <button type="button" className={`btn ${data.isFollowing ? 'btn-ghost' : 'btn-primary'}`} onClick={toggleFollow} disabled={busy}>
                  {data.isFollowing ? 'Following' : 'Follow'}
                </button>
              ) : null}
              {data.canMessage ? (
                <button type="button" className="btn btn-ghost" onClick={startConversation}>
                  <ChatIcon size={16} /> Message
                </button>
              ) : null}
              <button type="button" className="btn btn-ghost" onClick={() => setConfirmBlock(true)}>
                {data.isBlocked ? 'Unblock' : 'Block'}
              </button>
            </>
          )}
        </div>

        {data.isBlocked ? <p className="hint hint-warn">You have blocked this student. Unblock to see their posts.</p> : null}
        {data.blockedMe ? <p className="hint hint-warn">This student has blocked you.</p> : null}
      </section>

      {isMe && data.stats.stories > 0 ? (
        <p className="empty-note">You have {data.stats.stories} active story items on the home page.</p>
      ) : null}

      <Feed
        viewer={user}
        author={profile.nickname}
        refreshToken={data.stats.posts}
        onOpenProfile={(name) => navigate(`/u/${name}`)}
        emptyMessage={isMe ? 'You have not posted yet. Share something from the home page.' : 'No posts from this student yet.'}
      />

      {people ? (
        <Modal title={peopleTitle} onClose={() => setPeople(null)}>
          {peopleLoading ? <p className="empty-note">Loading…</p> : null}
          {!peopleLoading && people.length === 0 ? <p className="empty-note">Nobody here yet.</p> : null}
          <ul className="people-list">
            {people.map((person) => (
              <li key={person.id}>
                <button
                  type="button"
                  className="person-row"
                  onClick={() => {
                    setPeople(null);
                    navigate(`/u/${person.nickname}`);
                  }}
                >
                  <Avatar user={person} size={42} />
                  <span className="person-body">
                    <strong>
                      {person.fullName}
                      {person.isOwner ? <CrownIcon size={13} /> : null}
                    </strong>
                    <small>@{person.nickname}</small>
                  </span>
                  <span className={`presence ${person.online ? 'is-online' : ''}`.trim()}>
                    {person.online ? 'Online' : 'Offline'}
                  </span>
                </button>
              </li>
            ))}
          </ul>
        </Modal>
      ) : null}

      <Confirm
        open={confirmBlock}
        title={data.isBlocked ? 'Unblock this student?' : 'Block this student?'}
        message={
          data.isBlocked
            ? 'You will be able to see each other’s profiles and posts again. Previous follow relationships are not restored.'
            : 'They will not be able to message you, see your posts or follow you. Existing follows between you are removed.'
        }
        confirmLabel={data.isBlocked ? 'Unblock' : 'Block'}
        danger={!data.isBlocked}
        onConfirm={toggleBlock}
        onCancel={() => setConfirmBlock(false)}
      />
    </div>
  );
}
