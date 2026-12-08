const { contextBridge, ipcRenderer } = require('electron');
const CH = /^(win|app|sys|stats|servers|launch|opt|net|qos|mouse|keys|gta|cache|lb|games|cross|vitals|timer|clips|lookup|appearance|sound|music|spotify|hw|cat|lib|boost|fivem|disk|discord):/;
const EVENTS = new Set(['log', 'lb:update', 'sound:event', 'cat:progress', 'boost:progress']);
contextBridge.exposeInMainWorld('pmpkins', {
  invoke: (ch, ...a) => CH.test(ch) ? ipcRenderer.invoke(ch, ...a) : Promise.reject(new Error('blocked channel')),
  on: (ch, cb) => { if (!EVENTS.has(ch)) return () => {}; const h = (_e, d) => cb(d); ipcRenderer.on(ch, h); return () => ipcRenderer.removeListener(ch, h); }
});
