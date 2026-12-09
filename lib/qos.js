// Policy-based QoS (Local Group Policy > Windows Settings > Policy-based QoS).
// Policies are written to the local GPO store, so they show up in gpedit.msc exactly like hand-made ones.
const { ps, run, isAdmin } = require('./exec');
const store = require('./store');
const preg = require('./preg');

const POLICIES = [   // dscp = DSCP value, kbps = outbound throttle in KBps
  { id: 'pie',  name: 'pie',  app: 'FiveM_b3889_GTAProcess.exe', dscp: 20, kbps: 700 },
  { id: 'pie2', name: 'pie2', app: 'FiveM_b3258_GTAProcess.exe', dscp: 20, kbps: 700 },
  { id: 'pie3', name: 'pie3', app: 'FiveM_b3889_GTAProcess.exe', dscp: 17, kbps: 700 },
  { id: 'pie4', name: 'pie4', app: 'FiveM_b3258_GTAProcess.exe', dscp: 17, kbps: 700 }
];
// bits/s that Windows turns into 1 KBps (8000 expected; calibrated once from what Windows really stores).
const SCALE_GUESS = 8000;
const getScale = () => store.get('qosScale', store.get('qosBps') ? store.get('qosBps') / 700 : SCALE_GUESS);
const STORE = 'localhost';   // local GPO

// Plain `gpupdate /force`. "echo N|" answers the "log off / restart now?" prompt so it can never hang waiting for input.
async function gpRefresh() {
  const r = await run('cmd.exe', ['/d', '/c', 'echo N| gpupdate /force'], { timeout: 120000 });
  return r.ok;
}

async function getState() {
  const r = await ps(`$p=@(Get-NetQosPolicy -PolicyStore ${STORE} | Select-Object -ExpandProperty Name)\nConvertTo-Json -InputObject @($p) -Compress`);
  let names = [];
  try { names = [].concat(JSON.parse(r.out.trim().split(/\r?\n/).pop())); } catch {}
  const on = {};
  for (const p of POLICIES) on[p.id] = names.some(n => String(n).toLowerCase() === p.name.toLowerCase());
  return { ok: true, admin: await isAdmin(), on };
}

const createScript = (p, bps) => `Remove-NetQosPolicy -Name '${p.name}' -PolicyStore ${STORE} -Confirm:$false -ErrorAction SilentlyContinue
try { New-NetQosPolicy -Name '${p.name}' -PolicyStore ${STORE} -AppPathNameMatchCondition '${p.app}' -IPProtocolMatchCondition Both -DSCPAction ${p.dscp} -ThrottleRateActionBitsPerSecond ${bps} -ErrorAction Stop | Out-Null; 'OK' } catch { 'FAIL ' + $_.Exception.Message }`;

// Reads the stored "Throttle Rate" (KBps) so the bits/s conversion can be corrected if Windows rounds differently.
async function storedKbps(p) {
  const r = await ps(`$v=(Get-ItemProperty 'HKLM:\\SOFTWARE\\Policies\\Microsoft\\Windows\\QoS\\${p.name}' -ErrorAction SilentlyContinue).'Throttle Rate'\nif($v){"$v"}`);
  const n = parseInt(r.out.trim(), 10);
  return Number.isFinite(n) ? n : null;
}

// Creates/overwrites the policy in the local GPO. No gpupdate here: apply() runs it once for everything.
async function enable(p) {
  const r = await ps(createScript(p, Math.round(getScale() * p.kbps)));
  if (!/^OK/m.test(r.out)) return { ok: false, why: (r.out.match(/FAIL (.*)/) || [, 'could not create'])[1] };
  return { ok: true };
}

// After gpupdate, check the stored Throttle Rate (KBps); if Windows rounded differently, fix the bits/s once and remember it.
async function calibrate(ids) {
  let fixed = false;
  for (const p of POLICIES.filter(x => ids.includes(x.id))) {
    const k = await storedKbps(p);
    if (k && k !== p.kbps) {
      const scale = getScale() * p.kbps / k;
      store.set('qosScale', scale);
      if (/^OK/m.test((await ps(createScript(p, Math.round(scale * p.kbps)))).out)) fixed = true;
    }
  }
  return fixed;
}

async function disable(p) {
  const r = await ps(`Remove-NetQosPolicy -Name '${p.name}' -PolicyStore ${STORE} -Confirm:$false -ErrorAction SilentlyContinue\n'done'`);
  return { ok: r.ok };
}

// want: { pie: bool, pie2: bool }
const OURS = new Set(POLICIES.map(p => p.name.toLowerCase()));
const NAMES = POLICIES.map(p => p.name.toLowerCase());

