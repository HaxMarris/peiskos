// A hearth's own map layout: who can change it, what's checked, and what older apps see.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { openDb } from '../src/db.ts';
import { createApp } from '../src/app.ts';
import { cleanLayout, MAX_ITEMS } from '../src/map-layout.ts';
import { caller, listening } from './helpers.ts';

const voice = { apiKey: 'devkey', apiSecret: 'a-secret-that-is-at-least-32-characters-long', apiUrl: 'http://127.0.0.1:9' };
const app = createApp({ db: openDb(':memory:'), publicDir: '/nonexistent', voice });
let base = '';
listening(app, (url) => (base = url));
const call = caller(() => base);

let n = 0;
const person = async (name: string) => (await call('/api/register', { body: { username: `${name}${++n}`, password: 'password1' } })).data;

async function hearth() {
  const host = await person('host');
  const bob = await person('bob');
  const server = (await call('/api/servers', { body: { name: 'Den' }, token: host.token })).data;
  await call('/api/join', { body: { inviteCode: server.inviteCode }, token: bob.token });
  await call(`/api/servers/${server.id}`, { method: 'PATCH', body: { hearthland: true }, token: host.token });
  const fire = server.channels.find((c: any) => c.kind === 'voice');
  return { host, bob, server, fire };
}
const layout = (fireId: number, extra: object = {}) => ({
  v: 1, w: 64, h: 44, at: { casino: [3, 2] }, fires: { [fireId]: [30.5, 20.5] },
  items: [['pine', 0, 0], ['lantern', 10, 12]], paths: [[5, 5], [6, 5]], ...extra,
});

test('managers save a layout, everyone in the hearth can read it, and others are refused', async () => {
  const { host, bob, server, fire } = await hearth();
  assert.deepEqual((await call(`/api/servers/${server.id}/map-layout`, { token: bob.token })).data, { layout: null });
  const denied = await call(`/api/servers/${server.id}/map-layout`, { method: 'PUT', body: { layout: layout(fire.id) }, token: bob.token });
  assert.equal(denied.status, 403);
  const saved = await call(`/api/servers/${server.id}/map-layout`, { method: 'PUT', body: { layout: layout(fire.id) }, token: host.token });
  assert.equal(saved.status, 200);
  const read = (await call(`/api/servers/${server.id}/map-layout`, { token: bob.token })).data.layout;
  assert.equal(read.w, 64);
  assert.deepEqual(read.fires, { [fire.id]: [30.5, 20.5] });
  assert.deepEqual(read.at, { casino: [3, 2] });

  const stranger = await person('eve');
  assert.equal((await call(`/api/servers/${server.id}/map-layout`, { token: stranger.token })).status, 404);
});

test('a hearth with its own layout shows as a list to older apps, and the map to newer ones', async () => {
  const { host, bob, server, fire } = await hearth();
  const seen = async () => ((await call('/api/servers', { token: bob.token })).data as any[]).find((s) => s.id === server.id);
  let s = await seen();
  assert.equal(s.hearthland, true);
  assert.equal(s.mapOn, true);
  assert.equal(s.mapRev, 0);
  assert.equal('mapOwn' in s, false);
  await call(`/api/servers/${server.id}/map-layout`, { method: 'PUT', body: { layout: layout(fire.id) }, token: host.token });
  s = await seen();
  assert.equal(s.hearthland, false); // older builds: the list
  assert.equal(s.mapOn, true);
  assert.equal(s.mapRev, 1);
  await call(`/api/servers/${server.id}/map-layout`, { method: 'PUT', body: { layout: null }, token: host.token });
  s = await seen();
  assert.equal(s.hearthland, true);
  assert.equal(s.mapRev, 2); // still goes up, so apps drop the layout they had
});

test('a layout is checked piece by piece', async () => {
  const { host, server, fire } = await hearth();
  const put = (l: unknown) => call(`/api/servers/${server.id}/map-layout`, { method: 'PUT', body: { layout: l }, token: host.token });
  assert.equal((await put(layout(fire.id, { w: 200 }))).status, 400);
  assert.equal((await put(layout(fire.id, { v: 2 }))).status, 400);
  assert.equal((await put(layout(fire.id, { items: [['volcano', 1, 1]] }))).status, 400);
  assert.equal((await put(layout(fire.id, { items: [['tree', 64, 1]] }))).status, 400);
  assert.equal((await put(layout(fire.id, { paths: [[1.5, 2]] }))).status, 400);
  assert.equal((await put(layout(fire.id, { at: { spaceship: [1, 1] } }))).status, 400);
  assert.equal((await put(layout(fire.id, { fires: { 999999: [10.5, 10.5] } }))).status, 400); // not this hearth's
  const room = server.channels.find((c: any) => c.kind === 'text');
  assert.equal((await put(layout(fire.id, { fires: { [room.id]: [10.5, 10.5] } }))).status, 400); // a room, not a fire
  assert.equal((await put(layout(fire.id, { fires: { [fire.id]: [10.25, 10] } }))).status, 400);
  assert.equal((await put('<b>map</b>')).status, 400);
});

