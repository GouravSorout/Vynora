// Automated API + authentication tests.   Run with:  npm test
//
// This starts its OWN copy of the server on a spare port with a temporary,
// empty data folder, so it never touches your real database.
import { test, describe, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { DatabaseSync } from 'node:sqlite';
import jwt from 'jsonwebtoken';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const PORT = 4100 + Math.floor(Math.random() * 800);
const BASE = `http://127.0.0.1:${PORT}`;
const SECRET = 'test-only-secret';
const DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'vynora-test-'));

let server;
let serverLog = '';

// ---------- helpers ----------
async function call(method, url, { token, json, form, raw, headers = {} } = {}) {
  const h = { ...headers };
  if (token) h.Authorization = `Bearer ${token}`;
  let body;
  if (json !== undefined) {
    h['Content-Type'] = 'application/json';
    body = JSON.stringify(json);
  } else if (form) body = form;
  else if (raw !== undefined) body = raw;
  const res = await fetch(BASE + url, { method, headers: h, body });
  const text = await res.text();
  let data;
  try {
    data = JSON.parse(text);
  } catch {
    data = text;
  }
  return { status: res.status, data, text };
}

const PNG_BYTES = Buffer.from('89504e470d0a1a0a0000000d49484452', 'hex');
function postForm({ caption = 'a caption', location = 'Somewhere', blob = new Blob([PNG_BYTES], { type: 'image/png' }), name = 'photo.png' } = {}) {
  const f = new FormData();
  if (blob) f.append('image', blob, name);
  f.append('caption', caption);
  f.append('location', location);
  return f;
}

async function signup(username, password = 'secret123', fullName = '') {
  const r = await call('POST', '/api/auth/register', { json: { username, password, fullName } });
  assert.equal(r.status, 201, `signup ${username}: ${r.text}`);
  return { token: r.data.token, user: r.data.user };
}

const sqlite = () => new DatabaseSync(path.join(DATA_DIR, 'vynora.sqlite'), { readOnly: true });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// ---------- start / stop the server ----------
before(async () => {
  server = spawn(process.execPath, ['--disable-warning=ExperimentalWarning', 'server/index.js'], {
    cwd: ROOT,
    env: { ...process.env, PORT: String(PORT), DATA_DIR, JWT_SECRET: SECRET, MONGO_URL: '' },
  });
  server.stdout.on('data', (d) => (serverLog += d));
  server.stderr.on('data', (d) => (serverLog += d));

  for (let i = 0; i < 100; i++) {
    try {
      const r = await fetch(`${BASE}/api/health`);
      if (r.ok) return;
    } catch {
      /* not up yet */
    }
    await sleep(150);
  }
  throw new Error('Server did not start:\n' + serverLog);
});

after(() => {
  server?.kill();
  fs.rmSync(DATA_DIR, { recursive: true, force: true });
});

// ============================================================
describe('health', () => {
  test('reports both databases', async () => {
    const r = await call('GET', '/api/health');
    assert.equal(r.status, 200);
    assert.equal(r.data.ok, true);
    assert.equal(r.data.sql, 'SQLite');
    assert.match(r.data.nosql, /NeDB|MongoDB/);
  });

  test('unknown API route gives a JSON 404', async () => {
    const r = await call('GET', '/api/does-not-exist');
    assert.equal(r.status, 404);
    assert.ok(r.data.error);
  });
});

