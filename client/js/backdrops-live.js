// What moves in the painted backdrops (backdrops.js): the light through the day, the moon in its real phase,
// and a few parts laid over the picture (snow, petals, sparks, the day's catches under the sea). The parts only
// move with transform and opacity, so the browser can hand them to the graphics chip.
// Part of Peiskos's client: plain scripts that index.html loads in order, sharing one global scope.
'use strict';

/** A random number source that gives the same scene every time. */
function bdRandom(seed) {
  let s = seed;
  return () => ((s = (s * 16807) % 2147483647) / 2147483647);
}

/**
 * The backdrop on screen: its id, the chosen sky showing in it (if any), the daylight on it, the sky layer it's in, the hearth (for the day's catches), and `frame`, the
 * painting's measures (backdropFrame), which the parts below are placed by.
 */
const bdLive = { id: null, sky: null, light: 1, layer: null, timer: 0, partsKey: '', hearth: null, catch: null, catchKey: '', frame: { ...backdropFrame('wide'), cut: 0 } };

/**
 * A moving part of a backdrop: a box at x,y, w×h in the painting's units, holding its own SVG drawn from 0,0.
 * `anim` names its motion (a class in style.css), `vars` tune it, and `op` is how much of it shows at this time
 * of day; parts that wouldn't show aren't made. `more` parts are left off small screens, and `go` parts (a
 * flash) only make sense moving, so they're left out when motion is reduced.
 */
function bdPart(x, y, w, h, svg, { anim = '', vars = '', op = 1, more = false, go = false, box = '', inner = null } = {}) {
  if (op < 0.03) return '';
  const { w: W, h: H } = bdLive.frame;
  const pc = (v, of) => `${((v / of) * 100).toFixed(3)}%`;
  const pos = `left:${pc(x, W)};top:${pc(y, H)};width:${pc(w, W)};height:${pc(h, H)};`;
  return `<div class="bd-part${more ? ' bd-more' : ''}${go ? ' bd-go' : ''}" style="${pos}${op < 0.99 ? `opacity:${op.toFixed(2)};` : ''}${box}"><div class="${anim}" style="${vars}">${inner ?? `<svg viewBox="0 0 ${w} ${h}">${svg}</svg>`}</div></div>`;
}
/** The vars for a part that crosses the whole scene sideways, starting off one edge: its own width is 100%. */
function bdCross(x, w, d, delay, leftward = false) {
  const from = (-(x + w) / w) * 100;
  const to = ((bdLive.frame.w - x) / w) * 100;
  return `--from:${(leftward ? to : from).toFixed(0)}%;--to:${(leftward ? from : to).toFixed(0)}%;--d:${d}s;--delay:${delay}s`;
}
const bdVars = (d, delay, more = '') => `--d:${d}s;--delay:${delay}s;${more}`;

/** A soft round glow. Each gets its own gradient id, since parts sit in the page itself. */
let bdHaloCount = 0;
function bdHalo(x, y, r, color, a) {
  const id = `bdp-h${++bdHaloCount}`;
  return `<radialGradient id="${id}"><stop offset="0" stop-color="${color}" stop-opacity="${a.toFixed(3)}"/><stop offset=".4" stop-color="${color}" stop-opacity="${(a * 0.45).toFixed(3)}"/><stop offset="1" stop-color="${color}" stop-opacity="0"/></radialGradient><circle cx="${x}" cy="${y}" r="${r}" fill="url(#${id})"/>`;
}

