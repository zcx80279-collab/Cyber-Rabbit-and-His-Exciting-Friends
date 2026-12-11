import { getCurrentAppVersion } from './appUpdater';
import {
  clearCrossPlatformMemoryCache,
  detectAppPlatform,
  hasIndexedDb,
  hasLocalStorage,
} from './crossPlatformStorage';
import { runWithoutBackupDirtyNotification } from './localBackupEvents';
import { collectAllActiveMediaRefs } from './storageCleaner';
import {
  isValidDataUrl,
  LOCAL_BACKUP_FORMAT,
  LOCAL_BACKUP_SCHEMA_VERSION,
  shouldExcludeIdbAppDataKey,
  shouldExcludeLocalStorageKey,
  summarizeLocalBackup,
  validateLocalBackupJson,
  type LocalBackupPayload,
  type LocalBackupSummary,
  type SerializedIdbBlob,
} from './localBackupSchema';
import {
  blobToDataUrlSafe,
  createBrowserStorageAdapter,
  dataUrlToBlobSafe,
  restoreLocalBackupPayload,
  type LocalBackupStorageAdapter,
  type RestoreApplyProgressInfo,
} from './localBackupStorage';

export const CYBER_DIARY_BACKUP_FORMAT = 'CyberDiaryBackup' as const;
export const CYBER_DIARY_BACKUP_VERSION = 1 as const;
export const RECOVERY_BACKUP_FOLDER_SEGMENTS = ['사이버 토끼 OS백업', '사이버 토끼 OS 백업'] as const;
export const RECOVERY_BACKUP_FOLDER_PATH = '사이버 토끼 OS백업 > 사이버 토끼 OS 백업' as const;
export const CYBER_DIARY_DRIVE_FOLDER_NAME = RECOVERY_BACKUP_FOLDER_PATH;

export type CyberDiaryDevicePlatform = 'android' | 'windows' | 'web';

export interface SerializedIdbStoreValue {
  __cyberDiaryBlob?: true;
  mimeType: string;
  dataUrl: string;
}

export interface CyberDiaryBackupPayload {
  backupFormat: typeof CYBER_DIARY_BACKUP_FORMAT;
  backupVersion: typeof CYBER_DIARY_BACKUP_VERSION;
  appVersion: string;
  createdAt: string;
  devicePlatform: CyberDiaryDevicePlatform;
  data: {
    indexedDB: {
      OmnisLoreDB?: {
        appData: Record<string, unknown>;
      };
      OmnisImageDB?: {
        images: Record<string, SerializedIdbBlob>;
      };
      appData?: Record<string, unknown>;
      images?: Record<string, SerializedIdbBlob>;
      extraDatabases?: Record<string, Record<string, Record<string, unknown>>>;
    };
    localStorage: Record<string, string>;
  };
}

export interface CyberDiaryBackupValidationSuccess {
  ok: true;
  payload: CyberDiaryBackupPayload;
  normalizedLocalPayload: LocalBackupPayload;
  summary: LocalBackupSummary & {
    devicePlatform: CyberDiaryDevicePlatform;
    extraDatabaseCount: number;
  };
}

export type CyberDiaryBackupValidationResult =
  | CyberDiaryBackupValidationSuccess
  | { ok: false; error: string };

const EXCLUDED_INDEXED_DB_NAMES = new Set<string>([
  'OmnisLoreDB',
  'OmnisImageDB',
  'CyberRabbitConvenienceHandleDB',
  'CyberRabbitLocalBackupHandleDB',
  'CyberRabbitSecureAuthDB',
  'CyberRabbitSharedStorage',
  'firebaseLocalStorageDb',
  'firebase-installations-database',
  'firebase-heartbeat-database',
  'omnis_aitalk_db',
  'magic-rabbit-desktop-smoke',
]);

const EXCLUDED_DRIVE_LOCAL_KEYS = new Set<string>([
  'cyberdiary_google_drive_backup_meta_v1',
]);

function isExcludedDatabaseName(name: string): boolean {
  if (!name || typeof name !== 'string') return true;
  if (EXCLUDED_INDEXED_DB_NAMES.has(name)) return true;
  if (/^(firebase|google|gapi|gis|workbox)/i.test(name)) return true;
  return false;
}

export function detectCyberDiaryDevicePlatform(): CyberDiaryDevicePlatform {
  const runtime = detectAppPlatform();
  if (runtime === 'android') return 'android';
  if (runtime === 'desktop') return 'windows';
  if (typeof navigator !== 'undefined' && /Windows/i.test(navigator.userAgent || '')) {
    if ((window as any)?.cyberRabbitDesktop) return 'windows';
  }
  return 'web';
}

