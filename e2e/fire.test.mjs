// Starting, joining, leaving and ending a game at the fire, as Peiskos's own screens show it; and a
// match of Melon Bomber getting from the host's browser to a friend's.
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { call, closeBrowser, fireWith, joinGame, leaveGame, noErrors, pressVoice, sees, startGame, startServer, until } from './lib.mjs';

let server;
before(async () => { server = await startServer(); });
after(async () => { await closeBrowser(); await server?.stop(); });

const bar = (seat) => seat.page.locator('#game-panel');
const open = (seat) => seat.page.locator('#game-panel-open');
const playing = (seat) => seat.page.locator('#game-frame iframe').count();

test("a game at the fire: the picker, the fire's game bar, a full game, and how it ends", async (t) => {
  const { seats } = await fireWith(t, server.base, ['Maya', 'Theo', 'Ines', 'Noor', 'Omar']);
  const [maya, theo, ines, noor, omar] = seats;

  // Nothing going: no game bar, and the picker offers every game.
  assert.equal(await bar(theo).isVisible(), false);
  await maya.page.click('#fire-game');
  assert.deepEqual(await maya.page.locator('#modal-card [data-game] b').allInnerTexts(),
    ['Melon Bomber', 'Stockpile', 'Sketch & Guess', 'Fireside Trivia', 'Odd One Out', 'Same Page', 'Smoke Signals', 'Sketchpad', 'Ashwood']);
  await maya.page.keyboard.press('Escape');

  // Maya starts Melon Bomber (four players): the others hear about it and can join from the bar.
  await startGame(maya, 'melonbomber', { clock: false });
  await sees(theo.page.locator('#fire-notes'), 'Maya started Melon Bomber');
  await sees(bar(theo), /Melon Bomber\s+Started by Maya · 1 of 4 playing/);
  await sees(open(theo), 'Join');
  await sees(bar(maya), 'Started by you · 1 of 4 playing');
  await sees(maya.page.locator('#game-panel-leave'), 'End game');
  // With a game going, the picker offers that one, not a second game.
  await theo.page.click('#fire-game');
  assert.equal(await theo.page.locator('#modal-card [data-game]').count(), 0);
  await sees(theo.page.locator('#modal-card [data-join]'), /Melon Bomber\s+Started by Maya · 1 of 4 playing\s+Join/);
  await theo.page.click('#modal-card [data-join]');
  await theo.page.locator('#game-frame iframe').waitFor();
  await sees(theo.game().locator('#lobbyPlayerList'), /Maya.*Theo/s);
  await joinGame(ines);
  await joinGame(noor);
  await sees(maya.game().locator('#lobbyPlayerList'), /Maya.*Theo.*Ines.*Noor/s);

  // Full: the fifth friend can't get in until someone leaves.
  await sees(bar(omar), '4 of 4 playing');
  await sees(open(omar), 'Full');
  assert.equal(await open(omar).isDisabled(), true);
  await leaveGame(noor);
  assert.equal(await playing(noor), 0);
  await sees(open(omar), 'Join');
  await sees(open(noor), 'Join');
  await joinGame(omar);
  await sees(maya.game().locator('#lobbyPlayerList'), /Maya.*Theo.*Ines.*Omar/s);
  assert.doesNotMatch(await maya.game().locator('#lobbyPlayerList').innerText(), /Noor/);
  await sees(open(noor), 'Full');

  // Back to the fire and back to the game: the same page, not a fresh one.
  await theo.game().locator('body').evaluate(() => { window.stillHere = true; });
  await theo.page.click('#game-view-back');
  assert.equal(await theo.page.locator('#game-frame').isVisible(), false);
  await sees(open(theo), 'Back to the game');
  await open(theo).click();
  assert.equal(await theo.page.locator('#game-frame').isVisible(), true);
  assert.equal(await theo.game().locator('body').evaluate(() => window.stillHere), true);

  // Ines's connection drops (she reloads): she's out of the game, and everyone's count says so.
  await ines.page.reload();
  await sees(bar(theo), '3 of 4 playing');
  await sees(maya.game().locator('#lobbyPlayerList'), /Maya.*Theo.*Omar/s);
  assert.doesNotMatch(await maya.game().locator('#lobbyPlayerList').innerText(), /Ines/);

  // Theo gets up from the fire: out of the game too.
  await pressVoice(theo, 'leave');
  await sees(bar(omar), '2 of 4 playing');
  assert.equal(await playing(theo), 0);

  // The host leaves the fire, and the game is over for everyone still in it.
  await pressVoice(maya, 'leave');
  await sees(omar.toast(), 'Maya ended the game.');
  await until(async () => (await playing(omar)) === 0, "Omar's game closing");
  for (const s of [omar, noor]) await until(async () => !(await bar(s).isVisible()), 'the game bar going away');

  // The fire is free again: Omar starts another game, and he's its host.
  await startGame(omar, 'samepage');
  await sees(bar(noor), /Same Page\s+Started by Omar · 1 of 12 playing/);
  noErrors(seats);
});

