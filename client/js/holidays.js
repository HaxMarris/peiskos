// The holiday season: through December and on New Year's Day, Hearthland is under snow with lights on
// the lodge, the casino and the camp's cabin and a tree near the Campfire, the fires have snow round
// them, and people can leave each other a small gift at their seat (server/src/gifts.ts) that waits
// until they next sit down. theme.js sets data-festive on <html> for the season (off with "Seasonal
// touches" unticked); gifts go by the date alone.
// Part of Peiskos's client: plain scripts that index.html loads in order, sharing one global scope.
'use strict';

/** Snow, lights and decorations are up. */
const festive = () => document.documentElement.dataset.festive === 'on';

// ---------------------------------------------------------------- gifts: what can be in one

// The server keeps the same list (GIFT_KINDS in server/src/gifts.ts).
const GIFT_KINDS = [
  ['cocoa', 'A mug of cocoa'], ['gingerbread', 'A gingerbread cookie'], ['mittens', 'Mittens'],
  ['snowglobe', 'A snow globe'], ['candle', 'A candle'], ['ornament', 'An ornament'],
];
const GIFT_ICON = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M20 7h-2.2A3 3 0 0 0 12 3.8 3 3 0 0 0 6.2 7H4a1 1 0 0 0-1 1v3a1 1 0 0 0 1 1h1v8a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1v-8h1a1 1 0 0 0 1-1V8a1 1 0 0 0-1-1Zm-5-2a1 1 0 0 1 0 2h-2V6a1 1 0 0 1 1-1h1ZM9 5a1 1 0 0 1 1 1v1H9a1 1 0 0 1 0-2ZM5 9h6v1H5V9Zm2 3h4v7H7v-7Zm10 7h-4v-7h4v7Zm2-9h-6V9h6v1Z" fill="currentColor"/></svg>';
const giftName = (kind) => GIFT_KINDS.find(([k]) => k === kind)?.[1] ?? 'A gift';

// Pixel pictures, as in extras.js: rows of 8 are mirrored to make 16.
Object.assign(PIXEL_ART, {
  gingerbread: [
    '.....bbb', '....bbbb', '....bwbb', '....bbbb', '....bbbw', '.....bbb', '.bbbbbbb', 'bbwbbbbr',
    '.bbbbbbb', '....bbbb', '....bbbr', '....bbbb', '...bbbb.', '..bbbb..', '..wbbb..', '........',
  ],
  mittens: [
    '........', '..rrrr..', '.rrrrrr.', '.rwrrwr.', '.rrrrrr.', 'rr.rrrr.', 'rr.rrrr.', '.rrrrrr.',
    '.rrwrrr.', '.rrrrrr.', '.eeeeee.', '.ewewew.', '.eeeeee.', '........', '........', '........',
  ],
  snowglobe: [
    '........', '....uuuu', '...uiiii', '..uiwiii', '..uiiiiD', '..uiwiDD', '..uiiDDD', '..uiiiib',
    '..uwwwww', '...uwwww', '....uuuu', '...BBBBB', '...BbbYb', '...BBBBB', '........', '........',
  ],
  candle: [
    '.......y', '......yy', '......yo', '......yo', '.......k', '.....eee', '.....eee', '.....eee',
    '.....eew', '.....eee', '.....eee', '..dDdree', '.ddDrree', '.BBBBBBB', '..BBBBBB', '........',
  ],
  ornament: [
    '................', '.......YY.......', '......Y..Y......', '......YYYY......', '.....YYYYYY.....', '....rrrrrrrr....',
    '...rwwrrrrrrr...', '..rrwrrrrrrrrR..', '..rrrrryyrrrrR..', '..ryyyyyyyyyyR..', '..rrrrryyrrrrR..', '..rrrrrrrrrrRR..',
    '...rrrrrrrrRR...', '....RRRRRRRR....', '................', '................',
  ],
  // The wrapped box, in three papers.
  present: [
    '................', '.....YY..YY.....', '....Y..YY..Y....', '....Y..YY..Y....', '.....YYYYYY.....', '..rrrrrYYrrrrr..',
    '..rrrrrYYrrrrr..', '..RRRRRYYRRRRR..', '...rrrrYYrrrr...', '...rrrrYYrrrr...', '...YYYYYYYYYY...', '...rrrrYYrrrr...',
    '...rrrrYYrrrr...', '...rrrrYYrrrr...', '...RRRRYYRRRR...', '................',
  ],
});
PIXEL_ART['present-green'] = PIXEL_ART.present.map((row) => row.replace(/r/g, 'd').replace(/R/g, 'D').replace(/Y/g, 'r'));
PIXEL_ART['present-blue'] = PIXEL_ART.present.map((row) => row.replace(/r/g, 'I').replace(/R/g, 'n').replace(/Y/g, 'e'));
const giftPaper = (id) => ['present', 'present-green', 'present-blue'][id % 3];

// ---------------------------------------------------------------- gifts: leaving one

/** It's December or New Year's Day here, when gifts can be left (the server checks too). */
function giftSeason() {
  const d = new Date();
  return d.getMonth() === 11 || (d.getMonth() === 0 && d.getDate() === 1);
}
/** Leaving a gift for someone in this hearth makes sense now. */
const canGift = (s, userId) => !!s && !isDm(s) && userId !== state.me.id && giftSeason() && s.gifts?.season !== false
  && !!s.members?.some((m) => m.id === userId && !m.deleted && !m.bot);

