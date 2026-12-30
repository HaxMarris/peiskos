// Cabins on the hearth map: claiming a plot, the owner changing it, and a plot going away.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { openDb } from '../src/db.ts';
import { createApp } from '../src/app.ts';
import { caller, listening } from './helpers.ts';

const voice = { apiKey: 'devkey', apiSecret: 'a-secret-that-is-at-least-32-characters-long', apiUrl: 'http://127.0.0.1:9' };
const app = createApp({ db: openDb(':memory:'), publicDir: '/nonexistent', voice });
let base = '';
listening(app, (url) => (base = url));
const call = caller(() => base);

let n = 0;
const person = async (name: string) => (await call('/api/register', { body: { username: `${name}${++n}`, password: 'password1' } })).data;

async function hearthWithPlots(plots: [number, number][]) {
  const host = await person('host');
  const friend = await person('friend');
  const server = (await call('/api/servers', { body: { name: 'Den' }, token: host.token })).data;
  await call('/api/join', { body: { inviteCode: server.inviteCode }, token: friend.token });
  await call(`/api/servers/${server.id}`, { method: 'PATCH', body: { hearthland: true }, token: host.token });
  const layout = { v: 1, w: 44, h: 30, at: {}, fires: {}, items: plots.map(([x, y]) => ['plot', x, y]), paths: [] };
  const saved = await call(`/api/servers/${server.id}/map-layout`, { method: 'PUT', body: { layout }, token: host.token });
  assert.equal(saved.status, 200);
  return { host, friend, server, layout };
}

test('a member claims a free plot, only one, and can move their cabin to another', async () => {
  const { host, friend, server } = await hearthWithPlots([[4, 20], [30, 20]]);
  const none = await call(`/api/servers/${server.id}/cabins`, { method: 'POST', body: { x: 5, y: 5 }, token: friend.token });
  assert.equal(none.status, 400);
  const claimed = await call(`/api/servers/${server.id}/cabins`, { method: 'POST', body: { x: 4, y: 20 }, token: friend.token });
  assert.equal(claimed.status, 200);
  assert.equal(claimed.data.cabins.length, 1);
  assert.equal(claimed.data.cabins[0].ownerId, friend.user.id);
  assert.equal(claimed.data.cabins[0].outside.style, 'log');
  // Taken: the host can't have it.
  assert.equal((await call(`/api/servers/${server.id}/cabins`, { method: 'POST', body: { x: 4, y: 20 }, token: host.token })).status, 409);
  // Claiming another plot moves your cabin, it doesn't make a second one.
  const moved = await call(`/api/servers/${server.id}/cabins`, { method: 'POST', body: { x: 30, y: 20 }, token: friend.token });
  assert.deepEqual(moved.data.cabins.map((c: any) => [c.x, c.y]), [[30, 20]]);
  const stranger = await person('stranger');
  assert.equal((await call(`/api/servers/${server.id}/cabins`, { token: stranger.token })).status, 404);
});

test('only the owner changes a cabin, and what they send is checked', async () => {
  const { host, friend, server } = await hearthWithPlots([[4, 20]]);
  const { cabins } = (await call(`/api/servers/${server.id}/cabins`, { method: 'POST', body: { x: 4, y: 20 }, token: friend.token })).data;
  const id = cabins[0].id;
  const outside = { style: 'cottage', walls: 4, roof: 3, door: 2, trim: 1, extras: ['boxes', 'fence'], name: '  <b>Nook</b>  ' };
  assert.equal((await call(`/api/cabins/${id}`, { method: 'PUT', body: { outside }, token: host.token })).status, 403);
  const ok = await call(`/api/cabins/${id}`, { method: 'PUT', body: { outside, inside: [{ k: 'sofa', x: 5, y: 4 }, { k: 'window', x: 2, y: 0 }] }, token: friend.token });
  assert.equal(ok.status, 200);
  assert.equal(ok.data.cabins[0].outside.name, '<b>Nook</b>'); // kept as text; the app escapes it
  assert.equal(ok.data.cabins[0].inside.length, 2);
  for (const bad of [
    { outside: { ...outside, style: 'castle' } },
    { outside: { ...outside, walls: 99 } },
    { outside: { ...outside, extras: ['moat'] } },
    { inside: [{ k: 'throne', x: 1, y: 2 }] },
    { inside: [{ k: 'window', x: 1, y: 3 }] }, // wall pieces go on the wall
    { inside: [{ k: 'bed', x: 13, y: 2 }] }, // off the side of the room
    { inside: [{ k: 'sofa', x: 5, y: 4 }, { k: 'chair', x: 6, y: 4 }] }, // on top of each other
  ]) assert.equal((await call(`/api/cabins/${id}`, { method: 'PUT', body: bad, token: friend.token })).status, 400, JSON.stringify(bad));
  // A manager can take a cabin away; another member can't.
  const other = await person('other');
  await call('/api/join', { body: { inviteCode: server.inviteCode }, token: other.token });
  assert.equal((await call(`/api/cabins/${id}`, { method: 'DELETE', token: other.token })).status, 403);
  assert.equal((await call(`/api/cabins/${id}`, { method: 'DELETE', token: host.token })).data.cabins.length, 0);
});

