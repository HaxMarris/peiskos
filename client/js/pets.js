// Pets that follow people around the hearth map and into cabins. The free ones are part of a look
// (LOOK_PARTS.pet on the server). A casino pet someone has out in a hearth follows them on that
// hearth's map instead, as it sits by their seat at its fires (extras.js).

// Small side-on sprites, facing right: one letter per pixel ('.' is empty), then two leg frames.
const HL_PETS = {
  cat: { c: { b: '#3d3d48', d: '#26262e', e: '#e9d36a', p: '#e79aa8' }, f: ['........b.b.', '........bbb.', 'b.......beb.', 'b.......bpb.', '.bbbbbbbbb..', '.bbbbbbbb...'], legs: ['.b.b...b.b..', 'b.b.....b.b.'] },
  dog: { c: { b: '#b07a44', d: '#6e4626', e: '#1d1410', n: '#1d1410' }, f: ['........bbb.', 'b......dbebb', 'b......dbbbn', '.bbbbbbbbb..', '.bbbbbbbbb..'], legs: ['.b.b...b.b..', 'b.b...b.b...'] },
  fox: { c: { o: '#e0702a', w: '#f4ead8', d: '#2a1a12', e: '#1d1410' }, f: ['.........o.o', '........oooo', 'oo......oeow', 'wo.oooooowwd', '..ooooooooo.', '...oooooo...'], legs: ['...d.d..d.d.', '..d.d..d.d..'] },
  bunny: { c: { w: '#ece4d6', p: '#e79aa8', e: '#1d1410' }, f: ['........w.w.', '........wpwp', '........w.w.', '.......wwww.', '.......wwew.', 'w.wwwwwwwww.', '.wwwwwwwww..'], legs: ['..w.w..w.w..', '.w.w..w.w...'] },
  axolotl: { c: { p: '#f2a3b6', g: '#d0507a', e: '#1d1410' }, f: ['........g..g', '........pppp', '........ppep', '..ppppppppp.', 'pppppppppp..'], legs: ['.p..p..p.p..', 'p..p..p.p...'] },
  owl: { c: { b: '#8a6a4a', w: '#e8dcc6', e: '#1d1410', y: '#e2b03a' }, f: ['...b....b...', '...bbbbbb...', '...bwewwe...', '...bbbybb...', '..bbwwwwbb..', '..bbwwwwbb..', '...bbbbbb...'], legs: ['....y..y....', '....y..y....'] },
};
const HL_PET_PICKS = [['none', 'None'], ['cat', 'Cat'], ['dog', 'Dog'], ['fox', 'Fox'], ['bunny', 'Bunny'], ['axolotl', 'Axolotl'], ['owl', 'Owl']];

// Where each pet is, in map pixels, keyed by its person's id; and drawn sprites, keyed by kind, frame and side.
const hlPetSpots = new Map();
const hlPetSprites = new Map();

/** The pet following someone on this hearth's map, or null. */
function petOf(userId) {
  const out = state.servers.get(hl.serverId)?.members?.find((m) => m.id === userId)?.pet;
  if (out && PIXEL_ART[out]) return out;
  const kind = lookOf(userId)?.pet;
  return HL_PETS[kind] ? kind : null;
}

/** A pet's picture as a canvas, with a dark outline like the people have. */
function petSprite(kind, frame, left) {
  const key = `${kind}|${frame}|${left}`;
  let c = hlPetSprites.get(key);
  if (c) return c;
  let rows, colors;
  if (HL_PETS[kind]) {
    const p = HL_PETS[kind];
    rows = [...p.f, p.legs[frame]];
    colors = p.c;
  } else {
    // Casino pets are drawn front-on, 16 by 16, with each row's left half mirrored.
    rows = PIXEL_ART[kind].map((half) => (half.length === 8 ? half + [...half].reverse().join('') : half));
    colors = PIXEL_COLORS;
  }
  const w = rows[0].length, h = rows.length;
  c = document.createElement('canvas');
  c.width = w + 2; c.height = h + 2;
  const g = c.getContext('2d');
  const each = (fn) => rows.forEach((row, y) => [...row].forEach((ch, x) => colors[ch] && fn(left ? w - 1 - x : x, y, colors[ch])));
  g.fillStyle = 'rgba(26,18,13,.85)';
  each((x, y) => { g.fillRect(x, y + 1, 3, 1); g.fillRect(x + 1, y, 1, 3); });
  each((x, y, col) => { g.fillStyle = col; g.fillRect(x + 1, y + 1, 1, 1); });
  hlPetSprites.set(key, c);
  return c;
}

/**
 * Moves each person's pet toward a spot just behind them. People are { id, x, y } in map pixels;
 * pets of anyone not in the list are dropped. A pet that falls far behind (through a door, after a
 * jump) appears beside its person.
 */
function petsStep(people, dt) {
  const T = HL_T, seen = new Set();
  for (const p of people) {
    const kind = petOf(p.id);
    if (!kind) continue;
    seen.add(p.id);
    let s = hlPetSpots.get(p.id);
    if (!s || s.kind !== kind) {
      s = { kind, x: p.x - T, y: p.y + 4, moving: false, left: false, side: -1, lastX: p.x };
      hlPetSpots.set(p.id, s);
    }
    // Stay on the side the person came from.
    if (Math.abs(p.x - s.lastX) > 0.3) s.side = p.x > s.lastX ? -1 : 1;
    s.lastX = p.x;
    const tx = p.x + s.side * 0.9 * T, ty = p.y + 4, dx = tx - s.x, dy = ty - s.y, d = Math.hypot(dx, dy);
    s.moving = d > 2.4;
    if (d > 6 * T) { s.x = tx; s.y = ty; continue; }
    const k = Math.min(1, dt * (d > 1.5 * T ? 6 : 3.5));
    s.x += dx * k; s.y += dy * k;
    if (Math.abs(dx) > 0.8) s.left = dx < 0;
  }
  for (const id of hlPetSpots.keys()) if (!seen.has(id)) hlPetSpots.delete(id);
}

/** True while a pet is still catching up, so a slowed-down map keeps drawing. */
function petsBusy() {
  for (const s of hlPetSpots.values()) if (s.moving) return true;
  return false;
}

/** Adds a drawing step for each pet to a list sorted back to front by y. */
function petsDraw(g, list, t) {
  for (const s of hlPetSpots.values()) {
    const step = s.moving ? Math.floor(t * 9) % 2 : 0;
    list.push({ y: s.y, d: () => {
      const img = petSprite(s.kind, step, s.left), x = Math.round(s.x - img.width / 2), y = Math.round(s.y);
      hlPx(g, 'rgba(0,0,0,.22)', x + 2, y - 1, img.width - 4, 2);
      g.drawImage(img, x, y - img.height + 1 - step);
    } });
  }
}