/** Stars that come and go, in two sets taking turns, down to height h of the sky. */
function bdTwinkles(t, h, seed, color = '#fff4e0') {
  const { w, Y } = bdLive.frame;
  return [0, 1].map((k) => {
    const rnd = bdRandom(seed + k);
    let s = '';
    for (let i = 0; i < 16; i++) s += `<circle cx="${(rnd() * w).toFixed(0)}" cy="${(rnd() ** 1.3 * Y(h)).toFixed(0)}" r="${(0.8 + rnd() * 0.8).toFixed(1)}" fill="${color}"/>`;
    return bdPart(0, 0, w, Y(h), s, { anim: 'bd-twinkle', vars: bdVars(4 + k * 1.5, -k * 2, '--lo:0'), op: t.night, more: k > 0 });
  }).join('');
}
/** A few birds flapping across by day: wings drawn twice, taking turns. */
function bdBirds(t, v, d, delay, color, leftward = false) {
  const { k, X, Y } = bdLive.frame;
  const up = (x, yy, s) => `M${x - 10 * s} ${yy - 4 * s}q${5 * s} -4 ${10 * s} 4q${5 * s} -8 ${10 * s} -4`;
  const down = (x, yy, s) => `M${x - 10 * s} ${yy + 3 * s}q${5 * s} 2 ${10 * s} -3q${5 * s} 5 ${10 * s} 3`;
  const flock = [[14, 20, 0.7], [40, 34, 0.55], [48, 8, 0.5], [74, 22, 0.65], [104, 38, 0.45]];
  const wings = (f) => `<path d="${flock.map(([x, yy, s]) => f(x, yy, s)).join('')}" stroke="${color}" stroke-width="2.2" fill="none" stroke-linecap="round"/>`;
  return bdPart(X(0.1), Y(v), 90 * k, 40 * k, '', { anim: 'bd-swim', vars: bdCross(X(0.1), 90 * k, d, delay, leftward), op: t.light, inner: `<svg viewBox="0 0 120 53"${leftward ? ' style="scale:-1 1"' : ''}><g class="bd-blink2" style="--d:.7s">${wings(up)}</g><g class="bd-blink2 bd-alt" style="--d:.7s;--delay:-.35s">${wings(down)}</g></svg>` });
}
/** Bits falling across the scene (snow, petals, leaves): each part a few of them, falling its height and drifting. */
function bdFalling(seed, n, draw, d0, d1, more = 0) {
  const { w, h, k } = bdLive.frame;
  const rnd = bdRandom(seed);
  let out = '';
  for (let i = 0; i < n; i++) {
    const d = d0 + rnd() * (d1 - d0);
    out += bdPart(rnd() * w, -60 * k, 45 * k, 60 * k, '', { inner: `<svg viewBox="0 0 60 80">${draw(rnd)}</svg>`, anim: 'bd-rise', vars: bdVars(d.toFixed(1), (-rnd() * d).toFixed(1), `--rise:${((h / (60 * k)) * 100 + 100).toFixed(0)}%;--dx:${(rnd() * 400 - 120).toFixed(0)}%`), more: i >= n - more });
  }
  return out;
}
/** Two flecks of paint, for snow, petals and leaves. */
const bdFleck = (rnd, color, rx, ry) => [[15, 15], [15, 45]].map(([x, y], i) => `<ellipse cx="${(x + rnd() * 30).toFixed(0)}" cy="${(y + rnd() * 20).toFixed(0)}" rx="${(rx * (1 - i * 0.25)).toFixed(1)}" ry="${(ry * (1 - i * 0.25)).toFixed(1)}" fill="${color(rnd)}" transform="rotate(${(rnd() * 180).toFixed(0)} 30 ${25 + i * 25})"/>`).join('');
const bdSnowfall = (seed, n) => bdFalling(seed, n, (rnd) => bdFleck(rnd, () => '#fbfdff', 3.4, 2.8), 14, 22, Math.round(n / 2));

/** The moon tonight, painted, with the dark part of its phase left out, and its light on the water below. */
function bdMoon(t) {
  const at = BACKDROP_SCENES[bdLive.id].moon;
  const op = dlClamp(t.moon.alt * 5) * dlClamp((t.night - 0.25) * 2);
  if (!at || !t.moon.up || op < 0.03) return '';
  const { k, X, Y, T, cut } = bdLive.frame, r = 24 * k;
  // Its highest point is always on screen, however much of the sky is cut off.
  const low = Y(at[2]), high = Math.min(low, Math.max(Y(at[3]), cut + r * 1.4));
  const x = X(at[0] + (at[1] - at[0]) * t.moon.x), y = low - (low - high) * t.moon.alt;
  const lit = dlLitPath(30, 30, 25, t.moon.phase);
  const disc = lit && `<clipPath id="bd-moon"><path d="${lit}"/></clipPath><g${t.south ? ' transform="translate(60 0) scale(-1 1)"' : ''}><image href="${artUrl('moon')}" width="60" height="60" clip-path="url(#bd-moon)"/></g>`;
  const glow = bdPart(x - r * 3, y - r * 3, r * 6, r * 6, '', { inner: `<svg viewBox="0 0 100 100">${bdHalo(50, 50, 50, '#e8e2c8', 0.34 * t.moon.lit)}</svg>`, op });
  const water = bdLive.id === 'fjord' ? [T - 44 * k, 56 * k] : bdLive.id === 'blossom' ? [Y(0.75), Y(0.27)] : null;
  return glow + bdPart(x - r, y - r, r * 2, r * 2, '', { inner: `<svg viewBox="0 0 60 60"><circle cx="30" cy="30" r="25" fill="#f4eedc" opacity=".08"/>${disc}</svg>`, op })
    + (water ? bdPart(x - 30 * k, water[0], 60 * k, water[1], '', { inner: `<img src="${artUrl('moonlight')}" alt="">`, anim: 'bd-pulse', vars: bdVars(3, 0, '--lo:.6'), op: op * t.moon.lit }) : '');
}

