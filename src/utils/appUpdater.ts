import { Capacitor, registerPlugin } from '@capacitor/core';

interface NativeApkUpdaterPlugin {
  downloadApkUpdate(options: { url: string; fileName: string }): Promise<{
    started: boolean;
    downloadId?: number;
    fileName?: string;
  }>;
}

const NativeApkUpdater = registerPlugin<NativeApkUpdaterPlugin>('TabletAppLauncher');

export const GITHUB_OWNER = 'zcx80279-collab';
export const GITHUB_REPO = 'Cyber-Rabbit-and-His-Exciting-Friends';
export const GITHUB_RELEASES_LATEST_URL = `https://api.github.com/repos/${GITHUB_OWNER}/${GITHUB_REPO}/releases/latest`;
// The shared public repository also hosts other programs, so list enough releases to find CyberRabbit OS ones.
export const GITHUB_RELEASES_LIST_URL = `https://api.github.com/repos/${GITHUB_OWNER}/${GITHUB_REPO}/releases?per_page=50`;
export const OS_RELEASE_TAG_PREFIX = 'cyberrabbit-os/';
export const OS_ANDROID_TAG_PREFIX = 'cyberrabbit-os/android/';
export const OS_WINDOWS_TAG_PREFIX = 'cyberrabbit-os/windows/';

export function getOsReleaseTagPrefix(platform?: 'android-app' | 'windows-desktop' | 'web'): string {
  if (platform === 'android-app') return OS_ANDROID_TAG_PREFIX;
  if (platform === 'windows-desktop') return OS_WINDOWS_TAG_PREFIX;
  return OS_RELEASE_TAG_PREFIX;
}
export const GITHUB_RELEASES_PAGE_URL = `https://github.com/${GITHUB_OWNER}/${GITHUB_REPO}/releases`;
export const FALLBACK_APP_VERSION = '1.0.1';

export type UpdatePlatform = 'android-app' | 'windows-desktop' | 'web';

export interface ReleaseAsset {
  name: string;
  browserDownloadUrl: string;
  apiUrl: string;
  size: number;
  contentType: string;
}

export interface ReleaseInfo {
  version: string;
  tagName: string;
  title: string;
  notes: string;
  htmlUrl: string;
  publishedAt: string;
  assets: ReleaseAsset[];
}

export interface UpdateCheckResult {
  status: 'update-available' | 'up-to-date' | 'error';
  currentVersion: string;
  platform: UpdatePlatform;
  release?: ReleaseInfo;
  matchedAsset?: ReleaseAsset | null;
  errorMessage?: string;
}

export interface UpdateExecutionResult {
  ok: boolean;
  mode: UpdatePlatform;
  reloaded?: boolean;
  message: string;
}

export function getCurrentAppVersion(): string {
  if (typeof window !== 'undefined' && window.cyberRabbitDesktop?.version) {
    return normalizeVersionString(window.cyberRabbitDesktop.version);
  }
  if (typeof __APP_VERSION__ !== 'undefined' && __APP_VERSION__) {
    return normalizeVersionString(__APP_VERSION__);
  }
  return FALLBACK_APP_VERSION;
}

export function extractVersionTuple(raw: string): [number, number, number] | null {
  if (!raw || typeof raw !== 'string') return null;
  const match = raw.match(/(\d+)\.(\d+)(?:\.(\d+))?/);
  if (!match) return null;
  const major = Number(match[1]);
  const minor = Number(match[2]);
  const patch = Number(match[3] || 0);
  if (![major, minor, patch].every(Number.isFinite)) return null;
  return [major, minor, patch];
}

export function normalizeVersionString(raw: string): string {
  const tuple = extractVersionTuple(raw);
  if (tuple) return `${tuple[0]}.${tuple[1]}.${tuple[2]}`;
  return String(raw || '').replace(/^v/i, '').trim() || FALLBACK_APP_VERSION;
}

export function compareVersions(a: string, b: string): number {
  const va = extractVersionTuple(a);
  const vb = extractVersionTuple(b);
  if (!va && !vb) return 0;
  if (!va) return -1;
  if (!vb) return 1;
  for (let i = 0; i < 3; i++) {
    if (va[i] > vb[i]) return 1;
    if (va[i] < vb[i]) return -1;
  }
  return 0;
}

