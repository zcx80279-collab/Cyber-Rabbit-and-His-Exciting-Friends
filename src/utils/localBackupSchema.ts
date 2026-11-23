import { isRetiredStorageKey, withoutRetiredFeatures } from './retiredFeatures';
import { LEGACY_STORAGE_KEYS, LEGACY_STORAGE_PREFIXES } from './storageSanitizer';

export const LOCAL_BACKUP_FORMAT = 'cyberrabbit-os-local-backup' as const;
export const LOCAL_BACKUP_SCHEMA_VERSION = 1 as const;

export interface SerializedIdbBlob {
  mimeType: string;
  dataUrl: string;
}

export interface LocalBackupPayload {
  format: typeof LOCAL_BACKUP_FORMAT;
  version: typeof LOCAL_BACKUP_SCHEMA_VERSION;
  appVersion: string;
  exportedAt: string;
  data: {
    localStorage: Record<string, string>;
    idb: {
      appData: Record<string, unknown>;
      images: Record<string, SerializedIdbBlob>;
    };
  };
}

export interface LocalBackupSummary {
  exportedAt: string;
  appVersion: string;
  localStorageKeyCount: number;
  loreEntryCount: number;
  folderCount: number;
  bookmarkCount: number;
  characterCount: number;
  diaryEntryCount: number;
  galleryImageCount: number;
  idbMediaCount: number;
  estimatedBytes: number;
}

export type LocalBackupValidationResult =
  | { ok: true; payload: LocalBackupPayload; summary: LocalBackupSummary }
  | { ok: false; error: string };

const EXPLICIT_EXCLUDED_LOCAL_KEYS = new Set<string>([
  'cyberrabbit_runtime_gemini_key',
  'desktop_activity',
  'magic-rabbit-desktop-smoke',
  'omnis_archive_initial_view',
]);

const SENSITIVE_KEY_PATTERN =
  /(^|[_.-])(token|oauth|auth|secret|credential|credentials|api[_-]?key|apikey|password|passwd|session[_-]?id|refresh[_-]?token|access[_-]?token|id[_-]?token|bearer)($|[_.-])/i;

const TEMP_CACHE_KEY_PATTERN =
  /^(temp_|tmp_|cache_|preview_cache_|firebase:|google_|gapi_|gis_)|(_cache|_tmp|_temp)$/i;

/**
 * Returns true if a localStorage key must be excluded from backups
 * (authentication tokens, API keys, temporary caches, retired modules, legacy backup keys).
 */
export function shouldExcludeLocalStorageKey(key: string): boolean {
  if (!key || typeof key !== 'string') return true;
  if (EXPLICIT_EXCLUDED_LOCAL_KEYS.has(key)) return true;
  if (LEGACY_STORAGE_KEYS.has(key)) return true;
  if (isRetiredStorageKey(key)) return true;
  for (const prefix of LEGACY_STORAGE_PREFIXES) {
    if (key.startsWith(prefix)) return true;
  }
  if (SENSITIVE_KEY_PATTERN.test(key)) return true;
  if (TEMP_CACHE_KEY_PATTERN.test(key)) return true;
  return false;
}

/**
 * Returns true if an IndexedDB appData key must be excluded from backups.
 */
export function shouldExcludeIdbAppDataKey(key: string): boolean {
  if (!key || typeof key !== 'string') return true;
  if (isRetiredStorageKey(key)) return true;
  if (SENSITIVE_KEY_PATTERN.test(key)) return true;
  if (TEMP_CACHE_KEY_PATTERN.test(key)) return true;
  return false;
}