test('repeats keep the last piece on a tile, and offsets of zero are dropped', () => {
  const l = cleanLayout({ v: 1, w: 44, h: 30, at: { lodge: [0, 0], tree: [1, 0] }, fires: {}, items: [['tree', 2, 2], ['rock', 2, 2]], paths: [[1, 1], [1, 1]] }, new Set());
  assert.deepEqual(l.items, [['rock', 2, 2]]);
  assert.deepEqual(l.paths, [[1, 1]]);
  assert.deepEqual(l.at, { tree: [1, 0] });
  assert.throws(() => cleanLayout({ v: 1, w: 44, h: 30, fires: {}, items: Array.from({ length: MAX_ITEMS + 1 }, () => ['tree', 1, 1]), paths: [] }, new Set()));
});

test('positions on a bigger map are kept past the standard size', async () => {
  const { host, server, fire } = await hearth();
  await call(`/api/servers/${server.id}/map-layout`, { method: 'PUT', body: { layout: layout(fire.id) }, token: host.token });
  const { WebSocket } = await import('ws');
  const ws = new WebSocket(base.replace('http', 'ws') + '/ws?token=' + host.token);
  const events: any[] = [];
  ws.on('message', (d) => events.push(JSON.parse(String(d))));
  await new Promise<void>((r) => ws.once('message', () => r()));
  const bob = await person('walker');
  await call('/api/join', { body: { inviteCode: server.inviteCode }, token: bob.token });
  const ws2 = new WebSocket(base.replace('http', 'ws') + '/ws?token=' + bob.token);
  await new Promise<void>((r) => ws2.once('message', () => r()));
  ws.send(JSON.stringify({ type: 'map', serverId: server.id, x: 5, y: 5, moving: false }));
  await new Promise((r) => setTimeout(r, 50));
  ws2.send(JSON.stringify({ type: 'map', serverId: server.id, x: 60, y: 40, moving: false }));
  await new Promise((r) => setTimeout(r, 80));
  const move = events.find((e) => e.type === 'map_move' && e.serverId === server.id);
  assert.equal(move?.x, 60);
  assert.equal(move?.y, 40);
  ws.close(); ws2.close();
});

test('trails lead into the wilds or to a hearth the saver is in', async () => {
  const { host, bob, server, fire } = await hearth();
  const save = (items: unknown[], token = host.token) =>
    call(`/api/servers/${server.id}/map-layout`, { method: 'PUT', body: { layout: layout(fire.id, { items }) }, token });
  const mine = (await call('/api/servers', { body: { name: 'Lake' }, token: host.token })).data;
  const theirs = (await call('/api/servers', { body: { name: 'Hidden' }, token: bob.token })).data;

  const ok = await save([['trail', 20, 1, 'wilds'], ['trail', 1, 20, mine.id]]);
  assert.equal(ok.status, 200);
  assert.deepEqual(ok.data.layout.items, [['trail', 20, 1, 'wilds'], ['trail', 1, 20, mine.id]]);
  // Not to a hearth you're not in, one that doesn't exist, or this one.
  assert.equal((await save([['trail', 1, 20, theirs.id]])).status, 400);
  assert.equal((await save([['trail', 1, 20, 99999]])).status, 400);
  assert.equal((await save([['trail', 1, 20, server.id]])).status, 400);
  assert.equal((await save([['trail', 1, 20, 'moon']])).status, 400);
  assert.equal((await save([['pine', 1, 20, 'wilds']])).status, 400);
  assert.equal((await save(Array.from({ length: 9 }, (_, i) => ['trail', i, 1, 'wilds']))).status, 400);
  // A trail already on the map stays when someone who isn't in its hearth saves.
  const visit = (await call('/api/servers', { body: { name: 'Visit' }, token: bob.token })).data;
  await call('/api/join', { body: { inviteCode: visit.inviteCode }, token: host.token });
  assert.equal((await save([['trail', 1, 20, visit.id]])).status, 200);
  await call(`/api/servers/${visit.id}/leave`, { method: 'POST', body: {}, token: host.token });
  assert.equal((await save([['trail', 1, 20, visit.id], ['rock', 3, 3]])).status, 200);
});
