/* Ashwood's map: the tiles, painting them once, and walking on them. Shared by every player's copy. */
'use strict';

const T = 16, MW = 64, MH = 56;
let VW = 384, VH = 216; // the view in world pixels; narrower on a phone held upright
const G = 0, P = 1, TR = 2, W = 3, R = 4, S = 5, I = 6, C = 7, K = 8, M = 9;
const SOLID = [false, false, true, true, true, false, false, false, true, false];
const tiles = new Uint8Array(MW * MH);
const at = (x, y) => (x < 0 || y < 0 || x >= MW || y >= MH) ? TR : tiles[y * MW + x];
const put = (x, y, v) => { if (x >= 0 && y >= 0 && x < MW && y < MH) tiles[y * MW + x] = v; };
const hash = (x, y, s = 0) => { let h = (x * 374761393 + y * 668265263 + s * 982451653) | 0; h = Math.imul(h ^ (h >>> 13), 1274126177); return ((h ^ (h >>> 16)) >>> 0) / 4294967296; };
const inEl = (x, y, cx, cy, rx, ry) => ((x - cx) / rx) ** 2 + ((y - cy) / ry) ** 2 <= 1;
const inCave = (x, y) => x >= 40 && y >= 13 && y <= 35;
const GATE = { x0: 29, x1: 36, y0: 15, y1: 18 };
const WAY = [
  { id: 'birch', name: 'Birch Waystone', x: 36.5 * T, y: 37 * T, lit: false, foe: 'briar' },
  { id: 'gloam', name: 'Gloam Waystone', x: 55.5 * T, y: 20 * T, lit: false, foe: 'moth' },
];
const CHEST = { x: 8.5 * T, y: 31 * T, open: false };
const CAMP = { x: 32 * T, y: 52 * T };
const ARENA = { x: 32 * T, y: 9 * T };
let gateOpen = false, gateBurn = 0;

function build() {
  tiles.fill(G);
  for (let y = 0; y < 16; y++) for (let x = 0; x < MW; x++) put(x, y, S);
  for (let y = 13; y <= 35; y++) for (let x = 40; x < MW; x++) put(x, y, K);
  for (let y = 13; y <= 35; y++) for (let x = 40; x < MW; x++) if (inEl(x, y, 52, 24, 9.5, 8.5)) put(x, y, C);
  for (let y = 18; y < 40; y++) for (let x = 2; x < 24; x++) if (inEl(x, y, 12, 28, 9, 8)) put(x, y, M);
  for (let y = 18; y < 30; y++) for (let x = 2; x < 14; x++) if (inEl(x, y, 7, 23, 2.6, 2)) put(x, y, W);
  for (let y = 0; y < 16; y++) for (let x = 15; x < 50; x++) if (inEl(x, y, 32, 8.5, 10, 5.2)) put(x, y, I);
  const carve = (a, b) => {
    const n = Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) * 3);
    for (let i = 0; i <= n; i++) {
      const px = a[0] + (b[0] - a[0]) * i / n, py = a[1] + (b[1] - a[1]) * i / n;
      for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) {
        const x = Math.round(px + dx), y = Math.round(py + dy);
        if (Math.hypot(x - px, y - py) > 1.25) continue;
        const v = at(x, y);
        if (v === I || v === W) continue;
        put(x, y, inCave(x, y) ? C : P);
      }
    }
  };
  const route = [[32, 53], [32, 46], [33, 40], [32, 33], [32, 24], [32, 18], [32, 13]];
  for (let i = 1; i < route.length; i++) carve(route[i - 1], route[i]);
  carve([32, 34], [24, 32]); carve([24, 32], [16, 29]);
  carve([33, 30], [44, 30]); carve([44, 30], [49, 27]);
  const nearPath = new Uint8Array(MW * MH);
  for (let y = 0; y < MH; y++) for (let x = 0; x < MW; x++) if (at(x, y) === P) for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) { const X = x + dx, Y = y + dy; if (X >= 0 && Y >= 0 && X < MW && Y < MH) nearPath[Y * MW + X] = 1; }
  for (let y = 0; y < MH; y++) for (let x = 0; x < MW; x++) {
    const v = at(x, y);
    if (v !== G && v !== S && v !== M) continue;
    const edge = x < 2 || x >= MW - 2 || y < 2 || y >= MH - 2;
    const wall = y >= GATE.y0 && y < GATE.y1 && x < 40 && (x < GATE.x0 || x >= GATE.x1);
    if (edge || wall) { put(x, y, TR); continue; }
    if (nearPath[y * MW + x]) continue;
    if (inEl(x, y, 33, 38, 11, 7) || inEl(x, y, 32, 52, 9, 4) || inEl(x, y, 32, 8, 13, 7.5)) continue;
    const pr = v === M ? 0.05 : v === S ? 0.2 : 0.17;
    const r = hash(x, y, 1);
    if (r < pr) put(x, y, TR);
    else if (r < pr + (v === S ? 0.05 : 0.012)) put(x, y, R);
  }
}
build();

