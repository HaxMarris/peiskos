# End-to-end tests

These use Peiskos for real: chatting, direct messages, sitting at the fire, and the games. Each
test file starts its own Peiskos server with an empty database, makes a hearth, and opens one
Chromium window per friend. The windows then click, type and draw their way through, and the test
checks what each friend sees.

Everything is the real thing except the voice call: there is no LiveKit server here, so the call
connects to nothing. Peiskos's own server still seats everyone at the fire, which is all the games
go by.

| File | What it plays |
| --- | --- |
| `chat.test.mjs` | A room (send, reply, edit, react, delete), an @mention showing the current name, a direct message, sitting at the fire and muting, and Fireside Angler opening |
| `notices.test.mjs` | Notices floating over the app: the one about friends at a fire going once you sit down, the unread bar staying under the fire on a phone |
| `invite-signup.test.mjs` | Signing up from a hearth invite where new people need one: the invite card, no signup link asked for, landing in the hearth; a pasted invite link |
| `call-invites.test.mjs` | Inviting people to a fire from the call: the picker, the ring, saying no, the card in the direct message, a friend outside the hearth getting in from the ring |
| `fire.test.mjs` | The game picker and the fire's game bar: start, join, full, leave, the host ending it. A Melon Bomber match reaching a second player. |
| `fire-reactions.test.mjs` | Seat reactions: an emoji floating up from your seat for everyone, poking the fire, the picker by keyboard |
| `fire-event.test.mjs` | An event on now at a fire: the lights and banner, a seat kept for someone going, the sidebar saying where it's on |
| `meetup.test.mjs` | An event with a meeting place: sharing where you are on the way, others seeing how far off, sharing turning off on arrival |
| `capsules.test.mjs` | A time capsule sealed from the + menu with a photo, then opened at the fire for everyone sitting there |
| `made-games.test.mjs` | Made games: a quiz written in the game picker, played by two, removed by the host mid-game; hot takes with a slider each |
| `party-games.test.mjs` | Same Page (and its result reaching the league), Odd One Out, Fireside Trivia |
| `hearthland.test.mjs` | The hearth map: walking into a fire's ring joins its call and out leaves, Sit down and back, a new look showing for others |
| `cabins.test.mjs` | Cabins: a plot from the camp editor, claimed at its door, furnished inside, a new outside, a friend seeing it and visiting |
| `pets.test.mjs` | Pets: one picked in the look editor follows you on the map and friends see it; a casino pet takes its place in that hearth |
| `trails.test.mjs` | Trails: signs from the camp editor lead to another hearth's map (at its trail back if it has one) and into the wilds |
| `map-call.test.mjs` | The map call: Talk on the map, someone at a fire in it too, who may have its key, a private fire taking its people out of it |
| `map-editor.test.mjs` | The camp editor: dragging the lodge, a path, a rock, Undo, a bigger map, a friend seeing it saved, Start over, the keyboard, the lake refusing a building, a fire taken off and put back, Cancel asking first |
| `fishing.test.mjs` | Fishing together: a friend at the fire seeing who's fishing and joining them, the shared dock's bonus, a good catch stirring up the water and being cheered |
| `camp.test.mjs` | The camp: fish caught putting builds on the map, the Camp panel, being told when something goes up |
| `drawing-games.test.mjs` | Sketch & Guess, Sketchpad |
| `smoke-signals.test.mjs` | Smoke Signals: three and four players, someone leaving mid-game |
| `stockpile.test.mjs` | Two whole rounds of Stockpile |
| `recap.test.mjs` | The year at the fire shown at a fire: the offer to watch, cards turning for both, stopping it |
| `tapes.test.mjs` | Clips at the fire: asking everyone, Clip that, the clips list, a no keeping them off |
| `theater.test.mjs` | The movie theater: adding a movie, playing it for everyone, pausing from another window, stopping and removing it |
| `streams.test.mjs` | The volume control on a shared screen (stood in for, with no call): not covered by the fireside chat, dragged by a finger without scrolling, and a sheet still scrolling past a slider |
| `listen.test.mjs` | Listen together with a stand-in YouTube player: Tap to play when the browser holds it back, the hidden player's size, a video that won't play |
| `around.test.mjs` | Around tonight: saying you're up for a fire, others seeing the seats fill, the third person alerting the rest, taking it back |
| `holidays.test.mjs` | The holiday season: a gift left at the fire waiting at a friend's seat and opened there, and the map under snow in December and green after New Year's |
| `casino.test.mjs` | Chips, blackjack, slots, cases, the poker table, a case battle |
| `league.test.mjs` | The hearth league: last season's champion on a pennant at the fire, the standings it opens, turning the league off |
| `puzzle.test.mjs` | Kindling, the daily puzzle: opened from the hearth's today box, solved, the day's post in the room, a friend playing from it on a phone |
| `ashwood.test.mjs` | Ashwood: the lobby, a friend walking on the host's trail, a swing the host lands, a drop going into the right bag on the server |
| `says-why.test.mjs` | Failures that say why: a mic never answered or lost mid-call, a blocked player or game page, a failed upload, a stopped live connection, a refused copy, a location that never comes |

## Running them

```
cd server && npm ci
cd ../e2e && npm install && npx playwright install chromium
npm test                                  # everything, about two minutes
node --test --test-timeout=240000 party-games.test.mjs       # one file
node --test --test-name-pattern="Same Page" party-games.test.mjs
```

They also run on every pull request (the "Games at the fire, end to end" check). When a test
fails, a picture of every player's screen is saved in `e2e/failures/` (on GitHub: the
`game-failures` artifact of the run).

## Writing one

`lib.mjs` has the pieces: `fireWith(t, base, ['Maya', 'Theo'])` gives a hearth and a seat per
friend; `openApp(base, person)` opens the app without sitting down, and `closeWhenDone(t, seats)` closes those windows (with pictures if the test failed); `startGame(seat, 'trivia')` and `joinGame(seat)` use the same buttons a person would;
`seat.game()` is the game's own page; `sees(locator, text)` waits for a page to catch up.

Games keep time on the host's copy. `startGame` takes over that window's clock, so
`await host.wait(30.5)` jumps half a minute ahead instead of waiting it out. Keep Playwright at
1.63 or later (tested): 1.56's clock could undo a jump now and then on a busy machine (`clock.test.mjs`
checks for it). A jump only moves the host's time, not the messages between windows, so when a
player's clock sends something just before the host's runs out, wait until the host has it
before jumping the host ahead.

The casino's cards and reels are random, so its tests check what must always be true (whose cards
you can see, whose turn it is, that chips add up) and not who wins.
