import { useCallback, useEffect, useRef, useState } from 'react';
import Avatar from '../components/Avatar.jsx';
import Confirm from '../components/Confirm.jsx';
import { get, postJson, remove } from '../lib/api.js';
import { onLive, refreshBadges } from '../lib/live.js';
import { timeAgo } from '../lib/format.js';
import { SearchIcon, TrashIcon } from '../components/icons.jsx';
import { BackIcon } from '../components/icons-extra.jsx';

function clock(value) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '';
  const now = new Date();
  const time = date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  if (date.toDateString() === now.toDateString()) return time;
  return `${date.toLocaleDateString([], { day: 'numeric', month: 'short' })} · ${time}`;
}

function OnlineDot({ online }) {
  return (
    <span
      className={`presence-dot ${online ? 'is-online' : ''}`.trim()}
      role="img"
      aria-label={online ? 'Online' : 'Offline'}
      title={online ? 'Online' : 'Offline'}
    />
  );
}

function ConversationRow({ item, open, setOpen, onOpen, onDelete }) {
  const startX = useRef(0);
  const name = item.user?.fullName || 'Student';

  return (
    <li className="chat-row">
      <div
        className={`chat-row-track ${open ? 'is-open' : ''}`.trim()}
        onTouchStart={(event) => {
          startX.current = event.touches[0].clientX;
        }}
        onTouchEnd={(event) => {
          const delta = event.changedTouches[0].clientX - startX.current;
          if (delta < -45) setOpen(true);
          else if (delta > 45) setOpen(false);
        }}
      >
        <button type="button" className="chat-item" onClick={onOpen}>
          <span className="chat-avatar">
            <Avatar user={item.user} size={48} />
            <OnlineDot online={item.user?.online} />
          </span>
          <span className="chat-body">
            <span className="chat-top">
              <strong>{name}</strong>
              <small>{item.lastMessageAt ? timeAgo(item.lastMessageAt) : ''}</small>
            </span>
            <span className="chat-snippet">
              <span className="chat-nick">@{item.user?.nickname}</span>
              <span className="chat-preview">
                {item.lastMessage
                  ? `${item.lastMessageMine ? 'You: ' : ''}${item.lastMessage}`
                  : 'No messages yet — say hello'}
              </span>
            </span>
          </span>
          {item.unread ? (
            <span className="count-badge chat-unread">{item.unread > 99 ? '99+' : item.unread}</span>
          ) : null}
        </button>
        <button type="button" className="chat-delete" onClick={onDelete}>
          Delete
        </button>
      </div>
      <button
        type="button"
        className="chat-delete-inline"
        onClick={onDelete}
        aria-label={`Delete conversation with ${name}`}
        title="Delete conversation"
      >
        <TrashIcon size={16} />
      </button>
    </li>
  );
}

