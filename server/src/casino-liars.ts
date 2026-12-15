// Liar's dice at the fire: two to six people put in the same stake, each rolls five dice under a
// cup, and they take turns bidding how many of a face are on the whole table. Ones are wild. Call
// "Liar" on the last bid and every cup comes up: if the bid was short, the bidder loses a die,
// otherwise the caller does. The last one with dice takes the pot. The server rolls and keeps
// every cup; each person's app only ever hears about their own dice until a call.
import { randomInt } from 'node:crypto';
import { inTransaction } from './db.ts';
import { HttpError, type Json } from './http.ts';
import { tableChips, TABLE_MAX_BET, type TablesContext } from './casino-tables.ts';

export const LIARS_MAX_PLAYERS = 6;
export const LIARS_DICE = 5;
const LIARS_MIN_STAKE = 10;

type Seat = { userId: number; dice: number[]; out: boolean };
type Bid = { userId: number; qty: number; face: number };
type Call = { caller: number; bid: Bid; count: number; loser: number; dice: Record<number, number[]>; timedOut?: boolean };
type Game = {
  serverId: number;
  stake: number;
  host: number;
  seats: Seat[];
  phase: 'lobby' | 'bidding' | 'reveal' | 'done';
  turn: number; // index into seats
  bid: Bid | null;
  bids: Bid[]; // this round's, oldest first
  call: Call | null; // the last call, shown while the cups are up
  round: number;
  deadline: number | null;
  winner: number | null;
  timer: NodeJS.Timeout | null;
};

/** How many of `face` are on the table, ones counting as any face. */
export function countFace(dice: number[][], face: number) {
  return dice.flat().filter((d) => d === face || d === 1).length;
}
/** Whether `next` raises `prev`: more dice of any face, or as many of a higher face. */
export function raises(prev: { qty: number; face: number } | null, next: { qty: number; face: number }) {
  if (!prev) return true;
  return next.qty > prev.qty || (next.qty === prev.qty && next.face > prev.face);
}

export interface LiarsContext extends Pick<TablesContext, 'db' | 'route' | 'play' | 'fireOf' | 'inVoice' | 'audience' | 'sendTo' | 'wallet' | 'walletChanged'> {
  won?: (serverId: number, userId: number, what: 'liars') => void;
  timing?: { liarsTurnMs?: number; liarsRevealMs?: number };
  /** Fixed dice, for tests: called once per cup. */
  roll?: (userId: number) => number[];
}

