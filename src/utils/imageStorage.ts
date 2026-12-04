import {createDatabaseConnection, readDatabaseValue} from './databaseConnection';
import {notifyLocalBackupDataChanged} from './localBackupEvents';
const DB_NAME = 'OmnisImageDB';
const STORE_NAME = 'images';
const DB_VERSION = 3;

export const initImageDB = createDatabaseConnection(DB_NAME, STORE_NAME, DB_VERSION);

interface CachedObjectUrlEntry {
  url: string;
  refs: number;
  lastUsedAt: number;
  evictTimer: ReturnType<typeof setTimeout> | null;
}

const MAX_IDLE_OBJECT_URLS = 36;
const IDLE_OBJECT_URL_TTL_MS = 30_000;
const objectUrlCache = new Map<string, CachedObjectUrlEntry>();
const pendingObjectUrlLoads = new Map<string, Promise<string | null>>();

function revokeEntryIfUnused(id: string, entry: CachedObjectUrlEntry): void {
  if (entry.refs > 0) return;
  if (entry.evictTimer) {
    clearTimeout(entry.evictTimer);
    entry.evictTimer = null;
  }
  objectUrlCache.delete(id);
  try {
    URL.revokeObjectURL(entry.url);
  } catch {
    // ignore revoke errors in non-browser/test environments
  }
}

function trimIdleObjectUrlCache(): void {
  let idleCount = 0;
  for (const entry of objectUrlCache.values()) {
    if (entry.refs === 0) idleCount += 1;
  }
  if (idleCount <= MAX_IDLE_OBJECT_URLS) return;
  const idleEntries = Array.from(objectUrlCache.entries())
    .filter(([, entry]) => entry.refs === 0)
    .sort((a, b) => a[1].lastUsedAt - b[1].lastUsedAt);
  let excess = idleCount - MAX_IDLE_OBJECT_URLS;
  for (const [id, entry] of idleEntries) {
    if (excess <= 0) break;
    revokeEntryIfUnused(id, entry);
    excess -= 1;
  }
}

export const invalidateImageObjectUrl = (id: string): void => {
  const entry = objectUrlCache.get(id);
  if (!entry) return;
  if (entry.evictTimer) {
    clearTimeout(entry.evictTimer);
    entry.evictTimer = null;
  }
  objectUrlCache.delete(id);
  if (entry.refs === 0) {
    try {
      URL.revokeObjectURL(entry.url);
    } catch {
      // ignore
    }
  }
};

export const acquireImageObjectUrl = async (id: string): Promise<string | null> => {
  const cached = objectUrlCache.get(id);
  if (cached) {
    if (cached.evictTimer) {
      clearTimeout(cached.evictTimer);
      cached.evictTimer = null;
    }
    cached.refs += 1;
    cached.lastUsedAt = Date.now();
    return cached.url;
  }

  let pending = pendingObjectUrlLoads.get(id);
  if (!pending) {
    pending = getImage(id)
      .then((blob) => {
        if (!blob || blob.size === 0) return null;
        const url = URL.createObjectURL(blob);
        objectUrlCache.set(id, {
          url,
          refs: 0,
          lastUsedAt: Date.now(),
          evictTimer: null,
        });
        return url;
      })
      .finally(() => {
        pendingObjectUrlLoads.delete(id);
      });
    pendingObjectUrlLoads.set(id, pending);
  }

  const url = await pending;
  if (!url) return null;
  const entry = objectUrlCache.get(id);
  if (entry && entry.url === url) {
    if (entry.evictTimer) {
      clearTimeout(entry.evictTimer);
      entry.evictTimer = null;
    }
    entry.refs += 1;
    entry.lastUsedAt = Date.now();
    return entry.url;
  }
  return url;
};

export const releaseImageObjectUrl = (id: string, url?: string | null): void => {
  const entry = objectUrlCache.get(id);
  if (entry && (!url || entry.url === url)) {
    entry.refs = Math.max(0, entry.refs - 1);
    entry.lastUsedAt = Date.now();
    if (entry.refs === 0) {
      if (entry.evictTimer) clearTimeout(entry.evictTimer);
      entry.evictTimer = setTimeout(() => {
        revokeEntryIfUnused(id, entry);
      }, IDLE_OBJECT_URL_TTL_MS);
      trimIdleObjectUrlCache();
    }
    return;
  }
  if (url && url.startsWith('blob:')) {
    try {
      URL.revokeObjectURL(url);
    } catch {
      // ignore
    }
  }
};

