// Roulette and craps at the fire: one wheel and one craps table at each fire, shared by everyone
// sitting there. Bets come out of your chips when they go down and are held as in_play, so a
// server restart hands them back (casino.ts does that on start). The rules are in roulette.ts and
// craps.ts; this keeps the tables, the timers and the chips.
import { randomInt } from 'node:crypto';
import { inTransaction, type Db } from './db.ts';
import { HttpError, type Json } from './http.ts';
import { betNumbers, colorOf } from './roulette.ts';
import { SPOTS, canBet, maxOdds, removable, roll, type Bet as CrapsBet, type Spot } from './craps.ts';

type User = { id: number };
type Handler = (ctx: { user: User; params: string[]; body: Json; url: URL }) => unknown;

export const TABLE_MAX_BET = 250_000; // on one spin or one spot, as blackjack's biggest bet
const ROULETTE_MAX_BETS = 60;
export const ROULETTE_MAX_PLAYERS = 24; // people with chips down on one spin
const CRAPS_SHOOTER_MS = 30_000; // a shooter who doesn't roll in this long passes the dice on
const HISTORY = 12;

export interface TablesContext {
  db: Db;
  route: (method: string, path: string, handler: Handler) => void;
  play: (user: User) => void;
  /** The fire someone is at, or an error if they aren't at it. */
  fireOf: (channelId: number, userId: number) => { id: number; serverId: number };
  inVoice: Map<number, number>;
  /** Everyone who should see a fire's tables: the people at it and anyone watching its casino. */
  audience: (channelId: number) => Set<number>;
  sendTo: (userIds: Iterable<number>, event: Json) => void;
  wallet: (userId: number, h: number) => unknown;
  walletChanged: (userId: number, h: number) => void;
  won?: (serverId: number, userId: number, what: 'roulette' | 'craps' | 'liars') => void;
  timing?: { rouletteBetMs?: number; rouletteSpinMs?: number };
  /** Fixed results, for tests. */
  spin?: () => number;
  dice?: () => [number, number];
}

/** Chips going onto a table at a fire and coming back off it, held as in_play meanwhile. */
export function tableChips(db: Db, wallet: (userId: number, h: number) => unknown) {
  return {
    /** Takes chips off you and onto a table. */
    stake(userId: number, h: number, chips: number) {
      wallet(userId, h);
      const r = db.prepare('UPDATE casino_wallets SET chips = chips - ?, in_play = in_play + ? WHERE user_id = ? AND server_id = ? AND chips >= ?').run(chips, chips, userId, h, chips);
      if (!r.changes) throw new HttpError(400, "You don't have enough chips");
    },
    /** A bet comes off the table: `paid` back to you (0 if it lost). */
    unstake(userId: number, h: number, chips: number, paid: number) {
      db.prepare('UPDATE casino_wallets SET chips = chips + ?, in_play = MAX(0, in_play - ?) WHERE user_id = ? AND server_id = ?').run(paid, chips, userId, h);
    },
    pay(userId: number, h: number, chips: number) {
      if (chips > 0) db.prepare('UPDATE casino_wallets SET chips = chips + ? WHERE user_id = ? AND server_id = ?').run(chips, userId, h);
    },
  };
}

