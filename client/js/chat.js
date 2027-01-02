// The chat itself: showing messages, the message box, and the modal windows.
// Part of Peiskos's client: plain scripts that index.html loads in order, sharing one global scope.
'use strict';

// ---------------------------------------------------------------- messages

const messagesEl = $('#messages');
const GROUP_WINDOW = 7 * 60 * 1000;

// The top of a room's history, once it's all loaded: what the room is, and for a thread the message it came from.
function historyStart() {
  const where = roomById(state.channelId);
  const server = where?.s;
  const ch = where?.c;
  if (!ch || !state.reachedStart) return null;
  const start = document.createElement('div');
  start.className = 'history-start';
  if (where.thread) {
    start.innerHTML = `<h2>${escapeHtml(ch.name)}</h2><div class="muted">A thread in #${escapeHtml(roomById(ch.parentId)?.c.name ?? 'a room')}</div>`;
    const p = state.threadParent;
    if (p?.deleted) start.insertAdjacentHTML('beforeend', '<p class="muted small">The message this thread started from was deleted.</p>');
    else if (p) start.append(messageCard(p, null, { onOpen: () => jumpTo(ch.parentId, p.id) }));
  } else start.innerHTML = isDm(server)
    ? `<h2>This is the beginning of ${server.group ? escapeHtml(dmTitle(server)) : `your conversation with ${escapeHtml(nameOfPerson(partner(server)))}`}</h2>`
    : `<h2>This is the beginning of ${escapeHtml(ch.name)}</h2>${ch.topic ? `<div class="muted">${escapeHtml(ch.topic)}</div>` : can(server, 'rooms') ? '<button type="button" class="link-btn" data-add-topic>Add a topic</button>' : ''}`;
  if (!isDm(server) && !where.thread) start.classList.add('with-view');
  // Nobody else here yet: the next step is getting friends in.
  if (!isDm(server) && !where.thread && (server.members?.length ?? 0) < 2) {
    start.insertAdjacentHTML('beforeend', '<div class="history-start-actions"><button type="button" class="btn" data-invite>Invite friends</button><span class="muted small">It\'s just you here so far.</span></div>');
    start.querySelector('[data-invite]').addEventListener('click', () => openInvites(server.id));
  }
  start.querySelector('[data-add-topic]')?.addEventListener('click', () => { openRoomSettings(ch); $('#room-topic')?.focus(); });
  return start;
}

// Where you're reading, noted while the list is on screen. On phones the room is hidden
// (display: none) behind the room list, and a hidden list can't be scrolled and reads as being at
// the top, so leaving a room, coming back, and scrolling while hidden all go through this.
const readingAt = { scrollTop: 0, atBottom: true };
// Whether the list is showing and back where you were: from the moment it shows until the resize
// observer below has put it back, it reads as being at the top.
let messagesShown = false;
const messagesLive = () => messagesShown && messagesEl.clientHeight > 0;
function readingSpot() {
  if (messagesLive()) {
    readingAt.scrollTop = messagesEl.scrollTop;
    readingAt.atBottom = messagesEl.scrollHeight - messagesEl.scrollTop - messagesEl.clientHeight < 80;
  }
  return { ...readingAt };
}
// Where the list was last put by the app itself, so a new message moving it isn't taken for a
// person scrolling away (which closes an open menu).
let placedAt = -1;
const scrolledByHand = () => Math.abs(messagesEl.scrollTop - placedAt) > 2;
/** Scrolls the messages to `top`, or to the newest with Infinity; a hidden list gets there once it shows. */
function scrollMessagesTo(top) {
  if (messagesLive()) {
    messagesEl.scrollTop = top === Infinity ? messagesEl.scrollHeight : top;
    placedAt = messagesEl.scrollTop;
    readingSpot();
  } else {
    readingAt.atBottom = top === Infinity;
    if (top !== Infinity) readingAt.scrollTop = top;
  }
}
/** For scrolling by where a message is (a jump, the "New" line): this spot wins over the one kept. */
function readingHere() {
  messagesShown = messagesEl.clientHeight > 0;
  readingSpot();
}
messagesEl.addEventListener('scroll', readingSpot, { passive: true });
// When the list changes size (the keyboard coming up, a longer message in the box, the room showing
// again), it stays at the newest if that's where you were, and otherwise where you were reading.
new ResizeObserver(() => {
  const shown = messagesEl.clientHeight > 0;
  if (shown && (!messagesShown || readingAt.atBottom)) {
    messagesEl.scrollTop = readingAt.atBottom && state.reachedEnd ? messagesEl.scrollHeight : readingAt.scrollTop;
    placedAt = messagesEl.scrollTop;
  }
  messagesShown = shown;
}).observe(messagesEl);

/** Whether two lists of messages would draw the same. */
function sameMessages(a, b) {
  return a.length === b.length && a.every((m, i) => JSON.stringify(m) === JSON.stringify(b[i]));
}

/** Notes what's selected in the messages by message and place in its text, and returns what selects it again after a redraw. */
function keepSelection() {
  const sel = getSelection();
  if (!sel || sel.isCollapsed || !messagesEl.contains(sel.anchorNode) || !messagesEl.contains(sel.focusNode)) return null;
  const spot = (node, offset) => {
    const el = node.nodeType === Node.ELEMENT_NODE ? node : node.parentElement;
    const text = el.closest('.line .content');
    const line = text?.closest('.line[data-id]');
    if (!line) return null;
    const before = document.createRange();
    before.selectNodeContents(text);
    before.setEnd(node, offset);
    return { id: line.dataset.id, at: before.toString().length };
  };
  const from = spot(sel.anchorNode, sel.anchorOffset);
  const to = spot(sel.focusNode, sel.focusOffset);
  if (!from || !to) return null;
  const find = ({ id, at }) => {
    const text = messagesEl.querySelector(`.line[data-id="${id}"] .content`);
    if (!text) return null;
    const walker = document.createTreeWalker(text, NodeFilter.SHOW_TEXT);
    let last = null;
    while (walker.nextNode()) {
      last = walker.currentNode;
      if (at <= last.length) return [last, at];
      at -= last.length;
    }
    return last && [last, last.length];
  };
  return () => {
    const a = find(from), b = find(to);
    if (a && b) sel.setBaseAndExtent(...a, ...b);
  };
}

function renderMessages({ stick = false } = {}) {
  const selectAgain = keepSelection();
  const { atBottom: nearBottom, scrollTop } = readingSpot();
  const frag = document.createDocumentFragment();
  const start = historyStart();
  if (start) frag.append(start);
  let prev = null;
  let body = null;
  for (const m of state.messages) {
    body = addMessageNodes(frag, m, prev, body);
    prev = m;
  }
  messagesEl.replaceChildren(frag);
  tailBody = body;
  selectAgain?.();
  reopenEdit();
  if (stick || (nearBottom && state.reachedEnd)) scrollMessagesTo(Infinity);
  else scrollMessagesTo(scrollTop);
  renderSeen();
  hideDeleting();
  renderOutbox();
}

// While a room's messages load: a few grey rows shaped like messages.
function showMessagePlaceholders() {
  const widths = [[22, 64], [18, 42], [26, 80, 36], [20, 55], [24, 70]];
  messagesEl.setAttribute('aria-busy', 'true');
  messagesEl.replaceChildren(...widths.map((lines) => {
    const row = document.createElement('div');
    row.className = 'skeleton-row';
    row.setAttribute('aria-hidden', 'true');
    row.innerHTML = `<span class="skeleton-avatar"></span><span class="skeleton-lines">${lines.map((w) => `<span style="width:${w}%"></span>`).join('')}</span>`;
    return row;
  }));
}

// The last author group's message column, so a new message can join it without a redraw.
let tailBody = null;

// Adds message m (and a day divider or a new author group when it needs one) after prev.
// body is prev's group column; returns m's.
const revealedBlocked = new Set();
const isBlocked = (userId) => !!state.me?.blockedIds?.includes(userId);
const hiddenByBlock = (m) => isBlocked(m.authorId) && !revealedBlocked.has(m.id);