/** Bubbles, and light swaying down from the surface. */
function bdOceanParts(t) {
  const { X, Y, T, k, f } = bdLive.frame;
  const rnd = bdRandom(615);
  let out = '';
  for (let i = 0; i < 9; i++) {
    const d = (9 + rnd() * 7).toFixed(1), r = 5 + rnd() * 6;
    out += bdPart(X(rnd()), T + rnd() * 60 * k, 30 * k, 40 * k, '', { inner: `<svg viewBox="0 0 40 54"><circle cx="18" cy="34" r="${r.toFixed(1)}" fill="#e8fff8" fill-opacity=".12" stroke="#e8fff8" stroke-opacity=".7" stroke-width="1.6"/><circle cx="28" cy="14" r="${(r * 0.5).toFixed(1)}" fill="none" stroke="#e8fff8" stroke-opacity=".6" stroke-width="1.4"/></svg>`, anim: 'bd-rise', vars: bdVars(d, (-rnd() * d).toFixed(1), `--rise:${(-(T / (40 * k)) * 100).toFixed(0)}%;--dx:${(rnd() * 120 - 60).toFixed(0)}%`), more: i > 5 });
  }
  const ray = (u, w, d, delay) => bdPart(X(u), 0, f * w, Y(0.95), '', { inner: `<svg viewBox="0 0 100 100" preserveAspectRatio="none"><defs><linearGradient id="bd-ray" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#efffe8" stop-opacity=".34"/><stop offset="1" stop-color="#efffe8" stop-opacity="0"/></linearGradient></defs><path d="M44 0H60L100 100H20Z" fill="url(#bd-ray)"/></svg>`, anim: 'bd-pulse', vars: bdVars(d, delay, '--lo:.15'), op: 0.3 + t.light * 0.6 });
  return ray(0.24, 0.2, 7, 0) + ray(0.46, 0.16, 9, -3) + ray(0.6, 0.22, 8, -5) + out + (bdLive.catch ?? []).map((fish, i) => bdCatchPart(t, fish, i)).join('');
}
/** Sparks thrown up from the crater, and its glow coming and going. */
function bdVolcanoParts(t) {
  const { X, Y, k } = bdLive.frame;
  const x = X(0.6), y = Y(0.36), rnd = bdRandom(262);
  let out = bdPart(x - 130 * k, y - 120 * k, 260 * k, 220 * k, '', { inner: `<svg viewBox="0 0 100 85">${bdHalo(50, 46, 42, '#ff8a3a', 0.45)}</svg>`, anim: 'bd-pulse', vars: bdVars(2.6, 0, '--lo:.35'), op: 0.45 + t.night * 0.55 });
  for (let i = 0; i < 8; i++) {
    const d = (2.6 + rnd() * 2.4).toFixed(1);
    out += bdPart(x + (rnd() - 0.5) * 26 * k, y - 14 * k, 9 * k, 9 * k, '', { inner: `<svg viewBox="0 0 10 10"><ellipse cx="5" cy="5" rx="4" ry="2.6" fill="${i % 2 ? '#ffb24a' : '#ff7a2e'}" transform="rotate(${(rnd() * 180).toFixed(0)} 5 5)"/></svg>`, anim: 'bd-rise', vars: bdVars(d, (-rnd() * d).toFixed(1), `--rise:${(-500 - rnd() * 700).toFixed(0)}%;--dx:${((rnd() - 0.4) * 900).toFixed(0)}%`), more: i > 5 });
  }
  return out;
}
/** Stars, and now and then a meteor. */
function bdSpaceParts() {
  const { X, Y, k } = bdLive.frame;
  const meteor = (u, v, d, delay) => bdPart(X(u), Y(v), 90 * k, 54 * k, '', { inner: '<svg viewBox="0 0 90 54"><path d="M4 50L86 3" stroke="#fff6e0" stroke-width="2.4" stroke-linecap="round"/><path d="M4 50L40 29" stroke="#ffffff" stroke-width="3.4" stroke-linecap="round"/></svg>', anim: 'bd-meteor', vars: bdVars(d, delay), go: true });
  return bdTwinkles({ night: 1 }, 0.8, 303) + meteor(0.5, 0.06, 23, -6) + meteor(0.28, 0.2, 37, -30);
}
const bdLeafColors = ['#d99a35', '#efbf52', '#b9702a', '#f0d078'];

