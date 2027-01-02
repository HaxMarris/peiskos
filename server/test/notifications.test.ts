import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createECDH, createDecipheriv, createHmac, randomBytes } from 'node:crypto';
import type { AddressInfo } from 'node:net';
import { createServer as createNetServer } from 'node:net';
import { createServer, type Server } from 'node:http';
import { WebSocket } from 'ws';
import { openDb } from '../src/db.ts';
import { createApp } from '../src/app.ts';

// A stand-in push service: it keeps what it's sent, decrypted with the device's own keys.
type Device = { endpoint: string; ecdh: ReturnType<typeof createECDH>; pub: Buffer; auth: Buffer };
const pushes: { path: string; authorization: string; ttl: string; message: any }[] = [];
const devices = new Map<string, Device>();
let pushStatus = 201;
const hkdf = (salt: Buffer, ikm: Buffer, info: string | Buffer, n: number) => {
  const prk = createHmac('sha256', salt).update(ikm).digest();
  return createHmac('sha256', prk).update(Buffer.concat([Buffer.from(info), Buffer.from([1])])).digest().subarray(0, n);
};
const fakePush = createServer((req, res) => {
  const chunks: Buffer[] = [];
  req.on('data', (c) => chunks.push(c));
  req.on('end', () => {
    const body = Buffer.concat(chunks);
    const d = devices.get(req.url!)!;
    const salt = body.subarray(0, 16), idlen = body[20], from = body.subarray(21, 21 + idlen), ct = body.subarray(21 + idlen);
    const ikm = hkdf(d.auth, d.ecdh.computeSecret(from), Buffer.concat([Buffer.from('WebPush: info\0'), d.pub, from]), 32);
    const dec = createDecipheriv('aes-128-gcm', hkdf(salt, ikm, 'Content-Encoding: aes128gcm\0', 16), hkdf(salt, ikm, 'Content-Encoding: nonce\0', 12));
    dec.setAuthTag(ct.subarray(ct.length - 16));
    const plain = Buffer.concat([dec.update(ct.subarray(0, ct.length - 16)), dec.final()]);
    pushes.push({ path: req.url!, authorization: String(req.headers.authorization), ttl: String(req.headers.ttl), message: JSON.parse(plain.subarray(0, plain.length - 1).toString()) });
    res.writeHead(pushStatus).end();
  });
});

// A stand-in mail server that keeps every message.
const mails: string[] = [];
const fakeSmtp = createNetServer((sock) => {
  let data = false, buf = '';
  sock.write('220 test\r\n');
  sock.on('data', (d) => {
    buf += d.toString();
    let i: number;
    while ((i = buf.indexOf('\r\n')) >= 0) {
      const line = buf.slice(0, i);
      buf = buf.slice(i + 2);
      if (data) {
        if (line === '.') { data = false; sock.write('250 queued\r\n'); } else mails[mails.length - 1] += line + '\n';
      } else if (/^EHLO/.test(line)) sock.write('250-test\r\n250 SIZE 1000000\r\n');
      else if (line === 'DATA') { data = true; mails.push(''); sock.write('354 go\r\n'); }
      else if (line === 'QUIT') { sock.write('221 bye\r\n'); sock.end(); }
      else sock.write('250 ok\r\n');
    }
  });
});
// The headers, and each part's text (a plain email has one part; one with HTML has two).
const mailText = (raw: string) => {
  const head = raw.split('\n\n')[0];
  const part = (type: string) => {
    const m = new RegExp(`Content-Type: ${type};[^\\n]*\\n(?:[^\\n]+\\n)*\\n([A-Za-z0-9+/=\\n]+)`).exec(raw);
    return m ? Buffer.from(m[1].replace(/\s/g, ''), 'base64').toString() : '';
  };
  return { head, subject: /Subject: (.*)/.exec(head)![1], text: part('text/plain'), html: part('text/html') };
};

let app: ReturnType<typeof createApp>;
const db = openDb(':memory:');
let base = '';
let pushHost = '';

