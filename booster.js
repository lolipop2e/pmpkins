// ---------- GAME BOOSTER: installed games, art, Boost + Play ----------
// Only the selected game's picture is loaded, and icons load as the list is drawn, so memory stays low.
let games = [], libTab = ls.get('libTab', 'all'), libPick = ls.get('libPick', null), libLoaded = false;
const iconUrls = new Map();
const PALETTE = [['#3b1d8f', '#0f0a24'], ['#7a2b12', '#140a08'], ['#0f4c5c', '#071418'], ['#5b1450', '#12061a'], ['#1d3f8f', '#0a1024']];
const hashColor = s => PALETTE[[...s].reduce((a, ch) => a + ch.charCodeAt(0), 0) % PALETTE.length];

function libVisible() {
  const q = $('libSearch').value.trim().toLowerCase();
  return games.filter(g => (libTab === 'all' || (libTab === 'other' ? !['Steam', 'Epic'].includes(g.source) : g.source === libTab)) && (!q || g.name.toLowerCase().includes(q)));
}
function letterIcon(g) { return `<span class="gl-letter" style="background:linear-gradient(135deg,${hashColor(g.name)[0]},#000)">${esc(g.name.slice(0, 1))}</span>`; }
function renderLib() {
  const list = libVisible();
  $('libCount').textContent = `GAMES (${games.length})`;
  document.querySelectorAll('#libTabs button').forEach(b => b.classList.toggle('active', b.dataset.t === libTab));
  $('libItems').innerHTML = list.length ? list.map(g => `<button class="gl${g.id === libPick ? ' active' : ''}" data-id="${esc(g.id)}">${iconUrls.get(g.id) ? `<img src="${iconUrls.get(g.id)}" alt="">` : letterIcon(g)}<span><b>${esc(g.name)}</b><small>${esc(g.source)}</small></span></button>`).join('')
    : `<div class="empty">${games.length ? 'No match.' : 'No games found. Press + to add one.'}</div>`;
  loadIcons(list);
}
// Icons for the games on screen, in one call. A game added by hand may come back with its real name.
let iconBusy = false;
async function loadIcons(list) {
  const need = list.filter(g => !iconUrls.has(g.id)).map(g => g.id);
  if (iconBusy || !need.length) return; iconBusy = true;
  let r = null;
  try { r = await call('lib:icons', need); } catch {} finally { iconBusy = false; }
  const icons = (r && r.icons) || {};
  for (const id of need) iconUrls.set(id, icons[id] || (games.find(g => g.id === id) || {}).icon || null);
  if (r && r.renamed) return loadLib(true);
  for (const id of need) {
    const u = iconUrls.get(id), b = u && document.querySelector(`.gl[data-id="${CSS.escape(id)}"]`);
    if (b) { const old = b.querySelector('.gl-letter, img'); const img = new Image(); img.src = u; img.alt = ''; img.onerror = () => img.replaceWith(Object.assign(document.createElement('span'), { className: 'gl-letter', textContent: '?' })); if (old) old.replaceWith(img); }
  }
  paintStage();
}

function paintStage() {
  const g = games.find(x => x.id === libPick);
  const art = $('stageArt'), title = $('stageTitle');
  ['dockBoost', 'dockPlay', 'dockFolder'].forEach(id => { $(id).disabled = !g; });
  $('dockRemove').classList.toggle('hidden', !(g && g.custom));
  if (!g) { art.style.backgroundImage = ''; title.innerHTML = '<span class="st-empty">Pick a game on the left</span>'; $('dockName').textContent = 'Pick a game'; $('dockSub').textContent = 'Boost frees memory and arms Live Boost for that game'; $('dockIc').removeAttribute('src'); return; }
  const [c1, c2] = hashColor(g.name);
  art.style.backgroundImage = g.hero ? `linear-gradient(180deg,rgba(8,7,15,0) 45%,rgba(8,7,15,.92)),url("${g.hero}")` : `radial-gradient(120% 90% at 70% 20%,${c1},${c2} 70%)`;
  title.innerHTML = g.hero ? (g.logo ? `<img src="${g.logo}" alt="${esc(g.name)}">` : '') : `<span class="st-name">${esc(g.name)}</span>`;
  $('dockName').textContent = g.name;
  $('dockSub').innerHTML = `<span class="src">${esc(g.source)}</span> ${g.procs && g.procs.length ? 'Live Boost watches ' + esc(g.procs.join(', ')) : 'Program not found'}`;
  const ic = iconUrls.get(g.id) || g.icon; if (ic) $('dockIc').src = ic; else $('dockIc').removeAttribute('src');
}

