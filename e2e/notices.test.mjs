// Notices floating over the app: they step aside once what they say no longer applies.
import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startServer, makeHearth, openApp, sitDown, closeWhenDone, closeBrowser, until, noErrors } from './lib.mjs';

let server;
before(async () => { server = await startServer(); });
after(async () => { await closeBrowser(); await server?.stop(); });

test('friends gathering at a fire: the notice goes once you sit down there', async (t) => {
  const hearth = await makeHearth(server.base, ['ada', 'ben', 'cy']);
  const [ada, ben, cy] = hearth.people;
  const reader = await openApp(server.base, ada);
  const seats = [reader];
  closeWhenDone(t, seats);
  seats.push(await sitDown(server.base, hearth, ben));
  seats.push(await sitDown(server.base, hearth, cy));
  const notice = reader.page.locator('.toast', { hasText: 'at the fire in' });
  await notice.waitFor();
  // Sitting down from the sidebar, not with the notice's own Join.
  await reader.page.evaluate((id) => joinVoice(id), hearth.fireId);
  await until(async () => (await notice.count()) === 0, 'the notice to go');
  noErrors(seats);
});

test('on a phone, the unread bar stays under the fire', async (t) => {
  const hearth = await makeHearth(server.base, ['ada']);
  const [ada] = hearth.people;
  const seat = await sitDown(server.base, hearth, ada, { phone: true });
  closeWhenDone(t, [seat]);
  const covered = await seat.page.evaluate(() => {
    const bar = document.querySelector('#unread-bar');
    document.querySelector('#unread-jump').textContent = '8 new messages · Jump';
    bar.classList.remove('hidden');
    const r = bar.getBoundingClientRect();
    return r.width > 0 && !bar.contains(document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2));
  });
  assert.ok(covered, 'the unread bar shows over the fire');
  noErrors([seat]);
});
