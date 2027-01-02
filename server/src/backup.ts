import { backup, DatabaseSync } from 'node:sqlite';
import { mkdirSync, readdirSync, rmSync, existsSync, statSync, readFileSync, writeFileSync, renameSync, copyFileSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import { MIGRATIONS } from './db.ts';
import { putFile, listFiles, deleteFile, type S3Config } from './s3.ts';

const NAME = /^burrow-(\d{4}-\d{2}-\d{2})\.db$/;

/** One after another: "Back up now" and the hourly run would otherwise share the same .part file. */
let backingUp: Promise<unknown> = Promise.resolve();
function oneAtATime<T>(job: () => Promise<T>): Promise<T> {
  const run = backingUp.then(job, job);
  backingUp = run.catch(() => {});
  return run;
}

/** Copies the database to `dir/burrow-YYYY-MM-DD.db` once a day and keeps the newest `keep` copies. */
export function backupNow(db: DatabaseSync, dir: string, keep: number, today = new Date(), force = false) {
  return oneAtATime(() => backupOnce(db, dir, keep, today, force));
}
async function backupOnce(db: DatabaseSync, dir: string, keep: number, today: Date, force: boolean) {
  mkdirSync(dir, { recursive: true });
  const file = join(dir, `burrow-${today.toISOString().slice(0, 10)}.db`);
  if (force || !existsSync(file)) {
    // Copied under another name first: a copy cut off halfway (a restart, a crash) is never taken
    // for that day's backup, and the next run starts it again. It only takes the place of an earlier
    // copy from the same day once it's whole.
    const part = `${file}.part`;
    const tidy = () => { for (const f of [part, `${part}-journal`]) rmSync(f, { force: true }); };
    tidy();
    try {
      await backup(db, part);
      renameSync(part, file);
    } catch (err) {
      tidy(); // half a copy only takes up room, which may be why it failed
      throw err;
    }
  }
  const copies = readdirSync(dir).filter((f) => NAME.test(f)).sort();
  for (const old of copies.slice(0, Math.max(0, copies.length - keep))) rmSync(join(dir, old));
  const before = beforeUpdateCopy(dir);
  if (before && today.getTime() - statSync(before).mtimeMs > keep * DAY) rmSync(before, { force: true });
  return file;
}

const BEFORE_UPDATE = 'before-update.db';

/**
 * An update that changes the database gets a copy of it first, kept beside the daily backups (the
 * newest could be most of a day old). `restore.ts before-update` puts it back. Only the latest one
 * is kept, and no longer than the daily ones. Called before the database opens for good.
 */
export function copyBeforeUpdate(dbFile: string, dir: string, steps = MIGRATIONS.length) {
  if (!existsSync(dbFile)) return null;
  const file = join(dir, BEFORE_UPDATE);
  const part = `${file}.part`;
  const db = new DatabaseSync(dbFile);
  try {
    const done = (db.prepare('PRAGMA user_version').get() as { user_version: number }).user_version;
    if (done >= steps) return null;
    mkdirSync(dir, { recursive: true });
    rmSync(part, { force: true });
    db.prepare('VACUUM INTO ?').run(part);
    renameSync(part, file);
    return file;
  } catch (err) {
    rmSync(part, { force: true });
    throw err;
  } finally {
    db.close();
  }
}

/** The copy made before the last update that changed the database, if it's still kept. */
export const beforeUpdateCopy = (dir: string) => (existsSync(join(dir, BEFORE_UPDATE)) ? join(dir, BEFORE_UPDATE) : null);

/** The backups kept on this machine, newest first. */
export function localBackups(dir: string) {
  if (!existsSync(dir)) return [];
  return readdirSync(dir)
    .filter((f) => NAME.test(f))
    .sort()
    .reverse()
    .map((name) => {
      const info = statSync(join(dir, name));
      return { name, size: info.size, at: info.mtimeMs };
    });
}

// ---- off-site copies

export type OffsiteStatus = { lastOk: number | null; lastError: string | null; lastErrorAt: number | null; files: number };

/**
 * Copies the newest database backup, and any uploads not copied yet, to an S3 bucket, then clears
 * out what's past keeping (pruneOffsite). What has been copied is remembered in `dir/offsite.json`.
 */
let copyingOffsite: Promise<void> | null = null;
export function copyOffsite(cfg: S3Config, dir: string, uploadDir: string | undefined, latest: string) {
  // A big first copy can take longer than an hour: the next run waits for it instead of racing it for offsite.json.
  if (copyingOffsite) return copyingOffsite;
  copyingOffsite = copyOffsiteOnce(cfg, dir, uploadDir, latest).finally(() => { copyingOffsite = null; });
  return copyingOffsite;
}
async function copyOffsiteOnce(cfg: S3Config, dir: string, uploadDir: string | undefined, latest: string) {
  const stateFile = join(dir, 'offsite.json');
  let state: { sent: Record<string, number>; gone?: Record<string, number>; status?: OffsiteStatus } = { sent: {} };
  try { state = JSON.parse(readFileSync(stateFile, 'utf8')); } catch {}
  const save = () => writeFileSync(stateFile, JSON.stringify(state));
  const status: OffsiteStatus = state.status ?? { lastOk: null, lastError: null, lastErrorAt: null, files: 0 };
  try {
    await putFile(cfg, `db/${latest.split(sep).pop()}`, latest);
    const here = new Set<string>();
    if (uploadDir && existsSync(uploadDir)) {
      for (const file of walk(uploadDir)) {
        const name = relative(uploadDir, file).split(sep).join('/');
        if (!sentOffsite(name)) continue;
        here.add(name);
        const size = statSync(file).size;
        if (state.sent[name] === size) continue;
        await putFile(cfg, `uploads/${name}`, file);
        state.sent[name] = size;
        // Saved as it goes, so a big first copy picks up where it stopped.
        if (Object.keys(state.sent).length % 50 === 0) save();
      }
    }
    Object.assign(status, { lastOk: Date.now(), files: Object.keys(state.sent).length });
    // Clearing out is its own step: a copy that worked still counts if a delete fails.
    try {
      await pruneOffsite(cfg, state, here, latest);
      status.files = Object.keys(state.sent).length;
    } catch (err) {
      Object.assign(status, { lastError: `Couldn't clear out old copies: ${err instanceof Error ? err.message : err}`, lastErrorAt: Math.max(Date.now(), (status.lastOk ?? 0) + 1) });
    }
  } catch (err) {
    Object.assign(status, { lastError: err instanceof Error ? err.message : String(err), lastErrorAt: Date.now() });
    throw err;
  } finally {
    state.status = status;
    save();
  }
}

const DAY = 24 * 3600_000;
/** However old they are, the newest few database copies stay, in case backups stopped a while ago. */
const OFFSITE_DB_MIN = 7;

/**
 * Keeps the bucket to what's needed to get the server back. Database copies older than
 * `keepDays` go, apart from the newest few. An upload deleted on the server (a removed message,
 * a deleted account) goes `keepDays` after it was first missed, so the privacy page can say when
 * it's gone for good, and there's still time to restore from the bucket if the disk was lost.
 * An uploads folder that's empty while the bucket has files means a lost disk, not deletions, so
 * nothing is counted as missing then.
 */
export async function pruneOffsite(
  cfg: S3Config, state: { sent: Record<string, number>; gone?: Record<string, number> }, here: Set<string>, latest: string, t = Date.now(),
) {
  if (!cfg.keepDays) return;
  const before = t - cfg.keepDays * DAY;
  const cutoff = new Date(before).toISOString().slice(0, 10);
  const copies = (await listFiles(cfg, 'db/')).map((f) => f.name.slice(3)).filter((n) => NAME.test(n)).sort().reverse();
  for (const name of copies.slice(OFFSITE_DB_MIN)) {
    if (name.match(NAME)![1] < cutoff && name !== latest.split(sep).pop()) await deleteFile(cfg, `db/${name}`);
  }
  const gone = (state.gone ??= {});
  const sent = Object.keys(state.sent);
  if (sent.length && !here.size) return;
  for (const name of Object.keys(gone)) if (here.has(name) || !(name in state.sent)) delete gone[name];
  for (const name of sent) {
    if (here.has(name)) continue;
    gone[name] ??= t;
    if (gone[name] > before) continue;
    await deleteFile(cfg, `uploads/${name}`);
    delete state.sent[name];
    delete gone[name];
  }
}

export function offsiteStatus(dir: string): OffsiteStatus | null {
  try { return JSON.parse(readFileSync(join(dir, 'offsite.json'), 'utf8')).status ?? null; } catch { return null; }
}

/** The database copies in the bucket, newest first. */
export async function offsiteBackups(cfg: S3Config) {
  return (await listFiles(cfg, 'db/')).filter((f) => NAME.test(f.name.slice(3))).sort((a, b) => b.name.localeCompare(a.name));
}

/**
 * Which uploads get an off-site copy. Copies there outlast the file here by a month, so clips
 * (voice, which the privacy page says is deleted from the server) stay here, and so do movies (big,
 * and gone after a couple of weeks) and anything still being written.
 */
export function sentOffsite(name: string) {
  const top = name.split('/')[0];
  return top !== 'tapes' && top !== 'movies' && !name.endsWith('.part');
}

function* walk(dir: string): Generator<string> {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) yield* walk(path);
    else if (entry.isFile()) yield path;
  }
}

