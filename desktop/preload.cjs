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
  localBackup: Object.freeze({
    getAutoSaveTarget: async () => {
      const result = await ipcRenderer.invoke('magicrabbit-backup-get-auto-target');
      if (!result.ok) throw new Error(result.error);
      return result.value;
    },
    selectAutoSaveTarget: async (payload) => {
      const result = await ipcRenderer.invoke('magicrabbit-backup-select-auto-target', payload);
      if (!result.ok) throw new Error(result.error);
      return result.value;
    },
    writeAutoSave: async (payload) => {
      const result = await ipcRenderer.invoke('magicrabbit-backup-write-auto', payload);
      if (!result.ok) throw new Error(result.error);
      return result.value;
    },
    clearAutoSaveTarget: async () => {
      const result = await ipcRenderer.invoke('magicrabbit-backup-clear-auto-target');
      if (!result.ok) throw new Error(result.error);
      return result.value;
    },
    manualBackupSave: async (payload) => {
      const result = await ipcRenderer.invoke('magicrabbit-backup-manual-save', payload);
      if (!result.ok) throw new Error(result.error);
      return result.value;
    },
    openRestoreFile: async () => {
      const result = await ipcRenderer.invoke('magicrabbit-backup-open-restore-file');
      if (!result.ok) throw new Error(result.error);
      return result.value;
    },
  }),
  googleAuth: Object.freeze({
    getStatus: async (payload) => {
      const result = await ipcRenderer.invoke('magicrabbit-google-auth-status', payload);
      if (!result.ok) throw new Error(result.error);
      return result.value;
    },
    signIn: async () => {
      const result = await ipcRenderer.invoke('magicrabbit-google-auth-signin');
      if (!result.ok) throw new Error(result.error);
      return result.value;
    },
    verifyDriveAccess: async () => {
      const result = await ipcRenderer.invoke('magicrabbit-google-auth-verify-drive');
      if (!result.ok) throw new Error(result.error);
      return result.value;
    },
    disconnect: async () => {
      const result = await ipcRenderer.invoke('magicrabbit-google-auth-disconnect');
      if (!result.ok) throw new Error(result.error);
      return result.value;
    },
    cancelSignIn: async () => {
      const result = await ipcRenderer.invoke('magicrabbit-google-auth-cancel');
      if (!result.ok) throw new Error(result.error);
      return result.value;
    },
    saveClientId: async (clientId) => {
      const result = await ipcRenderer.invoke('magicrabbit-google-auth-save-config', { clientId });
      if (!result.ok) throw new Error(result.error);
      return result.value;
    },
    clearClientId: async () => {
      const result = await ipcRenderer.invoke('magicrabbit-google-auth-clear-config');
      if (!result.ok) throw new Error(result.error);
      return result.value;
    },
    onStateChanged: (listener) => {
      if (typeof listener !== 'function') return () => {};
      const handler = (_event, snapshot) => listener(snapshot);
      ipcRenderer.on('magicrabbit-google-auth-state-changed', handler);
      return () => ipcRenderer.removeListener('magicrabbit-google-auth-state-changed', handler);
    },
  }),
}));
