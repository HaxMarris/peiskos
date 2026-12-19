import { test } from 'node:test';
import assert from 'node:assert/strict';
import { WebSocket } from 'ws';
import { openDb } from '../src/db.ts';
import { createApp } from '../src/app.ts';
import { START_CHIPS } from '../src/casino.ts';
import { prizes, HOLDEM_STACK } from '../src/casino-tournaments.ts';
import { caller, listening } from './helpers.ts';

const db = openDb(':memory:');
const app = createApp({
  db,
  publicDir: '/nonexistent',
  voice: { apiKey: 'devkey', apiSecret: 'a-secret-that-is-at-least-32-characters-long', apiUrl: 'http://127.0.0.1:9' },
  casino: { timing: { turnMs: 3000, awayTurnMs: 3000, pauseMs: 30, dealMs: 5, levelMs: 60_000, slotsMs: 400, leadMs: 0 } },
});
let base = '';
listening(app, (url) => (base = url));
const call = caller(() => base);
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
const reg = async (username: string) => (await call('/api/register', { body: { username, password: 'password1' } })).data;
function listen(token: string) {
  const ws = new WebSocket(base.replace('http', 'ws') + '/ws?token=' + token);
  const events: any[] = [];
  ws.on('message', (d) => events.push(JSON.parse(String(d))));
  const ready = new Promise<void>((r) => ws.once('message', () => r()));
  return { ws, events, ready };
}
async function hearthWith(t: any, names: string[]) {
  const people = [];
  for (const n of names) people.push(await reg(n));
  const hearth = (await call('/api/servers', { body: { name: 'Cup' }, token: people[0].token })).data;
  for (const p of people.slice(1)) await call('/api/join', { body: { inviteCode: hearth.inviteCode }, token: p.token });
  const fire = (await call(`/api/servers/${hearth.id}/channels`, { body: { name: 'Fire', kind: 'voice' }, token: people[0].token })).data.channels.find((c: any) => c.kind === 'voice');
  const socks = people.map((p) => listen(p.token));
  t.after(() => socks.forEach((x) => x.ws.close()));
  await Promise.all(socks.map((x) => x.ready));
  return { hearth, fire, people, socks };
}

test('prizes: winner takes all under five players, 65/35 from five, ties share', () => {
  assert.deepEqual([...prizes(1000, [[1], [2], [3]])], [[1, 1000], [2, 0], [3, 0]]);
  assert.deepEqual([...prizes(1000, [[1], [2], [3], [4], [5]])].slice(0, 2), [[1, 650], [2, 350]]);
  assert.deepEqual([...prizes(1001, [[1, 2], [3], [4], [5]])].slice(0, 2), [[1, 501], [2, 500]]);
});

