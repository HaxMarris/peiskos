// The daily puzzle, Kindling: turn the tiles until every line of kindling joins the fire in the
// middle, with no loose ends. The server makes the day's puzzle and checks the answer
// (server/src/puzzle.ts); this is the board, the day's results in a hearth, the post each hearth
// gets in its puzzle room, and the line in the hearth's "today" box.

const PUZZLE_SIDES = [1, 2, 4, 8]; // north, east, south, west
const PUZZLE_FLAME = '<svg class="puzzle-flame" viewBox="0 0 24 24" width="14" height="14" aria-hidden="true"><path d="M12 2c.6 3.2 4.8 5.4 4.8 10.2A4.8 4.8 0 0 1 12 17a4.8 4.8 0 0 1-4.8-4.8c0-2 .9-3.3 1.9-4.4.2 1.6.9 2.6 1.9 3.1C11 8.4 11 5 12 2Z" fill="currentColor"/><path d="M6 20.5h12" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>';
const puzzleNow = { p: null, serverId: null, turns: [], angles: [], taps: 0, timer: 0, sending: false };

function puzzleTurn(tile, k) {
  let t = tile;
  for (let i = 0; i < ((k % 4) + 4) % 4; i++) t = ((t << 1) | (t >> 3)) & 15;
  return t;
}
function puzzleNeighbour(i, d, size) {
  const r = Math.floor(i / size), c = i % size;
  if (d === 1) return r > 0 ? i - size : -1;
  if (d === 4) return r < size - 1 ? i + size : -1;
  if (d === 2) return c < size - 1 ? i + 1 : -1;
  return c > 0 ? i - 1 : -1;
}
const puzzleOpposite = (d) => (d === 1 ? 4 : d === 2 ? 8 : d === 4 ? 1 : 2);

/** The tiles joined to the fire as the board stands, and whether that's every tile with no loose end. */
function puzzleLit(tiles, size, source) {
  const lit = new Set([source]);
  const todo = [source];
  let loose = false;
  while (todo.length) {
    const i = todo.pop();
    for (const d of PUZZLE_SIDES) {
      if (!(tiles[i] & d)) continue;
      const j = puzzleNeighbour(i, d, size);
      if (j < 0 || !(tiles[j] & puzzleOpposite(d))) { loose = true; continue; }
      if (!lit.has(j)) { lit.add(j); todo.push(j); }
    }
  }
  return { lit, solved: !loose && lit.size === tiles.length };
}

const puzzleTiles = () => puzzleNow.p.tiles.map((t, i) => puzzleTurn(t, puzzleNow.turns[i]));
const puzzleClock = (s) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
const puzzleTapsText = (n) => `${n} tap${n === 1 ? '' : 's'}`;

/** A tile drawn as it starts; turning it rotates the drawing. */
function puzzleTileSvg(tile, isSource) {
  const arm = { 1: 'M20 20V-1', 2: 'M20 20H41', 4: 'M20 20V41', 8: 'M20 20H-1' };
  const lines = PUZZLE_SIDES.filter((d) => tile & d).map((d) => arm[d]).join('');
  const end = PUZZLE_SIDES.filter((d) => tile & d).length === 1;
  return `<svg viewBox="0 0 40 40" aria-hidden="true"><g class="puzzle-spin">
    <path class="puzzle-wood" d="${lines}"/><path class="puzzle-glow" d="${lines}"/>
    ${end && !isSource ? '<circle class="puzzle-coal" cx="20" cy="20" r="6.5"/>' : '<circle class="puzzle-knot" cx="20" cy="20" r="4.2"/>'}
  </g>${isSource ? '<path class="puzzle-fire" d="M20 9c1 5 7 7.5 7 13.5a7 7 0 0 1-14 0c0-3 1.4-5 3-6.4.3 2.3 1.3 3.7 2.7 4.4C17.8 16.5 18.6 12.6 20 9Z"/>' : ''}</svg>`;
}

