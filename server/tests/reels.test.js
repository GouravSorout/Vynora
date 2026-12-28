// Reels: upload, feed, like, save, comments, views, delete, validation.
import { test, describe, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { DatabaseSync } from 'node:sqlite';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const PORT = 6700 + Math.floor(Math.random() * 600);
const BASE = `http://127.0.0.1:${PORT}`;
const DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'vynora-reels-'));
let server, log = '';

async function call(method, url, { token, json, form, priv } = {}) {
  const h = {};
  if (token) h.Authorization = `Bearer ${token}`;
  if (priv) h['x-private-token'] = priv;
  let body;
  if (json !== undefined) { h['Content-Type'] = 'application/json'; body = JSON.stringify(json); } else if (form) body = form;
  const res = await fetch(BASE + url, { method, headers: h, body });
  const text = await res.text();
  let data; try { data = JSON.parse(text); } catch { data = text; }
  return { status: res.status, data, text };
}
const signup = async (username) => {
  const r = await call('POST', '/api/auth/register', { json: { username, password: 'secret123', fullName: username } });
  assert.equal(r.status, 201, r.text);
  return { token: r.data.token, id: r.data.user.id };
};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const MP4 = Buffer.concat([Buffer.from([0, 0, 0, 24]), Buffer.from('ftypisom'), Buffer.alloc(60, 2)]);
const vid = (bytes = MP4, type = 'video/mp4', extra = {}) => {
  const f = new FormData();
  f.append('video', new Blob([bytes], { type }), 'r.mp4');
  for (const [k, v] of Object.entries(extra)) f.append(k, v);
  return f;
};
let ann, ben;
before(async () => {
  server = spawn(process.execPath, ['--disable-warning=ExperimentalWarning', 'server/index.js'], {
    cwd: ROOT, env: { ...process.env, PORT: String(PORT), DATA_DIR, JWT_SECRET: 'reel-test', MONGO_URL: '', STORY_SWEEP_SECONDS: '3600' },
  });
  server.stdout.on('data', (d) => (log += d)); server.stderr.on('data', (d) => (log += d));
  for (let i = 0; i < 100; i++) {
    try { if ((await fetch(`${BASE}/api/health`)).ok) break; } catch { /* not up */ }
    await sleep(150);
    if (i === 99) throw new Error('Server did not start:\n' + log);
  }
  ann = await signup('ann.r'); ben = await signup('ben_r');
});
after(() => { server?.kill(); fs.rmSync(DATA_DIR, { recursive: true, force: true }); });

