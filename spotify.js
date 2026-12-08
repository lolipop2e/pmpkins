// ---------- Spotify remote (inside the Music page) ----------
// Commands go to the Spotify app through the main process. Nothing is polled unless this tab is on screen,
// the window is visible and Spotify is connected: one request every 3 s (10 s while a game is boosting), with the progress bar moved locally in between.
(() => {
  const sp = { cfg: null, st: null, timer: 0, tick: 0, busy: false, base: 0, baseAt: 0, seeking: false, lockVol: 0, lockSeek: 0, listsDone: false, mode: ls.get('muMode', 'local'), connecting: false, volT: 0 };
  const fmt = ms => { let s = Math.max(0, Math.floor((ms || 0) / 1000)); return Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0'); };
  const now = () => performance.now();
  const shown = () => currentView === 'music' && !document.hidden && sp.mode === 'spotify';

  function setMsg(t) { $('spMsg').textContent = t || ''; }
  function setupMsg(t, err) { const e = $('spSetupMsg'); e.textContent = t || ''; e.className = 'result' + (err ? ' err' : ''); }

  // ----- screens -----
  function showScreen() {
    const on = !!(sp.cfg && sp.cfg.connected);
    $('spSetup').classList.toggle('hidden', on); $('spMain').classList.toggle('hidden', !on);
  }
  function setMode(m) {
    sp.mode = m === 'spotify' ? 'spotify' : 'local'; ls.set('muMode', sp.mode);
    $('muLocal').classList.toggle('hidden', sp.mode !== 'local'); $('muSp').classList.toggle('hidden', sp.mode !== 'spotify');
    $('muCount').classList.toggle('hidden', sp.mode !== 'local');
    $('muMode').querySelectorAll('button').forEach(b => b.classList.toggle('active', b.dataset.m === sp.mode));
    $('muHeadSub').textContent = sp.mode === 'local' ? 'Plays your own songs from this PC and keeps playing while you use other pages.' : 'Remote control for the Spotify app on this PC.';
    if (sp.mode === 'spotify') enter(); else stop();
  }
  $('muMode').addEventListener('click', e => { const b = e.target.closest('button'); if (b && b.dataset.m !== sp.mode) setMode(b.dataset.m); });

  // ----- painting -----
  function paintCtrl() {
    const st = sp.st, ok = !!(st && st.active);
    const playing = ok && st.playing;
    $('spPlay').innerHTML = icon(playing ? 'pause' : 'play'); $('spPlay').title = playing ? 'Pause' : 'Play'; $('spPlay').setAttribute('aria-label', playing ? 'Pause' : 'Play');
    $('spDisc').classList.toggle('on', playing);
    $('spShuffle').classList.toggle('on', ok && st.shuffle); $('spShuffle').setAttribute('aria-pressed', ok && st.shuffle ? 'true' : 'false');
    const r = ok ? st.repeat : 'off';
    $('spRepeat').classList.toggle('on', r !== 'off'); $('spRepeat').setAttribute('aria-pressed', r !== 'off' ? 'true' : 'false');
    $('spRepeat').innerHTML = icon('repeat') + (r === 'track' ? '<em>1</em>' : '');
    $('spRepeat').title = r === 'off' ? 'Repeat: off' : r === 'track' ? 'Repeat: this track' : 'Repeat: playlist';
  }
  function paintState() {
    const st = sp.st;
    if (!st || !st.active) {
      $('spTitle').textContent = 'Nothing playing'; $('spSub').textContent = 'Open Spotify and press Play, or pick a playlist';
      $('spDevChip').textContent = ''; $('spSeek').max = 0; $('spSeek').value = 0; $('spCur').textContent = '0:00'; $('spDur').textContent = '0:00';
      $('spVol').disabled = true; $('spVolVal').textContent = '--';
      return paintCtrl();
    }
    $('spTitle').textContent = st.title; $('spSub').textContent = [st.artist, st.album].filter(Boolean).join(' · ') || ' ';
    $('spDevChip').textContent = st.device ? st.device.name : '';
    $('spDur').textContent = fmt(st.duration); $('spSeek').max = Math.floor(st.duration / 1000);
    const noVol = st.volume == null;
    $('spVol').disabled = noVol; $('spVol').title = noVol ? 'This device does not allow volume control' : '';
    if (!noVol && now() > sp.lockVol) { $('spVol').value = st.volume; $('spVolVal').textContent = st.volume; }
    if (noVol) $('spVolVal').textContent = '--';
    paintCtrl(); paintProgress();
  }
  function paintProgress() {
    const st = sp.st; if (!st || !st.active || sp.seeking || now() < sp.lockSeek) return;
    const pos = Math.min(st.duration || 0, sp.base + (st.playing ? now() - sp.baseAt : 0));
    $('spCur').textContent = fmt(pos); $('spSeek').value = Math.floor(pos / 1000);
  }
  function applyState(st) { sp.st = st; sp.base = st.progress || 0; sp.baseAt = now(); paintState(); }

  function lost(r) {   // login gone: back to the setup screen
    sp.cfg.connected = false; stop(); showScreen(); setupMsg(r.error || 'Spotify disconnected. Connect again.', true);
  }
  function fail(r) {
    if (r.auth) return lost(r);
    setMsg(r.error || 'Spotify error'); if (r.code === 'NO_DEVICE') loadDevices();
  }

  // ----- polling -----
  async function poll() {
    if (sp.busy || !shown() || !sp.cfg || !sp.cfg.connected) return;
    sp.busy = true;
    try {
      const r = await call('spotify:state');
      if (!shown()) return;
      if (!r.ok) return fail(r);
      setMsg(''); applyState(r.state);
    } finally { sp.busy = false; }
  }
  function start() { stop(); if (!shown() || !sp.cfg || !sp.cfg.connected) return; poll(); sp.tick = 0; sp.timer = setInterval(() => { paintProgress(); if (++sp.tick % (lbState && lbState.status === 'boosting' ? 10 : 3) === 0) poll(); }, 1000); }   // a game is running: check every 10 s instead of 3 s
  function stop() { clearInterval(sp.timer); sp.timer = 0; }

  // ----- lists -----
  async function loadDevices() {
    const r = await call('spotify:devices'), box = $('spDevs');
    if (!r.ok) { if (r.auth) return lost(r); box.innerHTML = `<div class="empty">${esc(r.error || 'Could not load devices.')}</div>`; return; }
    box.innerHTML = r.devices.length
      ? r.devices.map(d => `<button type="button" class="dev${d.active ? ' on' : ''}" data-id="${esc(d.id)}"><span class="dot"></span><span class="dn">${esc(d.name)} <small class="dim">${esc(d.type)}</small></span></button>`).join('')
      : '<div class="empty">No Spotify device found. Open the Spotify app on this PC, then press Refresh.</div>';
  }
  async function loadLists() {
    const r = await call('spotify:playlists'), box = $('spLists');
    if (!r.ok) { if (r.auth) return lost(r); box.innerHTML = `<div class="empty">${esc(r.error || 'Could not load playlists.')}</div>`; return; }
    sp.listsDone = true;
    box.innerHTML = r.playlists.length
      ? r.playlists.map(p => `<div class="mu-row sp-row" role="button" tabindex="0" data-uri="${esc(p.uri)}"><span class="mu-n">${icon('play')}</span><span class="mu-name">${esc(p.name)}</span></div>`).join('')
      : '<div class="empty">No playlists found in your Spotify library.</div>';
  }
  const chosenDevice = () => { const d = $('spDevs').querySelector('.dev.on') || $('spDevs').querySelector('.dev'); return d ? d.dataset.id : undefined; };

  // ----- commands -----
  async function send(c, local) {
    if (local && sp.st) { Object.assign(sp.st, local); sp.baseAt = now(); paintCtrl(); }
    if (c.k === 'play') window.dispatchEvent(new Event('pmp:spotify-play'));   // pause the local player
    const r = await call('spotify:cmd', c);
    if (!r.ok) { fail(r); return r; }
    setMsg(''); setTimeout(poll, 600); return r;
  }
  $('spPlay').onclick = () => {
    const st = sp.st;
    if (st && st.active) {
      const play = !st.playing;
      if (!play) sp.base = Math.min(st.duration, sp.base + (now() - sp.baseAt));   // freeze the bar where it stopped
      send({ k: play ? 'play' : 'pause' }, { playing: play });
    } else send({ k: 'play', device: chosenDevice() });
  };
  $('spNext').onclick = () => send({ k: 'next' });
  $('spPrev').onclick = () => send({ k: 'prev' });
  $('spShuffle').onclick = () => { const v = !(sp.st && sp.st.shuffle); send({ k: 'shuffle', v }, { shuffle: v }); };
  $('spRepeat').onclick = () => { const cur = (sp.st && sp.st.repeat) || 'off', v = cur === 'off' ? 'context' : cur === 'context' ? 'track' : 'off'; send({ k: 'repeat', v }, { repeat: v }); };
  $('spSeek').addEventListener('input', () => { sp.seeking = true; $('spCur').textContent = fmt(+$('spSeek').value * 1000); });
  $('spSeek').addEventListener('change', () => {
    const ms = +$('spSeek').value * 1000; sp.seeking = false; sp.lockSeek = now() + 1500;
    if (sp.st) { sp.base = ms; sp.baseAt = now(); }
    send({ k: 'seek', v: ms });
  });
  $('spVol').addEventListener('input', () => {
    const v = +$('spVol').value; sp.lockVol = now() + 1500; $('spVolVal').textContent = v;
    clearTimeout(sp.volT); sp.volT = setTimeout(() => send({ k: 'volume', v }), 150);
  });
  $('spVol').addEventListener('wheel', e => { e.preventDefault(); if ($('spVol').disabled) return; $('spVol').value = Math.max(0, Math.min(100, +$('spVol').value + (e.deltaY < 0 ? 3 : -3))); $('spVol').dispatchEvent(new Event('input')); }, { passive: false });
  $('spLists').addEventListener('click', e => { const r = e.target.closest('.mu-row'); if (r) send({ k: 'play', uri: r.dataset.uri, device: sp.st && sp.st.active ? undefined : chosenDevice() }); });
  $('spLists').addEventListener('keydown', e => { if ((e.key === 'Enter' || e.key === ' ') && e.target.classList.contains('mu-row')) { e.preventDefault(); e.target.click(); } });
  $('spDevs').addEventListener('click', async e => {
    const b = e.target.closest('.dev'); if (!b || b.classList.contains('on')) return;
    $('spDevs').querySelectorAll('.dev').forEach(x => x.classList.toggle('on', x === b));
    const r = await send({ k: 'transfer', device: b.dataset.id, play: !!(sp.st && sp.st.playing) });
    if (r && r.ok) setTimeout(loadDevices, 1500);
  });
  $('spRefresh').onclick = () => { setMsg(''); loadDevices(); poll(); if (!sp.listsDone) loadLists(); };

  // ----- connect / disconnect -----
  $('spDash').onclick = () => call('spotify:dashboard');
  $('spCopy').onclick = () => { const i = $('spRedirect'); i.select(); try { document.execCommand('copy'); toast('Redirect URI copied'); } catch { toast('Select the text and press Ctrl+C', true); } };
  $('spConnect').onclick = async () => {
    if (sp.connecting) return;
    const id = $('spId').value.trim();
    const s = await call('spotify:setId', id); if (!s.ok) return setupMsg(s.error, true);
    sp.connecting = true; $('spConnect').disabled = true; $('spCancel').classList.remove('hidden'); $('spLink').classList.remove('hidden'); setupMsg('Waiting for you to approve in the browser…');
    const r = await call('spotify:connect');
    sp.connecting = false; $('spConnect').disabled = false; $('spCancel').classList.add('hidden'); $('spLink').classList.add('hidden');
    if (!r.ok) return setupMsg(r.error || 'Could not connect.', true);
    sp.cfg = await call('spotify:get'); setupMsg(r.saved ? '' : 'Connected for this session only: Windows could not store the login securely.');
    showScreen(); sp.listsDone = false; enter();
  };
  $('spCancel').onclick = () => call('spotify:cancel');
  $('spLink').onclick = async () => {
    const r = await call('spotify:authUrl'); if (!r || !r.url) return toast('Press Connect first', true);
    try { await navigator.clipboard.writeText(r.url); toast('Link copied. Paste it in your browser.'); }
    catch { const t = document.createElement('textarea'); t.value = r.url; document.body.appendChild(t); t.select(); try { document.execCommand('copy'); toast('Link copied. Paste it in your browser.'); } catch { toast('Could not copy', true); } t.remove(); }
  };
  $('spDisconnect').onclick = async () => {
    await call('spotify:disconnect'); sp.cfg = await call('spotify:get'); sp.st = null; sp.listsDone = false; stop(); paintState(); showScreen(); setupMsg('Disconnected.');
  };

  // ----- page hooks (wrap the local player's hooks) -----
  async function enter() {
    if (sp.mode !== 'spotify') return;
    if (!sp.cfg) { sp.cfg = await call('spotify:get'); $('spRedirect').value = sp.cfg.redirect || ''; if (sp.cfg.clientId) $('spId').value = sp.cfg.clientId; }
    showScreen(); paintState();
    if (!sp.cfg.connected) return;
    start();
    if (!sp.listsDone) loadLists();
    loadDevices();
  }
  const base = hooks.music;
  hooks.music = { enter: () => { base.enter(); enter(); }, leave: () => { base.leave(); stop(); } };
  setMode(sp.mode);
})();
