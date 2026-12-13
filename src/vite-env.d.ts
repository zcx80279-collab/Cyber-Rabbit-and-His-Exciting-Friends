/// <reference types="vite/client" />

declare const __APP_VERSION__: string;
declare const __APP_BUILD_ID__: string;
declare const __APP_BUILD_TIMESTAMP__: string;

interface CyberRabbitDesktopReleaseAsset {
  name: string;
  browserDownloadUrl: string;
  apiUrl: string;
  size: number;
  contentType: string;
}

interface CyberRabbitDesktopReleaseInfo {
  version: string;
  tagName: string;
  title: string;
  notes: string;
  htmlUrl: string;
  publishedAt: string;
  assets: CyberRabbitDesktopReleaseAsset[];
}

interface CyberRabbitDesktopLocalBackupBridge {
  getAutoSaveTarget: () => Promise<{
    configured: boolean;
    accessible: boolean;
    fileName?: string;
    filePath?: string;
    updatedAt?: string;
    errorCode?: string;
    error?: string;
  }>;
  selectAutoSaveTarget: (payload?: {
    defaultFileName?: string;
    mode?: 'create' | 'open';
  }) => Promise<{
    canceled?: boolean;
    configured: boolean;
    accessible: boolean;
    fileName?: string;
    filePath?: string;
    updatedAt?: string;
    error?: string;
  }>;
  writeAutoSave: (payload: {
    content: string | string[];
    requireExisting?: boolean;
  }) => Promise<{
    ok: boolean;
    accessLost?: boolean;
    bytesWritten?: number;
    fileName?: string;
    filePath?: string;
    savedAt?: string;
    errorCode?: string;
    error?: string;
  }>;
  clearAutoSaveTarget: () => Promise<{ ok: boolean }>;
  manualBackupSave: (payload: {
    content: string | string[];
    defaultFileName: string;
  }) => Promise<{
    ok: boolean;
    canceled?: boolean;
    fileName?: string;
    filePath?: string;
    bytesWritten?: number;
    savedAt?: string;
    error?: string;
  }>;
  openRestoreFile: () => Promise<{
    ok: boolean;
    canceled?: boolean;
    fileName?: string;
    filePath?: string;
    byteLength?: number;
    content?: string;
    error?: string;
  }>;
}

interface CyberRabbitDesktopGoogleAuthSnapshot {
  ok?: boolean;
  canceled?: boolean;
  returnFailed?: boolean;
  errorCode?:
    | 'CANCELED'
    | 'APP_RETURN_FAILED'
    | 'DEVELOPER_ERROR'
    | 'PLAY_SERVICES_UNAVAILABLE'
    | 'NETWORK_ERROR'
    | 'TOKEN_EXPIRED'
    | 'CLIENT_SECRET_REQUIRED'
    | 'AUTH_FAILED';
  platform: 'windows-electron';
  clientConfigured: boolean;
  status: 'disconnected' | 'connecting' | 'connected' | 'reauth-required' | 'not-configured' | 'error';
  account: {
    email: string;
    displayName: string;
    photoUrl?: string;
  } | null;
  driveAccess: {
    verified: boolean;
    verifiedAt?: string;
    driveUserEmail?: string;
    driveDisplayName?: string;
    storageLimitBytes?: number;
    storageUsageBytes?: number;
    scopeSummary: string;
    error?: string;
  } | null;
  lastError: string | null;
  needsReauth: boolean;
  configuredClientId?: string;
  clientIdSource?: 'env' | 'user-file' | 'bundled' | 'none';
  configFilePath?: string;
  hasEnvClientIdOverride?: boolean;
  setupGuideHint?: string;
  diagnosticInfo?: {
    packageName?: string;
    signingSha1?: string;
    webClientId?: string;
    rawErrorCode?: string;
    rawErrorMessage?: string;
  };
  vaultToken?: {
    accessToken: string;
    expiresAt: number;
  };
}

interface CyberRabbitDesktopGoogleAuthBridge {
  getStatus: (payload?: { verifyDrive?: boolean }) => Promise<CyberRabbitDesktopGoogleAuthSnapshot>;
  signIn: () => Promise<CyberRabbitDesktopGoogleAuthSnapshot>;
  verifyDriveAccess: () => Promise<CyberRabbitDesktopGoogleAuthSnapshot>;
  disconnect: () => Promise<CyberRabbitDesktopGoogleAuthSnapshot>;
  cancelSignIn: () => Promise<{ canceled: boolean }>;
  saveClientId?: (clientId: string) => Promise<CyberRabbitDesktopGoogleAuthSnapshot>;
  clearClientId?: () => Promise<CyberRabbitDesktopGoogleAuthSnapshot>;
  onStateChanged?: (listener: (snapshot: CyberRabbitDesktopGoogleAuthSnapshot) => void) => () => void;
}

