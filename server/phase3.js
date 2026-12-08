import { Router } from 'express';
import { q, one } from './db.js';
import {
  POST_SELECT,
  hydratePosts,
  mapUser,
  requireAuth,
  groupForUser,
  isBlockedEither,
  notify,
  trimText,
} from './core.js';
import { LANDMARKS } from './data.js';
import { rankedFeed, markSeen } from './rank.js';

export const phase3 = Router();

const wrap = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);

/* Bori town, Khana LGA, Rivers State. The Kira campus is deliberately excluded. */
export const BORI = {
  center: { lat: 4.6768, lng: 7.3653 },
  zoom: 14,
  minZoom: 12,
  maxZoom: 18,
  bbox: { minLat: 4.605, maxLat: 4.745, minLng: 7.295, maxLng: 7.435 },
  attribution: '&copy; OpenStreetMap contributors',
  provider: 'OpenStreetMap',
};

const inBori = (lat, lng) =>
  Number.isFinite(lat) &&
  Number.isFinite(lng) &&
  lat >= BORI.bbox.minLat &&
  lat <= BORI.bbox.maxLat &&
  lng >= BORI.bbox.minLng &&
  lng <= BORI.bbox.maxLng;

function origin(req) {
  const configured = process.env.PUBLIC_ORIGIN;
  if (configured) return configured.replace(/\/$/, '');
  const proto = req.headers['x-forwarded-proto'] || req.protocol || 'https';
  return `${proto}://${req.get('host')}`;
}

/** Load one post only if this viewer is actually allowed to read it. */
async function readablePost(viewerId, where, params) {
  const row = await one(
    `${POST_SELECT} WHERE ${where}`,
    [viewerId, ...params]
  );
  if (!row) return { status: 404, error: 'That post is no longer available.' };

  if (row.group_id) {
    // Departmental group posts stay inside their own group.
    const group = await groupForUser(viewerId);
    if (!group || group.id !== row.group_id) {
      return { status: 403, error: 'This post is only visible inside its departmental group.' };
    }
  } else if (row.user_id !== viewerId && (await isBlockedEither(viewerId, row.user_id))) {
    return { status: 403, error: 'This post is not available to you.' };
  }
  return { row };
}

function shareUrlFor(req, token) {
  return `${origin(req)}/p/${token}`;
}

async function ensureShareToken(postId, existing) {
  if (existing) return existing;
  const row = await one(
    `UPDATE posts
     SET share_token = substr(md5(random()::text || id::text || clock_timestamp()::text), 1, 14)
     WHERE id = $1 AND share_token IS NULL
     RETURNING share_token`,
    [postId]
  );
  if (row?.share_token) return row.share_token;
  const again = await one('SELECT share_token FROM posts WHERE id = $1', [postId]);
  return again?.share_token || null;
}

async function conversationBetween(a, b) {
  const [x, y] = a < b ? [a, b] : [b, a];
  let row = await one('SELECT id FROM conversations WHERE user_a = $1 AND user_b = $2', [x, y]);
  if (!row) {
    row = await one(
      'INSERT INTO conversations (user_a, user_b) VALUES ($1,$2) RETURNING id',
      [x, y]
    );
  }
  for (const userId of [a, b]) {
    await q(
      `INSERT INTO conversation_members (conversation_id, user_id) VALUES ($1,$2)
       ON CONFLICT (conversation_id, user_id) DO UPDATE SET deleted_at = NULL`,
      [row.id, userId]
    );
  }
  return row.id;
}

/* ------------------------------- feed ---------------------------------- */

phase3.get(
  '/feed',
  requireAuth,
  wrap(async (req, res) => {
    const limit = Math.min(Math.max(Number(req.query.limit) || 10, 1), 30);
    const offset = Math.max(Number(req.query.cursor) || 0, 0);
    const result = await rankedFeed(req.user.id, { limit, offset });
    res.json(result);
  })
);

phase3.post(
  '/posts/seen',
  requireAuth,
  wrap(async (req, res) => {
    const ids = Array.isArray(req.body?.postIds) ? req.body.postIds : [];
    const marked = await markSeen(req.user.id, ids);
    res.json({ marked });
  })
);

/* ------------------------------ sharing -------------------------------- */

