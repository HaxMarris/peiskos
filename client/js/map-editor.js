// The camp editor: a hearth's managers move things round on its map (js/hearthland.js) and save
// it as the hearth's own layout (server/src/map-layout.ts). It works on a copy, hl.draft, which the
// map draws in place of the saved one until Save or Cancel.

/**
 * What each place takes up on the standard map, as [x, y, w, h] in tiles, and how many tiles of it
 * stand above that (roofs) for picking it up. The camp's builds keep their room before they're built.
 */
const MAP_ED_PLACES = {
  lodge: { name: 'Lodge', rect: [6, 3, 5, 3], tall: 2 },
  casino: { name: 'Casino', rect: [6, 19, 7, 6], tall: 2 },
  lake: { name: 'Lake', rect: [28, 4, 17, 12], tall: 0 },
  tree: { name: 'Holiday tree', rect: [17, 20, 1, 1], tall: 2, season: true },
  woodpile: { name: 'Woodpile', rect: [28, 16, 2, 1], tall: 1, camp: true },
  cabin: { name: 'Guest cabin', rect: [37, 16, 4, 2], tall: 2, camp: true },
  garden: { name: 'Garden', rect: [3, 13, 3, 2], tall: 0, camp: true },
  sauna: { name: 'Sauna', rect: [25, 6, 3, 2], tall: 2, camp: true },
  tower: { name: 'Lookout tower', rect: [15, 25, 2, 2], tall: 3, camp: true },
  flag: { name: 'Hearth flag', rect: [19, 23, 1, 1], tall: 3, camp: true },
};
const MAP_ED_ITEMS = [['tree', 'Tree'], ['pine', 'Pine'], ['rock', 'Rock'], ['bush', 'Bush'], ['flowers', 'Flowers'], ['lantern', 'Lantern'], ['bench', 'Bench'], ['fence', 'Fence'], ['plot', 'Cabin plot'], ['trail', 'Trail sign']];
const MAP_ED_SIZES = [[44, 30], [64, 44], [80, 54], [96, 64]];

const mapEd = {
  on: false,
  tool: 'move',     // move | path | erase | item
  item: 'tree',     // what the item tool puts down
  trailTo: 'wilds', // where a new trail sign leads: 'wilds' or a hearth id (trails.js)
  placing: null,    // a fire's id, from the row of fires not on the map yet
  sel: null,        // { kind: 'place' | 'fire' | 'item', id } what Move last picked up
  carry: null,      // what's being moved: { ...sel, gx, gy } with where it was grabbed, in tiles
  pan: null,
  painting: false,
  cursor: { x: 0, y: 0 }, // the tile under the pointer, or moved to with the arrow keys
  undo: [],
  standard: false,  // the draft is still the standard map: saving goes back to it
  saving: false,
};

const mapEdLayout = () => hl.draft;
const mapEdOffset = (id) => mapEdLayout().at?.[id] ?? [0, 0];
/** Where a place stands on the draft, as [x, y, w, h] in tiles. */
function mapEdRect(id) {
  const [x, y, w, h] = MAP_ED_PLACES[id].rect, [dx, dy] = mapEdOffset(id);
  return [x + dx, y + dy, w, h];
}
const mapEdPlaces = () => Object.keys(MAP_ED_PLACES).filter((id) => !MAP_ED_PLACES[id].season || festive());
const mapEdFireRect = ([x, y]) => [Math.floor(x) - 1, Math.floor(y) - 1, 3, 3];
const mapEdOverlap = (a, b) => a[0] < b[0] + b[2] && b[0] < a[0] + a[2] && a[1] < b[1] + b[3] && b[1] < a[1] + a[3];
const mapEdInRect = (r, x, y) => x >= r[0] && y >= r[1] && x < r[0] + r[2] && y < r[1] + r[3];
/** Open water (with the lake's offset `lk`) or the dock, where nothing can stand. */
function mapEdWater(x, y, lk = mapEdOffset('lake')) {
  if (y === 11 + lk[1] && x >= 28 + lk[0] && x <= 33 + lk[0]) return true;
  const dx = (x + 0.5 - 36.5 - lk[0]) / 8, dy = (y + 0.5 - 9.5 - lk[1]) / 6;
  return dx * dx + dy * dy < 1;
}
function mapEdRectInWater(r, lk) {
  for (let y = r[1]; y < r[1] + r[3]; y++) for (let x = r[0]; x < r[0] + r[2]; x++) if (mapEdWater(x, y, lk)) return true;
  return false;
}
const mapEdRing = (id) => { const i = hlVoiceFires(state.servers.get(hl.serverId)).findIndex((c) => c.id === Number(id)); return HL_SPOTS[i]?.r ?? 3; };
const mapEdFireName = (id) => state.servers.get(hl.serverId)?.channels.find((c) => c.id === Number(id))?.name ?? 'Fire';

