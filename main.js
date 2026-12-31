'use strict';
/* OMA-Browser v36 — Chromium engine edition (Electron 45).
 * v36 embeds the Ghostery adblocker engine
 * (@ghostery/adblocker-electron, MPL-2.0) as the Shield engine
 * with auto-updating filter lists (see shield.js); v35 memory
 * minimization is kept (engine loads on first shield use).
 *
 * v15 switched from Tauri/WebKitGTK to Chromium (Electron) and added
 * a download handler, but downloads could still look broken: when
 * the XDG download folder is not configured, Electron's
 * app.getPath('downloads') returns the home folder itself, so files
 * landed in ~/ instead of the Downloads folder and looked lost.
 * v16 resolves the real download folder (saved setting, then
 * ~/.config/user-dirs.dirs, then an existing ~/다운로드 or
 * ~/Downloads), shows a downloads list with progress in the
 * toolbar, adds right-click "Save link as…", shows the Chromium /
 * Electron version in the tab strip and Settings, and adds
 * download settings (folder picker, ask-where-to-save).
 */
const fs = require('fs');
const os = require('os');
const path = require('path');

/* v24 crash log: the app used to die with no error screen and no
   trace. Everything important (startup steps, filter load, memory
   guard stage changes, renderer/GPU/child deaths, uncaught errors,
   quit reason) is appended to a log file the user can open:
   $XDG_STATE_HOME/oma-browser/oma-browser.log
   (default ~/.local/state/oma-browser/oma-browser.log).
   OMA_BROWSER_LOG overrides the path. Logging must never throw. */
const LOG_FILE = process.env.OMA_BROWSER_LOG || path.join(
  process.env.XDG_STATE_HOME || path.join(os.homedir(), '.local', 'state'),
  'oma-browser', 'oma-browser.log');
let logReady = false;
function logLine(msg) {
  try {
    if (!logReady) {
      fs.mkdirSync(path.dirname(LOG_FILE), { recursive: true });
      try {
        if (fs.statSync(LOG_FILE).size > 1024 * 1024) {
          fs.renameSync(LOG_FILE, LOG_FILE + '.old');
        }
      } catch (e) { /* no log yet */ }
      logReady = true;
    }
    fs.appendFileSync(LOG_FILE,
      `${new Date().toISOString()} ${msg}\n`);
  } catch (e) { /* never let logging kill the app */ }
  try { console.log('OMA-Browser:', msg); } catch (e) { /* ignore */ }
}
function logError(where, err) {
  logLine(`ERROR ${where}: ${err && err.stack ? err.stack : err}`);
}

let electron = {};
try { electron = require('electron'); } catch (e) { /* plain-Node tests */ }
const {
  app, BrowserWindow, WebContentsView, ipcMain, session, shell, Menu, dialog, nativeImage,
} = electron;

/* v36: Shield engine is Ghostery (@ghostery/adblocker-electron,
   MPL-2.0), embedded in shield.js. The module is required at boot
   but the engine + filter lists load only on first shield use
   (v35 memory intent), from the bundled offline snapshot /
   serialized cache, and lists refresh when their declared
   Expires passes. A missing/corrupt snapshot must not kill
   startup: fall back to the built-in domain list only. */
let shield = null;
let shieldFailed = false;
function getShield() {
  if (shield || shieldFailed) return shield;
  try {
    const { Shield } = require('./shield');
    shield = new Shield({
      snapshotDir: path.join(__dirname, 'shield-lists'),
      stateDir: path.join(app.getPath('userData'), 'shield'),
      // Chromium network stack: system proxy/TLS behaviour matches
      // the pages themselves; plain Node fetch is the fallback.
      fetchImpl: (electron.net && electron.net.fetch)
        ? (url, init) => electron.net.fetch(url, init)
        : undefined,
      log: logLine,
    });
  } catch (e) {
    shieldFailed = true;
    logError('shield engine load (continuing with built-in list)', e);
  }
  return shield;
}
function ensureShieldEngine() {
  const sh = getShield();
  if (!sh) return null;
  try { return sh.ensureEngine(); }
  catch (e) {
    logError('shield engine start (continuing with built-in list)', e);
    shieldFailed = true;
    shield = null;
    return null;
  }
}

/* v26: version comes from package.json only. Hard-coding it in
   several files is how a build ended up showing v0.21 on top and
   v0.19 at the bottom (stale files mixed into the build folder). */
const VERSION = (() => { try { return require('./package.json').version; } catch { return '0.36.0'; } })();
logLine(`start v${VERSION} pid=${process.pid} argv=${JSON.stringify(process.argv.slice(1))}`
  + ` appimage=${process.env.APPIMAGE || '-'} electron=${process.versions.electron || '-'}`
  + ` chrome=${process.versions.chrome || '-'} log=${LOG_FILE}`
  + ` exe=${process.execPath}`);
const SHELL_H = 138;
const PRIVATE_H = 38;
const CHROME_MAJOR = String(process.versions.chrome || '134').split('.')[0];
const DEFAULT_UA = `Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/${CHROME_MAJOR}.0 Safari/537.36`;

/* Memory budget 1.5GB. Chromium switches must be set before ready:
   cap each renderer V8 heap, renderer process count and disk/media
   caches. The budget is a soft ceiling, not a kill switch: the guard
   below acts in stages well before it is full (75% suspend oldest
   background tabs, 85% also clear HTTP cache, 95% suspend every
   background tab incl. pinned/audible), so filling up sheds tabs
   instead of crashing the app. The active tab is never suspended;
   its heap cap + crash recovery are the last line for a single
   runaway page. */
const MEMORY_BUDGET_MB = 1536;
if (app && app.commandLine) {
  app.commandLine.appendSwitch('js-flags', '--max-old-space-size=512');
  app.commandLine.appendSwitch('renderer-process-limit', '4');
  app.commandLine.appendSwitch('disk-cache-size', String(128 * 1024 * 1024));
  app.commandLine.appendSwitch('media-cache-size', String(32 * 1024 * 1024));
  app.commandLine.appendSwitch('disable-features', 'TranslateUI,OptimizationHints,MediaRouter,AutofillServerCommunication,InterestFeedContentSuggestions,MediaSessionService,BackForwardCache'); // v35: no frozen pages held in RAM for instant back; back reloads
}
if (!app || typeof app.whenReady !== 'function') {
  // Plain-Node unit-test import: export pure helpers only.
  module.exports = { sanitizeFilename, uniquePath, normalize, memoryStage, suspendCandidates, parseMeminfo, LOG_FILE };
} else if (process.env.BUFFLO_DISABLE_GPU === '1') app.disableHardwareAcceleration();
if (app && app.setName) app.setName('OMA-Browser');
/* v30: pin the profile directory. The single-instance lock lives in
   userData, so if the profile path ever depends on the app/product
   name (bufflobrowser vs OMA-Browser), an old copy and a new copy
   hold different locks, run side by side, and the old window is the
   one the user keeps seeing after a build. One fixed path for every
   install (deb, AppImage, ~/.local copy) means one lock. An explicit
   --user-data-dir (separate test profile) is left alone. */
if (app && app.setPath && app.getPath
    && !process.argv.some(a => a.startsWith('--user-data-dir'))) {
  try {
    app.setPath('userData', process.env.OMA_BROWSER_USER_DATA
      || path.join(app.getPath('appData'), 'OMA-Browser'));
  } catch (e) { /* keep default */ }
}

/* ---------------- state ---------------- */
let browserWin = null;
let shellView = null;
let sidebarView = null;
let sidebarOpen = true;
let sidebarW = 260;
let settingsWin = null;
let shellH = SHELL_H;
let counter = 1;
const tabs = new Map(); // label -> tab record (insertion ordered)
let activeLabel = null;
const privates = new Map(); // label -> {win, shell, view, shield, ua, blocked}
const config = {
  engine: 'duckduckgo', shield: true, ua: '',
  maxLive: 5, idleMinutes: 10,
  blockExtra: [], allow: [], cosmetic: true,
  downloadDir: '', askDownload: false, zoomByHost: {}, permissions: {},
};
/* Download settings persist in the main process (not only in the
   settings page localStorage) so a download works correctly even
   before the settings page has loaded and pushed its config. */
function configFile() {
  try { return path.join(app.getPath('userData'), 'bufflobrowser-config.json'); }
  catch (e) { return ''; }
}
function loadPersistedConfig() {
  try {
    const raw = JSON.parse(fs.readFileSync(configFile(), 'utf8'));
    if (raw && typeof raw === 'object') {
      if (typeof raw.downloadDir === 'string') config.downloadDir = raw.downloadDir;
      config.askDownload = raw.askDownload === true;
      if (raw.zoomByHost && typeof raw.zoomByHost === 'object') config.zoomByHost = raw.zoomByHost;
      if (raw.permissions && typeof raw.permissions === 'object') config.permissions = raw.permissions;
    }
  } catch (e) { /* first run */ }
}
function savePersistedConfig() {
  try {
    const file = configFile();
    if (!file) return;
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, JSON.stringify({
      downloadDir: config.downloadDir, askDownload: config.askDownload,
      zoomByHost: config.zoomByHost || {}, permissions: config.permissions || {},
    }, null, 2));
  } catch (e) { /* ignore */ }
}
const blockedByContents = new Map(); // webContents.id -> count
const closedTabs = []; // v21: Ctrl+Shift+T restore stack (max 25)
const downloadItems = new Map(); // id -> Electron DownloadItem (pause/resume/cancel)

