// Burrows and their rooms: the switcher, the room list and the people in it.
// Part of Peiskos's client: plain scripts that index.html loads in order, sharing one global scope.
'use strict';

// ---------------------------------------------------------------- servers & channels

// The top bar: a named pill per burrow, with the ones that don't fit in a "more" list.
// Phones get one button with the current burrow's name instead, which opens the full list.
function renderServers() {
  updateBadge();
  const s = state.servers.get(state.serverId);
  const hasUnread = serverUnread;
  const dmUnread = state.dmOrder.some((id) => hasUnread(state.servers.get(id)));

  const homePill = document.createElement('button');
  // A new friend's getting-started steps wait on Home, so it shows a dot until they're done.
  homePill.className = 'pill home-pill' + (state.atHome ? ' on' : '') + (!state.atHome && state.me && firstWeekHtml() ? ' unread' : '');
  homePill.innerHTML = `<span class="tile home-tile">${HOME_ICON}</span><span class="pill-name">Home</span>`;
  homePill.title = 'Home: what\'s happening everywhere';
  homePill.onclick = openHome;
  if (state.atHome) homePill.setAttribute('aria-current', 'true');

  const dmPill = document.createElement('button');
  dmPill.className = 'pill dm-pill' + (state.inDms && !state.atHome ? ' on' : '') + (!state.inDms && dmUnread ? ' unread' : '');
  dmPill.innerHTML = `<span class="tile dm-tile">${CHAT_ICON}</span><span class="pill-name">Messages</span>`;
  dmPill.title = 'Direct messages';
  dmPill.onclick = openDms;
  if (state.inDms && !state.atHome) dmPill.setAttribute('aria-current', 'true');

  // With favorites, the bar holds those (plus the burrow you're in), and the rest go under "more".
  const favs = favoriteIds();
  const inBar = favs.length ? [...favs] : [...state.serverOrder];
  if (favs.length && !state.inDms && state.serverOrder.includes(state.serverId) && !favs.includes(state.serverId)) inBar.push(state.serverId);
  notInBar = state.serverOrder.filter((id) => !inBar.includes(id));
  const pills = inBar.map((id) => {
    const srv = state.servers.get(id);
    const b = document.createElement('button');
    const on = id === state.serverId && !state.inDms && !state.atHome;
    b.className = 'pill' + (on ? ' on' : '') + (!on && hasUnread(srv) ? ' unread' : '');
    b.dataset.id = id;
    b.title = srv.name;
    b.append(burrowTile(srv));
    const name = document.createElement('span');
    name.className = 'pill-name';
    name.textContent = srv.name;
    b.append(name);
    const pings = serverMentions(srv);
    if (pings && !on) b.insertAdjacentHTML('beforeend', `<span class="ping-count" title="${pings} for you">${pings > 99 ? '99+' : pings}</span>`);
    if (on) b.setAttribute('aria-current', 'true');
    if (favs.includes(id)) b.classList.add('fav');
    b.onclick = () => selectServer(id);
    b.oncontextmenu = (e) => { e.preventDefault(); openNotifyMenu(b, srv); };
    return b;
  });

  const more = document.createElement('button');
  more.className = 'pill more';
  more.id = 'burrow-more';
  more.hidden = true;
  more.setAttribute('aria-haspopup', 'dialog');
  more.onclick = (e) => { e.stopPropagation(); toggleSwitcher(more, 'more'); };

  const add = document.createElement('button');
  add.className = 'add-burrow';
  add.title = 'Create or join a hearth';
  add.setAttribute('aria-label', 'Create or join a hearth');
  add.textContent = '+';
  add.onclick = openAddServer;

  $('#burrow-nav').replaceChildren(homePill, dmPill, ...pills, more, add);
  if (state.atHome) renderHome();
  fitPills();

  // The phone's burrow button.
  const tile = $('#switch-tile');
  if (state.atHome || state.inDms || !s) {
    const house = state.atHome || !state.inDms;
    tile.className = `tile ${house ? 'home' : 'dm'}-tile`;
    tile.innerHTML = house ? HOME_ICON : CHAT_ICON;
    tile.style.background = '';
  } else {
    tile.replaceWith(burrowTile(s, 'switch-tile'));
  }
  $('#switch-name').textContent = state.atHome ? 'Home' : state.inDms ? 'Messages' : s?.name ?? 'Hearths';
  const elsewhere = state.serverOrder.some((id) => id !== state.serverId && hasUnread(state.servers.get(id)));
  $('#burrow-switch').classList.toggle('unread', elsewhere || (!state.inDms && dmUnread));

  // Home is reached from the list of hearths, and is neither tab.
  $('#tab-burrows').classList.toggle('on', !state.inDms && !state.atHome);
  $('#tab-messages').classList.toggle('on', state.inDms && !state.atHome);
  $('#tab-messages').classList.toggle('unread', !state.inDms && dmUnread);

  if ($('#switcher').dataset.open) renderSwitcher();
  const empty = !state.serverOrder.length && !state.inDms;
  $('#empty-state').classList.toggle('hidden', !empty);
  // With no hearth yet, the room list and member list have nothing to show, so they step aside.
  $('#app').classList.toggle('no-hearth', empty);
  // Messages with no conversation open: an empty screen instead of the last room's header and box.
  const noDm = state.inDms && !state.servers.get(state.serverId);
  $('#dm-empty').classList.toggle('hidden', !noDm);
  $('#app').classList.toggle('no-dm', noDm);
}

