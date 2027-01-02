import { DatabaseSync } from 'node:sqlite';
import { createHash } from 'node:crypto';
import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';

export type Db = DatabaseSync;

/**
 * Preparing SQL takes longer than running it, and the same few hundred queries run over and over
 * (some once per person in a burrow), so each prepared statement is kept and reused.
 */
export function withStatementCache(db: Db): Db {
  const cache = new Map<string, ReturnType<Db['prepare']>>();
  const prepare = (sql: string) => {
    let st = cache.get(sql);
    if (st) {
      // Most recently used last, so the oldest go first when it's full.
      cache.delete(sql);
      cache.set(sql, st);
      return st;
    }
    st = db.prepare(sql);
    cache.set(sql, st);
    // Queries with a list of ids in them differ each time; don't let those pile up.
    if (cache.size > 1000) cache.delete(cache.keys().next().value!);
    return st;
  };
  return new Proxy(db, {
    get(target, key) {
      if (key === 'prepare') return prepare;
      const v = Reflect.get(target, key, target);
      return typeof v === 'function' ? v.bind(target) : v;
    },
  });
}

/** Runs `fn` as one transaction: all of its changes, or (if it throws) none. */
export function inTransaction<T>(db: Db, fn: () => T): T {
  db.exec('BEGIN');
  try {
    const out = fn();
    db.exec('COMMIT');
    return out;
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }
}

export function openDb(file: string): Db {
  if (file !== ':memory:') mkdirSync(dirname(file), { recursive: true });
  const db = new DatabaseSync(file);
  db.exec(`
    PRAGMA journal_mode = WAL;
    PRAGMA foreign_keys = ON;
    PRAGMA busy_timeout = 5000;
    -- The disk is made to catch up when the log is folded into the database, not after every single
    -- change, which everyone else's requests waited for. If the whole machine loses power, the last
    -- few seconds can be lost; the database itself stays sound (SQLite's advice for WAL).
    PRAGMA synchronous = NORMAL;
    -- 32 MB of the database kept in memory (the default is 2 MB).
    PRAGMA cache_size = -32000;

    CREATE TABLE IF NOT EXISTS users (
      id            INTEGER PRIMARY KEY,
      username      TEXT NOT NULL UNIQUE COLLATE NOCASE,
      password_hash TEXT NOT NULL,
      created_at    INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS sessions (
      token      TEXT PRIMARY KEY,
      user_id    INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      created_at INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS servers (
      id          INTEGER PRIMARY KEY,
      name        TEXT NOT NULL,
      owner_id    INTEGER NOT NULL REFERENCES users(id),
      invite_code TEXT NOT NULL UNIQUE,
      created_at  INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS members (
      server_id INTEGER NOT NULL REFERENCES servers(id) ON DELETE CASCADE,
      user_id   INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      joined_at INTEGER NOT NULL,
      PRIMARY KEY (server_id, user_id)
    );
    CREATE TABLE IF NOT EXISTS channels (
      id         INTEGER PRIMARY KEY,
      server_id  INTEGER NOT NULL REFERENCES servers(id) ON DELETE CASCADE,
      name       TEXT NOT NULL,
      created_at INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS messages (
      id         INTEGER PRIMARY KEY,
      channel_id INTEGER NOT NULL REFERENCES channels(id) ON DELETE CASCADE,
      author_id  INTEGER NOT NULL REFERENCES users(id),
      content    TEXT NOT NULL,
      created_at INTEGER NOT NULL,
      edited_at  INTEGER
    );
    CREATE INDEX IF NOT EXISTS messages_by_channel ON messages(channel_id, id);
    CREATE TABLE IF NOT EXISTS attachments (
      id          TEXT PRIMARY KEY,
      channel_id  INTEGER NOT NULL REFERENCES channels(id) ON DELETE CASCADE,
      uploader_id INTEGER NOT NULL REFERENCES users(id),
      message_id  INTEGER REFERENCES messages(id) ON DELETE CASCADE,
      position    INTEGER NOT NULL DEFAULT 0,
      name        TEXT NOT NULL,
      type        TEXT NOT NULL,
      size        INTEGER NOT NULL,
      created_at  INTEGER NOT NULL
    );
    CREATE INDEX IF NOT EXISTS attachments_by_message ON attachments(message_id);
    CREATE TABLE IF NOT EXISTS reactions (
      message_id INTEGER NOT NULL REFERENCES messages(id) ON DELETE CASCADE,
      user_id    INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      emoji      TEXT NOT NULL,
      created_at INTEGER NOT NULL,
      PRIMARY KEY (message_id, user_id, emoji)
    );
  `);
  // Added with voice rooms: 'text' or 'voice'.
  const channelCols = db.prepare('PRAGMA table_info(channels)').all() as { name: string }[];
  if (!channelCols.some((c) => c.name === 'kind'))
    db.exec("ALTER TABLE channels ADD COLUMN kind TEXT NOT NULL DEFAULT 'text'");
  // Added with replies: the message this one answers (it may since have been deleted).
  const messageCols = db.prepare('PRAGMA table_info(messages)').all() as { name: string }[];
  if (!messageCols.some((c) => c.name === 'reply_to')) db.exec('ALTER TABLE messages ADD COLUMN reply_to INTEGER');
  // Added with profile pictures: the picture's file name in the uploads folder.
  const userCols = db.prepare('PRAGMA table_info(users)').all() as { name: string }[];
  if (!userCols.some((c) => c.name === 'avatar')) db.exec('ALTER TABLE users ADD COLUMN avatar TEXT');
  // Added with direct messages: a DM is a tiny private 'dm' server with two members and one room.
  // dm_key ("smallerId:largerId") keeps it to one conversation per pair of people.
  const serverCols = db.prepare('PRAGMA table_info(servers)').all() as { name: string }[];
  if (!serverCols.some((c) => c.name === 'kind')) db.exec("ALTER TABLE servers ADD COLUMN kind TEXT NOT NULL DEFAULT 'burrow'");
  if (!serverCols.some((c) => c.name === 'dm_key')) db.exec('ALTER TABLE servers ADD COLUMN dm_key TEXT');
  db.exec('CREATE UNIQUE INDEX IF NOT EXISTS servers_by_dm_key ON servers(dm_key)');
  // Added with burrow pictures: the picture's file name in uploads/burrow-pictures.
  if (!serverCols.some((c) => c.name === 'icon')) db.exec('ALTER TABLE servers ADD COLUMN icon TEXT');
  // Added with moderators: 'member' or 'mod'. Replaced by custom roles below, and only read to move moderators over.
  // Private rooms and bans came at the same time.
  const memberCols = db.prepare('PRAGMA table_info(members)').all() as { name: string }[];
  if (!memberCols.some((c) => c.name === 'role')) db.exec("ALTER TABLE members ADD COLUMN role TEXT NOT NULL DEFAULT 'member'");
  // Your favorite burrows (up to 5) are shown in the top bar, in this order: 1 first. NULL = not a favorite.
  if (!memberCols.some((c) => c.name === 'favorite')) db.exec('ALTER TABLE members ADD COLUMN favorite INTEGER');
  // Closing a conversation hides it from your list until someone writes in it again. NULL = shown.
  if (!memberCols.some((c) => c.name === 'hidden_at')) db.exec('ALTER TABLE members ADD COLUMN hidden_at INTEGER');
  if (!channelCols.some((c) => c.name === 'private')) db.exec('ALTER TABLE channels ADD COLUMN private INTEGER NOT NULL DEFAULT 0');
  db.exec(`
    CREATE TABLE IF NOT EXISTS channel_access (
      channel_id INTEGER NOT NULL REFERENCES channels(id) ON DELETE CASCADE,
      user_id    INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      PRIMARY KEY (channel_id, user_id)
    );
    CREATE TABLE IF NOT EXISTS bans (
      server_id INTEGER NOT NULL REFERENCES servers(id) ON DELETE CASCADE,
      user_id   INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      banned_at INTEGER NOT NULL,
      PRIMARY KEY (server_id, user_id)
    );
  `);
  // Added with login expiry: when the login was last used (null means its created_at).
  const sessionCols = db.prepare('PRAGMA table_info(sessions)').all() as { name: string }[];
  if (!sessionCols.some((c) => c.name === 'last_used_at')) db.exec('ALTER TABLE sessions ADD COLUMN last_used_at INTEGER');
  // Added with custom roles: each burrow has its own roles with a name, a color and permissions.
  // position 1 is the top role; people can only act on those below their own highest role.
  const hadRoles = !!db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'roles'").get();
  db.exec(`
    CREATE TABLE IF NOT EXISTS roles (
      id         INTEGER PRIMARY KEY,
      server_id  INTEGER NOT NULL REFERENCES servers(id) ON DELETE CASCADE,
      name       TEXT NOT NULL,
      color      TEXT NOT NULL,
      perms      TEXT NOT NULL DEFAULT '',
      position   INTEGER NOT NULL,
      created_at INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS member_roles (
      server_id INTEGER NOT NULL,
      user_id   INTEGER NOT NULL,
      role_id   INTEGER NOT NULL REFERENCES roles(id) ON DELETE CASCADE,
      PRIMARY KEY (role_id, user_id),
      FOREIGN KEY (server_id, user_id) REFERENCES members(server_id, user_id) ON DELETE CASCADE
    );
    CREATE INDEX IF NOT EXISTS member_roles_by_member ON member_roles(server_id, user_id);
    CREATE TABLE IF NOT EXISTS channel_role_access (
      channel_id INTEGER NOT NULL REFERENCES channels(id) ON DELETE CASCADE,
      role_id    INTEGER NOT NULL REFERENCES roles(id) ON DELETE CASCADE,
      PRIMARY KEY (channel_id, role_id)
    );
  `);
  // Burrows from before custom roles get a Moderator role, given to everyone who was a moderator.
  if (!hadRoles) {
    for (const { id } of db.prepare("SELECT id FROM servers WHERE kind = 'burrow'").all() as { id: number }[]) {
      const roleId = addModeratorRole(db, id);
      db.prepare("INSERT INTO member_roles (server_id, user_id, role_id) SELECT server_id, user_id, ? FROM members WHERE server_id = ? AND role = 'mod'").run(roleId, id);
    }
  }
  addChatExtras(db);
  addOrganization(db);
  addVoiceExtras(db);
  addPresence(db);
  addModeration(db);
  addStreaming(db);
  addProfiles(db);
  addMediaSizes(db);
  addHosting(db);
  addExtras(db);
  addIdFloor(db);
  addCasino(db);
  addFishing(db);
  addSafetyReports(db);
  addPushLogins(db);
  addPlanning(db);
  clearDeletedRoomJobs(db);
  hashSessionTokens(db);
  runMigrations(db);
  return db;
}