describe('reels', () => {
  let reel;
  test('login required', async () => {
    for (const [m, u] of [['GET', '/api/reels/feed'], ['POST', '/api/reels'], ['POST', '/api/reels/1/like'], ['GET', '/api/reels/1/comments']]) {
      assert.equal((await call(m, u)).status, 401, u);
    }
  });
  test('upload validates type, bytes, size and length', async () => {
    assert.equal((await call('POST', '/api/reels', { token: ann.token, form: new FormData() })).status, 400);
    assert.equal((await call('POST', '/api/reels', { token: ann.token, form: vid(MP4, 'image/png') })).status, 400);
    assert.equal((await call('POST', '/api/reels', { token: ann.token, form: vid(Buffer.from('<html>not a video at all</html>')) })).status, 400);
    assert.equal((await call('POST', '/api/reels', { token: ann.token, form: vid(MP4, 'video/mp4', { duration: '120' }) })).status, 400);
    const big = Buffer.concat([MP4, Buffer.alloc(30 * 1024 * 1024 + 10)]);
    assert.equal((await call('POST', '/api/reels', { token: ann.token, form: vid(big) })).status, 400);
  });
  test('upload ok, file is served, appears in feed / user list / single', async () => {
    const r = await call('POST', '/api/reels', { token: ann.token, form: vid(MP4, 'video/mp4', { caption: 'my first reel', duration: '12' }) });
    assert.equal(r.status, 201, r.text);
    reel = r.data.reel;
    assert.match(reel.videoUrl, /^\/uploads\/.+\.mp4$/);
    assert.equal(reel.caption, 'my first reel');
    assert.equal(reel.isMine, true);
    assert.equal((await fetch(BASE + reel.videoUrl)).status, 200);
    const feed = (await call('GET', '/api/reels/feed', { token: ben.token })).data.reels;
    assert.equal(feed[0].id, reel.id);
    assert.equal(feed[0].isMine, false);
    assert.equal((await call('GET', '/api/reels/user/ann.r', { token: ben.token })).data.reels.length, 1);
    assert.equal((await call('GET', `/api/reels/${reel.id}`, { token: ben.token })).data.reel.author.username, 'ann.r');
    assert.equal((await call('GET', '/api/reels/9999', { token: ben.token })).status, 404);
    assert.equal((await call('GET', '/api/users/ann.r', { token: ben.token })).data.reelCount, 1);
  });
  test('like and save toggle, counts correct, saved list', async () => {
    let r = await call('POST', `/api/reels/${reel.id}/like`, { token: ben.token });
    assert.deepEqual(r.data, { liked: true, likeCount: 1 });
    r = await call('POST', `/api/reels/${reel.id}/like`, { token: ann.token });
    assert.equal(r.data.likeCount, 2);
    r = await call('POST', `/api/reels/${reel.id}/like`, { token: ben.token });
    assert.deepEqual(r.data, { liked: false, likeCount: 1 });
    assert.equal((await call('POST', `/api/reels/${reel.id}/save`, { token: ben.token })).data.saved, true);
    assert.equal((await call('GET', '/api/reels/saved', { token: ben.token })).data.reels.length, 1);
    assert.equal((await call('GET', '/api/reels/saved', { token: ann.token })).data.reels.length, 0);
    assert.equal((await call('POST', `/api/reels/${reel.id}/save`, { token: ben.token })).data.saved, false);
    assert.equal((await call('POST', '/api/reels/9999/like', { token: ben.token })).status, 404);
  });
  test('views count once per person', async () => {
    await call('POST', `/api/reels/${reel.id}/view`, { token: ben.token });
    await call('POST', `/api/reels/${reel.id}/view`, { token: ben.token });
    const r = await call('POST', `/api/reels/${reel.id}/view`, { token: ann.token });
    assert.equal(r.data.viewCount, 2);
  });
  test('comments: add, list, validation, delete rules', async () => {
    assert.equal((await call('POST', `/api/reels/${reel.id}/comments`, { token: ben.token, json: { text: '  ' } })).status, 400);
    const c = (await call('POST', `/api/reels/${reel.id}/comments`, { token: ben.token, json: { text: 'nice one!' } })).data.comment;
    const c2 = (await call('POST', `/api/reels/${reel.id}/comments`, { token: ann.token, json: { text: 'thanks' } })).data.comment;
    assert.equal((await call('GET', `/api/reels/${reel.id}/comments`, { token: ann.token })).data.comments.length, 2);
    assert.equal((await call('GET', `/api/reels/${reel.id}`, { token: ann.token })).data.reel.commentCount, 2);
    assert.equal((await call('DELETE', `/api/reels/${reel.id}/comments/${c2.id}`, { token: ben.token })).status, 403);
    assert.equal((await call('DELETE', `/api/reels/${reel.id}/comments/${c.id}`, { token: ann.token })).status, 200); // reel owner may
    assert.equal((await call('DELETE', `/api/reels/${reel.id}/comments/${c2.id}`, { token: ann.token })).status, 200);
  });
  test('only the owner can delete; file is removed', async () => {
    assert.equal((await call('DELETE', `/api/reels/${reel.id}`, { token: ben.token })).status, 403);
    assert.equal((await call('DELETE', `/api/reels/${reel.id}`, { token: ann.token })).status, 200);
    await sleep(100);
    assert.equal((await fetch(BASE + reel.videoUrl)).status, 404);
    assert.equal((await call('GET', `/api/reels/${reel.id}`, { token: ann.token })).status, 404);
  });
});
