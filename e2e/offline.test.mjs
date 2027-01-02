// Opening Peiskos with no connection: the copy the browser kept is Peiskos itself, whatever other
// page of it (a game, the privacy page) was looked at last.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { closeBrowser, launch, makeHearth, startServer, until } from './lib.mjs';

let server;
before(async () => { server = await startServer(); });
after(async () => { await closeBrowser(); await server?.stop(); });

test('with no connection, Peiskos opens, not the last other page that was open', async (t) => {
  const { people: [maya] } = await makeHearth(server.base, ['Maya']);
  const ctx = await (await launch()).newContext();
  t.after(() => ctx.close());
  await ctx.addInitScript((token) => { try { localStorage.setItem('token', token); } catch { /* no storage on a blank page */ } }, maya.token);
  const page = await ctx.newPage();
  await page.goto(server.base);
  await page.evaluate(() => navigator.serviceWorker.ready);
  // Again, now that the service worker is there to keep what loads.
  await page.reload();
  const kept = (path) => page.evaluate(async (p) => (await (await (await caches.open('burrow-app-v2')).match(p))?.text()) ?? '', path);
  await until(async () => (await kept('/')).includes('composer-input'), 'Peiskos to be kept');

  await page.goto(`${server.base}/privacy`);
  await until(() => kept('/privacy'), 'the privacy page to be kept');
  assert.match(await kept('/'), /composer-input/);

  await ctx.setOffline(true);
  await page.goto(server.base);
  assert.equal(await page.locator('#composer-input').count(), 1);
});
