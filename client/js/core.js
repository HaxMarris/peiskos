// Chat client. Runs as the web app served by the chat server, inside the desktop app (loaded
// from file://) and inside the Android and iPhone apps (from the app's own files). The apps
// connect to peiskos.app unless told otherwise.
//
// State, talking to the server, logging in, starting up, and the live connection.
// Part of Peiskos's client: plain scripts that index.html loads in order, sharing one global scope.
'use strict';

// Older iPhones and iPads (Safari before 15.4) don't have these two.
for (const [name, fn] of Object.entries({
  at(i) { i = Math.trunc(i) || 0; return this[i < 0 ? this.length + i : i]; },
  findLast(fn) { for (let i = this.length - 1; i >= 0; i--) if (fn(this[i], i, this)) return this[i]; },
})) if (!Array.prototype[name]) Object.defineProperty(Array.prototype, name, { value: fn, writable: true, configurable: true });

// A game popped out into its own window (game-popout.js) takes its part of the page along, so
// lookups find it there too, and page-wide listeners added with onDocs hear that window as well.
let gatheredNote = null; // the "friends are at the fire" notice, while it's up
let gamePop = null; // { kind, win, doc, ... } while one is out
const $ = (sel) => document.querySelector(sel) ?? gamePop?.doc.querySelector(sel) ?? null;
// With a larger text size (theme.js zooms the page) an element's box and the window's size come in
// other pixels than style.left and offsetWidth. Anything placed by hand goes through these three.
const pageWidth = () => innerWidth / (window.uiZoom?.page ?? 1);
const pageHeight = () => innerHeight / (window.uiZoom?.page ?? 1);
function boxOf(el) {
  const r = el.getBoundingClientRect(), z = window.uiZoom?.box ?? 1;
  return { left: r.left / z, right: r.right / z, top: r.top / z, bottom: r.bottom / z, width: (r.right - r.left) / z, height: (r.bottom - r.top) / z };
}
const docListeners = [];
function onDocs(type, fn, options) {
  docListeners.push([type, fn, options]);
  document.addEventListener(type, fn, options);
  gamePop?.doc.addEventListener(type, fn, options);
}
const isDesktop = location.protocol === 'file:';
// The Android and iPhone apps carry their own copy of this page too, so like the desktop app
// they talk to a server somewhere else.
const isPhoneApp = !!window.Capacitor?.isNativePlatform?.();
const isApp = isDesktop || isPhoneApp;

// Display settings that scripts check as well as the stylesheet (theme.js sets both on the page).
/** Low resource mode: less drawing, lighter calls. Chosen under Display. */
const lowPower = () => document.documentElement.dataset.power === 'low';
/** Less motion: chosen in Peiskos (or brought by low resource mode), or asked for by the system. */
const lessMotion = () => {
  const m = document.documentElement.dataset.motion;
  return m === 'reduce' || (m !== 'full' && matchMedia('(prefers-reduced-motion: reduce)').matches);
};

// Crashes in the app are sent to the server (a few per visit), where whoever runs it sees them
// on the admin page. Just the error and where it happened; nothing you typed.
let errorsSent = 0;
function reportError(error, where) {
  let base = '';
  try { base = state.serverUrl; } catch {} // not set up yet
  if (errorsSent >= 5 || !base) return;
  const message = String(error?.message ?? error ?? '').slice(0, 500);
  if (!message || /ResizeObserver loop|Script error\.?$/.test(message)) return; // harmless browser noise
  if (error?.name === 'AbortError') return; // something we stopped on purpose, like a search you typed past
  errorsSent++;
  fetch(base + '/api/errors', {
    method: 'POST',
    headers: { 'content-type': 'application/json', ...(state.token ? { authorization: 'Bearer ' + state.token } : {}) },
    body: JSON.stringify({ message, stack: String(error?.stack ?? '').slice(0, 4000), where, app: `${isDesktop ? 'Desktop app' : isPhoneApp ? 'Phone app' : 'Web'} · ${navigator.userAgent}` }),
  }).catch(() => {});
}
window.addEventListener('error', (e) => reportError(e.error ?? e.message, `${e.filename?.split('/').pop() ?? ''}:${e.lineno ?? ''}`));
window.addEventListener('unhandledrejection', (e) => {
  // Failed requests already show their own message, and a dropped connection isn't a crash.
  if (e.reason instanceof TypeError && /fetch|network/i.test(e.reason.message)) return;
  if (e.reason?.handled) return;
  reportError(e.reason, 'promise');
});

const pageStore = {
  get: (k) => { try { return localStorage.getItem(k); } catch { return null; } },
  set: (k, v) => { try { v == null ? localStorage.removeItem(k) : localStorage.setItem(k, v); } catch {} },
};
// The desktop app keeps logins in the system's locked storage where it can (see desktop/secrets.js),
// since the page's own storage is a plain file other programs could read. Ones saved before move there.
const LOGIN_KEYS = new Set(['token', 'accounts']);
const lockedStore = window.burrowDesktop?.secrets?.available() ? window.burrowDesktop.secrets : null;
const store = {
  get: (k) => {
    if (!lockedStore || !LOGIN_KEYS.has(k)) return pageStore.get(k);
    const old = pageStore.get(k);
    if (old != null && lockedStore.set(k, old)) pageStore.set(k, null);
    return lockedStore.get(k) ?? pageStore.get(k);
  },
  set: (k, v) => {
    if (!lockedStore || !LOGIN_KEYS.has(k)) return pageStore.set(k, v);
    if (lockedStore.set(k, v)) pageStore.set(k, null);
    else pageStore.set(k, v);
  },
};

// The desktop and phone apps connect to Peiskos's own server without asking; "Use a different server" on
// the login screen picks another. Logins saved under the server's old address move to the new one.
const DEFAULT_SERVER = 'https://peiskos.app';
const OLD_ADDRESS = 'https://newburrow.duckdns.org';
if (isApp) {
  if (store.get('serverUrl') === OLD_ADDRESS) store.set('serverUrl', DEFAULT_SERVER);
  const saved = store.get('accounts');
  if (saved?.includes(OLD_ADDRESS)) store.set('accounts', saved.replaceAll(`"${OLD_ADDRESS}"`, `"${DEFAULT_SERVER}"`));
}