export function detectUpdatePlatform(env?: {
  userAgent?: string;
  isDesktop?: boolean;
  desktopPlatform?: string;
  isStandalone?: boolean;
  hasNativeAndroidBridge?: boolean;
  protocol?: string;
  hostname?: string;
  referrer?: string;
}): UpdatePlatform {
  const hasWindow = typeof window !== 'undefined';
  const hasNav = typeof navigator !== 'undefined';
  const hasDoc = typeof document !== 'undefined';

  const desktopBridge = hasWindow ? window.cyberRabbitDesktop : undefined;
  const ua = env?.userAgent ?? (hasNav ? navigator.userAgent : '');
  const isDesktop = env?.isDesktop ?? Boolean(desktopBridge?.isDesktop || /Electron/i.test(ua));
  const desktopPlatform = env?.desktopPlatform ?? desktopBridge?.platform ?? (/Windows/i.test(ua) ? 'win32' : '');

  if (isDesktop && (!desktopPlatform || desktopPlatform === 'win32' || /Windows/i.test(ua))) {
    return 'windows-desktop';
  }

  const isAndroidDevice = /Android/i.test(ua);
  if (isAndroidDevice) {
    const hasNativeBridge =
      env?.hasNativeAndroidBridge ??
      (hasWindow &&
        ('Capacitor' in window ||
          'cordova' in window ||
          'Android' in window ||
          'ReactNativeWebView' in window));
    const isWebView = /;\s*wv\)/i.test(ua) || /Version\/\d+\.\d+.*Chrome/i.test(ua);
    const isStandalone =
      env?.isStandalone ??
      (hasWindow && Boolean(window.matchMedia?.('(display-mode: standalone)')?.matches));
    const protocol = env?.protocol ?? (hasWindow ? window.location.protocol : '');
    const hostname = env?.hostname ?? (hasWindow ? window.location.hostname : '');
    const referrer = env?.referrer ?? (hasDoc ? document.referrer : '');

    if (
      hasNativeBridge ||
      isWebView ||
      isStandalone ||
      referrer.startsWith('android-app://') ||
      ['file:', 'capacitor:', 'app:'].includes(protocol) ||
      hostname === 'localhost' ||
      hostname === '127.0.0.1'
    ) {
      return 'android-app';
    }
  }

  return 'web';
}

export function getPlatformDisplayLabel(platform: UpdatePlatform): string {
  if (platform === 'windows-desktop') return 'Windows PC 프로그램';
  if (platform === 'android-app') return '안드로이드 앱';
  return '웹 브라우저';
}

const DISALLOWED_APK_EXTENSIONS_RE = /\.(pem|asc|sig|sha256|sha512|crt|cer|key|txt|yml|yaml|blockmap)$/i;
const DISALLOWED_APK_CONTENT_TYPE_RE = /(text\/|x-pem|pgp|x509|pkcs|certificate)/i;

export function isTrustedGitHubDownloadUrl(url: string): boolean {
  if (!url || typeof url !== 'string') return false;
  try {
    const parsed = new URL(url);
    if (parsed.protocol !== 'https:') return false;
    const host = parsed.hostname.toLowerCase();
    return (
      host === 'github.com' ||
      host.endsWith('.github.com') ||
      host === 'githubusercontent.com' ||
      host.endsWith('.githubusercontent.com')
    );
  } catch {
    return false;
  }
}

export function isValidAndroidApkAsset(asset?: ReleaseAsset | null): asset is ReleaseAsset {
  if (!asset || typeof asset.name !== 'string' || typeof asset.browserDownloadUrl !== 'string') {
    return false;
  }
  const name = asset.name.trim();
  const url = asset.browserDownloadUrl.trim();
  if (!/\.apk$/i.test(name) || DISALLOWED_APK_EXTENSIONS_RE.test(name)) {
    return false;
  }
  if (!isTrustedGitHubDownloadUrl(url)) {
    return false;
  }
  try {
    const pathname = new URL(url).pathname;
    if (!/\.apk$/i.test(pathname) || DISALLOWED_APK_EXTENSIONS_RE.test(pathname)) {
      return false;
    }
  } catch {
    return false;
  }
  if (asset.contentType && DISALLOWED_APK_CONTENT_TYPE_RE.test(asset.contentType)) {
    return false;
  }
  return true;
}

export function selectAssetForPlatform(
  assets: ReleaseAsset[],
  platform: UpdatePlatform
): ReleaseAsset | null {
  if (!Array.isArray(assets) || assets.length === 0) return null;
  if (platform === 'android-app') {
    const apkAssets = assets.filter((asset) => isValidAndroidApkAsset(asset));
    if (apkAssets.length === 0) return null;
    const officialMime = apkAssets.filter((asset) =>
      /application\/vnd\.android\.package-archive/i.test(asset.contentType || '')
    );
    const pool = officialMime.length > 0 ? officialMime : apkAssets;
    return (
      pool.find((asset) => /release|signed|universal/i.test(asset.name)) ||
      pool[0]
    );
  }
  if (platform === 'windows-desktop') {
    const exeAssets = assets.filter((asset) => /\.exe$/i.test(asset.name));
    if (exeAssets.length === 0) return null;
    return (
      exeAssets.find((asset) => /setup|installer/i.test(asset.name)) ||
      exeAssets[0]
    );
  }
  return null;
}