// ============================================================
describe('auth: registration', () => {
  test('creates an account and returns a token', async () => {
    const r = await call('POST', '/api/auth/register', { json: { username: 'alice_t', password: 'secret123', fullName: 'Alice T' } });
    assert.equal(r.status, 201);
    assert.equal(typeof r.data.token, 'string');
    assert.equal(r.data.user.username, 'alice_t');
    assert.equal(r.data.user.fullName, 'Alice T');
  });

  test('never leaks the password or its hash', async () => {
    const r = await call('POST', '/api/auth/register', { json: { username: 'leak_check', password: 'secret123' } });
    assert.doesNotMatch(r.text, /password|\$2[aby]\$|secret123/i);
  });

  test('password is stored hashed (bcrypt) in the SQL database', () => {
    const db = sqlite();
    const row = db.prepare("SELECT password_hash FROM users WHERE username = 'alice_t'").get();
    db.close();
    assert.match(row.password_hash, /^\$2[aby]\$/);
    assert.notEqual(row.password_hash, 'secret123');
  });

  for (const bad of ['ab', 'has space', 'x'.repeat(25), 'bad!name', '<script>', '']) {
    test(`rejects invalid username "${bad.slice(0, 12)}"`, async () => {
      const r = await call('POST', '/api/auth/register', { json: { username: bad, password: 'secret123' } });
      assert.equal(r.status, 400);
    });
  }

  test('rejects a short password', async () => {
    const r = await call('POST', '/api/auth/register', { json: { username: 'shortpw', password: '123' } });
    assert.equal(r.status, 400);
  });

  test('rejects a duplicate username, ignoring letter case', async () => {
    const r = await call('POST', '/api/auth/register', { json: { username: 'ALICE_T', password: 'secret123' } });
    assert.equal(r.status, 409);
  });

  test('empty request (no body, no content-type) is a 400/401-style error, not a crash', async () => {
    const r = await call('POST', '/api/auth/register');
    assert.ok(r.status >= 400 && r.status < 500, `got ${r.status}: ${r.text}`);
  });

  test('malformed JSON is a 400, not a 500', async () => {
    const r = await call('POST', '/api/auth/register', { raw: '{"username": ', headers: { 'Content-Type': 'application/json' } });
    assert.equal(r.status, 400);
  });

  test('oversized JSON body is rejected with 413', async () => {
    const r = await call('POST', '/api/auth/register', { json: { username: 'big_body', password: 'x'.repeat(2_000_000) } });
    assert.equal(r.status, 413);
  });

  test('non-string values for username/password do not crash the server', async () => {
    const r = await call('POST', '/api/auth/register', { json: { username: { $ne: 1 }, password: ['a'] } });
    assert.equal(r.status, 400);
  });
});

// ============================================================
describe('auth: login', () => {
  test('logs in with the right password', async () => {
    const r = await call('POST', '/api/auth/login', { json: { username: 'alice_t', password: 'secret123' } });
    assert.equal(r.status, 200);
    assert.ok(r.data.token);
    assert.equal(r.data.user.username, 'alice_t');
  });

  test('username is case-insensitive', async () => {
    const r = await call('POST', '/api/auth/login', { json: { username: 'ALICE_T', password: 'secret123' } });
    assert.equal(r.status, 200);
  });

  test('wrong password is rejected', async () => {
    const r = await call('POST', '/api/auth/login', { json: { username: 'alice_t', password: 'wrong-pass' } });
    assert.equal(r.status, 401);
  });

  test('unknown user gets the same message as a wrong password (no user enumeration)', async () => {
    const wrongPw = await call('POST', '/api/auth/login', { json: { username: 'alice_t', password: 'nope-nope' } });
    const noUser = await call('POST', '/api/auth/login', { json: { username: 'nobody_here', password: 'nope-nope' } });
    assert.equal(noUser.status, 401);
    assert.equal(noUser.data.error, wrongPw.data.error);
  });

  test('SQL injection in the username does not log anyone in', async () => {
    for (const evil of ["' OR '1'='1", "alice_t' --", "'; DROP TABLE users; --"]) {
      const r = await call('POST', '/api/auth/login', { json: { username: evil, password: evil } });
      assert.equal(r.status, 401, `payload ${evil}`);
    }
    // ...and the users table is still there
    const db = sqlite();
    const n = db.prepare('SELECT COUNT(*) AS n FROM users').get().n;
    db.close();
    assert.ok(n >= 1);
  });

  test('empty login request is rejected cleanly', async () => {
    const r = await call('POST', '/api/auth/login');
    assert.equal(r.status, 401);
  });
});

