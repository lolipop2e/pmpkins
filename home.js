// ---------- OVERVIEW: realtime CPU / RAM / GPU gauges ----------
const CIRC = 263.9;
function makeGauge(id) {
  const root = $(id), val = root.querySelector('.val'), num = root.querySelector('.num b'), main = root.querySelector('.g-main'), sub = root.querySelector('.g-sub');
  return {
    set(pct, mainText, subText) {
      if (pct == null) { root.className = 'gauge-card na'; num.textContent = '--'; val.style.strokeDashoffset = CIRC; main.textContent = mainText; sub.textContent = subText || ' '; return; }
      root.className = 'gauge-card' + (pct >= 90 ? ' high' : pct >= 70 ? ' mid' : '');
      num.textContent = pct; val.style.strokeDashoffset = (CIRC * (1 - Math.min(100, pct) / 100)).toFixed(1);
      main.textContent = mainText; sub.textContent = subText || ' ';
    }
  };
}
const gCpu = makeGauge('gCpu'), gRam = makeGauge('gRam'), gGpu = makeGauge('gGpu');
let sysInfoCache = null;

statsListeners.add(s => {
  if (currentView !== 'home') return;
  gCpu.set(s.cpu, s.cpu + '% used', sysInfoCache ? sysInfoCache.cores + ' threads' : '');
  gRam.set(s.ramPct, `${gb(s.ramUsed)} / ${gb(s.ramTotal)} GB`, `${gb(s.ramTotal - s.ramUsed)} GB free`);
  if (s.gpu == null) gGpu.set(null, 'Reading…', s.vramUsed != null ? `VRAM ${gb(s.vramUsed)} GB` : '');
  else gGpu.set(s.gpu, s.gpu + '% (3D)', s.vramUsed != null ? `VRAM ${gb(s.vramUsed)} GB used` : '');
});

// ---------- Side panel: PC info (polled slowly, only while the window is visible) ----------
async function loadSysInfo() {
  if (sysInfoCache) return sysInfoCache;
  sysInfoCache = await call('sys:info');
  for (const [id, v] of [['sCpu', sysInfoCache.cpu], ['sGpu', sysInfoCache.gpu], ['sOs', sysInfoCache.os]]) { $(id).textContent = v; $(id).title = v; }
  $('sCores').textContent = sysInfoCache.cores;
  return sysInfoCache;
}
let sysTimer = null;
async function pollSys() {
  clearTimeout(sysTimer);
  if (document.hidden || $('app').classList.contains('no-rail')) return;
  try {
    const s = await call('sys:status');
    $('sAdmin').textContent = s.admin ? 'ADMIN' : 'NOT ADMIN'; $('sAdmin').className = 'badge ' + (s.admin ? 'ok' : 'warn');
    $('sFivem').textContent = s.fivem ? 'Running' : 'Closed'; $('sFivem').style.color = s.fivem ? 'var(--green)' : '';
    if (sysInfoCache) $('sRam').textContent = `${gb(s.ramUsed)} / ${gb(sysInfoCache.ramTotal)} GB`;
  } catch {}
  sysTimer = setTimeout(pollSys, 10000);
}
document.addEventListener('visibilitychange', () => { if (document.hidden) { clearTimeout(sysTimer); clearTimeout(dcTimer); } else { pollSys(); loadDiscord(); } });
$('railToggle').addEventListener('click', () => { pollSys(); loadDiscord(); });

$('cLive').onchange = async e => { e.target.disabled = true; await call('lb:set', e.target.checked); e.target.disabled = false; };
lbListeners.push(s => { $('cLive').checked = !!s.running; });
$('cleanRam').onclick = async e => { const b = e.currentTarget; b.disabled = true; toast('Cleaning RAM…'); const r = await call('opt:ramclean'); toast(r.message || r.error, !r.ok); b.disabled = false; };
$('clearCache').onclick = async () => { if (!await ask('Clear the FiveM cache?\nThe cache folders are emptied. game-storage is not touched.', { ok: 'Clear cache' })) return; const r = await call('cache:clear'); toast(r.message || r.error, !r.ok); };

