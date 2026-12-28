// ---------------------------------------------------------------- listening nearby
//
// On a hearth's map, walking near a fire you aren't in lets you hear it faintly, louder as you get
// closer, without joining its call. Your app joins that fire's room with a pass that can't send
// anything (server/src/listen-nearby.ts), under an identity of its own (`listen-<id>`), so you
// stay in your own fire's call at the same time. It takes only the microphones, never video.
//
// The voice is end-to-end encrypted as usual: the person keeping the fire's key only hands it to a
// listener once Peiskos lists them as listening (campfire.js), and everyone who can see the fire
// sees that list: a "can hear" chip and faded figures in the fire view, a line on the fire's card,
// and a note in the fireside chat. A fire's managers can turn it off in its settings.
//
// One fire at a time, the nearest. Not in low resource mode, while deafened, or with Peiskos in the
// background, and not at fires shared with other groups.

const EAR_ICON = '<svg viewBox="0 0 24 24" class="ear-icon" aria-hidden="true"><path fill="currentColor" d="M17 20c-.29 0-.56-.06-.76-.15-.71-.37-1.21-.88-1.71-2.38-.51-1.56-1.47-2.29-2.39-3-.79-.61-1.61-1.24-2.32-2.53C9.29 10.98 9 9.93 9 9c0-2.8 2.2-5 5-5s5 2.2 5 5h2c0-3.93-3.07-7-7-7S7 5.07 7 9c0 1.26.38 2.65 1.07 3.9.91 1.65 1.98 2.48 2.85 3.15.81.62 1.39 1.07 1.71 2.05.6 1.82 1.37 2.84 2.73 3.55.51.23 1.07.35 1.64.35 2.21 0 4-1.79 4-4h-2c0 1.1-.9 2-2 2zM7.64 2.64 6.22 1.22C4.23 3.21 3 5.96 3 9s1.23 5.79 3.22 7.78l1.41-1.41C6.01 13.74 5 11.49 5 9s1.01-4.74 2.64-6.36zM11.5 9c0 1.38 1.12 2.5 2.5 2.5s2.5-1.12 2.5-2.5-1.12-2.5-2.5-2.5-2.5 1.12-2.5 2.5z"/></svg>';

/**
 * Distances are in map tiles from the edge of a fire's ring. Listening starts within `start` after
 * standing there for `dwell` ms (so walking past doesn't connect), and stops past `stop` after
 * `linger` ms. Voices are at most `loudest` (at the ring's edge), down to nothing `fade` tiles out.
 * The server allows a little past `stop` (LISTEN_REACH).
 */
const NEARBY = { start: 6, stop: 8, fade: 8, loudest: 0.6, dwell: 800, linger: 1500, keyWait: 12_000, retryAfter: 30_000 };

state.nearby = null; // { channelId, room, crypto, connected, keyTimer } the fire you're listening to
const nearbyWait = { id: null, at: 0, awayAt: 0 }; // the fire you're standing near, and since when
const nearbyRefused = new Map(); // channel id -> when it last refused or failed, tried again later

/** How far you stand from a map fire's ring, in tiles (0 or less is inside it). */
function nearbyGap(f) {
  return Math.hypot(hl.me.x / HL_T - f.spot.x, (hl.me.y / HL_T - f.spot.y) / 0.85) - f.spot.r;
}

/** Whether you could listen to this map fire from `range` tiles out, apart from how far you are. */
function nearbyOk(f, now) {
  const c = f.c;
  return state.voiceEnabled && !lowPower() && !document.hidden && !state.voice?.deafened && !hl.inside
    && c.id !== state.voice?.channelId && c.listenNearby !== false && !c.privateFire && !c.voiceJoint
    // Someone there not heard through the map call already (an older app, or joined from the list).
    && (c.voiceUsers ?? []).some((id) => id !== state.me.id && !inMapCall(id))
    && !(now - (nearbyRefused.get(c.id) ?? -Infinity) < NEARBY.retryAfter);
}

