import { loadAppState } from './idbStorage';
import { pruneMediaCacheAndDuplicates } from './imageStorage';

/** Storage cleanup is restricted to disposable app caches and activity logs. */
export interface StorageCategoryStats {
  category: 'core' | 'logs' | 'uiState' | 'mediaCache' | 'corrupted';
  label: string; count: number; sizeBytes: number; sizeFormatted: string; canClean: boolean;
}
export interface StorageUsageReport {
  totalBytes: number; totalFormatted: string; totalKb: number; quotaBytes: number;
  usagePercentage: number; itemCount: number; categories: StorageCategoryStats[];
  cleanupCandidatesCount: number; estimatedCleanupBytes: number;
}
export interface CleanupResult {
  freedBytes: number;
  freedFormatted: string;
  freedMb: number;
  freedMbFormatted: string;
  removedKeysCount: number;
  details: string[];
  timestamp: number;
  automatic?: boolean;
}
export interface DeepCleanOptions {
  cleanLogs: boolean;
  cleanCorrupted: boolean;
  cleanOrphanedPositions: boolean;
  cleanTempMediaCache: boolean;
}

const QUOTA = 5 * 1024 * 1024;
const KNOWN_POSITIONS = new Set([
  'icon_archive_position',
  'icon_gallery_position',
  'icon_settings_position',
  'icon_media_position',
  'icon_link_position',
  'icon_unclassified_position',
]);
const disposable = (key: string) => /^(temp_media_|temp_preview_|cache_img_|tmp_)/.test(key);
// Other apps and the current draggable desktop icons are never considered orphaned.
const orphaned = (key: string) => /^icon_[\w-]+_position$/.test(key) && !KNOWN_POSITIONS.has(key);
const bytes = (key: string, value: string) => (key.length + value.length) * 2;
const AUTO_CLEAN_SETTING_KEY = 'omnis_autoclean_enabled';

let pendingMemoryCleanupResult: CleanupResult | null = null;

function retentionDays(): number {
  try {
    const value = Number(localStorage.getItem('omnis_log_retention_days') || 7);
    return Number.isFinite(value) && value > 0 ? Math.min(365, value) : 7;
  } catch {
    return 7;
  }
}

function keptActivity(value: string): string {
  const list = JSON.parse(value);
  if (!Array.isArray(list)) return '[]';
  const cutoff = Date.now() - retentionDays() * 86400000;
  return JSON.stringify(
    list
      .filter((item) => item && typeof item.text === 'string' && Number.isFinite(item.time) && item.time > cutoff)
      .slice(0, 20)
  );
}

function invalid(value: string): boolean {
  if (!value.trim() || value === 'null' || value === 'undefined') return true;
  if (/^[\[{]/.test(value)) {
    try {
      JSON.parse(value);
    } catch {
      return true;
    }
  }
  return false;
}

function parseEntryTimestampMs(raw: unknown): number | null {
  if (typeof raw === 'number' && Number.isFinite(raw) && raw > 1_000_000_000_000) return raw;
  if (typeof raw === 'string' && raw.trim()) {
    const asNum = Number(raw);
    if (Number.isFinite(asNum) && asNum > 1_000_000_000_000) return asNum;
    const parsed = Date.parse(raw);
    if (Number.isFinite(parsed)) return parsed;
  }
  return null;
}

function isExpiredTempPayload(value: string, nowMs: number, maxAgeMs: number): boolean {
  if (!value.trim().startsWith('{')) return false;
  try {
    const parsed = JSON.parse(value) as Record<string, unknown>;
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return false;
    const expiresAt = parseEntryTimestampMs(parsed.expiresAt);
    if (expiresAt !== null && expiresAt <= nowMs) return true;
    const createdOrUpdated =
      parseEntryTimestampMs(parsed.updatedAt) ??
      parseEntryTimestampMs(parsed.cachedAt) ??
      parseEntryTimestampMs(parsed.createdAt) ??
      parseEntryTimestampMs(parsed.timestamp) ??
      parseEntryTimestampMs(parsed.time);
    if (createdOrUpdated !== null && nowMs - createdOrUpdated >= maxAgeMs) return true;
  } catch {
    return false;
  }
  return false;
}

export function formatBytes(value: number): string {
  if (!Number.isFinite(value) || value <= 0) return '0 B';
  if (value < 1024) return `${value} B`;
  if (value < 1024 * 1024) return `${(value / 1024).toFixed(1)} KB`;
  return `${(value / 1024 / 1024).toFixed(2)} MB`;
}

export function formatMegabytes(bytesValue: number): string {
  if (!Number.isFinite(bytesValue) || bytesValue <= 0) return '0.00 MB';
  const mb = bytesValue / (1024 * 1024);
  if (mb >= 0.01) return `${mb.toFixed(2)} MB`;
  return `${Math.max(0.001, mb).toFixed(3)} MB`;
}

export function isAutoMemoryOptimizationEnabled(): boolean {
  try {
    return localStorage.getItem(AUTO_CLEAN_SETTING_KEY) !== 'false';
  } catch {
    return true;
  }
}

export function setAutoMemoryOptimizationEnabled(enabled: boolean): void {
  try {
    localStorage.setItem(AUTO_CLEAN_SETTING_KEY, enabled ? 'true' : 'false');
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new Event('omnis-autoclean-changed'));
    }
  } catch {}
}

