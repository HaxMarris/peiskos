// Made games: friends' own fire games, kept in the hearth, played by the engine page, removable.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { WebSocket } from 'ws';
import { openDb } from '../src/db.ts';
import { createApp } from '../src/app.ts';
import { cleanCards } from '../src/made-games.ts';
import { caller, listening } from './helpers.ts';

const db = openDb(':memory:');
const app = createApp({ db, publicDir: '/nonexistent' });
let base = '';
listening(app, (url) => (base = url));
const call = caller(() => base);

let n = 0;
const person = async (name: string) => (await call('/api/register', { body: { username: `${name}${++n}`, password: 'password1' } })).data;
async function hearth() {
  const host = await person('host');
  const bob = await person('bob');
  const eve = await person('eve');
  const server = (await call('/api/servers', { body: { name: 'Den' }, token: host.token })).data;
  await call('/api/join', { body: { inviteCode: server.inviteCode }, token: bob.token });
  const made = (await call(`/api/servers/${server.id}/channels`, { body: { name: 'Campfire', kind: 'voice' }, token: host.token })).data;
  const fire = made.channels.find((c: { kind: string }) => c.kind === 'voice');
  return { host, bob, eve, server, fire };
}
const quiz = [
  { q: 'Who burned the pizza?', right: 'Ines', wrong: ['Tomas', 'The oven'] },
  { q: 'Best fire?', right: 'Campfire', wrong: ['Cabin'] },
  { q: 'How many fish?', right: '12', wrong: ['480', '3000', 'None'] },
];
function listen(token: string) {
  const ws = new WebSocket(base.replace('http', 'ws') + '/ws?token=' + token);
  const events: any[] = [];
  ws.on('message', (d) => events.push(JSON.parse(String(d))));
  const ready = new Promise<void>((r) => ws.once('message', () => r()));
  return { ws, events, ready, send: (m: unknown) => ws.send(JSON.stringify(m)) };
}
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

test('cards are checked and tidied for each format', () => {
  assert.throws(() => cleanCards('quiz', quiz.slice(0, 2)), /at least 3 cards/);
  assert.throws(() => cleanCards('quiz', [...quiz, { q: 'Same?', right: 'Yes', wrong: ['yes'] }]), /card 4 must be different/);
  assert.throws(() => cleanCards('quiz', [...quiz.slice(0, 2), { q: 'No wrong', right: 'A', wrong: [] }]), /card 3 one to three wrong/);
  assert.throws(() => cleanCards('whosaid', [{ quote: 'a', who: 'Sam' }, { quote: 'b', who: 'sam' }, { quote: 'c', who: 'Sam' }]), /two different people/);
  assert.throws(() => cleanCards('wyr', [{ a: 'x', b: 'y' }, { a: 'x', b: 'y' }, { a: 'Lava', b: 'lava' }]), /card 3 are the same/);
  assert.throws(() => cleanCards('hottake', [{ s: 'a' }, { s: ' ' }, { s: 'c' }]), /statement on card 2/);
  assert.deepEqual(cleanCards('hottake', [{ s: '  Pineapple\n on   pizza ', extra: 1 }, { s: 'b' }, { s: 'c' }])[0], { s: 'Pineapple on pizza' });
});

test('anyone in the hearth makes and plays games; only the maker changes one', async () => {
  const { host, bob, eve, server } = await hearth();
  const made = await call(`/api/servers/${server.id}/made-games`, { body: { title: 'Our quiz', kind: 'quiz', cards: quiz }, token: bob.token });
  assert.equal(made.status, 200);
  const id = made.data.game.id;
  assert.equal((await call(`/api/servers/${server.id}/made-games`, { body: { title: 'Nope', kind: 'quiz', cards: quiz }, token: eve.token })).status, 404);
  assert.equal((await call(`/api/servers/${server.id}/made-games`, { body: { title: 'Odd', kind: 'chess', cards: quiz }, token: bob.token })).status, 400);

  const list = (await call(`/api/servers/${server.id}/made-games`, { token: host.token })).data;
  assert.equal(list.games.length, 1);
  assert.deepEqual({ ...list.games[0], updatedAt: 0 }, { id, serverId: server.id, title: 'Our quiz', kind: 'quiz', cards: 3, authorId: bob.user.id, author: bob.user.username, mine: false, canRemove: true, updatedAt: 0 });
  assert.equal((await call(`/api/made-games/${id}`, { token: eve.token })).status, 404);
  assert.equal((await call(`/api/made-games/${id}`, { token: host.token })).data.game.cards[0].right, 'Ines');

  // The host can't change Bob's game, but can make a copy of their own to change.
  assert.equal((await call(`/api/made-games/${id}`, { method: 'PUT', body: { title: 'Mine now', cards: quiz }, token: host.token })).status, 403);
  const copy = (await call(`/api/made-games/${id}/copy`, { body: {}, token: host.token })).data.game;
  assert.equal(copy.title, 'Our quiz (copy)');
  assert.equal(copy.mine, true);
  const edited = await call(`/api/made-games/${id}`, { method: 'PUT', body: { title: 'Quiz night', cards: [...quiz, { q: 'One more?', right: 'Yes', wrong: ['No'] }] }, token: bob.token });
  assert.equal(edited.data.game.cards.length, 4);
  assert.equal(edited.data.game.kind, 'quiz');

  // Copying into another hearth needs you to be in it.
  const other = (await call('/api/servers', { body: { name: 'Elsewhere' }, token: bob.token })).data;
  assert.equal((await call(`/api/made-games/${id}/copy`, { body: { serverId: other.id }, token: host.token })).status, 404);
  const moved = (await call(`/api/made-games/${id}/copy`, { body: { serverId: other.id }, token: bob.token })).data.game;
  assert.equal(moved.serverId, other.id);
  assert.equal(moved.title, 'Quiz night');
});

