// Fishing together at the fire: a friend who isn't fishing sees who is and joins them, the two share
// a dock (and its bonus), and a good catch stirs up the water and can be cheered.
import { test, before, after } from 'node:test';
import { closeBrowser, fireWith, noErrors, sees, startServer, until } from './lib.mjs';

let server;
before(async () => { server = await startServer(); });
after(async () => { await closeBrowser(); await server?.stop(); });

const angler = (seat) => seat.page.frameLocator('#fishing-frame iframe');

test('friends at a fire see who is fishing, join them, and cheer a good catch', async (t) => {
  const { seats: [ada, ben] } = await fireWith(t, server.base, ['Ada', 'Ben']);

  // Ada starts fishing. Ben, still at the fire, sees it on the panel and on her seat.
  await ada.page.evaluate(() => openFishing());
  await sees(angler(ada).locator('#pondtag'), 'Millpond', 20000);
  await sees(ben.page.locator('#fishing-panel-sub'), 'Ada is fishing');
  await sees(ben.page.locator('.seat', { hasText: 'Ada' }).locator('.seat-status'), 'Fishing');

  // Ben joins her: they're on the same water, so each gets the bonus.
  await ben.page.locator('#fishing-panel-open').click();
  await sees(angler(ben).locator('#together'), 'Fishing with Ada · +5% coins', 20000);
  await sees(angler(ada).locator('#together'), 'Fishing with Ben · +5% coins');

  // Ada lands a rare fish: Ben's water is stirred up, and he can cheer it.
  await ada.page.evaluate(() => state.ws.send(JSON.stringify({ type: 'fishing', status: { pond: 'mill', hat: 'bucket', rod: 'willow', phase: 'idle', caught: { f: 'carp', s: 88.5, q: 4 } } })));
  await sees(angler(ben).locator('#together .stir'), "Ada's Common Carp stirred the water");
  const cheer = angler(ben).getByRole('button', { name: "Cheer Ada's Common Carp" });
  await cheer.click();
  await sees(angler(ada).locator('#together'), 'Ben cheered your Common Carp');
  await until(async () => (await angler(ben).getByRole('button', { name: "Cheered Ada's Common Carp" }).count()) === 1, 'the cheer button to say Cheered');

  // Ada stops fishing: the panel goes from Ben's fire once he's back there.
  await ada.page.evaluate(() => stopFishing());
  await ben.page.evaluate(() => closeFishing());
  await until(async () => (await ben.page.locator('#fishing-panel.hidden').count()) === 1, "Ada's fishing to leave Ben's fire panel");
  noErrors([ada, ben]);
});
