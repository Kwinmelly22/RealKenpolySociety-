import { Router } from 'express';
import { q, one, OWNER_BIO } from './db.js';
import { DEPARTMENTS, LEVELS, SCHOOLS, LANDMARK_CATEGORIES, STORY_BACKGROUNDS, LANDMARKS } from './data.js';
import { hashPin, verifyPin, newSessionToken, hashToken, rateLimit } from './auth.js';
import {
  SESSION_COOKIE,
  upload,
  saveUpload,
  removeUpload,
  mapUser,
  POST_SELECT,
  hydratePosts,
  mapComment,
  requireAuth,
  parseCookies,
  loadSessionUser,
  userByNickname,
  ensureGroup,
  groupForUser,
  isBlockedEither,
  notify,
  trimText,
} from './core.js';

export const api = Router();

const wrap = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);
const NICKNAME_RE = /^[a-zA-Z0-9._]{3,30}$/;
const MAX_PHOTOS = 5;

const isSecure = (req) => req.secure || String(req.headers['x-forwarded-proto'] || '').split(',')[0] === 'https';

function uploader(middleware) {
  return (req, res, next) =>
    middleware(req, res, (err) => {
      if (!err) return next();
      let message = err.message || 'Upload failed.';
      if (err.code === 'LIMIT_FILE_SIZE') message = 'That file is too large.';
      if (err.code === 'LIMIT_FILE_COUNT' || err.code === 'LIMIT_UNEXPECTED_FILE') {
        message = `Attach at most ${MAX_PHOTOS} photos or one video.`;
      }
      return res.status(400).json({ error: message });
    });
}

async function createSession(req, res, userId) {
  const token = newSessionToken();
  await q(
    `INSERT INTO sessions (user_id, token_hash, expires_at) VALUES ($1,$2, now() + interval '30 days')`,
    [userId, hashToken(token)]
  );
  res.cookie(SESSION_COOKIE, token, {
    httpOnly: true,
    sameSite: 'lax',
    secure: isSecure(req),
    path: '/',
    maxAge: 30 * 24 * 60 * 60 * 1000,
  });
}

async function clearSession(req, res) {
  const token = parseCookies(req)[SESSION_COOKIE];
  if (token) await q('DELETE FROM sessions WHERE token_hash = $1', [hashToken(token)]);
  res.clearCookie(SESSION_COOKIE, { path: '/' });
}

/* ------------------------------- meta ------------------------------- */

api.get('/meta', (req, res) => {
  res.json({
    departments: DEPARTMENTS,
    levels: LEVELS,
    schools: SCHOOLS,
    landmarkCategories: LANDMARK_CATEGORIES,
    storyBackgrounds: STORY_BACKGROUNDS,
    maxPhotos: MAX_PHOTOS,
    maxVideoMb: 48,
    maxBody: 4000,
  });
});

/* ------------------------------- auth ------------------------------- */

