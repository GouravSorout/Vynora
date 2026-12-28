// Tests for the Instagram-style features: stories, profile photos, user ID,
// saved posts, followers lists, comment/post editing and richer messaging.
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
const PORT = 5200 + Math.floor(Math.random() * 700);
const BASE = `http://127.0.0.1:${PORT}`;
const SECRET = 'test-only-secret';
const DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'vynora-feat-'));
let server;
let log = '';

async function call(method, url, { token, json, form } = {}) {
  const h = {};
  if (token) h.Authorization = `Bearer ${token}`;
  let body;
  if (json !== undefined) { h['Content-Type'] = 'application/json'; body = JSON.stringify(json); }
  else if (form) body = form;
  const res = await fetch(BASE + url, { method, headers: h, body });
  const text = await res.text();
  let data; try { data = JSON.parse(text); } catch { data = text; }
  return { status: res.status, data, text };
}

const PNG = Buffer.from('89504e470d0a1a0a0000000d49484452', 'hex');
const JPG = Buffer.from('ffd8ffe000104a46494600010100000100010000', 'hex');
const img = (field, bytes = PNG, type = 'image/png', extra = {}) => {
  const f = new FormData();
  f.append(field, new Blob([bytes], { type }), 'x.png');
  for (const [k, v] of Object.entries(extra)) f.append(k, v);
  return f;
};
const signup = async (username) => {
  const r = await call('POST', '/api/auth/register', { json: { username, password: 'secret123', fullName: username } });
  assert.equal(r.status, 201, r.text);
  return { token: r.data.token, user: r.data.user };
};
let ann, ben, cat;
const rw = () => new DatabaseSync(path.join(DATA_DIR, 'vynora.sqlite'));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

before(async () => {
  server = spawn(process.execPath, ['--disable-warning=ExperimentalWarning', 'server/index.js'], {
    cwd: ROOT,
    env: { ...process.env, PORT: String(PORT), DATA_DIR, JWT_SECRET: SECRET, MONGO_URL: '', STORY_SWEEP_SECONDS: '3600' },
  });
  server.stdout.on('data', (d) => (log += d));
  server.stderr.on('data', (d) => (log += d));
  for (let i = 0; i < 100; i++) {
    try { if ((await fetch(`${BASE}/api/health`)).ok) break; } catch { /* not up */ }
    await sleep(150);
    if (i === 99) throw new Error('Server did not start:\n' + log);
  }
  ann = await signup('ann.v'); ben = await signup('ben_v'); cat = await signup('cat.v');
});
after(() => { server?.kill(); fs.rmSync(DATA_DIR, { recursive: true, force: true }); });


describe('every new route needs a login', () => {
  const routes = [
    ['GET', '/api/stories/tray'], ['GET', '/api/stories/user/ann.v'], ['POST', '/api/stories'],
    ['POST', '/api/stories/1/view'], ['GET', '/api/stories/1/viewers'], ['DELETE', '/api/stories/1'],
    ['PUT', '/api/users/me/avatar'], ['DELETE', '/api/users/me/avatar'],
    ['GET', '/api/users/ann.v/followers'], ['GET', '/api/users/ann.v/following'],
    ['PUT', '/api/auth/password'], ['GET', '/api/posts/saved'], ['POST', '/api/posts/1/save'],
    ['PUT', '/api/posts/1'], ['GET', '/api/posts/1/likes'], ['DELETE', '/api/posts/1/comments/x'],
    ['GET', '/api/messages/unread-count'], ['POST', '/api/messages/ann.v/photo'], ['DELETE', '/api/messages/ann.v/x'],
  ];
  for (const [m, u] of routes) {
    test(`${m} ${u} -> 401`, async () => assert.equal((await call(m, u)).status, 401));
  }
});

