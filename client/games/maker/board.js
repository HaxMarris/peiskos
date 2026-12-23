/* MADE GAMES, board games: a board painted in the game maker, and rules picked from menus.
   The host's copy moves everyone and runs the rules; players send it their key presses and get the
   board back. game.js runs the lobby and the end; this file is the round itself.

   Rules (the same list the server checks, server/src/made-games.ts):
   - touch: when a player touches a coin, lava, the flag, a monster, a key or the other player, they
     get a point (a coin goes), lose a point and go back to start, go back to start, win, or freeze.
   - every: every second, each monster (or coin, lava, key) wanders or chases the nearest player, or
     one more appears somewhere.
   - score: a player with n points wins, or freezes everyone else.
   Built in: walls block; a key is picked up; a door opens for someone holding a key, and uses it. */
'use strict';

const BOARD_PIECE_OF = { coin: 'c', lava: 'l', flag: 'g', monster: 'm', key: 'k' };
const STEP_MS = 90; // the fastest anyone moves: about 11 squares a second
const FREEZE_MS = 2000;
const DIRS = [[0, -1], [1, 0], [0, 1], [-1, 0]];

/** The rules in words, for the lobby. */
function boardRulesText(board) {
  const piece = { coin: 'a coin', lava: 'lava', flag: 'the flag', monster: 'a monster', key: 'a key', other: 'another player' };
  const touchDo = { point: 'gets a point', lose: 'loses a point and goes back to start', start: 'goes back to start', win: 'wins', freeze: 'is frozen for 2 seconds' };
  const things = { monster: 'monster', coin: 'coin', lava: 'lava', key: 'key' };
  const lines = board.rules.map((r) => {
    if (r.k === 'touch') return `Touch ${piece[r.a]}: ${touchDo[r.d]}${r.a === 'coin' && r.d === 'point' ? ', and the coin goes' : ''}.`;
    if (r.k === 'every') return r.d === 'spawn' ? `Every second, one more ${things[r.a]} appears.` : `Every second, each ${things[r.a]} ${r.d === 'chase' ? 'moves toward the nearest player' : 'moves one square'}.`;
    return r.d === 'win' ? `First to ${r.n} points wins.` : `Reach ${r.n} points to freeze everyone else for 2 seconds.`;
  });
  if (board.time) lines.push(`After ${board.time / 60} minute${board.time === 60 ? '' : 's'}, most points wins.`);
  if (board.tiles.some((row) => row.includes('d'))) lines.push('Doors open for whoever is holding a key.');
  return lines;
}

// ---------- the host's round

function boardStart() {
  const b = GAME.cards;
  G.board = b.tiles.map((row) => [...row]);
  const starts = [];
  G.board.forEach((row, y) => row.forEach((p, x) => { if (p === 's') { starts.push([x, y]); row[x] = '.'; } }));
  G.pl = new Map();
  Peiskos.players.forEach((p, i) => boardSeat(p.id, starts[i % starts.length]));
  G.starts = starts;
  G.scores = new Map(Peiskos.players.map((p) => [p.id, 0]));
  G.phase = 'play';
  G.winner = null;
  G.total = b.time * 1000;
  G.endsAt = b.time ? Date.now() + G.total : 0;
  G.ticks = 0;
  Peiskos.busy(true);
  clearInterval(tick);
  tick = setInterval(boardTick, 250);
  broadcast();
}

function boardSeat(id, [x, y]) {
  G.pl.set(id, { x, y, sx: x, sy: y, keys: 0, frozen: 0, last: 0, color: G.pl.size % BOARD_COLORS.length });
}

function boardEnd(winner) {
  clearInterval(tick);
  G.phase = 'over';
  G.winner = winner ?? null;
  Peiskos.busy(false);
  // The winner by a rule is on top even when someone else had more points.
  const scores = [...G.scores].map(([id, score]) => ({ id, score: id === winner ? score + 1000 : score }));
  Peiskos.result(scores);
  broadcast();
}

const free = (x, y) => G.board[y]?.[x] === '.' && ![...G.pl.values()].some((p) => p.x === x && p.y === y);
const addPoints = (id, n) => G.scores.set(id, Math.max(0, (G.scores.get(id) ?? 0) + n));
const toStart = (p) => { p.x = p.sx; p.y = p.sy; };