/** Every few frames on the map: start, switch or stop listening by where you stand. */
function nearbyTick(now) {
  if (!hl.open) return stopNearby();
  const fires = hlMapFires();
  // The nearest fire you could listen to.
  let want = null, best = NEARBY.start;
  for (const f of fires) {
    const gap = nearbyGap(f);
    if (gap < best && nearbyOk(f, now)) { best = gap; want = f; }
  }
  if (want && want.c.id !== state.nearby?.channelId) {
    if (nearbyWait.id !== want.c.id) Object.assign(nearbyWait, { id: want.c.id, at: now });
    else if (now - nearbyWait.at > NEARBY.dwell) startNearby(want.c.id);
  } else nearbyWait.id = null;
  if (state.nearby) {
    const current = fires.find((f) => f.c.id === state.nearby.channelId);
    // Sat down there (walking into its ring), or it can't be heard any more: stop at once.
    const keep = current && current.c.id !== state.voice?.channelId && nearbyOk(current, now);
    if (!keep) return stopNearby();
    if (nearbyGap(current) > NEARBY.stop) {
      nearbyWait.awayAt ||= now;
      if (now - nearbyWait.awayAt > NEARBY.linger) return stopNearby();
    } else nearbyWait.awayAt = 0;
    nearbyMix(current);
  }
}

/** Places each voice at the fire you're listening to by where its speaker is, faint and fading with distance. */
function nearbyMix(f) {
  const room = state.nearby?.room;
  const LK = window.LivekitClient;
  if (!room || !LK) return;
  const spots = new Map();
  for (const p of hlSeated(f)) spots.set(p.id, { x: p.x / HL_T, y: p.y / HL_T });
  for (const [id, w] of hl.walkers) if (f.c.voiceUsers?.includes(id)) spots.set(id, { x: w.x / HL_T, y: w.y / HL_T });
  const ear = { x: hl.me.x / HL_T, y: hl.me.y / HL_T, fx: 0, fy: -1 };
  const hearing = { near: f.spot.r, far: f.spot.r * 1.1 + NEARBY.fade, floor: 0, width: 0.6 };
  for (const p of room.remoteParticipants.values()) {
    const track = p.getTrackPublication(LK.Track.Source.Microphone)?.track;
    if (!track) continue;
    const spot = spots.get(Number(p.identity)) ?? f.spot;
    const { pan, gain } = hearFrom(ear, spot, hearing);
    mixAt(track, { pan, gain: inMapCall(Number(p.identity)) ? 0 : gain * NEARBY.loudest });
  }
}

const nearbyAudio = () => {
  let el = $('#nearby-audio');
  if (!el) {
    el = document.createElement('div');
    el.id = 'nearby-audio';
    el.hidden = true;
    document.body.append(el);
  }
  return el;
};

/** Only microphones, and not anyone you turned all the way down. */
function nearbyWants(pub, participant) {
  const LK = window.LivekitClient;
  if (pub.source !== LK.Track.Source.Microphone) return;
  pub.setSubscribed(volumeFor(Number(participant.identity)) > 0);
}

async function startNearby(channelId) {
  stopNearby();
  nearbyWait.id = null;
  nearbyWait.awayAt = 0;
  const nb = { channelId, room: null, crypto: null, connected: false };
  state.nearby = nb;
  hl.bannerKey = '';
  try {
    const LK = await loadLivekit();
    if (!LK.isE2EESupported()) throw new Error("this app can't encrypt voice");
    const { url, token } = await api(`/api/channels/${channelId}/listen`, { method: 'POST', timeout: 15000 });
    if (state.nearby !== nb) return;
    const vc = await createVoiceCrypto(LK);
    if (state.nearby !== nb) return vc.worker.terminate();
    nb.crypto = vc;
    const room = new LK.Room({
      e2ee: { keyProvider: vc.keys, worker: vc.worker },
      ...(canPickOutput ? { audioOutput: { deviceId: await deviceIdFor('audiooutput') } } : {}),
      // Mixed through Web Audio, so each voice can be placed and faded (spatial.js).
      webAudioMix: true,
    });
    nb.room = room;
    room
      .on(LK.RoomEvent.TrackPublished, nearbyWants)
      .on(LK.RoomEvent.TrackSubscribed, (track, pub, p) => {
        if (track.kind !== 'audio') return pub.setSubscribed(false);
        nearbyAudio().append(track.attach());
        p.setVolume(volumeFor(Number(p.identity)) * voicePrefs.outputVolume, pub.source);
      })
      .on(LK.RoomEvent.TrackUnsubscribed, (track) => track.detach().forEach((el) => el.remove()))
      .on(LK.RoomEvent.ParticipantConnected, (p) => {
        if (!vc.pubs.has(p.identity)) sendCrypto(nb, { t: 'hello', pub: vc.pub }, p.identity);
      })
      .on(LK.RoomEvent.ParticipantDisconnected, (p) => vc.pubs.delete(p.identity))
      .on(LK.RoomEvent.DataReceived, (payload, participant, kind, topic) => onCryptoMessage(nb, payload, participant, topic))
      .on(LK.RoomEvent.Disconnected, () => { if (state.nearby === nb) stopNearby(); });
    // Nothing comes down until it's asked for: the microphones, below.
    await room.connect(url || state.serverUrl.replace(/^http/, 'ws'), token, { autoSubscribe: false });
    if (state.nearby !== nb) return room.disconnect();
    nb.connected = true;
    // Listed first, so the fire's key keeper will hand over the key.
    state.ws?.send(JSON.stringify({ type: 'voice_listen', channelId }));
    await room.setE2EEEnabled(true);
    for (const p of room.remoteParticipants.values()) for (const pub of p.trackPublications.values()) nearbyWants(pub, p);
    startKeyExchange(nb);
    // No key in a while: everyone there is on an older app, which doesn't hand keys to listeners.
    nb.keyTimer = setTimeout(() => {
      if (state.nearby !== nb || vc.index >= 0) return;
      nearbyRefused.set(channelId, performance.now());
      stopNearby();
    }, NEARBY.keyWait);
    room.startAudio().catch(() => {});
  } catch (err) {
    if (state.nearby !== nb) return;
    nearbyRefused.set(channelId, performance.now());
    stopNearby();
    console.warn("Couldn't listen to that fire:", err?.message ?? err);
  }
}

