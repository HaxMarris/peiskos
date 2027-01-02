import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readdirSync, rmdirSync, utimesSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { openDb } from '../src/db.ts';
import { backupNow, beforeUpdateCopy, copyBeforeUpdate, sentOffsite } from '../src/backup.ts';

test('daily backups are readable copies and only the newest are kept', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'burrow-backup-'));
  const db = openDb(join(dir, 'chat.db'));
  db.prepare("INSERT INTO users (username, password_hash, created_at) VALUES ('max', 'x', 0)").run();
  const backups = join(dir, 'backups');

  for (let day = 1; day <= 5; day++) await backupNow(db, backups, 3, new Date(Date.UTC(2026, 9, day)));
  assert.deepEqual(readdirSync(backups), ['burrow-2026-10-03.db', 'burrow-2026-10-04.db', 'burrow-2026-10-05.db']);

  // A second run on the same day leaves the existing copy alone.
  await backupNow(db, backups, 3, new Date(Date.UTC(2026, 9, 5)));
  assert.equal(readdirSync(backups).length, 3);

  const copy = new DatabaseSync(join(backups, 'burrow-2026-10-05.db'), { readOnly: true });
  assert.equal((copy.prepare('SELECT username FROM users').get() as { username: string }).username, 'max');
  copy.close();
  db.close();
});

test('off-site copies leave out clips, movies and files still being written', () => {
  assert.equal(sentOffsite('abc123'), true);
  assert.equal(sentOffsite('avatars/me.webp'), true);
  assert.equal(sentOffsite('tapes/voice.webm'), false);
  assert.equal(sentOffsite('movies/film.mp4'), false);
  assert.equal(sentOffsite('movies/film.part'), false);
  assert.equal(sentOffsite('upload.part'), false);
});

test('off-site copies are cleared out once old, or a month after the file is deleted here', async () => {
  const { createServer } = await import('node:http');
  const { pruneOffsite } = await import('../src/backup.ts');
  // A stand-in bucket: lists what's in it and records deletes.
  const bucket = new Set<string>();
  const deleted: string[] = [];
  const s3 = createServer((req, res) => {
    const url = new URL(req.url!, 'http://x');
    const key = decodeURIComponent(url.pathname.replace(/^\/b\//, ''));
    if (req.method === 'DELETE') { deleted.push(key); bucket.delete(key); return res.writeHead(204).end(); }
    const prefix = url.searchParams.get('prefix') ?? '';
    const items = [...bucket].filter((k) => k.startsWith(prefix)).map((k) => `<Contents><Key>${k}</Key><Size>1</Size></Contents>`).join('');
    res.writeHead(200).end(`<ListBucketResult>${items}<IsTruncated>false</IsTruncated></ListBucketResult>`);
  });
  await new Promise<void>((r) => s3.listen(0, r));
  const cfg = { bucket: 'b', endpoint: `http://localhost:${(s3.address() as any).port}`, region: 'auto', keyId: 'k', secret: 's', prefix: 'p/', keepDays: 30 };
  try {
    const day = (d: number) => `burrow-2026-${String(Math.floor((d - 1) / 30) + 10).padStart(2, '0')}-${String(((d - 1) % 30) + 1).padStart(2, '0')}.db`;
    for (let d = 1; d <= 50; d++) bucket.add(`p/db/${day(d)}`); // 1 Oct .. 20 Nov
    const t = Date.UTC(2026, 10, 20, 12);
    const state = { sent: { 'a.png': 1, 'kept.png': 1 } as Record<string, number> };
    for (const n of Object.keys(state.sent)) bucket.add(`p/uploads/${n}`);

    // a.png was deleted here: it's only noted the first time it's missed.
    await pruneOffsite(cfg, state, new Set(['kept.png']), `/x/${day(50)}`, t);
    const dbLeft = [...bucket].filter((k) => k.startsWith('p/db/')).sort();
    assert.equal(dbLeft[0], 'p/db/burrow-2026-10-21.db', 'copies from 30 days back on stay');
    assert.equal(dbLeft.length, 30);
    assert.ok(bucket.has('p/uploads/a.png'));

    // An empty uploads folder is a lost disk, not every file deleted.
    await pruneOffsite(cfg, state, new Set(), `/x/${day(50)}`, t + 40 * 86400e3);
    assert.ok(bucket.has('p/uploads/a.png') && bucket.has('p/uploads/kept.png'));

    // 30 days after it was missed, it goes; the file still here stays.
    await pruneOffsite(cfg, state, new Set(['kept.png']), `/x/${day(50)}`, t + 31 * 86400e3);
    assert.ok(!bucket.has('p/uploads/a.png'));
    assert.ok(bucket.has('p/uploads/kept.png'));
    assert.deepEqual(Object.keys(state.sent), ['kept.png']);

    // However old, the newest 7 database copies stay (backups may have stopped).
    bucket.clear();
    for (let d = 1; d <= 10; d++) bucket.add(`p/db/${day(d)}`);
    await pruneOffsite(cfg, { sent: {} }, new Set(), `/x/${day(10)}`, Date.UTC(2027, 5, 1));
    assert.equal([...bucket].length, 7);
  } finally {
    s3.close();
  }
});

test("backing up again keeps today's copy until the new one is whole", async () => {
  const dir = mkdtempSync(join(tmpdir(), 'peiskos-backup-'));
  const db = openDb(':memory:');
  const day = new Date(Date.UTC(2026, 9, 1));
  const file = await backupNow(db, dir, 3, day);
  // A folder in the way makes the new copy fail.
  mkdirSync(join(dir, 'burrow-2026-10-01.db.part-journal'));
  await assert.rejects(backupNow(db, dir, 3, day, true));
  rmdirSync(join(dir, 'burrow-2026-10-01.db.part-journal'));
  assert.deepEqual(readdirSync(dir), ['burrow-2026-10-01.db']);
  db.prepare("INSERT INTO users (username, password_hash, created_at) VALUES ('max', 'x', 0)").run();
  await backupNow(db, dir, 3, day, true);
  const copy = new DatabaseSync(file, { readOnly: true });
  assert.ok(copy.prepare("SELECT 1 FROM users WHERE username = 'max'").get());
  copy.close();
  db.close();
});

test('an update that changes the database copies it first', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'peiskos-update-'));
  const backups = join(dir, 'backups');
  const dbFile = join(dir, 'chat.db');
  assert.equal(copyBeforeUpdate(dbFile, backups), null); // a first start has nothing to copy
  const db = openDb(dbFile);
  db.prepare("INSERT INTO users (username, password_hash, created_at) VALUES ('max', 'x', 0)").run();
  const { user_version: steps } = db.prepare('PRAGMA user_version').get() as { user_version: number };
  db.close();
  assert.equal(copyBeforeUpdate(dbFile, backups), null); // nothing in this update changes it
  const file = copyBeforeUpdate(dbFile, backups, steps + 1)!;
  assert.equal(file, beforeUpdateCopy(backups));
  const copy = new DatabaseSync(file, { readOnly: true });
  assert.ok(copy.prepare("SELECT 1 FROM users WHERE username = 'max'").get());
  assert.equal((copy.prepare('PRAGMA user_version').get() as { user_version: number }).user_version, steps);
  copy.close();
  // It goes with the daily ones once it's older than they're kept.
  const again = openDb(dbFile);
  await backupNow(again, backups, 3);
  assert.ok(beforeUpdateCopy(backups));
  utimesSync(file, 0, 0);
  await backupNow(again, backups, 3);
  assert.equal(beforeUpdateCopy(backups), null);
  again.close();
});
