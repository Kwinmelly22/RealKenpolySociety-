import { useEffect, useState } from 'react';
import Avatar from '../components/Avatar.jsx';
import { get } from '../lib/api.js';
import { SearchIcon } from '../components/icons.jsx';
import { CrownIcon, UsersIcon } from '../components/icons-extra.jsx';

export default function ExplorePage({ user, meta, navigate }) {
  const [query, setQuery] = useState('');
  const [department, setDepartment] = useState('');
  const [users, setUsers] = useState([]);
  const [group, setGroup] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    let active = true;
    get('/groups/mine')
      .then((data) => {
        if (active) setGroup(data.group);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    let active = true;
    const timer = setTimeout(async () => {
      setLoading(true);
      setError('');
      try {
        const params = new URLSearchParams();
        if (query.trim()) params.set('q', query.trim());
        if (department) params.set('department', department);
        const data = await get(`/users?${params.toString()}`);
        if (active) setUsers(data.users || []);
      } catch (err) {
        if (active) setError(err.message);
      } finally {
        if (active) setLoading(false);
      }
    }, 280);
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [query, department]);

  return (
    <div className="page explore-page">
      <section className="card explore-head">
        <h1>Explore the society</h1>
        <p>Find students by name, nickname or department across Kenpoly, Bori.</p>
        <div className="explore-controls">
          <div className="search-field">
            <SearchIcon size={18} />
            <input
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder="Search students, nicknames, departments…"
              aria-label="Search students"
            />
          </div>
          <select value={department} onChange={(event) => setDepartment(event.target.value)} aria-label="Filter by department">
            <option value="">All departments</option>
            {(meta?.departments || []).map((item) => (
              <option key={item} value={item}>
                {item}
              </option>
            ))}
          </select>
        </div>
      </section>

      {error ? <p className="form-error">{error}</p> : null}

      {group ? (
        <button type="button" className="card group-card" onClick={() => navigate('/group')}>
          <span className="group-card-icon">
            <UsersIcon size={22} />
          </span>
          <span className="group-card-body">
            <small>Your departmental group</small>
            <strong>
              {group.department} — {group.level}
            </strong>
            <span>{group.memberCount} member{group.memberCount === 1 ? '' : 's'} · members only</span>
          </span>
          <span className="group-card-open">Open</span>
        </button>
      ) : null}

      <div className="section-head">
        <h2>{query || department ? 'Search results' : 'Students on the society'}</h2>
        <span className="section-sub">
          {loading ? 'Searching…' : `${users.length} student${users.length === 1 ? '' : 's'}`}
        </span>
      </div>

      {!loading && !users.length ? (
        <div className="card empty-state">
          <h3>No students found</h3>
          <p>Try another name or department.</p>
        </div>
      ) : null}

      <div className="student-grid">
        {users.map((student) => (
          <button
            key={student.id}
            type="button"
            className="card student-card"
            onClick={() => navigate(`/u/${encodeURIComponent(student.nickname)}`)}
          >
            <Avatar user={student} size={54} ring />
            <strong>
              {student.fullName}
              {student.isOwner ? <CrownIcon size={13} /> : null}
            </strong>
            <span className="student-nick">@{student.nickname}</span>
            <span className="student-dept">{student.department}</span>
            <span className="chip chip-sm">{student.level}</span>
            <span className="student-posts">
              {student.postCount} post{student.postCount === 1 ? '' : 's'}
            </span>
          </button>
        ))}
      </div>

      {!query && !department && users.length === 0 && !loading ? (
        <p className="muted-note">Invite your coursemates — the first students to join appear here.</p>
      ) : null}
    </div>
  );
}