function addMessageNodes(parent, m, prev, body) {
  let newGroup = false;
  if (!prev || new Date(prev.createdAt).toDateString() !== new Date(m.createdAt).toDateString()) {
    const d = document.createElement('div');
    d.className = 'day-divider';
    const label = document.createElement('span');
    label.textContent = longDay(new Date(m.createdAt));
    d.append(label);
    parent.append(d);
    newGroup = true;
  }
  if (state.newFrom != null && m.id > state.newFrom && (prev ? prev.id <= state.newFrom : state.reachedStart)) {
    const d = document.createElement('div');
    d.className = 'new-divider';
    d.innerHTML = '<span>New</span>';
    parent.append(d);
    newGroup = true;
  }
  // Someone you blocked: a folded line, without their name or picture, until you ask to see it.
  if (hiddenByBlock(m)) {
    const line = document.createElement('div');
    line.className = 'blocked-line';
    line.dataset.id = m.id;
    const show = document.createElement('button');
    show.type = 'button';
    show.textContent = 'Message from someone you blocked · Show';
    show.onclick = () => { revealedBlocked.add(m.id); renderMessages(); };
    line.append(show);
    parent.append(line);
    return null;
  }
  const grouped = !newGroup && body && prev && !hiddenByBlock(prev) && !m.replyTo && !m.forwarded && prev.authorId === m.authorId && m.createdAt - prev.createdAt < GROUP_WINDOW;
  if (!grouped) {
    const group = document.createElement('div');
    group.className = 'group' + (m.authorId === state.me.id ? ' mine' : '');
    const av = document.createElement('span');
    av.className = 'avatar lg';
    setAvatar(av, authorName(m), avatarOf(m.authorId, m.authorAvatar), m.authorId);
    body = document.createElement('div');
    const time = new Date(m.createdAt);
    const color = roleColor(state.servers.get(state.serverId), m.authorId);
    body.innerHTML = `<div class="head"><span class="author${color ? ` named" style="--name:${escapeHtml(color)}"` : '"'}>${escapeHtml(authorName(m))}</span>${m.authorBot ? '<span class="bot-tag">BOT</span>' : ''}
        <span class="time" title="${escapeHtml(fullDateTime(time))}">${escapeHtml(formatTime(time, { short: true }))}</span></div>`;
    // Their name and picture open their card.
    av.classList.add('opens-card');
    av.onclick = body.querySelector('.author').onclick = () => openPersonById(m.authorId);
    av.dataset.hoverUser = body.querySelector('.author').dataset.hoverUser = m.authorId;
    group.append(av, body);
    parent.append(group);
  }
  body.append(renderLine(m));
  return body;
}

// How many messages a room keeps in memory while you follow along at the bottom;
// older ones load again when you scroll up.
const KEEP_MESSAGES = 300;
// The most a room keeps on the page while you read back (or forward again). Past this, the far
// end is let go and loads again when you scroll that way, so a long read back through a busy
// room stays as quick, and as light on memory, as the first page.
const MOST_MESSAGES = KEEP_MESSAGES + 100;

/** A message's line on the page (or its folded line, from someone you blocked). */
const messageEl = (id) => messagesEl.querySelector(`:scope > .group > div > .line[data-id="${id}"], :scope > .blocked-line[data-id="${id}"]`);

/**
 * Shows a page of older messages above the ones on the page, without drawing those again.
 * Only the first group is redrawn along with them: its first message may now belong under
 * an older one, or under a date line of its own.
 */
function showOlder(older) {
  const had = state.messages.length;
  const first = messagesEl.querySelector(':scope > .group, :scope > .blocked-line');
  const redo = first?.classList.contains('group') ? first.querySelectorAll(':scope > div > .line').length : first ? 1 : 0;
  state.messages = [...older, ...state.messages];
  if (!redo || redo > had) return renderMessages();
  // The keyboard may be on a button in that group: it goes back to the same button afterwards.
  const held = first.contains(document.activeElement) ? document.activeElement : null;
  const heldLine = held?.closest('.line, .blocked-line');
  const heldAt = heldLine ? [heldLine.dataset.id, [...heldLine.querySelectorAll('button, a')].indexOf(held)] : null;
  while (first.previousSibling) first.previousSibling.remove();
  first.remove();
  const frag = document.createDocumentFragment();
  const start = historyStart();
  if (start) frag.append(start);
  let prev = null;
  let body = null;
  for (let i = 0; i < older.length + redo; i++) {
    body = addMessageNodes(frag, state.messages[i], prev, body);
    prev = state.messages[i];
  }
  messagesEl.prepend(frag);
  if (redo === had) tailBody = body; // that group was the last one too
  if (heldAt) messageEl(heldAt[0])?.querySelectorAll('button, a')[heldAt[1]]?.focus({ preventScroll: true });
  reopenEdit();
  renderSeen();
  hideDeleting();
}

/** Shows a page of newer messages below the ones on the page, without drawing those again. */
function showNewer(newer) {
  let prev = state.messages.at(-1);
  state.messages.push(...newer);
  if (!prev || (tailBody ? !tailBody.isConnected : !messageEl(prev.id))) return renderMessages();
  messagesEl.querySelector(':scope > .waiting-lines')?.remove();
  for (const m of newer) {
    tailBody = addMessageNodes(messagesEl, m, prev, tailBody);
    prev = m;
  }
  renderSeen();
  hideDeleting();
  renderOutbox();
}

/** Lets go of the newest messages past `keep`; they load again on the way back down. */
function dropNewest(keep) {
  if (state.messages.length <= keep) return;
  state.messages = state.messages.slice(0, keep);
  state.reachedEnd = false;
  const last = messageEl(state.messages.at(-1).id);
  if (!last) return renderMessages();
  const top = last.closest('.group') ?? last;
  while (top.nextSibling) top.nextSibling.remove();
  while (last.nextSibling) last.nextSibling.remove();
  tailBody = last.classList.contains('line') ? last.parentNode : null;
}

/** Lets go of the oldest messages past `keep`, staying where you are; they load again when you scroll up. */
function dropOldest(keep) {
  if (state.messages.length <= keep) return;
  state.messages = state.messages.slice(-keep);
  state.reachedStart = false;
  const first = messageEl(state.messages[0].id);
  if (!first) return renderMessages();
  const height = messagesEl.scrollHeight;
  const at = messagesEl.scrollTop;
  const top = first.closest('.group') ?? first;
  while (top.previousSibling) top.previousSibling.remove();
  while (first.previousElementSibling && !first.previousElementSibling.classList.contains('head')) first.previousElementSibling.remove();
  messagesEl.scrollTop = at - (height - messagesEl.scrollHeight);
}

// Shows a message that just arrived (already pushed to state.messages) without redrawing the others.
function appendMessage(m, { stick = false } = {}) {
  const nearBottom = readingSpot().atBottom;
  const prev = state.messages.at(-2);
  if (state.messages.length > KEEP_MESSAGES + 100 && (stick || nearBottom)) {
    state.messages = state.messages.slice(-KEEP_MESSAGES);
    state.reachedStart = false;
    return renderMessages({ stick: true });
  }
  if (!prev || !tailBody?.isConnected) return renderMessages({ stick });
  const groupBefore = tailBody;
  tailBody = addMessageNodes(messagesEl, m, prev, tailBody);
  // Someone else's new message eases in: the whole group when it starts one, otherwise just its line.
  const line = messagesEl.querySelector(`.line[data-id="${m.id}"]`);
  // Your own were already showing (faded) while sending, so they just settle in place.
  if (m.authorId !== state.me.id) (tailBody !== groupBefore ? line?.closest('.group') ?? line : line)?.classList.add('arrive');
  if (stick || nearBottom) return scrollMessagesTo(Infinity);
  if (!isBlocked(m.authorId)) arrivedBelow++;
  renderPresentBar();
}

// Redraws one message after an edit or a reaction.
/** Puts the edit box back after its message was drawn again. */
function reopenEdit() {
  if (!editing) return;
  const m = state.messages.find((x) => x.id === editing.id);
  const line = m && messagesEl.querySelector(`.line[data-id="${m.id}"]`);
  if (!line) {
    // Another room is showing, or this one is still loading: it's kept if you'd changed it.
    if (editing.ta.value === editing.was || (state.channelId === editing.room && state.messages.length && !editing.away)) editing = null;
    else editing.away = true;
    return;
  }
  if (line.contains(editing.ta)) return;
  const { ta } = editing;
  const focused = !editing.away && (document.activeElement === ta || !document.activeElement || document.activeElement === document.body);
  startEdit(m, line.querySelector('.content'), ta.value, focused);
  if (focused) editing.ta.setSelectionRange(ta.selectionStart, ta.selectionEnd);
}

function refreshLine(id) {
  const m = state.messages.find((x) => x.id === id);
  const old = messagesEl.querySelector(`.line[data-id="${id}"]`);
  if (!m || !old) return;
  const nearBottom = messagesEl.scrollHeight - messagesEl.scrollTop - messagesEl.clientHeight < 80;
  const line = renderLine(m);
  if (old.classList.contains('touched')) line.classList.add('touched');
  old.replaceWith(line);
  if (editing?.id === id) reopenEdit();
  if (nearBottom) messagesEl.scrollTop = messagesEl.scrollHeight;
}

function renderLine(m) {
  const el = document.createElement('div');
  el.className = 'line' + (m.pinnedAt ? ' pinned' : '');
  el.dataset.id = m.id;
  el.title = clockTime(new Date(m.createdAt));
  if (m.authorId !== state.me.id && mentionsMe(m)) el.classList.add('mentions-me');
  if (m.pinnedAt) el.insertAdjacentHTML('beforeend', `<span class="pin-mark" title="Pinned">${PIN_ICON}</span>`);
  if (m.capsule) el.append(renderCapsuleBanner(m));
  if (m.forwarded) el.append(renderForwarded(m.forwarded));
  if (m.replyTo) el.append(renderReplyQuote(m.replyTo));
  const content = document.createElement('div');
  content.className = 'content' + (isJumbo(m.content) ? ' jumbo' : '');
  content.innerHTML = formatContent(m.content);
  if (m.editedAt) {
    const edited = document.createElement('button');
    edited.type = 'button';
    edited.className = 'edited';
    edited.textContent = '(edited)';
    edited.title = `Edited ${fullDateTime(new Date(m.editedAt))}. See earlier versions.`;
    edited.onclick = () => openEditHistory(m);
    content.append(' ', edited);
  }
  // A call invite shows as its card; the words are for older apps and the conversation list.
  if ((!m.content && !m.editedAt) || m.callInvite) content.classList.add('hidden');
  el.append(content);
  if (m.sticker) el.append(renderSticker(m.sticker));
  if (m.poll) el.append(renderPoll(m));
  if (m.list) el.append(renderList(m));
  if (m.live) el.append(renderLiveCard(m));
  if (m.puzzle) el.append(renderPuzzleCard(m));
  if (m.callInvite) el.append(renderCallInvite(m));
  if (m.attachments?.length) el.append(renderAttachments(m.attachments));
  if (m.embeds?.length) el.append(renderEmbeds(m));
  if (m.thread) el.append(renderThreadChip(m.thread));
  if (m.reactions?.length) el.append(renderReactions(m));

  const actions = document.createElement('div');
  actions.className = 'actions';
  const reactBtn = iconButton('', 'Add reaction', (e) => openEmojiPicker(e.currentTarget, m));
  reactBtn.append(iconNode(SMILE_ICON));
  const replyBtn = iconButton('', 'Reply', () => setReply(m));
  replyBtn.append(iconNode(REPLY_ICON));
  actions.append(reactBtn, replyBtn);
  if (m.authorId === state.me.id && !m.poll && !m.list && !m.forwarded && !m.live && !m.capsule && !m.puzzle && !m.callInvite) actions.append(iconButton('Edit', 'Edit message', () => startEdit(m, content)));
  const more = iconButton('', 'More', (e) => openMessageMenu(e.currentTarget, m));
  more.append(iconNode(MORE_ICON));
  more.setAttribute('aria-haspopup', 'menu');
  actions.append(more);
  el.append(actions);
  return el;
}

// The message being edited, kept outside the page so redrawing the list (someone reacted, a room
// changed) puts the edit box back with what you'd typed instead of throwing it away.
// A changed one also waits while you look at another room.
let editing = null; // { id, ta, was, room, away }

function startEdit(m, contentEl, value = emojiToNames(m.content), focus = true) {
  const ta = document.createElement('textarea');
  ta.className = 'edit';
  ta.value = value;
  editing = { id: m.id, ta, was: emojiToNames(m.content), room: state.channelId };
  // Grows with what's in it (a long message wraps onto many lines), up to half the window.
  const fit = () => { ta.style.height = 'auto'; ta.style.height = `${Math.min(ta.scrollHeight + 4, Math.max(120, pageHeight() * 0.5))}px`; };
  ta.rows = 1;
  ta.addEventListener('input', fit);
  const hint = document.createElement('div');
  hint.className = 'edit-hint small muted';
  if (returnIsNewLine()) hint.append(editButton('Save', () => save()), editButton('Cancel', () => done(), 'secondary'));
  else hint.textContent = 'Enter to save · Esc to cancel';
  contentEl.replaceWith(ta);
  ta.after(hint);
  fit();
  if (focus) ta.focus();
  const done = () => {
    editing = null;
    renderMessages();
  };
  const save = () => {
    const content = namesToEmoji(ta.value.trim());
    if (!content && !m.attachments?.length && !m.sticker) return confirmDelete(m);
    // The new text shows at once; if the server turns it down, the old text comes back.
    const before = { content: m.content, editedAt: m.editedAt };
    if (content !== m.content) {
      Object.assign(m, { content, editedAt: m.editedAt ?? Date.now() });
      api(`/api/messages/${m.id}`, { method: 'PATCH', body: { content } }).catch((err) => {
        Object.assign(m, before);
        refreshLine(m.id);
        alertError(err);
      });
    }
    done();
  };
  ta.onkeydown = (e) => {
    if (e.key === 'Escape') return done();
    if (returnSends(e)) { e.preventDefault(); save(); }
  };
}
function editButton(text, onclick, kind = '') {
  return Object.assign(document.createElement('button'), { type: 'button', className: `btn tiny-btn ${kind}`.trim(), textContent: text, onclick });
}

// Your own messages go at once, with a few seconds to undo; anyone else's still asks first.
const deleting = new Set();
function hideDeleting() {
  for (const id of deleting) messagesEl.querySelector(`.line[data-id="${id}"]`)?.classList.add('deleting');
}
function confirmDelete(m) {
  if (m.authorId === state.me.id) {
    deleting.add(m.id);
    hideDeleting();
    let undone = false;
    const go = () => {
      if (undone || !deleting.delete(m.id)) return;
      api(`/api/messages/${m.id}`, { method: 'DELETE' }).catch((err) => {
        messagesEl.querySelector(`.line[data-id="${m.id}"]`)?.classList.remove('deleting');
        alertError(err);
      });
    };
    const timer = setTimeout(go, 6000);
    // Leaving the page before then still deletes it.
    addEventListener('pagehide', go, { once: true });
    toast('Message deleted.', {
      action: 'Undo', timeout: 6000,
      onAction: () => {
        undone = true;
        clearTimeout(timer);
        deleting.delete(m.id);
        messagesEl.querySelector(`.line[data-id="${m.id}"]`)?.classList.remove('deleting');
      },
    });
    return;
  }
  modal(`<h2>Delete message</h2><p>Are you sure you want to delete this message?</p>
    <div class="modal-row"><button class="btn secondary" data-close>Cancel</button><button class="btn danger sure" id="confirm-del">Delete</button></div>`);
  $('#confirm-del').onclick = async () => {
    closeModal();
    await api(`/api/messages/${m.id}`, { method: 'DELETE' }).catch(alertError);
  };
}

// Phones can't hover, so tapping a message shows its buttons.
messagesEl.addEventListener('click', (e) => {
  if (!isPhone() || e.target.closest('button, a, textarea, input, .att-image, .spoiler, .att-spoiler')) return;
  const line = e.target.closest('.line');
  messagesEl.querySelectorAll('.line.touched').forEach((l) => l !== line && l.classList.remove('touched'));
  line?.classList.toggle('touched');
  line?.classList.toggle('actions-in', line.getBoundingClientRect().top - messagesEl.getBoundingClientRect().top < 18);
});

// A message's buttons sit just above it; on the top message in view they go inside it instead,
// where the room header can't cover them.
messagesEl.addEventListener('mouseover', (e) => {
  const line = e.target.closest('.line');
  if (!line || line.contains(e.relatedTarget)) return;
  line.classList.toggle('actions-in', line.getBoundingClientRect().top - messagesEl.getBoundingClientRect().top < 18);
});

messagesEl.addEventListener('scroll', () => {
  updateUnreadBar();
  if (messagesEl.scrollHeight - messagesEl.scrollTop - messagesEl.clientHeight < 200) loadNewer();
});
messagesEl.addEventListener('scroll', async () => {
  if (messagesEl.scrollTop > 100 || state.reachedStart || state.loadingOlder || !state.messages.length) return;
  state.loadingOlder = true;
  const channelId = state.channelId;
  const spinner = document.createElement('div');
  spinner.className = 'older-spinner';
  spinner.setAttribute('aria-label', 'Loading older messages');
  messagesEl.prepend(spinner);
  try {
    const older = await api(`/api/channels/${channelId}/messages?limit=50&before=${state.messages[0].id}`);
    if (channelId !== state.channelId) return;
    spinner.remove();
    // What you were reading stays where it is: the first message that was here marks the spot
    // (it can lose its date line or its author's name to the older ones, so heights alone would be off).
    const markId = state.messages[0].id;
    const markTop = messageEl(markId)?.getBoundingClientRect().top;
    const prevHeight = messagesEl.scrollHeight;
    const at = messagesEl.scrollTop;
    state.reachedStart = older.length < 50;
    showOlder(older);
    const nowTop = markTop == null ? null : messageEl(markId)?.getBoundingClientRect().top;
    messagesEl.scrollTop = nowTop == null ? messagesEl.scrollHeight - prevHeight + at : messagesEl.scrollTop + nowTop - markTop;
    // Far enough back, the newest end is let go: "Jump to present" takes you there again.
    dropNewest(MOST_MESSAGES);
    renderPresentBar();
  } finally {
    spinner.remove();
    state.loadingOlder = false;
  }
});

// ---------------------------------------------------------------- composer & typing

const input = $('#composer-input');
// A phone's keyboard has no Shift+Enter, so its Return starts a new line and the button sends.
// By the screen's short side, so a phone turned sideways still counts and a tablet doesn't.
const returnIsNewLine = () => matchMedia('(pointer: coarse)').matches && Math.min(window.screen.width, window.screen.height) <= 500;
/** Whether this key press sends (or saves) what's typed. Ctrl or Cmd with Enter always does. */
const returnSends = (e) => e.key === 'Enter' && !e.shiftKey && !e.isComposing && (e.ctrlKey || e.metaKey || !returnIsNewLine());
let lastTypingSent = 0;

async function sendComposer() {
  const content = namesToEmoji(input.value.trim());
  const channelId = state.channelId;
  const files = state.pending;
  const replyTo = state.replyTo;
  if ((!content && !files.length) || !channelId) return;
  if ((slowWaits.get(channelId) ?? 0) > Date.now()) return renderSlowNote(); // slow mode: what you typed stays put
  if (files.some((p) => p.error)) return notice('Remove the files that failed to upload first.');
  if (content.length > 4000) return notice('Messages can be at most 4000 characters. Paste long text and it goes up as a file instead.');
  input.value = '';
  haptic();
  autosize();
  clearDraft(channelId);
  state.pending = [];
  renderPending();
  setReply(null);
  // Put everything back so nothing is lost (if you're still in that room and haven't started typing again).
  const putBack = (err, unsentFiles = files) => {
    if (state.channelId === channelId) {
      if (!input.value) { input.value = emojiToNames(content); autosize(); }
      state.pending = unsentFiles.concat(state.pending);
      renderPending();
      if (replyTo && !state.replyTo) setReply(replyTo);
    } else {
      addToTray(channelId, unsentFiles, replyTo);
      if (content && !store.get(draftKey(channelId))) { store.set(draftKey(channelId), emojiToNames(content)); syncDraftSoon(channelId); }
    }
    alertError(err);
  };
  try {
    const uploaded = await Promise.all(files.map((p) => p.done));
    const attachmentIds = uploaded.map((a) => a.id);
    const spoilerIds = uploaded.filter((a, i) => files[i].spoiler).map((a) => a.id);
    const descriptions = Object.fromEntries(uploaded.map((a, i) => [a.id, files[i].alt?.trim()]).filter(([, d]) => d));
    // Turned down by the server after it went out: the files are already uploaded, so they come back as they are.
    await sendMessage(channelId, { content, attachmentIds, spoilerIds, descriptions, replyTo: replyTo?.id }, (err) => putBack(err));
    // Their previews are let go once the message is surely sent (or was put back and is still in use).
    setTimeout(() => files.forEach((p) => p.previewUrl && !isAttached(p) && URL.revokeObjectURL(p.previewUrl)), 30000);
  } catch (err) {
    putBack(err);
  }
  lastTypingSent = 0;
  input.focus();
}

// @mention suggestions: typing @ lists matching people in this burrow; Tab or Enter fills in the
// highlighted one, arrows move, Esc closes, and tapping a name works on phones.
const mentionBox = $('#mention-box');
let mention = null; // { start, matches, index } while the list is open

function updateMentions() {
  const s = state.servers.get(state.serverId);
  const before = input.value.slice(0, input.selectionStart);
  const caret = input.selectionStart === input.selectionEnd;
  const pingable = s && !isDm(s) && can(s, 'everyone');
  // Role names can have spaces: "@Real G" keeps the list open while it's the start of a role's name.
  const roleHit = caret && pingable && /(^|\s)@([^@\n]{1,32})$/.exec(before);
  const spaced = roleHit && /\s/.test(roleHit[2]) && (s.roles ?? []).some((r) => r.name.toLowerCase().startsWith(roleHit[2].toLowerCase()));
  const hit = spaced ? roleHit : caret && /(^|\s)@([\w.-]*)$/.exec(before);
  if (!s || !hit) return closeMentions();
  const q = hit[2].toLowerCase();
  const people = spaced ? [] : s.members
    .filter((m) => m.id !== state.me.id && !m.deleted && (m.username.toLowerCase().includes(q) || nameOfPerson(m).toLowerCase().includes(q)))
    .sort((a, b) => b.username.toLowerCase().startsWith(q) - a.username.toLowerCase().startsWith(q)
      || !!b.online - !!a.online || nameOfPerson(a).localeCompare(nameOfPerson(b)));
  // People allowed to can ping everyone, everyone online, or a role.
  const groups = pingable ? [
    { username: 'everyone', ping: 'Everyone who can see this room' },
    { username: 'here', ping: "Everyone who's online now" },
    ...(s.roles ?? []).map((r) => ({ username: r.name, ping: 'Everyone with this role', color: r.color })),
  ].filter((g) => g.username.toLowerCase().startsWith(q)) : [];
  const matches = [...people.slice(0, 8 - Math.min(groups.length, 3)), ...groups.slice(0, 3)];
  if (!matches.length) return closeMentions();
  mention = { start: before.length - hit[2].length - 1, matches, index: 0 };
  renderMentions();
}

function renderMentions() {
  mentionBox.replaceChildren(...mention.matches.map((m, i) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'mention-option' + (i === mention.index ? ' active' : '');
    const av = document.createElement('span');
    av.className = 'avatar xs';
    if (m.ping) {
      av.classList.add('ping-avatar');
      av.textContent = '@';
      if (m.color) av.style.background = m.color;
    } else setAvatar(av, m.displayName || m.username, avatarOf(m.id, m.avatar), m.id);
    const name = document.createElement('span');
    name.textContent = m.ping ? m.username : nameOfPerson(m);
    b.append(av, name);
    if (!m.ping && nameOfPerson(m) !== m.username) b.insertAdjacentHTML('beforeend', `<span class="small muted">@${escapeHtml(m.username)}</span>`);
    if (m.ping) b.insertAdjacentHTML('beforeend', `<span class="small muted">${escapeHtml(m.ping)}</span>`);
    b.onpointerdown = (e) => e.preventDefault(); // keep the keyboard up
    b.onclick = () => { mention.index = i; completeMention(); };
    return b;
  }));
  mentionBox.classList.remove('hidden');
}

// On iPhones a tap moves focus off the message box (and drops the keyboard) before its click
// arrives, so the list closes on blur and the click lands on nothing. Picking on touchend, with
// its default cancelled, keeps focus in the box and skips that late click. A finger that scrolled
// the list doesn't pick.
function tapToPick(box, pick) {
  let start = null;
  box.addEventListener('touchstart', (e) => { start = e.touches.length === 1 ? e.touches[0] : null; }, { passive: true });
  box.addEventListener('touchmove', (e) => {
    const t = e.touches[0];
    if (start && Math.hypot(t.clientX - start.clientX, t.clientY - start.clientY) > 10) start = null;
  }, { passive: true });
  box.addEventListener('touchend', (e) => {
    const b = e.target.closest('.mention-option');
    if (!start || !b || !e.cancelable) return;
    start = null;
    e.preventDefault();
    pick([...box.children].indexOf(b));
  });
}
tapToPick(mentionBox, (i) => { if (mention) { mention.index = i; completeMention(); } });

function completeMention() {
  const m = mention.matches[mention.index];
  const after = input.value.slice(input.selectionStart).replace(/^[\w.-]*\s?/, '');
  if (m.ping && m.username !== 'everyone' && m.username !== 'here') toast(`Everyone with the ${m.username} role will be notified.`);
  const text = `${input.value.slice(0, mention.start)}@${m.username} `;
  input.value = text + after;
  input.setSelectionRange(text.length, text.length);
  closeMentions();
  autosize();
  input.focus();
}

function closeMentions() {
  mention = null;
  mentionBox.classList.add('hidden');
}

// Returns true when the key was for the suggestion list.
function mentionKey(e) {
  if (!mention || e.isComposing) return false;
  const n = mention.matches.length;
  if (e.key === 'Tab' || (e.key === 'Enter' && !e.shiftKey)) completeMention();
  else if (e.key === 'ArrowDown') { mention.index = (mention.index + 1) % n; renderMentions(); }
  else if (e.key === 'ArrowUp') { mention.index = (mention.index + n - 1) % n; renderMentions(); }
  else if (e.key === 'Escape') closeMentions();
  else return false;
  e.preventDefault();
  return true;
}

input.addEventListener('click', updateMentions);
input.addEventListener('blur', closeMentions);

$('#composer').addEventListener('submit', (e) => { e.preventDefault(); if (recording) finishRecording(true); else sendComposer(); });

input.addEventListener('keydown', (e) => {
  if (mentionKey(e)) return;
  if (e.key === 'Escape' && state.replyTo) {
    setReply(null);
  } else if (returnSends(e)) {
    e.preventDefault();
    sendComposer();
  } else if (e.key === 'ArrowUp' && !input.value) {
    const mine = [...state.messages].reverse().find((m) => m.authorId === state.me.id);
    const el = mine && messagesEl.querySelector(`.line[data-id="${mine.id}"] .content`);
    if (el) { e.preventDefault(); startEdit(mine, el); }
  }
});

input.addEventListener('input', () => {
  autosize();
  updateMentions();
  saveDraftSoon();
  if (Date.now() - lastTypingSent > 3000 && input.value && state.ws?.readyState === WebSocket.OPEN) {
    lastTypingSent = Date.now();
    state.ws.send(JSON.stringify({ type: 'typing', channelId: state.channelId }));
  }
});

// Grows the message box with what's typed. While the box is hidden (another screen is showing)
// there's nothing to measure, so it goes back to its CSS size instead of being squashed to 0px.
function autosize() {
  input.style.height = 'auto';
  if (input.value && input.scrollHeight) input.style.height = input.scrollHeight + 'px';
  else input.style.height = '';
}

function showTyping(channelId, username) {
  let m = state.typing.get(channelId);
  if (!m) state.typing.set(channelId, (m = new Map()));
  clearTimeout(m.get(username));
  m.set(username, setTimeout(() => clearTyping(channelId, username), 5000));
  renderTyping();
}

function clearTyping(channelId, username) {
  const m = state.typing.get(channelId);
  if (!m?.has(username)) return;
  clearTimeout(m.get(username));
  m.delete(username);
  renderTyping();
}

function renderTyping() {
  const names = [...(state.typing.get(state.channelId)?.keys() ?? [])];
  $('#typing').textContent =
    names.length === 0 ? '' :
    names.length === 1 ? `${names[0]} is typing…` :
    names.length <= 3 ? `${names.join(', ')} are typing…` : 'Several people are typing…';
}

// ---------------------------------------------------------------- modals

let onModalClose = null; // run once when the open modal goes away, however it's closed
function modal(html, kind = '') {
  const closing = onModalClose;
  onModalClose = null;
  closing?.();
  const wasOpen = !$('#modal').classList.contains('hidden');
  // A person's card or another sheet leaves any settings page behind.
  if (/\bsheet\b/.test(kind)) settingsFrame = null;
  if (settingsFrame) {
    html = settingsFrameHtml() + `<div class="settings-pane">${html}</div>`;
    kind = `${kind} side-tabs`;
  }
  // Whatever had focus before the dialog opened gets it back when it closes (a dialog replacing
  // another keeps the first one's opener).
  if ($('#modal').classList.contains('hidden')) modalOpener = document.activeElement;
  placeLayer('#modal');
  resetSheet();
  $('#modal-card').className = 'modal-card' + (kind ? ' ' + kind : '');
  $('#modal-card').innerHTML = `<button type="button" class="icon-btn modal-x" data-close title="Close (Esc)" aria-label="Close">×</button>` + html;
  $('#modal').classList.remove('hidden');
  $('#modal-card').querySelectorAll('[data-close]').forEach((b) => (b.onclick = closeModal));
  if (settingsFrame) { wireSettingsFrame(); addSettingsSearch(); }
  // Screen readers name the dialog by its heading.
  const name = $('#modal-card').querySelector('h2')?.textContent.trim() || 'Dialog';
  $('#modal').setAttribute('aria-label', name);
  // The card is one element for every dialog, so it keeps the last one's scroll. A new dialog
  // starts at the top; one redrawn after a press (buying a pet, say) stays where it was.
  const key = `${name}|${kind}|${settingsFrame?.active ?? ''}`;
  if (!wasOpen || key !== modalKey) $('#modal-card').scrollTop = 0;
  modalKey = key;
  // Focus moves into the dialog: its first field you can see (a hidden picture upload doesn't
  // count), or else its close button, so keyboards and screen readers start inside it. A field
  // further down than the dialog shows is left alone, so the dialog doesn't open part way down.
  const scope = settingsFrame ? $('#modal-card .settings-pane') : $('#modal-card');
  const field = [...scope.querySelectorAll('input, select, textarea')].find((el) => el.type !== 'file' && !el.disabled && el.getClientRects().length);
  const card = $('#modal-card').getBoundingClientRect();
  const at = field?.getBoundingClientRect();
  // On a phone, a box that's already filled in (a room's name in its settings) isn't what you came to
  // type in, and the keyboard would cover half the dialog.
  const filledIn = isPhone() && field?.matches('input, textarea') && field.value;
  const inView = at && !filledIn && at.top >= card.top && at.bottom <= card.bottom;
  (inView ? field : $('#modal-card .modal-x'))?.focus({ preventScroll: true });
}
let modalOpener = null;
let modalKey = '';
function resetSheet() {
  $('#modal').classList.remove('sheet-closing');
  $('#modal').style.removeProperty('--sheet-drag');
  $('#modal-card').style.transform = '';
}

// ---- settings pages: sections down the side, the chosen one beside them. Each section is a page
// that opens with modal() as before; while the frame is up, modal() puts it inside the frame.
// Items: { id, label, group, count, run, action, danger }. An `action` item does something (a
// menu, leaving) without becoming the page shown.
let settingsFrame = null;
function openSettingsFrame(title, items, first) {
  settingsFrame = { title, items: items.filter(Boolean), active: null };
  if (first && settingsFrame.items.some((i) => i.id === first)) showSettingsSection(first);
  // Phones start at the list of sections, like a phone's own settings; computers open the first one.
  else if (isPhone()) showSettingsList();
  else showSettingsSection(settingsFrame.items.find((i) => !i.action).id);
}
function showSettingsList() {
  settingsFrame.active = null;
  modal('', 'settings-list');
}
function showSettingsSection(id) {
  const item = settingsFrame?.items.find((i) => i.id === id);
  if (!item) return;
  if (!item.action) settingsFrame.active = id;
  item.run();
}
function settingsFrameHtml() {
  let group = null;
  const rows = settingsFrame.items.map((i) => {
    const heading = i.group !== group ? `<span class="nav-group">${escapeHtml(i.group ?? '')}</span>` : '';
    group = i.group;
    return `${heading}<button type="button" role="tab" data-section="${i.id}" aria-selected="${i.id === settingsFrame.active}"${i.keywords ? ` data-keywords="${escapeHtml(i.keywords)}"` : ''}${i.danger ? ' class="danger-item"' : ''}${i.action === 'menu' ? ' aria-haspopup="menu"' : ''}>${escapeHtml(i.label)}${i.count ? `<span class="count">${i.count}</span>` : ''}${i.value ? `<span class="nav-value">${escapeHtml(i.value)}</span>` : ''}</button>`;
  });
  return `<h2 class="frame-title">${escapeHtml(settingsFrame.title)}</h2><nav class="tabs" role="tablist" aria-label="${escapeHtml(settingsFrame.title)}">${rows.join('')}</nav>`;
}
function wireSettingsFrame() {
  for (const b of $('#modal-card').querySelectorAll('[data-section]')) {
    const item = settingsFrame.items.find((i) => i.id === b.dataset.section);
    b.onclick = async () => { if (item.action || await mayDiscard()) showSettingsSection(item.id); };
  }
  // On phones a section has a way back to the list.
  if (settingsFrame.active && isPhone()) {
    const back = document.createElement('button');
    back.type = 'button';
    back.className = 'link-btn settings-back';
    back.textContent = `‹ ${settingsFrame.title}`;
    back.onclick = async () => { if (await mayDiscard()) showSettingsList(); };
    $('#modal-card .settings-pane').prepend(back);
  }
}
// ---- searching a settings page. The sections down the side narrow to the ones that match. On a
// page that holds all its sections at once (Your account), the matching settings themselves show,
// from every section together. `onClear` puts that page back the way it was.
function addSettingsSearch(onClear) {
  const card = $('#modal-card');
  const nav = card.querySelector(':scope > .tabs');
  if (!nav || card.querySelector(':scope > .settings-search')) return;
  const box = document.createElement('input');
  box.type = 'search';
  box.className = 'settings-search';
  box.placeholder = 'Search settings';
  box.setAttribute('aria-label', 'Search settings');
  box.autocomplete = 'off';
  nav.before(box);
  // A section's settings come in blocks, each starting at a heading.
  const panes = [...card.querySelectorAll(':scope > [data-pane]')];
  const blocks = panes.flatMap((pane) => {
    const out = [];
    for (const el of pane.children) {
      if (el.tagName === 'H3' || !out.length) out.push({ pane, els: [] });
      out.at(-1).els.push(el);
    }
    return out;
  });
  const tabs = [...nav.querySelectorAll('[role="tab"]')];
  const labelOf = (pane) => tabs.find((t) => t.dataset.tab === pane.dataset.pane)?.textContent ?? '';
  const run = () => {
    const words = box.value.toLowerCase().split(/\s+/).filter(Boolean);
    const hits = (text) => words.every((w) => text.toLowerCase().includes(w));
    card.classList.toggle('searching', words.length > 0);
    nav.querySelector('.settings-none')?.remove();
    if (!words.length) {
      for (const el of card.querySelectorAll('.search-miss')) el.classList.remove('search-miss');
      for (const t of tabs) t.hidden = false;
      for (const g of nav.querySelectorAll('.nav-group')) g.hidden = false;
      onClear?.();
      return;
    }
    for (const el of card.querySelectorAll('.search-miss')) el.classList.remove('search-miss');
    const found = new Set();
    for (const b of blocks) {
      // A matching heading (or section name) shows its whole block; otherwise just the matching
      // rows, each with the note under it, and the heading above them.
      const whole = hits(`${labelOf(b.pane)} ${b.els[0].tagName === 'H3' ? b.els[0].textContent : ''}`);
      const shown = whole ? new Set(b.els.filter((el) => el.tagName !== 'H3')) : filterRows(b.els.filter((el) => el.tagName !== 'H3'), hits);
      for (const el of b.els) if (el.tagName !== 'H3') el.classList.toggle('search-miss', !shown.has(el));
      const any = shown.size > 0;
      if (b.els[0].tagName === 'H3') b.els[0].classList.toggle('search-miss', !any);
      if (any) found.add(b.pane);
    }
    for (const p of panes) p.classList.toggle('hidden', !found.has(p));
    for (const t of tabs) {
      const pane = panes.find((p) => p.dataset.pane === t.dataset.tab);
      t.hidden = !(pane ? found.has(pane) : hits(`${t.textContent} ${t.dataset.keywords ?? ''}`));
      if (pane) t.setAttribute('aria-selected', 'false');
    }
    // Group headings with nothing left under them go too.
    for (const g of nav.querySelectorAll('.nav-group')) {
      let next = g.nextElementSibling, any = false;
      for (; next && !next.classList.contains('nav-group'); next = next.nextElementSibling) if (!next.hidden) any = true;
      g.hidden = !any;
    }
    if (!tabs.some((t) => !t.hidden)) {
      const none = document.createElement('p');
      none.className = 'settings-none small muted';
      none.textContent = `Nothing matches "${box.value.trim()}".`;
      nav.append(none);
    }
  };
  box.oninput = run;
  // Picking a section while searching ends the search, then shows that section.
  nav.addEventListener('click', () => { if (box.value) { box.value = ''; run(); } }, true);
  box.onkeydown = (e) => {
    if (e.key === 'Escape' && box.value) { e.stopPropagation(); box.value = ''; run(); }
    if (e.key === 'Enter') tabs.find((t) => !t.hidden)?.click();
  };
}

// The rows that match, out of a run of settings: a row's note comes with it (and a matching note
// brings its row), and a box of rows that matches is searched row by row inside.
function filterRows(els, hits) {
  const shown = new Set();
  const isNote = (el) => el.matches('.small.muted, span.small, p.small');
  els.forEach((el, i) => {
    if (!hits(el.textContent)) return;
    shown.add(el);
    if (isNote(el)) {
      // The setting this note is about: the nearest row above it.
      for (let j = i - 1; j >= 0; j--) if (els[j].matches('label, .check')) { shown.add(els[j]); break; }
    }
    else if (els[i + 1] && isNote(els[i + 1])) shown.add(els[i + 1]);
    const kids = [...el.children];
    if (/^(DIV|FORM|SECTION|FIELDSET)$/.test(el.tagName) && kids.length > 1 && !el.matches('.check, .modal-row')) {
      const inner = filterRows(kids, hits);
      for (const k of kids) k.classList.toggle('search-miss', !inner.has(k));
    }
  });
  return shown;
}

// Something closing fades away: a copy of it, with no ids and no clicks, plays the exit while the
// real one is already gone, so nothing that checks whether it's open has to wait.
function fadeOut(el, kind = 'layer') {
  if (!el || el.classList.contains('hidden') || matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  const ghost = el.cloneNode(true);
  ghost.removeAttribute('id');
  ghost.querySelectorAll('[id]').forEach((n) => n.removeAttribute('id'));
  ghost.setAttribute('aria-hidden', 'true');
  ghost.inert = true;
  ghost.classList.add('leaving', `leaving-${kind}`);
  el.after(ghost);
  setTimeout(() => ghost.remove(), 200);
}

function closeModal() {
  const wasOpen = !$('#modal').classList.contains('hidden');
  settingsFrame = null;
  typedIn.clear();
  // A sheet swiped away has already slid off, so it doesn't fade out a second time.
  if (!$('#modal').classList.contains('sheet-closing')) fadeOut($('#modal'));
  $('#modal').classList.add('hidden');
  resetSheet();
  const closing = onModalClose;
  onModalClose = null;
  closing?.();
  const opener = modalOpener;
  modalOpener = null;
  if (wasOpen && opener?.isConnected && opener !== document.body && opener.getClientRects().length && !opener.closest('#modal')) opener.focus({ preventScroll: true });
}

// What you've typed in the open dialog's form: each box, and what it held before. Clicking outside,
// pulling a sheet down and Escape are easy to do by accident, so with something typed they ask first.
// Cancel, × and the form's own button close it as they are.
const typedIn = new Map();
$('#modal-card').addEventListener('beforeinput', (e) => {
  const el = e.target;
  if (!el.matches('textarea, input:not([type="search"])') || !el.form?.querySelector('[type="submit"]') || typedIn.has(el)) return;
  typedIn.set(el, el.value);
});
// A settings page stays open once it's saved.
$('#modal-card').addEventListener('submit', () => { if (settingsFrame) typedIn.clear(); });
const unsavedText = () => [...typedIn].some(([el, was]) => el.isConnected && el.value !== was);
const mayDiscard = async () => !unsavedText() || ask({ title: 'Discard what you typed?', ok: 'Discard', cancel: 'Keep writing', danger: true });
/** Closes the dialog, asking first if that would lose something typed. Says whether it closed. */
async function leaveModal() {
  if (!(await mayDiscard())) return false;
  closeModal();
  return true;
}
// Dragging out of a box to select its text ends with a click out here; only a press that started here counts.
let pressedOutside = false;
$('#modal').addEventListener('pointerdown', (e) => { pressedOutside = e.target.id === 'modal'; });
$('#modal').addEventListener('click', (e) => { if (e.target.id === 'modal' && pressedOutside) leaveModal(); });
onDocs('keydown', (e) => { if (e.key === 'Escape' && !$('#modal').classList.contains('hidden')) leaveModal(); });

// ---- questions: Peiskos's own yes/no and fill-in dialogs, in a layer above any open modal, so
// confirming something on the admin page doesn't close it. Each resolves once, however it's answered.

let answerAsk = null;
function ask({ title, text = '', ok = 'OK', cancel = 'Cancel', danger = false, field = null, typeToConfirm = '', copy = '' }) {
  answerAsk?.(null);
  placeLayer('#ask');
  const keys = $('#ask').ownerDocument; // a popped-out game's window, when it's asking there
  return new Promise((resolve) => {
    const card = $('#ask-card');
    card.innerHTML = `<h2 id="ask-title"></h2>${text ? '<p id="ask-text"></p>' : ''}
      ${field ? '<input id="ask-input" autocomplete="off" />' : ''}
      ${copy ? '<input id="ask-input" readonly />' : ''}
      ${typeToConfirm ? '<p class="small" id="ask-match-line">Type <b id="ask-match"></b> to confirm</p><input id="ask-input" autocomplete="off" aria-labelledby="ask-match-line" />' : ''}
      <div class="modal-row">${cancel ? '<button type="button" class="btn secondary" id="ask-no"></button>' : ''}<button type="button" class="btn${danger ? ' danger' : ''}" id="ask-yes"></button></div>`;
    $('#ask-title').textContent = title;
    if (text) $('#ask-text').textContent = text;
    if (typeToConfirm) $('#ask-match').textContent = typeToConfirm;
    if (cancel) $('#ask-no').textContent = cancel;
    $('#ask-yes').textContent = ok;
    const input = $('#ask-input');
    if (field) { input.value = field.value ?? ''; input.placeholder = field.placeholder ?? ''; if (field.max) input.maxLength = field.max; }
    if (copy) input.value = copy;
    const yes = $('#ask-yes');
    if (typeToConfirm) {
      const match = () => (yes.disabled = input.value.trim().toLowerCase() !== typeToConfirm.trim().toLowerCase());
      input.oninput = match;
      match();
    }
    const done = (value) => {
      answerAsk = null;
      $('#ask').classList.add('hidden');
      keys.removeEventListener('keydown', onKey, true);
      resolve(value);
    };
    answerAsk = done;
    const onKey = (e) => {
      if (e.key === 'Escape') { e.stopImmediatePropagation(); done(field ? null : false); }
      else if (e.key === 'Enter' && input && e.target === input && !yes.disabled) { e.preventDefault(); yes.click(); }
    };
    keys.addEventListener('keydown', onKey, true);
    yes.onclick = () => done(field ? input.value : true);
    if (cancel) $('#ask-no').onclick = () => done(field ? null : false);
    $('#ask').onclick = (e) => { if (e.target.id === 'ask') done(field ? null : false); };
    $('#ask').classList.remove('hidden');
    if (input) { input.focus(); input.select(); } else yes.focus();
  });
}

/** A yes/no question. The first sentence of `text` becomes the title when no title is given. */
function askConfirm(text, { title, ok, cancel = 'Cancel', danger, typeToConfirm = '' } = {}) {
  if (!title) {
    const cut = text.search(/[?.](\s|$)/);
    [title, text] = cut > 0 ? [text.slice(0, cut + 1), text.slice(cut + 1).trim()] : [text, ''];
  }
  // The button says what happens ("Delete", "Sell"), and losing things is red.
  const verb = title.match(/^(Delete|Remove|Ban|Block|Leave|Archive|Sell|Buy|Update|Cancel)\b/)?.[1];
  ok ??= verb === 'Cancel' ? 'Yes, cancel it' : verb ?? 'OK';
  danger ??= /^(Delete|Remove|Ban|Block|Leave)$/.test(verb ?? '');
  if (verb === 'Cancel' && cancel === 'Cancel') cancel = 'Keep it';
  return ask({ title, text, ok, cancel, danger, typeToConfirm }).then(Boolean);
}

/** A one-line text answer, or null if it was cancelled. */
function askText(title, value = '', { ok = 'Save', placeholder = '', max = 0 } = {}) {
  return ask({ title, ok, field: { value, placeholder, max } });
}

/** Something went wrong or can't be done: says so in a toast instead of a pop-up. */
function notice(text) {
  toast(text, { kind: 'error', timeout: 7000 });
}

function openAddServer(focus) {
  modal(`<h2>Start or join a hearth</h2>
    <form id="create-form">
      <label>Start a new hearth<input id="new-server-name" placeholder="e.g. Friday Night Crew" maxlength="64" required /></label>
      <button type="submit" class="btn">Create hearth</button>
    </form>
    <div class="or">or</div>
    <form id="join-form">
      <label>Join with an invite link or code<input id="invite-code" placeholder="e.g. a1B2c3D4" required /></label>
      <div id="join-preview" class="invite-card small-card hidden"></div>
      <button type="submit" class="btn secondary">Join</button>
    </form>
    <div class="error" id="modal-error"></div>`);
  if (focus === 'join') $('#invite-code').focus();
  // Shows what the code opens as soon as it's typed or pasted.
  let previewTimer = 0;
  $('#invite-code').oninput = (e) => {
    clearTimeout(previewTimer);
    const code = inviteCodeFrom(e.target.value);
    const box = $('#join-preview');
    if (code.length < 6) return box.classList.add('hidden');
    previewTimer = setTimeout(async () => {
      try {
        const p = await invitePreview(code);
        if (inviteCodeFrom($('#invite-code')?.value) !== code) return;
        box.innerHTML = inviteCardHtml(p);
        fillInviteTile(box, p);
      } catch (err) { box.innerHTML = `<p class="small">${escapeHtml(err.message)}</p>`; }
      box.classList.remove('hidden');
    }, 300);
  };
  $('#create-form').onsubmit = async (e) => {
    e.preventDefault();
    try { addServer(await api('/api/servers', { method: 'POST', body: { name: $('#new-server-name').value } })); }
    catch (err) { $('#modal-error').textContent = err.message; }
  };
  $('#join-form').onsubmit = async (e) => {
    e.preventDefault();
    try { addServer(await api('/api/join', { method: 'POST', body: { inviteCode: $('#invite-code').value } })); }
    catch (err) { $('#modal-error').textContent = err.message; }
  };
}

function addServer(s) {
  rememberAvatars(s);
  if (!state.servers.has(s.id)) state.serverOrder.push(s.id);
  state.servers.set(s.id, s);
  closeModal();
  selectServer(s.id);
}

$('#empty-add').onclick = () => openAddServer('create');
$('#empty-join').onsubmit = async (e) => {
  e.preventDefault();
  $('#empty-error').textContent = '';
  try { addServer(await api('/api/join', { method: 'POST', body: { inviteCode: $('#empty-invite').value } })); }
  catch (err) { $('#empty-error').textContent = err.message; }
};

$('#server-menu-btn').onclick = () => openHearthSettings(state.serverId);

// A hearth's settings: what you can change depends on your roles; everyone gets invites,
// notifications, the rules and the year in review.
function openHearthSettings(serverId, first) {
  const s = state.servers.get(serverId);
  if (!s) return;
  const owner = s.ownerId === state.me.id;
  const n = notifyState(s, null);
  const notifyLabel = n.muted ? 'muted' : { all: 'all messages', mentions: 'only @mentions', none: 'nothing' }[n.level];
  const emoji = can(s, 'emoji') && state.maxUploadBytes;
  openSettingsFrame(s.name, [
    can(s, 'burrow') && { id: 'edit', group: 'Hearth', label: 'Overview', keywords: 'name picture icon description', run: () => openEditBurrow(s.id) },
    can(s, 'burrow') && { id: 'motd', group: 'Hearth', label: 'Message of the day', keywords: 'announcement welcome', count: s.motd?.length, run: () => openMotd(s.id) },
    emoji && { id: 'emoji', group: 'Hearth', label: 'Emoji and stickers', keywords: 'custom emoji stickers upload', count: s.emoji?.length, run: () => openEmojiManager(s.id) },
    emoji && { id: 'sounds', group: 'Hearth', label: 'Soundboard', keywords: 'sounds clips', count: s.sounds?.length, run: () => openSounds(s.id) },
    can(s, 'burrow') && { id: 'bots', group: 'Hearth', label: 'Bots and webhooks', keywords: 'integrations api', run: () => openBots(s.id) },
    { id: 'invites', group: 'People', label: 'Invite people', keywords: 'invite link code join', run: () => openInvites(s.id) },
    can(s, 'roles') && { id: 'roles', group: 'People', label: 'Roles', keywords: 'permissions colors admin moderator', count: s.roles.length, run: () => openRoles(s.id) },
    can(s, 'messages') && { id: 'reports', group: 'People', label: 'Reports', keywords: 'moderation flagged', count: s.openReports, run: () => openReports(s.id) },
    can(s, 'audit') && { id: 'audit', group: 'People', label: 'Audit log', keywords: 'history changes who did', run: () => openAudit(s.id) },
    can(s, 'ban') && { id: 'bans', group: 'People', label: 'Bans', keywords: 'ban kick block unban', run: () => {
      modal('<h2>Bans</h2><div id="ban-list">' + placeholder('cards', 2) + '</div>');
      renderBans(s, true);
    } },
    s.rules && { id: 'rules', group: 'You', label: 'Rules', run: () => openRules(s) },
    { id: 'notify', group: 'You', label: 'Notifications', keywords: 'mute mentions alerts', value: notifyLabel.charAt(0).toUpperCase() + notifyLabel.slice(1), action: 'menu', run: () => openNotifyMenu($('#modal-card [data-section="notify"]'), s, null) },
    serverUnread(s) && { id: 'read', group: 'You', label: 'Mark as read', action: 'do', run: () => { markServerRead(s); closeModal(); } },
    { id: 'events', group: 'Together', label: 'Events', keywords: 'plan calendar game night', count: s.events?.length, run: () => openEventList(s.id) },
    s.puzzle?.on && { id: 'puzzle', group: 'Together', label: 'Daily puzzle', keywords: 'kindling streak game', run: () => openPuzzle(s.id) },
    { id: 'league', group: 'Together', label: 'League', keywords: 'season points champion trophy standings', run: () => openLeague(s.id) },
    { id: 'best', group: 'Together', label: 'Best of', keywords: 'fire reactions favourite top messages', run: () => openBestOf(s.id) },
    { id: 'album', group: 'Together', label: 'Photo album', keywords: 'pictures photos videos gallery media', run: () => openAlbum(s.id) },
    { id: 'review', group: 'Together', label: 'Year at the fire', keywords: 'stats recap review wrapped', run: () => openRecap(s.id) },
    { id: 'leave', group: ' ', label: owner ? 'Delete hearth' : 'Leave hearth', action: 'do', danger: true, run: () => leaveHearth(s) },
  ], first);
}

async function leaveHearth(s) {
  const owner = s.ownerId === state.me.id;
  const others = (s.members?.length ?? 1) - 1;
  const sure = owner
    ? await askConfirm(`${others > 0 ? `All ${others + 1} members lose` : 'You lose'} every room, message and file in it. This can't be undone.`, { title: `Delete ${s.name}?`, ok: 'Delete hearth', danger: true, typeToConfirm: s.name })
    : await askConfirm(`You can come back with an invite.`, { title: `Leave ${s.name}?`, ok: 'Leave', danger: true });
  if (!sure) return;
  try {
    await api(`/api/servers/${s.id}/leave`, { method: 'POST' });
    closeModal();
    state.servers.delete(s.id);
    state.serverOrder = state.serverOrder.filter((id) => id !== s.id);
    leaveVoiceIfGone();
    selectServer(state.serverOrder[0] ?? null);
  } catch (err) { alertError(err); }
}

// Changing the burrow's picture, from its settings.
function wireBurrowPicture(s) {
  const show = (srv) => {
    const tile = burrowTile(srv, 'burrow-picture-tile');
    tile.classList.add('xl');
    $('#burrow-picture-tile').replaceWith(tile);
    $('#burrow-picture-remove').classList.toggle('hidden', !srv.icon);
  };
  const done = (srv) => {
    state.servers.set(srv.id, srv);
    renderServers();
    show(srv);
  };
  show(s);
  const pick = $('#burrow-picture-pick');
  pick.onclick = () => $('#burrow-picture-input').click();
  $('#burrow-picture-input').onchange = async (e) => {
    const file = e.target.files[0];
    e.target.value = '';
    if (!file) return;
    $('#burrow-picture-error').textContent = '';
    pick.disabled = true;
    pick.textContent = 'Uploading…';
    try { done(await uploadPicture(`/api/servers/${s.id}/picture`, await squarePicture(file))); }
    catch (err) { $('#burrow-picture-error').textContent = err.message; }
    finally { pick.disabled = false; pick.textContent = 'Change picture'; }
  };
  $('#burrow-picture-remove').onclick = async () => {
    try { done(await api(`/api/servers/${s.id}/picture`, { method: 'DELETE' })); }
    catch (err) { $('#burrow-picture-error').textContent = err.message; }
  };
}

$('#dm-empty-new').onclick = () => openNewDm();

$('#add-channel').onclick = () => {
  if (state.inDms) return openNewDm();
  openRoomsMenu();
};

function openNewRoom() {
  const s = state.servers.get(state.serverId);
  modal(`<h2>New room</h2>
    <form id="channel-form">
      <label>Room name<input id="new-channel-name" placeholder="e.g. game-night" maxlength="32" required /></label>
      ${state.voiceEnabled ? `<div class="kind-choice">
        <label><input type="radio" name="kind" value="text" checked /> Text room</label>
        <label><input type="radio" name="kind" value="voice" /> Fire (voice)</label>
      </div>` : ''}
      ${s.groups?.length ? `<label>Under heading<select id="new-channel-group"><option value="">No heading</option>${s.groups.map((g) => `<option value="${g.id}">${escapeHtml(g.name)}</option>`).join('')}</select></label>` : ''}
      ${privacyFields(s, false, [])}
      <div class="error" id="modal-error"></div>
      <div class="modal-row"><button type="button" class="btn secondary" data-close>Cancel</button><button type="submit" class="btn">Create room</button></div>
    </form>`);
  wirePrivacyFields();
  $('#channel-form').onsubmit = async (e) => {
    e.preventDefault();
    try {
      const kind = $('input[name="kind"]:checked')?.value ?? 'text';
      const s = await api(`/api/servers/${state.serverId}/channels`, {
        method: 'POST',
        body: { name: $('#new-channel-name').value, kind, groupId: $('#new-channel-group')?.value ? Number($('#new-channel-group').value) : null, ...readPrivacyFields() },
      });
      const known = new Set(state.servers.get(s.id).channels.map((c) => c.id));
      state.servers.set(s.id, s);
      closeModal();
      if (kind === 'voice') renderChannels();
      else selectChannel(s.channels.find((c) => !known.has(c.id))?.id ?? s.channels[s.channels.length - 1].id);
    } catch (err) { $('#modal-error').textContent = err.message; }
  };
}
