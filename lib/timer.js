const { psDaemon, ps } = require('./exec');

const HEAD = `Add-Type -TypeDefinition 'using System;using System.Runtime.InteropServices;public class FcT{[DllImport("ntdll.dll")]public static extern int NtSetTimerResolution(uint d,bool s,out uint c);[DllImport("ntdll.dll")]public static extern int NtQueryTimerResolution(out uint min,out uint max,out uint cur);}'\n`;
let child = null, current = null;

// Holds a timer-resolution request open for as long as the helper runs. 5000 = 0.5 ms (units of 100 ns).
function start(units) {
  stop();
  const pick = units === 'best'
    ? `$a=[uint32]0;$b=[uint32]0;$q=[uint32]0\n[void][FcT]::NtQueryTimerResolution([ref]$a,[ref]$b,[ref]$q)\n$u=$b`
    : `$u=${Math.min(156250, Math.max(5000, Math.round(units)))}`;
  child = psDaemon(HEAD + pick + `\n$c=[uint32]0\n[void][FcT]::NtSetTimerResolution($u,$true,[ref]$c)\n[Console]::Out.WriteLine('{"cur":'+$c+'}')\n[Console]::Out.Flush()\nwhile($true){ Start-Sleep -Seconds 3600 }`, l => {
    try { current = JSON.parse(l).cur / 10000; } catch {}
  });
  child.on('exit', () => { child = null; current = null; });
  return true;
}
function stop() { if (child) { try { child.kill(); } catch {} child = null; current = null; } }
const active = () => !!child;

async function query() {
  const r = await ps(HEAD + `$a=[uint32]0;$b=[uint32]0;$c=[uint32]0\n[void][FcT]::NtQueryTimerResolution([ref]$a,[ref]$b,[ref]$c)\n'{"min":'+$a+',"max":'+$b+',"cur":'+$c+'}'`);
  try { const j = JSON.parse(r.out.trim()); return { best: j.max / 10000, worst: j.min / 10000, cur: j.cur / 10000, active: active(), mine: current }; }
  catch { return { best: null, worst: null, cur: null, active: active(), mine: current }; }
}

module.exports = { start, stop, active, query };
