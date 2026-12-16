import { test } from 'node:test';
import assert from 'node:assert/strict';
import { WebSocket } from 'ws';
import { openDb } from '../src/db.ts';
import { createApp } from '../src/app.ts';
import { holidaySeason } from '../src/gifts.ts';
import { caller, listening } from './helpers.ts';

let clock = Date.UTC(2026, 11, 20, 18);
const db = openDb(':memory:');
const app = createApp({ db, publicDir: '/nonexistent', gifts: { now: () => clock } });
let base = '';
listening(app, (url) => (base = url));
const call = caller(() => base);
const reg = async (username: string) => (await call('/api/register', { body: { username, password: 'password1' } })).data;

const giftsOf = async (id: number, token: string) => (await call('/api/servers', { token })).data.find((h: any) => h.id === id).gifts;

async function socket(token: string) {
  const ws = new WebSocket(`${base.replace('http', 'ws')}/ws?token=${token}`);
  const events: any[] = [];
  ws.on('message', (raw) => events.push(JSON.parse(String(raw))));
  const next = async (pred: (e: any) => boolean) => {
    for (let i = 0; i < 100; i++) {
      const at = events.findIndex(pred);
      if (at >= 0) return events.splice(at, 1)[0];
      await new Promise((r) => setTimeout(r, 20));
    }
    throw new Error('timed out waiting for event');
  };
  await next((e) => e.type === 'ready');
  return { ws, next };
}

test('the holiday season is December and New Year\'s Day, in any time zone', () => {
  assert.equal(holidaySeason(Date.UTC(2026, 10, 30, 9)), false);
  assert.equal(holidaySeason(Date.UTC(2026, 10, 30, 11)), true); // already December 1st in Kiribati
  assert.equal(holidaySeason(Date.UTC(2026, 11, 15)), true);
  assert.equal(holidaySeason(Date.UTC(2027, 0, 1, 23)), true);
  assert.equal(holidaySeason(Date.UTC(2027, 0, 2, 11)), true); // still New Year's Day in Hawaii's west
  assert.equal(holidaySeason(Date.UTC(2027, 0, 2, 13)), false);
  assert.equal(holidaySeason(Date.UTC(2027, 6, 4)), false);
});

test('a gift waits at their seat until they open it, and only they see what it is', async () => {
  const max = await reg('max_g'), sam = await reg('sam_g'), eve = await reg('eve_g'), out = await reg('out_g');
  const hearth = (await call('/api/servers', { body: { name: 'Den' }, token: max.token })).data;
  for (const p of [sam, eve]) await call('/api/join', { body: { inviteCode: hearth.inviteCode }, token: p.token });
  const samWs = await socket(sam.token);
  const maxWs = await socket(max.token);
  const give = (token: string, body: unknown) => call(`/api/servers/${hearth.id}/gifts`, { body, token });

  assert.equal((await give(max.token, { to: max.user.id, kind: 'cocoa' })).status, 400);
  assert.equal((await give(max.token, { to: out.user.id, kind: 'cocoa' })).status, 404);
  assert.equal((await give(max.token, { to: sam.user.id, kind: 'coal' })).status, 400);
  assert.equal((await give(max.token, { to: sam.user.id, kind: 'cocoa', note: 'x'.repeat(141) })).status, 400);
  assert.equal((await give(out.token, { to: sam.user.id, kind: 'cocoa' })).status, 404);

  const left = await give(max.token, { to: sam.user.id, kind: 'mittens', note: '  For the walk\n home  ' });
  assert.equal(left.status, 200);
  // One at a time to the same person.
  assert.equal((await give(max.token, { to: sam.user.id, kind: 'cocoa' })).status, 409);

  const forSam = (await samWs.next((e) => e.type === 'gifts' && e.serverId === hearth.id)).gifts;
  assert.deepEqual(forSam.waiting, [sam.user.id]);
  assert.equal(forSam.mine.length, 1);
  assert.equal(forSam.mine[0].from, 'max_g');
  assert.equal(forSam.mine[0].note, 'For the walk home');
  // Everyone else in the hearth sees a gift is waiting, not who it's from or what's in it.
  const forEve = await giftsOf(hearth.id, eve.token);
  assert.deepEqual(forEve.waiting, [sam.user.id]);
  assert.deepEqual(forEve.mine, []);
  assert.deepEqual(forEve.sent, []);
  assert.equal(JSON.stringify(forEve).includes('mittens'), false);
  const forMax = await giftsOf(hearth.id, max.token);
  assert.equal(forMax.sent[0].toId, sam.user.id);

  // Nobody else can open it.
  assert.equal((await call(`/api/gifts/${left.data.id}/open`, { method: 'POST', token: eve.token })).status, 404);
  const opened = await call(`/api/gifts/${left.data.id}/open`, { method: 'POST', token: sam.token });
  assert.equal(opened.status, 200);
  assert.equal(opened.data.kind, 'mittens');
  const told = await maxWs.next((e) => e.type === 'gift_opened');
  assert.equal(told.by, sam.user.id);
  assert.deepEqual((await giftsOf(hearth.id, eve.token)).waiting, []);
  // Opened, so a new one can be left.
  assert.equal((await give(max.token, { to: sam.user.id, kind: 'cocoa' })).status, 200);
  samWs.ws.close(); maxWs.ws.close();
});

test('a gift can be taken back before it is opened', async () => {
  const ann = await reg('ann_g'), bo = await reg('bo_g');
  const hearth = (await call('/api/servers', { body: { name: 'Lodge' }, token: ann.token })).data;
  await call('/api/join', { body: { inviteCode: hearth.inviteCode }, token: bo.token });
  const g = (await call(`/api/servers/${hearth.id}/gifts`, { body: { to: bo.user.id, kind: 'candle' }, token: ann.token })).data;
  assert.equal((await call(`/api/gifts/${g.id}`, { method: 'DELETE', token: bo.token })).status, 404);
  assert.equal((await call(`/api/gifts/${g.id}`, { method: 'DELETE', token: ann.token })).status, 200);
  assert.equal((await call(`/api/gifts/${g.id}/open`, { method: 'POST', token: bo.token })).status, 404);
  assert.deepEqual((await giftsOf(hearth.id, bo.token)).waiting, []);
});

test('gifts can only be left in the holiday season, and not to someone who blocked you', async () => {
  const cy = await reg('cy_g'), di = await reg('di_g'), ed = await reg('ed_g');
  const hearth = (await call('/api/servers', { body: { name: 'Hut' }, token: cy.token })).data;
  for (const p of [di, ed]) await call('/api/join', { body: { inviteCode: hearth.inviteCode }, token: p.token });
  await call('/api/blocks', { body: { userId: cy.user.id }, token: ed.token });
  assert.equal((await call(`/api/servers/${hearth.id}/gifts`, { body: { to: ed.user.id, kind: 'gingerbread' }, token: cy.token })).status, 404);

  const g = (await call(`/api/servers/${hearth.id}/gifts`, { body: { to: di.user.id, kind: 'gingerbread' }, token: cy.token })).data;
  clock = Date.UTC(2027, 0, 10);
  try {
    const late = await call(`/api/servers/${hearth.id}/gifts`, { body: { to: ed.user.id, kind: 'ornament' }, token: di.token });
    assert.equal(late.status, 400);
    assert.match(late.data.error, /December/);
    assert.equal((await giftsOf(hearth.id, di.token)).season, false);
    // One left in time can still be opened after.
    assert.equal((await call(`/api/gifts/${g.id}/open`, { method: 'POST', token: di.token })).status, 200);
  } finally { clock = Date.UTC(2026, 11, 20, 18); }
});
