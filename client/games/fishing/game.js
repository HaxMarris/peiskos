// Fireside Angler: fish by hand at eleven waters, collect 264 species and 30 hats, and leave idle
// rods fishing while you're away. Peiskos frames this page and keeps the save (see client/js/fishing.js).
(() => {
'use strict';
// ---------- data ----------
const RARITY = ['Common', 'Uncommon', 'Rare', 'Epic', 'Legendary'];
const RARITY_W = [30, 16, 7, 2.5, .6];
// The waters and their fish are in fish-data.js, which the server reads too.
const { STAR_MUL, PONDS } = FISHING_DATA;
// Keep each water's list in rarity order, then by value, so the collection reads common to legendary.
PONDS.forEach(p => p.fish.sort((a, b) => a.r - b.r || a.base - b.base));
const FISH = {};
PONDS.forEach(p => p.fish.forEach(f => { f.pond = p.id; f.w = RARITY_W[f.r - 1]; f.rf = (f.r - 1) / 4; FISH[f.id] = f; }));

// Timed legendaries: one per water that bites only in a 3-hour window each day, on Eastern time
// (the same clock as Today's best). Hand casts only, at half a legendary's odds. They're a set of
// their own, so they don't count toward a water's species, bonuses or area hat.
const TIMED_HOURS = 3;
const TIMED = FISHING_DATA.TIMED.map(([pid, from, f]) => { Object.assign(f, { pond: pid, from, timed: true, w: RARITY_W[4] / 2, rf: 1 }); PONDS.find(p => p.id === pid).timed = f; FISH[f.id] = f; return f; });
// The game opens with the server's time, so a device clock set wrong (or on purpose) changes nothing.
let clockSkew = 0;
const serverNow = () => Date.now() + clockSkew;
function easternClock() {
  const parts = new Intl.DateTimeFormat('en-US', { timeZone: 'America/New_York', hour: 'numeric', minute: 'numeric', hourCycle: 'h23' }).formatToParts(serverNow());
  const get = t => +parts.find(x => x.type === t).value;
  return { h: get('hour') % 24, m: get('minute') };
}
/** Minutes left in a timed fish's window, or 0 when it isn't biting. */
function timedLeft(f) {
  const { h, m } = easternClock(), at = h * 60 + m, from = f.from * 60;
  return at >= from && at < from + TIMED_HOURS * 60 ? from + TIMED_HOURS * 60 - at : 0;
}
const timedLeftText = f => { const n = timedLeft(f); return n >= 60 ? `${Math.floor(n / 60)}h ${n % 60}m left` : `${n}m left`; };
/** The window in this device's own time zone, like "9 PM–12 AM". */
function timedWindowText(f) {
  const { h, m } = easternClock(), start = serverNow() + (((f.from - h + 24) % 24) * 60 - m) * 60000;
  const t = d => new Date(d).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }).replace(':00', '');
  return `${t(start)}–${t(start + TIMED_HOURS * 3600000)}`;
}
const timedNow = () => TIMED.filter(timedLeft);

// The map, in the order the angler walks the path: three rows that wind up from Millpond.
const MAP = [
  { id: 'mill', x: 10, y: 84 },
  { id: 'birch', x: 31, y: 78 },
  { id: 'fjord', x: 53, y: 85 },
  { id: 'frozen', x: 80, y: 80 },
  { id: 'aurora', x: 87, y: 54 },
  { id: 'river', x: 62, y: 53 },
  { id: 'marsh', x: 38, y: 48 },
  { id: 'lagoon', x: 13, y: 46 },
  { id: 'harbor', x: 19, y: 22 },
  { id: 'tarn', x: 48, y: 20 },
  { id: 'springs', x: 78, y: 28 },
];

const RODS = [
  { id: 'willow', name: 'Willow Stick', tier: 1, cost: 0, luck: 0, size: 0, zone: 0, speed: 1, color: '#6b4a2a', desc: 'The rod you start with.' },
  { id: 'glass', name: 'Fiberglass Rod', tier: 2, cost: 750, luck: .3, size: .15, zone: .03, speed: .92, color: '#c8b48a', desc: 'Lands Mirror Carp, Barbel, Monkfish and more.' },
  { id: 'carbon', name: 'Carbon Rod', tier: 3, cost: 12000, luck: .7, size: .3, zone: .05, speed: .85, color: '#2a2a2a', desc: 'Lands catfish, halibut and taimen.' },
  { id: 'ember', name: 'Ember Rod', tier: 4, cost: 150000, luck: 1.2, size: .5, zone: .07, speed: .78, color: '#c4561c', desc: 'Ice Pike, Frost Eels and Oarfish will bite.' },
  { id: 'auroraRod', name: 'Aurora Rod', tier: 5, cost: 750000, luck: 2, size: .8, zone: .09, speed: .7, color: '#7ff0c8', desc: 'Needed for the giants of Aurora Deep.' },
  { id: 'mistwood', name: 'Mistwood Rod', tier: 6, cost: 30000000, luck: 2.4, size: 1, zone: .1, speed: .64, color: '#9ab0a8', desc: 'Lands Golden Dorado, Arapaima and the giants of the marsh.' },
  { id: 'coralRod', name: 'Coral Rod', tier: 7, cost: 350000000, luck: 2.8, size: 1.2, zone: .11, speed: .58, color: '#f08aa0', desc: 'Manta rays, sailfish and the harbor sharks will bite.' },
  { id: 'hearthRod', name: 'Hearthfire Rod', tier: 8, cost: 4500000000, luck: 3.2, size: 1.4, zone: .12, speed: .52, color: '#ffb35c', desc: 'Needed for the oldest fish of Glacier Tarn and Ember Springs.' },
];
const ROD = Object.fromEntries(RODS.map(r => [r.id, r]));

const UPGRADES = [
  { id: 'line', name: 'Braided line', desc: 'Slightly bigger fish on every rod, idle ones too.', base: 80, grow: 1.7, max: 30 },
  { id: 'reel', name: 'Quick reel', desc: 'Bites come 3% faster per level. Idle rods tick faster too, down to each water\'s fastest pace.', base: 120, grow: 1.75, max: 30 },
  { id: 'luck', name: 'Lucky hooks', desc: 'Rarer fish and more stars.', base: 150, grow: 1.8, max: 30 },
  { id: 'hook', name: 'Wide hook gap', desc: 'A slightly bigger green zone when you hook by hand.', base: 100, grow: 2.0, max: 10 },
  { id: 'market', name: 'Fishmonger friend', desc: 'Every fish sells for 4% more per level.', base: 200, grow: 1.75, max: 30 },
  { id: 'nets', name: 'Bigger keep nets', desc: 'Each idle rod holds 1 more fish, up to 20.', base: 600, grow: 2.6, max: 10 },
];

const BAITS = [
  { id: 'worms', name: 'Garden worms', cost: 0, pack: 0, desc: 'Free and endless. Fish anything.', luck: 0, size: 0, likes: [] },
  { id: 'bread', name: 'Bread paste', cost: 25, gain: .02, pack: 20, desc: 'Grazers love it: roach, carp, bream, tench.', luck: 0, size: .05, likes: ['grazer'] },
  { id: 'minnows', name: 'Live minnows', cost: 150, gain: .06, pack: 20, desc: 'Triples the odds of predators. No extra luck or size.', luck: 0, size: 0, likes: ['predator'] },
  { id: 'shrimp', name: 'Shrimp', cost: 500, gain: .18, pack: 20, desc: 'For salt water and bottom feeders. A bit luckier.', luck: .3, size: .1, likes: ['sea', 'bottom'] },
  { id: 'glow', name: 'Glow grubs', cost: 2500, gain: .35, pack: 20, desc: 'Draws up deep and cold-water fish. Much luckier.', luck: .6, size: .15, likes: ['deep', 'cold'] },
  // Crayfish, ember fly, squid and larvae show up once their water is unlocked.
  { id: 'crayfish', name: 'Crayfish', cost: 3000, gain: .5, pack: 20, desc: 'Predators and bottom feeders go for it, like the river and marsh giants. Much luckier.', luck: .8, size: .2, likes: ['predator', 'bottom'], from: 'river' },
  { id: 'squid', name: 'Squid strips', cost: 6000, gain: .75, pack: 20, desc: 'For the reef and the wreck: salt water and deep fish. Luckier and bigger.', luck: 1.2, size: .35, likes: ['sea', 'deep'], from: 'lagoon' },
  { id: 'emberfly', name: 'Ember fly', cost: 3000, gain: .65, pack: 20, desc: 'Ember fish and rare fish rise to it. Very lucky, and bigger fish.', luck: 1, size: .3, likes: ['ember', 'rare'], from: 'marsh' },
  { id: 'larvae', name: 'Golden larvae', cost: 12000, gain: 2, pack: 20, desc: 'Rare fish of every kind rise to it. The luckiest bait there is.', luck: 1.6, size: .45, likes: ['rare'], from: 'tarn' },
];
const BAIT = Object.fromEntries(BAITS.map(b => [b.id, b]));

const HATS = [
  { id: 'bucket', name: 'Bucket Hat', r: 1 },
  { id: 'beanie', name: 'Red Beanie', r: 1 },
  { id: 'straw', name: 'Straw Hat', r: 1 },
  { id: 'cap', name: 'Ember Cap', r: 2 },
  { id: 'souwester', name: "Sou'wester", r: 2 },
  { id: 'flatcap', name: 'Flat Cap', r: 2 },
  { id: 'captain', name: "Captain's Cap", r: 3 },
  { id: 'tricorn', name: 'Pirate Tricorn', r: 3 },
  { id: 'viking', name: 'Viking Helmet', r: 3 },
  { id: 'froggy', name: 'Frog Hat', r: 3 },
  { id: 'wizard', name: 'Wizard Hat', r: 4 },
  { id: 'tophat', name: 'Top Hat', r: 4 },
  { id: 'propeller', name: 'Propeller Cap', r: 4 },
  { id: 'fishhat', name: 'Fish Hat', r: 4 },
  { id: 'crown', name: 'Gold Crown', r: 5 },
  { id: 'flamecrown', name: 'Flame Crown', r: 5 },
  { id: 'lilyhat', name: 'Lily Pad Hat', r: 5, area: 'mill' },
  { id: 'birchcrown', name: 'Birch Crown', r: 5, area: 'birch' },
  { id: 'anchorcap', name: 'Fjord Anchor Beanie', r: 5, area: 'fjord' },
  { id: 'ushanka', name: 'Frost Ushanka', r: 5, area: 'frozen' },
  { id: 'aurorahalo', name: 'Aurora Halo', r: 5, area: 'aurora' },
  { id: 'heroncap', name: 'Heron Feather Cap', r: 5, area: 'river' },
  { id: 'pithhelmet', name: 'Pith Helmet', r: 5, area: 'marsh' },
  { id: 'coralcrown', name: 'Coral Crown', r: 5, area: 'lagoon' },
  { id: 'divinghelmet', name: 'Brass Diving Helmet', r: 5, area: 'harbor' },
  { id: 'icecrown', name: 'Glacier Crown', r: 5, area: 'tarn' },
  { id: 'phoenixcrest', name: 'Phoenix Crest', r: 5, area: 'springs' },
  { id: 'lantern', name: 'Lantern Hat', r: 5, timed: true },
  { id: 'derbycap', name: 'Derby Cap', r: 5, derby: 1 },
  { id: 'goldderbycap', name: 'Gold Derby Cap', r: 5, derby: 5 },
];
const HAT = Object.fromEntries(HATS.map(h => [h.id, h]));
const SLOT_COSTS = [150, 1200, 8000, 50000, 250000, 1200000];
const IDLE_FLOOR = 180000;

// ---------- state ----------
function fresh() {
  return { v: 2, coins: 0, pond: 'mill', ponds: ['mill'], rod: 'willow', rods: ['willow'],
    up: { line: 0, reel: 0, luck: 0, hook: 0, market: 0, nets: 0 }, bait: {}, baitOn: 'worms',
    hat: 'bucket', hats: ['bucket'],
    slots: [], coll: {}, recent: [], hatsNew: false, stats: { caught: 0, earned: 0, giants: 0, fives: 0, chests: 0, bestStreak: 0 }, streak: 0, saved: Date.now(), tab: 'shop', shopTab: 'rods',
    derby: { paid: [], wins: 0, trophy: null, boost: 0 } };
}
let S = fresh();
function migrate(d) {
  // v1 saves: keep money and gear, cash out old nets, give old records 2 stars.
  if (d.v === 1) {
    const cash = (d.slots || []).reduce((a, s) => a + (s.net || []).reduce((b, c) => b + (c.v || 0), 0), 0);
    d.coins = (d.coins || 0) + cash;
    d.slots = (d.slots || []).map(s => ({ pond: s.pond, lvl: s.lvl, net: [], last: Date.now(), missed: 0 }));
    const coll = {};
    Object.entries(d.coll || {}).forEach(([k, e]) => { if (FISH[k]) coll[k] = { n: e.n, best: e.best, bestT: Math.round((e.best - FISH[k].min) / (FISH[k].max - FISH[k].min) * 100), bestQ: 2, bestV: e.bestV }; });
    d.coll = coll; d.v = 2;
  }
  return d;
}
function load(d) {
  S = fresh();
  if (d && (d.v === 1 || d.v === 2)) {
    d = migrate(d);
    const f = fresh();
    S = Object.assign(f, d, { up: Object.assign(f.up, d.up || {}), stats: Object.assign(f.stats, d.stats || {}), derby: Object.assign(f.derby, d.derby || {}) });
    S.slots.forEach(s => { s.missed = s.missed || 0; });
    if (!S.hats || !S.hats.length) { S.hats = ['bucket']; S.hat = 'bucket'; }
  }
}
// ---------- talking to Peiskos ----------
// Peiskos keeps the save on its server (one per person in each hearth) and posts brags in the
// fireside chat. This page only talks to it through messages, so it works the same in the desktop app.
// Peiskos's page: the one around this frame, or the one that popped this game out into its own window.
const peiskos = () => { try { return window.parent.peiskosHost || window.parent; } catch { return window.parent; } };
const toPeiskos = msg => { peiskos().postMessage(msg, '*'); }; // a statement, not a tail call (see shared/bridge.js)
let ready = false, saveTimer = 0, lastSent = '';
/** Saves soon; a burst of changes becomes one save. */
function save() {
  if (!ready) return;
  clearTimeout(saveTimer);
  saveTimer = setTimeout(flushSave, 1500);
}
function flushSave() {
  clearTimeout(saveTimer);
  if (!ready) return;
  const { saved, ...rest } = S;
  const json = JSON.stringify(rest);
  if (json === lastSent) return;
  lastSent = json;
  S.saved = Date.now();
  toPeiskos({ kind: 'save', data: S });
}

// ---------- helpers ----------
const $ = id => document.getElementById(id);
const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
function fmt(n) {
  n = Math.floor(n);
  if (n < 10000) return n.toLocaleString('en-US');
  // Round down, so a balance never shows as more than it is (7.46M reads 7.4M, not 7.5M).
  for (const [v, s] of [[1e12, 'T'], [1e9, 'B'], [1e6, 'M'], [1e3, 'k']]) if (n >= v) { const d = n / v < 100 ? 10 : 1; return String(Math.floor(n * d / v) / d) + s; }
  return String(n);
}
const cm = s => (s < 20 ? s.toFixed(1) : Math.round(s)) + ' cm';
function dur(ms) {
  const s = Math.max(0, Math.round(ms / 1000));
  if (s < 60) return s + 's';
  const m = Math.floor(s / 60); if (m < 60) return m + 'm' + (s % 60 ? ' ' + (s % 60) + 's' : '');
  const h = Math.floor(m / 60); if (h < 48) return h + 'h ' + (m % 60) + 'm';
  return Math.floor(h / 24) + 'd ' + (h % 24) + 'h';
}
const starsHtml = q => `<span class="stars" aria-label="${q} of 5 stars">${'★'.repeat(q)}<span class="off">${'★'.repeat(5 - q)}</span></span>`;
const rarHtml = r => `<span class="rar r${r}">${RARITY[r - 1]}</span>`;
const sizeHtml = t => `<div class="sizebar"><span>Size</span><span class="track"><i style="width:${t}%"></i></span><b>${t}</b></div>`;
const pondOf = id => PONDS.find(p => p.id === id);
const pondIdx = id => PONDS.findIndex(p => p.id === id);
const rod = () => ROD[S.rod];
const upCost = u => Math.round(u.base * Math.pow(u.grow, S.up[u.id]));
const reelF = () => Math.pow(.97, S.up.reel);
const netCap = () => 10 + S.up.nets;
// How hard a water is. The first five step up by one each; the waters after Aurora Deep by half, so
// the hook bar and idle pace stay playable while the fish keep getting more valuable.
const pondStep = pid => { const i = pondIdx(pid); return i <= 4 ? i : 4 + (i - 4) * .5; };
// Each water has its own pace: the fastest bite is 3 min at Millpond and 1.5 min slower per step after it.
// A new holder starts at 10/3 of that floor (10 min at Millpond, 30 min at Aurora Deep, 40 at Ember Springs).
const idleFloor = pid => IDLE_FLOOR + pondStep(pid) * 90000;
const slotInterval = sl => { const fl = idleFloor(sl.pond); return Math.max(fl, fl * 10 / 3 * Math.pow(.85, sl.lvl - 1) * reelF()); };
// Levels scale with your furthest water like bait does: fully levelling the first holder costs
// about 15 minutes of hand fishing there. Early on the flat 120 x 2^level floor applies.
const slotLvlCost = (sl, i) => Math.max(Math.round(120 * Math.pow(2, sl.lvl - 1) * (1 + i * .8)),
  roundPrice(wormValueAt(Math.max(...S.ponds.map(pondIdx))) * 2 * Math.pow(1.6, sl.lvl - 1) * (1 + i * .5)));
const pondDone = pid => pondOf(pid).fish.every(f => S.coll[f.id]);
const pondStarsDone = pid => pondOf(pid).fish.filter(f => (S.coll[f.id] || {}).bestQ === 5).length;
const pondStarred = pid => pondStarsDone(pid) === pondOf(pid).fish.length;
// +5% for catching every species in a water, and another +5% once each one has a 5-star catch.
const pondBonus = pid => 1 + (pondDone(pid) ? .05 : 0) + (pondStarred(pid) ? .05 : 0);
const bonusTag = pid => pondBonus(pid) > 1 ? `+${Math.round((pondBonus(pid) - 1) * 100)}%` : '';
const hatsUnlocked = () => S.stats.chests > 0 || S.hats.length > 1;
// Idle rods: harder fish and harder waters get away more often.
const LAND_BY_RARITY = [.9, .8, .65, .5, .35];
const landChance = (sl, f) => Math.min(.95, LAND_BY_RARITY[f.r - 1] * pondOf(sl.pond).idle + .02 * (sl.lvl - 1));