/** Picks what goes in a gift for someone, with a note, or shows the one already waiting for them. */
function openGiftPicker(s, userId) {
  const name = nameOf(userId, 'them');
  const waiting = (s.gifts?.sent ?? []).find((g) => g.toId === userId);
  if (waiting) {
    modal(`<h2>Your gift for ${escapeHtml(name)}</h2>
      <div class="gift-waiting"><span class="gift-pic">${pixelSvg(giftPaper(waiting.id))}</span>
      <p>${escapeHtml(giftName(waiting.kind))}, waiting at ${escapeHtml(name)}'s seat in ${escapeHtml(s.name)} until they next sit down at a fire.</p></div>
      <div class="error" id="modal-error"></div>
      <div class="modal-row"><span class="spacer"></span><button type="button" class="btn secondary" id="gift-back">Take it back</button><button type="button" class="btn" data-close>Done</button></div>`);
    $('#gift-back').onclick = async () => {
      try { await api(`/api/gifts/${waiting.id}`, { method: 'DELETE' }); closeModal(); toast(`You took back your gift for ${name}.`); }
      catch (err) { $('#modal-error').textContent = err.message; }
    };
    return;
  }
  modal(`<h2>Leave a gift for ${escapeHtml(name)}</h2>
    <p class="muted">It waits at their seat in ${escapeHtml(s.name)} until they next sit down at a fire.</p>
    <form id="gift-form" class="gift-form">
      <fieldset class="gift-kinds"><legend>What's in it</legend>
        ${GIFT_KINDS.map(([k, label], i) => `<label class="gift-kind"><input type="radio" name="gift-kind" value="${k}" ${i ? '' : 'checked'} /><span class="gift-pic">${pixelSvg(k)}</span><span>${escapeHtml(label)}</span></label>`).join('')}
      </fieldset>
      <label for="gift-note">Note</label>
      <textarea id="gift-note" maxlength="140" rows="2" placeholder="Optional"></textarea>
      <div class="error" id="modal-error"></div>
      <div class="modal-row"><span class="spacer"></span><button type="button" class="btn secondary" data-close>Cancel</button><button class="btn" id="gift-leave">Leave the gift</button></div>
    </form>`, 'gift-card');
  $('#gift-form').onsubmit = async (e) => {
    e.preventDefault();
    const button = $('#gift-leave');
    button.disabled = true;
    try {
      await api(`/api/servers/${s.id}/gifts`, { method: 'POST', body: { to: userId, kind: $('#gift-form').querySelector('input[name="gift-kind"]:checked').value, note: $('#gift-note').value } });
      closeModal();
      toast(`Your gift is at ${name}'s seat.`);
    } catch (err) {
      $('#modal-error').textContent = err.message;
      button.disabled = false;
    }
  };
}

// ---------------------------------------------------------------- gifts: at the fire

const giftsTold = new Set(); // gifts you've been told about on sitting down, so it's said once

/** A wrapped box at the seat of everyone at this fire who has a gift waiting; yours opens. */
function giftScene(s, ch) {
  const hearth = s && ch && !isDm(s) ? s : null;
  const waiting = new Set(hearth?.gifts?.waiting ?? []);
  const mine = hearth?.gifts?.mine ?? [];
  for (const [id, seat] of seats) {
    const wrap = seat.el.querySelector('.seat-face-wrap');
    let el = wrap?.querySelector(':scope > .seat-gift');
    if (!wrap || !waiting.has(id)) { el?.remove(); continue; }
    const me = id === state.me.id;
    const first = me ? mine[0] : null;
    if (me && !first) { el?.remove(); continue; }
    const key = me ? `me:${first.id}:${mine.length}` : 'other';
    if (el?.dataset.key === key) continue;
    el?.remove();
    el = document.createElement(me ? 'button' : 'span');
    el.className = 'seat-gift' + (me ? ' mine' : '');
    el.dataset.key = key;
    if (me) {
      el.type = 'button';
      const label = mine.length > 1 ? `${mine.length} gifts for you. Open the one from ${first.from}` : `A gift from ${first.from}. Open it`;
      el.setAttribute('aria-label', label);
      el.title = label;
      el.onclick = (e) => { e.stopPropagation(); openGift(first); };
    } else {
      el.setAttribute('role', 'img');
      el.setAttribute('aria-label', `A gift is waiting for ${nameOf(id, 'them')}`);
      el.title = `A gift is waiting for ${nameOf(id, 'them')}`;
    }
    el.innerHTML = pixelSvg(giftPaper(me ? first.id : id)) + (me && mine.length > 1 ? `<span class="seat-gift-count">${mine.length}</span>` : '');
    wrap.append(el);
  }
  // Just sat down with gifts waiting: say so once.
  for (const g of state.voice && hearth ? mine : []) {
    if (giftsTold.has(g.id)) continue;
    giftsTold.add(g.id);
    toast(`${g.from} left you a gift. It's at your seat.`, { action: 'Open it', onAction: () => openGift(g) });
  }
}

/** Unwraps a gift for you, and shows what's in it and who it's from. */
async function openGift(g) {
  let got;
  try { got = await api(`/api/gifts/${g.id}/open`, { method: 'POST' }); }
  catch (err) { return toast(err.message); }
  modal(`<div class="gift-open${lessMotion() ? ' still' : ''}">
      <div class="gift-open-pics" aria-hidden="true"><span class="gift-open-paper">${pixelSvg(giftPaper(got.id))}</span><span class="gift-open-thing">${pixelSvg(got.kind)}</span></div>
      <h2>From ${escapeHtml(got.from)}</h2>
      <p class="gift-open-what">${escapeHtml(giftName(got.kind))}</p>
      ${got.note ? `<blockquote class="gift-open-note">${escapeHtml(got.note)}</blockquote>` : ''}
      <div class="modal-row"><span class="spacer"></span><button type="button" class="btn" data-close>Close</button></div>
    </div>`, 'gift-open-card');
  playSound('win');
}

function onGiftsEvent(ev) {
  const s = state.servers.get(ev.serverId);
  if (!s) return;
  s.gifts = ev.gifts;
  if (state.stageOpen) renderFire();
}
function onGiftOpened(ev) {
  toast(`${ev.name} opened your gift.`);
}

