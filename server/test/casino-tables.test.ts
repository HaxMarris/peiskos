import { test } from 'node:test';
import assert from 'node:assert/strict';
import { WebSocket } from 'ws';
import { openDb } from '../src/db.ts';
import { createApp } from '../src/app.ts';
import { INSIDE, OUTSIDE, payout, betNumbers } from '../src/roulette.ts';
import { roll, maxOdds, type Bet } from '../src/craps.ts';
import { START_CHIPS } from '../src/casino.ts';
import { caller, listening } from './helpers.ts';

let nextSpin = 0;
let nextDice: [number, number] = [3, 4];
const db = openDb(':memory:');
const app = createApp({
  db,
  publicDir: '/nonexistent',
  voice: { apiKey: 'devkey', apiSecret: 'a-secret-that-is-at-least-32-characters-long', apiUrl: 'http://127.0.0.1:9' },
  casino: { timing: { turnMs: 5000, awayTurnMs: 5000, pauseMs: 150, dealMs: 20, rouletteBetMs: 400, rouletteSpinMs: 400 }, spin: () => nextSpin, dice: () => nextDice },
});
let base = '';
listening(app, (url) => (base = url));
const call = caller(() => base);
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
/** Waits for something to be true, so a busy machine doesn't fail a test on timing. */
async function until(ready: () => boolean) {
  for (let i = 0; i < 500 && !ready(); i++) await wait(10);
  assert.ok(ready(), 'waited 5 seconds and it never happened');
}
const reg = async (username: string) => (await call('/api/register', { body: { username, password: 'password1' } })).data;

test('roulette: every bet pays 36 over its numbers, so the zero is the whole edge', () => {
  assert.equal(INSIDE.size, 37 + 57 + 12 + 22 + 11 + 6); // numbers, splits, streets, corners, lines, and six round the zero
  for (const [spot, ns] of [...INSIDE, ...Object.entries(OUTSIDE)]) {
    let back = 0;
    for (let n = 0; n <= 36; n++) back += payout(spot as string, 100, n);
    assert.equal(back, 3600, `${spot} covers ${ns}`);
  }
  assert.equal(payout('17', 10, 17), 360);
  assert.equal(payout('red', 10, 0), 0);
  assert.equal(payout('dozen2', 10, 13), 30);
  assert.deepEqual(betNumbers('column1')!.slice(0, 3), [1, 4, 7]);
  assert.equal(betNumbers('1,5'), undefined); // not side by side
  assert.equal(betNumbers('3,4'), undefined); // across the end of a street
});

test('craps: line bets, odds, come bets and one-roll bets', () => {
  const b = (spot: Bet['spot'], chips = 100, on?: number): Bet => ({ userId: 1, spot, chips, on });
  const paid = (r: ReturnType<typeof roll>) => r.outcomes.map((o) => [o.bet.spot, o.paid, o.kept]);
  // Come-out: 7 wins the pass line, loses don't pass; 12 pushes don't pass.
  assert.deepEqual(paid(roll([b('pass'), b('dontpass')], null, [3, 4])), [['pass', 200, false], ['dontpass', 0, false]]);
  assert.deepEqual(paid(roll([b('dontpass')], null, [6, 6])), [['dontpass', 0, true]]);
  // A point is set, then made: pass and its odds (6 pays 6 to 5) win.
  const set = roll([b('pass')], null, [2, 4]);
  assert.equal(set.point, 6);
  const made = roll([b('pass'), b('passodds', 500), b('place8', 60)], 6, [5, 1]);
  assert.deepEqual(paid(made), [['pass', 200, false], ['passodds', 1100, false], ['place8', 0, true]]);
  assert.equal(made.point, null);
  // Seven out: don't pass and laid odds (6 pays 5 to 6) win, place bets lose.
  const out = roll([b('dontpass'), b('dontodds', 600), b('place6', 60)], 6, [3, 4]);
  assert.deepEqual(paid(out), [['dontpass', 200, false], ['dontodds', 1100, false], ['place6', 0, false]]);
  assert.equal(out.sevenOut, true);
  // A place bet pays 7 to 6 and stays up.
  assert.deepEqual(paid(roll([b('place6', 60)], 4, [3, 3])), [['place6', 70, true]]);
  // A come bet moves to its number, then wins on it.
  const come = b('come');
  roll([come], 4, [4, 5]);
  assert.equal(come.on, 9);
  assert.deepEqual(paid(roll([come], 4, [5, 4])), [['come', 200, false]]);
  // Field: 2 and 12 pay double; any 7 pays 4 to 1; any craps 7 to 1.
  assert.deepEqual(paid(roll([b('field'), b('any7'), b('anycraps')], null, [1, 1])), [['field', 300, false], ['any7', 0, false], ['anycraps', 800, false]]);
  assert.equal(maxOdds('passodds', 4, 100), 300);
  assert.equal(maxOdds('dontodds', 6, 100), 600);
});

function listen(token: string) {
  const ws = new WebSocket(base.replace('http', 'ws') + '/ws?token=' + token);
  const events: any[] = [];
  ws.on('message', (d) => events.push(JSON.parse(String(d))));
  const ready = new Promise<void>((r) => ws.once('message', () => r()));
  return { ws, events, ready };
}

