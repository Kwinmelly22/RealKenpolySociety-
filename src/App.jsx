import { useCallback, useEffect, useState } from 'react';
import { get, postJson } from './lib/api.js';
import { startLive, stopLive } from './lib/live.js';
import AuthPage from './pages/AuthPage.jsx';
import HomePage from './pages/HomePage.jsx';
import ExplorePage from './pages/ExplorePage.jsx';
import MapPage from './pages/MapPage.jsx';
import ProfilePage from './pages/ProfilePage.jsx';
import MessagesPage from './pages/MessagesPage.jsx';
import NotificationsPage from './pages/NotificationsPage.jsx';
import SettingsPage from './pages/SettingsPage.jsx';
import GroupPage from './pages/GroupPage.jsx';
import PostPage from './pages/PostPage.jsx';
import Shell from './components/Shell.jsx';

export default function App() {
  const [user, setUser] = useState(undefined);
  const [meta, setMeta] = useState(null);
  const [path, setPath] = useState(window.location.pathname);
  const [bootError, setBootError] = useState('');

  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const [me, metaData] = await Promise.all([get('/auth/me'), get('/meta')]);
        if (!active) return;
        setUser(me.user);
        setMeta(metaData);
      } catch (error) {
        if (!active) return;
        setBootError(error.message);
        setUser(null);
      }
    })();
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    const onPop = () => setPath(window.location.pathname);
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, []);

  // Appearance is stored on the student account and applied to the whole app.
  useEffect(() => {
    const theme = user && user.theme === 'dark' ? 'dark' : 'light';
    document.documentElement.dataset.theme = theme;
    document.documentElement.style.colorScheme = theme;
  }, [user?.theme]);

  // One shared realtime stream for message/notification badges and presence.
  useEffect(() => {
    if (!user?.id) return undefined;
    startLive();
    return () => stopLive();
  }, [user?.id]);

  const navigate = useCallback((next) => {
    const target = next || '/';
    if (target === window.location.pathname) {
      window.scrollTo({ top: 0, behavior: 'smooth' });
      return;
    }
    window.history.pushState({}, '', target);
    setPath(target);
    window.scrollTo({ top: 0 });
  }, []);

  const handleLogout = useCallback(async () => {
    try {
      await postJson('/auth/logout', {});
    } catch {
      /* cookie is cleared server-side on success; ignore network errors */
    }
    stopLive();
    setUser(null);
    window.history.pushState({}, '', '/');
    setPath('/');
  }, []);

  const handleAuthed = useCallback((nextUser) => {
    setUser(nextUser);
    window.history.pushState({}, '', '/');
    setPath('/');
  }, []);

  if (user === undefined) {
    return (
      <div className="boot-screen">
        <div className="brand-badge brand-badge-lg">RKS</div>
        <h1>Real Kenpoly Society</h1>
        <p>{bootError || 'Connecting to campus…'}</p>
      </div>
    );
  }

  if (!user) {
    return <AuthPage meta={meta} onAuthed={handleAuthed} bootError={bootError} />;
  }

  const profileMatch = path.match(/^\/u\/([^/]+)\/?$/);
  const threadMatch = path.match(/^\/messages\/(\d+)\/?$/);
  const postMatch = path.match(/^\/post\/(\d+)\/?$/);
  const shareMatch = path.match(/^\/p\/([^/]+)\/?$/);
  let page = null;

  if (path === '/' || path === '') {
    page = <HomePage user={user} meta={meta} navigate={navigate} />;
  } else if (path === '/explore') {
    page = <ExplorePage user={user} meta={meta} navigate={navigate} />;
  } else if (path === '/map') {
    page = <MapPage user={user} meta={meta} />;
  } else if (path === '/profile') {
    page = (
      <ProfilePage
        user={user}
        nickname={user.nickname}
        meta={meta}
        onUserUpdate={setUser}
        navigate={navigate}
      />
    );
  } else if (profileMatch) {
    page = (
      <ProfilePage
        user={user}
        nickname={decodeURIComponent(profileMatch[1])}
        meta={meta}
        onUserUpdate={setUser}
        navigate={navigate}
      />
    );
  } else if (path === '/messages') {
    page = <MessagesPage viewer={user} navigate={navigate} conversationId={null} />;
  } else if (threadMatch) {
    page = <MessagesPage viewer={user} navigate={navigate} conversationId={Number(threadMatch[1])} />;
  } else if (path === '/notifications') {
    page = <NotificationsPage viewer={user} navigate={navigate} />;
  } else if (path === '/settings') {
    page = (
      <SettingsPage
        user={user}
        meta={meta}
        navigate={navigate}
        onUserUpdate={setUser}
        onLogout={handleLogout}
      />
    );
  } else if (path === '/group') {
    page = <GroupPage user={user} navigate={navigate} />;
  } else if (postMatch) {
    page = <PostPage user={user} postId={Number(postMatch[1])} navigate={navigate} />;
  } else if (shareMatch) {
    page = <PostPage user={user} token={decodeURIComponent(shareMatch[1])} navigate={navigate} />;
  } else {
    page = (
      <div className="card empty-state">
        <h2>Page not found</h2>
        <p>The page you were looking for does not exist.</p>
        <button type="button" className="btn btn-primary" onClick={() => navigate('/')}>
          Back to home
        </button>
      </div>
    );
  }

  return (
    <Shell user={user} path={path} navigate={navigate} onLogout={handleLogout} meta={meta}>
      {page}
    </Shell>
  );
}
