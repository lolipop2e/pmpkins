let sink = null;
const setSink = fn => { sink = fn; };
const log = (msg, kind) => { try { sink && sink({ msg: String(msg), kind: kind || '', t: Date.now() }); } catch {} };
module.exports = { setSink, log };
