const { app } = require('electron');
const fs = require('fs');
const path = require('path');

const file = name => path.join(app.getPath('userData'), name);
function readJson(name, fallback) { try { return JSON.parse(fs.readFileSync(file(name), 'utf8')); } catch { return fallback; } }
function writeJson(name, value) { fs.mkdirSync(path.dirname(file(name)), { recursive: true }); fs.writeFileSync(file(name), JSON.stringify(value, null, 2), 'utf8'); return value; }

let cache = null;
const all = () => cache || (cache = readJson('settings.json', {}));
const get = (key, def) => (key in all() ? all()[key] : def);
const set = (key, value) => { all()[key] = value; writeJson('settings.json', cache); return value; };

module.exports = { file, readJson, writeJson, get, set };
