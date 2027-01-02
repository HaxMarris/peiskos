// Helpers, theme, the shell (top bar and phone screens), friends, and starting the app.
// Part of Peiskos's client: plain scripts that index.html loads in order, sharing one global scope.
'use strict';

// Small icons for the person card's actions.
const AT_ICON = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 2a10 10 0 1 0 5 18.7l-1-1.7A8 8 0 1 1 20 12v1.2a1.8 1.8 0 0 1-3.6 0V7.5h-2v.9A5 5 0 1 0 15 15.6a3.8 3.8 0 0 0 7-2.4V12A10 10 0 0 0 12 2Zm0 13a3 3 0 1 1 0-6 3 3 0 0 1 0 6Z"/></svg>';
const TAG_ICON = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 3h8l10 10-8 8L3 11V3Zm4.5 6a1.5 1.5 0 1 0 0-3 1.5 1.5 0 0 0 0 3Z"/></svg>';
const SHIELD_ICON = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 2 4 5v6c0 5 3.4 9.7 8 11 4.6-1.3 8-6 8-11V5l-8-3Zm0 2.2 6 2.2V11c0 4-2.6 7.7-6 8.9V4.2Z"/></svg>';
const BLOCK_ICON = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 2a10 10 0 1 0 0 20 10 10 0 0 0 0-20ZM4 12a8 8 0 0 1 12.9-6.3L5.7 16.9A8 8 0 0 1 4 12Zm8 8a8 8 0 0 1-4.9-1.7L18.3 7.1A8 8 0 0 1 12 20Z"/></svg>';

// ---------------------------------------------------------------- helpers

