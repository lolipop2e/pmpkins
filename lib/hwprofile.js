// What this PC is and what suits it. analyze() is pure (easy to test); detect() reads the machine once and caches it.
// Hybrid Intel CPUs (12th gen and newer with E-cores): Windows lists the P-core threads first, then the E-cores,
// so with C cores and L logical processors there are P = L - C performance cores (2 threads each) and E = 2C - L efficient cores.
const os = require('os');
const cpuLib = require('./cpu');

const GB = 1073741824;
const SERVICES = { WinDefend: 'Windows Defender', wuauserv: 'Windows Update', DiagTrack: 'Telemetry', DoSvc: 'Delivery Optimization', WSearch: 'Windows Search', InstallService: 'Microsoft Store' };

const bits = (from, to) => { let m = 0n; for (let i = from; i < to && i < 63; i++) m |= 1n << BigInt(i); return m.toString(); };
const span = (a, b) => (b - 1 <= a ? String(a) : `${a}-${b - 1}`);

function cpuInfo(c = {}) {
  const name = String(c.name || '').replace(/\((R|TM)\)/gi, '').replace(/\s*@.*$/, '').replace(/\s+CPU\b/i, '').replace(/\s+/g, ' ').trim() || 'CPU';
  const cores = +c.cores || 0, logical = +c.logical || os.cpus().length;
  const text = String(c.vendor || '') + ' ' + name;
  const vendor = /Intel/i.test(text) ? 'intel' : /AMD/i.test(text) ? 'amd' : 'other';
  const p = logical - cores, e = 2 * cores - logical;
  const hybrid = vendor === 'intel' && cores > 0 && p > 0 && e > 0 && logical <= 63;
  return {
    name, vendor, cores, logical, hybrid,
    p: hybrid ? p : 0, e: hybrid ? e : 0,
    pMask: hybrid ? bits(0, 2 * p) : null, eMask: hybrid ? bits(2 * p, logical) : null,
    pRange: hybrid ? span(0, 2 * p) : '', eRange: hybrid ? span(2 * p, logical) : '',
    dualCcd: vendor === 'amd' && logical >= 24,
    kind: vendor === 'amd' ? cpuLib.cpuKind(name, logical) : 'other'
  };
}

function ramInfo(mem, totalBytes) {
  const mods = [].concat(mem || []).filter(m => m && +m.cap > 0);
  const total = mods.length ? mods.reduce((s, m) => s + +m.cap, 0) : (totalBytes || 0);
  const run = mods.map(m => +m.cfg || +m.speed || 0).filter(Boolean), rated = mods.map(m => +m.speed || 0).filter(Boolean);
  const type = mods.some(m => +m.type === 34) ? 'DDR5' : mods.some(m => +m.type === 26) ? 'DDR4' : mods.some(m => +m.type === 24) ? 'DDR3' : '';
  return { totalGB: Math.round(total / GB), sticks: mods.length, speed: run.length ? Math.min(...run) : 0, rated: rated.length ? Math.max(...rated) : 0, type };
}

function gpuInfo(names) {
  const list = [].concat(names || []).map(String).filter(n => n && !/Microsoft|Virtual|Remote|Basic/i.test(n));
  const dgpu = list.find(n => /NVIDIA|GeForce|GTX|RTX|Radeon RX|Radeon Pro|\bArc\b/i.test(n)) || null;
  const igpu = list.find(n => n !== dgpu && /Intel.*(UHD|Iris|HD Graphics)|Radeon\(TM\) Graphics|AMD Radeon Graphics/i.test(n)) || null;
  const name = dgpu || list[0] || 'Unknown GPU';
  return { name, vendor: /NVIDIA|GeForce/i.test(name) ? 'nvidia' : /AMD|Radeon/i.test(name) ? 'amd' : /Intel|Arc/i.test(name) ? 'intel' : 'other', igpu, both: !!(dgpu && igpu) };
}