function boardAct(id, p, d, at) {
  if (d === 'point') {
    addPoints(id, 1);
    if (at && G.board[at[1]][at[0]] === 'c') G.board[at[1]][at[0]] = '.';
  } else if (d === 'lose') { addPoints(id, -1); toStart(p); }
  else if (d === 'start') toStart(p);
  else if (d === 'win') return boardEnd(id);
  else if (d === 'freeze') p.frozen = Date.now() + FREEZE_MS;
  boardScoreRules(id);
}

function boardScoreRules(id) {
  for (const r of GAME.cards.rules) {
    if (G.phase !== 'play' || r.k !== 'score' || (G.scores.get(id) ?? 0) < r.n) continue;
    if (r.d === 'win') return boardEnd(id);
    for (const [other, q] of G.pl) if (other !== id) q.frozen = Date.now() + FREEZE_MS;
  }
}

/** What happens to a player on the square they're on (they just moved there, or something moved onto them). */
function boardTouch(id, p) {
  const here = G.board[p.y][p.x];
  const at = [p.x, p.y];
  const kind = Object.keys(BOARD_PIECE_OF).find((k) => BOARD_PIECE_OF[k] === here);
  if (here === 'k') { p.keys++; G.board[p.y][p.x] = '.'; }
  for (const r of GAME.cards.rules) {
    if (G.phase !== 'play' || r.k !== 'touch') continue;
    if (kind && r.a === kind) boardAct(id, p, r.d, at);
    else if (r.a === 'other' && [...G.pl].some(([o, q]) => o !== id && q.x === at[0] && q.y === at[1])) boardAct(id, p, r.d);
  }
}

function boardMove(from, dir) {
  const p = G.pl.get(from);
  const step = DIRS[dir];
  if (G.phase !== 'play' || !p || !step) return;
  const now = Date.now();
  if (p.frozen > now || now - p.last < STEP_MS) return;
  const x = p.x + step[0], y = p.y + step[1];
  const there = G.board[y]?.[x];
  if (there === undefined || there === '#') return;
  if (there === 'd') {
    if (!p.keys) return;
    p.keys--;
    G.board[y][x] = '.';
  }
  p.last = now;
  p.x = x;
  p.y = y;
  boardTouch(from, p);
  G.dirty = true;
}

function boardTick() {
  if (G.phase !== 'play') return;
  if (G.endsAt && Date.now() >= G.endsAt) {
    const best = Math.max(0, ...G.scores.values());
    const top = [...G.scores].filter(([, s]) => s === best);
    return boardEnd(top.length === 1 ? top[0][0] : null);
  }
  if (++G.ticks % 4 === 0) boardEverySecond();
  if (G.dirty) { G.dirty = false; broadcast(); }
}

function boardEverySecond() {
  for (const r of GAME.cards.rules) {
    if (r.k !== 'every' || G.phase !== 'play') continue;
    const piece = BOARD_PIECE_OF[r.a];
    if (r.d === 'spawn') {
      const empty = [];
      G.board.forEach((row, y) => row.forEach((_, x) => { if (free(x, y)) empty.push([x, y]); }));
      // A board doesn't fill up: at most a third of its open squares hold the piece.
      const count = G.board.flat().filter((q) => q === piece).length;
      if (empty.length && count < (empty.length + count) / 3) { const [x, y] = empty[Math.floor(Math.random() * empty.length)]; G.board[y][x] = piece; }
      continue;
    }
    const moving = [];
    G.board.forEach((row, y) => row.forEach((q, x) => { if (q === piece) moving.push([x, y]); }));
    for (const [x, y] of moving) {
      // Pieces only move into empty squares, or onto a player (who then touches them).
      let options = DIRS.filter(([dx, dy]) => G.board[y + dy]?.[x + dx] === '.');
      if (!options.length) continue;
      if (r.d === 'chase') {
        const near = [...G.pl.values()].sort((a, b) => Math.abs(a.x - x) + Math.abs(a.y - y) - Math.abs(b.x - x) - Math.abs(b.y - y))[0];
        if (near) {
          const far = ([dx, dy]) => Math.abs(x + dx - near.x) + Math.abs(y + dy - near.y);
          const best = Math.min(...options.map(far));
          options = options.filter((o) => far(o) === best);
        }
      }
      const [dx, dy] = options[Math.floor(Math.random() * options.length)];
      G.board[y][x] = '.';
      G.board[y + dy][x + dx] = piece;
    }
  }
  for (const [id, p] of G.pl) if (G.phase === 'play' && G.board[p.y][p.x] !== '.') boardTouch(id, p);
  G.dirty = true;
}

