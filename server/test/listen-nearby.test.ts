// Listening nearby: walking near a fire on the hearth's map to hear it without joining.
import { after, test } from 'node:test';
import assert from 'node:assert/strict';
import { WebSocket } from 'ws';
import { openDb } from '../src/db.ts';
import { createApp } from '../src/app.ts';
import { listenerOf, MAX_LISTENERS } from '../src/listen-nearby.ts';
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
/** The newest list of listeners the socket was sent for this fire. */
const listenersSeen = (s: { events: any[] }, fireId: number) => s.events.filter((e) => e.type === 'voice_state' && e.channelId === fireId).at(-1)?.listeners;

// The first fire's spot on the map is (22.5, 16.5) with a ring of 4.2 tiles.
const NEAR = { x: 22.5, y: 24 };
const FAR = { x: 2, y: 28 };

async function fireWithSomeone() {
  const host = await person('host');
  const walker = await person('walker');
  const server = (await call('/api/servers', { body: { name: 'Den' }, token: host.token })).data;
  await call('/api/join', { body: { inviteCode: server.inviteCode }, token: walker.token });
  await call(`/api/servers/${server.id}`, { method: 'PATCH', body: { hearthland: true }, token: host.token });
  const fire = server.channels.find((c: any) => c.kind === 'voice');
  const sitter = socket(host.token);
  await sitter.ready;
  sitter.send({ type: 'voice_join', channelId: fire.id });
  const w = socket(walker.token);
  await w.ready;
  await wait(50);
  const stand = async (spot: { x: number; y: number }) => {
    w.send({ type: 'map', serverId: server.id, ...spot, moving: false });
    await wait(50);
  };
  return { host, walker, server, fire, sitter, w, stand };
}

test("a fire's listen-nearby switch is on by default and only its managers change it", async () => {
  const { walker, server, fire, host } = await fireWithSomeone();
  assert.equal(fire.listenNearby, true);
  assert.equal((await call(`/api/channels/${fire.id}`, { method: 'PATCH', body: { listenNearby: false }, token: walker.token })).status, 403);
  assert.equal((await call(`/api/channels/${fire.id}`, { method: 'PATCH', body: { listenNearby: false }, token: host.token })).status, 200);
  const seen = ((await call('/api/servers', { token: walker.token })).data as any[]).find((s) => s.id === server.id);
  assert.equal(seen.channels.find((c: any) => c.id === fire.id).listenNearby, false);
});

test('only someone standing near the fire on the map gets a listening pass, and it sends nothing', async () => {
  const { walker, fire, stand } = await fireWithSomeone();
  assert.equal((await call(`/api/channels/${fire.id}/listen`, { method: 'POST', token: walker.token })).status, 403); // not on the map
  await stand(FAR);
  const far = await call(`/api/channels/${fire.id}/listen`, { method: 'POST', token: walker.token });
  assert.equal(far.status, 403);
  assert.match(far.data.error, /closer/);
  await stand(NEAR);
  const pass = await call(`/api/channels/${fire.id}/listen`, { method: 'POST', token: walker.token });
  assert.equal(pass.status, 200);
  const c = claims(pass.data.token);
  assert.equal(c.sub, `listen-${walker.user.id}`);
  assert.equal(listenerOf(c.sub), walker.user.id);
  assert.equal(c.video.room, `room-${fire.id}`);
  assert.equal(c.video.canPublish, false);
  assert.deepEqual(c.video.canPublishSources, []);
  assert.equal(c.video.canSubscribe, true);
  assert.equal(c.video.canPublishData, true); // the voice key exchange
});

test('the people who can see the fire are told who is listening, until they walk away', async () => {
  const { walker, fire, sitter, w, stand } = await fireWithSomeone();
  await stand(NEAR);
  // Saying so without a pass does nothing.
  w.send({ type: 'voice_listen', channelId: fire.id });
  await wait(80);
  assert.notDeepEqual(listenersSeen(sitter, fire.id), [walker.user.id]);

  assert.equal((await call(`/api/channels/${fire.id}/listen`, { method: 'POST', token: walker.token })).status, 200);
  w.send({ type: 'voice_listen', channelId: fire.id });
  await wait(80);
  assert.deepEqual(listenersSeen(sitter, fire.id), [walker.user.id]);
  // Listening doesn't take a seat.
  const state = sitter.events.filter((e) => e.type === 'voice_state' && e.channelId === fire.id).at(-1);
  assert.ok(!state.userIds.includes(walker.user.id));

  await stand(FAR);
  assert.deepEqual(listenersSeen(sitter, fire.id), []);
});

