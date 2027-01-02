// GIFs, files and pictures: uploading, video thumbnails and shrinking, showing them.
// Part of Peiskos's client: plain scripts that index.html loads in order, sharing one global scope.
'use strict';

// ---------------------------------------------------------------- GIFs

// The GIF picker opens above the message box: trending GIFs first, then whatever you search for.
// Searches and previews go through the Peiskos server, which keeps the KLIPY key and your address to itself.
// Picking one sends it straight away (as a reply, if you're replying), and leaves what you typed alone.
const gifPicker = $('#gif-picker');
const gifGrid = $('#gif-grid');
const gifCols = $('#gif-cols');
const gifSearch = $('#gif-search');
const gif = { query: null, page: 0, hasMore: false, loading: false, seq: 0, timer: 0 };

function toggleGifPicker() {
  if (!gifPicker.classList.contains('hidden')) return closeGifPicker();
  closeMentions();
  gifPicker.classList.remove('hidden');
  $('#gif-btn').setAttribute('aria-expanded', 'true');
  if (gif.query === null) loadGifs('');
  if (!isPhone()) gifSearch.focus();
  document.addEventListener('mousedown', outsideGifPicker);
}
function outsideGifPicker(e) { if (!e.target.closest('#gif-picker, #gif-btn')) closeGifPicker(); }
function closeGifPicker() {
  if (gifPicker.classList.contains('hidden')) return;
  gifPicker.classList.add('hidden');
  $('#gif-btn').setAttribute('aria-expanded', 'false');
  document.removeEventListener('mousedown', outsideGifPicker);
}

async function loadGifs(query, more = false) {
  if (more && (gif.loading || !gif.hasMore)) return;
  const seq = ++gif.seq;
  gif.loading = true;
  if (!more) { gif.query = query; gif.page = 0; gifCols.replaceChildren(); gifGrid.scrollTop = 0; }
  $('#gif-status').textContent = 'Loading…';
  try {
    const page = gif.page + 1;
    const res = await api(`/api/gifs?${new URLSearchParams({ q: query, page })}`);
    if (seq !== gif.seq) return; // a newer search took over
    gif.page = page;
    gif.hasMore = res.hasMore && res.items.length > 0;
    gifCols.append(...res.items.map(gifTile));
    $('#gif-status').textContent = gifCols.children.length ? '' : query ? `No GIFs for "${query}"` : 'No GIFs right now';
  } catch (err) {
    if (seq === gif.seq) $('#gif-status').textContent = err.message;
  } finally {
    if (seq === gif.seq) gif.loading = false;
  }
}

function gifTile(g) {
  const b = document.createElement('button');
  b.type = 'button';
  b.className = 'gif-tile';
  b.title = g.title || 'GIF';
  b.style.aspectRatio = `${g.width} / ${g.height}`;
  const img = document.createElement('img');
  img.src = state.serverUrl + g.preview;
  img.alt = g.title || 'GIF';
  img.loading = 'lazy';
  img.onerror = () => b.remove();
  b.append(img);
  b.onclick = () => sendGif(g);
  return b;
}

async function sendGif(g) {
  const channelId = state.channelId;
  if (!channelId) return;
  const replyTo = state.replyTo;
  closeGifPicker();
  setReply(null);
  try {
    const att = await api(`/api/channels/${channelId}/gifs`, { method: 'POST', body: { id: g.id } });
    const body = { content: '', attachmentIds: [att.id], replyTo: replyTo?.id };
    if (state.ws?.readyState === WebSocket.OPEN) state.ws.send(JSON.stringify({ type: 'send', channelId, ...body }));
    else await api(`/api/channels/${channelId}/messages`, { method: 'POST', body });
  } catch (err) {
    if (replyTo && !state.replyTo) setReply(replyTo);
    alertError(err);
  }
  if (!isPhone()) input.focus();
}

$('#gif-btn').onclick = toggleGifPicker;
gifSearch.addEventListener('input', () => {
  clearTimeout(gif.timer);
  gif.timer = setTimeout(() => loadGifs(gifSearch.value.trim()), 350);
});
gifSearch.addEventListener('keydown', (e) => {
  if (e.key === 'Enter') { e.preventDefault(); clearTimeout(gif.timer); loadGifs(gifSearch.value.trim()); }
});
gifGrid.addEventListener('scroll', () => {
  if (gifGrid.scrollTop + gifGrid.clientHeight > gifGrid.scrollHeight - 300) loadGifs(gif.query, true);
});
document.addEventListener('keydown', (e) => { if (e.key === 'Escape') closeGifPicker(); });

// ---------------------------------------------------------------- attachments

const IMAGE_TYPES = /^image\/(png|jpeg|gif|webp|avif)$/;

/** The largest file you can share in the open room: the burrow can set its own, and roles can change it. */
function uploadLimit(channelId = state.channelId) {
  const s = roomById(channelId)?.s;
  return s && !isDm(s) && s.myUploadLimit != null ? s.myUploadLimit : state.maxUploadBytes;
}