/** The parts over each painting, made for a time of day. */
const BACKDROP_PARTS = {
  hill: (t) => bdTwinkles(t, 0.7, 691),
  fjord: (t) => bdTwinkles(t, 0.4, 701) + bdMoon(t) + bdBirds(t, 0.2, 70, -20, '#2c3a4a'),
  pines: (t) => bdTwinkles(t, 0.5, 711, '#e8fbff') + bdMoon(t) + bdSnowfall(721, 24),
  cabin: (t) => bdTwinkles(t, 0.3, 731) + bdMoon(t) + (festive() ? '' : bdFalling(741, 12, (rnd) => bdFleck(rnd, (r) => dlMix(bdLeafColors[Math.floor(r() * 4)], '#3a3540', t.night * 0.6), 6, 3.4), 13, 20, 6)),
  dunes: (t) => bdTwinkles(t, 0.6, 751) + bdMoon(t) + bdBirds(t, 0.36, 80, -34, '#5a4034', true),
  blossom: (t) => bdTwinkles(t, 0.3, 761) + bdMoon(t) + bdFalling(771, 18, (rnd) => bdFleck(rnd, (r) => dlMix(['#f8cdd0', '#eeadba', '#fff0ea'][Math.floor(r() * 3)], '#5a4672', t.night * 0.5), 5, 3), 12, 20, 9),
  ocean: bdOceanParts,
  volcano: bdVolcanoParts,
  space: bdSpaceParts,
  lounge: () => '',
};

/* ---------------------------------------------------------------- The hearth's sky */

/** How strongly the painted stars show under each sky: a full moon drowns most of them. */
const SKY_STARS = { stars: 1, moon: 0.45, aurora: 0.7, meteors: 0.8 };

/** The chosen sky, painted: stars, and with them the full moon, the northern lights or shooting stars. */
function bdSky(sky) {
  const { shape, X, Y, k, cut } = bdLive.frame;
  const whole = (name, opacity, cls = '', vars = '') => `<img class="bd-over-pic ${cls}" src="${artUrl(`sky/${name}-${shape}`)}" alt="" style="opacity:${opacity};${vars}">`;
  let out = whole('stars', SKY_STARS[sky]) + bdTwinkles({ night: SKY_STARS[sky] }, 0.8, 303);
  if (sky === 'aurora') out += whole('aurora', 1, 'bd-pulse', bdVars(9, 0, '--lo:.65'));
  if (sky === 'moon') {
    const r = 46 * k, [u, v] = BACKDROP_SCENES[bdLive.id].full?.[shape] ?? [0.72, 0.25], x = X(u), y = Math.max(Y(v), cut + r * 1.1);
    out += bdPart(x - r * 4, y - r * 4, r * 8, r * 8, '', { inner: `<svg viewBox="0 0 100 100">${bdHalo(50, 50, 50, '#f4ecd0', 0.55)}</svg>` })
      + bdPart(x - r, y - r, r * 2, r * 2, '', { inner: `<img src="${artUrl('moon')}" alt="">` });
  }
  if (sky === 'meteors') {
    const meteor = (u, v, size, d, delay) => bdPart(X(u), Y(v), size * k, size * 0.61 * k, '', { inner: `<img src="${artUrl('sky/meteor')}" alt="">`, anim: 'bd-meteor', vars: bdVars(d, delay), go: true });
    // One hangs still, so there's a shooting star to see with motion turned down too.
    out += bdPart(X(0.8), Y(0.22), 120 * k, 73 * k, '', { inner: `<img src="${artUrl('sky/meteor')}" alt="">` })
      + meteor(0.56, 0.08, 130, 9, -2) + meteor(0.3, 0.2, 100, 13, -8) + meteor(0.9, 0.3, 90, 11, -5) + meteor(0.14, 0.06, 110, 17, -12);
  }
  return out;
}