// ============================================================
describe('auth: tokens and protected routes', () => {
  let token;
  let me;
  before(async () => {
    const r = await call('POST', '/api/auth/login', { json: { username: 'alice_t', password: 'secret123' } });
    token = r.data.token;
    me = r.data.user;
  });

  test('GET /auth/me works with a valid token', async () => {
    const r = await call('GET', '/api/auth/me', { token });
    assert.equal(r.status, 200);
    assert.equal(r.data.user.username, 'alice_t');
  });

  test('token carries a 7 day expiry', () => {
    const { iat, exp } = jwt.decode(token);
    assert.equal(exp - iat, 7 * 24 * 3600);
  });

  test('no Authorization header → 401', async () => {
    assert.equal((await call('GET', '/api/auth/me')).status, 401);
  });

  test('"Bearer" with no token → 401', async () => {
    assert.equal((await call('GET', '/api/auth/me', { headers: { Authorization: 'Bearer ' } })).status, 401);
  });

  test('wrong scheme (Basic) → 401', async () => {
    assert.equal((await call('GET', '/api/auth/me', { headers: { Authorization: 'Basic YWxpY2U6c2VjcmV0' } })).status, 401);
  });

  test('garbage token → 401', async () => {
    assert.equal((await call('GET', '/api/auth/me', { token: 'not.a.token' })).status, 401);
  });

  test('token signed with a different secret → 401', async () => {
    const forged = jwt.sign({ id: me.id, username: me.username }, 'attacker-secret');
    assert.equal((await call('GET', '/api/auth/me', { token: forged })).status, 401);
  });

  test('expired token → 401', async () => {
    const expired = jwt.sign({ id: me.id, username: me.username }, SECRET, { expiresIn: -10 });
    assert.equal((await call('GET', '/api/auth/me', { token: expired })).status, 401);
  });

  test('"alg: none" unsigned token → 401', async () => {
    const b64 = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');
    const unsigned = `${b64({ alg: 'none', typ: 'JWT' })}.${b64({ id: me.id, username: me.username })}.`;
    assert.equal((await call('GET', '/api/auth/me', { token: unsigned })).status, 401);
  });

  test('tampering with the payload (changing the user id) → 401', async () => {
    const [h, , s] = token.split('.');
    const payload = Buffer.from(JSON.stringify({ id: 9999, username: 'admin' })).toString('base64url');
    assert.equal((await call('GET', '/api/auth/me', { token: `${h}.${payload}.${s}` })).status, 401);
  });

  test('correctly signed token for a user that does not exist → 401', async () => {
    const ghost = jwt.sign({ id: 424242, username: 'ghost' }, SECRET, { expiresIn: '1h' });
    assert.equal((await call('GET', '/api/auth/me', { token: ghost })).status, 401);
  });

  test('every protected endpoint refuses requests without a token', async () => {
    const endpoints = [
      ['GET', '/api/auth/me'],
      ['GET', '/api/users/search?q=a'],
      ['GET', '/api/users/suggestions'],
      ['PUT', '/api/users/me'],
      ['GET', '/api/users/alice_t'],
      ['POST', '/api/users/alice_t/follow'],
      ['GET', '/api/posts/feed'],
      ['GET', '/api/posts/explore'],
      ['GET', '/api/posts/1'],
      ['POST', '/api/posts'],
      ['DELETE', '/api/posts/1'],
      ['POST', '/api/posts/1/like'],
      ['GET', '/api/posts/1/comments'],
      ['POST', '/api/posts/1/comments'],
      ['GET', '/api/messages/conversations'],
      ['GET', '/api/messages/alice_t'],
      ['POST', '/api/messages/alice_t'],
    ];
    for (const [method, url] of endpoints) {
      const r = await call(method, url);
      assert.equal(r.status, 401, `${method} ${url} returned ${r.status} without a token`);
    }
  });

  test('uploaded images are public (by design) but API data is not', async () => {
    // /uploads is served without auth so <img> tags work; the API is not.
    const r = await fetch(`${BASE}/uploads/seed-1.svg`);
    assert.equal(r.status, 200);
  });
});

