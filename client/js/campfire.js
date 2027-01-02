// Watching streams, the Campfire, encrypted voice, volume and sounds.
// Part of Peiskos's client: plain scripts that index.html loads in order, sharing one global scope.
'use strict';

// ---------------------------------------------------------------- watching streams
//
// Extras around the video grid: popping a stream out, the fireside chat over a stream, who's
// watching, a preview of a screen before you open it, drawing on a shared screen and clips.
// What the people at a fire tell each other for these goes through the voice server sealed with
// the room key, like the voice itself, so the server can't see it.

const PIP_ICON = '<svg viewBox="0 0 24 24"><path d="M3 5h18a1 1 0 0 1 1 1v12a1 1 0 0 1-1 1H3a1 1 0 0 1-1-1V6a1 1 0 0 1 1-1Zm1 2v10h16V7H4Zm8 4h7v5h-7v-5Z"/></svg>';
const PEN_ICON = '<svg viewBox="0 0 24 24"><path d="m14.1 5.1 4.8 4.8L8.8 20H4v-4.8L14.1 5.1Zm1.4-1.4 1.8-1.8a1.5 1.5 0 0 1 2.1 0l2.7 2.7a1.5 1.5 0 0 1 0 2.1l-1.8 1.8-4.8-4.8Z"/></svg>';
const CLIP_ICON = '<svg viewBox="0 0 24 24"><path d="M12 3a9 9 0 1 1 0 18 9 9 0 0 1 0-18Zm0 2a7 7 0 1 0 0 14 7 7 0 0 0 0-14Zm-1 3h2v4.4l3.2 1.9-1 1.7L11 13.6V8Z"/></svg>';
const TAB_ICON = '<svg viewBox="0 0 24 24"><path d="M3 4h7l2 3h9a1 1 0 0 1 1 1v11a1 1 0 0 1-1 1H3a1 1 0 0 1-1-1V5a1 1 0 0 1 1-1Zm1 5v9h16V9H4Z"/></svg>';
const EYE_ICON = '<svg viewBox="0 0 24 24"><path d="M12 5c5 0 8.7 3.6 10 7-1.3 3.4-5 7-10 7S3.3 15.4 2 12c1.3-3.4 5-7 10-7Zm0 3a4 4 0 1 0 0 8 4 4 0 0 0 0-8Zm0 2a2 2 0 1 1 0 4 2 2 0 0 1 0-4Z"/></svg>';

/** The stream that's popped out, if it's still out. */
function poppedOutKey() {
  if (!poppedKey || !tiles.has(poppedKey)) return null;
  if (popWin) return popWin.win.closed ? null : poppedKey;
  return document.pictureInPictureElement && tiles.get(poppedKey).media === document.pictureInPictureElement ? poppedKey : null;
}

/** The extra buttons in a video tile's corner. */
function streamTools(t) {
  const button = (cls, title, icon, run) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'vtile-tool ' + cls;
    b.title = title;
    b.setAttribute('aria-label', title);
    b.innerHTML = icon;
    b.onclick = (e) => { e.stopPropagation(); run(); };
    return b;
  };
  const out = [];
  if (t.kind === 'screen') out.push(button('tool-draw', 'Draw on this screen', PEN_ICON, () => toggleDrawing(t)));
  if (t.kind === 'screen' && t.id !== state.me.id && window.MediaRecorder) out.push(button('tool-clip', 'Keep clips of this stream', CLIP_ICON, () => (clips.has(t.key) ? saveClip(t) : startClips(t))));
  if (t.kind === 'camera' && t.id === state.me.id && canFlipCamera) out.push(button('tool-flip', 'Flip camera', FLIP_ICON, () => flipCamera()));
  out.push(button('tool-chat', 'Fireside chat over the video', CHAT_ICON, () => toggleStreamChat(t)));
  if (desktopPopout || document.pictureInPictureEnabled) out.push(button('tool-pip', 'Pop out, to keep watching while you chat', PIP_ICON, () => popOut(t)));
  return out;
}
function updateStreamTools(t) {
  t.tools.querySelector('.tool-draw')?.classList.toggle('on', drawingOn.has(t.key));
  t.tools.querySelector('.tool-flip')?.classList.toggle('hidden', !t.track);
  const clip = t.tools.querySelector('.tool-clip');
  if (clip) {
    const on = clips.has(t.key);
    clip.classList.toggle('on', on);
    clip.classList.toggle('hidden', !state.maxUploadBytes);
    clip.title = on ? `Save the last ${CLIP_SECONDS} seconds` : 'Keep clips of this stream';
  }
  t.tools.querySelector('.tool-chat')?.classList.toggle('on', t.el.contains($('#fire-chat')));
  const pip = t.tools.querySelector('.tool-pip');
  if (pip) {
    pip.classList.toggle('on', poppedOutKey() === t.key);
    pip.title = poppedOutKey() === t.key ? 'Put it back' : 'Pop out, to keep watching while you chat';
    pip.setAttribute('aria-label', pip.title);
  }
  showPoppedOut(t);
}

/** While a stream plays in its pop-out, its tile says so instead of playing it a second time. */
function showPoppedOut(t) {
  const out = !!t.track && poppedOutKey() === t.key && (!popWin || popWin.track === t.track);
  t.el.classList.toggle('popped', out);
  // The desktop window plays its own copy, so this one lets go of the video until it comes back.
  // Picture-in-picture moves this same video element, so it stays attached.
  const park = out && !!popWin;
  if (park && !t.parked) { t.track.detach(t.media); t.parked = true; }
  if (!park && t.parked) { if (t.track) t.track.attach(t.media); t.parked = false; }
  if (!out) return t.popped?.remove();
  if (!t.popped) {
    t.popped = document.createElement('div');
    t.popped.className = 'vtile-popped';
    t.popped.innerHTML = `${PIP_ICON}<p>Popped out</p><button type="button" class="btn">Put it back</button>`;
    t.popped.querySelector('button').onclick = (e) => { e.stopPropagation(); popOut(t); };
  }
  if (t.popped.parentNode !== t.el) t.el.append(t.popped);
}

// ---- pop out. In the desktop app a stream gets a window of its own, which goes behind other
// windows and resizes like any other, with a pin to keep it on top. In a browser it's the
// browser's picture-in-picture window, which always stays on top.

const desktopPopout = !!window.burrowDesktop?.popout;
let popWin = null; // the desktop pop-out: { win, key, track, video, info }

async function popOut(t) {
  if (desktopPopout) return popOutWindow(t);
  try {
    if (poppedOutKey() === t.key) return await document.exitPictureInPicture();
    if (t.media?.requestPictureInPicture) await t.media.requestPictureInPicture();
  } catch (err) {
    toast(`Couldn't pop it out: ${err.message}`);
  }
}

function popOutWindow(t) {
  const again = popWin?.key === t.key;
  closePopWindow();
  if (again || !t.track) return;
  // Sized to the video, about as wide as a small player.
  const ratio = t.media?.videoWidth ? t.media.videoWidth / t.media.videoHeight : 16 / 9;
  const width = 640, height = Math.round(Math.min(1.5, 1 / ratio) * width);
  const win = window.open('', 'peiskos-popout', `width=${width},height=${height}`);
  if (!win) return toast("Couldn't pop it out");
  const doc = win.document;
  doc.head.innerHTML = `<meta charset="utf-8"><style>
    html, body { margin: 0; height: 100%; background: #000; overflow: hidden; }
    video { width: 100%; height: 100%; object-fit: contain; display: block; }
    .pin { position: fixed; top: 10px; right: 10px; width: 34px; height: 34px; padding: 7px; border: 0; border-radius: 8px;
      background: rgb(0 0 0 / .55); color: #fff; cursor: pointer; opacity: 0; transition: opacity .15s; }
    body:hover .pin, .pin:focus-visible, .pin.on { opacity: 1; }
    .pin:hover { background: rgb(0 0 0 / .8); }
    .pin.on { background: #e8762c; }
    svg { width: 100%; height: 100%; fill: currentColor; }
    .stream-audio { position: fixed; right: 10px; bottom: 10px; display: flex; align-items: center; gap: 6px; padding: 3px 10px 3px 4px;
      border-radius: 999px; background: rgb(20 14 10 / .72); color: #fbf4ec; font: 700 12px system-ui, sans-serif; opacity: 0; transition: opacity .15s; }
    body:hover .stream-audio, .stream-audio.muted, .stream-audio:focus-within { opacity: 1; }
    .stream-audio button { display: grid; place-items: center; width: 24px; height: 24px; padding: 4px; border: 0; background: none; color: inherit; border-radius: 50%; cursor: pointer; }
    .stream-audio button:hover { background: rgb(255 255 255 / .14); }
    .stream-audio.muted button { color: #ff9a92; }
    .stream-audio input { width: 110px; accent-color: #fbf4ec; }
    .stream-audio span { min-width: 34px; text-align: right; }
  </style>`;
  doc.title = t.label.textContent || 'Peiskos'; // after the head, which would replace it
  const video = doc.createElement('video');
  video.autoplay = true;
  video.muted = true; // sound comes through the voice mix
  video.playsInline = true;
  video.srcObject = new MediaStream([t.track.mediaStreamTrack]);
  video.ondblclick = () => (doc.fullscreenElement ? doc.exitFullscreen() : video.requestFullscreen()).catch(() => {});
  const pin = doc.createElement('button');
  pin.type = 'button';
  pin.className = 'pin';
  pin.innerHTML = PIN_ICON;
  const setPinned = (on) => {
    pin.classList.toggle('on', on);
    pin.title = on ? 'Stop keeping on top' : 'Keep on top of other windows';
    pin.setAttribute('aria-label', pin.title);
    window.burrowDesktop.popout.setOnTop(on);
    try { localStorage.setItem('popoutOnTop', on ? '1' : ''); } catch {}
  };
  pin.onclick = () => setPinned(!pin.classList.contains('on'));
  doc.body.replaceChildren(video, pin);
  let pinned = false;
  try { pinned = !!localStorage.getItem('popoutOnTop'); } catch {}
  setPinned(pinned);
  win.addEventListener('keydown', (e) => { if (e.key === 'Escape' && !doc.fullscreenElement) win.close(); });
  win.addEventListener('pagehide', () => { if (popWin?.win === win) closePopWindow(); });

  // Tell the voice server the video is wanted (and how big) while this window is showing,
  // even with the app's own window minimized or back in the chat.
  const visible = () => !win.closed && doc.visibilityState === 'visible';
  const info = {
    element: video,
    get visible() { return visible(); },
    get pictureInPicture() { return visible(); },
    visibilityChangedAt: 0,
    width: () => video.clientWidth,
    height: () => video.clientHeight,
    onResize: () => info.handleResize?.(),
    onVisibility: () => { info.visibilityChangedAt = Date.now(); info.handleVisibilityChanged?.(); },
    observe() { win.addEventListener('resize', info.onResize); doc.addEventListener('visibilitychange', info.onVisibility); },
    stopObserving() { win.removeEventListener('resize', info.onResize); doc.removeEventListener('visibilitychange', info.onVisibility); },
  };
  t.track.observeElementInfo?.(info);
  popWin = { win, key: t.key, track: t.track, video, info, audio: null };
  poppedKey = t.key;
  checkPopWindow();
  renderStage();
}

function closePopWindow(render = true) {
  const p = popWin;
  if (!p) return;
  popWin = null;
  if (poppedKey === p.key) poppedKey = null;
  p.track.stopObservingElementInfo?.(p.info);
  p.video.srcObject = null;
  if (!p.win.closed) p.win.close();
  if (render && tiles.has(p.key)) renderStage();
}

