/* Ashwood: a co-op trail out of camp, for up to four friends at a fire.

   Whoever starts it hosts: their app runs the monsters, bosses, fights and the story, and sends
   everyone the state about twelve times a second. Each player walks their own character on their
   own screen (so walking feels instant) and sends where they are; attacks and other actions go to the
   host, which decides what they hit. Peiskos's server only passes the messages on, except for gear:
   a drop is added to someone's bag by the server, and only when the game's host asks
   (server/src/ashwood.ts), so nobody can give themselves gear from their own app. */
'use strict';

const ITEMS = ASHWOOD_ITEMS;
const RAR = [['Common', '#cfc6b8'], ['Fine', '#8fdc78'], ['Rare', '#7cbcff'], ['Ember', '#ffa04a']];
const itemLine = (k) => {
  const it = ITEMS[k];
  if (it.slot === 'weapon') return `${it.kind === 'ranged' ? 'Ranged' : 'Melee'}, ${it.dmg} damage`;
  if (it.slot === 'look') return 'A hat for your look on the hearth map';
  return it.hp ? `+${it.hp} health` : it.speed ? 'Walk faster' : 'Kindle heals more';
};
const BOTS = [
  { name: 'Fern', weapon: 'staff', charm: 'resin', look: { skin: 3, hair: 0, hairStyle: 'long', top: 'sweater', topColor: 6, pants: 0, hat: 'none' } },
  { name: 'Bram', weapon: 'spear', charm: 'cloak', look: { skin: 0, hair: 4, hairStyle: 'spiky', top: 'jacket', topColor: 4, pants: 2, hat: 'beanie' } },
  { name: 'Wren', weapon: 'hatchet', charm: 'boots', look: { skin: 4, hair: 1, hairStyle: 'bun', top: 'tee', topColor: 3, pants: 3, hat: 'none' } },
];
const FACE = ['#ff9a4a', '#b28be0', '#6fc6cf', '#9ccf72', '#e0b04a', '#e0708a'];
const KINDS = {
  briar: { hp: 34, spd: 30, dmg: 8, r: 6, reach: 13, cd: 1.1, aggro: 82, loot: 0.12 },
  moth: { hp: 24, spd: 42, dmg: 7, r: 6, ranged: true, cd: 1.9, aggro: 95, loot: 0.15 },
  mossback: { hp: 340, spd: 17, dmg: 15, r: 13, reach: 22, cd: 2, aggro: 88, boss: 'Old Mossback', loot: 1 },
  wisp: { hp: 16, spd: 48, dmg: 11, r: 5, reach: 9, cd: 1, aggro: 500, loot: 0 },
  warden: { hp: 1600, spd: 10, dmg: 0, r: 16, aggro: 120, boss: 'The Hush Warden', loot: 1 },
};
const SEND_EVERY = 1 / 12; // the host's state, and each player's position, this often (seconds)

// ------------------------------------------------------------ state

let players = [], foes = [], shots = [], tells = [], drops = [], kindles = [], parts = [], floats = [];
let channel = null, quest = { birch: false, lantern: false, gloam: false, warden: false };
let time = 0, wipeT = 0, checkpoint = { x: CAMP.x, y: CAMP.y - 24 }, explored = new Uint8Array(MW * MH);
let started = false, over = false, fightOn = false, shake = 0, stick = null;
const cam = { x: CAMP.x - 192, y: CAMP.y - 120 };
let meId = null, save = null, events = [], sendT = 0, nextFoe = 1, nextDrop = 1, stats = new Map();
const pending = new Map(); // the host's drops not picked up yet: id -> { to, k }
let fillBots = true, carryOn = true, lastRoster = '';
const frame = document.getElementById('frame');
const ghost = mkPlayer(0, 'You', null, 'hatchet', 'cloak', false);
const you = () => players.find((p) => p.id === meId) ?? ghost;
const host = () => Peiskos.isHost;

function mkPlayer(id, name, look, weapon, charm, bot) {
  return { id, name, look: look ?? defaultLook(id), weapon, charm, bot, x: CAMP.x, y: CAMP.y - 24, tx: 0, ty: 0, hp: 100, downed: false, revive: 0, frozen: 0, thaw: 0, face: { x: 0, y: -1 }, atk: 0, swing: 0, swingA: 0, dodge: 0, dodgeCd: 0, kindleCd: 0, say: '', sayT: 0, path: [], pathT: 0, moving: false, hurt: 0, tp: 0, seenTp: 0 };
}
/** Someone with no look saved yet: the same one the hearth map gives them. */
function defaultLook(userId) {
  let h = (Number(userId) || 1) * 2654435761 >>> 0;
  const next = (n) => { h = Math.imul(h ^ (h >>> 15), 2246822519) >>> 0; return h % n; };
  const hair = ['short', 'long', 'bun', 'spiky'], tops = ['tee', 'hoodie', 'jacket', 'sweater'];
  return { skin: next(6), hairStyle: hair[next(4)], hair: next(8), top: tops[next(4)], topColor: next(9), pants: next(4), hat: 'none' };
}
const maxHp = (p) => 100 + (ITEMS[p.charm]?.hp || 0);
const speedOf = (p) => 64 * (1 + (ITEMS[p.charm]?.speed || 0));
const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
const up = (p) => !p.downed;
const able = (p) => !p.downed && p.frozen <= 0;
const humans = () => players.filter((p) => !p.bot);

function foe(k, tx, ty, scale = 1) {
  const d = KINDS[k], hp = Math.round(d.hp * scale);
  return { n: nextFoe++, k, d, x: tx * T, y: ty * T, hx: tx * T, hy: ty * T, hp, max: hp, aggro: false, cd: 1 + Math.random(), hurt: 0, wind: 0, t: Math.random() * 9, kb: { x: 0, y: 0 }, stomp: 5, summoned: 0, freezeCd: 6, cycle: 2.5, phase: 0 };
}

/** A new run of the trail (host). Carrying on starts with the stones you've already lit. */
function newRun(steps) {
  const n = Math.max(1, players.length), scale = 0.4 + 0.15 * Math.min(4, n);
  foes = [
    ...[[30, 40], [35, 41], [37, 35], [29, 36], [34, 43], [39, 39]].map(([x, y]) => foe('briar', x, y, scale)),
    ...[[25, 31], [20, 30], [27, 33.5]].map(([x, y]) => foe('briar', x, y, scale)),
    ...[[10, 26], [15, 32], [6, 33]].map(([x, y]) => foe('briar', x, y, scale)),
    foe('mossback', 10, 30.5, scale),
    ...[[47, 28], [50, 22], [54, 26], [57, 23], [52, 18], [58, 19]].map(([x, y]) => foe('moth', x, y, scale)),
    foe('warden', 32, 8.4, scale),
  ];
  shots = []; tells = []; kindles = []; drops = []; pending.clear();
  quest = { birch: false, lantern: false, gloam: false, warden: false };
  for (const s of steps) if (s in quest && s !== 'warden') quest[s] = true;
  WAY.forEach((w) => { w.lit = quest[w.id]; });
  CHEST.open = quest.lantern;
  if (quest.lantern) foes = foes.filter((e) => e.k !== 'mossback');
  gateOpen = WAY.every((w) => w.lit); gateBurn = 0;
  const lit = [...WAY].reverse().find((w) => w.lit);
  checkpoint = lit ? { x: lit.x, y: lit.y + 18 } : { x: CAMP.x, y: CAMP.y - 24 };
  channel = null; time = 0; wipeT = 0; over = false; fightOn = false;
  stats = new Map();
  players.forEach((p, i) => placeAt(p, checkpoint, i));
  for (const p of players) p.hp = maxHp(p);
}
// Spread wide enough that the four name tags above their heads don't run into each other.
function placeAt(p, spot, i) { p.x = spot.x + ((i % 4) - 1.5) * 22; p.y = spot.y + (i % 2) * 12; p.path = []; p.tp++; p.downed = false; p.frozen = 0; }
const stat = (id) => { if (!stats.has(id)) stats.set(id, { dmg: 0, downs: 0, helps: 0 }); return stats.get(id); };

