import { getCurrentAppVersion } from './appUpdater';
import { hasLocalStorage } from './crossPlatformStorage';
import { getGoogleAuthManager } from './googleAuthManager';
import {
  ensureGoogleDriveAccessToken,
  getAccessToken,
  getCurrentGoogleAccountInfo,
  getCurrentGoogleUser,
  googleSignIn,
  initAuth,
  invalidateCachedAccessToken,
  logout,
  subscribeGoogleDriveAuth,
} from './googleDriveAuth';
import {
  collectCyberDiaryBackupPayload,
  CYBER_DIARY_DRIVE_FOLDER_NAME,
  detectCyberDiaryDevicePlatform,
  formatBackupCompletionTime,
  formatCyberDiaryDriveFileName,
  restoreCyberDiaryBackup,
  validateCyberDiaryBackupJson,
  type CyberDiaryBackupValidationSuccess,
  type CyberDiaryDevicePlatform,
} from './googleDriveBackupSchema';
import {
  deleteDriveBackupFile,
  downloadDriveBackupFileContent,
  ensureCyberDiaryBackupFolder,
  GoogleDriveAuthError,
  listDriveBackupFiles,
  uploadBackupJsonMultipart,
  type DriveBackupFileEntry,
} from './googleDriveClient';
import {
  isBackupDirtyNotificationSuppressed,
  LOCAL_BACKUP_DATA_CHANGED_EVENT,
  runWithoutBackupDirtyNotification,
} from './localBackupEvents';
import type { RestoreProgressStage, RestoreProgressState } from './localBackupManager';
import { shouldExcludeLocalStorageKey } from './localBackupSchema';
import type { LocalBackupStorageAdapter } from './localBackupStorage';

export const GOOGLE_DRIVE_BACKUP_SETTINGS_KEY = 'cyberdiary_google_drive_backup_meta_v1';

export type GoogleDriveAutoBackupInterval = 'daily' | '3days' | 'weekly' | 'idle-5min';

export interface GoogleDriveBackupPersistedSettings {
  autoBackupEnabled: boolean;
  autoBackupInterval: GoogleDriveAutoBackupInterval;
  lastBackupAt: string | null;
  lastBackupFormatted: string | null;
  lastBackupFileId: string | null;
  lastBackupFileName: string | null;
  lastBackupSize: number | null;
  folderId: string | null;
  userEmail: string | null;
}

export interface PendingDriveRestoreCandidate {
  fileId: string;
  fileName: string;
  createdTime: string;
  size: number;
  validated: CyberDiaryBackupValidationSuccess;
}

export type GoogleDriveBusyAction =
  | 'signing-in'
  | 'manual-backup'
  | 'auto-backup'
  | 'loading-list'
  | 'downloading-restore'
  | 'restoring'
  | 'deleting'
  | null;

export interface GoogleDriveBackupState {
  initialized: boolean;
  devicePlatform: CyberDiaryDevicePlatform;
  folderName: string;
  folderId: string | null;
  isConnected: boolean;
  hasValidToken: boolean;
  needsAuthForAutoBackup: boolean;
  userEmail: string | null;
  userDisplayName: string | null;
  autoBackupEnabled: boolean;
  autoBackupInterval: GoogleDriveAutoBackupInterval;
  lastBackupAt: string | null;
  lastBackupFormatted: string | null;
  lastBackupFileId: string | null;
  lastBackupFileName: string | null;
  lastBackupSize: number | null;
  backupFiles: DriveBackupFileEntry[];
  hasLoadedFiles: boolean;
  isBusy: boolean;
  busyAction: GoogleDriveBusyAction;
  isRestoring: boolean;
  pendingRestore: PendingDriveRestoreCandidate | null;
  restoreProgress: RestoreProgressState | null;
  pendingDeleteFile: DriveBackupFileEntry | null;
  lastError: string | null;
  lastNotice: string | null;
}

export interface GoogleDriveBackupDependencies {
  ensureAccessToken?: typeof ensureGoogleDriveAccessToken;
  getSilentAccessToken?: typeof getAccessToken;
  signInWithGoogle?: typeof googleSignIn;
  logoutGoogle?: typeof logout;
  invalidateToken?: typeof invalidateCachedAccessToken;
  initDriveAuth?: typeof initAuth;
  subscribeDriveAuth?: typeof subscribeGoogleDriveAuth;
  getAccountInfo?: () => { email?: string | null; displayName?: string | null } | null;
  ensureFolder?: typeof ensureCyberDiaryBackupFolder;
  uploadMultipart?: typeof uploadBackupJsonMultipart;
  listFiles?: typeof listDriveBackupFiles;
  downloadFile?: typeof downloadDriveBackupFileContent;
  deleteFile?: typeof deleteDriveBackupFile;
  subscribeAccountManager?: (listener: (state: ReturnType<ReturnType<typeof getGoogleAuthManager>['getState']>) => void) => () => void;
}

export interface GoogleDriveBackupManagerOptions {
  storageAdapter?: LocalBackupStorageAdapter;
  autoBackupDebounceMs?: number;
  appVersion?: string;
  installGlobalObservers?: boolean;
  onRestoreSuccess?: (fileName: string) => void;
  deps?: GoogleDriveBackupDependencies;
}

const APP_DATA_CHANGE_EVENTS = [
  LOCAL_BACKUP_DATA_CHANGED_EVENT,
  'omnis-diary-updated',
  'omnis-convenience-updated',
  'omnis_characters_changed',
  'omnis_character_image_changed',
  'omnis-ai-data-changed',
  'omnis-scraps-changed',
  'omnis_zone_images_changed',
];

let driveStorageObserverInstalled = false;
const driveStorageChangeCallbacks = new Set<(key: string) => void>();

function ensureDriveLocalStorageObserver(): void {
  if (
    driveStorageObserverInstalled ||
    typeof window === 'undefined' ||
    typeof Storage === 'undefined'
  ) {
    return;
  }
  try {
    const proto = Storage.prototype;
    const origSetItem = proto.setItem;
    const origRemoveItem = proto.removeItem;
    const origClear = proto.clear;

    proto.setItem = function patchedDriveSetItem(this: Storage, key: string, value: string) {
      let isLocal = false;
      let prevValue: string | null = null;
      try {
        isLocal = this === window.localStorage;
        if (isLocal) prevValue = this.getItem(key);
      } catch {}

      const result = origSetItem.call(this, key, value);

      if (
        isLocal &&
        key !== GOOGLE_DRIVE_BACKUP_SETTINGS_KEY &&
        !isBackupDirtyNotificationSuppressed() &&
        !shouldExcludeLocalStorageKey(key) &&
        prevValue !== String(value)
      ) {
        for (const cb of driveStorageChangeCallbacks) {
          try {
            cb(key);
          } catch {}
        }
      }
      return result;
    };

    proto.removeItem = function patchedDriveRemoveItem(this: Storage, key: string) {
      let isLocal = false;
      let hadKey = false;
      try {
        isLocal = this === window.localStorage;
        if (isLocal) hadKey = this.getItem(key) !== null;
      } catch {}

      const result = origRemoveItem.call(this, key);

      if (
        isLocal &&
        hadKey &&
        key !== GOOGLE_DRIVE_BACKUP_SETTINGS_KEY &&
        !isBackupDirtyNotificationSuppressed() &&
        !shouldExcludeLocalStorageKey(key)
      ) {
        for (const cb of driveStorageChangeCallbacks) {
          try {
            cb(key);
          } catch {}
        }
      }
      return result;
    };

    proto.clear = function patchedDriveClear(this: Storage) {
      let isLocal = false;
      try {
        isLocal = this === window.localStorage;
      } catch {}
      const result = origClear.call(this);
      if (isLocal && !isBackupDirtyNotificationSuppressed()) {
        for (const cb of driveStorageChangeCallbacks) {
          try {
            cb('*');
          } catch {}
        }
      }
      return result;
    };

    driveStorageObserverInstalled = true;
  } catch (err) {
    console.warn('[GoogleDriveBackup] Could not install localStorage observer:', err);
  }
}

