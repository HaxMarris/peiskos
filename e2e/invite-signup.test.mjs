// Signing up from an invite to a hearth, on a server where new people need one: the invite card
// above the form, no signup link asked for, and landing in the hearth once the account is made.
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { call, closeBrowser, closeWhenDone, launch, makeHearth, noErrors, sees, startServer, until } from './lib.mjs';

let server;
let hearth;
before(async () => {
  server = await startServer({ SIGNUP: 'invite' });
  hearth = await makeHearth(server.base, ['Maya']); // the first account needs no invite
});
after(async () => { await closeBrowser(); await server?.stop(); });

/** A browser window with nobody logged in. */
async function signedOut(name, url) {
  const ctx = await (await launch()).newContext({ viewport: { width: 1280, height: 800 }, serviceWorkers: 'block' });
  await ctx.addInitScript(() => { try { localStorage.setItem('whatsNewSeen', '999'); } catch { /* no storage yet */ } });
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(`${name}: ${e.message}`));
  await page.goto(url);
  return { name, page, ctx, errors };
}

async function signUp(page, username) {
  await page.fill('#username', username);
  await page.fill('#password', 'e2e-pass-12345');
  await page.click('#auth-submit');
}

test("a friend's invite link signs a new person up and puts them in the hearth", async (t) => {
  const maya = hearth.people[0];
  const { code } = await call(server.base, `/api/servers/${hearth.id}/invites`, { body: { maxUses: 1 }, token: maya.token });
  const seats = [];
  closeWhenDone(t, seats);
  const ana = await signedOut('Ana', `${server.base}/invite/${code}`);
  seats.push(ana);
  const { page } = ana;

  await sees(page.locator('#invite-card'), /Maya invited you to Cabin/);
  // A browser that has never logged in opens on Create your account.
  await sees(page.locator('#auth-title'), 'Create your account');
  await sees(page.locator('#auth-subtitle'), "You've been invited");
  assert.equal(await page.locator('#reg-code-row').isVisible(), false);
  await signUp(page, `ana_${hearth.id}`);

  // In the hearth already: no Join to press, just the welcome steps.
  await page.waitForFunction((id) => state.me && state.serverId === id, hearth.id, { timeout: 20000 });
  await sees(page.locator('#modal-card h2'), 'How should friends see you?');
  assert.equal(await page.locator('#invite-join').count(), 0);
  const mine = await call(server.base, '/api/servers', { token: await page.evaluate(() => state.token) });
  assert.deepEqual(mine.map((s) => s.id), [hearth.id]);
  noErrors(seats);
});

test('an invite link opens on the login form where someone has logged in before', async (t) => {
  const { code } = await call(server.base, `/api/servers/${hearth.id}/invites`, { body: {}, token: hearth.people[0].token });
  const seats = [];
  closeWhenDone(t, seats);
  const maya = await signedOut('Maya', `${server.base}/`);
  seats.push(maya);
  const { page } = maya;
  await page.evaluate(() => localStorage.setItem('serverUrl', location.origin)); // what logging in leaves behind
  await page.goto(`${server.base}/invite/${code}`);
  await sees(page.locator('#invite-card'), /Maya invited you to Cabin/);
  await sees(page.locator('#auth-title'), 'Welcome back');
  noErrors(seats);
});

test('without a link, the form asks for one, and a pasted invite link works', async (t) => {
  const seats = [];
  closeWhenDone(t, seats);
  const bo = await signedOut('Bo', `${server.base}/`);
  seats.push(bo);
  const { page } = bo;
  await page.click('#auth-toggle');
  await sees(page.locator('#auth-subtitle'), 'needs an invite to a hearth');
  await until(() => page.locator('#reg-code-row').isVisible(), 'the invite box');

  await signUp(page, `bo_${hearth.id}`);
  await sees(page.locator('#auth-error'), 'needs an invite to a hearth');

  const invite = (await call(server.base, `/api/servers/${hearth.id}/invites`, { body: {}, token: hearth.people[0].token })).code;
  await page.fill('#reg-code', `${server.base}/invite/${invite}`);
  await signUp(page, `bo_${hearth.id}`);
  await page.waitForFunction((id) => state.me && state.serverId === id, hearth.id, { timeout: 20000 });
  noErrors(seats);
});