/* ---------------- shield (network level) ---------------- */
const BLOCK = [
  'doubleclick.net', 'googlesyndication.com', 'googleadservices.com',
  'google-analytics.com', 'googletagmanager.com', 'connect.facebook.net',
  'analytics.twitter.com', 'ads.linkedin.com', 'bat.bing.com', 'hotjar.com',
  'fullstory.com', 'mixpanel.com', 'segment.com', 'amplitude.com', 'criteo.com',
  'taboola.com', 'outbrain.com', 'adnxs.com', 'amazon-adsystem.com',
  'scorecardresearch.com', 'quantserve.com', 'moatads.com', 'adsrvr.org',
  'pubmatic.com', 'rubiconproject.com', 'openx.net', 'smartadserver.com',
  'yieldmo.com', 'sharethrough.com', '33across.com', 'teads.tv',
  'adservice.google.com', 'pagead2.googlesyndication.com', 'tpc.googlesyndication.com',
  'ads.google.com', 'ad.doubleclick.net', 'stats.g.doubleclick.net',
  'connect.facebook.com', 'analytics.facebook.com',
  'static.ads-twitter.com', 'ads-api.twitter.com', 'ads.pinterest.com', 'ct.pinterest.com',
  'snap.licdn.com', 'px.ads.linkedin.com', 'analytics.tiktok.com', 'ads.tiktok.com',
  'tr.snapchat.com', 'sc-static.net', 'ads.reddit.com', 'pixel.reddit.com',
  'clarity.ms', 'c.clarity.ms', 'mouseflow.com', 'luckyorange.com',
  'inspectlet.com', 'crazyegg.com', 'optimizely.com', 'vwo.com', 'abtasty.com',
  'kameleoon.com', 'contentsquare.net', 'heap.io', 'heapanalytics.com', 'logrocket.com',
  'sentry.io', 'bugsnag.com', 'newrelic.com', 'nr-data.net',
  'adform.net', 'adition.com', 'adkernel.com', 'admanmedia.com', 'admixer.net',
  'adsafeprotected.com', 'advertising.com', 'adzerk.net', 'bidswitch.net',
  'casalemedia.com', 'contextweb.com', 'criteo.net', 'demdex.net', 'districtm.io',
  'everesttech.net', 'exelator.com', 'eyeota.net', 'gumgum.com', 'indexww.com',
  'innovid.com', 'krxd.net', 'liveintent.com', 'lotame.com', 'media.net', 'mediamath.com',
  'mfadsrvr.com', 'nielsen.com', 'omnitagjs.com', 'onetag.com', 'openxcdn.net',
  'outbrainimg.com', 'powerlinks.com', 'prebid.org', 'quantcast.com',
  'revcontent.com', 'rlcdn.com', 'smaato.net', 'smartadserver.com',
  'spotxchange.com', 'springserve.com', 'stickyadstv.com', 'tribalfusion.com',
  'turn.com', 'undertone.com', 'unrulymedia.com', 'videoamp.com', 'yieldlab.net',
  'yieldmo.com', 'zemanta.com', 'zqtk.net', 'branch.io', 'app.link', 'adjust.com',
  'appsflyer.com', 'kochava.com', 'singular.net', 'onesignal.com', 'pushwoosh.com',
  'braze.com', 'iterable.com', 'customer.io', 'intercom.io', 'drift.com',
  'crisp.chat', 'tawk.to', 'livechatinc.com', 'zendesk.com', 'zopim.com',
  'olark.com', 'smartsupp.com', 'tidio.com', 'hubspot.com', 'hs-scripts.com',
  'hs-analytics.net', 'marketo.net', 'mktoresp.com', 'pardot.com', 'eloqua.com',
  'comscore.com', 'chartbeat.com', 'parsely.com', 'parse.ly', 'alexametrics.com',
  'similarweb.com', 'semrush.com', 'ahrefs.com', 'moz.com', 'mc.yandex.ru',
  'popads.net', 'popcash.net', 'propellerads.com', 'exoclick.com', 'juicyads.com',
  'trafficjunky.net', 'hilltopads.net', 'adsterra.com', 'clickadu.com',
  'evadav.com', 'push.house', 'richpush.com',
];
function hostIn(host, list) {
  const parts = host.split('.');
  for (let i = 0; i < parts.length - 1; i++) {
    if (list.has(parts.slice(i).join('.'))) return true;
  }
  return false;
}
let shieldSetsCache = null;
function shieldSets() {
  if (!shieldSetsCache) {
    shieldSetsCache = {
      block: new Set([...BLOCK, ...config.blockExtra]),
      allow: new Set(config.allow),
    };
  }
  return shieldSetsCache;
}
let shieldEmitTimer = null;
function emitShieldCount(webContentsId) {
  if (shieldEmitTimer) return;
  shieldEmitTimer = setTimeout(() => {
    shieldEmitTimer = null;
    let label = null;
    for (const t of tabs.values()) {
      if (t.view && !t.view.webContents.isDestroyed()
          && t.view.webContents.id === webContentsId) { label = t.label; break; }
    }
    emitToShell('shield-count', {
      label, count: blockedByContents.get(webContentsId) || 0,
    });
  }, 1000);
  if (shieldEmitTimer.unref) shieldEmitTimer.unref();
}
/* v36: one merged webRequest handler per session. Electron allows
   a single listener per event, so the Ghostery engine decision,
   the built-in/custom domain lists, the allow list (site pause)
   and the blocked counter all run in this one handler instead of
   enableBlockingInSession() overwriting / being overwritten.
   Cosmetic + scriptlet injection uses Ghostery's frame preload,
   registered per session on first shield use; the IPC handlers
   are registered once globally and gated by shield/cosmetic
   config and the allow list. */
const shieldSessions = new WeakMap(); // sess -> { shieldOn, preloadId }
let shieldIpcInstalled = false;
function shieldPageHost(details) {
  try {
    const wc = details.webContentsId != null
      ? require('electron').webContents.fromId(details.webContentsId) : null;
    if (wc) return new URL(wc.getURL()).hostname.toLowerCase();
  } catch (e) { /* ignore */ }
  try { return new URL(details.referrer || '').hostname.toLowerCase(); }
  catch (e) { return ''; }
}
function countBlocked(details) {
  if (details.webContentsId == null) return;
  blockedByContents.set(details.webContentsId,
    (blockedByContents.get(details.webContentsId) || 0) + 1);
  emitShieldCount(details.webContentsId);
}
function installShieldIpc() {
  if (shieldIpcInstalled || !ipcMain) return;
  shieldIpcInstalled = true;
  const gate = (event, url) => {
    if (!config.cosmetic) return false;
    let host = '';
    try { host = new URL(url).hostname.toLowerCase(); } catch (e) { return false; }
    if (!host) return false;
    if (hostIn(host, shieldSets().allow)) return false; // site paused
    // Private window with shield off: sender is that window's view.
    for (const p of privates.values()) {
      if (p.view && !p.view.webContents.isDestroyed()
          && p.view.webContents.id === event.sender.id) return p.shield !== false;
    }
    return config.shield !== false;
  };
  ipcMain.handle('@ghostery/adblocker/inject-cosmetic-filters',
    async (event, url, msg) => {
      if (!gate(event, url)) return;
      const engine = ensureShieldEngine();
      if (engine) await engine.onInjectCosmeticFilters(event, url, msg);
    });
  ipcMain.handle('@ghostery/adblocker/is-mutation-observer-enabled',
    async () => !!(config.shield && config.cosmetic));
}
function registerShieldPreload(sess) {
  const rec = shieldSessions.get(sess);
  if (!rec || rec.preloadId !== undefined) return;
  try {
    rec.preloadId = sess.registerPreloadScript({
      type: 'frame',
      filePath: require.resolve('@ghostery/adblocker-electron-preload'),
    });
  } catch (e) {
    rec.preloadId = null;
    logError('shield cosmetic preload register', e);
  }
}
function installShield(sess, shieldOn) {
  if (shieldSessions.has(sess)) {
    shieldSessions.get(sess).shieldOn = shieldOn;
    return;
  }
  const rec = { shieldOn, preloadId: undefined };
  shieldSessions.set(sess, rec);
  installShieldIpc();
  /* Register the cosmetic frame preload now (path only, engine
     still lazy) so the very first navigation gets cosmetic rules;
     registering during that load was too late. The IPC gate
     keeps shield-off / cosmetic-off / allowed sites untouched. */
  registerShieldPreload(sess);
  sess.webRequest.onBeforeRequest((details, callback) => {
    if (!rec.shieldOn()) return callback({});
    let host = '';
    try { host = new URL(details.url).hostname.toLowerCase(); }
    catch (e) { return callback({}); }
    if (!host) return callback({});
    const { block, allow } = shieldSets();
    const pageHost = shieldPageHost(details);
    if (hostIn(host, allow)) return callback({});
    if (pageHost && hostIn(pageHost, allow)) return callback({}); // site pause
    // Main-frame navigation is never blocked (uBlock behaviour);
    // subresources of an allowed/own site still go through the
    // engine, which knows first-party exceptions itself.
    if (details.resourceType === 'mainFrame') return callback({});
    const engine = ensureShieldEngine();
    if (engine) registerShieldPreload(sess);
    const tail = h => h.split('.').slice(-2).join('.');
    const sameSite = pageHost && tail(host) === tail(pageHost);
    if (!sameSite && hostIn(host, block)) {
      countBlocked(details);
      return callback({ cancel: true });
    }
    if (engine && shield) {
      try {
        const decision = shield.matchRequest(details);
        if (decision) {
          countBlocked(details);
          return callback(decision);
        }
      } catch (e) { logError('shield match', e); }
    }
    return callback({});
  });
  sess.webRequest.onHeadersReceived((details, callback) => {
    if (!rec.shieldOn() || !shield || !shield.engine) return callback({});
    if (details.resourceType !== 'mainFrame'
        && details.resourceType !== 'subFrame') return callback({});
    const raw = shield.cspDirectives(details);
    if (raw === undefined) return callback({});
    const responseHeaders = { ...(details.responseHeaders || {}) };
    const policies = raw.split(';').map(c => c.trim()).filter(Boolean);
    for (const [name, values] of Object.entries(responseHeaders)) {
      if (name.toLowerCase() === 'content-security-policy') {
        policies.push(...values);
        delete responseHeaders[name];
      }
    }
    responseHeaders['content-security-policy'] = [policies.join(';')];
    return callback({ responseHeaders });
  });
}

/* ---------------- downloads ---------------- */
/* v16 fix: app.getPath('downloads') returns the HOME folder when the
   XDG user-dirs download entry is missing, so v15 files silently
   landed in ~/ and looked like the download never happened.
   Resolve explicitly, in this order:
   1. the folder chosen in Settings (persisted above),
   2. XDG_DOWNLOAD_DIR from ~/.config/user-dirs.dirs,
   3. an existing ~/다운로드 or ~/Downloads,
   4. Electron's answer, unless it is the home folder itself,
   5. ~/Downloads (created on demand). */