// ------------------------------------------------------------ effects, here and on everyone's screen

/** Something to show: on the host it happens here and goes out with the next state. */
function emit(ev) { if (host()) { events.push(ev); show(ev); } }
function show(ev) {
  const [kind, a, b, c, d, e] = ev;
  if (kind === 'f') floats.push({ x: a, y: b, text: c, c: d, t: 0.9 });
  else if (kind === 'b') burst(a, b, c, d, e);
  else if (kind === 't') { if (b == null || b === meId) toast(a); }
  else if (kind === 's') { const p = players.find((q) => q.id === a); if (p) { p.say = b; p.sayT = 2.4; } }
  else if (kind === 'k') { if (Math.hypot(you().x - a, you().y - b) < 140) shake = Math.min(5, shake + 2); }
}
function burst(x, y, c, n = 8, sp = 50) { if (Peiskos.lowPower) return; for (let i = 0; i < n; i++) { const a = Math.random() * 6.28, v = sp * (0.4 + Math.random()); parts.push({ x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v - 20, t: 0.5 + Math.random() * 0.3, c }); } }
const toastEl = document.getElementById('toast');
let toastT = 0;
function toast(text, s = 2.8) { toastEl.textContent = text; toastEl.classList.add('on'); toastT = s; }
const say = (p, text) => emit(['s', p.id, text]);

// ------------------------------------------------------------ combat (host)

function attack(p) {
  if (p.atk > 0 || !able(p)) return;
  const w = ITEMS[p.weapon] ?? ITEMS.hatchet; p.atk = w.cd;
  const range = w.kind === 'ranged' ? w.reach : w.reach + 22;
  let best = null, bd = range;
  for (const e of foes) { if (e.hp <= 0) continue; const d = dist(p, e) - e.d.r; if (d < bd) { bd = d; best = e; } }
  let ax = p.face.x, ay = p.face.y;
  if (best) { const d = Math.hypot(best.x - p.x, (best.y - 6) - (p.y - 8)) || 1; ax = (best.x - p.x) / d; ay = ((best.y - 6) - (p.y - 8)) / d; p.face = { x: ax, y: ay }; }
  if (w.kind === 'ranged') { shots.push({ x: p.x + ax * 6, y: p.y - 9, vx: ax * 170, vy: ay * 170, dmg: w.dmg, t: w.reach / 170, from: p, kind: 'ember' }); return; }
  p.swing = 0.16; p.swingA = Math.atan2(ay, ax);
  for (const e of foes) {
    if (e.hp <= 0) continue;
    const dx = e.x - p.x, dy = (e.y - 6) - (p.y - 8), d = Math.hypot(dx, dy);
    if (d - e.d.r > w.reach) continue;
    const da = Math.abs(((Math.atan2(dy, dx) - p.swingA + 9.42) % 6.283) - 3.14);
    if (da > 1.05 && d > 10) continue;
    hitFoe(e, w.dmg * (Math.random() < 0.12 ? 2 : 1), p, dx / (d || 1), dy / (d || 1));
  }
}
function hitFoe(e, dmg, p, nx, ny) {
  e.hp -= dmg; e.hurt = 0.12; e.aggro = true;
  if (e.k !== 'warden') { e.kb.x += nx * (e.d.boss ? 30 : 90); e.kb.y += ny * (e.d.boss ? 30 : 90); }
  if (p) stat(p.id).dmg += dmg;
  emit(['f', Math.round(e.x), Math.round(e.y - 18 - e.d.r), String(Math.round(dmg)), dmg >= 18 ? '#ffd36a' : '#fff4e4']);
  emit(['b', Math.round(e.x), Math.round(e.y - 6), e.k === 'moth' ? '#c9b8e8' : e.k === 'warden' || e.k === 'wisp' ? '#cfeffc' : '#7fae4a', 4, 40]);
  if (e.hp <= 0) killFoe(e);
}
function killFoe(e) {
  emit(['b', Math.round(e.x), Math.round(e.y - 6), e.k === 'warden' ? '#e8fbff' : '#cfa86a', e.d.boss ? 40 : 12, e.d.boss ? 90 : 60]);
  if (e.k === 'mossback') emit(['t', 'Old Mossback is down. The chest is yours to open.']);
  // Each person's drops are their own: rolled for each of you, and only you see yours.
  for (const h of humans()) {
    if (e.k === 'warden') { dropFor(h, 'hushbreaker', e.x - 10, e.y); dropFor(h, 'crown', e.x + 10, e.y); continue; }
    if (Math.random() >= e.d.loot) continue;
    const pool = e.k === 'mossback' ? ['frostaxe', 'stone'] : ['spear', 'staff', 'boots', 'resin', 'stone', 'frostaxe'];
    dropFor(h, pool[Math.floor(Math.random() * pool.length)], e.x, e.y);
  }
  if (e.k === 'warden') { quest.warden = true; progress('warden'); win(); }
}
function dropFor(h, k, x, y) {
  const id = nextDrop++, d = { id, x: Math.round(x + (Math.random() - 0.5) * 12), y: Math.round(y + (Math.random() - 0.5) * 8), k };
  pending.set(id, { to: h.id, k });
  if (h.id === meId) drops.push({ ...d, t: 0 });
  else Peiskos.send(h.id, { t: 'drop', ...d });
}
/** A drop was picked up: the server adds it to their bag. */
function grant(id, from) {
  const d = pending.get(id);
  if (!d || d.to !== from) return;
  pending.delete(id);
  const tell = (msg) => { if (from === meId) gotDrop(msg); else Peiskos.send(from, { t: 'got', ...msg }); };
  Peiskos.api('/api/ashwood/drop', 'POST', { userId: from, item: d.k })
    .then(() => tell({ k: d.k }), (err) => tell({ k: d.k, error: err.message }));
}
function progress(step) { Peiskos.api('/api/ashwood/progress', 'POST', { step }).catch(() => {}); }
function hurtPlayer(p, dmg) {
  if (p.downed || p.dodge > 0) return;
  p.hp -= dmg; p.hurt = 0.2;
  emit(['f', Math.round(p.x), Math.round(p.y - 26), '-' + Math.round(dmg), '#ff8a7a']);
  if (p.hp <= 0) {
    p.hp = 0; p.downed = true; p.frozen = 0; p.revive = 0; stat(p.id).downs++;
    if (p.bot) say(p, ["I'm down!", 'Help, I\'m down', 'Down! Someone grab me'][players.indexOf(p) % 3]);
  }
}
function roll(p) {
  if (p.dodgeCd > 0 || !able(p)) return false;
  p.dodge = 0.26; p.dodgeCd = 1.1; p.rollDir = { x: p.face.x, y: p.face.y };
  return true;
}
function kindle(p) {
  if (p.kindleCd > 0 || !able(p)) return;
  p.kindleCd = 18;
  kindles.push({ x: Math.round(p.x), y: Math.round(p.y + 2), t: 6, heal: ITEMS[p.charm]?.heal ? 12 : 7 });
  if (p.bot) say(p, 'Fire down, heal up.');
}
/** E: light a waystone or open the chest, for whoever pressed it. */
function use(p) {
  if (!able(p)) return;
  const near = (x, y, r) => Math.hypot(p.x - x, p.y - y) < r;
  for (const w of WAY) if (!w.lit && near(w.x, w.y, 34) && !channel) {
    channel = { w, p: 0, waves: 0 };
    emit(['t', 'Everyone stand at the stone. More of you light it faster.']);
    const b = players.find((q) => q.bot && able(q)); if (b) say(b, 'Everyone on the stone!');
    return;
  }
  if (!CHEST.open && near(CHEST.x, CHEST.y, 30)) {
    if (foes.some((e) => e.k === 'mossback' && e.hp > 0)) return emit(['t', 'Old Mossback is guarding it.', p.id]);
    CHEST.open = true; quest.lantern = true; progress('lantern');
    emit(['t', 'You have the lantern. The cave east of the path is no longer pitch dark.']);
  }
}

