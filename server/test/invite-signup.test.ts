// Signing up with an invite to a hearth: on a server where new people need one, any working
// invite lets them make an account, and puts them in that hearth.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { openDb } from '../src/db.ts';
import { createApp } from '../src/app.ts';
import { caller, listening } from './helpers.ts';

const db = openDb(':memory:');
const app = createApp({ db, publicDir: '/nonexistent', inviteOnly: true });
let base = '';
listening(app, (b) => (base = b));
const call = caller(() => base);
const reg = (username: string, extra: object = {}) => call('/api/register', { body: { username, password: 'password1', ...extra } });
const hearths = async (token: string) => ((await call('/api/servers', { token })).data as any[]).map((s) => s.name);

let owner: any;
let hearth: any;

test('the first account needs no invite; the next one does', async () => {
  const r = await reg('owner');
  assert.equal(r.status, 200);
  owner = r.data;
  hearth = (await call('/api/servers', { body: { name: 'Cabin' }, token: owner.token })).data;
  const turned = await reg('stranger');
  assert.equal(turned.status, 403);
  assert.match(turned.data.error, /invite to a hearth/);
});

test("a member's one-use invite signs one person up, straight into the hearth", async () => {
  const member = (await reg('member', { inviteCode: hearth.inviteCode })).data;
  const code = (await call(`/api/servers/${hearth.id}/invites`, { body: { maxUses: 1 }, token: member.token })).data.code;
  const ana = await reg('ana', { inviteCode: code });
  assert.equal(ana.status, 200);
  assert.equal(ana.data.joinedServerId, hearth.id);
  assert.deepEqual(await hearths(ana.data.token), ['Cabin']);
  const left = (await call(`/api/servers/${hearth.id}/invites`, { token: owner.token })).data as any[];
  assert.equal(left.some((i) => i.code === code), false); // used up, so no longer listed
  // Used up: the next person hears why, and no account is made.
  const bo = await reg('bo', { inviteCode: code });
  assert.equal(bo.status, 410);
  assert.match(bo.data.error, /used up/);
  assert.equal(db.prepare("SELECT 1 FROM users WHERE username = 'bo'").get(), undefined);
});

test("the hearth's own code works, also pasted as a whole link", async () => {
  const cy = await reg('cy', { inviteCode: `https://peiskos.example/invite/${hearth.inviteCode}` });
  assert.equal(cy.status, 200);
  assert.deepEqual(await hearths(cy.data.token), ['Cabin']);
});

test('older apps: an invite link pasted in their registration code box counts', async () => {
  const gil = await reg('gil', { registrationCode: ` https://peiskos.example/invite/${hearth.inviteCode} ` });
  assert.equal(gil.status, 200);
  assert.equal(gil.data.joinedServerId, hearth.id);
});

test('a dead invite falls back to a signup link', async () => {
  const link = (await call('/api/admin/signup-links', { body: { uses: 1 }, token: owner.token })).data.links[0].code;
  const di = await reg('di', { inviteCode: 'nope-not-a-code', signupLink: link });
  assert.equal(di.status, 200);
  assert.equal(di.data.joinedServerId, undefined);
  assert.deepEqual(await hearths(di.data.token), []);
});

test('with anyone allowed to sign up, an invite still puts them in the hearth', async () => {
  await call('/api/admin/settings', { method: 'PATCH', body: { signupMode: 'open' }, token: owner.token });
  const ed = await reg('ed', { inviteCode: hearth.inviteCode });
  assert.equal(ed.data.joinedServerId, hearth.id);
  // A dead invite doesn't stop an open signup.
  assert.equal((await reg('fay', { inviteCode: 'nope-not-a-code' })).status, 200);
  await call('/api/admin/settings', { method: 'PATCH', body: { signupMode: 'links' }, token: owner.token });
});

test('guessing invite codes to sign up is limited per address', async () => {
  const guess = () =>
    fetch(base + '/api/register', {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-forwarded-for': '192.0.2.44' },
      body: JSON.stringify({ username: `g${Math.random().toString(36).slice(2, 8)}`, password: 'password1', inviteCode: `guess${Math.random().toString(36).slice(2, 8)}` }),
    }).then((r) => r.status);
  for (let i = 0; i < 10; i++) assert.equal(await guess(), 404);
  assert.equal(await guess(), 429);
});
