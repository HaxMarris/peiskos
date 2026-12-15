// The holiday season: a gift left from the fire waiting at a friend's seat and opened there, the
// one who left it hearing it was opened, and the hearth map under snow in December and back to
// green after New Year's.
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { call, closeBrowser, closeWhenDone, makeHearth, noErrors, openApp, sees, sitDown, startServer } from './lib.mjs';

let server;
// The server would refuse gifts outside December; the pages' clocks are set to the 20th.
before(async () => { server = await startServer({ HOLIDAY_SEASON: 'on' }); });
after(async () => { await closeBrowser(); await server?.stop(); });

// Pictures for the pull request, when asked for.
const shots = process.env.E2E_SHOTS;
const shot = async (page, name) => {
  if (!shots) return;
  mkdirSync(shots, { recursive: true });
  await page.screenshot({ path: join(shots, `${name}.png`) });
};

/** Moves a window's calendar to `when` and puts up (or takes down) the season to match. */
async function dateIs(seat, when) {
  await seat.page.clock.setSystemTime(new Date(when));
  await seat.page.evaluate(() => { applyDisplay(); if (state.stageOpen) renderFire(); });
}

test('a gift left at the fire waits at their seat and opens there', async (t) => {
  const hearth = await makeHearth(server.base, ['Maya', 'Theo']);
  const [maya, theo] = hearth.people;
  const seats = [];
  closeWhenDone(t, seats);
  const giver = await sitDown(server.base, hearth, maya);
  const getter = await sitDown(server.base, hearth, theo);
  seats.push(giver, getter);
  for (const s of seats) {
    await dateIs(s, '2026-12-20T19:00:00');
    await s.page.evaluate(() => openStage());
  }
  // Decorations are up for both.
  await giver.page.locator('#fire-ring .fire-xmas').waitFor();
  assert.equal(await giver.page.evaluate(() => document.documentElement.dataset.festive), 'on');

  // Maya taps Theo at the fire and leaves him mittens with a note.
  await giver.page.locator('#fire-ring .seat:not(.me):not(.open) .seat-face').click();
  await giver.page.locator('#volume-pop .volume-gift').click();
  await sees(giver.page.locator('#modal-card h2'), 'Leave a gift for Theo');
  await giver.page.locator('.gift-kind', { hasText: 'Mittens' }).click();
  await giver.page.locator('#gift-note').fill('For the walk home');
  await shot(giver.page, 'gift-picker');
  await giver.page.locator('#gift-leave').click();
  await sees(giver.toast(), "Your gift is at Theo's seat.");

  // Both see it wrapped at Theo's seat; only Theo's opens.
  await giver.page.locator('#fire-ring .seat:not(.me):not(.open) .seat-gift').waitFor();
  assert.equal(await giver.page.locator('#fire-ring .seat:not(.me):not(.open) .seat-gift').evaluate((e) => e.tagName), 'SPAN');
  const box = getter.page.locator('#fire-ring .seat.me .seat-gift.mine');
  await box.waitFor();
  assert.equal(await box.getAttribute('aria-label'), 'A gift from Maya. Open it');
  await shot(getter.page, 'gift-waiting');
  await box.click();
  await sees(getter.page.locator('#modal-card'), /From Maya[\s\S]*Mittens[\s\S]*For the walk home/);
  if (shots) { await getter.page.waitForTimeout(1800); await shot(getter.page, 'gift-opened'); }
  await sees(giver.toast(), 'Theo opened your gift.');
  await getter.page.locator('#fire-ring .seat.me .seat-gift').waitFor({ state: 'detached' });

  // From his card, Maya can leave another now that the first is open.
  const sent = await call(server.base, `/api/servers/${hearth.id}/gifts`, { body: { to: theo.id, kind: 'cocoa' }, token: maya.token });
  assert.ok(sent.id);
  noErrors(seats);
});

test('Hearthland is under snow in December and green again after New Year\'s', async (t) => {
  const hearth = await makeHearth(server.base, ['Ivy']);
  const [ivy] = hearth.people;
  await call(server.base, `/api/servers/${hearth.id}`, { method: 'PATCH', body: { hearthland: true }, token: ivy.token });
  const seats = [];
  closeWhenDone(t, seats);
  const me = await openApp(server.base, ivy);
  seats.push(me);
  await dateIs(me, '2026-12-24T12:00:00');
  await me.page.locator('#map-row').click();
  await me.page.waitForFunction(() => hl.world?.snow === true);
  await shot(me.page, 'map-snow');
  // The tree by the Campfire can't be walked through.
  assert.equal(await me.page.evaluate(() => hl.world.solid(17, 20)), true);

  await dateIs(me, '2027-01-02T12:00:00');
  await me.page.waitForFunction(() => hl.world?.snow === false);
  assert.equal(await me.page.evaluate(() => hl.world.solid(17, 20)), false);
  noErrors(seats);
});
