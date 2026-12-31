// The scenes behind the fire. Each one is painted back to front on a painter (painter.js), by day (L 1) or by night (L 0).
// X(u) and Y(v) place things across the part every screen shows and down from the top to where the ground starts.

// Fjord: the shapes first, as layers.
function fjord3(W, H, g, ry, L, F) {
  const X = (u) => W / 2 + (u - .5) * F, UX = (x) => .5 + (x - W / 2) / F;
  let s = 77; const R = () => ((s = (s * 16807) % 2147483647) / 2147483647);
  const f = (n) => n.toFixed(1), m = (n, d) => dlMix(n, d, L);
  const U = F / 676; // size of things
  const T = g - ry * 1.62, yW = T - H * 0.085; // shore, waterline
  // a rough line through points, broken up by midpoint displacement
  const rough = (pts, amp, n = 5, k = 0.52) => { let p = pts; for (let i = 0; i < n; i++) { const q = [p[0]]; for (let j = 1; j < p.length; j++) { const [a, b] = [p[j - 1], p[j]]; const dx = b[0] - a[0]; q.push([(a[0] + b[0]) / 2 + (R() - .5) * dx * .25, (a[1] + b[1]) / 2 + (R() - .5) * amp], b); } p = q; amp *= k; } return p; };
  const P = (p) => 'M' + p.map(([x, y]) => `${f(x)} ${f(y)}`).join('L');
  const at = (p, x) => { for (let i = 1; i < p.length; i++) if (p[i][0] >= x) { const [a, b] = [p[i - 1], p[i]]; return a[1] + (b[1] - a[1]) * ((x - a[0]) / Math.max(.01, b[0] - a[0])); } return p[p.length - 1][1]; };
  let defs = '', id = 0;
  // one range: ridge line, lit and shaded faces, snow that hugs the ridge, haze at its foot
  const range = (ctrl, amp, { lit, shade, haze, snow = null, line = 0, deep = 0, hz = .8 }) => {
    const r = rough(ctrl.map(([x, y]) => [X(x), yW - y * H * .84]), amp * H, 6); const n = ++id;
    const x0 = r[0][0], x1 = r[r.length - 1][0], base = yW + 2;
    const body = `${P(r)}L${f(x1)} ${f(base)}L${f(x0)} ${f(base)}Z`;
    const top = Math.min(...r.map((q) => q[1]));
    defs += `<clipPath id="c${n}"><path d="${body}"/></clipPath><linearGradient id="g${n}" gradientUnits="userSpaceOnUse" x1="0" y1="${f(top)}" x2="0" y2="${f(base)}"><stop offset="0" stop-color="${lit}"/><stop offset="1" stop-color="${dlMix(lit, haze, .35)}"/></linearGradient><linearGradient id="h${n}" gradientUnits="userSpaceOnUse" x1="0" y1="${f(top)}" x2="0" y2="${f(base)}"><stop offset=".35" stop-color="${haze}" stop-opacity="0"/><stop offset="1" stop-color="${haze}" stop-opacity="${hz}"/></linearGradient>`;
    let inner = '';
    // peaks: local high points, each throwing a shaded face to the right and down
    const pk = r.filter((q, i) => { const w = 7; for (let j = Math.max(0, i - w); j <= Math.min(r.length - 1, i + w); j++) if (r[j][1] < q[1]) return false; return i > 1 && i < r.length - 2; });
    for (const [px, py] of pk) {
      const h = base - py; if (h < 14 * U) continue;
      const spine = rough([[px, py], [px - h * (.05 + R() * .12), py + h * .45], [px + h * (R() * .2 - .02), base]], h * .12, 4);
      const right = rough([[px, py], [px + h * .55, py + h * .5], [px + h * 1.0, base]], h * .1, 3);
      inner += `<path d="${P(spine)}L${P(right.slice().reverse()).slice(1)}Z" fill="${shade}" opacity=".62"/>`;
      for (let k = 0; k < 5; k++) { const t = .12 + R() * .5, q = spine[Math.floor(t * (spine.length - 1))]; const l = h * (.12 + R() * .22), d = R() < .5 ? -1 : 1; const g2 = rough([[q[0], q[1]], [q[0] + d * l * .5, q[1] + l]], l * .3, 3); inner += `<path d="${P(g2)}L${f(q[0] + d * l * .28)} ${f(q[1] + l * 1.05)}Z" fill="${d < 0 ? shade : lit}" opacity="${d < 0 ? .45 : .35}"/>`; }
    }
    if (snow) {
      const sl = yW - line * H; let up = [], lo = [], nz = .6;
      for (const q of r) { nz = Math.max(.35, Math.min(1.05, nz + (R() - .5) * .22)); const over = Math.max(0, sl - q[1]); up.push([q[0], q[1] - 3]); lo.push([q[0], q[1] - 3 + (over > 0 ? over * nz + 2 : 0)]); }
      inner += `<path d="${P(up)}L${P(lo.reverse()).slice(1)}Z" fill="${snow[0]}"/>`;
      for (const [px, py] of pk) { const o = sl - py; if (o < 6) continue; const a = rough([[px, py - 2], [px + o * .05, py + o * .5], [px + o * .22, py + o * .95]], o * .22, 4), b = rough([[px, py - 2], [px + o * .5, py + o * .52], [px + o * .8, py + o * 1.02]], o * .15, 3); inner += `<path d="${P(a)}L${P(b.reverse()).slice(1)}Z" fill="${snow[1]}" opacity=".85"/>`; }
      for (let k = 0; k < 40; k++) { const x = x0 + R() * (x1 - x0), y0 = at(r, x), o = sl + H * .05 - y0; if (o < 5) continue; const y = y0 + o * (.5 + R() * .6), l = (5 + R() * 13) * U; inner += `<path d="M${f(x)} ${f(y)}l${f(l * .35)} ${f(l)}l${f(-l * .16)} ${f(l * .1)}Z" fill="${snow[0]}" opacity=".6"/>`; }
    }
    return { r, svg: `<path d="${body}" fill="url(#g${n})"/><g clip-path="url(#c${n})">${inner}<path d="${body}" fill="url(#h${n})"/></g>` };
  };
  const spruce = (x, y, h, c, c2) => { const n = Math.max(5, Math.min(13, Math.round(h / 7))), w = h * (.17 + R() * .05); let l = '', r = '', hl = ''; for (let i = 1; i <= n; i++) { const t = i / n, yy = y - h + h * .95 * Math.pow(t, .92), a = w * Math.pow(t, .85) * (.78 + R() * .4), b = w * Math.pow(t, .85) * (.78 + R() * .4), dr = h * .022; l = `L${f(x - a)} ${f(yy + dr)}L${f(x - a * .42)} ${f(yy - h * .015)}` + l; r += `L${f(x + b * .42)} ${f(yy - h * .015)}L${f(x + b)} ${f(yy + dr)}`; if (c2 && i > 1) hl += `M${f(x - a * .92)} ${f(yy + dr * .6)}Q${f(x - a * .4)} ${f(yy - h * .05)} ${f(x - a * .05)} ${f(yy - h * .06)}L${f(x - a * .25)} ${f(yy - h * .012)}Z`; }
    return `<path d="M${f(x)} ${f(y - h * 1.03)}${r}L${f(x + w * .1)} ${f(y - h * .03)}V${f(y)}H${f(x - w * .1)}V${f(y - h * .03)}${l}Z" fill="${c}"/>${c2 ? `<path d="${hl}" fill="${c2}" opacity=".5"/>` : ''}`; };
  const hz = m('#2c4270', '#efd9bd');
  const far = range([[-.4, .2], [-.22, .3], [-.05, .16], [.1, .2], [.24, .3], [.36, .2], [.47, .34], [.56, .25], [.68, .31], [.82, .2], [1.05, .22], [1.2, .3], [1.4, .2]], .06, { lit: m('#3a5080', '#d6b8a6'), shade: m('#22345f', '#8496b6'), haze: hz, snow: [m('#a3b4d6', '#fff1d8'), m('#5b6fa0', '#aebcda')], line: .13, hz: .75 });
  const midL = range([[-.4, .36], [-.2, .5], [-.05, .44], [.05, .47], [.13, .36], [.2, .3], [.29, .17], [.36, .07], [.43, 0]], .07, { lit: m('#2a3e68', '#a3937c'), shade: m('#152348', '#4f6180'), haze: m('#1f3a55', '#98a67c'), snow: [m('#8c9ec6', '#fdf0da'), m('#475b8c', '#a3b2d2')], line: .27, hz: .6 });
  const midR = range([[.53, 0], [.62, .09], [.72, .2], [.8, .27], [.88, .4], [.96, .43], [1.05, .39], [1.2, .48], [1.4, .34]], .07, { lit: m('#283b66', '#b29a7e'), shade: m('#14213f', '#566886'), haze: m('#1e3853', '#9aa478'), snow: [m('#8c9ec6', '#fdf0da'), m('#475b8c', '#a3b2d2')], line: .26, hz: .55 });
  // forest along the foot of the two walls
  let woods = ''; const wood = [];
  for (let i = 0; i < 400; i++) { const left = R() < .5, u = R(); const x = left ? X(-.3 + u * .72) : X(1.3 - u * .74); const near = Math.min(1, left ? 1 - UX(x) / .43 : (UX(x) - .55) / .45); const lift = R() * Math.max(0, near) * .085 * H; wood.push([x, yW - lift + 1, (7 + Math.max(0, near) * 13 + R() * 5) * U, lift]); }
  wood.sort((a, b) => a[1] - b[1]);
  for (const [x, y, h, lift] of wood) woods += spruce(x, y, h, dlMix(m('#101d30', '#33493f'), m('#1c2c48', '#6d8380'), Math.min(1, lift / (.1 * H)) * .7), null);
  // a boathouse and a cabin on the far bank, falu red
  const hut = (x, y, w, lit) => { const h = w * .5; return `<g transform="translate(${f(x)} ${f(y)})"><path d="M0 0V${f(-h)}L${f(w * .28)} ${f(-h * 1.75)}L${f(w * .56)} ${f(-h)}V0Z" fill="${m('#4a2024', '#9c3a2a')}"/><path d="M${f(w * .56)} 0V${f(-h)}H${f(w * 1.3)}V0Z" fill="${m('#34161c', '#7c2c22')}"/><path d="M${f(-w * .06)} ${f(-h * .93)}L${f(w * .28)} ${f(-h * 1.85)}H${f(w * 1.06)}L${f(w * 1.38)} ${f(-h * .93)}H${f(w * .6)}L${f(w * .28)} ${f(-h * 1.72)}L0 ${f(-h * .9)}Z" fill="${m('#1c2234', '#4c4f4c')}"/><rect x="${f(w * .19)}" y="${f(-h * .85)}" width="${f(w * .18)}" height="${f(h * .42)}" fill="${lit ? m('#ffc870', '#e9e4d4') : m('#26202c', '#e9e4d4')}"/><rect x="${f(w * .84)}" y="${f(-h * .72)}" width="${f(w * .16)}" height="${f(h * .36)}" fill="${lit ? m('#ffc870', '#e9e4d4') : '#e9e4d4'}"/></g>`; };
  // the houses stand on a low green point, up from the water, with a pebble beach along its edge
  const top = rough([[X(.535), yW + 1], [X(.58), yW - 5 * U], [X(.64), yW - 9 * U], [X(.72), yW - 9.5 * U], [X(.79), yW - 7 * U], [X(.86), yW - 9 * U], [W + 30, yW - 10 * U]], 2.4 * U, 4), beach = rough([[X(.52), yW + 2], [X(.6), yW + 5.5 * U], [X(.7), yW + 6.5 * U], [X(.8), yW + 4.5 * U], [W + 30, yW + 4 * U]], 2 * U, 4);
  const bank = `<path d="${P(top)}L${P(beach.slice().reverse()).slice(1)}Z" fill="${m('#28402f', '#8fa04a')}"/><path d="${P(beach.map(([x, y]) => [x, y - 3.4 * U]))}L${P(beach.slice().reverse()).slice(1)}Z" fill="${m('#46506a', '#cdbf9e')}"/>`;
  const house = [[X(.655), yW - 3.5 * U, 23 * U], [X(.735), yW - 4.5 * U, 15 * U]], huts = hut(...house[0], true) + hut(...house[1], false);
  const land = far.svg + midL.svg + midR.svg + woods + bank + huts;
  // water: the land upside down and softened, with ripples that widen towards the shore
  let rip = ''; for (let i = 0; i < 90; i++) { const t = Math.pow(R(), .8), y = yW + 3 + t * (T - yW + H * .05), l = (8 + t * 70) * (.5 + R()) * U; rip += `<rect x="${f(R() * W - l / 2)}" y="${f(y)}" width="${f(l)}" height="${f(.6 + t * 1.3)}" rx=".8" fill="${R() < .6 ? m('#5f769e', '#e4ecea') : m('#0f1b34', '#5f7f8a')}" opacity="${f(.15 + R() * .35)}"/>`; }
  // the shore we're sitting on
  const edge = rough([[-20, T + H * .035], [W * .16, T + H * .012], [W * .38, T + H * .028], [W * .62, T + H * .006], [W * .84, T + H * .022], [W + 20, T - H * .004]], H * .022, 5, .5);
  const G = `${P(edge)}L${W + 20} ${H + 5}L-20 ${H + 5}Z`;
  const depth = (y) => (y - T) / (H - T);
  let tufts = '', stones = '', mottle = '';
  for (let i = 0; i < 46; i++) { const y = T + H * .05 + R() * (H - T), d = depth(y), w = (50 + R() * 120) * (.4 + d) * U; mottle += `<ellipse cx="${f(R() * W)}" cy="${f(y)}" rx="${f(w)}" ry="${f(w * .13)}" fill="${R() < .5 ? m('#1f2a20', '#8b8f58') : m('#0d1410', '#4a5733')}" opacity="${f(.12 + R() * .16)}"/>`; }
  const cx = W / 2, away = (x, y) => Math.hypot((x - cx) / (F * .4), (y - g) / (ry * 1.35));
  const ts = []; for (let i = 0; i < 900; i++) { const x = R() * W, y = T + H * .035 + Math.pow(R(), .8) * (H * 1.02 - T); const a = away(x, y); if (a < 1.02 && R() > (a - .72) * .5) continue; ts.push([x, y]); }
  ts.sort((a, b) => a[1] - b[1]);
  for (const [x, y] of ts) { const d = Math.max(0, depth(y)), h = (3 + d * 13) * (.6 + R() * .7) * U, c = [m('#1c281e', '#5f6d38'), m('#18231c', '#4f6033'), m('#28331f', '#8f8f50'), m('#141d18', '#40512d')][Math.floor(R() * 4)]; let b = ''; const n = 3 + Math.floor(R() * 4); for (let k = 0; k < n; k++) { const bx = x + (k - n / 2) * h * .17, lean = (k - n / 2) * h * .12 + (R() - .5) * h * .35, w = h * .055 + .3; b += `M${f(bx - w)} ${f(y)}Q${f(bx + lean * .3)} ${f(y - h * .6)} ${f(bx + lean)} ${f(y - h * (.7 + R() * .4))}Q${f(bx + lean * .3 + w)} ${f(y - h * .5)} ${f(bx + w)} ${f(y)}Z`; } tufts += `<path d="${b}" fill="${c}" opacity=".85"/>`; }
  const stone = (x, y, r) => { const n = 9, p = [], q = R() * 6; for (let i = 0; i < n; i++) { const a = q + i / n * 6.283, k = .82 + R() * .3; p.push([x + Math.cos(a) * r * k, y + Math.sin(a) * r * .56 * k]); } const n2 = ++id; defs += `<clipPath id="c${n2}"><path d="${P(p)}Z"/></clipPath>`; return `<ellipse cx="${f(x + r * .1)}" cy="${f(y + r * .42)}" rx="${f(r * 1.12)}" ry="${f(r * .26)}" fill="#0a0f0c" opacity=".35"/><path d="${P(p)}Z" fill="${m('#333a4a', '#8d8c84')}"/><g clip-path="url(#c${n2})"><ellipse cx="${f(x - r * .25)}" cy="${f(y - r * .42)}" rx="${f(r * .95)}" ry="${f(r * .42)}" fill="${m('#4c566c', '#b5b3a8')}"/><ellipse cx="${f(x + r * .2)}" cy="${f(y + r * .55)}" rx="${f(r * 1.1)}" ry="${f(r * .32)}" fill="${m('#1e2432', '#5f625a')}"/></g>`; };
  const sh = []; for (let i = 0; i < 34; i++) { const x = R() * W; sh.push([x, at(edge, x) + (R() * 9 - 2) * U, (2.5 + Math.pow(R(), 3) * 12) * U]); } sh.sort((a, b) => a[1] - b[1]); stones = sh.map((q) => stone(...q)).join('');
  const big = stone(X(.075), T + (H - T) * .3, 17 * U) + stone(X(.115), T + (H - T) * .335, 8 * U) + stone(X(.955), T + (H - T) * .78, 15 * U);
  const t1 = m('#0c1520', '#22372c'), t2 = m('#1a2838', '#48604a');
  const trees = [[-.012, .16, .5], [.055, .1, .33], [1.0, .12, .46], [.945, .07, .3], [.115, .045, .2], [-.12, .2, .55], [-.2, .08, .4], [1.11, .2, .5], [1.2, .1, .42]].map(([x, d, h]) => [X(x), T + (H - T) * d, h * H]).sort((a, b) => a[1] - b[1]).map(([x, y, h]) => `<ellipse cx="${f(x)}" cy="${f(y)}" rx="${f(h * .17)}" ry="${f(h * .025)}" fill="#0a0f0c" opacity=".35"/>` + spruce(x, y, h, t1, t2)).join('');
  let stars = ''; if (L < .5) for (let i = 0; i < 130; i++) stars += `<circle cx="${f(R() * W)}" cy="${f(Math.pow(R(), 1.3) * yW * .8)}" r="${f(.4 + Math.pow(R(), 4) * 1.2)}" fill="#fff4e0" opacity="${f(.3 + R() * .6)}"/>`;
  const mx = X(.4), my = H * .07;
  const moon = L < .5 ? `<circle cx="${f(mx)}" cy="${f(my)}" r="${f(90 * U)}" fill="url(#mg)"/><circle cx="${f(mx)}" cy="${f(my)}" r="${f(13 * U)}" fill="#f3ead2"/>` : '';
  let path = ''; if (L < .5) for (let i = 0; i < 26; i++) { const t = i / 26, y = yW + 3 + t * (T - yW + H * .03), w = (6 + t * 26) * (.5 + R()) * U; path += `<rect x="${f(mx - w / 2 + (R() - .5) * 14 * U)}" y="${f(y)}" width="${f(w)}" height="1.4" rx=".7" fill="#f3ead2" opacity="${f(.65 - t * .3)}"/>`; }
  const D = `${defs}
    <linearGradient id="sk" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${m('#0a1233', '#4f8cbc')}"/><stop offset=".22" stop-color="${m('#1c2f63', '#a6cbd6')}"/><stop offset=".42" stop-color="${m('#4b6496', '#fbdcae')}"/></linearGradient>
    <linearGradient id="wa" gradientUnits="userSpaceOnUse" x1="0" y1="${f(yW)}" x2="0" y2="${f(T + H * .04)}"><stop offset="0" stop-color="${m('#33497c', '#e3d3b4')}"/><stop offset="1" stop-color="${m('#0f1b3c', '#4a8294')}"/></linearGradient>
    <linearGradient id="gr" gradientUnits="userSpaceOnUse" x1="0" y1="${f(T)}" x2="0" y2="${H}"><stop offset="0" stop-color="${m('#22332c', '#a3a552')}"/><stop offset=".4" stop-color="${m('#18251f', '#75853f')}"/><stop offset="1" stop-color="${m('#0a1210', '#44552a')}"/></linearGradient>
    <radialGradient id="dirt"><stop offset="0" stop-color="${m('#3a2d24', '#8a7350')}" stop-opacity=".95"/><stop offset=".6" stop-color="${m('#2c251e', '#857550')}" stop-opacity=".6"/><stop offset="1" stop-color="${m('#1f2b26', '#6d7845')}" stop-opacity="0"/></radialGradient>
    <radialGradient id="mg"><stop offset="0" stop-color="#f3ead2" stop-opacity=".35"/><stop offset="1" stop-color="#f3ead2" stop-opacity="0"/></radialGradient>
    <radialGradient id="vg" cx=".5" cy=".55" r=".78"><stop offset=".6" stop-color="#0a0f14" stop-opacity="0"/><stop offset="1" stop-color="#0a0f14" stop-opacity="${L > .5 ? .22 : .5}"/></radialGradient>
    <filter id="bl" x="-20%" y="-60%" width="140%" height="220%"><feGaussianBlur stdDeviation="${f(9 * U)} ${f(3 * U)}"/></filter>
    <filter id="rf"><feGaussianBlur stdDeviation="${f(1.2 * U)} ${f(3 * U)}"/></filter>
    <filter id="tx" x="0" y="0" width="100%" height="100%"><feTurbulence type="fractalNoise" baseFrequency=".75" numOctaves="2" seed="4"/><feColorMatrix values="0 0 0 0 .5  0 0 0 0 .5  0 0 0 0 .5  1.6 0 0 0 -.62"/></filter>
    <clipPath id="wc"><rect x="0" y="${f(yW)}" width="${W}" height="${f(H - yW)}"/></clipPath><clipPath id="gc"><path d="${G}"/></clipPath>`;
  const wrap = (b) => `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}"><defs>${D}</defs>${b}</svg>`;
  return { T, yW, U, house, beach, edge, mx, my, wood, m, at, R, L, trees: [[-.012, .16, .5], [.055, .1, .33], [1.0, .12, .46], [.945, .07, .3], [.115, .045, .2], [-.12, .2, .55], [-.2, .08, .4], [1.11, .2, .5], [1.2, .1, .42]].map(([x, d, h]) => [X(x), T + (H - T) * d, h * H]).sort((a, b) => a[1] - b[1]),
    layers: {
      sky: wrap(`<rect width="${W}" height="${H}" fill="url(#sk)"/>`),
      far: wrap(far.svg), midL: wrap(midL.svg), midR: wrap(midR.svg), bank: wrap(bank), huts: wrap(huts),
      water: wrap(`<g clip-path="url(#wc)"><rect y="${f(yW)}" width="${W}" height="${f(H - yW)}" fill="url(#wa)"/><g transform="translate(0 ${f(2 * yW)}) scale(1 -1)" opacity=".62" filter="url(#rf)">${land}</g></g>`),
      ground: wrap(`<path d="${G}" fill="url(#gr)"/><g clip-path="url(#gc)">${mottle}<ellipse cx="${f(cx)}" cy="${f(g)}" rx="${f(F * .4)}" ry="${f(ry * 1.55)}" fill="url(#dirt)"/></g>`),
      stones: wrap(stones + big) } };
}
async function sceneFjord(K) {
  const { W, H, g, ry, F, U, T, L, X, R, N, m, H3, mix, day, cl, c, wob, warm, stroke, lay, cloud, dep, away, blade, finish } = K, J = fjord3(W, H, g, ry, L, F), { yW } = J;
  // sky, then clouds built up from their shadow side to the lit tops
  await lay(J.layers.sky, [34, 18], { ang: (x, y) => -.12 + .1 * Math.sin(x / W * 4), follow: 0, len: 4.5, vary: 6, tint: warm(day ? 8 : 5), thr: 5, y1: yW + 6 * U, curve: .16 });
  for (const q of [[.2, .1, .2, 34], [.66, .055, .17, 28], [.93, .15, .15, 30], [.42, .19, .15, 18], [.02, .2, .12, 22], [-.2, .1, .15, 30], [1.2, .08, .16, 28]]) cloud(X(q[0]), q[1] * H, q[2] * F, q[3] * U);
  if (!day) {
    for (let i = 0; i < 90; i++) { const x = R() * W, y = Math.pow(R(), 1.3) * yW * .7, r = (.5 + Math.pow(R(), 5) * 1.5) * U; stroke([[x, y], [x + r * .8, y + r * .3]], r * 1.6, [246, 236, 208], { a: .4 + R() * .5, vary: 4 }); }
  }
  K.skyEnd();
  // mountains: strokes fall down the faces
  const fall = (dir) => (x, y) => Math.PI / 2 - dir * .55 + .35 * Math.sin(x * .03 + y * .01);
  await lay(J.layers.far, [15, 8, 4], { ang: fall(.6), len: 3.4, vary: 7, tint: warm(day ? 11 : 6), y1: yW + 2, thr: 8 });
  await lay(J.layers.midL, [18, 9, 4.6], { ang: fall(1), len: 3.4, vary: 9, tint: warm(day ? 14 : 7), y1: yW + 2, thr: 8 });
  await lay(J.layers.midR, [18, 9, 4.6], { ang: fall(-1), len: 3.4, vary: 9, tint: warm(day ? 14 : 7), y1: yW + 2, thr: 8 });
  // mist lying at the foot of the far wall
  for (let i = 0; i < 46; i++) { const x = X(.3 + R() * .4), y = yW - R() * H * .05, w = (30 + R() * 60) * U; stroke([[x, y], [x + w * .5, y - 2 * U], [x + w, y + U]], (4 + R() * 7) * U, H3('#5a72a4', '#f8e6c8'), { a: day ? .2 : .12, vary: 5, dry: .6 }); }
  // woods: each tree is a few dabs, dark first, then light on the sun's side
  const wd = [H3('#0c1a2e', '#2b4a3c'), H3('#14283c', '#3f5f40'), H3('#263f5c', '#8a9550')];
  for (const [x, y, h, lift] of J.wood) { const far = Math.min(1, lift / (.09 * H)), hz = H3('#2c4668', '#9aa88c'); const q = wd.map((k) => mix(k, hz, far * .5));
    stroke([[x, y - h], [x + N(), y - h * .5], [x, y]], h * .2, q[0], { vary: 7 });
    for (let i = 0; i < 4; i++) { const t = .3 + i * .2, w = h * .3 * t; stroke([[x, y - h * (1 - t) - h * .08], [x - w, y - h * (1 - t) + h * .04]], h * .12, q[R() < .5 ? 0 : 1], { vary: 8 }); stroke([[x, y - h * (1 - t) - h * .08], [x + w, y - h * (1 - t) + h * .04]], h * .12, q[R() < .5 ? 1 : 0], { vary: 8 }); }
    if (R() < .6) stroke([[x - h * .03, y - h * .72], [x - h * .15, y - h * .5]], h * .08, q[2], { a: .75 }); }
  // water: long level strokes, the land's reflection dragged down through them
  await lay(J.layers.water, [15, 8, 4], { ang: () => 0, follow: .12, len: 6, vary: 7, tint: warm(day ? 9 : 5), y0: yW, y1: T + H * .06, thr: 5, curve: .02 });
  for (let i = 0; i < 150 * W / F; i++) { const t = Math.pow(R(), .8), y = yW + 3 * U + t * (T - yW + H * .03), w = (8 + t * 46) * (.4 + R()) * U, x = R() * W; const light = R() < .62; stroke([[x, y], [x + w * .5, y + N() * U], [x + w, y]], (1 + t * 2.2) * U, light ? H3('#6f88bb', '#fff0d0') : H3('#0d1a3a', '#3f7187'), { a: light ? .55 : .4, vary: 8, dry: .6 }); }
  await lay(J.layers.bank, [6, 3, 1.8], { ang: () => -.04, follow: .5, len: 3, vary: 10, tint: warm(day ? 12 : 5), y0: yW - 20 * U, y1: yW + 12 * U, cover: 2.4, thr: 8 });
  // pebbles, and the dark line where the beach meets the water
  for (const [x, y] of J.beach) { for (let k = 0; k < 3; k++) stroke([[x + N() * 9 * U, y - (1 + R() * 2.4) * U], [x + N() * 9 * U + 2 * U, y - (1 + R() * 2) * U]], 1.5 * U, H3('#59627c', '#e6dabd'), { a: .8, vary: 16 }); stroke([[x - 5 * U, y + .9 * U], [x, y + 1.2 * U], [x + 5 * U, y + .9 * U]], 1.3 * U, H3('#0f1a33', '#46707a'), { a: .6, vary: 6 }); }
  await lay(J.layers.huts, [2.6, 1.4], { ang: () => -Math.PI / 2, follow: .9, len: 1.1, vary: 10, y0: yW - 40 * U, y1: yW + 4 * U, cover: 1.8, thr: 60 });
  // grass up against the walls, a path down to the beach, then the windows
  for (const [x, y, w] of J.house) for (let i = 0; i < 26; i++) blade(x - w * .15 + R() * w * 1.65, y + (1 + R() * 1.4) * U, (2 + R() * 2.4) * U, N() * .5, .5 * U, H3(R() < .5 ? '#1e3428' : '#34503a', R() < .5 ? '#6f8638' : '#b2b45a'));
  { const [x, y, w] = J.house[0]; stroke([[x + w * .72, y + U], [x + w * .8, y + 4 * U], [x + w * .55, y + 8 * U]], 2.6 * U, H3('#4a4a58', '#d3bd8c'), { a: .8, vary: 8 }); }
  const win = H3('#ffcf78', '#fff1d2'); for (const [q, u, v] of [[0, .28, .32], [0, .92, .27], [1, .92, .27]]) { const [hx, hy, w] = J.house[q], x = hx + w * u, y = hy - w * v; stroke([[x, y - w * .055], [x, y + w * .055]], w * .1, win, { vary: 3 }); if (!day) for (let i = 0; i < 5; i++) { const yy = yW + 8.5 * U + i * 2.6 * U; stroke([[x - 3 * U, yy], [x + 3 * U, yy]], 1.5 * U, [240, 176, 90], { a: .42 - i * .07 }); } }
  // shore and meadow
  await lay(J.layers.ground, [26, 14, 8], { ang: (x, y) => .05 * Math.sin(x * .02) - .06 + (x / W - .5) * .16, follow: .2, len: 3.6, vary: 9, tint: (q, x, y, R, N) => { const w = warm(day ? 15 : 6)(q, x, y, R, N), sun = day ? Math.max(0, wob(x * 1.6 + 40, y * 3.2)) * .16 : 0; return mix(w, [226, 196, 104], sun); }, y0: T - H * .04, thr: 4, scaleY: (y) => .5 + dep(y) * .75 });
  await lay(J.layers.stones, [7, 3.6], { ang: () => .1, follow: .8, len: 1.7, vary: 11, tint: warm(day ? 12 : 6), y0: T - H * .04, cover: 3.2, thr: 6 });
  // grass: flicks of the brush, longer towards us, thin where people walk
  const gs = []; for (let i = 0; i < 1500 * W / F; i++) { const x = R() * W, y = T + H * .03 + Math.pow(R(), .85) * (H * 1.03 - T), q = away(x, y); if (q < 1.05 && R() > (q - .72) * .4) continue; if (wob(x * 3, y * 4) < -.5 && R() < .7) continue; gs.push([x, y]); }
  gs.sort((a, b) => a[1] - b[1]);
  const gc = [H3('#14241e', '#56682e'), H3('#1b2f26', '#768238'), H3('#27402f', '#9c9c48'), H3('#0f1b18', '#3b5029'), H3('#33503c', '#cdbb6a')];
  for (const [x, y] of gs) { const d = dep(y), h = (4 + d * 17) * (.55 + R() * .8) * U, tone = Math.floor(Math.pow(R(), 1.15) * 5), n = 3 + Math.floor(R() * 4); for (let k = 0; k < n; k++) blade(x + N() * h * .35, y + N() * h * .06, h * (.6 + R() * .5), N() * .55 + (k / n - .5) * .5, (.35 + d * .75) * U, gc[R() < .7 ? tone : Math.floor(R() * 5)]); }
  if (day) for (let i = 0; i < 70; i++) { const x = R() * W, y = T + H * .06 + R() * (H - T); if (away(x, y) < 1.12 || wob(x * 2, y * 3) < .2) continue; const r = (1.1 + dep(y) * 1.9) * U; stroke([[x, y], [x + r, y - r * .3]], r * 1.5, R() < .5 ? [250, 240, 220] : [206, 134, 158], { a: .9 }); }
  // the near spruces: boughs drawn outwards from the trunk
  const tc = [H3('#07101c', '#1b352c'), H3('#0f1f2c', '#2c4c36'), H3('#1d3547', '#5b713c'), H3('#2f4c62', '#b0a552')];
  for (const [x, y, h] of J.trees) {
    for (let i = 0; i < 9; i++) stroke([[x - h * .16 + R() * h * .1, y + N() * h * .012], [x + h * .05 + R() * h * .12, y + N() * h * .012]], h * .02, H3('#070d10', '#3a4a26'), { a: .5 });
    stroke([[x, y - h], [x, y - h * .5], [x, y]], h * .035, H3('#0c1118', '#4a3526'), {});
    const tiers = Math.round(16 + h / (9 * U));
    for (let i = 0; i <= tiers; i++) { const t = i / tiers, yy = y - h + h * .95 * Math.pow(t, .95), w = h * .2 * Math.pow(t, .8) + h * .008;
      for (const sd2 of [-1, 1]) for (let k = 0; k < 6; k++) { const u = .55 + R() * .55, dr = h * (.028 + R() * .03) * (.5 + t), X = x + sd2 * w * u, sun = sd2 < 0; const col = k < 2 ? tc[0] : k === 2 ? tc[1] : R() < (sun ? .75 : .2) ? (R() < .4 ? tc[3] : tc[2]) : tc[1]; const o = k > 1 ? .25 + R() * .3 : 0; stroke([[x + (X - x) * o, yy + dr * o - h * .006 * k], [x + (X - x) * (o + (1 - o) * .55), yy + dr * .95], [X, yy + dr * 1.25]], h * (k < 2 ? .022 : .010), col, { a: .92, vary: 8, dry: .45 }); } }
  }
  return finish([X(.3), yW - H * .16, day ? 'rgba(255,226,170,.26)' : 'rgba(150,175,230,.07)']);
}
// Snowy pines: a clearing deep in a snowed-in spruce wood, low sun behind it, blue shadows across the snow.
async function scenePines(K) {
  const { W, H, g, ry, F, U, T, X, Y, R, N, m, H3, mix, day, c, wob, warm, stroke, lay, rough, P, svg, lin, rad, land, cloud, stars, dep, away, smallTree, spruce, foot, finish } = K;
  const sx = X(.62), sy = Y(.7);
  await lay(svg(`<rect width="${W}" height="${H}" fill="url(#s)"/>${day ? `<rect width="${W}" height="${H}" fill="url(#q)"/>` : ''}`, lin('s', 0, T, [[0, m('#0b1230', '#6f9cc4')], [.45, m('#142a4c', '#c3cfd8')], [.8, m('#24506a', '#f6d3b4')], [1, m('#2f6474', '#f3b89a')]]) + rad('q', sx, sy, F * .4, [[0, '#fff3cf'], [.25, '#ffdfa8', .75], [1, '#ffd0a0', 0]])),
    [34, 18], { ang: (x) => -.1 + .1 * Math.sin(x / F * 5), follow: 0, len: 4.5, vary: 6, tint: warm(day ? 8 : 5), thr: 5, y1: T, curve: .16 });
  if (day) { for (const q of [[.1, .2, .22, 26], [.45, .1, .2, 22], [.95, .24, .2, 26], [-.2, .12, .2, 26], [1.25, .1, .2, 22]]) cloud(X(q[0]), Y(q[1]), q[2] * F, q[3] * U, [[176, 178, 204], [232, 204, 196], [255, 232, 206]]); }
  else {
    // northern lights: curtains of upright strokes hung along two wandering lines
    for (const [y0, amp, h, col, k, ph] of [[.42, .1, .34, [70, 214, 160], .2, 0], [.3, .08, .3, [92, 226, 176], .15, 2.2], [.56, .06, .2, [60, 170, 170], .13, 4]]) for (let i = 0; i < 420 * W / F; i++) {
      const u = R() * 1.6 - .3, x = X(u), y = Y(y0 + amp * Math.sin(u * 7 + ph) + amp * .5 * Math.sin(u * 17 + ph)) + N() * Y(.05), l = Y(h) * (.35 + R() * .75) * (.6 + .4 * Math.sin(u * 11 + ph)); if (l < 6) continue; const lean = 6 * U;
      stroke([[x, y], [x + lean * .3, y - l * .4], [x + lean, y - l]], (4 + R() * 6) * U, mix(col, [150, 110, 200], Math.max(0, R() - .72) * 2), { a: k * (.5 + R() * .7), vary: 12, dry: .8, body: .5 }); }
    stars(150, T * .7);
  }
  K.skyEnd();
  // hills of forest behind, paler the further off
  const back = [[.8, 17, m('#1d4256', '#a9b3c4'), 190], [.88, 26, m('#173447', '#8093a8'), 150], [.96, 38, m('#11283b', '#5d7788'), 110]];
  for (const [v, h, col, n] of back) { const line = rough([[-30, Y(v - .06)], [X(.15), Y(v - .1)], [X(.4), Y(v)], [X(.62), Y(v + .015)], [X(.85), Y(v - .07)], [W + 30, Y(v - .1)]], 9 * U, 4);
    await lay(svg(land(line, col)), [12, 6], { ang: () => -Math.PI / 2, follow: .1, len: 2.6, y1: T + 14 * U, vary: 8 });
    const q = [K.hex(col), mix(K.hex(col), H3('#0a1a2a', '#3a5566'), .35), mix(K.hex(col), [255, 220, 180], .3)], sn = [mix(K.hex(col), H3('#6fa0b0', '#fff0e2'), .7), mix(K.hex(col), H3('#4f7d96', '#cdd6e6'), .6)];
    const t = []; for (let i = 0; i < n * W / F; i++) { const x = R() * W; t.push([x, K.at(line, x) + R() * 10 * U, h * (.7 + R() * .6) * U]); } t.sort((a, b) => a[1] - b[1]); for (const [x, y, hh] of t) smallTree(x, y, hh, q, sn); }
  // the snow
  const edge = rough([[-30, T - 4 * U], [X(.2), T + 6 * U], [X(.45), T], [X(.7), T + 8 * U], [W + 30, T - 6 * U]], 8 * U, 4);
  await lay(svg(land(edge, 'url(#g)') + `<rect width="${W}" height="${H}" fill="url(#t)" clip-path="url(#k)"/>`, lin('g', T, H, [[0, m('#5b7fa0', '#fbe9da')], [.35, m('#3d5c80', '#e9e6ea')], [1, m('#22385a', '#b9c8de')]]) + rad('t', W / 2, g, F * .42, [[0, m('#6a6f86', '#e6dcd6'), .8], [1, m('#3d5c80', '#e9e6ea'), 0]], .4) + `<clipPath id="k"><path d="${P(edge)}L${W + 30} ${H}L-30 ${H}Z"/></clipPath>`),
    [26, 14, 8], { ang: (x, y) => .05 * Math.sin(x * .015 + y * .02) - .02, follow: .1, len: 4.2, vary: 6, tint: warm(day ? 7 : 5), y0: T - 10 * U, thr: 4, scaleY: (y) => .5 + dep(y) * .7 });
  // drifts: a lit lip with a blue hollow under it
  for (let i = 0; i < 46 * W / F; i++) { const x = R() * W, y = T + 14 * U + Math.pow(R(), .9) * (H - T), d = dep(y); if (away(x, y) < 1.05) continue; const w = (36 + R() * 90) * (.4 + d) * U, hump = w * .13; for (const [n, col, o, al] of [[9, H3('#2a466c', '#a4b9da'), .5, .22], [9, H3('#7298b8', '#fffaf2'), -.35, .4]]) for (let k = 0; k < n; k++) { const q = N(), l = w * (.18 + R() * .2), z = (v) => y - hump * (1 - v * v) + (o * hump) + N() * hump * .5; stroke([[x + q * w * .6 - l, z(q - .2)], [x + q * w * .6, z(q)], [x + q * w * .6 + l, z(q + .2)]], (2 + d * 5) * U, col, { a: al, vary: 5, dry: .8 }); } }
  const trees = [[-.02, .14, .62], [.075, .06, .44], [.16, .02, .27], [1.02, .17, .66], [.93, .07, .46], [.845, .02, .3], [-.13, .2, .72], [-.22, .06, .5], [1.13, .22, .7], [1.22, .08, .5]].map(([u, d, h]) => [X(u), T + (H - T) * d, h * H * .82]).sort((a, b) => a[1] - b[1]);
  // long shadows, away from the sun
  for (const [x, y, h] of trees) { const dx = (x - sx) / F, L2 = h * .62; for (let i = 0; i < 34; i++) { const t = R(), px = x + dx * L2 * t * 1.1 + N() * h * .14 * (1 - t * .75), py = y + t * L2 * .5; const w = h * .13 * (1 - t * .7); stroke([[px - w * .6, py], [px, py + U], [px + w * .6, py + dx * 2]], (3 + R() * 4) * U, H3('#16294a', '#86a2cf'), { a: day ? .5 : .34, vary: 6, dry: .5 }); } }
  const tc = [H3('#071522', '#20403f'), H3('#0e2434', '#335650'), H3('#1b3b4c', '#567458'), H3('#2c5668', '#a89d6a')], sn = [H3('#8fb4c8', '#fff6ea'), H3('#4d769a', '#b4c6e2')];
  for (const [x, y, h] of trees) spruce(x, y, h, tc, H3('#0c1118', '#4a3a30'), H3('#1c3558', '#8fa9d0'), sn);
  return finish(day ? [sx, sy, 'rgba(255,214,160,.34)'] : [X(.5), Y(.3), 'rgba(110,230,190,.16)']);
}

