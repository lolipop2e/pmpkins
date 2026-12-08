// ---------- GAMES tab ----------
async function loadGames() {
  const list = await call('games:get');
  $('gameList').innerHTML = list.map(g => `<div class="item"><div><b>${esc(g.name)}</b>${g.default ? ' <span class="dim" style="font-size:12px">built in</span>' : ''}</div>
    <div class="row"><span class="tag${g.running ? ' on' : ''}">${g.running ? 'RUNNING' : 'CLOSED'}</span>${g.default ? '' : `<button class="btn ghost small" data-rm="${esc(g.name)}">Remove</button>`}</div></div>`).join('');
}
$('addGame').onclick = async () => { const r = await call('games:add', $('gameName').value); if (!r.ok) return toast(r.message, true); $('gameName').value = ''; loadGames(); };
$('gameName').addEventListener('keydown', e => { if (e.key === 'Enter') $('addGame').click(); });
$('gameName').addEventListener('focus', async () => { $('procList').innerHTML = (await call('games:procs')).map(n => `<option value="${esc(n)}">`).join(''); });
$('refreshGames').onclick = loadGames;
$('gameList').addEventListener('click', async e => { const b = e.target.closest('[data-rm]'); if (b) { await call('games:remove', b.dataset.rm); loadGames(); } });

// ---------- View hooks ----------
hooks.game = { enter: () => { call('lb:watch', true); loadLb(); loadGames(); }, leave: () => call('lb:watch', false) };
hooks['tools/clips'] = { enter: () => loadClips(), leave: () => { try { $('clipVideo').pause(); } catch {} } };
hooks['tools/cross'] = { enter: loadCross };
hooks['tools/vitals'] = { enter: loadVitals };
hooks['tools/timer'] = { enter: readTimer };

// ---------- LIVE BOOST ----------
async function loadLb() {
  const g = await call('lb:get'); lbState = g.state; renderLb(g.state);
  document.querySelectorAll('[data-lb]').forEach(c => { c.checked = !!g.opts[c.dataset.lb]; });
}
document.querySelectorAll('[data-lb]').forEach(c => c.addEventListener('change', () => call('lb:opts', { [c.dataset.lb]: c.checked })));
$('lbToggle').onclick = async () => { $('lbToggle').disabled = true; await call('lb:set', !lbState.running); $('lbToggle').disabled = false; };
function renderLb(s) {
  $('lbToggle').textContent = s.running ? 'STOP LIVE BOOST' : 'START LIVE BOOST';
  $('lbToggle').className = 'btn ' + (s.running ? 'danger' : 'primary');
  $('lbSub').textContent = !s.running ? 'Off. Start it, then launch a game.' : s.status === 'boosting' ? `Boosting ${s.game}. ${s.limited || 0} background process(es) limited.` : 'Waiting for a game. Add games in My games.';
  $('lbGame').textContent = s.game || '-';
  const rows = s.procs || []; $('lbCount').textContent = rows.length ? `(${rows.length})` : '';
  $('lbRows').innerHTML = rows.length ? rows.map(p => `<tr><td>${esc(p.name)}</td><td>${p.id}</td><td>${p.cpu}%</td><td>${esc(p.pri)}</td><td>${p.tag === 'GAME' ? '<span class="pill game">GAME</span>' : p.tag === 'LIMITED' ? '<span class="pill lim">LIMITED</span>' : ''}</td></tr>`).join('')
    : '<tr><td colspan="5" class="empty">Start Live Boost to see processes.</td></tr>';
}
lbListeners.push(s => { if (currentView === 'game') renderLb(s); });
statsListeners.add(s => {
  if (currentView !== 'game') return;
  $('lbCpu').textContent = s.cpu + '%'; $('lbRam').textContent = gb(s.ramUsed) + ' GB'; $('lbGpu').textContent = s.gpu == null ? 'N/A' : s.gpu + '%';
});

// ---------- EDITOR ----------
let clipItems = [], clipSel = null, clipFolder = '', tS = 0, tE = 0, previewing = false, exporting = false;
const clipV = $('clipVideo');
const fmtT = s => { s = Math.round(Math.max(0, +s || 0) * 10) / 10; const m = Math.floor(s / 60); return m + ':' + (s - m * 60).toFixed(1).padStart(4, '0'); };
const parseT = v => { const p = String(v).trim().replace(',', '.').split(':').map(Number); return !p.length || p.some(x => !isFinite(x) || x < 0) ? NaN : p.reduce((a, x) => a * 60 + x, 0); };
const clipDur = () => (isFinite(clipV.duration) ? clipV.duration : 0);
const r1 = x => Math.round(x * 10) / 10;