// ------------------------------------------------------------ computer friends (host)

function botThink(p) {
  if (!able(p)) return null;
  const leaders = humans().filter(up), lead = leaders.sort((a, b) => dist(p, a) - dist(p, b))[0] ?? humans()[0] ?? p;
  const needy = players.filter((q) => q !== p && (q.downed || q.frozen > 0)).sort((a, b) => dist(p, a) - dist(p, b))[0];
  if (needy && dist(p, needy) < 260) return { x: needy.x + 4, y: needy.y + 6, stop: 9 };
  for (const t of tells) if (Math.hypot(p.x - t.x, p.y - t.y) < t.r + 6) { const d = Math.hypot(p.x - t.x, p.y - t.y) || 1; return { x: p.x + (p.x - t.x) / d * 40, y: p.y + (p.y - t.y) / d * 40, stop: 2, direct: true }; }
  const i = players.indexOf(p);
  if (channel) return { x: channel.w.x + Math.cos(i * 2.1) * 20, y: channel.w.y + 10 + Math.sin(i * 2.1) * 10, stop: 6 };
  const w = ITEMS[p.weapon];
  let tgt = null, td = 1e9;
  for (const e of foes) { if (e.hp <= 0) continue; if (!e.aggro && dist(e, lead) > 100 && dist(e, p) > 70) continue; const d = dist(e, p); if (d < td && dist(e, lead) < 200) { td = d; tgt = e; } }
  if (tgt) {
    if (w.kind === 'ranged') { if (td < w.reach - 10) attack(p); if (td < 50) return { x: p.x + (p.x - tgt.x), y: p.y + (p.y - tgt.y), stop: 2, direct: true }; if (td > 95) return { x: tgt.x, y: tgt.y, stop: 80 }; return null; }
    if (td < w.reach + tgt.d.r + 6) attack(p);
    return { x: tgt.x - (tgt.x > p.x ? 1 : -1) * (tgt.d.r + 6), y: tgt.y + (i - 2) * 6, stop: Math.max(4, w.reach - 6) };
  }
  const upNow = players.filter(up);
  if (p.kindleCd <= 0 && upNow.reduce((s, q) => s + q.hp / maxHp(q), 0) / upNow.length < 0.55 && foes.some((e) => e.aggro && e.hp > 0)) kindle(p);
  const ang = Math.atan2(-lead.face.y, -lead.face.x) + (i - 2) * 0.9;
  return { x: lead.x + Math.cos(ang) * 22, y: lead.y + Math.sin(ang) * 16, stop: 14 };
}
function botMove(p, goal, dt) {
  p.moving = false;
  if (!goal) return;
  const d = Math.hypot(goal.x - p.x, goal.y - p.y);
  if (d < goal.stop) { p.path = []; return; }
  let tx = goal.x, ty = goal.y;
  if (!goal.direct && d > 30) {
    p.pathT -= dt;
    if (p.pathT <= 0 || !p.path.length) { p.path = findPath(p.x, p.y, goal.x, goal.y); p.pathT = 0.5; }
    while (p.path.length && Math.hypot(p.path[0].x - p.x, p.path[0].y - p.y) < 6) p.path.shift();
    if (p.path.length) { tx = p.path[0].x; ty = p.path[0].y; }
  }
  const dd = Math.hypot(tx - p.x, ty - p.y) || 1, sp = speedOf(p) * (d > 90 ? 1.15 : 1) * dt;
  const ox = p.x, oy = p.y;
  move(p, (tx - p.x) / dd * sp, (ty - p.y) / dd * sp);
  p.moving = Math.abs(p.x - ox) + Math.abs(p.y - oy) > 0.01;
  if (p.moving) p.face = { x: (tx - p.x) / dd, y: (ty - p.y) / dd };
  // Stuck far behind: catch up, as if walking in from off screen.
  const lead = humans()[0];
  if (lead && dist(p, lead) > 420 && !channel) { p.x = lead.x - 10; p.y = lead.y + 10; p.path = []; }
}

// ------------------------------------------------------------ monsters (host)

function foeThink(e, dt) {
  e.t += dt; e.hurt -= dt; e.cd -= dt;
  move(e, e.kb.x * dt, e.kb.y * dt, Math.min(6, e.d.r)); e.kb.x *= 0.85; e.kb.y *= 0.85;
  if (e.k === 'warden') return wardenThink(e, dt);
  let tgt = null, td = 1e9;
  for (const p of players) if (up(p)) { const d = dist(p, e); if (d < td) { td = d; tgt = p; } }
  if (!e.aggro && tgt && td < e.d.aggro) { e.aggro = true; if (e.k === 'mossback') { const b = players.find((q) => q.bot); if (b) say(b, 'Big one! Watch the stomp.'); } }
  if (e.aggro && (!tgt || Math.hypot(e.x - e.hx, e.y - e.hy) > 260 || td > 220)) e.aggro = false;
  if (!e.aggro) {
    const d = Math.hypot(e.hx - e.x, e.hy - e.y);
    if (d > 4) move(e, (e.hx - e.x) / d * e.d.spd * dt, (e.hy - e.y) / d * e.d.spd * dt, Math.min(6, e.d.r));
    else e.hp = Math.min(e.max, e.hp + e.max * 0.2 * dt);
    return;
  }
  const dx = tgt.x - e.x, dy = tgt.y - e.y, d = Math.hypot(dx, dy) || 1;
  if (e.k === 'moth') {
    const want = d > 70 ? 1 : d < 45 ? -1 : 0;
    move(e, (dx / d * want + Math.sin(e.t * 3) * 0.7) * e.d.spd * dt, (dy / d * want + Math.cos(e.t * 2.3) * 0.7) * e.d.spd * dt, 3);
    if (e.cd <= 0) { e.cd = e.d.cd; shots.push({ x: e.x, y: e.y - 12, vx: dx / d * 75, vy: dy / d * 75, dmg: e.d.dmg, t: 2, kind: 'dust' }); }
    return;
  }
  if (e.k === 'mossback') {
    e.stomp -= dt;
    if (e.stomp <= 0) { e.stomp = 6; tells.push({ x: e.x, y: e.y, r: 38, t: 1.1, max: 1.1, dmg: 20, kind: 'stomp', owner: e }); }
  }
  if (e.wind > 0) { e.wind -= dt; if (e.wind <= 0 && d < e.d.reach + 8) hurtPlayer(tgt, e.d.dmg); return; }
  if (d > e.d.reach) move(e, dx / d * e.d.spd * dt, dy / d * e.d.spd * dt, Math.min(6, e.d.r));
  else if (e.cd <= 0) { e.cd = e.d.cd; if (e.k === 'wisp') { hurtPlayer(tgt, e.d.dmg); emit(['b', Math.round(e.x), Math.round(e.y - 6), '#cfeffc', 14]); e.hp = 0; } else e.wind = 0.32; }
}
function wardenThink(e, dt) {
  const live = players.filter(up);
  const inArena = live.filter((p) => Math.hypot(p.x - e.hx, p.y - e.hy) < 130);
  if (!e.aggro) {
    if (inArena.length) { e.aggro = true; fightOn = true; emit(['t', 'The Hush Warden wakes.']); const b = players.find((q) => q.bot); if (b) say(b, "That's a big one. Spread out."); }
    return;
  }
  if (!inArena.length) { e.aggro = false; fightOn = false; e.hp = e.max; e.summoned = 0; e.phase = 0; e.x = e.hx; e.y = e.hy; tells = tells.filter((t) => t.owner !== e); return; }
  // Drift toward the middle of the party, but stay on the ice.
  const mx = inArena.reduce((s, p) => s + p.x, 0) / inArena.length, my = inArena.reduce((s, p) => s + p.y, 0) / inArena.length;
  const gx = e.hx + Math.max(-60, Math.min(60, mx - e.hx)), gy = e.hy + Math.max(-20, Math.min(25, my - e.hy - 30));
  const d = Math.hypot(gx - e.x, gy - e.y); if (d > 3) { e.x += (gx - e.x) / d * e.d.spd * dt; e.y += (gy - e.y) / d * e.d.spd * dt; }
  const f = e.hp / e.max;
  if ((f < 0.66 && e.summoned === 0) || (f < 0.33 && e.summoned === 1)) {
    e.summoned++; const n = 2 + e.summoned;
    for (let i = 0; i < n; i++) { const a = i / n * 6.28, w = foe('wisp', 0, 0); w.x = e.x + Math.cos(a) * 30; w.y = e.y + Math.sin(a) * 20 + 10; w.aggro = true; foes.push(w); }
    emit(['t', 'Frost wisps. Break them before they reach you.']);
  }
  e.freezeCd -= dt; e.cycle -= dt;
  if (e.cycle > 0) return;
  e.cycle = f < 0.25 ? 1.5 : 2.3;
  const free = live.filter((p) => p.frozen <= 0);
  if (e.freezeCd <= 0 && free.length >= 2) {
    e.freezeCd = 11;
    const p = free[Math.floor(Math.random() * free.length)];
    p.frozen = 7; p.thaw = 0;
    emit(['t', `${p.name} is frozen. Stand next to them to break the ice.`]);
    emit(['t', 'You are frozen. A friend standing next to you breaks the ice.', p.id]);
    if (p.bot) say(p, "I'm stuck in ice!");
    return;
  }
  e.phase++;
  if (e.phase % 2) for (const p of live) tells.push({ x: p.x, y: p.y, r: 24, t: 1.15, max: 1.15, dmg: 24, kind: 'slam', owner: e });
  else {
    const n = 16, off = Math.random() * 0.4;
    for (let i = 0; i < n; i++) { const a = off + i / n * 6.283; shots.push({ x: e.x, y: e.y - 14, vx: Math.cos(a) * 62, vy: Math.sin(a) * 62, dmg: 12, t: 3, kind: 'shard' }); }
  }
}

