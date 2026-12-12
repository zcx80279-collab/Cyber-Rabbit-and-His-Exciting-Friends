const {contextBridge, ipcRenderer} = require('electron');
const desktopInfo = ipcRenderer.sendSync('magicrabbit-app-sync-info') || {platform: 'win32', version: '1.0.1'};
contextBridge.exposeInMainWorld('cyberRabbitDesktop', Object.freeze({
  isDesktop: true,
  platform: desktopInfo.platform,
  version: desktopInfo.version,
  streamDeck: Object.freeze({
    execute: async (action) => {
      const result = await ipcRenderer.invoke('magicrabbit-deck-execute', action);
      if (!result.ok) throw new Error(result.error);
      return result.value;
    },
    pick: async (kind) => {
      const result = await ipcRenderer.invoke('magicrabbit-deck-pick', kind);
      if (!result.ok) throw new Error(result.error);
      return result.value;
    },
    pickZip: async () => {
      const result = await ipcRenderer.invoke('magicrabbit-deck-pick-zip');
      if (!result.ok) throw new Error(result.error);
      return result.value;
    },
    listWindows: async () => {
      const result = await ipcRenderer.invoke('magicrabbit-deck-list-windows');
      if (!result.ok) throw new Error(result.error);
      return result.value;
    },
    webView: Object.freeze({
      open: async (payload) => {
        const result = await ipcRenderer.invoke('magicrabbit-stream-webview-open', payload);
        if (!result.ok) throw new Error(result.error);
        return result.value;
      },
      setBounds: async (bounds, slot) => {
        const payload = slot ? { bounds, slot } : bounds;
        const result = await ipcRenderer.invoke('magicrabbit-stream-webview-bounds', payload);
        if (!result.ok) throw new Error(result.error);
        return result.value;
      },
      navigate: async (action, slot) => {
        const payload = slot ? { action, slot } : action;
        const result = await ipcRenderer.invoke('magicrabbit-stream-webview-nav', payload);
        if (!result.ok) throw new Error(result.error);
        return result.value;
      },
      close: async (slot) => {
        const result = await ipcRenderer.invoke('magicrabbit-stream-webview-close', slot);
        if (!result.ok) throw new Error(result.error);
        return result.value;
      },
      setVisible: async (visible) => {
        const result = await ipcRenderer.invoke('magicrabbit-stream-webview-visible', Boolean(visible));
        if (!result.ok) throw new Error(result.error);
        return result.value;
      },
    }),
  }),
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
  convenienceFiles: Object.freeze({
    pickDirectory: async (payload) => {
      const result = await ipcRenderer.invoke('magicrabbit-fs-pick-directory', payload);
      if (!result.ok) throw new Error(result.error);
      return result.value;
    },
    listDirectory: async (payload) => {
      const result = await ipcRenderer.invoke('magicrabbit-fs-list-directory', payload);
      if (!result.ok) throw new Error(result.error);
      return result.value;
    },
    createDirectory: async (payload) => {
      const result = await ipcRenderer.invoke('magicrabbit-fs-create-directory', payload);
      if (!result.ok) throw new Error(result.error);
      return result.value;
    },
    renameEntry: async (payload) => {
      const result = await ipcRenderer.invoke('magicrabbit-fs-rename-entry', payload);
      if (!result.ok) throw new Error(result.error);
      return result.value;
    },
    deleteEntry: async (payload) => {
      const result = await ipcRenderer.invoke('magicrabbit-fs-delete-entry', payload);
      if (!result.ok) throw new Error(result.error);
      return result.value;
    },
    writeFiles: async (payload) => {
      const result = await ipcRenderer.invoke('magicrabbit-fs-write-files', payload);
      if (!result.ok) throw new Error(result.error);
      return result.value;
    },
    readFile: async (payload) => {
      const result = await ipcRenderer.invoke('magicrabbit-fs-read-file', payload);
      if (!result.ok) throw new Error(result.error);
      return result.value;
    },
    checkConflict: async (payload) => {
      const result = await ipcRenderer.invoke('magicrabbit-fs-check-conflict', payload);
      if (!result.ok) throw new Error(result.error);
      return result.value;
    },
    moveFile: async (payload) => {
      const result = await ipcRenderer.invoke('magicrabbit-fs-move-file', payload);
      if (!result.ok) {
        const err = new Error(result.error);
        if (result.code) err.code = result.code;
        throw err;
      }
      return result.value;
    },
    copyEntry: async (payload) => {
      const result = await ipcRenderer.invoke('magicrabbit-fs-copy-entry', payload);
      if (!result.ok) {
        const err = new Error(result.error);
        if (result.code) err.code = result.code;
        throw err;
      }
      return result.value;
    },
    moveEntry: async (payload) => {
      const result = await ipcRenderer.invoke('magicrabbit-fs-move-entry', payload);
      if (!result.ok) {
        const err = new Error(result.error);
        if (result.code) err.code = result.code;
        throw err;
      }
      return result.value;
    },
    openPath: async (payload) => {
      const result = await ipcRenderer.invoke('magicrabbit-fs-open-path', payload);
      if (!result.ok) throw new Error(result.error);
      return result.value;
    },
    saveTextFile: async (payload) => {
      const result = await ipcRenderer.invoke('magicrabbit-fs-save-text-file', payload);
      if (!result.ok) throw new Error(result.error);
      return result.value;
    },
  }),
  feed: Object.freeze({
    // OS 화면에서 바탕화면 알림창으로 알림을 올린다. level: info | success | warn | error
    post: async (item) => {
      const result = await ipcRenderer.invoke('magicrabbit-feed-post', item);
      if (!result.ok) throw new Error(result.error);
      return result.value;
    },
  }),
  browser: Object.freeze((() => {
    const call = async (channel, payload) => {
      const result = await ipcRenderer.invoke(channel, payload);
      if (!result.ok) throw new Error(result.error);
      return result.value;
    };
    return {
      open: (payload) => call('magicrabbit-browser-open', payload),
      setBounds: (bounds) => call('magicrabbit-browser-bounds', bounds),
      setLayout: (slots) => call('magicrabbit-browser-layout', slots),
      setVisible: (visible) => call('magicrabbit-browser-visible', visible),
      navigate: (action, tabId) => call('magicrabbit-browser-nav', tabId == null ? action : { action, tabId }),
      goto: (url, tabId) => call('magicrabbit-browser-goto', tabId == null ? url : { url, tabId }),
      newTab: (url) => call('magicrabbit-browser-new-tab', url),
      selectTab: (id) => call('magicrabbit-browser-select-tab', id),
      closeTab: (id) => call('magicrabbit-browser-close-tab', id),
      suspendTab: (id) => call('magicrabbit-browser-suspend-tab', id),
      resumeTab: (id) => call('magicrabbit-browser-resume-tab', id),
      suspendInactive: () => call('magicrabbit-browser-suspend-inactive'),
      getState: () => call('magicrabbit-browser-state'),
      agentExec: (action, args) => call('magicrabbit-browser-agent-exec', { action, args }),
      mcpInfo: () => call('magicrabbit-browser-mcp-info'),
      setMcpEnabled: (enabled) => call('magicrabbit-browser-mcp-set', enabled),
      rotateMcpToken: () => call('magicrabbit-browser-mcp-rotate'),
      setMcpPolicy: (patch) => call('magicrabbit-browser-mcp-policy', patch),
      onState: (listener) => {
        const handler = (_event, state) => listener(state);
        ipcRenderer.on('magicrabbit-browser-state', handler);
        return () => ipcRenderer.removeListener('magicrabbit-browser-state', handler);
      },
      onAgentActivity: (listener) => {
        const handler = () => listener();
        ipcRenderer.on('magicrabbit-browser-agent-activity', handler);
        return () => ipcRenderer.removeListener('magicrabbit-browser-agent-activity', handler);
      },
    };
  })()),
}));
