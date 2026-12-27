// Craps at the fire: one table, and the dice go round the people playing at it. Whoever holds
// them presses Roll; every bet on the table rides on that roll. The server rolls and settles.

const craps = { table: null, rollShown: 0, rolling: false };
const CRAPS_NUMBERS = [4, 5, 6, 8, 9, 10];
const PIPS = { 1: [4], 2: [0, 8], 3: [0, 4, 8], 4: [0, 2, 6, 8], 5: [0, 2, 4, 6, 8], 6: [0, 2, 3, 5, 6, 8] };
const BLANK_DICE = '<span class="die blank" aria-hidden="true"></span>'.repeat(2);
const dieHtml = (n) => `<span class="die" aria-hidden="true">${Array.from({ length: 9 }, (_, i) => (PIPS[n]?.includes(i) ? '<i></i>' : '<b></b>')).join('')}</span>`;
const CRAPS_NAMES = {
  pass: 'Pass line', dontpass: "Don't pass", passodds: 'Odds', dontodds: 'Lay odds', come: 'Come', dontcome: "Don't come",
  field: 'Field', any7: 'Any 7', anycraps: 'Any craps', place6: 'Place 6', place8: 'Place 8',
};

function buildCraps() {
  casinoPanes.craps.innerHTML = `
    <div class="cr">
      <div class="cr-felt">
        <div class="cr-top">
          <div class="cr-point" id="cr-point"></div>
          <div class="cr-dice" id="cr-dice"></div>
          <div class="cr-said small" id="cr-said" aria-live="polite"></div>
        </div>
        <div class="cr-numbers">${CRAPS_NUMBERS.map((n) => (n === 6 || n === 8
          ? `<button type="button" class="cr-spot cr-num" data-cr="place${n}" data-num="${n}"><b>${n}</b><span class="small">Place 7:6</span></button>`
          : `<div class="cr-spot cr-num off" data-num="${n}"><b>${n}</b></div>`)).join('')}</div>
        <div class="cr-row">
          <button type="button" class="cr-spot cr-wide" data-cr="come"><b>Come</b></button>
          <button type="button" class="cr-spot" data-cr="dontcome"><b>Don't come</b></button>
        </div>
        <div class="cr-row">
          <button type="button" class="cr-spot cr-field" data-cr="field"><b>Field</b><span class="small">3 4 9 10 11 · 2 and 12 pay double</span></button>
          <button type="button" class="cr-spot" data-cr="any7"><b>Any 7</b><span class="small">4 to 1</span></button>
          <button type="button" class="cr-spot" data-cr="anycraps"><b>Any craps</b><span class="small">2 3 12 · 7 to 1</span></button>
        </div>
        <div class="cr-row">
          <button type="button" class="cr-spot cr-wide" data-cr="dontpass"><b>Don't pass</b></button>
          <button type="button" class="cr-spot" data-cr="dontodds"><b>Lay odds</b></button>
        </div>
        <div class="cr-row">
          <button type="button" class="cr-spot cr-wide cr-pass" data-cr="pass"><b>Pass line</b></button>
          <button type="button" class="cr-spot" data-cr="passodds"><b>Odds</b></button>
        </div>
      </div>
      <div class="table-controls">
        ${chipRackHtml()}
        <div class="table-actions">
          <span class="bet-amount"><span class="chip-icon sm" aria-hidden="true"></span><b id="cr-mine">0</b></span>
          <button type="button" class="link-btn" data-cr-do="clear">Take bets down</button>
          <button type="button" class="link-btn" data-cr-do="rules">How it works</button>
        </div>
        <button type="button" class="btn deal-btn" id="cr-roll" data-cr-do="roll">Roll</button>
      </div>
    </div>`;
  casinoPanes.craps.addEventListener('click', onCrapsClick);
}

