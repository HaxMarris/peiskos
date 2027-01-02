// The skies over a hearth's fires (SKY_LOOKS on the server): a hill to see them from, for a fire with no background
// (the scene called "hill": dusk for the evening glow, night for the rest), and see-through layers for the stars and
// the northern lights, which go over the hill or an outdoor background alike.

// The hill: an open top under a wide sky, far hills below it and a few spruces at the sides.
async function sceneSkyHill(K, dusk) {
  const { W, H, g, ry, F, U, T, X, Y, R, N, c, warm, stroke, lay, rough, svg, lin, rad, land, cloud, stars, dep, away, grass, spruce, foot, skyEnd, finish, hex } = K;
  const pickc = (n, e) => (dusk ? e : n);
  await lay(svg(`<rect width="${W}" height="${H}" fill="url(#s)"/>${dusk ? `<rect width="${W}" height="${H}" fill="url(#q)"/>` : ''}`,
    lin('s', 0, T, dusk ? [[0, '#2c2a5c'], [.34, '#5c4480'], [.62, '#b05c78'], [.84, '#ee8a52'], [1, '#ffc56e']] : [[0, '#080c26'], [.4, '#111a44'], [.75, '#1f3362'], [1, '#35527a']])
    + rad('q', X(.3), Y(.98), F * .42, [[0, '#fff0b8'], [.18, '#ffd478', .85], [1, '#ff9a50', 0]], .6)),
    [34, 18, 9], { ang: (x) => -.07 + .11 * Math.sin(x / F * 5), follow: 0, len: 4.6, vary: 6, tint: warm(dusk ? 9 : 4), thr: 5, y1: T + 4 * U, curve: .14 });
  if (dusk) {
    for (const [u, v, w, h] of [[.16, .34, .34, 16], [.74, .22, .3, 15], [.52, .56, .4, 12], [-.16, .52, .28, 13], [1.14, .48, .3, 14], [.9, .66, .22, 9], [.1, .7, .24, 8]]) cloud(X(u), Y(v), w * F, h * U, [[108, 66, 112], [214, 104, 108], [255, 196, 128]]);
    stars(40, T * .22, .6);
  } else stars(55, T * .7, .55);
  skyEnd();
  // three folds of hills, each nearer one darker
  const folds = [[.8, pickc('#20325a', '#8a5472')], [.89, pickc('#172646', '#5e3c60')], [.98, pickc('#101c33', '#3a2a46')]];
  for (const [i, [v, col]] of folds.entries()) {
    const line = rough([[-30, Y(v - .02)], [X(.08), Y(v - .07 - .02 * i)], [X(.3), Y(v + .03)], [X(.55), Y(v - .03 + .02 * i)], [X(.76), Y(v - .09)], [X(.95), Y(v + .01)], [W + 30, Y(v - .06)]], 7 * U, 4);
    await lay(svg(land(line, col)), [15, 8, 4], { ang: (x) => .1 * Math.sin(x * .011 + i * 2), follow: .5, len: 4, vary: 7, tint: warm(dusk ? 10 : 4), y1: T + 26 * U });
    const q = [hex(col), hex(col).map((a) => a * .82), hex(col).map((a, j) => a + (dusk ? [34, 14, 4] : [10, 14, 26])[j])];
    for (let n = 0; n < (26 + i * 8) * W / F; n++) { const x = R() * W; K.smallTree(x, K.at(line, x) + 5 * U, (7 + i * 5) * (.5 + R()) * U, q); }
  }
  // our hilltop
  const edge = rough([[-30, T - 2 * U], [X(.22), T + 8 * U], [X(.5), T + 2 * U], [X(.78), T + 9 * U], [W + 30, T - 4 * U]], 7 * U, 4);
  await lay(svg(land(edge, 'url(#g)') + `<rect y="${T}" width="${W}" height="${H}" fill="url(#d)"/>`,
    lin('g', T, H, [[0, pickc('#1e3038', '#6e5440')], [.4, pickc('#132128', '#453a30')], [1, pickc('#090f16', '#1e1c22')]])
    + rad('d', W / 2, g, F * .42, [[0, pickc('#35291f', '#8a5c3a'), .95], [.6, pickc('#282620', '#6a4c36'), .6], [1, pickc('#132128', '#453a30'), 0]], .45)),
    [26, 14, 8], { ang: (x, y) => .05 * Math.sin(x * .02 + y * .01) - .04, follow: .2, len: 3.6, vary: 9, tint: warm(dusk ? 14 : 5), y0: T - 8 * U, thr: 4, scaleY: (y) => .5 + dep(y) * .75 });
  grass(1500, dusk ? ['#3f3a30', '#5a4a30', '#8a6434', '#2c2a2a', '#b88440'].map(hex) : ['#101f22', '#152a2a', '#1e3834', '#0c171b', '#2c4a46'].map(hex));
  // flowers catching what light there is
  for (let i = 0; i < 90; i++) { const x = R() * W, y = T + H * .05 + R() * (H - T); if (away(x, y) < 1.15) continue; const r = (.9 + dep(y) * 1.7) * U; stroke([[x, y], [x + r, y - r * .3]], r * 1.5, dusk ? (R() < .5 ? [255, 214, 160] : [232, 130, 130]) : (R() < .5 ? [150, 172, 214] : [196, 200, 220]), { a: dusk ? .85 : .55 }); }
  // the spruces at the sides
  const tc = dusk ? ['#1a1428', '#2a1e34', '#4a2e3c', '#8a4e3c'].map(hex) : ['#050a14', '#0a1420', '#132636', '#27465a'].map(hex);
  for (const [u, d, h] of [[-.03, .12, .46], [.06, .04, .27], [1.03, .14, .52], [.95, .05, .3], [-.16, .2, .5], [1.18, .2, .46], [.115, .015, .15]]) {
    const x = X(u), y = T + (H - T) * d; foot(x, y, h * H * .2, hex(pickc('#05090e', '#1a1418'))); spruce(x, y, h * H * (W < H ? .62 : .86), tc, hex(pickc('#0a0e16', '#2a1c1c')), hex(pickc('#070d14', '#241820')));
  }
  return finish([X(dusk ? .3 : .5), Y(dusk ? .96 : .2), dusk ? 'rgba(255,170,100,.34)' : 'rgba(150,175,230,.1)']);
}

