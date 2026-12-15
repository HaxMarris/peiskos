// Plinko and Mines: casino games you play alone. The server drops the ball and lays the mines;
// this draws the ball falling along the path it already took, and turns tiles over.

const solo = {
  bet: Number(store.get('soloBet')) || 100,
  risk: store.get('plinkoRisk') || 'medium',
  balls: [], // falling now: { path, start, slot, multiplier }
  recent: [], // the last few landings, newest first
  frame: 0,
  mines: null, // the board in play, as the server last said
  mineCount: Number(store.get('mineCount')) || 3,
};
const PLINKO_ROW_MS = 110;
const SOLO_CHIPS = [10, 50, 100, 500, 1000, 10_000];
const soloMax = () => casino.data?.soloBets?.max ?? 50_000;
const plinkoRows = () => casino.data?.plinko?.rows ?? 12;
const plinkoSlotPays = () => {
  const half = casino.data?.plinko?.pays?.[solo.risk] ?? [];
  return [...half, ...half.slice(0, -1).reverse()];
};
const multText = (m) => `${m >= 10 ? Math.round(m) : Number(m.toFixed(2))}×`;

/** The bet picker shared by both games: tap chips to add, halve, double, clear. */
function soloBetHtml(game) {
  return `<div class="bet-picker">
    <span class="bet-label small muted">Bet</span>
    <div class="bet-chips">${SOLO_CHIPS.map((v) => `<button type="button" class="bet-chip c${v}" data-solo-add="${v}" title="Add ${chipsText(v)}">${chipLabel(v)}</button>`).join('')}</div>
    <span class="bet-amount"><span class="chip-icon sm" aria-hidden="true"></span><b data-solo-bet="${game}">${chipsText(solo.bet)}</b></span>
    <button type="button" class="link-btn" data-solo-set="half">½</button>
    <button type="button" class="link-btn" data-solo-set="double">2×</button>
    <button type="button" class="link-btn" data-solo-set="clear">Clear</button>
  </div>`;
}
function onSoloBet(e) {
  const add = e.target.closest('[data-solo-add]');
  const set = e.target.closest('[data-solo-set]');
  if (!add && !set) return false;
  if (add) solo.bet = Math.min(soloMax(), solo.bet + Number(add.dataset.soloAdd));
  else solo.bet = set.dataset.soloSet === 'clear' ? 0 : set.dataset.soloSet === 'half' ? Math.max(10, Math.floor(solo.bet / 2)) : Math.min(soloMax(), solo.bet * 2);
  store.set('soloBet', String(solo.bet));
  for (const b of document.querySelectorAll('[data-solo-bet]')) b.textContent = chipsText(solo.bet);
  return true;
}

// ---- Plinko

function buildPlinko() {
  casinoPanes.plinko.innerHTML = `
    <div class="pk">
      <div class="pk-board"><canvas id="pk-canvas" aria-label="Plinko board"></canvas>
        <div class="pk-recent" id="pk-recent" aria-live="polite" aria-label="Last landings"></div></div>
      <div class="pk-controls">
        <div class="pk-risk" role="radiogroup" aria-label="Risk">${['low', 'medium', 'high'].map((r) =>
          `<button type="button" role="radio" data-risk="${r}" aria-checked="${r === solo.risk}">${r[0].toUpperCase() + r.slice(1)}</button>`).join('')}</div>
        ${soloBetHtml('plinko')}
        <button type="button" class="btn deal-btn" id="pk-drop">Drop</button>
      </div>
    </div>`;
  casinoPanes.plinko.addEventListener('click', onPlinkoClick);
  new ResizeObserver(() => drawPlinko()).observe(casinoPanes.plinko.querySelector('.pk-board'));
}

function renderPlinko() {
  if (!casinoPanes.plinko?.firstChild) return;
  for (const b of casinoPanes.plinko.querySelectorAll('[data-risk]')) {
    b.setAttribute('aria-checked', String(b.dataset.risk === solo.risk));
    b.disabled = solo.balls.length > 0; // the slots' payouts are drawn for one risk at a time
  }
  $('#pk-recent').innerHTML = solo.recent.map((r) => `<span class="${r.multiplier >= 1 ? 'up' : ''}">${multText(r.multiplier)}</span>`).join('');
  drawPlinko();
}

/** Where the pegs and slots sit on a canvas of this size. */
function plinkoGeometry(w, h) {
  const rows = plinkoRows();
  const top = 46, slotH = 34;
  const gap = Math.min((w - 20) / (rows + 2), (h - top - slotH - 16) / rows);
  return { rows, gap, top, cx: w / 2, slotY: top + rows * gap + 6, slotH };
}