// Cabin in the woods: a red cabin among golden birches in autumn, lamps on after dark.
async function sceneCabin(K) {
  const { W, H, g, ry, F, U, T, X, Y, R, N, m, H3, mix, day, c, hex, wob, warm, stroke, lay, f, rough, P, svg, lin, rad, land, cloud, stars, dab, pick, dep, away, grass, smallTree, spruce, foot, finish } = K;
  await lay(svg(`<rect width="${W}" height="${H}" fill="url(#s)"/>`, lin('s', 0, T, [[0, m('#0e1531', '#7fa9bd')], [.5, m('#22305a', '#c9d6cf')], [1, m('#3d4a72', '#f2dcae')]])), [34, 18], { ang: (x) => -.08 + .1 * Math.sin(x / F * 5), follow: 0, len: 4.5, vary: 6, tint: warm(day ? 8 : 5), thr: 5, y1: T, curve: .16 });
  for (const q of [[.12, .14, .22, 26], [.75, .1, .2, 24], [-.2, .2, .2, 24], [1.2, .22, .2, 24]]) cloud(X(q[0]), Y(q[1]), q[2] * F, q[3] * U);
  if (!day) stars(110, T * .5);
  K.skyEnd();
  // a ridge of mixed forest
  for (const [v, col, amp, n, h] of [[.5, m('#25345a', '#9aa9a4'), .08, 170, 15], [.68, m('#1b2946', '#6f8468'), .06, 190, 26]]) { const line = rough([[-30, Y(v)], [X(.1), Y(v - amp)], [X(.4), Y(v + amp * .4)], [X(.7), Y(v - amp * 1.4)], [X(.95), Y(v - amp * .2)], [W + 30, Y(v - amp)]], 10 * U, 4);
    await lay(svg(land(line, col)), [16, 8], { ang: () => -Math.PI / 2 + .1, follow: .1, len: 2.4, y1: T + 14 * U, vary: 10, tint: warm(day ? 16 : 6) });
    const q0 = hex(col), t = []; for (let i = 0; i < n * W / F; i++) { const x = R() * W; t.push([x, K.at(line, x) + Math.pow(R(), 1.4) * Y(.3), h * (.7 + R() * .6) * U]); } t.sort((a, b) => a[1] - b[1]);
    for (const [x, y, hh] of t) { if (R() < .55) smallTree(x, y, hh, [mix(q0, H3('#0b1626', '#274536'), .45), q0, mix(q0, [220, 190, 120], day ? .4 : .08)]); else for (let i = 0; i < 9; i++) dab(x + N() * hh * .3, y - hh * .5 + N() * hh * .35, hh * .2, mix(q0, pick([H3('#4a3f4a', '#d99a3c'), H3('#54424a', '#e6b450'), H3('#412f42', '#b8622e')]), .7)); } }
  // the clearing
  const edge = rough([[-30, T - 8 * U], [X(.2), T], [X(.5), T - 4 * U], [X(.8), T + 5 * U], [W + 30, T - 8 * U]], 8 * U, 4);
  const px = X(.36), k = F * .001 * 1.18, by = T + 7 * U; // the cabin's middle, its scale and its foot
  await lay(svg(land(edge, 'url(#g)') + `<rect width="${W}" height="${H}" fill="url(#d)" clip-path="url(#k)"/>`, lin('g', T, H, [[0, m('#263528', '#b3a257')], [.4, m('#1a251e', '#8a8140')], [1, m('#0c1312', '#4f5329')]]) + rad('d', W / 2, g, F * .4, [[0, m('#3a2d24', '#96744a'), .95], [.6, m('#2c251e', '#8c7446'), .6], [1, m('#1f2b26', '#6d7845'), 0]], .5) + `<clipPath id="k"><path d="${P(edge)}L${W + 30} ${H}L-30 ${H}Z"/></clipPath>`),
    [26, 14, 8], { ang: (x, y) => .05 * Math.sin(x * .02) - .04, follow: .2, len: 3.6, vary: 9, tint: warm(day ? 15 : 6), y0: T - 14 * U, thr: 4, scaleY: (y) => .5 + dep(y) * .75 });
  // the cabin: gable to us on the left, long side running right, turf on the roof
  const p = (x, y) => [px + x * k, by - y * k], q = (...a) => a.map(([x, y]) => p(x, y).map(f).join(' ')).join('L');
  const po = (col, ...a) => `<path d="M${q(...a)}Z" fill="${col}"/>`;
  const wall = m('#5a2426', '#b2402c'), wall2 = m('#3c1a22', '#8a3024'), trim = m('#8f8fa6', '#f2e8d4'), glow = m('#ffcb70', '#5d7480'), frame = (x, y, w, h) => po(trim, [x - 3, y - 3], [x + w + 3, y - 3], [x + w + 3, y + h + 3], [x - 3, y + h + 3]) + po(glow, [x, y], [x + w, y], [x + w, y + h], [x, y + h]);
  const house = po(m('#20242e', '#77756c'), [-122, 0], [172, 0], [172, 12], [-122, 12]) + po(m('#2c2c38', '#8c8478'), [92, 130], [116, 130], [116, 196], [92, 196])
    + po(wall2, [-118, 10], [-8, 10], [-8, 82], [-63, 140], [-118, 82]) + po(wall, [-8, 10], [168, 10], [168, 82], [-8, 82])
    + po(m('#232b2c', '#6b7238'), [-1, 74], [178, 74], [128, 152], [-60, 152]) + po(m('#171c22', '#40442a'), [-66, 152], [-52, 152], [4, 72], [-10, 72]) + po(m('#171c22', '#40442a'), [-66, 152], [-52, 152], [-118, 74], [-130, 74]);
  await lay(svg(house), [9, 5, 2.6], { ang: () => 0, follow: .8, len: 2.4, vary: 13, tint: warm(day ? 12 : 6), y0: 0, y1: T + 14 * U, cover: 2, thr: 8 });
  for (let x = -114; x < 166; x += 5.5) { const a = p(x, 12), top = x < -8 ? 80 + 58 * (1 - Math.abs(x + 63) / 55) : 72, b = p(x, top); stroke([a, [a[0], (a[1] + b[1]) / 2], b], 1.1 * k * 1.3, x < -8 ? H3('#280f17', '#6a2119') : H3('#3f181c', '#8c2e20'), { a: .55, vary: 14, dry: .7 }); }
  // turf on the roof, then the windows and door over the boards
  for (let i = 0; i < 260; i++) { const t = R(), y = 76 + t * 74, x0 = -4 - t * 54, x1 = 176 - t * 48, [x, yy] = p(x0 + R() * (x1 - x0), y); K.blade(x, yy, (4 + R() * 5) * k * 1.4, N() * .5, .9 * k, pick([H3('#26332c', '#7f8a3a'), H3('#32443a', '#a9a04a'), H3('#1a2422', '#545c2c'), H3('#3a4a44', '#c8b257')])); }
  const lit = svg(frame(20, 38, 26, 26) + frame(118, 38, 26, 26) + frame(-76, 40, 26, 28) + po(trim, [66, 9], [100, 9], [100, 66], [66, 66]) + po(m('#2b3e3c', '#3f5e50'), [70, 9], [96, 9], [96, 62], [70, 62]));
  await lay(lit, [3, 1.7], { ang: () => Math.PI / 2, follow: .8, len: 1.8, vary: 8, y0: 0, y1: T + 14 * U, cover: 2.6, thr: 14 });
  for (const [x, y, w, h] of [[20, 38, 26, 26], [118, 38, 26, 26], [-76, 40, 26, 28]]) { stroke([p(x + w / 2, y), p(x + w / 2, y + h / 2), p(x + w / 2, y + h)], 2 * k, hex(trim), {}); stroke([p(x, y + h * .55), p(x + w / 2, y + h * .55), p(x + w, y + h * .55)], 2 * k, hex(trim), {}); if (day) stroke([p(x + 4, y + 5), p(x + 9, y + 12), p(x + 13, y + 20)], 2.4 * k, [190, 208, 206], { a: .6 }); }
  for (const x of [-8, 168]) stroke([p(x, 12), p(x, 45), p(x, 74)], 4 * k, hex(trim), { vary: 6 });
  if (!day) for (const [x, w] of [[33, 40], [131, 40], [-63, 38]]) for (let i = 0; i < 16; i++) { const t = R(), [a, b] = p(x + N() * w * (.6 + t), -4 - t * 34); stroke([[a - 13 * k, b], [a, b + U], [a + 13 * k, b]], 4 * U, [226, 150, 70], { a: .3 * (1 - t * .6), vary: 12, dry: .6 }); }
  // smoke from the chimney
  for (let i = 0; i < 46; i++) { const t = i / 46, [x, y] = p(104 + Math.sin(t * 5) * 8 + t * 60 + N() * (6 + t * 26), 198 + t * 130), a = R() * 6.28, r = (4 + t * 15) * U; stroke([[x, y], [x + Math.cos(a) * r, y + Math.sin(a) * r * .6], [x + Math.cos(a + .8) * r * 1.6, y + Math.sin(a + .8) * r]], r, H3('#7780a0', '#eee9dc'), { a: .26 * (1 - t * .75), vary: 8, dry: .6 }); }
  // birches: white stems, dark ticks, gold leaves hanging in the light
  const gold = [H3('#3f3540', '#b9702a'), H3('#54464a', '#d99a35'), H3('#6a5850', '#efbf52'), H3('#7d6a58', '#f9dc86'), H3('#33303c', '#8c5a26')];
  const birch = (x, y, h, lean) => { const st = []; for (let i = 0; i <= 8; i++) { const t = i / 8; st.push([x + lean * h * t * t + Math.sin(t * 6 + x) * h * .008, y - h * t]); }
    foot(x + h * .03, y, h * .13, H3('#0c1312', '#5c5528'));
    for (let i = 0; i < 90; i++) { const t = .42 + R() * .62, pt = st[Math.min(8, Math.round(t * 8))], sp = h * .24 * Math.sin(Math.min(1, (t - .32) * 1.3) * 3), a = pt[0] + N() * sp; dab(a, pt[1] + N() * h * .07, h * .032, pick([gold[0], gold[4]]), { a: .75, ang: 1.2 + N() * .5 }); }
    stroke(st, h * .03, H3('#6d7590', '#efe8dc'), { vary: 8, dry: 0 }); stroke(st.map(([a, b]) => [a + h * .009, b]), h * .010, H3('#3a415c', '#a9a6a4'), { a: .75 });
    for (let i = 0; i < 6; i++) { const s = st[3 + Math.floor(R() * 5)], d = R() < .5 ? -1 : 1, l = h * (.08 + R() * .1); stroke([s, [s[0] + d * l * .5, s[1] - l * .6], [s[0] + d * l, s[1] - l * .7]], h * .008, H3('#2c3046', '#6a5a50'), {}); }
    for (let i = 0; i < 16; i++) { const t = R() * .8, s = st[Math.round(t * 8)], yy = y - h * t; stroke([[s[0] - h * .012, yy], [s[0] + N() * U, yy - .4 * U], [s[0] + h * .008, yy]], h * .007, H3('#1a1d2c', '#3c332e'), { a: .8 }); }
    for (let i = 0; i < 230; i++) { const t = .4 + R() * .66, pt = st[Math.min(8, Math.round(t * 8))], sp = h * .24 * Math.sin(Math.min(1, (t - .32) * 1.3) * 3), o = N(); dab(pt[0] + o * sp, pt[1] + N() * h * .07, h * (.016 + R() * .014), pick(o < 0 ? [gold[1], gold[2], gold[3], gold[2]] : [gold[0], gold[1], gold[1], gold[2]]), { a: .92, ang: 1.2 + N() * .7 }); } };
  const tc = [H3('#07101c', '#1b352c'), H3('#0f1f2c', '#2c4c36'), H3('#1d3547', '#5b713c'), H3('#2f4c62', '#b0a552')];
  for (const [u, d, h, l] of [[.62, .01, .33, .04], [.15, .015, .3, -.03]]) birch(X(u), T + (H - T) * d, h * H, l);
  for (const [u, d, h] of [[.79, .03, .4], [-.18, .07, .52], [1.2, .05, .5]]) spruce(X(u), T + (H - T) * d, h * H, tc, H3('#0c1118', '#4a3526'), H3('#070d10', '#4a4a22'));
  const gc = [H3('#14241e', '#6a642e'), H3('#1b2f26', '#8f8038'), H3('#27402f', '#b59a48'), H3('#0f1b18', '#4a4f29'), H3('#33503c', '#d8b864')]; grass(1100, gc);
  // fallen leaves
  if (1) for (let i = 0; i < 420 * W / F; i++) { const x = R() * W, y = T + H * .04 + R() * (H - T), d = dep(y); if (away(x, y) < .8 && R() < .5) continue; dab(x, y, (2 + d * 4) * U, pick([gold[0], gold[1], gold[2], H3('#40282c', '#b04a24')]), { fat: .6, a: .85 }); }
  for (const [u, d, h, l] of [[.02, .1, .6, .05], [.93, .08, .56, -.05], [1.05, .16, .66, .03], [-.09, .2, .7, .04], [-.24, .12, .56, 0], [1.14, .1, .55, 0]].sort((a, b) => a[1] - b[1])) birch(X(u), T + (H - T) * d, h * H, l);
  return finish([X(.2), Y(.4), day ? 'rgba(255,220,150,.3)' : 'rgba(150,175,230,.07)']);
}