before(async () => {
  await new Promise<void>((r) => fakePush.listen(0, r));
  await new Promise<void>((r) => fakeSmtp.listen(0, r));
  pushHost = `localhost:${(fakePush.address() as AddressInfo).port}`;
  app = createApp({
    db,
    publicDir: '/nonexistent',
    pushHosts: [pushHost],
    mail: { url: `smtp://localhost:${(fakeSmtp.address() as AddressInfo).port}`, from: 'Burrow <burrow@example.com>' },
    publicUrl: 'https://burrow.example.com',
  });
  await new Promise<void>((r) => app.listen(0, r));
  base = `http://localhost:${(app.address() as AddressInfo).port}`;
});
after(() => {
  fakePush.close();
  fakeSmtp.close();
  app.closeAllConnections();
  app.close();
});

async function call(path: string, opts: { method?: string; body?: unknown; token?: string; headers?: Record<string, string> } = {}) {
  const res = await fetch(base + path, {
    method: opts.method ?? (opts.body ? 'POST' : 'GET'),
    headers: { 'content-type': 'application/json', ...(opts.token ? { authorization: `Bearer ${opts.token}` } : {}), ...opts.headers },
    body: opts.body ? JSON.stringify(opts.body) : undefined,
  });
  return { status: res.status, data: (await res.json()) as any };
}

async function socket(token: string) {
  const ws = new WebSocket(`${base.replace('http', 'ws')}/ws?token=${token}`);
  const events: any[] = [];
  ws.on('message', (raw) => events.push(JSON.parse(String(raw))));
  const next = async (pred: (e: any) => boolean) => {
    for (let i = 0; i < 100; i++) {
      const i2 = events.findIndex(pred);
      if (i2 >= 0) return events.splice(i2, 1)[0];
      await new Promise((r) => setTimeout(r, 20));
    }
    throw new Error('timed out waiting for event');
  };
  const send = (msg: unknown) => ws.send(JSON.stringify(msg));
  await next((e) => e.type === 'ready');
  return { ws, events, next, send };
}
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

let n = 0;
async function people(...names: string[]) {
  const out: any[] = [];
  for (const name of names) out.push((await call('/api/register', { body: { username: `${name}${++n}`, password: 'password1', email: `${name}${n}@example.com` } })).data);
  return out;
}
async function burrow(host: any, ...others: any[]) {
  const server = (await call('/api/servers', { body: { name: 'Den' }, token: host.token })).data;
  for (const o of others) await call('/api/join', { body: { inviteCode: server.inviteCode }, token: o.token });
  return { id: server.id, room: server.channels.find((c: any) => c.kind === 'text').id };
}
const say = (token: string, channelId: number, content: string, extra = {}) =>
  call(`/api/channels/${channelId}/messages`, { body: { content, ...extra }, token });
const mentionCount = async (token: string, serverId: number, room: number) =>
  (await call('/api/servers', { token })).data.find((s: any) => s.id === serverId).channels.find((c: any) => c.id === room).mentions;

async function subscribe(token: string) {
  const ecdh = createECDH('prime256v1');
  const pub = ecdh.generateKeys();
  const auth = randomBytes(16);
  const path = `/device-${randomBytes(4).toString('hex')}`;
  devices.set(path, { endpoint: path, ecdh, pub, auth });
  const r = await call('/api/push', { body: { endpoint: `http://${pushHost}${path}`, keys: { p256dh: pub.toString('base64url'), auth: auth.toString('base64url') } }, token });
  assert.equal(r.status, 200);
  return path;
}