// The burrow's picture, or its initials on a forest color.
function burrowTile(s, id) {
  const t = document.createElement('span');
  t.className = 'tile';
  if (id) t.id = id;
  t.style.background = colorFor(s.name);
  if (s.icon) {
    const img = document.createElement('img');
    img.src = state.serverUrl + s.icon;
    img.alt = '';
    img.onerror = () => img.replaceWith(initials(s.name));
    t.append(img);
    t.classList.add('has-picture');
  } else t.textContent = initials(s.name);
  return t;
}

// Hide the pills that don't fit, keeping the current burrow, and count them on the "more" button.
let overflowIds = [];
let notInBar = []; // burrows left out of the bar because they aren't favorites
function fitPills() {
  const nav = $('#burrow-nav');
  const more = $('#burrow-more');
  overflowIds = [];
  if (!more || !nav.offsetParent) return; // not shown on phones
  const pills = [...nav.querySelectorAll('.pill[data-id]')];
  pills.forEach((p) => (p.hidden = false));
  more.hidden = !notInBar.length;
  more.innerHTML = `${CHEVRON_ICON}${notInBar.length} more`;
  markMoreUnread();
  if (nav.scrollWidth <= nav.clientWidth) return;
  more.hidden = false;
  more.innerHTML = `${CHEVRON_ICON}${pills.length + notInBar.length} more`;
  const gap = parseFloat(getComputedStyle(nav).columnGap) || 0;
  const fixed = [...nav.children].filter((el) => !el.dataset.id && !el.hidden).reduce((w, el) => w + el.offsetWidth + gap, 0);
  let room = nav.clientWidth - fixed;
  const active = pills.find((p) => p.classList.contains('on'));
  if (active) room -= active.offsetWidth + gap;
  let full = false;
  for (const p of pills) {
    if (p === active) continue;
    const w = p.offsetWidth + gap;
    if (!full && w <= room) room -= w;
    else { full = true; p.hidden = true; }
  }
  overflowIds = pills.filter((p) => p.hidden).map((p) => Number(p.dataset.id));
  more.innerHTML = `${CHEVRON_ICON}${overflowIds.length + notInBar.length} more`;
  markMoreUnread();
}
function markMoreUnread() {
  const hidden = [...overflowIds, ...notInBar];
  $('#burrow-more').classList.toggle('unread', hidden.some((id) => serverUnread(state.servers.get(id))));
}

// ---- favorites: up to 5 burrows kept in the top bar, saved on the server so every device shows the same ones

const MAX_FAVORITES = 5;
const favoriteIds = () => state.favorites.filter((id) => state.serverOrder.includes(id));

async function toggleFavorite(id) {
  const before = state.favorites;
  const favs = favoriteIds();
  const next = favs.includes(id) ? favs.filter((x) => x !== id) : [...favs, id];
  if (next.length > MAX_FAVORITES) return;
  state.favorites = next;
  renderServers();
  try {
    state.favorites = (await api('/api/me/favorites', { method: 'POST', body: { serverIds: next } })).serverIds;
  } catch (err) {
    state.favorites = before;
    alertError(err);
  }
  renderServers();
}
new ResizeObserver(() => fitPills()).observe($('#burrow-nav'));

// What's going on in a burrow, for the switcher.
function burrowStatus(s) {
  const fire = s.channels.reduce((n, c) => n + (c.kind === 'voice' ? c.voiceUsers?.length ?? 0 : 0), 0);
  if (fire) return { text: `${fire} by the fire`, cls: 'ember' };
  if (serverUnread(s)) return { text: 'New messages', cls: 'news' };
  return { text: s.channels.some((c) => c.kind === 'voice') ? "Fire's out" : 'All caught up', cls: '' };
}

// The burrow list: under the "more" button on a computer, or a sheet from the top on a phone.
function toggleSwitcher(anchor, from = 'all') {
  const sw = $('#switcher');
  if (!sw.classList.contains('hidden')) return closeSwitcher();
  sw.dataset.open = from;
  sw.anchor = anchor;
  renderSwitcher();
  sw.classList.remove('hidden');
  anchor.setAttribute('aria-expanded', 'true');
  $('#app').classList.add('switching');
  placeSwitcher();
  sw.querySelector('button')?.focus();
}

function placeSwitcher() {
  const sw = $('#switcher');
  if (sw.classList.contains('hidden')) return;
  if (isPhone()) { sw.style.left = sw.style.top = ''; return; }
  const r = boxOf(sw.anchor);
  sw.style.left = `${Math.max(8, Math.min(r.left, pageWidth() - sw.offsetWidth - 8))}px`;
  sw.style.top = `${r.bottom + 8}px`;
}