function addFiles(fileList) {
  if (!state.maxUploadBytes || !state.channelId) return;
  const channelId = state.channelId;
  const limit = uploadLimit(channelId);
  if (!limit) return notice("Your roles can't share files in this hearth.");
  for (const file of fileList) {
    if (state.pending.length >= 10) { notice('You can attach up to 10 files at a time.'); break; }
    const shrinkable = SHRINKABLE_TYPES.test(file.type);
    const video = VIDEO_TYPES.test(file.type);
    // Photos are checked after shrinking, since most get well under the limit. Big videos can be shrunk by hand.
    if (file.size > limit && !shrinkable && !(video && canShrinkVideo())) {
      notice(`"${file.name}" is too big. Files can be at most ${formatSize(limit)} here.`);
      continue;
    }
    // p.upload: where this file is, from PHASES.upload in phases.js. The other fields are its details.
    const p = { file, previewUrl: IMAGE_TYPES.test(file.type) ? URL.createObjectURL(file) : null, progress: 0, error: null, upload: phaseMachine('upload', 'preparing', { track: false }) };
    state.pending.push(p);
    if (video) queueVideo(p, channelId, limit);
    else queuePhoto(p, channelId, limit);
  }
  renderPending();
  input.focus();
}

/** Shrinks a photo (once) and uploads it. Called again by the chip's Retry. */
function queuePhoto(p, channelId, limit) {
  const run = {};
  p.run = run;
  p.error = null;
  p.progress = 0;
  p.limit = limit;
  p.channelId = channelId;
  p.upload.to('preparing');
  const shrink = !p.prepared && SHRINKABLE_TYPES.test(p.file.type);
  p.done = (shrink ? shrinkPhoto(p.file) : Promise.resolve(p.file)).then(async (f) => {
    p.file = f;
    p.prepared = true;
    p.meta ??= f.dims ?? (p.previewUrl ? await imageSize(p.previewUrl) : null);
    // Removed with its ×, or left behind in another room. (Sending takes it off the tray too, but that's not cancelling.)
    if (p.cancelled || p.run !== run) throw new Error('Upload cancelled');
    if (f.size > limit) {
      p.error = `Too big (at most ${formatSize(limit)})`;
      p.upload.to('tooBig');
      renderPending();
      throw new Error(`"${f.name}" is too big. Files can be at most ${formatSize(limit)} here.`);
    }
    const att = await uploadFile(channelId, p);
    if (SHRINKABLE_TYPES.test(f.type)) await addPreview(att, f);
    return att;
  });
  // Failures show on the chip (an upload that failed already says so).
  p.done.catch((err) => {
    if (p.run !== run || err?.message === 'Upload cancelled' || !p.upload.is('preparing', 'uploading')) return;
    p.error = err?.message || 'Failed';
    p.upload.to('failed');
    renderPending();
  });
}

// Photos bigger than this on their long side are scaled down before upload. GIFs are left alone (they may move).
const MAX_PHOTO_SIDE = 2560;
const SHRINKABLE_TYPES = /^image\/(png|jpeg|webp)$/;

// Phone photos are often 4-12 MB; scaled to 2560 px they look the same in chat at a fraction of the size.
// This also drops the photo's hidden details, like where it was taken. Keeps the original if that is smaller.
async function shrinkPhoto(file) {
  let img;
  try { img = await createImageBitmap(file); } catch { return file; }
  const scale = Math.min(1, MAX_PHOTO_SIDE / Math.max(img.width, img.height));
  // Its size goes up with it, so the chat can keep its space before it loads.
  file.dims = { width: img.width, height: img.height };
  if (scale === 1 && file.size < 1024 * 1024) return file;
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(img.width * scale);
  canvas.height = Math.round(img.height * scale);
  canvas.getContext('2d').drawImage(img, 0, 0, canvas.width, canvas.height);
  img.close();
  const encode = (type, quality) => new Promise((resolve) => canvas.toBlob(resolve, type, quality));
  let blob = await encode('image/webp', 0.85);
  // Browsers that can't make WebP: JPEG for photos, PNG for anything that might be see-through.
  if (blob?.type !== 'image/webp') blob = file.type === 'image/jpeg' ? await encode('image/jpeg', 0.85) : await encode('image/png');
  if (!blob || blob.size >= file.size) return file;
  const ext = { 'image/webp': 'webp', 'image/jpeg': 'jpg', 'image/png': 'png' }[blob.type];
  const name = (file.name || 'pasted-image').replace(/\.[^.]*$/, '') + '.' + ext;
  const out = new File([blob], name, { type: blob.type });
  out.dims = { width: canvas.width, height: canvas.height };
  return out;
}

// Chat shows pictures at up to 400 × 300 and the album smaller, so a copy this big looks sharp on any
// screen, and a full photo downloads only when someone opens it.
const PREVIEW_SIDE = 960;

/** Sends a small copy of a big photo with it. Without one (old browsers, small photos) the photo itself shows. */
async function addPreview(att, file) {
  try {
    // A small copy keeps only the first frame, so moving pictures (APNG, animated WebP) show themselves.
    if (file.type !== 'image/jpeg' && /acTL|ANIM/.test(new TextDecoder('latin1').decode(await file.slice(0, 256 * 1024).arrayBuffer()))) return;
    const img = await createImageBitmap(file);
    const scale = PREVIEW_SIDE / Math.max(img.width, img.height);
    if (scale >= 1 && file.size < 250 * 1024) return img.close();
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(img.width * Math.min(1, scale)));
    canvas.height = Math.max(1, Math.round(img.height * Math.min(1, scale)));
    canvas.getContext('2d').drawImage(img, 0, 0, canvas.width, canvas.height);
    img.close();
    const encode = (type, quality) => new Promise((resolve) => canvas.toBlob(resolve, type, quality));
    let blob = await encode('image/webp', 0.8);
    // JPEG has no see-through parts, so a PNG with them keeps showing itself.
    if (blob?.type !== 'image/webp') blob = file.type === 'image/png' ? null : await encode('image/jpeg', 0.82);
    if (!blob || blob.size > 300 * 1024 || blob.size >= file.size * 0.8) return;
    const res = await fetch(`${state.serverUrl}/api/attachments/${att.id}/thumb`, {
      method: 'POST', headers: { authorization: 'Bearer ' + state.token, 'content-type': blob.type }, body: blob,
    });
    if (res.ok) att.thumb = (await res.json()).thumb;
  } catch { /* the photo itself shows instead */ }
}