export function consumePendingMemoryCleanupResult(): CleanupResult | null {
  const pending = pendingMemoryCleanupResult;
  pendingMemoryCleanupResult = null;
  return pending;
}

export function getStorageUsageReport(): StorageUsageReport {
  const totals: Record<StorageCategoryStats['category'], { count: number; size: number }> = {
    core: { count: 0, size: 0 },
    logs: { count: 0, size: 0 },
    uiState: { count: 0, size: 0 },
    mediaCache: { count: 0, size: 0 },
    corrupted: { count: 0, size: 0 },
  };
  let totalBytes = 0;
  let itemCount = 0;
  let cleanupCandidatesCount = 0;
  let estimatedCleanupBytes = 0;
  const nowMs = Date.now();
  const maxTempAgeMs = retentionDays() * 86400000;
  const seenTempPayloads = new Set<string>();

  try {
    for (let i = 0; i < localStorage.length; i++) {
      const key = localStorage.key(i);
      if (!key) continue;
      const value = localStorage.getItem(key) || '';
      const size = bytes(key, value);
      totalBytes += size;
      itemCount++;
      let category: StorageCategoryStats['category'] = 'core';
      let candidate = 0;
      if (key === 'desktop_activity') {
        category = 'logs';
        try {
          candidate = Math.max(0, value.length - keptActivity(value).length) * 2;
        } catch {
          candidate = size;
        }
      } else if (orphaned(key)) {
        category = 'uiState';
        candidate = size;
      } else if (key.endsWith('_position') || key.startsWith('omnis_window_') || key.startsWith('active_window_')) {
        category = 'uiState';
      } else if (disposable(key)) {
        if (invalid(value)) {
          category = 'corrupted';
          candidate = size;
        } else {
          category = 'mediaCache';
          const normalizedPayload = value.trim();
          const isDup = normalizedPayload.length > 0 && seenTempPayloads.has(normalizedPayload);
          if (normalizedPayload.length > 0) seenTempPayloads.add(normalizedPayload);
          if (isDup || isExpiredTempPayload(value, nowMs, maxTempAgeMs)) {
            candidate = size;
          }
        }
      }
      // Never parse or mark manuscripts, character records, AI drafts, or saved media for deletion.
      totals[category].count++;
      totals[category].size += size;
      if (candidate > 0) {
        cleanupCandidatesCount++;
        estimatedCleanupBytes += candidate;
      }
    }
  } catch (error) {
    console.warn('Storage usage could not be read:', error);
  }

  const labels = {
    core: '핵심 데이터 · 원고 · 저장된 미디어 (보호)',
    logs: '데스크톱 작업 로그',
    uiState: '아이콘 위치 · 창 상태',
    mediaCache: '삭제 가능한 임시 미디어 캐시',
    corrupted: '무효한 임시 캐시',
  };
  const categories = (Object.keys(totals) as StorageCategoryStats['category'][]).map((category) => ({
    category,
    label: labels[category],
    count: totals[category].count,
    sizeBytes: totals[category].size,
    sizeFormatted: formatBytes(totals[category].size),
    canClean: category !== 'core',
  }));
  return {
    totalBytes,
    totalFormatted: formatBytes(totalBytes),
    totalKb: Math.round(totalBytes / 1024),
    quotaBytes: QUOTA,
    usagePercentage: Math.min(100, Math.round((totalBytes / QUOTA) * 100)),
    itemCount,
    categories,
    cleanupCandidatesCount,
    estimatedCleanupBytes,
  };
}