export function isValidDataUrl(value: unknown): value is string {
  if (typeof value !== 'string') return false;
  return /^data:[a-z0-9!#$&^_.+-]+\/[a-z0-9!#$&^_.+-]+(?:;[a-z0-9=._+-]+)*;base64,[a-z0-9+/=\s]+$/i.test(value);
}

export function formatBackupFileName(date: Date = new Date()): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  const y = date.getFullYear();
  const m = pad(date.getMonth() + 1);
  const d = pad(date.getDate());
  const hh = pad(date.getHours());
  const mm = pad(date.getMinutes());
  const ss = pad(date.getSeconds());
  return `cyberrabbit-os-backup-${y}${m}${d}-${hh}${mm}${ss}.json`;
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

export function sanitizeLocalBackupPayload(payload: LocalBackupPayload): LocalBackupPayload {
  const cleanLocal: Record<string, string> = {};
  for (const [key, val] of Object.entries(payload.data.localStorage || {})) {
    if (typeof val !== 'string') continue;
    if (shouldExcludeLocalStorageKey(key)) continue;
    cleanLocal[key] = val;
  }

  const cleanAppData: Record<string, unknown> = {};
  for (const [key, val] of Object.entries(payload.data.idb?.appData || {})) {
    if (shouldExcludeIdbAppDataKey(key)) continue;
    if (key === 'app_state' && isPlainObject(val)) {
      cleanAppData[key] = withoutRetiredFeatures(val);
    } else {
      cleanAppData[key] = val;
    }
  }

  const cleanImages: Record<string, SerializedIdbBlob> = {};
  for (const [key, val] of Object.entries(payload.data.idb?.images || {})) {
    if (!key || !isPlainObject(val)) continue;
    if (!isValidDataUrl(val.dataUrl)) continue;
    cleanImages[key] = {
      mimeType: typeof val.mimeType === 'string' && val.mimeType.trim() ? val.mimeType.trim() : 'application/octet-stream',
      dataUrl: val.dataUrl,
    };
  }

  return {
    format: LOCAL_BACKUP_FORMAT,
    version: LOCAL_BACKUP_SCHEMA_VERSION,
    appVersion: typeof payload.appVersion === 'string' && payload.appVersion.trim() ? payload.appVersion.trim() : '1.0.1',
    exportedAt: payload.exportedAt,
    data: {
      localStorage: cleanLocal,
      idb: {
        appData: cleanAppData,
        images: cleanImages,
      },
    },
  };
}

export function summarizeLocalBackup(payload: LocalBackupPayload, estimatedBytes = 0): LocalBackupSummary {
  const appState = isPlainObject(payload.data.idb.appData.app_state)
    ? (payload.data.idb.appData.app_state as Record<string, unknown>)
    : null;

  const loreEntries = Array.isArray(appState?.loreEntries) ? appState.loreEntries.length : 0;
  const folders = Array.isArray(appState?.folders) ? appState.folders.length : 0;
  const bookmarks = Array.isArray(appState?.bookmarks) ? appState.bookmarks.length : 0;
  const galleryImages = Array.isArray(appState?.galleryImages) ? appState.galleryImages.length : 0;

  let characters = 0;
  if (Array.isArray(payload.data.idb.appData.character_records)) {
    characters = payload.data.idb.appData.character_records.length;
  } else if (typeof payload.data.localStorage.omnis_characters_list_v2 === 'string') {
    try {
      const parsed = JSON.parse(payload.data.localStorage.omnis_characters_list_v2);
      if (Array.isArray(parsed)) characters = parsed.length;
    } catch {}
  }

  let diaryEntries = 0;
  if (Array.isArray(payload.data.idb.appData.diary_entries_v1)) {
    diaryEntries = payload.data.idb.appData.diary_entries_v1.length;
  } else if (Array.isArray(appState?.diaryEntries)) {
    diaryEntries = appState.diaryEntries.length;
  } else if (typeof payload.data.localStorage.omnis_diary_entries_v1 === 'string') {
    try {
      const parsed = JSON.parse(payload.data.localStorage.omnis_diary_entries_v1);
      if (Array.isArray(parsed)) diaryEntries = parsed.length;
    } catch {}
  }

  return {
    exportedAt: payload.exportedAt,
    appVersion: payload.appVersion,
    localStorageKeyCount: Object.keys(payload.data.localStorage).length,
    loreEntryCount: loreEntries,
    folderCount: folders,
    bookmarkCount: bookmarks,
    characterCount: characters,
    diaryEntryCount: diaryEntries,
    galleryImageCount: galleryImages,
    idbMediaCount: Object.keys(payload.data.idb.images).length,
    estimatedBytes,
  };
}

export function validateLocalBackupJson(rawText: string): LocalBackupValidationResult {
  if (typeof rawText !== 'string' || !rawText.trim()) {
    return { ok: false, error: '백업 파일이 비어 있어요.' };
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(rawText);
  } catch {
    return { ok: false, error: '올바른 JSON 형식이 아니에요. 파일이 손상되었는지 확인해 주세요.' };
  }

  if (!isPlainObject(parsed)) {
    return { ok: false, error: '백업 파일 최상위 구조가 올바르지 않아요.' };
  }

  if (parsed.format !== LOCAL_BACKUP_FORMAT) {
    return { ok: false, error: 'CyberRabbit OS 로컬 백업 파일이 아니에요.' };
  }

  if (parsed.version !== LOCAL_BACKUP_SCHEMA_VERSION) {
    return {
      ok: false,
      error: `지원하지 않는 백업 형식 버전이에요. (파일 버전: ${String(parsed.version ?? '알 수 없음')})`,
    };
  }

  if (typeof parsed.exportedAt !== 'string' || Number.isNaN(Date.parse(parsed.exportedAt))) {
    return { ok: false, error: '백업 생성 시각(exportedAt) 정보가 올바르지 않아요.' };
  }

  if (!isPlainObject(parsed.data)) {
    return { ok: false, error: '백업 파일에 data 영역이 없어요.' };
  }

  const rawLocal = parsed.data.localStorage;
  if (!isPlainObject(rawLocal)) {
    return { ok: false, error: '백업 파일의 localStorage 영역 형식이 올바르지 않아요.' };
  }
  for (const [k, v] of Object.entries(rawLocal)) {
    if (typeof k !== 'string' || typeof v !== 'string') {
      return { ok: false, error: `백업 파일의 localStorage 항목("${k}") 형식이 손상되었어요.` };
    }
  }

  const rawIdb = parsed.data.idb;
  if (!isPlainObject(rawIdb)) {
    return { ok: false, error: '백업 파일의 IndexedDB 영역이 없어요.' };
  }

  if (!isPlainObject(rawIdb.appData)) {
    return { ok: false, error: '백업 파일의 앱 데이터(appData) 형식이 올바르지 않아요.' };
  }

  if (!isPlainObject(rawIdb.images)) {
    return { ok: false, error: '백업 파일의 이미지 저장소(images) 형식이 올바르지 않아요.' };
  }

  for (const [imgKey, imgVal] of Object.entries(rawIdb.images)) {
    if (!isPlainObject(imgVal) || !isValidDataUrl(imgVal.dataUrl)) {
      return {
        ok: false,
        error: `백업 파일의 미디어 항목("${imgKey}") 데이터가 손상되었어요.`,
      };
    }
  }

  const sanitized = sanitizeLocalBackupPayload(parsed as unknown as LocalBackupPayload);
  const hasAnyData =
    Object.keys(sanitized.data.localStorage).length > 0 ||
    Object.keys(sanitized.data.idb.appData).length > 0 ||
    Object.keys(sanitized.data.idb.images).length > 0;

  if (!hasAnyData) {
    return { ok: false, error: '복원할 수 있는 유효한 OS 사용자 데이터가 백업 파일에 들어 있지 않아요.' };
  }

  const estimatedBytes = new TextEncoder().encode(rawText).byteLength;
  const summary = summarizeLocalBackup(sanitized, estimatedBytes);
  return { ok: true, payload: sanitized, summary };
}
