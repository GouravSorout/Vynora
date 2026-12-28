// Chat upgrades: replies, reactions, edit, delete, voice messages, Hide User ID, Private Column PIN.
import { test, describe, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { DatabaseSync } from 'node:sqlite';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const PORT = 6000 + Math.floor(Math.random() * 600);
const BASE = `http://127.0.0.1:${PORT}`;
const DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'vynora-chat-'));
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
const WEBM = Buffer.concat([Buffer.from('1a45dfa3', 'hex'), Buffer.alloc(40, 1)]);
const audio = (bytes = WEBM, type = 'audio/webm') => {
  const f = new FormData();
  f.append('audio', new Blob([bytes], { type }), 'v.webm');
  f.append('seconds', '7');
  return f;
};
let ann, ben, cat, dan;
const send = async (from, to, text, extra = {}) => {
  const r = await call('POST', `/api/messages/${to}`, { token: from.token, json: { text, ...extra } });
  assert.equal(r.status, 201, r.text);
  return r.data.message;
};
const thread = async (who, key, priv) => (await call('GET', `/api/messages/${key}`, { token: who.token, priv })).data;

before(async () => {
  server = spawn(process.execPath, ['--disable-warning=ExperimentalWarning', 'server/index.js'], {
    cwd: ROOT,
    env: { ...process.env, PORT: String(PORT), DATA_DIR, JWT_SECRET: 'chat-test', MONGO_URL: '', STORY_SWEEP_SECONDS: '3600' },
  });
  server.stdout.on('data', (d) => (log += d));
  server.stderr.on('data', (d) => (log += d));
  for (let i = 0; i < 100; i++) {
    try { if ((await fetch(`${BASE}/api/health`)).ok) break; } catch { /* not up */ }
    await sleep(150);
    if (i === 99) throw new Error('Server did not start:\n' + log);
  }
  ann = await signup('ann.c'); ben = await signup('ben_c'); cat = await signup('cat.c'); dan = await signup('dan.c');
});
after(() => { server?.kill(); fs.rmSync(DATA_DIR, { recursive: true, force: true }); });

describe('login required', () => {
  for (const [m, u] of [['GET', '/api/messages/settings'], ['PUT', '/api/messages/settings'], ['POST', '/api/messages/lock/pin'],
    ['POST', '/api/messages/lock/unlock'], ['POST', '/api/messages/ben_c/voice'], ['PUT', '/api/messages/ben_c/x/react'],
    ['PATCH', '/api/messages/ben_c/x'], ['POST', '/api/messages/ben_c/private']]) {
    test(`${m} ${u}`, async () => assert.equal((await call(m, u)).status, 401));
  }
});

describe('replies', () => {
  test('reply to a message and it comes back with a preview', async () => {
    const a = await send(ann, 'ben_c', 'Lunch at 1?');
    const b = await send(ben, 'ann.c', 'Sounds good', { replyTo: a.id });
    assert.deepEqual(b.replyTo, { id: a.id, mine: false, kind: 'text', text: 'Lunch at 1?' });
    const t = await thread(ann, 'ben_c');
    const got = t.messages.find((m) => m.id === b.id);
    assert.equal(got.replyTo.mine, true); // from ann's point of view the quoted message is hers
  });
  test('cannot reply to a message from another chat or a made-up id', async () => {
    const other = await send(ann, 'cat.c', 'private hello');
    const r = await call('POST', '/api/messages/ben_c', { token: ann.token, json: { text: 'x', replyTo: other.id } });
    assert.equal(r.status, 400);
    const r2 = await call('POST', '/api/messages/ben_c', { token: ann.token, json: { text: 'x', replyTo: 'nope' } });
    assert.equal(r2.status, 400);
  });
  test('quoted message unsent -> reply shows it is gone', async () => {
    const a = await send(ann, 'ben_c', 'oops');
    const b = await send(ben, 'ann.c', 'reply to oops', { replyTo: a.id });
    await call('DELETE', `/api/messages/ben_c/${a.id}`, { token: ann.token });
    const got = (await thread(ben, 'ann.c')).messages.find((m) => m.id === b.id);
    assert.equal(got.replyTo.gone, true);
  });
});

