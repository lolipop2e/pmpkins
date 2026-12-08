const { app, BrowserWindow, ipcMain, shell, clipboard, dialog, nativeImage, Tray, Menu, powerSaveBlocker, screen } = require('electron');
const path = require('path');
const fs = require('fs');
const os = require('os');
const { pathToFileURL } = require('url');

// Any startup or runtime error is shown in a dialog and written to crash.log, so a failed launch is never silent.
function logCrash(title, err) {
  try {
    const f = path.join(app.getPath('userData'), 'crash.log');
    fs.mkdirSync(path.dirname(f), { recursive: true });
    fs.appendFileSync(f, `[${new Date().toISOString()}] ${title}: ${(err && err.stack) || err}\n`);
    dialog.showErrorBox('PMPKINS error', `${title}\n\n${(err && err.message) || err}\n\nDetails saved to:\n${f}`);
  } catch {}
}
process.on('uncaughtException', e => logCrash('Unexpected error', e));
process.on('unhandledRejection', e => logCrash('Unexpected error', e));

// An elevated restart starts while the old copy is still closing: wait a few seconds for it to release the lock.
const wasElevated = process.argv.includes('--elevated');
function sleepSync(ms) { Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms); }
let gotLock = app.requestSingleInstanceLock();
for (let i = 0; !gotLock && wasElevated && i < 30; i++) { sleepSync(250); gotLock = app.requestSingleInstanceLock(); }
if (!gotLock) app.quit();
// The UI is simple, so software rendering is plenty: no GPU process competing with the game for the graphics card.
app.disableHardwareAcceleration();
// Memory diet: the UI is local and tiny, so drop what Chromium keeps ready for web browsing.
app.commandLine.appendSwitch('disable-features', 'MediaRouter,SpareRendererForSitePerProcess,Translate,OptimizationHints,CalculateNativeWinOcclusion,AutofillServerCommunication');
app.commandLine.appendSwitch('in-process-gpu');                          // software rendering only (hardware acceleration is off): no separate GPU process
app.commandLine.appendSwitch('disable-site-isolation-trials');          // local pages only: one renderer is enough
app.commandLine.appendSwitch('renderer-process-limit', '1');            // window + overlays share one renderer process
app.commandLine.appendSwitch('js-flags', '--lite-mode --max-lazy --max-old-space-size=96');   // small heap, no optimizing JIT (UI work is light)
// Give memory back every few minutes and when the window closes.
require('v8').setFlagsFromString('--expose-gc');
const gcNow = (() => { try { return require('vm').runInNewContext('gc'); } catch { return () => {}; } })();
setInterval(() => { try { gcNow(); } catch {} }, 4 * 60 * 1000).unref();

if (process.platform === 'win32') app.setAppUserModelId('com.pmpkins.launcher');   // taskbar and tray group under the PMPKINS identity and icon
const store = require('./lib/store');
const { log, setSink } = require('./lib/log');
const { run, isAdmin } = require('./lib/exec');
const { regGet, regSet } = require('./lib/reg');
const procs = require('./lib/procs');
const tweaks = require('./lib/tweaks');
const qos = require('./lib/qos');
const inputs = require('./lib/inputs');
const gta = require('./lib/gta');
const lb = require('./lib/liveboost');
const timer = require('./lib/timer');
const stats = require('./lib/stats');
const overlays = require('./lib/overlays');
const servers = require('./lib/servers');
const clips = require('./lib/clips');
const elevate = require('./lib/elevate');
const sound = require('./lib/sound');
const catalog = require('./lib/catalog');
const library = require('./lib/library');
const spotify = require('./lib/spotify');
const hwprofile = require('./lib/hwprofile');
const autosleep = require('./lib/autosleep');

let win = null, tray = null, quitting = false, sleepBlock = null, uiWatching = false;
const send = (ch, data) => { if (win && !win.isDestroyed()) win.webContents.send(ch, data); };
setSink(l => send('log', l));
sound.init(send);
// While a game runs, the launcher and its helpers drop to Below Normal priority so they never compete with it.
function lowSelf(on) {
  try {
    const lvl = on ? os.constants.priority.PRIORITY_BELOW_NORMAL : os.constants.priority.PRIORITY_NORMAL;
    for (const m of app.getAppMetrics()) { try { os.setPriority(m.pid, lvl); } catch {} }
  } catch {}
}
// Close the window by itself while a game runs (the window is the biggest part of the launcher's memory). A check runs
// every 10 s, and only while Live Boost is actually boosting a game.
let sleepTimer = null, lastTouch = Date.now(), boostingNow = false;
const touch = () => { lastTouch = Date.now(); };
function sleepCheck() {
  const w = win && !win.isDestroyed() ? win : null;
  if (autosleep.shouldClose({ enabled: store.get('autoSleep', true), boosting: boostingNow, hasWindow: !!w,
    focused: !!w && w.isFocused(), visible: !!w && w.isVisible(), minimized: !!w && w.isMinimized(), lastTouch, now: Date.now() })) {
    log('Window closed while the game runs. Live Boost keeps working; open it again from the tray icon.', 'ok');
    w.close();
  }
}
function sleepWatch(boosting) {
  boostingNow = boosting;
  if (boosting && !sleepTimer) { touch(); sleepTimer = setInterval(sleepCheck, 10000); }
  else if (!boosting && sleepTimer) { clearInterval(sleepTimer); sleepTimer = null; }
}
lb.init({
  emit: (ch, data) => { if (ch === 'lb:update') sleepWatch(!!data && data.status === 'boosting'); send(ch, data); },
  lowSelf,
  nosleep: on => {
    if (on && sleepBlock == null) sleepBlock = powerSaveBlocker.start('prevent-display-sleep');
    if (!on && sleepBlock != null) { powerSaveBlocker.stop(sleepBlock); sleepBlock = null; }
  }
});

