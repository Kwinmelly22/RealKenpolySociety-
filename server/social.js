import { Router } from 'express';
import crypto from 'node:crypto';
import { q, one } from './db.js';
import { hashPin, verifyPin } from './auth.js';
import {
  upload,
  mapUser,
  requireAuth,
  userByNickname,
  isBlockedEither,
  notify,
  trimText,
  emit,
  addStream,
  removeStream,
  unreadMessageCount,
  unreadNotificationCount,
  ensureGroup,
  groupForUser,
  AUTHOR_COLUMNS,
} from './core.js';
import { createPostRecord } from './api.js';

export const social = Router();

const wrap = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);
const MAX_MESSAGE = 2000;

function uploader(middleware) {
  return (req, res, next) =>
    middleware(req, res, (err) => {
      if (!err) return next();
      return res.status(400).json({ error: err.message || 'Upload failed.' });
    });
}

async function badges(userId) {
  return {
    messages: await unreadMessageCount(userId),
    notifications: await unreadNotificationCount(userId),
  };
}

async function conversationPartners(userId) {
  const rows = await q(
    `SELECT DISTINCT other.user_id FROM conversation_members mine
     JOIN conversation_members other
       ON other.conversation_id = mine.conversation_id AND other.user_id <> $1
     WHERE mine.user_id = $1`,
    [userId]
  );
  return rows.rows.map((row) => row.user_id);
}

/* ------------------------------- realtime ------------------------------- */

social.get(
  '/events',
  requireAuth,
  wrap(async (req, res) => {
    res.setHeader('Content-Type', 'text/event-stream');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('Connection', 'keep-alive');
    res.setHeader('X-Accel-Buffering', 'no');
    if (typeof res.flushHeaders === 'function') res.flushHeaders();
    res.write('retry: 5000\n\n');
    res.write(`event: ready\ndata: ${JSON.stringify(await badges(req.user.id))}\n\n`);
    addStream(req.user.id, res);

    const heartbeat = setInterval(() => {
      try {
        res.write(': ping\n\n');
      } catch {
        /* closed */
      }
    }, 20000);

    req.on('close', () => {
      clearInterval(heartbeat);
      removeStream(req.user.id, res);
    });
  })
);

social.post(
  '/presence/ping',
  requireAuth,
  wrap(async (req, res) => {
    await q('UPDATE users SET last_seen_at = now() WHERE id = $1', [req.user.id]);
    const partners = await conversationPartners(req.user.id);
    emit(partners, 'presence', {
      userId: req.user.id,
      online: true,
      lastSeenAt: new Date().toISOString(),
    });
    return res.json({ ok: true, ...(await badges(req.user.id)) });
  })
);

social.get(
  '/badges',
  requireAuth,
  wrap(async (req, res) => {
    res.json(await badges(req.user.id));
  })
);

/* ------------------------------- follows ------------------------------- */

social.post(
  '/users/:nickname/follow',
  requireAuth,
  wrap(async (req, res) => {
    const me = req.user.id;
    const target = await userByNickname(req.params.nickname);
    if (!target) return res.status(404).json({ error: 'That student could not be found.' });
    if (target.id === me) return res.status(400).json({ error: 'You cannot follow yourself.' });
    if (await isBlockedEither(me, target.id)) {
      return res.status(403).json({ error: 'You cannot follow this student.' });
    }
    await q('INSERT INTO follows (follower_id, followee_id) VALUES ($1,$2) ON CONFLICT DO NOTHING', [
      me,
      target.id,
    ]);
    await notify({
      userId: target.id,
      actorId: me,
      type: 'follow',
      targetKey: `user:${me}`,
      body: 'started following you',
    });
    const counts = await one(
      `SELECT (SELECT count(*)::int FROM follows WHERE followee_id = $1) AS followers,
              (SELECT count(*)::int FROM follows WHERE follower_id = $1) AS following`,
      [target.id]
    );
    const mine = await one('SELECT count(*)::int AS total FROM follows WHERE follower_id = $1', [me]);
    return res.json({ following: true, followers: counts.followers, myFollowing: mine.total });
  })
);

