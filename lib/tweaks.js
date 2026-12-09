const fs = require('fs');
const path = require('path');
const store = require('./store');
const { run, ps, isAdmin } = require('./exec');
const { regGet, regSet, regDel } = require('./reg');

const D = (key, name, data) => ({ key, name, type: 'REG_DWORD', data });
const S = (key, name, data) => ({ key, name, type: 'REG_SZ', data });
const SP = 'HKLM\\SOFTWARE\\Microsoft\\Windows NT\\CurrentVersion\\Multimedia\\SystemProfile';
const MOUSE = 'HKCU\\Control Panel\\Mouse';
const ACC = 'HKCU\\Control Panel\\Accessibility';
const EXPL = 'HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Explorer';
const IFACES = 'HKLM\\SYSTEM\\CurrentControlSet\\Services\\Tcpip\\Parameters\\Interfaces';

const STICKY = [S(ACC + '\\StickyKeys', 'Flags', '506'), S(ACC + '\\ToggleKeys', 'Flags', '58'), S(ACC + '\\Keyboard Response', 'Flags', '122')];
const mouseEntries = (speed, accel) => [
  ...(speed == null ? [] : [S(MOUSE, 'MouseSensitivity', String(speed))]),
  S(MOUSE, 'MouseSpeed', accel ? '1' : '0'),
  S(MOUSE, 'MouseThreshold1', accel ? '6' : '0'),
  S(MOUSE, 'MouseThreshold2', accel ? '10' : '0')
];

const CATS = [
  { id: 'input', label: 'INPUT', sub: 'Mouse accel / Sticky keys' },
  { id: 'power', label: 'POWER', sub: 'High Performance plan (MAX: PMPKINS Extreme)' },
  { id: 'game', label: 'GAME & GPU', sub: 'Game Mode / GPU priority' },
  { id: 'bg', label: 'BACKGROUND', sub: 'Background apps / updates' },
  { id: 'services', label: 'SERVICES', sub: 'Telemetry / Superfetch (safe list)' },
  { id: 'visual', label: 'VISUAL', sub: 'Effects to Performance' }
];