// ------------------------------------------------------------ the host's step

function simulate(dt) {
  time += dt;
  for (const p of players) { if (p === you()) continue; p.atk -= dt; p.swing -= dt; p.dodgeCd -= dt; p.kindleCd -= dt; p.hurt -= dt; if (p.dodge > 0) p.dodge -= dt; }
  for (const p of players) { if (p.frozen > 0) p.frozen -= dt; }
  for (const p of players) if (p.bot) botMove(p, botThink(p), dt);
  // Helping friends up and breaking the ice: stand next to them.
  for (const p of players) {
    const helpers = players.filter((q) => q !== p && able(q) && dist(q, p) < 22);
    if (p.downed) {
      if (helpers.length) {
        p.revive += dt * helpers.length;
        if (p.revive >= 2.2) { p.downed = false; p.hp = Math.round(maxHp(p) * 0.4); p.revive = 0; helpers.forEach((h) => stat(h.id).helps++); emit(['f', Math.round(p.x), Math.round(p.y - 26), 'Up!', '#8fdc78']); if (p.bot) say(p, 'Thanks.'); }
      } else p.revive = Math.max(0, p.revive - dt * 0.5);
    }
    if (p.frozen > 0 && helpers.length) { p.thaw += dt * helpers.length; if (p.thaw >= 1.4) { p.frozen = 0; helpers.forEach((h) => stat(h.id).helps++); emit(['b', Math.round(p.x), Math.round(p.y - 10), '#e8fbff', 14]); } }
  }
  for (const e of foes) if (e.hp > 0) foeThink(e, dt);
  foes = foes.filter((e) => e.hp > 0 || e.k === 'warden');
  for (const s of shots) {
    s.t -= dt; s.x += s.vx * dt; s.y += s.vy * dt;
    if (s.kind !== 'shard' && solidAt(Math.floor(s.x / T), Math.floor((s.y + 8) / T))) s.t = 0;
    if (s.kind === 'ember') { for (const e of foes) if (e.hp > 0 && Math.hypot(e.x - s.x, e.y - 8 - s.y) < e.d.r + 5) { hitFoe(e, s.dmg, s.from, s.vx / 170, s.vy / 170); s.t = 0; break; } }
    else for (const p of players) if (up(p) && Math.hypot(p.x - s.x, p.y - 9 - s.y) < 7) { hurtPlayer(p, s.dmg); s.t = 0; break; }
  }
  shots = shots.filter((s) => s.t > 0);
  for (const t of tells) {
    t.t -= dt;
    if (t.t <= 0) { for (const p of players) if (Math.hypot(p.x - t.x, p.y - t.y) < t.r) hurtPlayer(p, t.dmg); emit(['b', Math.round(t.x), Math.round(t.y), t.kind === 'stomp' ? '#a08a5a' : '#dff6ff', 16, 70]); emit(['k', Math.round(t.x), Math.round(t.y)]); }
  }
  tells = tells.filter((t) => t.t > 0 && t.owner.hp > 0);
  for (const k of kindles) { k.t -= dt; for (const p of players) if (up(p) && Math.hypot(p.x - k.x, p.y - k.y) < 40) p.hp = Math.min(maxHp(p), p.hp + k.heal * dt); }
  kindles = kindles.filter((k) => k.t > 0);
  if (channel) {
    const w = channel.w, n = players.filter((p) => able(p) && Math.hypot(p.x - w.x, p.y - w.y) < 46).length;
    channel.p = Math.max(0, channel.p + (n ? 0.045 * n : -0.05) * dt);
    if ((channel.waves === 0 && channel.p > 0.25) || (channel.waves === 1 && channel.p > 0.6)) {
      channel.waves++;
      for (let i = 0; i < 3; i++) { const a = Math.random() * 6.28, f = foe(w.foe, 0, 0, 0.4 + 0.15 * Math.min(4, players.length)); f.x = w.x + Math.cos(a) * 90; f.y = w.y + Math.sin(a) * 70; for (let k = 0; k < 20 && blocked(f.x, f.y); k++) { f.x = w.x + (Math.random() - 0.5) * 140; f.y = w.y + (Math.random() - 0.5) * 100; } f.hx = w.x; f.hy = w.y; f.aggro = true; foes.push(f); }
      emit(['t', 'The Hush pushes back. Hold the stone.']);
    }
    if (channel.p >= 1) {
      w.lit = true; quest[w.id] = true; progress(w.id); checkpoint = { x: w.x, y: w.y + 18 }; channel = null;
      for (const p of players) if (up(p)) p.hp = maxHp(p);
      emit(['b', Math.round(w.x), Math.round(w.y - 20), '#ffb15a', 40, 90]);
      if (WAY.every((x) => x.lit)) { gateOpen = true; gateBurn = 2; emit(['t', 'Both waystones burn. The brambles at Frostfall are gone.']); }
      else emit(['t', `${w.name} lit. If everyone falls, you all wake here.`]);
    }
  }
  if (gateBurn > 0) gateBurn -= dt;
  // Everyone down: back to the last stone you lit.
  if (players.length && players.every((p) => p.downed)) {
    wipeT += dt;
    if (wipeT > 2) {
      wipeT = 0;
      players.forEach((p, i) => { placeAt(p, checkpoint, i); p.hp = maxHp(p); });
      channel = null; tells = []; shots = [];
      emit(['t', 'Everyone woke at the last fire you lit.']);
    }
  } else wipeT = 0;
  sendT -= dt;
  if (sendT <= 0) { sendT = SEND_EVERY; Peiskos.send('all', packState()); events = []; }
}

// ------------------------------------------------------------ messages

