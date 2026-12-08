// ---------- FIVEM: action cards (run once) and toggle cards (on/off, can be switched back) ----------
const fmb = b => b >= 1073741824 ? (b / 1073741824).toFixed(1) + ' GB' : b >= 1048576 ? Math.round(b / 1048576) + ' MB' : b > 0 ? Math.max(1, Math.round(b / 1024)) + ' KB' : 'empty';
let fmInfo = null, fmLb = null, fmQos = null;

const FM_GROUPS = [
  { title: 'Cache & files', cards: [
    { k: 'c-cache', type: 'action', title: 'Clear cache', desc: 'cache, server-cache and server-cache-priv. Fixes most loading and texture problems. game-storage is kept.', size: 'cache', run: () => call('fivem:clean', 'cache') },
    { k: 'c-nui', type: 'action', title: 'Clear NUI storage', desc: 'Server UI data (phone, HUD, menus). Fixes broken or frozen server UIs. Servers may ask settings again.', size: 'nui', run: () => call('fivem:clean', 'nui') },
    { k: 'c-logs', type: 'action', title: 'Clear logs', desc: 'Old FiveM log files.', size: 'logs', run: () => call('fivem:clean', 'logs') },
    { k: 'c-crash', type: 'action', title: 'Clear crash dumps', desc: 'Crash reports, often hundreds of MB.', size: 'crashes', run: () => call('fivem:clean', 'crashes') }
  ] },
  { title: 'Network & ping', cards: [
    { k: 'n-flush', type: 'action', title: 'Flush DNS', desc: 'Clears stale name lookups. Run it when a server will not resolve.', run: () => call('net:apply', { flush: true }).then(r => ({ ok: !r.failed.length, message: r.failed.length ? 'Flush failed.' : 'DNS cache flushed.' })) },
    { k: 'n-nagle', type: 'cat', id: 'net-nagle', title: 'Nagle / Delayed ACK off', desc: 'TCP packets are sent at once. Applies after reconnect or reboot.' },
    { k: 'n-thr', type: 'cat', id: 'net-throttle', title: 'Network throttling off', desc: 'Windows stops limiting network while media plays.' },
    { k: 'n-dns', type: 'cat', id: 'net-dns', title: 'Fast DNS', desc: 'Cloudflare 1.1.1.1 + Google 8.8.8.8 on active adapters.' },
    { k: 'q-pie', type: 'qos', id: 'pie', title: 'QoS priority (b3889)', desc: 'Network priority for FiveM_b3889_GTAProcess.exe.' },
    { k: 'q-pie2', type: 'qos', id: 'pie2', title: 'QoS priority (b3258)', desc: 'Network priority for FiveM_b3258_GTAProcess.exe.' }
  ] },
  { title: 'Graphics', cards: [
    { k: 'g-boost', type: 'action', title: 'Graphics boost', desc: 'Lowers shadows, reflections, grass and effects in your settings file. V-Sync off. Close FiveM first. Original is saved.', run: async () => { if (!await ask('Lower graphics settings?\nShadows, reflections and effects go down for more FPS. Your original file is saved and can be restored.', { ok: 'Lower settings' })) return null; return call('gta:boost', { crowd: ls.get('fmCrowd', false), ultra: ls.get('fmUltra', false) }); } },
    { k: 'g-crowd', type: 'opt', id: 'fmCrowd', title: 'Lower crowd & distance', desc: 'Used by Graphics boost: fewer peds and cars, shorter detail range. Biggest gain in busy areas.' },
    { k: 'g-ultra', type: 'opt', id: 'fmUltra', title: 'Ultra low', desc: 'Used by Graphics boost: shaders and filtering to minimum, HD streaming off. Ugly, but every frame.' },
    { k: 'g-rest', type: 'action', title: 'Restore graphics', desc: 'Puts your original settings file back.', run: () => call('gta:restore') }
  ] },
  { title: 'Performance', cards: [
    { k: 'p-live', type: 'live', title: 'Live Boost', desc: 'While FiveM runs: priority High, busy background apps lowered, RAM trimmed. Undone when the game closes.' },
    { k: 'p-prio', type: 'lb', id: 'gamePriority', title: 'Game priority High', desc: 'Part of Live Boost.' },
    { k: 'p-ccd', type: 'lb', id: 'ccd', title: 'Pin to first CCD', desc: 'Dual-CCD Ryzen only (7950X3D / 9950X3D). Test it: can raise or lower FPS.' },
    { k: 'p-pcore', type: 'lb', id: 'pcore', title: 'Pin to P-cores', desc: 'Hybrid Intel only (12th gen and newer). Keeps FiveM off the E-cores. Test it: can raise or lower FPS.' },
    { k: 'p-gpu', type: 'cat', id: 'gpu-pref', title: 'FiveM on the fast GPU', desc: 'High-performance GPU preference for FiveM and GTA V.' }
  ] }
];
const FM_CARDS = new Map(FM_GROUPS.flatMap(g => g.cards.map(c => [c.k, c])));