function puzzlePlaceText(i, size, lit) {
  return `Row ${Math.floor(i / size) + 1}, column ${(i % size) + 1}, ${lit ? 'joined to the fire' : 'not joined'}`;
}

function drawPuzzleBoard(board, { done = false } = {}) {
  const { p } = puzzleNow;
  board.style.setProperty('--size', p.size);
  board.innerHTML = p.tiles.map((t, i) => `<button type="button" class="puzzle-tile${i === p.source ? ' source' : ''}" data-i="${i}" tabindex="${i === p.source ? 0 : -1}" ${done ? 'aria-disabled="true"' : ''}>${puzzleTileSvg(t, i === p.source)}</button>`).join('');
  board.querySelectorAll('.puzzle-tile').forEach((b, i) => b.style.setProperty('--turn', `${puzzleNow.angles[i]}deg`));
  paintPuzzle(board);
}

/** Lights the tiles joined to the fire. Returns whether it's solved. */
function paintPuzzle(board) {
  const { p } = puzzleNow;
  const { lit, solved } = puzzleLit(puzzleTiles(), p.size, p.source);
  board.querySelectorAll('.puzzle-tile').forEach((b, i) => {
    b.classList.toggle('lit', lit.has(i));
    b.setAttribute('aria-label', puzzlePlaceText(i, p.size, lit.has(i)));
  });
  return solved;
}

async function openPuzzle(serverId) {
  const s = state.servers.get(serverId);
  if (!s) return;
  clearInterval(puzzleNow.timer);
  modal(`<h2 id="puzzle-title">Kindling</h2>
    <p class="puzzle-how">Tap a tile to turn it. Join every tile to the fire in the middle, with no loose ends.</p>
    <div id="puzzle-body">${placeholder('cards', 2)}</div>`, 'puzzle-modal');
  onModalClose = () => clearInterval(puzzleNow.timer);
  let p;
  try {
    p = await api('/api/puzzle/start', { method: 'POST', body: {} });
  } catch (err) {
    if ($('#puzzle-body')) $('#puzzle-body').innerHTML = `<p class="error">${escapeHtml(err.message)}</p>`;
    return;
  }
  const body = $('#puzzle-body');
  if (!body) return;
  Object.assign(puzzleNow, {
    p, serverId,
    turns: p.solved ? p.solved.turns : p.tiles.map(() => 0),
    taps: p.solved ? p.solved.taps : 0,
    sending: false,
  });
  puzzleNow.angles = puzzleNow.turns.map((k) => k * 90);
  $('#puzzle-title').textContent = `Kindling #${p.number}`;
  body.innerHTML = `
    <div class="puzzle-board" id="puzzle-board" role="group" aria-label="Puzzle board, ${p.size} by ${p.size}"></div>
    <div class="puzzle-meter"><span id="puzzle-taps">${puzzleTapsText(puzzleNow.taps)}</span><span id="puzzle-time">0:00</span></div>
    <p class="puzzle-status" id="puzzle-status" role="status"></p>
    <div id="puzzle-results"></div>`;
  const board = $('#puzzle-board');
  drawPuzzleBoard(board, { done: !!p.solved });
  if (p.solved) return showPuzzleSolved(p);
  const tick = () => { const el = $('#puzzle-time'); if (el) el.textContent = puzzleClock(Math.max(0, Math.round((Date.now() - p.startedAt) / 1000))); };
  tick();
  puzzleNow.timer = setInterval(tick, 1000);
  board.addEventListener('click', (e) => {
    const b = e.target.closest('.puzzle-tile');
    if (b) turnPuzzleTile(board, Number(b.dataset.i));
  });
  board.addEventListener('keydown', (e) => puzzleKey(board, e));
  loadPuzzleResults(serverId);
}

