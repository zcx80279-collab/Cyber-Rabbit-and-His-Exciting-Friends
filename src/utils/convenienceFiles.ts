import { Capacitor, registerPlugin } from '@capacitor/core';
import {
  hasIndexedDb,
  readIdbAppData,
  safeReadLocalJson,
  safeReadLocalString,
  safeWriteLocalJson,
  safeWriteLocalString,
  writeIdbAppData,
} from './crossPlatformStorage';

export const CONVENIENCE_FOLDERS_KEY = 'omnis_convenience_folders';
export const CONVENIENCE_FILES_KEY = 'omnis_convenience_files';
export const CONVENIENCE_ACTIVE_LOCATION_KEY = 'omnis_convenience_active_location';
export const CONVENIENCE_DROP_TARGET_KEY = 'omnis_convenience_drop_target';

export const CONVENIENCE_FOLDERS_IDB_KEY = 'convenience_folders';
export const CONVENIENCE_FILES_IDB_KEY = 'convenience_files';
export const CONVENIENCE_DROP_TARGET_IDB_KEY = 'convenience_drop_target';
export const CONVENIENCE_DROP_HANDLE_KEY = 'convenience_drop_target_handle';
export const LEGACY_DROP_DIR_IDB_KEY = 'desktop_drop_directory';
export const DEFAULT_VAULT_LOCATION_ID = 'vault-default';

const HANDLE_DB_NAME = 'CyberRabbitConvenienceHandleDB';
const HANDLE_DB_VERSION = 1;
const HANDLE_STORE = 'handles';
const BLOB_STORE = 'blobs';

const DRIVE_API_BASE = 'https://www.googleapis.com/drive/v3';
const DRIVE_UPLOAD_BASE = 'https://www.googleapis.com/upload/drive/v3';
const DRIVE_FOLDER_MIME = 'application/vnd.google-apps.folder';

export type ConvenienceLocationKind = 'device' | 'drive' | 'vault';

export interface ConvenienceLocation {
  id: string;
  kind: ConvenienceLocationKind;
  name: string;
  driveFolderId?: string;
  handleKey?: string;
  treeUri?: string;
  desktopPath?: string;
  createdAt: string;
}

export type ConvenienceDropTargetKind = 'device' | 'os-folder' | 'drive' | 'vault';

export interface ConvenienceDropTarget {
  kind: ConvenienceDropTargetKind;
  id: string;
  name: string;
  handleKey?: string;
  treeUri?: string;
  desktopPath?: string;
  driveFolderId?: string;
  updatedAt: string;
}

export interface ConvenienceRegisteredFile {
  id: string;
  locationId: string;
  folderPath: string;
  name: string;
  kind: 'file' | 'folder';
  mimeType: string;
  size: number;
  modifiedAt: string;
  storageKind: 'handle' | 'idb' | 'drive';
  storageRef?: string;
  desktopPath?: string;
  webViewLink?: string;
}

export interface ConvenienceBrowserItem {
  id: string;
  name: string;
  kind: 'file' | 'folder';
  mimeType: string;
  size: number;
  modifiedAt: string;
  source: ConvenienceLocationKind;
  refId: string;
  webViewLink?: string;
  desktopPath?: string;
  deviceHandle?: FileSystemHandle;
  androidTreeUri?: string;
  androidDocId?: string;
  vaultRecord?: ConvenienceRegisteredFile;
}

export class ConvenienceDriveError extends Error {
  readonly status: number;
  constructor(message: string, status = 500) {
    super(message);
    this.name = 'ConvenienceDriveError';
    this.status = status;
  }
}

export const DEFAULT_VAULT_LOCATION: ConvenienceLocation = {
  id: DEFAULT_VAULT_LOCATION_ID,
  kind: 'vault',
  name: '등록 파일 보관함',
  createdAt: '2026-01-01T00:00:00.000Z',
};

function emitConvenienceUpdated(detail?: unknown): void {
  if (typeof window !== 'undefined' && typeof CustomEvent !== 'undefined') {
    window.dispatchEvent(new CustomEvent('omnis-convenience-updated', { detail }));
  }
}

export function extractDriveFolderId(raw: string): string | null {
  const trimmed = String(raw || '').trim();
  if (!trimmed) return null;
  if (trimmed === 'root') return 'root';

  const folderPathMatch = trimmed.match(/\/folders\/([a-zA-Z0-9_-]{8,128})/);
  if (folderPathMatch?.[1]) return folderPathMatch[1];

  try {
    const parsed = new URL(trimmed);
    const idParam = parsed.searchParams.get('id')?.trim();
    if (idParam && /^[a-zA-Z0-9_-]{8,128}$/.test(idParam)) {
      return idParam;
    }
  } catch {
    // Not a URL; check bare ID below
  }

  if (/^[a-zA-Z0-9_-]{8,128}$/.test(trimmed)) {
    return trimmed;
  }
  return null;
}

export function sanitizeFolderPath(raw: string): string {
  return String(raw || '')
    .split('/')
    .map((seg) => seg.trim())
    .filter((seg) => seg && seg !== '.' && seg !== '..')
    .join('/');
}

export function sanitizeConvenienceLocations(raw: unknown): ConvenienceLocation[] {
  const list: ConvenienceLocation[] = [];
  const seen = new Set<string>();

  if (Array.isArray(raw)) {
    for (let i = 0; i < raw.length; i++) {
      const item = raw[i];
      if (!item || typeof item !== 'object') continue;
      const rec = item as Record<string, unknown>;
      const kind = rec.kind;
      if (kind !== 'device' && kind !== 'drive' && kind !== 'vault') continue;
      const id =
        typeof rec.id === 'string' && rec.id.trim()
          ? rec.id.trim()
          : `${kind}-${i}-${Date.now()}`;
      if (seen.has(id)) continue;
      const name =
        typeof rec.name === 'string' && rec.name.trim()
          ? rec.name.trim().slice(0, 120)
          : kind === 'drive'
            ? 'Drive 폴더'
            : kind === 'device'
              ? '기기 폴더'
              : '등록 파일 보관함';

      const driveFolderId =
        kind === 'drive' && typeof rec.driveFolderId === 'string' && rec.driveFolderId.trim()
          ? rec.driveFolderId.trim()
          : undefined;
      if (kind === 'drive' && !driveFolderId) continue;

      const handleKey =
        kind === 'device' && typeof rec.handleKey === 'string' && rec.handleKey.trim()
          ? rec.handleKey.trim()
          : undefined;

      const treeUri =
        kind === 'device' && typeof rec.treeUri === 'string' && rec.treeUri.trim()
          ? rec.treeUri.trim()
          : undefined;

      const desktopPath =
        kind === 'device' && typeof rec.desktopPath === 'string' && rec.desktopPath.trim()
          ? rec.desktopPath.trim()
          : undefined;

      seen.add(id);
      list.push({
        id,
        kind,
        name,
        ...(driveFolderId ? { driveFolderId } : {}),
        ...(handleKey ? { handleKey } : {}),
        ...(treeUri ? { treeUri } : {}),
        ...(desktopPath ? { desktopPath } : {}),
        createdAt:
          typeof rec.createdAt === 'string' && rec.createdAt
            ? rec.createdAt
            : new Date().toISOString(),
      });
    }
  }

  if (!seen.has(DEFAULT_VAULT_LOCATION_ID)) {
    list.push({ ...DEFAULT_VAULT_LOCATION });
  }

  return list;
}

export function sanitizeConvenienceFiles(raw: unknown): ConvenienceRegisteredFile[] {
  if (!Array.isArray(raw)) return [];
  const list: ConvenienceRegisteredFile[] = [];
  const seen = new Set<string>();

  for (let i = 0; i < raw.length; i++) {
    const item = raw[i];
    if (!item || typeof item !== 'object') continue;
    const rec = item as Record<string, unknown>;
    const id =
      typeof rec.id === 'string' && rec.id.trim()
        ? rec.id.trim()
        : `conv-file-${i}-${Date.now()}`;
    if (seen.has(id)) continue;
    const name = typeof rec.name === 'string' ? rec.name.trim().slice(0, 240) : '';
    if (!name) continue;

    const kind = rec.kind === 'folder' ? 'folder' : 'file';
    const locationId =
      typeof rec.locationId === 'string' && rec.locationId.trim()
        ? rec.locationId.trim()
        : DEFAULT_VAULT_LOCATION_ID;
    const storageKind =
      rec.storageKind === 'handle' || rec.storageKind === 'drive' ? rec.storageKind : 'idb';

    seen.add(id);
    list.push({
      id,
      locationId,
      folderPath: sanitizeFolderPath(typeof rec.folderPath === 'string' ? rec.folderPath : ''),
      name,
      kind,
      mimeType:
        typeof rec.mimeType === 'string' && rec.mimeType.trim()
          ? rec.mimeType.trim()
          : kind === 'folder'
            ? DRIVE_FOLDER_MIME
            : 'application/octet-stream',
      size: typeof rec.size === 'number' && Number.isFinite(rec.size) && rec.size >= 0 ? rec.size : 0,
      modifiedAt:
        typeof rec.modifiedAt === 'string' && rec.modifiedAt
          ? rec.modifiedAt
          : new Date().toISOString(),
      storageKind,
      storageRef: typeof rec.storageRef === 'string' && rec.storageRef ? rec.storageRef : undefined,
      desktopPath:
        typeof rec.desktopPath === 'string' && rec.desktopPath.trim()
          ? rec.desktopPath.trim()
          : undefined,
      webViewLink: typeof rec.webViewLink === 'string' && rec.webViewLink ? rec.webViewLink : undefined,
    });
  }

  return list;
}

