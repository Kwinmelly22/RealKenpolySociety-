import fs from 'node:fs';
import path from 'node:path';
import multer from 'multer';
import { q, one } from './db.js';
import { hashToken, randomFileName } from './auth.js';

export const uploadDir = process.env.UPLOAD_DIR || path.join(process.cwd(), 'uploads');
fs.mkdirSync(uploadDir, { recursive: true });

const IMAGE_MIME = new Set(['image/jpeg', 'image/png', 'image/webp', 'image/gif']);
const VIDEO_MIME = new Set(['video/mp4', 'video/webm', 'video/quicktime', 'video/ogg']);
export const MAX_IMAGE_BYTES = 8 * 1024 * 1024;
export const MAX_VIDEO_BYTES = 48 * 1024 * 1024;
export const MAX_BODY = 4000;
export const ONLINE_WINDOW_MS = 60 * 1000;

const storage = multer.diskStorage({
  destination: (req, file, cb) => cb(null, uploadDir),
  filename: (req, file, cb) => cb(null, randomFileName(file.originalname)),
});

export const upload = multer({
  storage,
  limits: { fileSize: MAX_VIDEO_BYTES, files: 6 },
  fileFilter: (req, file, cb) => {
    if (IMAGE_MIME.has(file.mimetype) || VIDEO_MIME.has(file.mimetype)) return cb(null, true);
    return cb(new Error('Only images and videos can be uploaded.'));
  },
});

/** Magic-byte check so a renamed file cannot masquerade as an image or video. */
async function looksLike(filePath, kind) {
  let handle;
  try {
    handle = await fs.promises.open(filePath, 'r');
    const buf = Buffer.alloc(16);
    const { bytesRead } = await handle.read(buf, 0, 16, 0);
    if (!bytesRead) return false;
    if (kind === 'image') {
      const hex = buf.subarray(0, 12).toString('hex');
      if (hex.startsWith('ffd8ff')) return true; // jpeg
      if (hex.startsWith('89504e47')) return true; // png
      if (hex.startsWith('47494638')) return true; // gif
      if (buf.subarray(0, 4).toString() === 'RIFF' && buf.subarray(8, 12).toString() === 'WEBP') return true;
      return false;
    }
    if (buf.subarray(4, 8).toString() === 'ftyp') return true; // mp4 / mov
    if (buf.subarray(0, 4).toString('hex') === '1a45dfa3') return true; // webm / matroska
    if (buf.subarray(0, 4).toString() === 'OggS') return true;
    return false;
  } catch {
    return false;
  } finally {
    await handle?.close().catch(() => {});
  }
}

export async function saveUpload(file) {
  if (!file) return null;
  const kind = IMAGE_MIME.has(file.mimetype) ? 'image' : 'video';
  const ok = await looksLike(file.path, kind);
  if (!ok) {
    await fs.promises.unlink(file.path).catch(() => {});
    return null;
  }
  return { kind, url: `/uploads/${file.filename}` };
}

export async function removeUpload(url) {
  if (!url || typeof url !== 'string' || !url.startsWith('/uploads/')) return;
  const name = path.basename(url);
  await fs.promises.unlink(path.join(uploadDir, name)).catch(() => {});
}

export function isOnline(lastSeenAt) {
  if (!lastSeenAt) return false;
  return Date.now() - new Date(lastSeenAt).getTime() < ONLINE_WINDOW_MS;
}

export function mapUser(row, extra = {}) {
  if (!row) return null;
  return {
    id: row.id,
    fullName: row.full_name,
    nickname: row.nickname,
    department: row.department,
    level: row.level,
    avatarUrl: row.avatar_url || null,
    bio: row.bio || '',
    theme: row.theme || 'light',
    isOwner: Boolean(row.is_owner),
    online: isOnline(row.last_seen_at),
    lastSeenAt: row.last_seen_at || null,
    createdAt: row.created_at,
    ...extra,
  };
}

export function mapAuthor(row) {
  return {
    id: row.author_id ?? row.user_id,
    fullName: row.author_full_name,
    nickname: row.author_nickname,
    avatarUrl: row.author_avatar_url || null,
    level: row.author_level || null,
    department: row.author_department || null,
    isOwner: Boolean(row.author_is_owner),
    online: isOnline(row.author_last_seen_at),
  };
}

export function mapComment(row) {
  return {
    id: row.id,
    body: row.body,
    createdAt: row.created_at,
    parentId: row.parent_id || null,
    author: mapAuthor(row),
  };
}

