// Cabins on the hearth map: managers put cabin plots on the map (a 'plot' piece in the layout,
// map-layout.ts), and each member can claim one and make it theirs, outside and in. Anyone in the
// hearth can go inside; on the map, the people in a cabin hear only each other (client/js/cabins.js).
//
// A cabin keeps its looks if its plot goes away in the camp editor: it's off the map until its
// owner claims another plot.
import type { Db } from './db.ts';
import { HttpError, type Json } from './http.ts';
import type { Layout } from './map-layout.ts';

type Handler = (ctx: { user: { id: number }; params: string[]; body: Json; url: URL }) => unknown;

/** What the outside of a cabin can be. Colours are picked by number from the lists in cabins.js. */
export const CABIN_OUTSIDE = {
  styles: ['log', 'aframe', 'cottage'],
  walls: 8,
  roofs: 6,
  doors: 6,
  trims: 3,
  extras: ['lamp', 'boxes', 'lights', 'wreath', 'mailbox', 'garden', 'fence', 'flag', 'woodpile'],
} as const;
/** Furniture, by name: its size in room tiles, and whether it hangs on the back wall. */
export const FURNITURE: Record<string, { w: number; h: number; wall?: boolean; flat?: boolean }> = {
  bed: { w: 2, h: 3 }, rug: { w: 3, h: 2, flat: true }, table: { w: 2, h: 2 }, chair: { w: 1, h: 1 }, sofa: { w: 3, h: 1 },
  lamp: { w: 1, h: 1 }, plant: { w: 1, h: 1 }, shelf: { w: 2, h: 1 }, stove: { w: 2, h: 1 }, records: { w: 1, h: 1 },
  window: { w: 2, h: 1, wall: true }, painting: { w: 1, h: 1, wall: true }, trophy: { w: 2, h: 1, wall: true }, wreath: { w: 1, h: 1, wall: true },
};
/** The room inside every cabin, in tiles; the top two rows are the back wall. */
export const ROOM = { w: 14, h: 10 } as const;
export const MAX_FURNITURE = 40;

type Outside = { style: string; walls: number; roof: number; door: number; trim: number; extras: string[]; name: string };
type Piece = { k: string; x: number; y: number };
export type Cabin = { id: number; ownerId: number; x: number | null; y: number | null; outside: Outside; inside: Piece[] };

export const START_OUTSIDE: Outside = { style: 'log', walls: 1, roof: 0, door: 1, trim: 0, extras: ['lamp'], name: '' };
export const START_INSIDE: Piece[] = [{ k: 'bed', x: 1, y: 2 }, { k: 'rug', x: 5, y: 5 }, { k: 'stove', x: 10, y: 2 }, { k: 'window', x: 4, y: 0 }];

const bad = (what: string) => new HttpError(400, `That cabin has ${what} Peiskos doesn't know.`);
const int = (v: unknown, lo: number, hi: number) => Number.isInteger(v) && (v as number) >= lo && (v as number) <= hi;

/** The outside of a cabin, checked part by part. The name is plain text, at most 24 characters. */
export function cleanOutside(raw: unknown): Outside {
  const r = (raw ?? {}) as Record<string, unknown>;
  if (typeof raw !== 'object' || raw === null) throw bad('an outside');
  if (!(CABIN_OUTSIDE.styles as readonly string[]).includes(r.style as string)) throw bad('a style');
  if (!int(r.walls, 0, CABIN_OUTSIDE.walls - 1) || !int(r.roof, 0, CABIN_OUTSIDE.roofs - 1) || !int(r.door, 0, CABIN_OUTSIDE.doors - 1) || !int(r.trim, 0, CABIN_OUTSIDE.trims - 1)) throw bad('a colour');
  if (!Array.isArray(r.extras) || r.extras.some((e) => !(CABIN_OUTSIDE.extras as readonly string[]).includes(e))) throw bad('an extra');
  if (r.name !== undefined && typeof r.name !== 'string') throw bad('a name');
  const name = String(r.name ?? '').replace(/[\u0000-\u001f\u007f]/g, '').trim().slice(0, 24);
  return { style: r.style as string, walls: r.walls as number, roof: r.roof as number, door: r.door as number, trim: r.trim as number, extras: [...new Set(r.extras as string[])], name };
}

