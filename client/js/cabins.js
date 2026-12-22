// ---------------------------------------------------------------- cabins
//
// Managers put cabin plots on the hearth map in the camp editor (map-editor.js), and each member can
// claim one (server/src/cabins.ts). The owner picks its outside (style, colours, extras, a name) and
// furnishes the room inside. Anyone in the hearth can go in. Inside, the map call (map-call.js)
// plays only the people in the same cabin, and the people outside don't hear them.

const CABIN_EXT = {
  styles: [['log', 'Log cabin'], ['aframe', 'A-frame'], ['cottage', 'Cottage']],
  walls: [['Pine', '#b07a48'], ['Walnut', '#8a5a34'], ['Charred', '#4a3a30'], ['Barn red', '#9a3a2e'], ['Cream', '#e6d9bc'], ['Sea blue', '#4f7896'], ['Sage', '#7d9a6a'], ['Mustard', '#c99a3a']],
  roofs: [['Rust', '#8e4a2c'], ['Moss', '#4f6b3a'], ['Slate', '#4a5260'], ['Thatch', '#c9a45a'], ['Teal tin', '#3d6f6a'], ['Plum', '#5b2a4a']],
  doors: [['Walnut', '#4a2a16'], ['Red', '#b0302a'], ['Blue', '#2f5f8e'], ['Green', '#3d6b3a'], ['Yellow', '#d9a441'], ['White', '#e8e0d0']],
  trims: [['Dark wood', '#4a2a16'], ['White', '#efe8da'], ['Black', '#1d1612']],
  extras: [['lamp', 'Porch lamp'], ['boxes', 'Flower boxes'], ['lights', 'String lights'], ['wreath', 'Wreath'], ['mailbox', 'Mailbox'], ['garden', 'Garden'], ['fence', 'Picket fence'], ['flag', 'Flag'], ['woodpile', 'Woodpile']],
};
// Sizes as the server has them (FURNITURE in cabins.ts).
const CABIN_FURN = {
  bed: { w: 2, h: 3, name: 'Bed' }, rug: { w: 3, h: 2, flat: true, name: 'Rug' }, table: { w: 2, h: 2, name: 'Table' }, chair: { w: 1, h: 1, name: 'Chair' },
  sofa: { w: 3, h: 1, name: 'Sofa' }, lamp: { w: 1, h: 1, name: 'Lamp' }, plant: { w: 1, h: 1, name: 'Plant' }, shelf: { w: 2, h: 1, name: 'Bookshelf' },
  stove: { w: 2, h: 1, name: 'Wood stove' }, records: { w: 1, h: 1, name: 'Record player' },
  window: { w: 2, h: 1, wall: true, name: 'Window' }, painting: { w: 1, h: 1, wall: true, name: 'Painting' },
  trophy: { w: 2, h: 1, wall: true, name: 'Fish trophy' }, wreath: { w: 1, h: 1, wall: true, name: 'Wreath' },
};
const CABIN_ROOM = { w: 14, h: 10 };
const CABIN_PLOT = { w: 4, h: 3 };

hl.cabins = new Map(); // hearth id -> its cabins, as the server last sent them
hl.inside = null;      // { id, out: { x, y } } the cabin you're in, and where you stood outside
const cabinTools = { mode: null, placing: null, drag: null, draft: null, saving: false }; // decorating or the outside, for the owner

const cabinsOf = (serverId) => hl.cabins.get(serverId) ?? [];
const cabinById = (id) => cabinsOf(hl.serverId).find((c) => c.id === id) ?? null;
const cabinAt = (serverId, x, y) => cabinsOf(serverId).find((c) => c.x === x && c.y === y) ?? null;
const myCabin = (serverId) => cabinsOf(serverId).find((c) => c.ownerId === state.me.id) ?? null;
/** What's on the cabins, as one string, so the map knows when to draw itself again. */
const cabinsKey = (serverId) => JSON.stringify(cabinsOf(serverId).map((c) => [c.id, c.x, c.y, c.outside]));
const cabinName = (c) => c.outside.name || (c.ownerId === state.me.id ? 'Your cabin' : `${nameOf(c.ownerId)}'s cabin`);

async function loadCabins(serverId) {
  try {
    const { cabins } = await api(`/api/servers/${serverId}/cabins`);
    hl.cabins.set(serverId, cabins);
  } catch { /* drawn without them, and sent again when they change */ }
}
function onCabinsEvent(ev) {
  hl.cabins.set(ev.serverId, ev.cabins);
  // Taken away, or its plot went, while you were in it.
  if (hl.inside && ev.serverId === hl.serverId && cabinById(hl.inside.id)?.x == null) leaveCabin();
  else if (hl.inside && !cabinTools.mode) cabinToolsRender();
  hl.bannerKey = '';
}

// ---- drawing

const cabinPx = (g, c, x, y, w = 1, h = 1) => hlPx(g, c, Math.round(x), Math.round(y), w, h);
function cabinShade(hex, f) {
  const n = parseInt(hex.slice(1), 16), ch = (s) => Math.max(0, Math.min(255, Math.round(((n >> s) & 255) * f)));
  return `rgb(${ch(16)},${ch(8)},${ch(0)})`;
}