// ------------------------------------------------------------ drawing helpers
const px = (g, c, x, y, w = 1, h = 1) => { g.fillStyle = c; g.fillRect(x, y, w, h); };
const shade = (hex, f) => {
  const n = parseInt(hex.slice(1), 16);
  const c = [n >> 16, (n >> 8) & 255, n & 255].map((v) => Math.max(0, Math.min(255, Math.round(f < 1 ? v * f : v + (255 - v) * (f - 1)))));
  return '#' + c.map((v) => v.toString(16).padStart(2, '0')).join('');
};
const GROUND = { [G]: ['#3f6b3a', '#4a7a42', '#365e33'], [P]: ['#8a6a44', '#9c7a50', '#765a38'], [S]: ['#e6edf1', '#f6fafc', '#cfdbe3'], [I]: ['#a9d3e6', '#cdeaf6', '#8fc2d8'], [M]: ['#4c7438', '#6a9a44', '#3c5f2d'], [C]: ['#2d2a33', '#38343f', '#24212a'], [K]: ['#17141c', '#241f2b', '#100e14'], [W]: ['#2e5f7a', '#4a86a4', '#244e66'] };
const baseOf = (x, y) => { const v = at(x, y); if (v === TR || v === R) { if (y < 16) return S; if (x >= 2 && inEl(x, y, 12, 28, 9, 8)) return M; return G; } return v; };