// ---- Window size guard: policy refreshes / display changes must never leave the window tiny or zoomed out ----
const MIN_W = 1000, MIN_H = 640, DEF_W = 1280, DEF_H = 800;
let goodBounds = null, fixTimer = null;
function fixWindow() {
  if (!win || win.isDestroyed()) return;
  try {
    if (win.webContents.getZoomFactor() !== 1) win.webContents.setZoomFactor(1);
    if (win.isMaximized() || win.isFullScreen() || win.isMinimized()) return;
    const b = win.getBounds();
    if (b.width < MIN_W || b.height < MIN_H) {
      const g = goodBounds || { width: DEF_W, height: DEF_H };
      win.setBounds({ x: b.x, y: b.y, width: Math.max(MIN_W, g.width), height: Math.max(MIN_H, g.height) });
      const wa = screen.getDisplayMatching(win.getBounds()).workArea, nb = win.getBounds();
      if (nb.x < wa.x || nb.y < wa.y || nb.x + nb.width > wa.x + wa.width || nb.y + nb.height > wa.y + wa.height) win.center();
    } else goodBounds = { width: b.width, height: b.height };
  } catch {}
}
const fixSoon = (ms = 150) => { clearTimeout(fixTimer); fixTimer = setTimeout(fixWindow, ms); };
function resetWindow() {
  if (!win) return createWindow();
  try {
    if (win.isMinimized()) win.restore();
    if (win.isMaximized()) win.unmaximize();
    win.setBounds({ width: DEF_W, height: DEF_H, x: 0, y: 0 }); win.center();
    win.webContents.setZoomFactor(1); goodBounds = { width: DEF_W, height: DEF_H };
    win.show(); win.focus();
  } catch {}
}

function createWindow() {
  win = new BrowserWindow({
    width: DEF_W, height: DEF_H, minWidth: MIN_W, minHeight: MIN_H, resizable: true, maximizable: true, show: false, frame: false,
    backgroundColor: '#08070f', title: 'PMPKINS Launcher',
    icon: path.join(__dirname, 'assets', 'icon.ico'),
    webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, nodeIntegration: false, sandbox: true, spellcheck: false }
  });
  win.removeMenu();
  win.webContents.setVisualZoomLevelLimits(1, 1);
  win.webContents.on('did-finish-load', () => { try { win.webContents.setZoomFactor(1); } catch {} });
  win.on('resize', () => fixSoon()); win.on('moved', () => fixSoon()); win.on('restore', () => fixSoon());
  win.once('ready-to-show', () => win.show());
  win.on('focus', touch); win.webContents.on('before-input-event', touch);
  // Safety nets: never leave the user with an invisible app.
  setTimeout(() => { if (win && !win.isDestroyed() && !win.isVisible()) win.show(); }, 4000);
  win.webContents.on('did-fail-load', (_e, code, desc, url) => logCrash('The window failed to load', new Error(`${desc} (${code}) ${url}`)));
  win.webContents.on('render-process-gone', (_e, d) => logCrash('The window crashed', new Error(String(d && d.reason))));
  win.webContents.on('preload-error', (_e, f, err) => logCrash('Preload error', err));
  win.loadFile(path.join(__dirname, 'index.html'));
  // Closing the window really closes it (frees the whole renderer, ~100 MB). Live Boost and overlays keep running from the tray.
  win.on('closed', () => {
    win = null; try { gcNow(); require('electron').session.defaultSession.clearCache(); } catch {}
    if (uiWatching) { uiWatching = false; stats.gpuRelease(); }
    lb.setWatch(false); sound.watch(false);
    if (!quitting && !lb.isRunning() && !overlays.any()) app.quit();
  });
}

function createTray() {
  // icon.ico holds hand-sized 16/24/32 px frames, so Windows picks a sharp one for the tray instead of a blurry downscale.
  const ico = nativeImage.createFromPath(path.join(__dirname, 'assets', 'icon.ico'));
  const img = ico.isEmpty() ? nativeImage.createFromPath(path.join(__dirname, 'assets', 'icon.png')).resize({ width: 16, height: 16 }) : ico;
  tray = new Tray(img);
  tray.setToolTip('PMPKINS Launcher');
  const show = () => { if (win) { win.show(); win.focus(); } else createWindow(); };
  tray.setContextMenu(Menu.buildFromTemplate([{ label: 'Open PMPKINS', click: show }, { label: 'Reset window size', click: resetWindow }, { type: 'separator' }, { label: 'Quit', click: () => app.quit() }]));
  tray.on('click', show);
}

