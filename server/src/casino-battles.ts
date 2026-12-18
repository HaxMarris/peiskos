// Case battles at a fire: two to four people open the same cases, round by round, and the
// winners take the skins. Chips for a battle that hasn't started are held as in_battle (casino.ts
// hands them back if the server stops). The cases themselves are opened by casino.ts's helpers.
import { inTransaction, type Db } from './db.ts';
import { HttpError, type Json } from './http.ts';
import { CASES, type Roll } from './casino-items.ts';

type User = { id: number };
type Handler = (ctx: { user: User; params: string[]; body: Json; url: URL }) => unknown;
type Box = (typeof CASES)[number];

export const BATTLE_MAX_ROUNDS = 10;
const BATTLE_ROUND_MS = 5_500; // how long each round's reels take in the app
const BATTLE_KEEP_MS = 3 * 60_000; // a finished battle stays on the list this long

export interface BattlesContext {
  db: Db;
  route: (method: string, path: string, handler: Handler) => void;
  play: (user: User) => void;
  /** The fire someone is at, or an error if they aren't at it. */
  fireOf: (channelId: number, userId: number) => { id: number; serverId: number };
  /** Everyone at a fire and everyone looking at its casino. */
  audience: (channelId: number) => Set<number>;
  sendTo: (userIds: Iterable<number>, event: Json) => void;
  inVoice: Map<number, number>;
  won?: (serverId: number, userId: number, what: 'battle') => void;
  /** How long each round takes in the app (shorter in tests). */
  roundMs?: number;
  take: (userId: number, h: number, chips: number) => void;
  walletChanged: (userId: number, h: number) => void;
  roomFor: (userId: number, h: number, n: number) => void;
  rollCase: (box: Box) => Roll;
  keep: (userId: number, h: number, roll: Roll, opened: boolean) => unknown;
  found1: (userId: number, h: number, roll: Roll) => void;
  pulled: (userId: number, h: number, roll: Roll) => void;
}

