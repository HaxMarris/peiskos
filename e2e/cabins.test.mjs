// Cabins: claiming a plot at its door, going inside, furnishing it, changing the outside, and a
// friend seeing it on the map and visiting.
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { call, closeBrowser, closeWhenDone, makeHearth, noErrors, openApp, sees, startServer, until } from './lib.mjs';

let server;
before(async () => { server = await startServer(); });
after(async () => { await closeBrowser(); await server?.stop(); });

test('a cabin: claimed at its plot, furnished inside, a new outside, and a friend visiting', async (t) => {
  const hearth = await makeHearth(server.base, ['Maya', 'Theo']);
  const [maya, theo] = hearth.people;
  await call(server.base, `/api/servers/${hearth.id}`, { method: 'PATCH', body: { hearthland: true }, token: maya.token });
  const seats = [];
  closeWhenDone(t, seats);
  const owner = await openApp(server.base, maya);
  const friend = await openApp(server.base, theo);
  seats.push(owner, friend);
  const page = owner.page;
  await page.locator('#map-row').click();
  await page.waitForFunction(() => hl.world && !hl.placeMe);

  // The manager puts a plot down in the camp editor and saves.
  await page.locator('#map-edit').click();
  const plot = await page.evaluate(() => {
    for (let y = 8; y < 24; y++) for (let x = 12; x < 34; x++) if (mapEdPlotFits(x, y)) return { x, y };
    return null;
  });
  assert.ok(plot);
  await page.evaluate(({ x, y }) => { mapEd.tool = 'item'; mapEd.item = 'plot'; mapEdPaintAt(x, y); mapEd.painting = false; }, plot);
  await page.locator('#map-tools [data-do="save"]').click();
  await page.waitForFunction(() => !mapEd.on);

  // At its door: claim it.
  await page.evaluate(({ x, y }) => { hl.me.x = (x + 2) * HL_T; hl.me.y = (y + 3.5) * HL_T; }, plot);
  await sees(page.locator('#map-banner-text'), /Free cabin plot/);
  await page.locator('#map-act').click();
  await page.waitForFunction(() => myCabin(hl.serverId));
  await sees(page.locator('#map-banner-text'), /Your cabin/);
  assert.equal(await page.evaluate(({ x, y }) => hl.world.solid(x + 1, y + 1), plot), true);

  // Inside: a sofa.
  await page.locator('#map-act').click();
  await page.waitForFunction(() => hl.inside);
  await sees(page.locator('#map-banner-text'), /Your cabin/);
  await page.locator('#map-tools [data-cab="decorate"]').click();
  await page.locator('#map-tools [data-cab-add="sofa"]').click();
  const spot = await page.evaluate(() => {
    const r = $('#map-canvas').getBoundingClientRect(), R = cabinView(), dpr = hl.view.dpr;
    return { x: r.left + (R.ox + 6.5 * HL_T * R.s) / dpr, y: r.top + (R.oy + 6.5 * HL_T * R.s) / dpr };
  });
  await page.mouse.click(spot.x, spot.y);
  await page.locator('#map-tools [data-cab="save-inside"]').click();
  await page.waitForFunction(() => myCabin(hl.serverId).inside.some((it) => it.k === 'sofa'));

  // The outside: a cottage with a name.
  await page.locator('#map-tools [data-cab="outside"]').click();
  await page.locator('#map-tools [data-cab-ext="style:cottage"]').click();
  await page.locator('#map-tools [data-cab-ext="extra:fence"]').click();
  await page.locator('#cabin-name').fill('Lavender Nook');
  await page.locator('#map-tools [data-cab="save-outside"]').click();
  await page.waitForFunction(() => myCabin(hl.serverId).outside.name === 'Lavender Nook');

  // Theo sees it on the map, walks up to the door and goes in; Maya sees him come in.
  await friend.page.locator('#map-row').click();
  await friend.page.waitForFunction(() => hl.world && !hl.placeMe && cabinsOf(hl.serverId).length === 1);
  await friend.page.evaluate(({ x, y }) => { hl.me.x = (x + 2) * HL_T; hl.me.y = (y + 3.5) * HL_T; }, plot);
  await sees(friend.page.locator('#map-banner-text'), /Lavender Nook · Maya's cabin/);
  await friend.page.locator('#map-act').click();
  await friend.page.waitForFunction(() => hl.inside);
  await until(() => page.evaluate((id) => hl.walkers.get(id)?.inside === hl.inside?.id, theo.id), 'Maya to see Theo inside');
  assert.equal(await friend.page.locator('#map-tools').isVisible(), false); // not his to change

  // Out through the door, back at the plot.
  await friend.page.locator('#map-act').click();
  await friend.page.waitForFunction(() => !hl.inside);
  await until(() => page.evaluate((id) => hl.walkers.get(id)?.inside === null, theo.id), 'Maya to see Theo leave');
  noErrors(seats);
});
