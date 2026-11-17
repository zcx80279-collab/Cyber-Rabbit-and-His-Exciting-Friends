const {contextBridge, ipcRenderer} = require('electron');
contextBridge.exposeInMainWorld('updateConnection', Object.freeze({
  save: token => ipcRenderer.invoke('magicrabbit-update-save', token),
  disconnect: () => ipcRenderer.invoke('magicrabbit-update-disconnect'),
  openGuide: () => ipcRenderer.invoke('magicrabbit-update-open-guide'),
}));