app.on('second-instance', () => { if (!win) return createWindow(); if (win.isMinimized()) win.restore(); win.show(); win.focus(); });
app.whenReady().then(async () => {
  // Not an administrator: ask once (UAC) and restart elevated, so QoS and the other tweaks just work.
  if (process.platform === 'win32' && !wasElevated && !(await isAdmin()) && await elevate.relaunchElevated()) return app.exit(0);
  createWindow(); createTray();
  if (await isAdmin()) elevate.ensureNoPrompt(log).catch(() => {});
  screen.on('display-metrics-changed', () => fixSoon(400));
  overlays.syncCross(); overlays.syncVitals();
  if (store.get('lbOn', false)) lb.start();
});
app.on('before-quit', async e => {
  if (quitting) return;
  e.preventDefault(); quitting = true;
  try { await lb.stop(); } catch {}
  timer.stop(); sound.stop(); stats.gpuStopAll(); overlays.destroyAll();
  app.quit();
});
app.on('window-all-closed', () => { if (!lb.isRunning()) app.quit(); });

// ---------- IPC helper: every handler is wrapped so errors reach the UI instead of crashing ----------
const H = (ch, fn) => ipcMain.handle(ch, async (_e, ...a) => {
  try { return await fn(...a); }
  catch (err) { return { ok: false, error: String(err.message || err), message: String(err.message || err) }; }
  finally { if (/^(qos|opt|net|mouse|keys):/.test(ch)) { fixSoon(300); setTimeout(fixWindow, 2500); } }   // settings changes can trigger a Windows policy / display refresh
});

// Window
H('win:min', () => win && win.minimize());
H('win:max', () => win && (win.isMaximized() ? win.unmaximize() : win.maximize()));
H('win:close', () => win && win.close());

// App
H('app:info', async () => ({ version: app.getVersion(), packaged: app.isPackaged, admin: await isAdmin() }));
const TASK = 'PMPKINS Launcher';
H('app:sleep:get', () => store.get('autoSleep', true));
H('app:sleep:set', on => { store.set('autoSleep', !!on); return { ok: true, message: on ? 'The window will close by itself while a game runs.' : 'The window stays open while a game runs.' }; });
H('app:autostart:get', async () => (await run('schtasks', ['/Query', '/TN', TASK])).ok);
H('app:autostart:set', async on => {
  if (!app.isPackaged) return { ok: false, message: 'Auto start works in the installed app only.' };
  const r = { ok: await elevate.setAutostart(on) };
  return { ok: r.ok, message: r.ok ? (on ? 'Will start with Windows.' : 'Auto start removed.') : 'Could not change auto start (needs administrator).' };
});

// System info
let sysCache = null;
async function sysInfo() {
  if (sysCache) return sysCache;
  const build = Number(os.release().split('.')[2]) || 0;
  const ver = await regGet('HKLM\\SOFTWARE\\Microsoft\\Windows NT\\CurrentVersion', 'DisplayVersion');
  const name = process.platform === 'win32' ? (build >= 22000 ? 'Windows 11' : 'Windows 10') : `${os.platform()} ${os.release()}`;
  const { ps } = require('./lib/exec');
  let gpu = 'Unknown GPU';
  const g = await ps(`Get-CimInstance Win32_VideoController | Select-Object -ExpandProperty Name`);
  const names = g.out.split(/\r?\n/).map(s => s.trim()).filter(s => s && !/Microsoft|Virtual|Remote|Basic/i.test(s));
  if (names.length) gpu = names.find(n => /RTX|GTX|GeForce|Radeon RX|Radeon Pro|Arc/i.test(n)) || names[0];
  return (sysCache = {
    cpu: (os.cpus()[0]?.model || 'CPU').replace(/\s+/g, ' ').trim(), cores: os.cpus().length, gpu,
    ramTotal: os.totalmem(), os: `${name}${ver ? ' ' + ver.data : ''} (build ${build})`
  });
}
H('sys:info', sysInfo);
H('sys:status', async () => ({ ramUsed: os.totalmem() - os.freemem(), fivem: await procs.isRunning('FiveM*'), admin: await isAdmin() }));
H('sys:restart', async () => {
  if (process.platform !== 'win32') return { ok: false, message: 'Windows only.' };
  const r = await run('shutdown', ['/r', '/t', '10', '/c', 'PMPKINS Launcher: restarting to finish the tweaks']);
  log(r.ok ? 'Restart scheduled in 10 seconds' : 'Restart failed: ' + (r.err || r.out).trim(), r.ok ? 'ok' : 'err');
  return r.ok ? { ok: true, message: 'Restarting in 10 seconds.' } : { ok: false, message: 'Could not restart: ' + ((r.err || r.out).trim() || 'unknown error') };
});
H('sys:restart-cancel', async () => {
  if (process.platform !== 'win32') return { ok: false, message: 'Windows only.' };
  const r = await run('shutdown', ['/a']);
  log(r.ok ? 'Restart cancelled' : 'Nothing to cancel', r.ok ? 'ok' : 'err');
  return { ok: r.ok, message: r.ok ? 'Restart cancelled.' : 'No restart was pending.' };
});
H('stats:get', () => stats.get());
H('lb:watch', on => { lb.setWatch(on); return true; });
H('stats:watch', on => { if (on && !uiWatching) { uiWatching = true; stats.gpuAcquire(); } else if (!on && uiWatching) { uiWatching = false; stats.gpuRelease(); } return true; });