/**
 * Database changes from here on are numbered, and PRAGMA user_version says how many have run, so each
 * runs exactly once, in order, inside a transaction. Everything above (the add* steps, which check for
 * themselves whether they're needed) is the starting point every database reaches first.
 *
 * To change the database: add a step to the END of this list. Never edit, remove or reorder a step
 * that has shipped, because databases out there have already run it.
 */
export const MIGRATIONS: { why: string; run: (db: Db) => void }[] = [
  { why: 'Start numbering: the schema built by the steps above', run: () => {} },
  // Off sends alerts with no names or message text: Apple and Google carry phone alerts, and
  // can read what's in them.
  { why: 'Message text in alerts, on by default', run: (db) => db.exec('ALTER TABLE users ADD COLUMN alert_text INTEGER NOT NULL DEFAULT 1') },
  // Only a setting: each listener's app does the mixing, and older apps just hear everyone as before.
  { why: 'Spatial sound at a fire, off by default', run: (db) => db.exec('ALTER TABLE channels ADD COLUMN spatial_sound INTEGER NOT NULL DEFAULT 0') },
  // Time capsules: text and files sealed until a day, then opened together at a fire (capsules.ts).
  // Their files wait in attachments with no message, marked with the capsule so nothing clears them out.
  {
    why: 'Time capsules',
    run: (db) => db.exec(`
      CREATE TABLE capsules (
        id         INTEGER PRIMARY KEY,
        server_id  INTEGER NOT NULL REFERENCES servers(id) ON DELETE CASCADE,
        channel_id INTEGER NOT NULL REFERENCES channels(id) ON DELETE CASCADE,
        fire_id    INTEGER REFERENCES channels(id) ON DELETE SET NULL,
        author_id  INTEGER NOT NULL REFERENCES users(id),
        content    TEXT NOT NULL,
        created_at INTEGER NOT NULL,
        opens_at   INTEGER NOT NULL,
        opened_at  INTEGER,
        opened_by  INTEGER REFERENCES users(id) ON DELETE SET NULL,
        message_id INTEGER REFERENCES messages(id) ON DELETE SET NULL
      );
      CREATE INDEX capsules_by_server ON capsules(server_id, opened_at);
      ALTER TABLE attachments ADD COLUMN capsule_id INTEGER REFERENCES capsules(id) ON DELETE CASCADE;
      ALTER TABLE messages ADD COLUMN capsule TEXT;
    `),
  },
  // The hearth league (league.ts): a season a month, and every point given in it.
  { why: 'Hearth league seasons and points', run: (db) => db.exec(`
    ALTER TABLE servers ADD COLUMN league_off INTEGER NOT NULL DEFAULT 0;
    CREATE TABLE league_seasons (
      server_id       INTEGER NOT NULL REFERENCES servers(id) ON DELETE CASCADE,
      month           TEXT NOT NULL, -- YYYY-MM, Eastern
      number          INTEGER NOT NULL,
      champion_id     INTEGER REFERENCES users(id) ON DELETE SET NULL,
      champion_points INTEGER,
      settled         INTEGER NOT NULL DEFAULT 0,
      PRIMARY KEY (server_id, month)
    );
    CREATE TABLE league_points (
      id        INTEGER PRIMARY KEY,
      server_id INTEGER NOT NULL REFERENCES servers(id) ON DELETE CASCADE,
      month     TEXT NOT NULL,
      user_id   INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      source    TEXT NOT NULL, -- games, fishing or casino
      what      TEXT NOT NULL, -- the game, 'derby', 'slots'...
      base      INTEGER NOT NULL, -- before championship night's doubling, which the daily cap counts
      points    INTEGER NOT NULL,
      day       TEXT NOT NULL,
      at        INTEGER NOT NULL
    );
    CREATE INDEX league_points_season ON league_points (server_id, month, user_id);
    CREATE INDEX league_points_day ON league_points (server_id, user_id, day);
  `) },
  // Lanterns (lanterns.ts): lamps that glow while friends are at a fire. token and pair_code are
  // hashes (tokenHash), like logins. fire_ids is a JSON list, used when all_fires is off.
  {
    why: 'Lanterns',
    run: (db) => db.exec(`
      CREATE TABLE lanterns (
        id           INTEGER PRIMARY KEY,
        user_id      INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        name         TEXT NOT NULL,
        token        TEXT UNIQUE,
        pair_code    TEXT UNIQUE,
        pair_until   INTEGER,
        enabled      INTEGER NOT NULL DEFAULT 1,
        light_when   TEXT NOT NULL DEFAULT 'both',
        all_fires    INTEGER NOT NULL DEFAULT 1,
        fire_ids     TEXT NOT NULL DEFAULT '[]',
        brightness   INTEGER NOT NULL DEFAULT 70,
        created_at   INTEGER NOT NULL,
        last_seen_at INTEGER
      );
      CREATE INDEX lanterns_by_user ON lanterns(user_id);
    `),
  },
  // Clips at the fire (tapes.ts): a time clips could be made at a fire (everyone said yes), its clips,
  // and each person's own audio: the last minute or so while it runs, and their part of each clip.
  {
    why: 'Clips at the fire',
    run: (db) => db.exec(`
      CREATE TABLE tapes (
        id          INTEGER PRIMARY KEY,
        server_id   INTEGER NOT NULL REFERENCES servers(id) ON DELETE CASCADE,
        channel_id  INTEGER NOT NULL REFERENCES channels(id) ON DELETE CASCADE,
        started_by  INTEGER REFERENCES users(id) ON DELETE SET NULL,
        state       TEXT NOT NULL,             -- 'taping', 'mixing', 'ready', 'empty', 'failed'
        started_at  INTEGER NOT NULL,
        ended_at    INTEGER,
        duration_ms INTEGER
      );
      CREATE INDEX tapes_channel ON tapes(channel_id, started_at);
      -- Who said yes to being on a tape.
      CREATE TABLE tape_people (
        tape_id INTEGER NOT NULL REFERENCES tapes(id) ON DELETE CASCADE,
        user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        PRIMARY KEY (tape_id, user_id)
      );
      CREATE TABLE tape_clips (
        id         INTEGER PRIMARY KEY,
        tape_id    INTEGER NOT NULL REFERENCES tapes(id) ON DELETE CASCADE,
        made_by    INTEGER REFERENCES users(id) ON DELETE SET NULL,
        start_ms   INTEGER NOT NULL,           -- from the start of the tape
        end_ms     INTEGER NOT NULL,
        state      TEXT NOT NULL,              -- 'cutting', 'ready', 'empty', 'failed'
        file       TEXT,
        created_at INTEGER NOT NULL
      );
      CREATE INDEX tape_clips_tape ON tape_clips(tape_id);
      -- One person's own audio: a stretch their app recorded (clip_id null, deleted within minutes),
      -- or their part of a clip, transcribed one at a time overnight.
      CREATE TABLE tape_audio (
        id             INTEGER PRIMARY KEY,
        tape_id        INTEGER NOT NULL REFERENCES tapes(id) ON DELETE CASCADE,
        clip_id        INTEGER REFERENCES tape_clips(id) ON DELETE CASCADE,
        user_id        INTEGER REFERENCES users(id) ON DELETE SET NULL,
        file           TEXT NOT NULL,
        start_ms       INTEGER NOT NULL,       -- from the start of the tape, or of the clip
        bytes          INTEGER NOT NULL DEFAULT 0,
        transcript     TEXT,                   -- JSON [{ s, e, t }] in ms from start_ms; null until transcribed
        transcribe_tries INTEGER NOT NULL DEFAULT 0
      );
      CREATE INDEX tape_audio_tape ON tape_audio(tape_id);
    `),
  },
  // The movie theater at the fire (theater.ts): each hearth's shelf of movies, the files in uploads/movies.
  {
    why: 'Movies on a hearth\'s shelf',
    run: (db) => db.exec(`
      CREATE TABLE movies (
        id           TEXT PRIMARY KEY,
        server_id    INTEGER NOT NULL REFERENCES servers(id) ON DELETE CASCADE,
        uploader_id  INTEGER REFERENCES users(id) ON DELETE SET NULL,
        name         TEXT NOT NULL,
        size         INTEGER NOT NULL,
        duration     REAL NOT NULL,
        width        INTEGER NOT NULL,
        height       INTEGER NOT NULL,
        created_at   INTEGER NOT NULL,
        last_used_at INTEGER NOT NULL
      );
      CREATE INDEX movies_by_server ON movies(server_id);
    `),
  },
  // A real place to meet for an event, so people going can share where they are on the way (meetup.ts).
  {
    why: 'Meeting places for events',
    run: (db) => db.exec('ALTER TABLE events ADD COLUMN place_name TEXT; ALTER TABLE events ADD COLUMN place_lat REAL; ALTER TABLE events ADD COLUMN place_lng REAL;'),
  },
  // Joint fires (joint-fires.ts). On the host: the codes a fire was opened to other groups with
  // (only their hash), and the guests who came through each. On the other side: the fires a
  // hearth joined, with the code it presents to the host.
  {
    why: 'Joint fires with other Peiskos servers',
    run: (db) => db.exec(`
      CREATE TABLE joint_links (
        id          INTEGER PRIMARY KEY AUTOINCREMENT,
        channel_id  INTEGER NOT NULL REFERENCES channels(id) ON DELETE CASCADE,
        label       TEXT NOT NULL,
        secret_hash TEXT NOT NULL UNIQUE,
        created_by  INTEGER REFERENCES users(id) ON DELETE SET NULL,
        created_at  INTEGER NOT NULL,
        closed_at   INTEGER
      );
      CREATE INDEX joint_links_channel ON joint_links(channel_id);
      CREATE TABLE joint_guests (
        id        INTEGER PRIMARY KEY AUTOINCREMENT,
        link_id   INTEGER NOT NULL REFERENCES joint_links(id) ON DELETE CASCADE,
        remote_id TEXT NOT NULL,
        name      TEXT NOT NULL,
        blocked   INTEGER NOT NULL DEFAULT 0,
        last_seen INTEGER NOT NULL,
        UNIQUE (link_id, remote_id)
      );
      CREATE TABLE joint_fires (
        channel_id INTEGER PRIMARY KEY REFERENCES channels(id) ON DELETE CASCADE,
        origin     TEXT NOT NULL,
        secret     TEXT NOT NULL,
        host_name  TEXT NOT NULL,
        added_by   INTEGER REFERENCES users(id) ON DELETE SET NULL,
        created_at INTEGER NOT NULL
      );
    `),
  },
  // The hearth map (Hearthland): off until a hearth's managers turn it on. Positions on it are
  // only ever kept in memory; a person's look is theirs on every hearth's map.
  { why: 'Hearth map, off by default', run: (db) => db.exec('ALTER TABLE servers ADD COLUMN hearthland INTEGER NOT NULL DEFAULT 0') },
  { why: 'Character look for hearth maps', run: (db) => db.exec('ALTER TABLE users ADD COLUMN look TEXT') },
  // The camp grows (camp.ts): how many builds a hearth's camp has (they stay up once built),
  // the games and fish its people add, and each season's shared goal.
  { why: 'Camp builds, activity and season goals', run: (db) => db.exec(`
    ALTER TABLE servers ADD COLUMN camp_stage INTEGER NOT NULL DEFAULT 0;
    CREATE TABLE camp_activity (
      id        INTEGER PRIMARY KEY,
      server_id INTEGER NOT NULL REFERENCES servers(id) ON DELETE CASCADE,
      kind      TEXT NOT NULL, -- game or fish
      n         INTEGER NOT NULL,
      at        INTEGER NOT NULL
    );
    CREATE INDEX camp_activity_by_hearth ON camp_activity (server_id, kind, at);
    -- Fish caught before the camp existed count toward its builds (at 0, so in no season's goal).
    INSERT INTO camp_activity (server_id, kind, n, at)
      SELECT f.server_id, 'fish', MIN(100000, MAX(0, CAST(json_extract(f.data, '$.stats.caught') AS INTEGER))), 0
      FROM fishing_saves f JOIN servers s ON s.id = f.server_id
      WHERE s.kind = 'burrow' AND json_valid(f.data) AND CAST(json_extract(f.data, '$.stats.caught') AS INTEGER) > 0;
    CREATE TABLE camp_seasons (
      server_id INTEGER NOT NULL REFERENCES servers(id) ON DELETE CASCADE,
      season    TEXT NOT NULL, -- 2026-winter
      goal      INTEGER NOT NULL,
      met_at    INTEGER,
      PRIMARY KEY (server_id, season)
    );
  `) },
  { why: 'Listening to a fire from nearby on the map, on by default', run: (db) => db.exec('ALTER TABLE channels ADD COLUMN listen_nearby INTEGER NOT NULL DEFAULT 1') },
  // The casino's daily claim climbs for a week (casino.ts). The last daily claim moves to its own
  // column, so a top-up for the nearly broke doesn't push the next day's claim back.
  { why: 'Daily casino streaks', run: (db) => db.exec(`
    ALTER TABLE casino_wallets ADD COLUMN streak INTEGER NOT NULL DEFAULT 0;
    ALTER TABLE casino_wallets ADD COLUMN streak_at INTEGER NOT NULL DEFAULT 0;
    UPDATE casino_wallets SET streak_at = free_at;
  `) },
  // Chips on the roulette and craps tables (casino-tables.ts), handed back if the server stops mid-spin.
  { why: 'Chips on roulette and craps tables', run: (db) => db.exec('ALTER TABLE casino_wallets ADD COLUMN in_play INTEGER NOT NULL DEFAULT 0') },
  // A Mines board in progress (casino-solo.ts): its bet, where the mines are and what's turned over.
  { why: 'Mines boards', run: (db) => db.exec('ALTER TABLE casino_wallets ADD COLUMN mines TEXT') },
  // Holiday gifts (gifts.ts): left at someone's seat in a hearth, waiting there until they open it.
  { why: 'Holiday gifts left at a seat', run: (db) => db.exec(`
    CREATE TABLE gifts (
      id         INTEGER PRIMARY KEY,
      server_id  INTEGER NOT NULL REFERENCES servers(id) ON DELETE CASCADE,
      from_id    INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      to_id      INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      kind       TEXT NOT NULL,
      note       TEXT NOT NULL DEFAULT '',
      created_at INTEGER NOT NULL,
      opened_at  INTEGER
    );
    CREATE INDEX gifts_waiting ON gifts (server_id, opened_at);
    CREATE INDEX gifts_by_sender ON gifts (from_id, created_at);
  `) },
  // Casino tournaments (casino-tournaments.ts): scheduled hold 'em and slots at a fire, and who's in.
  { why: 'Casino tournaments', run: (db) => db.exec(`
    CREATE TABLE casino_tournaments (
      id         INTEGER PRIMARY KEY,
      server_id  INTEGER NOT NULL REFERENCES servers(id) ON DELETE CASCADE,
      channel_id INTEGER NOT NULL REFERENCES channels(id) ON DELETE CASCADE,
      game       TEXT NOT NULL, -- holdem or slots
      starts_at  INTEGER NOT NULL,
      buy_in     INTEGER NOT NULL,
      created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
      created_at INTEGER NOT NULL,
      state      TEXT NOT NULL DEFAULT 'open', -- open, running, done, cancelled
      ended_at   INTEGER,
      winner_id  INTEGER REFERENCES users(id) ON DELETE SET NULL
    );
    CREATE INDEX casino_tournaments_by_hearth ON casino_tournaments (server_id, state);
    CREATE TABLE casino_tournament_entries (
      tournament_id INTEGER NOT NULL REFERENCES casino_tournaments(id) ON DELETE CASCADE,
      user_id       INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      joined_at     INTEGER NOT NULL,
      place         INTEGER,
      prize         INTEGER NOT NULL DEFAULT 0,
      score         INTEGER,
      PRIMARY KEY (tournament_id, user_id)
    );
  `) },
  // Around tonight (around.ts): who's up for a fire tonight in a hearth, until their night ends, and
  // when the hearth last got its alert that enough people are.
  { why: 'Around tonight', run: (db) => db.exec(`
    CREATE TABLE around_tonight (
      server_id  INTEGER NOT NULL REFERENCES servers(id) ON DELETE CASCADE,
      user_id    INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      created_at INTEGER NOT NULL,
      until_at   INTEGER NOT NULL,
      PRIMARY KEY (server_id, user_id)
    );
    CREATE TABLE around_alerts (
      server_id INTEGER PRIMARY KEY REFERENCES servers(id) ON DELETE CASCADE,
      sent_at   INTEGER NOT NULL
    );
  `) },
  // The daily puzzle (puzzle.ts): when each person opened and solved a day's puzzle, and the post
  // each hearth gets for the day (messages.puzzle holds its day). A hearth can pick its room or turn it off.
  { why: 'Daily puzzle', run: (db) => db.exec(`
    CREATE TABLE puzzle_results (
      user_id    INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      day        TEXT NOT NULL,
      started_at INTEGER NOT NULL,
      solved_at  INTEGER,
      taps       INTEGER,
      seconds    INTEGER,
      turns      TEXT,
      PRIMARY KEY (user_id, day)
    );
    CREATE INDEX puzzle_results_by_day ON puzzle_results (day, solved_at);
    ALTER TABLE messages ADD COLUMN puzzle TEXT;
    CREATE INDEX messages_puzzle ON messages (puzzle) WHERE puzzle IS NOT NULL;
    ALTER TABLE servers ADD COLUMN puzzle_off INTEGER NOT NULL DEFAULT 0;
    ALTER TABLE servers ADD COLUMN puzzle_channel_id INTEGER REFERENCES channels(id) ON DELETE SET NULL;
  `) },
  // An invite to a call, sent as a direct message (call-invites.ts): which fire, and how to get in.
  { why: 'Call invites in direct messages', run: (db) => db.exec('ALTER TABLE messages ADD COLUMN call_invite TEXT') },
  // Games friends make for the fire (made-games.ts): a format and its cards (JSON), kept in the hearth.
  { why: 'Made games', run: (db) => db.exec(`
    CREATE TABLE made_games (
      id         INTEGER PRIMARY KEY,
      server_id  INTEGER NOT NULL REFERENCES servers(id) ON DELETE CASCADE,
      author_id  INTEGER REFERENCES users(id) ON DELETE SET NULL,
      kind       TEXT NOT NULL,
      title      TEXT NOT NULL,
      cards      TEXT NOT NULL,
      created_at INTEGER NOT NULL,
      updated_at INTEGER NOT NULL
    );
    CREATE INDEX made_games_by_hearth ON made_games (server_id, updated_at);
  `) },
  // Ashwood, the co-op trail game (ashwood.ts): each person's bag of gear, what they use, and the
  // story steps they've done. Bag and steps are JSON lists of names from client/games/ashwood/items.js.
  { why: 'Ashwood saves', run: (db) => db.exec(`
    CREATE TABLE ashwood_saves (
      user_id INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
      bag     TEXT NOT NULL,
      weapon  TEXT NOT NULL,
      charm   TEXT NOT NULL,
      steps   TEXT NOT NULL DEFAULT '[]',
      wins    INTEGER NOT NULL DEFAULT 0
    );
  `) },
  // A hearth's own map layout (map-layout.ts), and a number that goes up each time it's saved so
  // apps know to fetch it again. map_rev stays 0 while the hearth has the standard map.
  { why: 'Hearth map layouts', run: (db) => db.exec(`
    ALTER TABLE servers ADD COLUMN map_layout TEXT;
    ALTER TABLE servers ADD COLUMN map_rev INTEGER NOT NULL DEFAULT 0;
  `) },
  // A private fire (hearthland.ts): nobody on the map hears it, and the people at it hear only each other.
  { why: 'Private fires', run: (db) => db.exec('ALTER TABLE channels ADD COLUMN private_fire INTEGER NOT NULL DEFAULT 0') },
  // Members' cabins on the hearth map (cabins.ts): where (a plot in the layout, or nowhere for now), the outside and the furniture.
  { why: 'Cabins', run: (db) => db.exec(`
    CREATE TABLE cabins (
      id INTEGER PRIMARY KEY,
      server_id INTEGER NOT NULL REFERENCES servers(id) ON DELETE CASCADE,
      owner_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      x INTEGER,
      y INTEGER,
      outside TEXT NOT NULL,
      inside TEXT NOT NULL,
      created_at INTEGER NOT NULL,
      UNIQUE (server_id, owner_id),
      UNIQUE (server_id, x, y)
    );
  `) },
  // Ways in that were missing, so these read whole tables (slower with every message ever sent): what
  // someone wrote, messages by date, pins, 🔥 for Best of, a person's hearths, logins, uploads and alert
  // devices, a hearth's rooms, and what has to go along when a message is deleted.
  { why: 'Indexes for a long history', run: (db) => db.exec(`
    CREATE INDEX messages_by_author ON messages (author_id, id);
    CREATE INDEX messages_by_time ON messages (created_at);
    CREATE INDEX messages_pinned ON messages (channel_id) WHERE pinned_at IS NOT NULL;
    CREATE INDEX reactions_fire ON reactions (message_id) WHERE emoji = '🔥';
    CREATE INDEX members_by_user ON members (user_id);
    CREATE INDEX channels_by_server ON channels (server_id);
    CREATE INDEX sessions_by_user ON sessions (user_id);
    CREATE INDEX push_subs_by_user ON push_subs (user_id);
    CREATE INDEX attachments_by_uploader ON attachments (uploader_id, created_at);
    CREATE INDEX attachments_by_channel ON attachments (channel_id);
    CREATE INDEX saved_by_message ON saved_messages (message_id);
    CREATE INDEX reports_by_message ON reports (message_id);
    CREATE INDEX admin_reports_by_message ON admin_reports (message_id);
    CREATE INDEX capsules_by_message ON capsules (message_id);
  `) },
];

