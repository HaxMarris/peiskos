// The app itself, on phones, computers and the web: display settings (compact messages, text
// size, less motion), keyboard shortcuts and the quick switcher, screen reader and keyboard
// help, swipes on phones, working offline, installing on Android, sharing into Peiskos from
// other apps, and in the desktop app the tray, starting with the computer and several servers.
// Part of Peiskos's client: plain scripts that index.html loads in order, sharing one global scope.
'use strict';

// ---------------------------------------------------------------- display settings

const readDisplay = () => { try { return JSON.parse(store.get('display')) || {}; } catch { return {}; } };
function saveDisplay(change) {
  store.set('display', JSON.stringify({ ...readDisplay(), ...change }));
  window.applyDisplay?.();
}

const TEXT_SIZES = [80, 90, 100, 110, 125, 150];
function displaySettings() {
  const d = readDisplay();
  const size = Number(d.textSize) || 100;
  return `<h3>Display</h3>
    <label class="check"><input type="checkbox" id="display-compact" ${d.compact ? 'checked' : ''} /> Compact messages</label>
    <span class="small muted">Tighter lines with small pictures, so more fits on screen.</span>
    <label>Text size
      <select id="display-size">${TEXT_SIZES.map((n) => `<option value="${n}" ${n === size ? 'selected' : ''}>${n}%${n === 100 ? ' (normal)' : ''}</option>`).join('')}</select>
    </label>
    <span class="small muted">Makes everything in Peiskos bigger or smaller${isDesktop ? '. Ctrl+plus and Ctrl+minus work too.' : ', on this device.'}</span>
    <label>Motion
      <select id="display-motion" ${d.power === 'low' ? 'disabled title="Low resource mode keeps motion low."' : ''}>
        <option value="system" ${!d.motion ? 'selected' : ''}>Follow my system setting</option>
        <option value="reduce" ${d.motion === 'reduce' ? 'selected' : ''}>Less motion</option>
        <option value="full" ${d.motion === 'full' ? 'selected' : ''}>All animations</option>
      </select>
    </label>
    <label class="check"><input type="checkbox" id="display-power" aria-describedby="display-power-note" ${d.power === 'low' ? 'checked' : ''} /> Low resource mode</label>
    <span class="small muted" id="display-power-note">Uses less battery, processor and memory. The fire and map stop moving, spatial sound is off, and others' cameras come in at lower quality.</span>
    <label class="check"><input type="checkbox" id="display-seasons" ${d.seasons !== 'off' ? 'checked' : ''} /> Seasonal touches</label>
    <span class="small muted">Snow on the fire in winter, falling leaves in autumn, and something extra for the holidays.</span>`;
}
function wireDisplaySettings() {
  $('#display-compact').onchange = (e) => saveDisplay({ compact: e.target.checked });
  $('#display-size').onchange = (e) => saveDisplay({ textSize: Number(e.target.value) });
  $('#display-motion').onchange = (e) => saveDisplay({ motion: e.target.value === 'system' ? undefined : e.target.value });
  $('#display-power').onchange = (e) => { saveDisplay({ power: e.target.checked ? 'low' : undefined }); powerChanged(); };
  $('#display-seasons').onchange = (e) => { saveDisplay({ seasons: e.target.checked ? undefined : 'off' }); seasonLayer(); };
}

/** Low resource mode was turned on or off: what's already running follows (a game picks it up next time). */
function powerChanged() {
  const motion = $('#display-motion');
  if (motion) {
    motion.disabled = lowPower();
    motion.title = lowPower() ? 'Low resource mode keeps motion low.' : '';
  }
  mapDistanceBox();
  updateSpatial();
  allCameraQuality();
  const lp = state.voice?.room?.localParticipant;
  if (lp) applyShareMode(lp).catch((err) => console.warn('Share mode:', err));
  renderFire();
}

// Ctrl+plus, Ctrl+minus and Ctrl+0 in the desktop app (browsers zoom by themselves).
document.addEventListener('keydown', (e) => {
  if (!isDesktop || !(e.ctrlKey || e.metaKey) || e.altKey) return;
  const at = TEXT_SIZES.indexOf(Number(readDisplay().textSize) || 100);
  let next = null;
  if (e.key === '=' || e.key === '+') next = TEXT_SIZES[Math.min(TEXT_SIZES.length - 1, at + 1)];
  else if (e.key === '-') next = TEXT_SIZES[Math.max(0, at - 1)];
  else if (e.key === '0') next = 100;
  if (next == null) return;
  e.preventDefault();
  saveDisplay({ textSize: next });
});

// ---------------------------------------------------------------- the app: install, desktop settings, servers

function appSettings() {
  const desktop = window.burrowDesktop?.settings;
  const d = desktop?.get() ?? {};
  const mac = window.burrowDesktop?.platform === 'darwin';
  return `<h3>App</h3>
    ${desktop ? `<label class="check"><input type="checkbox" id="app-tray" ${d.closeToTray ? 'checked' : ''} /> Keep running in the ${mac ? 'menu bar' : 'tray'} when the window is closed</label>
    <span class="small muted">Messages and voice keep going, and a dot on the icon shows when something's unread. Quit from the icon's menu.</span>
    <label class="check"><input type="checkbox" id="app-login" ${d.openAtLogin ? 'checked' : ''} /> Start Peiskos when the computer starts</label>
    <span class="small muted">It opens quietly in the ${mac ? 'menu bar' : 'tray'}.</span>` : ''}
    <div><button type="button" class="btn secondary" id="app-shortcuts">Keyboard shortcuts</button></div>`;
}
function wireAppSettings() {
  const desktop = window.burrowDesktop?.settings;
  if (desktop) {
    $('#app-tray').onchange = (e) => desktop.set({ closeToTray: e.target.checked });
    $('#app-login').onchange = (e) => desktop.set({ openAtLogin: e.target.checked });
  }
  $('#app-shortcuts').onclick = openShortcuts;
}

// No "install this site" offer: the browser version installs as a bare browser window, not the
// real app. "Get the app" in your menu shows the real desktop and Android downloads instead
// (iPhones get the app through TestFlight, so it's hidden there).
window.addEventListener('beforeinstallprompt', (e) => e.preventDefault());
if (!isApp && !/iPhone|iPad/.test(navigator.userAgent) && !(/Mac/.test(navigator.userAgent) && navigator.maxTouchPoints > 1)) {
  $('#get-app-btn').classList.remove('hidden');
  $('#get-app-btn').onclick = openGetApp;
}
function openGetApp() {
  const releases = 'https://github.com/HaxMarris/peiskos/releases/latest';
  const ua = navigator.userAgent;
  const android = /Android/.test(ua);
  const mine = android ? 'android' : /Windows/.test(ua) ? 'win' : /Mac/.test(ua) ? 'mac' : /Linux/.test(ua) ? 'linux' : null;
  const names = { win: 'Windows', mac: 'Mac', linux: 'Linux', android: 'Android' };
  // The logos are the ones on the login screen's download buttons.
  const icon = (os) => $(`#get-desktop a[data-os="${os}"] svg`)?.outerHTML ?? '';
  const link = (os, label, cls) => `<a class="btn ${cls}" data-os="${os}" href="${releases}" target="_blank" rel="noopener">${icon(os)}${label}</a>`;
  modal(`<h2>Get the app</h2>
    <div class="get-desktop">
      ${mine ? link(mine, `Download for ${names[mine]}`, 'get-mine') : ''}
      ${android ? '<p class="muted small">Your phone may ask you to allow installing apps from your browser.</p>' : ''}
      ${android ? '' : `<div class="get-desktop-row">${['win', 'mac', 'linux'].map((os) => link(os, names[os], 'secondary')).join('')}</div>
      <p class="muted small get-intel hidden">Older Mac with an Intel chip? <a data-os="intel" href="${releases}" target="_blank" rel="noopener">Get the Intel version</a></p>
      <p class="muted small">On an Android phone? <a data-os="android" href="${releases}" target="_blank" rel="noopener">Get the Android app</a></p>`}
    </div>`, 'get-app');
  const card = $('#modal-card');
  latestDownloads()
    .then((find) => {
      for (const a of card.querySelectorAll('a[data-os]')) {
        const file = find(a.dataset.os);
        if (file) a.href = file.browser_download_url;
      }
      card.querySelector('.get-intel')?.classList.toggle('hidden', !find('intel') || mine !== 'mac');
    })
    .catch(() => {});
}

