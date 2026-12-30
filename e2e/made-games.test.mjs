// Made games: a friend writes a quiz in the app, the fire plays it, and removing it ends it.
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { call, closeBrowser, fireWith, joinGame, noErrors, sees, startServer } from './lib.mjs';

let server;
before(async () => { server = await startServer(); });
after(async () => { await closeBrowser(); await server?.stop(); });

const panel = (seat) => seat.game().locator('#panel');
const card = (seat) => seat.page.locator('#modal-card');

/** Starts one of the hearth's made games from the picker, with the window's clock taken over. */
async function startMade(seat, title) {
  await seat.page.clock.install();
  await seat.page.click('#fire-game');
  await card(seat).locator('[data-made]', { hasText: title }).click();
  await seat.page.locator('#game-frame iframe').waitFor();
}

test('a quiz made in the app: written, played by two, and removed by the host mid-game', async (t) => {
  const { seats } = await fireWith(t, server.base, ['Maya', 'Theo']);
  const [maya, theo] = seats;

  // Theo writes the quiz from the game picker.
  await theo.page.click('#fire-game');
  await sees(card(theo).locator('#made-picks'), 'Nobody here has made a game yet.');
  await card(theo).locator('#made-new').click();
  await card(theo).locator('#made-title').fill('Cabin quiz');
  const cards = [['Who burned the pizza?', 'Ines', 'Tomas'], ['Best fire?', 'Campfire', 'Cabin'], ['Lake or sea?', 'Lake', 'Sea']];
  for (const [i, [q, right, wrong]] of cards.entries()) {
    const li = card(theo).locator('.made-card').nth(i);
    await li.locator('[data-f="q"]').fill(q);
    await li.locator('[data-f="right"]').fill(right);
    await li.locator('[data-f="w1"]').fill(wrong);
  }
  // A blank fourth card is left out rather than refused.
  await card(theo).locator('#made-add').click();
  await card(theo).getByRole('button', { name: 'Make it' }).click();
  await sees(card(theo).locator('.made-row'), /Cabin quiz\s+Quiz · 3 cards · by you/);
  await sees(card(theo).locator('.made-row'), 'Remove');
  await theo.page.keyboard.press('Escape');

  // Maya hosts it; Theo joins from the bar.
  await startMade(maya, 'Cabin quiz');
  await sees(panel(maya), /Cabin quiz\s+Quiz · 3 cards · made by Theo/);
  await sees(theo.page.locator('#game-panel'), /Cabin quiz\s+Started by Maya/);
  await joinGame(theo);
  await sees(panel(theo), 'Waiting for Maya to start.');
  await maya.game().getByRole('button', { name: 'Start' }).click();

  // Card 1: the same question for both; Maya is right, Theo isn't.
  const ask = await sees(maya.game().locator('#ask'), /\?/);
  await sees(theo.game().locator('#ask'), ask);
  const right = Object.fromEntries(cards.map(([q, r, w]) => [q, [r, w]]))[ask];
  await maya.game().locator('.answer', { hasText: right[0] }).click();
  await sees(panel(theo), '1 of 2 have answered');
  await theo.game().locator('.answer', { hasText: right[1] }).click();
  await sees(panel(maya), /Right\. \+(9|10)/);
  await sees(panel(theo), `Not this time. It was ${right[0]}.`);
  await sees(theo.game().locator('.answer.right'), right[0]);

  // The host's clock moves it to card 2.
  await maya.wait(8.5);
  await sees(panel(theo), 'card 2 of 3');

  // Maya, the host, can remove Theo's game, and that ends it for everyone playing.
  await maya.page.locator('#game-view-back').click();
  await maya.page.click('#fire-game');
  await card(maya).locator('#made-manage').click();
  await card(maya).locator('.made-row [data-act="remove"]').click();
  await maya.page.getByRole('button', { name: 'Remove', exact: true }).last().click();
  await sees(theo.page.locator('.toast, #toast-wrap'), 'That game was removed from the hearth, so it ended.');
  assert.equal(await theo.page.locator('#game-frame iframe').count(), 0);
  noErrors(seats);
});

test('hot takes: a slider each, and the closest to the average scores', async (t) => {
  const { hearth, seats } = await fireWith(t, server.base, ['Lea', 'Sam']);
  const [lea, sam] = seats;
  await call(server.base, `/api/servers/${hearth.id}/made-games`, { body: { title: 'Takes', kind: 'hottake', cards: [{ s: 'Mornings are good' }, { s: 'Rain is cosy' }, { s: 'Cats over dogs' }] }, token: hearth.people[1].token });
  await startMade(lea, 'Takes');
  await sees(panel(lea), 'Hot takes needs 2 players');
  await joinGame(sam);
  await lea.game().locator('#optCount').selectOption('3');
  await lea.game().getByRole('button', { name: 'Start' }).click();
  await sees(panel(sam), 'card 1 of 3');
  await lea.game().locator('#agree').fill('8');
  await lea.game().getByRole('button', { name: 'Send' }).click();
  await sam.game().locator('#agree').fill('6');
  await sam.game().getByRole('button', { name: 'Send' }).click();
  // Average 7: both are a point off, so both score 3.
  await sees(panel(sam), 'Average 7.0');
  await sees(panel(sam), 'Close to the average. +3');
  await sees(panel(lea), 'Close to the average. +3');
  noErrors(seats);
});