test("a hold 'em tournament: sign up, the buy-ins make the pool, last one with chips takes it", async (t) => {
  const { hearth, fire, people: [max, sam, ida], socks } = await hearthWith(t, ['maxt', 'samt', 'idat']);
  const T = `/api/servers/${hearth.id}/casino/tournaments`;
  const chips = async (u: any) => (await call(`/api/servers/${hearth.id}/casino`, { token: u.token })).data.wallet.chips;
  assert.equal((await call(T, { token: max.token, body: { game: 'holdem', channelId: fire.id, startsAt: Date.now() + 400, buyIn: 50 } })).status, 400);
  const made = (await call(T, { token: max.token, body: { game: 'holdem', channelId: fire.id, startsAt: Date.now() + 400, buyIn: 1000 } })).data;
  assert.deepEqual(made.entrants, [max.user.id]);
  await call(`${T}/${made.id}`, { token: sam.token, body: { action: 'join' } });
  await call(`${T}/${made.id}`, { token: ida.token, body: { action: 'join' } });
  assert.equal(await chips(sam), START_CHIPS - 1000);
  // Everyone in the hearth hears about it.
  assert.equal(socks[2].events.filter((e) => e.type === 'casino_tournaments').at(-1).list[0].pool, 3000);
  // Max and Sam are at the fire when it starts; Ida isn't, so Ida's buy-in comes back.
  socks[0].ws.send(JSON.stringify({ type: 'voice_join', channelId: fire.id }));
  socks[1].ws.send(JSON.stringify({ type: 'voice_join', channelId: fire.id }));
  await wait(100);
  socks[0].ws.send(JSON.stringify({ type: 'casino', channelId: fire.id }));
  await wait(450);
  assert.equal(await chips(ida), START_CHIPS);
  const list = (await call(T, { token: max.token })).data;
  assert.deepEqual([list[0].state, list[0].entrants.length, list[0].pool, list[0].level.blinds], ['running', 2, 2000, [25, 50]]);
  // The fire's table is the tournament's now: nobody can buy in.
  assert.equal((await call(`/api/channels/${fire.id}/poker`, { token: max.token, body: { action: 'sit', seat: 3, buyIn: 1000 } })).status, 400);
  const table = () => socks[0].events.filter((e) => e.type === 'poker').at(-1).table;
  assert.equal(table().tournament.pool, 2000);
  assert.deepEqual(table().seats.filter(Boolean).map((s: any) => s.stack + s.bet).sort(), [HOLDEM_STACK, HOLDEM_STACK]);
  // Both shove every hand until one of them has everything.
  for (let i = 0; i < 400; i++) {
    const done = (await call(T, { token: max.token })).data[0];
    if (done.state === 'done') break;
    const tb = table();
    if (tb.toAct >= 0) {
      const who = tb.seats[tb.toAct].userId === max.user.id ? max : sam;
      await call(`/api/channels/${fire.id}/poker`, { token: who.token, body: { action: tb.options?.call ? 'call' : 'allin' } });
      await call(`/api/channels/${fire.id}/poker`, { token: who.token, body: { action: 'allin' } });
    }
    await wait(20);
  }
  const done = (await call(T, { token: max.token })).data[0];
  assert.equal(done.state, 'done');
  const winner = done.winnerId === max.user.id ? max : sam;
  const loser = winner === max ? sam : max;
  assert.deepEqual(done.results.map((r: any) => [r.userId, r.place, r.prize]), [[winner.user.id, 1, 2000], [loser.user.id, 2, 0]]);
  assert.equal(await chips(winner), START_CHIPS + 1000);
  assert.equal(await chips(loser), START_CHIPS - 1000);
  // The cash table is back.
  assert.equal(table().tournament, undefined);
});

test('a slots race: the same credits each, the most at the end wins; calling one off refunds', async (t) => {
  const { hearth, fire, people: [max, sam] } = await hearthWith(t, ['maxu', 'samu']);
  const T = `/api/servers/${hearth.id}/casino/tournaments`;
  const chips = async (u: any) => (await call(`/api/servers/${hearth.id}/casino`, { token: u.token })).data.wallet.chips;
  // Called off before it starts: everyone gets their buy-in back.
  const off = (await call(T, { token: max.token, body: { game: 'slots', channelId: fire.id, startsAt: Date.now() + 60_000, buyIn: 500 } })).data;
  await call(`${T}/${off.id}`, { token: sam.token, body: { action: 'join' } });
  assert.equal((await call(`${T}/${off.id}`, { token: sam.token, body: { action: 'cancel' } })).status, 403);
  await call(`${T}/${off.id}`, { token: max.token, body: { action: 'cancel' } });
  assert.deepEqual([await chips(max), await chips(sam)], [START_CHIPS, START_CHIPS]);

  const race = (await call(T, { token: max.token, body: { game: 'slots', channelId: fire.id, startsAt: Date.now() + 100, buyIn: 500 } })).data;
  await call(`${T}/${race.id}`, { token: sam.token, body: { action: 'join' } });
  assert.equal((await call(`${T}/${race.id}/spin`, { token: max.token, body: { bet: 50 } })).status, 400); // not started
  await wait(150);
  const spun = (await call(`${T}/${race.id}/spin`, { token: max.token, body: { bet: 50 } })).data;
  assert.equal(spun.credits, 1000 - 50 + spun.won);
  assert.equal((await call(`${T}/${race.id}/spin`, { token: max.token, body: { bet: 5000 } })).status, 400);
  await wait(450);
  const done = (await call(T, { token: max.token })).data.find((x: any) => x.id === race.id);
  assert.equal(done.state, 'done');
  const total = done.results.reduce((n: number, r: any) => n + r.prize, 0);
  assert.equal(total, 1000);
  assert.equal(done.results[0].score >= done.results[1].score, true);
});

