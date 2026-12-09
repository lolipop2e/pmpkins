// Finds installed games for the Game Booster page: Steam, Epic, FiveM, GTA V (Rockstar), Roblox, plus games added by hand.
// Everything is read from local files and the registry; nothing is downloaded.
const fs = require('fs');
const path = require('path');
const { pathToFileURL } = require('url');
const crypto = require('crypto');
const store = require('./store');
const { ps } = require('./exec');
const { regGet } = require('./reg');

const exists = f => { try { return fs.existsSync(f); } catch { return false; } };
const read = f => { try { return fs.readFileSync(f, 'utf8'); } catch { return ''; } };
const url = f => (f && exists(f) ? pathToFileURL(f).href : null);
const vdf = (txt, key) => { const m = txt.match(new RegExp(`"${key}"\\s+"([^"]*)"`, 'i')); return m ? m[1].replace(/\\\\/g, '\\') : ''; };

// Biggest .exe in the game folder (3 levels deep) that is not an installer, crash reporter or anti-cheat.
const SKIP_EXE = /unins|setup|install|crash|report|redist|vcredist|dxsetup|prereq|helper|easyanticheat|eac_|battleye|be_service|cefprocess|update|touchup|dotnet|ue4prereq|launcherhelper/i;
function mainExe(dir) {
  let best = null, seen = 0;
  const walk = (d, depth) => {
    let list; try { list = fs.readdirSync(d, { withFileTypes: true }); } catch { return; }
    for (const e of list) {
      if (++seen > 1500) return;
      const f = path.join(d, e.name);
      if (e.isDirectory()) { if (depth < 3 && !/^(_|\.|redist|directx|support|commonredist|engine)$/i.test(e.name)) walk(f, depth + 1); }
      else if (/\.exe$/i.test(e.name) && !SKIP_EXE.test(e.name)) {
        let size = 0; try { size = fs.statSync(f).size; } catch {}
        if (!best || size > best.size) best = { file: f, size };
      }
    }
  };
  walk(dir, 0);
  return best ? best.file : null;
}

// ---------- Steam ----------
const STEAM_SKIP = /Steamworks|Redistributable|Proton|Steam Linux Runtime|SDK|Dedicated Server|Wallpaper Engine|SteamVR/i;
function steamArt(root, appid) {
  const lc = path.join(root, 'appcache', 'librarycache'), out = {};
  const pick = (k, f) => { if (!out[k] && exists(f)) out[k] = f; };
  pick('hero', path.join(lc, `${appid}_library_hero.jpg`));
  pick('logo', path.join(lc, `${appid}_logo.png`));
  pick('cover', path.join(lc, `${appid}_library_600x900.jpg`));
  pick('icon', path.join(lc, `${appid}_icon.jpg`));
  // Newer Steam keeps art in librarycache/<appid>/ (sometimes one more folder deep, icon has a hash name).
  const scan = (d, depth) => {
    let list; try { list = fs.readdirSync(d, { withFileTypes: true }); } catch { return; }
    for (const e of list) {
      const f = path.join(d, e.name);
      if (e.isDirectory()) { if (depth < 1) scan(f, depth + 1); continue; }
      if (/^library_hero\.(jpg|png)$/i.test(e.name)) pick('hero', f);
      else if (/^logo\.png$/i.test(e.name)) pick('logo', f);
      else if (/^library_600x900\.(jpg|png)$/i.test(e.name)) pick('cover', f);
      else if (/^header\.jpg$/i.test(e.name)) pick('header', f);
      else if (/^[0-9a-f]{40}\.jpg$/i.test(e.name)) pick('icon', f);
    }
  };
  scan(path.join(lc, String(appid)), 0);
  return out;
}
async function steamGames() {
  const reg = await regGet('HKCU\\Software\\Valve\\Steam', 'SteamPath');
  const root = reg ? path.normalize(reg.data) : path.join(process.env['ProgramFiles(x86)'] || 'C:\\Program Files (x86)', 'Steam');
  if (!exists(root)) return [];
  const libs = new Set([path.join(root, 'steamapps')]);
  const lf = read(path.join(root, 'steamapps', 'libraryfolders.vdf'));
  for (const m of lf.matchAll(/"path"\s+"([^"]+)"/gi)) libs.add(path.join(m[1].replace(/\\\\/g, '\\'), 'steamapps'));
  const out = [];
  for (const lib of libs) {
    let files; try { files = fs.readdirSync(lib).filter(f => /^appmanifest_\d+\.acf$/i.test(f)); } catch { continue; }
    for (const f of files) {
      const txt = read(path.join(lib, f)), appid = vdf(txt, 'appid'), name = vdf(txt, 'name'), dir = vdf(txt, 'installdir');
      if (!appid || !name || appid === '228980' || STEAM_SKIP.test(name)) continue;
      const full = path.join(lib, 'common', dir);
      if (!exists(full)) continue;
      const art = steamArt(root, appid);
      out.push({ id: 'steam-' + appid, name, source: 'Steam', dir: full, exe: null, launch: `steam://rungameid/${appid}`, art });
    }
  }
  return out;
}