// Desert dunes: long ridges with a knife edge of light, the wind's ripples at our feet.
async function sceneDunes(K) {
  const { W, H, g, ry, F, U, T, X, Y, R, N, m, H3, mix, day, c, hex, warm, stroke, wob, lay, f, rough, P, at, svg, lin, rad, land, cloud, stars, dab, pick, dep, away, blade, foot, finish } = K;
  const sx = X(.24), sy = Y(.34);
  await lay(svg(`<rect width="${W}" height="${H}" fill="url(#s)"/>${day ? `<rect width="${W}" height="${H}" fill="url(#q)"/>` : ''}`, lin('s', 0, T, [[0, m('#090d2a', '#4c93a8')], [.4, m('#1b2152', '#a5c9c0')], [.8, m('#47386e', '#f7dca4')], [1, m('#6b4a78', '#f8c88a')]]) + rad('q', sx, sy, F * .34, [[0, '#fffbe6'], [.13, '#fff2c4'], [.16, '#ffeab0', .6], [1, '#ffe0a0', 0]])), [34, 18, 9], { ang: (x) => -.06 + .1 * Math.sin(x / F * 5), follow: 0, len: 4.5, vary: 6, tint: warm(day ? 8 : 5), thr: 5, y1: T, curve: .12 });
  if (day) for (const q of [[.7, .14, .3, 13], [.95, .26, .22, 10], [-.15, .1, .3, 12], [1.25, .16, .2, 12]]) cloud(X(q[0]), Y(q[1]), q[2] * F, q[3] * U);
  else { // the milky way
    for (let i = 0; i < 520; i++) { const t = R() * 1.7 - .35, d = N() * .16, x = X(t), y = Y(.72 - t * .75 + d), a = -.55 + N() * .4, l = (8 + R() * 18) * U; if (y > T * .85) continue; stroke([[x, y], [x + Math.cos(a) * l, y + Math.sin(a) * l], [x + Math.cos(a) * l * 2, y + Math.sin(a) * l * 1.9]], (5 + R() * 9) * U, pick([[96, 92, 168], [140, 120, 184], [70, 84, 160], [196, 160, 180]]), { a: .16 * (1 - Math.abs(d) * 4), vary: 10, dry: .7 }); }
    stars(330, T * .85); for (let i = 0; i < 130; i++) { const t = R() * 1.6 - .3; const r = (.6 + R()) * U, x = X(t), y = Y(.72 - t * .75 + N() * .1); if (y < T * .85) stroke([[x, y], [x + r, y]], r * 1.4, [255, 240, 220], { a: .7 }); } }
  K.skyEnd();
  // each dune: a wandering crest, sun on one side of it and shade on the other, split by a blade of a ridge
  const dune = async (n, pts, foot, lt, sh, hz, k) => { const line = rough(pts.map(([u, v]) => [X(u), Y(v)]), 4 * U, 4, .45), pk = pts.filter((q, i) => i > 0 && i < pts.length - 1 && q[1] < pts[i - 1][1] && q[1] < pts[i + 1][1]);
    let sd = '', ridge = []; const cv = []; for (const [u, v] of pk) { const x = X(u), y = at(line, x), h = Y(foot) - y; const r = [[x, y]]; for (let i = 1; i <= 14; i++) { const t = i / 14; r.push([x + h * 1.25 * (Math.sin(t * 3.4) * .5 - t * .5) + h * .5 * t, y + h * Math.pow(t, .85)]); } cv.push([r, h]); const e = []; for (const q of line) if (q[0] > x && q[0] < x + h * 3.6) e.push(q); sd += `<path d="${P(r)}L${f(x + h * 3.8)} ${f(Y(foot))}${e.reverse().map(([a, b]) => `L${f(a)} ${f(b)}`).join('')}Z" fill="url(#h${n})"/>`; ridge.push(r); }
    await lay(svg(land(line, `url(#a${n})`) + `<g clip-path="url(#k${n})">${sd}</g>`, lin('a' + n, Y(pts.reduce((a, q) => Math.min(a, q[1]), 9)), Y(foot), [[0, lt], [1, dlMix(lt, hz, .5)]]) + lin('h' + n, Y(pts.reduce((a, q) => Math.min(a, q[1]), 9)), Y(foot), [[0, sh], [1, dlMix(sh, hz, .32)]]) + `<clipPath id="k${n}"><path d="${P(line)}L${W + 30} ${H}L-30 ${H}Z"/></clipPath>`), [15 * k, 8 * k, 4 * k], { ang: (x, y) => .22 + .3 * Math.sin(x * .008 + n), follow: .7, len: 4.4, vary: 7, tint: warm(day ? 9 : 6), y1: Math.min(H, Y(foot) + 20 * U), thr: 6 });
    for (const [r] of cv) { for (let j = 0; j + 3 < r.length; j += 2) stroke(r.slice(j, j + 4).map(([a, b]) => [a - U, b]), (2.4 - j * .14) * U * k, mix(hex(lt), [255, 236, 200], day ? .4 : .08), { a: .6 * (1 - j / 16), vary: 6, dry: .4 }); } };
  await dune(1, [[-.4, .8], [-.18, .66], [.02, .78], [.2, .7], [.36, .8], [.56, .56], [.8, .78], [.96, .68], [1.15, .8], [1.4, .7]], .98, m('#6c5790', '#f0bd80'), m('#2b2852', '#a87468'), m('#6b5684', '#f6d09a'), .7);
  // a line of camels, small and far off
  const cam = H3('#17142e', '#5a3a30'); for (let i = 0; i < 5; i++) { const x = X(.345 + i * .034), y = Y(.935) + Math.sin(i * 2) * U, s = 5.4 * U; stroke([[x - s * .7, y - s], [x - s * .1, y - s * 1.45], [x + s * .6, y - s]], s * .75, cam, { vary: 4 }); stroke([[x + s * .5, y - s * 1.1], [x + s, y - s * 1.3], [x + s * 1.15, y - s * 2]], s * .28, cam, { vary: 4 }); stroke([[x + s * 1.1, y - s * 2], [x + s * 1.3, y - s * 1.98], [x + s * 1.6, y - s * 1.85]], s * .28, cam, { vary: 4 }); for (const o of [-.6, -.35, .35, .6]) stroke([[x + o * s, y - s * .8], [x + o * s, y - s * .3], [x + o * s + N() * s * .2, y + s * .2]], s * .16, cam, { vary: 4 }); if (i % 2 === 0) stroke([[x - s * .1, y - s * 1.6], [x, y - s * 1.9], [x, y - s * 2.3]], s * .4, H3('#2c2348', '#a33c2a'), { vary: 4 }); }
  await dune(2, [[-.4, .62], [-.15, .86], [.1, .98], [.4, 1.03], [.62, .98], [.92, .6], [1.12, .84], [1.4, .7]], 1.16, m('#5b4470', '#e8a35e'), m('#29264e', '#a3685a'), m('#5d4870', '#e9b070'), 1);
  await dune(3, [[-.45, .9], [-.22, .6], [.02, .86], [.18, 1.0], [.5, 1.06], [.8, 1.05], [1.1, 1.0], [1.4, .9]], 1.2, m('#574068', '#e59c58'), m('#272449', '#9d6054'), m('#54406a', '#e6a866'), 1);
  // our own sand, combed by the wind
  const edge = rough([[-30, T + 4 * U], [X(.25), T + 9 * U], [X(.55), T + 3 * U], [X(.8), T + 9 * U], [W + 30, T]], 4 * U, 4);
  await lay(svg(land(edge, 'url(#g)') + `<rect y="${T}" width="${W}" height="${H}" fill="url(#d)"/>`, lin('g', T, H, [[0, m('#5e4870', '#f0b571')], [.4, m('#3f335a', '#dd9552')], [1, m('#1e1c3a', '#a9633a')]]) + rad('d', W / 2, g, F * .4, [[0, m('#5b3a4a', '#c98448'), .8], [1, m('#3f335a', '#dd9552'), 0]], .45)), [24, 13, 7], { ang: (x, y) => .1 * Math.sin(x * .014 + y * .03) + .03, follow: .1, len: 4.4, vary: 7, tint: warm(day ? 10 : 6), y0: T, thr: 4, scaleY: (y) => .5 + dep(y) * .7 });
  // ripples: short, broken, bending round the hollows
  for (let i = 0; i < 1500 * W / F; i++) { const x = R() * W, y = T + 12 * U + Math.pow(R(), .8) * (H - T), d = dep(y); if (away(x, y) < .95 + N() * .2 || wob(x * 1.7, y * 3.4) < .1) continue; const sp = (5 + d * 12) * U, bend = (xx) => Math.sin(xx * .008 / U + 1) * 8 * U * (.4 + d) + Math.sin(xx * .023 / U) * 2 * U, yy = Math.round((y - bend(x)) / sp) * sp, l = (12 + R() * 26) * (.4 + d) * U, w = (.9 + d * 2) * U;
    for (const [o, col, al] of [[0, H3('#2f2a4e', '#bd743f'), .34], [-w * 1.5, H3('#6b5682', '#f3ba74'), .36]]) stroke([-1, -.4, .3, 1].map((q) => [x + q * l, yy + bend(x + q * l) + o]), w * (.7 + R() * .5), col, { a: al, vary: 8, dry: .7 }); }
  // dry grass and a few stones at the edges
  for (const [u, d, n, h] of [[.03, .3, 30, 34], [.97, .55, 34, 40], [.9, .12, 18, 20], [-.12, .5, 30, 40], [1.12, .3, 26, 34], [.12, .82, 24, 40]]) { const x = X(u), y = T + (H - T) * d; foot(x + 8 * U, y, 34 * U, H3('#1b1936', '#94553a')); for (let i = 0; i < n; i++) blade(x + N() * 14 * U, y + N() * 3 * U, h * U * (.5 + R() * .7), N() * .8 + .15, 1.1 * U, pick([H3('#3a3456', '#8f7a3a'), H3('#514868', '#c4a552'), H3('#29264a', '#6b5a30'), H3('#6a5c78', '#ecd487')])); }
  return finish(day ? [sx, sy, 'rgba(255,226,160,.34)'] : [X(.6), Y(.2), 'rgba(170,150,230,.12)']);
}

