// Inviting people to a fire from the call: the picker, the ring, the card in the direct message,
// and a friend outside the hearth getting in from the ring.
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { call, closeBrowser, closeWhenDone, makeHearth, noErrors, openApp, sees, sitDown, startServer, until } from './lib.mjs';

let server;
before(async () => { server = await startServer(); });
after(async () => { await closeBrowser(); await server?.stop(); });

test('inviting a friend in the hearth and one outside it to the call', async (t) => {
  const hearth = await makeHearth(server.base, ['Maya', 'Theo']);
  const [mayaP, theoP] = hearth.people;
  // Ines is Maya's friend, but not in the hearth.
  const u = await call(server.base, '/api/register', { body: { username: `ines_${hearth.id}`, password: 'e2e-pass-12345' } });
  await call(server.base, '/api/me', { body: { displayName: 'Ines' }, token: u.token, method: 'PATCH' });
  const inesP = { name: 'Ines', token: u.token, id: u.user.id };
  await call(server.base, '/api/friends', { body: { username: `ines_${hearth.id}` }, token: mayaP.token });
  await call(server.base, `/api/friends/${mayaP.id}/accept`, { body: {}, token: inesP.token });

  const seats = [];
  closeWhenDone(t, seats);
  const maya = await sitDown(server.base, hearth, mayaP);
  const theo = await openApp(server.base, theoP);
  const ines = await openApp(server.base, inesP);
  seats.push(maya, theo, ines);

  // The picker lists both, and inviting rings them.
  await maya.page.click('#fire-invite');
  await sees(maya.page.locator('#modal-card h2'), 'Invite to this call');
  const rows = maya.page.locator('#dm-people li');
  assert.deepEqual((await rows.allInnerTexts()).map((s) => s.trim().split('\n').pop()).sort(), ['Ines', 'Theo']);
  await rows.nth(0).click();
  await rows.nth(1).click();
  await sees(maya.page.locator('#people-go'), 'Invite 2 people');
  if (process.env.E2E_SHOTS) await maya.page.screenshot({ path: `${process.env.E2E_SHOTS}/picker.png` });
  await maya.page.click('#people-go');
  await sees(maya.toast(), 'Invited 2 people.');

  await sees(theo.page.locator('#ring'), /Maya\s+invites you to Campfire in Cabin/);
  await sees(ines.page.locator('#ring'), /Maya\s+invites you to Campfire in Cabin/);
  if (process.env.E2E_SHOTS) await theo.page.screenshot({ path: `${process.env.E2E_SHOTS}/ring.png` });

  // Theo says no for now: Maya hears about it. The card waits in their conversation.
  await theo.page.click('#ring-decline');
  await sees(maya.toast(), "Theo can't talk right now.");
  await theo.page.evaluate(() => { const id = state.dmOrder[0]; selectServer(id); showView('chat'); });
  const card = theo.page.locator('.call-invite');
  await sees(card, /Join Maya at Campfire\s+Cabin \S+, 1 there now\s+Join/);
  if (process.env.E2E_SHOTS) await theo.page.screenshot({ path: `${process.env.E2E_SHOTS}/card.png` });

  // Ines answers: she joins the hearth and sits down at the fire.
  await ines.page.click('#ring-answer');
  await until(() => ines.page.evaluate((id) => state.voice?.channelId === id, hearth.fireId), 'Ines at the fire');
  assert.ok(await ines.page.evaluate((id) => state.servers.has(id), hearth.id));

  // Theo changes his mind and joins from the card.
  await card.locator('button').click();
  await until(() => theo.page.evaluate((id) => state.voice?.channelId === id, hearth.fireId), 'Theo at the fire');

  // Maya's copy of the message says she sent it, without a Join button.
  await maya.page.evaluate(() => { selectServer(state.dmOrder[0]); showView('chat'); });
  await sees(maya.page.locator('.call-invite').last(), /You sent an invite to Campfire/);
  assert.equal(await maya.page.locator('.call-invite button').count(), 0);
  noErrors(seats);
});
