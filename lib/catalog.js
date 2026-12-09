// Tweak catalog for the category pages (CPU, GPU, Network, ...).
// Every item can be turned on and off on its own: the original value is saved the first time it is changed,
// and turning the item off puts exactly that value back. The 0-100% slider of a category turns on the first N items
// (they are ordered from safest to strongest).
const store = require('./store');
const { run } = require('./exec');
const { regGet } = require('./reg');
const T = require('./tweaks');
const { D, S, SP } = T;

const MOUSE = 'HKCU\\Control Panel\\Mouse';
const ACC = 'HKCU\\Control Panel\\Accessibility';
const EXPL = 'HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Explorer';
const GCS = 'HKCU\\System\\GameConfigStore';
const FS = 'HKLM\\SYSTEM\\CurrentControlSet\\Control\\FileSystem';
const KBD = 'HKCU\\Control Panel\\Keyboard';

// kind: reg (registry entries), svc (Windows services set to Disabled), power, gpupref, nagle, dns
const CATS = [
  { id: 'cpu', label: 'CPU', icon: 'cpu', desc: 'Power plan, boost and how Windows shares CPU time', items: [
    { id: 'cpu-throttle', label: 'Power throttling off', desc: 'Windows stops slowing down apps it thinks are in the background', kind: 'reg', entries: [D('HKLM\\SYSTEM\\CurrentControlSet\\Control\\Power\\PowerThrottling', 'PowerThrottlingOff', 1)] },
    { id: 'power-high', label: 'High Performance power plan', desc: 'CPU stays at full clock instead of saving power', kind: 'power' },
    { id: 'cpu-prio', label: 'Foreground priority boost', desc: 'The window in front gets CPU time first (Win32PrioritySeparation 38)', kind: 'reg', entries: [D('HKLM\\SYSTEM\\CurrentControlSet\\Control\\PriorityControl', 'Win32PrioritySeparation', 38)] },
    { id: 'cpu-resp', label: 'System responsiveness 0%', desc: 'Nothing is held back for background media tasks', kind: 'reg', entries: [D(SP, 'SystemResponsiveness', 0)] },
    { id: 'power-max', label: 'PMPKINS Extreme power plan', desc: 'Ultimate Performance base: boost Aggressive, EPP 0, no core parking, PCIe / USB / Wi-Fi power saving off', kind: 'power' }
  ] },
  { id: 'gpu', label: 'GPU', icon: 'gpu', desc: 'Scheduling and priority for the graphics card', items: [
    { id: 'gpu-games', label: 'GPU priority for games', desc: 'Games get GPU priority 8, CPU priority 6, scheduling High', kind: 'reg', entries: [D(SP + '\\Tasks\\Games', 'GPU Priority', 8), D(SP + '\\Tasks\\Games', 'Priority', 6), S(SP + '\\Tasks\\Games', 'Scheduling Category', 'High'), S(SP + '\\Tasks\\Games', 'SFIO Priority', 'High')] },
    { id: 'gpu-pref', label: 'FiveM / GTA V on the fast GPU', desc: 'Per-app high-performance GPU (matters on laptops with two GPUs)', kind: 'gpupref' },
    { id: 'gpu-hags', label: 'Hardware-accelerated GPU scheduling', desc: 'The GPU manages its own memory queue. Needs a reboot', kind: 'reg', reboot: true, entries: [D('HKLM\\SYSTEM\\CurrentControlSet\\Control\\GraphicsDrivers', 'HwSchMode', 2)] },
    { id: 'gpu-mpo', label: 'Multiplane Overlay (MPO) off', desc: 'Fixes flicker and stutter on some drivers. Needs a reboot', kind: 'reg', reboot: true, entries: [D('HKLM\\SOFTWARE\\Microsoft\\Windows\\Dwm', 'OverlayTestMode', 5)] }
  ] },
  { id: 'net', label: 'Network', icon: 'net', desc: 'Lower ping and fewer network hiccups', items: [
    { id: 'net-throttle', label: 'Network throttling off', desc: 'Windows stops limiting network traffic while media plays', kind: 'reg', entries: [D(SP, 'NetworkThrottlingIndex', '0xffffffff')] },
    { id: 'net-do', label: 'Delivery Optimization off', desc: 'Windows Update stops uploading to other PCs', kind: 'reg', entries: [D('HKLM\\SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\DeliveryOptimization\\Config', 'DODownloadMode', 0)] },
    { id: 'net-nagle', label: 'Nagle / Delayed ACK off', desc: 'TCP packets are sent at once. Applies after reconnect or reboot', kind: 'nagle', reboot: true },
    { id: 'net-dns', label: 'Fast DNS (1.1.1.1 / 8.8.8.8)', desc: 'Cloudflare + Google DNS on active adapters', kind: 'dns' }
  ] },
  { id: 'mem', label: 'Memory', icon: 'ram', desc: 'Free RAM by stopping things that sit in the background', items: [
    { id: 'mem-bgapps', label: 'Background apps off', desc: 'Store apps can no longer run in the background', kind: 'reg', entries: [D('HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\BackgroundAccessApplications', 'GlobalUserDisabled', 1), D('HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Search', 'BackgroundAppGlobalToggle', 0)] },
    { id: 'mem-sysmain', label: 'SysMain (Superfetch) off', desc: 'Stops Windows preloading apps into RAM', kind: 'svc', list: ['SysMain'], reboot: true },
    { id: 'mem-diet', label: 'RAM diet services off', desc: 'Search indexer, location, Phone Link, hotspot, Wallet and more (about 100-400 MB)', kind: 'svc', reboot: true, list: ['WSearch', 'DoSvc', 'CDPSvc', 'lfsvc', 'PhoneSvc', 'RetailDemo', 'WMPNetworkSvc', 'wisvc', 'icssvc', 'WalletService', 'SmsRouter', 'AJRouter', 'TrkWks', 'PcaSvc'] }
  ] },
  { id: 'svc', label: 'Service', icon: 'svc', desc: 'Windows services you do not need for gaming', items: [
    { id: 'svc-telemetry', label: 'Telemetry and error reports off', desc: 'DiagTrack, dmwappushservice, WerSvc', kind: 'svc', list: ['DiagTrack', 'dmwappushservice', 'WerSvc'] },
    { id: 'svc-misc', label: 'Maps and Fax off', desc: 'MapsBroker, Fax', kind: 'svc', list: ['MapsBroker', 'Fax'] },
    { id: 'svc-xbox', label: 'Xbox services off', desc: 'Xbox app / Game Pass sign-in stops working', kind: 'svc', list: ['XblAuthManager', 'XblGameSave', 'XboxNetApiSvc', 'XboxGipSvc'] }
  ] },
  { id: 'win', label: 'Windows Tweaks', icon: 'win', desc: 'Game Mode, capture and visual effects', items: [
    { id: 'win-gamemode', label: 'Game Mode on', desc: 'Windows gives games priority and pauses updates', kind: 'reg', entries: [D('HKCU\\Software\\Microsoft\\GameBar', 'AllowAutoGameMode', 1), D('HKCU\\Software\\Microsoft\\GameBar', 'AutoGameModeEnabled', 1)] },
    { id: 'win-dvr', label: 'Game DVR capture off', desc: 'No background recording by the Xbox Game Bar', kind: 'reg', entries: [D(GCS, 'GameDVR_Enabled', 0), D('HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\GameDVR', 'AppCaptureEnabled', 0), D('HKLM\\SOFTWARE\\Policies\\Microsoft\\Windows\\GameDVR', 'AllowGameDVR', 0)] },
    { id: 'win-fso', label: 'Fullscreen optimizations off', desc: 'Real exclusive fullscreen for every game', kind: 'reg', entries: [D(GCS, 'GameDVR_FSEBehaviorMode', 2), D(GCS, 'GameDVR_HonorUserFSEBehaviorMode', 1), D(GCS, 'GameDVR_DXGIHonorFSEWindowsCompatible', 1), D(GCS, 'GameDVR_EFSEFeatureFlags', 0)] },
    { id: 'win-transp', label: 'Transparency effects off', desc: 'Less work for the desktop compositor', kind: 'reg', entries: [D('HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Themes\\Personalize', 'EnableTransparency', 0)] },
    { id: 'win-anim', label: 'Animations and shadows off', desc: 'Visual effects set to performance. Applies after sign-out', kind: 'reg', reboot: true, entries: [D(EXPL + '\\VisualEffects', 'VisualFXSetting', 2), S('HKCU\\Control Panel\\Desktop\\WindowMetrics', 'MinAnimate', '0'), D(EXPL + '\\Advanced', 'TaskbarAnimations', 0), D(EXPL + '\\Advanced', 'ListviewAlphaSelect', 0), D(EXPL + '\\Advanced', 'ListviewShadow', 0), D('HKCU\\Software\\Microsoft\\Windows\\DWM', 'EnableAeroPeek', 0)] }
  ] },
  { id: 'disk', label: 'SSD / HDD', icon: 'disk', desc: 'Less disk writes for every file access', items: [
    { id: 'disk-lastaccess', label: 'Last-access time updates off', desc: 'NTFS stops writing a timestamp every time a file is read', kind: 'reg', entries: [D(FS, 'NtfsDisableLastAccessUpdate', '0x80000001')] },
    { id: 'disk-8dot3', label: '8.3 short names off', desc: 'New files no longer get an extra DOS-style name', kind: 'reg', entries: [D(FS, 'NtfsDisable8dot3NameCreation', 1)] }
  ] },
  { id: 'input', label: 'Input Lag', icon: 'input', desc: 'Raw mouse and fast keyboard', items: [
    { id: 'in-accel', label: 'Mouse acceleration off (1:1)', desc: 'Enhance Pointer Precision off, applied instantly', kind: 'reg', after: 'mouse', entries: [S(MOUSE, 'MouseSpeed', '0'), S(MOUSE, 'MouseThreshold1', '0'), S(MOUSE, 'MouseThreshold2', '0')] },
    { id: 'in-sticky', label: 'Sticky / Filter keys popups off', desc: 'Shift x5 no longer throws you out of the game', kind: 'reg', entries: [S(ACC + '\\StickyKeys', 'Flags', '506'), S(ACC + '\\ToggleKeys', 'Flags', '58'), S(ACC + '\\Keyboard Response', 'Flags', '122')] },
    { id: 'in-kbd', label: 'Fastest key repeat', desc: 'Shortest repeat delay, highest repeat speed', kind: 'reg', after: 'kbd', entries: [S(KBD, 'KeyboardDelay', '0'), S(KBD, 'KeyboardSpeed', '31')] }
  ] }
];
const ITEMS = new Map(CATS.flatMap(c => c.items.map(i => [i.id, { ...i, cat: c.id }])));
const ORDER = [...ITEMS.keys()];

