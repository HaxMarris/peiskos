// Fireside Angler (client/games/fishing): the idle fishing game, opened from the games at the fire.
//
// The game is its own page, framed on the fire's stage like the other games, but it's just you. It
// runs everything itself; this side keeps its save on the server (one per person per hearth, like
// casino chips) and posts its big catches in the fireside chat. The frame stays open while you're at
// the fire, so going back to the fire and returning keeps the line in the water.
//
// Fishing together: everyone at the fire sees who's fishing (a panel at the fire and "Fishing" on
// their seat) and can join them at their water. In the game, friends at the same water sit on one
// dock, see each other's casts and catches, and can cheer them.

// play: { frame, hearthId, rev, saving, pending, join } for the open game.
// anglers: who else is fishing at your fire (user id -> their dock status), seen even with the game closed.
const fishing = { play: null, anglers: new Map(), anglersFire: null };
const fishingClosing = new Set(); // games just closed, still handing over their last save
const fishingApi = (hearthId) => `/api/servers/${hearthId}/fishing`;

/** Opens the game. With join, it walks to that water once it's open (when you've unlocked it). */
function openFishing(join) {
  if (!state.voice) return;
  const hearthId = roomById(state.voice.channelId)?.s.id ?? null;
  if (hearthId === null) return;
  // Each hearth has its own save, so a fire in another hearth opens another game.
  if (fishing.play && fishing.play.hearthId !== hearthId) stopFishing();
  if (fishing.play && gamePop?.kind === 'fishing') return focusGamePop();
  if (!fishing.play) {
    const frame = document.createElement('iframe');
    frame.className = 'game-iframe fishing-iframe';
    frame.title = 'Fireside Angler';
    frame.src = 'games/fishing/index.html';
    fishing.play = { frame, hearthId, rev: 0, saving: false, pending: null, join: typeof join === 'string' ? join : null };
    coverFrame($('#fishing-frame'), frame, paintedIcon('fishing'));
  } else if (typeof join === 'string') {
    fishing.play.frame.contentWindow?.postMessage({ kind: 'goTo', pond: join }, '*');
  }
  if (!state.stageOpen) openStage();
  state.stageShow = 'fishing';
  renderStage();
  fishing.play.frame.focus();
}

function closeFishing() {
  if (state.stageShow === 'fishing') {
    state.stageShow = 'fire';
    renderStage();
    renderFire();
  }
}

/** Leaving the fire closes the game, after it hands over anything it hasn't saved yet. */
function stopFishing() {
  closeFishing();
  const play = fishing.play;
  if (!play) return;
  fishing.play = null;
  renderVoicePlaces();
  renderFire();
  fishingClosing.add(play);
  // Off the dock for everyone else at the fire.
  if (state.ws?.readyState === WebSocket.OPEN) state.ws.send(JSON.stringify({ type: 'fishing', status: null }));
  play.frame.contentWindow?.postMessage({ kind: 'flush' }, '*');
  setTimeout(() => { play.frame.remove(); fishingClosing.delete(play); if (!fishing.play) closeGamePop('fishing'); }, 400);
}

/** One save at a time; whatever comes in meanwhile waits, and only the newest is sent. */
async function saveFishing(play, data) {
  if (play.saving) { play.pending = data; return; }
  play.saving = true;
  try {
    const r = await api(fishingApi(play.hearthId), { method: 'POST', body: { save: data, rev: play.rev } });
    play.rev = r.rev;
    if (r.conflict) {
      // Another device saved since this one loaded: carry on from its save instead.
      play.pending = null;
      play.frame.contentWindow?.postMessage({ kind: 'reload', save: r.save }, '*');
    }
  } catch (err) {
    // Offline or throttled: the game saves again on its next change, so nothing is lost for long.
    console.warn('Fireside Angler did not save:', err.message);
  } finally {
    play.saving = false;
    if (play.pending) {
      const next = play.pending;
      play.pending = null;
      saveFishing(play, next);
    }
  }
}

