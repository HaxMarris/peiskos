// Casino tournaments: hold 'em and slots at a set time, with the buy-ins as the prize. The
// Tournaments tab lists them and sets them up; a hold 'em tournament is played on the fire's own
// table (the Hold 'em tab), a slots race on the Slots tab. The winner wears a crown at that fire
// for a day.

const tourneys = { lists: new Map(), loading: new Set(), reminded: new Set(), told: new Set(), game: 'holdem', buyIn: Number(store.get('tourBuyIn')) || 1000 };
const TOUR_NAMES = { holdem: "Hold 'em", slots: 'Slots race' };

const tourList = (h = casino.hearthId) => tourneys.lists.get(h) ?? [];
/** The tournaments of a hearth, fetched the first time something asks. */
function loadTourneys(h) {
  if (!h || tourneys.lists.has(h) || tourneys.loading.has(h)) return;
  tourneys.loading.add(h);
  api(`/api/servers/${h}/casino/tournaments`)
    .then((list) => onCasinoTournaments({ serverId: h, list }, true))
    .catch(() => {})
    .finally(() => tourneys.loading.delete(h));
}

/** Back after dropping off: what happened to them meanwhile. */
function refreshTourneys() {
  for (const h of tourneys.lists.keys()) api(`/api/servers/${h}/casino/tournaments`).then((list) => onCasinoTournaments({ serverId: h, list })).catch(() => {});
}

function onCasinoTournaments(ev, first = false) {
  const before = tourneys.lists.get(ev.serverId);
  tourneys.lists.set(ev.serverId, ev.list);
  if (!first && before) {
    for (const t of ev.list) {
      const was = before.find((x) => x.id === t.id);
      const mine = t.entrants.includes(state.me.id);
      // Starting now, or over: the people in it hear about it wherever they are.
      if (mine && t.state === 'running' && was?.state === 'open')
        toast(`The ${TOUR_NAMES[t.game].toLowerCase()} tournament has started.`, { action: 'Go', onAction: () => goToTourney(t) });
      if (t.state === 'done' && was?.state === 'running' && (mine || state.voice?.channelId === t.channelId) && !tourneys.told.has(t.id)) {
        tourneys.told.add(t.id);
        const w = t.results[0];
        if (w) toast(`${w.userId === state.me.id ? 'You' : nameOf(w.userId, 'Someone')} won the ${TOUR_NAMES[t.game].toLowerCase()} tournament: ${chipsText(w.prize)} chips.`);
      }
    }
  }
  if (casino.hearthId === ev.serverId) {
    renderTourneys();
    renderSlotRace();
  }
  if (state.voice && roomById(state.voice.channelId)?.s.id === ev.serverId) renderFire();
}

function onTourneyMissed(ev) {
  toast(ev.reason === 'busy'
    ? 'A tournament you signed up for was called off: another one was still being played at its fire. Your buy-in is back.'
    : "A tournament you signed up for started while you weren't at its fire. Your buy-in is back.", { timeout: 9000 });
  loadTourneys(ev.serverId);
}

/** Five minutes before one you're in, a reminder. */
setInterval(() => {
  for (const list of tourneys.lists.values())
    for (const t of list) {
      const soon = t.startsAt - Date.now();
      if (t.state !== 'open' || !t.entrants.includes(state.me.id) || soon > 5 * 60_000 || soon < 0 || tourneys.reminded.has(t.id)) continue;
      tourneys.reminded.add(t.id);
      const fire = roomById(t.channelId)?.c;
      toast(`Your ${TOUR_NAMES[t.game].toLowerCase()} tournament starts in ${Math.max(1, Math.round(soon / 60_000))} min${t.game === 'holdem' && fire ? ` at ${fire.name}. Be at the fire to play.` : '.'}`, { timeout: 12000 });
    }
}, 30_000);

function goToTourney(t) {
  if (state.voice?.channelId !== t.channelId && t.game === 'holdem') return joinVoice(t.channelId);
  openCasino(t.game === 'holdem' ? 'poker' : 'slots');
}