api.post(
  '/auth/register',
  uploader(upload.single('avatar')),
  wrap(async (req, res) => {
    const fullName = trimText(req.body.fullName, 80);
    const nickname = trimText(req.body.nickname, 30);
    const department = trimText(req.body.department, 80);
    const level = trimText(req.body.level, 20);
    const pin = String(req.body.pin ?? '').trim();
    const confirmPin = String(req.body.confirmPin ?? '').trim();

    if (fullName.length < 3) return res.status(400).json({ error: 'Enter your full name.' });
    if (!NICKNAME_RE.test(nickname)) {
      return res.status(400).json({
        error: 'Nickname must be 3–30 characters using letters, numbers, dots or underscores.',
      });
    }
    if (!DEPARTMENTS.includes(department)) return res.status(400).json({ error: 'Choose your department.' });
    if (!LEVELS.includes(level)) return res.status(400).json({ error: 'Choose your academic level.' });
    if (!/^\d{4}$/.test(pin)) return res.status(400).json({ error: 'Your PIN must be exactly 4 digits.' });
    if (pin !== confirmPin) return res.status(400).json({ error: 'The two PINs do not match.' });

    const nicknameKey = nickname.toLowerCase();
    const existing = await one('SELECT id FROM users WHERE nickname_key = $1', [nicknameKey]);
    if (existing) return res.status(409).json({ error: 'That nickname is already taken.' });

    let avatarUrl = null;
    if (req.files?.length || req.file) {
      const saved = await saveUpload(req.file);
      if (!saved) return res.status(400).json({ error: 'Your profile picture must be an image.' });
      avatarUrl = saved.url;
    }

    const created = await one(
      `INSERT INTO users (full_name, nickname, nickname_key, department, level, pin_hash, avatar_url, bio)
       VALUES ($1,$2,$3,$4,$5,$6,$7,'') RETURNING *`,
      [fullName, nickname, nicknameKey, department, level, hashPin(pin), avatarUrl]
    );

    await ensureGroup(created.id, department, level);

    const ownerExists = await one('SELECT id FROM users WHERE is_owner = true LIMIT 1');
    if (!ownerExists) {
      await q('UPDATE users SET is_owner = true, bio = $2 WHERE id = $1', [created.id, OWNER_BIO]);
    }

    await createSession(req, res, created.id);
    const fresh = await one('SELECT * FROM users WHERE id = $1', [created.id]);
    const group = await groupForUser(created.id);
    return res.status(201).json({ user: mapUser(fresh), group });
  })
);

api.post(
  '/auth/login',
  wrap(async (req, res) => {
    const nickname = String(req.body?.nickname ?? '').trim().toLowerCase();
    const pin = String(req.body?.pin ?? '').trim();
    const ip = req.ip || 'unknown';
    if (!rateLimit(`login:${ip}:${nickname}`, 15, 15 * 60 * 1000).allowed) {
      return res.status(429).json({ error: 'Too many attempts. Please wait a few minutes.' });
    }
    if (!nickname || !/^\d{4}$/.test(pin)) {
      return res.status(401).json({ error: 'Wrong nickname or PIN.' });
    }
    const row = await one(
      'SELECT * FROM users WHERE nickname_key = $1 AND deleted_at IS NULL',
      [nickname]
    );
    if (!row || !verifyPin(pin, row.pin_hash)) {
      return res.status(401).json({ error: 'Wrong nickname or PIN.' });
    }
    await createSession(req, res, row.id);
    await q('UPDATE users SET last_seen_at = now() WHERE id = $1', [row.id]);
    const group = await groupForUser(row.id);
    return res.json({ user: mapUser(row, { online: true }), group });
  })
);

api.post('/auth/logout', wrap(async (req, res) => {
  await clearSession(req, res);
  res.json({ ok: true });
}));

api.get('/auth/me', wrap(async (req, res) => {
  const row = await loadSessionUser(req);
  if (!row) return res.json({ user: null, group: null });
  return res.json({ user: mapUser(row, { online: true }), group: await groupForUser(row.id) });
}));

api.get('/me', requireAuth, wrap(async (req, res) => {
  res.json({ user: req.user, group: await groupForUser(req.user.id) });
}));

