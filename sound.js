// ---------- SOUND: realtime volume mixer, output / mic picker ----------
// All numbers come from a Windows Core Audio helper that polls every ~60 ms while this page is open.
// Sliders send changes at once (throttled to ~30 ms) and ignore the echo while you drag, so they never jump.
const snd = { devs: null, state: null, devSig: '', rows: new Map(), order: '', lock: {}, lv: null, raf: 0, fatal: null, icons: new Map(), micPref: ls.get('sndMic', true) };
const SM = {
  o: { vol: 'sndOutVol', val: 'sndOutVal', mute: 'sndOutMute', meter: 'sndOutMeter', box: 'sndOutBox', cv: 'ovol', cm: 'omute' },
  i: { vol: 'sndInVol', val: 'sndInVal', mute: 'sndInMute', meter: 'sndInMeter', box: 'sndInBox', cv: 'ivol', cm: 'imute' }
};
const now = () => performance.now();

// ----- sending (leading + trailing throttle, so the last value always arrives) -----
const sent = {}, trail = {};
function sendNow(key, payload) { sent[key] = now(); call('sound:cmd', payload); }
function sendThrottled(key, payload) {
  const wait = 30 - (now() - (sent[key] || 0));
  clearTimeout(trail[key]);
  if (wait <= 0) sendNow(key, payload); else trail[key] = setTimeout(() => sendNow(key, payload), wait);
}
const hold = key => { snd.lock[key] = now() + 450; };
const locked = key => now() < (snd.lock[key] || 0);

// ----- one slider + mute + meter, used for output, mic and every app -----
function bindSlider(inp, key, mk) {
  inp.addEventListener('input', () => { hold(key); inp.dataset.v = inp.value; paintVal(inp); sendThrottled(key, mk(+inp.value)); });
  inp.addEventListener('wheel', e => {
    e.preventDefault(); if (inp.disabled) return;
    const v = Math.max(0, Math.min(100, +inp.value + (e.deltaY < 0 ? 2 : -2)));
    inp.value = v; inp.dispatchEvent(new Event('input'));
  }, { passive: false });
}
function paintVal(inp) { const v = inp.closest('.snd-master, .snd-row').querySelector('.snd-val'); v.textContent = inp.value; }
function paintMute(btn, muted) { btn.innerHTML = icon(muted ? 'mute' : 'vol'); btn.classList.toggle('on', !!muted); btn.setAttribute('aria-pressed', muted ? 'true' : 'false'); btn.title = muted ? 'Unmute' : 'Mute'; }
function setMeter(el, p) { if (el) el.style.transform = 'scaleX(' + (p / 100).toFixed(2) + ')'; }

// ----- master (output / mic) -----
function setMaster(k, o) {
  const m = SM[k], inp = $(m.vol), box = $(m.box);
  box.classList.toggle('off', !o.ok);
  inp.disabled = !o.ok; $(m.mute).disabled = !o.ok;
  if (!o.ok) { $(m.val).textContent = '--'; paintMute($(m.mute), false); return; }
  if (!locked(k)) { if (+inp.value !== o.vol) inp.value = o.vol; $(m.val).textContent = inp.value; }
  paintMute($(m.mute), o.mute); box.classList.toggle('muted', !!o.mute);
}
['o', 'i'].forEach(k => {
  const m = SM[k];
  bindSlider($(m.vol), k, v => ({ k: m.cv, v }));
  $(m.mute).onclick = () => { const on = !$(m.mute).classList.contains('on'); paintMute($(m.mute), on); sendNow(k + 'm', { k: m.cm, v: on }); };
});

// ----- devices -----
function fillDevs(boxId, list, def, flow) {
  const box = $(boxId);
  box.innerHTML = list.length
    ? list.map(x => `<button type="button" class="dev${x.id === def ? ' on' : ''}" data-flow="${flow}" data-id="${esc(x.id)}"><span class="dot"></span><span class="dn">${esc(x.name)}</span></button>`).join('')
    : `<div class="empty">No ${flow === 'out' ? 'output' : 'input'} device found.</div>`;
}
function renderDevs(d, force) {
  if (!d) return;
  const sig = JSON.stringify([d.out, d.in, d.outDef, d.inDef]);
  if (sig === snd.devSig && !force) return;
  snd.devSig = sig; snd.devs = d;
  fillDevs('sndOutDevs', d.out, d.outDef, 'out'); fillDevs('sndInDevs', d.in, d.inDef, 'in');
}
document.querySelectorAll('.dev-list').forEach(box => box.addEventListener('click', e => {
  const b = e.target.closest('.dev'); if (!b || b.classList.contains('on')) return;
  box.querySelectorAll('.dev').forEach(x => x.classList.toggle('on', x === b));
  sendNow('def' + b.dataset.flow, { k: 'def', flow: b.dataset.flow, id: b.dataset.id });
  setTimeout(() => renderDevs(snd.devs, true), 2500);   // if Windows refused, go back to what is really selected
}));