// ---------------------------------------------------------------- at the fire: a tree and snow

/** A decorated tree standing behind the fire through the season (none at the card table or under the sea). */
function holidayFireTree(ring) {
  let el = ring.querySelector('.fire-xmas');
  const indoors = ring.classList.contains('at-table') || ring.classList.contains('under-sea') || ['space', 'volcano', 'dunes'].includes(ring.closest('.fire-ring-wrap')?.dataset.backdrop);
  if (!festive() || indoors) return el?.remove();
  if (el) return holidayTreePlace(ring, el);
  const bulbs = [[52, 46], [70, 58], [44, 76], [62, 92], [84, 86], [36, 112], [58, 124], [80, 118], [100, 112], [30, 150], [52, 160], [76, 156], [98, 150], [118, 146]];
  const cols = ['#ff5a4a', '#ffd35a', '#6fe08a', '#6ab8ff', '#ff9a3c'];
  ring.insertAdjacentHTML('beforeend', `<svg class="fire-xmas" viewBox="0 0 150 200" aria-hidden="true">
    <ellipse cx="75" cy="190" rx="58" ry="9" fill="#000" opacity=".18"/>
    <rect x="68" y="168" width="14" height="22" rx="2" fill="#5a3820"/>
    <path d="M75 30 112 84H98L130 128H112L146 172H4L38 128H20L52 84H38Z" fill="#245a36"/>
    <path d="M75 30 112 84H98L130 128H112L146 172H75Z" fill="#1c4a2c"/>
    <path d="M75 30 94 57Q84 62 75 56Q66 62 56 57ZM52 84Q62 90 72 85Q82 92 98 84L90 76Q75 82 60 76ZM38 128Q52 134 66 128Q80 136 96 128Q106 134 112 128L104 120Q75 128 46 120ZM20 172Q40 178 58 172Q76 180 96 172Q114 178 130 172L122 164Q75 172 28 164Z" fill="#f4f8fb" opacity=".92"/>
    <path d="M40 66Q75 82 106 70M30 106Q75 126 118 108M18 146Q75 168 134 148" stroke="#e2b03a" stroke-width="2.2" fill="none" opacity=".85"/>
    ${bulbs.map(([x, y], i) => `<circle class="xmas-bulb" style="--i:${i % 3}" cx="${x}" cy="${y}" r="4.2" fill="${cols[i % cols.length]}"/>`).join('')}
    <path class="xmas-star" d="M75 10l5.3 10.7 11.8 1.7-8.5 8.3 2 11.7L75 36.9l-10.6 5.5 2-11.7-8.5-8.3 11.8-1.7Z" fill="#ffd35a" stroke="#e29a2a" stroke-width="1.5"/>
    <g transform="translate(20 168)"><rect width="26" height="20" rx="2" fill="#c0383a"/><rect x="11" width="4" height="20" fill="#f1c76a"/><rect y="7" width="26" height="4" fill="#f1c76a"/></g>
    <g transform="translate(100 172)"><rect width="22" height="16" rx="2" fill="#2f6f9e"/><rect x="9" width="4" height="16" fill="#f4f8fb"/><rect y="6" width="22" height="4" fill="#f4f8fb"/></g>
  </svg>`);
  holidayTreePlace(ring, ring.querySelector('.fire-xmas'));
}
new ResizeObserver(() => holidayTreePlace($('#fire-ring'), $('#fire-ring .fire-xmas'))).observe($('.fire-ring-wrap'));
/** On the snow at the back left of the circle, clear of the seats in front of it. */
function holidayTreePlace(ring, el) {
  const ground = ring.querySelector('.fire-snowfield, .fire-pool');
  if (!el || !ground) return;
  const g = parseFloat(ground.style.top) || ring.clientHeight * 0.68;
  const w = ground.getBoundingClientRect().width, h = ground.getBoundingClientRect().height; // the snow is an SVG, with no offsetWidth
  // The ring can be wider than the stage it's in; the tree stays where it can be seen.
  el.style.left = `${Math.max(Math.max(0, -ring.offsetLeft) + el.getBoundingClientRect().width / 2 + 8, ring.clientWidth / 2 - w * (ground.classList.contains('fire-snowfield') ? 0.42 : 0.5))}px`;
  el.style.top = `${g - h * 0.12}px`;
}

/** The colors of lying snow for a time of day: the backdrops' ground and the snow drawn over it share them. */
function holidaySnowColors(t) {
  const d = (night, day, dusk) => dlTone(t, night, day, dusk, 0.4);
  return {
    top: d('#71869c', '#e6eff6', '#e6c6c8'), low: d('#3c4c64', '#b4c8da', '#9c8296'), hi: d('#93a9bd', '#ffffff', '#fff0ea'),
    shade: d('#465872', '#8ba6c2', '#8c708c'), soil: d('#1c1513', '#4a382c', '#3a2925'),
  };
}

/**
 * Snow lying round the fire, for the ring fire-ground.js lays out (not indoors, under the sea, in space or where
 * it doesn't snow). The pine and cabin backdrops paint their own ground white (backdrops.js); with no backdrop,
 * or over the fjord's patch of ground, the ground is drawn here. Either way the fire has melted a hole in it.
 */
function holidaySnowfield(ring, g, rx, ry, backdrop, pit) {
  ring.querySelectorAll('.fire-snowfield, .fire-snowground').forEach((e) => e.remove());
  if (!festive() || ['lounge', 'ocean', 'space', 'volcano', 'dunes', 'blossom'].includes(backdrop)) return;
  if (!backdrop || backdrop === 'fjord') {
    ring.querySelector('.fire-ground')?.remove();
    ring.insertAdjacentHTML('afterbegin', holidaySnowGround(ring, g, ry, !backdrop));
  }
  ring.insertAdjacentHTML('beforeend', holidaySnowDetail(g, rx, ry, pit));
  holidaySnowTone();
}