const state = {
  serverUrl: isApp ? store.get('serverUrl') || DEFAULT_SERVER : location.origin,
  token: store.get('token'),
  me: null,
  servers: new Map(),       // id -> { id, name, kind, ownerId, inviteCode, channels, members }; DMs are kind 'dm'
  serverOrder: [],          // burrow ids, in the order they're shown
  favorites: [],            // up to 5 burrow ids kept in the top bar, in order
  folders: [],              // your own folders of burrows: { id, name, serverIds }
  pendingInvite: null,      // an invite link this page was opened with, shown once you're in
  dmOrder: [],              // direct message conversation ids, most recent first
  inDms: false,             // showing direct messages instead of a burrow
  serverId: Number(store.get('lastServer')) || null,
  channelId: null,
  lastChannel: JSON.parse(store.get('lastChannel') || '{}'), // serverId -> channelId
  messages: [],             // messages in the open channel, oldest first
  reachedStart: false,
  reachedEnd: true,         // the newest message is loaded (false after jumping back to an old one)
  loadingOlder: false,
  loadingNewer: false,
  newFrom: null,            // the "New" line goes after this message id (where you'd read up to when you opened the room)
  unreadAtOpen: null,       // { count, mentions } unread when you opened the room, for the bar at the top
  holdUnread: null,         // a room you marked unread: it stays unread while you're still in it
  threadParent: null,       // the message an open thread started from
  saved: new Map(),         // message id -> { savedAt, remindAt, reminded }: your saved messages
  scheduled: [],            // your messages waiting to be sent
  typing: new Map(),        // channelId -> Map(username -> timer)
  ws: null,
  wsRetry: 0,
  wsRestartUntil: 0,        // the server said it's restarting: reconnect quickly until then
  voiceEnabled: false,      // the server has LiveKit set up
  maxUploadBytes: 0,        // 0 = uploads are off on this server
  gifsEnabled: false,       // the server has a KLIPY key for the GIF picker
  replyTo: null,            // the message the composer is replying to
  pending: [],              // files attached to the composer: { file, previewUrl, progress, attachment, error, done }
  voice: null,              // { channelId, room, muted } while in a voice room
  rejoin: null,             // { channelId, muted, deafened, tries, timer } while getting back into voice
  speaking: new Set(),      // user ids talking right now in our voice room
  mutedInVoice: new Set(),  // user ids muted in our voice room
  sharing: new Map(),       // user id -> { camera, screen } in our voice room
  stageOpen: false,         // showing the Campfire (or its video) instead of the chat
  stageShow: 'fire',        // 'fire': everyone around the fire; 'video': the video grid
  leftGame: null,           // the game ('game', 'casino', 'fishing' or 'theater') you closed the stage on, for "Back to the game"
  fireside: { channelId: null, messages: [], unread: 0 }, // the voice room's own chat, while you're in it
  firesideOpen: false,      // on narrow screens the fireside chat opens over the fire
  avatars: new Map(),       // user id -> profile picture path (or null), kept current by user_updated events
};

// ---------------------------------------------------------------- API

// Opening Peiskos asks for everything it will need at once, instead of one answer after another.
// api() takes an answer from here the first time it asks for that address.
const prefetched = new Map();
function prefetch(paths) {
  for (const path of paths) {
    const res = fetch(state.serverUrl + path, { headers: { authorization: 'Bearer ' + state.token } });
    res.catch(() => {});
    prefetched.set(path, res);
  }
}
// What opening Peiskos needs first: who you are, your hearths and conversations, and the room you were last in.
function startPaths() {
  const room = state.lastChannel[state.serverId];
  return ['/api/me', '/api/config', '/api/servers', '/api/dms', '/api/me/favorites', '/api/drafts', '/api/me/saved', '/api/me/scheduled', '/api/friends',
    ...(room ? [`/api/channels/${room}/messages?limit=50`] : [])];
}
// In a browser they're asked for right here, while the rest of the app's scripts are still
// downloading, so the answers are usually waiting by the time the app starts. (The apps carry
// their scripts with them, and check the server's address first.)
let prefetchedAs = null; // the login those early answers are for
if (!isApp && state.token && !new URLSearchParams(location.search).has('reset')) {
  prefetchedAs = state.token;
  prefetch(startPaths());
}