/**
 * Formats backup filename according to rule:
 * `CyberDiary_Backup_YYYY-MM-DD_HH-mm-ss.json`
 */
export function formatCyberDiaryDriveFileName(date: Date = new Date()): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  const yyyy = date.getFullYear();
  const mm = pad(date.getMonth() + 1);
  const dd = pad(date.getDate());
  const hh = pad(date.getHours());
  const min = pad(date.getMinutes());
  const ss = pad(date.getSeconds());
  return `CyberDiary_Backup_${yyyy}-${mm}-${dd}_${hh}-${min}-${ss}.json`;
}

/**
 * Formats completion display time according to rule:
 * `YYYY.MM.DD HH:mm`
 */
export function formatBackupCompletionTime(isoOrDate: string | Date | null | undefined): string {
  if (!isoOrDate) return '기록 없음';
  const date = typeof isoOrDate === 'string' ? new Date(isoOrDate) : isoOrDate;
  if (Number.isNaN(date.getTime())) return String(isoOrDate);
  const pad = (n: number) => String(n).padStart(2, '0');
  const yyyy = date.getFullYear();
  const mm = pad(date.getMonth() + 1);
  const dd = pad(date.getDate());
  const hh = pad(date.getHours());
  const min = pad(date.getMinutes());
  return `${yyyy}.${mm}.${dd} ${hh}:${min}`;
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

async function serializeArbitraryIdbValue(value: unknown): Promise<unknown> {
  if (typeof Blob !== 'undefined' && value instanceof Blob) {
    const dataUrl = await blobToDataUrlSafe(value);
    const wrapped: SerializedIdbStoreValue = {
      __cyberDiaryBlob: true,
      mimeType: value.type || 'application/octet-stream',
      dataUrl,
    };
    return wrapped;
  }
  if (Array.isArray(value)) {
    return Promise.all(value.map((item) => serializeArbitraryIdbValue(item)));
  }
  if (isPlainObject(value)) {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value)) {
      if (shouldExcludeIdbAppDataKey(k)) continue;
      out[k] = await serializeArbitraryIdbValue(v);
    }
    return out;
  }
  return value;
}

function deserializeArbitraryIdbValue(value: unknown): unknown {
  if (isPlainObject(value) && value.__cyberDiaryBlob === true && typeof value.dataUrl === 'string') {
    const mimeType = typeof value.mimeType === 'string' ? value.mimeType : 'application/octet-stream';
    return dataUrlToBlobSafe(value.dataUrl, mimeType);
  }
  if (Array.isArray(value)) {
    return value.map((item) => deserializeArbitraryIdbValue(item));
  }
  if (isPlainObject(value)) {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value)) {
      out[k] = deserializeArbitraryIdbValue(v);
    }
    return out;
  }
  return value;
}

async function collectExtraIndexedDatabases(): Promise<
  Record<string, Record<string, Record<string, unknown>>>
> {
  const extra: Record<string, Record<string, Record<string, unknown>>> = {};
  if (!hasIndexedDb() || typeof indexedDB.databases !== 'function') {
    return extra;
  }

  try {
    const dbInfos = await indexedDB.databases();
    for (const info of dbInfos) {
      const dbName = info?.name;
      if (!dbName || isExcludedDatabaseName(dbName)) continue;

      try {
        const db = await new Promise<IDBDatabase>((resolve, reject) => {
          const req = indexedDB.open(dbName);
          req.onsuccess = () => resolve(req.result);
          req.onerror = () => reject(req.error);
        });

        try {
          const storeNames = Array.from(db.objectStoreNames);
          if (storeNames.length === 0) continue;

          const dbRecord: Record<string, Record<string, unknown>> = {};
          for (const storeName of storeNames) {
            const rawStoreEntries = await new Promise<Record<string, unknown>>((resolve, reject) => {
              const entries: Record<string, unknown> = {};
              const tx = db.transaction(storeName, 'readonly');
              const store = tx.objectStore(storeName);
              const cursorReq = store.openCursor();
              cursorReq.onsuccess = () => {
                const cursor = cursorReq.result;
                if (!cursor) return;
                const key = String(cursor.key);
                if (!shouldExcludeIdbAppDataKey(key)) {
                  entries[key] = cursor.value;
                }
                cursor.continue();
              };
              tx.oncomplete = () => resolve(entries);
              tx.onerror = tx.onabort = () => reject(tx.error || cursorReq.error);
            });

            const serializedEntries: Record<string, unknown> = {};
            for (const [entryKey, entryVal] of Object.entries(rawStoreEntries)) {
              serializedEntries[entryKey] = await serializeArbitraryIdbValue(entryVal);
            }
            if (Object.keys(serializedEntries).length > 0) {
              dbRecord[storeName] = serializedEntries;
            }
          }

          if (Object.keys(dbRecord).length > 0) {
            extra[dbName] = dbRecord;
          }
        } finally {
          db.close();
        }
      } catch (err) {
        console.warn(`[CyberDiaryBackup] Skipping extra IndexedDB "${dbName}":`, err);
      }
    }
  } catch {
    // indexedDB.databases() may not be available in all environments
  }

  return extra;
}

