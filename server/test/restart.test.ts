// Restarting Peiskos (an update) while friends are at a fire: they stay seated, keep their
// fireside chat, and the hearth isn't told again that they've gathered. Crashes go on the admin list.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { AddressInfo } from 'node:net';
import { createServer, type Server } from 'node:http';
import { WebSocket } from 'ws';
import { openDb } from '../src/db.ts';
import { createApp, type RestartState } from '../src/app.ts';
import { caller } from './helpers.ts';

// A stand-in for LiveKit's API: who it has in each room.
const inLiveKit = new Map<string, string[]>();
const fakeLiveKit = createServer((req, res) => {
  let raw = '';
  req.on('data', (c) => (raw += c));
  req.on('end', () => {
    const method = req.url!.split('/').pop();
    const body = raw ? JSON.parse(raw) : {};
    const out = method === 'ListRooms' ? { rooms: [...inLiveKit.keys()].map((name) => ({ name })) }
      : method === 'ListParticipants' ? { participants: (inLiveKit.get(body.room) ?? []).map((identity) => ({ identity })) }
      : {};
    res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify(out));
  });
});
const voice = { apiKey: 'devkey', apiSecret: 'a-secret-that-is-at-least-32-characters-long', apiUrl: '' };
const dbFile = join(mkdtempSync(join(tmpdir(), 'peiskos-restart-')), 'chat.db');
const running: Server[] = [];
let base = '';
const call = caller(() => base);

type App = Server & { saveForRestart: () => RestartState; sayRestarting: () => void; sweepFires: () => Promise<void> };
async function start(restored?: RestartState) {
  if (!voice.apiUrl) {
    await new Promise<void>((r) => fakeLiveKit.listen(0, r));
    voice.apiUrl = `http://localhost:${(fakeLiveKit.address() as AddressInfo).port}`;
  }
  const app = createApp({ db: openDb(dbFile), publicDir: '/nonexistent', voice, restored }) as App;
  await new Promise<void>((r) => app.listen(0, r));
  running.push(app);
  base = `http://localhost:${(app.address() as AddressInfo).port}`;
  return app;
}
after(() => {
  fakeLiveKit.close();
  for (const app of running) { app.closeAllConnections(); app.close(); }
});

async function socket(token: string) {
  const ws = new WebSocket(`${base.replace('http', 'ws')}/ws?token=${token}`);
  const events: any[] = [];
  let closed: number | undefined;
  ws.on('message', (raw) => events.push(JSON.parse(String(raw))));
  ws.on('close', (code) => { closed = code; });
  const next = async (pred: (e: any) => boolean) => {
    for (let i = 0; i < 100; i++) {
      const at = events.findIndex(pred);
      if (at >= 0) return events.splice(at, 1)[0];
      await new Promise((r) => setTimeout(r, 20));
    }
    throw new Error('timed out waiting for event');
  };
  const send = (msg: unknown) => ws.send(JSON.stringify(msg));
  await next((e) => e.type === 'ready');
  return { ws, events, next, send, closed: () => closed };
}

test('a restart keeps the people at a fire, their chat, and stays quiet about the gathering', async () => {
  const first = await start();
  const reg = async (username: string) => (await call('/api/register', { body: { username, password: 'password1' } })).data;
  const [host, bob, carol] = [await reg('host'), await reg('bob'), await reg('carol')];
  const hearth = (await call('/api/servers', { body: { name: 'Den' }, token: host.token })).data;
  for (const p of [bob, carol]) await call('/api/join', { body: { inviteCode: hearth.inviteCode }, token: p.token });
  const s = (await call(`/api/servers/${hearth.id}/channels`, { body: { name: 'Campfire', kind: 'voice' }, token: host.token })).data;
  const fire = s.channels.find((c: any) => c.kind === 'voice').id;

  const h = await socket(host.token);
  const b = await socket(bob.token);
  const c = await socket(carol.token);
  h.send({ type: 'voice_join', channelId: fire });
  await h.next((e) => e.type === 'fireside_history');
  b.send({ type: 'voice_join', channelId: fire });
  await b.next((e) => e.type === 'fireside_history');
  await c.next((e) => e.type === 'fire_gathered');
  b.send({ type: 'fireside_send', content: 'still here?' });
  await b.next((e) => e.type === 'fireside');

  // Stopping: apps are told it's a restart, and nobody is taken off the fire on the way out.
  const saved = first.saveForRestart();
  first.sayRestarting();
  await new Promise((r) => setTimeout(r, 100));
  assert.equal(b.closed(), 1012);
  assert.deepEqual(saved.fireside.find(([id]) => id === fire)?.[1].map((m: any) => m.content), ['still here?']);
  first.closeAllConnections();
  first.close();

  // The fire was busy as Peiskos stopped, so it counts as announced already.
  assert.ok(saved.nudged.some(([id]) => id === fire));

  // LiveKit still has them; the next Peiskos seats them before their apps are back.
  inLiveKit.set(`room-${fire}`, [String(host.user.id), String(bob.user.id)]);
  const second = await start(saved);
  const c2 = await socket(carol.token);
  await second.sweepFires();
  await c2.next((e) => e.type === 'voice_state' && e.channelId === fire && e.userIds.length === 2);
  const b2 = await socket(bob.token);
  b2.send({ type: 'voice_join', channelId: fire });
  const history = await b2.next((e) => e.type === 'fireside_history');
  assert.deepEqual(history.messages.map((m: any) => m.content), ['still here?']);
  await new Promise((r) => setTimeout(r, 100));
  assert.ok(!c2.events.some((e) => e.type === 'fire_gathered'), 'the hearth heard about this gathering before the restart');

  // A new message doesn't reuse the id of one from before.
  b2.send({ type: 'fireside_send', content: 'yes' });
  const sent = await b2.next((e) => e.type === 'fireside');
  assert.ok(sent.message.id > history.messages[0].id);
  for (const ws of [h.ws, b.ws, c.ws, c2.ws, b2.ws]) ws.close();
});

test("apps can't file a crash report as the server's own", async () => {
  await call('/api/errors', { body: { message: 'made up', where: 'server' } });
  const db = openDb(dbFile);
  const row = db.prepare("SELECT where_at FROM client_errors WHERE message = 'made up'").get() as { where_at: string };
  assert.equal(row.where_at, 'app');
  db.close();
});