function cleanupLocalStorage(
  options: DeepCleanOptions,
  automatic: boolean,
  trimLogs: boolean,
  dispatchEvent: boolean
): CleanupResult {
  let freedBytes = 0;
  let removedKeysCount = 0;
  const details: string[] = [];
  const nowMs = Date.now();
  const maxTempAgeMs = retentionDays() * 86400000;
  const seenTempPayloads = new Set<string>();

  try {
    const keys = Array.from({ length: localStorage.length }, (_, i) => localStorage.key(i)).filter(
      (v): v is string => !!v
    );
    for (const key of keys) {
      const value = localStorage.getItem(key);
      if (value === null) continue;
      let remove = options.cleanOrphanedPositions && orphaned(key);
      let reason = remove ? `고아 아이콘 위치 정리: ${key}` : '';

      if (disposable(key)) {
        const isCorrupted = options.cleanCorrupted && invalid(value);
        const isExpired = isExpiredTempPayload(value, nowMs, maxTempAgeMs);
        const normalizedPayload = value.trim();
        const isDuplicateTemp = !isCorrupted && normalizedPayload.length > 0 && seenTempPayloads.has(normalizedPayload);
        if (!isCorrupted && normalizedPayload.length > 0) {
          seenTempPayloads.add(normalizedPayload);
        }

        if (options.cleanTempMediaCache || isCorrupted || isExpired || isDuplicateTemp) {
          remove = true;
          reason = isDuplicateTemp
            ? `중복 임시 캐시 삭제: ${key}`
            : isExpired
            ? `만료된 임시 파일 삭제: ${key}`
            : `임시 캐시 삭제: ${key}`;
        }
      }

      if (key === 'desktop_activity' && options.cleanLogs) {
        if (trimLogs) {
          let next = '[]';
          try {
            next = keptActivity(value);
          } catch {}
          if (next !== value) {
            localStorage.setItem(key, next);
            freedBytes += Math.max(0, value.length - next.length) * 2;
            details.push('오래된 작업 로그 정리');
          }
        } else {
          remove = true;
          reason = '작업 로그 전체 정리';
        }
      }

      if (remove) {
        localStorage.removeItem(key);
        freedBytes += bytes(key, value);
        removedKeysCount++;
        details.push(reason || `임시 캐시 삭제: ${key}`);
      }
    }
  } catch (error) {
    console.warn('Storage cleanup could not finish:', error);
  }

  const freedMb = Number((freedBytes / (1024 * 1024)).toFixed(4));
  const result: CleanupResult = {
    freedBytes,
    freedFormatted: formatBytes(freedBytes),
    freedMb,
    freedMbFormatted: formatMegabytes(freedBytes),
    removedKeysCount,
    details,
    timestamp: Date.now(),
    automatic,
  };
  if (dispatchEvent && typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('omnis-memory-cleaned', { detail: result }));
    if (options.cleanLogs) window.dispatchEvent(new Event('desktop_activity'));
  } else if (options.cleanLogs && typeof window !== 'undefined') {
    window.dispatchEvent(new Event('desktop_activity'));
  }
  return result;
}

export function runAutoStorageCleanup(automatic = false): CleanupResult {
  const result = cleanupLocalStorage(
    { cleanLogs: true, cleanCorrupted: true, cleanOrphanedPositions: true, cleanTempMediaCache: false },
    automatic,
    true,
    true
  );
  if (automatic && (result.freedBytes > 0 || result.removedKeysCount > 0)) {
    pendingMemoryCleanupResult = result;
  }
  return result;
}

export function runDeepStorageCleanup(options: DeepCleanOptions): CleanupResult {
  return cleanupLocalStorage(options, false, false, true);
}

function collectMediaRefsFromUnknown(value: unknown, refs: Set<string>, depth = 0): void {
  if (depth > 8 || value == null) return;
  if (typeof value === 'string') {
    const trimmed = value.trim();
    if (
      trimmed.startsWith('idb://') ||
      /^(zone_|char_|img_|media_audio_|audio_|world_main_image|index_hero_image)/.test(trimmed)
    ) {
      refs.add(trimmed);
    }
    return;
  }
  if (Array.isArray(value)) {
    for (const item of value) {
      collectMediaRefsFromUnknown(item, refs, depth + 1);
    }
    return;
  }
  if (typeof value === 'object') {
    for (const val of Object.values(value as Record<string, unknown>)) {
      collectMediaRefsFromUnknown(val, refs, depth + 1);
    }
  }
}

