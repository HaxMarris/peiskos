// Voice rooms, the camera and screen sharing.
// Part of Peiskos's client: plain scripts that index.html loads in order, sharing one global scope.
'use strict';

// ---------------------------------------------------------------- voice rooms
//
// Audio goes through LiveKit, which runs next to the Peiskos server. Peiskos hands out
// a token for the room, and tells everyone in the burrow who has joined.

const MUTED_ICON = '<svg viewBox="0 0 24 24" class="muted-icon" aria-label="Muted"><path d="M12 14a3 3 0 0 0 3-3V5a3 3 0 0 0-6 0v6a3 3 0 0 0 3 3Zm6-3a6 6 0 0 1-.6 2.6l1.5 1.5A8 8 0 0 0 20 11h-2ZM3.3 2 2 3.3l16.7 16.7 1.3-1.3L3.3 2ZM6 11H4a8 8 0 0 0 7 7.9V22h2v-3.1c.8-.1 1.5-.3 2.2-.6l-1.6-1.6A6 6 0 0 1 6 11Z"/></svg>';
/** Shown beside someone whose call is getting through badly. */
const WEAK_ICON = '<svg viewBox="0 0 24 24" class="weak-icon" role="img" aria-label="Weak connection"><title>Weak connection</title><path d="M3 17h3v4H3v-4Z"/><path d="M8.5 13h3v8h-3v-8Zm5.5-4h3v12h-3V9Zm5.5-5h3v17h-3V4Z" opacity=".3"/></svg>';

// Where you are with voice: see PHASES.voice in phases.js. The voice bar carries it as data-phase.
const voicePhase = phaseMachine('voice', 'idle', { el: () => $('#voice-bar') });
/** What voice says while you can't talk yet, or undefined once you're in the room. */
const voiceWaitText = () => (voicePhase.is('connecting') ? 'Connecting…' : voicePhase.is('rejoining', 'reconnecting') ? 'Reconnecting…' : undefined);
const voiceSealed = (voice) => voice.crypto?.index >= 0;

let livekitLoading = null;
function loadLivekit() {
  if (window.LivekitClient) return Promise.resolve(window.LivekitClient);
  livekitLoading ??= new Promise((resolve, reject) => {
    const tag = document.createElement('script');
    tag.src = 'vendor/livekit-client.umd.js';
    tag.onload = () => resolve(window.LivekitClient);
    tag.onerror = () => { livekitLoading = null; reject(new Error("Couldn't load the voice library.")); };
    document.head.append(tag);
  });
  return livekitLoading;
}

// muted: start with your mic off (moved to the AFK fire). deafened: keep it on when moved.
async function joinVoice(channelId, { muted = false, deafened = false, rejoin = false, stay = false } = {}) {
  if (state.voice?.channelId === channelId) return;
  if (!state.voiceEnabled) return notice("Fires aren't set up on this server yet. Tell whoever runs it.");
  if (!rejoin) cancelRejoin();
  leaveVoice(true);
  // At a fire already: the note about friends gathering would sit over its buttons.
  gatheredNote?.remove();
  const voice = { channelId, room: null, muted: muted || deafened, deafened, mutedBeforeDeafen: muted, weak: new Set() };
  state.voice = voice;
  voicePhase.to(rejoin ? 'rejoining' : 'connecting');
  store.set('firstWeekFire', '1');
  state.fireside = { channelId, messages: [], unread: 0 };
  // Made now, while the click still counts, or some browsers start it paused.
  if (wantsMicProcessor()) voice.micCtx = newMicContext();
  if (phonePlatform) {
    // On a phone the call's sound is mixed with a bigger buffer. A phone's processor can't always
    // fill the smallest buffer in time, and every gap is a crackle. The talking rings measure on
    // the same audio engine: a second one doubles the work, and on an iPhone its request for the
    // smallest buffer would shrink the buffer for all of Peiskos's sound.
    voice.mixCtx = keepAwake(new AudioContext({ latencyHint: 'playback' }));
    voice.talkCtx = voice.mixCtx;
  } else voice.talkCtx = keepAwake(new AudioContext({ latencyHint: 'interactive' }));
  renderVoiceBar();
  if (!rejoin && !stay) goToVoice(); // sit down at the fire (walking in on the map stays on the map)
  try {
    const LK = await loadLivekit();
    const { url, token, canSpeak = true, joint = null } = await api(`/api/channels/${channelId}/voice`, { method: 'POST', timeout: 15000 });
    if (state.voice !== voice) return;
    // Another server's fire: the call is on its LiveKit, where we have a guest's identity.
    voice.joint = joint;
    applyJointLimits();
    if (!LK.isE2EESupported()) throw new Error("this app can't encrypt voice. Update Peiskos or use a current browser.");
    // Muted for everyone by a moderator: your mic stays off until they let you speak.
    voice.serverMuted = !canSpeak;
    // What you'd chosen yourself comes back when they let you speak again.
    if (voice.serverMuted) { voice.mutedBeforeServer = muted; voice.muted = true; }
    if (voice.muted) state.mutedInVoice.add(state.me.id);
    const vc = await createVoiceCrypto(LK);
    // Left (or moved on) while it was starting: its worker would otherwise run on.
    if (state.voice !== voice) return vc.worker.terminate();
    voice.crypto = vc;
    const room = new LK.Room({
      // End-to-end encryption: the voice server only ever handles scrambled audio.
      e2ee: { keyProvider: vc.keys, worker: vc.worker },
      audioCaptureDefaults: { ...micConstraints(), deviceId: await deviceIdFor('audioinput') },
      videoCaptureDefaults: { deviceId: await deviceIdFor('videoinput') },
      ...(canPickOutput ? { audioOutput: { deviceId: await deviceIdFor('audiooutput') } } : {}),
      // Opus at a higher bitrate than LiveKit's 48 kbps default; silence still costs almost nothing (DTX).
      publishDefaults: micPublishOptions(),
      // Mixing through Web Audio lets people be turned up past 100%.
      webAudioMix: voice.mixCtx ? { audioContext: voice.mixCtx } : true,
      // Only download video someone is looking at, at the size it's shown.
      adaptiveStream: true,
      dynacast: true,
    });
    voice.room = room;
    room
      .on(LK.RoomEvent.TrackSubscribed, (track, pub, participant) => {
        if (pub.source === LK.Track.Source.Camera) cameraQuality(pub);
        if (track.kind !== 'audio') return renderStage();
        const id = pidOf(participant.identity);
        const volume = heard(pub.source === LK.Track.Source.ScreenShareAudio ? streamHeardFor(id) : volumeFor(id));
        if (volume === 0) pub.setSubscribed(false); // muted by you
        else {
          $('#voice-audio').append(track.attach());
          participant.setVolume(volume, pub.source);
          if (pub.source === LK.Track.Source.Microphone) updateSpatial();
        }
        renderStage(); // a shared screen with sound gets a volume control
      })
      .on(LK.RoomEvent.TrackUnsubscribed, (track) => {
        if (track.kind !== 'audio') return renderStage();
        track.detach().forEach((el) => el.remove());
      })
      .on(LK.RoomEvent.TrackPublished, (pub, p) => {
        // A mic sent again (after a moderator lets someone speak) can arrive unmuted without saying so.
        if (pub.source === LK.Track.Source.Microphone) setMuted(p, pub.isMuted);
        renderStage();
      })
      .on(LK.RoomEvent.TrackUnpublished, renderStage)
      .on(LK.RoomEvent.LocalTrackPublished, (pub) => {
        if (pub.source === LK.Track.Source.ScreenShare) {
          playSound('share');
          state.ws?.send(JSON.stringify({ type: 'voice_live', live: true }));
          startThumbs(voice);
        }
        renderStage();
      })
      .on(LK.RoomEvent.LocalTrackUnpublished, (pub) => {
        if (pub.source === LK.Track.Source.ScreenShare) {
          stopAppAudio(voice);
          stopThumbs(voice);
          // Leaving the fire ends the stream too, and plays the leave sound instead.
          if (state.voice === voice) {
            playSound('shareEnd');
            state.ws?.send(JSON.stringify({ type: 'voice_live', live: false }));
          }
          strokes.delete(state.me.id);
          window.burrowDesktop?.drawOverlay?.(null);
          sendRoomData(voice, { t: 'thumb', img: null });
        }
        renderStage();
        renderVoiceBar();
      })
      .on(LK.RoomEvent.ParticipantConnected, (p) => {
        renderStage();
        // Two people sitting down at the same moment each see an empty fire and make their own key,
        // so nobody says hello. Greeting each newcomer makes sure the keeper hears about everyone.
        if (voice.crypto && !voice.crypto.pubs.has(p.identity)) sendCrypto(voice, { t: 'hello', pub: voice.crypto.pub }, p.identity);
      })
      .on(LK.RoomEvent.TrackSubscribed, renderFire)
      .on(LK.RoomEvent.ActiveSpeakersChanged, (speakers) => {
        // The voice server's view, which runs most of a second behind; only used for anyone we
        // can't hear ourselves (see watchTalking).
        voice.serverSpeakers = new Set(speakers.map((p) => pidOf(p.identity)));
        updateSpeaking(voice);
        tellTalking(voice, voice.serverSpeakers.has(state.me.id));
      })
      .on(LK.RoomEvent.TrackMuted, (pub, p) => (pub.kind === 'audio' && pub.source === LK.Track.Source.Microphone ? setMuted(p, true) : renderStage()))
      .on(LK.RoomEvent.TrackUnmuted, (pub, p) => (pub.kind === 'audio' && pub.source === LK.Track.Source.Microphone ? setMuted(p, false) : renderStage()))
      // The voice server getting the call back by itself (a short drop). It says so until it's back.
      .on(LK.RoomEvent.Reconnecting, () => {
        if (state.voice !== voice || !voice.connected) return;
        voicePhase.to('reconnecting');
        renderVoiceBar();
      })
      .on(LK.RoomEvent.Reconnected, () => {
        if (state.voice !== voice || !voicePhase.is('reconnecting')) return;
        voicePhase.to(voiceSealed(voice) ? 'connected' : 'securing');
        renderVoiceBar();
        healMic(voice);
      })
      .on(LK.RoomEvent.Disconnected, (reason) => {
        // Never got in: the failed connect below says why, instead of quietly retrying.
        if (state.voice !== voice || !voice.connected) return;
        // Left, removed, or the room closed: that's final. Anything else (Wi-Fi dropped, the voice
        // server restarted) and you're put back at the same fire once you can be.
        const R = LK.DisconnectReason ?? {};
        const final = [R.CLIENT_INITIATED, R.DUPLICATE_IDENTITY, R.PARTICIPANT_REMOVED, R.ROOM_DELETED].includes(reason);
        if (final) {
          leaveVoice();
          if (reason === R.DUPLICATE_IDENTITY) toast('You sat down at this fire on another device, so this one left.');
          return;
        }
        playSound('lost');
        const again = { channelId: voice.channelId, muted: voice.deafened ? voice.mutedBeforeDeafen : voice.muted, deafened: voice.deafened };
        leaveVoice(true);
        scheduleRejoin(again);
      })
      .on(LK.RoomEvent.DataReceived, (payload, participant, kind, topic) => (topic === ROOM_TOPIC ? onRoomData(voice, payload, participant) : onCryptoMessage(voice, payload, participant, topic)))
      .on(LK.RoomEvent.ParticipantDisconnected, (p) => {
        vc.pubs.delete(p.identity);
        voice.weak.delete(pidOf(p.identity));
        watchersOf(voice).delete(pidOf(p.identity));
        thumbsOf(voice).delete(pidOf(p.identity));
        keysChanged(voice);
        renderStage();
      })
      // How well each person's call is getting through, as the voice server measures it.
      .on(LK.RoomEvent.ConnectionQualityChanged, (quality, p) => {
        const id = pidOf(p.identity);
        const weak = quality === LK.ConnectionQuality.Poor || quality === LK.ConnectionQuality.Lost;
        if (weak === voice.weak.has(id)) return;
        if (weak) voice.weak.add(id);
        else voice.weak.delete(id);
        if (state.voice !== voice) return;
        renderVoiceBar();
        renderChannels();
      })
      // The browser stopped the call's sound until you touch the page (it does after a reload,
      // or a long time in the background).
      .on(LK.RoomEvent.AudioPlaybackStatusChanged, () => {
        if (state.voice === voice && !room.canPlaybackAudio) wakeOnTouch();
      })
      .on(LK.RoomEvent.EncryptionError, (err) => console.warn('Voice encryption:', err?.message ?? err));
    voice.reaching = true;
    await room.connect(url || state.serverUrl.replace(/^http/, 'ws'), token);
    voice.reaching = false;
    voice.connected = true;
    voice.connectedAt = Date.now();
    if (state.voice !== voice) return room.disconnect();
    // In the room. Talking waits for the room's key, which may already be here.
    voicePhase.to(voiceSealed(voice) ? 'connected' : 'securing');
    await room.setE2EEEnabled(true);
    startKeyExchange(voice);
    await room.startAudio();
    // Off screen (getting back in after a drop), a phone won't open the microphone. Stay in and
    // listen; healMic opens it once Peiskos is back on screen.
    const offScreen = () => phonePlatform && document.hidden;
    // Seated first, so friends see you while the browser is still deciding about your mic.
    state.ws?.send(JSON.stringify({ type: 'voice_join', channelId, ...voiceFlags() }));
    renderVoiceBar();
    renderChannels();
    syncHotkeys();
    // A mic that won't open doesn't cost you your seat: you can still hear the fire.
    if (!voice.serverMuted && !offScreen()) await openMic(voice);
    if (state.voice !== voice) return room.disconnect();
    watchTalking(voice);
    voice.micTimer = setInterval(() => (state.voice === voice ? healMic(voice) : clearInterval(voice.micTimer)), 4000);
    if (voice.deafened) applyAllVolumes();
    if (rejoin) { cancelRejoin(); playSound('back'); }
    else playSound('joined');
  } catch (err) {
    // Left while connecting: LiveKit calls that cancelling an error, but there's nothing to tell.
    if (state.voice !== voice) { voice.room?.disconnect().catch(() => {}); return; }
    leaveVoice(true);
    const denied = err?.name === 'NotAllowedError' || /permission/i.test(err?.message ?? '');
    // Peiskos said no (the fire is full or gone, or you can't sit there any more), or the
    // microphone was refused: trying again would get the same answer.
    const refused = denied || (err?.status >= 400 && err.status < 500 && err.status !== 408 && err.status !== 429);
    // Still offline: keep trying quietly rather than showing an error each time.
    if (rejoin && state.rejoin && !refused) return scheduleRejoin(state.rejoin);
    cancelRejoin();
    if (denied) return notice('Peiskos needs microphone access for voice. Allow it in your system settings and try again.');
    // The voice server itself didn't answer: down, or blocked by this network.
    const unreachable = voice.reaching;
    toast(unreachable ? "Couldn't reach the voice server. It may be down, or this network may be blocking it." : `Couldn't join voice: ${err?.message || err}`,
      { kind: 'error', timeout: 15000, action: 'Try again', onAction: () => joinVoice(channelId, { muted, deafened }) });
  }
}

