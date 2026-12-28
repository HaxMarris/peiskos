// Games friends make for the fire: pick a format, write its cards, and the hearth can play it.
//
// The game's cards are kept by the server (server/src/made-games.ts), and one page,
// games/maker/, plays every made game the way the other fire games run: whoever starts it hosts.
// Whoever made a game can change it; its maker, the host and moderators can remove it.

const madeIcon = (kind) => paintedIcon(MADE_KINDS_PAINTED.has(kind) ? kind : 'maker');
const MADE_KINDS_PAINTED = new Set(['quiz', 'whosaid', 'wyr', 'hottake', 'board', 'code']);
const MADE_KINDS = {
  quiz: {
    title: 'Quiz',
    how: 'Write questions with one right answer and up to three wrong ones. Faster right answers score more.',
    fields: [['q', 'Question', 200], ['right', 'Right answer', 80], ['w1', 'Wrong answer', 80], ['w2', 'Another wrong answer (optional)', 80], ['w3', 'Another wrong answer (optional)', 80]],
    blank: { q: '', right: '', wrong: ['', '', ''] },
  },
  whosaid: {
    title: 'Who said it',
    how: 'Write things people really said, and who said them. Everyone guesses who. Needs at least two different people.',
    fields: [['quote', 'What they said', 200], ['who', 'Who said it', 40]],
    blank: { quote: '', who: '' },
  },
  wyr: {
    title: 'Would you rather',
    how: 'Write two choices. Everyone picks one, then sees how the fire split. Picking what most people picked scores.',
    fields: [['a', 'One choice', 100], ['b', 'The other choice', 100]],
    blank: { a: '', b: '' },
  },
  hottake: {
    title: 'Hot takes',
    how: 'Write a statement. Everyone says how much they agree, from 0 to 10. Being closest to the fire\'s average scores.',
    fields: [['s', 'Statement', 150]],
    blank: { s: '' },
  },
  // Not cards: a board and rules (made-board.js).
  board: { title: 'Board game', how: 'Paint a board, then pick what happens when players touch things.' },
  // Not cards: one web page of the maker's own HTML and JavaScript (games/maker/code.js runs it).
  code: {
    title: 'Code',
    how: 'Write the game as one web page. It runs sealed off: no internet, no files from elsewhere, nothing of anyone\'s Peiskos. It talks to the other players through Peiskos (see the example).',
  },
};
// A small working game to start from.
const MADE_CODE_STARTER = "<!DOCTYPE html>\n<html>\n<body style=\"font: 18px sans-serif; background: #1c1612; color: #eadfd3; text-align: center; padding: 24px\">\n<h1>Tap race</h1>\n<p id=\"info\">Waiting\u2026</p>\n<button id=\"tap\" style=\"font-size: 28px; padding: 20px 40px\">Tap!</button>\n<ul id=\"scores\" style=\"list-style: none; padding: 0\"></ul>\n<script>\n// The host's copy keeps score. Everyone else sends their taps to it.\nconst GOAL = 30;\nlet scores = {};\nlet winner = null;\n\nfunction show() {\n  document.getElementById('info').textContent = winner ? winner + ' wins!' : 'First to ' + GOAL + ' taps wins.';\n  document.getElementById('scores').innerHTML = '';\n  for (const p of Peiskos.players) {\n    const li = document.createElement('li');\n    li.textContent = p.name + ': ' + (scores[p.id] || 0);\n    document.getElementById('scores').append(li);\n  }\n}\nfunction tapped(id) {\n  if (winner) return;\n  scores[id] = (scores[id] || 0) + 1;\n  if (scores[id] >= GOAL) {\n    winner = Peiskos.players.find((p) => p.id === id)?.name || 'Someone';\n    Peiskos.result(Object.entries(scores).map(([id, score]) => ({ id: Number(id), score })));\n  }\n  Peiskos.send('all', { scores, winner });\n  show();\n}\n\nPeiskos.on('init', show);\nPeiskos.on('players', show);\nPeiskos.on('msg', (from, data) => {\n  if (Peiskos.isHost && data.tap) tapped(from);\n  if (!Peiskos.isHost) { scores = data.scores; winner = data.winner; show(); }\n});\ndocument.getElementById('tap').onclick = () => {\n  if (Peiskos.isHost) tapped(Peiskos.me.id); else Peiskos.send('host', { tap: true });\n};\n</script>\n</body>\n</html>\n";
const madeKindTitle = (kind) => MADE_KINDS[kind]?.title ?? 'Game';
const madeMeta = (g) => `${madeKindTitle(g.kind)}${g.kind === 'board' || g.kind === 'code' ? '' : ` · ${g.cards} ${g.cards === 1 ? 'card' : 'cards'}`} · by ${g.mine ? 'you' : g.author}`;

