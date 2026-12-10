const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('magicRabbitWidget', {
  saveBounds: (bounds) => ipcRenderer.send('magicrabbit-widget-save-bounds', bounds),
  resizeHeight: (height) => ipcRenderer.send('magicrabbit-widget-resize-height', height),
  focusMain: () => ipcRenderer.send('magicrabbit-widget-focus-main'),
  hideWidget: () => ipcRenderer.send('magicrabbit-widget-hide'),
  getSettings: () => ipcRenderer.invoke('magicrabbit-widget-get-settings'),
  saveSettings: (settings) => ipcRenderer.invoke('magicrabbit-widget-save-settings', settings),
  onSettingsUpdated: (callback) => {
    const handler = (_event, settings) => callback(settings);
    ipcRenderer.on('magicrabbit-widget-settings-updated', handler);
    return () => ipcRenderer.removeListener('magicrabbit-widget-settings-updated', handler);
  },
});