function xdgDownloadDir() {
  try {
    const text = fs.readFileSync(
      path.join(os.homedir(), '.config', 'user-dirs.dirs'), 'utf8');
    const m = text.match(/^XDG_DOWNLOAD_DIR="?([^"\n]+)"?/m);
    if (m) {
      const dir = m[1].replace(/^\$HOME/, os.homedir());
      if (dir && dir !== os.homedir()) return dir;
    }
  } catch (e) { /* no user-dirs file */ }
  return '';
}
function downloadDir() {
  if (config.downloadDir) return config.downloadDir;
  const xdg = xdgDownloadDir();
  if (xdg) return xdg;
  for (const name of ['다운로드', 'Downloads']) {
    const dir = path.join(os.homedir(), name);
    try { if (fs.statSync(dir).isDirectory()) return dir; } catch (e) { /* next */ }
  }
  try {
    const dir = app.getPath('downloads');
    if (dir && dir !== os.homedir()) return dir;
  } catch (e) { /* fall through */ }
  return path.join(os.homedir(), 'Downloads');
}
const downloads = []; // newest first: {id,name,path,url,status,received,total,ts}
let downloadCounter = 1;
function emitDownloads() {
  emitToShell('downloads-changed', downloads.slice(0, 50));
}
function sanitizeFilename(name) {
  let clean = String(name || 'download').split(/[\\/]/).pop()
    .replace(/[\u0000-\u001f:*?"<>|]/g, '_').trim().replace(/^\.+/, '').trim();
  if (!clean) clean = 'download';
  if (clean.length > 180) {
    const dot = clean.lastIndexOf('.');
    const ext = dot > 0 && clean.length - dot <= 13 ? clean.slice(dot) : '';
    clean = clean.slice(0, 180 - ext.length) + ext;
  }
  return clean;
}
function uniquePath(dir, filename) {
  let candidate = path.join(dir, filename);
  if (!fs.existsSync(candidate)) return candidate;
  const dot = filename.lastIndexOf('.');
  const stem = dot > 0 ? filename.slice(0, dot) : filename;
  const ext = dot > 0 ? filename.slice(dot) : '';
  for (let n = 1; n < 10000; n++) {
    candidate = path.join(dir, `${stem} (${n})${ext}`);
    if (!fs.existsSync(candidate)) return candidate;
  }
  return path.join(dir, `${stem}-${Date.now()}${ext}`);
}
function emitToShell(name, payload) {
  try {
    if (shellView && shellView.webContents
        && !shellView.webContents.isDestroyed()) {
      shellView.webContents.send(name, payload);
    }
  } catch (e) { /* shell going away */ }
  try {
    if (settingsWin && !settingsWin.isDestroyed()
        && settingsWin.webContents
        && !settingsWin.webContents.isDestroyed()) {
      settingsWin.webContents.send(name, payload);
    }
  } catch (e) { /* settings going away */ }
}
function installDownloads(sess) {
  if (sess.__bbDownloadsInstalled) return;
  sess.__bbDownloadsInstalled = true;
  sess.on('will-download', (_event, item) => {
    const dir = downloadDir();
    try { fs.mkdirSync(dir, { recursive: true }); } catch (e) { /* ignore */ }
    const name = sanitizeFilename(item.getFilename());
    const dest = uniquePath(dir, name);
    const rec = {
      id: downloadCounter++, name, path: dest, url: item.getURL(),
      status: 'started', received: 0,
      total: item.getTotalBytes ? item.getTotalBytes() : 0, ts: Date.now(),
    };
    downloads.unshift(rec);
    downloadItems.set(rec.id, item);
    if (downloads.length > 100) downloads.length = 100;
    if (config.askDownload) {
      // Electron shows its own save dialog; the final path is read
      // back from the item when it finishes.
      item.setSaveDialogOptions({ defaultPath: dest });
    } else {
      item.setSavePath(dest);
    }
    emitDownloads();
    emitToShell('download-event', {
      status: 'started', url: rec.url, path: dest, success: false, id: rec.id,
    });
    // A target=_blank download link opens a tab that only navigates
    // to the file and stays blank (Chromium emits no did-fail-load
    // for it). Close a tab that never loaded a page and whose URL is
    // in this download's URL chain.
    try {
      const chain = (item.getURLChain && item.getURLChain()) || [rec.url];
      for (const t of [...tabs.values()]) {
        if (!t.loadedOnce && t.url && chain.includes(t.url)) {
          setTimeout(() => { if (tabs.has(t.label)) closeTab(t.label); }, 300);
        }
      }
    } catch (e) { /* ignore */ }
    let lastEmit = 0;
    item.on('updated', (_e, state) => {
      rec.received = item.getReceivedBytes ? item.getReceivedBytes() : rec.received;
      rec.total = item.getTotalBytes ? item.getTotalBytes() : rec.total;
      rec.status = state === 'interrupted' ? 'interrupted' : 'progressing';
      const now = Date.now();
      if (now - lastEmit > 500) { lastEmit = now; emitDownloads(); }
    });
    item.once('done', (_e, state) => {
      const finalPath = (item.getSavePath && item.getSavePath()) || dest;
      rec.path = finalPath;
      rec.name = path.basename(finalPath) || rec.name;
      rec.received = item.getReceivedBytes ? item.getReceivedBytes() : rec.received;
      const ok = state === 'completed' && fs.existsSync(finalPath);
      rec.status = ok ? 'finished' : (state === 'cancelled' ? 'cancelled' : 'failed');
      downloadItems.delete(rec.id);
      rec.state = state;
      emitDownloads();
      emitToShell('download-event', {
        status: rec.status, url: rec.url, path: finalPath, success: ok, id: rec.id,
      });
      console.log(`OMA-Browser download ${rec.status}: ${finalPath}`);
    });
  });
}

/* ---------------- url helpers ---------------- */
function normalize(input, engine) {
  const v = String(input || '').trim();
  if (!v) throw new Error('empty');
  if (/^(https?|view-source|about):/i.test(v)) return v;
  if (!v.includes(' ') && v.includes('.')) return 'https://' + v;
  const q = encodeURIComponent(v);
  switch (engine || config.engine) {
    case 'google': return `https://www.google.com/search?q=${q}`;
    case 'bing': return `https://www.bing.com/search?q=${q}`;
    case 'naver': return `https://search.naver.com/search.naver?query=${q}`;
    case 'brave': return `https://search.brave.com/search?q=${q}`;
    case 'startpage': return `https://www.startpage.com/sp/search?query=${q}`;
    case 'ecosia': return `https://www.ecosia.org/search?q=${q}`;
    case 'mojeek': return `https://www.mojeek.com/search?q=${q}`;
    default: return `https://duckduckgo.com/?q=${q}`;
  }
}
function effectiveUA(ua) {
  const v = String(ua || '').trim();
  if (!v) return DEFAULT_UA;
  if (v === 'webkit') return null; // Chromium default UA
  return v;
}

/* ---------------- page helpers (find/dark/reader/pick) ---------------- */
const PAGE_HELPERS = `
(function(){
  if (window.__bbHelpers) return; window.__bbHelpers = true;
  window.__bbFind = function(){
    var old = document.getElementById('bb-find');
    if (old) { old.remove(); return; }
    var box = document.createElement('div'); box.id = 'bb-find';
    box.style.cssText = 'position:fixed;top:10px;right:10px;z-index:2147483647;display:flex;gap:5px;background:#14251a;padding:6px;border-radius:8px;border:1px solid rgba(255,255,255,.25)';
    var inp = document.createElement('input'); inp.placeholder = 'Find…';
    inp.style.cssText = 'background:rgba(0,0,0,.35);color:#e8f5e9;border:1px solid rgba(255,255,255,.25);border-radius:6px;padding:5px 8px';
    function go(back){ if (inp.value) window.find(inp.value, false, !!back, true); }
    inp.onkeydown = function(e){ if (e.key === 'Enter') go(e.shiftKey); if (e.key === 'Escape') box.remove(); };
    var nb = document.createElement('button'); nb.textContent = 'Next'; nb.onclick = function(){ go(false); };
    var pb = document.createElement('button'); pb.textContent = 'Prev'; pb.onclick = function(){ go(true); };
    [nb, pb].forEach(function(b){ b.style.cssText = 'background:rgba(255,255,255,.08);color:#e8f5e9;border:1px solid rgba(255,255,255,.25);border-radius:6px;padding:4px 9px;cursor:pointer'; });
    box.appendChild(inp); box.appendChild(pb); box.appendChild(nb);
    document.documentElement.appendChild(box); inp.focus();
  };
  var dark = false;
  window.__bbDark = function(){
    dark = !dark;
    document.documentElement.style.filter = dark ? 'invert(1) hue-rotate(180deg)' : '';
    document.querySelectorAll('img,video').forEach(function(el){
      el.style.filter = dark ? 'invert(1) hue-rotate(180deg)' : '';
    });
    return dark;
  };
  window.__bbReader = function(){
    var old = document.getElementById('bb-reader');
    if (old) { old.remove(); return; }
    var best = null, bestLen = 0;
    document.querySelectorAll('article,main,section,div').forEach(function(el){
      var t = (el.innerText || '').trim();
      if (t.length > bestLen && t.length < 200000) { best = el; bestLen = t.length; }
    });
    var text = best ? best.innerText : (document.body ? document.body.innerText : '');
    var ov = document.createElement('div'); ov.id = 'bb-reader';
    ov.style.cssText = 'position:fixed;inset:0;z-index:2147483646;overflow:auto;background:#f7f1e5;color:#2b2118;padding:32px 16px;font:17px/1.7 Georgia,serif';
    var inner = document.createElement('div');
    inner.style.cssText = 'max-width:720px;margin:0 auto;white-space:pre-wrap;word-break:break-word';
    var h = document.createElement('h2'); h.textContent = document.title;
    var close = document.createElement('button'); close.textContent = '✕ Close reader';
    close.style.cssText = 'margin-bottom:16px;padding:6px 14px;border-radius:8px;cursor:pointer';
    close.onclick = function(){ ov.remove(); };
    inner.appendChild(close); inner.appendChild(h);
    inner.appendChild(document.createTextNode(text));
    ov.appendChild(inner); document.documentElement.appendChild(ov);
  };
  function bbSelector(el){
    if (el.id) return '#' + CSS.escape(el.id);
    var parts = [], node = el;
    while (node && node.nodeType === 1 && parts.length < 4) {
      var part = node.tagName.toLowerCase();
      part += Array.from(node.classList || []).slice(0,2).map(function(c){ return '.' + CSS.escape(c); }).join('');
      var parent = node.parentElement;
      if (parent) {
        var sibs = Array.from(parent.children).filter(function(x){ return x.tagName === node.tagName; });
        if (sibs.length > 1) part += ':nth-of-type(' + (sibs.indexOf(node) + 1) + ')';
      }
      parts.unshift(part);
      if (node.id) { parts[0] = '#' + CSS.escape(node.id); break; }
      node = parent;
    }
    return parts.join(' > ');
  }
  var picking = false;
  window.__bbPick = function(){
    if (picking) return; picking = true;
    var hint = document.createElement('div');
    hint.textContent = '🎯 Click an element to hide it on this site · Esc to cancel';
    hint.style.cssText = 'position:fixed;top:10px;left:50%;transform:translateX(-50%);z-index:2147483647;background:#14251a;color:#e8f5e9;padding:8px 14px;border-radius:8px;font:13px system-ui';
    document.documentElement.appendChild(hint);
    var last = null;
    function over(e){ if (last) last.style.outline = ''; last = e.target; if (last && last !== hint) last.style.outline = '2px solid #e33'; }
    function done(){ picking = false; if (last) last.style.outline = ''; hint.remove();
      document.removeEventListener('mouseover', over, true);
      document.removeEventListener('click', click, true);
      document.removeEventListener('keydown', key, true); }
    function click(e){
      e.preventDefault(); e.stopPropagation();
      var sel = bbSelector(e.target);
      try {
        var k = 'bb-hide-' + location.hostname;
        var sels = JSON.parse(localStorage.getItem(k) || '[]');
        if (sels.indexOf(sel) < 0) { sels.push(sel); localStorage.setItem(k, JSON.stringify(sels)); }
      } catch(err) {}
      e.target.style.display = 'none'; done();
    }
    function key(e){ if (e.key === 'Escape') done(); }
    document.addEventListener('mouseover', over, true);
    document.addEventListener('click', click, true);
    document.addEventListener('keydown', key, true);
  };
  try {
    var sels = JSON.parse(localStorage.getItem('bb-hide-' + location.hostname) || '[]');
    if (sels.length) {
      var st = document.createElement('style');
      st.textContent = sels.map(function(x){ return x + '{display:none!important}'; }).join('\\n');
      (document.head || document.documentElement).appendChild(st);
    }
  } catch(e) {}
})();
`;

function prepareContents(wc, opts) {
  const ua = effectiveUA(opts.ua);
  if (ua) wc.setUserAgent(ua);
  wc.setWindowOpenHandler(({ url }) => {
    if (opts.private) openPrivateWindow(url, opts.shield, opts.ua);
    else createTab(url, opts.shield, opts.ua);
    return { action: 'deny' };
  });
  wc.on('dom-ready', () => {
    if (!/^https?:/i.test(wc.getURL())) return;
    wc.executeJavaScript(PAGE_HELPERS).catch(() => {});
    /* v36: cosmetic hiding + scriptlets come from the Ghostery
       frame preload (installShield), not a fixed CSS list. */
  });
  wc.on('before-input-event', (event, input) => {
    if (input.type !== 'keyDown') return;
    const mod = input.control || input.meta;
    const k = (input.key || '').toLowerCase();
    const label = opts.label;
    const stop = fn => { event.preventDefault(); fn(); };
    if (opts.private) {
      if (mod && k === 't') stop(() => openPrivateWindow('https://duckduckgo.com/', opts.shield, opts.ua));
      else if (mod && k === 'w') stop(() => { const p = privates.get(label); if (p) p.win.close(); });
      else if (mod && k === 'l') stop(() => {
        const p = privates.get(label);
        if (p) { p.shell.webContents.focus(); p.shell.webContents.send('focus-address', null); }
      });
      else if (mod && k === 'f') stop(() => pageAction(wc, 'find'));
      else if (mod && k === 'r') stop(() => wc.reload());
      return;
    }
    if (mod && input.shift && k === 't') stop(() => commands.tab_restore_closed());
    else if (mod && k === 't') stop(() => createTab(null, config.shield, config.ua));
    else if (mod && input.shift && k === 'i') stop(() => { if (!wc.isDestroyed()) wc.toggleDevTools(); });
    else if (input.key === 'F11') stop(() => { if (browserWin) browserWin.setFullScreen(!browserWin.isFullScreen()); });
    else if (mod && k === 'p') stop(() => { if (!wc.isDestroyed()) wc.print(); });
    else if (mod && k === 's') stop(() => commands.tab_screenshot({ label }));
    else if (mod && k === 'w') stop(() => closeTab(label));
    else if (input.control && input.key === 'Tab') stop(() => cycleTab(input.shift));
    else if (mod && k >= '1' && k <= '9') stop(() => gotoTab(Number(k)));
    else if (mod && k === ',') stop(() => showSettings('settings'));
    else if (mod && input.shift && k === 'b') stop(() => emitToShell('bookmark-list', null));
    else if (mod && input.shift && k === 'd') stop(() => emitToShell('bookmark-all', null));
    else if (mod && k === 'd') stop(() => emitToShell('bookmark-current', null));
    else if (mod && k === 'l') stop(() => {
      if (shellView) { shellView.webContents.focus(); shellView.webContents.send('focus-address', null); }
    });
    else if (mod && k === 'f') stop(() => pageAction(wc, 'find'));
    else if (mod && k === 'r') stop(() => wc.reload());
  });
  wc.on('context-menu', (_event, params) => {
    const items = [];
    if (params.linkURL) {
      items.push(
        { label: 'Open link in new tab', click: () => opts.private
          ? openPrivateWindow(params.linkURL, opts.shield, opts.ua)
          : createTab(params.linkURL, opts.shield, opts.ua) },
        { label: 'Copy link address', click: () => require('electron').clipboard.writeText(params.linkURL) },
        { label: 'Save link as…', click: () => wc.downloadURL(params.linkURL) },
        { type: 'separator' },
      );
    }
    if (params.srcURL && params.mediaType === 'image') {
      items.push(
        { label: 'Open image in new tab', click: () => createTab(params.srcURL, opts.shield, opts.ua) },
        { label: 'Save image as…', click: () => wc.downloadURL(params.srcURL) },
        { type: 'separator' },
      );
    }
    items.push(
      { label: 'Back', enabled: wc.navigationHistory.canGoBack(), click: () => wc.navigationHistory.goBack() },
      { label: 'Forward', enabled: wc.navigationHistory.canGoForward(), click: () => wc.navigationHistory.goForward() },
      { label: 'Reload', click: () => wc.reload() },
      { type: 'separator' },
      { role: 'copy' }, { role: 'paste' }, { role: 'selectAll' },
      { type: 'separator' },
      { label: 'Save page as…', click: () => wc.downloadURL(wc.getURL()) },
      { label: 'Screenshot (PNG to Downloads)', click: () => commands.tab_screenshot({}) },
      { label: 'Print… (Ctrl+P)', click: () => wc.print() },
      { label: 'View source', click: () => createTab('view-source:' + wc.getURL(), opts.shield, opts.ua) },
      { label: 'Inspect (DevTools)', click: () => wc.toggleDevTools() },
      { label: 'Open downloads folder', click: () => shell.openPath(downloadDir()) },
    );
    Menu.buildFromTemplate(items).popup();
  });
}
function pageAction(wc, action) {
  if (!wc || wc.isDestroyed()) return;
  switch (action) {
    case 'back': if (wc.navigationHistory.canGoBack()) wc.navigationHistory.goBack(); break;
    case 'forward': if (wc.navigationHistory.canGoForward()) wc.navigationHistory.goForward(); break;
    case 'reload': wc.reload(); break;
    case 'zoom-in': case 'zoom-out': case 'zoom-reset': {
      const f = action === 'zoom-reset' ? 1
        : Math.min(3, Math.max(0.5, wc.getZoomFactor() + (action === 'zoom-in' ? 0.1 : -0.1)));
      wc.setZoomFactor(f);
      try {
        const host = new URL(wc.getURL()).hostname;
        if (host) { config.zoomByHost[host] = f; savePersistedConfig(); }
      } catch (e) { /* ignore */ }
      break;
    }
    case 'devtools': wc.toggleDevTools(); break;
    case 'print': wc.print(); break;
    case 'fullscreen': if (browserWin) browserWin.setFullScreen(!browserWin.isFullScreen()); break;
    case 'pip': wc.executeJavaScript("(()=>{const v=document.querySelector('video');if(v&&document.pictureInPictureEnabled){v.requestPictureInPicture().catch(()=>{})}})()").catch(() => {}); break;
    case 'view-source': createTab('view-source:' + wc.getURL(), config.shield, config.ua); break;
    case 'find': wc.executeJavaScript('window.__bbFind && window.__bbFind()').catch(() => {}); break;
    case 'dark': wc.executeJavaScript('window.__bbDark && window.__bbDark()').catch(() => {}); break;
    case 'reader': wc.executeJavaScript('window.__bbReader && window.__bbReader()').catch(() => {}); break;
    case 'pick': wc.executeJavaScript('window.__bbPick && window.__bbPick()').catch(() => {}); break;
    default: throw new Error('unknown action: ' + action);
  }
}

/* ---------------- browser window / tabs ---------------- */
function snapshot() {
  return [...tabs.values()].map(t => ({
    label: t.label, title: t.title, url: t.url, private: false,
    active: t.label === activeLabel, pinned: t.pinned, suspended: t.suspended,
    muted: !!t.muted, crashed: !!t.crashed,
    audible: !!(t.view && !t.view.webContents.isDestroyed() && t.view.webContents.isCurrentlyAudible && t.view.webContents.isCurrentlyAudible()),
  }));
}
function emitTabs() {
  emitToShell('tabs-changed', snapshot());
  emitToShell('windows-changed', null);
}
function layout() {
  if (!browserWin || browserWin.isDestroyed()) return;
  const [w, h] = browserWin.getContentSize();
  if (shellView) shellView.setBounds({ x: 0, y: 0, width: w, height: shellH });
  const sw = sidebarOpen ? Math.min(sidebarW, Math.max(160, w - 320)) : 0;
  if (sidebarView) {
    sidebarView.setBounds({ x: 0, y: shellH, width: sw, height: Math.max(50, h - shellH) });
    sidebarView.setVisible(sidebarOpen);
  }
  const t = tabs.get(activeLabel);
  if (t && t.view) {
    t.view.setBounds({ x: sw, y: shellH, width: Math.max(200, w - sw), height: Math.max(50, h - shellH) });
  }
}
function syncSidebar() {
  if (!browserWin || browserWin.isDestroyed()) return;
  if (sidebarOpen && !sidebarView) {
    sidebarView = new WebContentsView({
      webPreferences: {
        preload: path.join(__dirname, 'preload.js'),
        contextIsolation: true, nodeIntegration: false, sandbox: true,
        additionalArguments: ['--bb-label=sidebar'],
      },
    });
    browserWin.contentView.addChildView(sidebarView);
    sidebarView.webContents.loadFile(path.join(__dirname, 'src', 'sidebar.html'));
  } else if (!sidebarOpen && sidebarView) {
    browserWin.contentView.removeChildView(sidebarView);
    if (!sidebarView.webContents.isDestroyed()) sidebarView.webContents.close();
    sidebarView = null;
  }
}
function ensureBrowser() {
  if (browserWin && !browserWin.isDestroyed()) return browserWin;
  browserWin = new BrowserWindow({
    width: 1200, height: 800, minWidth: 760, minHeight: 480,
    title: 'OMA-Browser',
    icon: path.join(__dirname, 'icons', '512x512.png'),
    webPreferences: { contextIsolation: true, nodeIntegration: false },
  });
  shellView = new WebContentsView({
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true, nodeIntegration: false, sandbox: true,
      additionalArguments: ['--bb-label=shell'],
    },
  });
  browserWin.contentView.addChildView(shellView);
  let shellReloads = 0;
  shellView.webContents.on('render-process-gone', (_e, details) => {
    logLine(`shell renderer gone: ${details && details.reason} exit=${details && details.exitCode}`);
    if (shellReloads < 3 && shellView && !shellView.webContents.isDestroyed()) {
      shellReloads++;
      setTimeout(() => {
        try { shellView.webContents.reload(); } catch (e) { logError('shell reload', e); }
      }, 500);
    }
  });
  shellView.webContents.loadFile(path.join(__dirname, 'src', 'tabs.html'));
  /* v35 memory: sidebar renderer exists only while the sidebar is
     open (syncSidebar). A closed sidebar holds no process. */
  browserWin.on('resize', layout);
  browserWin.on('closed', () => {
    for (const t of tabs.values()) {
      if (t.view && !t.view.webContents.isDestroyed()) {
        blockedByContents.delete(t.view.webContents.id);
        t.view.webContents.close();
      }
    }
    tabs.clear(); activeLabel = null; shellH = SHELL_H;
    browserWin = null; shellView = null; sidebarView = null;
    emitToShell('windows-changed', null);
    maybeQuit();
  });
  layout();
  return browserWin;
}
function spawnTabView(tab) {
  const view = new WebContentsView({
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true, nodeIntegration: false, sandbox: true,
      additionalArguments: [`--bb-label=${tab.label}`],
      backgroundThrottling: true,
    },
  });
  tab.view = view;
  const wc = view.webContents;
  prepareContents(wc, { label: tab.label, shield: tab.shield, ua: tab.ua, private: false });
  const updateUrl = () => {
    const url = wc.getURL();
    if (/^https?:/i.test(url) && tab.url !== url) {
      tab.url = url;
      emitToShell('tab-navigated', url);
      emitTabs();
    }
  };
  wc.on('page-title-updated', (_e, title) => {
    if (title && tab.title !== title) {
      tab.title = title;
      if (/^https?:/i.test(tab.url)) {
        emitToShell('tab-title', { url: tab.url, title });
      }
      if (tab.label === activeLabel && browserWin) {
        browserWin.setTitle(`${title} - OMA-Browser`);
      }
      emitTabs();
    }
  });
  wc.on('did-finish-load', () => {
    tab.crashes = 0; // a page that loaded fine earns a fresh budget
    try {
      const host = new URL(wc.getURL()).hostname;
      const z = config.zoomByHost && config.zoomByHost[host];
      if (z) wc.setZoomFactor(z);
    } catch (e) { /* ignore */ }
  });
  wc.on('zoom-changed', (_e, dir) => {
    const f = Math.min(3, Math.max(0.5, wc.getZoomFactor() + (dir === 'in' ? 0.1 : -0.1)));
    wc.setZoomFactor(f);
    try {
      const host = new URL(wc.getURL()).hostname;
      if (host) { config.zoomByHost[host] = f; savePersistedConfig(); }
    } catch (e) { /* ignore */ }
  });
  // v21 crash recovery: a dead renderer suspends only that tab (or
  // respawns it once if it was active); the app itself stays up.
  wc.on('render-process-gone', (_e, details) => {
    logLine(`tab renderer gone label=${tab.label} url=${tab.url} reason=${details && details.reason} exit=${details && details.exitCode}`);
    if (details && details.reason === 'clean-exit') return;
    tab.crashed = true; tab.crashes = (tab.crashes || 0) + 1;
    emitToShell('tab-crashed', { label: tab.label, title: tab.title, reason: details && details.reason });
    if (tab.label === activeLabel && tab.crashes <= 2) {
      setTimeout(() => {
        if (!tabs.has(tab.label)) return;
        tab.suspended = false; tab.crashed = false;
        if (tab.view) {
          if (browserWin && !browserWin.isDestroyed()) browserWin.contentView.removeChildView(tab.view);
          tab.view = null;
        }
        spawnTabView(tab); activateTab(tab.label);
      }, 600);
    } else {
      tab.suspended = true;
      if (tab.view) {
        if (browserWin && !browserWin.isDestroyed()) browserWin.contentView.removeChildView(tab.view);
        tab.view = null;
      }
      emitTabs();
    }
  });
  wc.on('unresponsive', () => emitToShell('tab-unresponsive', { label: tab.label, title: tab.title }));
  wc.on('audio-state-changed', () => emitTabs());
  wc.on('did-navigate', updateUrl);
  wc.on('did-navigate-in-page', updateUrl);
  wc.on('did-finish-load', () => { tab.loadedOnce = true; updateUrl(); });
  ensureBrowser().contentView.addChildView(view);
  if (tab.url) wc.loadURL(tab.url);
  else wc.loadFile(path.join(__dirname, 'src', 'newtab.html'));
  return view;
}
function createTab(url, shield, ua) {
  ensureBrowser();
  try { enforceMemoryBudget('new-tab'); } catch (e) { /* guard only */ }
  const label = `tab-${counter++}`;
  const tab = {
    label, title: url || 'New Tab', url: url || '',
    shield: shield !== false, ua: ua || '',
    pinned: false, suspended: false, muted: false, crashed: false, crashes: 0, lastActive: Date.now(), view: null,
  };
  tabs.set(label, tab);
  spawnTabView(tab);
  activateTab(label);
  return label;
}
/* v35 memory: a restored tab that nobody has looked at yet is a
   record only (title/url/pinned, suspended). Its renderer spawns
   on first click via activateTab, so restoring a 30-tab session
   holds one live page, not thirty. */
