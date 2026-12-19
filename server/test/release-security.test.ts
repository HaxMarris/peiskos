// Security checks for the December 2026 release: the new casino games, tournaments and holiday
// gifts, and the hardening in #252. Each test is one way in that has to stay closed.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { WebSocket } from 'ws';
import { openDb } from '../src/db.ts';
import { createApp } from '../src/app.ts';
import { START_CHIPS } from '../src/casino.ts';
import { caller, listening } from './helpers.ts';

const db = openDb(':memory:');
const app = createApp({
  db,
  publicDir: '/nonexistent',
  voice: { apiKey: 'devkey', apiSecret: 'a-secret-that-is-at-least-32-characters-long', apiUrl: 'http://127.0.0.1:9' },
  casino: { timing: { turnMs: 5000, awayTurnMs: 5000, pauseMs: 50, dealMs: 5, rouletteBetMs: 60_000, liarsTurnMs: 60_000, leadMs: 0 } },
  gifts: { season: 'on' },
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

let n = 0;
/** A hearth with a fire, its people (the first made it), and an outsider in a hearth of their own. */
async function setup(t: any, count = 2) {
  const tag = ++n;
  const people = [];
  for (let i = 0; i < count; i++) people.push(await reg(`sec${tag}p${i}`));
  const outsider = await reg(`sec${tag}out`);
  const hearth = (await call('/api/servers', { body: { name: 'Safe' }, token: people[0].token })).data;
  for (const p of people.slice(1)) await call('/api/join', { body: { inviteCode: hearth.inviteCode }, token: p.token });
  const made = await call(`/api/servers/${hearth.id}/channels`, { body: { name: 'Fire', kind: 'voice' }, token: people[0].token });
  const fire = made.data.channels.find((c: any) => c.kind === 'voice');
  const other = (await call('/api/servers', { body: { name: 'Elsewhere' }, token: outsider.token })).data;
  const otherFire = (await call(`/api/servers/${other.id}/channels`, { body: { name: 'Far', kind: 'voice' }, token: outsider.token })).data.channels.find((c: any) => c.kind === 'voice');
  const socks = [...people, outsider].map((p) => listen(p.token));
  t.after(() => socks.forEach((x) => x.ws.close()));
  await Promise.all(socks.map((x) => x.ready));
  const sit = async (i: number, channelId: number) => {
    socks[i].ws.send(JSON.stringify({ type: 'voice_join', channelId }));
    await wait(80);
  };
  return { hearth, fire, people, outsider, other, otherFire, socks, sit };
}
const chipsOf = async (hearthId: number, token: string) => (await call(`/api/servers/${hearthId}/casino`, { token })).data.wallet;

test("someone outside a hearth can't touch its casino, tournaments or gifts", async (t) => {
  const { hearth, fire, people: [max, sam], outsider } = await setup(t);
  const C = `/api/servers/${hearth.id}/casino`;
  for (const [path, body] of [
    ['', undefined],
    ['/free', {}],
    ['/plinko', { risk: 'low', bet: 100 }],
    ['/mines', { action: 'start', mines: 3, bet: 100 }],
    ['/tournaments', { game: 'slots', channelId: fire.id, startsAt: Date.now() + 60_000, buyIn: 100 }],
  ] as const) {
    const r = await call(C + path, { token: outsider.token, body });
    assert.ok(r.status === 403 || r.status === 404, `${path || 'GET casino'} gave ${r.status}`);
  }
  // A tournament in the hearth: the outsider can't join, cancel or spin in it.
  const tour = (await call(`${C}/tournaments`, { token: max.token, body: { game: 'slots', channelId: fire.id, startsAt: Date.now() + 60_000, buyIn: 100 } })).data;
  for (const body of [{ action: 'join' }, { action: 'cancel' }]) {
    const r = await call(`${C}/tournaments/${tour.id}`, { token: outsider.token, body });
    assert.ok(r.status === 403 || r.status === 404, `${body.action} gave ${r.status}`);
  }
  // And a member who didn't set it up (and doesn't manage the hearth) can't call it off.
  assert.equal((await call(`${C}/tournaments/${tour.id}`, { token: sam.token, body: { action: 'cancel' } })).status, 403);
  // Gifts: not into a hearth you're not in, and not to someone outside it.
  assert.equal((await call(`/api/servers/${hearth.id}/gifts`, { token: outsider.token, body: { to: max.user.id, kind: 'cocoa' } })).status, 404);
  assert.equal((await call(`/api/servers/${hearth.id}/gifts`, { token: max.token, body: { to: outsider.user.id, kind: 'cocoa' } })).status, 404);
});

test("a tournament can't be set at another hearth's fire or reached through another hearth", async (t) => {
  const { hearth, people: [max], outsider, other, otherFire } = await setup(t);
  const theirs = await call(`/api/servers/${hearth.id}/casino/tournaments`, { token: max.token, body: { game: 'slots', channelId: otherFire.id, startsAt: Date.now() + 60_000, buyIn: 100 } });
  assert.equal(theirs.status, 400);
  // The outsider's own tournament, asked for through Max's hearth: gone.
  const mine = (await call(`/api/servers/${other.id}/casino/tournaments`, { token: outsider.token, body: { game: 'slots', channelId: otherFire.id, startsAt: Date.now() + 60_000, buyIn: 100 } })).data;
  assert.equal((await call(`/api/servers/${hearth.id}/casino/tournaments/${mine.id}`, { token: max.token, body: { action: 'join' } })).status, 404);
  assert.equal((await chipsOf(hearth.id, max.token)).chips, START_CHIPS);
});

test('games at a fire take only people sitting at that fire', async (t) => {
  const { hearth, fire, people: [max], otherFire, sit } = await setup(t);
  const games = (channelId: number) => [
    [`/api/channels/${channelId}/roulette`, { action: 'bet', spot: 'red', chips: 100 }],
    [`/api/channels/${channelId}/craps`, { action: 'bet', spot: 'pass', chips: 100 }],
    [`/api/channels/${channelId}/liars`, { action: 'open', stake: 100 }],
    [`/api/channels/${channelId}/battles`, { players: 2, cases: ['skog'] }],
    [`/api/channels/${channelId}/poker`, { action: 'sit', seat: 0, buyIn: 400 }],
  ] as const;
  // Not at any fire.
  for (const [path, body] of games(fire.id)) assert.equal((await call(path, { token: max.token, body })).status, 400, path);
  // At their own fire, but not another hearth's.
  await sit(0, fire.id);
  for (const [path, body] of games(otherFire.id)) assert.equal((await call(path, { token: max.token, body })).status, 400, path);
  assert.equal((await chipsOf(hearth.id, max.token)).chips, START_CHIPS);
});

test('bets that are negative, fractional, huge or not numbers are refused, and no chips move', async (t) => {
  const { hearth, fire, people: [max], sit } = await setup(t);
  await sit(0, fire.id);
  const C = `/api/servers/${hearth.id}/casino`;
  // The casino's speed limit isn't what's tested here: wait it out and ask again.
  const ask = async (path: string, body: unknown) => {
    let r = await call(path, { token: max.token, body });
    while (r.status === 429) {
      await wait(300);
      r = await call(path, { token: max.token, body });
    }
    return r;
  };
  const bad = [-100, 0, 0.5, 1e12, 'NaN', '100; DROP TABLE casino_wallets', null, { n: 100 }];
  for (const v of bad) {
    for (const [path, body] of [
      [`${C}/plinko`, { risk: 'low', bet: v }],
      [`${C}/mines`, { action: 'start', mines: 3, bet: v }],
      [`/api/channels/${fire.id}/roulette`, { action: 'bet', spot: 'red', chips: v }],
      [`/api/channels/${fire.id}/roulette`, { action: 'bet', bets: [{ spot: 'red', chips: 100 }, { spot: 'black', chips: v }] }],
      [`/api/channels/${fire.id}/craps`, { action: 'bet', spot: 'pass', chips: v }],
      [`/api/channels/${fire.id}/liars`, { action: 'open', stake: v }],
      [`${C}/tournaments`, { game: 'slots', channelId: fire.id, startsAt: Date.now() + 60_000, buyIn: v }],
    ] as const) {
      const r = await ask(path, body);
      assert.equal(r.status, 400, `${path} with ${JSON.stringify(v)} gave ${r.status}`);
    }
  }
  // Bad spots and settings too.
  // Names off the object's prototype aren't bets: a 'toString' bet used to be taken, then crash the server at the spin.
  for (const spot of ['__proto__', 'toString', 'constructor', 'hasOwnProperty'])
    assert.equal((await ask(`/api/channels/${fire.id}/roulette`, { action: 'bet', spot, chips: 100 })).status, 400, spot);
  assert.equal((await ask(`/api/channels/${fire.id}/craps`, { action: 'bet', spot: 'constructor', chips: 100 })).status, 400);
  assert.equal((await ask(`${C}/plinko`, { risk: 'toString', bet: 100 })).status, 400);
  assert.equal((await ask(`${C}/mines`, { action: 'start', mines: 25, bet: 100 })).status, 400);
  const w = await chipsOf(hearth.id, max.token);
  assert.equal(w.chips, START_CHIPS);
  assert.equal(w.inPlay, 0);
  // More than you have is refused as well.
  assert.equal((await ask(`${C}/plinko`, { risk: 'low', bet: START_CHIPS + 10 })).status, 400);
  assert.equal((await chipsOf(hearth.id, max.token)).chips, START_CHIPS);
});

test("hidden things stay hidden: where the mines are, other people's cups, and a spin's winnings", async (t) => {
  const { hearth, fire, people: [max, sam], socks, sit } = await setup(t);
  const C = `/api/servers/${hearth.id}/casino`;
  // Mines: the board's mines aren't sent until the round is over, in the answer or on reload.
  const started = (await call(`${C}/mines`, { token: max.token, body: { action: 'start', mines: 5, bet: 100 } })).data;
  assert.equal(started.mines.at, undefined);
  assert.equal((await call(C, { token: max.token })).data.mines.game.at, undefined);
  assert.ok(!JSON.stringify((await call(C, { token: max.token })).data.mines).includes('"at"'));
  const done = (await call(`${C}/mines`, { token: max.token, body: { action: 'pick', tile: 0 } })).data;
  if (!done.mines.over) await call(`${C}/mines`, { token: max.token, body: { action: 'cashout' } });
  assert.equal((await call(C, { token: max.token })).data.mines.game.at.length, 5);

  // Liar's dice: each app only hears about its own cup until a call.
  await sit(0, fire.id);
  await sit(1, fire.id);
  const L = `/api/channels/${fire.id}/liars`;
  await call(L, { token: max.token, body: { action: 'open', stake: 100 } });
  await call(L, { token: sam.token, body: { action: 'join' } });
  await call(L, { token: max.token, body: { action: 'start' } });
  await wait(50);
  for (const [i, me] of [[0, max], [1, sam]] as const) {
    const game = socks[i].events.filter((e) => e.type === 'liars_dice').at(-1).game;
    assert.equal(game.phase, 'bidding');
    assert.equal(game.mine.length, 5);
    assert.equal(game.call, null);
    // Seats say how many dice, not which.
    for (const s of game.seats) assert.deepEqual(Object.keys(s).sort(), ['count', 'out', 'userId']);
    assert.ok(game.seats.some((s: any) => s.userId === me.user.id));
  }
  assert.ok(!socks[2].events.some((e) => e.type === 'liars_dice' && e.game?.mine), "the outsider hears nothing of the game");

  // Roulette: while the wheel turns, what anyone won isn't sent.
  await call(`/api/channels/${fire.id}/roulette`, { token: max.token, body: { action: 'bet', spot: 'red', chips: 100 } });
  const table = socks[1].events.filter((e) => e.type === 'roulette').at(-1).table;
  assert.equal(table.spin, null);
  assert.equal(table.bets[0].userId, max.user.id);
});

test("a gift's note and sender are only for the person it's for, and the note can't carry hidden text", async (t) => {
  const { hearth, people: [max, sam, ida] } = await setup(t, 3);
  const G = `/api/servers/${hearth.id}/gifts`;
  const left = await call(G, { token: max.token, body: { to: sam.user.id, kind: 'cocoa', note: 'hi\u202Eevil\u2066 there' } });
  assert.equal(left.status, 200);
  const gifts = async (u: any) => (await call('/api/servers', { token: u.token })).data.find((h: any) => h.id === hearth.id).gifts;
  const idaSees = await gifts(ida);
  assert.deepEqual(idaSees.waiting, [sam.user.id]);
  assert.deepEqual(idaSees.mine, []);
  assert.ok(!JSON.stringify(idaSees).includes('evil'));
  // Nobody but Sam opens it, and nobody but Max takes it back.
  assert.equal((await call(`/api/gifts/${left.data.id}/open`, { token: ida.token, body: {} })).status, 404);
  assert.equal((await call(`/api/gifts/${left.data.id}/open`, { token: max.token, body: {} })).status, 404);
  assert.equal((await call(`/api/gifts/${left.data.id}`, { method: 'DELETE', token: sam.token })).status, 404);
  assert.equal((await call(`/api/gifts/${left.data.id}`, { method: 'DELETE', token: ida.token })).status, 404);
  const opened = (await call(`/api/gifts/${left.data.id}/open`, { token: sam.token, body: {} })).data;
  assert.equal(opened.note, 'hievil there');
  // Too long, or not one of the gifts.
  assert.equal((await call(G, { token: ida.token, body: { to: sam.user.id, kind: 'cocoa', note: 'x'.repeat(141) } })).status, 400);
  assert.equal((await call(G, { token: ida.token, body: { to: sam.user.id, kind: '<img src=x>' } })).status, 400);
});

test('a screen thumbnail from someone at the fire has to be a whole base64 JPEG', () => {
  const src = readFileSync(join(import.meta.dirname, '../../client/js/campfire.js'), 'utf8');
  const m = src.match(/const SCREEN_THUMB_RE = (\/.+\/);/);
  assert.ok(m, 'SCREEN_THUMB_RE is in campfire.js');
  const re = new Function(`return ${m![1]}`)() as RegExp;
  assert.ok(re.test('data:image/jpeg;base64,/9j/4AAQSkZJRgABAQ=='));
  for (const bad of [
    'data:image/jpeg;base64,AAAA"><img src=x onerror=alert(1)>',
    'data:image/jpeg;base64,AAAA" style="position:fixed',
    'data:image/jpeg;base64,AAAA\n<b>',
    'data:image/svg+xml;base64,PHN2Zz4=',
    'https://example.com/a.jpg',
    'data:image/jpeg;base64,',
  ]) assert.equal(re.test(bad), false, bad);
  // And the preview puts the picture in with .src, never into HTML.
  assert.ok(!/src="\$\{img\}"/.test(src));
});

test('the recap answers only members, and odd years are refused or empty, never an error', async (t) => {
  const { hearth, outsider, people: [max] } = await setup(t);
  assert.ok([403, 404].includes((await call(`/api/servers/${hearth.id}/recap/2026`, { token: outsider.token })).status));
  for (const year of ['2026%20OR%201=1', '-1', '99999', 'abc', '2026.5']) {
    const r = await call(`/api/servers/${hearth.id}/recap/${year}`, { token: max.token });
    assert.ok(r.status < 500, `year ${year} gave ${r.status}`);
  }
});

test('the same name signed up twice at once makes one account', async () => {
  const tries = await Promise.all([1, 2, 3].map(() => call('/api/register', { body: { username: 'racename', password: 'password1' } })));
  assert.equal(tries.filter((r) => r.status === 200).length, 1);
  assert.equal((db.prepare("SELECT COUNT(*) AS n FROM users WHERE username = 'racename'").get() as { n: number }).n, 1);
});