// Stars: a milky way brushed across, many small ones, and a few bright enough to sparkle.
function skyStars(K) {
  const { W, F, U, T, X, Y, R, N, c, stroke, pick, finish } = K;
  const band = (t) => Y(.78 - t * .72);
  for (let i = 0; i < 620; i++) { const t = R() * 1.7 - .35, d = N() * .14, x = X(t), y = band(t) + Y(d), a = -.5 + N() * .35, l = (8 + R() * 18) * U; if (y > T * .82) continue;
    stroke([[x, y], [x + Math.cos(a) * l, y + Math.sin(a) * l], [x + Math.cos(a) * l * 2, y + Math.sin(a) * l * 1.9]], (5 + R() * 10) * U, pick([[104, 110, 190], [150, 130, 200], [80, 120, 180], [190, 160, 200]]), { a: Math.max(.03, .2 - Math.abs(d) * 1.2), vary: 10, dry: .7 }); }
  const dot = (x, y, r, col, a) => stroke([[x, y], [x + r * .8, y + r * .3]], r * 1.6, col, { a, vary: 4 });
  const tone = () => (R() < .2 ? [255, 214, 170] : R() < .3 ? [184, 206, 255] : [250, 242, 216]);
  for (let i = 0; i < 300 * W / F; i++) dot(R() * W, Math.pow(R(), 1.1) * T * .86, (.6 + Math.pow(R(), 4) * 1.4) * U, tone(), .45 + R() * .5);
  for (let i = 0; i < 170; i++) { const t = R() * 1.6 - .3, y = band(t) + Y(N() * .09); if (y < T * .82) dot(X(t), y, (.5 + R() * .7) * U, tone(), .75); }
  for (const [u, v, r] of [[.12, .3, 5], [.27, .58, 3.6], [.4, .16, 4.4], [.63, .42, 3.4], [.81, .2, 5.4], [.93, .55, 3.8], [-.14, .44, 4.6], [1.13, .34, 4.2], [.53, .66, 2.8]]) {
    const x = X(u), y = Y(v), R1 = r * U, glow = c.createRadialGradient(x, y, 0, x, y, R1 * 3); glow.addColorStop(0, 'rgba(255,238,200,.5)'); glow.addColorStop(1, 'rgba(255,238,200,0)'); c.fillStyle = glow; c.fillRect(x - R1 * 3, y - R1 * 3, R1 * 6, R1 * 6);
    for (const [dx, dy] of [[1.7, 0], [0, 2.1]]) stroke([[x - dx * R1, y - dy * R1], [x, y], [x + dx * R1, y + dy * R1]], R1 * .55, [255, 244, 214], { a: .9, vary: 3, dry: 0 });
    dot(x - R1 * .3, y - R1 * .1, R1 * .8, [255, 252, 238], 1); }
  return finish();
}