// ---------- Discord member list (refreshed every 5 minutes while visible) ----------
// Not set up yet: the card itself asks for the server ID (no trip to Settings needed).
let dcTimer = null, dcInvite = null, dcMode = 'setup';
function dcSetupForm(msg) {
  dcMode = 'setup';
  $('dcName').textContent = 'Discord'; $('dcOnline').textContent = ls.get('discordId', '') ? 'Change server' : 'Not set up';
  $('dcList').innerHTML = `<div class="dc-setup">
    <ol><li>In Discord: <b>Server Settings &gt; Widget</b></li><li>Turn on <b>Enable Server Widget</b></li><li>Copy the <b>Server ID</b> and paste it here</li></ol>
    <input id="dcInline" placeholder="Server ID" spellcheck="false" inputmode="numeric" value="${esc(ls.get('discordId', ''))}">
    <div class="result${msg ? ' err' : ''}" id="dcInlineRes">${esc(msg || '')}</div></div>`;
  $('dcJoin').textContent = 'Connect'; $('dcJoin').disabled = false;
  const inp = $('dcInline'); inp.addEventListener('keydown', e => { if (e.key === 'Enter') $('dcJoin').click(); });
}
async function saveDiscordId(v, out) {
  v = String(v || '').trim();
  if (!/^\d{15,22}$/.test(v)) { out({ ok: false, message: 'A server ID is 15-22 digits (numbers only).' }); return false; }
  out({ ok: true, message: 'Checking…' });
  const r = await call('discord:widget', v);
  if (!r.ok) { out(r); return false; }
  ls.set('discordId', v); out({ ok: true, message: `Connected: ${r.name}` }); loadDiscord(); return true;
}
async function loadDiscord() {
  clearTimeout(dcTimer);
  const id = ls.get('discordId', '');
  if (!id) return dcSetupForm();
  if (document.hidden || $('app').classList.contains('no-rail')) return;
  const r = await call('discord:widget', id);
  if (!r.ok) {
    dcMode = 'error'; $('dcOnline').textContent = 'Could not load';
    $('dcList').innerHTML = `<div class="empty">${esc(r.message)}</div>`;
    $('dcJoin').textContent = 'Change server ID';
  } else {
    $('dcName').textContent = r.name; $('dcOnline').innerHTML = `<i class="on-dot"></i>${r.online} online`;
    $('dcIc').textContent = (r.name || '?').slice(0, 2).toUpperCase();
    $('dcList').innerHTML = r.members.length ? r.members.map(m => `<div class="dc-m"><span class="av">${m.avatar ? `<img src="${esc(m.avatar)}" alt="" loading="lazy" decoding="async">` : ''}<i class="st ${esc(m.status)}"></i></span><div><b>${esc(m.name)}</b>${m.game ? `<small>${esc(m.game)}</small>` : ''}</div></div>`).join('') : '<div class="empty">Nobody online right now.</div>';
    dcInvite = r.invite || null; dcMode = dcInvite ? 'join' : 'error';
    $('dcJoin').textContent = dcInvite ? 'Join Discord' : 'Change server ID';
  }
  dcTimer = setTimeout(loadDiscord, 5 * 60 * 1000);
}
$('dcJoin').addEventListener('click', async () => {
  if (dcMode === 'join' && dcInvite) return call('discord:join', dcInvite);
  if (dcMode === 'error') return dcSetupForm();
  const b = $('dcJoin'); b.disabled = true;
  await saveDiscordId($('dcInline') && $('dcInline').value, r => { const o = $('dcInlineRes'); if (o) { o.textContent = r.message || r.error || ''; o.className = 'result' + (r.ok === false ? ' err' : ''); } });
  b.disabled = false;
});

// ----- Tuned for your PC -----
let pcLoaded = false;
const PC_ICON = { warn: '!', info: 'i' };
function paintPc(r) {
  const p = r.profile, c = p.cpu, g = p.gpu, m = p.ram;
  const chips = [
    ['CPU', c.hybrid ? `${c.name} · ${c.p}P + ${c.e}E · ${c.logical} threads` : `${c.name} · ${c.logical} threads`],
    ['GPU', g.name],
    ['RAM', m.totalGB ? [`${m.totalGB} GB`, m.type, m.speed ? m.speed + ' MT/s' : '', m.sticks ? m.sticks + (m.sticks === 1 ? ' stick' : ' sticks') : ''].filter(Boolean).join(' · ') : 'Unknown'],
    ...(p.display ? [['DISPLAY', `${p.display.w}x${p.display.h} · ${p.display.hz} Hz`]] : []),
    ['OS', `${p.os.win11 ? 'Windows 11' : 'Windows 10'} · build ${p.os.build}${p.os.custom ? ' · custom' : ''}`]
  ];
  $('pcChips').innerHTML = chips.map(([k, v]) => `<span class="pc-chip"><small>${esc(k)}</small><b title="${esc(v)}">${esc(v)}</b></span>`).join('');
  $('pcTips').innerHTML = p.tips.length ? p.tips.map(t => `<li class="${esc(t.level)}"><i aria-hidden="true">${PC_ICON[t.level] || 'i'}</i><span>${esc(t.text)}</span></li>`).join('') : '<li class="ok"><i aria-hidden="true">✓</i><span>Nothing to fix. This PC is ready.</span></li>';
  $('pcSub').textContent = 'Detected automatically';
}
async function loadPc() {
  if (pcLoaded) return; pcLoaded = true;
  const r = await call('hw:profile');
  if (!r || !r.ok) { pcLoaded = false; $('pcSub').textContent = 'Could not read this PC.'; return; }
  paintPc(r);
}
$('pcApply').onclick = async e => {
  const b = e.currentTarget;
  if (!await ask('Apply the settings recommended for this PC?\n\n- The safe FPS tweaks of the MAX FPS preset (every change can be undone)\n- Live Boost on, with background apps moved to the E-cores on hybrid Intel CPUs\n- Graphics settings are not changed', { ok: 'Apply' })) return;
  b.disabled = true; say('ctrlResult', { ok: true, message: 'Applying recommended settings…' });
  const r = await call('hw:apply');
  if (r.active && window.setActiveTweaks) setActiveTweaks(r.active);
  say('ctrlResult', { ok: r.ok !== false, message: r.message || r.error });
  b.disabled = false;
};

