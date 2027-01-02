// Hearthland: a hearth as a map you walk around. The fires, the dock and the casino are places on
// it; walking into a fire's ring joins that fire's call (the app does that through the usual voice
// join). The server keeps two things here: a person's look (saved), and where everyone on a
// hearth's map is standing right now (in memory only, sent to the others on that map).
//
// The map call: everyone on a hearth's map who turns it on is in one LiveKit room, `map-<hearth id>`,
// as `map-<user id>`, and each app plays only the people near it, fading with distance. People
// sitting at a fire are in it too, so walkers nearby hear the fire (the fire's own call carries on
// as before, for older apps). A private fire's people are kept out of it: they hear only each other.
import type { WebSocket } from 'ws';
import type { Db } from './db.ts';
import { HttpError, type Json } from './http.ts';
import { cleanLayout, FIRE_SPOTS, readLayout, ringOf, type Layout } from './map-layout.ts';
import { mapCallToken, removeFromRoom, type VoiceOptions } from './voice.ts';

export { FIRE_SPOTS };

type Handler = (ctx: { user: { id: number }; params: string[]; body: Json; url: URL }) => unknown;

// The standard map's size in tiles (client/js/hearthland.js draws it). A hearth's own layout
// (map-layout.ts) can make its map bigger.
export const MAP_W = 44;
export const MAP_H = 30;

// What a character can wear. Colours are picked by number from the palettes in hearthland.js.
export const LOOK_PARTS = {
  skin: 6,
  hair: 8,
  topColor: 9,
  pants: 4,
  hairStyle: ['short', 'long', 'bun', 'spiky', 'bald'],
  top: ['tee', 'hoodie', 'jacket', 'sweater'],
  hat: ['none', 'beanie', 'cap', 'straw', 'antlers', 'crown', 'frost'],
  // The free pets that follow you on the map. A casino pet out in a hearth follows you there instead.
  pet: ['none', 'cat', 'dog', 'fox', 'bunny', 'axolotl', 'owl'],
} as const;
export type Look = { skin: number; hair: number; topColor: number; pants: number; hairStyle: string; top: string; hat: string; pet: string };

/** A look sent by an app, with every part checked; anything off is refused rather than guessed at. */
export function cleanLook(raw: unknown): Look {
  const r = (raw ?? {}) as Record<string, unknown>;
  if (typeof raw !== 'object' || raw === null) throw new HttpError(400, 'Pick a look first');
  const num = (k: 'skin' | 'hair' | 'topColor' | 'pants') => {
    const v = r[k];
    if (!Number.isInteger(v) || (v as number) < 0 || (v as number) >= LOOK_PARTS[k]) throw new HttpError(400, "That look has a part Peiskos doesn't know");
    return v as number;
  };
  const word = (k: 'hairStyle' | 'top' | 'hat' | 'pet') => {
    const v = r[k];
    if (typeof v !== 'string' || !(LOOK_PARTS[k] as readonly string[]).includes(v)) throw new HttpError(400, "That look has a part Peiskos doesn't know");
    return v;
  };
  return { skin: num('skin'), hair: num('hair'), topColor: num('topColor'), pants: num('pants'), hairStyle: word('hairStyle'), top: word('top'), hat: word('hat'),
    // Looks saved before pets, and older apps, have none.
    pet: r.pet === undefined ? 'none' : word('pet') };
}

/** A saved look from the database, or null if there's none (or it no longer checks out). */
export function readLook(text: string | null | undefined): Look | null {
  if (!text) return null;
  try {
    return cleanLook(JSON.parse(text));
  } catch {
    return null;
  }
}

/** A spot on the map: where someone's feet are, in tiles, and whether they're walking. */
export function cleanSpot(raw: unknown, w = MAP_W, h = MAP_H): { x: number; y: number; moving: boolean } | null {
  const r = (raw ?? {}) as Record<string, unknown>;
  const x = Number(r.x), y = Number(r.y);
  if (!Number.isFinite(x) || !Number.isFinite(y)) return null;
  // Rounded, so a position is a few bytes and nobody can stuff anything else in it.
  const round = (v: number, max: number) => Math.round(Math.min(max, Math.max(0, v)) * 100) / 100;
  return { x: round(x, w), y: round(y, h), moving: r.moving === true };
}

type Walker = { ws: WebSocket; x: number; y: number; moving: boolean; talk?: boolean; inside?: number | null };
type Fire = { id: number; serverId: number; privateFire: number };

export const mapCallRoom = (serverId: number) => `map-${serverId}`;
export const mapCallIdentity = (userId: number) => `map-${userId}`;

