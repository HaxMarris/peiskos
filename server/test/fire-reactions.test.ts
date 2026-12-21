import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { WebSocket } from 'ws';
import { openDb } from '../src/db.ts';
import { createApp } from '../src/app.ts';
import { caller } from './helpers.ts';

// LiveKit's API only has to answer (a timeout tells it who can speak).
const fakeLiveKit = createServer((_req, res) => res.writeHead(200, { 'content-type': 'application/json' }).end('{}'));
const voice = { apiKey: 'devkey', apiSecret: 'a-secret-that-is-at-least-32-characters-long', apiUrl: '' };
let app: Server;
let base = '';
before(async () => {
  await new Promise<void>((r) => fakeLiveKit.listen(0, r));
  voice.apiUrl = `http://localhost:${(fakeLiveKit.address() as AddressInfo).port}`;
  app = createApp({ db: openDb(':memory:'), publicDir: '/nonexistent', voice });
  await new Promise<void>((r) => app.listen(0, r));
  base = `http://localhost:${(app.address() as AddressInfo).port}`;
});
after(() => {
  fakeLiveKit.close();
  app.closeAllConnections();
  app.close();
});

const call = caller(() => base);
const reg = async (username: string) => (await call('/api/register', { body: { username, password: 'password1' } })).data;
async function socket(token: string) {
  const ws = new WebSocket(`${base.replace('http', 'ws')}/ws?token=${token}`);
  const events: any[] = [];
  ws.on('message', (raw) => events.push(JSON.parse(String(raw))));
  const next = async (pred: (e: any) => boolean) => {
    for (let i = 0; i < 100; i++) {
      const at = events.findIndex(pred);
      if (at >= 0) return events.splice(at, 1)[0];
      await new Promise((r) => setTimeout(r, 20));
    }
    throw new Error('no such event');
  };
  await next((e) => e.type === 'ready');
  const send = (msg: object) => ws.send(JSON.stringify(msg));
  return { ws, events, next, send };
}
const settle = () => new Promise((r) => setTimeout(r, 150));

test('reactions and pokes reach everyone at the fire and nobody else', async () => {
  const max = await reg('max_r'), sam = await reg('sam_r'), kit = await reg('kit_r');
  const s = (await call('/api/servers', { body: { name: 'Lodge' }, token: max.token })).data;
  for (const p of [sam, kit]) await call('/api/join', { body: { inviteCode: s.inviteCode }, token: p.token });
  const fireId = (await call(`/api/servers/${s.id}/channels`, { body: { name: 'Fire', kind: 'voice' }, token: max.token }))
    .data.channels.find((c: any) => c.name === 'Fire').id;
  const maxWs = await socket(max.token), samWs = await socket(sam.token), kitWs = await socket(kit.token);

  // Not at a fire yet.
  kitWs.send({ type: 'fire_react', emoji: '🔥' });
  assert.match((await kitWs.next((e) => e.type === 'error')).error, /fire/);

  for (const w of [maxWs, samWs]) w.send({ type: 'voice_join', channelId: fireId });
  await samWs.next((e) => e.type === 'voice_state' && e.userIds.length === 2);

  maxWs.send({ type: 'fire_react', emoji: '😂' });
  const heard = await samWs.next((e) => e.type === 'fire_react');
  assert.deepEqual(heard, { type: 'fire_react', channelId: fireId, userId: max.user.id, emoji: '😂' });
  await maxWs.next((e) => e.type === 'fire_react'); // you see your own

  // Only the set ones: no text, no markup.
  maxWs.send({ type: 'fire_react', emoji: '<img src=x>' });
  assert.match((await maxWs.next((e) => e.type === 'error')).error, /Pick one/);

  maxWs.send({ type: 'fire_react', poke: true });
  assert.equal((await samWs.next((e) => e.type === 'fire_poke')).userId, max.user.id);
  maxWs.send({ type: 'fire_react', poke: true });
  assert.match((await maxWs.next((e) => e.type === 'error')).error, /moment/);

  await settle();
  assert.equal(kitWs.events.some((e) => e.type === 'fire_react' || e.type === 'fire_poke'), false);
  for (const w of [maxWs, samWs, kitWs]) w.ws.close();
});

test('holding the button down is cut off quietly, and a timeout stops reactions', async () => {
  const max = await reg('max_q'), sam = await reg('sam_q');
  const s = (await call('/api/servers', { body: { name: 'Hut' }, token: max.token })).data;
  await call('/api/join', { body: { inviteCode: s.inviteCode }, token: sam.token });
  const fireId = (await call(`/api/servers/${s.id}/channels`, { body: { name: 'Fire', kind: 'voice' }, token: max.token }))
    .data.channels.find((c: any) => c.name === 'Fire').id;
  const maxWs = await socket(max.token), samWs = await socket(sam.token);
  for (const w of [maxWs, samWs]) w.send({ type: 'voice_join', channelId: fireId });
  await maxWs.next((e) => e.type === 'voice_state' && e.userIds.length === 2);

  for (let i = 0; i < 20; i++) samWs.send({ type: 'fire_react', emoji: '👏' });
  await settle();
  const got = maxWs.events.filter((e) => e.type === 'fire_react').length;
  assert.ok(got >= 5 && got <= 7, `got ${got}`);
  assert.equal(samWs.events.some((e) => e.type === 'error'), false);

  assert.equal((await call(`/api/servers/${s.id}/members/${sam.user.id}/timeout`, { body: { minutes: 10 }, token: max.token })).status, 200);
  samWs.send({ type: 'fire_react', poke: true });
  assert.match((await samWs.next((e) => e.type === 'error')).error, /timed out/);
  for (const w of [maxWs, samWs]) w.ws.close();
});
