// Trails: a trail sign put down in the camp editor leads to another hearth's map, at its trail back
// if it has one, and one into the wilds offers Ashwood.
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { call, closeBrowser, closeWhenDone, makeHearth, noErrors, openApp, sees, startServer } from './lib.mjs';

let server;
before(async () => { server = await startServer(); });
after(async () => { await closeBrowser(); await server?.stop(); });

/** An open tile near (x, y) for a sign, in the editor's own terms. */
const freeTile = (page, x0, y0) => page.evaluate(([x0, y0]) => {
  for (let r = 0; r < 10; r++) for (let y = y0 - r; y <= y0 + r; y++) for (let x = x0 - r; x <= x0 + r; x++)
    if (mapEdTileFree(x, y) && mapEdItemAt(x, y) < 0 && mapEdPathAt(x, y) < 0 && !hl.world.solid(x, y) && !hl.world.solid(x, y + 1)) return { x, y };
  return null;
}, [x0, y0]);

test('a trail to another hearth, and back', async (t) => {
  const hearth = await makeHearth(server.base, ['Maya', 'Theo']);
  const [maya, theo] = hearth.people;
  const lake = await call(server.base, '/api/servers', { body: { name: 'Lakeside' }, token: maya.token });
  await call(server.base, '/api/join', { body: { inviteCode: lake.inviteCode }, token: theo.token });
  for (const id of [hearth.id, lake.id]) await call(server.base, `/api/servers/${id}`, { method: 'PATCH', body: { hearthland: true }, token: maya.token });
  const seats = [];
  closeWhenDone(t, seats);
  const owner = await openApp(server.base, maya);
  const friend = await openApp(server.base, theo);
  seats.push(owner, friend);
  const page = owner.page;
  await page.locator('#map-row').click();
  await page.waitForFunction(() => hl.world && !hl.placeMe);

  // Maya puts down two signs: one to Lakeside, one into the wilds.
  await page.locator('#map-edit').click();
  await page.locator('#map-tools [data-item="trail"]').click();
  await page.locator('#map-trail-to').selectOption(String(lake.id));
  const toLake = await freeTile(page, 38, 20);
  await page.evaluate(({ x, y }) => { mapEdPaintAt(x, y); mapEd.painting = false; }, toLake);
  await page.locator('#map-trail-to').selectOption('wilds');
  const toWilds = await freeTile(page, 22, 3);
  await page.evaluate(({ x, y }) => { mapEdPaintAt(x, y); mapEd.painting = false; }, toWilds);
  await page.locator('#map-tools [data-do="save"]').click();
  await page.waitForFunction(() => !mapEd.on && trailsHere().length === 2);

  // Theo follows the one to Lakeside and lands on its map.
  const fp = friend.page;
  await fp.locator('#map-row').click();
  await fp.waitForFunction(() => hl.world && !hl.placeMe && trailsHere().length === 2);
  await fp.evaluate(({ x, y }) => { hl.me.x = (x + 0.5) * HL_T; hl.me.y = (y + 1.2) * HL_T; }, toLake);
  await sees(fp.locator('#map-banner-text'), /Trail to Lakeside/);
  await fp.locator('#map-act').click();
  await fp.waitForFunction((id) => hl.serverId === id && hl.world && !hl.placeMe && state.serverId === id, lake.id);

  // The wilds sign, back at the first hearth.
  await fp.evaluate((id) => mapReturn(id, null), hearth.id);
  await fp.waitForFunction((id) => hl.serverId === id && hl.world && !hl.placeMe, hearth.id);
  await fp.evaluate(({ x, y }) => { hl.me.x = (x + 0.5) * HL_T; hl.me.y = (y + 1.2) * HL_T; }, toWilds);
  await sees(fp.locator('#map-banner-text'), /Ashwood is played from a fire/);
  // At a fire, the sign starts Ashwood there.
  await fp.evaluate((id) => joinVoice(id, { stay: true }), hearth.fireId);
  await sees(fp.locator('#map-banner-text'), /Play Ashwood with everyone at/);
  await fp.locator('#map-act').click();
  await fp.locator('#game-frame iframe').waitFor();
  await fp.waitForFunction(() => fireGame?.game?.name === 'ashwood');
  await fp.evaluate((id) => mapReturn(id, null), hearth.id);
  await fp.waitForFunction((id) => hl.open && hl.serverId === id && !hl.placeMe, hearth.id);

  // Lakeside gets a trail back; following the first one now puts Theo beside it.
  const back = { x: 36, y: 25 };
  const { layout } = await call(server.base, `/api/servers/${hearth.id}/map-layout`, { token: maya.token });
  await call(server.base, `/api/servers/${lake.id}/map-layout`, { method: 'PUT', token: maya.token, body: { layout: { v: 1, w: 44, h: 30, at: {}, fires: {}, paths: [], items: [['trail', back.x, back.y, hearth.id]] } } });
  assert.ok(layout.items.some((it) => it[0] === 'trail' && it[3] === lake.id));
  await fp.evaluate(({ x, y }) => { hl.me.x = (x + 0.5) * HL_T; hl.me.y = (y + 1.2) * HL_T; }, toLake);
  await sees(fp.locator('#map-banner-text'), /Trail to Lakeside/);
  await fp.locator('#map-act').click();
  await fp.waitForFunction((id) => hl.serverId === id && hl.world && !hl.placeMe, lake.id);
  const at = await fp.evaluate(() => ({ x: hl.me.x / HL_T, y: hl.me.y / HL_T }));
  assert.ok(Math.hypot(at.x - (back.x + 0.5), at.y - (back.y + 1.6)) < 2, `Theo should start by the trail back, not at ${JSON.stringify(at)}`);
  await sees(fp.locator('#map-banner-text'), /Trail to Cabin/);
  noErrors(seats);
});