/** A picture's size in pixels, or null if it can't be read. */
function imageSize(url) {
  const img = new Image();
  img.src = url;
  return img.decode().then(() => ({ width: img.naturalWidth, height: img.naturalHeight }), () => null);
}

// ---- videos: a thumbnail to show before it plays, and shrinking huge clips before they go up

/** Gets a video ready and uploads it, with its thumbnail. `shrink` re-encodes it smaller first. */
function queueVideo(p, channelId, limit, { shrink = false } = {}) {
  const run = {};
  p.run = run;
  p.error = null;
  p.progress = 0;
  p.upload.to('preparing');
  const current = () => p.run === run && !p.cancelled;
  p.done = (async () => {
    if (shrink) {
      p.shrinking = 0;
      p.upload.to('shrinking');
      renderPending();
      try { p.file = await shrinkVideo(p); } finally { p.shrinking = null; }
      if (current()) p.upload.to('preparing');
      p.shrunk = true;
      p.meta = null;
    }
    if (!p.meta) {
      p.meta = await videoStill(p.file);
      if (p.meta?.thumb && !p.previewUrl) p.previewUrl = URL.createObjectURL(p.meta.thumb);
    }
    if (!current()) throw new Error('Upload cancelled');
    if (p.file.size > limit) {
      p.error = `Too big (at most ${formatSize(limit)})`;
      p.upload.to('tooBig');
      renderPending();
      throw new Error(`"${p.file.name}" is too big. Files can be at most ${formatSize(limit)} here.`);
    }
    renderPending();
    const att = await uploadFile(channelId, p);
    if (p.meta?.thumb) {
      const res = await fetch(`${state.serverUrl}/api/attachments/${att.id}/thumb`, {
        method: 'POST', headers: { authorization: 'Bearer ' + state.token, 'content-type': p.meta.thumb.type }, body: p.meta.thumb,
      }).catch(() => null);
      if (res?.ok) att.thumb = (await res.json()).thumb; // without one it just loads the first frame
    }
    return att;
  })();
  p.done.catch((err) => {
    if (p.run !== run || err?.message === 'Upload cancelled' || p.error || p.upload.is('cancelled')) return;
    p.error = err?.message || 'Failed';
    p.upload.to('failed');
    renderPending();
  });
  p.limit = limit;
  p.channelId = channelId;
  renderPending();
}

/** Size, length and a small still from part way in, read on this device. Null if this browser can't play it. */
async function videoStill(file) {
  const url = URL.createObjectURL(file);
  const v = document.createElement('video');
  v.muted = true;
  v.playsInline = true;
  v.preload = 'auto';
  const wait = (event) => new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('timed out')), 15000);
    v.addEventListener(event, () => { clearTimeout(timer); resolve(); }, { once: true });
    v.addEventListener('error', () => { clearTimeout(timer); reject(new Error("can't play")); }, { once: true });
  });
  try {
    const loaded = wait('loadeddata');
    v.src = url;
    await loaded;
    const width = v.videoWidth, height = v.videoHeight, duration = v.duration;
    if (!width || !height) return null;
    const seeked = wait('seeked');
    v.currentTime = Math.min(1, (Number.isFinite(duration) ? duration : 0) / 3);
    await seeked;
    const scale = Math.min(1, 640 / Math.max(width, height));
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(width * scale);
    canvas.height = Math.round(height * scale);
    canvas.getContext('2d').drawImage(v, 0, 0, canvas.width, canvas.height);
    const encode = (type, quality) => new Promise((resolve) => canvas.toBlob(resolve, type, quality));
    let thumb = await encode('image/webp', 0.75);
    if (thumb?.type !== 'image/webp') thumb = await encode('image/jpeg', 0.8);
    return { width, height, duration, thumb: thumb && thumb.size <= 300 * 1024 ? thumb : null };
  } catch {
    return null;
  } finally {
    v.removeAttribute('src');
    v.load();
    URL.revokeObjectURL(url);
  }
}

// Shrinking plays the video through once (in real time) and records it again at 720p.
const SHRINK_OFFER_BYTES = 20 * 1024 * 1024;
function shrinkType() {
  if (typeof MediaRecorder === 'undefined' || !HTMLCanvasElement.prototype.captureStream) return null;
  return ['video/mp4;codecs=avc1.42E01F,mp4a.40.2', 'video/webm;codecs=vp9,opus', 'video/webm;codecs=vp8,opus']
    .find((t) => MediaRecorder.isTypeSupported(t)) ?? null;
}
function canShrinkVideo() { return !!shrinkType(); }

