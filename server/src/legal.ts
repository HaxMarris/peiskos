// The privacy policy and terms at /privacy and /terms. App stores ask for both, and the signup
// screen links to them. They describe what this code actually keeps, so change them together.
// Whoever runs the server fills in their name and a contact address in .env (LEGAL_NAME, LEGAL_CONTACT).

export interface LegalOptions {
  /** Who runs this server, as people should see it ("Maxwell"). */
  name?: string;
  /** Where people write about their data or a problem: an email address or a web address. */
  contact?: string;
  /** The address people open Peiskos at. */
  publicUrl?: string;
  /** How many days of daily backups are kept (0 when backups are off). */
  backupDays: number;
  /** Whether off-site backups are on. */
  offsite: boolean;
  /** Days an off-site copy is kept once it's old or deleted here (0: until whoever runs the server clears it). */
  offsiteDays: number;
}

/** The date these were last changed. Bump it whenever the wording changes. */
export const LEGAL_UPDATED = '21 December 2026';

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

/** The address in a MAIL_FROM like `Peiskos <you@example.com>`. */
export const mailAddress = (from?: string) => from?.match(/<([^>]+)>/)?.[1] ?? (from?.includes('@') ? from.trim() : undefined);

/**
 * Where people write about their data or child safety when LEGAL_CONTACT isn't set: the address
 * email is sent from, or support@ at its domain when that's a no-reply address nobody reads.
 */
export const fallbackContact = (from?: string) => {
  const address = mailAddress(from);
  const m = address?.match(/^(no-?reply|do-?not-?reply)@(.+)$/i);
  return m ? `support@${m[2]}` : address;
};

function contactHtml(contact?: string) {
  if (!contact) return 'the person who runs this server (ask in any hearth they host, or message them directly)';
  const href = /^https?:\/\//i.test(contact) ? contact : `mailto:${contact}`;
  return `<a href="${esc(href)}">${esc(contact)}</a>`;
}