/** What the sky leaves on the Fjord's water, which shows even where the mountains hide the sky itself. */
function bdSkyWater(sky) {
  if (bdLive.id !== 'fjord' || (sky !== 'moon' && sky !== 'aurora')) return '';
  const { shape, X, Y, T, k } = bdLive.frame;
  if (sky === 'moon') {
    return bdPart(X(BACKDROP_SCENES.fjord.full[shape][0]) - 40 * k, T - 50 * k, 80 * k, 62 * k, '', { inner: `<img src="${artUrl('moonlight')}" alt="">`, anim: 'bd-pulse', vars: bdVars(3, 0, '--lo:.6') });
  }
  const glow = (u, w, color, d, delay) => bdPart(X(u), Y(0.82), w * k, 44 * k, '', { inner: `<svg viewBox="0 0 100 40" preserveAspectRatio="none">${[6, 13, 19, 26, 33].map((y, i) => `<rect x="${(i * 17) % 34}" y="${y}" width="${66 - i * 6}" height="1.6" rx=".8" fill="${color}" opacity="${0.75 - i * 0.11}"/>`).join('')}</svg>`, anim: 'bd-pulse', vars: bdVars(d, delay, '--lo:.3') });
  return glow(0.26, 190, '#63e8a8', 7, 0) + glow(0.46, 150, '#8fb8e8', 9, -4) + glow(0.6, 170, '#63e8a8', 8, -2);
}

/* ---------------------------------------------------------------- Your catch of the day */

