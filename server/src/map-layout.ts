// A hearth's own map layout (Hearthland 2.0): its size, where the fires, buildings and camp builds
// stand, the trees and other pieces, and the paths. Managers lay it out in the app's camp editor.
// A hearth without one gets the standard map (client/js/hearthland.js draws it, FIRE_SPOTS below).
import { HttpError } from './http.ts';

export const MAP_SIZES = { minW: 44, maxW: 96, minH: 30, maxH: 64 } as const;
/** Things that stand in one place on the standard map; a layout moves them by whole tiles. The boat moves with the lake. */
export const PLACES = ['lake', 'lodge', 'casino', 'tree', 'woodpile', 'cabin', 'garden', 'sauna', 'tower', 'flag'] as const;
/** Pieces a layout can put down anywhere, one per tile. */
export const ITEM_KINDS = ['tree', 'pine', 'rock', 'bush', 'flowers', 'lantern', 'bench', 'fence', 'plot'] as const;
export const MAX_ITEMS = 4000;
// Trail signs lead off the map: into the wilds (Ashwood, a game at the fire) or to another hearth's map.
export const MAX_TRAILS = 8;
export type TrailTo = 'wilds' | number;

type Place = (typeof PLACES)[number];
type ItemKind = (typeof ITEM_KINDS)[number];
type Item = [ItemKind, number, number] | ['trail', number, number, TrailTo];
export type Layout = {
  v: 1;
  w: number;
  h: number;
  /** How far each place stands from where it does on the standard map, in tiles. */
  at: Partial<Record<Place, [number, number]>>;
  /** Fire channel id -> the middle of its ring, in tiles (to a tenth of a tile). */
  fires: Record<string, [number, number]>;
  /** Pieces by kind and tile. A trail sign carries where it leads as a fourth entry. */
  items: Item[];
  paths: [number, number][];
};

/** Where the standard map puts a hearth's first fires, in its fire list's order, with each ring's radius (HL_SPOTS in hearthland.js). */
export const FIRE_SPOTS = [
  { x: 22.5, y: 16.5, r: 4.2 },
  { x: 9.5, y: 8.8, r: 3.3 },
  { x: 34.5, y: 22.5, r: 3.2 },
  { x: 20.5, y: 5.6, r: 3 },
  { x: 25, y: 25.2, r: 2.7 },
] as const;
/** A fire's ring radius on a laid-out map: by its place in the fire list, as on the standard map. */
export const ringOf = (i: number) => FIRE_SPOTS[i]?.r ?? 3;

const bad = (what: string) => new HttpError(400, `The map layout has ${what} Peiskos can't use.`);
const int = (v: unknown, lo: number, hi: number) => Number.isInteger(v) && (v as number) >= lo && (v as number) <= hi;

/**
 * A layout sent by an app, checked piece by piece. `fireIds` are the hearth's fires: a layout can
 * only place those. Repeats (two pieces on one tile, a path tile twice) keep the last.
 */
export function cleanLayout(raw: unknown, fireIds: Set<number>): Layout {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) throw bad('a shape');
  const r = raw as Record<string, unknown>;
  if (r.v !== 1) throw bad('a version');
  if (!int(r.w, MAP_SIZES.minW, MAP_SIZES.maxW) || !int(r.h, MAP_SIZES.minH, MAP_SIZES.maxH)) throw bad('a size');
  const w = r.w as number, h = r.h as number;

  const at: Layout['at'] = {};
  const rawAt = (r.at ?? {}) as Record<string, unknown>;
  if (typeof rawAt !== 'object' || Array.isArray(rawAt)) throw bad('places');
  for (const [k, v] of Object.entries(rawAt)) {
    if (!(PLACES as readonly string[]).includes(k)) throw bad('a place');
    if (!Array.isArray(v) || v.length !== 2 || !int(v[0], -w, w) || !int(v[1], -h, h)) throw bad('a place');
    if (v[0] || v[1]) at[k as Place] = [v[0], v[1]];
  }

  const fires: Layout['fires'] = {};
  const rawFires = (r.fires ?? {}) as Record<string, unknown>;
  if (typeof rawFires !== 'object' || Array.isArray(rawFires)) throw bad('fires');
  const tenth = (v: unknown, hi: number) => typeof v === 'number' && Math.abs(v * 10 - Math.round(v * 10)) < 1e-6 && v >= 1 && v <= hi - 1;
  for (const [k, v] of Object.entries(rawFires)) {
    if (!fireIds.has(Number(k))) throw bad('a fire');
    if (!Array.isArray(v) || v.length !== 2 || !tenth(v[0], w) || !tenth(v[1], h)) throw bad('a fire');
    fires[String(Number(k))] = [Math.round(v[0] * 10) / 10, Math.round(v[1] * 10) / 10];
  }

  if (!Array.isArray(r.items) || r.items.length > MAX_ITEMS) throw bad(Array.isArray(r.items) ? 'more pieces than' : 'pieces');
  const items = new Map<number, Item>();
  for (const it of r.items) {
    if (!Array.isArray(it) || !int(it[1], 0, w - 1) || !int(it[2], 0, h - 1)) throw bad('a piece');
    if (it[0] === 'trail') {
      if (it.length !== 4 || !(it[3] === 'wilds' || (Number.isInteger(it[3]) && it[3] > 0))) throw bad('a trail');
      items.set(it[2] * w + it[1], ['trail', it[1], it[2], it[3]]);
    } else {
      if (it.length !== 3 || !(ITEM_KINDS as readonly string[]).includes(it[0])) throw bad('a piece');
      items.set(it[2] * w + it[1], [it[0], it[1], it[2]]);
    }
  }
  if ([...items.values()].filter((it) => it[0] === 'trail').length > MAX_TRAILS) throw new HttpError(400, `A map can have up to ${MAX_TRAILS} trails.`);

  if (!Array.isArray(r.paths) || r.paths.length > w * h) throw bad('paths');
  const paths = new Map<number, [number, number]>();
  for (const p of r.paths) {
    if (!Array.isArray(p) || p.length !== 2 || !int(p[0], 0, w - 1) || !int(p[1], 0, h - 1)) throw bad('a path');
    paths.set(p[1] * w + p[0], [p[0], p[1]]);
  }

  return { v: 1, w, h, at, fires, items: [...items.values()], paths: [...paths.values()] };
}

/** A saved layout, or null if there's none or it no longer reads. */
export function readLayout(text: string | null | undefined): Layout | null {
  if (!text) return null;
  try {
    const l = JSON.parse(text) as Layout;
    return l && l.v === 1 && Number.isInteger(l.w) && Number.isInteger(l.h) ? l : null;
  } catch {
    return null;
  }
}
