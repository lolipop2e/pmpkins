// ---------- Text color wheel + background dim (Settings > Appearance) ----------
const root = document.documentElement.style;
const D_TEXT = '#e9ebf0';
let wh = { h: 0, s: 0, v: 1 };
function hsv2rgb(h, s, v) { const f = n => { const k = (n + h / 60) % 6; return v - v * s * Math.max(0, Math.min(k, 4 - k, 1)); }; return [f(5), f(3), f(1)].map(x => Math.round(x * 255)); }
function rgb2hsv(r, g, b) { r /= 255; g /= 255; b /= 255; const mx = Math.max(r, g, b), d = mx - Math.min(r, g, b); let h = 0; if (d) { h = mx === r ? ((g - b) / d) % 6 : mx === g ? (b - r) / d + 2 : (r - g) / d + 4; h *= 60; if (h < 0) h += 360; } return { h, s: mx ? d / mx : 0, v: mx }; }
const toHex = rgb => '#' + rgb.map(x => x.toString(16).padStart(2, '0')).join('');
const fromHex = hex => { const m = /^#?([0-9a-f]{6})$/i.exec(hex); if (!m) return null; const n = parseInt(m[1], 16); return rgb2hsv(n >> 16, (n >> 8) & 255, n & 255); };

function applyText(hex) {
  root.setProperty('--text', hex);
  root.setProperty('--muted', `color-mix(in srgb, ${hex} 68%, transparent)`);
  root.setProperty('--dim', `color-mix(in srgb, ${hex} 46%, transparent)`);
}
function resetText() { ['--text', '--muted', '--dim'].forEach(k => root.removeProperty(k)); }
function applyDim(d) { root.setProperty('--ov1', (d / 100).toFixed(2)); root.setProperty('--ov2', Math.min(1, d / 100 + 0.2).toFixed(2)); }

// Draw the wheel once (hue = angle, saturation = distance from centre). Never redrawn.
(function drawWheel() {
  const cv = $('wheel'), ctx = cv.getContext('2d'), n = cv.width, R = n / 2, img = ctx.createImageData(n, n);
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
    const dx = x + 0.5 - R, dy = y + 0.5 - R, r = Math.hypot(dx, dy), i = (y * n + x) * 4;
    if (r > R) continue;
    let a = Math.atan2(dy, dx) * 180 / Math.PI; if (a < 0) a += 360;
    const [cr, cg, cb] = hsv2rgb(a, Math.min(1, r / (R - 1)), 1);
    img.data[i] = cr; img.data[i + 1] = cg; img.data[i + 2] = cb; img.data[i + 3] = 255;
  }
  ctx.putImageData(img, 0, 0);
})();

function wheelUi() {
  const R = 72, ang = wh.h * Math.PI / 180, d = wh.s * (R - 1);
  $('wheelDot').style.left = (R + Math.cos(ang) * d) + 'px'; $('wheelDot').style.top = (R + Math.sin(ang) * d) + 'px';
  $('wBri').value = Math.round(wh.v * 100); $('wBriV').textContent = Math.round(wh.v * 100);
  $('wHex').textContent = toHex(hsv2rgb(wh.h, wh.s, wh.v)).toUpperCase();
}
function commitText(save) {
  const hex = toHex(hsv2rgb(wh.h, wh.s, wh.v)); applyText(hex); wheelUi();
  if (save) ls.set('textColor', hex);
}
function pick(e) {
  const b = $('wheel').getBoundingClientRect(), R = b.width / 2, dx = e.clientX - b.left - R, dy = e.clientY - b.top - R;
  let a = Math.atan2(dy, dx) * 180 / Math.PI; if (a < 0) a += 360;
  wh.h = a; wh.s = Math.min(1, Math.hypot(dx, dy) / (R - 1)); commitText(false);
}
let dragging = false;
$('wheelBox').addEventListener('pointerdown', e => { dragging = true; $('wheelBox').setPointerCapture(e.pointerId); pick(e); });
$('wheelBox').addEventListener('pointermove', e => { if (dragging) pick(e); });
$('wheelBox').addEventListener('pointerup', () => { if (dragging) { dragging = false; commitText(true); } });
$('wBri').addEventListener('input', e => { wh.v = e.target.value / 100; commitText(false); });
$('wBri').addEventListener('change', () => commitText(true));

const SW = ['#e9ebf0', '#ffffff', '#ffe9c7', '#a5f3fc', '#fde68a', '#bbf7d0'];
$('textSw').innerHTML = SW.map(c => `<button class="sw" data-c="${c}" style="background:${c}" aria-label="${c}"></button>`).join('');
$('textSw').addEventListener('click', e => { const b = e.target.closest('.sw'); if (!b) return; wh = fromHex(b.dataset.c); commitText(true); });
$('textReset').onclick = () => { resetText(); ls.set('textColor', null); wh = fromHex(D_TEXT); wheelUi(); root.removeProperty('--wadd'); ls.set('wt', null); $('wt').value = 0; $('wtV').textContent = 'Normal'; };

$('dim').addEventListener('input', e => { $('dimV').textContent = e.target.value; applyDim(+e.target.value); });
$('dim').addEventListener('change', e => ls.set('dim', +e.target.value));

const WT = { 0: 'Normal', 50: 'Medium', 100: 'Semi-bold', 150: 'Bold', 200: 'Heavy', 250: 'Heavy+', 300: 'Black' };
function applyWt(w) { root.setProperty('--wadd', w); $('wtV').textContent = WT[w] || w; }
$('wt').addEventListener('input', e => applyWt(+e.target.value));
$('wt').addEventListener('change', e => ls.set('wt', +e.target.value));

// Restore saved look on start
(function init() {
  const t = ls.get('textColor', null), d = ls.get('dim', null);
  wh = fromHex(t || D_TEXT) || { h: 0, s: 0, v: 0.92 };
  if (t) applyText(t);
  if (d != null) { $('dim').value = d; $('dimV').textContent = d; applyDim(d); }
  const w = ls.get('wt', null); if (w != null) { $('wt').value = w; applyWt(w); }
  wheelUi();
})();
