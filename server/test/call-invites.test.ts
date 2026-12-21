import { test } from 'node:test';
import assert from 'node:assert/strict';
import { WebSocket } from 'ws';
import { openDb } from '../src/db.ts';
import { createApp } from '../src/app.ts';
import { caller, listening } from './helpers.ts';

const voice = { apiKey: 'devkey', apiSecret: 'a-secret-that-is-at-least-32-characters-long' };
const app = createApp({ db: openDb(':memory:'), publicDir: '/nonexistent', voice });
let base = '';
listening(app, (url) => (base = url));
const call = caller(() => base);

function listen(token: string) {
  const ws = new WebSocket(base.replace('http', 'ws') + '/ws?token=' + token);
  const events: any[] = [];
  ws.on('message', (d) => events.push(JSON.parse(String(d))));
  const ready = new Promise<void>((r) => ws.once('message', () => r()));
  return { ws, events, ready };
}
const tick = () => new Promise((r) => setTimeout(r, 150));
const reg = async (username: string) => (await call('/api/register', { body: { username, password: 'password1' } })).data;
const befriend = async (a: any, b: any) => {
  await call('/api/friends', { body: { username: b.user.username }, token: a.token });
  await call(`/api/friends/${a.user.id}/accept`, { body: {}, token: b.token });
};

test('inviting people to a fire through direct messages', async (t) => {
  const max = await reg('max');
  const sam = await reg('sam');
  const ola = await reg('ola'); // a friend, not in the hearth
  const eve = await reg('eve'); // a stranger
  const hearth = (await call('/api/servers', { body: { name: 'Den' }, token: max.token })).data;
  await call('/api/join', { body: { inviteCode: hearth.inviteCode }, token: sam.token });
  await befriend(max, ola);
  const fire = hearth.channels.find((c: any) => c.kind === 'voice');
  const invite = (body: unknown, token = max.token) => call(`/api/fires/${fire.id}/invite`, { body, token });

  // Only from inside the call.
  assert.equal((await invite({ userIds: [sam.user.id] })).status, 403);
  const maxWs = listen(max.token);
  const samWs = listen(sam.token);
  const olaWs = listen(ola.token);
  t.after(() => { for (const s of [maxWs, samWs, olaWs]) s.ws.close(); });
  await Promise.all([maxWs.ready, samWs.ready, olaWs.ready]);
  maxWs.ws.send(JSON.stringify({ type: 'voice_join', channelId: fire.id }));
  await tick();

  assert.equal((await invite({ userIds: [] })).status, 400);
  // Not someone you can't message.
  assert.equal((await invite({ userIds: [eve.user.id] })).status, 403);

  // Someone in the hearth: a message in your conversation with them, and their app rings.
  assert.deepEqual((await invite({ userIds: [sam.user.id] })).data, { invited: 1 });
  await tick();
  const ring = samWs.events.find((e) => e.type === 'ring');
  assert.equal(ring.channelId, fire.id);
  assert.equal(ring.fire, fire.name);
  assert.equal(ring.code, null);
  const dms = (await call('/api/dms', { token: sam.token })).data;
  assert.equal(dms.length, 1);
  const room = dms[0].channels.find((c: any) => c.kind === 'text').id;
  const [msg] = (await call(`/api/channels/${room}/messages`, { token: sam.token })).data;
  assert.equal(msg.content, `Join me at ${fire.name} in Den.`);
  assert.deepEqual(msg.callInvite, { serverId: hearth.id, voiceChannelId: fire.id, fire: fire.name, hearth: 'Den', code: null });

  // Asking again while it still rings does nothing.
  assert.deepEqual((await invite({ userIds: [sam.user.id] })).data, { invited: 0 });

  // Saying no tells whoever invited you; nobody else can send that.
  assert.equal((await call(`/api/fires/${fire.id}/invite/decline`, { body: {}, token: eve.token })).status, 200);
  await call(`/api/fires/${fire.id}/invite/decline`, { body: {}, token: sam.token });
  await tick();
  assert.deepEqual(maxWs.events.filter((e) => e.type === 'ring_declined').map((e) => e.userId), [sam.user.id]);

  // A friend outside the hearth gets a one-time invite to it with the message.
  await invite({ userIds: [ola.user.id] });
  await tick();
  const olaRing = olaWs.events.find((e) => e.type === 'ring');
  assert.ok(olaRing.code);
  const olaDm = (await call('/api/dms', { token: ola.token })).data[0];
  const [olaMsg] = (await call(`/api/channels/${olaDm.channels[0].id}/messages`, { token: ola.token })).data;
  assert.equal(olaMsg.callInvite.code, olaRing.code);
  assert.equal((await call('/api/join', { body: { inviteCode: olaRing.code }, token: ola.token })).data.id, hearth.id);
  // Used up after that.
  assert.equal((await call('/api/join', { body: { inviteCode: olaRing.code }, token: eve.token })).status, 410);

  // A private fire isn't opened up to people outside the hearth.
  const after = (await call(`/api/servers/${hearth.id}/channels`, { body: { name: 'Back room', kind: 'voice', private: true }, token: max.token })).data;
  const secret = after.channels.find((c: any) => c.name === 'Back room');
  const zed = await reg('zed');
  await befriend(max, zed);
  maxWs.ws.send(JSON.stringify({ type: 'voice_join', channelId: secret.id }));
  await tick();
  const r = await call(`/api/fires/${secret.id}/invite`, { body: { userIds: [zed.user.id] }, token: max.token });
  assert.equal(r.status, 403);
  assert.match(r.data.error, /private/);

});

test('inviting someone to a group call adds them to the group', async (t) => {
  const ann = await reg('ann');
  const bob = await reg('bob');
  const cy = await reg('cy');
  const dee = await reg('dee');
  for (const p of [bob, cy, dee]) await befriend(ann, p);
  const one = (await call('/api/dms', { body: { userId: bob.user.id }, token: ann.token })).data;
  const group = (await call('/api/dms', { body: { userIds: [bob.user.id, cy.user.id] }, token: ann.token })).data;
  const annWs = listen(ann.token);
  const deeWs = listen(dee.token);
  t.after(() => { for (const s of [annWs, deeWs]) s.ws.close(); });
  await Promise.all([annWs.ready, deeWs.ready]);

  // One-to-one calls stay one-to-one.
  const oneCall = (await call(`/api/dms/${one.id}/call`, { body: {}, token: ann.token })).data.channelId;
  annWs.ws.send(JSON.stringify({ type: 'voice_join', channelId: oneCall }));
  await tick();
  assert.equal((await call(`/api/fires/${oneCall}/invite`, { body: { userIds: [dee.user.id] }, token: ann.token })).status, 400);

  const groupCall = (await call(`/api/dms/${group.id}/call`, { body: {}, token: ann.token })).data.channelId;
  annWs.ws.send(JSON.stringify({ type: 'voice_join', channelId: groupCall }));
  await tick();
  assert.deepEqual((await call(`/api/fires/${groupCall}/invite`, { body: { userIds: [dee.user.id] }, token: ann.token })).data, { invited: 1 });
  await tick();
  assert.ok(deeWs.events.some((e) => e.type === 'ring' && e.channelId === groupCall));
  const dees = (await call('/api/dms', { token: dee.token })).data;
  assert.deepEqual(dees.map((s: any) => s.id), [group.id]);

});
