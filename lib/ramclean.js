const os = require('os');
const { ps } = require('./exec');

// One-off RAM cleanup. Nothing is changed permanently: Windows hands the memory back to programs when they need it.
//  1. Empties the working set of ordinary background programs (their pages move to standby, not lost).
//  2. Purges the standby list (cached files nobody is using right now).
// Protected: Windows core processes, the desktop, audio, and any FiveM / GTA process.
const SCRIPT = `
Add-Type -TypeDefinition @'
using System; using System.Runtime.InteropServices;
public class PmRam {
  [DllImport("psapi.dll")] public static extern bool EmptyWorkingSet(IntPtr h);
  [DllImport("ntdll.dll")] public static extern uint NtSetSystemInformation(int cls, IntPtr info, int len);
  [DllImport("advapi32.dll", SetLastError=true)] static extern bool OpenProcessToken(IntPtr p, uint a, out IntPtr t);
  [DllImport("advapi32.dll", SetLastError=true)] static extern bool LookupPrivilegeValue(string s, string n, out long luid);
  [DllImport("advapi32.dll", SetLastError=true)] static extern bool AdjustTokenPrivileges(IntPtr t, bool d, ref TP n, int l, IntPtr p, IntPtr r);
  [StructLayout(LayoutKind.Sequential, Pack=1)] public struct TP { public int Count; public long Luid; public int Attr; }
  public static void Priv(string name){ IntPtr t; OpenProcessToken(System.Diagnostics.Process.GetCurrentProcess().Handle, 0x28, out t); TP tp=new TP(); tp.Count=1; tp.Attr=2; LookupPrivilegeValue(null,name,out tp.Luid); AdjustTokenPrivileges(t,false,ref tp,0,IntPtr.Zero,IntPtr.Zero); }
  public static uint Purge(){ Priv("SeProfileSingleProcessPrivilege"); IntPtr p=Marshal.AllocHGlobal(4); Marshal.WriteInt32(p,4); uint r=NtSetSystemInformation(80,p,4); Marshal.FreeHGlobal(p); return r; }
}
'@
$skip='^(System|Idle|Registry|Memory Compression|Secure System|smss|csrss|wininit|winlogon|services|lsass|dwm|audiodg|fontdrvhost|explorer|FiveM.*|GTA5.*|PMPKINS.*)$'
$n=0
foreach($p in Get-Process){ if($p.ProcessName -match $skip){continue}; try{ if([PmRam]::EmptyWorkingSet($p.Handle)){$n++} }catch{} }
$r=[PmRam]::Purge()
"$n $r"`;

async function clean() {
  const before = os.freemem();
  const r = await ps(SCRIPT, { timeout: 60000 });
  const m = r.out.trim().split(/\r?\n/).pop().match(/^(\d+) (\d+)$/);
  const after = os.freemem();
  const freed = Math.max(0, Math.round((after - before) / 1048576));
  if (!m) return { ok: false, message: 'RAM clean failed (run as administrator).' };
  return { ok: true, freed, trimmed: Number(m[1]), purged: m[2] === '0', message: `RAM cleaned: ${m[1]} programs trimmed${m[2] === '0' ? ', cached memory purged' : ' (cache purge needs administrator)'}. Available memory +${freed} MB (${Math.round(after / 1073741824 * 10) / 10} GB free). Windows refills it as you use programs, so run this before a game, not constantly.` };
}
module.exports = { clean };
