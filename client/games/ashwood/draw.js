/* Drawing Ashwood: characters, monsters and the scene, in pixel art. */
'use strict';

const SKINS = ['#f6d5b8', '#eec39a', '#d9a274', '#b57a50', '#8d5a3b', '#5e3a26'];
const HAIR = ['#1d1612', '#4a2a16', '#8a4a22', '#c8893b', '#e3c47a', '#b9b3aa', '#c0483a', '#3d5f9e'];
const TOPS = ['#e06a2a', '#c0383a', '#d9a441', '#5c8a4f', '#2f7f86', '#3d5f9e', '#7a4fa0', '#2f2f3a', '#e8e0d0'];
const PANTS = ['#2b2b3a', '#3d4a6b', '#5a4632', '#6b6b6b'];
// The same parts and colours as a look on the hearth's map (client/js/hearthland.js), so you look the same here.
const HAT_COLORS = { beanie: '#c0483a', cap: '#3d5f9e', straw: '#e0c06a', antlers: '#8a6a44', crown: '#e2b03a', frost: '#bfe6f5' };

function sprite(g, look, x, y, t, moving, sil) {
  const r = (c, dx, dy, w = 1, h = 1) => px(g, sil || c, x + dx, y + dy, w, h);
  const step = moving ? Math.floor(t * 8) % 2 : 0;
  const top = TOPS[look.topColor] ?? TOPS[0], topD = shade(top, 0.72), skin = SKINS[look.skin] ?? SKINS[0], hc = HAIR[look.hair] ?? HAIR[0], pants = PANTS[look.pants] ?? PANTS[0], shoe = '#1d1410';
  const lL = step ? 4 : 5, lR = step ? 5 : 4;
  r(pants, -3, -6, 2, lL); r(shoe, -3, -6 + lL, 2, 1); r(pants, 1, -6, 2, lR); r(shoe, 1, -6 + lR, 2, 1);
  r(top, -4, -12, 8, 7); r(top, -5, -11, 1, 4); r(top, 4, -11, 1, 4); r(skin, -5, -7); r(skin, 4, -7);
  if (look.top === 'hoodie') { r(topD, -3, -12, 6, 1); r(topD, -2, -8, 4, 1); r('#f4ead8', -1, -11, 1, 2); r('#f4ead8', 0, -11, 1, 2); }
  if (look.top === 'jacket') { r('#f4ead8', -1, -12, 2, 7); r(topD, -4, -6, 8, 1); }
  if (look.top === 'sweater') { r('#f4ead8', -4, -10, 8, 1); r(topD, -4, -9, 8, 1); r(topD, -4, -6, 8, 1); }
  r(skin, -3, -18, 6, 6); r(shade(skin, 0.9), -3, -13, 6, 1);
  r('#1d1410', -2, -15); r('#1d1410', 1, -15);
  if (!sil) { r('rgba(220,90,90,.35)', -3, -14); r('rgba(220,90,90,.35)', 2, -14); }
  const H = look.hairStyle;
  if (H !== 'bald') { r(hc, -3, -19, 6, 2); r(hc, -4, -18, 1, 3); r(hc, 3, -18, 1, 2); r(shade(hc, 1.25), -2, -19, 2, 1); }
  if (H === 'long') { r(hc, -4, -16, 1, 6); r(hc, 3, -16, 1, 6); }
  if (H === 'bun') r(hc, -1, -21, 3, 2);
  if (H === 'spiky') { r(hc, -3, -20); r(hc, -1, -21, 1, 2); r(hc, 1, -20); r(hc, 2, -21); }
  if (H === 'bald') r(shade(skin, 1.15), -2, -18, 2, 1);
  const hat = look.hat, c = HAT_COLORS[hat];
  if (hat === 'beanie') { r(c, -4, -21, 8, 4); r(shade(c, 0.75), -4, -18, 8, 1); r('#f4ead8', -1, -22, 2, 1); }
  if (hat === 'cap') { r(c, -3, -21, 6, 3); r(shade(c, 0.7), -4, -18, 8, 1); r('#f4ead8', 0, -20); }
  if (hat === 'straw') { r(c, -3, -21, 6, 3); r('#8a3b22', -3, -19, 6, 1); r(c, -6, -18, 12, 1); r(shade(c, 0.8), -6, -17, 12, 1); }
  if (hat === 'antlers') { r(c, -4, -22, 1, 3); r(c, -6, -23, 2, 1); r(c, -5, -24); r(c, 3, -22, 1, 3); r(c, 4, -23, 2, 1); r(c, 4, -24); }
  if (hat === 'crown') { r(c, -3, -21, 6, 2); r(c, -3, -22); r(c, -1, -23, 2, 2); r(c, 2, -22); r('#d0343c', 0, -21); }
  if (hat === 'frost') { r(c, -4, -22, 1, 3); r(c, -6, -23, 2, 1); r(c, -5, -25); r(c, 3, -22, 1, 3); r(c, 4, -23, 2, 1); r(c, 4, -25); r('#e8fbff', -3, -20, 6, 1); }
}
function weaponArt(g, p, x, y) {
  const w = p.weapon, f = p.face.x < -0.2 ? -1 : 1, hx = x + f * 6, hy = y - 8;
  if (w === 'staff') { px(g, '#6e4a2c', hx, hy - 10, 1, 14); px(g, '#ff9a3c', hx - 1, hy - 13, 3, 3); px(g, '#ffe28a', hx, hy - 12); }
  else if (w === 'spear') { px(g, '#8a6a44', hx, hy - 11, 1, 15); px(g, '#e8e0d0', hx - 1, hy - 14, 3, 3); px(g, '#e8e0d0', hx, hy - 15); }
  else { const c = w === 'hushbreaker' ? '#bfe6f5' : w === 'frostaxe' ? '#9fb6c8' : '#cfc6b8'; px(g, '#6e4a2c', hx, hy - 6, 1, 9); px(g, c, hx + (f > 0 ? 1 : -3), hy - 7, 3, 4); if (w === 'hushbreaker') px(g, '#ffffff', hx + (f > 0 ? 2 : -2), hy - 6); }
}
function person(g, p, t) {
  const x = Math.round(p.x), y = Math.round(p.y);
  if (p.downed) {
    px(g, 'rgba(0,0,0,.25)', x - 8, y - 2, 16, 4);
    const lk = p.look; px(g, '#1a120d', x - 9, y - 6, 18, 7);
    px(g, TOPS[lk.topColor], x - 4, y - 5, 8, 5); px(g, SKINS[lk.skin], x + 4, y - 5, 4, 5); px(g, HAIR[lk.hair], x + 7, y - 5, 2, 5); px(g, PANTS[lk.pants], x - 8, y - 4, 4, 3);
    return;
  }
  px(g, 'rgba(0,0,0,.25)', x - 5, y - 1, 10, 2);
  const hurt = p.hurt > 0 && Math.floor(t * 30) % 2;
  if (p.dodge > 0) g.globalAlpha = 0.6;
  for (const [dx, dy] of [[-1, 0], [1, 0], [0, -1], [0, 1]]) sprite(g, p.look, x + dx, y + dy, t, p.moving, hurt ? '#ffffff' : '#1a120d');
  sprite(g, p.look, x, y, t, p.moving);
  weaponArt(g, p, x, y);
  g.globalAlpha = 1;
  if (p.frozen > 0) { g.fillStyle = 'rgba(170,220,245,.55)'; g.fillRect(x - 8, y - 24, 16, 25); px(g, 'rgba(255,255,255,.7)', x - 7, y - 23, 2, 20); px(g, '#e8fbff', x - 8, y - 24, 16, 1); }
}


