/// <reference types="vite/client" />

declare const __APP_VERSION__: string;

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
    content: string;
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
    content: string;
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

interface CyberRabbitDesktopBridge {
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
}

interface Window {
  cyberRabbitDesktop?: CyberRabbitDesktopBridge;
}
