// Holiday gifts: in December, someone in a hearth can leave a small gift at another person's seat
// there. It waits, wrapped, until they next sit down at one of the hearth's fires and open it. Who
// has a gift waiting shows at their seat for everyone; who it's from and the note in it are only
// for the person it's for (and the person who left it, who can take it back until it's opened).
import type { Handler } from './app.ts';
import type { Db } from './db.ts';
import { HttpError, type Json } from './http.ts';
import { withoutBidi } from './text.ts';

/** What can be in a gift. The client draws each one (GIFT_KINDS in js/holidays.js). */
export const GIFT_KINDS = ['cocoa', 'gingerbread', 'mittens', 'snowglobe', 'candle', 'ornament'] as const;
export const MAX_GIFT_NOTE = 140;
/** Gifts one person can leave in a day, across every hearth. */
export const MAX_GIFTS_A_DAY = 20;

/**
 * Whether it's the holiday season: December and New Year's Day, wherever the people are. The
 * server's clock is UTC, so the season runs from when December starts on the earliest time zone
 * to when New Year's Day ends on the latest.
 */
export function holidaySeason(at: number) {
  const inSeason = (t: number) => { const d = new Date(t); return d.getUTCMonth() === 11 || (d.getUTCMonth() === 0 && d.getUTCDate() === 1); };
  return inSeason(at + 14 * 3600_000) || inSeason(at - 12 * 3600_000);
}

export interface GiftsContext {
  blockedEitherWay: (a: number, b: number) => boolean;
  db: Db;
  isMember: (serverId: number, userId: number) => boolean;
  nameIn: (serverId: number, userId: number) => string;
  notTooFast: (userId: number) => void;
  now: () => number;
  route: (method: string, path: string, handler: Handler, auth?: boolean) => unknown;
  sendTo: (userIds: number[], event: Json) => void;
  serverKind: (serverId: number) => string | undefined;
  serverMemberIds: (serverId: number) => number[];
  serverMuted: (serverId: number, userId: number) => boolean;
  /** 'on' or 'off' to hold the season there whatever the date (HOLIDAY_SEASON); anything else goes by the date. */
  season?: string;
}

type GiftRow = { id: number; serverId: number; fromId: number; toId: number; kind: string; note: string; createdAt: number; openedAt: number | null };
const COLS = 'id, server_id AS serverId, from_id AS fromId, to_id AS toId, kind, note, created_at AS createdAt, opened_at AS openedAt';

