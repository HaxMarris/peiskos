// The map call: one LiveKit room for everyone on a hearth's map, and private fires kept out of it.
import { after, test } from 'node:test';
import assert from 'node:assert/strict';
import { WebSocket } from 'ws';
import { openDb } from '../src/db.ts';
import { createApp } from '../src/app.ts';
import { caller, listening } from './helpers.ts';

const voice = { apiKey: 'devkey', apiSecret: 'a-secret-that-is-at-least-32-characters-long', apiUrl: 'http://127.0.0.1:9' };
const app = createApp({ db: openDb(':memory:'), publicDir: '/nonexistent', voice });
let base = '';
listening(app, (url) => (base = url));
const call = caller(() => base);

const open: WebSocket[] = [];
after(() => { for (const ws of open) ws.close(); });

let n = 0;
const person = async (name: string) => (await call('/api/register', { body: { username: `${name}${++n}`, password: 'password1' } })).data;
function socket(token: string) {
  const ws = new WebSocket(base.replace('http', 'ws') + '/ws?token=' + token);
  open.push(ws);
  const events: any[] = [];
  ws.on('message', (d) => events.push(JSON.parse(String(d))));
  const ready = new Promise<void>((r) => ws.once('message', () => r()));
  return { ws, events, ready, send: (m: unknown) => ws.send(JSON.stringify(m)) };
}
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
const claims = (token: string) => JSON.parse(Buffer.from(token.split('.')[1], 'base64url').toString());

async function hearthWithMap() {
  const host = await person('host');
  const friend = await person('friend');
  const server = (await call('/api/servers', { body: { name: 'Den' }, token: host.token })).data;
  await call('/api/join', { body: { inviteCode: server.inviteCode }, token: friend.token });
  await call(`/api/servers/${server.id}`, { method: 'PATCH', body: { hearthland: true }, token: host.token });
  const fire = server.channels.find((c: any) => c.kind === 'voice');
  const h = socket(host.token), f = socket(friend.token);
  await Promise.all([h.ready, f.ready]);
  return { host, friend, server, fire, h, f };
}

test('only someone on the map gets a map call pass, and it carries a microphone only', async () => {
  const { friend, server, f } = await hearthWithMap();
  const off = await call(`/api/servers/${server.id}/map-call`, { method: 'POST', token: friend.token });
  assert.equal(off.status, 403);
  assert.match(off.data.error, /map first/);
  f.send({ type: 'map', serverId: server.id, x: 20, y: 20, moving: false });
  await wait(50);
  const pass = await call(`/api/servers/${server.id}/map-call`, { method: 'POST', token: friend.token });
  assert.equal(pass.status, 200);
  const c = claims(pass.data.token);
  assert.equal(c.sub, `map-${friend.user.id}`);
  assert.equal(c.video.room, `map-${server.id}`);
  assert.deepEqual(c.video.canPublishSources, ['microphone']);
  assert.equal(pass.data.identity, `map-${friend.user.id}`);
  const stranger = await person('stranger');
  assert.equal((await call(`/api/servers/${server.id}/map-call`, { method: 'POST', token: stranger.token })).status, 404);
});

test('the others on the map are told who is in the map call, and leaving the map ends it', async () => {
  const { host, friend, server, h, f } = await hearthWithMap();
  h.send({ type: 'map', serverId: server.id, x: 10, y: 10, moving: false });
  await wait(30);
  f.send({ type: 'map', serverId: server.id, x: 12, y: 10, moving: false });
  await wait(50);
  f.send({ type: 'map_talk', serverId: server.id, talk: true });
  await wait(50);
  assert.deepEqual(h.events.filter((e) => e.type === 'map_talk').at(-1), { type: 'map_talk', serverId: server.id, userId: friend.user.id, talk: true });
  // Someone opening the map later sees it in the walkers they're sent.
  const late = socket(host.token);
  await late.ready;
  late.send({ type: 'map', serverId: server.id, x: 14, y: 10, moving: false });
  await wait(50);
  assert.equal(late.events.find((e) => e.type === 'map_state').walkers.find((w: any) => w.userId === friend.user.id).talk, true);
  f.send({ type: 'map', serverId: null });
  await wait(50);
  assert.ok(late.events.some((e) => e.type === 'map_gone' && e.userId === friend.user.id));
});