function renderSwitcher() {
  const sw = $('#switcher');
  const favs = favoriteIds();
  const full = favs.length >= MAX_FAVORITES;
  const row = (id) => {
    const s = state.servers.get(id);
    const on = id === state.serverId && !state.inDms && !state.atHome;
    const fav = favs.includes(id);
    const el = document.createElement('div');
    el.className = 'switch-row' + (on ? ' on' : '');
    const b = document.createElement('button');
    b.className = 'switch-main';
    const tile = burrowTile(s);
    if (!on && serverUnread(s)) tile.classList.add('unread');
    const status = burrowStatus(s);
    const text = document.createElement('span');
    text.className = 'switch-text';
    text.innerHTML = `<b></b><span class="switch-status ${status.cls}"></span>`;
    text.firstChild.textContent = s.name;
    text.lastChild.textContent = status.text;
    b.append(tile, text);
    if (on) b.insertAdjacentHTML('beforeend', CHECK_ICON);
    b.onclick = () => { closeSwitcher(); selectServer(id); };
    const star = document.createElement('button');
    star.className = 'star' + (fav ? ' on' : '');
    star.innerHTML = STAR_ICON;
    star.setAttribute('aria-pressed', String(fav));
    star.disabled = !fav && full;
    star.title = fav ? `Take ${s.name} out of your favorites`
      : full ? `You can have up to ${MAX_FAVORITES} favorites. Unstar one first.` : `Keep ${s.name} ${isPhone() ? 'at the top of this list' : 'in your top bar'}`;
    star.setAttribute('aria-label', star.title);
    star.onclick = () => toggleFavorite(id);
    const folder = document.createElement('button');
    folder.className = 'icon-btn folder-btn';
    folder.innerHTML = FOLDER_ICON;
    folder.title = folderOf(id) ? `In ${folderOf(id).name}. Move it` : 'Put in a folder';
    folder.setAttribute('aria-label', folder.title);
    folder.onclick = () => openFolderMenu(folder, id);
    el.append(b, folder, star);
    return el;
  };
  const heading = (text) => {
    const h = document.createElement('div');
    h.className = 'switch-head';
    h.textContent = text;
    return h;
  };
  // Burrows in one of your folders show there (favorites too); the rest come last.
  const inFolders = new Set(state.folders.flatMap((f) => f.serverIds));
  const others = state.serverOrder.filter((id) => !favs.includes(id) && !inFolders.has(id));
  const rows = [];
  const home = document.createElement('button');
  home.className = 'switch-home';
  home.innerHTML = `<span class="tile home-tile">${HOME_ICON}</span><b>Home</b>`;
  home.onclick = () => { closeSwitcher(); openHome(); };
  rows.push(home);
  if (favs.length) rows.push(heading(`Favorites · ${favs.length} of ${MAX_FAVORITES}`), ...favs.map(row));
  else {
    const hint = document.createElement('p');
    hint.className = 'switch-hint';
    hint.textContent = `Star up to ${MAX_FAVORITES} hearths to keep them ${isPhone() ? 'at the top of this list' : 'in your top bar'}.`;
    rows.push(hint);
  }
  for (const f of state.folders) {
    const { el, folded } = folderHeading(f);
    rows.push(el);
    if (!folded) rows.push(...f.serverIds.filter((id) => state.servers.has(id)).map(row));
  }
  if (others.length) rows.push(heading(favs.length || state.folders.length ? 'Other hearths' : 'Your hearths'), ...others.map(row));
  const foot = document.createElement('div');
  foot.className = 'switch-foot';
  foot.innerHTML = '<button class="btn" data-act="new">New hearth</button><button class="btn secondary" data-act="join">Use an invite</button>';
  foot.querySelectorAll('button').forEach((b) => (b.onclick = () => { closeSwitcher(); openAddServer(b.dataset.act); }));
  // Phones have no room for the burrow's heading, so its settings live here.
  if (sw.dataset.open === 'all' && !state.inDms && !state.atHome && state.servers.has(state.serverId)) {
    const settings = document.createElement('button');
    settings.className = 'btn secondary settings';
    settings.textContent = `${state.servers.get(state.serverId).name} settings and invite`;
    settings.onclick = () => { closeSwitcher(); $('#server-menu-btn').click(); };
    foot.prepend(settings);
  }
  sw.replaceChildren(...rows, foot);
}

function closeSwitcher() {
  const sw = $('#switcher');
  if (sw.classList.contains('hidden')) return;
  sw.classList.add('hidden');
  sw.anchor?.setAttribute('aria-expanded', 'false');
  delete sw.dataset.open;
  $('#app').classList.remove('switching');
}
$('#burrow-switch').onclick = (e) => { e.stopPropagation(); toggleSwitcher($('#burrow-switch')); };
$('#switcher').onclick = (e) => e.stopPropagation();
// Menus and windows opened from the list (folders, for one) leave it open.
document.addEventListener('click', (e) => { if (!e.target.closest('#pop-menu, #modal')) closeSwitcher(); });
document.addEventListener('keydown', (e) => { if (e.key === 'Escape') closeSwitcher(); });
window.addEventListener('resize', placeSwitcher);

// Moving to another hearth on a computer, its rooms and chat fade in rather than swapping in one
// frame. (Phones slide between the room list and the chat already.)
function hearthFade() {
  if (isPhone() || lessMotion()) return;
  for (const el of document.querySelectorAll('.sidebar > .side-head, .sidebar > .side-scroll, .app > .chat'))
    el.animate([{ opacity: 0.25 }, { opacity: 1 }], { duration: 200, easing: 'ease-out' });
}