// ============================================================
describe('users', () => {
  let alice, bob, carol;
  before(async () => {
    alice = await signup('alice_u', 'secret123', 'Alice U');
    bob = await signup('bob_u', 'secret123', 'Bob U');
    carol = await signup('carol_u', 'secret123', 'Carol U');
  });

  test('search finds users by username or name, and excludes yourself', async () => {
    const r = await call('GET', '/api/users/search?q=bob', { token: alice.token });
    assert.equal(r.status, 200);
    assert.deepEqual(r.data.users.map((u) => u.username), ['bob_u']);
    const self = await call('GET', '/api/users/search?q=alice_u', { token: alice.token });
    assert.equal(self.data.users.length, 0);
    const byName = await call('GET', '/api/users/search?q=Carol%20U', { token: alice.token });
    assert.deepEqual(byName.data.users.map((u) => u.username), ['carol_u']);
  });

  test('search with empty query or SQL wildcards is safe', async () => {
    assert.deepEqual((await call('GET', '/api/users/search?q=', { token: alice.token })).data.users, []);
    const r = await call('GET', "/api/users/search?q=%25'%20OR%201%3D1--", { token: alice.token });
    assert.equal(r.status, 200);
  });

  test('profile shows counts and follow state', async () => {
    const r = await call('GET', '/api/users/bob_u', { token: alice.token });
    assert.equal(r.status, 200);
    assert.equal(r.data.user.username, 'bob_u');
    assert.equal(r.data.isMe, false);
    assert.equal(r.data.isFollowing, false);
    assert.equal(r.data.followers, 0);
    assert.equal(r.data.postCount, 0);
    const own = await call('GET', '/api/users/alice_u', { token: alice.token });
    assert.equal(own.data.isMe, true);
  });

  test('unknown profile → 404', async () => {
    assert.equal((await call('GET', '/api/users/nobody_xyz', { token: alice.token })).status, 404);
  });

  test('follow and unfollow toggle, and counts update', async () => {
    let r = await call('POST', '/api/users/bob_u/follow', { token: alice.token });
    assert.deepEqual(r.data, { following: true });
    let p = await call('GET', '/api/users/bob_u', { token: alice.token });
    assert.equal(p.data.followers, 1);
    assert.equal(p.data.isFollowing, true);
    let mine = await call('GET', '/api/users/alice_u', { token: alice.token });
    assert.equal(mine.data.following, 1);

    r = await call('POST', '/api/users/bob_u/follow', { token: alice.token });
    assert.deepEqual(r.data, { following: false });
    p = await call('GET', '/api/users/bob_u', { token: alice.token });
    assert.equal(p.data.followers, 0);
  });

  test('cannot follow yourself (400) or a missing user (404)', async () => {
    assert.equal((await call('POST', '/api/users/alice_u/follow', { token: alice.token })).status, 400);
    assert.equal((await call('POST', '/api/users/nobody_xyz/follow', { token: alice.token })).status, 404);
  });

  test('suggestions exclude yourself and people you already follow', async () => {
    await call('POST', '/api/users/bob_u/follow', { token: alice.token });
    const r = await call('GET', '/api/users/suggestions', { token: alice.token });
    const names = r.data.users.map((u) => u.username);
    assert.ok(!names.includes('alice_u'));
    assert.ok(!names.includes('bob_u'));
    assert.ok(names.includes('carol_u'));
    await call('POST', '/api/users/bob_u/follow', { token: alice.token }); // unfollow again
  });

  test('update own profile; values are trimmed and length-limited', async () => {
    const r = await call('PUT', '/api/users/me', { token: alice.token, json: { fullName: '  New Name  ', bio: 'b'.repeat(500) } });
    assert.equal(r.status, 200);
    assert.equal(r.data.user.fullName, 'New Name');
    assert.equal(r.data.user.bio.length, 200);
    const check = await call('GET', '/api/users/alice_u', { token: bob.token });
    assert.equal(check.data.user.fullName, 'New Name');
  });
});

