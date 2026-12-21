// Around tonight: someone in a hearth says they're up for a fire tonight. Everyone in the hearth
// sees who is. Once three people are around, the rest of the hearth gets one alert, at most once a
// night per hearth, so it's an invite that happens rather than a ping per person.
import type { Handler } from './app.ts';
import type { Db } from './db.ts';
import { HttpError, type Json } from './http.ts';

/** How many people saying they're around makes the hearth's alert go out. */
export const AROUND_ALERT_AT = 3;
/** One alert per hearth in this long, so a night doesn't alert twice. */
const ALERT_GAP = 12 * 3600_000;
/** "Tonight" ends when the person's own clock says it does (the client sends it), within these bounds. */
const SHORTEST = 30 * 60_000;
const LONGEST = 20 * 3600_000;
const DEFAULT_LENGTH = 6 * 3600_000;

type Prefs = Map<number, { level: string | null; mutedUntil: number | null }>;

export interface AroundContext {
  blocked: (viewer: number, other: number) => boolean;
  db: Db;
  inQuietHours: (userId: number, t?: number) => boolean;
  isMember: (serverId: number, userId: number) => boolean;
  nameIn: (serverId: number, userId: number) => string;
  notifyPrefsOf: (userId: number, serverId: number) => Prefs;
  notTooFast: (userId: number) => void;
  now: () => number;
  online: Set<number>;
  pushTo: (userId: number, message: Json) => void;
  route: (method: string, path: string, handler: Handler, auth?: boolean) => unknown;
  sendTo: (userIds: number[], event: Json) => void;
  serverKind: (serverId: number) => string | undefined;
  serverMemberIds: (serverId: number) => number[];
  statusRow: (userId: number) => { status: string } | undefined;
  userIdle: (userId: number) => boolean;
}

/** "Ana", "Ana and Ben", "Ana, Ben and Cy", "Ana, Ben and 3 others". */
export function namesList(names: string[]) {
  if (names.length <= 2) return names.join(' and ');
  if (names.length === 3) return `${names[0]}, ${names[1]} and ${names[2]}`;
  return `${names[0]}, ${names[1]} and ${names.length - 2} others`;
}

export function around(ctx: AroundContext) {
  const {
    blocked, db, inQuietHours, isMember, nameIn, notifyPrefsOf, notTooFast, now, online, pushTo, route, sendTo, serverKind,
    serverMemberIds, statusRow, userIdle,
  } = ctx;

  /** Who's around tonight in a hearth, earliest first. Someone who has left the hearth since isn't. */
  const aroundNow = (serverId: number) =>
    (db.prepare('SELECT user_id AS id, created_at AS since, until_at AS until FROM around_tonight WHERE server_id = ? AND until_at > ? ORDER BY created_at, user_id')
      .all(serverId, now()) as { id: number; since: number; until: number }[]).filter((r) => isMember(serverId, r.id));

  /** A hearth's "around tonight" as one person sees it: people they've blocked, or who blocked them, are left out. */
  const aroundIn = (serverId: number, viewerId: number) => {
    const people = aroundNow(serverId).filter((p) => p.id === viewerId || (!blocked(viewerId, p.id) && !blocked(p.id, viewerId)));
    return { people, alertAt: AROUND_ALERT_AT };
  };
  const sendAround = (serverId: number) => {
    for (const id of serverMemberIds(serverId)) sendTo([id], { type: 'around', serverId, around: aroundIn(serverId, id) });
  };

  /**
   * Enough people are around: everyone else in the hearth hears once. In the app it's a note; away
   * from it, a push. Muted hearths, ones set to only @mentions or nothing, and do not disturb stay
   * quiet, the same as friends gathering at a fire. Whoever made it enough just saw it happen.
   */
  const alertHearth = (serverId: number, by: number) => {
    const people = aroundNow(serverId);
    if (people.length < AROUND_ALERT_AT) return;
    const last = (db.prepare('SELECT sent_at FROM around_alerts WHERE server_id = ?').get(serverId) as { sent_at: number } | undefined)?.sent_at ?? 0;
    if (last > now() - ALERT_GAP) return;
    db.prepare('INSERT INTO around_alerts (server_id, sent_at) VALUES (?, ?) ON CONFLICT (server_id) DO UPDATE SET sent_at = excluded.sent_at').run(serverId, now());
    const ids = people.map((p) => p.id);
    const hearth = (db.prepare('SELECT name FROM servers WHERE id = ?').get(serverId) as { name: string } | undefined)?.name ?? '';
    for (const id of serverMemberIds(serverId)) {
      if (id === by) continue;
      if (ids.some((u) => u !== id && (blocked(id, u) || blocked(u, id)))) continue;
      const pref = notifyPrefsOf(id, serverId).get(0);
      if (pref?.mutedUntil || pref?.level === 'none' || pref?.level === 'mentions') continue;
      if (statusRow(id)?.status === 'dnd') continue;
      const others = ids.filter((u) => u !== id).map((u) => nameIn(serverId, u));
      const text = ids.includes(id)
        ? `${namesList(others)} are around tonight too`
        : `${namesList(others)} are around tonight`;
      if (online.has(id) && !userIdle(id)) sendTo([id], { type: 'around_alert', serverId, text: `${text} in ${hearth}` });
      else pushTo(id, { title: hearth, body: `${text}. Up for a fire?`, private: 'Friends are up for a fire tonight', tag: `around-${serverId}`, silent: inQuietHours(id) });
    }
  };

  const hearthFor = (params: string[], userId: number) => {
    const serverId = Number(params[0]);
    if (serverKind(serverId) !== 'burrow' || !isMember(serverId, userId)) throw new HttpError(404, "That hearth is gone, or you're not in it.");
    return serverId;
  };

  // Saying you're around. `until` is when tonight ends on your own clock; again later moves it.
  route('PUT', '/api/servers/:id/around', ({ user, params, body }) => {
    const serverId = hearthFor(params, user.id);
    notTooFast(user.id);
    // Nights that have ended go here rather than on a timer: reads skip them anyway.
    db.prepare('DELETE FROM around_tonight WHERE until_at <= ?').run(now());
    const asked = Number(body.until);
    const until = Number.isFinite(asked) ? Math.min(now() + LONGEST, Math.max(now() + SHORTEST, asked)) : now() + DEFAULT_LENGTH;
    const was = db.prepare('SELECT 1 FROM around_tonight WHERE server_id = ? AND user_id = ?').get(serverId, user.id);
    db.prepare(
      `INSERT INTO around_tonight (server_id, user_id, created_at, until_at) VALUES (?, ?, ?, ?)
       ON CONFLICT (server_id, user_id) DO UPDATE SET until_at = excluded.until_at`,
    ).run(serverId, user.id, now(), until);
    sendAround(serverId);
    if (!was) alertHearth(serverId, user.id);
    return aroundIn(serverId, user.id);
  });

  route('DELETE', '/api/servers/:id/around', ({ user, params }) => {
    const serverId = hearthFor(params, user.id);
    const r = db.prepare('DELETE FROM around_tonight WHERE server_id = ? AND user_id = ?').run(serverId, user.id);
    if (r.changes) sendAround(serverId);
    return aroundIn(serverId, user.id);
  });

  return { aroundIn };
}