const TWEAKS = [
  { cat: 'input', level: 'safe', label: 'Mouse acceleration off', after: 'mouse', entries: mouseEntries(null, false) },
  { cat: 'input', level: 'safe', label: 'Sticky / Filter / Toggle keys popups off', entries: STICKY },
  { cat: 'power', level: 'safe', label: 'High Performance power plan (MAX: own PMPKINS Extreme plan built on Ultimate: boost Aggressive, EPP 0, no parking, active cooling, PCIe / USB / Wi-Fi / disk power saving off)', special: 'power' },
  { cat: 'game', level: 'safe', label: 'Game Mode on', entries: [D('HKCU\\Software\\Microsoft\\GameBar', 'AllowAutoGameMode', 1), D('HKCU\\Software\\Microsoft\\GameBar', 'AutoGameModeEnabled', 1)] },
  { cat: 'game', level: 'safe', label: 'Game DVR background capture off', entries: [D('HKCU\\System\\GameConfigStore', 'GameDVR_Enabled', 0), D('HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\GameDVR', 'AppCaptureEnabled', 0)] },
  { cat: 'game', level: 'safe', label: 'Fullscreen optimizations off (global)', entries: [D('HKCU\\System\\GameConfigStore', 'GameDVR_FSEBehaviorMode', 2), D('HKCU\\System\\GameConfigStore', 'GameDVR_HonorUserFSEBehaviorMode', 1), D('HKCU\\System\\GameConfigStore', 'GameDVR_DXGIHonorFSEWindowsCompatible', 1), D('HKCU\\System\\GameConfigStore', 'GameDVR_EFSEFeatureFlags', 0)] },
  { cat: 'game', level: 'max', label: 'Multiplane Overlay (MPO) off', entries: [D('HKLM\\SOFTWARE\\Microsoft\\Windows\\Dwm', 'OverlayTestMode', 5)], note: 'MPO change needs a reboot. Turn it back on with Restore defaults.' },
  { cat: 'game', level: 'max', label: 'FiveM / GTA V always use the high-performance GPU (matters on laptops with two GPUs)', special: 'gpupref' },
  { cat: 'game', level: 'max', label: 'GPU / CPU priority for games', entries: [D(SP + '\\Tasks\\Games', 'GPU Priority', 8), D(SP + '\\Tasks\\Games', 'Priority', 6), S(SP + '\\Tasks\\Games', 'Scheduling Category', 'High'), S(SP + '\\Tasks\\Games', 'SFIO Priority', 'High')] },
  { cat: 'game', level: 'max', label: 'Hardware-accelerated GPU scheduling', entries: [D('HKLM\\SYSTEM\\CurrentControlSet\\Control\\GraphicsDrivers', 'HwSchMode', 2)], note: 'GPU scheduling needs a reboot to take effect.' },
  { cat: 'game', level: 'max', label: 'System responsiveness 0% (nothing reserved for background media tasks)', entries: [D(SP, 'SystemResponsiveness', 0)] },
  { cat: 'game', level: 'max', label: 'Foreground priority boost (Win32PrioritySeparation 38): the app in front gets CPU time first', entries: [D('HKLM\\SYSTEM\\CurrentControlSet\\Control\\PriorityControl', 'Win32PrioritySeparation', 38)] },
  { cat: 'power', level: 'max', label: 'Windows power throttling off', entries: [D('HKLM\\SYSTEM\\CurrentControlSet\\Control\\Power\\PowerThrottling', 'PowerThrottlingOff', 1)] },
  { cat: 'game', level: 'safe', label: 'Game DVR off by policy', entries: [D('HKLM\\SOFTWARE\\Policies\\Microsoft\\Windows\\GameDVR', 'AllowGameDVR', 0)] },
  { cat: 'bg', level: 'safe', label: 'Delivery Optimization (P2P upload) off', entries: [D('HKLM\\SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\DeliveryOptimization\\Config', 'DODownloadMode', 0)] },
  { cat: 'bg', level: 'max', label: 'Background apps off', entries: [D('HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\BackgroundAccessApplications', 'GlobalUserDisabled', 1), D('HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Search', 'BackgroundAppGlobalToggle', 0)] },
  { cat: 'services', level: 'safe', label: 'Telemetry, Superfetch and error-report services off', special: 'services', list: ['SysMain', 'DiagTrack', 'dmwappushservice', 'WerSvc', 'MapsBroker', 'Fax'], note: 'Service changes fully apply after a reboot.' },
  { cat: 'services', level: 'max', label: 'RAM diet: extra background services off (Windows file search is slower, no Delivery Optimization sharing, no location service, no Phone Link / Wi-Fi hotspot sharing)', special: 'services', list: ['WSearch', 'DoSvc', 'CDPSvc', 'lfsvc', 'PhoneSvc', 'RetailDemo', 'WMPNetworkSvc', 'wisvc', 'icssvc', 'WalletService', 'SmsRouter', 'AJRouter', 'TrkWks', 'PcaSvc'], note: 'Frees roughly 100-400 MB. Restore Defaults brings every service back. Applies fully after a reboot.' },
  { cat: 'services', level: 'max', label: 'Xbox services off (Xbox app / Game Pass sign-in stops working)', special: 'services', list: ['XblAuthManager', 'XblGameSave', 'XboxNetApiSvc', 'XboxGipSvc'] },
  { cat: 'visual', level: 'safe', label: 'Transparency effects off', entries: [D('HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Themes\\Personalize', 'EnableTransparency', 0)] },
  { cat: 'visual', level: 'max', label: 'Animations and shadows off', entries: [D(EXPL + '\\VisualEffects', 'VisualFXSetting', 2), S('HKCU\\Control Panel\\Desktop\\WindowMetrics', 'MinAnimate', '0'), D(EXPL + '\\Advanced', 'TaskbarAnimations', 0), D(EXPL + '\\Advanced', 'ListviewAlphaSelect', 0), D(EXPL + '\\Advanced', 'ListviewShadow', 0), D('HKCU\\Software\\Microsoft\\Windows\\DWM', 'EnableAeroPeek', 0)], note: 'Visual changes fully apply after you sign out and back in.' }
];

const selectTweaks = (mode, cats) => TWEAKS.filter(t => cats.includes(t.cat) && (t.level === 'safe' || mode === 'max'));