interface CyberRabbitDesktopConvenienceFilesBridge {
  pickDirectory: (payload?: { title?: string; defaultPath?: string }) => Promise<
    | { canceled: true }
    | { canceled: false; dirPath: string; name: string }
  >;
  listDirectory: (payload: {
    rootDir: string;
    pathSegments?: string[];
  }) => Promise<{
    dirPath: string;
    entries: Array<{
      name: string;
      kind: 'file' | 'folder';
      size: number;
      modifiedAt: string;
      fullPath: string;
    }>;
  }>;
  createDirectory: (payload: {
    rootDir: string;
    pathSegments?: string[];
    folderName: string;
  }) => Promise<{ dirPath: string; name: string }>;
  renameEntry: (payload: {
    rootDir: string;
    pathSegments?: string[];
    oldName: string;
    newName: string;
  }) => Promise<{ fullPath: string; name: string }>;
  deleteEntry: (payload: {
    rootDir: string;
    pathSegments?: string[];
    entryName: string;
    isFolder: boolean;
  }) => Promise<{ deleted: boolean }>;
  writeFiles: (payload: {
    destDirPath: string;
    pathSegments?: string[];
    files: Array<{ name: string; dataBase64: string }>;
  }) => Promise<{ count: number; dirPath: string }>;
  readFile: (payload: {
    rootDir?: string;
    pathSegments?: string[];
    fileName?: string;
    filePath?: string;
  }) => Promise<{ fileName: string; filePath: string; size: number; dataBase64: string }>;
  copyEntry: (payload: { sourceRootDir: string; sourcePathSegments?: string[]; sourceName: string; destRootDir: string; destPathSegments?: string[]; destName?: string; overwrite?: boolean; autoRenameOnSameDir?: boolean }) => Promise<{ destDirPath: string; destPath: string; name: string }>;
  moveEntry: (payload: { sourceRootDir: string; sourcePathSegments?: string[]; sourceName: string; destRootDir: string; destPathSegments?: string[]; destName?: string; overwrite?: boolean; autoRenameOnSameDir?: boolean }) => Promise<{ destDirPath: string; destPath: string; name: string }>;
  openPath: (payload: { rootDir: string; pathSegments?: string[]; name: string }) => Promise<{ opened: boolean; targetPath: string }>;
  saveTextFile: (payload: { rootDir: string; pathSegments?: string[]; name: string; content: string }) => Promise<{ saved: boolean; targetPath: string; size: number; modifiedAt: string }>;
  checkConflict: (payload: {
    destDirPath: string;
    pathSegments?: string[];
    fileName: string;
  }) => Promise<{
    exists: boolean;
    isDirectory: boolean;
    destDirPath: string;
    destFilePath: string;
    dirName: string;
  }>;
  moveFile: (payload: {
    sourceFilePath?: string;
    sourceRootDir?: string;
    sourcePathSegments?: string[];
    sourceFileName?: string;
    dataBase64?: string;
    destDirPath: string;
    destPathSegments?: string[];
    fileName: string;
    overwrite?: boolean;
  }) => Promise<{
    destDirPath: string;
    destFilePath: string;
    dirName: string;
    size: number;
    modifiedAt: string;
  }>;
}