test('the maker, the host and moderators can remove a game; others are told who can', async () => {
  const { host, bob, server } = await hearth();
  const carl = await person('carl');
  await call('/api/join', { body: { inviteCode: server.inviteCode }, token: carl.token });
  const make = async (token: string) => (await call(`/api/servers/${server.id}/made-games`, { body: { title: 'Takes', kind: 'hottake', cards: [{ s: 'a' }, { s: 'b' }, { s: 'c' }] }, token })).data.game.id;
  const bobs = await make(bob.token);
  assert.equal((await call(`/api/made-games/${bobs}`, { method: 'DELETE', token: carl.token })).status, 403);
  assert.equal((await call(`/api/servers/${server.id}/made-games`, { token: carl.token })).data.games[0].canRemove, false);
  assert.equal((await call(`/api/made-games/${bobs}`, { method: 'DELETE', token: host.token })).status, 200);
  assert.equal((await call(`/api/made-games/${bobs}`, { token: bob.token })).status, 404);
  const log = db.prepare("SELECT action, detail, target_id AS target FROM audit_log WHERE server_id = ? AND action = 'game_remove'").all(server.id).map((r) => ({ ...r }));
  assert.deepEqual(log, [{ action: 'game_remove', detail: 'Takes', target: bob.user.id }]);
  // Removing your own isn't logged.
  const own = await make(bob.token);
  assert.equal((await call(`/api/made-games/${own}`, { method: 'DELETE', token: bob.token })).status, 200);
  assert.equal(db.prepare("SELECT COUNT(*) AS n FROM audit_log WHERE server_id = ? AND action = 'game_remove'").get(server.id)!.n, 1);
});

test('a fire plays a made game from its own hearth, and removing it ends the game there', async () => {
  const { host, bob, server, fire } = await hearth();
  const id = (await call(`/api/servers/${server.id}/made-games`, { body: { title: 'Rather', kind: 'wyr', cards: [{ a: 'x', b: 'y' }, { a: 'p', b: 'q' }, { a: 'm', b: 'n' }] }, token: bob.token })).data.game.id;
  const elsewhere = (await call('/api/servers', { body: { name: 'Other' }, token: host.token })).data;
  const foreign = (await call(`/api/servers/${elsewhere.id}/made-games`, { body: { title: 'Not here', kind: 'hottake', cards: [{ s: 'a' }, { s: 'b' }, { s: 'c' }] }, token: host.token })).data.game.id;
  const a = listen(host.token), b = listen(bob.token);
  await Promise.all([a.ready, b.ready]);
  a.send({ type: 'voice_join', channelId: fire.id });
  b.send({ type: 'voice_join', channelId: fire.id });
  await wait(80);
  const states = (s: ReturnType<typeof listen>) => s.events.filter((e) => e.type === 'game_state');

  a.send({ type: 'game', action: 'start', game: 'maker', made: foreign });
  a.send({ type: 'game', action: 'start', game: 'maker' });
  await wait(60);
  assert.equal(states(a).length, 0, "another hearth's game, or none, doesn't start");

  a.send({ type: 'game', action: 'start', game: 'maker', made: id });
  await wait(60);
  b.send({ type: 'game', action: 'start', game: 'maker', made: id });
  await wait(60);
  const last = states(b).at(-1);
  assert.deepEqual(last.game.made, { id, title: 'Rather', kind: 'wyr' });
  assert.deepEqual(last.game.players.sort(), [host.user.id, bob.user.id].sort());

  assert.equal((await call(`/api/made-games/${id}`, { method: 'DELETE', token: host.token })).status, 200);
  await wait(60);
  const ended = states(b).at(-1);
  assert.equal(ended.game, null);
  assert.equal(ended.removed, true);
  a.ws.close();
  b.ws.close();
});

