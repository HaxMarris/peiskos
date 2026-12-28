// Desktop wrapper: loads the bundled chat client, which asks the user for the
// server address on first launch and remembers it.
const { app, BrowserWindow, shell, Menu, desktopCapturer, ipcMain, nativeImage, nativeTheme, powerMonitor, systemPreferences } = require('electron');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const { startUpdateChecks } = require('./updater');
const appAudio = require('./app-audio');
const hotkeys = require('./hotkeys');
const activity = require('./activity');
const drawOverlay = require('./draw-overlay');
const tray = require('./tray');
const { fixOldShortcuts, refreshIcons } = require('./shortcuts');
const windowState = require('./window-state');
const { serveSecrets } = require('./secrets');

// The app's own folder, as a file:// address: the only pages the window may show.
const APP_URL = pathToFileURL(path.join(__dirname, 'app')).href + '/';
// What the app's pages use: microphone, camera and screen, alerts, full screen and the
// pointer for games, copying, and picking where sound plays.
const ALLOWED_PERMISSIONS = new Set(['media', 'display-capture', 'notifications', 'fullscreen', 'pointerLock', 'clipboard-sanitized-write', 'speaker-selection']);

// Peiskos used to be called Burrow. Keep the old settings folder (logins, servers, settings),
// which is named after the app, so renaming it doesn't log anyone out.
app.setPath('userData', path.join(app.getPath('appData'), 'Burrow'));

// Logins, in the system's locked storage where there is one.
serveSecrets();

// The page asks how long the computer has been left alone, to show you as away.
ipcMain.on('idle-seconds', (e) => { e.returnValue = powerMonitor.getSystemIdleTime(); });

// The page asks once, at start, whether it can share just one program's sound.
ipcMain.on('app-audio-supported', (e) => { e.returnValue = appAudio.supported(); });

// Keep running in the tray when the window is closed (off unless chosen), and start with the computer.
ipcMain.on('desktop-settings', (e) => { e.returnValue = tray.readSettings(); });
ipcMain.handle('desktop-settings-set', (_e, change) => tray.saveSettings({
  ...('closeToTray' in change ? { closeToTray: !!change.closeToTray } : {}),
  ...('openAtLogin' in change ? { openAtLogin: !!change.openAtLogin } : {}),
}));

// Only one copy of the app: opening it again brings back the window that's already running.
if (!app.requestSingleInstanceLock()) app.exit(0);
app.on('second-instance', (_e, argv) => {
  showWindow();
  takeLink(argv);
});

