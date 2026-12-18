// Plinko and Mines: casino games you play alone, like the slots. The server drops the ball and
// lays the mines before anything shows, so the app only draws what already happened. A Mines
// round is kept on the wallet (casino_wallets.mines), so it survives a restart with its bet.
import { randomInt } from 'node:crypto';
import type { Db } from './db.ts';
import { HttpError, type Json } from './http.ts';

type User = { id: number };
type Handler = (ctx: { user: User; params: string[]; body: Json; url: URL }) => unknown;

export const PLINKO_ROWS = 12;
/**
 * What each slot pays, as a multiple of the bet, edge to middle (the other half mirrors it).
 * With 12 rows the ball lands in slot k with chance C(12, k) / 4096, so each pays back about 99%.
 */
export const PLINKO_PAYS: Record<string, number[]> = {
  low: [10, 3, 1.6, 1.4, 1.1, 1, 0.5],
  medium: [33, 11, 4, 2, 1.1, 0.6, 0.3],
  high: [170, 24, 8.1, 2, 0.7, 0.2, 0.2],
};
export const plinkoSlots = (risk: string) => [...PLINKO_PAYS[risk], ...PLINKO_PAYS[risk].slice(0, -1).reverse()];

export const MINES_TILES = 25;
const MINES_EDGE = 0.99;
export const SOLO_MIN_BET = 10;
export const SOLO_MAX_BET = 50_000;

/** What Mines pays after `safe` safe tiles with `mines` mines on the board: fair odds, less 1%. */
export function minesMultiplier(mines: number, safe: number) {
  let m = 1;
  for (let i = 0; i < safe; i++) m *= (MINES_TILES - i) / (MINES_TILES - mines - i);
  return safe ? m * MINES_EDGE : 1;
}

export type Mines = { bet: number; mines: number; at: number[]; picked: number[]; over: boolean; lost: boolean; paid: number };

export interface SoloContext {
  db: Db;
  route: (method: string, path: string, handler: Handler) => void;
  hearth: (id: string, userId: number) => number;
  play: (user: User) => void;
  take: (userId: number, h: number, chips: number) => void;
  give: (userId: number, h: number, chips: number) => void;
  wallet: (userId: number, h: number) => { mines: string | null };
  walletChanged: (userId: number, h: number) => void;
  walletView: (userId: number, h: number) => Json;
  won?: (serverId: number, userId: number, what: 'plinko' | 'mines') => void;
  /** Fixed results, for tests. */
  plinkoPath?: () => number[];
  minesAt?: (mines: number) => number[];
}