/** The furniture in a cabin, checked: known pieces, inside the room, wall pieces on the wall, nothing on top of anything. */
export function cleanInside(raw: unknown): Piece[] {
  if (!Array.isArray(raw) || raw.length > MAX_FURNITURE) throw bad(Array.isArray(raw) ? 'more furniture than' : 'furniture');
  const out: Piece[] = [];
  for (const p of raw) {
    const k = (p as Piece)?.k, x = (p as Piece)?.x, y = (p as Piece)?.y, f = FURNITURE[k];
    if (!f || !int(x, 0, ROOM.w - f.w)) throw bad('furniture');
    if (f.wall ? y !== 0 : !int(y, 2, ROOM.h - f.h)) throw bad('furniture');
    const clash = out.some((o) => {
      const g = FURNITURE[o.k];
      if (!!g.wall !== !!f.wall || !!g.flat !== !!f.flat) return false;
      return x < o.x + g.w && x + f.w > o.x && y < o.y + g.h && y + f.h > o.y;
    });
    if (clash) throw new HttpError(400, 'Two pieces of furniture are in the same place.');
    out.push({ k, x, y });
  }
  return out;
}

const parse = <T>(text: string | null, fallback: T): T => {
  try {
    return text ? (JSON.parse(text) as T) : fallback;
  } catch {
    return fallback;
  }
};

export type CabinsContext = {
  db: Db;
  route: (method: string, path: string, handler: Handler) => void;
  isMember: (serverId: number, userId: number) => boolean;
  allowed: (serverId: number, user: { id: number }, perm: 'burrow') => unknown;
  serverMemberIds: (serverId: number) => number[];
  sendTo: (userIds: Iterable<number>, event: Json) => void;
  layoutOf: (serverId: number) => Layout | null;
};