export function getLocationDropdownLabel(loc: ConvenienceLocation): string {
  if (loc.kind === 'device') return `기기 · ${loc.name}`;
  if (loc.kind === 'drive') return `Drive · ${loc.name}`;
  return `지정 파일 · ${loc.name}`;
}

export function formatShortFileSize(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export function formatFileTypeAndDate(item: {
  kind: 'file' | 'folder';
  name: string;
  mimeType?: string;
  size?: number;
  modifiedAt?: string;
}): string {
  const datePart = (() => {
    if (!item.modifiedAt) return '';
    const d = new Date(item.modifiedAt);
    if (Number.isNaN(d.getTime())) return '';
    const mm = String(d.getMonth() + 1).padStart(2, '0');
    const dd = String(d.getDate()).padStart(2, '0');
    return `${mm}.${dd}`;
  })();

  if (item.kind === 'folder') {
    return datePart ? `폴더 · ${datePart}` : '폴더';
  }

  const extMatch = item.name.match(/\.([a-zA-Z0-9]{1,8})$/);
  const typeLabel = extMatch
    ? extMatch[1].toUpperCase()
    : item.mimeType?.startsWith('image/')
      ? 'IMG'
      : item.mimeType?.startsWith('video/')
        ? 'VID'
        : item.mimeType?.startsWith('audio/')
          ? 'AUD'
          : item.mimeType === 'application/pdf'
            ? 'PDF'
            : 'FILE';

  const sizePart = formatShortFileSize(item.size || 0);
  return [typeLabel, sizePart, datePart].filter(Boolean).join(' · ');
}

export function readConvenienceLocationsSync(): ConvenienceLocation[] {
  return sanitizeConvenienceLocations(safeReadLocalJson<unknown>(CONVENIENCE_FOLDERS_KEY));
}

export async function saveConvenienceLocations(
  locations: ConvenienceLocation[]
): Promise<ConvenienceLocation[]> {
  const sanitized = sanitizeConvenienceLocations(locations);
  safeWriteLocalJson(CONVENIENCE_FOLDERS_KEY, sanitized);
  emitConvenienceUpdated({ locations: sanitized });
  if (hasIndexedDb()) {
    await writeIdbAppData(CONVENIENCE_FOLDERS_IDB_KEY, sanitized);
  }
  return sanitized;
}

export function readConvenienceFilesSync(): ConvenienceRegisteredFile[] {
  return sanitizeConvenienceFiles(safeReadLocalJson<unknown>(CONVENIENCE_FILES_KEY));
}

export async function saveConvenienceFiles(
  files: ConvenienceRegisteredFile[]
): Promise<ConvenienceRegisteredFile[]> {
  const sanitized = sanitizeConvenienceFiles(files);
  safeWriteLocalJson(CONVENIENCE_FILES_KEY, sanitized);
  emitConvenienceUpdated({ files: sanitized });
  if (hasIndexedDb()) {
    await writeIdbAppData(CONVENIENCE_FILES_IDB_KEY, sanitized);
  }
  return sanitized;
}

export function readActiveLocationIdSync(): string {
  return safeReadLocalString(CONVENIENCE_ACTIVE_LOCATION_KEY) || '';
}

export function saveActiveLocationId(locationId: string): void {
  safeWriteLocalString(CONVENIENCE_ACTIVE_LOCATION_KEY, locationId);
}

export function sanitizeConvenienceDropTarget(raw: unknown): ConvenienceDropTarget | null {
  if (!raw || typeof raw !== 'object') return null;
  const rec = raw as Record<string, unknown>;
  const kind = rec.kind;
  if (kind !== 'device' && kind !== 'os-folder' && kind !== 'drive' && kind !== 'vault') {
    return null;
  }
  const id = typeof rec.id === 'string' && rec.id.trim() ? rec.id.trim() : '';
  if (!id) return null;

  const name =
    typeof rec.name === 'string' && rec.name.trim()
      ? rec.name.trim().slice(0, 120)
      : kind === 'device'
        ? '기기 폴더'
        : kind === 'drive'
          ? '내 드라이브'
          : kind === 'os-folder'
            ? 'OS 폴더'
            : '등록 파일 보관함';

  const handleKey =
    kind === 'device' && typeof rec.handleKey === 'string' && rec.handleKey.trim()
      ? rec.handleKey.trim()
      : undefined;
  const treeUri =
    kind === 'device' && typeof rec.treeUri === 'string' && rec.treeUri.trim()
      ? rec.treeUri.trim()
      : undefined;
  const desktopPath =
    kind === 'device' && typeof rec.desktopPath === 'string' && rec.desktopPath.trim()
      ? rec.desktopPath.trim()
      : undefined;
  const driveFolderId =
    kind === 'drive' && typeof rec.driveFolderId === 'string' && rec.driveFolderId.trim()
      ? rec.driveFolderId.trim()
      : kind === 'drive'
        ? 'root'
        : undefined;

  return {
    kind,
    id,
    name,
    ...(handleKey ? { handleKey } : {}),
    ...(treeUri ? { treeUri } : {}),
    ...(desktopPath ? { desktopPath } : {}),
    ...(driveFolderId ? { driveFolderId } : {}),
    updatedAt:
      typeof rec.updatedAt === 'string' && rec.updatedAt
        ? rec.updatedAt
        : new Date().toISOString(),
  };
}

export function getDropTargetDisplayLabel(target: ConvenienceDropTarget | null): string {
  if (!target) return '위치 미지정';
  if (target.kind === 'device') return `기기 · ${target.name}`;
  if (target.kind === 'os-folder') return `OS · ${target.name}`;
  if (target.kind === 'drive') return `Drive · ${target.name}`;
  return `보관함 · ${target.name}`;
}

export function readDropTargetSync(): ConvenienceDropTarget | null {
  return sanitizeConvenienceDropTarget(safeReadLocalJson<unknown>(CONVENIENCE_DROP_TARGET_KEY));
}

export async function saveDropTarget(
  target: ConvenienceDropTarget | null
): Promise<ConvenienceDropTarget | null> {
  const sanitized = target ? sanitizeConvenienceDropTarget(target) : null;
  safeWriteLocalJson(CONVENIENCE_DROP_TARGET_KEY, sanitized);
  emitConvenienceUpdated({ dropTarget: sanitized });
  if (hasIndexedDb()) {
    await writeIdbAppData(CONVENIENCE_DROP_TARGET_IDB_KEY, sanitized);
  }
  return sanitized;
}

export async function hydrateDropTarget(): Promise<ConvenienceDropTarget | null> {
  const localRaw = safeReadLocalJson<unknown>(CONVENIENCE_DROP_TARGET_KEY);
  const localSanitized = sanitizeConvenienceDropTarget(localRaw);
  if (localSanitized) return localSanitized;
  if (hasIndexedDb()) {
    const idbRaw = await readIdbAppData<unknown>(CONVENIENCE_DROP_TARGET_IDB_KEY);
    const idbSanitized = sanitizeConvenienceDropTarget(idbRaw);
    if (idbSanitized) {
      safeWriteLocalJson(CONVENIENCE_DROP_TARGET_KEY, idbSanitized);
      return idbSanitized;
    }
  }
  return null;
}

// --- IndexedDB Handle & Blob Storage ---

function openHandleDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(HANDLE_DB_NAME, HANDLE_DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(HANDLE_STORE)) {
        db.createObjectStore(HANDLE_STORE);
      }
      if (!db.objectStoreNames.contains(BLOB_STORE)) {
        db.createObjectStore(BLOB_STORE);
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error || new Error('편의성 파일 저장소를 열지 못했어요.'));
  });
}