export function parseGitHubReleasePayload(raw: any): ReleaseInfo {
  const tagName = String(raw?.tag_name || '').trim();
  const title = String(raw?.name || tagName || '').trim();
  const versionTuple = extractVersionTuple(tagName) || extractVersionTuple(title);
  const version = versionTuple
    ? `${versionTuple[0]}.${versionTuple[1]}.${versionTuple[2]}`
    : normalizeVersionString(tagName || title);

  const assets: ReleaseAsset[] = Array.isArray(raw?.assets)
    ? raw.assets
        .filter((asset: any) => asset && typeof asset.name === 'string' && typeof asset.browser_download_url === 'string')
        .map((asset: any) => ({
          name: asset.name,
          browserDownloadUrl: asset.browser_download_url,
          apiUrl: String(asset.url || ''),
          size: Number(asset.size) || 0,
          contentType: String(asset.content_type || ''),
        }))
    : [];

  return {
    version,
    tagName,
    title: title || `v${version}`,
    notes: String(raw?.body || '').trim(),
    htmlUrl: String(raw?.html_url || GITHUB_RELEASES_PAGE_URL),
    publishedAt: String(raw?.published_at || ''),
    assets,
  };
}

async function fetchJsonWithTimeout(url: string, timeoutMs = 10000): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, {
      headers: {
        Accept: 'application/vnd.github+json',
      },
      cache: 'no-store',
      signal: controller.signal,
    });
  } finally {
    clearTimeout(timer);
  }
}

export function pickLatestOsRelease(list: unknown, platform?: UpdatePlatform): any | null {
  if (!Array.isArray(list)) return null;
  const prefix = getOsReleaseTagPrefix(platform);
  return list.find((item: any) =>
    item && !item.draft && String(item.tag_name || '').startsWith(prefix)
  ) || null;
}

export async function fetchLatestMagicRabbitRelease(platform?: UpdatePlatform): Promise<ReleaseInfo> {
  if (typeof window !== 'undefined' && window.cyberRabbitDesktop?.checkRelease) {
    return await window.cyberRabbitDesktop.checkRelease();
  }

  // The shared repository hosts several programs; /releases/latest could return another program's release,
  // so only CyberRabbit OS releases (cyberrabbit-os/<platform>/ tags) are considered.
  const listResponse = await fetchJsonWithTimeout(GITHUB_RELEASES_LIST_URL);
  if (!listResponse.ok) {
    throw new Error(`릴리스 정보를 불러오지 못했어요. (HTTP ${listResponse.status})`);
  }
  const first = pickLatestOsRelease(await listResponse.json(), platform);
  if (!first) {
    throw new Error('아직 게시된 릴리스 버전이 없어요.');
  }
  return parseGitHubReleasePayload(first);
}

export async function checkForAppUpdate(): Promise<UpdateCheckResult> {
  const currentVersion = getCurrentAppVersion();
  const platform = detectUpdatePlatform();

  try {
    const release = await fetchLatestMagicRabbitRelease(platform);
    const isNewer = compareVersions(release.version, currentVersion) > 0;
    const matchedAsset = selectAssetForPlatform(release.assets, platform);

    return {
      status: isNewer ? 'update-available' : 'up-to-date',
      currentVersion,
      platform,
      release,
      matchedAsset,
    };
  } catch (error: any) {
    return {
      status: 'error',
      currentVersion,
      platform,
      errorMessage: error?.message || '업데이트 확인 중 오류가 발생했어요.',
    };
  }
}