export type HearthlandContext = {
  db: Db;
  route: (method: string, path: string, handler: Handler) => void;
  isMember: (serverId: number, userId: number) => boolean;
  sendTo: (userIds: Iterable<number>, event: Json) => void;
  userChanged: (userId: number) => unknown;
  /** Someone moved on a map or left it (listening nearby checks they're still near enough). */
  moved?: (userId: number) => void;
  allowed: (serverId: number, user: { id: number }, perm: 'burrow') => unknown;
  audit: (serverId: number, actorId: number, action: string, targetId: number | null, detail?: string) => void;
  sendServerUpdate: (serverId: number) => void;
  voice?: VoiceOptions;
  /** Muted for everyone by a moderator, or timed out. */
  serverMuted?: (serverId: number, userId: number) => boolean;
  /** A hearth's fires. */
  firesOf?: (serverId: number) => Fire[];
  /** Who sits at which fire. */
  inVoice?: Map<number, number>;
  /** Whether a cabin is on this hearth's map (cabins.ts). */
  cabinOnMap?: (serverId: number, cabinId: number) => boolean;
  /** The layout was saved (cabins whose plot went come off the map). */
  layoutChanged?: (serverId: number, layout: Layout | null) => void;
  /** Whether someone may wear a hat they have to earn (Ashwood's Frost antler crown). */
  mayWear?: (userId: number, hat: string) => boolean;
};

