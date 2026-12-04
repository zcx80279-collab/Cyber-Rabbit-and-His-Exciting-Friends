import { initDB } from './idbStorage';
import { initImageDB } from './imageStorage';
import { getCurrentAppVersion } from './appUpdater';
import { clearCrossPlatformMemoryCache, hasIndexedDb, hasLocalStorage } from './crossPlatformStorage';
import { runWithoutBackupDirtyNotification } from './localBackupEvents';
import { collectAllActiveMediaRefs } from './storageCleaner';
import {
  LOCAL_BACKUP_FORMAT,
  LOCAL_BACKUP_SCHEMA_VERSION,
  sanitizeLocalBackupPayload,
  shouldExcludeIdbAppDataKey,
  shouldExcludeLocalStorageKey,
  type LocalBackupPayload,
  type SerializedIdbBlob,
} from './localBackupSchema';

export interface LocalBackupStorageAdapter {
  readLocalStorageEntries: () => Record<string, string>;
  replaceLocalStorageUserEntries: (
    nextEntries: Record<string, string>,
    isExcludedKey: (key: string) => boolean
  ) => void;
  readAppDataEntries: () => Promise<Record<string, unknown>>;
  replaceAppDataEntries: (nextEntries: Record<string, unknown>) => Promise<void>;
  readImageBlobs: () => Promise<Record<string, Blob>>;
  replaceImageBlobs: (nextBlobs: Record<string, Blob>) => Promise<void>;
}

export async function blobToDataUrlSafe(blob: Blob): Promise<string> {
  const mime = blob.type || 'application/octet-stream';
  const buffer = await blob.arrayBuffer();
  const bytes = new Uint8Array(buffer);

  if (typeof Buffer !== 'undefined' && typeof btoa !== 'function') {
    return `data:${mime};base64,${Buffer.from(bytes).toString('base64')}`;
  }

  let binary = '';
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const slice = bytes.subarray(i, Math.min(i + chunkSize, bytes.length));
    binary += String.fromCharCode(...slice);
  }
  return `data:${mime};base64,${btoa(binary)}`;
}

export function dataUrlToBlobSafe(dataUrl: string, fallbackMime = 'application/octet-stream'): Blob {
  const commaIdx = dataUrl.indexOf(',');
  if (commaIdx === -1) {
    throw new Error('올바른 데이터 URL 형식이 아니에요.');
  }
  const header = dataUrl.slice(0, commaIdx);
  const rawBody = dataUrl.slice(commaIdx + 1);
  const body = /\s/.test(rawBody) ? rawBody.replace(/\s+/g, '') : rawBody;
  const mimeMatch = header.match(/^data:([^;]+);base64$/i);
  if (!mimeMatch) {
    throw new Error('지원하지 않는 Base64 미디어 형식이에요.');
  }
  const mime = mimeMatch[1] || fallbackMime;

  if (typeof atob === 'function') {
    // Decode in 3MB base64 chunks (multiple of 4) to prevent large JS heap spikes on mobile WebView.
    const chunkChars = 3 * 1024 * 1024;
    if (body.length <= chunkChars) {
      const binary = atob(body);
      const bytes = new Uint8Array(binary.length);
      for (let i = 0; i < binary.length; i++) {
        bytes[i] = binary.charCodeAt(i);
      }
      return new Blob([bytes.buffer as ArrayBuffer], { type: mime });
    }
    const parts: ArrayBuffer[] = [];
    for (let offset = 0; offset < body.length; offset += chunkChars) {
      const slice = body.slice(offset, offset + chunkChars);
      const binary = atob(slice);
      const bytes = new Uint8Array(binary.length);
      for (let i = 0; i < binary.length; i++) {
        bytes[i] = binary.charCodeAt(i);
      }
      parts.push(bytes.buffer as ArrayBuffer);
    }
    return new Blob(parts, { type: mime });
  } else if (typeof Buffer !== 'undefined') {
    const buf = Buffer.from(body, 'base64');
    const bytes = new Uint8Array(buf.buffer, buf.byteOffset, buf.byteLength);
    return new Blob([bytes.buffer as ArrayBuffer], { type: mime });
  } else {
    throw new Error('Base64 디코딩을 지원하지 않는 환경이에요.');
  }
}