// ---------- rolling a fish ----------
function pool(pid, hand) {
  const tier = rod().tier, p = pondOf(pid), l = p.fish.filter(f => (f.rod || 1) <= tier);
  if (hand && p.timed && p.timed.rod <= tier && timedLeft(p.timed)) l.push(p.timed);
  return l;
}
function fishWeights(list, opts) {
  return list.map(f => {
    let w = f.w * Math.exp(opts.luck * f.rf * .8);
    if (opts.likes && f.tags.some(t => opts.likes.includes(t))) w *= 3;
    return w;
  });
}
function pick(list, ws) {
  let r = Math.random() * ws.reduce((a, b) => a + b, 0);
  for (let i = 0; i < list.length; i++) { r -= ws[i]; if (r <= 0) return list[i]; }
  return list[list.length - 1];
}
const rollFish = (pid, opts, hand) => { const l = pool(pid, hand); return pick(l, fishWeights(l, opts)); };
function rollStars(luck, perfect) {
  const ws = [50, 28, 14, 6, 2].map((x, i) => x * Math.exp(luck * .3 * i));
  let q = pick([1, 2, 3, 4, 5], ws);
  if (perfect && Math.random() < .5) q = Math.min(5, q + 1);
  return q;
}
function rollCatch(f, opts, perfect) {
  let t = Math.pow(Math.random(), 1 / (1 + opts.size));
  if (perfect) t = Math.min(1, t + .08);
  const q = rollStars(opts.luck, perfect);
  const giant = t >= .98;
  const size = f.min + t * (f.max - f.min);
  const v = f.base * (.5 + t) * STAR_MUL[q - 1] * (giant ? 3 : 1) * (1 + .04 * S.up.market) * pondBonus(f.pond) * champBoost() * togetherBonus(opts.company);
  return { f: f.id, s: Math.round(size * 10) / 10, t: Math.round(t * 100), q, v: Math.max(1, Math.round(v)), g: giant, p: !!perfect };
}
function handOpts(baitId) {
  const b = BAIT[baitId] || BAIT.worms, r = rod();
  return { luck: r.luck + .05 * S.up.luck + b.luck, size: r.size + .03 * S.up.line + b.size, likes: b.likes, company: friendsHere().length };
}
function idleOpts(sl) {
  const r = rod();
  return { luck: .5 * r.luck + .05 * S.up.luck + .05 * sl.lvl, size: .5 * r.size + .03 * S.up.line + .04 * sl.lvl, likes: [] };
}
function expectedLand(sl) {
  const l = pool(sl.pond), ws = fishWeights(l, idleOpts(sl)), tot = ws.reduce((a, b) => a + b, 0);
  return l.reduce((a, f, i) => a + ws[i] / tot * landChance(sl, f), 0);
}

// ---------- bait prices ----------
// Fish are worth several times more at each water but a bait helps by about the same share
// everywhere, so its price follows the furthest water you've unlocked (so it can't be bought cheap
// and carried there). At that water, a typical player there (its rod, upgrades around level 10)
// earns back about 1.5x a pack's price on average. Most of that comes from the odd rare fish, so
// roughly half of all packs still lose money. A pack never costs less than the bait's listed cost.
// Bait prices scale with what a plain worm catch is worth at your furthest water, times how
// much each bait adds on average (its gain). Every bait shares that scale, so the stronger
// bait always costs more. A pack earns back about 1.5x on average, and plenty of packs lose.
const REF_TIER = [1, 2, 3, 4, 5, 6, 6, 7, 7, 8, 8];
const BAIT_PAYBACK = 1.5;
function wormCatchValue(i) {
  const tier = REF_TIER[i], r = RODS.find(x => x.tier === tier), opts = { luck: r.luck + .5, size: r.size + .3, likes: [] };
  const l = PONDS[i].fish.filter(f => (f.rod || 1) <= tier), ws = fishWeights(l, opts), W = ws.reduce((a, c) => a + c, 0);
  // Expected (.5 + t) with giants at 3x, where t = U^(1/k); and the expected star multiplier.
  const k = 1 + opts.size, pg = 1 - Math.pow(.98, k), size = .5 + k / (k + 1) + 2 * pg * (.5 + k / (k + 1) * (1 - Math.pow(.98, k + 1)) / pg);
  const sw = [50, 28, 14, 6, 2].map((x, j) => x * Math.exp(opts.luck * .3 * j)), SW = sw.reduce((a, c) => a + c, 0);
  return l.reduce((a, f, j) => a + ws[j] / W * f.base, 0) * size * sw.reduce((a, w, j) => a + w / SW * STAR_MUL[j], 0);
}
const roundPrice = x => { const p = Math.pow(10, Math.max(0, Math.floor(Math.log10(x)) - 1)); return Math.round(x / p) * p; };
const wormValues = [];
const wormValueAt = i => wormValues[i] ??= wormCatchValue(i);
/** A pack's price once water i is the furthest you've opened. */
const baitPriceAt = (b, i) => Math.max(b.cost, roundPrice(wormValueAt(i) * b.gain * b.pack / BAIT_PAYBACK));
const baitCost = b => b.cost ? baitPriceAt(b, Math.max(...S.ponds.map(pondIdx))) : 0;
const baitShown = b => !b.from || S.ponds.includes(b.from);

// ---------- recording catches ----------
// Big moments go to the fireside chat as your own message. Idle nets can land a lot at once,
// so ordinary brags wait 10 seconds between them; hats and finished collections always go.
let lastBrag = 0;
function post(text, always) {
  const now = Date.now();
  if (!always && now - lastBrag < 10000) return;
  lastBrag = now;
  toPeiskos({ kind: 'brag', text: '🎣 ' + text });
}
function addRecent(item) { S.recent.unshift(Object.assign({ at: Date.now() }, item)); S.recent.length = Math.min(S.recent.length, 12); }
function record(c, source) {
  addRecent({ c, src: source });
  const f = FISH[c.f], prev = S.coll[c.f];
  const notes = [];
  if (!prev) { S.coll[c.f] = { n: 0, best: c.s, bestT: c.t, bestQ: c.q, bestV: c.v }; notes.push('new'); }
  const e = S.coll[c.f];
  if (prev && c.s > e.best) notes.push('record');
  if (prev && c.q > e.bestQ) notes.push('stars');
  e.n++; e.best = Math.max(e.best, c.s); e.bestT = Math.max(e.bestT || 0, c.t); e.bestQ = Math.max(e.bestQ || 1, c.q); e.bestV = Math.max(e.bestV, c.v);
  S.coins += c.v; S.stats.caught++; S.stats.earned += c.v;
  const how = source === 'idle' ? ' on an idle rod' : '';
  if (c.g) { S.stats.giants++; post(`Landed a giant ${f.name}${how}: ${cm(c.s)}, size ${c.t}/100, worth ${fmt(c.v)} coins.`); }
  else if (c.q === 5) { S.stats.fives++; post(`Caught a 5-star ${f.name}${how} (${cm(c.s)}), worth ${fmt(c.v)} coins.`); }
  else if (f.timed) post(`Caught the ${f.name} at ${pondOf(f.pond).name} in its window, worth ${fmt(c.v)} coins.`);
  else if (notes.includes('new') && f.r >= 4) post(`Caught my first ${f.name}${how}, a ${RARITY[f.r - 1].toLowerCase()} fish.`);
  if (notes.includes('new') && pondDone(f.pond)) post(`Caught every species in ${pondOf(f.pond).name}. Fish from there now sell for 5% more.`, true);
  if (c.q === 5) checkAreaHat(f.pond);
  if (f.timed) checkTimedHat();
  reportBest(c, source);
  if (source !== 'idle') { const dn = derbyCatch(c); if (dn) notes.push(dn); }
  return notes;
}

// ---------- today's best (the hearth's leaderboard) ----------
// Your most valuable catch of the day goes on the hearth's board. Its worth there leaves out your own
// boosts (Fishmonger friend, full waters), so everyone's fish count the same. Only a catch that beats
// your own best today is sent. The day runs midnight to midnight Eastern.
const boardWorth = c => Math.round(FISH[c.f].base * (.5 + c.t / 100) * STAR_MUL[c.q - 1] * (c.g ? 3 : 1));
const today = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/New_York' }).format(Date.now());
function reportBest(c, source) {
  const day = today(), b = S.best && S.best.day === day ? S.best : null, w = boardWorth(c);
  if (b && b.w !== undefined && w <= b.w) return;
  S.best = { day, w };
  toPeiskos({ kind: 'catch', c: { f: c.f, s: c.s, t: c.t, q: c.q, g: c.g, idle: source === 'idle' } });
  if (S.tab === 'board') setTimeout(askBoard, 800);
}
let board = null, boardAsked = 0;
function askBoard() { boardAsked = Date.now(); toPeiskos({ kind: 'board' }); }

// ---------- the weekly derby ----------
// One rare-or-better fish at one water, Monday to Sunday Eastern. The server picks it, keeps
// everyone's longest hand-caught one and settles the places when the week ends; the game pays its
// own prizes, scaled to your furthest water so a Millpond derby is worth winning for everyone.
let derby = null, derbyAsked = 0;
function askDerby() { derbyAsked = Date.now(); toPeiskos({ kind: 'derby' }); }
const DERBY_PRIZE = [500, 250, 125]; // about an hour, half an hour and a quarter of hand fishing
const furthestIdx = () => Math.max(...S.ponds.map(pondIdx));
const derbyPrize = place => place <= 3 ? roundPrice(wormValueAt(furthestIdx()) * DERBY_PRIZE[place - 1]) : 0;
/** The best bait you can buy, for everyone who entered. */
const bestBait = () => BAITS.filter(b => b.cost && baitShown(b)).reduce((a, b) => (b.gain > a.gain ? b : a));
const champBoost = () => serverNow() < S.derby.boost ? 1.1 : 1;
const derbyName = d => `${FISH[d.fish] ? FISH[d.fish].name : 'Mystery fish'} week at ${pondOf(d.pond) ? pondOf(d.pond).name : 'the lake'}`;
const placeWord = n => n + (n % 10 === 1 && n % 100 !== 11 ? 'st' : n % 10 === 2 && n % 100 !== 12 ? 'nd' : n % 10 === 3 && n % 100 !== 13 ? 'rd' : 'th');
const fiveStars = n => `${n} perfect`;
const isPerfect = c => c.q === 5 && c.t === 100;
/**
 * A hand catch of this week's fish: every perfect one (5 stars, size 100) counts toward your total, and a longer one
 * replaces your longest (the tiebreak). Either is sent, and marked on the catch card.
 */
function derbyCatch(c) {
  const d = derby && derby.derby;
  if (!d || c.f !== d.fish) return null;
  const me = derby.me || { perfect: 0, size: 0, stars: 0 };
  const five = isPerfect(c), longer = !derby.me || c.s > me.size || (c.s === me.size && c.q > me.stars);
  if (!five && !longer) return 'derby';
  derby.me = Object.assign({}, me, { perfect: (me.perfect || 0) + (five ? 1 : 0) }, longer ? { size: c.s, stars: c.q } : {});
  toPeiskos({ kind: 'derbyEntry', c: { f: c.f, s: c.s, t: c.t, q: c.q, g: c.g } });
  return five ? 'derbyfive' : 'derbybest';
}
function onDerbyEntry(r) {
  if (!r || r.error || !derby || !derby.derby) return;
  if (r.lead) post(`Took the lead in the derby (${derbyName(derby.derby)}) with ${derby.me.perfect ? fiveStars(derby.me.perfect) : cm(derby.me.size)}.`, true);
  askDerby();
}
/** Prizes for weeks that have finished since you last looked, each paid once. */
function payDerby() {
  const fresh = (derby.awards || []).filter(a => !S.derby.paid.includes(a.week));
  if (!fresh.length) return;
  const lines = []; let total = 0;
  fresh.forEach(a => {
    S.derby.paid.push(a.week);
    const coins = derbyPrize(a.place), b = bestBait(), name = derbyName(a);
    total += coins; S.coins += coins;
    S.bait[b.id] = (S.bait[b.id] || 0) + b.pack;
    lines.push(`<div><span>${name}: ${placeWord(a.place)}${a.perfect ? ', ' + fiveStars(a.perfect) : ''}</span><b>${coins ? '+' + fmt(coins) : ''}</b></div><div><span>Entry prize</span><b>${b.pack} ${b.name}</b></div>`);
    if (a.place === 1) {
      S.derby.trophy = { f: a.fish, s: a.size, week: a.week };
      // Champion's week: +10% on every catch until the next derby ends.
      S.derby.boost = Math.max(S.derby.boost, Date.parse(a.week + 'T05:00:00Z') + 14 * 86400000);
      post(`Won the derby: ${name}, with ${a.perfect ? fiveStars(a.perfect) : cm(a.size)}.`, true);
    }
  });
  S.derby.paid = S.derby.paid.slice(-12);
  S.derby.wins = Math.max(S.derby.wins, derby.wins || 0);
  HATS.filter(h => h.derby && S.derby.wins >= h.derby && !S.hats.includes(h.id)).forEach(h => { S.hats.push(h.id); S.hatsNew = true; addRecent({ chest: true, hat: h.id, area: true }); lines.push(`<div><span>New hat</span><b>${h.name}</b></div>`); });
  const won = fresh.some(a => a.place === 1);
  modal(won ? 'You won the derby!' : 'Derby results', `<p style="margin:0">${won ? 'Your winning fish is mounted on your dock, and your catches sell for 10% more until the next derby ends.' : 'What you earned:'}</p><div class="lines">${lines.join('')}</div>`, `<button class="buy" data-act="close">${total ? 'Collect' : 'Nice'}</button>`);
  save(); renderAll();
}
function onDerby(d) {
  derby = d;
  if (d && !d.error) payDerby();
  if (S.tab === 'derby') renderPane();
  renderMapNodes();
}
const timeLeftText = ms => { const h = Math.floor(ms / 3600000); return h >= 48 ? `${Math.floor(h / 24)} days left` : h >= 1 ? `${h}h ${Math.floor(ms / 60000) % 60}m left` : `${Math.max(1, Math.floor(ms / 60000))}m left`; };
const derbyScore = r => `<b>${r.perfect || 0}<small> perfect</small></b><span class="sub">longest ${cm(r.size)}</span>`;
function derbyHtml() {
  let h = `<h2>Derby <small>Monday to Sunday, Eastern</small></h2><p class="note" style="margin:0">One fish, one water, all week. Whoever lands the most perfect ones by hand wins: 5 stars and a size score of 100. Idle rods don't count. A tie goes to whoever reached that many first, then to the longest one. The top three win coins (about an hour, 30 minutes and 15 minutes of fishing at your furthest water), everyone who enters gets a pack of your best bait, and the winner's fish is mounted on their dock with +10% on catches for a week.</p>`;
  if (!derby) return h + `<div class="empty-state">Loading the derby…</div>`;
  if (derby.error) return h + `<div class="empty-state">Couldn't load the derby. ${esc(derby.error)}</div>`;
  const d = derby.derby;
  if (!d) h += `<div class="empty-state">No derby this week. It needs at least two people fishing in this hearth.</div>`;
  else {
    const f = FISH[d.fish], own = S.ponds.includes(d.pond), can = f && (f.rod || 1) <= rod().tier;
    h += `<div class="derby-head"><canvas data-fish="${d.fish}"></canvas><div><b>${f ? f.name : d.fish}</b> ${f ? rarHtml(f.r) : ''}<span>at ${pondOf(d.pond).name} · ${timeLeftText(derby.endsAt - serverNow())}</span>${!own ? `<span class="warn">You haven't opened ${pondOf(d.pond).name} yet.</span>` : !can ? `<span class="warn">Needs a tier ${f.rod} rod.</span>` : ''}${derby.me ? `<span>You: <b>${placeWord(derby.me.place)}</b> with ${fiveStars(derby.me.perfect || 0)}, longest ${cm(derby.me.size)}</span>` : ''}</div></div>`;
    if (!derby.rows.length) h += `<div class="empty-state">Nobody has landed one yet.</div>`;
    else h += `<ol class="board derbyboard">${derby.rows.map((r, i) => `<li${r.me ? ' class="me"' : ''}><span class="rank">${i + 1}</span><div class="who"><b>${esc(r.name)}</b><span>${r.wins ? `${r.wins} derby win${r.wins > 1 ? 's' : ''}` : '&nbsp;'}</span></div><div class="score">${derbyScore(r)}</div></li>`).join('')}</ol>`;
  }
  if (derby.last && derby.last.top.length) h += `<h2>Last week <small>${derbyName(derby.last)}</small></h2><ol class="board derbyboard">${derby.last.top.map((r, i) => `<li${r.me ? ' class="me"' : ''}><span class="rank">${i + 1}</span><div class="who"><b>${esc(r.name)}</b><span>${r.wins ? `${r.wins} derby win${r.wins > 1 ? 's' : ''}` : '&nbsp;'}</span></div><div class="score">${derbyScore(r)}</div></li>`).join('')}</ol>`;
  return h;
}
function boardHtml() {
  let h = `<h2>Today's best <small>resets at midnight Eastern</small></h2><p class="note" style="margin:0">Everyone's most valuable catch today in this hearth, by hand or idle rod. Worth here is the fish's own value, before Fishmonger friend and full-water bonuses, so everyone counts the same.</p>`;
  if (!board) return h + `<div class="empty-state">Loading the board…</div>`;
  if (board.error) return h + `<div class="empty-state">Couldn't load the board. ${esc(board.error)}</div>`;
  if (!board.rows.length) return h + `<div class="empty-state">Nobody has caught anything yet today.</div>`;
  h += `<ol class="board">`;
  board.rows.forEach((r, i) => {
    const f = FISH[r.fish]; if (!f) return;
    h += `<li${r.me ? ' class="me"' : ''}><span class="rank">${i + 1}</span><canvas data-bfish="${r.fish}" data-t="${r.score}"></canvas><div class="who"><b>${esc(r.name)}</b><span>${f.name} · ${cm(r.size)}${r.giant ? ' · <span class="tag gold">Giant</span>' : ''}${r.idle ? ' · idle rod' : ''}</span></div><div class="score">${starsHtml(r.stars)}<b>${fmt(r.worth)}<small> coins</small></b></div></li>`;
  });
  return h + `</ol>`;
}

// ---------- treasure chests (hand casts only) ----------
// 0.25% base; Lucky hooks can push it to 0.3% at most. A hand cast with upgrades takes only a few
// seconds, so this is still a chest every hour or so of steady fishing.
const chestChance = () => Math.min(.003, .0025 + .000025 * S.up.luck);
function checkAreaHat(pid) {
  const h = HATS.find(x => x.area === pid);
  if (!h || S.hats.includes(h.id) || pondStarsDone(pid) < pondOf(pid).fish.length) return;
  S.hats.push(h.id); S.hatsNew = true;
  addRecent({ chest: true, hat: h.id, area: true });
  post(`Caught every ${pondOf(pid).name} fish at 5 stars and earned the ${h.name}. Fish from there now sell for 10% more.`, true);
}
function checkTimedHat() {
  if (S.hats.includes('lantern') || !TIMED.every(f => S.coll[f.id])) return;
  S.hats.push('lantern'); S.hatsNew = true;
  addRecent({ chest: true, hat: 'lantern', area: true });
  post(`Caught all ${TIMED.length} timed legendaries and earned the Lantern Hat.`, true);
}
const CHEST_GOLD = [100, 500, 1000, 2000, 5000, 10000, 25000, 60000, 150000, 400000, 1000000];
function openChest() {
  S.stats.chests++;
  if (S.stats.chests === 1) S.hatsNew = true;
  const pi = pondIdx(S.pond);
  const left = HATS.filter(h => !h.area && !h.timed && !h.derby && !S.hats.includes(h.id));
  if (!left.length) {
    const coins = Math.round(300 * Math.pow(6, Math.min(pi, 4)) * Math.pow(3.6, Math.max(0, pi - 4)));
    S.coins += coins; S.stats.earned += coins;
    addRecent({ chest: true, coins });
    post(`Pulled up a treasure chest full of coins: ${fmt(coins)}.`, true);
    return { coins };
  }
  const ws = left.map(h => [40, 30, 18, 9, 3][h.r - 1] * (1 + pi * (h.r - 1) * .4));
  const h = pick(left, ws);
  // Gold comes with the hat, more at each water.
  const coins = CHEST_GOLD[Math.min(pi, CHEST_GOLD.length - 1)];
  S.hats.push(h.id); S.coins += coins; S.stats.earned += coins;
  addRecent({ chest: true, hat: h.id, coins });
  post(`Pulled up a treasure chest at ${pondOf(S.pond).name}. Inside: the ${h.name} (${RARITY[h.r - 1].toLowerCase()} hat) and ${fmt(coins)} coins.`, true);
  return { hat: h.id, coins };
}

// ---------- idle rods ----------
function tickIdle(now) {
  let added = 0, missed = 0;
  const cap = netCap();
  S.slots.forEach(sl => {
    if (sl.net.length >= cap) { sl.last = now; return; }
    const iv = slotInterval(sl);
    let n = Math.floor((now - sl.last) / iv);
    if (n <= 0) return;
    let used = 0;
    while (used < n && sl.net.length < cap) {
      used++;
      const o = idleOpts(sl), f = rollFish(sl.pond, o);
      if (Math.random() < landChance(sl, f)) { sl.net.push(rollCatch(f, o, false)); added++; }
      else { sl.missed++; missed++; }
    }
    sl.last = sl.net.length >= cap ? now : sl.last + used * iv;
  });
  return { added, missed };
}
function collect(idx) {
  const list = idx == null ? S.slots : [S.slots[idx]];
  let n = 0, v = 0;
  list.forEach(sl => { sl.net.forEach(c => { record(c, 'idle'); n++; v += c.v; }); sl.net = []; sl.missed = 0; });
  if (n) toastCatchSummary(n, v);
  save(); renderAll();
}