function page(title: string, body: string, o: LegalOptions) {
  const site = o.publicUrl ? esc(new URL(o.publicUrl).host) : 'this server';
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<title>${title} · Peiskos</title>
<link rel="icon" href="/icon.svg" />
<style>
  @font-face { font-family: 'Fraunces'; src: url(/fonts/fraunces-600.woff2) format('woff2'); font-weight: 600; font-display: swap; }
  @font-face { font-family: 'Nunito Sans'; src: url(/fonts/nunito-sans.woff2) format('woff2'); font-weight: 200 1000; font-display: swap; }
  :root { --bg: #f6f0e7; --surface: #fffaf3; --text: #2f2620; --strong: #1f1813; --muted: #7d6d60; --line: #e2d6c4; --accent: #a8420f; color-scheme: light dark; }
  @media (prefers-color-scheme: dark) {
    :root { --bg: #1f1813; --surface: #2a211b; --text: #e9dfd3; --strong: #fff6ec; --muted: #a8998b; --line: #3b2f27; --accent: #f08a4b; }
  }
  * { box-sizing: border-box; }
  body { margin: 0; background: var(--bg); color: var(--text); font: 16px/1.6 'Nunito Sans', system-ui, -apple-system, 'Segoe UI', sans-serif; }
  main { max-width: 720px; margin: 0 auto; padding: 32px 16px 64px; }
  .card { background: var(--surface); border: 1px solid var(--line); border-radius: 14px; padding: 8px 24px 24px; }
  h1, h2 { font-family: 'Fraunces', Georgia, serif; font-weight: 600; color: var(--strong); line-height: 1.25; }
  h1 { font-size: 2rem; margin: 24px 0 4px; }
  h2 { font-size: 1.25rem; margin: 28px 0 8px; }
  a { color: var(--accent); }
  .muted { color: var(--muted); font-size: .9rem; }
  ul { padding-left: 1.25em; }
  li { margin: 4px 0; }
  nav { display: flex; gap: 16px; margin-bottom: 16px; font-weight: 700; }
  nav a { text-decoration: none; }
</style>
</head>
<body>
<main>
  <nav><a href="/">Peiskos</a><a href="/privacy">Privacy</a><a href="/terms">Terms</a><a href="/child-safety">Child safety</a></nav>
  <div class="card">
    <h1>${title}</h1>
    <p class="muted">For Peiskos at ${site}${o.name ? `, run by ${esc(o.name)}` : ''}. Last updated ${LEGAL_UPDATED}.</p>
    ${body}
  </div>
</main>
</body>
</html>`;
}

export function privacyPage(o: LegalOptions) {
  const runBy = o.name ? esc(o.name) : 'the person who runs this server';
  const backups = o.backupDays > 0
    ? `<li><b>Backups.</b> The server copies everything once a day and keeps the last ${o.backupDays} days of copies, so something you delete can stay in a backup for up to ${o.backupDays} days before it's gone from the server for good.${o.offsite ? ` Copies are also sent to a separate storage service in case the server is lost. ${o.offsiteDays ? ` Those are kept for ${o.offsiteDays} days, so something you delete is gone from there about ${o.offsiteDays} days later.` : ` Those can be kept longer, until ${runBy} clears them.`}` : ''}</li>`
    : '';
  return page('Privacy policy', `
    <p>Peiskos is a place to chat, talk and hang out with friends. It runs on its own server, managed by ${runBy}. There are no ads, nothing is sold, and there's no tracking or analytics. This page says what the server keeps, who can see it, and how you get it back or deleted.</p>

    <h2>What Peiskos keeps</h2>
    <ul>
      <li><b>Your account:</b> your username, display name, password (scrambled so it can't be read), email address, and whatever you add to your profile: picture, banner, bio, birthday, color and status. Also your settings, like quiet hours and your time zone.</li>
      <li><b>What you post:</b> messages and their earlier versions when you edit them, reactions, files, pictures and the descriptions you add to them, voice messages, polls and votes, times you can make, shared lists, events, stickers and emoji you add, saved messages and reminders. Large photos are resized before they're sent, which also removes hidden details like where they were taken. Smaller photos, videos and other files are kept exactly as you send them.</li>
      <li><b>Where you are:</b> the hearths and groups you're in, your roles and nicknames, your friends and the people you've blocked, and what you've read, which is how other people in a conversation can see you've seen a message.</li>
      <li><b>Logins:</b> for each device you're logged in on, a description of the browser or app, its IP address, and when it was last used, so you can see them under Login and security and log them out. Logins you don't use for 30 days end on their own. Passkeys and two-step login keep only what's needed to check them.</li>
      <li><b>Unsent messages:</b> a message you've started typing but not sent, one per room, so it's there on your other devices. It's deleted when you send it or clear the box.</li>
      <li><b>Time capsules:</b> the text and files you seal until a day you pick. Nobody in the hearth can open one before then; on its day it's posted in its room like a message. Throw one away, or delete your account, and the ones still sealed are deleted.</li>
      <li><b>Movies:</b> a movie you add to a hearth's shelf for the theater at the fire: the file, its name, length and size, and that you added it. Everyone in that hearth can watch it. It's deleted when someone takes it off the shelf, or once nobody has put it on for 14 days (or however long the server is set to keep them).</li>
      <li><b>Your look on hearth maps:</b> the character you put together. Where you walk on a map is kept only in memory while you're on it, and only people on that map see it.</li>
      <li><b>Clips at the fire:</b> only if everyone at a fire says yes to clips, and only for people who said yes. While clips are on, your own app records your own voice and sends it to the server, which deletes it again within about a minute and a half unless someone presses "Clip that" to keep the last 30 seconds. Clips get a written-out version (transcript) made later on the server itself, by a program that runs there. Anyone who can see that fire can listen to its clips. They stay until someone who said yes, or a moderator, deletes them. You can take yourself out at any time, which cuts your voice out of the clips made while you were in.</li>
      <li><b>Time at the fire:</b> when you join and leave voice, which unlocks fire decorations, achievements and the year in review.</li>
      <li><b>Games:</b> in each hearth, your play chips, the items, pets, seats and backgrounds you've won or unlocked, the fish you've caught, your scores, and any trivia questions or words you add for your hearth's games. Drawings, clues and answers during a game are passed between the players and aren't saved.</li>
      <li><b>Achievements:</b> the badges on your profile, worked out from the things above.</li>
      <li><b>Calendar feed:</b> if you turn it on, a private address (stored scrambled) that your calendar app uses to fetch your hearths' events.</li>
      <li><b>Notifications:</b> if you turn them on, the address your browser or phone gives the server to deliver them.</li>
      <li><b>Crash reports:</b> when the app hits an error, the error and where in the app it happened, which app it was and its browser or system version, and your account, so it can be fixed. Only the latest 200 are kept.</li>
      <li><b>Feedback:</b> what you write with Send feedback, the screenshot if you add one, and which app and version you were using.</li>
      <li><b>Safety records:</b> reports you send or that are made about you, to a hearth's moderators or to ${runBy}, including a copy of the reported message, bans, and a log of moderator actions in each hearth. When a moderator deletes someone's message, the start of it is kept in that log.</li>
    </ul>

    <h2>Being online</h2>
    <p>While Peiskos is open on any of your devices, you show as online to people you share a hearth with and to your friends. After 10 minutes without using any of them, you show as away. If you use the desktop app, it also shows the name of the game you're playing, unless you turn off "Show the game I'm playing". Nothing else about your computer leaves it. When you join a fire, everyone who can see that fire sees you there (and, while you're in, when you're talking and when your connection is weak), including on their Home page, and when two friends sit down at a fire the rest of the hearth gets a note saying so. None of this is saved: the server only keeps when each login was last used and your time at the fire.</p>

    <h2>What Peiskos doesn't keep</h2>
    <ul>
      <li>Voice calls, video and screen shares aren't recorded, except for clips everyone at the fire agreed to (above). They're end-to-end encrypted, so the server passes them along without being able to listen or watch.</li>
      <li>Fireside chat (the text chat at a fire) is gone once everyone leaves the fire, unless the hearth's host chose to keep that fire's chat.</li>
      <li>Your location, when you share it on the way to an event (meet-up). Your device sends it only while Peiskos is open, and only after you tap Share. The server keeps the latest one in memory and never saves it. The others going see how far you are from the meeting place and in which direction: to about 10 metres and 5 degrees within 2 km, which together come close to where you are, and to about 500 metres and one of eight directions further away. They don't see a map or your coordinates. It's dropped when you stop, when you arrive, after 15 minutes without an update, and 3 hours after the event starts.</li>
      <li>The server doesn't keep a record of the pages you open or what you do in the app beyond what's listed above.</li>
    </ul>
    <p>Text messages and files are not end-to-end encrypted. They're stored on the server so they're there on all your devices, which means ${runBy} could technically read them. They won't, except to deal with a report or a legal obligation.</p>

    <h2>Who sees what</h2>
    <ul>
      <li><b>Other people</b> see what you post in the hearths, rooms and conversations you share with them, your profile and achievements, and whether you're online. In a hearth's games they also see your chips and wins on its leaderboards, your seat, pet and catches.</li>
      <li><b>Invite links:</b> anyone who has a hearth's invite link can see its name, picture, description, how many members it has and who made the link, and so can apps that show a preview of the link.</li>
      <li><b>Moderators and hosts</b> of a hearth can see reports and the moderator log for it, and remove messages there.</li>
      <li><b>${o.name ? esc(o.name) : 'Whoever runs the server'}</b> sees a list of accounts with when each was made and last used, how many devices are logged in, how much storage and how many messages each has, and who's online or at a fire right now, plus crash reports and feedback. They can reset a password, log someone out, or delete an account.</li>
      <li><b>The server's cloud provider</b> stores the server's disk, and backups go to a storage service if they're turned on. Neither uses your data for anything else.</li>
      <li><b>Email:</b> your address is used only to confirm it and to send password reset codes, through the server's email provider. No newsletters.</li>
      <li><b>Notifications in a browser</b> pass through your browser's notification service (Apple, Google or Mozilla), encrypted so that service can't read them.</li>
      <li><b>Notifications in the phone apps</b> pass through Apple (iPhone) or Google (Android) so your phone can show them. They carry who wrote, where, and the start of the message, which Apple or Google can read on the way. Turn off <i>Show names and message text in alerts</i> in your account and they only say "New message".</li>
      <li><b>Link previews and GIF search</b> are fetched by the server itself, so the websites and the GIF service (KLIPY) see the server, not you. KLIPY does see the words you search for, along with an anonymous code that's the same each time you search, so it can tell searches came from the same person without knowing who.</li>
      <li><b>Calendar apps:</b> if you add your events to Google, Apple or Outlook calendar, that service fetches your hearths' events (name, time, place and description) from your private address every so often, and keeps them under its own privacy policy. Turning the feed off stops it.</li>
      <li><b>Joint fires:</b> if your hearth shares a fire with a group on another Peiskos server, the people at that fire see your name there, and that server learns your name in the hearth and when you sit down. Your voice goes through that server's voice service, encrypted so it can't listen, and it sees your IP address while you're there. Joint fires are off unless the people running both servers turn them on.</li>
      <li><b>Listen together</b> and YouTube links play in YouTube's privacy-enhanced player, which loads from YouTube in your app, so YouTube sees your IP address while it plays.</li>
    </ul>

    <h2>How long it's kept</h2>
    <ul>
      <li>Your account and what you post stay until you delete them. A deleted message, its earlier versions and its files are removed from the server straight away.</li>
      <li>Logins end after 30 days unused. Crash reports roll off after the newest 200, and feedback after the newest 300, or sooner when ${runBy} deletes it.</li>
      ${backups}
    </ul>

    <h2>Your choices</h2>
    <ul>
      <li><b>Get a copy:</b> Your account › Your data › Download my data gives you a zip of your account, your messages and the files you sent.</li>
      <li><b>Fix or remove things:</b> edit or delete your messages, change your profile, or remove your email under Your account › Login and security at any time.</li>
      <li><b>Delete your account:</b> Your account › Your data › Delete my account. You choose whether your messages and files are deleted too or stay as "Deleted user". Your profile, email, friends, blocks, logins, passkeys, notification addresses, unsent messages, calendar feed, saved messages and reminders are removed either way. Your reactions, votes, time at the fire, game progress and any feedback you sent stay, under "Deleted user".</li>
      <li><b>Anything else</b>, including a question about your data, a correction, or a complaint: contact ${contactHtml(o.contact)}. If you're in the EU or UK you can also complain to your data protection authority.</li>
    </ul>

    <h2>Children</h2>
    <p>Peiskos is for people 13 and older. If you learn that someone under 13 has an account, contact ${contactHtml(o.contact)} and it will be deleted.</p>

    <h2>Changes</h2>
    <p>If this policy changes, the date at the top changes too. Big changes are announced in the app before they take effect.</p>
  `, o);
}

export function termsPage(o: LegalOptions) {
  const runBy = o.name ? esc(o.name) : 'the person who runs this server';
  return page('Terms of use', `
    <p>Peiskos is a small, friendly place, and these terms are here to keep it that way. By making an account you agree to them and to the <a href="/privacy">privacy policy</a>.</p>

    <h2>Who can use it</h2>
    <ul>
      <li>You must be 13 or older, and old enough where you live to agree to these terms on your own.</li>
      <li>One person per account. Keep your password to yourself; you're responsible for what happens on your account.</li>
    </ul>

    <h2>What's not allowed</h2>
    <p>There is no tolerance for objectionable content or abusive users. Don't post, share or do any of these:</p>
    <ul>
      <li>Harassment, bullying, threats, or hate aimed at people for who they are.</li>
      <li>Sexual content involving anyone under 18, of any kind, or trying to exploit a minor. It is reported to the authorities. See the <a href="/child-safety">child safety standards</a>.</li>
      <li>Sexual or graphic content shared with people who didn't choose to see it, or anyone's private pictures without their consent.</li>
      <li>Encouraging self-harm or violence.</li>
      <li>Other people's private information, posted without their permission.</li>
      <li>Anything illegal, including pirated material you don't have the right to share.</li>
      <li>Spam, scams, malware, or impersonating someone.</li>
      <li>Trying to break into accounts, overload the server, or get around a ban or block.</li>
    </ul>

    <h2>Keeping it safe</h2>
    <ul>
      <li>You can report a message, block a person, or leave a hearth at any time. Report to moderators goes to that hearth's moderators; Report to Peiskos, on any message including direct messages, goes to ${runBy}.</li>
      <li>Hosts and moderators can remove messages and people from their hearths. ${runBy} can remove anything, or suspend or delete any account, that breaks these terms, usually within 24 hours of a report.</li>
      <li>To report something to ${runBy} directly, contact ${contactHtml(o.contact)}.</li>
    </ul>

    <h2>Your content</h2>
    <p>What you post is yours, including drawings, answers, and questions or words you add to games. You give Peiskos permission to store it, back it up, show it to the people you shared it with and send them alerts about it, which is all it's used for. Only post things you have the right to share. If you believe something posted here infringes your copyright, contact ${contactHtml(o.contact)}.</p>

    <h2>Games and play chips</h2>
    <p>The casino and the other games at the fire are played with free play chips. Chips come free every day, belong to one hearth, and can't be bought with money. Nothing real can be won: chips, cases, items, skins, pets, seats, backgrounds and everything else in the games have no money value, and they can't be bought, sold, cashed out or moved to another hearth. Chips and items only change hands between people inside a game, like a poker hand or a case battle. Prices, odds and items can be changed, and chips and items can be reset, at any time. Don't trade them for real money or anything else of value.</p>

    <h2>Things from others</h2>
    <p>GIF search is provided by KLIPY. Fireside Trivia uses questions from <a href="https://opentdb.com/">Open Trivia DB</a>, licensed under <a href="https://creativecommons.org/licenses/by-sa/4.0/">CC BY-SA 4.0</a>. Emoji are Google's Noto Emoji, under the Apache License 2.0.</p>

    <h2>No guarantees</h2>
    <p>Peiskos is run by a person, for friends, free of charge. It's provided as it is: it may go down, lose things, or change, and there's no promise it will always be available. Keep your own copies of anything important. As far as the law allows, ${runBy} isn't liable for losses from using it.</p>

    <h2>Leaving</h2>
    <p>You can delete your account whenever you want under Your account › Your data. An account that breaks these terms can be suspended or deleted.</p>

    <h2>Changes</h2>
    <p>If these terms change, the date at the top changes too, and big changes are announced in the app. Using Peiskos after a change means you accept the new terms.</p>
  `, o);
}

/** Child safety standards, at /child-safety. Google Play asks every social app for a public page like this. */
export function childSafetyPage(o: LegalOptions) {
  const runBy = o.name ? esc(o.name) : 'the person who runs this server';
  return page('Child safety standards', `
    <p>Peiskos has zero tolerance for child sexual abuse and exploitation (CSAE). This page sets out what isn't allowed, how to report it, and what happens when it's found.</p>

    <h2>What isn't allowed</h2>
    <ul>
      <li>Child sexual abuse material (CSAM) of any kind, including drawn, edited or computer-generated images of minors, and links to it.</li>
      <li>Grooming: building a relationship with a minor in order to sexually abuse or exploit them, online or offline.</li>
      <li>Sexual messages, requests or images sent to or asked of anyone under 18.</li>
      <li>Sextortion: threatening to share someone's intimate images to get more images, money or anything else.</li>
      <li>Sexualizing minors in words, pictures or roleplay, and trafficking or selling minors.</li>
    </ul>
    <p>Peiskos is for people 13 and older. Accounts of anyone younger are deleted.</p>

    <h2>How to report it</h2>
    <ul>
      <li><b>In the app:</b> open the menu on any message, in a hearth or a direct message, choose Report to Peiskos, and pick Child safety. It goes straight to ${runBy}, who is emailed about it, and the person you report isn't told who reported them. In a hearth, Report to moderators also tells that hearth's moderators.</li>
      <li><b>Directly to ${runBy}:</b> contact ${contactHtml(o.contact)}. Use this for anything that isn't a message, like a profile or something said in voice, or if you'd rather not report in the app.</li>
      <li><b>To the authorities:</b> if a child is in immediate danger, call your local emergency number. You can also report to the <a href="https://report.cybertip.org/">NCMEC CyberTipline</a> (United States) or your country's hotline listed by <a href="https://www.inhope.org/EN/articles/where-can-i-report">INHOPE</a>.</li>
    </ul>

    <h2>What happens</h2>
    <ul>
      <li>Reports of child safety concerns are reviewed first, usually within 24 hours.</li>
      <li>The content is removed and the account is banned. Ban evasion leads to the new account being removed too.</li>
      <li>Apparent CSAM is reported to the National Center for Missing &amp; Exploited Children (NCMEC), as US law requires, and to other authorities where the law calls for it. What's needed for that report is preserved, and is otherwise kept out of reach.</li>
      <li>Peiskos cooperates with law enforcement requests made through proper legal process.</li>
    </ul>

    <h2>Child safety contact</h2>
    <p>${runBy[0].toUpperCase() + runBy.slice(1)} is the point of contact for child safety and CSAM prevention on Peiskos: ${contactHtml(o.contact)}.</p>
    <p>See also the <a href="/terms">terms of use</a> and the <a href="/privacy">privacy policy</a>.</p>
  `, o);
}