const r1 = (v) => Math.round(v * 10) / 10;
function packState() {
  return {
    t: 'st',
    p: players.map((p) => [p.id, Math.round(p.x), Math.round(p.y), Math.ceil(p.hp), maxHp(p), p.downed ? 1 : 0, p.frozen > 0 ? 1 : 0, r1(p.downed ? p.revive / 2.2 : p.thaw / 1.4), r1(p.face.x), r1(p.face.y), p.swing > 0 ? r1(p.swingA) : null, p.weapon, p.moving ? 1 : 0, p.tp, p.dodge > 0 ? 1 : 0, p.charm]),
    f: foes.filter((e) => e.hp > 0).map((e) => [e.n, e.k, Math.round(e.x), Math.round(e.y), Math.ceil(e.hp), e.max, e.hurt > 0 ? 1 : 0, e.wind > 0 ? 1 : 0, e.aggro ? 1 : 0]),
    s: shots.map((s) => [Math.round(s.x), Math.round(s.y), Math.round(s.vx), Math.round(s.vy), s.kind, r1(s.t)]),
    l: tells.map((t) => [Math.round(t.x), Math.round(t.y), t.r, r1(t.t), t.max, t.kind]),
    k: kindles.map((k) => [k.x, k.y, r1(k.t)]),
    w: WAY.map((w) => (w.lit ? 1 : 0)), ch: channel ? [WAY.indexOf(channel.w), r1(channel.p)] : null,
    c: CHEST.open ? 1 : 0, g: gateOpen ? 1 : 0, q: ASHWOOD_STEPS.filter((s) => quest[s]), cp: [checkpoint.x, checkpoint.y], fo: fightOn ? 1 : 0,
    e: events,
  };
}
/** A player's copy takes in the host's state. Your own position stays yours unless the host moved you. */
function applyState(m) {
  const seen = new Set();
  for (const [id, x, y, hp, max, dn, fr, rv, fx, fy, sw, weapon, mv, tp, dg, charm] of m.p) {
    let p = players.find((q) => q.id === id);
    if (!p) { const r = roster.get(id); p = mkPlayer(id, r?.name ?? nameOf(id), r?.look, weapon, charm, !!r?.bot); p.x = x; p.y = y; players.push(p); }
    seen.add(id);
    Object.assign(p, { hp, downed: !!dn, revive: dn ? rv * 2.2 : 0, thaw: fr ? rv * 1.4 : 0, weapon, charm });
    p.frozen = fr ? Math.max(p.frozen, 0.5) : 0;
    if (p.id === meId) {
      if (tp !== p.seenTp) { p.x = x; p.y = y; p.seenTp = tp; }
    } else {
      p.tx = x; p.ty = y; p.moving = !!mv; p.face = { x: fx, y: fy }; p.dodge = dg ? 0.1 : 0;
      if (sw != null && p.swing <= 0) { p.swing = 0.16; p.swingA = sw; }
      if (Math.hypot(p.x - x, p.y - y) > 120) { p.x = x; p.y = y; }
    }
  }
  players = players.filter((p) => seen.has(p.id));
  const order = m.p.map((r) => r[0]);
  players.sort((a, b) => order.indexOf(a.id) - order.indexOf(b.id));
  const byN = new Map(foes.map((e) => [e.n, e]));
  foes = m.f.map(([n, k, x, y, hp, max, hurt, wind, aggro]) => {
    const e = byN.get(n) ?? { n, k, d: KINDS[k], x, y, t: Math.random() * 9, kb: { x: 0, y: 0 } };
    Object.assign(e, { tx: x, ty: y, hp, max, hurt: hurt ? 0.12 : e.hurt ?? 0, wind: wind ? 0.2 : 0, aggro: !!aggro });
    return e;
  });
  shots = m.s.map(([x, y, vx, vy, kind, t]) => ({ x, y, vx, vy, kind, t }));
  tells = m.l.map(([x, y, r, t, max, kind]) => ({ x, y, r, t, max, kind, owner: { hp: 1 } }));
  kindles = m.k.map(([x, y, t]) => ({ x, y, t }));
  m.w.forEach((lit, i) => { WAY[i].lit = !!lit; });
  channel = m.ch ? { w: WAY[m.ch[0]], p: m.ch[1] } : null;
  CHEST.open = !!m.c;
  if (m.g && !gateOpen) gateBurn = 2;
  gateOpen = !!m.g;
  for (const s of ASHWOOD_STEPS) quest[s] = m.q.includes(s);
  checkpoint = { x: m.cp[0], y: m.cp[1] }; fightOn = !!m.fo;
  for (const ev of m.e) show(ev);
}

// The people in the game, with their names and looks (sent when it changes, not with every state).
const roster = new Map(); // id -> { name, look, bot }
function sendRoster() {
  const list = players.map((p) => ({ id: p.id, name: p.name, look: p.look, bot: p.bot }));
  const key = JSON.stringify(list);
  if (key === lastRoster) return;
  lastRoster = key;
  takeRoster(list);
  Peiskos.send('all', { t: 'roster', list, started, fill: fillBots, carry: carryOn });
}
function takeRoster(list) {
  roster.clear();
  for (const r of list) roster.set(r.id, { name: String(r.name ?? 'Player').slice(0, 24), look: r.look && typeof r.look === 'object' ? r.look : null, bot: !!r.bot });
  for (const p of players) { const r = roster.get(p.id); if (r) { p.name = r.name; if (r.look) p.look = r.look; } }
  renderParty();
  if (!started) renderLobby();
}
/** Computer friends fill the empty spots, if the host wants them: four in all. */
function fitBots() {
  const want = fillBots ? Math.max(0, 4 - humans().length) : 0;
  let bots = players.filter((p) => p.bot);
  while (bots.length > want) { players.splice(players.indexOf(bots.pop()), 1); }
  for (let i = 0; bots.length < want && i < BOTS.length; i++) {
    const b = BOTS[i];
    if (players.some((p) => p.id === 'bot' + i)) continue;
    const p = mkPlayer('bot' + i, b.name, b.look, b.weapon, b.charm, true);
    p.hp = maxHp(p); placeAt(p, checkpoint, players.length);
    players.push(p); bots = players.filter((q) => q.bot);
  }
}
/** The host keeps the players in step with who's in the game. */
function syncPlayers() {
  const ids = new Set(Peiskos.players.map((p) => p.id));
  players = players.filter((p) => p.bot || ids.has(p.id));
  for (const pl of Peiskos.players) if (!players.some((p) => p.id === pl.id)) {
    const p = mkPlayer(pl.id, nameOf(pl.id), null, 'hatchet', 'cloak', false);
    p.hp = maxHp(p); placeAt(p, checkpoint, players.length);
    players.push(p);
  }
  fitBots();
  sendRoster();
}

Peiskos.on('msg', (from, m) => {
  if (host()) {
    const p = players.find((q) => q.id === from);
    if (!p) return;
    if (m.t === 'hi' || m.t === 'gear') {
      if (ITEMS[m.weapon]?.slot === 'weapon') p.weapon = m.weapon;
      if (ITEMS[m.charm]?.slot === 'charm') { const f = p.hp / maxHp(p); p.charm = m.charm; p.hp = Math.round(maxHp(p) * f); }
      if (m.look && typeof m.look === 'object') p.look = m.look;
      if (m.t === 'hi' && started) Peiskos.send(from, { t: 'go' });
      sendRoster();
    } else if (m.t === 'pos') {
      if (!able(p) || !Number.isFinite(m.x) || !Number.isFinite(m.y)) return;
      p.x = Math.max(0, Math.min(MW * T, m.x)); p.y = Math.max(0, Math.min(MH * T, m.y));
      p.moving = !!m.m;
      if (Number.isFinite(m.fx) && Number.isFinite(m.fy)) p.face = { x: m.fx, y: m.fy };
    } else if (m.t === 'act' && started && !over) {
      if (m.a === 'atk') attack(p);
      else if (m.a === 'roll') roll(p);
      else if (m.a === 'kindle') kindle(p);
      else if (m.a === 'use') use(p);
    } else if (m.t === 'pick') grant(Number(m.id), from);
    return;
  }
  if (from !== Peiskos.hostId) return;
  if (m.t === 'st') applyState(m);
  else if (m.t === 'roster') { takeRoster(Array.isArray(m.list) ? m.list : []); fillBots = !!m.fill; carryOn = !!m.carry; if (m.started && !started) go(); renderLobby(); }
  else if (m.t === 'go') go();
  else if (m.t === 'lobby') { started = false; over = false; endEl.hidden = true; renderLobby(); }
  else if (m.t === 'drop' && ITEMS[m.k]) drops.push({ id: m.id, x: m.x, y: m.y, k: m.k, t: 0 });
  else if (m.t === 'got') gotDrop(m);
  else if (m.t === 'win') showWin(m.stats);
});
function gotDrop(m) {
  if (m.error) return toast(m.error);
  loadSave().then(() => toast(`${ITEMS[m.k]?.name ?? 'It'} is in your bag. Press I to use it.`));
}
Peiskos.on('players', () => { if (host()) syncPlayers(); });