/** The snow-covered ground across the whole scene, from a low skyline behind the back seats to the bottom. */
function holidaySnowGround(ring, g, ry, trees) {
  const wrap = ring.parentElement;
  const W = wrap.clientWidth, H = wrap.clientHeight, left = -ring.offsetLeft, top = -ring.offsetTop;
  const y = g - top - ry * 1.9, f = (n) => n.toFixed(1);
  const rnd = bdRandom(311);
  const crest = (dy) => `M-20 ${f(y + dy + 18)}C${f(W * 0.18)} ${f(y + dy - 14)} ${f(W * 0.38)} ${f(y + dy + 16)} ${f(W * 0.55)} ${f(y + dy)}S${f(W * 0.85)} ${f(y + dy - 16)} ${f(W + 20)} ${f(y + dy + 8)}`;
  // Small pines standing on the far edge, thinner in the middle so the fire has room.
  let pines = '';
  for (let i = 0; trees && i < 22; i++) {
    const x = (i + rnd()) * (W / 22), mid = Math.abs(x / W - 0.5) * 2;
    if (mid < 0.3 && rnd() < 0.8) continue;
    pines += bdTree(x, y + 8 + rnd() * 8, 22 + mid * 34 * (0.6 + rnd() * 0.4), 'var(--snow-pine)', 'var(--snow-hi)');
  }
  // Long shallow hollows in the surface, each with its lit edge below.
  let swells = '';
  for (let i = 0; i < 9; i++) {
    const x = rnd() * W, sy = y + 40 + rnd() * Math.max(20, H - y - 60), w = 60 + rnd() * 160;
    swells += `<path d="M${f(x - w / 2)} ${f(sy)}q${f(w / 2)} ${f(-10 - rnd() * 8)} ${f(w)} 0q${f(-w / 2)} ${f(-2)} ${f(-w)} 0Z" style="fill:var(--snow-shade)" opacity=".3"/>` +
      `<path d="M${f(x - w / 2)} ${f(sy + 1)}q${f(w / 2)} 5 ${f(w)} 0" style="stroke:var(--snow-hi)" stroke-width="2" fill="none" opacity=".55"/>`;
  }
  return `<svg class="fire-snowground" style="left:${left}px;top:${top}px" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" aria-hidden="true">` +
    `<defs><linearGradient id="fsg" gradientUnits="userSpaceOnUse" x1="0" y1="${f(y)}" x2="0" y2="${H}"><stop offset="0" style="stop-color:var(--snow-top)"/><stop offset="1" style="stop-color:var(--snow-low)"/></linearGradient></defs>` +
    `${pines}<path d="${crest(0)}V${H + 20}H-20Z" fill="url(#fsg)"/><path d="${crest(1)}" style="stroke:var(--snow-hi)" stroke-width="3" fill="none"/>` +
    `<path d="${crest(9)}" style="stroke:var(--snow-shade)" stroke-width="7" fill="none" opacity=".22"/>${swells}</svg>`;
}

/**
 * What makes the white read as snow: the hole the fire has melted down to the earth, footprints trodden up to it,
 * a few heaps the wind has left, and glints. Drawn in a box centred on the fire.
 */