// Optimize
H('opt:state', () => tweaks.getState());
H('opt:apply', async o => { log(`Applying ${String(o.mode).toUpperCase()} optimization...`); const r = await tweaks.apply(o); log(`Optimize done: ${r.ok} applied, ${r.failed.length} failed`, r.failed.length ? 'err' : 'ok'); return r; });
const ramclean = require('./lib/ramclean');
H('opt:ramclean', async () => { const r = await ramclean.clean(); log(r.message, r.ok ? 'ok' : 'err'); return r; });
H('opt:restore', async () => { const r = await tweaks.restoreAll(); log(`Restored ${r.restored} setting(s)${r.left ? `, ${r.left} could not be restored` : ''}`, r.left ? 'err' : 'ok'); return r; });
H('qos:get', () => qos.getState());
H('qos:gpedit', () => {
  // A fresh window reads the policies from disk again; an already open gpedit keeps showing what it loaded at startup.
  const c = require('child_process').spawn('mmc.exe', ['gpedit.msc'], { detached: true, stdio: 'ignore', windowsHide: false });
  c.on('error', () => {}); c.unref(); return { ok: true, message: 'Opened a new Local Group Policy Editor. Close the old one.' };
});
H('qos:repair', async () => { const r = await qos.repair(); log(`QoS: ${r.message}`, r.ok ? 'ok' : 'err'); return r; });
H('qos:apply', async w => {
  if (!(await isAdmin())) {
    log('QoS needs administrator rights. Restarting as administrator...', 'err');
    if (await elevate.relaunchElevated()) { setTimeout(() => app.exit(0), 300); return { ok: false, message: 'Restarting as administrator. Apply again once it opens.' }; }
    return { ok: false, message: 'Administrator permission was declined. Use the "PMPKINS (no prompt)" desktop shortcut.' };
  }
  const r = await qos.apply(w); log(`QoS: ${r.message}`, r.ok ? 'ok' : 'err'); return r; });
H('net:apply', async o => { const r = await tweaks.applyNet(o); log(`FiveM NET: ${r.ok} applied, ${r.failed.length} failed`, r.failed.length ? 'err' : 'ok'); return r; });
H('mouse:apply', async o => { const r = await inputs.applyMouse(o); log(r.message, r.ok ? 'ok' : 'err'); return r; });
H('keys:apply', async o => { const r = await inputs.applyKeyboard(o); log(r.message, r.ok ? 'ok' : 'err'); return r; });
H('gta:boost', async (o = {}) => {
  if (await procs.isRunning('FiveM*GTAProcess.exe', 0)) return { ok: false, message: 'Close FiveM first. The game rewrites its settings when it exits.' };
  const r = gta.boost({ crowd: !!(o && o.crowd), ultra: !!(o && o.ultra) }); log(r.message, r.ok ? 'ok' : 'err'); return r;
});
H('gta:restore', async () => {
  if (await procs.isRunning('FiveM*GTAProcess.exe', 0)) return { ok: false, message: 'Close FiveM first.' };
  const r = gta.restore(); log(r.message, r.ok ? 'ok' : 'err'); return r;
});
H('cache:clear', async () => {
  if (process.platform !== 'win32') return { ok: false, message: 'Windows only.' };
  const local = process.env.LOCALAPPDATA;
  if (!local) return { ok: false, message: 'Could not find the LocalAppData folder.' };
  if (await procs.isRunning('FiveM*', 0)) return { ok: false, message: 'FiveM is running. Close it first, then try again.' };
  const base = path.join(local, 'FiveM', 'FiveM.app', 'data');
  let cleared = 0, errors = 0;
  for (const name of ['cache', 'server-cache', 'server-cache-priv']) {
    const dir = path.join(base, name);
    try { for (const entry of await fs.promises.readdir(dir)) { await fs.promises.rm(path.join(dir, entry), { recursive: true, force: true }); cleared++; } }
    catch (e) { if (e.code !== 'ENOENT') errors++; }
  }
  const message = errors ? `Cleared ${cleared} items, ${errors} folder(s) failed.` : `Done. Removed ${cleared} cached items. game-storage was not touched.`;
  log(message, errors ? 'err' : 'ok');
  return { ok: errors === 0, message };
});

