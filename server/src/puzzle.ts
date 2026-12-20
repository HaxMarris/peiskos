// The daily puzzle, Kindling: a grid of tiles with lines of kindling on them and the fire in the
// middle. Turning tiles to connect every one to the fire, with no loose ends, solves it. Everyone on
// this Peiskos gets the same puzzle each day (days run midnight to midnight Eastern, like the fishing
// board and the league), so friends can compare. Each hearth gets one post a day in its puzzle room,
// made when the first person there solves it, and everyone's taps, time and streak fill in on it.
//
// The puzzle is made here from the date and checked here: the app only sends how far it turned each
// tile and how many taps that took. The time is counted from when they first opened it.
import type { Channel, Handler, PostExtras, User } from './app.ts';
import type { Db } from './db.ts';
import { boardDay, easternMidnight } from './fishing.ts';
import { HttpError, type Json } from './http.ts';

/** Puzzle #1's day. */
const FIRST_DAY = '2026-12-20';
/** Grid size by weekday, Sunday first: small early in the week, biggest at the weekend. */
const SIZES = [7, 5, 5, 6, 6, 6, 7];
/** Far more taps than any real solve takes: a guard against nonsense, not a rule people meet. */
const MAX_TAPS = 5000;
/** A day's time stops counting at this, so a puzzle left open overnight still gets a number. */
const MAX_SECONDS = 24 * 3600;

// A tile is the sides its lines reach: 1 north, 2 east, 4 south, 8 west.
const N = 1, E = 2, S = 4, W = 8;
const SIDES = [N, E, S, W];
const opposite = (d: number) => (d === N ? S : d === E ? W : d === S ? N : E);
/** A quarter turn clockwise, k times. */
export const turn = (tile: number, k = 1) => {
  let t = tile;
  for (let i = 0; i < ((k % 4) + 4) % 4; i++) t = ((t << 1) | (t >> 3)) & 15;
  return t;
};

/** A small, fast generator with a seed, so a day always makes the same puzzle. */
function seeded(text: string) {
  let h = 2166136261;
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 16777619);
  let a = h >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const neighbour = (i: number, d: number, size: number) => {
  const r = Math.floor(i / size), c = i % size;
  if (d === N) return r > 0 ? i - size : -1;
  if (d === S) return r < size - 1 ? i + size : -1;
  if (d === E) return c < size - 1 ? i + 1 : -1;
  return c > 0 ? i - 1 : -1;
};

/** Whether every tile is joined to the fire and no line ends at an empty side. */
export function isSolved(tiles: number[], size: number, source: number) {
  for (let i = 0; i < tiles.length; i++) {
    for (const d of SIDES) {
      if (!(tiles[i] & d)) continue;
      const j = neighbour(i, d, size);
      if (j < 0 || !(tiles[j] & opposite(d))) return false;
    }
  }
  const seen = new Set([source]);
  const todo = [source];
  while (todo.length) {
    const i = todo.pop()!;
    for (const d of SIDES) {
      const j = tiles[i] & d ? neighbour(i, d, size) : -1;
      if (j >= 0 && !seen.has(j)) { seen.add(j); todo.push(j); }
    }
  }
  return seen.size === tiles.length;
}

export type Puzzle = { day: string; number: number; size: number; source: number; tiles: number[] };

const dayMs = (day: string) => Date.parse(`${day}T12:00:00Z`);
const dayAfter = (day: string, by = 1) => new Date(dayMs(day) + by * 864e5).toISOString().slice(0, 10);
export const puzzleNumber = (day: string) => Math.round((dayMs(day) - dayMs(FIRST_DAY)) / 864e5) + 1;

/**
 * The day's puzzle as it starts: a random tree of lines grown out from the fire (so it always has a
 * solution), with each tile then turned a random amount.
 */
export function puzzleFor(day: string): Puzzle {
  return makePuzzle(day).puzzle;
}

/** How far to turn each tile to solve a day's puzzle the way it was made (for tests). */
export function answerFor(day: string) {
  const { puzzle, solved } = makePuzzle(day);
  return puzzle.tiles.map((tile, i) => tapsBetween(tile, solved[i]));
}

function makePuzzle(day: string) {
  const rand = seeded(`kindling:${day}`);
  const size = SIZES[new Date(dayMs(day)).getUTCDay()];
  const source = Math.floor(size / 2) * size + Math.floor(size / 2);
  const solved = new Array(size * size).fill(0);
  const joined = new Set([source]);
  const edges: [number, number][] = [];
  // A tile with lines on all four sides looks the same any way round, so it's made only when nothing else fits.
  const crossings: [number, number][] = [];
  const reach = (i: number) => { for (const d of SIDES) if (neighbour(i, d, size) >= 0) edges.push([i, d]); };
  reach(source);
  while (joined.size < size * size) {
    const from = edges.length ? edges : crossings;
    const pick = Math.floor(rand() * from.length);
    const [i, d] = from[pick];
    from[pick] = from[from.length - 1];
    from.pop();
    const j = neighbour(i, d, size);
    if (joined.has(j)) continue;
    if (from === edges && (solved[i] | d) === 15) { crossings.push([i, d]); continue; }
    solved[i] |= d;
    solved[j] |= opposite(d);
    joined.add(j);
    reach(j);
  }
  let tiles: number[];
  do tiles = solved.map((t) => turn(t, Math.floor(rand() * 4)));
  while (isSolved(tiles, size, source));
  return { puzzle: { day, number: puzzleNumber(day), size, source, tiles } as Puzzle, solved };
}