function drawTrim() {
  const d = clipDur(); if (!d) return;
  const a = tS / d * 100, b = tE / d * 100;
  $('trRange').style.left = a + '%'; $('trRange').style.width = (b - a) + '%';
  $('trS').style.left = a + '%'; $('trE').style.left = b + '%';
  if (document.activeElement !== $('clipStart')) $('clipStart').value = fmtT(tS);
  if (document.activeElement !== $('clipEnd')) $('clipEnd').value = fmtT(tE);
  $('clipLen').textContent = 'Length ' + fmtT(tE - tS);
}
function setStart(t) {
  const d = clipDur(); if (!d) return;
  tS = Math.min(Math.max(0, r1(t)), d - 0.1);
  if (tS > tE - 0.1) tE = d;            // moved past the end: push the end out instead of refusing
  drawTrim();
}
function setEnd(t) {
  const d = clipDur(); if (!d) return;
  tE = Math.min(Math.max(0.1, r1(t)), d);
  if (tE < tS + 0.1) tS = 0;            // moved before the start: pull the start back
  drawTrim();
}
function resetTrim() { const d = clipDur(); tS = 0; tE = d; previewing = false; drawTrim(); }

function updHead() {
  const d = clipDur(); if (!d) return;
  const t = clipV.currentTime;
  $('trPlay').style.left = (t / d * 100) + '%'; $('clipNow').textContent = fmtT(t);
  if (previewing && t >= tE) { clipV.pause(); previewing = false; }
}
let headRaf = 0;
function headLoop() { updHead(); if (!clipV.paused && !clipV.ended) headRaf = requestAnimationFrame(headLoop); }
clipV.addEventListener('play', () => { cancelAnimationFrame(headRaf); headLoop(); });
['seeked', 'timeupdate', 'pause'].forEach(ev => clipV.addEventListener(ev, updHead));
clipV.addEventListener('pause', () => { if (clipV.currentTime < tE - 0.05) previewing = false; });
clipV.addEventListener('loadedmetadata', () => { resetTrim(); updHead(); });

// drag the handles, or click the bar to jump
let drag = null; const track = $('trTrack');
const timeAt = ev => { const r = track.getBoundingClientRect(); return Math.min(1, Math.max(0, (ev.clientX - r.left) / r.width)) * clipDur(); };
function dragMove(ev) {
  const t = timeAt(ev);
  if (drag === 's') { setStart(t); clipV.currentTime = tS; }
  else if (drag === 'e') { setEnd(t); clipV.currentTime = Math.max(0, tE - 0.05); }
  else clipV.currentTime = t;
}
track.addEventListener('pointerdown', ev => {
  if (!clipDur()) return;
  const h = ev.target.closest('.tr-h'); drag = h ? h.dataset.h : 'seek'; previewing = false;
  track.setPointerCapture(ev.pointerId); dragMove(ev); ev.preventDefault();
});
track.addEventListener('pointermove', ev => { if (drag) dragMove(ev); });
['pointerup', 'pointercancel'].forEach(n => track.addEventListener(n, () => { drag = null; }));

$('clipSetS').onclick = () => setStart(clipV.currentTime);
$('clipSetE').onclick = () => setEnd(clipV.currentTime);
$('clipReset').onclick = resetTrim;
$('clipPreview').onclick = () => { if (!clipDur()) return toast('Pick a clip first.', true); clipV.currentTime = tS; previewing = true; clipV.play().catch(() => {}); };
for (const [id, fn] of [['clipStart', setStart], ['clipEnd', setEnd]]) {
  const el = $(id);
  el.addEventListener('change', () => { const v = parseT(el.value); if (isFinite(v)) { fn(v); if (id === 'clipStart') clipV.currentTime = tS; } el.value = fmtT(id === 'clipStart' ? tS : tE); });
  el.addEventListener('keydown', e => { if (e.key === 'Enter') el.blur(); });
}
document.addEventListener('keydown', e => {          // I = start, O = end (only while the clip editor is on screen)
  if (!clipV.offsetParent || e.ctrlKey || e.metaKey || e.altKey || /^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName)) return;
  const k = e.key.toLowerCase();
  if (k === 'i') { $('clipSetS').click(); e.preventDefault(); } else if (k === 'o') { $('clipSetE').click(); e.preventDefault(); }
});

