// Seat reactions at the fire: an emoji picked from React floats up from your seat on everyone's
// screen, and poking the fire flares it up for all, with the poke button resting a few seconds after.
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { closeBrowser, fireWith, noErrors, sees, startServer } from './lib.mjs';

let server;
before(async () => { server = await startServer(); });
after(async () => { await closeBrowser(); await server?.stop(); });

// Pictures for the pull request, when asked for.
const shots = process.env.E2E_SHOTS;
const shot = async (page, name) => {
  if (!shots) return;
  mkdirSync(shots, { recursive: true });
  await page.screenshot({ path: join(shots, `${name}.png`) });
};

test('a reaction floats up from your seat and a poke flares the fire for everyone', async (t) => {
  const { seats } = await fireWith(t, server.base, ['Maya', 'Theo', 'Ines'], { phone: ['Ines'] });
  const [maya, theo, ines] = seats;

  await maya.page.locator('#fire-react').click();
  const pop = maya.page.locator('#volume-pop.react-pop');
  await pop.waitFor();
  // Opens on the first emoji, ready for the keyboard.
  assert.equal(await maya.page.evaluate(() => document.activeElement.getAttribute('aria-label')), 'React with fire');
  await shot(maya.page, 'picker');
  await pop.getByRole('button', { name: 'React with laughing' }).click();

  // Theo sees it rise from Maya's seat, not his own.
  const mayaSeat = theo.page.locator('#fire-ring .seat:not(.me):not(.open)', { hasText: 'Maya' });
  await mayaSeat.locator('.seat-float img[alt="😂"]').waitFor();
  assert.equal(await theo.page.locator('#fire-ring .seat.me .seat-float').count(), 0);
  await sees(theo.page.locator('#fire-react-said'), 'Maya reacted with laughing');
  await ines.page.locator('#fire-ring .seat', { hasText: 'Maya' }).locator('.seat-float').waitFor();
  await maya.page.locator('#fire-ring .seat.me .seat-float').waitFor();
  await theo.page.waitForTimeout(350);
  await shot(theo.page, 'float');
  await shot(ines.page, 'float-phone');
  // And it's gone again after a couple of seconds.
  await mayaSeat.locator('.seat-float').waitFor({ state: 'detached', timeout: 5000 });

  // The picker stays open for another; then Maya pokes the fire.
  // Where the foot of the flames is drawn: a poke makes them jump, but they stay on the logs.
  const foot = (page) => page.evaluate(() => {
    // The animated group itself, so whatever the poke does to it counts.
    const group = document.querySelector('#fire-ring .fire-flames');
    const at = new DOMPoint(100, 196).matrixTransform(group.getScreenCTM());
    return [Math.round(at.x), Math.round(at.y)];
  });
  const still = await foot(theo.page);
  await pop.getByRole('button', { name: 'Poke the fire' }).click();
  await sees(theo.page.locator('.fire-note').last(), 'Maya poked the fire');
  await theo.page.locator('#fire-ring.poked .poke-burst span').first().waitFor();
  await theo.page.waitForTimeout(260);
  const poked = await foot(theo.page);
  // The flare is at its biggest about now; only rounding may differ.
  assert.ok(Math.hypot(poked[0] - still[0], poked[1] - still[1]) <= 2, `flames moved from ${still} to ${poked}`);
  await shot(theo.page, 'poke');
  await sees(maya.page.locator('.fire-note').last(), 'You poked the fire');
  // Resting a moment before the next poke.
  assert.equal(await pop.getByRole('button', { name: 'Poke the fire' }).getAttribute('aria-disabled'), 'true');

  // Escape closes it and goes back to React.
  await maya.page.keyboard.press('Escape');
  await pop.waitFor({ state: 'detached' });
  assert.equal(await maya.page.evaluate(() => document.activeElement.id), 'fire-react');
  noErrors(seats);
});