/** A fish from Fireside Angler as SVG, centred on 0,0 and len long, in its look from the game (see drawFish there). */
function bdAnglerFish(k, len, id = 'bdp') {
  const L = len;
  const n = (v) => +v.toFixed(1);
  const glow = k.glow ? bdHalo(0, 0, n(L * 0.62), k.glow, 0.5) : '';
  if (k.shape === 'eel') {
    const h = L * (k.h || 0.1);
    let spots = '';
    if (k.spots) for (let i = 0; i < 7; i++) spots += `<circle cx="${n(L * (0.3 - i * 0.1))}" cy="${n((i % 2 ? -1 : 1) * h * 0.2)}" r="${n(h * 0.12)}" fill="${k.spots}"/>`;
    return `${glow}<defs><linearGradient id="${id}-cg" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${k.body}"/><stop offset="1" stop-color="${k.belly}"/></linearGradient></defs>
      <path d="M${n(-L * 0.5)} 0Q${n(-L * 0.1)} ${n(-h * 1.1)} ${n(L * 0.3)} ${n(-h * 0.75)}L${n(L * 0.3)} ${n(h * 0.75)}Q${n(-L * 0.1)} ${n(h * 1.1)} ${n(-L * 0.5)} 0Z" fill="${k.fin}"/>
      <path d="M${n(L * 0.5)} 0Q${n(L * 0.45)} ${n(-h * 0.7)} ${n(L * 0.3)} ${n(-h * 0.6)}Q${n(-L * 0.1)} ${n(-h * 0.7)} ${n(-L * 0.48)} 0Q${n(-L * 0.1)} ${n(h * 0.7)} ${n(L * 0.3)} ${n(h * 0.6)}Q${n(L * 0.45)} ${n(h * 0.7)} ${n(L * 0.5)} 0Z" fill="url(#${id}-cg)"/>
      ${spots}<circle cx="${n(L * 0.4)}" cy="${n(-h * 0.15)}" r="${n(h * 0.14)}" fill="#111"/>`;
  }
  if (k.shape === 'ray') {
    return `${glow}<defs><radialGradient id="${id}-cg"><stop offset="0" stop-color="${k.belly}"/><stop offset="1" stop-color="${k.body}"/></radialGradient></defs>
      <rect x="${n(-L * 0.55)}" y="${n(-L * 0.012)}" width="${n(L * 0.4)}" height="${n(L * 0.024)}" fill="${k.fin}"/>
      <path d="M${n(L * 0.32)} 0Q${n(L * 0.05)} ${n(-L * 0.34)} ${n(-L * 0.02)} ${n(-L * 0.32)}Q${n(-L * 0.12)} ${n(-L * 0.05)} ${n(-L * 0.2)} 0Q${n(-L * 0.12)} ${n(L * 0.05)} ${n(-L * 0.02)} ${n(L * 0.32)}Q${n(L * 0.05)} ${n(L * 0.34)} ${n(L * 0.32)} 0Z" fill="url(#${id}-cg)"/>
      <circle cx="${n(L * 0.2)}" cy="${n(-L * 0.04)}" r="${n(L * 0.018)}" fill="#111"/><circle cx="${n(L * 0.2)}" cy="${n(L * 0.04)}" r="${n(L * 0.018)}" fill="#111"/>`;
  }
  const H = L * (k.h || 0.32);
  const body = `M${n(L * 0.5)} 0C${n(L * 0.38)} ${n(-H * 0.66)} ${n(-L * 0.26)} ${n(-H * 0.6)} ${n(-L * 0.42)} 0C${n(-L * 0.26)} ${n(H * 0.6)} ${n(L * 0.38)} ${n(H * 0.66)} ${n(L * 0.5)} 0Z`;
  let marks = '';
  if (k.stripes) for (let i = 0; i < 6; i++) marks += `<rect x="${n(L * (0.22 - i * 0.11))}" y="${n(-H)}" width="${n(L * 0.035)}" height="${n(H * 2)}" fill="${k.stripes}" opacity=".7"/>`;
  if (k.spots) for (let i = 0; i < 14; i++) marks += `<circle cx="${n(L * (0.3 - (i % 7) * 0.09))}" cy="${n(-H * (0.05 + (i > 6 ? 0.22 : 0)) + ((i * 37) % 9) * H * 0.015)}" r="${n(H * 0.055)}" fill="${k.spots}" opacity=".85"/>`;
  const dorsal = k.sail ? `M${n(-L * 0.2)} ${n(-H * 0.4)}Q${n(-L * 0.05)} ${n(-H * 1.25)} ${n(L * 0.16)} ${n(-H * 0.42)}Z` : `M${n(-L * 0.14)} ${n(-H * 0.42)}Q0 ${n(-H * 0.9)} ${n(L * 0.1)} ${n(-H * 0.44)}Z`;
  return `${glow}<defs><linearGradient id="${id}-cg" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${k.body}"/><stop offset=".55" stop-color="${k.body}"/><stop offset="1" stop-color="${k.belly}"/></linearGradient><clipPath id="${id}-cc"><path d="${body}"/></clipPath></defs>
    <path d="M${n(-L * 0.4)} 0L${n(-L * 0.58)} ${n(-H * 0.62)}Q${n(-L * 0.5)} 0 ${n(-L * 0.58)} ${n(H * 0.62)}Z${dorsal}M${n(-L * 0.08)} ${n(H * 0.42)}Q${n(-L * 0.02)} ${n(H * 0.78)} ${n(L * 0.06)} ${n(H * 0.42)}Z" fill="${k.fin}"/>
    <path d="${body}" fill="url(#${id}-cg)"/><g clip-path="url(#${id}-cc)">${marks}</g>
    <path d="M${n(L * 0.3)} ${n(-H * 0.32)}Q${n(L * 0.24)} 0 ${n(L * 0.3)} ${n(H * 0.32)}" stroke="rgba(0,0,0,.2)" stroke-width="${n(Math.max(1, L * 0.01))}" fill="none"/>
    <circle cx="${n(L * 0.38)}" cy="${n(-H * 0.1)}" r="${n(H * 0.11)}" fill="#fffaf3"/><circle cx="${n(L * 0.39)}" cy="${n(-H * 0.1)}" r="${n(H * 0.065)}" fill="#111"/>
    ${k.whiskers ? `<path d="M${n(L * 0.48)} ${n(H * 0.05)}Q${n(L * 0.56)} ${n(H * 0.4)} ${n(L * 0.5)} ${n(H * 0.7)}M${n(L * 0.47)} ${n(H * 0.02)}Q${n(L * 0.6)} ${n(H * 0.1)} ${n(L * 0.62)} ${n(H * 0.35)}" stroke="${k.fin}" stroke-width="${n(Math.max(1, L * 0.012))}" fill="none"/>` : ''}`;
}
/**
 * One of the hearth's best catches of the day swimming slowly across, bigger the better it was, with whose
 * it is under it. The six swim at different depths and speeds, every other one the other way; a narrow
 * screen shows the top three.
 */