/** Runs the numbered steps this database hasn't had yet. */
export function runMigrations(db: Db, steps = MIGRATIONS) {
  const done = (db.prepare('PRAGMA user_version').get() as { user_version: number }).user_version;
  // A newer Peiskos ran here before (an update rolled back, or a newer backup restored). Its extra
  // steps only ever add to the database, so carry on.
  if (done > steps.length) console.warn(`The database has had ${done} numbered changes, but this Peiskos knows only ${steps.length}.`);
  for (let i = done; i < steps.length; i++) {
    inTransaction(db, () => {
      steps[i].run(db);
      db.exec(`PRAGMA user_version = ${i + 1}`);
    });
  }
}

const hasColumn = (db: Db, table: string, column: string) =>
  (db.prepare(`PRAGMA table_info(${table})`).all() as { name: string }[]).some((c) => c.name === column);
const addColumn = (db: Db, table: string, column: string, type: string) => {
  if (!hasColumn(db, table, column)) db.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${type}`);
};

/** Added with the chat and messages update: pins, saved messages, threads, polls, search and the rest. */
function addChatExtras(db: Db) {
  // Pinned messages, forwarded messages (a JSON note of where it came from), stickers,
  // and whether the author hid its link previews.
  addColumn(db, 'messages', 'pinned_at', 'INTEGER');
  addColumn(db, 'messages', 'pinned_by', 'INTEGER');
  addColumn(db, 'messages', 'forwarded', 'TEXT');
  addColumn(db, 'messages', 'sticker_id', 'INTEGER');
  addColumn(db, 'messages', 'embeds_off', 'INTEGER NOT NULL DEFAULT 0');
  // Pictures hidden until tapped, and recorded voice messages (their length).
  addColumn(db, 'attachments', 'spoiler', 'INTEGER NOT NULL DEFAULT 0');
  // What a picture shows, in words, for screen readers and when it can't load.
  addColumn(db, 'attachments', 'alt', 'TEXT');
  addColumn(db, 'attachments', 'voice_seconds', 'REAL');
  // A thread is a room of kind 'thread' that hangs off one message in another room.
  addColumn(db, 'channels', 'parent_id', 'INTEGER REFERENCES channels(id) ON DELETE CASCADE');
  addColumn(db, 'channels', 'parent_message_id', 'INTEGER REFERENCES messages(id) ON DELETE SET NULL');
  addColumn(db, 'channels', 'created_by', 'INTEGER');
  // "Seen" in direct messages: shown only when both people leave it on.
  addColumn(db, 'users', 'read_receipts', 'INTEGER NOT NULL DEFAULT 1');
  const hadReadState = !!db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'read_state'").get();
  const hadSearch = !!db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'messages_fts'").get();
  db.exec(`
    CREATE UNIQUE INDEX IF NOT EXISTS threads_by_message ON channels(parent_message_id);
    CREATE INDEX IF NOT EXISTS channels_by_parent ON channels(parent_id);
    CREATE TABLE IF NOT EXISTS message_edits (
      message_id INTEGER NOT NULL REFERENCES messages(id) ON DELETE CASCADE,
      content    TEXT NOT NULL,
      edited_at  INTEGER NOT NULL
    );
    CREATE INDEX IF NOT EXISTS message_edits_by_message ON message_edits(message_id);
    -- What someone has typed in a room and not sent yet, so it follows them to their other devices.
    CREATE TABLE IF NOT EXISTS drafts (
      user_id    INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      channel_id INTEGER NOT NULL REFERENCES channels(id) ON DELETE CASCADE,
      content    TEXT NOT NULL,
      updated_at INTEGER NOT NULL,
      PRIMARY KEY (user_id, channel_id)
    );
    CREATE TABLE IF NOT EXISTS saved_messages (
      user_id    INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      message_id INTEGER NOT NULL REFERENCES messages(id) ON DELETE CASCADE,
      saved_at   INTEGER NOT NULL,
      remind_at  INTEGER,
      reminded   INTEGER NOT NULL DEFAULT 0,
      PRIMARY KEY (user_id, message_id)
    );
    CREATE INDEX IF NOT EXISTS saved_by_reminder ON saved_messages(remind_at) WHERE remind_at IS NOT NULL AND reminded = 0;
    -- The newest message each person has read in each room.
    CREATE TABLE IF NOT EXISTS read_state (
      user_id      INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      channel_id   INTEGER NOT NULL REFERENCES channels(id) ON DELETE CASCADE,
      last_read_id INTEGER NOT NULL,
      PRIMARY KEY (user_id, channel_id)
    );
    CREATE TABLE IF NOT EXISTS scheduled_messages (
      id         INTEGER PRIMARY KEY,
      user_id    INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      channel_id INTEGER NOT NULL REFERENCES channels(id) ON DELETE CASCADE,
      content    TEXT NOT NULL,
      reply_to   INTEGER,
      send_at    INTEGER NOT NULL,
      created_at INTEGER NOT NULL
    );
    CREATE INDEX IF NOT EXISTS scheduled_by_time ON scheduled_messages(send_at);
    CREATE TABLE IF NOT EXISTS polls (
      message_id INTEGER PRIMARY KEY REFERENCES messages(id) ON DELETE CASCADE,
      question   TEXT NOT NULL,
      options    TEXT NOT NULL, -- JSON list of answers
      multi      INTEGER NOT NULL DEFAULT 0,
      closes_at  INTEGER,
      ended      INTEGER NOT NULL DEFAULT 0 -- everyone has been told it closed
    );
    CREATE TABLE IF NOT EXISTS poll_votes (
      message_id INTEGER NOT NULL REFERENCES polls(message_id) ON DELETE CASCADE,
      user_id    INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      option     INTEGER NOT NULL,
      PRIMARY KEY (message_id, user_id, option)
    );
    -- Each burrow's own emoji and stickers. The picture lives in uploads/emoji.
    CREATE TABLE IF NOT EXISTS custom_emoji (
      id         INTEGER PRIMARY KEY,
      server_id  INTEGER NOT NULL REFERENCES servers(id) ON DELETE CASCADE,
      name       TEXT NOT NULL,
      kind       TEXT NOT NULL, -- 'emoji' or 'sticker'
      file       TEXT NOT NULL,
      created_by INTEGER,
      created_at INTEGER NOT NULL,
      UNIQUE (server_id, kind, name)
    );
    -- Link previews worked out for a message, in the order the links appear.
    CREATE TABLE IF NOT EXISTS message_embeds (
      message_id INTEGER NOT NULL REFERENCES messages(id) ON DELETE CASCADE,
      position   INTEGER NOT NULL,
      data       TEXT NOT NULL,
      PRIMARY KEY (message_id, position)
    );
    -- Secrets the server makes for itself once, like the key that signs link preview picture links.
    CREATE TABLE IF NOT EXISTS app_secrets (
      name  TEXT PRIMARY KEY,
      value TEXT NOT NULL
    );
    -- Word search over messages, kept in step with the messages table.
    CREATE VIRTUAL TABLE IF NOT EXISTS messages_fts USING fts5(
      content, content='messages', content_rowid='id', tokenize='unicode61 remove_diacritics 2'
    );
    CREATE TRIGGER IF NOT EXISTS messages_fts_insert AFTER INSERT ON messages BEGIN
      INSERT INTO messages_fts(rowid, content) VALUES (new.id, new.content);
    END;
    CREATE TRIGGER IF NOT EXISTS messages_fts_delete AFTER DELETE ON messages BEGIN
      INSERT INTO messages_fts(messages_fts, rowid, content) VALUES ('delete', old.id, old.content);
    END;
    CREATE TRIGGER IF NOT EXISTS messages_fts_update AFTER UPDATE OF content ON messages BEGIN
      INSERT INTO messages_fts(messages_fts, rowid, content) VALUES ('delete', old.id, old.content);
      INSERT INTO messages_fts(rowid, content) VALUES (new.id, new.content);
    END;
  `);
  if (!hadSearch) db.exec("INSERT INTO messages_fts(messages_fts) VALUES ('rebuild')");
  // Everything already in the database counts as read, so nobody starts with a wall of unread rooms.
  if (!hadReadState)
    db.exec(`INSERT OR IGNORE INTO read_state (user_id, channel_id, last_read_id)
             SELECT m.user_id, c.id, COALESCE((SELECT MAX(id) FROM messages WHERE channel_id = c.id), 0)
             FROM members m JOIN channels c ON c.server_id = m.server_id`);
}

/** Added with the rooms, burrows and organization update. */
function addOrganization(db: Db) {
  // Rooms: their place in the list, an optional heading they sit under, a topic line,
  // slow mode, announcement rooms (only some roles post) and archiving.
  addColumn(db, 'channels', 'position', 'INTEGER');
  addColumn(db, 'channels', 'group_id', 'INTEGER REFERENCES room_groups(id) ON DELETE SET NULL');
  addColumn(db, 'channels', 'topic', "TEXT NOT NULL DEFAULT ''");
  addColumn(db, 'channels', 'slow_seconds', 'INTEGER NOT NULL DEFAULT 0');
  addColumn(db, 'channels', 'announce', 'INTEGER NOT NULL DEFAULT 0');
  addColumn(db, 'channels', 'archived_at', 'INTEGER');
  // Burrows: a banner and blurb, a welcome room and rules. Group DMs use the name too.
  addColumn(db, 'servers', 'description', "TEXT NOT NULL DEFAULT ''");
  addColumn(db, 'servers', 'banner', 'TEXT');
  addColumn(db, 'servers', 'welcome_channel_id', 'INTEGER');
  addColumn(db, 'servers', 'rules', "TEXT NOT NULL DEFAULT ''");
  addColumn(db, 'members', 'rules_accepted_at', 'INTEGER');
  // Your own folders of burrows, as JSON: [{ id, name, serverIds }].
  addColumn(db, 'users', 'burrow_folders', "TEXT NOT NULL DEFAULT '[]'");
  db.exec(`
    CREATE TABLE IF NOT EXISTS room_groups (
      id        INTEGER PRIMARY KEY,
      server_id INTEGER NOT NULL REFERENCES servers(id) ON DELETE CASCADE,
      name      TEXT NOT NULL,
      position  INTEGER NOT NULL
    );
    -- Roles that may post in an announcement room (people who manage rooms always can).
    CREATE TABLE IF NOT EXISTS channel_post_roles (
      channel_id INTEGER NOT NULL REFERENCES channels(id) ON DELETE CASCADE,
      role_id    INTEGER NOT NULL REFERENCES roles(id) ON DELETE CASCADE,
      PRIMARY KEY (channel_id, role_id)
    );
    -- Invite links with a time or use limit, on top of each burrow's permanent code.
    CREATE TABLE IF NOT EXISTS invites (
      code       TEXT PRIMARY KEY,
      server_id  INTEGER NOT NULL REFERENCES servers(id) ON DELETE CASCADE,
      created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
      created_at INTEGER NOT NULL,
      expires_at INTEGER,
      max_uses   INTEGER,
      uses       INTEGER NOT NULL DEFAULT 0
    );
    -- How loudly each room or burrow tells you about messages. channel_id 0 is the whole burrow.
    -- level: 'all', 'mentions' or 'none' (null: follow the burrow, or the usual).
    CREATE TABLE IF NOT EXISTS notify_prefs (
      user_id     INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      server_id   INTEGER NOT NULL REFERENCES servers(id) ON DELETE CASCADE,
      channel_id  INTEGER NOT NULL DEFAULT 0,
      level       TEXT,
      muted_until INTEGER, -- -1: until turned back on
      PRIMARY KEY (user_id, server_id, channel_id)
    );
    CREATE TABLE IF NOT EXISTS events (
      id          INTEGER PRIMARY KEY,
      server_id   INTEGER NOT NULL REFERENCES servers(id) ON DELETE CASCADE,
      channel_id  INTEGER REFERENCES channels(id) ON DELETE SET NULL, -- where it happens, if anywhere
      title       TEXT NOT NULL,
      details     TEXT NOT NULL DEFAULT '',
      starts_at   INTEGER NOT NULL,
      created_by  INTEGER REFERENCES users(id) ON DELETE SET NULL,
      created_at  INTEGER NOT NULL,
      reminded    INTEGER NOT NULL DEFAULT 0
    );
    CREATE INDEX IF NOT EXISTS events_by_server ON events(server_id, starts_at);
    CREATE TABLE IF NOT EXISTS event_rsvps (
      event_id INTEGER NOT NULL REFERENCES events(id) ON DELETE CASCADE,
      user_id  INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      status   TEXT NOT NULL, -- 'going', 'maybe' or 'no'
      PRIMARY KEY (event_id, user_id)
    );
  `);
}

/** Added with the voice and Campfire update: seat limits, kept fireside chat, the AFK fire, server mute and the soundboard. */
function addVoiceExtras(db: Db) {
  addColumn(db, 'channels', 'user_limit', 'INTEGER NOT NULL DEFAULT 0'); // seats at a fire; 0 is no limit
  addColumn(db, 'channels', 'keep_chat', 'INTEGER NOT NULL DEFAULT 0'); // fireside chat stays after everyone leaves
  addColumn(db, 'servers', 'afk_channel_id', 'INTEGER'); // where idle people are moved
  addColumn(db, 'servers', 'afk_minutes', 'INTEGER NOT NULL DEFAULT 15');
  addColumn(db, 'members', 'voice_muted', 'INTEGER NOT NULL DEFAULT 0'); // muted for everyone by a moderator
  db.exec(`
    -- Fireside chat for fires that keep it; other fires keep theirs in memory only.
    CREATE TABLE IF NOT EXISTS fireside_messages (
      id         INTEGER PRIMARY KEY,
      channel_id INTEGER NOT NULL REFERENCES channels(id) ON DELETE CASCADE,
      user_id    INTEGER REFERENCES users(id) ON DELETE SET NULL,
      author     TEXT NOT NULL,
      content    TEXT NOT NULL,
      created_at INTEGER NOT NULL
    );
    CREATE INDEX IF NOT EXISTS fireside_by_channel ON fireside_messages(channel_id, id);
    -- Short clips anyone at a burrow's fire can play for everyone there.
    CREATE TABLE IF NOT EXISTS sounds (
      id         INTEGER PRIMARY KEY,
      server_id  INTEGER NOT NULL REFERENCES servers(id) ON DELETE CASCADE,
      name       TEXT NOT NULL,
      emoji      TEXT NOT NULL DEFAULT '',
      file       TEXT NOT NULL,
      created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
      created_at INTEGER NOT NULL
    );
  `);
}

/** Added with the notifications and presence update: status, push, the mentions inbox, quiet hours and email. */
function addPresence(db: Db) {
  addColumn(db, 'users', 'status', "TEXT NOT NULL DEFAULT 'online'"); // 'online', 'away' or 'dnd'
  addColumn(db, 'users', 'status_text', 'TEXT');
  addColumn(db, 'users', 'status_emoji', 'TEXT');
  addColumn(db, 'users', 'status_until', 'INTEGER'); // when the custom status clears itself
  addColumn(db, 'users', 'quiet_start', 'INTEGER'); // minutes after midnight, in time_zone
  addColumn(db, 'users', 'quiet_end', 'INTEGER');
  addColumn(db, 'users', 'time_zone', 'TEXT');
  addColumn(db, 'users', 'email', 'TEXT');
  addColumn(db, 'users', 'email_verified', 'INTEGER NOT NULL DEFAULT 0');
  addColumn(db, 'users', 'email_code', 'TEXT');
  addColumn(db, 'users', 'email_code_expires', 'INTEGER');
  addColumn(db, 'users', 'reset_code', 'TEXT'); // sha256 of the emailed code for a forgotten password
  addColumn(db, 'users', 'reset_expires', 'INTEGER');
  addColumn(db, 'users', 'reset_tries', 'INTEGER NOT NULL DEFAULT 0');
  addColumn(db, 'messages', 'pings', 'TEXT'); // {"everyone":1,"here":1,"roles":[ids]} when the author may ping those
  const hadMentions = !!db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'mentions'").get();
  db.exec(`
    -- Phones and browsers that get alerts while Peiskos is closed.
    CREATE TABLE IF NOT EXISTS push_subs (
      id         INTEGER PRIMARY KEY,
      user_id    INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      endpoint   TEXT NOT NULL UNIQUE,
      p256dh     TEXT NOT NULL,
      auth       TEXT NOT NULL,
      created_at INTEGER NOT NULL
    );
    -- Who each message is for: @name, a reply, @everyone, @here or one of their roles.
    CREATE TABLE IF NOT EXISTS mentions (
      message_id INTEGER NOT NULL REFERENCES messages(id) ON DELETE CASCADE,
      user_id    INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      PRIMARY KEY (message_id, user_id)
    );
    CREATE INDEX IF NOT EXISTS mentions_by_user ON mentions(user_id, message_id);
    -- Emails about missed mentions were dropped for password resets.
    DROP TABLE IF EXISTS missed_mentions;
  `);
  for (const col of ['email_mentions', 'last_mention_email'])
    if ((db.prepare('SELECT 1 FROM pragma_table_info(?) WHERE name = ?').get('users', col))) db.exec(`ALTER TABLE users DROP COLUMN ${col}`);
  if (hadMentions) return;
  // Older messages: @names and replies, so the inbox starts full.
  const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const add = db.prepare('INSERT OR IGNORE INTO mentions (message_id, user_id) VALUES (?, ?)');
  const servers = db.prepare("SELECT id FROM servers WHERE kind = 'burrow'").all() as { id: number }[];
  for (const { id } of servers) {
    const members = db.prepare('SELECT u.id, u.username FROM members m JOIN users u ON u.id = m.user_id WHERE m.server_id = ?').all(id) as { id: number; username: string }[];
    const named = members.map((m) => ({ id: m.id, re: new RegExp(`@${escape(m.username)}\\b`, 'i') }));
    const rows = db
      .prepare(
        `SELECT m.id, m.author_id AS author, m.content, r.author_id AS repliedTo FROM messages m JOIN channels c ON c.id = m.channel_id
         LEFT JOIN messages r ON r.id = m.reply_to WHERE c.server_id = ? AND (m.content LIKE '%@%' OR m.reply_to IS NOT NULL)`,
      )
      .all(id) as { id: number; author: number | null; content: string; repliedTo: number | null }[];
    for (const row of rows) {
      for (const n of named) if (n.id !== row.author && n.re.test(row.content)) add.run(row.id, n.id);
      if (row.repliedTo && row.repliedTo !== row.author && members.some((m) => m.id === row.repliedTo)) add.run(row.id, row.repliedTo);
    }
  }
}

function addModeration(db: Db) {
  addColumn(db, 'members', 'timeout_until', 'INTEGER'); // can't write or talk until then
  addColumn(db, 'roles', 'upload_mb', 'INTEGER'); // largest upload for this role; null = the server's limit, 0 = none
  addColumn(db, 'servers', 'upload_mb', 'INTEGER'); // the same for people with no role that says otherwise
  addColumn(db, 'servers', 'word_filter', 'TEXT'); // {"words":[...],"action":"block"|"flag"}
  const hadAudit = !!db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'audit_log'").get();
  db.exec(`
    -- Who removed, banned, deleted or changed what in a burrow, and when.
    CREATE TABLE IF NOT EXISTS audit_log (
      id         INTEGER PRIMARY KEY,
      server_id  INTEGER NOT NULL REFERENCES servers(id) ON DELETE CASCADE,
      actor_id   INTEGER REFERENCES users(id) ON DELETE SET NULL,
      action     TEXT NOT NULL,
      target_id  INTEGER REFERENCES users(id) ON DELETE SET NULL,
      detail     TEXT NOT NULL DEFAULT '',
      created_at INTEGER NOT NULL
    );
    CREATE INDEX IF NOT EXISTS audit_by_server ON audit_log(server_id, id);
    -- Messages someone (or the word filter) flagged for the people who look after the burrow.
    CREATE TABLE IF NOT EXISTS reports (
      id          INTEGER PRIMARY KEY,
      server_id   INTEGER NOT NULL REFERENCES servers(id) ON DELETE CASCADE,
      message_id  INTEGER REFERENCES messages(id) ON DELETE SET NULL,
      channel_id  INTEGER,
      author_id   INTEGER REFERENCES users(id) ON DELETE SET NULL,
      content     TEXT NOT NULL DEFAULT '',
      reporter_id INTEGER REFERENCES users(id) ON DELETE SET NULL, -- null: the word filter
      reason      TEXT NOT NULL DEFAULT '',
      created_at  INTEGER NOT NULL,
      resolved_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
      resolved_at INTEGER
    );
    CREATE INDEX IF NOT EXISTS reports_open ON reports(server_id, resolved_at);
    -- Roles that can read a room but not write in it.
    CREATE TABLE IF NOT EXISTS channel_read_only (
      channel_id INTEGER NOT NULL REFERENCES channels(id) ON DELETE CASCADE,
      role_id    INTEGER NOT NULL REFERENCES roles(id) ON DELETE CASCADE,
      PRIMARY KEY (channel_id, role_id)
    );
  `);
  if (hadAudit) return;
  // The new switches split off older ones, so roles keep doing what they could.
  const roles = db.prepare('SELECT id, perms FROM roles').all() as { id: number; perms: string }[];
  const add = db.prepare('UPDATE roles SET perms = ? WHERE id = ?');
  for (const r of roles) {
    const perms = new Set(r.perms.split(',').filter(Boolean));
    if (perms.has('messages')) perms.add('pin');
    if (perms.has('burrow')) perms.add('invites');
    if (perms.has('remove')) perms.add('timeout');
    if (perms.has('ban')) perms.add('audit');
    add.run([...perms].join(','), r.id);
  }
}

/** Added with the video and streaming update: "is live" announcements. */
function addStreaming(db: Db) {
  // The text room where "someone is live" is posted (null: not announced).
  addColumn(db, 'servers', 'live_channel_id', 'INTEGER REFERENCES channels(id) ON DELETE SET NULL');
  // A go-live announcement: JSON { voiceChannelId, endedAt }.
  addColumn(db, 'messages', 'live', 'TEXT');
}

/** Nobody is still live after a restart. Only the server calls this (not tools like reset-link, which open the database beside it). */
export function endLiveStreams(db: Db) {
  db.prepare(`UPDATE messages SET live = json_set(live, '$.endedAt', ?) WHERE live IS NOT NULL AND json_extract(live, '$.endedAt') IS NULL`).run(Date.now());
}

/** Added with the profiles, friends and DMs update. */
function addProfiles(db: Db) {
  addColumn(db, 'users', 'display_name', 'TEXT'); // shown instead of the username when set
  addColumn(db, 'users', 'bio', "TEXT NOT NULL DEFAULT ''");
  addColumn(db, 'users', 'banner', 'TEXT'); // picture file in uploads/avatars
  addColumn(db, 'users', 'accent', 'TEXT'); // '#rrggbb' for the profile card
  addColumn(db, 'users', 'totp_secret', 'TEXT'); // two-step login, when on
  addColumn(db, 'users', 'totp_pending', 'TEXT'); // being set up, not on yet
  addColumn(db, 'users', 'totp_last_step', 'INTEGER NOT NULL DEFAULT -1'); // so a code can't be used twice
  addColumn(db, 'users', 'recovery_codes', "TEXT NOT NULL DEFAULT '[]'"); // sha256 of each unused one
  addColumn(db, 'users', 'reset_link', 'TEXT'); // sha256 of a reset link made by whoever runs the server
  addColumn(db, 'users', 'reset_link_expires', 'INTEGER');
  addColumn(db, 'users', 'deleted_at', 'INTEGER');
  addColumn(db, 'members', 'nickname', 'TEXT'); // your name in one burrow
  addColumn(db, 'members', 'pinned_fire_id', 'INTEGER'); // the fire you keep at the top; null (or one you can't see) = the first you can
  addColumn(db, 'members', 'shown_role_id', 'INTEGER'); // the role you show in the member list; null (or one you lost) = your top one
  addColumn(db, 'sessions', 'device', 'TEXT'); // the browser or app's user agent
  addColumn(db, 'sessions', 'ip', 'TEXT');
  db.exec(`
    -- A friend request, or (once accepted_at is set) a friendship. user_a < user_b.
    CREATE TABLE IF NOT EXISTS friends (
      user_a       INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      user_b       INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      requested_by INTEGER NOT NULL,
      created_at   INTEGER NOT NULL,
      accepted_at  INTEGER,
      PRIMARY KEY (user_a, user_b)
    );
    CREATE INDEX IF NOT EXISTS friends_by_b ON friends(user_b);
    CREATE TABLE IF NOT EXISTS blocks (
      user_id    INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      blocked_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      created_at INTEGER NOT NULL,
      PRIMARY KEY (user_id, blocked_id)
    );
    CREATE INDEX IF NOT EXISTS blocks_by_blocked ON blocks(blocked_id);
    CREATE TABLE IF NOT EXISTS passkeys (
      id           TEXT PRIMARY KEY, -- the credential id, base64url
      user_id      INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      name         TEXT NOT NULL,
      public_key   TEXT NOT NULL, -- JWK
      alg          INTEGER NOT NULL,
      sign_count   INTEGER NOT NULL DEFAULT 0,
      created_at   INTEGER NOT NULL,
      last_used_at INTEGER
    );
    CREATE INDEX IF NOT EXISTS passkeys_by_user ON passkeys(user_id);
  `);
}

/** Every new burrow starts with a Moderator role, which the host can change or delete. */
export function addModeratorRole(db: Db, serverId: number) {
  const r = db
    .prepare("INSERT INTO roles (server_id, name, color, perms, position, created_at) VALUES (?, 'Moderator', '#4f8a5b', 'rooms,messages,remove,ban,voice,everyone,pin,invites,timeout,audit', 1, ?)")
    .run(serverId, Date.now());
  return Number(r.lastInsertRowid);
}

/** Added with the speed and reliability update: picture and video sizes, and video thumbnails. */
function addMediaSizes(db: Db) {
  // Known before a picture or video loads, so its space is kept and the chat doesn't jump.
  addColumn(db, 'attachments', 'width', 'INTEGER');
  addColumn(db, 'attachments', 'height', 'INTEGER');
  // A small still from a video, stored next to it as <id>.thumb.
  addColumn(db, 'attachments', 'thumb', 'INTEGER NOT NULL DEFAULT 0');
}

/** Added with the hosting, admin and security update: signup links, bots, webhooks and error reports. */
function addHosting(db: Db) {
  // Bots are accounts that log in with a token instead of a password, made for one burrow.
  addColumn(db, 'users', 'bot', 'INTEGER NOT NULL DEFAULT 0');
  addColumn(db, 'users', 'bot_server_id', 'INTEGER REFERENCES servers(id) ON DELETE SET NULL');
  db.exec(`
    -- Settings the host changes on the admin page: { signup_mode: 'open' | 'code' | 'links' }.
    CREATE TABLE IF NOT EXISTS app_settings (
      key   TEXT PRIMARY KEY,
      value TEXT NOT NULL
    );
    -- One-time (or few-time) links to sign up with, made on the admin page.
    CREATE TABLE IF NOT EXISTS signup_links (
      code       TEXT PRIMARY KEY,
      note       TEXT NOT NULL DEFAULT '',
      created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
      created_at INTEGER NOT NULL,
      expires_at INTEGER,
      max_uses   INTEGER NOT NULL DEFAULT 1,
      uses       INTEGER NOT NULL DEFAULT 0
    );
    -- A web address other services post to, which writes in one room as its own bot account.
    CREATE TABLE IF NOT EXISTS webhooks (
      id         INTEGER PRIMARY KEY,
      server_id  INTEGER NOT NULL REFERENCES servers(id) ON DELETE CASCADE,
      channel_id INTEGER NOT NULL REFERENCES channels(id) ON DELETE CASCADE,
      user_id    INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      token_hash TEXT NOT NULL,
      created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
      created_at INTEGER NOT NULL
    );
    CREATE INDEX IF NOT EXISTS webhooks_by_server ON webhooks(server_id);
    -- Crashes in people's apps, the same one counted once.
    -- What people sent with Send feedback, for whoever runs the server. The screenshot is a small JPEG or PNG.
    CREATE TABLE IF NOT EXISTS feedback (
      id         INTEGER PRIMARY KEY,
      user_id    INTEGER REFERENCES users(id) ON DELETE SET NULL,
      text       TEXT NOT NULL,
      app        TEXT NOT NULL DEFAULT '',
      picture    BLOB,
      created_at INTEGER NOT NULL,
      done_at    INTEGER
    );
    CREATE TABLE IF NOT EXISTS client_errors (
      id       INTEGER PRIMARY KEY,
      hash     TEXT NOT NULL UNIQUE,
      message  TEXT NOT NULL,
      stack    TEXT NOT NULL DEFAULT '',
      where_at TEXT NOT NULL DEFAULT '',
      app      TEXT NOT NULL DEFAULT '',
      user_id  INTEGER REFERENCES users(id) ON DELETE SET NULL,
      first_at INTEGER NOT NULL,
      last_at  INTEGER NOT NULL,
      count    INTEGER NOT NULL DEFAULT 1
    );
  `);
}

/** Added with the fun extras: birthdays, the message of the day, time at the fire and its decorations. */
function addExtras(db: Db) {
  addColumn(db, 'users', 'birthday', 'TEXT'); // 'MM-DD', shown to people they share a hearth with
  addColumn(db, 'users', 'fire_item', 'TEXT'); // what sits by their seat at the fire, unlocked by time there
  addColumn(db, 'servers', 'fire_look', 'TEXT'); // the hearth's fire, unlocked by everyone's time there
  addColumn(db, 'servers', 'sky_look', 'TEXT'); // the sky above it, unlocked the same way
  // The northern lights were a fire before they moved up into the sky.
  db.exec("UPDATE servers SET sky_look = 'aurora', fire_look = NULL WHERE fire_look = 'aurora'");
  db.exec(`
    -- Time spent at fires (voice rooms), for decorations and the year in review. ended_at is kept
    -- up to date while someone is still there, so a restart loses at most a minute.
    CREATE TABLE IF NOT EXISTS voice_time (
      id         INTEGER PRIMARY KEY,
      user_id    INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      server_id  INTEGER NOT NULL REFERENCES servers(id) ON DELETE CASCADE,
      channel_id INTEGER REFERENCES channels(id) ON DELETE SET NULL,
      started_at INTEGER NOT NULL,
      ended_at   INTEGER NOT NULL
    );
    CREATE INDEX IF NOT EXISTS voice_time_by_user ON voice_time(user_id);
    CREATE INDEX IF NOT EXISTS voice_time_by_server ON voice_time(server_id, started_at);
    -- A hearth's messages of the day: one is shown each day, in turn.
    CREATE TABLE IF NOT EXISTS motd (
      id         INTEGER PRIMARY KEY,
      server_id  INTEGER NOT NULL REFERENCES servers(id) ON DELETE CASCADE,
      text       TEXT NOT NULL DEFAULT '',
      picture    TEXT, -- a file in uploads/burrow-pictures
      created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
      created_at INTEGER NOT NULL
    );
    CREATE INDEX IF NOT EXISTS motd_by_server ON motd(server_id, id);
  `);
}

/**
 * SQLite hands the newest message's id to the next one once it's deleted, so "delete my typo,
 * send the fixed one" gave the new message an id people had already read past. The highest id
 * ever deleted is kept here, and new messages are numbered above it (see postMessage).
 */
function addIdFloor(db: Db) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS id_floor (
      name  TEXT PRIMARY KEY,
      value INTEGER NOT NULL
    );
    CREATE TRIGGER IF NOT EXISTS messages_id_floor AFTER DELETE ON messages BEGIN
      INSERT INTO id_floor (name, value) VALUES ('messages', old.id)
        ON CONFLICT(name) DO UPDATE SET value = MAX(value, excluded.value);
    END;
  `);
}