/** Closes the pop-out once its stream has ended or changed, and keeps its volume control current. */
function checkPopWindow() {
  if (!popWin) return;
  const t = tiles.get(popWin.key);
  if (t?.track !== popWin.track) return closePopWindow(false);
  // A screen's own sound when it shares some, or the person's voice over their camera.
  const voice = t.kind === 'camera' && t.id !== state.me.id;
  const want = voice ? 'voice' : t.audio ? 'stream' : null;
  if ((popWin.audio?.kind ?? null) === want) return;
  popWin.audio?.remove();
  popWin.audio = want ? streamAudioControl(t.id, popWin.win.document.body, { doc: popWin.win.document, voice }) : null;
  if (popWin.audio) popWin.audio.kind = want;
}

// ---- the fireside chat over a stream, so you can read and write while it fills the screen

let chatHome = null; // where the fireside chat usually sits
function toggleStreamChat(t) {
  const chat = $('#fire-chat');
  if (t.el.contains(chat)) return restoreStreamChat(), renderStage();
  chatHome ??= { parent: chat.parentNode, next: chat.nextSibling };
  if (!t.el.classList.contains('focus') && fullTile() !== t.el) { focusKey = t.key; sideBySide = false; }
  chat.classList.add('overlay');
  t.el.append(chat);
  renderStage();
  renderFireside();
  $('#fire-chat-list').scrollTop = $('#fire-chat-list').scrollHeight;
  $('#fire-chat-input').focus();
}
function restoreStreamChat() {
  const chat = $('#fire-chat');
  if (!chat.classList.contains('overlay') || !chatHome) return;
  chat.classList.remove('overlay');
  chatHome.parent.insertBefore(chat, chatHome.next);
  for (const t of tiles.values()) { t.el.classList.remove('chatting'); updateStreamTools(t); }
  renderFireside();
}

// ---- messages sealed with the room key

const ROOM_TOPIC = 'burrow-room';
/** Keeps a room key the voice uses, so messages can be sealed with it too. */
function rememberRoomKey(vc, index, raw) {
  vc.raws ??= new Map();
  vc.aes ??= new Map();
  vc.raws.set(index, raw);
  vc.aes.delete(index);
}
async function roomAesKey(vc, index) {
  let key = vc.aes?.get(index);
  if (!key) {
    const raw = vc.raws?.get(index);
    if (!raw) return null;
    key = await crypto.subtle.importKey('raw', raw, 'AES-GCM', false, ['encrypt', 'decrypt']);
    vc.aes.set(index, key);
  }
  return key;
}
/** Sends something to everyone at the fire. False if it couldn't go (nobody else, or no key yet). */
async function sendRoomData(voice, message) {
  const vc = voice?.crypto, room = voice?.room;
  if (!vc || !room || vc.index < 0 || !room.remoteParticipants.size) return false;
  const index = vc.index;
  const key = await roomAesKey(vc, index);
  if (!key) return false;
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const sealed = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, new TextEncoder().encode(JSON.stringify(message))));
  const packet = new Uint8Array(13 + sealed.length);
  packet[0] = index;
  packet.set(iv, 1);
  packet.set(sealed, 13);
  try {
    await room.localParticipant.publishData(packet, { reliable: true, topic: ROOM_TOPIC });
    return true;
  } catch {
    return false;
  }
}
async function onRoomData(voice, payload, participant) {
  if (state.voice !== voice || !participant || payload.length < 14) return;
  const key = await roomAesKey(voice.crypto, payload[0]);
  if (!key) return;
  let msg;
  try {
    const opened = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: payload.slice(1, 13) }, key, payload.slice(13));
    msg = JSON.parse(new TextDecoder().decode(opened));
  } catch { return; }
  const from = pidOf(participant.identity);
  if (msg.t === 'watch' && Array.isArray(msg.ids)) {
    watchersOf(voice).set(from, new Set(msg.ids.map(Number)));
    renderStage();
  } else if (msg.t === 'thumb') {
    if (typeof msg.img === 'string' && msg.img.length < 20000 && SCREEN_THUMB_RE.test(msg.img)) thumbsOf(voice).set(from, msg.img);
    else thumbsOf(voice).delete(from);
    refreshPeek(from);
  } else if (msg.t === 'draw') onDrawData(from, msg);
}
/** A new room key: tell everyone (newcomers too) what we're watching and showing. */
function roomKeyReady(voice) {
  // The first key: talking can start, so the bar says you're in.
  if (state.voice === voice && voicePhase.is('securing') && voicePhase.to('connected')) renderVoiceBar();
  voice.watchSent = null;
  reportWatching();
  if (voice.thumbTimer) sendThumb(voice);
}
const watchersOf = (voice) => (voice.watching ??= new Map()); // who -> ids of the screens they're watching
// Anyone at the fire can send a thumbnail, so only a whole base64 JPEG gets in: a check on the start
// alone let the rest of the string carry HTML into the preview.
const SCREEN_THUMB_RE = /^data:image\/jpeg;base64,[A-Za-z0-9+/]+={0,2}$/;
const thumbsOf = (voice) => (voice.thumbs ??= new Map());     // who -> a small picture of their screen

// ---- who's watching

/** Tells the others whose screens we have open. */
async function reportWatching() {
  const voice = state.voice;
  if (!voice?.room) return;
  const ids = [...tiles.values()].filter((t) => t.kind === 'screen' && t.track && t.id !== state.me.id).map((t) => t.id).sort((a, b) => a - b);
  const key = ids.join(',');
  if (key === voice.watchSent) return;
  voice.watchSent = key;
  if (!(await sendRoomData(voice, { t: 'watch', ids })) && voice.watchSent === key) voice.watchSent = null;
}
/** Everyone watching someone's screen, ourselves included. */
function viewersOf(id) {
  const voice = state.voice;
  if (!voice) return [];
  const here = new Set([...(voice.room?.remoteParticipants.keys() ?? [])].map(pidOf));
  const ids = [...watchersOf(voice)].filter(([who, set]) => here.has(who) && set.has(id)).map(([who]) => who);
  if (id !== state.me.id && [...tiles.values()].some((t) => t.kind === 'screen' && t.id === id && t.track)) ids.push(state.me.id);
  return ids;
}
function renderViewers(t) {
  const ids = viewersOf(t.id);
  t.viewers.classList.toggle('hidden', !ids.length);
  t.viewers.innerHTML = `${EYE_ICON}<span>${ids.length}</span>`;
  t.viewers.title = `Watching: ${ids.map((id) => (id === state.me.id ? 'you' : nameOf(id))).join(', ')}`;
}

// ---- a preview of someone's screen, before you open it

const THUMB_MS = 15_000;
function startThumbs(voice) {
  stopThumbs(voice);
  voice.thumbTimer = setInterval(() => sendThumb(voice), THUMB_MS);
  setTimeout(() => sendThumb(voice), 1500);
}
function stopThumbs(voice) {
  if (!voice) return;
  clearInterval(voice.thumbTimer);
  voice.thumbTimer = null;
  voice.myThumb = null;
  if (voice.thumbVideo) voice.thumbVideo.srcObject = null;
  voice.thumbVideo = null;
}
async function sendThumb(voice) {
  const LK = window.LivekitClient;
  const track = voice.room?.localParticipant.getTrackPublication(LK.Track.Source.ScreenShare)?.track?.mediaStreamTrack;
  if (!track || state.voice !== voice) return;
  const video = (voice.thumbVideo ??= Object.assign(document.createElement('video'), { muted: true, playsInline: true }));
  if (video.srcObject?.getVideoTracks()[0] !== track) {
    video.srcObject = new MediaStream([track]);
    await video.play().catch(() => {});
    await new Promise((r) => setTimeout(r, 300));
  }
  if (!video.videoWidth) return;
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = Math.round((256 * video.videoHeight) / video.videoWidth);
  canvas.getContext('2d').drawImage(video, 0, 0, canvas.width, canvas.height);
  // Small enough for one message.
  for (const quality of [0.6, 0.45, 0.3]) {
    const img = canvas.toDataURL('image/jpeg', quality);
    if (img.length > 12_000) continue;
    voice.myThumb = img;
    refreshPeek(state.me.id);
    return sendRoomData(voice, { t: 'thumb', img });
  }
}
/** Shows the preview while the pointer is over something about someone's shared screen. */
function attachPeek(el, id) {
  el.addEventListener('mouseenter', () => showPeek(el, id));
  el.addEventListener('mouseleave', hidePeek);
  el.addEventListener('click', hidePeek);
}
function peekImage(id) {
  const voice = state.voice;
  return id === state.me.id ? voice?.myThumb : voice && thumbsOf(voice).get(id);
}
function showPeek(anchor, id) {
  hidePeek();
  if (!state.sharing.get(id)?.screen) return;
  const peek = document.createElement('div');
  peek.id = 'stream-peek';
  peek.className = 'stream-peek';
  peek.dataset.id = id;
  document.body.append(peek);
  fillPeek(peek, id);
  const r = boxOf(anchor);
  const w = 260;
  peek.style.left = `${Math.max(8, Math.min(pageWidth() - w - 8, r.left + r.width / 2 - w / 2))}px`;
  const above = r.top - peek.offsetHeight - 8;
  peek.style.top = `${above > 8 ? above : r.bottom + 8}px`;
}
function fillPeek(peek, id) {
  const img = peekImage(id);
  const name = id === state.me.id ? 'Your screen' : `${nameOf(id)}'s screen`;
  peek.innerHTML = (img ? '<img alt="" />' : '<div class="peek-wait">The preview shows up in a moment</div>')
    + `<span>${escapeHtml(name)}${viewersOf(id).length ? ` · ${viewersOf(id).length} watching` : ''}</span>`;
  if (img) peek.querySelector('img').src = img;
}
function refreshPeek(id) {
  const peek = $('#stream-peek');
  if (peek && Number(peek.dataset.id) === id) fillPeek(peek, id);
}
function hidePeek() { $('#stream-peek')?.remove(); }

// ---- drawing on a shared screen: everyone watching sees it, and the sharer too

const drawingOn = new Set(); // tiles you're drawing on
const strokes = new Map();   // whose screen -> its strokes [{ id, from, color, pts: [[x, y], ...], endedAt }]
const DRAW_FADE_MS = 3000;
const DRAW_COLORS = ['#ff5a4e', '#ffd23f', '#3ddc84', '#4fb3ff', '#c77dff', '#ff8fd0', '#ff9f43'];
const drawColor = (userId) => DRAW_COLORS[Math.abs(userId) % DRAW_COLORS.length];

