# PMPKINS Launcher 0.8.1

FiveM launcher + Windows optimizer + gaming tools. Windows 10 and 11 (64-bit).

## For players (no Node.js needed)
Run `PMPKINS-Launcher-Setup-0.3.0.exe`. It installs in seconds, adds a desktop shortcut and opens the launcher. The app asks for administrator rights on start (needed for network, GPU and power tweaks).

## Getting the .exe (one time, by whoever builds it)
1. **Any Windows PC:** install Node.js LTS, double-click `Build_Installer.bat`. The installer appears in `dist/`.
2. **No Node.js at all:** push this folder to GitHub, open Actions > "Build Windows installer" > Run workflow, download the .exe from the artifacts.

Development: `npm install`, then `npm start` from an Administrator terminal.

## What's inside
- **Optimize:** SAFE / MAX presets for input, power, game/GPU, network, background, visual. Every original value is saved first; **Restore defaults** puts everything back (registry, power plan, DNS).
- **FiveM NET:** Nagle/Delayed ACK, network throttling, fast DNS, DNS flush. **Mouse:** pointer speed + 1:1 mode, applied instantly. **Graphic boost:** edits your GTA V / FiveM settings file (backup kept).
- **Games + Live Boost:** while a listed game runs: game priority High, busy background apps lowered, optional core limits, power plan switch, RAM trim, timer request, no-sleep. Everything is restored when the game closes or Live Boost stops.
- **Launcher:** quick connect, recent, saved servers with live status, Cfx join codes, optional auto Live Boost.
- **Sound (new in 0.6):** realtime Windows volume mixer. Pick the output (headphones/speakers) and the microphone, set master and mic volume, mute, and see + change the volume of every app (Steam, Discord, Chrome, games...) with live level meters. Changes made in Windows show up here within ~60 ms, and slider moves apply instantly. Mouse wheel over a slider = +/-2.
- **Tools:** Editor (view + trim clips), Crosshair overlay, Vitals overlay + live readout (GPU works on AMD/NVIDIA/Intel), Timer resolution, Keyboost, ID lookup, Appearance.

## Honest notes
- Not included: screen recording and SOCD cleaner. Both need low-level capture/keyboard hooks and are risky to ship untested.
- Overlays work in Borderless Windowed, not exclusive fullscreen. Some servers ban overlays; check their rules.
- Nagle/ACK affects TCP only; FiveM gameplay is mostly UDP, so expect small gains. GPU scheduling needs a reboot. Timer resolution only affects other programs with the Windows 11 global option (reboot).
- This build was checked for syntax and its pure logic, but it has not been run on a real Windows PC yet.

## 0.5 UI redesign
- New sidebar layout: Dashboard, Play, Optimize (Windows / Network / Input / Graphics), Game Boost, Tools (Crosshair / Vitals / Clips / Timer / ID lookup), Settings.
- Dashboard shows CPU, RAM and GPU as realtime gauges with a small history line. Polling runs only while the Dashboard (or Game Boost / Vitals) is on screen and the window is visible, so nothing runs in the background or while you game.
- No blur, no shadows, no looping animation; console is a hidden drawer (button in the title bar).

## 0.6 Sound page
- Uses Windows Core Audio (WASAPI) through one helper process that only polls while the Sound page is on screen (it sleeps 45 s after you leave, then closes). First open compiles the helper (about 1-2 s); after that it is instant.
- Switching a device sets it as default for all roles (same as Windows Sound settings). Per-app output device routing is not included.
- "Live mic level" opens a read-only capture stream so the mic bar can move; Windows may list PowerShell as using the mic while the page is open. Turn it off if you do not want that.
- Like the rest of 0.5, this was syntax-checked but not run on a real Windows PC. If the Sound page shows an error, open the console (title bar button) and send the message.

## 0.7 FPS options
- **Game Boost > Pin game to first CCD** (dual-CCD Ryzen, 12+ cores): the game runs on cores 0-15 (CCD 0) of a 32-thread chip. With Smart affinity also on, background apps are moved to CCD 1. Off by default and undone when Live Boost stops. It can help or hurt: compare FPS in the same busy spot with it on and off.
- **Optimize > Graphics > Also lower crowd and distance**: lowers population density, ped/vehicle variety, extended distance scaling and LOD bias in your GTA/FiveM settings file (original is saved, RESTORE puts it back). Close FiveM first.
- **Optimize > Windows**: new SAFE tweak "Fullscreen optimizations off (global)", new MAX tweak "Multiplane Overlay (MPO) off" (reboot needed). Restore defaults undoes both.
- Not in the launcher because it cannot be done from Windows: RAM speed/timings, Curve Optimizer and other BIOS values.

## 0.7.1
- Optimize > Windows now also includes (from the KernelOS low-latency profile): Win32PrioritySeparation 38, power throttling off, Game DVR policy off (SAFE), and System responsiveness 0% (MAX, was 10%). All are backed up first and undone by Restore defaults.

## 0.7.2
- Dashboard: **MAX FPS PRESET** button. Applies MAX tweaks for input, power, game/GPU, network and background apps, turns Live Boost on, and lowers crowd/distance in your game settings (skipped with a note if FiveM is open). Services and visual effects are not touched. Pin-to-CCD stays off until you test it. Memory integrity (VBS/HVCI) is not changed: check `msinfo32` and turn it off yourself if it shows Running.