/** A cabin on the map, its plot's top-left corner at X, Y (pixels). */
function drawCabin(g, X, Y, e) {
  const T = HL_T, px = (...a) => cabinPx(g, ...a), w = 4 * T, h = 3 * T, has = (k) => e.extras.includes(k);
  const wall = CABIN_EXT.walls[e.walls][1], roof = CABIN_EXT.roofs[e.roof][1], door = CABIN_EXT.doors[e.door][1], trim = CABIN_EXT.trims[e.trim][1];
  const win = '#2d3a4a';
  px('rgba(0,0,0,.25)', X + 2, Y + h - 2, w, 5);
  if (has('woodpile')) { px('rgba(0,0,0,.2)', X + w, Y + h - 2, 14, 3); for (let r = 0; r < 3; r++) for (let i = 0; i < 3 - (r === 2 ? 1 : 0); i++) { const lx = X + w + 1 + i * 4 + (r === 2 ? 2 : 0), ly = Y + h - 6 - r * 4; px('#7a5232', lx, ly, 4, 4); px('#c9a46a', lx + 1, ly + 1, 2, 2); } }
  if (has('flag')) { px('#3a2a1e', X - 6, Y - 10, 1, h + 8); px(door, X - 5, Y - 10, 9, 3); px(door, X - 5, Y - 7, 8, 3); px(trim === '#1d1612' ? '#efe8da' : trim, X - 5, Y - 8, 8, 1); }
  const window2 = (wx, wy) => {
    px(trim, wx, wy, 12, 10); px(win, wx + 1, wy + 1, 10, 8); px(trim, wx + 5, wy + 1, 1, 8);
    if (e.style === 'cottage') { px(door, wx - 3, wy, 2, 10); px(door, wx + 13, wy, 2, 10); }
    if (has('boxes')) { px('#7a4e2e', wx - 1, wy + 10, 14, 3); for (let i = 0; i < 5; i++) px(['#e46a8a', '#e8c547', '#f4ead8'][i % 3], wx + i * 3, wy + 8 + (i % 2), 2, 2); }
  };
  if (e.style === 'aframe') {
    const top = Y - 16, base = Y + h - 1, H = base - top;
    for (let r = 0; r < H; r++) { const half = Math.round(((r + 1) / H) * (w / 2 + 5)); px(r % 5 === 4 ? cabinShade(roof, 0.8) : roof, X + w / 2 - half, top + r, half * 2, 1); }
    const ftop = Y + 4, FH = base - ftop;
    for (let r = 0; r < FH; r++) { const half = Math.round(((r + 1) / FH) * 21); px(wall, X + w / 2 - half, ftop + r, half * 2, 1); if (r % 5 === 0) px(cabinShade(wall, 0.82), X + w / 2 - half, ftop + r, half * 2, 1); }
    px(trim, X + 28, Y + 14, 8, 8); px(win, X + 29, Y + 15, 6, 6); px(trim, X + 31, Y + 15, 1, 6);
    if (has('boxes')) { px('#7a4e2e', X + 27, Y + 22, 10, 2); px('#e46a8a', X + 28, Y + 20, 2, 2); px('#e8c547', X + 32, Y + 21, 2, 2); }
    px('#3a3a3a', X + 50, Y - 4, 3, 16);
  } else {
    px(wall, X + 2, Y + 14, w - 4, h - 14);
    if (e.style === 'log') for (let i = 0; i < 6; i++) px(cabinShade(wall, 0.8), X + 2, Y + 18 + i * 5, w - 4, 1);
    else { px(trim, X + 2, Y + 14, 2, h - 14); px(trim, X + w - 4, Y + 14, 2, h - 14); px(trim, X + 2, Y + 22, w - 4, 1); px(trim, X + 21, Y + 22, 1, h - 22); px(trim, X + 42, Y + 22, 1, h - 22); }
    if (e.style === 'cottage') { for (let i = 0; i < 11; i++) { const ins = Math.max(0, 5 - i * 1.5); px(i % 2 ? roof : cabinShade(roof, 1.12), X - 4 + ins, Y - 2 + i * 1.7, w + 8 - ins * 2, 2); } px(cabinShade(roof, 0.7), X - 4, Y + 16, w + 8, 2); }
    else { for (let i = 0; i < 10; i++) px(i % 2 ? cabinShade(roof, 0.88) : roof, X - 3, Y + i * 1.6, w + 6, 2); px(cabinShade(roof, 0.66), X - 3, Y + 15, w + 6, 2); }
    window2(X + 7, Y + 24); window2(X + 45, Y + 24);
    px('#5a5a5a', X + 48, Y - 8, 6, 10);
  }
  if (has('lights')) {
    const cols = ['#ff6a5a', '#ffd25a', '#6ad0ff', '#8cf07a'];
    if (e.style !== 'aframe') for (let i = 0; i < 12; i++) px(cols[i % 4], X + 1 + i * 5.3, Y + 18 + (i % 2), 2, 2);
    else for (let i = 0; i < 9; i++) { const r = (i + 1) / 10; px(cols[i % 4], X + w / 2 - r * 34, Y - 14 + r * 60, 2, 2); px(cols[(i + 1) % 4], X + w / 2 + r * 34 - 2, Y - 14 + r * 60, 2, 2); }
  }
  px(cabinShade(door, 0.7), X + 25, Y + 29, 14, 19); px(door, X + 26, Y + 30, 12, 18); px(door === '#d9a441' ? '#4a2a16' : '#e2b03a', X + 35, Y + 39, 1, 2);
  if (has('wreath')) { for (let a = 0; a < 10; a++) px(a % 2 ? '#2f6a35' : '#3f8240', X + 32 + Math.cos((a / 10) * 6.28) * 3 - 1, Y + 35 + Math.sin((a / 10) * 6.28) * 3 - 1, 2, 2); px('#c0383a', X + 31, Y + 37, 2, 2); }
  if (has('lamp')) { px('#2a1a12', X + 41, Y + 31, 3, 5); px('#ffd27a', X + 41, Y + 32, 3, 3); }
  if (has('garden')) { px('#6e4a2c', X + 1, Y + h + 2, 20, 9); for (let i = 0; i < 4; i++) for (let j = 0; j < 2; j++) { px('#4f8a3a', X + 3 + i * 5, Y + h + 3 + j * 4, 2, 2); if ((i + j) % 2) px('#e0702a', X + 4 + i * 5, Y + h + 4 + j * 4, 1, 1); } }
  if (has('fence')) for (const fx of [X - 2, X + 42]) { px('#efe8da', fx, Y + h + 6, 22, 1); px('#efe8da', fx, Y + h + 9, 22, 1); for (let i = 0; i < 22; i += 4) { px('#efe8da', fx + i, Y + h + 3, 2, 9); px('#c8bfae', fx + i, Y + h + 11, 2, 1); } }
  if (has('mailbox')) { px('#3a2a1e', X + w - 3, Y + h - 2, 2, 10); px('#3d5f9e', X + w - 6, Y + h - 6, 8, 5); px('#c0383a', X + w + 1, Y + h - 8, 1, 4); }
}
/** A free plot: four stakes and a sign. */
function drawPlot(g, X, Y) {
  const px = (...a) => cabinPx(g, ...a);
  px('rgba(120,90,50,.35)', X, Y, 64, 48);
  for (const [dx, dy] of [[0, 0], [60, 0], [0, 44], [60, 44]]) px('#6a4a2c', X + dx, Y + dy - 4, 4, 8);
  px('#6a4a2c', X + 30, Y + 30, 2, 12); px('#c9a46a', X + 22, Y + 24, 18, 8);
}