function turnPuzzleTile(board, i) {
  if (puzzleNow.sending || board.classList.contains('solved')) return;
  puzzleNow.turns[i] = (puzzleNow.turns[i] + 1) % 4;
  puzzleNow.angles[i] += 90;
  puzzleNow.taps++;
  const b = board.querySelector(`[data-i="${i}"]`);
  b.style.setProperty('--turn', `${puzzleNow.angles[i]}deg`);
  $('#puzzle-taps').textContent = puzzleTapsText(puzzleNow.taps);
  if (paintPuzzle(board)) sendPuzzle(board);
}

/** Arrow keys move between tiles; Enter or Space turns one (a button's own click). */
function puzzleKey(board, e) {
  const moves = { ArrowUp: -puzzleNow.p.size, ArrowDown: puzzleNow.p.size, ArrowLeft: -1, ArrowRight: 1 };
  if (!(e.key in moves)) return;
  const at = Number(document.activeElement?.dataset?.i ?? puzzleNow.p.source);
  const size = puzzleNow.p.size;
  const to = at + moves[e.key];
  if (to < 0 || to >= size * size || (Math.abs(moves[e.key]) === 1 && Math.floor(to / size) !== Math.floor(at / size))) return;
  e.preventDefault();
  board.querySelectorAll('.puzzle-tile').forEach((b) => (b.tabIndex = -1));
  const next = board.querySelector(`[data-i="${to}"]`);
  next.tabIndex = 0;
  next.focus();
}

async function sendPuzzle(board) {
  puzzleNow.sending = true;
  clearInterval(puzzleNow.timer);
  board.classList.add('solved');
  // The light runs out from the fire, tile by tile.
  const { p } = puzzleNow;
  const sr = Math.floor(p.source / p.size), sc = p.source % p.size;
  board.querySelectorAll('.puzzle-tile').forEach((b, i) => {
    b.style.setProperty('--far', Math.abs(Math.floor(i / p.size) - sr) + Math.abs((i % p.size) - sc));
    b.setAttribute('aria-disabled', 'true');
  });
  try {
    const done = await api('/api/puzzle/solve', { method: 'POST', body: { day: p.day, turns: puzzleNow.turns, taps: puzzleNow.taps } });
    puzzleNow.p = done;
    notePuzzleSolved(done.day, done.solved.taps, done.solved.seconds, done.streak);
    showPuzzleSolved(done);
  } catch (err) {
    puzzleNow.sending = false;
    board.classList.remove('solved');
    board.querySelectorAll('.puzzle-tile').forEach((b) => b.removeAttribute('aria-disabled'));
    $('#puzzle-status').textContent = err.message;
  }
}

function showPuzzleSolved(p) {
  if (!$('#puzzle-status')) return;
  $('#puzzle-board').classList.add('solved');
  $('#puzzle-taps').textContent = puzzleTapsText(p.solved.taps);
  $('#puzzle-time').textContent = puzzleClock(p.solved.seconds);
  const hours = Math.max(1, Math.round((p.nextAt - Date.now()) / 3600e3));
  $('#puzzle-status').textContent = `Solved in ${puzzleTapsText(p.solved.taps)}. ${p.streak > 1 ? `${p.streak} days in a row. ` : ''}The next one is in about ${hours} hour${hours === 1 ? '' : 's'}.`;
  loadPuzzleResults(puzzleNow.serverId);
}

async function loadPuzzleResults(serverId) {
  let r;
  try { r = await api(`/api/servers/${serverId}/puzzle`); } catch { return; }
  const box = $('#puzzle-results');
  if (!box) return;
  const room = r.channelId && roomById(r.channelId)?.c;
  box.innerHTML = `<h3>Today in ${escapeHtml(state.servers.get(serverId)?.name ?? 'this hearth')}</h3>
    ${r.results.length ? puzzleRowsHtml(r.results) : '<p class="small muted">Nobody here has solved it yet.</p>'}
    ${room && puzzleNow.p?.solved ? `<button type="button" class="btn secondary" id="puzzle-room">Go to #${escapeHtml(room.name)}</button>` : ''}`;
  fillPuzzleAvatars(box);
  $('#puzzle-room')?.addEventListener('click', () => { closeModal(); selectChannel(room.id); });
}

