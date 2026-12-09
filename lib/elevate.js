const { app, shell } = require('electron');
const fs = require('fs');
const os = require('os');
const path = require('path');
const store = require('./store');
const { run } = require('./exec');

// QoS, registry and power tweaks need administrator rights. Instead of "Run as administrator" every time:
//  1. a normal launch asks for admin once (UAC) and restarts itself elevated;
//  2. an on-demand scheduled task + desktop shortcut start it elevated with NO UAC prompt at all.
const AUTOSTART_TASK = 'PMPKINS Launcher';
const ONDEMAND_TASK = 'PMPKINS Launcher (on demand)';

const esc = s => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const userId = () => `${process.env.USERDOMAIN || os.hostname()}\\${os.userInfo().username}`;

// XML task (the schtasks command line cannot turn off "don't start on battery", which breaks laptops).
function taskXml(logon) {
  const u = esc(userId());
  return `<?xml version="1.0" encoding="UTF-16"?>
<Task version="1.2" xmlns="http://schemas.microsoft.com/windows/2004/02/mit/task">
  <RegistrationInfo><Description>PMPKINS Launcher (administrator)</Description></RegistrationInfo>
  <Triggers>${logon ? `<LogonTrigger><Enabled>true</Enabled><UserId>${u}</UserId></LogonTrigger>` : ''}</Triggers>
  <Principals><Principal id="Author"><UserId>${u}</UserId><LogonType>InteractiveToken</LogonType><RunLevel>HighestAvailable</RunLevel></Principal></Principals>
  <Settings>
    <MultipleInstancesPolicy>IgnoreNew</MultipleInstancesPolicy>
    <DisallowStartIfOnBatteries>false</DisallowStartIfOnBatteries>
    <StopIfGoingOnBatteries>false</StopIfGoingOnBatteries>
    <AllowHardTerminate>true</AllowHardTerminate>
    <StartWhenAvailable>false</StartWhenAvailable>
    <AllowStartOnDemand>true</AllowStartOnDemand>
    <Enabled>true</Enabled>
    <ExecutionTimeLimit>PT0S</ExecutionTimeLimit>
    <Priority>5</Priority>
  </Settings>
  <Actions Context="Author"><Exec><Command>${esc(process.execPath)}</Command></Exec></Actions>
</Task>`;
}
async function createTask(name, logon) {
  const f = path.join(os.tmpdir(), `pmpkins-task-${process.pid}.xml`);
  fs.writeFileSync(f, '\ufeff' + taskXml(logon), 'utf16le');
  try { return await run('schtasks', ['/Create', '/TN', name, '/XML', f, '/F']); }
  finally { try { fs.unlinkSync(f); } catch {} }
}

const setAutostart = async on => on ? (await createTask(AUTOSTART_TASK, true)).ok : (await run('schtasks', ['/Delete', '/TN', AUTOSTART_TASK, '/F'])).ok;

// Registers the on-demand task and puts a shortcut on the desktop. Needs admin once; redone if the app moved.
async function ensureNoPrompt(log) {
  if (process.platform !== 'win32' || !app.isPackaged) return;
  if (store.get('noPromptExe', '') === process.execPath && fs.existsSync(shortcutPath())) return;
  const r = await createTask(ONDEMAND_TASK, false);
  if (!r.ok) { log('Could not create the no-prompt shortcut: ' + (r.err || r.out).trim().slice(0, 120), 'err'); return; }
  const ok = shell.writeShortcutLink(shortcutPath(), 'create', {
    target: path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'schtasks.exe'),
    args: `/run /tn "${ONDEMAND_TASK}"`, icon: process.execPath, iconIndex: 0, description: 'Start PMPKINS as administrator without a prompt'
  });
  if (ok) { store.set('noPromptExe', process.execPath); log('Created desktop shortcut "PMPKINS (no prompt)": starts as administrator without UAC.', 'ok'); }
}
const shortcutPath = () => path.join(app.getPath('desktop'), 'PMPKINS (no prompt).lnk');

// Restarts the app elevated (one UAC prompt). Resolves true when the elevated copy was started; the caller then exits.
function relaunchElevated() {
  return new Promise(resolve => {
    const q = s => `'${String(s).replace(/'/g, "''")}'`;
    const args = [...(app.isPackaged ? [] : [app.getAppPath()]), '--elevated'].map(q).join(',');
    app.releaseSingleInstanceLock();   // so the elevated copy can take the lock
    require('child_process').execFile('powershell.exe', ['-NoProfile', '-NonInteractive', '-WindowStyle', 'Hidden', '-Command',
      `Start-Process -FilePath ${q(process.execPath)} -ArgumentList ${args} -Verb RunAs`], { windowsHide: true, timeout: 120000 },
    err => { if (err) app.requestSingleInstanceLock(); resolve(!err); });   // UAC declined: keep running, take the lock back
  });
}

module.exports = { setAutostart, ensureNoPrompt, relaunchElevated, AUTOSTART_TASK, ONDEMAND_TASK };
