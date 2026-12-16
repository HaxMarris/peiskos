import { test } from 'node:test';
import assert from 'node:assert/strict';
import { WebSocket } from 'ws';
import { openDb } from '../src/db.ts';
import { createApp } from '../src/app.ts';
import { ROULETTE_MAX_PLAYERS } from '../src/casino-tables.ts';
import { LIARS_MAX_PLAYERS } from '../src/casino-liars.ts';
import { caller, listening } from './helpers.ts';

// A long betting clock, so a crowd can get its chips down before the wheel turns.
const app = createApp({
  db: openDb(':memory:'),
  publicDir: '/nonexistent',
  voice: { apiKey: 'devkey', apiSecret: 'a-secret-that-is-at-least-32-characters-long', apiUrl: 'http://127.0.0.1:9' },
  casino: { timing: { turnMs: 5000, awayTurnMs: 5000, pauseMs: 150, dealMs: 20, rouletteBetMs: 60_000, rouletteSpinMs: 60, liarsTurnMs: 5000, liarsRevealMs: 60 } },
});
let base = '';
listening(app, (url) => (base = url));
const call = caller(() => base);
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

test('roulette takes 24 players on a spin and liar\'s dice 4', async (t) => {
  assert.equal(ROULETTE_MAX_PLAYERS, 24);
  assert.equal(LIARS_MAX_PLAYERS, 4);
  const people: any[] = [];
  for (let i = 0; i <= ROULETTE_MAX_PLAYERS; i++) people.push((await call('/api/register', { body: { username: `crowd${i}`, password: 'password1' } })).data);
  const hearth = (await call('/api/servers', { body: { name: 'Crowd' }, token: people[0].token })).data;
  for (const p of people.slice(1)) await call('/api/join', { body: { inviteCode: hearth.inviteCode }, token: p.token });
  const fire = (await call(`/api/servers/${hearth.id}/channels`, { body: { name: 'Fire', kind: 'voice' }, token: people[0].token })).data.channels.find((c: any) => c.kind === 'voice');
  const socks = people.map((p) => {
    const ws = new WebSocket(base.replace('http', 'ws') + '/ws?token=' + p.token);
    t.after(() => ws.close());
    return new Promise<WebSocket>((r) => ws.once('message', () => r(ws)));
  });
  for (const ws of await Promise.all(socks)) ws.send(JSON.stringify({ type: 'voice_join', channelId: fire.id }));
  await wait(200);
  for (const p of people) await call(`/api/servers/${hearth.id}/casino`, { token: p.token }); // opens each wallet

  const R = `/api/channels/${fire.id}/roulette`;
  for (const p of people.slice(0, ROULETTE_MAX_PLAYERS)) {
    const r = await call(R, { token: p.token, body: { action: 'bet', spot: 'red', chips: 10 } });
    assert.equal(r.status, 200, r.data?.error);
  }
  const late = await call(R, { token: people[ROULETTE_MAX_PLAYERS].token, body: { action: 'bet', spot: 'red', chips: 10 } });
  assert.equal(late.status, 400);
  assert.match(late.data.error, /full \(24 players\)/);
  // Someone already in can still add to their bets.
  assert.equal((await call(R, { token: people[0].token, body: { action: 'bet', spot: 'black', chips: 10 } })).status, 200);

  const L = `/api/channels/${fire.id}/liars`;
  await call(L, { token: people[0].token, body: { action: 'open', stake: 100 } });
  for (const p of people.slice(1, LIARS_MAX_PLAYERS)) assert.equal((await call(L, { token: p.token, body: { action: 'join' } })).status, 200);
  const fifth = await call(L, { token: people[LIARS_MAX_PLAYERS].token, body: { action: 'join' } });
  assert.equal(fifth.status, 400);
  assert.match(fifth.data.error, /full \(4 players\)/);
});