async function loadLib(force) {
  $('libRefresh').disabled = true;
  try { games = await call('lib:list', !!force); if (!Array.isArray(games)) games = []; }
  catch { games = []; }
  $('libRefresh').disabled = false; libLoaded = true;
  if (!games.some(g => g.id === libPick)) libPick = games[0] ? games[0].id : null;
  renderLib(); paintStage();
}

$('libSearch').addEventListener('input', renderLib);
$('libTabs').addEventListener('click', e => { const b = e.target.closest('button'); if (!b) return; libTab = b.dataset.t; ls.set('libTab', libTab); renderLib(); });
$('libItems').addEventListener('click', e => { const b = e.target.closest('.gl'); if (!b) return; libPick = b.dataset.id; ls.set('libPick', libPick); document.querySelectorAll('.gl').forEach(x => x.classList.toggle('active', x === b)); paintStage(); });
$('libRefresh').onclick = () => { iconUrls.clear(); loadLib(true); };
$('libAdd').onclick = async () => { const r = await call('lib:add'); if (r && r.ok) loadLib(true); };
$('dockRemove').onclick = async () => { const g = games.find(x => x.id === libPick); if (!g) return; await call('lib:remove', g.exe); libPick = null; loadLib(true); };
$('dockFolder').onclick = () => libPick && call('lib:folder', libPick);
$('dockPlay').onclick = async () => { if (!libPick) return; const r = await call('lib:launch', libPick); toast(r.message || r.error, !r.ok); };

// ---------- Boost popup ----------
let dotTimer = null;
function modalStep(pct, label) {
  $('bmBar').style.width = pct + '%'; $('bmPct').textContent = pct; if (label) $('bmStep').textContent = label;
}
on('boost:progress', p => { if (!$('boostModal').classList.contains('hidden')) modalStep(p.pct, p.label); });
const tile = (big, small, cls = '') => `<div class="mt ${cls}"><b>${big}</b><small>${small}</small></div>`;
$('dockBoost').onclick = async () => {
  const g = games.find(x => x.id === libPick); if (!g) return;
  $('bmName').textContent = g.name;
  const ic = iconUrls.get(g.id) || g.icon; if (ic) $('bmIc').src = ic; else $('bmIc').removeAttribute('src');
  $('bmGrid').classList.add('hidden'); $('bmBtns').classList.add('hidden'); $('bmOk').classList.add('hidden');
  $('boostModal').classList.remove('hidden'); $('boostModal').classList.remove('done');
  modalStep(0, 'Preparing…');
  let d = 0; clearInterval(dotTimer); dotTimer = setInterval(() => { d = (d + 1) % 7; $('bmDots').textContent = '●'.repeat(d) + '○'.repeat(6 - d); }, 260);
  let r;
  try { r = await call('boost:run', g.id); } catch (e) { r = { ok: false, message: String(e.message || e) }; }
  clearInterval(dotTimer); $('bmDots').textContent = '●●●●●●';
  if (!r || !r.ok) { modalStep(100, (r && (r.message || r.error)) || 'Boost failed.'); $('bmBtns').classList.remove('hidden'); return; }
  modalStep(100, 'Ready to play');
  $('boostModal').classList.add('done'); $('bmOk').classList.remove('hidden');
  $('bmGrid').innerHTML = [
    tile(r.ram != null ? `+${r.ram.toLocaleString()} MB` : '–', 'RAM freed', 'g'),
    tile(r.trimmed != null ? r.trimmed : '–', 'Programs trimmed', 'g'),
    tile(r.dns ? 'Flushed' : 'Failed', 'DNS cache', r.dns ? 'g' : 'r'),
    tile(r.live ? 'Armed' : 'Off', 'Live Boost', r.live ? 'g' : 'r'),
    tile(esc(r.plan), 'Power plan'),
    tile(esc(r.tweaks), 'Tweaks active')
  ].join('') + (r.timer ? `<div class="m-note">Timer ${r.timer.toFixed(2)} ms · watching ${esc(r.watch || '-')}</div>` : '');
  $('bmGrid').classList.remove('hidden'); $('bmBtns').classList.remove('hidden');
};
$('bmClose').onclick = () => { $('boostModal').classList.add('hidden'); clearInterval(dotTimer); };
$('bmPlay').onclick = async () => { $('boostModal').classList.add('hidden'); if (libPick) { const r = await call('lib:launch', libPick); toast(r.message || r.error, !r.ok); } };
document.addEventListener('keydown', e => { if (e.key === 'Escape' && !$('boostModal').classList.contains('hidden') && !$('bmBtns').classList.contains('hidden')) $('bmClose').click(); });

hooks.booster = {
  enter: () => { if (!libLoaded) loadLib(false); else paintStage(); },
  // Leaving the page drops the big picture from memory.
  leave: () => { $('stageArt').style.backgroundImage = ''; }
};
