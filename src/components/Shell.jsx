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

const NAV = [
  { path: '/', label: 'Home', Icon: HomeIcon },
  { path: '/explore', label: 'Explore', Icon: CompassIcon },
  { path: '/map', label: 'Bori Map', Icon: MapIcon },
  { path: '/profile', label: 'Profile', Icon: UserIcon },
];

function isActive(path, itemPath) {
  if (itemPath === '/') return path === '/';
  if (itemPath === '/profile') return path === '/profile' || path.startsWith('/u/');
  return path === itemPath;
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
            <Icon size={24} />
            <span>{label}</span>
          </button>
        ))}
      </nav>
    </div>
  );
}
