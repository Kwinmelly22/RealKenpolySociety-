import { useCallback, useEffect, useState } from 'react';
import Avatar from '../components/Avatar.jsx';
import { get, postJson, remove } from '../lib/api.js';
import { timeAgo } from '../lib/format.js';
import { SearchIcon, TrashIcon } from '../components/icons.jsx';
import { CrownIcon, UsersIcon } from '../components/icons-extra.jsx';

const SECTIONS = [
  {
    kind: 'school-update',
    title: 'School Updates',
    subtitle: 'Official notices about Kenpoly — posted by the platform owner',
    icon: '📣',
    composerTitle: 'Post an update',
    fields: ['title', 'body'],
    ownerOnly: true,
  },
  {
    kind: 'event',
    title: 'Events',
    subtitle: 'What is happening around Bori and on campus',
    icon: '📅',
    composerTitle: 'Add an event',
    fields: ['title', 'body', 'venue', 'eventAt'],
  },
  {
    kind: 'marketplace',
    title: 'Marketplace',
    subtitle: 'Buy, sell and swap with fellow students',
    icon: '🛍️',
    composerTitle: 'List an item',
    fields: ['title', 'body', 'price', 'contact'],
  },
  {
    kind: 'real-gist',
    title: 'Real Gist',
    subtitle: 'Campus talk and everyday conversation',
    icon: '💬',
    composerTitle: 'Start a gist',
    fields: ['title', 'body'],
  },
  {
    kind: 'crush',
    title: 'Crush + Anonymous Zone',
    subtitle: 'Say it anonymously — your name is never attached',
    icon: '💚',
    composerTitle: 'Post anonymously',
    fields: ['body'],
    anonymous: true,
  },
];

function EmptySection({ section }) {
  return (
    <p className="empty-note">
      {section.kind === 'crush'
        ? 'Nothing here yet. Post the first anonymous message.'
        : `Nothing in ${section.title} yet.`}
    </p>
  );
}