function readPersistedDriveSettings(): GoogleDriveBackupPersistedSettings {
  const defaults: GoogleDriveBackupPersistedSettings = {
    autoBackupEnabled: false,
    autoBackupInterval: 'daily',
    lastBackupAt: null,
    lastBackupFormatted: null,
    lastBackupFileId: null,
    lastBackupFileName: null,
    lastBackupSize: null,
    folderId: null,
    userEmail: null,
  };
  if (!hasLocalStorage()) return defaults;
  try {
    const raw = localStorage.getItem(GOOGLE_DRIVE_BACKUP_SETTINGS_KEY);
    if (!raw) return defaults;
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object') return defaults;
    const rawInterval = parsed.autoBackupInterval;
    const autoBackupInterval: GoogleDriveAutoBackupInterval =
      rawInterval === '3days' || rawInterval === 'weekly' || rawInterval === 'idle-5min'
        ? rawInterval
        : 'daily';
    return {
      autoBackupEnabled: Boolean(parsed.autoBackupEnabled),
      autoBackupInterval,
      lastBackupAt: typeof parsed.lastBackupAt === 'string' ? parsed.lastBackupAt : null,
      lastBackupFormatted:
        typeof parsed.lastBackupFormatted === 'string' ? parsed.lastBackupFormatted : null,
      lastBackupFileId:
        typeof parsed.lastBackupFileId === 'string' ? parsed.lastBackupFileId : null,
      lastBackupFileName:
        typeof parsed.lastBackupFileName === 'string' ? parsed.lastBackupFileName : null,
      lastBackupSize: typeof parsed.lastBackupSize === 'number' ? parsed.lastBackupSize : null,
      folderId: typeof parsed.folderId === 'string' ? parsed.folderId : null,
      userEmail: typeof parsed.userEmail === 'string' ? parsed.userEmail : null,
    };
  } catch {
    return defaults;
  }
}

function writePersistedDriveSettings(settings: GoogleDriveBackupPersistedSettings): void {
  if (!hasLocalStorage()) return;
  runWithoutBackupDirtyNotification(() => {
    try {
      localStorage.setItem(GOOGLE_DRIVE_BACKUP_SETTINGS_KEY, JSON.stringify(settings));
    } catch (err) {
      console.warn('[GoogleDriveBackup] Could not persist Drive settings:', err);
    }
  });
}

function formatDiagnosticBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function estimateValueJsonSizeSafely(value: unknown, seen = new WeakSet<object>()): number {
  if (value === null || value === undefined) return 4;
  if (typeof value === 'string') return value.length + 2;
  if (typeof value === 'number' || typeof value === 'boolean') return String(value).length;
  if (typeof value !== 'object') return 8;
  if (seen.has(value)) return 4;
  seen.add(value);

  if (Array.isArray(value)) {
    let total = 2;
    for (let i = 0; i < value.length; i++) {
      total += estimateValueJsonSizeSafely(value[i], seen) + (i > 0 ? 1 : 0);
    }
    return total;
  }

  let total = 2;
  const entries = Object.entries(value as Record<string, unknown>);
  for (let i = 0; i < entries.length; i++) {
    const [k, v] = entries[i];
    if (v === undefined) continue;
    total += k.length + 3 + estimateValueJsonSizeSafely(v, seen) + (i > 0 ? 1 : 0);
  }
  return total;
}

function logBackupSegmentSizes(
  mode: 'manual' | 'auto',
  payload: Awaited<ReturnType<typeof collectCyberDiaryBackupPayload>>
): void {
  try {
    const idb = payload.data.indexedDB;
    const appData = idb.OmnisLoreDB?.appData || idb.appData || {};
    const appState =
      appData.app_state && typeof appData.app_state === 'object'
        ? (appData.app_state as Record<string, unknown>)
        : {};
    const images = idb.OmnisImageDB?.images || idb.images || {};
    const extraDbs = idb.extraDatabases || {};
    const local = payload.data.localStorage || {};

    // 1. 다이어리 세그먼트
    const diaryLocalBytes = typeof local.omnis_diary_entries_v1 === 'string' ? local.omnis_diary_entries_v1.length : 0;
    const diaryIdbDedicatedBytes = estimateValueJsonSizeSafely(appData.diary_entries_v1);
    const diaryAppStateBytes = estimateValueJsonSizeSafely(appState.diaryEntries);
    const diaryTotalUniqueBytes = diaryLocalBytes + diaryIdbDedicatedBytes + diaryAppStateBytes;

    // 2. 캔버스 · 사진첩 · 세계관 · 미디어슬라이드 세그먼트
    const canvasZoneBytes = estimateValueJsonSizeSafely(appState.zoneImages);
    const canvasGalleryBytes = estimateValueJsonSizeSafely(appState.galleryImages);
    const canvasMediaSlidesBytes = estimateValueJsonSizeSafely(appState.mediaSlides);
    const canvasMediaDashboardBytes = estimateValueJsonSizeSafely(appState.mediaDashboard);
    const loreEntriesBytes = estimateValueJsonSizeSafely(appState.loreEntries);
    const characterRecordsBytes = estimateValueJsonSizeSafely(appData.character_records);
    const loreAppDataTotalBytes = estimateValueJsonSizeSafely(appData);
    const canvasAndAppDataOtherBytes = Math.max(
      0,
      loreAppDataTotalBytes - diaryIdbDedicatedBytes - diaryAppStateBytes
    );

    // 3. OmnisImageDB 미디어 Blob (Base64 DataURL) 세그먼트
    let imageDbTotalBytes = 0;
    const imageTopItems: Array<{ key: string; bytes: number; formatted: string }> = [];
    for (const [k, v] of Object.entries(images)) {
      const sz = estimateValueJsonSizeSafely(v);
      imageDbTotalBytes += k.length + 3 + sz;
      imageTopItems.push({ key: k, bytes: sz, formatted: formatDiagnosticBytes(sz) });
    }
    imageTopItems.sort((a, b) => b.bytes - a.bytes);

    // 4. 외부 IndexedDB (CyberRabbitConvenienceHandleDB 등) 세그먼트
    let extraDbTotalBytes = 0;
    const extraDbBreakdown: Record<string, { bytes: number; formatted: string; stores: Record<string, string> }> = {};
    const extraTopItems: Array<{ path: string; bytes: number; formatted: string }> = [];
    for (const [dbName, stores] of Object.entries(extraDbs)) {
      let dbBytes = 0;
      const storeSummary: Record<string, string> = {};
      for (const [storeName, entries] of Object.entries(stores || {})) {
        let storeBytes = 0;
        for (const [entryKey, entryVal] of Object.entries(entries || {})) {
          const itemBytes = estimateValueJsonSizeSafely(entryVal);
          storeBytes += entryKey.length + 3 + itemBytes;
          extraTopItems.push({
            path: `${dbName}.${storeName}.${entryKey}`,
            bytes: itemBytes,
            formatted: formatDiagnosticBytes(itemBytes),
          });
        }
        dbBytes += storeBytes;
        storeSummary[storeName] = `${Object.keys(entries || {}).length}건 / ${formatDiagnosticBytes(storeBytes)}`;
      }
      extraDbTotalBytes += dbBytes;
      extraDbBreakdown[dbName] = {
        bytes: dbBytes,
        formatted: formatDiagnosticBytes(dbBytes),
        stores: storeSummary,
      };
    }
    extraTopItems.sort((a, b) => b.bytes - a.bytes);

    // 5. 설정 및 기타 localStorage 세그먼트
    let localTotalBytes = 0;
    const localTopKeys: Array<{ key: string; bytes: number; formatted: string }> = [];
    for (const [k, v] of Object.entries(local)) {
      const sz = typeof v === 'string' ? v.length : estimateValueJsonSizeSafely(v);
      localTotalBytes += k.length + 3 + sz;
      localTopKeys.push({ key: k, bytes: sz, formatted: formatDiagnosticBytes(sz) });
    }
    localTopKeys.sort((a, b) => b.bytes - a.bytes);
    const settingsOnlyLocalBytes = Math.max(0, localTotalBytes - diaryLocalBytes);

    // 6. 스키마 내 중복 참조 크기 계산 (OmnisLoreDB + OmnisImageDB 이중 포함분)
    const duplicatedPayloadBytes = loreAppDataTotalBytes + imageDbTotalBytes;
    const estimatedCompactTotalBytes =
      loreAppDataTotalBytes + imageDbTotalBytes + duplicatedPayloadBytes + extraDbTotalBytes + localTotalBytes;

    console.info(`[GoogleDriveBackup][Diagnostic] 백업 세그먼트별 용량 측정 (${mode})`, {
      segments: {
        diary: {
          bytes: diaryTotalUniqueBytes,
          formatted: formatDiagnosticBytes(diaryTotalUniqueBytes),
          detail: {
            localStorage: formatDiagnosticBytes(diaryLocalBytes),
            idbDedicated: formatDiagnosticBytes(diaryIdbDedicatedBytes),
            idbAppState: formatDiagnosticBytes(diaryAppStateBytes),
          },
        },
        canvasAndLoreAppData: {
          bytes: canvasAndAppDataOtherBytes,
          formatted: formatDiagnosticBytes(canvasAndAppDataOtherBytes),
          detail: {
            zoneImages: formatDiagnosticBytes(canvasZoneBytes),
            galleryImages: formatDiagnosticBytes(canvasGalleryBytes),
            mediaSlides: formatDiagnosticBytes(canvasMediaSlidesBytes),
            mediaDashboard: formatDiagnosticBytes(canvasMediaDashboardBytes),
            loreEntries: formatDiagnosticBytes(loreEntriesBytes),
            characterRecords: formatDiagnosticBytes(characterRecordsBytes),
          },
        },
        mediaBlobs_OmnisImageDB: {
          count: imageTopItems.length,
          bytes: imageDbTotalBytes,
          formatted: formatDiagnosticBytes(imageDbTotalBytes),
          top5: imageTopItems.slice(0, 5),
        },
        extraDatabases: {
          bytes: extraDbTotalBytes,
          formatted: formatDiagnosticBytes(extraDbTotalBytes),
          databases: extraDbBreakdown,
          top5: extraTopItems.slice(0, 5),
        },
        settingsAndLocalStorage: {
          totalBytes: localTotalBytes,
          totalFormatted: formatDiagnosticBytes(localTotalBytes),
          settingsExcludingDiaryFormatted: formatDiagnosticBytes(settingsOnlyLocalBytes),
          top10Keys: localTopKeys.slice(0, 10),
        },
      },
      totals: {
        duplicatedOverheadBytes: duplicatedPayloadBytes,
        duplicatedOverheadFormatted: formatDiagnosticBytes(duplicatedPayloadBytes),
        estimatedCompactJsonBytes: estimatedCompactTotalBytes,
        estimatedCompactJsonFormatted: formatDiagnosticBytes(estimatedCompactTotalBytes),
      },
    });
  } catch (diagErr) {
    console.warn('[GoogleDriveBackup][Diagnostic] 세그먼트 용량 측정 중 경고:', diagErr);
  }
}