export const AUTHOR_COLUMNS = `u.full_name AS author_full_name, u.nickname AS author_nickname,
  u.avatar_url AS author_avatar_url, u.level AS author_level, u.department AS author_department,
  u.is_owner AS author_is_owner, u.last_seen_at AS author_last_seen_at, u.id AS author_id`;

export const POST_SELECT = `
  SELECT p.id, p.body, p.created_at, p.user_id, p.group_id,
         ${AUTHOR_COLUMNS},
         (SELECT count(*)::int FROM post_likes l WHERE l.post_id = p.id) AS like_count,
         (SELECT count(*)::int FROM comments c WHERE c.post_id = p.id) AS comment_count,
         (SELECT count(*)::int FROM post_shares s WHERE s.post_id = p.id) AS share_count,
         p.share_token,
         EXISTS (SELECT 1 FROM post_likes l WHERE l.post_id = p.id AND l.user_id = $1) AS liked_by_me
  FROM posts p
  JOIN users u ON u.id = p.user_id`;

export async function hydratePosts(rows) {
  if (!rows.length) return [];
  const ids = rows.map((row) => row.id);
  const [media, comments] = await Promise.all([
    q(
      `SELECT post_id, kind, url, poster_url FROM post_media
       WHERE post_id = ANY($1::int[]) ORDER BY position ASC, id ASC`,
      [ids]
    ),
    q(
      `SELECT c.id, c.post_id, c.body, c.created_at, c.parent_id, c.user_id,
              ${AUTHOR_COLUMNS}
       FROM comments c JOIN users u ON u.id = c.user_id
       WHERE c.post_id = ANY($1::int[]) ORDER BY c.created_at ASC, c.id ASC`,
      [ids]
    ),
  ]);

  const mediaByPost = new Map();
  for (const item of media.rows) {
    if (!mediaByPost.has(item.post_id)) mediaByPost.set(item.post_id, []);
    mediaByPost.get(item.post_id).push({ kind: item.kind, url: item.url, posterUrl: item.poster_url || null });
  }
  const commentsByPost = new Map();
  for (const item of comments.rows) {
    if (!commentsByPost.has(item.post_id)) commentsByPost.set(item.post_id, []);
    const list = commentsByPost.get(item.post_id);
    if (list.length < 200) list.push(mapComment(item));
  }

  return rows.map((row) => ({
    id: row.id,
    body: row.body,
    createdAt: row.created_at,
    groupId: row.group_id || null,
    likeCount: row.like_count ?? 0,
    commentCount: row.comment_count ?? 0,
    shareCount: row.share_count ?? 0,
    shareToken: row.share_token || null,
    likedByMe: Boolean(row.liked_by_me),
    author: mapAuthor(row),
    media: mediaByPost.get(row.id) || [],
    comments: commentsByPost.get(row.id) || [],
  }));
}

/* ---------------------------- realtime (SSE) ---------------------------- */

const streams = new Map();

export function addStream(userId, res) {
  if (!streams.has(userId)) streams.set(userId, new Set());
  streams.get(userId).add(res);
}

export function removeStream(userId, res) {
  const set = streams.get(userId);
  if (!set) return;
  set.delete(res);
  if (!set.size) streams.delete(userId);
}

export function emit(userIds, event, payload) {
  const ids = [...new Set(userIds.filter(Boolean))];
  if (!ids.length) return;
  const frame = `event: ${event}\ndata: ${JSON.stringify(payload)}\n\n`;
  for (const id of ids) {
    const set = streams.get(id);
    if (!set) continue;
    for (const res of set) {
      try {
        res.write(frame);
      } catch {
        /* dropped connection is cleaned up by its close handler */
      }
    }
  }
}

export function emitAll(event, payload, exceptUserId = null) {
  const frame = `event: ${event}\ndata: ${JSON.stringify(payload)}\n\n`;
  for (const [id, set] of streams) {
    if (id === exceptUserId) continue;
    for (const res of set) {
      try {
        res.write(frame);
      } catch {
        /* ignore */
      }
    }
  }
}

/* ------------------------------ notifications --------------------------- */

export async function unreadNotificationCount(userId) {
  const row = await one(
    'SELECT count(*)::int AS total FROM notifications WHERE user_id = $1 AND read_at IS NULL',
    [userId]
  );
  return row?.total || 0;
}