function fmState(c) {
  if (c.type === 'cat') return activeSet.has(c.id);
  if (c.type === 'opt') return !!ls.get(c.id, false);
  if (c.type === 'lb') return !!(fmLb && fmLb[c.id]);
  if (c.type === 'live') return !!lbState.running;
  if (c.type === 'qos') return !!(fmQos && fmQos[c.id]);
  return false;
}
function renderFm() {
  let n = 0;
  $('fmGroups').innerHTML = FM_GROUPS.map(g => `<div class="ac-group"><h3 class="cap">${esc(g.title.toUpperCase())} <span>${g.cards.length} items</span></h3><div class="acards">${g.cards.map(c => {
    const act = c.type === 'action', on = !act && fmState(c);
    const meta = act ? (c.size ? (fmInfo && fmInfo.sizes ? fmb(fmInfo.sizes[c.size]) : '…') : 'Run once') : (on ? 'On' : 'Off');
    return `<div class="acard${on ? ' on' : ''}" data-k="${c.k}"><div class="ac-top"><span class="num">${String(++n).padStart(2, '0')}</span><span class="tag">${act ? 'ACTION' : 'TOGGLE'}</span></div><b>${esc(c.title)}</b><p>${esc(c.desc)}</p>
      <div class="ac-foot"><span class="meta">${meta}</span>${act ? '<button class="ac-run" data-run>Run <span>→</span></button>' : `<label class="switch"><input type="checkbox" data-tg${on ? ' checked' : ''}><span></span></label>`}</div></div>`;
  }).join('')}</div></div>`).join('');
}

async function loadFm() {
  renderFm();
  try { if (typeof loadCats === 'function') await loadCats(); } catch {}
  const [info, lbg, q] = await Promise.all([call('fivem:info'), call('lb:get'), call('qos:get')]);
  fmInfo = info; fmLb = lbg && lbg.opts; fmQos = q && q.on;
  $('fmChip').textContent = info.installed ? (info.running ? 'RUNNING' : 'DETECTED') : 'NOT FOUND';
  $('fmChip').className = 'chip' + (info.installed ? ' ok' : ' warn');
  $('fmPath').textContent = info.installed ? info.dir : 'FiveM was not found in %LOCALAPPDATA%\\FiveM';
  renderFm();
}

$('fmGroups').addEventListener('click', async e => {
  const btn = e.target.closest('[data-run]'); if (!btn) return;
  const c = FM_CARDS.get(btn.closest('.acard').dataset.k);
  btn.disabled = true; btn.firstChild.textContent = 'Running ';
  let r; try { r = await c.run(); } catch (err) { r = { ok: false, message: String(err.message || err) }; }
  btn.disabled = false; btn.firstChild.textContent = 'Run ';
  if (!r) return;
  toast(r.message || r.error || 'Done.', r.ok === false); say('fpsResult', r);
  if (c.size) { fmInfo = await call('fivem:info'); renderFm(); }
});
$('fmGroups').addEventListener('change', async e => {
  const tg = e.target.closest('[data-tg]'); if (!tg) return;
  const card = tg.closest('.acard'), c = FM_CARDS.get(card.dataset.k), want = tg.checked;
  tg.disabled = true; card.querySelector('.meta').textContent = 'Working…';
  let r = { ok: true };
  try {
    if (c.type === 'opt') ls.set(c.id, want);
    else if (c.type === 'lb') fmLb = await call('lb:opts', { [c.id]: want });
    else if (c.type === 'live') await call('lb:set', want);
    else if (c.type === 'cat') {
      const ids = new Set(activeSet); want ? ids.add(c.id) : ids.delete(c.id);
      r = await call('cat:set', [...ids]); if (r.active) setActiveTweaks(r.active);
    } else if (c.type === 'qos') {
      const st = { pie: false, pie2: false, pie3: false, pie4: false, ...(fmQos || {}), [c.id]: want };
      card.querySelector('.meta').textContent = 'Applying… (up to a minute)';
      r = await call('qos:apply', st); const q = await call('qos:get'); fmQos = q && q.on;
    }
  } catch (err) { r = { ok: false, message: String(err.message || err) }; }
  if (r.message || r.error) toast(r.message || r.error, r.ok === false);
  renderFm();
});
lbListeners.push(() => { if (currentView === 'fivem') renderFm(); });

hooks.fivem = { enter: loadFm };
