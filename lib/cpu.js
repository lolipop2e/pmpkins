const os = require('os');

// kind: 'x3d2' = Ryzen X3D with 3D V-Cache on BOTH CCDs (9950X3D2 Dual Edition),
//       'x3d'  = dual-CCD X3D with V-Cache on CCD 0 only (7900X3D, 7950X3D, 9900X3D, 9950X3D),
//       'dual' = other dual-CCD Ryzen (24+ threads), 'other' = everything else.
function cpuKind(model, cores) {
  model = String(model != null ? model : ((os.cpus()[0] || {}).model || ''));
  cores = cores != null ? cores : os.cpus().length;
  if (/X3D2/i.test(model)) return 'x3d2';
  if (/(7900|7950|9900|9950)X3D/i.test(model)) return 'x3d';
  return cores >= 24 ? 'dual' : 'other';
}
// X3D chips steer games with core parking (AMD V-Cache / chipset driver), so we keep Windows' parking intact for them.
const isX3d = k => k === 'x3d' || k === 'x3d2';
const isDualCcd = k => k === 'x3d' || k === 'x3d2' || k === 'dual';

module.exports = { cpuKind, isX3d, isDualCcd };