function bdCatchPart(t, fish, i) {
  const { X, Y, k } = bdLive.frame;
  const L = (64 + fish.score * 0.45) * (fish.giant ? 1.2 : 1) * (i === 0 ? 1.1 : 1);
  const w = L * 1.4;
  const h = L * 0.62 + 30;
  const size = Math.max(k, 0.7); // still big enough to read whose it is on a phone
  const left = i % 2 === 1;
  const y = Y([0.42, 0.2, 0.6, 0.32, 0.68, 0.5][i] ?? 0.5); // in the open water above the sand the circle sits on
  const name = `${escapeHtml(fish.by)}'s ${escapeHtml(fish.name)}`;
  const flip = left ? ` transform="translate(${w.toFixed(0)} 0) scale(-1 1)"` : '';
  return bdPart(X(0.1), y, w * size, h * size, '', { inner: `<svg viewBox="0 0 ${w.toFixed(1)} ${h.toFixed(1)}"><g${flip}><g transform="translate(${(w / 2).toFixed(0)} ${(L * 0.36).toFixed(0)})"${t.night > 0.5 ? ' opacity=".9"' : ''}>${bdAnglerFish(fish.look, L, `bdc${i}`)}</g></g>
    <text x="${(w / 2).toFixed(0)}" y="${(h - 8).toFixed(0)}" text-anchor="middle" font-size="16" font-weight="700" fill="#f4fffb" stroke="#0d3a4c" stroke-width="3" stroke-opacity=".55" paint-order="stroke">${name}</text></svg>`,
  anim: 'bd-swim', vars: bdCross(X(0.1), w * size, 70 + i * 9, -(i * 17 + 5), left), more: i >= 3 });
}
/** Looks up the hearth's best catches of the day for Under the sea: when it's shown, every ten minutes, and after your own new best. */
async function backdropCatch(hearth) {
  if (hearth) bdLive.hearth = hearth;
  if (bdLive.id !== 'ocean' || !bdLive.hearth) return;
  const key = `${bdLive.hearth}|${Math.floor(Date.now() / 600000)}`; // every ten minutes
  if (bdLive.catchKey === key) return;
  bdLive.catchKey = key;
  let fish = [];
  try { fish = (await api(`/api/servers/${encodeURIComponent(bdLive.hearth)}/fishing/today`)).fish ?? []; } catch { return; }
  if (bdLive.id !== 'ocean' || JSON.stringify(fish) === JSON.stringify(bdLive.catch)) return;
  bdLive.catch = fish;
  bdLive.partsKey = '';
  backdropLiveTick();
}

/**
 * Puts a backdrop in the fire's sky layer, or takes it away (no layer). With a `sky` chosen it's night there,
 * with that sky behind the land (masked by art/sky/mask-…, which is where the painting's own sky shows).
 * It looks at the clock every two
 * minutes: the day picture fades over the night one as the light changes, and the moving parts are remade on
 * the hour or when day turns to night, since remaking them starts their motion over.
 */