// Cherry blossom: under an old tree by still water, mist on the hills across it.
async function sceneBlossom(K) {
  const { W, H, g, ry, F, U, T, X, Y, R, N, m, H3, mix, day, c, hex, wob, warm, stroke, lay, f, rough, P, at, svg, lin, rad, land, cloud, stars, dab, pick, dep, away, grass, foot, finish } = K;
  const yW = Y(.74);
  await lay(svg(`<rect width="${W}" height="${H}" fill="url(#s)"/>`, lin('s', 0, yW, [[0, m('#141338', '#8cc4e4')], [.5, m('#2c2858', '#e2ecea')], [1, m('#5a4a80', '#fbe0d2')]])), [34, 18], { ang: (x) => -.08 + .1 * Math.sin(x / F * 5), follow: 0, len: 4.5, vary: 6, tint: warm(day ? 8 : 5), thr: 5, y1: yW + 5, curve: .16 });
  if (!day) stars(90, yW * .7);
  K.skyEnd();
  const hills = [];
  for (const [v, col, pts] of [[0, m('#4a457e', '#a3b6da'), [[-.4, .5], [-.1, .4], [.2, .5], [.42, .3], [.56, .24], [.7, .33], [1, .5], [1.4, .4]]], [1, m('#38376c', '#86a6c0'), [[-.4, .48], [-.05, .56], [.18, .48], [.4, .6], [.75, .55], [.95, .44], [1.4, .52]]], [2, m('#262b52', '#567c70'), [[-.4, .6], [0, .64], [.3, .7], [.55, .715], [.8, .66], [1.05, .6], [1.4, .62]]]]) { const line = rough(pts.map(([a, b]) => [X(a), Y(b)]), 14 * U, 4); hills.push(land(line, col)); await lay(svg(land(line, `url(#g)`), lin('g', Y(.3), yW, [[0, col], [1, dlMix(col, m('#6a5c92', '#f6e4da'), .55)]])), [17, 9, 5], { ang: (x) => Math.PI / 2 - .6 + .3 * Math.sin(x * .02), follow: .3, len: 3, vary: 7, tint: warm(day ? 10 : 5), y1: yW + 2 });
    for (let i = 0; i < 22 * W / F; i++) { const x = R() * W, y = Y([.5, .6, .72][v]) + N() * 6 * U, w = (40 + R() * 80) * U; stroke([[x, y], [x + w * .5, y - 2 * U], [x + w, y]], (4 + R() * 8) * U, H3('#7468a4', '#fdf0e6'), { a: day ? .18 : .13, vary: 5, dry: .6 }); } }
  // trees in flower along the far bank
  const pk = [H3('#4c3560', '#d98aa0'), H3('#6a4a78', '#eeadba'), H3('#8d6a94', '#f8cdd0'), H3('#b694b4', '#fff0ea'), H3('#3a2a50', '#b9667f')];
  for (let i = 0; i < 46 * W / F; i++) { const x = R() * W, y = yW - R() * 6 * U, r = (6 + R() * 11) * U; stroke([[x, y], [x, y - r * .5], [x + N(), y - r]], 1.4 * U, H3('#1e1a38', '#5e4a48'), {}); for (let k = 0; k < 16; k++) { const a = R() * 6.28, d = Math.sqrt(R()) * r; dab(x + Math.cos(a) * d, y - r * 1.2 + Math.sin(a) * d * .7, r * .34, k < 6 ? pk[4] : pick(R() < .6 ? [pk[1], pk[2]] : [pk[0], H3('#25304c', '#7f9a72')]), { a: .85 }); } }
  // the water
  await lay(svg(`<rect y="${f(yW)}" width="${W}" height="${H}" fill="url(#w)"/><g transform="translate(0 ${f(2 * yW)}) scale(1 -1)" opacity=".55" filter="url(#b)" clip-path="url(#k)">${hills.join('')}</g>`, lin('w', yW, T + 20 * U, [[0, m('#54467c', '#f3dcd2')], [1, m('#1d1f48', '#5f9aa8')]]) + `<filter id="b"><feGaussianBlur stdDeviation="2 5"/></filter><clipPath id="k"><rect width="${W}" height="${f(yW)}"/></clipPath>`), [15, 8, 4], { ang: () => 0, follow: .1, len: 6, vary: 6, tint: warm(day ? 8 : 5), y0: yW, y1: T + 26 * U, thr: 5, curve: .02 });
  for (let i = 0; i < 110 * W / F; i++) { const t = R(), y = yW + 2 * U + t * (T - yW + 14 * U), w = (8 + t * 40) * (.4 + R()) * U, x = R() * W; stroke([[x, y], [x + w * .5, y + N() * U], [x + w, y]], (1 + t * 2) * U, pick([H3('#8d7fb4', '#fff4ea'), H3('#8d7fb4', '#fbd9d4'), H3('#17193e', '#5f8f9a')]), { a: .5, vary: 8, dry: .6 }); }
  // our bank
  const edge = rough([[-30, T - 4 * U], [X(.18), T + 6 * U], [X(.45), T + 12 * U], [X(.7), T + 5 * U], [X(.92), T + 9 * U], [W + 30, T - 6 * U]], 8 * U, 5);
  await lay(svg(land(edge, 'url(#g)') + `<rect y="${T}" width="${W}" height="${H}" fill="url(#d)"/>`, lin('g', T, H, [[0, m('#2c3340', '#a9b56c')], [.4, m('#1e2430', '#7a9150')], [1, m('#10131f', '#465c34')]]) + rad('d', W / 2, g, F * .4, [[0, m('#40303a', '#a08a62'), .9], [.6, m('#30293a', '#948a5c'), .5], [1, m('#1e2430', '#7a9150'), 0]], .5)), [26, 14, 8], { ang: (x) => .05 * Math.sin(x * .02) - .03, follow: .2, len: 3.6, vary: 9, tint: warm(day ? 13 : 6), y0: T - 10 * U, thr: 4, scaleY: (y) => .5 + dep(y) * .75 });
  grass(900, [H3('#1b2430', '#557040'), H3('#232f3a', '#74904a'), H3('#303d46', '#9fb35e'), H3('#141a26', '#3c5430'), H3('#414f58', '#cbd488')]);
  // an old tree: a leaning trunk, boughs over our heads
  const bark = [H3('#0f0c1c', '#3a2a2a'), H3('#1d1830', '#5a4340'), H3('#38304c', '#8d7168')];
  const boughs = [], limb = (x, y, a, l, w, d) => { const p = [[x, y]]; let q = a; for (let i = 0; i < 6; i++) { q += N() * .22 + (d ? -.03 * Math.sign(Math.cos(a)) * -1 : 0); x += Math.cos(q) * l / 6; y += Math.sin(q) * l / 6; p.push([x, y]); } for (let i = 0; i < 6; i++) { const lim = Y(.2 + .62 * Math.pow(Math.min(1, Math.abs(p[i][0] - X(.52)) / (F * (F < W ? .46 : .4))), 1.5)); if (p[0][1] > lim + 10 * U) return; if (p[i][1] > lim + 8 * U) break; const t = (1 - i / 6.4) * Math.min(1, Math.max(.12, (lim + 10 * U - p[i][1]) / (34 * U))), s = p.slice(i, i + 2); s.splice(1, 0, [(s[0][0] + s[1][0]) / 2, (s[0][1] + s[1][1]) / 2]); stroke(s, w * t, bark[0], { vary: 6, dry: 0 }); stroke(s.map(([a2, b]) => [a2 - w * t * .2, b - w * t * .15]), w * t * .5, bark[1], { vary: 14, a: .8 }); if (R() < .7) stroke(s.map(([a2, b]) => [a2 - w * t * .32, b - w * t * .2]), w * t * .16, bark[2], { a: .8 }); } boughs.push(...p.slice(2)); if (d < 3) for (let i = 2; i < 7; i += d ? 2 : 1) { const e = p[i], s = R() < .5 ? -1 : 1; limb(e[0], e[1], q + s * (.35 + R() * .5), l * (.45 + R() * .25), w * .5, d + 1); } };
  const tree = (u, d, a, l, w, boughA) => { boughs.length = 0; const x = X(u), y = T + (H - T) * d; const s = [[x, y]]; let X2 = x, Y2 = y, q = a; for (let i = 0; i < 7; i++) { q += (i > 3 ? .05 : -.03) * Math.sign(Math.cos(a) || 1); X2 += Math.cos(q) * l / 7; Y2 += Math.sin(q) * l / 7; s.push([X2, Y2]); }
    foot(x + w * .6, y, w * 3.4, H3('#0c0e1a', '#46572e'), .4);
    { const sm = []; for (let i = 0; i < 7; i++) for (let j = 0; j < 4; j++) { const t = j / 4; sm.push([s[i][0] + (s[i + 1][0] - s[i][0]) * t, s[i][1] + (s[i + 1][1] - s[i][1]) * t]); } sm.push(s[7]); const wd = (i) => w * (1.35 - Math.min(.7, i / 34)), off = (o) => sm.map(([a2, b2], i) => [a2 + o * wd(i) + N() * 1.2, b2]);
      for (let o = -.5; o <= .5; o += .09) stroke(off(o), w * .17, bark[0], { vary: 7, dry: 0 }); for (let k = 0; k < 34; k++) { const i = Math.floor(R() * 22), o = N() * .45, p2 = off(o).slice(i, i + 4 + Math.floor(R() * 5)); if (p2.length > 2) stroke(p2, w * (.07 + R() * .08), o < -.05 ? pick([bark[1], bark[2]]) : pick([bark[1], bark[0]]), { vary: 14, a: .85, dry: .5 }); } }
    for (const [i, a2, l2] of boughA) limb(s[i][0], s[i][1], a2, l2 * F, w * .5, 0);
    // flowers: shaded clusters first, then the lit ones
    const at2 = boughs.slice(); for (const [n, r, cs, al] of [[2.4, 13, [pk[4], pk[0]], .8], [3.4, 10, [pk[0], pk[1], pk[1]], .88], [4.4, 7, [pk[1], pk[2], pk[2]], .92], [2.6, 4.6, [pk[3], pk[2]], .95]]) for (const [bx, by] of at2) for (let i = 0; i < n * .9; i++) { if (R() < .25) continue; const o = r > 9 ? 4 : r > 5 ? 0 : -5, qx = bx + N() * 22 * U, qy = by + (N() * 15 + o) * U, e = Math.min(1, Math.abs(qx - X(.52)) / (F * (F < W ? .46 : .4))), hang = Y(.2 + .62 * Math.pow(e, 1.5) + .05 * Math.sin(qx * .05 / U)); if (qy > hang + N() * 14 * U) continue; dab(qx, qy, r * (.6 + R() * .6) * U, pick(cs), { a: al, fat: .85 }); } };
  tree(.03, .16, -1.25, Y(.72), 21 * U, F < W ? [[7, -.98, .36], [7, -.7, .34], [7, -2.2, .28], [7, -2.8, .28], [7, -1.2, .2]] : [[7, -.95, .4], [7, -.68, .36], [7, -2, .24], [7, -1.1, .24]]);
  tree(1.06, .1, -1.9, Y(.62), 16 * U, [[7, -2.2, .28], [7, -2.5, .26], [7, -.8, .22], [7, -1.7, .18]]);
  // petals on the grass and the water
  for (let i = 0; i < 520 * W / F; i++) { const x = R() * W, y = T + 12 * U + R() * (H - T), d = dep(y), e = Math.min(1, Math.abs(x - W / 2) / (F * .5)); if (R() > .3 + e * .8) continue; dab(x, y, (1.6 + d * 3.4) * U, pick([pk[2], pk[2], pk[3], pk[1]]), { fat: .7, a: .85 }); }
  for (let i = 0; i < 60 * W / F; i++) dab(R() * W, yW + 5 * U + R() * (T - yW), 2 * U, pk[2], { ang: 0, a: .7 });
  return finish([X(.6), Y(.3), day ? 'rgba(255,232,214,.12)' : 'rgba(190,160,230,.1)']);
}
// Under the sea: light coming down through kelp onto a reef.
async function sceneOcean(K) {
  const { W, H, g, ry, F, U, T, X, Y, R, N, m, H3, mix, day, c, hex, wob, warm, stroke, lay, f, rough, P, at, svg, lin, rad, land, blob, dab, pick, dep, away, foot, finish } = K;
  await lay(svg(`<rect width="${W}" height="${H}" fill="url(#s)"/><rect width="${W}" height="${H}" fill="url(#q)"/>`, lin('s', 0, T + 20, [[0, m('#0d3a66', '#6fd0cf')], [.4, m('#08284f', '#2f9fb4')], [1, m('#061b3b', '#1b6f92')]]) + rad('q', X(.44), -20, F * .6, [[0, m('#5fa8c8', '#f2ffe6'), m('#000001', '#000001') && .85], [.4, m('#2a6a98', '#a8ead8'), .4], [1, m('#0d3a66', '#6fd0cf'), 0]])),
    [34, 18, 9], { ang: (x, y) => .1 * Math.sin(x / F * 7 + y * .03), follow: .3, len: 4.2, vary: 7, tint: (q, x, y, R, N) => { const t = N() * 9; return [q[0] + t * .4, q[1] + t, q[2] + t * .5]; }, thr: 5, y1: T + 20 * U, curve: .3 });
  // the far reef, soft with distance
  for (const [v, col, amp] of [[.74, m('#0a2c55', '#2f8aa6'), .16], [.88, m('#08234a', '#23738f'), .1]]) { const line = rough([[-30, Y(v - amp)], [X(.02), Y(v - amp * .8)], [X(.2), Y(v)], [X(.42), Y(v + .09)], [X(.6), Y(v + .07)], [X(.78), Y(v - amp * .2)], [X(.95), Y(v - amp)], [W + 30, Y(v - amp * .6)]], 26 * U, 5, .6); await lay(svg(land(line, col)), [14, 7], { ang: () => -1.3, follow: .3, len: 2.4, vary: 9, y1: T + 26 * U }); for (let i = 0; i < 80 * W / F; i++) { const x = R() * W, y = at(line, x) + R() * 6 * U, h = (6 + R() * 16) * U; stroke([[x, y], [x + N() * 4 * U, y - h * .5], [x + N() * 8 * U, y - h]], (2 + R() * 4) * U, mix(hex(col), H3('#2a4d7a', '#7cc0c0'), R() * .4), { a: .85 }); } }
  // shafts of light
  for (let i = 0; i < 9; i++) { const u = -.15 + i * .16 + N() * .04, x0 = X(.44 + (u - .44) * .45), x1 = X(u - .02 + (u - .44) * .5), w = (12 + R() * 26) * U; for (let k = 0; k < 22; k++) { const t = R() * .8, l = .12 + R() * .2, o = N() * w; const p = (t2) => [x0 + (x1 - x0) * t2 + o * (.5 + t2), t2 * (T + 10 * U)]; stroke([p(t), p(t + l * .5), p(Math.min(1.02, t + l))], w * (.2 + R() * .25), H3('#6fb0d0', '#e9fff0'), { a: (day ? .17 : .07) * (1 - t * .7), vary: 5, dry: .8, body: .5 }); } }
  // a shoal turning in the light
  for (let i = 0; i < 90; i++) { const a = R() * 6.28, q = Math.sqrt(R()), x = X(.63) + Math.cos(a) * q * F * .15 + Math.sin(a * 2) * 10 * U, y = Y(.36) + Math.sin(a) * q * Y(.13), s = (3 + R() * 3.4) * U, d = .22 + Math.sin(x * .02) * .25; const col = pick([H3('#7da6c8', '#e8f6e8'), H3('#4b7ba6', '#8cc7cc'), H3('#2a5684', '#3c8ba0')]); stroke([[x - s, y - s * d], [x, y], [x + s, y + s * d]], s * .55, col, { a: .85, vary: 8 }); stroke([[x + s, y + s * d], [x + s * 1.6, y + s * d - s * .35]], s * .3, col, { a: .7 }); }
  // the sand
  const edge = rough([[-30, T - 6 * U], [X(.2), T + 6 * U], [X(.5), T + 2 * U], [X(.8), T + 8 * U], [W + 30, T - 6 * U]], 6 * U, 4);
  await lay(svg(land(edge, 'url(#g)') + `<rect y="${T}" width="${W}" height="${H}" fill="url(#d)"/>`, lin('g', T, H, [[0, m('#123c60', '#7fb5a8')], [.3, m('#12375a', '#b5bd94')], [1, m('#081d38', '#5b8482')]]) + rad('d', W / 2, g, F * .44, [[0, m('#24506e', '#e0d4a0'), .9], [1, m('#12375a', '#b5bd94'), 0]], .5)), [24, 13, 7], { ang: (x, y) => .1 * Math.sin(x * .02 + y * .02), follow: .15, len: 3.8, vary: 7, tint: warm(day ? 8 : 4), y0: T - 8 * U, thr: 4, scaleY: (y) => .5 + dep(y) * .7 });
  // light rippling on the bottom: a loose net
  if (day) for (let i = 0; i < 230 * W / F; i++) { const x = R() * W, y = T + 14 * U + R() * (H - T), d = dep(y), r = (9 + R() * 14) * (.5 + d) * U, a0 = R() * 6.28, p = []; for (let j = 0; j < 5; j++) p.push([x + Math.cos(a0 + j * .42) * r * 1.8, y + Math.sin(a0 + j * .42) * r * .6]); stroke(p, (1.1 + d * 1.6) * U, [250, 246, 206], { a: .3, vary: 6, dry: .8 }); }
  const pal = [[H3('#5a2f5c', '#c8556a'), H3('#7d4a78', '#f08a84'), H3('#3a2048', '#8a3552')], [H3('#5f4a4a', '#e09a48'), H3('#84705c', '#f8cc7c'), H3('#3c2f40', '#a5622e')], [H3('#35407a', '#7a68b4'), H3('#5a66a0', '#b7a2dc'), H3('#20285a', '#4e4488')], [H3('#1f5a68', '#4aa48c'), H3('#3a8488', '#9cd8ac'), H3('#123c50', '#2a6f6c')]];
  const rock = (x, y, w, h) => { foot(x, y + h * .06, w * .9, H3('#061630', '#4d7470'), .5); for (const [n, col, o] of [[46, H3('#0a2140', '#2f5a66'), 0], [30, H3('#15355a', '#4f8488'), -.18], [18, H3('#2b5678', '#8fbcaa'), -.4]]) for (let i = 0; i < n; i++) { const a = N() * 1.5, q = Math.sqrt(R()), px = x + Math.sin(a) * w * .55 * q, py = y - Math.cos(a) * h * q * .85 + o * h * .15; stroke([[px - w * .08, py + h * .06], [px, py], [px + w * .08, py + h * .03]], w * (.07 + R() * .08), col, { a: .9, vary: 9 }); } };
  // corals: fans, fingers and domes, each built dark to light
  const fan = (x, y, h, p) => { for (let i = 0; i < 26; i++) { const a = -1.57 + N() * .85, l = h * (.6 + R() * .45), b = N() * .2; stroke([[x, y], [x + Math.cos(a) * l * .4, y + Math.sin(a) * l * .4], [x + Math.cos(a + b) * l * .75, y + Math.sin(a + b) * l * .75], [x + Math.cos(a + b * 1.6) * l, y + Math.sin(a + b * 1.6) * l]], h * (.035 + R() * .03), p[i < 8 ? 2 : i < 18 ? 0 : 1], { vary: 14, dry: .4 }); } };
  const finger = (x, y, h, p) => { for (let i = 0; i < 9; i++) { const u = (i / 8 - .5), l = h * (.6 + R() * .5) * (1 - Math.abs(u) * .5), bx = x + u * h * .8; for (const [k, o] of [[2, .06], [0, 0], [1, -.045]]) stroke([[bx * .5 + x * .5 + o * h, y], [bx + o * h, y - l * .5], [bx + u * h * .25 + o * h, y - l]], h * (k === 1 ? .05 : .12), p[k], { vary: 10, dry: 0 }); } };
  const dome = (x, y, r, p) => { for (const [n, k, o] of [[30, 2, 0], [34, 0, -.12], [22, 1, -.32]]) for (let i = 0; i < n; i++) { const a = N() * 1.5, q = Math.sqrt(R()); dab(x + Math.sin(a) * r * q + o * r * .4, y - Math.cos(a) * r * .75 * q + o * r * .2, r * (k === 1 ? .15 : .26), p[k], { a: .9 }); } };
  const kelp = (x, y, h) => { const ph = R() * 6, w = h * .035; const s = []; for (let i = 0; i <= 12; i++) { const t = i / 12; s.push([x + Math.sin(ph + t * 4.4) * h * .06 * (.3 + t), y - h * t]); } for (let i = 0; i < 12; i++) stroke([s[i], [(s[i][0] + s[i + 1][0]) / 2, (s[i][1] + s[i + 1][1]) / 2], s[i + 1]], w * .4, H3('#0a2a38', '#2d5a34'), { dry: 0 }); for (let i = 1; i <= 12; i++) for (const d of [-1, 1]) { const [a, b] = s[i], l = h * (.09 + R() * .06); stroke([[a, b], [a + d * l * .45, b - l * .35], [a + d * l * .9, b - l * .2], [a + d * l * 1.2, b + l * .12]], w * (.7 + R() * .4), pick([H3('#0f3a44', '#3f7a3c'), H3('#1b5054', '#6f9c42'), H3('#2f6c66', d < 0 ? '#b9c860' : '#86a848'), H3('#0a2c3a', '#2b5c36')]), { vary: 12, a: .92, dry: .3 }); } };
  const items = [[.0, .06, 90, 70], [.13, .02, 60, 42], [-.17, .16, 130, 110], [.98, .08, 100, 82], [.85, .02, 56, 36], [1.16, .18, 130, 100], [1.3, .1, 90, 70], [-.3, .08, 100, 80]].sort((a, b) => a[1] - b[1]);
  for (const [u, d, h] of [[-.05, .05, .52], [.05, .03, .42], [.1, .02, .3], [1.05, .06, .56], [.94, .03, .4], [.9, .01, .27], [-.2, .1, .6], [1.2, .1, .6], [-.28, .06, .5], [1.3, .05, .5]]) kelp(X(u), T + (H - T) * d, h * H);
  let n = 0; for (const [u, d, w, h] of items) { const x = X(u), y = T + (H - T) * d; rock(x, y, w * U, h * U); for (let i = 0; i < 4; i++, n++) { const q = N() * .4, s = h * (.32 + R() * .22) * U; [fan, dome, finger][n % 3](x + q * w * U, y - h * .72 * U * (1 - q * q * 2.4), s * (n % 3 === 1 ? .6 : 1.1), pal[(n * 7 + 1) % 4]); } dome(x + w * .5 * U, y, h * .2 * U, pal[n % 4]); }
  for (const [u, d, s, k, p] of [[.045, .42, 30, 1, 2], [-.1, .6, 60, 2, 1], [.965, .5, 34, 0, 0], [1.1, .7, 60, 1, 3], [.06, .9, 40, 0, 3], [.95, .93, 26, 1, 1], [-.24, .4, 60, 0, 0], [1.25, .45, 50, 2, 2]]) { const x = X(u), y = T + (H - T) * d; foot(x, y, s * U, H3('#061630', '#5d8078'), .4); [fan, dome, finger][k](x, y, s * U, pal[p]); }
  for (let i = 0; i < 90 * W / F; i++) { const x = R() * W, y = T + 14 * U + R() * (H - T), d = dep(y); if (away(x, y) < 1) continue; dab(x, y, (1.6 + d * 4) * U, pick([H3('#0a2440', '#6d8c80'), H3('#2c5876', '#eadfb8'), H3('#40304e', '#d08c80')]), { ang: N() * .4, a: .8 }); }
  return finish([X(.44), 0, day ? 'rgba(236,255,220,.34)' : 'rgba(120,190,230,.16)']);
}

