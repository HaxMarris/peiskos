// Liar's dice at the fire: everyone puts in the same stake, rolls five dice under a cup, and bids
// on how many of a face are on the whole table. Ones are wild. The server keeps every cup; this
// shows yours, everyone's dice counts, and all the cups when someone calls.

const liars = { game: null, stake: Number(store.get('liarsStake')) || 500, qty: 1, face: 2 };
const faceName = (f, n) => (['', 'one', 'two', 'three', 'four', 'five', 'six'][f] ?? '') + (n === 1 ? '' : f === 6 ? 'es' : 's');

function buildLiars() {
  casinoPanes.liars.innerHTML = '<div class="ld" id="ld"></div>';
  casinoPanes.liars.addEventListener('click', onLiarsClick);
}

const ldName = (id) => (id === state.me.id ? 'You' : nameOf(id, 'Someone'));

function renderLiars() {
  const box = $('#ld');
  if (!box) return;
  const g = liars.game;
  const me = state.me.id;
  const inIt = g?.seats.some((s) => s.userId === me);
  if (!g || g.phase === 'done') {
    box.innerHTML = `
      ${g?.phase === 'done' ? `<div class="ld-banner">${g.winner ? `<b>${escapeHtml(ldName(g.winner))} ${g.winner === me ? 'win' : 'wins'} ${chipsText(g.pot)}</b>` : '<b>Nobody won</b>'}</div>` : ''}
      <div class="ld-felt ld-open">
        <h3>Liar's dice</h3>
        <p class="small">Two to four players, five dice each. Bid how many of a face are on the whole table; ones are wild. Call "Liar" on a bid you don't believe. Lose a call, lose a die. The last one with dice takes the pot.</p>
      </div>
      <div class="table-controls">
        ${soloLikeStake()}
        <button type="button" class="btn deal-btn" data-ld="open">Open a game</button>
      </div>`;
    return;
  }
  const seats = g.seats.map((s) => {
    const turn = g.turn === s.userId;
    const shown = g.phase === 'reveal' ? g.call?.dice?.[s.userId] : null;
    const face = g.call?.bid?.face;
    // Dice you can see are read out by number, not only drawn as pips.
    const faces = shown ?? (s.userId === me && g.mine?.length && g.phase !== 'lobby' ? g.mine : null);
    const dice = shown
      ? shown.map((d) => `<span class="ld-die${d === face || d === 1 ? ' match' : ''}">${dieHtml(d)}</span>`).join('')
      : s.userId === me && g.mine?.length && g.phase !== 'lobby'
        ? g.mine.map((d) => `<span class="ld-die">${dieHtml(d)}</span>`).join('')
        : Array.from({ length: g.phase === 'lobby' ? 0 : s.count }, () => '<span class="ld-cup" aria-hidden="true"></span>').join('');
    return `<li class="ld-seat${turn ? ' turn' : ''}${s.out ? ' out' : ''}${s.userId === me ? ' me' : ''}">
      <span class="ld-name">${escapeHtml(ldName(s.userId))}${s.userId === g.host && g.phase === 'lobby' ? ' <span class="small muted">opened it</span>' : ''}</span>
      <span class="ld-dice" role="img" aria-label="${s.out ? 'Out' : faces ? `${s.count} dice: ${faces.join(', ')}` : `${s.count} dice`}">${s.out ? '<span class="small">Out</span>' : dice}</span></li>`;
  }).join('');
  let middle = '';
  if (g.phase === 'lobby') {
    middle = `<p class="ld-said">Stake ${chipsText(g.stake)} each · ${g.seats.length} of ${g.maxPlayers} in · pot ${chipsText(g.pot)}</p>`;
  } else if (g.phase === 'reveal' && g.call) {
    const c = g.call;
    middle = c.timedOut
      ? `<p class="ld-said"><b>${escapeHtml(ldName(c.loser))} ran out of time</b> and ${c.loser === me ? 'lose' : 'loses'} a die.</p>`
      : `<p class="ld-said">${escapeHtml(ldName(c.caller))} called ${c.bid.userId === state.me.id ? 'you' : escapeHtml(ldName(c.bid.userId))} on ${c.bid.qty} ${faceName(c.bid.face, c.bid.qty)}. There ${c.count === 1 ? 'was' : 'were'} <b>${c.count}</b>. <b>${escapeHtml(ldName(c.loser))} ${c.loser === me ? 'lose' : 'loses'} a die.</b></p>`;
  } else {
    middle = g.bid
      ? `<div class="ld-bid"><span class="small">${escapeHtml(ldName(g.bid.userId))} bid</span><b>${g.bid.qty} × </b>${dieHtml(g.bid.face)}</div>`
      : `<p class="ld-said">${escapeHtml(ldName(g.turn))} ${g.turn === me ? 'bid' : 'bids'} first.</p>`;
  }
  const myTurn = g.phase === 'bidding' && g.turn === me;
  const total = g.seats.reduce((n, s) => n + (s.out ? 0 : s.count), 0);
  // The picker starts one step above the bid in play.
  if (myTurn) {
    const min = g.bid ? (g.bid.face === 6 ? { qty: g.bid.qty + 1, face: 2 } : { qty: g.bid.qty, face: g.bid.face + 1 }) : { qty: 1, face: 2 };
    if (!raisesBid(g.bid, liars)) Object.assign(liars, min);
    liars.qty = Math.min(liars.qty, total);
  }
  box.innerHTML = `
    <div class="ld-felt">
      <div class="ld-head"><span>Pot <b>${chipsText(g.pot)}</b></span>${g.phase === 'bidding' ? `<span class="small" id="ld-clock"></span>` : ''}<span class="small">Ones are wild</span></div>
      <ol class="ld-seats">${seats}</ol>
      <div class="ld-middle" aria-live="polite">${middle}</div>
    </div>
    <div class="table-controls">
      ${myTurn ? `
        <div class="ld-picker">
          <div class="ld-qty"><button type="button" class="icon-btn" data-ld-qty="-1" aria-label="Fewer">−</button><b>${liars.qty}</b><button type="button" class="icon-btn" data-ld-qty="1" aria-label="More">+</button></div>
          <div class="ld-faces" role="radiogroup" aria-label="Face">${[2, 3, 4, 5, 6].map((f) => `<button type="button" role="radio" aria-checked="${f === liars.face}" aria-label="${faceName(f, 2)}" data-ld-face="${f}">${dieHtml(f)}</button>`).join('')}</div>
        </div>
        <div class="ld-moves"><button type="button" class="btn" data-ld="bid"${raisesBid(g.bid, liars) ? '' : ' disabled'}>Bid ${liars.qty} ${faceName(liars.face, liars.qty)}</button>
          ${g.bid ? '<button type="button" class="btn danger sure" data-ld="call">Liar!</button>' : ''}</div>`
      : g.phase === 'lobby'
        ? inIt
          ? `<div class="ld-moves">${g.host === me ? `<button type="button" class="btn" data-ld="start"${g.seats.length < 2 ? ' disabled' : ''}>Start</button>` : '<span class="small muted">Waiting for the start</span>'}
              <button type="button" class="btn secondary" data-ld="leave">Leave</button></div>`
          : `<button type="button" class="btn deal-btn" data-ld="join">Join for ${chipsText(g.stake)}</button>`
        : inIt && !g.seats.find((s) => s.userId === me)?.out
          ? `<button type="button" class="link-btn" data-ld="leave">Leave the game (your stake stays in the pot)</button>`
          : ''}
    </div>`;
  tickLiars();
}
const raisesBid = (prev, next) => !prev || next.qty > prev.qty || (next.qty === prev.qty && next.face > prev.face);

