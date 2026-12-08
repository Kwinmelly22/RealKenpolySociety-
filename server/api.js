import express from 'express';
import multer from 'multer';
import fs from 'node:fs';
import path from 'node:path';
import { q, one } from './db.js';
import { DEPARTMENTS, LEVELS, SCHOOLS, LANDMARK_CATEGORIES, STORY_BACKGROUNDS } from './data.js';
import { hashPin, verifyPin, newSessionToken, hashToken, randomFileName, rateLimit } from './auth.js';

export const uploadDir = process.env.UPLOAD_DIR || path.join(process.cwd(), 'uploads');
fs.mkdirSync(uploadDir, { recursive: true });

const SESSION_COOKIE = 'rks_session';
const SESSION_DAYS = 30;
const MAX_IMAGE_BYTES = 10 * 1024 * 1024;
const MAX_VIDEO_BYTES = 60 * 1024 * 1024;
const IMAGE_TYPES = { 'image/jpeg': '.jpg', 'image/png': '.png', 'image/webp': '.webp', 'image/gif': '.gif' };
const VIDEO_TYPES = { 'video/mp4': '.mp4', 'video/webm': '.webm', 'video/quicktime': '.mov' };
const NICKNAME_RE = /^[a-zA-Z0-9_]{3,20}$/;
const PIN_RE = /^\d{4}$/;

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: MAX_VIDEO_BYTES, files: 6, fields: 25 },
});

export const api = express.Router();

/* ------------------------------------------------------------------ utils */

const str = (value) => (typeof value === 'string' ? value : '');
const clientIp = (req) => req.ip || req.socket?.remoteAddress || 'unknown';

function parseCookies(req) {
  const out = {};
  for (const part of String(req.headers.cookie || '').split(';')) {
    const idx = part.indexOf('=');
    if (idx === -1) continue;
    const key = part.slice(0, idx).trim();
    if (!key) continue;
    try {
      out[key] = decodeURIComponent(part.slice(idx + 1).trim());
    } catch {
      out[key] = part.slice(idx + 1).trim();
    }
  }
  return out;
}

const isSecure = (req) =>
  req.secure || String(req.headers['x-forwarded-proto'] || '').split(',')[0].trim() === 'https';

function setSessionCookie(req, res, token) {
  const parts = [
    `${SESSION_COOKIE}=${token}`,
    'Path=/',
    'HttpOnly',
    'SameSite=Lax',
    `Max-Age=${SESSION_DAYS * 24 * 60 * 60}`,
  ];
  if (isSecure(req)) parts.push('Secure');
  res.append('Set-Cookie', parts.join('; '));
}

function clearSessionCookie(req, res) {
  const parts = [`${SESSION_COOKIE}=`, 'Path=/', 'HttpOnly', 'SameSite=Lax', 'Max-Age=0'];
  if (isSecure(req)) parts.push('Secure');
  res.append('Set-Cookie', parts.join('; '));
}

async function createSession(req, res, userId) {
  const token = newSessionToken();
  await q(
    `INSERT INTO sessions (token_hash, user_id, expires_at)
     VALUES ($1, $2, now() + interval '${SESSION_DAYS} days')`,
    [hashToken(token), userId],
  );
  setSessionCookie(req, res, token);
}

function mapUser(row) {
  if (!row) return null;
  return {
    id: row.id,
    fullName: row.full_name,
    nickname: row.nickname,
    department: row.department,
    level: row.level,
    avatarUrl: row.avatar_url || null,
    bio: row.bio || '',
    createdAt: row.created_at,
  };
}

function mapAuthor(row) {
  return {
    id: row.author_id ?? row.id,
    fullName: row.full_name,
    nickname: row.nickname,
    department: row.department,
    level: row.level,
    avatarUrl: row.avatar_url || null,
  };
}