async function restoreExtraIndexedDatabases(
  extraDatabases?: Record<string, Record<string, Record<string, unknown>>>
): Promise<void> {
  if (!extraDatabases || !hasIndexedDb()) return;

  for (const [dbName, stores] of Object.entries(extraDatabases)) {
    if (isExcludedDatabaseName(dbName) || !isPlainObject(stores)) continue;
    const storeNames = Object.keys(stores);
    if (storeNames.length === 0) continue;

    try {
      const db = await new Promise<IDBDatabase>((resolve, reject) => {
        const req = indexedDB.open(dbName);
        req.onupgradeneeded = () => {
          const upgradeDb = req.result;
          for (const sName of storeNames) {
            if (!upgradeDb.objectStoreNames.contains(sName)) {
              upgradeDb.createObjectStore(sName);
            }
          }
        };
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => reject(req.error);
      });

      try {
        for (const [storeName, entries] of Object.entries(stores)) {
          if (!db.objectStoreNames.contains(storeName) || !isPlainObject(entries)) continue;
          await new Promise<void>((resolve, reject) => {
            const tx = db.transaction(storeName, 'readwrite');
            const store = tx.objectStore(storeName);
            for (const [key, val] of Object.entries(entries)) {
              if (shouldExcludeIdbAppDataKey(key)) continue;
              const hydrated = deserializeArbitraryIdbValue(val);
              try {
                if (store.keyPath !== null) {
                  store.put(hydrated);
                } else {
                  store.put(hydrated, key);
                }
              } catch {
                // Ignore individual keyPath mismatch
              }
            }
            tx.oncomplete = () => resolve();
            tx.onerror = tx.onabort = () => reject(tx.error);
          });
        }
      } finally {
        db.close();
      }
    } catch (err) {
      console.warn(`[CyberDiaryBackup] Failed to restore extra IndexedDB "${dbName}":`, err);
    }
  }
}

/**
 * Collects all IndexedDB and localStorage user data into the cross-platform
 * CyberDiaryBackup v1 structure while strictly excluding all authentication tokens,
 * OAuth credentials, API keys, and temporary caches.
 */
export async function collectCyberDiaryBackupPayload(options?: {
  appVersion?: string;
  devicePlatform?: CyberDiaryDevicePlatform;
  adapter?: LocalBackupStorageAdapter;
}): Promise<CyberDiaryBackupPayload> {
  const adapter = options?.adapter ?? createBrowserStorageAdapter();
  const rawLocal = adapter.readLocalStorageEntries();
  const filteredLocal: Record<string, string> = {};
  for (const [key, value] of Object.entries(rawLocal)) {
    if (
      typeof value === 'string' &&
      !shouldExcludeLocalStorageKey(key) &&
      !EXCLUDED_DRIVE_LOCAL_KEYS.has(key)
    ) {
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
      console.warn(`[CyberDiaryBackup] Failed to serialize image "${key}":`, err);
    }
  }

  const extraDatabases = await collectExtraIndexedDatabases();
  const createdAt = new Date().toISOString();
  const appVersion = options?.appVersion ?? getCurrentAppVersion();
  const devicePlatform = options?.devicePlatform ?? detectCyberDiaryDevicePlatform();

  return {
    backupFormat: CYBER_DIARY_BACKUP_FORMAT,
    backupVersion: CYBER_DIARY_BACKUP_VERSION,
    appVersion,
    createdAt,
    devicePlatform,
    data: {
      indexedDB: {
        OmnisLoreDB: {
          appData: filteredAppData,
        },
        OmnisImageDB: {
          images: serializedImages,
        },
        ...(Object.keys(extraDatabases).length > 0 ? { extraDatabases } : {}),
      },
      localStorage: filteredLocal,
    },
  };
}

/**
 * Validates both the cross-platform `CyberDiaryBackup` JSON format AND the existing
 * `cyberrabbit-os-local-backup` format so backups created on Windows, Android, or Web
 * can be seamlessly restored across all platforms.
 */
