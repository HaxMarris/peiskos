// Roulette's rules, with no chips or timers: which groups of numbers can be bet on, and what a
// bet pays. European wheel, one zero. Every bet pays 36 over how many numbers it covers, counting
// the stake, so the zero is the house's whole edge (1 in 37) on every bet alike.

export const RED = new Set([1, 3, 5, 7, 9, 12, 14, 16, 18, 19, 21, 23, 25, 27, 30, 32, 34, 36]);
/** The order of the pockets round the wheel, clockwise from the zero. */
export const WHEEL = [0, 32, 15, 19, 4, 21, 2, 25, 17, 34, 6, 27, 13, 36, 11, 30, 8, 23, 10, 5, 24, 16, 33, 1, 20, 14, 31, 9, 22, 18, 29, 7, 28, 12, 35, 3, 26];

const range = (from: number, n: number, step = 1) => Array.from({ length: n }, (_, i) => from + i * step);
const nums = (pick: (n: number) => boolean) => range(1, 36).filter(pick);

/** The bets off the number grid, by name. */
export const OUTSIDE: Record<string, number[]> = {
  red: nums((n) => RED.has(n)),
  black: nums((n) => !RED.has(n)),
  odd: nums((n) => n % 2 === 1),
  even: nums((n) => n % 2 === 0),
  low: range(1, 18),
  high: range(19, 18),
  dozen1: range(1, 12),
  dozen2: range(13, 12),
  dozen3: range(25, 12),
  // Columns as on the table: the first ends in 34, the third in 36.
  column1: range(1, 12, 3),
  column2: range(2, 12, 3),
  column3: range(3, 12, 3),
};

/**
 * Every group of numbers that can be bet on the grid: single numbers, splits (two side by side),
 * streets (a row of three), corners (four), lines (two rows), and the zero with its neighbours.
 * Keyed by the numbers in order, joined with commas.
 */
export const INSIDE = new Map<string, number[]>();
const add = (ns: number[]) => INSIDE.set([...ns].sort((a, b) => a - b).join(','), [...ns].sort((a, b) => a - b));
for (let n = 0; n <= 36; n++) add([n]);
for (let n = 1; n <= 36; n++) {
  if (n <= 33) add([n, n + 3]); // across, to the next street
  if (n % 3 !== 0) add([n, n + 1]); // up the street
  if (n % 3 === 1) add([n, n + 1, n + 2]); // the street
  if (n % 3 !== 0 && n <= 32) add([n, n + 1, n + 3, n + 4]); // a corner
  if (n % 3 === 1 && n <= 31) add(range(n, 6)); // two streets
}
for (const ns of [[0, 1], [0, 2], [0, 3], [0, 1, 2], [0, 2, 3], [0, 1, 2, 3]]) add(ns);

/** The numbers a bet covers, or nothing if it isn't a bet on this table. */
export function betNumbers(spot: string): number[] | undefined {
  // Own keys only: 'toString' or '__proto__' would otherwise come back from the object's prototype.
  return (Object.hasOwn(OUTSIDE, spot) ? OUTSIDE[spot] : undefined) ?? INSIDE.get(spot);
}

/** What a bet of `chips` on `spot` gives back (stake included) when `result` comes up. */
export function payout(spot: string, chips: number, result: number) {
  const ns = betNumbers(spot);
  if (!ns?.includes(result)) return 0;
  return chips * (36 / ns.length);
}

export const colorOf = (n: number) => (n === 0 ? 'green' : RED.has(n) ? 'red' : 'black');