export function isUsableDirectoryHandle(candidate: unknown): candidate is FileSystemDirectoryHandle {
  return (
    Boolean(candidate) &&
    typeof candidate === 'object' &&
    (candidate as any).kind === 'directory' &&
    typeof (candidate as any).entries === 'function'
  );
}

export function isUsableFileHandle(candidate: unknown): candidate is FileSystemFileHandle {
  return (
    Boolean(candidate) &&
    typeof candidate === 'object' &&
    (candidate as any).kind === 'file' &&
    typeof (candidate as any).getFile === 'function'
  );
}

export async function saveConvenienceHandle(
  key: string,
  handle: FileSystemHandle
): Promise<void> {
  if (!hasIndexedDb()) return;
  const db = await openHandleDb();
  try {
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(HANDLE_STORE, 'readwrite');
      tx.objectStore(HANDLE_STORE).put(handle, key);
      tx.oncomplete = () => resolve();
      tx.onerror = tx.onabort = () => reject(tx.error || new Error('핸들 저장에 실패했어요.'));
    });
  } finally {
    db.close();
  }
}

export async function readConvenienceHandle<T extends FileSystemHandle = FileSystemHandle>(
  key: string
): Promise<T | null> {
  if (!hasIndexedDb() || !key) return null;
  try {
    const db = await openHandleDb();
    try {
      const found = await new Promise<T | null>((resolve, reject) => {
        const tx = db.transaction(HANDLE_STORE, 'readonly');
        const req = tx.objectStore(HANDLE_STORE).get(key);
        tx.oncomplete = () => resolve((req.result as T | undefined) ?? null);
        tx.onerror = tx.onabort = () => reject(tx.error || req.error);
      });
      if (found) return found;
    } finally {
      db.close();
    }
  } catch {
    // Fall through to legacy lookup
  }

  if (key === LEGACY_DROP_DIR_IDB_KEY) {
    const legacy = await readIdbAppData<unknown>(LEGACY_DROP_DIR_IDB_KEY);
    if (isUsableDirectoryHandle(legacy)) {
      return legacy as unknown as T;
    }
  }
  return null;
}

export async function deleteConvenienceHandle(key: string): Promise<void> {
  if (!hasIndexedDb() || !key) return;
  try {
    const db = await openHandleDb();
    try {
      await new Promise<void>((resolve, reject) => {
        const tx = db.transaction(HANDLE_STORE, 'readwrite');
        tx.objectStore(HANDLE_STORE).delete(key);
        tx.oncomplete = () => resolve();
        tx.onerror = tx.onabort = () => reject(tx.error);
      });
    } finally {
      db.close();
    }
  } catch {
    // Ignore cleanup errors
  }
}

export async function saveConvenienceBlob(key: string, blob: Blob): Promise<void> {
  if (!hasIndexedDb()) return;
  const db = await openHandleDb();
  try {
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(BLOB_STORE, 'readwrite');
      tx.objectStore(BLOB_STORE).put(blob, key);
      tx.oncomplete = () => resolve();
      tx.onerror = tx.onabort = () => reject(tx.error || new Error('파일 데이터 저장에 실패했어요.'));
    });
  } finally {
    db.close();
  }
}

export async function readConvenienceBlob(key: string): Promise<Blob | null> {
  if (!hasIndexedDb() || !key) return null;
  try {
    const db = await openHandleDb();
    try {
      return await new Promise<Blob | null>((resolve, reject) => {
        const tx = db.transaction(BLOB_STORE, 'readonly');
        const req = tx.objectStore(BLOB_STORE).get(key);
        tx.oncomplete = () => resolve(req.result instanceof Blob ? req.result : null);
        tx.onerror = tx.onabort = () => reject(tx.error || req.error);
      });
    } finally {
      db.close();
    }
  } catch {
    return null;
  }
}

export async function deleteConvenienceBlob(key: string): Promise<void> {
  if (!hasIndexedDb() || !key) return;
  try {
    const db = await openHandleDb();
    try {
      await new Promise<void>((resolve, reject) => {
        const tx = db.transaction(BLOB_STORE, 'readwrite');
        tx.objectStore(BLOB_STORE).delete(key);
        tx.oncomplete = () => resolve();
        tx.onerror = tx.onabort = () => reject(tx.error);
      });
    } finally {
      db.close();
    }
  } catch {
    // Ignore cleanup errors
  }
}

/**
 * Hydrates convenience folders & registered files from localStorage + IndexedDB,
 * including backward-compatible discovery of any pre-existing `desktop_drop_directory` handle.
 */
export async function hydrateConvenienceFileStorage(): Promise<{
  locations: ConvenienceLocation[];
  files: ConvenienceRegisteredFile[];
  activeLocationId: string;
}> {
  const localLocs = safeReadLocalJson<unknown>(CONVENIENCE_FOLDERS_KEY);
  const localFiles = safeReadLocalJson<unknown>(CONVENIENCE_FILES_KEY);

  const idbLocs = hasIndexedDb() ? await readIdbAppData<unknown>(CONVENIENCE_FOLDERS_IDB_KEY) : null;
  const idbFiles = hasIndexedDb() ? await readIdbAppData<unknown>(CONVENIENCE_FILES_IDB_KEY) : null;

  const mergedLocRaw = [
    ...(Array.isArray(localLocs) ? localLocs : []),
    ...(Array.isArray(idbLocs) ? idbLocs : []),
  ];
  let locations = sanitizeConvenienceLocations(mergedLocRaw);

  const mergedFilesRaw = [
    ...(Array.isArray(localFiles) ? localFiles : []),
    ...(Array.isArray(idbFiles) ? idbFiles : []),
  ];
  const files = sanitizeConvenienceFiles(mergedFilesRaw);

  // Restore any pre-existing legacy `desktop_drop_directory` FileSystemDirectoryHandle automatically
  if (hasIndexedDb()) {
    try {
      const legacyHandle = await readIdbAppData<unknown>(LEGACY_DROP_DIR_IDB_KEY);
      if (isUsableDirectoryHandle(legacyHandle)) {
        const alreadyLinked = locations.some(
          (loc) => loc.kind === 'device' && loc.handleKey === LEGACY_DROP_DIR_IDB_KEY
        );
        if (!alreadyLinked) {
          const legacyLoc: ConvenienceLocation = {
            id: 'device-legacy-drop',
            kind: 'device',
            name: legacyHandle.name || '새 폴더',
            handleKey: LEGACY_DROP_DIR_IDB_KEY,
            createdAt: new Date().toISOString(),
          };
          locations = sanitizeConvenienceLocations([legacyLoc, ...locations]);
          await saveConvenienceHandle(LEGACY_DROP_DIR_IDB_KEY, legacyHandle).catch(() => {});
        }
      }
    } catch {
      // Ignore legacy lookup errors
    }
  }

  safeWriteLocalJson(CONVENIENCE_FOLDERS_KEY, locations);
  safeWriteLocalJson(CONVENIENCE_FILES_KEY, files);

  const savedActive = readActiveLocationIdSync();
  const activeLocationId = locations.some((l) => l.id === savedActive)
    ? savedActive
    : locations.find((l) => l.kind === 'device')?.id ||
      locations.find((l) => l.kind === 'drive')?.id ||
      locations[0]?.id ||
      DEFAULT_VAULT_LOCATION_ID;

  return { locations, files, activeLocationId };
}

// --- File System Access API & Android Native SAF (Device Folders & Files) ---

export function isAndroidDeviceFolderRuntime(): boolean {
  try {
    return Capacitor.isNativePlatform() && Capacitor.getPlatform() === 'android';
  } catch {
    return false;
  }
}

export function supportsDirectoryPicker(): boolean {
  return typeof window !== 'undefined' && typeof (window as any).showDirectoryPicker === 'function';
}

export function supportsOpenFilePicker(): boolean {
  return typeof window !== 'undefined' && typeof (window as any).showOpenFilePicker === 'function';
}

function isCrossOriginSubframe(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    if (window.self !== window.top) {
      // Accessing top.location.href throws SecurityError when embedded cross-origin
      void window.top?.location?.href;
    }
    return false;
  } catch {
    return true;
  }
}

export function isElectronDesktopFilesRuntime(): boolean {
  return (
    typeof window !== 'undefined' &&
    Boolean(window.cyberRabbitDesktop?.convenienceFiles)
  );
}

export function canUseNativeDirectoryPicker(): boolean {
  return supportsDirectoryPicker() && !isCrossOriginSubframe();
}

export function canUseNativeOpenFilePicker(): boolean {
  return supportsOpenFilePicker() && !isCrossOriginSubframe();
}