// ---------- Backup of original values (so Restore always works) ----------
let backup = null;
const loadBackup = () => backup || (backup = store.readJson('backup.json', { reg: {}, power: null, dns: null }));
const saveBackup = () => store.writeJson('backup.json', backup);
const backupCount = () => { const b = loadBackup(); return Object.keys(b.reg).length + (b.power ? 1 : 0) + (b.dns ? 1 : 0); };

async function setReg(e) {
  const b = loadBackup(), id = `${e.key}|${e.name}`;
  let added = false;
  if (!(id in b.reg)) {
    const cur = await regGet(e.key, e.name);
    b.reg[id] = cur ? { existed: true, key: e.key, name: e.name, type: cur.type, data: cur.data } : { existed: false, key: e.key, name: e.name };
    added = true;
  }
  const r = await regSet(e.key, e.name, e.type, e.data);
  if (!r.ok && added) delete b.reg[id];
  saveBackup();
  return r;
}

// ---------- Power plan ----------
// Extra values on top of Ultimate Performance (all AC power). Aliases are resolved by powercfg itself.
const SUB_USB = '2a737441-1930-4402-8d77-b2bebba308a3', SUB_WIFI = '19cbb8fa-5279-450e-9fac-8a3d5fedd0c1';
const MAX_PLAN = [
  ['SUB_PROCESSOR', 'PERFBOOSTMODE', '2'],   // boost mode: Aggressive
  ['SUB_PROCESSOR', 'PERFBOOSTPOL', '100'],  // boost policy: always ask for max boost
  ['SUB_PROCESSOR', 'PERFEPP', '0'],         // energy/performance preference: maximum performance
  ['SUB_PROCESSOR', 'PROCTHROTTLEMIN', '100'],
  ['SUB_PROCESSOR', 'PROCTHROTTLEMAX', '100'],
  ['SUB_PROCESSOR', 'CPMINCORES', '100'],    // no core parking
  ['SUB_PROCESSOR', 'CPMAXCORES', '100'],
  ['SUB_PROCESSOR', 'SYSCOOLPOL', '1'],      // cooling policy: active (fans spin up before the CPU slows down)
  ['SUB_PCIEXPRESS', 'ASPM', '0'],           // PCIe link state power management off
  ['SUB_DISK', 'DISKIDLE', '0'],             // never spin down / park drives
  [SUB_USB, '48e6b7a6-50f5-4782-a5d4-53bb8f07e226', '0'],   // USB selective suspend off (mouse / keyboard never sleep)
  [SUB_USB, 'd4e98f31-5ffe-4ce1-be31-1b38b384c009', '0'],   // USB 3 link power management off
  [SUB_WIFI, '12bbebe6-58d6-4636-95bb-3217ef867c1a', '0']   // Wi-Fi adapter: maximum performance (no ping spikes from power saving)
];
const GUID = /([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})/i;
const HIGH_PERF = '8c5e7fda-e8bf-4a96-9a85-a6e23a8c635c';
async function activeScheme() { const r = await run('powercfg', ['/getactivescheme']); const m = r.out.match(GUID); return m ? m[1].toLowerCase() : null; }
const createdScheme = () => (loadBackup().power || {}).created || null;

const ULTIMATE = 'e9a42b02-d5df-448d-aa00-03f14749eb61';
const schemeExists = async g => (await run('powercfg', ['/list'])).out.toLowerCase().includes(String(g).toLowerCase());

// Makes our own copy of Ultimate Performance. Some PCs hide that plan, so fall back to a tuned copy of High Performance / the active plan.
async function makeMaxScheme(prevGuid) {
  for (const [src, kind] of [[ULTIMATE, 'ultimate'], [HIGH_PERF, 'high'], [prevGuid, 'high']]) {
    if (!src) continue;
    const d = await run('powercfg', ['/duplicatescheme', src]);
    const m = d.ok && d.out.match(GUID);
    if (m) return { guid: m[1].toLowerCase(), kind };
  }
  return null;
}

