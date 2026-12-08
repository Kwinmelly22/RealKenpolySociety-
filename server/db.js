import { PGlite } from '@electric-sql/pglite';
import fs from 'node:fs';
import path from 'node:path';

const DATA_DIR = process.env.PGLITE_DIR || process.env.DATA_DIR || path.join(process.cwd(), 'data');
fs.mkdirSync(DATA_DIR, { recursive: true });

export const OWNER_BIO = '👑 Owner of Real Kenpoly Society';

export const db = new PGlite(DATA_DIR);

const SCHEMA = `
CREATE TABLE IF NOT EXISTS users (
  id SERIAL PRIMARY KEY,
  full_name TEXT NOT NULL,
  nickname TEXT NOT NULL,
  nickname_key TEXT NOT NULL UNIQUE,
  department TEXT NOT NULL,
  level TEXT NOT NULL,
  pin_hash TEXT NOT NULL,
  avatar_url TEXT,
  bio TEXT NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS sessions (
  id SERIAL PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  token_hash TEXT NOT NULL UNIQUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  expires_at TIMESTAMPTZ NOT NULL
);
CREATE INDEX IF NOT EXISTS sessions_user_idx ON sessions (user_id);

CREATE TABLE IF NOT EXISTS posts (
  id SERIAL PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  body TEXT NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS posts_created_idx ON posts (created_at DESC);

CREATE TABLE IF NOT EXISTS post_media (
  id SERIAL PRIMARY KEY,
  post_id INTEGER NOT NULL REFERENCES posts(id) ON DELETE CASCADE,
  kind TEXT NOT NULL,
  url TEXT NOT NULL,
  position INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS post_media_post_idx ON post_media (post_id);

CREATE TABLE IF NOT EXISTS post_likes (
  post_id INTEGER NOT NULL REFERENCES posts(id) ON DELETE CASCADE,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (post_id, user_id)
);

CREATE TABLE IF NOT EXISTS comments (
  id SERIAL PRIMARY KEY,
  post_id INTEGER NOT NULL REFERENCES posts(id) ON DELETE CASCADE,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  body TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS comments_post_idx ON comments (post_id);

CREATE TABLE IF NOT EXISTS stories (
  id SERIAL PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  kind TEXT NOT NULL,
  text TEXT NOT NULL DEFAULT '',
  media_url TEXT,
  background TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  expires_at TIMESTAMPTZ NOT NULL
);
CREATE INDEX IF NOT EXISTS stories_user_idx ON stories (user_id);

CREATE TABLE IF NOT EXISTS story_views (
  story_id INTEGER NOT NULL REFERENCES stories(id) ON DELETE CASCADE,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (story_id, user_id)
);
`;

// Phase 2 additions. Every statement is idempotent so existing accounts and
// records from Phase 1 are preserved while the schema grows.
const PHASE2 = `
ALTER TABLE users ADD COLUMN IF NOT EXISTS theme TEXT NOT NULL DEFAULT 'light';
ALTER TABLE users ADD COLUMN IF NOT EXISTS is_owner BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE users ADD COLUMN IF NOT EXISTS last_seen_at TIMESTAMPTZ;
ALTER TABLE users ADD COLUMN IF NOT EXISTS deleted_at TIMESTAMPTZ;
ALTER TABLE posts ADD COLUMN IF NOT EXISTS group_id INTEGER;
ALTER TABLE comments ADD COLUMN IF NOT EXISTS parent_id INTEGER REFERENCES comments(id) ON DELETE CASCADE;
ALTER TABLE stories ADD COLUMN IF NOT EXISTS video_url TEXT;

CREATE TABLE IF NOT EXISTS follows (
  follower_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  followee_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (follower_id, followee_id)
);
CREATE INDEX IF NOT EXISTS follows_followee_idx ON follows (followee_id);

CREATE TABLE IF NOT EXISTS blocks (
  blocker_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  blocked_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (blocker_id, blocked_id)
);

CREATE TABLE IF NOT EXISTS conversations (
  id SERIAL PRIMARY KEY,
  user_a INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  user_b INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  last_message_at TIMESTAMPTZ,
  UNIQUE (user_a, user_b)
);

CREATE TABLE IF NOT EXISTS conversation_members (
  conversation_id INTEGER NOT NULL REFERENCES conversations(id) ON DELETE CASCADE,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  last_read_at TIMESTAMPTZ,
  deleted_at TIMESTAMPTZ,
  PRIMARY KEY (conversation_id, user_id)
);
CREATE INDEX IF NOT EXISTS conversation_members_user_idx ON conversation_members (user_id);

CREATE TABLE IF NOT EXISTS messages (
  id SERIAL PRIMARY KEY,
  conversation_id INTEGER NOT NULL REFERENCES conversations(id) ON DELETE CASCADE,
  sender_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  body TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS messages_conversation_idx ON messages (conversation_id, id);

CREATE TABLE IF NOT EXISTS notifications (
  id SERIAL PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  actor_id INTEGER REFERENCES users(id) ON DELETE CASCADE,
  type TEXT NOT NULL,
  target_key TEXT NOT NULL,
  post_id INTEGER,
  conversation_id INTEGER,
  group_id INTEGER,
  body TEXT NOT NULL DEFAULT '',
  read_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS notifications_unique_idx ON notifications (user_id, type, target_key);
CREATE INDEX IF NOT EXISTS notifications_user_idx ON notifications (user_id, created_at DESC);

CREATE TABLE IF NOT EXISTS dept_groups (
  id SERIAL PRIMARY KEY,
  department TEXT NOT NULL,
  level TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (department, level)
);

CREATE TABLE IF NOT EXISTS group_members (
  user_id INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  group_id INTEGER NOT NULL REFERENCES dept_groups(id) ON DELETE CASCADE,
  joined_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS group_members_group_idx ON group_members (group_id);

CREATE TABLE IF NOT EXISTS group_announcements (
  id SERIAL PRIMARY KEY,
  group_id INTEGER NOT NULL REFERENCES dept_groups(id) ON DELETE CASCADE,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  body TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS group_announcements_group_idx ON group_announcements (group_id, created_at DESC);
`;

