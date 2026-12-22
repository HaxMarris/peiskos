/* MADE GAMES: plays the games friends make in Peiskos (made-games.js). A made game is a format and
   the cards someone wrote for it; this page knows the formats, and the host's copy asks Peiskos
   for the cards. Other players only see a card when it comes up, and its answer at the reveal.

   Quiz and Who said it: pick the right answer; faster scores more.
   Would you rather: pick a side; the bigger side scores.
   Hot takes: say how much you agree, 0 to 10; closest to the fire's average scores. */
'use strict';

const FORMATS = {
  quiz: { name: 'Quiz', seconds: 20, min: 1, how: 'A question comes up with its answers. Pick the right one: faster right answers score more.' },
  whosaid: { name: 'Who said it', seconds: 20, min: 1, how: 'Something someone said comes up. Pick who said it: faster right answers score more.' },
  wyr: { name: 'Would you rather', seconds: 15, min: 2, how: 'Pick one of two choices. Everyone on the side most people picked scores 5.' },
  hottake: { name: 'Hot takes', seconds: 25, min: 2, how: 'Say how much you agree, from 0 to 10. The closer you are to the fire\'s average, the more you score.' },
  board: { name: 'Board game', seconds: 0, min: 1, how: 'Move with the arrow keys, W A S D or the arrows under the board.' },
  code: { name: 'Code game', seconds: 0, min: 1, how: '' }, // runs its own lobby (code.js)
};
const REVEAL_SECONDS = 8;

let view = { phase: 'loading', scores: [] };
const chosen = { count: 10 };
const panel = $('panel');

const toHost = (d) => (Peiskos.isHost ? hostMsg(Peiskos.me.id, d) : Peiskos.send(Peiskos.hostId, d));
const isMe = (id) => id === Peiskos.me.id;
const who = (id) => (isMe(id) ? 'You' : nameOf(id));

function render() { redraw(panel, `${view.phase}:${view.index ?? ''}`, draw); }

function draw() {
  const v = view;
  if (v.phase === 'loading') return panel.append(el('p', 'muted', 'Getting the game ready…'));
  if (v.phase === 'broken') {
    const box = el('div', 'error-box');
    box.append(el('p', '', v.error));
    panel.append(box, btn('End', 'btn', () => Peiskos.leave()));
    return;
  }
  if (v.phase === 'lobby') return drawLobby();
  if (v.phase === 'play') return drawBoardRound(v);
  if (v.phase === 'code') return mountCode(v);
  if (v.phase === 'over') {
    panel.append(el('h1', '', 'Final scores'));
    if (v.kind === 'board') panel.append(el('p', 'note', v.winner != null ? `${isMe(v.winner) ? 'You win' : `${nameOf(v.winner)} wins`}.` : 'Time\'s up. Nobody won outright.'));
    panel.append(scoreList(v.scores, true));
    if (Peiskos.isHost) panel.append(btn('Back to the lobby', 'btn', hostLobby));
    else panel.append(el('p', 'muted small', `${nameOf(Peiskos.hostId)} can start another round.`));
    return;
  }
  panel.append(...clockRow(`${v.title} · card ${v.index + 1} of ${v.count}`));
  const ask = el('h2', v.kind === 'whosaid' ? 'quote' : '', v.kind === 'wyr' ? 'Would you rather…' : v.prompt);
  ask.id = 'ask';
  panel.append(ask);
  if (v.kind === 'hottake') drawScale(v); else drawChoices(v);
  if (v.phase === 'ask') panel.append(el('p', 'note muted small', `${v.answered} of ${v.players} have answered.`));
  else panel.append(el('p', 'note', gainLine(v)), scoreList(v.scores));
}

function drawChoices(v) {
  const box = el('div', `answers${v.kind === 'wyr' ? ' two' : ''}`);
  v.options.forEach((text, i) => {
    const b = el('button', 'answer', text);
    b.type = 'button';
    if (v.phase === 'ask') {
      b.disabled = v.mine !== null;
      if (v.mine === i) b.classList.add('picked');
      b.onclick = () => toHost({ type: 'pick', index: v.index, value: i });
    } else {
      b.disabled = true;
      const by = v.picks.filter(([, p]) => p === i).map(([id]) => id);
      if (v.right !== null) b.classList.add(i === v.right ? 'right' : by.some(isMe) ? 'wrong' : 'x');
      else if (by.some(isMe)) b.classList.add('picked');
      if (v.kind === 'wyr') b.append(el('span', 'n', `${by.length} ${by.length === 1 ? 'pick' : 'picks'}`));
      if (by.length) b.append(el('span', 'who', by.map(who).join(', ')));
    }
    box.append(b);
  });
  panel.append(box);
}

