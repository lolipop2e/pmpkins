const fs = require('fs');
const path = require('path');
const { app } = require('electron');

const BOOST = {
  Tessellation: '0', ShadowQuality: '0', ReflectionQuality: '0', ReflectionMSAA: '0', SSAO: '0', MSAA: '0',
  GrassQuality: '0', ParticleQuality: '0', WaterQuality: '0', PostFX: '0',
  Shadow_SoftShadows: '0', Shadow_ParticleShadows: 'false', Shadow_LongShadows: 'false', UltraShadows_Enabled: 'false',
  DoF: 'false', MotionBlurStrength: '0.000000',
  VSync: '0'   // no frame cap from V-Sync (tearing is possible)
};

// Ultra low: costs a lot of picture quality, saves GPU time and streaming stalls.
const ULTRA = {
  ShaderQuality: '0', AnisotropicFiltering: '0', Shader_SSA: 'false', HdStreamingInFlight: 'false',
  Shadow_Distance: '0.100000', Reflection_MipBlur: 'false', FXAA_Enabled: 'false', TXAA_Enabled: 'false', Lighting_FogVolumes: 'false'
};

// Crowd / distance settings: these decide how many peds, vehicles and far objects the CPU has to handle.
const CROWD = {
  CityDensity: '0.300000', PedVarietyMultiplier: '0.000000', VehicleVarietyMultiplier: '0.000000',
  MaxLodScale: '0.000000', PedLodBias: '0.000000', VehicleLodBias: '0.000000',
  Shadow_Distance: '0.500000', Lighting_FogVolumes: 'false', Reflection_MipBlur: 'false', FXAA_Enabled: 'false', TXAA_Enabled: 'false'
};

// Only edits tags that already exist; never inserts or removes anything.
function boostXml(text, crowd, ultra) {
  let changed = 0;
  const set = { ...BOOST, ...(crowd ? CROWD : {}), ...(ultra ? ULTRA : {}) };
  for (const [tag, val] of Object.entries(set)) {
    const re = new RegExp(`(<${tag}\\s+value=")([^"]*)(")`);
    text = text.replace(re, (m, a, old, c) => { if (old !== val) changed++; return a + val + c; });
  }
  return { text, changed };
}

function candidates() {
  const list = [];
  if (process.env.APPDATA) list.push(path.join(process.env.APPDATA, 'CitizenFX', 'gta5_settings.xml'));
  try { list.push(path.join(app.getPath('documents'), 'Rockstar Games', 'GTA V', 'settings.xml')); } catch {}
  return list.filter(f => fs.existsSync(f));
}

function boost(opts = {}) {
  const files = candidates();
  if (!files.length) return { ok: false, message: 'No GTA V / FiveM settings file found. Start FiveM once, then try again.' };
  let total = 0;
  for (const f of files) {
    const bak = f + '.pmpkins.bak';
    if (!fs.existsSync(bak)) fs.copyFileSync(f, bak);
    const r = boostXml(fs.readFileSync(f, 'utf8'), !!opts.crowd, !!opts.ultra);
    fs.writeFileSync(f, r.text, 'utf8');
    total += r.changed;
  }
  return { ok: true, message: `FPS boost applied to ${files.length} settings file(s), ${total} values lowered. Original saved for Restore.` };
}

function restore() {
  let n = 0;
  for (const f of candidates()) {
    const bak = f + '.pmpkins.bak';
    if (fs.existsSync(bak)) { fs.copyFileSync(bak, f); fs.unlinkSync(bak); n++; }
  }
  return n ? { ok: true, message: `Restored ${n} settings file(s) to your original values.` } : { ok: false, message: 'No saved original found.' };
}

module.exports = { boost, restore, boostXml };