/** Why a place can't stand at offset `off`, or '' if it can. */
function mapEdPlaceProblem(id, off) {
  const L = mapEdLayout(), [x, y, w, h] = MAP_ED_PLACES[id].rect, r = [x + off[0], y + off[1], w, h];
  if (id === 'lake') {
    // The lake may run off the edge, but its dock and middle stay on the map.
    if (28 + off[0] < 1 || 33 + off[0] > L.w - 2 || 11 + off[1] < 1 || 11 + off[1] > L.h - 2) return 'The dock has to stay on the map.';
  } else if (r[0] < 1 || r[1] < 1 || r[0] + w > L.w - 1 || r[1] + h > L.h - 1) return "That's off the edge of the map.";
  for (const other of mapEdPlaces()) {
    if (other === id) continue;
    if (id === 'lake' ? mapEdRectInWater(mapEdRect(other), off) : mapEdOverlap(r, mapEdRect(other))) return `That's on the ${MAP_ED_PLACES[other].name.toLowerCase()}.`;
  }
  for (const [fid, at] of Object.entries(L.fires)) {
    if (id === 'lake' ? mapEdRectInWater(mapEdFireRect(at), off) : mapEdOverlap(r, mapEdFireRect(at))) return `That's on ${mapEdFireName(fid)}.`;
  }
  if (id !== 'lake' && mapEdRectInWater(r)) return "That's in the lake.";
  return '';
}
/** Why a fire can't stand at (x, y), or '' if it can. */
function mapEdFireProblem(id, x, y) {
  const L = mapEdLayout(), r = mapEdFireRect([x, y]), ring = mapEdRing(id);
  if (r[0] < 1 || r[1] < 1 || r[0] + 3 > L.w - 1 || r[1] + 3 > L.h - 1) return "That's off the edge of the map.";
  if (mapEdRectInWater(r)) return "That's in the lake.";
  for (const p of mapEdPlaces()) if (mapEdOverlap(r, mapEdRect(p))) return `That's on the ${MAP_ED_PLACES[p].name.toLowerCase()}.`;
  for (const [fid, at] of Object.entries(L.fires)) {
    if (fid === String(id)) continue;
    // Rings that overlap would make it hard to tell which fire you walked into.
    if (Math.hypot(at[0] - x, at[1] - y) < ring + mapEdRing(fid)) return `That's too close to ${mapEdFireName(fid)}.`;
  }
  return '';
}
/** Whether a tile is free for a piece or a path: not water, a place, or a fire's middle. */
function mapEdTileFree(x, y, forPath = false, ignorePlot = false) {
  const L = mapEdLayout();
  if (x < 0 || y < 0 || x >= L.w || y >= L.h || mapEdWater(x, y)) return false;
  for (const p of mapEdPlaces()) if (mapEdInRect(mapEdRect(p), x, y)) return false;
  // A cabin plot (cabins.js) takes up its whole cabin and the step in front of its door.
  for (const [k, px, py] of L.items) if (k === 'plot' && mapEdInRect([px, py, CABIN_PLOT.w, CABIN_PLOT.h + 1], x, y) && !(px === x && py === y && ignorePlot)) return false;
  for (const at of Object.values(L.fires)) {
    if (Math.floor(at[0]) === x && Math.floor(at[1]) === y) return false;
    if (!forPath && Math.hypot(x + 0.5 - at[0], y + 0.5 - at[1]) < 1.6) return false; // room to stand round the fire
  }
  return true;
}
const mapEdItemAt = (x, y) => mapEdLayout().items.findIndex((it) => it[1] === x && it[2] === y);
const mapEdPathAt = (x, y) => mapEdLayout().paths.findIndex((p) => p[0] === x && p[1] === y);

/** What's at a point (tiles, fractional): a fire, a place, then a piece. */
function mapEdHit(x, y) {
  for (const [id, at] of Object.entries(mapEdLayout().fires)) if (Math.hypot(x - at[0], y - at[1]) < 1.4) return { kind: 'fire', id };
  for (const id of mapEdPlaces()) {
    const r = mapEdRect(id), tall = MAP_ED_PLACES[id].tall;
    if (x >= r[0] && x < r[0] + r[2] && y >= r[1] - tall && y < r[1] + r[3]) return { kind: 'place', id };
  }
  const tx = Math.floor(x), ty = Math.floor(y);
  if (mapEdItemAt(tx, ty) >= 0) return { kind: 'item', id: `${tx},${ty}` };
  return null;
}
function mapEdHitName(h) {
  if (h.kind === 'fire') return mapEdFireName(h.id);
  if (h.kind === 'place') return MAP_ED_PLACES[h.id].name;
  const it = mapEdLayout().items[mapEdItemAt(...h.id.split(',').map(Number))];
  if (it?.[0] === 'trail') return `Trail sign to ${it[3] === 'wilds' ? 'the wilds' : trailName(it[3])}`;
  return MAP_ED_ITEMS.find(([k]) => k === it?.[0])?.[1] ?? 'Piece';
}
/** The hearths a new trail sign can lead to: yours, other than this one. */
const mapEdTrailHearths = () => [...state.servers.values()].filter((s) => !isDm(s) && s.id !== hl.serverId);