social.delete(
  '/users/:nickname/follow',
  requireAuth,
  wrap(async (req, res) => {
    const target = await userByNickname(req.params.nickname);
    if (!target) return res.status(404).json({ error: 'That student could not be found.' });
    await q('DELETE FROM follows WHERE follower_id = $1 AND followee_id = $2', [req.user.id, target.id]);
    const counts = await one(
      `SELECT (SELECT count(*)::int FROM follows WHERE followee_id = $1) AS followers,
              (SELECT count(*)::int FROM follows WHERE follower_id = $1) AS following`,
      [target.id]
    );
    return res.json({ following: false, followers: counts.followers });
  })
);

async function followList(req, res, direction) {
  const target = await userByNickname(req.params.nickname);
  if (!target) return res.status(404).json({ error: 'That student could not be found.' });
  const blocked = await q(
    `SELECT CASE WHEN blocker_id = $1 THEN blocked_id ELSE blocker_id END AS id
     FROM blocks WHERE blocker_id = $1 OR blocked_id = $1`,
    [req.user.id]
  );
  const blockedIds = blocked.rows.map((row) => row.id);
  const join = direction === 'followers' ? 'f.followee_id = $1 AND f.follower_id = u.id' : 'f.follower_id = $1 AND f.followee_id = u.id';
  const rows = await q(
    `SELECT u.*, EXISTS (SELECT 1 FROM follows x WHERE x.follower_id = $2 AND x.followee_id = u.id) AS is_following
     FROM users u JOIN follows f ON ${join}
     WHERE u.deleted_at IS NULL AND NOT (u.id = ANY($3::int[]))
     ORDER BY f.created_at DESC LIMIT 100`,
    [target.id, req.user.id, blockedIds]
  );
  return res.json({
    users: rows.rows.map((row) => mapUser(row, { isFollowing: Boolean(row.is_following) })),
  });
}

social.get('/users/:nickname/followers', requireAuth, wrap((req, res) => followList(req, res, 'followers')));
social.get('/users/:nickname/following', requireAuth, wrap((req, res) => followList(req, res, 'following')));

/* ------------------------------- blocks ------------------------------- */

social.get(
  '/blocked',
  requireAuth,
  wrap(async (req, res) => {
    const rows = await q(
      `SELECT u.* FROM blocks b JOIN users u ON u.id = b.blocked_id
       WHERE b.blocker_id = $1 ORDER BY b.created_at DESC`,
      [req.user.id]
    );
    return res.json({ users: rows.rows.map((row) => mapUser(row)) });
  })
);

social.post(
  '/users/:nickname/block',
  requireAuth,
  wrap(async (req, res) => {
    const me = req.user.id;
    const target = await userByNickname(req.params.nickname);
    if (!target) return res.status(404).json({ error: 'That student could not be found.' });
    if (target.id === me) return res.status(400).json({ error: 'You cannot block yourself.' });
    await q('INSERT INTO blocks (blocker_id, blocked_id) VALUES ($1,$2) ON CONFLICT DO NOTHING', [me, target.id]);
    // Blocking ends any follow relationship in both directions.
    await q(
      `DELETE FROM follows
       WHERE (follower_id = $1 AND followee_id = $2) OR (follower_id = $2 AND followee_id = $1)`,
      [me, target.id]
    );
    return res.json({ blocked: true });
  })
);

social.delete(
  '/users/:nickname/block',
  requireAuth,
  wrap(async (req, res) => {
    const target = await userByNickname(req.params.nickname);
    if (!target) return res.status(404).json({ error: 'That student could not be found.' });
    await q('DELETE FROM blocks WHERE blocker_id = $1 AND blocked_id = $2', [req.user.id, target.id]);
    return res.json({ blocked: false });
  })
);

/* ------------------------------- messaging ------------------------------- */

social.get(
  '/chat/search',
  requireAuth,
  wrap(async (req, res) => {
    const me = req.user.id;
    const term = String(req.query.q ?? '').trim();
    const blocked = await q(
      `SELECT CASE WHEN blocker_id = $1 THEN blocked_id ELSE blocker_id END AS id
       FROM blocks WHERE blocker_id = $1 OR blocked_id = $1`,
      [me]
    );
    const blockedIds = blocked.rows.map((row) => row.id);
    const rows = await q(
      `SELECT u.*,
              (u.last_seen_at IS NOT NULL AND u.last_seen_at > now() - interval '60 seconds') AS is_online
       FROM users u
       WHERE u.deleted_at IS NULL AND u.id <> $1 AND NOT (u.id = ANY($2::int[]))
         AND ($3::text IS NULL OR u.full_name ILIKE $3 OR u.nickname ILIKE $3)
       ORDER BY is_online DESC, u.full_name ASC LIMIT 20`,
      [me, blockedIds, term ? `%${term}%` : null]
    );
    return res.json({
      users: rows.rows.map((row) => mapUser(row, { online: Boolean(row.is_online) })),
    });
  })
);

