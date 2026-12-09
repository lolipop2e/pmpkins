const { run, ps } = require('./exec');

async function listProcesses() {
  const r = await ps(`$o=@(Get-Process | ForEach-Object { [pscustomobject]@{ id=$_.Id; n=$_.ProcessName; c=$_.CPU; b=$_.BasePriority; w=$_.WorkingSet64 } })
ConvertTo-Json -InputObject $o -Compress`, { timeout: 15000 });
  try { const j = JSON.parse(r.out.trim()); return Array.isArray(j) ? j : [j]; } catch { return null; }
}

// changes: [{ id, pri?: 'High'|'BelowNormal'|..., aff?: '255', trim?: true, io?: 0-3 (disk priority, 2 = normal), mem?: 1-5 (memory priority, 5 = normal) }]  ->  [{ id, pri, aff }] (the previous values)
async function applyChanges(changes) {
  if (!changes.length) return [];
  const b64 = Buffer.from(JSON.stringify(changes), 'utf8').toString('base64');
  const r = await ps(`Add-Type -TypeDefinition 'using System;using System.Runtime.InteropServices;public class FcM{[DllImport("psapi.dll")]public static extern bool EmptyWorkingSet(IntPtr h);[DllImport("ntdll.dll")]public static extern int NtSetInformationProcess(IntPtr h,int c,ref int v,int n);}'
$j=[Text.Encoding]::UTF8.GetString([Convert]::FromBase64String('${b64}')) | ConvertFrom-Json
$res=@()
foreach($i in $j){
  try{
    $p=Get-Process -Id $i.id -ErrorAction Stop
    $old=[pscustomobject]@{ id=$i.id; pri=$p.PriorityClass.ToString(); aff=[string][int64]$p.ProcessorAffinity }
    if($i.pri){ $p.PriorityClass=$i.pri }
    if($i.aff){ $p.ProcessorAffinity=[IntPtr]([int64]$i.aff) }
    if($i.io -ne $null){ $v=[int]$i.io; [void][FcM]::NtSetInformationProcess($p.Handle,33,[ref]$v,4) }
    if($i.mem -ne $null){ $v=[int]$i.mem; [void][FcM]::NtSetInformationProcess($p.Handle,39,[ref]$v,4) }
    if($i.trim){ [void][FcM]::EmptyWorkingSet($p.Handle) }
    $res+=$old
  }catch{}
}
ConvertTo-Json -InputObject @($res) -Compress`, { timeout: 30000 });
  try { const j = JSON.parse(r.out.trim().split(/\r?\n/).pop()); return Array.isArray(j) ? j : [j]; } catch { return []; }
}

// "FiveM*GTAProcess.exe" style wildcards -> RegExp
const wildcard = pat => new RegExp('^' + String(pat).replace(/[.+^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*') + '$', 'i');

// One shared tasklist call for everything (Live Boost, overlays, status panel): cached for a few seconds, never run twice at once.
let names = { t: 0, v: [], p: null };
async function runningNames(maxAge = 3000) {
  if (names.p) return names.p;
  if (Date.now() - names.t < maxAge) return names.v;
  names.p = run('tasklist', ['/NH', '/FO', 'CSV'], { low: true }).then(r => {
    const v = r.out.split(/\r?\n/).map(l => (l.match(/^"([^"]+)"/) || [])[1]).filter(Boolean);
    names = { t: Date.now(), v, p: null }; return v;
  });
  return names.p;
}
async function isRunning(pattern, maxAge) { const re = wildcard(pattern); return (await runningNames(maxAge)).some(n => re.test(n)); }

module.exports = { listProcesses, applyChanges, wildcard, runningNames, isRunning };
