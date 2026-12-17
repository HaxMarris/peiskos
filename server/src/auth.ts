import { randomBytes, scrypt, timingSafeEqual, type ScryptOptions } from 'node:crypto';

// scrypt at OWASP's suggested strength (N=2^16, r=8, p=2: 64 MB and about a quarter second a try).
// The settings are kept in the stored hash, so they can go up again later. Hashes from before they
// were kept used Node's defaults and still log in; logging in upgrades them.
// Under `node --test` it's far cheaper, or the server tests spend minutes hashing.
const COST = process.env.NODE_TEST_CONTEXT ? { N: 2 ** 10, r: 8, p: 1 } : { N: 2 ** 16, r: 8, p: 2 };
const OLD_COST = { N: 2 ** 14, r: 8, p: 1 };

// Run off the main thread: at this strength a synchronous hash would stall every chat and fire.
function scryptAsync(password: string, salt: Buffer, length: number, cost: { N: number; r: number; p: number }) {
  const options: ScryptOptions = { ...cost, maxmem: 256 * cost.N * cost.r };
  return new Promise<Buffer>((resolve, reject) => scrypt(password, salt, length, options, (err, key) => (err ? reject(err) : resolve(key))));
}

/** Stored as scrypt$<N>.<r>.<p>$salt$hash; older hashes are scrypt$salt$hash. */
export async function hashPassword(password: string): Promise<string> {
  const salt = randomBytes(16);
  const hash = await scryptAsync(password, salt, 64, COST);
  return `scrypt$${COST.N}.${COST.r}.${COST.p}$${salt.toString('base64')}$${hash.toString('base64')}`;
}

function parse(stored: string) {
  const parts = stored.split('$');
  if (parts[0] !== 'scrypt') return null;
  if (parts.length === 3) return { cost: OLD_COST, salt: parts[1], hash: parts[2] };
  const m = parts.length === 4 && /^(\d+)\.(\d+)\.(\d+)$/.exec(parts[1]);
  if (!m) return null;
  const [N, r, p] = m.slice(1).map(Number);
  // Only settings this server could have written, so a bad row can't ask for gigabytes.
  if (N > COST.N || r > COST.r || p > COST.p) return null;
  return { cost: { N, r, p }, salt: parts[2], hash: parts[3] };
}

export async function verifyPassword(password: string, stored: string): Promise<boolean> {
  const h = parse(stored);
  if (!h || !h.salt || !h.hash) return false;
  const expected = Buffer.from(h.hash, 'base64');
  if (!expected.length) return false;
  const actual = await scryptAsync(password, Buffer.from(h.salt, 'base64'), expected.length, h.cost);
  return timingSafeEqual(expected, actual);
}

/** Whether a stored hash is weaker than what hashPassword writes now. */
export function needsRehash(stored: string) {
  const h = parse(stored);
  return !!h && (h.cost.N !== COST.N || h.cost.r !== COST.r || h.cost.p !== COST.p);
}

export function newToken(): string {
  return randomBytes(32).toString('base64url');
}

export function newInviteCode(): string {
  return randomBytes(6).toString('base64url');
}
