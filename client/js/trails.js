// Trail signs on a hearth's map (pieces of kind 'trail' in its layout, map-layout.ts on the server).
// One leads into the wilds, where Ashwood is played as a game at the fire; one leads to another
// hearth, and walking it opens that hearth's map, at its trail back if it has one.

/** Every trail on the map you're on, as { x, y, to } with `to` 'wilds' or a hearth id. */
function trailsHere() {
  return (hl.world?.layout.items ?? []).filter((it) => it[0] === 'trail').map(([, x, y, to]) => ({ x, y, to }));
}

/** What a trail's sign says. A hearth you're not in isn't named. */
function trailName(to) {
  if (to === 'wilds') return 'The wilds';
  const s = state.servers.get(to);
  return s && !isDm(s) ? s.name : 'Trail';
}

// Hooks for what lies down a trail. Ashwood (client/games/ashwood) starts at the fire the walkers
// are in, like any game there.
const hlTrails = {
  wilds: {
    ready: () => typeof FIRE_GAMES !== 'undefined' && !!FIRE_GAMES.ashwood,
    enter(trail, walkerIds) { askForGame('ashwood'); },
  },
};

function trailContext() {
  const me = { x: hl.me.x / HL_T, y: hl.me.y / HL_T };
  const tr = trailsHere().find((t) => Math.hypot(me.x - (t.x + 0.5), me.y - (t.y + 0.9)) < 1.5);
  if (!tr) return null;
  if (tr.to === 'wilds') {
    const head = '<b>Trail into the wilds</b>';
    if (!hlTrails.wilds.ready()) return { key: 'trail-wilds-x', html: `${head} · This version of Peiskos doesn't have Ashwood yet.` };
    const fire = state.voice && state.servers.get(hl.serverId)?.channels.find((c) => c.id === state.voice.channelId);
    if (!fire) return { key: 'trail-wilds-nofire', html: `${head} · Ashwood is played from a fire. Join one first, and everyone at it can come along.` };
    const walkers = [...hl.walkers.keys()].filter((id) => (fire.voiceUsers ?? []).includes(id));
    return { key: `trail-wilds-${fire.id}`, html: `${head} · Play Ashwood with everyone at <b>${escapeHtml(fire.name)}</b>.`, label: 'Head out', run: () => hlTrails.wilds.enter(tr, [state.me.id, ...walkers]) };
  }
  const s = state.servers.get(tr.to);
  if (!s || isDm(s)) return { key: `trail-${tr.to}-x`, html: "<b>A trail</b> · It leads to a hearth you're not in." };
  const head = `<b>Trail to ${escapeHtml(s.name)}</b>`;
  if (!hasMap(s)) return { key: `trail-${tr.to}-list`, html: `${head} · ${escapeHtml(s.name)} has no map. Following it opens its rooms.`, label: 'Follow the trail', run: () => followTrail(tr) };
  return { key: `trail-${tr.to}`, html: `${head} · Walk over to its map.`, label: 'Follow the trail', run: () => followTrail(tr) };
}

/** Over to another hearth: its map, at its trail back here, or its rooms if it has no map. */
async function followTrail(tr) {
  const from = hl.serverId, s = state.servers.get(tr.to);
  if (!s) return;
  if (!hasMap(s)) { closeMap(); return selectServer(s.id); }
  await mapReturn(s.id, null, from);
}

/**
 * Opens a hearth's map with you standing at `at` (tiles), or where you'd usually start with null.
 * Games that leave the map, such as Ashwood, call this to bring people back. `from` is the hearth
 * a trail came from, to stand at this map's trail back to it.
 */
async function mapReturn(serverId, at, from = null) {
  const s = state.servers.get(serverId);
  if (!hasMap(s)) return;
  if (state.serverId !== serverId) {
    await selectServer(serverId);
    if (state.stageOpen) return; // sat down at a fire meanwhile
  }
  showView('chat');
  openMap(serverId);
  hl.backAt = at ?? null;
  hl.arriveFrom = from;
}

/** Where to stand after following a trail here: just below this map's trail back, if it has one. */
function trailArrival() {
  if (hl.arriveFrom == null) return null;
  const back = trailsHere().find((t) => t.to === hl.arriveFrom);
  return back ? { x: back.x + 0.5, y: back.y + 1.6 } : null;
}