social.get(
  '/conversations',
  requireAuth,
  wrap(async (req, res) => {
    const me = req.user.id;
    const rows = await q(
      `SELECT c.id, c.last_message_at, mine.last_read_at,
              ou.id AS other_id, ou.full_name, ou.nickname, ou.avatar_url, ou.level, ou.department,
              ou.is_owner, ou.last_seen_at,
              (SELECT body FROM messages m WHERE m.conversation_id = c.id ORDER BY m.id DESC LIMIT 1) AS last_body,
              (SELECT sender_id FROM messages m WHERE m.conversation_id = c.id ORDER BY m.id DESC LIMIT 1) AS last_sender,
              (SELECT count(*)::int FROM messages m
                WHERE m.conversation_id = c.id AND m.sender_id <> $1
                  AND m.created_at > COALESCE(mine.last_read_at, to_timestamp(0))) AS unread
       FROM conversations c
       JOIN conversation_members mine ON mine.conversation_id = c.id AND mine.user_id = $1
       JOIN users ou ON ou.id = CASE WHEN c.user_a = $1 THEN c.user_b ELSE c.user_a END
       WHERE mine.deleted_at IS NULL AND ou.deleted_at IS NULL
       ORDER BY c.last_message_at DESC NULLS LAST, c.id DESC
       LIMIT 60`,
      [me]
    );
    return res.json({
      conversations: rows.rows.map((row) => ({
        id: row.id,
        lastMessageAt: row.last_message_at,
        lastMessage: row.last_body,
        lastMessageMine: row.last_sender === me,
        unread: row.unread,
        user: mapUser({
          id: row.other_id,
          full_name: row.full_name,
          nickname: row.nickname,
          avatar_url: row.avatar_url,
          level: row.level,
          department: row.department,
          is_owner: row.is_owner,
          last_seen_at: row.last_seen_at,
        }),
      })),
    });
  })
);

social.post(
  '/conversations',
  requireAuth,
  wrap(async (req, res) => {
    const me = req.user.id;
    const target = await userByNickname(req.body?.nickname);
    if (!target) return res.status(404).json({ error: 'That student could not be found.' });
    if (target.id === me) return res.status(400).json({ error: 'You cannot message yourself.' });
    if (await isBlockedEither(me, target.id)) {
      return res.status(403).json({ error: 'You cannot message this student.' });
    }
    const [a, b] = me < target.id ? [me, target.id] : [target.id, me];
    const conversation = await one(
      `INSERT INTO conversations (user_a, user_b) VALUES ($1,$2)
       ON CONFLICT (user_a, user_b) DO UPDATE SET user_a = conversations.user_a
       RETURNING id, last_message_at`,
      [a, b]
    );
    await q(
      `INSERT INTO conversation_members (conversation_id, user_id) VALUES ($1,$2), ($1,$3)
       ON CONFLICT (conversation_id, user_id) DO UPDATE SET deleted_at = NULL`,
      [conversation.id, me, target.id]
    );
    return res.json({ conversationId: conversation.id, user: mapUser(target) });
  })
);

async function membership(conversationId, userId) {
  return one(
    `SELECT cm.*, c.user_a, c.user_b FROM conversation_members cm
     JOIN conversations c ON c.id = cm.conversation_id
     WHERE cm.conversation_id = $1 AND cm.user_id = $2`,
    [conversationId, userId]
  );
}

social.get(
  '/conversations/:id',
  requireAuth,
  wrap(async (req, res) => {
    const conversationId = Number(req.params.id);
    const member = await membership(conversationId, req.user.id);
    if (!member) return res.status(404).json({ error: 'That conversation is not available.' });
    const otherId = member.user_a === req.user.id ? member.user_b : member.user_a;
    const other = await one('SELECT * FROM users WHERE id = $1', [otherId]);
    if (!other || other.deleted_at) return res.status(404).json({ error: 'That student is no longer available.' });
    return res.json({ conversationId, user: mapUser(other) });
  })
);