function puzzleRowsHtml(results, limit = 50) {
  const rows = results.slice(0, limit).map((r, i) => `<li${r.userId === state.me.id ? ' class="me"' : ''}>
      <span class="puzzle-rank">${i + 1}</span><span class="avatar xs" data-av="${r.userId}"></span>
      <b class="puzzle-name">${escapeHtml(nameOf(r.userId, 'Someone'))}</b>
      <span class="puzzle-num">${puzzleTapsText(r.taps)}</span>
      <span class="puzzle-num muted">${puzzleClock(r.seconds)}</span>
      <span class="puzzle-streak${r.streak > 1 ? '' : ' none'}" title="${r.streak} day${r.streak === 1 ? '' : 's'} in a row">${PUZZLE_FLAME}${r.streak}</span>
    </li>`).join('');
  const more = results.length > limit ? `<p class="small muted">and ${results.length - limit} more</p>` : '';
  return `<ol class="puzzle-results">${rows}</ol>${more}`;
}
function fillPuzzleAvatars(root) {
  root.querySelectorAll('[data-av]').forEach((el) => setAvatar(el, nameOf(Number(el.dataset.av), 'Someone'), avatarOf(Number(el.dataset.av)), Number(el.dataset.av)));
}

/** A hearth's post for the day: everyone's taps, time and streak, with a way in for anyone still to play. */
function renderPuzzleCard(m) {
  const card = document.createElement('div');
  const z = m.puzzle;
  const s = roomById(m.channelId)?.s;
  card.className = 'puzzle-card';
  const date = new Date(`${z.day}T12:00:00`).toLocaleDateString([], { weekday: 'long', month: 'short', day: 'numeric' });
  const playable = s?.puzzle && s.puzzle.day === z.day && !s.puzzle.solved;
  card.innerHTML = `<div class="puzzle-card-head"><span class="puzzle-card-title">Kindling #${z.number}</span><span class="small muted">${escapeHtml(date)}</span></div>
    ${puzzleRowsHtml(z.results, 10)}
    ${playable ? '<button type="button" class="btn puzzle-play">Play today’s puzzle</button>' : ''}`;
  fillPuzzleAvatars(card);
  card.querySelector('.puzzle-play')?.addEventListener('click', () => openPuzzle(s.id));
  return card;
}

/** The line in a hearth's "today" box. */
function puzzleTodayHtml(s) {
  const z = s.puzzle;
  if (!z?.on) return '';
  const status = z.solved ? `Solved in ${puzzleTapsText(z.solved.taps)}` : 'Daily puzzle, not solved yet';
  const streak = z.streak > 1 ? `<span class="puzzle-streak">${PUZZLE_FLAME}${z.streak}</span>` : '';
  return `<button type="button" class="today-puzzle${z.solved ? ' done' : ''}"><span class="today-puzzle-text"><span class="today-puzzle-name">Kindling #${z.number}</span><span class="small muted">${status}</span></span>${streak}</button>`;
}

/** Solved here or on another device: every hearth's copy shows it. */
function notePuzzleSolved(day, taps, seconds, streak) {
  for (const s of state.servers.values()) {
    if (s.puzzle?.day !== day) continue;
    s.puzzle.solved = { taps, seconds };
    s.puzzle.streak = streak;
  }
  const s = state.servers.get(state.serverId);
  if (s && !state.inDms) renderToday(s);
  // A post with a Play button loses it.
  for (const m of state.messages) if (m.puzzle?.day === day) refreshLine(m.id);
}
function onPuzzleSolved(ev) {
  notePuzzleSolved(ev.day, ev.taps, ev.seconds, ev.streak);
}