function toggleDrawing(t) {
  if (drawingOn.has(t.key)) drawingOn.delete(t.key);
  else {
    drawingOn.add(t.key);
    if (!t.el.classList.contains('focus') && fullTile() !== t.el) { focusKey = t.key; sideBySide = false; }
    if (!store.get('drewBefore')) toast('Draw with your mouse or finger. It fades after a few seconds. Press the pen again to stop.');
    store.set('drewBefore', '1');
  }
  renderStage();
}
/** Where the picture sits inside a tile (the video keeps its shape, so there can be bars around it). */
function videoBox(t) {
  // The drawing layer covers the video, which on a phone stops short of the tile (the volume strip).
  const r = (t.draw?.clientHeight ? t.draw : t.el).getBoundingClientRect();
  const vw = t.media?.videoWidth, vh = t.media?.videoHeight;
  if (!vw || !vh) return { x: 0, y: 0, w: r.width, h: r.height, r };
  const scale = Math.min(r.width / vw, r.height / vh);
  const w = vw * scale, h = vh * scale;
  return { x: (r.width - w) / 2, y: (r.height - h) / 2, w, h, r };
}
function drawCanvas(t) {
  const canvas = document.createElement('canvas');
  canvas.className = 'vtile-draw';
  let stroke = null, timer = null;
  const at = (e) => {
    const b = videoBox(t);
    const clamp = (n) => Math.round(Math.min(1, Math.max(0, n)) * 10000) / 10000;
    return [clamp((e.clientX - b.r.left - b.x) / b.w), clamp((e.clientY - b.r.top - b.y) / b.h)];
  };
  const flush = (s) => {
    clearTimeout(timer);
    timer = null;
    const pts = s.pts.slice(s.sent);
    s.sent = s.pts.length;
    if (pts.length || s.endedAt) sendRoomData(state.voice, { t: 'draw', on: t.id, id: s.id, pts, done: !!s.endedAt });
    if (t.id === state.me.id) mirrorStrokes();
  };
  canvas.onpointerdown = (e) => {
    if (!drawingOn.has(t.key)) return;
    e.preventDefault();
    e.stopPropagation();
    canvas.setPointerCapture(e.pointerId);
    stroke = { id: `${state.me.id}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`, from: state.me.id, color: drawColor(state.me.id), pts: [at(e)], sent: 0, endedAt: null };
    addStroke(t.id, stroke);
    flush(stroke);
  };
  canvas.onpointermove = (e) => {
    if (!stroke) return;
    stroke.pts.push(at(e));
    if (stroke.pts.length > 4000) return end();
    paintStrokes(t);
    timer ??= setTimeout(() => stroke && flush(stroke), 50);
  };
  const end = () => {
    if (!stroke) return;
    stroke.endedAt = Date.now();
    flush(stroke);
    stroke = null;
    animateStrokes();
  };
  canvas.onpointerup = end;
  canvas.onpointercancel = end;
  canvas.onclick = (e) => { if (drawingOn.has(t.key)) e.stopPropagation(); };
  return canvas;
}
function addStroke(on, stroke) {
  const list = strokes.get(on) ?? [];
  list.push(stroke);
  if (list.length > 200) list.shift();
  strokes.set(on, list);
  animateStrokes();
}
function onDrawData(from, msg) {
  const on = Number(msg.on);
  if (!state.sharing.get(on)?.screen || typeof msg.id !== 'string' || !msg.id.startsWith(`${from}-`) || !Array.isArray(msg.pts)) return;
  let s = strokes.get(on)?.find((x) => x.id === msg.id);
  if (!s) addStroke(on, (s = { id: msg.id, from, color: drawColor(from), pts: [], endedAt: null }));
  for (const p of msg.pts.slice(0, 500)) {
    if (Array.isArray(p) && p.length === 2 && p.every((n) => typeof n === 'number' && n >= 0 && n <= 1) && s.pts.length < 4000) s.pts.push(p);
  }
  if (msg.done) s.endedAt = Date.now();
  animateStrokes();
  if (on === state.me.id) mirrorStrokes();
}
/** How visible a stroke still is: fully, then fading out over its last second. */
const strokeAlpha = (s, now) => (s.endedAt ? Math.max(0, Math.min(1, (s.endedAt + DRAW_FADE_MS - now) / 1000)) : 1);
function paintStrokes(t) {
  const canvas = t.draw;
  if (!canvas) return;
  const list = strokes.get(t.id) ?? [];
  const dpr = devicePixelRatio || 1;
  const w = Math.round(canvas.clientWidth * dpr), h = Math.round(canvas.clientHeight * dpr);
  if (canvas.width !== w || canvas.height !== h) Object.assign(canvas, { width: w, height: h });
  const ctx = canvas.getContext('2d');
  ctx.clearRect(0, 0, w, h);
  if (!list.length) return;
  const b = videoBox(t);
  const now = Date.now();
  ctx.lineCap = ctx.lineJoin = 'round';
  ctx.lineWidth = Math.max(3, b.w / 250) * dpr;
  for (const s of list) {
    if (!s.pts.length) continue;
    ctx.globalAlpha = strokeAlpha(s, now);
    ctx.strokeStyle = s.color;
    ctx.beginPath();
    s.pts.forEach(([x, y], i) => ctx[i ? 'lineTo' : 'moveTo']((b.x + x * b.w) * dpr, (b.y + y * b.h) * dpr));
    if (s.pts.length === 1) ctx.lineTo((b.x + s.pts[0][0] * b.w) * dpr + 0.1, (b.y + s.pts[0][1] * b.h) * dpr);
    ctx.stroke();
  }
  ctx.globalAlpha = 1;
}
let strokeFrame = 0;
/** Repaints while there are strokes, and drops the ones that have faded away. */
function animateStrokes() {
  if (strokeFrame) return;
  strokeFrame = requestAnimationFrame(() => {
    strokeFrame = 0;
    const now = Date.now();
    let any = false;
    for (const [on, list] of strokes) {
      const left = list.filter((s) => strokeAlpha(s, now) > 0);
      if (left.length !== list.length && on === state.me.id) mirrorStrokes();
      if (left.length) { strokes.set(on, left); any = true; } else strokes.delete(on);
    }
    for (const t of tiles.values()) if (t.draw) paintStrokes(t);
    if (any) animateStrokes();
  });
}
/** On the desktop app, strokes on your own shared screen also show on that screen itself. */
function mirrorStrokes() {
  const show = window.burrowDesktop?.drawOverlay;
  if (!show) return;
  const now = Date.now();
  show((strokes.get(state.me.id) ?? []).map((s) => ({ color: s.color, pts: s.pts, fadeIn: s.endedAt ? s.endedAt + DRAW_FADE_MS - now : null })));
}

// ---- clips: the last 30 seconds of someone's stream, recorded on your own device

const CLIP_SECONDS = 30;
const CLIP_STAGGER_MS = 15_000; // a new recording starts this often...
const CLIP_KEEP_MS = 45_000;    // ...and each is kept this long, so one always covers the last 30 seconds
const clips = new Map();        // tile key -> { stream, recorders: [{ rec, chunks, started }], timer }
function clipType() {
  return ['video/mp4;codecs=avc1.640028,mp4a.40.2', 'video/mp4', 'video/webm;codecs=vp9,opus', 'video/webm;codecs=vp8,opus', 'video/webm']
    .find((type) => MediaRecorder.isTypeSupported(type));
}
/** The most a clip may be, in bytes: what you can share in the burrow. */
const clipLimit = () => {
  const s = fireServer();
  return s && !isDm(s) && s.myUploadLimit != null ? s.myUploadLimit : state.maxUploadBytes;
};
function startClips(t, quiet = false) {
  const LK = window.LivekitClient;
  const type = clipType();
  if (!t.track || !type) return toast("This browser can't record clips.");
  if (!clipLimit()) return toast("Your roles can't share files here, so there's nowhere to post a clip.");
  const p = state.voice?.room?.remoteParticipants.get(identityOf(t.id));
  const sound = p?.getTrackPublication(LK.Track.Source.ScreenShareAudio)?.track?.mediaStreamTrack;
  const stream = new MediaStream([t.track.mediaStreamTrack, ...(sound ? [sound] : [])]);
  // A bit rate that keeps the longest clip under the upload limit.
  const bits = Math.round(Math.max(600_000, Math.min(5_000_000, (clipLimit() * 8 * 0.85) / (CLIP_KEEP_MS / 1000) - 128_000)));
  const c = { stream, recorders: [], type, timer: null };
  const begin = () => {
    const now = Date.now();
    for (const r of [...c.recorders]) if (now - r.started > CLIP_KEEP_MS) { dropRecorder(r); c.recorders.splice(c.recorders.indexOf(r), 1); }
    try {
      const rec = new MediaRecorder(stream, { mimeType: type, videoBitsPerSecond: bits, audioBitsPerSecond: 128_000 });
      const r = { rec, chunks: [], started: now };
      rec.ondataavailable = (e) => { if (e.data.size) r.chunks.push(e.data); };
      rec.start(1000);
      c.recorders.push(r);
    } catch (err) {
      console.warn('Clip recorder:', err);
    }
  };
  c.begin = begin;
  begin();
  c.timer = setInterval(begin, CLIP_STAGGER_MS);
  clips.set(t.key, c);
  if (!quiet) toast(`Keeping clips of ${nameOf(t.id)}'s stream${sound ? '' : ' (without its sound, since you have it turned off)'}. Press the clip button again to save the last ${CLIP_SECONDS} seconds.`);
  updateStreamTools(t);
}
function dropRecorder(r) {
  r.rec.ondataavailable = null;
  try { if (r.rec.state !== 'inactive') r.rec.stop(); } catch {}
  r.chunks = [];
}
function stopClips(key) {
  const c = clips.get(key);
  if (!c) return;
  clearInterval(c.timer);
  c.recorders.forEach(dropRecorder);
  clips.delete(key);
  const t = tiles.get(key);
  if (t) updateStreamTools(t);
}
async function saveClip(t) {
  const c = clips.get(t.key);
  if (!c?.recorders.length) return;
  const now = Date.now();
  // The shortest recording that's at least 30 seconds long, or the longest there is.
  const long = c.recorders.filter((r) => now - r.started >= CLIP_SECONDS * 1000 - 500);
  const r = long.length ? long[long.length - 1] : c.recorders[0];
  c.recorders.splice(c.recorders.indexOf(r), 1);
  if (!c.recorders.length) c.begin(); // keep one going for the next clip
  const blob = await new Promise((resolve) => {
    r.rec.onstop = () => resolve(new Blob(r.chunks, { type: c.type.split(';')[0] }));
    r.rec.requestData?.();
    r.rec.stop();
  });
  openClip(blob, t.id, Math.round((now - r.started) / 1000));
}
function openClip(blob, sharerId, seconds) {
  const s = fireServer();
  const rooms = s
    ? (isDm(s) ? s.channels : s.channels.filter((c) => c.kind === 'text' && !c.archived && c.canPost !== false))
    : [];
  const pick = rooms.find((c) => c.id === state.channelId) ?? rooms.find((c) => c.id === s?.liveChannelId) ?? rooms[0];
  const url = URL.createObjectURL(blob);
  const ext = blob.type.includes('mp4') ? 'mp4' : 'webm';
  const name = `${nameOf(sharerId)}-clip-${new Date().toISOString().slice(0, 16).replace(/[-:T]/g, '')}.${ext}`;
  const tooBig = blob.size > clipLimit();
  modal(`<h2>Your clip</h2>
    <video class="clip-preview" src="${url}" controls playsinline></video>
    <p class="muted small">The last ${seconds} seconds of ${escapeHtml(nameOf(sharerId))}'s stream, ${formatSize(blob.size)}.${tooBig ? ' That is more than you can share here, so you can only save it.' : ''}</p>
    ${rooms.length && !tooBig ? `<label>Post it in<select id="clip-room">${rooms.map((c) => `<option value="${c.id}" ${c === pick ? 'selected' : ''}>${isDm(s) ? escapeHtml(fireName(c)) : '#' + escapeHtml(c.name)}</option>`).join('')}</select></label>
    <label>Say something (optional)<input id="clip-text" maxlength="500" placeholder="Look at this!" /></label>` : ''}
    <div class="error" id="modal-error"></div>
    <div class="modal-row"><button class="btn secondary" id="clip-stop">Stop clipping</button><a class="btn secondary" id="clip-save" href="${url}" download="${escapeHtml(name)}">Download</a>${rooms.length && !tooBig ? '<button class="btn" id="clip-post">Post</button>' : ''}</div>`);
  const closing = onModalClose;
  onModalClose = () => { closing?.(); setTimeout(() => URL.revokeObjectURL(url), 60_000); };
  $('#clip-stop').onclick = () => { stopClips(`${sharerId}:screen`); closeModal(); };
  $('#clip-post')?.addEventListener('click', async (e) => {
    const b = e.currentTarget;
    const channelId = Number($('#clip-room').value);
    b.disabled = true;
    b.textContent = 'Posting…';
    try {
      const attachment = await uploadFile(channelId, { file: new File([blob], name, { type: blob.type }), progress: 0 });
      await api(`/api/channels/${channelId}/messages`, { method: 'POST', body: { content: $('#clip-text').value.trim(), attachmentIds: [attachment.id] } });
      closeModal();
      toast('Clip posted.');
    } catch (err) {
      b.disabled = false;
      b.textContent = 'Post';
      $('#modal-error').textContent = err.message;
    }
  });
}