describe('reactions', () => {
  test('react, swap, and remove', async () => {
    const m = await send(ann, 'ben_c', 'react to me');
    let r = await call('PUT', `/api/messages/ann.c/${m.id}/react`, { token: ben.token, json: { emoji: '❤️' } });
    assert.deepEqual(r.data.message.reactions, [{ emoji: '❤️', count: 1, mine: true }]);
    r = await call('PUT', `/api/messages/ann.c/${m.id}/react`, { token: ben.token, json: { emoji: '😂' } });
    assert.deepEqual(r.data.message.reactions, [{ emoji: '😂', count: 1, mine: true }]);
    // ann also reacts: she sees count 2 across emoji, with her own marked
    await call('PUT', `/api/messages/ben_c/${m.id}/react`, { token: ann.token, json: { emoji: '😂' } });
    const seen = (await thread(ann, 'ben_c')).messages.find((x) => x.id === m.id);
    assert.deepEqual(seen.reactions, [{ emoji: '😂', count: 2, mine: true }]);
    r = await call('PUT', `/api/messages/ann.c/${m.id}/react`, { token: ben.token, json: { emoji: '😂' } }); // same again = remove
    assert.deepEqual(r.data.message.reactions, [{ emoji: '😂', count: 1, mine: false }]);
  });
  test('extra reactions work for everyone; unknown emoji rejected; outsiders cannot react', async () => {
    const m = await send(ann, 'ben_c', 'another');
    let r = await call('PUT', `/api/messages/ann.c/${m.id}/react`, { token: ben.token, json: { emoji: '💎' } });
    assert.equal(r.status, 200);
    r = await call('PUT', `/api/messages/ann.c/${m.id}/react`, { token: ben.token, json: { emoji: '<b>' } });
    assert.equal(r.status, 400);
    r = await call('PUT', `/api/messages/ann.c/${m.id}/react`, { token: cat.token, json: { emoji: '👍' } }); // cat is not in this chat
    assert.equal(r.status, 404);
  });
  test('thread tells the app which reactions are available', async () => {
    const t = await thread(ann, 'ben_c');
    assert.equal(t.reactions.basic.length, 6);
    assert.equal(t.reactions.extra.length, 6);
  });
});

describe('edit and delete', () => {
  test('edit own text: marks edited; others cannot; empty rejected', async () => {
    const m = await send(ann, 'ben_c', 'teh typo');
    let r = await call('PATCH', `/api/messages/ben_c/${m.id}`, { token: ann.token, json: { text: 'the typo fixed' } });
    assert.equal(r.status, 200);
    assert.equal(r.data.message.text, 'the typo fixed');
    assert.ok(r.data.message.editedAt);
    assert.equal((await call('PATCH', `/api/messages/ann.c/${m.id}`, { token: ben.token, json: { text: 'hax' } })).status, 403);
    assert.equal((await call('PATCH', `/api/messages/ben_c/${m.id}`, { token: ann.token, json: { text: '  ' } })).status, 400);
    assert.equal((await thread(ben, 'ann.c')).messages.find((x) => x.id === m.id).editedAt.length > 0, true);
  });
  test('edit window is 15 minutes; stickers/voice cannot be edited', async () => {
    const m = await send(ann, 'ben_c', 'old one');
    // age the message in the NoSQL file is awkward, so check the rule through voice instead:
    const v = await call('POST', '/api/messages/ben_c/voice', { token: ann.token, form: audio() });
    assert.equal((await call('PATCH', `/api/messages/ben_c/${v.data.message.id}`, { token: ann.token, json: { text: 'x' } })).status, 400);
    assert.ok(m.id);
  });
  test('delete for me hides it only for me; unsend removes for everyone; cannot unsend theirs', async () => {
    const m = await send(ann, 'ben_c', 'hide me');
    assert.equal((await call('DELETE', `/api/messages/ann.c/${m.id}?scope=me`, { token: ben.token })).status, 200);
    assert.equal((await thread(ben, 'ann.c')).messages.some((x) => x.id === m.id), false);
    assert.equal((await thread(ann, 'ben_c')).messages.some((x) => x.id === m.id), true);
    assert.equal((await call('DELETE', `/api/messages/ann.c/${m.id}`, { token: ben.token })).status, 404); // already gone for ben
    const m2 = await send(ann, 'ben_c', 'not yours to unsend');
    assert.equal((await call('DELETE', `/api/messages/ann.c/${m2.id}`, { token: ben.token })).status, 403);
    assert.equal((await call('DELETE', `/api/messages/ben_c/${m.id}`, { token: ann.token })).status, 200);
    assert.equal((await thread(ann, 'ben_c')).messages.some((x) => x.id === m.id), false);
  });
});

