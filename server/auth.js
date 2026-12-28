import fs from 'node:fs';
import path from 'node:path';
import { randomBytes } from 'node:crypto';
import jwt from 'jsonwebtoken';
import { DATA_DIR } from './db/sql.js';
import db from './db/sql.js';

// The signing secret. Set JWT_SECRET yourself in production. If you don't, a random one is
// created once and kept in the data folder (never a well-known default that anyone could use to forge logins).
function loadSecret() {
  if (process.env.JWT_SECRET) return process.env.JWT_SECRET;
  const file = path.join(DATA_DIR, 'jwt-secret');
  try {
    return fs.readFileSync(file, 'utf8').trim();
  } catch {
    const fresh = randomBytes(48).toString('hex');
    fs.mkdirSync(DATA_DIR, { recursive: true });
    fs.writeFileSync(file, fresh, { mode: 0o600 });
    return fresh;
  }
}
export const SECRET = loadSecret();

export const signToken = (user) =>
  jwt.sign({ id: user.id, username: user.username, v: user.token_version || 0 }, SECRET, { expiresIn: '7d' });

export function requireAuth(req, res, next) {
  const header = req.headers.authorization || '';
  const token = header.startsWith('Bearer ') ? header.slice(7) : null;
  if (!token) return res.status(401).json({ error: 'Please log in first.' });

  try {
    const payload = jwt.verify(token, SECRET);
    const user = db.prepare('SELECT id, username, token_version FROM users WHERE id = ?').get(payload.id);
    if (!user) return res.status(401).json({ error: 'Account no longer exists.' });
    if ((payload.v || 0) !== user.token_version) return res.status(401).json({ error: 'You were logged out. Please log in again.' });
    req.user = user;
    touchLastSeen(user.id);
    next();
  } catch {
    res.status(401).json({ error: 'Your session expired. Please log in again.' });
  }
}

// "Active now" support: remember when someone last used the app (at most one write a minute each).
const lastTouch = new Map();
function touchLastSeen(id) {
  const now = Date.now();
  if (now - (lastTouch.get(id) || 0) < 60000) return;
  lastTouch.set(id, now);
  db.prepare('UPDATE users SET last_seen = ? WHERE id = ?').run(new Date(now).toISOString(), id);
}

export const publicUser = (u) => ({
  id: u.id,
  username: u.username,
  fullName: u.full_name,
  bio: u.bio,
  avatarUrl: u.avatar_path || '',
});

// What a user may know about THEIR OWN account.
export const selfUser = (u) => publicUser(u);