/**
 * The casino (games at the fire): everyone's chips, and what they've opened from cases. at_table is what someone has at a poker table, given back if the server restarts;
 * blackjack is their hand as it stands.
 */
function addCasino(db: Db) {
  // Chips, skins and the collection book belong to a hearth (2026-10-23): what someone has in one
  // hearth can't be used in another. Tables from before then get moved over below.
  const cols = (table: string) => (db.prepare(`PRAGMA table_info(${table})`).all() as { name: string }[]).map((c) => c.name);
  const shared = cols('casino_wallets').length > 0 && !cols('casino_wallets').includes('server_id');
  if (shared) {
    db.exec('DROP INDEX IF EXISTS casino_items_by_user');
    for (const t of ['casino_wallets', 'casino_items', 'casino_found']) if (cols(t).length) db.exec(`ALTER TABLE ${t} RENAME TO ${t}_shared`);
  }
  db.exec(`
    CREATE TABLE IF NOT EXISTS casino_wallets (
      user_id    INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      server_id  INTEGER NOT NULL REFERENCES servers(id) ON DELETE CASCADE,
      chips      INTEGER NOT NULL,
      at_table   INTEGER NOT NULL DEFAULT 0,
      in_battle  INTEGER NOT NULL DEFAULT 0,
      blackjack  TEXT,
      free_at    INTEGER NOT NULL DEFAULT 0,
      created_at INTEGER NOT NULL,
      PRIMARY KEY (user_id, server_id)
    );
    CREATE TABLE IF NOT EXISTS casino_items (
      id         INTEGER PRIMARY KEY,
      user_id    INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      server_id  INTEGER NOT NULL REFERENCES servers(id) ON DELETE CASCADE,
      skin_id    TEXT NOT NULL,
      float      REAL NOT NULL,
      stattrak   INTEGER NOT NULL DEFAULT 0,
      value      INTEGER NOT NULL,
      created_at INTEGER NOT NULL
    );
    CREATE INDEX IF NOT EXISTS casino_items_by_user ON casino_items(user_id, server_id, id);
    -- The collection book: every skin someone has ever unboxed, kept after they sell it.
    CREATE TABLE IF NOT EXISTS casino_found (
      user_id    INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      server_id  INTEGER NOT NULL REFERENCES servers(id) ON DELETE CASCADE,
      skin_id    TEXT NOT NULL,
      count      INTEGER NOT NULL,
      best_float REAL NOT NULL,
      stattrak   INTEGER NOT NULL DEFAULT 0,
      first_at   INTEGER NOT NULL,
      PRIMARY KEY (user_id, server_id, skin_id)
    );
  `);
  if (shared) moveCasinoToHearths(db, cols);
  addColumn(db, 'casino_items', 'locked', 'INTEGER NOT NULL DEFAULT 0'); // locked skins can't be sold, traded up or upgraded
  addColumn(db, 'casino_wallets', 'pet', 'TEXT'); // the premium pet they have by their seat at this hearth's fires
  addColumn(db, 'casino_wallets', 'backdrop', 'TEXT'); // the backdrop they see behind this hearth's fires
  addColumn(db, 'casino_wallets', 'seat', 'TEXT'); // what they sit on at this hearth's fires (null: a tree stump)
  addColumn(db, 'servers', 'backdrop', 'TEXT'); // a backdrop someone who can edit the hearth put up for everyone
  db.exec(`
    -- Premium pets someone bought with a hearth's chips.
    CREATE TABLE IF NOT EXISTS casino_pets (
      user_id   INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      server_id INTEGER NOT NULL REFERENCES servers(id) ON DELETE CASCADE,
      pet_id    TEXT NOT NULL,
      bought_at INTEGER NOT NULL,
      PRIMARY KEY (user_id, server_id, pet_id)
    );
    -- Seats someone bought with a hearth's chips.
    CREATE TABLE IF NOT EXISTS casino_seats (
      user_id   INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      server_id INTEGER NOT NULL REFERENCES servers(id) ON DELETE CASCADE,
      seat_id   TEXT NOT NULL,
      bought_at INTEGER NOT NULL,
      PRIMARY KEY (user_id, server_id, seat_id)
    );
    -- Backdrops someone bought with a hearth's chips.
    CREATE TABLE IF NOT EXISTS casino_backdrops (
      user_id     INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      server_id   INTEGER NOT NULL REFERENCES servers(id) ON DELETE CASCADE,
      backdrop_id TEXT NOT NULL,
      bought_at   INTEGER NOT NULL,
      PRIMARY KEY (user_id, server_id, backdrop_id)
    );
    -- Every skin out of a case (opened alone or in a battle), for the day's top pulls. Kept a few days.
    CREATE TABLE IF NOT EXISTS casino_pulls (
      id        INTEGER PRIMARY KEY,
      server_id INTEGER NOT NULL REFERENCES servers(id) ON DELETE CASCADE,
      user_id   INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      skin_id   TEXT NOT NULL,
      float     REAL NOT NULL,
      stattrak  INTEGER NOT NULL DEFAULT 0,
      value     INTEGER NOT NULL,
      at        INTEGER NOT NULL
    );
    CREATE INDEX IF NOT EXISTS casino_pulls_by_hearth ON casino_pulls(server_id, at);
  `);
  // The book started 2026-10-23; skins opened before then count if they're still in someone's inventory.
  inTransaction(db, () => {
    if (db.prepare("SELECT 1 FROM app_secrets WHERE name = 'casino_found_backfill'").get()) return;
    db.prepare(
      `INSERT OR IGNORE INTO casino_found (user_id, server_id, skin_id, count, best_float, stattrak, first_at)
       SELECT user_id, server_id, skin_id, COUNT(*), MIN(float), MAX(stattrak), MIN(created_at) FROM casino_items GROUP BY user_id, server_id, skin_id`,
    ).run();
    db.prepare("INSERT INTO app_secrets (name, value) VALUES ('casino_found_backfill', ?)").run(String(Date.now()));
  });
  // 2026-10-22: the slots paid too little, so everyone starts over with 10,000 chips (once). Cases and skins stay;
  // a blackjack hand in play is dropped, and nobody is at a poker table while the server starts.
  inTransaction(db, () => {
    if (db.prepare("SELECT 1 FROM app_secrets WHERE name = 'casino_reset_2026_10'").get()) return;
    db.prepare('UPDATE casino_wallets SET chips = 10000, at_table = 0, blackjack = NULL').run();
    db.prepare("INSERT INTO app_secrets (name, value) VALUES ('casino_reset_2026_10', ?)").run(String(Date.now()));
  });
}