function drawPlinko(now = performance.now()) {
  const canvas = $('#pk-canvas');
  if (!canvas || !canvas.clientWidth) return;
  const dpr = window.devicePixelRatio || 1;
  const w = canvas.clientWidth, h = canvas.clientHeight;
  if (canvas.width !== Math.round(w * dpr)) { canvas.width = Math.round(w * dpr); canvas.height = Math.round(h * dpr); }
  const g = canvas.getContext('2d');
  g.setTransform(dpr, 0, 0, dpr, 0, 0);
  g.clearRect(0, 0, w, h);
  const { rows, gap, top, cx, slotY, slotH } = plinkoGeometry(w, h);
  // Pegs: row r has r + 3, as on a real board.
  g.fillStyle = '#f3ead9';
  for (let r = 0; r < rows; r++)
    for (let i = 0; i < r + 3; i++) {
      g.beginPath();
      g.arc(cx + (i - (r + 2) / 2) * gap, top + r * gap, Math.max(2.5, gap * 0.09), 0, Math.PI * 2);
      g.fill();
    }
  // Slots, hotter toward the edges where they pay more.
  const pays = plinkoSlotPays();
  const lit = new Map(solo.recent.filter((r) => now - r.at < 500).map((r) => [r.slot, true]));
  pays.forEach((m, k) => {
    const x = cx + (k - pays.length / 2) * gap;
    const heat = Math.min(1, Math.log10(Math.max(1, m * 4)) / 2.2);
    g.fillStyle = `hsl(${28 - heat * 24} ${70 + heat * 20}% ${lit.has(k) ? 70 : 46 + heat * 6}%)`;
    g.beginPath();
    g.roundRect(x + 2, slotY, gap - 4, slotH, 6);
    g.fill();
    g.fillStyle = '#fff';
    g.font = `800 ${Math.max(9, Math.min(13, gap * 0.32))}px "Nunito Sans", sans-serif`;
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    // On a narrow board the × goes, so the numbers fit their slots.
    g.fillText(gap < 34 ? multText(m).slice(0, -1) : multText(m), x + gap / 2, slotY + slotH / 2);
  });
  // Balls, along the path the server sent.
  let falling = false;
  for (const b of solo.balls) {
    const t = (now - b.start) / PLINKO_ROW_MS;
    const r = Math.min(rows, Math.floor(t));
    const f = Math.min(1, t - r);
    const right = b.path.slice(0, r).reduce((n, s) => n + s, 0);
    const xAt = (row, rr) => cx + (rr - row / 2) * gap;
    const nextRight = right + (b.path[r] ?? 0);
    const x = r >= rows ? xAt(rows, right) : xAt(r, right) + (xAt(r + 1, nextRight) - xAt(r, right)) * f;
    // A small hop off each peg.
    const y = top - gap * 0.55 + (r + f) * gap - Math.sin(f * Math.PI) * gap * 0.28;
    g.fillStyle = '#ffb347';
    g.strokeStyle = '#7a3b10';
    g.lineWidth = 1.5;
    g.beginPath();
    g.arc(x, Math.min(y, slotY - 4), Math.max(4, gap * 0.2), 0, Math.PI * 2);
    g.fill();
    g.stroke();
    if (t < rows + 1) falling = true;
  }
  const landed = solo.balls.filter((b) => (now - b.start) / PLINKO_ROW_MS >= rows + 1);
  if (landed.length) {
    solo.balls = solo.balls.filter((b) => !landed.includes(b));
    for (const b of landed) solo.recent = [{ multiplier: b.multiplier, slot: b.slot, at: now }, ...solo.recent].slice(0, 6);
    renderPlinko();
    return;
  }
  if (falling || lit.size) {
    cancelAnimationFrame(solo.frame);
    solo.frame = casinoFrame(drawPlinko);
  }
}

async function onPlinkoClick(e) {
  if (onSoloBet(e)) return;
  const risk = e.target.closest('[data-risk]');
  if (risk && !risk.disabled) {
    solo.risk = risk.dataset.risk;
    store.set('plinkoRisk', solo.risk);
    return renderPlinko();
  }
  if (!e.target.closest('#pk-drop')) return;
  if (solo.bet < 10) return toast('Bets start at 10 chips.');
  try {
    const r = await api(casinoApi('/plinko'), { method: 'POST', body: { bet: solo.bet, risk: solo.risk } });
    const still = matchMedia('(prefers-reduced-motion: reduce)').matches;
    solo.balls.push({ path: r.path, slot: r.slot, multiplier: r.multiplier, start: performance.now() - (still ? 1e6 : 0) });
    renderPlinko();
    setWallet(r.wallet);
  } catch (err) { toast(err.message); }
}

// ---- Mines

