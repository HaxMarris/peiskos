// Listening nearby: on a hearth's map, someone walking near a fire hears it faintly without
// joining. They get a LiveKit pass that can't send anything (so their mic can't reach the fire),
// under an identity of their own (`listen-<id>`), so they can be in their own fire's call at the
// same time. Everyone who can see the fire is told who is listening, and the people at the fire
// only hand a listener the voice key once the listener shows up on that list (client/js/listen-nearby.js).
//
// Fire managers can turn it off per fire (channels.listen_nearby, on by default). Only people
// standing near the fire on the map get a pass, and walking away, leaving the map or losing access
// takes them off the list and out of LiveKit.
import type { WebSocket } from 'ws';
import { HttpError, type Json } from './http.ts';
import type { AppOptions, Channel, User } from './app.ts';
import type { Db } from './db.ts';
import { listenToken, removeFromRoom, type VoiceOptions } from './voice.ts';

type Handler = (ctx: { user: User; params: string[]; body: Json; url: URL }) => unknown;

/** How far past a fire's ring someone may stand and still listen, in map tiles (the app stops at 8). */
export const LISTEN_REACH = 10;
/** Listeners at one fire at a time. */
export const MAX_LISTENERS = 8;
/** How long a listening pass waits for the app to say it's listening before LiveKit drops it. */
const PASS_MS = 60_000;

const LISTEN_PREFIX = 'listen-';
export const listenIdentity = (userId: number) => `${LISTEN_PREFIX}${userId}`;
/** The user behind a listener's LiveKit identity, or null for anyone else. */
export const listenerOf = (identity: string) => (/^listen-\d{1,15}$/.test(identity) ? Number(identity.slice(LISTEN_PREFIX.length)) : null);

export interface ListenContext {
  db: Db;
  opts: AppOptions;
  route: (method: string, path: string, handler: Handler) => void;
  canSee: (channel: Channel, userId: number) => boolean;
  channelById: (id: number) => Channel | undefined;
  visibleRoom: (id: number, userId: number) => Channel;
  usersInVoice: (channelId: number) => number[];
  inVoice: Map<number, number>;
  dmBlockCheck: (serverId: number, userId: number) => void;
  /** A fire shared with another Peiskos server: listening isn't offered there. */
  isJoint: (channelId: number) => boolean;
  /** Whether a hearth has its map turned on. */
  mapOn: (serverId: number) => boolean;
  /** Where someone stands on a hearth's map, in tiles, if they're on it. */
  standsAt: (serverId: number, userId: number) => { x: number; y: number } | undefined;
  /** Where a fire's ring is on the hearth's map, for someone who sees `fires` (in the list's order). */
  fireSpot: (serverId: number, fires: { id: number }[], channelId: number) => { x: number; y: number; r: number } | undefined;
  /** The fire's list changed: tell everyone who can see it. */
  changed: (channelId: number) => void;
}