// ============================================================
describe('posts, likes and comments', () => {
  let alice, bob;
  let post;
  before(async () => {
    alice = await signup('alice_p');
    bob = await signup('bob_p');
  });

  test('create a post with a photo', async () => {
    const r = await call('POST', '/api/posts', { token: alice.token, form: postForm({ caption: 'Hello world', location: 'Delhi' }) });
    assert.equal(r.status, 201, r.text);
    post = r.data.post;
    assert.equal(post.caption, 'Hello world');
    assert.equal(post.location, 'Delhi');
    assert.equal(post.author.username, 'alice_p');
    assert.equal(post.isMine, true);
    assert.equal(post.likeCount, 0);
    assert.match(post.imageUrl, /^\/uploads\/.+\.png$/);
  });

  test('the uploaded image is saved on disk and can be fetched', async () => {
    const file = path.join(DATA_DIR, 'uploads', path.basename(post.imageUrl));
    assert.ok(fs.existsSync(file));
    const r = await fetch(BASE + post.imageUrl);
    assert.equal(r.status, 200);
  });

  test('the post is stored in the SQL database', () => {
    const db = sqlite();
    const row = db.prepare('SELECT caption, location FROM posts WHERE id = ?').get(post.id);
    db.close();
    assert.equal(row.caption, 'Hello world');
  });

  test('post without a photo → 400', async () => {
    const r = await call('POST', '/api/posts', { token: alice.token, form: postForm({ blob: null }) });
    assert.equal(r.status, 400);
  });

  test('non-image uploads are refused (svg, html, exe disguised as images)', async () => {
    for (const [type, name] of [['image/svg+xml', 'x.svg'], ['text/html', 'x.html'], ['application/x-msdownload', 'x.exe']]) {
      const r = await call('POST', '/api/posts', { token: alice.token, form: postForm({ blob: new Blob(['<svg onload=alert(1)>'], { type }), name }) });
      assert.equal(r.status, 400, `${type} was accepted`);
    }
  });

  test('files over 8 MB are refused', async () => {
    const big = new Blob([Buffer.alloc(9 * 1024 * 1024)], { type: 'image/png' });
    const r = await call('POST', '/api/posts', { token: alice.token, form: postForm({ blob: big }) });
    assert.equal(r.status, 400);
  });

  test('caption and location are length-limited', async () => {
    const r = await call('POST', '/api/posts', { token: alice.token, form: postForm({ caption: 'c'.repeat(900), location: 'l'.repeat(300) }) });
    assert.equal(r.status, 201);
    assert.equal(r.data.post.caption.length, 500);
    assert.equal(r.data.post.location.length, 80);
    await call('DELETE', `/api/posts/${r.data.post.id}`, { token: alice.token });
  });

  test('get one post; unknown, non-numeric and absurd ids give 404 (not 500)', async () => {
    const ok = await call('GET', `/api/posts/${post.id}`, { token: bob.token });
    assert.equal(ok.status, 200);
    assert.equal(ok.data.post.isMine, false);
    for (const id of ['999999', 'abc', '-1', '1.5', '99999999999999999999']) {
      const r = await call('GET', `/api/posts/${id}`, { token: bob.token });
      assert.equal(r.status, 404, `GET /posts/${id} returned ${r.status}: ${r.text}`);
    }
  });

  test('like toggles, and counts are right per user', async () => {
    let r = await call('POST', `/api/posts/${post.id}/like`, { token: bob.token });
    assert.deepEqual(r.data, { liked: true, likeCount: 1 });
    r = await call('POST', `/api/posts/${post.id}/like`, { token: alice.token });
    assert.deepEqual(r.data, { liked: true, likeCount: 2 });
    const asBob = await call('GET', `/api/posts/${post.id}`, { token: bob.token });
    assert.equal(asBob.data.post.liked, true);
    assert.equal(asBob.data.post.likeCount, 2);
    r = await call('POST', `/api/posts/${post.id}/like`, { token: bob.token });
    assert.deepEqual(r.data, { liked: false, likeCount: 1 });
  });

  test('like on a missing post → 404', async () => {
    assert.equal((await call('POST', '/api/posts/999999/like', { token: bob.token })).status, 404);
    assert.equal((await call('POST', '/api/posts/abc/like', { token: bob.token })).status, 404);
  });

  test('comments are stored in the NoSQL store and returned in order', async () => {
    const c1 = await call('POST', `/api/posts/${post.id}/comments`, { token: bob.token, json: { text: 'First!' } });
    assert.equal(c1.status, 201);
    assert.equal(c1.data.comment.username, 'bob_p');
    assert.equal(c1.data.comment.postId, post.id);
    await sleep(5);
    await call('POST', `/api/posts/${post.id}/comments`, { token: alice.token, json: { text: '  Thanks!  ' } });

    const list = await call('GET', `/api/posts/${post.id}/comments`, { token: bob.token });
    assert.deepEqual(list.data.comments.map((c) => c.text), ['First!', 'Thanks!']);

    // physically present in the NoSQL data file
    const file = path.join(DATA_DIR, 'nosql', 'comments.db');
    assert.match(fs.readFileSync(file, 'utf8'), /First!/);
  });

  test('empty or whitespace comment → 400; very long comment is trimmed to 300', async () => {
    assert.equal((await call('POST', `/api/posts/${post.id}/comments`, { token: bob.token, json: { text: '   ' } })).status, 400);
    assert.equal((await call('POST', `/api/posts/${post.id}/comments`, { token: bob.token, json: {} })).status, 400);
    const r = await call('POST', `/api/posts/${post.id}/comments`, { token: bob.token, json: { text: 'z'.repeat(1000) } });
    assert.equal(r.data.comment.text.length, 300);
  });

  test('comment on a missing post → 404', async () => {
    assert.equal((await call('POST', '/api/posts/999999/comments', { token: bob.token, json: { text: 'hi' } })).status, 404);
  });

  test('comment text is stored as plain text (HTML is not interpreted by the API)', async () => {
    const r = await call('POST', `/api/posts/${post.id}/comments`, { token: bob.token, json: { text: '<img src=x onerror=alert(1)>' } });
    assert.equal(r.data.comment.text, '<img src=x onerror=alert(1)>'); // React escapes this when rendering
  });

  test('comment count appears on posts (SQL + NoSQL merged)', async () => {
    const r = await call('GET', `/api/posts/${post.id}`, { token: bob.token });
    assert.equal(r.data.post.commentCount, 4);
  });

  test('feed shows own posts plus followed users, not strangers', async () => {
    const stranger = await signup('stranger_p');
    const sp = await call('POST', '/api/posts', { token: stranger.token, form: postForm({ caption: 'stranger post' }) });

    let feed = await call('GET', '/api/posts/feed', { token: bob.token });
    assert.equal(feed.status, 200);
    assert.ok(!feed.data.posts.some((p) => p.id === post.id), 'bob does not follow alice yet');

    await call('POST', '/api/users/alice_p/follow', { token: bob.token });
    feed = await call('GET', '/api/posts/feed', { token: bob.token });
    assert.ok(feed.data.posts.some((p) => p.id === post.id), 'alice post should be in bob feed after following');
    assert.ok(!feed.data.posts.some((p) => p.id === sp.data.post.id), 'stranger post must not appear');

    const mine = await call('GET', '/api/posts/feed', { token: alice.token });
    assert.ok(mine.data.posts.some((p) => p.id === post.id), 'own posts appear in own feed');
  });

  test('explore shows posts from everyone, newest first', async () => {
    const r = await call('GET', '/api/posts/explore', { token: bob.token });
    assert.equal(r.status, 200);
    const ids = r.data.posts.map((p) => p.id);
    assert.deepEqual(ids, [...ids].sort((a, b) => b - a));
    assert.ok(new Set(r.data.posts.map((p) => p.author.username)).size >= 2);
  });

  test("cannot delete someone else's post (403) or a missing one (404)", async () => {
    assert.equal((await call('DELETE', `/api/posts/${post.id}`, { token: bob.token })).status, 403);
    assert.equal((await call('DELETE', '/api/posts/999999', { token: bob.token })).status, 404);
    assert.equal((await call('DELETE', '/api/posts/abc', { token: bob.token })).status, 404);
  });

  test('deleting a post also removes its likes, comments and image file', async () => {
    const file = path.join(DATA_DIR, 'uploads', path.basename(post.imageUrl));
    const r = await call('DELETE', `/api/posts/${post.id}`, { token: alice.token });
    assert.equal(r.status, 200);
    assert.equal((await call('GET', `/api/posts/${post.id}`, { token: alice.token })).status, 404);

    // NoSQL: comments gone
    const comments = await call('GET', `/api/posts/${post.id}/comments`, { token: alice.token });
    assert.deepEqual(comments.data.comments, []);

    // SQL: likes removed by ON DELETE CASCADE
    const db = sqlite();
    const likes = db.prepare('SELECT COUNT(*) AS n FROM likes WHERE post_id = ?').get(post.id).n;
    db.close();
    assert.equal(likes, 0);

    // file removed from disk
    await sleep(150);
    assert.equal(fs.existsSync(file), false);
  });
});