export function casinoSolo(ctx: SoloContext) {
  const { db, route } = ctx;
  const bet = (value: unknown) => {
    const n = Number(value);
    if (!Number.isInteger(n) || n < SOLO_MIN_BET || n > SOLO_MAX_BET)
      throw new HttpError(400, `Bets go from ${SOLO_MIN_BET} to ${SOLO_MAX_BET.toLocaleString('en')} chips`);
    return n;
  };

  // ---- Plinko: the ball goes left or right at each row of pegs; where it lands says what it pays.

  route('POST', '/api/servers/:id/casino/plinko', ({ user, params, body }) => {
    const h = ctx.hearth(params[0], user.id);
    ctx.play(user);
    const risk = String(body.risk);
    if (!Object.hasOwn(PLINKO_PAYS, risk)) throw new HttpError(400, 'Pick low, medium or high risk');
    const chips = bet(body.bet);
    ctx.take(user.id, h, chips);
    const path = ctx.plinkoPath ? ctx.plinkoPath() : Array.from({ length: PLINKO_ROWS }, () => randomInt(2));
    const slot = path.reduce((n, step) => n + step, 0);
    const multiplier = plinkoSlots(risk)[slot];
    const won = Math.floor(chips * multiplier);
    ctx.give(user.id, h, won);
    if (multiplier > 1) ctx.won?.(h, user.id, 'plinko');
    ctx.walletChanged(user.id, h);
    return { path, slot, multiplier, won, wallet: ctx.walletView(user.id, h) };
  });

  // ---- Mines: a 5 by 5 board hiding some mines. Every safe tile raises what a cash out pays.

  const minesOf = (userId: number, h: number): Mines | null => {
    const raw = ctx.wallet(userId, h).mines;
    return raw ? (JSON.parse(raw) as Mines) : null;
  };
  const save = (userId: number, h: number, g: Mines) =>
    db.prepare('UPDATE casino_wallets SET mines = ? WHERE user_id = ? AND server_id = ?').run(JSON.stringify(g), userId, h);
  /** What the app may see: where the mines are only once the round is over. */
  const minesView = (g: Mines | null) =>
    g && {
      bet: g.bet, mines: g.mines, picked: g.picked, over: g.over, lost: g.lost, paid: g.paid,
      at: g.over ? g.at : undefined,
      multiplier: minesMultiplier(g.mines, g.lost ? 0 : g.picked.length),
      next: g.over ? null : minesMultiplier(g.mines, g.picked.length + 1),
    };
  const cashOut = (userId: number, h: number, g: Mines) => {
    g.over = true;
    g.paid = Math.floor(g.bet * minesMultiplier(g.mines, g.picked.length));
    ctx.give(userId, h, g.paid);
    if (g.paid > g.bet) ctx.won?.(h, userId, 'mines');
  };

  route('POST', '/api/servers/:id/casino/mines', ({ user, params, body }) => {
    const h = ctx.hearth(params[0], user.id);
    ctx.play(user);
    const action = String(body.action);
    let g = minesOf(user.id, h);
    if (action === 'start') {
      if (g && !g.over) throw new HttpError(400, 'Finish this board first: cash out or keep picking');
      const mines = Number(body.mines);
      if (!Number.isInteger(mines) || mines < 1 || mines > MINES_TILES - 1) throw new HttpError(400, 'Pick 1 to 24 mines');
      const chips = bet(body.bet);
      ctx.take(user.id, h, chips);
      let at = ctx.minesAt?.(mines);
      if (!at) {
        // A shuffle of the tiles; the first `mines` of it are mines.
        const tiles = Array.from({ length: MINES_TILES }, (_, i) => i);
        for (let i = tiles.length - 1; i > 0; i--) {
          const j = randomInt(i + 1);
          [tiles[i], tiles[j]] = [tiles[j], tiles[i]];
        }
        at = tiles.slice(0, mines).sort((a, b) => a - b);
      }
      g = { bet: chips, mines, at, picked: [], over: false, lost: false, paid: 0 };
    } else if (action === 'pick') {
      if (!g || g.over) throw new HttpError(400, 'Start a board first');
      const tile = Number(body.tile);
      if (!Number.isInteger(tile) || tile < 0 || tile >= MINES_TILES) throw new HttpError(400, "That tile isn't on the board");
      if (g.picked.includes(tile)) throw new HttpError(400, 'That tile is already turned over');
      g.picked.push(tile);
      if (g.at.includes(tile)) {
        g.over = true;
        g.lost = true;
      } else if (g.picked.length === MINES_TILES - g.mines) cashOut(user.id, h, g); // every safe tile found
    } else if (action === 'cashout') {
      if (!g || g.over) throw new HttpError(400, 'Start a board first');
      if (!g.picked.length) throw new HttpError(400, 'Turn over a tile first');
      cashOut(user.id, h, g);
    } else throw new HttpError(400, 'Unknown action');
    save(user.id, h, g);
    ctx.walletChanged(user.id, h);
    return { mines: minesView(g), wallet: ctx.walletView(user.id, h) };
  });

  return {
    minesView: (userId: number, h: number) => minesView(minesOf(userId, h)),
    /** A Mines round still going holds its bet, like a hand of blackjack. */
    openMines: (raw: string | null) => !!raw && !(JSON.parse(raw) as Mines).over,
  };
}