test('a board game needs a board this version plays, a start, and a way to win', () => {
  const tiles = ['############', '#s...c.....#', ...Array(6).fill('#..........#'), '############'];
  const ok = cleanCards('board', { tiles, rules: [{ k: 'touch', a: 'coin', d: 'point', x: 1 }, { k: 'score', n: 3, d: 'win' }], time: 0 }) as any;
  assert.deepEqual(ok.rules, [{ k: 'touch', a: 'coin', d: 'point' }, { k: 'score', n: 3, d: 'win' }]);
  assert.throws(() => cleanCards('board', { tiles: tiles.slice(1), rules: [], time: 60 }), /isn't one this version/);
  assert.throws(() => cleanCards('board', { tiles: tiles.map((r) => r.replace('?', 'x').replace('c', 'z')), rules: [], time: 60 }), /isn't one this version/);
  assert.throws(() => cleanCards('board', { tiles: tiles.map((r) => r.replace('s', '.')), rules: [], time: 60 }), /at least one Start/);
  assert.throws(() => cleanCards('board', { tiles, rules: [{ k: 'touch', a: 'coin', d: 'point' }], time: 0 }), /a way to win/);
  assert.throws(() => cleanCards('board', { tiles, rules: [{ k: 'every', a: 'player', d: 'wander' }], time: 60 }), /isn't one this version of Peiskos knows/);
  assert.throws(() => cleanCards('board', { tiles, rules: [{ k: 'score', n: 500, d: 'win' }], time: 0 }), /1 to 99/);
  assert.throws(() => cleanCards('board', { tiles, rules: [], time: 45 }), /time limit/);
  assert.equal((cleanCards('board', { tiles, rules: [], time: 120 }) as any).time, 120);
});

test('a code game is served sealed off, only with a ticket for someone in the hearth', async () => {
  const { host, bob, eve, server } = await hearth();
  assert.equal((await call(`/api/servers/${server.id}/made-games`, { body: { title: 'Empty', kind: 'code', cards: { html: '  ' } }, token: bob.token })).status, 400);
  assert.equal((await call(`/api/servers/${server.id}/made-games`, { body: { title: 'Huge', kind: 'code', cards: { html: 'x'.repeat(100_001) } }, token: bob.token })).status, 400);
  const html = '<!DOCTYPE html><p>Hi</p><script>Peiskos.on("init", () => {})</script>';
  const id = (await call(`/api/servers/${server.id}/made-games`, { body: { title: 'Mine', kind: 'code', cards: { html } }, token: bob.token })).data.game.id;
  assert.equal((await call(`/api/made-games/${id}/ticket`, { token: eve.token })).status, 404);
  const { path } = (await call(`/api/made-games/${id}/ticket`, { token: host.token })).data;
  const res = await fetch(base + path);
  assert.equal(res.status, 200);
  const csp = res.headers.get('content-security-policy')!;
  assert.match(csp, /^sandbox allow-scripts;/);
  assert.match(csp, /connect-src 'none'/);
  assert.doesNotMatch(csp, /allow-same-origin/);
  assert.equal(res.headers.get('x-frame-options'), null);
  const page = await res.text();
  assert.ok(page.startsWith('<!DOCTYPE html><script>\nconst Peiskos'), 'the bridge comes right after the doctype');
  assert.ok(page.endsWith(html.slice('<!DOCTYPE html>'.length)));
  // A changed ticket, or one for another game, is turned away.
  assert.equal((await fetch(base + path.replace(/.$/, (c) => (c === 'A' ? 'B' : 'A')))).status, 404);
  assert.equal((await fetch(base + path.replace(/[\w-]{43}$/, encodeURIComponent('é'.repeat(43))))).status, 404);
  assert.equal((await fetch(base + `/api/made-games/${id + 1}/page?` + path.split('?')[1])).status, 404);
  assert.equal((await fetch(base + `/api/made-games/${id}/page`)).status, 404);
  // Once the game is removed its page is gone too.
  await call(`/api/made-games/${id}`, { method: 'DELETE', token: bob.token });
  assert.equal((await fetch(base + path)).status, 404);
});
