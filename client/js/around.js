// Around tonight (server/src/around.ts): under a hearth's fire card, who's up for a fire tonight
// and a button to say you are. The row shows three seats that fill with faces; once they're full,
// the rest of the hearth gets one alert.

/** When tonight ends on this device's clock: 5 in the morning, today's if it's still before then. */
function endOfTonight(at = new Date()) {
  const end = new Date(at);
  end.setHours(5, 0, 0, 0);
  if (end <= at) end.setDate(end.getDate() + 1);
  return end.getTime();
}

/** Who's around in a hearth, leaving out anyone whose night has ended since the list came. */
const aroundPeople = (s) => (s?.around?.people ?? []).filter((p) => p.until > Date.now() && s.members?.some((m) => m.id === p.id));

function aroundNames(s, ids) {
  const names = ids.map((id) => (id === state.me.id ? 'You' : nameOfPerson(s.members.find((m) => m.id === id))));
  if (names.length <= 2) return names.join(' and ');
  if (names.length === 3) return `${names[0]}, ${names[1]} and ${names[2]}`;
  return `${names[0]}, ${names[1]} and ${names.length - 2} others`;
}

function renderAround(s) {
  const box = $('#hearth-around');
  if (!s || isDm(s) || !s.around) { box.classList.add('hidden'); box.replaceChildren(); return; }
  box.classList.remove('hidden');
  const people = aroundPeople(s);
  const ids = people.map((p) => p.id);
  const mine = ids.includes(state.me.id);
  // You first, so the line reads "You and Ana".
  const shown = mine ? [state.me.id, ...ids.filter((id) => id !== state.me.id)] : ids;
  const need = Math.max(0, (s.around.alertAt ?? 3) - ids.length);

  const seats = document.createElement('span');
  seats.className = 'around-seats';
  seats.setAttribute('aria-hidden', 'true');
  for (let i = 0; i < 3; i++) {
    const id = shown[i];
    const seat = document.createElement('span');
    if (id == null) seat.className = 'around-seat open';
    else {
      const member = s.members.find((m) => m.id === id);
      seat.className = 'avatar xs around-seat';
      setAvatar(seat, nameOfPerson(member), avatarOf(id), id);
    }
    seats.append(seat);
  }
  if (shown.length > 3) {
    const more = document.createElement('span');
    more.className = 'around-more';
    more.textContent = `+${shown.length - 3}`;
    seats.append(more);
  }

  const text = document.createElement('span');
  text.className = 'around-text';
  const line = document.createElement('span');
  line.className = 'around-line';
  line.textContent = ids.length ? `${aroundNames(s, shown)} ${shown.length === 1 && mine ? 'are' : shown.length === 1 ? 'is' : 'are'} around tonight` : 'Up for a fire tonight?';
  text.append(line);
  if (need) {
    const sub = document.createElement('span');
    sub.className = 'around-sub';
    sub.textContent = need === 3 ? 'At 3 people, the hearth gets an alert.'
      : `${need === 1 ? 'One more' : 'Two more'} and the hearth gets an alert.`;
    text.append(sub);
  }

  const button = document.createElement('button');
  button.type = 'button';
  button.className = 'btn tiny-btn around-btn' + (mine ? ' secondary' : '');
  button.textContent = mine ? 'Not tonight' : "I'm around";
  button.onclick = () => setAround(s, !mine, button);

  box.replaceChildren(seats, text, button);
  box.classList.toggle('mine', mine);
}

async function setAround(s, on, button) {
  button.disabled = true;
  try {
    const around = await api(`/api/servers/${s.id}/around`, on ? { method: 'PUT', body: { until: endOfTonight() } } : { method: 'DELETE' });
    const current = state.servers.get(s.id);
    if (current) current.around = around;
    if (state.serverId === s.id) renderAround(current);
  } catch (err) {
    button.disabled = false;
    alertError(err);
  }
}

function onAroundEvent(ev) {
  const s = state.servers.get(ev.serverId);
  if (!s) return;
  s.around = ev.around;
  if (state.serverId === ev.serverId && !state.inDms) renderAround(s);
}

/** Enough people are around in a hearth you're in. */
function onAroundAlert(ev) {
  if (hushed()) return;
  toast(ev.text, { action: 'Open', onAction: () => { showView('chat'); selectServer(ev.serverId); }, timeout: 15000 });
  if (document.hidden && 'Notification' in window && Notification.permission === 'granted')
    new Notification(ev.text).onclick = () => { window.focus(); selectServer(ev.serverId); };
}

// A night can end while the app stays open, with nobody changing anything to send an update.
setInterval(() => {
  const s = state.servers.get(state.serverId);
  if (s?.around && !state.inDms && !document.hidden) keepFocus($('.sidebar'), () => renderAround(s));
}, 5 * 60_000);
