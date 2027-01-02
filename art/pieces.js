// The things round the fire, each painted on its own with nothing behind it.
const pieceSvg = (w, h, vb, inner, d = '') => `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="${vb}"><defs>${d}</defs>${inner}</svg>`;
async function piece({ w, h, vb, svg, sizes = [8, 4.6, 3], S = 2, ang = 0, len = 4, follow = .95, vary = 15, thr = 7, cover = 1.8, keep = .5, seed = 4242, lit = .5, snow = false, crisp = 0 }) {
  // sizes are the brush in the piece's own units
  const K = painter({ W: w, H: h, g: h * .8, ry: 0, F: 676, L: 1, S, seed }), { c, R, N } = K, [vx, vy] = vb.split(' ').map(Number);
  if (!snow) svg = svg.replace(/<g class="fire-snow"[^]*?<\/g>|<path class="seat-snow"[^>]*>/g, ''); // snow only on the winter ones
  // its shadow on the ground is patted on first, soft at the edge
  svg = svg.replace(/<ellipse cx="65" cy="54" rx="([\d.]+)" ry="7" fill="#000" opacity="[\d.]+"\/>/, (_, rx) => { for (let i = 0; i < 46; i++) { const q = N(), l = rx * (.2 + R() * .2); K.stroke([[65 - vx + q * rx * .8 - l, 54 - vy + N() * 5], [65 - vx + q * rx * .8, 55 - vy + N() * 5], [65 - vx + q * rx * .8 + l, 54 - vy + N() * 5]], 4 + R() * 3, [16, 14, 18], { a: .2 * (1.15 - Math.abs(q)), vary: 4, dry: .5 }); } return ''; });
  const art = pieceSvg(w, h, vb, svg), shadow = document.createElement('canvas'); shadow.width = c.canvas.width; shadow.height = c.canvas.height; shadow.getContext('2d').drawImage(c.canvas, 0, 0); c.clearRect(0, 0, w, h);
  await K.lay(art, sizes, { ang: () => ang, follow, len, vary, thr, cover, curve: 0, tint: K.warm(11) });
  // the drawing's own detail comes back through the paint
  const im = new Image(); im.src = 'data:image/svg+xml,' + encodeURIComponent(art); await im.decode();
  c.save(); c.globalCompositeOperation = 'source-atop'; c.globalAlpha = keep; c.drawImage(im, 0, 0, w, h); c.restore();
  await K.lay(art, [1.9], { ang: () => ang, follow: 1, len: 3.2, vary: 12, thr: 22, cover: .3, curve: 0, under: false });
  if (crisp) { c.save(); c.globalCompositeOperation = 'source-atop'; c.globalAlpha = crisp; c.drawImage(im, 0, 0, w, h); c.restore(); } // small pictures need their spots and letters sharp
  // trimmed to its outline, with a little of the brush left showing past it
  const mk = document.createElement('canvas'); mk.width = c.canvas.width; mk.height = c.canvas.height; const x = mk.getContext('2d'); x.filter = `blur(${.7 * S}px)`; for (let i = 0; i < 3; i++) x.drawImage(im, 0, 0, mk.width, mk.height);
  c.save(); c.setTransform(1, 0, 0, 1, 0, 0); c.globalCompositeOperation = 'destination-in'; c.drawImage(mk, 0, 0); c.restore();
  if (lit) { c.save(); c.globalCompositeOperation = 'source-atop'; const g = c.createLinearGradient(0, h * .52, 0, h); g.addColorStop(0, `rgba(255,214,150,${.26 * lit})`); g.addColorStop(.45, 'rgba(255,190,120,0)'); g.addColorStop(1, `rgba(30,16,30,${.7 * lit})`); c.fillStyle = g; c.fillRect(0, 0, w, h); c.restore(); }
  K.finish(); c.save(); c.setTransform(1, 0, 0, 1, 0, 0); c.globalCompositeOperation = 'destination-over'; c.drawImage(shadow, 0, 0); c.restore();
  return c.canvas;
}
// one moment of the flame, 0..1 round its loop
async function flame(t, S, cols) {
  const W = 200, H = 250, K = painter({ W, H, g: 200, ry: 0, F: 676, L: 1, S, seed: 99 }), { stroke, R, N } = K, TAU = 6.2832, by = 222, cx = 100;
  K.setBend(([x, y]) => { const h = Math.max(0, (by - y) / 200); return [x + (Math.sin(TAU * t - h * 4.2) * 15 + Math.sin(TAU * 2 * t - h * 7 + 1) * 6) * h * h * 1.3, by - (by - y) * (1 + .05 * Math.sin(TAU * t + 2) + .035 * Math.sin(TAU * 2 * t))]; });
  const F1 = 'M100 14c4 30 14 48 22 64 3-10 3-20 0-30 20 18 32 46 32 84 0 38-24 66-54 66s-54-28-54-64c0-30 16-50 30-66 2 14 7 24 14 30-4-34 0-62 10-84Z', F2 = 'M104 102c10 16 26 30 26 58 0 22-13 36-30 36s-30-14-30-34c0-16 8-26 16-34 1 8 4 13 8 16-2-16 2-30 10-42Z';
  const art = pieceSvg(W, H, '0 0 200 250', `<g transform="translate(0 24)"><path d="${F1}" fill="url(#o)"/><path d="${F2}" fill="url(#i)"/></g>`, `<linearGradient id="o" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${cols[0]}"/><stop offset=".45" stop-color="${cols[1]}"/><stop offset="1" stop-color="${cols[2]}"/></linearGradient><radialGradient id="i" cx=".5" cy=".85" r=".75"><stop offset="0" stop-color="${cols[4]}"/><stop offset=".5" stop-color="${cols[3]}"/><stop offset="1" stop-color="${cols[2]}"/></radialGradient>`);
  await K.lay(art, [15, 9, 5], { ang: (x) => -Math.PI / 2 - (x - cx) * .009, follow: .7, len: 3.2, vary: 16, thr: 6, cover: 2.6, curve: .1, under: false });
  // licks that climb through it and go out at the top
  const hx = cols.map(K.hex); for (const [n, w, h, q, sz, a] of [[20, 46, 150, 0, 12, .75], [18, 34, 125, 1, 12, .8], [16, 22, 92, 3, 11, .85], [12, 13, 62, 4, 11, .92]]) for (let i = 0; i < n; i++) { const u = N(), p = R(), l = h * (.3 + R() * .25), k = (t * (R() < .5 ? 1 : 2) + p) % 1, y = by - 10 - k * h * (1 - Math.abs(u) * .45), x = cx + u * w * (1 - k * .55), f = Math.min(1, k * 6) * Math.pow(1 - k, .6); stroke([[x, y], [x + u * 6, y - l * .35], [x + u * 2 + 2, y - l * .7], [x - u * 8, y - l]], sz * (1 - k * .55), hx[q], { a: a * f, vary: 14, dry: .5 }); }
  return K.finish();
}
async function flameSheet(n, S, cols) { const c = document.createElement('canvas'); c.width = 200 * S * n; c.height = 250 * S; const x = c.getContext('2d'); for (let i = 0; i < n; i++) x.drawImage(await flame(i / n, S, cols), i * 200 * S, 0); return c; }

