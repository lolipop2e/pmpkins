const os = require('os');
const store = require('./store');
const { run } = require('./exec');
const { listProcesses, applyChanges, wildcard, runningNames } = require('./procs');
const tweaks = require('./tweaks');
const cpu = require('./cpu');
const hw = require('./hwprofile');
const timer = require('./timer');
const { log } = require('./log');

const DEFAULT_GAMES = ['FiveM*GTAProcess.exe', 'GTA5.exe'];
const PROTECTED = new Set(['system', 'idle', 'registry', 'smss', 'csrss', 'wininit', 'winlogon', 'services', 'lsass', 'svchost', 'dwm', 'fontdrvhost',
  'explorer', 'audiodg', 'taskhostw', 'sihost', 'ctfmon', 'searchhost', 'startmenuexperiencehost', 'shellexperiencehost', 'textinputhost', 'runtimebroker',
  'securityhealthservice', 'msmpeng', 'nissrv', 'memory compression', 'wudfhost', 'conhost', 'obs64', 'obs32', 'amddvr', 'radeonsoftware', 'cnext',
  'nvcontainer', 'nvidia share', 'amdrssrcext', 'rtkauduservice64', 'pmpkins launcher', 'electron']);
const IDLE_SET = new Set(['chrome', 'msedge', 'msedgewebview2', 'firefox', 'brave', 'opera', 'vivaldi', 'onedrive', 'teams', 'ms-teams', 'widgets']);
const VOICE = new Set(['discord', 'discordptb', 'discordcanary', 'ts3client_win64', 'teamspeak', 'mumble']);
const PRI = { 4: 'Idle', 6: 'BelowNormal', 8: 'Normal', 10: 'AboveNormal', 13: 'High', 24: 'RealTime' };

function classify(name, cpuPct) {
  const n = String(name).toLowerCase();
  if (PROTECTED.has(n)) return null;
  if (IDLE_SET.has(n)) return cpuPct >= 0.3 ? 'Idle' : null;
  if (VOICE.has(n)) return cpuPct >= 1 ? 'BelowNormal' : null;
  return cpuPct >= 1.5 ? 'BelowNormal' : null;
}
// Background apps get the last quarter of logical cores (min 2); the game keeps all of them.
function affinityMask(cores) {
  const c = Math.min(cores, 63), n = Math.max(2, Math.floor(c / 4));
  let m = 0n; for (let i = c - n; i < c; i++) m |= 1n << BigInt(i);
  return m.toString();
}

// Dual-CCD Ryzen (24+ logical cores): the first half of the logical cores is CCD 0, the second half is CCD 1.
const hybrid = () => { const t = hw.topology(); return t && t.hybrid ? t : null; };
const hasDualCcd = cores => !hybrid() && (cores >= 24 || cpu.isDualCcd(cpu.cpuKind()));
// Background apps: the E-cores on a hybrid Intel CPU, the last quarter of the logical cores elsewhere.
const bgMask = (cores, t) => (t && t.hybrid ? t.eMask : affinityMask(cores));
function ccdMask(cores, which) {
  const c = Math.min(cores, 63), half = Math.floor(c / 2);
  let m = 0n; for (let i = which ? half : 0; i < (which ? c : half); i++) m |= 1n << BigInt(i);
  return m.toString();
}

const getOpts = () => ({ gamePriority: true, ccd: false, pcore: false, tamer: true, affinity: false, power: true, ram: true, timer: false, nosleep: true, ...store.get('lbOpts', {}) });
const customGames = () => store.get('customGames', []);
const gamePatterns = () => [...DEFAULT_GAMES, ...customGames()];
const isGameProc = name => gamePatterns().some(p => wildcard(p).test(name + '.exe') || wildcard(p).test(name));

let hooks = { emit: () => {}, nosleep: () => {}, lowSelf: () => {} };
let on = false, timerH = null, busy = false, engaged = false;
let prev = null, boosted = new Map(), handledGames = new Set(), lastTrim = 0;
let powerChanged = null, watching = false, fast = 0, calm = 0;
let state = { running: false, status: 'off', game: '', cpu: 0, procs: [] };