async function api(path, { method = 'GET', body, timeout } = {}, retried = false) {
  const ask = () => fetch(state.serverUrl + path, {
    method,
    headers: {
      ...(body ? { 'content-type': 'application/json' } : {}),
      ...(state.token ? { authorization: 'Bearer ' + state.token } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
    // A request on a dead network can hang for minutes; with a timeout it fails like any other.
    ...(timeout ? { signal: AbortSignal.timeout(timeout) } : {}),
  });
  const early = method === 'GET' && !retried ? prefetched.get(path) : null;
  if (early) prefetched.delete(path);
  const res = await (early ? early.catch(ask) : ask());
  if (res.redirected) adoptOrigin(res.url);
  if (res.redirected && res.status === 401 && !retried) return api(path, { method, body, timeout }, true);
  const data = await res.json().catch(() => ({}));
  if (res.status === 401 && state.token && path !== '/api/login') logout(false);
  if (!res.ok) throw Object.assign(new Error(data.error || `Request failed (${res.status})`), { status: res.status });
  return data;
}

// The server can move us, usually from http:// to https:// behind Caddy. Browsers drop
// the login header on that hop and refuse it entirely for JSON requests, so follow it
// once with a plain request and remember where we landed.
function adoptOrigin(url) {
  const origin = new URL(url).origin;
  if (!state.serverUrl || origin === new URL(state.serverUrl).origin) return;
  state.serverUrl = origin;
  if (isApp) store.set('serverUrl', origin);
}

async function resolveServerUrl() {
  if (!isApp || !state.serverUrl) return;
  try {
    const res = await fetch(state.serverUrl + '/api/config');
    if (res.redirected) adoptOrigin(res.url);
  } catch {}
}

// ---------------------------------------------------------------- auth screen

// A signup link from whoever runs the server: /?signup=… opens the register form, no code needed.
let signupLink = isApp ? null : new URLSearchParams(location.search).get('signup');
// Which card the login screen shows: see PHASES.auth in phases.js. #auth carries it as data-phase.
const AUTH_CARDS = { login: 'auth-form', register: 'auth-form', reset: 'reset-form', resetCode: 'reset-form', twoStep: 'two-step-form', resetLink: 'link-form', in: 'auth-form' };
// A hearth invite this page was opened with that works (its code), which also lets them sign up.
let authInviteOk = null;
let authForm = signupLink ? 'register' : 'login'; // whichever of the two forms was showing last, to come back to
const authPhase = phaseMachine('auth', authForm, {
  el: () => $('#auth'),
  onChange: (phase) => {
    if (phase === 'login' || phase === 'register') authForm = phase;
    showAuthCard(AUTH_CARDS[phase]);
  },
});

async function showAuth() {
  $('#app').classList.add('hidden');
  $('#auth').classList.remove('hidden');
  if (authPhase.is('in')) authPhase.to(authForm);
  const otherServer = isApp && state.serverUrl !== DEFAULT_SERVER;
  $('#server-url-row').classList.toggle('hidden', !otherServer);
  $('#other-server-row').classList.toggle('hidden', !isApp || otherServer);
  $('#server-url').value = state.serverUrl;
  showServerUrlNote();
  if (!isApp && !/Android|iPhone|iPad/.test(navigator.userAgent)) showDesktopDownloads();
  if (!isApp && /Android/.test(navigator.userAgent)) showAndroidDownload();
  renderAuthMode();
  showAuthInvite();
  showAccountsOnLogin();
  if (resetLinkToken && !isApp) showResetLink();
}

// Macs: Apple chips (M1 and later) by default, and a separate build for older Intel Macs.
const DOWNLOAD_ENDS = { win: '.exe', mac: '-arm64.dmg', intel: '-x64.dmg', linux: '.AppImage', android: '.apk' };
/** The latest release from GitHub, as a function that finds its download for 'win', 'mac', 'intel', 'linux' or 'android'. */
function latestDownloads() {
  return fetch('https://api.github.com/repos/HaxMarris/peiskos/releases/latest')
    .then((r) => (r.ok ? r.json() : null))
    .then((release) => {
      const assets = release?.assets ?? [];
      return (os) => assets.find((f) => f.name.endsWith(DOWNLOAD_ENDS[os])) ?? (os === 'mac' ? assets.find((f) => f.name.endsWith('.dmg')) : null) ?? null;
    });
}

// Download buttons for the desktop app, on the web only. They open the latest release page,
// and point straight at each installer once GitHub says what the files are called.
let desktopLinksLoaded = false;
function showDesktopDownloads() {
  const box = $('#get-desktop');
  box.classList.remove('hidden');
  const ua = navigator.userAgent;
  const mine = /Windows/.test(ua) ? 'win' : /Mac/.test(ua) && !/iPhone|iPad/.test(ua) && navigator.maxTouchPoints < 2 ? 'mac'
    : /Linux/.test(ua) && !/Android/.test(ua) ? 'linux' : null;
  // One clear button for this computer, with the others a click away.
  const own = box.querySelector(`a[data-os="${mine}"]`);
  const others = !own || box.classList.contains('show-all');
  $('#get-mine').classList.toggle('hidden', !own || others);
  $('#get-desktop-title').classList.toggle('hidden', !!own && !others);
  box.querySelector('.get-desktop-row').classList.toggle('hidden', !others);
  $('#get-other-row').classList.toggle('hidden', others);
  if (own) {
    $('#get-mine').replaceChildren(own.querySelector('svg').cloneNode(true), `Download for ${own.textContent.trim()}`);
    $('#get-mine').href = own.href;
  }
  if (desktopLinksLoaded) return;
  desktopLinksLoaded = true;
  latestDownloads()
    .then((find) => {
      for (const a of box.querySelectorAll('a[data-os]')) {
        const file = find(a.dataset.os);
        if (file) a.href = file.browser_download_url;
        if (file && a.dataset.os === mine) $('#get-mine').href = file.browser_download_url;
      }
      const intel = find('intel');
      $('#get-intel-mac').classList.toggle('hidden', !intel || mine !== 'mac');
      if (intel) $('#get-intel-mac a').href = intel.browser_download_url;
    })
    .catch(() => {});
}

$('#get-other').onclick = (e) => {
  e.preventDefault();
  $('#get-desktop').classList.add('show-all');
  showDesktopDownloads();
};

// On an Android phone, the Android app instead, once a release has one.
let androidLinkLoaded = false;
function showAndroidDownload() {
  if (androidLinkLoaded) return;
  androidLinkLoaded = true;
  fetch('https://api.github.com/repos/HaxMarris/peiskos/releases/latest')
    .then((r) => (r.ok ? r.json() : null))
    .then((release) => {
      const apk = release?.assets?.find((f) => f.name.endsWith('.apk'));
      if (!apk) return;
      $('#get-android a').href = apk.browser_download_url;
      $('#get-android').classList.remove('hidden');
    })
    .catch(() => {});
}

const SIGNUP_HINT = 'You log in with your username, and friends can find you by it. You can show another name later.';
async function renderAuthMode() {
  const registering = authPhase.is('register');
  $('#auth-title').textContent = registering ? 'Create your account' : 'Welcome back';
  $('#auth-subtitle').textContent = registering ? SIGNUP_HINT : '';
  $('#auth-submit').textContent = registering ? 'Create account' : 'Log in';
  $('#auth-toggle').textContent = registering ? 'Already have an account? Log in' : 'Need an account? Create one';
  $('#password').autocomplete = registering ? 'new-password' : 'current-password';
  $('#password').placeholder = registering ? 'At least 8 characters' : '';
  // Older passwords can be shorter, so only new ones are held to it.
  if (registering) $('#password').minLength = 8;
  else $('#password').removeAttribute('minlength');
  $('#auth-error').textContent = '';
  const invited = registering && !!state.pendingInvite && authInviteOk === state.pendingInvite;
  let linksOnly = false;
  let canEmail = false;
  if (state.serverUrl) {
    try {
      const config = await api('/api/config');
      canEmail = !!config.email;
      if (registering && !signupLink && !invited) linksOnly = !!config.signupLinksOnly;
    } catch {}
  }
  // The form may have changed while that was loading (an invite opens Create your account): the
  // newer call sets the rows.
  if (registering !== authPhase.is('register')) return;
  // Where signing up needs an invite, one can be pasted (the apps aren't opened by every link).
  $('#reg-code-row').classList.toggle('hidden', !linksOnly);
  if (registering && (signupLink || invited)) $('#auth-subtitle').textContent = `You've been invited. ${SIGNUP_HINT}`;
  if (linksOnly) $('#auth-subtitle').textContent = 'Signing up here needs an invite to a hearth, or a signup link from whoever runs this Peiskos.';
  // Where the server can send email: an address when signing up, and "Forgot your password?" when logging in.
  $('#email-row').classList.toggle('hidden', !registering || !canEmail);
  $('#signup-email').required = registering && canEmail;
  $('#forgot-row').classList.toggle('hidden', registering || !canEmail);
  $('#passkey-login').classList.toggle('hidden', registering || !passkeysWork());
  renderLegalRow();
}

// The privacy policy and terms live on the server (they name whoever runs it), so app stores and
// people signing up can read them.
const legalUrl = (page) => `${state.serverUrl.replace(/\/$/, '')}/${page}`;
function renderLegalRow() {
  const registering = authPhase.is('register');
  const row = $('#legal-row');
  const foot = $('#legal-foot');
  // Signing up is agreeing, so it's said above the button; logging in only links them, at the bottom.
  row.classList.toggle('hidden', !state.serverUrl || !registering);
  foot.classList.toggle('hidden', !state.serverUrl || registering);
  if (!state.serverUrl) return;
  const href = (page) => legalUrl(page).replace(/[&"<>]/g, (c) => `&#${c.charCodeAt(0)};`);
  const link = (page, text) => `<a href="${href(page)}" target="_blank" rel="noopener">${text}</a>`;
  if (registering) row.innerHTML = `By creating an account you agree to the ${link('terms', 'Terms')} and ${link('privacy', 'Privacy policy')}, and confirm you're 13 or older.`;
  else foot.innerHTML = `${link('privacy', 'Privacy policy')} · ${link('terms', 'Terms')}`;
}

// ---- forgot your password: a code to your confirmed email, then a new password

function showReset(on) {
  authPhase.to(on ? 'reset' : authForm);
  $('#reset-step2').classList.add('hidden');
  $('#reset-resend').classList.add('hidden');
  $('#reset-submit').textContent = 'Email me a code';
  $('#reset-subtitle').textContent = 'Peiskos emails a code to the address you confirmed in your account settings.';
  $('#reset-error').textContent = '';
  if (on) {
    $('#reset-username').value = $('#username').value.trim();
    ($('#reset-username').value ? $('#reset-submit') : $('#reset-username')).focus();
  }
}
$('#forgot-link').addEventListener('click', (e) => { e.preventDefault(); showReset(true); });
$('#reset-back').addEventListener('click', (e) => { e.preventDefault(); showReset(false); });
async function sendResetCode() {
  const { minutes } = await api('/api/password/forgot', { method: 'POST', body: { username: $('#reset-username').value.trim() } });
  authPhase.to('resetCode');
  $('#reset-step2').classList.remove('hidden');
  $('#reset-resend').classList.remove('hidden');
  $('#reset-submit').textContent = 'Set new password';
  $('#reset-subtitle').textContent = `If that account has a confirmed email, a code is on its way. It works for ${minutes} minutes. Check your spam folder too.`;
  $('#reset-code').focus();
}
$('#reset-resend').addEventListener('click', async (e) => {
  e.preventDefault();
  try { await sendResetCode(); $('#reset-error').textContent = ''; } catch (err) { $('#reset-error').textContent = err.message; }
});
$('#reset-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  $('#reset-error').textContent = '';
  $('#reset-submit').disabled = true;
  try {
    if (authPhase.is('reset')) return await sendResetCode();
    const result = await api('/api/password/reset', {
      method: 'POST',
      body: { username: $('#reset-username').value.trim(), code: $('#reset-code').value.trim(), newPassword: $('#reset-password').value },
    });
    $('#reset-code').value = $('#reset-password').value = '';
    showReset(false);
    if (await finishLogin(result)) toast('Password changed. Your other devices were logged out.');
  } catch (err) {
    $('#reset-error').textContent = authErrorText(err);
  } finally {
    $('#reset-submit').disabled = false;
  }
});

$('#auth-toggle').addEventListener('click', (e) => {
  e.preventDefault();
  authPhase.to(authPhase.is('register') ? 'login' : 'register');
  renderAuthMode();
});

$('#other-server').addEventListener('click', (e) => {
  e.preventDefault();
  $('#other-server-row').classList.add('hidden');
  $('#server-url-row').classList.remove('hidden');
  $('#server-url').select();
  $('#server-url').focus();
});

$('#server-url').addEventListener('change', () => {
  state.serverUrl = normalizeServerUrl($('#server-url').value);
  showServerUrlNote();
  renderAuthMode();
});

// Typed without http:// or https://? Public names get https://; local addresses
// (localhost, an IP, a .local name, or anything with a :port) get http://.
const isLocalHost = (host) => /^(localhost|\d{1,3}(\.\d{1,3}){3}|\[[0-9a-f:]+\])(:\d+)?$/i.test(host) || /\.local(:\d+)?$/i.test(host) || /:\d+$/.test(host);
function normalizeServerUrl(v) {
  v = v.trim().replace(/\/+$/, '');
  if (!v || /^https?:\/\//i.test(v)) return v;
  return (isLocalHost(v.split('/')[0]) ? 'http://' : 'https://') + v;
}

// Under the address: phones can't use http:// at all (Android and iOS both refuse it), and on the
// desktop a password sent to a public http:// address crosses the internet unencrypted.
function showServerUrlNote() {
  const url = isApp ? normalizeServerUrl($('#server-url').value) : '';
  const http = /^http:\/\//i.test(url);
  const note = !http ? '' : isPhoneApp ? 'The phone app only works with https:// addresses.'
    : isLocalHost(url.slice(7).split('/')[0]) ? '' : 'This address is not encrypted. Your password would be sent as plain text.';
  $('#server-url-note').textContent = note;
  $('#server-url-note').classList.toggle('hidden', !note);
}

// A request that never got an answer. Chrome says "Failed to fetch", Safari and the iPhone app
// "Load failed", Firefox "NetworkError when attempting to fetch resource."
function authErrorText(err) {
  if (!(err instanceof TypeError) || !/fetch|load failed|network/i.test(err.message)) return err.message;
  if (isPhoneApp && /^http:/i.test(state.serverUrl || '')) return 'The phone app only works with https:// addresses.';
  return "Couldn't reach that server.";
}

$('#auth-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  if (isApp) state.serverUrl = normalizeServerUrl($('#server-url').value) || DEFAULT_SERVER;
  $('#auth-submit').disabled = true;
  const registering = authPhase.is('register');
  try {
    await resolveServerUrl();
    const body = { username: $('#username').value.trim(), password: $('#password').value };
    if (registering && !$('#email-row').classList.contains('hidden')) body.email = $('#signup-email').value.trim();
    if (registering) {
      // The invite this page was opened with, or one pasted: a whole signup or invite link, or an
      // invite's code on its own. (Older servers read the box as their registration code.)
      const box = $('#reg-code').value.trim();
      const pastedSignup = /[?&]signup=([\w-]+)/.exec(box)?.[1];
      const pastedInvite = /(?:\/invite\/|[?&]invite=)([\w-]{1,32})/.exec(box)?.[1] ?? (/^[\w-]{1,32}$/.test(box) ? box : null);
      if (box) body.registrationCode = box;
      if (signupLink || pastedSignup) body.signupLink = signupLink || pastedSignup;
      if (state.pendingInvite || pastedInvite) body.inviteCode = state.pendingInvite || pastedInvite;
    }
    const result = await api(registering ? '/api/register' : '/api/login', { method: 'POST', body });
    $('#password').value = '';
    if (registering && signupLink) { signupLink = null; history.replaceState(null, '', location.pathname); }
    if (registering) store.set('welcome', '1');
    // Signing up with an invite already put them in its hearth: open it rather than ask to join.
    if (result.joinedServerId) state.pendingInvite = null;
    if ((await finishLogin(result)) && state.servers.has(result.joinedServerId)) selectServer(result.joinedServerId);
  } catch (err) {
    $('#auth-error').textContent = authErrorText(err);
  } finally {
    $('#auth-submit').disabled = false;
  }
});

// A login that passed: straight in, or on to the code from their authenticator app first.
// Returns true once they're in.
let twoStepTicket = null;
async function finishLogin(result) {
  if (result.twoStep) {
    twoStepTicket = result.ticket;
    authPhase.to('twoStep');
    $('#two-step-code').value = '';
    $('#two-step-error').textContent = '';
    $('#two-step-code').focus();
    return false;
  }
  state.token = result.token;
  state.me = result.user;
  store.set('token', result.token);
  store.set('serverUrl', state.serverUrl);
  authPhase.to(authForm);
  await enterApp();
  return true;
}
// One card on the login screen at a time.
function showAuthCard(id) {
  for (const f of ['auth-form', 'reset-form', 'two-step-form', 'link-form']) $('#' + f).classList.toggle('hidden', f !== id);
}
$('#two-step-back').addEventListener('click', (e) => { e.preventDefault(); twoStepTicket = null; authPhase.to(authForm); });
$('#two-step-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  $('#two-step-error').textContent = '';
  $('#two-step-submit').disabled = true;
  try {
    const result = await api('/api/login/two-step', { method: 'POST', body: { ticket: twoStepTicket, code: $('#two-step-code').value.trim() } });
    twoStepTicket = null;
    await finishLogin(result);
  } catch (err) {
    $('#two-step-error').textContent = err.message;
    if (/Log in again/.test(err.message)) setTimeout(() => { if (authPhase.is('twoStep')) authPhase.to(authForm); }, 1500);
  } finally {
    $('#two-step-submit').disabled = false;
  }
});

// Passkeys: Face ID, Windows Hello, a phone or a security key. Web only: the desktop app
// runs from a file, which passkeys can't belong to.
const b64u = {
  from: (s) => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0)).buffer,
  to: (buf) => btoa(String.fromCharCode(...new Uint8Array(buf))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, ''),
};
const passkeysWork = () => !isApp && !!window.PublicKeyCredential && window.isSecureContext;
$('#passkey-login').addEventListener('click', async () => {
  $('#auth-error').textContent = '';
  try {
    const o = await api('/api/login/passkey/options', { method: 'POST', body: {} });
    const cred = await navigator.credentials.get({
      publicKey: { challenge: b64u.from(o.challenge), rpId: o.rpId, userVerification: o.userVerification, timeout: o.timeout, allowCredentials: [] },
    });
    if (!cred) return;
    const r = cred.response;
    const result = await api('/api/login/passkey', {
      method: 'POST',
      body: { id: o.id, credential: { id: cred.id, response: { clientDataJSON: b64u.to(r.clientDataJSON), authenticatorData: b64u.to(r.authenticatorData), signature: b64u.to(r.signature) } } },
    });
    await finishLogin(result);
  } catch (err) {
    if (err.name === 'NotAllowedError' || err.name === 'AbortError') return; // closed the prompt
    $('#auth-error').textContent = authErrorText(err);
  }
});