// "2560x1440 144 240" = width x height, refresh rate now, highest refresh rate Windows offers at that size.
function displayInfo(str) {
  const m = /^(\d+)x(\d+)\s+(\d+)\s+(\d+)\s*$/.exec(String(str || '').trim());
  if (!m) return null;
  const w = +m[1], h = +m[2], hz = +m[3], max = Math.max(+m[4], hz);
  return { w, h, hz, max, low: max - hz >= 10 };   // 59 vs 60 and similar rounding never counts as low
}

function osInfo(build, svc) {
  const off = Object.keys(SERVICES).filter(n => svc && svc[n] && svc[n] !== 'present').map(n => SERVICES[n]);
  return { win11: build >= 22000, build, off, custom: off.length >= 3 };
}

function makeTips(p) {
  const t = [], { cpu, ram, gpu } = p;
  if (cpu.hybrid) t.push({ level: 'info', text: `${cpu.p} P-cores + ${cpu.e} E-cores (${cpu.logical} threads). Live Boost keeps background apps on the E-cores (logical processors ${cpu.eRange}) so the P-cores stay free for the game.` });
  if (cpu.kind === 'x3d2') t.push({ level: 'info', text: 'Ryzen X3D2: V-Cache sits on both CCDs, so Windows has no wrong CCD to pick. "Pin game to first CCD" only avoids hops between CCDs, so test it with and without. Live Boost keeps the helper checks rare while a game runs, to avoid small hitches.' });
  else if (cpu.kind === 'x3d') t.push({ level: 'info', text: 'Ryzen X3D: AMD\'s driver already steers games to the V-Cache CCD, so Live Boost leaves core parking alone and does not pin by default.' });
  if (cpu.vendor === 'amd' && ram.type === 'DDR5' && ram.speed && ram.speed < 5800) t.push({ level: 'warn', text: `Memory runs at ${ram.speed} MT/s. DDR5-6000 (EXPO) is the usual sweet spot on Ryzen 9000, so check that EXPO is really applied in the BIOS and the kit is rated for it.` });
  if (p.display && p.display.low) t.unshift({ level: 'warn', text: `Your display runs at ${p.display.hz} Hz, but Windows offers up to ${p.display.max} Hz at ${p.display.w}x${p.display.h}. Set it in Settings > System > Display > Advanced display, otherwise the extra frames are never shown.` });
  if (ram.sticks === 1) t.push({ level: 'warn', text: 'Only one memory stick is installed, so RAM runs in single channel. Two matching sticks give dual channel, which the CPU supports.' });
  if (ram.speed && ram.rated > ram.speed + 100) t.push({ level: 'warn', text: `Your memory is rated ${ram.rated} MT/s but runs at ${ram.speed} MT/s. Turn on XMP (DOCP / EXPO on some boards) in the BIOS.` });
  else if (ram.type === 'DDR4' && cpu.hybrid && ram.speed && ram.speed < 3200) t.push({ level: 'info', text: `Memory runs at ${ram.speed} MT/s. This CPU officially supports DDR4-3200, so a 3200 MT/s kit (or its XMP profile) is the next step for FiveM, which depends on memory speed.` });
  if (ram.totalGB && ram.totalGB <= 16) t.push({ level: 'info', text: `${ram.totalGB} GB RAM: Live Boost's RAM cleaner is on. For more room, Memory > RAM diet frees 100-400 MB (optional).` });
  if (gpu.both) t.push({ level: 'info', text: `${gpu.igpu} is also active. Plug the monitor into the ${gpu.name}, not the motherboard, and keep "FiveM on the fast GPU" on.` });
  if (p.os.custom) t.push({ level: 'info', text: `This Windows looks stripped down (${p.os.off.join(', ')} off or missing). Tweaks that need a missing service are skipped on their own.` });
  return t;
}

function analyze(raw = {}, svc = {}, ctx = {}) {
  const build = ctx.build || 0;
  const p = { cpu: cpuInfo(raw.cpu), gpu: gpuInfo(raw.gpus), ram: ramInfo(raw.mem, ctx.totalmem), os: osInfo(build, svc), display: displayInfo(raw.disp) };
  p.tips = makeTips(p);
  return p;
}