// ---- going live: a post in the burrow's go-live room while you share your screen

function renderLiveCard(m) {
  const card = document.createElement('div');
  const live = m.live;
  card.className = 'live-card' + (live.endedAt ? ' over' : '');
  const where = roomById(live.voiceChannelId)?.c;
  const place = where ? where.name : 'a fire';
  const minutes = live.endedAt ? Math.max(1, Math.round((live.endedAt - m.createdAt) / 60000)) : 0;
  card.innerHTML = `<span class="live-badge">${live.endedAt ? 'ENDED' : 'LIVE'}</span><span class="live-text"></span>`;
  card.querySelector('.live-text').textContent = live.endedAt
    ? `${authorName(m)} was live at ${place} for ${minutes} minute${minutes === 1 ? '' : 's'}`
    : `${authorName(m)} is sharing their screen at ${place}`;
  if (!live.endedAt && where && m.authorId !== state.me.id) {
    const here = state.voice?.channelId === where.id;
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'btn';
    b.textContent = here ? 'Watch' : 'Join and watch';
    b.onclick = () => {
      if (here) return goToVoice(), openVideo(`${m.authorId}:screen`);
      state.watchOnJoin = m.authorId;
      joinVoice(where.id);
    };
    card.append(b);
  }
  return card;
}

// ---- sharing a browser tab from the web app, with its sound

function chooseShare() {
  const lp = state.voice?.room?.localParticipant;
  if (!lp) return;
  if (lp.isScreenShareEnabled || window.burrowDesktop) return toggleScreen();
  modal(`<h2>Share</h2>
    <div class="share-choices">
      <button class="share-choice" id="share-tab">${TAB_ICON}<b>A browser tab</b><span>With its sound. Pick the tab, and leave "Also share tab audio" on.</span></button>
      <button class="share-choice" id="share-screen">${SCREEN_ICON}<b>Your screen or a window</b><span>Games and programs. Their sound is shared on Windows in Chrome or Edge, when you tick "Also share system audio".</span></button>
    </div>
    <label>Quality<select id="share-mode">
      <option value="smooth" ${shareMode === 'smooth' ? 'selected' : ''}>Smooth (games and video, 60 fps)</option>
      <option value="sharp" ${shareMode === 'sharp' ? 'selected' : ''}>Sharp (text and code)</option></select></label>
    <div class="modal-row"><button class="btn secondary" data-close>Cancel</button></div>`);
  const go = (surface) => {
    shareMode = $('#share-mode').value;
    store.set('shareMode', shareMode);
    closeModal();
    toggleScreen(surface);
  };
  $('#share-tab').onclick = () => go('browser');
  $('#share-screen').onclick = () => go('monitor');
}

// ---------------------------------------------------------------- the Campfire
//
// Everyone in the voice room sits in a circle around the fire: who's talking, muted or
// deafened, their camera if it's on, and a way to watch anyone sharing their screen.
// Next to it is the fireside chat, which only the people at the fire see.

const seats = new Map(); // user id -> { el, face, track }

function clearSeats() {
  for (const seat of seats.values()) if (seat.track && seat.face) seat.track.detach(seat.face);
  seats.clear();
  $('#fire-ring').querySelectorAll('.seat, .fire-event').forEach((el) => el.remove());
  renderNearbyAtFire(null);
}

/**
 * Lays the circle out in the space it has. The fire sits on the ground with everyone on an oval around
 * it, seen from a little above: the far seats are smaller and behind the fire, the near ones bigger and
 * in front. Nobody sits straight behind the fire: seats start half a step round from the top, so six make
 * two at the back, one each side and two at the front. The oval leaves room under the front seats for
 * their names and any "Watch screen" button. Returns a function that puts a seat at its place.
 */
const SEAT_BACK = 0.78, SEAT_FRONT = 1.08; // how big the farthest and nearest seats are drawn
function sizeRing(ring, total, anyoneSharing) {
  const phone = matchMedia('(max-width: 760px)').matches;
  const W = ring.clientWidth, H = ring.clientHeight;
  const backdrop = ring.parentElement.dataset.backdrop || '';
  // A phone on its side: wide but very short, so the circle is stretched to the height there is.
  const short = matchMedia('(max-height: 500px) and (pointer: coarse)').matches;
  const face = Math.round(Math.min(short ? 52 : phone ? 60 : 84, Math.max(40, H * (short ? 0.18 : phone ? 0.1 : 0.13))) * (total > 8 ? 0.72 : 1));
  // There the watch button sits beside the face (style.css), so it takes no height.
  const below = short ? Math.round(face * 0.42) + 22
    : (phone ? 50 : Math.round(face * 0.42) + 54) + (anyoneSharing ? 38 : 0); // name, status and the watch button
  const labelW = phone ? 120 : 170;
  const angle = (i) => seatAngle(i, total);
  const sines = Array.from({ length: total }, (_, i) => Math.sin(angle(i)));
  const down = Math.max(...sines); // how far in front of the fire the nearest seats are
  // A bigger circle spreads out wider and deeper, so neighbours' names don't run into each other.
  const more = total > 8 ? 2 : total > 6 ? 1 : 0;
  const rx = Math.max(60, Math.min(W * ((phone ? 0.34 : 0.37) + more * 0.03), (W - labelW * SEAT_FRONT) / 2));
  // On a short screen the far seats' names reach the top and the near seats' the bottom.
  const up = -Math.min(...sines);
  const head = (face / 2 + 26) * SEAT_BACK + 6, foot = (face / 2 + below) * SEAT_FRONT + 4;
  const ry = Math.max(30, short ? (H - head - foot) / (up + down) : H * (0.16 + more * 0.025));
  // Where the fire stands: two thirds of the way down, or higher when the front seats' labels need the room.
  const g = short ? head + up * ry
    : Math.max(ry + face, Math.min(H * (phone ? 0.7 : 0.68), H - down * ry - (face / 2 + below) * SEAT_FRONT - 4));
  const fire = Math.min(W * (phone ? 0.68 : 0.55), H * (phone ? 0.42 : 0.62));
  ring.style.setProperty('--face', `${face}px`);
  ring.style.setProperty('--fire', `${fire}px`);
  // The flame's picture is drawn so its foot is this far above its middle.
  ring.style.setProperty('--cy', `${g - fire * (phone ? 0.144 : 0.12)}px`);
  ring.classList.toggle('crowded', total > 8);
  ring.classList.toggle('at-table', backdrop === 'lounge');
  ring.classList.toggle('under-sea', backdrop === 'ocean');
  fireGroundLayout(ring, { W, H, g, rx, ry, fire, phone, total, backdrop });
  return (el, i) => {
    el.dataset.i = i;
    el.dataset.row = sines[i] < -0.05 ? 'back' : 'front';
    el.dataset.side = Math.cos(angle(i)) > 0 ? 'right' : 'left';
    el.style.left = `${W / 2 + rx * Math.cos(angle(i))}px`;
    el.style.top = `${g + ry * sines[i]}px`;
    el.style.setProperty('--s', (SEAT_BACK + ((SEAT_FRONT - SEAT_BACK) * (sines[i] + 1)) / 2).toFixed(3));
  };
}
/** At the card table the far side's names go above their faces; each seat is moved so its face stays on its spot. */
function anchorSeats(ring) {
  ring.querySelectorAll('.seat').forEach((el) => {
    const face = el.querySelector('.seat-face-wrap, .seat-face');
    el.style.setProperty('--above', `${face ? face.offsetTop : 0}px`);
  });
}

/** How far the sky reaches above and below the circle, to fill the fire, and how much of that the buttons take. */
function fitFireScene() {
  const main = $('.fire-main'), wrap = $('.fire-ring-wrap'), controls = main.querySelector('.fire-controls');
  if (!wrap.clientHeight) return;
  const all = boxOf(main), circle = boxOf(wrap);
  wrap.style.setProperty('--head', `${Math.max(0, Math.round(circle.top - all.top))}px`);
  wrap.style.setProperty('--foot', `${Math.max(0, Math.round(all.bottom - circle.bottom))}px`);
  wrap.style.setProperty('--bar', `${controls?.offsetHeight ?? 0}px`);
  backdropFit();
}
{
  // The top bar, a panel or the phone's tray changing height takes it from the circle, so these two are enough.
  const around = new ResizeObserver(fitFireScene);
  around.observe($('.fire-ring-wrap'));
  around.observe($('.fire-controls'));
}

// The window or the chat beside the fire changed size: the circle is sized again and everyone moves with it.
new ResizeObserver(() => {
  const ring = $('#fire-ring');
  const all = ring.querySelectorAll('.seat');
  if (!all.length) return;
  const place = sizeRing(ring, all.length, !!ring.querySelector('.seat-watch'));
  all.forEach((el) => place(el, Number(el.dataset.i)));
  anchorSeats(ring);
  fireEventPlace(ring);
}).observe($('.fire-ring-wrap'));

