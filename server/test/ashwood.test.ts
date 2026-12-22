// Ashwood, the co-op trail game: each person's gear and story, and drops that only a game's host can give.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { AddressInfo } from 'node:net';
import { createServer } from 'node:http';
import { WebSocket } from 'ws';
import { openDb } from '../src/db.ts';
import { createApp } from '../src/app.ts';
import { BAG_SIZE, loadAshwoodData } from '../src/ashwood.ts';
import { caller, listening } from './helpers.ts';

const fakeLiveKit = createServer((_req, res) => res.writeHead(200, { 'content-type': 'application/json' }).end('{}'));
const voice = { apiKey: 'devkey', apiSecret: 'a-secret-that-is-at-least-32-characters-long', apiUrl: '' };
let later = 0; // how far Ashwood's clock is ahead of the real one
before(async () => {
  await new Promise<void>((r) => fakeLiveKit.listen(0, r));
  voice.apiUrl = `http://localhost:${(fakeLiveKit.address() as AddressInfo).port}`;
});
after(() => fakeLiveKit.close());
const uploadDir = join(mkdtempSync(join(tmpdir(), 'peiskos-ashwood-')), 'uploads');
const app = createApp({ db: openDb(':memory:'), publicDir: '/nonexistent', voice, uploadDir, ashwood: { now: () => Date.now() + later } });
let base = '';
listening(app, (b) => (base = b));
const call = caller(() => base);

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
    throw new Error('timed out waiting for event');
  };
  await next((e) => e.type === 'ready');
  return { ws, next, send: (msg: unknown) => ws.send(JSON.stringify(msg)) };
}
let n = 0;
async function people(...names: string[]) {
  const out: any[] = [];
  for (const name of names) out.push((await call('/api/register', { body: { username: `${name}${++n}`, password: 'password1' } })).data);
  return out;
}
/** A hearth with a fire, everyone at it, and an Ashwood game the first person hosts and the rest join. */
async function atTheFire(...who: any[]) {
  const server = (await call('/api/servers', { body: { name: 'Den' }, token: who[0].token })).data;
  for (const o of who.slice(1)) await call('/api/join', { body: { inviteCode: server.inviteCode }, token: o.token });
  const s = (await call(`/api/servers/${server.id}/channels`, { body: { name: 'Campfire', kind: 'voice' }, token: who[0].token })).data;
  const fire = s.channels.find((c: any) => c.kind === 'voice').id;
  const sockets = await Promise.all(who.map((p) => socket(p.token)));
  for (const k of sockets) { k.send({ type: 'voice_join', channelId: fire }); await k.next((e) => e.type === 'fireside_history'); }
  return { fire, sockets };
}
const startGame = async (sockets: any[], players = sockets) => {
  sockets[0].send({ type: 'game', action: 'start', game: 'ashwood' });
  await sockets[0].next((e) => e.type === 'game_state' && e.game);
  for (const k of players.slice(1)) { k.send({ type: 'game', action: 'start', game: 'ashwood' }); await k.next((e) => e.type === 'game_state' && e.game?.players.length > 1); }
};

test('the server reads the same gear as the game', () => {
  const { items, steps } = loadAshwoodData();
  assert.equal(items.get('hatchet')?.slot, 'weapon');
  assert.equal(items.get('crown')?.drop, 'warden');
  assert.deepEqual(steps, ['birch', 'lantern', 'gloam', 'warden']);
});

test('everyone starts with a hatchet and a cloak, and can only use what they own', async () => {
  const [ana] = await people('ana');
  const save = (await call('/api/ashwood/save', { token: ana.token })).data;
  assert.deepEqual(save.bag, ['hatchet', 'cloak']);
  assert.equal(save.weapon, 'hatchet');
  assert.equal(save.charm, 'cloak');
  const r = await call('/api/ashwood/save', { method: 'PUT', body: { weapon: 'hushbreaker' }, token: ana.token });
  assert.equal(r.status, 400);
  const toss = await call('/api/ashwood/save', { method: 'PUT', body: { discard: 0, item: 'hatchet' }, token: ana.token });
  assert.equal(toss.status, 400, "the gear you start with can't be thrown away");
});