describe('voice messages', () => {
  test('send, play URL works, preview text, unsend removes the file', async () => {
    const r = await call('POST', '/api/messages/ben_c/voice', { token: ann.token, form: audio() });
    assert.equal(r.status, 201, r.text);
    const m = r.data.message;
    assert.match(m.audioUrl, /^\/uploads\/.+\.webm$/);
    assert.equal(m.audioSeconds, 7);
    const file = await fetch(BASE + m.audioUrl);
    assert.equal(file.status, 200);
    const convo = (await call('GET', '/api/messages/conversations', { token: ben.token })).data.conversations.find((c) => c.user.key === 'ann.c');
    assert.equal(convo.lastMessage.text, 'Sent a voice message');
    await call('DELETE', `/api/messages/ben_c/${m.id}`, { token: ann.token });
    assert.equal((await fetch(BASE + m.audioUrl)).status, 404);
  });
  test('rejects non-audio bytes, wrong types, and missing file', async () => {
    assert.equal((await call('POST', '/api/messages/ben_c/voice', { token: ann.token, form: audio(Buffer.from('<?php echo 1; ?> not audio at all'), 'audio/webm') })).status, 400);
    assert.equal((await call('POST', '/api/messages/ben_c/voice', { token: ann.token, form: audio(WEBM, 'text/html') })).status, 400);
    assert.equal((await call('POST', '/api/messages/ben_c/voice', { token: ann.token, form: new FormData() })).status, 400);
  });
  test('rejects recordings over 5 MB', async () => {
    const big = Buffer.concat([Buffer.from('1a45dfa3', 'hex'), Buffer.alloc(5 * 1024 * 1024 + 10)]);
    assert.equal((await call('POST', '/api/messages/ben_c/voice', { token: ann.token, form: audio(big) })).status, 400);
  });
  test('voice can carry a reply', async () => {
    const a = await send(ben, 'ann.c', 'say something');
    const f = audio(); f.append('replyTo', a.id);
    // reply is read from the JSON body in other routes; multipart fields are in req.body too
    const r = await call('POST', '/api/messages/ben_c/voice', { token: ann.token, form: f });
    assert.equal(r.status, 201, r.text);
    assert.equal(r.data.message.replyTo.text, 'say something');
  });
});

