const { BrowserWindow, screen } = require('electron');
const path = require('path');
const store = require('./store');
const stats = require('./stats');
const { isRunning } = require('./procs');

const DEF_CROSS = { enabled: false, shape: 'cross', color: '#22c55e', size: 10, gap: 4, thickness: 2, opacity: 100, autoShow: true };
const DEF_VITALS = { enabled: false, corner: 'tl', cpu: true, ram: true, gpu: true, vram: false };
const getCross = () => ({ ...DEF_CROSS, ...store.get('crosshair', {}) });
const getVitals = () => ({ ...DEF_VITALS, ...store.get('vitals', {}) });

function makeOverlay(page, w, h, pos) {
  const win = new BrowserWindow({
    width: w, height: h, x: pos.x, y: pos.y, transparent: true, frame: false, alwaysOnTop: true, skipTaskbar: true,
    focusable: false, resizable: false, hasShadow: false, show: false,
    webPreferences: { preload: path.join(__dirname, '..', 'overlay-preload.js'), contextIsolation: true, sandbox: true, backgroundThrottling: false, spellcheck: false }
  });
  win.setAlwaysOnTop(true, 'screen-saver');
  win.setIgnoreMouseEvents(true);
  win.loadFile(path.join(__dirname, '..', page));
  win.once('ready-to-show', () => win.showInactive());
  return win;
}

// ---- Crosshair ----
let cross = null, crossTimer = null, vitals = null, vitalsTimer = null, vitalsWatching = false;

async function syncCross() {
  const c = getCross();
  let want = c.enabled;
  if (want && c.autoShow) want = (await isRunning('FiveM*GTAProcess.exe')) || (await isRunning('GTA5.exe'));   // same cached tasklist, one process call
  if (want && !cross) {
    const b = screen.getPrimaryDisplay().bounds;
    cross = makeOverlay('overlay-cross.html', 240, 240, { x: Math.round(b.x + b.width / 2 - 120), y: Math.round(b.y + b.height / 2 - 120) });
    cross.on('closed', () => { cross = null; });
    cross.webContents.once('did-finish-load', () => cross && cross.webContents.send('overlay:data', getCross()));
  } else if (!want && cross) { cross.destroy(); cross = null; }
  else if (cross) cross.webContents.send('overlay:data', c);
  clearInterval(crossTimer); crossTimer = null;
  if (c.enabled && c.autoShow) crossTimer = setInterval(syncCross, 5000);
}
function setCross(patch) { store.set('crosshair', { ...getCross(), ...patch }); return syncCross().then(getCross); }

// ---- Vitals ----
function vitalsPos(corner) {
  const b = screen.getPrimaryDisplay().bounds, W = 190, H = 120, m = 14;
  return { x: corner.includes('r') ? b.x + b.width - W - m : b.x + m, y: corner.includes('b') ? b.y + b.height - H - m : b.y + m };
}
function syncVitals() {
  const v = getVitals();
  if (v.enabled && !vitals) {
    vitals = makeOverlay('overlay-vitals.html', 190, 120, vitalsPos(v.corner));
    vitals.on('closed', () => { vitals = null; });
    vitalsTimer = setInterval(() => { if (vitals) vitals.webContents.send('overlay:data', { ...stats.get(), ...getVitals() }); }, 1500);
  } else if (!v.enabled && vitals) {
    vitals.destroy(); vitals = null; clearInterval(vitalsTimer);
  } else if (vitals) vitals.setPosition(vitalsPos(v.corner).x, vitalsPos(v.corner).y);
  // The GPU counter query is the most expensive part: only run it while the overlay really shows GPU or VRAM.
  const needGpu = !!vitals && (v.gpu || v.vram);
  if (needGpu && !vitalsWatching) { stats.gpuAcquire(); vitalsWatching = true; }
  else if (!needGpu && vitalsWatching) { stats.gpuRelease(); vitalsWatching = false; }
  return getVitals();
}
function setVitals(patch) { store.set('vitals', { ...getVitals(), ...patch }); return syncVitals(); }

function destroyAll() { [cross, vitals].forEach(w => { try { w && w.destroy(); } catch {} }); clearInterval(crossTimer); clearInterval(vitalsTimer); }

const any = () => !!(cross || vitals);

module.exports = { any, getCross, setCross, syncCross, getVitals, setVitals, syncVitals, destroyAll };