// Live Boost + games
H('lb:get', () => ({ state: lb.getState(), opts: lb.getOpts() }));
H('lb:set', async on => { if (on) lb.start(); else await lb.stop(); return { ok: true, running: lb.isRunning() }; });
H('lb:opts', o => { store.set('lbOpts', { ...lb.getOpts(), ...o }); return lb.getOpts(); });
H('games:get', async () => {
  const running = await procs.runningNames();
  const row = (p, def) => { const re = procs.wildcard(p); return { name: p, default: def, running: running.some(n => re.test(n)) }; };
  return [...lb.DEFAULT_GAMES.map(p => row(p, true)), ...lb.customGames().map(p => row(p, false))];
});
H('games:add', name => {
  name = String(name || '').trim();
  if (!/^[\w .\-*]{1,64}$/.test(name)) return { ok: false, message: 'Enter a process name like game.exe' };
  if (!/\.exe$/i.test(name)) name += '.exe';
  const list = lb.customGames();
  if (![...lb.DEFAULT_GAMES, ...list].some(x => x.toLowerCase() === name.toLowerCase())) store.set('customGames', [...list, name]);
  return { ok: true };
});
H('games:remove', name => { store.set('customGames', lb.customGames().filter(x => x !== name)); return { ok: true }; });
H('games:procs', async () => { const n = await procs.runningNames(); return [...new Set(n.filter(x => /\.exe$/i.test(x)))].sort((a, b) => a.localeCompare(b)); });

// Sound (Windows Core Audio helper)
H('sound:watch', on => sound.watch(on));
H('sound:cmd', o => sound.cmd(o));
H('sound:icon', exe => sound.icon(exe));
H('sound:restart', () => sound.restart());

// Overlays + timer
H('cross:get', () => overlays.getCross());
H('cross:set', p => overlays.setCross(p));
H('vitals:get', () => overlays.getVitals());
H('vitals:set', p => overlays.setVitals(p));
H('timer:query', () => timer.query());
H('timer:start', ms => { if (ms === 'best') { timer.start('best'); log('Timer resolution requested: lowest this PC supports', 'ok'); } else { timer.start(Math.round(Number(ms) * 10000)); log(`Timer resolution requested: ${ms} ms`, 'ok'); } return { ok: true }; });
H('timer:stop', () => { timer.stop(); log('Timer resolution released', 'ok'); return { ok: true }; });
H('timer:global', async () => {
  const r = await tweaks.setReg({ key: 'HKLM\\SYSTEM\\CurrentControlSet\\Control\\Session Manager\\kernel', name: 'GlobalTimerResolutionRequests', type: 'REG_DWORD', data: 1 });
  return { ok: r.ok, message: r.ok ? 'Enabled. Reboot to apply (Windows 11 only).' : 'Needs administrator rights.' };
});

// Clips / editor
H('clips:get', async (folder) => {
  folder = folder || store.get('clipsFolder', app.getPath('videos'));
  return { folder, items: clips.list(folder), ffmpeg: !!clips.ffmpegPath() };
});
H('clips:choose', async () => {
  const r = await dialog.showOpenDialog(win, { title: 'Choose your clips folder', properties: ['openDirectory'], defaultPath: store.get('clipsFolder', app.getPath('videos')) });
  if (r.canceled || !r.filePaths[0]) return { canceled: true };
  store.set('clipsFolder', r.filePaths[0]);
  return { folder: r.filePaths[0] };
});
H('clips:trim', o => clips.trim(o));
H('clips:open', f => shell.openPath(String(f)).then(e => ({ ok: !e })));
H('clips:reveal', f => { shell.showItemInFolder(String(f)); return { ok: true }; });
H('clips:delete', async f => { await shell.trashItem(String(f)); return { ok: true }; });


// The launcher runs as Administrator. FiveM refuses to start when its parent process is elevated
// ("This application should be launched directly from the shell or a web browser"), so the fivem:// link
// is handed to explorer.exe, which opens it from the normal (non-elevated) desktop shell.
function openFivem(url) {
  return new Promise(resolve => {
    const { execFile } = require('child_process');
    // explorer.exe often exits with code 1 even when it worked, so the exit code is ignored.
    // Only a failure to start explorer at all falls back to shell.openExternal.
    execFile('explorer.exe', [url], { windowsHide: true }, err => {
      if (err && err.code === 'ENOENT') shell.openExternal(url).finally(resolve); else resolve();
    });
  });
}

// Servers + launcher
H('servers:get', () => store.readJson('servers.json', []));
H('servers:save', items => store.writeJson('servers.json', Array.isArray(items) ? items : []));
H('servers:probe', s => servers.probe(s));
H('launch:recent', () => store.get('recent', []));
H('launch:connect', async ({ address, closeBrowsers, autoBoost }) => {
  const v = servers.validJoin(address);
  if (!v) return { ok: false, message: 'Invalid IP:Port or Cfx join code.' };
  if (closeBrowsers) await run('taskkill', ['/F', '/IM', 'chrome.exe', '/IM', 'msedge.exe', '/IM', 'firefox.exe']);
  if (autoBoost) lb.start();
  store.set('recent', [v, ...store.get('recent', []).filter(x => x !== v)].slice(0, 6));
  await openFivem(`fivem://connect/${v}`);
  log(`Connecting to ${v}`, 'ok');
  return { ok: true, message: `Launching FiveM: ${v}` };
});

// ID lookup
H('lookup:open', async ({ kind, value }) => {
  value = String(value || '').trim();
  if (!value || value.length > 100) return { ok: false, message: 'Enter an ID first.' };
  if (kind === 'discord' && !/^\d{15,22}$/.test(value)) return { ok: false, message: 'A Discord ID is 15 to 22 digits.' };
  if (kind === 'steam' && !(/^(?:steam:)?[0-9a-fA-F]{10,20}$/.test(value) || /^STEAM_[0-5]:[01]:\d+$/.test(value) || /^\[U:1:\d+\]$/.test(value))) return { ok: false, message: 'That does not look like a SteamID or Steam hex.' };
  if (kind !== 'steam' && kind !== 'discord') return { ok: false, message: 'Unknown lookup type.' };
  clipboard.writeText(value);
  await shell.openExternal(kind === 'steam' ? 'https://steamid.pro/steam-user-search' : 'https://discordlookup.org/');
  return { ok: true, message: 'ID copied. Paste it into the site with Ctrl+V.' };
});

