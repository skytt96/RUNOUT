const { contextBridge, ipcRenderer } = require('electron');
contextBridge.exposeInMainWorld('overlay', {
  onState: (fn) => ipcRenderer.on('overlay:state', (e, d) => fn(d)),
  drag: (phase) => ipcRenderer.send('overlay:drag', phase),
  done: () => ipcRenderer.send('overlay:done')
});