/**
 * Turns your microphone on and sends it, through Peiskos's noise filter, voice changer and gate
 * (all before it's encrypted). Started muted, it's set up and then turned straight off.
 */
async function startMic(voice) {
  const lp = voice.room.localParticipant;
  await lp.setMicrophoneEnabled(true, micConstraints(), micPublishOptions());
  if (state.voice !== voice) return;
  let processed = true;
  if (wantsMicProcessor()) await micTrack()?.setProcessor(micProcessor(voice)).catch((err) => { processed = false; console.warn("Couldn't start the noise filter:", err); });
  // Push to talk lives in that chain: without it the mic would be open the whole time, so it stays muted.
  if (!processed && voicePrefs.mode === 'ptt' && !voice.muted) {
    setMicMuted(voice, true);
    toast("Push to talk couldn't start, so your mic is muted. Unmute to talk, or try again.");
  }
  if (voice.muted) await lp.setMicrophoneEnabled(false);
}

// Some browsers never answer at all when asked for the mic (something blocking their sound), so
// nothing waits on it for longer than this.
let micWait = 10_000;
const micSilentText = "Your browser hasn't answered about your mic. Restart it, and check your antivirus.";

/**
 * Turns your mic on without waiting on the browser for good, and says so if it won't open. The
 * browser is asked first, and LiveKit only gets to it once the answer is in: a mic that turns up
 * after you've been told you're muted is shut again without ever being sent. While the browser's
 * Allow question is still up nothing has failed, so this stops waiting and the mic comes when you
 * answer.
 */