test("only the game's host gives drops, to people in the game, and the boss's need time", async () => {
  later = 0;
  const [host, bea, cal] = await people('host', 'bea', 'cal');
  const { sockets } = await atTheFire(host, bea, cal);
  await startGame(sockets, sockets.slice(0, 2)); // Cal sits at the fire but isn't playing

  const fromBea = await call('/api/ashwood/drop', { body: { userId: bea.user.id, item: 'frostaxe' }, token: bea.token });
  assert.equal(fromBea.status, 403, "a player can't give themselves gear");
  const toCal = await call('/api/ashwood/drop', { body: { userId: cal.user.id, item: 'frostaxe' }, token: host.token });
  assert.equal(toCal.status, 400, "only to people in the game");
  const start = await call('/api/ashwood/drop', { body: { userId: bea.user.id, item: 'hatchet' }, token: host.token });
  assert.equal(start.status, 400, "starting gear doesn't drop");
  const early = await call('/api/ashwood/drop', { body: { userId: bea.user.id, item: 'crown' }, token: host.token });
  assert.equal(early.status, 400, 'the boss drops nothing a minute in');

  assert.equal((await call('/api/ashwood/drop', { body: { userId: bea.user.id, item: 'frostaxe' }, token: host.token })).status, 200);
  let save = (await call('/api/ashwood/save', { token: bea.token })).data;
  assert.deepEqual(save.bag, ['hatchet', 'cloak', 'frostaxe']);
  save = (await call('/api/ashwood/save', { method: 'PUT', body: { weapon: 'frostaxe' }, token: bea.token })).data;
  assert.equal(save.weapon, 'frostaxe');

  later = 4 * 60_000;
  assert.equal((await call('/api/ashwood/drop', { body: { userId: bea.user.id, item: 'crown' }, token: host.token })).data.added, true);
  assert.equal((await call('/api/ashwood/drop', { body: { userId: bea.user.id, item: 'crown' }, token: host.token })).data.added, false, 'one crown is enough');

  // The crown can be worn on the map once you have it, and not before.
  const look = { skin: 0, hair: 0, topColor: 0, pants: 0, hairStyle: 'short', top: 'tee', hat: 'frost' };
  assert.equal((await call('/api/me/look', { method: 'PUT', body: { look }, token: bea.token })).status, 200);
  assert.equal((await call('/api/me/look', { method: 'PUT', body: { look }, token: cal.token })).status, 403);

  // The story moves on for everyone playing, and only the host can say so.
  assert.equal((await call('/api/ashwood/progress', { body: { step: 'birch' }, token: bea.token })).status, 403);
  assert.equal((await call('/api/ashwood/progress', { body: { step: 'birch' }, token: host.token })).status, 200);
  assert.equal((await call('/api/ashwood/progress', { body: { step: 'warden' }, token: host.token })).status, 200);
  for (const p of [host, bea]) {
    const s = (await call('/api/ashwood/save', { token: p.token })).data;
    assert.deepEqual(s.steps, ['birch', 'warden']);
    assert.equal(s.wins, 1);
  }
  assert.deepEqual((await call('/api/ashwood/save', { token: cal.token })).data.steps, []);
  later = 0;
  for (const k of sockets) k.ws.close();
});

test('a full bag turns drops away until something is thrown out', async () => {
  const [host] = await people('solo');
  const { sockets } = await atTheFire(host);
  await startGame(sockets);
  let last: any;
  for (let i = 2; i < BAG_SIZE; i++) last = await call('/api/ashwood/drop', { body: { userId: host.user.id, item: 'boots' }, token: host.token });
  assert.equal(last.status, 200);
  const full = await call('/api/ashwood/drop', { body: { userId: host.user.id, item: 'boots' }, token: host.token });
  assert.equal(full.status, 409);
  const wrong = await call('/api/ashwood/save', { method: 'PUT', body: { discard: 5, item: 'staff' }, token: host.token });
  assert.equal(wrong.status, 409, 'the item named has to be the one in that place');
  const s = (await call('/api/ashwood/save', { method: 'PUT', body: { discard: 5, item: 'boots' }, token: host.token })).data;
  assert.equal(s.bag.length, BAG_SIZE - 1);
  for (const k of sockets) k.ws.close();
});
