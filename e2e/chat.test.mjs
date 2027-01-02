// The heart of Peiskos, end to end: talking in a room, direct messages, and sitting at the fire
// (plus Fireside Angler opening, since the server and the game share its fish data).
// Two friends, each in a window of their own, and the server between them.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { call, closeBrowser, closeWhenDone, makeHearth, noErrors, openApp, pressVoice, sees, sitDown, startServer, until } from './lib.mjs';

let server;
before(async () => { server = await startServer(); });
after(async () => { await closeBrowser(); await server?.stop(); });

/** Opens the hearth's room called `name` the way a person would: the hearth, then the room in the list. */
async function openRoom(seat, hearthId, name) {
  await seat.page.evaluate((id) => selectServer(id), hearthId);
  await seat.page.locator('#channel-list li', { hasText: name }).first().click();
  await seat.page.waitForFunction((n) => roomById(state.channelId)?.c.name === n, name);
}
const composer = (seat) => seat.page.locator('#composer-input');
const line = (seat, text) => seat.page.locator('#messages .line', { hasText: text });
/** Who a message shows as from: the name over its group. */
const author = (seat, text) => seat.page.locator('#messages .group', { has: seat.page.locator('.line', { hasText: text }) }).locator('.author').first();
async function say(seat, text) {
  await composer(seat).fill(text);
  await composer(seat).press('Enter');
}

test('a room: messages arrive live, and replies, edits, reactions and deleting reach the others', async (t) => {
  const hearth = await makeHearth(server.base, ['Maya', 'Theo']);
  const seats = [];
  closeWhenDone(t, seats);
  const [maya, theo] = [await openApp(server.base, hearth.people[0]), await openApp(server.base, hearth.people[1])];
  seats.push(maya, theo);
  await openRoom(maya, hearth.id, 'general');
  await openRoom(theo, hearth.id, 'general');

  await say(maya, 'Anyone up for a game tonight?');
  await sees(author(theo, 'Anyone up for a game tonight?'), 'Maya');

  // Theo replies to it; the reply shows what it answers.
  await line(theo, 'Anyone up for a game tonight?').hover();
  await line(theo, 'Anyone up for a game tonight?').getByTitle('Reply').click();
  await say(theo, 'Count me in');
  const reply = line(maya, 'Count me in');
  await sees(reply, 'Anyone up for a game tonight?');

  // Maya fixes her message with the up arrow, as in most chat apps.
  await composer(maya).press('ArrowUp');
  const edit = maya.page.locator('#messages textarea.edit');
  await edit.fill('Anyone up for a game at 8?');
  await edit.press('Enter');
  await sees(line(theo, 'Anyone up for a game at 8?'), '(edited)');

  // A reaction from Theo reaches Maya.
  const msgs = await call(server.base, `/api/channels/${await theo.page.evaluate(() => state.channelId)}/messages`, { token: theo.token });
  const first = msgs.find((m) => m.content === 'Anyone up for a game at 8?');
  await call(server.base, `/api/messages/${first.id}/reactions`, { body: { emoji: '🔥' }, token: theo.token });
  // Its button says who reacted, and how many.
  await sees(line(maya, 'Anyone up for a game at 8?').locator('.reaction[title="Theo"] .r-count'), '1');

  // Theo deletes his reply; after the few seconds he has to undo it, it's gone for Maya too.
  await line(theo, 'Count me in').hover();
  await line(theo, 'Count me in').getByTitle('More').click();
  await theo.page.locator('#pop-menu [role="menuitem"]', { hasText: /^Delete$/ }).click();
  await until(async () => (await line(maya, 'Count me in').count()) === 0, 'the reply to go', 15000);
  noErrors(seats);
});

test('an @mention shows the name the person goes by now, and keeps pinging them by username', async (t) => {
  const hearth = await makeHearth(server.base, ['Maya', 'Theo']);
  const seats = [];
  closeWhenDone(t, seats);
  const [maya, theo] = [await openApp(server.base, hearth.people[0]), await openApp(server.base, hearth.people[1])];
  seats.push(maya, theo);
  await openRoom(maya, hearth.id, 'general');
  await openRoom(theo, hearth.id, 'general');
  const theoUsername = await theo.page.evaluate(() => state.me.username);

  // Maya picks Theo from the list; the message keeps his username, and shows his name.
  await composer(maya).fill('see you there @the');
  await maya.page.locator('#mention-box .mention-option', { hasText: 'Theo' }).click();
  assert.equal(await composer(maya).inputValue(), `see you there @${theoUsername} `);
  await composer(maya).press('Enter');
  const mention = (seat) => line(seat, 'see you there').locator('.mention');
  await sees(mention(maya), '@Theo');
  assert.equal(await mention(maya).getAttribute('title'), `@${theoUsername}`);
  await until(() => theo.page.locator('#messages .line.mentions-me', { hasText: 'see you there' }).count(), 'the mention to ping Theo');

  // Theo changes the name people see; the old message follows it.
  await call(server.base, '/api/me', { body: { displayName: 'Teddy' }, token: hearth.people[1].token, method: 'PATCH' });
  await sees(mention(maya), '@Teddy');
  noErrors(seats);
});

