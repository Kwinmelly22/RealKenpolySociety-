import { useCallback, useEffect, useState } from 'react';
import Avatar from '../components/Avatar.jsx';
import Composer from '../components/Composer.jsx';
import PostCard from '../components/PostCard.jsx';
import Modal from '../components/Modal.jsx';
import { get, postJson } from '../lib/api.js';
import { timeAgo } from '../lib/format.js';
import { CrownIcon, MegaphoneIcon, UsersIcon } from '../components/icons-extra.jsx';

export default function GroupPage({ user, navigate }) {
  const [group, setGroup] = useState(null);
  const [members, setMembers] = useState([]);
  const [announcements, setAnnouncements] = useState([]);
  const [posts, setPosts] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [showMembers, setShowMembers] = useState(false);
  const [announcement, setAnnouncement] = useState('');
  const [announceError, setAnnounceError] = useState('');
  const [announceBusy, setAnnounceBusy] = useState(false);

  const load = useCallback(async () => {
    setError('');
    try {
      const data = await get('/groups/mine');
      setGroup(data.group);
      setMembers(data.members || []);
      setAnnouncements(data.announcements || []);
      const feed = await get(`/groups/${data.group.id}/posts`);
      setPosts(feed.items || []);
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const submitAnnouncement = async (event) => {
    event.preventDefault();
    setAnnounceError('');
    if (!announcement.trim()) return;
    setAnnounceBusy(true);
    try {
      const data = await postJson(`/groups/${group.id}/announcements`, { body: announcement.trim() });
      setAnnouncements((prev) => [data.announcement, ...prev]);
      setAnnouncement('');
    } catch (err) {
      setAnnounceError(err.message);
    } finally {
      setAnnounceBusy(false);
    }
  };

  if (loading) {
    return (
      <div className="page-stack">
        <p className="empty-note">Loading your departmental group…</p>
      </div>
    );
  }

  if (error) {
    return (
      <div className="page-stack">
        <div className="card">
          <p className="form-error">{error}</p>
          <button type="button" className="btn btn-ghost btn-sm" onClick={load}>
            Try again
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="page-stack group-page">
      <section className="card group-hero">
        <div>
          <p className="eyebrow">Your departmental group</p>
          <h2>
            {group.department} — {group.level}
          </h2>
          <p className="muted">
            {group.memberCount} {group.memberCount === 1 ? 'member' : 'members'} · Only students in this department and
            level can see this group.
          </p>
        </div>
        <button type="button" className="btn btn-ghost btn-sm" onClick={() => setShowMembers(true)}>
          <UsersIcon size={16} /> Members
        </button>
      </section>

      <Composer user={user} endpoint={`/groups/${group.id}/posts`} onCreated={(post) => setPosts((prev) => [post, ...prev])} />

      {announcements.length ? (
        <section className="card announcements">
          <h3>
            <MegaphoneIcon size={16} /> Announcements
          </h3>
          <ul>
            {announcements.map((item) => (
              <li key={item.id}>
                <Avatar user={item.author} size={34} />
                <div>
                  <strong>
                    {item.author?.fullName}
                    {item.author?.isOwner ? <CrownIcon size={13} /> : null}
                  </strong>
                  <p>{item.body}</p>
                  <small>{timeAgo(item.createdAt)}</small>
                </div>
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      <section className="card">
        <form className="settings-form" onSubmit={submitAnnouncement}>
          <label className="field field-wide">
            <span>Post a group announcement</span>
            <textarea
              value={announcement}
              onChange={(event) => setAnnouncement(event.target.value)}
              rows={2}
              maxLength={400}
              placeholder="Share something important with your group…"
            />
          </label>
          {announceError ? <p className="form-error">{announceError}</p> : null}
          <div className="settings-actions">
            <button type="submit" className="btn btn-primary btn-sm" disabled={announceBusy || !announcement.trim()}>
              {announceBusy ? 'Posting…' : 'Post announcement'}
            </button>
          </div>
        </form>
      </section>

      {posts.length === 0 ? (
        <div className="card empty-note">No group posts yet. Start the conversation above.</div>
      ) : (
        posts.map((post) => (
          <PostCard
            key={post.id}
            post={post}
            viewer={user}
            onOpenProfile={(nickname) => navigate(`/u/${nickname}`)}
            onDeleted={(id) => setPosts((prev) => prev.filter((item) => item.id !== id))}
          />
        ))
      )}

      {showMembers ? (
        <Modal title={`${group.department} — ${group.level} members`} onClose={() => setShowMembers(false)}>
          <ul className="people-list">
            {members.map((member) => (
              <li key={member.id}>
                <button
                  type="button"
                  className="person-row"
                  onClick={() => {
                    setShowMembers(false);
                    navigate(`/u/${member.nickname}`);
                  }}
                >
                  <Avatar user={member} size={40} />
                  <span className="person-body">
                    <strong>
                      {member.fullName}
                      {member.isOwner ? <CrownIcon size={13} /> : null}
                    </strong>
                    <small>@{member.nickname}</small>
                  </span>
                </button>
              </li>
            ))}
          </ul>
        </Modal>
      ) : null}
    </div>
  );
}
