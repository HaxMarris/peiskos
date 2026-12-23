// Games friends make for the fire (made games): a format and the cards they wrote for it, a board
// and its rules, or a page of their own code, kept in the hearth. One engine page
// (client/games/maker/) plays every one of them.
//
// A code game is the one kind where a friend's code runs on everyone's device, so it only ever runs
// sealed off: its page is served here with a sandbox policy (no Peiskos account, storage, network
// or other pages) and talks to the engine page only by messages.
//
// Anyone in a hearth can make one and play the others. Whoever made a game can change it. Its
// maker, or anyone who can manage messages there (the host and moderators), can remove it, which
// also ends it at any fire it's being played at.
import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import type { IncomingMessage, ServerResponse } from 'node:http';
import type { Db } from './db.ts';
import { HttpError, type Json } from './http.ts';
import { MAX_MADE_CARDS, MAX_MADE_CODE, MAX_MADE_GAMES, MAX_MADE_TITLE } from './limits.ts';

/** The formats, with what each card holds. */
export const MADE_KINDS = ['quiz', 'whosaid', 'wyr', 'hottake', 'board', 'code'] as const;
export type MadeKind = (typeof MADE_KINDS)[number];
const MIN_CARDS = 3;

type Row = { id: number; server_id: number; author_id: number | null; kind: MadeKind; title: string; cards: string; created_at: number; updated_at: number };

export interface MadeGamesContext {
  db: Db;
  route: (method: string, path: string, handler: (c: { user: { id: number }; params: string[]; body: Json; url: URL }) => unknown) => void;
  isMember: (serverId: number, userId: number) => boolean;
  isBurrow: (serverId: number) => boolean;
  can: (serverId: number, userId: number, perm: 'messages') => boolean;
  nameIn: (serverId: number, userId: number) => string;
  audit: (serverId: number, actorId: number | null, action: string, targetId: number | null, detail?: string) => void;
  notTooFast: (userId: number) => void;
  /** A made game was removed: it stops at any fire playing it. */
  removed: (id: number) => void;
  now: () => number;
}

/** Typed text as made games keep it: no control characters, single spaces. */
const text = (v: unknown, what: string, max: number) => {
  const s = typeof v === 'string' ? v.replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim() : '';
  if (!s) throw new HttpError(400, `Fill in the ${what}.`);
  if (s.length > max) throw new HttpError(400, `Keep the ${what} to ${max} characters.`);
  return s;
};
const same = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();

// A board game: a 12 by 9 board of pieces (one letter a square) and rules picked from menus.
// The engine (client/games/maker/board.js) knows each rule; these are the only ones it takes.
const BOARD_W = 12;
const BOARD_H = 9;
const PIECES = '.#clgmkds'; // empty, wall, coin, lava, flag, monster, key, door, start
const RULES = {
  touch: { a: ['coin', 'lava', 'flag', 'monster', 'key', 'other'], d: ['point', 'lose', 'start', 'win', 'freeze'] },
  every: { a: ['monster', 'coin', 'lava', 'key'], d: ['wander', 'chase', 'spawn'] },
  score: { d: ['win', 'freeze'] },
} as const;
const MAX_RULES = 20;
export const BOARD_TIMES = [0, 60, 120, 180, 300];

export function cleanBoard(raw: unknown): Json {
  const b = (raw && typeof raw === 'object' ? raw : {}) as Json;
  const tiles = Array.isArray(b.tiles) ? b.tiles : [];
  if (tiles.length !== BOARD_H || !tiles.every((row) => typeof row === 'string' && row.length === BOARD_W && [...row].every((ch) => PIECES.includes(ch)))) {
    throw new HttpError(400, "That board isn't one this version of Peiskos can play.");
  }
  const starts = tiles.join('').split('s').length - 1;
  if (!starts) throw new HttpError(400, 'Put at least one Start on the board.');
  if (starts > 8) throw new HttpError(400, 'A board can have up to 8 starts.');
  const list = Array.isArray(b.rules) ? b.rules : [];
  if (list.length > MAX_RULES) throw new HttpError(400, `A game can have up to ${MAX_RULES} rules.`);
  const rules = list.map((r: unknown) => {
    const rule = (r && typeof r === 'object' ? r : {}) as Json;
    const kind = rule.k === 'touch' || rule.k === 'every' || rule.k === 'score' ? rule.k : null;
    if (!kind) throw new HttpError(400, "One of the rules isn't one this version of Peiskos knows.");
    const spec = RULES[kind] as { a?: readonly string[]; d: readonly string[] };
    if (!spec.d.includes(String(rule.d)) || (spec.a && !spec.a.includes(String(rule.a)))) throw new HttpError(400, "One of the rules isn't one this version of Peiskos knows.");
    if (kind === 'score') {
      const n = Number(rule.n);
      if (!Number.isInteger(n) || n < 1 || n > 99) throw new HttpError(400, 'Points in a rule go from 1 to 99.');
      return { k: kind, n, d: rule.d };
    }
    return { k: kind, a: rule.a, d: rule.d };
  });
  const time = Number(b.time ?? 0);
  if (!BOARD_TIMES.includes(time)) throw new HttpError(400, 'Pick a time limit from the list.');
  if (!time && !rules.some((r) => r.d === 'win')) throw new HttpError(400, 'Add a way to win: a rule that wins, or a time limit.');
  return { tiles, rules, time };
}