// ============================================================
describe('messages', () => {
  let alice, bob, carol;
  before(async () => {
    alice = await signup('alice_m');
    bob = await signup('bob_m');
    carol = await signup('carol_m');
  });

  test('send a message', async () => {
    const r = await call('POST', '/api/messages/bob_m', { token: alice.token, json: { text: 'Hi Bob' } });
    assert.equal(r.status, 201);
    assert.equal(r.data.message.text, 'Hi Bob');
    assert.equal(r.data.message.mine, true);
  });

  test('messages are stored in the NoSQL store', () => {
    assert.match(fs.readFileSync(path.join(DATA_DIR, 'nosql', 'messages.db'), 'utf8'), /Hi Bob/);
  });

  test('empty message → 400; self-message → 400; unknown user → 404', async () => {
    assert.equal((await call('POST', '/api/messages/bob_m', { token: alice.token, json: { text: '  ' } })).status, 400);
    assert.equal((await call('POST', '/api/messages/alice_m', { token: alice.token, json: { text: 'me' } })).status, 400);
    assert.equal((await call('POST', '/api/messages/nobody_xyz', { token: alice.token, json: { text: 'hi' } })).status, 404);
    assert.equal((await call('GET', '/api/messages/nobody_xyz', { token: alice.token })).status, 404);
  });

  test('recipient sees an unread badge; opening the chat marks it read', async () => {
    await call('POST', '/api/messages/bob_m', { token: alice.token, json: { text: 'Second message' } });
    let inbox = await call('GET', '/api/messages/conversations', { token: bob.token });
    assert.equal(inbox.status, 200);
    assert.equal(inbox.data.conversations.length, 1);
    assert.equal(inbox.data.conversations[0].user.username, 'alice_m');
    assert.equal(inbox.data.conversations[0].unread, 2);
    assert.equal(inbox.data.conversations[0].lastMessage.text, 'Second message');
    assert.equal(inbox.data.conversations[0].lastMessage.mine, false);

    const thread = await call('GET', '/api/messages/alice_m', { token: bob.token });
    assert.deepEqual(thread.data.messages.map((m) => m.text), ['Hi Bob', 'Second message']);
    assert.ok(thread.data.messages.every((m) => m.mine === false));

    inbox = await call('GET', '/api/messages/conversations', { token: bob.token });
    assert.equal(inbox.data.conversations[0].unread, 0);
  });

  test('replies show up in order for both people', async () => {
    await sleep(5);
    await call('POST', '/api/messages/alice_m', { token: bob.token, json: { text: 'Hey Alice' } });
    const thread = await call('GET', '/api/messages/bob_m', { token: alice.token });
    assert.deepEqual(thread.data.messages.map((m) => [m.text, m.mine]), [
      ['Hi Bob', true],
      ['Second message', true],
      ['Hey Alice', false],
    ]);
  });

  test('a third person cannot read a private chat', async () => {
    const r = await call('GET', '/api/messages/alice_m', { token: carol.token });
    assert.equal(r.status, 200);
    assert.deepEqual(r.data.messages, []); // carol only ever sees her own conversation with alice
    const inbox = await call('GET', '/api/messages/conversations', { token: carol.token });
    assert.deepEqual(inbox.data.conversations, []);
  });

  test('NoSQL query operators in a username cannot be injected', async () => {
    const r = await call('GET', '/api/messages/%7B%22%24ne%22%3Anull%7D', { token: alice.token });
    assert.equal(r.status, 404);
  });

  test('inbox is sorted newest conversation first', async () => {
    await sleep(5);
    await call('POST', '/api/messages/carol_m', { token: alice.token, json: { text: 'Hi Carol' } });
    const inbox = await call('GET', '/api/messages/conversations', { token: alice.token });
    assert.deepEqual(inbox.data.conversations.map((c) => c.user.username), ['carol_m', 'bob_m']);
  });
});

// ============================================================
describe('seeded demo data', () => {
  test('demo accounts exist and can log in', async () => {
    for (const u of ['maya.sky', 'arjun_r', 'zoya.k', 'kabir', 'ishita']) {
      const r = await call('POST', '/api/auth/login', { json: { username: u, password: 'password123' } });
      assert.equal(r.status, 200, `${u} could not log in`);
    }
  });
});