export const saveImage = async (id: string, imageBlob: Blob): Promise<void> => {
  const db = await initImageDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readwrite');
    tx.objectStore(STORE_NAME).put(imageBlob, id);
    tx.oncomplete = () => {
      invalidateImageObjectUrl(id);
      notifyLocalBackupDataChanged(`idb:image:save:${id}`);
      resolve();
    };
    tx.onerror = tx.onabort = () => reject(tx.error || new Error('이미지 저장이 중단됐어요.'));
  });
};

export const getImage = async (id: string): Promise<Blob | null> => {
  const db = await initImageDB();
  return readDatabaseValue<Blob>(db, STORE_NAME, id);
};

export const deleteImage = async (id: string): Promise<void> => {
  const db = await initImageDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readwrite');
    tx.objectStore(STORE_NAME).delete(id);
    tx.oncomplete = () => {
      invalidateImageObjectUrl(id);
      notifyLocalBackupDataChanged(`idb:image:delete:${id}`);
      resolve();
    };
    tx.onerror = tx.onabort = () => reject(tx.error || new Error('이미지 저장이 중단됐어요.'));
  });
};
export const dataUrlToBlob = (dataUrl: string, fallbackMime = 'application/octet-stream'): Blob => {
  const commaIdx = dataUrl.indexOf(',');
  if (commaIdx === -1) {
    throw new Error('올바른 데이터 URL 형식이 아니에요.');
  }
  const header = dataUrl.slice(0, commaIdx);
  const rawBody = dataUrl.slice(commaIdx + 1);
  const body = /\s/.test(rawBody) ? rawBody.replace(/\s+/g, '') : rawBody;
  const mimeMatch = header.match(/^data:([^;]+);base64$/i);
  const mime = mimeMatch?.[1] || header.match(/:(.*?);/)?.[1] || fallbackMime;

  const chunkChars = 3 * 1024 * 1024;
  if (body.length <= chunkChars) {
    const bstr = atob(body);
    let n = bstr.length;
    const u8arr = new Uint8Array(n);
    while (n--) {
      u8arr[n] = bstr.charCodeAt(n);
    }
    return new Blob([u8arr], { type: mime });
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
};

export const persistImageToIdb = async (dataUrl: string, prefix: string): Promise<string> => {
  if (!dataUrl.startsWith('data:image/')) return dataUrl;
  const blob = dataUrlToBlob(dataUrl);
  const imageKey = `${prefix}_${Date.now()}`;
  await saveImage(imageKey, blob);
  return `idb://${imageKey}`;
};

const PROTECTED_SINGLETON_IMAGE_KEYS = new Set(['world_main_image', 'index_hero_image']);
const TEMP_MEDIA_KEY_PATTERN = /^(temp_|tmp_|cache_|preview_)/i;
const ORPHAN_MEDIA_KEY_PATTERN = /^(zone_|char_|img_|media_audio_|audio_)/;

export interface StoredImageMetadata {
  key: string;
  sizeBytes: number;
  mimeType: string;
  isTempKey: boolean;
  isProtectedSingleton: boolean;
  createdAtMs: number | null;
}

export interface ImageStorageStats {
  totalCount: number;
  totalBytes: number;
  tempCacheCount: number;
  tempCacheBytes: number;
  duplicateCount: number;
  duplicateBytes: number;
  orphanCount: number;
  orphanBytes: number;
  reclaimableBytes: number;
}

export interface MediaPruneResult {
  removedCount: number;
  freedBytes: number;
  removedTempCount: number;
  removedDuplicateCount: number;
  removedOrphanCount: number;
  details: string[];
}

function normalizeActiveRefs(activeRefs?: Iterable<string | null | undefined>): Set<string> {
  const referencedKeys = new Set<string>(PROTECTED_SINGLETON_IMAGE_KEYS);
  if (!activeRefs) return referencedKeys;
  for (const ref of activeRefs) {
    if (typeof ref !== 'string') continue;
    const trimmed = ref.trim();
    if (trimmed.startsWith('idb://')) {
      referencedKeys.add(trimmed.slice(6));
    } else if (trimmed) {
      referencedKeys.add(trimmed);
    }
  }
  return referencedKeys;
}

function inferKeyTimestampMs(key: string): number | null {
  const match = key.match(/_(\d{13})(?:_|$)/);
  if (!match) return null;
  const parsed = Number(match[1]);
  if (!Number.isFinite(parsed) || parsed < 1_500_000_000_000 || parsed > 4_000_000_000_000) {
    return null;
  }
  return parsed;
}

async function readBlobBytes(blob: Blob): Promise<Uint8Array | null> {
  try {
    if (typeof blob.arrayBuffer === 'function') {
      const buf = await blob.arrayBuffer();
      return new Uint8Array(buf);
    }
    if (typeof Response !== 'undefined') {
      const buf = await new Response(blob).arrayBuffer();
      return new Uint8Array(buf);
    }
  } catch {
    return null;
  }
  return null;
}

async function computeBlobFingerprint(blob: Blob): Promise<string | null> {
  const bytes = await readBlobBytes(blob);
  if (!bytes) return null;
  if (typeof globalThis.crypto?.subtle?.digest === 'function') {
    try {
      const digestInput = new Uint8Array(bytes).buffer;
      const digest = await globalThis.crypto.subtle.digest('SHA-256', digestInput);
      const hashArray = Array.from(new Uint8Array(digest));
      return `${bytes.byteLength}:${blob.type || ''}:${hashArray.map((b) => b.toString(16).padStart(2, '0')).join('')}`;
    } catch {
      // Fallback below when subtle crypto is unavailable (e.g. insecure origin)
    }
  }
  let hex = '';
  for (let i = 0; i < bytes.length; i++) {
    hex += bytes[i].toString(16).padStart(2, '0');
  }
  return `${bytes.byteLength}:${blob.type || ''}:${hex}`;
}

interface StoredBlobEntry {
  key: string;
  blob: Blob;
  sizeBytes: number;
  mimeType: string;
  isTempKey: boolean;
  isProtectedSingleton: boolean;
  createdAtMs: number | null;
}

async function readAllStoredImageEntries(): Promise<StoredBlobEntry[]> {
  const db = await initImageDB();
  return new Promise<StoredBlobEntry[]>((resolve, reject) => {
    const entries: StoredBlobEntry[] = [];
    const tx = db.transaction(STORE_NAME, 'readonly');
    const req = tx.objectStore(STORE_NAME).openCursor();
    req.onsuccess = () => {
      const cursor = req.result;
      if (!cursor) return;
      const key = String(cursor.key);
      const value = cursor.value;
      if (value instanceof Blob || (value && typeof (value as Blob).size === 'number')) {
        const blob = value as Blob;
        entries.push({
          key,
          blob,
          sizeBytes: Number(blob.size) || 0,
          mimeType: typeof blob.type === 'string' ? blob.type : '',
          isTempKey: TEMP_MEDIA_KEY_PATTERN.test(key),
          isProtectedSingleton: PROTECTED_SINGLETON_IMAGE_KEYS.has(key),
          createdAtMs: inferKeyTimestampMs(key),
        });
      }
      cursor.continue();
    };
    tx.oncomplete = () => resolve(entries);
    tx.onerror = tx.onabort = () => reject(tx.error || req.error);
  });
}

async function planMediaCleanup(
  entries: StoredBlobEntry[],
  referencedKeys: Set<string>,
  options?: { tempMaxAgeMs?: number; nowMs?: number }
): Promise<{
  deleteTemp: StoredBlobEntry[];
  deleteOrphan: StoredBlobEntry[];
  deleteDuplicate: StoredBlobEntry[];
}> {
  const nowMs = options?.nowMs ?? Date.now();
  const tempMaxAgeMs = options?.tempMaxAgeMs ?? 60 * 60 * 1000;
  const markedForDelete = new Set<string>();
  const deleteTemp: StoredBlobEntry[] = [];
  const deleteOrphan: StoredBlobEntry[] = [];
  const deleteDuplicate: StoredBlobEntry[] = [];

  for (const entry of entries) {
    if (entry.isProtectedSingleton || referencedKeys.has(entry.key)) continue;
    if (entry.isTempKey) {
      const isOldEnough = entry.createdAtMs === null || nowMs - entry.createdAtMs >= tempMaxAgeMs;
      if (isOldEnough) {
        markedForDelete.add(entry.key);
        deleteTemp.push(entry);
      }
      continue;
    }
    if (ORPHAN_MEDIA_KEY_PATTERN.test(entry.key)) {
      markedForDelete.add(entry.key);
      deleteOrphan.push(entry);
    }
  }

  // Group remaining non-empty blobs by (size, mimeType) first to avoid reading bytes unnecessarily
  const remaining = entries.filter((entry) => !markedForDelete.has(entry.key) && entry.sizeBytes > 0);
  const sizeGroups = new Map<string, StoredBlobEntry[]>();
  for (const entry of remaining) {
    const groupKey = `${entry.sizeBytes}::${entry.mimeType}`;
    const list = sizeGroups.get(groupKey);
    if (list) list.push(entry);
    else sizeGroups.set(groupKey, [entry]);
  }

  for (const group of sizeGroups.values()) {
    if (group.length < 2) continue;
    const byFingerprint = new Map<string, StoredBlobEntry[]>();
    for (const entry of group) {
      const fp = await computeBlobFingerprint(entry.blob);
      if (!fp) continue;
      const list = byFingerprint.get(fp);
      if (list) list.push(entry);
      else byFingerprint.set(fp, [entry]);
    }

    for (const dupGroup of byFingerprint.values()) {
      if (dupGroup.length < 2) continue;
      // Preserve at least one canonical copy: prefer referenced / singleton keys, then non-temp, then oldest/first
      const sorted = [...dupGroup].sort((a, b) => {
        const aProtected = a.isProtectedSingleton || referencedKeys.has(a.key) ? 0 : 1;
        const bProtected = b.isProtectedSingleton || referencedKeys.has(b.key) ? 0 : 1;
        if (aProtected !== bProtected) return aProtected - bProtected;
        const aTemp = a.isTempKey ? 1 : 0;
        const bTemp = b.isTempKey ? 1 : 0;
        if (aTemp !== bTemp) return aTemp - bTemp;
        return a.key.localeCompare(b.key);
      });

      // Keep index 0 (and keep all actively referenced or singleton copies), prune unreferenced duplicates
      for (let i = 1; i < sorted.length; i++) {
        const candidate = sorted[i];
        if (candidate.isProtectedSingleton || referencedKeys.has(candidate.key)) continue;
        if (!markedForDelete.has(candidate.key)) {
          markedForDelete.add(candidate.key);
          deleteDuplicate.push(candidate);
        }
      }
    }
  }

  return { deleteTemp, deleteOrphan, deleteDuplicate };
}

export const listStoredImageMetadata = async (): Promise<StoredImageMetadata[]> => {
  try {
    const entries = await readAllStoredImageEntries();
    return entries.map(({ blob: _blob, ...meta }) => meta);
  } catch (err) {
    console.warn('[ImageStorage] Failed to list image metadata:', err);
    return [];
  }
};

export const inspectImageStorageStats = async (
  activeRefs?: Iterable<string | null | undefined>,
  options?: { tempMaxAgeMs?: number }
): Promise<ImageStorageStats> => {
  try {
    const entries = await readAllStoredImageEntries();
    const totalBytes = entries.reduce((sum, e) => sum + e.sizeBytes, 0);
    const referencedKeys = normalizeActiveRefs(activeRefs);
    const { deleteTemp, deleteOrphan, deleteDuplicate } = await planMediaCleanup(entries, referencedKeys, options);
    const tempCacheBytes = deleteTemp.reduce((sum, e) => sum + e.sizeBytes, 0);
    const orphanBytes = deleteOrphan.reduce((sum, e) => sum + e.sizeBytes, 0);
    const duplicateBytes = deleteDuplicate.reduce((sum, e) => sum + e.sizeBytes, 0);

    return {
      totalCount: entries.length,
      totalBytes,
      tempCacheCount: deleteTemp.length,
      tempCacheBytes,
      duplicateCount: deleteDuplicate.length,
      duplicateBytes,
      orphanCount: deleteOrphan.length,
      orphanBytes,
      reclaimableBytes: tempCacheBytes + orphanBytes + duplicateBytes,
    };
  } catch (err) {
    console.warn('[ImageStorage] Failed to inspect image stats:', err);
    return {
      totalCount: 0,
      totalBytes: 0,
      tempCacheCount: 0,
      tempCacheBytes: 0,
      duplicateCount: 0,
      duplicateBytes: 0,
      orphanCount: 0,
      orphanBytes: 0,
      reclaimableBytes: 0,
    };
  }
};

/**
 * Safely deletes old unreferenced temp blobs, unreferenced orphaned media blobs,
 * and unreferenced byte-identical duplicate media caches from `OmnisImageDB`.
 */
export const pruneMediaCacheAndDuplicates = async (
  activeRefs: Iterable<string | null | undefined>,
  options?: { tempMaxAgeMs?: number; nowMs?: number }
): Promise<MediaPruneResult> => {
  try {
    const entries = await readAllStoredImageEntries();
    const referencedKeys = normalizeActiveRefs(activeRefs);
    const { deleteTemp, deleteOrphan, deleteDuplicate } = await planMediaCleanup(entries, referencedKeys, options);
    const targets = [...deleteTemp, ...deleteOrphan, ...deleteDuplicate];
    if (targets.length === 0) {
      return {
        removedCount: 0,
        freedBytes: 0,
        removedTempCount: 0,
        removedDuplicateCount: 0,
        removedOrphanCount: 0,
        details: [],
      };
    }

    const db = await initImageDB();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      const store = tx.objectStore(STORE_NAME);
      for (const target of targets) {
        store.delete(target.key);
      }
      tx.oncomplete = () => {
        for (const target of targets) {
          invalidateImageObjectUrl(target.key);
        }
        resolve();
      };
      tx.onerror = tx.onabort = () => reject(tx.error);
    });

    const freedBytes = targets.reduce((sum, item) => sum + item.sizeBytes, 0);
    const details: string[] = [];
    if (deleteTemp.length > 0) {
      const tempBytes = deleteTemp.reduce((s, e) => s + e.sizeBytes, 0);
      details.push(`오래된 임시 미디어 파일 ${deleteTemp.length}개 정리 (${(tempBytes / (1024 * 1024)).toFixed(2)} MB)`);
    }
    if (deleteDuplicate.length > 0) {
      const dupBytes = deleteDuplicate.reduce((s, e) => s + e.sizeBytes, 0);
      details.push(`중복 미디어 캐시 ${deleteDuplicate.length}개 정리 (${(dupBytes / (1024 * 1024)).toFixed(2)} MB)`);
    }
    if (deleteOrphan.length > 0) {
      const orphBytes = deleteOrphan.reduce((s, e) => s + e.sizeBytes, 0);
      details.push(`미참조 고아 미디어 캐시 ${deleteOrphan.length}개 정리 (${(orphBytes / (1024 * 1024)).toFixed(2)} MB)`);
    }

    return {
      removedCount: targets.length,
      freedBytes,
      removedTempCount: deleteTemp.length,
      removedDuplicateCount: deleteDuplicate.length,
      removedOrphanCount: deleteOrphan.length,
      details,
    };
  } catch (err) {
    console.warn('[ImageStorage] Media cache cleanup skipped:', err);
    return {
      removedCount: 0,
      freedBytes: 0,
      removedTempCount: 0,
      removedDuplicateCount: 0,
      removedOrphanCount: 0,
      details: [],
    };
  }
};

/**
 * Safely deletes unreferenced orphaned blobs (`zone_*`, `char_*`, `img_*`, `media_audio_*`)
 * from `OmnisImageDB` while strictly preserving all actively referenced keys and singleton keys.
 */
export const pruneOrphanedImages = async (activeRefs: Iterable<string | null | undefined>): Promise<number> => {
  const result = await pruneMediaCacheAndDuplicates(activeRefs);
  return result.removedCount;
};

