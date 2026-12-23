// Made board games (made-games.js, games/maker/board.js): the board's pieces and how each is drawn.
// The game maker's editor and the game page at the fire both draw from here, so a board looks the
// same while it's made and while it's played. Plain functions on a 2D canvas, no state.

const BOARD_W = 12;
const BOARD_H = 9;
/** Each piece's letter on the board (as kept by the server) and its name in the editor. */
const BOARD_PIECES = {
  '#': { key: 'wall', name: 'Wall' },
  c: { key: 'coin', name: 'Coin' },
  l: { key: 'lava', name: 'Lava' },
  g: { key: 'flag', name: 'Flag' },
  m: { key: 'monster', name: 'Monster' },
  k: { key: 'key', name: 'Key' },
  d: { key: 'door', name: 'Door' },
  s: { key: 'start', name: 'Start' },
};
const BOARD_COLORS = ['#d9661f', '#2f7fb8', '#6a9f3a', '#b8352b', '#8a5fb8', '#d6a21e', '#2a9d8f', '#c2577f'];

/** One square's piece, drawn at square (x, y) of a board whose squares are `s` pixels. */
function drawBoardPiece(c, piece, x, y, s) {
  c.save();
  c.translate(x * s, y * s);
  c.scale(s / 60, s / 60);
  const ellipse = (cx, cy, rx, ry) => { c.beginPath(); c.ellipse(cx, cy, rx, ry, 0, 0, 7); c.fill(); };
  if (piece === '#') {
    c.fillStyle = '#6d5a4b'; c.fillRect(0, 0, 60, 60);
    c.fillStyle = '#857060'; c.fillRect(3, 3, 26, 24); c.fillRect(32, 3, 25, 24); c.fillRect(3, 31, 12, 26); c.fillRect(18, 31, 26, 26); c.fillRect(47, 31, 10, 26);
    c.fillStyle = '#9d8676'; c.fillRect(3, 3, 26, 4); c.fillRect(32, 3, 25, 4); c.fillRect(18, 31, 26, 4);
  } else if (piece === 'l') {
    const g = c.createLinearGradient(0, 0, 0, 60); g.addColorStop(0, '#ff8a2b'); g.addColorStop(1, '#c3261b');
    c.fillStyle = g; c.fillRect(0, 0, 60, 60);
    c.fillStyle = '#ffd166'; ellipse(18, 20, 7, 4); ellipse(42, 40, 8, 4);
  } else if (piece === 'c') {
    c.fillStyle = 'rgba(0,0,0,.25)'; ellipse(30, 50, 13, 4);
    c.fillStyle = '#e0962f'; c.beginPath(); c.arc(30, 29, 16, 0, 7); c.fill();
    c.fillStyle = '#f7c95c'; c.beginPath(); c.arc(28, 27, 12, 0, 7); c.fill();
    c.fillStyle = '#e0962f'; c.fillRect(25, 19, 5, 16);
  } else if (piece === 'g') {
    c.fillStyle = 'rgba(0,0,0,.25)'; ellipse(19, 52, 10, 3);
    c.fillStyle = '#d9cbb8'; c.fillRect(17, 10, 4, 42);
    c.fillStyle = '#b8352b'; c.beginPath(); c.moveTo(21, 11); c.quadraticCurveTo(36, 7, 46, 16); c.quadraticCurveTo(36, 24, 21, 27); c.fill();
  } else if (piece === 'm') {
    c.fillStyle = 'rgba(0,0,0,.3)'; ellipse(30, 52, 16, 4);
    c.fillStyle = '#3f8f86'; c.beginPath(); c.moveTo(12, 50); c.lineTo(12, 30); c.bezierCurveTo(12, 8, 48, 8, 48, 30); c.lineTo(48, 50);
    for (const [px, py] of [[42, 45], [36, 50], [30, 45], [24, 50], [18, 45]]) c.lineTo(px, py);
    c.closePath(); c.fill();
    c.fillStyle = '#6cc0b4'; c.beginPath(); c.ellipse(24, 20, 6, 4, -0.5, 0, 7); c.fill();
    c.fillStyle = '#fff'; c.beginPath(); c.arc(23, 29, 5, 0, 7); c.arc(37, 29, 5, 0, 7); c.fill();
    c.fillStyle = '#14110f'; c.beginPath(); c.arc(24, 30, 2.4, 0, 7); c.arc(38, 30, 2.4, 0, 7); c.fill();
  } else if (piece === 'k') {
    c.fillStyle = 'rgba(0,0,0,.25)'; ellipse(30, 50, 14, 3.5);
    c.strokeStyle = '#e0b43a'; c.lineWidth = 6; c.beginPath(); c.arc(21, 28, 8, 0, 7); c.stroke();
    c.fillStyle = '#e0b43a'; c.fillRect(28, 25, 20, 6); c.fillRect(40, 31, 5, 8); c.fillRect(33, 31, 4, 6);
  } else if (piece === 'd') {
    c.fillStyle = '#5a3d29'; c.fillRect(6, 0, 48, 60);
    c.fillStyle = '#7a5538'; c.fillRect(10, 4, 18, 52); c.fillRect(32, 4, 18, 52);
    c.fillStyle = '#e0b43a'; c.beginPath(); c.arc(30, 32, 4, 0, 7); c.fill();
    c.fillStyle = '#14110f'; c.fillRect(29, 34, 2, 6);
  } else if (piece === 's') {
    c.strokeStyle = 'rgba(255,220,180,.55)'; c.lineWidth = 3; c.setLineDash([6, 5]);
    c.beginPath(); c.arc(30, 30, 18, 0, 7); c.stroke(); c.setLineDash([]);
    c.fillStyle = 'rgba(255,220,180,.55)'; c.font = '700 18px sans-serif'; c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillText('S', 30, 31);
  }
  c.restore();
}

/** The empty board, checkered. */
function drawBoardGround(c, s) {
  for (let y = 0; y < BOARD_H; y++) for (let x = 0; x < BOARD_W; x++) {
    c.fillStyle = (x + y) % 2 ? '#3a2c22' : '#33271e';
    c.fillRect(x * s, y * s, s, s);
  }
}

/** A player: a round face in their colour, with their initial; frozen players are frosted. */
function drawBoardPlayer(c, x, y, s, color, letter, { frozen = false, me = false } = {}) {
  c.save();
  c.translate(x * s, y * s);
  c.scale(s / 60, s / 60);
  c.fillStyle = 'rgba(0,0,0,.3)'; c.beginPath(); c.ellipse(30, 52, 15, 4, 0, 0, 7); c.fill();
  if (me) { c.strokeStyle = '#ffe2c4'; c.lineWidth = 4; c.beginPath(); c.arc(30, 30, 22, 0, 7); c.stroke(); }
  c.fillStyle = color; c.beginPath(); c.arc(30, 30, 18, 0, 7); c.fill();
  c.fillStyle = 'rgba(255,255,255,.25)'; c.beginPath(); c.arc(25, 24, 8, 0, 7); c.fill();
  c.fillStyle = '#fff'; c.font = '800 20px sans-serif'; c.textAlign = 'center'; c.textBaseline = 'middle';
  c.fillText(letter, 30, 31);
  if (frozen) { c.fillStyle = 'rgba(170,220,255,.55)'; c.beginPath(); c.arc(30, 30, 20, 0, 7); c.fill(); }
  c.restore();
}
