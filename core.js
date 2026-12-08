const $ = id => document.getElementById(id);
const call = (ch, ...a) => window.pmpkins.invoke(ch, ...a);
const on = (ch, cb) => window.pmpkins.on(ch, cb);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const icon = n => `<svg class="ic"><use href="#i-${n}"/></svg>`;
const gb = b => (b / 1024 ** 3).toFixed(1);
const ls = { get: (k, d) => { try { const v = localStorage.getItem('fc.' + k); return v == null ? d : JSON.parse(v); } catch { return d; } }, set: (k, v) => { try { localStorage.setItem('fc.' + k, JSON.stringify(v)); } catch {} } };

let toastTimer;
function toast(msg, err) {
  const t = $('toast'); t.textContent = msg; t.className = 'toast' + (err ? ' err' : '');
  clearTimeout(toastTimer); toastTimer = setTimeout(() => t.classList.add('hidden'), 3600);
}
function say(id, r) { const el = $(id); el.textContent = (r && (r.message || r.error)) || ''; el.className = 'result' + (r && r.ok === false ? ' err' : ''); }
function setWallpaper(url) { document.documentElement.style.setProperty('--wallpaper', url ? `url("${url}")` : 'none'); document.documentElement.classList.toggle('has-wp', !!url); }

// ---------- Console (drawer, hidden by default) ----------
function addLog(msg, kind, t) {
  const box = $('consoleLines'), d = document.createElement('div');
  d.className = kind || ''; d.textContent = new Date(t || Date.now()).toTimeString().slice(0, 8) + ' ' + msg;
  box.appendChild(d); while (box.children.length > 150) box.removeChild(box.firstChild);
  if (!$('console').classList.contains('hidden')) box.scrollTop = box.scrollHeight;
}
on('log', l => addLog(l.msg, l.kind, l.t));
$('clearLog').onclick = () => { $('consoleLines').textContent = ''; };
$('logToggle').onclick = () => { const c = $('console'); c.classList.toggle('hidden'); if (!c.classList.contains('hidden')) $('consoleLines').scrollTop = 1e9; };

// ---------- Views ----------
// A view is "page" or "page/sub". Each view may register hooks[view] = { enter, leave }.
// Polling (stats, probes, processes) only runs while its view is on screen AND the window is visible.
const hooks = {};
const SUBS = { cat: ['cpu', 'gpu', 'net', 'mem', 'svc', 'win', 'disk', 'input'], tools: ['cross', 'vitals', 'clips', 'timer', 'lookup'] };
const lastSub = ls.get('sub', {});
let currentView = '';
function normView(v) {
  let [p, s] = String(v || 'home').split('/');
  if (!$('page-' + p)) { p = 'home'; s = null; }
  if (SUBS[p]) { if (!SUBS[p].includes(s)) s = SUBS[p].includes(lastSub[p]) ? lastSub[p] : SUBS[p][0]; } else s = null;
  return s ? p + '/' + s : p;
}
function setView(v) {
  const full = normView(v); if (full === currentView) return;
  if (currentView && hooks[currentView] && hooks[currentView].leave) hooks[currentView].leave();
  currentView = full;
  const [p, s] = full.split('/');
  document.querySelectorAll('.page').forEach(x => x.classList.toggle('hidden', x.id !== 'page-' + p));
  document.querySelectorAll('#nav button').forEach(b => b.classList.toggle('active', b.dataset.view === full || b.dataset.view === p));
  const nb = document.querySelector(`#nav button[data-view="${full}"]`) || document.querySelector(`#nav button[data-view="${p}"]`);
  $('tbTitle').textContent = nb ? nb.textContent.trim() : '';
  document.querySelectorAll('.sub').forEach(x => x.classList.toggle('hidden', !(x.dataset.page === p && x.dataset.sub === s)));
  document.querySelectorAll('.subnav').forEach(n => n.querySelectorAll('button').forEach(b => b.classList.toggle('active', n.dataset.page === p && b.dataset.sub === s)));
  if (s) { lastSub[p] = s; ls.set('sub', lastSub); }
  $('content').scrollTop = 0;
  $('app').classList.toggle('wide', p === 'booster');
  if (!document.hidden && hooks[full] && hooks[full].enter) hooks[full].enter();
  statsSync();
  ls.set('view', full);
}
$('nav').addEventListener('click', e => { const b = e.target.closest('button'); if (b) setView(b.dataset.view); });
document.querySelectorAll('.subnav').forEach(n => n.addEventListener('click', e => { const b = e.target.closest('button'); if (b) setView(n.dataset.page + '/' + b.dataset.sub); }));
document.addEventListener('click', e => { const g = e.target.closest('[data-go]'); if (g) setView(g.dataset.go); });
// Minimized or covered window: stop all polling until it is visible again.
document.addEventListener('visibilitychange', () => {
  const h = hooks[currentView];
  if (document.hidden) { if (h && h.leave) h.leave(); } else if (h && h.enter) h.enter();
  statsSync();
});

// ---------- Shared live stats feed (one poller for every page) ----------
const STATS_VIEWS = new Set(['home', 'game', 'tools/vitals']);
const statsListeners = new Set();
let statsOn = false, statsTimer = null, statsToken = 0;
function statsSync() {
  const want = STATS_VIEWS.has(currentView) && !document.hidden;
  if (want === statsOn) return;
  statsOn = want; clearTimeout(statsTimer); const tok = ++statsToken;
  call('stats:watch', want);
  if (!want) return;
  const tick = async () => {
    if (tok !== statsToken) return;
    let s = null; try { s = await call('stats:get'); } catch {}
    if (tok !== statsToken) return;
    if (s) statsListeners.forEach(f => f(s));
    statsTimer = setTimeout(tick, 1500);
  };
  tick();
}