export interface CapacitorDeviceFolderPlugin {
  pickDeviceFolder(): Promise<{
    ok: boolean;
    canceled?: boolean;
    treeUri?: string;
    name?: string;
    error?: string;
  }>;
  listFolderEntries(options: { treeUri: string; pathSegments: string[] }): Promise<{
    ok: boolean;
    needsPermission?: boolean;
    error?: string;
    entries?: Array<{
      documentId: string;
      name: string;
      kind: 'file' | 'folder';
      mimeType: string;
      size: number;
      modifiedAt: string;
    }>;
  }>;
  createSubfolder(options: {
    treeUri: string;
    pathSegments: string[];
    folderName: string;
  }): Promise<{ ok: boolean; documentId?: string; name?: string; error?: string }>;
  beginWriteFile(): Promise<{ ok: boolean; uploadId?: string; error?: string }>;
  appendWriteChunk(options: {
    uploadId: string;
    dataBase64: string;
  }): Promise<{ ok: boolean; error?: string }>;
  commitWriteFile(options: {
    uploadId: string;
    treeUri: string;
    pathSegments: string[];
    fileName: string;
    mimeType: string;
  }): Promise<{ ok: boolean; documentId?: string; error?: string }>;
  abortWriteFile(options: { uploadId: string }): Promise<{ ok: boolean }>;
  openDocument(options: {
    treeUri: string;
    documentId: string;
    mimeType?: string;
    fileName?: string;
  }): Promise<{ ok: boolean; noViewer?: boolean; mode?: string; error?: string }>;
  beginReadFile(options: {
    treeUri: string;
    documentId: string;
  }): Promise<{ ok: boolean; readId?: string; byteLength?: number; error?: string }>;
  readFileChunk(options: {
    readId: string;
    offset: number;
    length: number;
  }): Promise<{
    ok: boolean;
    dataBase64?: string;
    bytesRead?: number;
    eof?: boolean;
    error?: string;
  }>;
  closeReadFile(options: { readId: string }): Promise<{ ok: boolean }>;
  renameEntry(options: {
    treeUri: string;
    documentId: string;
    newName: string;
  }): Promise<{ ok: boolean; documentId?: string; error?: string }>;
  deleteEntry(options: {
    treeUri: string;
    documentId: string;
  }): Promise<{ ok: boolean; error?: string }>;
  moveEntry(options: {
    treeUri: string;
    pathSegments: string[];
    documentId: string;
    fileName: string;
    mimeType: string;
    targetFolderName: string;
  }): Promise<{ ok: boolean; error?: string }>;
  releaseFolderPermission(options: { treeUri: string }): Promise<{ ok: boolean }>;
}

const AndroidDeviceFolder = registerPlugin<CapacitorDeviceFolderPlugin>('DeviceFolder');

const ANDROID_UPLOAD_CHUNK_BYTES = 384 * 1024;
const ANDROID_READ_CHUNK_BYTES = 512 * 1024;

function uint8ArrayToBase64(bytes: Uint8Array): string {
  let binary = '';
  const step = 0x8000;
  for (let i = 0; i < bytes.length; i += step) {
    const slice = bytes.subarray(i, Math.min(i + step, bytes.length));
    binary += String.fromCharCode.apply(null, Array.from(slice));
  }
  return btoa(binary);
}

function base64ToUint8Array(base64: string): Uint8Array {
  const binary = atob(base64);
  const out = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    out[i] = binary.charCodeAt(i);
  }
  return out;
}

export class AndroidDevicePermissionError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'AndroidDevicePermissionError';
  }
}

export async function pickAndroidDeviceFolder(
  plugin: CapacitorDeviceFolderPlugin = AndroidDeviceFolder
): Promise<{ canceled: boolean; treeUri?: string; name?: string }> {
  const res = await plugin.pickDeviceFolder();
  if (res?.canceled) {
    return { canceled: true };
  }
  if (!res?.ok || !res.treeUri) {
    throw new Error(res?.error || '핸드폰 내부 폴더를 선택하지 못했어요.');
  }
  return {
    canceled: false,
    treeUri: res.treeUri,
    name: res.name || '내부 폴더',
  };
}

export async function listAndroidDeviceDirectoryItems(
  treeUri: string,
  pathSegments: string[],
  plugin: CapacitorDeviceFolderPlugin = AndroidDeviceFolder
): Promise<ConvenienceBrowserItem[]> {
  const res = await plugin.listFolderEntries({ treeUri, pathSegments });
  if (!res?.ok) {
    if (res?.needsPermission) {
      throw new AndroidDevicePermissionError(
        res.error || '기기 폴더 접근 권한이 필요해요. 「기기 폴더 연결」을 눌러 다시 선택해 주세요.'
      );
    }
    throw new Error(res?.error || '기기 폴더 목록을 불러오지 못했어요.');
  }

  const items: ConvenienceBrowserItem[] = (res.entries || []).map((entry) => ({
    id: `android-${entry.documentId}`,
    name: entry.name,
    kind: entry.kind === 'folder' ? 'folder' : 'file',
    mimeType: entry.mimeType || (entry.kind === 'folder' ? DRIVE_FOLDER_MIME : 'application/octet-stream'),
    size: Number(entry.size) || 0,
    modifiedAt: entry.modifiedAt || '',
    source: 'device',
    refId: entry.documentId,
    androidTreeUri: treeUri,
    androidDocId: entry.documentId,
  }));

  return sortBrowserItems(items);
}

export async function writeFilesToAndroidDeviceDirectory(
  treeUri: string,
  pathSegments: string[],
  files: File[],
  plugin: CapacitorDeviceFolderPlugin = AndroidDeviceFolder
): Promise<number> {
  let count = 0;
  for (const file of files) {
    const start = await plugin.beginWriteFile();
    if (!start?.ok || !start.uploadId) {
      throw new Error(start?.error || '기기 폴더 업로드를 시작하지 못했어요.');
    }
    const uploadId = start.uploadId;
    try {
      const buffer = new Uint8Array(await file.arrayBuffer());
      if (buffer.length === 0) {
        const chunkRes = await plugin.appendWriteChunk({ uploadId, dataBase64: '' });
        if (!chunkRes?.ok) {
          throw new Error(chunkRes?.error || '파일 기록에 실패했어요.');
        }
      } else {
        for (let offset = 0; offset < buffer.length; offset += ANDROID_UPLOAD_CHUNK_BYTES) {
          const slice = buffer.subarray(offset, Math.min(offset + ANDROID_UPLOAD_CHUNK_BYTES, buffer.length));
          const chunkRes = await plugin.appendWriteChunk({
            uploadId,
            dataBase64: uint8ArrayToBase64(slice),
          });
          if (!chunkRes?.ok) {
            throw new Error(chunkRes?.error || '파일 데이터 전송 중 오류가 발생했어요.');
          }
        }
      }

      const commitRes = await plugin.commitWriteFile({
        uploadId,
        treeUri,
        pathSegments,
        fileName: file.name,
        mimeType: file.type || 'application/octet-stream',
      });
      if (!commitRes?.ok) {
        throw new Error(commitRes?.error || '기기 폴더에 파일을 저장하지 못했어요.');
      }
      count++;
    } catch (err) {
      await plugin.abortWriteFile({ uploadId }).catch(() => {});
      throw err;
    }
  }
  return count;
}

export async function createAndroidDeviceSubfolder(
  treeUri: string,
  pathSegments: string[],
  folderName: string,
  plugin: CapacitorDeviceFolderPlugin = AndroidDeviceFolder
): Promise<void> {
  const res = await plugin.createSubfolder({ treeUri, pathSegments, folderName });
  if (!res?.ok) {
    throw new Error(res?.error || '기기 폴더에 새 폴더를 만들지 못했어요.');
  }
}

export async function renameAndroidDeviceEntry(
  treeUri: string,
  documentId: string,
  newName: string,
  plugin: CapacitorDeviceFolderPlugin = AndroidDeviceFolder
): Promise<void> {
  const res = await plugin.renameEntry({ treeUri, documentId, newName });
  if (!res?.ok) {
    throw new Error(res?.error || '이름을 변경하지 못했어요.');
  }
}

export async function deleteAndroidDeviceEntry(
  treeUri: string,
  documentId: string,
  plugin: CapacitorDeviceFolderPlugin = AndroidDeviceFolder
): Promise<void> {
  const res = await plugin.deleteEntry({ treeUri, documentId });
  if (!res?.ok) {
    throw new Error(res?.error || '항목을 삭제하지 못했어요.');
  }
}

export async function moveAndroidDeviceFile(
  treeUri: string,
  pathSegments: string[],
  item: ConvenienceBrowserItem,
  targetFolderName: string,
  plugin: CapacitorDeviceFolderPlugin = AndroidDeviceFolder
): Promise<void> {
  const res = await plugin.moveEntry({
    treeUri,
    pathSegments,
    documentId: item.androidDocId || item.refId,
    fileName: item.name,
    mimeType: item.mimeType || 'application/octet-stream',
    targetFolderName,
  });
  if (!res?.ok) {
    throw new Error(res?.error || '파일을 이동하지 못했어요.');
  }
}