const cv = document.getElementById('cv'), ctx = cv.getContext('2d');
const dark = document.createElement('canvas'), dctx = dark.getContext('2d');
let k = 3;
function fit() {
  const r = frame.getBoundingClientRect(), dpr = Math.min(2, devicePixelRatio || 1);
  // Hidden (the fire view or the map opened over the game): keep the last size rather than divide by zero.
  if (!r.width || !r.height) return;
  VW = r.width < 600 ? 216 : 384; VH = Math.round(VW * r.height / r.width);
  k = Math.max(2, Math.ceil(r.width * dpr / VW));
  cv.width = VW * k; cv.height = VH * k; dark.width = VW; dark.height = VH;
}

function drawFoe(g, e, t) {
  const x = Math.round(e.x), y = Math.round(e.y), fl = e.hurt > 0 && e.k !== 'warden', c = (col) => fl ? '#ffffff' : col;
  px(g, 'rgba(0,0,0,.25)', x - e.d.r, y - 1, e.d.r * 2, 3);
  if (e.k === 'briar') {
    const b = Math.floor(t * 6) % 2, wob = e.wind > 0 ? -2 : 0;
    px(g, c('#3d2a18'), x - 4, y - 2, 2, 2 + b); px(g, c('#3d2a18'), x + 2, y - 2, 2, 3 - b);
    px(g, c('#2f5a24'), x - 5, y - 11 + wob, 10, 9); px(g, c('#447a2e'), x - 4, y - 12 + wob, 7, 3);
    for (const [dx, dy] of [[-7, -8], [6, -9], [-3, -14], [3, -15], [-6, -4], [6, -4]]) px(g, c('#d8c79a'), x + dx, y + dy + wob, 1, 1);
    px(g, c('#e2413a'), x - 3, y - 8 + wob, 2, 2); px(g, c('#e2413a'), x + 1, y - 8 + wob, 2, 2);
    px(g, c('#6a3a8a'), x - 1, y - 15 + wob, 2, 2);
  } else if (e.k === 'moth') {
    const fy = y - 14 + Math.sin(t * 6) * 2, w = Math.floor(t * 14) % 2;
    px(g, 'rgba(0,0,0,.2)', x - 3, y - 1, 6, 2);
    px(g, c(w ? '#8a7aa8' : '#6a5a88'), x - 8, Math.round(fy) - (w ? 4 : 2), 6, w ? 5 : 3); px(g, c(w ? '#8a7aa8' : '#6a5a88'), x + 2, Math.round(fy) - (w ? 4 : 2), 6, w ? 5 : 3);
    px(g, c('#d8cff0'), x - 2, Math.round(fy) - 3, 4, 6); px(g, c('#fff7c8'), x - 1, Math.round(fy) - 2, 1, 1); px(g, c('#fff7c8'), x + 1, Math.round(fy) - 2, 1, 1);
    px(g, '#bfb0e0', x - 3, Math.round(fy) - 5, 1, 2); px(g, '#bfb0e0', x + 2, Math.round(fy) - 5, 1, 2);
  } else if (e.k === 'wisp') {
    const fy = Math.round(y - 10 + Math.sin(t * 8) * 2);
    px(g, 'rgba(160,220,245,.35)', x - 5, fy - 5, 10, 10); px(g, c('#bfe6f5'), x - 3, fy - 4, 6, 7); px(g, '#ffffff', x - 1, fy - 2, 2, 2); px(g, '#7fc4e0', x - 2, fy + 3, 4, 3);
  } else if (e.k === 'mossback') {
    const st = e.wind > 0 || tells.some((tt) => tt.owner === e) ? -2 : 0;
    px(g, c('#4a3a2a'), x - 12, y - 4, 5, 4); px(g, c('#4a3a2a'), x + 7, y - 4, 5, 4);
    px(g, c('#6f6a60'), x - 13, y - 16 + st, 26, 13); px(g, c('#8a847a'), x - 11, y - 17 + st, 20, 3);
    px(g, c('#4e7a34'), x - 12, y - 19 + st, 22, 5); px(g, c('#6a9a44'), x - 9, y - 21 + st, 14, 3);
    px(g, c('#86b85a'), x - 6, y - 23 + st, 3, 3); px(g, c('#86b85a'), x + 3, y - 22 + st, 2, 2);
    px(g, c('#5a5248'), x + 9, y - 11 + st, 7, 7); px(g, '#ffb030', x + 12, y - 9 + st, 2, 2);
    px(g, c('#3d362e'), x - 13, y - 5 + st, 26, 2);
  } else if (e.k === 'warden') {
    if (e.hp <= 0) return;
    if (e.hurt > 0) { g.fillStyle = 'rgba(255,255,255,.35)'; g.fillRect(x - 17, y - 58, 34, 58); }
    const bob = Math.round(Math.sin(t * 1.5) * 1.5), y2 = y + bob;
    px(g, 'rgba(0,0,0,.3)', x - 16, y - 2, 32, 5);
    px(g, c('#2f3a44'), x - 11, y2 - 30, 22, 30); px(g, c('#3e4c58'), x - 9, y2 - 32, 18, 28); px(g, c('#56687a'), x - 6, y2 - 32, 4, 26);
    for (let i = 0; i < 5; i++) px(g, c('#cfeaf5'), x - 10 + i * 5, y2 - 2 - (i % 2) * 2, 2, 3);
    px(g, c('#1d242b'), x - 6, y2 - 42, 12, 12); px(g, c('#2a343e'), x - 5, y2 - 43, 10, 3);
    px(g, '#9fe6ff', x - 4, y2 - 37, 2, 2); px(g, '#9fe6ff', x + 2, y2 - 37, 2, 2);
    const ant = c('#6a5a4a'), ice = c('#dff6ff');
    px(g, ant, x - 8, y2 - 50, 2, 9); px(g, ant, x - 13, y2 - 52, 5, 2); px(g, ant, x - 12, y2 - 57, 2, 5); px(g, ant, x - 16, y2 - 48, 4, 2);
    px(g, ant, x + 6, y2 - 50, 2, 9); px(g, ant, x + 8, y2 - 52, 5, 2); px(g, ant, x + 10, y2 - 57, 2, 5); px(g, ant, x + 12, y2 - 48, 4, 2);
    px(g, ice, x - 13, y2 - 50, 1, 3); px(g, ice, x + 12, y2 - 50, 1, 3); px(g, ice, x - 16, y2 - 46, 1, 2); px(g, ice, x + 15, y2 - 46, 1, 2);
    px(g, c('#3e4c58'), x - 16, y2 - 26, 5, 14); px(g, c('#3e4c58'), x + 11, y2 - 26, 5, 14); px(g, ice, x - 16, y2 - 12, 5, 2); px(g, ice, x + 11, y2 - 12, 5, 2);
  }
  if (!e.d.boss && e.hp < e.max) { px(g, '#1a120d', x - 7, y - (e.k === 'moth' ? 27 : 20), 14, 3); px(g, '#e0533a', x - 6, y - (e.k === 'moth' ? 26 : 19), Math.max(0, 12 * e.hp / e.max), 1); }
  if (e.k === 'mossback' && e.aggro) { px(g, '#1a120d', x - 13, y - 28, 26, 3); px(g, '#e0533a', x - 12, y - 27, Math.max(0, 24 * e.hp / e.max), 1); }
}
function drawWaystone(g, w, t) {
  const x = Math.round(w.x), y = Math.round(w.y);
  px(g, 'rgba(0,0,0,.3)', x - 8, y - 1, 16, 3);
  px(g, '#5a5650', x - 6, y - 20, 12, 20); px(g, '#77726a', x - 5, y - 22, 10, 4); px(g, '#4a4640', x + 3, y - 18, 3, 18);
  px(g, w.lit ? '#ffb15a' : '#3a3632', x - 1, y - 16, 2, 8); px(g, w.lit ? '#ffb15a' : '#3a3632', x - 3, y - 13, 6, 2);
  if (w.lit) { flames(g, x, y - 22, t, .6); g.fillStyle = 'rgba(255,150,70,.08)'; g.beginPath(); g.arc(x, y - 10, 30, 0, 6.28); g.fill(); }
  else { px(g, '#2a2622', x - 4, y - 23, 8, 2); }
  if (channel && channel.w === w) {
    g.strokeStyle = 'rgba(255,177,90,.85)'; g.lineWidth = 2; g.beginPath(); g.arc(x, y - 10, 18, -1.57, -1.57 + channel.p * 6.283); g.stroke();
    g.strokeStyle = 'rgba(255,177,90,.25)'; g.lineWidth = 1; g.beginPath(); g.ellipse(x, y + 4, 46, 30, 0, 0, 6.283); g.stroke();
  }
}
function flames(g, cx, cy, t, s) {
  const cols = ['#d63a1a', '#ff8a2a', '#ffc94a', '#fff1b0'];
  for (let i = 0; i < 5; i++) {
    const fx = cx - 5 * s + i * 2.5 * s, hgt = (4 + 6 * Math.sin(Math.PI * (i + .5) / 5) + 2 * Math.sin(t * 9 + i * 1.7)) * s;
    for (let c = 0; c < 4; c++) { const hh = Math.max(1, Math.round(hgt * (1 - c * .25))); px(g, cols[c], Math.round(fx + c * .3), Math.round(cy - hh), Math.max(1, Math.round(2 * s)), hh); }
  }
}
function draw(t) {
  const g = ctx;
  g.imageSmoothingEnabled = false;
  const cx = Math.round(cam.x + (shake ? (Math.random() - .5) * shake : 0)), cy = Math.round(cam.y + (shake ? (Math.random() - .5) * shake : 0));
  g.setTransform(k, 0, 0, k, 0, 0);
  g.drawImage(world, cx, cy, VW, VH, 0, 0, VW, VH);
  g.translate(-cx, -cy);
  // camp fire, always burning
  flames(g, CAMP.x, CAMP.y, t, 1);
  // brambles
  if (!gateOpen || gateBurn > 0) {
    if (gateBurn > 0) g.globalAlpha = gateBurn / 2;
    for (let x = GATE.x0; x < GATE.x1; x++) for (let y = GATE.y0; y < GATE.y1; y++) { const X = x * T, Y = y * T; px(g, '#1e2a30', X, Y, T, T); for (let i = 0; i < 5; i++) { const r = hash(x, y, 40 + i); px(g, '#3e5866', X + Math.floor(r * 13), Y + Math.floor(hash(x, y, 50 + i) * 12), 3, 1); px(g, '#cfeaf5', X + Math.floor(r * 15), Y + Math.floor(hash(x, y, 60 + i) * 15)); } }
    g.globalAlpha = 1;
    if (gateBurn > 0) for (let i = 0; i < 3; i++) parts.push({ x: (GATE.x0 + Math.random() * (GATE.x1 - GATE.x0)) * T, y: (GATE.y0 + Math.random() * 3) * T, vx: 0, vy: -30, t: .5, c: '#ff8a2a' });
  }
  // chest
  { const x = CHEST.x, y = CHEST.y; px(g, 'rgba(0,0,0,.3)', x - 8, y - 1, 16, 3); px(g, '#6e4a2c', x - 7, y - 9, 14, 9); px(g, '#8a603a', x - 7, y - 9, 14, 2); px(g, '#d9a441', x - 1, y - 7, 2, 3); if (CHEST.open) { px(g, '#4a2f1c', x - 7, y - 13, 14, 4); px(g, '#ffcf6a', x - 5, y - 9, 10, 1); } else px(g, '#5a3a22', x - 7, y - 11, 14, 3); }
  for (const kd of kindles) { px(g, 'rgba(255,170,80,.12)', kd.x - 40, kd.y - 2, 80, 4); g.fillStyle = 'rgba(255,170,80,.1)'; g.beginPath(); g.ellipse(kd.x, kd.y, 40, 26, 0, 0, 6.283); g.fill(); px(g, '#4a2f1c', kd.x - 5, kd.y - 1, 10, 2); flames(g, kd.x, kd.y - 1, t, .55); }
  for (const tl of tells) {
    const f = 1 - tl.t / tl.max;
    g.fillStyle = tl.kind === 'stomp' ? `rgba(200,120,40,${.15 + f * .3})` : `rgba(120,200,240,${.15 + f * .35})`;
    g.beginPath(); g.ellipse(tl.x, tl.y, tl.r, tl.r * .65, 0, 0, 6.283); g.fill();
    g.strokeStyle = tl.kind === 'stomp' ? '#ffb15a' : '#e8fbff'; g.lineWidth = 1; g.beginPath(); g.ellipse(tl.x, tl.y, tl.r * f, tl.r * .65 * f, 0, 0, 6.283); g.stroke();
  }
  for (const d of drops) { const by = Math.round(Math.sin(d.t * 4) * 1.5), c = RAR[ITEMS[d.k].rar][1]; px(g, 'rgba(0,0,0,.3)', d.x - 4, d.y - 1, 8, 2); g.fillStyle = c + '44'; g.fillRect(d.x - 5, d.y - 12 + by, 10, 10); px(g, '#1a120d', d.x - 3, d.y - 10 + by, 6, 6); px(g, c, d.x - 2, d.y - 9 + by, 4, 4); px(g, c, d.x, d.y - 26, 1, 12); }
  // characters and monsters, back to front
  const things = [...players.map((p) => ({ y: p.y, f: () => person(g, p, t) })), ...foes.filter((e) => e.hp > 0).map((e) => ({ y: e.y, f: () => drawFoe(g, e, t) })), ...WAY.map((w) => ({ y: w.y, f: () => drawWaystone(g, w, t) }))];
  things.sort((a, b) => a.y - b.y).forEach((x) => x.f());
  for (const p of players) if (p.swing > 0) { g.strokeStyle = 'rgba(255,248,230,.85)'; g.lineWidth = 2; g.beginPath(); g.arc(p.x, p.y - 8, ITEMS[p.weapon].reach * .8, p.swingA - .9, p.swingA + .9); g.stroke(); }
  for (const p of players) if ((p.downed && p.revive > 0) || (p.frozen > 0 && p.thaw > 0)) { const f = p.downed ? p.revive / 2.2 : p.thaw / 1.4; g.strokeStyle = '#8fdc78'; g.lineWidth = 2; g.beginPath(); g.arc(p.x, p.y - 14, 9, -1.57, -1.57 + f * 6.283); g.stroke(); }
  for (const s of shots) { if (s.kind === 'ember') { px(g, '#ff8a2a', s.x - 2, s.y - 2, 4, 4); px(g, '#fff1b0', s.x - 1, s.y - 1, 2, 2); } else if (s.kind === 'dust') { px(g, 'rgba(200,180,240,.8)', s.x - 2, s.y - 2, 4, 4); } else { px(g, '#dff6ff', s.x - 1, s.y - 3, 2, 6); px(g, '#ffffff', s.x - 1, s.y - 3, 1, 2); } }
  if (!Peiskos.lowPower) for (const p of parts) { g.globalAlpha = Math.min(1, p.t * 2); px(g, p.c, Math.round(p.x), Math.round(p.y), 2, 2); }
  g.globalAlpha = 1;
  // cave darkness, with light around people and fires
  const me = you();
  if (cx + VW > 40 * T && cy < 36 * T && cy + VH > 13 * T) {
    dctx.globalCompositeOperation = 'source-over'; dctx.clearRect(0, 0, VW, VH);
    dctx.fillStyle = 'rgba(6,5,12,.94)';
    dctx.beginPath(); dctx.rect(40 * T - cx, 13 * T - cy, 24 * T, 23 * T); dctx.fill();
    dctx.globalCompositeOperation = 'destination-out';
    const light = (x, y, r) => { const gr = dctx.createRadialGradient(x - cx, y - cy, r * .3, x - cx, y - cy, r); gr.addColorStop(0, 'rgba(0,0,0,1)'); gr.addColorStop(1, 'rgba(0,0,0,0)'); dctx.fillStyle = gr; dctx.beginPath(); dctx.arc(x - cx, y - cy, r, 0, 6.283); dctx.fill(); };
    for (const p of players) light(p.x, p.y - 8, quest.lantern ? (p === me ? 78 : 46) : 20);
    for (const w of WAY) if (w.lit) light(w.x, w.y - 10, 90);
    for (const s of shots) if (s.kind === 'ember') light(s.x, s.y, 24);
    for (const e of foes) if (e.hp > 0 && e.k === 'moth') light(e.x, e.y - 14, 10);
    g.setTransform(k, 0, 0, k, 0, 0); g.drawImage(dark, 0, 0); g.translate(-cx, -cy);
  }
  // snow falling at Frostfall
  if (cy < 18 * T && !Peiskos.lowPower) { for (let i = 0; i < 60; i++) { const sx = (hash(i, 1, 3) * VW + t * 8 + Math.sin(t + i) * 6) % VW, sy = (hash(i, 2, 3) * VH + t * (14 + hash(i, 3, 3) * 10)) % VH; if (cy + sy < 18 * T && (cx + sx < 40 * T || cy + sy < 13 * T)) px(g, 'rgba(255,255,255,.8)', cx + sx, cy + sy, 1, 1); } }
  // dusk
  g.setTransform(k, 0, 0, k, 0, 0);
  const vg = g.createRadialGradient(VW / 2, VH / 2, VH * .4, VW / 2, VH / 2, VW * .7); vg.addColorStop(0, 'rgba(20,10,30,0)'); vg.addColorStop(1, 'rgba(20,10,30,.45)'); g.fillStyle = vg; g.fillRect(0, 0, VW, VH);
  // words, drawn at full resolution so they stay sharp
  g.setTransform(1, 0, 0, 1, 0, 0);
  g.textAlign = 'center'; g.textBaseline = 'bottom';
  const fs = Math.round(Math.max(k * 4.2, 11 * cv.width / cv.getBoundingClientRect().width));
  for (const p of players) {
    if (p === me) continue;
    const X = (p.x - cx) * k, Y = (p.y - cy - 26) * k;
    g.font = `800 ${fs}px "Nunito Sans", sans-serif`; g.lineWidth = Math.max(2, k); g.strokeStyle = 'rgba(15,10,6,.85)'; g.strokeText(p.name, X, Y); g.fillStyle = p.downed ? '#ff9a8a' : '#fff3e2'; g.fillText(p.name, X, Y);
    if (p.sayT > 0) {
      g.font = `700 ${fs}px "Nunito Sans", sans-serif`;
      const w = g.measureText(p.say).width + fs, bx = X - w / 2, by = Y - fs * 2.6;
      g.fillStyle = 'rgba(255,248,236,.95)'; g.beginPath(); g.roundRect(bx, by, w, fs * 1.6, fs * .5); g.fill();
      g.beginPath(); g.moveTo(X - fs * .3, by + fs * 1.6); g.lineTo(X, by + fs * 2.1); g.lineTo(X + fs * .3, by + fs * 1.6); g.fill();
      g.fillStyle = '#2a1d14'; g.textBaseline = 'middle'; g.fillText(p.say, X, by + fs * .82); g.textBaseline = 'bottom';
    }
  }
  for (const f of floats) { g.globalAlpha = Math.min(1, f.t * 2); g.font = `800 ${Math.round(fs * 1.1)}px "Nunito Sans", sans-serif`; g.lineWidth = Math.max(2, k); g.strokeStyle = 'rgba(15,10,6,.9)'; const X = (f.x - cx) * k, Y = (f.y - cy) * k; g.strokeText(f.text, X, Y); g.fillStyle = f.c; g.fillText(f.text, X, Y); }
  g.globalAlpha = 1;
  // joystick
  if (stick) { g.strokeStyle = 'rgba(255,240,220,.5)'; g.lineWidth = 3; const r = cv.getBoundingClientRect(), sx = cv.width / r.width; g.beginPath(); g.arc((stick.x - r.left) * sx, (stick.y - r.top) * sx, 40 * sx, 0, 6.283); g.stroke(); g.fillStyle = 'rgba(255,240,220,.4)'; g.beginPath(); g.arc((stick.x - r.left + Math.max(-40, Math.min(40, stick.dx))) * sx, (stick.y - r.top + Math.max(-40, Math.min(40, stick.dy))) * sx, 18 * sx, 0, 6.283); g.fill(); }
  shake = Math.max(0, shake - .3);
}

