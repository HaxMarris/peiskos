// Backdrops: painted scenes behind the fire, bought with chips in a hearth's casino (BACKDROPS in
// server/src/casino-items.ts). Each is four pictures in client/art/fire, wide and tall, by day and by night,
// painted by the scripts in art/. The picture is laid so the clearing in it is where the fire stands.
// Part of Peiskos's client: plain scripts that index.html loads in order, sharing one global scope.
'use strict';

const artUrl = (name) => `art/${name}.webp`;
/** A small painting used as an icon (art/icons.js). It's as big as the text round it, and says nothing to screen readers: name the thing beside it. */
const paintedIcon = (name) => `<img class="painted-icon" src="${artUrl(`icon/${name}`)}" alt="" draggable="false">`;

/**
 * The two shapes the scenes are painted in (SHAPES in art/pieces.js): w by h, the fire at height g with the
 * oval of seats ry deep, and f the width in the middle that every screen shows.
 */
const BACKDROP_SHAPES = { wide: { w: 1180, h: 700, g: 448, ry: 100, f: 790 }, tall: { w: 440, h: 760, g: 528, ry: 107, f: 440 } };

/**
 * The scenes. `day` and `night` are each picture's main color, shown until it has loaded. `moon` is where the
 * moon goes, for the ones with a sky it can cross: left, right, low and high, as parts of the shared width and
 * of the way down to the ground. `always` scenes look the same at any hour, so names and seats aren't dimmed.
 * `open` ones have a sky, so the hearth's chosen sky shows in them. `hill` isn't a background anyone picks:
 * it's where the sky is seen from with none, its day picture the evening glow. `full` is where the full moon
 * sky puts the moon (across and down, as for `moon`), where the painting's own shapes leave room for it.
 */
const BACKDROP_SCENES = {
  hill: { day: '#5c4480', night: '#111a44', open: true },
  fjord: { day: '#8a9a58', night: '#1b2c46', moon: [0.32, 0.68, 0.17, 0.07], open: true, full: { wide: [0.34, 0.2], tall: [0.78, 0.2] } },
  pines: { day: '#dfe2ea', night: '#2c4c70', moon: [0.36, 0.64, 0.34, 0.12], open: true },
  cabin: { day: '#a8a052', night: '#1a2430', moon: [0.3, 0.6, 0.24, 0.1], open: true, full: { wide: [0.38, 0.26], tall: [0.52, 0.24] } },
  dunes: { day: '#e0a158', night: '#3a3260', moon: [0.12, 0.88, 0.34, 0.1], open: true },
  blossom: { day: '#93b068', night: '#262a4a', moon: [0.4, 0.6, 0.2, 0.1], open: true, full: { wide: [0.3, 0.2], tall: [0.54, 0.2] } },
  ocean: { day: '#6fb4ac', night: '#12395f' },
  volcano: { day: '#75615c', night: '#2a141c', open: true },
  space: { day: '#85828c', night: '#2a2d50', open: true, full: { wide: [0.9, 0.3], tall: [0.2, 0.25] } },
  lounge: { day: '#5a3a28', night: '#33201c', always: true },
};

/** The picture in the picker, as a CSS background. */
const backdropCss = (id) => (BACKDROP_SCENES[id] ? `url("${artUrl(`fire/${id}-thumb`)}") center / cover no-repeat` : '');

/**
 * The painting's own measures, for placing things in it: X(u) across the shared width and Y(v) down to where
 * the ground starts (T), in the picture's units. k is how big things are drawn, 1 in the wide shape.
 */
function backdropFrame(shape) {
  const { w, h, g, ry, f } = BACKDROP_SHAPES[shape];
  const T = g - ry * 1.62;
  return { shape, w, h, g, T, f, k: f / 790, X: (u) => w / 2 + (u - 0.5) * f, Y: (v) => T * v };
}

/** Lays the painting under the ring: big enough to fill the space, with its clearing under the fire at gx,gy.
    Hands back which shape it used, and how much of the picture's top is cut off (in its own units). */
function backdropPlace(stage, gx, gy, w, h) {
  const shape = w / h < 0.95 ? 'tall' : 'wide';
  const p = BACKDROP_SHAPES[shape];
  const s = Math.max(gy / p.g, (h - gy) / (p.h - p.g), gx / (p.w / 2), (w - gx) / (p.w / 2));
  Object.assign(stage.style, { width: `${p.w * s}px`, height: `${p.h * s}px`, left: `${gx - (p.w * s) / 2}px`, top: `${gy - p.g * s}px` });
  return { shape, cut: Math.max(0, p.g - gy / s) };
}