async function readAllFromIdbStore<T>(
  openDb: () => Promise<IDBDatabase>,
  storeName: string
): Promise<Record<string, T>> {
  if (!hasIndexedDb()) return {};
  const db = await openDb();
  return new Promise<Record<string, T>>((resolve, reject) => {
    const result: Record<string, T> = {};
    const tx = db.transaction(storeName, 'readonly');
    const store = tx.objectStore(storeName);
    const cursorReq = store.openCursor();
    cursorReq.onsuccess = () => {
      const cursor = cursorReq.result;
      if (!cursor) return;
      const key = String(cursor.key);
      result[key] = cursor.value as T;
      cursor.continue();
    };
    tx.oncomplete = () => resolve(result);
    tx.onerror = tx.onabort = () =>
      reject(tx.error || cursorReq.error || new Error(`IndexedDB(${storeName}) 읽기에 실패했어요.`));
  });
}

async function replaceAllInIdbStore<T>(
  openDb: () => Promise<IDBDatabase>,
  storeName: string,
  entries: Record<string, T>,
  keepKeyPredicate?: (key: string) => boolean
): Promise<void> {
  if (!hasIndexedDb()) return;
  const db = await openDb();
  await new Promise<void>((resolve, reject) => {
    let settled = false;
    const finishResolve = () => {
      if (settled) return;
      settled = true;
      resolve();
    };
    const finishReject = (err: unknown) => {
      if (settled) return;
      settled = true;
      reject(err instanceof Error ? err : new Error(String(err || `IndexedDB(${storeName}) 쓰기에 실패했어요.`)));
    };

    const tx = db.transaction(storeName, 'readwrite');
    const store = tx.objectStore(storeName);

    const writeNewEntries = () => {
      for (const [key, value] of Object.entries(entries)) {
        store.put(value, key);
      }
    };

    if (!keepKeyPredicate) {
      const clearReq = store.clear();
      clearReq.onsuccess = () => {
        try {
          writeNewEntries();
        } catch (err) {
          try { tx.abort(); } catch {}
          finishReject(err);
        }
      };
      clearReq.onerror = () => {
        const err = clearReq.error || tx.error;
        try { tx.abort(); } catch {}
        finishReject(err);
      };
    } else {
      const keysToDelete: IDBValidKey[] = [];
      const cursorReq = store.openCursor();
      cursorReq.onsuccess = () => {
        const cursor = cursorReq.result;
        if (cursor) {
          const strKey = String(cursor.key);
          if (!keepKeyPredicate(strKey)) {
            keysToDelete.push(cursor.key);
          }
          cursor.continue();
        } else {
          try {
            for (const key of keysToDelete) {
              store.delete(key);
            }
            writeNewEntries();
          } catch (err) {
            try { tx.abort(); } catch {}
            finishReject(err);
          }
        }
      };
      cursorReq.onerror = () => {
        const err = cursorReq.error || tx.error;
        try { tx.abort(); } catch {}
        finishReject(err);
      };
    }

    tx.oncomplete = () => finishResolve();
    tx.onerror = tx.onabort = () =>
      finishReject(tx.error || new Error(`IndexedDB(${storeName}) 쓰기에 실패했어요.`));
  });
}