// MAX FPS preset: what the old "MAX" input / power / game / background selection did.
const PRESET = ['cpu-throttle', 'power-high', 'cpu-prio', 'cpu-resp', 'power-max', 'gpu-games', 'gpu-pref', 'gpu-hags', 'gpu-mpo',
  'net-throttle', 'net-do', 'mem-bgapps', 'win-gamemode', 'win-dvr', 'win-fso', 'in-accel', 'in-sticky'];

const getActive = () => (store.get('catActive', []) || []).filter(id => ITEMS.has(id));
const saveActive = set => store.set('catActive', ORDER.filter(id => set.has(id)));

const SVC_KEY = n => T.SVC(n);
async function svcOff(list) {
  let done = 0;
  for (const n of list) {
    if (!(await regGet(SVC_KEY(n), 'Start'))) continue;   // service not on this PC
    if ((await T.setReg(D(SVC_KEY(n), 'Start', 4))).ok) { done++; await run('sc', ['stop', n]); }
  }
  return done > 0;
}
async function svcBack(list) {
  let good = true;
  for (const n of list) {
    const b = T.backupOf(SVC_KEY(n), 'Start');
    if (!b) continue;
    if (!(await T.revertEntries([D(SVC_KEY(n), 'Start', 4)]))) { good = false; continue; }
    if (b.existed && /0x2$/i.test(String(b.data))) await run('sc', ['start', n]);   // it was Automatic: start it again now
  }
  return good;
}

