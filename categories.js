// ---------- Tweak categories: slider cards on the Overview and on each category page ----------
// The slider of a category turns on its first N tweaks (ordered safest first). Changes are only a draft
// until Apply is pressed; Apply changes exactly the difference, and every original value is kept for undo.
let catData = null, activeSet = new Set(), applying = null, hwInfo = null;
const drafts = new Map();   // catId -> Set of item ids wanted

const catOf = id => catData && catData.cats.find(c => c.id === id);
const wantedOf = c => drafts.get(c.id) || new Set(c.items.filter(i => activeSet.has(i.id)).map(i => i.id));
const prefixCount = (c, set) => { let k = 0; while (k < c.items.length && set.has(c.items[k].id)) k++; return k; };
const changesOf = c => { const w = wantedOf(c); return c.items.filter(i => w.has(i.id) !== activeSet.has(i.id)).length; };

function hwLine(id) {
  const si = typeof sysInfoCache !== 'undefined' && sysInfoCache, h = hwInfo || {};
  const j = a => (a && a.length ? a.join(' · ') : '');
  switch (id) {
    case 'cpu': return si ? si.cpu : '';
    case 'gpu': return si ? si.gpu : '';
    case 'net': return j(h.adapters) || 'Active network adapters';
    case 'mem': return h.ram && h.ram.length ? `${h.ram.length}× ${h.ram[0]}${si ? ` · ${gb(si.ramTotal)} GB` : ''}` : (si ? `${gb(si.ramTotal)} GB` : '');
    case 'disk': return j(h.disks) || 'Fixed drives';
    case 'input': return 'Mouse and keyboard';
    default: return si ? si.os : '';
  }
}

function cardHtml(c, full) {
  const items = full ? `<div class="cc-items">${c.items.map(i => `<button class="ti" data-item="${i.id}"><span class="tick"><svg class="ic"><use href="#i-check"/></svg></span><span class="ti-t"><b>${esc(i.label)}</b><small>${esc(i.desc)}</small></span>${i.reboot ? '<em>REBOOT</em>' : ''}<span class="ti-state"></span></button>`).join('')}</div>` : '';
  return `<div class="ccard${full ? ' full' : ''}" data-cat="${c.id}">
    <div class="cc-head"><span class="cc-ic"><svg class="ic"><use href="#i-${c.icon}"/></svg></span><b class="cc-name"${full ? '' : ` data-go="cat/${c.id}" title="Open ${esc(c.label)}"`}>${esc(c.label)}</b><span class="cc-count"></span><button class="wbtn sm" data-zero title="Set to 0% (undo this category)"><svg class="ic"><use href="#i-undo"/></svg></button></div>
    <div class="cc-hw"><span>${esc(c.label.toUpperCase())}</span><i>${esc(hwLine(c.id))}</i></div>
    <div class="cc-slider"><span>${full ? 'Tweak level' : esc(c.desc)}</span><input type="range" min="0" max="${c.items.length}" step="1" value="0" data-slider aria-label="${esc(c.label)} tweak level"><b class="cc-pct">0%</b></div>
    ${items}
    <div class="cc-foot hidden"><span class="cc-msg"></span><button class="btn ghost small" data-cancel>Cancel</button><button class="btn violet small" data-apply>Apply</button></div>
  </div>`;
}

// Updates every rendered card of a category in place (keeps the slider smooth while dragging).
function paintCat(c) {
  const w = wantedOf(c), n = c.items.length, on = c.items.filter(i => w.has(i.id)).length, pct = n ? Math.round(on / n * 100) : 0, ch = changesOf(c);
  const busy = applying === c.id;
  document.querySelectorAll(`.ccard[data-cat="${c.id}"]`).forEach(card => {
    const sl = card.querySelector('[data-slider]');
    if (document.activeElement !== sl) sl.value = on;
    sl.style.setProperty('--p', (n ? on / n * 100 : 0) + '%'); sl.disabled = !!applying;
    card.querySelector('.cc-pct').textContent = pct + '%';
    card.querySelector('.cc-count').textContent = `${c.items.filter(i => activeSet.has(i.id)).length}/${n}`;
    card.classList.toggle('lit', on > 0);
    card.querySelectorAll('.ti').forEach(b => {
      const id = b.dataset.item, want = w.has(id), is = activeSet.has(id);
      b.className = 'ti' + (want ? ' on' : '') + (want !== is ? ' pend' : '');
      b.querySelector('.ti-state').textContent = want !== is ? (want ? 'WILL TURN ON' : 'WILL UNDO') : (is ? 'ACTIVE' : '');
      b.disabled = !!applying;
    });
    const foot = card.querySelector('.cc-foot');
    foot.classList.toggle('hidden', !ch && !busy);
    if (!busy) card.querySelector('.cc-msg').textContent = `${ch} change${ch === 1 ? '' : 's'} not applied yet`;
    foot.querySelectorAll('button').forEach(b => { b.disabled = !!applying; });
  });
}