async function applyPower(mode) {
  const b = loadBackup();
  if (!b.power) { const cur = await activeScheme(); if (cur) { b.power = { prev: cur, created: null }; saveBackup(); } }

  if (mode === 'max' && b.power) {
    let g = b.power.created;
    if (g && !(await schemeExists(g))) { g = null; b.power.created = null; }   // deleted by hand: make it again
    if (g && b.power.kind === 'balanced') {   // plan from a test build that used Balanced: rebuild it as Ultimate
      await run('powercfg', ['/setactive', b.power.prev]); await run('powercfg', ['/delete', g]); g = null; b.power.created = null;
    }
    if (!g) {
      const s = await makeMaxScheme(b.power.prev);
      if (s) {
        g = s.guid; b.power.created = g; b.power.kind = s.kind; saveBackup();
        
      }
    }
    if (g) {
      await run('powercfg', ['/changename', g, b.power.kind === 'ultimate' ? 'PMPKINS Extreme (Ultimate base)' : 'PMPKINS Extreme (High Performance base)', 'Created by PMPKINS, removed by Restore defaults']);
      // Extra values on top of the plan (AC power).
      for (const [sub, setting, val] of MAX_PLAN) await run('powercfg', ['/setacvalueindex', g, sub, setting, val]);
      await run('powercfg', ['/setactive', g]);
      if ((await activeScheme()) === g) {
        return { ok: true, note: b.power.kind === 'ultimate'
          ? 'Power plan: PMPKINS Extreme (Ultimate Performance plus extra tuning) is active.'
          : 'Power plan: Ultimate Performance is not available on this PC, so a tuned High Performance plan was used.' };
      }
    }
    const r = await run('powercfg', ['/setactive', 'SCHEME_MIN']);
    return r.ok ? { ok: true, note: 'Power plan: could not switch to Ultimate Performance, High Performance used instead.' } : { ok: false, error: 'Could not set a power plan' };
  }

  const r = await run('powercfg', ['/setactive', 'SCHEME_MIN']);
  return r.ok ? { ok: true } : { ok: false, error: 'No High Performance plan on this PC' };
}

async function applyTcp() {
  const a = await run('netsh', ['int', 'tcp', 'set', 'global', 'autotuninglevel=normal']);
  const b = await run('netsh', ['int', 'tcp', 'set', 'global', 'rss=enabled']);
  return { ok: a.ok && b.ok };
}

// ---------- Per-app GPU preference (Settings > Display > Graphics): GpuPreference=2 is High performance ----------
const UGP = 'HKCU\\Software\\Microsoft\\DirectX\\UserGpuPreferences';
function gameExePaths() {
  const out = new Set(), env = process.env;
  const fivem = env.LOCALAPPDATA ? path.join(env.LOCALAPPDATA, 'FiveM') : null;
  if (fivem) {
    out.add(path.join(fivem, 'FiveM.exe'));
    try { for (const f of fs.readdirSync(path.join(fivem, 'FiveM.app'))) if (/^FiveM.*GTAProcess\.exe$/i.test(f)) out.add(path.join(fivem, 'FiveM.app', f)); } catch {}
  }
  for (const root of [env.ProgramFiles, env['ProgramFiles(x86)'], env.ProgramW6432]) if (root) {
    out.add(path.join(root, 'Rockstar Games', 'Grand Theft Auto V', 'GTA5.exe'));
    out.add(path.join(root, 'Steam', 'steamapps', 'common', 'Grand Theft Auto V', 'GTA5.exe'));
    out.add(path.join(root, 'Epic Games', 'GTAV', 'GTA5.exe'));
  }
  return [...out].filter(f => { try { return fs.existsSync(f); } catch { return false; } });
}
async function applyGpuPref() {
  const files = gameExePaths();
  if (!files.length) return { ok: true, note: 'GPU preference: no FiveM or GTA V program found yet. Start FiveM once, then apply again.' };
  let good = true;
  for (const f of files) if (!(await setReg(S(UGP, f, 'GpuPreference=2;'))).ok) good = false;
  return { ok: good };
}

// ---------- Services (set to Disabled via registry, original Start value is backed up) ----------
const SVC = n => `HKLM\\SYSTEM\\CurrentControlSet\\Services\\${n}`;
async function applyServices(list) {
  let done = 0;
  for (const name of list) {
    // Only touch services that exist on this PC (writing to a missing key would create a stray one).
    if (!(await regGet(SVC(name), 'Start'))) continue;
    if ((await setReg(D(SVC(name), 'Start', 4))).ok) { done++; await run('sc', ['stop', name]); }
  }
  return done > 0;
}

