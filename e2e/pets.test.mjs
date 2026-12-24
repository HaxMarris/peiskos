// Pets: a free pet picked in the look editor follows you on the map, friends see it, and a casino
// pet out in the hearth follows you there in its place.
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { call, closeBrowser, closeWhenDone, makeHearth, noErrors, openApp, startServer, until } from './lib.mjs';

let server;
before(async () => { server = await startServer(); });
after(async () => { await closeBrowser(); await server?.stop(); });

test('a pet follows you on the map, and a casino pet takes its place', async (t) => {
  const hearth = await makeHearth(server.base, ['Maya', 'Theo']);
  const [maya, theo] = hearth.people;
  await call(server.base, `/api/servers/${hearth.id}`, { method: 'PATCH', body: { hearthland: true }, token: maya.token });
  const seats = [];
  closeWhenDone(t, seats);
  const a = await openApp(server.base, maya);
  const b = await openApp(server.base, theo);
  seats.push(a, b);
  for (const { page } of seats) {
    await page.locator('#map-row').click();
    await page.waitForFunction(() => hl.world && !hl.placeMe);
  }

  // Maya picks the fox.
  await a.page.locator('#map-look').click();
  await a.page.locator('.look-pill[data-key="pet"][data-val="fox"]').click();
  await a.page.locator('#look-save').click();
  await a.page.waitForFunction(() => lookOf(state.me.id).pet === 'fox');

  // It trails her as she walks, and Theo sees it too.
  await a.page.evaluate(() => { hl.me.x += 3 * HL_T; });
  await a.page.waitForFunction(() => {
    const s = hlPetSpots.get(state.me.id);
    return s?.kind === 'fox' && Math.abs(s.x - hl.me.x) < 2 * HL_T && Math.abs(s.x - hl.me.x) > 4;
  });
  await until(() => b.page.evaluate((id) => hlPetSpots.get(id)?.kind === 'fox', maya.id), 'Theo to see the fox');

  // A black cat from the casino follows her in this hearth instead.
  await call(server.base, `/api/servers/${hearth.id}/casino/pets/blackcat`, { method: 'POST', body: {}, token: maya.token });
  await until(() => b.page.evaluate((id) => hlPetSpots.get(id)?.kind === 'blackcat', maya.id), 'Theo to see the black cat');
  assert.equal(await b.page.evaluate(() => hlPetSpots.has(state.me.id)), false); // Theo has no pet
  noErrors(seats);
});