api.patch(
  '/me',
  requireAuth,
  uploader(upload.single('avatar')),
  wrap(async (req, res) => {
    const me = req.userRow;
    const fields = [];
    const values = [];
    const push = (column, value) => {
      values.push(value);
      fields.push(`${column} = $${values.length}`);
    };

    const fullName = req.body.fullName !== undefined ? trimText(req.body.fullName, 80) : null;
    const nickname = req.body.nickname !== undefined ? trimText(req.body.nickname, 30) : null;
    const department = req.body.department !== undefined ? trimText(req.body.department, 80) : null;
    const level = req.body.level !== undefined ? trimText(req.body.level, 20) : null;
    const bio = req.body.bio !== undefined ? trimText(req.body.bio, 300) : null;
    const theme = req.body.theme !== undefined ? trimText(req.body.theme, 10) : null;

    if (fullName !== null) {
      if (fullName.length < 3) return res.status(400).json({ error: 'Enter your full name.' });
      push('full_name', fullName);
    }
    if (nickname !== null) {
      if (!NICKNAME_RE.test(nickname)) {
        return res.status(400).json({
          error: 'Nickname must be 3–30 characters using letters, numbers, dots or underscores.',
        });
      }
      const taken = await one('SELECT id FROM users WHERE nickname_key = $1 AND id <> $2', [
        nickname.toLowerCase(),
        me.id,
      ]);
      if (taken) return res.status(409).json({ error: 'That nickname is already taken.' });
      push('nickname', nickname);
      push('nickname_key', nickname.toLowerCase());
    }
    if (department !== null) {
      if (!DEPARTMENTS.includes(department)) return res.status(400).json({ error: 'Choose a valid department.' });
      push('department', department);
    }
    if (level !== null) {
      if (!LEVELS.includes(level)) return res.status(400).json({ error: 'Choose a valid academic level.' });
      push('level', level);
    }
    if (bio !== null && !me.is_owner) push('bio', bio);
    if (theme !== null) {
      if (!['light', 'dark'].includes(theme)) return res.status(400).json({ error: 'Unknown appearance option.' });
      push('theme', theme);
    }
    if (req.file) {
      const saved = await saveUpload(req.file);
      if (!saved) return res.status(400).json({ error: 'Your profile picture must be an image.' });
      if (me.avatar_url) await removeUpload(me.avatar_url);
      push('avatar_url', saved.url);
    }

    if (fields.length) {
      values.push(me.id);
      await q(`UPDATE users SET ${fields.join(', ')} WHERE id = $${values.length}`, values);
    }

    const nextDepartment = department ?? me.department;
    const nextLevel = level ?? me.level;
    let groupChanged = false;
    if (nextDepartment !== me.department || nextLevel !== me.level) {
      groupChanged = true;
    }
    const group = await ensureGroup(me.id, nextDepartment, nextLevel);

    const fresh = await one('SELECT * FROM users WHERE id = $1', [me.id]);
    return res.json({ user: mapUser(fresh), group, groupChanged });
  })
);

/* ------------------------------- people ------------------------------- */

function departmentMatches(term) {
  const lower = term.toLowerCase();
  const direct = DEPARTMENTS.filter((d) => d.toLowerCase() === lower);
  if (direct.length) return direct;
  const bySchool = SCHOOLS.filter((s) => s.school.toLowerCase().includes(lower)).flatMap((s) => s.departments);
  const fuzzy = DEPARTMENTS.filter(
    (d) => lower.includes(d.toLowerCase()) || d.toLowerCase().includes(lower)
  );
  return [...new Set([...bySchool, ...fuzzy])];
}

api.get(
  '/users',
  requireAuth,
  wrap(async (req, res) => {
    const me = req.user.id;
    const term = String(req.query.q ?? '').trim();
    const department = String(req.query.department ?? '').trim();
    const level = String(req.query.level ?? '').trim();
    const blocked = await q(
      `SELECT CASE WHEN blocker_id = $1 THEN blocked_id ELSE blocker_id END AS id
       FROM blocks WHERE blocker_id = $1 OR blocked_id = $1`,
      [me]
    );
    const blockedIds = blocked.rows.map((row) => row.id);

    const params = [me, blockedIds];
    let sql = `SELECT u.*,
        (SELECT count(*)::int FROM follows f WHERE f.followee_id = u.id) AS followers,
        (SELECT count(*)::int FROM follows f WHERE f.follower_id = u.id) AS following,
        EXISTS (SELECT 1 FROM follows f WHERE f.follower_id = $1 AND f.followee_id = u.id) AS is_following
      FROM users u
      WHERE u.deleted_at IS NULL AND u.id <> $1 AND NOT (u.id = ANY($2::int[]))`;
    if (term) {
      params.push(`%${term}%`);
      sql += ` AND (u.full_name ILIKE $${params.length} OR u.nickname ILIKE $${params.length})`;
    }
    if (department) {
      const matches = departmentMatches(department);
      if (!matches.length) return res.json({ users: [] });
      params.push(matches);
      sql += ` AND u.department = ANY($${params.length}::text[])`;
    }
    if (level && LEVELS.includes(level)) {
      params.push(level);
      sql += ` AND u.level = $${params.length}`;
    }
    sql += ' ORDER BY u.full_name ASC LIMIT 40';
    const rows = await q(sql, params);
    return res.json({
      users: rows.rows.map((row) =>
        mapUser(row, {
          followers: row.followers,
          following: row.following,
          isFollowing: Boolean(row.is_following),
        })
      ),
    });
  })
);