function drawScale(v) {
  if (v.phase === 'ask') {
    if (v.mine !== null) return panel.append(el('p', 'scale-val', String(v.mine)), el('p', 'muted small', 'Sent. Waiting for the others.'));
    const val = el('p', 'scale-val', '5');
    const row = el('div', 'scale');
    const range = el('input');
    Object.assign(range, { type: 'range', min: 0, max: 10, step: 1, value: 5, id: 'agree' });
    range.setAttribute('aria-label', 'How much you agree, 0 to 10');
    range.oninput = () => { val.textContent = range.value; };
    row.append(el('span', '', 'Disagree'), range, el('span', '', 'Agree'));
    panel.append(val, row, btn('Send', 'btn', () => toHost({ type: 'pick', index: v.index, value: Number(range.value) })));
    return;
  }
  // The reveal: everyone's dot on the line, with the average marked.
  const line = el('div', 'line');
  line.setAttribute('aria-hidden', 'true');
  const at = (x) => `${(x / 10) * 100}%`;
  if (v.avg !== null) {
    const a = el('span', 'dot avg', `Average ${v.avg.toFixed(1)}`);
    a.style.left = at(v.avg);
    line.append(a);
  }
  for (const [id, p] of v.picks) {
    const d = el('span', `dot${isMe(id) ? ' me' : ''}`, `${who(id)} ${p}`);
    d.style.left = at(p);
    line.append(d);
  }
  panel.append(line);
  panel.append(el('p', 'sr-only', v.picks.map(([id, p]) => `${who(id)} ${p}`).join(', ')));
}

function gainLine(v) {
  const mine = v.gains.find(([id]) => isMe(id))?.[1] ?? 0;
  const picked = v.picks.some(([id]) => isMe(id));
  if (!picked) return 'You didn\'t answer in time.';
  if (v.kind === 'quiz' || v.kind === 'whosaid') return mine ? `Right. +${mine}` : `Not this time. It was ${v.options[v.right]}.`;
  if (v.kind === 'wyr') return mine ? `You were with most of the fire. +${mine}` : 'You were on the smaller side.';
  return mine ? `Close to the average. +${mine}` : 'Far from the average this time.';
}

function drawLobby() {
  const v = view;
  const f = FORMATS[v.kind];
  panel.append(el('h1', '', v.title), el('p', 'kind', `${f.name}${v.kind === 'board' ? '' : ` · ${v.cardCount} cards`} · made by ${v.author}`), playerChips());
  if (v.rules) {
    const ul = el('ul', 'rules');
    for (const line of v.rules) ul.append(el('li', '', line));
    panel.append(ul);
  }
  panel.append(el('p', 'how muted', f.how));
  const few = Peiskos.players.length < f.min;
  if (Peiskos.isHost && v.kind !== 'board') {
    const opts = el('div', 'opts');
    const counts = [5, 10, 20].filter((n) => n < v.cardCount).map((n) => [n, String(n)]).concat([[v.cardCount, `All ${v.cardCount}`]]);
    if (!counts.some(([n]) => n === chosen.count)) chosen.count = Math.min(10, v.cardCount);
    opts.append(...choice('optCount', 'Cards', counts, chosen.count, (n) => { chosen.count = n; }));
    panel.append(opts);
  }
  if (Peiskos.isHost) {
    if (few) panel.append(el('p', 'note muted', `${f.name} needs ${f.min} players. Waiting for someone to join.`));
  } else {
    panel.append(el('p', 'note muted', `Waiting for ${nameOf(Peiskos.hostId)} to start.`));
  }
  const row = el('div', 'row');
  if (Peiskos.isHost) {
    const start = btn('Start', 'btn', hostStart);
    start.disabled = few;
    row.append(start);
  }
  row.append(btn(Peiskos.isHost ? 'End' : 'Leave', 'link', () => Peiskos.leave()));
  panel.append(row);
}