export async function collectAllActiveMediaRefs(
  seedRefs?: Iterable<string | null | undefined>
): Promise<Set<string>> {
  const refs = new Set<string>(['world_main_image', 'index_hero_image']);
  if (seedRefs) {
    for (const item of seedRefs) {
      if (typeof item === 'string' && item.trim()) {
        refs.add(item.trim());
      }
    }
  }

  try {
    if (typeof indexedDB !== 'undefined') {
      const appState = await loadAppState().catch(() => null);
      if (appState) {
        collectMediaRefsFromUnknown(appState.zoneImages, refs);
        collectMediaRefsFromUnknown(appState.loreImage, refs);
        collectMediaRefsFromUnknown(appState.bannerImage, refs);
        collectMediaRefsFromUnknown(appState.tracks, refs);
        collectMediaRefsFromUnknown(appState.mediaSlides, refs);
        collectMediaRefsFromUnknown(appState.mediaDashboard, refs);
        collectMediaRefsFromUnknown(appState.galleryImages, refs);
        collectMediaRefsFromUnknown(appState.loreEntries, refs);
        collectMediaRefsFromUnknown(appState.diaryEntries, refs);
      }
    }
  } catch {}

  try {
    if (typeof localStorage !== 'undefined') {
      const scanPrefixes = ['omnis_lore_items_', 'omnis_profile_document_'];
      const scanExactKeys = [
        'omnis_characters_list_v2',
        'omnis_unclassified_scraps',
        'omnis_world_setting_records_v1',
        'omnis_multiverse_dimensions_v1',
        'omnis_diary_entries_v1',
        'omnis_zone_images',
        'omnis_media_slides',
        'omnis_custom_tracks',
        'omnis_media_dashboard',
        'omnis_lore_data',
        'cyberrabbit_stream_deck_ui_v1',
        'cyberrabbit_stream_deck_icon_themes_v1',
      ];
      for (let i = 0; i < localStorage.length; i++) {
        const key = localStorage.key(i);
        if (!key) continue;
        if (!scanExactKeys.includes(key) && !scanPrefixes.some((p) => key.startsWith(p))) continue;
        const raw = localStorage.getItem(key);
        if (!raw) continue;
        try {
          collectMediaRefsFromUnknown(JSON.parse(raw), refs);
        } catch {
          collectMediaRefsFromUnknown(raw, refs);
        }
      }
    }
  } catch {}

  return refs;
}

export async function runAutoMemoryOptimization(options?: {
  automatic?: boolean;
  activeRefs?: Iterable<string | null | undefined>;
  includeTempMediaCache?: boolean;
  tempMaxAgeMs?: number;
}): Promise<CleanupResult> {
  const automatic = options?.automatic ?? true;
  const localRes = cleanupLocalStorage(
    {
      cleanLogs: true,
      cleanCorrupted: true,
      cleanOrphanedPositions: true,
      cleanTempMediaCache: Boolean(options?.includeTempMediaCache),
    },
    automatic,
    true,
    false
  );

  const refs = await collectAllActiveMediaRefs(options?.activeRefs);
  const tempMaxAgeMs =
    options?.tempMaxAgeMs ??
    (automatic ? 60 * 60 * 1000 : 15 * 60 * 1000);
  const mediaRes = await pruneMediaCacheAndDuplicates(refs, { tempMaxAgeMs });

  const freedBytes = localRes.freedBytes + mediaRes.freedBytes;
  const removedKeysCount = localRes.removedKeysCount + mediaRes.removedCount;
  const details = [...localRes.details, ...mediaRes.details];
  if (!automatic && details.length === 0) {
    details.push('검사 완료: 정리 가능한 오래된 임시 파일이나 중복 미디어 캐시가 없습니다.');
  }

  const freedMb = Number((freedBytes / (1024 * 1024)).toFixed(4));
  const combined: CleanupResult = {
    freedBytes,
    freedFormatted: formatBytes(freedBytes),
    freedMb,
    freedMbFormatted: formatMegabytes(freedBytes),
    removedKeysCount,
    details,
    timestamp: Date.now(),
    automatic,
  };

  const shouldNotify = !automatic || freedBytes > 0 || removedKeysCount > 0;
  if (shouldNotify) {
    if (automatic) {
      pendingMemoryCleanupResult = combined;
    }
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('omnis-memory-cleaned', { detail: combined }));
    }
  }

  return combined;
}

export function initAutoMemoryManager(): void {
  try {
    if (isAutoMemoryOptimizationEnabled() && getStorageUsageReport().cleanupCandidatesCount > 0) {
      runAutoStorageCleanup(true);
    }
  } catch {}
}

