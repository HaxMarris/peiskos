// The camp editor on the hearth map: a manager drags the lodge somewhere else, lays a path, puts down
// a rock and makes the map bigger, and a friend on the map sees it all once it's saved. Starting
// over goes back to the standard map. Someone who can't manage the hearth gets no Edit map button.
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { call, closeBrowser, closeWhenDone, makeHearth, noErrors, openApp, sees, startServer, until } from './lib.mjs';

let server;
before(async () => { server = await startServer(); });
after(async () => { await closeBrowser(); await server?.stop(); });

/** Where a tile's middle is on the screen, for the mouse. */
async function tileOnScreen(page, x, y) {
  return page.evaluate(([x, y]) => {
    const r = $('#map-canvas').getBoundingClientRect(), { dpr, S, cam } = hl.view;
    return { x: r.left + (((x + 0.5) * HL_T - cam.x) * S) / dpr, y: r.top + (((y + 0.5) * HL_T - cam.y) * S) / dpr };
  }, [x, y]);
}

test('a manager rearranges the map, and a friend sees it once it is saved', async (t) => {
  const hearth = await makeHearth(server.base, ['Maya', 'Theo']);
  const [maya, theo] = hearth.people;
  await call(server.base, `/api/servers/${hearth.id}`, { method: 'PATCH', body: { hearthland: true }, token: maya.token });
  const seats = [];
  closeWhenDone(t, seats);
  const me = await openApp(server.base, maya);
  const friend = await openApp(server.base, theo);
  seats.push(me, friend);
  const page = me.page;
  for (const s of seats) {
    await s.page.locator('#map-row').click();
    await s.page.waitForFunction(() => hl.world && !hl.placeMe);
  }
  assert.equal(await friend.page.locator('#map-edit').isVisible(), false);

  await page.locator('#map-edit').click();
  await sees(page.locator('#map-tools-hint'), /Drag something to move it/);
  assert.equal(await page.locator('.map-banner').isVisible(), false);

  // Drag the lodge three tiles right and two down (it stands on tiles 6..10, 3..5).
  await page.evaluate(() => { hl.look = { x: 10 * HL_T, y: 8 * HL_T }; });
  await page.waitForTimeout(100);
  const from = await tileOnScreen(page, 8, 4), to = await tileOnScreen(page, 11, 6);
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.mouse.move((from.x + to.x) / 2, (from.y + to.y) / 2, { steps: 4 });
  await page.mouse.move(to.x, to.y, { steps: 4 });
  await page.mouse.up();
  assert.deepEqual(await page.evaluate(() => hl.draft.at.lodge), [3, 2]);
  await page.waitForFunction(() => hl.world.solid(13, 7) && !hl.world.solid(6, 3));

  // A path along a row of open grass, then a rock.
  await page.locator('#map-tools [data-tool="path"]').click();
  const open = await page.evaluate(() => {
    for (let y = 9; y < 20; y++) for (let x = 14; x < 30; x++) {
      if ([0, 1, 2].every((i) => mapEdTileFree(x + i, y, true) && mapEdPathAt(x + i, y) < 0)) return { x, y };
    }
    return null;
  });
  assert.ok(open);
  const a = await tileOnScreen(page, open.x, open.y), b = await tileOnScreen(page, open.x + 2, open.y);
  await page.mouse.move(a.x, a.y);
  await page.mouse.down();
  await page.mouse.move(b.x, b.y, { steps: 8 });
  await page.mouse.up();
  assert.equal(await page.evaluate(({ x, y }) => [0, 1, 2].every((i) => mapEdPathAt(x + i, y) >= 0), open), true);
  await page.locator('#map-tools [data-item="rock"]').click();
  const rock = await page.evaluate(() => {
    for (let y = 8; y < 20; y++) for (let x = 14; x < 30; x++) if (mapEdTileFree(x, y) && mapEdItemAt(x, y) < 0 && mapEdPathAt(x, y) < 0) return { x, y };
    return null;
  });
  const rp = await tileOnScreen(page, rock.x, rock.y);
  await page.mouse.click(rp.x, rp.y);
  assert.equal(await page.evaluate(({ x, y }) => hl.draft.items.some(([k, ix, iy]) => k === 'rock' && ix === x && iy === y), rock), true);

  // Undo takes the rock back off; put it down again.
  await page.locator('#map-tools [data-do="undo"]').click();
  assert.equal(await page.evaluate(({ x, y }) => mapEdItemAt(x, y), rock), -1);
  await page.mouse.click(rp.x, rp.y);

  // A bigger map, then Save.
  await page.locator('#map-size').selectOption('64x44');
  await page.waitForFunction(() => hl.world.w === 64 && hl.world.h === 44);
  await page.locator('#map-tools [data-do="save"]').click();
  await page.waitForFunction(() => !mapEd.on && !hl.draft);
  await sees(me.toast(), 'Map saved.');
  assert.equal(await page.locator('.map-banner').isVisible(), true);

  // The friend's map changes without reopening it.
  await until(() => friend.page.evaluate(() => hl.world?.w === 64 && hl.world.layout.at.lodge?.join() === '3,2'), 'Theo to see the new map');
  assert.equal(await friend.page.evaluate(({ x, y }) => hl.world.layout.items.some(([k, ix, iy]) => k === 'rock' && ix === x && iy === y), rock), true);
  // Older builds are told to show the list for this hearth (they only read hearthland).
  assert.equal(await friend.page.evaluate((id) => state.servers.get(id).hearthland, hearth.id), false);

  // Start over goes back to the standard map once saved.
  await page.locator('#map-edit').click();
  await page.locator('#map-tools [data-do="standard"]').click();
  await page.waitForFunction(() => hl.world.w === 44);
  await page.locator('#map-tools [data-do="save"]').click();
  await sees(me.toast(), 'Back to the standard map.');
  await until(() => friend.page.evaluate(() => hl.world?.w === 44 && !hl.world.layout.at.lodge), 'Theo to see the standard map');
  noErrors(seats);
});