async function selectServer(id, initial = false, open = null) {
  closeHome();
  if (!initial && id !== state.serverId) hearthFade();
  const s = state.servers.get(id);
  if (!initial) showView('rooms');
  if (s) state.inDms = isDm(s);
  state.serverId = id;
  store.set('lastServer', id);
  if (s && !isDm(s)) store.set('lastHearth', id);
  renderServers();
  renderMembers();
  if (!s) { state.channelId = null; renderChannels(); state.messages = []; renderMessages(); return; }
  maybeShowRules(s);
  if (open) return selectChannel(open.channelId, open);
  const remembered = state.lastChannel[id];
  const textRooms = s.channels.filter((c) => c.kind !== 'voice');
  // New here: the welcome room, if the burrow has one.
  const ch = textRooms.find((c) => c.id === remembered) ?? s.threads?.find((t) => t.id === remembered)
    ?? textRooms.find((c) => c.id === s.welcomeChannelId) ?? textRooms.find((c) => !c.archived) ?? textRooms[0];
  if (initial && ch && ch.id === state.channelId) { renderChannels(); return mapOnArrival(s); }
  await selectChannel(ch?.id ?? null);
  mapOnArrival(s);
}

function renderChannels() {
  keepFocus($('.sidebar'), drawChannels);
}
function drawChannels() {
  // The card's heading and buttons follow the burrow and your role in it, which can change at any time.
  const s = state.servers.get(state.serverId);
  $('#server-name').textContent = state.inDms ? 'Direct messages' : s?.name ?? 'No hearth yet';
  $('#rooms-title').textContent = state.inDms ? 'Conversations' : 'Rooms';
  $('#server-menu-btn').classList.toggle('hidden', !s || state.inDms);
  $('#add-channel').classList.toggle('hidden', !state.inDms && !can(s, 'rooms'));
  $('#add-channel').title = state.inDms ? 'New message' : 'New room, heading or order';
  renderBurrowHead(state.inDms ? null : s);
  renderEvents(state.inDms ? null : s);
  renderEventPill();
  renderToday(state.inDms ? null : s);
  renderAround(state.inDms ? null : s);
  renderMapRow(state.inDms ? null : s);
  if (state.inDms) {
    $('#archived-section').classList.add('hidden');
    return renderDmList();
  }
  const channels = s?.channels ?? [];
  const manager = can(s, 'rooms');
  const roomRow = (c) => {
    const li = document.createElement('li');
    const name = document.createElement('span');
    name.className = 'room-name';
    name.textContent = c.name;
    li.append(name);
    if (c.private) li.insertAdjacentHTML('beforeend', LOCK_ICON);
    const n = notifyState(s, c);
    if (n.muted || n.level === 'none') li.classList.add('muted-room');
    if (c.id === state.channelId) li.classList.add('active');
    if (isUnread(c) && (roomLoud(s, c) || c.mentions)) li.classList.add('unread');
    li.prepend(roomIcon());
    const pings = !readingNow(c.id) && c.mentions && n.level !== 'none' ? c.mentions : 0;
    if (pings) li.append(pingCount(pings));
    li.dataset.key = `room-${c.id}`;
    rowMain(li, name, {
      role: 'link', current: c.id === state.channelId,
      label: rowLabel(c.name, c.private && 'private', pings && (pings === 1 ? '1 mention' : `${pings} mentions`), !pings && li.classList.contains('unread') && 'unread', li.classList.contains('muted-room') && 'muted'),
    });
    li.onclick = () => { showView('chat'); selectChannel(c.id); };
    onHold(li, () => openNotifyMenu(li, s, c, manager ? [{ label: 'Room settings', run: () => openRoomSettings(c) }] : []));
    if (manager) li.append(roomSettingsButton(c));
    if (manager && !c.archived && !isPhone()) makeDraggable(li, s, c);
    return [li, ...threadRows(s, c)];
  };
  // Rooms without a heading come first, then each heading with its rooms.
  const groups = s?.groups ?? [];
  const live = channels.filter((c) => c.kind !== 'voice' && !c.archived);
  const textRooms = live.filter((c) => !groups.some((g) => g.id === c.groupId)).flatMap(roomRow);
  for (const g of groups) {
    const rooms = live.filter((c) => c.groupId === g.id);
    textRooms.push(groupHeading(s, g, rooms));
    // A folded heading still shows the room you're in.
    textRooms.push(...rooms.filter((c) => !isFolded(g.id) || c.id === state.channelId).flatMap(roomRow));
  }
  const archived = channels.filter((c) => c.kind === 'text' && c.archived);
  $('#archived-section').classList.toggle('hidden', !archived.length);
  $('#archived-title').textContent = `Archived · ${archived.length}`;
  $('#archived-list').replaceChildren(...archived.flatMap(roomRow));
  // The fire you pinned (or else the first you can see) is the card above the rooms. Any others are "other fires".
  const fires = channels.filter((c) => c.kind === 'voice');
  const pinned = fires.find((c) => c.id === s?.pinnedFireId);
  if (pinned) fires.splice(fires.indexOf(pinned), 1), fires.unshift(pinned);
  const voiceRooms = fires.map((c, i) => {
    const li = document.createElement('li');
    const joined = state.voice?.channelId === c.id;
    const ids = c.voiceUsers ?? [];
    const on = liveEventAt(s, c.id);
    li.className = (i === 0 ? `fire-card${ids.length ? ' lit' : ''}` : 'voice-room') + (joined ? ' joined' : '') + (on ? ' event-on' : '');
    const streamer = ids.find((id) => state.voice?.channelId === c.id && state.sharing.get(id)?.screen);
    const seats = c.userLimit ? ` of ${c.userLimit} seats` : ' gathered';
    const sub = !ids.length ? (c.userLimit ? `${c.userLimit} seats, all open` : 'Nobody here yet')
      : `${ids.length}${seats}` + (streamer ? ` · ${nameOf(streamer)} is sharing` : '');
    li.innerHTML = i === 0
      ? `<div class="voice-room-name"><span class="fire-text"><span class="room-name">${escapeHtml(c.name)}</span><span class="fire-sub">${escapeHtml(sub)}</span></span>${c.private ? LOCK_ICON : ''}</div>`
      : `<div class="voice-room-name">${FIRE_ICON.replace('<svg', '<svg class="voice-icon"')}<span class="room-name">${escapeHtml(c.name)}</span>${c.userLimit ? `<span class="seat-count">${ids.length}/${c.userLimit}</span>` : ''}${c.private ? LOCK_ICON : ''}</div>`;
    if (on) {
      const line = document.createElement('div');
      line.className = 'fire-event-line';
      line.innerHTML = '<span class="event-dot"></span><span></span><span class="muted">· on now</span>';
      line.children[1].textContent = on.title;
      li.firstChild.after(line);
    }
    const shared = jointFireNote(c);
    if (shared) {
      const line = document.createElement('div');
      line.className = 'fire-joint-line small muted';
      line.textContent = shared;
      li.firstChild.after(line);
    }
    if (i > 0) li.firstChild.append(pinFireButton(s, c));
    if (can(s, 'rooms')) li.firstChild.append(roomSettingsButton(c));
    // Held or right-clicked: the fire's clips, and its settings for whoever manages rooms.
    const fireMenu = [
      state.tapesEnabled && !isDm(s) && { label: 'Clips', run: () => openTapes(c.id) },
      can(s, 'rooms') && { label: 'Fire settings', run: () => openRoomSettings(c) },
    ].filter(Boolean);
    if (fireMenu.length) onHold(li, () => (fireMenu.length > 1 ? openMenu(li, fireMenu) : fireMenu[0].run()));
    li.title = joined ? 'Open the fire' : 'Join voice';
    li.dataset.key = `room-${c.id}`;
    rowMain(li, li.querySelector('.room-name'), { label: rowLabel(c.name, sub, on && `${on.title} is on now`, c.private && 'private', joined ? 'open the fire' : 'join voice') });
    li.onclick = () => (joined ? goToVoice() : joinVoice(c.id));
    const people = ids.map((id) => {
      const member = s.members.find((m) => m.id === id);
      const name = member ? nameOfPerson(member) : visitorOf(id)?.name ?? '?';
      const row = document.createElement('div');
      row.className = 'voice-person';
      const av = document.createElement('span');
      av.className = 'avatar xs';
      setAvatar(av, name, avatarOf(id), id);
      const label = document.createElement('span');
      label.textContent = name;
      row.append(av, label);
      const from = visitorTag(id);
      if (from) row.append(from);
      // Deafened says more than muted, so it's the one shown.
      if (c.voiceServerMuted?.includes(id)) row.insertAdjacentHTML('beforeend', SERVER_MUTED_ICON);
      else if (c.voiceDeafened?.includes(id)) row.insertAdjacentHTML('beforeend', DEAFENED_ICON);
      else if (state.mutedInVoice.has(id) || c.voiceMuted?.includes(id)) row.insertAdjacentHTML('beforeend', MUTED_ICON);
      if (joined && state.voice.weak.has(id)) row.insertAdjacentHTML('beforeend', WEAK_ICON);
      const sharing = joined ? state.sharing.get(id) : null;
      if (sharing?.camera) row.insertAdjacentHTML('beforeend', `<span class="cam-tag" title="Camera on">${CAMERA_ICON}</span>`);
      if (sharing?.screen) {
        row.insertAdjacentHTML('beforeend', '<span class="live-tag">LIVE</span>');
        attachPeek(row.lastChild, id);
      }
      if (id !== state.me.id) {
        const v = volumeFor(id);
        if (v !== 1) row.insertAdjacentHTML('beforeend', `<span class="volume-tag">${Math.round(v * 100)}%</span>`);
        row.classList.add('adjustable');
        row.title = `${name}'s volume`;
        row.onclick = (e) => { e.stopPropagation(); openVolume(row, id, name, s, c); };
      }
      return row;
    });
    if (people.length) {
      const list = document.createElement('div');
      list.className = 'voice-people';
      list.append(...people);
      li.append(list);
    }
    // Who can hear this fire from nearby on the map, for everyone who can see it.
    const heard = nearbyCardLine(c);
    if (heard) li.append(heard);
    if (i === 0) {
      const action = document.createElement('span');
      action.className = 'fire-action' + (joined ? ' here' : '');
      action.textContent = joined ? "You're here" : state.voiceEnabled ? 'Join' : '';
      li.firstChild.append(action);
    }
    return li;
  });
  $('#channel-list').replaceChildren(...textRooms);
  $('#fire-main').replaceChildren(...voiceRooms.slice(0, 1));
  $('#voice-list').replaceChildren(...voiceRooms.slice(1));
  $('#voice-section').classList.toggle('hidden', voiceRooms.length < 2);
  renderVoicePlaces();
  renderFire();
}