// firelight on the ground: a soft glow with short level dabs over it, thinning out away from the fire
function firelight(S) {
  const W = 640, H = 300, K = painter({ W, H, g: H / 2, ry: 0, F: 676, L: 1, S, seed: 321 }), { stroke, R } = K;
  const { c } = K; c.save(); c.translate(W / 2, H / 2); c.scale(1, H / W);
  const g = c.createRadialGradient(0, 0, 0, 0, 0, W * .48); for (const [at, a] of [[0, .5], [.35, .34], [.7, .1], [1, 0]]) g.addColorStop(at, `rgba(232,136,58,${a})`);
  c.fillStyle = g; c.fillRect(-W / 2, -W / 2, W, W); c.restore();
  for (let i = 0; i < 760; i++) { const a = R() * 6.283, r = Math.pow(R(), .75) * .95, x = W / 2 + Math.cos(a) * r * W * .46, y = H / 2 + Math.sin(a) * r * H * .43, l = 10 + R() * 24, tilt = (R() - .5) * .3; stroke([[x - l, y - tilt * l], [x, y], [x + l, y + tilt * l]], 3 + R() * 7, R() < .6 ? [214, 118, 48] : [240, 166, 74], { a: .17 * (1 - r), vary: 14, dry: .6 }); }
  return K.c.canvas;
}
// snow lying round the fire, brushed on and ragged at the edge
function snowfield(S) {
  const W = 640, H = 300, K = painter({ W, H, g: H / 2, ry: 0, F: 676, L: 1, S, seed: 654 }), { stroke, R, N } = K;
  for (const [n, k, cols, a, w] of [[420, 1, [[196, 210, 232], [212, 224, 240]], .8, 15], [520, .9, [[232, 238, 248], [246, 248, 252], [222, 230, 244]], .85, 12], [160, .8, [[255, 255, 255], [255, 250, 242]], .7, 8]]) for (let i = 0; i < n; i++) { const b = R() * 6.283, r = Math.sqrt(R()) * k * (.9 + N() * .08), x = W / 2 + Math.cos(b) * r * W * .44, y = H / 2 + Math.sin(b) * r * H * .42, l = 16 + R() * 26; stroke([[x - l, y + N() * 2], [x, y + N() * 3], [x + l, y + N() * 2]], w * (.6 + R() * .7), cols[Math.floor(R() * cols.length)], { a, vary: 5, dry: .5 }); }
  return K.finish();
}
// a full moon; the app covers the part that's dark tonight
function moon(S) {
  const K = painter({ W: 60, H: 60, g: 48, ry: 0, F: 676, L: 1, S, seed: 5 }), { stroke, R, N, c } = K;
  c.save(); c.beginPath(); c.arc(30, 30, 25, 0, 7); c.clip(); c.fillStyle = '#efe2bd'; c.fillRect(0, 0, 60, 60);
  for (let i = 0; i < 90; i++) { const a = R() * 6.283, d = Math.sqrt(R()) * 25, p = []; for (let j = 0; j < 4; j++) p.push([30 + Math.cos(a + j * .3) * d, 30 + Math.sin(a + j * .3) * d]); stroke(p, 6, [250, 238, 206], { vary: 12, a: .7 }); }
  for (const [x, y, r] of [[21, 23, 7], [36, 38, 8], [39, 20, 4], [27, 42, 3.5], [17, 35, 4]]) for (let i = 0; i < 9; i++) { const a = R() * 6.283; stroke([[x + N() * r * .7, y + N() * r * .6], [x + N() * r * .7 + Math.cos(a) * r * .5, y + N() * r * .6]], r * .5, [214, 201, 167], { vary: 7, a: .3 }); }
  c.restore(); return K.finish();
}
// moonlight on water: broken level strokes, wider towards us
function moonlight(S) {
  const W = 90, H = 120, K = painter({ W, H, g: 96, ry: 0, F: 676, L: 1, S, seed: 8 }), { stroke, R, N } = K;
  for (let i = 0; i < 70; i++) { const t = i / 70, y = 2 + t * (H - 6), w = (4 + t * 19) * (.3 + R()), x = W / 2 + N() * (3 + t * 22); if (R() < .2) continue; stroke([[x - w / 2, y], [x + w / 2, y + N()]], 1.2 + t * 1.8, [246, 232, 198], { a: .85 * Math.min(1, (1 - t) * 3), vary: 8 }); }
  return K.finish();
}
// the login picture: the fjord with a fire burning by the water
async function login(shape, L, S) {
  const K = painter({ ...shape, L, S }), { c, stroke, R, X, U, T, W } = K, cv = await sceneFjord(K), fx = X(.5), fy = shape.g;
  const glow = 676 * U; c.save(); c.beginPath(); c.rect(0, T + 8 * U, W, shape.H); c.clip(); c.globalAlpha = L ? .4 : 1; c.drawImage(firelight(1.5), fx - glow / 2, fy - glow * .235, glow, glow * .47); c.restore();
  const w = shape.fire, put = (im, x, y, ww, hh) => c.drawImage(im, fx + x * w, fy + y * w, ww * w, hh * w), pit = (z) => piece({ w: 240, h: 110, vb: '-20 -15 240 110', svg: FIRE_ART.pit(200, 68)[z], S: 2, ang: .15, len: 2.6, lit: .3 });
  put(await pit('back'), -.6, -.245, 1.2, .55);
  put(await piece({ w: 200, h: 90, vb: '0 140 200 90', svg: FIRE_ART.LOGS.crossed().back, S: 2.4, lit: 0 }), -.39, -.32, .78, .351);
  put(await flame(.12, 2, FLAME), -.36, -.79, .72, .9);
  put(await pit('front'), -.6, -.245, 1.2, .55);
  for (let i = 0; i < 26; i++) { const a = -Math.PI / 2 + (R() - .5) * 1.1, r = w * (.75 + R() * .7), x = fx + Math.cos(a) * r * .6, y = fy + Math.sin(a) * r; stroke([[x, y], [x + 1, y - 3 * U]], (1.2 + R() * 1.4) * U, R() < .5 ? [255, 190, 90] : [238, 110, 40], { a: .9, vary: 10 }); }
  if (!L) { const mx = X(shape.W < 500 ? .74 : .4), my = T * .14; // clear of the name on phones
    c.drawImage(moonlight(2), mx - 30 * U, T - shape.H * .085 + 2, 60 * U, shape.H * .1); c.drawImage(moon(2), mx - 17 * U, my - 17 * U, 34 * U, 34 * U); }
  return cv;
}
// the view above a hearth's rooms, and the longer one where a room begins
const view = (shape, L, S) => sceneFjord(painter({ ...shape, L, S }));
// the strip behind Home's greeting: the cabin, painted wide and cut so it stands right of the words
async function home(time, L) {
  const W = 1040, H = 240, S = 1.4, big = await sceneCabin(painter({ W: 1640, H, g: 214, ry: 26, F: 760, L, S })), k = document.createElement('canvas');
  k.width = W * S; k.height = H * S;
  const x = k.getContext('2d'); x.drawImage(big, -120 * S, 0);
  if (time === 'dusk') for (const [mode, stops] of [['soft-light', [[0, 'rgba(120,70,150,.7)'], [.45, 'rgba(255,120,70,.95)'], [.72, 'rgba(255,170,90,.9)'], [1, 'rgba(120,60,60,.6)']]], ['screen', [[0, 'rgba(60,20,70,.25)'], [.5, 'rgba(210,90,50,.4)'], [.7, 'rgba(150,70,30,.2)'], [.8, 'rgba(0,0,0,0)']]]]) {
    const g = x.createLinearGradient(0, 0, 0, k.height); for (const [at, col] of stops) g.addColorStop(at, col);
    x.globalCompositeOperation = mode; x.fillStyle = g; x.fillRect(0, 0, k.width, k.height);
  }
  return k;
}
// the movie room: a plank wall with a lamp on each side, and the floor in front of the screen
async function cinema() {
  const W = 1180, H = 700, K = painter({ W, H, g: 600, ry: 0, F: 790, L: 0, S: 1.1, seed: 312 }), { c, stroke, R, N } = K, floor = 545, lamps = [[196, 215], [W - 196, 215]];
  // how much of a lamp's light reaches a spot
  const lit = (x, y) => lamps.reduce((t, [lx, ly]) => t + Math.exp(-(((x - lx) / 190) ** 2 + ((y - ly - 30) / 230) ** 2)), 0);
  const tone = (base, x, y) => { const l = Math.min(1, lit(x, y)); return [base[0] + l * 92, base[1] + l * 48, base[2] + l * 16]; };
  c.fillStyle = '#1c100c'; c.fillRect(0, 0, W, H);
  for (let p = 0; p < W; p += 46) { // planks, each its own brown
    const b = [40 + N() * 7, 23 + N() * 4, 17 + N() * 3];
    for (let i = 0; i < 170; i++) { const x = p + 3 + R() * 40, y = -30 + R() * (floor + 20), l = 26 + R() * 70, pts = [0, .33, .66, 1].map((t) => [x + N() * 1.2, Math.min(floor, y + l * t)]); stroke(pts, 5 + R() * 9, tone(b, x, y + l / 2), { a: .8, vary: 7 }); }
    for (let y = 0; y < floor; y += 60) stroke([[p, y], [p + N(), y + 32], [p, Math.min(floor, y + 64)]], 2.4, [13, 7, 6], { a: .85, vary: 3 });
  }
  for (let i = 0; i < 900; i++) { const y = floor + (R() ** 1.3) * (H - floor), t = (y - floor) / (H - floor), x = R() * W, l = 20 + t * 60 + R() * 30, mid = Math.exp(-(((x - W / 2) / 420) ** 2)); stroke([[x - l, y], [x, y + N()], [x + l, y]], 3 + t * 8, [44 + mid * 40 + N() * 6, 26 + mid * 22, 19 + mid * 12], { a: .75, vary: 8 }); }
  for (let y = floor + 6, h = 12; y < H; y += h, h *= 1.35) for (let x = 0; x < W; x += 70) stroke([[x, y], [x + 40, y + N()], [x + 80, y]], 2, [18, 10, 8], { a: .7, vary: 3 });
  for (let x = 0; x < W; x += 60) { stroke([[x, floor - 9], [x + 35, floor - 9 + N()], [x + 70, floor - 9]], 13, tone([54, 31, 22], x, floor - 120), { a: .95, vary: 7 }); stroke([[x, floor], [x + 70, floor]], 3, [12, 7, 6], { a: .9 }); }
  for (const [x, y] of lamps) {
    const g = c.createRadialGradient(x, y, 4, x, y, 170); g.addColorStop(0, 'rgba(255,196,107,.5)'); g.addColorStop(.35, 'rgba(255,160,80,.16)'); g.addColorStop(1, 'rgba(255,150,70,0)'); c.fillStyle = g; c.fillRect(x - 170, y - 170, 340, 340);
    for (let i = 0; i < 5; i++) stroke([[x - 2 + i, y + 24], [x - 2 + i, y + 50]], 3, [150 + i * 12, 112 + i * 8, 58], { a: .95 }); // the brass arm
    for (let i = 0; i < 46; i++) { const px = x + N() * 17, w = 1 - Math.abs(px - x) / 26; stroke([[px, y - 24], [px + (px - x) * .18, y], [px + (px - x) * .34, y + 25]], 5, [255, 186 + w * 46, 100 + w * 80], { a: .8, vary: 8 }); }
    for (const dy of [-25, 26]) stroke([[x - 20, y + dy], [x, y + dy + 1.5], [x + 20, y + dy]], 3.5, [176, 134, 70], { a: .95 });
  }
  return K.finish();
}
// one of its curtains, hanging in folds. The right one is this turned around.
function curtain() {
  const W = 120, H = 700, K = painter({ W, H, g: 700, ry: 0, F: 676, L: 0, S: 1.2, seed: 61 }), { c, stroke, R, N } = K;
  c.fillStyle = '#3d0b14'; c.fillRect(0, 0, W, H);
  const fold = (x, y) => { const t = Math.sin((x + Math.sin(y / 190) * 4) / W * Math.PI * 9); return t * .5 + .5; };
  for (let i = 0; i < 1900; i++) { const x = R() * W, y = -20 + R() * H, l = 40 + R() * 90, f = fold(x, y) ** 1.4, d = 1 - .4 * Math.max(0, (y - 420) / 280), v = N() * .06; stroke([[x, y], [x + N(), y + l / 2], [x + N() * 1.5, y + l]], 3 + R() * 4, [(52 + 126 * (f + v)) * d, (10 + 34 * (f + v)) * d, (18 + 38 * (f + v)) * d], { a: .8, vary: 7 }); }
  return K.finish();
}
// the Campfire's card: the stones on the grass, with the fire burning or just its logs
async function campfireCard(lit, L, S) {
  const W = 360, H = 112, K = painter({ W, H, g: 74, ry: 0, F: 676, L, S, seed: 246 }), { c, stroke, R, N } = K, x = W / 2, y = 78, w = 104;
  const grass = L ? [[112, 128, 58], [132, 142, 66], [92, 112, 50], [150, 152, 76]] : [[24, 40, 38], [30, 48, 42], [20, 32, 36], [36, 54, 46]];
  c.fillStyle = L ? '#70803a' : '#182826'; c.fillRect(0, 0, W, H);
  for (let i = 0; i < 900; i++) { const px = R() * W, py = R() * H, l = 6 + R() * 12, t = (R() - .5) * .7; stroke([[px - l, py - t * l], [px, py + N() * 2], [px + l, py + t * l]], 2.5 + R() * 4, grass[Math.floor(R() * 4)], { a: .5, vary: 9, dry: .4 }); }
  for (let i = 0; i < 46; i++) { const tx = R() * W, ty = 8 + R() * (H - 8); if (Math.abs(tx - x) < 66 && ty > 36) continue; for (let j = 0; j < 7; j++) { const px = tx + N() * 7; stroke([[px, ty + N() * 2], [px + N() * 2.5, ty - 4 - R() * 6]], .8 + R() * .7, grass[Math.floor(R() * 4)].map((v) => v + (L ? (j % 2 ? 26 : -22) : 10)), { a: .7, vary: 8 }); } }
  if (lit) { c.save(); c.globalAlpha = L ? .55 : 1; c.drawImage(firelight(1.5), x - 170, y - 76, 340, 160); c.restore(); }
  const put = (im, dx, dy, ww, hh) => c.drawImage(im, x + dx * w, y + dy * w, ww * w, hh * w), pit = (z) => piece({ w: 240, h: 110, vb: '-20 -15 240 110', svg: FIRE_ART.pit(200, 68)[z], S: 2, ang: .15, len: 2.6, lit: .3 });
  put(await pit('back'), -.6, -.245, 1.2, .55);
  put(await piece({ w: 200, h: 90, vb: '0 140 200 90', svg: FIRE_ART.LOGS.crossed().back, S: 2.4, lit: 0 }), -.39, -.32, .78, .351);
  if (lit) put(await flame(.12, 2, FLAME), -.3, -.66, .6, .75);
  put(await pit('front'), -.6, -.245, 1.2, .55);
  if (!L && !lit) { c.save(); c.globalCompositeOperation = 'multiply'; c.fillStyle = '#a9b4d2'; c.fillRect(0, 0, W, H); c.restore(); }
  return c.canvas;
}
const FLAME = ['#e2501d', '#f28a35', '#ffc768', '#ffe29a', '#fff8e0'], FLAME_BLUE = ['#2b5fd9', '#4f9cf5', '#a9dcff', '#d6efff', '#fbfeff'];