// Northern lights: curtains of upright strokes along wandering lines, brightest at their lower edge.
function skyAurora(K) {
  const { W, F, U, T, X, Y, R, N, c, stroke, mix, finish } = K;
  const curtains = [[.54, .11, .5, [74, 226, 150], .3, .4], [.36, .09, .34, [70, 196, 190], .22, 2.6], [.7, .06, .3, [130, 236, 170], .2, 4.2]];
  for (const [y0, amp, h, col, k, ph] of curtains) {
    const line = (u) => Y(y0 + amp * Math.sin(u * 6 + ph) + amp * .45 * Math.sin(u * 15 + ph * 2));
    // thickness that comes and goes along the curtain, gone at both ends
    const fold = (u) => Math.max(0, .62 + .38 * Math.sin(u * 23 + ph) * Math.sin(u * 9)) * Math.min(1, Math.max(0, (u + .3) * 2.4)) * Math.min(1, Math.max(0, (1.3 - u) * 2.4));
    c.save(); c.filter = `blur(${14 * U}px)`; c.lineWidth = Y(.1); c.lineCap = 'round';
    for (let u = -.3; u < 1.3; u += .05) { c.strokeStyle = `rgba(${col.join(',')},${(k * .5 * fold(u)).toFixed(3)})`; c.beginPath(); c.moveTo(X(u), line(u) - Y(.05)); c.lineTo(X(u + .05), line(u + .05) - Y(.05)); c.stroke(); }
    c.restore();
    for (let i = 0; i < 520 * W / F; i++) {
      const u = R() * 1.6 - .3, f = fold(u); if (f < .12) continue;
      const x = X(u), y = line(u) + N() * Y(.02), l = Y(h) * (.25 + R() * .75) * f, lean = 7 * U;
      stroke([[x, y], [x + lean * .3, y - l * .4], [x + lean, y - l]], (3 + R() * 6) * U, mix(col, [156, 108, 214], Math.max(0, R() - .55) * 1.6), { a: k * f * (.5 + R() * .8), vary: 12, dry: .85, body: .5 });
      if (R() < .4) stroke([[x, y + 2 * U], [x + lean * .1, y - l * .14]], (2 + R() * 4) * U, [190, 255, 205], { a: k * f * 1.3, vary: 8, dry: .5, body: .4 });
    }
  }
  return finish();
}

// A shooting star, head at the lower left, its tail thinning away up to the right.
function meteor(S) {
  const W = 180, H = 110, K = painter({ W, H, g: 96, ry: 0, F: 676, L: 1, S, seed: 41 }), { stroke, R, N, c } = K, head = [20, 94], tail = [172, 8];
  const at = (t, o) => [head[0] + (tail[0] - head[0]) * t + N() * o, head[1] + (tail[1] - head[1]) * t + N() * o];
  for (let i = 0; i < 70; i++) { const t = Math.pow(R(), 1.7) * .7, l = .12 + R() * .28; stroke([at(t, 2), at(t + l / 2, 1.5), at(Math.min(1, t + l), 1)], .8 + (1 - t) * 3.4, R() < .5 ? [255, 214, 156] : [255, 240, 208], { a: .7 * (1 - t), vary: 10 }); }
  const glow = c.createRadialGradient(...head, 0, ...head, 18); glow.addColorStop(0, 'rgba(255,240,205,.85)'); glow.addColorStop(1, 'rgba(255,200,140,0)'); c.fillStyle = glow; c.fillRect(0, 72, 44, 38);
  stroke([[18, 96], [22, 93], [27, 90]], 7, [255, 252, 236], { a: 1, vary: 3, dry: 0 });
  return K.finish();
}
