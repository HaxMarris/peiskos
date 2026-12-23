/* MADE GAMES, code games: a page a friend wrote, run sealed off inside this one.
   Its page comes from Peiskos's server with a sandbox policy: it's its own opaque origin, with no
   network, no storage of Peiskos's and no way to act as anyone. This page is its only way out: it
   passes the game's messages to the other players and back, at a limited rate, and stops the game
   if it tries to load another page in its place. */
'use strict';

const CODE_RATE = 30; // messages a second a code game may send
let codeFrame = null;
let codeLoads = 0;
let codeBudget = CODE_RATE;
setInterval(() => { codeBudget = CODE_RATE; }, 1000);

const toCode = (m) => { codeFrame?.contentWindow?.postMessage(m, '*'); };
const codePlayers = () => Peiskos.players.map((p) => ({ id: p.id, name: p.name }));

function stopCode(text) {
  codeFrame?.remove();
  codeFrame = null;
  document.body.classList.remove('coding');
  view = { phase: 'broken', error: text, scores: [] };
  render();
}

async function mountCode(v) {
  if (codeFrame) return;
  panel.replaceChildren(el('p', 'muted', 'Getting the game ready…'));
  let path;
  try {
    ({ path } = await Peiskos.api(`/api/made-games/${Peiskos.made}/ticket`));
  } catch (err) {
    return stopCode(err.message || "The game couldn't be loaded.");
  }
  if (codeFrame) return;
  const frame = el('iframe', 'code-frame');
  frame.title = v.title || 'Code game';
  frame.setAttribute('sandbox', 'allow-scripts');
  frame.setAttribute('allow', '');
  frame.referrerPolicy = 'no-referrer';
  // Loading a second page in its place means the game navigated away: it could show anything there.
  frame.addEventListener('load', () => { if (++codeLoads > 1) stopCode('This game tried to open another page, so it was stopped.'); });
  frame.src = (Peiskos.base || '') + path;
  codeFrame = frame;
  const badge = el('div', 'code-badge', `${v.title} · made with code by ${v.author}`);
  document.body.append(frame, badge);
  document.body.classList.add('coding');
}

window.addEventListener('message', (e) => {
  if (!codeFrame || e.source !== codeFrame.contentWindow) return;
  const m = e.data;
  if (!m || typeof m !== 'object') return;
  if (m.kind === 'ready') return toCode({ kind: 'init', me: Peiskos.me, hostId: Peiskos.hostId, players: codePlayers() });
  if (m.kind === 'leave') return Peiskos.leave();
  if (m.kind === 'result') return Peiskos.result(Array.isArray(m.scores) ? m.scores : []);
  if (m.kind !== 'send' || codeBudget <= 0) return;
  codeBudget--;
  let data;
  try { data = JSON.parse(JSON.stringify(m.data ?? null)); } catch (err) { return; } // only plain data passes
  const to = Peiskos.isHost ? (m.to === 'all' ? 'all' : Number(m.to)) : Peiskos.hostId;
  if (to === 'all' || Number.isInteger(to)) Peiskos.send(to, { type: 'code', d: data });
});

Peiskos.on('msg', (from, d) => { if (d.type === 'code') toCode({ kind: 'msg', from, data: d.d }); });
Peiskos.on('players', () => toCode({ kind: 'players', hostId: Peiskos.hostId, players: codePlayers() }));
