const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('osFeed', Object.freeze({
  ready: () => ipcRenderer.invoke('magicrabbit-feed-ready'),
  onState: (listener) => {
    if (typeof listener !== 'function') return () => {};
    const handler = (_event, items) => listener(items);
    ipcRenderer.on('magicrabbit-feed-state', handler);
    return () => ipcRenderer.removeListener('magicrabbit-feed-state', handler);
  },
  remove: (id) => ipcRenderer.send('magicrabbit-feed-action', { type: 'remove', id: String(id || '') }),
  clear: () => ipcRenderer.send('magicrabbit-feed-action', { type: 'clear' }),
  setHeight: (height) => ipcRenderer.send('magicrabbit-feed-height', Number(height)),
}));
