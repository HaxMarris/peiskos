import { resolve, dirname, join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { endLiveStreams, openDb } from './db.ts';
import { readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { createApp, type RestartState } from './app.ts';
import { copyBeforeUpdate, finishRestore, scheduleBackups } from './backup.ts';
import { s3FromEnv } from './s3.ts';
import { parseCertList } from './app-links.ts';

// The values .env.example comes with are public, so they're never accepted as real ones.
const EXAMPLES: Record<string, string> = { LIVEKIT_API_SECRET: 'paste-a-long-random-secret-here' };
const unchanged = Object.keys(EXAMPLES).filter((k) => process.env[k]?.trim() === EXAMPLES[k]);
if (unchanged.length) {
  console.error(`Peiskos didn't start: ${unchanged.join(' and ')} in .env still ${unchanged.length > 1 ? 'have their example values' : 'has its example value'} from .env.example, which anyone can read.`);
  if (unchanged.includes('LIVEKIT_API_SECRET')) console.error('Make a voice secret with:  openssl rand -base64 32');
  console.error('Change it in .env, then run: docker compose up -d');
  process.exit(1);
}

const here = dirname(fileURLToPath(import.meta.url));
const port = Number(process.env.PORT ?? 3000);
const inviteOnly = process.env.SIGNUP ? process.env.SIGNUP === 'invite' : !!process.env.REGISTRATION_CODE;
const dbFile = process.env.DB_FILE ?? resolve(here, '../data/chat.db');

// A backup chosen to restore (on the admin page, or with restore.ts) replaces the database now.
const replaced = finishRestore(dbFile);
if (replaced) console.log(`Restored a backup. The database it replaced is kept as ${replaced}.`);

const backupDir = process.env.BACKUP_DIR ?? join(dirname(dbFile), 'backups');
const backupKeep = Number(process.env.BACKUP_KEEP ?? 7);
if (backupKeep > 0) {
  try {
    const copy = copyBeforeUpdate(dbFile, backupDir);
    if (copy) console.log(`This update changes the database. A copy from before it: ${copy}`);
  } catch (err) { console.error("Couldn't copy the database before updating it:", (err as Error).message); }
}
const db = openDb(dbFile);
endLiveStreams(db);
const uploadDir = process.env.UPLOAD_DIR ?? join(dirname(dbFile), 'uploads');
const offsite = s3FromEnv();
if (backupKeep > 0) scheduleBackups(db, backupDir, backupKeep, offsite ? { cfg: offsite, uploadDir } : undefined);

// Clips at the fire are cut and mixed with ffmpeg, so they're on wherever it's installed (it is in Docker).
const tapesOn = process.env.TAPES !== 'off' && spawnSync('ffmpeg', ['-version'], { stdio: 'ignore' }).status === 0;
/** TAPE_TRANSCRIBE_HOURS: "1-7" (from 1 to 7 at night, server time), or "always". */
function nightHours(text: string | undefined): [number, number] | undefined {
  if (text === 'always') return [0, 24];
  const m = text?.match(/^(\d{1,2})-(\d{1,2})$/);
  return m && Number(m[1]) <= 24 && Number(m[2]) <= 24 ? [Number(m[1]), Number(m[2])] : undefined;
}

// What the Peiskos before this one kept in memory and saved as it stopped (see RestartState). Read
// once and removed, so it's never picked up by a later start.
const restartFile = join(dirname(dbFile), 'restart.json');
let restored: RestartState | undefined;
try {
  const saved = JSON.parse(readFileSync(restartFile, 'utf8'));
  rmSync(restartFile, { force: true });
  // Put back to an older day, the fires may not be the same ones.
  if (!replaced) restored = saved;
} catch { /* a first start, or it stopped without saving */ }

const app = createApp({
  db,
  restored,
  publicDir: resolve(process.env.PUBLIC_DIR ?? resolve(here, '../../client')),
  // SIGNUP=invite: new people need a hearth invite or a signup link. A server set up with the old
  // registration code has REGISTRATION_CODE instead, which now means the same.
  inviteOnly,
  uploadDir,
  hosting: {
    dbFile,
    backupDir,
    backupKeep,
    offsite: offsite ?? undefined,
    // The updater (see docker-compose.yml) and Peiskos talk through files in the data folder.
    dataDir: dirname(dbFile),
    admins: (process.env.ADMIN_USERS ?? '').split(',').map((n) => n.trim()).filter(Boolean),
    heartbeatUrl: process.env.HEARTBEAT_URL || undefined,
  },
  maxUploadBytes: Number(process.env.MAX_UPLOAD_MB ?? 25) * 1024 * 1024,
  dailyUploadBytes: Number(process.env.UPLOAD_DAILY_MB ?? 2048) * 1024 * 1024,
  minFreeDiskBytes: Number(process.env.MIN_FREE_DISK_MB ?? 2048) * 1024 * 1024,
  movies: {
    maxBytes: Number(process.env.MOVIE_MAX_MB ?? 4096) * 1024 * 1024,
    storageBytes: Number(process.env.MOVIE_STORAGE_MB ?? 20480) * 1024 * 1024,
    keepDays: Number(process.env.MOVIE_KEEP_DAYS ?? 14),
  },
  mail: process.env.SMTP_URL ? { url: process.env.SMTP_URL, from: process.env.MAIL_FROM || `Peiskos <${decodeURIComponent(new URL(process.env.SMTP_URL).username).includes('@') ? decodeURIComponent(new URL(process.env.SMTP_URL).username) : 'burrow@localhost'}>` } : undefined,
  publicUrl: process.env.PUBLIC_URL || undefined,
  pushContact: process.env.PUSH_CONTACT || undefined,
  apns:
    process.env.APNS_KEY && process.env.APNS_KEY_ID && process.env.APNS_TEAM_ID
      ? { key: process.env.APNS_KEY, keyId: process.env.APNS_KEY_ID.trim(), teamId: process.env.APNS_TEAM_ID.trim(), topic: process.env.APNS_TOPIC || 'app.peiskos' }
      : undefined,
  // Invite links that open the phone apps: the Apple team is the one alerts already use.
  appLinks: {
    appleAppId: process.env.APNS_TEAM_ID ? `${process.env.APNS_TEAM_ID.trim()}.${process.env.APNS_TOPIC || 'app.peiskos'}` : undefined,
    androidPackage: 'app.peiskos',
    androidCerts: parseCertList(process.env.ANDROID_CERT_SHA256),
  },
  fcm: process.env.FCM_SERVICE_ACCOUNT ? { serviceAccount: process.env.FCM_SERVICE_ACCOUNT } : undefined,
  gifts: { season: process.env.HOLIDAY_SEASON || undefined },
  legal: { name: process.env.LEGAL_NAME || undefined, contact: process.env.LEGAL_CONTACT || undefined },
  gifs: process.env.KLIPY_API_KEY ? { apiKey: process.env.KLIPY_API_KEY, rating: process.env.GIF_RATING || undefined } : undefined,
  tapes: tapesOn
    ? {
        maxMinutes: Number(process.env.TAPE_MAX_MINUTES ?? 180),
        storageBytes: Number(process.env.TAPE_STORAGE_MB ?? 10240) * 1024 * 1024,
        whisperUrl: process.env.WHISPER_URL || undefined,
        language: process.env.TAPE_LANGUAGE || undefined,
        nightHours: nightHours(process.env.TAPE_TRANSCRIBE_HOURS),
      }
    : false,
  // Fires shared with other Peiskos servers: off unless the admin turns it on (see joint-fires.ts).
  jointFires: {
    host: process.env.JOINT_FIRES === 'on',
    servers: (process.env.JOINT_FIRE_SERVERS ?? '').split(',').map((s) => s.trim()).filter(Boolean),
  },
  voice:
    process.env.LIVEKIT_API_KEY && process.env.LIVEKIT_API_SECRET
      ? {
          apiKey: process.env.LIVEKIT_API_KEY,
          apiSecret: process.env.LIVEKIT_API_SECRET,
          url: process.env.LIVEKIT_URL || undefined,
          apiUrl: process.env.LIVEKIT_API_URL || 'http://localhost:7880',
        }
      : undefined,
});

app.listen(port, () => {
  // People stay in LiveKit while Peiskos restarts. Asking it who's at each fire right away puts
  // them back before their apps reconnect, so nobody sees an empty fire or hears everyone rejoin.
  app.sweepFires().catch(() => {});
  // The app's files are compressed the first time someone asks for them, which takes a second or
  // two. Asking once now means the first person to open Peiskos after a restart doesn't wait for it.
  fetch(`http://localhost:${port}/`, { headers: { 'accept-encoding': 'br' } }).then((r) => r.arrayBuffer()).catch(() => {});
  console.log(`Chat server listening on http://localhost:${port}`);
  console.log(`Database: ${dbFile}`);
  console.log(backupKeep > 0 ? `Daily backups: ${backupDir} (keeping ${backupKeep})` : 'Daily backups are off.');
  if (backupKeep > 0) console.log(offsite ? `Off-site copies: ${offsite.bucket}` : 'Off-site copies are off (set the BACKUP_S3_ settings to turn them on).');
  if (!inviteOnly)
    console.log('Warning: SIGNUP is not set to invite, so anyone who can reach this server can sign up (unless the admin page says otherwise).');
  if (!process.env.KLIPY_API_KEY) console.log('The GIF picker is off (set KLIPY_API_KEY to turn it on).');
  if (!process.env.SMTP_URL) console.log("Email is off, so people can't reset a forgotten password themselves (set SMTP_URL to turn it on).");
  if (process.env.LIVEKIT_API_KEY && process.env.TAPES !== 'off' && !tapesOn) console.log("Clips at the fire are off: install ffmpeg to turn them on.");
  if (tapesOn && process.env.LIVEKIT_API_KEY && !process.env.WHISPER_URL) console.log('Clips have no transcripts (set WHISPER_URL to turn them on; see README).');
  if (process.env.LIVEKIT_API_SECRET && process.env.LIVEKIT_API_SECRET.length < 32)
    console.log('Warning: LIVEKIT_API_SECRET is shorter than 32 characters, so it could be guessed. Make a new one with: openssl rand -base64 32');
  if (!process.env.LIVEKIT_API_KEY) console.log('Voice rooms are off (set LIVEKIT_API_KEY and LIVEKIT_API_SECRET to turn them on).');
  if (process.env.JOINT_FIRES === 'on' && !process.env.PUBLIC_URL) console.log("Joint fires are on, but can't be hosted until PUBLIC_URL is set.");
});

// Restarts and updates (docker compose stop, the updater) send SIGTERM. Without an answer to it,
// Docker waits 10 seconds and then kills Peiskos mid-write. Stop taking requests, give the ones
// under way a few seconds, and close the database cleanly.
let stopping = false;
const shutDown = (signal: string) => {
  if (stopping) return;
  stopping = true;
  console.log(`${signal}: stopping.`);
  try {
    writeFileSync(restartFile, JSON.stringify(app.saveForRestart()));
  } catch (err) { console.error("Couldn't save the fireside chats for the restart:", (err as Error).message); }
  const done = () => {
    try { db.close(); } catch { /* already closed */ }
    process.exit(0);
  };
  app.close(done);
  app.sayRestarting();
  app.closeIdleConnections();
  setTimeout(() => { app.closeAllConnections(); done(); }, 5000).unref();
};
process.on('SIGTERM', () => shutDown('SIGTERM'));
process.on('SIGINT', () => shutDown('SIGINT'));

// A mistake that reaches here leaves Peiskos in a state nobody can vouch for, so it stops and Docker
// starts it again. First it goes on the admin page's crash list beside the apps' own reports,
// where whoever runs the server will see it, rather than only in the container's log.
const crashed = (err: unknown) => {
  const e = err instanceof Error ? err : new Error(String(err));
  console.error('Peiskos crashed:', e.stack ?? e.message);
  try {
    const message = `Server: ${e.message}`.slice(0, 500);
    const stack = String(e.stack ?? '').slice(0, 4000);
    const hash = createHash('sha256').update(message + '\n' + stack.split('\n').slice(0, 3).join('\n')).digest('hex');
    const t = Date.now();
    db.prepare(`INSERT INTO client_errors (hash, message, stack, where_at, app, user_id, first_at, last_at) VALUES (?, ?, ?, ?, ?, NULL, ?, ?)
                ON CONFLICT(hash) DO UPDATE SET count = count + 1, last_at = excluded.last_at`)
      .run(hash, message, stack, 'server', `Peiskos server (Node ${process.versions.node})`, t, t);
    db.close();
  } catch { /* the database may be what failed */ }
  process.exit(1);
};
process.on('uncaughtException', crashed);
process.on('unhandledRejection', crashed);