export function gifts(ctx: GiftsContext) {
  const { blockedEitherWay, db, isMember, nameIn, notTooFast, now, route, sendTo, serverKind, serverMemberIds, serverMuted } = ctx;
  const inSeason = () => (ctx.season === 'on' ? true : ctx.season === 'off' ? false : holidaySeason(now()));
  const giftById = (id: number) => db.prepare(`SELECT ${COLS} FROM gifts WHERE id = ?`).get(id) as GiftRow | undefined;

  /**
   * A hearth's gifts as one person sees them: who has one waiting (everyone sees the wrapped box),
   * the ones waiting for them, and the ones they've left that haven't been opened.
   */
  const giftsIn = (serverId: number, viewerId: number) => {
    // Someone who has left the hearth since takes no part: their gifts wait in case they come back.
    const waiting = (db.prepare(`SELECT ${COLS} FROM gifts WHERE server_id = ? AND opened_at IS NULL ORDER BY id`).all(serverId) as GiftRow[])
      .filter((g) => isMember(serverId, g.toId) && isMember(serverId, g.fromId));
    return {
      season: inSeason(),
      waiting: [...new Set(waiting.map((g) => g.toId))],
      mine: waiting.filter((g) => g.toId === viewerId).map((g) => ({ id: g.id, fromId: g.fromId, from: nameIn(serverId, g.fromId), kind: g.kind, note: g.note, createdAt: g.createdAt })),
      sent: waiting.filter((g) => g.fromId === viewerId).map((g) => ({ id: g.id, toId: g.toId, kind: g.kind, createdAt: g.createdAt })),
    };
  };
  const sendGifts = (serverId: number) => {
    for (const id of serverMemberIds(serverId)) sendTo([id], { type: 'gifts', serverId, gifts: giftsIn(serverId, id) });
  };

  route('POST', '/api/servers/:id/gifts', ({ user, params, body }) => {
    const serverId = Number(params[0]);
    if (serverKind(serverId) !== 'burrow' || !isMember(serverId, user.id)) throw new HttpError(404, "That hearth is gone, or you're not in it.");
    if (!inSeason()) throw new HttpError(400, 'Gifts can be left in December, until New Year\'s Day.');
    const toId = Number(body.to);
    if (toId === user.id) throw new HttpError(400, "You can't leave a gift for yourself.");
    if (!Number.isInteger(toId) || !isMember(serverId, toId) || blockedEitherWay(user.id, toId)) throw new HttpError(404, "They're not in this hearth.");
    if (serverMuted(serverId, user.id)) throw new HttpError(403, "You can't leave gifts here while you're muted or timed out.");
    const kind = String(body.kind ?? '');
    if (!(GIFT_KINDS as readonly string[]).includes(kind)) throw new HttpError(400, 'Pick what to put in the gift.');
    const note = typeof body.note === 'string' ? withoutBidi(body.note).replace(/\s+/g, ' ').trim() : '';
    if (note.length > MAX_GIFT_NOTE) throw new HttpError(400, `A gift's note can be at most ${MAX_GIFT_NOTE} characters.`);
    notTooFast(user.id);
    if (db.prepare('SELECT 1 FROM gifts WHERE server_id = ? AND from_id = ? AND to_id = ? AND opened_at IS NULL').get(serverId, user.id, toId)) {
      throw new HttpError(409, "Your last gift to them hasn't been opened yet.");
    }
    const today = (db.prepare('SELECT COUNT(*) AS n FROM gifts WHERE from_id = ? AND created_at > ?').get(user.id, now() - 86400_000) as { n: number }).n;
    if (today >= MAX_GIFTS_A_DAY) throw new HttpError(429, `You've left ${MAX_GIFTS_A_DAY} gifts today, the most in a day. Try again tomorrow.`);
    const r = db.prepare('INSERT INTO gifts (server_id, from_id, to_id, kind, note, created_at) VALUES (?, ?, ?, ?, ?, ?)')
      .run(serverId, user.id, toId, kind, note, now());
    sendGifts(serverId);
    return { id: Number(r.lastInsertRowid) };
  });

  // Opening one: only the person it's for.
  route('POST', '/api/gifts/:id/open', ({ user, params }) => {
    const g = giftById(Number(params[0]));
    if (!g || g.toId !== user.id || !isMember(g.serverId, user.id)) throw new HttpError(404, 'That gift is gone. It may have been taken back.');
    if (g.openedAt === null) {
      db.prepare('UPDATE gifts SET opened_at = ? WHERE id = ?').run(now(), g.id);
      sendGifts(g.serverId);
      sendTo([g.fromId], { type: 'gift_opened', serverId: g.serverId, giftId: g.id, by: user.id, name: nameIn(g.serverId, user.id), kind: g.kind });
    }
    return { id: g.id, fromId: g.fromId, from: nameIn(g.serverId, g.fromId), kind: g.kind, note: g.note, createdAt: g.createdAt };
  });

  // Taking one back before it's opened: only whoever left it.
  route('DELETE', '/api/gifts/:id', ({ user, params }) => {
    const g = giftById(Number(params[0]));
    if (!g || g.fromId !== user.id || g.openedAt !== null) throw new HttpError(404, 'That gift is gone. It may have been opened.');
    db.prepare('DELETE FROM gifts WHERE id = ?').run(g.id);
    sendGifts(g.serverId);
    return { ok: true };
  });

  return { giftsIn };
}