// Looks at the local GPO's Registry.pol: unreadable file, or QoS values gpedit cannot parse.
function polCheck() {
  const buf = preg.read();
  if (!buf) return { entries: [], ok: true, bad: [] };
  const p = preg.parse(buf);
  return { ...p, bad: preg.validate(p.entries) };
}
// Removes our policies and any broken QoS entries from Registry.pol (original saved to ProgramData\PMPKINS).
function polClean(extra = []) {
  const buf = preg.read(); if (!buf) return { removed: 0, backup: null };
  const p = preg.parse(buf);
  const badNames = new Set([...extra, ...preg.validate(p.entries).map(b => b.name)]);
  const { keep, removed } = preg.strip(p.entries, n => OURS.has(n) || badNames.has(n));
  const bak = preg.backup();
  if (removed || !p.ok) preg.write(keep);
  return { removed, backup: bak };
}
const dropKeys = () => ps(POLICIES.map(p => `Remove-NetQosPolicy -Name '${p.name}' -PolicyStore ${STORE} -Confirm:$false -ErrorAction SilentlyContinue\nRemove-Item 'HKLM:\\SOFTWARE\\Policies\\Microsoft\\Windows\\QoS\\${p.name}' -Recurse -Force -ErrorAction SilentlyContinue`).join('\n') + "\n'done'");

// Fixes the gpedit error "Errors while reading policies from this GPO" and clears out any half-written policy.
async function repair() {
  if (!(await isAdmin())) return { ok: false, message: 'Repair needs administrator rights.' };
  const c = polCheck();
  const r = polClean();
  await dropKeys();
  const gpOk = await gpRefresh();
  store.set('qosApplied', []);
  const st = await getState();
  return { ok: true, on: st.on, message: `QoS repaired: removed ${r.removed} entries${c.bad.length ? ` (broken: ${c.bad.map(b => `${b.name} ${b.problem}`).join('; ')})` : ''}${c.ok ? '' : ', rebuilt a damaged Registry.pol'}. ${r.backup ? 'Backup: ' + r.backup + '. ' : ''}gpupdate /force ${gpOk ? 'done' : 'finished with warnings'}. Tick the policies and press Apply again; close gpedit and reopen it (or press OPEN GPEDIT).` };
}

async function apply(want = {}) {
  if (!(await isAdmin())) return { ok: false, message: 'QoS policies need administrator rights. Start the launcher as administrator.' };
  // A previous run (or hand edit) may have left a broken QoS entry: clear it before writing anything new.
  const pre = polCheck(); let healed = '';
  if (pre.bad.length || !pre.ok) { const r = polClean(); await dropKeys(); healed = `Repaired a broken QoS entry first (${r.removed} removed). `; }
  const done = [], failed = [];
  let gpOk = false;
  try {
    for (const p of POLICIES) {
      const on = !!want[p.id];
      const cur = on ? false : (await getState()).on[p.id];
      if (on) { const r = await enable(p); (r.ok ? done : failed).push(r.ok ? `${p.name} added` : `${p.name} (${r.why})`); }
      else if (cur) { const r = await disable(p); (r.ok ? done : failed).push(r.ok ? `${p.name} removed` : p.name); }
    }
  } finally {
    gpOk = await gpRefresh();   // gpupdate /force after EVERY Apply (ticked, unticked, nothing changed, even after an error)
  }
  const added = POLICIES.filter(p => want[p.id]).map(p => p.id);
  if (added.length && (await calibrate(added))) gpOk = (await gpRefresh()) && gpOk;
  // Check what was really written: never leave values that make gpedit fail to open Policy-based QoS.
  const after = polCheck();
  if (after.bad.length || !after.ok) {
    const shown = preg.describe(after.entries, NAMES).join(' | ');
    polClean(after.bad.map(b => b.name)); await dropKeys(); await gpRefresh();
    store.set('qosApplied', []);
    return { ok: false, on: (await getState()).on, message: `Windows stored values gpedit cannot read (${after.bad.map(b => `${b.name} ${b.problem}`).join('; ') || 'damaged Registry.pol'}). I removed them so gpedit still opens. Send this line to the developer: ${shown}` };
  }
  const st = await getState();
  store.set('qosApplied', POLICIES.filter(p => st.on[p.id]).map(p => p.id));
  const seen = preg.describe(after.entries, NAMES).filter(l => POLICIES.some(p => want[p.id] && l.startsWith(p.name + ':')));
  return {
    ok: !failed.length, on: st.on,
    message: healed + (done.length ? done.join(', ') + '. ' : 'Nothing changed. ') + (failed.length ? `Failed: ${failed.join(', ')}. ` : '') + 'gpupdate /force ' + (gpOk ? 'done' : 'finished with warnings') + '. gpedit does not reload while open: close it and reopen (or press OPEN GPEDIT), then go to Policy-based QoS.' + (seen.length ? ' Stored: ' + seen.join(' | ') : '')
  };
}

// Used by Restore Defaults: removes only the policies this launcher added.
async function restore() {
  const ids = store.get('qosApplied', []);
  let n = 0;
  for (const p of POLICIES) if (ids.includes(p.id) && (await disable(p)).ok) n++;
  await gpRefresh();
  store.set('qosApplied', []);
  return n;
}

module.exports = { POLICIES, getState, apply, restore, repair };