phase3.get(
  '/posts/token/:token',
  requireAuth,
  wrap(async (req, res) => {
    const found = await readablePost(req.user.id, 'p.share_token = $2', [
      String(req.params.token),
    ]);
    if (!found.row) return res.status(found.status).json({ error: found.error });
    const [post] = await hydratePosts([found.row]);
    const token = await ensureShareToken(post.id, found.row.share_token);
    res.json({ post: { ...post, shareToken: token }, shareUrl: shareUrlFor(req, token) });
  })
);

phase3.post(
  '/posts/:id/share',
  requireAuth,
  wrap(async (req, res) => {
    const postId = Number(req.params.id);
    if (!Number.isInteger(postId)) return res.status(400).json({ error: 'Unknown post.' });

    const channel = ['native', 'link', 'message'].includes(req.body?.channel)
      ? req.body.channel
      : 'link';

    const found = await readablePost(req.user.id, 'p.id = $2', [postId]);
    if (!found.row) return res.status(found.status).json({ error: found.error });

    const token = await ensureShareToken(postId, found.row.share_token);
    if (!token) return res.status(500).json({ error: 'Could not create a link for this post.' });

    let messageTarget = null;
    if (channel === 'message') {
      const nickname = String(req.body?.nickname || '').trim().toLowerCase();
      const target = nickname
        ? await one('SELECT * FROM users WHERE nickname_key = $1 AND deleted_at IS NULL', [nickname])
        : null;
      if (!target) return res.status(404).json({ error: 'That student could not be found.' });
      if (target.id === req.user.id) {
        return res.status(400).json({ error: 'Choose another student to send this post to.' });
      }
      if (await isBlockedEither(req.user.id, target.id)) {
        return res.status(403).json({ error: 'You cannot message this student.' });
      }
      messageTarget = target;
    }

    // A genuine share is counted once per student, per channel.
    await q(
      `INSERT INTO post_shares (post_id, user_id, channel) VALUES ($1,$2,$3)
       ON CONFLICT (post_id, user_id, channel) DO NOTHING`,
      [postId, req.user.id, channel]
    );
    const countRow = await one(
      'SELECT count(*)::int AS total FROM post_shares WHERE post_id = $1',
      [postId]
    );

    const shareUrl = shareUrlFor(req, token);

    if (messageTarget) {
      const conversationId = await conversationBetween(req.user.id, messageTarget.id);
      const body = `📎 Shared a post by ${found.row.author_full_name || 'a student'}: ${shareUrl}`;
      const inserted = await one(
        'INSERT INTO messages (conversation_id, sender_id, body) VALUES ($1,$2,$3) RETURNING id, created_at',
        [conversationId, req.user.id, body]
      );
      await q('UPDATE conversations SET last_message_at = now() WHERE id = $1', [conversationId]);
      await q(
        `UPDATE conversation_members SET deleted_at = NULL WHERE conversation_id = $1`,
        [conversationId]
      );
      await notify({
        userId: messageTarget.id,
        actorId: req.user.id,
        type: 'message',
        targetKey: `conversation:${conversationId}`,
        conversationId,
        body: 'sent you a post',
      });
      return res.json({
        shared: true,
        channel,
        shareUrl,
        shareCount: countRow?.total ?? 0,
        message: `Post sent to ${messageTarget.full_name}.`,
        conversationId,
        messageId: inserted?.id || null,
      });
    }

    res.json({
      shared: true,
      channel,
      shareUrl,
      shareCount: countRow?.total ?? 0,
      message:
        channel === 'link' ? 'Link copied to your clipboard.' : 'Share counted for this post.',
    });
  })
);

/* --------------------------- explore sections -------------------------- */

const EXPLORE_KINDS = {
  'school-update': { anonymous: false, officialOnly: true },
  event: { anonymous: false, officialOnly: false },
  marketplace: { anonymous: false, officialOnly: false },
  'real-gist': { anonymous: false, officialOnly: false },
  crush: { anonymous: true, officialOnly: false },
};

function mapExploreItem(row) {
  const anonymous = Boolean(row.anonymous);
  return {
    id: row.id,
    kind: row.kind,
    title: row.title,
    body: row.body,
    venue: row.venue || '',
    eventAt: row.event_at || null,
    price: row.price || '',
    contact: row.contact || '',
    imageUrl: row.image_url || null,
    anonymous,
    official: Boolean(row.official),
    createdAt: row.created_at,
    mine: Boolean(row.mine),
    author: anonymous
      ? { fullName: 'Anonymous student', nickname: 'anonymous', avatarUrl: null, anonymous: true }
      : {
          id: row.user_id,
          fullName: row.full_name,
          nickname: row.nickname,
          avatarUrl: row.avatar_url,
          department: row.department,
          level: row.level,
          isOwner: Boolean(row.is_owner),
        },
  };
}