test('a pasted screenshot: tried again when an upload is cut off, and Retry on the chip', async (t) => {
  const hearth = await makeHearth(server.base, ['Lena', 'Kai']);
  const seats = [];
  closeWhenDone(t, seats);
  const lena = await openApp(server.base, hearth.people[0]);
  seats.push(lena);
  await openRoom(lena, hearth.id, 'general');

  // The first upload is cut off before it reaches Peiskos, like a connection the proxy just closed.
  let tries = 0;
  await lena.page.route('**/api/channels/*/attachments', (route) => {
    if (route.request().method() !== 'POST') return route.continue();
    return ++tries <= 1 ? route.abort('connectionreset') : route.continue();
  });

  // A screenshot on the clipboard, pasted into the message box.
  const paste = () => lena.page.evaluate(async () => {
    const canvas = document.createElement('canvas');
    canvas.width = 320;
    canvas.height = 200;
    canvas.getContext('2d').fillRect(0, 0, 160, 100);
    const blob = await new Promise((r) => canvas.toBlob(r, 'image/png'));
    const data = new DataTransfer();
    data.items.add(new File([blob], 'image.png', { type: 'image/png' }));
    $('#composer-input').dispatchEvent(new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true }));
  });
  await paste();
  const chip = lena.page.locator('#pending-files .pending');
  await chip.and(lena.page.locator('[data-phase="uploaded"]')).waitFor({ timeout: 15000 });
  assert.equal(tries, 2);
  await say(lena, 'my screen');
  await lena.page.locator('#messages .att-image').first().waitFor();

  // Still failing after its tries again: the chip says so, and Retry sends it without pasting again.
  tries = -10;
  await paste();
  await chip.and(lena.page.locator('[data-phase="failed"]')).waitFor({ timeout: 15000 });
  tries = 1;
  await chip.getByRole('button', { name: 'Retry' }).click();
  await chip.and(lena.page.locator('[data-phase="uploaded"]')).waitFor({ timeout: 15000 });
  noErrors(seats);
});

test('a direct message: it opens from the hearth, and the other person gets it live', async (t) => {
  const hearth = await makeHearth(server.base, ['Ines', 'Omar']);
  const seats = [];
  closeWhenDone(t, seats);
  const [ines, omar] = [await openApp(server.base, hearth.people[0]), await openApp(server.base, hearth.people[1])];
  seats.push(ines, omar);

  await ines.page.evaluate((id) => openDm(id), omar.id);
  await ines.page.waitForFunction(() => isDm(state.servers.get(state.serverId)));
  await say(ines, 'Are you coming on Saturday?');
  await sees(author(ines, 'Are you coming on Saturday?'), 'Ines');

  // Omar hasn't opened it, but the conversation is there for him with the message in it.
  await until(() => omar.page.evaluate(() => state.dmOrder.length === 1), 'the conversation to reach Omar');
  await omar.page.evaluate(() => selectServer(state.dmOrder[0]));
  await sees(author(omar, 'Are you coming on Saturday?'), 'Ines');
  await say(omar, 'Yes!');
  await sees(author(ines, 'Yes!'), 'Omar');
  noErrors(seats);
});

test('a direct message on a phone: tapping the conversation in the list opens it', async (t) => {
  const hearth = await makeHearth(server.base, ['Rosa', 'Finn']);
  const seats = [];
  closeWhenDone(t, seats);
  const [rosa, finn] = [await openApp(server.base, hearth.people[0]), await openApp(server.base, hearth.people[1], { phone: true })];
  seats.push(rosa, finn);
  await rosa.page.evaluate((id) => openDm(id), finn.id);
  await rosa.page.waitForFunction(() => isDm(state.servers.get(state.serverId)));
  await say(rosa, 'Can you read this on your phone?');

  await finn.page.locator('#tab-messages').tap();
  const row = finn.page.locator('#channel-list li.dm', { hasText: 'Rosa' });
  await row.tap();
  await composer(finn).waitFor({ state: 'visible' });
  await sees(line(finn, 'Can you read this on your phone?'), 'on your phone');
  // And again after going back, now that it's the conversation already open.
  await finn.page.locator('#chat-back').tap();
  await row.tap();
  await composer(finn).waitFor({ state: 'visible' });
  noErrors(seats);
});

