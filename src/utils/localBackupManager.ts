import {
  formatBackupFileName,
  shouldExcludeLocalStorageKey,
  validateLocalBackupJson,
  type LocalBackupPayload,
  type LocalBackupSummary,
} from './localBackupSchema';
import {
  collectLocalBackupPayload,
  restoreLocalBackupPayload,
  type LocalBackupStorageAdapter,
} from './localBackupStorage';
import {
  detectLocalBackupDriver,
  type AutoSaveTargetInfo,
  type LocalBackupPlatformDriver,
  type LocalBackupPlatformKind,
} from './localBackupPlatform';
import {
  isBackupDirtyNotificationSuppressed,
  LOCAL_BACKUP_DATA_CHANGED_EVENT,
} from './localBackupEvents';
import { validateCyberDiaryBackupJson } from './googleDriveBackupSchema';

export function serializeJsonSafely(value: unknown): string | string[] {
  try {
    return JSON.stringify(value);
  } catch {
    const chunks: string[] = [];
    const CHUNK_LIMIT = 8 * 1024 * 1024;
    let buf = '';
    const pushPart = (part: string) => {
      if (buf.length + part.length > CHUNK_LIMIT) {
        if (buf) chunks.push(buf);
        if (part.length > CHUNK_LIMIT) {
          chunks.push(part);
          buf = '';
        } else {
          buf = part;
        }
      } else {
        buf += part;
      }
    };
    const emit = (v: unknown) => {
      try {
        pushPart(JSON.stringify(v) ?? 'null');
        return;
      } catch {
        // Split large object/array recursively
      }
      if (Array.isArray(v)) {
        pushPart('[');
        for (let i = 0; i < v.length; i += 1) {
          if (i > 0) pushPart(',');
          emit(v[i] === undefined ? null : v[i]);
        }
        pushPart(']');
        return;
      }
      if (v && typeof v === 'object') {
        pushPart('{');
        const entries = Object.entries(v as Record<string, unknown>).filter(
          ([, val]) => val !== undefined && typeof val !== 'function' && typeof val !== 'symbol'
        );
        for (let i = 0; i < entries.length; i += 1) {
          const [k, val] = entries[i];
          if (i > 0) pushPart(',');
          pushPart(`${JSON.stringify(k)}:`);
          emit(val);
        }
        pushPart('}');
        return;
      }
      pushPart(JSON.stringify(v) ?? 'null');
    };
    emit(value);
    if (buf) chunks.push(buf);
    return chunks;
  }
}

export type AutoSaveStatus =
  | 'unconfigured'
  | 'ready'
  | 'saving'
  | 'saved'
  | 'access-lost'
  | 'unsupported';

export interface PendingRestoreCandidate {
  fileName: string;
  payload: LocalBackupPayload;
  summary: LocalBackupSummary;
}

export type LocalBackupBusyAction =
  | 'auto-save'
  | 'manual-backup'
  | 'restore-read'
  | 'restoring'
  | null;

export type RestoreProgressStage = 'picking' | 'reading' | 'parsing' | 'ready' | 'applying';

export interface RestoreProgressState {
  stage: RestoreProgressStage;
  percent: number;
  detail: string;
  fileName?: string;
}

export interface LocalBackupState {
  initialized: boolean;
  platform: LocalBackupPlatformKind;
  supportsAutoSave: boolean;
  status: AutoSaveStatus;
  target: AutoSaveTargetInfo | null;
  lastSavedAt: string | null;
  lastBytesWritten: number | null;
  lastError: string | null;
  lastNotice: string | null;
  isBusy: boolean;
  busyAction: LocalBackupBusyAction;
  isRestoring: boolean;
  pendingRestore: PendingRestoreCandidate | null;
  restoreProgress: RestoreProgressState | null;
}

export interface LocalBackupManagerOptions {
  driver?: LocalBackupPlatformDriver;
  storageAdapter?: LocalBackupStorageAdapter;
  debounceMs?: number;
  appVersion?: string;
  installGlobalObservers?: boolean;
  onAccessLost?: (message: string) => void;
  onRestoreSuccess?: (fileName: string) => void;
}