// ------------------------------------------------------------ your save

function loadSave() {
  return Peiskos.api('/api/ashwood/save').then((s) => {
    save = s;
    const me = you();
    me.weapon = save.weapon; me.charm = save.charm;
    if (save.look) me.look = save.look;
    renderGear(); if (!bagEl.hidden) renderBag();
  }, () => {});
}
function sendGear() {
  const me = you();
  if (host()) sendRoster();
  else Peiskos.send(Peiskos.hostId, { t: 'gear', weapon: me.weapon, charm: me.charm });
}

// ------------------------------------------------------------ input

const keys = new Set();
const KEYMAP = { arrowup: 'u', w: 'u', arrowdown: 'd', s: 'd', arrowleft: 'l', a: 'l', arrowright: 'r', d: 'r' };
function act(a) {
  const me = you();
  if (!started || over || !able(me)) return;
  if (a === 'roll') { if (!roll(me)) return; }
  if (a === 'atk') { if (me.atk > 0) return; me.atk = (ITEMS[me.weapon] ?? ITEMS.hatchet).cd; }
  if (a === 'kindle') { if (me.kindleCd > 0) return; me.kindleCd = 18; }
  if (host()) { if (a === 'atk') { me.atk = 0; attack(me); } else if (a === 'kindle') { me.kindleCd = 0; kindle(me); } else if (a === 'use') use(me); return; }
  // A swing shows at once here; the host decides what it hit.
  if (a === 'atk' && ITEMS[me.weapon]?.kind !== 'ranged') { me.swing = 0.16; me.swingA = Math.atan2(me.face.y, me.face.x); }
  Peiskos.send(Peiskos.hostId, { t: 'act', a });
}
addEventListener('keydown', (e) => {
  if (!started || over) return;
  const k = e.key.toLowerCase();
  if (k === 'i') { toggleBag(); e.preventDefault(); return; }
  if (!bagEl.hidden) { if (k === 'escape') toggleBag(); return; }
  if (KEYMAP[k]) { keys.add(KEYMAP[k]); e.preventDefault(); }
  if (k === ' ' || k === 'j') { act('atk'); e.preventDefault(); }
  if (k === 'shift' || k === 'k') act('roll');
  if (k === 'q') act('kindle');
  if (k === 'e') act('use');
});
addEventListener('keyup', (e) => { const k = KEYMAP[e.key.toLowerCase()]; if (k) keys.delete(k); });
addEventListener('blur', () => keys.clear());
frame.addEventListener('pointerdown', (e) => {
  if (!started || e.target !== cv) return;
  frame.focus();
  const r = frame.getBoundingClientRect();
  if (e.pointerType !== 'mouse' && e.clientX - r.left < r.width * 0.55) { stick = { id: e.pointerId, x: e.clientX, y: e.clientY, dx: 0, dy: 0 }; frame.setPointerCapture(e.pointerId); }
  else act('atk');
});
frame.addEventListener('pointermove', (e) => { if (stick && e.pointerId === stick.id) { stick.dx = e.clientX - stick.x; stick.dy = e.clientY - stick.y; } });
const endStick = (e) => { if (stick && e.pointerId === stick.id) stick = null; };
frame.addEventListener('pointerup', endStick); frame.addEventListener('pointercancel', endStick);
const onBtn = (id, f) => document.getElementById(id).addEventListener('click', () => { f(); frame.focus(); });
onBtn('bAtk', () => act('atk')); onBtn('bDodge', () => act('roll')); onBtn('bKindle', () => act('kindle')); onBtn('bUse', () => act('use')); onBtn('bBag', () => { if (started) toggleBag(); });

/** Your own walking, on every copy: you move at once, and the host hears where you are. */
let posT = 0;
function walk(dt) {
  const me = you();
  me.atk -= dt; me.swing -= dt; me.dodgeCd -= dt; me.kindleCd -= dt; me.hurt -= dt;
  me.moving = false;
  if (!able(me)) return;
  let mx = (keys.has('r') ? 1 : 0) - (keys.has('l') ? 1 : 0), my = (keys.has('d') ? 1 : 0) - (keys.has('u') ? 1 : 0);
  if (stick) { const l = Math.hypot(stick.dx, stick.dy); if (l > 10) { mx = stick.dx / l; my = stick.dy / l; } }
  const l = Math.hypot(mx, my);
  if (me.dodge > 0) { me.dodge -= dt; move(me, me.rollDir.x * 170 * dt, me.rollDir.y * 170 * dt); me.moving = true; }
  else if (l) { mx /= l; my /= l; me.face = { x: mx, y: my }; const ox = me.x, oy = me.y; move(me, mx * speedOf(me) * dt, my * speedOf(me) * dt); me.moving = ox !== me.x || oy !== me.y; }
  posT -= dt;
  if (!host() && posT <= 0) { posT = SEND_EVERY; Peiskos.send(Peiskos.hostId, { t: 'pos', x: Math.round(me.x), y: Math.round(me.y), m: me.moving ? 1 : 0, fx: r1(me.face.x), fy: r1(me.face.y) }); }
  // Your drops: walk over them to pick them up.
  for (const d of drops) if (Math.hypot(me.x - d.x, me.y - d.y) < 14) {
    d.got = true;
    if (host()) grant(d.id, meId); else Peiskos.send(Peiskos.hostId, { t: 'pick', id: d.id });
  }
  drops = drops.filter((d) => !d.got);
}

// ------------------------------------------------------------ bag

const bagEl = document.getElementById('bag'), itemsEl = document.getElementById('items');
function toggleBag() { bagEl.hidden = !bagEl.hidden; keys.clear(); if (!bagEl.hidden) { renderBag(); itemsEl.querySelector('button')?.focus(); } else frame.focus(); }
function renderBag() {
  const me = you();
  if (!save) { itemsEl.textContent = "Your bag couldn't be loaded."; return; }
  itemsEl.innerHTML = '';
  save.bag.forEach((k, n) => {
    const it = ITEMS[k];
    if (!it) return;
    const on = me.weapon === k || me.charm === k || (k === 'crown' && save.look?.hat === 'frost');
    const row = el('div', 'it' + (on ? ' on' : ''));
    const name = el('b', '', it.name); name.style.color = RAR[it.rar][1];
    const useBtn = el('button', '', on ? 'Using' : 'Use'); useBtn.type = 'button';
    useBtn.disabled = on || it.slot === 'look';
    if (it.slot === 'look') useBtn.textContent = 'Wear it in Your look';
    useBtn.addEventListener('click', () => equip(k));
    const drop = el('button', 'alt', 'Throw away'); drop.type = 'button';
    drop.disabled = on || it.drop === 'start' || it.slot === 'look';
    drop.addEventListener('click', () => discard(n));
    row.append(name, useBtn, el('small', '', `${RAR[it.rar][0]}. ${itemLine(k)}`), drop);
    itemsEl.append(row);
  });
}
function equip(k) {
  const it = ITEMS[k];
  Peiskos.api('/api/ashwood/save', 'PUT', it.slot === 'weapon' ? { weapon: k } : { charm: k }).then((s) => {
    save = s;
    const me = you(), f = me.hp / maxHp(me);
    me.weapon = s.weapon; me.charm = s.charm; me.hp = Math.round(maxHp(me) * f);
    renderBag(); renderGear(); sendGear();
  }, (err) => toast(err.message));
}
function discard(n) {
  Peiskos.api('/api/ashwood/save', 'PUT', { discard: n, item: save.bag[n] }).then((s) => { save = s; renderBag(); }, (err) => toast(err.message));
}
document.getElementById('bagClose').addEventListener('click', toggleBag);