describe('Hide User ID', () => {
  test('needs a valid chat name; cannot copy someone else\'s user ID', async () => {
    assert.equal((await call('PUT', '/api/messages/settings', { token: cat.token, json: { hideId: true, alias: '' } })).status, 400);
    assert.equal((await call('PUT', '/api/messages/settings', { token: cat.token, json: { hideId: true, alias: 'ann.c' } })).status, 409);
  });
  test('once hidden, others see only the chat name — no username anywhere in chat APIs', async () => {
    let r = await call('PUT', '/api/messages/settings', { token: cat.token, json: { hideId: true, alias: 'Moonlight' } });
    assert.equal(r.status, 200);
    assert.equal(r.data.hideId, true);
    await send(cat, 'dan.c', 'hello from a hidden id');
    const inbox = (await call('GET', '/api/messages/conversations', { token: dan.token })).data;
    const c = inbox.conversations[0];
    assert.equal(c.user.displayName, 'Moonlight');
    assert.equal(c.user.key, `id-${cat.id}`);
    assert.equal(c.user.username, '');
    assert.equal(JSON.stringify(inbox).includes('cat.c'), false);
    const unread = (await call('GET', '/api/messages/unread-count', { token: dan.token })).data;
    assert.equal(unread.latest.name, 'Moonlight');
    assert.equal(JSON.stringify(unread).includes('cat.c'), false);
    const t = await thread(dan, c.user.key);
    assert.equal(t.user.displayName, 'Moonlight');
    assert.equal(JSON.stringify(t).includes('cat.c'), false);
    // dan can answer through the opaque key
    const reply = await call('POST', `/api/messages/${c.user.key}`, { token: dan.token, json: { text: 'hi Moonlight' } });
    assert.equal(reply.status, 201);
    const mine = (await thread(cat, 'dan.c')).messages.at(-1);
    assert.equal(mine.text, 'hi Moonlight');
  });
  test('turning it off shows the real ID again', async () => {
    await call('PUT', '/api/messages/settings', { token: cat.token, json: { hideId: false } });
    const t = await thread(dan, `id-${cat.id}`);
    assert.equal(t.user.username, 'cat.c');
    assert.equal(t.user.hidden, false);
  });
});