test('the fire: sitting down, seeing who else is there, muting, and getting up', async (t) => {
  const hearth = await makeHearth(server.base, ['Lena', 'Sam']);
  const seats = [];
  closeWhenDone(t, seats);
  const [lena, sam] = [await openApp(server.base, hearth.people[0]), await openApp(server.base, hearth.people[1])];
  seats.push(lena, sam);
  await openRoom(lena, hearth.id, 'general');
  await openRoom(sam, hearth.id, 'general');

  // Lena sits down at the fire from the room list; Sam, still in general, sees her there.
  await lena.page.locator('#fire-main .fire-card .room-name').click();
  await lena.page.waitForFunction((id) => state.voice?.channelId === id && state.voice.connected, hearth.fireId);
  // The fire has its own buttons, so the sidebar's copy waits until she looks at a room.
  await lena.page.locator('#voice-bar').waitFor({ state: 'hidden' });
  await lena.page.locator('#stage-close').click();
  await sees(lena.page.locator('#voice-bar'), 'Voice connected');
  await lena.page.locator('#campfire-chip').click();
  await sees(sam.page.locator('#fire-main .fire-card'), 'Lena');

  // Sam joins her: each sees the other's seat.
  await sam.page.locator('#fire-main .fire-card .room-name').click();
  await sam.page.waitForFunction((id) => state.voice?.channelId === id && state.voice.connected, hearth.fireId);
  await sees(sam.page.locator('.seat .seat-name'), 'Lena');
  await sees(lena.page.locator('.seat .seat-name'), 'Sam');

  // Lena mutes, and Sam sees it on her seat.
  await pressVoice(lena, 'mute');
  await sees(sam.page.locator('.seat', { hasText: 'Lena' }).locator('.seat-status'), 'Muted');

  // Lena gets up: she's gone from Sam's fire.
  await pressVoice(lena, 'leave');
  await lena.page.waitForFunction(() => !state.voice);
  await until(async () => (await sam.page.locator('.seat .seat-name', { hasText: 'Lena' }).count()) === 0, 'Lena to leave the fire');
  noErrors(seats);
});

test('Fireside Angler opens at the fire, with its waters and fish from fish-data.js', async (t) => {
  const hearth = await makeHearth(server.base, ['Ada']);
  const seats = [];
  closeWhenDone(t, seats);
  const ada = await sitDown(server.base, hearth, hearth.people[0]);
  seats.push(ada);
  await ada.page.evaluate(() => openFishing());
  const game = ada.page.frameLocator('#fishing-frame iframe');
  await sees(game.locator('body'), 'Millpond', 20000);
  noErrors(seats);
});

test('a half-written form asks before it closes, and a half-made edit waits while you look at another room', async (t) => {
  const hearth = await makeHearth(server.base, ['Maya']);
  const made = await call(server.base, `/api/servers/${hearth.id}/channels`, { token: hearth.people[0].token, body: { name: 'photos', kind: 'text' } });
  const other = made.channels.find((c) => c.name === 'photos').id;
  const seats = [];
  closeWhenDone(t, seats);
  const maya = await openApp(server.base, hearth.people[0]);
  seats.push(maya);
  const { page } = maya;
  await openRoom(maya, hearth.id, 'general');
  const modalOpen = () => page.evaluate(() => !$('#modal').classList.contains('hidden'));

  await page.evaluate(() => openPollCreator());
  await page.locator('#poll-q').click();
  await page.keyboard.type('Friday or Saturday?');
  // Selecting the text and letting go outside the dialog isn't a click outside it.
  const box = await page.locator('#poll-q').boundingBox();
  await page.mouse.move(box.x + 120, box.y + box.height / 2);
  await page.mouse.down();
  await page.mouse.move(20, box.y, { steps: 4 });
  await page.mouse.up();
  assert.equal(await page.locator('#ask').isVisible(), false);
  // A real click outside asks, and keeps the text.
  await page.mouse.click(20, box.y);
  await sees(page.locator('#ask-title'), 'Discard what you typed?');
  await page.locator('#ask-no').click();
  assert.equal(await page.locator('#poll-q').inputValue(), 'Friday or Saturday?');
  await page.keyboard.press('Escape');
  await page.locator('#ask-yes').click();
  await until(async () => !(await modalOpen()), 'the form to close');
  // With nothing typed it just closes.
  await page.evaluate(() => openPollCreator());
  await page.mouse.click(20, box.y);
  await until(async () => !(await modalOpen()), 'the empty form to close');

  await composer(maya).fill('Bring wood');
  await composer(maya).press('Enter');
  await until(() => line(maya, 'Bring wood').getAttribute('data-id').then((id) => Number(id) > 0), 'the message to send');
  await page.evaluate(() => { const m = state.messages.at(-1); startEdit(m, messageEl(m.id).querySelector('.content')); });
  await page.keyboard.type(' and snacks');
  await page.evaluate((id) => selectChannel(id), other);
  await until(() => page.locator('textarea.edit').count().then((n) => n === 0), 'the other room');
  await openRoom(maya, hearth.id, 'general');
  await until(() => page.locator('textarea.edit').count(), 'the edit to come back');
  assert.equal(await page.locator('textarea.edit').inputValue(), 'Bring wood and snacks');
  noErrors(seats);
});