// ------------------------------------------------------------ each frame

function frameStep(dt) {
  const me = you();
  if (started && bagEl.hidden) walk(dt);
  if (host() && started && !over) simulate(dt);
  if (!host()) {
    // Everyone else glides toward where the host last saw them.
    const f = Math.min(1, dt * 12);
    for (const p of players) if (p !== me) { p.x += (p.tx - p.x) * f; p.y += (p.ty - p.y) * f; p.swing -= dt; if (p.frozen > 0) p.frozen -= dt * 0.1; }
    for (const e of foes) { if (e.tx === undefined) continue; e.x += (e.tx - e.x) * f; e.y += (e.ty - e.y) * f; e.t = (e.t || 0) + dt; e.hurt -= dt; }
    for (const s of shots) { s.x += s.vx * dt; s.y += s.vy * dt; s.t -= dt; }
    for (const t of tells) t.t = Math.max(0.01, t.t - dt);
    for (const k of kindles) k.t -= dt;
    if (gateBurn > 0) gateBurn -= dt;
  }
  for (const p of players) if (p.sayT > 0) p.sayT -= dt;
  for (const k of kindles) if (Math.random() < 0.3) parts.push({ x: k.x + (Math.random() - 0.5) * 8, y: k.y - 4, vx: 0, vy: -25, t: 0.6, c: '#ffcf6a' });
  for (const s of shots) if (s.kind === 'ember' && Math.random() < 0.5) parts.push({ x: s.x, y: s.y, vx: 0, vy: -10, t: 0.25, c: '#ffb15a' });
  for (const d of drops) d.t += dt;
  for (const p of parts) { p.t -= dt; p.x += p.vx * dt; p.y += p.vy * dt; p.vy += 60 * dt; }
  parts = parts.filter((p) => p.t > 0);
  if (Peiskos.lowPower) parts.length = 0;
  for (const f of floats) { f.t -= dt; f.y -= 22 * dt; }
  floats = floats.filter((f) => f.t > 0);
  if (Math.floor(time * 4) !== Math.floor((time - dt) * 4) || !host()) for (const p of players) { const cx = Math.floor(p.x / T), cy = Math.floor(p.y / T); for (let y = cy - 6; y <= cy + 6; y++) for (let x = cx - 8; x <= cx + 8; x++) if (x >= 0 && y >= 0 && x < MW && y < MH) explored[y * MW + x] = 1; }
  const wd = fightOn && foes.find((e) => e.k === 'warden' && e.hp > 0);
  const fx = wd ? me.x * 0.65 + wd.x * 0.35 : me.x, fy = wd ? me.y * 0.65 + (wd.y - 30) * 0.35 : me.y;
  cam.x += (fx - VW / 2 - cam.x) * Math.min(1, dt * 6); cam.y += (fy - 10 - VH / 2 - cam.y) * Math.min(1, dt * 6);
  cam.x = Math.max(0, Math.min(MW * T - VW, cam.x)); cam.y = Math.max(0, Math.min(MH * T - VH, cam.y));
  const stepsKey = ASHWOOD_STEPS.filter((s) => quest[s]).join() + gateOpen;
  if (stepsKey !== shownSteps) { shownSteps = stepsKey; renderSteps(); }
  if (toastT > 0) { toastT -= dt; if (toastT <= 0) toastEl.classList.remove('on'); }
  showPrompt();
}
const promptEl = document.getElementById('prompt');
let promptText = '';
function showPrompt() {
  let t = '';
  const me = you(), near = (x, y, r) => Math.hypot(me.x - x, me.y - y) < r;
  if (!started) t = '';
  else if (me.downed) t = players.some((p) => able(p)) ? "You're down. A friend standing next to you helps you up." : 'Everyone is down.';
  else if (me.frozen > 0) t = 'Frozen. A friend standing next to you breaks the ice.';
  else if (channel) t = `Lighting the stone: ${Math.round(channel.p * 100)}%`;
  else { for (const w of WAY) if (!w.lit && near(w.x, w.y, 34)) t = `E: Light the ${w.name}`; if (!CHEST.open && near(CHEST.x, CHEST.y, 30)) t = 'E: Open the chest'; }
  if (t !== promptText) { promptText = t; promptEl.textContent = t; promptEl.hidden = !t; }
}

// ------------------------------------------------------------ HUD

const partyEl = document.getElementById('party'), stepsEl = document.getElementById('steps');
let pmEls = [], shownSteps = '';
function renderParty() {
  partyEl.innerHTML = '';
  pmEls = players.map((p, i) => {
    const row = el('div', 'pm card');
    const face = el('div', 'face', p.name.slice(0, 1).toUpperCase()); face.style.background = FACE[i % FACE.length];
    const nm = el('div', 'nm'); const st = el('span', 'st');
    nm.append(el('span', '', p.id === meId ? `${p.name} (you)` : p.bot ? `${p.name} (computer)` : p.name), st);
    const bar = el('div', 'bar'); const fill = document.createElement('i'); bar.append(fill);
    row.append(face, nm, bar);
    partyEl.append(row);
    return { p, fill, st };
  });
}
function renderSteps() {
  const s = [
    ['birch', 'Relight the Birch Waystone', 'In the meadow up the path'],
    ['lantern', 'Find the lantern in Mossy Hollow', 'West. Old Mossback guards it'],
    ['gloam', 'Relight the Gloam Waystone', 'In the cave to the east'],
    ['warden', 'Face the Hush Warden', gateOpen ? 'North, at Frostfall' : 'Frostfall opens when both stones burn'],
  ];
  stepsEl.innerHTML = '';
  for (const [id, a, b] of s) {
    const li = el('li', quest[id] ? 'done' : '', a);
    if (!quest[id]) li.append(el('small', '', b));
    stepsEl.append(li);
  }
}
function renderGear() { const me = you(); $('meGear').textContent = `${ITEMS[me.weapon]?.name ?? ''} · ${ITEMS[me.charm]?.name ?? ''}`; }
const bossEl = $('boss'), bossHp = $('bossHp'), bossName = $('bossName'), meHp = $('meHp'), meBar = $('meBar');
const cds = { bAtk: () => you().atk / (ITEMS[you().weapon]?.cd ?? 1), bDodge: () => you().dodgeCd / 1.1, bKindle: () => you().kindleCd / 18 };
const cdEls = Object.fromEntries(Object.keys(cds).map((id) => [id, document.querySelector(`#${id} .cd`)]));
function hud() {
  if (pmEls.length !== players.length || pmEls.some((e, i) => e.p !== players[i])) renderParty();
  for (const { p, fill, st } of pmEls) {
    fill.style.width = `${100 * Math.max(0, p.hp) / maxHp(p)}%`;
    st.textContent = p.downed ? 'Down' : p.frozen > 0 ? 'Frozen' : '';
  }
  const me = you(); meHp.textContent = `${Math.max(0, Math.ceil(me.hp))} / ${maxHp(me)}`; meBar.style.width = `${100 * Math.max(0, me.hp) / maxHp(me)}%`;
  const boss = foes.find((e) => e.d.boss && e.aggro && e.hp > 0);
  bossEl.hidden = !boss;
  if (boss) { bossName.textContent = boss.d.boss; bossHp.style.width = `${100 * boss.hp / boss.max}%`; }
  for (const id in cds) cdEls[id].style.height = `${Math.max(0, Math.min(1, cds[id]())) * 100}%`;
}
const mini = $('mini'), mg = mini.getContext('2d');
const miniBase = document.createElement('canvas'); miniBase.width = MW * 2; miniBase.height = MH * 2;
{ const g = miniBase.getContext('2d'); const MC = { [G]: '#3f6b3a', [P]: '#a07c50', [TR]: '#1f3d24', [W]: '#2e5f7a', [R]: '#6f6a66', [S]: '#dfe8ee', [I]: '#9fd0e4', [C]: '#3a3542', [K]: '#0e0c12', [M]: '#4c7438' }; for (let y = 0; y < MH; y++) for (let x = 0; x < MW; x++) { const v = at(x, y); g.fillStyle = v === TR && y < 16 ? '#2c4d3a' : MC[v]; g.fillRect(x * 2, y * 2, 2, 2); } }
function drawMini() {
  mg.clearRect(0, 0, 128, 112); mg.drawImage(miniBase, 0, 0);
  mg.fillStyle = 'rgba(8,6,10,.92)';
  for (let y = 0; y < MH; y++) for (let x = 0; x < MW; x++) if (!explored[y * MW + x]) mg.fillRect(x * 2, y * 2, 2, 2);
  if (!gateOpen) { mg.fillStyle = '#5d8aa0'; mg.fillRect(GATE.x0 * 2, GATE.y0 * 2, (GATE.x1 - GATE.x0) * 2, (GATE.y1 - GATE.y0) * 2); }
  for (const w of WAY) { mg.fillStyle = w.lit ? '#ffb15a' : '#c9c1b3'; mg.fillRect(w.x / 8 - 2, w.y / 8 - 3, 4, 5); }
  mg.fillStyle = '#ff7a2a'; mg.fillRect(CAMP.x / 8 - 2, CAMP.y / 8 - 2, 4, 4);
  players.forEach((p, i) => { mg.fillStyle = p.id === meId ? '#ffffff' : FACE[i % FACE.length]; mg.fillRect(p.x / 8 - 1.5, p.y / 8 - 1.5, 3, 3); });
}