/** Fireside Angler (fishing.ts): each person's save in each hearth, as the game's own JSON. rev counts saves, so two devices can't overwrite each other. */
function addFishing(db: Db) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS fishing_saves (
      user_id   INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      server_id INTEGER NOT NULL REFERENCES servers(id) ON DELETE CASCADE,
      data      TEXT NOT NULL,
      rev       INTEGER NOT NULL,
      saved_at  INTEGER NOT NULL,
      PRIMARY KEY (user_id, server_id)
    );
    -- Each person's biggest catch of the day in each hearth, for the day's leaderboard.
    CREATE TABLE IF NOT EXISTS fishing_best (
      server_id INTEGER NOT NULL REFERENCES servers(id) ON DELETE CASCADE,
      user_id   INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      day       TEXT NOT NULL,
      fish      TEXT NOT NULL,
      size      REAL NOT NULL,
      score     INTEGER NOT NULL,
      stars     INTEGER NOT NULL,
      giant     INTEGER NOT NULL,
      idle      INTEGER NOT NULL,
      caught_at INTEGER NOT NULL,
      PRIMARY KEY (server_id, day, user_id)
    );
    -- The weekly derby in each hearth: one species at one water, Monday to Sunday Eastern.
    CREATE TABLE IF NOT EXISTS fishing_derby (
      server_id INTEGER NOT NULL REFERENCES servers(id) ON DELETE CASCADE,
      week      TEXT NOT NULL,
      pond      TEXT NOT NULL,
      fish      TEXT NOT NULL,
      settled   INTEGER NOT NULL DEFAULT 0,
      lead_said INTEGER NOT NULL DEFAULT 0,
      PRIMARY KEY (server_id, week)
    );
    -- Each person's longest derby fish of the week (by hand), and where they finished once it closed.
    CREATE TABLE IF NOT EXISTS fishing_derby_entries (
      server_id INTEGER NOT NULL REFERENCES servers(id) ON DELETE CASCADE,
      week      TEXT NOT NULL,
      user_id   INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      size      REAL NOT NULL,
      score     INTEGER NOT NULL,
      stars     INTEGER NOT NULL,
      caught_at INTEGER NOT NULL,
      place     INTEGER,
      PRIMARY KEY (server_id, week, user_id)
    );
  `);
  // The derby is won by the most perfect (5-star) catches of the week's fish; the longest one breaks ties.
  addColumn(db, 'fishing_derby_entries', 'perfect', 'INTEGER NOT NULL DEFAULT 0');
  addColumn(db, 'fishing_derby_entries', 'perfect_at', 'INTEGER NOT NULL DEFAULT 0');
}

/**
 * Reports sent to whoever runs the server (Report to Peiskos), from any message, DMs included.
 * Hearth reports to moderators stay in reports. content keeps the message's text even after it's deleted.
 */
function addSafetyReports(db: Db) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS admin_reports (
      id          INTEGER PRIMARY KEY,
      message_id  INTEGER REFERENCES messages(id) ON DELETE SET NULL,
      channel_id  INTEGER,
      place       TEXT NOT NULL DEFAULT '',
      author_id   INTEGER REFERENCES users(id) ON DELETE SET NULL,
      content     TEXT NOT NULL DEFAULT '',
      files       INTEGER NOT NULL DEFAULT 0,
      reporter_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
      category    TEXT NOT NULL,
      reason      TEXT NOT NULL DEFAULT '',
      created_at  INTEGER NOT NULL,
      resolved_at INTEGER,
      resolved_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
      outcome     TEXT -- 'deleted' or 'dismissed'
    );
    CREATE INDEX IF NOT EXISTS admin_reports_open ON admin_reports(resolved_at, id);
  `);
}