// ---------- angler + hats ----------
function blob(c, fill, fn) { c.fillStyle = fill; c.beginPath(); fn(); c.fill(); }
// Draws a hat on a head centred at (x, y) with radius r, facing right.
function drawHat(c, id, x, y, r, T) {
  c.save(); c.lineJoin = 'round';
  const top = y - r * .55;
  switch (id) {
    case 'bucket':
      blob(c, '#6d7a3e', () => { c.moveTo(x - r * .75, top); c.lineTo(x - r * .6, y - r * 1.45); c.quadraticCurveTo(x, y - r * 1.65, x + r * .6, y - r * 1.45); c.lineTo(x + r * .75, top); });
      blob(c, '#5a6633', () => c.ellipse(x, top, r * 1.3, r * .3, 0, 0, 7));
      blob(c, '#c4561c', () => c.rect(x - r * .72, top - r * .3, r * 1.44, r * .18));
      break;
    case 'beanie':
      blob(c, '#b8352b', () => { c.arc(x, y - r * .2, r * 1.02, Math.PI, 0); });
      blob(c, '#8e2620', () => c.rect(x - r * 1.05, y - r * .45, r * 2.1, r * .35));
      blob(c, '#fffaf3', () => c.arc(x, y - r * 1.35, r * .3, 0, 7));
      break;
    case 'straw':
      blob(c, '#e2c27a', () => c.ellipse(x, top, r * 1.9, r * .38, 0, 0, 7));
      blob(c, '#e9cc88', () => { c.moveTo(x - r * .75, top); c.quadraticCurveTo(x - r * .7, y - r * 1.5, x, y - r * 1.5); c.quadraticCurveTo(x + r * .7, y - r * 1.5, x + r * .75, top); });
      blob(c, '#c4561c', () => c.rect(x - r * .74, top - r * .35, r * 1.48, r * .2));
      break;
    case 'cap':
      blob(c, '#c4561c', () => c.arc(x, y - r * .3, r * .98, Math.PI, 0));
      blob(c, '#a84715', () => c.ellipse(x + r * 1.1, y - r * .32, r * .75, r * .16, 0, 0, 7));
      blob(c, '#ffc46b', () => c.arc(x, y - r * 1.25, r * .13, 0, 7));
      break;
    case 'souwester':
      blob(c, '#f2c230', () => { c.moveTo(x - r * 1.5, y + r * .1); c.quadraticCurveTo(x - r * 1.1, y - r * .4, x - r * .8, top); c.quadraticCurveTo(x, y - r * 1.9, x + r * .8, top); c.quadraticCurveTo(x + r * 1.2, y - r * .5, x + r * 1.3, y - r * .3); c.lineTo(x + r * .8, y - r * .4); c.lineTo(x - r * .9, y - r * .2); c.closePath(); });
      break;
    case 'flatcap':
      blob(c, '#8a6f52', () => { c.moveTo(x - r * 1, y - r * .3); c.quadraticCurveTo(x - r * .6, y - r * 1.4, x + r * .8, y - r * .9); c.quadraticCurveTo(x + r * 1.5, y - r * .5, x + r * 1.4, y - r * .3); c.closePath(); });
      c.strokeStyle = '#6a5440'; c.lineWidth = r * .08; c.beginPath(); c.moveTo(x - r * .5, y - r * .9); c.lineTo(x + r * .6, y - r * .7); c.stroke();
      break;
    case 'captain':
      blob(c, '#1f2a3a', () => c.ellipse(x + r * .9, y - r * .4, r * .6, r * .15, 0, 0, 7));
      blob(c, '#1f2a3a', () => c.rect(x - r * .9, y - r * .8, r * 1.8, r * .45));
      blob(c, '#fbf8f0', () => c.ellipse(x, y - r * .95, r * 1.15, r * .45, 0, 0, 7));
      blob(c, '#e0a830', () => c.arc(x + r * .3, y - r * .6, r * .16, 0, 7));
      break;
    case 'tricorn':
      blob(c, '#231b16', () => { c.moveTo(x - r * 1.6, y - r * .5); c.quadraticCurveTo(x - r * .4, y - r * .2, x, y - r * 1.6); c.quadraticCurveTo(x + r * .4, y - r * .2, x + r * 1.6, y - r * .5); c.quadraticCurveTo(x, y - r * .1, x - r * 1.6, y - r * .5); });
      c.strokeStyle = '#e0a830'; c.lineWidth = r * .1; c.stroke();
      blob(c, '#fffaf3', () => c.arc(x, y - r * .75, r * .17, 0, 7));
      break;
    case 'viking':
      c.strokeStyle = '#efe6d2'; c.lineWidth = r * .28; c.lineCap = 'round';
      c.beginPath(); c.moveTo(x - r * .8, y - r * .6); c.quadraticCurveTo(x - r * 1.5, y - r * .9, x - r * 1.3, y - r * 1.7); c.stroke();
      c.beginPath(); c.moveTo(x + r * .8, y - r * .6); c.quadraticCurveTo(x + r * 1.5, y - r * .9, x + r * 1.3, y - r * 1.7); c.stroke();
      blob(c, '#8a8f96', () => c.arc(x, y - r * .25, r * 1.02, Math.PI, 0));
      blob(c, '#6a6e74', () => c.rect(x - r * 1.05, y - r * .4, r * 2.1, r * .25));
      break;
    case 'froggy':
      blob(c, '#5c9a3e', () => c.arc(x, y - r * .25, r * 1.05, Math.PI, 0));
      [-.5, .5].forEach(d => { blob(c, '#5c9a3e', () => c.arc(x + r * d, y - r * 1.2, r * .38, 0, 7)); blob(c, '#fffaf3', () => c.arc(x + r * d, y - r * 1.25, r * .25, 0, 7)); blob(c, '#111', () => c.arc(x + r * d + r * .05, y - r * 1.25, r * .12, 0, 7)); });
      break;
    case 'wizard':
      blob(c, '#2e3f8f', () => c.ellipse(x, top, r * 1.5, r * .3, 0, 0, 7));
      blob(c, '#3a4fae', () => { c.moveTo(x - r * .85, top); c.quadraticCurveTo(x - r * .1, y - r * 2, x + r * .7, y - r * 2.9); c.quadraticCurveTo(x + r * .4, y - r * 1.6, x + r * .85, top); });
      blob(c, '#ffc46b', () => c.arc(x + r * .1, y - r * 1.3, r * .14, 0, 7));
      blob(c, '#ffc46b', () => c.arc(x - r * .3, y - r * .9, r * .1, 0, 7));
      break;
    case 'tophat':
      blob(c, '#1b1512', () => c.ellipse(x, top, r * 1.35, r * .25, 0, 0, 7));
      blob(c, '#231b16', () => c.rect(x - r * .75, y - r * 2.1, r * 1.5, r * 1.6));
      blob(c, '#c4561c', () => c.rect(x - r * .75, top - r * .45, r * 1.5, r * .25));
      break;
    case 'propeller':
      ['#c4561c', '#f2c230', '#3a7fb0', '#5c9a3e'].forEach((col, i) => blob(c, col, () => { c.moveTo(x, y - r * .25); c.arc(x, y - r * .25, r * 1.02, Math.PI + i * Math.PI / 4, Math.PI + (i + 1) * Math.PI / 4); }));
      blob(c, '#333', () => c.rect(x - r * .05, y - r * 1.55, r * .1, r * .35));
      { const sp = Math.cos((T || 0) * 12); blob(c, '#b8352b', () => c.ellipse(x, y - r * 1.55, r * .9 * Math.abs(sp) + r * .05, r * .12, 0, 0, 7)); }
      break;
    case 'fishhat':
      c.translate(x, y - r * 1.05); c.rotate(-.05); drawFish(c, r * 2.6, FISH.perch, null);
      break;
    case 'crown':
      blob(c, '#e0a830', () => { c.moveTo(x - r * .9, y - r * .4); c.lineTo(x - r * .95, y - r * 1.5); c.lineTo(x - r * .45, y - r * 1); c.lineTo(x, y - r * 1.7); c.lineTo(x + r * .45, y - r * 1); c.lineTo(x + r * .95, y - r * 1.5); c.lineTo(x + r * .9, y - r * .4); });
      blob(c, '#b8352b', () => c.arc(x, y - r * .75, r * .16, 0, 7));
      blob(c, '#3a7fb0', () => c.arc(x - r * .5, y - r * .65, r * .11, 0, 7));
      blob(c, '#5c9a3e', () => c.arc(x + r * .5, y - r * .65, r * .11, 0, 7));
      break;
    case 'lilyhat':
      blob(c, '#4f8a3a', () => { c.moveTo(x, top); c.ellipse(x, top, r * 1.45, r * .32, 0, .25, Math.PI * 2 - .05); c.closePath(); });
      blob(c, '#6ea84e', () => c.ellipse(x, top - r * .06, r * 1.2, r * .22, 0, 0, 7));
      ['#f6b6c8', '#fbd3df'].forEach((col, i) => blob(c, col, () => { for (let k = 0; k < 5; k++) { const a = k / 5 * Math.PI * 2 + i * .6; c.moveTo(x, top - r * .5); c.ellipse(x + Math.cos(a) * r * .3, top - r * .5 + Math.sin(a) * r * .15, r * .28 - i * .08 * r, r * .12, a, 0, 7); } }));
      blob(c, '#f2c230', () => c.arc(x, top - r * .52, r * .12, 0, 7));
      break;
    case 'birchcrown':
      blob(c, '#f3efe4', () => c.rect(x - r * .95, y - r * .85, r * 1.9, r * .4));
      c.fillStyle = '#2a1a12'; [-.7, -.3, .15, .55].forEach(d => c.fillRect(x + r * d, y - r * .75, r * .18, r * .06));
      [-.75, -.25, .25, .75].forEach((d, i) => blob(c, i % 2 ? '#8fb04a' : '#e0a830', () => { c.ellipse(x + r * d, y - r * 1.05, r * .2, r * .38, d * .6, 0, 7); }));
      break;
    case 'anchorcap':
      blob(c, '#2f5b6e', () => c.arc(x, y - r * .25, r * 1.03, Math.PI, 0));
      blob(c, '#22465a', () => c.rect(x - r * 1.06, y - r * .5, r * 2.12, r * .38));
      c.strokeStyle = '#f3efe4'; c.lineWidth = r * .1; c.lineCap = 'round';
      c.beginPath(); c.moveTo(x, y - r * .95); c.lineTo(x, y - r * .45); c.moveTo(x - r * .2, y - r * .8); c.lineTo(x + r * .2, y - r * .8); c.stroke();
      c.beginPath(); c.arc(x, y - r * .6, r * .22, .3, Math.PI - .3); c.stroke();
      break;
    case 'ushanka':
      // side view, facing right: one ear flap hangs over the ear, the front flap is folded up
      blob(c, '#e9e4dc', () => { c.moveTo(x - r * .95, y - r * .35); c.quadraticCurveTo(x - r * 1.05, y + r * .35, x - r * .55, y + r * .55); c.quadraticCurveTo(x - r * .2, y + r * .2, x - r * .2, y - r * .35); c.closePath(); });
      blob(c, '#8e9ca8', () => { c.moveTo(x - r * 1, y - r * .45); c.quadraticCurveTo(x - r * .9, y - r * 1.55, x + r * .1, y - r * 1.5); c.quadraticCurveTo(x + r * .95, y - r * 1.4, x + r * .9, y - r * .5); c.closePath(); });
      blob(c, '#f6f3ee', () => { c.moveTo(x - r * 1.08, y - r * .3); c.lineTo(x - r * 1.05, y - r * .7); c.quadraticCurveTo(x, y - r * .85, x + r * 1.05, y - r * .72); c.quadraticCurveTo(x + r * 1.15, y - r * 1.15, x + r * .9, y - r * 1.25); c.lineTo(x + r * 1.15, y - r * .4); c.quadraticCurveTo(x, y - r * .45, x - r * 1.08, y - r * .3); });
      blob(c, '#7fb0c8', () => c.arc(x + r * .15, y - r * 1.1, r * .14, 0, 7));
      break;
    case 'aurorahalo': {
      const g = (Math.sin((T || 0) * 3) + 1) / 2;
      c.shadowColor = '#7ff0c8'; c.shadowBlur = r * .9;
      c.strokeStyle = `rgba(127,240,200,${.75 + .25 * g})`; c.lineWidth = r * .22;
      c.beginPath(); c.ellipse(x, y - r * 1.45, r * .95, r * .28, 0, 0, 7); c.stroke();
      c.strokeStyle = 'rgba(255,196,107,.8)'; c.lineWidth = r * .08; c.stroke();
      break; }
    case 'heroncap':
      blob(c, '#7f8c86', () => c.arc(x, y - r * .3, r * .98, Math.PI, 0));
      blob(c, '#66726c', () => c.ellipse(x + r * 1.05, y - r * .32, r * .7, r * .15, 0, 0, 7));
      // a long grey heron feather tucked in the band
      blob(c, '#dfe4e2', () => { c.moveTo(x - r * .5, y - r * .7); c.quadraticCurveTo(x - r * 1.3, y - r * 1.8, x - r * 1.1, y - r * 2.5); c.quadraticCurveTo(x - r * .7, y - r * 1.6, x - r * .3, y - r * .75); });
      c.strokeStyle = '#4a5450'; c.lineWidth = r * .06; c.beginPath(); c.moveTo(x - r * .4, y - r * .72); c.quadraticCurveTo(x - r * 1, y - r * 1.7, x - r * 1.1, y - r * 2.45); c.stroke();
      break;
    case 'pithhelmet':
      blob(c, '#d8c9a0', () => c.ellipse(x, y - r * .35, r * 1.5, r * .3, 0, 0, 7));
      blob(c, '#e6d8b0', () => c.ellipse(x, y - r * .55, r * 1.05, r * .95, 0, Math.PI, 0));
      blob(c, '#5a6a3a', () => c.rect(x - r * 1.03, y - r * .7, r * 2.06, r * .2));
      blob(c, '#c8b88e', () => c.arc(x, y - r * 1.5, r * .12, 0, 7));
      break;
    case 'coralcrown':
      blob(c, '#f2c8b0', () => c.rect(x - r * .95, y - r * .7, r * 1.9, r * .3));
      c.strokeStyle = '#f07a8a'; c.lineWidth = r * .2; c.lineCap = 'round';
      [[-.65, -.3], [0, 0], [.65, .3]].forEach(([dx, lean]) => { c.beginPath(); c.moveTo(x + r * dx, y - r * .7); c.lineTo(x + r * (dx + lean * .3), y - r * 1.6); c.moveTo(x + r * (dx + lean * .15), y - r * 1.15); c.lineTo(x + r * (dx + .3), y - r * 1.45); c.moveTo(x + r * (dx + lean * .15), y - r * 1.05); c.lineTo(x + r * (dx - .28), y - r * 1.35); c.stroke(); });
      blob(c, '#fff4ee', () => c.arc(x, y - r * .55, r * .13, 0, 7));
      break;
    case 'divinghelmet':
      blob(c, '#b8862e', () => c.arc(x, y - r * .3, r * 1.2, Math.PI * .9, Math.PI * 2.1));
      blob(c, '#d8a84a', () => c.arc(x - r * .2, y - r * .7, r * .6, Math.PI, Math.PI * 1.5));
      c.fillStyle = 'rgba(160,210,230,.85)'; c.strokeStyle = '#8a6420'; c.lineWidth = r * .14;
      c.beginPath(); c.arc(x + r * .45, y - r * .5, r * .36, 0, 7); c.fill(); c.stroke();
      blob(c, '#8a6420', () => c.rect(x - r * 1.25, y - r * .3, r * 2.5, r * .22));
      break;
    case 'icecrown':
      c.shadowColor = '#c8eaff'; c.shadowBlur = r * .5;
      blob(c, '#dff2ff', () => { c.moveTo(x - r * .95, y - r * .45); [[-.8, 1.4], [-.45, .95], [-.2, 1.9], [.15, 1], [.45, 1.6], [.75, 1], [.95, 1.3]].forEach(([dx, h]) => c.lineTo(x + r * dx, y - r * h)); c.lineTo(x + r * .95, y - r * .45); c.closePath(); });
      c.shadowBlur = 0;
      c.strokeStyle = 'rgba(120,180,220,.8)'; c.lineWidth = r * .06; c.beginPath(); c.moveTo(x - r * .2, y - r * .5); c.lineTo(x - r * .2, y - r * 1.7); c.moveTo(x + r * .45, y - r * .5); c.lineTo(x + r * .45, y - r * 1.4); c.stroke();
      blob(c, '#9fd0f0', () => c.rect(x - r * .97, y - r * .6, r * 1.94, r * .2));
      break;
    case 'phoenixcrest': {
      const fl = Math.sin((T || 0) * 7) * r * .1;
      c.shadowColor = '#ffb35c'; c.shadowBlur = r * .9;
      [['#e0402a', 2.3, -.5], ['#f08a4b', 2, -.15], ['#ffc46b', 1.6, .2]].forEach(([col, h, dx]) => blob(c, col, () => { c.moveTo(x + r * (dx + .5), y - r * .55); c.quadraticCurveTo(x + r * (dx - .6), y - r * h * .6, x + r * (dx - 1) + fl, y - r * h); c.quadraticCurveTo(x + r * (dx - .1), y - r * h * .75, x + r * (dx + .9), y - r * .55); }));
      c.shadowBlur = 0;
      blob(c, '#8a2a12', () => c.rect(x - r * .95, y - r * .65, r * 1.9, r * .22));
      blob(c, '#ffe08a', () => c.arc(x, y - r * .54, r * .11, 0, 7));
      break; }
    case 'lantern': {
      // a dark wool cap with a little brass lantern on top, its flame breathing
      blob(c, '#3a3450', () => c.arc(x, y - r * .3, r * 1, Math.PI, 0));
      blob(c, '#2a2540', () => c.rect(x - r * 1.04, y - r * .55, r * 2.08, r * .28));
      blob(c, '#8a6a2a', () => c.rect(x - r * .06, y - r * 1.55, r * .12, r * .3));
      blob(c, '#c8962e', () => c.ellipse(x, y - r * 1.62, r * .38, r * .1, 0, 0, 7));
      const gl = .75 + .25 * Math.sin((T || 0) * 3);
      c.shadowColor = '#ffc46b'; c.shadowBlur = r * .9 * gl;
      blob(c, `rgba(255,214,140,${.85 * gl + .15})`, () => c.rect(x - r * .28, y - r * 2.25, r * .56, r * .62));
      c.shadowBlur = 0;
      blob(c, '#fff4d0', () => c.ellipse(x, y - r * 1.9, r * .09, r * .18, 0, 0, 7));
      c.strokeStyle = '#8a6a2a'; c.lineWidth = r * .08; c.strokeRect(x - r * .28, y - r * 2.25, r * .56, r * .62);
      blob(c, '#c8962e', () => { c.moveTo(x - r * .38, y - r * 2.25); c.lineTo(x, y - r * 2.55); c.lineTo(x + r * .38, y - r * 2.25); });
      c.strokeStyle = '#c8962e'; c.lineWidth = r * .06; c.beginPath(); c.arc(x, y - r * 2.6, r * .12, Math.PI, 0); c.stroke();
      break; }
    case 'derbycap':
    case 'goldderbycap': {
      // a cap with a ribbon rosette pinned to the front
      const gold = id === 'goldderbycap', cap = gold ? '#d8a830' : '#2f5d8a', dark = gold ? '#a87a18' : '#21456a';
      blob(c, cap, () => c.arc(x, y - r * .3, r * 1, Math.PI, 0));
      blob(c, dark, () => c.ellipse(x + r * 1, y - r * .32, r * .75, r * .16, 0, 0, 7));
      blob(c, '#fffaf3', () => c.arc(x, y - r * 1.25, r * .1, 0, 7));
      [['#b8352b', -.5], ['#b8352b', .5]].forEach(([col, d]) => blob(c, col, () => { c.moveTo(x - r * .55 + d * r * .2, y - r * .7); c.lineTo(x - r * .55 + d * r * .35, y - r * .1); c.lineTo(x - r * .55 + d * r * .05, y - r * .25); }));
      blob(c, gold ? '#fff0a0' : '#ffc46b', () => c.arc(x - r * .55, y - r * .75, r * .3, 0, 7));
      blob(c, gold ? '#d8a830' : '#e09a2a', () => c.arc(x - r * .55, y - r * .75, r * .15, 0, 7));
      break; }
    case 'flamecrown': {
      const fl = Math.sin((T || 0) * 9) * r * .12;
      c.shadowColor = '#ffb35c'; c.shadowBlur = r * .8;
      [[-.7, 1.4], [0, 2], [.7, 1.4]].forEach(([dx, h], i) => {
        blob(c, '#f08a4b', () => { c.moveTo(x + r * (dx - .4), y - r * .5); c.quadraticCurveTo(x + r * (dx - .3), y - r * (h * .7), x + r * dx + (i % 2 ? -fl : fl), y - r * h); c.quadraticCurveTo(x + r * (dx + .3), y - r * (h * .7), x + r * (dx + .4), y - r * .5); });
        blob(c, '#ffc46b', () => { c.moveTo(x + r * (dx - .2), y - r * .5); c.quadraticCurveTo(x + r * dx, y - r * (h * .65), x + r * (dx + .2), y - r * .5); });
      });
      c.shadowBlur = 0;
      blob(c, '#c4561c', () => c.rect(x - r * 1, y - r * .6, r * 2, r * .25));
      break; }
  }
  c.restore();
}
// Feet at (x, y). s is pixels per unit (the angler is ~60 units tall). Returns the hand position.
function drawAngler(c, x, y, s, hat, o) {
  const T = o.T || 0, walk = o.walk ? Math.sin(T * 14) : 0, sit = o.sit;
  c.save(); c.lineCap = 'round';
  // legs
  c.strokeStyle = '#3a4a5a'; c.lineWidth = 5 * s;
  if (sit) {
    c.beginPath(); c.moveTo(x - 3 * s, y - 14 * s); c.lineTo(x + 8 * s, y - 14 * s); c.lineTo(x + 9 * s, y); c.stroke();
    c.beginPath(); c.moveTo(x + 1 * s, y - 14 * s); c.lineTo(x + 12 * s, y - 13 * s); c.lineTo(x + 14 * s, y - 1 * s); c.stroke();
  } else {
    c.beginPath(); c.moveTo(x, y - 18 * s); c.lineTo(x - 4 * s + walk * 5 * s, y); c.stroke();
    c.beginPath(); c.moveTo(x, y - 18 * s); c.lineTo(x + 4 * s - walk * 5 * s, y); c.stroke();
  }
  const by = sit ? y - 12 * s : y - 16 * s;
  // boots
  c.fillStyle = '#2a1a12';
  if (!sit) { c.beginPath(); c.ellipse(x - 4 * s + walk * 5 * s + 1.5 * s, y, 3.5 * s, 2 * s, 0, 0, 7); c.ellipse(x + 4 * s - walk * 5 * s + 1.5 * s, y, 3.5 * s, 2 * s, 0, 0, 7); c.fill(); }
  // body (ember jacket)
  c.fillStyle = o.coat || '#c4561c';
  c.beginPath(); c.moveTo(x - 8 * s, by); c.lineTo(x - 7 * s, by - 20 * s); c.quadraticCurveTo(x, by - 24 * s, x + 7 * s, by - 20 * s); c.lineTo(x + 8 * s, by); c.closePath(); c.fill();
  c.fillStyle = o.trim || '#a84715'; c.fillRect(x - 8 * s, by - 3 * s, 16 * s, 3 * s);
  // head
  const hx = x + 1 * s, hy = by - 30 * s, r = 8 * s;
  c.fillStyle = '#f1c9a0'; c.beginPath(); c.arc(hx, hy, r, 0, 7); c.fill();
  c.fillStyle = '#2a1a12'; c.beginPath(); c.arc(hx + 4 * s, hy - 1 * s, 1.2 * s, 0, 7); c.fill();
  c.fillStyle = 'rgba(220,110,80,.45)'; c.beginPath(); c.arc(hx + 3 * s, hy + 3 * s, 1.8 * s, 0, 7); c.fill();
  drawHat(c, hat, hx, hy, r, T);
  // arm
  const hand = { x: x + 13 * s, y: by - 14 * s };
  c.strokeStyle = o.coat || '#c4561c'; c.lineWidth = 4.5 * s;
  c.beginPath(); c.moveTo(x + 3 * s, by - 18 * s); c.lineTo(hand.x, hand.y); c.stroke();
  c.fillStyle = '#f1c9a0'; c.beginPath(); c.arc(hand.x, hand.y, 2.4 * s, 0, 7); c.fill();
  if (o.rodUp) { c.strokeStyle = ROD[S.rod].color; c.lineWidth = 2 * s; c.beginPath(); c.moveTo(hand.x - 3 * s, hand.y + 4 * s); c.lineTo(hand.x + 10 * s, hand.y - 34 * s); c.stroke(); }
  c.restore();
  return hand;
}
function drawChest(c, x, y, w, open) {
  const h = w * .62;
  c.save();
  c.fillStyle = '#7a4a2a'; c.fillRect(x - w / 2, y - h / 2, w, h);
  c.fillStyle = '#e0a830'; c.fillRect(x - w / 2, y - h * .08, w, h * .1); c.fillRect(x - w * .07, y - h * .2, w * .14, h * .3);
  c.fillStyle = '#5b3520';
  c.beginPath();
  if (open) { c.moveTo(x - w / 2, y - h / 2); c.lineTo(x - w * .44, y - h * 1.15); c.lineTo(x + w * .56, y - h * 1.15); c.lineTo(x + w / 2, y - h / 2); }
  else { c.moveTo(x - w / 2, y - h / 2); c.quadraticCurveTo(x, y - h * 1.1, x + w / 2, y - h / 2); }
  c.fill();
  if (open) { c.fillStyle = 'rgba(255,196,107,.55)'; c.beginPath(); c.ellipse(x, y - h / 2, w * .45, h * .2, 0, 0, 7); c.fill(); }
  c.restore();
}
function sizeCanvas(cv) {
  const r = cv.getBoundingClientRect(), d = Math.min(2, window.devicePixelRatio || 1);
  cv.width = Math.max(1, r.width * d); cv.height = Math.max(1, r.height * d);
  const c = cv.getContext('2d'); c.setTransform(d, 0, 0, d, 0, 0); return [c, r.width, r.height];
}
function paintHatCanvas(cv, id, locked) {
  const [c, w, h] = sizeCanvas(cv);
  const r = h * .2, x = w / 2, y = h * .72;
  if (locked) {
    c.fillStyle = getComputedStyle(document.documentElement).getPropertyValue('--line').trim() || '#ccc';
    c.beginPath(); c.arc(x, y, r, 0, 7); c.fill();
    c.font = `700 ${r * 1.4}px Fraunces, Georgia, serif`; c.textAlign = 'center'; c.fillText('?', x, y - r * 1.3);
    return;
  }
  c.fillStyle = '#f1c9a0'; c.beginPath(); c.arc(x, y, r, 0, 7); c.fill();
  c.fillStyle = '#2a1a12'; c.beginPath(); c.arc(x + r * .5, y - r * .1, r * .14, 0, 7); c.fill();
  drawHat(c, id, x, y, r, performance.now() / 1000);
}
// ---------- fish art ----------
function drawFish(ctx, L, f, sil) {
  const k = f.look, H = L * (k.h || .32);
  const body = sil || k.body, belly = sil || k.belly, fin = sil || k.fin;
  ctx.save();
  if (k.glow && !sil) { ctx.shadowColor = k.glow; ctx.shadowBlur = L * .18; }
  if (k.shape === 'eel') {
    const h = L * (k.h || .1);
    ctx.fillStyle = fin; ctx.beginPath();
    ctx.moveTo(-L * .5, 0); ctx.quadraticCurveTo(-L * .1, -h * 1.1, L * .3, -h * .75); ctx.lineTo(L * .3, h * .75); ctx.quadraticCurveTo(-L * .1, h * 1.1, -L * .5, 0); ctx.fill();
    ctx.shadowBlur = 0;
    const g = ctx.createLinearGradient(0, -h, 0, h); g.addColorStop(0, body); g.addColorStop(1, belly);
    ctx.fillStyle = g; ctx.beginPath();
    ctx.moveTo(L * .5, 0); ctx.quadraticCurveTo(L * .45, -h * .7, L * .3, -h * .6); ctx.quadraticCurveTo(-L * .1, -h * .7, -L * .48, 0); ctx.quadraticCurveTo(-L * .1, h * .7, L * .3, h * .6); ctx.quadraticCurveTo(L * .45, h * .7, L * .5, 0); ctx.fill();
    if (k.spots && !sil) { ctx.fillStyle = k.spots; for (let i = 0; i < 7; i++) { ctx.beginPath(); ctx.arc(L * (.3 - i * .1), (i % 2 ? -1 : 1) * h * .2, h * .12, 0, 7); ctx.fill(); } }
    if (!sil) { ctx.fillStyle = '#111'; ctx.beginPath(); ctx.arc(L * .4, -h * .15, h * .14, 0, 7); ctx.fill(); }
    ctx.restore(); return;
  }
  if (k.shape === 'ray') {
    ctx.fillStyle = fin; ctx.fillRect(-L * .55, -L * .012, L * .4, L * .024);
    const g = ctx.createRadialGradient(0, 0, 0, 0, 0, L * .35); g.addColorStop(0, belly); g.addColorStop(1, body);
    ctx.fillStyle = g; ctx.beginPath();
    ctx.moveTo(L * .32, 0); ctx.quadraticCurveTo(L * .05, -L * .34, -L * .02, -L * .32); ctx.quadraticCurveTo(-L * .12, -L * .05, -L * .2, 0); ctx.quadraticCurveTo(-L * .12, L * .05, -L * .02, L * .32); ctx.quadraticCurveTo(L * .05, L * .34, L * .32, 0); ctx.fill();
    if (!sil) { ctx.fillStyle = '#111'; ctx.beginPath(); ctx.arc(L * .2, -L * .04, L * .018, 0, 7); ctx.arc(L * .2, L * .04, L * .018, 0, 7); ctx.fill(); }
    ctx.restore(); return;
  }
  ctx.fillStyle = fin;
  ctx.beginPath(); ctx.moveTo(-L * .4, 0); ctx.lineTo(-L * .58, -H * .62); ctx.quadraticCurveTo(-L * .5, 0, -L * .58, H * .62); ctx.closePath(); ctx.fill();
  ctx.beginPath();
  if (k.sail) { ctx.moveTo(-L * .2, -H * .4); ctx.quadraticCurveTo(-L * .05, -H * 1.25, L * .16, -H * .42); }
  else { ctx.moveTo(-L * .14, -H * .42); ctx.quadraticCurveTo(L * .0, -H * .9, L * .1, -H * .44); }
  ctx.fill();
  ctx.beginPath(); ctx.moveTo(-L * .08, H * .42); ctx.quadraticCurveTo(-L * .02, H * .78, L * .06, H * .42); ctx.fill();
  ctx.shadowBlur = 0;
  const g = ctx.createLinearGradient(0, -H / 2, 0, H / 2); g.addColorStop(0, body); g.addColorStop(.55, body); g.addColorStop(1, belly);
  ctx.fillStyle = g;
  ctx.beginPath(); ctx.moveTo(L * .5, 0);
  ctx.bezierCurveTo(L * .38, -H * .66, -L * .26, -H * .6, -L * .42, 0);
  ctx.bezierCurveTo(-L * .26, H * .6, L * .38, H * .66, L * .5, 0); ctx.fill();
  if (!sil) {
    ctx.save(); ctx.clip();
    if (k.stripes) { ctx.fillStyle = k.stripes; ctx.globalAlpha = .7; for (let i = 0; i < 6; i++) ctx.fillRect(L * (.22 - i * .11), -H, L * .035, H * 1.1); }
    if (k.spots) { ctx.fillStyle = k.spots; ctx.globalAlpha = .85; for (let i = 0; i < 14; i++) { ctx.beginPath(); ctx.arc(L * (.3 - (i % 7) * .09), -H * (.05 + (i > 6 ? .22 : 0)) + ((i * 37) % 9) * H * .015, H * .055, 0, 7); ctx.fill(); } }
    ctx.restore();
    ctx.strokeStyle = 'rgba(0,0,0,.2)'; ctx.lineWidth = Math.max(1, L * .01);
    ctx.beginPath(); ctx.moveTo(L * .3, -H * .32); ctx.quadraticCurveTo(L * .24, 0, L * .3, H * .32); ctx.stroke();
    ctx.fillStyle = '#fffaf3'; ctx.beginPath(); ctx.arc(L * .38, -H * .1, H * .11, 0, 7); ctx.fill();
    ctx.fillStyle = '#111'; ctx.beginPath(); ctx.arc(L * .39, -H * .1, H * .065, 0, 7); ctx.fill();
    if (k.whiskers) { ctx.strokeStyle = fin; ctx.lineWidth = Math.max(1, L * .012); ctx.beginPath(); ctx.moveTo(L * .48, H * .05); ctx.quadraticCurveTo(L * .56, H * .4, L * .5, H * .7); ctx.moveTo(L * .47, H * .02); ctx.quadraticCurveTo(L * .6, H * .1, L * .62, H * .35); ctx.stroke(); }
  }
  ctx.restore();
}
function paintFishCanvas(cv, f, sil, t) {
  const r = cv.getBoundingClientRect(), dpr = Math.min(2, window.devicePixelRatio || 1);
  cv.width = Math.max(1, r.width * dpr); cv.height = Math.max(1, r.height * dpr);
  const ctx = cv.getContext('2d'); ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  const L = Math.min(r.width * .78, r.height * (f.look.shape === 'ray' ? 1.4 : f.look.shape === 'eel' ? 4 : 1.9 / (f.look.h || .32) * .45)) * (t == null ? 1 : .8 + .2 * t);
  ctx.translate(r.width / 2, r.height / 2);
  drawFish(ctx, L, f, sil ? getComputedStyle(document.documentElement).getPropertyValue('--line').trim() || '#999' : null);
}