async function shrinkVideo(p) {
  const file = p.file;
  const type = shrinkType();
  // Made straight away, while the click still lets it play sound.
  const audio = new AudioContext();
  const url = URL.createObjectURL(file);
  const v = document.createElement('video');
  v.playsInline = true;
  v.preload = 'auto';
  let recorder = null, timer = null;
  try {
    const loaded = new Promise((resolve, reject) => { v.onloadedmetadata = resolve; v.onerror = () => reject(new Error("This browser can't play that video, so it can't shrink it")); });
    v.src = url;
    await loaded;
    // 720p: the short side at most 720 pixels, both sides even.
    const scale = Math.min(1, 720 / Math.min(v.videoWidth, v.videoHeight));
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(2, Math.round((v.videoWidth * scale) / 2) * 2);
    canvas.height = Math.max(2, Math.round((v.videoHeight * scale) / 2) * 2);
    const ctx = canvas.getContext('2d');
    const stream = canvas.captureStream(30);
    // The sound goes into the recording only, not out of your speakers.
    const sound = audio.createMediaStreamDestination();
    audio.createMediaElementSource(v).connect(sound);
    for (const t of sound.stream.getAudioTracks()) stream.addTrack(t);
    recorder = new MediaRecorder(stream, { mimeType: type, videoBitsPerSecond: 2_500_000, audioBitsPerSecond: 128_000 });
    const chunks = [];
    recorder.ondataavailable = (e) => { if (e.data.size) chunks.push(e.data); };
    const stopped = new Promise((resolve) => { recorder.onstop = resolve; });
    const draw = () => {
      ctx.drawImage(v, 0, 0, canvas.width, canvas.height);
      p.shrinking = Number.isFinite(v.duration) && v.duration ? v.currentTime / v.duration : 0;
    };
    // Drawn on a timer rather than per frame, so it carries on (slower) if you switch tabs.
    timer = setInterval(() => { draw(); renderPendingSoon(); }, 1000 / 30);
    draw();
    recorder.start(1000);
    await audio.resume();
    await new Promise((resolve, reject) => {
      v.onended = resolve;
      v.onerror = () => reject(new Error('The video stopped playing part way'));
      p.cancelShrink = () => reject(new Error('Upload cancelled'));
      v.play().catch(reject);
    });
    clearInterval(timer);
    recorder.stop();
    await stopped;
    const blob = new Blob(chunks, { type: type.split(';')[0] });
    if (!blob.size || blob.size >= file.size) return file;
    const ext = blob.type === 'video/mp4' ? 'mp4' : 'webm';
    return new File([blob], (file.name || 'video').replace(/\.[^.]*$/, '') + '.' + ext, { type: blob.type });
  } finally {
    clearInterval(timer);
    if (recorder?.state === 'recording') recorder.stop();
    p.cancelShrink = null;
    v.pause();
    v.removeAttribute('src');
    v.load();
    URL.revokeObjectURL(url);
    audio.close().catch(() => {});
  }
}

let pendingFrame = 0;
function renderPendingSoon() {
  if (pendingFrame) return;
  pendingFrame = setTimeout(() => { pendingFrame = 0; renderPending(); }, 250);
}

// A connection the server or its proxy closes just as an upload starts on it fails that upload,
// though the next one goes through: pasted screen snips failed this way now and then. So an upload
// that never reached Peiskos (no answer, or the proxy's 502-504) is sent again after these waits.
const UPLOAD_RETRY_MS = [1000, 3000];

async function uploadFile(channelId, p) {
  const run = p.run;
  p.upload?.to('uploading'); // voice messages and drawings come here without a chip
  for (let tries = 0; ; tries++) {
    try {
      return await sendUpload(channelId, p);
    } catch (err) {
      const again = err.retry && tries < UPLOAD_RETRY_MS.length && !p.cancelled && p.run === run;
      if (again) await new Promise((r) => setTimeout(r, UPLOAD_RETRY_MS[tries]));
      if (p.cancelled || p.run !== run) throw new Error('Upload cancelled');
      if (again) continue;
      p.error = err.message;
      p.upload?.to('failed');
      renderPending();
      throw err;
    }
  }
}

/** One try at sending the file. Its error has `retry` set when the server never answered it. */
function sendUpload(channelId, p) {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    p.xhr = xhr;
    p.progress = 0;
    xhr.open('POST', `${state.serverUrl}/api/channels/${channelId}/attachments`);
    xhr.setRequestHeader('authorization', 'Bearer ' + state.token);
    xhr.setRequestHeader('content-type', p.file.type || 'application/octet-stream');
    xhr.setRequestHeader('x-filename', encodeURIComponent(p.file.name || 'pasted-image.png'));
    if (p.voiceSeconds) xhr.setRequestHeader('x-voice-seconds', String(p.voiceSeconds));
    if (p.meta?.width && p.meta?.height) {
      xhr.setRequestHeader('x-width', String(p.meta.width));
      xhr.setRequestHeader('x-height', String(p.meta.height));
    }
    xhr.upload.onprogress = (e) => { if (e.lengthComputable) { p.progress = e.loaded / e.total; renderPending(); } };
    xhr.onload = () => {
      let data = {};
      try { data = JSON.parse(xhr.responseText); } catch {}
      if (xhr.status === 200) { p.progress = 1; p.attachment = data; p.upload?.to('uploaded'); renderPending(); return resolve(data); }
      const err = new Error(data.error || `Upload failed (${xhr.status})`);
      // Peiskos's own refusals say why in `error`; a bare 502-504 came from the proxy in front of it.
      err.retry = !data.error && xhr.status >= 502 && xhr.status <= 504;
      reject(err);
    };
    xhr.onerror = () => reject(Object.assign(new Error(`Couldn't upload ${p.file.name}. Check your connection, and that the file opens on this device.`), { retry: true }));
    xhr.onabort = () => reject(new Error('Upload cancelled'));
    xhr.send(p.file);
  });
}