export function scheduleBackups(db: DatabaseSync, dir: string, keep: number, offsite?: { cfg: S3Config; uploadDir?: string }) {
  let lastOffsite = '';
  const run = async () => {
    try {
      const file = await backupNow(db, dir, keep);
      // Off-site once a day, after that day's backup.
      // Only marked done once it worked, so a failed copy is tried again on the next hourly run.
      if (offsite && lastOffsite !== file) {
        await copyOffsite(offsite.cfg, dir, offsite.uploadDir, file);
        lastOffsite = file;
      }
    } catch (err) {
      console.error('Backup failed:', err instanceof Error ? err.message : err);
    }
  };
  setTimeout(run, 60_000).unref();
  setInterval(run, 60 * 60_000).unref();
}

// ---- restoring

/** Where a backup waits to replace the database the next time Peiskos starts. */
export const pendingRestore = (dbFile: string) => `${dbFile}.restore`;

/** Puts a backup in place to be restored on the next start. */
export function queueRestore(dbFile: string, backupFile: string) {
  copyFileSync(backupFile, pendingRestore(dbFile) + '.part');
  renameSync(pendingRestore(dbFile) + '.part', pendingRestore(dbFile));
}

/**
 * Called before the database opens: swaps in a backup waiting to be restored. The database it
 * replaces is kept next to it as chat.db.before-restore-<time>, in case it's wanted back.
 */
export function finishRestore(dbFile: string) {
  const waiting = pendingRestore(dbFile);
  if (!existsSync(waiting)) return null;
  const kept = `${dbFile}.before-restore-${new Date().toISOString().replace(/[:.]/g, '-')}`;
  if (existsSync(dbFile)) renameSync(dbFile, kept);
  // Its write-ahead log goes with it, so the kept copy has everything.
  if (existsSync(dbFile + '-wal')) renameSync(dbFile + '-wal', kept + '-wal');
  rmSync(dbFile + '-shm', { force: true });
  renameSync(waiting, dbFile);
  return kept;
}