/** Someone joined mid-round: they start at a start square. Someone left: their piece goes. */
function boardPlayers(players) {
  if (G.phase !== 'play') return;
  for (const p of players) if (!G.pl.has(p.id)) { boardSeat(p.id, G.starts[G.pl.size % G.starts.length]); G.scores.set(p.id, G.scores.get(p.id) ?? 0); }
  for (const id of G.pl.keys()) if (!players.some((p) => p.id === id)) G.pl.delete(id);
}

const boardView = () => ({
  tiles: G.board.map((row) => row.join('')),
  pl: [...G.pl].map(([id, p]) => [id, p.x, p.y, p.color, p.frozen > Date.now() ? 1 : 0, p.keys]),
  winner: G.winner,
  timed: !!G.total,
});

// ---------- everyone's screen

let boardCanvas = null;

function drawBoardRound(v) {
  panel.append(boardHead(v));
  if (v.timed) {
    const bar = el('div', 'bar');
    const fill = el('span');
    fill.id = 'fill';
    bar.append(fill);
    panel.append(bar);
  }
  boardCanvas = el('canvas', 'board');
  boardCanvas.width = BOARD_W * 48;
  boardCanvas.height = BOARD_H * 48;
  boardCanvas.tabIndex = 0;
  boardCanvas.setAttribute('role', 'img');
  boardCanvas.setAttribute('aria-label', 'The board. Move with the arrow keys or W A S D.');
  panel.append(boardCanvas);
  const pad = el('div', 'pad');
  pad.setAttribute('aria-label', 'Move');
  [['', -1], ['▲', 0], ['', -1], ['◀', 3], ['▼', 2], ['▶', 1]].forEach(([label, dir]) => {
    if (dir < 0) return pad.append(el('span'));
    const b = btn(label, 'pad-btn');
    b.setAttribute('aria-label', ['Up', 'Right', 'Down', 'Left'][dir]);
    b.addEventListener('pointerdown', (e) => { e.preventDefault(); toHost({ type: 'move', d: dir }); });
    b.onclick = (e) => { if (e.detail === 0) toHost({ type: 'move', d: dir }); }; // a keyboard press
    pad.append(b);
  });
  panel.append(pad);
  paintBoard(v);
  boardCanvas.focus({ preventScroll: true });
}

function boardHead(v) {
  const head = el('div', 'board-head');
  head.id = 'board-head';
  fillBoardHead(head, v);
  return head;
}
function fillBoardHead(head, v) {
  head.replaceChildren();
  const pts = new Map(v.scores);
  for (const [id, , , color, frozen, keys] of v.pl) {
    const chip = el('span', `who${isMe(id) ? ' me' : ''}`);
    chip.style.setProperty('--c', BOARD_COLORS[color]);
    chip.append(el('i'), el('span', '', `${isMe(id) ? 'You' : nameOf(id)} ${pts.get(id) ?? 0}${keys ? ` · ${keys} key${keys > 1 ? 's' : ''}` : ''}${frozen ? ' · frozen' : ''}`));
    head.append(chip);
  }
  if (v.timed) {
    const secs = el('span', 'secs');
    secs.id = 'secs';
    secs.setAttribute('aria-hidden', 'true');
    head.append(secs);
  }
}

function paintBoard(v) {
  const c = boardCanvas?.getContext('2d');
  if (!c) return;
  const s = 48;
  drawBoardGround(c, s);
  v.tiles.forEach((row, y) => [...row].forEach((p, x) => { if (p !== '.') drawBoardPiece(c, p, x, y, s); }));
  for (const [id, x, y, color, frozen] of v.pl) drawBoardPlayer(c, x, y, s, BOARD_COLORS[color], nameOf(id).slice(0, 1).toUpperCase(), { frozen: !!frozen, me: isMe(id) });
  const head = $('board-head');
  if (head) fillBoardHead(head, v);
  paintClock();
}

// Arrow keys and W A S D move you; held keys repeat at the host's pace.
const BOARD_KEYS = { ArrowUp: 0, ArrowRight: 1, ArrowDown: 2, ArrowLeft: 3, w: 0, d: 1, s: 2, a: 3, W: 0, D: 1, S: 2, A: 3 };
document.addEventListener('keydown', (e) => {
  if (view.kind !== 'board' || view.phase !== 'play' || !(e.key in BOARD_KEYS)) return;
  e.preventDefault();
  toHost({ type: 'move', d: BOARD_KEYS[e.key] });
});