// What a file's chip says, by its phase (anything not listed shows how far its upload has got).
const UPLOAD_LABELS = {
  shrinking: (p) => `Shrinking ${Math.round(p.shrinking * 100)}%`,
  // The reason on the chip itself: a phone has no pointer to hold over it.
  tooBig: (p) => p.error || 'Too big',
  failed: (p) => p.error || 'Failed',
  uploaded: (p) => formatSize(p.file.size),
};

// Files attached and the message being answered stay with their room, like a draft, until you come
// back. Uploads carry on meanwhile: each file already goes to the room it was added in.
const trays = new Map(); // room -> { files, replyTo }
function keepTray() {
  const id = state.channelId;
  finishRecording(false, { keep: true });
  if (id && (state.pending.length || state.replyTo)) trays.set(id, { files: state.pending, replyTo: state.replyTo });
  state.pending = [];
  renderPending();
  setReply(null);
}
function takeTray(id) {
  const tray = trays.get(id);
  if (!tray) return;
  trays.delete(id);
  state.pending = tray.files;
  renderPending();
  setReply(tray.replyTo, { focus: false });
}
/** Files (and a reply) for a room's message box, whether or not that room is open. */
function addToTray(id, files, replyTo = null) {
  if (id === state.channelId) {
    state.pending.push(...files);
    return renderPending();
  }
  const tray = trays.get(id) ?? { files: [], replyTo: null };
  trays.set(id, { files: [...files, ...tray.files], replyTo: tray.replyTo ?? replyTo });
}
const isAttached = (p) => state.pending.includes(p) || [...trays.values()].some((t) => t.files.includes(p));
/** Logging out: nothing attached carries over to the next account. */
function dropTrays() {
  for (const p of [...state.pending, ...[...trays.values()].flatMap((t) => t.files)]) dropFile(p);
  trays.clear();
  state.pending = [];
  renderPending();
}
function dropFile(p) {
  p.cancelled = true;
  p.upload.to('cancelled');
  p.xhr?.abort();
  p.cancelShrink?.();
  if (p.previewUrl) URL.revokeObjectURL(p.previewUrl);
}

function renderPending() {
  const tray = $('#pending-files');
  tray.classList.toggle('hidden', !state.pending.length);
  tray.replaceChildren(...state.pending.map((p) => {
    const chip = document.createElement('div');
    const failed = p.upload.is('failed', 'tooBig');
    const shrinking = p.upload.is('shrinking');
    chip.className = 'pending' + (failed ? ' failed' : '');
    chip.dataset.phase = p.upload.phase;
    chip.title = p.error || p.file.name;
    chip.innerHTML = (p.previewUrl ? `<img src="${p.previewUrl}" alt="" />` : `<span class="file-icon">${FILE_ICON}</span>`)
      + `<span class="pending-name">${escapeHtml(p.file.name || 'image')}</span>`
      + `<span class="pending-meta">${escapeHtml(UPLOAD_LABELS[p.upload.phase]?.(p) ?? Math.round(p.progress * 100) + '%')}</span>`
      + `<span class="bar" style="width:${failed ? 0 : Math.round((shrinking ? p.shrinking : p.progress) * 100)}%"></span>`;
    if (shrinking) chip.title = 'Shrinking plays the video through once, so keep Peiskos open until it finishes';
    // A big video can be shrunk to 720p before it goes up.
    if (p.run && VIDEO_TYPES.test(p.file.type) && !p.shrunk && !shrinking && (p.file.size > SHRINK_OFFER_BYTES || p.file.size > p.limit) && canShrinkVideo()) {
      const sh = document.createElement('button');
      sh.type = 'button';
      sh.className = 'pending-shrink';
      sh.textContent = 'Shrink';
      sh.title = `Make it smaller (720p) before sending. Takes as long as the video. It's ${formatSize(p.file.size)} now.`;
      sh.onclick = () => {
        p.xhr?.abort();
        queueVideo(p, p.channelId, p.limit, { shrink: true });
      };
      chip.append(sh);
    }
    // A failed upload can be tried again without pasting it again.
    if (p.upload.is('failed') && p.channelId === state.channelId) {
      const re = document.createElement('button');
      re.type = 'button';
      re.className = 'pending-spoiler';
      re.textContent = 'Retry';
      re.title = 'Upload it again';
      re.onclick = () => (VIDEO_TYPES.test(p.file.type) ? queueVideo : queuePhoto)(p, p.channelId, uploadLimit(p.channelId) || p.limit);
      chip.append(re);
    }
    if (!failed && !shrinking) {
      const sp = document.createElement('button');
      sp.type = 'button';
      sp.className = 'pending-spoiler' + (p.spoiler ? ' on' : '');
      sp.textContent = p.spoiler ? 'Spoiler' : 'Mark spoiler';
      sp.title = p.spoiler ? 'Hidden until someone clicks it. Click to show it normally.' : 'Hide it until someone clicks it';
      sp.onclick = () => { p.spoiler = !p.spoiler; renderPending(); };
      chip.append(sp);
      if (p.spoiler) chip.classList.add('spoilered');
    }
    // A picture can carry a description, read out by screen readers and shown if it can't load.
    if (!failed && !shrinking && /^image\//.test(p.file.type)) {
      const al = document.createElement('button');
      al.type = 'button';
      al.className = 'pending-spoiler' + (p.alt ? ' on' : '');
      al.textContent = p.alt ? 'Described' : 'Describe';
      al.title = p.alt ? `Description: ${p.alt}` : 'Say what the picture shows, for people using a screen reader';
      al.onclick = async () => {
        const text = await ask({ title: 'Describe the picture', text: 'Read out by screen readers, and shown if the picture can\'t load.', ok: 'Save', field: { value: p.alt ?? '', placeholder: 'A dog asleep by the fire', max: 1000 } });
        if (text == null) return;
        p.alt = text.trim();
        renderPending();
      };
      chip.append(al);
    }
    const x = document.createElement('button');
    x.type = 'button';
    x.className = 'pending-remove';
    x.title = 'Remove';
    x.textContent = '×';
    x.onclick = () => {
      dropFile(p);
      state.pending = state.pending.filter((q) => q !== p);
      renderPending();
    };
    chip.append(x);
    return chip;
  }));
}