function holidaySnowDetail(g, rx, ry, pit) {
  const W = rx * 2.6, H = ry * 3.1, cx = W / 2, cy = H / 2, f = (n) => n.toFixed(1);
  const rnd = bdRandom(523);
  /** A ragged oval. */
  const blob = (x, y, a, b, jit) => {
    const n = 18, pts = Array.from({ length: n }, (_, i) => { const t = (i / n) * Math.PI * 2, k = 1 + (rnd() - 0.5) * jit; return [x + Math.cos(t) * a * k, y + Math.sin(t) * b * k]; });
    const mid = (i) => { const p = pts[i % n], q = pts[(i + 1) % n]; return `${f((p[0] + q[0]) / 2)} ${f((p[1] + q[1]) / 2)}`; };
    return `M${mid(n - 1)}${pts.map((p, i) => `Q${f(p[0])} ${f(p[1])} ${mid(i)}`).join('')}Z`;
  };
  // Past the stones, but clear of the seats on a narrow phone.
  const mx = Math.min(pit * 0.62, Math.max(pit * 0.5, rx * 0.58)), my = mx * 0.4;
  const hole = blob(cx, cy, mx, my, 0.3), depth = Math.max(5, my * 0.17);
  // Boot prints (sole and heel): two people came in, one from the front and one from the right.
  let prints = '';
  const foot = Math.max(3, Math.min(6, rx * 0.014));
  for (const [x0, y0, x1, y1] of [[cx - rx * 0.1, cy + ry * 1.45, cx - mx * 0.4, cy + my * 1.3], [cx + rx * 1.2, cy - ry * 0.1, cx + mx * 1.18, cy + my * 0.14]]) {
    const len = Math.hypot(x1 - x0, y1 - y0), n = Math.max(3, Math.floor(len / (foot * 4.6)));
    const ux = (x1 - x0) / len, uy = (y1 - y0) / len, turn = (Math.atan2(uy, ux) * 180) / Math.PI;
    for (let i = 0; i < n; i++) {
      const t = (i + 0.3) / n, side = i % 2 ? 1 : -1, x = x0 + (x1 - x0) * t - uy * side * foot * 1.2, y = y0 + (y1 - y0) * t + ux * side * foot * 0.8;
      for (const [along, long, wide] of [[0.7, 1.25, 0.7], [-1.15, 0.62, 0.55]]) {
        const px = x + ux * foot * along, py = y + uy * foot * along;
        const oval = (dy, color, o) => `<ellipse cx="${f(px)}" cy="${f(py + dy)}" rx="${f(foot * long)}" ry="${f(foot * wide)}" transform="rotate(${f(turn * 0.7)} ${f(px)} ${f(py + dy)})" style="fill:var(--snow-${color})" opacity="${o}"/>`;
        prints += oval(1.4, 'hi', 1) + oval(0, 'shade', 0.8);
      }
    }
  }
  // Low drifts between the seats: a soft blue underside and a white back.
  let drifts = '';
  for (const [hx, hy, s] of [[-1.16, -0.12, 1], [-0.46, 0.46, 0.8], [0.46, 0.62, 1.2], [1.08, 0.56, 0.9], [-1.14, 0.7, 0.9]]) {
    const x = cx + hx * rx, y = cy + hy * ry, a = Math.max(24, rx * 0.15) * s, b = a * 0.2;
    drifts += `<path d="M${f(x - a)} ${f(y)}Q${f(x - a * 0.2)} ${f(y - b * 1.7)} ${f(x + a)} ${f(y)}Q${f(x + a * 0.1)} ${f(y + b * 1.1)} ${f(x - a)} ${f(y)}Z" style="fill:var(--snow-shade)" opacity=".34"/>` +
      `<path d="M${f(x - a)} ${f(y)}Q${f(x - a * 0.2)} ${f(y - b * 1.9)} ${f(x + a)} ${f(y)}Q${f(x)} ${f(y - b * 0.5)} ${f(x - a)} ${f(y)}Z" style="fill:var(--snow-hi)" opacity=".92"/>`;
  }
  let glints = '';
  for (let i = 0; i < 90; i++) {
    const t = rnd() * Math.PI * 2, d = 0.35 + rnd() * 0.65;
    glints += `<circle cx="${f(cx + Math.cos(t) * rx * 1.25 * d)}" cy="${f(cy + Math.sin(t) * ry * 1.45 * d)}" r="${f(0.5 + rnd() * 0.9)}" style="fill:var(--snow-hi)"/>`;
  }
  // Damp earth: stones, twigs of last summer's grass and patches of slush still to melt.
  let earth = '';
  for (let i = 0; i < 46; i++) {
    const t = rnd() * Math.PI * 2, d = 0.55 + rnd() * 0.42, x = cx + Math.cos(t) * mx * d, y = cy + Math.sin(t) * my * d;
    if (i % 3 === 0) earth += `<path d="M${f(x)} ${f(y)}l-2 -5M${f(x + 2)} ${f(y)}l1 -6M${f(x + 4)} ${f(y)}l3 -4" stroke="#8a7440" stroke-width="1.2" stroke-linecap="round" opacity=".75"/>`;
    else if (i % 3 === 1) earth += `<ellipse cx="${f(x)}" cy="${f(y)}" rx="${f(1.5 + rnd() * 3)}" ry="${f(1 + rnd() * 1.6)}" fill="${rnd() > 0.5 ? '#000' : '#a89484'}" opacity=".4"/>`;
    else if (d > 0.8) earth += `<path d="${blob(x, y, 4 + rnd() * 9, 2 + rnd() * 3, 0.5)}" style="fill:var(--snow-top)" opacity=".75"/>`;
  }
  // Crumbs of snow broken off round the rim.
  const crumbs = Array.from({ length: 22 }, () => {
    const t = rnd() * Math.PI * 2, x = cx + Math.cos(t) * mx * (1.08 + rnd() * 0.3), y = cy + Math.sin(t) * my * (1.1 + rnd() * 0.36), a = 1.5 + rnd() * 3.5;
    return `<ellipse cx="${f(x)}" cy="${f(y + 1.3)}" rx="${f(a)}" ry="${f(a * 0.5)}" style="fill:var(--snow-shade)" opacity=".7"/><ellipse cx="${f(x)}" cy="${f(y)}" rx="${f(a * 0.9)}" ry="${f(a * 0.45)}" style="fill:var(--snow-hi)"/>`;
  }).join('');
  return `<svg class="fire-snowfield" style="top:${g}px" width="${f(W)}" height="${f(H)}" viewBox="0 0 ${f(W)} ${f(H)}" overflow="visible" aria-hidden="true">` +
    `<defs><radialGradient id="fsn-soil"><stop offset=".5" style="stop-color:var(--soil)"/><stop offset="1" style="stop-color:var(--soil)" stop-opacity=".9"/></radialGradient>` +
    `<radialGradient id="fsn-wet"><stop offset=".6" style="stop-color:var(--snow-shade)" stop-opacity=".75"/><stop offset="1" style="stop-color:var(--snow-shade)" stop-opacity="0"/></radialGradient><clipPath id="fsn-hole"><path d="${hole}"/></clipPath></defs>` +
    glints + drifts + prints +
    // Wet snow fading out round the hole, then the hole: its far side shows how deep the snow lies, lit by the fire.
    `<ellipse cx="${f(cx)}" cy="${f(cy)}" rx="${f(mx * 1.45)}" ry="${f(my * 1.55)}" fill="url(#fsn-wet)"/>` +
    `<path d="${hole}" transform="translate(0 2.5)" style="fill:var(--snow-hi)"/>` +
    `<path d="${hole}" style="fill:var(--snow-shade)"/><g clip-path="url(#fsn-hole)"><path d="${hole}" fill="#ff8a3a" opacity=".3"/><g transform="translate(0 ${f(depth)})"><path d="${hole}" fill="url(#fsn-soil)"/>${earth}</g></g>` +
    crumbs + '</svg>';
}