test('deleting the fire under a slots race and an open tournament hands every buy-in back', async (t) => {
  const { hearth, fire, people: [max, sam] } = await hearthWith(t, ['maxg', 'samg']);
  const T = `/api/servers/${hearth.id}/casino/tournaments`;
  const chips = async (u: any) => (await call(`/api/servers/${hearth.id}/casino`, { token: u.token })).data.wallet.chips;
  const race = (await call(T, { token: max.token, body: { game: 'slots', channelId: fire.id, startsAt: Date.now() + 50, buyIn: 1000 } })).data;
  await call(`${T}/${race.id}`, { token: sam.token, body: { action: 'join' } });
  await call(T, { token: max.token, body: { game: 'slots', channelId: fire.id, startsAt: Date.now() + 3600_000, buyIn: 500 } });
  await wait(150);
  assert.equal((await call(`${T}/${race.id}/spin`, { token: sam.token, body: { bet: 50 } })).status, 200);
  assert.equal((await call(`/api/channels/${fire.id}`, { method: 'DELETE', token: max.token })).status, 200);
  // The race's clock runs out after its fire is gone: nothing breaks, and nobody is paid twice.
  await wait(500);
  assert.equal(await chips(max), START_CHIPS);
  assert.equal(await chips(sam), START_CHIPS);
  assert.deepEqual((await call(T, { token: max.token })).data, []);
});

test("two hold 'em tournaments can't be set at one fire within 3 hours of each other", async (t) => {
  const { hearth, fire, people: [max] } = await hearthWith(t, ['maxh2']);
  const T = `/api/servers/${hearth.id}/casino/tournaments`;
  const at = Date.now() + 3600_000;
  assert.equal((await call(T, { token: max.token, body: { game: 'holdem', channelId: fire.id, startsAt: at, buyIn: 100 } })).status, 200);
  const clash = await call(T, { token: max.token, body: { game: 'holdem', channelId: fire.id, startsAt: at + 3600_000, buyIn: 100 } });
  assert.equal(clash.status, 400);
  assert.match(clash.data.error, /3 hours apart/);
  // A slots race there, or hold 'em later on, is fine.
  assert.equal((await call(T, { token: max.token, body: { game: 'slots', channelId: fire.id, startsAt: at, buyIn: 100 } })).status, 200);
  assert.equal((await call(T, { token: max.token, body: { game: 'holdem', channelId: fire.id, startsAt: at + 4 * 3600_000, buyIn: 100 } })).status, 200);
});

test('a hearth deleted during a slots race: the race just stops', async (t) => {
  const { hearth, fire, people: [max, sam] } = await hearthWith(t, ['maxd', 'samd']);
  const T = `/api/servers/${hearth.id}/casino/tournaments`;
  const race = (await call(T, { token: max.token, body: { game: 'slots', channelId: fire.id, startsAt: Date.now() + 50, buyIn: 1000 } })).data;
  await call(`${T}/${race.id}`, { token: sam.token, body: { action: 'join' } });
  await wait(150);
  assert.equal((await call(`/api/servers/${hearth.id}/leave`, { token: max.token, body: {} })).status, 200);
  await wait(500); // past the race's end, which used to throw
  assert.equal((await call('/api/me', { token: sam.token })).status, 200);
});