/** Tiles the hearth's cabins take up, as y * width + x. */
function cabinsBlocked(plots, W) {
  const out = new Set();
  for (const [x, y] of plots) if (cabinAt(hl.serverId, x, y)) for (let dy = 0; dy < CABIN_PLOT.h; dy++) for (let dx = 0; dx < CABIN_PLOT.w; dx++) out.add((y + dy) * W + x + dx);
  return out;
}
function cabinsDrawGround(g, plots) {
  for (const [x, y] of [...plots].sort((a, b) => a[1] - b[1])) {
    const c = cabinAt(hl.serverId, x, y);
    if (c) drawCabin(g, x * HL_T, y * HL_T, c.outside); else drawPlot(g, x * HL_T, y * HL_T);
  }
}

/** The plot whose door you stand at, with its cabin if it has one. */
function cabinNear() {
  const x = hl.me.x / HL_T, y = hl.me.y / HL_T;
  for (const [k, px, py] of hl.world?.layout.items ?? []) {
    if (k !== 'plot' || Math.hypot(x - (px + 2), y - (py + 3.4)) > 1.4) continue;
    return { x: px, y: py, cabin: cabinAt(hl.serverId, px, py) };
  }
  return null;
}

/** What the banner says at a cabin's door, or null away from them. */
function cabinContext() {
  const near = cabinNear();
  if (!near) return null;
  const c = near.cabin, mine = myCabin(hl.serverId);
  if (c) {
    const name = escapeHtml(cabinName(c));
    return { key: `cabin${c.id}:${name}`, html: `<b>${name}</b>${c.ownerId === state.me.id || !c.outside.name ? '' : ` · ${escapeHtml(nameOf(c.ownerId))}'s cabin`}`, label: 'Go inside', run: () => enterCabin(c) };
  }
  if (mine?.x != null) return { key: `plot${near.x},${near.y}:m`, html: '<b>Free cabin plot</b> · Your cabin can move here, with everything in it.', label: 'Move my cabin here', run: () => claimPlot(near.x, near.y) };
  return { key: `plot${near.x},${near.y}`, html: `<b>Free cabin plot</b> · ${mine ? 'Your cabin is off the map. Put it here.' : 'Claim it for a cabin of your own.'}`, label: mine ? 'Put my cabin here' : 'Claim it', run: () => claimPlot(near.x, near.y) };
}

async function claimPlot(x, y) {
  try {
    const { cabins } = await api(`/api/servers/${hl.serverId}/cabins`, { method: 'POST', body: { x, y } });
    hl.cabins.set(hl.serverId, cabins);
    hl.bannerKey = '';
  } catch (err) {
    notice(err.message);
  }
}

// ---- inside

function enterCabin(c) {
  hl.inside = { id: c.id, out: { x: hl.me.x, y: hl.me.y } };
  hl.me.x = (CABIN_ROOM.w / 2) * HL_T; hl.me.y = (CABIN_ROOM.h - 0.8) * HL_T;
  hl.route = [];
  stopNearby();
  mapEdButton();
  hl.bannerKey = '';
  cabinToolsRender();
  hlSend(true);
}
function leaveCabin() {
  if (!hl.inside) return;
  hl.me.x = hl.inside.out.x; hl.me.y = hl.inside.out.y;
  hl.inside = null;
  hl.route = [];
  Object.assign(cabinTools, { mode: null, placing: null, drag: null, draft: null });
  $('#map-tools').hidden = true;
  mapEdButton();
  hl.bannerKey = '';
  hlSend(true);
}

/** The furniture you'd bump into, in room tiles. */
function cabinBlocked(list, x, y) {
  if (x < 0.5 || x > CABIN_ROOM.w - 0.5 || y < 2.6 || y > CABIN_ROOM.h - 0.1) return !(y > CABIN_ROOM.h - 0.6 && Math.abs(x - CABIN_ROOM.w / 2) < 1.2 && y < CABIN_ROOM.h + 0.6);
  for (const it of list) {
    const k = CABIN_FURN[it.k];
    if (!k || k.flat || k.wall) continue;
    if (x > it.x - 0.3 && x < it.x + k.w + 0.3 && y > it.y + 0.1 && y < it.y + k.h + 0.4) return true;
  }
  return false;
}

function cabinView() {
  const cv = $('#map-canvas'), tools = $('#map-tools'), dpr = hl.view.dpr;
  const tb = tools.hidden ? 0 : (tools.offsetHeight + 16) * dpr, H = cv.height - tb - 76 * dpr; // clear of the banner
  const s = Math.max(2, Math.floor(Math.min(cv.width / ((CABIN_ROOM.w + 2) * HL_T), H / ((CABIN_ROOM.h + 3) * HL_T))));
  return { s, ox: Math.round((cv.width - CABIN_ROOM.w * HL_T * s) / 2), oy: Math.round(76 * dpr + (H - (CABIN_ROOM.h + 0.6) * HL_T * s) / 2) };
}
const cabinFurniture = (c) => (cabinTools.mode === 'decorate' && c.ownerId === state.me.id ? cabinTools.draft : c.inside);

/** Each frame inside a cabin, in place of the map. */
function cabinFrame(t, dt) {
  const c = cabinById(hl.inside.id);
  if (!c) return leaveCabin();
  const list = cabinFurniture(c), me = hl.me, T = HL_T;
  let vx = 0, vy = 0;
  if (hl.keys.has('l')) vx -= 1;
  if (hl.keys.has('r')) vx += 1;
  if (hl.keys.has('u')) vy -= 1;
  if (hl.keys.has('d')) vy += 1;
  if (!vx && !vy && hl.route.length) {
    const [rx, ry] = hl.route[0], dx = rx - me.x, dy = ry - me.y, d = Math.hypot(dx, dy);
    if (d < 2) hl.route.shift(); else { vx = dx / d; vy = dy / d; }
  }
  me.moving = !!(vx || vy);
  if (me.moving) {
    const sp = 70 * dt, n = Math.hypot(vx, vy) || 1, nx = me.x + (vx / n) * sp, ny = me.y + (vy / n) * sp;
    if (!cabinBlocked(list, nx / T, me.y / T)) me.x = nx; else hl.route = [];
    if (!cabinBlocked(list, me.x / T, ny / T)) me.y = ny; else hl.route = [];
  }
  // Out through the door.
  if (me.y / T > CABIN_ROOM.h + 0.2) return leaveCabin();
  hlSend();
  for (const p of hl.walkers.values()) { const k = Math.min(1, dt * 10); p.x += (p.tx - p.x) * k; p.y += (p.ty - p.y) * k; }

  const cv = $('#map-canvas'), ctx = cv.getContext('2d'), R = cabinView(), dpr = hl.view.dpr;
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.imageSmoothingEnabled = false;
  ctx.fillStyle = '#0f0a07';
  ctx.fillRect(0, 0, cv.width, cv.height);
  if (cabinTools.mode === 'outside') { cabinOutsidePreview(ctx, cv, R); cabinBanner(c); return; }
  ctx.setTransform(R.s, 0, 0, R.s, R.ox, R.oy);
  const W = CABIN_ROOM.w * T, H = CABIN_ROOM.h * T, px = (...a) => cabinPx(ctx, ...a);
  px('#5e3a22', -6, -6, W + 12, H + 14);
  for (let y = 0; y < 2 * T; y += 5) px(y % 10 ? '#8a5a34' : '#7a4e2c', 0, y, W, 5);
  px('#4a2e1a', 0, 2 * T - 2, W, 2);
  px('#b07f52', 0, 2 * T, W, H - 2 * T);
  for (let y = 2 * T, r = 0; y < H; y += 8, r++) {
    px('#9a6c44', 0, y + 7, W, 1);
    for (let x = -((r * 37) % 70); x < W; x += 70) if (x > 0) px('#9a6c44', x, y, 1, 7);
  }
  px('#5e3a22', 0, H, W / 2 - 1.2 * T, 8); px('#5e3a22', W / 2 + 1.2 * T, H, W / 2 - 1.2 * T, 8);
  px('#8a6a44', W / 2 - 1.2 * T, H, 2.4 * T, 3);
  for (const it of list) if (CABIN_FURN[it.k]?.wall) drawFurniture(ctx, it);
  for (const it of list) if (CABIN_FURN[it.k]?.flat) drawFurniture(ctx, it);
  const people = [{ id: state.me.id, x: me.x, y: me.y, moving: me.moving, me: true }];
  for (const [id, p] of hl.walkers) if (p.inside === c.id) people.push({ id, x: p.x, y: p.y, moving: p.moving });
  const drawn = list.filter((it) => !CABIN_FURN[it.k]?.wall && !CABIN_FURN[it.k]?.flat).map((it) => ({ y: (it.y + CABIN_FURN[it.k].h - 0.1) * T, d: () => drawFurniture(ctx, it) }));
  for (const p of people) drawn.push({ y: p.y, d: () => hlPerson(ctx, lookOf(p.id), p.x, p.y, t, { moving: p.moving, asleep: hlAway(p.id) }) });
  petsStep(people, dt);
  petsDraw(ctx, drawn, t);
  drawn.sort((a, b) => a.y - b.y).forEach((x) => x.d());
  cabinDecorOverlay(ctx, list);
  // Names over everyone, in screen pixels.
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  const fs = 12 * dpr;
  ctx.font = `700 ${fs}px "Nunito Sans", system-ui, sans-serif`;
  for (const p of people) {
    const name = p.me ? 'You' : nameOf(p.id), hx = R.ox + p.x * R.s, hy = R.oy + (p.y - 26) * R.s;
    if (state.speaking.has(p.id) || mapCallSpeaking(p.id)) { ctx.save(); ctx.strokeStyle = '#f08a4b'; ctx.lineWidth = 2.5 * dpr; ctx.beginPath(); ctx.arc(hx, R.oy + (p.y - 15) * R.s, 7 * R.s, 0, Math.PI * 2); ctx.stroke(); ctx.restore(); }
    const tw = ctx.measureText(name).width + 12 * dpr;
    ctx.fillStyle = p.me ? 'rgba(185,80,26,.94)' : 'rgba(24,17,12,.72)';
    ctx.beginPath(); ctx.roundRect(hx - tw / 2, hy - fs * 0.75, tw, fs * 1.5, fs * 0.75); ctx.fill();
    ctx.fillStyle = '#fbf4ec'; ctx.fillText(name, hx, hy + dpr * 0.5);
  }
  cabinBanner(c);
}
function cabinBanner(c) {
  hl.current = cabinInsideContext(c);
  if (hl.current.key !== hl.bannerKey) {
    hl.bannerKey = hl.current.key;
    $('#map-banner-text').innerHTML = hl.current.html;
    $('#map-act').hidden = !hl.current.label;
    if (hl.current.label) $('#map-act').textContent = hl.current.label;
  }
}

/** The outside being changed, on grass, as everyone will see it once it's saved. */
function cabinOutsidePreview(ctx, cv, R) {
  const s = R.s + 1, w = 8 * HL_T, h = 6 * HL_T;
  const ox = Math.round((cv.width - w * s) / 2), oy = Math.round(R.oy + ((CABIN_ROOM.h * HL_T * R.s) - h * s) / 2);
  ctx.setTransform(s, 0, 0, s, ox, oy);
  cabinPx(ctx, festive() ? '#e9eef2' : '#5d8a43', 0, 0, w, h);
  cabinPx(ctx, festive() ? '#d3dade' : '#4f7a38', 0, h - 10, w, 10);
  drawCabin(ctx, 2 * HL_T, 1.6 * HL_T, { ...cabinTools.draft, name: '' });
  ctx.setTransform(1, 0, 0, 1, 0, 0);
}

function cabinInsideContext(c) {
  const here = [...hl.walkers].filter(([, p]) => p.inside === c.id).map(([id]) => id);
  const who = here.length ? ` ${escapeHtml(hlNames(here))} ${here.length === 1 ? 'is' : 'are'} here. Only the people inside hear you.` : ' Only the people inside hear you.';
  return { key: `inside${c.id}:${here.join(',')}:${escapeHtml(cabinName(c))}`, html: `<b>${escapeHtml(cabinName(c))}</b> ·${state.mapCall?.connected ? who : ' Walk out through the door to leave.'}`, label: 'Go outside', run: leaveCabin };
}

/** A piece of furniture, its top-left corner at its tile (room pixels). */
function drawFurniture(g, it, alpha = 1) {
  const k = CABIN_FURN[it.k];
  if (!k) return;
  const T = HL_T, X = it.x * T, Y = it.y * T, w = k.w * T, h = k.h * T, px = (...a) => cabinPx(g, ...a);
  g.globalAlpha = alpha;
  const sh = () => px('rgba(0,0,0,.2)', X + 1, Y + h - 3, w - 2, 4);
  switch (it.k) {
    case 'bed': sh(); px('#6a452a', X + 1, Y + 2, w - 2, h - 4); px('#f0e6d4', X + 3, Y + 4, w - 6, 9); px('#c0483a', X + 3, Y + 14, w - 6, h - 20); px('#a23a2e', X + 3, Y + 14, w - 6, 2); break;
    case 'rug': px('#a8452e', X + 2, Y + 3, w - 4, h - 6); px('#e2b03a', X + 5, Y + 6, w - 10, 1); px('#e2b03a', X + 5, Y + h - 7, w - 10, 1); px('#7a2e1e', X + 10, Y + 10, w - 20, h - 20); break;
    case 'table': sh(); px('#8a5a34', X + 2, Y + 6, w - 4, h - 12); px('#a06a40', X + 2, Y + 6, w - 4, 3); px('#5a3a22', X + 4, Y + h - 6, 3, 5); px('#5a3a22', X + w - 7, Y + h - 6, 3, 5); px('#f4ead8', X + 12, Y + 10, 6, 4); break;
    case 'chair': sh(); px('#7a4e2e', X + 3, Y + 2, 10, 4); px('#946240', X + 3, Y + 6, 10, 6); px('#5a3a22', X + 4, Y + 12, 2, 3); px('#5a3a22', X + 10, Y + 12, 2, 3); break;
    case 'sofa': sh(); px('#2f7f86', X + 1, Y + 1, w - 2, 8); px('#3a96a0', X + 3, Y + 7, w - 6, 6); px('#25656b', X + 1, Y + 5, 3, 10); px('#25656b', X + w - 4, Y + 5, 3, 10); break;
    case 'lamp': sh(); px('#3a2a1e', X + 7, Y - 4, 2, 18); px('#e8c88a', X + 3, Y - 10, 10, 7); px('#fff1c0', X + 5, Y - 4, 6, 1); break;
    case 'plant': sh(); px('#a8584a', X + 4, Y + 8, 8, 7); px('#3f8240', X + 2, Y - 4, 12, 12); px('#54994e', X + 4, Y - 6, 6, 5); break;
    case 'shelf': sh(); px('#6a452a', X + 1, Y - 14, w - 2, h + 12); for (let r = 0; r < 3; r++) { for (let i = 0; i < 7; i++) px(['#c0483a', '#3d5f9e', '#e2b03a', '#5c8a4f', '#7a4fa0'][(i + r) % 5], X + 4 + i * 4, Y - 11 + r * 8, 3, 6); px('#4a2e1a', X + 1, Y - 5 + r * 8, w - 2, 2); } break;
    case 'stove': sh(); px('#2f2f3a', X + 6, Y - 6, w - 12, h + 4); px('#ff8a2a', X + 11, Y + 1, w - 22, 6); px('#ffc94a', X + 13, Y + 3, w - 26, 3); px('#2f2f3a', X + 14, Y - 30, 4, 24); break;
    case 'records': sh(); px('#6a452a', X + 1, Y + 4, 14, 10); px('#1d1612', X + 3, Y + 2, 10, 6); px('#c0483a', X + 7, Y + 4, 2, 2); break;
    case 'window': px('#4a2a16', X + 2, Y + 4, w - 4, 22); px('#9fcbe0', X + 4, Y + 6, w - 8, 18); px('#4a2a16', X + w / 2 - 1, Y + 6, 2, 18); px('#4a2a16', X + 4, Y + 14, w - 8, 2); px('#d8eef7', X + 6, Y + 7, 4, 3); break;
    case 'painting': px('#e2b03a', X + 2, Y + 6, 12, 14); px('#3d5f9e', X + 3, Y + 7, 10, 7); px('#5c8a4f', X + 3, Y + 14, 10, 5); px('#f4ead8', X + 9, Y + 9, 2, 2); break;
    case 'trophy': px('#6a452a', X + 2, Y + 8, w - 4, 14); px('#7fa8b8', X + 6, Y + 12, 16, 6); px('#7fa8b8', X + 22, Y + 10, 5, 10); px('#1d1410', X + 9, Y + 13, 1, 1); px('#e2b03a', X + 12, Y + 20, 8, 1); break;
    case 'wreath': for (let a = 0; a < 12; a++) px(a % 3 ? '#2f6a35' : '#3f8240', X + 8 + Math.cos((a / 12) * 6.28) * 5 - 2, Y + 13 + Math.sin((a / 12) * 6.28) * 5 - 2, 4, 4); px('#c0383a', X + 6, Y + 17, 4, 3); break;
  }
  g.globalAlpha = 1;
}

// ---- the owner's tools: furniture and the outside

/** Whether a piece fits at x, y among the rest (as the server checks it). */
function furnitureFits(list, it, x, y, self) {
  const k = CABIN_FURN[it.k];
  if (x < 0 || x + k.w > CABIN_ROOM.w) return false;
  if (k.wall ? y !== 0 : y < 2 || y + k.h > CABIN_ROOM.h) return false;
  return !list.some((o) => {
    if (o === self) return false;
    const q = CABIN_FURN[o.k];
    if (!!q.wall !== !!k.wall || !!q.flat !== !!k.flat) return false;
    return x < o.x + q.w && x + k.w > o.x && y < o.y + q.h && y + k.h > o.y;
  });
}

function cabinToolsRender() {
  const el = $('#map-tools'), c = hl.inside && cabinById(hl.inside.id);
  if (!c || c.ownerId !== state.me.id) { if (!mapEd.on) el.hidden = true; return; }
  el.hidden = false;
  const m = cabinTools.mode;
  if (m === 'decorate') {
    const p = cabinTools.placing;
    el.innerHTML = `<div class="map-tools-row" role="group" aria-label="Add furniture"><h2 class="map-tools-title">Furniture</h2>
        ${Object.entries(CABIN_FURN).map(([k, f]) => `<button type="button" data-cab-add="${k}" aria-pressed="${p === k}"${p === k ? ' class="on"' : ''}>${f.name}</button>`).join('')}
        <span class="map-tools-end"><button type="button" data-cab="cancel">Cancel</button><button type="button" data-cab="save-inside" class="primary"${cabinTools.saving ? ' disabled' : ''}>Save</button></span></div>
      <p class="map-tools-hint">${p ? `Click where the ${escapeHtml(CABIN_FURN[p].name.toLowerCase())} goes${CABIN_FURN[p].wall ? ', on the back wall' : ''}. Esc to stop.` : 'Pick something to add. Drag furniture to move it, or drag it out of the room to put it away.'}</p>`;
  } else if (m === 'outside') {
    const e = cabinTools.draft;
    const sw = (key, list, cur) => list.map(([n, col], i) => `<button type="button" class="map-swatch${cur === i ? ' on' : ''}" data-cab-ext="${key}:${i}" aria-pressed="${cur === i}" aria-label="${n}" title="${n}"><i style="background:${col}"></i></button>`).join('');
    el.innerHTML = `<div class="map-tools-row"><h2 class="map-tools-title">Outside</h2>
        <div class="map-tools-group" role="group" aria-label="Style">${CABIN_EXT.styles.map(([k, n]) => `<button type="button" data-cab-ext="style:${k}" aria-pressed="${e.style === k}"${e.style === k ? ' class="on"' : ''}>${n}</button>`).join('')}</div>
        <label class="map-tools-size">Name <input id="cabin-name" maxlength="24" placeholder="${escapeHtml(`${nameOf(state.me.id)}'s cabin`)}" value="${escapeHtml(e.name)}" /></label>
        <span class="map-tools-end"><button type="button" data-cab="cancel">Cancel</button><button type="button" data-cab="save-outside" class="primary"${cabinTools.saving ? ' disabled' : ''}>Save</button></span></div>
      <div class="map-tools-row" role="group" aria-label="Walls and roof"><span class="map-tools-label">Walls</span>${sw('walls', CABIN_EXT.walls, e.walls)}<span class="map-tools-label">Roof</span>${sw('roof', CABIN_EXT.roofs, e.roof)}</div>
      <div class="map-tools-row" role="group" aria-label="Door and trim"><span class="map-tools-label">Door</span>${sw('door', CABIN_EXT.doors, e.door)}<span class="map-tools-label">Trim</span>${sw('trim', CABIN_EXT.trims, e.trim)}</div>
      <div class="map-tools-row" role="group" aria-label="Extras">${CABIN_EXT.extras.map(([k, n]) => `<button type="button" data-cab-ext="extra:${k}" aria-pressed="${e.extras.includes(k)}"${e.extras.includes(k) ? ' class="on"' : ''}>${n}</button>`).join('')}</div>
      <p class="map-tools-hint">Everyone sees the new outside once you save.</p>`;
  } else {
    el.innerHTML = `<div class="map-tools-row"><h2 class="map-tools-title">Your cabin</h2>
      <button type="button" data-cab="decorate">Furniture</button><button type="button" data-cab="outside">Outside</button>
      <span class="map-tools-end"><button type="button" data-cab="give-up">Give up this cabin</button></span></div>`;
  }
}

async function cabinSave(body) {
  const c = cabinById(hl.inside?.id);
  if (!c || cabinTools.saving) return;
  cabinTools.saving = true;
  cabinToolsRender();
  try {
    const { cabins } = await api(`/api/cabins/${c.id}`, { method: 'PUT', body });
    hl.cabins.set(hl.serverId, cabins);
    Object.assign(cabinTools, { mode: null, placing: null, drag: null, draft: null });
  } catch (err) {
    notice(err.message);
  } finally {
    cabinTools.saving = false;
    cabinToolsRender();
  }
}

$('#map-tools').addEventListener('click', async (e) => {
  const b = e.target.closest('button');
  if (!b || b.disabled || !hl.inside || mapEd.on) return;
  const c = cabinById(hl.inside.id);
  if (!c || c.ownerId !== state.me.id) return;
  const d = b.dataset.cab;
  if (d === 'decorate') Object.assign(cabinTools, { mode: 'decorate', draft: structuredClone(c.inside), placing: null });
  else if (d === 'outside') Object.assign(cabinTools, { mode: 'outside', draft: structuredClone(c.outside) });
  else if (d === 'cancel') Object.assign(cabinTools, { mode: null, draft: null, placing: null, drag: null });
  else if (d === 'save-inside') return cabinSave({ inside: cabinTools.draft });
  else if (d === 'save-outside') return cabinSave({ outside: { ...cabinTools.draft, name: $('#cabin-name')?.value ?? cabinTools.draft.name } });
  else if (d === 'give-up') {
    if (!(await askConfirm('Give up your cabin? Its furniture and outside go too, and the plot is free for someone else.', { ok: 'Give it up', danger: true }))) return;
    try {
      const { cabins } = await api(`/api/cabins/${c.id}`, { method: 'DELETE' });
      leaveCabin();
      hl.cabins.set(hl.serverId, cabins);
    } catch (err) { notice(err.message); }
    return;
  }
  if (b.dataset.cabAdd) cabinTools.placing = cabinTools.placing === b.dataset.cabAdd ? null : b.dataset.cabAdd;
  if (b.dataset.cabExt) {
    const [k, v] = b.dataset.cabExt.split(':'), draft = cabinTools.draft;
    draft.name = $('#cabin-name')?.value ?? draft.name;
    if (k === 'extra') draft.extras = draft.extras.includes(v) ? draft.extras.filter((x) => x !== v) : [...draft.extras, v];
    else draft[k] = k === 'style' ? v : Number(v);
  }
  cabinToolsRender();
});

/** Where a pointer is in the room, in room tiles. */
function cabinPoint(e) {
  const r = $('#map-canvas').getBoundingClientRect(), R = cabinView(), dpr = hl.view.dpr;
  return { x: ((e.clientX - r.left) * dpr - R.ox) / (R.s * HL_T), y: ((e.clientY - r.top) * dpr - R.oy) / (R.s * HL_T) };
}
/** A click or drag in the room: furniture while decorating, otherwise walking there. */
function cabinPointerDown(e) {
  const p = cabinPoint(e);
  cabinTools.pointer = p;
  if (cabinTools.mode === 'decorate') {
    const list = cabinTools.draft;
    if (cabinTools.placing) {
      const k = CABIN_FURN[cabinTools.placing], it = { k: cabinTools.placing, x: Math.round(p.x - k.w / 2), y: k.wall ? 0 : Math.round(p.y - k.h / 2) };
      if (list.length >= 40) notice('That cabin is full. Put something away first.');
      else if (furnitureFits(list, it, it.x, it.y)) { list.push(it); cabinTools.placing = null; cabinToolsRender(); }
      else notice("That doesn't fit there.");
      return;
    }
    const hit = [...list].reverse().find((it) => { const k = CABIN_FURN[it.k]; return p.x >= it.x && p.x < it.x + k.w && p.y >= it.y && p.y < it.y + (k.wall ? 2 : k.h); });
    if (hit) { cabinTools.drag = { it: hit, ox: p.x - hit.x, oy: p.y - hit.y, from: { x: hit.x, y: hit.y } }; $('#map-canvas').setPointerCapture(e.pointerId); }
    return;
  }
  hl.route = [[Math.max(0.6, Math.min(CABIN_ROOM.w - 0.6, p.x)) * HL_T, Math.max(2.8, Math.min(CABIN_ROOM.h + 0.5, p.y)) * HL_T]];
}
$('#map-canvas').addEventListener('pointermove', (e) => {
  if (!hl.inside || cabinTools.mode !== 'decorate') return;
  const p = cabinPoint(e), dr = cabinTools.drag;
  cabinTools.pointer = p;
  if (dr) { dr.it.x = Math.round(p.x - dr.ox); dr.it.y = CABIN_FURN[dr.it.k].wall ? 0 : Math.round(p.y - dr.oy); }
});
$('#map-canvas').addEventListener('pointerup', () => {
  const dr = cabinTools.drag;
  if (!hl.inside || !dr) return;
  cabinTools.drag = null;
  const list = cabinTools.draft, it = dr.it;
  if (it.x < -1 || it.x > CABIN_ROOM.w || it.y > CABIN_ROOM.h || it.y < -1) cabinTools.draft = list.filter((x) => x !== it); // dragged out: put away
  else if (!furnitureFits(list, it, it.x, it.y, it)) { it.x = dr.from.x; it.y = dr.from.y; notice("That doesn't fit there."); }
});
/** While decorating: what's being placed or dragged, outlined where it would go. */
function cabinDecorOverlay(g, list) {
  if (cabinTools.mode !== 'decorate') return;
  const T = HL_T, box = (it, ok) => { const k = CABIN_FURN[it.k]; g.lineWidth = 1; g.strokeStyle = ok ? '#ffcf6a' : '#ff5a4a'; g.strokeRect(it.x * T + 0.5, it.y * T + 0.5, k.w * T - 1, (k.wall ? 2 : k.h) * T - 1); };
  const p = cabinTools.pointer;
  if (cabinTools.placing && p) {
    const k = CABIN_FURN[cabinTools.placing], it = { k: cabinTools.placing, x: Math.round(p.x - k.w / 2), y: k.wall ? 0 : Math.round(p.y - k.h / 2) };
    drawFurniture(g, it, 0.6);
    box(it, furnitureFits(list, it, it.x, it.y));
  }
  if (cabinTools.drag) box(cabinTools.drag.it, furnitureFits(list, cabinTools.drag.it, cabinTools.drag.it.x, cabinTools.drag.it.y, cabinTools.drag.it));
}
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && hl.inside && cabinTools.placing) { cabinTools.placing = null; cabinToolsRender(); }
});
