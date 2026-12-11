const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('alarmWidget', Object.freeze({
  ready: async () => {
    const result = await ipcRenderer.invoke('magicrabbit-alarm-widget-ready');
    return result && result.ok ? result.value : null;
  },
  onState: (listener) => {
    if (typeof listener !== 'function') return () => {};
    const handler = (_event, state) => listener(state);
    ipcRenderer.on('magicrabbit-alarm-widget-state', handler);
    return () => ipcRenderer.removeListener('magicrabbit-alarm-widget-state', handler);
  },
  act: (type, id) => ipcRenderer.send('magicrabbit-alarm-widget-action', { type, id: String(id || '') }),
  setHeight: (height) => ipcRenderer.send('magicrabbit-alarm-widget-height', Number(height)),
}));