// Volcano: a cone pouring its river down to the black field we sit on.
async function sceneVolcano(K) {
  const { W, H, g, ry, F, U, T, X, Y, R, N, m, H3, mix, day, c, hex, wob, warm, stroke, lay, f, rough, P, at, svg, lin, rad, land, dab, pick, dep, away, stars, foot, finish } = K;
  const cx = X(.6), cy = Y(.36), hot = [[214, 52, 22], [246, 112, 30], [255, 178, 64], [255, 236, 170]];
  await lay(svg(`<rect width="${W}" height="${H}" fill="url(#s)"/><rect width="${W}" height="${H}" fill="url(#q)"/>`, lin('s', 0, T, [[0, m('#120d22', '#5d6f86')], [.45, m('#2b1426', '#a59a9c')], [.8, m('#5a1f22', '#e2a883')], [1, m('#8a2f20', '#f0b880')]]) + rad('q', cx, cy, F * .42, [[0, m('#ff7a34', '#ffc690'), .85], [.35, m('#b03a22', '#eea27a'), .5], [1, m('#2b1426', '#a59a9c'), 0]])), [34, 18], { ang: (x) => -.16 + .1 * Math.sin(x / F * 5), follow: .1, len: 4.5, vary: 7, tint: warm(8), thr: 5, y1: T, curve: .2 });
  if (!day) stars(60, Y(.4));
  // the ash cloud, lit from below, leaning on the wind
  for (const [n, col, al, o] of [[150, H3('#1a1220', '#5a5560'), .75, 0], [120, H3('#33202c', '#7f7478'), .7, -.2], [80, H3('#5a2a2a', '#b49c92'), .6, -.45], [46, H3('#b04c2a', '#edbf98'), .5, .75]]) for (let i = 0; i < n; i++) { const t = Math.pow(R(), .8) * (o === .75 ? .5 : 1), w = (14 + t * 88) * U, x = cx + (t * t * .3 + t * .05) * F * .9 + N() * w + (o === .75 ? -w * .2 : 0), y = cy - 6 * U - t * cy * 1.05 + N() * w * .4 + o * w * .35, a = R() * 6.28, r = (7 + t * 20) * U * (.6 + R() * .6), p = []; for (let j = 0; j < 5; j++) p.push([x + Math.cos(a + j * .5) * r * .7, y + Math.sin(a + j * .5) * r * .5]); stroke(p, r, col, { a: al * (1 - t * .25), vary: 9, dry: .5 }); }
  K.skyEnd();
  // far ridges
  { const l2 = rough([[-30, Y(.72)], [X(-.05), Y(.66)], [X(.14), Y(.8)], [X(.3), Y(.74)], [X(.5), Y(.9)], [X(.9), Y(.86)], [X(1.08), Y(.7)], [W + 30, Y(.78)]], 26 * U, 5); await lay(svg(land(l2, m('#2c1622', '#8d7d80'))), [14, 7], { ang: () => 1.1, follow: .4, len: 3, vary: 8, y1: T + 10 * U }); }
  // the cone
  const cone = [[X(.02), Y(1.04)], [X(.2), Y(.88)], [X(.36), Y(.7)], [X(.47), Y(.5)], [cx - 36 * U, cy + 2], [cx - 18 * U, cy + 7 * U], [cx + 14 * U, cy + 6 * U], [cx + 34 * U, cy - 2], [X(.74), Y(.54)], [X(.86), Y(.74)], [X(1.02), Y(.9)], [X(1.22), Y(1.04)]], line = rough(cone, 9 * U, 4);
  await lay(svg(land(line, 'url(#a)') + `<g clip-path="url(#k)"><path d="M${f(cx)} ${f(cy)}L${f(cx - 10 * U)} ${f(Y(.7))}L${f(cx - 46 * U)} ${f(Y(1.1))}H${W}V0Z" fill="${m('#140b16', '#4a4148')}" opacity=".6"/></g>`, lin('a', cy, T, [[0, m('#54242a', '#8d6e66')], [.5, m('#2a1620', '#6e605f')], [1, m('#22131c', '#8d7a70')]]) + `<clipPath id="k"><path d="${P(line)}L${W + 30} ${H}L-30 ${H}Z"/></clipPath>`), [17, 9, 5], { ang: (x) => Math.PI / 2 + (x < cx ? .75 : -.65), follow: .35, len: 3.6, vary: 10, tint: warm(day ? 12 : 8), y1: T + 10 * U, thr: 6 });
  // lava: wide dark-red strokes, then orange, then the hottest line down the middle
  const river = (pts, w0, w1, al = 1) => { const p = []; for (let i = 0; i < pts.length - 1; i++) for (let j = 0; j < 6; j++) { const t = j / 6, a = pts[i], b = pts[i + 1], e = t * t * (3 - 2 * t); p.push([a[0] + (b[0] - a[0]) * e + N() * 2 * U, a[1] + (b[1] - a[1]) * t]); } p.push(pts[pts.length - 1]); const n = p.length; for (const [k, q, a] of [[2.6, 0, .28], [1.25, 0, .9], [.8, 1, .95], [.42, 2, .95], [.18, 3, .9]]) for (let i = 0; i < n - 3; i += 2) { const t = i / n, w = (w0 + (w1 - w0) * t) * U * k; stroke(p.slice(i, i + 4).map(([x, y]) => [x + N() * w * .2, y]), w, hot[q], { a: a * al, vary: 18, dry: .35 }); } return p; };
  river([[cx - 4 * U, cy + 8 * U], [cx - 14 * U, Y(.52)], [cx + 4 * U, Y(.64)], [cx - 26 * U, Y(.78)], [cx - 12 * U, Y(.9)], [cx - 60 * U, Y(1.02)], [cx - 30 * U, T + 14 * U]], 5, 15);
  river([[cx - 10 * U, Y(.6)], [cx - 36 * U, Y(.7)], [cx - 52 * U, Y(.84)], [cx - 92 * U, Y(.97)]], 3, 5, .9); river([[cx + 12 * U, cy + 9 * U], [cx + 34 * U, Y(.58)], [cx + 40 * U, Y(.72)], [cx + 74 * U, Y(.88)]], 3, 5, .9);
  // the fountain in the crater
  for (const [n, h, w, q, a] of [[60, 58, 20, 0, .7], [50, 48, 15, 1, .85], [34, 36, 10, 2, .9], [18, 24, 6, 3, .95]]) for (let i = 0; i < n; i++) { const u = N(), hh = h * (.4 + R() * .7) * U * Math.min(1, Y(.36) / (110 * U)), x = cx + u * w * .5 * U; stroke([[x, cy + 7 * U], [x + u * w * .6 * U, cy - hh * .6], [x + u * w * 1.3 * U, cy - hh], [x + u * w * 2 * U, cy - hh * .8]], (1.6 + R() * 2.4) * U, hot[q], { a, vary: 16, dry: .6 }); }
  for (let i = 0; i < 70; i++) { const a = -1.57 + N() * 1.1, r = (24 + R() * 74) * U; dab(cx + Math.cos(a) * r, cy + Math.sin(a) * r * .9, (1 + R() * 2) * U, pick(hot.slice(1)), { ang: a, a: .9 }); }
  // black field, warm where the light falls on it
  const edge = rough([[-30, T - 8 * U], [X(.16), T + 4 * U], [X(.4), T + 2 * U], [X(.6), T + 10 * U], [X(.85), T], [W + 30, T - 8 * U]], 16 * U, 5, .58);
  await lay(svg(land(edge, 'url(#g)') + `<rect y="${T}" width="${W}" height="${H}" fill="url(#d)"/>`, lin('g', T, H, [[0, m('#3a1c20', '#8a6f62')], [.35, m('#21141c', '#5d4f50')], [1, m('#0d0a12', '#322b32')]]) + rad('d', W / 2, g, F * .42, [[0, m('#4a2a26', '#8a7264'), .85], [1, m('#21141c', '#5d4f50'), 0]], .5)), [22, 12, 6], { ang: (x, y) => .16 * Math.sin(x * .03 + y * .05), follow: .3, len: 2.8, vary: 11, tint: warm(day ? 9 : 7), y0: T - 14 * U, thr: 4, scaleY: (y) => .5 + dep(y) * .8 });
  // glowing cracks
  const crack = (u, d, a, l, w) => { let x = X(u), y = T + (H - T) * d; const p = [[x, y]]; w *= .62; l *= 1.5; for (let i = 0; i < 9; i++) { a += N() * 1.1; x += Math.cos(a) * l * F / 9; y += Math.sin(a) * l * F / 9 * .4; p.push([x, y]); } for (const [k, q, al] of [[5, 0, .13], [2, 0, .7], [1.1, 1, .9], [.45, 2, .95]]) for (let i = 0; i < 8; i++) { const t = (1 - i / 10) * (.7 + R() * .6); stroke(p.slice(i, i + 3), w * U * k * t, hot[q], { a: al, vary: 16, dry: .3 }); } if (w > 1.6) for (const j of [3, 5]) crack((p[j][0] - W / 2) / F + .5, (p[j][1] - T) / (H - T), a + (R() < .5 ? -1.1 : 1.1), l * .3, w * .8); };
  for (const q of [[-.02, .16, .3, .2, 4], [.16, .1, 2.8, .14, 2.6], [1.03, .2, 2.7, .2, 4.4], [.86, .1, .3, .12, 2.4], [-.06, .62, .1, .2, 6], [1.06, .72, 3.2, .22, 6.5], [.1, .93, .2, .2, 5], [-.28, .3, .4, .2, 5], [1.28, .4, 2.8, .22, 5], [.8, .95, .1, .2, 5]]) crack(...q);
  // boulders, their lit side to the lava
  const bl = []; for (let i = 0; i < 90 * W / F; i++) { const x = R() * W, y = T + 6 * U + Math.pow(R(), 1.3) * (H - T); if (away(x, y) > 1.12) bl.push([x, y, (4 + Math.pow(R(), 3) * 24) * (.5 + dep(y)) * U]); } bl.sort((a, b) => a[1] - b[1]);
  for (const [x, y, r] of bl) { foot(x, y + r * .3, r * 1.1, [10, 7, 12], .4); for (const [n, col, o] of [[9, H3('#120c14', '#3a3238'), 0], [6, H3('#2c1a20', '#5a4d4e'), -.25], [3, H3('#8a3f28', '#a07a66'), -.5]]) for (let i = 0; i < n; i++) { const px = x + N() * r * .7 + (x < cx ? -1 : 1) * o * r * -.4, py = y - r * .25 + N() * r * .35 + o * r * .5; stroke([[px - r * .3, py + r * .1], [px, py], [px + r * .3, py + r * .06]], r * (o < -.4 ? .2 : .42), col, { a: .92, vary: 9 }); } }
  return finish([cx, cy, day ? 'rgba(255,200,150,.28)' : 'rgba(255,130,60,.28)']);
}