// ---------- manual fishing ----------
const G = { mode: 'fish', phase: 'idle', t0: 0, wait: 0, fish: null, zone: [0, 0], speed: 1, resultAt: 0, bob: { x: .62, y: .62 }, walk: null };
function primary() {
  if (G.mode === 'map') { if (!G.walk) setMode('fish'); return; }
  if (G.phase === 'idle' || G.phase === 'done') return cast();
  if (G.phase === 'wait' || G.phase === 'cast') { G.phase = 'idle'; setHint('Too early. The bobber was still.'); breakStreak(); updateCastBtn(); return; }
  if (G.phase === 'bite') return hook();
}
function cast() {
  try { audio = audio || new AudioContext(); if (audio.state === 'suspended') audio.resume(); } catch { /* no sound here */ }
  G.bait = S.baitOn;
  if (S.baitOn !== 'worms') {
    S.bait[S.baitOn] = (S.bait[S.baitOn] || 0) - 1;
    if (S.bait[S.baitOn] <= 0) { delete S.bait[S.baitOn]; S.baitOn = 'worms'; }
  }
  G.phase = 'cast'; G.t0 = performance.now();
  G.bob = pondOf(S.pond).feature === 'ice' ? { x: .5, y: .775 } : { x: .5 + Math.random() * .3, y: .58 + Math.random() * .14 };
  G.wait = (2500 + Math.random() * 4000) * rod().speed * reelF() * (stirred() ? .5 : 1);
  $('catchbox').innerHTML = ''; G.resultAt = 0;
  setHint('');
  updateCastBtn(); renderTop();
}
function startBite() {
  G.opts = handOpts(G.bait);
  G.fish = rollFish(S.pond, G.opts, true);
  // Harder for rarer fish, and more so in later waters: a narrower zone, a faster marker, and rare
  // fish that fight (the marker surges and slows). Better rods and Wide hook gap widen the zone back.
  const r = rod(), pi = pondStep(S.pond), rf = G.fish.rf;
  const w = Math.max(.06, (.2 + r.zone + .0125 * S.up.hook) * (1 - .05 * pi) * (1 - .4 * rf));
  const c = w / 2 + Math.random() * (1 - w);
  G.zone = [c - w / 2, c + w / 2];
  G.speed = .7 + rf * .8 + pi * .07;
  G.fight = rf * (1 + pi) * .016;
  G.phase = 'bite'; G.t0 = performance.now();
  biteSound(G.fish.r >= 4);
  setHint(G.fish.r >= 4 ? 'Something heavy!' : 'Bite!', true);
  $('meter').hidden = false;
  $('zone').style.left = (G.zone[0] * 100) + '%';
  $('zone').style.width = (w * 100) + '%';
  updateCastBtn();
}
function markerPos(now) {
  const t = (now - G.t0) / 1000, x = ((t + (G.fight || 0) * Math.sin(t * 5)) * G.speed) % 2;
  return x < 1 ? x : 2 - x;
}

// ---------- the bite sound ----------
// A plop and a tug on the line, made on the spot (nothing to download). Heavy fish sound deeper.
// Phones that can also give a short buzz.
let audio = null;
function biteSound(heavy) {
  if (S.muted) return;
  // Inside Peiskos, the bite plays on the sound set picked in settings (and its Fish bites switch).
  let host = null;
  try { host = window.parent !== window ? window.parent : window.opener; } catch { /* another site */ }
  try {
    if (typeof host?.playSound === 'function') {
      host.playSound('bite');
      try { navigator.vibrate?.(heavy ? [60, 60, 90] : 60); } catch { /* no buzz */ }
      return;
    }
  } catch { /* fall back to the plop below */ }
  try {
    audio = audio || new AudioContext();
    if (audio.state === 'suspended') audio.resume();
    const t = audio.currentTime, out = audio.createGain();
    out.gain.value = .35; out.connect(audio.destination);
    // the plop: a quick falling tone
    const o = audio.createOscillator(), g = audio.createGain();
    o.type = 'sine'; o.frequency.setValueAtTime(heavy ? 420 : 760, t); o.frequency.exponentialRampToValueAtTime(heavy ? 90 : 180, t + .14);
    g.gain.setValueAtTime(.0001, t); g.gain.exponentialRampToValueAtTime(1, t + .01); g.gain.exponentialRampToValueAtTime(.0001, t + .2);
    o.connect(g).connect(out); o.start(t); o.stop(t + .22);
    // the splash: a short burst of filtered noise
    const n = audio.createBufferSource(), buf = audio.createBuffer(1, audio.sampleRate * .25, audio.sampleRate), d = buf.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / d.length, 3);
    const f = audio.createBiquadFilter(), ng = audio.createGain();
    f.type = 'bandpass'; f.frequency.value = heavy ? 700 : 1400; f.Q.value = .8; ng.gain.value = .5;
    n.buffer = buf; n.connect(f).connect(ng).connect(out); n.start(t + .02);
    // a second tug for the big ones
    if (heavy) { const o2 = audio.createOscillator(), g2 = audio.createGain(); o2.type = 'sine'; o2.frequency.setValueAtTime(300, t + .22); o2.frequency.exponentialRampToValueAtTime(70, t + .38); g2.gain.setValueAtTime(.0001, t + .22); g2.gain.exponentialRampToValueAtTime(.9, t + .23); g2.gain.exponentialRampToValueAtTime(.0001, t + .42); o2.connect(g2).connect(out); o2.start(t + .22); o2.stop(t + .45); }
  } catch { /* no sound here */ }
  try { navigator.vibrate?.(heavy ? [60, 60, 90] : 60); } catch { /* no buzz either */ }
}
const SPEAKER = '<path d="M4 9h3l5-4v14l-5-4H4z" fill="currentColor"/>';
function renderMute() {
  const b = $('muteBtn');
  b.innerHTML = `<svg viewBox="0 0 24 24" aria-hidden="true">${SPEAKER}${S.muted ? '<path d="M16 9l5 6M21 9l-5 6" stroke="currentColor" stroke-width="2" stroke-linecap="round"/>' : '<path d="M15.5 9a4 4 0 0 1 0 6M18 6.5a7.5 7.5 0 0 1 0 11" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/>'}</svg>`;
  b.setAttribute('aria-label', S.muted ? 'Sound off. Turn the bite sound on' : 'Sound on. Mute the bite sound');
  b.setAttribute('aria-pressed', String(!!S.muted)); b.title = S.muted ? 'Unmute' : 'Mute';
}
$('muteBtn').addEventListener('click', () => { S.muted = !S.muted; renderMute(); save(); });
function hook() {
  const m = markerPos(performance.now());
  $('meter').hidden = true;
  const [a, b] = G.zone, w = b - a;
  if (m >= a && m <= b) {
    const perfect = m >= a + w * .35 && m <= b - w * .35;
    if (perfect) addStreak(); else breakStreak();
    if (Math.random() < chestChance()) showChest(openChest());
    else {
      const c = rollCatch(G.fish, G.opts, perfect), notes = record(c, 'hand');
      if (G.opts.company) notes.push('together');
      showCatch(c, notes);
      dock.caught = { f: c.f, s: c.s, q: c.q };
    }
    setHint('');
  } else { showMiss('It slipped the hook.'); setHint(''); breakStreak(); }
  G.phase = 'done'; updateCastBtn(); save(); renderAll();
}
function escapeFish() { $('meter').hidden = true; setHint(''); showMiss('It got away.'); breakStreak(); G.phase = 'done'; updateCastBtn(); }

