const {contextBridge, ipcRenderer} = require('electron');
async function call(action, ...args) {
  const result = await ipcRenderer.invoke(`magicrabbit-backup-${action}`, ...args);
  if (!result.ok) throw new Error(result.error);
  return result.value;
}
contextBridge.exposeInMainWorld('cyberRabbitBackup', Object.freeze({
  current: () => call('current'),
  select: () => call('select'),
  stat: (id, name) => call('stat', id, name),
  list: id => call('list', id),
  read: (id, name) => call('read', id, name),
  write: (id, name, content) => call('write', id, name, content),
}));
contextBridge.exposeInMainWorld('cyberRabbitGoogle', Object.freeze({
  signIn: async () => {
    const result = await ipcRenderer.invoke('magicrabbit-google-sign-in');
    if (!result.ok) throw new Error(result.error);
    return result.value;
  },
  cancel: () => ipcRenderer.invoke('magicrabbit-google-cancel'),
}));