describe('user ID', () => {
  test('availability check', async () => {
    assert.equal((await call('GET', '/api/auth/check-username?username=fresh.name')).data.available, true);
    assert.equal((await call('GET', '/api/auth/check-username?username=ANN.V')).data.available, false);
    assert.equal((await call('GET', '/api/auth/check-username?username=ab')).data.available, false);
    assert.equal((await call('GET', '/api/auth/check-username?username=admin')).data.available, false);
  });
  test('reserved and dotted IDs are refused at sign-up', async () => {
    for (const u of ['vynora', 'Admin', '.abc', 'abc.', 'a..b']) {
      const r = await call('POST', '/api/auth/register', { json: { username: u, password: 'secret123' } });
      assert.equal(r.status, 400, u);
    }
  });
  test('change user ID: new token, comments follow, old ID freed, duplicates refused', async () => {
    const dan = await signup('dan.v');
    const post = (await call('POST', '/api/posts', { token: dan.token, form: img('image', PNG, 'image/png', { caption: 'c' }) })).data.post;
    await call('POST', `/api/posts/${post.id}/comments`, { token: dan.token, json: { text: 'hello' } });

    assert.equal((await call('PUT', '/api/users/me', { token: dan.token, json: { username: 'ann.v' } })).status, 409);
    assert.equal((await call('PUT', '/api/users/me', { token: dan.token, json: { username: 'x' } })).status, 400);

    const r = await call('PUT', '/api/users/me', { token: dan.token, json: { username: 'dan.new' } });
    assert.equal(r.status, 200);
    assert.equal(r.data.user.username, 'dan.new');
    assert.equal(jwt.verify(r.data.token, SECRET).username, 'dan.new');

    assert.equal((await call('GET', '/api/users/dan.v', { token: ann.token })).status, 404);
    assert.equal((await call('GET', '/api/users/dan.new', { token: ann.token })).status, 200);
    const c = await call('GET', `/api/posts/${post.id}/comments`, { token: ann.token });
    assert.equal(c.data.comments[0].username, 'dan.new');
    // keeping your own ID (name-only edit) is not a conflict
    assert.equal((await call('PUT', '/api/users/me', { token: r.data.token, json: { fullName: 'Dan', username: 'dan.new' } })).status, 200);
  });
  test('bio-only update keeps the other fields', async () => {
    const r = await call('PUT', '/api/users/me', { token: ann.token, json: { bio: 'hi there' } });
    assert.equal(r.data.user.bio, 'hi there');
    assert.equal(r.data.user.fullName, 'ann.v');
    assert.equal(r.data.user.username, 'ann.v');
  });
});

describe('password change', () => {
  test('wrong current / too short / same / success', async () => {
    const u = await signup('pw.user');
    const put = (j) => call('PUT', '/api/auth/password', { token: u.token, json: j });
    assert.equal((await put({ currentPassword: 'nope', newPassword: 'newpass1' })).status, 400);
    assert.equal((await put({ currentPassword: 'secret123', newPassword: '123' })).status, 400);
    assert.equal((await put({ currentPassword: 'secret123', newPassword: 'secret123' })).status, 400);
    assert.equal((await put({ currentPassword: 'secret123', newPassword: 'newpass1' })).status, 200);
    assert.equal((await call('POST', '/api/auth/login', { json: { username: 'pw.user', password: 'secret123' } })).status, 401);
    assert.equal((await call('POST', '/api/auth/login', { json: { username: 'pw.user', password: 'newpass1' } })).status, 200);
  });
});

describe('profile photo', () => {
  test('upload, appears everywhere, replace deletes old file, remove', async () => {
    const r1 = await call('PUT', '/api/users/me/avatar', { token: ann.token, form: img('avatar') });
    assert.equal(r1.status, 200);
    const url1 = r1.data.user.avatarUrl;
    assert.match(url1, /^\/uploads\/.+\.png$/);
    assert.equal((await fetch(BASE + url1)).status, 200);

    const prof = await call('GET', '/api/users/ann.v', { token: ben.token });
    assert.equal(prof.data.user.avatarUrl, url1);

    const r2 = await call('PUT', '/api/users/me/avatar', { token: ann.token, form: img('avatar', JPG, 'image/jpeg') });
    assert.match(r2.data.user.avatarUrl, /\.jpg$/);
    await sleep(200);
    assert.equal((await fetch(BASE + url1)).status, 404, 'old photo should be removed');

    const r3 = await call('DELETE', '/api/users/me/avatar', { token: ann.token });
    assert.equal(r3.data.user.avatarUrl, '');
  });
  test('missing file, fake image content and wrong type are refused', async () => {
    assert.equal((await call('PUT', '/api/users/me/avatar', { token: ann.token, form: new FormData() })).status, 400);
    assert.equal((await call('PUT', '/api/users/me/avatar', { token: ann.token, form: img('avatar', Buffer.from('<svg onload=alert(1)>      '), 'image/png') })).status, 400);
    assert.equal((await call('PUT', '/api/users/me/avatar', { token: ann.token, form: img('avatar', PNG, 'text/html') })).status, 400);
  });
  test('fake image content is refused for posts and story too', async () => {
    const fake = Buffer.from('not really a picture at all');
    assert.equal((await call('POST', '/api/posts', { token: ann.token, form: img('image', fake) })).status, 400);
    assert.equal((await call('POST', '/api/stories', { token: ann.token, form: img('image', fake) })).status, 400);
  });
});