api.get(
  '/users/:nickname',
  requireAuth,
  wrap(async (req, res) => {
    const me = req.user.id;
    const target = await userByNickname(req.params.nickname);
    if (!target) return res.status(404).json({ error: 'That student could not be found.' });

    const isMe = target.id === me;
    const blocked = isMe ? false : await isBlockedEither(me, target.id);
    const blockedMe = isMe
      ? false
      : Boolean(await one('SELECT 1 AS hit FROM blocks WHERE blocker_id = $1 AND blocked_id = $2', [target.id, me]));

    const statsRow = await one(
      `SELECT
         (SELECT count(*)::int FROM posts WHERE user_id = $1 AND group_id IS NULL) AS posts,
         (SELECT count(*)::int FROM post_likes l JOIN posts p ON p.id = l.post_id WHERE p.user_id = $1) AS likes,
         (SELECT count(*)::int FROM comments c JOIN posts p ON p.id = c.post_id WHERE p.user_id = $1) AS comments,
         (SELECT count(*)::int FROM stories WHERE user_id = $1 AND expires_at > now()) AS stories,
         (SELECT count(*)::int FROM follows WHERE followee_id = $1) AS followers,
         (SELECT count(*)::int FROM follows WHERE follower_id = $1) AS following`,
      [target.id]
    );

    const isFollowing = Boolean(
      await one('SELECT 1 AS hit FROM follows WHERE follower_id = $1 AND followee_id = $2', [me, target.id])
    );

    let posts = [];
    if (!blocked) {
      const rows = await q(
        `${POST_SELECT} WHERE p.user_id = $2 AND p.group_id IS NULL
         ORDER BY p.created_at DESC, p.id DESC LIMIT 30`,
        [me, target.id]
      );
      posts = await hydratePosts(rows.rows);
    }

    return res.json({
      user: mapUser(target, { followers: statsRow.followers, following: statsRow.following }),
      stats: statsRow,
      posts,
      isMe,
      isFollowing,
      isBlocked: blocked,
      blockedMe,
      canMessage: !isMe && !blocked,
      canFollow: !isMe && !blocked,
    });
  })
);

/* ------------------------------- posts ------------------------------- */

export async function createPostRecord({ userId, content, files = [], groupId = null }) {
  const saved = [];
  for (const file of files) {
    const item = await saveUpload(file);
    if (!item) {
      await Promise.all(saved.map((entry) => removeUpload(entry.url)));
      return { status: 400, error: 'Only images and videos can be uploaded.' };
    }
    saved.push(item);
  }
  const images = saved.filter((item) => item.kind === 'image');
  const videos = saved.filter((item) => item.kind === 'video');
  const cleanup = async () => Promise.all(saved.map((entry) => removeUpload(entry.url)));

  if (images.length && videos.length) {
    await cleanup();
    return { status: 400, error: 'Attach either up to 5 photos or one video, not both.' };
  }
  if (images.length > MAX_PHOTOS) {
    await cleanup();
    return { status: 400, error: `You can attach at most ${MAX_PHOTOS} photos.` };
  }
  if (videos.length > 1) {
    await cleanup();
    return { status: 400, error: 'You can attach only one video.' };
  }
  if (!content && !saved.length) {
    return { status: 400, error: 'Write something or attach a photo or video.' };
  }
  if (videos.length && !content) {
    await cleanup();
    return { status: 400, error: 'Add a caption to your video post.' };
  }

  const created = await one(
    'INSERT INTO posts (user_id, body, group_id) VALUES ($1,$2,$3) RETURNING id',
    [userId, content, groupId]
  );
  let position = 0;
  for (const item of saved) {
    await q('INSERT INTO post_media (post_id, kind, url, position) VALUES ($1,$2,$3,$4)', [
      created.id,
      item.kind,
      item.url,
      position,
    ]);
    position += 1;
  }
  const row = await one(`${POST_SELECT} WHERE p.id = $2`, [userId, created.id]);
  const [post] = await hydratePosts([row]);
  return { status: 201, post };
}

