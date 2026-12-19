// Casino tournaments: anyone in a hearth can set one up at one of its fires, for a time and a
// buy-in. People sign up until it starts; the buy-ins are the prize pool. Hold 'em is a freezeout
// at one table (everyone starts with the same tournament chips, the blinds go up every few
// minutes, last one with chips wins). Slots is a race: ten minutes, the same credits each, the
// most credits at the end wins. Tournaments being played are kept in memory, so one running when
// the server stops is called off and everyone gets their buy-in back.
import { inTransaction, type Db } from './db.ts';
import { HttpError, type Json } from './http.ts';
import { PokerTable, MAX_SEATS, type Card } from './poker.ts';
import { SLOT_BETS } from './casino-items.ts';

type User = { id: number };
type Handler = (ctx: { user: User; params: string[]; body: Json; url: URL }) => unknown;

export const TOURNAMENT_GAMES = ['holdem', 'slots'] as const;
type Game = (typeof TOURNAMENT_GAMES)[number];
export const HOLDEM_STACK = 5000;
/** Small blind, big blind, for each level. */
export const BLIND_LEVELS: [number, number][] = [[25, 50], [50, 100], [75, 150], [100, 200], [150, 300], [200, 400], [300, 600], [500, 1000], [800, 1600], [1000, 2000], [1500, 3000], [2500, 5000]];
export const SLOTS_CREDITS = 1000;
const MAX_ENTRANTS: Record<Game, number> = { holdem: MAX_SEATS, slots: 20 };
const MIN_BUY_IN = 100;
const MAX_BUY_IN = 250_000;
const MAX_AHEAD_MS = 14 * 24 * 3600_000;
const MAX_UPCOMING = 10; // per hearth
const SHOWN_AFTER_MS = 24 * 3600_000; // a winner is shown at the fire this long
const LATE_START_MS = 10 * 60_000; // a server down at start time still starts it this long after
const HOLDEM_APART_MS = 3 * 3600_000; // two hold 'em tournaments at one fire start at least this far apart
const RACE_UPDATE_MS = 1000; // during a slots race, the standings go out at most this often

type Row = { id: number; serverId: number; channelId: number; game: Game; startsAt: number; buyIn: number; createdBy: number | null; state: string; endedAt: number | null; winnerId: number | null };
type Live = {
  id: number;
  channelId: number;
  serverId: number;
  game: Game;
  table?: PokerTable;
  level: number;
  levelAt: number; // when the blinds next go up
  out: number[][]; // hold 'em: who went out, a group per hand, in order
  credits?: Map<number, number>;
  endsAt?: number;
  timer: NodeJS.Timeout | null;
  update?: NodeJS.Timeout | null; // a slots race's standings, waiting to go out
};

export interface TournamentContext {
  db: Db;
  route: (method: string, path: string, handler: Handler) => void;
  hearth: (id: string, userId: number) => number;
  channelById: (id: number) => { id: number; serverId: number; kind: string; name?: string } | undefined;
  inVoice: Map<number, number>;
  serverMemberIds: (serverId: number) => number[];
  sendTo: (userIds: Iterable<number>, event: Json) => void;
  can: (serverId: number, userId: number, perm: 'burrow') => boolean;
  take: (userId: number, h: number, chips: number) => void;
  give: (userId: number, h: number, chips: number) => void;
  walletChanged: (userId: number, h: number) => void;
  spinReels: (bet: number) => { stops: number[]; grid: string[][]; wins: { line: number; pays: number }[]; won: number };
  /** The fire's own hold 'em table closes while a tournament is on there (chips go back). */
  closeCashTable: (channelId: number) => void;
  /** The tournament table changed: everyone at the fire hears about it. */
  tableChanged: (channelId: number) => void;
  isOnline: (userId: number) => boolean;
  won?: (serverId: number, userId: number, what: 'tournament') => void;
  timing: { turnMs: number; awayTurnMs: number; pauseMs: number; dealMs: number; levelMs?: number; slotsMs?: number; leadMs?: number };
  deck?: () => Card[];
}

/** Each place's share of the pool: everything to the winner, or 65/35 with five or more playing. */
export function prizeShares(players: number) {
  return players >= 5 ? [0.65, 0.35] : [1];
}
/**
 * The prize for each person, by place. People who tie share the prizes of the places they cover.
 * `places` is groups of people, best first.
 */
