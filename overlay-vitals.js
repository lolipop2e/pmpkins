const box = document.getElementById('v');
window.overlay.onData(d => {
  const rows = [];
  if (d.cpu) rows.push(['CPU', `${d.cpu}%`]);
  if (d.gpu) rows.push(['GPU', d.gpu == null ? 'N/A' : `${d.gpu}%`]);
  if (d.ram) rows.push(['RAM', `${(d.ramUsed / 1024 ** 3).toFixed(1)} GB`]);
  if (d.vram) rows.push(['VRAM', d.vramUsed == null ? 'N/A' : `${(d.vramUsed / 1024 ** 3).toFixed(1)} GB`]);
  box.innerHTML = rows.map(([k, v]) => `<div><span>${k}</span><b>${v}</b></div>`).join('');
});