/** A format's cards, checked and tidied. Card n is counted from 1 in what people are told. */
export function cleanCards(kind: MadeKind, raw: unknown): Json[] | Json {
  if (kind === 'board') return cleanBoard(raw);
  if (kind === 'code') {
    const html = typeof (raw as Json)?.html === 'string' ? String((raw as Json).html) : '';
    if (!html.trim()) throw new HttpError(400, 'Write the game\'s page first.');
    if (html.length > MAX_MADE_CODE) throw new HttpError(400, `Keep the game's page under ${MAX_MADE_CODE / 1000} KB.`);
    return { html };
  }
  const list = Array.isArray(raw) ? raw : [];
  if (list.length < MIN_CARDS) throw new HttpError(400, `A game needs at least ${MIN_CARDS} cards.`);
  if (list.length > MAX_MADE_CARDS) throw new HttpError(400, `A game can have up to ${MAX_MADE_CARDS} cards.`);
  const cards = list.map((c: unknown, i) => {
    const card = (c && typeof c === 'object' ? c : {}) as Json;
    const on = (what: string) => `${what} on card ${i + 1}`;
    if (kind === 'quiz') {
      const q = text(card.q, on('question'), 200);
      const right = text(card.right, on('right answer'), 80);
      const wrong = (Array.isArray(card.wrong) ? card.wrong : []).filter((w) => typeof w === 'string' && w.trim()).map((w) => text(w, on('wrong answer'), 80));
      if (wrong.length < 1 || wrong.length > 3) throw new HttpError(400, `Give card ${i + 1} one to three wrong answers.`);
      const all = [right, ...wrong];
      if (all.some((a, j) => all.findIndex((b) => same(a, b)) !== j)) throw new HttpError(400, `Each answer on card ${i + 1} must be different.`);
      return { q, right, wrong };
    }
    if (kind === 'whosaid') return { quote: text(card.quote, on('quote'), 200), who: text(card.who, on('name'), 40) };
    if (kind === 'wyr') {
      const a = text(card.a, on('first choice'), 100);
      const b = text(card.b, on('second choice'), 100);
      if (same(a, b)) throw new HttpError(400, `The two choices on card ${i + 1} are the same.`);
      return { a, b };
    }
    return { s: text(card.s, on('statement'), 150) };
  });
  if (kind === 'whosaid' && new Set(cards.map((c) => String(c.who).toLowerCase())).size < 2) {
    throw new HttpError(400, 'Who said it needs quotes from at least two different people.');
  }
  return cards;
}