/**
 * When the casino was one balance per person, everyone's chips, skins and book move to the first
 * hearth they joined (not a DM). Every other hearth starts them fresh. Chips that were at a table or
 * in a battle go back into the balance.
 */
function moveCasinoToHearths(db: Db, cols: (table: string) => string[]) {
  const home = `(SELECT m.server_id FROM members m JOIN servers s ON s.id = m.server_id
    WHERE m.user_id = t.user_id AND s.kind != 'dm' ORDER BY m.joined_at, m.server_id LIMIT 1)`;
  const inBattle = cols('casino_wallets_shared').includes('in_battle') ? ' + t.in_battle' : '';
  inTransaction(db, () => {
    db.exec(`
      INSERT INTO casino_wallets (user_id, server_id, chips, blackjack, free_at, created_at)
        SELECT t.user_id, ${home} AS home, t.chips + t.at_table${inBattle}, t.blackjack, t.free_at, t.created_at
        FROM casino_wallets_shared t WHERE home IS NOT NULL;
      INSERT INTO casino_items (id, user_id, server_id, skin_id, float, stattrak, value, created_at)
        SELECT t.id, t.user_id, ${home} AS home, t.skin_id, t.float, t.stattrak, t.value, t.created_at
        FROM casino_items_shared t WHERE home IS NOT NULL;
    `);
    if (cols('casino_found_shared').length)
      db.exec(`INSERT INTO casino_found (user_id, server_id, skin_id, count, best_float, stattrak, first_at)
        SELECT t.user_id, ${home} AS home, t.skin_id, t.count, t.best_float, t.stattrak, t.first_at
        FROM casino_found_shared t WHERE home IS NOT NULL`);
    for (const t of ['casino_wallets', 'casino_items', 'casino_found']) db.exec(`DROP TABLE IF EXISTS ${t}_shared`);
  });
}