social.get(
  '/conversations/:id/messages',
  requireAuth,
  wrap(async (req, res) => {
    const conversationId = Number(req.params.id);
    const member = await membership(conversationId, req.user.id);
    if (!member) return res.status(404).json({ error: 'That conversation is not available.' });
    const otherId = member.user_a === req.user.id ? member.user_b : member.user_a;
    const otherMember = await one(
      'SELECT last_read_at FROM conversation_members WHERE conversation_id = $1 AND user_id = $2',
      [conversationId, otherId]
    );
    const rows = await q(
      `SELECT id, body, sender_id, created_at FROM messages
       WHERE conversation_id = $1 ORDER BY id ASC LIMIT 300`,
      [conversationId]
    );
    const otherReadAt = otherMember?.last_read_at ? new Date(otherMember.last_read_at).getTime() : 0;
    return res.json({
      messages: rows.rows.map((row) => ({
        id: row.id,
        body: row.body,
        mine: row.sender_id === req.user.id,
        createdAt: row.created_at,
        readAt:
          row.sender_id === req.user.id && otherReadAt >= new Date(row.created_at).getTime()
            ? otherMember.last_read_at
            : null,
      })),
      otherLastReadAt: otherMember?.last_read_at || null,
    });
  })
);

social.post(
  '/conversations/:id/messages',
  requireAuth,
  wrap(async (req, res) => {
    const me = req.user.id;
    const conversationId = Number(req.params.id);
    const body = trimText(req.body?.body, MAX_MESSAGE);
    if (!body) return res.status(400).json({ error: 'Type a message first.' });
    const member = await membership(conversationId, me);
    if (!member) return res.status(404).json({ error: 'That conversation is not available.' });
    const otherId = member.user_a === me ? member.user_b : member.user_a;
    if (await isBlockedEither(me, otherId)) {
      return res.status(403).json({ error: 'You cannot send messages in this conversation.' });
    }

    const created = await one(
      `INSERT INTO messages (conversation_id, sender_id, body) VALUES ($1,$2,$3)
       RETURNING id, body, sender_id, created_at`,
      [conversationId, me, body]
    );
    await q('UPDATE conversations SET last_message_at = now() WHERE id = $1', [conversationId]);
    await q(
      `UPDATE conversation_members SET deleted_at = NULL
       WHERE conversation_id = $1 AND user_id = ANY($2::int[])`,
      [conversationId, [me, otherId]]
    );
    await notify({
      userId: otherId,
      actorId: me,
      type: 'message',
      targetKey: `conversation:${conversationId}`,
      conversationId,
      body: body.slice(0, 120),
    });

    const payload = {
      conversationId,
      message: {
        id: created.id,
        body: created.body,
        mine: false,
        createdAt: created.created_at,
        readAt: null,
      },
    };
    emit([otherId], 'message', payload);
    emit([me], 'message', { ...payload, message: { ...payload.message, mine: true } });
    emit([otherId], 'presence', { userId: me, online: true, lastSeenAt: new Date().toISOString() });

    return res.status(201).json({
      message: {
        id: created.id,
        body: created.body,
        mine: true,
        createdAt: created.created_at,
        readAt: null,
      },
    });
  })
);

social.post(
  '/conversations/:id/read',
  requireAuth,
  wrap(async (req, res) => {
    const me = req.user.id;
    const conversationId = Number(req.params.id);
    const member = await membership(conversationId, me);
    if (!member) return res.status(404).json({ error: 'That conversation is not available.' });
    await q(
      'UPDATE conversation_members SET last_read_at = now() WHERE conversation_id = $1 AND user_id = $2',
      [conversationId, me]
    );
    await q(
      `UPDATE notifications SET read_at = now()
       WHERE user_id = $1 AND type = 'message' AND conversation_id = $2 AND read_at IS NULL`,
      [me, conversationId]
    );
    const otherId = member.user_a === me ? member.user_b : member.user_a;
    emit([otherId], 'read', { conversationId, userId: me, at: new Date().toISOString() });
    return res.json(await badges(me));
  })
);