export const POST_RESTORE_NOTICE_SESSION_KEY = 'cyberrabbit_post_restore_notice';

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

let localStorageObserverInstalled = false;
type LocalStorageChange = (key: string, before: string | null, after: string | null) => void;
const localStorageChangeCallbacks = new Set<LocalStorageChange>();

function ensureLocalStorageObserver(): void {
  if (localStorageObserverInstalled || typeof window === 'undefined' || typeof Storage === 'undefined') {
    return;
  }
  try {
    const proto = Storage.prototype;
    const origSetItem = proto.setItem;
    const origRemoveItem = proto.removeItem;
    const origClear = proto.clear;

    proto.setItem = function patchedSetItem(this: Storage, key: string, value: string) {
      let isLocal = false;
      let prevValue: string | null = null;
      try {
        isLocal = this === window.localStorage;
        if (isLocal) prevValue = this.getItem(key);
      } catch {}

      const result = origSetItem.call(this, key, value);

      if (
        isLocal &&
        !isBackupDirtyNotificationSuppressed() &&
        !shouldExcludeLocalStorageKey(key) &&
        prevValue !== String(value)
      ) {
        for (const cb of localStorageChangeCallbacks) {
          try { cb(key, prevValue, String(value)); } catch {}
        }
      }
      return result;
    };

    proto.removeItem = function patchedRemoveItem(this: Storage, key: string) {
      let isLocal = false;
      let prevValue: string | null = null;
      try {
        isLocal = this === window.localStorage;
        if (isLocal) prevValue = this.getItem(key);
      } catch {}

      const result = origRemoveItem.call(this, key);

      if (
        isLocal &&
        prevValue !== null &&
        !isBackupDirtyNotificationSuppressed() &&
        !shouldExcludeLocalStorageKey(key)
      ) {
        for (const cb of localStorageChangeCallbacks) {
          try { cb(key, prevValue, null); } catch {}
        }
      }
      return result;
    };

    proto.clear = function patchedClear(this: Storage) {
      let isLocal = false;
      try { isLocal = this === window.localStorage; } catch {}
      const result = origClear.call(this);
      if (isLocal && !isBackupDirtyNotificationSuppressed()) {
        for (const cb of localStorageChangeCallbacks) {
          try { cb('*', null, null); } catch {}
        }
      }
      return result;
    };

    localStorageObserverInstalled = true;
  } catch (err) {
    console.warn('[LocalBackup] Could not install localStorage observer:', err);
  }
}

export function subscribeLocalStorageChanges(listener: LocalStorageChange): () => void {
  ensureLocalStorageObserver();
  localStorageChangeCallbacks.add(listener);
  return () => { localStorageChangeCallbacks.delete(listener); };
}

export class LocalBackupManager {
  private driver: LocalBackupPlatformDriver;
  private storageAdapter?: LocalBackupStorageAdapter;
  private debounceMs: number;
  private appVersion?: string;
  private installGlobalObservers: boolean;
  private onAccessLost?: (message: string) => void;
  private onRestoreSuccess?: (fileName: string) => void;

  private listeners = new Set<(state: LocalBackupState) => void>();
  private state: LocalBackupState;

  private debounceTimer: ReturnType<typeof setTimeout> | null = null;
  private activeWritePromise: Promise<boolean> | null = null;
  private pendingResave = false;
  private pendingRequireExisting = true;
  private autoSavePausedError: string | null = null;
  private lastNotifiedAccessLostKey: string | null = null;
  private cleanupFns: Array<() => void> = [];
  private disposed = false;
  private restoreReadSessionSeq = 0;