async function loadPostForViewer(postId, viewerId) {
  const row = await one(`${POST_SELECT} WHERE p.id = $2`, [viewerId, postId]);
  if (!row) return { status: 404, error: 'That post no longer exists.' };
  if (await isBlockedEither(viewerId, row.user_id)) {
    return { status: 403, error: 'You cannot interact with this post.' };
  }
  if (row.group_id) {
    const myGroup = await groupForUser(viewerId);
    if (!myGroup || myGroup.id !== row.group_id) {
      return { status: 403, error: 'This post belongs to another departmental group.' };
    }
  }
  return { status: 200, row };
}

api.post(
  '/posts',
  requireAuth,
  uploader(upload.array('media', MAX_PHOTOS + 1)),
  wrap(async (req, res) => {
    const content = trimText(req.body.content ?? req.body.body ?? '');
    const result = await createPostRecord({
      userId: req.user.id,
      content,
      files: req.files || [],
    });
    if (result.error) return res.status(result.status).json({ error: result.error });
    return res.status(201).json({ post: result.post });
  })
);

api.get(
  '/posts/:id',
  requireAuth,
  wrap(async (req, res) => {
    const postId = Number(req.params.id);
    if (!Number.isInteger(postId)) return res.status(404).json({ error: 'That post no longer exists.' });
    const access = await loadPostForViewer(postId, req.user.id);
    if (access.error) return res.status(access.status).json({ error: access.error });
    const [post] = await hydratePosts([access.row]);
    return res.json({ post });
  })
);

api.delete(
  '/posts/:id',
  requireAuth,
  wrap(async (req, res) => {
    const postId = Number(req.params.id);
    const row = await one('SELECT * FROM posts WHERE id = $1', [postId]);
    if (!row) return res.status(404).json({ error: 'That post no longer exists.' });
    if (row.user_id !== req.user.id && !req.user.isOwner) {
      return res.status(403).json({ error: 'You can only delete your own posts.' });
    }
    const media = await q('SELECT url FROM post_media WHERE post_id = $1', [postId]);
    await q('DELETE FROM posts WHERE id = $1', [postId]);
    await Promise.all(media.rows.map((item) => removeUpload(item.url)));
    return res.json({ ok: true });
  })
);

api.post(
  '/posts/:id/like',
  requireAuth,
  wrap(async (req, res) => {
    const postId = Number(req.params.id);
    const access = await loadPostForViewer(postId, req.user.id);
    if (access.error) return res.status(access.status).json({ error: access.error });

    const existing = await one('SELECT 1 AS hit FROM post_likes WHERE post_id = $1 AND user_id = $2', [
      postId,
      req.user.id,
    ]);
    if (existing) {
      await q('DELETE FROM post_likes WHERE post_id = $1 AND user_id = $2', [postId, req.user.id]);
    } else {
      await q('INSERT INTO post_likes (post_id, user_id) VALUES ($1,$2) ON CONFLICT DO NOTHING', [
        postId,
        req.user.id,
      ]);
      await notify({
        userId: access.row.user_id,
        actorId: req.user.id,
        type: 'like',
        targetKey: `post:${postId}`,
        postId,
        groupId: access.row.group_id,
        body: trimText(access.row.body, 90),
      });
    }
    const count = await one('SELECT count(*)::int AS total FROM post_likes WHERE post_id = $1', [postId]);
    return res.json({ liked: !existing, likeCount: count.total });
  })
);