function SectionComposer({ section, user, onCreated, onCancel }) {
  const [form, setForm] = useState({ title: '', body: '', venue: '', eventAt: '', price: '', contact: '' });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const set = (key) => (event) => setForm((prev) => ({ ...prev, [key]: event.target.value }));

  async function submit(event) {
    event.preventDefault();
    if (busy) return;
    setBusy(true);
    setError('');
    try {
      const payload = { kind: section.kind };
      section.fields.forEach((field) => {
        payload[field] = form[field];
      });
      const data = await postJson('/explore/items', payload);
      onCreated?.(data.item);
      setForm({ title: '', body: '', venue: '', eventAt: '', price: '', contact: '' });
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <form className="explore-composer" onSubmit={submit}>
      {section.fields.includes('title') ? (
        <input
          value={form.title}
          onChange={set('title')}
          placeholder={section.kind === 'event' ? 'Event name' : section.kind === 'marketplace' ? 'Item name' : 'Title'}
          maxLength={120}
          aria-label="Title"
        />
      ) : null}
      <textarea
        value={form.body}
        onChange={set('body')}
        rows={3}
        maxLength={2000}
        placeholder={section.anonymous ? 'Write your anonymous message…' : 'Write the details…'}
        aria-label="Details"
      />
      {section.fields.includes('venue') ? (
        <input value={form.venue} onChange={set('venue')} placeholder="Venue" maxLength={120} aria-label="Venue" />
      ) : null}
      {section.fields.includes('eventAt') ? (
        <input
          type="datetime-local"
          value={form.eventAt}
          onChange={set('eventAt')}
          aria-label="Event date and time"
        />
      ) : null}
      {section.fields.includes('price') ? (
        <input value={form.price} onChange={set('price')} placeholder="Price (e.g. ₦2,500)" maxLength={40} aria-label="Price" />
      ) : null}
      {section.fields.includes('contact') ? (
        <input value={form.contact} onChange={set('contact')} placeholder="How to reach you" maxLength={80} aria-label="Contact" />
      ) : null}
      {section.anonymous ? (
        <p className="muted-note">Your name, nickname and picture are not shown on anonymous posts.</p>
      ) : null}
      {error ? <p className="form-error">{error}</p> : null}
      <div className="explore-composer-actions">
        <button type="button" className="btn btn-ghost btn-sm" onClick={onCancel} disabled={busy}>
          Cancel
        </button>
        <button type="submit" className="btn btn-primary btn-sm" disabled={busy}>
          {busy ? 'Posting…' : 'Post'}
        </button>
      </div>
      {section.ownerOnly && user?.isOwner ? (
        <p className="muted-note">Only the verified owner account can publish school updates.</p>
      ) : null}
    </form>
  );
}

function ExploreItem({ item, viewer, onDeleted }) {
  const [busy, setBusy] = useState(false);
  const mine = item.mine || item.author?.id === viewer?.id;

  async function del() {
    if (busy) return;
    if (!window.confirm('Remove this item?')) return;
    setBusy(true);
    try {
      await remove(`/explore/items/${item.id}`);
      onDeleted?.(item.id);
    } finally {
      setBusy(false);
    }
  }

  return (
    <article className="explore-item">
      <header>
        {item.anonymous ? (
          <span className="explore-anon-avatar" aria-hidden="true">
            💚
          </span>
        ) : (
          <Avatar user={item.author} size={34} />
        )}
        <div className="explore-item-who">
          <strong>
            {item.author?.fullName || 'Student'}
            {item.author?.isOwner ? <CrownIcon size={12} /> : null}
          </strong>
          <small>
            {item.anonymous ? 'Anonymous' : `@${item.author?.nickname}`} · {timeAgo(item.createdAt)}
          </small>
        </div>
        {item.official ? <span className="chip chip-sm">Official</span> : null}
        {mine || viewer?.isOwner ? (
          <button type="button" className="icon-btn icon-btn-muted" onClick={del} aria-label="Remove item" disabled={busy}>
            <TrashIcon size={16} />
          </button>
        ) : null}
      </header>

      {item.title ? <h4>{item.title}</h4> : null}
      {item.body ? <p className="explore-item-body">{item.body}</p> : null}

      <div className="explore-item-meta">
        {item.eventAt ? <span className="chip chip-sm">{new Date(item.eventAt).toLocaleString()}</span> : null}
        {item.venue ? <span className="chip chip-sm">{item.venue}</span> : null}
        {item.price ? <span className="chip chip-sm">{item.price}</span> : null}
        {item.contact ? <span className="chip chip-sm">Contact: {item.contact}</span> : null}
      </div>
    </article>
  );
}

export default function ExplorePage({ user, meta, navigate }) {
  const [query, setQuery] = useState('');
  const [department, setDepartment] = useState('');
  const [users, setUsers] = useState([]);
  const [group, setGroup] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [items, setItems] = useState({});
  const [composing, setComposing] = useState('');
  const [itemsLoading, setItemsLoading] = useState(true);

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

  const loadSections = useCallback(async () => {
    setItemsLoading(true);
    try {
      const results = await Promise.all(
        SECTIONS.map((section) =>
          get(`/explore/items?kind=${section.kind}`)
            .then((data) => [section.kind, data.items || []])
            .catch(() => [section.kind, []]),
        ),
      );
      setItems(Object.fromEntries(results));
    } finally {
      setItemsLoading(false);
    }
  }, []);

  useEffect(() => {
    loadSections();
  }, [loadSections]);

  function addItem(kind, item) {
    setItems((prev) => ({ ...prev, [kind]: [item, ...(prev[kind] || [])] }));
    setComposing('');
  }

  function removeItem(kind, id) {
    setItems((prev) => ({ ...prev, [kind]: (prev[kind] || []).filter((item) => item.id !== id) }));
  }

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
            <span>
              {group.memberCount} member{group.memberCount === 1 ? '' : 's'} · members only
            </span>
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

      {SECTIONS.map((section) => {
        const list = items[section.kind] || [];
        const canPost = !section.ownerOnly || user?.isOwner;
        return (
          <section className="card explore-section" key={section.kind}>
            <div className="explore-section-head">
              <div>
                <h2>
                  <span aria-hidden="true">{section.icon}</span> {section.title}
                </h2>
                <p>{section.subtitle}</p>
              </div>
              {canPost ? (
                <button
                  type="button"
                  className="btn btn-soft btn-sm"
                  onClick={() => setComposing(composing === section.kind ? '' : section.kind)}
                >
                  {composing === section.kind ? 'Close' : 'Post'}
                </button>
              ) : null}
            </div>

            {composing === section.kind ? (
              <SectionComposer
                section={section}
                user={user}
                onCreated={(item) => addItem(section.kind, item)}
                onCancel={() => setComposing('')}
              />
            ) : null}

            {itemsLoading ? <p className="empty-note">Loading…</p> : null}
            {!itemsLoading && !list.length ? <EmptySection section={section} /> : null}

            <div className="explore-list">
              {list.map((item) => (
                <ExploreItem key={item.id} item={item} viewer={user} onDeleted={(id) => removeItem(section.kind, id)} />
              ))}
            </div>
          </section>
        );
      })}
    </div>
  );
}
