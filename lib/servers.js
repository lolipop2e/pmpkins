async function fetchJson(url, ms) {
  const r = await fetch(url, { signal: AbortSignal.timeout(ms) });
  if (!r.ok) throw new Error(`HTTP ${r.status}`);
  return r.json();
}
const cfxCache = new Map();
async function resolveCfx(code) {
  if (cfxCache.has(code)) return cfxCache.get(code);
  const j = await fetchJson(`https://servers-frontend.fivem.net/api/servers/single/${code}`, 4500);
  const ep = (j?.Data?.connectEndPoints || [])[0];
  if (!ep) throw new Error('Server endpoint is hidden');
  const base = /^https?:/.test(ep) ? ep.replace(/\/$/, '') : `http://${ep}`;
  cfxCache.set(code, base);
  return base;
}
async function resolveBase(addr) {
  const cfx = addr.match(/^(?:https?:\/\/)?cfx\.re\/join\/([a-zA-Z0-9]+)$/);
  if (cfx) return resolveCfx(cfx[1]);
  const m = addr.match(/^(\[[0-9a-fA-F:]+\]|[^:/\s]+)(?::(\d{1,5}))?$/);
  if (!m) throw new Error('Invalid address. Use IP:Port or cfx.re/join/code');
  const host = m[1].replace(/^\[|\]$/g, '');
  const port = Math.min(65535, Math.max(1, Number(m[2] || 30120)));
  return `http://${host.includes(':') ? `[${host}]` : host}:${port}`;
}
const stripColors = s => String(s || '').replace(/\^[0-9]/g, '').trim();

async function probe(server) {
  const t0 = Date.now();
  try {
    const base = await resolveBase(String(server?.address || '').trim());
    const [dyn, info, raw] = await Promise.all([
      fetchJson(`${base}/dynamic.json`, 3500),
      fetchJson(`${base}/info.json`, 3500).catch(() => ({})),
      fetchJson(`${base}/players.json`, 3500).catch(() => [])
    ]);
    const playerList = Array.isArray(raw)
      ? raw.filter(p => p && typeof p.name === 'string' && p.name.trim() && p.name !== 'Player').map(p => ({ name: p.name, ping: p.ping ?? null })) : [];
    return {
      online: true, latency: Date.now() - t0,
      hostname: stripColors(dyn.hostname || info.vars?.sv_projectName || server.name || 'FiveM Server'),
      players: Number(dyn.clients ?? (Array.isArray(raw) ? raw.length : 0)),
      maxPlayers: Number(dyn.sv_maxclients || info.vars?.sv_maxClients || info.vars?.sv_maxclients || 0),
      gametype: dyn.gametype || '-', map: dyn.mapname || '-', version: info.server || '-', build: info.vars?.sv_enforceGameBuild || '-',
      resources: Array.isArray(info.resources) ? info.resources.length : '-', playerList, checkedAt: Date.now()
    };
  } catch (e) {
    return { online: false, error: e.name === 'TimeoutError' || e.name === 'AbortError' ? 'Timed out' : (e.message || 'Could not connect'), checkedAt: Date.now() };
  }
}

function validJoin(v) {
  v = String(v || '').trim().replace(/^https?:\/\//, '');
  const ok = /^(?:\[[0-9a-fA-F:]+\]|[a-zA-Z0-9.-]+)(?::\d{1,5})?$/.test(v) || /^cfx\.re\/join\/[a-zA-Z0-9]+$/.test(v);
  return ok ? v : null;
}

module.exports = { probe, validJoin };