test('Melon Bomber: the host starts a match and it plays on a friend\'s screen', async (t) => {
  const { seats } = await fireWith(t, server.base, ['Maya', 'Theo']);
  const [maya, theo] = seats;
  await startGame(maya, 'melonbomber', { clock: false });
  await joinGame(theo);
  await sees(theo.game().locator('#lobbyStatus'), /Waiting for host to start/);
  assert.equal(await theo.game().locator('#btnStartMatch').isVisible(), false);
  await maya.game().locator('#btnStartMatch').click();
  for (const s of seats) {
    await s.game().locator('#gameWrap').waitFor({ state: 'visible' });
    await sees(s.game().locator('#hudPlayers'), s === maya ? /You.*Theo/s : /Maya.*You/s);
  }
  // The clock on Theo's screen comes from the host's game, so it only moves if the match is reaching him.
  const clock = () => theo.game().locator('#hudTimer').innerText();
  const was = await clock();
  await until(async () => (await clock()) !== was, "the match clock moving on Theo's screen", 20000);
  // The host quitting ends it for both, after a question.
  await maya.game().locator('#btnQuit').click();
  await sees(maya.page.locator('#ask-title'), 'End the game for everyone?');
  assert.equal(await theo.page.evaluate(() => !!fireGame?.game), true);
  await maya.page.locator('#ask-yes').click();
  await sees(theo.toast(), 'Maya ended the game.');
  noErrors(seats);
});

test("a mic that won't open: you keep your seat, muted, and unmuting tries again", async (t) => {
  const { hearth, seats } = await fireWith(t, server.base, ['Maya', 'Theo']);
  const [maya, theo] = seats;
  const fails = {
    NotAllowedError: "Peiskos isn't allowed to use your mic. Click the icon left of the web address and allow the microphone, or check your system's privacy settings. Then unmute.",
    NotFoundError: 'No microphone was found. Plug one in, then unmute.',
    NotReadableError: "Your mic didn't open. Close anything else using it, then unmute.",
  };
  // The browser's answer to asking for the mic: window.micFails names the error, or there's a mic.
  await maya.page.evaluate(() => {
    window.tryMic = true;
    navigator.mediaDevices.getUserMedia = async () => {
      window.micAsked = (window.micAsked ?? 0) + 1;
      if (window.micFails) throw new DOMException('no mic for this test', window.micFails);
      return new AudioContext().createMediaStreamDestination().stream;
    };
  });
  const muted = () => maya.page.evaluate(() => state.voice?.muted);
  const theoSeesMuted = (yes) => until(() => theo.page.evaluate(([id, fire, yes]) => {
    const c = roomById(fire)?.c;
    return c?.voiceUsers?.includes(id) && !!c.voiceMuted?.includes(id) === yes;
  }, [maya.id, hearth.fireId, yes]), `Theo seeing Maya seated, ${yes ? 'muted' : 'unmuted'}`);
  const clearToasts = () => maya.page.evaluate(() => document.querySelectorAll('.toast').forEach((el) => el.remove()));

  for (const [name, why] of Object.entries(fails)) {
    // Sitting down.
    await pressVoice(maya, 'leave');
    await clearToasts();
    await maya.page.evaluate(([name, id]) => { window.micFails = name; return joinVoice(id); }, [name, hearth.fireId]);
    await sees(maya.toast(), `You're muted. ${why}`);
    assert.equal(await muted(), true, `${name}: muted after sitting down`);
    await theoSeesMuted(true);

    // Unmuting with it still failing asks again and stays muted.
    await clearToasts();
    const asked = await maya.page.evaluate(() => window.micAsked);
    await pressVoice(maya, 'mute');
    await sees(maya.toast(), `You're muted. ${why}`);
    assert.ok(await maya.page.evaluate(() => window.micAsked) > asked, `${name}: asked for the mic again`);
    assert.equal(await muted(), true, `${name}: muted after unmuting`);
    await theoSeesMuted(true);

    // Once it works, unmuting opens it.
    await maya.page.evaluate(() => { window.micFails = null; });
    await pressVoice(maya, 'mute');
    await theoSeesMuted(false);
    assert.equal(await muted(), false, `${name}: unmuted once the mic works`);
  }
  noErrors(seats);
});

