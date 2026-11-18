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
const desktopInfo = ipcRenderer.sendSync('magicrabbit-app-sync-info') || {platform: 'win32', version: '1.0.1'};
contextBridge.exposeInMainWorld('cyberRabbitDesktop', Object.freeze({
  isDesktop: true,
  platform: desktopInfo.platform,
  version: desktopInfo.version,
  checkRelease: async () => {
    const result = await ipcRenderer.invoke('magicrabbit-app-check-release');
    if (!result.ok) throw new Error(result.error);
    return result.value;
  },
  downloadAndRunExe: async (payload) => {
    const result = await ipcRenderer.invoke('magicrabbit-app-download-exe', payload);
    if (!result.ok) throw new Error(result.error);
    return result.value;
  },
  onUpdateProgress: (listener) => {
    if (typeof listener !== 'function') return () => {};
    const handler = (_event, progress) => listener(progress);
    ipcRenderer.on('magicrabbit-desktop-update-progress', handler);
    return () => ipcRenderer.removeListener('magicrabbit-desktop-update-progress', handler);
  },
}));
