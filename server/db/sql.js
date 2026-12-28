// SQL database (SQLite) - relational data: users, posts, likes, follows.
// Uses the SQLite built into Node.js itself (node:sqlite), so there is nothing
// native to download or compile.
import { DatabaseSync } from 'node:sqlite';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

export const DATA_DIR = process.env.DATA_DIR || path.join(__dirname, '..', 'data');
fs.mkdirSync(DATA_DIR, { recursive: true });

const db = new DatabaseSync(path.join(DATA_DIR, 'vynora.sqlite'));
db.exec('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON;');

db.exec(`
  CREATE TABLE IF NOT EXISTS users (
    id            INTEGER PRIMARY KEY AUTOINCREMENT,
    username      TEXT NOT NULL UNIQUE COLLATE NOCASE,
    full_name     TEXT NOT NULL DEFAULT '',
    bio           TEXT NOT NULL DEFAULT '',
    password_hash TEXT NOT NULL,
    created_at    TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS posts (
    id         INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id    INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    image_path TEXT NOT NULL,
    caption    TEXT NOT NULL DEFAULT '',
    location   TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL
  );
  CREATE INDEX IF NOT EXISTS idx_posts_user ON posts(user_id);

  CREATE TABLE IF NOT EXISTS likes (
    user_id    INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    post_id    INTEGER NOT NULL REFERENCES posts(id) ON DELETE CASCADE,
    created_at TEXT NOT NULL,
    PRIMARY KEY (user_id, post_id)
  );
  CREATE INDEX IF NOT EXISTS idx_likes_post ON likes(post_id);

  CREATE TABLE IF NOT EXISTS follows (
    follower_id  INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    following_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    created_at   TEXT NOT NULL,
    PRIMARY KEY (follower_id, following_id),
    CHECK (follower_id <> following_id)
  );
  CREATE INDEX IF NOT EXISTS idx_follows_following ON follows(following_id);

  -- Stories disappear after 24 hours (expired rows are hidden at once and swept away later)
  CREATE TABLE IF NOT EXISTS stories (
    id         INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id    INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    image_path TEXT NOT NULL,
    caption    TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL
  );
  CREATE INDEX IF NOT EXISTS idx_stories_user ON stories(user_id, created_at);

  CREATE TABLE IF NOT EXISTS story_views (
    story_id  INTEGER NOT NULL REFERENCES stories(id) ON DELETE CASCADE,
    viewer_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    viewed_at TEXT NOT NULL,
    PRIMARY KEY (story_id, viewer_id)
  );

  CREATE TABLE IF NOT EXISTS saved_posts (
    user_id    INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    post_id    INTEGER NOT NULL REFERENCES posts(id) ON DELETE CASCADE,
    created_at TEXT NOT NULL,
    PRIMARY KEY (user_id, post_id)
  );
`);

// Migrations: add columns that older databases don't have yet.
function addColumn(table, column, definition) {
  if (!db.prepare(`PRAGMA table_info(${table})`).all().some((c) => c.name === column)) {
    db.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${definition}`);
  }
}
addColumn('users', 'avatar_path', "TEXT NOT NULL DEFAULT ''");
addColumn('users', 'premium_until', "TEXT NOT NULL DEFAULT ''"); // ISO time Premium runs until ('' = never had it)
addColumn('users', 'premium_prefs', "TEXT NOT NULL DEFAULT '{}'"); // JSON of Premium settings (validated in premium.js)
addColumn('users', 'cover_path', "TEXT NOT NULL DEFAULT ''"); // Premium profile cover photo
addColumn('users', 'last_seen', "TEXT NOT NULL DEFAULT ''");
db.exec(`
CREATE TABLE IF NOT EXISTS reels (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  video_path TEXT NOT NULL,
  caption TEXT NOT NULL DEFAULT '',
  duration INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE TABLE IF NOT EXISTS reel_likes (
  reel_id INTEGER NOT NULL REFERENCES reels(id) ON DELETE CASCADE,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  PRIMARY KEY (reel_id, user_id)
);
CREATE TABLE IF NOT EXISTS reel_saves (
  reel_id INTEGER NOT NULL REFERENCES reels(id) ON DELETE CASCADE,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  PRIMARY KEY (reel_id, user_id)
);
CREATE TABLE IF NOT EXISTS reel_views (
  reel_id INTEGER NOT NULL REFERENCES reels(id) ON DELETE CASCADE,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  PRIMARY KEY (reel_id, user_id)
);
`);
addColumn('users', 'token_version', 'INTEGER NOT NULL DEFAULT 0'); // bump to log out every device
addColumn('users', 'chat_alias', "TEXT NOT NULL DEFAULT ''"); // Hide User ID: the name shown in chats instead of the user ID
addColumn('users', 'hide_id', 'INTEGER NOT NULL DEFAULT 0');
addColumn('users', 'chat_pin_hash', "TEXT NOT NULL DEFAULT ''"); // Private Column PIN (bcrypt)
addColumn('users', 'pin_fails', 'INTEGER NOT NULL DEFAULT 0');
addColumn('users', 'pin_locked_until', "TEXT NOT NULL DEFAULT ''");
db.exec(`CREATE TABLE IF NOT EXISTS private_chats (
  user_id  INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  other_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  PRIMARY KEY (user_id, other_id)
)`);
addColumn('posts', 'bg', "TEXT NOT NULL DEFAULT ''"); // Premium post background

db.exec(`
  -- One row per payment attempt. Premium is only ever granted by marking a row 'paid'
  -- after the backend verified it with Razorpay.
  CREATE TABLE IF NOT EXISTS premium_payments (
    id         INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id    INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    order_id   TEXT NOT NULL UNIQUE,
    payment_id TEXT UNIQUE,
    amount     INTEGER NOT NULL,            -- in paise (5900 = Rs 59)
    currency   TEXT NOT NULL DEFAULT 'INR',
    status     TEXT NOT NULL DEFAULT 'created', -- created | paid | failed | cancelled
    days       INTEGER NOT NULL,
    created_at TEXT NOT NULL,
    paid_at    TEXT
  );
  CREATE INDEX IF NOT EXISTS idx_payments_user ON premium_payments(user_id);

  CREATE TABLE IF NOT EXISTS profile_visits (
    profile_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    visitor_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    day        TEXT NOT NULL,               -- YYYY-MM-DD, one row per visitor per day
    visited_at TEXT NOT NULL,
    PRIMARY KEY (profile_id, visitor_id, day)
  );

  CREATE TABLE IF NOT EXISTS post_reactions (
    user_id    INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    post_id    INTEGER NOT NULL REFERENCES posts(id) ON DELETE CASCADE,
    emoji      TEXT NOT NULL,
    created_at TEXT NOT NULL,
    PRIMARY KEY (user_id, post_id)
  );
`);

export default db;