// A reset link from whoever runs the server: /?reset=…
let resetLinkToken = new URLSearchParams(location.search).get('reset');
async function showResetLink() {
  authPhase.to('resetLink');
  $('#link-error').textContent = '';
  try {
    const { username } = await api(`/api/password/link?token=${encodeURIComponent(resetLinkToken)}`);
    $('#link-username').value = username;
    $('#link-subtitle').textContent = `Choose a new password for ${username}. You'll be logged out everywhere else.`;
    $('#link-password').focus();
  } catch (err) {
    $('#link-subtitle').textContent = err.message;
    $('#link-submit').disabled = true;
  }
}
const forgetResetLink = () => { resetLinkToken = null; history.replaceState(null, '', location.pathname); };
$('#link-back').addEventListener('click', (e) => { e.preventDefault(); forgetResetLink(); authPhase.to(authForm); });
$('#link-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  $('#link-error').textContent = '';
  $('#link-submit').disabled = true;
  try {
    const result = await api('/api/password/link', { method: 'POST', body: { token: resetLinkToken, newPassword: $('#link-password').value } });
    forgetResetLink();
    $('#link-password').value = '';
    if (await finishLogin(result)) toast('Password changed. Your other devices were logged out.');
  } catch (err) {
    $('#link-error').textContent = err.message;
  } finally {
    $('#link-submit').disabled = false;
  }
});