export function createBrowserStorageAdapter(): LocalBackupStorageAdapter {
  return {
    readLocalStorageEntries: () => {
      const out: Record<string, string> = {};
      if (!hasLocalStorage()) return out;
      for (let i = 0; i < localStorage.length; i++) {
        const key = localStorage.key(i);
        if (!key) continue;
        const val = localStorage.getItem(key);
        if (val !== null) out[key] = val;
      }
      return out;
    },
    replaceLocalStorageUserEntries: (nextEntries, isExcludedKey) => {
      if (!hasLocalStorage()) return;
      const existingKeys: string[] = [];
      for (let i = 0; i < localStorage.length; i++) {
        const key = localStorage.key(i);
        if (key) existingKeys.push(key);
      }
      for (const key of existingKeys) {
        if (!isExcludedKey(key) && !(key in nextEntries)) {
          localStorage.removeItem(key);
        }
      }
      for (const [key, value] of Object.entries(nextEntries)) {
        if (isExcludedKey(key)) continue;
        localStorage.setItem(key, value);
      }
    },
    readAppDataEntries: () => readAllFromIdbStore<unknown>(initDB, 'appData'),
    replaceAppDataEntries: (nextEntries) =>
      replaceAllInIdbStore<unknown>(initDB, 'appData', nextEntries, (key) =>
        shouldExcludeIdbAppDataKey(key)
      ),
    readImageBlobs: async () => {
      const raw = await readAllFromIdbStore<unknown>(initImageDB, 'images');
      const out: Record<string, Blob> = {};
      for (const [key, val] of Object.entries(raw)) {
        if (val instanceof Blob) {
          out[key] = val;
        }
      }
      return out;
    },
    replaceImageBlobs: (nextBlobs) => replaceAllInIdbStore<Blob>(initImageDB, 'images', nextBlobs),
  };
}

export async function collectLocalBackupPayload(
  options?: {
    appVersion?: string;
    adapter?: LocalBackupStorageAdapter;
  }
): Promise<LocalBackupPayload> {
  const adapter = options?.adapter ?? createBrowserStorageAdapter();
  const rawLocal = adapter.readLocalStorageEntries();
  const filteredLocal: Record<string, string> = {};
  for (const [key, value] of Object.entries(rawLocal)) {
    if (!shouldExcludeLocalStorageKey(key)) {
      filteredLocal[key] = value;
    }
  }

  const rawAppData = await adapter.readAppDataEntries();
  const filteredAppData: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(rawAppData)) {
    if (!shouldExcludeIdbAppDataKey(key)) {
      filteredAppData[key] = value;
    }
  }

  const rawBlobs = await adapter.readImageBlobs();
  const activeMediaRefs = hasIndexedDb()
    ? await collectAllActiveMediaRefs().catch(() => null)
    : null;
  const serializedImages: Record<string, SerializedIdbBlob> = {};
  for (const [key, blob] of Object.entries(rawBlobs)) {
    if (activeMediaRefs && !activeMediaRefs.has(key)) {
      continue;
    }
    try {
      const dataUrl = await blobToDataUrlSafe(blob);
      serializedImages[key] = {
        mimeType: blob.type || 'application/octet-stream',
        dataUrl,
      };
    } catch (err) {
      console.warn(`[LocalBackup] Failed to serialize media "${key}":`, err);
    }
  }

  const draft: LocalBackupPayload = {
    format: LOCAL_BACKUP_FORMAT,
    version: LOCAL_BACKUP_SCHEMA_VERSION,
    appVersion: options?.appVersion ?? getCurrentAppVersion(),
    exportedAt: new Date().toISOString(),
    data: {
      localStorage: filteredLocal,
      idb: {
        appData: filteredAppData,
        images: serializedImages,
      },
    },
  };

  return sanitizeLocalBackupPayload(draft);
}

/**
 * Restores a validated backup payload atomically with automatic rollback.
 * If any step fails, existing localStorage, OmnisLoreDB, and OmnisImageDB user data are restored intact.
 * Excluded keys (auth tokens, API keys, temp caches) are never overwritten or deleted.
 */
export interface RestoreApplyProgressInfo {
  percent: number;
  detail: string;
}

