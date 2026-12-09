// Reader/writer for the local GPO's Registry.pol (the file gpedit.msc reads Policy-based QoS from).
// If a QoS entry in it holds a value gpedit cannot parse, gpedit shows "Errors while reading policies from this GPO".
const fs = require('fs');
const os = require('os');
const path = require('path');

const POL = path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'GroupPolicy', 'Machine', 'Registry.pol');
const QOS = 'software\\policies\\microsoft\\windows\\qos';

function read() { try { return fs.readFileSync(POL); } catch { return null; } }

// Format: 'PReg' + version(4), then entries "[key;value;type;size;data]" where '[', ';', ']' and the strings are UTF-16LE.
function parse(buf) {
  const out = { entries: [], ok: true };
  if (!buf || buf.length < 8 || buf.readUInt32LE(0) !== 0x67655250) { out.ok = !buf || buf.length === 0; return out; }
  let i = 8;
  const u16 = () => { if (i + 2 > buf.length) throw new Error('eof'); const c = buf.readUInt16LE(i); i += 2; return c; };
  const u32 = () => { if (i + 4 > buf.length) throw new Error('eof'); const n = buf.readUInt32LE(i); i += 4; return n; };
  const str = () => { let s = ''; for (;;) { const c = u16(); if (!c) return s; s += String.fromCharCode(c); } };
  const expect = c => { if (u16() !== c) throw new Error('format'); };
  try {
    while (i < buf.length) {
      expect(0x5B); const key = str(); expect(0x3B); const value = str(); expect(0x3B);
      const type = u32(); expect(0x3B); const size = u32(); expect(0x3B);
      if (i + size + 2 > buf.length) throw new Error('size');
      const data = buf.subarray(i, i + size); i += size; expect(0x5D);
      out.entries.push({ key, value, type, data });
    }
  } catch { out.ok = false; }
  return out;
}

function build(entries) {
  const s = t => Buffer.from(t + '\0', 'utf16le'), ch = c => Buffer.from(c, 'utf16le');
  const u32 = n => { const b = Buffer.alloc(4); b.writeUInt32LE(n >>> 0); return b; };
  const parts = [Buffer.from([0x50, 0x52, 0x65, 0x67, 1, 0, 0, 0])];
  for (const e of entries) parts.push(ch('['), s(e.key), ch(';'), s(e.value), ch(';'), u32(e.type), ch(';'), u32(e.data.length), ch(';'), e.data, ch(']'));
  return Buffer.concat(parts);
}

const text = e => e.data.toString('utf16le').replace(/\0+$/, '');
const dword = e => (e.data.length >= 4 ? e.data.readUInt32LE(0) : NaN);
const val = e => (e.type === 4 ? String(dword(e) | 0) : text(e));
const polName = key => { const k = key.toLowerCase(); return k.startsWith(QOS + '\\') ? key.slice(QOS.length + 1).split('\\')[0].toLowerCase() : null; };

// name -> { 'Value Name': 'value' } for every QoS policy in the file (delete markers skipped).
function groups(entries) {
  const g = new Map();
  for (const e of entries) {
    const n = polName(e.key); if (!n) continue;
    if (!g.has(n)) g.set(n, {});
    if (!e.value.startsWith('**')) g.get(n)[e.value] = val(e);
  }
  return g;
}

// Finds QoS values gpedit cannot read.
function validate(entries) {
  const bad = [];
  for (const [name, v] of groups(entries)) {
    const int = (k, lo, hi) => { if (!(k in v)) return; const t = String(v[k]).trim(); const n = Number(t); if (!/^-?\d+$/.test(t) || n < lo || n > hi) bad.push({ name, problem: `${k}="${v[k]}"` }); };
    int('DSCP Value', -1, 63);
    int('Throttle Rate', -1, 2147483647);
  }
  return bad;
}

const describe = (entries, names) => {
  const g = groups(entries);
  return names.filter(n => g.has(n)).map(n => `${n}: ${Object.entries(g.get(n)).map(([k, x]) => `${k}=${x}`).join(', ')}`);
};

// Drops every QoS policy for which pred(name) is true. Backs the original file up first.
function strip(entries, pred) {
  const norm = t => String(t).toLowerCase().replace(/^\*\*(del\.|deletevalues|deletekeys)/, '').split(/[;\\]/).pop().trim();
  const keep = entries.filter(e => {
    const n = polName(e.key);
    if (n && pred(n)) return false;
    // leftovers directly on the QoS root key: "**Del.pie", "**DeleteKeys=pie", or a value named after the policy
    if (e.key.toLowerCase() === QOS) { const t = text(e).split(';').map(norm); if (pred(norm(e.value)) || t.some(x => x && pred(x))) return false; }
    return true;
  });
  return { keep, removed: entries.length - keep.length };
}
function backup() {
  try {
    const dir = path.join(process.env.ProgramData || os.tmpdir(), 'PMPKINS'); fs.mkdirSync(dir, { recursive: true });
    const f = path.join(dir, `Registry.pol.${new Date().toISOString().replace(/[:.]/g, '-')}.bak`);
    fs.copyFileSync(POL, f); return f;
  } catch { return null; }
}
function write(entries) { fs.writeFileSync(POL, build(entries)); }

module.exports = { POL, build, read, parse, validate, describe, strip, backup, write };