const world = document.createElement('canvas');
world.width = MW * T; world.height = MH * T;
function paintWorld() {
  const g = world.getContext('2d');
  for (let y = 0; y < MH; y++) for (let x = 0; x < MW; x++) {
    const b = baseOf(x, y), [c0, c1, c2] = GROUND[b], X = x * T, Y = y * T;
    px(g, c0, X, Y, T, T);
    for (let i = 0; i < 6; i++) { const r = hash(x, y, 10 + i); px(g, r < .5 ? c1 : c2, X + Math.floor(hash(x, y, 20 + i) * 15), Y + Math.floor(hash(x, y, 30 + i) * 15), r < .2 ? 2 : 1, 1); }
    if (b === G && hash(x, y, 4) < .05) { const fc = ['#f2d36b', '#e88aa0', '#f4f0e6'][Math.floor(hash(x, y, 5) * 3)]; px(g, fc, X + 6, Y + 7, 2, 2); px(g, '#2f5a2a', X + 6, Y + 9, 1, 2); }
    if (b === M && hash(x, y, 4) < .06) { px(g, '#e8dcc6', X + 5, Y + 9, 1, 3); px(g, '#c0483a', X + 3, Y + 7, 5, 2); px(g, '#f4ead8', X + 4, Y + 7); }
    if (b === P) { if (hash(x, y, 6) < .3) px(g, '#b39a74', X + Math.floor(hash(x, y, 7) * 13), Y + Math.floor(hash(x, y, 8) * 13), 2, 2); }
    if (b === I) { const r = hash(x, y, 9); if (r < .08) { const lx = X + Math.floor(hash(x, y, 11) * 8), ly = Y + Math.floor(hash(x, y, 14) * 10); px(g, '#e8f7fd', lx, ly, 3, 1); px(g, '#e8f7fd', lx + 3, ly + 1, 2, 1); px(g, '#e8f7fd', lx + 5, ly + 2, 1, 2); } else if (r < .3) px(g, '#c2e4f2', X + Math.floor(hash(x, y, 15) * 12), Y + Math.floor(hash(x, y, 16) * 12), 4, 1); }
    if (b === W) { if (hash(x, y, 12) < .4) px(g, '#7fb3cc', X + 3 + Math.floor(hash(x, y, 13) * 8), Y + 6, 4, 1); }
    if (b === K) { px(g, '#2d2734', X, Y, T, 3); if (at(x, y + 1) === C) { px(g, '#3a3343', X, Y + 12, T, 4); px(g, '#4a4256', X, Y + 12, T, 1); } }
    // soft edge where a path meets grass
    if (b === P) for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { const o = baseOf(x + dx, y + dy); if (o !== P) { g.fillStyle = 'rgba(40,70,35,.35)'; if (dx === 1) g.fillRect(X + 14, Y, 2, T); if (dx === -1) g.fillRect(X, Y, 2, T); if (dy === 1) g.fillRect(X, Y + 14, T, 2); if (dy === -1) g.fillRect(X, Y, T, 2); } }
    if (b === I) for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { if (baseOf(x + dx, y + dy) !== I) { g.fillStyle = '#7fb1c6'; if (dx === 1) g.fillRect(X + 15, Y, 1, T); if (dx === -1) g.fillRect(X, Y, 1, T); if (dy === 1) g.fillRect(X, Y + 15, T, 1); if (dy === -1) g.fillRect(X, Y, T, 1); } }
  }
  // camp at the bottom: the edge of Hearthland
  const cx = CAMP.x, cy = CAMP.y;
  px(g, '#6b6158', cx - 10, cy - 2, 20, 5); px(g, '#857a70', cx - 9, cy - 3, 18, 2); px(g, '#2a1a10', cx - 6, cy - 2, 12, 3);
  for (const [lx, ly] of [[-22, 4], [18, 4]]) { px(g, '#6e4a2c', cx + lx, cy + ly, 14, 4); px(g, '#8a603a', cx + lx, cy + ly, 14, 1); }
  // trailhead signpost
  const sx = 35 * T, sy = 47 * T;
  px(g, '#5a3a22', sx, sy - 14, 2, 16); px(g, '#a07850', sx - 8, sy - 14, 18, 6); px(g, '#7a5634', sx - 8, sy - 9, 18, 1); px(g, '#e8d8b8', sx - 6, sy - 12, 12, 1); px(g, '#a07850', sx + 10, sy - 13, 2, 4);
  // boulders, then trees front to back so canopies overlap
  for (let y = 0; y < MH; y++) for (let x = 0; x < MW; x++) {
    const v = at(x, y), X = x * T + 8, Y = y * T + 14;
    if (v === R) { const snow = y < 16; px(g, 'rgba(0,0,0,.25)', X - 7, Y - 1, 14, 3); px(g, '#6f6a66', X - 6, Y - 9, 12, 9); px(g, '#8c8682', X - 5, Y - 10, 9, 3); px(g, '#55504c', X - 6, Y - 2, 12, 2); if (snow) px(g, '#f4f9fb', X - 5, Y - 11, 9, 2); }
    if (v === TR) tree(g, X, Y, y < 16, hash(x, y, 2), x >= 2 && inEl(x, y, 12, 28, 9, 8));
  }
}
// The same two trees as the hearth map (hlBuildWorld in client/js/hearthland.js): a round leafy one
// and a three-tier pine, both outlined. Ashwood adds birches, mossy greens and snow at Frostfall.
function tree(g, x, y, snow, r, mossy) {
  const X = x - 8, Y = y - 14, ol = '#163a22';
  const pine = snow || r < .45;
  const birch = !pine && r < .7;
  px(g, 'rgba(0,0,0,.22)', X + 1, Y + 13, 14, 3);
  if (pine) {
    px(g, '#4b2f1c', X + 7, Y + 10, 3, 5); px(g, '#6a4429', X + 7, Y + 10, 1, 5);
    const tiers = [[Y - 6, 4, 3], [Y - 2, 6, 4], [Y + 3, 8, 5]];
    const wide = (half, hgt, i) => Math.round(1 + ((half - 1) * i) / (hgt + 1));
    for (const [ty, half, hgt] of tiers) for (let i = 0; i <= hgt + 1; i++) { const hw = wide(half, hgt, i); px(g, ol, X + 8 - hw - 1, ty + i, hw * 2 + 2, 1); }
    for (const [ty, half, hgt] of tiers) for (let i = 0; i <= hgt; i++) {
      const hw = wide(half, hgt, i), yy = ty + i;
      px(g, '#2a5e37', X + 8 - hw, yy, hw * 2, 1); px(g, '#3b7a48', X + 8 - hw, yy, Math.max(1, hw - 1), 1); px(g, '#1f4a2c', X + 8 + hw - 2, yy, 2, 1);
    }
    // Snow caps, a little bluer than the ground, with the outline closed over the top so they read against it.
    if (snow) { px(g, ol, X + 7, Y - 7, 2, 1); for (const [ty, half, hgt] of tiers) {
      for (let i = 0; i <= 1; i++) { const hw = wide(half, hgt, i); px(g, '#c3d8ea', X + 8 - hw, ty + i, hw * 2 - i, 1); }
      px(g, '#c3d8ea', X + 8 - half, ty + hgt, 2, 1); px(g, '#c3d8ea', X + 7 + half - 2, ty + hgt, 2, 1);
    } }
    return;
  }
  if (birch) { px(g, '#e8e2d6', X + 7, Y + 5, 3, 10); px(g, '#2a2520', X + 8, Y + 9, 1, 1); px(g, '#2a2520', X + 7, Y + 12, 1, 1); }
  else { px(g, '#4b2f1c', X + 7, Y + 10, 3, 5); px(g, '#6a4429', X + 7, Y + 10, 1, 5); }
  // light, middle, shade and the glint on top
  const [lit, mid, dim, glint] = birch ? (mossy ? ['#7ba84e', '#5f8a3c', '#466b2e', '#93bd62'] : ['#8fb85a', '#6f9a45', '#527835', '#a6cb70'])
    : mossy ? ['#468044', '#306b32', '#214e27', '#54904f'] : ['#4f9450', '#357a3a', '#265c2e', '#5fa75c'];
  const cx = X + 8, cy = Y + (birch ? 0 : 3);
  for (let dy = -8; dy <= 7; dy++) for (let dx = -8; dx <= 8; dx++) {
    const d = Math.hypot(dx, dy * 1.1);
    if (d > 7.8) continue;
    px(g, d > 6.9 ? ol : dx + dy < -4 ? lit : dx + dy > 5 ? dim : mid, cx + dx, cy + dy);
  }
  px(g, glint, cx - 3, cy - 4, 2, 1); px(g, glint, cx - 1, cy - 5, 2, 1);
}
paintWorld();


