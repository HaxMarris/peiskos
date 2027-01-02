// The plumbing every route shares: errors with a status, reading and answering requests, who's
// asking (and from where), and the headers the web app is served with.
import { timingSafeEqual } from 'node:crypto';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { BlockList, isIP } from 'node:net';
import { createReadStream } from 'node:fs';
import { pipeline } from 'node:stream';
import { brotliCompressSync, constants, gzipSync } from 'node:zlib';

export type Json = Record<string, unknown>;

/** An error the person asking sees, with the HTTP status to send it with. */
export class HttpError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

export const APP_CSP = [
  "default-src 'self'",
  // Noise suppression runs as WebAssembly.
  "script-src 'self' 'wasm-unsafe-eval'",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob:",
  "media-src 'self' blob:",
  "font-src 'self'",
  // Voice may live on another address (LIVEKIT_URL).
  "connect-src 'self' https: wss: ws:",
  "worker-src 'self' blob:",
  // Listen together plays YouTube in its privacy-enhanced player; games at the fire are Peiskos's own pages.
  "frame-src 'self' https://www.youtube-nocookie.com",
  "object-src 'none'",
  "base-uri 'none'",
  "form-action 'self'",
  "frame-ancestors 'none'",
].join('; ');

export const MIME: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
  '.wasm': 'application/wasm',
  '.webmanifest': 'application/manifest+json',
  '.json': 'application/json',
};

/** Compares secrets without leaking how much of them matched through timing. */
export function sameText(a: unknown, b: string) {
  const x = Buffer.from(String(a ?? ''));
  const y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
}

// Where a reverse proxy (Caddy) can reach Peiskos from: this machine, or Docker's own networks.
const PROXIES = new BlockList();
PROXIES.addSubnet('127.0.0.0', 8, 'ipv4');
PROXIES.addSubnet('10.0.0.0', 8, 'ipv4');
PROXIES.addSubnet('172.16.0.0', 12, 'ipv4');
PROXIES.addAddress('::1', 'ipv6');

// With no reverse proxy in front (BURROW_BIND=0.0.0.0), Docker hands outside visitors over from a
// 172.x address too, and they could then name any address they liked: TRUST_PROXY=off stops that.
const TRUST_PROXY = process.env.TRUST_PROXY !== 'off';
/** The visitor's address. Behind Caddy on the same machine, Caddy passes it along in X-Forwarded-For. */
export function clientIp(req: IncomingMessage) {
  const direct = req.socket.remoteAddress ?? '';
  const forwarded = String(req.headers['x-forwarded-for'] ?? '').split(',').pop()?.trim();
  const v4 = direct.replace(/^::ffff:(?=\d+\.\d+\.\d+\.\d+$)/, '');
  const local = isIP(v4) === 4 ? PROXIES.check(v4, 'ipv4') : PROXIES.check(direct, 'ipv6');
  return TRUST_PROXY && local && forwarded ? forwarded : direct;
}

export const readBody = (req: IncomingMessage) =>
  new Promise<Json>((resolve, reject) => {
    let size = 0;
    const chunks: Buffer[] = [];
    req.on('data', (c: Buffer) => {
      size += c.length;
      if (size > 1_000_000) reject(new HttpError(413, "That's too much to send at once"));
      else chunks.push(c);
    });
    req.on('end', () => {
      if (!chunks.length) return resolve({});
      try {
        const parsed = JSON.parse(Buffer.concat(chunks).toString('utf8'));
        resolve(parsed && typeof parsed === 'object' ? parsed : {});
      } catch {
        reject(new HttpError(400, 'Invalid JSON'));
      }
    });
    req.on('error', reject);
  });

/**
 * Answers with JSON. Anything bigger than a line or two goes compressed when the browser takes it:
 * a hearth's list of people and rooms, or a page of messages, is mostly repeated field names and
 * shrinks to a fifth or less, which is most of what opening Peiskos downloads besides the app itself.
 * (Quick settings: this runs for every answer, so it has to cost well under a millisecond.)
 */
