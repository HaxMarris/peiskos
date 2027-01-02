// The volume control on a friend's shared screen: nothing covers it, and a finger can drag it.
//
// There is no call here (see lib.mjs), so the friend's screen is stood in for: what Peiskos asks
// the voice library about them answers with a picture drawn in this window.
import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { closeBrowser, fireWith, startServer } from './lib.mjs';

let server;
before(async () => { server = await startServer(); });
after(async () => { await closeBrowser(); await server?.stop(); });

/** Opens the fire's video view with `friend` sharing a screen with sound. */
async function watch(seat, friend) {
  await seat.page.evaluate((id) => {
    const picture = Object.assign(document.createElement('canvas'), { width: 1280, height: 720 });
    picture.getContext('2d').fillRect(0, 0, 1280, 720);
    const video = () => Object.assign(document.createElement('video'), { muted: true, autoplay: true, srcObject: picture.captureStream(5) });
    const screen = { isMuted: false, track: { attach: video, detach() {} } };
    const sound = { isSubscribed: true, setSubscribed() {} };
    const { Source } = window.LivekitClient.Track;
    state.voice.room.remoteParticipants.set(identityOf(id), {
      identity: identityOf(id), name: 'Ava', setVolume() {},
      getTrackPublication: (source) => (source === Source.ScreenShare ? screen : source === Source.ScreenShareAudio ? sound : null),
    });
    openVideo(`${id}:screen`);
  }, friend.id);
  await seat.page.locator('.stream-audio').waitFor();
}

/** A finger going from one point to another. */
async function swipe(seat, [x, y], [dx, dy]) {
  const cdp = await seat.ctx.newCDPSession(seat.page);
  const send = (type, points) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: points });
  await send('touchStart', [{ x, y }]);
  for (let i = 1; i <= 10; i++) {
    await send('touchMove', [{ x: x + (dx * i) / 10, y: y + (dy * i) / 10 }]);
    await seat.page.waitForTimeout(16);
  }
  await send('touchEnd', []);
  await cdp.detach();
  await seat.page.waitForTimeout(500); // a scroll carries on after the finger lifts
}

test('the fireside chat over a stream leaves its volume control showing', async (t) => {
  const { hearth, seats: [max] } = await fireWith(t, server.base, ['Max']);
  await watch(max, { id: hearth.people[0].id + 1000 });
  // From a wide window down to one where the fire's own chat lies over the whole fire.
  for (const [width, height] of [[1280, 800], [1000, 650], [800, 700]]) {
    await max.page.setViewportSize({ width, height });
    if (!(await max.page.locator('.vtile #fire-chat').count())) await max.page.locator('.vtile.focus .tool-chat').click();
    await max.page.locator('.vtile .fire-chat.overlay').waitFor();
    const covered = await max.page.locator('.stream-audio').evaluate((box) => [...box.children].filter((part) => {
      const r = part.getBoundingClientRect();
      return !box.contains(document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2));
    }).map((part) => part.tagName));
    assert.deepEqual(covered, [], `covered at ${width}x${height}`);
  }
  assert.deepEqual(max.errors, []);
});

test('a finger drags a volume slider without scrolling, and still scrolls past one', async (t) => {
  const { hearth, seats: [max] } = await fireWith(t, server.base, ['Max'], { phone: ['Max'] });
  await watch(max, { id: hearth.people[0].id + 1000 });
  const stream = max.page.locator('.stream-audio input');
  let box = await stream.boundingBox();
  await swipe(max, [box.x + 4, box.y + box.height / 2], [box.width / 2, -60]);
  assert.ok(Number(await stream.inputValue()) > 0, 'the stream got louder');
  assert.deepEqual(await max.page.evaluate(() => [scrollY, document.querySelector('#stage-grid').scrollTop]), [0, 0]);

  await max.page.evaluate(() => openVoiceSettings());
  const mine = max.page.locator('#vs-in');
  await mine.waitFor();
  await mine.evaluate((el) => el.scrollIntoView({ block: 'center' }));
  await max.page.waitForTimeout(500); // the sheet slides up
  const scrolled = () => max.page.locator('#modal-card').evaluate((el) => el.scrollTop);
  box = await mine.boundingBox();
  let at = await scrolled();
  await swipe(max, [box.x + box.width / 4, box.y + box.height / 2], [100, -30]);
  assert.equal(await scrolled(), at, 'a sideways drag leaves the sheet alone');
  const set = await mine.inputValue();
  assert.notEqual(set, '100');

  box = await mine.boundingBox();
  at = await scrolled();
  await swipe(max, [box.x + box.width * 0.8, box.y + box.height / 2], [0, -150]);
  assert.ok((await scrolled()) > at, 'an upward swipe scrolls');
  assert.equal(await mine.inputValue(), set, 'and leaves the volume as it was');
  assert.deepEqual(max.errors, []);
});
