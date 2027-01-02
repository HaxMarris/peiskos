// ---------------------------------------------------------------- the map call
//
// Everyone on a hearth's map can be in one call (server/src/hearthland.ts): a LiveKit room of its
// own, `map-<hearth id>`, where your app plays only the people near you, at full volume within a
// few steps and fading out by 13 tiles. You're in it while "Talk on the map" is on, and while you
// sit at one of the hearth's fires (so people walking past hear the fire, as before). A private
// fire keeps its people out of it: they hear only each other.
//
// Your fire's own call carries on as before, for older apps, so the people in it aren't played
// again from here. People at a fire who aren't in the map call (an older app, or joined from the
// list) are still heard from nearby through listen-nearby.js.
//
// The voice is end-to-end encrypted the same way as a fire (campfire.js). The key only goes to
// people in the hearth whom Peiskos lists as in the map call.

/** In map tiles: full volume within `full`, nothing past `silent`; heard from `hear` out, dropped past `drop`. */
const MAP_CALL = { full: 3.5, silent: 13, hear: 13, drop: 15, retryAfter: 30_000 };

state.mapCall = null; // { serverId, room, crypto, connected, mic, micSource } the map call you're in
let mapCallFailedAt = -Infinity;

const mapTalkPref = () => store.get('mapTalk') === 'on';
/** The user behind a map call identity, or null. */
const mapCallUser = (identity) => (/^map-\d{1,15}$/.test(identity) ? Number(identity.slice(4)) : null);
/** Whether the key keeper may hand this identity the map call's key: in the hearth, and listed as in the call. */
function mapKeyOk(voice, identity) {
  const id = mapCallUser(identity);
  return id !== null && !!state.servers.get(voice.serverId)?.members.some((m) => m.id === id) && !!hl.walkers.get(id)?.talk;
}

/** The fire you sit at, if it's in this hearth. */
const mapCallFire = (s) => s?.channels.find((c) => c.id === state.voice?.channelId && c.kind === 'voice') ?? null;

/** Whether you should be in the hearth's map call now. */
function mapCallWanted() {
  const s = hl.open && state.servers.get(hl.serverId);
  if (!s || !hasMap(s) || hl.placeMe || !state.voiceEnabled || lowPower() || document.hidden) return false;
  if (performance.now() - mapCallFailedAt < MAP_CALL.retryAfter) return false;
  const fire = mapCallFire(s);
  if (fire) return !fire.privateFire && fire.listenNearby !== false && !fire.voiceJoint;
  return mapTalkPref();
}

/** Every few frames on the map: joins or leaves, follows your fire's microphone, and mixes who's near. */
function mapCallTick() {
  const want = mapCallWanted();
  const mc = state.mapCall;
  if (!want) { if (mc) stopMapCall(); return; }
  if (!mc || mc.serverId !== hl.serverId) {
    // Only someone the server has on the map can join, so not while it's out of reach.
    if (state.ws?.readyState === WebSocket.OPEN) startMapCall(hl.serverId);
    return;
  }
  if (!mc.connected) return;
  syncMapMic(mc);
  mapCallMix(mc);
}

/** Where someone is on the map, in tiles: walking, or sitting at a fire. */
function mapSpotOf(id) {
  const w = hl.walkers.get(id);
  if (w) return { x: w.x / HL_T, y: w.y / HL_T };
  for (const f of hlMapFires()) if (f.c.voiceUsers?.includes(id)) {
    const p = hlSeated(f).find((q) => q.id === id);
    if (p) return { x: p.x / HL_T, y: p.y / HL_T };
  }
  return null;
}