// ---------- Optimize (Safe / Max) ----------
async function apply({ mode, cats }) {
  mode = mode === 'max' ? 'max' : 'safe';
  cats = Array.isArray(cats) ? cats : [];
  const res = { ok: 0, failed: [], notes: [], mode };
  const after = new Set();
  for (const t of selectTweaks(mode, cats)) {
    let good = true;
    if (t.special === 'power') { const pr = await applyPower(mode); good = pr.ok; if (pr.note) res.notes.push(pr.note); }
    else if (t.special === 'gpupref') { const gr = await applyGpuPref(); good = gr.ok; if (gr.note) res.notes.push(gr.note); }
    else if (t.special === 'services') good = await applyServices(t.list);
    else for (const e of t.entries) if (!(await setReg(e)).ok) good = false;
    if (good) { res.ok++; if (t.note) res.notes.push(t.note); if (t.after) after.add(t.after); }
    else res.failed.push(t.label);
  }
  if (after.has('mouse')) await require('./inputs').refreshMouse();
  if (res.failed.length && !(await isAdmin())) res.notes.push('Some tweaks need administrator rights. Start the launcher with "Run as administrator".');
  store.set('applied', { mode, cats, at: Date.now() });
  return res;
}

// ---------- FiveM NET ----------
async function applyDns() {
  const r = await ps(`$n=@(Get-NetAdapter | Where-Object { $_.Status -eq 'Up' -and $_.HardwareInterface } | Select-Object -ExpandProperty Name)
$o=@()
foreach($a in $n){ $cur=@((Get-DnsClientServerAddress -InterfaceAlias $a -AddressFamily IPv4).ServerAddresses); $o+=[pscustomobject]@{name=$a;prev=$cur} }
ConvertTo-Json -InputObject @($o) -Compress -Depth 4
foreach($a in $n){ Set-DnsClientServerAddress -InterfaceAlias $a -ServerAddresses ('1.1.1.1','8.8.8.8') }`);
  let list = [];
  try { list = JSON.parse(r.out.trim().split(/\r?\n/)[0]); } catch {}
  if (!Array.isArray(list) || !list.length) return { ok: false };
  const b = loadBackup();
  if (!b.dns) { b.dns = list.map(x => ({ name: x.name, prev: [].concat(x.prev || []) })); saveBackup(); }
  return { ok: true };
}

async function applyNet(o = {}) {
  const res = { ok: 0, failed: [], notes: [] };
  const step = (label, good) => (good ? res.ok++ : res.failed.push(label));
  if (o.nagle) {
    const q = await run('reg', ['query', IFACES, '/reg:64']);
    const keys = q.out.split(/\r?\n/).map(s => s.trim()).filter(s => /\\\{[0-9A-Fa-f-]+\}$/.test(s));
    let good = keys.length > 0;
    for (const k of keys) for (const e of [D(k, 'TcpAckFrequency', 1), D(k, 'TCPNoDelay', 1), D(k, 'TcpDelAckTicks', 0)]) if (!(await setReg(e)).ok) good = false;
    step('Nagle / Delayed ACK off', good);
  }
  if (o.throttle) step('Network throttling off', (await setReg(D(SP, 'NetworkThrottlingIndex', '0xffffffff'))).ok);
  if (o.tcp) step('TCP auto-tuning normal, RSS on', (await applyTcp()).ok);
  if (o.dns) step('Fast DNS (1.1.1.1 / 8.8.8.8)', (await applyDns()).ok);
  if (o.flush) step('Flush DNS cache', (await run('ipconfig', ['/flushdns'])).ok);
  if (res.failed.length && !(await isAdmin())) res.notes.push('Network tweaks need administrator rights.');
  if (o.nagle) res.notes.push('Nagle / ACK changes apply after a reboot or network reconnect.');
  return res;
}