/**
 * Which login turned on each device's alerts, so logging out (or being signed out from another
 * device, or changing the password) also stops that device's alerts, which show message text.
 * Devices set up before this have no login on record, so they're dropped once: the app and the
 * web page sign their device up again each time they open while logged in, now with their login.
 */
/**
 * A deleted room used to stay the welcome room, AFK fire or someone's pinned fire, and because room
 * ids are used again, the next room made took that job over. Rooms are now cleared from those when
 * deleted; this tidies up ones deleted before that.
 */
function clearDeletedRoomJobs(db: Db) {
  db.exec(`
    UPDATE servers SET welcome_channel_id = NULL WHERE welcome_channel_id IS NOT NULL AND welcome_channel_id NOT IN (SELECT id FROM channels);
    UPDATE servers SET afk_channel_id = NULL WHERE afk_channel_id IS NOT NULL AND afk_channel_id NOT IN (SELECT id FROM channels);
    UPDATE members SET pinned_fire_id = NULL WHERE pinned_fire_id IS NOT NULL AND pinned_fire_id NOT IN (SELECT id FROM channels);
  `);
}

function addPushLogins(db: Db) {
  if (!hasColumn(db, 'push_subs', 'session')) {
    addColumn(db, 'push_subs', 'session', 'TEXT');
    db.exec('DELETE FROM push_subs');
  }
  db.exec(`
    CREATE INDEX IF NOT EXISTS push_subs_session ON push_subs (session);
    CREATE TRIGGER IF NOT EXISTS sessions_push_subs AFTER DELETE ON sessions BEGIN
      DELETE FROM push_subs WHERE session = old.token;
    END;
  `);
}