function createLazyTab(url, title, pinned, shield, ua) {
  ensureBrowser();
  const label = `tab-${counter++}`;
  tabs.set(label, {
    label, title: title || url || 'New Tab', url: url || '',
    shield: shield !== false, ua: ua || '',
    pinned: !!pinned, suspended: true, muted: false, crashed: false,
    crashes: 0, lastActive: Date.now(), view: null,
  });
  emitTabs();
  return label;
}
function activateTab(label) {
  const tab = tabs.get(label);
  if (!tab) throw new Error('tab not found');
  if (tab.suspended || !tab.view) {
    tab.suspended = false;
    spawnTabView(tab);
  }
  activeLabel = label;
  tab.lastActive = Date.now();
  for (const t of tabs.values()) {
    if (t.view) t.view.setVisible(t.label === label);
  }
  layout();
  if (browserWin) browserWin.setTitle(`${tab.title || 'OMA-Browser'} - OMA-Browser`);
  if (tab.view) tab.view.webContents.focus();
  emitTabs();
  enforceLimits();
}
function suspendTab(label, force) {
  const tab = tabs.get(label);
  if (!tab || tab.suspended || label === activeLabel) return false;
  if (tab.pinned && !force) return false;
  tab.suspended = true;
  if (tab.view) {
    if (browserWin && !browserWin.isDestroyed()) {
      browserWin.contentView.removeChildView(tab.view);
    }
    if (!tab.view.webContents.isDestroyed()) {
      blockedByContents.delete(tab.view.webContents.id);
      tab.view.webContents.close();
    }
    tab.view = null;
  }
  emitTabs();
  return true;
}
function enforceLimits() {
  if (!config.maxLive) return;
  for (;;) {
    const live = [...tabs.values()].filter(t => !t.suspended);
    if (live.length <= config.maxLive) return;
    const victim = live
      .filter(t => !t.pinned && t.label !== activeLabel)
      .sort((a, b) => a.lastActive - b.lastActive)[0];
    if (!victim || !suspendTab(victim.label)) return;
  }
}
function closeTab(label) {
  const labels = [...tabs.keys()];
  const idx = labels.indexOf(label);
  if (idx < 0) throw new Error('tab not found');
  const tab = tabs.get(label);
  const wasActive = label === activeLabel;
  if (tab.url) {
    closedTabs.unshift({ url: tab.url, title: tab.title, pinned: tab.pinned, ts: Date.now() });
    if (closedTabs.length > 25) closedTabs.length = 25;
  }
  tabs.delete(label);
  if (tab.view) {
    if (browserWin && !browserWin.isDestroyed()) {
      browserWin.contentView.removeChildView(tab.view);
    }
    if (!tab.view.webContents.isDestroyed()) {
      blockedByContents.delete(tab.view.webContents.id);
      tab.view.webContents.close();
    }
  }
  if (!tabs.size) {
    activeLabel = null;
    emitTabs();
    if (browserWin && !browserWin.isDestroyed()) browserWin.close();
    return;
  }
  if (wasActive) {
    const rest = [...tabs.keys()];
    activateTab(rest[Math.min(idx, rest.length - 1)]);
  } else {
    emitTabs();
  }
}
function cycleTab(back) {
  const labels = [...tabs.keys()];
  if (!labels.length) return;
  const cur = Math.max(0, labels.indexOf(activeLabel));
  activateTab(labels[(cur + (back ? -1 : 1) + labels.length) % labels.length]);
}
function gotoTab(n) {
  const labels = [...tabs.keys()];
  if (!labels.length) return;
  activateTab(n === 9 ? labels[labels.length - 1] : labels[Math.min(n - 1, labels.length - 1)]);
}
function activeTab(label) {
  const tab = tabs.get(label || activeLabel);
  if (!tab) throw new Error('tab not found');
  return tab;
}