/** Sizes a picture or video to how it will show, before it loads, when its size is known. */
function keepSpace(el, a, maxW, maxH) {
  if (!a.width || !a.height) return;
  const scale = Math.min(1, maxW / a.width, maxH / a.height);
  el.style.width = `${Math.max(1, Math.round(a.width * scale))}px`;
  el.style.aspectRatio = `${a.width} / ${a.height}`;
}

function renderAttachments(list) {
  const wrap = document.createElement('div');
  wrap.className = 'attachments';
  for (const a of list) {
    const url = state.serverUrl + a.url;
    let el;
    if (IMAGE_TYPES.test(a.type)) {
      el = document.createElement('img');
      el.className = 'att-image';
      // The small copy when there is one; opening it shows the whole photo.
      el.src = a.thumb ? state.serverUrl + a.thumb : url;
      el.alt = a.alt || a.name;
      if (a.alt) el.title = a.alt;
      // Pictures load as they scroll into view, with their space kept so the chat doesn't jump when they arrive.
      el.loading = 'lazy';
      el.decoding = 'async';
      keepSpace(el, a, 400, 300);
      el.onload = () => { if (state.reachedEnd && messagesEl.scrollHeight - messagesEl.scrollTop - messagesEl.clientHeight < 400) messagesEl.scrollTop = messagesEl.scrollHeight; };
      el.onclick = () => openImage(a, url);
      pictureMenuOn(el, a, url);
      if ((a.type === 'image/gif' || a.type === 'image/webp') && !a.thumb) stillGif(el, a, url);
    } else if (VIDEO_TYPES.test(a.type)) {
      el = document.createElement('video');
      el.className = 'att-video';
      el.src = url;
      el.controls = true;
      // With a thumbnail, nothing of the video downloads until you press play.
      if (a.thumb) el.poster = state.serverUrl + a.thumb;
      el.preload = a.thumb ? 'none' : 'metadata';
      el.playsInline = true;
      keepSpace(el, a, 480, 320);
    } else if (/^audio\//.test(a.type) && a.voiceSeconds != null) {
      el = voicePlayer(a, url);
    } else if (/^audio\//.test(a.type)) {
      el = document.createElement('div');
      el.className = 'att-audio';
      el.innerHTML = `<span class="att-audio-name">${escapeHtml(a.name)}</span>`;
      const au = document.createElement('audio');
      au.src = url;
      au.controls = true;
      au.preload = 'metadata';
      el.append(au);
    } else if (TEXT_TYPES.test(a.type) && a.size <= 512 * 1024) {
      el = textPreview(a, url);
    } else {
      el = document.createElement('a');
      el.className = 'att-file';
      el.href = url;
      el.target = '_blank';
      el.rel = 'noopener';
      el.innerHTML = `<span class="file-icon">${FILE_ICON}</span><span class="att-file-text"><span class="att-file-name">${escapeHtml(a.name)}</span><span class="muted small">${formatSize(a.size)}</span></span>`;
    }
    wrap.append(a.spoiler ? spoilerWrap(el) : el);
  }
  return wrap;
}

/**
 * Low resource mode: a GIF shows a still of itself until you point at it, so the browser isn't
 * drawing every GIF in the chat all the time. Tapping it opens it, moving, as before.
 */
function stillGif(img, a, url) {
  img.addEventListener('load', async () => {
    if (!lowPower() || !img.isConnected || !img.naturalWidth) return;
    // A WebP may be a still picture, which needs no still and no GIF label.
    if (a.type === 'image/webp' && !(await animatedWebp(img.currentSrc || img.src))) return;
    if (!img.isConnected) return;
    const still = document.createElement('canvas');
    // No bigger than it's shown (at most 400 px wide, twice that for sharp screens), to save memory.
    const scale = Math.min(1, 800 / Math.max(img.naturalWidth, img.naturalHeight));
    still.width = Math.round(img.naturalWidth * scale);
    still.height = Math.round(img.naturalHeight * scale);
    try { still.getContext('2d').drawImage(img, 0, 0, still.width, still.height); } catch { return; }
    still.className = 'gif-still-frame';
    still.setAttribute('aria-hidden', 'true');
    still.onclick = () => img.click();
    pictureMenuOn(still, a, url);
    const wrap = document.createElement('span');
    wrap.className = 'gif-still still';
    img.replaceWith(wrap);
    wrap.append(img, still);
    wrap.onpointerenter = () => wrap.classList.remove('still');
    wrap.onpointerleave = () => wrap.classList.add('still');
  }, { once: true });
}