function looksLike(buffer, mimetype) {
  if (!buffer || buffer.length < 12) return false;
  const hex = buffer.subarray(0, 12).toString('hex').toLowerCase();
  const ascii = buffer.subarray(0, 12).toString('latin1');
  switch (mimetype) {
    case 'image/jpeg':
      return hex.startsWith('ffd8ff');
    case 'image/png':
      return hex.startsWith('89504e470d0a1a0a');
    case 'image/gif':
      return ascii.startsWith('GIF87a') || ascii.startsWith('GIF89a');
    case 'image/webp':
      return ascii.startsWith('RIFF') && ascii.slice(8, 12) === 'WEBP';
    case 'video/mp4':
      return ascii.slice(4, 8) === 'ftyp';
    case 'video/quicktime':
      return ascii.slice(4, 8) === 'ftyp';
    case 'video/webm':
      return hex.startsWith('1a45dfa3');
    default:
      return false;
  }
}

function saveUpload(file, allowedTypes, maxBytes) {
  const ext = allowedTypes[file.mimetype];
  if (!ext) return { error: 'Unsupported file type. Use JPG, PNG, WEBP, GIF, MP4, WEBM or MOV.' };
  if (file.size > maxBytes) {
    return { error: `File is too large. Limit is ${Math.round(maxBytes / (1024 * 1024))} MB.` };
  }
  if (!looksLike(file.buffer, file.mimetype)) {
    return { error: 'That file does not look like a valid image or video.' };
  }
  const name = randomFileName(ext);
  fs.writeFileSync(path.join(uploadDir, name), file.buffer);
  return { url: `/uploads/${name}` };
}

function removeUpload(url) {
  if (!url || typeof url !== 'string' || !url.startsWith('/uploads/')) return;
  const target = path.join(uploadDir, path.basename(url));
  fs.promises.unlink(target).catch(() => {});
}

/* ------------------------------------------------------------- auth state */

async function loadSessionUser(req) {
  const token = parseCookies(req)[SESSION_COOKIE];
  if (!token) return null;
  const row = await one(
    `SELECT u.* FROM sessions s JOIN users u ON u.id = s.user_id
     WHERE s.token_hash = $1 AND s.expires_at > now()`,
    [hashToken(token)],
  );
  return mapUser(row);
}

api.use(async (req, res, next) => {
  try {
    req.user = await loadSessionUser(req);
    next();
  } catch (error) {
    next(error);
  }
});

function requireAuth(req, res, next) {
  if (!req.user) return res.status(401).json({ error: 'Please sign in to continue.' });
  next();
}

/* ------------------------------------------------------------------- meta */

api.get('/meta', (req, res) => {
  res.json({
    schools: SCHOOLS,
    departments: DEPARTMENTS,
    levels: LEVELS,
    landmarkCategories: LANDMARK_CATEGORIES,
    storyBackgrounds: STORY_BACKGROUNDS,
    maxPhotos: 5,
  });
});

/* ------------------------------------------------------------------- auth */