/** Added with planning together: "when works?" polls that become events. */
function addPlanning(db: Db) {
  addColumn(db, 'polls', 'times', 'TEXT'); // a "when works?" poll: JSON list of times (ms) instead of answers
  addColumn(db, 'polls', 'event_id', 'INTEGER'); // the event it became
  db.exec(`
    -- A checklist in a room (who's bringing what), on its message. Anyone in the room can add to it and tick things off.
    CREATE TABLE IF NOT EXISTS lists (
      message_id INTEGER PRIMARY KEY REFERENCES messages(id) ON DELETE CASCADE,
      title      TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS list_items (
      id         INTEGER PRIMARY KEY,
      message_id INTEGER NOT NULL REFERENCES lists(message_id) ON DELETE CASCADE,
      text       TEXT NOT NULL,
      added_by   INTEGER REFERENCES users(id) ON DELETE SET NULL,
      done_by    INTEGER REFERENCES users(id) ON DELETE SET NULL,
      done_at    INTEGER
    );
    CREATE INDEX IF NOT EXISTS list_items_by_list ON list_items(message_id);
    -- Fireside Trivia: which questions each hearth has had (so rounds bring new ones), and its own questions.
    CREATE TABLE IF NOT EXISTS trivia_seen (
      server_id   INTEGER NOT NULL REFERENCES servers(id) ON DELETE CASCADE,
      question_id TEXT NOT NULL,
      seen_at     INTEGER NOT NULL,
      PRIMARY KEY (server_id, question_id)
    );
    CREATE TABLE IF NOT EXISTS trivia_own (
      id         INTEGER PRIMARY KEY,
      server_id  INTEGER NOT NULL REFERENCES servers(id) ON DELETE CASCADE,
      author_id  INTEGER REFERENCES users(id) ON DELETE SET NULL,
      question   TEXT NOT NULL,
      answer     TEXT NOT NULL,
      wrong      TEXT NOT NULL, -- JSON list
      created_at INTEGER NOT NULL
    );
    -- Sketch & Guess: a hearth's own words to draw.
    CREATE TABLE IF NOT EXISTS game_words (
      server_id INTEGER NOT NULL REFERENCES servers(id) ON DELETE CASCADE,
      word      TEXT NOT NULL,
      PRIMARY KEY (server_id, word)
    );
    -- A private web address per person that calendar apps read their hearths' events from.
    CREATE TABLE IF NOT EXISTS calendar_feeds (
      user_id    INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
      token_hash TEXT NOT NULL UNIQUE,
      created_at INTEGER NOT NULL
    );
  `);
}

/** What a login token is kept as: its SHA-256, so a copy of the database (a backup) can't be used to log in. */
export const tokenHash = (token: string) => createHash('sha256').update(token).digest('hex');

/** Logins kept from before tokens were stored hashed are hashed in place; everyone stays logged in. */
function hashSessionTokens(db: Db) {
  const old = db.prepare('SELECT token FROM sessions WHERE length(token) != 64').all() as { token: string }[];
  if (!old.length) return;
  const update = db.prepare('UPDATE sessions SET token = ? WHERE token = ?');
  inTransaction(db, () => {
    for (const { token } of old) update.run(tokenHash(token), token);
  });
}
