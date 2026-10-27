const { contextBridge, ipcRenderer } = require('electron');
contextBridge.exposeInMainWorld('qr', {
  onShow: (fn) => ipcRenderer.on('qr:show', (e, d) => fn(d)),
  save: (trackId, score) => ipcRenderer.invoke('qr:save', { trackId, score }),
  openRunout: () => ipcRenderer.invoke('qr:openRunout'),
  close: () => ipcRenderer.invoke('qr:close')
});