const solidAt = (tx, ty) => {
  if (SOLID[at(tx, ty)]) return true;
  if (!gateOpen && tx >= GATE.x0 && tx < GATE.x1 && ty >= GATE.y0 && ty < GATE.y1) return true;
  return false;
};
const blocked = (x, y, r = 4) => solidAt(Math.floor((x - r) / T), Math.floor((y - 3) / T)) || solidAt(Math.floor((x + r) / T), Math.floor((y - 3) / T)) || solidAt(Math.floor((x - r) / T), Math.floor(y / T)) || solidAt(Math.floor((x + r) / T), Math.floor(y / T));
function move(e, dx, dy, r = 4) {
  if (dx && !blocked(e.x + dx, e.y, r)) e.x += dx;
  if (dy && !blocked(e.x, e.y + dy, r)) e.y += dy;
}
const prev = new Int16Array(MW * MH);
function findPath(sx, sy, gx, gy) {
  const s = Math.floor(sy / T) * MW + Math.floor(sx / T), goal = Math.floor(gy / T) * MW + Math.floor(gx / T);
  if (s === goal) return [];
  prev.fill(-1); prev[s] = s;
  const q = [s];
  for (let h = 0; h < q.length && h < 2500; h++) {
    const c = q[h]; if (c === goal) break;
    const cx = c % MW, cy = (c / MW) | 0;
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const nx = cx + dx, ny = cy + dy, n = ny * MW + nx;
      if (nx < 0 || ny < 0 || nx >= MW || ny >= MH || prev[n] !== -1 || solidAt(nx, ny)) continue;
      prev[n] = c; q.push(n);
    }
  }
  if (prev[goal] === -1) return [];
  const out = []; for (let c = goal; c !== s; c = prev[c]) out.push({ x: (c % MW) * T + 8, y: ((c / MW) | 0) * T + 12 });
  return out.reverse();
}

