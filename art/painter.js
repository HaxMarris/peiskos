// Paints a picture stroke by stroke, back to front, the way you'd lay in oils or gouache.
// W,H: picture size. g: the fire's height in it. T: where the ground starts. F: the width every screen shows. L: 1 day, 0 night.
// maskOnly: paint where the sky shows instead of the picture, for laying a chosen sky behind the land.
function painter({ W, H, g, ry, F, L, S, seed = 4242, maskOnly = false }) {
  const U = F / 676, T = g - ry * 1.62, m = (n, d) => dlMix(n, d, L), X = (u) => W / 2 + (u - .5) * F, Y = (v) => T * v;
  let sd = seed; const R = () => ((sd = (sd * 16807) % 2147483647) / 2147483647), N = () => R() + R() - 1;
  const cv = document.createElement('canvas'); cv.width = W * S; cv.height = H * S;
  const c = cv.getContext('2d'); c.scale(S, S); c.lineCap = 'round'; c.lineJoin = 'round';
  const hv = document.createElement('canvas'); hv.width = W * S; hv.height = H * S; // thickness of the paint
  const hc = hv.getContext('2d'); hc.scale(S, S); hc.lineCap = 'round'; hc.fillStyle = '#808080'; hc.fillRect(0, 0, W, H);
  const hex = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
  const cl = (v) => Math.max(0, Math.min(255, v));
  const ref = async (svg, blur) => { const i = new Image(); i.src = 'data:image/svg+xml,' + encodeURIComponent(svg); await i.decode(); const k = document.createElement('canvas'); k.width = W; k.height = H; const x = k.getContext('2d', { willReadFrequently: true }); if (blur) x.filter = `blur(${blur}px)`; x.drawImage(i, 0, 0, W, H); return x.getImageData(0, 0, W, H).data; };
  const px = (d, x, y) => { x = Math.max(0, Math.min(W - 1, x | 0)); y = Math.max(0, Math.min(H - 1, y | 0)); const i = (y * W + x) * 4; return [d[i], d[i + 1], d[i + 2], d[i + 3]]; };
  const lum = (p) => p[0] * .3 + p[1] * .59 + p[2] * .11;
  // one stroke: a bundle of bristles, each its own tint, some running dry before the end
  // bend: moves every stroke's points, so a flame can sway without being painted differently
  let bend = null;
  function stroke(pts, w, col, { a = .9, vary = 9, dry = .3, body = 1 } = {}) {
    if (bend) pts = pts.map(bend);
    const n = Math.max(3, Math.min(13, Math.round(w * 1.15)));
    const nx = [], ny = [];
    for (let i = 0; i < pts.length; i++) { const p = pts[Math.max(0, i - 1)], q = pts[Math.min(pts.length - 1, i + 1)]; const l = Math.hypot(q[0] - p[0], q[1] - p[1]) || 1; nx.push(-(q[1] - p[1]) / l); ny.push((q[0] - p[0]) / l); }
    const load = N() * vary;
    for (let b = 0; b < n; b++) {
      const o = ((b + .5) / n - .5) * w, e = Math.abs(o) / (w / 2), v = load + N() * vary;
      let end = pts.length; if (R() < dry + e * .25) end = Math.max(2, Math.ceil(pts.length * (.55 + R() * .45)));
      const st = R() < e * .5 && pts.length > 3 ? 1 : 0;
      c.strokeStyle = `rgba(${cl(col[0] + v + N() * 4) | 0},${cl(col[1] + v) | 0},${cl(col[2] + v - N() * 4) | 0},${(a * (1 - e * .22)).toFixed(2)})`;
      c.lineWidth = hc.lineWidth = (w / n) * (1.25 + R() * .7);
      const h = cl(128 + N() * 95 * body) | 0; hc.strokeStyle = `rgba(${h},${h},${h},.75)`;
      c.beginPath(); hc.beginPath();
      const pull = (e * e * .55 + R() * .18) * w, z = pts.length - 1;
      for (let i = st; i < end; i++) { let x = pts[i][0] + nx[i] * o, y = pts[i][1] + ny[i] * o; if (i === st || i === end - 1) { const s2 = i === st ? 1 : -1, j = i === st ? Math.min(z, i + 1) : Math.max(0, i - 1), dx = pts[j][0] - pts[i][0], dy = pts[j][1] - pts[i][1], dl = Math.hypot(dx, dy) || 1, pl = Math.min(pull, dl * .9); void s2; x += dx / dl * pl; y += dy / dl * pl; } if (i === st) { c.moveTo(x, y); hc.moveTo(x, y); } else { c.lineTo(x, y); hc.lineTo(x, y); } }
      c.stroke(); hc.stroke();
    }
  }
  const wob = (x, y) => Math.sin(x * .021 + y * .013) + Math.sin(x * .009 - y * .027 + 2);
  // lays a layer in with strokes from big to small, following its forms
  async function lay(svg, sizes, { ang, follow = 1, len = 4, vary = 9, tint = null, thr = 7, y0 = 0, y1 = H, cover = 1.25, curve = .08, scaleY = null, under = true }) {
    const edge = await ref(svg, 0);
    if (under) { const i = new Image(); i.src = 'data:image/svg+xml,' + encodeURIComponent(svg); await i.decode(); c.drawImage(i, 0, 0, W, H); }
    for (let k = 0; k < sizes.length; k++) {
      const s0 = sizes[k] * U, d = await ref(svg, Math.max(.6, s0 * .28)), last = k === sizes.length - 1;
      const cnt = (W * (y1 - y0)) / (s0 * s0 * len * .3) * cover; const js = [];
      for (let i = 0; i < cnt; i++) js.push([-s0 * 2 + R() * (W + s0 * 4), y0 + R() * (y1 - y0)]);
      if (scaleY) js.sort((a, b) => a[1] - b[1]);
      for (const [x, y] of js) {
        if (px(edge, x, y)[3] < 120) continue;
        const s = s0 * (.7 + R() * .6) * (scaleY ? scaleY(y) : 1);
        const p = px(d, x, y); if (p[3] < 60) continue; const un = 255 / p[3]; void un;
        const r = Math.max(2, s * .5), gx = lum(px(d, x + r, y)) - lum(px(d, x - r, y)), gy = lum(px(d, x, y + r)) - lum(px(d, x, y - r)), mag = Math.hypot(gx, gy);
        if (k > 0 && mag < thr && R() > .22) continue;
        let a = ang(x, y) + wob(x, y) * curve + N() * .22;
        if (mag > thr * 1.3 && R() < follow) { let t = Math.atan2(gx, -gy); if (Math.cos(t - a) < 0) t += Math.PI; a = t + N() * .15; }
        const l = s * len * (.6 + R() * .8), steps = 5, turn = N() * .12, pts = [[x, y]]; let X = x, Y = y;
        for (let i = 0; i < steps; i++) { a += turn; X += Math.cos(a) * l / steps; Y += Math.sin(a) * l / steps; if (px(edge, X, Y)[3] < 100) break; pts.push([X, Y]); }
        if (pts.length < 4 && s > 5 * U) continue; if (pts.length < 2) continue;
        let col = [p[0], p[1], p[2]]; if (tint) col = tint(col, x, y, R, N);
        stroke(pts, s, col, { vary, a: k ? .86 : .96 });
      }
    }
  }
  const warm = (k) => (q, x, y, R, N) => { const t = N() * k + wob(x * 2, y * 2) * k * .35; return [q[0] + t, q[1] + t * .25, q[2] - t * .9]; };
  const mix = (a, b, t) => a.map((v, i) => v + (b[i] - v) * t), day = L > .5;
  const H3 = (n, d) => hex(m(n, d));


  const f = (n) => n.toFixed(1);
  const rough = (pts, amp, n = 5, k = 0.52) => { let p = pts; for (let i = 0; i < n; i++) { const q = [p[0]]; for (let j = 1; j < p.length; j++) { const [a, b] = [p[j - 1], p[j]]; const dx = b[0] - a[0]; q.push([(a[0] + b[0]) / 2 + (R() - .5) * dx * .25, (a[1] + b[1]) / 2 + (R() - .5) * amp], b); } p = q; amp *= k; } return p; };
  const P = (p) => 'M' + p.map(([x, y]) => `${f(x)} ${f(y)}`).join('L');
  const at = (p, x) => { for (let i = 1; i < p.length; i++) if (p[i][0] >= x) { const [a, b] = [p[i - 1], p[i]]; return a[1] + (b[1] - a[1]) * ((x - a[0]) / Math.max(.01, b[0] - a[0])); } return p[p.length - 1][1]; };
  const svg = (b, d = '') => `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}"><defs>${d}</defs>${b}</svg>`;
  const lin = (id, y0, y1, st, x0 = 0, x1 = 0) => `<linearGradient id="${id}" gradientUnits="userSpaceOnUse" x1="${x0}" y1="${y0}" x2="${x1}" y2="${y1}">${st.map(([o, k, a = 1]) => `<stop offset="${o}" stop-color="${k}" stop-opacity="${a}"/>`).join('')}</linearGradient>`;
  const rad = (id, x, y, r, st, sy = 1) => `<radialGradient id="${id}" gradientUnits="userSpaceOnUse" cx="${x}" cy="${y / sy}" r="${r}" gradientTransform="scale(1 ${sy})">${st.map(([o, k, a = 1]) => `<stop offset="${o}" stop-color="${k}" stop-opacity="${a}"/>`).join('')}</radialGradient>`;
  const blob = (pts, fill, op = 1) => `<path d="${P(pts)}Z" fill="${fill}" opacity="${op}"/>`;
  const land = (line, fill) => `<path d="${P(line)}L${W + 30} ${H + 5}L-30 ${H + 5}Z" fill="${fill}"/>`;
  const cloud = (cx, cy, w, h, [dark, midc, light] = [H3('#22335f', '#9fb4c8'), H3('#31467a', '#dcd9d3'), H3('#5d74a6', '#fff2dc')], op = 1) => {
    for (const [q, col, n, up] of [[1, dark, 26, .25], [.92, midc, 34, -.05], [.72, light, 30, -.38]]) for (let i = 0; i < n; i++) {
      const t = N() * .9, top = Math.pow(1 - t * t, .5), x = cx + t * w * q, y = cy + up * h * top + N() * h * .3 * top, s = (6 + R() * 11) * U * (h / (42 * U)) * (.6 + top * .5), a = (t < 0 ? -.5 : .4) * (1 - top) + N() * .5;
      const pts = []; for (let j = 0; j < 5; j++) pts.push([x + Math.cos(a + j * .16) * s * .55 * j, y + Math.sin(a + j * .16) * s * .4 * j]);
      stroke(pts, s, col, { a: (day ? .62 : .42) * op, vary: 7, dry: .5 });
    }
  };

  const stars = (n, y1, a = 1) => { for (let i = 0; i < n; i++) { const x = R() * W, y = Math.pow(R(), 1.2) * y1, r = (.5 + Math.pow(R(), 5) * 1.6) * U; stroke([[x, y], [x + r * .8, y + r * .3]], r * 1.6, R() < .2 ? [255, 214, 170] : R() < .25 ? [190, 210, 255] : [246, 236, 208], { a: (.35 + R() * .55) * a, vary: 4 }); } };
  // one dab, for leaves, petals and stones
  const dab = (x, y, r, col, o = {}) => { const a = o.ang ?? R() * 6.28; stroke([[x, y], [x + Math.cos(a) * r * .5, y + Math.sin(a) * r * .5], [x + Math.cos(a) * r, y + Math.sin(a) * r]], r * (o.fat ?? .9), col, { a: .9, vary: 12, dry: .4, ...o }); };
  const pick = (a) => a[Math.min(a.length - 1, Math.floor(R() * a.length))];
  const dep = (y) => Math.max(0, (y - T) / (H - T)), away = (x, y) => Math.hypot((x - W / 2) / (F * .4), (y - g) / (ry * 1.35));
  const blade = (x, y, h, l, w, col) => { const v = N() * 12; c.fillStyle = `rgba(${cl(col[0] + v) | 0},${cl(col[1] + v) | 0},${cl(col[2] + v * .6) | 0},.88)`; c.beginPath(); c.moveTo(x - w, y); c.quadraticCurveTo(x + l * h * .2 - w * .7, y - h * .6, x + l * h, y - h); c.quadraticCurveTo(x + l * h * .35 + w * .8, y - h * .5, x + w, y); c.fill(); };
  // grass: flicks of the brush, longer towards us, thin where people walk
  const grass = (n, gc, top = T + H * .03) => { const gs = []; for (let i = 0; i < n * W / F; i++) { const x = R() * W, y = top + Math.pow(R(), .85) * (H * 1.03 - top), q = away(x, y); if (q < 1.05 && R() > (q - .72) * .4) continue; if (wob(x * 3, y * 4) < -.5 && R() < .7) continue; gs.push([x, y]); }
    gs.sort((a, b) => a[1] - b[1]); for (const [x, y] of gs) { const d = dep(y), h = (4 + d * 17) * (.55 + R() * .8) * U, tone = Math.floor(Math.pow(R(), 1.15) * gc.length), k9 = 3 + Math.floor(R() * 4); for (let k = 0; k < k9; k++) blade(x + N() * h * .35, y + N() * h * .06, h * (.6 + R() * .5), N() * .55 + (k / k9 - .5) * .5, (.35 + d * .75) * U, gc[R() < .7 ? tone : Math.floor(R() * gc.length)]); } };
  // spruces: boughs drawn outwards from the trunk; with snow, white dabs lie along the top of each bough
  const smallTree = (x, y, h, q, snow) => { stroke([[x, y - h], [x + N(), y - h * .5], [x, y]], h * .2, q[0], { vary: 7 });
    for (let i = 0; i < 4; i++) { const t = .3 + i * .2, w = h * .3 * t; for (const d of [-1, 1]) stroke([[x, y - h * (1 - t) - h * .08], [x + d * w, y - h * (1 - t) + h * .04]], h * .12, q[R() < .5 ? 0 : 1], { vary: 8 }); }
    if (snow) { for (let i = 0; i < 4; i++) { const t = .22 + i * .2, w = h * .24 * t; for (const d of [-1, 1]) if (R() < .8) stroke([[x + d * w * .15, y - h * (1 - t) - h * .08], [x + d * w, y - h * (1 - t)]], h * .06, snow[d < 0 ? 0 : 1], { a: .85, vary: 6 }); } }
    else if (R() < .6) stroke([[x - h * .03, y - h * .72], [x - h * .15, y - h * .5]], h * .08, q[2], { a: .75 }); };
  const spruce = (x, y, h, tc, trunk, shade, snow) => {
    for (let i = 0; i < 9; i++) stroke([[x - h * .16 + R() * h * .1, y + N() * h * .012], [x + h * .05 + R() * h * .12, y + N() * h * .012]], h * .02, shade, { a: .5 });
    stroke([[x, y - h], [x, y - h * .5], [x, y]], h * .035, trunk, {});
    const tiers = Math.round(16 + h / (9 * U));
    for (let i = 0; i <= tiers; i++) { const t = i / tiers, yy = y - h + h * .95 * Math.pow(t, .95), w = h * .2 * Math.pow(t, .8) + h * .008;
      for (const s2 of [-1, 1]) for (let k = 0; k < 6; k++) { const u = .55 + R() * .55, dr = h * (.028 + R() * .03) * (.5 + t), Xx = x + s2 * w * u, sun = s2 < 0; const col = k < 2 ? tc[0] : k === 2 ? tc[1] : R() < (sun ? .75 : .2) ? (R() < .4 ? tc[3] : tc[2]) : tc[1]; const o = k > 1 ? .25 + R() * .3 : 0; stroke([[x + (Xx - x) * o, yy + dr * o - h * .006 * k], [x + (Xx - x) * (o + (1 - o) * .55), yy + dr * .95], [Xx, yy + dr * 1.25]], h * (k < 2 ? .022 : .010), col, { a: .92, vary: 8, dry: .45 }); }
      if (snow && i % 2 === 0) for (const s2 of [-1, 1]) for (let k = 0; k < 3; k++) { if (R() < .22) continue; const u0 = R() * .4, u1 = u0 + .3 + R() * .35, dr = h * .035 * (.5 + t); stroke([[x + s2 * w * u0, yy + dr * u0 - h * .012], [x + s2 * w * (u0 + u1) / 2, yy + dr * .5 - h * .014], [x + s2 * w * u1, yy + dr * u1 - h * .004]], h * (.012 + R() * .012) * (.6 + t * .6), snow[s2 < 0 ? (R() < .75 ? 0 : 1) : (R() < .3 ? 0 : 1)], { a: .93, vary: 6, dry: .35 }); } }
  };
  // the shade a thing stands in, patted on
  const foot = (x, y, w, col, a = .34) => { for (let i = 0; i < 26; i++) { const q = N(), l = w * (.18 + R() * .22); stroke([[x + q * w - l, y + N() * w * .16], [x + q * w, y + N() * w * .16 + U], [x + q * w + l, y + N() * w * .16]], w * (.07 + R() * .07), col, { a: a * (1.1 - Math.abs(q)), vary: 8, dry: .6 }); } };
  // A scene calls this once its own sky is painted: all that comes after stands in front of a chosen sky.
  const skyEnd = () => { if (maskOnly) c.clearRect(0, 0, W, H); };
  const finish = (veil) => {
    if (maskOnly) { // white where the sky still shows, at half size
      const k = document.createElement('canvas'); k.width = Math.round(W / 2); k.height = Math.round(H / 2); const x = k.getContext('2d');
      x.fillStyle = '#fff'; x.fillRect(0, 0, k.width, k.height); x.globalCompositeOperation = 'destination-out';
      for (let i = 0; i < 2; i++) x.drawImage(cv, 0, 0, k.width, k.height);
      return k;
    }
    if (veil) { c.save(); const lg = c.createRadialGradient(veil[0], veil[1], 0, veil[0], veil[1], F * .9); lg.addColorStop(0, veil[2]); lg.addColorStop(1, veil[2].replace(/[\d.]+\)$/, '0)')); c.globalCompositeOperation = 'soft-light'; c.fillStyle = lg; c.fillRect(0, 0, W, H); c.restore(); }
  const A = c.getImageData(0, 0, W * S, H * S), Bm = hc.getImageData(0, 0, W * S, H * S).data, q = A.data, ww = W * S, hh = H * S;
  for (let y = 1; y < hh - 1; y++) for (let x = 1; x < ww - 1; x++) { const i = (y * ww + x) * 4, e = (Bm[i - 4 - ww * 4] - Bm[i + 4 + ww * 4]) * -.085; const k = Math.max(-9, Math.min(9, e)); q[i] += k; q[i + 1] += k; q[i + 2] += k; }
  c.putImageData(A, 0, 0);
    return cv;
  };
  return { W, H, g, ry, F, U, T, L, S, X, Y, R, N, m, H3, hex, mix, day, cl, c, wob, warm, stroke, lay, f, rough, P, at, svg, lin, rad, blob, land, cloud, stars, dab, pick, dep, away, grass, blade, smallTree, spruce, foot, skyEnd, finish, setBend: (b) => { bend = b; }, reseed: (n) => { sd = n; } };
}