function summarizeBackupPayloadForLog(
  payload: Awaited<ReturnType<typeof collectCyberDiaryBackupPayload>>,
  jsonContent: string
) {
  const loreKeys = Object.keys(payload.data.indexedDB.OmnisLoreDB?.appData || {});
  const imageKeys = Object.keys(payload.data.indexedDB.OmnisImageDB?.images || {});
  const extraDbNames = Object.keys(payload.data.indexedDB.extraDatabases || {});
  const localKeys = Object.keys(payload.data.localStorage || {});
  return {
    backupFormat: payload.backupFormat,
    backupVersion: payload.backupVersion,
    appVersion: payload.appVersion,
    devicePlatform: payload.devicePlatform,
    indexedDB: {
      OmnisLoreDBAppDataKeys: loreKeys.length,
      OmnisImageDBBlobCount: imageKeys.length,
      extraDatabases: extraDbNames,
    },
    localStorageKeyCount: localKeys.length,
    jsonBytes: jsonContent.length,
  };
}

export class GoogleDriveBackupManager {
  private storageAdapter?: LocalBackupStorageAdapter;
  private autoBackupDebounceMs: number;
  private appVersion?: string;
  private installGlobalObservers: boolean;
  private onRestoreSuccess?: (fileName: string) => void;
  private deps: Required<GoogleDriveBackupDependencies>;

  private listeners = new Set<(state: GoogleDriveBackupState) => void>();
  private state: GoogleDriveBackupState;
  private debounceTimer: ReturnType<typeof setTimeout> | null = null;
  private activeAutoUploadPromise: Promise<boolean> | null = null;
  private pendingAuthPromise: Promise<string | null> | null = null;
  private pendingAutoUpload = false;
  private cleanupFns: Array<() => void> = [];
  private disposed = false;

  constructor(options: GoogleDriveBackupManagerOptions = {}) {
    this.storageAdapter = options.storageAdapter;
    this.autoBackupDebounceMs = options.autoBackupDebounceMs ?? 15_000;
    this.appVersion = options.appVersion;
    this.installGlobalObservers = options.installGlobalObservers ?? true;
    this.onRestoreSuccess = options.onRestoreSuccess;
    this.deps = {
      ensureAccessToken: options.deps?.ensureAccessToken ?? ensureGoogleDriveAccessToken,
      getSilentAccessToken: options.deps?.getSilentAccessToken ?? getAccessToken,
      signInWithGoogle: options.deps?.signInWithGoogle ?? googleSignIn,
      logoutGoogle: options.deps?.logoutGoogle ?? logout,
      invalidateToken: options.deps?.invalidateToken ?? invalidateCachedAccessToken,
      initDriveAuth: options.deps?.initDriveAuth ?? initAuth,
      subscribeDriveAuth: options.deps?.subscribeDriveAuth ?? subscribeGoogleDriveAuth,
      getAccountInfo:
        options.deps?.getAccountInfo ??
        (() => {
          const acc = getCurrentGoogleAccountInfo();
          if (acc) return acc;
          return getCurrentGoogleUser();
        }),
      ensureFolder: options.deps?.ensureFolder ?? ensureCyberDiaryBackupFolder,
      uploadMultipart: options.deps?.uploadMultipart ?? uploadBackupJsonMultipart,
      listFiles: options.deps?.listFiles ?? listDriveBackupFiles,
      downloadFile: options.deps?.downloadFile ?? downloadDriveBackupFileContent,
      deleteFile: options.deps?.deleteFile ?? deleteDriveBackupFile,
      subscribeAccountManager:
        options.deps?.subscribeAccountManager ??
        ((listener) => getGoogleAuthManager().subscribe(listener)),
    };

    const persisted = readPersistedDriveSettings();
    this.state = {
      initialized: false,
      devicePlatform: detectCyberDiaryDevicePlatform(),
      folderName: CYBER_DIARY_DRIVE_FOLDER_NAME,
      folderId: persisted.folderId,
      isConnected: false,
      hasValidToken: false,
      needsAuthForAutoBackup: false,
      userEmail: persisted.userEmail,
      userDisplayName: null,
      autoBackupEnabled: persisted.autoBackupEnabled,
      autoBackupInterval: persisted.autoBackupInterval,
      lastBackupAt: persisted.lastBackupAt,
      lastBackupFormatted:
        persisted.lastBackupFormatted ||
        (persisted.lastBackupAt ? formatBackupCompletionTime(persisted.lastBackupAt) : null),
      lastBackupFileId: persisted.lastBackupFileId,
      lastBackupFileName: persisted.lastBackupFileName,
      lastBackupSize: persisted.lastBackupSize,
      backupFiles: [],
      hasLoadedFiles: false,
      isBusy: false,
      busyAction: null,
      isRestoring: false,
      pendingRestore: null,
      restoreProgress: null,
      pendingDeleteFile: null,
      lastError: null,
      lastNotice: null,
    };
  }

  getState(): GoogleDriveBackupState {
    return this.state;
  }

  configureHandlers(handlers: { onRestoreSuccess?: (fileName: string) => void }): void {
    if ('onRestoreSuccess' in handlers) {
      this.onRestoreSuccess = handlers.onRestoreSuccess;
    }
  }

  subscribe(listener: (state: GoogleDriveBackupState) => void): () => void {
    this.listeners.add(listener);
    listener(this.state);
    return () => {
      this.listeners.delete(listener);
    };
  }

  private setState(patch: Partial<GoogleDriveBackupState>): void {
    this.state = { ...this.state, ...patch };
    for (const listener of this.listeners) {
      try {
        listener(this.state);
      } catch (err) {
        console.warn('[GoogleDriveBackup] Listener error:', err);
      }
    }
  }

  private syncPersistedSettings(): void {
    writePersistedDriveSettings({
      autoBackupEnabled: this.state.autoBackupEnabled,
      autoBackupInterval: this.state.autoBackupInterval,
      lastBackupAt: this.state.lastBackupAt,
      lastBackupFormatted: this.state.lastBackupFormatted,
      lastBackupFileId: this.state.lastBackupFileId,
      lastBackupFileName: this.state.lastBackupFileName,
      lastBackupSize: this.state.lastBackupSize,
      folderId: this.state.folderId,
      userEmail: this.state.userEmail,
    });
  }

