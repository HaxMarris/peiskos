// Ashwood, the co-op trail game at the fire (client/games/ashwood): each person's gear and how far
// along the story they are. One save per person, not per hearth, so your gear goes with you.
//
// The game runs in its host's app, so the server can't watch the fights. What it can do is keep
// anyone from handing themselves gear from their own app: a drop is only added to a bag when the
// host of an Ashwood game asks, for someone playing in that game, and only so many an hour. The
// boss's drops also need the game to have been going a while. Players only choose which of the
// things they own to use, or throw one away.
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import type { Db } from './db.ts';
import { HttpError, allowance, type Json } from './http.ts';
import { readLook } from './hearthland.ts';

type Item = { name: string; slot: 'weapon' | 'charm' | 'look'; drop: 'start' | 'any' | 'warden' };
const DATA_FILE = new URL('../../client/games/ashwood/items.js', import.meta.url);
/** The game's gear and story steps (client/games/ashwood/items.js), so the server and the game agree. */
export function loadAshwoodData(file = DATA_FILE) {
  // Plain data, run in an empty sandbox: no require, no process, nothing of the server's.
  const out = runInNewContext(`${readFileSync(file, 'utf8')}\n({ items: ASHWOOD_ITEMS, steps: ASHWOOD_STEPS })`, Object.create(null), { timeout: 1000 }) as { items: Record<string, Item>; steps: string[] };
  return { items: new Map(Object.entries(out.items)), steps: [...out.steps] };
}

/** A bag holds this many things; past it, a drop is turned away until something is thrown out. */
export const BAG_SIZE = 30;
/** Drops one person can be given in an hour (a whole run of the trail gives a handful). */
export const DROPS_PER_HOUR = 40;
/** The boss's drops only come from a game that's been going this long (a run takes far longer). */
export const BOSS_AFTER_MS = 3 * 60_000;

export type Save = { bag: string[]; weapon: string; charm: string; steps: string[]; wins: number };
type Row = { bag: string; weapon: string; charm: string; steps: string; wins: number };

/** Who's in the Ashwood game at someone's fire, if there is one. */
export type AshwoodGame = { hostId: number; players: Set<number>; since: number };

export interface AshwoodContext {
  db: Db;
  route: (method: string, path: string, handler: (req: { user: { id: number }; params: string[]; body: Json; url: URL }) => unknown) => void;
  /** The Ashwood game going at the fire this person is at. */
  gameOf: (userId: number) => AshwoodGame | undefined;
  now?: () => number;
}