// A newer desktop app: a green button in the top bar, as in Discord, that restarts into it once
// you confirm. (An unsigned Mac build can't install it itself, so the button opens the download.)
const updates = window.burrowDesktop?.update;
function showUpdateButton(update) {
  if (!update) return;
  const btn = $('#update-btn');
  const label = update.install ? `Update to ${update.version}` : `Peiskos ${update.version} is out`;
  btn.title = label;
  btn.setAttribute('aria-label', label);
  btn.classList.remove('hidden');
  btn.onclick = async () => {
    const lines = await updateNews();
    modal(`<h2>Update Peiskos?</h2>
      ${lines.length ? `<h3>What's new in ${escapeHtml(update.version)}</h3>${whatsNewList(lines.slice(0, 8))}` : ''}
      <p class="muted">${update.install
        ? `Peiskos closes and opens again in a few seconds. If you're by a fire, you'll need to join it again.`
        : `Download version ${escapeHtml(update.version)} and install it over this one.`}</p>
      <div class="modal-row"><span class="spacer"></span><button type="button" class="btn secondary" data-close>Not now</button><button type="button" class="btn" id="update-go">${update.install ? 'Restart and update' : 'Download'}</button></div>`);
    $('#update-go').onclick = () => {
      // Read here, so not again once the new version opens. "Not now" leaves them for then.
      if (lines.length) store.set('whatsNewSeen', String(Math.max(Number(store.get('whatsNewSeen')) || 0, newsTotal + lines.length)));
      closeModal();
      updates.install();
    };
  };
}
if (updates) {
  showUpdateButton(updates.get());
  updates.onReady(showUpdateButton);
}

// The service worker: alerts while Peiskos is closed, the app's files for working offline, and
// things shared from other apps. (Only on the web; the desktop app has its files built in.)
if (!isApp && 'serviceWorker' in navigator && window.isSecureContext) navigator.serviceWorker.register('sw.js').catch(() => {});

// ---- several servers in the desktop app
//
// Each server you've logged in to is remembered (its address, your login and where you were),
// and switching reloads the app on the other one.

const readAccounts = () => { try { return JSON.parse(store.get('accounts')) || []; } catch { return []; } };
const saveAccounts = (list) => store.set('accounts', JSON.stringify(list));
const sameAccount = (a) => a.url === state.serverUrl && a.username === state.me?.username;

function rememberAccount() {
  if (!isApp || !state.me) return;
  const list = readAccounts();
  const mine = list.find(sameAccount);
  const entry = { url: state.serverUrl, username: state.me.username, token: state.token, avatar: state.me.avatar ?? null, name: state.me.displayName || state.me.username };
  if (mine) Object.assign(mine, entry);
  else list.push(entry);
  saveAccounts(list);
  $('#servers-btn').classList.remove('hidden');
}
function forgetAccount() {
  if (!isApp) return;
  saveAccounts(readAccounts().filter((a) => !(a.url === state.serverUrl && a.token === state.token)));
}

/** Leaves this server for another account (or the login screen, with no account). */
function switchAccount(to) {
  saveSnapshot();
  const list = readAccounts();
  const mine = list.find((a) => a.url === state.serverUrl && a.token === state.token);
  if (mine) mine.local = { lastServer: store.get('lastServer'), lastChannel: store.get('lastChannel'), lastDm: store.get('lastDm'), lastHearth: store.get('lastHearth') };
  saveAccounts(list);
  leaveVoice();
  for (const k of ['lastServer', 'lastChannel', 'lastDm', 'lastHearth']) store.set(k, to?.local?.[k] ?? null);
  store.set('token', to?.token ?? null);
  store.set('serverUrl', to?.url ?? null);
  location.reload();
}

function hostName(url) { try { return new URL(url).host; } catch { return url; } }

function openServers() {
  const list = readAccounts();
  modal(`<h2>Your servers</h2>
    <p class="muted small">Each server is a different host's Peiskos. Switching keeps you logged in to all of them.</p>
    <ul class="server-accounts" id="server-accounts"></ul>
    <div class="modal-row">
      <button type="button" class="btn" id="add-account">Add a server</button>
    </div>`);
  const rows = list.map((a) => {
    const li = document.createElement('li');
    const here = a.url === state.serverUrl && a.token === state.token;
    const av = document.createElement('span');
    av.className = 'avatar sm';
    setAvatar(av, a.username, null);
    const text = document.createElement('span');
    text.className = 'account-text';
    text.innerHTML = `<strong>${escapeHtml(hostName(a.url))}</strong><span class="small muted">${escapeHtml(a.name)} (@${escapeHtml(a.username)})${here ? ' · open now' : ''}</span>`;
    li.append(av, text);
    if (!here) {
      li.append(Object.assign(document.createElement('button'), { type: 'button', className: 'btn', textContent: 'Switch', onclick: () => switchAccount(a) }));
      li.append(Object.assign(document.createElement('button'), {
        type: 'button', className: 'btn secondary', textContent: 'Remove', title: 'Forget this server on this computer',
        onclick: () => { saveAccounts(readAccounts().filter((x) => x !== a && !(x.url === a.url && x.token === a.token))); li.remove(); },
      }));
    }
    return li;
  });
  $('#server-accounts').replaceChildren(...rows);
  $('#add-account').onclick = () => switchAccount(null);
}
$('#servers-btn').onclick = () => openServers();

// The login screen lists the other servers you're logged in to, to go straight back.
function showAccountsOnLogin() {
  const box = $('#auth-accounts');
  const list = isApp ? readAccounts().filter((a) => a.token) : [];
  box.classList.toggle('hidden', !list.length);
  box.replaceChildren(...(list.length ? [Object.assign(document.createElement('p'), { className: 'muted small center', textContent: 'Or go back to' })] : []),
    ...list.map((a) => Object.assign(document.createElement('button'), {
      type: 'button', className: 'btn secondary', textContent: `${a.name} on ${hostName(a.url)}`, onclick: () => switchAccount(a),
    })));
}

// ---------------------------------------------------------------- the quick switcher (Ctrl+K)

/** Everywhere you can go: rooms and threads in every burrow, conversations, and burrows. */
function switcherPlaces() {
  const places = [];
  for (const id of state.serverOrder) {
    const s = state.servers.get(id);
    if (!s) continue;
    places.push({ kind: 'burrow', label: s.name, sub: 'Hearth', s, go: () => selectServer(s.id) });
    for (const c of s.channels) {
      if (c.kind === 'voice' || c.archived) continue;
      places.push({ kind: 'room', label: c.name, sub: s.name, s, c, go: () => openPlace(s, c) });
    }
    for (const t of s.threads ?? []) places.push({ kind: 'thread', label: t.name, sub: `Thread in ${s.name}`, s, c: t, go: () => openPlace(s, t) });
  }
  for (const id of state.dmOrder) {
    const s = state.servers.get(id);
    const c = s?.channels[0];
    if (c) places.push({ kind: 'dm', label: dmTitle(s), sub: s.group ? 'Group' : 'Direct message', s, c, go: () => openPlace(s, c) });
  }
  return places;
}
async function openPlace(s, c) {
  if (s.id === state.serverId) await selectChannel(c.id);
  else await selectServer(s.id, false, { channelId: c.id });
  showView('chat');
}

/**
 * A search box over a list of places. Arrows move, Enter opens, and with nothing typed the
 * unread ones come first. `pick` gets the chosen place; `only` narrows what's listed.
 */
function openPlacePicker({ title, hint, pick = (p) => p.go(), only = () => true, actions = [] }) {
  modal(`<h2>${escapeHtml(title)}</h2>
    <input id="place-search" class="place-search" placeholder="Where to?" autocomplete="off" role="combobox" aria-expanded="true" aria-controls="place-list" aria-autocomplete="list" />
    <ul id="place-list" class="place-list" role="listbox" aria-label="Places"></ul>
    <p class="small muted">${escapeHtml(hint)}</p>`, 'place-modal');
  const all = [...switcherPlaces().filter(only), ...actions];
  const box = $('#place-search');
  let shown = [];
  let at = 0;
  const unread = (p) => (p.kind === 'action' ? false : p.c ? isUnread(p.c) : serverUnread(p.s));
  const render = () => {
    const q = box.value.trim().toLowerCase().replace(/^[#@]/, '');
    shown = q
      ? all.filter((p) => p.label.toLowerCase().includes(q) || p.sub.toLowerCase().includes(q))
        .sort((a, b) => b.label.toLowerCase().startsWith(q) - a.label.toLowerCase().startsWith(q) || unread(b) - unread(a))
      : all.filter((p) => p.kind !== 'action').sort((a, b) => unread(b) - unread(a) || (b.c?.id === state.channelId) - (a.c?.id === state.channelId));
    shown = shown.slice(0, 40);
    at = Math.min(at, Math.max(0, shown.length - 1));
    $('#place-list').replaceChildren(...shown.map((p, i) => {
      const li = document.createElement('li');
      li.id = `place-${i}`;
      li.setAttribute('role', 'option');
      li.setAttribute('aria-selected', String(i === at));
      li.className = (i === at ? 'active' : '') + (unread(p) ? ' unread' : '');
      const mark = p.kind === 'dm' ? '@' : p.kind === 'burrow' || p.kind === 'action' ? '' : '#';
      if (p.kind === 'action') li.classList.add('place-action');
      li.innerHTML = `<span class="place-label">${mark}${escapeHtml(p.label)}</span><span class="small muted">${escapeHtml(p.sub)}</span>`;
      li.onclick = () => { closeModal(); pick(p); };
      return li;
    }));
    if (!shown.length) $('#place-list').innerHTML = '<li class="muted small">Nothing matches.</li>';
    box.setAttribute('aria-activedescendant', shown.length ? `place-${at}` : '');
    $(`#place-${at}`)?.scrollIntoView({ block: 'nearest' });
  };
  box.oninput = () => { at = 0; render(); };
  box.onkeydown = (e) => {
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      at = (at + (e.key === 'ArrowDown' ? 1 : -1) + shown.length) % Math.max(1, shown.length);
      render();
    } else if (e.key === 'Enter' && shown[at]) {
      e.preventDefault();
      const p = shown[at];
      closeModal();
      pick(p);
    }
  };
  render();
  box.focus();
}
// Things you can do from Ctrl+K as well as places to go. They show once you start typing.
function quickActions() {
  const s = state.servers.get(state.serverId);
  const hearth = s && !isDm(s) ? s : null;
  const fire = hearth?.channels.find((c) => c.kind === 'voice');
  const act = (label, go) => ({ kind: 'action', label, sub: 'Action', go });
  return [
    act('Home', () => openHome()),
    act('New message', () => openNewDm()),
    act('Search messages', () => openSearch()),
    s && serverUnread(s) && act(`Mark ${hearth ? hearth.name : 'this conversation'} as read`, () => markServerRead(s)),
    hearth && act(`Invite people to ${hearth.name}`, () => openInvites(hearth.id)),
    hearth && act(`${hearth.name} settings`, () => openHearthSettings(hearth.id)),
    state.voice && act(state.voice.muted ? 'Unmute' : 'Mute', () => toggleMute()),
    state.voice && act('Leave the fire', () => leaveVoice()),
    !state.voice && fire && state.voiceEnabled && act(`Join the fire in ${hearth.name}`, () => joinVoice(fire.id)),
    act('Your account', () => openAccount()),
    act('Start or join a hearth', () => openAddServer('create')),
    act('Keyboard shortcuts', () => openShortcuts()),
  ].filter(Boolean);
}
const openQuickSwitcher = () => openPlacePicker({ title: 'Go to', hint: 'Type part of a room, conversation or hearth, or something to do. Unread ones come first.', actions: quickActions() });