test('@everyone, @here and @Role ping people only when the author may', async () => {
  const [host, bob, carol] = await people('host', 'bob', 'carol');
  const b = await burrow(host, bob, carol);
  // Bob has no permission to ping everyone: his @everyone is just text.
  const plain = (await say(bob.token, b.room, '@everyone hello')).data;
  assert.equal(plain.pings, null);
  assert.equal(await mentionCount(carol.token, b.id, b.room), 0);
  // The host can.
  const loud = (await say(host.token, b.room, '@everyone game night!')).data;
  assert.deepEqual(loud.pings, { everyone: 1 });
  assert.equal(await mentionCount(carol.token, b.id, b.room), 1);
  assert.equal(await mentionCount(bob.token, b.id, b.room), 1);
  // A role ping reaches the people in that role only.
  let s = (await call(`/api/servers/${b.id}/roles`, { body: { name: 'Raid Team', color: '#aa3333' }, token: host.token })).data;
  const raid = s.roles.find((r: any) => r.name === 'Raid Team').id;
  await call(`/api/servers/${b.id}/members/${carol.user.id}/roles`, { body: { roleIds: [raid] }, token: host.token });
  const role = (await say(host.token, b.room, 'hey @raid team, tonight')).data;
  assert.deepEqual(role.pings, { roles: [raid] });
  assert.equal(await mentionCount(carol.token, b.id, b.room), 2);
  assert.equal(await mentionCount(bob.token, b.id, b.room), 1);
  // @here is for people who are online right now.
  const carolWs = await socket(carol.token);
  await say(host.token, b.room, '@here quick question');
  assert.equal(await mentionCount(carol.token, b.id, b.room), 3);
  assert.equal(await mentionCount(bob.token, b.id, b.room), 1);
  carolWs.ws.close();
  // The Moderator role new burrows start with may ping everyone.
  s = (await call('/api/servers', { token: host.token })).data.find((x: any) => x.id === b.id);
  assert.match(s.roles.find((r: any) => r.name === 'Moderator').perms.join(','), /everyone/);
});

test('the mentions inbox lists what was for you, newest first, and can be cleared', async () => {
  const [host, bob] = await people('host', 'bob');
  const b = await burrow(host, bob);
  const first = (await say(host.token, b.room, `hi @${bob.user.username}`)).data;
  const mine = (await say(bob.token, b.room, 'my own words')).data;
  const reply = (await say(host.token, b.room, 'answering you', { replyTo: mine.id })).data;
  await say(host.token, b.room, 'nothing for bob here');
  let inbox = (await call('/api/mentions', { token: bob.token })).data;
  assert.deepEqual(inbox.messages.map((m: any) => m.id), [reply.id, first.id]);
  assert.equal(inbox.messages[0].place.channelName, 'general');
  assert.equal(inbox.messages[0].unread, true);
  assert.equal(inbox.more, false);
  await call(`/api/channels/${b.room}/read`, { body: { lastReadId: reply.id }, token: bob.token });
  inbox = (await call('/api/mentions', { token: bob.token })).data;
  assert.equal(inbox.messages[0].unread, false);
  await call(`/api/mentions/${first.id}`, { method: 'DELETE', token: bob.token });
  inbox = (await call('/api/mentions', { token: bob.token })).data;
  assert.deepEqual(inbox.messages.map((m: any) => m.id), [reply.id]);
  // Editing a name in counts for the inbox too.
  const edited = (await say(host.token, b.room, 'later')).data;
  await call(`/api/messages/${edited.id}`, { method: 'PATCH', body: { content: `later @${bob.user.username}` }, token: host.token });
  inbox = (await call('/api/mentions', { token: bob.token })).data;
  assert.equal(inbox.messages[0].id, edited.id);
});