api.get(
  '/posts/:id/comments',
  requireAuth,
  wrap(async (req, res) => {
    const postId = Number(req.params.id);
    const access = await loadPostForViewer(postId, req.user.id);
    if (access.error) return res.status(access.status).json({ error: access.error });
    const rows = await q(
      `SELECT c.id, c.post_id, c.body, c.created_at, c.parent_id, c.user_id,
              u.full_name AS author_full_name, u.nickname AS author_nickname,
              u.avatar_url AS author_avatar_url, u.level AS author_level,
              u.department AS author_department, u.is_owner AS author_is_owner,
              u.last_seen_at AS author_last_seen_at, u.id AS author_id
       FROM comments c JOIN users u ON u.id = c.user_id
       WHERE c.post_id = $1 ORDER BY c.created_at ASC, c.id ASC`,
      [postId]
    );
    return res.json({ comments: rows.rows.map(mapComment) });
  })
);

api.post(
  '/posts/:id/comments',
  requireAuth,
  wrap(async (req, res) => {
    const postId = Number(req.params.id);
    const body = trimText(req.body?.body, 1000);
    if (!body) return res.status(400).json({ error: 'Write a comment first.' });
    const access = await loadPostForViewer(postId, req.user.id);
    if (access.error) return res.status(access.status).json({ error: access.error });

    let parentId = null;
    let parent = null;
    if (req.body?.parentId) {
      parentId = Number(req.body.parentId);
      if (!Number.isInteger(parentId)) return res.status(400).json({ error: 'Unknown comment to reply to.' });
      parent = await one('SELECT * FROM comments WHERE id = $1 AND post_id = $2', [parentId, postId]);
      if (!parent) return res.status(400).json({ error: 'Unknown comment to reply to.' });
    }

    const created = await one(
      `INSERT INTO comments (post_id, user_id, body, parent_id) VALUES ($1,$2,$3,$4)
       RETURNING id, post_id, body, created_at, parent_id, user_id`,
      [postId, req.user.id, body, parentId]
    );
    const author = await one(
      `SELECT u.full_name AS author_full_name, u.nickname AS author_nickname,
              u.avatar_url AS author_avatar_url, u.level AS author_level,
              u.department AS author_department, u.is_owner AS author_is_owner,
              u.last_seen_at AS author_last_seen_at, u.id AS author_id
       FROM users u WHERE u.id = $1`,
      [req.user.id]
    );

    if (parent) {
      await notify({
        userId: parent.user_id,
        actorId: req.user.id,
        type: 'reply',
        targetKey: `comment:${parentId}`,
        postId,
        groupId: access.row.group_id,
        body,
      });
    }
    await notify({
      userId: access.row.user_id,
      actorId: req.user.id,
      type: 'comment',
      targetKey: `post:${postId}`,
      postId,
      groupId: access.row.group_id,
      body,
    });

    const count = await one('SELECT count(*)::int AS total FROM comments WHERE post_id = $1', [postId]);
    return res.status(201).json({
      comment: mapComment({ ...created, ...author }),
      commentCount: count.total,
    });
  })
);

api.delete(
  '/comments/:id',
  requireAuth,
  wrap(async (req, res) => {
    const row = await one('SELECT * FROM comments WHERE id = $1', [Number(req.params.id)]);
    if (!row) return res.status(404).json({ error: 'That comment no longer exists.' });
    if (row.user_id !== req.user.id && !req.user.isOwner) {
      return res.status(403).json({ error: 'You can only delete your own comments.' });
    }
    await q('DELETE FROM comments WHERE id = $1', [row.id]);
    const count = await one('SELECT count(*)::int AS total FROM comments WHERE post_id = $1', [row.post_id]);
    return res.json({ ok: true, commentCount: count.total });
  })
);

/* ------------------------------- feed ------------------------------- */

function encodeCursor(row) {
  return Buffer.from(JSON.stringify({ t: new Date(row.created_at).toISOString(), id: row.id })).toString('base64url');
}