async function afterInput(kind) {
  const inputs = require('./inputs');
  if (kind === 'mouse') await inputs.refreshMouse();
  if (kind === 'kbd' && inputs.refreshKeyboard) await inputs.refreshKeyboard();
}

async function turnOn(it, res) {
  switch (it.kind) {
    case 'reg': { let good = true; for (const e of it.entries) if (!(await T.setReg(e)).ok) good = false; if (it.after) await afterInput(it.after); return good; }
    case 'svc': return svcOff(it.list);
    case 'gpupref': { const r = await T.applyGpuPref(); if (r.note) res.notes.push(r.note); return r.ok; }
    case 'nagle': { const es = await T.nagleEntries(); let good = es.length > 0; for (const e of es) if (!(await T.setReg(e)).ok) good = false; return good; }
    case 'dns': return (await T.applyDns()).ok;
  }
  return false;
}
async function turnOff(it) {
  switch (it.kind) {
    case 'reg': { const ok = await T.revertEntries(it.entries); if (it.after) await afterInput(it.after); return ok; }
    case 'svc': return svcBack(it.list);
    case 'gpupref': return T.revertWhere(r => r.key === T.UGP);
    case 'nagle': return T.revertWhere(r => r.key.startsWith(T.IFACES) && /^(TcpAckFrequency|TCPNoDelay|TcpDelAckTicks)$/i.test(r.name));
    case 'dns': return T.revertDns();
  }
  return false;
}

