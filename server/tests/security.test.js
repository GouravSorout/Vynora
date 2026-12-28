// Login throttling, session revocation, default secret handling, headers.
import { test, describe, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const PORT = 7400 + Math.floor(Math.random() * 500);
const BASE = `http://127.0.0.1:${PORT}`;
const DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'vynora-sec-'));
let server, log = '';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function call(method, url, { token, json } = {}) {
  const h = {};
  if (token) h.Authorization = `Bearer ${token}`;
  if (json) h['Content-Type'] = 'application/json';
  const res = await fetch(BASE + url, { method, headers: h, body: json ? JSON.stringify(json) : undefined });
  const t = await res.text();
  let data; try { data = JSON.parse(t); } catch { data = t; }
  return { status: res.status, data, headers: res.headers };
}
const register = (u, extra = {}) => call('POST', '/api/auth/register', { json: { username: u, password: 'secret123', fullName: u, ...extra } });
const login = (u, p) => call('POST', '/api/auth/login', { json: { username: u, password: p } });

before(async () => {
  const env = { ...process.env, PORT: String(PORT), DATA_DIR, MONGO_URL: '', STORY_SWEEP_SECONDS: '3600', SIGNUP_LIMIT_PER_HOUR: '5' };
  delete env.JWT_SECRET; // prove that no well-known default is used
  server = spawn(process.execPath, ['--disable-warning=ExperimentalWarning', 'server/index.js'], { cwd: ROOT, env });
  server.stdout.on('data', (d) => (log += d)); server.stderr.on('data', (d) => (log += d));
  for (let i = 0; i < 100; i++) {
    try { if ((await fetch(`${BASE}/api/health`)).ok) break; } catch { /* not up */ }
    await sleep(150);
    if (i === 99) throw new Error('Server did not start:\n' + log);
  }
});
after(() => { server?.kill(); fs.rmSync(DATA_DIR, { recursive: true, force: true }); });

describe('security', () => {
  test('no JWT_SECRET set: a random secret is created, and the old well-known default cannot forge a login', async () => {
    const a = await register('sec_a');
    assert.equal(a.status, 201);
    assert.ok(fs.readFileSync(path.join(DATA_DIR, 'jwt-secret'), 'utf8').length >= 64);
    const { default: jwt } = await import('jsonwebtoken');
    const forged = jwt.sign({ id: a.data.user.id, username: 'sec_a' }, 'vynora-dev-secret-change-me');
    assert.equal((await call('GET', '/api/auth/me', { token: forged })).status, 401);
    assert.equal((await call('GET', '/api/auth/me', { token: a.data.token })).status, 200);
  });

  test('security headers present, no x-powered-by', async () => {
    const r = await call('GET', '/api/health');
    assert.equal(r.headers.get('x-content-type-options'), 'nosniff');
    assert.equal(r.headers.get('x-frame-options'), 'SAMEORIGIN');
    assert.equal(r.headers.get('x-powered-by'), null);
  });

  test('8 wrong passwords lock that account for this device; the right password is refused while locked', async () => {
    await register('sec_b');
    for (let i = 0; i < 8; i++) assert.equal((await login('sec_b', 'wrong' + i)).status, 401);
    const locked = await login('sec_b', 'secret123');
    assert.equal(locked.status, 429);
    assert.match(locked.data.error, /Too many wrong passwords/);
    assert.ok(locked.data.retryAfter > 0);
    // other accounts are not affected
    assert.equal((await login('sec_a', 'secret123')).status, 200);
  });

  test('sign-ups per device are limited', async () => {
    let last;
    for (let i = 0; i < 6; i++) last = await register('sec_x' + i);
    assert.equal(last.status, 429);
  });

  test('changing the password logs out other devices; the new token works', async () => {
    const old = (await login('sec_a', 'secret123')).data.token;
    const r = await call('PUT', '/api/auth/password', { token: old, json: { currentPassword: 'secret123', newPassword: 'newsecret456' } });
    assert.equal(r.status, 200);
    assert.equal((await call('GET', '/api/auth/me', { token: old })).status, 401);
    assert.equal((await call('GET', '/api/auth/me', { token: r.data.token })).status, 200);
    assert.equal((await login('sec_a', 'newsecret456')).status, 200);
  });

  test('"log out of all devices" revokes every token', async () => {
    const t1 = (await login('sec_a', 'newsecret456')).data.token;
    const t2 = (await login('sec_a', 'newsecret456')).data.token;
    assert.equal((await call('POST', '/api/auth/logout-all', { token: t1 })).status, 200);
    assert.equal((await call('GET', '/api/auth/me', { token: t1 })).status, 401);
    assert.equal((await call('GET', '/api/auth/me', { token: t2 })).status, 401);
    assert.equal((await call('POST', '/api/auth/logout-all')).status, 401);
    assert.equal((await login('sec_a', 'newsecret456')).status, 200);
  });
});