## 0.7.3
- **Optimize > Graphics:** V-Sync is now always turned off by FPS Boost. New **Ultra low** option: shader quality and anisotropic filtering to minimum, HD streaming off, shorter shadow distance (original file is saved, RESTORE puts it back).
- **Optimize > Windows (MAX, Game & GPU):** FiveM / GTA V are set to the high-performance GPU (per-app Windows graphics preference). Backed up and undone by Restore defaults. If no game program is found yet, start FiveM once and apply again.
- **MAX FPS PRESET** now also uses Ultra low graphics and the GPU preference.
- Still not touched on purpose: Memory integrity (VBS/HVCI), CPU security mitigations, Defender. They give FPS but lower security, so turn them off yourself only if you accept that.
- **MAX FPS PRESET on dual-CCD Ryzen (24+ threads, e.g. 9950X3D):** turns on Pin game to first CCD and Smart affinity automatically. Turn them off in Game Boost if FPS in the same spot is lower.
- **Ryzen X3D / 9950X3D2:** the launcher recognizes X3D and X3D2 by CPU name (the CCD pin log says which). The MAX power plan is always Ultimate Performance based: boost Aggressive, EPP 0, min/max 100%, no core parking, PCIe link power off, USB selective suspend off. Because parking is off, Windows no longer keeps games on one CCD for you, so keep Pin game to first CCD on (the preset does this for dual-CCD Ryzen). Restore defaults removes the plan and brings back your old one.
- **Restart PC button** on the Dashboard: confirms, then restarts Windows after a 10 second countdown. Click it again during the countdown to cancel.
- **PMPKINS Extreme power plan (MAX):** our own copy of Ultimate Performance with more settings: boost Aggressive + policy 100, EPP 0, min/max 100%, no core parking, active cooling, PCIe ASPM / disk / USB selective suspend / USB 3 link / Wi-Fi power saving off. An existing PMPKINS plan is renamed and updated when you apply MAX again.
- **Lower memory use:** fewer Chromium background features (spare renderer, translate, hints), one shared renderer for the window and overlays, small JS heap with no optimizing JIT, and the launcher frees memory every 4 minutes and when you close the window. Closing the window (not minimizing) frees the most; Live Boost and overlays keep running from the tray.
- **Network:** Network throttling off now lives only in the Network tab (removed from the Windows tab's NETWORK group). **QoS pie3** added: DSCP 17, outbound throttle 700 KBps, game FiveM_b3889_GTAProcess.exe (same as pie). Each policy now has its own DSCP and throttle in `src/lib/qos.js`.
- **QoS pie4** added next to pie3: same DSCP 17 / 700 KBps, for FiveM_b3258_GTAProcess.exe (pie3 = b3889, pie4 = b3258, mirroring pie and pie2).
- The NETWORK group is gone from the Windows tab. Its TCP auto-tuning / RSS tweak moved to the Network tab as **TCP defaults** (ticked by default, applied with that tab's APPLY). The MAX FPS preset no longer touches TCP.

## 0.7.5 Clip trimming made easy
- Trim bar under the video: drag the blue handles to set start and end, click the bar to jump. The video shows the frame while you drag.
- "Set start here" / "Set end here" (or press I / O while playing), Preview plays only the selected part, Reset selects the whole clip.
- Start/End boxes accept 1:23.5 or plain seconds. Exact cut is on by default; turn it off for an instant cut that may start early.
- Exports keep every audio track, never overwrite an earlier export, and no longer leave empty 0 MB files.

## 0.8.0 New look + category tweaks
- **New layout:** sidebar with Overview, Game Booster, categories (CPU, GPU, Network, Memory, Service, Windows Tweaks, SSD/HDD, Input Lag, Priority Boost, FiveM) and tools (Play, Sound, Tools, Settings). Right side panel shows PC info, Live Boost and your Discord server (toggle it with the panel button in the title bar).
- **Category sliders (0-100%):** every category lists its tweaks safest first. Drag the slider or tick single tweaks, then press **Apply**. Only the difference is changed. Lowering the slider puts back the exact original value of each tweak (registry value, service start type, power plan, DNS). Settings > Restore defaults still undoes everything at once.
- **Overview:** "X / Y tweaks" counter, one tile per category, live CPU/RAM/GPU gauges and a slider card per category. MAX FPS preset now uses the categories.
- **Game Booster:** finds Steam, Epic, FiveM, GTA V, Rockstar Launcher and Roblox games (plus any .exe you add with +). Steam games show their library art. **Boost** frees RAM, flushes DNS and arms Live Boost for that game, then shows the real results (MB freed, programs trimmed, power plan, tweaks active). **Play** starts the game without administrator rights.
- **FiveM page:** cards for clearing cache / NUI storage / logs / crash dumps (with sizes), Flush DNS, Nagle, network throttling, fast DNS, QoS, graphics boost, Live Boost, CCD pinning and fast-GPU preference.
- **SSD/HDD:** last-access timestamps off, 8.3 names off, TRIM now button.
- **Discord panel:** Settings > Discord panel, paste the server ID (needs Server Settings > Widget > Enable Server Widget). Refreshed every 5 minutes, only while the window is visible.
- **Light on the PC:** still software-rendered (no GPU use), no blur or looping animation, polling stops when the window is minimized, game art is loaded only on the Game Booster page and dropped when you leave it, and the launcher lowers its own priority while a game runs.
- Not included from the reference video: the license-key login screen and the animated intro page (they would add load time and memory for no gain).

## 0.8.1
- **Game icons:** read straight from each game's .exe at 128 px and saved once (launcher data folder > icons), so FiveM, Roblox and hand-added games show their real logo instead of the blank Windows program icon. Steam's cached icon is used when a game has no program icon.
- Games added by hand get their real name from the program ("RobloxPlayerBeta" becomes "Roblox"). A game found automatically and also added by hand is shown once.
- Roblox is also found in Program Files and in Bloxstrap / Fishstrap folders.
- **Discord card:** set it up right in the card: paste the server ID and press Connect (bad ID or widget turned off shows the reason). "Change server ID" appears if it stops loading.