// peiskos://invite/<code>?server=<address> links, from an invite opened on the website. The page
// shows the invite and joins only when Join is pressed. Windows and Linux hand the link over as an
// argument; a Mac sends open-url, which can arrive before the window exists.
let pendingLink = null;
let pageWantsLinks = false;
function takeLink(argv) {
  const link = argv.find((a) => /^peiskos:\/\//i.test(a));
  if (link) openLink(link);
}
function openLink(link) {
  let url;
  try { url = new URL(link); } catch { return; }
  const code = /^\/([\w-]{1,32})\/?$/.exec(url.pathname)?.[1];
  const server = url.searchParams.get('server') ?? '';
  if (url.hostname !== 'invite' || !code || !/^https?:\/\/[^/?#]+$/i.test(server)) return;
  pendingLink = { server, code };
  deliverLink();
}
function deliverLink() {
  const win = BrowserWindow.getAllWindows().find((w) => !w.getParentWindow() && w.webContents.getURL().startsWith(APP_URL));
  if (!pendingLink || !pageWantsLinks || !win) return;
  win.webContents.send('invite-link', pendingLink.server, pendingLink.code);
  pendingLink = null;
}
ipcMain.on('invite-link-ready', () => { pageWantsLinks = true; deliverLink(); });
app.on('open-url', (e, link) => {
  e.preventDefault();
  if (app.isReady()) showWindow();
  openLink(link);
});
if (app.isPackaged) app.setAsDefaultProtocolClient('peiskos');
takeLink(process.argv);

function showWindow() {
  const win = BrowserWindow.getAllWindows()[0];
  if (!win) return createWindow();
  if (win.isMinimized()) win.restore();
  win.show();
  win.focus();
}

function createWindow({ hidden = false } = {}) {
  const last = windowState.load();
  const win = new BrowserWindow({
    // Shown once the page has drawn, so it opens on the app rather than a blank window.
    show: false,
    width: last.width ?? 1280,
    height: last.height ?? 800,
    ...(last.x !== undefined ? { x: last.x, y: last.y } : {}),
    minWidth: 480,
    minHeight: 400,
    // The app's own background, light or dark, for the moment before the page paints.
    backgroundColor: nativeTheme.shouldUseDarkColors ? '#1c1612' : '#f6f0e7',
    title: 'Peiskos',
    autoHideMenuBar: true,
    webPreferences: {
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      preload: path.join(__dirname, 'preload.js'),
    },
  });

  windowState.track(win);
  // Maximizing shows a window, so it waits until the window is shown anyway.
  win.once('show', () => {
    if (last.maximized) win.maximize();
    if (last.fullScreen) win.setFullScreen(true);
  });
  if (!hidden) {
    // Never left waiting on a page that's slow to draw.
    const fallback = setTimeout(() => { if (!win.isDestroyed()) win.show(); }, 3000);
    win.once('ready-to-show', () => { clearTimeout(fallback); win.show(); });
    win.once('show', () => clearTimeout(fallback));
  }

  // What was last picked to share, so its sound can follow (and, for a whole screen, which one it is).
  let pickedSource = null;
  let pickedDisplay = null;
  // Friends drawing on the screen you're sharing.
  ipcMain.on('draw-overlay', (_e, strokes) => drawOverlay.show(pickedDisplay, strokes));
  ipcMain.handle('app-audio-start', () => {
    if (!pickedSource) return null;
    return appAudio.start(pickedSource, (chunk) => { if (!win.isDestroyed()) win.webContents.send('app-audio-chunk', chunk); });
  });
  ipcMain.on('app-audio-stop', () => appAudio.stop());
  win.webContents.on('did-start-navigation', (e) => { if (e.isMainFrame && !e.isSameDocument) appAudio.stop(); });
  // Voice hotkeys that work while another program is in front.
  ipcMain.handle('hotkeys-set', (_e, binds) => hotkeys.set(binds, (name, down) => {
    if (!win.isDestroyed()) win.webContents.send('hotkey', name, down);
  }));
  ipcMain.on('hotkeys-permission', () => hotkeys.askPermission());

  // The game you're playing, for "Playing …" under your name.
  const games = activity.watch((name) => { if (!win.isDestroyed()) win.webContents.send('activity', name); });
  ipcMain.on('activity-refresh', () => games.repeat());
  win.webContents.on('did-finish-load', () => games.repeat());

  // Unread mentions on the dock or taskbar icon. Windows shows a small picture the page draws.
  ipcMain.on('set-badge', (_e, count, image) => {
    if (process.platform === 'win32') {
      win.setOverlayIcon(count && image ? nativeImage.createFromDataURL(image) : null, count ? `${count} unread` : '');
    } else app.setBadgeCount(count);
    tray.setUnread(count);
  });
  // Closing the window quits, unless the tray is turned on in settings: then Peiskos keeps
  // running there, so messages still arrive and voice stays connected.
  win.on('close', (e) => {
    if (app.isQuitting || !tray.readSettings().closeToTray || (!tray.active() && process.platform !== 'darwin')) return;
    e.preventDefault();
    win.hide();
    if (process.platform === 'darwin') app.dock?.hide();
  });
  win.on('show', () => { if (process.platform === 'darwin') app.dock?.show(); });
  win.webContents.on('did-start-navigation', (e) => {
    if (!e.isMainFrame || e.isSameDocument) return;
    hotkeys.stop();
    pageWantsLinks = false;
  });

  // Electron grants every permission to every frame unless told otherwise. Only the app's own
  // pages (and its games, which are files next to it) get what the app uses; YouTube's player and
  // anything else get nothing.
  // A popped-out stream or game is a blank window the page fills (see setWindowOpenHandler).
  const ownPage = (url) => typeof url === 'string' && (url.startsWith(APP_URL) || url === 'about:blank');
  win.webContents.session.setPermissionRequestHandler((_wc, permission, callback, details) => {
    callback(ALLOWED_PERMISSIONS.has(permission) && ownPage(details.requestingUrl));
  });
  win.webContents.session.setPermissionCheckHandler((_wc, permission, origin, details) => {
    // File pages have no origin of their own, so Chromium names them file:// or "null".
    const fromApp = ownPage(details?.requestingUrl) || origin === 'file://' || origin === 'file:///' || origin === 'null';
    return ALLOWED_PERMISSIONS.has(permission) && fromApp;
  });

  // YouTube's player (listen together) won't play without knowing which site it's on, and an
  // app page has no web address of its own to tell it.
  win.webContents.session.webRequest.onBeforeSendHeaders({ urls: ['https://www.youtube-nocookie.com/*'] }, (details, callback) => {
    const headers = details.requestHeaders;
    if (!headers.Referer || headers.Referer.startsWith('file:')) headers.Referer = 'https://github.com/HaxMarris/peiskos';
    callback({ requestHeaders: headers });
  });

  win.on('closed', () => {
    for (const child of popouts.values()) child.close();
    ipcMain.removeAllListeners('popout-on-top');
    appAudio.stop();
    drawOverlay.close();
    ipcMain.removeAllListeners('draw-overlay');
    hotkeys.stop();
    games.stop();
    ipcMain.removeAllListeners('activity-refresh');
    ipcMain.removeAllListeners('set-badge');
    ipcMain.removeHandler('hotkeys-set');
    ipcMain.removeAllListeners('hotkeys-permission');
    ipcMain.removeHandler('app-audio-start');
    ipcMain.removeAllListeners('app-audio-stop');
  });

  // Screen sharing: list screens and windows, let the page show a picker, then hand over the choice.
  win.webContents.session.setDisplayMediaRequestHandler(async (request, callback) => {
    // Electron throws when told "nothing chosen", though the page does get its "cancelled".
    const cancel = () => { try { callback({}); } catch {} };
    // Refused by the computer rather than by you: an empty list has the page say so.
    const refused = () => { cancel(); win.webContents.send('pick-screen', []); };
    if (process.platform === 'darwin' && systemPreferences.getMediaAccessStatus('screen') === 'denied') return refused();
    const thumbnailSize = { width: 320, height: 180 };
    let sources;
    try {
      // Windows are listed separately, and given up on if listing them stalls (it can on some Linux desktops).
      const [screens, windows] = await Promise.all([
        desktopCapturer.getSources({ types: ['screen'], thumbnailSize }),
        Promise.race([
          desktopCapturer.getSources({ types: ['window'], thumbnailSize }),
          new Promise((resolve) => setTimeout(() => resolve([]), 3000)),
        ]).catch(() => []),
      ]);
      sources = [...screens, ...windows];
    } catch {
      return refused(); // no permission to see the screen (macOS: System Settings > Privacy > Screen Recording)
    }
    if (!sources.length) return refused();
    ipcMain.emit('picked-screen', {}, null); // an earlier picker still open counts as cancelled
    ipcMain.once('picked-screen', (_e, id) => {
      const source = sources.find((s) => s.id === id);
      if (!source) return cancel();
      pickedSource = source.id;
      pickedDisplay = source.display_id || null;
      drawOverlay.close();
      // Where the program's own sound can be shared, the page adds it itself. Otherwise Windows
      // can share all of the computer's sound; other systems share none.
      const loopback = request.audioRequested && process.platform === 'win32' && !appAudio.supported();
      callback({ video: source, ...(loopback ? { audio: 'loopback' } : {}) });
    });
    win.webContents.send('pick-screen', sources.map((s) => ({ id: s.id, name: s.name, thumbnail: s.thumbnail.toDataURL() })));
  });

  // Links in messages open in the user's browser, never inside the app. The windows the page
  // opens itself are a popped-out stream and a popped-out game: ordinary windows that go behind
  // others and resize freely, kept on top only while their pin is on.
  const POPOUTS = {
    'peiskos-popout': { minWidth: 200, minHeight: 120, backgroundColor: '#000000' },
    'peiskos-game': { minWidth: 360, minHeight: 320, backgroundColor: '#f3f1ea' },
  };
  const popouts = new Map(); // frame name -> its window
  win.webContents.setWindowOpenHandler(({ url, frameName }) => {
    if (url === 'about:blank' && Object.hasOwn(POPOUTS, frameName)) {
      return {
        action: 'allow',
        overrideBrowserWindowOptions: { ...POPOUTS[frameName], autoHideMenuBar: true, title: 'Peiskos' },
      };
    }
    if (/^https?:\/\//i.test(url)) shell.openExternal(url);
    return { action: 'deny' };
  });
  win.webContents.on('did-create-window', (child, { frameName }) => {
    if (!Object.hasOwn(POPOUTS, frameName)) return;
    popouts.set(frameName, child);
    child.setMenu(null);
    child.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
    child.webContents.on('will-navigate', (e) => e.preventDefault());
    // A popped-out game is run by this window's page, which has to keep its pace while it's
    // minimized or hidden behind the game.
    if (frameName === 'peiskos-game') win.webContents.setBackgroundThrottling(false);
    child.on('closed', () => {
      if (popouts.get(frameName) !== child) return;
      popouts.delete(frameName);
      if (frameName === 'peiskos-game' && !win.isDestroyed()) win.webContents.setBackgroundThrottling(true);
    });
  });
  ipcMain.on('popout-on-top', (_e, on, which) => popouts.get(which === 'game' ? 'peiskos-game' : 'peiskos-popout')?.setAlwaysOnTop(!!on));
  win.webContents.on('did-start-navigation', (e) => { if (e.isMainFrame && !e.isSameDocument) for (const child of popouts.values()) child.close(); });
  win.webContents.on('will-navigate', (e, url) => {
    if (!url.startsWith(APP_URL)) {
      e.preventDefault();
      if (/^https?:\/\//i.test(url)) shell.openExternal(url);
    }
  });

  win.loadFile(path.join(__dirname, 'app', 'index.html'));
}

if (process.platform === 'win32') app.setAppUserModelId('chat.burrow.desktop'); // needed for notifications

app.on('before-quit', () => { app.isQuitting = true; });

app.whenReady().then(() => {
  if (process.platform !== 'darwin') Menu.setApplicationMenu(null);
  createWindow({ hidden: tray.openedHidden() });
  tray.createTray(showWindow);
  startUpdateChecks(() => BrowserWindow.getAllWindows()[0]);
  fixOldShortcuts();
  refreshIcons();
  app.on('activate', () => showWindow());
});

// Closing the last window quits on a Mac too, rather than leaving the app in the Dock.
app.on('window-all-closed', () => app.quit());
