import { test } from 'node:test';
import assert from 'node:assert/strict';
import { WebSocket } from 'ws';
import { openDb } from '../src/db.ts';
import { createApp } from '../src/app.ts';
import { START_CHIPS } from '../src/casino.ts';
import { countFace, raises } from '../src/casino-liars.ts';
import { caller, listening } from './helpers.ts';

const cups = new Map<number, number[]>();
const db = openDb(':memory:');
const app = createApp({
  db,
  publicDir: '/nonexistent',
  voice: { apiKey: 'devkey', apiSecret: 'a-secret-that-is-at-least-32-characters-long', apiUrl: 'http://127.0.0.1:9' },
  casino: { timing: { turnMs: 5000, awayTurnMs: 5000, pauseMs: 150, dealMs: 20, liarsTurnMs: 5000, liarsRevealMs: 60 }, liarsRoll: (id) => cups.get(id) ?? [2, 3, 4, 5, 6] },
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

test("liar's dice: ones are wild, and a bid has to go up", () => {
  assert.equal(countFace([[1, 3, 3], [3, 6]], 3), 4);
  assert.equal(raises(null, { qty: 1, face: 2 }), true);
  assert.equal(raises({ qty: 3, face: 4 }, { qty: 3, face: 5 }), true);
  assert.equal(raises({ qty: 3, face: 4 }, { qty: 3, face: 4 }), false);
  assert.equal(raises({ qty: 3, face: 4 }, { qty: 2, face: 6 }), false);
  assert.equal(raises({ qty: 3, face: 6 }, { qty: 4, face: 2 }), true);
});

test("liar's dice at the fire: stakes, hidden cups, calls, and the pot", async (t) => {
  const people = [await reg('maxl'), await reg('saml')];
  const [max, sam] = people;
  const hearth = (await call('/api/servers', { body: { name: 'Dice' }, token: max.token })).data;
  await call('/api/join', { body: { inviteCode: hearth.inviteCode }, token: sam.token });
  const fire = (await call(`/api/servers/${hearth.id}/channels`, { body: { name: 'Fire', kind: 'voice' }, token: max.token })).data.channels.find((c: any) => c.kind === 'voice');
  const socks = people.map((p) => listen(p.token));
  t.after(() => socks.forEach((x) => x.ws.close()));
  await Promise.all(socks.map((x) => x.ready));
  for (const x of socks) x.ws.send(JSON.stringify({ type: 'voice_join', channelId: fire.id }));
  await wait(100);
  const L = `/api/channels/${fire.id}/liars`;
  const chips = async (u: any) => (await call(`/api/servers/${hearth.id}/casino`, { token: u.token })).data.wallet;

  await call(L, { token: max.token, body: { action: 'open', stake: 1000 } });
  assert.equal((await call(L, { token: max.token, body: { action: 'start' } })).status, 400); // nobody else yet
  await call(L, { token: sam.token, body: { action: 'join' } });
  assert.equal((await chips(sam)).inPlay, 1000);
  assert.equal((await call(L, { token: sam.token, body: { action: 'start' } })).status, 400); // only the host starts
  // Max has 3s and ones; Sam has nothing of use.
  cups.set(max.user.id, [1, 1, 3, 3, 3]);
  cups.set(sam.user.id, [2, 2, 4, 5, 6]);
  let g = (await call(L, { token: max.token, body: { action: 'start' } })).data.game;
  assert.deepEqual(g.mine, [1, 1, 3, 3, 3]);
  // Sam's app hears only Sam's cup.
  await wait(50);
  const samView = socks[1].events.filter((e) => e.type === 'liars_dice').at(-1).game;
  assert.deepEqual(samView.mine, [2, 2, 4, 5, 6]);
  assert.ok(!JSON.stringify(samView).includes('"dice"'));

  // Play the round: whoever's turn it is bids 5 threes, the other calls. There are exactly 5.
  const first = g.turn === max.user.id ? max : sam;
  const second = first === max ? sam : max;
  assert.equal((await call(L, { token: second.token, body: { action: 'bid', qty: 1, face: 2 } })).status, 400);
  await call(L, { token: first.token, body: { action: 'bid', qty: 5, face: 3 } });
  assert.equal((await call(L, { token: second.token, body: { action: 'bid', qty: 5, face: 2 } })).status, 400); // not a raise
  g = (await call(L, { token: second.token, body: { action: 'call' } })).data.game;
  assert.deepEqual([g.phase, g.call.count, g.call.loser], ['reveal', 5, second.user.id]);
  assert.equal(g.seats.find((s: any) => s.userId === second.user.id).count, 4);
  assert.equal(g.call.dice[second.user.id].length, 5); // the cups as they were when called

  // Sam leaves the fire mid-game: out, and Max takes the pot.
  await wait(120);
  socks[1].ws.send(JSON.stringify({ type: 'voice_leave' }));
  await call(L, { token: sam.token, body: { action: 'leave' } });
  await wait(100);
  g = socks[0].events.filter((e) => e.type === 'liars_dice').at(-1).game;
  assert.deepEqual([g.phase, g.winner], ['done', max.user.id]);
  assert.deepEqual([(await chips(max)).chips, (await chips(max)).inPlay], [START_CHIPS + 1000, 0]);
  assert.deepEqual([(await chips(sam)).chips, (await chips(sam)).inPlay], [START_CHIPS - 1000, 0]);
});
