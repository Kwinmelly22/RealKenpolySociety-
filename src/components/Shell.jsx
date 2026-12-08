import Avatar from './Avatar.jsx';
import {
  CompassIcon,
  HomeIcon,
  LogoutIcon,
  MapIcon,
  SearchIcon,
  SchoolIcon,
  SparkIcon,
  UserIcon,
} from './icons.jsx';
import { BellIcon, ChatIcon, SettingsIcon, UsersIcon } from './icons-extra.jsx';
import { useBadges } from '../lib/live.js';

const NAV = [
  { path: '/', label: 'Home', Icon: HomeIcon },
  { path: '/explore', label: 'Explore', Icon: CompassIcon },
  { path: '/map', label: 'Bori Map', Icon: MapIcon },
  { path: '/profile', label: 'Profile', Icon: UserIcon },
];

function isActive(path, itemPath) {
  if (itemPath === '/') return path === '/';
  if (itemPath === '/profile') {
    return path === '/profile' || path.startsWith('/u/') || path === '/settings';
  }
  if (itemPath === '/explore') return path === '/explore' || path === '/group';
  return path === itemPath;
}

function Counter({ count, label }) {
  if (!count) return null;
  return (
    <span className="count-badge" aria-label={`${count} unread ${label}`}>
      {count > 99 ? '99+' : count}
    </span>
  );
}

function Brand({ onClick }) {
  return (
    <button type="button" className="brand" onClick={onClick} aria-label="Real Kenpoly Society home">
      <span className="brand-badge">RKS</span>
      <span className="brand-text">
        <strong>Real Kenpoly</strong>
        <small>Society</small>
      </span>
    </button>
  );
}