// Phase 3 additions. Idempotent, additive only: no Phase 1/2 table, column or
// row is dropped, so existing accounts, posts, messages and groups survive.
const PHASE3 = `
ALTER TABLE posts ADD COLUMN IF NOT EXISTS share_token TEXT;
CREATE UNIQUE INDEX IF NOT EXISTS posts_share_token_idx ON posts (share_token);

ALTER TABLE post_media ADD COLUMN IF NOT EXISTS poster_url TEXT;
ALTER TABLE stories ADD COLUMN IF NOT EXISTS poster_url TEXT;

CREATE TABLE IF NOT EXISTS post_shares (
  id SERIAL PRIMARY KEY,
  post_id INTEGER NOT NULL REFERENCES posts(id) ON DELETE CASCADE,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  channel TEXT NOT NULL DEFAULT 'link',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS post_shares_once_idx ON post_shares (post_id, user_id, channel);

CREATE TABLE IF NOT EXISTS post_views (
  post_id INTEGER NOT NULL REFERENCES posts(id) ON DELETE CASCADE,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  seen_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (post_id, user_id)
);
CREATE INDEX IF NOT EXISTS post_views_user_idx ON post_views (user_id, seen_at DESC);

CREATE TABLE IF NOT EXISTS explore_items (
  id SERIAL PRIMARY KEY,
  kind TEXT NOT NULL,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  title TEXT NOT NULL DEFAULT '',
  body TEXT NOT NULL DEFAULT '',
  venue TEXT,
  event_at TIMESTAMPTZ,
  price TEXT,
  contact TEXT,
  image_url TEXT,
  anonymous BOOLEAN NOT NULL DEFAULT false,
  official BOOLEAN NOT NULL DEFAULT false,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS explore_items_kind_idx ON explore_items (kind, created_at DESC);

CREATE TABLE IF NOT EXISTS landmarks (
  id SERIAL PRIMARY KEY,
  name TEXT NOT NULL,
  category TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  lat DOUBLE PRECISION NOT NULL,
  lng DOUBLE PRECISION NOT NULL,
  slug TEXT
);

ALTER TABLE landmarks ADD COLUMN IF NOT EXISTS verified BOOLEAN NOT NULL DEFAULT true;
ALTER TABLE landmarks ADD COLUMN IF NOT EXISTS created_by INTEGER;
ALTER TABLE landmarks ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ NOT NULL DEFAULT now();
`;

let ready = null;

async function migrate() {
  await db.exec(SCHEMA);
  await db.exec(PHASE2);
  await db.exec(PHASE3);

  // Resolve the platform owner once, without disturbing other accounts.
  const ownerNickname = (process.env.OWNER_NICKNAME || '').trim().toLowerCase();
  if (ownerNickname) {
    await db.query('UPDATE users SET is_owner = false WHERE is_owner = true AND nickname_key <> $1', [ownerNickname]);
    await db.query('UPDATE users SET is_owner = true WHERE nickname_key = $1', [ownerNickname]);
  } else {
    const existing = await db.query('SELECT id FROM users WHERE is_owner = true LIMIT 1');
    if (!existing.rows.length) {
      const oldest = await db.query(
        'SELECT id FROM users WHERE deleted_at IS NULL ORDER BY id ASC LIMIT 1'
      );
      if (oldest.rows.length) {
        await db.query('UPDATE users SET is_owner = true WHERE id = $1', [oldest.rows[0].id]);
      }
    }
  }
  await db.query(
    `UPDATE users SET bio = $1 WHERE is_owner = true AND (bio IS NULL OR bio = '' OR bio NOT LIKE '👑%')`,
    [OWNER_BIO]
  );

  // Backfill departmental groups for every existing student.
  await db.query(
    `INSERT INTO dept_groups (department, level)
     SELECT DISTINCT department, level FROM users WHERE deleted_at IS NULL
     ON CONFLICT (department, level) DO NOTHING`
  );
  await db.query(
    `INSERT INTO group_members (user_id, group_id)
     SELECT u.id, g.id FROM users u
     JOIN dept_groups g ON g.department = u.department AND g.level = u.level
     WHERE u.deleted_at IS NULL
       AND NOT EXISTS (SELECT 1 FROM group_members m WHERE m.user_id = u.id)
     ON CONFLICT (user_id) DO NOTHING`
  );

  // Every existing post gets a permanent, unique share token (backfill once).
  await db.query(
    `UPDATE posts SET share_token = substr(md5(random()::text || id::text || clock_timestamp()::text), 1, 14)
     WHERE share_token IS NULL`
  );
  await db.query(
    `CREATE UNIQUE INDEX IF NOT EXISTS posts_share_token_idx ON posts (share_token)`
  );

  // Housekeeping for expired stories and sessions.
  await db.query('DELETE FROM stories WHERE expires_at <= now()');
  await db.query('DELETE FROM sessions WHERE expires_at <= now()');
}

export function initDb() {
  if (!ready) ready = migrate();
  return ready;
}

export async function q(text, params = []) {
  await initDb();
  return db.query(text, params);
}

export async function one(text, params = []) {
  const result = await q(text, params);
  return result.rows[0] || null;
}

export async function closeDb() {
  await db.close();
}