/** The fewest taps (quarter turns clockwise) that take a tile from one way round to another, or -1. */
const tapsBetween = (from: number, to: number) => {
  for (let k = 0; k < 4; k++) if (turn(from, k) === to) return k;
  return -1;
};

export interface PuzzleContext {
  db: Db;
  route: (method: string, path: string, handler: Handler) => unknown;
  now: () => number;
  isMember: (serverId: number, userId: number) => boolean;
  isBurrow: (serverId: number) => boolean;
  canSee: (channel: Channel, userId: number) => boolean;
  channelById: (id: number) => Channel | undefined;
  postProblem: (channel: Channel, userId: number) => string | null;
  postMessage: (user: User, channelId: number, input: Json, extras?: PostExtras) => Json;
  messageById: (id: number) => Json | undefined;
  broadcastToChannel: (channel: Channel, event: Json) => void;
  sendTo: (userIds: number[], event: Json) => void;
}

type ResultRow = { day: string; startedAt: number; solvedAt: number | null; taps: number | null; seconds: number | null; turns: string | null };

export function dailyPuzzle(ctx: PuzzleContext) {
  const { db, route, now, channelById, canSee } = ctx;
  const today = () => boardDay(now());

  const resultOf = (userId: number, day: string) =>
    db.prepare('SELECT day, started_at AS startedAt, solved_at AS solvedAt, taps, seconds, turns FROM puzzle_results WHERE user_id = ? AND day = ?')
      .get(userId, day) as ResultRow | undefined;

  /** Days in a row solved, up to `day`. A streak still counts on a day not solved yet, until it's over. */
  const streakOf = (userId: number, day: string) => {
    const days = (db.prepare('SELECT day FROM puzzle_results WHERE user_id = ? AND solved_at IS NOT NULL AND day <= ? ORDER BY day DESC LIMIT 2000')
      .all(userId, day) as { day: string }[]).map((r) => r.day);
    let want = days[0] === day ? day : dayAfter(day, -1);
    let n = 0;
    for (const d of days) {
      if (d !== want) break;
      n++;
      want = dayAfter(want, -1);
    }
    return n;
  };

  /** Where a hearth's puzzle posts go: the room picked for it, else the welcome room, else the first room. Null when it's off. */
  const roomOf = (h: number) => {
    const s = db.prepare('SELECT puzzle_off AS off, puzzle_channel_id AS picked, welcome_channel_id AS welcome FROM servers WHERE id = ?').get(h) as
      { off: number; picked: number | null; welcome: number | null } | undefined;
    if (!s || s.off) return null;
    const usable = (id: number | null) => {
      const c = id === null ? undefined : channelById(id);
      return c && c.serverId === h && c.kind === 'text' && c.archivedAt === null ? c : undefined;
    };
    const first = db.prepare("SELECT id FROM channels WHERE server_id = ? AND kind = 'text' AND archived_at IS NULL ORDER BY COALESCE(position, id), id LIMIT 1").get(h) as { id: number } | undefined;
    return usable(s.picked) ?? usable(s.welcome) ?? usable(first?.id ?? null) ?? null;
  };

  /** A day's post in a hearth, if someone has made it. */
  const postIn = (h: number, day: string) =>
    (db.prepare('SELECT id FROM messages WHERE puzzle = ? AND channel_id IN (SELECT id FROM channels WHERE server_id = ?) ORDER BY id DESC LIMIT 1')
      .get(day, h) as { id: number } | undefined)?.id;

  /** Everyone in a hearth who solved a day's puzzle, fewest taps first, then quickest. */
  const resultsIn = (h: number, day: string) =>
    (db.prepare(
      `SELECT p.user_id AS userId, p.taps, p.seconds FROM puzzle_results p JOIN members m ON m.user_id = p.user_id AND m.server_id = ?
       WHERE p.day = ? AND p.solved_at IS NOT NULL ORDER BY p.taps, p.seconds, p.solved_at`,
    ).all(h, day) as { userId: number; taps: number; seconds: number }[]).map((r) => ({ ...r, streak: streakOf(r.userId, day) }));

  /** What a player's app needs: the puzzle, and how they're doing on it. */
  const stateFor = (userId: number, day = today()) => {
    const p = puzzleFor(day);
    const r = resultOf(userId, day);
    return {
      ...p,
      startedAt: r?.startedAt ?? null,
      solved: r?.solvedAt ? { taps: r.taps, seconds: r.seconds, turns: (r.turns ?? '').split('').map(Number) } : null,
      streak: streakOf(userId, day),
      nextAt: easternMidnight(dayAfter(day)),
    };
  };

  /** After a solve: the day's post in each of their hearths fills in their row, or they make the post. */
  const tellHearths = (user: User, day: string) => {
    const hearths = (db.prepare("SELECT s.id FROM members m JOIN servers s ON s.id = m.server_id WHERE m.user_id = ? AND s.kind = 'burrow'").all(user.id) as { id: number }[]).map((r) => r.id);
    for (const h of hearths) {
      const existing = postIn(h, day);
      if (existing !== undefined) {
        const message = ctx.messageById(existing);
        const channel = message && channelById(message.channelId as number);
        if (message && channel) ctx.broadcastToChannel(channel, { type: 'message_updated', message });
        continue;
      }
      const room = roomOf(h);
      // Only today's post is made: a solve that comes in just after midnight joins a post if there is one.
      if (!room || day !== today() || !canSee(room, user.id) || ctx.postProblem(room, user.id)) continue;
      try {
        ctx.postMessage(user, room.id, { content: '' }, { puzzle: day });
      } catch {
        // A timeout or the like: the next person to solve it makes the post instead.
      }
    }
  };

  // Opening the puzzle starts its clock, once a day.
  route('POST', '/api/puzzle/start', ({ user }) => {
    const day = today();
    db.prepare('INSERT OR IGNORE INTO puzzle_results (user_id, day, started_at) VALUES (?, ?, ?)').run(user.id, day, now());
    return stateFor(user.id, day);
  });

  route('POST', '/api/puzzle/solve', ({ user, body }) => {
    const day = typeof body.day === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(body.day) ? body.day : '';
    const t = now();
    // Yesterday's still counts for someone who started it before midnight and finished after.
    if (day !== today() && day !== dayAfter(today(), -1)) throw new HttpError(400, "That puzzle is over. Open today's.");
    const r = resultOf(user.id, day);
    if (!r) throw new HttpError(400, "That puzzle is over. Open today's.");
    if (r.solvedAt) return stateFor(user.id, day);
    const p = puzzleFor(day);
    const turns = Array.isArray(body.turns) ? body.turns.map(Number) : [];
    if (turns.length !== p.tiles.length || turns.some((k) => !Number.isInteger(k) || k < 0 || k > 3)) throw new HttpError(400, 'Something went wrong with that puzzle. Open it again.');
    const end = p.tiles.map((tile, i) => turn(tile, turns[i]));
    if (!isSolved(end, p.size, p.source)) throw new HttpError(400, "That isn't solved yet. Every tile has to join the fire with no loose ends.");
    // Taps are counted in the app; they can't be fewer than the turns need.
    const fewest = p.tiles.reduce((n, tile, i) => n + tapsBetween(tile, end[i]), 0);
    const taps = Math.floor(Number(body.taps));
    if (!Number.isFinite(taps) || taps < fewest || taps > MAX_TAPS) throw new HttpError(400, 'Something went wrong with that puzzle. Open it again.');
    const seconds = Math.min(MAX_SECONDS, Math.max(1, Math.round((t - r.startedAt) / 1000)));
    const done = db.prepare('UPDATE puzzle_results SET solved_at = ?, taps = ?, seconds = ?, turns = ? WHERE user_id = ? AND day = ? AND solved_at IS NULL')
      .run(t, taps, seconds, turns.join(''), user.id, day);
    if (done.changes) tellHearths(user, day);
    const state = stateFor(user.id, day);
    // Their other devices, and every hearth's "today" box, show it solved.
    if (done.changes) ctx.sendTo([user.id], { type: 'puzzle_solved', day, taps, seconds, streak: state.streak });
    return state;
  });

  // A hearth's results for today, for the puzzle's own screen.
  route('GET', '/api/servers/:id/puzzle', ({ user, params }) => {
    const h = Number(params[0]);
    if (!ctx.isBurrow(h) || !ctx.isMember(h, user.id)) throw new HttpError(404, "That hearth is gone, or you're not in it.");
    const day = today();
    const room = roomOf(h);
    return {
      day, number: puzzleNumber(day),
      channelId: room && canSee(room, user.id) ? room.id : null,
      results: resultsIn(h, day),
    };
  });

  return {
    /** What a day's post shows, read fresh each time so new solves fill in. */
    card: (day: string, channelId: number) => {
      const h = channelById(channelId)?.serverId;
      return { day, number: puzzleNumber(day), results: h === undefined ? [] : resultsIn(h, day) };
    },
    /** What a member's copy of the hearth carries: whether it's on, and their own day so far. */
    summary: (h: number, userId: number) => {
      const day = today();
      const r = resultOf(userId, day);
      const set = db.prepare('SELECT puzzle_off AS off, puzzle_channel_id AS picked FROM servers WHERE id = ?').get(h) as { off: number; picked: number | null };
      const room = roomOf(h);
      return {
        on: room !== null, day, number: puzzleNumber(day),
        // The hearth's setting as it was picked, for its settings page; channelId is where posts go now.
        off: !!set.off, pickedId: set.picked, channelId: room && canSee(room, userId) ? room.id : null,
        solved: r?.solvedAt ? { taps: r.taps, seconds: r.seconds } : null,
        streak: streakOf(userId, day),
      };
    },
  };
}