test('a private fire: only its managers make it so, nobody listens from nearby, and its people leave the map call', async () => {
  const { host, friend, server, fire, h, f } = await hearthWithMap();
  assert.equal(fire.privateFire, false);
  assert.equal((await call(`/api/channels/${fire.id}`, { method: 'PATCH', body: { privateFire: true }, token: friend.token })).status, 403);
  assert.equal((await call(`/api/channels/${fire.id}`, { method: 'PATCH', body: { privateFire: true }, token: host.token })).status, 200);
  const seen = ((await call('/api/servers', { token: friend.token })).data as any[]).find((s) => s.id === server.id);
  assert.equal(seen.channels.find((c: any) => c.id === fire.id).privateFire, true);

  // The friend walks the map in the map call; the host sits at the private fire.
  f.send({ type: 'map', serverId: server.id, x: 22.5, y: 22, moving: false });
  h.send({ type: 'map', serverId: server.id, x: 22.5, y: 17, moving: false });
  await wait(50);
  h.send({ type: 'map_talk', serverId: server.id, talk: true });
  await wait(30);
  h.send({ type: 'voice_join', channelId: fire.id });
  await wait(80);
  assert.equal(f.events.filter((e) => e.type === 'map_talk' && e.userId === host.user.id).at(-1)?.talk, false);
  const pass = await call(`/api/servers/${server.id}/map-call`, { method: 'POST', token: host.token });
  assert.equal(pass.status, 403);
  assert.match(pass.data.error, /private fire/);
  // Saying it's in the map call again changes nothing while seated there.
  h.send({ type: 'map_talk', serverId: server.id, talk: true });
  await wait(50);
  assert.equal(f.events.filter((e) => e.type === 'map_talk' && e.userId === host.user.id).at(-1)?.talk, false);
  const listen = await call(`/api/channels/${fire.id}/listen`, { method: 'POST', token: friend.token });
  assert.equal(listen.status, 403);
  assert.match(listen.data.error, /private/);
});

test('someone muted for everyone or timed out only listens in the map call', async () => {
  const { host, friend, server, h, f } = await hearthWithMap();
  const member = `/api/servers/${server.id}/members/${friend.user.id}`;
  const canSpeak = async () => claims((await call(`/api/servers/${server.id}/map-call`, { method: 'POST', token: friend.token })).data.token).video.canPublish;
  const inCall = () => h.events.filter((e) => e.type === 'map_talk' && e.userId === friend.user.id).at(-1)?.talk;
  const join = async () => { f.send({ type: 'map_talk', serverId: server.id, talk: true }); await wait(50); };
  h.send({ type: 'map', serverId: server.id, x: 10, y: 10, moving: false });
  f.send({ type: 'map', serverId: server.id, x: 12, y: 10, moving: false });
  await wait(50);
  await join();
  assert.equal(await canSpeak(), true);
  // Muting takes them out; their app comes back with a pass that only listens.
  await call(`${member}/voice-mute`, { body: { muted: true }, token: host.token });
  await wait(50);
  assert.equal(inCall(), false);
  assert.equal(await canSpeak(), false);
  await join();
  // A timeout on top of it: lifting the mute doesn't lift that.
  await call(`${member}/timeout`, { body: { minutes: 5 }, token: host.token });
  await call(`${member}/voice-mute`, { body: { muted: false }, token: host.token });
  assert.equal(await canSpeak(), false);
  await join();
  await call(`${member}/timeout`, { body: { minutes: 0 }, token: host.token });
  await wait(50);
  assert.equal(inCall(), false);
  assert.equal(await canSpeak(), true);
});