// ---------- perfect hook streak ----------
// Perfect hooks in a row, shown as a counter (no coin bonus).
// Anything less (a plain hook, a miss, a fish that gets away, striking too early) starts it over.
function addStreak() {
  S.streak = (S.streak || 0) + 1;
  const best = S.streak > (S.stats.bestStreak || 0);
  if (best) S.stats.bestStreak = S.streak;
  if (S.streak % 5 === 0) post(`${S.streak} perfect hooks in a row${best ? ', a new personal best' : ''}.`, true);
  renderStreak(true);
}
function breakStreak() { if (!S.streak) return; S.streak = 0; renderStreak(); }
function renderStreak(pop) {
  const el = $('streak');
  el.hidden = (S.streak || 0) < 2 || G.mode === 'map';
  if (el.hidden) return;
  el.innerHTML = `<img src="../../art/icon/fire-classic.webp" alt=""> ${S.streak} perfect in a row`;
  if (pop) { el.classList.remove('pop'); void el.offsetWidth; el.classList.add('pop'); }
}
function setHint(t, bite) { const h = $('hint'); h.textContent = t; h.className = 'hint' + (bite ? ' bite' : ''); }
function updateCastBtn() {
  const b = $('castBtn');
  if (G.mode === 'map') { b.textContent = G.walk ? 'Walking…' : 'Back to fishing'; b.className = 'cast'; return; }
  b.textContent = { idle: 'Cast', done: 'Cast again', cast: 'Waiting…', wait: 'Waiting…', bite: 'Hook it!' }[G.phase];
  b.className = 'cast' + (G.phase === 'bite' ? ' bite' : '');
}
function showCatch(c, notes) {
  const f = FISH[c.f], tags = [];
  if (c.g) tags.push('<span class="tag gold">Giant ×3</span>');
  if (c.p) tags.push('<span class="tag green">Perfect hook</span>');
  if (notes.includes('together')) tags.push(`<span class="tag green">Together +${Math.round((togetherBonus(G.opts.company) - 1) * 100)}%</span>`);
  if (notes.includes('new')) tags.push('<span class="tag">New species</span>');
  if (notes.includes('record')) tags.push('<span class="tag">Size record</span>');
  if (notes.includes('derbyfive')) tags.push(`<span class="tag gold">Derby: perfect fish${derby && derby.me ? `, ${derby.me.perfect} this week` : ''}</span>`);
  else if (notes.includes('derbybest')) tags.push('<span class="tag gold">Derby: your longest this week</span>');
  else if (notes.includes('derby')) tags.push('<span class="tag">Derby fish</span>');
  $('catchbox').innerHTML = `<div class="catch"><canvas id="catchCv"></canvas><div class="row"><h3>${f.name}</h3></div><div class="row">${rarHtml(f.r)}${starsHtml(c.q)}</div><div class="row"><span>${cm(c.s)} <small style="color:var(--muted)">(${f.min}–${f.max})</small></span><span class="val">+${fmt(c.v)}</span></div>${sizeHtml(c.t)}${tags.length ? '<div class="tags">' + tags.join('') + '</div>' : ''}</div>`;
  paintFishCanvas($('catchCv'), f, false, c.t / 100);
  G.resultAt = performance.now();
}
function showChest(res) {
  const h = res.hat && HAT[res.hat];
  $('catchbox').innerHTML = `<div class="catch"><canvas id="catchCv" style="height:84px"></canvas><h3>Treasure chest!</h3>${h ? `<div class="row"><span>${h.name}</span>${rarHtml(h.r)}</div><div class="row"><span>Gold</span><span class="val">+${fmt(res.coins)}</span></div><div class="tags"><span class="tag gold">New hat</span></div>` : `<div class="row"><span>Full of coins</span><span class="val">+${fmt(res.coins)}</span></div>`}</div>`;
  const [c, w, ht] = sizeCanvas($('catchCv'));
  drawChest(c, w * .32, ht * .78, ht * .7, true);
  if (h) { c.fillStyle = '#f1c9a0'; c.beginPath(); c.arc(w * .68, ht * .78, ht * .17, 0, 7); c.fill(); drawHat(c, h.id, w * .68, ht * .78, ht * .17, 0); }
  G.resultAt = performance.now() + 2500;
}
function showMiss(t) { $('catchbox').innerHTML = `<div class="catch miss"><h3>${t}</h3><div class="row" style="color:var(--muted)"><span>Tap while the marker crosses the green zone.</span></div></div>`; G.resultAt = performance.now(); }
function toastCatchSummary(n, v) { $('catchbox').innerHTML = `<div class="catch"><h3>Emptied the nets</h3><div class="row"><span>${n} fish</span><span class="val">+${fmt(v)}</span></div></div>`; G.resultAt = performance.now(); }