export async function unreadMessageCount(userId) {
  const row = await one(
    `SELECT count(*)::int AS total
     FROM messages m
     JOIN conversation_members cm ON cm.conversation_id = m.conversation_id AND cm.user_id = $1
     WHERE m.sender_id <> $1 AND cm.deleted_at IS NULL
       AND m.created_at > COALESCE(cm.last_read_at, to_timestamp(0))`,
    [userId]
  );
  return row?.total || 0;
}

/**
 * Create (or refresh) a single notification per event. The unique index on
 * (user_id, type, target_key) makes duplicate notifications impossible.
 */
export async function notify({
  userId,
  actorId = null,
  type,
  targetKey,
  postId = null,
  conversationId = null,
  groupId = null,
  body = '',
}) {
  if (!userId || userId === actorId) return null;
  const row = await one(
    `INSERT INTO notifications (user_id, actor_id, type, target_key, post_id, conversation_id, group_id, body)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8)
     ON CONFLICT (user_id, type, target_key) DO UPDATE
       SET created_at = now(), read_at = NULL, actor_id = EXCLUDED.actor_id, body = EXCLUDED.body
     RETURNING id`,
    [userId, actorId, type, targetKey, postId, conversationId, groupId, body]
  );
  emit([userId], 'badges', {
    messages: await unreadMessageCount(userId),
    notifications: await unreadNotificationCount(userId),
  });
  return row?.id || null;
}

/* --------------------------- sessions & helpers ------------------------- */

export function parseCookies(req) {
  const header = req.headers.cookie || '';
  const out = {};
  for (const part of header.split(';')) {
    const index = part.indexOf('=');
    if (index < 0) continue;
    const key = part.slice(0, index).trim();
    if (!key) continue;
    out[key] = decodeURIComponent(part.slice(index + 1).trim());
  }
  return out;
}

export const SESSION_COOKIE = 'rks_session';

export async function loadSessionUser(req) {
  const token = parseCookies(req)[SESSION_COOKIE];
  if (!token) return null;
  return one(
    `SELECT u.* FROM sessions s JOIN users u ON u.id = s.user_id
     WHERE s.token_hash = $1 AND s.expires_at > now() AND u.deleted_at IS NULL`,
    [hashToken(token)]
  );
}

export async function requireAuth(req, res, next) {
  try {
    const row = await loadSessionUser(req);
    if (!row) return res.status(401).json({ error: 'Please log in to continue.' });
    req.userRow = row;
    req.user = mapUser(row);
    req.user.online = true;
    await q(
      `UPDATE users SET last_seen_at = now()
       WHERE id = $1 AND (last_seen_at IS NULL OR last_seen_at < now() - interval '20 seconds')`,
      [row.id]
    );
    return next();
  } catch (err) {
    return next(err);
  }
}

export async function userByNickname(nickname) {
  if (!nickname) return null;
  return one('SELECT * FROM users WHERE nickname_key = $1 AND deleted_at IS NULL', [
    String(nickname).trim().toLowerCase(),
  ]);
}

export async function isBlockedEither(a, b) {
  if (!a || !b) return false;
  const row = await one(
    `SELECT 1 AS hit FROM blocks
     WHERE (blocker_id = $1 AND blocked_id = $2) OR (blocker_id = $2 AND blocked_id = $1)
     LIMIT 1`,
    [a, b]
  );
  return Boolean(row);
}

/** Keep a student in exactly the group matching their department + level. */
export async function ensureGroup(userId, department, level) {
  const group = await one(
    `INSERT INTO dept_groups (department, level) VALUES ($1,$2)
     ON CONFLICT (department, level) DO UPDATE SET department = EXCLUDED.department
     RETURNING id, department, level`,
    [department, level]
  );
  await q('DELETE FROM group_members WHERE user_id = $1 AND group_id <> $2', [userId, group.id]);
  await q(
    'INSERT INTO group_members (group_id, user_id) VALUES ($1,$2) ON CONFLICT (user_id) DO NOTHING',
    [group.id, userId]
  );
  return group;
}

export async function groupForUser(userId) {
  return one(
    `SELECT g.id, g.department, g.level FROM dept_groups g
     JOIN group_members m ON m.group_id = g.id
     WHERE m.user_id = $1`,
    [userId]
  );
}

export function trimText(value, max = MAX_BODY) {
  return String(value ?? '').replace(/\r\n/g, '\n').trim().slice(0, max);
}