  constructor(options: LocalBackupManagerOptions = {}) {
    this.driver = options.driver ?? detectLocalBackupDriver();
    this.storageAdapter = options.storageAdapter;
    this.debounceMs = options.debounceMs ?? 450;
    this.appVersion = options.appVersion;
    this.installGlobalObservers = options.installGlobalObservers ?? true;
    this.onAccessLost = options.onAccessLost;
    this.onRestoreSuccess = options.onRestoreSuccess;

    this.state = {
      initialized: false,
      platform: this.driver.kind,
      supportsAutoSave: this.driver.supportsPersistentAutoSave,
      status: this.driver.supportsPersistentAutoSave ? 'unconfigured' : 'unsupported',
      target: null,
      lastSavedAt: null,
      lastBytesWritten: null,
      lastError: null,
      lastNotice: null,
      isBusy: false,
      busyAction: null,
      isRestoring: false,
      pendingRestore: null,
      restoreProgress: null,
    };
  }

  getState(): LocalBackupState {
    return this.state;
  }

  configureHandlers(handlers: {
    onAccessLost?: (message: string) => void;
    onRestoreSuccess?: (fileName: string) => void;
  }): void {
    if ('onAccessLost' in handlers) this.onAccessLost = handlers.onAccessLost;
    if ('onRestoreSuccess' in handlers) this.onRestoreSuccess = handlers.onRestoreSuccess;
  }

  subscribe(listener: (state: LocalBackupState) => void): () => void {
    this.listeners.add(listener);
    listener(this.state);
    return () => {
      this.listeners.delete(listener);
    };
  }

  private emitAccessLostOnce(message: string, target?: AutoSaveTargetInfo | null): void {
    const targetKey = `${target?.filePath || target?.uri || target?.fileName || 'none'}::${message}`;
    if (this.lastNotifiedAccessLostKey === targetKey) return;
    this.lastNotifiedAccessLostKey = targetKey;
    this.onAccessLost?.(message);
  }

  private setState(patch: Partial<LocalBackupState>): void {
    this.state = { ...this.state, ...patch };
    for (const listener of this.listeners) {
      try {
        listener(this.state);
      } catch (err) {
        console.warn('[LocalBackup] Listener error:', err);
      }
    }
  }

  async initialize(): Promise<LocalBackupState> {
    if (this.disposed) return this.state;
    if (this.installGlobalObservers) {
      this.attachObservers();
    }

    if (!this.driver.supportsPersistentAutoSave) {
      this.setState({
        initialized: true,
        supportsAutoSave: false,
        status: 'unsupported',
        target: null,
      });
      return this.state;
    }

    try {
      const target = await this.driver.getAutoSaveTarget();
      if (!target.configured) {
        this.autoSavePausedError = null;
        this.lastNotifiedAccessLostKey = null;
        this.setState({
          initialized: true,
          status: 'unconfigured',
          target: null,
          lastError: null,
        });
      } else if (target.accessible) {
        this.autoSavePausedError = null;
        this.lastNotifiedAccessLostKey = null;
        this.setState({
          initialized: true,
          status: 'ready',
          target,
          lastSavedAt: target.updatedAt || this.state.lastSavedAt,
          lastError: null,
        });
      } else {
        const message =
          target.error ||
          '지정한 백업 파일에 접근할 수 없어요. 파일이 이동·삭제되었거나 권한이 해제되었으니 백업 파일을 다시 지정해 주세요.';
        this.autoSavePausedError = message;
        this.setState({
          initialized: true,
          status: 'access-lost',
          target,
          lastError: message,
          lastNotice: null,
        });
        this.emitAccessLostOnce(message, target);
      }
    } catch (err: any) {
      const message = err?.message || '자동 저장 파일 상태를 확인하지 못했어요.';
      this.autoSavePausedError = message;
      this.setState({
        initialized: true,
        status: 'access-lost',
        lastError: message,
        lastNotice: null,
      });
      this.emitAccessLostOnce(message, this.state.target);
    }

    return this.state;
  }

