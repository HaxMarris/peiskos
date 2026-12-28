// The fire on the ground: what's around and under it. The logs, the stone ring, the seats people sit on and the
// casino lounge's card table are painted pictures in client/art, made from the drawings in art/drawings.js;
// campfire.js says where they go.
// Part of Peiskos's client: plain scripts that index.html loads in order, sharing one global scope.
'use strict';

const FIRE_SEATS = new Set(['stump', 'shadow', 'rock', 'bench', 'cushion', 'blankets', 'hay', 'barrel', 'knit', 'beanbag', 'velvet', 'royal',
  'coral-table', 'coral-mushroom', 'coral-boulder', 'coral-lettuce', 'coral-porites', 'coral-finger']);

/** The black smoke and the glowing mouths of the vent under the sea, over its picture (200x220, foot at 100,190). */
const FIRE_VENT = (() => {
  let seed = 61;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  const f = (n) => n.toFixed(1);
  const plume = (x, y, n, big, rise, cls) => {
    let s = '';
    for (let i = 0; i < n; i++) s += `<circle class="vent-puff" cx="${f(x)}" cy="${f(y)}" r="${f(big * (.75 + rnd() * .5))}" style="--i:${i};--n:${n};--rise:${rise}px;--dx:${f((rnd() - .35) * big * 3)}px" fill="${['#26262c', '#33333b', '#3e3e46'][i % 3]}"/>`;
    return `<g class="vent-plume ${cls}">${s}</g>`;
  };
  const mouth = (x, y, rx) => `<ellipse class="vent-mouth" cx="${x}" cy="${y}" rx="${f(rx * 2.2)}" ry="${f(rx * 1.4)}" fill="url(#vent-heat)"/>`;
  const heat = '<defs><radialGradient id="vent-heat"><stop offset="0" stop-color="#ffc070" stop-opacity=".95"/><stop offset=".45" stop-color="#ff6a2a" stop-opacity=".4"/><stop offset="1" stop-color="#ff6a2a" stop-opacity="0"/></radialGradient></defs>';
  return { behind: heat + plume(52, 128, 5, 8, 90, 'small') + plume(108, 46, 9, 14, 150, 'big'), front: mouth(52, 128, 7.5) + mouth(108, 46, 13) };
})();

const fireGround = { key: '', ring: null, geo: null, logs: '' };

/** What burns in the fire: crossed logs (birch for the birch look), a pile of money at the card table, or a vent under the sea. */
function fireLogs(kind) {
  if (fireGround.logs === kind) return;
  fireGround.logs = kind;
  const t = kind === 'vent' ? 'translate(100 204) scale(1.25) translate(-100 -204)' : `translate(100 192) scale(${kind === 'money' ? 1.45 : 1.3}) translate(-100 -192)`;
  const logs = (name) => `<image href="${artUrl(`logs-${name}`)}" y="140" width="200" height="90"/>`;
  // In winter there's snow on the far ends of the logs.
  const snow = '<g class="fire-snow" fill="#fbfdff"><ellipse cx="138" cy="166" rx="11" ry="3.4" transform="rotate(-17.6 138 166)"/><ellipse cx="62" cy="166" rx="11" ry="3.4" transform="rotate(17.6 62 166)"/></g>';
  const back = kind === 'vent' ? `${FIRE_VENT.behind}<image href="${artUrl('vent')}" width="200" height="240"/>${FIRE_VENT.front}` : logs(kind) + (kind === 'money' ? '' : snow);
  $('#fire-ring .fire-logs').innerHTML = `<g transform="${t}">${back}</g>`;
  $('#fire-ring .fire-logs-front').innerHTML = kind === 'money' ? `<g transform="${t}">${logs('money-front')}</g>` : '';
}

/** The flame's color, orange or blue. Its picture is only fetched once there's a fire to look at. */
function fireFlame(look) {
  $('#fire-ring .fire-flame').setAttribute('href', artUrl(look === 'blue' ? 'flame-blue' : 'flame'));
}

