const fs = require('fs');
const path = require('path');
const { pathToFileURL } = require('url');
const { run } = require('./exec');

const EXT = new Set(['.mp4', '.mkv', '.mov', '.webm']);

function ffmpegPath() {
  try {
    let p = require('ffmpeg-static');
    if (!p) return null;
    p = p.replace('app.asar' + path.sep, 'app.asar.unpacked' + path.sep);
    return fs.existsSync(p) ? p : null;
  } catch { return null; }
}

function list(folder, limit = 200) {
  const out = [];
  (function walk(dir, depth) {
    let entries; try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch { return; }
    for (const e of entries) {
      const f = path.join(dir, e.name);
      if (e.isDirectory()) { if (depth < 2 && !e.name.startsWith('.')) walk(f, depth + 1); }
      else if (EXT.has(path.extname(e.name).toLowerCase())) {
        try { const s = fs.statSync(f); out.push({ file: f, name: e.name, size: s.size, mtime: s.mtimeMs, url: pathToFileURL(f).href }); } catch {}
      }
    }
  })(folder, 0);
  return out.sort((a, b) => b.mtime - a.mtime).slice(0, limit);
}

const tag = s => `${Math.floor(s / 60)}m${String(Math.floor(s % 60)).padStart(2, '0')}s`;

async function trim({ file, start, end, precise }) {
  const ff = ffmpegPath();
  if (!ff) return { ok: false, message: 'ffmpeg is not bundled in this build.' };
  if (!file || !fs.existsSync(file)) return { ok: false, message: 'Clip not found.' };
  start = Math.max(0, Number(start) || 0); end = Number(end) || 0;
  if (end - start < 0.2) return { ok: false, message: 'The selected part is too short.' };
  const ext = path.extname(file), base = path.basename(file, ext), dir = path.dirname(file);
  let out = path.join(dir, `${base}_trim_${tag(start)}-${tag(end)}${ext}`);
  for (let n = 2; fs.existsSync(out); n++) out = path.join(dir, `${base}_trim_${tag(start)}-${tag(end)}_${n}${ext}`);
  const len = (end - start).toFixed(3), ss = start.toFixed(3);
  const maps = ['-map', '0:v:0', '-map', '0:a?'];               // keep the video and every audio track (game + mic)
  const args = precise
    ? ['-y', '-ss', ss, '-i', file, '-t', len, ...maps, '-c:v', 'libx264', '-crf', '18', '-preset', 'veryfast', '-c:a', 'aac', '-movflags', '+faststart', out]
    : ['-y', '-ss', ss, '-i', file, '-t', len, ...maps, '-c', 'copy', '-avoid_negative_ts', 'make_zero', out];
  const r = await run(ff, args, { timeout: 30 * 60 * 1000, low: true });
  let size = 0; try { size = fs.statSync(out).size; } catch {}
  if (r.ok && size > 0) return { ok: true, message: `Saved ${path.basename(out)}`, out };
  try { fs.unlinkSync(out); } catch {}                            // never leave an empty 0 MB file behind
  return { ok: false, message: 'Export failed.' + (r.err ? ' ' + r.err.trim().split('\n').slice(-1)[0].slice(0, 160) : '') };
}

module.exports = { list, trim, ffmpegPath };
