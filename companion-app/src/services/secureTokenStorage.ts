import { Capacitor } from '@capacitor/core';
import { SecureStorage } from '@aparajita/capacitor-secure-storage';
import type { CompanionSettings } from '../types/companion';

const TOKEN_KEY = 'cyberrabbit_companion_token';
const SETTINGS_KEY = 'cyberrabbit_companion_settings';

export function isNativeSecureStorage(): boolean {
  return Capacitor.isNativePlatform();
}

export async function loadCompanionToken(): Promise<string> {
  if (Capacitor.isNativePlatform()) {
    try {
      const val = await SecureStorage.get(TOKEN_KEY);
      return typeof val === 'string' ? val : '';
    } catch {
      return '';
    }
  }
  try {
    return window.sessionStorage.getItem(TOKEN_KEY) || '';
  } catch {
    return '';
  }
}

export async function saveCompanionToken(token: string): Promise<void> {
  const trimmed = token.trim();
  if (Capacitor.isNativePlatform()) {
    if (trimmed) {
      await SecureStorage.set(TOKEN_KEY, trimmed);
    } else {
      await SecureStorage.remove(TOKEN_KEY).catch(() => {});
    }
    return;
  }
  try {
    if (trimmed) {
      window.sessionStorage.setItem(TOKEN_KEY, trimmed);
    } else {
      window.sessionStorage.removeItem(TOKEN_KEY);
    }
  } catch {
    // Ignore storage errors in restricted browser environments
  }
}

export function loadCompanionSettings(): CompanionSettings {
  try {
    const raw = window.localStorage.getItem(SETTINGS_KEY);
    if (!raw) return { serverUrl: '', pollingIntervalSec: 12 as 10 };
    const parsed = JSON.parse(raw) as Partial<CompanionSettings>;
    const interval = parsed.pollingIntervalSec === 0 || parsed.pollingIntervalSec === 10 || parsed.pollingIntervalSec === 15
      ? parsed.pollingIntervalSec
      : 10;
    return {
      serverUrl: typeof parsed.serverUrl === 'string' ? parsed.serverUrl : '',
      pollingIntervalSec: interval,
    };
  } catch {
    return { serverUrl: '', pollingIntervalSec: 10 };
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