export default function Shell({ user, path, navigate, onLogout, meta, children }) {
  const departmentsCount = meta?.departments?.length || 0;
  const badges = useBadges();

  return (
    <div className="app-shell">
      <header className="topbar">
        <div className="topbar-inner">
          <Brand onClick={() => navigate('/')} />
          <button type="button" className="topbar-search" onClick={() => navigate('/explore')}>
            <SearchIcon size={18} />
            <span>Search students, departments…</span>
          </button>
          <div className="topbar-actions">
            <button
              type="button"
              className={`icon-btn topbar-live ${path.startsWith('/messages') ? 'is-active' : ''}`.trim()}
              onClick={() => navigate('/messages')}
              aria-label={
                badges.messages ? `Messages, ${badges.messages} unread` : 'Messages'
              }
              title="Messages"
            >
              <ChatIcon size={22} />
              <Counter count={badges.messages} label="messages" />
            </button>
            <button
              type="button"
              className={`icon-btn topbar-live ${path === '/notifications' ? 'is-active' : ''}`.trim()}
              onClick={() => navigate('/notifications')}
              aria-label={
                badges.notifications ? `Notifications, ${badges.notifications} unread` : 'Notifications'
              }
              title="Notifications"
            >
              <BellIcon size={22} />
              <Counter count={badges.notifications} label="notifications" />
            </button>
            <button
              type="button"
              className="topbar-profile"
              onClick={() => navigate('/profile')}
              aria-label="Open your profile"
            >
              <Avatar user={user} size={34} />
              <span className="topbar-profile-name">{user.fullName.split(' ')[0]}</span>
            </button>
            <button type="button" className="icon-btn icon-btn-muted" onClick={onLogout} aria-label="Sign out">
              <LogoutIcon size={20} />
            </button>
          </div>
        </div>
      </header>

      <div className="layout">
        <aside className="side-nav">
          <nav aria-label="Sections">
            {NAV.map(({ path: itemPath, label, Icon }) => (
              <button
                key={itemPath}
                type="button"
                className={`side-link ${isActive(path, itemPath) ? 'is-active' : ''}`.trim()}
                onClick={() => navigate(itemPath)}
              >
                <span className="side-link-icon">
                  <Icon size={22} />
                </span>
                {label}
              </button>
            ))}
            <div className="side-divider" />
            <button
              type="button"
              className={`side-link ${path.startsWith('/messages') ? 'is-active' : ''}`.trim()}
              onClick={() => navigate('/messages')}
            >
              <span className="side-link-icon">
                <ChatIcon size={22} />
              </span>
              Messages
              <Counter count={badges.messages} label="messages" />
            </button>
            <button
              type="button"
              className={`side-link ${path === '/notifications' ? 'is-active' : ''}`.trim()}
              onClick={() => navigate('/notifications')}
            >
              <span className="side-link-icon">
                <BellIcon size={22} />
              </span>
              Notifications
              <Counter count={badges.notifications} label="notifications" />
            </button>
            <button
              type="button"
              className={`side-link ${path === '/group' ? 'is-active' : ''}`.trim()}
              onClick={() => navigate('/group')}
            >
              <span className="side-link-icon">
                <UsersIcon size={22} />
              </span>
              My department group
            </button>
            <button
              type="button"
              className={`side-link ${path === '/settings' ? 'is-active' : ''}`.trim()}
              onClick={() => navigate('/settings')}
            >
              <span className="side-link-icon">
                <SettingsIcon size={22} />
              </span>
              Settings
            </button>
          </nav>
          <div className="side-card">
            <span className="side-card-icon">
              <SchoolIcon size={20} />
            </span>
            <div>
              <strong>KENPOLY, Bori</strong>
              <p>{departmentsCount ? `${departmentsCount} departments` : 'Rivers State'} · Ogoni</p>
            </div>
          </div>
          <p className="side-foot">
            Real Kenpoly Society is a student-built network for Kenule Beeson Saro-Wiwa Polytechnic, Bori.
          </p>
        </aside>

        <main className="main-col">{children}</main>

        <aside className="rail">
          <section className="card rail-card">
            <div className="rail-profile">
              <Avatar user={user} size={56} ring />
              <div>
                <strong>{user.fullName}</strong>
                <p>@{user.nickname}</p>
              </div>
            </div>
            <dl className="rail-facts">
              <div>
                <dt>Department</dt>
                <dd>{user.department}</dd>
              </div>
              <div>
                <dt>Level</dt>
                <dd>{user.level}</dd>
              </div>
            </dl>
            <button type="button" className="btn btn-ghost btn-block" onClick={() => navigate('/profile')}>
              View my profile
            </button>
            <button type="button" className="btn btn-soft btn-block" onClick={() => navigate('/settings')}>
              Settings
            </button>
          </section>

          <section className="card rail-card">
            <div className="rail-head">
              <span className="rail-icon">
                <UsersIcon size={18} />
              </span>
              <h3>Department group</h3>
            </div>
            <p className="rail-text">
              Your group is {user.department} — {user.level}. Only verified members can read or post there.
            </p>
            <button type="button" className="btn btn-soft btn-block" onClick={() => navigate('/group')}>
              Open my group
            </button>
          </section>

          <section className="card rail-card">
            <div className="rail-head">
              <span className="rail-icon">
                <MapIcon size={18} />
              </span>
              <h3>Bori Map</h3>
            </div>
            <p className="rail-text">
              Find the campus gate, library, hostels, market and motor park around Bori town.
            </p>
            <button type="button" className="btn btn-soft btn-block" onClick={() => navigate('/map')}>
              Open the map
            </button>
          </section>

          <section className="card rail-card">
            <div className="rail-head">
              <span className="rail-icon">
                <SparkIcon size={18} />
              </span>
              <h3>Society tip</h3>
            </div>
            <p className="rail-text">
              Your nickname and 4-digit PIN are all you need to sign back in — keep the PIN to yourself.
            </p>
          </section>
        </aside>
      </div>

      <nav className="bottom-nav" aria-label="Primary">
        {NAV.map(({ path: itemPath, label, Icon }) => (
          <button
            key={itemPath}
            type="button"
            className={`bottom-link ${isActive(path, itemPath) ? 'is-active' : ''}`.trim()}
            onClick={() => navigate(itemPath)}
            aria-current={isActive(path, itemPath) ? 'page' : undefined}
          >
            <span className="bottom-link-icon">
              <Icon size={24} />
              {itemPath === '/' ? <Counter count={badges.messages} label="messages" /> : null}
            </span>
            <span>{label}</span>
          </button>
        ))}
      </nav>
    </div>
  );
}