  /**
   * Initializes the manager on app startup.
   * NEVER triggers a Google Sign-In popup on startup (Constraint 3).
   */
  initialize(): GoogleDriveBackupState {
    if (this.disposed || this.state.initialized) return this.state;

    console.info('[GoogleDriveBackup] Initializing manager (non-interactive)', {
      devicePlatform: this.state.devicePlatform,
      folderName: this.state.folderName,
      autoBackupEnabled: this.state.autoBackupEnabled,
      hasSavedFolderId: Boolean(this.state.folderId),
      lastBackupFormatted: this.state.lastBackupFormatted,
    });

    const unsubAuth = this.deps.initDriveAuth();
    if (typeof unsubAuth === 'function') {
      this.cleanupFns.push(unsubAuth);
    }

    const unsubTokenState = this.deps.subscribeDriveAuth((snap) => {
      const accountOrUser = snap.account || snap.user || this.deps.getAccountInfo();
      const signedOutExplicitly = !accountOrUser && !snap.hasValidToken && this.state.isConnected;
      const nextEmail = signedOutExplicitly ? null : (accountOrUser?.email || this.state.userEmail);
      const nextName = signedOutExplicitly
        ? null
        : (accountOrUser?.displayName || this.state.userDisplayName);
      this.setState({
        isConnected: Boolean(accountOrUser || snap.hasValidToken),
        hasValidToken: snap.hasValidToken,
        userEmail: nextEmail,
        userDisplayName: nextName,
        needsAuthForAutoBackup: this.state.autoBackupEnabled && !snap.hasValidToken,
      });
      if (accountOrUser?.email) {
        this.syncPersistedSettings();
      }
    });
    this.cleanupFns.push(unsubTokenState);

    if (this.installGlobalObservers) {
      const unsubAccountManager = this.deps.subscribeAccountManager((authState) => {
        if (this.disposed) return;
        if (authState.status === 'disconnected') {
          const wasConnected = this.state.isConnected || Boolean(this.state.userEmail);
          this.setState({
            isConnected: false,
            hasValidToken: false,
            needsAuthForAutoBackup: this.state.autoBackupEnabled,
            userEmail: null,
            userDisplayName: null,
          });
          if (wasConnected) {
            this.syncPersistedSettings();
          }
          return;
        }
        if (authState.account) {
          const emailChanged =
            Boolean(authState.account.email) && authState.account.email !== this.state.userEmail;
          const nextHasValidToken =
            authState.status === 'connected' && !authState.needsReauth
              ? true
              : authState.status === 'reauth-required'
              ? false
              : this.state.hasValidToken;
          this.setState({
            isConnected: true,
            hasValidToken: nextHasValidToken,
            needsAuthForAutoBackup: this.state.autoBackupEnabled && !nextHasValidToken,
            userEmail: authState.account.email || this.state.userEmail,
            userDisplayName: authState.account.displayName || this.state.userDisplayName,
          });
          if (emailChanged) {
            this.syncPersistedSettings();
          }
        }
      });
      this.cleanupFns.push(unsubAccountManager);

      // Silently check for an already-valid in-memory or encrypted-vault token (never shows a login popup).
      void this.getCachedTokenSilently().then((token) => {
        if (token && !this.disposed) {
          void this.checkOverdueAutoBackup();
        }
      });

      this.attachDataObservers();
    }

    this.setState({ initialized: true });
    return this.state;
  }

  /**
   * Checks for an existing valid OAuth2 access token without opening any login popup.
   * Safe to call on app startup and during background auto-backup.
   */
  async getCachedTokenSilently(): Promise<string | null> {
    if (this.disposed) return null;
    try {
      const silentToken = await this.deps.getSilentAccessToken();
      if (this.disposed) return null;
      if (silentToken) {
        const acc = this.deps.getAccountInfo();
        this.setState({
          isConnected: true,
          hasValidToken: true,
          needsAuthForAutoBackup: false,
          userEmail: acc?.email || this.state.userEmail,
          userDisplayName: acc?.displayName || this.state.userDisplayName,
        });
        return silentToken;
      }
      return null;
    } catch {
      return null;
    }
  }

  /**
   * Central OAuth2 token resolver with single-flight deduplication:
   * - `interactive: false`: Strictly reuses valid existing tokens; NEVER opens a login popup.
   * - `interactive: true`: Reuses valid existing tokens first, and initiates OAuth2 sign-in only when missing/expired.
   */
  async resolveOAuthAccessToken(options: { interactive: boolean }): Promise<string | null> {
    if (this.disposed) return null;

    if (!options.interactive) {
      const silent = await this.getCachedTokenSilently();
      if (silent) {
        console.info('[GoogleDriveBackup] Auth check (silent): reusing cached OAuth2 token', {
          email: this.state.userEmail,
        });
        return silent;
      }
      const nonInteractive = await this.deps.ensureAccessToken({ interactive: false });
      if (nonInteractive) {
        const acc = this.deps.getAccountInfo();
        this.setState({
          isConnected: true,
          hasValidToken: true,
          needsAuthForAutoBackup: false,
          userEmail: acc?.email || this.state.userEmail,
          userDisplayName: acc?.displayName || this.state.userDisplayName,
        });
        console.info('[GoogleDriveBackup] Auth check (silent): restored existing OAuth2 token', {
          email: acc?.email || this.state.userEmail,
        });
      } else {
        console.info('[GoogleDriveBackup] Auth check (silent): no cached token available');
      }
      return nonInteractive;
    }

    const existing = await this.getCachedTokenSilently();
    if (existing) {
      console.info('[GoogleDriveBackup] Auth check (interactive): reusing valid cached OAuth2 token', {
        email: this.state.userEmail,
      });
      return existing;
    }

    if (this.pendingAuthPromise) {
      console.info('[GoogleDriveBackup] Auth check: awaiting in-flight OAuth2 sign-in request');
      return this.pendingAuthPromise;
    }

    console.info('[GoogleDriveBackup] Auth check: requesting interactive OAuth2 sign-in');
    this.pendingAuthPromise = (async () => {
      const token = await this.deps.ensureAccessToken({ interactive: true });
      if (token && !this.disposed) {
        const acc = this.deps.getAccountInfo();
        this.setState({
          isConnected: true,
          hasValidToken: true,
          needsAuthForAutoBackup: false,
          userEmail: acc?.email || this.state.userEmail,
          userDisplayName: acc?.displayName || this.state.userDisplayName,
        });
        console.info('[GoogleDriveBackup] Interactive OAuth2 authentication succeeded', {
          email: acc?.email || this.state.userEmail,
        });
      } else {
        console.warn('[GoogleDriveBackup] Interactive OAuth2 authentication did not yield a token');
      }
      return token;
    })().finally(() => {
      this.pendingAuthPromise = null;
    });

    return this.pendingAuthPromise;
  }

  /**
   * Clears any stale cached OAuth2 access token and marks auto-backup auth as needed when enabled.
   */
  invalidateTokenSession(): void {
    this.deps.invalidateToken();
    this.setState({
      hasValidToken: false,
      needsAuthForAutoBackup: this.state.autoBackupEnabled,
    });
  }

  private attachDataObservers(): void {
    if (typeof window === 'undefined') return;

    ensureDriveLocalStorageObserver();
    const onLocalStorageChanged = () => {
      this.notifyDataChanged();
    };
    driveStorageChangeCallbacks.add(onLocalStorageChanged);
    this.cleanupFns.push(() => driveStorageChangeCallbacks.delete(onLocalStorageChanged));

    const onDataChange = () => {
      if (!isBackupDirtyNotificationSuppressed()) {
        this.notifyDataChanged();
      }
    };

    for (const eventName of APP_DATA_CHANGE_EVENTS) {
      window.addEventListener(eventName, onDataChange);
      this.cleanupFns.push(() => window.removeEventListener(eventName, onDataChange));
    }

    const onCrossTabStorage = (e: StorageEvent) => {
      if (
        e.storageArea === window.localStorage &&
        e.key &&
        e.key !== GOOGLE_DRIVE_BACKUP_SETTINGS_KEY &&
        !shouldExcludeLocalStorageKey(e.key)
      ) {
        this.notifyDataChanged();
      }
    };
    window.addEventListener('storage', onCrossTabStorage);
    this.cleanupFns.push(() => window.removeEventListener('storage', onCrossTabStorage));

    const flushPendingDebounce = () => {
      if (this.debounceTimer && this.state.autoBackupEnabled && !this.state.isRestoring) {
        clearTimeout(this.debounceTimer);
        this.debounceTimer = null;
        void this.runAutoBackupIfAuthenticated();
      }
    };

    const onVisibilityChange = () => {
      if (typeof document !== 'undefined' && document.hidden) {
        flushPendingDebounce();
      }
    };
    if (typeof document !== 'undefined') {
      document.addEventListener('visibilitychange', onVisibilityChange);
      this.cleanupFns.push(() =>
        document.removeEventListener('visibilitychange', onVisibilityChange)
      );
    }

    window.addEventListener('pagehide', flushPendingDebounce);
    this.cleanupFns.push(() => window.removeEventListener('pagehide', flushPendingDebounce));
  }

