import { useCallback, useEffect, useState } from 'react';
import Avatar from '../components/Avatar.jsx';
import { get, postJson } from '../lib/api.js';
import { onLive, refreshBadges, setBadges } from '../lib/live.js';
import { timeAgo } from '../lib/format.js';
import { CommentIcon, HeartIcon } from '../components/icons.jsx';
import { ChatIcon, MegaphoneIcon, UserPlusIcon, UsersIcon } from '../components/icons-extra.jsx';

const TYPE_META = {
  follow: { Icon: UserPlusIcon, tone: 'follow' },
  like: { Icon: HeartIcon, tone: 'like' },
  comment: { Icon: CommentIcon, tone: 'comment' },
  reply: { Icon: CommentIcon, tone: 'comment' },
  message: { Icon: ChatIcon, tone: 'message' },
  mention: { Icon: CommentIcon, tone: 'mention' },
  group_post: { Icon: UsersIcon, tone: 'group' },
  group_announcement: { Icon: MegaphoneIcon, tone: 'group' },
  announcement: { Icon: MegaphoneIcon, tone: 'announcement' },
};

function linkFor(item) {
  switch (item.type) {
    case 'follow':
      return item.actor ? `/u/${item.actor.nickname}` : '/notifications';
    case 'message':
      return item.conversationId ? `/messages/${item.conversationId}` : '/messages';
    case 'group_post':
    case 'group_announcement':
      return '/group';
    case 'announcement':
      return '/notifications';
    default:
      return item.postId ? `/post/${item.postId}` : '/notifications';
  }
}

export default function NotificationsPage({ viewer, navigate }) {
  const [items, setItems] = useState([]);
  const [unread, setUnread] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    try {
      const data = await get('/notifications');
      setItems(data.items || []);
      setUnread(data.unread || 0);
      setError('');
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  useEffect(
    () =>
      onLive('notification', () => {
        load();
      }),
    [load]
  );

  const open = async (item) => {
    const target = linkFor(item);
    if (!item.readAt) {
      setItems((prev) =>
        prev.map((entry) => (entry.id === item.id ? { ...entry, readAt: new Date().toISOString() } : entry))
      );
      setUnread((prev) => {
        const next = Math.max(0, prev - 1);
        setBadges({ notifications: next });
        return next;
      });
      postJson(`/notifications/${item.id}/read`, {})
        .then(refreshBadges)
        .catch(() => {});
    }
    navigate(target);
  };

  const markAll = async () => {
    try {
      await postJson('/notifications/read-all', {});
      const stamp = new Date().toISOString();
      setItems((prev) => prev.map((entry) => ({ ...entry, readAt: entry.readAt || stamp })));
      setUnread(0);
      setBadges({ notifications: 0 });
    } catch (err) {
      setError(err.message);
    }
  };

  return (
    <div className="page-stack">
      <section className="card">
        <div className="page-head page-head-row">
          <div>
            <h2>Notifications</h2>
            <p>{unread > 0 ? `${unread} unread update${unread === 1 ? '' : 's'}` : 'You are all caught up.'}</p>
          </div>
          {unread > 0 ? (
            <button type="button" className="btn btn-ghost btn-sm" onClick={markAll}>
              Mark all as read
            </button>
          ) : null}
        </div>

        {error ? <p className="form-error">{error}</p> : null}

        {loading ? (
          <p className="empty-note">Loading notifications…</p>
        ) : items.length === 0 ? (
          <p className="empty-note">
            No notifications yet. Follows, likes, comments, messages and group activity will appear here.
          </p>
        ) : (
          <ul className="notification-list">
            {items.map((item) => {
              const meta = TYPE_META[item.type] || { Icon: MegaphoneIcon, tone: 'default' };
              const { Icon } = meta;
              return (
                <li key={item.id}>
                  <button
                    type="button"
                    className={`notification-row ${item.readAt ? '' : 'is-unread'}`.trim()}
                    onClick={() => open(item)}
                  >
                    <span className="notification-avatar">
                      {item.actor ? (
                        <Avatar user={item.actor} size={44} />
                      ) : (
                        <span className="brand-badge">RKS</span>
                      )}
                      <span className={`notification-type tone-${meta.tone}`}>
                        <Icon size={12} />
                      </span>
                    </span>
                    <span className="notification-body">
                      <strong>{item.actor ? item.actor.fullName : 'Real Kenpoly Society'}</strong>
                      <span>{item.body}</span>
                      {item.postPreview ? <em>“{item.postPreview}”</em> : null}
                      <small>{timeAgo(item.createdAt)}</small>
                    </span>
                    {item.readAt ? null : <span className="unread-dot" aria-label="Unread" />}
                  </button>
                </li>
              );
            })}
          </ul>
        )}
      </section>
    </div>
  );
}