export function validateCyberDiaryBackupJson(
  rawText: string,
  knownByteLength?: number
): CyberDiaryBackupValidationResult {
  if (typeof rawText !== 'string' || !rawText.trim()) {
    return { ok: false, error: '백업 파일이 비어 있어요.' };
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(rawText);
  } catch {
    return {
      ok: false,
      error: '올바른 JSON 형식이 아니에요. 백업 파일이 손상되었는지 확인해 주세요.',
    };
  }

  if (!isPlainObject(parsed)) {
    return { ok: false, error: '백업 파일 최상위 구조가 올바르지 않아요.' };
  }

  // Also support legacy local backup format seamlessly
  if (parsed.format === LOCAL_BACKUP_FORMAT) {
    const legacyResult = validateLocalBackupJson(rawText, knownByteLength);
    if (!legacyResult.ok) return legacyResult;
    const lp = legacyResult.payload;
    const upgraded: CyberDiaryBackupPayload = {
      backupFormat: CYBER_DIARY_BACKUP_FORMAT,
      backupVersion: CYBER_DIARY_BACKUP_VERSION,
      appVersion: lp.appVersion,
      createdAt: lp.exportedAt,
      devicePlatform: detectCyberDiaryDevicePlatform(),
      data: {
        indexedDB: {
          OmnisLoreDB: { appData: lp.data.idb.appData },
          OmnisImageDB: { images: lp.data.idb.images },
          appData: lp.data.idb.appData,
          images: lp.data.idb.images,
        },
        localStorage: lp.data.localStorage,
      },
    };
    return {
      ok: true,
      payload: upgraded,
      normalizedLocalPayload: lp,
      summary: {
        ...legacyResult.summary,
        devicePlatform: upgraded.devicePlatform,
        extraDatabaseCount: 0,
      },
    };
  }

  if (parsed.backupFormat !== CYBER_DIARY_BACKUP_FORMAT) {
    return {
      ok: false,
      error: '유효한 CyberDiary 백업 파일이 아니에요. (backupFormat 불일치)',
    };
  }

  if (parsed.backupVersion !== CYBER_DIARY_BACKUP_VERSION) {
    return {
      ok: false,
      error: `지원하지 않는 백업 버전이에요. (backupVersion: ${String(parsed.backupVersion ?? '알 수 없음')})`,
    };
  }

  const createdAt =
    typeof parsed.createdAt === 'string' && !Number.isNaN(Date.parse(parsed.createdAt))
      ? parsed.createdAt
      : new Date().toISOString();

  const appVersion =
    typeof parsed.appVersion === 'string' && parsed.appVersion.trim()
      ? parsed.appVersion.trim()
      : '1.0.1';

  const rawPlatform = parsed.devicePlatform;
  const devicePlatform: CyberDiaryDevicePlatform =
    rawPlatform === 'android' || rawPlatform === 'windows' || rawPlatform === 'web'
      ? rawPlatform
      : 'web';

  if (!isPlainObject(parsed.data)) {
    return { ok: false, error: '백업 파일에 data 영역이 없어요.' };
  }

  const rawLocal = parsed.data.localStorage;
  if (!isPlainObject(rawLocal)) {
    return { ok: false, error: '백업 파일의 localStorage 영역 형식이 올바르지 않아요.' };
  }

  const cleanLocal: Record<string, string> = {};
  for (const [k, v] of Object.entries(rawLocal)) {
    if (typeof k !== 'string') continue;
    if (shouldExcludeLocalStorageKey(k) || EXCLUDED_DRIVE_LOCAL_KEYS.has(k)) continue;
    cleanLocal[k] = typeof v === 'string' ? v : JSON.stringify(v);
  }

  const rawIdb = parsed.data.indexedDB;
  if (!isPlainObject(rawIdb)) {
    return { ok: false, error: '백업 파일의 indexedDB 영역이 없어요.' };
  }

  const loreDbObj = isPlainObject(rawIdb.OmnisLoreDB) ? rawIdb.OmnisLoreDB : null;
  const rawAppData = isPlainObject(loreDbObj?.appData)
    ? loreDbObj!.appData
    : isPlainObject(rawIdb.appData)
    ? rawIdb.appData
    : {};

  const cleanAppData: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(rawAppData)) {
    if (!shouldExcludeIdbAppDataKey(k)) {
      cleanAppData[k] = v;
    }
  }

  const imageDbObj = isPlainObject(rawIdb.OmnisImageDB) ? rawIdb.OmnisImageDB : null;
  const rawImages = isPlainObject(imageDbObj?.images)
    ? imageDbObj!.images
    : isPlainObject(rawIdb.images)
    ? rawIdb.images
    : {};

  const cleanImages: Record<string, SerializedIdbBlob> = {};
  for (const [imgKey, imgVal] of Object.entries(rawImages)) {
    if (!imgKey || !isPlainObject(imgVal)) continue;
    if (!isValidDataUrl(imgVal.dataUrl)) {
      return {
        ok: false,
        error: `백업 파일의 이미지/미디어 항목("${imgKey}") 데이터가 손상되었어요.`,
      };
    }
    cleanImages[imgKey] = {
      mimeType:
        typeof imgVal.mimeType === 'string' && imgVal.mimeType.trim()
          ? imgVal.mimeType.trim()
          : 'application/octet-stream',
      dataUrl: imgVal.dataUrl,
    };
  }

  const extraDatabases = isPlainObject(rawIdb.extraDatabases)
    ? (rawIdb.extraDatabases as Record<string, Record<string, Record<string, unknown>>>)
    : undefined;

  const extraDatabaseCount = extraDatabases ? Object.keys(extraDatabases).length : 0;

  const hasAnyData =
    Object.keys(cleanLocal).length > 0 ||
    Object.keys(cleanAppData).length > 0 ||
    Object.keys(cleanImages).length > 0 ||
    extraDatabaseCount > 0;

  if (!hasAnyData) {
    return {
      ok: false,
      error: '복원할 수 있는 유효한 다이어리/OS 데이터가 백업 파일에 들어 있지 않아요.',
    };
  }

  const normalizedLocalPayload: LocalBackupPayload = {
    format: LOCAL_BACKUP_FORMAT,
    version: LOCAL_BACKUP_SCHEMA_VERSION,
    appVersion,
    exportedAt: createdAt,
    data: {
      localStorage: cleanLocal,
      idb: {
        appData: cleanAppData,
        images: cleanImages,
      },
    },
  };

  const estimatedBytes =
    typeof knownByteLength === 'number' && Number.isFinite(knownByteLength) && knownByteLength >= 0
      ? knownByteLength
      : typeof Blob !== 'undefined'
      ? new Blob([rawText]).size
      : rawText.length;

  const baseSummary = summarizeLocalBackup(normalizedLocalPayload, estimatedBytes);

  const sanitizedCyberPayload: CyberDiaryBackupPayload = {
    backupFormat: CYBER_DIARY_BACKUP_FORMAT,
    backupVersion: CYBER_DIARY_BACKUP_VERSION,
    appVersion,
    createdAt,
    devicePlatform,
    data: {
      indexedDB: {
        OmnisLoreDB: { appData: cleanAppData },
        OmnisImageDB: { images: cleanImages },
        appData: cleanAppData,
        images: cleanImages,
        ...(extraDatabases ? { extraDatabases } : {}),
      },
      localStorage: cleanLocal,
    },
  };

  return {
    ok: true,
    payload: sanitizedCyberPayload,
    normalizedLocalPayload,
    summary: {
      ...baseSummary,
      devicePlatform,
      extraDatabaseCount,
    },
  };
}