export function formatAssetSize(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '';
  if (bytes >= 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  if (bytes >= 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${bytes} B`;
}

function triggerBrowserDownload(url: string, fileName: string) {
  if (typeof document === 'undefined') return;
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = fileName;
  anchor.target = '_blank';
  anchor.rel = 'noopener noreferrer';
  anchor.style.display = 'none';
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
}

export async function performPlatformUpdate(options: {
  platform: UpdatePlatform;
  release: ReleaseInfo;
  matchedAsset?: ReleaseAsset | null;
  onProgress?: (percent: number) => void;
  nativeAndroidDownloader?: (url: string, fileName: string) => Promise<boolean>;
}): Promise<UpdateExecutionResult> {
  const {platform, release, matchedAsset, onProgress, nativeAndroidDownloader} = options;

  if (platform === 'web') {
    if (typeof window !== 'undefined') {
      window.location.reload();
    }
    return {
      ok: true,
      mode: 'web',
      reloaded: true,
      message: '최신 웹 버전을 불러오기 위해 페이지를 새로고침합니다.',
    };
  }

  if (platform === 'android-app') {
    const apk = isValidAndroidApkAsset(matchedAsset)
      ? matchedAsset
      : selectAssetForPlatform(release.assets, 'android-app');
    if (!apk) {
      if (typeof window !== 'undefined') {
        window.open(release.htmlUrl || GITHUB_RELEASES_PAGE_URL, '_blank', 'noopener,noreferrer');
      }
      return {
        ok: false,
        mode: 'android-app',
        message: '이번 릴리스에 .apk 파일이 없어 GitHub 릴리스 페이지를 열었어요.',
      };
    }

    // Prefer Android native DownloadManager so the saved file is guaranteed to keep its `.apk`
    // filename and `application/vnd.android.package-archive` MIME type (preventing mobile browsers
    // from saving GitHub redirect responses as `.pem` or `.bin`).
    let downloadedNatively = false;
    if (nativeAndroidDownloader) {
      try {
        downloadedNatively = await nativeAndroidDownloader(apk.browserDownloadUrl, apk.name);
      } catch {
        downloadedNatively = false;
      }
    } else {
      try {
        if (Capacitor.isNativePlatform() && Capacitor.getPlatform() === 'android') {
          const nativeRes = await NativeApkUpdater.downloadApkUpdate({
            url: apk.browserDownloadUrl,
            fileName: apk.name,
          });
          downloadedNatively = Boolean(nativeRes?.started);
        }
      } catch {
        downloadedNatively = false;
      }
    }

    if (downloadedNatively) {
      return {
        ok: true,
        mode: 'android-app',
        message: `${apk.name} 다운로드를 시작했어요. 상단 알림 또는 다운로드 폴더에서 APK 파일을 눌러 설치를 진행해 주세요.`,
      };
    }

    try {
      if (typeof window !== 'undefined') {
        const opened = window.open(apk.browserDownloadUrl, '_blank', 'noopener,noreferrer');
        if (!opened) {
          triggerBrowserDownload(apk.browserDownloadUrl, apk.name);
        }
      } else {
        triggerBrowserDownload(apk.browserDownloadUrl, apk.name);
      }
    } catch {
      triggerBrowserDownload(apk.browserDownloadUrl, apk.name);
    }
    return {
      ok: true,
      mode: 'android-app',
      message: `${apk.name} 다운로드를 시작했어요. 다운로드가 끝나면 상단 알림 또는 파일 앱에서 APK를 눌러 설치를 진행해 주세요.`,
    };
  }

  // windows-desktop
  const exe = matchedAsset && /\.exe$/i.test(matchedAsset.name)
    ? matchedAsset
    : selectAssetForPlatform(release.assets, 'windows-desktop');

  if (!exe) {
    if (typeof window !== 'undefined') {
      window.open(release.htmlUrl || GITHUB_RELEASES_PAGE_URL, '_blank', 'noopener,noreferrer');
    }
    return {
      ok: false,
      mode: 'windows-desktop',
      message: '이번 릴리스에 .exe 설치 파일이 없어 GitHub 릴리스 페이지를 열었어요.',
    };
  }

  if (typeof window !== 'undefined' && window.cyberRabbitDesktop?.downloadAndRunExe) {
    const unsubscribe = window.cyberRabbitDesktop.onUpdateProgress?.((progress) => {
      onProgress?.(progress.percent);
    });
    try {
      const res = await window.cyberRabbitDesktop.downloadAndRunExe({
        downloadUrl: exe.browserDownloadUrl,
        apiAssetUrl: exe.apiUrl,
        fileName: exe.name,
      });
      return {
        ok: true,
        mode: 'windows-desktop',
        message: res.launched
          ? `${exe.name} 다운로드를 완료하고 설치 프로그램을 실행했어요. 앱을 종료한 뒤 설치를 진행해 주세요.`
          : `${exe.name} 파일 다운로드가 완료됐어요.`,
      };
    } finally {
      unsubscribe?.();
    }
  }

  triggerBrowserDownload(exe.browserDownloadUrl, exe.name);
  return {
    ok: true,
    mode: 'windows-desktop',
    message: `${exe.name} 설치 파일 다운로드를 시작했어요. 완료 후 실행해 주세요.`,
  };
}
