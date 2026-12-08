import { useEffect, useState } from 'react';
import Avatar from '../components/Avatar.jsx';
import Stories from '../components/Stories.jsx';
import Composer from '../components/Composer.jsx';
import Feed from '../components/Feed.jsx';
import { get } from '../lib/api.js';

function greeting() {
  const hour = new Date().getHours();
  if (hour < 12) return 'Good morning';
  if (hour < 17) return 'Good afternoon';
  return 'Good evening';
}

const STAT_LABELS = [
  { key: 'posts', label: 'Posts' },
  { key: 'followers', label: 'Followers' },
  { key: 'following', label: 'Following' },
];

export default function HomePage({ user, navigate }) {
  const [refreshToken, setRefreshToken] = useState(0);
  const [stats, setStats] = useState(null);

  useEffect(() => {
    let active = true;
    get(`/users/${encodeURIComponent(user.nickname)}`)
      .then((data) => {
        if (active) setStats(data.stats || null);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [user.nickname]);

  // Only real counters returned by the API are rendered — no invented numbers.
  const statCells = STAT_LABELS.filter(({ key }) => typeof stats?.[key] === 'number');

  return (
    <div className="page home-page">
      <section className="card hero">
        <div className="hero-main">
          <Avatar user={user} size={62} ring />
          <div className="hero-text">
            <p className="hero-eyebrow">{greeting()}</p>
            <h1 className="hero-name">{user.fullName}</h1>
            <p className="hero-nick">@{user.nickname}</p>
            <div className="hero-tags">
              <span className="hero-tag">{user.department}</span>
              <span className="hero-tag hero-tag-alt">{user.level}</span>
            </div>
          </div>
        </div>

        {statCells.length ? (
          <dl className="hero-stats">
            {statCells.map(({ key, label }) => (
              <div key={key}>
                <dt>{label}</dt>
                <dd>{stats[key]}</dd>
              </div>
            ))}
          </dl>
        ) : null}
      </section>

      <Stories user={user} />

      <Composer user={user} onCreated={() => setRefreshToken((token) => token + 1)} />

      <div className="section-head">
        <h2>Society feed</h2>
        <span className="section-sub">Posts from students in the society</span>
      </div>

      <Feed
        viewer={user}
        refreshToken={refreshToken}
        onOpenProfile={(nickname) => navigate(`/u/${encodeURIComponent(nickname)}`)}
        emptyMessage="No posts yet. Share the first update with the society."
      />
    </div>
  );
}