/* ---------------- private windows ---------------- */
function openPrivateWindow(url, shield, ua) {
  const label = `priv-${counter++}`;
  const partition = `bufflo-private-${label}`; // in-memory, not persisted
  const sess = session.fromPartition(partition);
  installShield(sess, () => shield !== false);
  installDownloads(sess);
  const win = new BrowserWindow({
    width: 1200, height: 800, minWidth: 760, minHeight: 480,
    title: `OMA-Browser (Private) - ${url}`,
    icon: path.join(__dirname, 'icons', '512x512.png'),
    webPreferences: { contextIsolation: true, nodeIntegration: false },
  });
  const shellV = new WebContentsView({
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true, nodeIntegration: false, sandbox: true,
      additionalArguments: [`--bb-label=${label}`],
    },
  });
  const view = new WebContentsView({
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true, nodeIntegration: false, sandbox: true,
      additionalArguments: [`--bb-label=${label}`],
      partition, backgroundThrottling: true,
    },
  });
  win.contentView.addChildView(shellV);
  win.contentView.addChildView(view);
  const rec = { label, win, shell: shellV, view, shield: shield !== false, ua: ua || '' };
  privates.set(label, rec);
  const doLayout = () => {
    const [w, h] = win.getContentSize();
    shellV.setBounds({ x: 0, y: 0, width: w, height: PRIVATE_H });
    view.setBounds({ x: 0, y: PRIVATE_H, width: w, height: Math.max(50, h - PRIVATE_H) });
  };
  win.on('resize', doLayout);
  doLayout();
  shellV.webContents.loadFile(path.join(__dirname, 'src', 'private.html'));
  prepareContents(view.webContents, { label, shield: rec.shield, ua: rec.ua, private: true });
  const changed = () => {
    if (!shellV.webContents.isDestroyed()) {
      shellV.webContents.send('private-changed', { label });
    }
    emitToShell('windows-changed', null);
  };
  view.webContents.on('did-navigate', changed);
  view.webContents.on('did-navigate-in-page', changed);
  view.webContents.on('page-title-updated', (_e, title) => {
    win.setTitle(`${title} - OMA-Browser (Private)`);
    changed();
  });
  view.webContents.loadURL(url);
  win.on('closed', () => {
    privates.delete(label);
    /* v35 memory: each private window has its own in-memory
       partition; clear it so closed private windows do not pile
       up sessions/caches for the life of the process. */
    try { blockedByContents.delete(view.webContents.id); } catch (e) { /* gone */ }
    try {
      if (sess.clearCache) Promise.resolve(sess.clearCache()).catch(() => {});
      if (sess.clearStorageData) Promise.resolve(sess.clearStorageData()).catch(() => {});
    } catch (e) { /* ignore */ }
    emitToShell('windows-changed', null);
    maybeQuit();
  });
  emitToShell('windows-changed', null);
  return label;
}

/* ---------------- settings window ---------------- */
function ensureSettings() {
  if (settingsWin && !settingsWin.isDestroyed()) return settingsWin;
  settingsWin = new BrowserWindow({
    width: 1100, height: 720, minWidth: 760, minHeight: 480,
    title: 'OMA-Browser — Settings', show: false,
    icon: path.join(__dirname, 'icons', '512x512.png'),
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true, nodeIntegration: false, sandbox: true,
      additionalArguments: ['--bb-label=main'],
    },
  });
  settingsWin.loadFile(path.join(__dirname, 'src', 'index.html'));
  /* v35 memory: closing settings destroys its renderer instead of
     hiding it. It is recreated on next open; all state lives in
     localStorage/config, so nothing is lost. */
  settingsWin.on('closed', () => {
    settingsWin = null;
    if (browserWin && !browserWin.isDestroyed()) browserWin.focus();
    maybeQuit();
  });
  return settingsWin;
}
function showSettings(section) {
  const existed = !!(settingsWin && !settingsWin.isDestroyed());
  const win = ensureSettings();
  win.show();
  win.focus();
  if (existed) {
    win.webContents.send('show-main', section || 'start');
  } else {
    win.webContents.once('did-finish-load', () => {
      if (!win.isDestroyed()) win.webContents.send('show-main', section || 'start');
    });
  }
}
function maybeQuit() {
  const settingsVisible = settingsWin && !settingsWin.isDestroyed() && settingsWin.isVisible();
  if (!browserWin && !privates.size && !settingsVisible) app.quit();
}

