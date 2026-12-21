// The daily puzzle: the same puzzle for everyone each day, checked on the server, and each hearth's
// post of the day's results with streaks.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { WebSocket } from 'ws';
import { openDb } from '../src/db.ts';
import { createApp } from '../src/app.ts';
import { answerFor, isSolved, puzzleFor, turn } from '../src/puzzle.ts';
import { caller, listening } from './helpers.ts';

let clock = Date.parse('2026-12-21T17:00:00Z'); // a Monday
let base = '';
const app = createApp({
  db: openDb(':memory:'), publicDir: '/nonexistent', uploadDir: join(mkdtempSync(join(tmpdir(), 'peiskos-puzzle-')), 'uploads'),
  puzzle: { now: () => clock },
});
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
  return { ws, next };
}

let n = 0;
async function people(...names: string[]) {
  const out: any[] = [];
  for (const name of names) out.push((await call('/api/register', { body: { username: `${name}${++n}`, password: 'password1' } })).data);
  return out;
}
async function hearth(host: any, ...others: any[]) {
  const server = (await call('/api/servers', { body: { name: 'Den' }, token: host.token })).data;
  for (const o of others) await call('/api/join', { body: { inviteCode: server.inviteCode }, token: o.token });
  return server;
}
const start = async (who: any) => (await call('/api/puzzle/start', { body: {}, token: who.token })).data;
const solve = async (who: any, p: any, extra: { turns?: number[]; taps?: number } = {}) => {
  const turns = extra.turns ?? answerFor(p.day);
  return call('/api/puzzle/solve', { body: { day: p.day, turns, taps: extra.taps ?? turns.reduce((a, b) => a + b, 0) }, token: who.token });
};
const hearthAs = async (id: number, who: any) => (await call('/api/servers', { token: who.token })).data.find((s: any) => s.id === id);
const messagesIn = async (channelId: number, who: any) => (await call(`/api/channels/${channelId}/messages`, { token: who.token })).data;

test('each day has one puzzle that starts unsolved and can be solved', () => {
  for (let i = 0; i < 90; i++) {
    const day = new Date(Date.parse('2026-12-20T12:00:00Z') + i * 864e5).toISOString().slice(0, 10);
    const p = puzzleFor(day);
    assert.deepEqual(puzzleFor(day), p, 'the same day makes the same puzzle');
    assert.equal(p.tiles.length, p.size * p.size);
    assert.ok(p.size >= 5 && p.size <= 7);
    assert.equal(isSolved(p.tiles, p.size, p.source), false);
    const answer = answerFor(day);
    assert.equal(isSolved(p.tiles.map((t, j) => turn(t, answer[j])), p.size, p.source), true);
    // Lines on all four sides look the same any way round, so there are few of them.
    assert.ok(p.tiles.filter((t) => t === 15).length <= 2, `${day} has too many crossings`);
  }
  assert.equal(puzzleFor('2026-12-20').number, 1);
  assert.equal(puzzleFor('2026-12-21').size, 5); // Monday's is the smallest
  assert.equal(puzzleFor('2026-12-26').size, 7); // Saturday's is the biggest
});

test('a solve is checked, timed from opening, and posted in the hearth with everyone who solves it after', async () => {
  clock = Date.parse('2026-12-21T17:00:00Z');
  const [ann, ben] = await people('ann', 'ben');
  const den = await hearth(ann, ben);
  const room = den.channels.find((c: any) => c.kind === 'text').id;
  const benSees = await socket(ben.token);

  const p = await start(ann);
  assert.equal(p.day, '2026-12-21');
  assert.equal(p.solved, null);
  assert.equal(p.startedAt, clock);
  // Opening it again doesn't restart the clock.
  clock += 30_000;
  assert.equal((await start(ann)).startedAt, clock - 30_000);
  clock += 42_000;

  assert.equal((await solve(ann, p, { turns: p.tiles.map(() => 0) })).status, 400);
  const fewest = answerFor(p.day).reduce((a, b) => a + b, 0);
  assert.equal((await solve(ann, p, { taps: fewest - 1 })).status, 400);
  assert.equal((await solve(ann, p, { turns: [1, 2] })).status, 400);
  const done = await solve(ann, p, { taps: fewest + 3 });
  assert.equal(done.status, 200);
  assert.deepEqual([done.data.solved.taps, done.data.solved.seconds, done.data.streak], [fewest + 3, 72, 1]);

  // Ann solved first, so the post is hers, in the hearth's first room.
  const posted = await benSees.next((e) => e.type === 'message' && e.message.puzzle);
  assert.equal(posted.message.channelId, room);
  assert.equal(posted.message.authorId, ann.user.id);
  assert.deepEqual(posted.message.puzzle.results.map((r: any) => [r.userId, r.taps, r.seconds, r.streak]), [[ann.user.id, fewest + 3, 72, 1]]);

  // Ben solves it in fewer taps: the same post fills in, and he's on top.
  await start(ben);
  clock += 10_000;
  assert.equal((await solve(ben, p)).status, 200);
  const updated = await benSees.next((e) => e.type === 'message_updated' && e.message.puzzle);
  assert.deepEqual(updated.message.puzzle.results.map((r: any) => r.userId), [ben.user.id, ann.user.id]);
  assert.equal((await messagesIn(room, ann)).filter((m: any) => m.puzzle).length, 1);

  // Solving again changes nothing.
  assert.equal((await solve(ann, p, { taps: fewest })).data.solved.taps, fewest + 3);
  const mine = (await hearthAs(den.id, ann)).puzzle;
  assert.deepEqual([mine.on, mine.solved.taps, mine.streak, mine.channelId], [true, fewest + 3, 1, room]);
  const today = (await call(`/api/servers/${den.id}/puzzle`, { token: ann.token })).data;
  assert.equal(today.results.length, 2);
  benSees.ws.close();
});

