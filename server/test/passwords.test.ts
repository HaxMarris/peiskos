import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes, scryptSync } from 'node:crypto';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { openDb } from '../src/db.ts';
import { createApp } from '../src/app.ts';
import { hashPassword, needsRehash, verifyPassword } from '../src/auth.ts';
import { caller, listening } from './helpers.ts';

const dir = mkdtempSync(join(tmpdir(), 'peiskos-passwords-'));
const db = openDb(':memory:');
const app = createApp({
  db,
  publicDir: '/nonexistent',
  uploadDir: join(dir, 'uploads'),
  hosting: { dbFile: join(dir, 'chat.db'), backupDir: join(dir, 'backups'), backupKeep: 0, dataDir: dir, admins: [] },
});
let base = '';
listening(app, (b) => (base = b));
const call = caller(() => base);

/** A hash as servers wrote them before the settings were kept: Node's default scrypt. */
const oldHash = (password: string) => {
  const salt = randomBytes(16);
  return `scrypt$${salt.toString('base64')}$${scryptSync(password, salt, 64).toString('base64')}`;
};
const hashOf = (username: string) => (db.prepare('SELECT password_hash AS h FROM users WHERE username = ?').get(username) as { h: string }).h;

test('new hashes keep their settings; old ones still check out and want upgrading', async () => {
  const fresh = await hashPassword('correct horse');
  assert.match(fresh, /^scrypt\$\d+\.\d+\.\d+\$[^$]+\$[^$]+$/);
  assert.equal(await verifyPassword('correct horse', fresh), true);
  assert.equal(await verifyPassword('wrong horse', fresh), false);
  assert.equal(needsRehash(fresh), false);

  const old = oldHash('correct horse');
  assert.equal(await verifyPassword('correct horse', old), true);
  assert.equal(await verifyPassword('wrong horse', old), false);
  assert.equal(needsRehash(old), true);

  // Settings this server never writes are refused rather than run.
  assert.equal(await verifyPassword('correct horse', fresh.replace(/^scrypt\$\d+/, 'scrypt$1073741824')), false);
  assert.equal(await verifyPassword('x', 'bcrypt$abc$def'), false);
});

test('logging in with an old hash works and upgrades it', async () => {
  const signup = await call('/api/register', { body: { username: 'olga', password: 'password1' } });
  assert.equal(signup.status, 200);
  db.prepare('UPDATE users SET password_hash = ? WHERE username = ?').run(oldHash('password1'), 'olga');
  assert.equal((await call('/api/login', { body: { username: 'olga', password: 'nope-nope' } })).status, 401);
  assert.equal((await call('/api/login', { body: { username: 'olga', password: 'password1' } })).status, 200);
  for (let i = 0; i < 50 && needsRehash(hashOf('olga')); i++) await new Promise((r) => setTimeout(r, 20));
  assert.equal(needsRehash(hashOf('olga')), false);
  assert.equal((await call('/api/login', { body: { username: 'olga', password: 'password1' } })).status, 200);
});

test('wrong passwords sent all at once still stop at the limit', async () => {
  await call('/api/register', { body: { username: 'pat', password: 'password1' } });
  const replies = await Promise.all(
    Array.from({ length: 25 }, () => call('/api/login', { body: { username: 'pat', password: 'wrong-wrong' } })),
  );
  const wrong = replies.filter((r) => r.status === 401).length;
  assert.ok(wrong <= 10, `${wrong} guesses were checked`);
  assert.equal(replies.filter((r) => r.status === 429).length, 25 - wrong);
});

test('checking your password before something big is limited the same way', async () => {
  const me = (await call('/api/register', { body: { username: 'quinn', password: 'password1' } })).data;
  const replies = await Promise.all(
    Array.from({ length: 20 }, () => call('/api/me/two-step/setup', { body: { password: 'wrong-wrong' }, token: me.token })),
  );
  assert.ok(replies.filter((r) => r.status === 403).length <= 10);
  assert.ok(replies.some((r) => r.status === 429));
});

test('without ADMIN_USERS the admin page says who is admin and how to fix it', async () => {
  const first = await call('/api/login', { body: { username: 'olga', password: 'password1' } });
  const page = await call('/api/admin', { token: first.data.token });
  assert.equal(page.status, 200);
  const check = page.data.checks.find((c: any) => c.key === 'admins');
  assert.equal(check.ok, false);
  assert.match(check.text, /ADMIN_USERS/);
});