interface CyberRabbitDesktopBridge {
  streamDeck?: {
    execute: (action: import('./utils/streamDeckState').MacroActionItem) => Promise<boolean>;
    pick: (kind: 'program' | 'file') => Promise<string | null>;
    pickZip?: () => Promise<{ fileName: string; base64: string } | null>;
    listWindows?: () => Promise<Array<{
      id: string;
      name: string;
      thumbnailDataUrl: string;
      appIconDataUrl: string;
    }>>;
    webView?: {
      open: (payload: {
        url: string;
        bounds: { x: number; y: number; width: number; height: number };
        slot?: 'main' | 'left';
      }) => Promise<{ url: string }>;
      setBounds: (bounds: { x: number; y: number; width: number; height: number }, slot?: 'main' | 'left') => Promise<boolean>;
      navigate: (action: 'back' | 'reload', slot?: 'main' | 'left') => Promise<boolean>;
      close: (slot?: 'main' | 'left') => Promise<boolean>;
      setVisible?: (visible: boolean) => Promise<boolean>;
    };
  };
  isDesktop: boolean;
  platform: string;
  version: string;
  checkRelease: () => Promise<CyberRabbitDesktopReleaseInfo>;
  downloadAndRunExe: (payload: {
    downloadUrl: string;
    apiAssetUrl?: string;
    fileName: string;
  }) => Promise<{filePath: string; launched: boolean}>;
  onUpdateProgress?: (listener: (progress: {percent: number}) => void) => () => void;
  localBackup?: CyberRabbitDesktopLocalBackupBridge;
  googleAuth?: CyberRabbitDesktopGoogleAuthBridge;
  convenienceFiles?: CyberRabbitDesktopConvenienceFilesBridge;
  feed?: {
    post: (item: { level?: 'info' | 'success' | 'warn' | 'error'; source?: string; title: string; body?: string }) => Promise<boolean>;
  };
  browser?: {
    open: (payload: { url?: string; bounds: { x: number; y: number; width: number; height: number } }) => Promise<CyberRabbitBrowserState>;
    setBounds: (bounds: { x: number; y: number; width: number; height: number }) => Promise<boolean>;
    setLayout: (slots: Array<{ tabId: number; bounds: { x: number; y: number; width: number; height: number } }> | null) => Promise<boolean>;
    setVisible: (visible: boolean) => Promise<CyberRabbitBrowserState>;
    navigate: (action: 'back' | 'forward' | 'reload', tabId?: number) => Promise<CyberRabbitBrowserState>;
    goto: (url: string, tabId?: number) => Promise<CyberRabbitBrowserState>;
    newTab: (url?: string) => Promise<CyberRabbitBrowserState>;
    selectTab: (id: number) => Promise<CyberRabbitBrowserState>;
    closeTab: (id: number) => Promise<CyberRabbitBrowserState>;
    suspendTab: (id: number) => Promise<CyberRabbitBrowserState>;
    resumeTab: (id: number) => Promise<CyberRabbitBrowserState>;
    suspendInactive: () => Promise<{ suspendedCount: number; state: CyberRabbitBrowserState }>;
    getState: () => Promise<CyberRabbitBrowserState>;
    agentExec: (action: string, args?: Record<string, unknown>) => Promise<unknown>;
    mcpInfo: () => Promise<CyberRabbitBrowserMcpInfo>;
    setMcpEnabled: (enabled: boolean) => Promise<CyberRabbitBrowserMcpInfo>;
    rotateMcpToken: () => Promise<CyberRabbitBrowserMcpInfo>;
    setMcpPolicy: (patch: CyberRabbitBrowserPolicyPatch) => Promise<CyberRabbitBrowserMcpInfo>;
    onState: (listener: (state: CyberRabbitBrowserState) => void) => () => void;
    onAgentActivity: (listener: () => void) => () => void;
  };
}

interface Window {
  cyberRabbitDesktop?: CyberRabbitDesktopBridge;
}

interface CyberRabbitBrowserTab {
  id: number;
  title: string;
  url: string;
  loading: boolean;
  active: boolean;
  suspended?: boolean;
  canGoBack: boolean;
  canGoForward: boolean;
}

interface CyberRabbitBrowserState {
  activeId: number | null;
  visible: boolean;
  tabs: CyberRabbitBrowserTab[];
}

interface CyberRabbitBrowserPolicy {
  allowDelete: boolean;
  allowEdit: boolean;
  allowSend: boolean;
  allowAccount: boolean;
  allowUpload: boolean;
  allowPassword: boolean;
  restrictSites: boolean;
  allowedSites: string[];
  fileFolders: string[];
}

interface CyberRabbitBrowserPolicyPatch {
  allowDelete?: boolean;
  allowEdit?: boolean;
  allowSend?: boolean;
  allowAccount?: boolean;
  allowUpload?: boolean;
  allowPassword?: boolean;
  restrictSites?: boolean;
  addSite?: string;
  removeSite?: string;
  addFolder?: string;
  removeFolder?: string;
}

interface CyberRabbitBrowserMcpInfo {
  enabled: boolean;
  running: boolean;
  url: string;
  token: string;
  error: string;
  policy?: CyberRabbitBrowserPolicy;
}