/* ---------------- commands (same names the pages already use) ---------------- */
const commands = {
  open_url(args) {
    const url = normalize(args.input, args.engine);
    config.engine = args.engine || config.engine;
    config.shield = args.shield !== false;
    config.ua = args.userAgent || '';
    if (args.private) openPrivateWindow(url, config.shield, config.ua);
    else {
      createTab(url, config.shield, config.ua);
      if (browserWin) browserWin.focus();
    }
    return url;
  },
  list_tabs() { return snapshot(); },
  list_windows() {
    const out = snapshot();
    for (const p of privates.values()) {
      out.push({
        label: p.label, private: true, active: false, pinned: false, suspended: false,
        title: p.view.webContents.getTitle() || '',
        url: p.view.webContents.getURL() || '',
      });
    }
    return out;
  },
  focus_window(args) {
    if (String(args.label).startsWith('tab-')) {
      activateTab(args.label);
      if (browserWin) browserWin.focus();
    } else if (args.label === 'main') showSettings('start');
    else {
      const p = privates.get(args.label);
      if (!p) throw new Error('window not found');
      p.win.show(); p.win.focus();
    }
  },
  close_window(args) {
    if (String(args.label).startsWith('tab-')) closeTab(args.label);
    else {
      const p = privates.get(args.label);
      if (!p) throw new Error('window not found');
      p.win.close();
    }
  },
  tab_new() { return createTab(null, config.shield, config.ua); },
  tab_close(args) { closeTab(args.label || activeLabel); },
  tab_focus(args) { activateTab(args.label); },
  tab_navigate(args) {
    const tab = activeTab(args.label);
    const url = normalize(args.input, config.engine);
    if (tab.suspended || !tab.view) activateTab(tab.label);
    tab.url = url; tab.title = url;
    tab.view.webContents.loadURL(url);
    emitToShell('tab-navigated', url);
    emitTabs();
    return url;
  },
  tab_action(args) {
    const tab = activeTab(args.label);
    if (!tab.view) throw new Error('tab suspended');
    pageAction(tab.view.webContents, args.action);
  },
  async tab_eval(args) {
    const tab = activeTab(args.label);
    if (!tab.view) return '0';
    if (String(args.js).includes('__bbBlocked')) {
      return String(blockedByContents.get(tab.view.webContents.id) || 0);
    }
    const result = await tab.view.webContents.executeJavaScript(String(args.js));
    return JSON.stringify(result == null ? null : result);
  },
  tab_set_pinned(args) {
    const tab = activeTab(args.label);
    tab.pinned = !!args.pinned;
    const ordered = [...tabs.values()].sort((a, b) => Number(b.pinned) - Number(a.pinned));
    tabs.clear();
    ordered.forEach(t => tabs.set(t.label, t));
    emitTabs(); enforceLimits();
  },
  tab_suspend(args) { return suspendTab(args.label); },
  tabs_suspend_others() {
    let n = 0;
    for (const label of [...tabs.keys()]) if (suspendTab(label)) n++;
    return n;
  },
  tabs_close_others(args) {
    let n = 0;
    for (const t of [...tabs.values()]) {
      if (t.label !== args.label && !t.pinned) { closeTab(t.label); n++; }
    }
    return n;
  },
  tabs_close_right(args) {
    const labels = [...tabs.keys()];
    const idx = labels.indexOf(args.label);
    if (idx < 0) throw new Error('tab not found');
    let n = 0;
    for (const label of labels.slice(idx + 1)) {
      const t = tabs.get(label);
      if (t && !t.pinned) { closeTab(label); n++; }
    }
    return n;
  },
  tab_duplicate(args) {
    const tab = activeTab(args.label);
    return createTab(tab.url || null, tab.shield, tab.ua);
  },
  tab_open_url(args) {
    return createTab(normalize(args.input, config.engine), config.shield, config.ua);
  },
  tab_open_lazy(args) {
    return createLazyTab(normalize(args.input, config.engine),
      args.title || '', !!args.pinned, config.shield, config.ua);
  },
  set_tab_limits(args) {
    config.maxLive = Number(args.maxLive) || 0;
    config.idleMinutes = Number(args.idleMinutes) || 0;
    enforceLimits();
  },
  set_shield_config(args) {
    const clean = list => [...new Set((list || [])
      .map(d => String(d).trim().replace(/^\*\./, '').toLowerCase())
      .filter(d => d.includes('.') && /^[a-z0-9.-]+$/.test(d)))].slice(0, 5000);
    config.blockExtra = clean(args.blockExtra);
    config.allow = clean(args.allow);
    config.cosmetic = args.cosmetic !== false;
    shieldSetsCache = null;
    /* v36: the merged handler reads config live; reinstalling it
       would replace the one webRequest listener. */
  },
  set_browser_config(args) {
    config.engine = args.engine || config.engine;
    config.shield = args.shield !== false;
    config.ua = args.userAgent || '';
  },
  show_settings(args) { showSettings(args.section); },
  open_private() { openPrivateWindow('https://duckduckgo.com/', config.shield, config.ua); return true; },
  get_shield_info() {
    const engine = ensureShieldEngine();
    return { enabled: config.shield !== false,
      cosmetic: config.cosmetic !== false,
      filters: shield ? shield.stats() : { engine: 'builtin-only', lists: 0 },
      engineLoaded: !!engine,
      blockedTotal: [...blockedByContents.values()].reduce((a,b)=>a+b,0) };
  },
  get_legacy_state() {
    try { return JSON.parse(fs.readFileSync(path.join(app.getPath('userData'), 'state.json'), 'utf8')); }
    catch (e) { return null; }
  },
  hide_settings() {
    if (settingsWin && !settingsWin.isDestroyed()) settingsWin.close();
    if (browserWin && !browserWin.isDestroyed()) browserWin.focus();
  },
  sidebar_set(args) {
    if (args.open != null) sidebarOpen = !!args.open;
    if (args.width != null) sidebarW = Math.min(480, Math.max(160, Number(args.width) || sidebarW));
    syncSidebar();
    layout();
    emitToShell('sidebar-changed', { open: sidebarOpen, width: sidebarW });
    return { open: sidebarOpen, width: sidebarW };
  },
  shell_set_height(args) {
    shellH = Math.min(720, Math.max(SHELL_H, Number(args.height) || SHELL_H));
    layout();
  },
  save_download_file(args) {
    const dir = downloadDir();
    fs.mkdirSync(dir, { recursive: true });
    const dest = uniquePath(dir, sanitizeFilename(args.filename));
    fs.writeFileSync(dest, String(args.contents || ''));
    return dest;
  },
  open_downloads_folder() {
    const dir = downloadDir();
    fs.mkdirSync(dir, { recursive: true });
    shell.openPath(dir);
    return dir;
  },
  get_versions() {
    return {
      app: VERSION,
      chrome: process.versions.chrome || '',
      electron: process.versions.electron || '',
      node: process.versions.node || '',
      v8: process.versions.v8 || '',
      downloadDir: downloadDir(),
      askDownload: config.askDownload,
      logFile: LOG_FILE,
    };
  },
  get_download_settings() {
    return {
      downloadDir: config.downloadDir,
      effectiveDir: downloadDir(),
      askDownload: config.askDownload,
    };
  },
  set_download_settings(args) {
    if (typeof args.downloadDir === 'string') {
      config.downloadDir = args.downloadDir.trim();
    }
    if (typeof args.askDownload === 'boolean') config.askDownload = args.askDownload;
    savePersistedConfig();
    return commands.get_download_settings();
  },
  async choose_download_dir() {
    const parent = (settingsWin && !settingsWin.isDestroyed()) ? settingsWin
      : (browserWin && !browserWin.isDestroyed()) ? browserWin : null;
    const result = await dialog.showOpenDialog(parent, {
      title: 'Download folder / 다운로드 폴더',
      defaultPath: downloadDir(),
      properties: ['openDirectory', 'createDirectory'],
    });
    if (result.canceled || !result.filePaths.length) {
      return commands.get_download_settings();
    }
    config.downloadDir = result.filePaths[0];
    savePersistedConfig();
    return commands.get_download_settings();
  },
  list_downloads() { return downloads.slice(0, 50); },
  clear_downloads() {
    downloads.length = 0;
    emitDownloads();
    return [];
  },
  open_download_file(args) {
    const file = String(args.path || '');
    if (!file || !fs.existsSync(file)) throw new Error('file not found: ' + file);
    shell.openPath(file);
    return file;
  },
  show_download_file(args) {
    const file = String(args.path || '');
    if (!file || !fs.existsSync(file)) throw new Error('file not found: ' + file);
    shell.showItemInFolder(file);
    return file;
  },
  tab_restore_closed() {
    const c = closedTabs.shift();
    if (!c) return null;
    const label = createTab(c.url, config.shield, config.ua);
    if (c.pinned) commands.tab_set_pinned({ label, pinned: true });
    return label;
  },
  tab_set_muted(args) {
    const tab = activeTab(args.label);
    tab.muted = args.muted == null ? !tab.muted : !!args.muted;
    if (tab.view && !tab.view.webContents.isDestroyed()) tab.view.webContents.setAudioMuted(tab.muted);
    emitTabs();
    return tab.muted;
  },
  async tab_screenshot(args) {
    const tab = activeTab(args.label);
    if (!tab.view) throw new Error('tab suspended');
    const img = await tab.view.webContents.capturePage();
    const dir = downloadDir();
    fs.mkdirSync(dir, { recursive: true });
    let host = 'page';
    try { host = new URL(tab.url).hostname || 'page'; } catch (e) { /* ignore */ }
    const dest = uniquePath(dir, sanitizeFilename(`screenshot-${host}-${new Date().toISOString().slice(0,19).replace(/[:T]/g,'-')}.png`));
    fs.writeFileSync(dest, img.toPNG());
    emitToShell('download-event', { status: 'finished', url: tab.url, path: dest, success: true, id: 0 });
    return dest;
  },
  async tab_save_pdf(args) {
    const tab = activeTab(args.label);
    if (!tab.view) throw new Error('tab suspended');
    const data = await tab.view.webContents.printToPDF({ printBackground: true });
    const dir = downloadDir();
    fs.mkdirSync(dir, { recursive: true });
    let host = 'page';
    try { host = new URL(tab.url).hostname || 'page'; } catch (e) { /* ignore */ }
    const dest = uniquePath(dir, sanitizeFilename(`${host}.pdf`));
    fs.writeFileSync(dest, data);
    emitToShell('download-event', { status: 'finished', url: tab.url, path: dest, success: true, id: 0 });
    return dest;
  },
  tab_translate(args) {
    const tab = activeTab(args.label);
    const target = (args && args.target) || 'ko';
    return createTab('https://translate.google.com/translate?sl=auto&tl=' + target + '&u=' + encodeURIComponent(tab.url), config.shield, config.ua);
  },
  download_pause(args) { const it = downloadItems.get(args.id); if (it && !it.isPaused()) it.pause(); return !!it; },
  download_resume(args) { const it = downloadItems.get(args.id); if (it && it.canResume()) it.resume(); return !!it; },
  download_cancel(args) { const it = downloadItems.get(args.id); if (it) it.cancel(); return !!it; },
  get_memory() { return memoryInfo(); },
  async load_extension() {
    const parent = (browserWin && !browserWin.isDestroyed()) ? browserWin : null;
    const r = await dialog.showOpenDialog(parent, {
      title: 'Extension folder (unpacked) / 확장 폴더',
      properties: ['openDirectory'],
    });
    if (r.canceled || !r.filePaths.length) return null;
    const dir = r.filePaths[0];
    const sess = session.defaultSession;
    const ext = sess.extensions && sess.extensions.loadExtension
      ? await sess.extensions.loadExtension(dir, { allowFileAccess: false })
      : await sess.loadExtension(dir, { allowFileAccess: false });
    return { id: ext.id, name: ext.name, path: dir };
  },
  private_info(args) {
    const p = privates.get(args.label);
    if (!p) throw new Error('private window not found');
    return {
      title: p.view.webContents.getTitle() || '',
      url: p.view.webContents.getURL() || '',
      blocked: blockedByContents.get(p.view.webContents.id) || 0,
    };
  },
  private_navigate(args) {
    const p = privates.get(args.label);
    if (!p) throw new Error('private window not found');
    const url = normalize(args.input, config.engine);
    p.view.webContents.loadURL(url);
    return url;
  },
  private_action(args) {
    const p = privates.get(args.label);
    if (!p) throw new Error('private window not found');
    pageAction(p.view.webContents, args.action);
  },
};
if (ipcMain) ipcMain.handle('bb-command', async (_event, cmd, args) => {
  const fn = commands[cmd];
  if (!fn) throw new Error('unknown command: ' + cmd);
  try {
    return await fn(args || {});
  } catch (e) {
    logError(`command ${cmd}`, e);
    throw e;
  }
});

/* ---------------- memory guard (staged, soft ceiling) ---------------- */
function memoryStage(usedMB, budgetMB, freeRatio) {
  const ratio = budgetMB > 0 ? usedMB / budgetMB : 0;
  const free = (freeRatio == null || isNaN(freeRatio)) ? 1 : freeRatio;
  if (ratio >= 0.95 || free < 0.05) return 3;
  if (ratio >= 0.85 || free < 0.10) return 2;
  if (ratio >= 0.75) return 1;
  return 0;
}
function tabAudible(t) {
  try {
    return !!(t.view && !t.view.webContents.isDestroyed()
      && t.view.webContents.isCurrentlyAudible
      && t.view.webContents.isCurrentlyAudible());
  } catch (e) { return !!t.audible; }
}
/* Who may be suspended at each stage, oldest first. The active tab
   is never a candidate. Stage 1 spares pinned and audible tabs,
   stage 2 spares only audible, stage 3 takes every background tab. */
