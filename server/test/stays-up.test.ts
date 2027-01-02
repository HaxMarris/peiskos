// Things that used to stop the whole server, or hold it up for everyone: a request with a broken
// address, a file that goes away while it's sent, a timer's job failing, and a page made to be slow
// to read for its link preview.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { connect } from 'node:net';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { mkdtempSync, readdirSync, readlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { openDb } from '../src/db.ts';
import { createApp } from '../src/app.ts';
import { sendFile } from '../src/http.ts';
import { every } from '../src/timers.ts';
import { parsePage } from '../src/embeds.ts';
import { caller, listening } from './helpers.ts';

const db = openDb(':memory:');
const app = createApp({ db, publicDir: '/nonexistent' });
let base = '';
listening(app, (url) => (base = url));
const call = caller(() => base);
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** Sends bytes exactly as written (fetch would tidy the address), and returns what comes back. */
const raw = (text: string) =>
  new Promise<string>((resolve, reject) => {
    const s = connect(Number(new URL(base).port), 'localhost', () => s.write(text));
    let got = '';
    s.on('data', (d) => (got += d));
    s.on('close', () => resolve(got));
    s.on('error', reject);
  });

test('an address that makes no sense is refused, and the server carries on', async () => {
  assert.match(await raw('GET // HTTP/1.1\r\nHost: x\r\nConnection: close\r\n\r\n'), /^HTTP\/1\.1 400 /);
  assert.equal(await raw('GET // HTTP/1.1\r\nHost: x\r\nConnection: Upgrade\r\nUpgrade: websocket\r\n\r\n'), '');
  assert.equal((await call('/api/config')).status, 200);
});

test('a mistake while answering is a 500, whatever page it was', async () => {
  const broken = createApp({ db: openDb(':memory:'), publicDir: '/nonexistent', get legal(): never { throw new Error('broken on purpose'); } } as never);
  await new Promise<void>((r) => broken.listen(0, r));
  const quiet = console.error;
  console.error = () => {};
  try {
    assert.equal((await fetch(`http://localhost:${(broken.address() as AddressInfo).port}/privacy`)).status, 500);
  } finally {
    console.error = quiet;
    broken.closeAllConnections();
    broken.close();
  }
});

test('a file that goes away as it is sent only ends that download, and one given up on is closed', async (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'peiskos-files-'));
  const big = join(dir, 'big');
  writeFileSync(big, Buffer.alloc(20 * 1024 * 1024));
  const files = createServer((req, res) => sendFile(req, res, req.url === '/big' ? big : join(dir, 'gone'), 20 * 1024 * 1024, {}));
  await new Promise<void>((r) => files.listen(0, r));
  const quiet = console.error;
  console.error = () => {};
  t.after(() => { console.error = quiet; files.closeAllConnections(); files.close(); });
  const at = `http://localhost:${(files.address() as AddressInfo).port}`;
  await assert.rejects(async () => (await fetch(`${at}/gone`)).arrayBuffer());

  const piece = await fetch(`${at}/big`, { headers: { range: 'bytes=5-9' } });
  assert.equal(piece.status, 206);
  assert.equal(piece.headers.get('content-range'), `bytes 5-9/${20 * 1024 * 1024}`);
  assert.equal((await piece.arrayBuffer()).byteLength, 5);
  assert.equal((await fetch(`${at}/big`, { headers: { range: `bytes=${20 * 1024 * 1024}-` } })).status, 416);

  const stop = new AbortController();
  await fetch(`${at}/big`, { signal: stop.signal });
  stop.abort();
  await wait(100);
  if (process.platform === 'linux') {
    const open = readdirSync('/proc/self/fd').map((fd) => { try { return readlinkSync(`/proc/self/fd/${fd}`); } catch { return ''; } });
    assert.equal(open.filter((f) => f === big).length, 0);
  }
});