export async function readAndroidDeviceFileAsBlob(
  treeUri: string,
  documentId: string,
  mimeType = 'application/octet-stream',
  plugin: CapacitorDeviceFolderPlugin = AndroidDeviceFolder
): Promise<Blob> {
  const beginRes = await plugin.beginReadFile({ treeUri, documentId });
  if (!beginRes?.ok || !beginRes.readId) {
    throw new Error(beginRes?.error || '기기 파일을 읽지 못했어요.');
  }
  const readId = beginRes.readId;
  try {
    const parts: BlobPart[] = [];
    let offset = 0;
    while (true) {
      const chunk = await plugin.readFileChunk({
        readId,
        offset,
        length: ANDROID_READ_CHUNK_BYTES,
      });
      if (!chunk?.ok) {
        throw new Error(chunk?.error || '기기 파일을 읽지 못했어요.');
      }
      if (chunk.dataBase64) {
        const bytes = base64ToUint8Array(chunk.dataBase64);
        const copy = new Uint8Array(bytes.byteLength);
        copy.set(bytes);
        parts.push(copy.buffer);
      }
      offset += chunk.bytesRead || 0;
      if (chunk.eof || (chunk.bytesRead || 0) === 0) break;
    }
    return new Blob(parts, { type: mimeType || 'application/octet-stream' });
  } finally {
    await plugin.closeReadFile({ readId }).catch(() => {});
  }
}

export async function openAndroidDeviceItem(
  item: ConvenienceBrowserItem,
  plugin: CapacitorDeviceFolderPlugin = AndroidDeviceFolder
): Promise<string> {
  const treeUri = item.androidTreeUri;
  const documentId = item.androidDocId || item.refId;
  if (!treeUri || !documentId) {
    throw new Error('열 수 있는 기기 파일 경로를 찾을 수 없어요.');
  }

  const openRes = await plugin.openDocument({
    treeUri,
    documentId,
    mimeType: item.mimeType,
    fileName: item.name,
  });
  if (openRes?.ok) {
    return `「${item.name}」을(를) 기기 앱으로 열었어요.`;
  }

  // Fallback: read chunks and trigger browser/WebView download
  const blob = await readAndroidDeviceFileAsBlob(
    treeUri,
    documentId,
    item.mimeType || 'application/octet-stream',
    plugin
  );
  triggerBlobDownload(blob, item.name);
  return `「${item.name}」 기기 파일을 다운로드로 열었어요.`;
}

export async function releaseAndroidDeviceFolderPermission(
  treeUri: string,
  plugin: CapacitorDeviceFolderPlugin = AndroidDeviceFolder
): Promise<void> {
  if (!treeUri) return;
  await plugin.releaseFolderPermission({ treeUri }).catch(() => {});
}

export async function checkHandlePermission(
  handle: FileSystemHandle,
  mode: 'read' | 'readwrite' = 'readwrite',
  interactive = false
): Promise<'granted' | 'prompt' | 'denied'> {
  const anyHandle = handle as any;
  try {
    if (typeof anyHandle.queryPermission === 'function') {
      const current = await anyHandle.queryPermission({ mode });
      if (current === 'granted') return 'granted';
      if (interactive && typeof anyHandle.requestPermission === 'function') {
        return await anyHandle.requestPermission({ mode });
      }
      return current === 'denied' ? 'denied' : 'prompt';
    }
    return 'granted';
  } catch {
    return 'prompt';
  }
}

export async function resolveDeviceDirectory(
  rootHandle: FileSystemDirectoryHandle,
  pathSegments: string[]
): Promise<FileSystemDirectoryHandle> {
  let current = rootHandle;
  for (const segment of pathSegments) {
    current = await current.getDirectoryHandle(segment);
  }
  return current;
}

export async function listDeviceDirectoryItems(
  rootHandle: FileSystemDirectoryHandle,
  pathSegments: string[]
): Promise<ConvenienceBrowserItem[]> {
  const dir = await resolveDeviceDirectory(rootHandle, pathSegments);
  const items: ConvenienceBrowserItem[] = [];
  const iterator = (dir as any).entries() as AsyncIterable<[string, FileSystemHandle]>;

  for await (const [name, entry] of iterator) {
    if (entry.kind === 'directory') {
      items.push({
        id: `dev-dir-${pathSegments.join('/')}/${name}`,
        name,
        kind: 'folder',
        mimeType: DRIVE_FOLDER_MIME,
        size: 0,
        modifiedAt: '',
        source: 'device',
        refId: name,
        deviceHandle: entry,
      });
    } else {
      let size = 0;
      let modifiedAt = '';
      let mimeType = 'application/octet-stream';
      try {
        const file = await (entry as FileSystemFileHandle).getFile();
        size = file.size;
        modifiedAt = file.lastModified ? new Date(file.lastModified).toISOString() : '';
        mimeType = file.type || mimeType;
      } catch {
        // Ignore unreadable metadata for individual entry
      }
      items.push({
        id: `dev-file-${pathSegments.join('/')}/${name}`,
        name,
        kind: 'file',
        mimeType,
        size,
        modifiedAt,
        source: 'device',
        refId: name,
        deviceHandle: entry,
      });
    }
  }

  return sortBrowserItems(items);
}

export async function writeFilesToDeviceDirectory(
  rootHandle: FileSystemDirectoryHandle,
  pathSegments: string[],
  files: File[]
): Promise<number> {
  const dir = await resolveDeviceDirectory(rootHandle, pathSegments);
  let count = 0;
  for (const file of files) {
    const fileHandle = await dir.getFileHandle(file.name, { create: true });
    const writable = await fileHandle.createWritable();
    await writable.write(file);
    await writable.close();
    count++;
  }
  return count;
}

