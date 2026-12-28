// Prints what is stored in both databases.   Safe to run while the app is running.
//
//   npm run db               everything (first 20 rows of each table)
//   npm run db -- users      just one table / collection (users, posts, likes, follows,
//                            stories, story_views, saved_posts, comments, messages)
//   npm run db -- all        everything, no row limit
//
// It only READS: the SQLite file is opened read-only, and the NoSQL files are
// parsed as plain text (opening them with NeDB would rewrite them).
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { DatabaseSync } from 'node:sqlite';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DATA_DIR = process.env.DATA_DIR || path.join(root, 'server', 'data');
const SQL_FILE = path.join(DATA_DIR, 'vynora.sqlite');
const NOSQL_DIR = path.join(DATA_DIR, 'nosql');

if (process.env.MONGO_URL) {
  console.log('MONGO_URL is set, so comments and messages live in MongoDB, not in files.');
  console.log('Open them with MongoDB Compass or mongosh using that same URL.\n');
}
if (!fs.existsSync(SQL_FILE)) {
  console.log(`No database found at ${SQL_FILE}\nRun "npm start" once to create it.`);
  process.exit(1);
}

const arg = (process.argv[2] || '').toLowerCase();
const LIMIT = arg === 'all' ? Infinity : 20;
const only = ['', 'all'].includes(arg) ? null : arg;

// ---------- SQL ----------
const db = new DatabaseSync(SQL_FILE, { readOnly: true });
const SQL_TABLES = {
  users: "SELECT id, username, full_name, bio, avatar_path, substr(password_hash, 1, 12) || '...' AS password_hash, created_at FROM users ORDER BY id",
  posts: 'SELECT id, user_id, image_path, caption, location, created_at FROM posts ORDER BY id',
  likes: 'SELECT user_id, post_id, created_at FROM likes ORDER BY created_at',
  follows: 'SELECT follower_id, following_id, created_at FROM follows ORDER BY created_at',
  stories: 'SELECT id, user_id, image_path, caption, created_at FROM stories ORDER BY id',
  story_views: 'SELECT story_id, viewer_id, viewed_at FROM story_views ORDER BY viewed_at',
  saved_posts: 'SELECT user_id, post_id, created_at FROM saved_posts ORDER BY created_at',
};
const names = new Map(db.prepare('SELECT id, username FROM users').all().map((u) => [u.id, u.username]));

// ---------- NoSQL (NeDB files are one JSON document per line, newest write wins) ----------
function readCollection(name) {
  const file = path.join(NOSQL_DIR, `${name}.db`);
  if (!fs.existsSync(file)) return [];
  const docs = new Map();
  for (const line of fs.readFileSync(file, 'utf8').split('\n')) {
    if (!line.trim()) continue;
    let doc;
    try {
      doc = JSON.parse(line);
    } catch {
      continue; // half-written last line
    }
    if (doc.$$indexCreated || doc.$$indexRemoved) continue;
    if (doc.$$deleted) docs.delete(doc._id);
    else docs.set(doc._id, doc);
  }
  return [...docs.values()].sort((a, b) => String(a.createdAt).localeCompare(String(b.createdAt)));
}
const NOSQL = {
  comments: (d) => ({ id: d.id.slice(0, 8), postId: d.postId, user: d.username, text: d.text, createdAt: d.createdAt }),
  messages: (d) => ({ id: d.id.slice(0, 8), from: names.get(d.from) ?? d.from, to: names.get(d.to) ?? d.to, text: d.text, photo: d.imageUrl || '', read: d.read, createdAt: d.createdAt }),
};

function show(title, rows) {
  console.log(`\n=== ${title} (${rows.length} rows) ===`);
  if (!rows.length) return console.log('(empty)');
  console.table(rows.slice(0, LIMIT));
  if (rows.length > LIMIT) console.log(`... ${rows.length - LIMIT} more. Run "npm run db -- all" to see everything.`);
}

if (only && !(only in SQL_TABLES) && !(only in NOSQL)) {
  console.log(`Unknown name "${only}". Choose one of: ${[...Object.keys(SQL_TABLES), ...Object.keys(NOSQL)].join(', ')}, all`);
  process.exit(1);
}

console.log(`Data folder: ${DATA_DIR}`);
for (const [name, sql] of Object.entries(SQL_TABLES)) {
  if (only && only !== name) continue;
  show(`SQL (SQLite)   ${name}`, db.prepare(sql).all());
}
for (const [name, shape] of Object.entries(NOSQL)) {
  if (only && only !== name) continue;
  show(`NoSQL (NeDB)   ${name}`, readCollection(name).map(shape));
}
db.close();
