import type { CompanionSettings } from '../types/companion';

const TOKEN_KEY = 'cyberrabbit_companion_token';
const SETTINGS_KEY = 'cyberrabbit_companion_settings';

// 웹 화면은 PC의 컴패니언 포트에서 내려오므로, 접속한 주소가 곧 서버 주소입니다.
function defaultServerUrl(): string {
  return window.location.origin;
}

export async function loadCompanionToken(): Promise<string> {
  try {
    return window.localStorage.getItem(TOKEN_KEY) || '';
  } catch {
    return '';
  }
}

export async function saveCompanionToken(token: string): Promise<void> {
  const trimmed = token.trim();
  // 저장에 실패하면 설정 화면에 오류가 표시되도록 예외를 그대로 둡니다.
  if (trimmed) {
    window.localStorage.setItem(TOKEN_KEY, trimmed);
  } else {
    window.localStorage.removeItem(TOKEN_KEY);
  }
}

export function loadCompanionSettings(): CompanionSettings {
  try {
    const raw = window.localStorage.getItem(SETTINGS_KEY);
    if (!raw) return { serverUrl: defaultServerUrl(), pollingIntervalSec: 10 };
    const parsed = JSON.parse(raw) as Partial<CompanionSettings>;
    const interval = parsed.pollingIntervalSec === 0 || parsed.pollingIntervalSec === 10 || parsed.pollingIntervalSec === 15
      ? parsed.pollingIntervalSec
      : 10;
    return {
      serverUrl: typeof parsed.serverUrl === 'string' && parsed.serverUrl ? parsed.serverUrl : defaultServerUrl(),
      pollingIntervalSec: interval,
    };
  } catch {
    return { serverUrl: defaultServerUrl(), pollingIntervalSec: 10 };
  }
}

export function saveCompanionSettings(settings: CompanionSettings): CompanionSettings {
  const normalized: CompanionSettings = {
    serverUrl: settings.serverUrl.trim().replace(/\/+$/, ''),
    pollingIntervalSec: settings.pollingIntervalSec,
  };
  try {
    window.localStorage.setItem(SETTINGS_KEY, JSON.stringify(normalized));
  } catch {
    // Ignore storage errors
  }
  return normalized;
}