// Music: the playlist is only a list of file paths. The renderer streams one file at a time from disk.
const AUDIO_EXT = new Set(['.mp3', '.flac', '.wav', '.ogg', '.opus', '.m4a', '.aac', '.webm']);
const musicItem = f => ({ file: f, name: path.basename(f, path.extname(f)), url: pathToFileURL(f).href });
function musicScan(dir, depth, out) {
  if (depth > 4 || out.length >= 5000) return;
  let ents; try { ents = fs.readdirSync(dir, { withFileTypes: true }); } catch { return; }
  ents.sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }));
  for (const e of ents) {
    if (out.length >= 5000) return;
    const f = path.join(dir, e.name);
    if (e.isDirectory()) musicScan(f, depth + 1, out);
    else if (AUDIO_EXT.has(path.extname(e.name).toLowerCase())) out.push(f);
  }
}
const musicSave = list => { store.set('musicList', list); return list.map(musicItem); };
H('music:get', () => ({ items: store.get('musicList', []).filter(f => typeof f === 'string').map(musicItem) }));
H('music:add', async () => {
  const r = await dialog.showOpenDialog(win, { title: 'Add music', properties: ['openFile', 'multiSelections'], filters: [{ name: 'Audio', extensions: [...AUDIO_EXT].map(x => x.slice(1)) }] });
  if (r.canceled || !r.filePaths.length) return { canceled: true };
  const have = new Set(store.get('musicList', []));
  const list = store.get('musicList', []).concat(r.filePaths.filter(f => !have.has(f)));
  return { items: musicSave(list) };
});
H('music:addFolder', async () => {
  const r = await dialog.showOpenDialog(win, { title: 'Add a music folder', properties: ['openDirectory'] });
  if (r.canceled || !r.filePaths[0]) return { canceled: true };
  const found = []; musicScan(r.filePaths[0], 0, found);
  const have = new Set(store.get('musicList', []));
  const list = store.get('musicList', []).concat(found.filter(f => !have.has(f)));
  return { items: musicSave(list), added: found.filter(f => !have.has(f)).length };
});
H('music:set', list => ({ items: musicSave((Array.isArray(list) ? list : []).filter(f => typeof f === 'string').slice(0, 5000)) }));

// Spotify remote control (see lib/spotify.js)
H('spotify:get', () => ({ ok: true, ...spotify.config() }));
H('spotify:setId', id => spotify.setClientId(id));
H('spotify:connect', () => spotify.connect());
H('spotify:cancel', () => spotify.cancel());
H('spotify:authUrl', () => spotify.authUrl());
H('spotify:disconnect', () => spotify.disconnect());
H('spotify:state', () => spotify.state());
H('spotify:devices', () => spotify.devices());
H('spotify:playlists', () => spotify.playlists());
H('spotify:cmd', c => spotify.cmd(c));
H('spotify:dashboard', () => spotify.openDashboard());

// Appearance
const bgFiles = () => ['background.jpg', 'background.jpeg', 'background.png', 'background.webp'].map(store.file);
const bgUrl = f => pathToFileURL(f).href + `?v=${fs.statSync(f).mtimeMs | 0}`;
H('appearance:get', () => { const b = store.get('background', null); return { background: b && fs.existsSync(b) ? bgUrl(b) : null }; });
H('appearance:choose', async () => {
  const r = await dialog.showOpenDialog(win, { title: 'Choose background image', properties: ['openFile'], filters: [{ name: 'Images', extensions: ['jpg', 'jpeg', 'png', 'webp'] }] });
  if (r.canceled || !r.filePaths[0]) return { canceled: true };
  const source = r.filePaths[0];
  bgFiles().forEach(f => { try { fs.unlinkSync(f); } catch {} });
  let dest; const img = nativeImage.createFromPath(source);
  if (!img.isEmpty()) {
    const out = img.getSize().width > 1920 ? img.resize({ width: 1920, quality: 'good' }) : img;
    dest = store.file('background.jpg'); fs.writeFileSync(dest, out.toJPEG(86));
  } else { dest = store.file(`background${path.extname(source).toLowerCase()}`); fs.copyFileSync(source, dest); }
  store.set('background', dest);
  return { background: bgUrl(dest) };
});
H('appearance:reset', () => { bgFiles().forEach(f => { try { fs.unlinkSync(f); } catch {} }); store.set('background', null); return { background: null }; });


