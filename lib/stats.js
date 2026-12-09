const os = require('os');
const { psDaemon } = require('./exec');

// CPU: delta of os.cpus() times (no process spawn). RAM: os module. GPU: persistent WMI counter poller (works for AMD, NVIDIA and Intel).
// Several callers (dashboard, overlay) share one baseline, so the value is cached: a call within 900 ms returns the last result,
// and after a long pause the baseline is simply re-primed instead of averaging over minutes.
let prevCpu = null, prevAt = 0, lastPct = 0;
function cpuPercent() {
  const t = Date.now();
  if (prevCpu && t - prevAt < 900) return lastPct;
  const stale = !prevCpu || t - prevAt > 10000;
  const cpus = os.cpus();
  const now = cpus.reduce((a, c) => { const t = c.times; a.idle += t.idle; a.total += t.user + t.nice + t.sys + t.idle + t.irq; return a; }, { idle: 0, total: 0 });
  let pct = stale ? lastPct : 0;
  if (!stale) { const di = now.idle - prevCpu.idle, dt = now.total - prevCpu.total; pct = dt > 0 ? (1 - di / dt) * 100 : 0; }
  prevCpu = now; prevAt = t; lastPct = Math.max(0, Math.min(100, Math.round(pct)));
  return lastPct;
}

let gpuProc = null, gpuWatchers = 0, gpuLast = { gpu: null, vram: null };

// NVIDIA cards: nvidia-smi is a tiny process (a few MB) that prints one line every 3 s. The PowerShell/WMI poller below costs ~45 MB,
// so it is only the fallback for AMD / Intel or when nvidia-smi is missing.
function gpuViaSmi() {
  const { spawn } = require('child_process');
  let p;
  try { p = spawn('nvidia-smi', ['--query-gpu=utilization.gpu,memory.used', '--format=csv,noheader,nounits', '-l', '3'], { windowsHide: true }); }
  catch { return null; }
  let got = false, buf = '';
  p.stdout.setEncoding('utf8');
  p.stdout.on('data', d => {
    buf += d; let i;
    while ((i = buf.indexOf('\n')) >= 0) {
      const line = buf.slice(0, i).trim(); buf = buf.slice(i + 1);
      const m = line.match(/^(\d+)\s*,\s*(\d+)/);   // multi-GPU: the first line of each round is enough for a gauge
      if (m) { got = true; gpuLast = { gpu: Math.min(100, +m[1]), vram: +m[2] * 1048576 }; }
    }
  });
  p.stderr.on('data', () => {});
  p.on('error', () => { if (gpuProc === p) { gpuProc = null; gpuViaWmi(); } });
  p.on('exit', () => { if (gpuProc === p) { gpuProc = null; if (!got && gpuWatchers) gpuViaWmi(); } });
  try { os.setPriority(p.pid, os.constants.priority.PRIORITY_BELOW_NORMAL); } catch {}
  return p;
}
function gpuViaWmi() {
  if (gpuProc || !gpuWatchers) return;
  gpuProc = psDaemon(`while($true){
  $g=$null;$v=$null
  try{ $g=(Get-CimInstance -ClassName Win32_PerfFormattedData_GPUPerformanceCounters_GPUEngine -Filter "Name LIKE '%engtype_3D%'" -Property UtilizationPercentage | Measure-Object UtilizationPercentage -Sum).Sum }catch{}
  try{ $v=(Get-CimInstance -ClassName Win32_PerfFormattedData_GPUPerformanceCounters_GPUAdapterMemory -Property DedicatedUsage | Measure-Object DedicatedUsage -Sum).Sum }catch{}
  if($g -ne $null -and $g -gt 100){ $g=100 }
  [Console]::Out.WriteLine((@{gpu=$g;vram=$v}|ConvertTo-Json -Compress)); [Console]::Out.Flush()
  Start-Sleep -Milliseconds 2500
}`, l => { try { gpuLast = JSON.parse(l); } catch {} });
  gpuProc.on('exit', () => { gpuProc = null; });
}
function gpuAcquire() {
  gpuWatchers++;
  if (gpuProc || process.platform !== 'win32') return;
  gpuProc = gpuViaSmi();
  if (!gpuProc) gpuViaWmi();
}
function gpuRelease() {
  gpuWatchers = Math.max(0, gpuWatchers - 1);
  if (!gpuWatchers && gpuProc) { try { gpuProc.kill(); } catch {} gpuProc = null; gpuLast = { gpu: null, vram: null }; }
}
function gpuStopAll() { gpuWatchers = 0; if (gpuProc) { try { gpuProc.kill(); } catch {} gpuProc = null; } }

function get() {
  const total = os.totalmem(), used = total - os.freemem();
  return {
    cpu: cpuPercent(), ramUsed: used, ramTotal: total, ramPct: Math.round(used / total * 100),
    gpu: gpuLast.gpu == null ? null : Math.round(gpuLast.gpu), vramUsed: gpuLast.vram
  };
}

module.exports = { get, gpuAcquire, gpuRelease, gpuStopAll };
