// The casino's scripts and stylesheet are about a third of the app, so they aren't part of opening
// Peiskos. They load the first time something needs them: being at a fire (the casino is one tap
// away from there), opening it, or a casino update from the server. The files are listed in
// index.html's <template id="casino-files">, so the server versions them like every other script.
//
// Code outside the casino reaches it only through these two (scripts/check-client.mjs checks):
//   whenCasino(fn): runs fn now if the casino is loaded, otherwise loads it and runs fn after.
//   ifCasino(fn):   runs fn only if the casino is already loaded, and hands back what it returns.

let casinoLoad = null; // the promise of the files loading, once started
let casinoReady = false;
const casinoDone = new Set(); // files already in, so a retry after a dropped connection adds only the rest

function loadCasinoFiles() {
  if (casinoLoad) return casinoLoad;
  const files = $('#casino-files')?.content;
  const add = (ref, make) => new Promise((ok, fail) => {
    if (casinoDone.has(ref)) return ok();
    const el = make();
    el.onload = () => { casinoDone.add(ref); ok(); };
    el.onerror = () => { el.remove(); fail(new Error(`Couldn't load ${ref}`)); };
    (el.tagName === 'LINK' ? document.head : document.body).append(el);
  });
  const waits = [];
  const css = files?.querySelector('link')?.getAttribute('href');
  if (css) waits.push(add(css, () => Object.assign(document.createElement('link'), { rel: 'stylesheet', href: css })));
  // Added scripts run in the order they're added when async is off, like the page's own.
  const refs = [...(files?.querySelectorAll('script') ?? [])].map((s) => s.getAttribute('src'));
  for (const ref of refs) waits.push(add(ref, () => Object.assign(document.createElement('script'), { src: ref, async: false })));
  casinoLoad = (refs.length ? Promise.all(waits) : Promise.reject(new Error('No casino files listed in index.html'))).then(() => {
    casinoReady = true;
    for (const fn of casinoQueue.splice(0)) runCasino(fn);
    // A fire drawn before the casino loaded is missing its tournament winner's crown.
    if (state.voice && state.stageOpen) renderFire();
  }, (err) => {
    // The next try starts over, with whatever didn't arrive.
    casinoLoad = null;
    casinoQueue.length = 0;
    throw err;
  });
  return casinoLoad;
}
const casinoQueue = [];

function runCasino(fn) {
  try {
    return fn();
  } catch (err) {
    console.error(err);
  }
}

function whenCasino(fn) {
  if (casinoReady) return fn ? runCasino(fn) : undefined;
  if (fn) casinoQueue.push(fn);
  loadCasinoFiles().catch((err) => { console.error(err); if (fn) alertError(new Error("The casino didn't load. Check your connection and try again.")); });
}

function ifCasino(fn) {
  return casinoReady ? runCasino(fn) : undefined;
}

/** Loads the casino in the background, after the page has settled. */
function preloadCasino() {
  if (casinoLoad) return;
  const go = () => loadCasinoFiles().catch(() => {});
  if ('requestIdleCallback' in window) requestIdleCallback(go, { timeout: 3000 });
  else setTimeout(go, 1000);
}