function renderFire() {
  const voice = state.voice;
  const status = voiceWaitText();
  if (!voice || !state.stageOpen || state.stageShow !== 'fire') return clearSeats();
  renderFishingPanel();
  const LK = window.LivekitClient;
  const room = voice.room;
  const ch = [...state.servers.values()].flatMap((s) => s.channels).find((c) => c.id === voice.channelId);
  const { ids, total } = fireSeats(ch, state.me.id);
  const s = [...state.servers.values()].find((x) => x.channels.includes(ch));
  decorateFire(s);
  $('#stage-title').textContent = ch && s && !isDm(s) ? `${s.name}'s ${ch.name}` : ch ? fireName(ch) : 'Campfire';
  const streamer = ids.find((id) => id !== state.me.id && state.sharing.get(id)?.screen);
  $('#fire-count').textContent = (typeof status === 'string' ? status : !room ? 'Connecting…' : `${ids.length} gathered`)
    + (streamer ? ` · ${nameOf(streamer)} is sharing` : '')
    + (room && spatialHere() ? ' · Spatial sound' : '');

  // Seats are spread evenly around the fire, starting at the top (see fireSeats).
  const ring = $('#fire-ring');
  const place = sizeRing(ring, total, ids.some((id) => state.sharing.get(id)?.screen));
  for (const [id, seat] of seats) {
    if (ids.includes(id)) continue;
    if (seat.track && seat.face) seat.track.detach(seat.face);
    seat.el.remove();
    seats.delete(id);
  }
  ids.forEach((id, i) => {
    const me = id === state.me.id;
    const name = nameOf(id, me ? state.me.displayName || state.me.username : '?');
    let seat = seats.get(id);
    if (!seat) {
      const el = document.createElement('div');
      el.innerHTML = '<span class="seat-face-wrap"></span><span class="seat-name"></span><span class="seat-status"></span>';
      seat = { el, face: null, track: null };
      seats.set(id, seat);
      ring.append(el);
    }
    place(seat.el, i);
    const participant = !room ? null : me ? room.localParticipant : room.remoteParticipants.get(identityOf(id));
    const camPub = participant && LK ? participant.getTrackPublication(LK.Track.Source.Camera) : null;
    const camTrack = camPub && !camPub.isMuted ? camPub.track ?? null : null;
    const sharing = state.sharing.get(id);
    const deafened = ch?.voiceDeafened?.includes(id);
    const modMuted = ch?.voiceServerMuted?.includes(id);
    const muted = modMuted || state.mutedInVoice.has(id) || ch?.voiceMuted?.includes(id);
    const speaking = state.speaking.has(id) && !muted;

    // The face: their camera if it's on, else their picture. Clicking someone else changes how loud they are.
    if (seat.track !== camTrack || !seat.face) {
      if (seat.track && seat.face) seat.track.detach(seat.face);
      const wrap = seat.el.querySelector('.seat-face-wrap');
      wrap.replaceChildren();
      const button = document.createElement(me && !camTrack ? 'span' : 'button');
      button.className = 'seat-face';
      if (camTrack) {
        const video = camTrack.attach();
        video.muted = true;
        button.append(video);
        button.classList.add('video');
        button.onclick = (e) => { e.stopPropagation(); openVideo(`${id}:camera`); };
        button.title = me ? 'See your camera bigger' : `See ${name}'s camera bigger`;
      } else {
        const av = document.createElement('span');
        av.className = 'avatar';
        setAvatar(av, name, avatarOf(id), id);
        button.append(av);
        if (!me) {
          button.onclick = (e) => { e.stopPropagation(); openVolume(button, id, name, fireServer(), roomById(state.voice?.channelId)?.c); };
          button.title = `${name}'s volume`;
        }
      }
      wrap.append(button);
      seat.face = camTrack ? button.firstChild : null;
      seat.track = camTrack;
      if (!camTrack) seat.face = button;
    }
    const wrap = seat.el.querySelector('.seat-face-wrap');
    decorateSeat(wrap, id);
    tapeSeatMark(wrap, id);
    ifCasino(() => tourSeatMark(wrap, id));
    fireSeatArt(wrap, seatKindOf(id, i));
    wrap.querySelector('.seat-live')?.remove();
    if (sharing?.screen) wrap.insertAdjacentHTML('beforeend', '<span class="seat-live">LIVE</span>');
    seat.el.className = 'seat' + (me ? ' me' : '') + (speaking ? ' speaking' : '') + (camTrack ? ' has-video' : '');
    seat.el.querySelector('.seat-name').textContent = me ? `${name} (you)` : name;
    // Someone from another server's group: which one, under their name.
    const from = visitorTag(id);
    if (from) seat.el.querySelector('.seat-name').append(' ', from);
    const v = me ? 1 : volumeFor(id);
    const statusText = modMuted ? 'Mod muted' : deafened ? 'Deafened' : muted ? 'Muted' : speaking ? 'Talking' : camTrack ? 'Camera on' : v !== 1 ? `${Math.round(v * 100)}% volume` : isFishing(id) ? 'Fishing' : '';
    const statusEl = seat.el.querySelector('.seat-status');
    statusEl.textContent = statusText;
    // The pill has to stay on one line under a narrow seat, so the long wording is its tooltip.
    statusEl.title = modMuted ? 'Muted by a moderator' : '';
    // Muted or deafened gets the sidebar's icon on a red pill, so it's seen over any backdrop.
    const hushed = modMuted ? SERVER_MUTED_ICON : deafened ? DEAFENED_ICON : muted ? MUTED_ICON : '';
    if (hushed) {
      statusEl.insertAdjacentHTML('afterbegin', hushed);
      // The words beside it already say so; a screen reader shouldn't hear it twice.
      statusEl.firstElementChild.setAttribute('aria-hidden', 'true');
    }
    statusEl.className = 'seat-status' + (speaking ? ' talking' : '') + (hushed ? ' hushed' : '');
    // A phone or a crowded circle has no room for a pill under each seat, so there the icon sits on
    // the face (style.css shows one or the other).
    wrap.querySelector('.seat-hush')?.remove();
    if (hushed) wrap.insertAdjacentHTML('beforeend', `<span class="seat-hush" aria-hidden="true">${hushed}</span>`);
    let watch = seat.el.querySelector('.seat-watch');
    if (sharing?.screen && !watch) {
      watch = document.createElement('button');
      watch.className = 'seat-watch';
      watch.innerHTML = `${SCREEN_ICON}<span></span>`;
      watch.onclick = (e) => { e.stopPropagation(); openVideo(`${id}:screen`); };
      attachPeek(watch, id);
      seat.el.append(watch);
    } else if (!sharing?.screen && watch) watch.remove();
    const watchers = sharing?.screen ? viewersOf(id).length : 0;
    // A phone has little room round a seat, so the button says less there.
    const short = matchMedia('(max-width: 760px), (max-height: 500px) and (pointer: coarse)').matches;
    if (watch) watch.lastChild.textContent = (me ? (short ? 'Yours' : 'Your screen') : (short ? 'Watch' : 'Watch screen'))
      + (watchers ? (short ? ` · ${watchers}` : ` · ${watchers} watching`) : '');
  });

  // Open seats fill the rest of a small circle.
  ring.querySelectorAll('.seat.open').forEach((el) => el.remove());
  for (let i = ids.length; i < total; i++) {
    const el = document.createElement('div');
    el.className = 'seat open';
    el.innerHTML = '<span class="seat-face"></span><span class="seat-status">Open seat</span>';
    place(el, i);
    fireSeatArt(el.querySelector('.seat-face'), fireDefaultSeat(i));
    ring.append(el);
  }
  anchorSeats(ring);
  fireEventScene(ring, s, ch, ids);
  ifCasino(() => fireChampion(ch));
  preloadCasino(); // one tap away from here
  capsuleScene(ring, s, ch);
  giftScene(s, ch);
  holidayFireTree(ring);
  leagueBannerScene(ring, s);
  renderNearbyAtFire(ch);
}

// The fireside chat is in view: docked beside the fire on a wide screen, or opened over it.
const fireChatDocked = () => matchMedia('(min-width: 1100px)').matches;
let firesideHidden = store.get('firesideHidden') === '1';
const firesideVisible = () => !document.hidden && (($('#fire-chat').classList.contains('overlay') && state.stageOpen && state.stageShow === 'video')
  || (state.stageOpen && state.stageShow === 'fire' && (fireChatDocked() ? !firesideHidden : state.firesideOpen)));

function renderFireside({ added } = {}) {
  const space = $('#stage .fire-space');
  space.classList.toggle('chat-hidden', firesideHidden);
  space.classList.toggle('chat-open', state.firesideOpen);
  if (firesideVisible()) state.fireside.unread = 0;
  const { messages, unread } = state.fireside;
  for (const id of ['#fire-chat-badge', '#fire-chat-bar-badge']) {
    $(id).textContent = unread > 9 ? '9+' : unread;
    $(id).classList.toggle('hidden', !unread);
  }
  $('#campfire-chip').classList.toggle('unread', unread > 0);
  const last = messages.at(-1);
  $('#fire-chat-last').textContent = last ? (last.note ? last.content : `${last.author}: ${last.content}`) : 'Only people at the fire see it';

  const list = $('#fire-chat-list');
  const stick = list.scrollHeight - list.scrollTop - list.clientHeight < 60 || added?.userId === state.me?.id;
  const line = (m, prev) => {
    const el = document.createElement('div');
    // Your app's own note: someone started or stopped listening from nearby (listen-nearby.js).
    if (m.note) {
      el.className = 'fire-msg fire-heard';
      el.innerHTML = EAR_ICON;
      el.append(m.content);
      return el;
    }
    el.className = 'fire-msg' + (m.userId === state.me?.id ? ' mine' : '');
    // Messages from the same person close together share one name.
    if (!prev || prev.note || prev.userId !== m.userId || m.createdAt - prev.createdAt > 5 * 60_000) {
      const who = document.createElement('b');
      who.textContent = nameOf(m.userId, m.author);
      const srv = fireServer();
      const color = srv && roleColor(srv, m.userId);
      if (color) { who.classList.add('named'); who.style.setProperty('--name', color); }
      el.append(who);
    } else el.classList.add('more');
    const text = document.createElement('div');
    text.textContent = m.content;
    el.append(text);
    el.title = new Date(m.createdAt).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
    return el;
  };
  if (added && list.querySelectorAll('.fire-msg').length === messages.length - 1) {
    list.append(line(added, messages.at(-2)));
  } else {
    list.replaceChildren(list.firstElementChild, ...messages.map((m, i) => line(m, messages[i - 1])));
  }
  if (stick) list.scrollTop = list.scrollHeight;
}

/** The burrow whose fire you're at. */
const fireServer = () => [...state.servers.values()].find((s) => s.channels.some((c) => c.id === state.voice?.channelId));

$('#fire-chat-form').onsubmit = (e) => {
  e.preventDefault();
  const content = $('#fire-chat-input').value.trim();
  if (!content || state.ws?.readyState !== WebSocket.OPEN || !state.voice) return;
  state.ws.send(JSON.stringify({ type: 'fireside_send', content }));
  $('#fire-chat-input').value = '';
};
const showFireside = (show) => {
  if (fireChatDocked()) {
    firesideHidden = !show;
    store.set('firesideHidden', show ? null : '1');
  } else state.firesideOpen = show;
  renderFireside();
  if (show) $('#fire-chat-input').focus();
};
$('#fire-chat-open').onclick = () => showFireside(true);
$('#fire-chat-bar').onclick = () => showFireside(true);
$('#fire-chat-close').onclick = () => ($('#fire-chat').classList.contains('overlay') ? restoreStreamChat() : showFireside(false));
document.addEventListener('visibilitychange', () => { if (state.voice) renderFireside(); });

// How loud someone's shared screen is, for you only: 0% (muted) to 200%. Kept on this device.
// Streams start muted until you turn them up; whatever you pick for someone is remembered.
const streamVolumes = (() => { try { return JSON.parse(store.get('streamVolumes')) ?? {}; } catch { return {}; } })();
const streamVolumeFor = (userId) => streamVolumes[userId] ?? 0;
// A stream's sound only plays while you're watching it (the video grid, or it popped out), where
// its volume control is. Back at the fire it goes quiet, so nobody hears a stream they can't see.
const watchingStream = (userId) => (state.stageOpen && state.stageShow === 'video') || poppedOutKey() === `${userId}:screen`;
const streamHeardFor = (userId) => (watchingStream(userId) ? streamVolumeFor(userId) : 0);
let streamsWatched = '';
/** Turns streams' sound on or off when you start or stop watching them. */
function syncStreamSound() {
  const room = state.voice?.room;
  if (!room) { streamsWatched = ''; return; }
  const watched = [...room.remoteParticipants.values()].map((p) => pidOf(p.identity)).filter(watchingStream).join();
  if (watched === streamsWatched) return;
  streamsWatched = watched;
  for (const p of room.remoteParticipants.values()) applyVolume(p, window.LivekitClient.Track.Source.ScreenShareAudio, streamHeardFor(pidOf(p.identity)));
}

function setStreamVolume(userId, value) {
  if (value === 0) delete streamVolumes[userId];
  else streamVolumes[userId] = value;
  store.set('streamVolumes', JSON.stringify(streamVolumes));
  const p = state.voice?.room?.remoteParticipants.get(identityOf(userId));
  if (p) applyVolume(p, window.LivekitClient.Track.Source.ScreenShareAudio, streamHeardFor(userId));
}

