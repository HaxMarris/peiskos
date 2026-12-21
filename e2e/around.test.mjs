// Around tonight: saying you're up for a fire from the row under the fire card, others seeing it
// fill, and the third person making the rest of the hearth hear.
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { closeBrowser, closeWhenDone, makeHearth, noErrors, openApp, sees, startServer } from './lib.mjs';

let server;
before(async () => { server = await startServer(); });
after(async () => { await closeBrowser(); await server?.stop(); });

// Pictures for the pull request, when asked for.
const shots = process.env.E2E_SHOTS;
const shot = async (page, name) => {
  if (!shots) return;
  mkdirSync(shots, { recursive: true });
  await page.locator('.sidebar').screenshot({ path: join(shots, `${name}.png`) });
};

test('three people saying they are around alerts the rest of the hearth', async (t) => {
  const hearth = await makeHearth(server.base, ['Maya', 'Theo', 'Iris', 'Noor']);
  const seats = [];
  closeWhenDone(t, seats);
  for (const p of hearth.people) seats.push(await openApp(server.base, p));
  const [maya, theo, iris, noor] = seats;
  const row = (s) => s.page.locator('#hearth-around');

  await sees(row(noor), 'Up for a fire tonight?');
  await sees(row(noor), 'At 3 people, the hearth gets an alert.');
  await shot(noor.page, 'around-empty');

  await row(maya).getByRole('button', { name: "I'm around" }).click();
  await sees(row(maya), 'You are around tonight');
  await sees(row(noor), 'Maya is around tonight');
  await sees(row(noor), 'Two more and the hearth gets an alert.');

  await row(theo).getByRole('button', { name: "I'm around" }).click();
  await sees(row(theo), 'You and Maya are around tonight');
  await sees(row(noor), 'One more and the hearth gets an alert.');
  await shot(noor.page, 'around-two');
  await shot(theo.page, 'around-mine');

  await row(iris).getByRole('button', { name: "I'm around" }).click();
  await sees(noor.toast(), 'Maya, Theo and Iris are around tonight in');
  await sees(maya.toast(), 'Theo and Iris are around tonight too in');
  await sees(row(noor), 'Maya, Theo and Iris are around tonight');
  assert.equal(await row(noor).locator('.around-sub').count(), 0);
  await shot(noor.page, 'around-three');

  // Changing your mind takes your face off for everyone.
  await row(theo).getByRole('button', { name: 'Not tonight' }).click();
  await sees(row(noor), 'Maya and Iris are around tonight');
  noErrors(seats);
});
