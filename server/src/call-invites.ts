// Inviting people to the call you're in, through direct messages. At a hearth's fire, each person
// gets a message in your conversation with them, with a button to join, and their app rings. Someone
// who isn't in the hearth yet gets a one-time invite to it with the message. In a group
// conversation's call, inviting someone adds them to the group and rings them.
import type { AppOptions, Channel, Handler, PostExtras, User } from './app.ts';
import { newInviteCode } from './auth.ts';
import type { Db } from './db.ts';
import { HttpError, type Json } from './http.ts';

/** How many people one invite can go to. */
export const MAX_CALL_INVITES = 10;
/** A hearth invite sent with a call invite works once, for a day. */
const HEARTH_INVITE_MS = 24 * 3600_000;
/** As long as an invite rings. Inviting the same person again in that time does nothing. */
const RING_MS = 30_000;

export interface CallInvitesContext {
  addToGroup: (user: User, serverId: number, ids: unknown) => number[];
  canSee: (channel: Channel, userId: number) => boolean;
  channelById: (id: number) => Channel | undefined;
  db: Db;
  dmPeople: (user: User, ids: unknown) => number[];
  inVoice: Map<number, number>;
  isGroupDm: (serverId: number) => boolean;
  isMember: (serverId: number, userId: number) => boolean;
  notBot: (user: User) => void;
  now: () => number;
  openDmWith: (user: User, otherId: number) => number;
  opts: AppOptions;
  postMessage: (user: User, channelId: number, input: Json, extras?: PostExtras) => Json;
  route: (method: string, path: string, handler: Handler, auth?: boolean) => number;
  sendTo: (userIds: Iterable<number>, event: Json) => void;
  serverKind: (serverId: number) => string | undefined;
  usersInVoice: (channelId: number) => number[];
}

export function callInvites(ctx: CallInvitesContext) {
  const {
    addToGroup, canSee, channelById, db, dmPeople, inVoice, isGroupDm, isMember, notBot, now, openDmWith, opts, postMessage,
    route, sendTo, serverKind, usersInVoice,
  } = ctx;

  // Who is being rung for which fire, and by whom: `${channelId}:${userId}` -> { from, until }.
  const ringing = new Map<string, { from: number; until: number }>();
  const ringingNow = (channelId: number, userId: number) => {
    const r = ringing.get(`${channelId}:${userId}`);
    if (r && r.until <= now()) ringing.delete(`${channelId}:${userId}`);
    return r && r.until > now() ? r : undefined;
  };

  const nameOf = (id: number) =>
    (db.prepare('SELECT COALESCE(display_name, username) AS name FROM users WHERE id = ?').get(id) as { name: string } | undefined)?.name ?? 'Someone';
  const hearthName = (serverId: number) => (db.prepare('SELECT name FROM servers WHERE id = ?').get(serverId) as { name: string }).name;
  const banned = (serverId: number, userId: number) => !!db.prepare('SELECT 1 FROM bans WHERE server_id = ? AND user_id = ?').get(serverId, userId);

  /** The fire you're at, if it's this one. Invites only come from someone in the call. */
  const yourFire = (user: User, channelId: number) => {
    const fire = channelById(channelId);
    if (!fire || fire.kind !== 'voice' || inVoice.get(user.id) !== channelId) throw new HttpError(403, 'Join the call first, then invite people to it.');
    return fire;
  };

  route('POST', '/api/fires/:id/invite', ({ user, params, body }) => {
    notBot(user);
    if (!opts.voice) throw new HttpError(503, "Fires aren't set up on this server yet. Tell whoever runs it.");
    const fire = yourFire(user, Number(params[0]));
    const picked = Array.isArray(body.userIds) ? body.userIds : [];
    if (!picked.length) throw new HttpError(400, 'Pick someone to invite.');
    if (picked.length > MAX_CALL_INVITES) throw new HttpError(400, `You can invite up to ${MAX_CALL_INVITES} people at a time.`);
    const from = { id: user.id, username: user.displayName || user.username };
    const here = new Set(usersInVoice(fire.id));
    const kind = serverKind(fire.serverId);

    // A group conversation's call: they join the group, and it rings for them like any call there.
    if (kind === 'dm') {
      if (!isGroupDm(fire.serverId)) throw new HttpError(400, 'Start a group conversation to call more than one person.');
      const ids = dmPeople(user, picked);
      addToGroup(user, fire.serverId, ids);
      const ringing = ids.filter((id) => !here.has(id));
      sendTo(ringing, { type: 'ring', serverId: fire.serverId, channelId: fire.id, from });
      return { invited: ringing.length };
    }
    if (kind !== 'burrow') throw new HttpError(400, "You can't invite people to this call.");

    // Check everyone first, so a problem with one person sends nothing to anyone.
    const people = dmPeople(user, picked).filter((id) => !here.has(id) && !ringingNow(fire.id, id));
    for (const id of people) {
      if (isMember(fire.serverId, id)) {
        if (!canSee(fire, id)) throw new HttpError(403, `${nameOf(id)} can't see this fire.`);
      } else {
        // A private fire stays with the people chosen for it, even after someone joins the hearth.
        if (fire.private) throw new HttpError(403, `${nameOf(id)} isn't in this hearth, and this fire is private.`);
        if (banned(fire.serverId, id)) throw new HttpError(403, `${nameOf(id)} can't join this hearth.`);
      }
    }
    const hearth = hearthName(fire.serverId);
    for (const id of people) {
      let code: string | null = null;
      if (!isMember(fire.serverId, id)) {
        code = newInviteCode();
        db.prepare('INSERT INTO invites (code, server_id, created_by, created_at, expires_at, max_uses) VALUES (?, ?, ?, ?, ?, 1)')
          .run(code, fire.serverId, user.id, now(), now() + HEARTH_INVITE_MS);
      }
      const dm = openDmWith(user, id);
      const room = db.prepare("SELECT id FROM channels WHERE server_id = ? AND kind = 'text'").get(dm) as { id: number };
      const callInvite = { serverId: fire.serverId, voiceChannelId: fire.id, fire: fire.name, hearth, code };
      // The words are what older apps, alerts and the conversation list show; newer apps show a card.
      postMessage(user, room.id, { content: `Join me at ${fire.name} in ${hearth}.` }, { callInvite });
      for (const [key, r] of ringing) if (r.until <= now()) ringing.delete(key);
      ringing.set(`${fire.id}:${id}`, { from: user.id, until: now() + RING_MS });
      sendTo([id], { type: 'ring', serverId: fire.serverId, channelId: fire.id, from, fire: fire.name, hearth, code });
    }
    return { invited: people.length };
  });

  // Not picking up an invite to a hearth's fire: whoever invited you hears about it.
  route('POST', '/api/fires/:id/invite/decline', ({ user, params }) => {
    const channelId = Number(params[0]);
    const r = ringingNow(channelId, user.id);
    if (r) {
      ringing.delete(`${channelId}:${user.id}`);
      const fire = channelById(channelId);
      if (fire && inVoice.get(r.from) === channelId)
        sendTo([r.from], { type: 'ring_declined', serverId: fire.serverId, userId: user.id, username: user.displayName || user.username });
      // Your other devices stop ringing too.
      if (fire) sendTo([user.id], { type: 'ring_stop', serverId: fire.serverId });
    }
    return { ok: true };
  });
}
