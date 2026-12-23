// Seat reactions: an emoji floats up from your seat for everyone at the fire to see, and a poke
// makes the fire flare up. The server only passes them on (server/src/fire-reactions.ts).

// The same set the server allows, with names for screen readers.
const FIRE_REACTIONS = [
  ['🔥', 'fire'], ['😂', 'laughing'], ['❤️', 'love'], ['👏', 'clapping'],
  ['😮', 'surprised'], ['😢', 'sad'], ['👍', 'thumbs up'], ['🎉', 'party'],
];
const POKE_EVERY_MS = 8000;
const REACT_ICON = '<svg viewBox="0 0 24 24"><path d="M12 2a10 10 0 1 1 0 20 10 10 0 0 1 0-20Zm0 2a8 8 0 1 0 0 16 8 8 0 0 0 0-16Zm-3.5 4a1.5 1.5 0 1 1 0 3 1.5 1.5 0 0 1 0-3Zm7 0a1.5 1.5 0 1 1 0 3 1.5 1.5 0 0 1 0-3ZM7.2 13.5h9.6a5 5 0 0 1-9.6 0Z"/></svg>';
const POKE_ICON = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3.3 19.3 14.6 8l1.4 1.4L4.7 20.7l-1.4-1.4ZM15 3h2v3h-2V3Zm5.5 2.1 1.4 1.4-2.1 2.1-1.4-1.4 2.1-2.1ZM18 9h3v2h-3V9Z"/></svg>';
let pokeReadyAt = 0;

function openReactions(anchor) {
  if (!state.voice) return;
  closeVolume();
  const pop = document.createElement('div');
  pop.className = 'volume-pop react-pop';
  pop.id = 'volume-pop';
  pop.setAttribute('role', 'dialog');
  pop.setAttribute('aria-label', 'React from your seat');
  pop.innerHTML = '<div class="react-grid"></div><button type="button" class="react-poke"></button>';
  pop.onclick = (e) => e.stopPropagation();
  for (const [emoji, name] of FIRE_REACTIONS) {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'react-emoji';
    b.innerHTML = emojiImg(emoji);
    // Labelled here, not left to apps.js (which labels icon buttons a frame later): the first emoji
    // takes focus right away, so a screen reader would otherwise announce it with no name.
    b.title = `React with ${name}`;
    b.setAttribute('aria-label', b.title);
    b.onclick = () => sendReaction({ emoji });
    pop.querySelector('.react-grid').append(b);
  }
  const poke = pop.querySelector('.react-poke');
  poke.innerHTML = `${POKE_ICON}<span>Poke the fire</span>`;
  poke.onclick = () => {
    if (Date.now() < pokeReadyAt) return;
    pokeReadyAt = Date.now() + POKE_EVERY_MS;
    sendReaction({ poke: true });
    pokeWait(poke);
  };
  pokeWait(poke);
  // Arrow keys move around the grid; Escape goes back to the button that opened it.
  pop.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') return anchor.focus();
    const all = [...pop.querySelectorAll('button')];
    const at = all.indexOf(document.activeElement);
    const step = { ArrowRight: 1, ArrowLeft: -1, ArrowDown: 4, ArrowUp: -4 }[e.key];
    if (at < 0 || !step) return;
    e.preventDefault();
    all[Math.max(0, Math.min(all.length - 1, at + step))].focus();
  });
  document.body.append(pop);
  placePop(pop, anchor);
  pop.querySelector('.react-emoji').focus({ preventScroll: true });
}

/**
 * The poke button waits out its few seconds, then can be pressed again. It stays focusable while it
 * waits (aria-disabled, not disabled), so the keyboard isn't dropped out of the picker.
 */
function pokeWait(b) {
  const left = pokeReadyAt - Date.now();
  b.setAttribute('aria-disabled', left > 0);
  b.title = left > 0 ? 'The fire needs a moment' : 'Make the fire flare up for everyone';
  if (left > 0) setTimeout(() => b.isConnected && pokeWait(b), left);
}

function sendReaction(body) {
  if (state.ws?.readyState !== WebSocket.OPEN || !state.voice) return;
  state.ws.send(JSON.stringify({ type: 'fire_react', ...body }));
  haptic();
}

// Screen readers hear who reacted, but not every press of someone holding the button.
const reactSaid = new Map(); // user id -> when their last one was read out
function sayReaction(text, userId) {
  const t = Date.now();
  if (t - (reactSaid.get(userId) ?? 0) < 4000) return;
  reactSaid.set(userId, t);
  $('#fire-react-said').textContent = text;
}

function onFireReact(ev) {
  if (state.voice?.channelId !== ev.channelId) return;
  const name = FIRE_REACTIONS.find(([e]) => e === ev.emoji)?.[1];
  if (!name) return;
  sayReaction(`${ev.userId === state.me.id ? 'You' : nameOf(ev.userId)} reacted with ${name}`, ev.userId);
  const wrap = seats.get(ev.userId)?.el.querySelector('.seat-face-wrap');
  if (!wrap) return;
  // A few at once from one seat at most, so a held button doesn't pile them up.
  const floating = wrap.querySelectorAll('.seat-float');
  if (floating.length >= 5) floating[0].remove();
  const f = document.createElement('span');
  f.className = 'seat-float';
  f.setAttribute('aria-hidden', 'true');
  f.innerHTML = emojiImg(ev.emoji);
  f.style.setProperty('--drift', `${Math.round(Math.random() * 36 - 18)}px`);
  f.style.setProperty('--tilt', `${Math.round(Math.random() * 24 - 12)}deg`);
  wrap.append(f);
  setTimeout(() => f.remove(), 2400);
}

function onFirePoke(ev) {
  if (state.voice?.channelId !== ev.channelId) return;
  fireNote(ev.userId === state.me.id ? 'You poked the fire' : `${nameOf(ev.userId)} poked the fire`);
  const ring = $('#fire-ring');
  if (!ring) return;
  ring.classList.remove('poked');
  void ring.offsetWidth; // start the flare again
  ring.classList.add('poked');
  clearTimeout(onFirePoke.timer);
  onFirePoke.timer = setTimeout(() => ring.classList.remove('poked'), 1600);
  // A burst of embers out of the flames.
  ring.querySelector('.poke-burst')?.remove();
  const burst = document.createElement('div');
  burst.className = 'poke-burst';
  burst.setAttribute('aria-hidden', 'true');
  const n = lowPower() ? 8 : 18;
  burst.innerHTML = Array.from({ length: n }, (_, i) => {
    const a = -Math.PI / 2 + (i / (n - 1) - 0.5) * 2.2 + (Math.random() - 0.5) * 0.3;
    const far = 70 + Math.random() * 90;
    return `<span style="--dx:${Math.round(Math.cos(a) * far)}px;--dy:${Math.round(Math.sin(a) * far)}px;--d:${(0.7 + Math.random() * 0.6).toFixed(2)}s"></span>`;
  }).join('');
  ring.append(burst);
  setTimeout(() => burst.remove(), 1500);
}

$('#fire-react').innerHTML = REACT_ICON;
$('#fire-react').onclick = (e) => { e.stopPropagation(); openReactions(e.currentTarget); };