function openMic(voice) {
  if (voice.micOpening) return voice.micOpening.waited;
  const attempt = (voice.micOpening = { answered: false, givenUp: false, waited: null });
  const wasMuted = voice.muted;
  let timer, stopWaiting;
  const waited = (attempt.waited = new Promise((resolve) => { stopWaiting = resolve; }));
  // Only a slow one says it's waiting; most open at once.
  const slow = setTimeout(() => { attempt.slow = true; if (state.voice === voice) renderVoiceBar(); }, 1500);
  const done = () => {
    clearTimeout(timer);
    clearTimeout(slow);
    if (voice.micOpening === attempt) voice.micOpening = null;
    stopWaiting();
    if (attempt.slow && state.voice === voice) renderVoiceBar();
  };
  const failed = (err) => {
    if (attempt.givenUp) return;
    attempt.givenUp = true;
    // Off screen, a phone won't open the microphone; healMic does once Peiskos is back.
    if (!(phonePlatform && document.hidden)) micFailed(voice, err);
    done();
  };
  timer = setTimeout(async () => {
    const permission = await micPermission();
    if (voice.micOpening !== attempt) return; // it opened, or failed, while we asked
    if (attempt.answered || permission !== 'prompt') return failed(new DOMException(micSilentText, 'MicSilent'));
    if (state.voice === voice && !voice.muted) toast("Press Allow when your browser asks for your mic. Nobody hears you until then. If it isn't asking, restart it and check your antivirus.", { timeout: 15000 });
    stopWaiting();
  }, micWait);
  (async () => {
    const deviceId = await deviceIdFor('audioinput');
    const probe = await navigator.mediaDevices.getUserMedia({ audio: { ...micConstraints(), ...(deviceId ? { deviceId } : {}) } });
    attempt.answered = true;
    try {
      // Too late, gone, or muted while the browser was deciding.
      if (attempt.givenUp || state.voice !== voice || (voice.muted && !wasMuted)) return;
      await startMic(voice);
      // Opening it took too long as well: shut it, unless you've since got it going.
      if (attempt.givenUp && voice.muted) await closeMic(voice);
    } finally {
      probe.getTracks().forEach((t) => t.stop());
    }
  })().then(done, failed);
  return waited;
}

async function closeMic(voice) {
  const lp = voice.room?.localParticipant;
  const track = lp?.getTrackPublication(window.LivekitClient.Track.Source.Microphone)?.track;
  if (track) await lp.unpublishTrack(track, true);
}

/** The mic for a recording. Says what it's waiting for, and gives up on a browser that never answers. */
function recordingMic(audio) {
  return new Promise((resolve, reject) => {
    let over = false;
    const timer = setTimeout(async () => {
      const permission = await micPermission();
      if (over) return;
      if (permission === 'prompt') return toast('Press Allow when your browser asks for your mic.', { timeout: 15000 });
      over = true;
      reject(new DOMException(micSilentText, 'MicSilent'));
    }, micWait);
    navigator.mediaDevices.getUserMedia({ audio }).then((stream) => {
      clearTimeout(timer);
      if (over) return stream.getTracks().forEach((t) => t.stop());
      over = true;
      resolve(stream);
    }, (err) => {
      clearTimeout(timer);
      over = true;
      reject(err);
    });
  });
}

/**
 * A mic that stopped mid-call and won't come back. A phone takes the mic for a while (a phone
 * call, Siri) and gives it back, so there it says so and keeps trying. Anywhere else you're muted
 * until you unmute, and the dead track is taken down so nothing can go out while you show as muted.
 */
function micStopped(voice, err) {
  if (state.voice !== voice || voice.muted) return;
  if (phonePlatform) {
    if (voice.micLost) return;
    voice.micLost = true;
    toast("Your mic stopped, so nobody can hear you. It comes back when your phone lets Peiskos use it again.", { kind: 'error', timeout: 15000 });
    renderVoiceBar();
  } else {
    closeMic(voice).catch(() => {});
    micFailed(voice, err, 'Your mic stopped. Check it\'s plugged in and close anything else using it, then unmute.');
  }
  playSound('lost');
}

function micBack(voice) {
  voice.micFails = 0;
  if (!voice.micLost) return;
  voice.micLost = false;
  toast('Your mic is back.');
  renderVoiceBar();
}

/** Your mic wouldn't open: you stay at the fire, muted, and are told why. Unmuting tries again. */
function micFailed(voice, err, otherwise = "Your mic didn't open. Close anything else using it, then unmute.") {
  if (state.voice !== voice) return;
  console.warn("Couldn't open your mic:", err);
  // Muted until you unmute yourself: not by a reconnect, a move or undeafening, or you could
  // go live while thinking you're muted.
  voice.muted = true;
  voice.mutedBeforeDeafen = true;
  state.mutedInVoice.add(state.me.id);
  voiceChanged();
  const why = err?.name === 'NotAllowedError' ? `${micBlockedText()} Then unmute.`
    : err?.name === 'MicSilent' ? `${micSilentText} Then unmute.`
    : err?.name === 'NotFoundError' ? 'No microphone was found. Plug one in, then unmute.'
    : otherwise;
  toast(`You're muted. ${why}`, { kind: 'error', timeout: 15000 });
}

// With the screen off or another app in front, a phone can pause the call's sound (iPhones call it
// an interruption, and do the same for a phone call or Siri). Start it again as soon as it lets us,
// and when Peiskos is back on screen, also bring back a microphone the phone took away.
function wakeVoiceAudio() {
  const voice = state.voice;
  if (!voice?.room) return;
  // The talking rings only matter on screen, so their meters rest while Peiskos is hidden.
  // On a phone they share the call's audio engine, which has to keep running.
  const ownTalkCtx = voice.talkCtx !== voice.mixCtx;
  if (document.hidden && ownTalkCtx && voice.talkCtx?.state === 'running') voice.talkCtx.suspend().catch(() => {});
  const wanted = [voice.micCtx, voice.mixCtx, document.hidden && ownTalkCtx ? null : voice.talkCtx];
  for (const ctx of wanted) if (ctx && ctx.state !== 'running' && ctx.state !== 'closed') ctx.resume().catch(() => {});
  voice.room.startAudio().catch(() => {});
  followMicRate(); // an iPhone pauses the sound while it moves it to headphones
  healMic(voice);
}
document.addEventListener('visibilitychange', wakeVoiceAudio);

/**
 * The microphone itself, before the noise filter. With the filter on, LiveKit's mediaStreamTrack
 * is the filter's output, which stays live even after the phone has taken the microphone away.
 */
function micSource() {
  const track = micTrack();
  return track?.getProcessor?.() ? state.voice?.micInput : track?.mediaStreamTrack;
}

/**
 * Brings back a microphone the phone took away while you meant to be heard. An iPhone stops it
 * for a phone call or Siri, and can stop it while Peiskos is in the background. LiveKit then tries
 * to open it again, which the phone refuses while Peiskos is off screen, and mutes you instead
 * without saying so; or the mic stays silenced. A phone only opens a microphone on screen, so
 * this runs when Peiskos comes back, and every few seconds while it's open. It also catches a mic
 * unplugged or taken by another program on a computer, where it runs behind your game too.
 */
function healMic(voice) {
  if (state.voice !== voice || !voice.connected || voice.serverMuted || voice.muted || voice.healingMic || voice.micOpening || (phonePlatform && document.hidden)) return;
  if (Date.now() < (voice.micRetryAt ?? 0)) return; // the last try failed: no asking every few seconds
  const lp = voice.room?.localParticipant;
  if (!lp) return;
  const pub = lp.getTrackPublication(window.LivekitClient.Track.Source.Microphone);
  const source = micSource();
  // Silenced by the phone: give it a moment, since moving the sound to headphones does it briefly.
  voice.micSilenced = source?.muted ? (voice.micSilenced ?? 0) + 1 : 0;
  const lost = !pub?.track || !source || source.readyState === 'ended' || voice.micSilenced >= 2;
  if (!lost && !pub.isMuted) return micBack(voice);
  if (!pub?.track) return void openMic(voice); // never got the mic (joined while off screen)
  const track = pub.track;
  voice.healingMic = (async () => {
    if (lost) {
      const restarted = track.restartTrack();
      // One that turns up after you've been told you're muted is shut again.
      restarted.then(() => { if (lp.getTrackPublication(window.LivekitClient.Track.Source.Microphone)?.track !== track) track.stop?.(); }, () => {});
      await Promise.race([restarted, new Promise((_, reject) => setTimeout(reject, micWait, new DOMException(micSilentText, 'MicSilent')))]);
    }
    if (state.voice === voice && !voice.muted && pub.isMuted) await lp.setMicrophoneEnabled(true);
    voice.micSilenced = 0;
    micBack(voice);
  })().catch((err) => {
    console.warn("Couldn't get the microphone back:", err);
    // Once more soon, since moving to another device can fail the first time. Then say so.
    voice.micFails = (voice.micFails ?? 0) + 1;
    voice.micRetryAt = Date.now() + (voice.micFails < 2 ? 3000 : 30000);
    if (voice.micFails >= 2) micStopped(voice, err);
  }).finally(() => { voice.healingMic = null; });
}
/** Sound the browser is holding back starts again with the next tap or key. */
let wakingOnTouch = false;
function wakeOnTouch() {
  if (wakingOnTouch) return;
  wakingOnTouch = true;
  const wake = () => {
    wakingOnTouch = false;
    for (const type of ['pointerdown', 'keydown']) document.removeEventListener(type, wake, true);
    wakeVoiceAudio();
  };
  for (const type of ['pointerdown', 'keydown']) document.addEventListener(type, wake, true);
}
function keepAwake(ctx) {
  ctx.addEventListener('statechange', () => { if (ctx.state === 'interrupted' || ctx.state === 'suspended') wakeVoiceAudio(); });
  return ctx;
}

