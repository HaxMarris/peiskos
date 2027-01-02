// The map call: "Talk on the map" puts you in the hearth's map call, sitting at a fire does too, and
// a private fire keeps its people out of it, with a hedge round it on the map. (There's no LiveKit
// here, so this checks who is in the call and who may have its key, not the sound.)
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { call, closeBrowser, closeWhenDone, makeHearth, noErrors, openApp, sees, startServer, until } from './lib.mjs';

let server;
before(async () => { server = await startServer(); });
after(async () => { await closeBrowser(); await server?.stop(); });

test('talk on the map, a friend at a fire in it too, and a private fire out of it', async (t) => {
  const hearth = await makeHearth(server.base, ['Maya', 'Theo']);
  const [maya, theo] = hearth.people;
  await call(server.base, `/api/servers/${hearth.id}`, { method: 'PATCH', body: { hearthland: true }, token: maya.token });
  const seats = [];
  closeWhenDone(t, seats);
  const walker = await openApp(server.base, maya);
  const sitter = await openApp(server.base, theo);
  seats.push(walker, sitter);
  for (const s of seats) {
    await s.page.locator('#map-row').click();
    await s.page.waitForFunction(() => hl.world && !hl.placeMe);
  }

  // Off until you turn it on.
  await walker.page.waitForTimeout(400);
  assert.equal(await walker.page.evaluate(() => state.mapCall), null);
  await walker.page.locator('#map-talk').check();
  await walker.page.waitForFunction(() => state.mapCall?.connected);
  await sees(walker.page.locator('#map-banner-text'), /You're in the map call/);
  await until(() => sitter.page.evaluate((id) => hl.walkers.get(id)?.talk === true, maya.id), 'Theo to see Maya in the map call');

  // Maya's connection drops and comes back (the server restarted, say): she's listed in the call again,
  // or nobody would give her its next key.
  await walker.page.evaluate(() => { window.firstCall = state.mapCall; state.ws.close(); });
  await walker.page.waitForFunction(() => state.mapCall?.connected && state.mapCall !== window.firstCall);
  await until(() => sitter.page.evaluate((id) => hl.walkers.get(id)?.talk === true, maya.id), 'Theo to see Maya in the map call again');

  // Theo sits at the fire: in the map call too, so people walking past hear the fire.
  await sitter.page.evaluate(() => { const f = hlMapFires()[0].spot; hl.me.x = f.x * HL_T; hl.me.y = (f.y + 2) * HL_T; });
  await sitter.page.waitForFunction((id) => state.voice?.channelId === id, hearth.fireId);
  await sitter.page.waitForFunction(() => state.mapCall?.connected);
  await until(() => walker.page.evaluate((id) => hl.walkers.get(id)?.talk === true, theo.id), 'Maya to see Theo in the map call');
  // Only people listed as in it may have its key.
  assert.equal(await walker.page.evaluate((id) => mapKeyOk(state.mapCall, `map-${id}`), theo.id), true);
  assert.equal(await walker.page.evaluate(() => mapKeyOk(state.mapCall, 'map-999999')), false);

  // The fire is made private: Theo leaves the map call, Maya sees him leave it, and the hedge grows.
  await call(server.base, `/api/channels/${hearth.fireId}`, { method: 'PATCH', body: { privateFire: true }, token: maya.token });
  await sitter.page.waitForFunction(() => state.mapCall === null);
  await until(() => walker.page.evaluate((id) => hl.walkers.get(id)?.talk === false, theo.id), 'Maya to see Theo leave the map call');
  assert.equal(await walker.page.evaluate((id) => mapKeyOk(state.mapCall, `map-${id}`), theo.id), false);
  await sees(sitter.page.locator('#map-banner-text'), /Private fire: nobody on the map hears it/);

  // Turning it off leaves.
  await walker.page.locator('#map-talk').uncheck();
  await walker.page.waitForFunction(() => state.mapCall === null);
  await until(() => sitter.page.evaluate((id) => hl.walkers.get(id)?.talk === false, maya.id), 'Theo to see Maya leave the map call');
  noErrors(seats);
});