function escapeHtml(s) {
  return String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
}
/** Grey shapes where something is loading: 'cards' (message-like rows), 'lines' (text) or 'grid' (tiles). */
function placeholder(kind = 'lines', n = 3) {
  const widths = [[22, 64], [18, 42], [26, 80, 36], [20, 55], [24, 70]];
  const body = kind === 'grid'
    ? `<div class="ph-grid">${'<span></span>'.repeat(n)}</div>`
    : Array.from({ length: n }, (_, i) => kind === 'cards'
      ? `<div class="skeleton-row"><span class="skeleton-avatar"></span><span class="skeleton-lines">${widths[i % 5].map((w) => `<span style="width:${w}%"></span>`).join('')}</span></div>`
      : `<span class="ph-line" style="width:${[78, 52, 66, 40, 70][i % 5]}%"></span>`).join('');
  return `<div class="placeholder ph-${kind}" role="status" aria-label="Loading">${body}</div>`;
}
function escapeRegex(s) { return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'); }

// Dates and times are written through formatters made once each: making one costs far more than
// using it, and a room draws a time for every message. They're made again when you come back to
// Peiskos, in case the computer's time zone or language changed meanwhile.
const dateFormats = new Map();
function dateFormat(name, options) {
  let f = dateFormats.get(name);
  if (!f) dateFormats.set(name, f = new Intl.DateTimeFormat(undefined, options));
  return f;
}
document.addEventListener('visibilitychange', () => { if (!document.hidden) dateFormats.clear(); });
/** "9:41 PM" */
const clockTime = (d) => dateFormat('clock', { hour: 'numeric', minute: '2-digit' }).format(d);
/** The date and time in full, as toLocaleString() writes them: "11/11/2026, 9:41:07 PM" */
const fullDateTime = (d) => dateFormat('full', { year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric', second: 'numeric' }).format(d);
/** "Wednesday, November 11", with the year when it isn't this one. */
const longDay = (d) => (d.getFullYear() === new Date().getFullYear()
  ? dateFormat('day', { weekday: 'long', month: 'long', day: 'numeric' })
  : dateFormat('day-year', { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' })).format(d);

/** "Today at 9:41 PM", or just "9:41 PM" with `short`, under a date line that already says the day. */
function formatTime(d, { short = false } = {}) {
  const t = clockTime(d);
  if (short) return t;
  const today = new Date();
  const yesterday = new Date(Date.now() - 864e5);
  if (d.toDateString() === today.toDateString()) return `Today at ${t}`;
  if (d.toDateString() === yesterday.toDateString()) return `Yesterday at ${t}`;
  return dateFormat('date', {}).format(d) + ' ' + t;
}

// The first whole character of each word: an emoji (even one made of several, like a flag or a
// family) stays in one piece instead of being cut in half into a broken symbol.
const graphemes = typeof Intl !== 'undefined' && Intl.Segmenter ? new Intl.Segmenter(undefined, { granularity: 'grapheme' }) : null;
const firstChar = (w) => (graphemes ? graphemes.segment(w)[Symbol.iterator]().next().value?.segment : Array.from(w)[0]) ?? '';
function initials(name) {
  return name.split(/\s+/).filter(Boolean).slice(0, 2).map((w) => firstChar(w).toUpperCase()).join('') || '?';
}

// Forest palette for avatars and burrow tiles: spruce, moss, lingonberry, cloudberry, fjord, bark,
// lichen, heather, then clay, deep water, raspberry, pine, dusk, rust bark, slate and clover.
// Each is dark enough for a white initial to read (4.5:1).
const FOREST = ['#2f5440', '#4f7a4b', '#a8423c', '#9a6510', '#3f6878', '#7a5a40', '#6b7a3a', '#7b5a7e',
  '#b0501f', '#2f5f8f', '#8e3b5e', '#1f7470', '#55528f', '#5c3a34', '#4a5560', '#9c4a74'];
const hashOf = (name) => {
  let h = 0;
  for (const c of name) h = (h * 31 + c.charCodeAt(0)) >>> 0;
  return h;
};
const colorFor = (name) => FOREST[hashOf(name) % FOREST.length];

// A person keeps one color everywhere. In a hearth, whoever joined Peiskos first gets the color
// from their name, and someone who would get the same one takes the next that's free there.
const personColors = new Map(); // username -> index in FOREST
function colorHearth(server) {
  const names = [...(server.members ?? [])].sort((a, b) => a.id - b.id).map((m) => m.username);
  const used = new Set(names.map((n) => personColors.get(n)));
  for (const name of names) {
    if (personColors.has(name)) continue;
    let i = hashOf(name) % FOREST.length;
    for (let step = 0; step < FOREST.length && used.has(i); step++) i = (i + 1) % FOREST.length;
    personColors.set(name, i);
    used.add(i);
  }
}
const personColor = (name) => (personColors.has(name) ? FOREST[personColors.get(name)] : colorFor(name));

// Shows the person's picture when they have one, otherwise their first letter on a forest color.
// The color always comes from the username, so a person looks the same in chat and in the members
// list even when the name shown is their display name or a nickname. Pass `userId` when `name` may
// not be the username.
function setAvatar(el, name, picture, userId = null) {
  el.style.backgroundColor = personColor((userId != null && usernameOf(userId)) || name);
  el.style.backgroundImage = picture ? `url("${state.serverUrl}${picture}")` : '';
  el.classList.toggle('has-picture', !!picture);
  el.textContent = picture ? '' : name[0].toUpperCase();
}
function usernameOf(userId) {
  if (userId === state.me?.id) return state.me.username;
  for (const s of state.servers.values()) {
    const m = s.members?.find((m) => m.id === userId);
    if (m) return m.username;
  }
  return null;
}

// Members lists carry everyone's current picture; a message only knows its author's picture
// from when it was loaded, so the members list (and live updates) win when we have them.
function avatarOf(userId, fallback = null) {
  return state.avatars.has(userId) ? state.avatars.get(userId) : fallback;
}
function rememberAvatars(server) {
  colorHearth(server);
  for (const m of server.members) state.avatars.set(m.id, m.avatar ?? null);
}

// Someone (maybe us) changed their picture.
function applyUser(u) {
  state.avatars.set(u.id, u.avatar);
  const fields = { avatar: u.avatar, ...(u.username ? { username: u.username, displayName: u.displayName ?? null } : {}), ...('accent' in u ? { accent: u.accent } : {}),
    ...('birthday' in u ? { birthday: u.birthday } : {}), ...('fireItem' in u ? { fireItem: u.fireItem } : {}), ...('look' in u ? { look: u.look } : {}) };
  for (const s of state.servers.values()) for (const m of s.members) if (m.id === u.id) Object.assign(m, fields);
  for (const list of Object.values(state.friends ?? {})) for (const f of list) if (f.id === u.id) Object.assign(f, fields);
  if (u.id === state.me?.id) {
    Object.assign(state.me, fields);
    $('#me-name').textContent = state.me.displayName || state.me.username;
    setAvatar($('#me-avatar'), state.me.username, u.avatar);
    setAvatar($('#tab-avatar'), state.me.username, u.avatar);
    $('#avatar-remove')?.classList.toggle('hidden', !u.avatar);
  }
  renderMembers();
  renderChannels();
  renderMessages();
}

// An icon's drawing as page nodes: read from its text once, then copied, which is much quicker
// than reading the text again for every message's buttons.
const iconNodes = new Map();
function iconNode(svg) {
  let t = iconNodes.get(svg);
  if (!t) {
    t = document.createElement('template');
    t.innerHTML = svg;
    iconNodes.set(svg, t);
  }
  return t.content.cloneNode(true);
}

function iconButton(label, title, onclick) {
  const b = document.createElement('button');
  b.className = 'icon-btn';
  b.textContent = label;
  b.title = title;
  b.onclick = onclick;
  return b;
}

/**
 * For a row that's clicked as a whole (a room, a conversation, a person): its name becomes the part
 * the keyboard lands on, and Enter or Space there clicks the row. The row stays a plain list item,
 * so the buttons inside it are still buttons of their own, and a screen reader hears what the row
 * does: a link for somewhere you go, a button for something that opens.
 */
function rowMain(row, main, { role = 'button', label = '', current = false } = {}) {
  row.classList.add('focus-row');
  main.classList.add('row-main');
  main.tabIndex = 0;
  main.setAttribute('role', role);
  if (label) main.setAttribute('aria-label', label);
  if (current) main.setAttribute('aria-current', role === 'link' ? 'page' : 'true');
  return main;
}
/** A row's name for a screen reader: the parts that apply, in order. */
const rowLabel = (...parts) => parts.filter(Boolean).join(', ');

/**
 * Redraws a list without dropping the keyboard. Lists are rebuilt whenever something in them
 * changes, which would otherwise throw the focus back to the top of the page. Rows carry a
 * data-key: focus returns to the same row (and the same button in it), or, when that row is gone,
 * to the one now in its place.
 */
function keepFocus(box, redraw) {
  const had = box.contains(document.activeElement) ? document.activeElement : null;
  const row = had?.closest('[data-key]');
  if (!row) return redraw();
  const stops = (r) => [...r.querySelectorAll('.row-main, button')];
  const key = row.dataset.key;
  const stop = stops(row).indexOf(had);
  const place = [...box.querySelectorAll('[data-key]')].indexOf(row);
  redraw();
  if (box.contains(document.activeElement)) return;
  const rows = [...box.querySelectorAll('[data-key]')];
  const same = rows.find((r) => r.dataset.key === key);
  const next = same ?? rows[Math.min(place, rows.length - 1)];
  if (next) ((same && stops(next)[stop]) || stops(next)[0])?.focus({ preventScroll: true });
}

function alertError(err) { notice(err?.message || String(err)); }

// ---------------------------------------------------------------- theme & panes

function currentTheme() {
  return document.documentElement.dataset.theme || (matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light');
}
/** 'light', 'dark', or 'system' to follow the device. Chosen in Your account › Settings. */
function setThemeMode(mode) {
  if (mode === 'system') delete document.documentElement.dataset.theme;
  else document.documentElement.dataset.theme = mode;
  store.set('theme', mode === 'system' ? null : mode);
}

const memberPane = $('#member-pane');
if (store.get('membersHidden') === '1') memberPane.classList.add('collapsed');
$('#members-toggle').onclick = () => {
  if (matchMedia('(max-width: 980px)').matches) return memberPane.classList.toggle('open');
  const hidden = memberPane.classList.toggle('collapsed');
  store.set('membersHidden', hidden ? '1' : null);
};
$('#members-close').onclick = () => memberPane.classList.remove('open');

// ---------------------------------------------------------------- the shell: top bar, phone screens, your menu
//
// On a computer everything is on screen at once. A phone shows one screen at a time:
// "rooms" (the burrow's rooms and fires, with the tab bar) or "chat" (one room).

const isPhone = () => matchMedia('(max-width: 760px)').matches;

function showView(view) {
  const changed = $('#app').dataset.view !== view;
  $('#app').dataset.view = view;
  if (view !== 'rooms') $('#app').classList.remove('swiped');
  if (view === 'rooms') closeHome(); // before the top bar is drawn again, which says Home while you're there
  // The open room's badges depend on whether its chat is showing (see readingNow).
  if (changed && state.me) { renderServers(); renderChannels(); }
  if (view === 'rooms') {
    memberPane.classList.remove('open');
    // Leaving a room on a phone takes the keyboard with it, rather than leaving it over the room list.
    if (isPhone() && $('.chat').contains(document.activeElement)) document.activeElement.blur();
  }
  if (view === 'chat') markReadSoon();
}
$('#chat-back').onclick = () => showView('rooms');
$('#tab-burrows').onclick = () => {
  // lastServer may be a conversation (it's whatever was open last), so go back to the last hearth.
  const last = Number(store.get('lastHearth'));
  if (state.inDms) selectServer(state.serverOrder.includes(last) ? last : state.serverOrder[0] ?? null);
  showView('rooms');
};
$('#tab-messages').onclick = () => { if (!state.inDms) openDms(); showView('rooms'); };

function toggleMeMenu(anchor) {
  const menu = $('#me-menu');
  if (!menu.classList.contains('hidden')) return closeMeMenu();
  menu.anchor = anchor;
  menu.classList.remove('hidden');
  anchor.setAttribute('aria-expanded', 'true');
  if (!isPhone()) {
    const r = boxOf(anchor);
    menu.style.left = `${Math.max(8, r.right - menu.offsetWidth)}px`;
    menu.style.top = `${r.bottom + 8}px`;
  } else menu.style.left = menu.style.top = '';
  menu.querySelector('button').focus();
}
function closeMeMenu() {
  const menu = $('#me-menu');
  if (menu.classList.contains('hidden')) return;
  fadeOut(menu, 'menu');
  menu.classList.add('hidden');
  menu.anchor?.setAttribute('aria-expanded', 'false');
}
$('#me-btn').onclick = (e) => { e.stopPropagation(); toggleMeMenu($('#me-btn')); };
$('#tab-you').onclick = (e) => { e.stopPropagation(); toggleMeMenu($('#tab-you')); };
$('#me-menu').onclick = (e) => { if (e.target.closest('button')) closeMeMenu(); else e.stopPropagation(); };
$('#account-btn').onclick = () => openAccount();
for (const b of document.querySelectorAll('#me-menu [data-status]')) b.onclick = () => setMyStatus(b.dataset.status);
$('#custom-status-btn').onclick = () => openCustomStatus();
$('#inbox-btn').onclick = () => openInbox();
$('#saved-btn').onclick = () => openSaved();
$('#scheduled-btn').onclick = () => openScheduledList();
document.addEventListener('click', closeMeMenu);
document.addEventListener('keydown', (e) => {
  if (e.key !== 'Escape') return;
  const menu = $('#me-menu'), back = menu.contains(document.activeElement);
  closeMeMenu();
  if (back) menu.anchor?.focus();
});
$('#me-menu').addEventListener('keydown', (e) => menuKeys(e));

// A short drop goes unnoticed; one that lasts a few seconds gets a strip at the top.
let connBarTimer = null;
let connHintTimer = null;
function setConnected(ok, text) {
  $('#conn-status').classList.toggle('ok', ok);
  $('#conn-status').textContent = text;
  $('#me-btn').classList.toggle('offline', !ok);
  if (ok || text !== 'Reconnecting…') {
    clearTimeout(connBarTimer);
    clearTimeout(connHintTimer);
    connBarTimer = connHintTimer = null;
    $('#conn-text').textContent = 'Reconnecting…';
    return $('#conn-bar').classList.add('hidden');
  }
  // Each failed retry lands here again; the first one starts the clock.
  connBarTimer ??= setTimeout(() => $('#conn-bar').classList.toggle('hidden', !state.token || offline), 3000);
  connHintTimer ??= setTimeout(explainNoConnection, 60000);
}

// A minute in, with the server answering everything else, something is stopping the live connection.
async function explainNoConnection() {
  const timer = connHintTimer;
  const up = await fetch(state.serverUrl + '/api/config', { cache: 'no-store', signal: AbortSignal.timeout(8000) }).then((r) => r.ok, () => false);
  if (connHintTimer !== timer) return; // connected again while asking
  if (up) $('#conn-text').textContent = 'Still reconnecting. A VPN, antivirus or this network may be blocking it.';
  else connHintTimer = null; // the server's down or you're offline: ask again later
}
$('#conn-retry').onclick = () => { clearTimeout(wsTimer); connect(); };

// Where you can get back to the voice room from: the chip in the top bar, and the pill above a phone's chat.
function renderVoicePlaces() {
  const voice = state.voice;
  const ch = voice && [...state.servers.values()].flatMap((s) => s.channels).find((c) => c.id === voice.channelId);
  $('#campfire-chip').classList.toggle('hidden', !ch);
  $('#voice-pill').classList.toggle('hidden', !ch || state.stageOpen);
  const game = ch && gameToReturnTo();
  $('#game-chip').classList.toggle('hidden', !game || state.stageOpen);
  if (!ch) return;
  const here = ch.voiceUsers?.length || 1;
  $('#campfire-chip-label').textContent = `${ch.name} · `;
  $('#campfire-chip-count').textContent = here;
  $('#campfire-chip').title = `You're in ${ch.name}. Open it.`;
  const live = [...state.sharing].find(([id, sh]) => id !== state.me.id && sh.screen);
  if (game) {
    $('#game-chip-label').textContent = `Back to ${game.title}`;
    $('#game-chip').title = `Back to ${game.title}`;
  }
  $('#voice-pill-label').textContent = game ? `Back to ${game.title}`
    : `In ${ch.name}` + (live ? ` · ${nameOf(live[0])} is live` : ` · ${here} here`);
}
// The game you left the fire's stage on, if it's still going.
function gameToReturnTo() {
  if (!state.voice || gamePop?.kind === state.leftGame) return null; // it's in its own window
  if (state.leftGame === 'game' && gamePlay) return { title: gamePlay.frame.title || 'the game', open: showGame };
  if (state.leftGame === 'casino' && ifCasino(() => casino.channelId !== null)) return { title: 'the casino', open: () => whenCasino(() => openCasino()) };
  if (state.leftGame === 'fishing' && fishing.play) return { title: 'Fireside Angler', open: openFishing };
  if (state.leftGame === 'theater' && theater.state) return { title: theater.state.movie.name, open: openTheater };
  return null;
}
function backToGame() {
  const game = gameToReturnTo();
  if (!game) return goToVoice();
  const s = [...state.servers.values()].find((x) => x.channels.some((c) => c.id === state.voice.channelId));
  if (s && s.id !== state.serverId) selectServer(s.id);
  showView('chat');
  game.open();
}
function goToVoice() {
  if (!state.voice) return;
  const s = [...state.servers.values()].find((x) => x.channels.some((c) => c.id === state.voice.channelId));
  if (s && s.id !== state.serverId) selectServer(s.id);
  showView('chat');
  if (state.stageOpen && state.stageShow === 'video') { state.stageShow = 'fire'; focusKey = null; renderStage(); }
  openStage();
}
$('#campfire-chip').onclick = goToVoice;
$('#voice-pill').onclick = () => (gameToReturnTo() ? backToGame() : goToVoice());
$('#game-chip').onclick = backToGame;
$('#game-chip-icon').innerHTML = GAME_ICON;

// The top of someone's card: banner (or their colour), picture, names and about me.
// `s` is the burrow you opened it from, for their nickname and role colour there.
function profileHeader(p, s) {
  const el = document.createElement('div');
  el.className = 'profile-head';
  if (p.accent) el.style.setProperty('--card-accent', p.accent);
  const banner = document.createElement('div');
  banner.className = 'profile-banner' + (p.banner ? ' has-picture' : '');
  if (p.banner) banner.style.backgroundImage = `url("${state.serverUrl}${p.banner}")`;
  const av = document.createElement('span');
  av.className = 'avatar xl profile-avatar';
  setAvatar(av, p.displayName || p.username, avatarOf(p.id, p.avatar), p.id);
  const names = document.createElement('div');
  names.className = 'profile-names';
  const h = document.createElement('h2');
  h.textContent = p.deleted ? 'Deleted user' : nameOfPerson(p);
  const color = s && roleColor(s, p.id);
  if (color) { h.classList.add('named'); h.style.setProperty('--name', color); }
  names.append(h);
  if (!p.deleted) {
    const sub = document.createElement('span');
    sub.className = 'profile-username';
    sub.textContent = `@${p.username}${p.nickname && p.displayName && p.nickname !== p.displayName ? ` · ${p.displayName}` : ''}`;
    names.append(sub);
  }
  el.append(banner, av, names);
  if (p.birthday && !p.deleted) {
    const b = document.createElement('p');
    b.className = 'profile-birthday';
    b.innerHTML = `${paintedIcon('cake')} ${escapeHtml(birthdayText(p.birthday))}${isBirthdayToday(p.birthday) ? ', today!' : ''}`;
    el.append(b);
  }
  if (p.bio) {
    const bio = document.createElement('p');
    bio.className = 'profile-bio';
    bio.textContent = p.bio;
    el.append(bio);
  }
  return el;
}

// Someone's card: who they are, their status, and what you can do: message them, add them as a
// friend, change how loud they are for you, block them, or manage them in this burrow.
// `s` is null when opened from your friends list.
function openPerson(s, m) {
  const me = m.id === state.me.id;
  const inVoice = s && state.voice && s.channels.some((c) => c.id === state.voice.channelId && c.voiceUsers?.includes(m.id));
  const sharing = inVoice ? state.sharing.get(m.id) : null;
  const top = s ? shownRole(s, m) : null;
  const status = sharing?.screen ? 'Sharing their screen' : inVoice ? 'By the fire with you' : m.online ? STATUS_LABELS[statusOf(m)] : 'Offline';
  modal(`<div class="profile-card" id="profile-card"></div>
    <div class="person-meta">
      ${m.deleted ? '' : `<span class="person-status${sharing?.screen ? ' live' : ''}"><span class="status-dot ${statusOf(m)}"></span>${escapeHtml(status)}</span>`}
      ${presenceLine(m) ? `<span class="person-custom">${presenceLine(m, true)}</span>` : ''}
      ${isHost(s, m.id) ? '<span class="owner-badge">host</span>' : top ? `<span class="owner-badge role" style="--role:${escapeHtml(top.color)}">${escapeHtml(top.name)}</span>` : ''}
      <span class="person-facts" id="profile-extra"></span>
      <div class="achievements hidden" id="profile-badges"></div>
      <div class="achievements hidden" id="profile-trophies"></div>
    </div>
    ${sharing?.screen || sharing?.camera ? `<button class="btn" id="person-watch">${sharing.screen ? 'Watch stream' : 'See camera'}</button>` : ''}
    ${inVoice && !me ? `<div class="person-sliders">
      ${sharing?.screen ? `<label>Stream volume <span id="pv-stream-val"></span>
        <input type="range" id="pv-stream" min="0" max="200" step="5" value="${Math.round(streamVolumeFor(m.id) * 100)}" /></label>` : ''}
      <label>Voice volume <span id="pv-voice-val"></span>
        <input type="range" id="pv-voice" min="0" max="200" step="5" value="${Math.round(volumeFor(m.id) * 100)}" /></label>
      <span class="small muted">Only changes it for you.</span>
    </div>` : ''}
    <div class="person-actions" id="person-actions"></div>`, 'sheet profile-modal');
  const card = $('#profile-card');
  let profile = { ...m };
  const draw = () => card.replaceChildren(profileHeader(profile, s));
  draw();
  const pct = (v) => (v === 0 ? 'Muted' : `${Math.round(v * 100)}%`);
  const sliders = [['#pv-stream', streamVolumeFor, setStreamVolume], ['#pv-voice', volumeFor, setVolume]];
  for (const [sel, get, set] of sliders) {
    const r = $(sel);
    if (!r) continue;
    const show = () => ($(sel + '-val').textContent = pct(get(m.id)));
    r.oninput = () => { set(m.id, Number(r.value) / 100); show(); renderStage(); };
    r.onchange = () => renderChannels();
    show();
  }
  $('#person-watch')?.addEventListener('click', () => { closeModal(); goToVoice(); openVideo(`${m.id}:${sharing?.screen ? 'screen' : 'camera'}`); });

  const actions = (friend) => {
    const box = $('#person-actions');
    if (!box) return;
    const main = [], list = [];
    // The one or two things you'd most likely do are buttons; the rest sit underneath as a short list.
    const btn = (label, fn, icon, cls = '') => {
      const b = Object.assign(document.createElement('button'), { type: 'button', className: `btn ${cls}`, onclick: fn });
      b.innerHTML = `${icon}<span>${escapeHtml(label)}</span>`;
      main.push(b);
    };
    const add = (label, fn, cls = '', icon = '') => {
      const b = Object.assign(document.createElement('button'), { type: 'button', className: `action ${cls}`, onclick: fn });
      b.innerHTML = `${icon}<span>${escapeHtml(label)}</span>`;
      list.push(b);
    };
    if (me) {
      btn('Edit your profile', () => openAccount('profile'), PEN_ICON);
      if (s && !isDm(s)) add(`Change nickname in ${s.name}`, () => openNickname(s), '', TAG_ICON);
      if (s && !isDm(s) && rolesOf(s, m).length > 1) add('Role to show', () => openShownRole(s), '', SHIELD_ICON);
    } else if (!m.deleted) {
      const blocked = isBlocked(m.id);
      if (!blocked && !(s && isDm(s) && !s.group)) btn('Message', () => openDm(m.id), CHAT_ICON);
      if (s && !isDm(s) && !blocked) add('Mention', () => {
        closeModal();
        memberPane.classList.remove('open');
        input.value = `${input.value}${input.value && !input.value.endsWith(' ') ? ' ' : ''}@${m.username} `;
        autosize();
        showView('chat');
        input.focus();
      }, '', AT_ICON);
      if (!blocked) {
        if (friend === 'friends') add('Remove friend', async () => (await askConfirm(`Remove ${nameOfPerson(m)} from your friends?`)) && friendAction(m.id, 'remove', redraw), '', FRIENDS_ICON);
        else if (friend === 'incoming') btn('Accept friend request', () => friendAction(m.id, 'accept', redraw), FRIENDS_ICON, 'secondary');
        else if (friend === 'outgoing') btn('Request sent', () => friendAction(m.id, 'remove', redraw), FRIENDS_ICON, 'secondary');
        else btn('Add friend', () => friendAction(m.id, 'add', redraw), FRIENDS_ICON, 'secondary');
      }
      if (!blocked && canGift(s, m.id)) add((s.gifts?.sent ?? []).some((g) => g.toId === m.id) ? 'Your gift for them' : 'Leave a gift', () => openGiftPicker(s, m.id), '', GIFT_ICON);
      if (s && canActOn(s, m)) add(`Manage ${nameOfPerson(m)}`, () => openMemberMenu(s, m), '', SHIELD_ICON);
      add(blocked ? 'Unblock' : 'Block', () => toggleBlock(m, redraw), 'danger-item', BLOCK_ICON);
    }
    const row = document.createElement('div');
    row.className = 'person-buttons';
    row.append(...main);
    box.replaceChildren(...(main.length ? [row] : []), ...list);
  };
  const redraw = () => actions(profile.friend ?? friendStateOf(m.id));
  actions(friendStateOf(m.id));
  // The rest of the card (about me, banner, burrows you share) comes from the server.
  api(`/api/users/${m.id}`).then((p) => {
    if (!card.isConnected) return;
    profile = { ...m, ...p, nickname: m.nickname };
    draw();
    const extra = [];
    if (p.joinedAt && !p.deleted) extra.push([CALENDAR_ICON, `On Peiskos since ${formatDay(p.joinedAt)}`]);
    if (p.mutualBurrows?.length) extra.push([PEOPLE_ICON, `Hearths you share: ${p.mutualBurrows.map((b) => b.name).join(', ')}`]);
    $('#profile-extra').innerHTML = extra.map(([icon, text]) => `<span class="person-fact">${icon}<span>${escapeHtml(text)}</span></span>`).join('');
    const badges = p.achievements ?? [];
    if (badges.length && $('#profile-badges')) {
      const got = badges.filter((b) => b.earned).length;
      $('#profile-badges').innerHTML = `<span class="small muted achievements-count">${me ? `${got} of ${badges.length} achievements` : `Achievements · ${got}`}</span>${badges.map((b) =>
        `<span class="achievement${b.earned ? '' : ' locked'}" tabindex="0" role="img" aria-label="${escapeHtml(`${b.title}: ${b.how}${b.earned ? '' : ' (not yet)'}`)}" title="${escapeHtml(`${b.title}: ${b.how}${b.earned ? '' : ' (not yet)'}`)}">${emojiHtml(b.icon)}</span>`).join('')}`;
      $('#profile-badges').classList.remove('hidden');
    }
    if (p.trophies?.length && $('#profile-trophies')) {
      $('#profile-trophies').innerHTML = trophiesHtml(p.trophies);
      $('#profile-trophies').classList.remove('hidden');
    }
    redraw();
  }).catch(() => {});
}

// The person card for someone you only know by id (a friend, a reply, a reaction).
function openPersonById(userId) {
  const here = state.servers.get(state.serverId);
  const mem = here?.members.find((x) => x.id === userId);
  if (mem) return openPerson(here, mem);
  const f = Object.values(state.friends ?? {}).flat().find((x) => x.id === userId);
  if (f) return openPerson(null, f);
  for (const s of state.servers.values()) {
    const x = s.members.find((y) => y.id === userId);
    if (x) return openPerson(null, { ...x, nickname: null });
  }
}

function openNickname(s) {
  const mine = s.members.find((x) => x.id === state.me.id);
  modal(`<h2>Your nickname in ${escapeHtml(s.name)}</h2>
    <form id="nick-form">
      <label>Nickname<input id="nick-input" maxlength="32" placeholder="${escapeHtml(state.me.displayName || state.me.username)}" value="${escapeHtml(mine?.nickname ?? '')}" /></label>
      <span class="small muted">Only shown in this hearth. Leave it empty to use your display name.</span>
      <div class="error" id="nick-error"></div>
      <div class="modal-row"><button type="button" class="btn secondary" data-close>Cancel</button><button type="submit" class="btn">Save</button></div>
    </form>`);
  $('#nick-form').onsubmit = async (e) => {
    e.preventDefault();
    try {
      const srv = await api(`/api/servers/${s.id}/nickname`, { method: 'PATCH', body: { nickname: $('#nick-input').value } });
      state.servers.set(srv.id, srv);
      closeModal();
      renderMembers();
      renderMessages();
    } catch (err) { $('#nick-error').textContent = err.message; }
  };
}

// Which of your roles shows under your name (and colors it). "Top role" follows your roles as they change.
function openShownRole(s) {
  const mine = s.members.find((x) => x.id === state.me.id);
  const roles = rolesOf(s, mine);
  const picked = roles.some((r) => r.id === mine?.shownRoleId) ? mine.shownRoleId : '';
  const option = (value, label, color) => `<li><label class="check">
    <input type="radio" name="shown-role" value="${value}" ${String(picked) === String(value) ? 'checked' : ''} />
    ${color ? roleDot(color) : ''}<span>${label}</span></label></li>`;
  modal(`<h2>Role to show in ${escapeHtml(s.name)}</h2>
    <form id="shown-role-form">
      <ul class="access-list">
        ${option('', `Top role <span class="small muted">(${escapeHtml(roles[0]?.name ?? '')})</span>`)}
        ${roles.map((r) => option(r.id, escapeHtml(r.name), r.color)).join('')}
      </ul>
      <div class="error" id="shown-role-error"></div>
      <div class="modal-row"><button type="button" class="btn secondary" data-close>Cancel</button><button type="submit" class="btn">Save</button></div>
    </form>`);
  $('#shown-role-form').onsubmit = async (e) => {
    e.preventDefault();
    const value = $('#shown-role-form input[name="shown-role"]:checked')?.value ?? '';
    try {
      const srv = await api(`/api/servers/${s.id}/shown-role`, { method: 'PATCH', body: { roleId: value ? Number(value) : null } });
      state.servers.set(srv.id, srv);
      closeModal();
      renderMembers();
      renderMessages();
    } catch (err) { $('#shown-role-error').textContent = err.message; }
  };
}

// ---------------------------------------------------------------- friends and blocking

function setFriends(f) {
  state.friends = { friends: f.friends ?? [], incoming: f.incoming ?? [], outgoing: f.outgoing ?? [], blocked: f.blocked ?? [] };
  if (state.inDms) renderChannels();
  updateFriendsBadge();
  if ($('#friends-panel')) renderFriendsPanel();
}
async function loadFriends() {
  try { setFriends(await api('/api/friends')); } catch {}
}
const friendStateOf = (id) => {
  const f = state.friends;
  if (!f) return null;
  return f.friends.some((x) => x.id === id) ? 'friends' : f.incoming.some((x) => x.id === id) ? 'incoming' : f.outgoing.some((x) => x.id === id) ? 'outgoing' : null;
};
function updateFriendsBadge() {
  const n = state.friends?.incoming.length ?? 0;
  $('#friends-row .ping-count')?.replaceChildren(n > 99 ? '99+' : String(n));
  $('#friends-row .ping-count')?.classList.toggle('hidden', !n);
}

async function friendAction(userId, what, after) {
  try {
    if (what === 'add') setFriends(await api('/api/friends', { method: 'POST', body: { userId } }));
    else if (what === 'accept') setFriends(await api(`/api/friends/${userId}/accept`, { method: 'POST' }));
    else setFriends(await api(`/api/friends/${userId}`, { method: 'DELETE' }));
    toast(what === 'add' ? (friendStateOf(userId) === 'friends' ? "You're friends now." : 'Friend request sent.') : what === 'accept' ? "You're friends now." : 'Done.');
    after?.();
  } catch (err) { alertError(err); }
}

async function toggleBlock(m, after) {
  const blocked = isBlocked(m.id);
  if (!blocked && !(await askConfirm(`Block ${nameOfPerson(m)}? Their messages are folded away, they can't message you or send you friend requests, and you're no longer friends.`))) return;
  try {
    Object.assign(state.me, blocked
      ? await api(`/api/blocks/${m.id}`, { method: 'DELETE' })
      : await api('/api/blocks', { method: 'POST', body: { userId: m.id } }));
    toast(blocked ? `${nameOfPerson(m)} is unblocked.` : `${nameOfPerson(m)} is blocked.`);
    renderMessages();
    loadFriends();
    after?.();
  } catch (err) { alertError(err); }
}

// Friends: who's online across all your burrows, requests both ways, and people you've blocked.
let friendsTab = 'online';
function openFriends(tab) {
  if (tab) friendsTab = tab;
  else if (state.friends?.incoming.length) friendsTab = 'requests';
  modal(`<div id="friends-panel" class="friends-panel">
    <h2>Friends</h2>
    <form id="add-friend" class="inline-form">
      <input id="add-friend-name" placeholder="Add a friend by their username" autocomplete="off" maxlength="40" />
      <button type="submit" class="btn">Send request</button>
    </form>
    <div class="error" id="add-friend-error"></div>
    <div class="tabs" role="tablist" id="friends-tabs"></div>
    <ul class="friend-list" id="friend-list"></ul>
  </div>`, 'sheet');
  $('#add-friend').onsubmit = async (e) => {
    e.preventDefault();
    $('#add-friend-error').textContent = '';
    const username = $('#add-friend-name').value.trim();
    if (!username) return;
    try {
      setFriends(await api('/api/friends', { method: 'POST', body: { username } }));
      $('#add-friend-name').value = '';
      toast(state.friends.friends.some((f) => f.username.toLowerCase() === username.replace(/^@/, '').toLowerCase()) ? "You're friends now." : 'Friend request sent.');
    } catch (err) { $('#add-friend-error').textContent = err.message; }
  };
  renderFriendsPanel();
  loadFriends();
}

function renderFriendsPanel() {
  const f = state.friends ?? { friends: [], incoming: [], outgoing: [], blocked: [] };
  const online = f.friends.filter((x) => x.online);
  const tabs = [['online', `Online · ${online.length}`], ['all', `All · ${f.friends.length}`], ['requests', `Requests${f.incoming.length ? ` · ${f.incoming.length}` : ''}`], ['blocked', 'Blocked']];
  $('#friends-tabs').innerHTML = tabs.map(([id, label]) => `<button type="button" role="tab" data-tab="${id}" aria-selected="${id === friendsTab}">${label}</button>`).join('');
  for (const b of $('#friends-tabs').querySelectorAll('button')) b.onclick = () => { friendsTab = b.dataset.tab; renderFriendsPanel(); };
  const sorted = (list) => [...list].sort((a, b) => !!b.online - !!a.online || nameOfPerson(a).localeCompare(nameOfPerson(b)));
  const rows = [];
  const row = (p, sub, buttons) => {
    const li = document.createElement('li');
    const av = document.createElement('span');
    av.className = 'avatar-wrap';
    av.innerHTML = `<span class="avatar"></span>${'online' in p ? `<span class="status-dot ${statusOf(p)}"></span>` : ''}`;
    setAvatar(av.firstChild, p.displayName || p.username, avatarOf(p.id, p.avatar), p.id);
    const text = document.createElement('button');
    text.type = 'button';
    text.className = 'friend-text';
    text.innerHTML = `<b>${escapeHtml(nameOfPerson(p))}</b><span class="small muted">${sub}</span>`;
    text.onclick = () => openPerson(null, p);
    li.append(av, text, ...buttons);
    rows.push(li);
  };
  const btn = (label, fn, cls = 'secondary') => Object.assign(document.createElement('button'), { type: 'button', className: `btn ${cls}`, textContent: label, onclick: fn });
  const heading = (text) => rows.push(Object.assign(document.createElement('li'), { className: 'friend-heading', textContent: text }));
  if (friendsTab === 'online' || friendsTab === 'all') {
    const list = sorted(friendsTab === 'online' ? online : f.friends);
    for (const p of list) row(p, presenceLine(p) || `@${escapeHtml(p.username)} · ${STATUS_LABELS[statusOf(p)]}`, [btn('Message', () => openDm(p.id))]);
    if (!list.length) rows.push(Object.assign(document.createElement('li'), { innerHTML: friendsTab === 'online' && f.friends.length ? emptyNote('No friends online') : emptyNote('No friends yet', 'Add someone by their username above, or from their card in a hearth.') }));
  } else if (friendsTab === 'requests') {
    if (f.incoming.length) heading('Asking to be your friend');
    for (const p of f.incoming) row(p, `@${escapeHtml(p.username)}`, [btn('Accept', () => friendAction(p.id, 'accept'), ''), btn('Decline', () => friendAction(p.id, 'remove'))]);
    if (f.outgoing.length) heading('Waiting on them');
    for (const p of f.outgoing) row(p, `@${escapeHtml(p.username)}`, [btn('Cancel', () => friendAction(p.id, 'remove'))]);
    if (!f.incoming.length && !f.outgoing.length) rows.push(Object.assign(document.createElement('li'), { className: 'hint', textContent: 'No friend requests.' }));
  } else {
    for (const p of f.blocked) row(p, `@${escapeHtml(p.username)}`, [btn('Unblock', () => toggleBlock(p))]);
    if (!f.blocked.length) rows.push(Object.assign(document.createElement('li'), { className: 'hint', textContent: "You haven't blocked anyone." }));
  }
  $('#friend-list').replaceChildren(...rows);
}

// ---------------------------------------------------------------- start

if (resetLinkToken && !isApp) showAuth();
else if (state.token && state.serverUrl) resolveServerUrl().then(enterApp).catch((err) => startOffline(err) || showAuth());
else showAuth();

// Buttons with a keyboard shortcut say so when you point at them.
$('#search-btn').title = withKey('Search messages', 'Ctrl+F');
$('#burrow-switch').title = withKey('Go to a room, conversation or hearth', 'Ctrl+K');

// ---- hover cards: pointing at someone's name or picture for a moment shows who they are and
// what they're up to, with a button to message them. Clicking still opens their full card.
let hoverTimer = null;
let hoverFor = null;
function closeHoverCard() {
  clearTimeout(hoverTimer);
  hoverFor = null;
  $('#hover-card')?.remove();
}
function showHoverCard(anchor, userId) {
  const s = state.servers.get(state.serverId);
  const m = s?.members.find((x) => x.id === userId)
    ?? [...state.servers.values()].flatMap((x) => x.members).find((x) => x.id === userId);
  if (!m || m.deleted) return;
  closeHoverCard();
  hoverFor = anchor;
  const card = document.createElement('div');
  card.id = 'hover-card';
  card.className = 'hover-card';
  card.setAttribute('role', 'tooltip');
  const av = document.createElement('span');
  av.className = 'avatar lg';
  setAvatar(av, nameOfPerson(m), avatarOf(m.id, m.avatar), m.id);
  const text = document.createElement('div');
  text.className = 'hover-text';
  const status = m.online ? STATUS_LABELS[statusOf(m)] : 'Offline';
  text.innerHTML = `<b>${escapeHtml(nameOfPerson(m))}</b><span class="small muted">@${escapeHtml(m.username)}</span>
    <span class="small hover-status"><span class="status-dot ${statusOf(m)}"></span>${escapeHtml(status)}</span>
    ${presenceLine(m) ? `<span class="small muted">${presenceLine(m)}</span>` : ''}`;
  const top = document.createElement('div');
  top.className = 'hover-top';
  top.append(av, text);
  const actions = document.createElement('div');
  actions.className = 'hover-actions';
  if (m.id !== state.me.id) {
    const msg = Object.assign(document.createElement('button'), { type: 'button', className: 'btn', textContent: 'Message' });
    msg.onclick = () => { closeHoverCard(); openDm(m.id); };
    actions.append(msg);
  }
  const more = Object.assign(document.createElement('button'), { type: 'button', className: 'btn secondary', textContent: 'Profile' });
  more.onclick = () => { closeHoverCard(); openPersonById(m.id); };
  actions.append(more);
  card.append(top, actions);
  document.body.append(card);
  // Beside what you pointed at, kept on screen.
  const r = boxOf(anchor);
  const w = card.offsetWidth, h = card.offsetHeight;
  const left = r.right + 8 + w < pageWidth() ? r.right + 8 : Math.max(8, r.left - w - 8);
  card.style.left = `${left}px`;
  card.style.top = `${Math.min(Math.max(8, r.top - 8), pageHeight() - h - 8)}px`;
  card.onmouseleave = (e) => { if (!anchor.contains(e.relatedTarget)) closeHoverCard(); };
}
document.addEventListener('mouseover', (e) => {
  if (isPhone() || !matchMedia('(hover: hover)').matches) return;
  if (e.target.closest('#hover-card')) return clearTimeout(hoverTimer);
  const el = e.target.closest('[data-hover-user]');
  if (el === hoverFor) return;
  clearTimeout(hoverTimer);
  if (!el) {
    if (hoverFor) hoverTimer = setTimeout(closeHoverCard, 250);
    return;
  }
  hoverTimer = setTimeout(() => showHoverCard(el, Number(el.dataset.hoverUser)), 450);
});
document.addEventListener('mousedown', (e) => { if (!e.target.closest('#hover-card')) closeHoverCard(); });
document.addEventListener('keydown', (e) => { if (e.key === 'Escape') closeHoverCard(); });

// Rows of tabs that scroll sideways on a narrow screen (a hearth's or your account's settings on a phone,
// the casino's games and its Cases views) fade out at an edge while there's more past it, so the cut-off
// tab reads as "scroll for more" rather than as a mistake.
const SCROLL_ROWS = '.tabs, .casino-tabs, .cases-nav';
function markScrollEdges(row) {
  const more = row.scrollWidth - row.clientWidth > 2;
  row.classList.toggle('more-start', more && row.scrollLeft > 2);
  row.classList.toggle('more-end', more && row.scrollLeft + row.clientWidth < row.scrollWidth - 2);
}
let scrollEdgesQueued = false;
function markAllScrollEdges() {
  if (scrollEdgesQueued) return;
  scrollEdgesQueued = true;
  requestAnimationFrame(() => { scrollEdgesQueued = false; document.querySelectorAll(SCROLL_ROWS).forEach(markScrollEdges); });
}
document.addEventListener('scroll', (e) => { if (e.target instanceof Element && e.target.matches(SCROLL_ROWS)) markScrollEdges(e.target); }, true);
addEventListener('resize', markAllScrollEdges);
new MutationObserver(markAllScrollEdges).observe(document.body, { childList: true, subtree: true });