phase3.get(
  '/explore/items',
  requireAuth,
  wrap(async (req, res) => {
    const kind = String(req.query.kind || '');
    if (!EXPLORE_KINDS[kind]) return res.status(400).json({ error: 'Unknown section.' });
    const limit = Math.min(Math.max(Number(req.query.limit) || 20, 1), 50);
    const rows = await q(
      `SELECT e.*, u.full_name, u.nickname, u.avatar_url, u.department, u.level, u.is_owner,
              (e.user_id = $1) AS mine
       FROM explore_items e JOIN users u ON u.id = e.user_id
       WHERE e.kind = $2 AND u.deleted_at IS NULL
       ORDER BY e.created_at DESC
       LIMIT $3`,
      [req.user.id, kind, limit]
    );
    res.json({ kind, items: rows.rows.map(mapExploreItem) });
  })
);

phase3.post(
  '/explore/items',
  requireAuth,
  wrap(async (req, res) => {
    const kind = String(req.body?.kind || '');
    const rules = EXPLORE_KINDS[kind];
    if (!rules) return res.status(400).json({ error: 'Unknown section.' });
    if (rules.officialOnly && !req.user.isOwner) {
      return res.status(403).json({ error: 'Only the platform owner can post school updates.' });
    }

    const title = trimText(req.body?.title, 120);
    const body = trimText(req.body?.body, 2000);
    if (!title && !body) return res.status(400).json({ error: 'Add a title or a message first.' });
    if (kind === 'marketplace' && !title) {
      return res.status(400).json({ error: 'Give your item a name.' });
    }
    if (kind === 'event' && !title) {
      return res.status(400).json({ error: 'Give your event a name.' });
    }

    let eventAt = null;
    if (kind === 'event' && req.body?.eventAt) {
      const parsed = new Date(req.body.eventAt);
      if (!Number.isNaN(parsed.getTime())) eventAt = parsed.toISOString();
    }

    const anonymous = rules.anonymous;
    const row = await one(
      `INSERT INTO explore_items
         (kind, user_id, title, body, venue, event_at, price, contact, anonymous, official)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)
       RETURNING id`,
      [
        kind,
        req.user.id,
        title,
        body,
        trimText(req.body?.venue, 120) || null,
        eventAt,
        trimText(req.body?.price, 40) || null,
        trimText(req.body?.contact, 80) || null,
        anonymous,
        Boolean(req.user.isOwner),
      ]
    );

    const saved = await one(
      `SELECT e.*, u.full_name, u.nickname, u.avatar_url, u.department, u.level, u.is_owner,
              (e.user_id = $2) AS mine
       FROM explore_items e JOIN users u ON u.id = e.user_id WHERE e.id = $1`,
      [row.id, req.user.id]
    );
    res.status(201).json({ item: mapExploreItem(saved) });
  })
);

phase3.delete(
  '/explore/items/:id',
  requireAuth,
  wrap(async (req, res) => {
    const id = Number(req.params.id);
    const row = await one('SELECT user_id FROM explore_items WHERE id = $1', [id]);
    if (!row) return res.status(404).json({ error: 'That item no longer exists.' });
    if (row.user_id !== req.user.id && !req.user.isOwner) {
      return res.status(403).json({ error: 'You can only remove your own posts.' });
    }
    await q('DELETE FROM explore_items WHERE id = $1', [id]);
    res.json({ deleted: true });
  })
);

/* ------------------------------- map ----------------------------------- */

phase3.get(
  '/map/config',
  wrap(async (_req, res) => {
    res.json({
      center: BORI.center,
      zoom: BORI.zoom,
      minZoom: BORI.minZoom,
      maxZoom: BORI.maxZoom,
      bbox: BORI.bbox,
      attribution: BORI.attribution,
      provider: BORI.provider,
    });
  })
);

async function seedLandmarks() {
  const existing = await one('SELECT count(*)::int AS total FROM landmarks');
  if ((existing?.total || 0) > 0) return;
  for (const item of LANDMARKS) {
    if (!inBori(item.lat, item.lng)) continue;
    await q(
      `INSERT INTO landmarks (name, category, description, lat, lng, verified)
       VALUES ($1,$2,$3,$4,$5,true)`,
      [item.name, item.category, item.description || '', item.lat, item.lng]
    );
  }
}

