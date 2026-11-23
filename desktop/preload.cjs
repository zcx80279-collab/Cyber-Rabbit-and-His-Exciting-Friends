const {contextBridge, ipcRenderer} = require('electron');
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
