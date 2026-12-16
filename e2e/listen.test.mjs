// Listen together: a YouTube video played in step for everyone at the fire.
//
// There's no YouTube here, so each window gets a stand-in player that speaks the same messages as
// YouTube's embed. Theo's stands in for a browser that won't start a video with sound until he
// taps, the way Safari does for a player that Peiskos opened rather than him. Both stand-ins
// ignore the first "start sending your state" ask, which a real player can miss while loading.
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { closeBrowser, fireWith, noErrors, sees, startServer, until } from './lib.mjs';

let server;
before(async () => { server = await startServer(); });
after(async () => { await closeBrowser(); await server?.stop(); });

/** The stand-in player. blocked: playing waits for a tap (here, an unMute sent along with play). */
const fakePlayer = (blocked) => `<!doctype html><title>Fake player</title><body style="margin:0;background:#000"><script>
const q = new URLSearchParams(location.search);
const id = location.pathname.split('/').pop();
let state = -1, time = Number(q.get('start')) || 0, asked = 0, listening = false, tapped = false;
const send = (m) => parent.postMessage(JSON.stringify({ ...m, id: 'burrow', channel: 'widget' }), '*');
// Like YouTube's player, it says nothing until asked to (a 'listening' it took).
const info = () => listening && send({ event: 'infoDelivery', info: { playerState: state, currentTime: time, videoData: { title: 'Song ' + id } } });
const play = () => { if (${blocked} && !tapped) return; state = 1; info(); };
addEventListener('message', (e) => {
  const d = JSON.parse(e.data);
  if (d.event === 'listening') {
    if (listening || ++asked < 2) return;
    listening = true;
    if (id.startsWith('err')) return send({ event: 'onError', info: 150 });
    send({ event: 'onReady' });
    if (q.get('autoplay') === '1') play();
    info();
  } else if (d.event === 'command') {
    if (d.func === 'unMute') tapped = true;
    if (d.func === 'playVideo') play();
    if (d.func === 'pauseVideo') { state = 2; info(); }
    if (d.func === 'seekTo') { time = d.args[0]; info(); }
  }
});
setInterval(() => { if (state === 1) time += 0.25; if (listening) info(); }, 250);
</script>`;

const serveFake = (seat, blocked) =>
  seat.ctx.route('https://www.youtube-nocookie.com/**', (route) => route.fulfill({ contentType: 'text/html', body: fakePlayer(blocked) }));

const queue = async (seat, link) => {
  await seat.page.click(await seat.page.locator('#listen-change').isVisible() ? '#listen-change' : '#fire-listen');
  await seat.page.fill('#listen-link', link);
  await seat.page.click('#listen-form button[type="submit"]');
};

test("listen together: a player the browser holds back asks for a tap, and a video that won't play says so", async (t) => {
  const { seats } = await fireWith(t, server.base, ['Maya', 'Theo']);
  const [maya, theo] = seats;
  await serveFake(maya, false);
  await serveFake(theo, true);

  await queue(maya, 'https://www.youtube.com/watch?v=aaaaaaaaaaa');
  for (const seat of seats) await sees(seat.page.locator('#listen-title'), 'Song aaaaaaaaaaa');

  // Maya just tapped Play, so hers starts. Theo's is held back until he taps.
  await until(() => maya.page.evaluate(() => listen?.playerState === 1), "Maya's video playing");
  await sees(theo.page.locator('#listen-note-text'), 'Your browser held the video back.');
  assert.equal(await maya.page.locator('#listen-start').isVisible(), false);
  await theo.page.click('#listen-start');
  await until(() => theo.page.evaluate(() => listen?.playerState === 1), "Theo's video playing");
  await until(async () => (await theo.page.locator('#listen-note-text').textContent()) === '', 'the note to go');
  assert.equal(await theo.page.locator('#listen-start').isVisible(), false);

  // Hidden, the player keeps a size YouTube plays at.
  await theo.page.click('#listen-hide');
  const box = await theo.page.locator('#listen-video').boundingBox();
  assert.ok(box && box.width >= 200 && box.height >= 200, `hidden player is ${box?.width}x${box?.height}`);
  await theo.page.click('#listen-hide');

  // Maya skips to a video YouTube won't play outside YouTube: each window says so, nothing skips.
  await queue(maya, 'https://www.youtube.com/watch?v=errVideo150');
  await maya.page.click('#listen-skip');
  for (const seat of seats) await sees(seat.page.locator('#listen-note-text'), "The video's owner doesn't let it play outside YouTube.");
  assert.equal(await theo.page.locator('#listen-start').isVisible(), false);
  assert.equal(await theo.page.evaluate(() => listen.state.videoId), 'errVideo150');
  noErrors(seats);
});
