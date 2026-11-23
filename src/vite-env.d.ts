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
    content?: string;
    error?: string;
  }>;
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
}

interface Window {
  cyberRabbitDesktop?: CyberRabbitDesktopBridge;
}