function decodeCursor(cursor) {
  if (!cursor) return null;
  try {
    const parsed = JSON.parse(Buffer.from(String(cursor), 'base64url').toString('utf8'));
    if (!parsed?.t || !parsed?.id) return null;
    return { t: parsed.t, id: Number(parsed.id) };
  } catch {
    return null;
  }
}

api.get(
  '/feed',
  requireAuth,
  wrap(async (req, res) => {
    const me = req.user.id;
    const limit = Math.min(Math.max(Number(req.query.limit) || 10, 1), 30);
    const cursor = decodeCursor(req.query.cursor);
    const author = String(req.query.author ?? '').trim().toLowerCase();
    const blocked = await q(
      `SELECT CASE WHEN blocker_id = $1 THEN blocked_id ELSE blocker_id END AS id
       FROM blocks WHERE blocker_id = $1 OR blocked_id = $1`,
      [me]
    );
    const blockedIds = blocked.rows.map((row) => row.id);

    const params = [me, blockedIds, cursor?.t ?? null, cursor?.id ?? null, author || null, limit + 1];
    const rows = await q(
      `${POST_SELECT}
       WHERE p.group_id IS NULL
         AND NOT (p.user_id = ANY($2::int[]))
         AND ($3::timestamptz IS NULL OR p.created_at < $3::timestamptz
              OR (p.created_at = $3::timestamptz AND p.id < $4::int))
         AND ($5::text IS NULL OR u.nickname_key = $5::text)
       ORDER BY p.created_at DESC, p.id DESC
       LIMIT $6`,
      params
    );

    let items = rows.rows;
    let nextCursor = null;
    if (items.length > limit) {
      items = items.slice(0, limit);
      nextCursor = encodeCursor(items[items.length - 1]);
    }
    return res.json({ items: await hydratePosts(items), nextCursor });
  })
);

/* ------------------------------- stories ------------------------------- */

const STORY_KINDS = new Set(['text', 'image', 'video']);

api.get(
  '/stories',
  requireAuth,
  wrap(async (req, res) => {
    const me = req.user.id;
    const blocked = await q(
      `SELECT CASE WHEN blocker_id = $1 THEN blocked_id ELSE blocker_id END AS id
       FROM blocks WHERE blocker_id = $1 OR blocked_id = $1`,
      [me]
    );
    const blockedIds = blocked.rows.map((row) => row.id);
    const rows = await q(
      `SELECT s.id, s.user_id, s.kind, s.text, s.media_url, s.video_url, s.background, s.created_at, s.expires_at,
              u.full_name, u.nickname, u.avatar_url, u.is_owner, u.last_seen_at,
              EXISTS (SELECT 1 FROM story_views v WHERE v.story_id = s.id AND v.user_id = $1) AS seen
       FROM stories s JOIN users u ON u.id = s.user_id
       WHERE s.expires_at > now() AND u.deleted_at IS NULL AND NOT (s.user_id = ANY($2::int[]))
       ORDER BY s.created_at DESC`,
      [me, blockedIds]
    );

    const groups = new Map();
    for (const row of rows.rows) {
      if (!groups.has(row.user_id)) {
        groups.set(row.user_id, {
          user: mapUser({
            id: row.user_id,
            full_name: row.full_name,
            nickname: row.nickname,
            avatar_url: row.avatar_url,
            is_owner: row.is_owner,
            last_seen_at: row.last_seen_at,
          }),
          isMine: row.user_id === me,
          stories: [],
        });
      }
      groups.get(row.user_id).stories.push({
        id: row.id,
        kind: row.kind,
        text: row.text,
        mediaUrl: row.media_url,
        videoUrl: row.video_url,
        background: row.background,
        createdAt: row.created_at,
        expiresAt: row.expires_at,
        seen: row.seen,
      });
    }

    const list = [...groups.values()].sort((a, b) => {
      if (a.isMine !== b.isMine) return a.isMine ? -1 : 1;
      return new Date(b.stories[0].createdAt) - new Date(a.stories[0].createdAt);
    });
    return res.json({ groups: list, backgrounds: STORY_BACKGROUNDS });
  })
);

