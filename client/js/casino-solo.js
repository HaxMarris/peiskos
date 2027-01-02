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
      <div class="pk-cabinet">
        <div class="slot-marquee pk-marquee">
          <span class="slot-bulbs" aria-hidden="true">${'<i></i>'.repeat(18)}</span>
          <span class="slot-title"><span class="logo-mark" aria-hidden="true"></span>Plinko</span>
          <span class="slot-sub">The edges pay most</span>
        </div>
        <div class="pk-board"><canvas id="pk-canvas" role="img" aria-label="Plinko board"></canvas>
          <div class="pk-recent" id="pk-recent" role="group" aria-live="polite" aria-label="Last landings"></div></div>
      </div>
      <div class="pk-controls">
        <div class="slot-leds pk-leds">
          <div class="slot-led"><span>Bet</span><b id="pk-bet-led">0</b></div>
          <div class="slot-led"><span>Landed</span><b id="pk-mult-led">–</b></div>
          <div class="slot-led win"><span>Win</span><b id="pk-win-led">0</b></div>
        </div>
        <div class="pk-risk" role="radiogroup" aria-label="Risk">${['low', 'medium', 'high'].map((r) =>
          `<button type="button" role="radio" data-risk="${r}" aria-checked="${r === solo.risk}">${r[0].toUpperCase() + r.slice(1)}</button>`).join('')}</div>
        ${soloBetHtml('plinko')}
        <button type="button" class="btn deal-btn pk-drop" id="pk-drop">Drop</button>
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
  $('#pk-recent').innerHTML = solo.recent.map((r) => `<span class="${r.multiplier >= 10 ? 'hot' : r.multiplier >= 1 ? 'up' : ''}">${multText(r.multiplier)}</span>`).join('');
  const last = solo.recent[0];
  $('#pk-bet-led').textContent = chipsText(solo.bet);
  $('#pk-mult-led').textContent = last ? multText(last.multiplier) : '–';
  $('#pk-win-led').textContent = last ? chipsText(last.won) : '0';
  drawPlinko();
}

/** Where the pegs and slots sit on a canvas of this size. */
function plinkoGeometry(w, h) {
  const rows = plinkoRows();
  const top = 34, slotH = 30;
  const gap = Math.min((w - 16) / (rows + 2), (h - top - slotH - 18) / rows);
  return { rows, gap, top, cx: w / 2, slotY: top + rows * gap + 4, slotH };
}

/** One brass peg, drawn once per size and stamped onto the board. */
const pegSprites = new Map();
function pegSprite(radius, dpr) {
  const key = `${radius.toFixed(2)}@${dpr}`;
  if (pegSprites.has(key)) return pegSprites.get(key);
  const size = Math.ceil((radius * 2 + 6) * dpr);
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const g = c.getContext('2d');
  g.scale(dpr, dpr);
  const m = size / dpr / 2;
  g.fillStyle = 'rgba(0, 0, 0, .45)'; // a shadow just below, so the pegs stand off the board
  g.beginPath(); g.arc(m + .6, m + 1.4, radius, 0, Math.PI * 2); g.fill();
  const shine = g.createRadialGradient(m - radius * .35, m - radius * .4, radius * .1, m, m, radius);
  shine.addColorStop(0, '#fff6d8');
  shine.addColorStop(.45, '#e9bf6a');
  shine.addColorStop(1, '#8a5a1c');
  g.fillStyle = shine;
  g.beginPath(); g.arc(m, m, radius, 0, Math.PI * 2); g.fill();
  pegSprites.clear(); // only the current size is ever needed
  pegSprites.set(key, c);
  return c;
}

/** How far right the ball has gone by row `row` of its path. */
const plinkoRight = (path, row) => { let n = 0; for (let i = 0; i < row; i++) n += path[i]; return n; };

