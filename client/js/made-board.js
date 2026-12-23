// The game maker's board editor (made-games.js): paint pieces on a 12 by 9 board, pick rules from
// menus, set a time limit. The game page at the fire plays it (games/maker/board.js); the server
// checks it (server/src/made-games.ts), so the menus here hold only what both know.

const BOARD_RULE_MENUS = {
  touch: {
    a: [['coin', 'a coin'], ['lava', 'lava'], ['flag', 'the flag'], ['monster', 'a monster'], ['key', 'a key'], ['other', 'another player']],
    d: [['point', 'gets a point'], ['lose', 'loses a point, back to start'], ['start', 'goes back to start'], ['win', 'wins'], ['freeze', 'is frozen for 2 seconds']],
  },
  every: {
    d: [['wander', 'move each'], ['chase', 'move toward players each'], ['spawn', 'add one more']],
    a: [['monster', 'monster'], ['coin', 'coin'], ['lava', 'lava'], ['key', 'key']],
  },
  score: { d: [['win', 'win'], ['freeze', 'freeze everyone else']] },
};
const BOARD_TIME_CHOICES = [[0, 'No time limit'], [60, '1 minute'], [120, '2 minutes'], [180, '3 minutes'], [300, '5 minutes']];

/** A board to start from: a walled field of coins, lava and two monsters, with four starts. */
function exampleBoard() {
  return {
    tiles: ['############', '#s..c..c..s#', '#.##.ll.##.#', '#..c....c..#', '#c.##.g##.c#', '#..c....c..#', '#.##.ll.##.#', '#sm..c..m.s#', '############'],
    rules: [{ k: 'touch', a: 'coin', d: 'point' }, { k: 'touch', a: 'lava', d: 'start' }, { k: 'touch', a: 'monster', d: 'lose' },
      { k: 'every', d: 'wander', a: 'monster' }, { k: 'every', d: 'spawn', a: 'coin' }, { k: 'score', n: 8, d: 'win' }],
    time: 180,
  };
}