export function prizes(pool: number, places: number[][]) {
  const shares = prizeShares(places.flat().length);
  const out = new Map<number, number>();
  let pos = 0;
  for (const group of places) {
    const share = shares.slice(pos, pos + group.length).reduce((n, x) => n + x, 0);
    const each = Math.floor((pool * share) / group.length);
    for (const id of group) out.set(id, each);
    pos += group.length;
  }
  // Rounding down leaves a few chips: they go to the winner.
  const paid = [...out.values()].reduce((n, x) => n + x, 0);
  if (places[0]?.length) out.set(places[0][0], out.get(places[0][0])! + pool - paid);
  return out;
}

export function casinoTournaments(ctx: TournamentContext) {
  const { db, route } = ctx;
  const LEVEL_MS = ctx.timing.levelMs ?? 8 * 60_000;
  const SLOTS_MS = ctx.timing.slotsMs ?? 10 * 60_000;
  const live = new Map<number, Live>(); // tournament id -> its game, while it's played
  const waits = new Map<number, NodeJS.Timeout>(); // tournament id -> its start

  const COLS = `id, server_id AS serverId, channel_id AS channelId, game, starts_at AS startsAt, buy_in AS buyIn, created_by AS createdBy,
    state, ended_at AS endedAt, winner_id AS winnerId`;
  const byId = (id: number) => db.prepare(`SELECT ${COLS} FROM casino_tournaments WHERE id = ?`).get(id) as Row | undefined;
  const entrants = (id: number) =>
    db.prepare('SELECT user_id AS userId, place, prize, score FROM casino_tournament_entries WHERE tournament_id = ? ORDER BY joined_at').all(id) as
      { userId: number; place: number | null; prize: number; score: number | null }[];

  /** A tournament as the app shows it. */
  const view = (t: Row): Json => {
    const people = entrants(t.id);
    const g = live.get(t.id);
    return {
      ...t,
      entrants: people.map((p) => p.userId),
      pool: t.buyIn * people.length,
      results: t.state === 'done' ? people.filter((p) => p.place !== null).sort((a, b) => a.place! - b.place!) : [],
      max: MAX_ENTRANTS[t.game],
      // While it's played: the blinds, or the race's credits.
      level: g?.table ? { n: g.level + 1, blinds: BLIND_LEVELS[g.level], next: BLIND_LEVELS[g.level + 1] ?? null, at: g.levelAt } : null,
      left: g?.table ? g.table.seats.filter((s) => s && s.stack > 0).length : null,
      credits: g?.credits ? Object.fromEntries(g.credits) : null,
      endsAt: g?.endsAt ?? null,
    };
  };
  /** Upcoming, being played, and finished in the last day (for the winner at the fire). */
  const listFor = (h: number) =>
    (db.prepare(`SELECT ${COLS} FROM casino_tournaments WHERE server_id = ? AND (state IN ('open', 'running') OR (state = 'done' AND ended_at > ?)) ORDER BY starts_at`)
      .all(h, Date.now() - SHOWN_AFTER_MS) as Row[]).map(view);
  const changed = (h: number) => ctx.sendTo(ctx.serverMemberIds(h), { type: 'casino_tournaments', serverId: h, list: listFor(h) });

  const refundAll = (t: Row) => {
    for (const p of entrants(t.id)) {
      ctx.give(p.userId, t.serverId, t.buyIn);
      ctx.walletChanged(p.userId, t.serverId);
    }
  };
  const callOff = (t: Row) => {
    inTransaction(db, () => {
      refundAll(t);
      db.prepare("UPDATE casino_tournaments SET state = 'cancelled', ended_at = ? WHERE id = ?").run(Date.now(), t.id);
    });
    clearTimeout(waits.get(t.id));
    waits.delete(t.id);
  };

  // ---- starting

  const schedule = (t: Row) => {
    clearTimeout(waits.get(t.id));
    const timer = setTimeout(() => begin(t.id), Math.max(0, t.startsAt - Date.now()));
    timer.unref?.();
    waits.set(t.id, timer);
  };

  function begin(id: number) {
    waits.delete(id);
    const t = byId(id);
    if (!t || t.state !== 'open') return;
    // Hold 'em is played at the fire: whoever isn't there when it starts gets their buy-in back.
    if (t.game === 'holdem')
      for (const p of entrants(id))
        if (ctx.inVoice.get(p.userId) !== t.channelId) {
          db.prepare('DELETE FROM casino_tournament_entries WHERE tournament_id = ? AND user_id = ?').run(id, p.userId);
          ctx.give(p.userId, t.serverId, t.buyIn);
          ctx.walletChanged(p.userId, t.serverId);
          ctx.sendTo([p.userId], { type: 'casino_tournament_missed', serverId: t.serverId, id });
        }
    const people = entrants(id);
    // One table at a fire: a hold 'em tournament still being played there keeps it.
    const busy = t.game === 'holdem' && [...live.values()].some((g) => g.channelId === t.channelId && g.table);
    if (people.length < 2 || busy) {
      callOff(t);
      if (busy) ctx.sendTo(people.map((p) => p.userId), { type: 'casino_tournament_missed', serverId: t.serverId, id, reason: 'busy' });
      return changed(t.serverId);
    }
    db.prepare("UPDATE casino_tournaments SET state = 'running' WHERE id = ?").run(id);
    const g: Live = { id, channelId: t.channelId, serverId: t.serverId, game: t.game, level: 0, levelAt: 0, out: [], timer: null };
    live.set(id, g);
    if (t.game === 'holdem') {
      ctx.closeCashTable(t.channelId);
      g.levelAt = Date.now() + LEVEL_MS;
      g.table = new PokerTable({
        smallBlind: BLIND_LEVELS[0][0],
        bigBlind: BLIND_LEVELS[0][1],
        turnMs: ctx.timing.turnMs,
        awayTurnMs: ctx.timing.awayTurnMs,
        pauseMs: ctx.timing.pauseMs,
        dealMs: ctx.timing.dealMs,
        isOnline: ctx.isOnline,
        // Tournament chips never leave the table.
        cashOut: () => {},
        settled: () => {},
        changed: () => ctx.tableChanged(t.channelId),
        handWon: () => setImmediate(() => afterHand(g)),
        deck: ctx.deck,
      });
      // Seats in sign-up order, spread round the table.
      const step = Math.max(1, Math.floor(MAX_SEATS / people.length));
      people.forEach((p, i) => g.table!.sit(p.userId, (i * step) % MAX_SEATS, HOLDEM_STACK));
      levelClock(g);
    } else {
      g.credits = new Map(people.map((p) => [p.userId, SLOTS_CREDITS]));
      g.endsAt = Date.now() + SLOTS_MS;
      g.timer = setTimeout(() => finishSlots(g), SLOTS_MS);
      g.timer.unref?.();
    }
    changed(t.serverId);
    ctx.tableChanged(t.channelId);
  }

  function levelClock(g: Live) {
    if (g.timer) clearTimeout(g.timer);
    g.timer = setTimeout(() => {
      if (!byId(g.id)) return gone(g);
      if (g.level < BLIND_LEVELS.length - 1) g.level++;
      g.table!.setBlinds(...BLIND_LEVELS[g.level]);
      g.levelAt = Date.now() + LEVEL_MS;
      levelClock(g);
      ctx.tableChanged(g.channelId);
      changed(g.serverId);
    }, Math.max(0, g.levelAt - Date.now()));
    g.timer.unref?.();
  }

  /** After each hand: anyone with no chips left is out, and one player left has won. */
  function afterHand(g: Live) {
    const table = g.table;
    if (!table || !live.has(g.id)) return;
    if (!byId(g.id)) return gone(g);
    const busted = table.seats.filter((s) => s && s.stack <= 0).map((s) => s!.userId);
    if (busted.length) {
      g.out.push(busted);
      for (const id of busted) table.stand(id);
    }
    const left = table.seats.filter((s) => s && s.stack > 0).map((s) => s!.userId);
    if (left.length <= 1) return finish(g, [left, ...[...g.out].reverse()].filter((x) => x.length));
    if (busted.length) changed(g.serverId);
  }

  function finishSlots(g: Live) {
    if (!live.has(g.id)) return;
    const by = new Map<number, number[]>();
    for (const [id, c] of g.credits!) by.set(c, [...(by.get(c) ?? []), id]);
    const places = [...by.entries()].sort((a, b) => b[0] - a[0]).map(([, ids]) => ids);
    finish(g, places);
  }

  /** Pays the places, writes them down, and shows the winner at the fire. */
  function finish(g: Live, places: number[][]) {
    stopLive(g);
    const t = byId(g.id);
    // Its hearth was deleted while it was played, chips and all.
    if (!t) return gone(g);
    const pool = t.buyIn * entrants(g.id).length;
    const pay = prizes(pool, places);
    let place = 1;
    inTransaction(db, () => {
      for (const group of places) {
        for (const id of group)
          db.prepare('UPDATE casino_tournament_entries SET place = ?, prize = ?, score = ? WHERE tournament_id = ? AND user_id = ?')
            .run(place, pay.get(id) ?? 0, g.credits?.get(id) ?? null, g.id, id);
        place += group.length;
      }
      for (const [id, chips] of pay) ctx.give(id, t.serverId, chips);
      db.prepare("UPDATE casino_tournaments SET state = 'done', ended_at = ?, winner_id = ? WHERE id = ?").run(Date.now(), places[0]?.[0] ?? null, g.id);
    });
    for (const id of pay.keys()) ctx.walletChanged(id, t.serverId);
    if (places[0]?.[0] !== undefined) ctx.won?.(t.serverId, places[0][0], 'tournament');
    changed(t.serverId);
    ctx.tableChanged(g.channelId);
  }

  function stopLive(g: Live) {
    if (g.timer) clearTimeout(g.timer);
    if (g.update) clearTimeout(g.update);
    g.timer = g.update = null;
    live.delete(g.id);
    g.table?.stopTimers();
  }
  /** A tournament whose hearth was deleted while it was played. */
  function gone(g: Live) {
    stopLive(g);
    changed(g.serverId);
    ctx.tableChanged(g.channelId);
  }

  // A tournament being played when the server stopped can't pick up where it was: called off.
  // One that should have started while it was down starts now, if it isn't long past.
  for (const t of db.prepare(`SELECT ${COLS} FROM casino_tournaments WHERE state IN ('open', 'running')`).all() as Row[]) {
    if (t.state === 'running' || t.startsAt < Date.now() - LATE_START_MS) callOff(t);
    else schedule(t);
  }

  // ---- the routes

  route('GET', '/api/servers/:id/casino/tournaments', ({ user, params }) => listFor(ctx.hearth(params[0], user.id)));

  route('POST', '/api/servers/:id/casino/tournaments', ({ user, params, body }) => {
    const h = ctx.hearth(params[0], user.id);
    const game = String(body.game) as Game;
    if (!TOURNAMENT_GAMES.includes(game)) throw new HttpError(400, "Pick hold 'em or slots");
    const fire = ctx.channelById(Number(body.channelId));
    if (!fire || fire.kind !== 'voice' || fire.serverId !== h) throw new HttpError(400, 'Pick one of this hearth\'s fires');
    const startsAt = Number(body.startsAt);
    if (!Number.isFinite(startsAt) || startsAt < Date.now() + (ctx.timing.leadMs ?? 30_000)) throw new HttpError(400, 'Pick a start time at least a minute from now');
    if (startsAt > Date.now() + MAX_AHEAD_MS) throw new HttpError(400, 'Pick a start time in the next two weeks');
    const buyIn = Number(body.buyIn);
    if (!Number.isInteger(buyIn) || buyIn < MIN_BUY_IN || buyIn > MAX_BUY_IN) throw new HttpError(400, `The buy-in goes from ${MIN_BUY_IN} to ${MAX_BUY_IN.toLocaleString('en')} chips`);
    if (game === 'holdem' && db.prepare("SELECT 1 FROM casino_tournaments WHERE channel_id = ? AND game = 'holdem' AND (state = 'running' OR (state = 'open' AND ABS(starts_at - ?) < ?))").get(fire.id, startsAt, HOLDEM_APART_MS))
      throw new HttpError(400, "There's another hold 'em tournament at this fire around then. Pick a time 3 hours apart, or another fire.");
    const upcoming = (db.prepare("SELECT COUNT(*) AS n FROM casino_tournaments WHERE server_id = ? AND state = 'open'").get(h) as { n: number }).n;
    if (upcoming >= MAX_UPCOMING) throw new HttpError(400, `This hearth already has ${MAX_UPCOMING} tournaments coming up`);
    const id = inTransaction(db, () => {
      // Whoever sets it up is the first one in.
      ctx.take(user.id, h, buyIn);
      const r = db.prepare('INSERT INTO casino_tournaments (server_id, channel_id, game, starts_at, buy_in, created_by, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)')
        .run(h, fire.id, game, Math.round(startsAt), buyIn, user.id, Date.now());
      const id = Number(r.lastInsertRowid);
      db.prepare('INSERT INTO casino_tournament_entries (tournament_id, user_id, joined_at) VALUES (?, ?, ?)').run(id, user.id, Date.now());
      return id;
    });
    schedule(byId(id)!);
    ctx.walletChanged(user.id, h);
    changed(h);
    return view(byId(id)!);
  });

  const tournamentOf = (h: number, id: string) => {
    const t = byId(Number(id));
    if (!t || t.serverId !== h) throw new HttpError(404, 'That tournament is gone');
    return t;
  };

  route('POST', '/api/servers/:id/casino/tournaments/:tid', ({ user, params, body }) => {
    const h = ctx.hearth(params[0], user.id);
    const t = tournamentOf(h, params[1]);
    const action = String(body.action);
    const inIt = entrants(t.id).some((p) => p.userId === user.id);
    if (action === 'join') {
      if (t.state !== 'open') throw new HttpError(400, 'Sign-up has closed');
      if (inIt) throw new HttpError(400, "You're signed up");
      if (entrants(t.id).length >= MAX_ENTRANTS[t.game]) throw new HttpError(400, `It's full (${MAX_ENTRANTS[t.game]} players)`);
      inTransaction(db, () => {
        ctx.take(user.id, h, t.buyIn);
        db.prepare('INSERT INTO casino_tournament_entries (tournament_id, user_id, joined_at) VALUES (?, ?, ?)').run(t.id, user.id, Date.now());
      });
    } else if (action === 'leave') {
      if (t.state !== 'open') throw new HttpError(400, "It has started: you can't take your buy-in back now");
      if (!inIt) throw new HttpError(400, "You aren't signed up");
      inTransaction(db, () => {
        db.prepare('DELETE FROM casino_tournament_entries WHERE tournament_id = ? AND user_id = ?').run(t.id, user.id);
        ctx.give(user.id, h, t.buyIn);
      });
    } else if (action === 'cancel') {
      if (t.state !== 'open') throw new HttpError(400, 'Only a tournament that hasn\'t started can be called off');
      if (t.createdBy !== user.id && !ctx.can(h, user.id, 'burrow')) throw new HttpError(403, 'Only whoever set it up, or a hearth manager, can call it off');
      callOff(t);
      for (const p of entrants(t.id)) ctx.walletChanged(p.userId, h);
    } else throw new HttpError(400, 'Unknown action');
    ctx.walletChanged(user.id, h);
    changed(h);
    return view(byId(t.id)!);
  });

  /** A spin in a slots race: the same machine, with the race's credits. */
  route('POST', '/api/servers/:id/casino/tournaments/:tid/spin', ({ user, params, body }) => {
    const h = ctx.hearth(params[0], user.id);
    const t = tournamentOf(h, params[1]);
    const g = live.get(t.id);
    if (!g?.credits || t.game !== 'slots') throw new HttpError(400, "This slots race isn't on");
    const credits = g.credits.get(user.id);
    if (credits === undefined) throw new HttpError(400, "You aren't in this race");
    const bet = Number(body.bet);
    if (!SLOT_BETS.includes(bet)) throw new HttpError(400, 'Pick one of the bets on the machine');
    if (bet > credits) throw new HttpError(400, credits < SLOT_BETS[0] ? "You're out of credits" : 'Not enough credits for that bet');
    const r = ctx.spinReels(bet);
    const after = credits - bet + r.won;
    g.credits.set(user.id, after);
    // Everyone out of credits: no need to wait for the clock.
    if ([...g.credits.values()].every((c) => c < SLOT_BETS[0])) setImmediate(() => finishSlots(g));
    else if (!g.update) {
      // Spins come fast, and every spin would send the whole list to the hearth: once a second is enough.
      g.update = setTimeout(() => { g.update = null; if (live.has(g.id)) changed(h); }, RACE_UPDATE_MS);
      g.update.unref?.();
    }
    return { ...r, credits: after };
  });

  return {
    /** The tournament table being played at a fire, if there is one. */
    tableAt(channelId: number) {
      for (const g of live.values()) if (g.channelId === channelId && g.table) return g.table;
      return undefined;
    },
    /** What the poker table's view adds while it's a tournament. */
    infoAt(channelId: number): Json | null {
      for (const g of live.values())
        if (g.channelId === channelId && g.table) {
          const t = byId(g.id);
          if (!t) return null;
          return { id: g.id, pool: t.buyIn * entrants(g.id).length, level: g.level + 1, blinds: BLIND_LEVELS[g.level], next: BLIND_LEVELS[g.level + 1] ?? null, levelAt: g.levelAt };
        }
      return null;
    },
    /** A fire is being deleted: its tournaments are called off and everyone gets their buy-in back. */
    fireDeleted(channelId: number) {
      for (const g of [...live.values()]) if (g.channelId === channelId) stopLive(g);
      const rows = db.prepare(`SELECT ${COLS} FROM casino_tournaments WHERE channel_id = ? AND state IN ('open', 'running')`).all(channelId) as Row[];
      for (const t of rows) callOff(t);
      if (rows.length) changed(rows[0].serverId);
    },
    stop() {
      for (const w of waits.values()) clearTimeout(w);
      for (const g of live.values()) {
        if (g.timer) clearTimeout(g.timer);
        if (g.update) clearTimeout(g.update);
        g.table?.stopTimers();
      }
    },
  };
}