// ---- changing the draft

function mapEdSnapshot() {
  mapEd.undo.push({ layout: JSON.stringify(hl.draft), standard: mapEd.standard });
  if (mapEd.undo.length > 60) mapEd.undo.shift();
  mapEd.standard = false;
}
/** The draft changed: the map draws it again on the next frame. */
function mapEdChanged() {
  // What was picked can be gone now (erased, or under something put down): Remove would take away another piece.
  const gone = (h) => h && (h.kind === 'item' ? mapEdItemAt(...h.id.split(',').map(Number)) < 0 : h.kind === 'fire' && !hl.draft.fires[h.id]);
  if (gone(mapEd.sel)) mapEd.sel = null;
  if (gone(mapEd.carry)) mapEd.carry = null;
  hl.draftRev++;
  mapEdRender();
}
/** Clears pieces (and paths, unless `keepPaths`) where a place or fire now stands. */
function mapEdClear(test, keepPaths = false) {
  const L = mapEdLayout();
  L.items = L.items.filter(([, x, y]) => !test(x, y));
  if (!keepPaths) L.paths = L.paths.filter(([x, y]) => !test(x, y));
}

function mapEdMovePlace(id, off) {
  const problem = mapEdPlaceProblem(id, off);
  if (problem) { notice(problem); return false; }
  mapEdSnapshot();
  const L = mapEdLayout();
  L.at = { ...L.at };
  if (off[0] || off[1]) L.at[id] = off; else delete L.at[id];
  if (id === 'lake') mapEdClear((x, y) => mapEdWater(x, y) || (y === 11 + off[1] && x >= 28 + off[0] && x <= 33 + off[0]));
  else { const r = mapEdRect(id); mapEdClear((x, y) => mapEdInRect(r, x, y)); }
  mapEdChanged();
  return true;
}
function mapEdMoveFire(id, x, y) {
  const problem = mapEdFireProblem(id, x, y);
  if (problem) { notice(problem); return false; }
  mapEdSnapshot();
  const L = mapEdLayout(), ring = mapEdRing(id);
  L.fires = { ...L.fires, [id]: [x, y] };
  // Trees and rocks out of the ring, so its seats can be reached. Paths stay.
  mapEdClear((tx, ty) => Math.hypot(tx + 0.5 - x, ty + 0.5 - y) < ring, true);
  mapEdClear((tx, ty) => tx === Math.floor(x) && ty === Math.floor(y));
  mapEdChanged();
  return true;
}

/** The item, path or erase tool at a tile. Returns whether anything changed. */
function mapEdPaintAt(x, y) {
  const L = mapEdLayout(), i = mapEdItemAt(x, y), p = mapEdPathAt(x, y);
  if (mapEd.tool === 'erase') {
    if (i < 0 && p < 0) return false;
    if (!mapEd.painting) mapEdSnapshot();
    if (i >= 0) L.items.splice(i, 1);
    if (p >= 0) L.paths.splice(mapEdPathAt(x, y), 1);
  } else if (mapEd.tool === 'path') {
    if (p >= 0 || !mapEdTileFree(x, y, true)) return false;
    if (!mapEd.painting) mapEdSnapshot();
    if (i >= 0) L.items.splice(i, 1);
    L.paths.push([x, y]);
  } else if (mapEd.tool === 'item') {
    if (i >= 0 || p >= 0 || !mapEdTileFree(x, y)) return false;
    if (mapEd.item === 'plot' && !mapEdPlotFits(x, y)) { if (!mapEd.painting) notice('A cabin plot needs 4 by 4 tiles of open ground.'); return false; }
    if (L.items.length >= 4000) { notice('The map is full. Take something away first.'); return false; }
    if (mapEd.item === 'trail') {
      if (mapEd.painting) return false; // one sign a click
      if (L.items.filter((it) => it[0] === 'trail').length >= 8) { notice('A map can have up to 8 trails.'); return false; }
      mapEdSnapshot();
      L.items.push(['trail', x, y, mapEd.trailTo]);
    } else {
      if (!mapEd.painting) mapEdSnapshot();
      L.items.push([mapEd.item, x, y]);
    }
  } else return false;
  mapEd.painting = true;
  mapEdChanged();
  return true;
}

