// A larger text size zooms the whole page: dialogs, menus and the phone's bars still have to fit the window.
import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startServer, makeHearth, openApp, sitDown, closeWhenDone, closeBrowser, noErrors, until } from './lib.mjs';

let server;
before(async () => { server = await startServer(); });
after(async () => { await closeBrowser(); await server?.stop(); });

/** What sticks out of the window, or isn't there at all. */
const outside = (page, selectors) => page.evaluate((list) => list.filter((sel) => {
  const r = document.querySelector(sel)?.getBoundingClientRect();
  return !r?.width || r.left < -1 || r.top < -1 || r.right > innerWidth + 1 || r.bottom > innerHeight + 1;
}), selectors);

for (const [name, phone, size] of [['computer', false, 150], ['phone', true, 125]]) {
  test(`text at ${size}% fits a ${name}`, async (t) => {
    const hearth = await makeHearth(server.base, ['ada']);
    const seat = await openApp(server.base, hearth.people[0], { phone });
    closeWhenDone(t, [seat]);
    const { page } = seat;
    await page.evaluate((textSize) => saveDisplay({ textSize }), size);
    await page.evaluate((id) => { selectServer(id); showView('rooms'); }, hearth.id);
    assert.deepEqual(await outside(page, phone ? ['.topbar', '.tabbar'] : ['.topbar', '.composer']), []);

    await page.evaluate(() => openAccount('settings'));
    await page.locator('#display-size').waitFor();
    await page.evaluate(() => Promise.all(document.getAnimations().filter((a) => a.effect.getComputedTiming().iterations !== Infinity).map((a) => a.finished.catch(() => {}))));
    assert.deepEqual(await outside(page, ['#modal-card', '#modal-card .modal-x']), []);
    await page.evaluate(() => { closeModal(); showView('chat'); });

    await page.locator('#plus-btn').click();
    assert.deepEqual(await outside(page, ['#pop-menu']), []);
    // It opens at the button, not somewhere else on the page.
    const gap = await page.evaluate(() => Math.abs(document.querySelector('#pop-menu').getBoundingClientRect().left - document.querySelector('#plus-btn').getBoundingClientRect().left));
    assert.ok(gap < 16, `the menu is ${gap}px from its button`);
    await page.keyboard.press('Escape');
    noErrors([seat]);
  });
}

test('menus work from the keyboard, and a right-click opens a message\'s', async (t) => {
  const hearth = await makeHearth(server.base, ['ada']);
  const seat = await openApp(server.base, hearth.people[0]);
  closeWhenDone(t, [seat]);
  const { page } = seat;
  const focused = () => page.evaluate(() => document.activeElement.textContent.trim() || document.activeElement.id);
  await page.evaluate((id) => selectServer(id), hearth.id);
  await page.locator('#plus-btn').focus();
  await page.keyboard.press('Enter');
  const first = await focused();
  await page.keyboard.press('ArrowDown');
  assert.notEqual(await focused(), first);
  await page.keyboard.press('ArrowUp');
  assert.equal(await focused(), first);
  await page.keyboard.press('Escape');
  assert.equal(await page.evaluate(() => document.activeElement.id), 'plus-btn');

  await page.locator('#composer-input, .composer textarea').first().fill('hello there');
  await page.keyboard.press('Enter');
  await page.locator('.line .content', { hasText: 'hello there' }).click({ button: 'right' });
  await page.locator('#pop-menu [role=menuitem]', { hasText: 'Save for later' }).waitFor();
  noErrors([seat]);
});

test('on a phone, Home has a way on to hearths and messages', async (t) => {
  const hearth = await makeHearth(server.base, ['ada']);
  const seat = await openApp(server.base, hearth.people[0], { phone: true });
  closeWhenDone(t, [seat]);
  const { page } = seat;
  await page.evaluate(() => openHome());
  await page.locator('#switch-name', { hasText: 'Home' }).waitFor();
  await page.locator('#tab-messages').click();
  await page.locator('#switch-name', { hasText: 'Messages' }).waitFor();
  await page.evaluate(() => openHome());
  await page.locator('#tab-burrows').click();
  await page.locator('#switch-name', { hasText: hearth.name ?? /\S/ }).waitFor();
  assert.equal(await page.evaluate(() => state.atHome), false);
  noErrors([seat]);
});

test('at a larger text size, the fire\'s header fits beside the fireside chat', async (t) => {
  const hearth = await makeHearth(server.base, ['ada']);
  const seat = await sitDown(server.base, hearth, hearth.people[0]);
  closeWhenDone(t, [seat]);
  const { page } = seat;
  await page.evaluate(() => { saveDisplay({ textSize: 150 }); document.querySelector('#fire-lock').classList.remove('hidden'); });
  const overlaps = await page.evaluate(() => {
    const parts = [...document.querySelectorAll('.fire-main .stage-head > button, #stage-title, #fire-lock, #fire-count')].filter((el) => el.offsetParent);
    const box = (el) => el.getBoundingClientRect();
    return parts.flatMap((a, i) => parts.slice(i + 1).filter((b) => Math.min(box(a).right, box(b).right) - Math.max(box(a).left, box(b).left) > 1
      && Math.min(box(a).bottom, box(b).bottom) - Math.max(box(a).top, box(b).top) > 1).map((b) => `${a.id} over ${b.id}`));
  });
  assert.deepEqual(overlaps, []);
  assert.ok(await page.evaluate(() => document.querySelector('#stage-title').offsetWidth) > 40, 'the name of the fire shows');
  // The painting stays under the top bar of the app, and starts at the top of the fire.
  const gap = () => page.evaluate(() => {
    const [painting, fire] = ['.fire-ring-wrap .bd-stage', '.fire-main'].map((sel) => document.querySelector(sel).getBoundingClientRect().top);
    return Math.abs(painting - fire);
  });
  await until(async () => (await gap()) < 3, 'the painting to start at the top of the fire');
  // The way back is an arrow here, and goes back to the chat as the button does.
  await page.locator('#fire-back').click();
  await page.locator('#stage').waitFor({ state: 'hidden' });
  await page.locator('.composer textarea').waitFor();
  noErrors([seat]);
});
