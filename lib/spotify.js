// Spotify remote control. PMPKINS never touches Spotify audio: it only sends commands (play, pause, next...)
// to the Spotify app through the official Web API, using the Authorization Code + PKCE flow (no client secret).
// The refresh token is stored encrypted with Windows (Electron safeStorage); the Client ID is not a secret.
const { shell, safeStorage } = require('electron');
const http = require('http');
const crypto = require('crypto');
const store = require('./store');

const PORT = 43821;
const REDIRECT = `http://127.0.0.1:${PORT}/callback`;   // 127.0.0.1 only: Spotify does not accept "localhost"; no "-" in the path (dashboard bug)
const SCOPES = 'user-read-playback-state user-modify-playback-state user-read-currently-playing playlist-read-private playlist-read-collaborative';
const ID_RE = /^[A-Za-z0-9]{20,64}$/;
const API = 'https://api.spotify.com/v1';

// The launcher runs elevated; opening the browser through explorer.exe starts it from the normal desktop shell
// (same approach as the fivem:// link). Falls back to shell.openExternal if explorer is not available.
function openUrl(url) {
  // shell.openExternal first (works when the app runs as admin); explorer / cmd start as fallbacks
  const cp = require('child_process');
  return shell.openExternal(url).catch(() => new Promise(resolve => {
    cp.execFile('explorer.exe', [url], { windowsHide: true }, () => {
      cp.execFile('cmd.exe', ['/c', 'start', '', url.replace(/&/g, '^&')], { windowsHide: true }, () => resolve());
    });
  }));
}

let tok = null, loaded = false, pending = null, lastUrl = '';   // tok = { access, refresh, exp }

const b64url = b => Buffer.from(b).toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const canSave = () => { try { return safeStorage.isEncryptionAvailable(); } catch { return false; } };

function persist() {
  try {
    if (!tok || !tok.refresh) return store.set('spTok', null);
    if (canSave()) store.set('spTok', safeStorage.encryptString(JSON.stringify({ r: tok.refresh })).toString('base64'));
  } catch {}
}
function load() {
  if (loaded) return; loaded = true;
  try {
    const raw = store.get('spTok', null);
    if (raw && canSave()) tok = { access: null, exp: 0, refresh: JSON.parse(safeStorage.decryptString(Buffer.from(raw, 'base64'))).r };
  } catch { tok = null; }
}

const clientId = () => store.get('spClientId', '');
function config() {
  load();
  return { clientId: clientId(), redirect: REDIRECT, connected: !!(tok && tok.refresh), canSave: canSave() };
}
function setClientId(id) {
  id = String(id || '').trim();
  if (id && !ID_RE.test(id)) return { ok: false, error: 'That does not look like a Client ID. Copy it from your app page on the Spotify dashboard.' };
  store.set('spClientId', id);
  return { ok: true };
}

// ----- token endpoint -----
async function tokenReq(params) {
  let r;
  try {
    r = await fetch('https://accounts.spotify.com/api/token', {
      method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams(params), signal: AbortSignal.timeout(12000)
    });
  } catch { return { ok: false, error: 'Could not reach Spotify. Check your connection.' }; }
  let j = {}; try { j = await r.json(); } catch {}
  if (!r.ok || !j.access_token) {
    const e = j.error || '';
    return { ok: false, bad: e === 'invalid_grant' || e === 'invalid_client', error: e === 'invalid_client' ? 'Spotify rejected this Client ID.' : e === 'invalid_grant' ? 'The Spotify login expired. Connect again.' : 'Spotify login failed' + (j.error_description ? ': ' + j.error_description : '.') };
  }
  return { ok: true, j };
}
function keep(j) {
  tok = { access: j.access_token, refresh: j.refresh_token || (tok && tok.refresh), exp: Date.now() + (j.expires_in || 3600) * 1000 - 60000 };
  persist();
}
async function access() {
  load();
  if (!tok || !tok.refresh) return null;
  if (tok.access && Date.now() < tok.exp) return tok.access;
  const r = await tokenReq({ grant_type: 'refresh_token', refresh_token: tok.refresh, client_id: clientId() });
  if (!r.ok) { if (r.bad) { tok = null; persist(); } return null; }
  keep(r.j); return tok.access;
}