// ---------- Undo single tweaks (used by the category sliders) ----------
async function revertOne(id) {
  const b = loadBackup(), r = b.reg[id];
  if (!r) return true;
  let ok;
  if (r.existed) ok = (await regSet(r.key, r.name, r.type, r.data)).ok;
  else { await regDel(r.key, r.name); ok = (await regGet(r.key, r.name)) === null; }
  if (ok) { delete b.reg[id]; saveBackup(); }
  return ok;
}
async function revertEntries(entries) { let good = true; for (const e of entries) if (!(await revertOne(`${e.key}|${e.name}`))) good = false; return good; }
async function revertWhere(pred) { let good = true; for (const [id, r] of Object.entries(loadBackup().reg)) if (pred(r) && !(await revertOne(id))) good = false; return good; }
const backupOf = (key, name) => loadBackup().reg[`${key}|${name}`] || null;
async function revertPower() {
  const b = loadBackup(); if (!b.power) return true;
  const r = await run('powercfg', ['/setactive', b.power.prev]);
  if (!r.ok) return false;
  if (b.power.created) await run('powercfg', ['/delete', b.power.created]);
  b.power = null; saveBackup(); return true;
}
// High Performance without our own plan: switch to it and remove the PMPKINS plan if one was made.
async function powerHighOnly() {
  const r = await applyPower('safe'); const b = loadBackup();
  if (r.ok && b.power && b.power.created) { await run('powercfg', ['/delete', b.power.created]); b.power.created = null; saveBackup(); }
  return r;
}
async function revertDns() {
  const b = loadBackup(); if (!b.dns) return true;
  const lines = b.dns.map(d => d.prev.length
    ? `Set-DnsClientServerAddress -InterfaceAlias '${d.name.replace(/'/g, "''")}' -ServerAddresses (${d.prev.map(x => `'${x}'`).join(',')})`
    : `Set-DnsClientServerAddress -InterfaceAlias '${d.name.replace(/'/g, "''")}' -ResetServerAddresses`).join('\n');
  const r = await ps(lines + '\n"done"');
  if (r.ok) { b.dns = null; saveBackup(); }
  return r.ok;
}
async function nagleEntries() {
  const q = await run('reg', ['query', IFACES, '/reg:64']);
  const keys = q.out.split(/\r?\n/).map(s => s.trim()).filter(s => /\\\{[0-9A-Fa-f-]+\}$/.test(s));
  return keys.flatMap(k => [D(k, 'TcpAckFrequency', 1), D(k, 'TCPNoDelay', 1), D(k, 'TcpDelAckTicks', 0)]);
}

// ---------- Restore everything ----------
async function restoreAll() {
  const b = loadBackup();
  let restored = 0, left = 0;
  for (const [id, r] of Object.entries(b.reg)) {
    let ok;
    if (r.existed) ok = (await regSet(r.key, r.name, r.type, r.data)).ok;
    else { await regDel(r.key, r.name); ok = (await regGet(r.key, r.name)) === null; }
    if (ok) { delete b.reg[id]; restored++; } else left++;
  }
  if (b.power) {
    const r = await run('powercfg', ['/setactive', b.power.prev]);
    if (r.ok) { if (b.power.created) await run('powercfg', ['/delete', b.power.created]); b.power = null; restored++; } else left++;
  }
  if (b.dns) {
    const lines = b.dns.map(d => d.prev.length
      ? `Set-DnsClientServerAddress -InterfaceAlias '${d.name.replace(/'/g, "''")}' -ServerAddresses (${d.prev.map(x => `'${x}'`).join(',')})`
      : `Set-DnsClientServerAddress -InterfaceAlias '${d.name.replace(/'/g, "''")}' -ResetServerAddresses`).join('\n');
    const r = await ps(lines + '\n"done"');
    if (r.ok) { b.dns = null; restored++; } else left++;
  }
  restored += await require('./qos').restore();
  saveBackup();
  await require('./inputs').refreshMouse();
  store.set('applied', null);
  store.set('catActive', []);
  return { restored, left };
}

async function getState() {
  return { admin: await isAdmin(), applied: store.get('applied', null), backups: backupCount(), cats: CATS };
}

module.exports = { CATS, TWEAKS, STICKY, mouseEntries, selectTweaks, setReg, apply, applyNet, restoreAll, getState, activeScheme, createdScheme, HIGH_PERF, ULTIMATE,
  D, S, SP, IFACES, UGP, SVC, applyPower, applyGpuPref, applyDns, applyTcp, revertEntries, revertWhere, revertPower, revertDns, powerHighOnly, nagleEntries, backupOf, loadBackup };