// Every picture there is to paint, by file name: [quality, how].
const SHAPES = { wide: { W: 1180, H: 700, g: 448, ry: 100, F: 790, S: 1.5 }, tall: { W: 440, H: 760, g: 528, ry: 107, F: 440, S: 2 } };
const SCENES = { fjord: sceneFjord, pines: scenePines, cabin: sceneCabin, dunes: sceneDunes, blossom: sceneBlossom, ocean: sceneOcean, volcano: sceneVolcano, space: sceneSpace, lounge: sceneLounge };
const seat = (n, o) => piece({ w: 150, h: 145, vb: '-10 -80 150 145', svg: FIRE_ART.SEATS[n], S: 2, seed: 77, ...o });
const logs = (svg, sizes) => piece({ w: 200, h: 90, vb: '0 140 200 90', svg, sizes, S: 2.4, lit: 0 });
// The casino's table and rug, as boxes round the fire: [x, y, w, h], where 100 is how deep the oval of seats is.
// fireTable (client/js/fire-ground.js) lays them out with the same boxes (TABLE_ART, RUG_ART).
const TABLE_ART = { wide: [-300, -80, 600, 250, 148, 125], tall: [-140, -80, 280, 250, 0, 112] }, RUG_ART = { wide: [-560, -130, 1120, 330, 400], tall: [-240, -130, 480, 330, 160] };
const boxed = ([x, y, w, h], svg, o) => piece({ w, h, vb: `${x} ${y} ${w} ${h}`, svg, lit: 0, ...o });
const tableArt = (n) => boxed(TABLE_ART[n], FIRE_ART.table(TABLE_ART[n][4], TABLE_ART[n][5], 125), { sizes: [8, 4.6, 2.6], S: 2, keep: .5, crisp: .4 });
const rugArt = (n) => boxed(RUG_ART[n], FIRE_ART.rug(RUG_ART[n][4]), { sizes: [9, 5, 2.8], S: 1.5, keep: .45, crisp: .4 });
const PICTURES = { };
for (const [id, scene] of Object.entries(SCENES)) {
  for (const [shape, s] of Object.entries(SHAPES)) for (const [time, L] of [['day', 1], ['night', 0]]) PICTURES[`fire/${id}-${shape}-${time}`] = [.8, () => scene(painter({ ...s, L }))];
  // the small one in the picker: the top middle of the night (or, for the bright ones, the day) picture
  PICTURES[`fire/${id}-thumb`] = [.8, async () => { const s = SHAPES.wide, big = await scene(painter({ ...s, L: 1 })), c = document.createElement('canvas'); c.width = 360; c.height = 202; const w = 860 * s.S; if (id === 'lounge') for (const [art, [x, y, tw, th]] of [[rugArt, RUG_ART.wide], [tableArt, TABLE_ART.wide]]) big.getContext('2d').drawImage(await art('wide'), s.W / 2 + x * .75, s.g - 60 + y * .75, tw * .75, th * .75); c.getContext('2d').drawImage(big, (s.W * s.S - w) / 2, 0, w, w * 202 / 360, 0, 0, 360, 202); return c; }];
}
for (const n of Object.keys(FIRE_ART.SEATS)) PICTURES[`seat-${n}`] = [.86, () => seat(n)];
Object.assign(PICTURES, {
  'seat-stump-snow': [.86, () => seat('stump', { snow: true })],
  'logs-crossed': [.86, () => logs(FIRE_ART.LOGS.crossed().back)], 'logs-birch': [.86, () => logs(FIRE_ART.LOGS.birch().back)],
  'logs-money': [.86, () => logs(FIRE_ART.LOGS.money().back)], 'logs-money-front': [.86, () => logs(FIRE_ART.LOGS.money().front, [5, 3])],
  vent: [.86, () => piece({ w: 200, h: 240, vb: '0 0 200 240', svg: FIRE_ART.vent().back.replace(/<g class="vent-plume[^]*?<\/g>/g, '').replace(/<ellipse class="vent-mouth"[^>]*>/g, ''), S: 2.4, lit: 0, ang: 1.57 })],
  'table-wide': [.84, () => tableArt('wide')], 'table-tall': [.84, () => tableArt('tall')], 'rug-wide': [.8, () => rugArt('wide')], 'rug-tall': [.8, () => rugArt('tall')],
  cards: [.86, () => piece({ w: 52, h: 44, vb: '-26 -22 52 44', svg: FIRE_ART.CARDS, sizes: [4, 2.4], S: 3, lit: 0, keep: .8, crisp: .5 })],
  chips: [.86, () => piece({ w: 44, h: 36, vb: '-20 -20 44 36', svg: FIRE_ART.CHIPS, sizes: [4, 2.4], S: 3, lit: 0, keep: .7, crisp: .5 })],
  fir: [.86, () => piece({ w: 150, h: 200, vb: '0 0 150 200', svg: HOLIDAY_FIR, S: 2, lit: .3, ang: 1.2 })],
  flame: [.84, () => flameSheet(16, 1.3, FLAME)], 'flame-blue': [.84, () => flameSheet(16, 1.3, FLAME_BLUE)],
  firelight: [.7, () => firelight(1)], snow: [.8, () => snowfield(1.5)], moon: [.86, () => moon(3)], moonlight: [.8, () => moonlight(2)],
  'login-wide-day': [.8, () => login({ W: 672, H: 800, g: 600, ry: 88, F: 640, fire: 170 }, 1, 1.5)], 'login-wide-night': [.8, () => login({ W: 672, H: 800, g: 600, ry: 88, F: 640, fire: 170 }, 0, 1.5)],
  'login-tall-day': [.78, () => login({ W: 390, H: 232, g: 196, ry: 34, F: 390, fire: 78 }, 1, 2)], 'login-tall-night': [.78, () => login({ W: 390, H: 232, g: 196, ry: 34, F: 390, fire: 78 }, 0, 2)],
});
for (const [time, L] of [['day', 1], ['night', 0]]) Object.assign(PICTURES, {
  [`hearth-${time}`]: [.72, () => view({ W: 340, H: 124, g: 118, ry: 12, F: 300 }, L, 1.7)], [`room-${time}`]: [.66, () => scenePines(painter({ W: 760, H: 230, g: 206, ry: 26, F: 560, L, S: 1.4 }))],
  [`campfire-lit-${time}`]: [.8, () => campfireCard(true, L, 2)], [`campfire-out-${time}`]: [.8, () => campfireCard(false, L, 2)],
});
for (const [time, L] of [['day', 1], ['dusk', .5], ['night', 0]]) PICTURES[`home-${time}`] = [.62, () => home(time, L)];
Object.assign(PICTURES, { cinema: [.66, cinema], curtain: [.7, curtain] });
for (const sea of [false, true]) for (const z of ['back', 'front']) PICTURES[`pit${sea ? '-sea' : ''}-${z}`] = [.86, () => piece({ w: 240, h: 110, vb: '-20 -15 240 110', svg: FIRE_ART.pit(200, 68, sea)[z], S: 2, ang: .15, len: 2.6, lit: .3 })];
// The skies: the hill (its "day" picture is the dusk), the see-through layers, a shooting star, and for every scene
// with open sky, where that sky is at night.
for (const [shape, s] of Object.entries(SHAPES)) {
  for (const [time, dusk] of [['day', true], ['night', false]]) PICTURES[`fire/hill-${shape}-${time}`] = [.8, () => sceneSkyHill(painter({ ...s, L: 0 }), dusk)];
  for (const [name, paint] of [['stars', skyStars], ['aurora', skyAurora]]) PICTURES[`sky/${name}-${shape}`] = [.72, () => paint(painter({ ...s, L: 0 }))];
  PICTURES[`sky/mask-hill-${shape}`] = [.8, () => sceneSkyHill(painter({ ...s, L: 0, maskOnly: true }), false)];
  for (const id of ['fjord', 'pines', 'cabin', 'dunes', 'blossom', 'volcano', 'space']) PICTURES[`sky/mask-${id}-${shape}`] = [.8, () => SCENES[id](painter({ ...s, L: 0, maskOnly: true }))];
}
PICTURES['sky/meteor'] = [.86, () => meteor(2)];
// The icons: painted at 200 pixels with a brush broad enough to show, then taken down to 132 (44 on a sharp phone screen).
async function icon(name, size = 132) {
  const big = await piece({ w: 108, h: 108, vb: '-4 -4 108 108', svg: ICON_ART[name], sizes: [9, 4.4, 2.2], S: 3, len: 3, ang: -.7, vary: 18, cover: 2, keep: .5, crisp: .6, lit: 0, seed: 7 + name.length * 31 });
  const c = document.createElement('canvas'); c.width = c.height = size; const x = c.getContext('2d'); x.imageSmoothingQuality = 'high'; x.drawImage(big, 0, 0, size, size); return c;
}
for (const n of Object.keys(ICON_ART)) PICTURES[`icon/${n}`] = [.88, () => icon(n)];
// The skies in "By the fire": the same hill and trees under each.
async function skyIcon(name) {
  const W = 120, H = 80, K = painter({ W, H, g: 70, ry: 0, F: 676, L: 0, S: 3, seed: 31 }), { stroke, R, N, c } = K;
  const skies = { evening: ['#33406e', '#8a5578', '#e8824a', '#f7b85e'], stars: ['#131b3c', '#1d2a54', '#2b3d6c', '#3d5480'], moon: ['#1a2648', '#2a3b66', '#435a86', '#6a7f9f'], aurora: ['#0f1b36', '#14294a', '#1c3c58', '#2a5262'], meteors: ['#171a3e', '#2b2656', '#4a3564', '#7a4a66'] }, cols = skies[name].map(K.hex);
  c.fillStyle = skies[name][1]; c.fillRect(0, 0, W, H);
  for (let i = 0; i < 420; i++) { const y = R() * H, x = -10 + R() * (W + 20), t = Math.min(2.99, y / H * 3 + N() * .25), k = Math.max(0, Math.floor(t)), l = 6 + R() * 12; stroke([[x - l, y + N() * 2], [x, y + N() * 2], [x + l, y + N() * 2]], 3 + R() * 4, K.mix(cols[k], cols[k + 1], Math.max(0, t - k)), { a: .75, vary: 9 }); }
  const spark = (x, y, r, col = [255, 240, 205]) => { for (const a of [0, 1.57]) stroke([[x - Math.cos(a) * r, y - Math.sin(a) * r], [x, y], [x + Math.cos(a) * r, y + Math.sin(a) * r]], r * .7, col, { a: .95, vary: 4 }); };
  if (name === 'evening') { for (let i = 0; i < 26; i++) { const a = R() * 6.283, r = R() * 9; stroke([[78 + Math.cos(a) * r - 4, 54 + Math.sin(a) * r], [78 + Math.cos(a) * r + 4, 54 + Math.sin(a) * r]], 4, [255, 224, 140], { a: .8, vary: 6 }); } for (const [x, y, l] of [[30, 26, 20], [84, 18, 24], [48, 40, 16]]) for (let i = 0; i < 7; i++) stroke([[x - l + N() * 8, y + N() * 3], [x + l + N() * 8, y + N() * 3]], 3, [238, 142, 104], { a: .55, vary: 14 }); }
  if (name !== 'evening') for (let i = 0; i < (name === 'stars' ? 34 : name === 'moon' ? 8 : 12); i++) spark(R() * W, R() * 50, .7 + R() * .8);
  if (name === 'stars') for (const [x, y, r] of [[24, 18, 3.4], [60, 30, 2.6], [92, 14, 3.8], [100, 40, 2.4], [40, 44, 2.2]]) spark(x, y, r);
  if (name === 'moon') { const g = c.createRadialGradient(62, 28, 8, 62, 28, 40); g.addColorStop(0, 'rgba(240,226,180,.5)'); g.addColorStop(1, 'rgba(240,226,180,0)'); c.fillStyle = g; c.fillRect(0, 0, W, H); c.drawImage(moon(3), 40, 6, 44, 44); }
  if (name === 'aurora') for (const [off, col, h] of [[0, [92, 214, 150], 34], [16, [120, 232, 178], 24], [-14, [150, 110, 200], 26]]) for (let x = -4; x < W + 4; x += 1.6) { const y = 46 + off * .5 + Math.sin(x * .055 + off) * 9, u = h * (.6 + R() * .7); stroke([[x, y], [x + 1.500, y - u * .5], [x + 4, y - u]], 2.6, col, { a: .3 + R() * .22, vary: 16, dry: .7 }); }
  if (name === 'meteors') for (const [x, y, l] of [[34, 40, 30], [78, 28, 26], [66, 54, 18]]) { for (let i = 0; i < 5; i++) stroke([[x + l * (.6 + R() * .5), y - l * (.42 + R() * .1)], [x + l * .5, y - l * .24], [x, y]], 1.2 + i * .5, [255, 216, 160], { a: .3, vary: 8 }); spark(x, y, 2.8, [255, 250, 226]); }
  const dark = name === 'evening' ? [52, 40, 52] : [18, 28, 34];
  for (let i = 0; i < 130; i++) { const x = R() * W, y = 66 + Math.sin(x * .045 + 1) * 4 + R() * 16; stroke([[x - 9, y + 1], [x, y], [x + 9, y + 1]], 4, dark, { a: .95, vary: 9 }); }
  for (const [x, h] of [[12, 30], [24, 22], [102, 34], [112, 24], [90, 18]]) K.smallTree(x, 70, h, [dark, dark.map((v) => v + 10), dark.map((v) => v + 18)]);
  K.finish(); const o = document.createElement('canvas'); o.width = 180; o.height = 120; const x = o.getContext('2d'); x.imageSmoothingQuality = 'high'; x.drawImage(c.canvas, 0, 0, 180, 120); return o;
}
for (const n of ['evening', 'stars', 'moon', 'aurora', 'meteors']) PICTURES[`icon/sky-${n}`] = [.84, () => skyIcon(n)];
