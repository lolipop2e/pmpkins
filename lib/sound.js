const { spawn } = require('child_process');
const fs = require('fs');
const path = require('path');
const { app } = require('electron');
const { scriptFile, PS_ARGS } = require('./exec');
const { log } = require('./log');

// Windows Core Audio (WASAPI) through one long-lived helper process.
// The helper is only polling while the Sound page is on screen. After you leave the page it stays asleep for IDLE_MS
// (so coming back is instant) and is then closed.
const IDLE_MS = 45000;
const DEV_ID = /^\{[0-9A-Fa-f.\-]+\}\.\{[0-9A-Fa-f\-]+\}$/;

let child = null, buf = '', emit = () => {}, watching = false, idleTimer = null, fatal = null;
let ready = false, restarts = [], wantMic = true;
let lastDevs = null, lastState = null;
const exes = new Set();          // only exe paths the helper itself reported can be asked for an icon
const icons = new Map();

function source() {
  return fs.readFileSync(path.join(__dirname, 'audiohelper.cs'), 'utf8');
}

function script() {
  // Compiler warnings must not stop the helper: only a missing type counts as a failure.
  return [
    `$ErrorActionPreference='Continue'`,
    `try {`,
    `Add-Type -TypeDefinition @'`,
    source().replace(/\r\n/g, '\n'),
    `'@ -ErrorVariable ce`,
    `if (-not ('Pm.AudioHost' -as [type])) { throw (($ce | Out-String)) }`,
    `$ErrorActionPreference='Stop'`,
    `[Pm.AudioHost]::Run()`,
    `} catch {`,
    `$m=($_.Exception.Message -replace '[\\r\\n]+',' | ') -replace '\\\\','/' -replace '"',"'"`,
    `[Console]::Out.WriteLine('{"t":"fatal","msg":"'+$m+'"}')`,
    `}`
  ].join('\n');
}

function handleLine(line) {
  let o; try { o = JSON.parse(line); } catch { return; }
  if (o.t === 'ready') { ready = true; fatal = null; return; }
  if (o.t === 'fatal') { fatal = String(o.msg || 'unknown error').slice(0, 400); log('Sound helper failed: ' + fatal, 'err'); }
  if (o.t === 'devs') lastDevs = o;
  if (o.t === 'state') { lastState = o; for (const a of o.apps || []) if (a.exe) exes.add(a.exe); }
  emit('sound:event', o);
}

function start() {
  if (child || fatal) return;
  const f = scriptFile(script());
  ready = false; buf = '';
  const p = spawn('powershell.exe', PS_ARGS(f), { windowsHide: true });
  child = p;
  p.stdout.setEncoding('utf8');
  p.stdout.on('data', d => {
    buf += d; let i;
    while ((i = buf.indexOf('\n')) >= 0) { const l = buf.slice(0, i).trim(); buf = buf.slice(i + 1); if (l) handleLine(l); }
  });
  p.stderr.on('data', () => {});
  p.stdin.on('error', () => {});
  p.on('error', e => { if (child === p) { child = null; fatal = String(e.message || e); emit('sound:event', { t: 'fatal', msg: fatal }); } });
  p.on('exit', () => {
    fs.unlink(f, () => {});
    if (child !== p) return;
    child = null; ready = false;
    if (!watching || fatal) return;
    const now = Date.now(); restarts = restarts.filter(t => now - t < 30000); restarts.push(now);
    if (restarts.length > 3) { fatal = 'The sound helper keeps stopping.'; emit('sound:event', { t: 'fatal', msg: fatal }); return; }
    emit('sound:event', { t: 'down' });
    setTimeout(() => { if (watching) { start(); write('watch\t1'); write('mic\t' + (wantMic ? 1 : 0)); } }, 400);
  });
}

function write(line) { if (child && child.stdin && child.stdin.writable) { try { child.stdin.write(line + '\n'); } catch {} } }

function stop() {
  clearTimeout(idleTimer); idleTimer = null;
  const p = child; if (!p) return;
  write('quit');
  setTimeout(() => { try { p.kill(); } catch {} }, 800);
  child = null; ready = false;
}

function init(send) { emit = send; }

function watch(on) {
  watching = !!on;
  clearTimeout(idleTimer); idleTimer = null;
  if (on) {
    start(); write('mic\t' + (wantMic ? 1 : 0)); write('watch\t1');
    return { ok: true, fatal, devs: lastDevs, state: lastState };
  }
  write('watch\t0');
  if (child) idleTimer = setTimeout(stop, IDLE_MS);
  return { ok: true };
}

function restart() { fatal = null; restarts = []; stop(); if (watching) { start(); write('mic\t' + (wantMic ? 1 : 0)); write('watch\t1'); } return { ok: true }; }

const int = (v, lo, hi) => { v = Math.round(Number(v)); return Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : null; };
function cmd(o) {
  if (!o || typeof o.k !== 'string') return { ok: false };
  switch (o.k) {
    case 'svol': { const id = int(o.id, 1, 1e6), v = int(o.v, 0, 100); if (id == null || v == null) return { ok: false }; write(`svol\t${id}\t${v}`); break; }
    case 'smute': { const id = int(o.id, 1, 1e6); if (id == null) return { ok: false }; write(`smute\t${id}\t${o.v ? 1 : 0}`); break; }
    case 'ovol': case 'ivol': { const v = int(o.v, 0, 100); if (v == null) return { ok: false }; write(`${o.k}\t${v}`); break; }
    case 'omute': case 'imute': write(`${o.k}\t${o.v ? 1 : 0}`); break;
    case 'mic': wantMic = !!o.v; write('mic\t' + (wantMic ? 1 : 0)); break;
    case 'def': if ((o.flow !== 'out' && o.flow !== 'in') || !DEV_ID.test(String(o.id))) return { ok: false }; write(`def\t${o.flow}\t${o.id}`); break;
    default: return { ok: false };
  }
  return { ok: true };
}

async function icon(exe) {
  exe = String(exe || '');
  if (!exes.has(exe)) return null;
  if (icons.has(exe)) return icons.get(exe);
  let url = null;
  try { const img = await app.getFileIcon(exe, { size: 'normal' }); if (!img.isEmpty()) url = img.toDataURL(); } catch {}
  icons.set(exe, url);
  return url;
}

module.exports = { init, watch, cmd, icon, restart, stop, _script: script };
