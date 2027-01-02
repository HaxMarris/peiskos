// Roulette at the fire: one wheel for everyone sitting there. The first bet starts a short clock,
// then the server spins and the wheel turns here for everyone at once. Single numbers and the
// outside bets are buttons; splits, streets, corners and lines are the edges and corners between
// numbers, as on a real layout.

const roulette = { table: null, spinShown: 0, lastMine: [], staked: 0, angle: 0 };
const RL_RED = new Set([1, 3, 5, 7, 9, 12, 14, 16, 18, 19, 21, 23, 25, 27, 30, 32, 34, 36]);
const RL_WHEEL = [0, 32, 15, 19, 4, 21, 2, 25, 17, 34, 6, 27, 13, 36, 11, 30, 8, 23, 10, 5, 24, 16, 33, 1, 20, 14, 31, 9, 22, 18, 29, 7, 28, 12, 35, 3, 26];
const rlColor = (n) => (n === 0 ? 'green' : RL_RED.has(n) ? 'red' : 'black');
const RL_OUTSIDE = [
  ['dozen1', '1st 12', 4], ['dozen2', '2nd 12', 4], ['dozen3', '3rd 12', 4],
  ['low', '1–18', 2], ['even', 'Even', 2], ['red', 'Red', 2], ['black', 'Black', 2], ['odd', 'Odd', 2], ['high', '19–36', 2],
];
/** The chip that goes down when you tap the table (shared with craps). */
let tableChip = Number(store.get('tableChip')) || 100;
const TABLE_CHIPS = [10, 50, 100, 500, 1000, 10_000, 50_000];
const chipLabel = (v) => (v >= 1000 ? `${v / 1000}k` : String(v));
const spotKey = (ns) => [...ns].sort((a, b) => a - b).join(',');

/** The rack of chips under a table: pick which one a tap puts down. */
function chipRackHtml() {
  return `<div class="table-rack" role="group" aria-label="Chip to bet">${TABLE_CHIPS.map((v) =>
    `<button type="button" class="bet-chip c${v}" data-chip="${v}" aria-pressed="${v === tableChip}" title="Bet ${chipsText(v)} a tap">${chipLabel(v)}</button>`).join('')}</div>`;
}
function pickTableChip(e) {
  const b = e.target.closest('[data-chip]');
  if (!b) return false;
  tableChip = Number(b.dataset.chip);
  store.set('tableChip', String(tableChip));
  for (const c of document.querySelectorAll('.table-rack [data-chip]')) c.setAttribute('aria-pressed', String(Number(c.dataset.chip) === tableChip));
  return true;
}

