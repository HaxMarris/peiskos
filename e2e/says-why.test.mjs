// Things that used to fail without a word: a mic lost mid-call or never answered, a blocked
// player or game page, a failed upload, a live connection that's stopped, and the rest.
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { call, closeBrowser, closeWhenDone, fireWith, makeHearth, noErrors, openApp, pressVoice, sees, startServer, until } from './lib.mjs';

let server;
before(async () => { server = await startServer(); });
after(async () => { await closeBrowser(); await server?.stop(); });

const toasts = (seat) => seat.page.locator('.toast');

test('friends see you at the fire while the browser is still asking about your mic', async (t) => {
  const { hearth, seats } = await fireWith(t, server.base, ['Maya', 'Theo']);
  const [maya, theo] = seats;
  await pressVoice(maya, 'leave');
  await maya.page.evaluate((id) => {
    navigator.permissions.query = async () => ({ state: 'prompt' });
    navigator.mediaDevices.getUserMedia = () => new Promise(() => {});
    joinVoice(id);
  }, hearth.fireId);
  await sees(maya.page.locator('#voice-status'), 'Waiting for your mic');
  await until(() => theo.page.evaluate(([id, fire]) => !!roomById(fire)?.c.voiceUsers?.includes(id), [maya.id, hearth.fireId]), 'Theo seeing Maya seated');
  noErrors(seats);
});

test("a mic lost mid-call that won't come back: you're told once, and muted with the track taken down", async (t) => {
  const { hearth, seats } = await fireWith(t, server.base, ['Maya', 'Theo']);
  const [maya, theo] = seats;
  // A published mic whose device has gone, and can't be opened again.
  await maya.page.evaluate(() => {
    const lp = state.voice.room.localParticipant;
    window.restarts = 0;
    window.takenDown = 0;
    const track = {
      mediaStreamTrack: { readyState: 'ended', muted: false, enabled: false },
      restartTrack: async () => { window.restarts++; throw new DOMException('gone', 'NotReadableError'); },
      stop() {},
    };
    let pub = { track, isMuted: false };
    const real = lp.getTrackPublication.bind(lp);
    lp.getTrackPublication = (source) => (source === window.LivekitClient.Track.Source.Microphone ? pub : real(source));
    lp.unpublishTrack = async () => { window.takenDown++; pub = undefined; };
  });
  await sees(toasts(maya), /You're muted\. Your mic stopped\./, 20000);
  assert.deepEqual(await maya.page.evaluate(() => [state.voice.muted, window.restarts, window.takenDown]), [true, 2, 1]);
  await until(() => theo.page.evaluate(([id, fire]) => !!roomById(fire)?.c.voiceMuted?.includes(id), [maya.id, hearth.fireId]), 'Theo seeing Maya muted');
  // It isn't said again.
  await new Promise((r) => setTimeout(r, 4500));
  assert.equal(await toasts(maya).filter({ hasText: 'Your mic stopped' }).count(), 1);
  noErrors(seats);
});

test('a player and a game page that are blocked both say so', async (t) => {
  const { seats } = await fireWith(t, server.base, ['Maya']);
  const [maya] = seats;
  await maya.ctx.route('https://www.youtube-nocookie.com/**', (r) => r.abort());
  let blocked = true;
  await maya.ctx.route('**/games/samepage/index.html', (r) => (blocked ? r.abort() : r.continue()));
  await maya.page.clock.install();
  await maya.page.evaluate(() => sendListen({ action: 'queue', videoId: 'dQw4w9WgXcQ', position: 0 }));
  await maya.page.locator('.listen-frame').waitFor();
  await maya.page.clock.fastForward(16000);
  await sees(maya.page.locator('#listen-note-text'), "YouTube isn't loading");

  await maya.page.evaluate(() => askForGame('samepage'));
  await maya.page.locator('#game-frame iframe').waitFor();
  await maya.page.clock.fastForward(16000);
  await sees(maya.page.locator('.game-loading'), "It isn't loading");
  blocked = false;
  await maya.page.click('.game-loading button');
  await until(async () => (await maya.page.locator('.game-loading').count()) === 0, 'the game arriving');
});

test('on a phone, a failed upload says why, and so does a voice message with no answer about the mic', async (t) => {
  const hearth = await makeHearth(server.base, ['Maya']);
  const maya = await openApp(server.base, hearth.people[0], { phone: true });
  closeWhenDone(t, [maya]);
  await maya.page.evaluate(() => selectChannel([...state.servers.values()].flatMap((s) => s.channels).find((c) => c.kind === 'text').id));
  await maya.ctx.route('**/attachments', (r) => r.abort());
  await maya.page.evaluate(() => addFiles([new File(['hello'], 'holiday.pdf', { type: 'application/pdf' })]));
  await sees(maya.page.locator('#pending-files .pending-meta'), "Couldn't upload holiday.pdf. Check your connection", 15000);

  await maya.page.evaluate(() => {
    micWait = 500;
    navigator.permissions.query = async () => ({ state: 'granted' });
    navigator.mediaDevices.getUserMedia = () => new Promise(() => {});
    startRecording();
  });
  await sees(toasts(maya), "Your browser hasn't answered about your mic");
  noErrors([maya]);
});

test('a blocked live connection, a refused copy and a location that never comes', async (t) => {
  const hearth = await makeHearth(server.base, ['Maya']);
  const maya = await openApp(server.base, hearth.people[0]);
  closeWhenDone(t, [maya]);

  await maya.page.evaluate((id) => {
    navigator.clipboard.writeText = () => Promise.reject(new DOMException('no', 'NotAllowedError'));
    openInvites(id);
  }, hearth.id);
  await maya.page.locator('#modal-card button', { hasText: /^Copy$/ }).first().click();
  await sees(toasts(maya), "Couldn't copy");
  assert.equal(await maya.page.locator('#modal-card button', { hasText: 'Copied!' }).count(), 0);

  const event = await maya.page.evaluate(async (id) => {
    closeModal();
    navigator.geolocation.watchPosition = () => 1;
    const startsAt = Date.now() + 30 * 60e3;
    await api(`/api/servers/${id}/events`, { method: 'POST', body: { title: 'Swim', startsAt, placeLat: 59.91, placeLng: 10.75 } });
    // The hearth hears of the event over the socket.
    let e;
    while (!(e = state.servers.get(id).events?.find((x) => x.title === 'Swim'))) await new Promise((r) => setTimeout(r, 50));
    startSharing(id, e);
    return e;
  }, hearth.id);
  assert.ok(event.id);
  await sees(maya.page.locator('#meetup-chip'), 'Finding you for Swim');

  await maya.page.clock.install();
  // A live connection that never gets as far as opening, with the rest of the server answering.
  await maya.page.evaluate(() => {
    const open = state.ws;
    window.WebSocket = class {
      static OPEN = 1;
      readyState = 3;
      constructor() { setTimeout(() => this.onclose?.({ code: 1006 }), 50); }
      send() {}
      close() {}
    };
    open.close();
  });
  await maya.page.clock.runFor(4000);
  await sees(maya.page.locator('#conn-text'), 'Reconnecting');
  await maya.page.clock.fastForward(61000);
  await sees(maya.page.locator('#conn-text'), 'A VPN, antivirus or this network may be blocking it.');
});