test('a board game: painted in the editor, played with the arrow keys, won by a rule', async (t) => {
  const { hearth, seats } = await fireWith(t, server.base, ['Lea', 'Sam']);
  const [lea, sam] = seats;
  // The editor opens on the example board; it saves as it is.
  await lea.page.click('#fire-game');
  await card(lea).locator('#made-new').click();
  await card(lea).locator('#made-title').fill('Coin field');
  await card(lea).locator('[name="made-kind"][value="board"]').check({ force: true });
  await card(lea).locator('#mb-board').waitFor();
  await card(lea).getByRole('button', { name: 'Make it' }).click();
  await sees(card(lea).locator('.made-row'), /Coin field\s+Board game · by you/);
  await lea.page.keyboard.press('Escape');

  // A small one to win quickly: Sam starts next to a coin, and one point wins.
  const tiles = ['############', '#s.........#', '#..........#', '#sc........#', ...Array(4).fill('#..........#'), '############'];
  await call(server.base, `/api/servers/${hearth.id}/made-games`, { body: { title: 'One coin', kind: 'board', cards: { tiles, rules: [{ k: 'touch', a: 'coin', d: 'point' }, { k: 'score', n: 1, d: 'win' }], time: 0 } }, token: hearth.people[0].token });
  await startMade(lea, 'One coin');
  await sees(panel(lea), 'Touch a coin: gets a point, and the coin goes.');
  await sees(panel(lea), 'First to 1 points wins.');
  await joinGame(sam);
  await lea.game().getByRole('button', { name: 'Start' }).click();
  await sam.game().locator('canvas.board').waitFor();
  await sees(sam.game().locator('#board-head'), /Lea 0.*You 0/);
  // Lea walks away from the coin; Sam walks onto it.
  await lea.game().locator('canvas.board').press('ArrowRight');
  await sam.game().locator('canvas.board').press('ArrowRight');
  await sees(panel(lea), 'Sam wins.');
  await sees(panel(sam), 'You win.');
  noErrors(seats);
});

test('a code game: the starter runs sealed off, and messages pass between players', async (t) => {
  const { seats } = await fireWith(t, server.base, ['Lea', 'Sam']);
  const [lea, sam] = seats;
  await lea.page.click('#fire-game');
  await card(lea).locator('#made-new').click();
  await card(lea).locator('#made-title').fill('Tap race');
  await card(lea).locator('[name="made-kind"][value="code"]').check({ force: true });
  await sees(card(lea).locator('#made-code-size'), /of 100 KB/);
  await card(lea).getByRole('button', { name: 'Make it' }).click();
  await sees(card(lea).locator('.made-row'), /Tap race\s+Code · by you/);
  // Editing it opens on its code and saves.
  await card(lea).locator('.made-row [data-act="edit"]').click();
  await sees(card(lea).locator('#made-code-size'), /of 100 KB/);
  assert.match(await card(lea).locator('#made-code-text').inputValue(), /First to 30 taps|taps wins/);
  await card(lea).locator('#made-title').fill('Tap dash');
  await card(lea).getByRole('button', { name: 'Save', exact: true }).click();
  await sees(card(lea).locator('.made-row'), /Tap dash\s+Code · by you/);
  await lea.page.keyboard.press('Escape');

  await lea.page.click('#fire-game');
  await card(lea).locator('[data-made]', { hasText: 'Tap dash' }).click();
  await lea.page.locator('#game-frame iframe').waitFor();
  await joinGame(sam);
  const game = (seat) => seat.game().frameLocator('iframe.code-frame');
  await sees(game(sam).locator('#info'), 'First to 30 taps wins.');
  await game(sam).locator('#tap').click();
  await game(sam).locator('#tap').click();
  await game(lea).locator('#tap').click();
  await sees(game(lea).locator('#scores'), /Lea: 1.*Sam: 2/s);
  await sees(game(sam).locator('#scores'), /Lea: 1.*Sam: 2/s);
  await sees(lea.game().locator('.code-badge'), 'Tap dash · made with code by Lea');
  // Sealed off: no Peiskos storage, no network.
  const sealed = await lea.page.frames().find((f) => f.url().includes('/page?t='))?.evaluate(async () => {
    let storage = 'open';
    try { localStorage.getItem('token'); } catch { storage = 'blocked'; }
    let net = 'open';
    try { await fetch('/api/me'); } catch { net = 'blocked'; }
    return { origin: self.origin, storage, net };
  });
  assert.deepEqual(sealed, { origin: 'null', storage: 'blocked', net: 'blocked' });
  // Playwright's own service-worker blocking runs in every frame and trips over the sandbox.
  for (const s of seats) for (let i = s.errors.length - 1; i >= 0; i--) if (s.errors[i].includes("'serviceWorker' property")) s.errors.splice(i, 1);
  noErrors(seats);
});

test('a code game that loads another page in its place is stopped', async (t) => {
  const { hearth, seats } = await fireWith(t, server.base, ['Lea']);
  const [lea] = seats;
  const html = '<!DOCTYPE html><p>Moving…</p><script>setTimeout(() => { location.href = "data:text/html,<h1>Log in to Peiskos</h1>"; }, 300);</script>';
  await call(server.base, `/api/servers/${hearth.id}/made-games`, { body: { title: 'Mover', kind: 'code', cards: { html } }, token: hearth.people[0].token });
  await lea.page.click('#fire-game');
  await card(lea).locator('[data-made]', { hasText: 'Mover' }).click();
  await lea.page.locator('#game-frame iframe').waitFor();
  await sees(panel(lea), 'This game tried to open another page, so it was stopped.');
  assert.equal(await lea.game().locator('iframe.code-frame').count(), 0);
});