/** Whether a cabin plot fits with its corner at x, y: open ground for the cabin and its doorstep. */
function mapEdPlotFits(x, y, self = null) {
  for (let dy = 0; dy <= CABIN_PLOT.h; dy++) for (let dx = 0; dx < CABIN_PLOT.w; dx++) {
    const tx = x + dx, ty = y + dy, i = mapEdItemAt(tx, ty);
    if (!mapEdTileFree(tx, ty, false, false) && !(self && mapEdInRect([self[0], self[1], CABIN_PLOT.w, CABIN_PLOT.h + 1], tx, ty))) return false;
    if ((i >= 0 && !(self && tx === self[0] && ty === self[1])) || (dy < CABIN_PLOT.h && mapEdPathAt(tx, ty) >= 0)) return false;
  }
  return true;
}

function mapEdRemove() {
  const s = mapEd.sel;
  if (!s || s.kind === 'place') return;
  mapEdSnapshot();
  const L = mapEdLayout();
  if (s.kind === 'fire') { L.fires = { ...L.fires }; delete L.fires[s.id]; }
  else L.items.splice(mapEdItemAt(...s.id.split(',').map(Number)), 1);
  mapEd.sel = null;
  mapEdChanged();
}

/**
 * A bigger or smaller map. New ground is wooded like the rest, with pines round the edge; a smaller
 * map has to hold every place and fire first.
 */