function backdropLive(layer, id, hearth = null, sky = null) {
  clearInterval(bdLive.timer);
  Object.assign(bdLive, { id: layer ? id : null, sky, layer, timer: 0, partsKey: '', hearth, catch: null, catchKey: '' });
  $('.fire-ring-wrap')?.style.removeProperty('--lit');
  if (!layer) return;
  layer.innerHTML = '<div class="bd-stage"><div class="bd-sky"><img class="bd-pic" alt=""><img class="bd-pic bd-day" alt=""><div class="bd-warm"></div><div class="bd-over"></div></div><div class="bd-parts"></div></div><div class="bd-under"><img class="bd-pic" alt=""><img class="bd-pic bd-day" alt=""></div>';
  backdropFit();
  backdropLiveTick();
  bdLive.timer = setInterval(backdropLiveTick, 120000);
}
/** Lays the painting to the ring's size; called when that changes too (fireGroundLayout). */
function backdropFit() {
  const stage = bdLive.layer?.querySelector('.bd-stage');
  if (!stage) return;
  const box = bdLive.layer, ring = $('#fire-ring');
  // The layer reaches past the circle's space: up behind the top bar (head) and down behind the buttons.
  const wrap = $('.fire-ring-wrap'), head = -box.offsetTop, space = wrap.clientHeight || box.clientHeight;
  const g = head + (fireGround.geo ? ring.offsetTop + fireGround.geo.g : space * 0.67);
  const x = fireGround.geo ? ring.offsetLeft + fireGround.geo.W / 2 : box.clientWidth / 2;
  if (!box.clientWidth || !box.clientHeight) return;
  // Sized to the circle and the top bar, so the buttons don't zoom the painting in. What's left below is
  // the painting's foreground again, mirrored.
  const placed = backdropPlace(stage, x, g, box.clientWidth, head + space);
  const { left, top, width, height } = stage.style;
  Object.assign(bdLive.layer.querySelector('.bd-under').style, { left, width, height, top: `${parseFloat(top) + parseFloat(height)}px` });
  // What the top bar covers counts as cut off, so the moon and the like stay below it.
  const { shape } = placed, cut = placed.cut + head / (parseFloat(width) / backdropFrame(shape).w);
  if (shape === bdLive.frame.shape && stage.dataset.shape && Math.abs(cut - bdLive.frame.cut) < 8) return;
  stage.dataset.shape = shape;
  bdLive.frame = { ...backdropFrame(shape), cut };
  bdLive.partsKey = '';
  backdropLiveTick();
}
function backdropLiveTick() {
  const stage = bdLive.layer?.querySelector('.bd-stage');
  if (!stage) return backdropLive(null);
  if (document.hidden && bdLive.partsKey) return;
  const scene = BACKDROP_SCENES[bdLive.id];
  // A chosen sky makes it night whatever the hour; the hill with none is always at dusk.
  const now = daylight();
  const sky = bdLive.sky ? { ...now, light: 0, night: 1, warm: 0, moon: { ...now.moon, up: false } }
    : bdLive.id === 'hill' ? { ...now, light: 1, night: 0, warm: 0, moon: { ...now.moon, up: false } } : now;
  const light = Math.round(sky.light * 20) / 20;
  // How bright the names, seats and snow are: the evening glow is dim though its picture is the "day" one.
  bdLive.light = bdLive.id === 'hill' ? light * 0.3 : light;
  const [night, day, nightUnder, dayUnder] = bdLive.layer.querySelectorAll('.bd-pic');
  // Only the pictures that show are fetched: at noon that's just the day one.
  const show = (img, time, opacity) => {
    const src = artUrl(`fire/${bdLive.id}-${bdLive.frame.shape}-${time}`);
    if (opacity > 0 && img.getAttribute('src') !== src) img.src = src;
    img.style.opacity = opacity;
    img.hidden = opacity === 0;
  };
  for (const img of [night, nightUnder]) show(img, 'night', light < 1 ? 1 : 0);
  for (const img of [day, dayUnder]) show(img, 'day', light);
  stage.style.backgroundColor = dlMix(scene.night, scene.day, light);
  stage.querySelector('.bd-warm').style.opacity = ['ocean', 'space', 'lounge'].includes(bdLive.id) ? 0 : (sky.warm * 0.8).toFixed(2);
  bdLive.layer.closest('.fire-ring-wrap')?.style.setProperty('--lit', scene.always ? 1 : bdLive.light);
  bdLive.layer.closest('.fire-ring-wrap')?.style.setProperty('--daylight', light); // the hour, whatever the scene
  holidaySnowTone();
  const partsKey = [Math.round(sky.light * 8), sky.moon.up, Math.floor(sky.hour), festive()].join();
  const over = stage.querySelector('.bd-over');
  if (bdLive.sky && (partsKey !== bdLive.partsKey)) {
    const mask = `url("${artUrl(`sky/mask-${bdLive.id}-${bdLive.frame.shape}`)}")`;
    Object.assign(over.style, { maskImage: mask, webkitMaskImage: mask });
    over.innerHTML = bdSky(bdLive.sky);
  }
  if (partsKey !== bdLive.partsKey) { stage.querySelector('.bd-parts').innerHTML = BACKDROP_PARTS[bdLive.id](sky) + bdSkyWater(bdLive.sky) + holidayBackdropParts(bdLive.id); bdLive.partsKey = partsKey; }
  backdropCatch();
}