test('reading further up, new messages are counted on a button that goes down to them', async (t) => {
  const hearth = await makeHearth(server.base, ['Maya', 'Theo']);
  const seats = [];
  closeWhenDone(t, seats);
  const maya = await openApp(server.base, hearth.people[0]);
  seats.push(maya);
  await openRoom(maya, hearth.id, 'general');
  const room = await maya.page.evaluate(() => state.channelId);
  const say = (content) => call(server.base, `/api/channels/${room}/messages`, { token: hearth.people[1].token, body: { content } });
  for (let i = 0; i < 20; i++) await say(`Line ${i}\nand more\nand more\nand more`);
  await until(() => line(maya, 'Line 19').count(), 'the messages');
  const bar = maya.page.locator('#present-bar');
  assert.equal(await bar.isVisible(), false);
  await maya.page.evaluate(() => { messagesEl.scrollTop = 0; });
  await until(() => bar.isVisible(), 'the button');
  await say('Still there?');
  await sees(bar, '1 new message');
  await say('Hello?');
  await sees(bar, '2 new messages');
  await bar.click();
  await until(async () => !(await bar.isVisible()), 'the button to go');
  assert.equal(await maya.page.evaluate(() => readingSpot().atBottom), true);
  noErrors(seats);
});

test('attached files, a reply and a voice recording wait in their room while you look at another', async (t) => {
  const hearth = await makeHearth(server.base, ['Maya', 'Theo']);
  const made = await call(server.base, `/api/servers/${hearth.id}/channels`, { token: hearth.people[0].token, body: { name: 'photos', kind: 'text' } });
  const other = made.channels.find((c) => c.name === 'photos').id;
  const seats = [];
  closeWhenDone(t, seats);
  const maya = await openApp(server.base, hearth.people[0]);
  seats.push(maya);
  const { page } = maya;
  await openRoom(maya, hearth.id, 'general');
  const general = await page.evaluate(() => state.channelId);
  await call(server.base, `/api/channels/${general}/messages`, { token: hearth.people[1].token, body: { content: 'Got the list?' } });
  await until(() => line(maya, 'Got the list?').count(), 'the message');
  await page.evaluate(() => { addFiles([new File(['logs, tarp'], 'list.txt', { type: 'text/plain' })]); setReply(state.messages.at(-1)); });
  await page.evaluate((id) => selectChannel(id), other);
  assert.equal(await page.locator('#pending-files').isVisible(), false);
  assert.equal(await page.locator('#reply-bar').isVisible(), false);
  await openRoom(maya, hearth.id, 'general');
  await sees(page.locator('#pending-files'), /list\.txt/);
  await sees(page.locator('#reply-name'), 'Theo');
  await page.locator('#send-btn').click();
  await until(() => page.evaluate(() => state.messages.at(-1).attachments?.[0]?.name === 'list.txt' && !!state.messages.at(-1).replyTo), 'the file to send as a reply');

  // The test browser's microphone records nothing, so the recording is given something to hold.
  await page.evaluate(() => startRecording());
  await sees(page.locator('#rec-time'), '0:01');
  await page.evaluate((id) => { recording.chunks.push(new Blob(['x'.repeat(900)])); selectChannel(id); }, other);
  await sees(maya.toast(), /Recording stopped\. It's in the message box in general, not sent yet\./);
  await openRoom(maya, hearth.id, 'general');
  await sees(page.locator('#pending-files'), /voice-message/);
  noErrors(seats);
});

test('messages below where you scrolled stay new, and a new one leaves an open menu and selected text alone', async (t) => {
  const hearth = await makeHearth(server.base, ['Maya', 'Theo']);
  const seats = [];
  closeWhenDone(t, seats);
  const maya = await openApp(server.base, hearth.people[0]);
  seats.push(maya);
  const { page } = maya;
  await openRoom(maya, hearth.id, 'general');
  const room = await page.evaluate(() => state.channelId);
  const say = (content) => call(server.base, `/api/channels/${room}/messages`, { token: hearth.people[1].token, body: { content } });
  for (let i = 0; i < 20; i++) await say(`Line ${i}\nand more\nand more\nand more`);
  await until(() => line(maya, 'Line 19').count(), 'the messages');
  await until(() => page.evaluate(() => readingSpot().atBottom), 'the newest');

  await page.evaluate(() => openMenu(messageEl(state.messages.at(-1).id), [{ label: 'Pin', run() {} }]));
  await say('One more');
  await until(() => line(maya, 'One more').count(), 'the new message');
  await page.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))));
  assert.equal(await page.locator('#pop-menu').count(), 1);
  await page.evaluate(() => { messagesEl.scrollTop -= 200; });
  await until(async () => (await page.locator('#pop-menu').count()) === 0, 'the menu to close on a scroll');

  await page.evaluate(() => {
    const text = messageEl(state.messages.at(-1).id).querySelector('.content');
    getSelection().selectAllChildren(text);
    renderMessages();
  });
  assert.equal(await page.evaluate(() => getSelection().toString().trim()), 'One more');

  const unread = () => page.evaluate((id) => roomById(id).c.unread ?? 0, room);
  await page.evaluate(() => scrollMessagesTo(Infinity));
  await until(async () => (await unread()) === 0, 'everything read');
  await page.evaluate(() => { messagesEl.scrollTop = 0; });
  await say('Down here');
  await sees(page.locator('#present-bar'), '1 new message');
  await new Promise((done) => setTimeout(done, 600)); // longer than it takes to mark a room read
  assert.equal(await unread(), 1);
  await page.locator('#present-bar').click();
  await until(async () => (await unread()) === 0, 'it to count as read');
  noErrors(seats);
});