api.post('/auth/register', upload.single('avatar'), async (req, res) => {
  const limit = rateLimit(`register:${clientIp(req)}`, 20, 60 * 60 * 1000);
  if (!limit.allowed) {
    return res.status(429).json({ error: 'Too many registration attempts. Try again later.' });
  }

  const fullName = str(req.body.fullName).replace(/\s+/g, ' ').trim();
  const nickname = str(req.body.nickname).trim();
  const department = str(req.body.department).trim();
  const level = str(req.body.level).trim();
  const pin = str(req.body.pin).trim();
  const confirmPin = str(req.body.confirmPin).trim();

  if (fullName.length < 3 || fullName.length > 80) {
    return res.status(400).json({ error: 'Enter your full name (3-80 characters).', field: 'fullName' });
  }
  if (!/^[A-Za-z][A-Za-z'’.\- ]*$/.test(fullName)) {
    return res.status(400).json({ error: 'Full name can only contain letters, spaces and hyphens.', field: 'fullName' });
  }
  if (!NICKNAME_RE.test(nickname)) {
    return res
      .status(400)
      .json({ error: 'Nickname must be 3-20 characters: letters, numbers or underscore.', field: 'nickname' });
  }
  if (!DEPARTMENTS.includes(department)) {
    return res.status(400).json({ error: 'Select your department from the list.', field: 'department' });
  }
  if (!LEVELS.includes(level)) {
    return res.status(400).json({ error: 'Select your academic level.', field: 'level' });
  }
  if (!PIN_RE.test(pin)) {
    return res.status(400).json({ error: 'Your PIN must be exactly 4 digits.', field: 'pin' });
  }
  if (pin !== confirmPin) {
    return res.status(400).json({ error: 'The two PINs do not match.', field: 'confirmPin' });
  }

  let avatarUrl = null;
  if (req.file) {
    const saved = saveUpload(req.file, IMAGE_TYPES, MAX_IMAGE_BYTES);
    if (saved.error) return res.status(400).json({ error: saved.error, field: 'avatar' });
    avatarUrl = saved.url;
  }

  const nicknameKey = nickname.toLowerCase();
  const taken = await one('SELECT id FROM users WHERE nickname_key = $1', [nicknameKey]);
  if (taken) {
    if (avatarUrl) removeUpload(avatarUrl);
    return res.status(409).json({ error: 'That nickname is already taken. Try another one.', field: 'nickname' });
  }

  const inserted = await one(
    `INSERT INTO users (full_name, nickname, nickname_key, department, level, pin_hash, avatar_url)
     VALUES ($1, $2, $3, $4, $5, $6, $7) RETURNING *`,
    [fullName, nickname, nicknameKey, department, level, hashPin(pin), avatarUrl],
  );

  await createSession(req, res, inserted.id);
  res.status(201).json({ user: mapUser(inserted) });
});

api.post('/auth/login', async (req, res) => {
  const nickname = str(req.body.nickname).trim();
  const pin = str(req.body.pin).trim();

  const ipLimit = rateLimit(`login-ip:${clientIp(req)}`, 25, 10 * 60 * 1000);
  const nickLimit = rateLimit(`login-nick:${nickname.toLowerCase()}`, 10, 10 * 60 * 1000);
  if (!ipLimit.allowed || !nickLimit.allowed) {
    return res.status(429).json({ error: 'Too many attempts. Please wait a few minutes and try again.' });
  }

  if (!NICKNAME_RE.test(nickname) || !PIN_RE.test(pin)) {
    return res.status(400).json({ error: 'Enter your nickname and 4-digit PIN.' });
  }

  const row = await one('SELECT * FROM users WHERE nickname_key = $1', [nickname.toLowerCase()]);
  if (!row || !verifyPin(pin, row.pin_hash)) {
    return res.status(401).json({ error: 'Nickname or PIN is incorrect.' });
  }

  await createSession(req, res, row.id);
  res.json({ user: mapUser(row) });
});

api.post('/auth/logout', async (req, res) => {
  const token = parseCookies(req)[SESSION_COOKIE];
  if (token) await q('DELETE FROM sessions WHERE token_hash = $1', [hashToken(token)]);
  clearSessionCookie(req, res);
  res.json({ ok: true });
});

api.get('/auth/me', (req, res) => {
  res.json({ user: req.user || null });
});

/* ------------------------------------------------------------------ users */

api.patch('/me', requireAuth, upload.single('avatar'), async (req, res) => {
  const updates = [];
  const params = [];
  let index = 1;

  if (req.body.bio !== undefined) {
    const bio = str(req.body.bio).trim();
    if (bio.length > 240) return res.status(400).json({ error: 'Bio must be 240 characters or fewer.', field: 'bio' });
    updates.push(`bio = $${index++}`);
    params.push(bio);
  }
  if (req.body.level !== undefined) {
    const level = str(req.body.level).trim();
    if (!LEVELS.includes(level)) return res.status(400).json({ error: 'Select a valid academic level.', field: 'level' });
    updates.push(`level = $${index++}`);
    params.push(level);
  }
  if (req.body.department !== undefined) {
    const department = str(req.body.department).trim();
    if (!DEPARTMENTS.includes(department)) {
      return res.status(400).json({ error: 'Select a valid department.', field: 'department' });
    }
    updates.push(`department = $${index++}`);
    params.push(department);
  }

  if (req.file) {
    const saved = saveUpload(req.file, IMAGE_TYPES, MAX_IMAGE_BYTES);
    if (saved.error) return res.status(400).json({ error: saved.error, field: 'avatar' });
    updates.push(`avatar_url = $${index++}`);
    params.push(saved.url);
    const previous = await one('SELECT avatar_url FROM users WHERE id = $1', [req.user.id]);
    if (previous?.avatar_url) removeUpload(previous.avatar_url);
  }

  if (!updates.length) return res.status(400).json({ error: 'Nothing to update.' });

  params.push(req.user.id);
  const row = await one(`UPDATE users SET ${updates.join(', ')} WHERE id = $${index} RETURNING *`, params);
  res.json({ user: mapUser(row) });
});

api.get('/users', requireAuth, async (req, res) => {
  const search = str(req.query.q).trim();
  const department = str(req.query.department).trim();
  const like = `%${search}%`;
  const rows = await q(
    `SELECT u.id, u.full_name, u.nickname, u.department, u.level, u.avatar_url, u.bio,
            (SELECT count(*)::int FROM posts p WHERE p.user_id = u.id) AS post_count
     FROM users u
     WHERE u.id <> $1
       AND ($2 = '' OR u.full_name ILIKE $3 OR u.nickname ILIKE $3 OR u.department ILIKE $3)
       AND ($4 = '' OR u.department = $4)
     ORDER BY u.created_at DESC
     LIMIT 40`,
    [req.user.id, search, like, department],
  );
  res.json({
    users: rows.map((row) => ({
      id: row.id,
      fullName: row.full_name,
      nickname: row.nickname,
      department: row.department,
      level: row.level,
      avatarUrl: row.avatar_url || null,
      bio: row.bio || '',
      postCount: row.post_count,
    })),
  });
});

api.get('/users/:nickname', async (req, res) => {
  const row = await one('SELECT * FROM users WHERE nickname_key = $1', [String(req.params.nickname).toLowerCase()]);
  if (!row) return res.status(404).json({ error: 'Student not found.' });

  const stats = await one(
    `SELECT
       (SELECT count(*)::int FROM posts p WHERE p.user_id = $1) AS post_count,
       (SELECT count(*)::int FROM likes l JOIN posts p ON p.id = l.post_id WHERE p.user_id = $1) AS like_count,
       (SELECT count(*)::int FROM comments c JOIN posts p ON p.id = c.post_id WHERE p.user_id = $1) AS comment_count,
       (SELECT count(*)::int FROM stories s WHERE s.user_id = $1 AND s.expires_at > now()) AS story_count`,
    [row.id],
  );

  const meId = req.user?.id || 0;
  const posts = await q(
    `${POST_SELECT} WHERE p.user_id = $2 ORDER BY p.created_at DESC, p.id DESC LIMIT 12`,
    [meId, row.id],
  );

  res.json({
    user: mapUser(row),
    stats: {
      posts: stats.post_count,
      likes: stats.like_count,
      comments: stats.comment_count,
      stories: stats.story_count,
    },
    isMe: req.user?.id === row.id,
    posts: await hydratePosts(posts, meId),
  });
});

/* ------------------------------------------------------------------ posts */

const POST_SELECT = `
  SELECT p.id, p.content, p.created_at,
         u.id AS author_id, u.full_name, u.nickname, u.department, u.level, u.avatar_url,
         (SELECT count(*)::int FROM likes l WHERE l.post_id = p.id) AS like_count,
         (SELECT count(*)::int FROM comments c WHERE c.post_id = p.id) AS comment_count,
         EXISTS (SELECT 1 FROM likes l2 WHERE l2.post_id = p.id AND l2.user_id = $1) AS liked_by_me
  FROM posts p JOIN users u ON u.id = p.user_id
`;

function mapComment(row) {
  return {
    id: row.id,
    postId: row.post_id,
    body: row.body,
    createdAt: row.created_at,
    author: {
      nickname: row.nickname,
      fullName: row.full_name,
      avatarUrl: row.avatar_url || null,
    },
  };
}

async function hydratePosts(rows, meId) {
  if (!rows.length) return [];
  const ids = rows.map((row) => row.id);
  const placeholders = ids.map((_, i) => `$${i + 1}`).join(',');

  const media = await q(
    `SELECT id, post_id, kind, url FROM post_media WHERE post_id IN (${placeholders}) ORDER BY post_id, position`,
    ids,
  );
  const previews = await q(
    `SELECT * FROM (
        SELECT c.id, c.post_id, c.body, c.created_at, u.nickname, u.full_name, u.avatar_url,
               ROW_NUMBER() OVER (PARTITION BY c.post_id ORDER BY c.created_at DESC, c.id DESC) AS rn
        FROM comments c JOIN users u ON u.id = c.user_id
        WHERE c.post_id IN (${placeholders})
     ) t WHERE rn <= 2 ORDER BY t.created_at ASC`,
    ids,
  );

  const mediaByPost = new Map();
  for (const item of media) {
    if (!mediaByPost.has(item.post_id)) mediaByPost.set(item.post_id, []);
    mediaByPost.get(item.post_id).push({ id: item.id, kind: item.kind, url: item.url });
  }
  const commentsByPost = new Map();
  for (const item of previews) {
    if (!commentsByPost.has(item.post_id)) commentsByPost.set(item.post_id, []);
    commentsByPost.get(item.post_id).push(mapComment(item));
  }

  return rows.map((row) => ({
    id: row.id,
    content: row.content,
    createdAt: row.created_at,
    author: mapAuthor(row),
    media: mediaByPost.get(row.id) || [],
    likeCount: row.like_count,
    commentCount: row.comment_count,
    likedByMe: Boolean(row.liked_by_me),
    comments: commentsByPost.get(row.id) || [],
    isMine: meId === row.author_id,
  }));
}

function decodeCursor(raw) {
  if (!raw) return null;
  const value = String(raw);
  const split = value.lastIndexOf('|');
  if (split === -1) return null;
  const ts = value.slice(0, split);
  const id = Number(value.slice(split + 1));
  if (!ts || !Number.isInteger(id)) return null;
  return { ts, id };
}

function encodeCursor(row) {
  const ts = row.created_at instanceof Date ? row.created_at.toISOString() : String(row.created_at);
  return `${ts}|${row.id}`;
}

api.get('/feed', async (req, res) => {
  const limit = Math.min(Math.max(Number.parseInt(str(req.query.limit) || '10', 10) || 10, 1), 20);
  const cursor = decodeCursor(req.query.cursor);
  const meId = req.user?.id || 0;
  const authorNick = str(req.query.author).trim();
  let authorId = null;
  if (authorNick) {
    const author = await one('SELECT id FROM users WHERE nickname_key = $1', [authorNick.toLowerCase()]);
    if (!author) return res.json({ items: [], nextCursor: null });
    authorId = author.id;
  }
  const rows = await q(
    `${POST_SELECT}
     WHERE ($2::timestamptz IS NULL OR (p.created_at, p.id) < ($2::timestamptz, $3::int))
       AND ($5::int IS NULL OR p.user_id = $5)
     ORDER BY p.created_at DESC, p.id DESC
     LIMIT $4`,
    [meId, cursor?.ts ?? null, cursor?.id ?? null, limit + 1, authorId],
  );
  const hasMore = rows.length > limit;
  const page = hasMore ? rows.slice(0, limit) : rows;
  res.json({
    items: await hydratePosts(page, meId),
    nextCursor: hasMore ? encodeCursor(page[page.length - 1]) : null,
  });
});

api.get('/posts/:id/comments', async (req, res) => {
  const id = Number.parseInt(req.params.id, 10);
  if (!Number.isInteger(id)) return res.status(400).json({ error: 'Invalid post.' });
  const rows = await q(
    `SELECT c.id, c.post_id, c.body, c.created_at, u.nickname, u.full_name, u.avatar_url
     FROM comments c JOIN users u ON u.id = c.user_id
     WHERE c.post_id = $1 ORDER BY c.created_at ASC, c.id ASC`,
    [id],
  );
  res.json({ comments: rows.map(mapComment) });
});

api.post('/posts', requireAuth, upload.array('media', 5), async (req, res) => {
  const content = str(req.body.content).trim();
  const files = Array.isArray(req.files) ? req.files : [];

  if (content.length > 5000) {
    return res.status(400).json({ error: 'Posts can be up to 5000 characters.' });
  }
  if (!content && !files.length) {
    return res.status(400).json({ error: 'Write something or add a photo/video before posting.' });
  }

  const images = files.filter((file) => IMAGE_TYPES[file.mimetype]);
  const videos = files.filter((file) => VIDEO_TYPES[file.mimetype]);
  if (images.length + videos.length !== files.length) {
    return res.status(400).json({ error: 'Only JPG, PNG, WEBP, GIF, MP4, WEBM or MOV files are allowed.' });
  }
  if (videos.length > 1 || (videos.length === 1 && images.length > 0)) {
    return res.status(400).json({ error: 'A post can have 1-5 photos or exactly one video, not both.' });
  }
  if (images.length > 5) {
    return res.status(400).json({ error: 'You can attach up to 5 photos per post.' });
  }
  if (videos.length === 1 && !content) {
    return res.status(400).json({ error: 'Add some text along with your video.' });
  }

  const saved = [];
  for (const file of files) {
    const isVideo = Boolean(VIDEO_TYPES[file.mimetype]);
    const result = saveUpload(file, isVideo ? VIDEO_TYPES : IMAGE_TYPES, isVideo ? MAX_VIDEO_BYTES : MAX_IMAGE_BYTES);
    if (result.error) {
      saved.forEach((item) => removeUpload(item.url));
      return res.status(400).json({ error: result.error });
    }
    saved.push({ url: result.url, kind: isVideo ? 'video' : 'image' });
  }

  const post = await one('INSERT INTO posts (user_id, content) VALUES ($1, $2) RETURNING id', [
    req.user.id,
    content,
  ]);
  for (let i = 0; i < saved.length; i += 1) {
    await q('INSERT INTO post_media (post_id, kind, url, position) VALUES ($1, $2, $3, $4)', [
      post.id,
      saved[i].kind,
      saved[i].url,
      i,
    ]);
  }

  const rows = await q(`${POST_SELECT} WHERE p.id = $2`, [req.user.id, post.id]);
  const [created] = await hydratePosts(rows, req.user.id);
  res.status(201).json({ post: created });
});

api.delete('/posts/:id', requireAuth, async (req, res) => {
  const id = Number.parseInt(req.params.id, 10);
  if (!Number.isInteger(id)) return res.status(400).json({ error: 'Invalid post.' });
  const post = await one('SELECT id, user_id FROM posts WHERE id = $1', [id]);
  if (!post) return res.status(404).json({ error: 'Post not found.' });
  if (post.user_id !== req.user.id) return res.status(403).json({ error: 'You can only delete your own posts.' });

  const media = await q('SELECT url FROM post_media WHERE post_id = $1', [id]);
  await q('DELETE FROM posts WHERE id = $1', [id]);
  media.forEach((item) => removeUpload(item.url));
  res.json({ ok: true });
});

api.post('/posts/:id/like', requireAuth, async (req, res) => {
  const id = Number.parseInt(req.params.id, 10);
  if (!Number.isInteger(id)) return res.status(400).json({ error: 'Invalid post.' });
  const post = await one('SELECT id FROM posts WHERE id = $1', [id]);
  if (!post) return res.status(404).json({ error: 'Post not found.' });

  const existing = await one('SELECT 1 AS found FROM likes WHERE post_id = $1 AND user_id = $2', [id, req.user.id]);
  if (existing) {
    await q('DELETE FROM likes WHERE post_id = $1 AND user_id = $2', [id, req.user.id]);
  } else {
    await q('INSERT INTO likes (post_id, user_id) VALUES ($1, $2) ON CONFLICT DO NOTHING', [id, req.user.id]);
  }
  const count = await one('SELECT count(*)::int AS total FROM likes WHERE post_id = $1', [id]);
  res.json({ liked: !existing, likeCount: count.total });
});

api.post('/posts/:id/comments', requireAuth, async (req, res) => {
  const id = Number.parseInt(req.params.id, 10);
  if (!Number.isInteger(id)) return res.status(400).json({ error: 'Invalid post.' });
  const body = str(req.body.body).trim();
  if (!body) return res.status(400).json({ error: 'Write a comment first.' });
  if (body.length > 600) return res.status(400).json({ error: 'Comments can be up to 600 characters.' });

  const post = await one('SELECT id FROM posts WHERE id = $1', [id]);
  if (!post) return res.status(404).json({ error: 'Post not found.' });

  const row = await one(
    `WITH inserted AS (
       INSERT INTO comments (post_id, user_id, body) VALUES ($1, $2, $3) RETURNING *
     )
     SELECT i.id, i.post_id, i.body, i.created_at, u.nickname, u.full_name, u.avatar_url
     FROM inserted i JOIN users u ON u.id = i.user_id`,
    [id, req.user.id, body],
  );
  const count = await one('SELECT count(*)::int AS total FROM comments WHERE post_id = $1', [id]);
  res.status(201).json({ comment: mapComment(row), commentCount: count.total });
});

/* ---------------------------------------------------------------- stories */

api.get('/stories', async (req, res) => {
  const meId = req.user?.id || 0;
  const rows = await q(
    `SELECT s.id, s.user_id, s.kind, s.image_url, s.text, s.background, s.created_at, s.expires_at,
            u.nickname, u.full_name, u.avatar_url, u.department, u.level,
            EXISTS (SELECT 1 FROM story_views v WHERE v.story_id = s.id AND v.user_id = $1) AS seen,
            (SELECT count(*)::int FROM story_views v2 WHERE v2.story_id = s.id) AS view_count
     FROM stories s JOIN users u ON u.id = s.user_id
     WHERE s.expires_at > now()
     ORDER BY s.created_at ASC`,
    [meId],
  );

  const groups = new Map();
  for (const row of rows) {
    if (!groups.has(row.user_id)) {
      groups.set(row.user_id, {
        user: {
          id: row.user_id,
          nickname: row.nickname,
          fullName: row.full_name,
          avatarUrl: row.avatar_url || null,
          department: row.department,
          level: row.level,
        },
        stories: [],
        isMine: row.user_id === meId,
      });
    }
    groups.get(row.user_id).stories.push({
      id: row.id,
      kind: row.kind,
      imageUrl: row.image_url || null,
      text: row.text || '',
      background: row.background,
      createdAt: row.created_at,
      expiresAt: row.expires_at,
      seen: Boolean(row.seen),
      viewCount: row.view_count,
    });
  }

  const list = [...groups.values()].map((group) => ({
    ...group,
    allSeen: group.stories.every((story) => story.seen),
  }));
  list.sort((a, b) => {
    if (a.isMine !== b.isMine) return a.isMine ? -1 : 1;
    if (a.allSeen !== b.allSeen) return a.allSeen ? 1 : -1;
    return 0;
  });
  res.json({ groups: list });
});

api.post('/stories', requireAuth, upload.single('image'), async (req, res) => {
  const text = str(req.body.text).trim();
  let background = str(req.body.background).trim();
  if (!STORY_BACKGROUNDS.includes(background)) background = STORY_BACKGROUNDS[0];

  if (text.length > 200) return res.status(400).json({ error: 'Story text can be up to 200 characters.' });

  let imageUrl = null;
  if (req.file) {
    const saved = saveUpload(req.file, IMAGE_TYPES, MAX_IMAGE_BYTES);
    if (saved.error) return res.status(400).json({ error: saved.error });
    imageUrl = saved.url;
  }
  if (!imageUrl && !text) return res.status(400).json({ error: 'Add a photo or write something for your story.' });

  const row = await one(
    `INSERT INTO stories (user_id, kind, image_url, text, background, expires_at)
     VALUES ($1, $2, $3, $4, $5, now() + interval '24 hours')
     RETURNING id, kind, image_url, text, background, created_at, expires_at`,
    [req.user.id, imageUrl ? 'image' : 'text', imageUrl, text, background],
  );

  res.status(201).json({
    story: {
      id: row.id,
      kind: row.kind,
      imageUrl: row.image_url,
      text: row.text,
      background: row.background,
      createdAt: row.created_at,
      expiresAt: row.expires_at,
      seen: true,
      viewCount: 0,
    },
  });
});

api.post('/stories/:id/view', requireAuth, async (req, res) => {
  const id = Number.parseInt(req.params.id, 10);
  if (!Number.isInteger(id)) return res.status(400).json({ error: 'Invalid story.' });
  await q('INSERT INTO story_views (story_id, user_id) VALUES ($1, $2) ON CONFLICT DO NOTHING', [id, req.user.id]);
  res.json({ ok: true });
});

/* -------------------------------------------------------------- landmarks */

api.get('/landmarks', async (req, res) => {
  const rows = await q('SELECT id, name, category, description, lat, lng FROM landmarks ORDER BY id');
  res.json({ landmarks: rows });
});