// ---------- Epic Games ----------
function epicGames() {
  const dir = path.join(process.env.ProgramData || 'C:\\ProgramData', 'Epic', 'EpicGamesLauncher', 'Data', 'Manifests');
  let files; try { files = fs.readdirSync(dir).filter(f => /\.item$/i.test(f)); } catch { return []; }
  const out = [];
  for (const f of files) {
    let j; try { j = JSON.parse(read(path.join(dir, f))); } catch { continue; }
    if (!j || !j.DisplayName || !j.InstallLocation || (j.AppCategories || []).some(c => /plugins|engines/i.test(c))) continue;
    if (!exists(j.InstallLocation)) continue;
    const exe = j.LaunchExecutable ? path.join(j.InstallLocation, j.LaunchExecutable) : null;
    const id = [j.CatalogNamespace, j.CatalogItemId, j.AppName].map(encodeURIComponent).join('%3A');
    out.push({ id: 'epic-' + j.AppName, name: j.DisplayName, source: 'Epic', dir: j.InstallLocation, exe: exe && exists(exe) ? exe : null, launch: `com.epicgames.launcher://apps/${id}?action=launch&silent=true`, art: {} });
  }
  return out;
}

// ---------- FiveM, GTA V, Roblox ----------
async function knownGames() {
  const out = [], env = process.env;
  const fivem = env.LOCALAPPDATA && path.join(env.LOCALAPPDATA, 'FiveM', 'FiveM.exe');
  if (fivem && exists(fivem)) out.push({ id: 'fivem', name: 'FiveM', source: 'Cfx.re', dir: path.dirname(fivem), exe: fivem, launch: null, art: {}, procs: ['FiveM*GTAProcess.exe'] });
  const r = await regGet('HKLM\\SOFTWARE\\WOW6432Node\\Rockstar Games\\Grand Theft Auto V', 'InstallFolder');
  const gta = r && path.join(r.data, 'PlayGTAV.exe');
  if (gta && exists(gta)) out.push({ id: 'gtav', name: 'Grand Theft Auto V', source: 'Rockstar', dir: r.data, exe: gta, launch: null, art: {}, procs: ['GTA5.exe'] });
  const rl = await regGet('HKLM\\SOFTWARE\\WOW6432Node\\Rockstar Games\\Launcher', 'InstallFolder');
  const rle = rl && path.join(rl.data, 'Launcher.exe');
  if (rle && exists(rle)) out.push({ id: 'rockstar', name: 'Rockstar Games Launcher', source: 'Rockstar', dir: rl.data, exe: rle, launch: null, art: {}, launcherApp: true });
  const rbx = [];
  for (const base of [env.LOCALAPPDATA && path.join(env.LOCALAPPDATA, 'Roblox'), env['ProgramFiles(x86)'] && path.join(env['ProgramFiles(x86)'], 'Roblox'), env.ProgramFiles && path.join(env.ProgramFiles, 'Roblox'),
    env.LOCALAPPDATA && path.join(env.LOCALAPPDATA, 'Bloxstrap'), env.LOCALAPPDATA && path.join(env.LOCALAPPDATA, 'Fishstrap')]) {
    if (!base) continue;
    try { for (const d of fs.readdirSync(path.join(base, 'Versions'))) { const f = path.join(base, 'Versions', d, 'RobloxPlayerBeta.exe'); if (exists(f)) rbx.push(f); } } catch {}
  }
  const v = rbx.sort((a, b) => { try { return fs.statSync(b).mtimeMs - fs.statSync(a).mtimeMs; } catch { return 0; } })[0];
  if (v) out.push({ id: 'roblox', name: 'Roblox', source: 'Roblox', dir: path.dirname(v), exe: v, launch: null, art: {}, procs: ['RobloxPlayerBeta.exe'] });
  return out;
}