test('a plot taken off the map leaves its cabin off the map, looks kept, until its owner claims another', async () => {
  const { host, friend, server, layout } = await hearthWithPlots([[4, 20], [30, 20]]);
  await call(`/api/servers/${server.id}/cabins`, { method: 'POST', body: { x: 4, y: 20 }, token: friend.token });
  await call(`/api/servers/${server.id}/map-layout`, { method: 'PUT', body: { layout: { ...layout, items: [['plot', 30, 20]] } }, token: host.token });
  const after = (await call(`/api/servers/${server.id}/cabins`, { token: friend.token })).data.cabins;
  assert.deepEqual([after[0].x, after[0].y], [null, null]);
  const back = await call(`/api/servers/${server.id}/cabins`, { method: 'POST', body: { x: 30, y: 20 }, token: friend.token });
  assert.deepEqual([back.data.cabins[0].x, back.data.cabins[0].y], [30, 20]);
});

test('a plot whose owner left the hearth is free again, and their cabin comes back with them', async () => {
  const { host, friend, server, layout } = await hearthWithPlots([[4, 20], [30, 20]]);
  const cabins = `/api/servers/${server.id}/cabins`;
  const { id } = (await call(cabins, { method: 'POST', body: { x: 4, y: 20 }, token: friend.token })).data.cabins[0];
  await call(`/api/cabins/${id}`, { method: 'PUT', body: { inside: [{ k: 'sofa', x: 5, y: 4 }] }, token: friend.token });
  assert.equal((await call(`/api/servers/${server.id}/leave`, { method: 'POST', body: {}, token: friend.token })).status, 200);
  const claimed = await call(cabins, { method: 'POST', body: { x: 4, y: 20 }, token: host.token });
  assert.equal(claimed.status, 200);
  assert.deepEqual(claimed.data.cabins.map((c: any) => c.ownerId), [host.user.id]);
  // Back in the hearth: the same cabin, off the map until they claim a plot.
  await call('/api/join', { body: { inviteCode: server.inviteCode }, token: friend.token });
  const theirs = async () => (await call(cabins, { token: friend.token })).data.cabins.find((c: any) => c.ownerId === friend.user.id);
  assert.deepEqual([(await theirs()).x, (await theirs()).inside.length], [null, 1]);

  // A plot that goes from the map while its owner is away takes their cabin off it too.
  await call(cabins, { method: 'POST', body: { x: 30, y: 20 }, token: friend.token });
  await call(`/api/servers/${server.id}/leave`, { method: 'POST', body: {}, token: friend.token });
  await call(`/api/servers/${server.id}/map-layout`, { method: 'PUT', body: { layout: { ...layout, items: [['plot', 4, 20]] } }, token: host.token });
  await call('/api/join', { body: { inviteCode: server.inviteCode }, token: friend.token });
  assert.equal((await theirs()).x, null);
});

test('a refused cabin change saves none of it', async () => {
  const { friend, server } = await hearthWithPlots([[4, 20]]);
  const cabin = (await call(`/api/servers/${server.id}/cabins`, { method: 'POST', body: { x: 4, y: 20 }, token: friend.token })).data.cabins[0];
  const bad = await call(`/api/cabins/${cabin.id}`, { method: 'PUT', body: { outside: { ...cabin.outside, name: 'New name' }, inside: [{ k: 'throne', x: 1, y: 2 }] }, token: friend.token });
  assert.equal(bad.status, 400);
  assert.deepEqual((await call(`/api/servers/${server.id}/cabins`, { token: friend.token })).data.cabins[0].outside, cabin.outside);
});