// ---- the Tournaments tab

function buildTourneys() {
  casinoPanes.tourneys.innerHTML = '<div class="tr" id="tr"></div>';
  casinoPanes.tourneys.addEventListener('click', onTourneysClick);
}

const whenText = (at) => {
  const d = new Date(at);
  const today = new Date();
  const tomorrow = new Date(Date.now() + 86_400_000);
  const day = d.toDateString() === today.toDateString() ? 'Today' : d.toDateString() === tomorrow.toDateString() ? 'Tomorrow' : d.toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' });
  return `${day} ${d.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' })}`;
};
const clockText = (ms) => {
  const s = Math.max(0, Math.ceil(ms / 1000));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
};
const namesText = (ids) => ids.map((id) => (id === state.me.id ? 'You' : nameOf(id, 'Someone'))).join(', ');

function tourCard(t) {
  const me = state.me.id;
  const mine = t.entrants.includes(me);
  const fire = roomById(t.channelId)?.c;
  const s = roomById(t.channelId)?.s;
  const canCancel = t.state === 'open' && (t.createdBy === me || can(s, 'burrow'));
  let status = '';
  if (t.state === 'open') status = `${whenText(t.startsAt)} · ${fire ? escapeHtml(fire.name) : 'a fire'}`;
  else if (t.state === 'running') status = t.game === 'holdem' ? `On now at ${fire ? escapeHtml(fire.name) : 'the fire'} · ${t.left} left · blinds ${t.level?.blinds.join('/')}` : `On now · <span data-tour-clock="${t.endsAt}">${clockText(t.endsAt - Date.now())}</span> left`;
  else status = `Finished ${whenText(t.endedAt)}`;
  const standings = t.state === 'running' && t.credits
    ? Object.entries(t.credits).sort((a, b) => b[1] - a[1]).map(([id, c]) => `<li><span>${escapeHtml(namesText([Number(id)]))}</span><b>${chipsText(c)}</b></li>`).join('')
    : t.state === 'done'
      ? t.results.map((r) => `<li><span>${r.place}. ${escapeHtml(namesText([r.userId]))}</span><b>${r.prize ? chipsText(r.prize) : ''}</b></li>`).join('')
      : '';
  const action = t.state === 'open'
    ? mine ? '<button type="button" class="btn secondary" data-tour="leave">Withdraw</button>' : t.entrants.length >= t.max ? '<span class="small muted">Full</span>' : `<button type="button" class="btn" data-tour="join">Sign up · ${chipsText(t.buyIn)}</button>`
    : t.state === 'running' && (mine || t.game === 'holdem') ? `<button type="button" class="btn" data-tour="go">${t.game === 'holdem' ? (mine ? 'Play' : 'Watch') : 'Play'}</button>` : '';
  return `<li class="tr-card ${t.state}" data-tour-id="${t.id}">
    <div class="tr-cup" aria-hidden="true"><svg viewBox="0 0 24 24"><path d="M7 3h10v2h3v3a5 5 0 0 1-4.3 5A5 5 0 0 1 13 15.9V18h3v3H8v-3h3v-2.1A5 5 0 0 1 8.3 13 5 5 0 0 1 4 8V5h3V3Z"/></svg></div>
    <div class="tr-main">
      <b>${TOUR_NAMES[t.game]} tournament</b>
      <span class="small muted">${status}</span>
      <span class="small">Buy-in ${chipsText(t.buyIn)} · pool <b>${chipsText(t.pool)}</b> · ${t.entrants.length} of ${t.max}${t.entrants.length ? `: ${escapeHtml(namesText(t.entrants))}` : ''}</span>
      ${standings ? `<ol class="tr-standings">${standings}</ol>` : ''}
    </div>
    <div class="tr-act">${action}${canCancel ? '<button type="button" class="link-btn" data-tour="cancel">Call off</button>' : ''}</div>
  </li>`;
}