const customs = () => store.get('libCustom', []).filter(g => g && g.exe);
function customGames() {
  return customs().filter(g => exists(g.exe)).map(g => ({ id: 'custom-' + g.exe.toLowerCase().replace(/[^a-z0-9]/g, '').slice(-40), name: g.name, source: 'Added', dir: path.dirname(g.exe), exe: g.exe, launch: null, art: {}, custom: true }));
}

let cache = null, cacheAt = 0;
async function list(force) {
  if (!force && cache && Date.now() - cacheAt < 60000) return cache;
  const all = [];
  for (const fn of [knownGames, steamGames, async () => epicGames(), async () => customGames()]) { try { all.push(...await fn()); } catch {} }
  for (const g of all) {
    if (!g.exe && g.dir) g.exe = mainExe(g.dir);
    if (!g.procs) g.procs = g.exe ? [path.basename(g.exe)] : [];
  }
  // Same game twice (found automatically and added by hand): keep the first one.
  const seen = new Set();
  cache = all.filter(g => {
    const keys = [g.name.toLowerCase(), g.exe && g.exe.toLowerCase(), g.procs[0] && 'p:' + g.procs[0].toLowerCase()].filter(Boolean);
    if (keys.some(k => seen.has(k))) return false; keys.forEach(k => seen.add(k)); return true;
  });
  cacheAt = Date.now();
  return cache;
}
// Data sent to the window: file paths become file:// URLs for the art.
const forUi = g => ({ id: g.id, name: g.name, source: g.source, dir: g.dir, exe: g.exe, procs: g.procs, custom: !!g.custom, launcherApp: !!g.launcherApp,
  hero: url(g.art.hero || g.art.header), logo: url(g.art.logo), cover: url(g.art.cover), icon: url(g.art.icon) });

async function find(id) { return (await list()).find(g => g.id === id) || (await list(true)).find(g => g.id === id) || null; }
function addCustom(exe, name) {
  const l = customs().filter(g => g.exe.toLowerCase() !== exe.toLowerCase());
  l.push({ exe, name: name || path.basename(exe, '.exe') }); store.set('libCustom', l); cache = null;
}
function removeCustom(exe) { store.set('libCustom', customs().filter(g => g.exe.toLowerCase() !== String(exe).toLowerCase())); cache = null; }