export function casinoLiars(ctx: LiarsContext) {
  const { db, route } = ctx;
  const TURN_MS = ctx.timing?.liarsTurnMs ?? 45_000;
  const REVEAL_MS = ctx.timing?.liarsRevealMs ?? 6_000;
  const { stake, unstake, pay } = tableChips(db, ctx.wallet);
  const games = new Map<number, Game>(); // fire id -> its game

  const live = (g: Game) => g.seats.filter((s) => !s.out);
  const seatOf = (g: Game, userId: number) => g.seats.find((s) => s.userId === userId);

  const view = (g: Game | undefined, userId: number): Json | null => {
    if (!g) return null;
    return {
      stake: g.stake,
      host: g.host,
      phase: g.phase,
      pot: g.stake * g.seats.length,
      turn: g.phase === 'bidding' ? g.seats[g.turn]?.userId ?? null : null,
      bid: g.bid,
      bids: g.bids,
      round: g.round,
      deadline: g.deadline,
      winner: g.winner,
      call: g.call,
      seats: g.seats.map((s) => ({ userId: s.userId, count: s.dice.length, out: s.out })),
      // Your own cup, and nobody else's.
      mine: seatOf(g, userId)?.dice ?? null,
      maxPlayers: LIARS_MAX_PLAYERS,
      turnMs: TURN_MS,
    };
  };
  const changed = (channelId: number) => {
    const g = games.get(channelId);
    const ids = ctx.audience(channelId);
    for (const s of g?.seats ?? []) ids.add(s.userId);
    for (const id of ids) ctx.sendTo([id], { type: 'liars_dice', channelId, game: view(g, id) });
  };

  const rollCup = (userId: number, n: number) =>
    (ctx.roll?.(userId) ?? Array.from({ length: n }, () => randomInt(1, 7))).slice(0, n).sort((a, b) => a - b);
  /** A new round: everyone still in rolls again, and `starter` bids first. */
  function newRound(channelId: number, g: Game, starter: number) {
    for (const s of live(g)) s.dice = rollCup(s.userId, s.dice.length);
    g.phase = 'bidding';
    g.bid = null;
    g.bids = [];
    g.round++;
    g.turn = g.seats.findIndex((s) => s.userId === starter && !s.out);
    if (g.turn < 0) g.turn = g.seats.findIndex((s) => !s.out);
    clock(channelId, g);
  }
  function clock(channelId: number, g: Game) {
    if (g.timer) clearTimeout(g.timer);
    g.timer = null;
    g.deadline = null;
    if (g.phase === 'bidding') {
      g.deadline = Date.now() + TURN_MS;
      // Out of time: you lose a die, as if you'd called wrong, so one person away can't stall it.
      g.timer = setTimeout(() => settle(channelId, g, g.seats[g.turn].userId, true), TURN_MS);
    } else if (g.phase === 'reveal') {
      g.deadline = Date.now() + REVEAL_MS;
      g.timer = setTimeout(() => {
        const loser = g.call!.loser;
        const next = g.seats.find((s) => s.userId === loser && !s.out) ? loser : nextLive(g, g.seats.findIndex((s) => s.userId === loser));
        newRound(channelId, g, next);
        changed(channelId);
      }, REVEAL_MS);
    }
    g.timer?.unref?.();
  }
  const nextLive = (g: Game, from: number) => {
    for (let k = 1; k <= g.seats.length; k++) {
      const s = g.seats[(from + k) % g.seats.length];
      if (!s.out) return s.userId;
    }
    return g.seats[from].userId;
  };

  /** A call (or a turn run out): the cups come up and someone loses a die. */
  function settle(channelId: number, g: Game, caller: number, timedOut = false) {
    const dice = Object.fromEntries(live(g).map((s) => [s.userId, [...s.dice]]));
    const bid = g.bid;
    let loser = caller;
    let count = 0;
    if (bid && !timedOut) {
      count = countFace(Object.values(dice), bid.face);
      loser = count >= bid.qty ? caller : bid.userId;
    } else if (bid) count = countFace(Object.values(dice), bid.face);
    g.call = { caller, bid: bid ?? { userId: caller, qty: 0, face: 0 }, count, loser, dice, timedOut: timedOut || undefined };
    const s = seatOf(g, loser)!;
    s.dice.pop();
    if (!s.dice.length) s.out = true;
    if (live(g).length <= 1) finish(channelId, g, live(g)[0]?.userId ?? null);
    else {
      g.phase = 'reveal';
      clock(channelId, g);
    }
    changed(channelId);
  }

  /** The last one with dice takes every stake. */
  function finish(channelId: number, g: Game, winner: number | null) {
    if (g.timer) clearTimeout(g.timer);
    g.timer = null;
    g.deadline = null;
    g.phase = 'done';
    g.winner = winner;
    const pot = g.stake * g.seats.length;
    inTransaction(db, () => {
      for (const s of g.seats) unstake(s.userId, g.serverId, g.stake, 0);
      if (winner !== null) pay(winner, g.serverId, pot);
    });
    for (const s of g.seats) ctx.walletChanged(s.userId, g.serverId);
    if (winner !== null) ctx.won?.(g.serverId, winner, 'liars');
  }

  /** Someone gets up: before the start they get their stake back; after it, they're out and it stays in the pot. */
  function leave(channelId: number, g: Game, userId: number) {
    const s = seatOf(g, userId);
    if (!s) return;
    if (g.phase === 'lobby') {
      unstake(userId, g.serverId, g.stake, g.stake);
      ctx.walletChanged(userId, g.serverId);
      g.seats = g.seats.filter((x) => x !== s);
      if (!g.seats.length) games.delete(channelId);
      else if (g.host === userId) g.host = g.seats[0].userId;
    } else if (g.phase !== 'done' && !s.out) {
      const theirTurn = g.phase === 'bidding' && g.seats[g.turn] === s;
      s.out = true;
      s.dice = [];
      if (live(g).length <= 1) finish(channelId, g, live(g)[0]?.userId ?? null);
      else if (theirTurn) {
        g.turn = g.seats.findIndex((x) => x.userId === nextLive(g, g.turn));
        clock(channelId, g);
      }
    }
    changed(channelId);
  }

  route('POST', '/api/channels/:id/liars', ({ user, params, body }) => {
    ctx.play(user);
    const fire = ctx.fireOf(Number(params[0]), user.id);
    const h = fire.serverId;
    let g = games.get(fire.id);
    const action = String(body.action);
    if (action === 'open') {
      if (g && g.phase !== 'done') throw new HttpError(400, "There's already a game at this fire. Join that one.");
      const chips = Number(body.stake);
      if (!Number.isInteger(chips) || chips < LIARS_MIN_STAKE || chips > TABLE_MAX_BET)
        throw new HttpError(400, `The stake goes from ${LIARS_MIN_STAKE} to ${TABLE_MAX_BET.toLocaleString('en')} chips`);
      stake(user.id, h, chips);
      g = { serverId: h, stake: chips, host: user.id, seats: [{ userId: user.id, dice: [], out: false }], phase: 'lobby', turn: 0, bid: null, bids: [], call: null, round: 0, deadline: null, winner: null, timer: null };
      games.set(fire.id, g);
    } else {
      if (!g) throw new HttpError(400, 'Nobody has opened a game at this fire');
      if (action === 'join') {
        if (g.phase !== 'lobby') throw new HttpError(400, "This game has started. Join the next one.");
        if (seatOf(g, user.id)) throw new HttpError(400, "You're already in");
        if (g.seats.length >= LIARS_MAX_PLAYERS) throw new HttpError(400, `The game is full (${LIARS_MAX_PLAYERS} players)`);
        stake(user.id, h, g.stake);
        g.seats.push({ userId: user.id, dice: [], out: false });
      } else if (action === 'leave') {
        if (!seatOf(g, user.id)) throw new HttpError(400, "You're not in this game");
        leave(fire.id, g, user.id);
        return { game: view(games.get(fire.id), user.id) };
      } else if (action === 'start') {
        if (g.phase !== 'lobby') throw new HttpError(400, 'It has started');
        if (g.host !== user.id) throw new HttpError(400, 'Whoever opened the game starts it');
        if (g.seats.length < 2) throw new HttpError(400, 'Wait for at least one more player');
        for (const s of g.seats) s.dice = Array(LIARS_DICE).fill(0);
        newRound(fire.id, g, g.seats[randomInt(g.seats.length)].userId);
      } else if (action === 'bid' || action === 'call') {
        if (g.phase !== 'bidding') throw new HttpError(400, 'Wait for the next round');
        if (g.seats[g.turn].userId !== user.id) throw new HttpError(400, "It's not your turn");
        if (action === 'call') {
          if (!g.bid) throw new HttpError(400, 'There is no bid to call yet');
          settle(fire.id, g, user.id);
          return { game: view(g, user.id) };
        }
        const qty = Number(body.qty), face = Number(body.face);
        const total = live(g).reduce((n, s) => n + s.dice.length, 0);
        if (!Number.isInteger(face) || face < 2 || face > 6) throw new HttpError(400, 'Bid on a face from 2 to 6 (ones are wild)');
        if (!Number.isInteger(qty) || qty < 1 || qty > total) throw new HttpError(400, `Bid between 1 and ${total} dice`);
        if (!raises(g.bid, { qty, face })) throw new HttpError(400, 'Raise the bid: more dice, or as many of a higher face');
        g.bid = { userId: user.id, qty, face };
        g.bids.push(g.bid);
        g.turn = g.seats.findIndex((s) => s.userId === nextLive(g!, g!.turn));
        clock(fire.id, g);
      } else throw new HttpError(400, 'Unknown action');
    }
    changed(fire.id);
    return { game: view(g, user.id) };
  });

  return {
    events: (channelId: number, userId: number): Json[] => [{ type: 'liars_dice', channelId, game: view(games.get(channelId), userId) }],
    left(channelId: number, userId: number) {
      const g = games.get(channelId);
      if (g) leave(channelId, g, userId);
    },
    stop() {
      for (const g of games.values()) if (g.timer) clearTimeout(g.timer);
    },
  };
}