/** The picker's own part for made games; filled in once the list arrives. With a game going, only the buttons. */
function madePicksHtml(running) {
  return `<h3 class="game-picks-head">Made in this hearth</h3>
    ${running ? '' : `<div class="game-picks" id="made-picks">${placeholder('lines', 2)}</div>`}
    <div class="modal-row"><button type="button" class="btn secondary" id="made-manage">Manage made games</button><button type="button" class="btn secondary" id="made-new">Make a game</button></div>`;
}

async function fillMadePicks(card, serverId) {
  const box = card.querySelector('#made-picks');
  card.querySelector('#made-new').onclick = () => openMadeEditor(serverId);
  card.querySelector('#made-manage').onclick = () => openMadeGames(serverId);
  if (!box) return;
  if (!serverId) return box.replaceChildren();
  let list;
  try {
    list = await api(`/api/servers/${serverId}/made-games`);
  } catch (err) {
    box.innerHTML = `<p class="small muted">${escapeHtml(err.message)}</p>`;
    return;
  }
  if (!box.isConnected) return;
  if (!list.games.length) {
    box.innerHTML = '<p class="small muted">Nobody here has made a game yet. Make a quiz, who said it, would you rather or hot takes game with your own cards, or paint a board game.</p>';
    return;
  }
  box.innerHTML = list.games.map((g) => `
    <button type="button" class="game-pick" data-made="${g.id}">
      <span class="game-pick-icon" aria-hidden="true">${madeIcon(g.kind)}</span>
      <span class="game-pick-text"><b>${escapeHtml(g.title)}</b><span class="small muted">${escapeHtml(madeMeta(g))}</span></span>
      <span class="btn">Start</span>
    </button>`).join('');
  box.querySelectorAll('[data-made]').forEach((b) => (b.onclick = () => {
    closeModal();
    askForGame('maker', Number(b.dataset.made));
  }));
}

/** Every made game in the hearth, with what you can do to each. */
async function openMadeGames(serverId) {
  modal(`<h2>Made games</h2>
    <p class="muted small">Anyone here can play these or make a copy to change. Whoever made a game can edit it. The maker, the host and moderators can remove one.</p>
    <div id="made-list" class="made-list">${placeholder('lines', 4)}</div>
    <div class="modal-row"><button type="button" class="btn" id="made-new">Make a game</button></div>`);
  $('#made-new').onclick = () => openMadeEditor(serverId);
  const box = $('#made-list');
  let list;
  try {
    list = await api(`/api/servers/${serverId}/made-games`);
  } catch (err) {
    box.innerHTML = `<p class="error">${escapeHtml(err.message)}</p>`;
    return;
  }
  if (!box.isConnected) return;
  const otherHearths = [...state.servers.values()].filter((s) => s.kind === 'burrow' && s.id !== serverId);
  box.innerHTML = list.games.length ? list.games.map((g) => `
    <div class="made-row" data-id="${g.id}">
      <span class="game-pick-icon" aria-hidden="true">${madeIcon(g.kind)}</span>
      <span class="game-pick-text"><b>${escapeHtml(g.title)}</b><span class="small muted">${escapeHtml(madeMeta(g))}</span></span>
      <span class="made-actions">
        ${g.mine ? '<button type="button" class="btn secondary" data-act="edit">Edit</button>' : ''}
        <button type="button" class="btn secondary" data-act="copy">Copy</button>
        ${otherHearths.length ? '<button type="button" class="btn secondary" data-act="share">Copy to a hearth</button>' : ''}
        ${g.canRemove ? '<button type="button" class="btn danger" data-act="remove">Remove</button>' : ''}
      </span>
    </div>`).join('') : `<p class="small muted">No made games here yet. A hearth can keep up to ${list.max}.</p>`;
  box.querySelectorAll('[data-act]').forEach((b) => (b.onclick = async () => {
    const id = Number(b.closest('[data-id]').dataset.id);
    const g = list.games.find((x) => x.id === id);
    try {
      if (b.dataset.act === 'edit') {
        const { game } = await api(`/api/made-games/${id}`);
        return openMadeEditor(serverId, game);
      }
      if (b.dataset.act === 'copy') {
        const { game } = await api(`/api/made-games/${id}/copy`, { method: 'POST', body: {} });
        return openMadeEditor(serverId, game);
      }
      if (b.dataset.act === 'share') return copyMadeTo(serverId, g, otherHearths);
      const others = !g.mine;
      if (!await askConfirm("It's gone for everyone, and any fire playing it stops.", { title: `Remove ${g.title}?`, ok: 'Remove', danger: true, cancel: 'Keep it' })) return;
      await api(`/api/made-games/${id}`, { method: 'DELETE' });
      toast(others ? `Removed ${g.title}. It's in the hearth's audit log.` : `Removed ${g.title}.`);
      openMadeGames(serverId);
    } catch (err) {
      toast(err.message);
    }
  }));
}