function buildRoulette() {
  const pane = casinoPanes.roulette;
  // Hot spots between numbers: right edge (split across), top edge (split up the street), top-right
  // corner (a corner), and on the bottom row the street and two-street lines below the numbers.
  const spots = (n) => {
    const s = [];
    const add = (cls, ns, label) => s.push(`<span class="rl-hot ${cls}" data-spot="${spotKey(ns)}" title="${label}"></span>`);
    if (n <= 33) add('r', [n, n + 3], `Split ${n} and ${n + 3}`);
    if (n % 3 !== 0) add('t', [n, n + 1], `Split ${n} and ${n + 1}`);
    if (n % 3 !== 0 && n <= 32) add('tr', [n, n + 1, n + 3, n + 4], `Corner ${n}, ${n + 1}, ${n + 3}, ${n + 4}`);
    if (n % 3 === 1) add('b', [n, n + 1, n + 2], `Street ${n} to ${n + 2}`);
    if (n % 3 === 1 && n <= 31) add('br', [n, n + 1, n + 2, n + 3, n + 4, n + 5], `Line ${n} to ${n + 5}`);
    if (n <= 3) add('l', [0, n], `Split 0 and ${n}`);
    if (n === 1 || n === 2) add('tl', [0, n, n + 1], `0, ${n} and ${n + 1}`);
    if (n === 1) add('bl', [0, 1, 2, 3], '0, 1, 2 and 3');
    return s.join('');
  };
  let grid = '<button type="button" class="rl-cell rl-zero green" data-spot="0" style="grid-row:1/4;grid-column:1">0</button>';
  for (let col = 0; col < 12; col++)
    for (let row = 0; row < 3; row++) {
      const n = col * 3 + (3 - row);
      grid += `<button type="button" class="rl-cell ${rlColor(n)}" data-spot="${n}" style="grid-row:${row + 1};grid-column:${col + 2}">${n}${spots(n)}</button>`;
    }
  for (let row = 0; row < 3; row++)
    grid += `<button type="button" class="rl-cell rl-out" data-spot="column${3 - row}" style="grid-row:${row + 1};grid-column:14" title="Column">2:1</button>`;
  let c = 2;
  for (const [spot, label, span] of RL_OUTSIDE) {
    const row = spot.startsWith('dozen') ? 4 : 5;
    if (spot === 'low') c = 2;
    grid += `<button type="button" class="rl-cell rl-out ${spot === 'red' || spot === 'black' ? spot : ''}" data-spot="${spot}" style="grid-row:${row};grid-column:${c}/span ${span}">${label}</button>`;
    c += span;
  }
  const r = 100, n = RL_WHEEL.length;
  const pockets = RL_WHEEL.map((num, i) => {
    const a0 = ((i - 0.5) / n) * 2 * Math.PI, a1 = ((i + 0.5) / n) * 2 * Math.PI;
    const p = (a, rr) => `${(r + rr * Math.sin(a)).toFixed(2)} ${(r - rr * Math.cos(a)).toFixed(2)}`;
    const mid = (i / n) * 360;
    return `<path d="M${p(a0, 96)} A96 96 0 0 1 ${p(a1, 96)} L${p(a1, 62)} A62 62 0 0 0 ${p(a0, 62)}Z" class="rl-pocket ${rlColor(num)}"/>
      <text x="100" y="16" transform="rotate(${mid} 100 100)" class="rl-num">${num}</text>`;
  }).join('');
  pane.innerHTML = `
    <div class="rl">
      <div class="rl-felt">
        <div class="rl-top">
          <div class="rl-wheel-wrap"><svg class="rl-wheel" id="rl-wheel" viewBox="0 0 200 200" aria-hidden="true">
            <circle cx="100" cy="100" r="99" class="rl-rim"/>${pockets}<circle cx="100" cy="100" r="58" class="rl-hub"/><circle cx="100" cy="100" r="14" class="rl-cap"/></svg>
            <span class="rl-pointer" aria-hidden="true"></span></div>
          <div class="rl-status">
            <div class="small rl-status-label" id="rl-status-label">Last spin</div>
            <div class="rl-result" id="rl-result" aria-live="polite"></div>
            <div class="rl-history" id="rl-history" role="group" aria-label="Recent results"></div>
          </div>
        </div>
        <div class="rl-board-scroll"><div class="rl-board" id="rl-board">${grid}</div></div>
        <div class="rl-clock"><span id="rl-who" class="small"></span><b id="rl-clock-text"></b></div>
        <div class="rl-bar" aria-hidden="true"><i id="rl-bar"></i></div>
      </div>
      <div class="table-controls">
        ${chipRackHtml()}
        <div class="table-actions">
          <span class="bet-amount"><span class="chip-icon sm" aria-hidden="true"></span><b id="rl-mine">0</b></span>
          <button type="button" class="link-btn" data-rl="undo">Undo</button>
          <button type="button" class="link-btn" data-rl="clear">Clear</button>
          <button type="button" class="link-btn" data-rl="repeat">Repeat last</button>
        </div>
        <p class="small muted rl-rules">One zero. A single number pays 35 to 1, red or black 1 to 1. Tap the line between numbers to split them.</p>
      </div>
    </div>`;
  pane.addEventListener('click', onRouletteClick);
}

const rlBets = () => roulette.table?.bets ?? [];
const myRlBets = () => rlBets().filter((b) => b.userId === state.me.id);

function renderRoulette() {
  const t = roulette.table;
  if (!casinoPanes.roulette?.firstChild) return;
  // Chips on the layout: everyone's, summed per spot; yours ringed.
  const board = $('#rl-board');
  board.querySelectorAll('.rl-chip').forEach((c) => c.remove());
  const per = new Map();
  for (const b of rlBets()) {
    const s = per.get(b.spot) ?? { all: 0, mine: 0, who: new Set() };
    s.all += b.chips;
    if (b.userId === state.me.id) s.mine += b.chips;
    s.who.add(b.userId);
    per.set(b.spot, s);
  }
  for (const [spot, s] of per) {
    const el = board.querySelector(`[data-spot="${CSS.escape(spot)}"]`);
    if (!el) continue;
    const chip = document.createElement('span');
    chip.className = 'rl-chip' + (s.mine ? ' mine' : '');
    chip.textContent = chipLabel(s.all);
    chip.title = [...s.who].map((id) => nameOf(id, 'Someone')).join(', ');
    el.append(chip);
  }
  const mine = myRlBets().reduce((n, b) => n + b.chips, 0);
  $('#rl-mine').textContent = chipsText(mine);
  const spinning = !!t?.spin;
  board.classList.toggle('closed', spinning);
  // The result and the strip of recent ones (held back while the wheel is still turning).
  const shown = spinning ? null : t?.last;
  const res = $('#rl-result');
  $('#rl-status-label').textContent = spinning ? 'Spinning' : 'Last spin';
  if (shown) {
    const name = shown.result === 0 ? 'Zero' : `${shown.result} ${shown.color === 'red' ? 'Red' : 'Black'}`;
    const got = shown.paid?.[state.me.id];
    res.innerHTML = `${escapeHtml(name)}${roulette.staked && got !== undefined ? `<span class="rl-won ${got > roulette.staked ? 'good' : ''}">${got ? `You won ${chipsText(got)}` : 'No win'}</span>` : ''}`;
  } else res.textContent = spinning ? '…' : 'No spins yet';
  $('#rl-history').innerHTML = (t?.history ?? []).map((n) => `<i class="${rlColor(n)}">${n}</i>`).join('');
  const people = [...new Set(rlBets().map((b) => b.userId))].sort((a, b) => (b === state.me.id) - (a === state.me.id));
  const names = people.map((id) => (id === state.me.id ? 'You' : nameOf(id, 'Someone')));
  // With a crowd, name the first few and count the rest.
  const shownNames = names.length > 4 ? [...names.slice(0, 3), `${names.length - 3} others`] : names;
  const list = shownNames.length > 1 ? `${shownNames.slice(0, -1).join(', ')} and ${shownNames.at(-1)}` : shownNames[0];
  const full = t?.maxPlayers && people.length >= t.maxPlayers && !people.includes(state.me.id);
  $('#rl-who').textContent = spinning ? 'No more bets' : full ? `This spin is full (${t.maxPlayers} players)` : people.length ? `${list} ${people.length === 1 && people[0] !== state.me.id ? 'has' : 'have'} bets down` : 'Place a bet to start the clock';
  for (const b of casinoPanes.roulette.querySelectorAll('[data-rl]')) b.disabled = spinning || (b.dataset.rl === 'repeat' ? !roulette.lastMine.length : !mine);
  tickRoulette();
}

