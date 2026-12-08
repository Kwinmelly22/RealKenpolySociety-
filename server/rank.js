import { q, one } from './db.js';
import { POST_SELECT, hydratePosts } from './core.js';

/**
 * Real Kenpoly Society recommendation engine.
 *
 * Signals, all derived from genuine rows in the database:
 *  - freshness of the post
 *  - follow relationship between viewer and author
 *  - shared department / academic level
 *  - interests: departments of authors the viewer actually liked or commented on
 *  - real engagement (likes, comments, shares) weighted by age
 *  - posts the viewer has already seen are pushed far down, never hidden silently
 *  - the verified platform owner gets extra distribution opportunities, never
 *    invented engagement
 *  - per-author diversity cap so a few loud accounts cannot fill a page
 *
 * Nothing here creates likes, comments, shares or views.
 */

const CANDIDATE_DAYS = 45;
const HALF_LIFE_HOURS = 20;
const MAX_PER_AUTHOR_PER_PAGE = 2;

function ageHours(createdAt) {
  return Math.max(0, (Date.now() - new Date(createdAt).getTime()) / 3600000);
}

/** Viewer's department interests, built only from real engagement. */
async function interestProfile(viewerId) {
  const rows = await q(
    `SELECT u.department AS department,
            count(*)::int AS weight
     FROM (
       SELECT p.user_id FROM post_likes l JOIN posts p ON p.id = l.post_id WHERE l.user_id = $1
       UNION ALL
       SELECT p.user_id FROM comments c JOIN posts p ON p.id = c.post_id WHERE c.user_id = $1
     ) engaged
     JOIN users u ON u.id = engaged.user_id
     WHERE u.deleted_at IS NULL
     GROUP BY u.department
     ORDER BY weight DESC
     LIMIT 12`,
    [viewerId]
  );
  const profile = new Map();
  let max = 0;
  for (const row of rows.rows) {
    if (row.department === '') continue;
    profile.set(row.department, row.weight);
    if (row.weight > max) max = row.weight;
  }
  if (max > 0) for (const [key, value] of profile) profile.set(key, value / max);
  return profile;
}

export async function rankedFeed(viewerId, { limit = 10, offset = 0 } = {}) {
  const me = await one(
    'SELECT id, department, level, is_owner FROM users WHERE id = $1',
    [viewerId]
  );

  const blocked = await q(
    `SELECT CASE WHEN blocker_id = $1 THEN blocked_id ELSE blocker_id END AS id
     FROM blocks WHERE blocker_id = $1 OR blocked_id = $1`,
    [viewerId]
  );
  const blockedIds = blocked.rows.map((row) => row.id);

  const [candidates, following, interests, seen] = await Promise.all([
    q(
      `${POST_SELECT}
       WHERE p.group_id IS NULL
         AND NOT (p.user_id = ANY($2::int[]))
         AND u.deleted_at IS NULL
         AND p.created_at > now() - ($3 || ' days')::interval
       ORDER BY p.created_at DESC, p.id DESC
       LIMIT 400`,
      [viewerId, blockedIds, String(CANDIDATE_DAYS)]
    ),
    q('SELECT followee_id FROM follows WHERE follower_id = $1', [viewerId]),
    interestProfile(viewerId),
    q('SELECT post_id FROM post_views WHERE user_id = $1', [viewerId]),
  ]);

  const followingIds = new Set(following.rows.map((row) => row.followee_id));
  const seenIds = new Set(seen.rows.map((row) => row.post_id));

  const scored = candidates.rows.map((row) => {
    const hours = ageHours(row.created_at);
    const freshness = Math.pow(0.5, hours / HALF_LIFE_HOURS);

    let affinity = 0;
    if (followingIds.has(row.user_id)) affinity += 0.9;
    if (row.author_department && me?.department && row.author_department === me.department) affinity += 0.55;
    if (row.author_level && me?.level && row.author_level === me.level) affinity += 0.2;

    const interest = interests.get(row.author_department || '') || 0;

    const engagementRaw =
      (row.like_count || 0) + 2 * (row.comment_count || 0) + 3 * (row.share_count || 0);
    const engagement = Math.log1p(engagementRaw) * 0.45 * (0.35 + 0.65 * freshness);

    const seenPenalty = seenIds.has(row.id) ? 0.12 : 1;
    // Owner priority: more recommendation opportunities, not fake engagement.
    const ownerBoost = row.author_is_owner ? 1.8 : 1;

    const score =
      (0.6 + 1.5 * freshness + affinity + 0.8 * interest + engagement) * seenPenalty * ownerBoost;

    return { row, score, seen: seenIds.has(row.id), official: Boolean(row.author_is_owner) };
  });

  scored.sort((a, b) => b.score - a.score || b.row.id - a.row.id);

  // Diversity: interleave authors so one account cannot dominate the page.
  const perAuthor = new Map();
  const ordered = [];
  const deferred = [];
  for (const item of scored) {
    const used = perAuthor.get(item.row.user_id) || 0;
    if (used >= MAX_PER_AUTHOR_PER_PAGE) {
      deferred.push(item);
      continue;
    }
    perAuthor.set(item.row.user_id, used + 1);
    ordered.push(item);
  }
  const finalList = [...ordered, ...deferred];

  const page = finalList.slice(offset, offset + limit);
  const posts = await hydratePosts(page.map((item) => item.row));
  const metaById = new Map(page.map((item) => [item.row.id, item]));

  const items = posts.map((post) => {
    const meta = metaById.get(post.id);
    return { ...post, official: Boolean(meta?.official), seen: Boolean(meta?.seen) };
  });

  return {
    items,
    nextCursor: offset + limit < finalList.length ? String(offset + limit) : null,
    ranking: {
      signals: ['freshness', 'follows', 'department', 'interests', 'engagement', 'seen', 'owner-priority', 'diversity'],
      ownerPriority: Boolean(me?.is_owner) === false,
    },
  };
}

/** Mark posts as seen so the same content is not pushed at the student again. */
export async function markSeen(viewerId, postIds) {
  const ids = [...new Set(postIds.map(Number).filter(Number.isInteger))].slice(0, 50);
  if (!ids.length) return 0;
  const existing = await q('SELECT id FROM posts WHERE id = ANY($1::int[])', [ids]);
  const valid = existing.rows.map((row) => row.id);
  for (const id of valid) {
    await q(
      'INSERT INTO post_views (post_id, user_id) VALUES ($1,$2) ON CONFLICT (post_id, user_id) DO UPDATE SET seen_at = now()',
      [id, viewerId]
    );
  }
  return valid.length;
}