// Right-click, or press and hold on a phone. The gear only shows on the room you're in there, so this is
// how you reach the rest. Android also sends a contextmenu on a long press, so a hold that just fired skips it.
function onHold(el, open) {
  let timer = null, start = null, fired = 0;
  el.oncontextmenu = (e) => { e.preventDefault(); if (Date.now() - fired > 800) open(); };
  el.addEventListener('touchstart', (e) => {
    clearTimeout(timer);
    if (e.touches.length !== 1 || e.target.closest('button')) return;
    start = e.touches[0];
    timer = setTimeout(() => { fired = Date.now(); haptic(); open(); }, 450);
  }, { passive: true });
  el.addEventListener('touchmove', (e) => {
    const t = e.touches[0];
    if (Math.hypot(t.clientX - start.clientX, t.clientY - start.clientY) > 10) clearTimeout(timer);
  }, { passive: true });
  // Ending the hold mustn't also open the room or close the menu it just opened.
  el.addEventListener('touchend', (e) => { clearTimeout(timer); if (Date.now() - fired < 800) e.preventDefault(); });
  el.addEventListener('touchcancel', () => clearTimeout(timer));
}

// Moves a fire to the card at the top, for you only. The hearth's first fire is the default, so pinning it clears the choice.
function pinFireButton(s, c) {
  const b = iconButton('', `Pin ${c.name} to the top`, async (e) => {
    e.stopPropagation();
    const first = s.channels.find((r) => r.kind === 'voice');
    try {
      const updated = await api(`/api/servers/${s.id}/pinned-fire`, { method: 'PATCH', body: { channelId: c.id === first?.id ? null : c.id } });
      state.servers.set(updated.id, updated);
      renderChannels();
    } catch (err) { alertError(err); }
  });
  b.classList.add('room-gear', 'fire-pin');
  b.setAttribute('aria-label', b.title);
  b.innerHTML = PIN_ICON;
  return b;
}