// ---------- Game icons ----------
// Read straight from the .exe (user32 PrivateExtractIcons at 128 px, falling back to ExtractAssociatedIcon), saved once as PNG
// in the launcher's data folder, so the next start needs no work at all. One PowerShell call handles every missing icon.
const iconFile = exe => store.file(path.join('icons', crypto.createHash('sha1').update(String(exe).toLowerCase()).digest('hex').slice(0, 16) + '.png'));
const iconUrl = exe => { const f = iconFile(exe); try { return pathToFileURL(f).href + '?v=' + (fs.statSync(f).mtimeMs | 0); } catch { return null; } };
const ICON_PS = (listFile) => `$l = Get-Content -Raw -Encoding UTF8 -LiteralPath '${listFile.replace(/'/g, "''")}' | ConvertFrom-Json
Add-Type -AssemblyName System.Drawing
Add-Type -TypeDefinition 'using System;using System.Runtime.InteropServices;public class PmIco{[DllImport("user32.dll",CharSet=CharSet.Unicode)]public static extern uint PrivateExtractIcons(string f,int i,int cx,int cy,IntPtr[] h,uint[] id,uint n,uint fl);[DllImport("user32.dll")]public static extern bool DestroyIcon(IntPtr h);}'
$out=@()
foreach($x in @($l)){
  $desc=''
  try { $vi=(Get-Item -LiteralPath $x.exe).VersionInfo; if($vi.FileDescription){ $desc=$vi.FileDescription } elseif($vi.ProductName){ $desc=$vi.ProductName } } catch {}
  $ok=$false
  if($x.dest){
    try {
      $h=New-Object IntPtr[] 1; $id=New-Object UInt32[] 1
      $n=[PmIco]::PrivateExtractIcons($x.exe,0,128,128,$h,$id,1,0)
      if($n -ge 1 -and $h[0] -ne [IntPtr]::Zero){ $ic=[System.Drawing.Icon]::FromHandle($h[0]); $b=$ic.ToBitmap(); $b.Save($x.dest,[System.Drawing.Imaging.ImageFormat]::Png); $b.Dispose(); [void][PmIco]::DestroyIcon($h[0]); $ok=$true }
    } catch {}
    if(-not $ok){ try { $ic=[System.Drawing.Icon]::ExtractAssociatedIcon($x.exe); $b=$ic.ToBitmap(); $b.Save($x.dest,[System.Drawing.Imaging.ImageFormat]::Png); $b.Dispose(); $ok=$true } catch {} }
  }
  $out+=[pscustomobject]@{ exe=[string]$x.exe; desc=[string]$desc; ok=$ok }
}
ConvertTo-Json -Compress -InputObject @($out)`;

let iconBusy = null;
// Makes sure the icons of these games exist on disk. Returns { icons: {id: url}, renamed }.
async function prepareIcons(games) {
  while (iconBusy) await iconBusy;
  let done; iconBusy = new Promise(r => { done = r; });
  try {
    const base = n => path.basename(n, path.extname(n)).toLowerCase();
    const plainNamed = g => g.custom && g.exe && g.name.toLowerCase() === base(g.exe);
    const todo = games.filter(g => g.exe && (!exists(iconFile(g.exe)) || plainNamed(g)));
    let renamed = false;
    if (todo.length && process.platform === 'win32') {
      fs.mkdirSync(path.dirname(iconFile('x')), { recursive: true });
      const listFile = store.file('icons-todo.json');
      fs.writeFileSync(listFile, JSON.stringify(todo.map(g => ({ exe: g.exe, dest: exists(iconFile(g.exe)) ? '' : iconFile(g.exe) }))), 'utf8');
      const r = await ps(ICON_PS(listFile), { timeout: 30000 });
      try { fs.unlinkSync(listFile); } catch {}
      let res = []; try { res = [].concat(JSON.parse(r.out.trim().split(/\r?\n/).pop()) || []); } catch {}
      // Games added by hand get their real name ("RobloxPlayerBeta" -> "Roblox") from the program's description.
      const list = customs(); let changed = false;
      for (const x of res) {
        const d = String(x.desc || '').trim();
        if (!d || d.length > 60) continue;
        const c = list.find(g => g.exe.toLowerCase() === String(x.exe).toLowerCase());
        if (c && c.name.toLowerCase() === base(c.exe) && c.name !== d) { c.name = d; changed = true; }
      }
      if (changed) { store.set('libCustom', list); cache = null; renamed = true; }
    }
    const icons = {};
    for (const g of games) icons[g.id] = g.exe ? iconUrl(g.exe) : null;
    return { icons, renamed };
  } finally { iconBusy = null; done(); }
}

module.exports = { list, find, forUi, addCustom, removeCustom, mainExe, prepareIcons };