export default function MessagesPage({ viewer, navigate, conversationId }) {
  const [conversations, setConversations] = useState([]);
  const [term, setTerm] = useState('');
  const [results, setResults] = useState(null);
  const [loadingInbox, setLoadingInbox] = useState(true);
  const [error, setError] = useState('');
  const [openRow, setOpenRow] = useState(null);
  const [confirmDelete, setConfirmDelete] = useState(null);
  const [busy, setBusy] = useState(false);

  const [partner, setPartner] = useState(null);
  const [messages, setMessages] = useState([]);
  const [loadingThread, setLoadingThread] = useState(Boolean(conversationId));
  const [draft, setDraft] = useState('');
  const [sending, setSending] = useState(false);
  const listRef = useRef(null);

  const loadInbox = useCallback(async () => {
    try {
      const data = await get('/conversations');
      setConversations(data.conversations || []);
      setError('');
    } catch (err) {
      setError(err.message);
    } finally {
      setLoadingInbox(false);
    }
  }, []);

  useEffect(() => {
    if (!conversationId) loadInbox();
  }, [conversationId, loadInbox]);

  useEffect(
    () =>
      onLive('message', () => {
        if (!conversationId) loadInbox();
      }),
    [conversationId, loadInbox]
  );

  useEffect(
    () =>
      onLive('read', () => {
        if (!conversationId) loadInbox();
      }),
    [conversationId, loadInbox]
  );

  useEffect(() => {
    const query = term.trim();
    if (!query) {
      setResults(null);
      return undefined;
    }
    let active = true;
    const timer = setTimeout(async () => {
      try {
        const data = await get(`/chat/search?q=${encodeURIComponent(query)}`);
        if (active) setResults(data.users || []);
      } catch (err) {
        if (active) setError(err.message);
      }
    }, 220);
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [term]);

  useEffect(() => {
    if (!conversationId) {
      setPartner(null);
      setMessages([]);
      setDraft('');
      return undefined;
    }
    let active = true;
    setLoadingThread(true);
    (async () => {
      try {
        const [conversation, list] = await Promise.all([
          get(`/conversations/${conversationId}`),
          get(`/conversations/${conversationId}/messages`),
        ]);
        if (!active) return;
        setPartner(conversation.user);
        setMessages(list.messages || []);
        setError('');
        await postJson(`/conversations/${conversationId}/read`, {});
        refreshBadges();
      } catch (err) {
        if (active) setError(err.message);
      } finally {
        if (active) setLoadingThread(false);
      }
    })();
    return () => {
      active = false;
    };
  }, [conversationId]);

  useEffect(() => {
    if (!conversationId) return undefined;
    return onLive('message', (payload) => {
      if (!payload || payload.conversationId !== conversationId) return;
      setMessages((prev) =>
        prev.some((item) => item.id === payload.message.id) ? prev : [...prev, payload.message]
      );
      if (!payload.message.mine) {
        postJson(`/conversations/${conversationId}/read`, {})
          .then(refreshBadges)
          .catch(() => {});
      }
    });
  }, [conversationId]);

  useEffect(() => {
    if (!conversationId) return undefined;
    return onLive('read', (payload) => {
      if (!payload || payload.conversationId !== conversationId) return;
      setMessages((prev) =>
        prev.map((item) => (item.mine ? { ...item, readAt: item.readAt || payload.at } : item))
      );
    });
  }, [conversationId]);

  useEffect(() => {
    if (!partner?.id) return undefined;
    return onLive('presence', (payload) => {
      if (!payload || payload.userId !== partner.id) return;
      setPartner((prev) => (prev ? { ...prev, online: payload.online, lastSeenAt: payload.lastSeenAt } : prev));
    });
  }, [partner?.id]);

  useEffect(() => {
    const element = listRef.current;
    if (element) element.scrollTop = element.scrollHeight;
  }, [messages.length, conversationId]);

  const openChat = useCallback(
    async (nickname) => {
      try {
        const data = await postJson('/conversations', { nickname });
        setTerm('');
        setResults(null);
        navigate(`/messages/${data.conversationId}`);
      } catch (err) {
        setError(err.message);
      }
    },
    [navigate]
  );

  const send = async (event) => {
    event.preventDefault();
    const body = draft.trim();
    if (!body || sending || !conversationId) return;
    setSending(true);
    setDraft('');
    try {
      const data = await postJson(`/conversations/${conversationId}/messages`, { body });
      setMessages((prev) =>
        prev.some((item) => item.id === data.message.id) ? prev : [...prev, data.message]
      );
    } catch (err) {
      setDraft(body);
      setError(err.message);
    } finally {
      setSending(false);
    }
  };

  const doDelete = async () => {
    if (!confirmDelete) return;
    setBusy(true);
    try {
      await remove(`/conversations/${confirmDelete.id}`);
      setConfirmDelete(null);
      refreshBadges();
      if (conversationId === confirmDelete.id) navigate('/messages');
      else await loadInbox();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  if (!conversationId) {
    return (
      <div className="page-stack">
        <section className="card">
          <div className="page-head">
            <h2>Messages</h2>
            <p>Search for a student by full name or nickname to start a private conversation.</p>
          </div>
          <div className="search-field">
            <SearchIcon size={18} />
            <input
              value={term}
              onChange={(event) => setTerm(event.target.value)}
              placeholder="Search people by name or nickname…"
              aria-label="Search people by name or nickname"
            />
            {term ? (
              <button type="button" className="link-btn" onClick={() => setTerm('')}>
                Clear
              </button>
            ) : null}
          </div>
          {error ? <p className="form-error">{error}</p> : null}

          {results ? (
            <ul className="people-list">
              {results.length === 0 ? (
                <li className="empty-note">No students match “{term.trim()}”.</li>
              ) : (
                results.map((person) => (
                  <li key={person.id}>
                    <button type="button" className="person-row" onClick={() => openChat(person.nickname)}>
                      <span className="chat-avatar">
                        <Avatar user={person} size={44} />
                        <OnlineDot online={person.online} />
                      </span>
                      <span className="person-body">
                        <strong>{person.fullName}</strong>
                        <small>
                          @{person.nickname} · {person.department} · {person.level}
                        </small>
                      </span>
                      <span className={`status-pill ${person.online ? 'is-online' : ''}`.trim()}>
                        {person.online ? 'Online' : 'Offline'}
                      </span>
                    </button>
                  </li>
                ))
              )}
            </ul>
          ) : (
            <>
              <h3 className="section-label">Inbox</h3>
              {loadingInbox ? (
                <p className="empty-note">Loading conversations…</p>
              ) : conversations.length === 0 ? (
                <p className="empty-note">
                  No conversations yet. Search for a classmate above to send the first message.
                </p>
              ) : (
                <ul className="chat-list">
                  {conversations.map((item) => (
                    <ConversationRow
                      key={item.id}
                      item={item}
                      open={openRow === item.id}
                      setOpen={(value) => setOpenRow(value ? item.id : null)}
                      onOpen={() => navigate(`/messages/${item.id}`)}
                      onDelete={() => setConfirmDelete({ id: item.id, name: item.user?.fullName })}
                    />
                  ))}
                </ul>
              )}
            </>
          )}
        </section>

        <Confirm
          open={Boolean(confirmDelete)}
          title="Delete conversation?"
          message={`This removes the conversation with ${confirmDelete?.name || 'this student'} from your inbox only. Their copy stays in their account.`}
          confirmLabel="Delete"
          danger
          busy={busy}
          onConfirm={doDelete}
          onCancel={() => setConfirmDelete(null)}
        />
      </div>
    );
  }

  return (
    <div className="page-stack">
      <section className="card chat-thread">
        <header className="thread-head">
          <button
            type="button"
            className="icon-btn"
            onClick={() => navigate('/messages')}
            aria-label="Back to messages"
          >
            <BackIcon size={20} />
          </button>
          {partner ? (
            <button type="button" className="thread-person" onClick={() => navigate(`/u/${partner.nickname}`)}>
              <span className="chat-avatar">
                <Avatar user={partner} size={42} />
                <OnlineDot online={partner.online} />
              </span>
              <span className="thread-person-body">
                <strong>{partner.fullName}</strong>
                <small>
                  {partner.online
                    ? 'Online now'
                    : partner.lastSeenAt
                      ? `Last seen ${timeAgo(partner.lastSeenAt)}`
                      : `@${partner.nickname}`}
                </small>
              </span>
            </button>
          ) : (
            <span className="thread-person">
              <strong>Conversation</strong>
            </span>
          )}
          <button
            type="button"
            className="icon-btn icon-btn-danger"
            onClick={() => setConfirmDelete({ id: conversationId, name: partner?.fullName })}
            aria-label="Delete conversation"
          >
            <TrashIcon size={18} />
          </button>
        </header>

        <div className="thread-messages" ref={listRef} aria-live="polite">
          {loadingThread ? (
            <p className="empty-note">Loading messages…</p>
          ) : messages.length === 0 ? (
            <p className="empty-note">No messages yet. Send the first one below.</p>
          ) : (
            messages.map((message) => (
              <div key={message.id} className={`bubble-row ${message.mine ? 'is-mine' : ''}`.trim()}>
                <div className="bubble">
                  <p>{message.body}</p>
                  <span className="bubble-meta">
                    {clock(message.createdAt)}
                    {message.mine ? ` · ${message.readAt ? 'Read' : 'Sent'}` : ''}
                  </span>
                </div>
              </div>
            ))
          )}
        </div>

        {error ? <p className="form-error">{error}</p> : null}

        <form className="thread-composer" onSubmit={send}>
          <input
            value={draft}
            onChange={(event) => setDraft(event.target.value)}
            placeholder={`Write a message to ${partner?.fullName || 'this student'}…`}
            maxLength={2000}
            aria-label="Message"
          />
          <button type="submit" className="btn btn-primary" disabled={sending || !draft.trim()}>
            {sending ? 'Sending…' : 'Send'}
          </button>
        </form>
      </section>

      <Confirm
        open={Boolean(confirmDelete)}
        title="Delete conversation?"
        message={`This removes the conversation with ${confirmDelete?.name || 'this student'} from your inbox only. Their copy stays in their account.`}
        confirmLabel="Delete"
        danger
        busy={busy}
        onConfirm={doDelete}
        onCancel={() => setConfirmDelete(null)}
      />
    </div>
  );
}