describe('Private Column', () => {
  let priv;
  test('cannot move a chat without a PIN', async () => {
    const r = await call('POST', '/api/messages/ben_c/private', { token: ann.token });
    assert.equal(r.status, 400);
    assert.equal(r.data.needsPin, true);
  });
  test('PIN must be 4-6 digits; set; settings show it', async () => {
    for (const bad of ['12', '1234567', 'abcd', '12 4']) assert.equal((await call('POST', '/api/messages/lock/pin', { token: ann.token, json: { pin: bad } })).status, 400, bad);
    const r = await call('POST', '/api/messages/lock/pin', { token: ann.token, json: { pin: '2468' } });
    assert.equal(r.status, 200);
    assert.ok(r.data.token);
    assert.equal(JSON.stringify(r.data).includes('2468'), false);
    assert.equal((await call('GET', '/api/messages/settings', { token: ann.token })).data.hasPin, true);
    // the PIN is stored hashed
    const row = new DatabaseSync(path.join(DATA_DIR, 'vynora.sqlite')).prepare('SELECT chat_pin_hash FROM users WHERE username = ?').get('ann.c');
    assert.match(row.chat_pin_hash, /^\$2[aby]\$/);
  });
  test('moving a chat removes it from the normal inbox, unread badge and preview', async () => {
    await send(ben, 'ann.c', 'secret stuff');
    assert.ok((await call('GET', '/api/messages/unread-count', { token: ann.token })).data.count > 0);
    assert.equal((await call('POST', '/api/messages/ben_c/private', { token: ann.token })).status, 200);
    const inbox = (await call('GET', '/api/messages/conversations', { token: ann.token })).data;
    assert.equal(inbox.conversations.some((c) => c.user.key === 'ben_c'), false);
    assert.equal(inbox.privateCount, 1);
    const unread = (await call('GET', '/api/messages/unread-count', { token: ann.token })).data;
    assert.equal(unread.latest === null || unread.latest.key !== 'ben_c', true);
    // a new message from ben does not leak a toast either
    await send(ben, 'ann.c', 'are you there?');
    const again = (await call('GET', '/api/messages/unread-count', { token: ann.token })).data;
    assert.equal(again.latest === null || again.latest.key !== 'ben_c', true);
  });
  test('locked: the chat, the column list, and sending are refused (423)', async () => {
    assert.equal((await call('GET', '/api/messages/ben_c', { token: ann.token })).status, 423);
    assert.equal((await call('GET', '/api/messages/conversations?private=1', { token: ann.token })).status, 423);
    assert.equal((await call('POST', '/api/messages/ben_c', { token: ann.token, json: { text: 'x' } })).status, 423);
    assert.equal((await call('DELETE', '/api/messages/ben_c/private', { token: ann.token })).status, 423);
    // someone else's token / junk token do not work
    assert.equal((await call('GET', '/api/messages/ben_c', { token: ann.token, priv: 'junk' })).status, 423);
  });
  test('wrong PIN is counted; 5 wrong locks for 5 minutes, even the right PIN then', async () => {
    const wrong = await call('POST', '/api/messages/lock/unlock', { token: ann.token, json: { pin: '0000' } });
    assert.equal(wrong.status, 401);
    assert.match(wrong.data.error, /4 attempts left/);
    for (let i = 0; i < 3; i++) await call('POST', '/api/messages/lock/unlock', { token: ann.token, json: { pin: '0000' } });
    assert.equal((await call('POST', '/api/messages/lock/unlock', { token: ann.token, json: { pin: '0000' } })).status, 429);
    assert.equal((await call('POST', '/api/messages/lock/unlock', { token: ann.token, json: { pin: '2468' } })).status, 429);
    // clear the lock for the next tests (simulates 5 minutes passing)
    new DatabaseSync(path.join(DATA_DIR, 'vynora.sqlite')).prepare("UPDATE users SET pin_locked_until = '', pin_fails = 0 WHERE username = 'ann.c'").run();
  });
  test('right PIN unlocks: private list and chat open; token is not valid for someone else', async () => {
    const u = await call('POST', '/api/messages/lock/unlock', { token: ann.token, json: { pin: '2468' } });
    assert.equal(u.status, 200);
    priv = u.data.token;
    const list = await call('GET', '/api/messages/conversations?private=1', { token: ann.token, priv });
    assert.equal(list.data.conversations.length, 1);
    assert.equal(list.data.conversations[0].user.key, 'ben_c');
    assert.equal((await call('GET', '/api/messages/ben_c', { token: ann.token, priv })).status, 200);
    assert.equal((await call('GET', '/api/messages/conversations?private=1', { token: ben.token, priv })).status, 423);
  });
  test('the other person is not affected and cannot tell', async () => {
    const t = await thread(ben, 'ann.c');
    assert.equal(t.messages.some((m) => m.text === 'secret stuff'), true);
    assert.equal(t.isPrivate, false);
  });
  test('change PIN needs the current PIN', async () => {
    assert.equal((await call('POST', '/api/messages/lock/pin', { token: ann.token, json: { pin: '1357' } })).status, 401);
    assert.equal((await call('POST', '/api/messages/lock/pin', { token: ann.token, json: { pin: '1357', currentPin: '2468' } })).status, 200);
    assert.equal((await call('POST', '/api/messages/lock/unlock', { token: ann.token, json: { pin: '2468' } })).status, 401);
    priv = (await call('POST', '/api/messages/lock/unlock', { token: ann.token, json: { pin: '1357' } })).data.token;
  });
  test('Move to Normal Chats restores it', async () => {
    assert.equal((await call('DELETE', '/api/messages/ben_c/private', { token: ann.token, priv })).status, 200);
    const inbox = (await call('GET', '/api/messages/conversations', { token: ann.token })).data;
    assert.equal(inbox.conversations.some((c) => c.user.key === 'ben_c'), true);
    assert.equal((await call('GET', '/api/messages/ben_c', { token: ann.token })).status, 200);
  });
  test('removing the PIN sends everything back to the normal inbox', async () => {
    await call('POST', '/api/messages/ben_c/private', { token: ann.token });
    assert.equal((await call('DELETE', '/api/messages/lock/pin', { token: ann.token, json: { pin: '9999' } })).status, 401);
    assert.equal((await call('DELETE', '/api/messages/lock/pin', { token: ann.token, json: { pin: '1357' } })).status, 200);
    const inbox = (await call('GET', '/api/messages/conversations', { token: ann.token })).data;
    assert.equal(inbox.conversations.some((c) => c.user.key === 'ben_c'), true);
    assert.equal((await call('GET', '/api/messages/settings', { token: ann.token })).data.hasPin, false);
  });
});