// Outer space: camped on a grey moon with a ringed world coming up over the hills.
async function sceneSpace(K) {
  const { W, H, g, ry, F, U, T, X, Y, R, N, m, H3, mix, day, c, hex, wob, warm, stroke, lay, f, rough, P, at, svg, lin, rad, land, dab, pick, dep, away, stars, foot, finish } = K;
  await lay(svg(`<rect width="${W}" height="${H}" fill="url(#s)"/>`, lin('s', 0, T, [[0, '#070a1c'], [.6, '#0d1230'], [1, '#1a1a40']])), [34, 18], { ang: (x) => -.3 + .2 * Math.sin(x / F * 5), follow: 0, len: 4.5, vary: 5, tint: warm(4), thr: 5, y1: T, curve: .3 });
  // a nebula, in long turning strokes
  for (const [n, u0, v0, sp, cols, al] of [[300, .16, .42, .3, [[36, 74, 110], [44, 110, 128], [84, 58, 120]], .2], [230, .2, .46, .22, [[150, 70, 120], [70, 150, 156], [196, 96, 110]], .2], [110, .22, .44, .13, [[240, 164, 130], [250, 206, 160], [130, 210, 200]], .22], [120, .95, .2, .28, [[52, 60, 120], [90, 60, 128]], .16]]) for (let i = 0; i < n; i++) { const a = R() * 6.28, q = Math.sqrt(R()) * sp, x = X(u0) + Math.cos(a) * q * F * 1.25 , y = Y(v0) + Math.sin(a) * q * Y(1.1) - Math.cos(a) * q * Y(.55), d = -.45 + Math.sin(x * .02 / U + y * .03 / U) * 1.1, l = (8 + R() * 16) * U, p = []; for (let j = 0; j < 5; j++) p.push([x + Math.cos(d + j * .16) * l * j * .5, y + Math.sin(d + j * .16) * l * j * .5]); stroke(p, (5 + R() * 11) * U, pick(cols), { a: al * (1.2 - q / sp), vary: 12, dry: .8 }); }
  stars(330 * Math.sqrt(W / F), T); for (let i = 0; i < 9; i++) { const x = R() * W, y = R() * T * .8, r = (3 + R() * 4) * U; for (const [a, b] of [[r, 0], [0, r]]) stroke([[x - a, y - b], [x, y], [x + a, y + b]], 1 * U, [255, 238, 214], { a: .8 }); dab(x, y, 2 * U, [255, 250, 236]); }
  // the ringed world
  const px = X(.66), py = Y(.42), r = Math.min(F * .15, Y(.3)), tilt = -.32, ring = (side) => { for (let i = 0; i < 260; i++) { const q = 1.35 + R() * .85; if (Math.abs(q - 1.78) < .05) continue; const a = (side ? 0 : Math.PI) + R() * Math.PI, p = []; for (let j = 0; j < 5; j++) { const b = a + j * .07, x = Math.cos(b) * r * q, y = Math.sin(b) * r * q * .2; p.push([px + x * Math.cos(tilt) - y * Math.sin(tilt), py + x * Math.sin(tilt) + y * Math.cos(tilt)]); } const sh = !side && Math.cos(a) > .1 && Math.cos(a) < .75; stroke(p, r * .035, pick([[226, 190, 150], [186, 142, 128], [246, 222, 182], [140, 104, 116]]).map((v) => v * (sh ? .3 : 1)), { a: .75, vary: 10, dry: .4 }); } };
  ring(false);
  await lay(svg(`<g transform="rotate(${tilt * 57.3} ${px} ${py})"><circle cx="${px}" cy="${py}" r="${r}" fill="url(#b)"/></g><circle cx="${px}" cy="${py}" r="${r + 1}" fill="url(#v)"/>`, lin('b', py - r, py + r, [[0, '#8a5a6a'], [.14, '#c98a70'], [.26, '#eec090'], [.36, '#d8906c'], [.47, '#f6d8a8'], [.58, '#e6a878'], [.68, '#b8686a'], [.8, '#dc9c78'], [1, '#80506a']]) + `<radialGradient id="v" gradientUnits="userSpaceOnUse" cx="${px - r * .5}" cy="${py - r * .4}" r="${r * 1.65}"><stop offset=".45" stop-color="#120f2c" stop-opacity="0"/><stop offset=".85" stop-color="#120f2c" stop-opacity=".88"/></radialGradient>`), [11, 6, 3.4], { ang: () => tilt, follow: .5, len: 4, vary: 9, tint: warm(8), y0: py - r - 4, y1: py + r + 4, cover: 2.2, thr: 6 });
  ring(true);
  { const mx = X(.36), my = Y(.2), q = 9 * U; for (const [n, col, o] of [[16, [70, 74, 104], .1], [14, [168, 170, 184], -.25], [7, [236, 230, 214], -.45]]) for (let i = 0; i < n; i++) { const a = R() * 6.28, d = Math.sqrt(R()) * q * (.85 + o * .5); dab(mx + Math.cos(a) * d + o * q * .5, my + Math.sin(a) * d + o * q * .3, q * .4, col); } }
  K.skyEnd();
  // hills on the horizon, then the dust
  const gl = m('#5d6284', '#c9c2b8');
  for (const [v, col, am] of [[.9, m('#2c3054', '#6f6c80'), .1], [.97, m('#363a60', '#8f8a94'), .05]]) { const l2 = rough([[-30, Y(v - am)], [X(.02), Y(v - am * 1.3)], [X(.2), Y(v)], [X(.45), Y(v + .03)], [X(.7), Y(v)], [X(.9), Y(v - am)], [W + 30, Y(v - am * .4)]], 14 * U, 5); await lay(svg(land(l2, col) + `<path d="${P(l2)}L${W + 30} ${Y(1)}L-30 ${Y(1)}Z" fill="url(#q)"/>`, lin('q', Y(v - am), Y(1), [[0, '#fff0dc', .34], [1, '#fff0dc', 0]])), [13, 6], { ang: (x) => .7 * Math.sin(x * .02), follow: .4, len: 2.8, vary: 9, y1: T + 10 * U }); }
  const edge = rough([[-30, T - 5 * U], [X(.2), T + 4 * U], [X(.5), T], [X(.8), T + 6 * U], [W + 30, T - 5 * U]], 6 * U, 4);
  await lay(svg(land(edge, 'url(#g)') + `<rect y="${T}" width="${W}" height="${H}" fill="url(#d)"/>`, lin('g', T, H, [[0, gl], [.4, m('#41456a', '#a19a98')], [1, m('#1c1e3c', '#5f5a68')]]) + rad('d', W / 2, g, F * .42, [[0, m('#6a5a68', '#cbb8a4'), .8], [1, m('#41456a', '#a19a98'), 0]], .5)), [24, 13, 7], { ang: (x, y) => .12 * Math.sin(x * .02 + y * .03), follow: .15, len: 3.6, vary: 8, tint: warm(7), y0: T - 8 * U, thr: 4, scaleY: (y) => .5 + dep(y) * .7 });
  // craters: a dark bowl, a bright far lip lit from the left
  const crater = (u, d, w) => { const x = X(u), y = T + (H - T) * d, s = w * (.35 + d * .75) * U, k = .26; for (let i = 0; i < 46; i++) { const a = R() * 6.28, q = Math.sqrt(R()) * .85, X2 = x + Math.cos(a) * s * q, Y2 = y + Math.sin(a) * s * k * q; stroke([[X2 - s * .16, Y2], [X2, Y2 + U], [X2 + s * .16, Y2]], s * .09, q < .5 || Math.cos(a) < 0 ? H3('#1d2040', '#6a6472') : H3('#33375c', '#928a8c'), { a: .7, vary: 8 }); } for (let i = 0; i < 44; i++) { const a = R() * 6.28, p = []; for (let j = 0; j < 4; j++) p.push([x + Math.cos(a + j * .14) * s * (1 + N() * .05), y + Math.sin(a + j * .14) * s * k * (1 + N() * .1)]); const lit = Math.cos(a) > -.2 && Math.sin(a) < .3 ? 1 : Math.sin(a) > .4 ? .6 : 0; if (!lit && R() < .5) continue; stroke(p, s * (.03 + R() * .05), lit === 1 ? H3('#9196b8', '#ebe2d2') : H3('#4c5076', '#b9b0a8'), { a: lit ? .62 * lit : .4, vary: 10, dry: .8 }); } };
  for (const q of [[.12, .05, 60], [.84, .06, 70], [.3, .02, 30], [.98, .26, 70], [-.02, .4, 84], [.95, .8, 60], [.06, .93, 60], [-.24, .15, 90], [1.24, .14, 90], [1.2, .7, 80], [-.22, .8, 80]]) crater(...q);
  const bl = []; for (let i = 0; i < 80 * W / F; i++) { const x = R() * W, y = T + 6 * U + R() * (H - T); if (away(x, y) > 1.05) bl.push([x, y, (1.6 + Math.pow(R(), 4) * 15) * (.5 + dep(y)) * U]); } bl.sort((a, b) => a[1] - b[1]);
  for (const [x, y, q] of bl) { foot(x + q * .9, y + q * .3, q * 1.3, H3('#14162e', '#57525f'), .45); for (const [n, col, o] of [[7, H3('#30345a', '#76707a'), .1], [5, H3('#5d628a', '#b2a9a4'), -.25], [3, H3('#b2b6d0', '#f7efe2'), -.5]]) for (let i = 0; i < n; i++) { const a = x + N() * q * .6 + o * q * .5, b = y - q * .25 + N() * q * .3 + o * q * .4; stroke([[a - q * .25, b + q * .08], [a, b], [a + q * .25, b + q * .08]], q * .36, col, { a: .92, vary: 8 }); } }
  return finish([X(.3), Y(.8), day ? 'rgba(255,240,220,.2)' : 'rgba(170,170,240,.12)']);
}