/** Puts the board editor in `box`; `.value()` is the board as the server takes it. */
function madeBoardEditor(box, board = exampleBoard()) {
  let grid = board.tiles.map((row) => [...row]);
  let rules = board.rules.map((r) => ({ ...r }));
  let time = board.time;
  let tool = '#';
  const undo = [];
  const cursor = { x: 0, y: 0, on: false };
  const S = 48;
  const tools = [...Object.keys(BOARD_PIECES), '.'];
  box.innerHTML = `
    <div class="mb-tools" role="group" aria-label="Pieces">${tools.map((t) => `
      <button type="button" class="mb-tool" data-t="${t}" aria-pressed="${t === tool}"><canvas width="56" height="56" aria-hidden="true"></canvas>${t === '.' ? 'Erase' : BOARD_PIECES[t].name}</button>`).join('')}</div>
    <canvas class="mb-board" id="mb-board" width="${BOARD_W * S}" height="${BOARD_H * S}" tabindex="0" role="application"
      aria-label="Board, 12 by 9. Click or drag to paint. With the keyboard, arrows move the cursor and Space paints." aria-describedby="mb-where"></canvas>
    <div class="mb-under"><span class="small muted" id="mb-where" aria-live="polite">Start squares are where players begin. Up to 8.</span>
      <span><button type="button" class="btn secondary" id="mb-undo">Undo</button> <button type="button" class="btn secondary" id="mb-clear">Clear</button> <button type="button" class="btn secondary" id="mb-example">Example board</button></span></div>
    <h3 class="mb-head">Rules</h3>
    <div id="mb-rules" class="mb-rules"></div>
    <div class="mb-adds"><button type="button" class="btn secondary" data-add="touch">When a player touches…</button><button type="button" class="btn secondary" data-add="every">Every second…</button><button type="button" class="btn secondary" data-add="score">When a player has points…</button></div>
    <label class="mb-time">Time limit<select id="mb-time">${BOARD_TIME_CHOICES.map(([v, t]) => `<option value="${v}"${v === time ? ' selected' : ''}>${t}</option>`).join('')}</select></label>`;
  const canvas = box.querySelector('#mb-board');
  const c = canvas.getContext('2d');
  box.querySelectorAll('.mb-tool').forEach((b) => {
    const tc = b.querySelector('canvas').getContext('2d');
    tc.fillStyle = '#33271e';
    tc.fillRect(0, 0, 56, 56);
    if (b.dataset.t !== '.') drawBoardPiece(tc, b.dataset.t, 0, 0, 56);
    else { tc.strokeStyle = '#e8695e'; tc.lineWidth = 5; tc.beginPath(); tc.moveTo(16, 16); tc.lineTo(40, 40); tc.moveTo(40, 16); tc.lineTo(16, 40); tc.stroke(); }
    b.onclick = () => {
      tool = b.dataset.t;
      box.querySelectorAll('.mb-tool').forEach((o) => o.setAttribute('aria-pressed', String(o === b)));
    };
  });
  const paintAll = () => {
    drawBoardGround(c, S);
    grid.forEach((row, y) => row.forEach((p, x) => { if (p !== '.') drawBoardPiece(c, p, x, y, S); }));
    if (cursor.on) { c.strokeStyle = '#ffe2c4'; c.lineWidth = 4; c.strokeRect(cursor.x * S + 2, cursor.y * S + 2, S - 4, S - 4); }
  };
  const save = () => { undo.push(grid.map((r) => r.slice())); if (undo.length > 50) undo.shift(); };
  const put = (x, y) => {
    if (x < 0 || y < 0 || x >= BOARD_W || y >= BOARD_H || grid[y][x] === tool) return;
    if (tool === 's' && grid.flat().filter((p) => p === 's').length >= 8) return say('A board can have up to 8 starts.');
    grid[y][x] = tool;
    paintAll();
  };
  const say = (text) => { box.querySelector('#mb-where').textContent = text; };
  const square = (e) => {
    const r = canvas.getBoundingClientRect();
    return [Math.floor(((e.clientX - r.left) / r.width) * BOARD_W), Math.floor(((e.clientY - r.top) / r.height) * BOARD_H)];
  };
  let down = false;
  canvas.addEventListener('pointerdown', (e) => { save(); down = true; canvas.setPointerCapture(e.pointerId); put(...square(e)); });
  canvas.addEventListener('pointermove', (e) => { if (down) put(...square(e)); });
  canvas.addEventListener('pointerup', () => { down = false; });
  canvas.addEventListener('focus', () => { cursor.on = true; paintAll(); });
  canvas.addEventListener('blur', () => { cursor.on = false; paintAll(); });
  canvas.addEventListener('keydown', (e) => {
    const step = { ArrowUp: [0, -1], ArrowDown: [0, 1], ArrowLeft: [-1, 0], ArrowRight: [1, 0] }[e.key];
    if (step) {
      e.preventDefault();
      cursor.x = Math.min(BOARD_W - 1, Math.max(0, cursor.x + step[0]));
      cursor.y = Math.min(BOARD_H - 1, Math.max(0, cursor.y + step[1]));
      const p = grid[cursor.y][cursor.x];
      say(`Row ${cursor.y + 1}, column ${cursor.x + 1}: ${p === '.' ? 'empty' : BOARD_PIECES[p].name}`);
      paintAll();
    } else if (e.key === ' ' || e.key === 'Enter') {
      e.preventDefault();
      save();
      put(cursor.x, cursor.y);
      say(`Row ${cursor.y + 1}, column ${cursor.x + 1}: ${tool === '.' ? 'empty' : BOARD_PIECES[tool].name}`);
    }
  });
  box.querySelector('#mb-undo').onclick = () => { if (undo.length) { grid = undo.pop(); paintAll(); } };
  box.querySelector('#mb-clear').onclick = () => { save(); grid = grid.map((row) => row.map(() => '.')); paintAll(); };
  box.querySelector('#mb-example').onclick = () => {
    save();
    const ex = exampleBoard();
    grid = ex.tiles.map((row) => [...row]);
    paintAll();
  };
  box.querySelector('#mb-time').onchange = (e) => { time = Number(e.target.value); };

  const rulesBox = box.querySelector('#mb-rules');
  const menu = (i, field, list, value, label) => `<select data-i="${i}" data-f="${field}" aria-label="${label}">${list.map(([v, t]) => `<option value="${v}"${v === value ? ' selected' : ''}>${t}</option>`).join('')}</select>`;
  const drawRules = () => {
    rulesBox.innerHTML = rules.map((r, i) => {
      const m = BOARD_RULE_MENUS[r.k];
      const n = i + 1;
      const body = r.k === 'touch' ? `When a player touches ${menu(i, 'a', m.a, r.a, `Rule ${n}: touches what`)} they ${menu(i, 'd', m.d, r.d, `Rule ${n}: then`)}`
        : r.k === 'every' ? `Every second, ${menu(i, 'd', m.d, r.d, `Rule ${n}: what happens`)} ${menu(i, 'a', m.a, r.a, `Rule ${n}: to which piece`)}`
          : `When a player has <input type="number" min="1" max="99" value="${r.n}" data-i="${i}" data-f="n" aria-label="Rule ${n}: points" /> points they ${menu(i, 'd', m.d, r.d, `Rule ${n}: then`)}`;
      return `<div class="mb-rule">${body}<button type="button" class="icon-btn" data-del="${i}" aria-label="Remove rule ${n}" title="Remove rule">×</button></div>`;
    }).join('') || '<p class="small muted">No rules yet. Without one, players just walk around.</p>';
  };
  rulesBox.addEventListener('change', (e) => {
    const t = e.target;
    const r = rules[Number(t.dataset.i)];
    if (r) r[t.dataset.f] = t.dataset.f === 'n' ? Math.min(99, Math.max(1, Math.round(Number(t.value)) || 1)) : t.value;
  });
  rulesBox.addEventListener('click', (e) => {
    const del = e.target.closest('[data-del]');
    if (!del) return;
    rules.splice(Number(del.dataset.del), 1);
    drawRules();
  });
  box.querySelectorAll('[data-add]').forEach((b) => (b.onclick = () => {
    if (rules.length >= 20) return toast('A game can have up to 20 rules.');
    const k = b.dataset.add;
    rules.push(k === 'touch' ? { k, a: 'lava', d: 'start' } : k === 'every' ? { k, d: 'wander', a: 'monster' } : { k, n: 5, d: 'win' });
    drawRules();
    rulesBox.lastElementChild?.querySelector('select, input')?.focus();
  }));
  paintAll();
  drawRules();
  return { value: () => ({ tiles: grid.map((row) => row.join('')), rules: rules.map((r) => ({ ...r })), time }) };
}