/** Music mode switched mid-call: your mic is sent again, as stereo or as voice. */
async function republishMic() {
  const voice = state.voice;
  const lp = voice?.room?.localParticipant;
  if (!lp || voice.serverMuted) return;
  const pub = lp.getTrackPublication(window.LivekitClient.Track.Source.Microphone);
  try {
    if (pub?.track) await lp.unpublishTrack(pub.track, true);
    voice.room.options.audioCaptureDefaults = { ...voice.room.options.audioCaptureDefaults, ...micConstraints() };
    voice.room.options.publishDefaults = { ...voice.room.options.publishDefaults, ...micPublishOptions() };
    if (wantsMicProcessor()) voice.micCtx ??= newMicContext();
    await startMic(voice);
  } catch (err) {
    console.warn("Couldn't switch music mode:", err);
  }
}

/**
 * Who's talking, heard right here: everyone's voice (yours as it's sent) is measured every 50 ms,
 * and someone counts as talking from the moment they're loud enough until they've been quiet for
 * a third of a second. The voice server also says who's talking, but only after averaging the last
 * half second or so and sending it back, which made the rings light up late and linger.
 */
const TALK_DB = -45; // how loud (RMS over about 40 ms) counts as talking
const TALK_HOLD = 300; // ms the ring stays lit through a pause
function watchTalking(voice) {
  const ctx = voice.talkCtx;
  if (!ctx) return;
  keepRunning(ctx);
  const meters = new Map(); // user id -> { track, source, analyser, until }
  voice.talkMeters = meters;
  const samples = new Float32Array(2048);
  voice.talkSkip = 0;
  const micOf = (p) => p.getTrackPublication(window.LivekitClient.Track.Source.Microphone)?.track?.mediaStreamTrack ?? null;
  voice.talkTimer = setInterval(() => {
    const room = voice.room;
    if (state.voice !== voice || !room || ctx.state === 'closed') return clearInterval(voice.talkTimer);
    if (document.hidden) return; // nobody sees the rings
    if (lowPower() && ++voice.talkSkip % 3) return; // low resource mode: every 150 ms is enough
    const now = performance.now();
    const present = new Set();
    for (const p of [room.localParticipant, ...room.remoteParticipants.values()]) {
      const id = pidOf(p.identity);
      const track = micOf(p);
      let m = meters.get(id);
      if (m && m.track !== track) {
        m.source.disconnect();
        meters.delete(id);
        m = null;
      }
      if (!track || track.readyState === 'ended') continue;
      if (!m) {
        try {
          const source = ctx.createMediaStreamSource(new MediaStream([track]));
          const analyser = ctx.createAnalyser();
          analyser.fftSize = samples.length;
          source.connect(analyser);
          m = { track, source, analyser, until: 0 };
          meters.set(id, m);
        } catch { continue; }
      }
      present.add(id);
      m.analyser.getFloatTimeDomainData(samples);
      let sum = 0;
      for (let i = 0; i < samples.length; i++) sum += samples[i] * samples[i];
      // Measured less often in low resource mode, so held longer to bridge the gaps between words.
      if (track.enabled && 10 * Math.log10(sum / samples.length || 1e-12) > TALK_DB) m.until = now + TALK_HOLD * (lowPower() ? 1.5 : 1);
    }
    for (const [id, m] of meters) if (!present.has(id)) { m.source.disconnect(); meters.delete(id); }
    updateSpeaking(voice);
  }, 50);
}

/**
 * Tells Peiskos whether you're talking, for friends' lanterns (lamps that flicker while someone at
 * the fire talks). The voice server's view is used rather than ours, because it keeps working with
 * the app in the background, and a lamp doesn't need the rings' speed.
 */
function tellTalking(voice, talking) {
  if (state.voice !== voice || voice.toldTalking === talking) return;
  if (state.ws?.readyState !== WebSocket.OPEN) return;
  voice.toldTalking = talking;
  state.ws.send(JSON.stringify({ type: 'voice_speaking', speaking: talking }));
}

/** Puts together who's talking: measured here where we can, the voice server's word otherwise. */
function updateSpeaking(voice) {
  if (state.voice !== voice) return;
  const now = performance.now();
  const heardHere = voice.talkCtx?.state === 'running' ? voice.talkMeters ?? new Map() : new Map();
  const speaking = new Set([...heardHere].filter(([, m]) => m.until > now).map(([id]) => id));
  for (const id of voice.serverSpeakers ?? []) if (!heardHere.has(id)) speaking.add(id);
  if (speaking.size === state.speaking.size && [...speaking].every((id) => state.speaking.has(id))) return;
  state.speaking = speaking;
  // Only the seats around the fire show it; the sidebar stays still while people talk.
  renderFire();
  renderStage();
}

function setMuted(participant, muted) {
  const id = pidOf(participant.identity);
  if (muted) state.mutedInVoice.add(id);
  else state.mutedInVoice.delete(id);
  renderChannels();
}

// quiet: no leave sound, when switching rooms or when joining failed.
function leaveVoice(quiet) {
  if (quiet !== true) cancelRejoin();
  const voice = state.voice;
  if (!voice) return;
  state.voice = null;
  applyJointLimits();
  // A try at getting back in that failed: still getting back in, between tries.
  voicePhase.to(state.rejoin ? 'rejoining' : 'idle');
  if (quiet !== true) playSound('leave');
  state.speaking.clear();
  state.mutedInVoice.clear();
  state.sharing.clear();
  state.fireside = { channelId: null, messages: [], unread: 0 };
  state.firesideOpen = false;
  renderFireside();
  stopListen();
  stopTheater();
  stopGame();
  ifCasino(() => stopCasino());
  stopFishing();
  pttHeld = false;
  stopAppAudio(voice);
  stopThumbs(voice);
  strokes.clear();
  drawingOn.clear();
  restoreStreamChat();
  hidePeek();
  window.burrowDesktop?.drawOverlay?.(null);
  voice.room?.disconnect();
  clearTimeout(voice.crypto?.retry);
  clearTimeout(voice.crypto?.grace);
  clearTimeout(voice.crypto?.rotateTimer);
  voice.crypto?.worker.terminate();
  voice.micCtx?.close().catch(() => {});
  clearInterval(voice.talkTimer);
  clearInterval(voice.micTimer);
  if (voice.talkCtx !== voice.mixCtx) voice.talkCtx?.close().catch(() => {});
  voice.mixCtx?.close().catch(() => {});
  closeVolume();
  closeStage();
  $('#voice-audio').replaceChildren();
  if (state.ws?.readyState === WebSocket.OPEN) state.ws.send(JSON.stringify({ type: 'voice_leave' }));
  renderVoiceBar();
  renderChannels();
  syncHotkeys();
}

function setMicMuted(voice, muted) {
  if (voice.serverMuted) muted = true; // a moderator's mute wins
  voice.muted = muted;
  voice.micLost = false;
  voice.micFails = 0;
  const lp = voice.room.localParticipant;
  // No mic yet (joined muted while off screen): open it with the noise filter, not bare.
  if (!muted && !lp.getTrackPublication(window.LivekitClient.Track.Source.Microphone)?.track) openMic(voice);
  else lp.setMicrophoneEnabled(!muted)?.catch((err) => console.warn("Couldn't change your mic:", err)); // healMic says so
  if (muted) state.mutedInVoice.add(state.me.id);
  else state.mutedInVoice.delete(state.me.id);
}

function toggleMute() {
  const voice = state.voice;
  if (!voice?.room) return;
  if (voice.serverMuted) return toast('A moderator muted you here.');
  // Unmuting while deafened turns your sound back on too, like Discord.
  const wasDeafened = voice.deafened && voice.muted;
  if (wasDeafened) setDeafened(voice, false);
  setMicMuted(voice, !voice.muted);
  playSound(voice.muted ? 'mute' : wasDeafened ? 'undeafen' : 'unmute');
  haptic();
  voiceChanged();
}

/** Deafened: you hear nobody (voices and streams) and your mic is off, and everyone can see it. */
function toggleDeafen() {
  const voice = state.voice;
  if (!voice?.room) return;
  if (voice.deafened) {
    setDeafened(voice, false);
    setMicMuted(voice, voice.mutedBeforeDeafen);
  } else {
    voice.mutedBeforeDeafen = voice.muted;
    setDeafened(voice, true);
    setMicMuted(voice, true);
  }
  playSound(voice.deafened ? 'deafen' : 'undeafen');
  haptic();
  voiceChanged();
}

function setDeafened(voice, deafened) {
  voice.deafened = deafened;
  applyAllVolumes();
  syncListen(); // the video you're listening to goes quiet too
}

/** Muted or deafened changed: tell the burrow, and redraw. */
function voiceChanged() {
  if (state.ws?.readyState === WebSocket.OPEN) state.ws.send(JSON.stringify({ type: 'voice_status', ...voiceFlags() }));
  renderVoiceBar();
  renderChannels();
}
const voiceFlags = () => ({ muted: !!state.voice?.muted, deafened: !!state.voice?.deafened });