export function madeGames(ctx: MadeGamesContext) {
  const { db, route } = ctx;

  const hearth = (userId: number, raw: unknown) => {
    const serverId = Number(raw);
    if (!ctx.isBurrow(serverId) || !ctx.isMember(serverId, userId)) throw new HttpError(404, "That hearth is gone, or you're not in it.");
    return serverId;
  };
  const get = (id: number) => db.prepare('SELECT * FROM made_games WHERE id = ?').get(id) as Row | undefined;
  /** A made game in a hearth you're in. */
  const yours = (userId: number, raw: unknown) => {
    const row = get(Number(raw));
    if (!row || !ctx.isMember(row.server_id, userId)) throw new HttpError(404, "That game isn't there any more.");
    return row;
  };
  const canRemove = (row: Row, userId: number) => row.author_id === userId || ctx.can(row.server_id, userId, 'messages');
  const kindOf = (v: unknown): MadeKind => {
    const k = MADE_KINDS.find((x) => x === v);
    if (!k) throw new HttpError(400, 'Pick what kind of game it is.');
    return k;
  };
  const count = (serverId: number) => (db.prepare('SELECT COUNT(*) AS n FROM made_games WHERE server_id = ?').get(serverId) as { n: number }).n;
  const roomFor = (serverId: number) => {
    if (count(serverId) >= MAX_MADE_GAMES) throw new HttpError(400, `A hearth can have up to ${MAX_MADE_GAMES} made games. Remove one first.`);
  };

  const summary = (row: Row, userId: number) => ({
    id: row.id,
    serverId: row.server_id,
    title: row.title,
    kind: row.kind,
    cards: ((c) => (Array.isArray(c) ? c.length : 0))(JSON.parse(row.cards) as unknown),
    authorId: row.author_id,
    author: row.author_id === null ? 'Someone who left' : ctx.nameIn(row.server_id, row.author_id),
    mine: row.author_id === userId,
    canRemove: canRemove(row, userId),
    updatedAt: row.updated_at,
  });
  const full = (row: Row, userId: number) => ({ ...summary(row, userId), cards: JSON.parse(row.cards) as Json[] | Json });

  const insert = (serverId: number, userId: number, kind: MadeKind, title: string, cards: Json[] | Json) => {
    const t = ctx.now();
    const { lastInsertRowid } = db.prepare('INSERT INTO made_games (server_id, author_id, kind, title, cards, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)')
      .run(serverId, userId, kind, title, JSON.stringify(cards), t, t);
    return get(Number(lastInsertRowid))!;
  };

  route('GET', '/api/servers/:id/made-games', ({ user, params }) => {
    const serverId = hearth(user.id, params[0]);
    const rows = db.prepare('SELECT * FROM made_games WHERE server_id = ? ORDER BY updated_at DESC, id DESC').all(serverId) as Row[];
    return { games: rows.map((r) => summary(r, user.id)), max: MAX_MADE_GAMES, canManage: ctx.can(serverId, user.id, 'messages') };
  });

  route('GET', '/api/made-games/:id', ({ user, params }) => ({ game: full(yours(user.id, params[0]), user.id) }));

  route('POST', '/api/servers/:id/made-games', ({ user, params, body }) => {
    const serverId = hearth(user.id, params[0]);
    ctx.notTooFast(user.id);
    const kind = kindOf(body.kind);
    const title = text(body.title, 'name', MAX_MADE_TITLE);
    const cards = cleanCards(kind, body.cards);
    roomFor(serverId);
    return { game: full(insert(serverId, user.id, kind, title, cards), user.id) };
  });

  // Only whoever made it changes it; others can make their own copy.
  route('PUT', '/api/made-games/:id', ({ user, params, body }) => {
    const row = yours(user.id, params[0]);
    if (row.author_id !== user.id) throw new HttpError(403, 'Only whoever made this game can change it. Make your own copy to change it.');
    ctx.notTooFast(user.id);
    const title = text(body.title, 'name', MAX_MADE_TITLE);
    const cards = cleanCards(row.kind, body.cards);
    db.prepare('UPDATE made_games SET title = ?, cards = ?, updated_at = ? WHERE id = ?').run(title, JSON.stringify(cards), ctx.now(), row.id);
    return { game: full(get(row.id)!, user.id) };
  });

  route('DELETE', '/api/made-games/:id', ({ user, params }) => {
    const row = yours(user.id, params[0]);
    if (!canRemove(row, user.id)) throw new HttpError(403, 'Only whoever made this game, the host or a moderator can remove it.');
    db.prepare('DELETE FROM made_games WHERE id = ?').run(row.id);
    if (row.author_id !== user.id) ctx.audit(row.server_id, user.id, 'game_remove', row.author_id, row.title);
    ctx.removed(row.id);
    return { ok: true };
  });

  // A copy, to change as your own: into the same hearth, or another one you're in.
  route('POST', '/api/made-games/:id/copy', ({ user, params, body }) => {
    const row = yours(user.id, params[0]);
    const serverId = body.serverId === undefined ? row.server_id : hearth(user.id, body.serverId);
    ctx.notTooFast(user.id);
    roomFor(serverId);
    const title = serverId === row.server_id ? `${row.title.slice(0, MAX_MADE_TITLE - 7)} (copy)` : row.title;
    return { game: full(insert(serverId, user.id, row.kind, title, JSON.parse(row.cards) as Json[] | Json), user.id) };
  });

  // ---- code games: a page served sealed off, opened with a short-lived ticket

  // Tickets are signed with a key made at start, so they last until Peiskos restarts at most.
  const ticketKey = randomBytes(32);
  const TICKET_MS = 10 * 60 * 1000;
  const sign = (text: string) => createHmac('sha256', ticketKey).update(text).digest('base64url');
  route('GET', '/api/made-games/:id/ticket', ({ user, params }) => {
    const row = yours(user.id, params[0]);
    if (row.kind !== 'code') throw new HttpError(400, "That game isn't a code game.");
    const text = `${row.id}.${user.id}.${ctx.now() + TICKET_MS}`;
    return { path: `/api/made-games/${row.id}/page?t=${text}.${sign(text)}` };
  });

  /** The code game's page, for a frame that can't send a login (so the ticket says who it's for). */
  const servePage = (req: IncomingMessage, res: ServerResponse, id: number, url: URL) => {
    const [gid, uid, exp, sig = ''] = String(url.searchParams.get('t') ?? '').split('.');
    const want = sign(`${gid}.${uid}.${exp}`);
    const good = Number(gid) === id && sig.length === want.length && timingSafeEqual(Buffer.from(sig), Buffer.from(want)) && Number(exp) > ctx.now();
    const row = good ? get(id) : undefined;
    if (!row || row.kind !== 'code' || !ctx.isMember(row.server_id, Number(uid))) {
      return res.writeHead(404, { 'content-type': 'text/plain; charset=utf-8', 'cache-control': 'no-store' }).end('This game isn\'t here any more.');
    }
    // After the doctype, so the page isn't put in quirks mode.
    const html = String((JSON.parse(row.cards) as { html: string }).html).replace(/^(\s*<!doctype[^>]*>)?/i, (doctype) => doctype + PAGE_BRIDGE);
    res.writeHead(200, {
      'content-type': 'text/html; charset=utf-8',
      'cache-control': 'no-store',
      // The sandbox makes the page its own opaque origin wherever it's opened, even in a tab of its
      // own: it can't read Peiskos's storage or act as anyone. No network, no forms, no plugins.
      'content-security-policy': "sandbox allow-scripts; default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data: blob:; media-src data: blob:; font-src data:; connect-src 'none'; form-action 'none'; base-uri 'none'",
      'permissions-policy': 'camera=(), microphone=(), geolocation=(), display-capture=(), payment=(), usb=()',
      'referrer-policy': 'no-referrer',
      'x-content-type-options': 'nosniff',
    });
    res.end(req.method === 'HEAD' ? undefined : html);
  };

  return {
    servePage,
    /** The made game a fire may start: one from the fire's own hearth. */
    forHearth: (serverId: number, id: number) => {
      const row = get(id);
      return row && row.server_id === serverId ? { id: row.id, title: row.title, kind: row.kind } : null;
    },
  };
}