async function atFire(t: any, names: string[]) {
  const people = [];
  for (const n of names) people.push(await reg(n));
  const hearth = (await call('/api/servers', { body: { name: 'Tables' }, token: people[0].token })).data;
  for (const p of people.slice(1)) await call('/api/join', { body: { inviteCode: hearth.inviteCode }, token: p.token });
  const made = (await call(`/api/servers/${hearth.id}/channels`, { body: { name: 'Fire', kind: 'voice' }, token: people[0].token })).data;
  const fire = made.channels.find((c: any) => c.kind === 'voice');
  const socks = people.map((p) => listen(p.token));
  t.after(() => socks.forEach((x) => x.ws.close()));
  await Promise.all(socks.map((x) => x.ready));
  for (const x of socks) x.ws.send(JSON.stringify({ type: 'voice_join', channelId: fire.id }));
  await wait(100);
  for (const x of socks) x.ws.send(JSON.stringify({ type: 'casino', channelId: fire.id }));
  await wait(50);
  return { hearth, fire, people, socks };
}
const chipsOf = async (token: string, h: number) => (await call(`/api/servers/${h}/casino`, { token })).data.wallet;

test('roulette at the fire: bets wait for the spin, then pay', async (t) => {
  const { hearth, fire, people: [max, sam], socks } = await atFire(t, ['maxr', 'samr']);
  const R = `/api/channels/${fire.id}/roulette`;
  const first = await call(R, { token: max.token, body: { action: 'bet', spot: '17', chips: 100 } });
  assert.equal(first.status, 200);
  assert.ok(first.data.table.closesAt > Date.now());
  await call(R, { token: sam.token, body: { action: 'bet', bets: [{ spot: 'red', chips: 50 }, { spot: '0,1,2,3', chips: 40 }] } });
  assert.equal((await call(R, { token: sam.token, body: { action: 'bet', spot: '1,5', chips: 10 } })).status, 400);
  assert.equal((await chipsOf(max.token, hearth.id)).inPlay, 100);
  nextSpin = 17;
  const tables = () => socks[1].events.filter((e) => e.type === 'roulette').map((e) => e.table);
  await until(() => tables().some((t) => t.spin)); // the clock runs out and the wheel turns
  assert.equal((await call(R, { token: max.token, body: { action: 'bet', spot: 'red', chips: 10 } })).status, 400);
  await until(() => tables().at(-1).history[0] === 17);
  const m = await chipsOf(max.token, hearth.id);
  assert.deepEqual([m.chips, m.inPlay], [START_CHIPS - 100 + 3600, 0]);
  const s = await chipsOf(sam.token, hearth.id);
  assert.equal(s.chips, START_CHIPS - 90); // 17 is black
  // Everyone at the fire saw the wheel turn, and the result once it stopped.
  assert.ok(socks[1].events.some((e) => e.type === 'roulette' && e.table.spin?.result === 17));
  assert.equal(socks[1].events.filter((e) => e.type === 'roulette').at(-1).table.history[0], 17);
  // Taking bets back before the spin.
  await call(R, { token: sam.token, body: { action: 'bet', spot: 'black', chips: 30 } });
  await call(R, { token: sam.token, body: { action: 'clear' } });
  assert.equal((await chipsOf(sam.token, hearth.id)).chips, START_CHIPS - 90);
});

test('craps at the fire: the shooter rolls, everyone settles, the dice move on a seven out', async (t) => {
  const { hearth, fire, people: [max, sam] } = await atFire(t, ['maxd', 'samd']);
  const C = `/api/channels/${fire.id}/craps`;
  const first = await call(C, { token: max.token, body: { action: 'bet', spot: 'pass', chips: 100 } });
  assert.equal(first.data.table.shooter, max.user.id);
  assert.equal((await call(C, { token: sam.token, body: { action: 'bet', spot: 'come', chips: 100 } })).status, 400);
  await call(C, { token: sam.token, body: { action: 'bet', spot: 'dontpass', chips: 100 } });
  assert.equal((await call(C, { token: sam.token, body: { action: 'roll' } })).status, 400);
  nextDice = [2, 2];
  const point = (await call(C, { token: max.token, body: { action: 'roll' } })).data.table;
  assert.equal(point.point, 4);
  assert.equal((await call(C, { token: max.token, body: { action: 'bet', spot: 'passodds', chips: 301 } })).status, 400);
  await call(C, { token: max.token, body: { action: 'bet', spot: 'passodds', chips: 300 } });
  assert.equal((await call(C, { token: max.token, body: { action: 'take', spot: 'pass' } })).status, 400);
  nextDice = [3, 4];
  const out = (await call(C, { token: max.token, body: { action: 'roll' } })).data.table;
  assert.deepEqual([out.point, out.shooter, out.bets.length], [null, sam.user.id, 0]);
  assert.equal((await chipsOf(max.token, hearth.id)).chips, START_CHIPS - 400);
  assert.deepEqual([(await chipsOf(sam.token, hearth.id)).chips, (await chipsOf(sam.token, hearth.id)).inPlay], [START_CHIPS + 100, 0]);
});