hooks.home = {
  enter: async () => { await loadSysInfo(); if (window.renderCats) renderCats(); loadPc(); }
};

// One click: FPS tweaks of every category, Live Boost on, lower crowd/distance graphics.
$('presetBtn').onclick = async e => {
  const b = e.currentTarget;
  if (!await ask('Apply the MAX FPS preset?\n\n- CPU, GPU, Input Lag and Windows tweaks at full, Network throttling and background apps off\n- Live Boost turned on (dual-CCD Ryzen: game pinned to CCD 0)\n- Ultra low graphics + lower crowd and distance in your game settings (only if FiveM is closed)\n\nEvery original value is saved first and can be undone per category or in Settings. Restart Windows afterwards.', { ok: 'Apply preset' })) return;
  b.disabled = true; say('ctrlResult', { ok: true, message: 'Applying preset…' });
  const out = [];
  const o = await call('cat:preset');
  out.push(o.message || o.error);
  if (o.active && window.setActiveTweaks) setActiveTweaks(o.active);
  const hp = await call('hw:profile'), rec = (hp && hp.rec && hp.rec.lb) || { affinity: false, ccd: false };
  await call('lb:opts', { gamePriority: true, tamer: true, ram: true, power: true, nosleep: true, affinity: !!rec.affinity, ccd: !!rec.ccd });
  await call('lb:set', true); out.push('Live Boost on.');
  const g = await call('gta:boost', { crowd: true, ultra: true }); out.push(g.message);
  say('ctrlResult', { ok: o.ok !== false, message: out.join(' ') + ' Restart Windows to finish.' });
  b.disabled = false;
};

// Restart PC: 10 second countdown; clicking again cancels it.
let restartTimer = null;
$('restartPc').onclick = async e => {
  const b = e.currentTarget, label = b.lastChild;
  if (restartTimer) { clearInterval(restartTimer); restartTimer = null; say('ctrlResult', await call('sys:restart-cancel')); label.textContent = 'Restart PC'; return; }
  if (!await ask('Restart Windows now?\n\nSave your work first. Click the button again during the 10 second countdown to cancel.', { ok: 'Restart', danger: true })) return;
  const r = await call('sys:restart'); say('ctrlResult', r);
  if (!r.ok) return;
  let left = 10; label.textContent = `Cancel restart (${left}s)`;
  restartTimer = setInterval(() => { left--; if (left <= 0) { clearInterval(restartTimer); restartTimer = null; label.textContent = 'Restarting…'; } else label.textContent = `Cancel restart (${left}s)`; }, 1000);
};

loadSysInfo().then(pollSys);
loadDiscord();

// ----- Sidebar: the category list folds away (the page you are on stays visible) -----
(() => {
  const nav = $('nav'), fold = $('catFold');
  const apply = () => { const open = ls.get('catOpen', false); nav.classList.toggle('cats-open', open); fold.setAttribute('aria-expanded', open); };
  fold.onclick = () => { ls.set('catOpen', !ls.get('catOpen', false)); apply(); };
  apply();
})();

// ----- PC card: warnings stay visible, the rest sits behind one link -----
(() => {
  const list = $('pcTips'); if (!list) return;
  new MutationObserver(() => {
    if (list.dataset.fold === '1') return;
    const info = [...list.querySelectorAll('li.info')];
    if (info.length < 2) return;
    list.dataset.fold = '1';
    info.forEach(li => li.classList.add('extra'));
    const more = document.createElement('li'); more.className = 'more';
    more.innerHTML = `<button type="button" class="linkbtn">Show ${info.length} more notes</button>`;
    more.firstChild.onclick = () => { list.classList.toggle('all'); more.firstChild.textContent = list.classList.contains('all') ? 'Hide notes' : `Show ${info.length} more notes`; };
    list.appendChild(more);
  }).observe(list, { childList: true });
})();