/** Who's near enough to hear, at what volume and from which side. People in your own fire's call are left to it. */
function mapCallMix(mc) {
  const LK = window.LivekitClient;
  const mine = new Set(roomById(state.voice?.channelId)?.c?.voiceUsers ?? []);
  const ear = { x: hl.me.x / HL_T, y: hl.me.y / HL_T, fx: 0, fy: -1 };
  for (const p of mc.room.remoteParticipants.values()) {
    const id = mapCallUser(p.identity);
    const pub = p.getTrackPublication(LK.Track.Source.Microphone);
    if (id === null || !pub) continue;
    // In a cabin, only the others inside; outside, nobody who's in one.
    const sameRoom = (hl.walkers.get(id)?.inside ?? null) === (hl.inside?.id ?? null);
    const spot = sameRoom ? mapSpotOf(id) : null;
    const d = spot ? Math.hypot(spot.x - ear.x, spot.y - ear.y) : Infinity;
    const hear = !mine.has(id) && !state.voice?.deafened && volumeFor(id) > 0 && d < (pub.isSubscribed ? MAP_CALL.drop : MAP_CALL.hear);
    if (pub.isSubscribed !== hear) pub.setSubscribed(hear);
    if (!hear || !pub.track) continue;
    const heard = voicePrefs.fullVolume ? { pan: 0, gain: d < MAP_CALL.silent ? 1 : 0 } : hearFrom(ear, spot, { near: MAP_CALL.full, far: MAP_CALL.silent, floor: 0, width: 0.6 });
    mixAt(pub.track, heard);
  }
}

/** Whether someone at this fire is heard through the map call already (listen-nearby.js leaves them out). */
function inMapCall(id) {
  const p = state.mapCall?.room?.remoteParticipants.get(`map-${id}`);
  return !!p && !!p.getTrackPublication(window.LivekitClient.Track.Source.Microphone);
}

/**
 * Your microphone in the map call. Sitting at a fire, it's the very track your fire hears, so
 * muting, push to talk and your filters work the same; walking, it's one of its own.
 */
async function syncMapMic(mc) {
  if (mc.micBusy) return;
  const LK = window.LivekitClient;
  const fireTrack = state.voice?.room?.localParticipant.getTrackPublication(LK.Track.Source.Microphone)?.track;
  // At a fire with no mic there (it wouldn't open, or a moderator muted you): send nothing here
  // either, or the map would hear you while you show as muted. Walking while muted for everyone or
  // timed out, you only listen.
  const source = state.servers.get(mc.serverId)?.serverMuted ? null : fireTrack ? (fireTrack.processor?.processedTrack ?? fireTrack.mediaStreamTrack) : state.voice ? null : 'own';
  if (source === null ? !mc.mic : mc.micSource === source && mc.mic) return;
  if (source && source === mc.micFailed && performance.now() < mc.micRetryAt) return;
  mc.micBusy = true;
  let mic = null;
  try {
    const lp = mc.room.localParticipant;
    if (mc.mic) { await lp.unpublishTrack(mc.mic, mc.micSource === 'own'); mc.mic = null; }
    if (source === null) return;
    mic = source === 'own'
      ? await LK.createLocalAudioTrack({ deviceId: await deviceIdFor('audioinput'), ...micConstraints() })
      : new LK.LocalAudioTrack(source, undefined, true);
    if (state.mapCall !== mc) { if (source === 'own') mic.stop(); return; }
    await lp.publishTrack(mic, { source: LK.Track.Source.Microphone, ...micPublishOptions() });
    // Left the call while it was being sent: nothing else knows about this mic, so shut it here.
    if (state.mapCall !== mc) { if (source === 'own') mic.stop(); return; }
    mc.mic = mic;
    mc.micSource = source;
  } catch (err) {
    if (source === 'own') mic?.stop();
    // This runs several times a second, so without a wait a blocked mic would be asked for nonstop.
    mc.micFailed = source;
    mc.micRetryAt = performance.now() + MAP_CALL.retryAfter;
    console.warn("Couldn't send your voice to the map call:", err?.message ?? err);
  } finally {
    mc.micBusy = false;
  }
}

const mapCallAudio = () => {
  let el = $('#map-call-audio');
  if (!el) {
    el = document.createElement('div');
    el.id = 'map-call-audio';
    el.hidden = true;
    document.body.append(el);
  }
  return el;
};

