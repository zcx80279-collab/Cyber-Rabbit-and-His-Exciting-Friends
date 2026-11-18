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
}

interface Window {
  cyberRabbitDesktop?: CyberRabbitDesktopBridge;
}