test('turning the switch off, leaving the map, or the fire emptying ends listening', async () => {
  const { host, walker, fire, sitter, w, stand, server } = await fireWithSomeone();
  const start = async () => {
    await stand(NEAR);
    assert.equal((await call(`/api/channels/${fire.id}/listen`, { method: 'POST', token: walker.token })).status, 200);
    w.send({ type: 'voice_listen', channelId: fire.id });
    await wait(80);
    assert.deepEqual(listenersSeen(sitter, fire.id), [walker.user.id]);
  };
  await start();
  await call(`/api/channels/${fire.id}`, { method: 'PATCH', body: { listenNearby: false }, token: host.token });
  await wait(80);
  assert.deepEqual(listenersSeen(sitter, fire.id), []);
  const off = await call(`/api/channels/${fire.id}/listen`, { method: 'POST', token: walker.token });
  assert.equal(off.status, 403);
  assert.match(off.data.error, /turned off/);
  await call(`/api/channels/${fire.id}`, { method: 'PATCH', body: { listenNearby: true }, token: host.token });

  await start();
  w.send({ type: 'map', serverId: null });
  await wait(80);
  assert.deepEqual(listenersSeen(sitter, fire.id), []);

  await start();
  w.ws.close();
  await wait(80);
  assert.deepEqual(listenersSeen(sitter, fire.id), []);

  // Nobody at the fire: nothing to hear.
  sitter.send({ type: 'voice_leave' });
  await wait(50);
  const w2 = socket(walker.token);
  await w2.ready;
  w2.send({ type: 'map', serverId: server.id, ...NEAR, moving: false });
  await wait(50);
  const empty = await call(`/api/channels/${fire.id}/listen`, { method: 'POST', token: walker.token });
  assert.equal(empty.status, 403);
  assert.match(empty.data.error, /Nobody/);
  w2.ws.close();
  sitter.ws.close();
});

test('sitting down at the fire ends listening to it, and a full fire of listeners turns more away', async () => {
  const { walker, fire, sitter, w, stand, server } = await fireWithSomeone();
  await stand(NEAR);
  await call(`/api/channels/${fire.id}/listen`, { method: 'POST', token: walker.token });
  w.send({ type: 'voice_listen', channelId: fire.id });
  await wait(80);
  w.send({ type: 'voice_join', channelId: fire.id });
  await wait(80);
  const state = sitter.events.filter((e) => e.type === 'voice_state' && e.channelId === fire.id).at(-1);
  assert.deepEqual(state.listeners, []);
  assert.ok(state.userIds.includes(walker.user.id));
  assert.equal((await call(`/api/channels/${fire.id}/listen`, { method: 'POST', token: walker.token })).status, 403);

  // MAX_LISTENERS others listening already: one more is turned away.
  const crowd = [];
  for (let i = 0; i <= MAX_LISTENERS; i++) {
    const p = await person('crowd');
    await call('/api/join', { body: { inviteCode: server.inviteCode }, token: p.token });
    const s = socket(p.token);
    await s.ready;
    s.send({ type: 'map', serverId: server.id, ...NEAR, moving: false });
    await wait(30);
    const r = await call(`/api/channels/${fire.id}/listen`, { method: 'POST', token: p.token });
    if (i < MAX_LISTENERS) {
      assert.equal(r.status, 200);
      s.send({ type: 'voice_listen', channelId: fire.id });
      await wait(30);
    } else {
      assert.equal(r.status, 403);
      assert.match(r.data.error, /already listening/);
    }
    crowd.push(s);
  }
  for (const s of [...crowd, w, sitter]) s.ws.close();
});
