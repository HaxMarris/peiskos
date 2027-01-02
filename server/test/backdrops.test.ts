import { test } from 'node:test';
import assert from 'node:assert/strict';
import { openDb } from '../src/db.ts';
import { createApp } from '../src/app.ts';
import { hearthScene } from '../src/casino-items.ts';
import { caller, listening } from './helpers.ts';

const db = openDb(':memory:');
const app = createApp({ db, publicDir: '/nonexistent' });
let base = '';
listening(app, (url) => (base = url));
const call = caller(() => base);

test('the free scene is behind a fire with nothing put up', () => {
  assert.equal(hearthScene(null), 'fjord');
  assert.equal(hearthScene('pines'), 'pines');
  assert.equal(hearthScene('none'), null);
});

test('a chosen sky: this app gets the scene under it, older ones get no scene so theirs still shows', async () => {
  const token = (await call('/api/register', { body: { username: 'skyla', password: 'password1' } })).data.token;
  const hearth = (await call('/api/servers', { body: { name: 'Sky' }, token })).data;
  await call(`/api/servers/${hearth.id}/fire`, { method: 'PUT', body: { sky: 'aurora' }, token });
  const seen = (await call('/api/servers', { token })).data.find((s: any) => s.id === hearth.id);
  assert.deepEqual([seen.skyLook, seen.backdrop, seen.underSky], ['aurora', null, 'fjord']);
});

test('Fjord night is free and behind a new hearth’s fires', async () => {
  const token = (await call('/api/register', { body: { username: 'maxw', password: 'password1' } })).data.token;
  const hearth = (await call('/api/servers', { body: { name: 'Home' }, token })).data;
  assert.equal(hearth.backdrop, 'fjord');
  const C = `/api/servers/${hearth.id}/casino`;
  const listed = async () => (await call('/api/servers', { token })).data.find((s: any) => s.id === hearth.id);

  const picker = (await call(`${C}/pets`, { token })).data;
  assert.deepEqual([picker.myBackdrops, picker.backdrop, picker.hearthBackdrop], [['fjord'], null, 'fjord']);
  assert.equal((await call(`${C}/backdrops/fjord`, { body: {}, token })).status, 400); // already yours

  // Someone who paid for it before it was free has it listed once.
  db.prepare('INSERT INTO casino_backdrops (user_id, server_id, backdrop_id, bought_at) SELECT id, ?, ?, 0 FROM users').run(hearth.id, 'fjord');
  assert.deepEqual((await call(`${C}/pets`, { token })).data.myBackdrops, ['fjord']);

  // Just for you: the sky instead.
  assert.equal((await call(`${C}/backdrop`, { method: 'PUT', body: { backdrop: 'none' }, token })).data.backdrop, 'none');
  assert.deepEqual([(await listed()).myBackdrop, (await listed()).backdrop], ['none', 'fjord']);

  // For everyone: null is "No background", which is what older apps send, and it stays that way.
  const off = (await call(`${C}/backdrop`, { method: 'PUT', body: { backdrop: null, hearth: true }, token })).data;
  assert.equal(off.hearthBackdrop, null);
  assert.equal((await listed()).backdrop, null);
});