export function casinoTables(ctx: TablesContext) {
  const { db, route } = ctx;
  const BET_MS = ctx.timing?.rouletteBetMs ?? 20_000;
  const SPIN_MS = ctx.timing?.rouletteSpinMs ?? 7_000; // the wheel turning in the app

  // ---- chips on the felt

  const { stake, unstake, pay } = tableChips(db, ctx.wallet);
  const wholeChips = (value: unknown) => {
    const n = Number(value);
    if (!Number.isInteger(n) || n <= 0) throw new HttpError(400, 'A bet has to be a whole number of chips');
    if (n > TABLE_MAX_BET) throw new HttpError(400, `The most on one bet is ${TABLE_MAX_BET.toLocaleString('en')} chips`);
    return n;
  };

  // ---- roulette: bets go down, the first one starts the clock, then the wheel spins for everyone

  type RBet = { userId: number; spot: string; chips: number };
  type Wheel = {
    serverId: number;
    bets: RBet[];
    closesAt: number | null;
    spin: { result: number; at: number; paid: Record<number, number> } | null;
    last: { result: number; paid: Record<number, number> } | null;
    history: number[];
    timer: NodeJS.Timeout | null;
  };
  const wheels = new Map<number, Wheel>();
  const wheelOf = (channelId: number, serverId: number) => {
    let w = wheels.get(channelId);
    if (!w) wheels.set(channelId, (w = { serverId, bets: [], closesAt: null, spin: null, last: null, history: [], timer: null }));
    return w;
  };
  const rouletteView = (w: Wheel | undefined) => ({
    bets: w?.bets ?? [],
    closesAt: w?.closesAt ?? null,
    // While the wheel turns, what everyone won stays hidden until it stops in the app.
    spin: w?.spin ? { result: w.spin.result, color: colorOf(w.spin.result), at: w.spin.at, ms: SPIN_MS } : null,
    last: w?.last ? { ...w.last, color: colorOf(w.last.result) } : null,
    history: w?.history ?? [],
    betMs: BET_MS,
    maxBet: TABLE_MAX_BET,
    maxPlayers: ROULETTE_MAX_PLAYERS,
  });
  const rouletteChanged = (channelId: number) =>
    ctx.sendTo(ctx.audience(channelId), { type: 'roulette', channelId, table: rouletteView(wheels.get(channelId)) });

  function spinWheel(channelId: number) {
    const w = wheels.get(channelId);
    if (!w || w.spin || !w.bets.length) return;
    const result = ctx.spin ? ctx.spin() : randomInt(37);
    const paid: Record<number, number> = {};
    for (const b of w.bets) paid[b.userId] = (paid[b.userId] ?? 0) + (betNumbers(b.spot)!.includes(result) ? b.chips * (36 / betNumbers(b.spot)!.length) : 0);
    w.closesAt = null;
    w.spin = { result, at: Date.now(), paid };
    rouletteChanged(channelId);
    w.timer = setTimeout(() => settleWheel(channelId), SPIN_MS);
  }
  /** The wheel has stopped: winnings go out and the table is clear for the next spin. */
  function settleWheel(channelId: number) {
    const w = wheels.get(channelId);
    if (!w?.spin) return;
    const { result, paid } = w.spin;
    const staked: Record<number, number> = {};
    for (const b of w.bets) staked[b.userId] = (staked[b.userId] ?? 0) + b.chips;
    inTransaction(db, () => {
      for (const [id, chips] of Object.entries(staked)) unstake(Number(id), w.serverId, chips, paid[Number(id)] ?? 0);
    });
    for (const [id, chips] of Object.entries(staked)) {
      ctx.walletChanged(Number(id), w.serverId);
      if ((paid[Number(id)] ?? 0) > chips) ctx.won?.(w.serverId, Number(id), 'roulette');
    }
    w.history = [result, ...w.history].slice(0, HISTORY);
    w.last = { result, paid };
    w.bets = [];
    w.spin = null;
    w.timer = null;
    rouletteChanged(channelId);
  }

  route('POST', '/api/channels/:id/roulette', ({ user, params, body }) => {
    ctx.play(user);
    const fire = ctx.fireOf(Number(params[0]), user.id);
    const h = fire.serverId;
    const w = wheelOf(fire.id, h);
    if (w.spin) throw new HttpError(400, 'The wheel is spinning. Bet on the next one.');
    const action = String(body.action);
    const mine = () => w.bets.filter((b) => b.userId === user.id);
    if (action === 'bet') {
      const list = Array.isArray(body.bets) ? (body.bets as Json[]) : [{ spot: body.spot, chips: body.chips }];
      const bets = list.map((b) => {
        const spot = String((b as { spot: unknown })?.spot);
        if (!betNumbers(spot)) throw new HttpError(400, "That isn't a bet on this table");
        return { userId: user.id, spot, chips: wholeChips((b as { chips: unknown })?.chips) };
      });
      if (!bets.length) throw new HttpError(400, 'Put some chips down first');
      if (!mine().length && new Set(w.bets.map((b) => b.userId)).size >= ROULETTE_MAX_PLAYERS)
        throw new HttpError(400, `This spin is full (${ROULETTE_MAX_PLAYERS} players). Bet on the next one.`);
      if (mine().length + bets.length > ROULETTE_MAX_BETS) throw new HttpError(400, `That's more than ${ROULETTE_MAX_BETS} bets on one spin`);
      const total = bets.reduce((n, b) => n + b.chips, 0) + mine().reduce((n, b) => n + b.chips, 0);
      if (total > TABLE_MAX_BET) throw new HttpError(400, `The most on one spin is ${TABLE_MAX_BET.toLocaleString('en')} chips`);
      stake(user.id, h, bets.reduce((n, b) => n + b.chips, 0));
      w.bets.push(...bets);
      if (w.closesAt === null) {
        w.closesAt = Date.now() + BET_MS;
        w.timer = setTimeout(() => spinWheel(fire.id), BET_MS);
      }
    } else if (action === 'undo' || action === 'clear') {
      const back = action === 'undo' ? mine().slice(-1) : mine();
      if (!back.length) throw new HttpError(400, 'You have no bets down');
      unstake(user.id, h, back.reduce((n, b) => n + b.chips, 0), back.reduce((n, b) => n + b.chips, 0));
      w.bets = w.bets.filter((b) => !back.includes(b));
      // Nobody left betting: the clock stops until someone does.
      if (!w.bets.length && w.timer) {
        clearTimeout(w.timer);
        w.timer = null;
        w.closesAt = null;
      }
    } else throw new HttpError(400, 'Unknown action');
    ctx.walletChanged(user.id, h);
    rouletteChanged(fire.id);
    return { table: rouletteView(w) };
  });

  // ---- craps: whoever holds the dice rolls; everyone's bets ride on the same roll

  type Craps = {
    serverId: number;
    bets: CrapsBet[];
    point: number | null;
    shooter: number | null;
    order: number[]; // who has played here, in the order they started: the dice go round them
    last: { dice: [number, number]; total: number; by: number; at: number; results: Record<number, { won: number; lost: number }> } | null;
    passAt: number | null; // when the dice move on if the shooter hasn't rolled
    timer: NodeJS.Timeout | null;
  };
  const crapsTables = new Map<number, Craps>();
  const crapsOf = (channelId: number, serverId: number) => {
    let t = crapsTables.get(channelId);
    if (!t) crapsTables.set(channelId, (t = { serverId, bets: [], point: null, shooter: null, order: [], last: null, passAt: null, timer: null }));
    return t;
  };
  const crapsView = (t: Craps | undefined) => ({
    bets: t?.bets ?? [],
    point: t?.point ?? null,
    shooter: t?.shooter ?? null,
    last: t?.last ?? null,
    passAt: t?.passAt ?? null,
    maxBet: TABLE_MAX_BET,
  });
  const crapsChanged = (channelId: number) =>
    ctx.sendTo(ctx.audience(channelId), { type: 'craps', channelId, table: crapsView(crapsTables.get(channelId)) });

  /** The dice go to the next person round the table who's still at the fire (or to nobody). */
  function passDice(channelId: number, t: Craps) {
    t.order = t.order.filter((id) => ctx.inVoice.get(id) === channelId);
    if (!t.order.length) t.shooter = null;
    else {
      const i = t.shooter === null ? -1 : t.order.indexOf(t.shooter);
      t.shooter = t.order[(i + 1) % t.order.length];
    }
    shooterClock(channelId, t);
  }
  /** While bets wait on the shooter, they have so long to roll before the dice move on. */
  function shooterClock(channelId: number, t: Craps) {
    if (t.timer) clearTimeout(t.timer);
    t.timer = null;
    t.passAt = null;
    if (t.shooter === null || !t.bets.length || t.order.length < 2) return;
    t.passAt = Date.now() + CRAPS_SHOOTER_MS;
    t.timer = setTimeout(() => {
      t.timer = null;
      passDice(channelId, t);
      crapsChanged(channelId);
    }, CRAPS_SHOOTER_MS);
    t.timer.unref?.();
  }

  route('POST', '/api/channels/:id/craps', ({ user, params, body }) => {
    ctx.play(user);
    const fire = ctx.fireOf(Number(params[0]), user.id);
    const h = fire.serverId;
    const t = crapsOf(fire.id, h);
    const action = String(body.action);
    const touched = new Set<number>([user.id]);
    if (action === 'bet') {
      const spot = String(body.spot) as Spot;
      if (!SPOTS.includes(spot)) throw new HttpError(400, "That isn't a bet on this table");
      const chips = wholeChips(body.chips);
      const why = canBet(spot, t.point, t.bets, user.id);
      if (why) throw new HttpError(400, why);
      const same = t.bets.find((b) => b.userId === user.id && b.spot === spot && b.on === undefined);
      const after = (same?.chips ?? 0) + chips;
      if (after > TABLE_MAX_BET) throw new HttpError(400, `The most on one bet is ${TABLE_MAX_BET.toLocaleString('en')} chips`);
      if (spot === 'passodds' || spot === 'dontodds') {
        const line = t.bets.find((b) => b.userId === user.id && b.spot === (spot === 'passodds' ? 'pass' : 'dontpass'))!;
        const most = maxOdds(spot, t.point!, line.chips);
        if (after > most) throw new HttpError(400, `Odds here go up to ${most.toLocaleString('en')} chips`);
      }
      stake(user.id, h, chips);
      if (same) same.chips = after;
      else t.bets.push({ userId: user.id, spot, chips });
      if (!t.order.includes(user.id)) t.order.push(user.id);
      if (t.shooter === null) t.shooter = user.id;
      shooterClock(fire.id, t);
    } else if (action === 'take' || action === 'clear') {
      const back = t.bets.filter((b) => b.userId === user.id && removable(b, t.point) && (action === 'clear' || b.spot === body.spot));
      if (!back.length) throw new HttpError(400, action === 'clear' ? 'None of your bets can come down now' : "That bet can't come down now");
      // Odds come down with their line bet's chance of winning: taking a line bet down takes its odds too.
      const chips = back.reduce((n, b) => n + b.chips, 0);
      unstake(user.id, h, chips, chips);
      t.bets = t.bets.filter((b) => !back.includes(b));
      shooterClock(fire.id, t);
    } else if (action === 'roll') {
      if (t.shooter !== user.id) throw new HttpError(400, "It's not your roll");
      if (!t.bets.length) throw new HttpError(400, 'Put a bet down first');
      const dice = ctx.dice ? ctx.dice() : ([randomInt(1, 7), randomInt(1, 7)] as [number, number]);
      const r = roll(t.bets, t.point, dice);
      const results: Record<number, { won: number; lost: number }> = {};
      inTransaction(db, () => {
        for (const o of r.outcomes) {
          if (o.kept) pay(o.bet.userId, h, o.paid);
          else unstake(o.bet.userId, h, o.bet.chips, o.paid);
          touched.add(o.bet.userId);
          if (o.result !== 'won' && o.result !== 'lost') continue;
          const res = (results[o.bet.userId] ??= { won: 0, lost: 0 });
          if (o.result === 'won') res.won += o.kept ? o.paid : o.paid - o.bet.chips;
          else res.lost += o.bet.chips;
        }
      });
      t.bets = r.outcomes.filter((o) => o.kept).map((o) => o.bet);
      t.point = r.point;
      t.last = { dice, total: r.total, by: user.id, at: Date.now(), results };
      for (const [id, res] of Object.entries(results)) if (res.won > res.lost) ctx.won?.(h, Number(id), 'craps');
      if (r.sevenOut) passDice(fire.id, t);
      else shooterClock(fire.id, t);
    } else throw new HttpError(400, 'Unknown action');
    for (const id of touched) ctx.walletChanged(id, h);
    crapsChanged(fire.id);
    return { table: crapsView(t) };
  });

  return {
    /** What someone opening the casino at a fire sees of its wheel and craps table. */
    events(channelId: number): Json[] {
      return [
        { type: 'roulette', channelId, table: rouletteView(wheels.get(channelId)) },
        { type: 'craps', channelId, table: crapsView(crapsTables.get(channelId)) },
      ];
    },
    /** Someone left a fire: their bets stay and settle as usual, but they don't hold the dice any more. */
    left(channelId: number, userId: number) {
      const t = crapsTables.get(channelId);
      if (!t || !t.order.includes(userId)) return;
      const shooting = t.shooter === userId;
      if (shooting) passDice(channelId, t);
      t.order = t.order.filter((id) => id !== userId);
      if (t.shooter === userId) t.shooter = null;
      crapsChanged(channelId);
    },
    stop() {
      for (const w of wheels.values()) if (w.timer) clearTimeout(w.timer);
      for (const t of crapsTables.values()) if (t.timer) clearTimeout(t.timer);
    },
  };
}