function suspendCandidates(list, active, stage) {
  return list
    .filter(t => !t.suspended && t.label !== active)
    .filter(t => stage >= 3 || !(t.audible))
    .filter(t => stage >= 2 || !t.pinned)
    .sort((a, b) => ((a.pinned ? 1 : 0) - (b.pinned ? 1 : 0))
      || ((a.audible ? 1 : 0) - (b.audible ? 1 : 0))
      || (a.lastActive - b.lastActive));
}
function parseMeminfo(text) {
  let totalKB = 0, availKB = 0, freeKB = 0;
  for (const line of String(text || '').split('\n')) {
    if (line.startsWith('MemTotal:')) totalKB = parseInt(line.split(/\s+/)[1], 10) || 0;
    else if (line.startsWith('MemAvailable:')) availKB = parseInt(line.split(/\s+/)[1], 10) || 0;
    else if (line.startsWith('MemFree:')) freeKB = parseInt(line.split(/\s+/)[1], 10) || 0;
  }
  if (!totalKB) return null;
  const usableKB = availKB || freeKB;
  if (!usableKB) return null;
  return { ratio: usableKB / totalKB, availableMB: Math.round(usableKB / 1024) };
}
function memoryInfo() {
  let kb = 0;
  try {
    for (const m of app.getAppMetrics()) {
      if (m.memory && m.memory.workingSetSize) kb += m.memory.workingSetSize;
    }
  } catch (e) { /* ignore */ }
  const usedMB = Math.round(kb / 1024);
  /* v24 fix: os.freemem() is MemFree on Linux, which sits near zero
     on any healthy desktop because the page cache uses the RAM.
     v23 read that as "system almost out of memory" and ran the
     guard at stage 2-3 permanently, suspending every background
     tab every few seconds and clearing caches every minute.
     MemAvailable is the number that means "usable without swap". */
  let freeRatio = 1, systemFreeMB = null;
  try {
    const parsed = parseMeminfo(fs.readFileSync('/proc/meminfo', 'utf8'));
    if (parsed) {
      freeRatio = parsed.ratio;
      systemFreeMB = parsed.availableMB;
    } else {
      const total = os.totalmem(), free = os.freemem();
      if (total > 0) { freeRatio = free / total; systemFreeMB = Math.round(free / 1048576); }
    }
  } catch (e) {
    try {
      const total = os.totalmem(), free = os.freemem();
      if (total > 0) { freeRatio = free / total; systemFreeMB = Math.round(free / 1048576); }
    } catch (err) { /* ignore */ }
  }
  return { usedMB, budgetMB: MEMORY_BUDGET_MB,
    stage: memoryStage(usedMB, MEMORY_BUDGET_MB, freeRatio),
    systemFreeMB,
    liveTabs: [...tabs.values()].filter(t => !t.suspended).length,
    tabs: tabs.size, filters: shield ? shield.stats() : null };
}
let lastCacheClear = 0;
let lastPressureEmit = 0;
function clearCaches() {
  const now = Date.now();
  if (now - lastCacheClear < 300000) return false; // at most once per 5 min
  lastCacheClear = now;
  try {
    const sess = session && session.defaultSession;
    if (!sess) return false;
    // HTTP/code caches only: cookies and logins are untouched.
    if (sess.clearCache) Promise.resolve(sess.clearCache()).catch(() => {});
    if (sess.clearCodeCaches) Promise.resolve(sess.clearCodeCaches({})).catch(() => {});
    return true;
  } catch (e) { return false; }
}
let lastMemoryStage = 0;
let lastMemoryEmitSig = '';
function emitMemory(info) {
  const sig = [info.usedMB, info.stage, info.liveTabs, info.tabs].join('|');
  if (sig === lastMemoryEmitSig) return;
  lastMemoryEmitSig = sig;
  emitToShell('memory-changed', info);
}
function enforceMemoryBudget(reason) {
  try {
    return enforceMemoryBudgetInner(reason);
  } catch (e) {
    logError('memory guard', e);
    return memoryInfo();
  }
}
function enforceMemoryBudgetInner(reason) {
  const info = memoryInfo();
  if (info.stage !== lastMemoryStage) {
    logLine(`memory guard stage ${lastMemoryStage} -> ${info.stage}`
      + ` used=${info.usedMB}MB budget=${info.budgetMB}MB`
      + ` systemAvailable=${info.systemFreeMB}MB reason=${reason || 'monitor'}`);
    lastMemoryStage = info.stage;
  }
  emitMemory(info);
  if (!info.stage) return info;
  if (info.stage >= 2) clearCaches();
  // Shed gradually (working set lags behind a suspend): a few tabs
  // per pass, re-checked every 5s, all of them only at stage 3.
  const perPass = info.stage === 1 ? 2 : info.stage === 2 ? 4 : Infinity;
  const list = [...tabs.values()].map(t => ({
    label: t.label, pinned: t.pinned, suspended: t.suspended,
    audible: tabAudible(t), lastActive: t.lastActive,
  }));
  let suspended = 0;
  for (const v of suspendCandidates(list, activeLabel, info.stage)) {
    if (suspended >= perPass) break;
    if (suspendTab(v.label, info.stage >= 3)) suspended++;
  }
  const after = memoryInfo();
  after.suspendedNow = suspended;
  emitMemory(after);
  if (suspended > 0 && Date.now() - lastPressureEmit > 60000) {
    lastPressureEmit = Date.now();
    emitToShell('memory-pressure', {
      stage: info.stage, usedMB: info.usedMB, budgetMB: MEMORY_BUDGET_MB,
      suspended, reason: reason || 'monitor',
    });
  }
  return after;
}
function installPermissionHandlers(sess) {
  const ask = new Set(['media', 'geolocation', 'notifications', 'midi', 'clipboard-read']);
  sess.setPermissionRequestHandler(async (wc, permission, callback, details) => {
    if (!ask.has(permission)) return callback(true);
    let origin = '';
    try { origin = new URL(details.requestingUrl || wc.getURL()).origin; } catch (e) { /* ignore */ }
    const key = origin + '|' + permission;
    if (config.permissions && key in config.permissions) return callback(!!config.permissions[key]);
    const parent = (browserWin && !browserWin.isDestroyed()) ? browserWin : null;
    const r = await dialog.showMessageBox(parent, {
      type: 'question', buttons: ['Allow / 허용', 'Block / 차단'], defaultId: 1, cancelId: 1,
      message: `${origin} — ${permission}`,
      detail: 'Allow this site to use it? The choice is remembered for this site.\n이 사이트에 허용할까요? 선택은 이 사이트에 기억됩니다.',
    });
    const ok = r.response === 0;
    config.permissions[key] = ok; savePersistedConfig();
    callback(ok);
  });
  if (sess.setPermissionCheckHandler) {
    sess.setPermissionCheckHandler((_wc, permission, origin) => {
      if (!ask.has(permission)) return true;
      const key = origin + '|' + permission;
      return !!(config.permissions && config.permissions[key]);
    });
  }
}

/* ---------------- boot ---------------- */
/* One instance only: launching again (app menu, a link from another
   app) focuses the running window instead of opening a second copy.
   v27: but a running copy must never shadow a newer install. The
   reported failure was exactly that: v25/v26 were built and
   installed, yet every launch showed the v21 window (emoji icons,
   2048MB budget) because the old process still held the
   single-instance lock (window closed but process alive, or the
   binary replaced under a running copy), so the new binary exited
   instantly and "focused" the old one. Now, when the lock holder
   is a different install, an older version, or older code than the
   files on disk, this launch terminates it and takes over. A
   same-install, same-code relaunch still just focuses. */
function instanceFile() {
  try { return path.join(app.getPath('userData'), 'instance.json'); }
  catch (e) { return ''; }
}
function writeInstanceFile() {
  try {
    const f = instanceFile();
    if (!f) return;
    fs.mkdirSync(path.dirname(f), { recursive: true });
    fs.writeFileSync(f, JSON.stringify({
      pid: process.pid, version: VERSION, exe: process.execPath,
      appimage: process.env.APPIMAGE || '', started: Date.now(),
    }));
  } catch (e) { /* ignore */ }
}
function singletonPid() {
  try {
    const target = fs.readlinkSync(
      path.join(app.getPath('userData'), 'SingletonLock'));
    const m = /-(\d+)$/.exec(target);
    return m ? parseInt(m[1], 10) : 0;
  } catch (e) { return 0; }
}
function procInfo(pid) {
  try {
    const cmd = fs.readFileSync(`/proc/${pid}/cmdline`, 'utf8')
      .split('\0').filter(Boolean);
    let exe = '';
    try { exe = fs.readlinkSync(`/proc/${pid}/exe`); } catch (e) { /* ignore */ }
    let appimage = '';
    try {
      const env = fs.readFileSync(`/proc/${pid}/environ`, 'utf8').split('\0');
      const hit = env.find(x => x.startsWith('APPIMAGE='));
      if (hit) appimage = hit.slice('APPIMAGE='.length);
    } catch (e) { /* ignore */ }
    let startMs = 0; let ppid = 0; let state = '';
    try {
      const stat = fs.readFileSync(`/proc/${pid}/stat`, 'utf8');
      const rest = stat.slice(stat.lastIndexOf(')') + 2).split(' ');
      state = rest[0] || ''; ppid = parseInt(rest[1], 10) || 0;
      const startTicks = parseInt(rest[19], 10); // field 22
      const btime = parseInt((fs.readFileSync('/proc/stat', 'utf8')
        .match(/^btime (\d+)$/m) || [])[1], 10);
      if (btime && startTicks) startMs = (btime + startTicks / 100) * 1000;
    } catch (e) { /* ignore */ }
    return { cmd, exe, appimage, startMs, ppid, state };
  } catch (e) { return null; }
}
function cmpVersion(a, b) {
  const pa = String(a || '0').split('.').map(n => parseInt(n, 10) || 0);
  const pb = String(b || '0').split('.').map(n => parseInt(n, 10) || 0);
  for (let i = 0; i < 3; i++) {
    if ((pa[i] || 0) !== (pb[i] || 0)) return (pa[i] || 0) - (pb[i] || 0);
  }
  return 0;
}
/* Decide whether the lock holder is stale code that must yield.
   Returns {stale, pid, reason}. Never stale for a same-install,
   same-version copy (normal focus behaviour), and never touches a
   process that is not recognisably this browser. */
function staleLockHolder() {
  const pid = singletonPid();
  if (!pid || pid === process.pid) return { stale: false, pid, reason: 'no pid' };
  const info = procInfo(pid);
  if (!info) return { stale: true, pid, reason: 'lock holder already dead' };
  const cmdline = info.cmd.join(' ');
  const ours = /bufflobrowser|OMA-Browser|omabrowser/i.test(cmdline)
    || /bufflobrowser|OMA-Browser/i.test(info.exe);
  if (!ours) return { stale: false, pid, reason: 'lock holder is not OMA-Browser' };
  // instance.json (v27+) records the running version exactly.
  try {
    const rec = JSON.parse(fs.readFileSync(instanceFile(), 'utf8'));
    if (rec && rec.pid === pid && rec.version
        && cmpVersion(rec.version, VERSION) < 0) {
      return { stale: true, pid, reason: `running v${rec.version} < v${VERSION}` };
    }
  } catch (e) { /* pre-v27 copy: fall through to exe/mtime checks */ }
  // Different install location (old AppImage vs new .deb, ~/.local
  // copy vs /opt copy, another build folder): the launch the user
  // just made wins over whichever copy happens to be running.
  const myAppimage = process.env.APPIMAGE || '';
  if (myAppimage || info.appimage) {
    if (myAppimage !== info.appimage) {
      return { stale: true, pid, reason: `different AppImage (${info.appimage || '-'} vs ${myAppimage || '-'})` };
    }
  } else if (info.exe && process.execPath && info.exe !== process.execPath) {
    return { stale: true, pid, reason: `different install (${info.exe} vs ${process.execPath})` };
  }
  // Same path, but the files on disk are newer than the running
  // process: a new version was installed over a still-running copy,
  // which keeps executing the old code from memory.
  if (info.startMs) {
    let newest = 0;
    // __filename inside app.asar stats as the asar entry, whose
    // mtime Electron reports unreliably (it made every same-install
    // relaunch look stale in testing); only use it unpackaged.
    const candidates = [process.execPath];
    // v30: AppImage mount files keep their squashfs timestamps, so
    // replacing the .AppImage at the same path was invisible here.
    // The AppImage file itself is replaced on install: stat it.
    if (process.env.APPIMAGE) candidates.push(process.env.APPIMAGE);
    if (info.appimage) candidates.push(info.appimage);
    if (!__filename.includes('.asar')) candidates.push(__filename);
    try {
      // The resources directory, not app.asar itself: Electron's
      // fs.statSync on an .asar path reports a bogus ~now mtime,
      // which made every same-install relaunch look stale.
      if (process.resourcesPath) candidates.push(process.resourcesPath);
    } catch (e) { /* ignore */ }
    for (const f of candidates) {
      try { newest = Math.max(newest, fs.statSync(f).mtimeMs); }
      catch (e) { /* ignore */ }
    }
    logLine(`lock check pid=${pid} startMs=${info.startMs} newestFileMs=${newest}`);
    if (newest > info.startMs + 2000) {
      return { stale: true, pid, reason: 'installed files newer than running process' };
    }
  }
  return { stale: false, pid, reason: 'same install and code' };
}

/* v30: SIGTERM alone is not a takeover. The old copy can take
   seconds to release the lock; relaunching immediately just bounces
   off the still-held lock a few times and gives up, leaving the old
   window. Wait for the pid to actually die, escalating to SIGKILL. */
function sleepSync(ms) {
  try { Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms); }
  catch (e) { const end = Date.now() + ms; while (Date.now() < end) { /* spin */ } }
}
function terminateAndWait(pid, reason) {
  if (!pid || pid === process.pid) return true;
  const alive = () => {
    try {
      process.kill(pid, 0);
      const st = fs.readFileSync(`/proc/${pid}/stat`, 'utf8');
      return st.slice(st.lastIndexOf(')') + 2).split(' ')[0] !== 'Z';
    } catch (e) { return false; }
  };
  if (!alive()) return true;
  logLine(`terminating old OMA-Browser pid=${pid} (${reason})`);
  try { process.kill(pid, 'SIGTERM'); } catch (e) { /* gone */ }
  for (let i = 0; i < 30 && alive(); i++) sleepSync(100);
  if (alive()) {
    try { process.kill(pid, 'SIGKILL'); } catch (e) { /* gone */ }
    for (let i = 0; i < 20 && alive(); i++) sleepSync(100);
  }
  const dead = !alive();
  logLine(`old OMA-Browser pid=${pid} ${dead ? 'exited' : 'STILL ALIVE after SIGKILL'}`);
  return dead;
}
/* v30: an old copy running under a legacy profile dir holds a
   different lock, so this launch succeeds and both windows exist;
   the user sees the old one. After taking our lock, terminate any
   older main process that is recognisably an old/different install
   (deleted exe, different exe/AppImage, legacy SingletonLock, or a
   recorded older version). An explicit different --user-data-dir
   profile is a deliberate separate copy and is left alone. */