phase3.get(
  '/landmarks',
  wrap(async (_req, res) => {
    await seedLandmarks();
    const rows = await q(
      'SELECT id, name, category, description, lat, lng, verified FROM landmarks ORDER BY category ASC, name ASC'
    );
    res.json({ landmarks: rows.rows, bounds: BORI });
  })
);

phase3.post(
  '/landmarks',
  requireAuth,
  wrap(async (req, res) => {
    if (!req.user.isOwner) return res.status(403).json({ error: 'Owner access only.' });
    const name = trimText(req.body?.name, 120);
    const category = trimText(req.body?.category, 40) || 'landmark';
    const lat = Number(req.body?.lat);
    const lng = Number(req.body?.lng);
    if (!name) return res.status(400).json({ error: 'A location needs a name.' });
    if (!inBori(lat, lng)) {
      return res.status(400).json({ error: 'Coordinates must be inside Bori town.' });
    }
    const row = await one(
      `INSERT INTO landmarks (name, category, description, lat, lng, verified, created_by)
       VALUES ($1,$2,$3,$4,$5,true,$6)
       RETURNING id, name, category, description, lat, lng, verified`,
      [name, category, trimText(req.body?.description, 400), lat, lng, req.user.id]
    );
    res.status(201).json({ landmark: row });
  })
);

phase3.patch(
  '/landmarks/:id',
  requireAuth,
  wrap(async (req, res) => {
    if (!req.user.isOwner) return res.status(403).json({ error: 'Owner access only.' });
    const id = Number(req.params.id);
    const current = await one('SELECT * FROM landmarks WHERE id = $1', [id]);
    if (!current) return res.status(404).json({ error: 'That location no longer exists.' });

    const name = req.body?.name !== undefined ? trimText(req.body.name, 120) : current.name;
    const category =
      req.body?.category !== undefined ? trimText(req.body.category, 40) : current.category;
    const description =
      req.body?.description !== undefined
        ? trimText(req.body.description, 400)
        : current.description;
    const lat = req.body?.lat !== undefined ? Number(req.body.lat) : current.lat;
    const lng = req.body?.lng !== undefined ? Number(req.body.lng) : current.lng;
    if (!name) return res.status(400).json({ error: 'A location needs a name.' });
    if (!inBori(lat, lng)) {
      return res.status(400).json({ error: 'Coordinates must be inside Bori town.' });
    }

    const row = await one(
      `UPDATE landmarks
       SET name = $2, category = $3, description = $4, lat = $5, lng = $6, updated_at = now()
       WHERE id = $1
       RETURNING id, name, category, description, lat, lng, verified`,
      [id, name, category, description, lat, lng]
    );
    res.json({ landmark: row });
  })
);

phase3.delete(
  '/landmarks/:id',
  requireAuth,
  wrap(async (req, res) => {
    if (!req.user.isOwner) return res.status(403).json({ error: 'Owner access only.' });
    const id = Number(req.params.id);
    const row = await one('DELETE FROM landmarks WHERE id = $1 RETURNING id', [id]);
    if (!row) return res.status(404).json({ error: 'That location no longer exists.' });
    res.json({ deleted: true });
  })
);

/* --------------------- share target search for the menu ----------------- */

phase3.get(
  '/share/people',
  requireAuth,
  wrap(async (req, res) => {
    const term = String(req.query.q || '').trim().toLowerCase();
    if (term.length < 2) return res.json({ people: [] });
    const rows = await q(
      `SELECT id, full_name, nickname, avatar_url, department, level, last_seen_at
       FROM users
       WHERE deleted_at IS NULL AND id <> $1
         AND (lower(full_name) LIKE $2 OR nickname_key LIKE $2)
       ORDER BY full_name ASC
       LIMIT 8`,
      [req.user.id, `%${term}%`]
    );
    const blocked = await q(
      `SELECT CASE WHEN blocker_id = $1 THEN blocked_id ELSE blocker_id END AS id
       FROM blocks WHERE blocker_id = $1 OR blocked_id = $1`,
      [req.user.id]
    );
    const blockedIds = new Set(blocked.rows.map((row) => row.id));
    res.json({
      people: rows.rows
        .filter((row) => !blockedIds.has(row.id))
        .map((row) => ({
          id: row.id,
          fullName: row.full_name,
          nickname: row.nickname,
          avatarUrl: row.avatar_url,
          department: row.department,
          level: row.level,
        })),
    });
  })
);

export { mapUser };
