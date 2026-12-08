const { contextBridge, ipcRenderer } = require('electron');
contextBridge.exposeInMainWorld('overlay', { onData: cb => ipcRenderer.on('overlay:data', (_e, d) => cb(d)) });