// ---------- Tweak categories (CPU, GPU, Network, ...) ----------
H('cat:get', () => catalog.describe());
H('cat:set', async ids => {
  const r = await catalog.setActive(ids, p => send('cat:progress', p));
  log(`Tweaks: ${r.message}`, r.ok ? 'ok' : 'err'); return r;
});
// Hardware profile: what this PC is, tips for it, and one click to apply what suits it
H('hw:profile', async force => { const profile = await hwprofile.detect(!!force); return { ok: true, profile, rec: hwprofile.recommend(profile, catalog.PRESET) }; });
H('hw:apply', async () => {
  const rec = hwprofile.recommend(await hwprofile.detect(), catalog.PRESET);
  const r = await catalog.setActive([...new Set([...catalog.getActive(), ...rec.cat])], p => send('cat:progress', p));
  store.set('lbOpts', { ...lb.getOpts(), ...rec.lb }); lb.start();
  log(`Recommended settings for this PC: ${r.message}`, r.ok ? 'ok' : 'err');
  return { ...r, message: r.message + ' Live Boost is on.' };
});

H('cat:preset', async () => {
  const r = await catalog.setActive([...new Set([...catalog.getActive(), ...catalog.PRESET])], p => send('cat:progress', p));
  log(`MAX FPS preset: ${r.message}`, r.ok ? 'ok' : 'err'); return r;
});

// Hardware names for the category cards (one PowerShell call, cached).
let hwCache = null;
H('sys:hw', async () => {
  if (hwCache) return hwCache;
  const { ps } = require('./lib/exec');
  const r = await ps(`$a=@(Get-NetAdapter | Where-Object { $_.Status -eq 'Up' -and $_.HardwareInterface } | ForEach-Object { $_.InterfaceDescription })
$m=@(Get-CimInstance Win32_PhysicalMemory | ForEach-Object { (($_.Manufacturer + ' ' + $_.PartNumber).Trim() + ' ' + $_.ConfiguredClockSpeed + ' MHz').Trim() })
$d=@(Get-PhysicalDisk | ForEach-Object { $_.FriendlyName + ' (' + $_.MediaType + ')' })
ConvertTo-Json -Compress -InputObject @{ adapters=$a; ram=$m; disks=$d }`, { timeout: 20000 });
  let j = {}; try { j = JSON.parse(r.out.trim().split(/\r?\n/).pop()); } catch {}
  const arr = v => [].concat(v || []).filter(Boolean).map(String);
  return (hwCache = { adapters: arr(j.adapters), ram: arr(j.ram), disks: arr(j.disks) });
});

// ---------- Game library + Game Booster ----------
// Icons: one batched call per page visit. Saved PNGs first; Electron's own icon reader only as a last resort.
H('lib:list', async force => (await library.list(!!force)).map(library.forUi));
H('lib:icons', async ids => {
  const all = await library.list(), want = all.filter(g => (ids || []).includes(g.id));
  const r = await library.prepareIcons(want);
  for (const g of want) {
    if (r.icons[g.id] || !g.exe) continue;
    try { const img = await app.getFileIcon(g.exe, { size: 'large' }); if (!img.isEmpty()) r.icons[g.id] = img.toDataURL(); } catch {}
  }
  return r;
});
H('lib:launch', async id => {
  const g = await library.find(id);
  if (!g) return { ok: false, message: 'Game not found. Press refresh.' };
  const target = g.launch || g.exe;
  if (!target) return { ok: false, message: 'No program found to start this game.' };
  await openFivem(target);   // through explorer.exe, so the game does not inherit administrator rights
  log(`Starting ${g.name}`, 'ok'); return { ok: true, message: `Starting ${g.name}…` };
});
H('lib:folder', async id => { const g = await library.find(id); if (!g || !g.dir) return { ok: false }; return { ok: !(await shell.openPath(g.dir)) }; });
H('lib:add', async () => {
  const r = await dialog.showOpenDialog(win, { title: 'Choose the game program', properties: ['openFile'], filters: [{ name: 'Programs', extensions: ['exe'] }] });
  if (r.canceled || !r.filePaths[0]) return { canceled: true };
  library.addCustom(r.filePaths[0]);
  const g = (await library.list(true)).find(x => x.exe && x.exe.toLowerCase() === r.filePaths[0].toLowerCase());
  if (g) await library.prepareIcons([g]);   // real name + icon right away
  return { ok: true };
});
H('lib:remove', exe => { library.removeCustom(exe); return { ok: true }; });

let boosting = false;
H('boost:run', async id => {
  if (boosting) return { ok: false, message: 'A boost is already running.' };
  boosting = true;
  try {
    const g = await library.find(id);
    if (!g) return { ok: false, message: 'Game not found.' };
    const p = (pct, label) => send('boost:progress', { pct, label });
    p(5, `Preparing ${g.name}`);
    // Live Boost watches this game from now on.
    const known = [...lb.DEFAULT_GAMES, ...lb.customGames()].map(x => x.toLowerCase());
    const add = (g.procs || []).filter(x => x && !known.includes(x.toLowerCase()));
    if (add.length) store.set('customGames', [...lb.customGames(), ...add]);
    p(15, 'Freeing memory');
    const rc = await ramclean.clean();
    p(55, 'Flushing DNS cache');
    const dns = await run('ipconfig', ['/flushdns']);
    p(70, 'Arming Live Boost');
    store.set('lbOpts', { ...lb.getOpts(), gamePriority: true, tamer: true, ram: true, power: true });
    if (!lb.isRunning()) lb.start();
    p(85, 'Checking power plan');
    const sch = await run('powercfg', ['/getactivescheme']);
    const plan = (sch.out.match(/\(([^)]+)\)\s*$/m) || [])[1] || 'Unknown';
    const t = await timer.query();
    p(100, 'Done');
    const active = catalog.getActive().length, total = catalog.ORDER.length;
    log(`Game Booster: ${g.name} ready (RAM +${rc.freed || 0} MB)`, 'ok');
    return { ok: true, game: g.name, ram: rc.ok ? rc.freed : null, trimmed: rc.ok ? rc.trimmed : null, dns: dns.ok, live: lb.isRunning(), watch: (g.procs || []).join(', '), plan, timer: t.cur, tweaks: `${active}/${total}` };
  } finally { boosting = false; }
});