  dispose(): void {
    this.disposed = true;
    if (this.debounceTimer) {
      clearTimeout(this.debounceTimer);
      this.debounceTimer = null;
    }
    for (const fn of this.cleanupFns) {
      try {
        fn();
      } catch {}
    }
    this.cleanupFns = [];
  }

  /**
   * Returns true if an interval-based auto-backup (`daily`, `3days`, `weekly`) is enabled and due.
   */
  isIntervalBackupDue(nowMs: number = Date.now()): boolean {
    if (!this.state.autoBackupEnabled || this.state.autoBackupInterval === 'idle-5min') {
      return false;
    }
    if (!this.state.lastBackupAt) return true;
    const lastTime = new Date(this.state.lastBackupAt).getTime();
    if (Number.isNaN(lastTime)) return true;

    let requiredMs = 24 * 60 * 60 * 1000;
    if (this.state.autoBackupInterval === '3days') {
      requiredMs = 3 * 24 * 60 * 60 * 1000;
    } else if (this.state.autoBackupInterval === 'weekly') {
      requiredMs = 7 * 24 * 60 * 60 * 1000;
    }
    return nowMs - lastTime >= requiredMs;
  }

  /**
   * Silently executes an overdue interval-based auto-backup if enabled and a cached token is available.
   * Never triggers an interactive login popup.
   */
  async checkOverdueAutoBackup(): Promise<boolean> {
    if (this.disposed || this.state.isRestoring || this.state.isBusy) return false;
    if (!this.isIntervalBackupDue()) return false;
    return this.runAutoBackupIfAuthenticated();
  }

  /**
   * Triggered when diary/canvas/localStorage data changes.
   * If Auto Backup is ON, checks whether the configured interval (daily, 3days, weekly, idle-5min) has elapsed
   * since the last backup before scheduling or triggering a cloud upload.
   * For 'idle-5min' mode, resets the 5-minute inactivity timer on every data change.
   */
  notifyDataChanged(): void {
    if (this.disposed || this.state.isRestoring) return;
    if (!this.state.autoBackupEnabled) return;

    const isIdle5Min = this.state.autoBackupInterval === 'idle-5min';

    // For interval-based modes (daily, 3days, weekly), check if interval elapsed since last backup time
    if (!isIdle5Min && !this.isIntervalBackupDue()) {
      const lastTime = this.state.lastBackupAt ? new Date(this.state.lastBackupAt).getTime() : 0;
      const elapsedMs = Date.now() - lastTime;
      const requiredMs =
        this.state.autoBackupInterval === '3days'
          ? 3 * 24 * 60 * 60 * 1000
          : this.state.autoBackupInterval === 'weekly'
          ? 7 * 24 * 60 * 60 * 1000
          : 24 * 60 * 60 * 1000;
      console.info('[GoogleDriveBackup] Auto-backup change detected but interval has not elapsed yet', {
        interval: this.state.autoBackupInterval,
        elapsedHours: Math.round(elapsedMs / (1000 * 60 * 60)),
        requiredHours: Math.round(requiredMs / (1000 * 60 * 60)),
      });
      return;
    }

    if (this.debounceTimer) {
      clearTimeout(this.debounceTimer);
    }

    // 5 minutes for idle-5min, otherwise default debounceMs (e.g. 15s)
    const effectiveDebounceMs = isIdle5Min ? 5 * 60 * 1000 : this.autoBackupDebounceMs;

    console.info(
      isIdle5Min
        ? '[GoogleDriveBackup] Real-time change detected: resetting 5-minute inactivity timer'
        : '[GoogleDriveBackup] Change detected: scheduling debounced auto-backup',
      { interval: this.state.autoBackupInterval, debounceMs: effectiveDebounceMs }
    );

    this.debounceTimer = setTimeout(() => {
      this.debounceTimer = null;
      console.info('[GoogleDriveBackup] Inactivity period reached (no changes for 5 min): triggering auto-backup');
      void this.runAutoBackupIfAuthenticated();
    }, effectiveDebounceMs);
  }

  /**
   * Explicitly connects Google account (or switches account) via user button click.
   */
  async signInWithGoogle(options?: { forceAccountSelect?: boolean }): Promise<boolean> {
    if (this.state.isBusy) return false;
    this.setState({
      isBusy: true,
      busyAction: 'signing-in',
      lastError: null,
      lastNotice: null,
    });

    try {
      const result = await this.deps.signInWithGoogle(options);
      if (!result?.accessToken) {
        this.setState({
          isBusy: false,
          busyAction: null,
          lastError: 'Google Drive 액세스 토큰을 가져오지 못했어요.',
        });
        return false;
      }

      const currentUser = result.account || result.user || this.deps.getAccountInfo();
      this.setState({
        isConnected: true,
        hasValidToken: true,
        needsAuthForAutoBackup: false,
        userEmail: currentUser?.email || this.state.userEmail,
        userDisplayName: currentUser?.displayName || this.state.userDisplayName,
        isBusy: false,
        busyAction: null,
        lastNotice: currentUser?.email
          ? `Google 계정(${currentUser.email})이 Google Drive 백업에 연결되었어요.`
          : 'Google Drive 백업 인증이 완료되었어요.',
      });
      this.syncPersistedSettings();

      // Refresh backup file list automatically once connected
      void this.refreshBackupFileList();
      return true;
    } catch (err: any) {
      this.setState({
        isBusy: false,
        busyAction: null,
        lastError: err?.message || 'Google 로그인 중 오류가 발생했어요.',
      });
      return false;
    }
  }

  async signOutGoogle(): Promise<void> {
    if (this.state.isBusy) return;
    if (this.debounceTimer) {
      clearTimeout(this.debounceTimer);
      this.debounceTimer = null;
    }
    await this.deps.logoutGoogle();
    this.setState({
      isConnected: false,
      hasValidToken: false,
      needsAuthForAutoBackup: this.state.autoBackupEnabled,
      userEmail: null,
      userDisplayName: null,
      folderId: null,
      backupFiles: [],
      hasLoadedFiles: false,
      lastNotice: 'Google Drive 계정 연결을 해제했어요.',
      lastError: null,
    });
    this.syncPersistedSettings();
  }