function renderVoiceBar() {
  const voice = state.voice;
  $('#voice-bar').classList.toggle('hidden', voicePhase.is('idle'));
  renderVoicePlaces();
  syncPhoneCall();
  if (!voice) {
    $('#voice-bar').classList.remove('calm');
    // Between tries at getting back into voice after the connection dropped.
    if (voicePhase.is('rejoining')) {
      $('#voice-status').textContent = 'Reconnecting…';
      $('#voice-status').classList.remove('ok', 'talking');
      $('#voice-lock').classList.add('hidden');
      $('#voice-room-name').textContent = fireName(roomById(state.rejoin.channelId)?.c);
    }
    return;
  }
  const ch = [...state.servers.values()].flatMap((s) => s.channels).find((c) => c.id === voice.channelId);
  // Kept by voicePhase, so whatever redraws the bar while you're still getting in says so too.
  const status = voiceWaitText();
  const sealed = voiceSealed(voice);
  // With push to talk, the status says how to talk, and when you are.
  const ptt = voicePrefs.mode === 'ptt' && !voice.muted && sealed && !status;
  const weak = sealed && !status && voice.weak.has(state.me.id);
  const micTrouble = sealed && !status && !voice.muted && !voice.serverMuted
    ? (voice.micLost ? 'Your mic stopped' : voice.micOpening?.slow ? 'Waiting for your mic…' : null) : null;
  $('#voice-status').textContent = status ?? (!sealed ? 'Securing voice…' : voice.serverMuted ? 'Muted by a moderator'
    : micTrouble ? micTrouble : weak ? 'Weak connection' : ptt ? (pttHeld ? 'Talking' : `Hold ${keyLabel(voicePrefs.keys.ptt)} to talk`) : 'Voice connected');
  $('#voice-status').classList.toggle('ok', !status && sealed && !voice.serverMuted && !weak && !micTrouble);
  // Nothing here the fire doesn't show: hidden while you're looking at it (style.css).
  $('#voice-bar').classList.toggle('calm', !status && sealed && !voice.serverMuted && !weak && !micTrouble && !ptt);
  $('#voice-status').title = weak ? 'Your connection to the voice server is weak, so you may cut in and out.' : '';
  $('#voice-status').classList.toggle('talking', ptt && pttHeld);
  $('#voice-lock').classList.toggle('hidden', !!status || !sealed);
  $('#voice-room-name').textContent = fireName(ch);
  $('#voice-mute').classList.toggle('on', voice.muted);
  $('#voice-mute').title = voice.serverMuted ? 'A moderator muted you' : withKey(voice.muted ? 'Unmute' : 'Mute', 'Ctrl+Shift+M');
  $('#voice-deafen').classList.toggle('on', voice.deafened);
  $('#voice-deafen').title = withKey(voice.deafened ? 'Undeafen' : 'Deafen: hear nobody, and mute', 'Ctrl+Shift+D');
  $('#voice-deafen').innerHTML = voice.deafened ? HEADPHONES_OFF : HEADPHONES_ON;
  const lp = voice.room?.localParticipant;
  const camera = !!lp?.isCameraEnabled, screen = !!lp?.isScreenShareEnabled;
  $('#voice-camera').classList.toggle('on', camera);
  $('#voice-camera').title = camera ? 'Turn off camera' : 'Turn on camera';
  $('#voice-screen').classList.toggle('on', screen);
  // Only while the camera's on, and only where there's a second camera to turn to.
  $('#fire-flip').parentElement.classList.toggle('hidden', !camera || !canFlipCamera);
  $('#voice-screen').title = screen ? 'Stop sharing your screen' : 'Share your screen';
  for (const id of ['#voice-camera', '#voice-screen', '#voice-watch']) $(id).disabled = !voice.room || !!status || !!voice.joint;
  // The same buttons under the fire.
  for (const name of ['mute', 'deafen', 'camera', 'screen']) {
    const from = $(`#voice-${name}`), to = $(`#fire-${name}`);
    to.innerHTML = from.innerHTML;
    to.title = from.title;
    to.setAttribute('aria-label', from.title);
    to.classList.toggle('on', from.classList.contains('on'));
    to.disabled = from.disabled;
  }
  $('#fire-lock').classList.toggle('hidden', !!status || !sealed);
  // Direct-message calls have no soundboard (sounds belong to a burrow).
  $('#fire-board').parentElement.classList.toggle('hidden', !fireServer() || isDm(fireServer()));
  // Inviting: at a hearth's fire, or in a group conversation's call (a one-to-one call stays one-to-one).
  const fs = fireServer();
  $('#fire-invite').classList.toggle('hidden', !fs || !!voice.joint || (isDm(fs) && !fs.group));
  for (const id of ['#fire-board', '#fire-listen', '#fire-theater']) $(id).disabled = !voice.room || !!status;
  // Reactions go through this server, not the call, so they work while the call connects. At another
  // server's fire, that server would have to pass them on, and it doesn't.
  $('#fire-react').disabled = !!voice.joint;
  renderFire();
}

const HEADPHONES_ON = '<svg viewBox="0 0 24 24"><path d="M12 3a9 9 0 0 0-9 9v6a3 3 0 0 0 3 3h2v-8H5v-1a7 7 0 0 1 14 0v1h-3v8h2a3 3 0 0 0 3-3v-6a9 9 0 0 0-9-9Z"/></svg>';
const HEADPHONES_OFF = '<svg viewBox="0 0 24 24"><path d="M3.3 2 2 3.3l3.5 3.5A8.9 8.9 0 0 0 3 12v6a3 3 0 0 0 3 3h2v-8H5v-1c0-1.5.5-2.9 1.3-4l9.4 9.4V21h2c.4 0 .8-.1 1.2-.3l.8.8 1.3-1.3L3.3 2ZM12 3c-2 0-3.8.6-5.3 1.7l1.4 1.4A7 7 0 0 1 19 12v1h-3v.2l5 5V12a9 9 0 0 0-9-9Z"/></svg>';
const DEAFENED_ICON = HEADPHONES_OFF.replace('<svg', '<svg class="muted-icon" aria-label="Deafened"');

$('#voice-mute').onclick = toggleMute;
// Phones and tablets can turn the camera around. It starts on the front camera each time.
const canFlipCamera = matchMedia('(pointer: coarse)').matches;
let cameraFacing = 'user';
const FLIP_ICON = '<svg viewBox="0 0 24 24"><path d="M20 5h-3.2L15 3H9L7.2 5H4a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2V7a2 2 0 0 0-2-2Zm-8 13a5 5 0 0 1-5-5H5l2.5-2.5L10 13H8a4 4 0 0 0 5.6 3.7l.8.7c-.7.4-1.5.6-2.4.6Zm4.5-2.5L14 13h2a4 4 0 0 0-5.6-3.7l-.8-.7c.7-.4 1.5-.6 2.4-.6a5 5 0 0 1 5 5h2l-2.5 2.5Z"/></svg>';

$('#voice-deafen').onclick = toggleDeafen;
$('#voice-settings').onclick = () => openVoiceSettings(); // these two load in later parts
$('#voice-leave').onclick = () => leaveVoice();
$('#voice-camera').onclick = toggleCamera;
$('#voice-screen').onclick = () => chooseShare();
$('#voice-watch').onclick = () => (state.stageOpen ? closeStage() : goToVoice());
$('#stage-close').onclick = () => closeStage();
$('#fire-back').onclick = () => { const toMap = mapWaiting(); closeStage(); if (!toMap && isPhone()) showView('rooms'); };
$('#fire-mute').onclick = toggleMute;
$('#fire-deafen').onclick = toggleDeafen;
$('#fire-camera').onclick = toggleCamera;
$('#fire-flip').onclick = () => flipCamera();
$('#fire-flip').innerHTML = FLIP_ICON;
$('#fire-screen').onclick = () => chooseShare();
$('#fire-settings').onclick = () => openVoiceSettings();
$('#fire-settings').innerHTML = $('#voice-settings').innerHTML;
$('#fire-leave').onclick = () => leaveVoice();
$('#fire-leave').innerHTML = $('#voice-leave').innerHTML;
$('#stage-video').onclick = () => openVideo(null);
$('#video-back').onclick = () => { state.stageShow = 'fire'; focusKey = null; sideBySide = false; renderStage(); };
$('#video-layout').onclick = () => { sideBySide = !sideBySide; focusKey = null; renderStage(); };
// Phones and tablets can't share their screen from a browser.
if (!navigator.mediaDevices?.getDisplayMedia && !window.burrowDesktop) $('#fire-screen').parentElement.classList.add('hidden');