export function listenNearby(ctx: ListenContext) {
  const { db, opts, route, canSee, channelById, visibleRoom, usersInVoice, inVoice, standsAt, changed } = ctx;
  const listening = new Map<number, { channelId: number; ws: WebSocket }>(); // userId -> the fire they listen to
  const passes = new Map<number, { channelId: number; at: number }>(); // userId -> the last pass they got

  const listenersAt = (channelId: number) => [...listening].filter(([, l]) => l.channelId === channelId).map(([u]) => u);

  const tellLiveKit = (channelId: number, userId: number) => {
    if (opts.voice)
      removeFromRoom(opts.voice as VoiceOptions, `room-${channelId}`, listenIdentity(userId)).catch((err) =>
        console.warn(`Couldn't take listener ${userId} out of room-${channelId}: ${err.message}`),
      );
  };

  /** The fires on the hearth's map as this person sees them: the first few, in the list's order. */
  const spotOf = (channel: Channel, userId: number) => {
    const fires = (db.prepare("SELECT id FROM channels WHERE server_id = ? AND kind = 'voice' ORDER BY COALESCE(position, id), id").all(channel.serverId) as { id: number }[])
      .map((r) => channelById(r.id))
      .filter((c): c is Channel => !!c && canSee(c, userId));
    return ctx.fireSpot(channel.serverId, fires, channel.id);
  };

  /** Why someone can't listen to this fire right now, or null if they can. */
  const problem = (channel: Channel, userId: number) => {
    if (channel.kind !== 'voice' || !canSee(channel, userId)) return "That fire is gone, or you can't see it.";
    if (!ctx.mapOn(channel.serverId)) return 'This hearth has no map.';
    if (!channel.listenNearby) return "This fire's people turned off listening nearby.";
    if (channel.privateFire) return 'This fire is private.';
    if (ctx.isJoint(channel.id)) return "Fires shared with other groups can't be listened to from nearby.";
    if (inVoice.get(userId) === channel.id) return "You're already at this fire.";
    if (!usersInVoice(channel.id).length) return "Nobody's at that fire.";
    const spot = spotOf(channel, userId);
    const at = standsAt(channel.serverId, userId);
    if (!spot || !at || Math.hypot(at.x - spot.x, at.y - spot.y) > spot.r + LISTEN_REACH) return 'Walk closer to that fire to hear it.';
    return null;
  };

  const stop = (userId: number, kick = true) => {
    const was = listening.get(userId);
    passes.delete(userId);
    if (!was) return;
    listening.delete(userId);
    if (kick) tellLiveKit(was.channelId, userId);
    changed(was.channelId);
  };

  route('POST', '/api/channels/:id/listen', ({ user, params }) => {
    const channel = visibleRoom(Number(params[0]), user.id);
    if (channel.kind !== 'voice') throw new HttpError(400, "That's not a fire");
    if (!opts.voice) throw new HttpError(503, "Fires aren't set up on this server yet. Tell whoever runs it.");
    ctx.dmBlockCheck(channel.serverId, user.id);
    const why = problem(channel, user.id);
    if (why) throw new HttpError(403, why);
    if (listenersAt(channel.id).filter((u) => u !== user.id).length >= MAX_LISTENERS)
      throw new HttpError(403, `${MAX_LISTENERS} people are already listening to this fire.`);
    // One fire at a time: a pass for another one ends the last.
    if (listening.get(user.id)?.channelId !== channel.id) stop(user.id);
    passes.set(user.id, { channelId: channel.id, at: Date.now() });
    return { url: opts.voice.url ?? null, token: listenToken(opts.voice, user, `room-${channel.id}`), identity: listenIdentity(user.id) };
  });

  return {
    listenersAt,
    /**
     * { type: 'voice_listen', channelId } once the app is in the room; { channelId: null } when it
     * stops. Only a fire they just got a pass for, and only while they still could get one.
     */
    handle(user: { id: number }, ws: WebSocket, msg: Json) {
      if (msg.channelId == null) return stop(user.id);
      const channelId = Number(msg.channelId);
      const pass = passes.get(user.id);
      const channel = channelById(channelId);
      if (!channel || pass?.channelId !== channelId || Date.now() - pass.at > PASS_MS) return stop(user.id);
      const why = problem(channel, user.id);
      if (why) {
        stop(user.id);
        throw new HttpError(403, why);
      }
      const was = listening.get(user.id);
      if (was?.channelId === channelId && was.ws === ws) return;
      if (was && was.channelId !== channelId) stop(user.id);
      listening.set(user.id, { channelId, ws });
      changed(channelId);
    },
    /** The connection that said it was listening closed. */
    closed(userId: number, ws: WebSocket) {
      if (listening.get(userId)?.ws === ws) stop(userId);
    },
    /** They sat down at a fire: listening to that same fire ends (the app leaves that room itself). */
    seated(userId: number, channelId: number) {
      if (listening.get(userId)?.channelId === channelId) stop(userId, false);
    },
    /** Someone moved on the map, or left it: too far away (or off the map) stops their listening. */
    moved(userId: number) {
      const l = listening.get(userId);
      const channel = l && channelById(l.channelId);
      if (l && (!channel || problem(channel, userId))) stop(userId);
    },
    /** Rooms, roles, members or the fire's setting changed: anyone who can't listen any more stops. */
    recheck() {
      for (const [userId, l] of [...listening]) {
        const channel = channelById(l.channelId);
        if (!channel || problem(channel, userId)) stop(userId);
      }
    },
    /** For matching a fire against LiveKit: whether this listener may be in the room. */
    allowedIn(channelId: number, userId: number) {
      if (listening.get(userId)?.channelId === channelId) return true;
      const pass = passes.get(userId);
      return pass?.channelId === channelId && Date.now() - pass.at < PASS_MS;
    },
  };
}