api.post(
  '/stories',
  requireAuth,
  uploader(
    upload.fields([
      { name: 'media', maxCount: 1 },
      { name: 'image', maxCount: 1 },
      { name: 'video', maxCount: 1 },
    ])
  ),
  wrap(async (req, res) => {
    const files = Object.values(req.files || {}).flat();
    if (files.length > 1) {
      await Promise.all(files.map((file) => removeUpload(`/uploads/${file.filename}`)));
      return res.status(400).json({ error: 'A story can only contain one photo or one video.' });
    }
    const file = files[0] || null;
    const text = trimText(req.body.text, 600);
    const requestedKind = trimText(req.body.kind, 10);
    const background = STORY_BACKGROUNDS.includes(req.body.background)
      ? req.body.background
      : STORY_BACKGROUNDS[0];

    let saved = null;
    if (file) {
      saved = await saveUpload(file);
      if (!saved) return res.status(400).json({ error: 'That story file is not a supported photo or video.' });
    }

    let kind = requestedKind;
    if (!STORY_KINDS.has(kind)) {
      kind = saved ? saved.kind : 'text';
    }
    if (kind === 'text' && saved) {
      await removeUpload(saved.url);
      return res.status(400).json({ error: 'A text story cannot also contain media.' });
    }
    if (kind !== 'text' && !saved) {
      return res.status(400).json({ error: 'Choose a photo or video for this story.' });
    }
    if (kind === 'image' && saved.kind !== 'image') {
      await removeUpload(saved.url);
      return res.status(400).json({ error: 'That file is not an image.' });
    }
    if (kind === 'video' && saved.kind !== 'video') {
      await removeUpload(saved.url);
      return res.status(400).json({ error: 'That file is not a video.' });
    }
    if (kind === 'text' && !text) {
      return res.status(400).json({ error: 'Write something for your story.' });
    }

    const row = await one(
      `INSERT INTO stories (user_id, kind, text, media_url, video_url, background, expires_at)
       VALUES ($1,$2,$3,$4,$5,$6, now() + interval '24 hours')
       RETURNING id, kind, text, media_url, video_url, background, created_at, expires_at`,
      [
        req.user.id,
        kind,
        text,
        kind === 'image' ? saved.url : null,
        kind === 'video' ? saved.url : null,
        background,
      ]
    );

    return res.status(201).json({
      story: {
        id: row.id,
        kind: row.kind,
        text: row.text,
        mediaUrl: row.media_url,
        videoUrl: row.video_url,
        background: row.background,
        createdAt: row.created_at,
        expiresAt: row.expires_at,
        seen: false,
      },
    });
  })
);

api.post(
  '/stories/:id/seen',
  requireAuth,
  wrap(async (req, res) => {
    const id = Number(req.params.id);
    const story = await one('SELECT id FROM stories WHERE id = $1 AND expires_at > now()', [id]);
    if (!story) return res.status(404).json({ error: 'That story has expired.' });
    await q('INSERT INTO story_views (story_id, user_id) VALUES ($1,$2) ON CONFLICT DO NOTHING', [
      id,
      req.user.id,
    ]);
    return res.json({ ok: true });
  })
);

api.delete(
  '/stories/:id',
  requireAuth,
  wrap(async (req, res) => {
    const id = Number(req.params.id);
    const story = await one('SELECT * FROM stories WHERE id = $1', [id]);
    if (!story) return res.status(404).json({ error: 'That story has expired.' });
    if (story.user_id !== req.user.id && !req.user.isOwner) {
      return res.status(403).json({ error: 'You can only delete your own stories.' });
    }
    await q('DELETE FROM stories WHERE id = $1', [id]);
    await removeUpload(story.media_url);
    await removeUpload(story.video_url);
    return res.json({ ok: true });
  })
);

/* ------------------------------- map ------------------------------- */

api.get('/landmarks', requireAuth, (req, res) => {
  res.json({ landmarks: LANDMARKS, categories: LANDMARK_CATEGORIES });
});