function renderTourneys() {
  const box = $('#tr');
  if (!box) return;
  loadTourneys(casino.hearthId);
  const list = tourList();
  const live = list.filter((t) => t.state !== 'done');
  const done = list.filter((t) => t.state === 'done');
  const soon = new Date(Date.now() + 60 * 60_000);
  soon.setMinutes(Math.ceil(soon.getMinutes() / 15) * 15, 0, 0);
  const local = (d) => new Date(d.getTime() - d.getTimezoneOffset() * 60_000).toISOString().slice(0, 16);
  const keepForm = box.querySelector('#tr-form');
  // Drawn again each time a tournament changes, so what you're filling in stays as you left it.
  const formValues = keepForm ? { when: keepForm.querySelector('#tr-when').value, buyIn: keepForm.querySelector('#tr-buyin').value } : null;
  const focused = box.ownerDocument.activeElement; // the casino may be popped out into its own window
  const typing = keepForm?.contains(focused) ? focused.id : '';
  box.innerHTML = `
    <section class="tr-list">
      <h3>Coming up</h3>
      ${live.length ? `<ol class="tr-cards">${live.map(tourCard).join('')}</ol>` : emptyNote('No tournaments yet', 'Set one up and anyone in the hearth can join.')}
      ${done.length ? `<h3>Last day</h3><ol class="tr-cards">${done.map(tourCard).join('')}</ol>` : ''}
    </section>
    <form class="tr-form" id="tr-form">
      <h3>Set one up</h3>
      <div class="pk-risk" role="radiogroup" aria-label="Game">${Object.entries(TOUR_NAMES).map(([id, name]) =>
        `<button type="button" role="radio" data-tour-game="${id}" aria-checked="${tourneys.game === id}">${name}</button>`).join('')}</div>
      <p class="small muted">${tourneys.game === 'holdem'
        ? `Everyone starts with ${chipsText(5000)} tournament chips and the blinds go up every 8 minutes. Up to 8 players; be at the fire when it starts.`
        : 'Ten minutes, 1,000 credits each on the slot machine. Most credits at the end wins. Up to 20 players, from anywhere.'}
        Winner takes the pool; with 5 or more players, second gets 35%.</p>
      <label class="tr-field"><span>Starts</span><input type="datetime-local" id="tr-when" required value="${formValues?.when ?? local(soon)}" /></label>
      <label class="tr-field"><span>Buy-in</span><input type="number" id="tr-buyin" min="100" max="250000" step="100" required value="${escapeHtml(formValues?.buyIn ?? String(tourneys.buyIn))}" inputmode="numeric" /></label>
      <p class="small muted">At ${escapeHtml(roomById(casino.channelId)?.c.name ?? 'this fire')}. You're signed up when you set it up.</p>
      <button type="submit" class="btn">Set it up</button>
    </form>`;
  box.querySelector('#tr-form').onsubmit = submitTourney;
  if (typing) $(`#${typing}`)?.focus({ preventScroll: true });
  tickTourneys();
}

function tickTourneys() {
  for (const el of document.querySelectorAll('[data-tour-clock]')) el.textContent = clockText(Number(el.dataset.tourClock) - Date.now());
  const race = slotRace();
  const left = $('#race-clock');
  if (race && left) left.textContent = clockText(race.endsAt - Date.now());
  const lvl = $('#poker-tour-next');
  if (lvl && casino.table?.tournament) lvl.textContent = clockText(casino.table.tournament.levelAt - Date.now());
}
setInterval(() => { if (casinoOnScreen()) tickTourneys(); }, 1000);

async function submitTourney(e) {
  e.preventDefault();
  const startsAt = new Date($('#tr-when').value).getTime();
  const buyIn = Number($('#tr-buyin').value);
  tourneys.buyIn = buyIn;
  store.set('tourBuyIn', String(buyIn));
  try {
    await api(casinoApi('/tournaments'), { method: 'POST', body: { game: tourneys.game, channelId: casino.channelId, startsAt, buyIn } });
    toast(`${TOUR_NAMES[tourneys.game]} tournament set for ${whenText(startsAt)}.`);
  } catch (err) { toast(err.message); }
}