function renderCraps() {
  const t = craps.table;
  if (!casinoPanes.craps?.firstChild) return;
  const point = t?.point ?? null;
  const shooter = t?.shooter ?? null;
  $('#cr-point').innerHTML = `<span class="puck ${point ? 'on' : ''}">${point ? 'On' : 'Off'}</span>
    <span>${point ? `Point is ${point}` : 'Coming out'}${shooter ? ` · ${shooter === state.me.id ? 'Your roll' : `${escapeHtml(nameOf(shooter, 'Someone'))} is shooting`}` : ''}</span>`;
  const last = t?.last;
  if (!craps.rolling) $('#cr-dice').innerHTML = last ? dieHtml(last.dice[0]) + dieHtml(last.dice[1]) : BLANK_DICE; // no roll yet: no pips that could pass for one
  if (!craps.rolling) {
    const mineRes = last?.results?.[state.me.id];
    const net = mineRes ? mineRes.won - mineRes.lost : 0;
    $('#cr-said').innerHTML = last
      ? `${escapeHtml(last.by === state.me.id ? 'You' : nameOf(last.by, 'Someone'))} rolled ${last.total}.${mineRes ? ` <b class="${net > 0 ? 'good' : net < 0 ? 'bad' : ''}">${net > 0 ? `You won ${chipsText(net)}` : net < 0 ? `You lost ${chipsText(-net)}` : 'You broke even'}</b>` : ''}`
      : 'The first line bet takes the dice.';
  }
  // Chips: everyone's summed per spot, yours ringed. Come bets that moved sit on their number.
  const felt = casinoPanes.craps.querySelector('.cr-felt');
  felt.querySelectorAll('.rl-chip').forEach((c) => c.remove());
  felt.querySelectorAll('.cr-num').forEach((el) => el.classList.toggle('point', Number(el.dataset.num) === point));
  const per = new Map();
  for (const b of t?.bets ?? []) {
    const key = b.on !== undefined ? `num${b.on}` : b.spot;
    const s = per.get(key) ?? { all: 0, mine: 0, who: new Set() };
    s.all += b.chips;
    if (b.userId === state.me.id) s.mine += b.chips;
    s.who.add(b.userId);
    per.set(key, s);
  }
  for (const [key, s] of per) {
    const el = key.startsWith('num') ? felt.querySelector(`.cr-num[data-num="${key.slice(3)}"]`) : felt.querySelector(`[data-cr="${key}"]`);
    if (!el) continue;
    const chip = document.createElement('span');
    chip.className = 'rl-chip' + (s.mine ? ' mine' : '');
    chip.textContent = chipLabel(s.all);
    chip.title = [...s.who].map((id) => nameOf(id, 'Someone')).join(', ');
    el.append(chip);
  }
  // Which spots take a bet right now.
  const mineOn = (spot) => (t?.bets ?? []).some((b) => b.userId === state.me.id && b.spot === spot);
  const open = {
    pass: point === null, dontpass: point === null, come: point !== null, dontcome: point !== null,
    passodds: point !== null && mineOn('pass'), dontodds: point !== null && mineOn('dontpass'),
  };
  for (const el of felt.querySelectorAll('[data-cr]')) el.classList.toggle('shut', open[el.dataset.cr] === false);
  $('#cr-mine').textContent = chipsText((t?.bets ?? []).filter((b) => b.userId === state.me.id).reduce((n, b) => n + b.chips, 0));
  const roll = $('#cr-roll');
  const mine = shooter === state.me.id;
  roll.disabled = !mine || !t?.bets?.length || craps.rolling;
  roll.textContent = mine ? 'Roll' : shooter ? `${nameOf(shooter, 'Someone')} rolls` : 'Roll';
  roll.classList.toggle('ready', mine && !!t?.bets?.length);
}

function onCasinoCraps(ev) {
  if (ev.channelId !== state.voice?.channelId) return;
  const before = craps.table;
  craps.table = ev.table;
  const last = ev.table.last;
  if (last && last.at !== craps.rollShown) {
    const first = !before;
    craps.rollShown = last.at;
    if (!first) return tumble(last);
  }
  if (before && before.shooter !== state.me.id && ev.table.shooter === state.me.id && ev.table.bets.length)
    if (!casinoOnScreen() || casino.tab !== 'craps') toast("The dice are yours at the craps table.", { action: 'Go', onAction: () => openCasino('craps') });
  renderCraps();
}

/** The dice tumble for a moment, then land on the roll. */
function tumble(last) {
  const dice = $('#cr-dice');
  if (!dice || matchMedia('(prefers-reduced-motion: reduce)').matches) return renderCraps();
  craps.rolling = true;
  renderCraps();
  dice.classList.add('rolling');
  let n = 0;
  const step = () => {
    if (++n < 8) {
      dice.innerHTML = dieHtml(1 + Math.floor(Math.random() * 6)) + dieHtml(1 + Math.floor(Math.random() * 6));
      return setTimeout(step, 70);
    }
    dice.classList.remove('rolling');
    craps.rolling = false;
    renderCraps();
    const mine = last.results?.[state.me.id];
    if (mine && mine.won > mine.lost) playSound('message');
  };
  step();
}

function crapsRules() {
  modal(`<h2>Craps</h2>
    <p><b>Coming out.</b> The shooter's first roll. Pass wins on 7 or 11 and loses on 2, 3 or 12. Any other number becomes the point.</p>
    <p><b>The point.</b> The shooter keeps rolling. The point again and pass wins; a 7 first and pass loses, and the dice move to the next person.</p>
    <p><b>Don't pass</b> is the other side: it wins on 2 or 3 coming out (12 is a tie) and on a 7 before the point.</p>
    <p><b>Odds</b> go behind your line bet once there is a point and pay true odds: 2 to 1 on 4 and 10, 3 to 2 on 5 and 9, 6 to 5 on 6 and 8. Up to 3, 4 or 5 times the line bet.</p>
    <p><b>Come</b> and <b>don't come</b> work like the line, starting from the next roll, and move to their own number.</p>
    <p><b>Place 6 and 8</b> win 7 to 6 whenever that number rolls, until a 7. They're off on the come-out roll.</p>
    <p><b>Field, any 7 and any craps</b> are settled on the next roll.</p>`);
}

async function onCrapsClick(e) {
  if (pickTableChip(e)) return;
  const act = e.target.closest('[data-cr-do]');
  if (act?.dataset.crDo === 'rules') return crapsRules();
  const spot = !act && e.target.closest('[data-cr]');
  if (!act && !spot) return;
  const body = act ? { action: act.dataset.crDo } : { action: 'bet', spot: spot.dataset.cr, chips: tableChip };
  if (act) act.disabled = true;
  try {
    const r = await api(`/api/channels/${casino.channelId}/craps`, { method: 'POST', body });
    if (body.action !== 'roll') {
      craps.table = r.table;
      renderCraps();
    }
  } catch (err) { toast(err.message); } finally { if (act && body.action !== 'roll') act.disabled = false; }
}