test('muted by a mic that failed: you stay muted through a move, a dropped call and undeafening', async (t) => {
  const { hearth, seats } = await fireWith(t, server.base, ['Maya']);
  const [maya] = seats;
  const other = (await call(server.base, `/api/servers/${hearth.id}/channels`, { body: { name: 'Second fire', kind: 'voice' }, token: maya.token }))
    .channels.find((c) => c.name === 'Second fire').id;
  await maya.page.evaluate(() => {
    window.tryMic = true;
    window.micFails = 'NotReadableError';
    navigator.mediaDevices.getUserMedia = async () => {
      window.micAsked = (window.micAsked ?? 0) + 1;
      if (window.micFails) throw new DOMException('no mic for this test', window.micFails);
      return new AudioContext().createMediaStreamDestination().stream;
    };
  });
  const at = (fire, muted) => until(() => maya.page.evaluate(([fire, muted]) =>
    state.voice?.channelId === fire && state.voice.connected && state.voice.muted === muted, [fire, muted]), `${muted ? 'muted' : 'unmuted'} at fire ${fire}`);
  const asked = () => maya.page.evaluate(() => window.micAsked ?? 0);
  const move = (channelId) => call(server.base, '/api/voice/move', { body: { userId: maya.id, channelId }, token: maya.token });

  await pressVoice(maya, 'mute');
  await pressVoice(maya, 'mute');
  await at(hearth.fireId, true);
  // The mic is free again, but nobody has pressed unmute.
  await maya.page.evaluate(() => { window.micFails = null; document.querySelectorAll('.toast').forEach((el) => el.remove()); });

  // The check that brings back a lost mic (every 4 seconds) leaves a muted one alone.
  const before = await asked();
  await new Promise((r) => setTimeout(r, 4500));
  assert.equal(await asked(), before);
  assert.equal(await maya.page.locator('.toast').count(), 0);

  await move(other);
  await at(other, true);

  // The call drops and Peiskos gets back in.
  await maya.page.evaluate(() => { window.oldVoice = state.voice; state.voice.room.emit(window.LivekitClient.RoomEvent.Disconnected); });
  await until(() => maya.page.evaluate(() => state.voice && state.voice !== window.oldVoice), 'getting back in');
  await at(other, true);

  // Deafened, moved to where the mic fails, then undeafened once it works.
  await pressVoice(maya, 'mute');
  await at(other, false);
  await pressVoice(maya, 'deafen');
  await maya.page.evaluate(() => { window.micFails = 'NotReadableError'; });
  await move(hearth.fireId);
  await at(hearth.fireId, true);
  await maya.page.evaluate(() => { window.micFails = null; });
  await pressVoice(maya, 'deafen');
  await until(() => maya.page.evaluate(() => state.voice.deafened === false), 'undeafening');
  assert.equal(await maya.page.evaluate(() => state.voice.muted), true);
  noErrors(seats);
});