async function loadClips(folder) {
  const r = await call('clips:get', folder); clipFolder = r.folder; clipItems = r.items;
  $('clipFolder').textContent = r.folder;
  $('clipList').innerHTML = r.items.length ? r.items.map((c, i) => `<button class="clip${clipSel === c.file ? ' sel' : ''}" data-i="${i}"><b>${esc(c.name)}</b><small>${new Date(c.mtime).toLocaleString()} · ${(c.size / 1048576).toFixed(1)} MB</small></button>`).join('') : '<div class="empty">No clips found in this folder.</div>';
  if (!r.ffmpeg) say('clipResult', { ok: false, message: 'Export is unavailable: ffmpeg is not bundled in this build.' });
}
$('clipList').addEventListener('click', e => {
  const b = e.target.closest('.clip'); if (!b) return; const c = clipItems[+b.dataset.i]; clipSel = c.file;
  previewing = false; tS = tE = 0; $('clipStart').value = $('clipEnd').value = fmtT(0); $('clipLen').textContent = 'Length 0:00.0';
  $('clipVideo').src = c.url; $('clipHint').textContent = c.name;
  document.querySelectorAll('.clip').forEach(x => x.classList.toggle('sel', x === b));
});
$('clipChoose').onclick = async () => { const r = await call('clips:choose'); if (!r.canceled) { clipSel = null; loadClips(r.folder); } };
$('clipRefresh').onclick = () => loadClips(clipFolder);
$('clipExport').onclick = async () => {
  if (!clipSel) return toast('Pick a clip first.', true);
  if (exporting) return;
  if (tE - tS < 0.2) return toast('The selected part is too short. Drag the handles apart.', true);
  exporting = true; $('clipExport').disabled = true;
  $('clipResult').textContent = 'Exporting… please wait'; $('clipResult').className = 'result';
  try {
    const r = await call('clips:trim', { file: clipSel, start: tS, end: tE, precise: $('clipPrecise').checked });
    say('clipResult', r); if (r.ok) loadClips(clipFolder);
  } finally { exporting = false; $('clipExport').disabled = false; }
};
$('clipOpen').onclick = () => clipSel && call('clips:open', clipSel);
$('clipReveal').onclick = () => clipSel && call('clips:reveal', clipSel);
$('clipDelete').onclick = async () => {
  if (!clipSel || !await ask('Move this clip to the Recycle Bin?', { ok: 'Move', danger: true })) return;
  $('clipVideo').removeAttribute('src'); $('clipVideo').load();
  await call('clips:delete', clipSel); clipSel = null; loadClips(clipFolder);
};

// ---------- CROSSHAIR ----------
const XCOL = ['#22c55e', '#60a5fa', '#facc15', '#e879f9', '#ffffff', '#fb7185'];
let xcfg = null, xTimer = null;
function drawPreview() { const cv = $('xPreview'); window.drawCrosshair(cv.getContext('2d'), xcfg, cv.width, cv.height); }
function xUi() {
  $('xEnabled').checked = xcfg.enabled; $('xAuto').checked = xcfg.autoShow;
  document.querySelectorAll('#xShape button').forEach(b => b.classList.toggle('active', b.dataset.v === xcfg.shape));
  $('xColors').innerHTML = XCOL.map(c => `<button class="sw${c === xcfg.color ? ' sel' : ''}" data-c="${c}" style="background:${c}" aria-label="${c}"></button>`).join('');
  [['xSize', 'size', 'xSizeV'], ['xGap', 'gap', 'xGapV'], ['xThick', 'thickness', 'xThickV'], ['xOp', 'opacity', 'xOpV']].forEach(([id, k, v]) => { $(id).value = xcfg[k]; $(v).textContent = xcfg[k]; });
  drawPreview();
}
async function loadCross() { xcfg = await call('cross:get'); xUi(); }
function xSave(p) { Object.assign(xcfg, p); xUi(); clearTimeout(xTimer); xTimer = setTimeout(() => call('cross:set', p), 120); }
$('xEnabled').onchange = e => xSave({ enabled: e.target.checked }); $('xAuto').onchange = e => xSave({ autoShow: e.target.checked });
$('xShape').addEventListener('click', e => { const b = e.target.closest('button'); if (b) xSave({ shape: b.dataset.v }); });
$('xColors').addEventListener('click', e => { const b = e.target.closest('.sw'); if (b) xSave({ color: b.dataset.c }); });
[['xSize', 'size'], ['xGap', 'gap'], ['xThick', 'thickness'], ['xOp', 'opacity']].forEach(([id, k]) => $(id).addEventListener('input', e => xSave({ [k]: +e.target.value })));