export function casinoBattles(ctx: BattlesContext) {
  const { db, route } = ctx;

  // Free for all, the highest total takes every skin; in 2v2 (seats 0-1 against 2-3) the higher team's
  // total wins and its players split everything. Empty seats can take a bot, which pays nothing
  // and keeps nothing: if only bots win, everyone keeps what they opened themselves.
  // Whoever made the battle can change its cases and size until they press Start, and anyone who
  // played can set the same battle up again afterwards (Replay).

  type BattleSeat = { userId: number | null; bot: string | null; rolls: Roll[] };
  type Battle = {
    id: number; channelId: number; serverId: number; mode: 'ffa' | '2v2'; cases: string[]; cost: number; creator: number;
    seats: (BattleSeat | null)[]; startedAt: number; winners: number[]; won: Record<number, number>; createdAt: number;
    /** Only bots won, so everyone kept their own pulls. */
    kept?: boolean;
    /** The battle set up again from this one, once someone pressed Replay. */
    replayId?: number;
  };
  const battles = new Map<number, Battle>();
  let battleIds = 0;
  const BOTS = ['Ember Bot', 'Cinder Bot', 'Spark Bot', 'Ash Bot'];
  const battleRoundMs = ctx.roundMs ?? BATTLE_ROUND_MS;

  const battleView = (b: Battle) => {
    const elapsed = b.startedAt ? Date.now() - b.startedAt : 0;
    return {
      id: b.id, mode: b.mode, cases: b.cases, cost: b.cost, creator: b.creator, createdAt: b.createdAt,
      seats: b.seats.map((s) => s && { userId: s.userId, bot: s.bot, rolls: b.startedAt ? s.rolls : [] }),
      started: !!b.startedAt, elapsed, roundMs: battleRoundMs,
      done: !!b.startedAt && elapsed >= b.cases.length * battleRoundMs,
      winners: b.winners, won: b.won, kept: !!b.kept, replayId: b.replayId ?? null,
    };
  };
  const battlesAt = (channelId: number) =>
    [...battles.values()].filter((b) => b.channelId === channelId).sort((a, b) => b.id - a.id).map(battleView);
  /** Everyone at the fire, and everyone looking at its casino, sees its battles as they are now. */
  const battlesChanged = (channelId: number) => {
    ctx.sendTo(ctx.audience(channelId), { type: 'case_battles', channelId, battles: battlesAt(channelId) });
  };
  const battleOf = (userId: number) => [...battles.values()].find((b) => !b.startedAt && b.seats.some((s) => s?.userId === userId));
  const hold = (userId: number, h: number, chips: number) => {
    ctx.take(userId, h, chips);
    db.prepare('UPDATE casino_wallets SET in_battle = in_battle + ? WHERE user_id = ? AND server_id = ?').run(chips, userId, h);
  };
  const unhold = (userId: number, h: number, chips: number) => {
    db.prepare('UPDATE casino_wallets SET in_battle = in_battle - ?, chips = chips + ? WHERE user_id = ? AND server_id = ?').run(chips, chips, userId, h);
    ctx.walletChanged(userId, h);
  };
  /** Someone gets up from a battle that hasn't started, with their chips back; the battle goes if it was theirs. */
  const leaveBattle = (b: Battle, userId: number) => {
    if (b.creator === userId) {
      for (const s of b.seats) if (s?.userId) unhold(s.userId, b.serverId, b.cost);
      b.seats.fill(null); // so nothing else hands those chips back a second time
      battles.delete(b.id);
    } else {
      const i = b.seats.findIndex((s) => s?.userId === userId);
      if (i < 0) return;
      b.seats[i] = null;
      unhold(userId, b.serverId, b.cost);
    }
    battlesChanged(b.channelId);
  };

  const nameOf = (userId: number) =>
    (db.prepare('SELECT COALESCE(display_name, username) AS name FROM users WHERE id = ?').get(userId) as { name: string } | undefined)?.name ?? 'Someone';
  /** The mode, size and cases a battle is made with (or changed to), checked. */
  const lobbyOf = (body: Json) => {
    const mode: Battle['mode'] = body.mode === '2v2' ? '2v2' : 'ffa';
    const players = mode === '2v2' ? 4 : Number(body.players);
    if (![2, 3, 4].includes(players)) throw new HttpError(400, 'A battle is for 2 to 4 players');
    const cases = Array.isArray(body.cases) ? body.cases.map(String) : [];
    if (!cases.length || cases.length > BATTLE_MAX_ROUNDS) throw new HttpError(400, `Pick 1 to ${BATTLE_MAX_ROUNDS} cases`);
    if (cases.some((id) => !CASES.some((c) => c.id === id))) throw new HttpError(400, "That case isn't here");
    const cost = cases.reduce((n, id) => n + CASES.find((c) => c.id === id)!.price, 0);
    return { mode, players, cases, cost };
  };
  /** The battle's maker changed it before starting: everyone seated pays the new price, or nothing changes. */
  const editBattle = (b: Battle, lobby: ReturnType<typeof lobbyOf>) => {
    const people = b.seats.flatMap((s, i) => (s?.userId ? [{ i, userId: s.userId }] : []));
    const cut = people.find((p) => p.i >= lobby.players);
    if (cut) throw new HttpError(400, `${nameOf(cut.userId)} would lose their seat. Remove them first.`);
    const who = (userId: number) => (userId === b.creator ? "You don't" : `${nameOf(userId)} doesn't`);
    for (const { userId } of people) {
      try {
        ctx.roomFor(userId, b.serverId, lobby.cases.length * lobby.players);
      } catch {
        throw new HttpError(400, `${who(userId)} have room for that many skins.`);
      }
    }
    const more = lobby.cost - b.cost;
    inTransaction(db, () => {
      for (const { userId } of people) {
        if (more > 0) {
          try {
            hold(userId, b.serverId, more);
          } catch {
            throw new HttpError(400, `${who(userId)} have enough chips for that.`);
          }
        } else if (more < 0) unhold(userId, b.serverId, -more);
      }
    });
    b.seats = Array.from({ length: lobby.players }, (_, i) => b.seats[i] ?? null);
    Object.assign(b, { mode: lobby.mode, cases: lobby.cases, cost: lobby.cost });
    for (const { userId } of people) ctx.walletChanged(userId, b.serverId);
  };

  /** Everyone's seated and the maker pressed Start: open everything now (the apps show it round by round) and pay out. */
  function startBattle(b: Battle) {
    const boxes = b.cases.map((id) => CASES.find((c) => c.id === id)!);
    const seats = b.seats as BattleSeat[];
    inTransaction(db, () => {
      for (const s of seats) s.rolls = boxes.map(ctx.rollCase);
      const total = (i: number) => seats[i].rolls.reduce((n, r) => n + r.value, 0);
      const sides = b.mode === '2v2' ? [[0, 1], [2, 3]] : seats.map((_, i) => [i]);
      const sideTotal = sides.map((side) => side.reduce((n, i) => n + total(i), 0));
      const best = Math.max(...sideTotal);
      b.winners = sides.filter((_, k) => sideTotal[k] === best).flat();
      // The winners' people split every skin the people opened, the most valuable first to whoever
      // has the least so far. What the bots opened stays with the bots: they paid nothing, so handing
      // it out would make every battle against bots pay more than it costs.
      const takers = b.winners.filter((i) => seats[i].userId !== null);
      if (takers.length) {
        const pot = seats.filter((s) => s.userId !== null).flatMap((s) => s.rolls).sort((x, y) => y.value - x.value);
        for (const i of takers) b.won[i] = 0;
        for (const r of pot) {
          const i = takers.reduce((low, j) => (b.won[j] < b.won[low] ? j : low), takers[0]);
          b.won[i] += r.value;
          ctx.keep(seats[i].userId!, b.serverId, r, false);
        }
      } else {
        // A bot won: the people keep their own pulls instead of losing them.
        seats.forEach((s, i) => {
          if (s.userId === null) return;
          b.won[i] = s.rolls.reduce((n, r) => n + r.value, 0);
          for (const r of s.rolls) ctx.keep(s.userId, b.serverId, r, false);
        });
        b.kept = true;
      }
      for (const s of seats) {
        if (s.userId === null) continue;
        db.prepare('UPDATE casino_wallets SET in_battle = in_battle - ? WHERE user_id = ? AND server_id = ?').run(b.cost, s.userId, b.serverId);
        for (const r of s.rolls) {
          ctx.found1(s.userId, b.serverId, r);
          ctx.pulled(s.userId, b.serverId, r);
        }
      }
      b.startedAt = Date.now();
    });
    for (const s of seats) if (s.userId !== null) ctx.walletChanged(s.userId, b.serverId);
    if (!b.kept) for (const i of new Set(b.winners)) if (seats[i].userId !== null) ctx.won?.(b.serverId, seats[i].userId!, 'battle');
  }

  route('POST', '/api/channels/:id/battles', ({ user, params, body }) => {
    ctx.play(user);
    const { id: channelId, serverId } = ctx.fireOf(Number(params[0]), user.id);
    const userId = user.id;
    if (battleOf(userId)) throw new HttpError(400, "You're already waiting in a battle");
    const { mode, players, cases, cost } = lobbyOf(body);
    ctx.roomFor(userId, serverId, cases.length * players);
    hold(userId, serverId, cost);
    const b: Battle = {
      id: ++battleIds, channelId, serverId, mode, cases, cost, creator: userId, startedAt: 0, winners: [], won: {}, createdAt: Date.now(),
      seats: Array.from({ length: players }, (_, i) => (i === 0 ? { userId, bot: null, rolls: [] } : null)),
    };
    battles.set(b.id, b);
    ctx.walletChanged(userId, serverId);
    battlesChanged(channelId);
    return { battle: battleView(b) };
  });

  route('POST', '/api/channels/:id/battles/:battle', ({ user, params, body }) => {
    ctx.play(user);
    const channel = ctx.fireOf(Number(params[0]), user.id);
    const b = battles.get(Number(params[1]));
    if (!b || b.channelId !== channel.id) throw new HttpError(404, 'That battle is over');
    const action = String(body.action);
    if (action === 'replay') return { battle: battleView(replayBattle(b, user.id)) };
    if (b.startedAt) throw new HttpError(400, 'That battle has started');
    const seat = Number(body.seat);
    const freeSeat = () => {
      if (!Number.isInteger(seat) || seat < 0 || seat >= b.seats.length || b.seats[seat]) throw new HttpError(400, 'That seat is taken');
    };
    if (action === 'join') {
      if (battleOf(user.id)) throw new HttpError(400, "You're already waiting in a battle");
      freeSeat();
      ctx.roomFor(user.id, b.serverId, b.cases.length * b.seats.length);
      hold(user.id, b.serverId, b.cost);
      b.seats[seat] = { userId: user.id, bot: null, rolls: [] };
      ctx.walletChanged(user.id, b.serverId);
    } else if (action === 'bot') {
      if (b.creator !== user.id) throw new HttpError(403, 'Only whoever started the battle can add bots');
      freeSeat();
      const used = new Set(b.seats.map((s) => s?.bot));
      b.seats[seat] = { userId: null, bot: BOTS.find((n) => !used.has(n)) ?? 'Bot', rolls: [] };
    } else if (action === 'kick') {
      if (b.creator !== user.id) throw new HttpError(403, 'Only whoever started the battle can do that');
      const s = b.seats[seat];
      if (!s || s.userId === user.id) throw new HttpError(400, 'Nobody to remove there');
      if (s.userId !== null) {
        leaveBattle(b, s.userId);
        return { ok: true };
      }
      b.seats[seat] = null;
    } else if (action === 'leave') {
      leaveBattle(b, user.id);
      return { ok: true };
    } else if (action === 'edit') {
      if (b.creator !== user.id) throw new HttpError(403, 'Only whoever started the battle can change it');
      editBattle(b, lobbyOf(body));
    } else if (action === 'start') {
      if (b.creator !== user.id) throw new HttpError(403, 'Only whoever started the battle can start it');
      if (!b.seats.every(Boolean)) throw new HttpError(400, 'Fill every seat first: wait for someone to join, or add a bot.');
      startBattle(b);
    } else throw new HttpError(400, 'Unknown move');
    battlesChanged(channel.id);
    return { ok: true };
  });

  /**
   * Someone who played in a battle sets the same one up again, and makes it theirs. The others who
   * are still at the fire, free and able to pay are seated again, with their chips held as when
   * joining (they can leave before it starts); the rest of the seats are open. The bots come back.
   */
  function replayBattle(old: Battle, userId: number) {
    if (!old.startedAt) throw new HttpError(400, "That battle hasn't started");
    if (!old.seats.some((s) => s?.userId === userId)) throw new HttpError(403, 'Only players in that battle can replay it');
    const again = old.replayId ? battles.get(old.replayId) : undefined;
    if (again && !again.startedAt) throw new HttpError(400, "It's already set up again");
    if (battleOf(userId)) throw new HttpError(400, "You're already waiting in a battle");
    const size = old.cases.length * old.seats.length;
    ctx.roomFor(userId, old.serverId, size);
    const b: Battle = {
      id: ++battleIds, channelId: old.channelId, serverId: old.serverId, mode: old.mode, cases: [...old.cases], cost: old.cost,
      creator: userId, startedAt: 0, winners: [], won: {}, createdAt: Date.now(), seats: old.seats.map(() => null),
    };
    inTransaction(db, () => {
      hold(userId, b.serverId, b.cost);
      old.seats.forEach((s, i) => {
        if (!s) return;
        if (s.userId === userId) b.seats[i] = { userId, bot: null, rolls: [] };
        else if (s.bot) b.seats[i] = { userId: null, bot: s.bot, rolls: [] };
        else if (s.userId && ctx.inVoice.get(s.userId) === b.channelId && !battleOf(s.userId)) {
          try {
            ctx.roomFor(s.userId, b.serverId, size);
            hold(s.userId, b.serverId, b.cost);
            b.seats[i] = { userId: s.userId, bot: null, rolls: [] };
          } catch {
            // Can't pay or has no room: their seat stays open for them or anyone.
          }
        }
      });
    });
    battles.set(b.id, b);
    old.replayId = b.id;
    for (const s of b.seats) if (s?.userId) ctx.walletChanged(s.userId, b.serverId);
    battlesChanged(b.channelId);
    return b;
  }

  return {
    /** A fire's battles, newest first. */
    at: battlesAt,
    /** Someone left a fire: they get up from a battle there that hasn't started. */
    left(channelId: number, userId: number) {
      const b = battleOf(userId);
      if (b?.channelId === channelId) leaveBattle(b, userId);
    },
    /** People who left the fire get up; finished battles are cleared away after a while. */
    sweep(now: number) {
      for (const b of battles.values()) {
        if (b.startedAt) {
          if (now - b.startedAt > b.cases.length * battleRoundMs + BATTLE_KEEP_MS) {
            battles.delete(b.id);
            battlesChanged(b.channelId);
          }
          continue;
        }
        for (const s of b.seats) if (s?.userId && ctx.inVoice.get(s.userId) !== b.channelId) leaveBattle(b, s.userId);
      }
    },
    /** Battles that hadn't started give their chips back. */
    stop() {
      for (const b of battles.values()) if (!b.startedAt) for (const s of b.seats) if (s?.userId) unhold(s.userId, b.serverId, b.cost);
      battles.clear();
    },
  };
}
