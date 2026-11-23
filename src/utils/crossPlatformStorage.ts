import { initDB } from './idbStorage';
import { notifyLocalBackupDataChanged } from './localBackupEvents';

export type AppRuntimePlatform = 'android' | 'desktop' | 'web';

const memoryCache = new Map<string, unknown>();
const flushListeners = new Set<() => Promise<void> | void>();
let lifecycleListenersInstalled = false;
let idbWriteQueue: Promise<void> = Promise.resolve();

export function clearCrossPlatformMemoryCache(): void {
  memoryCache.clear();
}

export function detectAppPlatform(): AppRuntimePlatform {
  if (typeof window === 'undefined') return 'web';
  const docPlatform =
    typeof document !== 'undefined' ? document.documentElement?.dataset?.platform : undefined;
  if (docPlatform === 'android') return 'android';
  const cap = (window as any).Capacitor;
  if (cap?.isNativePlatform?.() && cap?.getPlatform?.() === 'android') {
    return 'android';
  }
  if ((window as any).cyberRabbitUpdater && docPlatform !== 'android') {
    return 'desktop';
  }
  return 'web';
}

export function isAndroidEnvironment(): boolean {
  if (detectAppPlatform() === 'android') return true;
  if (typeof navigator !== 'undefined' && /Android/i.test(navigator.userAgent || '')) {
    return true;
  }
  return false;
}

export function getPlatformLabel(platform: AppRuntimePlatform = detectAppPlatform()): string {
  if (platform === 'android') return 'Android 앱 (Capacitor · 오프라인 영구 저장)';
  if (platform === 'desktop') return '데스크톱 앱 (로컬 폴더 · IndexedDB 연동)';
  return '웹 브라우저 (IndexedDB · 로컬 백업 연동)';
}

export function hasLocalStorage(): boolean {
  try {
    return typeof localStorage !== 'undefined' && typeof localStorage.getItem === 'function';
  } catch {
    return false;
  }
}

export function hasIndexedDb(): boolean {
  try {
    return typeof indexedDB !== 'undefined' && typeof indexedDB.open === 'function';
  } catch {
    return false;
  }
}

export function safeReadLocalJson<T>(key: string): T | null {
  if (memoryCache.has(key)) {
    return memoryCache.get(key) as T;
  }
  if (!hasLocalStorage()) return null;
  try {
    const raw = localStorage.getItem(key);
    if (raw === null) return null;
    const parsed = JSON.parse(raw) as T;
    memoryCache.set(key, parsed);
    return parsed;
  } catch {
    return null;
  }
}

export function safeWriteLocalJson(key: string, value: unknown): boolean {
  memoryCache.set(key, value);
  if (!hasLocalStorage()) return false;
  try {
    localStorage.setItem(key, JSON.stringify(value));
    return true;
  } catch (error) {
    console.warn(`Local storage mirror skipped for "${key}"; primary IndexedDB remains active:`, error);
    return false;
  }
}

export function safeReadLocalString(key: string): string | null {
  if (memoryCache.has(key)) {
    const val = memoryCache.get(key);
    return typeof val === 'string' ? val : null;
  }
  if (!hasLocalStorage()) return null;
  try {
    const val = localStorage.getItem(key);
    if (val !== null) memoryCache.set(key, val);
    return val;
  } catch {
    return null;
  }
}

export function safeWriteLocalString(key: string, value: string): boolean {
  memoryCache.set(key, value);
  if (!hasLocalStorage()) return false;
  try {
    localStorage.setItem(key, value);
    return true;
  } catch {
    return false;
  }
}

export async function readIdbAppData<T>(key: string): Promise<T | null> {
  if (!hasIndexedDb()) return null;
  try {
    const db = await initDB();
    return await new Promise<T | null>((resolve, reject) => {
      const tx = db.transaction('appData', 'readonly');
      const req = tx.objectStore('appData').get(key);
      tx.oncomplete = () => resolve((req.result as T | undefined) ?? null);
      tx.onerror = tx.onabort = () => reject(tx.error || req.error || new Error('IndexedDB read error'));
    });
  } catch (error) {
    console.warn(`IndexedDB read fallback triggered for "${key}":`, error);
    return null;
  }
}

export function writeIdbAppData(key: string, value: unknown): Promise<void> {
  if (!hasIndexedDb()) return Promise.resolve();
  const op = idbWriteQueue.then(async () => {
    const db = await initDB();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction('appData', 'readwrite');
      tx.objectStore('appData').put(value, key);
      tx.oncomplete = () => {
        notifyLocalBackupDataChanged(`idb:appData:${key}`);
        resolve();
      };
      tx.onerror = tx.onabort = () => reject(tx.error || new Error('IndexedDB write error'));
    });
  });
  idbWriteQueue = op.catch((error) => {
    console.warn(`IndexedDB write failed for "${key}":`, error);
    if (typeof window !== 'undefined' && typeof CustomEvent !== 'undefined') {
      window.dispatchEvent(new CustomEvent('omnis-save-error', { detail: String(error?.message || error) }));
    }
  });
  return op;
}

export function ensureLifecycleFlushListeners(): void {
  if (lifecycleListenersInstalled || typeof window === 'undefined' || typeof document === 'undefined') {
    return;
  }
  lifecycleListenersInstalled = true;
  const runFlush = () => {
    for (const listener of flushListeners) {
      try {
        void listener();
      } catch (err) {
        console.warn('Flush listener error:', err);
      }
    }
  };
  window.addEventListener('pagehide', runFlush);
  window.addEventListener('beforeunload', runFlush);
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) runFlush();
  });
}

export function registerStorageFlush(listener: () => Promise<void> | void): () => void {
  ensureLifecycleFlushListeners();
  flushListeners.add(listener);
  return () => {
    flushListeners.delete(listener);
  };
}