function paintOverview() {
  if (!catData) return;
  const total = catData.cats.reduce((a, c) => a + c.items.length, 0), act = activeSet.size;
  $('ovCount').textContent = act; $('ovTotal').textContent = total;
  $('ovBar').style.width = (total ? act / total * 100 : 0) + '%';
  const cats = catData.cats.filter(c => c.items.some(i => activeSet.has(i.id))).length;
  $('ovSub').textContent = act ? `${act} tweak${act === 1 ? '' : 's'} active in ${cats} categor${cats === 1 ? 'y' : 'ies'}. Settings > Restore defaults undoes everything.` : 'Nothing changed yet. Pick a category or press MAX FPS preset.';
  $('ovTiles').innerHTML = catData.cats.map(c => {
    const a = c.items.filter(i => activeSet.has(i.id)).length, n = c.items.length;
    return `<button class="tile${a ? ' lit' : ''}" data-go="cat/${c.id}"><span class="tile-ic"><svg class="ic"><use href="#i-${c.icon}"/></svg></span><span class="tile-t"><b>${esc(c.label)}</b><small>${a}/${n} active</small></span><i class="tile-bar"><i style="width:${n ? a / n * 100 : 0}%"></i></i></button>`;
  }).join('');
}

function renderCats() {
  if (!catData) return;
  paintOverview();
  if (currentView === 'home') $('ovCards').innerHTML = catData.cats.map(c => cardHtml(c, false)).join('');
  const [p, s] = currentView.split('/');
  if (p === 'cat') {
    const c = catOf(s); if (!c) return;
    $('catTitle').textContent = c.label; $('catDesc').textContent = c.desc; $('catIcon').setAttribute('href', '#i-' + c.icon);
    $('catCards').innerHTML = cardHtml(c, true);
  }
  catData.cats.forEach(paintCat);
}
function setActiveTweaks(list) { activeSet = new Set(list || []); drafts.clear(); renderCats(); }

async function loadCats() {
  if (!catData) { catData = await call('cat:get'); activeSet = new Set(catData.active); }
  renderCats();
  if (!hwInfo) { try { if (typeof loadSysInfo === 'function') await loadSysInfo(); hwInfo = await call('sys:hw'); } catch {} document.querySelectorAll('.ccard').forEach(card => { const i = card.querySelector('.cc-hw i'); if (i) i.textContent = hwLine(card.dataset.cat); }); }
}

function setDraft(c, set) {
  const cur = new Set(c.items.filter(i => activeSet.has(i.id)).map(i => i.id));
  if (set.size === cur.size && [...set].every(x => cur.has(x))) drafts.delete(c.id); else drafts.set(c.id, set);
  paintCat(c);
}

async function applyCat(c) {
  if (applying) return;
  const w = wantedOf(c), ids = new Set([...activeSet].filter(id => !c.items.some(i => i.id === id)));
  w.forEach(id => ids.add(id));
  const ch = changesOf(c);
  if (!ch) return;
  applying = c.id; catData.cats.forEach(paintCat);
  document.querySelectorAll(`.ccard[data-cat="${c.id}"] .cc-msg`).forEach(m => { m.textContent = 'Applying…'; });
  let r;
  try { r = await call('cat:set', [...ids]); } finally { applying = null; }
  if (r && r.active) { activeSet = new Set(r.active); drafts.delete(c.id); }
  renderCats();
  toast(r ? (r.message || r.error) : 'Failed.', !r || r.ok === false);
  if (currentView.startsWith('cat/')) say('catResult', r || { ok: false, message: 'Failed.' });
}

on('cat:progress', p => {
  if (!applying) return;
  document.querySelectorAll(`.ccard[data-cat="${applying}"] .cc-msg`).forEach(m => { m.textContent = `${p.pct}% · ${p.label}`; });
});

// One delegated handler for every card (overview + category page).
document.addEventListener('input', e => {
  const sl = e.target.closest('[data-slider]'); if (!sl) return;
  const c = catOf(sl.closest('.ccard').dataset.cat), k = +sl.value;
  setDraft(c, new Set(c.items.slice(0, k).map(i => i.id)));
});
document.addEventListener('click', e => {
  const card = e.target.closest('.ccard'); if (!card || !catData) return;
  const c = catOf(card.dataset.cat);
  const ti = e.target.closest('.ti');
  if (ti) { const w = new Set(wantedOf(c)); w.has(ti.dataset.item) ? w.delete(ti.dataset.item) : w.add(ti.dataset.item); return setDraft(c, w); }
  if (e.target.closest('[data-zero]')) return setDraft(c, new Set());
  if (e.target.closest('[data-cancel]')) { drafts.delete(c.id); return paintCat(c); }
  if (e.target.closest('[data-apply]')) return applyCat(c);
});
$('catZero').onclick = () => { const c = catOf(currentView.split('/')[1]); if (c) setDraft(c, new Set()); };
$('catFull').onclick = () => { const c = catOf(currentView.split('/')[1]); if (c) setDraft(c, new Set(c.items.map(i => i.id))); };

for (const id of SUBS.cat) hooks['cat/' + id] = { enter: () => { $('catResult').textContent = ''; loadCats(); } };
const _homeEnter = hooks.home.enter;
hooks.home.enter = async () => { await _homeEnter(); await loadCats(); };
window.renderCats = renderCats; window.setActiveTweaks = setActiveTweaks;
// Undo-everything in Settings also clears the slider state.
window.reloadCats = async () => { catData = null; drafts.clear(); await loadCats(); };
