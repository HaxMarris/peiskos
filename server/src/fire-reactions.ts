// Seat reactions: an emoji that floats up from your seat, and a poke that makes the fire flare.
// Everyone at the fire sees them. Nothing is kept: they're gone once they've played.
import type { Channel, User } from './app.ts';
import { HttpError, allowance, type Json } from './http.ts';

/** The emoji you can send from your seat. The app shows the same ones (client/js/fire-reactions.js). */
export const FIRE_REACTIONS = ['🔥', '😂', '❤️', '👏', '😮', '😢', '👍', '🎉'];
/** How long after a poke before you can poke again. */
export const POKE_EVERY_MS = 8_000;

export interface FireReactionsContext {
  channelById: (id: number) => Channel | undefined;
  inVoice: Map<number, number>;
  lastActive: Map<number, number>;
  now: () => number;
  sendTo: (userIds: Iterable<number>, event: Json) => void;
  timeoutLeft: (serverId: number, userId: number) => string | null;
  usersInVoice: (channelId: number) => number[];
}

export function fireReactions(ctx: FireReactionsContext) {
  const { channelById, inVoice, lastActive, now, sendTo, timeoutLeft, usersInVoice } = ctx;
  // A short burst is fine (a few laughs in a row); holding the button down isn't.
  const reactAllowance = allowance(6, 1.5);
  const lastPoke = new Map<number, number>(); // userId -> when they last poked the fire

  const fireOf = (user: User) => {
    const channel = channelById(inVoice.get(user.id) ?? -1);
    if (!channel) throw new HttpError(400, 'Sit down at a fire first');
    const left = timeoutLeft(channel.serverId, user.id);
    if (left) throw new HttpError(403, `You're timed out for ${left}`);
    return channel;
  };

  /** `{ type: 'fire_react', emoji }` or `{ type: 'fire_react', poke: true }` from the socket. */
  const handle = (user: User, msg: Json) => {
    const channel = fireOf(user);
    const t = now();
    if (msg.poke === true) {
      if (t - (lastPoke.get(user.id) ?? 0) < POKE_EVERY_MS) throw new HttpError(429, 'The fire needs a moment');
      lastPoke.set(user.id, t);
      lastActive.set(user.id, t);
      sendTo(usersInVoice(channel.id), { type: 'fire_poke', channelId: channel.id, userId: user.id });
      return;
    }
    const emoji = typeof msg.emoji === 'string' ? msg.emoji : '';
    if (!FIRE_REACTIONS.includes(emoji)) throw new HttpError(400, 'Pick one of the reactions');
    // Too many too fast are dropped quietly: an error for each would bury the fire in notes.
    if (!reactAllowance.take(user.id)) return;
    lastActive.set(user.id, t);
    sendTo(usersInVoice(channel.id), { type: 'fire_react', channelId: channel.id, userId: user.id, emoji });
  };

  return { handle };
}