function init(h) { hooks = { ...hooks, ...h }; }
const isRunning = () => on;
const publish = () => hooks.emit('lb:update', state);

async function engage(games) {
  engaged = true; handledGames = new Set(); lastTrim = 0; fast = 2; calm = 0;
  try { await hw.detect(); } catch {}   // core layout (P / E cores) is needed for affinity
  hooks.lowSelf(true);   // the launcher itself steps back while a game runs
  const o = getOpts();
  log(`Live Boost engaged: ${games[0].name}`, 'ok');
  if (o.power) {
    const cur = await tweaks.activeScheme();
    if (cur && cur !== tweaks.HIGH_PERF && cur !== tweaks.ULTIMATE && cur !== tweaks.createdScheme()) {
      const r = await run('powercfg', ['/setactive', 'SCHEME_MIN']);
      if (r.ok) powerChanged = cur;
    }
  }
  if (o.timer) timer.start('best');
  if (o.nosleep) hooks.nosleep(true);
}

async function disengage() {
  engaged = false;
  hooks.lowSelf(false);
  const back = [...boosted.entries()].map(([id, v]) => ({ id, pri: v.old.pri, aff: v.old.aff, io: 2, mem: 5 }));
  boosted = new Map(); handledGames = new Set();
  if (back.length) await applyChanges(back);
  if (powerChanged) { await run('powercfg', ['/setactive', powerChanged]); powerChanged = null; }
  timer.stop(); hooks.nosleep(false);
  log('Live Boost released: priorities and power plan restored', 'ok');
}

async function maintain(rows, games) {
  const o = getOpts(), cores = os.cpus().length, changes = [], meta = new Map();
  const pin = o.ccd && hasDualCcd(cores), hy = hybrid(), pc = !!(o.pcore && hy);
  if (o.gamePriority || pin || pc) for (const g of games) if (!handledGames.has(g.id)) {
    handledGames.add(g.id);
    const c = { id: g.id }; if (o.gamePriority) c.pri = 'High'; if (pin) c.aff = ccdMask(cores, 0); else if (pc) c.aff = hy.pMask;   // game stays on CCD 0, or on the P-cores
    changes.push(c); meta.set(g.id, g.name);
    if (pc && !pin) log(`Game pinned to the P-cores (logical processors ${hy.pRange})`, 'ok');
    if (pin) log(`Game pinned to CCD 0 (${cpu.cpuKind() === 'x3d2' ? 'V-Cache on both CCDs, so this only avoids cross-CCD hops' : 'CCD 0'})`, 'ok');
  }
  const trimNow = o.ram && Date.now() - lastTrim > 600000;   // memory trim once when limited, then only every 10 min (trimming apps over and over makes them stutter)
  if (o.tamer || trimNow) {
    for (const r of rows) {
      if (isGameProc(r.name) || r.id === process.pid) continue;
      const known = boosted.has(r.id);
      if (o.tamer && !known) {
        const pri = classify(r.name, r.cpu);
        if (pri) { const c = { id: r.id, pri, io: 1, mem: 2 }; if (o.affinity) c.aff = pin ? ccdMask(cores, 1) : bgMask(cores, hy); if (o.ram) c.trim = true; changes.push(c); meta.set(r.id, r.name); }   // with the game pinned to CCD 0, background apps get CCD 1
      } else if (known && trimNow) changes.push({ id: r.id, trim: true });
    }
    if (trimNow) lastTrim = Date.now();
  }
  if (!changes.length) return;
  const olds = await applyChanges(changes);
  for (const old of olds) if (!boosted.has(old.id) && meta.has(old.id)) boosted.set(old.id, { old, name: meta.get(old.id) });
}