  private attachObservers(): void {
    if (this.cleanupFns.length > 0 || typeof window === 'undefined') return;

    this.cleanupFns.push(subscribeLocalStorageChanges(() => this.notifyDataChanged()));

    const onEvent = () => this.notifyDataChanged();
    for (const eventName of APP_DATA_CHANGE_EVENTS) {
      window.addEventListener(eventName, onEvent);
      this.cleanupFns.push(() => window.removeEventListener(eventName, onEvent));
    }

    const onFlush = () => {
      if (this.autoSavePausedError !== null) return;
      if (this.debounceTimer) {
        clearTimeout(this.debounceTimer);
        this.debounceTimer = null;
        void this.flushAutoSaveNow(true, { automatic: true });
      }
    };
    const onVisibility = () => {
      if (typeof document !== 'undefined' && document.hidden) {
        onFlush();
      }
    };

    window.addEventListener('pagehide', onFlush);
    window.addEventListener('beforeunload', onFlush);
    if (typeof document !== 'undefined') {
      document.addEventListener('visibilitychange', onVisibility);
    }
    this.cleanupFns.push(() => {
      window.removeEventListener('pagehide', onFlush);
      window.removeEventListener('beforeunload', onFlush);
      if (typeof document !== 'undefined') {
        document.removeEventListener('visibilitychange', onVisibility);
      }
    });
  }

  dispose(): void {
    this.disposed = true;
    if (this.debounceTimer) {
      clearTimeout(this.debounceTimer);
      this.debounceTimer = null;
    }
    for (const fn of this.cleanupFns) {
      try { fn(); } catch {}
    }
    this.cleanupFns = [];
  }

  /**
   * Called whenever OS user data changes. Debounces and coalesces into single-flight writes.
   */
  notifyDataChanged(): void {
    if (this.disposed || this.state.isRestoring) return;
    if (this.autoSavePausedError !== null) return;
    if (!this.state.initialized || !this.state.target?.configured) return;
    if (this.state.status === 'access-lost' || this.state.status === 'unsupported') return;

    if (this.debounceTimer) {
      clearTimeout(this.debounceTimer);
    }
    this.debounceTimer = setTimeout(() => {
      this.debounceTimer = null;
      void this.flushAutoSaveNow(true, { automatic: true });
    }, this.debounceMs);
  }