// ---------- FiveM page ----------
const FIVEM_DIRS = { cache: ['data/cache', 'data/server-cache', 'data/server-cache-priv'], nui: ['data/nui-storage'], logs: ['logs'], crashes: ['crashes'] };
const fivemApp = () => process.env.LOCALAPPDATA ? path.join(process.env.LOCALAPPDATA, 'FiveM', 'FiveM.app') : null;
async function dirSize(d, budget = { n: 0 }) {
  let total = 0, list;
  try { list = await fs.promises.readdir(d, { withFileTypes: true }); } catch { return 0; }
  for (const e of list) {
    if (++budget.n > 40000) break;   // huge caches: stop counting instead of stalling
    const f = path.join(d, e.name);
    if (e.isDirectory()) total += await dirSize(f, budget);
    else { try { total += (await fs.promises.stat(f)).size; } catch {} }
  }
  return total;
}
H('fivem:info', async () => {
  const a = fivemApp();
  if (!a || !fs.existsSync(a)) return { installed: false };
  const sizes = {};
  for (const [k, dirs] of Object.entries(FIVEM_DIRS)) { sizes[k] = 0; for (const d of dirs) sizes[k] += await dirSize(path.join(a, d)); }
  return { installed: true, dir: path.dirname(a), sizes, running: await procs.isRunning('FiveM*', 0) };
});
H('fivem:clean', async kind => {
  const a = fivemApp(), dirs = FIVEM_DIRS[kind];
  if (!a || !dirs) return { ok: false, message: 'FiveM not found.' };
  if (await procs.isRunning('FiveM*', 0)) return { ok: false, message: 'FiveM is running. Close it first.' };
  let n = 0, bad = 0;
  for (const d of dirs) {
    const dir = path.join(a, d);
    try { for (const e of await fs.promises.readdir(dir)) { await fs.promises.rm(path.join(dir, e), { recursive: true, force: true }); n++; } }
    catch (e) { if (e.code !== 'ENOENT') bad++; }
  }
  const message = bad ? `Removed ${n} item(s), ${bad} folder(s) failed.` : `Done. Removed ${n} item(s).`;
  log(`FiveM ${kind}: ${message}`, bad ? 'err' : 'ok'); return { ok: !bad, message };
});

// ---------- SSD / HDD ----------
H('disk:trim', async () => {
  const { ps } = require('./lib/exec');
  const r = await ps(`$o=@()
foreach($v in Get-Volume | Where-Object { $_.DriveType -eq 'Fixed' -and $_.DriveLetter -and $_.FileSystem -eq 'NTFS' }){
  try { Optimize-Volume -DriveLetter $v.DriveLetter -ReTrim -ErrorAction Stop; $o+="$($v.DriveLetter): trimmed" } catch { $o+="$($v.DriveLetter): skipped (not an SSD)" }
}
$o -join ', '`, { timeout: 300000 });
  const msg = r.out.trim().split(/\r?\n/).pop() || 'No drives found.';
  log(`TRIM: ${msg}`, r.ok ? 'ok' : 'err'); return { ok: r.ok, message: r.ok ? msg : 'TRIM failed (needs administrator).' };
});

// ---------- Discord server widget (Server Settings > Widget > Enable Server Widget) ----------
H('discord:widget', async id => {
  id = String(id || '').trim();
  if (!/^\d{15,22}$/.test(id)) return { ok: false, message: 'Server ID is 15-22 digits.' };
  const ac = new AbortController(), t = setTimeout(() => ac.abort(), 7000);
  try {
    const r = await fetch(`https://discord.com/api/guilds/${id}/widget.json`, { signal: ac.signal });
    if (r.status === 403 || r.status === 404) return { ok: false, message: 'Widget is off for this server (Server Settings > Widget).' };
    if (!r.ok) return { ok: false, message: `Discord answered ${r.status}.` };
    const j = await r.json();
    return { ok: true, name: j.name, invite: j.instant_invite, online: j.presence_count,
      members: (j.members || []).slice(0, 40).map(m => ({ name: m.username, avatar: m.avatar_url, status: m.status, game: m.game && m.game.name })) };
  } catch { return { ok: false, message: 'Could not reach Discord.' }; }
  finally { clearTimeout(t); }
});
H('discord:join', async u => { if (/^https:\/\/discord\.(com|gg)\//.test(String(u))) await shell.openExternal(u); return { ok: true }; });