// Safe set for every PC (the MAX FPS preset without the MPO fix, which is only a cure for flicker), plus Live Boost options that fit the CPU.
function recommend(p, preset) {
  return {
    cat: (preset || []).filter(id => id !== 'gpu-mpo'),
    lb: { gamePriority: true, tamer: true, ram: true, power: true, nosleep: true, affinity: !!(p.cpu.hybrid || p.cpu.dualCcd), ccd: false, pcore: false }
  };
}

let cache = null, inflight = null;
const PS = `try { Add-Type -TypeDefinition @'
using System;using System.Runtime.InteropServices;
public class FcD{
 [StructLayout(LayoutKind.Sequential,CharSet=CharSet.Ansi)] public struct DM{ [MarshalAs(UnmanagedType.ByValTStr,SizeConst=32)] public string dmDeviceName; public short dmSpecVersion,dmDriverVersion,dmSize,dmDriverExtra; public int dmFields; public int dmPositionX,dmPositionY,dmDisplayOrientation,dmDisplayFixedOutput; public short dmColor,dmDuplex,dmYResolution,dmTTOption,dmCollate; [MarshalAs(UnmanagedType.ByValTStr,SizeConst=32)] public string dmFormName; public short dmLogPixels; public int dmBitsPerPel,dmPelsWidth,dmPelsHeight,dmDisplayFlags,dmDisplayFrequency,dmICMMethod,dmICMIntent,dmMediaType,dmDitherType,dmReserved1,dmReserved2,dmPanningWidth,dmPanningHeight; }
 [DllImport("user32.dll",CharSet=CharSet.Ansi)] public static extern bool EnumDisplaySettings(string dev,int mode,ref DM dm);
 public static string Info(){ DM d=new DM(); d.dmSize=(short)Marshal.SizeOf(typeof(DM)); if(!EnumDisplaySettings(null,-1,ref d)) return ""; int w=d.dmPelsWidth,h=d.dmPelsHeight,cur=d.dmDisplayFrequency,max=cur,i=0; DM m=new DM(); m.dmSize=d.dmSize; while(EnumDisplaySettings(null,i++,ref m)){ if(m.dmPelsWidth==w&&m.dmPelsHeight==h&&m.dmDisplayFrequency>max) max=m.dmDisplayFrequency; } return w+"x"+h+" "+cur+" "+max; }
}
'@; $disp = [FcD]::Info() } catch { $disp = '' }
$c = Get-CimInstance Win32_Processor | Select-Object -First 1
$g = @(Get-CimInstance Win32_VideoController | ForEach-Object { $_.Name })
$m = @(Get-CimInstance Win32_PhysicalMemory | ForEach-Object { @{ cap = [int64]$_.Capacity; speed = [int]$_.Speed; cfg = [int]$_.ConfiguredClockSpeed; type = [int]$_.SMBIOSMemoryType } })
ConvertTo-Json -Compress -Depth 4 -InputObject @{ cpu = @{ name = $c.Name; cores = [int]$c.NumberOfCores; logical = [int]$c.NumberOfLogicalProcessors; vendor = $c.Manufacturer }; gpus = $g; mem = $m; disp = $disp }`;

async function detect(force) {
  if (cache && !force) return cache;
  if (inflight) return inflight;
  inflight = (async () => {
    let raw = {}; const svc = {};
    if (process.platform === 'win32') {
      const { ps } = require('./exec'), { regGet } = require('./reg');
      try { raw = JSON.parse((await ps(PS, { timeout: 20000 })).out.trim().split(/\r?\n/).pop()); } catch {}
      await Promise.all(Object.keys(SERVICES).map(async n => {
        const v = await regGet(`HKLM\\SYSTEM\\CurrentControlSet\\Services\\${n}`, 'Start');
        svc[n] = !v ? 'missing' : Number(v.data) === 4 ? 'disabled' : 'present';
      }));
    }
    cache = analyze(raw, svc, { build: Number(os.release().split('.')[2]) || 0, totalmem: os.totalmem() });
    return cache;
  })();
  try { return await inflight; } finally { inflight = null; }
}

const topology = () => (cache ? cache.cpu : null);

module.exports = { displayInfo, analyze, recommend, detect, topology, cpuInfo, ramInfo, gpuInfo, osInfo };