// Casino lounge: a dark green room, tall windows on the street, brass lamps.
async function sceneLounge(K) {
  const { W, H, g, ry, F, U, T, X, Y, R, N, m, H3, mix, day, c, hex, wob, warm, stroke, lay, f, rough, P, svg, lin, rad, dab, pick, dep, away, foot, finish } = K;
  const box = (x, y, w, h, col, o = '') => `<rect x="${f(x)}" y="${f(y)}" width="${f(w)}" height="${f(h)}" fill="${col}" ${o}/>`;
  const gold = m('#a8783c', '#d3a252'), gold2 = m('#e8b868', '#f4d48c'), wood = m('#3c1f19', '#74412b'), wood2 = m('#2b1613', '#5a2f20'), wood3 = m('#4a281d', '#84492f'), wT = Y(.74), by = T + 4 * U;
  const wins = [.02, .5, .98, -.46, 1.46].map((u) => [X(u) - F * .085, Y(.12), F * .17, Y(.6)]);
  // wall: green paper above, panels below
  await lay(svg(box(0, 0, W, H, 'url(#w)'), lin('w', 0, by, [[0, m('#0c1f1e', '#1d4a40')], [.7, m('#153530', '#2c6a58')], [1, m('#153530', '#2c6a58')]])), [26, 14], { ang: (x, y) => Math.PI / 2 + .15 * Math.sin(x * .02), follow: 0, len: 3.4, vary: 7, tint: warm(5), y1: by + 6, thr: 4 });
  // the paper's pattern: loose fans in a paler green
  for (let y = Y(-.02), r = 0; y < wT; y += 25 * U, r++) for (let x = (W / 2) % (34 * U) - 34 * U + (r % 2) * 17 * U; x < W + 20; x += 34 * U) for (const a of [-2.6, -2.1, -1.57, -1.04, -.54]) stroke([[x, y], [x + Math.cos(a) * 6 * U, y + Math.sin(a) * 6 * U], [x + Math.cos(a) * 12 * U, y + Math.sin(a) * 12 * U]], 1.5 * U, H3('#2a5a4c', '#5d9a7a'), { a: .34, vary: 10, dry: .7 });
  let b = ''; for (const [x, y, w, h] of wins) b += box(x - 7 * U, y - 7 * U, w + 14 * U, h + 14 * U, gold) + box(x, y, w, h, 'url(#n)');
  await lay(svg(b, lin('n', Y(.12), wT, [[0, m('#101a44', '#7fb0cc')], [.6, m('#2c2f66', '#dcdccc')], [1, m('#5c3f6a', '#f6d6a8')]])), [10, 5], { ang: () => Math.PI / 2, follow: .7, len: 2.6, vary: 8, y1: wT + 10, thr: 8, cover: 1.8 });
  // the town outside
  for (const [x, y, w, h] of wins) { for (let i = 0; i < 8; i++) { const bw = w / 7, hh = h * (.2 + R() * .42), bx = x + i * w / 8; stroke([[bx + bw / 2, y + h - 2], [bx + bw / 2, y + h - hh / 2], [bx + bw / 2, y + h - hh]], bw * 1.02, mix(H3('#0d1230', '#8f97a4'), H3('#24244e', '#bcb4ac'), R()), { vary: 7, dry: 0 }); for (let k = 0; k < (day ? 4 : 11); k++) dab(bx + bw * (.2 + R() * .6), y + h - R() * hh * .94, 2.1 * U, day ? [120, 132, 146] : pick([[255, 206, 110], [250, 160, 80], [255, 232, 180]]), { ang: 1.57, a: .85 }); }
    for (const q of [1 / 3, 2 / 3]) stroke([[x + w * q, y], [x + w * q, y + h / 2], [x + w * q, y + h]], 2.4 * U, hex(gold), { dry: 0 }); stroke([[x, y + h * .3], [x + w / 2, y + h * .3], [x + w, y + h * .3]], 2.4 * U, hex(gold), { dry: 0 }); }
  // curtains in heavy folds
  for (const [x, y, w, h] of wins) for (const d of [-1, 1]) { const x0 = d < 0 ? x - 26 * U : x + w + 26 * U; for (let i = 0; i < 34; i++) { const t = i / 33, a = x0 - d * t * 42 * U, fold = Math.sin(t * 19), col = fold > .45 ? H3('#9c3a30', '#c8553e') : fold > -.3 ? H3('#6a2026', '#96332e') : H3('#3a1019', '#5c1c20'), tie = 1 - .5 * t; stroke([[a, y - 14 * U], [a - d * 3 * U * t, y + h * .3], [x0 - d * t * 42 * U * tie * .8, y + h * .68], [x0 - d * t * 34 * U, by - 6 * U]], 3.4 * U, col, { vary: 12, dry: .25 }); } stroke([[x0 + d * 2 * U, y + h * .66], [x0 - d * 12 * U, y + h * .7], [x0 - d * 25 * U, y + h * .67]], 4 * U, hex(gold2), {}); }
  for (const [x, y, w] of wins) { for (let i = 0; i < 40; i++) { const t = i / 39, q = Math.sin(t * Math.PI * 3), a2 = x - 26 * U + t * (w + 52 * U), l = (17 + 9 * Math.abs(q)) * U; stroke([[a2, y - 14 * U], [a2 + 1.5 * U * Math.cos(t * 28), y - 14 * U + l * .5], [a2, y - 14 * U + l]], 4 * U, Math.sin(t * 40) > .3 ? H3('#9c3a30', '#c8553e') : Math.sin(t * 40) > -.4 ? H3('#6a2026', '#96332e') : H3('#3a1019', '#5c1c20'), { vary: 10, dry: .15 }); } stroke([[x - 34 * U, y - 15 * U], [x + w / 2, y - 16 * U], [x + w + 34 * U, y - 15 * U]], 5 * U, hex(gold), { dry: 0 }); stroke([[x - 34 * U, y - 16.6 * U], [x + w / 2, y - 17.4 * U], [x + w + 34 * U, y - 16.6 * U]], 1.6 * U, hex(gold2), {}); }
  // wainscot
  b = box(0, wT, W, by - wT, wood) + box(0, wT - 3 * U, W, 6 * U, wood3) + box(0, by - 8 * U, W, 8 * U, wood2); for (let x = W / 2 - Math.ceil(W / 2 / (58 * U)) * 58 * U + 5 * U; x < W; x += 58 * U) b += box(x, wT + 9 * U, 48 * U, by - wT - 24 * U, wood2) + box(x + 4 * U, wT + 13 * U, 40 * U, by - wT - 31 * U, wood3);
  await lay(svg(b), [7, 3.4, 2], { ang: () => 0, follow: .9, len: 3.4, vary: 9, tint: warm(7), y0: wT - 6 * U, y1: by + 4, cover: 1.8, thr: 7 });
  // floor: herringbone boards with a patterned rug under the table
  await lay(svg(box(0, by, W, H, 'url(#o)'), lin('o', by, H, [[0, m('#3d2018', '#8a5434')], [.5, m('#2d1713', '#6e3f28')], [1, m('#150a0b', '#3c2018')]])), [18, 9], { ang: () => 0, follow: 0, len: 4, vary: 10, tint: warm(10), y0: by, thr: 4, scaleY: (y) => .5 + dep(y) * .7 });
  // long boards running towards us, each its own brown
  { const vx = W / 2, vy = T - (H - T) * 1.1, n = 30, at2 = (q, y) => vx + q * (y - vy) / (H - vy); for (let i = -n; i <= n; i++) { const q = i * 27 * U; let y = by; while (y < H + 10) { const l = (H - by) * (.16 + R() * .3), y1 = Math.min(H + 12, y + l), tone = pick([H3('#4a271c', '#8f5836'), H3('#3a1d17', '#7a472c'), H3('#331813', '#6c3c25'), H3('#532d20', '#a0673f')]); for (let k = 0; k < 8; k++) { const o = (R() - .5) * 22 * U, u0 = y + R() * l * .6, u1 = Math.min(y1, u0 + l * .5); stroke([[at2(q + o, u0), u0], [at2(q + o, (u0 + u1) / 2), (u0 + u1) / 2], [at2(q + o, u1), u1]], (3 + dep(u0) * 7) * U, tone, { a: .5, vary: 12, dry: .6 }); } stroke([[at2(q - 13 * U, y1), y1], [at2(q, y1), y1], [at2(q + 13 * U, y1), y1]], (.8 + dep(y1)) * U, H3('#140a0b', '#3f2116'), { a: .55 }); y = y1; } const e = q + 13.5 * U; for (let j = 0; j < 6; j++) { const a2 = by + (H - by) * j / 6, b2 = by + (H - by) * (j + 1) / 6 + 6; stroke([[at2(e, a2), a2], [at2(e, (a2 + b2) / 2), (a2 + b2) / 2], [at2(e, b2), b2]], (.7 + dep(a2) * 1.2) * U, H3('#140a0b', '#3f2116'), { a: .6, vary: 5 }); } } }
  const cy = g + ry * .16, RX = F * .45, RY = ry * 1.3, el = (k, col) => `<ellipse cx="${W / 2}" cy="${f(cy)}" rx="${f(RX * k)}" ry="${f(RY * k)}" fill="${col}"/>`;
  for (let i = 0; i < 90; i++) { const a = R() * 6.28; stroke([[W / 2 + Math.cos(a) * RX * 1.02 - 14 * U, cy + 5 * U + Math.sin(a) * RY * 1.03], [W / 2 + Math.cos(a) * RX * 1.02 + 14 * U, cy + 5 * U + Math.sin(a) * RY * 1.03]], 7 * U, [16, 8, 10], { a: .35 }); }
  await lay(svg(el(1, gold) + el(.972, m('#4a1420', '#8c2c30')) + el(.86, gold) + el(.845, m('#0f2c30', '#1f5650')) + el(.8, m('#5a1a24', '#a23a36'))), [13, 7, 4], { ang: (x, y) => Math.atan2((y - cy) / RY, (x - W / 2) / RX) + Math.PI / 2, follow: .85, len: 3, vary: 11, tint: warm(8), y0: cy - RY - 6, y1: cy + RY + 6, cover: 1.8, thr: 7 });
  for (let i = 0; i < 56; i++) { const a = i / 56 * 6.283, q = .915, x = W / 2 + Math.cos(a) * RX * q, y = cy + Math.sin(a) * RY * q; for (const s of [0, 1.57]) stroke([[x - Math.cos(s) * 6 * U, y - Math.sin(s) * 3.4 * U], [x + Math.cos(s) * 6 * U, y + Math.sin(s) * 3.4 * U]], 2.4 * U, i % 2 ? hex(gold2) : H3('#2a6a60', '#5aa088'), { a: .85 }); }
  // brass wall lamps and the light they throw
  for (const u of [.26, .74, -.22, 1.22]) { const x = X(u), y = Y(.36); for (let i = 0; i < 260; i++) { const a = R() * 6.28, q = Math.pow(R(), .7), r = q * 74 * U, px = x + Math.cos(a) * r, py = y - 6 * U + Math.sin(a) * r * 1.1; if (py > wT) continue; const p = []; for (let j = 0; j < 4; j++) p.push([x + Math.cos(a + j * .14) * r, y - 6 * U + Math.sin(a + j * .14) * r * 1.1]); void px; stroke(p, (9 + R() * 12) * U, [226, 164, 78], { a: (day ? .08 : .13) * (1 - q), vary: 6, dry: .5, body: .5 }); }
    stroke([[x, y + 26 * U], [x, y + 14 * U], [x, y + 4 * U]], 4 * U, hex(gold), { dry: 0 }); stroke([[x - 6 * U, y + 26 * U], [x, y + 29 * U], [x + 6 * U, y + 26 * U]], 5 * U, hex(gold), {}); for (let i = 0; i < 20; i++) { const t = i / 19 - .5; stroke([[x + t * 13 * U, y - 13 * U], [x + t * 20 * U, y - 4 * U], [x + t * 27 * U, y + 5 * U]], 2.6 * U, mix([255, 238, 190], [240, 160, 74], Math.abs(t) * 1.5), { vary: 9, dry: .1 }); } stroke([[x - 14 * U, y + 6 * U], [x, y + 7 * U], [x + 14 * U, y + 6 * U]], 1.8 * U, hex(gold), {}); }
  // potted palms in the corners
  for (const [u, d, s] of [[-.075, .13, 1], [1.075, .13, 1], [.2, .015, .55], [.8, .015, .55]]) { const x = X(u), y = T + (H - T) * d, k = s * 62 * U; foot(x, y, k * .5, [14, 8, 10], .5); for (let i = 0; i < 12; i++) { const t = i / 11 - .5; stroke([[x + t * k * .62, y - k * .45], [x + t * k * .5, y - k * .2], [x + t * k * .42, y]], k * .07, mix(hex(gold2), hex(wood2), Math.min(1, Math.abs(t + .2) * 1.8)), { vary: 9, dry: 0 }); }
    for (let i = 0; i < 24; i++) { const a = -1.57 + N() * 1.5, l = k * (1 + R() * .7), p = []; for (let j = 0; j < 6; j++) { const t = j / 5; p.push([x + Math.cos(a) * l * t, y - k * .45 + Math.sin(a) * l * t + t * t * l * .42]); } stroke(p, k * .035, H3('#1b3a2a', '#3a6a3c'), {}); for (let j = 1; j < 6; j++) for (const e of [-1, 1]) for (const z of [0, .5]) { const q = p[j], o = p[j - 1], bx = o[0] + (q[0] - o[0]) * z, by2 = o[1] + (q[1] - o[1]) * z, L2 = k * .2; stroke([[bx, by2], [bx + Math.cos(a + e * .9) * L2 * .6, by2 + Math.sin(a + e * .9) * L2 * .6 + L2 * .15], [bx + Math.cos(a + e * .7) * L2, by2 + Math.sin(a + e * .7) * L2 + L2 * .4]], k * .034, pick([H3('#14301f', '#2f5a34'), H3('#24503a', '#4f8a48'), H3('#4a7a4e', '#93b858')]), { a: .92 }); } } }
  return finish([X(.5), Y(.4), 'rgba(255,196,120,.2)']);
}
