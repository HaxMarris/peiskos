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