// ----- apps -----
function makeRow(a) {
  const el = document.createElement('div'); el.className = 'snd-row'; el.dataset.id = a.id;
  el.innerHTML = '<div class="snd-ico"></div><div class="snd-name"><b></b><small></small></div>' +
    '<div class="snd-ctl"><input type="range" min="0" max="100" step="1" value="0"><div class="meter"><i></i></div></div><span class="snd-val mono">0</span><button type="button" class="snd-mute"></button>';
  const r = { el, id: a.id, inp: el.querySelector('input'), meter: el.querySelector('.meter i'), mute: el.querySelector('.snd-mute'), ico: el.querySelector('.snd-ico'), name: el.querySelector('b'), sub: el.querySelector('small') };
  const key = 'a' + a.id;
  bindSlider(r.inp, key, v => ({ k: 'svol', id: a.id, v }));
  r.mute.onclick = () => { const on = !r.mute.classList.contains('on'); paintMute(r.mute, on); el.classList.toggle('muted', on); sendNow(key + 'm', { k: 'smute', id: a.id, v: on }); };
  return r;
}
function paintIcon(r, a) {
  if (r.exe === a.exe && r.icoDone) return;
  r.exe = a.exe; r.icoDone = true;
  if (a.sys) { r.ico.innerHTML = icon('vol'); return; }
  r.ico.textContent = (a.name || '?').trim().charAt(0).toUpperCase();
  if (!a.exe) return;
  const put = url => { if (url && r.exe === a.exe) r.ico.innerHTML = `<img alt="" src="${esc(url)}">`; };
  if (snd.icons.has(a.exe)) return put(snd.icons.get(a.exe));
  call('sound:icon', a.exe).then(u => { snd.icons.set(a.exe, u); put(u); }).catch(() => {});
}
function syncApps(apps) {
  const box = $('sndApps'), ids = new Set(apps.map(a => a.id));
  for (const [id, r] of snd.rows) if (!ids.has(id)) { r.el.remove(); snd.rows.delete(id); }
  let created = false;
  for (const a of apps) {
    let r = snd.rows.get(a.id);
    if (!r) { r = makeRow(a); snd.rows.set(a.id, r); created = true; }
    paintIcon(r, a);
    if (r.name.textContent !== a.name) r.name.textContent = a.name;
    const sub = a.sys ? 'Windows sounds' : a.on ? 'Playing' : 'Idle';
    if (r.sub.textContent !== sub) r.sub.textContent = sub;
    r.el.title = a.exe || '';
    r.el.classList.toggle('idle', !a.on);
    if (!locked('a' + a.id)) { if (+r.inp.value !== a.vol) r.inp.value = a.vol; r.el.querySelector('.snd-val').textContent = r.inp.value; }
    paintMute(r.mute, a.mute); r.el.classList.toggle('muted', !!a.mute);
  }
  const order = apps.map(a => a.id).join(',');
  if (order !== snd.order || created) { snd.order = order; for (const a of apps) box.appendChild(snd.rows.get(a.id).el); }
  const empty = box.querySelector('.empty');
  if (apps.length && empty) empty.remove();
  if (!apps.length && !empty) box.innerHTML = '<div class="empty">No app has played sound yet. Start something and it appears here.</div>';
}

// ----- live data -----
function applyState(s) {
  snd.state = s; snd.fatal = null;
  setMaster('o', s.out); setMaster('i', s.in);
  $('sndMicLive').checked = snd.micPref;
  $('sndInBox').classList.toggle('nolive', !s.mic);
  syncApps(s.apps || []);
  $('sndLive').textContent = 'LIVE'; $('sndLive').classList.add('ok');
  $('sndSub').textContent = 'Changes apply instantly, and anything changed in Windows shows up here within a blink.';
}
function flushLv() {
  snd.raf = 0; const lv = snd.lv; if (!lv) return;
  setMeter($('sndOutMeter'), lv.o); setMeter($('sndInMeter'), lv.i);
  for (const [id, r] of snd.rows) setMeter(r.meter, (lv.a && lv.a[id]) || 0);
}
function showFatal(msg) {
  snd.fatal = msg;
  $('sndLive').textContent = 'ERROR'; $('sndLive').classList.remove('ok');
  $('sndSub').innerHTML = '';
  const t = document.createElement('span'); t.textContent = 'The sound helper could not start: ' + msg + ' ';
  const b = document.createElement('button'); b.className = 'btn small'; b.textContent = 'Retry';
  b.onclick = async () => { $('sndSub').textContent = 'Starting the audio engine…'; $('sndLive').textContent = 'STARTING'; await call('sound:restart'); };
  $('sndSub').append(t, b);
}
on('sound:event', e => {
  if (!e) return;
  if (e.t === 'state') { if (currentView === 'sound') applyState(e); }
  else if (e.t === 'devs') renderDevs(e);
  else if (e.t === 'lv') { snd.lv = e; if (currentView === 'sound' && !snd.raf) snd.raf = requestAnimationFrame(flushLv); }
  else if (e.t === 'err') toast(e.msg || 'Sound error', true);
  else if (e.t === 'fatal') showFatal(e.msg || 'unknown error');
  else if (e.t === 'down') { $('sndLive').textContent = 'RESTARTING'; $('sndLive').classList.remove('ok'); }
});

$('sndMicLive').onchange = e => { snd.micPref = e.target.checked; ls.set('sndMic', snd.micPref); call('sound:cmd', { k: 'mic', v: snd.micPref }); };

hooks.sound = {
  enter: async () => {
    $('sndMicLive').checked = snd.micPref;
    if (!snd.state) { $('sndLive').textContent = 'STARTING'; $('sndLive').classList.remove('ok'); }
    const r = await call('sound:watch', true);
    if (r && r.fatal) return showFatal(r.fatal);
    if (r && r.devs) renderDevs(r.devs, true);
    if (r && r.state && currentView === 'sound') applyState(r.state);
  },
  leave: () => { call('sound:watch', false); snd.lv = null; }
};
