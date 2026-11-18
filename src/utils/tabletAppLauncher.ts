import { Capacitor } from '@capacitor/core';
import { AppLauncher } from '@capacitor/app-launcher';

export interface OsInternalTarget {
  id: string;
  name: string;
}

export const APP_SHORTCUT_TARGETS: OsInternalTarget[] = [
  { id: 'main_os', name: '사이버토끼OS' },
  { id: 'subboard', name: '서브보드' },
  { id: 'archive', name: '아카이브' },
  { id: 'creative_ai', name: '창작 AI' },
  { id: 'settings', name: 'OS 환경설정' },
];

export type TabletPresetIconKey =
  | 'diary'
  | 'chrome'
  | 'youtube'
  | 'kakao'
  | 'gallery'
  | 'settings'
  | 'calendar'
  | 'notion'
  | 'drive'
  | 'notebooklm'
  | 'notes';

export interface TabletAppPreset {
  id: string;
  label: string;
  packageName: string;
  iconKey: TabletPresetIconKey;
  featured?: boolean;
  fallbackTargets?: string[];
}

export const TABLET_APP_PRESETS: TabletAppPreset[] = [
  {
    id: 'cyber-diary',
    label: '사이버 다이어리',
    packageName: 'com.cyberrabbit.diary',
    iconKey: 'diary',
    featured: true,
  },
  {
    id: 'chrome',
    label: '크롬',
    packageName: 'com.android.chrome',
    iconKey: 'chrome',
  },
  {
    id: 'youtube',
    label: '유튜브',
    packageName: 'com.google.android.youtube',
    iconKey: 'youtube',
  },
  {
    id: 'kakaotalk',
    label: '카카오톡',
    packageName: 'com.kakao.talk',
    iconKey: 'kakao',
  },
  {
    id: 'gallery',
    label: '갤러리',
    packageName: 'com.sec.android.gallery3d',
    iconKey: 'gallery',
    fallbackTargets: [
      'com.google.android.apps.photos',
      'com.miui.gallery',
      'com.android.gallery3d',
      'content://media/external/images/media',
    ],
  },
  {
    id: 'settings',
    label: '설정',
    packageName: 'com.android.settings',
    iconKey: 'settings',
    fallbackTargets: ['android.settings.SETTINGS'],
  },
  {
    id: 'calendar',
    label: '캘린더',
    packageName: 'com.google.android.calendar',
    iconKey: 'calendar',
    fallbackTargets: ['com.samsung.android.calendar', 'com.android.calendar'],
  },
  {
    id: 'notion',
    label: '노션',
    packageName: 'notion.id',
    iconKey: 'notion',
  },
  {
    id: 'drive',
    label: '구글 드라이브',
    packageName: 'com.google.android.apps.docs',
    iconKey: 'drive',
  },
  {
    id: 'notebooklm',
    label: '노트북LM',
    packageName: 'com.google.android.apps.labs.language.tailwind',
    iconKey: 'notebooklm',
  },
  {
    id: 'samsung-notes',
    label: '삼성 노트',
    packageName: 'com.samsung.android.app.notes',
    iconKey: 'notes',
    fallbackTargets: ['com.google.android.keep'],
  },
];

const ANDROID_PACKAGE_FULL_RE = /^[a-zA-Z][a-zA-Z0-9_]*(\.[a-zA-Z][a-zA-Z0-9_]*)+$/;
const REVERSE_DNS_FIRST_SEG_RE =
  /^(com|org|net|kr|jp|tv|io|me|de|ru|app|dev|ai|xyz|co|uk|edu|gov|mil|int|info|biz|cc|gg|team)$/i;
const DISALLOWED_SCHEMES = new Set(['javascript:', 'data:', 'vbscript:', 'file:', 'blob:']);

export type ClassifiedShortcutTarget =
  | { kind: 'empty' }
  | { kind: 'os-internal'; target: string }
  | { kind: 'android-package'; packageName: string; raw: string }
  | { kind: 'deep-link'; url: string; scheme: string }
  | { kind: 'web-url'; url: string }
  | { kind: 'invalid'; reason?: string };

export function isLikelyAndroidPackageName(value: string): boolean {
  const trimmed = value.trim();
  if (!trimmed || /\s/.test(trimmed)) return false;
  if (!ANDROID_PACKAGE_FULL_RE.test(trimmed)) return false;

  const segments = trimmed.split('.');
  if (segments[0].toLowerCase() === 'www') return false;
  if (trimmed === 'notion.id') return true;
  if (segments.length >= 3) return true;

  // 2-segment identifier: accept reverse-DNS prefixes (e.g. com.discord, org.wikipedia),
  // reject bare web domains like google.com or naver.kr.
  return REVERSE_DNS_FIRST_SEG_RE.test(segments[0]);
}

