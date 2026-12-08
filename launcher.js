let servers = [], selected = null, statusMap = {}, probing = false, probeTimer = null;

const launchOpts = () => ({ autoBoost: $('optAutoBoost').checked, closeBrowsers: $('optCloseBrowsers').checked });
$('optAutoBoost').checked = ls.get('autoBoost', true); $('optCloseBrowsers').checked = ls.get('closeBrowsers', false);
$('optAutoBoost').onchange = e => ls.set('autoBoost', e.target.checked);
$('optCloseBrowsers').onchange = e => ls.set('closeBrowsers', e.target.checked);

async function connect(address) {
  const r = await call('launch:connect', { address, ...launchOpts() });
  toast(r.message || r.error, !r.ok); loadRecent();
}
$('qcConnect').onclick = () => connect($('qcInput').value);
$('qcInput').addEventListener('keydown', e => { if (e.key === 'Enter') connect($('qcInput').value); });
async function loadRecent() {
  const list = await call('launch:recent');
  $('recent').innerHTML = list.length ? list.map(a => `<button data-a="${esc(a)}">${esc(a)}</button>`).join('') : '<span class="dim" style="font-size:12px">Nothing yet</span>';
}
$('recent').addEventListener('click', e => { const b = e.target.closest('button'); if (b) $('qcInput').value = b.dataset.a; });

const persist = () => call('servers:save', servers);
$('addToggle').onclick = () => { $('addForm').classList.toggle('hidden'); $('serverAddress').focus(); };
async function addServer() {
  const name = $('serverName').value.trim(), address = $('serverAddress').value.trim();
  if (!address) return toast('Enter an IP:Port or a Cfx join code.', true);
  if (servers.some(s => s.address.toLowerCase() === address.toLowerCase())) return toast('That server is already in your list.', true);
  servers.push({ id: crypto.randomUUID(), name: name || address, address, favorite: false });
  await persist(); $('serverName').value = ''; $('serverAddress').value = ''; $('addForm').classList.add('hidden');
  renderServers(); probeAll();
}
$('addServer').onclick = addServer;
$('serverAddress').addEventListener('keydown', e => { if (e.key === 'Enter') addServer(); });
$('refreshBtn').onclick = () => probeAll();

function renderServers() {
  const grid = $('serverGrid');
  $('srvCount').textContent = servers.length ? servers.length : '';
  if (!servers.length) { grid.innerHTML = '<div class="panel empty" style="grid-column:1/-1">No servers yet. Click “Add server” to save your first one.</div>'; return; }
  grid.innerHTML = [...servers].sort((a, b) => b.favorite - a.favorite).map(s => {
    const d = statusMap[s.id] || {}, st = d.online ? 'online' : d.checkedAt ? 'offline' : '';
    const label = d.online ? `Online · ${d.latency} ms` : d.checkedAt ? esc(d.error || 'Offline') : 'Checking…';
    const pct = d.online && d.maxPlayers ? Math.min(100, Math.round(d.players / d.maxPlayers * 100)) : 0;
    return `<article class="server-card${selected === s.id ? ' selected' : ''}" data-id="${s.id}">
      <div class="sc-top"><span class="sdot ${st}"></span><span class="sc-name" title="${esc(s.name)}">${esc(s.name)}</span>
        <button class="star${s.favorite ? ' on' : ''}" data-act="fav" title="Favorite">${icon('star')}</button><button class="del" data-act="del" title="Remove">${icon('trash')}</button></div>
      <div class="sc-addr">${esc(s.address)}</div>
      <div class="sc-meter"><div class="sc-count"><b>${d.online ? d.players : '–'}<span> / ${d.online && d.maxPlayers ? d.maxPlayers : '–'}</span></b><span>players</span></div><div class="bar"><i style="width:${pct}%"></i></div></div>
      <div class="sc-bottom"><span class="state ${st}">${label}</span><button class="btn primary small" data-act="join">${icon('play')}PLAY</button></div></article>`;
  }).join('');
}
$('serverGrid').addEventListener('click', async e => {
  const card = e.target.closest('.server-card'); if (!card) return;
  const s = servers.find(x => x.id === card.dataset.id); if (!s) return;
  const act = e.target.closest('[data-act]')?.dataset.act;
  if (act === 'fav') { s.favorite = !s.favorite; await persist(); renderServers(); }
  else if (act === 'del') {
    if (!await ask(`Remove “${s.name}”?\nIt is only removed from your list.`, { ok: 'Remove', danger: true })) return;
    servers = servers.filter(x => x.id !== s.id); delete statusMap[s.id]; if (selected === s.id) selected = null;
    await persist(); renderServers(); renderDetails();
  } else if (act === 'join') connect(s.address);
  else { selected = s.id; renderServers(); renderDetails(); }
});

function renderDetails() {
  const s = servers.find(x => x.id === selected), d = statusMap[selected] || {};
  if (!s) { $('serverDetails').className = 'details empty'; $('serverDetails').textContent = 'Select a server.'; $('detailSub').textContent = ''; $('playerList').className = 'players empty'; $('playerList').textContent = 'Select a server.'; $('playerCount').textContent = '0 visible'; return; }
  $('detailSub').textContent = s.address; $('serverDetails').className = 'details';
  $('serverDetails').innerHTML = [['Game type', d.gametype], ['Map', d.map], ['Server version', d.version], ['Game build', d.build], ['Resources', d.resources], ['Slots', d.online ? `${d.players} / ${d.maxPlayers || '–'}` : '–']]
    .map(([k, v]) => `<div class="detail"><small>${k}</small><b>${esc(v ?? '–')}</b></div>`).join('');
  $('playerCount').textContent = `${(d.playerList || []).length} visible`; renderPlayers();
}
function renderPlayers() {
  const list = (statusMap[selected] || {}).playerList || [], q = $('playerSearch').value.toLowerCase();
  const f = list.filter(p => p.name.toLowerCase().includes(q));
  $('playerList').className = 'players';
  $('playerList').innerHTML = f.length ? f.map(p => `<div class="player"><span>${esc(p.name)}</span><small>${p.ping ?? '–'} ms</small></div>`).join('') : '<div class="empty">No names exposed by this server, or nothing matches.</div>';
}
$('playerSearch').addEventListener('input', renderPlayers);

async function probeAll() {
  if (probing) return; probing = true;
  try { const res = await Promise.all([...servers].map(async s => [s.id, await call('servers:probe', s)])); for (const [id, r] of res) statusMap[id] = r; renderServers(); renderDetails(); }
  finally { probing = false; }
}
function scheduleProbe() { clearTimeout(probeTimer); probeTimer = setTimeout(async () => { if (!document.hidden && currentView === 'launcher') await probeAll(); scheduleProbe(); }, 30000); }
hooks.launcher = { enter: () => { probeAll(); loadRecent(); } };

(async () => { servers = await call('servers:get'); renderServers(); loadRecent(); scheduleProbe(); })();