function mapEdResize(W, H) {
  const L = mapEdLayout(), oldW = L.w, oldH = L.h;
  if (W === oldW && H === oldH) return;
  const test = { ...L, w: W, h: H };
  const prev = hl.draft;
  hl.draft = test;
  const stuck = mapEdPlaces().find((id) => mapEdPlaceProblem(id, mapEdOffset(id)) && /edge|dock/.test(mapEdPlaceProblem(id, mapEdOffset(id))))
    ?? Object.keys(L.fires).find((id) => mapEdFireProblem(id, ...L.fires[id]).includes('edge'));
  hl.draft = prev;
  if (stuck) {
    notice(`Move ${MAP_ED_PLACES[stuck] ? `the ${MAP_ED_PLACES[stuck].name.toLowerCase()}` : mapEdFireName(stuck)} in from the edge first.`);
    mapEdRender();
    return;
  }
  mapEdSnapshot();
  let seed = W * 131 + H;
  const rnd = () => { seed |= 0; seed = (seed + 0x6d2b79f5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  const oldEdge = (x, y) => (W > oldW && x >= oldW - 2) || (H > oldH && y >= oldH - 2);
  L.w = W; L.h = H;
  L.items = L.items.filter(([k, x, y]) => x < W && y < H && !((k === 'pine' || k === 'tree') && oldEdge(x, y)));
  L.paths = L.paths.filter(([x, y]) => x < W && y < H);
  const taken = new Set([...L.items.map(([, x, y]) => y * W + x), ...L.paths.map(([x, y]) => y * W + x)]);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    if (taken.has(y * W + x) || !mapEdTileFree(x, y)) continue;
    const border = x < 2 || y < 2 || x > W - 3 || y > H - 3, fresh = x >= oldW - 2 || y >= oldH - 2;
    if (border || (fresh && rnd() < 0.2)) L.items.push([rnd() < 0.62 ? 'pine' : 'tree', x, y]);
  }
  mapEdChanged();
}

// ---- starting, saving and leaving

function mapEdButton() {
  const s = state.servers.get(hl.serverId);
  $('#map-edit').hidden = !can(s, 'burrow') || mapEd.on || !!hl.inside;
}

function mapEditorStart() {
  const s = state.servers.get(hl.serverId);
  if (!hl.open || hl.inside || !can(s, 'burrow') || !hlLayoutReady(s.id)) return;
  const own = s.mapRev ? hl.layouts.get(s.id)?.layout : null;
  hl.draft = structuredClone(hlLayoutOf(s.id));
  hl.draftRev++;
  Object.assign(mapEd, { on: true, tool: 'move', placing: null, sel: null, carry: null, pan: null, painting: false, undo: [], standard: !own, saving: false });
  mapEd.cursor = { x: Math.floor(hl.me.x / HL_T), y: Math.floor(hl.me.y / HL_T) };
  hl.look = { x: hl.me.x, y: hl.me.y };
  hl.route = []; hl.keys.clear();
  $('#hearthland').classList.add('editing');
  mapEdButton();
  mapEdRender();
  $('#map-canvas').focus({ preventScroll: true });
}

/** Leaves the editor, dropping the draft. */
function mapEditorEnd() {
  if (!mapEd.on) return;
  mapEd.on = false;
  hl.draft = null;
  hl.look = null;
  hl.bannerKey = '';
  $('#hearthland').classList.remove('editing');
  $('#map-tools').hidden = true;
  mapEdButton();
}

async function mapEdSave() {
  if (mapEd.saving) return;
  const s = state.servers.get(hl.serverId);
  mapEd.saving = true;
  mapEdRender();
  try {
    const layout = mapEd.standard ? null : hl.draft;
    const r = await api(`/api/servers/${s.id}/map-layout`, { method: 'PUT', body: { layout } });
    // Drawn from what was saved straight away, not after fetching it back.
    s.mapRev = r.mapRev ?? (s.mapRev ?? 0) + 1;
    hl.layouts.set(s.id, { rev: s.mapRev, layout: r.layout ?? null });
    mapEditorEnd();
    toast(layout ? 'Map saved.' : 'Back to the standard map.');
  } catch (e) {
    notice(e.message);
  } finally {
    mapEd.saving = false;
    if (mapEd.on) mapEdRender();
  }
}

async function mapEdCancel() {
  if (mapEd.undo.length && !(await askConfirm('Leave without saving? Your changes to the map are lost.', { ok: 'Leave without saving', danger: true }))) return;
  mapEditorEnd();
}

function mapEdStartOver() {
  mapEdSnapshot();
  hl.draft = structuredClone(hlStandardLayout(hlVoiceFires(state.servers.get(hl.serverId))));
  mapEd.standard = true;
  mapEd.sel = null;
  mapEdChanged();
}

// ---- the tools panel

function mapEdRender() {
  const el = $('#map-tools');
  if (!mapEd.on) { el.hidden = true; return; }
  el.hidden = false;
  const L = mapEdLayout(), s = state.servers.get(hl.serverId);
  const unplaced = hlVoiceFires(s).filter((c) => !L.fires[c.id]);
  const pressed = (on) => `aria-pressed="${on}"${on ? ' class="on"' : ''}`;
  const sel = mapEd.sel, canRemove = sel && sel.kind !== 'place';
  const hint = mapEd.placing ? `Click where ${escapeHtml(mapEdFireName(mapEd.placing))} goes. Esc to stop.`
    : mapEd.tool === 'move' ? (mapEd.carry ? `Moving ${escapeHtml(mapEdHitName(mapEd.carry))}. Click or press Enter where it goes. Esc to stop.` : 'Drag something to move it, or drag the ground to look round. Arrow keys and Enter work too.')
      : mapEd.tool === 'path' ? 'Drag over the ground to lay a path.'
        : mapEd.tool === 'erase' ? 'Drag over paths and pieces to take them away.'
          : mapEd.item === 'trail' ? 'Click where the trail sign goes. Put it near the edge of the map.'
            : `Click or drag to put down: ${escapeHtml(MAP_ED_ITEMS.find(([k]) => k === mapEd.item)[1].toLowerCase())}.`;
  const trailTo = mapEd.tool === 'item' && mapEd.item === 'trail'
    ? `<label class="map-tools-size">Leads to <select id="map-trail-to"><option value="wilds">The wilds (Ashwood)</option>${mapEdTrailHearths().map((h) => `<option value="${h.id}"${mapEd.trailTo === h.id ? ' selected' : ''}>${escapeHtml(h.name)}</option>`).join('')}</select></label>` : '';
  el.innerHTML = `
    <div class="map-tools-row">
      <h2 class="map-tools-title">Edit map</h2>
      <div class="map-tools-group" role="group" aria-label="Tool">
        <button type="button" data-tool="move" ${pressed(mapEd.tool === 'move' && !mapEd.placing)}>Move</button>
        <button type="button" data-tool="path" ${pressed(mapEd.tool === 'path')}>Path</button>
        <button type="button" data-tool="erase" ${pressed(mapEd.tool === 'erase')}>Erase</button>
      </div>
      <button type="button" data-do="undo" ${mapEd.undo.length ? '' : 'disabled'}>Undo</button>
      <button type="button" data-do="remove" ${canRemove ? '' : 'disabled'}>${sel?.kind === 'fire' ? 'Take fire off the map' : 'Remove'}</button>
      <label class="map-tools-size">Size <select id="map-size">${MAP_ED_SIZES.map(([w, h]) => `<option value="${w}x${h}"${L.w === w && L.h === h ? ' selected' : ''}>${w} × ${h}</option>`).join('')}</select></label>
      <span class="map-tools-end">
        <button type="button" data-do="standard" ${mapEd.standard ? 'disabled' : ''}>Start over</button>
        <button type="button" data-do="cancel">Cancel</button>
        <button type="button" data-do="save" class="primary" ${mapEd.saving ? 'disabled' : ''}>${mapEd.saving ? 'Saving…' : 'Save'}</button>
      </span>
    </div>
    <div class="map-tools-row" role="group" aria-label="Add">
      ${MAP_ED_ITEMS.map(([k, n]) => `<button type="button" data-item="${k}" ${pressed(mapEd.tool === 'item' && mapEd.item === k)}>${n}</button>`).join('')}
      ${unplaced.map((c) => `<button type="button" data-fire="${c.id}" ${pressed(mapEd.placing === String(c.id))}>${escapeHtml(c.name)} (fire)</button>`).join('')}
      ${trailTo}
    </div>
    <p class="map-tools-hint" id="map-tools-hint">${hint}</p>`;
  $('#map-tools-where').textContent = mapEdWhere();
}
/** What's under the cursor, for screen readers. */
function mapEdWhere() {
  const { x, y } = mapEd.cursor, h = mapEdHit(x + 0.5, y + 0.5);
  return `${x + 1}, ${y + 1}${h ? `: ${mapEdHitName(h)}` : mapEdPathAt(x, y) >= 0 ? ': path' : ''}`;
}

$('#map-tools').addEventListener('click', (e) => {
  const b = e.target.closest('button');
  if (!b || b.disabled || !mapEd.on) return;
  if (b.dataset.tool) { mapEd.tool = b.dataset.tool; mapEd.placing = null; mapEd.carry = null; }
  if (b.dataset.item) { mapEd.tool = 'item'; mapEd.item = b.dataset.item; mapEd.placing = null; mapEd.carry = null; }
  if (b.dataset.fire) { mapEd.placing = mapEd.placing === b.dataset.fire ? null : b.dataset.fire; mapEd.carry = null; }
  const d = b.dataset.do;
  if (d === 'undo' && mapEd.undo.length) {
    const u = mapEd.undo.pop();
    hl.draft = JSON.parse(u.layout);
    mapEd.standard = u.standard;
    mapEd.sel = null; mapEd.carry = null;
    hl.draftRev++;
  }
  if (d === 'remove') mapEdRemove();
  if (d === 'standard') mapEdStartOver();
  if (d === 'cancel') { mapEdCancel(); return; }
  if (d === 'save') { mapEdSave(); return; }
  mapEdRender();
});
$('#map-tools').addEventListener('change', (e) => {
  if (e.target.id === 'map-trail-to') { mapEd.trailTo = e.target.value === 'wilds' ? 'wilds' : Number(e.target.value); return; }
  if (e.target.id !== 'map-size') return;
  const [w, h] = e.target.value.split('x').map(Number);
  mapEdResize(w, h);
  hlFitView();
});
$('#map-edit').addEventListener('click', mapEditorStart);

// ---- the pointer and keys on the map while editing (hearthland.js leaves them to this)

function mapEdPoint(e) {
  const r = $('#map-canvas').getBoundingClientRect(), { dpr, S, cam } = hl.view;
  const sx = (e.clientX - r.left) * dpr, sy = (e.clientY - r.top) * dpr;
  return { x: (cam.x + sx / S) / HL_T, y: (cam.y + sy / S) / HL_T, sx, sy };
}
/** Puts down what's being moved or placed at (x, y) in tiles. */
function mapEdDrop(x, y) {
  if (mapEd.placing) {
    if (mapEdMoveFire(mapEd.placing, Math.floor(x) + 0.5, Math.floor(y) + 0.5)) { mapEd.sel = { kind: 'fire', id: mapEd.placing }; mapEd.placing = null; }
    mapEdRender();
    return;
  }
  const c = mapEd.carry;
  if (!c) return;
  mapEd.carry = null;
  if (c.kind === 'fire') mapEdMoveFire(c.id, Math.floor(x) + 0.5, Math.floor(y) + 0.5);
  else if (c.kind === 'place') {
    const [bx, by] = MAP_ED_PLACES[c.id].rect;
    mapEdMovePlace(c.id, [Math.round(x - c.gx) - bx, Math.round(y - c.gy) - by]);
  } else {
    const [ox, oy] = c.id.split(',').map(Number), tx = Math.floor(x), ty = Math.floor(y), L = mapEdLayout(), i = mapEdItemAt(ox, oy);
    if (tx === ox && ty === oy) return mapEdRender();
    if (L.items[i][0] === 'plot' ? !mapEdPlotFits(tx, ty, [ox, oy]) : mapEdItemAt(tx, ty) >= 0 || mapEdPathAt(tx, ty) >= 0 || !mapEdTileFree(tx, ty)) { notice('That spot is taken.'); return mapEdRender(); }
    mapEdSnapshot();
    L.items[i] = [L.items[i][0], tx, ty, ...L.items[i].slice(3)];
    mapEd.sel = { kind: 'item', id: `${tx},${ty}` };
    mapEdChanged();
  }
  mapEdRender();
}
/** Picks up what's at (x, y), keeping where it was grabbed so it moves from there. */
function mapEdPick(x, y) {
  const h = mapEdHit(x, y);
  mapEd.sel = h;
  if (!h) return false;
  if (h.kind === 'place') { const r = mapEdRect(h.id); mapEd.carry = { ...h, gx: x - r[0], gy: y - r[1], x, y }; }
  else mapEd.carry = { ...h, gx: 0, gy: 0, x, y };
  return true;
}

$('#map-canvas').addEventListener('pointerdown', (e) => {
  if (!mapEd.on || !hl.world) return;
  e.stopImmediatePropagation();
  const canvas = $('#map-canvas'), p = mapEdPoint(e);
  canvas.focus({ preventScroll: true });
  mapEd.cursor = { x: Math.floor(p.x), y: Math.floor(p.y) };
  if (mapEd.placing) { mapEdDrop(p.x, p.y); return; }
  if (mapEd.tool === 'move') {
    if (mapEd.carry) { mapEdDrop(p.x, p.y); return; }
    if (mapEdPick(p.x, p.y)) Object.assign(mapEd.carry, { drag: true, downX: p.x, downY: p.y });
    else mapEd.pan = { sx: p.sx, sy: p.sy, x: hl.look.x, y: hl.look.y };
    mapEdRender();
  } else {
    mapEd.painting = false;
    mapEdPaintAt(Math.floor(p.x), Math.floor(p.y));
    mapEd.painting = true;
  }
  canvas.setPointerCapture(e.pointerId);
}, true);
$('#map-canvas').addEventListener('pointermove', (e) => {
  if (!mapEd.on || !hl.world) return;
  const p = mapEdPoint(e);
  mapEd.cursor = { x: Math.floor(p.x), y: Math.floor(p.y) };
  if (mapEd.carry) { mapEd.carry.x = p.x; mapEd.carry.y = p.y; }
  else if (mapEd.pan) {
    const { S } = hl.view;
    hl.look.x = mapEd.pan.x - (p.sx - mapEd.pan.sx) / S;
    hl.look.y = mapEd.pan.y - (p.sy - mapEd.pan.sy) / S;
  } else if (mapEd.painting && e.buttons) mapEdPaintAt(mapEd.cursor.x, mapEd.cursor.y);
});
$('#map-canvas').addEventListener('pointerup', (e) => {
  if (!mapEd.on) return;
  const p = mapEdPoint(e);
  // A drag puts it down where it's let go; a click without moving leaves it picked up for the next click.
  if (mapEd.carry?.drag) {
    const c = mapEd.carry;
    c.drag = false;
    if (Math.hypot(p.x - c.downX, p.y - c.downY) > 0.4) mapEdDrop(p.x, p.y);
  }
  mapEd.pan = null;
  if (mapEd.painting) { mapEd.painting = false; mapEdRender(); }
});
$('#map-canvas').addEventListener('keydown', (e) => {
  if (!mapEd.on) return;
  e.stopImmediatePropagation();
  const k = e.key, L = mapEdLayout(), c = mapEd.cursor;
  const step = { ArrowUp: [0, -1], ArrowDown: [0, 1], ArrowLeft: [-1, 0], ArrowRight: [1, 0] }[k];
  if (step) {
    c.x = Math.max(0, Math.min(L.w - 1, c.x + step[0]));
    c.y = Math.max(0, Math.min(L.h - 1, c.y + step[1]));
    hl.look = { x: (c.x + 0.5) * HL_T, y: (c.y + 0.5) * HL_T };
    if (mapEd.carry) { mapEd.carry.x = c.x + 0.5; mapEd.carry.y = c.y + 0.5; }
    $('#map-tools-where').textContent = mapEdWhere();
    e.preventDefault();
  } else if (k === 'Enter' || k === ' ') {
    e.preventDefault();
    if (mapEd.placing || mapEd.carry) mapEdDrop(c.x + 0.5, c.y + 0.5);
    else if (mapEd.tool === 'move') { mapEdPick(c.x + 0.5, c.y + 0.5); if (mapEd.carry?.kind === 'place') { mapEd.carry.gx = c.x + 0.5 - mapEdRect(mapEd.carry.id)[0]; mapEd.carry.gy = c.y + 0.5 - mapEdRect(mapEd.carry.id)[1]; } mapEdRender(); }
    else { mapEd.painting = false; mapEdPaintAt(c.x, c.y); mapEd.painting = false; }
  } else if (k === 'Escape') {
    e.preventDefault();
    mapEd.placing = null; mapEd.carry = null;
    mapEdRender();
  } else if (k === 'Delete' || k === 'Backspace') {
    e.preventDefault();
    mapEdRemove();
  } else if ((e.ctrlKey || e.metaKey) && k.toLowerCase() === 'z') {
    e.preventDefault();
    $('#map-tools [data-do="undo"]')?.click();
  }
}, true);

// ---- drawn over the map while editing (from hlFrame, in screen pixels)

function mapEditorDraw(ctx, sx, sy, S, dpr) {
  const T = HL_T, L = mapEdLayout(), camp = campState.get(hl.serverId) ?? null;
  const box = (r, color, dash, label) => {
    ctx.save();
    ctx.strokeStyle = color; ctx.lineWidth = 2 * dpr;
    if (dash) ctx.setLineDash([5 * dpr, 4 * dpr]);
    ctx.strokeRect(sx(r[0] * T), sy(r[1] * T), r[2] * T * S, r[3] * T * S);
    if (label) {
      ctx.font = `700 ${11 * dpr}px system-ui, sans-serif`;
      ctx.textAlign = 'left'; ctx.textBaseline = 'top';
      const w = ctx.measureText(label).width + 8 * dpr;
      ctx.fillStyle = 'rgba(24,17,12,.82)';
      ctx.fillRect(sx(r[0] * T), sy((r[1] + r[3]) * T) + 2 * dpr, w, 16 * dpr);
      ctx.fillStyle = '#fbf4ec';
      ctx.fillText(label, sx(r[0] * T) + 4 * dpr, sy((r[1] + r[3]) * T) + 4 * dpr);
    }
    ctx.restore();
  };
  const isSel = (kind, id) => mapEd.sel?.kind === kind && String(mapEd.sel.id) === String(id);
  for (const id of mapEdPlaces()) {
    const p = MAP_ED_PLACES[id], unbuilt = p.camp && !campBuilt(camp, id);
    box(mapEdRect(id), isSel('place', id) ? '#ffc46b' : 'rgba(251,244,236,.75)', unbuilt, unbuilt ? `${p.name} (not built yet)` : p.name);
  }
  for (const [id, at] of Object.entries(L.fires)) {
    ctx.save();
    ctx.strokeStyle = isSel('fire', id) ? '#ffc46b' : 'rgba(251,244,236,.75)'; ctx.lineWidth = 2 * dpr;
    ctx.beginPath();
    const r = mapEdRing(id);
    ctx.ellipse(sx(at[0] * T), sy(at[1] * T), r * T * S, r * T * S * 0.85, 0, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();
  }
  for (const [k, x, y] of L.items) if (k === 'plot') { const c = cabinAt(hl.serverId, x, y); box([x, y, CABIN_PLOT.w, CABIN_PLOT.h], 'rgba(251,244,236,.75)', true, c ? cabinName(c) : 'Cabin plot'); }
  if (mapEd.sel?.kind === 'item') { const [x, y] = mapEd.sel.id.split(',').map(Number), plot = L.items[mapEdItemAt(x, y)]?.[0] === 'plot'; box([x, y, plot ? CABIN_PLOT.w : 1, plot ? CABIN_PLOT.h : 1], '#ffc46b'); }
  // What's being moved, green where it can go and red where it can't.
  const c = mapEd.carry;
  if (c) {
    let r, ok;
    if (c.kind === 'place') {
      const [bx, by, w, h] = MAP_ED_PLACES[c.id].rect, off = [Math.round(c.x - c.gx) - bx, Math.round(c.y - c.gy) - by];
      r = [bx + off[0], by + off[1], w, h]; ok = !mapEdPlaceProblem(c.id, off);
    } else if (c.kind === 'fire') {
      const x = Math.floor(c.x) + 0.5, y = Math.floor(c.y) + 0.5;
      r = mapEdFireRect([x, y]); ok = !mapEdFireProblem(c.id, x, y);
    } else {
      const x = Math.floor(c.x), y = Math.floor(c.y);
      r = [x, y, 1, 1]; ok = mapEdItemAt(x, y) < 0 && mapEdPathAt(x, y) < 0 && mapEdTileFree(x, y);
    }
    ctx.save();
    ctx.fillStyle = ok ? 'rgba(120,200,120,.35)' : 'rgba(220,80,70,.35)';
    ctx.fillRect(sx(r[0] * T), sy(r[1] * T), r[2] * T * S, r[3] * T * S);
    ctx.restore();
    box(r, ok ? '#9be39b' : '#ff8a7a');
  }
  // The tile the arrow keys are on.
  if (document.activeElement === $('#map-canvas')) box([mapEd.cursor.x, mapEd.cursor.y, 1, 1], '#ffe28a');
}