// ---------- what the host says

function onView(d) {
  if (d.type !== 'state') return;
  const before = view;
  const v = view = d.view;
  setClock(v.left, v.total);
  document.title = v.title || 'Made game';
  if (v.phase === 'play' && before.phase === 'play') return paintBoard(v); // the board moves; the page stays
  if (v.phase === 'code' && codeFrame) return; // the game's own page runs from here
  const fresh = before.phase !== v.phase || before.index !== v.index;
  if (v.phase === 'ask' && fresh) say(`Card ${v.index + 1}. ${v.kind === 'wyr' ? `Would you rather ${v.options.join(', or ')}` : v.prompt}`);
  else if (v.phase === 'reveal' && fresh) say(gainLine(v));
  render();
}

// ---------- the host's game

let G = null;
let GAME = null; // { title, kind, cards, author } as Peiskos's server gave it
let tick = 0;
let deck = [];

const setEnds = (seconds) => { G.total = seconds * 1000; G.endsAt = Date.now() + G.total; };
const base = () => ({
  title: GAME?.title ?? '', kind: GAME?.kind ?? 'quiz', cardCount: GAME?.cards.length ?? 0, author: GAME?.author ?? '',
  rules: GAME?.kind === 'board' ? boardRulesText(GAME.cards) : null,
});

function hostLobby() {
  clearInterval(tick);
  G = { phase: GAME ? (GAME.kind === 'code' ? 'code' : 'lobby') : G?.phase === 'broken' ? 'broken' : 'loading', error: G?.error, scores: new Map(Peiskos.players.map((p) => [p.id, G?.scores.get(p.id) ?? 0])) };
  Peiskos.busy(false);
  broadcast();
}

function viewFor(id) {
  const v = { phase: G.phase, scores: [...G.scores], ...base() };
  if (G.phase === 'broken') v.error = G.error;
  if (G.phase === 'play') return Object.assign(v, boardView(), { left: Math.max(0, G.endsAt - Date.now()), total: G.total });
  if (G.phase === 'over' && GAME?.kind === 'board') v.winner = G.winner;
  if (G.phase !== 'ask' && G.phase !== 'reveal') return v;
  Object.assign(v, { index: G.index, count: G.count, prompt: G.prompt, options: G.options, left: Math.max(0, G.endsAt - Date.now()), total: G.total });
  if (G.phase === 'ask') Object.assign(v, { answered: G.picks.size, players: Peiskos.players.length, mine: G.picks.has(id) ? G.picks.get(id) : null });
  else Object.assign(v, { picks: [...G.picks], gains: [...G.gains], right: G.right, avg: G.avg });
  return v;
}

function hostStart() {
  if (G.phase !== 'lobby' || Peiskos.players.length < FORMATS[GAME.kind].min) return;
  if (GAME.kind === 'board') return boardStart();
  G.scores = new Map(Peiskos.players.map((p) => [p.id, 0]));
  G.count = Math.min(chosen.count, GAME.cards.length);
  G.index = -1;
  deck = shuffle(GAME.cards.map((_, i) => i));
  Peiskos.busy(true);
  clearInterval(tick);
  tick = setInterval(hostTick, 250);
  nextCard();
}

/** Who said it: the right name and up to three others from the game's own quotes. */
function namesFor(card) {
  const others = [...new Map(GAME.cards.map((c) => [plain(c.who), c.who])).entries()].filter(([k]) => k !== plain(card.who)).map(([, n]) => n);
  return shuffle([card.who, ...shuffle(others).slice(0, 3)]);
}

function nextCard() {
  G.index++;
  if (G.index >= G.count) {
    clearInterval(tick);
    G.phase = 'over';
    Peiskos.busy(false);
    Peiskos.result([...G.scores].map(([id, score]) => ({ id, score })));
    return broadcast();
  }
  const card = GAME.cards[deck[G.index]];
  const kind = GAME.kind;
  G.right = null;
  G.avg = null;
  if (kind === 'quiz') {
    G.prompt = card.q;
    G.options = shuffle([card.right, ...card.wrong]);
    G.right = G.options.indexOf(card.right);
  } else if (kind === 'whosaid') {
    G.prompt = card.quote;
    G.options = namesFor(card);
    G.right = G.options.indexOf(card.who);
  } else if (kind === 'wyr') {
    G.prompt = '';
    G.options = [card.a, card.b];
  } else {
    G.prompt = card.s;
    G.options = [];
  }
  G.picks = new Map();
  G.at = new Map(); // how much time was left when each pick came in
  G.phase = 'ask';
  setEnds(FORMATS[kind].seconds);
  broadcast();
}