export const send = (res: ServerResponse, status: number, data: unknown) => {
  const headers: Record<string, string | number> = { 'content-type': 'application/json' };
  let body = Buffer.from(JSON.stringify(data) ?? '');
  if (body.length > 1024) {
    const accepts = String(res.req?.headers['accept-encoding'] ?? '');
    headers.vary = 'accept-encoding';
    if (/\bbr\b(?!\s*;\s*q=0(\.0*)?\s*(,|$))/.test(accepts)) {
      body = brotliCompressSync(body, { params: { [constants.BROTLI_PARAM_QUALITY]: 4, [constants.BROTLI_PARAM_SIZE_HINT]: body.length } });
      headers['content-encoding'] = 'br';
    } else if (/\bgzip\b(?!\s*;\s*q=0(\.0*)?\s*(,|$))/.test(accepts)) {
      body = gzipSync(body, { level: 5 });
      headers['content-encoding'] = 'gzip';
    }
  }
  headers['content-length'] = body.length;
  res.writeHead(status, headers);
  res.end(body);
};

/**
 * Sends a file from disk, or the piece of it a player asked for (Range), so videos start and skip
 * ahead without downloading it all. The file is closed when whoever is downloading it goes away, and
 * one that can't be read after all (deleted a moment ago) only ends this answer.
 */
export function sendFile(req: IncomingMessage, res: ServerResponse, file: string, size: number, headers: Record<string, string | number>) {
  const answer = (status: number, more: Record<string, string | number>, piece?: { start: number; end: number }) => {
    res.writeHead(status, { ...headers, 'accept-ranges': 'bytes', ...more });
    if (req.method === 'HEAD') return void res.end();
    pipeline(createReadStream(file, piece), res, (err) => {
      if (err && err.code !== 'ERR_STREAM_PREMATURE_CLOSE') console.error(`Couldn't send ${file}:`, err.message);
    });
  };
  const range = String(req.headers.range ?? '').match(/^bytes=(\d*)-(\d*)$/);
  if (!range || (!range[1] && !range[2])) return answer(200, { 'content-length': size });
  const start = range[1] ? Number(range[1]) : Math.max(0, size - Number(range[2]));
  const end = range[1] && range[2] ? Math.min(Number(range[2]), size - 1) : size - 1;
  if (start >= size || start > end) return void res.writeHead(416, { 'content-range': `bytes */${size}` }).end();
  answer(206, { 'content-length': end - start + 1, 'content-range': `bytes ${start}-${end}/${size}` }, { start, end });
}

/** Reads a raw request body (an upload) into memory, failing with `tooBig` past `max` bytes. */
export async function readLimited(req: IncomingMessage, max: number, tooBig: Error) {
  if (Number(req.headers['content-length']) > max) throw tooBig;
  const chunks: Buffer[] = [];
  let size = 0;
  await new Promise<void>((resolve, reject) => {
    req.on('data', (c: Buffer) => {
      size += c.length;
      if (size > max) {
        req.pause();
        reject(tooBig);
      } else chunks.push(c);
    });
    req.on('end', resolve);
    req.on('error', reject);
  });
  return Buffer.concat(chunks);
}

/** Whether a request came over https, here or at the proxy in front. */
export const isSecure = (req: IncomingMessage) => req.headers['x-forwarded-proto'] === 'https' || !!(req.socket as { encrypted?: boolean }).encrypted;

/** The address people reach this server at, with no slash at the end: for links that leave Peiskos (previews, webhooks, reset links, calendars). */
export const siteOrigin = (req: IncomingMessage, publicUrl?: string) => {
  const host = /^[\w.:[\]-]+$/.test(req.headers.host ?? '') ? req.headers.host : 'localhost';
  return (publicUrl || `${isSecure(req) ? 'https' : 'http'}://${host}`).replace(/\/$/, '');
};

export const bearer = (req: IncomingMessage) => req.headers.authorization?.replace(/^Bearer /, '');

/**
 * A per-key allowance that refills over time (a token bucket): up to `burst` at once, then
 * `perSecond` more each second. `take` uses one and says whether there was one to use.
 */
export function allowance(burst: number, perSecond: number) {
  const left = new Map<number, { n: number; at: number }>();
  return {
    take(key: number) {
      const t = Date.now();
      const b = left.get(key) ?? { n: burst, at: t };
      b.n = Math.min(burst, b.n + ((t - b.at) / 1000) * perSecond);
      b.at = t;
      left.set(key, b);
      if (b.n < 1) return false;
      b.n -= 1;
      return true;
    },
  };
}