window.addEventListener('message', async (e) => {
  // A frame that moved between windows loads again, and its last save comes from the page it left.
  const play = [fishing.play, ...fishingClosing].find((p) => p && (e.source === p.frame.contentWindow || (e.source && e.source === p.before)));
  if (!play) return;
  const m = e.data;
  if (!m || typeof m !== 'object') return;
  if (m.kind === 'ready') {
    try {
      while (play.saving) await new Promise((done) => setTimeout(done, 50)); // that last save first
      const r = await api(fishingApi(play.hearthId));
      play.rev = r.rev;
      play.frame.contentWindow?.postMessage({ kind: 'init', save: r.save, now: r.now, theme: currentTheme(), lowPower: lowPower(), join: play.join }, '*');
      play.join = null;
      uncoverFrame(play.frame);
    } catch (err) {
      toast(`Couldn't open your tackle box: ${err.message}`);
      if (play === fishing.play) stopFishing();
    }
  } else if (m.kind === 'save' && m.data && typeof m.data === 'object') {
    saveFishing(play, m.data);
  } else if (m.kind === 'status' && m.status && typeof m.status === 'object' && play === fishing.play) {
    // What your angler is doing, so the others fishing at this fire see you on the dock.
    if (state.voice && state.ws?.readyState === WebSocket.OPEN) state.ws.send(JSON.stringify({ type: 'fishing', status: m.status }));
  } else if (m.kind === 'cheer' && Number.isInteger(m.to) && typeof m.f === 'string' && play === fishing.play) {
    // A cheer for a friend's catch at this fire.
    if (state.voice && state.ws?.readyState === WebSocket.OPEN) state.ws.send(JSON.stringify({ type: 'fishing', cheer: { to: m.to, f: m.f } }));
  } else if (m.kind === 'catch' && m.c && typeof m.c === 'object') {
    // A new best of the day for you, for the hearth's leaderboard.
    // The hearth's best of the day swim in the Under the sea backdrop, so that looks again next time.
    api(`${fishingApi(play.hearthId)}/catch`, { method: 'POST', body: m.c })
      .then((r) => { if (r?.best) bdLive.catchKey = ''; })
      .catch((err) => console.warn('Fireside Angler catch not sent:', err.message));
  } else if (m.kind === 'board') {
    let board;
    try {
      const r = await api(`${fishingApi(play.hearthId)}/board`);
      board = { rows: r.rows.map((row) => ({ ...row, me: row.userId === state.me?.id })) };
    } catch (err) {
      board = { error: err.message };
    }
    play.frame.contentWindow?.postMessage({ kind: 'board', board }, '*');
  } else if (m.kind === 'derby') {
    // This week's derby in the hearth, its standings, and where you finished in weeks since.
    let derby;
    try {
      const r = await api(`${fishingApi(play.hearthId)}/derby`);
      const mark = (row) => ({ ...row, me: row.userId === state.me?.id });
      derby = { ...r, rows: r.rows.map(mark), last: r.last && { ...r.last, top: r.last.top.map(mark) } };
    } catch (err) {
      derby = { error: err.message };
    }
    play.frame.contentWindow?.postMessage({ kind: 'derby', derby }, '*');
  } else if (m.kind === 'derbyEntry' && m.c && typeof m.c === 'object') {
    let r;
    try {
      r = await api(`${fishingApi(play.hearthId)}/derby`, { method: 'POST', body: m.c });
    } catch (err) {
      r = { error: err.message };
    }
    play.frame.contentWindow?.postMessage({ kind: 'derbyEntry', r }, '*');
  } else if (m.kind === 'brag' && typeof m.text === 'string' && play === fishing.play) {
    // Said as you, in the fireside chat at the fire you're at.
    if (state.voice && state.ws?.readyState === WebSocket.OPEN) state.ws.send(JSON.stringify({ type: 'fireside_send', content: m.text.slice(0, 1000) }));
  }
});

/** Someone else at your fire is fishing (or stopped): the fire's panel and their seat, and their angler on your dock. */
function onFishingDock(ev) {
  if (ev.channelId !== state.voice?.channelId) return;
  // A new fire starts a new list: the server sends who's fishing there when you sit down.
  if (fishing.anglersFire !== ev.channelId) { fishing.anglers.clear(); fishing.anglersFire = ev.channelId; }
  const had = fishing.anglers.has(ev.userId);
  if (ev.status) fishing.anglers.set(ev.userId, ev.status);
  else fishing.anglers.delete(ev.userId);
  if (had !== !!ev.status) renderFire(); // seats say who's fishing; the panel comes with them
  fishing.play?.frame.contentWindow?.postMessage({ kind: 'dock', userId: ev.userId, name: nameOf(ev.userId, 'Someone'), status: ev.status }, '*');
}

/** A friend at your fire cheered one of your catches. */
function onFishingCheer(ev) {
  if (ev.channelId !== state.voice?.channelId) return;
  fishing.play?.frame.contentWindow?.postMessage({ kind: 'cheer', userId: ev.userId, name: nameOf(ev.userId, 'Someone'), f: ev.f }, '*');
}

/** The others fishing at the fire you're at, by user id. */
const fishingHere = () => (fishing.anglersFire === state.voice?.channelId ? [...fishing.anglers.keys()].filter((id) => id !== state.me?.id) : []);
const isFishing = (id) => (id === state.me?.id ? !!fishing.play : fishingHere().includes(id));

/** The fire's "fishing together" panel: who's fishing, and a button to join them at their water. */
function renderFishingPanel() {
  const ids = fishingHere();
  const panel = $('#fishing-panel');
  panel.classList.toggle('hidden', !ids.length);
  if (!ids.length) return;
  const names = ids.map((id) => nameOf(id, 'Someone'));
  const who = names.length === 1 ? names[0] : names.length === 2 ? `${names[0]} and ${names[1]}` : `${names[0]}, ${names[1]} and ${names.length - 2} more`;
  const same = new Set(ids.map((id) => fishing.anglers.get(id)?.pond)).size === 1;
  $('#fishing-panel-sub').textContent = `${who} ${names.length === 1 ? 'is' : 'are'} fishing${same && names.length > 1 ? ' together' : ''}`;
  const open = $('#fishing-panel-open');
  open.textContent = fishing.play ? 'Back to fishing' : names.length === 1 ? `Fish with ${names[0]}` : 'Fish with them';
}

/** The water most of the others at the fire are fishing, so joining them takes you where the most company is. */
function fishingCompanyPond() {
  const count = new Map();
  for (const id of fishingHere()) { const p = fishing.anglers.get(id)?.pond; if (p) count.set(p, (count.get(p) ?? 0) + 1); }
  return [...count].sort((a, b) => b[1] - a[1])[0]?.[0];
}
/** Opens the game at the water where friends are, or back where you were if it's already open. */
const fishWithFriends = () => openFishing(fishing.play ? undefined : fishingCompanyPond());

$('#fishing-panel-open').onclick = fishWithFriends;

// The game follows Peiskos's light and dark.
new MutationObserver(() => { fishing.play?.frame.contentWindow?.postMessage({ kind: 'theme', theme: currentTheme() }, '*'); })
  .observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });

$('#fishing-back').onclick = closeFishing;