test('away, do not disturb, custom status and what you are playing reach everyone in your burrows', async () => {
  const [ann, bob] = await people('ann', 'bob');
  const b = await burrow(ann, bob);
  const bobWs = await socket(bob.token);
  const annWs = await socket(ann.token);
  await bobWs.next((e) => e.type === 'presence' && e.userId === ann.user.id && e.status === 'online');
  await call('/api/me', { method: 'PATCH', body: { status: 'dnd' }, token: ann.token });
  await bobWs.next((e) => e.type === 'presence' && e.userId === ann.user.id && e.status === 'dnd');
  await call('/api/me', { method: 'PATCH', body: { status: 'online', customStatus: { text: 'Playing Valheim', emoji: '⚔️', until: Date.now() + 300 } }, token: ann.token });
  const custom = await bobWs.next((e) => e.type === 'presence' && e.userId === ann.user.id && e.custom?.text === 'Playing Valheim');
  assert.equal(custom.custom.emoji, '⚔️');
  // It runs out by itself.
  await bobWs.next((e) => e.type === 'presence' && e.userId === ann.user.id && e.custom === null);
  // Idle on every device means away.
  annWs.send({ type: 'idle', idle: true });
  await bobWs.next((e) => e.type === 'presence' && e.userId === ann.user.id && e.status === 'away');
  annWs.send({ type: 'idle', idle: false });
  await bobWs.next((e) => e.type === 'presence' && e.userId === ann.user.id && e.status === 'online');
  annWs.send({ type: 'activity', name: '  Deep   Rock Galactic ' });
  const playing = await bobWs.next((e) => e.type === 'presence' && e.userId === ann.user.id && e.activity);
  assert.equal(playing.activity.name, 'Deep Rock Galactic');
  // The burrow's member list carries it all.
  const s = (await call('/api/servers', { token: bob.token })).data.find((x: any) => x.id === b.id);
  const annThere = s.members.find((m: any) => m.id === ann.user.id);
  assert.equal(annThere.status, 'online');
  assert.equal(annThere.activity.name, 'Deep Rock Galactic');
  // Leaving clears what you were playing.
  annWs.ws.close();
  const gone = await bobWs.next((e) => e.type === 'presence' && e.userId === ann.user.id && e.status === 'offline');
  assert.equal(gone.activity, null);
  const me = (await call('/api/me', { token: ann.token })).data;
  assert.equal(me.status, 'online');
  assert.equal((await call('/api/me', { method: 'PATCH', body: { status: 'invisible' }, token: ann.token })).status, 400);
  bobWs.ws.close();
});