test('on a phone: Return starts a new line, and the browser\'s Back goes back inside Peiskos', async (t) => {
  const hearth = await makeHearth(server.base, ['Maya']);
  const seats = [];
  closeWhenDone(t, seats);
  const maya = await openApp(server.base, hearth.people[0], { phone: true });
  seats.push(maya);
  const { page } = maya;
  await page.evaluate((id) => selectServer(id), hearth.id);
  await page.locator('#channel-list li').first().tap();
  await composer(maya).tap();
  await page.keyboard.type('Logs');
  await page.keyboard.press('Enter');
  await page.keyboard.type('Tarp');
  assert.equal(await composer(maya).inputValue(), 'Logs\nTarp');
  await page.locator('#send-btn').tap();
  await until(() => page.evaluate(() => state.messages.at(-1)?.content === 'Logs\nTarp'), 'the message to send');

  const back = () => page.evaluate(() => history.back());
  await page.evaluate(() => openSearch());
  await back();
  await until(() => page.evaluate(() => $('#modal').classList.contains('hidden')), 'the search to close');
  assert.equal(await page.evaluate(() => $('#app').dataset.view), 'chat');
  await back();
  await until(() => page.evaluate(() => $('#app').dataset.view === 'rooms'), 'the rooms');
  noErrors(seats);
});

test('a message that arrives while the room is still loading stays', async (t) => {
  const hearth = await makeHearth(server.base, ['Maya', 'Theo']);
  const made = await call(server.base, `/api/servers/${hearth.id}/channels`, { token: hearth.people[0].token, body: { name: 'photos', kind: 'text' } });
  const other = made.channels.find((c) => c.name === 'photos').id;
  const seats = [];
  closeWhenDone(t, seats);
  const maya = await openApp(server.base, hearth.people[0]);
  seats.push(maya);
  const { page } = maya;
  await openRoom(maya, hearth.id, 'general');
  // The room's messages are fetched, but the answer is held back until a new one has come in.
  let fetched, release;
  const held = new Promise((done) => { fetched = done; });
  const go = new Promise((done) => { release = done; });
  await page.route(`**/api/channels/${other}/messages?*`, async (route) => {
    const response = await route.fetch();
    fetched();
    await go;
    await route.fulfill({ response });
  });
  await page.evaluate((id) => { window.opened = selectChannel(id); }, other);
  await held;
  await call(server.base, `/api/channels/${other}/messages`, { token: hearth.people[1].token, body: { content: 'Just in time' } });
  await until(() => line(maya, 'Just in time').count(), 'the message');
  release();
  await page.evaluate(() => window.opened);
  assert.equal(await line(maya, 'Just in time').count(), 1);
  noErrors(seats);
});