  /**
   * ① Manual Backup: [Google Drive에 지금 백업]
   * Verify auth -> Collect all data -> Create JSON -> Multipart upload to `CyberDiary Backup` folder ->
   * Verify uploaded File ID -> Update completion timestamp (`YYYY.MM.DD HH:mm`) only on verified success.
   */
  async performManualBackup(): Promise<boolean> {
    if (this.state.isBusy || this.state.isRestoring) {
      console.warn('[GoogleDriveBackup] Manual backup skipped: manager is busy or restoring', {
        busyAction: this.state.busyAction,
        isRestoring: this.state.isRestoring,
      });
      return false;
    }

    console.info('[GoogleDriveBackup] Starting manual backup to Google Drive', {
      folderName: CYBER_DIARY_DRIVE_FOLDER_NAME,
      devicePlatform: this.state.devicePlatform,
    });

    this.setState({
      isBusy: true,
      busyAction: 'manual-backup',
      lastError: null,
      lastNotice: null,
    });

    try {
      let accessToken = await this.resolveOAuthAccessToken({ interactive: true });
      if (!accessToken) {
        console.warn('[GoogleDriveBackup] Manual backup aborted: Google Drive authentication incomplete');
        this.setState({
          isBusy: false,
          busyAction: null,
          lastError: 'Google Drive 인증이 완료되지 않아 백업을 중단했어요.',
        });
        return false;
      }

      const now = new Date();
      console.info('[GoogleDriveBackup] Collecting IndexedDB & localStorage data for backup...');
      const payload = await collectCyberDiaryBackupPayload({
        appVersion: this.appVersion ?? getCurrentAppVersion(),
        devicePlatform: this.state.devicePlatform,
        adapter: this.storageAdapter,
      });
      logBackupSegmentSizes('manual', payload);
      const jsonContent = JSON.stringify(payload, null, 2);
      const fileName = formatCyberDiaryDriveFileName(now);

      console.info('[GoogleDriveBackup] Collected backup payload summary', {
        fileName,
        ...summarizeBackupPayloadForLog(payload, jsonContent),
      });

      let uploaded;
      let folderId = this.state.folderId;

      try {
        folderId = await this.deps.ensureFolder(accessToken, CYBER_DIARY_DRIVE_FOLDER_NAME);
        uploaded = await this.deps.uploadMultipart({
          accessToken,
          folderId,
          fileName,
          jsonContent,
        });
      } catch (err) {
        if (err instanceof GoogleDriveAuthError) {
          console.warn('[GoogleDriveBackup] Drive API auth error during upload, refreshing token and retrying');
          this.invalidateTokenSession();
          accessToken = await this.resolveOAuthAccessToken({ interactive: true });
          if (!accessToken) throw err;
          folderId = await this.deps.ensureFolder(accessToken, CYBER_DIARY_DRIVE_FOLDER_NAME);
          uploaded = await this.deps.uploadMultipart({
            accessToken,
            folderId,
            fileName,
            jsonContent,
          });
        } else {
          throw err;
        }
      }

      if (!uploaded?.id) {
        throw new Error('Google Drive 업로드 응답에서 파일 ID를 검증하지 못했어요.');
      }

      const completedIso = uploaded.createdTime || now.toISOString();
      const formattedTime = formatBackupCompletionTime(completedIso);
      const currentUser = this.deps.getAccountInfo();

      const newFileEntry: DriveBackupFileEntry = {
        id: uploaded.id,
        name: uploaded.name || fileName,
        size: uploaded.size,
        createdTime: completedIso,
        modifiedTime: completedIso,
        mimeType: 'application/json',
      };

      const updatedList = [
        newFileEntry,
        ...this.state.backupFiles.filter((f) => f.id !== newFileEntry.id),
      ];

      this.setState({
        isBusy: false,
        busyAction: null,
        isConnected: true,
        hasValidToken: true,
        needsAuthForAutoBackup: false,
        userEmail: currentUser?.email || this.state.userEmail,
        userDisplayName: currentUser?.displayName || this.state.userDisplayName,
        folderId,
        lastBackupAt: completedIso,
        lastBackupFormatted: formattedTime,
        lastBackupFileId: uploaded.id,
        lastBackupFileName: uploaded.name || fileName,
        lastBackupSize: uploaded.size,
        backupFiles: updatedList,
        hasLoadedFiles: true,
        lastError: null,
        lastNotice: `Google Drive「${CYBER_DIARY_DRIVE_FOLDER_NAME}」폴더에 백업 파일(${uploaded.name})을 안전하게 업로드하고 검증했어요. (${formattedTime})`,
      });
      this.syncPersistedSettings();

      console.info('[GoogleDriveBackup] Manual backup completed and verified', {
        folderName: CYBER_DIARY_DRIVE_FOLDER_NAME,
        folderId,
        fileId: uploaded.id,
        fileName: uploaded.name || fileName,
        size: uploaded.size,
        completedAt: formattedTime,
      });
      return true;
    } catch (err: any) {
      console.error('[GoogleDriveBackup] Manual backup failed:', err);
      this.setState({
        isBusy: false,
        busyAction: null,
        lastError: err?.message || 'Google Drive 수동 백업 중 오류가 발생했어요.',
      });
      return false;
    }
  }

  /**
   * Sets the auto backup interval (daily, 3days, weekly) and persists it.
   */
  async setAutoBackupInterval(interval: GoogleDriveAutoBackupInterval): Promise<void> {
    if (this.state.autoBackupInterval === interval) return;
    console.info('[GoogleDriveBackup] Setting auto backup interval', { interval });
    this.setState({
      autoBackupInterval: interval,
      lastNotice: `자동 백업 주기가 [${
        interval === 'daily'
          ? '매일'
          : interval === '3days'
          ? '3일마다'
          : interval === 'weekly'
          ? '일주일마다'
          : '실시간 변경 (5분 무활동 시)'
      }]로 설정되었어요.`,
    });
    this.syncPersistedSettings();
  }

  /**
   * Settings Test Action: explicitly verifies & logs local IndexedDB backup flow to `'CyberDiary Backup'` folder.
   */
  async runIndexedDbBackupTest(): Promise<boolean> {
    console.info('[GoogleDriveBackup][Test] Running IndexedDB -> Google Drive backup test', {
      targetFolder: CYBER_DIARY_DRIVE_FOLDER_NAME,
      devicePlatform: this.state.devicePlatform,
    });
    const ok = await this.performManualBackup();
    const after = this.getState();
    if (ok) {
      console.info('[GoogleDriveBackup][Test] IndexedDB backup test PASSED', {
        folderName: after.folderName,
        folderId: after.folderId,
        fileId: after.lastBackupFileId,
        fileName: after.lastBackupFileName,
        size: after.lastBackupSize,
        completedAt: after.lastBackupFormatted,
      });
    } else {
      console.warn('[GoogleDriveBackup][Test] IndexedDB backup test FAILED', {
        error: after.lastError,
      });
    }
    return ok;
  }

  /**
   * ② Auto Backup Toggle: [자동 백업 ON/OFF]
   * When toggled ON, verifies/requests auth and immediately performs or enables automatic backup.
   */
  async setAutoBackupEnabled(enabled: boolean): Promise<boolean> {
    if (this.state.isBusy || this.state.isRestoring) return false;

    if (!enabled) {
      if (this.debounceTimer) {
        clearTimeout(this.debounceTimer);
        this.debounceTimer = null;
      }
      this.pendingAutoUpload = false;
      this.setState({
        autoBackupEnabled: false,
        needsAuthForAutoBackup: false,
        lastNotice: 'Google Drive 자동 백업을 해제했어요.',
        lastError: null,
      });
      this.syncPersistedSettings();
      return true;
    }

    // Enabling Auto Backup: verify auth token (reuse valid token or prompt sign-in)
    try {
      const token = await this.resolveOAuthAccessToken({ interactive: true });
      if (!token) {
        this.setState({
          autoBackupEnabled: false,
          needsAuthForAutoBackup: false,
          lastError: '자동 백업을 켜려면 Google Drive 계정 인증이 필요해요.',
        });
        return false;
      }

      const currentUser = this.deps.getAccountInfo();
      this.setState({
        autoBackupEnabled: true,
        isConnected: true,
        hasValidToken: true,
        needsAuthForAutoBackup: false,
        userEmail: currentUser?.email || this.state.userEmail,
        userDisplayName: currentUser?.displayName || this.state.userDisplayName,
        lastError: null,
        lastNotice: 'Google Drive 자동 백업이 켜졌어요. 현재 데이터를 즉시 백업합니다…',
      });
      this.syncPersistedSettings();

      // Perform immediate backup upon turning ON auto-backup
      await this.runAutoBackupIfAuthenticated();
      return true;
    } catch (err: any) {
      this.setState({
        autoBackupEnabled: false,
        needsAuthForAutoBackup: false,
        lastError: err?.message || 'Google Drive 인증이 취소되어 자동 백업을 켜지 못했어요.',
      });
      this.syncPersistedSettings();
      return false;
    }
  }