function stopNearby() {
  const nb = state.nearby;
  nearbyWait.id = null;
  if (!nb) return;
  state.nearby = null;
  hl.bannerKey = '';
  clearTimeout(nb.keyTimer);
  nb.room?.disconnect();
  clearTimeout(nb.crypto?.retry);
  clearTimeout(nb.crypto?.grace);
  clearTimeout(nb.crypto?.rotateTimer);
  nb.crypto?.worker.terminate();
  $('#nearby-audio')?.replaceChildren();
  if (state.ws?.readyState === WebSocket.OPEN) state.ws.send(JSON.stringify({ type: 'voice_listen', channelId: null }));
}

document.addEventListener('visibilitychange', () => { if (document.hidden) stopNearby(); });

// ---- who can hear: what the people at a fire see

/** "Nora", "Nora and Ola", "Nora, Ola and Sam". */
const nearbyNames = (ids) => {
  // You come first, as "You", so the line reads "You and Theo can hear from nearby".
  const names = [...ids].sort((a, b) => (b === state.me?.id) - (a === state.me?.id)).map((id) => (id === state.me?.id ? 'You' : nameOf(id)));
  return names.length < 3 ? names.join(' and ') : `${names.slice(0, -1).join(', ')} and ${names.at(-1)}`;
};

/** A fire's list of listeners changed: the people at it get a note in the fireside chat, and the key. */
function nearbyStateChanged(ev, before) {
  const voice = state.voice;
  if (!voice || voice.channelId !== ev.channelId) return;
  const now = ev.listeners ?? [];
  const came = now.filter((id) => !before.includes(id));
  const went = before.filter((id) => !now.includes(id));
  if (!came.length && !went.length) return;
  // A new listener only gets the key from the keeper once they're on this list.
  if (came.length && voice.crypto) keysChanged(voice);
  const notes = [
    ...came.map((id) => `${nameOf(id)} is listening from nearby`),
    ...went.map((id) => `${nameOf(id)} stopped listening`),
  ];
  if (state.fireside.channelId !== ev.channelId) state.fireside = { channelId: ev.channelId, messages: [], unread: 0 };
  for (const content of notes) {
    const message = { note: true, content, createdAt: Date.now() };
    state.fireside.messages.push(message);
    if (state.fireside.messages.length > 100) state.fireside.messages.shift();
    renderFireside({ added: message });
  }
}

/** The line on a fire's card in the sidebar, or null. */
function nearbyCardLine(c) {
  const ids = c.voiceListeners ?? [];
  if (!ids.length) return null;
  const line = document.createElement('div');
  line.className = 'fire-heard-line';
  line.innerHTML = EAR_ICON;
  const text = document.createElement('span');
  text.textContent = `${nearbyNames(ids)} can hear from nearby`;
  line.append(text);
  return line;
}