test('a place can\'t go in the lake, and leaving with changes asks first', async (t) => {
  const hearth = await makeHearth(server.base, ['Ivy']);
  const [ivy] = hearth.people;
  await call(server.base, `/api/servers/${hearth.id}`, { method: 'PATCH', body: { hearthland: true }, token: ivy.token });
  const seats = [];
  closeWhenDone(t, seats);
  const me = await openApp(server.base, ivy);
  seats.push(me);
  const page = me.page;
  await page.locator('#map-row').click();
  await page.waitForFunction(() => hl.world && !hl.placeMe);
  await page.locator('#map-edit').click();

  // By keyboard: onto the lodge, Enter to pick it up, across to the lake, Enter to put it down.
  await page.evaluate(() => { mapEd.cursor = { x: 7, y: 4 }; });
  await page.locator('#map-canvas').focus();
  await page.keyboard.press('Enter');
  await sees(page.locator('#map-tools-hint'), /Moving Lodge/);
  for (let i = 0; i < 28; i++) await page.keyboard.press('ArrowRight');
  for (let i = 0; i < 5; i++) await page.keyboard.press('ArrowDown');
  await page.keyboard.press('Enter');
  await sees(me.toast(), /in the lake|on the lake/);
  assert.equal(await page.evaluate(() => hl.draft.at.lodge ?? null), null);

  // A fire taken off the map waits in the row, and goes back on with a click.
  const fireId = hearth.fireId;
  await page.evaluate((id) => { mapEd.sel = { kind: 'fire', id: String(id) }; mapEdRender(); }, fireId);
  await page.locator('#map-tools [data-do="remove"]').click();
  await page.locator(`#map-tools [data-fire="${fireId}"]`).click();
  await page.evaluate(() => { hl.look = { x: 22 * HL_T, y: 16 * HL_T }; });
  await page.waitForTimeout(100);
  const spot = await tileOnScreen(page, 22, 16);
  await page.mouse.click(spot.x, spot.y);
  assert.deepEqual(await page.evaluate((id) => hl.draft.fires[id], fireId), [22.5, 16.5]);

  await page.locator('#map-tools [data-do="cancel"]').click();
  await sees(page.locator('.modal'), /Leave without saving/);
  await page.locator('.modal button', { hasText: 'Leave without saving' }).click();
  await page.waitForFunction(() => !mapEd.on && !hl.draft);
  noErrors(seats);
});

test('Remove takes away only what is picked, not another piece once that one is erased', async (t) => {
  const hearth = await makeHearth(server.base, ['Maya']);
  const [maya] = hearth.people;
  await call(server.base, `/api/servers/${hearth.id}`, { method: 'PATCH', body: { hearthland: true }, token: maya.token });
  const seats = [];
  closeWhenDone(t, seats);
  const me = await openApp(server.base, maya);
  seats.push(me);
  await me.page.locator('#map-row').click();
  await me.page.waitForFunction(() => hl.world && !hl.placeMe);
  await me.page.locator('#map-edit').click();
  // Pick up the first piece and leave it there, then erase it.
  const before = await me.page.evaluate(() => {
    const [, x, y] = hl.draft.items[0];
    mapEd.sel = { kind: 'item', id: `${x},${y}` };
    mapEdRender();
    mapEd.tool = 'erase';
    mapEd.painting = false;
    const n = hl.draft.items.length;
    mapEdPaintAt(x, y);
    mapEd.painting = false;
    return n;
  });
  assert.equal(await me.page.evaluate(() => hl.draft.items.length), before - 1);
  assert.equal(await me.page.locator('#map-tools [data-do="remove"]').isDisabled(), true);
  noErrors(seats);
});