// ---------- VITALS ----------
let vcfg = null;
function vUi() {
  $('vEnabled').checked = vcfg.enabled;
  document.querySelectorAll('#vCorner button').forEach(b => b.classList.toggle('active', b.dataset.v === vcfg.corner));
  document.querySelectorAll('[data-vi]').forEach(c => { c.checked = !!vcfg[c.dataset.vi]; });
}
async function loadVitals() { vcfg = await call('vitals:get'); vUi(); }
$('vEnabled').onchange = async e => { vcfg = await call('vitals:set', { enabled: e.target.checked }); vUi(); };
$('vCorner').addEventListener('click', async e => { const b = e.target.closest('button'); if (b) { vcfg = await call('vitals:set', { corner: b.dataset.v }); vUi(); } });
document.querySelectorAll('[data-vi]').forEach(c => c.addEventListener('change', async () => { vcfg = await call('vitals:set', { [c.dataset.vi]: c.checked }); vUi(); }));
statsListeners.add(s => {
  if (currentView !== 'tools/vitals') return;
  $('vCpu').textContent = s.cpu + '%'; $('vGpu').textContent = s.gpu == null ? 'N/A' : s.gpu + '%';
  $('vRam').textContent = gb(s.ramUsed) + ' GB'; $('vVram').textContent = s.vramUsed == null ? 'N/A' : gb(s.vramUsed) + ' GB';
});

// ---------- TIMER RES ----------
async function readTimer() {
  const t = await call('timer:query'), f = v => v == null ? 'N/A' : v.toFixed(3) + ' ms';
  document.querySelector('[data-t="best"]').textContent = t.best ? `SET LOWEST (${t.best.toFixed(3)} ms)` : 'SET LOWEST (best)';
  $('tCur').textContent = f(t.cur); $('tBest').textContent = f(t.best); $('tWorst').textContent = f(t.worst); $('tHelper').textContent = t.active ? 'running' : 'off';
}
document.querySelectorAll('[data-t]').forEach(b => b.addEventListener('click', async () => { await call('timer:start', b.dataset.t === 'best' ? 'best' : +b.dataset.t); setTimeout(readTimer, 1500); }));
$('tStop').onclick = async () => { await call('timer:stop'); setTimeout(readTimer, 500); };
$('tRead').onclick = readTimer;
$('tGlobal').onclick = async () => say('tResult', await call('timer:global'));

// ---------- KEYBOOST ----------
$('kSpeed').oninput = e => { $('kSpeedV').textContent = e.target.value; }; $('kDelay').oninput = e => { $('kDelayV').textContent = e.target.value; };
$('kApply').onclick = async () => say('kResult', await call('keys:apply', { speed: +$('kSpeed').value, delay: +$('kDelay').value }));

// ---------- LOOKUP + APPEARANCE ----------
$('discordLookup').onclick = async () => say('discordResult', await call('lookup:open', { kind: 'discord', value: $('discordId').value }));
$('steamLookup').onclick = async () => say('steamResult', await call('lookup:open', { kind: 'steam', value: $('steamId').value }));
$('chooseBackground').onclick = async () => { const r = await call('appearance:choose'); if (r.canceled) return; if (r.background) { setWallpaper(r.background); say('backgroundStatus', { ok: true, message: 'Background saved.' }); } else say('backgroundStatus', r); };
$('resetBackground').onclick = async () => { await call('appearance:reset'); setWallpaper(null); say('backgroundStatus', { ok: true, message: 'Default background restored.' }); };
