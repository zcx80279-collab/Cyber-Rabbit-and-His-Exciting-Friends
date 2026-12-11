// In-memory & multi-layer API key store for CyberRabbit OS
// Keeps key synced across RAM memory, window global object, sessionStorage, localStorage, and DOM inputs.

import { syncServerSecret } from './serverSecretSync.ts';

let inMemoryApiKey: string = '';
const listeners: Set<(key: string) => void> = new Set();
const STORAGE_KEY = 'cyberrabbit_runtime_gemini_key';

function cleanKey(val: unknown): string {
  if (typeof val !== 'string') return '';
  return val.replace(/[\r\n\s]/g, '').trim();
}

export const getGeminiApiKey = (): string => {
  // 1. In-memory variable
  if (inMemoryApiKey && inMemoryApiKey.trim()) {
    return inMemoryApiKey.trim();
  }

  // 2. Window global object
  if (typeof window !== 'undefined') {
    const windowKey = (window as any).__CYBERRABBIT_GEMINI_KEY__;
    if (typeof windowKey === 'string' && windowKey.trim()) {
      const cleaned = cleanKey(windowKey);
      inMemoryApiKey = cleaned;
      return cleaned;
    }

    // 3. sessionStorage
    try {
      const sessKey = sessionStorage.getItem(STORAGE_KEY);
      if (sessKey && sessKey.trim()) {
        const cleaned = cleanKey(sessKey);
        inMemoryApiKey = cleaned;
        (window as any).__CYBERRABBIT_GEMINI_KEY__ = cleaned;
        return cleaned;
      }
    } catch {}

    // 4. localStorage
    try {
      const localKey = localStorage.getItem(STORAGE_KEY);
      if (localKey && localKey.trim()) {
        const cleaned = cleanKey(localKey);
        inMemoryApiKey = cleaned;
        (window as any).__CYBERRABBIT_GEMINI_KEY__ = cleaned;
        return cleaned;
      }
    } catch {}

    // 5. DOM Inspection Fallback (Inspect any rendered inputs in the document)
    try {
      const inputs = document.querySelectorAll<HTMLInputElement>(
        'input[type="password"], input[placeholder*="Gemini"], input[aria-label*="Gemini"], input[name*="apiKey"]'
      );
      for (const input of Array.from(inputs)) {
        const val = cleanKey(input.value);
        if (val && val.length >= 10) {
          setGeminiApiKey(val);
          return val;
        }
      }
    } catch {}
  }

  return '';
};

export const setGeminiApiKey = (key: string): void => {
  const cleaned = cleanKey(key);
  inMemoryApiKey = cleaned;

  if (typeof window !== 'undefined') {
    (window as any).__CYBERRABBIT_GEMINI_KEY__ = cleaned;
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

  syncServerSecret('gemini', cleaned);
  listeners.forEach((listener) => {
    try {
      listener(cleaned);
    } catch {}
  });
};

export const clearGeminiApiKey = (): void => {
  inMemoryApiKey = '';
  syncServerSecret('gemini', '');
  if (typeof window !== 'undefined') {
    (window as any).__CYBERRABBIT_GEMINI_KEY__ = '';
    try {
      sessionStorage.removeItem(STORAGE_KEY);
      localStorage.removeItem(STORAGE_KEY);
    } catch {}
  }
  listeners.forEach((listener) => {
    try {
      listener('');
    } catch {}
  });
};

export const subscribeGeminiApiKey = (callback: (key: string) => void): (() => void) => {
  listeners.add(callback);
  return () => {
    listeners.delete(callback);
  };
};