/**
 * Sets how loud one of someone's sounds is. LiveKit forgets a volume of 0 whenever it rebuilds its
 * audio, so silence means not receiving that sound at all, which also saves the download.
 */
function applyVolume(participant, source, value) {
  value = heard(value);
  const pub = participant.getTrackPublication(source);
  if (value === 0) return pub?.setSubscribed(false);
  if (pub && !pub.isSubscribed) pub.setSubscribed(true); // the volume is set again when it arrives
  participant.setVolume(value, source);
}

/** How loud a sound plays: your setting for that person, times everyone's volume. Nothing while deafened. */
const heard = (value) => (state.voice?.deafened ? 0 : value * voicePrefs.outputVolume);

function applyAllVolumes() {
  const LK = window.LivekitClient;
  for (const p of state.voice?.room?.remoteParticipants.values() ?? []) {
    const id = pidOf(p.identity);
    applyVolume(p, LK.Track.Source.Microphone, volumeFor(id));
    applyVolume(p, LK.Track.Source.ScreenShareAudio, streamHeardFor(id));
  }
}

const SPEAKER_ON = '<svg viewBox="0 0 24 24"><path d="M4 9h4l5-4v14l-5-4H4V9Zm12.5 3a4.5 4.5 0 0 0-2.5-4v8a4.5 4.5 0 0 0 2.5-4Zm-2.5-8.8v2.1a7 7 0 0 1 0 13.4v2.1a9 9 0 0 0 0-17.6Z"/></svg>';
const SPEAKER_OFF = '<svg viewBox="0 0 24 24"><path d="M4 9h4l5-4v14l-5-4H4V9Zm12.6 3 2.7-2.7-1.4-1.4-2.7 2.7-2.7-2.7-1.4 1.4 2.7 2.7-2.7 2.7 1.4 1.4 2.7-2.7 2.7 2.7 1.4-1.4-2.7-2.7Z"/></svg>';

/** The mute button and slider on a shared screen that has sound. */
/**
 * A mute button and slider for someone's shared sound, in the corner of their tile (or of a
 * popped-out window, whose document is `doc`). `voice` makes it their voice instead.
 */
function streamAudioControl(userId, tile, { doc = document, voice = false } = {}) {
  const get = voice ? volumeFor : streamVolumeFor;
  const set = voice ? setVolume : setStreamVolume;
  const what = voice ? 'their voice' : 'the stream';
  const box = doc.createElement('div');
  box.className = 'stream-audio';
  box.innerHTML = `<button type="button"></button><input type="range" min="0" max="200" step="5" aria-label="${voice ? 'Voice volume' : 'Stream volume'}" /><span></span>`;
  const [button, slider, readout] = box.children;
  let before = 1; // what unmuting goes back to
  const show = () => {
    const v = get(userId);
    slider.value = Math.round(v * 100);
    readout.textContent = `${Math.round(v * 100)}%`;
    button.innerHTML = v === 0 ? SPEAKER_OFF : SPEAKER_ON;
    button.title = v === 0 ? `Unmute ${what}` : `Mute ${what}`;
    box.classList.toggle('muted', v === 0);
  };
  const change = (v) => { set(userId, v); for (const c of volumeControls()) c.show(); };
  box.onclick = (e) => e.stopPropagation(); // don't enlarge or shrink the tile
  box.ondblclick = (e) => e.stopPropagation();
  button.onclick = () => {
    const v = get(userId);
    if (v > 0) before = v;
    change(v > 0 ? 0 : before || 1);
  };
  slider.oninput = () => change(Number(slider.value) / 100);
  box.show = show;
  show();
  tile.append(box);
  return box;
}
/** Every volume control showing, so changing one updates the others. */
const volumeControls = () => [...[...tiles.values()].map((t) => t.audio), popWin?.audio].filter(Boolean);

// The desktop app can't show the browser's screen picker, so it asks us to show one.
window.burrowDesktop?.onPickScreen((sources) => {
  // Nothing to pick from: the computer wouldn't let Peiskos look at the screen.
  if (!sources.length) {
    return notice(window.burrowDesktop.platform === 'darwin'
      ? "Peiskos can't see your screen. Allow it in System Settings › Privacy & Security › Screen & System Audio Recording, then restart Peiskos."
      : "Peiskos can't see your screen. Check your system's screen recording settings, then try again.");
  }
  let picked = false;
  modal(`<h2>Share your screen</h2>
    <p class="muted small">Pick a whole screen or one window.${window.burrowDesktop.appAudio ? ' A window shares only its own sound.' : ''}</p>
    <div class="kind-choice">
      <label title="60 frames a second. Best for games and video."><input type="radio" name="share-mode" value="smooth" ${shareMode === 'smooth' ? 'checked' : ''} /> Smooth motion</label>
      <label title="Keeps text crisp. Best for documents and code."><input type="radio" name="share-mode" value="sharp" ${shareMode === 'sharp' ? 'checked' : ''} /> Sharp text</label>
    </div>
    <div class="screen-picker"></div>
    <div class="modal-row"><button class="btn secondary" data-close>Cancel</button></div>`);
  // Remembered for next time too.
  for (const r of document.querySelectorAll('#modal-card [name="share-mode"]')) r.onchange = () => { shareMode = r.value; store.set('shareMode', r.value); };
  const grid = $('#modal-card .screen-picker');
  for (const src of sources) {
    const b = document.createElement('button');
    b.type = 'button';
    const img = document.createElement('img');
    img.src = src.thumbnail;
    img.alt = '';
    const label = document.createElement('span');
    label.textContent = src.name;
    b.append(img, label);
    b.onclick = () => { picked = true; window.burrowDesktop.pickedScreen(src.id); closeModal(); };
    grid.append(b);
  }
  onModalClose = () => { if (!picked) window.burrowDesktop.pickedScreen(null); };
});

// ---------------------------------------------------------------- end-to-end encrypted voice
//
// Audio is encrypted on your device and only decrypted by the others in the room, so the
// voice server (and anyone who gets into it) only ever handles scrambled audio.
//
// Each person makes a fresh key pair when they join and announces the public half. Whoever has
// been in the room longest makes the room key and sends it to each person, sealed with a key only
// the two of them can work out (ECDH P-256, then AES-GCM). They make a new room key whenever
// someone joins or leaves, so newcomers can't decode what came before and leavers can't decode
// what comes after. The server passes these messages along but can't open them.
//
// The key keeper only hands keys to people still in the burrow, so someone who's removed can't
// decode anything new even if they stay connected to the voice server.

// Someone listening from nearby on the hearth's map (listen-nearby.js) is in the room as
// `listen-<id>`. They never keep the key, and only get it once Peiskos lists them as listening to
// this fire, so everyone who can see the fire sees them before they can hear anything.

const E2EE_TOPIC = 'burrow-e2ee';
/** A LiveKit identity of someone listening from nearby. */
const isListenIdentity = (identity) => /^listen-\d{1,15}$/.test(identity);
/** Whether a listener is on this fire's list of people listening, and so may have its key. */
const listenKeyOk = (voice, identity) => !!roomById(voice.channelId)?.c?.voiceListeners?.includes(Number(identity.slice(7)));
/** The call you're in, or the fire you're listening to from nearby: the rooms whose keys are being kept. */
const voiceLive = (voice) => !!voice && (voice === state.voice || voice === state.nearby || voice === state.mapCall);
const KEYRING_SIZE = 16; // LiveKit keeps this many room keys, so audio sealed with the last one still plays
const toB64 = (buf) => btoa(String.fromCharCode(...new Uint8Array(buf)));
const fromB64 = (text) => Uint8Array.from(atob(text), (c) => c.charCodeAt(0));

// Room keys go to the worker as raw bytes and become keys there: the iPhone app can't hand a
// finished key to a worker ("The object can not be cloned"). Messages keep their order while a
// key is being made.
const WORKER_KEY_IMPORT = `;(() => {
  const handle = self.onmessage;
  let chain = null;
  self.onmessage = (e) => {
    const raw = e.data?.kind === 'setKey' ? e.data.data?.key?.raw : undefined;
    if (!chain && !raw) return handle(e);
    const mine = (chain ?? Promise.resolve()).then(async () => {
      if (raw) {
        const key = await crypto.subtle.importKey('raw', raw, 'HKDF', false, ['deriveBits', 'deriveKey']);
        e = { data: { ...e.data, data: { ...e.data.data, key } } };
      }
      handle(e);
    }).catch((err) => console.error('voice key', err));
    chain = mine.then(() => { if (chain === mine) chain = null; });
  };
})();`;

// Started from a Blob, since browsers won't start workers from local files (the desktop app).
let workerSourceLoading = null;
async function e2eeWorker() {
  workerSourceLoading ??= new Promise((resolve, reject) => {
    const tag = document.createElement('script');
    tag.src = 'vendor/livekit-client.e2ee.worker.source.js';
    tag.onload = () => resolve(URL.createObjectURL(new Blob([window.LivekitE2EEWorkerSource, WORKER_KEY_IMPORT], { type: 'text/javascript' })));
    tag.onerror = () => { workerSourceLoading = null; reject(new Error("Couldn't load voice encryption.")); };
    document.head.append(tag);
  });
  return new Worker(await workerSourceLoading);
}

async function createVoiceCrypto(LK) {
  class RoomKeys extends LK.BaseKeyProvider {
    constructor() { super({ sharedKey: true, ratchetWindowSize: 0, failureTolerance: -1, keyringSize: KEYRING_SIZE }); }
    use(raw, index) { this.onSetEncryptionKey({ raw }, undefined, index); } // made into a key in the worker
  }
  const pair = await crypto.subtle.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, false, ['deriveKey']);
  return {
    pair,
    pub: toB64(await crypto.subtle.exportKey('raw', pair.publicKey)),
    pubs: new Map(), // identity -> their public key, for everyone else in the room
    keys: new RoomKeys(),
    worker: await e2eeWorker(),
    index: -1, // which room key we're on; -1 until we have one
  };
}

