import Avatar from './Avatar.jsx';
import { CompassIcon, HomeIcon, LogoutIcon, MapIcon, SearchIcon, UserIcon } from './icons.jsx';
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

export default function Shell({ user, path, navigate, onLogout, children }) {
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
              className={`icon-btn ${path.startsWith('/messages') ? 'is-active' : ''}`.trim()}
              onClick={() => navigate('/messages')}
              aria-label={badges.messages ? `Messages, ${badges.messages} unread` : 'Messages'}
              title="Messages"
            >
              <ChatIcon size={21} />
              <Counter count={badges.messages} label="messages" />
            </button>
            <button
              type="button"
              className={`icon-btn ${path === '/notifications' ? 'is-active' : ''}`.trim()}
              onClick={() => navigate('/notifications')}
              aria-label={
                badges.notifications ? `Notifications, ${badges.notifications} unread` : 'Notifications'
              }
              title="Notifications"
            >
              <BellIcon size={21} />
              <Counter count={badges.notifications} label="notifications" />
            </button>
            <button
              type="button"
              className="topbar-profile"
              onClick={() => navigate('/profile')}
              aria-label="Open your profile"
            >
              <Avatar user={user} size={32} />
              <span className="topbar-profile-name">{user.fullName.split(' ')[0]}</span>
            </button>
          </div>
        </div>
      </header>

      <div className="layout">
        {/* Desktop-only navigation. On small screens the single bottom bar is used instead. */}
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
            <div className="side-divider" />
            <button type="button" className="side-link" onClick={onLogout}>
              <span className="side-link-icon">
                <LogoutIcon size={22} />
              </span>
              Sign out
            </button>
          </nav>
        </aside>

        <main className="main-col">{children}</main>
      </div>

      {/* The only navigation on phones and tablets. */}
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
              <Icon size={23} />
            </span>
            <span>{label}</span>
          </button>
        ))}
      </nav>
    </div>
  );
}