test('voice settings say why there are no devices to pick', async (t) => {
  const { seats } = await fireWith(t, server.base, ['Maya']);
  const [maya] = seats;
  const first = (kind) => maya.page.locator(`#vs-${kind} option`).first();
  const openWith = (answer) => maya.page.evaluate((answer) => {
    navigator.mediaDevices.enumerateDevices = answer === 'silent' ? () => new Promise(() => {}) : async () => answer;
    closeModal();
    openVoiceSettings();
  }, answer);
  const status = maya.page.locator('#vs-test-status');

  // The browser never answers: never a blank box, and then what to try.
  await openWith('silent');
  assert.equal(await first('audioinput').innerText(), 'System default');
  await sees(first('audioinput'), "Couldn't list devices");
  await sees(status, /Your browser didn't list your devices/);

  await openWith([]);
  await sees(first('audioinput'), 'No microphone found');
  await sees(first('videoinput'), 'No camera found');
  await sees(first('audiooutput'), 'System default');

  // Before there's permission, the browser hides which devices there are.
  await openWith([{ kind: 'audioinput', deviceId: '', label: '' }]);
  await sees(status, 'Press Test to see your devices by name.');
  await sees(first('audioinput'), 'System default');

  // Told no: it says so, without pressing anything.
  await maya.page.evaluate(() => { navigator.permissions.query = async () => ({ state: 'denied' }); });
  await openWith([{ kind: 'audioinput', deviceId: '', label: '' }]);
  await sees(status, /Peiskos isn't allowed to use your mic\. Click the icon left of the web address/);
  noErrors(seats);
});

// A mic the browser is slow to answer about: each request waits until window.answer(i).
const slowMic = (page, permission) => page.evaluate((permission) => {
  micWait = 500;
  window.asks = [];
  window.micSent = 0;
  navigator.permissions.query = async () => ({ state: permission });
  navigator.mediaDevices.getUserMedia = () => new Promise((resolve) => {
    const stream = new AudioContext().createMediaStreamDestination().stream;
    window.asks.push({ stream, answer: () => resolve(stream) });
  });
  window.answer = (i) => window.asks[i].answer();
}, permission);
const micState = (page) => page.evaluate(() => ({ muted: state.voice.muted, sent: window.micSent, open: window.asks.map((a) => a.stream.getTracks()[0].readyState === 'live') }));
const settle = () => new Promise((r) => setTimeout(r, 300));

test('a browser that never answers about the mic: you sit down muted, and a late mic is shut unsent', async (t) => {
  const { hearth, seats } = await fireWith(t, server.base, ['Maya', 'Theo']);
  const [maya, theo] = seats;
  const theySeeMuted = () => theo.page.evaluate(([id, fire]) => !!roomById(fire)?.c.voiceMuted?.includes(id), [maya.id, hearth.fireId]);
  const silent = /You're muted\. Your browser hasn't answered about your mic\./;
  await pressVoice(maya, 'leave');
  await slowMic(maya.page, 'granted');
  await maya.page.evaluate((id) => joinVoice(id), hearth.fireId);
  await sees(maya.toast(), silent);
  await until(theySeeMuted, 'Theo seeing Maya seated and muted');

  // It answers after all.
  await maya.page.evaluate(() => window.answer(0));
  await settle();
  assert.deepEqual(await micState(maya.page), { muted: true, sent: 0, open: [false] });
  assert.equal(await theySeeMuted(), true);

  // Unmute, give up again, then both of the old answers arrive.
  await pressVoice(maya, 'mute');
  await until(async () => (await micState(maya.page)).muted, 'giving up again');
  await pressVoice(maya, 'mute');
  await maya.page.evaluate(() => window.answer(1)); // the given-up one, while the next is waiting
  await settle();
  assert.equal((await micState(maya.page)).sent, 0);
  await maya.page.evaluate(() => window.answer(2)); // the one they're waiting on: they asked to talk
  await until(async () => (await micState(maya.page)).sent === 1, 'the mic opening');
  await settle();
  assert.deepEqual(await micState(maya.page), { muted: false, sent: 1, open: [false, false, false] });

  // The same in settings, when trying the mic.
  await maya.page.evaluate(() => openVoiceSettings());
  await maya.page.click('#vs-test');
  await sees(maya.page.locator('#vs-test-status'), /Your browser hasn't answered about your mic/);
  noErrors(seats);
});

test("slow to press Allow: you're not told the mic failed, and it opens when you do", async (t) => {
  const { hearth, seats } = await fireWith(t, server.base, ['Maya']);
  const [maya] = seats;
  const join = async () => {
    await pressVoice(maya, 'leave');
    await maya.page.evaluate(() => document.querySelectorAll('.toast').forEach((el) => el.remove()));
    await slowMic(maya.page, 'prompt');
    await maya.page.evaluate((id) => joinVoice(id), hearth.fireId);
    await sees(maya.toast(), /Press Allow when your browser asks for your mic/);
  };
  await join();
  assert.deepEqual(await micState(maya.page), { muted: false, sent: 0, open: [true] });
  // The check for a lost mic leaves the question alone.
  await new Promise((r) => setTimeout(r, 4500));
  assert.equal(await maya.page.evaluate(() => window.asks.length), 1);
  await maya.page.evaluate(() => window.answer(0));
  await until(async () => (await micState(maya.page)).sent === 1, 'the mic opening');

  // Muted while the question was up: allowing it then doesn't open the mic.
  await join();
  await pressVoice(maya, 'mute');
  await maya.page.evaluate(() => window.answer(0));
  await settle();
  assert.deepEqual(await micState(maya.page), { muted: true, sent: 0, open: [false] });
  noErrors(seats);
});