export async function createDeviceSubfolder(
  rootHandle: FileSystemDirectoryHandle,
  pathSegments: string[],
  folderName: string
): Promise<void> {
  const trimmed = folderName.trim();
  if (!trimmed || /[\\/:*?"<>|]/.test(trimmed)) {
    throw new Error('폴더 이름에 사용할 수 없는 문자가 포함되어 있어요.');
  }
  const dir = await resolveDeviceDirectory(rootHandle, pathSegments);
  await dir.getDirectoryHandle(trimmed, { create: true });
}

export async function deleteDeviceEntry(
  rootHandle: FileSystemDirectoryHandle,
  pathSegments: string[],
  entryName: string,
  isFolder: boolean
): Promise<void> {
  const dir = await resolveDeviceDirectory(rootHandle, pathSegments);
  await dir.removeEntry(entryName, { recursive: isFolder });
}

export async function renameDeviceEntry(
  rootHandle: FileSystemDirectoryHandle,
  pathSegments: string[],
  item: ConvenienceBrowserItem,
  newName: string
): Promise<void> {
  const trimmed = newName.trim();
  if (!trimmed || /[\\/:*?"<>|]/.test(trimmed)) {
    throw new Error('이름에 사용할 수 없는 문자가 포함되어 있어요.');
  }
  if (trimmed === item.name) return;

  const anyHandle = item.deviceHandle as any;
  if (anyHandle && typeof anyHandle.move === 'function') {
    await anyHandle.move(trimmed);
    return;
  }

  if (item.kind === 'folder') {
    throw new Error('현재 브라우저에서는 기기 폴더 이름 변경을 직접 지원하지 않아요.');
  }

  const dir = await resolveDeviceDirectory(rootHandle, pathSegments);
  const srcHandle = await dir.getFileHandle(item.name);
  const srcFile = await srcHandle.getFile();
  const dstHandle = await dir.getFileHandle(trimmed, { create: true });
  const writable = await dstHandle.createWritable();
  await writable.write(srcFile);
  await writable.close();
  await dir.removeEntry(item.name);
}

export async function readDeviceFileAsFile(
  rootHandle: FileSystemDirectoryHandle,
  pathSegments: string[],
  fileName: string
): Promise<File> {
  const dir = await resolveDeviceDirectory(rootHandle, pathSegments);
  const srcHandle = await dir.getFileHandle(fileName);
  return srcHandle.getFile();
}

export async function moveDeviceFileToSubfolder(
  rootHandle: FileSystemDirectoryHandle,
  pathSegments: string[],
  fileName: string,
  targetFolderName: string
): Promise<void> {
  const currentDir = await resolveDeviceDirectory(rootHandle, pathSegments);
  const targetDir =
    targetFolderName === '..'
      ? await resolveDeviceDirectory(rootHandle, pathSegments.slice(0, -1))
      : await currentDir.getDirectoryHandle(targetFolderName);

  const srcHandle = await currentDir.getFileHandle(fileName);
  const anyHandle = srcHandle as any;
  if (typeof anyHandle.move === 'function') {
    await anyHandle.move(targetDir, fileName);
    return;
  }

  const file = await srcHandle.getFile();
  const dstHandle = await targetDir.getFileHandle(fileName, { create: true });
  const writable = await dstHandle.createWritable();
  await writable.write(file);
  await writable.close();
  await currentDir.removeEntry(fileName);
}

export async function blobToBase64(blob: Blob): Promise<string> {
  const bytes = new Uint8Array(await blob.arrayBuffer());
  return uint8ArrayToBase64(bytes);
}

export function base64ToFile(base64: string, name: string, mimeType = 'application/octet-stream'): File {
  const bytes = base64ToUint8Array(base64);
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  return new File([copy.buffer], name, { type: mimeType });
}

export async function checkDeviceDirectoryEntryExists(
  dirHandle: FileSystemDirectoryHandle,
  entryName: string
): Promise<{ exists: boolean; isDirectory: boolean }> {
  try {
    await dirHandle.getFileHandle(entryName, { create: false });
    return { exists: true, isDirectory: false };
  } catch (err: any) {
    if (err?.name === 'TypeMismatchError') {
      return { exists: true, isDirectory: true };
    }
  }
  try {
    await dirHandle.getDirectoryHandle(entryName, { create: false });
    return { exists: true, isDirectory: true };
  } catch {
    return { exists: false, isDirectory: false };
  }
}

export async function checkAndroidDeviceEntryExists(
  treeUri: string,
  pathSegments: string[],
  entryName: string,
  plugin: CapacitorDeviceFolderPlugin = AndroidDeviceFolder
): Promise<{ exists: boolean; isDirectory: boolean }> {
  const entries = await listAndroidDeviceDirectoryItems(treeUri, pathSegments, plugin);
  const normalizedTarget = entryName.trim().toLowerCase();
  const matched = entries.find((item) => item.name.trim().toLowerCase() === normalizedTarget);
  if (!matched) {
    return { exists: false, isDirectory: false };
  }
  return { exists: true, isDirectory: matched.kind === 'folder' };
}

export async function listDesktopDeviceDirectoryItems(
  rootDir: string,
  pathSegments: string[]
): Promise<ConvenienceBrowserItem[]> {
  const bridge = typeof window !== 'undefined' ? window.cyberRabbitDesktop?.convenienceFiles : undefined;
  if (!bridge) {
    throw new Error('Windows PC 앱 파일 시스템을 사용할 수 없어요.');
  }
  const res = await bridge.listDirectory({ rootDir, pathSegments });
  const items: ConvenienceBrowserItem[] = (res.entries || []).map((entry) => ({
    id: `desktop-${entry.fullPath}`,
    name: entry.name,
    kind: entry.kind === 'folder' ? 'folder' : 'file',
    mimeType: entry.kind === 'folder' ? DRIVE_FOLDER_MIME : 'application/octet-stream',
    size: Number(entry.size) || 0,
    modifiedAt: entry.modifiedAt || '',
    source: 'device',
    refId: entry.name,
    desktopPath: entry.fullPath,
  }));
  return sortBrowserItems(items);
}

export async function downloadDriveFileAsFile(
  accessToken: string,
  fileId: string,
  fileName: string,
  mimeType = 'application/octet-stream'
): Promise<File> {
  if (mimeType.startsWith('application/vnd.google-apps.')) {
    throw new Error('Google 문서·스프레드시트 등 온라인 전용 파일은 일반 폴더로 직접 이동할 수 없어요.');
  }
  const url = `${DRIVE_API_BASE}/files/${encodeURIComponent(fileId)}?alt=media`;
  const res = await driveApiFetch(url, accessToken, { method: 'GET' });
  const blob = await res.blob();
  return new File([blob], fileName, {
    type: blob.type || mimeType || 'application/octet-stream',
  });
}

export function applyMovedFileRegistrationUpdate(options: {
  existingFiles: ConvenienceRegisteredFile[];
  movedItem: ConvenienceBrowserItem;
  sourceLocationId?: string;
  destLocationId: string;
  destFolderPath?: string;
  destFileName?: string;
  destDesktopPath?: string;
  destStorageKind?: 'handle' | 'idb' | 'drive';
  destStorageRef?: string;
  size?: number;
  modifiedAt?: string;
}): { nextFiles: ConvenienceRegisteredFile[]; updated: boolean } {
  const cleanDestPath = sanitizeFolderPath(options.destFolderPath || '');
  const nextName = (options.destFileName || options.movedItem.name).trim() || options.movedItem.name;
  const nowIso = options.modifiedAt || new Date().toISOString();
  let updated = false;

  const matchesMovedItem = (entry: ConvenienceRegisteredFile): boolean => {
    if (options.movedItem.vaultRecord && entry.id === options.movedItem.vaultRecord.id) {
      return true;
    }
    if (entry.id === options.movedItem.refId) {
      return true;
    }
    if (
      options.movedItem.desktopPath &&
      entry.desktopPath &&
      entry.desktopPath === options.movedItem.desktopPath
    ) {
      return true;
    }
    if (
      options.sourceLocationId &&
      entry.locationId === options.sourceLocationId &&
      entry.kind === 'file' &&
      entry.name === options.movedItem.name
    ) {
      return true;
    }
    return false;
  };

  const nextFiles = options.existingFiles.map((entry) => {
    if (!matchesMovedItem(entry)) return entry;
    updated = true;
    const nextStorageRef =
      options.destStorageRef !== undefined
        ? options.destStorageRef.trim() || undefined
        : entry.storageRef;
    const nextDesktopPath =
      options.destDesktopPath !== undefined
        ? options.destDesktopPath.trim() || undefined
        : entry.desktopPath;
    return {
      ...entry,
      locationId: options.destLocationId,
      folderPath: cleanDestPath,
      name: nextName,
      size: typeof options.size === 'number' && Number.isFinite(options.size) ? options.size : entry.size,
      modifiedAt: nowIso,
      storageKind: options.destStorageKind ?? entry.storageKind,
      storageRef: nextStorageRef,
      desktopPath: nextDesktopPath,
    };
  });

  return { nextFiles, updated };
}

// --- Vault / Designated Files (Offline Cross-Platform) ---

export function listVaultItems(
  allFiles: ConvenienceRegisteredFile[],
  locationId: string,
  pathSegments: string[]
): ConvenienceBrowserItem[] {
  const targetPath = sanitizeFolderPath(pathSegments.join('/'));
  const matching = allFiles.filter(
    (entry) => entry.locationId === locationId && sanitizeFolderPath(entry.folderPath) === targetPath
  );

  return sortBrowserItems(
    matching.map((entry) => ({
      id: entry.id,
      name: entry.name,
      kind: entry.kind,
      mimeType: entry.mimeType,
      size: entry.size,
      modifiedAt: entry.modifiedAt,
      source: 'vault',
      refId: entry.id,
      webViewLink: entry.webViewLink,
      vaultRecord: entry,
    }))
  );
}

export async function addFilesToVault(options: {
  existingFiles: ConvenienceRegisteredFile[];
  locationId: string;
  pathSegments: string[];
  files: File[];
  handles?: Array<FileSystemFileHandle | null>;
}): Promise<ConvenienceRegisteredFile[]> {
  const folderPath = sanitizeFolderPath(options.pathSegments.join('/'));
  const next = [...options.existingFiles];

  for (let i = 0; i < options.files.length; i++) {
    const file = options.files[i];
    const handle = options.handles?.[i] || null;
    const id = `conv-file-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    const storageKey = `blob-${id}`;

    if (handle && isUsableFileHandle(handle)) {
      await saveConvenienceHandle(storageKey, handle);
    }
    // Always store blob copy up to 25MB so Android/Web offline download works even without handle re-prompt
    if (file.size <= 25 * 1024 * 1024) {
      await saveConvenienceBlob(storageKey, file);
    }

    const record: ConvenienceRegisteredFile = {
      id,
      locationId: options.locationId,
      folderPath,
      name: file.name,
      kind: 'file',
      mimeType: file.type || 'application/octet-stream',
      size: file.size,
      modifiedAt: file.lastModified ? new Date(file.lastModified).toISOString() : new Date().toISOString(),
      storageKind: handle && isUsableFileHandle(handle) ? 'handle' : 'idb',
      storageRef: storageKey,
    };

    // Replace duplicate filename in same location + folderPath
    const dupIndex = next.findIndex(
      (item) =>
        item.locationId === record.locationId &&
        sanitizeFolderPath(item.folderPath) === folderPath &&
        item.kind === 'file' &&
        item.name === record.name
    );
    if (dupIndex >= 0) {
      const oldRef = next[dupIndex].storageRef;
      next[dupIndex] = record;
      if (oldRef && oldRef !== storageKey) {
        await deleteConvenienceBlob(oldRef);
        await deleteConvenienceHandle(oldRef);
      }
    } else {
      next.unshift(record);
    }
  }

  return saveConvenienceFiles(next);
}

/**
 * Imports files from an HTML `<input type="file" webkitdirectory />` folder selection
 * into the IndexedDB-backed device folder store while preserving nested subfolder hierarchy.
 */
export async function importFallbackDeviceFolderFiles(options: {
  existingFiles: ConvenienceRegisteredFile[];
  locationId: string;
  files: File[];
}): Promise<ConvenienceRegisteredFile[]> {
  const next = [...options.existingFiles];
  const createdFolders = new Set<string>();

  for (const existing of next) {
    if (existing.locationId === options.locationId && existing.kind === 'folder') {
      const full = existing.folderPath
        ? `${sanitizeFolderPath(existing.folderPath)}/${existing.name}`
        : existing.name;
      createdFolders.add(full.toLowerCase());
    }
  }

  const ensureSubfolderChain = (segments: string[]) => {
    for (let i = 0; i < segments.length; i++) {
      const parentPath = segments.slice(0, i).join('/');
      const name = segments[i];
      const fullKey = (parentPath ? `${parentPath}/${name}` : name).toLowerCase();
      if (createdFolders.has(fullKey)) continue;
      createdFolders.add(fullKey);
      next.unshift({
        id: `conv-dir-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
        locationId: options.locationId,
        folderPath: parentPath,
        name,
        kind: 'folder',
        mimeType: DRIVE_FOLDER_MIME,
        size: 0,
        modifiedAt: new Date().toISOString(),
        storageKind: 'idb',
      });
    }
  };

  for (let i = 0; i < options.files.length; i++) {
    const file = options.files[i];
    const relRaw = String((file as any).webkitRelativePath || '');
    const relParts = relRaw
      .split('/')
      .map((s) => s.trim())
      .filter((s) => s && s !== '.' && s !== '..');
    // First segment is the selected root directory name; last segment is the filename.
    const subfolderSegments = relParts.length >= 3 ? relParts.slice(1, -1) : [];
    ensureSubfolderChain(subfolderSegments);
    const folderPath = sanitizeFolderPath(subfolderSegments.join('/'));

    const id = `conv-file-${Date.now()}-${i}-${Math.random().toString(36).slice(2, 8)}`;
    const storageKey = `blob-${id}`;
    if (file.size <= 25 * 1024 * 1024) {
      await saveConvenienceBlob(storageKey, file);
    }

    const record: ConvenienceRegisteredFile = {
      id,
      locationId: options.locationId,
      folderPath,
      name: file.name,
      kind: 'file',
      mimeType: file.type || 'application/octet-stream',
      size: file.size,
      modifiedAt: file.lastModified ? new Date(file.lastModified).toISOString() : new Date().toISOString(),
      storageKind: 'idb',
      storageRef: storageKey,
    };

    const dupIndex = next.findIndex(
      (item) =>
        item.locationId === record.locationId &&
        sanitizeFolderPath(item.folderPath) === folderPath &&
        item.kind === 'file' &&
        item.name === record.name
    );
    if (dupIndex >= 0) {
      const oldRef = next[dupIndex].storageRef;
      next[dupIndex] = record;
      if (oldRef && oldRef !== storageKey) {
        await deleteConvenienceBlob(oldRef);
        await deleteConvenienceHandle(oldRef);
      }
    } else {
      next.unshift(record);
    }
  }

  return saveConvenienceFiles(next);
}