  /**
   * Serialized single-flight auto-save execution.
   * Overlapping save requests coalesce into at most one trailing write with the latest snapshot.
   */
  async flushAutoSaveNow(
    requireExisting = true,
    options?: { automatic?: boolean }
  ): Promise<boolean> {
    if (this.disposed || this.state.isRestoring) return false;
    if (!this.state.target?.configured) return false;
    const isAutomatic = Boolean(options?.automatic);
    if (isAutomatic && this.autoSavePausedError !== null) return false;

    if (!isAutomatic) {
      this.autoSavePausedError = null;
    }

    if (this.debounceTimer) {
      clearTimeout(this.debounceTimer);
      this.debounceTimer = null;
    }

    if (this.activeWritePromise) {
      this.pendingResave = true;
      this.pendingRequireExisting = this.pendingRequireExisting && requireExisting;
      return this.activeWritePromise;
    }

    const runLoop = async (): Promise<boolean> => {
      let nextRequireExisting = requireExisting;
      let lastSuccess = false;

      do {
        this.pendingResave = false;
        this.pendingRequireExisting = true;

        if (!this.state.target?.configured || this.disposed) {
          break;
        }

        this.setState({ status: 'saving', lastError: null });
        try {
          const payload = await collectLocalBackupPayload({
            appVersion: this.appVersion,
            adapter: this.storageAdapter,
          });
          const serialized = serializeJsonSafely(payload);
          const result = await this.driver.writeAutoSave({
            content: serialized,
            requireExisting: nextRequireExisting,
          });

          const zeroByteError =
            result.ok && typeof result.bytesWritten === 'number' && result.bytesWritten <= 0;

          if (result.ok && !zeroByteError) {
            lastSuccess = true;
            this.autoSavePausedError = null;
            this.lastNotifiedAccessLostKey = null;
            this.setState({
              status: 'saved',
              target: this.state.target
                ? {
                    ...this.state.target,
                    accessible: true,
                    fileName: result.fileName || this.state.target.fileName,
                    filePath: result.filePath || this.state.target.filePath,
                    uri: result.uri || this.state.target.uri,
                    updatedAt: result.savedAt || new Date().toISOString(),
                    error: undefined,
                    errorCode: undefined,
                    needsPermissionPrompt: false,
                  }
                : null,
              lastSavedAt: result.savedAt || new Date().toISOString(),
              lastBytesWritten: result.bytesWritten ?? null,
              lastError: null,
            });
          } else {
            lastSuccess = false;
            const message = zeroByteError
              ? '실제 백업 파일이 생성되지 않았어요(0바이트). 지정한 경로와 쓰기 권한을 확인해 주세요.'
              : result.error ||
                '지정한 백업 파일에 접근할 수 없어요. 백업 파일을 다시 지정해 주세요.';
            this.pendingResave = false;
            if (this.debounceTimer) {
              clearTimeout(this.debounceTimer);
              this.debounceTimer = null;
            }
            this.autoSavePausedError = message;
            if (result.accessLost || zeroByteError) {
              this.setState({
                status: 'access-lost',
                target: this.state.target
                  ? {
                      ...this.state.target,
                      accessible: false,
                      needsPermissionPrompt: result.needsPermissionPrompt,
                      errorCode: result.errorCode || (zeroByteError ? 'IO_ERROR' : undefined),
                      error: message,
                    }
                  : null,
                lastError: message,
                lastNotice: null,
              });
              this.emitAccessLostOnce(message, this.state.target);
            } else {
              this.setState({
                status: 'ready',
                lastError: message,
                lastNotice: null,
              });
            }
            break;
          }
        } catch (err: any) {
          lastSuccess = false;
          this.pendingResave = false;
          if (this.debounceTimer) {
            clearTimeout(this.debounceTimer);
            this.debounceTimer = null;
          }
          const message = err?.message || '자동 백업 저장 중 오류가 발생했어요.';
          this.autoSavePausedError = message;
          this.setState({
            status: 'access-lost',
            target: this.state.target
              ? {
                  ...this.state.target,
                  accessible: false,
                  error: message,
                }
              : null,
            lastError: message,
            lastNotice: null,
          });
          this.emitAccessLostOnce(message, this.state.target);
          break;
        }

        nextRequireExisting = this.pendingRequireExisting;
      } while (this.pendingResave && !this.disposed);

      return lastSuccess;
    };

    this.activeWritePromise = runLoop().finally(() => {
      this.activeWritePromise = null;
    });

    return this.activeWritePromise;
  }

  /**
   * 1. Designate JSON save file and location, then immediately save current OS data to it.
   */
  async selectAndBindAutoSaveFile(mode: 'create' | 'open' = 'create'): Promise<boolean> {
    if (this.state.isBusy) return false;
    this.setState({ isBusy: true, busyAction: 'auto-save', lastError: null, lastNotice: null });

    try {
      const picked = await this.driver.selectAutoSaveTarget({
        defaultFileName: 'cyberrabbit-os-backup.json',
        mode,
      });

      if (picked.canceled) {
        this.setState({ isBusy: false, busyAction: null });
        return false;
      }

      if (!picked.configured || !picked.accessible) {
        this.setState({
          isBusy: false,
          busyAction: null,
          lastError: picked.error || '백업 파일을 지정하지 못했어요.',
          lastNotice: null,
        });
        return false;
      }

      this.autoSavePausedError = null;
      this.lastNotifiedAccessLostKey = null;
      this.setState({
        status: 'ready',
        target: picked,
        lastError: null,
      });

      // Immediately save current data to the newly designated file.
      const saved = await this.flushAutoSaveNow(false, { automatic: false });
      if (saved && this.state.status === 'saved' && !this.state.lastError) {
        this.setState({
          isBusy: false,
          busyAction: null,
          lastNotice: `자동 저장 파일「${picked.fileName || 'backup.json'}」을 지정하고 현재 데이터를 즉시 저장했어요.`,
        });
        return true;
      }

      const failureError =
        this.state.lastError ||
        '지정한 위치에 실제 백업 파일을 생성하지 못했어요. 저장 경로와 쓰기 권한을 확인해 주세요.';
      this.autoSavePausedError = failureError;
      if (this.debounceTimer) {
        clearTimeout(this.debounceTimer);
        this.debounceTimer = null;
      }
      this.pendingResave = false;
      // Clear only the unbound target pointer (never deletes any existing backup file on disk)
      await this.driver.clearAutoSaveTarget().catch(() => {});
      this.setState({
        isBusy: false,
        busyAction: null,
        status: this.driver.supportsPersistentAutoSave ? 'unconfigured' : 'unsupported',
        target: null,
        lastSavedAt: null,
        lastBytesWritten: null,
        lastNotice: null,
        lastError: failureError,
      });
      return false;
    } catch (err: any) {
      this.setState({
        isBusy: false,
        busyAction: null,
        lastError: err?.message || '백업 파일 지정 중 오류가 발생했어요.',
        lastNotice: null,
      });
      return false;
    }
  }