function buildMines() {
  casinoPanes.mines.innerHTML = `
    <div class="mn">
      <div class="mn-board" id="mn-board">${Array.from({ length: 25 }, (_, i) =>
        `<button type="button" class="mn-tile" data-tile="${i}" aria-label="Tile ${i + 1}"></button>`).join('')}</div>
      <div class="mn-side">
        <div class="mn-status" id="mn-status" aria-live="polite"></div>
        <label class="mn-count"><span>Mines</span>
          <select id="mn-count">${Array.from({ length: 24 }, (_, i) => `<option value="${i + 1}"${i + 1 === solo.mineCount ? ' selected' : ''}>${i + 1}</option>`).join('')}</select></label>
        ${soloBetHtml('mines')}
        <button type="button" class="btn deal-btn" id="mn-go"></button>
      </div>
    </div>`;
  casinoPanes.mines.addEventListener('click', onMinesClick);
  $('#mn-count').onchange = (e) => {
    solo.mineCount = Number(e.target.value);
    store.set('mineCount', String(solo.mineCount));
    renderMines();
  };
}

const GEM = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 3h12l4 6-10 12L2 9z" fill="#7fe0c3" stroke="#1e6b55" stroke-width="1.5" stroke-linejoin="round"/><path d="M2 9h20M9 3 7.5 9 12 21l4.5-12L15 3" fill="none" stroke="#1e6b55" stroke-width="1"/></svg>';
const MINE = '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="13" r="7" fill="#2b1d14"/><path d="M12 2v4M4.5 5.5l2.8 2.8M19.5 5.5l-2.8 2.8" stroke="#ffb347" stroke-width="2" stroke-linecap="round"/><circle cx="9.5" cy="10.5" r="1.8" fill="#fff8"/></svg>';

function renderMines() {
  if (!casinoPanes.mines?.firstChild) return;
  const g = solo.mines;
  const playing = g && !g.over;
  for (const tile of casinoPanes.mines.querySelectorAll('.mn-tile')) {
    const i = Number(tile.dataset.tile);
    const picked = g?.picked.includes(i);
    const mine = g?.over && g.at?.includes(i);
    tile.className = 'mn-tile' + (picked ? ' open' : '') + (mine ? ' mine' : '') + (g?.over && !picked && !mine ? ' shown' : '') + (g?.lost && picked && mine ? ' hit' : '');
    tile.innerHTML = picked || g?.over ? (mine ? MINE : GEM) : '';
    tile.disabled = !playing || picked;
    tile.setAttribute('aria-label', `Tile ${i + 1}${picked ? (mine ? ', a mine' : ', safe') : g?.over ? (mine ? ', a mine' : ', safe') : ''}`);
  }
  const status = $('#mn-status');
  if (!g) status.innerHTML = '<b>Pick your mines and bet</b><span class="small muted">Turn tiles over. Each safe one raises the payout; cash out before you hit a mine.</span>';
  else if (playing) status.innerHTML = `<b>${multText(g.multiplier)}</b><span class="small muted">${g.picked.length ? `Cash out ${chipsText(Math.floor(g.bet * g.multiplier))}` : `Bet ${chipsText(g.bet)}`} · next tile ${multText(g.next)}</span>`;
  else status.innerHTML = g.lost ? `<b class="bad">Mine</b><span class="small muted">You lost ${chipsText(g.bet)}.</span>` : `<b class="good">You won ${chipsText(g.paid)}</b><span class="small muted">${multText(g.multiplier)} on ${chipsText(g.bet)}</span>`;
  const go = $('#mn-go');
  go.textContent = playing ? (g.picked.length ? `Cash out ${chipsText(Math.floor(g.bet * g.multiplier))}` : 'Pick a tile') : 'Start';
  go.disabled = playing && !g.picked.length;
  go.classList.toggle('cash', !!playing);
  $('#mn-count').disabled = !!playing;
  for (const b of casinoPanes.mines.querySelectorAll('.bet-picker button')) b.disabled = !!playing;
}

async function onMinesClick(e) {
  if (onSoloBet(e)) return;
  const tile = e.target.closest('[data-tile]');
  const go = e.target.closest('#mn-go');
  if (!tile && !go) return;
  const g = solo.mines;
  const body = tile ? { action: 'pick', tile: Number(tile.dataset.tile) }
    : g && !g.over ? { action: 'cashout' } : { action: 'start', bet: solo.bet, mines: solo.mineCount };
  if (body.action === 'start' && solo.bet < 10) return toast('Bets start at 10 chips.');
  try {
    const r = await api(casinoApi('/mines'), { method: 'POST', body });
    solo.mines = r.mines;
    setWallet(r.wallet);
    renderMines();
    if (r.mines.over && !r.mines.lost) playSound('message');
  } catch (err) { toast(err.message); }
}