// ---------- map ----------
function setMode(m) {
  G.mode = m;
  if (m === 'map') { G.phase = 'idle'; $('meter').hidden = true; setHint(''); $('catchbox').innerHTML = ''; }
  $('mapNodes').hidden = m !== 'map'; $('mapTitle').hidden = m !== 'map';
  $('pondtag').hidden = m === 'map';
  renderStreak(); renderTogether();
  $('scene').setAttribute('aria-label', m === 'map' ? 'Map of waters' : 'Fishing spot. Tap or press Space to cast and hook.');
  renderMapNodes(); updateCastBtn();
}
const mapIdx = id => MAP.findIndex(n => n.id === id);
function walkTo(id) {
  const a = mapIdx(S.pond), b = mapIdx(id);
  if (a === b) { setMode('fish'); return; }
  const step = b > a ? 1 : -1, pts = [];
  for (let i = a; i !== b + step; i += step) pts.push(MAP[i]);
  G.walk = { pts, t0: performance.now(), dur: 520 * (pts.length - 1), to: id };
  updateCastBtn();
}
function walkPos(now) {
  // A frame's timestamp can be from just before the tap that started the walk, so never go below 0.
  const w = G.walk, k = Math.max(0, Math.min(1, (now - w.t0) / w.dur)), seg = k * (w.pts.length - 1), i = Math.min(w.pts.length - 2, Math.floor(seg)), f = seg - i;
  const p = w.pts[i], q = w.pts[i + 1];
  return { x: p.x + (q.x - p.x) * f, y: p.y + (q.y - p.y) * f, done: k >= 1, dir: q.x >= p.x ? 1 : -1 };
}
function renderMapNodes() {
  const el = $('mapNodes'); if (G.mode !== 'map') { el.innerHTML = ''; return; }
  el.innerHTML = MAP.map(n => {
    if (n.soon) return `<button class="node soon" type="button" data-node="${n.id}" style="left:${n.x}%;top:${n.y}%"><span class="hit"></span><span class="lbl">${n.soon}<small>Coming soon</small></span></button>`;
    const p = pondOf(n.id), own = S.ponds.includes(n.id), here = S.pond === n.id;
    const sub = here ? 'You are here' : own ? `${p.fish.filter(f => S.coll[f.id]).length}/${p.fish.length} found` : `Unlock · ${fmt(p.cost)}`;
    const tl = p.timed && timedLeft(p.timed) ? `${p.timed.name} biting, ${timedLeftText(p.timed)}` : '';
    const dl = derby && derby.derby && derby.derby.pond === n.id ? `this week's derby: ${FISH[derby.derby.fish] ? FISH[derby.derby.fish].name : 'a fish'}` : '';
    return `<button class="node${here ? ' here' : ''}" type="button" data-node="${n.id}" style="left:${n.x}%;top:${n.y}%" aria-label="${p.name}, ${sub}${tl ? ', ' + tl : ''}${dl ? ', ' + dl : ''}"${tl ? ` title="${tl}"` : ''}><span class="hit"></span><span class="lbl">${tl ? '<span class="moon" aria-hidden="true">☾</span>' : ''}${derby && derby.derby && derby.derby.pond === n.id ? '<span class="flag" title="This week\'s derby" aria-hidden="true">⚑</span>' : ''}${p.name}<small>${sub}</small></span></button>`;
  }).join('');
}
const trees = Array.from({ length: 70 }, (_, i) => [((i * 37) % 97) / 97, ((i * 53) % 89) / 89, (i * 7) % 3]);
function drawMap(now) {
  const T = now / 1000, c = ctx;
  c.setTransform(dpr, 0, 0, dpr, 0, 0);
  const g = c.createLinearGradient(0, 0, 0, H); g.addColorStop(0, '#c9d0a0'); g.addColorStop(1, '#b7c288'); c.fillStyle = g; c.fillRect(0, 0, W, H);
  // ground around each water: snow, sea, a dark crater, mangrove swamp, a reef, an ember glow...
  const BIOME = { cliffs: ['#5f8494', 1.8], ice: ['rgba(255,255,255,.6)', 2], aurora: ['rgba(30,40,60,.28)', 1.7], mist: ['rgba(240,244,240,.55)', 1.9], mangrove: ['rgba(60,80,40,.35)', 1.9], coral: ['#e8d8a8', 1.9], harbor: ['#55707c', 1.9], glacier: ['rgba(255,255,255,.65)', 2.1], springs: ['rgba(240,138,75,.3)', 1.9] };
  const Rb = Math.min(W, H) * .075;
  MAP.forEach(n => { const p = pondOf(n.id), bi = p && BIOME[p.feature]; if (!bi) return; c.fillStyle = bi[0]; c.beginPath(); c.ellipse(n.x / 100 * W, n.y / 100 * H, Rb * bi[1] * 1.15, Rb * bi[1] * .75, 0, 0, 7); c.fill(); });
  // mountains by the frozen lake and the glacier
  [[.93, .72], [.69, .74], [.97, .86], [.37, .2], [.6, .17]].forEach(([mx, my]) => {
    c.fillStyle = '#8a8f8a'; c.beginPath(); c.moveTo(W * mx - H * .07, H * my); c.lineTo(W * mx, H * my - H * .1); c.lineTo(W * mx + H * .07, H * my); c.fill();
    c.fillStyle = '#fbf8f0'; c.beginPath(); c.moveTo(W * mx - H * .025, H * my - H * .064); c.lineTo(W * mx, H * my - H * .1); c.lineTo(W * mx + H * .025, H * my - H * .064); c.fill();
  });
  // trees
  trees.forEach(([tx, ty, k]) => {
    const x = tx * W, y = ty * H;
    if (MAP.some(n => Math.hypot(n.x / 100 * W - x, n.y / 100 * H - y) < H * .13)) return;
    c.fillStyle = ['#5d7a3e', '#4b6a33', '#6e8a48'][k]; c.beginPath(); c.moveTo(x, y - H * .035); c.lineTo(x - H * .018, y); c.lineTo(x + H * .018, y); c.fill();
  });
  // path
  c.strokeStyle = 'rgba(122,74,42,.75)'; c.lineWidth = Math.max(2, H * .008); c.setLineDash([H * .018, H * .014]); c.lineCap = 'round';
  c.beginPath(); MAP.forEach((n, i) => { const x = n.x / 100 * W, y = n.y / 100 * H; i ? c.lineTo(x, y) : c.moveTo(x, y); }); c.stroke(); c.setLineDash([]);
  // waters
  const R = Math.min(W, H) * .075;
  MAP.forEach(n => {
    const x = n.x / 100 * W, y = n.y / 100 * H, p = !n.soon && pondOf(n.id);
    c.save();
    if (p) {
      const own = S.ponds.includes(n.id);
      const wg = c.createRadialGradient(x, y - R * .2, R * .1, x, y, R * 1.2); wg.addColorStop(0, p.feature === 'ice' ? '#e9f1f6' : p.water[0]); wg.addColorStop(1, p.feature === 'ice' ? '#b5cfdd' : p.water[1]);
      c.globalAlpha = own ? 1 : .55;
      c.fillStyle = '#e9dcc0'; c.beginPath(); c.ellipse(x, y, R * 1.35, R * .82, 0, 0, 7); c.fill();
      c.fillStyle = wg; c.beginPath(); c.ellipse(x, y, R * 1.2, R * .7, 0, 0, 7); c.fill();
      if (p.feature === 'aurora') { c.strokeStyle = `rgba(127,240,200,${.4 + .3 * Math.sin(T * 2)})`; c.lineWidth = 3; c.stroke(); }
      if (!own) { c.globalAlpha = 1; c.fillStyle = '#2a1a12'; c.fillRect(x - R * .18, y - R * .1, R * .36, R * .3); c.strokeStyle = '#2a1a12'; c.lineWidth = R * .07; c.beginPath(); c.arc(x, y - R * .12, R * .12, Math.PI, 0); c.stroke(); }
    } else {
      c.setLineDash([4, 4]); c.strokeStyle = 'rgba(42,26,18,.4)'; c.lineWidth = 2; c.fillStyle = 'rgba(255,250,243,.35)';
      c.beginPath(); c.ellipse(x, y, R * 1.1, R * .62, 0, 0, 7); c.fill(); c.stroke();
      c.fillStyle = 'rgba(42,26,18,.45)'; c.font = `700 ${R * .7}px Fraunces, Georgia, serif`; c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillText('?', x, y + R * .05);
    }
    c.restore();
  });
  // angler
  let pos, walking = false, dir = 1;
  if (G.walk) { const w = walkPos(now); pos = w; walking = true; dir = w.dir; if (w.done) { const to = G.walk.to; G.walk = null; S.pond = to; save(); renderAll(); setTimeout(() => { if (G.mode === 'map') setMode('fish'); }, 350); } }
  else pos = MAP[mapIdx(S.pond)];
  const s = H / 260;
  c.save(); c.translate(pos.x / 100 * W - R * 1.2, pos.y / 100 * H + R * .45); if (dir < 0) c.scale(-1, 1);
  c.fillStyle = 'rgba(0,0,0,.18)'; c.beginPath(); c.ellipse(0, 0, 10 * s, 3 * s, 0, 0, 7); c.fill();
  drawAngler(c, 0, 0, s, S.hat, { T, walk: walking, rodUp: true });
  c.restore();
}
// ---------- scene ----------
const cv = $('cv'), ctx = cv.getContext('2d');
let W = 0, H = 0, dpr = 1;
// Low resource mode in Peiskos: the water is drawn 30 times a second, one pixel per screen pixel.
let lowPower = false, lastDrawn = 0;
function resize() { const r = cv.getBoundingClientRect(); dpr = lowPower ? 1 : Math.min(2, window.devicePixelRatio || 1); W = r.width; H = r.height; cv.width = W * dpr; cv.height = H * dpr; }
new ResizeObserver(resize).observe(cv);
const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
const stars = Array.from({ length: 70 }, () => [Math.random(), Math.random() * .5, Math.random()]);
function hills(y, amp, col, seed, n) {
  ctx.fillStyle = col; ctx.beginPath(); ctx.moveTo(0, H);
  for (let i = 0; i <= 40; i++) { const x = i / 40; ctx.lineTo(x * W, y * H - amp * H * (Math.sin(x * n + seed) * .5 + Math.sin(x * n * 2.3 + seed * 2) * .3 + .5)); }
  ctx.lineTo(W, H); ctx.fill();
}
/** A mangrove: a round crown on a short trunk, standing on arched roots. s is the scale. */
function mangrove(x, y, s, col) {
  ctx.strokeStyle = col; ctx.lineWidth = Math.max(1.5, 4 * s); ctx.lineCap = 'round';
  for (let i = -2; i <= 2; i++) { ctx.beginPath(); ctx.moveTo(x, y - 30 * s); ctx.quadraticCurveTo(x + i * 9 * s, y - 26 * s, x + i * 12 * s, y); ctx.stroke(); }
  ctx.beginPath(); ctx.moveTo(x, y - 28 * s); ctx.lineTo(x, y - 50 * s); ctx.stroke();
  ctx.fillStyle = col; [[0, -62, 22], [-16, -54, 15], [16, -55, 16]].forEach(([dx, dy, r]) => { ctx.beginPath(); ctx.arc(x + dx * s, y + dy * s, r * s, 0, 7); ctx.fill(); });
}
/** A leaning palm with fronds that sway a little. */
function palm(x, y, s, T) {
  const top = { x: x - 18 * s, y: y - 80 * s }, sway = reduce ? 0 : Math.sin(T * .8) * 2 * s;
  ctx.strokeStyle = '#8a6a42'; ctx.lineWidth = Math.max(2, 5 * s); ctx.lineCap = 'round';
  ctx.beginPath(); ctx.moveTo(x, y); ctx.quadraticCurveTo(x - 2 * s, y - 50 * s, top.x, top.y); ctx.stroke();
  ctx.strokeStyle = '#3f7a3a'; ctx.lineWidth = Math.max(2, 4 * s);
  [-2.6, -1.9, -1.2, -.5, .2].forEach(a => { ctx.beginPath(); ctx.moveTo(top.x, top.y); ctx.quadraticCurveTo(top.x + Math.cos(a) * 22 * s, top.y + Math.sin(a) * 18 * s - 6 * s, top.x + Math.cos(a) * 34 * s + sway, top.y + Math.sin(a) * 12 * s + 14 * s); ctx.stroke(); });
}
/** What sits in or on the water at the later waters: reef, wreck, ice floes, steam, fog. */
function waterExtras(feature, T, wy) {
  if (feature === 'coral') {
    const cols = ['rgba(240,120,150,.4)', 'rgba(250,170,80,.4)', 'rgba(170,110,220,.35)', 'rgba(250,230,120,.35)'];
    for (let i = 0; i < 16; i++) { ctx.fillStyle = cols[i % 4]; ctx.beginPath(); ctx.ellipse((i * 67 % 100) / 100 * W, H * (.72 + (i * 13 % 7) / 28), W * (.03 + (i % 3) * .015), H * (.02 + (i % 2) * .015), 0, 0, 7); ctx.fill(); }
  } else if (feature === 'harbor') {
    // a sunken ship: the hull just breaking the surface and two leaning masts
    ctx.fillStyle = '#2a2420'; ctx.beginPath(); ctx.moveTo(W * .52, wy + H * .08); ctx.quadraticCurveTo(W * .66, wy + H * .03, W * .82, wy + H * .06); ctx.lineTo(W * .8, wy + H * .09); ctx.lineTo(W * .54, wy + H * .1); ctx.fill();
    ctx.strokeStyle = '#2a2420'; ctx.lineWidth = 4;
    [[.6, -.12], [.72, .1]].forEach(([x, lean]) => { const bx = W * x, by = wy + H * .07, tx = bx + lean * H, ty = by - H * .36; ctx.beginPath(); ctx.moveTo(bx, by); ctx.lineTo(tx, ty); ctx.stroke(); ctx.lineWidth = 3; ctx.beginPath(); ctx.moveTo(bx + (tx - bx) * .7 - W * .04, by + (ty - by) * .7); ctx.lineTo(bx + (tx - bx) * .7 + W * .04, by + (ty - by) * .7 + 4); ctx.stroke(); ctx.lineWidth = 4; });
  } else if (feature === 'glacier') {
    for (let i = 0; i < 6; i++) { const x = W * (.35 + (i * 37 % 60) / 100), y = wy + H * (.03 + (i * 11 % 5) / 40), bob = reduce ? 0 : Math.sin(T + i) * 1.5, w = W * (.025 + (i % 3) * .015);
      ctx.fillStyle = '#f6fbff'; ctx.beginPath(); ctx.moveTo(x - w, y + bob); ctx.lineTo(x - w * .5, y - w * .5 + bob); ctx.lineTo(x + w * .4, y - w * .35 + bob); ctx.lineTo(x + w, y + bob); ctx.fill();
      ctx.fillStyle = 'rgba(120,170,200,.35)'; ctx.fillRect(x - w, y + bob, w * 2, 2); }
  } else if (feature === 'springs') {
    for (let i = 0; i < 10; i++) { const k = ((T * .15 + i / 10) % 1), x = W * ((i * 43 % 100) / 100) + Math.sin(T + i) * 8, y = wy + H * .2 - k * H * .3; ctx.fillStyle = `rgba(255,240,230,${.18 * (1 - k)})`; ctx.beginPath(); ctx.arc(x, y, H * (.02 + k * .04), 0, 7); ctx.fill(); }
    for (let i = 0; i < 14; i++) { const k = ((T * .25 + i / 14) % 1), x = W * ((i * 61 % 100) / 100) + Math.sin(T * 2 + i) * 10; ctx.fillStyle = `rgba(255,${150 + i % 3 * 30},60,${1 - k})`; ctx.fillRect(x, H * (.9 - k * .8), 2, 2); }
  } else if (feature === 'mist') {
    for (let i = 0; i < 5; i++) { const x = ((i * .31 + T * .012 * (i % 2 ? 1 : -1)) % 1.4 + 1.4) % 1.4 - .2; ctx.fillStyle = 'rgba(244,246,242,.3)'; ctx.beginPath(); ctx.ellipse(x * W, wy + H * (-.01 + i * .045), W * .35, H * .035, 0, 0, 7); ctx.fill(); }
  }
}
function drawScene(now) {
  const p = pondOf(S.pond), T = now / 1000, horizon = .46;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  let g = ctx.createLinearGradient(0, 0, 0, H * horizon); g.addColorStop(0, p.sky[0]); g.addColorStop(1, p.sky[1]);
  ctx.fillStyle = g; ctx.fillRect(0, 0, W, H * horizon + 2);
  if (p.feature === 'aurora') {
    stars.forEach(s => { ctx.fillStyle = `rgba(255,255,240,${.4 + .5 * Math.sin(T * 2 + s[2] * 9) ** 2})`; ctx.fillRect(s[0] * W, s[1] * H * .8, 1.5, 1.5); });
    for (let b = 0; b < 3; b++) {
      ctx.beginPath();
      for (let i = 0; i <= 30; i++) { const x = i / 30; const y = (.12 + b * .06) * H + Math.sin(x * 5 + T * .4 + b) * H * .04; i ? ctx.lineTo(x * W, y) : ctx.moveTo(x * W, y); }
      ctx.strokeStyle = b === 1 ? 'rgba(255,170,100,.25)' : 'rgba(110,240,190,.28)'; ctx.lineWidth = H * .05; ctx.stroke();
    }
    ctx.fillStyle = '#f3ead6'; ctx.beginPath(); ctx.arc(W * .8, H * .13, H * .04, 0, 7); ctx.fill();
  } else if (p.feature === 'springs') {
    // no sun here, just a red glow behind the hills
    g = ctx.createRadialGradient(W * .5, H * horizon, 0, W * .5, H * horizon, W * .6); g.addColorStop(0, 'rgba(255,140,60,.5)'); g.addColorStop(1, 'rgba(255,140,60,0)');
    ctx.fillStyle = g; ctx.fillRect(0, 0, W, H * horizon + 2);
  } else {
    ctx.fillStyle = p.feature === 'mist' ? 'rgba(255,252,244,.7)' : p.feature === 'harbor' ? 'rgba(255,200,150,.85)' : 'rgba(255,240,200,.85)';
    ctx.beginPath(); ctx.arc(W * .74, H * (horizon - .05), H * .07, 0, 7); ctx.fill();
  }
  if (p.feature === 'cliffs') { hills(horizon + .01, .32, p.far, 1, 4); }
  else if (p.feature === 'ice') { hills(horizon + .01, .1, p.far, 2, 3); }
  else if (p.feature === 'glacier') { hills(horizon + .01, .4, '#dfeaf2', 2, 5); hills(horizon + .01, .24, '#c6d9e6', 5, 7); }
  else if (p.feature === 'springs') {
    hills(horizon + .01, .26, p.far, 1, 5);
    ctx.strokeStyle = `rgba(255,120,40,${.5 + .2 * Math.sin(T * 2)})`; ctx.lineWidth = 2;
    for (let i = 0; i < 7; i++) { const x = (i * 29 % 100) / 100 * W; ctx.beginPath(); ctx.moveTo(x, H * (horizon - .02)); ctx.lineTo(x + 6, H * (horizon - .08 - (i % 3) * .03)); ctx.lineTo(x + 2, H * (horizon - .14 - (i % 3) * .03)); ctx.stroke(); }
  }
  else if (p.feature === 'coral') {
    hills(horizon + .005, .02, '#bfe6e8', 1, 3);
    ctx.fillStyle = '#e8d8a8'; ctx.beginPath(); ctx.ellipse(W * .3, H * horizon, W * .17, H * .03, 0, Math.PI, 0); ctx.fill();
    ctx.fillStyle = p.far; ctx.beginPath(); ctx.ellipse(W * .3, H * horizon, W * .12, H * .05, 0, Math.PI, 0); ctx.fill();
    palm(W * .26, H * horizon - H * .02, H * .0016, T); palm(W * .34, H * horizon - H * .03, H * .002, T + 1);
  }
  else hills(horizon + .01, p.feature === 'mangrove' ? .05 : .1, p.far, 3, 6);
  if (p.feature === 'mist') {
    ctx.fillStyle = '#6f7d73';
    for (let i = 0; i < 26; i++) { const x = (i * 41 % 100) / 100 * W, h = H * (.06 + (i * 7 % 5) / 60), y = H * (horizon + .01); ctx.beginPath(); ctx.moveTo(x - h * .3, y); ctx.lineTo(x, y - h); ctx.lineTo(x + h * .3, y); ctx.fill(); }
  }
  if (p.feature === 'mangrove') for (let i = 0; i < 7; i++) mangrove(W * ((i * 37 % 100) / 100), H * (horizon + .01), H * .0011 * (1 + (i % 3) * .2), '#3e4a2a');
  if (p.feature === 'harbor') {
    // the old town across the water: roofs and a lighthouse
    ctx.fillStyle = '#3c3f48';
    for (let i = 0; i < 9; i++) { const x = W * (.05 + i * .1), w = W * .07, h = H * (.04 + (i * 7 % 4) * .015), y = H * (horizon + .01); ctx.fillRect(x, y - h, w, h); ctx.beginPath(); ctx.moveTo(x - 2, y - h); ctx.lineTo(x + w / 2, y - h - H * .025); ctx.lineTo(x + w + 2, y - h); ctx.fill(); }
    ctx.fillStyle = '#e9e2d4'; ctx.fillRect(W * .9, H * (horizon - .16), W * .02, H * .17);
    ctx.fillStyle = `rgba(255,220,140,${.5 + .5 * Math.max(0, Math.sin(T * 1.5))})`; ctx.beginPath(); ctx.arc(W * .91, H * (horizon - .17), H * .015, 0, 7); ctx.fill();
  }
  if (p.feature === 'birches') {
    for (let i = 0; i < 16; i++) { const x = (i * 71 % 100) / 100 * W, h = H * (.12 + (i * 13 % 7) / 60); ctx.fillStyle = '#efe9dc'; ctx.fillRect(x, H * horizon - h, 3, h); ctx.fillStyle = '#7f8f5a'; ctx.beginPath(); ctx.ellipse(x + 1.5, H * horizon - h, 8, 12, 0, 0, 7); ctx.fill(); }
  }
  // water
  const wy = H * horizon;
  g = ctx.createLinearGradient(0, wy, 0, H); g.addColorStop(0, p.water[0]); g.addColorStop(1, p.water[1]);
  ctx.fillStyle = g; ctx.fillRect(0, wy, W, H - wy);
  if (p.feature === 'ice') {
    ctx.fillStyle = '#e9f1f6'; ctx.fillRect(0, wy, W, H - wy);
    ctx.fillStyle = 'rgba(160,190,210,.35)'; for (let i = 0; i < 8; i++) ctx.fillRect(0, wy + (H - wy) * i / 8, W, 1);
  }
  ctx.strokeStyle = p.feature === 'ice' ? 'rgba(120,150,170,.25)' : p.feature === 'springs' ? 'rgba(255,220,160,.3)' : 'rgba(255,250,240,.16)'; ctx.lineWidth = 1;
  for (let i = 0; i < 14; i++) { const y = wy + (H - wy) * (i + .5) / 14, off = reduce ? 0 : Math.sin(T * .6 + i) * 20; ctx.beginPath(); ctx.moveTo(((i * 53) % 100) / 100 * W + off, y); ctx.lineTo(((i * 53) % 100) / 100 * W + off + 30 + i * 4, y); ctx.stroke(); }
  waterExtras(p.feature, T, wy);
  // idle rods planted along the shore for this pond
  const here = S.slots.filter(sl => sl.pond === S.pond);
  here.forEach((sl, i) => {
    const bx = W * (.28 + i * .11), by = H * .97;
    ctx.strokeStyle = '#3a2516'; ctx.lineWidth = 2; ctx.beginPath(); ctx.moveTo(bx, by); ctx.lineTo(bx + W * .05, H * .7); ctx.stroke();
    const full = sl.net.length >= netCap();
    ctx.fillStyle = full ? '#ffc46b' : '#f08a4b'; ctx.beginPath(); ctx.arc(bx + W * .05, H * .7, 3, 0, 7); ctx.fill();
    ctx.strokeStyle = 'rgba(255,250,240,.4)'; ctx.lineWidth = 1; ctx.beginPath(); ctx.moveTo(bx + W * .05, H * .7); ctx.lineTo(bx + W * .08, H * (.62 + i * .015)); ctx.stroke();
  });
  // near shore / reeds / dock
  if (p.feature === 'ice') { ctx.fillStyle = '#ffffff'; ctx.beginPath(); ctx.ellipse(W * .1, H * 1.02, W * .25, H * .14, 0, 0, 7); ctx.fill(); }
  else {
    ctx.fillStyle = p.near; ctx.beginPath(); ctx.moveTo(0, H); ctx.lineTo(0, H * .78); ctx.quadraticCurveTo(W * .12, H * .8, W * .22, H); ctx.fill();
    if (p.feature === 'mangrove') mangrove(W * .9, H * .9, H * .0034, '#2e3820');
    if (p.feature === 'coral') palm(W * .9, H * .97, H * .0045, T);
    if (p.feature === 'harbor') { ctx.fillStyle = '#4a3a2a'; [.8, .87, .94].forEach((x, i) => ctx.fillRect(W * x, H * (.66 + i * .04), 7, H)); ctx.fillStyle = '#5a4630'; ctx.fillRect(W * .78, H * .66, W * .22, H * .02); }
    if (p.feature === 'springs') { ctx.fillStyle = '#16100c'; ctx.beginPath(); ctx.moveTo(W * .78, H); ctx.lineTo(W * .82, H * .8); ctx.lineTo(W * .9, H * .76); ctx.lineTo(W, H * .72); ctx.lineTo(W, H); ctx.fill(); ctx.strokeStyle = `rgba(255,120,40,${.6 + .3 * Math.sin(T * 3)})`; ctx.lineWidth = 2; ctx.beginPath(); ctx.moveTo(W * .84, H); ctx.lineTo(W * .87, H * .85); ctx.lineTo(W * .92, H * .8); ctx.stroke(); }
    if (p.feature === 'reeds' || p.feature === 'birches' || p.feature === 'mist') {
      for (let i = 0; i < 18; i++) { const x = W * (.82 + i * .012), sway = reduce ? 0 : Math.sin(T * 1.2 + i) * 3; ctx.strokeStyle = i % 3 ? '#556b35' : '#6e8442'; ctx.lineWidth = 2; ctx.beginPath(); ctx.moveTo(x, H); ctx.quadraticCurveTo(x, H * .82, x + sway, H * (.66 + (i % 4) * .03)); ctx.stroke(); if (i % 4 === 0) { ctx.fillStyle = '#5b3a20'; ctx.fillRect(x + sway - 2, H * (.66 + (i % 4) * .03), 4, 12); } }
    }
  }
  // dock
  if (p.feature !== 'ice') {
  const len = .2 + .13 * friendsHere().length;
  ctx.fillStyle = '#7a4a2a'; ctx.fillRect(0, H * .86, W * len, H * .03);
  ctx.fillStyle = '#5b3520'; ctx.fillRect(W * .06, H * .86, 6, H * .14); for (let k = .18; k < len; k += .13) ctx.fillRect(W * k, H * .86, 6, H * .14); }
  // the angler on the dock (or the ice), holding the rod
  const tipX = W * .3, tipY = H * .5;
  const bend = G.phase === 'bite' ? 12 * Math.sin(T * 20) : 0;
  const sc = H / 210, feetY = p.feature === 'ice' ? H * .95 : H * .917;
  // Derby winners hang over the dock, above whoever caught them.
  const pw = Math.max(40, W * .075);
  if (S.derby.trophy) drawPlaque(W * .09, H * .5, pw, S.derby.trophy);
  friendsHere().forEach((o, i) => { if (o.status.trophy) drawPlaque(W * (.22 + i * .13), H * .5, pw, o.status.trophy); });
  drawFriends(T, sc, feetY);
  const hand = drawAngler(ctx, W * .09, feetY, sc, S.hat, { T, sit: true });
  ctx.strokeStyle = ROD[S.rod].color; ctx.lineWidth = Math.max(3, sc * 2.4); ctx.lineCap = 'round';
  ctx.beginPath(); ctx.moveTo(hand.x - 8 * sc, hand.y + 8 * sc); ctx.quadraticCurveTo(W * .2, H * .6 + bend, tipX, tipY + bend); ctx.stroke();
  if (p.feature === 'ice') { ctx.fillStyle = '#3e5a6c'; ctx.beginPath(); ctx.ellipse(W * .5, H * .78, W * .07, H * .025, 0, 0, 7); ctx.fill(); }
  // line + bobber
  if (G.phase !== 'idle' && G.phase !== 'done') {
    let bx = G.bob.x * W, by = G.bob.y * H;
    const el = now - G.t0;
    if (G.phase === 'cast') { const k = Math.min(1, el / 600); bx = tipX + (bx - tipX) * k; by = tipY + (by - tipY) * k - Math.sin(k * Math.PI) * H * .2; if (k >= 1) { G.phase = 'wait'; G.t0 = now; } }
    else if (G.phase === 'wait') { by += Math.sin(T * 2.4) * 1.5; if (el > G.wait) startBite(); }
    else if (G.phase === 'bite') {
      by += (Math.sin(T * 14) > .2 ? 5 : 0);
      const ph = markerPos(now); $('mark').style.left = (ph * 100) + '%';
      if (el > 3200) escapeFish();
      ctx.strokeStyle = 'rgba(255,250,240,.6)'; ctx.lineWidth = 1.5;
      for (let r = 0; r < 3; r++) { const rr = ((T * 30 + r * 12) % 36); ctx.globalAlpha = 1 - rr / 36; ctx.beginPath(); ctx.ellipse(bx, by + 4, rr, rr * .3, 0, 0, 7); ctx.stroke(); }
      ctx.globalAlpha = 1;
    }
    ctx.strokeStyle = 'rgba(255,250,240,.7)'; ctx.lineWidth = 1; ctx.beginPath(); ctx.moveTo(tipX, tipY + bend); ctx.quadraticCurveTo((tipX + bx) / 2, Math.max(tipY, by) + 10, bx, by); ctx.stroke();
    if (G.phase !== 'cast') { ctx.strokeStyle = 'rgba(255,250,240,.3)'; ctx.beginPath(); ctx.ellipse(bx, by + 4, 10, 3, 0, 0, 7); ctx.stroke(); }
    ctx.fillStyle = '#fffaf3'; ctx.beginPath(); ctx.arc(bx, by, 5, 0, Math.PI); ctx.fill();
    ctx.fillStyle = '#e1452b'; ctx.beginPath(); ctx.arc(bx, by, 5, Math.PI, 0); ctx.fill();
  }
  drawDockTags(sc, feetY);
  if (G.resultAt && now - G.resultAt > 3200 && G.phase !== 'bite') { $('catchbox').innerHTML = ''; G.resultAt = 0; }
}

// ---------- friends on the dock ----------
// Others at the fire with the game open. Peiskos passes on what each one is doing; whoever's at
// the same water sits on the dock with you (three fit beside you), the rest get a note in the corner.
const dock = { others: new Map(), sent: '', sentAt: 0, caught: null, stir: null, notes: [], shown: '' };
const COATS = [['#3d6f9a', '#2c5478'], ['#4f7a3a', '#3a5c2a'], ['#7a4a8a', '#5c3468'], ['#b08a2a', '#8a6a1a'], ['#3a8a80', '#2a6a62'], ['#a8445a', '#863244']];
const coatOf = id => COATS[Math.abs(id) % COATS.length];
function friendsHere() { return [...dock.others.values()].filter(o => o.status.pond === S.pond && !G.walk).slice(0, 3); }