/** The betting clock, between server updates. */
function tickRoulette() {
  const t = roulette.table;
  const text = $('#rl-clock-text');
  if (!text) return;
  const left = t?.closesAt ? Math.max(0, t.closesAt - Date.now()) : 0;
  text.textContent = t?.spin ? '' : t?.closesAt ? `Spins in ${Math.ceil(left / 1000)}s` : '';
  $('#rl-bar').style.width = t?.closesAt && !t.spin ? `${(left / (t.betMs || 20000)) * 100}%` : '0%';
}
setInterval(() => { if (casinoOnScreen() && casino.tab === 'roulette') tickRoulette(); }, 250);

function onCasinoRoulette(ev) {
  if (ev.channelId !== state.voice?.channelId) return;
  const before = roulette.table;
  roulette.table = ev.table;
  const spin = ev.table.spin;
  if (spin && spin.at !== roulette.spinShown) {
    roulette.spinShown = spin.at;
    const mine = ev.table.bets.filter((b) => b.userId === state.me.id);
    roulette.staked = mine.reduce((n, b) => n + b.chips, 0);
    if (mine.length) roulette.lastMine = mine.map(({ spot, chips }) => ({ spot, chips }));
    turnWheel(spin.result, spin.ms);
  } else if (!spin && before?.spin) {
    // Stopped: settle the wheel exactly on the number, in case the spin started before we looked.
    turnWheel(ev.table.last.result, 0);
    if (roulette.staked) {
      const got = ev.table.last.paid?.[state.me.id] ?? 0;
      if (got > roulette.staked) playSound('message');
    }
  }
  renderRoulette();
}

/** Turns the wheel so `result` stops under the pointer, a few full turns on. */
function turnWheel(result, ms) {
  const wheel = $('#rl-wheel');
  if (!wheel) return;
  const at = (RL_WHEEL.indexOf(result) / RL_WHEEL.length) * 360;
  const still = matchMedia('(prefers-reduced-motion: reduce)').matches || ms <= 0;
  const target = -at;
  const base = roulette.angle - (((roulette.angle % 360) + 360) % 360);
  roulette.angle = still ? base + ((target % 360) + 360) % 360 : base + 360 * 5 + ((target % 360) + 360) % 360;
  wheel.style.transition = still ? 'none' : `transform ${Math.max(1, ms - 600)}ms cubic-bezier(.12,.6,.15,1)`;
  wheel.style.transform = `rotate(${roulette.angle}deg)`;
}

async function onRouletteClick(e) {
  if (pickTableChip(e)) return;
  const act = e.target.closest('[data-rl]');
  const spot = !act && e.target.closest('[data-spot]');
  if (!act && !spot) return;
  if (roulette.table?.spin) return toast('The wheel is spinning. Bet on the next one.');
  const body = act
    ? act.dataset.rl === 'repeat' ? { action: 'bet', bets: roulette.lastMine } : { action: act.dataset.rl }
    : { action: 'bet', spot: spot.dataset.spot, chips: tableChip };
  try {
    const r = await api(`/api/channels/${casino.channelId}/roulette`, { method: 'POST', body });
    roulette.table = r.table;
    renderRoulette();
  } catch (err) { toast(err.message); }
}