/** Under a backdrop the snow is lit like the scene. Without one, the theme decides (style.css). */
function holidaySnowTone() {
  const colors = bdLive.id ? holidaySnowColors(daylight()) : null;
  for (const el of document.querySelectorAll('#fire-ring :is(.fire-snowfield, .fire-snowground)')) {
    for (const k of ['top', 'low', 'hi', 'shade', 'soil']) {
      if (colors) el.style.setProperty(`--${k === 'soil' ? k : `snow-${k}`}`, colors[k]);
      else el.style.removeProperty(`--${k === 'soil' ? k : `snow-${k}`}`);
    }
  }
}

// ---------------------------------------------------------------- the hearth map under snow

// The tree near the Campfire, in pixels: its trunk's tile can't be walked through.
const HOLIDAY_TREE = { x: 280, y: 334 };
const HOLIDAY_TREE_BLOCK = [[17, 20]];
const HOLIDAY_TREE_TIERS = [[4, 5, 6], [10, 8, 7], [17, 11, 8], [25, 14, 9]]; // [top below the tree's top, half width, height]
const HOLIDAY_TREE_BULBS = HOLIDAY_TREE_TIERS.flatMap(([dy, half, h], k) => {
  const top = HOLIDAY_TREE.y - 40 + dy, out = [];
  for (let x = -half + 2; x <= half - 2; x += 4) out.push([HOLIDAY_TREE.x + x, top + h - 1 - ((x + half + k) % 8 === 0 ? 2 : 0)]);
  return out;
});
const HOLIDAY_COLORS = ['#ff4d4d', '#ffd35a', '#4dd17a', '#5ab0ff', '#ff9a3c'];

/** String lights under the eaves: the lodge, the casino, and the camp's cabin and sauna once built. As [x0, x1, y]. */
function holidayStrings(camp) {
  const T = HL_T, C = HL_CASINO;
  // Each place where the hearth's layout put it.
  const at = (place, x0, x1, y) => { const [dx, dy] = hlAt(place); return [x0 + dx, x1 + dx, y + dy]; };
  const out = [at('lodge', 6 * T - 3, 11 * T + 3, 3 * T + 19), at('casino', C.x0 * T - 1, (C.x0 + C.w) * T + 1, C.y0 * T + 5)];
  if (campBuilt(camp, 'cabin')) out.push(at('cabin', 37 * T - 3, 41 * T + 3, 16 * T + 5));
  if (campBuilt(camp, 'sauna')) out.push(at('sauna', 25 * T - 2, 28 * T + 2, 6 * T + 7));
  return out;
}

/** Snow on the top of a tree drawn by hlBuildWorld (its tile at X, Y). */
function holidayTreeSnow(px, X, Y, pine) {
  const snow = HL_SNOWY.snow;
  if (pine) {
    for (const [ty, half, hgt] of [[Y - 6, 4, 3], [Y - 2, 6, 4], [Y + 3, 8, 5]]) {
      for (let r = 0; r <= 1; r++) { const hw = Math.round(1 + ((half - 1) * r) / (hgt + 1)); px(snow, X + 8 - hw, ty + r, hw * 2 - r, 1); }
      px(snow, X + 8 - half, ty + hgt, 2, 1); px(snow, X + 7 + half - 2, ty + hgt, 2, 1);
    }
    return;
  }
  const cx = X + 8, cy = Y + 3;
  for (let dy = -8; dy <= -5; dy++) for (let dx = -7; dx <= 7; dx++) if (Math.hypot(dx, dy * 1.1) <= 7.4 && (dy < -6 || Math.abs(dx) < 6 - (dx + dy) % 2)) px(snow, cx + dx, cy + dy, 1, 1);
}

/** A band of snow on a roof, `depth` deep, with a ragged lower edge and the odd icicle. */
function holidayRoofSnow(px, x, y, w, depth, seed) {
  px(HL_SNOWY.snow, x, y, w, depth - 1);
  px('#dbe5ee', x, y + depth - 2, w, 1);
  for (let i = 0; i < w; i++) {
    const k = (i * 7 + seed * 3) % 11;
    if (k < 6) px(HL_SNOWY.snow, x + i, y + depth - 1, 1, 1);
    if (k === 0) px('#cfe6f5', x + i, y + depth, 1, 2);
  }
}

/** A wreath on a door, centred on cx, cy. */
function holidayWreath(px, cx, cy) {
  for (let a = 0; a < 14; a++) {
    const t = (a / 14) * Math.PI * 2;
    px(a % 2 ? '#1f5a30' : '#2f7a44', Math.round(cx + Math.cos(t) * 4) - 1, Math.round(cy + Math.sin(t) * 4) - 1, 2, 2);
  }
  px('#c0383a', cx - 3, cy - 4, 1, 1); px('#c0383a', cx + 3, cy - 2, 1, 1); px('#c0383a', cx - 4, cy + 1, 1, 1);
  px('#c0383a', cx - 2, cy + 3, 5, 2); px('#9e1f2c', cx, cy + 4, 1, 3);
}