test('streaks count days in a row, and a missed day ends one', async () => {
  clock = Date.parse('2026-12-21T17:00:00Z');
  const [cat] = await people('cat');
  await hearth(cat);
  for (let i = 0; i < 3; i++) {
    const p = await start(cat);
    assert.equal((await solve(cat, p)).data.streak, i + 1);
    clock += 864e5;
  }
  // The next day isn't solved yet, and the streak still stands.
  assert.equal((await start(cat)).streak, 3);
  clock += 864e5;
  const after = await start(cat);
  assert.equal(after.streak, 0);
  assert.equal((await solve(cat, after)).data.streak, 1);
});

test('one started before midnight Eastern can be finished just after; older ones are over', async () => {
  clock = Date.parse('2026-12-22T04:50:00Z'); // 11:50 pm on the 21st in New York
  const [dee] = await people('dee');
  const p = await start(dee);
  assert.equal(p.day, '2026-12-21');
  clock = Date.parse('2026-12-22T05:20:00Z');
  const done = await solve(dee, p);
  assert.equal(done.status, 200);
  assert.equal(done.data.day, '2026-12-21');
  clock += 2 * 864e5;
  assert.equal((await call('/api/puzzle/solve', { body: { day: '2026-12-21', turns: answerFor('2026-12-21'), taps: 999 }, token: dee.token })).status, 400);
});

test('a hearth can pick the room for its puzzle posts, or turn them off', async () => {
  clock = Date.parse('2026-12-23T17:00:00Z');
  const [eve, fay, gil] = await people('eve', 'fay', 'gil');
  const den = await hearth(eve, fay, gil);
  const games = (await call(`/api/servers/${den.id}/channels`, { body: { name: 'games', kind: 'text' }, token: eve.token })).data.channels.find((c: any) => c.name === 'games').id;
  assert.equal((await call(`/api/servers/${den.id}`, { method: 'PATCH', body: { puzzleChannelId: 'off' }, token: fay.token })).status, 403);
  await call(`/api/servers/${den.id}`, { method: 'PATCH', body: { puzzleChannelId: 'off' }, token: eve.token });
  assert.equal((await hearthAs(den.id, fay)).puzzle.on, false);
  await solve(fay, await start(fay));
  assert.equal((await messagesIn(games, eve)).filter((m: any) => m.puzzle).length, 0);

  const set = await call(`/api/servers/${den.id}`, { method: 'PATCH', body: { puzzleChannelId: games }, token: eve.token });
  assert.equal(set.status, 200);
  assert.deepEqual([set.data.puzzle.on, set.data.puzzle.channelId], [true, games]);
  await solve(gil, await start(gil));
  const posts = (await messagesIn(games, eve)).filter((m: any) => m.puzzle);
  assert.equal(posts.length, 1);
  // Fay solved while it was off; she's in the results all the same.
  assert.deepEqual(posts[0].puzzle.results.map((r: any) => r.userId).sort(), [fay.user.id, gil.user.id].sort());
  assert.equal((await call(`/api/servers/${den.id}`, { method: 'PATCH', body: { puzzleChannelId: 999999 }, token: eve.token })).status, 400);
});