/** The AES key only we and the owner of `theirPub` can work out. */
async function pairKey(vc, theirPub) {
  const theirs = await crypto.subtle.importKey('raw', fromB64(theirPub), { name: 'ECDH', namedCurve: 'P-256' }, false, []);
  return crypto.subtle.deriveKey({ name: 'ECDH', public: theirs }, vc.pair.privateKey, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
}

function sendCrypto(voice, message, to) {
  // Say who it's from: a newcomer's first message can arrive before LiveKit has told the others about them.
  const data = new TextEncoder().encode(JSON.stringify({ ...message, from: voice.room.localParticipant.identity }));
  voice.room.localParticipant.publishData(data, { reliable: true, topic: E2EE_TOPIC, ...(to ? { destinationIdentities: [to] } : {}) }).catch(() => {});
}

/**
 * The person who hands out room keys: whoever joined first, out of the people taking part in the
 * key exchange. Someone on an app from before encryption never answers, so they can't be keeper.
 */
function isKeyKeeper(voice) {
  const room = voice.room;
  const joined = (identity) => (identity === room.localParticipant.identity ? room.localParticipant : room.remoteParticipants.get(identity))?.joinedAt?.getTime() ?? Infinity;
  if (voice === state.nearby || isListenIdentity(room.localParticipant.identity)) return false;
  const keeper = [room.localParticipant.identity, ...[...voice.crypto.pubs.keys()].filter((id) => !isListenIdentity(id))]
    .sort((a, b) => joined(a) - joined(b) || Number(a) - Number(b))[0];
  return keeper === room.localParticipant.identity;
}

function startKeyExchange(voice) {
  const vc = voice.crypto;
  if (!voice.room.remoteParticipants.size) return keysChanged(voice);
  sendCrypto(voice, { t: 'hello', pub: vc.pub });
  // If nobody hands us a key (everyone here is on an old app, or the keeper just left), we
  // become the keeper. Until then keep asking, in case a message went missing.
  vc.grace = setTimeout(() => { if (vc.index < 0) keysChanged(voice); }, 1500);
  const retry = () => {
    if (!voiceLive(voice) || vc.index >= 0) return;
    sendCrypto(voice, { t: 'hello', pub: vc.pub });
    vc.retry = setTimeout(retry, 1500);
  };
  vc.retry = setTimeout(retry, 1500);
}

const voiceServer = () => [...state.servers.values()].find((s) => s.channels.some((c) => c.id === state.voice?.channelId));

/** Someone came or went: if we're the key keeper, make a new room key and hand it out. */
function keysChanged(voice) {
  const vc = voice.crypto;
  renderVoiceBar();
  if (!voice.room || !isKeyKeeper(voice)) return;
  clearTimeout(vc.rotateTimer);
  // A short wait gathers people joining at the same time into one new key.
  vc.rotateTimer = setTimeout(async () => {
    if (!voiceLive(voice)) return;
    const raw = crypto.getRandomValues(new Uint8Array(32));
    const index = (vc.index + 1) % KEYRING_SIZE;
    const members = new Set(voiceServer()?.members.map((m) => String(m.id)) ?? []);
    for (const [identity, pub] of vc.pubs) {
      // The hearth's map call (map-call.js) goes by who's listed as in it. Otherwise, removed from
      // the burrow: no more keys, even if still connected. (Guests at a joint fire aren't members.)
      const ok = voice === state.mapCall ? mapKeyOk(voice, identity)
        : isListenIdentity(identity) ? members.has(identity.slice(7)) && listenKeyOk(voice, identity) : members.has(identity) || jointKeyOk(voice, identity);
      if (!ok) continue;
      const iv = crypto.getRandomValues(new Uint8Array(12));
      const sealed = await crypto.subtle.encrypt(
        { name: 'AES-GCM', iv, additionalData: new TextEncoder().encode(`${index}:${identity}`) },
        await pairKey(vc, pub),
        raw,
      );
      sendCrypto(voice, { t: 'key', index, iv: toB64(iv), key: toB64(sealed), pub: vc.pub }, identity);
    }
    await vc.keys.use(raw.buffer, index);
    rememberRoomKey(vc, index, raw.buffer);
    vc.index = index;
    renderVoiceBar();
    roomKeyReady(voice);
  }, 250);
}

async function onCryptoMessage(voice, payload, participant, topic) {
  const vc = voice.crypto;
  if (topic !== E2EE_TOPIC || !voiceLive(voice)) return;
  let msg;
  try { msg = JSON.parse(new TextDecoder().decode(payload)); } catch { return; }
  const from = participant?.identity ?? msg.from;
  if (typeof from !== 'string' || from === voice.room.localParticipant.identity) return;
  if ((msg.t === 'hello' || msg.t === 'pub') && typeof msg.pub === 'string') {
    vc.pubs.set(from, msg.pub);
    if (msg.t === 'hello') sendCrypto(voice, { t: 'pub', pub: vc.pub }, from);
    keysChanged(voice);
  } else if (msg.t === 'key') {
    try {
      if (!vc.pubs.has(from)) vc.pubs.set(from, msg.pub);
      const raw = await crypto.subtle.decrypt(
        { name: 'AES-GCM', iv: fromB64(msg.iv), additionalData: new TextEncoder().encode(`${msg.index}:${voice.room.localParticipant.identity}`) },
        await pairKey(vc, vc.pubs.get(from)),
        fromB64(msg.key),
      );
      await vc.keys.use(raw, Number(msg.index) % KEYRING_SIZE);
      rememberRoomKey(vc, Number(msg.index) % KEYRING_SIZE, raw);
      vc.index = Number(msg.index) % KEYRING_SIZE;
      roomKeyReady(voice);
      clearTimeout(vc.retry);
      clearTimeout(vc.grace);
      renderVoiceBar();
    } catch (err) {
      console.warn("Couldn't open a voice key from", from, err);
    }
  }
}

// ---------------------------------------------------------------- volume and sounds
//
// Each person's voice volume is your own setting, kept on this device: 0% to 200%.

const volumes = (() => { try { return JSON.parse(store.get('volumes')) ?? {}; } catch { return {}; } })();
const volumeFor = (userId) => volumes[userId] ?? 1;

function setVolume(userId, value) {
  if (value === 1) delete volumes[userId];
  else volumes[userId] = value;
  store.set('volumes', JSON.stringify(volumes));
  const p = state.voice?.room?.remoteParticipants.get(identityOf(userId));
  if (p) applyVolume(p, window.LivekitClient.Track.Source.Microphone, value);
}

// With the burrow and the voice room they're in, people who manage voice get their tools too.
function openVolume(anchor, userId, name, s = null, c = null) {
  closeVolume();
  const pop = document.createElement('div');
  pop.className = 'volume-pop';
  pop.id = 'volume-pop';
  const pct = Math.round(volumeFor(userId) * 100);
  pop.innerHTML = `<div class="volume-head"><b>${escapeHtml(name)}</b><span id="volume-value">${pct}%</span></div>
    <input type="range" id="volume-range" min="0" max="200" step="5" value="${pct}" aria-label="${escapeHtml(name)}'s volume" />
    <div class="volume-foot"><span class="small muted">Only changes it for you</span><button class="link-btn" id="volume-reset">Reset</button></div>`;
  pop.onclick = (e) => e.stopPropagation();
  voiceModTools(pop, s, c, userId);
  guestModTools(pop, s, c, userId);
  if (canGift(s, userId)) {
    const gift = Object.assign(document.createElement('button'), { type: 'button', className: 'link-btn volume-gift' });
    gift.innerHTML = `${GIFT_ICON}<span>${(s.gifts?.sent ?? []).some((g) => g.toId === userId) ? 'Your gift for them' : 'Leave a gift'}</span>`;
    gift.onclick = () => { closeVolume(); openGiftPicker(s, userId); };
    pop.append(gift);
  }
  document.body.append(pop);
  const r = boxOf(anchor);
  pop.style.left = `${Math.min(r.left, pageWidth() - pop.offsetWidth - 8)}px`;
  pop.style.top = `${Math.min(r.bottom + 6, pageHeight() - pop.offsetHeight - 8)}px`;
  const apply = (value) => {
    $('#volume-range').value = value;
    $('#volume-value').textContent = `${value}%`;
    setVolume(userId, value / 100);
  };
  $('#volume-range').oninput = (e) => apply(Number(e.target.value));
  $('#volume-range').onchange = () => renderChannels();
  $('#volume-reset').onclick = () => { apply(100); renderChannels(); };
  $('#volume-range').focus();
}
function closeVolume() { $('#volume-pop')?.remove(); }
document.addEventListener('click', closeVolume);
document.addEventListener('keydown', (e) => { if (e.key === 'Escape') closeVolume(); });

// Short sounds made on the fly, so there are no sound files to ship. You pick a sound set (an
// instrument) in settings, and every sound plays on it.
const soundPrefs = (() => {
  const defaults = { set: 'kindling', messages: true, sent: true, voice: true, you: true, mute: true, share: true, mention: true, connection: true, win: true, bite: true, event: true, volume: 0.5 };
  try { return { ...defaults, ...JSON.parse(store.get('sounds')) }; } catch { return defaults; }
})();
const saveSoundPrefs = () => store.set('sounds', JSON.stringify(soundPrefs));

// Notes in Hz, from one scale (C major pentatonic) so every sound belongs with the rest.
const NOTE = { G3: 196, A3: 220, C4: 261.6, D4: 293.7, E4: 329.6, G4: 392, A4: 440, C5: 523.3, D5: 587.3, E5: 659.3, G5: 784, A5: 880, C6: 1046.5, E6: 1318.5, G6: 1568 };
const { G3, A3, C4, D4, E4, G4, A4, C5, D5, E5, G5, A5, C6, E6, G6 } = NOTE;

// Each sound: the setting that turns it off, and its notes as [frequency, start, length, loudness]
// in Hz, seconds and 0-1. A sound set can swap in its own notes for join, leave and message.
const SOUNDS = {
  message: { pref: 'messages', notes: [[G5, 0, 0.32, 1], [C6, 0.08, 0.42, 0.9]] },
  sent: { pref: 'sent', notes: [[C6, 0, 0.14, 0.35]] },
  join: { pref: 'voice', notes: [[C5, 0, 0.3, 1], [G5, 0.1, 0.45, 0.9]] },
  leave: { pref: 'voice', notes: [[G5, 0, 0.3, 0.9], [C5, 0.1, 0.45, 0.8]] },
  ring: { pref: 'voice', notes: [[E5, 0, 0.35, 1], [G5, 0.3, 0.35, 1], [E5, 0.6, 0.35, 1], [G5, 0.9, 0.5, 1]] },
  joined: { pref: 'you', notes: [[C5, 0, 0.5, 0.9], [E5, 0.09, 0.5, 0.9], [G5, 0.18, 0.6, 0.9], [C6, 0.27, 0.9, 0.8]] },
  mute: { pref: 'mute', notes: [[E5, 0, 0.18, 0.6], [C5, 0.07, 0.25, 0.6]] },
  unmute: { pref: 'mute', notes: [[C5, 0, 0.18, 0.6], [E5, 0.07, 0.25, 0.6]] },
  deafen: { pref: 'mute', notes: [[G4, 0, 0.2, 0.6], [D4, 0.08, 0.3, 0.6]] },
  undeafen: { pref: 'mute', notes: [[D4, 0, 0.2, 0.6], [G4, 0.08, 0.3, 0.6]] },
  share: { pref: 'share', notes: [[E5, 0, 0.25, 1], [A5, 0.1, 0.25, 1], [E6, 0.2, 0.7, 0.95]] },
  shareEnd: { pref: 'share', notes: [[E6, 0, 0.25, 0.7], [A5, 0.1, 0.25, 0.7], [E5, 0.2, 0.55, 0.65]] },
  mention: { pref: 'mention', notes: [[G5, 0, 0.3, 1], [C6, 0.08, 0.3, 0.9], [E6, 0.16, 0.5, 0.8]] },
  lost: { pref: 'connection', notes: [[E4, 0, 0.35, 0.8], [C4, 0.22, 0.6, 0.8]] },
  back: { pref: 'connection', notes: [[C4, 0, 0.25, 0.8], [E4, 0.08, 0.25, 0.8], [G4, 0.16, 0.45, 0.8]] },
  win: { pref: 'win', notes: [[C5, 0, 0.3, 0.8], [E5, 0.07, 0.3, 0.8], [G5, 0.14, 0.3, 0.8], [C6, 0.21, 0.3, 0.85], [E6, 0.28, 0.4, 0.85], [G6, 0.36, 0.8, 0.8]] },
  bite: { pref: 'bite', notes: [[A4, 0, 0.15, 0.9], [A4, 0.12, 0.15, 0.9], [E5, 0.24, 0.3, 0.8]] },
  event: { pref: 'event', notes: [[G4, 0, 0.4, 0.8], [C5, 0.16, 0.4, 0.8], [E5, 0.32, 0.4, 0.8], [G5, 0.48, 0.9, 0.8]] },
};

// The sound sets. note() plays one note; wet is how much goes into the small room; lp softens the top.
const SOUND_SETS = {
  kindling: {
    name: 'Kindling', lp: 5000, wet: 0.25,
    note: (d, f, at, len, loud) => soundTone(d, f, at, len, 0.2 * loud, { type: 'triangle', attack: 0.02, partials: [[1, 1, 1], [2, 0.12, 0.5]] }),
    join: [[G3, 0.04, 0.9, 0.85], [D4, 0.16, 1.0, 0.75]],
    leave: [[D4, 0, 0.6, 0.7], [G3, 0.16, 1.1, 0.8]],
    message: [[A4, 0, 0.45, 0.8], [E5, 0.09, 0.6, 0.55]],
  },
  wood: {
    name: 'Wooden chime', lp: 2400, wet: 0,
    note: (d, f, at, len, loud) => soundTone(d, f, at, len, 0.2 * loud, { attack: 0.008, partials: [[1, 1, 1], [2.01, 0.18, 0.4]] }),
  },
  kalimba: {
    name: 'Thumb piano', lp: 6000, wet: 0.2,
    note: (d, f, at, len, loud) => soundTone(d, f, at, len, 0.17 * loud, { attack: 0.003, partials: [[1, 1, 1], [3.0, 0.14, 0.12], [5.9, 0.08, 0.06]] }),
    join: [[C5, 0, 0.9, 1], [E5, 0.09, 0.9, 0.9], [G5, 0.18, 1.2, 1]],
    leave: [[G5, 0, 0.8, 0.85], [E5, 0.13, 0.8, 0.8], [C5, 0.26, 1.2, 0.85]],
    message: [[E6, 0, 0.45, 0.7], [C6, 0.1, 0.8, 0.85]],
  },
  log: {
    name: 'Log drum', lp: 3200, wet: 0.12,
    note(d, f, at, len, loud) {
      soundTone(d, f, at, len * 0.45, 0.26 * loud, { attack: 0.002, glide: 1.25, glideTime: 0.03, partials: [[1, 1, 1], [3.93, 0.18, 0.25]] });
      soundNoise(d, at, 0.012, 0.05 * loud, 2600);
    },
    join: [[A3, 0, 0.8, 1], [E4, 0.13, 0.8, 0.95]],
    leave: [[E4, 0, 0.8, 0.9], [A3, 0.16, 0.9, 0.95]],
    message: [[D5, 0, 0.5, 0.75], [A5, 0.09, 0.5, 0.65]],
  },
  bell: {
    name: 'Hand bell', lp: 7000, wet: 0.35,
    note: (d, f, at, len, loud) => soundTone(d, f, at, len * 3, 0.09 * loud, { attack: 0.002, partials: [[1, 1, 1], [2, 0.5, 0.6], [2.76, 0.35, 0.4], [5.4, 0.18, 0.2], [8.93, 0.08, 0.1]] }),
    join: [[C5, 0, 0.6, 1], [G5, 0.14, 0.73, 0.95]],
    leave: [[G5, 0, 0.5, 0.8], [C5, 0.16, 0.67, 0.8]],
    message: [[A5, 0, 0.43, 0.85]],
  },
  hum: {
    name: 'Warm hum', lp: 0, wet: 0.2,
    note(d, f, at, len, loud, close = false) {
      const lp = soundCtx.createBiquadFilter();
      lp.type = 'lowpass'; lp.Q.value = 0.7;
      lp.frequency.setValueAtTime(close ? 1700 : 450, at);
      lp.frequency.exponentialRampToValueAtTime(close ? 380 : 1700, at + len * 0.8);
      lp.connect(d);
      for (const cents of [-7, 7]) soundTone(lp, f, at, len, 0.05 * loud, { type: 'sawtooth', attack: 0.07, detune: cents });
    },
    join(d, t) { for (const [f, s] of [[C4, 0], [E4, 0.04], [G4, 0.08], [C5, 0.14]]) this.note(d, f, t + s, 0.9, 1); },
    leave(d, t) { for (const [f, s] of [[C5, 0], [G4, 0.04], [E4, 0.08], [C4, 0.12]]) this.note(d, f, t + s, 0.9, 0.9, true); },
    message: [[E5, 0, 0.3, 0.9], [A5, 0.12, 0.4, 0.8]],
  },
  pop: {
    name: 'Pop', lp: 0, wet: 0.1,
    note: (d, f, at, len, loud) => soundTone(d, f, at, len * 0.35, 0.22 * loud, { attack: 0.004, glide: 0.45, glideTime: 0.07 }),
    join: [[G4, 0, 0.5, 1], [D5, 0.12, 0.5, 1]],
    leave(d, t) {
      soundTone(d, D5, t, 0.28, 0.2, { attack: 0.004, glide: 1.5, glideTime: 0.02 });
      soundTone(d, 260, t + 0.13, 0.35, 0.22, { attack: 0.004, glide: 2.3, glideTime: 0.18 });
    },
    message: [[C6, 0, 0.35, 0.8], [G6, 0.08, 0.35, 0.6]],
  },
};

let soundCtx = null;
let soundRoom = null;
// On a phone the chimes' audio engine rests once it has gone quiet, so it doesn't run beside a
// call's sound and take the processor time that call needs.
let soundRestAt = 0, soundRestTimer = 0;
function soundRest(ms) {
  if (!isPhoneApp) return;
  soundRestAt = Math.max(soundRestAt, Date.now() + ms);
  clearTimeout(soundRestTimer);
  soundRestTimer = setTimeout(() => {
    if (soundCtx?.state === 'running') soundCtx.suspend().catch(() => {});
  }, soundRestAt - Date.now());
}
let lastMessageSound = 0;

/** The chimes' (and soundboard's) audio engine, awake. */
function chimeCtx() {
  if (!soundCtx) {
    // On a phone a bigger buffer: the smallest one would shrink the buffer for a call's sound too.
    soundCtx = new AudioContext(isPhoneApp ? { latencyHint: 'playback' } : {});
    setChimeOutput();
  }
  // Also while a rest is still on its way (state still says running), or this sound would be lost.
  if (soundCtx.state !== 'closed' && (soundCtx.state === 'suspended' || isPhoneApp)) soundCtx.resume().catch(() => {});
  return soundCtx;
}

/** One note made of partials, each [multiple, share of the loudness, share of the length]. */
function soundTone(dest, f, at, len, peak, { type = 'sine', partials = [[1, 1, 1]], attack = 0.006, glide = 0, glideTime = 0.05, detune = 0 } = {}) {
  for (const [mult, share, dec] of partials) {
    const osc = soundCtx.createOscillator();
    const gain = soundCtx.createGain();
    osc.type = type;
    osc.detune.value = detune;
    osc.frequency.setValueAtTime(f * mult * (glide || 1), at);
    if (glide) osc.frequency.exponentialRampToValueAtTime(f * mult, at + glideTime);
    gain.gain.setValueAtTime(0.0001, at);
    gain.gain.exponentialRampToValueAtTime(Math.max(peak * share, 0.0002), at + attack);
    gain.gain.exponentialRampToValueAtTime(0.0001, at + attack + len * dec);
    osc.connect(gain).connect(dest);
    osc.start(at);
    osc.stop(at + attack + len * dec + 0.05);
  }
}
/** A click of filtered noise, for the knock on a log drum. */
function soundNoise(dest, at, len, peak, freq) {
  const ctx = soundCtx;
  const buf = ctx.createBuffer(1, Math.ceil(ctx.sampleRate * (len + 0.02)), ctx.sampleRate);
  const data = buf.getChannelData(0);
  for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
  const src = ctx.createBufferSource(), filter = ctx.createBiquadFilter(), gain = ctx.createGain();
  src.buffer = buf;
  filter.type = 'bandpass'; filter.frequency.value = freq; filter.Q.value = 1.5;
  gain.gain.setValueAtTime(0.0001, at);
  gain.gain.exponentialRampToValueAtTime(peak, at + 0.001);
  gain.gain.exponentialRampToValueAtTime(0.0001, at + len);
  src.connect(filter).connect(gain).connect(dest);
  src.start(at);
}
/** A small, warm room for the sets that want one: decaying noise as the reverb. */
function soundRoomBus() {
  if (soundRoom) return soundRoom;
  const ctx = soundCtx;
  const len = Math.floor(ctx.sampleRate * 1.6), ir = ctx.createBuffer(2, len, ctx.sampleRate);
  for (let c = 0; c < 2; c++) {
    const d = ir.getChannelData(c);
    for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, 3.2);
  }
  soundRoom = ctx.createConvolver();
  soundRoom.buffer = ir;
  const soften = ctx.createBiquadFilter();
  soften.type = 'lowpass';
  soften.frequency.value = 3500;
  soundRoom.connect(soften).connect(ctx.destination);
  return soundRoom;
}