let busy = false;
// Makes the active set equal to `want` (array of item ids). Only the difference is changed.
async function setActive(want, onStep) {
  if (busy) return { ok: false, message: 'Still applying the last change, wait a moment.' };
  busy = true;
  try {
    const cur = new Set(getActive()), next = new Set((Array.isArray(want) ? want : []).filter(id => ITEMS.has(id)));
    const res = { ok: true, on: 0, off: 0, failed: [], notes: [], reboot: false };
    const off = ORDER.filter(id => cur.has(id) && !next.has(id) && ITEMS.get(id).kind !== 'power');
    const on = ORDER.filter(id => !cur.has(id) && next.has(id) && ITEMS.get(id).kind !== 'power');
    const total = off.length + on.length + 1; let n = 0;
    const step = label => onStep && onStep({ pct: Math.round(++n / total * 100), label });

    for (const id of off) { const it = ITEMS.get(id); step('Undo: ' + it.label); if (await turnOff(it)) { cur.delete(id); res.off++; } else res.failed.push(it.label); saveActive(cur); }
    for (const id of on) { const it = ITEMS.get(id); step(it.label); if (await turnOn(it, res)) { cur.add(id); res.on++; if (it.reboot) res.reboot = true; } else res.failed.push(it.label); saveActive(cur); }

    // Power plan: one decision for both power items.
    const curP = cur.has('power-max') ? 'max' : cur.has('power-high') ? 'high' : 'none';
    const wantP = next.has('power-max') ? 'max' : next.has('power-high') ? 'high' : 'none';
    step('Power plan');
    if (curP !== wantP) {
      let r;
      if (wantP === 'none') r = { ok: await T.revertPower() };
      else if (wantP === 'high') r = await T.powerHighOnly();
      else r = await T.applyPower('max');
      if (r.note) res.notes.push(r.note);
      if (r.ok) { cur.delete('power-high'); cur.delete('power-max'); if (wantP !== 'none') cur.add('power-high'); if (wantP === 'max') cur.add('power-max'); res[wantP === 'none' || (curP === 'max' && wantP === 'high') ? 'off' : 'on']++; }
      else res.failed.push('Power plan');
      saveActive(cur);
    }
    if (res.failed.length) { res.ok = false; if (!(await require('./exec').isAdmin())) res.notes.push('Some tweaks need administrator rights.'); }
    if (res.reboot) res.notes.push('Some changes finish after a reboot.');
    res.active = ORDER.filter(id => cur.has(id));
    res.message = `${res.on} turned on, ${res.off} turned off${res.failed.length ? `, ${res.failed.length} failed: ${res.failed.join(', ')}` : ''}.` + (res.notes.length ? ' ' + [...new Set(res.notes)].join(' ') : '');
    return res;
  } finally { busy = false; }
}

// Plain data for the UI (no registry details).
function describe() {
  return { cats: CATS.map(c => ({ id: c.id, label: c.label, icon: c.icon, desc: c.desc, items: c.items.map(i => ({ id: i.id, label: i.label, desc: i.desc, reboot: !!i.reboot })) })), active: getActive(), preset: PRESET };
}

module.exports = { CATS, ITEMS, ORDER, PRESET, describe, getActive, setActive };