// ---------- Window buttons ----------
// ---------- Right side panel (PC info + Discord) ----------
function applyRail() { $('app').classList.toggle('no-rail', !ls.get('rail', false)); }
$('railToggle').onclick = () => { ls.set('rail', !ls.get('rail', false)); applyRail(); if ($('railOn')) $('railOn').checked = ls.get('rail', false); };
applyRail();
// Any script error is shown in the console drawer instead of failing silently.
window.addEventListener('error', e => addLog('UI error: ' + (e.message || e), 'err'));
window.addEventListener('unhandledrejection', e => addLog('UI error: ' + ((e.reason && e.reason.message) || e.reason), 'err'));

$('wMin').onclick = () => call('win:min'); $('wMax').onclick = () => call('win:max'); $('wClose').onclick = () => call('win:close');

// ---------- Live Boost state (shared) ----------
let lbState = { running: false, status: 'off' };
const lbListeners = [];
function paintLive(s) {
  $('liveDot').className = 'live-dot' + (s.running ? (s.status === 'boosting' ? ' boost' : ' on') : '');
  if ($('cLive')) $('cLive').checked = !!s.running;
  $('liveText').textContent = !s.running ? 'Live Boost off' : s.status === 'boosting' ? 'Boosting ' + (s.game || 'game') : 'Live Boost ready';
}
on('lb:update', s => { lbState = s; paintLive(s); lbListeners.forEach(f => f(s)); });

(async () => {
  const info = await call('app:info');
  $('verBadge').textContent = 'v' + info.version;
  $('adminBadge').textContent = info.admin ? 'ADMIN' : 'NOT ADMIN';
  $('adminBadge').className = 'badge ' + (info.admin ? 'ok' : 'warn');
  $('adminBadge').title = info.admin ? '' : 'Some tweaks need "Run as administrator"';
  const ap = await call('appearance:get'); if (ap.background) setWallpaper(ap.background);
  const lb = await call('lb:get'); lbState = lb.state; paintLive(lb.state);
})();

// Safety net: the page must never scroll as a whole (only .content scrolls). If anything pushes it, put it straight back.
window.addEventListener('scroll', () => { if (window.scrollX || window.scrollY) window.scrollTo(0, 0); }, true);
document.addEventListener('focusin', () => { const d = document.scrollingElement; if (d && (d.scrollTop || d.scrollLeft)) d.scrollTo(0, 0); });

// ----- In-app confirm dialog (replaces the grey Windows popup). ask(text, {ok, danger}) -> Promise<boolean>. First line = title, "- " lines = bullets. -----
function ask(text, o = {}) {
  return new Promise(resolve => {
    const lines = String(text).split('\n'), title = lines.shift(), bullets = [], para = [];
    for (const l of lines) { if (/^\s*-\s+/.test(l)) bullets.push(l.replace(/^\s*-\s+/, '')); else if (l.trim()) para.push(l.trim()); }
    const box = document.createElement('div'); box.className = 'dlg'; box.setAttribute('role', 'dialog'); box.setAttribute('aria-modal', 'true');
    const card = document.createElement('div'); card.className = 'dlg-card' + (o.danger ? ' danger' : '');
    const ic = document.createElement('div'); ic.className = 'dlg-ic'; ic.setAttribute('aria-hidden', 'true');
    ic.innerHTML = o.danger ? '<svg viewBox="0 0 24 24"><path d="M12 8v5M12 16.5h.01M10.3 3.9 2.6 17.5A2 2 0 0 0 4.3 20.5h15.4a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0z"/></svg>' : '<svg viewBox="0 0 24 24"><path d="m5 12.5 4.5 4.5L19 7.5"/></svg>';
    const body = document.createElement('div'); body.className = 'dlg-body';
    const h = document.createElement('h3'); h.textContent = title; body.appendChild(h);
    for (const t of para) { const p = document.createElement('p'); p.textContent = t; body.appendChild(p); }
    if (bullets.length) { const ul = document.createElement('ul'); for (const t of bullets) { const li = document.createElement('li'); li.textContent = t; ul.appendChild(li); } body.appendChild(ul); }
    const row = document.createElement('div'); row.className = 'dlg-row';
    const hint = document.createElement('span'); hint.className = 'dlg-hint'; hint.textContent = 'Esc to cancel';
    const no = document.createElement('button'); no.type = 'button'; no.className = 'btn ghost'; no.textContent = o.cancel || 'Cancel';
    const yes = document.createElement('button'); yes.type = 'button'; yes.className = 'btn ' + (o.danger ? 'danger solid' : 'violet'); yes.textContent = o.ok || 'Continue';
    row.append(hint, no, yes); body.appendChild(row); card.append(ic, body); box.appendChild(card);
    const prev = document.activeElement;
    const done = v => { document.removeEventListener('keydown', key, true); box.remove(); try { prev && prev.focus && prev.focus(); } catch {} resolve(v); };
    const key = e => { if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); done(false); } else if (e.key === 'Tab') { e.preventDefault(); (document.activeElement === yes ? no : yes).focus(); } };
    no.onclick = () => done(false); yes.onclick = () => done(true);
    box.addEventListener('mousedown', e => { if (e.target === box) done(false); });
    document.addEventListener('keydown', key, true);
    document.body.appendChild(box); yes.focus();
  });
}