// ---------------------------------------------------------------- keyboard shortcuts

const SHORTCUTS = [
  ['Ctrl+K', 'Go to a room, conversation or hearth, or do something'],
  ['Ctrl+F', 'Search messages'],
  ['Alt+↑ / Alt+↓', 'Previous or next room'],
  ['Alt+Shift+↑ / ↓', 'Previous or next unread room, in any hearth'],
  ['Shift+Esc', 'Mark this hearth or conversation as read'],
  ['Esc', 'Close a window or menu, or stop replying'],
  ['↑', 'Edit your last message (when the message box is empty)'],
  ['Shift+Enter', 'New line in a message'],
  ['Tab', 'Fill in an @mention'],
  ['Ctrl+Shift+M', 'Mute or unmute in voice'],
  ['Ctrl+Shift+D', 'Deafen in voice'],
  ['Ctrl+plus / minus / 0', 'Bigger, smaller or normal text'],
  ['Ctrl+/', 'This list'],
];
function openShortcuts() {
  const mac = /Mac/.test(navigator.platform);
  const key = (k) => (mac ? k.replace(/Ctrl\+/g, '⌘').replace(/Alt\+/g, '⌥') : k);
  modal(`<h2>Keyboard shortcuts</h2>
    <dl class="shortcut-list">${SHORTCUTS.map(([k, what]) => `<dt><kbd>${escapeHtml(key(k))}</kbd></dt><dd>${escapeHtml(what)}</dd>`).join('')}</dl>
    <div class="modal-row"><button type="button" class="btn" data-close>Done</button></div>`);
}

/** The room list as it's shown: rooms, threads and conversations you can click. */
const roomRows = () => [...document.querySelectorAll('#channel-list > li')].filter((li) => li.onclick);
function stepRoom(step, unreadOnly) {
  const rows = roomRows();
  if (!rows.length) return;
  const at = rows.findIndex((li) => li.classList.contains('active'));
  for (let i = 1; i <= rows.length; i++) {
    const li = rows[(at + step * i + rows.length * i) % rows.length];
    if (unreadOnly && !li.classList.contains('unread')) continue;
    li.click();
    // Keep typing where you were, in the new room.
    requestAnimationFrame(() => { if (!isPhone()) $('#composer-input').focus(); });
    return;
  }
  // Nothing unread left here: on to the next hearth or conversation that has some.
  if (unreadOnly) nextUnreadElsewhere(step);
}

async function nextUnreadElsewhere(step) {
  const order = [...state.serverOrder, ...state.dmOrder];
  const at = order.indexOf(state.serverId);
  for (let i = 1; i < order.length; i++) {
    const s = state.servers.get(order[(at + step * i + order.length * i) % order.length]);
    if (!serverUnread(s)) continue;
    const room = [...s.channels, ...(s.threads ?? [])].find((c) => isUnread(c) && roomLoud(s, c));
    await selectServer(s.id, false, room ? { channelId: room.id } : null);
    showView('chat');
    requestAnimationFrame(() => { if (!isPhone()) $('#composer-input').focus(); });
    return;
  }
}

document.addEventListener('keydown', (e) => {
  if (!state.me || $('#app').classList.contains('hidden')) return;
  const mod = e.ctrlKey || e.metaKey;
  // Chrome's autofill sends a keydown with no key at all.
  const key = (e.key || '').toLowerCase();
  if (mod && !e.shiftKey && !e.altKey && key === 'k') {
    e.preventDefault();
    openQuickSwitcher();
  } else if (mod && !e.shiftKey && !e.altKey && key === 'f') {
    e.preventDefault();
    openSearch();
  } else if (mod && (e.key === '/' || e.key === '?')) {
    e.preventDefault();
    openShortcuts();
  } else if (e.shiftKey && !mod && !e.altKey && e.key === 'Escape' && $('#modal').classList.contains('hidden')) {
    const s = state.servers.get(state.serverId);
    if (s) { e.preventDefault(); markServerRead(s); }
  } else if (e.altKey && !mod && (e.key === 'ArrowUp' || e.key === 'ArrowDown')) {
    e.preventDefault();
    stepRoom(e.key === 'ArrowUp' ? -1 : 1, e.shiftKey);
  }
});

// ---------------------------------------------------------------- screen readers and keyboards

// Rows that act like buttons can be reached with Tab and opened with Enter or Space, and icon-only
// buttons are read out by their tooltip. The main lists (rooms, conversations, people, events) set
// this up themselves with rowMain; this catches any other row that's clicked as a whole.
const CLICKABLE = 'li, .voice-person, .member, .switch-row';
let queued = false;
function labelThings() {
  queued = false;
  for (const el of document.querySelectorAll(CLICKABLE)) {
    // Not rows that have their own keyboard stop, nor choices in a box that's steered with the arrows.
    if (!el.onclick || el.hasAttribute('tabindex') || el.getAttribute('role') === 'option' || el.querySelector('.row-main')) continue;
    el.tabIndex = 0;
    if (!el.getAttribute('role') && el.tagName !== 'LI') el.setAttribute('role', 'button');
  }
  for (const b of document.querySelectorAll('button[title], a[title]')) {
    if (b.textContent.trim()) continue;
    if (b.getAttribute('aria-label') !== b.title) b.setAttribute('aria-label', b.title);
  }
}
new MutationObserver(() => {
  if (queued) return;
  queued = true;
  requestAnimationFrame(labelThings);
}).observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ['title'] });

document.addEventListener('keydown', (e) => {
  if (e.defaultPrevented || (e.key !== 'Enter' && e.key !== ' ')) return;
  const el = e.target;
  if (!(el instanceof HTMLElement) || el.matches('button, a, input, textarea, select, [contenteditable]')) return;
  if (!el.matches('.row-main') && !(el.matches(CLICKABLE) && el.onclick)) return;
  e.preventDefault();
  el.click();
});

// Windows keep the keyboard inside them while open, and give it back to where it was after.
let focusBefore = null;
new MutationObserver(() => {
  const open = !$('#modal').classList.contains('hidden');
  if (open && !focusBefore) focusBefore = document.activeElement;
  else if (!open && focusBefore) {
    const back = focusBefore;
    focusBefore = null;
    if (back.isConnected && document.activeElement === document.body) back.focus?.();
  }
}).observe($('#modal'), { attributes: true, attributeFilter: ['class'] });
$('#modal').setAttribute('role', 'dialog');
$('#modal').setAttribute('aria-modal', 'true');
document.addEventListener('keydown', (e) => {
  if (e.key !== 'Tab' || $('#modal').classList.contains('hidden')) return;
  const inside = [...$('#modal-card').querySelectorAll('button, a[href], input, select, textarea, [tabindex]:not([tabindex="-1"])')]
    .filter((el) => !el.disabled && el.offsetParent !== null);
  if (!inside.length) return;
  const first = inside[0];
  const last = inside.at(-1);
  if (!$('#modal-card').contains(document.activeElement)) { e.preventDefault(); first.focus(); }
  else if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
  else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
});

// ---------------------------------------------------------------- the Android and iPhone apps
//
// The phone apps are this same page inside an app shell (Capacitor), like the desktop app is inside
// Electron. A few small native pieces reach the phone itself: Android's back button, and an
// ongoing "In a voice room" notification so a call keeps going with the screen off.

const phonePlatform = isPhoneApp ? window.Capacitor.getPlatform() : null;
const native = (plugin, method, options = {}) => window.Capacitor.nativePromise(plugin, method, options);

if (isPhoneApp) document.documentElement.classList.add(`${phonePlatform}-app`);
// The apps never zoom: not on a double tap, a pinch, or tapping into a text box (iPhones zoom into
// any box with text under 16px). On iPhones the page also reaches under the notch and the home
// bar, and keeps clear of them itself. (Android keeps the page between its bars instead.)
if (isPhoneApp) $('meta[name=viewport]').content = `width=device-width, initial-scale=1, maximum-scale=1, user-scalable=no${phonePlatform === 'ios' ? ', viewport-fit=cover' : ''}`;

// On iPhones the keyboard slides up over the page, and the page gets shorter in step with it (the
// --kb height, eased in style.css), so the message box rides up with the keyboard. Letting the app
// shell resize the page instead waits for the keyboard to finish, then jumps.
if (phonePlatform === 'ios') {
  const root = document.documentElement;
  const keyboard = (height) => {
    root.style.setProperty('--kb', `${height / (window.uiZoom?.page ?? 1)}px`);
    root.classList.toggle('kb-open', height > 0);
  };
  addEventListener('keyboardWillShow', (e) => keyboard(Math.max(0, Math.round(e.keyboardHeight) || 0)));
  addEventListener('keyboardWillHide', () => keyboard(0));
}