async function startMapCall(serverId) {
  stopMapCall();
  const mc = { serverId, room: null, crypto: null, connected: false, mic: null, micSource: null };
  state.mapCall = mc;
  try {
    const LK = await loadLivekit();
    if (!LK.isE2EESupported()) throw new Error("this app can't encrypt voice");
    const { url, token } = await api(`/api/servers/${serverId}/map-call`, { method: 'POST', timeout: 15000 });
    if (state.mapCall !== mc) return;
    const vc = await createVoiceCrypto(LK);
    if (state.mapCall !== mc) return vc.worker.terminate();
    mc.crypto = vc;
    const room = new LK.Room({
      e2ee: { keyProvider: vc.keys, worker: vc.worker },
      ...(canPickOutput ? { audioOutput: { deviceId: await deviceIdFor('audiooutput') } } : {}),
      webAudioMix: true, // each voice is placed and faded (spatial.js)
    });
    mc.room = room;
    room
      .on(LK.RoomEvent.TrackSubscribed, (track, pub, p) => {
        if (track.kind !== 'audio') return pub.setSubscribed(false);
        mapCallAudio().append(track.attach());
        p.setVolume(volumeFor(mapCallUser(p.identity)) * voicePrefs.outputVolume, pub.source);
      })
      .on(LK.RoomEvent.TrackUnsubscribed, (track) => track.detach().forEach((el) => el.remove()))
      .on(LK.RoomEvent.ParticipantConnected, (p) => {
        if (!vc.pubs.has(p.identity)) sendCrypto(mc, { t: 'hello', pub: vc.pub }, p.identity);
      })
      .on(LK.RoomEvent.ParticipantDisconnected, (p) => { vc.pubs.delete(p.identity); keysChanged(mc); })
      .on(LK.RoomEvent.DataReceived, (payload, participant, kind, topic) => onCryptoMessage(mc, payload, participant, topic))
      .on(LK.RoomEvent.Disconnected, () => { if (state.mapCall === mc) stopMapCall(); });
    // Nothing comes down until it's asked for, by who's near (mapCallMix).
    await room.connect(url || state.serverUrl.replace(/^http/, 'ws'), token, { autoSubscribe: false });
    if (state.mapCall !== mc) return room.disconnect();
    mc.connected = true;
    // Listed first, so the key keeper hands over the key.
    state.ws?.send(JSON.stringify({ type: 'map_talk', serverId, talk: true }));
    await room.setE2EEEnabled(true);
    startKeyExchange(mc);
    room.startAudio().catch(() => {});
    hl.bannerKey = '';
  } catch (err) {
    if (state.mapCall !== mc) return;
    mapCallFailedAt = performance.now();
    stopMapCall();
    console.warn("Couldn't join the map call:", err?.message ?? err);
    if (mapTalkPref() && !state.voice) toast(`Couldn't join the map call: ${err?.message ?? err}`, { kind: 'error' });
  }
}

function stopMapCall() {
  const mc = state.mapCall;
  if (!mc) return;
  state.mapCall = null;
  hl.bannerKey = '';
  if (mc.micSource === 'own') mc.mic?.stop();
  mc.room?.disconnect(false);
  clearTimeout(mc.crypto?.retry);
  clearTimeout(mc.crypto?.grace);
  clearTimeout(mc.crypto?.rotateTimer);
  mc.crypto?.worker.terminate();
  $('#map-call-audio')?.replaceChildren();
  if (mc.connected && state.ws?.readyState === WebSocket.OPEN) state.ws.send(JSON.stringify({ type: 'map_talk', serverId: mc.serverId, talk: false }));
}

/** Whether someone in the map call is talking now (for the ring round them on the map). */
function mapCallSpeaking(id) {
  return !!state.mapCall?.room?.remoteParticipants.get(`map-${id}`)?.isSpeaking;
}

/** Someone joined or left the map call: whoever keeps its key hands out a new one. */
function mapTalkChanged() {
  if (state.mapCall?.room) keysChanged(state.mapCall);
}

document.addEventListener('visibilitychange', () => { if (document.hidden) stopMapCall(); });

$('#map-talk').addEventListener('change', (e) => {
  store.set('mapTalk', e.target.checked ? 'on' : 'off');
  mapCallFailedAt = -Infinity;
  hl.bannerKey = '';
});