/** Whether a WebP moves: its VP8X header says so. The file was just loaded, so this comes from the cache. */
async function animatedWebp(url) {
  try {
    const reader = (await fetch(url)).body.getReader();
    const { value } = await reader.read();
    reader.cancel().catch(() => {});
    return !!value && value.length > 20 && String.fromCharCode(...value.subarray(12, 16)) === 'VP8X' && (value[20] & 2) !== 0;
  } catch {
    return true;
  }
}

/** Pinch or double-tap the picture in `view` to zoom in, and drag it around while it's bigger. */
function zoomPicture(view) {
  const img = view.querySelector('img');
  let scale = 1, x = 0, y = 0;
  let from = null; // where the fingers and the picture were when this gesture began
  let tap = null;
  const draw = () => {
    scale = Math.min(6, Math.max(1, scale));
    const overX = Math.max(0, (img.offsetWidth * scale - view.clientWidth) / 2);
    const overY = Math.max(0, (img.offsetHeight * scale - view.clientHeight) / 2);
    x = Math.min(overX, Math.max(-overX, x));
    y = Math.min(overY, Math.max(-overY, y));
    img.style.transform = scale === 1 ? '' : `translate(${x}px, ${y}px) scale(${scale})`;
    view.classList.toggle('zoomed', scale > 1);
  };
  // The middle of the fingers, from the middle of the view, and how far apart they are.
  const read = (touches) => {
    const r = view.getBoundingClientRect(), z = window.uiZoom?.box ?? 1; // a larger text size moves the picture in bigger pixels
    const [a, b = a] = touches;
    return {
      x: ((a.clientX + b.clientX) / 2 - r.left - r.width / 2) / z,
      y: ((a.clientY + b.clientY) / 2 - r.top - r.height / 2) / z,
      apart: Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY),
      fingers: touches.length,
    };
  };
  const begin = (touches) => { from = touches.length ? { ...read(touches), px: x, py: y, scale } : null; };
  const zoomAt = (at, to) => {
    const next = Math.min(6, Math.max(1, to));
    x = at.x - ((at.x - x) * next) / scale;
    y = at.y - ((at.y - y) * next) / scale;
    scale = next;
    draw();
  };
  view.addEventListener('touchstart', (e) => {
    begin(e.touches);
    const now = e.timeStamp;
    if (e.touches.length !== 1) return (tap = null);
    const at = read(e.touches);
    if (tap && now - tap.at < 300 && Math.hypot(at.x - tap.x, at.y - tap.y) < 30) {
      tap = null;
      e.preventDefault();
      zoomAt(at, scale > 1 ? 1 : 2.5);
      begin(e.touches);
    } else tap = { ...at, at: now };
  }, { passive: false });
  view.addEventListener('touchmove', (e) => {
    if (!from || (scale === 1 && e.touches.length < 2)) return; // one finger at full size: pulling the sheet down
    e.preventDefault();
    const now = read(e.touches);
    if (now.fingers !== from.fingers) return begin(e.touches);
    scale = from.apart ? Math.min(6, Math.max(1, (from.scale * now.apart) / from.apart)) : from.scale;
    x = now.x - ((from.x - from.px) * scale) / from.scale;
    y = now.y - ((from.y - from.py) * scale) / from.scale;
    draw();
  }, { passive: false });
  view.addEventListener('touchend', (e) => begin(e.touches));
  view.addEventListener('touchcancel', (e) => begin(e.touches));
}

function openImage(a, url) {
  modal(`<div class="lightbox"><div class="lightbox-view"><img src="${escapeHtml(a.thumb ? state.serverUrl + a.thumb : url)}" alt="${escapeHtml(a.alt || a.name)}" /></div>${a.alt ? `<p class="small muted lightbox-alt">${escapeHtml(a.alt)}</p>` : ''}
    <div class="modal-row"><button type="button" class="btn secondary" id="lightbox-copy">Copy</button><button type="button" class="btn secondary" id="lightbox-save">${isPhone() ? 'Save or share' : 'Save'}</button><a class="btn secondary" href="${escapeHtml(url)}" target="_blank" rel="noopener">Open original</a></div></div>`);
  $('#modal-card').classList.add('wide', 'photo-modal');
  zoomPicture($('#modal-card .lightbox-view'));
  $('#lightbox-copy').onclick = () => copyPicture(url);
  $('#lightbox-save').onclick = () => savePicture(a, url);
  pictureMenuOn($('#modal-card .lightbox img'), a, url);
  // The small copy (already loaded in the chat) shows straight away, the whole photo once it arrives.
  if (a.thumb) {
    const shown = $('#modal-card .lightbox img');
    const full = new Image();
    full.onload = () => { if (shown.isConnected) shown.src = url; };
    full.src = url;
  }
}