async function logout(callServer = true) {
  leaveVoice();
  // This device stops getting alerts for the account. The server drops it once the push service says it's gone.
  pushSubscription().then((sub) => sub?.unsubscribe()).catch(() => {});
  if (callServer) api('/api/logout', { method: 'POST' }).catch(() => {});
  forgetAccount();
  forgetOffline();
  state.token = null;
  state.me = null;
  store.set('token', null);
  // A reconnect that was waiting would open a second connection after the next login.
  clearTimeout(wsTimer);
  wsTimer = null;
  if (state.ws) { state.ws.onclose = null; state.ws.close(); state.ws = null; }
  connPhase.to('offline');
  // Whoever logs in next starts fresh, not in this account's room.
  state.channelId = null;
  state.messages = [];
  setReply(null);
  cancelRecording();
  dropTrays();
  lastSearch = null;
  $('#messages').replaceChildren();
  showAuth();
}
$('#logout').addEventListener('click', () => logout());

// ---------------------------------------------------------------- app bootstrap

async function enterApp() {
  // Early answers asked for as someone else (you logged in as another account since) aren't yours.
  if (prefetchedAs !== state.token) prefetched.clear();
  prefetchedAs = null;
  prefetch(startPaths().filter((path) => !prefetched.has(path)));
  try { await enterAppNow(); } finally { prefetched.clear(); }
}
async function enterAppNow() {
  state.me = await api('/api/me');
  state.folders = state.me.folders ?? [];
  $('#auth').classList.add('hidden');
  authPhase.to('in');
  $('#app').classList.remove('hidden');
  $('#me-name').textContent = state.me.displayName || state.me.username;
  state.avatars.set(state.me.id, state.me.avatar ?? null);
  setAvatar($('#me-avatar'), state.me.username, state.me.avatar);
  setAvatar($('#tab-avatar'), state.me.username, state.me.avatar);
  showView('rooms');
  // A new account asks during its welcome steps instead, with a word on why.
  if ('Notification' in window && Notification.permission === 'default' && store.get('welcome') !== '1') Notification.requestPermission();
  const config = await api('/api/config').catch(() => ({}));
  state.voiceEnabled = !!config.voice;
  state.jointFires = config.jointFires ?? null;
  state.maxUploadBytes = config.maxUploadBytes || 0;
  $('#mic-btn').classList.toggle('hidden', !state.maxUploadBytes || !navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === 'undefined');
  state.gifsEnabled = !!config.gifs;
  state.emailEnabled = !!config.email;
  state.tapesEnabled = !!config.tapes;
  $('#gif-btn').classList.toggle('hidden', !state.gifsEnabled);
  nudgeForEmail();
  renderMyStatus();
  syncAdminButton();
  await loadServers();
  connect();
  loadDrafts();
  loadSavedAndScheduled();
  loadFriends();
  openPendingInvite();
  startPush();
  openLinkedMessage();
  afterEnter();
  const newAccount = store.get('welcome') === '1';
  welcomeIfNew();
  showWhatsNew(newAccount);
}

async function loadServers() {
  const [list, dms, favs] = await Promise.all([
    api('/api/servers'), api('/api/dms'),
    api('/api/me/favorites').catch(() => ({ serverIds: [] })), // servers from before favorites
  ]);
  state.favorites = favs.serverIds;
  [...list, ...dms].forEach(rememberAvatars);
  state.servers = new Map([...list, ...dms].map((s) => [s.id, s]));
  // The list can be fetched a moment before this device's connection counts you as online.
  for (const s of state.servers.values()) for (const m of s.members ?? []) if (m.id === state.me?.id) m.online = true;
  state.serverOrder = list.map((s) => s.id);
  state.dmOrder = dms.map((s) => s.id);
  if (state.servers.has(state.serverId)) state.inDms = isDm(state.servers.get(state.serverId));
  else state.serverId = state.inDms ? state.dmOrder[0] ?? null : state.serverOrder[0] ?? null;
  renderServers();
  await selectServer(state.serverId, true);
}

/**
 * Back online in the same room: fetch the messages sent while you were away and add them below
 * the ones already on screen, instead of reloading the room and losing your place. The newest
 * ones already on screen come again too, so edits, deletions and reactions you missed show up.
 */
async function catchUpRoom() {
  const id = state.channelId;
  if (!id || !state.reachedEnd || !state.messages.length) return;
  const LIMIT = 100;
  const last = state.messages.at(-1).id;
  const from = state.messages.at(-Math.min(state.messages.length, 50)).id;
  const got = await api(`/api/channels/${id}/messages?limit=${LIMIT}&after=${from - 1}`);
  if (state.channelId !== id || state.messages.at(-1)?.id !== last) return;
  const byId = new Map(got.map((m) => [m.id, m]));
  // Everything from `from` up to the last one fetched is now known: missing means deleted.
  const upTo = got.length === LIMIT ? got.at(-1).id : Infinity;
  const before = state.messages.length;
  let changed = false;
  state.messages = state.messages.flatMap((m) => {
    if (m.id < from || m.id > upTo) return [m];
    const now = byId.get(m.id);
    if (!now) { changed = true; return []; }
    if (JSON.stringify(now) !== JSON.stringify(m)) changed = true;
    return [now];
  });
  if (state.messages.length !== before) changed = true;
  const fresh = got.filter((m) => m.id > last);
  if (changed) renderMessages();
  // Added one by one below what's there, so where you were reading stays put.
  for (const m of fresh) {
    state.messages.push(m);
    appendMessage(m);
  }
  // A long time away: the rest loads as you scroll down, like after jumping back in time.
  state.reachedEnd = got.length < LIMIT;
  renderPresentBar();
  updateUnreadBar();
  if (state.reachedEnd) markReadSoon();
}

// ---------------------------------------------------------------- websocket

// Where the live connection is: see PHASES.connection in phases.js. #conn-status carries it as data-phase.
const connPhase = phaseMachine('connection', 'offline', { el: () => $('#conn-status') });

