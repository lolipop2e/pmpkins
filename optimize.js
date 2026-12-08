// ---------- Extra panels on the category pages + Settings ----------

// Network page: one-off commands
async function netCmd(o, label) {
  $('netResult').className = 'result'; $('netResult').textContent = label + '…';
  const r = await call('net:apply', o);
  say('netResult', { ok: !(r.failed && r.failed.length), message: r.error || ((r.failed && r.failed.length) ? `Failed: ${r.failed.join(', ')}. ${(r.notes || []).join(' ')}` : `${label}: done.`) });
}
$('netFlush').onclick = () => netCmd({ flush: true }, 'Flush DNS');
$('netTcp').onclick = () => netCmd({ tcp: true }, 'TCP defaults');

// QoS policy (Network page)
async function loadQos() { const r = await call('qos:get'); if (r && r.on) { $('qPie').checked = !!r.on.pie; $('qPie2').checked = !!r.on.pie2; $('qPie3').checked = !!r.on.pie3; $('qPie4').checked = !!r.on.pie4; } }
$('applyQos').onclick = async () => {
  const b = $('applyQos'); b.disabled = true; $('qosResult').textContent = 'Applying… (can take up to a minute)'; $('qosResult').className = 'result';
  const r = await call('qos:apply', { pie: $('qPie').checked, pie2: $('qPie2').checked, pie3: $('qPie3').checked, pie4: $('qPie4').checked });
  b.disabled = false; say('qosResult', r); loadQos();
};
$('openGpedit').onclick = async () => { say('qosResult', await call('qos:gpedit')); };
$('repairQos').onclick = async () => {
  const b = $('repairQos'); b.disabled = true; $('qosResult').textContent = 'Repairing… (gpupdate can take a while)'; $('qosResult').className = 'result';
  const r = await call('qos:repair'); b.disabled = false; say('qosResult', r); loadQos();
};
const _netEnter = hooks['cat/net'].enter;
hooks['cat/net'] = { enter: () => { _netEnter(); loadQos(); } };

// SSD page: TRIM
$('diskTrim').onclick = async () => {
  const b = $('diskTrim'); b.disabled = true; $('diskResult').className = 'result'; $('diskResult').textContent = 'Running TRIM… (can take a minute)';
  say('diskResult', await call('disk:trim')); b.disabled = false;
};

// Input Lag page: mouse
const MP = { slow: [6, false], raw: [10, false], fast: [14, false], max: [20, false], win: [10, true] };
function mouseUi() { $('mouseVal').textContent = $('mouseSpeed').value; }
$('mousePresets').addEventListener('click', e => {
  const b = e.target.closest('button'); if (!b) return; const [sp, ac] = MP[b.dataset.p];
  $('mouseSpeed').value = sp; $('mRaw').checked = !ac; mouseUi();
  document.querySelectorAll('#mousePresets button').forEach(x => x.classList.toggle('active', x === b));
});
$('mouseSpeed').oninput = () => { mouseUi(); document.querySelectorAll('#mousePresets button').forEach(x => x.classList.remove('active')); };
$('applyMouse').onclick = async () => say('mouseResult', await call('mouse:apply', { speed: +$('mouseSpeed').value, accel: !$('mRaw').checked }));

// Settings: restore everything, autostart, Discord, side panel
$('restoreAll').onclick = async () => {
  if (!await ask('Restore original settings?\nEvery setting PMPKINS changed goes back to your original values.', { ok: 'Restore' })) return;
  const b = $('restoreAll'); b.disabled = true; $('resetResult').className = 'result'; $('resetResult').textContent = 'Restoring…';
  const r = await call('opt:restore'); b.disabled = false;
  say('resetResult', { ok: !r.left, message: r.restored || r.left ? `Restored ${r.restored} setting(s)${r.left ? `, ${r.left} could not be restored (run as administrator)` : '.'}` : 'Nothing to restore.' });
  if (window.reloadCats) window.reloadCats();
};
$('cAuto').onchange = async e => { const r = await call('app:autostart:set', e.target.checked); if (!r.ok) e.target.checked = !e.target.checked; toast(r.message || r.error || (r.ok ? 'Saved.' : 'Failed.'), !r.ok); };
$('dcSave').onclick = async () => {
  const v = $('dcId').value.trim();
  if (!v) { ls.set('discordId', ''); say('dcResult', { ok: true, message: 'Discord panel cleared.' }); return loadDiscord(); }
  await saveDiscordId(v, r => say('dcResult', r));
};
$('railOn').onchange = e => { ls.set('rail', e.target.checked); applyRail(); pollSys(); loadDiscord(); };

$('cSleep').onchange = async e => { const r = await call('app:sleep:set', e.target.checked); toast(r.message || 'Saved.'); };
hooks.settings = { enter: async () => { $('cSleep').checked = await call('app:sleep:get'); $('dcId').value = ls.get('discordId', ''); $('railOn').checked = ls.get('rail', false); $('cAuto').checked = await call('app:autostart:get'); } };