export async function createVaultSubfolder(
  existingFiles: ConvenienceRegisteredFile[],
  locationId: string,
  pathSegments: string[],
  folderName: string
): Promise<ConvenienceRegisteredFile[]> {
  const trimmed = folderName.trim();
  if (!trimmed || /[\\/:*?"<>|]/.test(trimmed)) {
    throw new Error('폴더 이름에 사용할 수 없는 문자가 포함되어 있어요.');
  }
  const folderPath = sanitizeFolderPath(pathSegments.join('/'));
  const exists = existingFiles.some(
    (entry) =>
      entry.locationId === locationId &&
      sanitizeFolderPath(entry.folderPath) === folderPath &&
      entry.kind === 'folder' &&
      entry.name.toLowerCase() === trimmed.toLowerCase()
  );
  if (exists) {
    throw new Error('같은 이름의 폴더가 이미 있어요.');
  }

  const record: ConvenienceRegisteredFile = {
    id: `conv-dir-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    locationId,
    folderPath,
    name: trimmed,
    kind: 'folder',
    mimeType: DRIVE_FOLDER_MIME,
    size: 0,
    modifiedAt: new Date().toISOString(),
    storageKind: 'idb',
  };

  return saveConvenienceFiles([record, ...existingFiles]);
}

export async function renameVaultEntry(
  existingFiles: ConvenienceRegisteredFile[],
  entryId: string,
  newName: string
): Promise<ConvenienceRegisteredFile[]> {
  const trimmed = newName.trim();
  if (!trimmed || /[\\/:*?"<>|]/.test(trimmed)) {
    throw new Error('이름에 사용할 수 없는 문자가 포함되어 있어요.');
  }
  const target = existingFiles.find((e) => e.id === entryId);
  if (!target) return existingFiles;

  const oldPrefix = target.folderPath ? `${target.folderPath}/${target.name}` : target.name;
  const newPrefix = target.folderPath ? `${target.folderPath}/${trimmed}` : trimmed;

  const next = existingFiles.map((entry) => {
    if (entry.id === entryId) {
      return { ...entry, name: trimmed, modifiedAt: new Date().toISOString() };
    }
    if (target.kind === 'folder' && entry.locationId === target.locationId) {
      const normalized = sanitizeFolderPath(entry.folderPath);
      if (normalized === oldPrefix) {
        return { ...entry, folderPath: newPrefix };
      }
      if (normalized.startsWith(`${oldPrefix}/`)) {
        return { ...entry, folderPath: `${newPrefix}${normalized.slice(oldPrefix.length)}` };
      }
    }
    return entry;
  });

  return saveConvenienceFiles(next);
}

export async function moveVaultEntry(
  existingFiles: ConvenienceRegisteredFile[],
  entryId: string,
  targetLocationId: string,
  targetFolderPath: string
): Promise<ConvenienceRegisteredFile[]> {
  const cleanTarget = sanitizeFolderPath(targetFolderPath);
  const next = existingFiles.map((entry) =>
    entry.id === entryId
      ? {
          ...entry,
          locationId: targetLocationId,
          folderPath: cleanTarget,
          modifiedAt: new Date().toISOString(),
        }
      : entry
  );
  return saveConvenienceFiles(next);
}

export async function deleteVaultEntry(
  existingFiles: ConvenienceRegisteredFile[],
  entryId: string
): Promise<ConvenienceRegisteredFile[]> {
  const target = existingFiles.find((e) => e.id === entryId);
  if (!target) return existingFiles;

  const folderPrefix =
    target.kind === 'folder'
      ? target.folderPath
        ? `${target.folderPath}/${target.name}`
        : target.name
      : null;

  const removed: ConvenienceRegisteredFile[] = [];
  const kept: ConvenienceRegisteredFile[] = [];

  for (const entry of existingFiles) {
    const isTarget = entry.id === entryId;
    const isDescendant =
      folderPrefix !== null &&
      entry.locationId === target.locationId &&
      (sanitizeFolderPath(entry.folderPath) === folderPrefix ||
        sanitizeFolderPath(entry.folderPath).startsWith(`${folderPrefix}/`));

    if (isTarget || isDescendant) {
      removed.push(entry);
    } else {
      kept.push(entry);
    }
  }

  for (const entry of removed) {
    if (entry.storageRef) {
      await deleteConvenienceBlob(entry.storageRef);
      await deleteConvenienceHandle(entry.storageRef);
    }
  }

  return saveConvenienceFiles(kept);
}

// --- Opening / Downloading Files Safely (No window.open) ---

export function openExternalUrlSafely(url: string): void {
  if (typeof document === 'undefined') return;
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.target = '_blank';
  anchor.rel = 'noopener noreferrer';
  anchor.style.display = 'none';
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
}

export function triggerBlobDownload(blob: Blob, fileName: string): void {
  if (typeof document === 'undefined' || typeof URL === 'undefined') return;
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = fileName || 'download';
  anchor.style.display = 'none';
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  setTimeout(() => URL.revokeObjectURL(url), 15_000);
}

export async function openConvenienceBrowserItem(item: ConvenienceBrowserItem): Promise<string> {
  if (item.source === 'drive') {
    const url =
      item.webViewLink ||
      (item.kind === 'folder'
        ? `https://drive.google.com/drive/folders/${encodeURIComponent(item.refId)}`
        : `https://drive.google.com/file/d/${encodeURIComponent(item.refId)}/view`);
    openExternalUrlSafely(url);
    return `「${item.name}」을(를) Google Drive에서 열었어요.`;
  }

  if (item.source === 'device' && item.androidTreeUri) {
    return openAndroidDeviceItem(item);
  }

  if (item.source === 'device' && item.deviceHandle && isUsableFileHandle(item.deviceHandle)) {
    const file = await item.deviceHandle.getFile();
    triggerBlobDownload(file, file.name || item.name);
    return `「${item.name}」 기기 파일을 다운로드로 열었어요.`;
  }

  if (item.vaultRecord?.storageRef) {
    if (item.vaultRecord.storageKind === 'handle') {
      const handle = await readConvenienceHandle(item.vaultRecord.storageRef);
      if (handle && isUsableFileHandle(handle)) {
        const perm = await checkHandlePermission(handle, 'read', true);
        if (perm === 'granted') {
          const file = await handle.getFile();
          triggerBlobDownload(file, file.name || item.name);
          return `「${item.name}」 지정 파일을 다운로드로 열었어요.`;
        }
      }
    }
    const blob = await readConvenienceBlob(item.vaultRecord.storageRef);
    if (blob) {
      triggerBlobDownload(blob, item.name);
      return `「${item.name}」 등록 파일을 다운로드로 열었어요.`;
    }
  }

  throw new Error('파일 데이터를 찾을 수 없어요. 기기에서 파일을 다시 등록해 주세요.');
}

