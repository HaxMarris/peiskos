// A larger text size zooms the whole page: dialogs, menus and the phone's bars still have to fit the window.
import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startServer, makeHearth, openApp, closeWhenDone, closeBrowser, noErrors } from './lib.mjs';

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