/** set: play on this sound set instead of yours (for previews in settings). */
function playSound(name, force = false, set = soundPrefs.set) {
  const sound = SOUNDS[name];
  if (!sound) return;
  if (!force && (!soundPrefs[sound.pref] || !soundPrefs.volume)) return;
  // A busy room shouldn't turn into a wind chime.
  if (name === 'message' && !force) {
    if (Date.now() - lastMessageSound < 1500) return;
    lastMessageSound = Date.now();
  }
  try {
    chimeCtx();
    soundRest(4500); // the longest bell rings for about 4 seconds
    const kit = SOUND_SETS[set] ?? SOUND_SETS.kindling;
    const t0 = soundCtx.currentTime + 0.02;
    const out = soundCtx.createGain();
    out.gain.value = soundPrefs.volume;
    if (kit.lp) {
      const soften = soundCtx.createBiquadFilter();
      soften.type = 'lowpass';
      soften.frequency.value = kit.lp;
      out.connect(soften).connect(soundCtx.destination);
    } else out.connect(soundCtx.destination);
    if (kit.wet) {
      const send = soundCtx.createGain();
      send.gain.value = kit.wet;
      out.connect(send).connect(soundRoomBus());
    }
    const own = kit[name];
    if (typeof own === 'function') own.call(kit, out, t0);
    else for (const [f, start, len, loud] of own ?? sound.notes) kit.note(out, f, t0 + start, len, loud);
  } catch {}
}

// A dropped connection takes someone out of the fire and puts them straight back a moment later,
// so a leave waits this long before it chimes, and says nothing if they're back by then.
const LEAVE_GRACE_MS = 4000;
const leavingSoon = new Map(); // 'room:user' -> timer for their leave sound

/** Someone else came into or left the voice room you're in. */
function voiceSounds(channelId, userIds) {
  const before = [...state.servers.values()].flatMap((s) => s.channels).find((c) => c.id === channelId)?.voiceUsers ?? [];
  const others = (ids) => ids.filter((id) => id !== state.me.id);
  let joined = false;
  for (const id of others(userIds)) {
    if (before.includes(id)) continue;
    const key = `${channelId}:${id}`;
    if (leavingSoon.has(key)) {
      // Back already: they never really left.
      clearTimeout(leavingSoon.get(key));
      leavingSoon.delete(key);
    } else joined = true;
  }
  if (joined) playSound('join');
  for (const id of others(before)) {
    const key = `${channelId}:${id}`;
    if (userIds.includes(id) || leavingSoon.has(key)) continue;
    leavingSoon.set(key, setTimeout(() => {
      leavingSoon.delete(key);
      // Several leaving together get one chime, and none once you've left too.
      if (state.voice?.channelId === channelId && !leavingSoon.size) playSound('leave');
    }, LEAVE_GRACE_MS));
  }
}
