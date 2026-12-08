// ---------- MUSIC: light local player ----------
(() => {
// One <audio> element streams a single file from disk. No tag parser, no cover art, no visualizer, no timers:
// the playlist is only file paths, and the page does nothing while it is hidden. Music keeps playing on other pages.
const mu = { list: [], idx: -1, audio: new Audio(), shuffle: ls.get('muShuffle', false), repeat: ls.get('muRepeat', 'all'), hist: [], seeking: false, loaded: false, failed: 0 };
mu.audio.preload = 'metadata';
mu.audio.volume = Math.min(1, Math.max(0, ls.get('muVol', 0.6)));

const fmtT = s => { if (!isFinite(s) || s < 0) s = 0; s = Math.floor(s); return Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0'); };
const cur = () => mu.list[mu.idx];
const visible = () => currentView === 'music' && !document.hidden;

function paintTitle() {
  const t = cur();
  $('muTitle').textContent = t ? t.name : 'Nothing playing';
  $('muSub').textContent = t ? `Track ${mu.idx + 1} of ${mu.list.length}` : (mu.list.length ? 'Pick a track to start' : 'Add songs or a folder to begin');
  if ('mediaSession' in navigator) { try { navigator.mediaSession.metadata = t ? new MediaMetadata({ title: t.name, artist: 'PMPKINS' }) : null; } catch {} }
}
function paintPlay() {
  const playing = !mu.audio.paused && !mu.audio.ended;
  $('muPlay').innerHTML = icon(playing ? 'pause' : 'play'); $('muPlay').title = playing ? 'Pause' : 'Play';
  $('muPlay').setAttribute('aria-label', playing ? 'Pause' : 'Play');
  $('muPage').classList.toggle('is-playing', playing);
  $('muList').querySelectorAll('.mu-row.now').forEach(r => r.classList.toggle('paused', !playing));
}
function paintModes() {
  $('muShuffle').classList.toggle('on', mu.shuffle); $('muShuffle').setAttribute('aria-pressed', mu.shuffle);
  const r = $('muRepeat'); r.classList.toggle('on', mu.repeat !== 'off'); r.setAttribute('aria-pressed', mu.repeat !== 'off');
  r.innerHTML = icon('repeat') + (mu.repeat === 'one' ? '<em>1</em>' : '');
  r.title = mu.repeat === 'off' ? 'Repeat: off' : mu.repeat === 'one' ? 'Repeat: this track' : 'Repeat: all';
}
function paintVol() {
  const v = mu.audio.volume; $('muVol').value = Math.round(v * 100); $('muVolVal').textContent = Math.round(v * 100);
  $('muMute').innerHTML = icon(v === 0 || mu.audio.muted ? 'mute' : 'vol');
}
function paintTime() {
  if (!visible() || mu.seeking) return;
  const d = mu.audio.duration, t = mu.audio.currentTime;
  $('muCur').textContent = fmtT(t); $('muDur').textContent = isFinite(d) ? fmtT(d) : '0:00';
  $('muSeek').max = isFinite(d) && d > 0 ? Math.floor(d) : 0; $('muSeek').value = Math.floor(t);
}
function renderList() {
  const box = $('muList');
  $('muCount').textContent = mu.list.length ? mu.list.length + (mu.list.length === 1 ? ' track' : ' tracks') : 'Empty';
  if (!mu.list.length) { box.innerHTML = '<div class="empty">No music yet. Use Add songs or Add folder.</div>'; return; }
  box.innerHTML = mu.list.map((t, i) => `<div class="mu-row${i === mu.idx ? ' now' : ''}" data-i="${i}" role="button" tabindex="0"><span class="mu-n">${i === mu.idx ? icon('note') : i + 1}</span><span class="mu-name">${esc(t.name)}</span><button type="button" class="mu-x" data-del="${i}" title="Remove from list" aria-label="Remove ${esc(t.name)}">${icon('x')}</button></div>`).join('');
  const now = box.querySelector('.now'); if (now && visible()) now.scrollIntoView({ block: 'nearest' });
}
function markNow(old) {
  const box = $('muList');
  const o = box.querySelector('.mu-row.now'); if (o) { o.classList.remove('now', 'paused'); const n = o.querySelector('.mu-n'); n.textContent = (+o.dataset.i) + 1; }
  const r = box.querySelector(`.mu-row[data-i="${mu.idx}"]`);
  if (r) { r.classList.add('now'); r.querySelector('.mu-n').innerHTML = icon('note'); if (visible()) r.scrollIntoView({ block: 'nearest' }); }
}

function load(i, autoplay) {
  if (i < 0 || i >= mu.list.length) return;
  mu.idx = i; ls.set('muLast', mu.list[i].file);
  mu.audio.src = mu.list[i].url;
  markNow(); paintTitle();
  $('muCur').textContent = '0:00'; $('muDur').textContent = '0:00'; $('muSeek').value = 0; $('muSeek').max = 0;
  if (autoplay) mu.audio.play().catch(() => {});
  paintPlay();
}
function pickNext(dir) {
  const n = mu.list.length; if (!n) return -1;
  if (mu.shuffle && n > 1 && dir > 0) { let j; do { j = Math.floor(Math.random() * n); } while (j === mu.idx); return j; }
  const j = mu.idx + dir;
  if (j >= 0 && j < n) return j;
  return mu.repeat === 'all' || dir < 0 ? (j + n) % n : -1;
}
function next(auto) {
  if (auto && mu.repeat === 'one') { mu.audio.currentTime = 0; mu.audio.play().catch(() => {}); return; }
  const j = pickNext(1); if (j < 0) { paintPlay(); return; }
  if (mu.idx >= 0) { mu.hist.push(mu.idx); if (mu.hist.length > 50) mu.hist.shift(); }
  load(j, true);
}
function prev() {
  if (mu.audio.currentTime > 3) { mu.audio.currentTime = 0; return; }
  const j = mu.hist.length ? mu.hist.pop() : pickNext(-1);
  if (j >= 0) load(j, true);
}
function toggle() {
  if (!mu.list.length) return;
  if (mu.idx < 0) return load(0, true);
  if (mu.audio.paused) mu.audio.play().catch(() => {}); else mu.audio.pause();
}

// ----- audio events -----
mu.audio.addEventListener('play', paintPlay);
mu.audio.addEventListener('pause', paintPlay);
mu.audio.addEventListener('ended', () => next(true));
mu.audio.addEventListener('timeupdate', paintTime);
mu.audio.addEventListener('loadedmetadata', () => { mu.failed = 0; paintTime(); });
mu.audio.addEventListener('error', () => {
  const t = cur(); if (!t) return;
  toast('Could not play: ' + t.name, true);
  if (++mu.failed < Math.min(mu.list.length, 5)) next(false); else { mu.failed = 0; paintPlay(); }
});

// ----- controls -----
$('muPlay').onclick = toggle;
$('muNext').onclick = () => next(false);
$('muPrev').onclick = prev;
$('muShuffle').onclick = () => { mu.shuffle = !mu.shuffle; ls.set('muShuffle', mu.shuffle); paintModes(); };
$('muRepeat').onclick = () => { mu.repeat = mu.repeat === 'all' ? 'one' : mu.repeat === 'one' ? 'off' : 'all'; ls.set('muRepeat', mu.repeat); paintModes(); };
$('muSeek').addEventListener('input', () => { mu.seeking = true; $('muCur').textContent = fmtT(+$('muSeek').value); });
$('muSeek').addEventListener('change', () => { mu.audio.currentTime = +$('muSeek').value; mu.seeking = false; });
$('muVol').addEventListener('input', () => { mu.audio.muted = false; mu.audio.volume = $('muVol').value / 100; ls.set('muVol', mu.audio.volume); paintVol(); });
$('muVol').addEventListener('wheel', e => { e.preventDefault(); $('muVol').value = Math.max(0, Math.min(100, +$('muVol').value + (e.deltaY < 0 ? 3 : -3))); $('muVol').dispatchEvent(new Event('input')); }, { passive: false });
$('muMute').onclick = () => { mu.audio.muted = !mu.audio.muted; paintVol(); };
$('muList').addEventListener('click', e => {
  const d = e.target.closest('[data-del]');
  if (d) { removeAt(+d.dataset.del); return; }
  const r = e.target.closest('.mu-row'); if (!r) return;
  const i = +r.dataset.i;
  if (i === mu.idx) toggle(); else { if (mu.idx >= 0) mu.hist.push(mu.idx); load(i, true); }
});
$('muList').addEventListener('keydown', e => { if ((e.key === 'Enter' || e.key === ' ') && e.target.classList.contains('mu-row')) { e.preventDefault(); e.target.click(); } });

function setItems(items, keepFile) {
  mu.list = items || [];
  if (keepFile) { const k = mu.list.findIndex(t => t.file === keepFile); mu.idx = k; }
  renderList(); paintTitle();
}
function removeAt(i) {
  const wasNow = i === mu.idx, file = cur() && cur().file;
  const list = mu.list.map(t => t.file); list.splice(i, 1);
  mu.hist = [];
  if (wasNow) { mu.audio.pause(); mu.audio.removeAttribute('src'); mu.audio.load(); mu.idx = -1; paintPlay(); }
  call('music:set', list).then(r => {
    setItems(r.items, wasNow ? null : file);
    if (wasNow && mu.list.length) { const j = Math.min(i, mu.list.length - 1); load(j, true); }
  });
}
$('muAdd').onclick = async () => { const r = await call('music:add'); if (r && r.items) { setItems(r.items, cur() && cur().file); toast('Songs added'); } };
$('muAddDir').onclick = async () => {
  const r = await call('music:addFolder');
  if (r && r.items) { setItems(r.items, cur() && cur().file); toast(r.added ? r.added + ' songs added' : 'No new songs found', !r.added); }
};
$('muClear').onclick = async () => {
  if (!mu.list.length) return;
  mu.audio.pause(); mu.audio.removeAttribute('src'); mu.audio.load(); mu.idx = -1; mu.hist = [];
  const r = await call('music:set', []); setItems(r.items); paintPlay(); paintTime();
  $('muCur').textContent = '0:00'; $('muDur').textContent = '0:00'; $('muSeek').value = 0;
};

// Keyboard media keys / Windows media overlay.
if ('mediaSession' in navigator) {
  const set = (a, f) => { try { navigator.mediaSession.setActionHandler(a, f); } catch {} };
  set('play', () => { if (mu.idx < 0) toggle(); else mu.audio.play().catch(() => {}); });
  set('pause', () => mu.audio.pause());
  set('previoustrack', prev); set('nexttrack', () => next(false));
}

window.addEventListener('pmp:spotify-play', () => mu.audio.pause());

// ----- load playlist lazily: only when the Music page is opened the first time -----
async function loadMusic() {
  if (mu.loaded) return; mu.loaded = true;
  const r = await call('music:get');
  setItems((r && r.items) || [], null);
  const last = ls.get('muLast', null), k = mu.list.findIndex(t => t.file === last);
  if (k >= 0 && mu.idx < 0) { mu.idx = k; mu.audio.src = mu.list[k].url; markNow(); paintTitle(); }
}
hooks.music = { enter: () => { paintModes(); paintVol(); paintPlay(); loadMusic().then(paintTime); paintTime(); }, leave: () => {} };
paintModes(); paintVol(); paintPlay();
})();