  /**
   * Runs a background automatic backup if Auto Backup is ON and a valid token is available.
   * Never pops up an unprompted login window if no token is cached; instead flags `needsAuthForAutoBackup`.
   */
  async runAutoBackupIfAuthenticated(): Promise<boolean> {
    if (this.disposed || this.state.isRestoring || !this.state.autoBackupEnabled) {
      return false;
    }

    if (this.activeAutoUploadPromise) {
      this.pendingAutoUpload = true;
      return this.activeAutoUploadPromise;
    }

    const executeLoop = async (): Promise<boolean> => {
      let lastOk = false;
      do {
        this.pendingAutoUpload = false;
        if (this.disposed || !this.state.autoBackupEnabled) break;

        console.info('[GoogleDriveBackup] Auto-backup check starting (non-interactive)');
        const accessToken = await this.resolveOAuthAccessToken({ interactive: false });
        if (!accessToken) {
          console.warn('[GoogleDriveBackup] Auto-backup deferred: no cached token available (no popup shown)');
          this.setState({
            hasValidToken: false,
            needsAuthForAutoBackup: true,
          });
          break;
        }

        this.setState({
          isBusy: true,
          busyAction: 'auto-backup',
          lastError: null,
        });

        try {
          const now = new Date();
          const payload = await collectCyberDiaryBackupPayload({
            appVersion: this.appVersion ?? getCurrentAppVersion(),
            devicePlatform: this.state.devicePlatform,
            adapter: this.storageAdapter,
          });
          logBackupSegmentSizes('auto', payload);
          const jsonContent = JSON.stringify(payload, null, 2);
          const fileName = formatCyberDiaryDriveFileName(now);

          console.info('[GoogleDriveBackup] Auto-backup payload ready', {
            fileName,
            ...summarizeBackupPayloadForLog(payload, jsonContent),
          });

          const folderId = await this.deps.ensureFolder(
            accessToken,
            CYBER_DIARY_DRIVE_FOLDER_NAME
          );
          const uploaded = await this.deps.uploadMultipart({
            accessToken,
            folderId,
            fileName,
            jsonContent,
          });

          if (!uploaded?.id) {
            throw new Error('자동 백업 업로드 파일 ID 검증 실패');
          }

          const completedIso = uploaded.createdTime || now.toISOString();
          const formattedTime = formatBackupCompletionTime(completedIso);
          const newFileEntry: DriveBackupFileEntry = {
            id: uploaded.id,
            name: uploaded.name || fileName,
            size: uploaded.size,
            createdTime: completedIso,
            modifiedTime: completedIso,
            mimeType: 'application/json',
          };

          this.setState({
            isBusy: false,
            busyAction: null,
            folderId,
            hasValidToken: true,
            needsAuthForAutoBackup: false,
            lastBackupAt: completedIso,
            lastBackupFormatted: formattedTime,
            lastBackupFileId: uploaded.id,
            lastBackupFileName: uploaded.name || fileName,
            lastBackupSize: uploaded.size,
            backupFiles: [
              newFileEntry,
              ...this.state.backupFiles.filter((f) => f.id !== newFileEntry.id),
            ],
            hasLoadedFiles: true,
            lastError: null,
            lastNotice: `자동 백업 완료: ${uploaded.name} (${formattedTime})`,
          });
          this.syncPersistedSettings();
          console.info('[GoogleDriveBackup] Auto-backup completed and verified', {
            folderId,
            fileId: uploaded.id,
            fileName: uploaded.name || fileName,
            completedAt: formattedTime,
          });
          lastOk = true;
        } catch (err: any) {
          console.error('[GoogleDriveBackup] Auto-backup failed:', err);
          if (err instanceof GoogleDriveAuthError) {
            this.deps.invalidateToken();
            this.setState({
              isBusy: false,
              busyAction: null,
              hasValidToken: false,
              needsAuthForAutoBackup: true,
              lastError:
                'Google Drive 인증 세션이 만료되었어요. [인증 재연결] 또는 [지금 백업]을 눌러 토큰을 갱신해 주세요.',
            });
          } else {
            this.setState({
              isBusy: false,
              busyAction: null,
              lastError: err?.message || 'Google Drive 자동 백업 중 오류가 발생했어요.',
            });
          }
          lastOk = false;
          break;
        }
      } while (this.pendingAutoUpload && !this.disposed);

      return lastOk;
    };

    this.activeAutoUploadPromise = executeLoop().finally(() => {
      this.activeAutoUploadPromise = null;
    });
    return this.activeAutoUploadPromise;
  }

  /**
   * Lists backup files from the `CyberDiary Backup` folder in Google Drive.
   */
  async refreshBackupFileList(): Promise<DriveBackupFileEntry[]> {
    if (this.state.isBusy || this.state.isRestoring) return this.state.backupFiles;

    this.setState({
      isBusy: true,
      busyAction: 'loading-list',
      lastError: null,
    });

    try {
      let accessToken = await this.resolveOAuthAccessToken({ interactive: true });
      if (!accessToken) {
        this.setState({
          isBusy: false,
          busyAction: null,
          lastError: 'Google Drive 인증 후 백업 목록을 조회할 수 있어요.',
        });
        return [];
      }

      let result;
      try {
        result = await this.deps.listFiles(accessToken);
      } catch (err) {
        if (err instanceof GoogleDriveAuthError) {
          this.invalidateTokenSession();
          accessToken = await this.resolveOAuthAccessToken({ interactive: true });
          if (!accessToken) throw err;
          result = await this.deps.listFiles(accessToken);
        } else {
          throw err;
        }
      }

      const currentUser = this.deps.getAccountInfo();
      this.setState({
        isBusy: false,
        busyAction: null,
        isConnected: true,
        hasValidToken: true,
        needsAuthForAutoBackup: false,
        userEmail: currentUser?.email || this.state.userEmail,
        userDisplayName: currentUser?.displayName || this.state.userDisplayName,
        folderId: result.folderId,
        backupFiles: result.files,
        hasLoadedFiles: true,
        lastError: null,
      });
      this.syncPersistedSettings();
      return result.files;
    } catch (err: any) {
      this.setState({
        isBusy: false,
        busyAction: null,
        lastError: err?.message || 'Google Drive 백업 파일 목록을 불러오지 못했어요.',
      });
      return [];
    }
  }

  private async yieldForUiPaint(): Promise<void> {
    if (typeof window !== 'undefined' && typeof window.requestAnimationFrame === 'function') {
      await new Promise<void>((resolve) => {
        const timer = setTimeout(resolve, 24);
        window.requestAnimationFrame(() => {
          clearTimeout(timer);
          setTimeout(resolve, 0);
        });
      });
      return;
    }
    await new Promise<void>((resolve) => setTimeout(resolve, 0));
  }