async function onTourneysClick(e) {
  const game = e.target.closest('[data-tour-game]');
  if (game) {
    tourneys.game = game.dataset.tourGame;
    return renderTourneys();
  }
  const b = e.target.closest('[data-tour]');
  if (!b) return;
  const id = Number(b.closest('[data-tour-id]').dataset.tourId);
  const t = tourList().find((x) => x.id === id);
  if (b.dataset.tour === 'go') return goToTourney(t);
  b.disabled = true;
  try {
    await api(casinoApi(`/tournaments/${id}`), { method: 'POST', body: { action: b.dataset.tour } });
  } catch (err) {
    b.disabled = false;
    toast(err.message);
  }
}

// ---- a slots race, on the Slots tab

/** The slots race you're in, while it's on. */
function slotRace() {
  return tourList().find((t) => t.game === 'slots' && t.state === 'running' && t.entrants.includes(state.me.id) && t.credits) ?? null;
}
function renderSlotRace() {
  const box = $('#slot-race');
  if (!box) return;
  const race = slotRace();
  box.classList.toggle('hidden', !race);
  if (race) {
    const ranked = Object.entries(race.credits).sort((a, b) => b[1] - a[1]);
    const place = ranked.findIndex(([id]) => Number(id) === state.me.id) + 1;
    box.innerHTML = `<b>Slots race</b><span><span id="race-clock" role="timer" aria-live="off">${clockText(race.endsAt - Date.now())}</span> left</span>
      <span>You're ${place} of ${ranked.length}</span><span class="small">Leading: ${escapeHtml(namesText([Number(ranked[0][0])]))} ${chipsText(ranked[0][1])}</span>`;
  }
  const led = $('#slot-credits');
  if (led) {
    led.previousElementSibling.textContent = race ? 'Credits' : 'Chips';
    led.textContent = chipsText(race ? race.credits[state.me.id] : casino.wallet?.chips);
  }
}

// ---- the winner at the fire

/** Who won a tournament at this fire in the last day. */
function fireChampionOf(channelId) {
  const s = roomById(channelId)?.s;
  if (!s) return null;
  loadTourneys(s.id);
  return tourList(s.id).filter((t) => t.state === 'done' && t.channelId === channelId && t.results[0]).sort((a, b) => b.endedAt - a.endedAt)[0] ?? null;
}
function tourSeatMark(wrap, id) {
  const champ = state.voice && fireChampionOf(state.voice.channelId);
  const has = !!champ && champ.winnerId === id;
  const el = wrap.querySelector('.seat-crown');
  if (!has) return el?.remove();
  if (!el) wrap.insertAdjacentHTML('beforeend', `<span class="seat-crown" title="Won the ${TOUR_NAMES[champ.game].toLowerCase()} tournament"><svg viewBox="0 0 30 18" aria-hidden="true"><path d="M2 16 4 4l6 6 5-9 5 9 6-6 2 12Z"/></svg><span class="sr-only">Tournament winner</span></span>`);
}
function fireChampion(ch) {
  const wrap = $('#fire-ring')?.parentElement;
  if (!wrap) return;
  const champ = ch && fireChampionOf(ch.id);
  let el = wrap.querySelector('.fire-champion');
  if (!champ) return el?.remove();
  if (!el) {
    el = document.createElement('div');
    el.className = 'fire-champion';
    wrap.append(el);
  }
  const day = new Date(champ.endedAt).toDateString() === new Date().toDateString() ? 'today' : new Date(champ.endedAt).toLocaleDateString(undefined, { weekday: 'long' });
  el.textContent = `${champ.winnerId === state.me.id ? 'You' : nameOf(champ.winnerId, 'Someone')} won ${day === 'today' ? "today's" : `${day}'s`} ${TOUR_NAMES[champ.game].toLowerCase()} · ${chipsText(champ.results[0].prize)}`;
}