// Opens a room or thread. With `around`, it opens at that message instead of the newest;
// with `present`, at the newest even if there's a lot you haven't read.
// The last few rooms you were in, as you left them, so going back shows them at once and where
// you were reading. They're refreshed from the server straight after.
const roomMemory = new Map();
function keepRoomView() {
  const id = state.channelId;
  if (!id || !state.messages.length || messagesEl.getAttribute('aria-busy')) return;
  // Read from what was noted while the room was on screen: on phones it's hidden by now.
  const spot = readingSpot();
  const atBottom = state.reachedEnd && spot.atBottom;
  roomMemory.delete(id);
  // Low resource mode keeps fewer rooms, and only the newest 100 messages of one left at the bottom.
  const low = lowPower(), trim = low && atBottom && state.messages.length > 100;
  roomMemory.set(id, {
    messages: trim ? state.messages.slice(-100) : state.messages, reachedStart: !trim && state.reachedStart,
    reachedEnd: state.reachedEnd, scrollTop: spot.scrollTop, atBottom,
  });
  while (roomMemory.size > (low ? 3 : 8)) roomMemory.delete(roomMemory.keys().next().value);
}

async function selectChannel(id, { around = null, present = false } = {}) {
  closeStage();
  closeMap();
  const changing = id !== state.channelId;
  if (changing) keepRoomView();
  if (changing) {
    saveDraft();
    keepTray();
    state.holdUnread = null;
  }
  state.channelId = id;
  state.lastChannel[state.serverId] = id;
  store.set('lastChannel', JSON.stringify(state.lastChannel));
  const where = roomById(id);
  const ch = where?.c;
  // Where you'd read up to, for the "New" line. It stays put while you're in the room.
  if (changing || present) {
    state.newFrom = ch?.unread ? ch.lastReadId ?? 0 : null;
    state.unreadAtOpen = ch?.unread ? { count: ch.unread, mentions: ch.mentions ?? 0 } : null;
  }
  renderChannels();
  renderServers();
  renderChatHeader();
  renderMembers();
  $('#composer-input').disabled = !ch;
  $('#send-btn').disabled = !ch;
  if (changing) { loadDraft(); takeTray(id); }
  renderScheduledNote();
  renderCapsuleNote();
  // Back into the room that's already showing (on phones, after the room list): keep what's drawn
  // and bring it up to date like a remembered room, rather than redrawing it from nothing.
  const shown = !changing && around == null && !present && !where?.thread && state.messages.length && !messagesEl.getAttribute('aria-busy')
    ? { messages: state.messages, reachedStart: state.reachedStart, reachedEnd: state.reachedEnd, ...readingSpot(), drawn: true } : null;
  state.messages = [];
  state.reachedStart = false;
  state.reachedEnd = true;
  if (changing) arrivedBelow = 0;
  if (!shown) state.threadParent = null;
  renderTyping();
  updateUnreadBar();
  renderPresentBar();
  if (!ch) return renderMessages();
  // Lots unread: start where you left off rather than at the bottom.
  let target = around;
  if (target == null && !present && (ch.unread ?? 0) > 40) target = (ch.lastReadId ?? 0) + 1;
  const parentLoad = where.thread ? loadThreadParent(ch) : null;
  if (shown) target = null;
  const mem = shown ?? (changing && target == null && !present && !where.thread ? roomMemory.get(id) : null);
  if (mem) {
    state.messages = mem.messages;
    state.reachedStart = mem.reachedStart;
    state.reachedEnd = mem.reachedEnd;
    if (!mem.drawn) {
      renderMessages({ stick: mem.atBottom });
      if (!mem.atBottom) scrollMessagesTo(mem.scrollTop);
    }
    renderPresentBar();
    updateUnreadBar();
  }
  const had = state.messages.at(-1)?.id ?? 0;
  let msgs;
  // A slow load shows message-shaped placeholders instead of the last room or nothing.
  const placeholders = setTimeout(() => { if (state.channelId === id && !state.messages.length) showMessagePlaceholders(); }, 150);
  try {
    msgs = await api(`/api/channels/${id}/messages?limit=50${target != null ? `&around=${target}` : ''}`);
  } catch (err) {
    // No connection: what this device saved of the room, if anything.
    msgs = err instanceof TypeError ? cachedRoom(id) : null;
    if (state.channelId !== id) return;
    if (!msgs && err instanceof TypeError) return renderMessages();
    if (!msgs) return alertError(err);
  }
  finally { clearTimeout(placeholders); messagesEl.removeAttribute('aria-busy'); }
  if (parentLoad) await parentLoad.catch(() => {});
  if (state.channelId !== id) return;
  // A message that came in while this was loading may not be in the answer: it's kept after it.
  if (target == null) {
    const loaded = msgs.at(-1)?.id ?? 0;
    const arrived = state.messages.filter((m) => m.id > had && m.id > loaded);
    if (arrived.length) msgs = [...msgs, ...arrived];
  }
  if (mem) {
    // Bring the remembered room up to date without moving you. When nothing changed, what's drawn
    // stays: a redraw would restart every GIF and nudge the list.
    const atBottom = state.reachedEnd && readingSpot().atBottom;
    if (atBottom || !msgs.length || !had) {
      const same = sameMessages(state.messages.slice(-msgs.length), msgs) && state.messages.length <= 50;
      state.messages = msgs;
      state.reachedStart = msgs.length < 50;
      state.reachedEnd = true;
      if (!same) renderMessages({ stick: true });
      else scrollMessagesTo(Infinity);
    } else if (msgs[0].id <= had) {
      // The fresh page overlaps what's here: older messages stay, the rest is replaced (edits, deletes, new ones).
      const fresh = [...state.messages.filter((m) => m.id < msgs[0].id), ...msgs];
      const same = sameMessages(state.messages, fresh);
      state.messages = fresh;
      state.reachedEnd = true;
      if (!same) renderMessages();
    } else {
      // Lots came in since: they load as you scroll down.
      state.messages = state.messages.filter((m) => m.id <= had);
      state.reachedEnd = false;
      renderMessages();
    }
    renderPresentBar();
    updateUnreadBar();
    markReadSoon();
    if (!isPhone()) $('#composer-input').focus();
    return;
  }
  state.messages = msgs;
  // In slow mode, your last message here decides when you can send the next.
  const lastMine = msgs.findLast((m) => m.authorId === state.me.id);
  if (lastMine) startSlowWait(id, lastMine.createdAt);
  if (target != null) {
    state.reachedStart = msgs.filter((m) => m.id <= target).length < 25;
    state.reachedEnd = msgs.filter((m) => m.id > target).length < 25;
  } else {
    state.reachedStart = msgs.length < 50;
    state.reachedEnd = true;
  }
  renderMessages({ stick: target == null });
  if (around != null) flashMessage(msgs.find((m) => m.id >= around)?.id ?? around);
  else if (target != null) scrollToNewLine();
  else {
    // A few unread: show them from the "New" line down, if they don't all fit.
    const line = messagesEl.querySelector('.new-divider');
    if (line && line.getBoundingClientRect().top < messagesEl.getBoundingClientRect().top) scrollToNewLine();
  }
  renderPresentBar();
  updateUnreadBar();
  markReadSoon();
  if (!isPhone()) $('#composer-input').focus();
}