// ---- copying and saving pictures. Right-click one (or hold it on a phone) for Copy, Save and Open
// original. The desktop app has no menu of its own for pictures, and phones' hold menus are off in
// the chat (holding a message opens its sheet), so Peiskos brings its own.
async function pictureBlob(url) {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res.blob();
}
async function copyPicture(url) {
  try {
    let blob = await pictureBlob(url);
    // The clipboard takes PNG everywhere; anything else is redrawn as one (a GIF keeps its first frame).
    if (blob.type !== 'image/png') {
      const bmp = await createImageBitmap(blob);
      const canvas = Object.assign(document.createElement('canvas'), { width: bmp.width, height: bmp.height });
      canvas.getContext('2d').drawImage(bmp, 0, 0);
      blob = await new Promise((done) => canvas.toBlob(done, 'image/png'));
    }
    await navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })]);
    toast('Picture copied');
  } catch {
    toast("Couldn't copy the picture here. Save it instead.");
  }
}
async function savePicture(a, url) {
  try {
    await saveOrShare(await pictureBlob(url), a.name || 'picture');
  } catch (err) {
    if (err?.name !== 'AbortError') toast("Couldn't save the picture.");
  }
}
/** Phones save through the share sheet ("Save image", or send it straight on); elsewhere it downloads. */
async function saveOrShare(blob, name) {
  const file = new File([blob], name, { type: blob.type });
  if (isPhone() && navigator.canShare?.({ files: [file] })) return await navigator.share({ files: [file] });
  const link = Object.assign(document.createElement('a'), { href: URL.createObjectURL(blob), download: file.name });
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(link.href), 30000);
}
function openPictureMenu(x, y, a, url) {
  const at = { getBoundingClientRect: () => ({ left: x, right: x + 180, top: y, bottom: y }) };
  openMenu(at, [
    { label: 'Copy picture', run: () => copyPicture(url) },
    { label: isPhone() ? 'Save or share picture' : 'Save picture', run: () => savePicture(a, url) },
    { label: 'Open original', run: () => window.open(url, '_blank', 'noopener') },
  ]);
}
function pictureMenuOn(img, a, url) {
  if (!img) return;
  let timer = 0, held = 0;
  img.addEventListener('contextmenu', (e) => {
    e.preventDefault();
    e.stopPropagation();
    if (Date.now() - held > 800) openPictureMenu(e.clientX, e.clientY, a, url);
  });
  // iPhones send no contextmenu for a hold, so time it here (Android sends both; the first wins).
  img.addEventListener('touchstart', (e) => {
    const t = e.touches[0];
    clearTimeout(timer);
    timer = setTimeout(() => { held = Date.now(); haptic(); openPictureMenu(t.clientX, t.clientY, a, url); }, 450);
  }, { passive: true });
  for (const type of ['touchmove', 'touchcancel']) img.addEventListener(type, () => clearTimeout(timer), { passive: true });
  // Lifting the finger after a hold mustn't count as a tap, which would close the menu it opened.
  img.addEventListener('touchend', (e) => { clearTimeout(timer); if (Date.now() - held < 2000) e.preventDefault(); });
  // Lifting the finger after a hold would count as a tap and open the picture.
  img.addEventListener('click', (e) => { if (Date.now() - held < 800) { e.stopImmediatePropagation(); e.preventDefault(); } }, true);
}

function formatSize(n) {
  if (n < 1024) return n + ' B';
  if (n < 1048576) return Math.round(n / 1024) + ' KB';
  if (n < 1073741824) return (n / 1048576).toFixed(n < 10485760 ? 1 : 0) + ' MB';
  return (n / 1073741824).toFixed(n < 10737418240 ? 1 : 0) + ' GB';
}

const FILE_ICON = '<svg viewBox="0 0 24 24"><path d="M6 2h8l6 6v14H6V2Zm8 1.5V9h5.5L14 3.5Z"/></svg>';

$('#file-input').onchange = (e) => { addFiles(e.target.files); e.target.value = ''; };
input.addEventListener('paste', (e) => {
  const files = [...(e.clipboardData?.files ?? [])];
  if (files.length) { e.preventDefault(); addFiles(files); return; }
  // Long text goes up as a file, so it doesn't take over the room (and isn't cut off at 4000 characters).
  const text = e.clipboardData?.getData('text/plain') ?? '';
  const total = input.value.length - (input.selectionEnd - input.selectionStart) + text.length;
  if (text.length > LONG_PASTE || total > 4000) {
    if (!state.maxUploadBytes) {
      if (total > 4000) { e.preventDefault(); notice('That text is too long for one message (at most 4000 characters).'); }
      return;
    }
    e.preventDefault();
    addFiles([new File([text], 'message.txt', { type: 'text/plain' })]);
    toast('Long text was added as a file, message.txt. Remove it from the tray to paste it as a message instead.', { timeout: 6000 });
  }
});
const chatEl = $('.chat');
let dragDepth = 0;
chatEl.addEventListener('dragenter', (e) => { if (e.dataTransfer?.types.includes('Files') && state.maxUploadBytes) { dragDepth++; chatEl.classList.add('dropping'); } });
chatEl.addEventListener('dragleave', () => { if (--dragDepth <= 0) { dragDepth = 0; chatEl.classList.remove('dropping'); } });
chatEl.addEventListener('dragover', (e) => { if (e.dataTransfer?.types.includes('Files')) e.preventDefault(); });
chatEl.addEventListener('drop', (e) => {
  e.preventDefault();
  dragDepth = 0;
  chatEl.classList.remove('dropping');
  if (e.dataTransfer?.files.length) addFiles(e.dataTransfer.files);
});