// On a phone, Share, Sounds, Listen, Games and Settings wait in a tray: drag the buttons up (or
// tap the handle) to open it, drag down or tap anywhere else to close it.
function openTray(open) {
  const controls = $('.fire-controls');
  // It opens over the fire: the room it takes is given back, so the circle doesn't shrink and jump up.
  controls.style.marginTop = '';
  controls.classList.remove('open');
  const shut = open ? controls.offsetHeight : 0;
  controls.classList.toggle('open', open);
  if (open) controls.style.marginTop = `${shut - controls.offsetHeight}px`;
  $('#fire-tray-handle').setAttribute('aria-expanded', open);
}
{
  const controls = $('.fire-controls');
  let startY = null, dragged = false;
  controls.addEventListener('pointerdown', (e) => { startY = e.clientY; dragged = false; });
  controls.addEventListener('pointerup', (e) => {
    if (startY === null) return;
    const dy = e.clientY - startY;
    startY = null;
    if (Math.abs(dy) < 24) return;
    dragged = true;
    openTray(dy < 0);
  });
  controls.addEventListener('pointercancel', () => { startY = null; });
  // A drag that started on a button isn't a tap on it.
  controls.addEventListener('click', (e) => { if (dragged) { dragged = false; e.stopPropagation(); e.preventDefault(); } }, true);
  $('#fire-tray-handle').onclick = () => openTray(!controls.classList.contains('open'));
  document.addEventListener('pointerdown', (e) => { if (!controls.contains(e.target) && !e.target.closest('.volume-pop')) openTray(false); });
  // Turned on its side there's no tray, and the room it gave back would pull the buttons over the fire.
  matchMedia('(max-width: 760px)').addEventListener('change', () => openTray(false));
}

// ---------------------------------------------------------------- camera and screen sharing
//
// Video goes through the same voice room, so it's end-to-end encrypted too. It shows on the
// "stage", which covers the chat while it's open. Only video on the stage is downloaded.

const CAMERA_ICON = '<svg viewBox="0 0 24 24"><path d="M4 6h11a2 2 0 0 1 2 2v1.5l4-2.5v10l-4-2.5V16a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2Z"/></svg>';
const SCREEN_ICON = '<svg viewBox="0 0 24 24"><path d="M3 4h18a1 1 0 0 1 1 1v11a1 1 0 0 1-1 1h-7v2h3v2H7v-2h3v-2H3a1 1 0 0 1-1-1V5a1 1 0 0 1 1-1Zm1 2v9h16V6H4Z"/></svg>';
const FULLSCREEN_ICON = '<svg viewBox="0 0 24 24" class="enter"><path d="M4 4h6v2H6v4H4V4Zm10 0h6v6h-2V6h-4V4ZM4 14h2v4h4v2H4v-6Zm14 0h2v6h-6v-2h4v-4Z"/></svg>';
const EXIT_FULLSCREEN_ICON = '<svg viewBox="0 0 24 24" class="exit"><path d="M8 4h2v6H4V8h4V4Zm6 0h2v4h4v2h-6V4ZM4 14h6v6H8v-4H4v-2Zm10 0h6v2h-4v4h-2v-6Z"/></svg>';
const tiles = new Map(); // "identity:camera" or "identity:screen" -> { el, track, video }
let focusKey = null;     // the tile shown big, if any
let sideBySide = false;  // every shared screen shown big, next to each other
let poppedKey = null;    // the tile playing in its own pop-out window

function nameOf(userId, fallback = '?') {
  const here = state.servers.get(state.serverId)?.members.find((m) => m.id === userId);
  if (here) return nameOfPerson(here);
  for (const s of state.servers.values()) {
    const m = s.members.find((m) => m.id === userId);
    if (m) return m.displayName || m.username;
  }
  return visitorOf(userId)?.name ?? fallback;
}

function mediaError(err, what) {
  if (err?.name === 'NotAllowedError') {
    if (what === 'microphone') return micBlockedText();
    if (what === 'screen') return "Peiskos isn't allowed to record your screen. Allow it in your system settings and try again.";
    return deviceBlockedText(what, what);
  }
  if (err?.name === 'MicSilent') return micSilentText;
  if (err?.name === 'NotFoundError') return `No ${what} found.`;
  if (err?.name === 'NotReadableError') return `Your ${what} is busy. Close other apps using it and try again.`;
  return `Couldn't start your ${what}: ${err?.message || err}`;
}

/**
 * Others' cameras come in at their lowest copy in low resource mode (cameras send three sizes), so
 * there's less to download and decode. Screen shares send one copy only, so they stay as they are.
 */
function cameraQuality(pub) {
  const LK = window.LivekitClient;
  if (!pub.isSubscribed || !!pub.lowered === lowPower()) return;
  pub.lowered = lowPower();
  pub.setVideoQuality(pub.lowered ? LK.VideoQuality.LOW : LK.VideoQuality.HIGH);
}
function allCameraQuality() {
  const room = state.voice?.room, LK = window.LivekitClient;
  if (!room || !LK) return;
  for (const p of room.remoteParticipants.values()) {
    const pub = p.getTrackPublication(LK.Track.Source.Camera);
    if (pub) cameraQuality(pub);
  }
}

async function flipCamera() {
  const track = state.voice?.room?.localParticipant.getTrackPublication(window.LivekitClient.Track.Source.Camera)?.track;
  if (!track) return;
  const facing = cameraFacing === 'user' ? 'environment' : 'user';
  try {
    await track.restartTrack({ facingMode: facing, resolution: window.LivekitClient.VideoPresets.h720.resolution });
    cameraFacing = facing;
  } catch (err) {
    notice(mediaError(err, 'camera'));
  }
  renderVoiceBar();
  renderStage();
}

async function toggleCamera() {
  const lp = state.voice?.room?.localParticipant;
  if (!lp) return;
  try {
    const on = !lp.isCameraEnabled;
    cameraFacing = 'user';
    const background = on && cameraBackground() !== 'off';
    if (background) await loadSegmenter().catch(() => {}); // so the first frame sent is already changed
    await lp.setCameraEnabled(on, { resolution: window.LivekitClient.VideoPresets.h720.resolution, ...(background ? { processor: backgroundProcessor() } : {}) });
    if (lp.isCameraEnabled && !state.stageOpen) goToVoice(); // so you can see yourself
  } catch (err) {
    notice(mediaError(err, 'camera'));
  }
  renderVoiceBar();
  renderStage();
}

// How a screen share trades off when the connection or computer can't keep up. Both are 1080p.
// Smooth keeps the frame rate up (games, video) and lets the picture soften; sharp keeps
// text crisp and lets the frame rate drop. Picked in the desktop app's share picker.
const SHARE_MODES = {
  smooth: { encoding: { maxBitrate: 6_000_000, maxFramerate: 60, priority: 'high' }, hint: 'motion', degradation: 'maintain-framerate' },
  sharp: { encoding: { maxBitrate: 5_000_000, maxFramerate: 30, priority: 'high' }, hint: 'detail', degradation: 'maintain-resolution' },
};
let shareMode = SHARE_MODES[store.get('shareMode')] ? store.get('shareMode') : 'smooth';

/** The mode a share uses: in low resource mode, smooth sends 30 frames a second, as sharp does. */
const shareModeNow = () => {
  const mode = SHARE_MODES[shareMode];
  return lowPower() ? { ...mode, encoding: { ...mode.encoding, maxFramerate: 30 } } : mode;
};

/** Switches the screen being shared to the current mode. */
async function applyShareMode(lp) {
  const track = lp.getTrackPublication(window.LivekitClient.Track.Source.ScreenShare)?.track;
  if (!track) return;
  const mode = shareModeNow();
  track.mediaStreamTrack.contentHint = mode.hint;
  await track.setDegradationPreference(mode.degradation);
  const sender = track.sender;
  if (!sender) return;
  const params = sender.getParameters();
  for (const enc of params.encodings ?? []) Object.assign(enc, { maxBitrate: mode.encoding.maxBitrate, maxFramerate: mode.encoding.maxFramerate });
  await sender.setParameters(params);
}