test("a timer's job that fails is logged, and runs again", async () => {
  const said: string[] = [];
  const quiet = console.error;
  console.error = (what: string) => said.push(what);
  let n = 0;
  const now = every(5, 'do this', () => { n++; throw new Error('no'); });
  const later = every(5, 'do that', async () => { throw new Error('no'); });
  try { await wait(60); } finally { clearInterval(now); clearInterval(later); console.error = quiet; }
  assert.ok(n >= 2);
  assert.ok(said.includes("Couldn't do this:") && said.includes("Couldn't do that:"));
});

test('one overdue job that fails leaves the others to run, and the clock waits before trying again', async () => {
  const mine = openDb(':memory:');
  const clock = createApp({ db: mine, publicDir: '/nonexistent' });
  await new Promise<void>((r) => clock.listen(0, r));
  const ask = caller(() => `http://localhost:${(clock.address() as AddressInfo).port}`);
  const errors: unknown[] = [];
  const quiet = console.error;
  console.error = (e: unknown) => errors.push(e);
  try {
    const me = (await ask('/api/register', { body: { username: 'clock', password: 'password1' } })).data;
    const hearth = (await ask('/api/servers', { body: { name: 'Den' }, token: me.token })).data;
    const room = hearth.channels.find((c: any) => c.kind === 'text').id;
    const poll = (await ask(`/api/channels/${room}/polls`, { body: { question: 'Now?', options: ['a', 'b'], hours: 1 }, token: me.token })).data;
    mine.exec("CREATE TRIGGER stuck BEFORE DELETE ON scheduled_messages BEGIN SELECT RAISE(ABORT, 'no room'); END");
    mine.prepare('UPDATE polls SET closes_at = ? WHERE message_id = ?').run(Date.now() - 10, poll.id);
    // Setting one sets the clock; it's brought forward before that time comes.
    const s = await ask(`/api/channels/${room}/scheduled`, { body: { content: 'later', sendAt: Date.now() + 61_000 }, token: me.token });
    assert.equal(s.status, 200, JSON.stringify(s.data));
    mine.prepare('UPDATE scheduled_messages SET send_at = ?').run(Date.now() - 10);
    await ask(`/api/channels/${room}/polls`, { body: { question: 'Soon?', options: ['a', 'b'], hours: 0.00002 }, token: me.token });
    await wait(400);
    assert.equal((mine.prepare('SELECT ended FROM polls WHERE message_id = ?').get(poll.id) as { ended: number }).ended, 1);
    assert.equal(errors.length, 1, `tried ${errors.length} times`);
  } finally {
    console.error = quiet;
    clock.closeAllConnections();
    clock.close();
  }
});

test('a page made to be slow to read gets no more than a moment', () => {
  const size = 768 * 1024;
  for (const bit of ['<meta ', '<title>', '<title', '<meta property=']) {
    const started = performance.now();
    parsePage(bit.repeat(size / bit.length), 'https://example.com/');
    parsePage(`<meta ${'a'.repeat(size)}>`, 'https://example.com/');
    parsePage(`<meta ${'a '.repeat(size / 2)}>`, 'https://example.com/');
    assert.ok(performance.now() - started < 500, `${bit} took ${Math.round(performance.now() - started)} ms`);
  }
  // Ordinary pages read as before.
  const page = parsePage('<head><TITLE data-x="1">Plain &amp; simple</TITLE><meta name=description content="Words"><meta\nproperty="og:image" content="/a.png"/></head>', 'https://example.com/x');
  assert.deepEqual({ title: page.title, description: page.description, image: page.image }, { title: 'Plain & simple', description: 'Words', image: 'https://example.com/a.png' });
  assert.equal(parsePage('<metadata content="x"><titles>No</titles>', 'https://example.com/').title, undefined);
});

test("control characters don't get into a message, where the app uses them for itself", async () => {
  const { token } = (await call('/api/register', { body: { username: 'typist', password: 'password1' } })).data;
  const room = (await call('/api/servers', { token, body: { name: 'Typing' } })).data.channels[0].id;
  const sent = await call(`/api/channels/${room}/messages`, { token, body: { content: '\u00005\u0001 and\ttwo\nlines' } });
  assert.equal(sent.data.content, '5 and\ttwo\nlines');
});