  /**
   * Downloads and validates a chosen Google Drive backup file (or the latest backup file if none passed),
   * preparing a confirmation modal before mutating local data.
   */
  async prepareRestoreFromDriveFile(
    targetFile?: DriveBackupFileEntry
  ): Promise<PendingDriveRestoreCandidate | null> {
    if (this.state.isBusy || this.state.isRestoring) return null;

    console.info('[GoogleDriveBackup] Starting Drive restore preparation', {
      targetFileId: targetFile?.id || '(latest)',
      targetFileName: targetFile?.name || '(latest)',
    });

    this.setState({
      isBusy: true,
      busyAction: 'downloading-restore',
      lastError: null,
      lastNotice: null,
      pendingRestore: null,
      restoreProgress: {
        stage: 'reading',
        percent: 15,
        fileName: targetFile?.name,
        detail: 'Google Drive에서 백업 파일을 다운로드하고 있어요…',
      },
    });

    try {
      let accessToken = await this.resolveOAuthAccessToken({ interactive: true });
      if (!accessToken) {
        console.warn('[GoogleDriveBackup] Restore preparation aborted: auth incomplete');
        this.setState({
          isBusy: false,
          busyAction: null,
          restoreProgress: null,
          lastError: 'Google Drive 인증이 완료되지 않았어요.',
        });
        return null;
      }

      let fileToDownload = targetFile;
      if (!fileToDownload) {
        console.info('[GoogleDriveBackup] Listing backup files to locate latest backup');
        let listed;
        try {
          listed = await this.deps.listFiles(accessToken);
        } catch (err) {
          if (err instanceof GoogleDriveAuthError) {
            this.invalidateTokenSession();
            accessToken = await this.resolveOAuthAccessToken({ interactive: true });
            if (!accessToken) throw err;
            listed = await this.deps.listFiles(accessToken);
          } else {
            throw err;
          }
        }
        this.setState({
          folderId: listed.folderId,
          backupFiles: listed.files,
          hasLoadedFiles: true,
        });
        fileToDownload = listed.files[0];
      }

      if (!fileToDownload) {
        console.warn('[GoogleDriveBackup] No backup files found in Drive folder');
        this.setState({
          isBusy: false,
          busyAction: null,
          restoreProgress: null,
          lastError: `Google Drive「${CYBER_DIARY_DRIVE_FOLDER_NAME}」폴더에 저장된 백업 파일이 없어요.`,
        });
        return null;
      }

      this.setState({
        restoreProgress: {
          stage: 'reading',
          percent: 32,
          fileName: fileToDownload.name,
          detail: `「${fileToDownload.name}」파일을 다운로드하는 중…`,
        },
      });

      console.info('[GoogleDriveBackup] Downloading selected Drive backup file', {
        fileId: fileToDownload.id,
        fileName: fileToDownload.name,
      });

      let rawContent: string;
      try {
        rawContent = await this.deps.downloadFile(accessToken, fileToDownload.id);
      } catch (err) {
        if (err instanceof GoogleDriveAuthError) {
          this.invalidateTokenSession();
          accessToken = await this.resolveOAuthAccessToken({ interactive: true });
          if (!accessToken) throw err;
          rawContent = await this.deps.downloadFile(accessToken, fileToDownload.id);
        } else {
          throw err;
        }
      }

      this.setState({
        restoreProgress: {
          stage: 'parsing',
          percent: 55,
          fileName: fileToDownload.name,
          detail: '백업 파일 JSON 구조 및 데이터 무결성을 검증하고 있어요…',
        },
      });
      await this.yieldForUiPaint();

      const validated = validateCyberDiaryBackupJson(rawContent, fileToDownload.size || undefined);
      if (!validated.ok) {
        console.error('[GoogleDriveBackup] Backup JSON validation failed:', validated.error);
        this.setState({
          isBusy: false,
          busyAction: null,
          restoreProgress: null,
          lastError: `Google Drive 백업 파일 검증 실패: ${validated.error}`,
        });
        return null;
      }

      const candidate: PendingDriveRestoreCandidate = {
        fileId: fileToDownload.id,
        fileName: fileToDownload.name,
        createdTime: fileToDownload.createdTime,
        size: fileToDownload.size || validated.summary.estimatedBytes,
        validated,
      };

      console.info('[GoogleDriveBackup] Backup validated and ready for user confirmation', {
        fileId: candidate.fileId,
        fileName: candidate.fileName,
        summary: {
          devicePlatform: validated.summary.devicePlatform,
          appVersion: validated.summary.appVersion,
          diaryEntryCount: validated.summary.diaryEntryCount,
          loreEntryCount: validated.summary.loreEntryCount,
          characterCount: validated.summary.characterCount,
          mediaCount: validated.summary.galleryImageCount + validated.summary.idbMediaCount,
          localStorageKeyCount: validated.summary.localStorageKeyCount,
          extraDatabaseCount: validated.summary.extraDatabaseCount,
        },
      });

      this.setState({
        isBusy: false,
        busyAction: null,
        pendingRestore: candidate,
        restoreProgress: {
          stage: 'ready',
          percent: 68,
          fileName: candidate.fileName,
          detail: '백업 데이터 검증이 완료되었어요. 복원 내용을 확인하고 승인해 주세요.',
        },
        lastError: null,
      });

      return candidate;
    } catch (err: any) {
      console.error('[GoogleDriveBackup] Restore preparation failed:', err);
      this.setState({
        isBusy: false,
        busyAction: null,
        restoreProgress: null,
        lastError: err?.message || 'Google Drive 백업 파일을 불러오는 중 오류가 발생했어요.',
      });
      return null;
    }
  }

  cancelPendingRestore(): void {
    if (this.state.isRestoring) return;
    if (this.state.pendingRestore) {
      console.info('[GoogleDriveBackup] User cancelled pending Drive restore', {
        fileId: this.state.pendingRestore.fileId,
        fileName: this.state.pendingRestore.fileName,
      });
    }
    this.setState({
      pendingRestore: null,
      restoreProgress: null,
    });
  }

  /**
   * Executes the user-confirmed restore from Google Drive with full rollback protection.
   */
  async confirmRestoreFromDrive(): Promise<boolean> {
    const candidate = this.state.pendingRestore;
    if (!candidate || this.state.isRestoring) return false;

    console.info('[GoogleDriveBackup] Executing user-confirmed Drive restore', {
      fileId: candidate.fileId,
      fileName: candidate.fileName,
      sourcePlatform: candidate.validated.summary.devicePlatform,
    });

    if (this.debounceTimer) {
      clearTimeout(this.debounceTimer);
      this.debounceTimer = null;
    }
    this.pendingAutoUpload = false;

    this.setState({
      isRestoring: true,
      isBusy: true,
      busyAction: 'restoring',
      lastError: null,
      lastNotice: null,
      restoreProgress: {
        stage: 'applying',
        percent: 72,
        fileName: candidate.fileName,
        detail: 'Google Drive 백업 데이터를 로컬 저장소에 반영할 준비를 하고 있어요…',
      },
    });

    await this.yieldForUiPaint();

    try {
      if (this.activeAutoUploadPromise) {
        await this.activeAutoUploadPromise.catch(() => {});
      }

      let lastLoggedDetail = '';
      await restoreCyberDiaryBackup(candidate.validated, {
        adapter: this.storageAdapter,
        preserveLocalKeys: [GOOGLE_DRIVE_BACKUP_SETTINGS_KEY],
        onProgress: ({ percent, detail }: { percent: number; detail: string }) => {
          if (this.disposed) return;
          if (detail && detail !== lastLoggedDetail) {
            lastLoggedDetail = detail;
            console.info('[GoogleDriveBackup] Restore progress', {
              percent: Math.max(72, Math.min(100, percent)),
              detail,
            });
          }
          this.setState({
            restoreProgress: {
              stage: 'applying' as RestoreProgressStage,
              percent: Math.max(72, Math.min(100, percent)),
              fileName: candidate.fileName,
              detail,
            },
          });
        },
      });

      this.setState({
        isRestoring: false,
        isBusy: false,
        busyAction: null,
        pendingRestore: null,
        restoreProgress: null,
        lastNotice: `Google Drive 백업 파일「${candidate.fileName}」에서 모든 데이터를 성공적으로 복원했어요.`,
      });

      this.syncPersistedSettings();
      console.info('[GoogleDriveBackup] Drive restore completed successfully', {
        fileId: candidate.fileId,
        fileName: candidate.fileName,
      });

      if (this.onRestoreSuccess) {
        this.onRestoreSuccess(candidate.fileName);
      }
      return true;
    } catch (err: any) {
      console.error('[GoogleDriveBackup] Drive restore failed (rolled back):', err);
      this.setState({
        isRestoring: false,
        isBusy: false,
        busyAction: null,
        pendingRestore: null,
        restoreProgress: null,
        lastError: `복원에 실패해 기존 데이터를 안전하게 보존했어요: ${err?.message || String(err)}`,
      });
      return false;
    }
  }

  requestDeleteBackupFile(file: DriveBackupFileEntry): void {
    if (this.state.isBusy || this.state.isRestoring) return;
    this.setState({ pendingDeleteFile: file, lastError: null });
  }

  cancelDeleteBackupFile(): void {
    this.setState({ pendingDeleteFile: null });
  }

  /**
   * Executes user-confirmed deletion of a backup file from Google Drive.
   */
  async confirmDeleteBackupFile(): Promise<boolean> {
    const target = this.state.pendingDeleteFile;
    if (!target || this.state.isBusy || this.state.isRestoring) return false;

    this.setState({
      isBusy: true,
      busyAction: 'deleting',
      lastError: null,
      lastNotice: null,
    });

    try {
      let accessToken = await this.resolveOAuthAccessToken({ interactive: true });
      if (!accessToken) {
        this.setState({
          isBusy: false,
          busyAction: null,
          pendingDeleteFile: null,
          lastError: 'Google Drive 인증이 필요해요.',
        });
        return false;
      }

      try {
        await this.deps.deleteFile(accessToken, target.id);
      } catch (err) {
        if (err instanceof GoogleDriveAuthError) {
          this.invalidateTokenSession();
          accessToken = await this.resolveOAuthAccessToken({ interactive: true });
          if (!accessToken) throw err;
          await this.deps.deleteFile(accessToken, target.id);
        } else {
          throw err;
        }
      }

      const remaining = this.state.backupFiles.filter((f) => f.id !== target.id);
      this.setState({
        isBusy: false,
        busyAction: null,
        pendingDeleteFile: null,
        backupFiles: remaining,
        lastNotice: `Google Drive에서 백업 파일「${target.name}」을 삭제했어요.`,
      });
      return true;
    } catch (err: any) {
      this.setState({
        isBusy: false,
        busyAction: null,
        pendingDeleteFile: null,
        lastError: err?.message || '백업 파일 삭제에 실패했어요.',
      });
      return false;
    }
  }
}

let singletonDriveManager: GoogleDriveBackupManager | null = null;

export function getGoogleDriveBackupManager(): GoogleDriveBackupManager {
  if (!singletonDriveManager) {
    singletonDriveManager = new GoogleDriveBackupManager();
  }
  return singletonDriveManager;
}
