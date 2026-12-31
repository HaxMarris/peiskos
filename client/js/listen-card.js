// Where the listen card sits at the fire. It floats over the foot of the painting, between the front
// seats when there's room. Where there isn't, the circle is lifted by just enough to clear it, or, on
// a phone on its side, moved over to make a column for it.

let listenFit = '';

/** Whether the card covers the fire or any seat: its face, the seat under it, the name or the line below. */
function listenCardHits(card) {
  const c = card.getBoundingClientRect();
  const over = (r) => r.left < c.right + 4 && r.right > c.left - 4 && r.top < c.bottom && r.bottom > c.top - 4;
  const stones = document.querySelector('#fire-ring .fire-pit.front, #fire-ring .fire-table')?.getBoundingClientRect();
  if (stones && over(stones)) return true;
  return [...document.querySelectorAll('#fire-ring .seat')].some((seat) => {
    const boxes = [...seat.querySelectorAll('.seat-face-wrap, .seat-face, .seat-art img, .seat-gift, .seat-item, .seat-name, .seat-status, .seat-watch')]
      .map((el) => el.getBoundingClientRect()).filter((r) => r.width);
    // Room for "Talking" or "110% volume" before it shows, so nobody moves when it does.
    const name = seat.querySelector('.seat-name')?.getBoundingClientRect();
    if (name && seat.dataset.row === 'front') boxes.push({ left: name.left, right: name.right, top: name.top, bottom: name.bottom + 24 });
    return boxes.some(over);
  });
}

function fitListenCard() {
  const scene = $('.fire-scene'), wrap = $('.fire-ring-wrap'), ring = $('#fire-ring'), card = $('#listen-panel');
  const seated = ring.querySelectorAll('.seat');
  const on = !card.classList.contains('hidden') && seated.length > 0 && wrap.clientHeight > 0;
  // Only what moves the card or the seats: talking and muting don't.
  const key = !on ? '' : [wrap.clientWidth, wrap.clientHeight, seated.length, card.classList.contains('video-hidden'),
    ring.querySelectorAll('.seat-watch, .seat.has-video').length, listen?.state?.queue?.length ?? 0, $('#listen-note-text').textContent].join();
  if (key === listenFit) return;
  listenFit = key;
  const place = (under, beside) => {
    wrap.style.setProperty('--under', `${under}px`);
    wrap.style.setProperty('--beside', `${beside}px`);
    layoutFire();
  };
  ring.classList.add('measuring');
  const short = matchMedia('(max-height: 500px) and (pointer: coarse)').matches;
  // A column at the side: a phone on its side, or a scene too low to hold both the circle and the card.
  const column = (width, stacked) => {
    scene.classList.add('beside');
    scene.classList.toggle('column', stacked);
    card.style.setProperty('--card-w', `${width}px`);
    place(0, width);
  };
  scene.classList.remove('beside', 'column');
  card.style.removeProperty('--card-w');
  if (!on) place(0, 0);
  else if (short) column(Math.max(340, Math.min(400, wrap.clientWidth - 270)), false);
  else {
    const full = Math.min(640, scene.clientWidth - 24);
    // A narrower card can drop between the front seats; take the width that lifts the circle least.
    const widths = [full, 540, 460, 400, 372].filter((w) => w <= full);
    let best = null;
    for (const width of widths) {
      card.style.setProperty('--card-w', `${width}px`);
      place(0, 0);
      let low = 0, high = listenCardHits(card) ? Math.round(wrap.clientHeight * 0.7) : 0;
      while (high - low > 6) {
        const mid = Math.round((low + high) / 2);
        place(mid, 0);
        if (listenCardHits(card)) low = mid; else high = mid;
      }
      if (!best || high < best.under - 12) best = { width, under: high };
    }
    // Rather than lift the circle far, stand the card at the side with the video on top, if it fits.
    if (best.under > 64 && wrap.clientHeight >= 360 && wrap.clientWidth >= 540 && !card.classList.contains('video-hidden')) column(224, true);
    else {
      card.style.setProperty('--card-w', `${best.width}px`);
      place(best.under, 0);
    }
  }
  void ring.offsetWidth; // the seats land before they glide again
  ring.classList.remove('measuring');
}
