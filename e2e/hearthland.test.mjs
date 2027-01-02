// Hearthland, the hearth map: walking into a fire's ring joins its call and walking out keeps you in it,
// someone who joined from the list sits at the fire, "Sit down" opens the fire view and comes back,
// a new look shows for everyone, and someone away is drawn asleep.
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { call, closeBrowser, closeWhenDone, makeHearth, noErrors, openApp, sees, sitDown, startServer, until } from './lib.mjs';

let server;
before(async () => { server = await startServer(); });
after(async () => { await closeBrowser(); await server?.stop(); });

/** Holds a key on the map until `done` is true in the page. */
async function walk(page, key, done, arg) {
  await page.locator('#map-canvas').focus();
  await page.keyboard.down(key);
  try {
    await page.waitForFunction(done, arg, { timeout: 8000 });
  } finally {
    await page.keyboard.up(key);
  }
}

test('walking into a fire on the map joins it, and walking away keeps you in it', async (t) => {
  const hearth = await makeHearth(server.base, ['Maya', 'Theo']);
  const [maya, theo] = hearth.people;
  await call(server.base, `/api/servers/${hearth.id}`, { method: 'PATCH', body: { hearthland: true }, token: maya.token });

  const seats = [];
  closeWhenDone(t, seats);
  seats.push(await sitDown(server.base, hearth, theo)); // from the list, as today
  const me = await openApp(server.base, maya);
  seats.push(me);
  const page = me.page;

  await page.locator('#map-row').click();
  await sees(page.locator('#hearthland'), /Walk into a fire's ring/);
  assert.equal(await page.locator('#hearthland').getAttribute('class').then((c) => c.includes('hidden')), false);
  // Theo joined from the list, so he's drawn sitting at the fire.
  assert.equal(await page.evaluate(() => hlSeated(hlMapFires()[0]).map((p) => p.id)).then((ids) => ids.join()), String(theo.id));

  // Up the path into the Campfire's ring: in the call with Theo.
  await walk(page, 'ArrowUp', (id) => state.voice?.channelId === id && state.voice.connected, hearth.fireId);
  await sees(page.locator('#map-banner-text'), /Campfire · You're in the call with Theo/);
  // The map stays up; the fire view doesn't open by itself.
  assert.equal(await page.evaluate(() => hl.open && !state.stageOpen), true);

  // Sit down opens the fire view, and its back button comes back to the map.
  await page.locator('#map-act').click();
  await page.waitForFunction(() => state.stageOpen && !hl.open);
  await sees(page.locator('#stage-close'), 'Back to the map');
  await page.locator('#stage-close').click();
  await page.waitForFunction(() => hl.open && !state.stageOpen && state.voice);

  // Theo opens the map too and sees Maya standing there, not sitting.
  await seats[0].page.evaluate(() => { closeStage(); openMap(state.serverId); });
  await until(() => seats[0].page.evaluate((id) => hl.walkers.has(id), maya.id), 'Theo to see Maya on the map');

  // Back down the path and out of the ring: still in the call, wherever you walk.
  await walk(page, 'ArrowDown', () => hl.zone === null && hl.me.y > 23 * HL_T);
  await sees(page.locator('#map-banner-text'), /still in the call at Campfire/);
  assert.equal(await page.evaluate((id) => state.voice?.channelId === id, hearth.fireId), true);
  await until(() => seats[0].page.evaluate((id) => !hl.walkers.get(id) || hl.walkers.get(id).ty > 20 * HL_T, maya.id), "Theo to see Maya walk away");
  noErrors(seats);
});

test('walking near a fire hears it without joining, and the people there see who can hear', async (t) => {
  const hearth = await makeHearth(server.base, ['Rune', 'Ada']);
  const [rune, ada] = hearth.people;
  await call(server.base, `/api/servers/${hearth.id}`, { method: 'PATCH', body: { hearthland: true }, token: rune.token });
  const seats = [];
  closeWhenDone(t, seats);
  const at = await sitDown(server.base, hearth, rune);
  seats.push(at);
  await at.page.evaluate(() => openStage());
  const walker = await openApp(server.base, ada);
  seats.push(walker);
  const page = walker.page;

  // On the path below the Campfire, outside its ring: listening, not in the call.
  await page.locator('#map-row').click();
  await page.waitForFunction((id) => state.nearby?.channelId === id && state.nearby.connected, hearth.fireId);
  assert.equal(await page.evaluate(() => state.voice), null);
  await sees(page.locator('#map-banner-text'), /You can hear Campfire from here/);

  // Rune, at the fire, sees Ada can hear: the chip, Ada standing back from the seats, the card and a chat note.
  await sees(at.page.locator('#fire-heard'), '1 can hear');
  await sees(at.page.locator('.heard-person .heard-name'), 'Ada');
  await sees(at.page.locator('#fire-main .fire-heard-line'), 'Ada can hear from nearby');
  await sees(at.page.locator('#fire-chat-list'), /Ada is listening from nearby/);
  await at.page.locator('#fire-heard').click();
  await sees(at.page.locator('#heard-pop'), /Can hear this fire.*Ada/);
  // Rune manages the hearth's rooms, so the switch is there.
  assert.equal(await at.page.locator('#heard-pop input[type="checkbox"]').isChecked(), true);
  await at.page.keyboard.press('Escape');

  // Into the ring: in the call, and listening ends.
  await walk(page, 'ArrowUp', (id) => state.voice?.channelId === id && state.voice.connected, hearth.fireId);
  await page.waitForFunction(() => !state.nearby);
  await until(() => at.page.locator('#fire-heard').isHidden(), 'the chip to go');
  await sees(at.page.locator('#fire-chat-list'), /Ada stopped listening/);

  // Turned off in the fire's settings: nobody can listen from nearby.
  await call(server.base, `/api/channels/${hearth.fireId}`, { method: 'PATCH', body: { listenNearby: false }, token: rune.token });
  await page.evaluate(() => leaveVoice());
  await page.waitForFunction(() => roomById(hlMapFires()[0].c.id).c.listenNearby === false);
  await page.waitForTimeout(1500);
  assert.equal(await page.evaluate(() => state.nearby), null);
  noErrors(seats);
});

test('a new look shows on the map for everyone, and the map is off until a manager turns it on', async (t) => {
  const hearth = await makeHearth(server.base, ['Ines', 'Oskar']);
  const [ines, oskar] = hearth.people;
  const seats = [];
  closeWhenDone(t, seats);
  const a = await openApp(server.base, ines), b = await openApp(server.base, oskar);
  seats.push(a, b);
  assert.equal(await a.page.locator('#map-row').isVisible(), false);

  // Turned on from the hearth's settings.
  await a.page.evaluate(() => openEditBurrow(state.serverId));
  await a.page.locator('#burrow-map').check();
  await a.page.locator('#burrow-form button[type="submit"]').click();
  await sees(b.page.locator('#map-row'), /Hearth map/);

  await a.page.locator('#map-row').click();
  await a.page.locator('#map-look').click();
  await a.page.locator('#modal-card [data-key="hat"][data-val="crown"]').click();
  await a.page.locator('#look-save').click();
  await until(() => b.page.evaluate((id) => lookOf(id).hat === 'crown', ines.id), "Oskar to see Ines's crown");
  noErrors(seats);
});

test('someone away sleeps on the map, and wakes when they come back', async (t) => {
  const hearth = await makeHearth(server.base, ['Lena', 'Rolf']);
  const [lena, rolf] = hearth.people;
  await call(server.base, `/api/servers/${hearth.id}`, { method: 'PATCH', body: { hearthland: true }, token: lena.token });
  const seats = [];
  closeWhenDone(t, seats);
  const a = await openApp(server.base, lena), b = await openApp(server.base, rolf);
  seats.push(a, b);
  for (const s of seats) await s.page.locator('#map-row').click();
  await until(() => b.page.evaluate((id) => hl.walkers.has(id), lena.id), 'Rolf to see Lena on the map');
  assert.equal(await b.page.evaluate((id) => hlAway(id), lena.id), false);

  // Away, as the app sets it after ten minutes untouched: closed eyes and z's.
  await call(server.base, '/api/me', { method: 'PATCH', body: { status: 'away' }, token: lena.token });
  await until(() => b.page.evaluate((id) => hlAway(id), lena.id), 'Rolf to see Lena asleep');
  await until(() => a.page.evaluate((id) => hlAway(id), lena.id), 'Lena to see herself asleep');

  await call(server.base, '/api/me', { method: 'PATCH', body: { status: 'online' }, token: lena.token });
  await until(() => b.page.evaluate((id) => !hlAway(id), lena.id), 'Rolf to see Lena awake');
  noErrors(seats);
});

test('low resource mode: turned on in Display, the map still walks, and voices are heard without distance', async (t) => {
  const hearth = await makeHearth(server.base, ['Kari']);
  const [kari] = hearth.people;
  await call(server.base, `/api/servers/${hearth.id}`, { method: 'PATCH', body: { hearthland: true }, token: kari.token });
  const seats = [];
  closeWhenDone(t, seats);
  const me = await openApp(server.base, kari);
  seats.push(me);
  const page = me.page;

  await page.evaluate(() => openAccount('settings'));
  await page.locator('#display-power').check();
  assert.deepEqual(await page.evaluate(() => [document.documentElement.dataset.power, document.documentElement.dataset.motion]), ['low', 'reduce']);
  assert.equal(await page.locator('#display-motion').isDisabled(), true);
  // Kept after a reload, from the first paint.
  await page.reload();
  await page.waitForFunction(() => typeof state !== 'undefined' && state.me && state.ws?.readyState === 1);
  assert.equal(await page.evaluate(() => document.documentElement.dataset.power), 'low');

  await page.locator('#map-row').click();
  await sees(page.locator('#hearthland'), /Walk into a fire's ring/);
  assert.equal(await page.locator('#map-distance').isDisabled(), true);
  // Drawn less often, but walking still gets there.
  await walk(page, 'ArrowUp', (id) => state.voice?.channelId === id && state.voice.connected, hearth.fireId);
  assert.equal(await page.evaluate(() => mapHearing()), null);
  noErrors(seats);
});

test('the map draws less while nobody moves, and every frame again once you walk', async (t) => {
  const hearth = await makeHearth(server.base, ['Maya']);
  const [maya] = hearth.people;
  await call(server.base, `/api/servers/${hearth.id}`, { method: 'PATCH', body: { hearthland: true }, token: maya.token });
  const seats = [];
  closeWhenDone(t, seats);
  const me = await openApp(server.base, maya);
  seats.push(me);
  await me.page.locator('#map-row').click();
  await me.page.waitForFunction(() => hl.world && !hl.placeMe && !hlMoving());
  // Of 40 screen frames, how many the map was drawn on.
  const drawn = () => me.page.evaluate(() => new Promise((done) => {
    let n = 0, count = 0, last = hl.last;
    const tick = () => { if (hl.last !== last) { count++; last = hl.last; } if (++n < 40) requestAnimationFrame(tick); else done(count); };
    requestAnimationFrame(tick);
  }));
  const still = await drawn();
  assert.ok(still > 0 && still <= 25, `${still} of 40 frames standing still`);
  // What the button does is never left over from before, as it would be for a moment on going into a cabin.
  const fresh = await me.page.evaluate(async () => {
    const frame = () => new Promise(requestAnimationFrame);
    let n = 0;
    for (let i = 0; i < 5; i++) { await frame(); hl.bannerKey = ''; await frame(); await frame(); if (hl.bannerKey) n++; }
    return n;
  });
  assert.equal(fresh, 5);
  await me.page.evaluate(() => hl.keys.add('l'));
  const walking = await drawn();
  assert.ok(walking >= 35, `${walking} of 40 frames walking`);
  noErrors(seats);
});