/**
 * Put in front of every code game's page: the Peiskos object a game talks through. Messages go to
 * the engine page that framed it (games/maker), which passes them on to the other players.
 */
const PAGE_BRIDGE = `<script>
const Peiskos = (() => {
  const handlers = { init: [], players: [], msg: [] };
  const post = (m) => { parent.postMessage(m, '*'); };
  const self = {
    me: null, hostId: null, isHost: false, players: [],
    on(kind, fn) { if (handlers[kind]) handlers[kind].push(fn); },
    send(to, data) { post({ kind: 'send', to, data }); },
    result(scores) { post({ kind: 'result', scores }); },
    leave() { post({ kind: 'leave' }); },
  };
  addEventListener('message', (e) => {
    if (e.source !== parent || !e.data || typeof e.data !== 'object') return;
    const m = e.data;
    if (m.kind === 'init' || m.kind === 'players') {
      if (m.me) self.me = m.me;
      self.hostId = m.hostId;
      self.isHost = !!self.me && self.me.id === m.hostId;
      self.players = m.players || [];
      handlers[m.kind].forEach((fn) => fn(m.kind === 'init' ? self : self.players));
    } else if (m.kind === 'msg') handlers.msg.forEach((fn) => fn(m.from, m.data));
  });
  addEventListener('DOMContentLoaded', () => post({ kind: 'ready' }));
  return self;
})();
</script>
`;