function killOlderMainProcesses() {
  try {
    const legacyPids = new Set();
    try {
      const appData = app.getPath('appData');
      for (const name of ['bufflobrowser', 'omabrowser', 'OMA-Browser']) {
        try {
          const target = fs.readlinkSync(path.join(appData, name, 'SingletonLock'));
          const m = /-(\d+)$/.exec(target);
          if (m) legacyPids.add(parseInt(m[1], 10));
        } catch (e) { /* no lock there */ }
      }
    } catch (e) { /* ignore */ }
    let rec = null;
    try { rec = JSON.parse(fs.readFileSync(instanceFile(), 'utf8')); } catch (e) { /* none */ }
    const myStart = (procInfo(process.pid) || {}).startMs || Date.now();
    for (const entry of fs.readdirSync('/proc')) {
      if (!/^\d+$/.test(entry)) continue;
      const pid = parseInt(entry, 10);
      if (pid === process.pid) continue;
      const info = procInfo(pid);
      if (!info || !info.cmd.length || info.state === 'Z') continue;
      if (info.cmd.some(a => a.startsWith('--type='))) continue; // child processes
      if (info.ppid && info.ppid !== process.pid) {
        const parent = procInfo(info.ppid);
        if (parent && /bufflobrowser/i.test(parent.exe || '')) continue; // child of a main
      }
      const exeBase = path.basename(String(info.exe || '').replace(/ \(deleted\)$/, ''));
      const cmdBase = path.basename(info.cmd[0] || '');
      if (exeBase !== 'bufflobrowser' && cmdBase !== 'bufflobrowser'
          && !/OMA-Browser.*\.AppImage$/i.test(info.cmd[0] || '')) continue;
      if (info.startMs && info.startMs > myStart + 1000) continue; // started after us
      const udd = info.cmd.find(a => a.startsWith('--user-data-dir='));
      if (udd) {
        let mine = '';
        try { mine = app.getPath('userData'); } catch (e) { /* ignore */ }
        const uddPath = udd.slice('--user-data-dir='.length);
        // A legacy profile dir name is an old copy, not a deliberate
        // separate profile.
        if (uddPath !== mine
            && !['bufflobrowser', 'omabrowser'].includes(path.basename(uddPath))) continue;
      }
      let reason = '';
      if (/ \(deleted\)$/.test(info.exe || '')) reason = 'exe replaced under running copy';
      else if (legacyPids.has(pid) && !(rec && rec.pid === pid)) reason = 'legacy profile lock';
      else if (rec && rec.pid === pid && rec.version
          && cmpVersion(rec.version, VERSION) < 0) reason = `running v${rec.version} < v${VERSION}`;
      else if ((info.appimage || '') !== (process.env.APPIMAGE || '')) reason = 'different AppImage/install';
      else if (info.exe && info.exe !== process.execPath) reason = `different install (${info.exe})`;
      if (reason) terminateAndWait(pid, reason);
    }
  } catch (e) { logError('killOlderMainProcesses', e); }
}
const gotSingleLock = !app || !app.requestSingleInstanceLock
  || app.requestSingleInstanceLock();
if (app && !gotSingleLock) {
  const verdict = staleLockHolder();
  const tries = parseInt(process.env.OMA_BROWSER_TAKEOVER || '0', 10) || 0;
  if (verdict.stale && tries < 3) {
    logLine(`stale instance pid=${verdict.pid} (${verdict.reason}); `
      + `terminating it so v${VERSION} can start`);
    if (verdict.pid) terminateAndWait(verdict.pid, verdict.reason);
    process.env.OMA_BROWSER_TAKEOVER = String(tries + 1);
    try {
      app.relaunch({ args: process.argv.slice(1) });
    } catch (e) { logError('takeover relaunch', e); }
    app.exit(0);
  } else {
    logLine(`another OMA-Browser instance holds the single-instance lock `
      + `(pid=${verdict.pid}, ${verdict.reason}); this launch exits and focuses it`);
    app.quit();
  }
} else if (app && app.on) {
  killOlderMainProcesses();
  writeInstanceFile();
  app.on('second-instance', (_event, argv) => {
    const url = (argv || []).find(a => /^https?:\/\//i.test(a));
    if (browserWin && !browserWin.isDestroyed()) {
      if (browserWin.isMinimized()) browserWin.restore();
      browserWin.focus();
      if (url) createTab(url, config.shield, config.ua);
    } else {
      // No window (closed earlier, process kept alive): a launch
      // must still show a window, never silently do nothing.
      createTab(url || null, config.shield, config.ua);
      if (browserWin && !browserWin.isDestroyed()) browserWin.focus();
    }
  });
}
if (app && app.whenReady && gotSingleLock) app.whenReady().then(() => {
  logLine('app ready; booting');
  const step = (name, fn) => {
    try { fn(); logLine(`boot step ok: ${name}`); }
    catch (e) { logError(`boot step ${name}`, e); }
  };
  step('load config', loadPersistedConfig);
  step('shield', () => installShield(session.defaultSession, () => config.shield));
  step('downloads', () => installDownloads(session.defaultSession));
  step('permissions', () => installPermissionHandlers(session.defaultSession));
  setInterval(() => enforceMemoryBudget('monitor'), 5000);
  setTimeout(() => enforceMemoryBudget('startup'), 5000);
  /* v35 memory: no hidden settings renderer at boot. The shell
     pushes config itself; settings opens on demand. */
  const startUrl = process.argv.find(a => /^https?:\/\//i.test(a));
  step('first tab', () => createTab(startUrl || null, config.shield, config.ua));
  if (browserWin) browserWin.focus();
  if (!browserWin || browserWin.isDestroyed()) {
    logLine('ERROR no browser window after boot');
    try {
      dialog.showErrorBox('OMA-Browser',
        `브라우저 창을 열지 못했습니다.\n로그 파일: ${LOG_FILE}`);
    } catch (e) { /* ignore */ }
  }
  setInterval(() => {
    try {
      if (!config.idleMinutes) return;
      const cutoff = Date.now() - config.idleMinutes * 60000;
      for (const t of [...tabs.values()]) {
        if (!t.suspended && !t.pinned && t.label !== activeLabel && t.lastActive < cutoff) {
          suspendTab(t.label);
        }
      }
    } catch (e) { logError('idle suspend', e); }
  }, 60000);
  app.on('activate', () => {
    if (!browserWin) createTab(null, config.shield, config.ua);
  });
  logLine('boot done');
  if (process.env.OMA_SCREENSHOT) {
    setTimeout(async () => {
      try {
        if (process.env.OMA_SCREENSHOT_MENU && shellView) {
          await shellView.webContents.executeJavaScript(
            "document.getElementById('menu').click()");
          await new Promise(r => setTimeout(r, 800));
        }
        if (process.env.OMA_SCREENSHOT_SHIELD && shellView) {
          await shellView.webContents.executeJavaScript(
            "document.getElementById('shieldBtn').click()");
          await new Promise(r => setTimeout(r, 800));
        }
        const parts = [];
        if (shellView) parts.push(['shell', await shellView.webContents.capturePage()]);
        if (sidebarView && sidebarOpen) parts.push(['sidebar', await sidebarView.webContents.capturePage()]);
        const act = tabs.get(activeLabel);
        if (act && act.view) parts.push(['tab', await act.view.webContents.capturePage()]);
        for (const [name, img] of parts) {
          fs.writeFileSync(process.env.OMA_SCREENSHOT.replace(/\.png$/, '-' + name + '.png'), img.toPNG());
        }
        logLine('screenshot saved: ' + parts.map(p => p[0]).join(','));
      } catch (e) { logError('screenshot', e); }
      app.exit(0);
    }, 3500);
  }
}).catch(e => {
  logError('app.whenReady', e);
  try {
    dialog.showErrorBox('OMA-Browser',
      `시작에 실패했습니다: ${e && e.message}\n로그 파일: ${LOG_FILE}`);
  } catch (err) { /* ignore */ }
});
if (app && app.on) app.on('certificate-error', async (_event, _wc, url, _error, _cert, callback) => {
  _event.preventDefault();
  /* v30: never pop the cert dialog for subresources (bookmark
     favicons on the new-tab page did this at every launch).
     Only ask when the page the user is opening itself has the
     bad certificate; anything else is blocked silently. */
  try {
    const u = new URL(url);
    const page = _wc && !_wc.isDestroyed() ? _wc.getURL() : '';
    const pageHost = page ? new URL(page).host : '';
    if (/favicon/i.test(u.pathname) || (pageHost && u.host !== pageHost) || !pageHost) {
      callback(false); return;
    }
  } catch (e) { callback(false); return; }
  const parent = (browserWin && !browserWin.isDestroyed()) ? browserWin : null;
  const r = await dialog.showMessageBox(parent, {
    type: 'warning', buttons: ['Continue once / 이번만 계속', 'Block / 차단'], defaultId: 1, cancelId: 1,
    message: 'Certificate problem / 인증서 문제',
    detail: url + '\nContinue only if you trust this site.\n믿을 수 있는 사이트일 때만 계속하세요.',
  });
  callback(r.response === 0);
});
let gpuCrashes = 0;
if (app && app.on) app.on('child-process-gone', (_e, details) => {
  logLine(`child process gone: type=${details && details.type} reason=${details && details.reason} exit=${details && details.exitCode}`);
  /* A GPU process that keeps crashing takes the whole app down on
     some drivers. After 3 GPU deaths, relaunch once without GPU
     acceleration instead of dying again. */
  if (details && details.type === 'GPU'
      && details.reason !== 'clean-exit'
      && !process.argv.includes('--disable-gpu')
      && process.env.BUFFLO_DISABLE_GPU !== '1') {
    gpuCrashes++;
    if (gpuCrashes >= 3) {
      logLine('GPU crashed 3 times; relaunching with --disable-gpu');
      try {
        app.relaunch({ args: [...process.argv.slice(1), '--disable-gpu'] });
        app.exit(0);
      } catch (e) { logError('gpu relaunch', e); }
    }
  }
});
if (app && app.on) app.on('before-quit', () => logLine('before-quit'));
if (app) process.on('exit', code => logLine(`process exit code=${code}`));
for (const sig of app ? ['SIGTERM', 'SIGINT'] : []) {
  process.on(sig, () => {
    logLine(`received ${sig}`);
    if (app && app.quit) app.quit(); else process.exit(0);
  });
}
/* Last resort: never die silently. Log the reason, show it with the
   log path, then exit. Recoverable spots (intervals, IPC, boot
   steps, memory guard) are wrapped individually and do not land
   here. */
if (app) process.on('uncaughtException', err => {
  logError('uncaughtException', err);
  try {
    if (dialog && app && app.isReady && app.isReady()) {
      dialog.showErrorBox('OMA-Browser',
        `오류로 종료합니다: ${err && err.message}\n로그 파일: ${LOG_FILE}`);
    }
  } catch (e) { /* ignore */ }
  if (app && app.exit) app.exit(1); else process.exit(1);
});
if (app) process.on('unhandledRejection', err => {
  logError('unhandledRejection (continuing)', err);
});
if (app && app.on) app.on('window-all-closed', () => {
  // Settings window is hidden-but-alive; maybeQuit decides.
  maybeQuit();
});
if (app && app.whenReady) console.log(`OMA-Browser v${VERSION} (Chromium ${process.versions.chrome}, Electron ${process.versions.electron})`);