// Seconds between process snapshots. Every snapshot starts a PowerShell, which is a small CPU burst a 500+ FPS game can feel as a hitch,
// so once a game has been running a while with nothing new to handle, the checks get rare (12 s, then 30 s, then 60 s).
function nextDelay({ watching, engaged, fast, calm }) {
  if (watching) return 3000;
  if (!engaged) return 3000;
  if (fast > 0) return 3000;
  return calm >= 6 ? 60000 : calm >= 3 ? 30000 : 12000;
}
const schedule = ms => { clearTimeout(timerH); timerH = on ? setTimeout(tick, ms) : null; };
// Only the Live Boost page needs the full process table; tell us when it is on screen.
function setWatch(v) { watching = !!v; if (on && !busy) schedule(watching ? 200 : 5000); }

// Idle cost: waiting for a game is one cached `tasklist` every 5 s. The heavy PowerShell snapshot only runs
// when a game is running (every 12 s) or the Live Boost page is open (every 3 s).
async function tick() {
  if (busy || !on) return;
  busy = true;
  let delay = 5000;
  try {
    if (!engaged && !watching) {
      const names = await runningNames(0);
      if (!names.some(n => isGameProc(n))) {
        prev = null;
        if (state.status !== 'waiting' || state.procs.length || state.game) { state = { running: true, status: 'waiting', game: '', procs: [] }; publish(); }
        return;
      }
    }
    delay = nextDelay({ watching, engaged, fast, calm }); if (engaged && !watching && fast > 0) fast--;
    const now = Date.now(), snap = await listProcesses();
    if (!snap) return;
    const dt = prev ? (now - prev.t) / 1000 : 0, cores = os.cpus().length;
    const rows = snap.map(p => ({
      id: p.id, name: p.n, bp: p.b, ws: p.w,
      cpu: prev && dt > 0 && p.c != null && prev.m.has(p.id) ? Math.max(0, (p.c - prev.m.get(p.id)) / dt / cores * 100) : 0
    }));
    prev = { t: now, m: new Map(snap.filter(p => p.c != null).map(p => [p.id, p.c])) };
    const games = rows.filter(r => isGameProc(r.name));
    if (games.length && !engaged) await engage(games);
    else if (!games.length && engaged) await disengage();
    if (engaged) { const before = handledGames.size + boosted.size; await maintain(rows, games); calm = handledGames.size + boosted.size === before ? calm + 1 : 0; }
    const gameIds = new Set(games.map(g => g.id));
    state = {
      running: true, status: engaged ? 'boosting' : 'waiting', game: games[0] ? games[0].name + '.exe' : '',
      limited: boosted.size,
      procs: rows.sort((a, b) => b.cpu - a.cpu).slice(0, 48).map(r => ({
        id: r.id, name: r.name + '.exe', cpu: Math.round(r.cpu * 10) / 10, pri: PRI[r.bp] || String(r.bp),
        tag: gameIds.has(r.id) ? 'GAME' : boosted.has(r.id) ? 'LIMITED' : ''
      }))
    };
    publish();
  } catch (e) { log('Live Boost error: ' + e.message, 'err'); }
  finally { busy = false; schedule(delay); }
}

function start() {
  if (on) return;
  on = true; prev = null; store.set('lbOn', true);
  state = { running: true, status: 'waiting', game: '', procs: [] };
  log('Live Boost on. Waiting for a game to start.', 'ok'); publish();
  tick();
}
async function stop() {
  if (!on && !engaged) return;
  on = false; store.set('lbOn', false); clearTimeout(timerH); timerH = null;
  while (busy) await new Promise(r => setTimeout(r, 100));
  if (engaged) await disengage();
  state = { running: false, status: 'off', game: '', procs: [] };
  log('Live Boost off', 'ok'); publish();
}

module.exports = { nextDelay, bgMask, setWatch, init, start, stop, isRunning, getOpts, DEFAULT_GAMES, gamePatterns, customGames, isGameProc, classify, affinityMask, ccdMask, hasDualCcd, getState: () => state };