/** A small tap you can feel, for buttons that change something: mute, send, a reaction. */
function haptic(style = 'LIGHT') {
  if (isPhoneApp) native('Haptics', 'impact', { style }).catch(() => {});
  else navigator.vibrate?.(10);
}

// The phone's status bar (clock, battery) follows Peiskos's light or dark theme, and on Android
// takes the page's background color. The launch screen stays up until the page has drawn, so
// opening the app never flashes a blank screen.
if (isPhoneApp) {
  const hex = (color) => { const c = document.createElement('canvas').getContext('2d'); c.fillStyle = color; return c.fillStyle; };
  // On an iPhone the fire's painting reaches under the clock, dimmed, so the clock is light there.
  const sceneOnTop = () => phonePlatform === 'ios' && matchMedia('(max-width: 760px)').matches
    && !!$('.fire-ring-wrap[data-sky]')?.clientHeight && !$('.fire-space').classList.contains('chat-open');
  const syncStatusBar = () => {
    const theme = document.documentElement.dataset.theme || (matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light');
    native('StatusBar', 'setStyle', { style: theme === 'dark' || sceneOnTop() ? 'DARK' : 'LIGHT' }).catch(() => {});
    const bg = getComputedStyle(document.documentElement).getPropertyValue('--bg').trim();
    if (phonePlatform === 'android' && bg) native('StatusBar', 'setBackgroundColor', { color: hex(bg) }).catch(() => {});
  };
  syncStatusBar();
  new MutationObserver(syncStatusBar).observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme', 'style'] });
  matchMedia('(prefers-color-scheme: dark)').addEventListener('change', syncStatusBar);
  if (phonePlatform === 'ios') {
    // The fire showing or going changes its size; its fireside chat and its sky are attributes.
    new ResizeObserver(syncStatusBar).observe($('.fire-ring-wrap'));
    new MutationObserver(syncStatusBar).observe($('.fire-space'), { subtree: true, attributeFilter: ['data-sky'], attributes: true });
    new MutationObserver(syncStatusBar).observe($('.fire-space'), { attributeFilter: ['class'] });
  }
  const hideSplash = () => requestAnimationFrame(() => native('SplashScreen', 'hide', { fadeOutDuration: 250 }).catch(() => {}));
  if (document.readyState === 'complete') hideSplash();
  else window.addEventListener('load', hideSplash, { once: true });
}

// The number on the app icon: the same count as the browser tab's title (mentions and direct
// messages). iPhones only show it with permission to notify, asked the first time there's something.
let phoneBadge = 0;
function setPhoneBadge(count) {
  if (!isPhoneApp || count === phoneBadge) return;
  phoneBadge = count;
  (async () => {
    if (!count) return native('Badge', 'clear');
    let { display } = await native('Badge', 'checkPermissions');
    if (display === 'prompt' || display === 'prompt-with-rationale') ({ display } = await native('Badge', 'requestPermissions'));
    if (display === 'granted') await native('Badge', 'set', { count });
  })().catch(() => {});
}

/** What Back does: closes whatever is on top, or goes from a room to the list. Null when there's nothing to go back from. */
function backStep() {
  const shown = (sel) => !$(sel).classList.contains('hidden');
  if (shown('#ask')) return () => answerAsk?.(null);
  if ($('#pop-menu')) return closeMenu;
  if ($('#volume-pop')) return closeVolume;
  if (shown('#modal')) return leaveModal;
  const full = [...tiles.values()].find((t) => t.el.classList.contains('app-full'));
  if (full) return () => toggleFullscreen(full);
  if (shown('#me-menu')) return closeMeMenu;
  if (shown('#stage')) return closeStage;
  if (memberPane.classList.contains('open')) return () => memberPane.classList.remove('open');
  if (isPhone() && $('#app').dataset.view === 'chat') return () => showView('rooms');
  return null;
}
// On Android, with nothing left to go back from, Peiskos is put away (still running, so a call carries on).
if (phonePlatform === 'android') {
  window.Capacitor.addListener('App', 'backButton', () => {
    const step = backStep();
    if (step) step();
    else native('App', 'minimizeApp').catch(() => {});
  });
}
// In a browser, Back would leave the page, and the call with it. A few extra steps in the browser's
// history give it something to go back through first. They're added on a press, because browsers
// skip steps a page adds by itself.
if (!isApp) {
  const STEPS = 5; // enough for a dialog over the fire over a room, and the warning below
  const stepNow = () => history.state?.backStep ?? 0;
  let at = stepNow();
  let leaving = false;
  const addSteps = () => {
    if (!state.me || leaving) return;
    if (!history.state) history.replaceState({ backStep: 0 }, '');
    for (let n = stepNow() + 1; n <= STEPS; n++) history.pushState({ backStep: n }, '');
    at = STEPS;
  };
  const leave = () => {
    leaving = true;
    setTimeout(() => { leaving = false; }, 1000); // still here: there was no page before this one
    if (at > 0) history.go(-at);
    else history.back();
  };
  document.addEventListener('click', addSteps, true);
  document.addEventListener('keydown', addSteps, true);
  let warnedAt = -Infinity;
  window.addEventListener('popstate', (e) => {
    if (!Number.isInteger(e.state?.backStep)) return; // a link within the page
    const back = e.state.backStep < at;
    at = e.state.backStep;
    if (leaving) return at === 0 ? history.back() : undefined;
    if (!back) return;
    // The browser's own swipe back can come with ours, which has just shown the rooms.
    if (performance.now() - swipedBackAt < 700) return;
    const step = state.me && backStep();
    if (step) return step();
    if (state.voice && performance.now() - warnedAt > 5000) {
      warnedAt = performance.now();
      return toast('Press Back again to leave Peiskos and the fire.');
    }
    leave();
  });
  // Closing or reloading the page in the middle of something: the browser asks first.
  window.addEventListener('beforeunload', (e) => {
    if (!state.voice && !recording && !state.pending.length) return;
    e.preventDefault();
    e.returnValue = true;
  });
}
// Invite links tapped elsewhere on the phone (once the server vouches for the app, see
// server/src/app-links.ts), whether they opened Peiskos or found it already running.
if (isPhoneApp) {
  const fromLink = (url) => {
    const m = /^https:\/\/([^/?#]+)\/invite\/([\w-]{1,32})\/?$/.exec(url ?? '');
    if (m) openInviteLink(`https://${m[1]}`, m[2]);
  };
  window.Capacitor.addListener('App', 'appUrlOpen', (e) => fromLink(e.url));
  native('App', 'getLaunchUrl').then((r) => fromLink(r?.url)).catch(() => {});
}
// peiskos://invite links from the website, in the desktop app.
window.burrowDesktop?.onInviteLink?.((server, code) => openInviteLink(server, code));

if (isPhoneApp) {
  // The buttons on the call notification (Android) and the lock screen (iPhone).
  window.Capacitor.addListener('VoiceCall', 'leave', () => leaveVoice());
  window.Capacitor.addListener('VoiceCall', 'mute', () => toggleMute());
  // A phone call or Siri gave the sound and microphone back (iPhone).
  window.Capacitor.addListener('VoiceCall', 'audioBack', () => wakeVoiceAudio());
}

// Where a call's sound plays: the phone's earpiece, its speaker, headphones, the car. The Output
// button (voice bar, and the top of the fire, since the buttons along the bottom are full) opens
// the phone's own list, and shows where it plays now.
const OUTPUT_ICONS = {
  speaker: '<svg viewBox="0 0 24 24"><path d="M3 9v6h4l5 4V5L7 9H3Zm13.5 3a4.5 4.5 0 0 0-2.5-4v8a4.5 4.5 0 0 0 2.5-4ZM14 3.2v2.1a7 7 0 0 1 0 13.4v2.1a9 9 0 0 0 0-17.6Z"/></svg>',
  phone: '<svg viewBox="0 0 24 24"><path d="M7 2h10a2 2 0 0 1 2 2v16a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2Zm0 3v13h10V5H7Zm5 14a1 1 0 1 0 0 2 1 1 0 0 0 0-2Z"/></svg>',
  // Headphones and the like: not the headphones icon, which is Deafen's.
  away: '<svg viewBox="0 0 24 24"><path d="M12 3a9 9 0 0 0-6.4 15.4l1.4-1.4A7 7 0 1 1 17 17l1.4 1.4A9 9 0 0 0 12 3Zm0 4a5 5 0 0 0-3.5 8.6l1.4-1.4a3 3 0 1 1 4.2 0l1.4 1.4A5 5 0 0 0 12 7Zm0 6-5 8h10l-5-8Z"/></svg>',
  car: '<svg viewBox="0 0 24 24"><path d="M5 11l1.5-4.5A2 2 0 0 1 8.4 5h7.2a2 2 0 0 1 1.9 1.5L19 11a2 2 0 0 1 2 2v5h-2v2h-3v-2H8v2H5v-2H3v-5a2 2 0 0 1 2-2Zm2.1 0h9.8l-1-3H8.1l-1 3ZM6.5 16a1.5 1.5 0 1 0 0-3 1.5 1.5 0 0 0 0 3Zm11 0a1.5 1.5 0 1 0 0-3 1.5 1.5 0 0 0 0 3Z"/></svg>',
};
function showOutput(kind) {
  const icon = ['headphones', 'bluetooth', 'airplay'].includes(kind) ? OUTPUT_ICONS.away : OUTPUT_ICONS[kind] ?? OUTPUT_ICONS.speaker;
  for (const id of ['#voice-output', '#fire-output']) $(id).innerHTML = icon;
}
const pickOutput = () => native('VoiceCall', 'pickOutput').catch((err) => console.warn('Output', err));
if (isPhoneApp) {
  $('#voice-output').classList.remove('hidden');
  $('#fire-output').parentElement.classList.remove('hidden');
  for (const id of ['#voice-output', '#fire-output']) $(id).addEventListener('click', pickOutput);
  window.Capacitor.addListener('VoiceCall', 'output', ({ kind }) => showOutput(kind));
  showOutput('speaker');
  native('VoiceCall', 'output').then(({ kind }) => showOutput(kind)).catch(() => {});
}

// Called whenever the voice bar changes: while you're in (or getting back into) a voice room,
// Android shows an ongoing call notification and iPhones show the call on the lock screen, both
// with Mute and Leave. They go away when you leave.
let phoneCallRoom = null;
let toldHeadsetMic = false;
let callPicture = null; // { sid, picture } for the call going on
async function syncPhoneCall() {
  if (!isPhoneApp) return;
  const place = roomById(state.voice?.channelId ?? state.rejoin?.channelId);
  const muted = !!state.voice?.muted;
  // You count too, also while reconnecting, before the server's list has you in it again.
  const ids = place?.c.voiceUsers ?? [];
  const people = Math.max(1, ids.length + (ids.includes(state.me?.id) ? 0 : 1));
  const key = place ? `${place.s.id}:${place.c.id}:${muted}:${people}` : null;
  if (key === phoneCallRoom) return;
  phoneCallRoom = key;
  if (!place) { callPicture = null; return native('VoiceCall', 'stop').catch((err) => console.warn('Call notification', err)); }
  const text = isDm(place.s) ? dmTitle(place.s) : place.s.name;
  // The iPhone's Live Activity shows the hearth's picture (or, in a message, the other person's),
  // which has to be tiny to fit.
  const dmWith = isDm(place.s) && !place.s.group ? partner(place.s) : null;
  // A new picture would mean a new Live Activity, which iOS may refuse while Peiskos is in the
  // background, so the picture stays the same for the rest of the call there.
  if (callPicture?.sid !== place.s.id) callPicture = { sid: place.s.id, picture: dmWith ? avatarOf(dmWith.id, dmWith.avatar) : isDm(place.s) ? null : place.s.icon };
  const picture = callPicture.picture;
  const icon = await callThumb(picture);
  if (phoneCallRoom !== key) return; // something changed while the picture loaded
  native('VoiceCall', 'start', {
    title: `In ${fireName(place.c)}`, text, room: fireName(place.c), muted, people,
    key: `${place.s.id}:${picture ?? ''}`, icon, initial: [...text.trim()][0]?.toUpperCase() ?? 'P',
  }).then((r) => {
    // Android, with a Bluetooth headset on and "Nearby devices" refused.
    if (!r?.headsetMicOff || toldHeadsetMic) return;
    toldHeadsetMic = true;
    toast("Peiskos can't use your headset's mic, so your phone's mic is on. Allow Nearby devices for Peiskos in your phone's Settings.", { timeout: 15000 });
  }).catch((err) => console.warn('Call notification', err));
}

const callThumbs = new Map(); // picture url -> Promise<base64 JPEG, or ''>
// A Live Activity carries at most 4 KB in all, so the picture is made smaller, then plainer,
// until it fits. A size limit that threw every busy picture away left most hearths as a letter.
function callThumb(url) {
  if (phonePlatform !== 'ios' || !url) return '';
  if (!callThumbs.has(url)) {
    callThumbs.set(url, (async () => {
      const bitmap = await createImageBitmap(await (await fetch(state.serverUrl + url)).blob());
      const canvas = document.createElement('canvas');
      for (const size of [64, 48, 36]) {
        canvas.width = canvas.height = size;
        const scale = size / Math.min(bitmap.width, bitmap.height);
        const w = bitmap.width * scale, h = bitmap.height * scale;
        const g = canvas.getContext('2d');
        g.fillStyle = '#1c1714'; // a see-through picture sits on the card's colour, not black
        g.fillRect(0, 0, size, size);
        g.drawImage(bitmap, (size - w) / 2, (size - h) / 2, w, h);
        for (const quality of [0.7, 0.5, 0.35]) {
          const jpeg = canvas.toDataURL('image/jpeg', quality).split(',')[1];
          if (jpeg.length < 3000) return jpeg;
        }
      }
      return '';
    })().catch(() => { callThumbs.delete(url); return ''; })); // tried again next time (it may have been offline)
  }
  return callThumbs.get(url);
}

// Alerts while the phone app is closed: Apple (iPhone) or Google's Firebase (Android) gives the app
// a token, which goes to the server; the server sends through them (see server/src/apns.ts and
// fcm.ts). Tapping one opens its room. Android builds made without Firebase can't get them.
const appPushKind = phonePlatform === 'ios' ? 'apns' : 'fcm';
let appPushReady = phonePlatform === 'ios';
const appPushChecked = phonePlatform === 'android'
  ? native('Alerts', 'ready').then(({ ready }) => (appPushReady = !!ready)).catch(() => false)
  : Promise.resolve(appPushReady);
let appPushToken = null;
let appPushOpen = null; // an alert tapped before Peiskos was signed in, opened once it is
async function turnOnAppPush(ask) {
  let { receive } = await native('PushNotifications', 'checkPermissions');
  if (receive !== 'granted' && ask) ({ receive } = await native('PushNotifications', 'requestPermissions'));
  if (receive !== 'granted') {
    store.set('push', '0');
    throw new Error(phonePlatform === 'ios'
      ? 'Alerts are off for Peiskos. Turn them on in the iPhone\'s Settings › Notifications › Peiskos.'
      : 'Alerts are off for Peiskos. Turn them on in the phone\'s Settings › Apps › Peiskos › Notifications.');
  }
  store.set('push', '1');
  await native('PushNotifications', 'register');
}
async function turnOffAppPush() {
  if (appPushToken) await api('/api/push', { method: 'DELETE', body: { endpoint: `${appPushKind}:${appPushToken}` } }).catch(() => {});
  await native('PushNotifications', 'unregister').catch(() => {});
}
if (isPhoneApp) {
  appPushChecked.then((ready) => {
    if (!ready) return;
    // Android sorts alerts into channels people can set up in the phone's settings; quiet hours use the silent one.
    if (phonePlatform === 'android') {
      native('PushNotifications', 'createChannel', { id: 'messages', name: 'Messages', description: 'New messages and mentions', importance: 4, vibration: true }).catch(() => {});
      native('PushNotifications', 'createChannel', { id: 'quiet', name: 'Quiet hours', description: 'Messages during your quiet hours', importance: 2 }).catch(() => {});
    }
    window.Capacitor.addListener('PushNotifications', 'registration', ({ value }) => {
      appPushToken = value;
      if (store.get('push') === '1') api(`/api/push/${appPushKind}`, { method: 'POST', body: { token: value } }).catch((err) => console.warn('Alerts', err));
    });
    window.Capacitor.addListener('PushNotifications', 'pushNotificationActionPerformed', ({ notification }) => {
      const { channelId, messageId } = notification?.data ?? {};
      if (!channelId) return;
      appPushOpen = { channelId: Number(channelId), messageId: Number(messageId) || undefined };
      if (state.me) openAppPushAlert();
    });
  });
}

function openAppPushAlert() {
  const open = appPushOpen;
  appPushOpen = null;
  if (open) jumpTo(open.channelId, open.messageId);
}

// ---------------------------------------------------------------- sliders under a finger
//
// A swipe up or down that starts on a slider scrolls (style.css), but the slider has already jumped
// to the finger by then. Put it back.

let slid = null;
document.addEventListener('pointerdown', (e) => {
  slid = e.pointerType === 'touch' && e.target.matches?.('input[type="range"]') ? { input: e.target, was: e.target.value } : null;
}, true);
document.addEventListener('pointercancel', () => {
  const s = slid;
  slid = null;
  if (!s || s.input.value === s.was) return;
  s.input.value = s.was;
  for (const type of ['input', 'change']) s.input.dispatchEvent(new Event(type, { bubbles: true }));
}, true);

// ---------------------------------------------------------------- swipes on phones
//
// Swipe a message to the right to reply to it. Swipe in from the left edge of a room to go back
// to the rooms, and left or right along a room's header for the next or previous room.

let swipe = null;
let swipedBackAt = -Infinity; // when a swipe last went back to the rooms
let peekEnd = 0;
const scrolledSideways = (el) => {
  for (; el && el !== document.body; el = el.parentElement) if (el.scrollLeft > 0) return true;
  return false;
};
/** Puts back whatever the swipe had moved, without acting on it. */
function dropSwipe() {
  if (swipe?.line) { swipe.line.classList.remove('dragging'); swipe.line.style.transform = ''; }
  if (swipe?.edge && swipe.moved) {
    $('.chat').classList.remove('dragging');
    $('.chat').style.transform = '';
    clearTimeout(peekEnd);
    peekEnd = setTimeout(() => $('#app').classList.remove('peek-back'), 170);
  }
  swipe = null;
}
document.addEventListener('touchstart', (e) => {
  // A second finger ends the swipe. Its touchend comes with the swipe already gone, so the room
  // would otherwise stay pushed aside with the rooms showing down its edge.
  if (!isPhone() || e.touches.length !== 1) return dropSwipe();
  // A slider is dragged sideways too.
  if (e.target.closest?.('input[type="range"], .stream-audio')) return dropSwipe();
  const t = e.touches[0];
  const line = e.target.closest?.('#messages .line');
  const header = e.target.closest?.('.chat-header');
  // Not on the map: a thumb holding the phone rests near the edge there, and the map has a back button.
  // Nor while drawing on a stream, or on something scrolled sideways (the roulette board), which goes back first.
  const edge = t.clientX < 24 && $('#app').dataset.view === 'chat' && !document.documentElement.classList.contains('tile-full')
    && !e.target.closest?.('#hearthland, .modal, .vtile.drawing, .rl-felt') && !scrolledSideways(e.target);
  swipe = { x: t.clientX, y: t.clientY, line, header, edge, moved: false };
}, { passive: true });
document.addEventListener('touchmove', (e) => {
  if (!swipe) return;
  const t = e.touches[0];
  const dx = t.clientX - swipe.x;
  const dy = t.clientY - swipe.y;
  if (!swipe.moved && Math.abs(dy) > 12 && Math.abs(dy) > Math.abs(dx)) return (swipe = null); // scrolling
  if (Math.abs(dx) < 12) return;
  swipe.moved = true;
  swipe.dx = dx;
  // The message follows the finger, with a reply arrow coming in behind it and a tap once it's far
  // enough to count.
  if (swipe.line && !swipe.edge && dx > 0) {
    swipe.line.classList.add('dragging');
    swipe.line.style.transform = `translateX(${Math.min(dx, 80) * 0.8}px)`;
    swipe.line.style.setProperty('--swipe', Math.min(dx / 70, 1).toFixed(2));
  }
  // Going back: the room slides away under the finger, like a page turning.
  if (swipe.edge) {
    const chat = $('.chat');
    if (!chat.classList.contains('dragging')) {
      // The room list shows underneath while the room slides off it, and the keyboard goes.
      clearTimeout(peekEnd);
      $('#app').classList.add('peek-back');
      if (chat.contains(document.activeElement)) document.activeElement.blur();
    }
    chat.classList.add('dragging');
    chat.style.transform = `translateX(${Math.max(dx, 0)}px)`;
  }
  const far = Math.abs(dx) > 70;
  if ((swipe.line || swipe.edge) && far !== !!swipe.far) {
    swipe.far = far;
    if (far) haptic();
  }
}, { passive: true });
document.addEventListener('touchend', () => {
  const s = swipe;
  swipe = null;
  if (!s?.moved) return;
  if (s.line) {
    s.line.classList.remove('dragging');
    s.line.style.transform = '';
  }
  if (s.edge) {
    const chat = $('.chat');
    chat.classList.remove('dragging');
    const app = $('#app');
    if (s.dx > 70) {
      // Finish the slide, then show the rooms. They're already in place, so they don't slide in again
      // (`swiped` stays until you leave the rooms: taking it off sooner would start the slide-in late).
      chat.style.transform = 'translateX(100%)';
      swipedBackAt = performance.now();
      peekEnd = setTimeout(() => {
        app.classList.add('swiped');
        showView('rooms');
        app.classList.remove('peek-back');
        chat.style.transform = '';
      }, 160);
      return;
    }
    chat.style.transform = '';
    peekEnd = setTimeout(() => app.classList.remove('peek-back'), 170);
    return;
  }
  if (s.line && s.dx > 70) {
    const m = state.messages.find((x) => x.id === Number(s.line.dataset.id));
    if (m) setReply(m);
    return;
  }
  if (s.header && Math.abs(s.dx) > 70) stepRoom(s.dx < 0 ? 1 : -1, false);
});
document.addEventListener('touchcancel', dropSwipe);

// A phone's sheet follows a finger pulling it down, and closes when let go far enough down or with a
// flick. Only from its top: a sheet (or a list in it) scrolled down scrolls back up first.
let sheetDrag = null;
$('#modal').addEventListener('touchstart', (e) => {
  sheetDrag = null;
  const card = $('#modal-card');
  if (!isPhone() || e.touches.length !== 1 || !card.contains(e.target)) return;
  if (e.target.closest('input, textarea, select, canvas, [contenteditable="true"]')) return;
  // Not from a list scrolled down, or something that takes its own drags (the colour wheel).
  for (let el = e.target; el && el !== card.parentElement; el = el.parentElement)
    if (el.scrollTop > 0 || getComputedStyle(el).touchAction === 'none') return;
  const t = e.touches[0];
  sheetDrag = { card, x: t.clientX, y: t.clientY, dy: 0, v: 0, at: performance.now(), on: false };
}, { passive: true });
$('#modal').addEventListener('touchmove', (e) => {
  const d = sheetDrag;
  if (!d) return;
  const t = e.touches[0];
  if (!d.on) {
    const dx = t.clientX - d.x;
    const dy = t.clientY - d.y;
    if (Math.abs(dx) > 10 && Math.abs(dx) > Math.abs(dy)) return (sheetDrag = null); // sideways: a slider or a row of tabs
    if (dy < -4) return (sheetDrag = null); // up: scrolling the sheet
    if (dy < 8) return;
    d.on = true;
    d.y = t.clientY;
    d.card.classList.add('dragging');
  }
  e.preventDefault();
  const dy = Math.max(0, t.clientY - d.y);
  const now = performance.now();
  d.v = (dy - d.dy) / Math.max(1, now - d.at);
  d.dy = dy;
  d.at = now;
  d.card.style.transform = `translateY(${dy}px)`;
  $('#modal').style.setProperty('--sheet-drag', Math.min(dy / d.card.offsetHeight, 1).toFixed(3));
}, { passive: false });
function endSheetDrag() {
  const d = sheetDrag;
  sheetDrag = null;
  if (!d?.on) return;
  d.card.classList.remove('dragging');
  if (d.dy > Math.min(140, d.card.offsetHeight * 0.3) || (d.v > 0.5 && d.dy > 30)) {
    haptic();
    if (unsavedText()) {
      d.card.style.transform = '';
      $('#modal').style.removeProperty('--sheet-drag');
      return void leaveModal();
    }
    $('#modal').classList.add('sheet-closing'); // slides the rest of the way down (style.css), then closes
    d.card.style.transform = 'translateY(100%)';
    setTimeout(() => { if ($('#modal').classList.contains('sheet-closing')) closeModal(); }, 180);
  } else {
    d.card.style.transform = '';
    $('#modal').style.removeProperty('--sheet-drag');
  }
}
$('#modal').addEventListener('touchend', endSheetDrag);
$('#modal').addEventListener('touchcancel', endSheetDrag);

// Hold a message for a sheet of everything you can do with it: react, reply, copy, pin and the rest
// of its ⋯ menu.
let hold = null;
document.addEventListener('touchstart', (e) => {
  clearTimeout(hold?.timer);
  hold = null;
  const line = e.target.closest?.('#messages .line');
  if (!isPhone() || !line || e.touches.length !== 1 || e.target.closest('button, a, textarea, input, .att-image, .poll')) return;
  const t = e.touches[0];
  hold = { x: t.clientX, y: t.clientY, timer: setTimeout(() => openMessageSheet(line), 450) };
}, { passive: true });
document.addEventListener('touchmove', (e) => {
  const t = e.touches[0];
  if (hold && Math.hypot(t.clientX - hold.x, t.clientY - hold.y) > 10) { clearTimeout(hold.timer); hold = null; }
}, { passive: true });
for (const type of ['touchend', 'touchcancel']) document.addEventListener(type, () => { clearTimeout(hold?.timer); hold = null; });

// Lifting the finger after a hold would also count as a tap (closing the sheet that just opened).
let heldUntil = 0;
document.addEventListener('click', (e) => {
  if (Date.now() < heldUntil) { heldUntil = 0; e.stopPropagation(); e.preventDefault(); }
}, { capture: true });

function openMessageSheet(line) {
  hold = null;
  const m = state.messages.find((x) => x.id === Number(line.dataset.id));
  if (!m) return;
  haptic('MEDIUM');
  heldUntil = Date.now() + 800;
  const canEdit = m.authorId === state.me.id && !m.poll && !m.forwarded && !m.live && !m.puzzle;
  modal(`<h2 class="sheet-of">${escapeHtml(`${nameOf(m.authorId)}: ${plainText(m.content ?? '').slice(0, 120) || 'an attachment'}`)}</h2><div class="sheet-reacts">${EMOJI_CHOICES.slice(0, 6).map((e) => `<button type="button" class="sheet-react" data-emoji="${e}">${e}</button>`).join('')}<button type="button" class="sheet-react" id="sheet-more" aria-label="More reactions">${SMILE_ICON}</button></div><div class="sheet-list" id="sheet-list"></div>`, 'msg-sheet');
  $('#modal-card').querySelectorAll('[data-emoji]').forEach((b) => (b.onclick = () => { closeModal(); toggleReaction(m, b.dataset.emoji); }));
  $('#sheet-more').onclick = () => { closeModal(); openEmojiPicker(line, m); };
  const items = [
    { label: 'Reply', run: () => setReply(m) },
    canEdit && { label: 'Edit', run: () => startEdit(m, line.querySelector('.content')) },
    ...messageMenuItems(m),
  ].filter(Boolean);
  $('#sheet-list').replaceChildren(...items.map((item) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'sheet-item' + (item.danger ? ' danger-item' : '');
    b.textContent = item.label;
    b.onclick = () => { closeModal(); item.run(); };
    return b;
  }));
}

// ---------------------------------------------------------------- working offline
//
// What you last saw (your burrows, rooms and people, and the latest messages in the rooms you
// opened) is kept on this device. If Peiskos opens with no connection it shows that, says it's
// offline, and comes back to life by itself. Messages written while offline wait in a tray
// above the message box and go out once you're connected again.

const OFFLINE_ROOMS = 15;
const offlineKey = () => `offline:${state.serverUrl}`;
let roomCache = new Map(); // channel id -> its latest messages
let lastSnapshot = '';
let offline = false; // opened with no connection, showing what was saved

function rememberRoom() {
  if (!state.channelId || !state.reachedEnd || !state.messages.length) return;
  roomCache.delete(state.channelId);
  roomCache.set(state.channelId, state.messages.slice(-50));
  while (roomCache.size > OFFLINE_ROOMS) roomCache.delete(roomCache.keys().next().value);
}
function saveSnapshot() {
  if (!state.me || !state.token || offline) return;
  rememberRoom();
  const mark = `${state.channelId}:${state.messages.at(-1)?.id}:${state.servers.size}:${state.serverId}`;
  if (mark === lastSnapshot) return;
  lastSnapshot = mark;
  const snap = {
    key: state.token.slice(-8),
    at: Date.now(),
    me: state.me,
    folders: state.folders,
    favorites: state.favorites,
    servers: [...state.servers.values()],
    serverOrder: state.serverOrder,
    dmOrder: state.dmOrder,
    rooms: [...roomCache],
  };
  try { localStorage.setItem(offlineKey(), JSON.stringify(snap)); } catch {
    // Full: keep fewer rooms.
    snap.rooms = snap.rooms.slice(-3);
    try { localStorage.setItem(offlineKey(), JSON.stringify(snap)); } catch {}
  }
}
function readSnapshot() {
  try {
    const snap = JSON.parse(localStorage.getItem(offlineKey()));
    return snap && snap.key === state.token?.slice(-8) ? snap : null;
  } catch {
    return null;
  }
}
setInterval(saveSnapshot, 15000);
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') saveSnapshot(); });
window.addEventListener('pagehide', saveSnapshot);

/** Messages saved on this device for a room, when the server can't be reached. */
function cachedRoom(id) {
  if (!roomCache.size) roomCache = new Map(readSnapshot()?.rooms ?? []);
  return roomCache.get(id)?.slice() ?? null;
}

function setOffline(on) {
  offline = on;
  $('#offline-bar').classList.toggle('hidden', !on);
}

/** Peiskos opened with no connection: show what was saved, if anything. Returns false if nothing was. */
function startOffline(err) {
  if (!(err instanceof TypeError) || !state.token) return false;
  const snap = readSnapshot();
  if (!snap) return false;
  roomCache = new Map(snap.rooms ?? []);
  state.me = snap.me;
  state.folders = snap.folders ?? [];
  state.favorites = snap.favorites ?? [];
  state.servers = new Map(snap.servers.map((s) => [s.id, s]));
  state.serverOrder = snap.serverOrder ?? [];
  state.dmOrder = snap.dmOrder ?? [];
  snap.servers.forEach(rememberAvatars);
  setOffline(true);
  $('#auth').classList.add('hidden');
  $('#app').classList.remove('hidden');
  $('#me-name').textContent = state.me.displayName || state.me.username;
  setAvatar($('#me-avatar'), state.me.username, state.me.avatar);
  setAvatar($('#tab-avatar'), state.me.username, state.me.avatar);
  setConnected(false, 'Offline');
  if (!state.servers.has(state.serverId)) state.serverId = state.serverOrder[0] ?? null;
  state.inDms = isDm(state.servers.get(state.serverId));
  renderServers();
  showView('rooms');
  selectServer(state.serverId, true);
  renderOutbox();
  waitForServer();
  return true;
}

// Every few seconds, and as soon as the device says it's back online, try the server again.
let waitTimer = null;
function waitForServer() {
  clearTimeout(waitTimer);
  const tryNow = async () => {
    const ok = await fetch(state.serverUrl + '/api/config', { cache: 'no-store' }).then((r) => r.ok, () => false);
    if (!ok) return (waitTimer = setTimeout(tryNow, 5000));
    window.removeEventListener('online', tryNow);
    try {
      await enterApp();
      setOffline(false);
    } catch (err) {
      if (err instanceof TypeError) waitTimer = setTimeout(tryNow, 5000);
    }
  };
  window.addEventListener('online', tryNow);
  waitTimer = setTimeout(tryNow, 5000);
}

// ---- messages waiting to send

const outboxKey = () => `outbox:${state.serverUrl}`;
const readOutbox = () => { try { return JSON.parse(store.get(outboxKey())) || []; } catch { return []; } };
const saveOutbox = (list) => store.set(outboxKey(), list.length ? JSON.stringify(list) : null);

/** Keeps a text message to send later. Returns false for anything that can't wait (files). */
function queueMessage(channelId, body) {
  if (body.attachmentIds?.length || !body.content) return false;
  saveOutbox([...readOutbox(), { id: Date.now() + Math.random(), channelId, body: { content: body.content, replyTo: body.replyTo }, at: Date.now() }]);
  renderOutbox();
  return true;
}

function renderOutbox() {
  const all = readOutbox();
  // This room's waiting messages show greyed out at the end of the chat; the box below lists the rest.
  const here = all.filter((q) => q.channelId === state.channelId);
  const list = all.filter((q) => q.channelId !== state.channelId);
  const cancelButton = (q) => {
    const cancel = Object.assign(document.createElement('button'), { type: 'button', className: 'icon-btn', title: "Don't send", textContent: '✕' });
    cancel.setAttribute('aria-label', "Don't send");
    cancel.onclick = () => { saveOutbox(readOutbox().filter((x) => x.id !== q.id)); renderOutbox(); };
    return cancel;
  };
  const log = $('#messages');
  log.querySelector('.waiting-lines')?.remove();
  const going = sending.filter((x) => x.channelId === state.channelId);
  if (here.length || going.length) {
    const nearBottom = log.scrollHeight - log.scrollTop - log.clientHeight < 80;
    const wrap = document.createElement('div');
    wrap.className = 'waiting-lines';
    // Under someone else's message, your name goes above so it doesn't read as theirs.
    if (state.messages.at(-1)?.authorId !== state.me.id) {
      const head = document.createElement('div');
      head.className = 'waiting-head';
      head.textContent = nameOfPerson(state.me);
      wrap.append(head);
    }
    const line = (content, noteText, buttons) => {
      const row = document.createElement('div');
      row.className = 'waiting-line';
      const text = document.createElement('span');
      text.className = 'waiting-text';
      text.textContent = content;
      row.append(text);
      if (noteText) {
        const note = document.createElement('span');
        note.className = 'waiting-note';
        note.textContent = noteText;
        row.append(note);
      }
      row.append(...buttons);
      return row;
    };
    wrap.append(...going.map((x) => {
      if (!x.failed) return line(x.content, '', []);
      const retry = Object.assign(document.createElement('button'), { type: 'button', className: 'link-btn small', textContent: 'Try again' });
      retry.onclick = () => { dropSending(x.key); sendMessage(x.channelId, x.body, alertError).catch(alertError); };
      const drop = Object.assign(document.createElement('button'), { type: 'button', className: 'icon-btn', title: "Don't send", textContent: '✕' });
      drop.setAttribute('aria-label', "Don't send");
      drop.onclick = () => dropSending(x.key);
      const row = line(x.content, 'Not sent', [retry, drop]);
      row.classList.add('failed');
      return row;
    }), ...here.map((q) => line(q.body.content, 'Waiting to send', [cancelButton(q)])));
    log.append(wrap);
    if (nearBottom) log.scrollTop = log.scrollHeight;
  }
  const box = $('#outbox');
  box.classList.toggle('hidden', !list.length);
  if (!list.length) return box.replaceChildren();
  const head = document.createElement('div');
  head.className = 'outbox-head';
  head.textContent = `Waiting to send · ${list.length === 1 ? '1 message' : `${list.length} messages`}. They go out when you're connected.`;
  box.replaceChildren(head, ...list.map((q) => {
    const row = document.createElement('div');
    row.className = 'outbox-row';
    const where = roomById(q.channelId);
    const label = document.createElement('span');
    label.className = 'outbox-text';
    label.textContent = (where ? `${isDm(where.s) ? dmTitle(where.s) : '#' + where.c.name}: ` : '') + q.body.content;
    row.append(label, cancelButton(q));
    return row;
  }));
}

let flushing = false;
async function flushOutbox() {
  if (flushing || !state.token) return;
  flushing = true;
  try {
    for (const q of readOutbox()) {
      try {
        await api(`/api/channels/${q.channelId}/messages`, { method: 'POST', body: q.body });
      } catch (err) {
        if (err instanceof TypeError) break; // still offline
        toast(`A waiting message couldn't be sent: ${err.message}`);
      }
      saveOutbox(readOutbox().filter((x) => x.id !== q.id));
    }
  } finally {
    flushing = false;
    renderOutbox();
  }
}

/** Forgets what this device kept for this account (logging out). */
function forgetOffline() {
  store.set(offlineKey(), null);
  store.set(outboxKey(), null);
  roomCache = new Map();
  lastSnapshot = '';
}

// ---------------------------------------------------------------- shared from another app (phones)
//
// Installed on Android (from the browser or as the app) and as the iPhone app, Peiskos shows in
// the share menu. In a browser the service worker catches what was shared and opens Peiskos; the
// apps hand it over themselves (on iPhones through a share extension). Either way Peiskos then
// asks which room it goes to.

async function openPendingShare() {
  if (isPhoneApp) return openAppShare();
  if (!new URLSearchParams(location.search).has('share') || !window.caches) return;
  history.replaceState(null, '', location.pathname);
  const cache = await caches.open('burrow-share');
  const meta = await cache.match('/shared/meta').then((r) => r?.json()).catch(() => null);
  if (!meta) return;
  const files = [];
  for (let i = 0; i < (meta.files ?? 0); i++) {
    const r = await cache.match(`/shared/file-${i}`);
    if (r) files.push(new File([await r.blob()], decodeURIComponent(r.headers.get('x-name') || `shared-${i}`), { type: r.headers.get('content-type') || '' }));
  }
  await caches.delete('burrow-share');
  shareInto([meta.title, meta.text, meta.url].filter(Boolean).filter((v, i, all) => all.indexOf(v) === i).join('\n'), files);
}

async function openAppShare() {
  const share = await native('Share', 'take').catch(() => null);
  const files = (share?.files ?? []).map((f) => new File([Uint8Array.from(atob(f.data), (c) => c.charCodeAt(0))], f.name, { type: f.type }));
  shareInto(share?.text ?? '', files);
}
if (isPhoneApp) window.Capacitor.addListener('Share', 'shared', () => { if (state.me) openAppShare().catch(() => {}); });

function shareInto(text, files) {
  if (!text && !files.length) return;
  openPlacePicker({
    title: files.length ? `Share ${files.length === 1 ? 'a file' : `${files.length} files`} to…` : 'Share to…',
    hint: 'Pick a room or conversation. You can add to the message before sending.',
    only: (p) => p.kind !== 'burrow',
    pick: async (p) => {
      await openPlace(p.s, p.c);
      if (text) input.value = input.value ? `${input.value}\n${text}` : text;
      autosize();
      if (files.length) addFiles(files);
      input.focus();
    },
  });
}

// ---------------------------------------------------------------- after logging in

/** Run each time the app is entered: on this device's list of servers, and anything shared into it. */
function afterEnter() {
  rememberAccount();
  setOffline(false);
  renderOutbox();
  openPendingShare().catch(() => {});
  openAppPushAlert();
  // The app icon's "Messages" shortcut (long-press it on Android).
  if (new URLSearchParams(location.search).get('open') === 'dms') {
    history.replaceState(null, '', location.pathname);
    openDms();
    showView('rooms');
  }
}

// ---------------------------------------------------------------- the first time in

// Right after signing up: a picture and name, alerts, and a mic check. Every step can be skipped,
// and it shows once, on the device the account was made on.
function welcomeIfNew() {
  if (store.get('welcome') !== '1') return;
  store.set('welcome', null);
  // An invite opened on the way in goes first; the welcome waits until it's dealt with.
  whenNoModal(() => welcomeStep(0));
}

/** Runs fn now if no modal is open, or once the open one closes. */
function whenNoModal(fn) {
  if ($('#modal').classList.contains('hidden')) return fn();
  const watch = new MutationObserver(() => {
    if (!$('#modal').classList.contains('hidden')) return;
    watch.disconnect();
    setTimeout(() => whenNoModal(fn), 250);
  });
  watch.observe($('#modal'), { attributes: true, attributeFilter: ['class'] });
}

const WELCOME_STEPS = 3;
function welcomeStep(n) {
  stopMicTest();
  if (n >= WELCOME_STEPS) return closeModal();
  const bar = `<div class="welcome-steps" role="img" aria-label="Step ${n + 1} of ${WELCOME_STEPS}">${Array.from({ length: WELCOME_STEPS }, (_, i) => `<i class="${i <= n ? 'on' : ''}"></i>`).join('')}</div>`;
  const row = (next) => `<div class="modal-row"><button type="button" class="btn secondary" id="welcome-skip">Skip</button><button type="button" class="btn" id="welcome-next">${next}</button></div>`;
  const me = state.me;
  if (n === 0) {
    modal(`${bar}<h2>How should friends see you?</h2>
      <div class="welcome-me">
        <button type="button" class="welcome-avatar" id="welcome-avatar" ${state.maxUploadBytes ? '' : 'disabled'} aria-label="Choose a picture"><span class="avatar xl" id="welcome-avatar-pic"></span>${state.maxUploadBytes ? '<span class="welcome-avatar-add">+</span>' : ''}</button>
        <label>Display name<input id="welcome-name" maxlength="32" placeholder="${escapeHtml(me.username)}" value="${escapeHtml(me.displayName ?? '')}" /></label>
      </div>
      <input type="file" id="welcome-file" accept="image/png,image/jpeg,image/gif,image/webp" hidden />
      <div class="error" id="welcome-error"></div>
      ${row('Next')}`, 'welcome-modal');
    setAvatar($('#welcome-avatar-pic'), me.username, me.avatar);
    $('#welcome-avatar').onclick = () => $('#welcome-file').click();
    $('#welcome-file').onchange = async (e) => {
      const file = e.target.files[0];
      e.target.value = '';
      if (!file) return;
      $('#welcome-error').textContent = '';
      $('#welcome-avatar').classList.add('uploading');
      try {
        applyUser(await uploadPicture('/api/me/avatar', await squarePicture(file)));
        setAvatar($('#welcome-avatar-pic'), state.me.username, state.me.avatar);
      } catch (err) { $('#welcome-error').textContent = err.message; }
      finally { $('#welcome-avatar')?.classList.remove('uploading'); }
    };
    $('#welcome-next').onclick = async () => {
      const name = $('#welcome-name').value.trim();
      if (name !== (me.displayName ?? '')) {
        try { applyUser({ ...state.me, ...(await api('/api/me', { method: 'PATCH', body: { displayName: name } })) }); }
        catch (err) { return ($('#welcome-error').textContent = err.message); }
      }
      welcomeStep(1);
    };
  } else if (n === 1) {
    modal(`${bar}<h2>Get alerts</h2>
      <p class="muted">When someone messages you, mentions you or calls, even with Peiskos closed. Your browser asks next.</p>
      <div class="error" id="welcome-error"></div>
      ${row('Turn on alerts')}`, 'welcome-modal');
    $('#welcome-next').onclick = async () => {
      try { await turnOnPush(true); welcomeStep(2); }
      catch (err) { $('#welcome-error').textContent = err.message; $('#welcome-next').textContent = 'Try again'; }
    };
  } else {
    modal(`${bar}<h2>Check your microphone</h2>
      <p class="muted">Say something. The bar moves when Peiskos hears you.</p>
      <div class="vs-test-row"><div class="level-meter"><span id="vs-level"></span></div><button type="button" class="btn secondary" id="vs-test">Test</button></div>
      <p class="small muted" id="vs-test-status"></p>
      ${row('Done')}`, 'welcome-modal');
    $('#vs-test').onclick = () => (micTest ? stopMicTest() : startMicTest());
    if (navigator.mediaDevices?.getUserMedia) startMicTest();
    onModalClose = () => stopMicTest();
  }
  $('#welcome-skip').onclick = () => welcomeStep(n + 1);
}

// ---------------------------------------------------------------- what's new

// whats-new.json says what changed, in words for friends, newest first; lines are only ever added.
// The copy that came with this app is what it has, so "What's new" shows only once you're on the
// version that brings it. The desktop app ships its own copy and the server updates first, so the
// server's copy has more lines while an update waits; the update popup shows those.
// Each device remembers how many lines it has shown.
async function whatsNewLines(url = 'whats-new.json') {
  try {
    const r = await fetch(url, { cache: 'no-cache' });
    return r.ok ? ((await r.json()).entries ?? []).flatMap((e) => e.items) : [];
  } catch { return []; }
}
const whatsNewList = (lines) => `<ul class="whats-new">${lines.map((l) => `<li>${escapeHtml(l)}</li>`).join('')}</ul>`;
let newsTotal = 0; // lines in this app's copy

/** What the server's copy has that this app's doesn't: what the waiting update brings. */
async function updateNews() {
  const [mine, server] = await Promise.all([whatsNewLines(), whatsNewLines(`${state.serverUrl.replace(/\/$/, '')}/whats-new.json`)]);
  newsTotal = mine.length;
  return server.slice(0, Math.max(0, server.length - mine.length));
}

/** After an update, the lines this device hasn't shown yet, once. A new account starts with none. */
async function showWhatsNew(newAccount) {
  const lines = await whatsNewLines();
  if (!lines.length) return;
  newsTotal = lines.length;
  const seen = Number(store.get('whatsNewSeen'));
  // A device that's never shown any (a new account, or before this existed) starts from now.
  if (newAccount || !Number.isFinite(seen) || store.get('whatsNewSeen') == null) return store.set('whatsNewSeen', String(lines.length));
  const unseen = lines.slice(0, Math.max(0, lines.length - seen));
  if (!unseen.length) return;
  whenNoModal(() => {
    if (Number(store.get('whatsNewSeen')) >= lines.length) return; // read in the update popup meanwhile
    modal(`<h2>What's new</h2>${whatsNewList(unseen.slice(0, 8))}
      <div class="modal-row"><button type="button" class="btn" data-close>Got it</button></div>`, 'whats-new-modal');
    store.set('whatsNewSeen', String(lines.length));
  });
}