  /**
   * Re-request web File System Access permission for an existing handle after reload.
   */
  async requestWebPermissionAndSync(): Promise<boolean> {
    if (!this.driver.requestAutoSavePermission || this.state.isBusy) return false;
    this.setState({ isBusy: true, busyAction: 'auto-save', lastError: null, lastNotice: null });
    try {
      const target = await this.driver.requestAutoSavePermission();
      if (target.configured && target.accessible) {
        this.autoSavePausedError = null;
        this.lastNotifiedAccessLostKey = null;
        this.setState({
          status: 'ready',
          target,
          lastError: null,
        });
        const saved = await this.flushAutoSaveNow(true, { automatic: false });
        this.setState({
          isBusy: false,
          busyAction: null,
          lastNotice: saved ? '파일 접근 권한을 복구하고 최신 데이터를 저장했어요.' : null,
        });
        return saved;
      }
      const message =
        target.error || '파일 접근 권한을 확보하지 못했어요. 파일을 다시 지정해 주세요.';
      this.autoSavePausedError = message;
      this.setState({
        isBusy: false,
        busyAction: null,
        status: 'access-lost',
        target,
        lastError: message,
        lastNotice: null,
      });
      return false;
    } catch (err: any) {
      const message = err?.message || '권한 확인 중 오류가 발생했어요.';
      this.autoSavePausedError = message;
      this.setState({
        isBusy: false,
        busyAction: null,
        lastError: message,
        lastNotice: null,
      });
      return false;
    }
  }

  async clearAutoSaveFile(): Promise<void> {
    if (this.state.isBusy) return;
    if (this.debounceTimer) {
      clearTimeout(this.debounceTimer);
      this.debounceTimer = null;
    }
    this.pendingResave = false;
    this.autoSavePausedError = null;
    this.lastNotifiedAccessLostKey = null;
    this.setState({ isBusy: true, busyAction: 'auto-save', lastError: null, lastNotice: null });
    try {
      if (this.activeWritePromise) {
        await this.activeWritePromise.catch(() => {});
      }
      await this.driver.clearAutoSaveTarget();
      this.setState({
        isBusy: false,
        busyAction: null,
        status: this.driver.supportsPersistentAutoSave ? 'unconfigured' : 'unsupported',
        target: null,
        lastSavedAt: null,
        lastBytesWritten: null,
        lastNotice: '자동 저장 파일 연결을 해제했어요. 기존 백업 파일은 기기에 그대로 남아 있어요.',
      });
    } catch (err: any) {
      this.setState({
        isBusy: false,
        busyAction: null,
        lastError: err?.message || '자동 저장 해제를 완료하지 못했어요.',
      });
    }
  }

