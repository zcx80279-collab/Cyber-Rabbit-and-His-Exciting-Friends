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
  freedBytes: number; freedFormatted: string; removedKeysCount: number;
  details: string[]; timestamp: number; automatic?: boolean;
}
export interface DeepCleanOptions {cleanLogs: boolean; cleanCorrupted: boolean; cleanOrphanedPositions: boolean; cleanTempMediaCache: boolean;}
const QUOTA = 5 * 1024 * 1024;
const KNOWN_POSITIONS = new Set(['icon_archive_position', 'icon_gallery_position', 'icon_settings_position', 'icon_media_position', 'icon_link_position', 'icon_unclassified_position']);
const disposable = (key: string) => /^(temp_media_|temp_preview_|cache_img_)/.test(key);
// Other apps and the current draggable desktop icons are never considered orphaned.
const orphaned = (key: string) => /^icon_[\w-]+_position$/.test(key) && !KNOWN_POSITIONS.has(key);
const bytes = (key: string, value: string) => (key.length + value.length) * 2;
function retentionDays() {
  const value = Number(localStorage.getItem('omnis_log_retention_days') || 7);
  return Number.isFinite(value) && value > 0 ? Math.min(365, value) : 7;
}
function keptActivity(value: string): string {
  const list = JSON.parse(value);
  if (!Array.isArray(list)) return '[]';
  const cutoff = Date.now() - retentionDays() * 86400000;
  return JSON.stringify(list.filter(item => item && typeof item.text === 'string' && Number.isFinite(item.time) && item.time > cutoff).slice(0, 20));
}
function invalid(value: string) {
  if (!value.trim() || value === 'null' || value === 'undefined') return true;
  if (/^[\[{]/.test(value)) {try {JSON.parse(value);} catch {return true;}}
  return false;
}
export function formatBytes(value: number): string {
  if (!Number.isFinite(value) || value <= 0) return '0 B';
  if (value < 1024) return `${value} B`;
  if (value < 1024 * 1024) return `${(value / 1024).toFixed(1)} KB`;
  return `${(value / 1024 / 1024).toFixed(2)} MB`;
}
export function getStorageUsageReport(): StorageUsageReport {
  const totals: Record<StorageCategoryStats['category'], {count: number; size: number}> = {core: {count: 0, size: 0}, logs: {count: 0, size: 0}, uiState: {count: 0, size: 0}, mediaCache: {count: 0, size: 0}, corrupted: {count: 0, size: 0}};
  let totalBytes = 0, itemCount = 0, cleanupCandidatesCount = 0, estimatedCleanupBytes = 0;
  try {
    for (let i = 0; i < localStorage.length; i++) {
      const key = localStorage.key(i); if (!key) continue;
      const value = localStorage.getItem(key) || '', size = bytes(key, value);
      totalBytes += size; itemCount++;
      let category: StorageCategoryStats['category'] = 'core', candidate = 0;
      if (key === 'desktop_activity') {
        category = 'logs';
        try {candidate = Math.max(0, value.length - keptActivity(value).length) * 2;} catch {candidate = size;}
      } else if (orphaned(key)) {category = 'uiState'; candidate = size;}
      else if (key.endsWith('_position') || key.startsWith('omnis_window_') || key.startsWith('active_window_')) category = 'uiState';
      else if (disposable(key)) {category = invalid(value) ? 'corrupted' : 'mediaCache'; candidate = category === 'corrupted' ? size : 0;}
      // Never parse or mark manuscripts, character records, AI drafts, or saved media for deletion.
      totals[category].count++; totals[category].size += size;
      if (candidate > 0) {cleanupCandidatesCount++; estimatedCleanupBytes += candidate;}
    }
  } catch (error) {console.warn('Storage usage could not be read:', error);}
  const labels = {core: '핵심 데이터 · 원고 · 저장된 미디어 (보호)', logs: '데스크톱 작업 로그', uiState: '아이콘 위치 · 창 상태', mediaCache: '삭제 가능한 임시 미디어 캐시', corrupted: '무효한 임시 캐시'};
  const categories = (Object.keys(totals) as StorageCategoryStats['category'][]).map(category => ({category, label: labels[category], count: totals[category].count, sizeBytes: totals[category].size, sizeFormatted: formatBytes(totals[category].size), canClean: category !== 'core'}));
  return {totalBytes, totalFormatted: formatBytes(totalBytes), totalKb: Math.round(totalBytes / 1024), quotaBytes: QUOTA, usagePercentage: Math.min(100, Math.round(totalBytes / QUOTA * 100)), itemCount, categories, cleanupCandidatesCount, estimatedCleanupBytes};
}
function cleanup(options: DeepCleanOptions, automatic: boolean, trimLogs: boolean): CleanupResult {
  let freedBytes = 0, removedKeysCount = 0;
  const details: string[] = [];
  try {
    const keys = Array.from({length: localStorage.length}, (_, i) => localStorage.key(i)).filter((v): v is string => !!v);
    for (const key of keys) {
      const value = localStorage.getItem(key); if (value === null) continue;
      let remove = options.cleanOrphanedPositions && orphaned(key);
      if (disposable(key) && (options.cleanTempMediaCache || options.cleanCorrupted && invalid(value))) remove = true;
      if (key === 'desktop_activity' && options.cleanLogs) {
        if (trimLogs) {
          let next = '[]'; try {next = keptActivity(value);} catch {}
          if (next !== value) {
            localStorage.setItem(key, next); freedBytes += Math.max(0, value.length - next.length) * 2;
            details.push('오래된 작업 로그 정리');
          }
        } else remove = true;
      }
      if (remove) {
        localStorage.removeItem(key); freedBytes += bytes(key, value); removedKeysCount++;
        details.push(`임시 캐시 삭제: ${key}`);
      }
    }
  } catch (error) {console.warn('Storage cleanup could not finish:', error);}
  const result = {freedBytes, freedFormatted: formatBytes(freedBytes), removedKeysCount, details, timestamp: Date.now(), automatic};
  window.dispatchEvent(new CustomEvent('omnis-memory-cleaned', {detail: result}));
  if (options.cleanLogs) window.dispatchEvent(new Event('desktop_activity'));
  return result;
}
export function runAutoStorageCleanup(automatic = false): CleanupResult {
  return cleanup({cleanLogs: true, cleanCorrupted: true, cleanOrphanedPositions: true, cleanTempMediaCache: false}, automatic, true);
}
export function runDeepStorageCleanup(options: DeepCleanOptions): CleanupResult {
  return cleanup(options, false, false);
}
export function initAutoMemoryManager(): void {
  try {if (localStorage.getItem('omnis_autoclean_enabled') !== 'false' && getStorageUsageReport().cleanupCandidatesCount > 0) runAutoStorageCleanup(true);} catch {}
}