social.delete(
  '/conversations/:id',
  requireAuth,
  wrap(async (req, res) => {
    const conversationId = Number(req.params.id);
    const member = await membership(conversationId, req.user.id);
    if (!member) return res.status(404).json({ error: 'That conversation is not available.' });
    await q(
      'UPDATE conversation_members SET deleted_at = now() WHERE conversation_id = $1 AND user_id = $2',
      [conversationId, req.user.id]
    );
    await q(
      `UPDATE notifications SET read_at = now()
       WHERE user_id = $1 AND type = 'message' AND conversation_id = $2`,
      [req.user.id, conversationId]
    );
    return res.json({ ok: true, ...(await badges(req.user.id)) });
  })
);

/* ------------------------------- notifications ------------------------------- */

social.get(
  '/notifications',
  requireAuth,
  wrap(async (req, res) => {
    const rows = await q(
      `SELECT n.id, n.type, n.body, n.created_at, n.read_at, n.post_id, n.conversation_id, n.group_id,
              u.full_name AS actor_full_name, u.nickname AS actor_nickname, u.avatar_url AS actor_avatar_url,
              u.is_owner AS actor_is_owner, u.level AS actor_level, u.department AS actor_department,
              u.last_seen_at AS actor_last_seen_at, u.id AS actor_id,
              (SELECT left(p.body, 120) FROM posts p WHERE p.id = n.post_id) AS post_preview
       FROM notifications n
       LEFT JOIN users u ON u.id = n.actor_id
       WHERE n.user_id = $1
       ORDER BY n.created_at DESC LIMIT 60`,
      [req.user.id]
    );
    return res.json({
      items: rows.rows.map((row) => ({
        id: row.id,
        type: row.type,
        body: row.body,
        createdAt: row.created_at,
        readAt: row.read_at,
        postId: row.post_id,
        conversationId: row.conversation_id,
        groupId: row.group_id,
        postPreview: row.post_preview,
        actor: row.actor_id
          ? {
              id: row.actor_id,
              fullName: row.actor_full_name,
              nickname: row.actor_nickname,
              avatarUrl: row.actor_avatar_url,
              level: row.actor_level,
              department: row.actor_department,
              isOwner: Boolean(row.actor_is_owner),
            }
          : null,
      })),
      unread: await unreadNotificationCount(req.user.id),
    });
  })
);

social.post(
  '/notifications/read-all',
  requireAuth,
  wrap(async (req, res) => {
    await q('UPDATE notifications SET read_at = now() WHERE user_id = $1 AND read_at IS NULL', [req.user.id]);
    return res.json(await badges(req.user.id));
  })
);

social.post(
  '/notifications/:id/read',
  requireAuth,
  wrap(async (req, res) => {
    await q('UPDATE notifications SET read_at = now() WHERE id = $1 AND user_id = $2', [
      Number(req.params.id),
      req.user.id,
    ]);
    return res.json(await badges(req.user.id));
  })
);

social.post(
  '/admin/announcement',
  requireAuth,
  wrap(async (req, res) => {
    if (!req.userRow.is_owner) {
      return res.status(403).json({ error: 'Only the platform owner can post announcements.' });
    }
    const body = trimText(req.body?.body, 500);
    if (!body) return res.status(400).json({ error: 'Write the announcement first.' });
    const targetKey = `announcement:${crypto.randomUUID()}`;
    const recipients = await q('SELECT id FROM users WHERE deleted_at IS NULL AND id <> $1', [req.user.id]);
    for (const row of recipients.rows) {
      await notify({
        userId: row.id,
        actorId: req.user.id,
        type: 'announcement',
        targetKey,
        body,
      });
    }
    return res.status(201).json({ ok: true, delivered: recipients.rows.length });
  })
);

/* --------------------------- departmental groups --------------------------- */

async function myGroupOrCreate(userRow) {
  let group = await groupForUser(userRow.id);
  if (!group) group = await ensureGroup(userRow.id, userRow.department, userRow.level);
  return group;
}

