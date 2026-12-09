const { run } = require('./exec');

// "    Name    REG_DWORD    0x1"  ->  { type, data }
function parseRegQuery(out, name) {
  for (const line of String(out).split(/\r?\n/)) {
    const m = line.match(/^\s+(.+?)\s{4}(REG_[A-Z_]+)(?:\s{4}(.*))?$/);
    if (m && m[1].toLowerCase() === String(name).toLowerCase()) return { type: m[2], data: m[3] ?? '' };
  }
  return null;
}

// /reg:64 keeps results identical on x64 and ARM64 Windows.
async function regGet(key, name) {
  const r = await run('reg', ['query', key, '/v', name, '/reg:64']);
  return r.ok ? parseRegQuery(r.out, name) : null;
}
const regSet = (key, name, type, data) => run('reg', ['add', key, '/v', name, '/t', type, '/d', String(data), '/f', '/reg:64']);
const regDel = (key, name) => run('reg', ['delete', key, '/v', name, '/f', '/reg:64']);

module.exports = { parseRegQuery, regGet, regSet, regDel };