// --- Google Drive API Helpers (reuses existing OAuth accessToken) ---

async function parseDriveError(res: Response): Promise<string> {
  try {
    const json = await res.json();
    if (typeof json?.error?.message === 'string' && json.error.message.trim()) {
      return `${json.error.message} (HTTP ${res.status})`;
    }
  } catch {
    // Ignore parse error
  }
  return `Google Drive 요청 실패 (HTTP ${res.status})`;
}

async function driveApiFetch(
  url: string,
  accessToken: string,
  init: RequestInit = {}
): Promise<Response> {
  const headers = new Headers(init.headers || {});
  headers.set('Authorization', `Bearer ${accessToken}`);
  const res = await fetch(url, { ...init, headers });
  if (!res.ok) {
    throw new ConvenienceDriveError(await parseDriveError(res), res.status);
  }
  return res;
}

export async function verifyDriveFolderMeta(
  accessToken: string,
  folderId: string
): Promise<{ id: string; name: string }> {
  if (folderId === 'root') {
    return { id: 'root', name: '내 드라이브' };
  }
  const url = `${DRIVE_API_BASE}/files/${encodeURIComponent(folderId)}?fields=id,name,mimeType,trashed`;
  const res = await driveApiFetch(url, accessToken, { method: 'GET' });
  const data = (await res.json()) as {
    id?: string;
    name?: string;
    mimeType?: string;
    trashed?: boolean;
  };
  if (!data?.id || data.trashed) {
    throw new ConvenienceDriveError('유효한 Google Drive 폴더를 찾지 못했어요.', 404);
  }
  if (data.mimeType && data.mimeType !== DRIVE_FOLDER_MIME) {
    throw new ConvenienceDriveError('입력한 ID는 폴더가 아니에요.', 400);
  }
  return { id: data.id, name: data.name || 'Drive 폴더' };
}

export async function listDriveFolderItems(
  accessToken: string,
  folderId: string
): Promise<ConvenienceBrowserItem[]> {
  const escaped = folderId.replace(/'/g, "\\'");
  const q = `'${escaped}' in parents and trashed=false`;
  const url = `${DRIVE_API_BASE}/files?q=${encodeURIComponent(
    q
  )}&orderBy=folder,name&pageSize=100&fields=files(id,name,mimeType,size,modifiedTime,webViewLink)&spaces=drive`;
  const res = await driveApiFetch(url, accessToken, { method: 'GET' });
  const data = (await res.json()) as {
    files?: Array<{
      id?: string;
      name?: string;
      mimeType?: string;
      size?: string | number;
      modifiedTime?: string;
      webViewLink?: string;
    }>;
  };

  const items: ConvenienceBrowserItem[] = (data.files || [])
    .filter((f) => typeof f?.id === 'string' && f.id.trim().length > 0)
    .map((f) => ({
      id: `drive-${f.id}`,
      name: f.name || '이름 없는 항목',
      kind: f.mimeType === DRIVE_FOLDER_MIME ? 'folder' : 'file',
      mimeType: f.mimeType || 'application/octet-stream',
      size: Number(f.size) || 0,
      modifiedAt: f.modifiedTime || '',
      source: 'drive',
      refId: f.id!,
      webViewLink: f.webViewLink,
    }));

  return sortBrowserItems(items);
}

export async function createDriveFolder(
  accessToken: string,
  parentFolderId: string,
  folderName: string
): Promise<{ id: string; name: string }> {
  const trimmed = folderName.trim();
  if (!trimmed) throw new Error('폴더 이름을 입력해 주세요.');
  const url = `${DRIVE_API_BASE}/files?fields=id,name`;
  const res = await driveApiFetch(url, accessToken, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json; charset=UTF-8' },
    body: JSON.stringify({
      name: trimmed,
      mimeType: DRIVE_FOLDER_MIME,
      parents: [parentFolderId || 'root'],
    }),
  });
  const created = (await res.json()) as { id?: string; name?: string };
  if (!created?.id) {
    throw new ConvenienceDriveError('Google Drive 폴더를 생성하지 못했어요.', 500);
  }
  return { id: created.id, name: created.name || trimmed };
}

export async function uploadFilesToDriveFolder(
  accessToken: string,
  folderId: string,
  files: File[]
): Promise<number> {
  let count = 0;
  for (const file of files) {
    const boundary = `conv_drive_${Date.now()}_${Math.random().toString(36).slice(2, 9)}`;
    const metadata = {
      name: file.name,
      parents: [folderId || 'root'],
    };
    const metaPart =
      `--${boundary}\r\n` +
      `Content-Type: application/json; charset=UTF-8\r\n\r\n` +
      `${JSON.stringify(metadata)}\r\n` +
      `--${boundary}\r\n` +
      `Content-Type: ${file.type || 'application/octet-stream'}\r\n\r\n`;
    const body = new Blob([metaPart, file, `\r\n--${boundary}--`], {
      type: `multipart/related; boundary=${boundary}`,
    });

    await driveApiFetch(
      `${DRIVE_UPLOAD_BASE}/files?uploadType=multipart&fields=id,name`,
      accessToken,
      {
        method: 'POST',
        headers: { 'Content-Type': `multipart/related; boundary=${boundary}` },
        body,
      }
    );
    count++;
  }
  return count;
}

export async function renameDriveItem(
  accessToken: string,
  fileId: string,
  newName: string
): Promise<void> {
  const trimmed = newName.trim();
  if (!trimmed) throw new Error('새 이름을 입력해 주세요.');
  await driveApiFetch(`${DRIVE_API_BASE}/files/${encodeURIComponent(fileId)}?fields=id,name`, accessToken, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json; charset=UTF-8' },
    body: JSON.stringify({ name: trimmed }),
  });
}

export async function moveDriveItem(
  accessToken: string,
  fileId: string,
  fromParentId: string,
  toParentId: string
): Promise<void> {
  const url = `${DRIVE_API_BASE}/files/${encodeURIComponent(
    fileId
  )}?addParents=${encodeURIComponent(toParentId)}&removeParents=${encodeURIComponent(
    fromParentId
  )}&fields=id,parents`;
  await driveApiFetch(url, accessToken, { method: 'PATCH' });
}

export async function trashDriveItem(accessToken: string, fileId: string): Promise<void> {
  await driveApiFetch(`${DRIVE_API_BASE}/files/${encodeURIComponent(fileId)}?fields=id,trashed`, accessToken, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json; charset=UTF-8' },
    body: JSON.stringify({ trashed: true }),
  });
}

function sortBrowserItems(items: ConvenienceBrowserItem[]): ConvenienceBrowserItem[] {
  return [...items].sort((a, b) => {
    if (a.kind !== b.kind) return a.kind === 'folder' ? -1 : 1;
    return a.name.localeCompare(b.name, 'ko');
  });
}