/** What the season adds to the map's ground (drawn once): snow on the camp's roofs, wreaths, and the tree. */
function holidayDrawGround(g, camp) {
  const T = HL_T, snow = HL_SNOWY.snow, px = (c, x, y, w = 1, h = 1) => hlPx(g, c, Math.round(x), Math.round(y), w, h);
  hlShifted(g, 'lodge', () => {
    px(snow, 6 * T + 61, 3 * T - 10, 12, 2); // the lodge's chimney
    holidayWreath(px, 6 * T + 40, 3 * T + 37);
  });
  hlShifted(g, 'casino', () => holidayWreath(px, (HL_CASINO.x0 + HL_CASINO.w / 2) * T, HL_CASINO.y0 * T + 43));
  if (campBuilt(camp, 'cabin')) hlShifted(g, 'cabin', () => {
    const X = 37 * T, Y = 16 * T, w = 4 * T;
    for (let r = 0; r < 5; r++) px(r === 4 ? '#dbe5ee' : snow, X - 4 + Math.max(0, 6 - r), Y - 10 + r, w + 8 - 2 * Math.max(0, 6 - r), 1);
    holidayWreath(px, X + 32, Y + 21);
  });
  if (campBuilt(camp, 'sauna')) hlShifted(g, 'sauna', () => {
    const X = 25 * T, Y = 6 * T, w = 3 * T;
    for (let r = 0; r < 3; r++) px(r === 2 ? '#dbe5ee' : snow, X - 3 + Math.max(0, 4 - r), Y - 4 + r, w + 6 - 2 * Math.max(0, 4 - r), 1);
    px(snow, X + 36, Y - 14, 6, 2);
  });
  if (campBuilt(camp, 'tower')) hlShifted(g, 'tower', () => {
    const X = 15 * T, Y = 27 * T;
    for (let r = 0; r < 4; r++) px(snow, X + 16 - r * 2 - 4, Y - 76 + r, r * 4 + 8, 1);
    px(snow, X - 3, Y - 57, 2 * T + 6, 1);
  });
  hlShifted(g, 'tree', () => holidayDrawTree(px, snow));
}

/** The tree: four tiers of pine with snow on their tips, presents underneath. */
function holidayDrawTree(px, snow) {
  const { x: cx, y: base } = HOLIDAY_TREE, top = base - 40;
  px('rgba(0,0,0,.22)', cx - 15, base - 1, 30, 4);
  px('#5b3a22', cx - 2, base - 7, 4, 7); px('#6e4326', cx - 2, base - 7, 1, 7);
  for (const [dy, half, hgt] of HOLIDAY_TREE_TIERS) {
    for (let r = 0; r <= hgt; r++) {
      const hw = Math.round(1 + ((half - 1) * r) / hgt), y = top + dy + r;
      px('#163a22', cx - hw - 1, y, hw * 2 + 2, 1);
      px('#2a5e37', cx - hw, y, hw * 2, 1); px('#3b7a48', cx - hw, y, Math.max(1, hw - 2), 1); px('#1f4a2c', cx + hw - 3, y, 3, 1);
    }
    px(snow, cx - 1, top + dy, 2, 2); px(snow, cx - half, top + dy + hgt, 3, 1); px(snow, cx + half - 3, top + dy + hgt, 3, 1);
  }
  for (const [ox, w, h, c, ribbon] of [[-13, 7, 5, '#c0383a', '#f1c76a'], [7, 6, 6, '#2f6f9e', '#f4f8fb'], [-4, 5, 4, '#e2b03a', '#c0383a']]) {
    px(c, cx + ox, base - h + 1, w, h); px(ribbon, cx + ox + (w >> 1), base - h + 1, 1, h); px(ribbon, cx + ox, base - h + 2, w, 1);
  }
}

/**
 * What moves: the lights blinking and the star on the tree. Drawn again over the dark at night
 * (`bright`) so they shine.
 */
function holidayDrawFrame(g, camp, t, bright = false) {
  const phase = Math.floor(t * 1.4);
  for (const [x0, x1, y] of holidayStrings(camp)) {
    if (!bright) for (let x = x0; x <= x1; x++) hlPx(g, '#2a2226', x, y + Math.round(Math.sin((Math.PI * ((x - x0) % 16)) / 16) * 2), 1, 1);
    for (let x = x0 + 2, i = 0; x <= x1 - 1; x += 4, i++) {
      const on = (i + phase) % 4 !== 0;
      if (bright && !on) continue;
      const by = y + 1 + Math.round(Math.sin((Math.PI * ((x - x0) % 16)) / 16) * 2);
      hlPx(g, on ? HOLIDAY_COLORS[(i + (phase >> 2)) % HOLIDAY_COLORS.length] : '#5a4a44', x - 1, by, 2, 2);
    }
  }
  hlShifted(g, 'tree', () => {
    HOLIDAY_TREE_BULBS.forEach(([x, y], i) => {
      const on = (i + phase) % 3 !== 0;
      if (bright && !on) return;
      hlPx(g, on ? HOLIDAY_COLORS[i % HOLIDAY_COLORS.length] : '#1f4a2c', x - 1, y, 2, 2);
    });
    const { x: cx, y: base } = HOLIDAY_TREE, sy = base - 40, star = Math.sin(t * 3) > -0.3 ? '#ffe28a' : '#f1c76a';
    hlPx(g, star, cx - 1, sy - 3, 2, 7); hlPx(g, star, cx - 3, sy - 1, 6, 3); hlPx(g, '#fff6cf', cx - 1, sy - 1, 2, 2);
  });
}
/** Where the season's lights glow at night. */
function holidayGlows(glow, camp) {
  for (const [x0, x1, y] of holidayStrings(camp)) for (let x = x0 + 6; x < x1; x += 14) glow(x, y + 2, 11);
  const [tx, ty] = hlAt('tree');
  glow(HOLIDAY_TREE.x + tx, HOLIDAY_TREE.y - 20 + ty, 34);
}

/** Snow falling over the whole map, worked out from the time so nothing is kept. */
function holidaySnowfall(g, t) {
  const W = (hl.world?.w ?? HL_W) * HL_T, H = (hl.world?.h ?? HL_H) * HL_T;
  const n = Math.round((120 * W * H) / (HL_W * HL_H * HL_T * HL_T)); // as thick on a bigger map
  for (let i = 0; i < n; i++) {
    const speed = 12 + ((i * 37) % 23);
    const y = (((i * 71.3) % H) + t * speed) % H;
    const x = ((i * 131.7) % W) + Math.sin(t * 0.7 + i) * 5;
    const big = i % 5 === 0;
    hlPx(g, 'rgba(255,255,255,.92)', Math.round(x), Math.round(y), big ? 2 : 1, big ? 2 : 1);
  }
}