function reveal() {
  const gains = new Map();
  const kind = GAME.kind;
  if (kind === 'quiz' || kind === 'whosaid') {
    for (const [id, p] of G.picks) if (p === G.right) gains.set(id, 5 + Math.ceil(5 * (G.at.get(id) ?? 0) / G.total));
  } else if (kind === 'wyr') {
    const n = [0, 1].map((i) => [...G.picks.values()].filter((p) => p === i).length);
    // A tie: both sides are the bigger side.
    for (const [id, p] of G.picks) if (n[p] >= n[1 - p] && G.picks.size > 1) gains.set(id, 5);
  } else if (G.picks.size) {
    G.avg = [...G.picks.values()].reduce((a, b) => a + b, 0) / G.picks.size;
    for (const [id, p] of G.picks) {
      const off = Math.abs(p - G.avg);
      const pts = off <= 0.5 ? 5 : off <= 1.5 ? 3 : off <= 2.5 ? 1 : 0;
      if (pts && G.picks.size > 1) gains.set(id, pts);
    }
  }
  for (const [id, pts] of gains) G.scores.set(id, (G.scores.get(id) ?? 0) + pts);
  G.gains = gains;
  G.phase = 'reveal';
  setEnds(REVEAL_SECONDS);
  broadcast();
}

function hostTick() {
  if (Date.now() < G.endsAt) return;
  if (G.phase === 'ask') reveal();
  else if (G.phase === 'reveal') nextCard();
}

function hostMsg(from, d) {
  if (!G) return;
  if (hello(from, d)) return;
  if (d.type === 'move') return boardMove(from, Number(d.d));
  if (d.type !== 'pick' || G.phase !== 'ask' || d.index !== G.index || G.picks.has(from)) return;
  const value = Number(d.value);
  const max = GAME.kind === 'hottake' ? 10 : G.options.length - 1;
  if (!Number.isInteger(value) || value < 0 || value > max) return;
  G.picks.set(from, value);
  G.at.set(from, Math.max(0, G.endsAt - Date.now()));
  if (Peiskos.players.every((p) => G.picks.has(p.id))) reveal(); else broadcast();
}

Peiskos.on('players', (players) => {
  if (!Peiskos.isHost) { if (view.phase === 'lobby') render(); return; }
  if (!G) return;
  for (const p of players) if (!G.scores.has(p.id)) G.scores.set(p.id, 0);
  boardPlayers(players);
  if (G.phase === 'ask' && G.picks.size && players.every((p) => G.picks.has(p.id))) return reveal();
  broadcast();
});

// Sending each player their view, late joiners, and picking the scores back up are the same in
// every party game (shared/party.js).
const { broadcast, hello } = partyHost({ state: () => G, viewFor, onView, hostMsg, hostLobby, render });

// The host's copy fetches the cards once (after partyHost has set up the lobby); everyone else waits.
Peiskos.on('init', () => {
  if (!Peiskos.isHost || GAME) return;
  if (!Peiskos.made) { G.phase = 'broken'; G.error = 'This game is newer than your Peiskos. Update it to play.'; return broadcast(); }
  Peiskos.api(`/api/made-games/${Peiskos.made}`).then(({ game }) => {
    if (!FORMATS[game.kind]) throw new Error('This game is newer than your Peiskos. Update it to play.');
    GAME = { title: game.title, kind: game.kind, cards: game.cards, author: game.mine ? Peiskos.me.name : game.author };
    if (G.phase === 'loading') G.phase = game.kind === 'code' ? 'code' : 'lobby';
    broadcast();
  }, (err) => {
    G.phase = 'broken';
    G.error = err.message || "The game couldn't be loaded.";
    broadcast();
  });
});
