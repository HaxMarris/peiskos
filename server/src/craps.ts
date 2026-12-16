// Craps's rules, with no chips, people or timers: which bets can go down when, and what each roll
// does to them. The table at a fire keeps the bets; this says how each one ends.

export type Spot =
  | 'pass' | 'dontpass' | 'passodds' | 'dontodds'
  | 'come' | 'dontcome' // waiting for their own first roll; then they move to a number
  | 'field' | 'any7' | 'anycraps' | 'place6' | 'place8';
export const SPOTS: Spot[] = ['pass', 'dontpass', 'passodds', 'dontodds', 'come', 'dontcome', 'field', 'any7', 'anycraps', 'place6', 'place8'];

export type Bet = { userId: number; spot: Spot; chips: number; /** where a come or don't come bet moved to */ on?: number };
/** What one roll did to one bet: paid is everything handed back (the stake too); kept means it stays on the table. */
export type Outcome = { bet: Bet; paid: number; kept: boolean; result: 'won' | 'lost' | 'push' | 'moved' | 'stays' };

const CRAPS = [2, 3, 12];
/** Odds behind the line, as a multiple of the line bet: 3x on 4 and 10, 4x on 5 and 9, 5x on 6 and 8. */
export const MAX_ODDS: Record<number, number> = { 4: 3, 10: 3, 5: 4, 9: 4, 6: 5, 8: 5 };
/** True odds: what a winning odds bet pays per chip, beside the stake. Ways to roll the point against the 7. */
const TRUE_ODDS: Record<number, [number, number]> = { 4: [2, 1], 10: [2, 1], 5: [3, 2], 9: [3, 2], 6: [6, 5], 8: [6, 5] };
const win = (chips: number, [num, den]: [number, number]) => chips + Math.floor((chips * num) / den);

/** When a bet can go down. A line bet only before the point; come bets and odds only while there is one. */
export function canBet(spot: Spot, point: number | null, bets: Bet[], userId: number) {
  const mine = (s: Spot) => bets.some((b) => b.userId === userId && b.spot === s);
  if (spot === 'pass' || spot === 'dontpass') return point === null ? '' : 'Line bets go down before the point is set. Try a come bet.';
  if (spot === 'come' || spot === 'dontcome') return point !== null ? '' : 'Come bets go down once there is a point. Use the pass line now.';
  if (spot === 'passodds') return point !== null && mine('pass') ? '' : 'Odds go behind a pass line bet once there is a point.';
  if (spot === 'dontodds') return point !== null && mine('dontpass') ? '' : "Odds go behind a don't pass bet once there is a point.";
  return '';
}

/** How much odds one person can have behind their line bet. */
export function maxOdds(spot: 'passodds' | 'dontodds', point: number, line: number) {
  // Laying odds against the point risks more to win the same as taking them.
  const take = line * MAX_ODDS[point];
  if (spot === 'passodds') return take;
  const [num, den] = TRUE_ODDS[point];
  return Math.floor((take * num) / den);
}

/** Bets that can be picked back up before the next roll: anything but a line or come bet that's working. */
export function removable(b: Bet, point: number | null) {
  if (b.spot === 'pass' || b.spot === 'dontpass') return point === null;
  if (b.spot === 'come' || b.spot === 'dontcome') return b.on === undefined;
  return true;
}

/** One roll of the dice: what happens to every bet, and the point after it. */
export function roll(bets: Bet[], point: number | null, dice: [number, number]) {
  const t = dice[0] + dice[1];
  const out: Outcome[] = [];
  const done = (bet: Bet, paid: number, result: Outcome['result']) => out.push({ bet, paid, kept: false, result });
  const stay = (bet: Bet, paid = 0, result: Outcome['result'] = 'stays') => out.push({ bet, paid, kept: true, result });
  for (const b of bets) {
    switch (b.spot) {
      case 'pass':
        if (point === null) {
          if (t === 7 || t === 11) done(b, b.chips * 2, 'won');
          else if (CRAPS.includes(t)) done(b, 0, 'lost');
          else stay(b);
        } else if (t === point) done(b, b.chips * 2, 'won');
        else if (t === 7) done(b, 0, 'lost');
        else stay(b);
        break;
      case 'dontpass':
        if (point === null) {
          if (t === 2 || t === 3) done(b, b.chips * 2, 'won');
          else if (t === 12) stay(b, 0, 'push');
          else if (t === 7 || t === 11) done(b, 0, 'lost');
          else stay(b);
        } else if (t === 7) done(b, b.chips * 2, 'won');
        else if (t === point) done(b, 0, 'lost');
        else stay(b);
        break;
      case 'passodds':
        if (point === null) stay(b);
        else if (t === point) done(b, win(b.chips, TRUE_ODDS[point]), 'won');
        else if (t === 7) done(b, 0, 'lost');
        else stay(b);
        break;
      case 'dontodds':
        if (point === null) stay(b);
        else if (t === 7) {
          const [num, den] = TRUE_ODDS[point];
          done(b, win(b.chips, [den, num]), 'won');
        } else if (t === point) done(b, 0, 'lost');
        else stay(b);
        break;
      case 'come':
        if (b.on === undefined) {
          if (t === 7 || t === 11) done(b, b.chips * 2, 'won');
          else if (CRAPS.includes(t)) done(b, 0, 'lost');
          else { b.on = t; stay(b, 0, 'moved'); }
        } else if (t === b.on) done(b, b.chips * 2, 'won');
        else if (t === 7) done(b, 0, 'lost');
        else stay(b);
        break;
      case 'dontcome':
        if (b.on === undefined) {
          if (t === 2 || t === 3) done(b, b.chips * 2, 'won');
          else if (t === 12) stay(b, 0, 'push');
          else if (t === 7 || t === 11) done(b, 0, 'lost');
          else { b.on = t; stay(b, 0, 'moved'); }
        } else if (t === 7) done(b, b.chips * 2, 'won');
        else if (t === b.on) done(b, 0, 'lost');
        else stay(b);
        break;
      case 'field':
        if ([3, 4, 9, 10, 11].includes(t)) done(b, b.chips * 2, 'won');
        else if (t === 2 || t === 12) done(b, b.chips * 3, 'won');
        else done(b, 0, 'lost');
        break;
      case 'any7':
        done(b, t === 7 ? b.chips * 5 : 0, t === 7 ? 'won' : 'lost');
        break;
      case 'anycraps':
        done(b, CRAPS.includes(t) ? b.chips * 8 : 0, CRAPS.includes(t) ? 'won' : 'lost');
        break;
      case 'place6':
      case 'place8': {
        const n = b.spot === 'place6' ? 6 : 8;
        // Place bets are off on the come-out roll, as at a real table.
        if (point === null) stay(b);
        else if (t === n) stay(b, Math.floor((b.chips * 7) / 6), 'won'); // the winnings; the bet stays up
        else if (t === 7) done(b, 0, 'lost');
        else stay(b);
        break;
      }
    }
  }
  let next = point;
  if (point === null) { if ([4, 5, 6, 8, 9, 10].includes(t)) next = t; }
  else if (t === point || t === 7) next = null;
  return { total: t, outcomes: out, point: next, sevenOut: point !== null && t === 7 };
}