// ---------------------------------------------------------------- the fire's backdrops

/** Snowflakes for bdFalling: a big one and a small one per part. */
const holidayFlake = (rnd) => `<circle cx="${(10 + rnd() * 40).toFixed(0)}" cy="${(10 + rnd() * 30).toFixed(0)}" r="${(2 + rnd() * 2.5).toFixed(1)}" fill="#ffffff" opacity=".9"/><circle cx="${(10 + rnd() * 40).toFixed(0)}" cy="${(40 + rnd() * 30).toFixed(0)}" r="${(1.2 + rnd() * 1.5).toFixed(1)}" fill="#ffffff" opacity=".7"/>`;

/** Bulbs along a path of points, every other one in a part of its own so the two halves take turns. */
function holidayBulbParts(x, y, w, h, points, r = 5) {
  const half = (odd) => points.filter((_, i) => i % 2 === odd).map(([px, py], i) => `<circle cx="${px.toFixed(0)}" cy="${py.toFixed(0)}" r="${r * 2.2}" fill="${HOLIDAY_COLORS[(i * 2 + odd) % 5]}" opacity=".25"/><circle cx="${px.toFixed(0)}" cy="${py.toFixed(0)}" r="${r}" fill="${HOLIDAY_COLORS[(i * 2 + odd) % 5]}"/>`).join('');
  return [0, 1].map((odd) => bdPart(x, y, w, h, half(odd), { anim: 'bd-twinkle', vars: bdVars(2.4, odd ? -1.2 : 0, '--lo:.3') })).join('');
}
/** Points along a line from a to b, `n` of them, sagging between every `every` points. */
function holidayAlong([ax, ay], [bx, by], n, sag = 4) {
  return Array.from({ length: n }, (_, i) => { const u = i / (n - 1); return [ax + (bx - ax) * u, ay + (by - ay) * u + Math.sin(Math.PI * ((i % 3) / 3)) * sag]; });
}

/** What the season adds to a live backdrop: snow falling outdoors, lights on the cabin, a garland in the casino lounge. */
function holidayBackdropParts(id, t) {
  if (!festive()) return '';
  if (id === 'cabin') {
    // The cabin's roof runs from 1142,626 up to 1260,552 and down to 1378,626 (backdrops.js).
    const pts = [...holidayAlong([20, 92], [130, 22], 8), ...holidayAlong([130, 22], [240, 92], 8).slice(1)];
    const wire = `<path d="M${pts.map(([x, y]) => `${x.toFixed(0)} ${(y - 3).toFixed(0)}`).join('L')}" stroke="#1a110c" stroke-width="2" fill="none"/>`;
    return [
      bdPart(1130, 540, 260, 110, `<path d="M10 86 130 10 250 86" stroke="#f4f8fb" stroke-width="9" stroke-linejoin="round" stroke-linecap="round" fill="none"/>${wire}`),
      holidayBulbParts(1130, 540, 260, 110, pts),
      bdPart(1240, 650, 40, 40, '<circle cx="20" cy="18" r="11" stroke="#2f7a44" stroke-width="6" fill="none"/><path d="M14 28l6-4 6 4-6 3Z" fill="#c0383a"/>'),
      bdFalling(781, 24, holidayFlake, 14, 22, 10),
    ].join('');
  }
  if (id === 'fjord') return bdFalling(791, 22, holidayFlake, 14, 22, 10);
  if (id === 'lounge') {
    // A garland of fir in swags hung from the gold rail along the wall, lit, and snow outside both
    // windows. (The top of the wall is cut off on most screens, so the garland hangs low.)
    let swags = '';
    const pts = [];
    for (let k = 0; k < 8; k++) {
      const x0 = k * 200, x1 = x0 + 200;
      swags += `<path d="M${x0} 8Q${x0 + 100} 70 ${x1} 8" stroke="#1f5a30" stroke-width="16" fill="none" stroke-linecap="round"/><path d="M${x0} 8Q${x0 + 100} 70 ${x1} 8" stroke="#2f7a44" stroke-width="7" fill="none" stroke-dasharray="3 6" stroke-linecap="round"/>`;
      swags += `<path d="M${x1} 2l-12 10 12 6 12-6Z" fill="#c0383a"/><circle cx="${x1}" cy="10" r="4" fill="#9e1f2c"/>`;
      for (let i = 1; i < 5; i++) { const u = i / 5; pts.push([x0 + 200 * u, 8 + 2 * (1 - u) * u * 62]); }
    }
    const windowSnow = (i, delay) => {
      const [x, y, w, h] = BD_WINDOWS[i];
      const rnd = bdRandom(801 + i);
      let s = '';
      for (let k = 0; k < 26; k++) s += `<circle cx="${(rnd() * w).toFixed(0)}" cy="${(rnd() * h).toFixed(0)}" r="${(1.5 + rnd() * 2.5).toFixed(1)}" fill="#ffffff" opacity=".85"/>`;
      const round = `border-radius:50% 50% 0 0 / ${((w / 2 / h) * 100).toFixed(1)}% ${((w / 2 / h) * 100).toFixed(1)}% 0 0;overflow:hidden;`;
      return bdPart(x + 6, y + 6, w - 12, h - 12, '', { box: round, anim: 'bd-rise', vars: bdVars(9, delay, '--rise:60%;--dx:4%'), inner: `<svg viewBox="0 0 ${w} ${h}" preserveAspectRatio="none">${s}</svg>` });
    };
    return [windowSnow(0, 0), windowSnow(0, -4.5), windowSnow(1, -2), windowSnow(1, -6.5),
      bdPart(0, 462, 1600, 90, swags), holidayBulbParts(0, 462, 1600, 90, pts, 5)].join('');
  }
  return '';
}