export function hearthland(ctx: HearthlandContext) {
  const { db, route, isMember, sendTo } = ctx;
  const maps = new Map<number, Map<number, Walker>>(); // hearth id -> user id -> where they stand
  const onMap = new Map<WebSocket, number>(); // each connection's map, if it's on one

  const mapOn = (serverId: number) =>
    !!(db.prepare("SELECT hearthland FROM servers WHERE id = ? AND kind = 'burrow'").get(serverId) as { hearthland: number } | undefined)?.hearthland;

  // Every step someone takes on a map asks for its layout, which can be thousands of pieces, so it's
  // read out of its text again only when a new one has been saved.
  const layouts = new Map<number, { rev: number; layout: Layout | null }>();
  const layoutOf = (serverId: number): Layout | null => {
    const rev = (db.prepare('SELECT map_rev AS rev FROM servers WHERE id = ?').get(serverId) as { rev: number } | undefined)?.rev;
    if (rev === undefined) {
      layouts.delete(serverId);
      return null;
    }
    const known = layouts.get(serverId);
    if (known?.rev === rev) return known.layout;
    const { text } = db.prepare('SELECT map_layout AS text FROM servers WHERE id = ?').get(serverId) as { text: string | null };
    const layout = readLayout(text);
    layouts.set(serverId, { rev, layout });
    return layout;
  };
  const fireIdsOf = (serverId: number) =>
    new Set((db.prepare("SELECT id FROM channels WHERE server_id = ? AND kind = 'voice'").all(serverId) as { id: number }[]).map((r) => r.id));

  const trailsTo = (layout: Layout | null) => new Set((layout?.items ?? []).flatMap((it) => (it[0] === 'trail' && it[3] !== 'wilds' ? [it[3]] : [])));
  /**
   * A new trail can only lead to a hearth the person saving is in, so a layout can't be used to
   * find out which hearths exist. Trails already on the map stay as they are.
   */
  const checkTrails = (serverId: number, userId: number, layout: Layout) => {
    const had = trailsTo(layoutOf(serverId));
    for (const to of trailsTo(layout)) {
      if (to === serverId) throw new HttpError(400, "A trail can't lead to the hearth it's on.");
      if (had.has(to)) continue;
      const hearth = db.prepare("SELECT 1 FROM servers WHERE id = ? AND kind != 'dm'").get(to);
      if (!hearth || !isMember(to, userId)) throw new HttpError(400, "A trail can only lead to a hearth you're in.");
    }
  };

  const others = (serverId: number, userId: number) => [...(maps.get(serverId)?.keys() ?? [])].filter((id) => id !== userId);

  /** Whether someone sits at a private fire in this hearth (and so isn't in its map call). */
  const atPrivateFire = (serverId: number, userId: number) => {
    const at = ctx.inVoice?.get(userId);
    return at !== undefined && !!ctx.firesOf?.(serverId).find((c) => c.id === at)?.privateFire;
  };
  /** Out of the map call: out of LiveKit's room too, and the others on the map are told. */
  const stopTalk = (serverId: number, userId: number, w: Walker | undefined, tellOthers = true) => {
    if (!w?.talk) return;
    w.talk = false;
    if (ctx.voice)
      removeFromRoom(ctx.voice, mapCallRoom(serverId), mapCallIdentity(userId)).catch((err) =>
        console.warn(`Couldn't take ${userId} out of ${mapCallRoom(serverId)}: ${err.message}`),
      );
    if (tellOthers) sendTo(others(serverId, userId), { type: 'map_talk', serverId, userId, talk: false });
  };

  /** Off the map they were on, telling the others there. Only the connection that's on it counts. */
  const leave = (userId: number, ws: WebSocket) => {
    const serverId = onMap.get(ws);
    if (serverId === undefined) return;
    onMap.delete(ws);
    const map = maps.get(serverId);
    if (map?.get(userId)?.ws !== ws) return;
    stopTalk(serverId, userId, map.get(userId), false);
    map.delete(userId);
    if (!map.size) maps.delete(serverId);
    sendTo(others(serverId, userId), { type: 'map_gone', serverId, userId });
    ctx.moved?.(userId);
  };

  // The hearth's own layout. Anyone in the hearth can read it; its managers change it, or put the
  // standard map back with { layout: null }.
  route('GET', '/api/servers/:id/map-layout', ({ user, params }) => {
    const serverId = Number(params[0]);
    if (!isMember(serverId, user.id)) throw new HttpError(404, 'That hearth is gone');
    return { layout: layoutOf(serverId) };
  });
  route('PUT', '/api/servers/:id/map-layout', ({ user, params, body }) => {
    const serverId = Number(params[0]);
    if (!isMember(serverId, user.id)) throw new HttpError(404, 'That hearth is gone');
    ctx.allowed(serverId, user, 'burrow');
    const layout = body.layout === null ? null : cleanLayout(body.layout, fireIdsOf(serverId));
    if (layout) checkTrails(serverId, user.id, layout);
    db.prepare('UPDATE servers SET map_layout = ?, map_rev = map_rev + 1 WHERE id = ?').run(layout ? JSON.stringify(layout) : null, serverId);
    ctx.audit(serverId, user.id, 'burrow_edit', null, layout ? 'hearth map layout' : 'hearth map layout (back to the standard map)');
    ctx.sendServerUpdate(serverId);
    ctx.layoutChanged?.(serverId, layout);
    // Whoever is standing somewhere that's now off the map comes back inside it.
    const map = maps.get(serverId);
    if (map && layout) for (const wk of map.values()) { wk.x = Math.min(wk.x, layout.w); wk.y = Math.min(wk.y, layout.h); }
    const { mapRev } = db.prepare('SELECT map_rev AS mapRev FROM servers WHERE id = ?').get(serverId) as { mapRev: number };
    return { layout, mapRev };
  });

  // A pass into the hearth's map call. Only for someone standing on the map, and not while they sit
  // at a private fire. It sends nothing but a microphone (and the voice key exchange).
  route('POST', '/api/servers/:id/map-call', ({ user, params }) => {
    const serverId = Number(params[0]);
    if (!isMember(serverId, user.id)) throw new HttpError(404, 'That hearth is gone');
    if (!ctx.voice) throw new HttpError(503, "Fires aren't set up on this server yet. Tell whoever runs it.");
    if (!mapOn(serverId)) throw new HttpError(403, 'This hearth has no map.');
    if (!maps.get(serverId)?.has(user.id)) throw new HttpError(403, 'Open the hearth map first.');
    if (atPrivateFire(serverId, user.id)) throw new HttpError(403, "You're at a private fire.");
    const me = db.prepare('SELECT id, username FROM users WHERE id = ?').get(user.id) as { id: number; username: string };
    return { url: ctx.voice.url ?? null, token: mapCallToken(ctx.voice, me, mapCallRoom(serverId), !ctx.serverMuted?.(serverId, user.id)), identity: mapCallIdentity(user.id) };
  });

  route('PUT', '/api/me/look', ({ user, body }) => {
    const look = cleanLook(body.look);
    if (ctx.mayWear && !ctx.mayWear(user.id, look.hat)) throw new HttpError(403, 'Beat the Hush Warden in Ashwood to wear that.');
    db.prepare('UPDATE users SET look = ? WHERE id = ?').run(JSON.stringify(look), user.id);
    ctx.userChanged(user.id);
    return { look };
  });

  return {
    /**
     * { type: 'map', serverId, x, y, moving } is where you stand on a hearth's map (the first one
     * puts you on it and sends back everyone already there); { type: 'map', serverId: null } leaves.
     */
    handle(user: { id: number }, ws: WebSocket, msg: Json) {
      const serverId = msg.serverId == null ? null : Number(msg.serverId);
      if (serverId === null) return leave(user.id, ws);
      const size = layoutOf(serverId);
      // In a cabin, where you stand is in its room (cabins.ts), and only the others inside see you.
      const inside = msg.inside == null ? null : Number(msg.inside);
      if (inside !== null && !ctx.cabinOnMap?.(serverId, inside)) return;
      const spot = cleanSpot(msg, size?.w, size?.h);
      if (!spot) return;
      Object.assign(spot, { inside });
      if (!isMember(serverId, user.id) || !mapOn(serverId)) {
        leave(user.id, ws);
        throw new HttpError(404, "That hearth has no map, or you're not in it.");
      }
      if (onMap.get(ws) !== serverId) {
        leave(user.id, ws);
        // On another device's map already: this one takes over, and the other is told it's off.
        const was = maps.get(serverId)?.get(user.id);
        if (was && was.ws !== ws) {
          onMap.delete(was.ws);
          was.ws.send(JSON.stringify({ type: 'map_elsewhere', serverId }));
        }
        onMap.set(ws, serverId);
        let map = maps.get(serverId);
        if (!map) maps.set(serverId, (map = new Map()));
        map.set(user.id, { ws, ...spot });
        const walkers = [...map].filter(([id]) => id !== user.id).map(([id, w]) => ({ userId: id, x: w.x, y: w.y, moving: w.moving, talk: !!w.talk, inside: w.inside ?? null }));
        ws.send(JSON.stringify({ type: 'map_state', serverId, walkers }));
      } else Object.assign(maps.get(serverId)!.get(user.id)!, spot);
      sendTo(others(serverId, user.id), { type: 'map_move', serverId, userId: user.id, ...spot });
      ctx.moved?.(user.id);
    },
    /**
     * { type: 'map_talk', serverId, talk } once the app is in the map call, or when it leaves it.
     * Everyone on the map is told, so they know who may have its voice key.
     */
    talk(user: { id: number }, ws: WebSocket, msg: Json) {
      const serverId = Number(msg.serverId);
      const w = maps.get(serverId)?.get(user.id);
      if (!w || w.ws !== ws) return;
      const talk = msg.talk === true;
      if (talk === !!w.talk) return;
      if (!talk) return stopTalk(serverId, user.id, w);
      if (!ctx.voice || atPrivateFire(serverId, user.id)) return;
      w.talk = true;
      sendTo(others(serverId, user.id), { type: 'map_talk', serverId, userId: user.id, talk: true });
    },
    /** Sat down at a fire: a private one takes them out of the map call. */
    seated(userId: number, fire: Fire) {
      if (fire.privateFire) stopTalk(fire.serverId, userId, maps.get(fire.serverId)?.get(userId));
    },
    /**
     * A moderator muted them or let them speak again: out of the map call, which their app joins
     * again by itself with a new pass that says whether they can speak.
     */
    rejoinCall(serverId: number, userId: number) {
      stopTalk(serverId, userId, maps.get(serverId)?.get(userId));
    },
    mapOn,
    layoutOf,
    /**
     * Where a fire's ring is on the hearth's map, for someone who sees `fires` (the hearth's fires,
     * in the list's order): placed by the layout, or the standard map's spots for the first few.
     */
    fireSpot(serverId: number, fires: { id: number }[], channelId: number) {
      const i = fires.findIndex((c) => c.id === channelId);
      if (i < 0) return undefined;
      const layout = layoutOf(serverId);
      if (!layout) return i < FIRE_SPOTS.length ? FIRE_SPOTS[i] : undefined;
      const at = layout.fires[String(channelId)];
      return at ? { x: at[0], y: at[1], r: ringOf(i) } : undefined;
    },
    /** Where someone stands on a hearth's map, in tiles, if they're on it. */
    standsAt(serverId: number, userId: number) {
      const w = maps.get(serverId)?.get(userId);
      return w && w.inside == null ? { x: w.x, y: w.y } : undefined;
    },
    closed(userId: number, ws: WebSocket) {
      leave(userId, ws);
    },
    /** The map was turned off, or someone left the hearth: whoever it was is taken off it. */
    clear(serverId: number, userId?: number) {
      const map = maps.get(serverId);
      if (!map) return;
      for (const [id, w] of [...map]) {
        if (userId !== undefined && id !== userId) continue;
        if (!mapOn(serverId) || !isMember(serverId, id)) leave(id, w.ws);
        // A fire made private takes the people at it out of the map call.
        else if (atPrivateFire(serverId, id)) stopTalk(serverId, id, w);
      }
    },
  };
}