export async function restoreLocalBackupPayload(
  payload: LocalBackupPayload,
  options?: {
    adapter?: LocalBackupStorageAdapter;
    onProgress?: (info: RestoreApplyProgressInfo) => void;
  }
): Promise<void> {
  const adapter = options?.adapter ?? createBrowserStorageAdapter();
  const onProgress = options?.onProgress;
  const cleanPayload = sanitizeLocalBackupPayload(payload);

  // 1. Pre-decode all Blobs BEFORE mutating any live storage so corrupt base64 fails cleanly upfront.
  const decodedBlobs: Record<string, Blob> = {};
  const imageEntries = Object.entries(cleanPayload.data.idb.images);
  const totalImages = imageEntries.length;
  onProgress?.({
    percent: 72,
    detail: totalImages > 0 ? `이미지·미디어 데이터를 변환하고 있어요… (0/${totalImages})` : '복원할 데이터를 준비하고 있어요…',
  });

  for (let idx = 0; idx < totalImages; idx++) {
    const [key, item] = imageEntries[idx];
    decodedBlobs[key] = dataUrlToBlobSafe(item.dataUrl, item.mimeType);
    if ((idx + 1) % 3 === 0 || idx + 1 === totalImages) {
      const ratio = (idx + 1) / totalImages;
      onProgress?.({
        percent: Math.round(72 + ratio * 12),
        detail: `이미지·미디어 데이터를 변환하고 있어요… (${idx + 1}/${totalImages})`,
      });
      await new Promise((resolve) => setTimeout(resolve, 0));
    }
  }

  // 2. Capture full rollback snapshot of current live user data.
  onProgress?.({ percent: 86, detail: '복원 실패에 대비해 현재 데이터를 안전하게 보호하고 있어요…' });
  const previousLocalRaw = adapter.readLocalStorageEntries();
  const previousUserLocal: Record<string, string> = {};
  for (const [key, value] of Object.entries(previousLocalRaw)) {
    if (!shouldExcludeLocalStorageKey(key)) {
      previousUserLocal[key] = value;
    }
  }
  const previousAppDataRaw = await adapter.readAppDataEntries();
  const previousUserAppData: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(previousAppDataRaw)) {
    if (!shouldExcludeIdbAppDataKey(key)) {
      previousUserAppData[key] = value;
    }
  }
  const previousImages = await adapter.readImageBlobs();

  let imagesWritten = false;
  let appDataWritten = false;

  await runWithoutBackupDirtyNotification(async () => {
    try {
      onProgress?.({ percent: 90, detail: '이미지 저장소에 미디어 데이터를 반영하고 있어요…' });
      await adapter.replaceImageBlobs(decodedBlobs);
      imagesWritten = true;

      onProgress?.({ percent: 95, detail: '아카이브·캐릭터·일정 데이터를 반영하고 있어요…' });
      await adapter.replaceAppDataEntries(cleanPayload.data.idb.appData);
      appDataWritten = true;

      onProgress?.({ percent: 98, detail: '환경설정 및 폴더 구성을 반영하고 있어요…' });
      adapter.replaceLocalStorageUserEntries(
        cleanPayload.data.localStorage,
        shouldExcludeLocalStorageKey
      );
      clearCrossPlatformMemoryCache();
      onProgress?.({ percent: 100, detail: '백업 데이터 반영이 완료되었어요.' });
    } catch (restoreErr) {
      // Roll back every mutated store to preserve existing data.
      try {
        adapter.replaceLocalStorageUserEntries(previousUserLocal, shouldExcludeLocalStorageKey);
      } catch (rbLocalErr) {
        console.error('[LocalBackup] Rollback localStorage failed:', rbLocalErr);
      }
      if (appDataWritten) {
        try {
          await adapter.replaceAppDataEntries(previousUserAppData);
        } catch (rbAppErr) {
          console.error('[LocalBackup] Rollback appData failed:', rbAppErr);
        }
      }
      if (imagesWritten) {
        try {
          await adapter.replaceImageBlobs(previousImages);
        } catch (rbImgErr) {
          console.error('[LocalBackup] Rollback images failed:', rbImgErr);
        }
      }
      clearCrossPlatformMemoryCache();
      throw restoreErr;
    }
  });
}