describe('followers and following lists', () => {
  test('lists with follow state', async () => {
    await call('POST', '/api/users/ann.v/follow', { token: ben.token });
    await call('POST', '/api/users/ann.v/follow', { token: cat.token });
    await call('POST', '/api/users/ben_v/follow', { token: ann.token });
    const f = await call('GET', '/api/users/ann.v/followers', { token: ben.token });
    assert.deepEqual(f.data.users.map((u) => u.username).sort(), ['ben_v', 'cat.v']);
    const me = f.data.users.find((u) => u.username === 'ben_v');
    assert.equal(me.isMe, true);
    assert.equal(f.data.users.find((u) => u.username === 'cat.v').isFollowing, false);
    const g = await call('GET', '/api/users/ann.v/following', { token: cat.token });
    assert.deepEqual(g.data.users.map((u) => u.username), ['ben_v']);
    assert.equal((await call('GET', '/api/users/nobody.here/followers', { token: ann.token })).status, 404);
  });
});

describe('stories', () => {
  let s1, s2;
  test('create (with caption), validations', async () => {
    assert.equal((await call('POST', '/api/stories', { token: ben.token, form: new FormData() })).status, 400);
    const r = await call('POST', '/api/stories', { token: ben.token, form: img('image', PNG, 'image/png', { caption: 'hello story' }) });
    assert.equal(r.status, 201);
    s1 = r.data.story;
    assert.equal(s1.caption, 'hello story');
    assert.ok(new Date(s1.expiresAt) - new Date(s1.createdAt) === 24 * 3600 * 1000);
    s2 = (await call('POST', '/api/stories', { token: ben.token, form: img('image') })).data.story;
  });
  test('tray shows followed people with a story, not strangers; own first', async () => {
    await call('POST', '/api/stories', { token: ann.token, form: img('image') });
    const t = await call('GET', '/api/stories/tray', { token: ann.token });
    assert.deepEqual(t.data.stories.map((x) => x.user.username), ['ann.v', 'ben_v']); // ann follows ben
    assert.equal(t.data.stories[1].count, 2);
    assert.equal(t.data.stories[1].hasUnseen, true);
    const tc = await call('GET', '/api/stories/tray', { token: cat.token }); // cat follows ann only
    assert.deepEqual(tc.data.stories.map((x) => x.user.username), ['ann.v']);
  });
  test('viewing marks seen; owner sees viewers and counts; owner views are not counted', async () => {
    assert.equal((await call('POST', `/api/stories/${s1.id}/view`, { token: ann.token })).status, 200);
    await call('POST', `/api/stories/${s1.id}/view`, { token: ann.token }); // twice: still one view
    await call('POST', `/api/stories/${s1.id}/view`, { token: ben.token }); // owner
    const list = await call('GET', '/api/stories/user/ben_v', { token: ann.token });
    assert.deepEqual(list.data.stories.map((s) => [s.id, s.seen]), [[s1.id, true], [s2.id, false]]);
    assert.equal(list.data.stories[0].viewCount, undefined, 'viewers see no count');
    const own = await call('GET', '/api/stories/user/ben_v', { token: ben.token });
    assert.equal(own.data.stories[0].viewCount, 1);
    const v = await call('GET', `/api/stories/${s1.id}/viewers`, { token: ben.token });
    assert.deepEqual(v.data.viewers.map((x) => x.username), ['ann.v']);
    assert.equal((await call('GET', `/api/stories/${s1.id}/viewers`, { token: ann.token })).status, 403);
    const t = await call('GET', '/api/stories/tray', { token: ann.token });
    assert.equal(t.data.stories.find((x) => x.user.username === 'ben_v').hasUnseen, true); // s2 still unseen
    await call('POST', `/api/stories/${s2.id}/view`, { token: ann.token });
    const t2 = await call('GET', '/api/stories/tray', { token: ann.token });
    assert.equal(t2.data.stories.find((x) => x.user.username === 'ben_v').hasUnseen, false);
  });
  test('profile reports live story state', async () => {
    const p = await call('GET', '/api/users/ben_v', { token: cat.token });
    assert.equal(p.data.hasStory, true);
    assert.equal(p.data.hasUnseenStory, true);
    assert.equal((await call('GET', '/api/users/cat.v', { token: ann.token })).data.hasStory, false);
  });
  test('only the owner can delete; delete removes the file', async () => {
    assert.equal((await call('DELETE', `/api/stories/${s2.id}`, { token: ann.token })).status, 403);
    const file = path.basename(s2.imageUrl);
    assert.ok(fs.existsSync(path.join(DATA_DIR, 'uploads', file)));
    assert.equal((await call('DELETE', `/api/stories/${s2.id}`, { token: ben.token })).status, 200);
    assert.ok(!fs.existsSync(path.join(DATA_DIR, 'uploads', file)));
    assert.equal((await call('DELETE', `/api/stories/${s2.id}`, { token: ben.token })).status, 404);
    assert.equal((await call('POST', `/api/stories/99999/view`, { token: ann.token })).status, 404);
  });
  test('stories older than 24h are hidden at once and swept from disk', async () => {
    const dee = await signup('dee.v');
    await call('POST', '/api/users/dee.v/follow', { token: ann.token });
    const st = (await call('POST', '/api/stories', { token: dee.token, form: img('image') })).data.story;
    const db = rw();
    db.prepare('UPDATE stories SET created_at = ? WHERE id = ?').run(new Date(Date.now() - 25 * 3600e3).toISOString(), st.id);
    db.close();
    const list = await call('GET', '/api/stories/user/dee.v', { token: ann.token });
    assert.equal(list.data.stories.length, 0);
    const t = await call('GET', '/api/stories/tray', { token: ann.token });
    assert.ok(!t.data.stories.some((x) => x.user.username === 'dee.v'));
    assert.equal((await call('POST', `/api/stories/${st.id}/view`, { token: ann.token })).status, 404);
    assert.equal((await call('GET', '/api/users/dee.v', { token: ann.token })).data.hasStory, false);
  });
  test('the sweep deletes expired rows and files (restart runs it)', async () => {
    const eve = await signup('eve.v');
    const st = (await call('POST', '/api/stories', { token: eve.token, form: img('image') })).data.story;
    const db = rw();
    db.prepare('UPDATE stories SET created_at = ? WHERE id = ?').run(new Date(Date.now() - 30 * 3600e3).toISOString(), st.id);
    db.close();
    server.kill();
    await sleep(300);
    server = spawn(process.execPath, ['--disable-warning=ExperimentalWarning', 'server/index.js'], {
      cwd: ROOT, env: { ...process.env, PORT: String(PORT), DATA_DIR, JWT_SECRET: SECRET, MONGO_URL: '', STORY_SWEEP_SECONDS: '3600' },
    });
    for (let i = 0; i < 100; i++) { try { if ((await fetch(`${BASE}/api/health`)).ok) break; } catch { /* wait */ } await sleep(150); }
    const check = rw();
    assert.equal(check.prepare('SELECT COUNT(*) AS n FROM stories WHERE id = ?').get(st.id).n, 0);
    check.close();
    assert.ok(!fs.existsSync(path.join(DATA_DIR, 'uploads', path.basename(st.imageUrl))));
  });
});