/**
 * Atomically restores a validated CyberDiaryBackupPayload into IndexedDB and localStorage
 * with rollback protection on failure, preserving excluded auth/settings keys.
 */
export async function restoreCyberDiaryBackup(
  validated: CyberDiaryBackupValidationSuccess,
  options?: {
    adapter?: LocalBackupStorageAdapter;
    onProgress?: (info: RestoreApplyProgressInfo) => void;
    preserveLocalKeys?: string[];
  }
): Promise<void> {
  const preserveSet = new Set<string>(options?.preserveLocalKeys || []);
  const savedPreservedValues = new Map<string, string | null>();

  if (hasLocalStorage()) {
    for (const key of preserveSet) {
      try {
        savedPreservedValues.set(key, localStorage.getItem(key));
      } catch {}
    }
  }

  await restoreLocalBackupPayload(validated.normalizedLocalPayload, {
    adapter: options?.adapter,
    onProgress: options?.onProgress,
  });

  if (validated.payload.data.indexedDB.extraDatabases) {
    await runWithoutBackupDirtyNotification(async () => {
      await restoreExtraIndexedDatabases(validated.payload.data.indexedDB.extraDatabases);
    });
  }

  if (hasLocalStorage() && savedPreservedValues.size > 0) {
    await runWithoutBackupDirtyNotification(async () => {
      for (const [key, val] of savedPreservedValues.entries()) {
        try {
          if (val !== null) {
            localStorage.setItem(key, val);
          }
        } catch {}
      }
    });
  }

  clearCrossPlatformMemoryCache();
}