/** The casino table, with cards and chips in front of each seat. */
function fireTable({ W, g, rx, ry, total, phone }) {
  const tx = rx * .8, ty = ry * .66, w = tx * 2 + 40, h = ty * 2 + Math.max(12, ry * .2) + 40;
  const s = Math.max(1, rx / 260);
  let cards = '';
  for (let i = 0; i < total; i++) {
    const a = seatAngle(i, total);
    cards += `<img src="${artUrl('cards')}" alt="" style="left:${(w / 2 + Math.cos(a) * tx * .72 + 8 * s).toFixed(1)}px;top:${(ty + 20 + Math.sin(a) * ty * .7 + 2 * s).toFixed(1)}px;width:${(60 * s).toFixed(1)}px">`;
  }
  return `<div class="fire-table" style="left:${(W / 2 - w / 2).toFixed(1)}px;top:${(g - ty - 20).toFixed(1)}px;width:${w.toFixed(1)}px;height:${h.toFixed(1)}px;background-image:url('${artUrl(phone ? 'table-tall' : 'table-wide')}')">${cards}</div>`;
}

/**
 * Lays out what's on the ground around the fire, for the ring campfire.js sized: the firelight on the ground
 * and the stone ring (or the card table in the casino lounge), with the backdrop's painting laid to match.
 * Only redrawn when the size, the backdrop or the number of seats changes.
 */
function fireGroundLayout(ring, geo) {
  const wrap = ring.parentElement;
  const key = [geo.W, geo.H, Math.round(geo.g), geo.total, geo.backdrop, geo.phone, wrap.clientWidth, wrap.clientHeight, festive()].join();
  fireGround.ring = ring;
  fireGround.geo = geo;
  if (key === fireGround.key && ring.querySelector('.fire-pool')) return;
  fireGround.key = key;
  backdropFit();
  ring.querySelectorAll('.fire-pool, .fire-pit, .fire-table, .fire-snowfield').forEach((e) => e.remove());
  const { g, rx, ry, fire, phone, backdrop } = geo;
  holidaySnowfield(ring, g, rx, ry, backdrop);
  ring.insertAdjacentHTML('beforeend', `<div class="fire-pool" style="top:${g}px;width:${rx * 2.7}px;height:${ry * 2.9}px"></div>`);
  if (backdrop === 'lounge') {
    ring.insertAdjacentHTML('beforeend', fireTable(geo));
  } else {
    // The pictures have room round the stones for their shadows: 240 wide for a ring 200 across.
    const pw = fire * (phone ? 0.6 : 0.5) * 1.2;
    const pit = (z) => `<img class="fire-pit ${z}" src="${artUrl(`pit${backdrop === 'ocean' ? '-sea' : ''}-${z}`)}" alt="" style="top:${g}px;width:${pw.toFixed(1)}px">`;
    ring.insertAdjacentHTML('beforeend', pit('back') + pit('front'));
  }
}

/** What everyone sits on until they pick a seat: a stump, a cushion at the card table, or under the sea a coral, a different one for each seat in the circle. */
const FIRE_CORALS = ['coral-table', 'coral-mushroom', 'coral-boulder', 'coral-lettuce', 'coral-porites', 'coral-finger'];
function fireDefaultSeat(i = 0) {
  const ring = $('#fire-ring');
  return ring.classList.contains('at-table') ? 'velvet' : ring.classList.contains('under-sea') ? FIRE_CORALS[i % FIRE_CORALS.length] : 'stump';
}

/** The seat someone sits on, under their face: a stump, or a cushion at the card table. */
function fireSeatArt(holder, kind) {
  if (!FIRE_SEATS.has(kind)) kind = 'stump';
  if (kind === 'stump' && festive()) kind = 'stump-snow';
  let el = holder.querySelector(':scope > .seat-art');
  if (el?.dataset.kind === kind) return;
  if (!el) { el = document.createElement('span'); el.className = 'seat-art'; holder.append(el); }
  el.dataset.kind = kind;
  el.innerHTML = `<img src="${artUrl(`seat-${kind}`)}" alt="" draggable="false">`;
}
