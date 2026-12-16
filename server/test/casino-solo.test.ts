import { test } from 'node:test';
import assert from 'node:assert/strict';
import { openDb } from '../src/db.ts';
import { createApp } from '../src/app.ts';
import { START_CHIPS } from '../src/casino.ts';
import { PLINKO_PAYS, plinkoSlots, minesMultiplier } from '../src/casino-solo.ts';
import { caller, listening } from './helpers.ts';

let path = Array(12).fill(0);
let minesAt = [0, 1, 2];
const db = openDb(':memory:');
const app = createApp({ db, publicDir: '/nonexistent', casino: { plinkoPath: () => path, minesAt: () => minesAt } });
let base = '';
listening(app, (url) => (base = url));
const call = caller(() => base);
const reg = async (username: string) => (await call('/api/register', { body: { username, password: 'password1' } })).data;
const choose = (n: number, k: number): number => (k === 0 ? 1 : (choose(n - 1, k - 1) * n) / k);

test('plinko pays back about 99% at every risk, and mines pays fair odds less 1%', () => {
  for (const risk of Object.keys(PLINKO_PAYS)) {
    const slots = plinkoSlots(risk);
    assert.equal(slots.length, 13);
    const back = slots.reduce((n, m, k) => n + (m * choose(12, k)) / 4096, 0);
    assert.ok(back > 0.98 && back < 0.995, `${risk} pays back ${back}`);
  }
  assert.equal(minesMultiplier(3, 0), 1);
  assert.ok(Math.abs(minesMultiplier(1, 1) - (25 / 24) * 0.99) < 1e-12);
  assert.ok(Math.abs(minesMultiplier(24, 1) - 25 * 0.99) < 1e-12);
});

test('plinko and mines at the casino', async () => {
  const max = await reg('maxs');
  const home = (await call('/api/servers', { body: { name: 'Solo' }, token: max.token })).data;
  const C = `/api/servers/${home.id}/casino`;
  const t = max.token;
  // Far left on high risk pays 170x.
  const edge = (await call(`${C}/plinko`, { token: t, body: { bet: 100, risk: 'high' } })).data;
  assert.deepEqual([edge.slot, edge.multiplier, edge.won], [0, 170, 17000]);
  path = [1, 0, 1, 0, 1, 0, 1, 0, 1, 0, 1, 0];
  const mid = (await call(`${C}/plinko`, { token: t, body: { bet: 100, risk: 'low' } })).data;
  assert.deepEqual([mid.slot, mid.won], [6, 50]);
  let chips = START_CHIPS - 200 + 17000 + 50;
  assert.equal(mid.wallet.chips, chips);
  assert.equal((await call(`${C}/plinko`, { token: t, body: { bet: 5, risk: 'low' } })).status, 400);
  assert.equal((await call(`${C}/plinko`, { token: t, body: { bet: 100, risk: 'wild' } })).status, 400);

  // Mines: three mines in the corner; two safe tiles, then cash out.
  const M = `${C}/mines`;
  const start = (await call(M, { token: t, body: { action: 'start', bet: 1000, mines: 3 } })).data;
  assert.equal(start.mines.at, undefined); // hidden while it's going
  assert.equal((await call(M, { token: t, body: { action: 'start', bet: 1000, mines: 3 } })).status, 400);
  assert.equal((await call(M, { token: t, body: { action: 'cashout' } })).status, 400);
  await call(M, { token: t, body: { action: 'pick', tile: 10 } });
  assert.equal((await call(M, { token: t, body: { action: 'pick', tile: 10 } })).status, 400);
  const two = (await call(M, { token: t, body: { action: 'pick', tile: 11 } })).data;
  const want = Math.floor(1000 * minesMultiplier(3, 2));
  // The board is kept: the lobby shows it after a reload.
  assert.deepEqual((await call(C, { token: t })).data.mines.game.picked, [10, 11]);
  const out = (await call(M, { token: t, body: { action: 'cashout' } })).data;
  assert.equal(out.mines.paid, want);
  assert.deepEqual(out.mines.at, [0, 1, 2]);
  chips += want - 1000;
  assert.equal(out.wallet.chips, chips);
  assert.ok(two.mines.next > two.mines.multiplier);

  // A mine ends it and keeps the bet.
  await call(M, { token: t, body: { action: 'start', bet: 500, mines: 3 } });
  const boom = (await call(M, { token: t, body: { action: 'pick', tile: 1 } })).data;
  assert.deepEqual([boom.mines.over, boom.mines.lost, boom.mines.paid, boom.wallet.chips], [true, true, 0, chips - 500]);

  // Every safe tile found cashes out by itself.
  minesAt = Array.from({ length: 24 }, (_, i) => i);
  await call(M, { token: t, body: { action: 'start', bet: 100, mines: 24 } });
  const all = (await call(M, { token: t, body: { action: 'pick', tile: 24 } })).data;
  assert.deepEqual([all.mines.over, all.mines.paid], [true, 2475]);
});
