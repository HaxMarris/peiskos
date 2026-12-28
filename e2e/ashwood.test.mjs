// Ashwood, the co-op trail game: two friends at the fire on the same trail, walking, fighting and a
// drop reaching the right bag through the server.
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { call, closeBrowser, fireWith, joinGame, noErrors, sees, startGame, startServer, until } from './lib.mjs';

let server;
before(async () => { server = await startServer(); });
after(async () => { await closeBrowser(); await server?.stop(); });

test('Ashwood: the host starts, a friend joins the same trail, moves and hits for real, and gets their own drop', async (t) => {
  const { seats } = await fireWith(t, server.base, ['Maya', 'Theo']);
  const [maya, theo] = seats;
  await startGame(maya, 'ashwood', { clock: false });
  await joinGame(theo);
  const host = maya.game(), guest = theo.game();

  // The lobby: only the host starts; computer friends are the host's choice.
  await sees(guest.locator('#lobbyBox'), 'Waiting for Maya to start.');
  // Theo lands before or after the computer friends, depending on whose page loads first.
  await sees(host.locator('.crew'), /^(?=.*Maya)(?=.*Theo)(?=.*\(computer\))/);
  await host.locator('#fill').uncheck();
  await until(async () => !/computer/.test(await host.locator('.crew').innerText()), 'the computer friends to go');
  await host.locator('#go').click();
  await sees(guest.locator('#party'), /Maya.*Theo \(you\)/s);
  assert.equal(await guest.locator('#lobby').isHidden(), true);

  // Theo walks north on his own screen, and Maya's game sees him there.
  const theoOnHost = () => host.locator('body').evaluate(() => { const p = players.find((q) => q.name === 'Theo'); return Math.round(p.y); });
  const startY = await theoOnHost();
  await guest.locator('#cv').click({ position: { x: 20, y: 20 } });
  await theo.page.keyboard.down('w');
  await until(async () => (await theoOnHost()) < startY - 40, "Theo's walk to reach the host");
  await theo.page.keyboard.up('w');

  // Theo's attack is decided by the host: a briar next to him loses health.
  const hurt = await host.locator('body').evaluate(() => {
    const p = players.find((q) => q.name === 'Theo'), e = foes.find((f) => f.k === 'briar');
    e.x = p.x + 10; e.y = p.y; e.aggro = false; e.hx = e.x; e.hy = e.y;
    return e.n;
  });
  await theo.page.keyboard.press('Space');
  await until(() => host.locator('body').evaluate((n) => { const e = foes.find((f) => f.n === n); return !e || e.hp < e.max; }, hurt), "Theo's swing to land");

  // A drop for Theo shows only on his screen, and picking it up puts it in his bag on the server.
  await host.locator('body').evaluate(() => { const p = players.find((q) => q.name === 'Theo'); dropFor(p, 'spear', p.x, p.y); });
  await sees(guest.locator('#toast'), 'Antler spear is in your bag');
  assert.equal(await host.locator('body').evaluate(() => drops.length), 0, "Maya doesn't see Theo's drop");
  const save = await call(server.base, '/api/ashwood/save', { token: theo.token });
  assert.deepEqual(save.bag, ['hatchet', 'cloak', 'spear']);

  // He can use it from his bag.
  await theo.page.keyboard.press('i');
  await guest.locator('.it', { hasText: 'Antler spear' }).getByRole('button', { name: 'Use' }).click();
  await sees(guest.locator('#meGear'), 'Antler spear');
  await until(() => host.locator('body').evaluate(() => players.find((q) => q.name === 'Theo').weapon === 'spear'), 'the host to see the spear');
  noErrors(seats);
});
