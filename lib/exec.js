const { execFile, spawn } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');

// Every helper process runs at Below Normal priority, so it can never take CPU time from a game.
const LOW = os.constants.priority.PRIORITY_BELOW_NORMAL;
function lower(child) { try { if (child && child.pid) os.setPriority(child.pid, LOW); } catch {} return child; }

function run(cmd, args = [], opts = {}) {
  return new Promise(resolve => {
    const child = execFile(cmd, args,
      { windowsHide: true, timeout: opts.timeout || 30000, maxBuffer: 16 * 1024 * 1024, encoding: 'utf8' },
      (err, stdout, stderr) => resolve({
        ok: !err, code: err ? (typeof err.code === 'number' ? err.code : 1) : 0,
        out: String(stdout || ''), err: String(stderr || '')
      }));
    if (opts.low) lower(child);
  });
}

// PowerShell scripts go through a temp .ps1 file (no command-line length or quoting problems).
function scriptFile(script) {
  const f = path.join(os.tmpdir(), `fc-${crypto.randomBytes(5).toString('hex')}.ps1`);
  fs.writeFileSync(f, '\ufeff$ErrorActionPreference="SilentlyContinue"\n[Console]::OutputEncoding=[Text.Encoding]::UTF8\n' + script, 'utf8');
  return f;
}
const PS_ARGS = f => ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', f];

async function ps(script, opts) {
  const f = scriptFile(script);
  try { return await run('powershell.exe', PS_ARGS(f), { low: true, ...opts }); }
  finally { fs.unlink(f, () => {}); }
}

// Long-running PowerShell child that prints one line at a time.
function psDaemon(script, onLine) {
  const f = scriptFile(script);
  const p = spawn('powershell.exe', PS_ARGS(f), { windowsHide: true });
  let buf = '';
  p.stdout.setEncoding('utf8');
  p.stdout.on('data', d => {
    buf += d; let i;
    while ((i = buf.indexOf('\n')) >= 0) { const line = buf.slice(0, i).trim(); buf = buf.slice(i + 1); if (line) onLine(line); }
  });
  p.on('exit', () => fs.unlink(f, () => {}));
  p.on('error', () => {});
  lower(p);
  return p;
}

let adminP = null;   // admin rights cannot change while the app runs: ask Windows once
async function isAdmin() { if (process.platform !== 'win32') return false; return adminP || (adminP = run('fltmc').then(r => r.ok)); }

module.exports = { run, ps, psDaemon, isAdmin, scriptFile, PS_ARGS };