function connect() {
  wsTimer = null;
  if (!state.token) return connPhase.to('offline');
  connPhase.to('connecting');
  const url = state.serverUrl.replace(/^http/, 'ws') + '/ws?token=' + encodeURIComponent(state.token);
  // Never two at once: an older one still open would deliver every event twice.
  if (state.ws) { state.ws.onclose = null; state.ws.onmessage = null; state.ws.close(); }
  const ws = new WebSocket(url);
  state.ws = ws;
  ws.onopen = () => {
    const wasRetry = state.wsRetry > 0;
    state.wsRetry = 0;
    state.wsRestartUntil = 0;
    connPhase.to('open');
    setConnected(true, 'Connected');
    // Dropping off took you out of any game at the fire (and ended it, if it was yours).
    gameConnectionLost();
    // The server forgets who's in voice when we drop off, so tell it again.
    if (state.voice) {
      ws.send(JSON.stringify({ type: 'voice_join', channelId: state.voice.channelId, ...voiceFlags() }));
      state.voice.toldTalking = undefined; // sitting down again starts out quiet
    }
    ifCasino(() => casinoReconnected());
    mapReconnected();
    // Dropping off ended your "is live" post; still sharing, it picks back up.
    if (state.voice?.room?.localParticipant?.isScreenShareEnabled) ws.send(JSON.stringify({ type: 'voice_live', live: true }));
    // So is whether you're away from this device, and what you're playing.
    if (idleSent) ws.send(JSON.stringify({ type: 'idle', idle: true }));
    if (sharedActivity) ws.send(JSON.stringify({ type: 'activity', name: sharedActivity }));
    flushOutbox();
    // Catch up on anything missed while disconnected.
    if (wasRetry) { loadServers().then(catchUpRoom).catch(() => {}); loadFriends(); }
  };
  ws.onmessage = (e) => {
    ws.heard = Date.now();
    const ev = JSON.parse(e.data);
    if (ev.type !== 'pong') handleEvent(ev);
    else if (state.ws === ws && connPhase.is('checking')) connPhase.to('open');
  };
  ws.onclose = (e) => {
    // The password was changed on another device, which signs this one out.
    if (e.code === 4001 && state.ws === ws) {
      logout(false);
      $('#auth-error').textContent = e.reason === 'Account deleted' ? 'Your account was deleted.'
        : e.reason === 'Signed out' ? 'This device was signed out from another one.' : 'Your password was changed, so please log in again.';
      return;
    }
    setConnected(false, 'Reconnecting…');
    if (state.ws !== ws) return;
    if (!state.token) return connPhase.to('offline');
    connPhase.to('waiting');
    // The server said it's restarting (an update): it's back in seconds, so keep trying every two
    // for a couple of minutes instead of backing off.
    if (e.code === 1012) state.wsRestartUntil = Date.now() + 120000;
    const restarting = Date.now() < (state.wsRestartUntil ?? 0);
    const delay = restarting ? 2000 : Math.min(30000, 1000 * 2 ** state.wsRetry);
    state.wsRetry++;
    clearTimeout(wsTimer);
    wsTimer = setTimeout(connect, delay);
  };
}
let wsTimer = null;

// A connection can die without closing (Wi-Fi switched, laptop slept), so the app checks it's still
// there now and then, and as soon as you come back to it. No answer in time and it reconnects.
function checkConnection() {
  const ws = state.ws;
  if (!ws || ws.readyState !== WebSocket.OPEN || connPhase.is('checking')) return;
  const asked = Date.now();
  connPhase.to('checking');
  ws.send(JSON.stringify({ type: 'ping' }));
  setTimeout(() => {
    if (state.ws !== ws) return;
    if (ws.readyState !== WebSocket.OPEN || ws.heard >= asked) {
      if (connPhase.is('checking')) connPhase.to('open'); // heard from it, just not a pong
      return;
    }
    // Closing a dead connection can hang, so don't wait for it to say it's closed.
    const closed = ws.onclose;
    ws.onclose = null;
    ws.close();
    closed?.({ code: 1006 });
  }, 8000);
}
setInterval(() => { if (Date.now() - (state.ws?.heard ?? 0) > 25000) checkConnection(); }, 25000);
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') checkConnection(); });
// The network's back (Wi-Fi rejoined, laptop woke up): reconnect now rather than waiting out the backoff.
window.addEventListener('online', () => {
  if (state.ws?.readyState === WebSocket.OPEN) return checkConnection();
  if (!connPhase.is('waiting') || !state.token) return;
  clearTimeout(wsTimer);
  wsTimer = null;
  connect();
});