// The people a room is for: in a private room (or a thread in one), only those who can get in.
function roomMembers(s) {
  const where = roomById(state.channelId);
  const room = where?.thread ? roomById(where.c.parentId)?.c : where?.c;
  if (!s || where?.s !== s || !room?.audienceIds) return s?.members ?? [];
  const ids = new Set(room.audienceIds);
  return s.members.filter((m) => ids.has(m.id));
}

function renderMembers() {
  const s = state.servers.get(state.serverId);
  // Highest roles first, then by name.
  const members = [...roomMembers(s)].sort((a, b) => rankOf(s, a) - rankOf(s, b) || nameOfPerson(a).localeCompare(nameOfPerson(b)));
  const section = (title, list) => {
    if (!list.length) return [];
    const h = document.createElement('h3');
    h.textContent = `${title} · ${list.length}`;
    const ul = document.createElement('ul');
    ul.append(
      ...list.map((m) => {
        const li = document.createElement('li');
        li.className = `${m.online ? 'online' : 'offline'} status-${statusOf(m)}`;
        const av = document.createElement('span');
        av.className = 'avatar-wrap';
        av.innerHTML = `<span class="avatar"></span><span class="status-dot ${statusOf(m)}" title="${STATUS_LABELS[statusOf(m)]}"></span>`;
        setAvatar(av.firstChild, m.displayName || m.username, avatarOf(m.id, m.avatar), m.id);
        const text = document.createElement('span');
        text.className = 'member-text';
        const name = document.createElement('span');
        name.className = 'member-name';
        name.textContent = nameOfPerson(m);
        // The role shows on the line below (and behind the row), so the name stays plain.
        if (m.bot) name.insertAdjacentHTML('beforeend', ' <span class="bot-tag">BOT</span>');
        if (isBirthdayToday(m.birthday)) name.insertAdjacentHTML('beforeend', ` <span class="cake" role="img" aria-label="Birthday today" title="Birthday today">${paintedIcon('cake')}</span>`);
        text.append(name);
        // Under the name: a flame for the host, the role they show, then what they're up to.
        const host = isHost(s, m.id);
        const role = shownRole(s, m);
        const sub = presenceLine(m);
        if (host || role || sub) {
          const line = document.createElement('span');
          line.className = 'member-sub';
          if (host) line.insertAdjacentHTML('beforeend', `<span class="host-flame" title="Created this hearth">${FLAME_ICON}</span>`);
          if (role || host) {
            const tag = document.createElement('span');
            tag.className = 'member-role';
            tag.textContent = role ? role.name : 'Host';
            if (role) {
              tag.classList.add('named');
              tag.style.setProperty('--name', role.color);
              tag.title = rolesOf(s, m).map((r) => r.name).join(', ');
            }
            line.append(tag);
          }
          if (sub) line.insertAdjacentHTML('beforeend', `${host || role ? '<span class="member-sep">·</span>' : ''}<span class="member-presence">${sub}</span>`);
          text.append(line);
        }
        if (role) {
          li.classList.add('has-role');
          li.style.setProperty('--role', role.color);
        }
        li.append(av, text);
        if (m.id !== state.me.id) {
          li.classList.add('can-dm');
          li.title = `${nameOfPerson(m)} (@${m.username}): profile, message, volume and more`;
        } else li.title = 'Your profile and nickname';
        li.classList.add('can-dm');
        li.onclick = () => openPerson(s, m);
        li.dataset.hoverUser = m.id;
        li.dataset.key = `member-${m.id}`;
        rowMain(li, name, { label: rowLabel(nameOfPerson(m), m.bot && 'bot', STATUS_LABELS[statusOf(m)], role ? role.name : host && 'Host', isBirthdayToday(m.birthday) && 'birthday today') });
        if (canActOn(s, m)) {
          const more = iconButton('⋯', `Manage ${nameOfPerson(m)}`, (e) => { e.stopPropagation(); openMemberMenu(s, m); });
          more.classList.add('member-more');
          li.append(more);
        }
        return li;
      }),
    );
    return [h, ul];
  };
  keepFocus($('#member-list'), () => $('#member-list').replaceChildren(
    ...section('Online', members.filter((m) => m.online)),
    ...section('Offline', members.filter((m) => !m.online)),
  ));
  renderChannelSub();
}

function renderChannelSub() {
  const s = state.servers.get(state.serverId);
  if (!s || !state.channelId) return ($('#channel-sub').textContent = '');
  const where = roomById(state.channelId);
  if (where?.thread) {
    const parent = roomById(where.c.parentId)?.c;
    const sub = $('#channel-sub');
    sub.replaceChildren('Thread in ');
    const back = document.createElement('button');
    back.type = 'button';
    back.className = 'link-btn';
    back.textContent = `#${parent?.name ?? 'a room'}`;
    back.onclick = () => parent && selectChannel(parent.id);
    sub.append(back);
    return;
  }
  if (s.group) return ($('#channel-sub').textContent = `Group · ${s.members.length} people, ${s.members.filter((m) => m.online).length} online`);
  // Just the status: on a phone "Direct message · " left no room for it.
  if (isDm(s)) return ($('#channel-sub').textContent = partner(s).online ? 'Online' : 'Offline');
  const people = roomMembers(s);
  const here = people.filter((m) => m.online).length;
  const topic = where?.c.topic;
  $('#channel-sub').textContent = topic || `${s.name} · ${here} of ${people.length} online`;
  $('#channel-sub').title = topic || '';
}