function soloLikeStake() {
  return `<div class="bet-picker">
    <span class="bet-label small muted">Stake</span>
    <div class="bet-chips">${[10, 50, 100, 500, 1000, 10_000].map((v) => `<button type="button" class="bet-chip c${v}" data-ld-add="${v}" title="Add ${chipsText(v)}">${chipLabel(v)}</button>`).join('')}</div>
    <span class="bet-amount"><span class="chip-icon sm" aria-hidden="true"></span><b>${chipsText(liars.stake)}</b></span>
    <button type="button" class="link-btn" data-ld-add="clear">Clear</button>
  </div>`;
}

function tickLiars() {
  const el = $('#ld-clock');
  const g = liars.game;
  if (!el || !g?.deadline) return;
  const left = Math.max(0, Math.ceil((g.deadline - Date.now()) / 1000));
  el.textContent = `${g.turn === state.me.id ? 'Your turn' : `${ldName(g.turn)}'s turn`} · ${left}s`;
}
setInterval(() => { if (casinoOnScreen() && casino.tab === 'liars') tickLiars(); }, 500);

function onLiarsDice(ev) {
  if (ev.channelId !== state.voice?.channelId) return;
  const before = liars.game;
  liars.game = ev.game;
  const g = ev.game;
  if (g?.phase === 'bidding' && g.turn === state.me.id && !(before?.phase === 'bidding' && before.turn === state.me.id)) {
    playSound('message');
    if (!casinoOnScreen() || casino.tab !== 'liars') toast("It's your bid at liar's dice.", { action: 'Go', onAction: () => openCasino('liars') });
  }
  renderLiars();
}

async function onLiarsClick(e) {
  const add = e.target.closest('[data-ld-add]');
  if (add) {
    liars.stake = add.dataset.ldAdd === 'clear' ? 0 : Math.min(250_000, liars.stake + Number(add.dataset.ldAdd));
    store.set('liarsStake', String(liars.stake));
    return renderLiars();
  }
  const qty = e.target.closest('[data-ld-qty]');
  if (qty) {
    const total = liars.game.seats.reduce((n, s) => n + (s.out ? 0 : s.count), 0);
    liars.qty = Math.max(1, Math.min(total, liars.qty + Number(qty.dataset.ldQty)));
    return renderLiars();
  }
  const face = e.target.closest('[data-ld-face]');
  if (face) {
    liars.face = Number(face.dataset.ldFace);
    return renderLiars();
  }
  const b = e.target.closest('[data-ld]');
  if (!b || b.disabled) return;
  const action = b.dataset.ld;
  if (action === 'open' && liars.stake < 10) return toast('The stake starts at 10 chips.');
  const body = action === 'open' ? { action, stake: liars.stake } : action === 'bid' ? { action, qty: liars.qty, face: liars.face } : { action };
  b.disabled = true;
  try {
    const r = await api(`/api/channels/${casino.channelId}/liars`, { method: 'POST', body });
    liars.game = r.game;
    renderLiars();
  } catch (err) {
    b.disabled = false;
    toast(err.message);
  }
}
