// Shared by the overlay window and the settings preview.
window.drawCrosshair = function (ctx, c, w, h) {
  ctx.clearRect(0, 0, w, h);
  const cx = w / 2, cy = h / 2, s = c.size, g = c.gap, t = c.thickness;
  ctx.globalAlpha = Math.max(0.05, c.opacity / 100);
  ctx.fillStyle = c.color; ctx.strokeStyle = c.color; ctx.lineWidth = t;
  const bar = (x, y, bw, bh) => ctx.fillRect(Math.round(x), Math.round(y), bw, bh);
  if (c.shape === 'dot') { ctx.beginPath(); ctx.arc(cx, cy, Math.max(1.5, t), 0, Math.PI * 2); ctx.fill(); }
  else if (c.shape === 'circle') { ctx.beginPath(); ctx.arc(cx, cy, s, 0, Math.PI * 2); ctx.stroke(); }
  else {
    bar(cx - t / 2, cy - g - s, t, s); bar(cx - t / 2, cy + g, t, s);
    bar(cx - g - s, cy - t / 2, s, t); bar(cx + g, cy - t / 2, s, t);
    if (c.shape === 'crossplus') { ctx.beginPath(); ctx.arc(cx, cy, Math.max(1.2, t / 2), 0, Math.PI * 2); ctx.fill(); }
  }
  ctx.globalAlpha = 1;
};
