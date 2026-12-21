import { test } from 'node:test';
import assert from 'node:assert/strict';
import { WebSocket } from 'ws';
import { openDb } from '../src/db.ts';
import { createApp } from '../src/app.ts';
import { namesList } from '../src/around.ts';
import { caller, listening } from './helpers.ts';

const db = openDb(':memory:');
const app = createApp({ db, publicDir: '/nonexistent' });
let base = '';
listening(app, (url) => (base = url));
const call = caller(() => base);
const reg = async (username: string) => (await call('/api/register', { body: { username, password: 'password1' } })).data;
const wait = (ms = 100) => new Promise((r) => setTimeout(r, ms));

async function socket(token: string) {
  const ws = new WebSocket(`${base.replace('http', 'ws')}/ws?token=${token}`);
  const events: any[] = [];
  ws.on('message', (raw) => events.push(JSON.parse(String(raw))));
  const next = async (pred: (e: any) => boolean) => {
    for (let i = 0; i < 100; i++) {
      const at = events.findIndex(pred);
      if (at >= 0) return events.splice(at, 1)[0];
      await wait(20);
    }
    throw new Error('timed out waiting for event');
  };
  await next((e) => e.type === 'ready');
  return { ws, events, next };
}

async function hearth(owner: any, ...others: any[]) {
  const h = (await call('/api/servers', { body: { name: 'Den' }, token: owner.token })).data;
  for (const p of others) await call('/api/join', { body: { inviteCode: h.inviteCode }, token: p.token });
  return h;
}
const aroundOf = async (id: number, token: string) => (await call('/api/servers', { token })).data.find((h: any) => h.id === id).around;

test('names read as a sentence', () => {
  assert.equal(namesList(['Ana']), 'Ana');
  assert.equal(namesList(['Ana', 'Ben']), 'Ana and Ben');
  assert.equal(namesList(['Ana', 'Ben', 'Cy']), 'Ana, Ben and Cy');
  assert.equal(namesList(['Ana', 'Ben', 'Cy', 'Di', 'Ed']), 'Ana, Ben and 3 others');
});

test('saying you are around shows to the hearth, and three people around alerts the rest once', async () => {
  const [ana, ben, cy, di, ed, out] = await Promise.all(['ana_a', 'ben_a', 'cy_a', 'di_a', 'ed_a', 'out_a'].map(reg));
  const h = await hearth(ana, ben, cy, di, ed);
  await call('/api/notify', { body: { serverId: h.id, level: 'mentions' }, token: ed.token });
  const say = (p: any, body: unknown = {}) => call(`/api/servers/${h.id}/around`, { method: 'PUT', body, token: p.token });

  assert.equal((await say(out)).status, 404, 'only people in the hearth');
  const anaWs = await socket(ana.token), benWs = await socket(ben.token), cyWs = await socket(cy.token);
  const diWs = await socket(di.token), edWs = await socket(ed.token);

  // Tonight ends when the person's clock says, within limits.
  const soon = await say(ana, { until: Date.now() + 60_000 });
  assert.equal(soon.status, 200);
  assert.deepEqual(soon.data.people.map((p: any) => p.id), [ana.user.id]);
  assert.ok(soon.data.people[0].until >= Date.now() + 29 * 60_000, 'at least half an hour');
  const far = await say(ana, { until: Date.now() + 99 * 3600_000 });
  assert.ok(far.data.people[0].until <= Date.now() + 20 * 3600_000, 'at most 20 hours');
  const pushed = await diWs.next((e) => e.type === 'around' && e.serverId === h.id && e.around.people.length === 1);
  assert.equal(pushed.around.alertAt, 3);
  assert.deepEqual((await aroundOf(h.id, di.token)).people.map((p: any) => p.id), [ana.user.id]);

  await say(ben);
  await wait();
  assert.ok(!diWs.events.some((e) => e.type === 'around_alert'), 'two is not enough');

  await say(cy);
  const alert = await diWs.next((e) => e.type === 'around_alert');
  assert.equal(alert.text, 'ana_a, ben_a and cy_a are around tonight in Den');
  const forAna = await anaWs.next((e) => e.type === 'around_alert');
  assert.equal(forAna.text, 'ben_a and cy_a are around tonight too in Den');
  await benWs.next((e) => e.type === 'around_alert');
  await wait();
  assert.ok(!cyWs.events.some((e) => e.type === 'around_alert'), 'whoever made it three saw it happen');
  assert.ok(!edWs.events.some((e) => e.type === 'around_alert'), 'a hearth set to only @mentions stays quiet');

  // A fourth, or someone leaving and coming back, doesn't alert again tonight.
  await call(`/api/servers/${h.id}/around`, { method: 'DELETE', token: cy.token });
  assert.deepEqual((await aroundOf(h.id, di.token)).people.map((p: any) => p.id), [ana.user.id, ben.user.id]);
  await say(cy);
  await say(di);
  await wait();
  assert.ok(![anaWs, benWs, diWs].some((s) => s.events.some((e) => e.type === 'around_alert')));

  // A night later it can alert again; ended nights drop off.
  db.prepare('UPDATE around_alerts SET sent_at = sent_at - 13 * 3600000').run();
  db.prepare('UPDATE around_tonight SET until_at = 1').run();
  assert.deepEqual((await aroundOf(h.id, di.token)).people, []);
  await say(ana); await say(ben); await say(cy);
  await diWs.next((e) => e.type === 'around_alert');
  for (const s of [anaWs, benWs, cyWs, diWs, edWs]) s.ws.close();
});

test('blocked people are left out of what you see', async () => {
  const [ann, bo, cat] = await Promise.all(['ann_b', 'bo_b', 'cat_b'].map(reg));
  const h = await hearth(ann, bo, cat);
  await call('/api/blocks', { body: { userId: bo.user.id }, token: ann.token });
  await call(`/api/servers/${h.id}/around`, { method: 'PUT', body: {}, token: bo.token });
  await call(`/api/servers/${h.id}/around`, { method: 'PUT', body: {}, token: cat.token });
  assert.deepEqual((await aroundOf(h.id, ann.token)).people.map((p: any) => p.id), [cat.user.id]);
  assert.deepEqual((await aroundOf(h.id, bo.token)).people.map((p: any) => p.id), [bo.user.id, cat.user.id]);
});