export function ashwood(ctx: AshwoodContext) {
  const { db, route } = ctx;
  const clock = ctx.now ?? Date.now;
  const { items, steps } = loadAshwoodData();
  const starting = [...items].filter(([, it]) => it.drop === 'start');
  const firstOf = (slot: string) => starting.find(([, it]) => it.slot === slot)?.[0] ?? '';
  const fresh = (): Save => ({ bag: starting.map(([k]) => k), weapon: firstOf('weapon'), charm: firstOf('charm'), steps: [], wins: 0 });
  const given = new Map<number, number[]>(); // person -> when their drops this hour came
  const edits = allowance(20, 1);
  const hostCalls = allowance(60, 2);

  const read = (userId: number): Save => {
    const row = db.prepare('SELECT bag, weapon, charm, steps, wins FROM ashwood_saves WHERE user_id = ?').get(userId) as Row | undefined;
    if (!row) return fresh();
    const list = (text: string, ok: (k: unknown) => boolean) => { try { const v = JSON.parse(text); return Array.isArray(v) ? v.filter(ok) : []; } catch { return []; } };
    const bag = list(row.bag, (k) => typeof k === 'string' && items.has(k)) as string[];
    const save: Save = { bag, weapon: row.weapon, charm: row.charm, steps: list(row.steps, (s) => steps.includes(s as string)) as string[], wins: row.wins };
    // Something renamed or taken out of the game since: back to what everyone starts with.
    for (const [k] of starting) if (!bag.includes(k)) bag.unshift(k);
    if (!bag.includes(save.weapon) || items.get(save.weapon)?.slot !== 'weapon') save.weapon = firstOf('weapon');
    if (!bag.includes(save.charm) || items.get(save.charm)?.slot !== 'charm') save.charm = firstOf('charm');
    return save;
  };
  const write = (userId: number, s: Save) => {
    db.prepare(`INSERT INTO ashwood_saves (user_id, bag, weapon, charm, steps, wins) VALUES (?, ?, ?, ?, ?, ?)
      ON CONFLICT (user_id) DO UPDATE SET bag = excluded.bag, weapon = excluded.weapon, charm = excluded.charm, steps = excluded.steps, wins = excluded.wins`)
      .run(userId, JSON.stringify(s.bag), s.weapon, s.charm, JSON.stringify(s.steps), s.wins);
  };
  const view = (userId: number) => {
    const look = db.prepare('SELECT look FROM users WHERE id = ?').get(userId) as { look: string | null } | undefined;
    return { ...read(userId), look: readLook(look?.look) };
  };
  /** The game the caller hosts, or a refusal. */
  const hosted = (userId: number) => {
    const g = ctx.gameOf(userId);
    if (!g || g.hostId !== userId) throw new HttpError(403, 'Only the Ashwood game\'s host can do that.');
    if (!hostCalls.take(userId)) throw new HttpError(429, 'Too many at once. Try again in a moment.');
    return g;
  };

  route('GET', '/api/ashwood/save', ({ user }) => view(user.id));

  // Choose what to use, or throw something away. Only what's already in your bag.
  route('PUT', '/api/ashwood/save', ({ user, body }) => {
    if (!edits.take(user.id)) throw new HttpError(429, 'Too many changes at once. Try again in a moment.');
    const s = read(user.id);
    if (body.weapon !== undefined) {
      const k = String(body.weapon);
      if (!s.bag.includes(k) || items.get(k)?.slot !== 'weapon') throw new HttpError(400, "That isn't a weapon in your bag.");
      s.weapon = k;
    }
    if (body.charm !== undefined) {
      const k = String(body.charm);
      if (!s.bag.includes(k) || items.get(k)?.slot !== 'charm') throw new HttpError(400, "That isn't a charm in your bag.");
      s.charm = k;
    }
    if (body.discard !== undefined) {
      const n = Number(body.discard), k = s.bag[n];
      // The item named too, so a bag that changed on another device doesn't lose the wrong thing.
      if (!Number.isInteger(n) || k === undefined || k !== body.item) throw new HttpError(409, 'Your bag changed. Open it again.');
      const it = items.get(k)!;
      if (it.drop === 'start' || it.slot === 'look' || k === s.weapon || k === s.charm) throw new HttpError(400, "You can't throw that away.");
      s.bag.splice(n, 1);
    }
    write(user.id, s);
    return view(user.id);
  });

  // The host gives someone in their game a drop they picked up.
  route('POST', '/api/ashwood/drop', ({ user, body }) => {
    const g = hosted(user.id);
    const to = Number(body.userId), k = String(body.item);
    const it = items.get(k);
    if (!g.players.has(to)) throw new HttpError(400, "They aren't in this game.");
    if (!it || it.drop === 'start') throw new HttpError(400, "That isn't something that drops.");
    if (it.drop === 'warden' && clock() - g.since < BOSS_AFTER_MS) throw new HttpError(400, "That only drops from the trail's boss.");
    const s = read(to);
    // The boss's own drops are one of a kind: a second one is no use.
    if (it.drop === 'warden' && s.bag.includes(k)) return { added: false };
    if (s.bag.length >= BAG_SIZE) throw new HttpError(409, 'Your bag is full. Throw something away first.');
    const hour = clock() - 3600_000, recent = (given.get(to) ?? []).filter((t) => t > hour);
    if (recent.length >= DROPS_PER_HOUR) throw new HttpError(429, "That's all the drops for this hour.");
    recent.push(clock()); given.set(to, recent);
    s.bag.push(k);
    write(to, s);
    return { added: true };
  });

  // The host says a step of the story is done: it's done for everyone playing.
  route('POST', '/api/ashwood/progress', ({ user, body }) => {
    const g = hosted(user.id);
    const step = String(body.step);
    if (!steps.includes(step)) throw new HttpError(400, "That isn't a step of the story.");
    if (step === 'warden' && clock() - g.since < BOSS_AFTER_MS) throw new HttpError(400, "The boss can't be beaten that fast.");
    for (const id of g.players) {
      const s = read(id);
      if (!s.steps.includes(step)) s.steps.push(step);
      if (step === 'warden') s.wins++;
      write(id, s);
    }
    return { ok: true };
  });

  return {
    /** Whether someone has a thing (the Frost antler crown, to wear on the hearth map). */
    owns: (userId: number, item: string) => read(userId).bag.includes(item),
  };
}