export function cabins(ctx: CabinsContext) {
  const { db, route, isMember } = ctx;

  const listOf = (serverId: number): Cabin[] =>
    // Only members' cabins: someone who leaves the hearth finds theirs again if they come back.
    (db.prepare('SELECT c.id, c.owner_id AS ownerId, c.x, c.y, c.outside, c.inside FROM cabins c JOIN members m ON m.server_id = c.server_id AND m.user_id = c.owner_id WHERE c.server_id = ? ORDER BY c.id').all(serverId) as any[]).map((r) => ({
      id: r.id, ownerId: r.ownerId, x: r.x, y: r.y, outside: parse(r.outside, START_OUTSIDE), inside: parse(r.inside, START_INSIDE),
    }));
  const changed = (serverId: number) => ctx.sendTo(ctx.serverMemberIds(serverId), { type: 'cabins', serverId, cabins: listOf(serverId) as unknown as Json });
  const cabinOf = (id: number) => db.prepare('SELECT id, server_id AS serverId, owner_id AS ownerId FROM cabins WHERE id = ?').get(id) as { id: number; serverId: number; ownerId: number } | undefined;
  const hasPlot = (layout: Layout | null, x: number, y: number) => !!layout?.items.some(([k, ix, iy]) => k === 'plot' && ix === x && iy === y);

  route('GET', '/api/servers/:id/cabins', ({ user, params }) => {
    const serverId = Number(params[0]);
    if (!isMember(serverId, user.id)) throw new HttpError(404, 'That hearth is gone');
    return { cabins: listOf(serverId) };
  });

  const offMap = (cabinId: number) => db.prepare('UPDATE cabins SET x = NULL, y = NULL WHERE id = ?').run(cabinId);

  // Claims a free plot: a new cabin, or yours moved there with everything in it.
  route('POST', '/api/servers/:id/cabins', ({ user, params, body }) => {
    const serverId = Number(params[0]);
    if (!isMember(serverId, user.id)) throw new HttpError(404, 'That hearth is gone');
    const x = Number(body.x), y = Number(body.y);
    if (!Number.isInteger(x) || !Number.isInteger(y) || !hasPlot(ctx.layoutOf(serverId), x, y)) throw new HttpError(400, "There's no cabin plot there.");
    const taken = db.prepare('SELECT id, owner_id AS ownerId FROM cabins WHERE server_id = ? AND x = ? AND y = ?').get(serverId, x, y) as { id: number; ownerId: number } | undefined;
    if (taken && taken.ownerId !== user.id) {
      if (isMember(serverId, taken.ownerId)) throw new HttpError(409, 'Someone already has that plot.');
      // Its owner left the hearth, so the plot looks free. Their cabin keeps its looks, off the map, in case they come back.
      offMap(taken.id);
    }
    const mine = db.prepare('SELECT id FROM cabins WHERE server_id = ? AND owner_id = ?').get(serverId, user.id) as { id: number } | undefined;
    if (mine) db.prepare('UPDATE cabins SET x = ?, y = ? WHERE id = ?').run(x, y, mine.id);
    else
      db.prepare('INSERT INTO cabins (server_id, owner_id, x, y, outside, inside, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)')
        .run(serverId, user.id, x, y, JSON.stringify(START_OUTSIDE), JSON.stringify(START_INSIDE), Date.now());
    changed(serverId);
    return { cabins: listOf(serverId) };
  });

  // The owner changes the outside, the furniture, or both.
  route('PUT', '/api/cabins/:id', ({ user, params, body }) => {
    const cabin = cabinOf(Number(params[0]));
    if (!cabin || !isMember(cabin.serverId, user.id)) throw new HttpError(404, 'That cabin is gone.');
    if (cabin.ownerId !== user.id) throw new HttpError(403, "Only the cabin's owner can change it.");
    // Both checked before either is saved, so a refused change saves nothing.
    const outside = body.outside === undefined ? null : JSON.stringify(cleanOutside(body.outside));
    const inside = body.inside === undefined ? null : JSON.stringify(cleanInside(body.inside));
    db.prepare('UPDATE cabins SET outside = COALESCE(?, outside), inside = COALESCE(?, inside) WHERE id = ?').run(outside, inside, cabin.id);
    changed(cabin.serverId);
    return { cabins: listOf(cabin.serverId) };
  });

  // Its owner gives it up, or a manager takes it away.
  route('DELETE', '/api/cabins/:id', ({ user, params }) => {
    const cabin = cabinOf(Number(params[0]));
    if (!cabin || !isMember(cabin.serverId, user.id)) throw new HttpError(404, 'That cabin is gone.');
    if (cabin.ownerId !== user.id) ctx.allowed(cabin.serverId, user, 'burrow');
    db.prepare('DELETE FROM cabins WHERE id = ?').run(cabin.id);
    changed(cabin.serverId);
    return { cabins: listOf(cabin.serverId) };
  });

  return {
    /** Whether a cabin is on this hearth's map, so someone can be inside it. */
    onMap(serverId: number, cabinId: number) {
      return !!db.prepare('SELECT 1 FROM cabins WHERE id = ? AND server_id = ? AND x IS NOT NULL').get(cabinId, serverId);
    },
    /** The layout changed: cabins whose plot went are off the map until their owner claims another. */
    layoutChanged(serverId: number, layout: Layout | null) {
      let moved = false;
      // Every cabin here, also those of people who left: they may come back.
      const placed = db.prepare('SELECT id, x, y FROM cabins WHERE server_id = ? AND x IS NOT NULL').all(serverId) as { id: number; x: number; y: number }[];
      for (const c of placed) {
        if (hasPlot(layout, c.x, c.y)) continue;
        offMap(c.id);
        moved = true;
      }
      if (moved) changed(serverId);
    },
  };
}