social.get(
  '/groups/mine',
  requireAuth,
  wrap(async (req, res) => {
    const group = await myGroupOrCreate(req.userRow);
    const members = await q(
      `SELECT u.* FROM group_members m JOIN users u ON u.id = m.user_id
       WHERE m.group_id = $1 AND u.deleted_at IS NULL
       ORDER BY u.full_name ASC LIMIT 200`,
      [group.id]
    );
    const announcements = await q(
      `SELECT a.id, a.body, a.created_at, ${AUTHOR_COLUMNS}
       FROM group_announcements a JOIN users u ON u.id = a.user_id
       WHERE a.group_id = $1 ORDER BY a.created_at DESC LIMIT 20`,
      [group.id]
    );
    return res.json({
      group: {
        id: group.id,
        department: group.department,
        level: group.level,
        memberCount: members.rows.length,
      },
      members: members.rows.map((row) => mapUser(row)),
      announcements: announcements.rows.map((row) => ({
        id: row.id,
        body: row.body,
        createdAt: row.created_at,
        author: {
          id: row.author_id,
          fullName: row.author_full_name,
          nickname: row.author_nickname,
          avatarUrl: row.author_avatar_url,
          isOwner: Boolean(row.author_is_owner),
        },
      })),
    });
  })
);

async function requireMembership(req, res) {
  const group = await myGroupOrCreate(req.userRow);
  const requested = Number(req.params.id);
  if (!Number.isInteger(requested) || requested !== group.id) {
    res.status(403).json({ error: 'You can only access your own departmental group.' });
    return null;
  }
  return group;
}

social.get(
  '/groups/:id/posts',
  requireAuth,
  wrap(async (req, res) => {
    const group = await requireMembership(req, res);
    if (!group) return undefined;
    const rows = await q(
      `SELECT p.id, p.body, p.created_at, p.user_id, p.group_id, ${AUTHOR_COLUMNS},
              (SELECT count(*)::int FROM post_likes l WHERE l.post_id = p.id) AS like_count,
              (SELECT count(*)::int FROM comments c WHERE c.post_id = p.id) AS comment_count,
              EXISTS (SELECT 1 FROM post_likes l WHERE l.post_id = p.id AND l.user_id = $1) AS liked_by_me
       FROM posts p JOIN users u ON u.id = p.user_id
       WHERE p.group_id = $2 ORDER BY p.created_at DESC, p.id DESC LIMIT 40`,
      [req.user.id, group.id]
    );
    const { hydratePosts } = await import('./core.js');
    return res.json({ group, items: await hydratePosts(rows.rows) });
  })
);

social.post(
  '/groups/:id/posts',
  requireAuth,
  uploader(upload.array('media', 6)),
  wrap(async (req, res) => {
    const group = await requireMembership(req, res);
    if (!group) return undefined;
    const content = trimText(req.body.content ?? req.body.body ?? '');
    const result = await createPostRecord({
      userId: req.user.id,
      content,
      files: req.files || [],
      groupId: group.id,
    });
    if (result.error) return res.status(result.status).json({ error: result.error });

    const members = await q('SELECT user_id FROM group_members WHERE group_id = $1 AND user_id <> $2', [
      group.id,
      req.user.id,
    ]);
    for (const row of members.rows) {
      await notify({
        userId: row.user_id,
        actorId: req.user.id,
        type: 'group_post',
        targetKey: `post:${result.post.id}`,
        postId: result.post.id,
        groupId: group.id,
        body: content.slice(0, 120) || 'shared media in your departmental group',
      });
    }
    return res.status(201).json({ post: result.post });
  })
);

social.get(
  '/groups/:id/members',
  requireAuth,
  wrap(async (req, res) => {
    const group = await requireMembership(req, res);
    if (!group) return undefined;
    const rows = await q(
      `SELECT u.* FROM group_members m JOIN users u ON u.id = m.user_id
       WHERE m.group_id = $1 AND u.deleted_at IS NULL ORDER BY u.full_name ASC LIMIT 200`,
      [group.id]
    );
    return res.json({ members: rows.rows.map((row) => mapUser(row)) });
  })
);

social.post(
  '/groups/:id/announcements',
  requireAuth,
  wrap(async (req, res) => {
    const group = await requireMembership(req, res);
    if (!group) return undefined;
    const body = trimText(req.body?.body, 500);
    if (!body) return res.status(400).json({ error: 'Write the announcement first.' });
    const created = await one(
      `INSERT INTO group_announcements (group_id, user_id, body) VALUES ($1,$2,$3)
       RETURNING id, body, created_at`,
      [group.id, req.user.id, body]
    );
    const members = await q('SELECT user_id FROM group_members WHERE group_id = $1 AND user_id <> $2', [
      group.id,
      req.user.id,
    ]);
    for (const row of members.rows) {
      await notify({
        userId: row.user_id,
        actorId: req.user.id,
        type: 'group_announcement',
        targetKey: `group-announcement:${created.id}`,
        groupId: group.id,
        body,
      });
    }
    return res.status(201).json({
      announcement: {
        id: created.id,
        body: created.body,
        createdAt: created.created_at,
        author: {
          id: req.user.id,
          fullName: req.user.fullName,
          nickname: req.user.nickname,
          avatarUrl: req.user.avatarUrl,
          isOwner: req.user.isOwner,
        },
      },
    });
  })
);