/** Starts or stops sharing. On the web, `surface` says whether a tab or a screen was asked for. */
async function toggleScreen(surface) {
  const voice = state.voice;
  const lp = voice?.room?.localParticipant;
  if (!lp) return;
  const starting = !lp.isScreenShareEnabled;
  // The desktop app on Windows shares only the picked program's sound, and adds it itself.
  const appAudio = window.burrowDesktop?.appAudio;
  // Made right on the click, so it's allowed to play.
  const audioContext = starting && appAudio ? new AudioContext({ sampleRate: 48000 }) : null;
  try {
    if (!starting) stopAppAudio(voice);
    const modeName = shareMode, mode = shareModeNow();
    // Captured at up to 60 fps either way, so the mode can still change in the desktop picker
    // (at 30 in low resource mode, which never sends more).
    await lp.setScreenShareEnabled(
      starting,
      {
        audio: !appAudio, systemAudio: 'include', selfBrowserSurface: 'exclude', surfaceSwitching: 'include', contentHint: mode.hint,
        resolution: { width: 1920, height: 1080, frameRate: lowPower() ? 30 : 60 }, ...(typeof surface === 'string' ? { video: { displaySurface: surface } } : {}),
      },
      // One full-size copy only: a second, smaller one would cost the sharer frames.
      { screenShareEncoding: mode.encoding, degradationPreference: mode.degradation, simulcast: false },
    );
    if (starting && shareMode !== modeName) await applyShareMode(lp).catch((err) => console.warn('Share mode:', err));
    // The browser asks whether to share the sound too; say so if it isn't.
    const LK = window.LivekitClient;
    if (starting && !window.burrowDesktop && lp.isScreenShareEnabled && !lp.getTrackPublication(LK.Track.Source.ScreenShareAudio)) {
      const settings = lp.getTrackPublication(LK.Track.Source.ScreenShare)?.track?.mediaStreamTrack.getSettings() ?? {};
      toast(settings.displaySurface === 'browser'
        ? 'The tab is shared without its sound. To share it, share again and leave "Also share tab audio" on.'
        : 'Your screen is shared without sound. To share sound, share a browser tab instead, or on Windows tick "Also share system audio".', { timeout: 9000 });
    }
    if (starting && audioContext && lp.isScreenShareEnabled) {
      await startAppAudio(voice, audioContext).catch((err) => {
        console.warn('Program audio:', err);
        if (voice.appAudio?.context === audioContext) streamHasNoSound();
        if (voice.appAudio?.context === audioContext) stopAppAudio(voice);
      });
    }
  } catch (err) {
    // Closing the picker without choosing anything is not an error.
    const cancelled = err?.name === 'NotAllowedError' && !/system/i.test(err.message ?? '');
    if (!cancelled && err?.name !== 'AbortError') notice(mediaError(err, 'screen'));
  } finally {
    if (audioContext && voice.appAudio?.context !== audioContext) audioContext.close().catch(() => {});
  }
  renderVoiceBar();
  renderStage();
}

// The shared program's sound arrives from the desktop app in chunks, and plays into a
// track of its own that goes out with the stream.
let appAudioPort = null;
window.burrowDesktop?.appAudio?.onChunk((chunk) => {
  if (!appAudioPort) return;
  const buffer = chunk.byteOffset === 0 && chunk.byteLength === chunk.buffer.byteLength ? chunk.buffer : chunk.slice().buffer;
  appAudioPort.postMessage(buffer, [buffer]);
});

async function startAppAudio(voice, context) {
  const LK = window.LivekitClient;
  await context.audioWorklet.addModule('app-audio-worklet.js');
  const node = new AudioWorkletNode(context, 'app-audio', { numberOfInputs: 0, outputChannelCount: [2] });
  const out = context.createMediaStreamDestination();
  out.channelCount = 2;
  node.connect(out);
  appAudioPort = node.port;
  voice.appAudio = { context, track: out.stream.getAudioTracks()[0] };
  const sharing = await window.burrowDesktop.appAudio.start();
  const lp = voice.room?.localParticipant;
  if (!sharing && voice.appAudio?.context === context && lp?.isScreenShareEnabled) streamHasNoSound();
  if (!sharing || voice.appAudio?.context !== context || state.voice !== voice || !lp?.isScreenShareEnabled) {
    if (voice.appAudio?.context === context) stopAppAudio(voice);
    return;
  }
  await lp.publishTrack(voice.appAudio.track, {
    source: LK.Track.Source.ScreenShareAudio,
    // Music quality in stereo; never cut out during quiet parts.
    audioPreset: { maxBitrate: 128_000 }, forceStereo: true, dtx: false, red: false,
  });
}

const streamHasNoSound = () => notice('Your stream is going out without sound. Stop sharing and try again.');

function stopAppAudio(voice) {
  const a = voice?.appAudio;
  if (!a) return;
  voice.appAudio = null;
  appAudioPort = null;
  window.burrowDesktop?.appAudio?.stop();
  const lp = voice.room?.localParticipant;
  if (lp && [...lp.trackPublications.values()].some((pub) => pub.track?.mediaStreamTrack === a.track)) {
    lp.unpublishTrack(a.track).catch(() => {});
  }
  a.track.stop();
  a.context.close().catch(() => {});
}

/** The tile that fills the screen, whichever way it got there. */
function fullTile() {
  return document.fullscreenElement || document.querySelector('.vtile.app-full')
    // iPhone Safari shows only the video full screen, and doesn't count it as fullscreenElement.
    || [...tiles.values()].find((t) => t.media?.webkitDisplayingFullscreen)?.el || null;
}

/** Full screen for one tile. In the phone apps it just covers the app: the system's full screen
   puts up a notice naming the app's address and, on iPads, leaves the page shifted when it ends.
   iPhone browsers can only show a video itself full screen. */
function toggleFullscreen(t) {
  if (isPhoneApp) {
    const on = !t.el.classList.contains('app-full');
    for (const el of document.querySelectorAll('.vtile.app-full')) el.classList.remove('app-full');
    t.el.classList.toggle('app-full', on);
    syncAppFull();
    return fullscreenChanged();
  }
  if (document.fullscreenElement) return document.exitFullscreen().catch(() => {});
  if (t.el.requestFullscreen) return t.el.requestFullscreen().catch(() => {});
  t.media?.webkitEnterFullscreen?.();
}
/** Tells the page (and the phone's status bar) whether a tile covers the app. */
function syncAppFull() {
  const on = !!document.querySelector('.vtile.app-full');
  if (document.documentElement.classList.contains('tile-full') === on) return;
  document.documentElement.classList.toggle('tile-full', on);
  native('StatusBar', on ? 'hide' : 'show').catch(() => {});
}
function fullscreenChanged() {
  const el = fullTile();
  for (const t of tiles.values()) t.el.querySelector('.vtile-full').title = t.el === el ? 'Exit full screen (Esc)' : 'Full screen';
  if (!el) renderStage(); // put the tiles back in order
}
document.addEventListener('fullscreenchange', fullscreenChanged);
document.addEventListener('keydown', (e) => {
  const el = document.querySelector('.vtile.app-full');
  if (e.key !== 'Escape' || !el) return;
  const t = [...tiles.values()].find((x) => x.el === el);
  if (t) e.stopPropagation(), toggleFullscreen(t);
}, true);

function openStage() {
  if (!state.voice) return;
  mapStageOpened();
  if (!state.stageOpen) state.stageShow = 'fire';
  state.stageOpen = true;
  $('#stage').classList.remove('hidden');
  $('#app').classList.add('watching');
  renderVoicePlaces();
  renderStage();
  renderFireside();
}

function closeStage() {
  if (!state.stageOpen) return;
  state.stageOpen = false;
  state.leftGame = ['game', 'casino', 'fishing', 'theater'].includes(state.stageShow) ? state.stageShow : null;
  focusKey = null;
  state.firesideOpen = false;
  $('#stage').classList.add('hidden');
  $('#app').classList.remove('watching');
  renderVoicePlaces();
  renderStage();
  mapStageClosed();
}

/** Swaps the fire for the video grid, with one tile ("id:screen" or "id:camera") shown big. */
function openVideo(key) {
  if (!state.voice?.room) return;
  if (!state.stageOpen) openStage();
  state.stageShow = 'video';
  focusKey = key;
  renderStage();
}