export function extractPackageFromUrlOrString(raw: string): string | null {
  const trimmed = raw.trim();
  if (!trimmed || /\s/.test(trimmed)) return null;

  if (isLikelyAndroidPackageName(trimmed)) {
    return trimmed;
  }

  // Handle intent://...#Intent;...package=com.xxx.xxx;...;end
  if (/^intent:/i.test(trimmed)) {
    const pkgMatch = trimmed.match(/(?:;|#)package=([a-zA-Z][a-zA-Z0-9_]*(?:\.[a-zA-Z0-9_]+)+)/);
    if (pkgMatch && ANDROID_PACKAGE_FULL_RE.test(pkgMatch[1])) {
      return pkgMatch[1];
    }
  }

  // Handle android-app://com.xxx.xxx/...
  if (/^android-app:\/\//i.test(trimmed)) {
    const withoutScheme = trimmed.replace(/^android-app:\/\//i, '').split(/[/?#]/)[0];
    if (ANDROID_PACKAGE_FULL_RE.test(withoutScheme)) {
      return withoutScheme;
    }
  }

  // Handle Google Play Store URL or market://details?id=com.xxx.xxx
  try {
    const url = new URL(trimmed);
    const isPlayStore =
      (url.protocol === 'https:' || url.protocol === 'http:') &&
      url.hostname === 'play.google.com' &&
      url.pathname.includes('/store/apps/details');
    const isMarket = url.protocol === 'market:';
    if (isPlayStore || isMarket) {
      const pkg = url.searchParams.get('id')?.trim() || '';
      if (ANDROID_PACKAGE_FULL_RE.test(pkg)) {
        return pkg;
      }
    }
  } catch {
    // Not a standard URL
  }

  return null;
}

function convertIntentUriToDeepLink(intentUri: string): string | null {
  // e.g. intent://host/path#Intent;scheme=myapp;package=com.xxx;end -> myapp://host/path
  const match = intentUri.match(/^intent:\/\/([^#]*)#Intent;([^;]+(?:;[^;]+)*);end$/i);
  if (!match) return null;
  const hostAndPath = match[1] || '';
  const params = match[2].split(';');
  const schemeParam = params.find((p) => p.toLowerCase().startsWith('scheme='));
  if (!schemeParam) return null;
  const scheme = schemeParam.slice('scheme='.length).trim();
  if (!scheme || DISALLOWED_SCHEMES.has(`${scheme.toLowerCase()}:`)) return null;
  return `${scheme}://${hostAndPath}`;
}

export function classifyShortcutTarget(raw: string): ClassifiedShortcutTarget {
  const trimmed = (raw || '').trim();
  if (!trimmed) return { kind: 'empty' };

  if (APP_SHORTCUT_TARGETS.some((item) => item.id === trimmed)) {
    return { kind: 'os-internal', target: trimmed };
  }

  const extractedPkg = extractPackageFromUrlOrString(trimmed);
  if (extractedPkg) {
    return { kind: 'android-package', packageName: extractedPkg, raw: trimmed };
  }

  if (/^intent:\/\//i.test(trimmed)) {
    const converted = convertIntentUriToDeepLink(trimmed);
    if (converted) {
      const scheme = converted.split(':')[0].toLowerCase();
      return { kind: 'deep-link', url: converted, scheme };
    }
    return { kind: 'deep-link', url: trimmed, scheme: 'intent' };
  }

  if (/^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(trimmed)) {
    try {
      const parsed = new URL(trimmed);
      const protocol = parsed.protocol.toLowerCase();
      if (DISALLOWED_SCHEMES.has(protocol)) {
        return { kind: 'invalid', reason: '허용되지 않는 URL 스킴입니다.' };
      }
      if (protocol === 'https:' || protocol === 'http:') {
        return { kind: 'web-url', url: trimmed };
      }
      return {
        kind: 'deep-link',
        url: trimmed,
        scheme: protocol.replace(/:$/, ''),
      };
    } catch {
      return { kind: 'invalid', reason: '올바른 주소 형식이 아닙니다.' };
    }
  }

  return {
    kind: 'invalid',
    reason: '패키지명(예: com.cyberrabbit.diary), 딥링크(예: youtube://) 또는 https:// 주소를 입력해 주세요.',
  };
}

export function isValidShortcutTarget(raw: string): boolean {
  const classified = classifyShortcutTarget(raw);
  return classified.kind !== 'empty' && classified.kind !== 'invalid';
}

export function findMatchingTabletPreset(raw: string): TabletAppPreset | null {
  const classified = classifyShortcutTarget(raw);
  if (classified.kind !== 'android-package') return null;
  return (
    TABLET_APP_PRESETS.find(
      (preset) =>
        preset.packageName === classified.packageName ||
        preset.fallbackTargets?.includes(classified.packageName)
    ) || null
  );
}

export function getShortcutSubtitle(raw: string): string {
  const classified = classifyShortcutTarget(raw);
  switch (classified.kind) {
    case 'empty':
      return '앱 선택 · 편집';
    case 'os-internal': {
      const found = APP_SHORTCUT_TARGETS.find((item) => item.id === classified.target);
      return found ? `OS · ${found.name}` : 'OS 기능';
    }
    case 'android-package':
      return classified.packageName;
    case 'deep-link':
      return `${classified.scheme}:// 딥링크`;
    case 'web-url': {
      try {
        return new URL(classified.url).hostname;
      } catch {
        return '웹 링크';
      }
    }
    default:
      return '주소 확인 필요';
  }
}

export function getSystemFallbackCandidates(packageName: string): string[] {
  const matchedPreset = TABLET_APP_PRESETS.find(
    (p) => p.packageName === packageName || p.fallbackTargets?.includes(packageName)
  );
  if (!matchedPreset) return [packageName];

  const all = [matchedPreset.packageName, ...(matchedPreset.fallbackTargets || [])];
  const ordered = [packageName, ...all.filter((item) => item !== packageName)];
  return Array.from(new Set(ordered));
}

export function isCapacitorAndroidRuntime(): boolean {
  try {
    return Capacitor.isNativePlatform() && Capacitor.getPlatform() === 'android';
  } catch {
    return false;
  }
}

export interface AppLauncherLike {
  canOpenUrl(options: { url: string }): Promise<{ value: boolean }>;
  openUrl(options: { url: string }): Promise<{ completed: boolean }>;
}

export interface ShortcutLaunchOutcome {
  ok: boolean;
  mode: 'os-internal' | 'native-launched' | 'web-opened' | 'web-blocked' | 'not-installed' | 'invalid';
  message?: string;
}

function openExternalWebLinkSafely(url: string): void {
  if (typeof document === 'undefined') return;
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.target = '_blank';
  anchor.rel = 'noopener noreferrer';
  anchor.style.display = 'none';
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
}

export async function launchTabletOrPcShortcut(options: {
  name: string;
  target: string;
  onOpenInternalShortcut: (id: string) => void;
  isNativeAndroid?: boolean;
  launcher?: AppLauncherLike;
  openWebLink?: (url: string) => void;
}): Promise<ShortcutLaunchOutcome> {
  const {
    name,
    target,
    onOpenInternalShortcut,
    isNativeAndroid = isCapacitorAndroidRuntime(),
    launcher = AppLauncher,
    openWebLink = openExternalWebLinkSafely,
  } = options;

  const classified = classifyShortcutTarget(target);

  if (classified.kind === 'empty' || classified.kind === 'invalid') {
    return {
      ok: false,
      mode: 'invalid',
      message: classified.kind === 'invalid' ? classified.reason : '바로가기 대상을 먼저 설정해 주세요.',
    };
  }

  if (classified.kind === 'os-internal') {
    onOpenInternalShortcut(classified.target);
    return { ok: true, mode: 'os-internal' };
  }

  if (classified.kind === 'web-url') {
    if (isNativeAndroid) {
      try {
        const res = await launcher.openUrl({ url: classified.url });
        if (res.completed) {
          return {
            ok: true,
            mode: 'native-launched',
            message: `「${name}」 웹 주소를 열었어요.`,
          };
        }
      } catch {
        // Fallback to anchor open below
      }
    }
    openWebLink(classified.url);
    return {
      ok: true,
      mode: 'web-opened',
      message: `「${name}」 웹 페이지를 새 탭에서 열었어요.`,
    };
  }

  // Android package name or custom deep link URL
  const displayTarget =
    classified.kind === 'android-package' ? classified.packageName : classified.url;

  if (!isNativeAndroid) {
    return {
      ok: false,
      mode: 'web-blocked',
      message: `웹 브라우저 환경에서는 설치된 앱을 실행할 수 없어요. Android 태블릿 앱에서 「${name}」(${displayTarget})을 터치하면 즉시 실행됩니다.`,
    };
  }

  const candidates =
    classified.kind === 'android-package'
      ? getSystemFallbackCandidates(classified.packageName)
      : [classified.url];

  // Pass 1: Prefer candidates verified via canOpenUrl
  for (const candidate of candidates) {
    try {
      const check = await launcher.canOpenUrl({ url: candidate }).catch(() => ({ value: false }));
      if (check.value) {
        const res = await launcher.openUrl({ url: candidate });
        if (res.completed) {
          return {
            ok: true,
            mode: 'native-launched',
            message: `「${name}」 앱을 실행했어요.`,
          };
        }
      }
    } catch {
      // Try next candidate
    }
  }

  // Pass 2: Direct openUrl fallback (handles intent actions like android.settings.SETTINGS or custom filters)
  for (const candidate of candidates) {
    try {
      const res = await launcher.openUrl({ url: candidate });
      if (res.completed) {
        return {
          ok: true,
          mode: 'native-launched',
          message: `「${name}」 앱을 실행했어요.`,
        };
      }
    } catch {
      // Try next candidate
    }
  }

  return {
    ok: false,
    mode: 'not-installed',
    message: `태블릿에서 「${name}」(${displayTarget}) 앱을 찾지 못했어요. 기기에 앱이 설치되어 있는지 확인해 주세요.`,
  };
}