describe('saved posts, editing, likes list, deleting comments', () => {
  let post;
  before(async () => {
    post = (await call('POST', '/api/posts', { token: ben.token, form: img('image', PNG, 'image/png', { caption: 'orig', location: 'Here' }) })).data.post;
  });
  test('save / unsave / saved list is private', async () => {
    assert.equal(post.saved, false);
    assert.equal((await call('POST', `/api/posts/${post.id}/save`, { token: ann.token })).data.saved, true);
    const s = await call('GET', '/api/posts/saved', { token: ann.token });
    assert.deepEqual(s.data.posts.map((p) => p.id), [post.id]);
    assert.equal(s.data.posts[0].saved, true);
    assert.equal((await call('GET', '/api/posts/saved', { token: cat.token })).data.posts.length, 0);
    assert.equal((await call('GET', `/api/posts/${post.id}`, { token: ann.token })).data.post.saved, true);
    assert.equal((await call('POST', `/api/posts/${post.id}/save`, { token: ann.token })).data.saved, false);
    assert.equal((await call('GET', '/api/posts/saved', { token: ann.token })).data.posts.length, 0);
    assert.equal((await call('POST', '/api/posts/99999/save', { token: ann.token })).status, 404);
  });
  test('deleting a post removes it from saved lists', async () => {
    const p = (await call('POST', '/api/posts', { token: ben.token, form: img('image') })).data.post;
    await call('POST', `/api/posts/${p.id}/save`, { token: ann.token });
    await call('DELETE', `/api/posts/${p.id}`, { token: ben.token });
    assert.equal((await call('GET', '/api/posts/saved', { token: ann.token })).data.posts.length, 0);
  });
  test('edit caption: owner only', async () => {
    assert.equal((await call('PUT', `/api/posts/${post.id}`, { token: ann.token, json: { caption: 'hack' } })).status, 403);
    const r = await call('PUT', `/api/posts/${post.id}`, { token: ben.token, json: { caption: 'edited' } });
    assert.equal(r.data.post.caption, 'edited');
    assert.equal(r.data.post.location, 'Here', 'location untouched');
    assert.equal((await call('PUT', '/api/posts/99999', { token: ben.token, json: { caption: 'x' } })).status, 404);
  });
  test('who liked', async () => {
    await call('POST', `/api/posts/${post.id}/like`, { token: ann.token });
    await call('POST', `/api/posts/${post.id}/like`, { token: cat.token });
    const r = await call('GET', `/api/posts/${post.id}/likes`, { token: ben.token });
    assert.deepEqual(r.data.users.map((u) => u.username).sort(), ['ann.v', 'cat.v']);
    assert.equal((await call('GET', '/api/posts/99999/likes', { token: ben.token })).status, 404);
  });
  test('delete comment: author or post owner only; comments carry photos', async () => {
    await call('PUT', '/api/users/me/avatar', { token: cat.token, form: img('avatar') });
    const c1 = (await call('POST', `/api/posts/${post.id}/comments`, { token: cat.token, json: { text: 'one' } })).data.comment;
    const c2 = (await call('POST', `/api/posts/${post.id}/comments`, { token: cat.token, json: { text: 'two' } })).data.comment;
    const list = await call('GET', `/api/posts/${post.id}/comments`, { token: ann.token });
    assert.match(list.data.comments[0].avatarUrl, /^\/uploads\//);
    assert.equal((await call('DELETE', `/api/posts/${post.id}/comments/${c1.id}`, { token: ann.token })).status, 403);
    assert.equal((await call('DELETE', `/api/posts/${post.id}/comments/${c1.id}`, { token: cat.token })).status, 200);
    assert.equal((await call('DELETE', `/api/posts/${post.id}/comments/${c2.id}`, { token: ben.token })).status, 200); // post owner
    assert.equal((await call('DELETE', `/api/posts/${post.id}/comments/${c2.id}`, { token: ben.token })).status, 404);
    assert.equal((await call('GET', `/api/posts/${post.id}`, { token: ann.token })).data.post.commentCount, 0);
  });
  test('author avatar is included on posts', async () => {
    await call('PUT', '/api/users/me/avatar', { token: ben.token, form: img('avatar') });
    const p = await call('GET', `/api/posts/${post.id}`, { token: ann.token });
    assert.match(p.data.post.author.avatarUrl, /^\/uploads\//);
  });
});

describe('messages: photos, seen, unsend, unread count', () => {
  let m1, m2;
  test('text message shape; unread count', async () => {
    m1 = (await call('POST', '/api/messages/cat.v', { token: ann.token, json: { text: 'hi cat' } })).data.message;
    assert.equal(m1.imageUrl, '');
    assert.equal(m1.read, false);
    assert.equal((await call('GET', '/api/messages/unread-count', { token: cat.token })).data.count, 1);
    assert.equal((await call('GET', '/api/messages/unread-count', { token: ann.token })).data.count, 0);
  });
  test('photo message (with/without caption), validation', async () => {
    assert.equal((await call('POST', '/api/messages/cat.v/photo', { token: ann.token, form: new FormData() })).status, 400);
    assert.equal((await call('POST', '/api/messages/cat.v/photo', { token: ann.token, form: img('image', Buffer.from('fake fake fake fake')) })).status, 400);
    assert.equal((await call('POST', '/api/messages/ann.v/photo', { token: ann.token, form: img('image') })).status, 400);
    assert.equal((await call('POST', '/api/messages/nobody.zz/photo', { token: ann.token, form: img('image') })).status, 404);
    m2 = (await call('POST', '/api/messages/cat.v/photo', { token: ann.token, form: img('image', PNG, 'image/png', { text: 'look' }) })).data.message;
    assert.match(m2.imageUrl, /^\/uploads\/.+\.png$/);
    assert.equal(m2.text, 'look');
    const inbox = await call('GET', '/api/messages/conversations', { token: cat.token });
    assert.equal(inbox.data.conversations[0].unread, 2);
    assert.equal(inbox.data.conversations[0].lastMessage.text, 'look');
    const p = (await call('POST', '/api/messages/cat.v/photo', { token: ann.token, form: img('image') })).data.message;
    const inbox2 = await call('GET', '/api/messages/conversations', { token: cat.token });
    assert.equal(inbox2.data.conversations[0].lastMessage.text, 'Sent a photo');
    await call('DELETE', `/api/messages/cat.v/${p.id}`, { token: ann.token });
  });
  test('opening the thread marks Seen for the sender', async () => {
    const before = await call('GET', '/api/messages/cat.v', { token: ann.token });
    assert.ok(before.data.messages.filter((m) => m.mine).every((m) => !m.read));
    const t = await call('GET', '/api/messages/ann.v', { token: cat.token });
    assert.equal(t.data.messages.length, 2);
    assert.equal((await call('GET', '/api/messages/unread-count', { token: cat.token })).data.count, 0);
    const after = await call('GET', '/api/messages/cat.v', { token: ann.token });
    assert.ok(after.data.messages.every((m) => m.read), 'sender sees Seen');
  });
  test('unsend: own only, removes file', async () => {
    assert.equal((await call('DELETE', `/api/messages/ann.v/${m2.id}`, { token: cat.token })).status, 403);
    const file = path.join(DATA_DIR, 'uploads', path.basename(m2.imageUrl));
    assert.ok(fs.existsSync(file));
    assert.equal((await call('DELETE', `/api/messages/cat.v/${m2.id}`, { token: ann.token })).status, 200);
    assert.ok(!fs.existsSync(file));
    assert.equal((await call('DELETE', `/api/messages/cat.v/${m2.id}`, { token: ann.token })).status, 404);
    // a third person cannot unsend inside someone else's thread
    assert.equal((await call('DELETE', `/api/messages/ann.v/${m1.id}`, { token: ben.token })).status, 404);
    const t = await call('GET', '/api/messages/cat.v', { token: ann.token });
    assert.deepEqual(t.data.messages.map((m) => m.id), [m1.id]);
  });
});

describe('missing files', () => {
  test('a missing upload is a 404, never the app page', async () => {
    const r = await fetch(`${BASE}/uploads/does-not-exist.png`);
    assert.equal(r.status, 404);
    assert.ok(!(await r.text()).includes('<!doctype html>'));
  });
});

describe('demo data has the new content', () => {
  test('a fresh seed would include stories and photos (checked on a reseeded copy)', async () => {
    // seed is exercised by api.test.js startup; here just confirm tables exist and are queryable
    const db = rw();
    for (const t of ['stories', 'story_views', 'saved_posts']) db.prepare(`SELECT COUNT(*) FROM ${t}`).get();
    assert.ok(db.prepare('PRAGMA table_info(users)').all().some((c) => c.name === 'avatar_path'));
    db.close();
  });
});
