// 토순이 전용(유료) API 키 저장소.
// 우체통(무료) 키는 geminiApiKeyStorage.ts가 맡고, 둘은 절대 섞지 않는다.

import { syncServerSecret } from './serverSecretSync.ts';

const STORAGE_KEY = 'cyberrabbit_runtime_tosuni_key';
const listeners: Set<(key: string) => void> = new Set();
let inMemoryKey = '';

function cleanKey(val: unknown): string {
  if (typeof val !== 'string') return '';
  return val.replace(/[\r\n\s]/g, '').trim();
}

export const getTosuniApiKey = (): string => {
  if (inMemoryKey) return inMemoryKey;
  if (typeof window === 'undefined') return '';
  try {
    const stored = cleanKey(
      sessionStorage.getItem(STORAGE_KEY) ?? localStorage.getItem(STORAGE_KEY)
    );
    if (stored) {
      inMemoryKey = stored;
      return stored;
    }
  } catch {}
  return '';
};

export const setTosuniApiKey = (key: string): void => {
  const cleaned = cleanKey(key);
  inMemoryKey = cleaned;
  if (typeof window !== 'undefined') {
    try {
      if (cleaned) {
        sessionStorage.setItem(STORAGE_KEY, cleaned);
        localStorage.setItem(STORAGE_KEY, cleaned);
      } else {
        sessionStorage.removeItem(STORAGE_KEY);
        localStorage.removeItem(STORAGE_KEY);
      }
    } catch {}
  }
  syncServerSecret('tosuni', cleaned);
  listeners.forEach((listener) => {
    try {
      listener(cleaned);
    } catch {}
  });
};

export const clearTosuniApiKey = (): void => setTosuniApiKey('');

export const subscribeTosuniApiKey = (callback: (key: string) => void): (() => void) => {
  listeners.add(callback);
  return () => {
    listeners.delete(callback);
  };
};