  /**
   * 2. One-shot manual backup. Never touches the designated auto-save file target.
   */
  async performManualBackup(): Promise<boolean> {
    if (this.state.isBusy) return false;
    this.setState({ isBusy: true, busyAction: 'manual-backup', lastError: null, lastNotice: null });
    try {
      const payload = await collectLocalBackupPayload({
        appVersion: this.appVersion,
        adapter: this.storageAdapter,
      });
      const content = serializeJsonSafely(payload);
      const result = await this.driver.manualBackupSave({
        content,
        defaultFileName: formatBackupFileName(),
      });

      if (result.canceled) {
        this.setState({ isBusy: false, busyAction: null });
        return false;
      }
      const zeroByteError =
        result.ok && typeof result.bytesWritten === 'number' && result.bytesWritten <= 0;
      if (!result.ok || zeroByteError) {
        this.setState({
          isBusy: false,
          busyAction: null,
          lastNotice: null,
          lastError: zeroByteError
            ? '실제 백업 파일이 생성되지 않았어요(0바이트). 저장 위치와 쓰기 권한을 확인해 주세요.'
            : result.error || '수동 백업 저장에 실패했어요.',
        });
        return false;
      }

      this.setState({
        isBusy: false,
        busyAction: null,
        lastNotice: `수동 백업 파일「${result.fileName || 'backup.json'}」을 저장했어요. (자동 저장 파일에는 영향을 주지 않아요)`,
      });
      return true;
    } catch (err: any) {
      this.setState({
        isBusy: false,
        busyAction: null,
        lastNotice: null,
        lastError: err?.message || '수동 백업 중 오류가 발생했어요.',
      });
      return false;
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
   * 3a. Pick a JSON backup file and strictly validate before asking the user to confirm restore.
   */
  async pickAndValidateRestoreFile(): Promise<PendingRestoreCandidate | null> {
    if (this.state.isBusy || this.state.isRestoring) return null;
    const sessionSeq = ++this.restoreReadSessionSeq;
    const isStale = () => this.disposed || this.restoreReadSessionSeq !== sessionSeq;

    this.setState({
      isBusy: true,
      busyAction: 'restore-read',
      lastError: null,
      lastNotice: null,
      pendingRestore: null,
      restoreProgress: {
        stage: 'picking',
        percent: 6,
        detail: '기기에서 JSON 백업 파일을 선택해 주세요…',
      },
    });

    try {
      const opened = await this.driver.openRestoreFile((info) => {
        if (isStale()) return;
        const pct = typeof info.percent === 'number'
          ? Math.max(0, Math.min(44, info.percent))
          : info.stage === 'picking'
          ? 6
          : 24;
        this.setState({
          restoreProgress: {
            stage: info.stage,
            percent: pct,
            detail:
              info.detail ||
              (info.stage === 'picking'
                ? '기기에서 JSON 백업 파일을 선택해 주세요…'
                : '선택한 백업 파일 데이터를 읽어오는 중…'),
            fileName: this.state.restoreProgress?.fileName,
          },
        });
      });

      if (isStale()) return null;

      if (opened.canceled) {
        this.setState({
          isBusy: false,
          busyAction: null,
          restoreProgress: null,
        });
        return null;
      }
      if (!opened.ok || typeof opened.content !== 'string') {
        this.setState({
          isBusy: false,
          busyAction: null,
          restoreProgress: null,
          lastError: opened.error || '백업 파일을 읽지 못했어요.',
        });
        return null;
      }

      const fileName = opened.fileName || 'backup.json';
      this.setState({
        restoreProgress: {
          stage: 'reading',
          percent: 42,
          fileName,
          detail: '백업 파일 읽기가 완료되었어요.',
        },
      });
      await this.yieldForUiPaint();
      if (isStale()) return null;

      this.setState({
        restoreProgress: {
          stage: 'parsing',
          percent: 55,
          fileName,
          detail: 'JSON 구문과 백업 데이터 무결성을 검증하고 있어요…',
        },
      });
      await this.yieldForUiPaint();
      if (isStale()) return null;

      const rawContent = opened.content;
      opened.content = undefined;

      let validated = validateLocalBackupJson(rawContent, opened.byteLength);
      if (!validated.ok) {
        const cyberValidated = validateCyberDiaryBackupJson(rawContent, opened.byteLength);
        if (cyberValidated.ok) {
          validated = {
            ok: true,
            payload: cyberValidated.normalizedLocalPayload,
            summary: cyberValidated.summary,
          };
        }
      }
      if (isStale()) return null;

      if (!validated.ok) {
        this.setState({
          isBusy: false,
          busyAction: null,
          restoreProgress: null,
          lastError: `백업 파일 검증 실패: ${validated.error}`,
        });
        return null;
      }

      const candidate: PendingRestoreCandidate = {
        fileName,
        payload: validated.payload,
        summary: validated.summary,
      };
      this.setState({
        isBusy: false,
        busyAction: null,
        pendingRestore: candidate,
        restoreProgress: {
          stage: 'ready',
          percent: 67,
          fileName: candidate.fileName,
          detail: '파일 읽기 및 JSON 파싱이 완료되었어요. 복원 진행 여부를 확인해 주세요.',
        },
        lastError: null,
      });
      return candidate;
    } catch (err: any) {
      if (isStale()) return null;
      this.setState({
        isBusy: false,
        busyAction: null,
        restoreProgress: null,
        lastError: err?.message || '백업 파일을 불러오지 못했어요.',
      });
      return null;
    }
  }

  cancelPendingRestore(): void {
    if (this.state.isRestoring) return;
    if (this.state.busyAction === 'restore-read' && this.state.restoreProgress?.stage === 'picking') {
      this.restoreReadSessionSeq++;
      this.setState({
        isBusy: false,
        busyAction: null,
        pendingRestore: null,
        restoreProgress: null,
      });
      return;
    }
    this.setState({
      pendingRestore: null,
      restoreProgress: null,
    });
  }

  /**
   * 3b. Execute confirmed restore with rollback protection on failure.
   */
  async confirmRestorePendingBackup(): Promise<boolean> {
    const candidate = this.state.pendingRestore;
    if (!candidate || this.state.isRestoring) return false;

    if (this.debounceTimer) {
      clearTimeout(this.debounceTimer);
      this.debounceTimer = null;
    }
    this.pendingResave = false;

    this.setState({
      isRestoring: true,
      isBusy: true,
      busyAction: 'restoring',
      lastError: null,
      lastNotice: null,
      restoreProgress: {
        stage: 'applying',
        percent: 70,
        fileName: candidate.fileName,
        detail: 'OS 저장소에 데이터를 반영할 준비를 하고 있어요…',
      },
    });

    await this.yieldForUiPaint();

    try {
      if (this.activeWritePromise) {
        await this.activeWritePromise.catch(() => {});
      }

      await restoreLocalBackupPayload(candidate.payload, {
        adapter: this.storageAdapter,
        onProgress: ({ percent, detail }) => {
          if (this.disposed) return;
          this.setState({
            restoreProgress: {
              stage: 'applying',
              percent: Math.max(70, Math.min(100, percent)),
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
        lastNotice: `백업 파일「${candidate.fileName}」에서 데이터를 복원했어요.`,
      });

      if (this.onRestoreSuccess) {
        this.onRestoreSuccess(candidate.fileName);
      }
      return true;
    } catch (err: any) {
      this.setState({
        isRestoring: false,
        isBusy: false,
        busyAction: null,
        pendingRestore: null,
        restoreProgress: null,
        lastError: `복원에 실패해 기존 데이터를 그대로 보존했어요: ${err?.message || String(err)}`,
      });
      return false;
    }
  }
}

let singletonManager: LocalBackupManager | null = null;

export function getLocalBackupManager(): LocalBackupManager {
  if (!singletonManager) {
    singletonManager = new LocalBackupManager();
  }
  return singletonManager;
}
