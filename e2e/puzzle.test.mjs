// Kindling, the daily puzzle: opened from the hearth's "today" box, solved by turning tiles, then
// the day's post in the hearth's room, which a friend plays from and fills in.
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { answerFor } from '../server/src/puzzle.ts';
import { closeBrowser, closeWhenDone, makeHearth, noErrors, openApp, sees, startServer } from './lib.mjs';

let server;
before(async () => { server = await startServer(); });
after(async () => { await closeBrowser(); await server?.stop(); });

/** Turns each tile of the open puzzle as far as the day's answer says. */
async function solve(page) {
  await page.locator('.puzzle-tile').first().waitFor();
  const day = await page.evaluate(() => puzzleNow.p.day);
  const answer = answerFor(day);
  const tiles = page.locator('.puzzle-tile');
  for (let i = 0; i < answer.length; i++) for (let k = 0; k < answer[i]; k++) await tiles.nth(i).click();
  return answer.reduce((a, b) => a + b, 0);
}

test("a solve posts the day's results in the hearth's room, and a friend plays from the post", async (t) => {
  const hearth = await makeHearth(server.base, ['Maya', 'Theo']);
  const [maya, theo] = hearth.people;
  const seats = [];
  closeWhenDone(t, seats);
  seats.push(await openApp(server.base, maya), await openApp(server.base, theo, { phone: true }));
  const [m, th] = seats.map((s) => s.page);

  await sees(m.locator('.today-puzzle'), /Kindling #\d+\s*Daily puzzle, not solved yet/);
  await m.locator('.today-puzzle').click();
  await sees(m.locator('#modal-card h2'), /^Kindling #\d+$/);
  // The fire's tile is lit from the start; turning tiles doesn't solve it until every one is joined.
  assert.equal(await m.locator('.puzzle-tile.source.lit').count(), 1);
  const taps = await solve(m);
  await sees(m.locator('#puzzle-status'), new RegExp(`Solved in ${taps} taps?\\.`));
  assert.equal(await m.locator('.puzzle-tile.lit').count(), await m.locator('.puzzle-tile').count());
  await sees(m.locator('#puzzle-results .puzzle-results'), /Maya/);
  await m.locator('#puzzle-room').click();
  await sees(m.locator('.today-puzzle'), new RegExp(`Solved in ${taps} tap`));

  // Theo, on his phone, sees Maya's post in the room and plays from it.
  const post = th.locator('.puzzle-card');
  await th.locator('#channel-list').getByText('general').click();
  await sees(post, /Kindling #\d+[\s\S]*Maya/);
  await post.locator('.puzzle-play').click();
  await solve(th);
  await sees(th.locator('#puzzle-status'), /Solved in/);
  // The same post fills in for Maya, and Theo's has no Play button any more.
  await sees(m.locator('.puzzle-card .puzzle-results'), /(Maya[\s\S]*Theo|Theo[\s\S]*Maya)/);
  await th.keyboard.press('Escape');
  await post.locator('.puzzle-play').waitFor({ state: 'detached' });
  noErrors(seats);
});