// ----- login (opens the browser, waits for the redirect on 127.0.0.1) -----
const page = msg => `<!doctype html><meta charset="utf-8"><title>PMPKINS</title><body style="font:16px system-ui;background:#0b0b10;color:#eee;display:grid;place-items:center;height:100vh;margin:0"><p>${msg}</p>`;
function closePending() { if (pending) { clearTimeout(pending.timer); try { pending.server.close(); } catch {} pending = null; } }

async function connect() {
  const id = clientId();
  if (!ID_RE.test(id)) return { ok: false, error: 'Paste your Spotify Client ID first.' };
  closePending();
  const verifier = b64url(crypto.randomBytes(64));
  const challenge = b64url(crypto.createHash('sha256').update(verifier).digest());
  const state = b64url(crypto.randomBytes(16));
  const url = 'https://accounts.spotify.com/authorize?' + new URLSearchParams({
    client_id: id, response_type: 'code', redirect_uri: REDIRECT, scope: SCOPES, state, code_challenge_method: 'S256', code_challenge: challenge
  });
  lastUrl = url;
  const got = await new Promise(resolve => {
    const done = v => { closePending(); resolve(v); };
    const server = http.createServer((req, res) => {
      const u = new URL(req.url, REDIRECT);
      if (u.pathname !== '/callback') { res.writeHead(404); return res.end(); }
      const code = u.searchParams.get('code'), good = u.searchParams.get('state') === state && !!code;
      res.writeHead(good ? 200 : 400, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' });
      res.end(page(good ? 'Spotify connected. You can close this tab and go back to PMPKINS.' : 'Spotify did not connect. Go back to PMPKINS and try again.'));
      done(good ? { code } : { error: u.searchParams.get('error') === 'access_denied' ? 'You declined the Spotify login.' : 'Spotify did not return a login code. Check the Redirect URI in your app settings.' });
    });
    server.on('error', e => done({ error: e.code === 'EADDRINUSE' ? `Port ${PORT} is busy. Close the program using it and try again.` : 'Could not start the login listener.' }));
    server.listen(PORT, '127.0.0.1', () => {
      pending = { server, timer: setTimeout(() => done({ error: 'Login timed out. Press Connect to try again.' }), 180000) };
      openUrl(url).catch(() => done({ error: 'Could not open your browser.' }));
    });
  });
  if (!got.code) return { ok: false, error: got.error };
  const r = await tokenReq({ grant_type: 'authorization_code', code: got.code, redirect_uri: REDIRECT, client_id: id, code_verifier: verifier });
  if (!r.ok) return r;
  keep(r.j);
  return { ok: true, saved: canSave() };
}
const authUrl = () => ({ ok: !!(pending && lastUrl), url: pending ? lastUrl : '' });
function cancel() { closePending(); return { ok: true }; }
function disconnect() { tok = null; loaded = true; store.set('spTok', null); closePending(); return { ok: true }; }

// ----- Web API -----
async function api(method, p, query, body) {
  let t = await access();
  if (!t) return { ok: false, auth: true, error: 'Not connected to Spotify.' };
  const url = API + p + (query ? '?' + new URLSearchParams(query) : '');
  for (let attempt = 0; attempt < 2; attempt++) {
    let r;
    try {
      r = await fetch(url, { method, headers: { Authorization: 'Bearer ' + t, ...(body ? { 'Content-Type': 'application/json' } : {}) }, body: body ? JSON.stringify(body) : undefined, signal: AbortSignal.timeout(10000) });
    } catch { return { ok: false, error: 'Could not reach Spotify. Check your connection.' }; }
    if (r.status === 401 && attempt === 0) { tok && (tok.exp = 0); t = await access(); if (!t) return { ok: false, auth: true, error: 'The Spotify login expired. Connect again.' }; continue; }
    if (r.status === 204) return { ok: true, data: null };
    let j = null; try { j = await r.json(); } catch {}
    if (r.ok) return { ok: true, data: j };
    const reason = j && j.error && j.error.reason;
    if (r.status === 429) return { ok: false, error: `Spotify asked to slow down. Try again in ${r.headers.get('retry-after') || 'a few'}s.` };
    if (reason === 'PREMIUM_REQUIRED') return { ok: false, error: 'Spotify Premium is required to control playback.' };
    if (r.status === 404 && reason === 'NO_ACTIVE_DEVICE') return { ok: false, code: 'NO_DEVICE', error: 'No active Spotify device. Open the Spotify app on this PC and press Play once, or pick a device below.' };
    if (r.status === 403) return { ok: false, error: 'Spotify refused this request. If your app is in Development Mode, make sure this account is the app owner or added under User Management.' };
    return { ok: false, error: 'Spotify error ' + r.status + ((j && j.error && j.error.message) ? ': ' + j.error.message : '') };
  }
  return { ok: false, error: 'Spotify request failed.' };
}

function mapState(d) {
  if (!d || !d.device) return { active: false };
  const it = d.item || {};
  const artist = it.artists ? it.artists.map(a => a.name).join(', ') : ((it.show && it.show.name) || '');
  return {
    active: true, playing: !!d.is_playing,
    title: it.name || (d.currently_playing_type === 'ad' ? 'Advertisement' : 'Unknown'), artist, album: (it.album && it.album.name) || '',
    progress: d.progress_ms || 0, duration: it.duration_ms || 0,
    volume: d.device.volume_percent == null ? null : d.device.volume_percent,
    shuffle: !!d.shuffle_state, repeat: d.repeat_state || 'off',
    device: { id: d.device.id, name: d.device.name, type: d.device.type }
  };
}
async function state() {
  const r = await api('GET', '/me/player', { additional_types: 'episode' });
  return r.ok ? { ok: true, state: mapState(r.data) } : r;
}
async function devices() {
  const r = await api('GET', '/me/player/devices');
  if (!r.ok) return r;
  return { ok: true, devices: ((r.data && r.data.devices) || []).filter(d => d.id).map(d => ({ id: d.id, name: d.name, type: d.type, active: !!d.is_active })) };
}
async function playlists() {
  const out = []; let q = { limit: '50' };
  for (let i = 0; i < 3; i++) {
    const r = await api('GET', '/me/playlists', q);
    if (!r.ok) return r;
    for (const p of (r.data && r.data.items) || []) if (p && p.uri) out.push({ name: p.name || 'Untitled', uri: p.uri });
    if (!r.data || !r.data.next || out.length >= 150) break;
    q = { limit: '50', offset: String(out.length) };
  }
  return { ok: true, playlists: out };
}

const URI_RE = /^spotify:(playlist|album|artist):[A-Za-z0-9]+$/, DEV_RE = /^[A-Za-z0-9]+$/;
async function cmd(c) {
  c = c || {};
  const dev = c.device && DEV_RE.test(c.device) ? { device_id: c.device } : undefined;
  switch (c.k) {
    case 'play':
      if (c.uri && !URI_RE.test(c.uri)) return { ok: false, error: 'Unsupported Spotify link.' };
      return api('PUT', '/me/player/play', dev, c.uri ? { context_uri: c.uri } : undefined);
    case 'pause': return api('PUT', '/me/player/pause', dev);
    case 'next': return api('POST', '/me/player/next');
    case 'prev': return api('POST', '/me/player/previous');
    case 'volume': return api('PUT', '/me/player/volume', { volume_percent: String(Math.max(0, Math.min(100, Math.round(+c.v || 0)))) });
    case 'shuffle': return api('PUT', '/me/player/shuffle', { state: c.v ? 'true' : 'false' });
    case 'repeat': return api('PUT', '/me/player/repeat', { state: ['off', 'track', 'context'].includes(c.v) ? c.v : 'off' });
    case 'seek': return api('PUT', '/me/player/seek', { position_ms: String(Math.max(0, Math.round(+c.v || 0))) });
    case 'transfer':
      if (!c.device || !DEV_RE.test(c.device)) return { ok: false, error: 'Unknown device.' };
      return api('PUT', '/me/player', null, { device_ids: [c.device], play: !!c.play });
    default: return { ok: false, error: 'Unknown command.' };
  }
}
const openDashboard = () => openUrl('https://developer.spotify.com/dashboard').then(() => ({ ok: true }));

module.exports = { config, setClientId, connect, authUrl, cancel, disconnect, state, devices, playlists, cmd, openDashboard, REDIRECT };