/** Where a ball is `t` rows into its fall. */
function plinkoBallAt(b, t, geo) {
  const { rows, gap, top, cx, slotY } = geo;
  const r = Math.max(0, Math.min(rows, Math.floor(t)));
  const f = Math.max(0, Math.min(1, t - r));
  const right = plinkoRight(b.path, r);
  const xAt = (row, rr) => cx + (rr - row / 2) * gap;
  const x = r >= rows ? xAt(rows, right) : xAt(r, right) + (xAt(r + 1, right + (b.path[r] ?? 0)) - xAt(r, right)) * f;
  // A small hop off each peg.
  const y = top - gap * .55 + (r + f) * gap - Math.sin(f * Math.PI) * gap * .28;
  return { x, y: Math.min(y, slotY - 4) };
}

/** Colour of a slot by what it pays: dull bronze in the middle, white-hot ember at the edges. */
function plinkoSlotColor(m, lit) {
  const heat = Math.min(1, Math.log10(Math.max(1, m * 4)) / 2.2);
  const hue = 34 - heat * 30, sat = 55 + heat * 35, light = 30 + heat * 18 + (lit ? 18 : 0);
  return [`hsl(${hue} ${sat}% ${light + 10}%)`, `hsl(${hue} ${sat}% ${light}%)`, `hsl(${hue} ${sat}% ${Math.max(12, light - 16)}%)`];
}