function copyMadeTo(serverId, g, hearths) {
  modal(`<h2>Copy ${escapeHtml(g.title)} to a hearth</h2>
    <p class="muted small">The copy is yours: you can change it there, and changing it doesn't touch this one.</p>
    <form id="made-share"><label>Hearth<select id="made-share-to">${hearths.map((s) => `<option value="${s.id}">${escapeHtml(s.name)}</option>`).join('')}</select></label>
    <div class="error" id="modal-error"></div>
    <div class="modal-row"><button type="button" class="btn secondary" id="made-share-back">Back</button><button type="submit" class="btn">Copy</button></div></form>`);
  $('#made-share-back').onclick = () => openMadeGames(serverId);
  $('#made-share').onsubmit = async (e) => {
    e.preventDefault();
    const to = Number($('#made-share-to').value);
    try {
      await api(`/api/made-games/${g.id}/copy`, { method: 'POST', body: { serverId: to } });
      toast(`Copied ${g.title} to ${state.servers.get(to)?.name ?? 'the hearth'}.`);
      openMadeGames(serverId);
    } catch (err) {
      $('#modal-error').textContent = err.message;
    }
  };
}

/** Making a game, or changing one of yours (`game` comes with its cards). */
function openMadeEditor(serverId, game = null) {
  let kind = game?.kind ?? 'quiz';
  // Cards as the form shows them: a quiz card's wrong answers as w1..w3.
  const toForm = (k, c) => (k === 'quiz' ? { q: c.q, right: c.right, w1: c.wrong[0] ?? '', w2: c.wrong[1] ?? '', w3: c.wrong[2] ?? '' } : { ...c });
  const fromForm = (k, c) => (k === 'quiz' ? { q: c.q, right: c.right, wrong: [c.w1, c.w2, c.w3].filter((w) => w?.trim()) } : c);
  let cards = game && kind !== 'board' ? game.cards.map((c) => toForm(kind, c)) : [{}, {}, {}];
  let board = null; // the board editor, once it's shown
  modal(`<h2>${game ? `Edit ${escapeHtml(game.title)}` : 'Make a game'}</h2>
    <form id="made-form" class="made-form">
      <label>Name<input id="made-title" maxlength="40" required value="${escapeHtml(game?.title ?? '')}" placeholder="Our quiz night" /></label>
      ${game ? '' : `<fieldset class="made-kinds"><legend>Kind of game</legend>${Object.entries(MADE_KINDS).map(([k, f]) => `
        <label class="made-kind"><input type="radio" name="made-kind" value="${k}"${k === kind ? ' checked' : ''} /><span class="made-kind-icon" aria-hidden="true">${madeIcon(k)}</span> ${f.title}</label>`).join('')}</fieldset>`}
      <p class="small muted" id="made-how"></p>
      <div id="made-board" class="made-board hidden"></div>
      <div id="made-code" class="made-code hidden">
        <textarea id="made-code-text" spellcheck="false" autocapitalize="off" aria-label="The game's page: HTML and JavaScript" aria-describedby="made-code-help"></textarea>
        <div class="made-code-row"><span class="small muted" id="made-code-size" aria-live="polite"></span>
          <label class="btn secondary">Open a file<input type="file" id="made-code-file" accept=".html,.htm,text/html" class="sr-only" /></label></div>
        <details id="made-code-help" class="made-code-help"><summary>What the page can use</summary>
          <p class="small">One page, with its scripts and styles inside it, up to 100 KB. Pictures as <code>data:</code> addresses. Whoever starts it at the fire hosts: the host's copy runs the game.</p>
          <ul class="small">
            <li><code>Peiskos.on('init', fn)</code>: ready. <code>Peiskos.me</code> is you (<code>id</code>, <code>name</code>), <code>Peiskos.isHost</code> says if you host.</li>
            <li><code>Peiskos.players</code> and <code>Peiskos.on('players', fn)</code>: who's playing.</li>
            <li><code>Peiskos.send(to, data)</code>: from the host to <code>'all'</code> or a player's id; from anyone else, to the host. Up to 30 a second, 16 KB each.</li>
            <li><code>Peiskos.on('msg', (from, data) =&gt; …)</code>: a message from another player.</li>
            <li><code>Peiskos.result([{ id, score }])</code>: the host says how it ended (for the hearth league). <code>Peiskos.leave()</code> leaves.</li>
          </ul></details>
      </div>
      <ol class="made-cards" id="made-cards"></ol>
      <div class="modal-row made-add" id="made-add-row"><span class="small muted spacer" id="made-count" aria-live="polite"></span><button type="button" class="btn secondary" id="made-add">Add a card</button></div>
      <div class="error" id="modal-error"></div>
      <div class="modal-row"><button type="button" class="btn secondary" data-close>Cancel</button><button type="submit" class="btn" id="made-save">${game ? 'Save' : 'Make it'}</button></div>
    </form>`, 'made-modal');
  const list = $('#made-cards');
  const read = () => {
    if (kind === 'board' || kind === 'code') return;
    cards = [...list.children].map((li) => Object.fromEntries([...li.querySelectorAll('[data-f]')].map((i) => [i.dataset.f, i.value])));
  };
  const draw = () => {
    const f = MADE_KINDS[kind];
    $('#made-how').textContent = f.how;
    const isBoard = kind === 'board';
    const isCode = kind === 'code';
    $('#made-board').classList.toggle('hidden', !isBoard);
    $('#made-code').classList.toggle('hidden', !isCode);
    list.classList.toggle('hidden', isBoard || isCode);
    $('#made-add-row').classList.toggle('hidden', isBoard || isCode);
    if (isCode) return;
    if (isBoard) {
      board ??= madeBoardEditor($('#made-board'), game?.kind === 'board' ? game.cards : undefined);
      return;
    }
    list.innerHTML = cards.map((c, i) => `
      <li class="made-card">
        <span class="made-card-n" aria-hidden="true">${i + 1}</span>
        <span class="made-card-fields">${f.fields.map(([key, label, max]) => `
          <input data-f="${key}" maxlength="${max}" aria-label="${escapeHtml(`${label}, card ${i + 1}`)}" placeholder="${escapeHtml(label)}" value="${escapeHtml(c[key] ?? '')}" />`).join('')}</span>
        <button type="button" class="icon-btn" data-del="${i}" aria-label="Remove card ${i + 1}" title="Remove card">×</button>
      </li>`).join('');
    $('#made-count').textContent = `${cards.length} ${cards.length === 1 ? 'card' : 'cards'} · at least 3`;
    list.querySelectorAll('[data-del]').forEach((b) => (b.onclick = () => {
      read();
      cards.splice(Number(b.dataset.del), 1);
      draw();
    }));
  };
  $('#modal-card').querySelectorAll('[name="made-kind"]').forEach((r) => (r.onchange = () => {
    read();
    // Text carries over into the new format's first boxes, so switching isn't a loss.
    if (MADE_KINDS[kind].fields && MADE_KINDS[r.value].fields) {
      const from = MADE_KINDS[kind].fields.map(([k]) => k);
      const to = MADE_KINDS[r.value].fields.map(([k]) => k);
      cards = cards.map((c) => Object.fromEntries(to.map((k, j) => [k, c[from[j]] ?? ''])));
    }
    kind = r.value;
    draw();
  }));
  $('#made-add').onclick = () => {
    read();
    cards.push({});
    draw();
    list.lastElementChild?.querySelector('input')?.focus();
  };
  $('#made-form').onsubmit = async (e) => {
    e.preventDefault();
    read();
    // Cards left completely empty are dropped rather than refused.
    const filled = cards.filter((c) => Object.values(c).some((v) => String(v ?? '').trim()));
    const body = { title: $('#made-title').value, kind, cards: kind === 'board' ? board.value() : kind === 'code' ? { html: code.value } : filled.map((c) => fromForm(kind, c)) };
    $('#made-save').disabled = true;
    try {
      if (game) await api(`/api/made-games/${game.id}`, { method: 'PUT', body });
      else await api(`/api/servers/${serverId}/made-games`, { method: 'POST', body });
      toast(game ? `Saved ${body.title.trim()}.` : `${body.title.trim()} is ready to play at the fire.`);
      openMadeGames(serverId);
    } catch (err) {
      $('#modal-error').textContent = err.message;
      $('#made-save').disabled = false;
    }
  };
  const code = $('#made-code-text');
  code.value = game?.kind === 'code' ? game.cards.html : MADE_CODE_STARTER;
  const sized = () => { $('#made-code-size').textContent = `${Math.ceil(code.value.length / 1000)} of 100 KB`; };
  code.oninput = sized;
  // Tab types a tab here instead of leaving the box; Escape then Tab leaves it.
  let escaped = false;
  code.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') { escaped = true; e.stopPropagation(); return; }
    if (e.key === 'Tab' && !e.shiftKey && !escaped) { e.preventDefault(); code.setRangeText('  ', code.selectionStart, code.selectionEnd, 'end'); sized(); }
    escaped = false;
  });
  $('#made-code-file').onchange = async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (file.size > 100_000) return toast('That file is over 100 KB.');
    code.value = await file.text();
    sized();
  };
  sized();
  draw();
  $('#made-title').focus();
}