// Where listeners stand in the fire view: back from the seats, at the edge of the firelight, as
// fractions of the ring's box. Upper corners first, where seats don't reach.
const NEARBY_SPOTS = [[0.12, 0.33], [0.88, 0.31], [0.24, 0.13], [0.76, 0.12], [0.06, 0.56], [0.94, 0.56], [0.4, 0.05], [0.6, 0.05]];

/** The fire view: the "can hear" chip in its header, and listeners standing at the edge of the light. */
function renderNearbyAtFire(ch) {
  const ids = (ch?.voiceListeners ?? []).slice(0, NEARBY_SPOTS.length);
  const chip = $('#fire-heard');
  chip.classList.toggle('hidden', !ids.length);
  chip.querySelector('span').textContent = `${ids.length} can hear`;
  chip.setAttribute('aria-label', `${ids.length === 1 ? '1 person' : `${ids.length} people`} nearby can hear this fire`);
  const wrap = $('.fire-ring-wrap');
  const shown = new Map([...wrap.querySelectorAll('.heard-person')].map((el) => [Number(el.dataset.id), el]));
  for (const [id, el] of shown) if (!ids.includes(id)) el.remove();
  ids.forEach((id, i) => {
    let el = shown.get(id);
    if (!el) {
      el = document.createElement('div');
      el.className = 'heard-person';
      el.dataset.id = id;
      el.innerHTML = `<span class="heard-face"><span class="avatar"></span><span class="heard-ear">${EAR_ICON}</span></span><span class="heard-name"></span><span class="heard-sub">Listening nearby</span>`;
      wrap.append(el);
    }
    const name = nameOf(id);
    setAvatar(el.querySelector('.avatar'), name, avatarOf(id));
    el.querySelector('.heard-name').textContent = name;
    el.style.left = `${NEARBY_SPOTS[i][0] * 100}%`;
    el.style.top = `${NEARBY_SPOTS[i][1] * 100}%`;
  });
  if (!ids.length) closeNearbyPop();
}

function closeNearbyPop() {
  $('#heard-pop')?.remove();
  $('#fire-heard').setAttribute('aria-expanded', 'false');
}

/** Who can hear this fire, and its switch for the people who manage it. */
function openNearbyPop() {
  if ($('#heard-pop')) return closeNearbyPop();
  const where = roomById(state.voice?.channelId);
  if (!where) return;
  const { c, s } = where;
  const pop = document.createElement('div');
  pop.className = 'heard-pop';
  pop.id = 'heard-pop';
  pop.setAttribute('role', 'dialog');
  pop.setAttribute('aria-label', 'Who can hear this fire');
  pop.innerHTML = '<h3>Can hear this fire</h3><ul class="heard-list"></ul><p>They\'re walking nearby on the hearth map. Their mic is off, and they don\'t get video or the fireside chat.</p>';
  const list = pop.querySelector('ul');
  for (const id of c.voiceListeners ?? []) {
    const li = document.createElement('li');
    const av = document.createElement('span');
    av.className = 'avatar xs';
    setAvatar(av, nameOf(id), avatarOf(id));
    const name = document.createElement('b');
    name.textContent = nameOf(id);
    li.append(av, name);
    list.append(li);
  }
  if (can(s, 'rooms')) {
    const label = document.createElement('label');
    label.className = 'check heard-switch';
    label.innerHTML = '<input type="checkbox" checked /> Let people nearby listen';
    label.querySelector('input').onchange = async (e) => {
      try {
        await api(`/api/channels/${c.id}`, { method: 'PATCH', body: { listenNearby: e.target.checked } });
      } catch (err) {
        e.target.checked = !e.target.checked;
        toast(err.message, { kind: 'error' });
      }
    };
    pop.append(label);
  }
  pop.onclick = (e) => e.stopPropagation();
  document.body.append(pop);
  const r = $('#fire-heard').getBoundingClientRect();
  pop.style.left = `${Math.max(8, Math.min(r.left, window.innerWidth - pop.offsetWidth - 8))}px`;
  pop.style.top = `${r.bottom + 8}px`;
  $('#fire-heard').setAttribute('aria-expanded', 'true');
}
$('#fire-heard').onclick = (e) => { e.stopPropagation(); openNearbyPop(); };
document.addEventListener('click', () => { if ($('#heard-pop')) closeNearbyPop(); });
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && $('#heard-pop')) { closeNearbyPop(); $('#fire-heard').focus(); }
});