function drawPlinko(now = performance.now()) {
  const canvas = $('#pk-canvas');
  if (!canvas || !canvas.clientWidth) return;
  const dpr = window.devicePixelRatio || 1;
  const w = canvas.clientWidth, h = canvas.clientHeight;
  if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) { canvas.width = Math.round(w * dpr); canvas.height = Math.round(h * dpr); }
  const g = canvas.getContext('2d');
  g.setTransform(dpr, 0, 0, dpr, 0, 0);
  g.clearRect(0, 0, w, h);
  const geo = plinkoGeometry(w, h);
  const { rows, gap, top, cx, slotY, slotH } = geo;
  const pegR = Math.max(2.5, gap * .11);

  // The brass funnel the balls drop from.
  g.fillStyle = '#c9963e';
  g.beginPath();
  g.moveTo(cx - gap * .7, top - gap * 1.05);
  g.lineTo(cx + gap * .7, top - gap * 1.05);
  g.lineTo(cx + gap * .22, top - gap * .62);
  g.lineTo(cx - gap * .22, top - gap * .62);
  g.closePath();
  g.fill();

  // Pegs that a ball has just struck glow for a moment.
  const glow = new Map();
  for (const b of solo.balls) {
    const t = (now - b.start) / PLINKO_ROW_MS;
    for (let r = Math.max(0, Math.floor(t - 1)); r <= Math.min(rows - 1, Math.floor(t)); r++) {
      const since = t - r;
      if (since < 0 || since > .9) continue;
      const key = `${r},${plinkoRight(b.path, r) + 1}`;
      glow.set(key, Math.max(glow.get(key) ?? 0, 1 - since / .9));
    }
  }
  // Pegs: row r has r + 3, as on a real board.
  const sprite = pegSprite(pegR, dpr);
  const half = sprite.width / dpr / 2;
  for (let r = 0; r < rows; r++)
    for (let i = 0; i < r + 3; i++) {
      const x = cx + (i - (r + 2) / 2) * gap, y = top + r * gap;
      const lit = glow.get(`${r},${i}`);
      if (lit) {
        const halo = g.createRadialGradient(x, y, 0, x, y, pegR * 4);
        halo.addColorStop(0, `rgba(255, 190, 90, ${.75 * lit})`);
        halo.addColorStop(1, 'rgba(255, 120, 40, 0)');
        g.fillStyle = halo;
        g.beginPath(); g.arc(x, y, pegR * 4, 0, Math.PI * 2); g.fill();
      }
      g.drawImage(sprite, x - half, y - half, half * 2, half * 2);
    }

  // Slots: little bins that dip and light up when a ball lands.
  const pays = plinkoSlotPays();
  const landed = new Map(solo.recent.filter((r) => now - r.at < 600).map((r) => [r.slot, (now - r.at) / 600]));
  const fontPx = Math.max(9, Math.min(13, gap * .34));
  g.font = `800 ${fontPx}px "Nunito Sans", sans-serif`;
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  pays.forEach((m, k) => {
    const x = cx + (k - pays.length / 2) * gap;
    const age = landed.get(k);
    const dip = age === undefined ? 0 : Math.sin(Math.min(1, age * 2) * Math.PI) * 5;
    const [hi, mid, lo] = plinkoSlotColor(m, age !== undefined);
    const y = slotY + dip;
    if (age !== undefined) { // a flash under the bin that fades
      g.fillStyle = `rgba(255, 200, 110, ${.5 * (1 - age)})`;
      g.beginPath(); g.roundRect(x - 1, y - 3, gap + 2, slotH + 8, 9); g.fill();
    }
    g.fillStyle = lo; // the bin's lower lip, for depth
    g.beginPath(); g.roundRect(x + 2, y + 3, gap - 4, slotH, 7); g.fill();
    const face = g.createLinearGradient(0, y, 0, y + slotH);
    face.addColorStop(0, hi);
    face.addColorStop(1, mid);
    g.fillStyle = face;
    g.beginPath(); g.roundRect(x + 2, y, gap - 4, slotH - 1, 7); g.fill();
    g.fillStyle = 'rgba(255, 255, 255, .22)';
    g.fillRect(x + 6, y + 2, gap - 12, 1.5);
    g.fillStyle = m >= 1 ? '#fff' : 'rgba(255, 244, 228, .85)';
    // On a narrow board the × goes, so the numbers fit their slots.
    g.fillText(gap < 34 ? multText(m).slice(0, -1) : multText(m), x + gap / 2, y + slotH / 2);
  });

  // Balls, along the path the server sent, each with a short ember trail.
  let falling = false;
  const ballR = Math.max(4, gap * .21);
  for (const b of solo.balls) {
    const t = (now - b.start) / PLINKO_ROW_MS;
    for (let j = 4; j >= 1; j--) {
      const p = plinkoBallAt(b, t - j * .12, geo);
      g.fillStyle = `rgba(255, 140, 50, ${.16 * (5 - j) / 4})`;
      g.beginPath(); g.arc(p.x, p.y, ballR * (1 - j * .12), 0, Math.PI * 2); g.fill();
    }
    const { x, y } = plinkoBallAt(b, t, geo);
    const halo = g.createRadialGradient(x, y, ballR * .6, x, y, ballR * 2.4);
    halo.addColorStop(0, 'rgba(255, 150, 60, .45)');
    halo.addColorStop(1, 'rgba(255, 110, 30, 0)');
    g.fillStyle = halo;
    g.beginPath(); g.arc(x, y, ballR * 2.4, 0, Math.PI * 2); g.fill();
    const body = g.createRadialGradient(x - ballR * .35, y - ballR * .4, ballR * .1, x, y, ballR);
    body.addColorStop(0, '#fffbe8');
    body.addColorStop(.35, '#ffcf6b');
    body.addColorStop(1, '#d9621f');
    g.fillStyle = body;
    g.beginPath(); g.arc(x, y, ballR, 0, Math.PI * 2); g.fill();
    if (t < rows + 1) falling = true;
  }
  const done = solo.balls.filter((b) => (now - b.start) / PLINKO_ROW_MS >= rows + 1);
  if (done.length) {
    solo.balls = solo.balls.filter((b) => !done.includes(b));
    for (const b of done) solo.recent = [{ multiplier: b.multiplier, slot: b.slot, won: b.won, at: now }, ...solo.recent].slice(0, 6);
    renderPlinko();
    return;
  }
  if (falling || landed.size) {
    cancelAnimationFrame(solo.frame);
    solo.frame = casinoFrame(drawPlinko);
  }
}

async function onPlinkoClick(e) {
  if (onSoloBet(e)) return renderPlinko();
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
    solo.balls.push({ path: r.path, slot: r.slot, multiplier: r.multiplier, won: r.won, start: performance.now() - (still ? 1e6 : 0) });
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