// ---------- fishing together ----------
// Friends at the same water pay off: each one beside you (up to three) adds 5% to what your hand
// catches sell for. When one of them lands a rare or better fish, the water's stirred up and
// bites come twice as fast for everyone else there for 30 seconds. Friends at other waters are a tap
// away, and a good catch can be cheered. None of it touches the leaderboard or the derby.
const TOGETHER_STEP = .05, STIR_MS = 30000;
const togetherBonus = n => 1 + TOGETHER_STEP * Math.min(3, n || 0);
const stirred = () => !!dock.stir && dock.stir.pond === S.pond && performance.now() < dock.stir.until;
/** Walks to a friend's water, if you've unlocked it. */
function goTo(pid) {
  const p = pondOf(pid);
  if (!p || G.walk || (pid === S.pond && G.mode !== 'map')) return;
  if (!S.ponds.includes(pid)) {
    $('catchbox').innerHTML = `<div class="catch miss"><h3>${esc(p.name)} is locked</h3><div class="row" style="color:var(--muted)"><span>Unlock it on the map to fish there.</span></div></div>`;
    G.resultAt = performance.now();
    return;
  }
  setMode('map'); walkTo(pid);
}
const NOTE_MS = { cheer: 10000, cheered: 6000 };
/** What's going on with friends, in the scene's corner: company, a stirred water, friends elsewhere, catches to cheer. */
function renderTogether() {
  const el = $('together'), now = performance.now();
  dock.notes = dock.notes.filter(n => now - n.at < NOTE_MS[n.kind]);
  let h = '';
  if (G.mode !== 'map' && !G.walk) {
    const here = friendsHere();
    if (here.length) h += `<div class="tg">Fishing with ${here.length === 1 ? esc(here[0].name) : `${here.length} friends`} · +${Math.round((togetherBonus(here.length) - 1) * 100)}% coins</div>`;
    if (stirred()) h += `<div class="tg stir">${esc(dock.stir.by)}'s ${esc(FISH[dock.stir.f].name)} stirred the water: faster bites</div>`;
    const away = [...dock.others.values()].filter(o => o.status.pond !== S.pond);
    away.slice(0, 3).forEach(o => {
      const p = pondOf(o.status.pond), name = p ? p.name : 'another water';
      h += p && S.ponds.includes(p.id)
        ? `<button class="tg go" type="button" data-act="go-friend" data-id="${esc(p.id)}">${esc(o.name)} is at ${esc(name)} <b>Join</b></button>`
        : `<div class="tg">${esc(o.name)} is at ${esc(name)}</div>`;
    });
    if (away.length > 3) h += `<div class="tg">+${away.length - 3} more fishing elsewhere</div>`;
    const more = [...dock.others.values()].filter(o => o.status.pond === S.pond).length - here.length;
    if (more > 0) h += `<div class="tg">+${more} more on this water</div>`;
    // The newest one only: the size and stars are already over their seat, and the corner stays small.
    const n = dock.notes[dock.notes.length - 1], f = n && FISH[n.f];
    if (f && n.kind === 'cheered') h += `<div class="tg cheer">${esc(n.name)} cheered your ${esc(f.name)}</div>`;
    else if (f) h += `<button class="tg cheer" type="button" data-act="cheer" data-i="${dock.notes.length - 1}" ${n.done ? 'disabled' : ''} aria-label="${n.done ? 'Cheered' : 'Cheer'} ${esc(n.name)}'s ${esc(f.name)}"><span class="r${f.r}">${esc(n.name)}'s ${esc(f.name)}</span> <b>${n.done ? 'Cheered' : 'Cheer'}</b></button>`;
  }
  if (h === dock.shown) return;
  dock.shown = h; el.innerHTML = h;
}
function cheer(i) {
  const n = dock.notes[i];
  if (!n || n.done || n.kind !== 'cheer') return;
  n.done = true;
  toPeiskos({ kind: 'cheer', to: n.userId, f: n.f });
  renderTogether();
}
/** A friend at the fire cheered one of your catches. */
function onCheer(m) {
  if (!FISH[m.f]) return;
  dock.notes.push({ kind: 'cheered', name: String(m.name || 'Someone').slice(0, 24), f: m.f, at: performance.now() });
  dock.notes = dock.notes.slice(-4);
  renderTogether();
}
function dockStatus() {
  const phase = G.mode === 'map' || G.walk ? 'idle' : G.phase === 'cast' || G.phase === 'wait' ? 'wait' : G.phase === 'bite' ? 'bite' : 'idle';
  const tr = S.derby.trophy;
  return { pond: S.pond, hat: S.hat, rod: S.rod, phase, bob: phase === 'idle' ? null : [Math.round(G.bob.x * 100) / 100, Math.round(G.bob.y * 100) / 100], trophy: tr ? { f: tr.f, s: tr.s } : null, wins: S.derby.wins };
}
/** Tells the fire when anything the others would see has changed (a catch right away). */
function dockTick(now) {
  if (!ready) return;
  const st = dockStatus(), key = JSON.stringify(st);
  if (!dock.caught && (key === dock.sent || now - dock.sentAt < 300)) return;
  dock.sent = key; dock.sentAt = now;
  toPeiskos({ kind: 'status', status: Object.assign(st, { caught: dock.caught }) });
  dock.caught = null;
}
/** A derby winner, mounted on a little wooden plaque by the angler, with its length. */
function drawPlaque(x, y, w, tr) {
  const f = FISH[tr.f]; if (!f) return;
  const h = w * .62;
  ctx.save();
  ctx.strokeStyle = '#3a2516'; ctx.lineWidth = 1; ctx.beginPath(); ctx.moveTo(x - w * .3, y - h / 2); ctx.lineTo(x, y - h * .85); ctx.lineTo(x + w * .3, y - h / 2); ctx.stroke();
  ctx.fillStyle = '#8a5a30'; ctx.beginPath(); ctx.roundRect(x - w / 2, y - h / 2, w, h, w * .08); ctx.fill();
  ctx.strokeStyle = '#c8962e'; ctx.lineWidth = Math.max(1, w * .03); ctx.stroke();
  ctx.translate(x, y - h * .08); drawFish(ctx, w * .78, f, null); ctx.translate(-x, -(y - h * .08));
  ctx.fillStyle = '#fff4d0'; ctx.font = `800 ${Math.max(8, Math.round(w * .15))}px 'Nunito Sans', sans-serif`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  ctx.fillText(cm(tr.s), x, y + h * .33);
  ctx.restore();
}
function drawFriends(T, sc, feetY) {
  const ice = pondOf(S.pond).feature === 'ice';
  friendsHere().forEach((o, i) => {
    const st = o.status, fx = .22 + i * .13, [coat, trim] = coatOf(o.userId);
    // On the ice everyone fishes through their own hole, in front of them like yours is.
    if (ice) { ctx.fillStyle = '#3e5a6c'; ctx.beginPath(); ctx.ellipse(W * Math.min(.95, .5 + fx - .09), H * .78, W * .055, H * .022, 0, 0, 7); ctx.fill(); }
    const hd = drawAngler(ctx, W * fx, feetY, sc, HAT[st.hat] ? st.hat : 'bucket', { T: T + i, sit: true, coat, trim });
    const tx = W * (fx + .21), ty = H * (.5 + i * .01), bend = st.phase === 'bite' ? 10 * Math.sin(T * 20) : 0;
    ctx.strokeStyle = (ROD[st.rod] || ROD.willow).color; ctx.lineWidth = Math.max(3, sc * 2.4); ctx.lineCap = 'round';
    ctx.beginPath(); ctx.moveTo(hd.x - 8 * sc, hd.y + 8 * sc); ctx.quadraticCurveTo(W * (fx + .11), H * .6 + bend, tx, ty + bend); ctx.stroke();
    if (!st.bob) return;
    // Their bobber sits where it would in front of them.
    const bx = W * Math.min(.95, st.bob[0] + fx - .09), by = H * st.bob[1] + (st.phase === 'bite' && Math.sin(T * 14) > .2 ? 5 : 0);
    ctx.strokeStyle = 'rgba(255,250,240,.55)'; ctx.lineWidth = 1; ctx.beginPath(); ctx.moveTo(tx, ty + bend); ctx.quadraticCurveTo((tx + bx) / 2, Math.max(ty, by) + 10, bx, by); ctx.stroke();
    if (st.phase === 'bite') {
      ctx.strokeStyle = 'rgba(255,250,240,.6)'; ctx.lineWidth = 1.5;
      for (let r = 0; r < 3; r++) { const rr = ((T * 30 + r * 12) % 36); ctx.globalAlpha = 1 - rr / 36; ctx.beginPath(); ctx.ellipse(bx, by + 4, rr, rr * .3, 0, 0, 7); ctx.stroke(); }
      ctx.globalAlpha = 1;
    }
    ctx.fillStyle = '#fffaf3'; ctx.beginPath(); ctx.arc(bx, by, 4.5, 0, Math.PI); ctx.fill();
    ctx.fillStyle = coat; ctx.beginPath(); ctx.arc(bx, by, 4.5, Math.PI, 0); ctx.fill();
  });
}
function pill(text, x, y, h, bg, fg, align) {
  const w = ctx.measureText(text).width + 16, left = align === 'right' ? x - w : align === 'left' ? x : x - w / 2;
  ctx.fillStyle = bg; ctx.beginPath(); ctx.roundRect(left, y - h / 2, w, h, h / 2); ctx.fill();
  ctx.fillStyle = fg; ctx.textAlign = 'left'; ctx.fillText(text, left + 8, y);
}
// Rarity colors from the dark theme, so they read on the dark pill (Common to Legendary).
const RARITY_ON_DARK = ['#d8cabd', '#8fbf7a', '#7fb6e0', '#c49ae8', '#ffc46b'];
/** A friend's catch: the fish's name in its rarity color, then its size and stars. */
function catchPill(f, rest, x, y, h) {
  const col = RARITY_ON_DARK[f.r - 1], nw = ctx.measureText(f.name + ' ').width, w = nw + ctx.measureText(rest).width + 16, left = Math.max(4, Math.min(W - w - 4, x - w / 2));
  ctx.fillStyle = 'rgba(31,24,19,.88)'; ctx.beginPath(); ctx.roundRect(left, y - h / 2, w, h, h / 2); ctx.fill();
  ctx.strokeStyle = col; ctx.lineWidth = 1.5; ctx.stroke();
  ctx.textAlign = 'left'; ctx.fillStyle = col; ctx.fillText(f.name + ' ', left + 8, y);
  ctx.fillStyle = '#fffaf3'; ctx.fillText(rest, left + 8 + nw, y);
}
/** Names under each seat, and what a friend just landed. (Who's fishing elsewhere is in the corner: renderTogether.) */
function drawDockTags(sc, feetY) {
  const here = friendsHere();
  if (!here.length) return;
  const th = Math.max(18, sc * 10), small = `700 ${Math.round(Math.max(11, sc * 6.5))}px 'Nunito Sans', sans-serif`;
  ctx.save(); ctx.textBaseline = 'middle'; ctx.font = small;
  const tagY = Math.min(H - th / 2 - 4, feetY + H * .04);
  if (here.length) pill('you', W * .09 + 4 * sc, tagY, th, 'rgba(196,86,28,.92)', '#fffaf3');
  here.forEach((o, i) => {
    const fx = W * (.22 + i * .13) + 4 * sc;
    pill(o.status.wins ? `${o.name} · ${o.status.wins} derby win${o.status.wins > 1 ? 's' : ''}` : o.name, fx, tagY, th, 'rgba(31,24,19,.72)', '#fffaf3');
    const c = o.caught, f = c && FISH[c.f];
    if (f && performance.now() - o.caughtSeen < 5000) { ctx.font = `800 ${Math.round(Math.max(11, sc * 6))}px 'Nunito Sans', sans-serif`; catchPill(f, `· ${cm(c.s)} ${'★'.repeat(c.q)}`, fx, feetY - 62 * sc - (i % 2) * (th + 4), th); ctx.font = small; }
  });
  ctx.restore();
}
function onDock(m) {
  if (!m.status) { dock.others.delete(m.userId); renderTogether(); return; }
  const was = dock.others.get(m.userId), c = m.status.caught, name = String(m.name || 'Someone').slice(0, 24), now = performance.now();
  // A catch shows for a few seconds after it comes in, once.
  const fresh = c && (!was || !was.caught || was.caught.at !== c.at);
  dock.others.set(m.userId, { userId: m.userId, name, status: m.status,
    caught: fresh ? c : was ? was.caught : null, caughtSeen: fresh ? now : was ? was.caughtSeen : 0 });
  const f = fresh && FISH[c.f];
  if (f) {
    // Rare or better stirs up the water they're at; that, or four stars and up, is worth a cheer.
    if (f.r >= 3) dock.stir = { pond: m.status.pond, until: now + STIR_MS, by: name, f: c.f };
    if (f.r >= 3 || c.q >= 4) { dock.notes.push({ kind: 'cheer', userId: m.userId, name, f: c.f, s: c.s, q: c.q, at: now }); dock.notes = dock.notes.slice(-4); }
  }
  renderTogether();
}
let lastIdleTick = 0, lastTogether = 0;
function frame(now) {
  // Ask for the next frame first, so one bad frame can't stop the game for good.
  requestAnimationFrame(frame);
  try {
    if (W && H && (!lowPower || now - lastDrawn >= 30)) { lastDrawn = now; if (G.mode === 'map') drawMap(now); else drawScene(now); }
    dockTick(now);
    if (now - lastTogether > 500) { lastTogether = now; renderTogether(); }
    if (now - lastIdleTick > 1000) { lastIdleTick = now; const r = tickIdle(Date.now()); if (r.added || r.missed) { renderNets(); if (S.tab === 'idle' && !pickingPond()) renderPane(); save(); } else renderNetsLight(); }
  } catch (err) {
    console.error('Fireside Angler frame:', err);
  }
}


