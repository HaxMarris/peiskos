// The parts that are worked out from a hearth's whole history (unread counts, the conversation list,
// the number on the app icon, who gets told about a change): the same answers however long it gets.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { WebSocket } from 'ws';
import { openDb } from '../src/db.ts';
import { createApp } from '../src/app.ts';
import { caller, listening } from './helpers.ts';

const db = openDb(':memory:');
// Stands in for a browser's push service.
const pushes: string[] = [];
const pushService = createServer((req, res) => { pushes.push(req.url!); res.writeHead(201).end(); });
await new Promise<void>((r) => pushService.listen(0, r));
const pushHost = `localhost:${(pushService.address() as AddressInfo).port}`;
const app = createApp({ db, publicDir: '/nonexistent', pushHosts: [pushHost] });
let base = '';
listening(app, (url) => (base = url));
const call = caller(() => base);
test.after(() => pushService.close());

const signUp = async (username: string) => (await call('/api/register', { body: { username, password: 'password1' } })).data;
/** Puts messages straight in the database, as if sent over the last while. */
const say = (channelId: number, authorId: number, count: number, at = Date.now(), mention?: number) => {
  for (let i = 0; i < count; i++) {
    const id = Number(db.prepare('INSERT INTO messages (channel_id, author_id, content, created_at) VALUES (?, ?, ?, ?)').run(channelId, authorId, `m${i}`, at).lastInsertRowid);
    if (mention) db.prepare('INSERT INTO mentions (message_id, user_id) VALUES (?, ?)').run(id, mention);
  }
};

const max = await new Promise<any>((resolve) => test('a hearth with two people', async () => {
  const host = await signUp('max');
  const sam = await signUp('sam');
  const hearth = (await call('/api/servers', { body: { name: 'Den' }, token: host.token })).data;
  resolve({ host, sam, hearth, room: hearth.channels[0].id });
}));
const { host, sam, hearth, room } = max;

const roomFor = async (token: string) =>
  (await call('/api/servers', { token })).data.find((s: any) => s.id === hearth.id).channels.find((c: any) => c.id === room);

test('unread counts start from when someone joined, in a room they never opened', async () => {
  say(room, host.user.id, 30, Date.now() - 60_000);
  const last = (db.prepare('SELECT MAX(id) AS id FROM messages').get() as { id: number }).id;
  await call('/api/join', { body: { inviteCode: hearth.inviteCode }, token: sam.token });
  let seen = await roomFor(sam.token);
  assert.deepEqual([seen.lastReadId, seen.unread, seen.mentions], [last, 0, 0]);

  say(room, host.user.id, 5, Date.now() + 1000);
  say(room, host.user.id, 2, Date.now() + 1000, sam.user.id);
  seen = await roomFor(sam.token);
  assert.deepEqual([seen.lastReadId, seen.unread, seen.mentions], [last, 7, 2]);
});

test('counts stop at 100, and mentions past the first 100 unread still count', async () => {
  say(room, host.user.id, 150, Date.now() + 1000);
  say(room, host.user.id, 3, Date.now() + 1000, sam.user.id);
  const seen = await roomFor(sam.token);
  assert.deepEqual([seen.unread, seen.mentions], [100, 5]);
  await call(`/api/channels/${room}/read`, { body: { lastReadId: 1e9 }, token: sam.token });
  const read = await roomFor(sam.token);
  assert.deepEqual([read.unread, read.mentions], [0, 0]);
});

test('each conversation shows its own newest message, and one with none shows nothing', async () => {
  const ana = await signUp('ana');
  await call('/api/join', { body: { inviteCode: hearth.inviteCode }, token: ana.token });
  const withSam = (await call('/api/dms', { body: { userId: sam.user.id }, token: host.token })).data;
  const withAna = (await call('/api/dms', { body: { userId: ana.user.id }, token: host.token })).data;
  await call(`/api/channels/${withSam.channels[0].id}/messages`, { body: { content: 'first' }, token: host.token });
  await call(`/api/channels/${withSam.channels[0].id}/messages`, { body: { content: 'second' }, token: sam.token });
  say(room, host.user.id, 20);
  const list = (await call('/api/dms', { token: host.token })).data;
  assert.equal(list.find((d: any) => d.id === withSam.id).last.text, 'second');
  assert.equal(list.find((d: any) => d.id === withAna.id).last, null);
});

test('a change to a hearth reaches the people connected, each with their own view of it', async () => {
  const quiet = (await call(`/api/servers/${hearth.id}/channels`, { body: { name: 'hosts-only', private: true }, token: host.token })).data;
  assert.ok(quiet);
  const open = (token: string) => new Promise<{ ws: WebSocket; updates: any[] }>((resolve) => {
    const updates: any[] = [];
    const ws = new WebSocket(`${base.replace('http', 'ws')}/ws?token=${token}`);
    ws.on('message', (raw) => { const e = JSON.parse(String(raw)); if (e.type === 'server_updated') updates.push(e.server); });
    ws.on('open', () => resolve({ ws, updates }));
  });
  const a = await open(host.token), b = await open(sam.token);
  await call(`/api/servers/${hearth.id}`, { method: 'PATCH', body: { name: 'Cabin' }, token: host.token });
  for (let i = 0; i < 40 && !(a.updates.length && b.updates.length); i++) await new Promise((r) => setTimeout(r, 25));
  a.ws.close(); b.ws.close();
  const names = (s: any) => s.channels.map((c: any) => c.name);
  assert.equal(a.updates.at(-1).name, 'Cabin');
  assert.ok(names(a.updates.at(-1)).includes('hosts-only'));
  assert.ok(!names(b.updates.at(-1)).includes('hosts-only'));
  // The same people, with the same standing, for both.
  assert.deepEqual(a.updates.at(-1).members, b.updates.at(-1).members);
  assert.equal(a.updates.at(-1).members.find((m: any) => m.id === host.user.id).role, 'host');
});
