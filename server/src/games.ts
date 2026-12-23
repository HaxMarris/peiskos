// Games at the fire: one game per fire, played by some of the people sitting there (each game says how many). Whoever
// starts it runs the game in their app; Peiskos only passes messages between the players (who's
// moving where, and the board as the host's app sees it), so nothing goes peer to peer. Like the
// fireside chat it's only kept in memory, and it ends when its host leaves.
import { WebSocket } from 'ws';
import { HttpError, type Json } from './http.ts';

/** The games, and how many can play each. */
export const GAMES = { melonbomber: 4, stockpile: 8, sketchguess: 12, trivia: 12, oddoneout: 12, samepage: 12, smokesignals: 12, sketchpad: 16, maker: 12, ashwood: 4 } as const;
type GameName = keyof typeof GAMES;
// played: everyone who's been in this game, so a result still counts someone who just left.
// made: which of the hearth's made games the engine page (maker) is playing.
type Made = { id: number; title: string; kind: string };
type Game = { name: GameName; hostId: number; players: Map<number, WebSocket>; played: Set<number>; since: number; made?: Made };

const MAX_MESSAGE = 16 * 1024; // one message's game data, as JSON

export interface GamesContext {
  /** Which fire (voice room) each person is at. */
  inVoice: Map<number, number>;
  usersInVoice: (channelId: number) => number[];
  sendTo: (userIds: Iterable<number>, event: Json) => void;
  /** The host says how a game went (the league's points). */
  result?: (channelId: number, game: GameName, players: Set<number>, standings: unknown) => void;
  /** A game is over: how many played it, and for how long (the camp counts games played together). */
  ended?: (channelId: number, players: number, ms: number) => void;
  /** A made game this fire may start (one from its own hearth), or null. */
  madeGame?: (channelId: number, id: number) => Made | null;
}

export function fireGames(ctx: GamesContext) {
  const { usersInVoice, sendTo } = ctx;
  const games = new Map<number, Game>(); // voice channel id -> the game there

  const gameEvent = (channelId: number) => {
    const g = games.get(channelId);
    return { type: 'game_state', channelId, game: g ? { name: g.name, hostId: g.hostId, players: [...g.players.keys()], since: g.since, made: g.made ?? null } : null };
  };
  const tellFire = (channelId: number) => sendTo(usersInVoice(channelId), gameEvent(channelId));

  /** Takes someone out of the game at a fire. When it's the host, the game is over for everyone. */
  const drop = (channelId: number, userId: number) => {
    const g = games.get(channelId);
    if (!g?.players.has(userId)) return;
    if (g.hostId === userId) {
      games.delete(channelId);
      ctx.ended?.(channelId, g.played.size, Date.now() - g.since);
    } else g.players.delete(userId);
    tellFire(channelId);
  };

  /** What someone at a fire asks for: start (or join) a game, leave it, or pass a message on in it. */
  const handle = (user: { id: number }, ws: WebSocket, msg: Json) => {
    const channelId = ctx.inVoice.get(user.id);
    if (channelId === undefined) throw new HttpError(400, 'Join a fire to play');
    const g = games.get(channelId);
    if (msg.action === 'send') {
      // Only from the device they play on, to the host or (from the host) to the others.
      if (!g || g.players.get(user.id) !== ws) return;
      const data = msg.data;
      if (!data || typeof data !== 'object' || JSON.stringify(data).length > MAX_MESSAGE) return;
      const to = user.id === g.hostId ? (msg.to === 'all' ? [...g.players.keys()].filter((id) => id !== user.id) : [Number(msg.to)]) : [g.hostId];
      const out = JSON.stringify({ type: 'game_msg', channelId, from: user.id, data });
      for (const id of to) {
        const socket = g.players.get(id);
        if (id !== user.id && socket?.readyState === WebSocket.OPEN) socket.send(out);
      }
      return;
    }
    if (msg.action === 'result') {
      // Only the host's app keeps score, so only it can say who won.
      if (g && user.id === g.hostId && g.players.get(user.id) === ws) ctx.result?.(channelId, g.name, g.played, msg.standings);
      return;
    }
    if (msg.action === 'start') {
      const name = (Object.keys(GAMES) as GameName[]).find((n) => n === msg.game);
      if (!name) throw new HttpError(400, "That game isn't here");
      // A made game is named by its id; joining one needs the same id.
      const madeId = name === 'maker' ? Number(msg.made) : null;
      if (!g) {
        let made: Made | undefined;
        if (madeId !== null) {
          made = (Number.isInteger(madeId) && ctx.madeGame?.(channelId, madeId)) || undefined;
          if (!made) throw new HttpError(404, "That game isn't in this hearth any more");
        }
        games.set(channelId, { name, hostId: user.id, players: new Map([[user.id, ws]]), played: new Set([user.id]), since: Date.now(), made });
      } else if (g.players.has(user.id)) {
        // Playing from this device now: the other one's copy closes instead of sitting there frozen.
        const old = g.players.get(user.id);
        if (old && old !== ws && old.readyState === WebSocket.OPEN) old.send(JSON.stringify({ type: 'game_moved', channelId }));
        g.players.set(user.id, ws);
      } else {
        if (g.name !== name || (madeId !== null && msg.made !== undefined && g.made?.id !== madeId)) throw new HttpError(409, 'Another game is going at this fire');
        if (g.players.size >= GAMES[name]) throw new HttpError(409, `The game is full (${GAMES[name]} players)`);
        g.players.set(user.id, ws);
        g.played.add(user.id);
      }
    } else if (msg.action === 'leave') {
      return drop(channelId, user.id);
    } else return;
    tellFire(channelId);
  };

  return {
    handle,
    /** A made game was removed from its hearth: it stops wherever it's being played. */
    endMade: (id: number) => {
      for (const [channelId, g] of games) {
        if (g.made?.id !== id) continue;
        games.delete(channelId);
        sendTo(usersInVoice(channelId), { ...gameEvent(channelId), removed: true });
      }
    },
    /** Someone sat down at a fire: they see the game going there, if there is one. */
    joined: (channelId: number, userId: number) => {
      if (games.has(channelId)) sendTo([userId], gameEvent(channelId));
    },
    /** The game at the fire someone is at, with who's playing it (Ashwood's drops check this). */
    gameOf: (userId: number) => {
      const channelId = ctx.inVoice.get(userId);
      const g = channelId === undefined ? undefined : games.get(channelId);
      return g ? { name: g.name, hostId: g.hostId, players: new Set(g.players.keys()), since: g.since } : undefined;
    },
    /** Someone left a fire, so they're out of its game. */
    left: (channelId: number, userId: number) => drop(channelId, userId),
    /** A connection closed: if it was the one they played on, they're out of the game. */
    closed: (userId: number, ws: WebSocket) => {
      for (const [channelId, g] of games) if (g.players.get(userId) === ws) drop(channelId, userId);
    },
  };
}