function handleEvent(ev) {
  switch (ev.type) {
    case 'message': {
      const m = ev.message;
      const dm = state.dmOrder.find((id) => state.servers.get(id).channels.some((c) => c.id === m.channelId));
      if (dm) {
        const s = state.servers.get(dm);
        if (!m.parentId && !(s.last?.id > m.id))
          s.last = { id: m.id, authorId: m.authorId, text: (m.content ?? '').slice(0, 120), at: m.createdAt, files: m.attachments?.length ? 1 : 0 };
        state.dmOrder = [dm, ...state.dmOrder.filter((id) => id !== dm)];
        if (state.inDms) renderChannels();
      }
      const mine = m.authorId === state.me.id;
      const where = roomById(m.channelId);
      if (where) {
        const c = where.c;
        if (mine) Object.assign(c, { lastReadId: Math.max(c.lastReadId ?? 0, m.id), unread: 0, mentions: 0 });
        else if (m.id > (c.lastReadId ?? 0) && !isBlocked(m.authorId)) {
          c.unread = (c.unread ?? 0) + 1;
          if (isDm(where.s) || mentionsMe(m)) c.mentions = (c.mentions ?? 0) + 1;
        }
        if (where.thread) Object.assign(c, { count: (c.count ?? 0) + 1, lastAt: m.createdAt });
      }
      if (mine) confirmSending(m);
      if (m.channelId === state.channelId) {
        clearTyping(m.channelId, m.author);
        if (state.reachedEnd) {
          state.messages.push(m);
          appendMessage(m, { stick: mine });
          // Screen readers hear new messages from others in the room you're in (and nothing when
          // the whole room redraws, which a live message list would read out in full).
          if (!mine && !isBlocked(m.authorId)) $('#sr-announce').textContent = `${nameOf(m.authorId)}: ${plainText(m.content ?? '').slice(0, 300) || 'sent an attachment'}`;
          renderSeen();
          renderOutbox(); // anything still sending or waiting stays at the end
        } else if (mine) loadPresent();
        if (mine) { state.holdUnread = null; state.newFrom = null; state.unreadAtOpen = null; updateUnreadBar(); }
        markReadSoon();
      }
      if (!readingNow(m.channelId) || where?.thread) {
        renderServers();
        renderChannels();
      }
      if (mine) startSlowWait(m.channelId);
      if (!mine && !isBlocked(m.authorId) && (document.hidden || !readingNow(m.channelId)) && !quietFor(m) && !hushed()) {
        notify(m);
        playSound(soundPrefs.mention && (isDm(where?.s) || mentionsMe(m)) ? 'mention' : 'message');
      }
      break;
    }
    case 'draft':
      takeDraft(ev.channelId, ev.content, ev.updatedAt);
      break;
    case 'message_updated': {
      const i = state.messages.findIndex((x) => x.id === ev.message.id);
      if (i >= 0) state.messages[i] = ev.message;
      if (state.threadParent?.id === ev.message.id) { state.threadParent = ev.message; renderMessages(); }
      refreshLine(ev.message.id);
      for (const id of state.dmOrder) {
        const s = state.servers.get(id);
        if (s.last?.id === ev.message.id) { s.last.text = ev.message.content.slice(0, 120); if (state.inDms) renderChannels(); }
      }
      for (const x of state.messages)
        if (x.replyTo?.id === ev.message.id) { x.replyTo.content = ev.message.content.slice(0, 160); refreshLine(x.id); }
      break;
    }
    case 'message_deleted':
      for (const id of state.dmOrder) {
        const s = state.servers.get(id);
        if (s.last?.id === ev.id) { s.last = null; if (state.inDms) renderChannels(); }
      }
      if (state.replyTo?.id === ev.id) setReply(null);
      // Deleted somewhere else: nothing on screen changes, so nothing is redrawn.
      if (state.threadParent?.id !== ev.id && !state.messages.some((x) => x.id === ev.id || x.replyTo?.id === ev.id)) break;
      if (state.threadParent?.id === ev.id) state.threadParent = { deleted: true };
      state.messages = state.messages.filter((x) => x.id !== ev.id);
      for (const x of state.messages) if (x.replyTo?.id === ev.id) x.replyTo = { deleted: true };
      renderMessages();
      break;
    case 'reactions': {
      const m = state.messages.find((x) => x.id === ev.messageId);
      if (m) { m.reactions = ev.reactions; refreshLine(m.id); }
      break;
    }
    case 'server_updated': {
      rememberAvatars(ev.server);
      if (isDm(ev.server)) {
        addDm(ev.server);
        renderServers();
        if (state.inDms) renderChannels();
        // The header too: a group's name or photo may have changed.
        if (ev.server.id === state.serverId) { renderMembers(); renderSeen(); renderChatHeader(); }
        break;
      }
      const isNew = !state.servers.has(ev.server.id);
      const before = state.servers.get(ev.server.id);
      state.servers.set(ev.server.id, ev.server);
      if (isNew) state.serverOrder.push(ev.server.id);
      renderServers();
      leaveVoiceIfGone();
      if (state.voice && ev.server.channels.some((c) => c.id === state.voice.channelId)) { updateSpatial(); renderFire(); }
      // Someone in our voice room was removed from the burrow: new key, without them.
      if (state.voice?.crypto && ev.server.channels.some((c) => c.id === state.voice.channelId)
        && [...state.voice.crypto.pubs.keys()].some((id) => !ev.server.members.some((m) => String(m.id) === id))) keysChanged(state.voice);
      if (ev.server.id === state.serverId) {
        // The room we're in was deleted or made private without us.
        if (!state.inDms && !ev.server.channels.some((c) => c.id === state.channelId) && !ev.server.threads?.some((t) => t.id === state.channelId)) {
          // Say so, and keep what was being typed there, rather than dropping it without a word.
          const room = before?.channels.find((c) => c.id === state.channelId) ?? before?.threads?.find((t) => t.id === state.channelId);
          const draft = $('#composer-input').value.trim();
          if (room) toast(`#${room.name} was deleted, or you can no longer see it.${draft ? ' Your unsent message is kept for copying.' : ''}`,
            draft ? { timeout: 30000, action: 'Copy it', onAction: () => navigator.clipboard?.writeText(draft).catch(() => {}) } : { timeout: 8000 });
          selectServer(ev.server.id);
        }
        else { renderChannels(); renderMembers(); renderMessages(); renderChatHeader(); }
      }
      capsulesChanged();
      if (state.voice && ev.server.channels.some((c) => c.id === state.voice.channelId)) renderFire();
      break;
    }
    case 'capsule_opened':
      if (ev.fireId === null || state.voice?.channelId === ev.fireId) showCapsuleOpening(ev);
      break;
    case 'server_deleted': {
      // Deleted, or we were removed from it. Someone else doing it says so; your own leaving doesn't.
      const gone = state.servers.get(ev.serverId);
      if (gone && !isDm(gone) && gone.ownerId !== state.me.id && ev.reason) {
        const name = gone.name;
        toast(ev.reason === 'deleted' ? `${name} was deleted by its host.` : ev.reason === 'banned' ? `You were banned from ${name}.` : `You were removed from ${name}.`, { timeout: 12000 });
      }
      state.servers.delete(ev.serverId);
      state.favorites = state.favorites.filter((id) => id !== ev.serverId);
      state.serverOrder = state.serverOrder.filter((id) => id !== ev.serverId);
      state.dmOrder = state.dmOrder.filter((id) => id !== ev.serverId);
      leaveVoiceIfGone();
      if (state.serverId === ev.serverId) state.inDms ? openDms() : selectServer(state.serverOrder[0] ?? null);
      else { renderServers(); if (state.inDms) renderChannels(); }
      break;
    }
    case 'presence':
      for (const s of state.servers.values())
        for (const mem of s.members) if (mem.id === ev.userId) Object.assign(mem, { online: ev.online, status: ev.status, custom: ev.custom, activity: ev.activity });
      for (const list of Object.values(state.friends ?? {})) for (const f of list) if (f.id === ev.userId) Object.assign(f, { online: ev.online, status: ev.status, custom: ev.custom, activity: ev.activity });
      if (state.inDms) renderChannels(); // the online dots in the list of conversations
      if ($('#friends-panel')) renderFriendsPanel();
      if (ev.userId === state.me.id) Object.assign(state.me, { customStatus: ev.custom });
      renderMembers();
      break;
    case 'me_updated': {
      const blockedBefore = String(state.me.blockedIds ?? []);
      Object.assign(state.me, ev.me);
      renderMyStatus();
      syncAdminButton();
      $('#me-name').textContent = state.me.displayName || state.me.username;
      if (String(state.me.blockedIds ?? []) !== blockedBefore) renderMessages();
      break;
    }
    case 'typing':
      showTyping(ev.channelId, ev.username);
      break;
    case 'user_updated':
      applyUser(ev.user);
      break;
    case 'friends':
      setFriends(ev);
      break;
    case 'messages_purged':
      // Someone deleted their account and took their messages with them.
      if (ev.channelId === state.channelId) {
        state.messages = state.messages.filter((m) => m.authorId !== ev.userId);
        renderMessages();
      }
      break;
    case 'favorites':
      state.favorites = ev.serverIds;
      renderServers();
      break;
    case 'voice_state': {
      if (state.voice?.channelId === ev.channelId) voiceSounds(ev.channelId, ev.userIds);
      const listenedBefore = roomById(ev.channelId)?.c?.voiceListeners ?? [];
      for (const s of state.servers.values())
        for (const c of s.channels)
          if (c.id === ev.channelId)
            Object.assign(c, { voiceUsers: ev.userIds, voiceMuted: ev.muted, voiceDeafened: ev.deafened, voiceServerMuted: ev.serverMuted ?? [], voiceJoint: ev.joint, voiceListeners: ev.listeners ?? [] });
      nearbyStateChanged(ev, listenedBefore);
      checkRinging(ev.channelId, ev.userIds);
      recapVoiceState(ev);
      if (state.voice?.channelId === ev.channelId) updateSpatial();
      renderChannels();
      renderCallButton();
      syncPhoneCall(); // the call's Live Activity counts who's at the fire
      break;
    }
    case 'voice_move': {
      if (!state.voice) break;
      const to = roomById(ev.channelId)?.c;
      // Deafened counts as muted, so what you'd chosen before deafening is what's carried over.
      const { muted, deafened, mutedBeforeDeafen } = state.voice;
      joinVoice(ev.channelId, { muted: (deafened ? mutedBeforeDeafen : muted) || !!ev.afk, deafened });
      toast(ev.afk ? `You were away for a while, so you were moved to ${to?.name ?? 'the AFK fire'}.` : `${ev.by} moved you to ${to?.name ?? 'another fire'}.`);
      break;
    }
    case 'map_state':
    case 'map_move':
    case 'map_gone':
    case 'map_elsewhere':
    case 'map_talk':
      onMapEvent(ev);
      break;
    case 'cabins':
      onCabinsEvent(ev);
      break;
    case 'camp':
      onCampEvent(ev);
      break;
    case 'gifts':
      onGiftsEvent(ev);
      break;
    case 'gift_opened':
      onGiftOpened(ev);
      break;
    case 'around':
      onAroundEvent(ev);
      break;
    case 'around_alert':
      onAroundAlert(ev);
      break;
    case 'voice_elsewhere':
      // Sat down at a fire on another device, so this one gets up.
      if (state.voice) {
        leaveVoice();
        toast('You joined the fire on another device.');
      }
      break;
    case 'voice_kicked':
      if (state.voice) leaveVoice();
      toast(`${ev.by} took you out of the fire.`);
      break;
    case 'admin_reports':
      if (state.me) state.me.adminReports = ev.open;
      syncAdminButton();
      break;
    case 'reports': {
      const s = state.servers.get(ev.serverId);
      if (s) s.openReports = ev.open;
      break;
    }
    case 'server_muted': {
      const s = state.servers.get(ev.serverId);
      if (s) s.serverMuted = ev.muted;
      if (state.voice && fireServer()?.id === ev.serverId) applyServerMute(ev.muted);
      toast(ev.muted ? `A moderator muted you in ${s?.name ?? 'a hearth'}.` : `You can speak again in ${s?.name ?? 'the hearth'}.`);
      break;
    }
    case 'marshmallow':
      onMarshmallow(ev);
      break;
    case 'recap':
      onRecapShow(ev);
      break;
    case 'soundboard':
      onBoardSound(ev);
      break;
    case 'fire_react':
      onFireReact(ev);
      break;
    case 'fire_poke':
      onFirePoke(ev);
      break;
    case 'listen_state':
      onListenState(ev);
      break;
    case 'theater_state':
      onTheaterState(ev);
      break;
    case 'tape_state':
      onTapeState(ev);
      break;
    case 'tape_note':
      onTapeNote(ev);
      break;
    case 'tape_clip':
      onTapeClip(ev);
      break;
    case 'tape_ready':
      onTapeReady(ev);
      break;
    case 'game_state':
      onGameState(ev);
      break;
    case 'game_moved':
      if (gamePlay && state.voice?.channelId === ev.channelId) { toast('Your game moved to your other device.'); closeGame(); }
      break;
    case 'game_msg':
      onGameMessage(ev);
      break;
    case 'league_points':
      onLeaguePoints(ev);
      break;
    case 'puzzle_solved':
      onPuzzleSolved(ev);
      break;
    case 'fishing_dock':
      onFishingDock(ev);
      break;
    case 'fishing_cheer':
      onFishingCheer(ev);
      break;
    case 'poker':
      whenCasino(() => onCasinoPoker(ev));
      break;
    case 'case_battles':
      whenCasino(() => onCaseBattles(ev));
      break;
    case 'roulette':
      whenCasino(() => onCasinoRoulette(ev));
      break;
    case 'craps':
      whenCasino(() => onCasinoCraps(ev));
      break;
    case 'liars_dice':
      whenCasino(() => onLiarsDice(ev));
      break;
    case 'casino_tournaments':
      whenCasino(() => onCasinoTournaments(ev));
      break;
    case 'casino_tournament_missed':
      whenCasino(() => onTourneyMissed(ev));
      break;
    case 'casino_wallet':
      ifCasino(() => setWallet(ev.wallet, ev.serverId)); // opening the casino fetches it anyway
      break;
    case 'casino_pet':
      onCasinoPet(ev);
      break;
    case 'casino_backdrop':
      onCasinoBackdrop(ev);
      break;
    case 'casino_seat':
      onCasinoSeat(ev);
      break;
    case 'slot_spin':
      ifCasino(() => onSlotSpin(ev));
      break;
    case 'ring':
      onRing(ev);
      break;
    case 'ring_stop':
      if (ringing?.serverId === ev.serverId) stopRinging();
      break;
    case 'ring_declined':
      if (state.voice && roomById(state.voice.channelId)?.s?.id === ev.serverId) toast(`${ev.username} can't talk right now.`);
      break;
    case 'fireside_history':
      if (state.voice?.channelId !== ev.channelId) break;
      state.fireside = { channelId: ev.channelId, messages: ev.messages, unread: 0 };
      renderFireside();
      break;
    case 'fireside':
      if (state.voice?.channelId !== ev.channelId) break;
      if (state.fireside.channelId !== ev.channelId) state.fireside = { channelId: ev.channelId, messages: [], unread: 0 };
      state.fireside.messages.push(ev.message);
      if (state.fireside.messages.length > 100) state.fireside.messages.shift();
      if (ev.message.userId !== state.me.id && !firesideVisible()) state.fireside.unread++;
      renderFireside({ added: ev.message });
      break;
    case 'read': {
      const where = roomById(ev.channelId);
      if (!where) break;
      Object.assign(where.c, { lastReadId: ev.lastReadId, unread: ev.unread, mentions: ev.mentions });
      renderServers();
      renderChannels();
      break;
    }
    case 'dm_seen': {
      const s = state.servers.get(ev.serverId);
      if (s) s.seen = { userId: ev.userId, lastReadId: ev.lastReadId };
      if (ev.channelId === state.channelId) renderSeen();
      break;
    }
    case 'saved':
      if (ev.saved) state.saved.set(ev.messageId, ev.saved);
      else state.saved.delete(ev.messageId);
      break;
    case 'reminder':
      state.saved.set(ev.saved.messageId, ev.saved);
      showReminder(ev);
      break;
    case 'scheduled':
      state.scheduled = ev.items;
      renderScheduledNote();
      break;
    case 'scheduled_failed':
      toast(`A scheduled message couldn't be sent: ${ev.error}`, { timeout: 0, action: 'Copy its text', onAction: () => copied(ev.content) });
      break;
    case 'fire_gathered':
      // Friends sat down at a fire you're not at.
      if (state.voice || hushed()) break;
      gatheredNote?.remove();
      gatheredNote = toast(ev.text, { action: 'Join', onAction: () => joinVoice(ev.channelId), timeout: 15000 });
      if (document.hidden && 'Notification' in window && Notification.permission === 'granted')
        new Notification(ev.text).onclick = () => { window.focus(); selectServer(ev.serverId); };
      break;
    case 'error': {
      // Usually a message that couldn't be sent: slow mode, an archived room, and so on.
      const onFail = ev.nonce && unconfirmed.get(ev.nonce);
      if (!onFail) { toast(ev.error); break; }
      unconfirmed.delete(ev.nonce);
      onFail(new Error(ev.error));
      break;
    }
    case 'folders':
      state.folders = ev.folders;
      if ($('#switcher').dataset.open) renderSwitcher();
      break;
    case 'event_reminder':
      showEventReminder(ev);
      break;
    case 'meetup':
      onMeetup(ev);
      break;
  }
}

function notify(m) {
  const where = roomById(m.channelId);
  const server = where?.s;
  const channel = where?.c;
  // A direct message is always for you, like a mention.
  const mentioned = isDm(server) || mentionsMe(m);
  if (!mentioned && !document.hidden) return;
  if (!('Notification' in window) || Notification.permission !== 'granted') return;
  const who = authorName(m);
  const title = isDm(server) ? (server.group ? `${who} in ${dmTitle(server)}` : `${who} (direct message)`) : `${who} in ${channel?.name ?? 'Peiskos'}`;
  const body = plainText(m.content).slice(0, 200) || (m.poll ? `Poll: ${m.poll.question}` : m.live ? 'Is live, sharing their screen' : m.puzzle ? `Solved Kindling #${m.puzzle.number}` : m.sticker ? 'Sent a sticker' : 'Sent a file');
  const n = new Notification(title, { body, silent: !mentioned });
  n.onclick = () => { window.focus(); jumpTo(m.channelId, m.id); };
}