/* ------------------------------- settings ------------------------------- */

social.post(
  '/me/theme',
  requireAuth,
  wrap(async (req, res) => {
    const theme = trimText(req.body?.theme, 10);
    if (!['light', 'dark'].includes(theme)) {
      return res.status(400).json({ error: 'Unknown appearance option.' });
    }
    await q('UPDATE users SET theme = $1 WHERE id = $2', [theme, req.user.id]);
    return res.json({ theme });
  })
);

social.post(
  '/me/pin',
  requireAuth,
  wrap(async (req, res) => {
    const currentPin = String(req.body?.currentPin ?? '').trim();
    const newPin = String(req.body?.newPin ?? '').trim();
    const confirmPin = String(req.body?.confirmPin ?? '').trim();
    if (!verifyPin(currentPin, req.userRow.pin_hash)) {
      return res.status(401).json({ error: 'Your current PIN is not correct.' });
    }
    if (!/^\d{4}$/.test(newPin)) return res.status(400).json({ error: 'The new PIN must be 4 digits.' });
    if (newPin !== confirmPin) return res.status(400).json({ error: 'The two new PINs do not match.' });
    await q('UPDATE users SET pin_hash = $1 WHERE id = $2', [hashPin(newPin), req.user.id]);
    return res.json({ ok: true });
  })
);

social.delete(
  '/me',
  requireAuth,
  wrap(async (req, res) => {
    const pin = String(req.body?.pin ?? '').trim();
    const confirm = req.body?.confirm;
    if (!verifyPin(pin, req.userRow.pin_hash)) {
      return res.status(401).json({ error: 'Your PIN is not correct.' });
    }
    if (confirm !== 'DELETE') {
      return res.status(400).json({ error: 'Type DELETE to confirm.' });
    }
    const me = req.user.id;
    const media = await q(
      `SELECT pm.url FROM post_media pm JOIN posts p ON p.id = pm.post_id WHERE p.user_id = $1`,
      [me]
    );
    const stories = await q('SELECT media_url, video_url FROM stories WHERE user_id = $1', [me]);
    const avatar = req.userRow.avatar_url;

    await q('DELETE FROM sessions WHERE user_id = $1', [me]);
    await q('DELETE FROM stories WHERE user_id = $1', [me]);
    await q('DELETE FROM story_views WHERE user_id = $1', [me]);
    await q('DELETE FROM follows WHERE follower_id = $1 OR followee_id = $1', [me]);
    await q('DELETE FROM blocks WHERE blocker_id = $1 OR blocked_id = $1', [me]);
    await q('DELETE FROM group_members WHERE user_id = $1', [me]);
    await q('DELETE FROM conversation_members WHERE user_id = $1', [me]);
    await q('DELETE FROM notifications WHERE user_id = $1 OR actor_id = $1', [me]);
    await q("UPDATE messages SET body = '[message removed with account]' WHERE sender_id = $1", [me]);

    await q(
      `UPDATE users SET full_name = 'Deleted student', nickname = $2, nickname_key = $2,
              pin_hash = $3, avatar_url = NULL, bio = '', theme = 'light',
              last_seen_at = NULL, deleted_at = now(), is_owner = false
       WHERE id = $1`,
      [me, `deleted_${me}_${crypto.randomBytes(3).toString('hex')}`, hashPin(crypto.randomBytes(16).toString('hex'))]
    );

    await Promise.all(media.rows.map((row) => import('./core.js').then((m) => m.removeUpload(row.url))));
    await Promise.all(
      stories.rows.flatMap((row) =>
        [row.media_url, row.video_url]
          .filter(Boolean)
          .map((url) => import('./core.js').then((m) => m.removeUpload(url)))
      )
    );
    if (avatar) await import('./core.js').then((m) => m.removeUpload(avatar));

    res.clearCookie('rks_session', { path: '/' });
    return res.json({ ok: true });
  })
);