// ---------- UI ----------
function renderTop() {
  const total = Object.keys(FISH).length, got = Object.keys(S.coll).length;
  $('stats').innerHTML = `<div class="stat coins"><b>${fmt(S.coins)}</b><span>coins</span></div><div class="stat"><b>${fmt(S.stats.caught)}</b><span>caught</span></div><div class="stat"><b>${got}/${total}</b><span>species</span></div>${S.stats.bestStreak >= 2 ? `<div class="stat"><b>${S.stats.bestStreak}</b><span>best streak</span></div>` : ''}${hatsUnlocked() ? `<div class="stat"><b>${S.hats.length}/${HATS.length}</b><span>hats</span></div>` : ''}`;
  if (!hatsUnlocked() && S.tab === 'hats') S.tab = 'shop';
  $('rodChip').textContent = rod().name;
  const b = BAIT[S.baitOn];
  $('baitChip').textContent = b.id === 'worms' ? b.name : `${b.name} ×${S.bait[b.id] || 0}`;
  const p = pondOf(S.pond);
  const tl = p.timed && timedLeft(p.timed) ? `☾ ${p.timed.name} · ${timedLeftText(p.timed)}` : '';
  $('pondtag').innerHTML = `<b>${p.name}</b>${bonusTag(p.id) ? `<span>${bonusTag(p.id)}</span>` : ''}${tl ? `<span class="timedtag">${tl}</span>` : ''}<span class="mapword">Map</span>`;
  $('pondtag').setAttribute('aria-label', `${p.name}. Open the map`);
  document.querySelectorAll('#tabs button').forEach(bt => {
    bt.setAttribute('aria-selected', bt.dataset.tab === S.tab);
    if (bt.dataset.tab === 'hats') { bt.hidden = !hatsUnlocked(); bt.innerHTML = 'Hats' + (S.hatsNew ? '<span class="dot"></span>' : ''); }
  });
}
function renderNets() {
  const el = $('nets');
  if (!S.slots.length) { el.innerHTML = `<div><div class="title">Idle rods</div><div class="sub">Buy a rod holder in the Idle rods tab. It keeps fishing while you're away.</div></div>`; return; }
  const cap = netCap(), total = S.slots.reduce((a, s) => a + s.net.length, 0), val = S.slots.reduce((a, s) => a + s.net.reduce((b, c) => b + c.v, 0), 0);
  el.innerHTML = `<div style="min-width:0"><div class="title">Keep nets</div><div class="sub">${total} fish waiting · about ${fmt(val)} coins</div></div>
    <div class="netbars">${S.slots.map(s => `<div class="netbar${s.net.length >= cap ? ' full' : ''}" title="${pondOf(s.pond).name}: ${s.net.length}/${cap}"><i style="height:${s.net.length / cap * 100}%"></i></div>`).join('')}</div>
    <button class="buy" type="button" data-act="collect" ${total ? '' : 'disabled'} style="grid-row:auto">Collect all</button>`;
}
// An idle bite mid-pick would rebuild the pane and close the open pond dropdown.
const pickingPond = () => document.activeElement?.dataset?.act === 'slot-pond';
function renderNetsLight() {
  if (S.tab !== 'idle') return;
  document.querySelectorAll('[data-eta]').forEach(e => {
    const sl = S.slots[+e.dataset.eta]; if (!sl) return;
    const iv = slotInterval(sl), full = sl.net.length >= netCap();
    e.textContent = full ? 'Net full, collect to keep fishing' : 'Next bite in ' + dur(iv - (Date.now() - sl.last));
    const bar = e.closest('.slot').querySelector('.bar i'); if (bar) bar.style.width = (full ? 100 : Math.min(100, (Date.now() - sl.last) / iv * 100)) + '%';
  });
}
function pips(n, max) { let s = '<div class="pips">'; for (let i = 0; i < max; i++) s += `<i class="${i < n ? 'on' : ''}"></i>`; return s + '</div>'; }
function renderPane() {
  const el = $('pane'); let h = '';
  if (S.tab === 'shop') {
    h += `<div class="sub-tabs">${[['rods', 'Rods'], ['up', 'Upgrades'], ['bait', 'Bait']].map(([k, l]) => `<button type="button" data-sub="${k}" aria-pressed="${S.shopTab === k}">${l}</button>`).join('')}</div>`;
    if (S.shopTab === 'rods') {
      h += `<h2>Rods</h2><p class="note">Better rods hook rarer and bigger fish with more stars, and some fish won't bite at all until you have one.</p><div class="list">`;
      RODS.forEach(r => {
        const own = S.rods.includes(r.id), cur = S.rod === r.id;
        const btn = cur ? `<button class="buy ghost" disabled>In hand</button>` : own ? `<button class="buy ghost" data-act="rod" data-id="${r.id}">Use</button>` : `<button class="buy" data-act="rod" data-id="${r.id}" ${S.coins < r.cost ? 'disabled' : ''}>${fmt(r.cost)}</button>`;
        h += `<div class="item${cur ? ' current' : ''}"><div class="name">${r.name} <span class="tag" style="vertical-align:middle">Tier ${r.tier}</span></div>${btn}<div class="desc">${r.desc}</div></div>`;
      });
      h += `</div>`;
    } else if (S.shopTab === 'up') {
      h += `<h2>Upgrades <small>for every rod</small></h2><div class="list">`;
      UPGRADES.forEach(u => {
        const lv = S.up[u.id], maxed = lv >= u.max, c = upCost(u);
        h += `<div class="item"><div class="name">${u.name} <small style="color:var(--muted);font-weight:600">Lv ${lv}/${u.max}</small></div><button class="buy" data-act="up" data-id="${u.id}" ${maxed || S.coins < c ? 'disabled' : ''}>${maxed ? 'Maxed' : fmt(c)}</button><div class="desc">${u.desc}</div>${pips(lv, u.max)}</div>`;
      });
      h += `</div>`;
    } else {
      h += `<h2>Bait</h2><p class="note">One bait is used per hand cast. Fish that like it bite three times as often.${S.ponds.length > 3 ? ' Prices follow the furthest water you\'ve opened, since fish there are worth so much more. On average a pack earns back more than it costs, but plenty of packs lose.' : ''}</p><div class="list">`;
      BAITS.forEach(b => {
        if (!baitShown(b) && !S.bait[b.id]) return;
        const have = b.id === 'worms' ? '∞' : (S.bait[b.id] || 0), on = S.baitOn === b.id;
        const use = (b.id === 'worms' || have > 0) ? `<button class="buy ghost" style="grid-row:auto" data-act="bait-on" data-id="${b.id}" ${on ? 'disabled' : ''}>${on ? 'On the hook' : 'Use'}</button>` : '';
        const cost = baitCost(b), buy = b.cost ? `<button class="buy" style="grid-row:auto" data-act="bait-buy" data-id="${b.id}" ${S.coins < cost ? 'disabled' : ''}>${b.pack} for ${fmt(cost)}</button>` : '';
        h += `<div class="item${on ? ' current' : ''}"><div class="name">${b.name} <small style="color:var(--muted);font-weight:600">${have === '∞' ? '' : 'have ' + have}</small></div><div style="grid-row:1/span 2;grid-column:2;display:flex;flex-direction:column;gap:6px">${buy}${use}</div><div class="desc">${b.desc}</div></div>`;
      });
      h += `</div>`;
    }
  } else if (S.tab === 'idle') {
    const cap = netCap();
    h += `<h2>Idle rods <small>${S.slots.length}/${SLOT_COSTS.length} holders</small></h2><p class="note">Each holder gets one bite every few minutes. The fastest is 3 minutes at Millpond, and each water after it is 1.5 minutes slower (9 minutes at Aurora Deep). Rare fish and harder waters often get away. A holder stops when its keep net is full (${cap} fish).${S.stats.chests ? ' Idle rods never find treasure chests.' : ''}</p><div class="list">`;
    S.slots.forEach((sl, i) => {
      const iv = slotInterval(sl), lc = slotLvlCost(sl, i), full = sl.net.length >= cap, val = sl.net.reduce((a, c) => a + c.v, 0);
      h += `<div class="slot"><div class="head"><span class="name">Rod holder ${i + 1}</span><select data-act="slot-pond" data-i="${i}" aria-label="Water for rod holder ${i + 1}">${S.ponds.map(pid => `<option value="${pid}" ${pid === sl.pond ? 'selected' : ''}>${pondOf(pid).name}</option>`).join('')}</select></div>
        <div class="bar"><i style="width:${full ? 100 : Math.min(100, (Date.now() - sl.last) / iv * 100)}%"></i></div>
        <div class="meta"><span data-eta="${i}">${full ? 'Net full, collect to keep fishing' : 'Next bite in ' + dur(iv - (Date.now() - sl.last))}</span><span>Lv ${sl.lvl} · a bite every ${dur(iv)}${iv <= idleFloor(sl.pond) ? ' (fastest here)' : ''}</span></div>
        <div class="meta"><span>Lands about ${Math.round(expectedLand(sl) * 100)}% of bites here</span><span>${sl.missed ? sl.missed + ' got away' : ''}</span></div>
        <div class="meta"><span>Net ${sl.net.length}/${cap}</span><span>${sl.net.length ? 'about ' + fmt(val) + ' coins' : ''}</span></div>
        <div class="acts"><button class="buy ghost" data-act="collect-one" data-i="${i}" ${sl.net.length ? '' : 'disabled'}>Collect ${sl.net.length || ''}</button><button class="buy" data-act="slot-up" data-i="${i}" ${sl.lvl >= 10 || S.coins < lc ? 'disabled' : ''}>${sl.lvl >= 10 ? 'Maxed' : 'Level up · ' + fmt(lc)}</button></div></div>`;
    });
    if (S.slots.length < SLOT_COSTS.length) { const c = SLOT_COSTS[S.slots.length]; h += `<div class="slot empty"><div>A new holder fishes the water you're at. Level it up for faster bites and a better catch rate.</div><button class="buy" style="grid-row:auto" data-act="slot-buy" ${S.coins < c ? 'disabled' : ''}>Buy holder · ${fmt(c)}</button></div>`; }
    h += `</div>`;
  } else if (S.tab === 'hats') {
    h += `<h2>Hats <small>${S.hats.length}/${HATS.length}</small></h2><p class="note">Hats come from treasure chests. When you hook a fish by hand there's a ${parseFloat((chestChance() * 100).toFixed(2))}% chance it's a chest instead, with gold inside too (more at later waters). Later waters hold rarer hats. Each water also has its own hat for catching every fish there at 5 stars.</p><div class="hat-grid">`;
    HATS.forEach((ht, i) => {
      const own = S.hats.includes(ht.id), worn = S.hat === ht.id;
      if (ht.area && !HATS[i - 1].area) h += `</div><h2>Area hats</h2><p class="note">Catch every fish in a water at 5 stars. Fish from there also sell for another 5% more.</p><div class="hat-grid">`;
      if (ht.derby && !HATS[i - 1].derby) h += `</div><h2>Derby hats</h2><p class="note">Win a weekly derby for the Derby Cap, and five for the gold one.</p><div class="hat-grid">`;
      if (ht.timed && !HATS[i - 1].timed) h += `</div><h2>Timed hat</h2><p class="note">Catch all ${TIMED.length} timed legendaries. Each one bites for ${TIMED_HOURS} hours a day; the Collection shows when.</p><div class="hat-grid">`;
      h += `<div class="hatcard${worn ? ' worn' : ''}${own ? '' : ' locked'}"><canvas data-hat="${ht.id}"${own ? '' : ' data-locked="1"'}></canvas><div class="name">${own ? ht.name : 'Not found'}</div>${ht.area ? `<span class="rar r5">${pondOf(ht.area).name}</span>${own ? '' : `<span class="rar r1" style="text-transform:none;letter-spacing:0">All ${pondStarsDone(ht.area)}/${pondOf(ht.area).fish.length} at 5★</span>`}` : ht.derby ? `<span class="rar r5">Derby</span>${own ? '' : `<span class="rar r1" style="text-transform:none;letter-spacing:0">${Math.min(S.derby.wins, ht.derby)}/${ht.derby} win${ht.derby > 1 ? 's' : ''}</span>`}` : ht.timed ? `<span class="rar r5">Timed</span>${own ? '' : `<span class="rar r1" style="text-transform:none;letter-spacing:0">${TIMED.filter(f => S.coll[f.id]).length}/${TIMED.length} caught</span>`}` : rarHtml(ht.r)}${own ? `<button class="buy ${worn ? 'ghost' : ''}" type="button" data-act="hat" data-id="${ht.id}" ${worn ? 'disabled' : ''}>${worn ? 'Wearing' : 'Wear'}</button>` : ''}</div>`;
    });
    h += `</div>`;
  } else if (S.tab === 'board') {
    h += boardHtml();
  } else if (S.tab === 'derby') {
    h += derbyHtml();
  } else if (S.tab === 'coll') {
    h += `<p class="note" style="margin:0">Every catch gets 1 to 5 stars for quality and a size score out of 100. Bigger is always better, and the top 2% of a size range is a Giant worth ×3. Catch every species in a water and its fish sell for 5% more. Get a 5-star of every one and they sell for 10% more. Each water also has a timed legendary that bites only ${TIMED_HOURS} hours a day, by hand; times below are yours.</p>`;
    PONDS.forEach(p => {
      const got = p.fish.filter(f => S.coll[f.id]).length;
      h += `<div style="display:flex;flex-direction:column;gap:8px"><h2>${p.name} <small>${got}/${p.fish.length}${bonusTag(p.id) ? ` · ${bonusTag(p.id)} coins` : ''} · ${pondStarsDone(p.id)}/${p.fish.length} at 5★</small></h2><div class="coll-grid">`;
      p.fish.forEach(f => {
        const e = S.coll[f.id];
        if (e) h += `<div class="fishcard"><canvas data-fish="${f.id}"></canvas><div class="name">${f.name}</div>${rarHtml(f.r)}<div class="meta">${f.min}–${f.max} cm · caught ${e.n}<br>Biggest ${cm(e.best)}<br>Best ${starsHtml(e.bestQ || 1)}</div></div>`;
        else h += `<div class="fishcard unknown"><canvas data-fish="${f.id}" data-sil="1"></canvas><div class="name">Not caught yet</div>${rarHtml(f.r)}<div class="meta">${(f.rod || 1) > 1 ? 'Needs a tier ' + f.rod + ' rod' : '&nbsp;'}<br>&nbsp;<br>&nbsp;</div></div>`;
      });
      const t = p.timed, te = S.coll[t.id], when = timedLeft(t) ? `<b class="biting">Biting now · ${timedLeftText(t)}</b>` : `Bites ${timedWindowText(t)}`;
      if (te) h += `<div class="fishcard timed"><canvas data-fish="${t.id}"></canvas><div class="name">${t.name}</div><span class="rar r5">Timed</span><div class="meta">${when}<br>Biggest ${cm(te.best)} · caught ${te.n}<br>Best ${starsHtml(te.bestQ || 1)}</div></div>`;
      else h += `<div class="fishcard timed unknown"><canvas data-fish="${t.id}" data-sil="1"></canvas><div class="name">Timed legendary</div><span class="rar r5">Timed</span><div class="meta">${when}<br>Needs a tier ${t.rod} rod<br>By hand only</div></div>`;
      h += `</div></div>`;
    });
  }
  el.innerHTML = h;
  el.querySelectorAll('canvas[data-fish]').forEach(c => paintFishCanvas(c, FISH[c.dataset.fish], !!c.dataset.sil));
  el.querySelectorAll('canvas[data-bfish]').forEach(c => paintFishCanvas(c, FISH[c.dataset.bfish], false, +c.dataset.t / 100));
  el.querySelectorAll('canvas[data-hat]').forEach(c => paintHatCanvas(c, c.dataset.hat, !!c.dataset.locked));
}
function ago(t) { const s = (Date.now() - t) / 1000; return s < 60 ? 'just now' : s < 3600 ? Math.floor(s / 60) + 'm ago' : s < 86400 ? Math.floor(s / 3600) + 'h ago' : Math.floor(s / 86400) + 'd ago'; }
function renderRecent() {
  const el = $('recent'), list = S.recent.slice(0, 6);
  if (!list.length) { el.innerHTML = `<h2>Recent catches</h2><div class="empty-state">Your last six catches show up here.</div>`; return; }
  el.innerHTML = `<h2>Recent catches <small>last ${list.length}</small></h2><div class="rc-grid">${list.map((r, i) => {
    if (r.chest) { const h = r.hat && HAT[r.hat]; return `<div class="rc chest"><canvas data-rc="${i}"></canvas><h3>${r.area ? (h && h.timed ? 'Timed hat' : h && h.derby ? 'Derby hat' : 'Area hat') : 'Treasure chest'}</h3><div class="row">${h ? `<span>${h.name}</span>${h.area ? `<span class="rar r5">${pondOf(h.area).name}</span>` : rarHtml(h.r)}` : `<span>Coins</span><span class="val">+${fmt(r.coins)}</span>`}</div><div class="row"><span class="src">${ago(r.at)}</span>${h && r.coins ? `<span class="val">+${fmt(r.coins)}</span>` : ''}</div></div>`; }
    const c = r.c, f = FISH[c.f], tags = [];
    if (c.g) tags.push('<span class="tag gold">Giant ×3</span>');
    if (c.p) tags.push('<span class="tag green">Perfect</span>');
    return `<div class="rc"><canvas data-rc="${i}"></canvas><h3>${f.name}</h3><div class="row">${rarHtml(f.r)}${starsHtml(c.q)}</div><div class="row"><span>${cm(c.s)}</span><span class="val">+${fmt(c.v)}</span></div>${sizeHtml(c.t)}<div class="row"><span class="src">${r.src === 'idle' ? 'Idle rod' : 'By hand'} · ${pondOf(f.pond).name}</span><span class="src">${ago(r.at)}</span></div>${tags.length ? '<div class="tags">' + tags.join('') + '</div>' : ''}</div>`;
  }).join('')}</div>`;
  el.querySelectorAll('canvas[data-rc]').forEach(cv => {
    const r = list[+cv.dataset.rc];
    if (r.chest) { const [c, w, h] = sizeCanvas(cv); const hx = r.area ? w / 2 : w * .66; if (!r.area) drawChest(c, r.hat ? w * .35 : w / 2, h * .82, h * .6, true); if (r.hat) { c.fillStyle = '#f1c9a0'; c.beginPath(); c.arc(hx, h * .78, h * .16, 0, 7); c.fill(); drawHat(c, r.hat, hx, h * .78, h * .16, 0); } }
    else paintFishCanvas(cv, FISH[r.c.f], false, r.c.t / 100);
  });
}
function renderAll() { renderMute(); renderStreak(); renderTop(); renderNets(); renderRecent(); renderPane(); renderMapNodes(); }

function modal(title, bodyHtml, actions) {
  $('modalRoot').innerHTML = `<div class="modal" role="dialog" aria-modal="true" aria-label="${esc(title)}"><div class="card"><h2>${title}</h2>${bodyHtml}<div class="actions">${actions}</div></div></div>`;
  const first = $('modalRoot').querySelector('.actions button'); if (first) first.focus();
}
function closeModal() { $('modalRoot').innerHTML = ''; }
function awaySummary(ms, r) {
  const cap = netCap(), full = S.slots.filter(s => s.net.length >= cap).length;
  const by = {}; S.slots.forEach(s => s.net.forEach(c => { by[c.f] = (by[c.f] || 0) + 1; }));
  const val = S.slots.reduce((a, s) => a + s.net.reduce((b, c) => b + c.v, 0), 0);
  const lines = Object.entries(by).sort((a, b) => b[1] - a[1]).slice(0, 6).map(([f, k]) => `<div><span>${FISH[f].name}</span><b>×${k}</b></div>`).join('');
  modal(`While you were away (${dur(ms)})`, `<p style="margin:0">Your idle rods landed <b>${r.added}</b> fish worth about <b>${fmt(val)}</b> coins${r.missed ? `, and <b>${r.missed}</b> got away` : ''}.${full ? ` ${full === S.slots.length ? 'Every net' : full + ' of your nets'} filled up, so those rods stopped early.` : ''}</p><div class="lines">${lines}</div>`, `<button class="buy ghost" data-act="close">Later</button><button class="buy" data-act="collect-close">Collect all</button>`);
}
function unlockModal(id) {
  const p = pondOf(id);
  modal(`Unlock ${p.name}?`, `<p style="margin:0">${p.blurb} ${p.fish.length} species live here.</p><div class="lines"><div><span>Cost</span><b>${fmt(p.cost)} coins</b></div><div><span>You have</span><b>${fmt(S.coins)}</b></div>${S.coins < p.cost ? `<div><span>Still need</span><b>${fmt(Math.ceil(p.cost - S.coins))}</b></div>` : ''}</div>`,
    `<button class="buy ghost" data-act="close">Not yet</button><button class="buy" data-act="unlock" data-id="${id}" ${S.coins < p.cost ? 'disabled' : ''}>${S.coins < p.cost ? 'Not enough coins' : 'Unlock and walk there'}</button>`);
}

// ---------- events ----------
document.addEventListener('click', e => {
  // A select acts on change, not click; re-rendering here would close its dropdown the moment it opens.
  const t = e.target.closest('[data-act],[data-tab],[data-sub],[data-go],[data-node],#pondtag'); if (!t || t.tagName === 'SELECT') return;
  if (t.id === 'pondtag') { setMode('map'); return; }
  if (t.dataset.node) {
    const n = MAP[mapIdx(t.dataset.node)];
    if (n.soon || G.walk) return;
    if (!S.ponds.includes(n.id)) return unlockModal(n.id);
    return walkTo(n.id);
  }
  if (t.dataset.tab) { S.tab = t.dataset.tab; if (S.tab === 'hats') S.hatsNew = false; if (S.tab === 'board') askBoard(); if (S.tab === 'derby') askDerby(); renderTop(); renderPane(); save(); return; }
  if (t.dataset.sub) { S.shopTab = t.dataset.sub; renderPane(); return; }
  if (t.dataset.go) { const [a, b] = t.dataset.go.split(':'); S.tab = a; S.shopTab = b; renderTop(); renderPane(); return; }
  const a = t.dataset.act, id = t.dataset.id, i = +t.dataset.i;
  if (a === 'go-friend') return goTo(id);
  if (a === 'cheer') return cheer(i);
  if (a === 'rod') { const r = ROD[id]; if (!S.rods.includes(id)) { if (S.coins < r.cost) return; S.coins -= r.cost; S.rods.push(id); } S.rod = id; }
  else if (a === 'up') { const u = UPGRADES.find(x => x.id === id), c = upCost(u); if (S.coins < c || S.up[id] >= u.max) return; S.coins -= c; S.up[id]++; }
  else if (a === 'bait-buy') { const b = BAIT[id], cost = baitCost(b); if (!cost || S.coins < cost) return; S.coins -= cost; S.bait[id] = (S.bait[id] || 0) + b.pack; if (S.baitOn === 'worms') S.baitOn = id; }
  else if (a === 'bait-on') S.baitOn = id;
  else if (a === 'hat') { if (S.hats.includes(id)) S.hat = id; }
  else if (a === 'unlock') { const p = pondOf(id); if (S.coins < p.cost) return; S.coins -= p.cost; S.ponds.push(id); closeModal(); save(); renderAll(); return walkTo(id); }
  else if (a === 'slot-buy') { const c = SLOT_COSTS[S.slots.length]; if (S.coins < c) return; S.coins -= c; S.slots.push({ pond: S.pond, lvl: 1, net: [], last: Date.now(), missed: 0 }); }
  else if (a === 'slot-up') { const sl = S.slots[i], c = slotLvlCost(sl, i); if (S.coins < c || sl.lvl >= 10) return; S.coins -= c; sl.lvl++; }
  else if (a === 'collect') return collect(null);
  else if (a === 'collect-one') return collect(i);
  else if (a === 'collect-close') { closeModal(); return collect(null); }
  else if (a === 'close') return closeModal();
  save(); renderAll();
});
document.addEventListener('change', e => {
  if (e.target.dataset.act === 'slot-pond') { const sl = S.slots[+e.target.dataset.i]; sl.pond = e.target.value; save(); renderAll(); }
});
// Cast and hook the moment the button goes down, not when it's let go: timing matters on the hook.
// A click with no pointer behind it (Enter or Space on the focused button) still works.
$('castBtn').addEventListener('pointerdown', e => { if (e.button !== 0) return; e.preventDefault(); primary(); });
$('castBtn').addEventListener('click', e => { if (e.detail === 0) primary(); });
$('scene').addEventListener('pointerdown', e => {
  if (e.button !== 0 || G.mode === 'map' || e.target.closest('button')) return;
  e.preventDefault(); primary();
});
document.addEventListener('keydown', e => {
  if ($('modalRoot').innerHTML) { if (e.key === 'Escape') closeModal(); return; }
  if (e.key === 'Escape' && G.mode === 'map') { setMode('fish'); return; }
  if ((e.code === 'Space' || e.key === 'Enter') && !['INPUT', 'SELECT', 'BUTTON', 'TEXTAREA'].includes(document.activeElement.tagName)) { e.preventDefault(); primary(); }
  else if (e.key === 'm' && !['INPUT', 'SELECT', 'TEXTAREA'].includes(document.activeElement.tagName)) setMode(G.mode === 'map' ? 'fish' : 'map');
});
document.addEventListener('visibilitychange', () => { if (document.hidden) flushSave(); });
window.addEventListener('pagehide', flushSave);
setInterval(flushSave, 30000);
// Timed windows open and close on the hour; keep the countdowns and the map current.
let timedOpen = null, timedMinute = -1;
setInterval(() => {
  if (!ready || document.hidden) return;
  const k = timedNow().map(f => f.id).join(), m = easternClock().m;
  if (k === timedOpen && m === timedMinute) return;
  const changed = k !== timedOpen; timedOpen = k; timedMinute = m;
  renderTop(); renderMapNodes(); if (changed && S.tab === 'coll') renderPane();
}, 20000);
setInterval(() => { if (ready && S.tab === 'board' && !document.hidden && Date.now() - boardAsked > 55000) askBoard(); }, 5000);
// The derby every few minutes (every minute while you're looking at it), so a finished week pays soon.
setInterval(() => { if (ready && !document.hidden && Date.now() - derbyAsked > (S.tab === 'derby' ? 55000 : 300000)) askDerby(); }, 5000);

// ---------- boot ----------
// Peiskos answers "ready" with the save (or nothing, for someone new), and sends it again if
// another device saved in between ("reload"). "flush" asks for any unsaved progress right now.
let running = false;
function start(data, theme) {
  if (theme) document.documentElement.dataset.theme = theme;
  $('loading').hidden = true; $('app').hidden = false;
  load(data);
  const { saved, ...rest } = S; lastSent = JSON.stringify(rest);
  ready = true;
  const now = Date.now(), away = now - (S.saved || now);
  const r = tickIdle(now);
  closeModal(); $('catchbox').innerHTML = ''; G.phase = 'idle'; G.walk = null; setMode('fish');
  renderAll(); updateCastBtn();
  if ((r.added || r.missed) && away > 60000) awaySummary(away, r);
  if (r.added || r.missed) save();
  if (S.tab === 'board') askBoard();
  askDerby();
  if (!running) { running = true; requestAnimationFrame(frame); }
}
window.addEventListener('message', e => {
  if (e.source !== peiskos()) return;
  const m = e.data;
  if (!m || typeof m !== 'object') return;
  if (m.kind === 'init') { if (Number.isFinite(m.now)) clockSkew = m.now - Date.now(); if (m.lowPower) { lowPower = true; resize(); } start(m.save, m.theme); if (typeof m.join === 'string') goTo(m.join); }
  else if (m.kind === 'goTo' && typeof m.pond === 'string') { if (ready) goTo(m.pond); }
  else if (m.kind === 'cheer') onCheer(m);
  else if (m.kind === 'reload') { start(m.save); $('catchbox').innerHTML = '<div class="catch"><h3>Picked up your other device</h3><div class="row" style="color:var(--muted)"><span>You saved there more recently, so this is where you left off.</span></div></div>'; G.resultAt = performance.now(); }
  else if (m.kind === 'theme') document.documentElement.dataset.theme = m.theme;
  else if (m.kind === 'flush') flushSave();
  else if (m.kind === 'dock') onDock(m);
  else if (m.kind === 'board') { board = m.board; if (S.tab === 'board') renderPane(); }
  else if (m.kind === 'derby') onDerby(m.derby);
  else if (m.kind === 'derbyEntry') onDerbyEntry(m.r);
});
toPeiskos({ kind: 'ready' });
})();