// ------------------------------------------------------------ lobby, start and the end

const lobbyEl = $('lobby'), lobbyBox = $('lobbyBox'), endEl = $('end'), endBox = $('endBox');
function renderLobby() {
  lobbyEl.hidden = started;
  if (started) return;
  lobbyBox.innerHTML = '';
  lobbyBox.append(el('h2', '', 'Ashwood'),
    el('p', '', "North of camp the Hush has put out the old waystones. Light both again so the brambles at Frostfall burn away, then face what's waiting there."));
  const crew = el('div', 'crew');
  for (const p of players) crew.append(el('span', '', p.bot ? `${p.name} (computer)` : p.name));
  lobbyBox.append(crew);
  const keysEl = el('div', 'keys');
  const keys = matchMedia('(hover: none) and (pointer: coarse)').matches
    ? [['Drag', 'Walk: drag anywhere on the left'], ['Attack', 'Hit the nearest monster'], ['Roll', 'Roll out of the way'], ['Kindle', 'A small fire that heals everyone near it'], ['Use', 'Light a waystone, open a chest'], ['Bag', 'Change your gear']]
    : [['WASD', 'Walk (arrow keys work too)'], ['Space', 'Attack the nearest monster'], ['Shift', 'Roll out of the way'], ['Q', 'Kindle a small fire that heals everyone near it'], ['E', 'Light a waystone, open a chest'], ['I', 'Bag: change your gear']];
  for (const [k, t] of keys) keysEl.append(el('kbd', '', k), el('span', '', t));
  lobbyBox.append(keysEl, el('p', '', 'Stand next to a friend who is down or frozen to help them.'));
  if (!host()) { lobbyBox.append(el('p', 'wait', `Waiting for ${nameOf(Peiskos.hostId)} to start.`)); return; }
  const opt = (id, text, on, change) => {
    const lab = el('label', 'opt'); const box = document.createElement('input'); box.type = 'checkbox'; box.id = id; box.checked = on;
    box.addEventListener('change', () => change(box.checked));
    lab.append(box, document.createTextNode(' ' + text)); lobbyBox.append(lab);
  };
  opt('fill', 'Fill empty spots with computer friends', fillBots, (v) => { fillBots = v; fitBots(); sendRoster(); renderLobby(); });
  if (save?.steps?.some((s) => s !== 'warden')) opt('carry', 'Carry on from the waystones you lit last time', carryOn, (v) => { carryOn = v; });
  const go = el('button', 'btn', 'Take the trail'); go.type = 'button'; go.id = 'go';
  go.addEventListener('click', startRun);
  lobbyBox.append(go);
  go.focus();
}
function startRun() {
  if (!host()) return;
  newRun(carryOn ? (save?.steps ?? []) : []);
  started = true; over = false;
  renderSteps();
  lastRoster = ''; sendRoster();
  Peiskos.send('all', { t: 'go' });
  go();
  snapshotSoon();
}
function go() {
  started = true; over = false;
  lobbyEl.hidden = true; endEl.hidden = true;
  renderSteps(); renderParty();
  frame.focus();
  toast(quest.birch ? 'Carry on from the last stone you lit.' : 'Head up the path to the meadow.');
}
function win() {
  over = true;
  const list = players.map((p) => ({ name: p.name, ...stat(p.id) }));
  Peiskos.send('all', { t: 'win', stats: list });
  // A co-op win: the same score for everyone, so the league gives each of you a point for playing.
  Peiskos.result(players.filter((p) => !p.bot).map((p) => ({ id: p.id, score: 1 })));
  showWin(list);
}
function showWin(list) {
  over = true;
  const rows = Array.isArray(list) ? list.slice(0, 8) : [];
  endBox.innerHTML = '';
  endBox.append(el('h2', '', 'The Hush Warden is gone'), el('p', '', 'Frostfall is quiet. Each of you dropped the Hushbreaker and the Frost antler crown: walk over yours to pick them up, then wear the crown from Your look on the hearth map.'));
  const table = el('table'), head = el('tr');
  for (const h of ['Who', 'Damage', 'Downs', 'Helped up']) head.append(el('th', '', h));
  table.append(head);
  for (const r of rows) { const tr = el('tr'); for (const v of [String(r.name ?? '').slice(0, 24), Math.round(Number(r.dmg) || 0), Number(r.downs) || 0, Number(r.helps) || 0]) tr.append(el('td', '', String(v))); table.append(tr); }
  endBox.append(table);
  const close = el('button', 'btn alt', 'Keep walking'); close.type = 'button';
  close.addEventListener('click', () => { endEl.hidden = true; frame.focus(); });
  endBox.append(close);
  if (host()) {
    const again = el('button', 'btn', 'Walk the trail again'); again.type = 'button';
    again.addEventListener('click', () => { started = false; over = false; endEl.hidden = true; Peiskos.send('all', { t: 'lobby' }); carryOn = false; renderLobby(); });
    endBox.append(again);
  }
  // You can still walk to your drops: the trail stays open behind this.
  over = false;
  endEl.hidden = false;
}

// If the host's app reloads (its game moved into its own window), the run carries on from here.
let snapT = 0;
function snapshotSoon() { snapT = 0; }
function snapshot() {
  Peiskos.snapshot({ started, steps: ASHWOOD_STEPS.filter((s) => quest[s]), fill: fillBots });
}

// ------------------------------------------------------------ start

Peiskos.on('init', (resume) => {
  meId = Peiskos.me.id;
  const me = mkPlayer(meId, Peiskos.me.name, null, 'hatchet', 'cloak', false);
  players = [me];
  loadSave().then(() => {
    if (host()) { sendRoster(); renderLobby(); } else Peiskos.send(Peiskos.hostId, { t: 'hi', weapon: you().weapon, charm: you().charm, look: you().look });
  });
  if (host()) {
    if (resume && typeof resume === 'object') fillBots = resume.fill !== false;
    syncPlayers();
    if (resume?.started) { newRun(Array.isArray(resume.steps) ? resume.steps : []); started = true; go(); }
  }
  renderLobby(); renderSteps(); renderGear();
});

let last = performance.now(), miniT = 0;
function loop(now) {
  const dt = Math.min(0.05, (now - last) / 1000); last = now;
  if (meId != null) frameStep(dt);
  draw(now / 1000);
  hud();
  miniT -= dt; if (miniT <= 0) { miniT = 0.25; drawMini(); }
  if (host() && started) { snapT -= dt; if (snapT <= 0) { snapT = 5; snapshot(); } }
  requestAnimationFrame(loop);
}
const fitter = new ResizeObserver(fit);
fitter.observe(frame);
fit();
requestAnimationFrame(loop);