function renderStage() {
  const room = state.voice?.room;
  const LK = window.LivekitClient;
  $('#stage').dataset.show = state.stageShow;
  // A phone has no voice bar beside the stream, so the fire's buttons (Mute, Leave...) come along.
  const controls = $('.fire-controls');
  const controlsHome = state.stageShow === 'video' && matchMedia('(max-width: 760px)').matches ? $('.video-view') : $('.fire-main');
  if (controls.parentElement !== controlsHome) controlsHome.append(controls);
  if (!LK) return;
  const people = room ? [room.localParticipant, ...room.remoteParticipants.values()] : [];
  const showing = (p, source) => {
    const pub = p.getTrackPublication(source);
    return pub && !pub.isMuted ? pub : null;
  };

  // Who's on camera or sharing, for the sidebar.
  const sharing = new Map();
  for (const p of people) {
    const camera = !!showing(p, LK.Track.Source.Camera), screen = !!showing(p, LK.Track.Source.ScreenShare);
    if (camera || screen) sharing.set(pidOf(p.identity), { camera, screen });
  }
  const others = [...sharing.keys()].some((id) => id !== state.me?.id);
  $('#voice-watch').classList.toggle('has-video', others && !state.stageOpen);
  $('#voice-watch').classList.toggle('on', state.stageOpen);
  $('#voice-watch').title = state.stageOpen ? 'Back to chat' : 'Open the fire';
  $('#stage-video').classList.toggle('hidden', !sharing.size);
  // A friend starting or stopping a stream gets a sound, but not the streams already going when you sit
  // down, and not a stream that ends because they left (the leave sound covers that). Your own plays
  // from the LocalTrack events.
  if (state.voice) {
    const screens = new Set([...sharing].filter(([id, s]) => s.screen && id !== state.me?.id).map(([id]) => id));
    const was = state.voice.screens;
    if (was && Date.now() - state.voice.connectedAt > 3000) {
      const here = new Set(people.map((p) => pidOf(p.identity)));
      if ([...screens].some((id) => !was.has(id))) playSound('share');
      else if ([...was].some((id) => !screens.has(id) && here.has(id))) playSound('shareEnd');
    }
    if (state.voice.connected) state.voice.screens = screens;
  }
  if (JSON.stringify([...sharing]) !== JSON.stringify([...state.sharing])) {
    state.sharing = sharing;
    renderChannels();
  }
  // Joined from a go-live post: open their screen as soon as it arrives.
  if (state.watchOnJoin && sharing.get(state.watchOnJoin)?.screen) {
    const id = state.watchOnJoin;
    state.watchOnJoin = null;
    setTimeout(() => openVideo(`${id}:screen`));
  }

  // Off the video grid, let go of its video so none of it is downloaded. (The fire shows cameras itself.)
  const wanted = [];
  const onVideo = state.stageOpen && state.stageShow === 'video';
  const popped = poppedOutKey();
  if ((onVideo || popped) && room) {
    const ch = [...state.servers.values()].flatMap((s) => s.channels).find((c) => c.id === state.voice.channelId);
    $('#video-title').textContent = ch?.name ?? 'Voice';
    for (const p of people) {
      const id = pidOf(p.identity);
      const me = p === room.localParticipant;
      const name = nameOf(id, p.name || '?');
      const screen = showing(p, LK.Track.Source.ScreenShare);
      if (screen) wanted.push({ key: `${id}:screen`, id, track: screen.track ?? null, label: me ? 'Your screen' : `${name}'s screen`, icon: SCREEN_ICON, kind: 'screen', audio: !me && !!p.getTrackPublication(LK.Track.Source.ScreenShareAudio) });
      const camera = showing(p, LK.Track.Source.Camera);
      wanted.push({ key: `${id}:camera`, id, track: camera?.track ?? null, label: me ? `${name} (you)` : name, kind: 'camera', mirror: me && cameraFacing === 'user', name });
    }
    // Back in the chat, only a stream that's popped out keeps playing.
    if (!onVideo) wanted.splice(0, wanted.length, ...wanted.filter((w) => w.key === popped));
  }
  if (focusKey && !wanted.some((w) => w.key === focusKey)) focusKey = null;
  const screens = wanted.filter((w) => w.kind === 'screen');
  if (screens.length < 2) sideBySide = false;
  $('#video-layout').classList.toggle('hidden', screens.length < 2);
  $('#video-layout').textContent = sideBySide ? 'Back to the grid' : 'Side by side';
  const isFocus = (w) => (sideBySide ? w.kind === 'screen' : focusKey === w.key);

  for (const [key, t] of tiles) {
    if (wanted.some((w) => w.key === key)) continue;
    if (t.media && document.pictureInPictureElement === t.media) document.exitPictureInPicture().catch(() => {});
    if (t.track && t.media) t.track.detach(t.media);
    if (t.el.contains($('#fire-chat'))) restoreStreamChat();
    stopClips(key);
    tiles.delete(key);
  }
  for (const w of wanted) {
    let t = tiles.get(w.key);
    if (!t) {
      const el = document.createElement('div');
      let shrinking = 0;
      el.onclick = (e) => {
        if (fullTile() || e.target.closest('.fire-chat, .vtile-tools, .stream-audio') || el.classList.contains('drawing')) return;
        clearTimeout(shrinking);
        if (sideBySide) { sideBySide = false; focusKey = w.key; }
        else if (focusKey !== w.key) focusKey = w.key;
        // A finger on the stream you're watching leaves it big. A mouse shrinks it, once it's clear
        // this isn't the first half of a double-click for full screen.
        else {
          if (!isPhone() && e.detail < 2) shrinking = setTimeout(() => { if (focusKey === w.key && !fullTile()) { focusKey = null; renderStage(); } }, 280);
          return;
        }
        renderStage();
      };
      const label = document.createElement('div');
      label.className = 'vtile-name';
      const tools = document.createElement('div');
      tools.className = 'vtile-tools';
      const full = document.createElement('button');
      full.type = 'button';
      full.className = 'vtile-full';
      full.title = 'Full screen';
      full.innerHTML = FULLSCREEN_ICON + EXIT_FULLSCREEN_ICON;
      t = { key: w.key, id: w.id, kind: w.kind, el, label, tools, track: undefined, media: null, audio: null };
      tools.append(...streamTools(t), full);
      el.append(label, tools);
      if (w.kind === 'screen') {
        t.viewers = document.createElement('div');
        t.viewers.className = 'vtile-viewers hidden';
        t.draw = drawCanvas(t);
        el.append(t.viewers, t.draw);
      }
      full.onclick = (e) => { e.stopPropagation(); toggleFullscreen(t); };
      el.ondblclick = (e) => { if (!e.target.closest('.fire-chat, .vtile-tools') && !el.classList.contains('drawing')) { clearTimeout(shrinking); toggleFullscreen(t); } };
      tiles.set(w.key, t);
    }
    if (t.track !== w.track) {
      stopClips(w.key);
      if (t.track && t.media) t.track.detach(t.media);
      t.media?.remove();
      t.parked = false;
      if (w.track) {
        t.media = w.track.attach();
        t.media.muted = true; // sound comes through the voice mix
        // Size the enlarged tile to the video, so there are no black bars around it.
        const fit = () => { if (t.media.videoWidth) t.el.style.setProperty('--ar', t.media.videoWidth / t.media.videoHeight); paintStrokes(t); };
        t.media.addEventListener('resize', fit);
        t.media.addEventListener('loadedmetadata', fit);
        t.media.addEventListener('enterpictureinpicture', () => { poppedKey = t.key; renderStage(); });
        t.media.addEventListener('leavepictureinpicture', () => { if (poppedKey === t.key) poppedKey = null; renderStage(); });
        t.media.addEventListener('webkitendfullscreen', () => renderStage()); // iPhone Safari: put the tiles back in order
      } else {
        t.media = document.createElement('span');
        t.media.className = 'avatar lg';
        setAvatar(t.media, w.name ?? '?', avatarOf(w.id), w.id);
        t.el.style.removeProperty('--ar');
      }
      t.el.prepend(t.media);
      t.track = w.track;
    }
    if (w.audio && !t.audio) t.audio = streamAudioControl(w.id, t.el);
    if (!w.audio && t.audio) { t.audio.remove(); t.audio = null; }
    t.label.innerHTML = `${w.icon ?? ''}<span>${escapeHtml(w.label)}</span>${state.mutedInVoice.has(w.id) && w.kind === 'camera' ? MUTED_ICON : ''}`;
    t.el.className = 'vtile ' + w.kind
      + (w.mirror && w.track ? ' mirror' : '')
      + (w.kind === 'camera' && state.speaking.has(w.id) ? ' speaking' : '')
      + (isFocus(w) ? ' focus' : '')
      + (drawingOn.has(w.key) ? ' drawing' : '')
      + (t.el.contains($('#fire-chat')) ? ' chatting' : '')
      // The phone apps' full screen is this class, so a redraw (someone starts talking) mustn't drop it.
      + (t.el.classList.contains('app-full') ? ' app-full' : '');
    t.el.classList.toggle('no-video', !w.track);
    if (t.viewers) renderViewers(t);
    updateStreamTools(t);
    t.el.title = focusKey === w.key ? 'Click to shrink, double-click for full screen' : 'Click to make bigger, double-click for full screen';
  }
  checkPopWindow();
  const order = wanted.map((w) => tiles.get(w.key).el);
  const big = order.filter((el) => el.classList.contains('focus'));
  const focused = big[0];
  const grid = $('#stage-grid');
  const next = [...big, ...order.filter((el) => !big.includes(el))];
  // Moving a tile that's full screen would drop it out of full screen, so while one is,
  // tiles only come and go; the order catches up afterwards.
  if (fullTile() && grid.contains(fullTile())) {
    for (const el of [...grid.children]) if (!next.includes(el)) el.remove();
    for (const el of next) if (el.parentNode !== grid) grid.append(el);
  } else if (next.length !== grid.children.length || next.some((el, i) => grid.children[i] !== el)) {
    grid.replaceChildren(...next);
  }
  grid.classList.toggle('focused', !!focused);
  grid.classList.toggle('side-by-side', sideBySide);
  grid.classList.toggle('many', screens.length > 2);
  $('#stage-grid').classList.toggle('solo', !!focused && order.length === 1);
  // The chat over a stream stays only while that stream is big or full screen.
  const chatTile = [...tiles.values()].find((t) => t.el.contains($('#fire-chat')));
  if (chatTile && !chatTile.el.classList.contains('focus') && fullTile() !== chatTile.el) restoreStreamChat();
  syncAppFull();
  reportWatching();
  syncStreamSound();
  renderFire();
}