test('push alerts go to people who are away, encrypted, and respect mute, do not disturb and quiet hours', async () => {
  const [ann, bob] = await people('ann', 'bob');
  const b = await burrow(ann, bob);
  const device = await subscribe(bob.token);
  // Only real push services are allowed.
  const bad = await call('/api/push', { body: { endpoint: 'https://example.com/x', keys: { p256dh: randomBytes(65).toString('base64url'), auth: randomBytes(16).toString('base64url') } }, token: bob.token });
  assert.equal(bad.status, 400);

  // Bob's app is closed: a mention reaches his phone.
  pushes.length = 0;
  await say(ann.token, b.room, `@${bob.user.username} you there?`);
  await wait(150);
  assert.equal(pushes.length, 1);
  assert.equal(pushes[0].path, device);
  assert.match(pushes[0].authorization, /^vapid t=[\w-]+\.[\w-]+\.[\w-]+, k=[\w-]{87}$/);
  assert.match(pushes[0].message.title, /^ann\d+ in #general \(Den\)$/);
  assert.equal(pushes[0].message.body, `@${bob.user.username} you there?`);
  assert.equal(pushes[0].message.silent, false);
  assert.equal(pushes[0].message.badge, 1);
  // Ordinary messages do too, unless he set the room to only @mentions.
  pushes.length = 0;
  await say(ann.token, b.room, 'just chatting');
  await wait(150);
  assert.equal(pushes.length, 1);
  assert.equal(pushes[0].message.body, 'just chatting');
  await call('/api/notify', { body: { serverId: b.id, channelId: b.room, level: 'mentions', mutedUntil: null }, token: bob.token });
  pushes.length = 0;
  await say(ann.token, b.room, 'still chatting');
  await wait(100);
  assert.equal(pushes.length, 0);

  // With the app open he sees it there; once that device goes idle, the push comes back.
  const bobWs = await socket(bob.token);
  await say(ann.token, b.room, `@${bob.user.username} again`);
  await wait(100);
  assert.equal(pushes.length, 0);
  bobWs.send({ type: 'idle', idle: true });
  await wait(50);
  await say(ann.token, b.room, `@${bob.user.username} and again`);
  await wait(150);
  assert.equal(pushes.length, 1);
  bobWs.ws.close();
  await wait(50);

  // Do not disturb: nothing.
  pushes.length = 0;
  await call('/api/me', { method: 'PATCH', body: { status: 'dnd' }, token: bob.token });
  await say(ann.token, b.room, `@${bob.user.username} hello?`);
  await wait(100);
  assert.equal(pushes.length, 0);
  await call('/api/me', { method: 'PATCH', body: { status: 'online' }, token: bob.token });

  // A muted room: nothing either.
  await call('/api/notify', { body: { serverId: b.id, channelId: b.room, level: null, mutedUntil: -1 }, token: bob.token });
  await say(ann.token, b.room, `@${bob.user.username} muted?`);
  await wait(100);
  assert.equal(pushes.length, 0);
  await call('/api/notify', { body: { serverId: b.id, channelId: b.room, level: 'all', mutedUntil: null }, token: bob.token });
  // "All messages" means every message.
  await say(ann.token, b.room, 'everything now');
  await wait(150);
  assert.equal(pushes.length, 1);

  // Quiet hours (all day here) make it silent.
  pushes.length = 0;
  const bad2 = await call('/api/me', { method: 'PATCH', body: { quietHours: { start: 0, end: 1439, timeZone: 'Mars/Olympus' } }, token: bob.token });
  assert.equal(bad2.status, 400);
  const me = (await call('/api/me', { method: 'PATCH', body: { quietHours: { start: 0, end: 1439, timeZone: 'UTC' } }, token: bob.token })).data;
  assert.deepEqual(me.quietHours, { start: 0, end: 1439, timeZone: 'UTC' });
  await say(ann.token, b.room, 'quiet please');
  await wait(150);
  assert.equal(pushes.length, 1);
  assert.equal(pushes[0].message.silent, true);

  // A device the push service no longer knows is forgotten.
  pushStatus = 410;
  await say(ann.token, b.room, 'is this phone still there');
  await wait(150);
  pushStatus = 201;
  pushes.length = 0;
  await say(ann.token, b.room, 'and now');
  await wait(150);
  assert.equal(pushes.length, 0);
});

test('a direct message pushes to the other person', async () => {
  const [ann, bob] = await people('ann', 'bob');
  await burrow(ann, bob);
  const dm = (await call('/api/dms', { body: { userId: bob.user.id }, token: ann.token })).data;
  await subscribe(bob.token);
  pushes.length = 0;
  await say(ann.token, dm.channels[0].id, 'psst');
  await wait(150);
  assert.equal(pushes.length, 1);
  assert.match(pushes[0].message.title, /^ann\d+$/);
  assert.equal(pushes[0].message.badge, 1);
});

test('alerts without message text say only "New message"', async () => {
  const [ann, bob] = await people('ann', 'bob');
  await burrow(ann, bob);
  const dm = (await call('/api/dms', { body: { userId: bob.user.id }, token: ann.token })).data;
  await subscribe(bob.token);
  assert.equal((await call('/api/me', { token: bob.token })).data.alertText, true);
  assert.equal((await call('/api/me', { method: 'PATCH', body: { alertText: 'no' }, token: bob.token })).status, 400);
  const me = (await call('/api/me', { method: 'PATCH', body: { alertText: false }, token: bob.token })).data;
  assert.equal(me.alertText, false);
  pushes.length = 0;
  await say(ann.token, dm.channels[0].id, 'the secret plan');
  await wait(150);
  assert.equal(pushes.length, 1);
  assert.equal(pushes[0].message.title, 'Peiskos');
  assert.equal(pushes[0].message.body, 'New message');
  assert.equal(pushes[0].message.private, undefined);
  assert.equal(pushes[0].message.badge, 1);
  // Back on, the words come back.
  await call('/api/me', { method: 'PATCH', body: { alertText: true }, token: bob.token });
  pushes.length = 0;
  await say(ann.token, dm.channels[0].id, 'the plan, again');
  await wait(150);
  assert.equal(pushes[0].message.body, 'the plan, again');
});

test('email: required at signup, and it counts right away', async () => {
  const name = `zed${++n}`;
  assert.equal((await call('/api/register', { body: { username: name, password: 'password1' } })).status, 400);
  assert.equal((await call('/api/register', { body: { username: name, password: 'password1', email: 'not an email' } })).status, 400);
  mails.length = 0;
  const zed = (await call('/api/register', { body: { username: name, password: 'password1', email: ' zed@example.com ' } })).data;
  const me = (await call('/api/me', { token: zed.token })).data;
  assert.equal(me.email, 'zed@example.com');
  assert.equal(me.emailVerified, true);
  assert.equal(mails.length, 0); // nothing to confirm
  // So "Forgot your password?" works straight away.
  assert.equal((await call('/api/password/forgot', { body: { username: name } })).status, 200);
  for (let i = 0; i < 40 && !mails.length; i++) await wait(50);
  assert.equal(mails.length, 1);
  assert.match(mails[0], /zed@example\.com/);
});

test('email: confirm an address with a code, then reset a forgotten password with it', async () => {
  const [bob, eve] = await people('bob', 'eve');
  // Adding, changing or removing it takes the password, so a borrowed login can't take the account over.
  assert.equal((await call('/api/me/email', { method: 'DELETE', token: eve.token })).status, 403);
  assert.equal((await call('/api/me/email', { method: 'DELETE', body: { password: 'wrong-one' }, token: eve.token })).status, 403);
  await call('/api/me/email', { method: 'DELETE', body: { password: 'password1' }, token: eve.token }); // like an account from before email was asked for
  assert.equal((await call('/api/me/email', { body: { email: 'thief@example.com' }, token: bob.token })).status, 403);
  const changedNotice = () => mails.some((m) => /Subject: Your Peiskos email was changed/.test(m));
  for (let i = 0; i < 40 && !changedNotice(); i++) await wait(50);
  await wait(100);
  mails.length = 0;
  let me = (await call('/api/me/email', { body: { email: 'bob@example.com', password: 'password1' }, token: bob.token })).data;
  assert.equal(me.email, 'bob@example.com');
  assert.equal(me.emailVerified, false);
  // The code goes to the new address, and the old one hears that it no longer resets the password.
  for (let i = 0; i < 40 && !changedNotice(); i++) await wait(50);
  await wait(100);
  assert.equal(mails.length, 2);
  const codeMail = mails.find((m) => /code: \d{6}/.test(mailText(m).subject))!;
  assert.match(codeMail, /bob@example\.com/);
  assert.match(mails.find((m) => m !== codeMail)!, /was changed/);
  const code = /code: (\d{6})/.exec(mailText(codeMail).subject)![1];
  assert.equal((await call('/api/me/email/verify', { body: { code: code === '000000' ? '111111' : '000000' }, token: bob.token })).status, 400);
  me = (await call('/api/me/email/verify', { body: { code }, token: bob.token })).data;
  assert.equal(me.emailVerified, true);
  assert.equal((await call('/api/me/email', { body: { email: 'not an email', password: 'password1' }, token: bob.token })).status, 400);

  // No confirmed email, or no such person: the same answer, and no email.
  mails.length = 0;
  assert.deepEqual((await call('/api/password/forgot', { body: { username: eve.user.username } })).data, { ok: true, minutes: 30 });
  assert.deepEqual((await call('/api/password/forgot', { body: { username: 'nobody-here' } })).data, { ok: true, minutes: 30 });
  assert.equal(mails.length, 0);

  // Bob forgot his: a code arrives, and a wrong one doesn't work.
  assert.equal((await call('/api/password/forgot', { body: { username: bob.user.username } })).status, 200);
  // The answer doesn't wait for the email (so its timing gives nothing away); it follows shortly.
  for (let i = 0; i < 40 && !mails.length; i++) await wait(50);
  assert.equal(mails.length, 1);
  const mail = mailText(mails[0]);
  const reset = /code: (\d{6})/.exec(mail.subject)![1];
  assert.match(mail.text, /https:\/\/burrow\.example\.com/);
  assert.ok(mail.text.includes(reset), 'the plain copy has the code too');
  assert.match(mail.head, /multipart\/alternative/);
  assert.ok(mail.html.includes(`>${reset}</div>`), 'the HTML shows the code');
  assert.match(mail.html, /href="https:\/\/burrow\.example\.com"/);
  const wrong = reset === '000000' ? '111111' : '000000';
  assert.equal((await call('/api/password/reset', { body: { username: bob.user.username, code: wrong, newPassword: 'new-password' } })).status, 400);
  assert.equal((await call('/api/password/reset', { body: { username: bob.user.username, code: reset, newPassword: 'short' } })).status, 400);
  const done = await call('/api/password/reset', { body: { username: bob.user.username, code: reset, newPassword: 'new-password' } });
  assert.equal(done.status, 200);
  assert.ok(done.data.token);
  // Signed out everywhere else, the code is used up, and the new password works.
  assert.equal((await call('/api/me', { token: bob.token })).status, 401);
  assert.equal((await call('/api/password/reset', { body: { username: bob.user.username, code: reset, newPassword: 'another-one' } })).status, 400);
  assert.equal((await call('/api/login', { body: { username: bob.user.username, password: 'password1' } })).status, 401);
  assert.equal((await call('/api/login', { body: { username: bob.user.username, password: 'new-password' } })).status, 200);

  // Five wrong guesses and the code stops working.
  const before = mails.length;
  await call('/api/password/forgot', { body: { username: bob.user.username } });
  for (let i = 0; i < 40 && mails.length === before; i++) await wait(50);
  const next = /code: (\d{6})/.exec(mailText(mails.at(-1)!).subject)![1];
  const bad = next === '000000' ? '111111' : '000000';
  for (let i = 0; i < 5; i++) await call('/api/password/reset', { body: { username: bob.user.username, code: bad, newPassword: 'whatever-1' } });
  assert.equal((await call('/api/password/reset', { body: { username: bob.user.username, code: next, newPassword: 'whatever-1' } })).status, 400);

  // Changing the password in the account ends a code that hasn't been used.
  const sent = mails.length;
  assert.equal((await call('/api/password/forgot', { body: { username: bob.user.username } })).status, 200);
  for (let i = 0; i < 40 && mails.length === sent; i++) await wait(50);
  assert.equal(mails.length, sent + 1);
  const unused = /code: (\d{6})/.exec(mailText(mails.at(-1)!).subject)![1];
  const bobToken = (await call('/api/login', { body: { username: bob.user.username, password: 'new-password' } })).data.token;
  assert.equal((await call('/api/me/password', { body: { currentPassword: 'new-password', newPassword: 'newer-password' }, token: bobToken })).status, 200);
  assert.equal((await call('/api/password/reset', { body: { username: bob.user.username, code: unused, newPassword: 'whatever-1' } })).status, 400);
});

test("strangers asking for someone's reset codes can't use up that person's own asks", async () => {
  const [kai] = await people('kai');
  const forgot = (ip: string) => call('/api/password/forgot', { body: { username: kai.user.username }, headers: { 'x-forwarded-for': ip } });
  // Kai has a login from home.
  await call('/api/login', { body: { username: kai.user.username, password: 'password1' }, headers: { 'x-forwarded-for': '203.0.113.60' } });
  for (let i = 0; i < 3; i++) assert.equal((await forgot('198.18.5.1')).status, 200);
  assert.equal((await forgot('198.18.5.1')).status, 429);
  for (let i = 0; i < 3; i++) await forgot('198.18.5.2');
  for (let i = 0; i < 4; i++) await forgot(`198.18.5.${10 + i}`);
  // Ten from strangers in all: the next stranger waits, but Kai at home doesn't.
  assert.equal((await forgot('198.18.5.99')).status, 429);
  assert.equal((await forgot('203.0.113.60')).status, 200);
});

test("reset codes can't be guessed by asking for new ones from many addresses", async () => {
  const [kit] = await people('kit');
  const from = (n: number) => ({ 'x-forwarded-for': `203.0.113.${n}` });
  const guess = (n: number) => call('/api/password/reset', { body: { username: kit.user.username, code: '000000', newPassword: 'new-password' }, headers: from(n) });
  // Three codes, five wrong guesses each, from addresses Kit has never used.
  for (let n = 1; n <= 3; n++) {
    assert.equal((await call('/api/password/forgot', { body: { username: kit.user.username }, headers: from(n) })).status, 200);
    for (let i = 0; i < 5; i++) assert.equal((await guess(n)).status, 400);
  }
  // A fourth code from yet another address gets no more guesses for the account today...
  assert.equal((await call('/api/password/forgot', { body: { username: kit.user.username }, headers: from(4) })).status, 200);
  assert.equal((await guess(4)).status, 429);
  // ...but Kit, where they've logged in before, can still use theirs.
  assert.equal((await call('/api/password/reset', { body: { username: kit.user.username, code: '000000', newPassword: 'new-password' } })).status, 400);
});

test('event reminders go to the phones of people going who aren\'t looking at Peiskos', async () => {
  const [ann, bob, carol, dave, eve] = await people('ann', 'bob', 'carol', 'dave', 'eve');
  const b = await burrow(ann, bob, carol, dave, eve);
  const phone: Record<string, string> = {};
  for (const [name, p] of Object.entries({ ann, bob, carol, dave, eve })) phone[name] = await subscribe(p.token);
  const event = async (channelId: number | null = b.room) =>
    (await call(`/api/servers/${b.id}/events`, { body: { title: 'Game night', startsAt: Date.now() + 3600_000, channelId }, token: ann.token })).data.events.at(-1).id as number;
  const rsvp = (who: any, id: number, status: string) => call(`/api/events/${id}/rsvp`, { body: { status }, token: who.token });
  const remind = async (id: number, inMs = 10 * 60_000) => {
    pushes.length = 0;
    db.prepare('UPDATE events SET starts_at = ?, reminded = 0 WHERE id = ?').run(Date.now() + inMs, id);
    app.checkClock();
    await wait(150);
    return pushes.map((p) => Object.keys(phone).find((n) => phone[n] === p.path)).sort();
  };

  const first = await event();
  await rsvp(bob, first, 'maybe');
  await rsvp(carol, first, 'no');
  await rsvp(dave, first, 'going');
  // Dave has Peiskos open, so he hears in the app. Eve never answered.
  const daveWs = await socket(dave.token);
  assert.deepEqual(await remind(first), ['ann', 'bob']);
  await daveWs.next((e) => e.type === 'event_reminder');
  const { message, ttl } = pushes[0];
  assert.equal(message.title, 'Game night');
  assert.equal(message.body, 'Starts in 10 minutes in Den');
  assert.equal(message.channelId, b.room);
  assert.equal(message.silent, false);
  assert.equal(ttl, '900');
  // Once only.
  pushes.length = 0;
  app.checkClock();
  await wait(100);
  assert.equal(pushes.length, 0);

  // Left open but idle, it goes to his phone as well.
  daveWs.send({ type: 'idle', idle: true });
  await wait(50);
  assert.deepEqual(await remind(first), ['ann', 'bob', 'dave']);
  daveWs.ws.close();

  // No push for a muted hearth, one set to nothing, or do not disturb. Only @mentions still gets it.
  await call('/api/notify', { body: { serverId: b.id, channelId: 0, level: null, mutedUntil: -1 }, token: ann.token });
  await call('/api/me', { method: 'PATCH', body: { status: 'dnd' }, token: dave.token });
  await call('/api/notify', { body: { serverId: b.id, channelId: 0, level: 'mentions', mutedUntil: null }, token: bob.token });
  assert.deepEqual(await remind(first), ['bob']);
  await call('/api/notify', { body: { serverId: b.id, channelId: 0, level: 'none', mutedUntil: null }, token: bob.token });
  assert.deepEqual(await remind(first), []);

  // Names kept out of alerts, and quiet hours without a sound.
  await call('/api/notify', { body: { serverId: b.id, channelId: 0, level: null, mutedUntil: null }, token: bob.token });
  await call('/api/me', { method: 'PATCH', body: { alertText: false, quietHours: { start: 0, end: 1439, timeZone: 'UTC' } }, token: bob.token });
  assert.deepEqual(await remind(first, -1000), ['bob']);
  assert.deepEqual([pushes[0].message.title, pushes[0].message.body, pushes[0].message.silent], ['Peiskos', 'An event is starting soon', true]);

  // At a fire, a tap just opens Peiskos.
  const fire = Number(db.prepare("INSERT INTO channels (server_id, name, kind, created_at) VALUES (?, 'Campfire', 'voice', 0)").run(b.id).lastInsertRowid);
  const second = await event(fire);
  await rsvp(bob, second, 'going');
  await rsvp(eve, second, 'going');
  assert.deepEqual(await remind(second, 60_000), ['bob', 'eve']);
  const eves = pushes.find((p) => p.path === phone.eve)!.message;
  assert.equal(eves.body, 'Starts in 1 minute in Den');
  assert.equal(eves.channelId, undefined);
});
