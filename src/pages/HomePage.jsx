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

export default function HomePage({ user, navigate }) {
  const [refreshToken, setRefreshToken] = useState(0);
  const [stats, setStats] = useState(null);

  useEffect(() => {
    let active = true;
    get(`/users/${encodeURIComponent(user.nickname)}`)
      .then((data) => {
        if (active) setStats(data.stats);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [user.nickname]);

  const firstName = user.fullName.split(' ')[0];

  return (
    <div className="page home-page">
      <section className="card welcome-card">
        <div className="welcome-main">
          <Avatar user={user} size={56} ring />
          <div className="welcome-text">
            <h1>
              {greeting()}, {firstName} 👋
            </h1>
            <p>
              Welcome to Real Kenpoly Society — your {user.department} community at {user.level}.
            </p>
          </div>
        </div>
        <div className="welcome-chips">
          <span className="chip">@{user.nickname}</span>
          <span className="chip">{user.level}</span>
          {stats ? (
            <span className="chip">
              {stats.posts} post{stats.posts === 1 ? '' : 's'}
            </span>
          ) : null}
          {stats ? (
            <span className="chip">
              {stats.likes} like{stats.likes === 1 ? '' : 's'} received
            </span>
          ) : null}
          <button type="button" className="chip chip-action" onClick={() => navigate('/profile')}>
            Your profile
          </button>
        </div>
      </section>

      <Stories user={user} />

      <Composer user={user} onCreated={() => setRefreshToken((token) => token + 1)} />

      <div className="section-head">
        <h2>Society feed</h2>
        <span className="section-sub">Latest from students across campus</span>
      </div>

      <Feed
        viewer={user}
        refreshToken={refreshToken}
        onOpenProfile={(nickname) => navigate(`/u/${encodeURIComponent(nickname)}`)}
        emptyMessage="Share the first post with the society — a notice, a photo from campus, or a video."
      />
    </div>
  );
}
