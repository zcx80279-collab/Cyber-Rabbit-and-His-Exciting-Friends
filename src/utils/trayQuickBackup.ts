import type { GoogleAuthState } from './googleAuthManager';
import type { GoogleDriveBackupState } from './googleDriveBackupManager';
import type { LocalBackupState } from './localBackupManager';

export const OS_BACKUP_TOAST_EVENT = 'omnis-os-backup-toast';

export type OsBackupToastTone = 'success' | 'error' | 'info' | 'warn' | 'critical' | 'level1' | 'level2' | 'level3';

export type NotificationImportanceLevel = 1 | 2 | 3;

export interface OsBackupToastDetail {
  message: string;
  tone?: OsBackupToastTone;
  level?: NotificationImportanceLevel;
  title?: string;
}

export interface TrayBackupActionResult {
  ok: boolean;
  skipped?: boolean;
  tone: OsBackupToastTone;
  message: string;
}

export function emitOsBackupToast(
  message: string,
  tone: OsBackupToastTone = 'info',
  level: NotificationImportanceLevel = 1,
  title?: string
): void {
  if (typeof window === 'undefined' || typeof CustomEvent === 'undefined') return;
  window.dispatchEvent(
    new CustomEvent<OsBackupToastDetail>(OS_BACKUP_TOAST_EVENT, {
      detail: { message, tone, level, title },
    })
  );
}

export function emitSystemStateNotification(
  message: string,
  level: NotificationImportanceLevel = 1,
  title?: string
): void {
  if (typeof window === 'undefined' || typeof CustomEvent === 'undefined') return;
  const toneMap: Record<NotificationImportanceLevel, OsBackupToastTone> = {
    1: 'info',
    2: 'warn',
    3: 'critical',
  };
  const defaultTitles: Record<NotificationImportanceLevel, string> = {
    1: '1단계 · 일반 시스템 안내',
    2: '2단계 · 동기화 대기 / 경고',
    3: '3단계 · OS 업데이트 진행 / 중요',
  };
  window.dispatchEvent(
    new CustomEvent<OsBackupToastDetail>(OS_BACKUP_TOAST_EVENT, {
      detail: {
        message,
        tone: toneMap[level],
        level,
        title: title || defaultTitles[level],
      },
    })
  );
}

export interface TrayGoogleDriveBackupDeps {
  getAuthState: () => Pick<GoogleAuthState, 'account' | 'status'>;
  getDriveState: () => Pick<
    GoogleDriveBackupState,
    'initialized' | 'isBusy' | 'isRestoring' | 'lastBackupFileId' | 'lastBackupFileName' | 'lastError'
  >;
  initializeDrive: () => void;
  performManualDriveBackup: () => Promise<boolean>;
}

async function getDefaultDriveBackupDeps(): Promise<TrayGoogleDriveBackupDeps> {
  const [{ getGoogleAuthManager }, { getGoogleDriveBackupManager }] = await Promise.all([
    import('./googleAuthManager'),
    import('./googleDriveBackupManager'),
  ]);
  const authManager = getGoogleAuthManager();
  const driveManager = getGoogleDriveBackupManager();
  return {
    getAuthState: () => authManager.getState(),
    getDriveState: () => driveManager.getState(),
    initializeDrive: () => {
      driveManager.initialize();
    },
    performManualDriveBackup: () => driveManager.performManualBackup(),
  };
}

/**
 * Triggers the existing Google Drive manual backup flow from the taskbar account popover.
 * Never reports success unless `performManualBackup()` returns true and a file ID is verified.
 */
export async function runTrayGoogleDriveBackup(
  providedDeps?: TrayGoogleDriveBackupDeps
): Promise<TrayBackupActionResult> {
  const deps = providedDeps ?? (await getDefaultDriveBackupDeps());
  const driveState = deps.getDriveState();
  if (driveState.isBusy || driveState.isRestoring) {
    return {
      ok: false,
      skipped: true,
      tone: 'info',
      message: 'Google Drive 백업 또는 복원이 이미 진행 중이에요.',
    };
  }

  const authState = deps.getAuthState();
  if (!authState.account) {
    return {
      ok: false,
      tone: 'error',
      message:
        'Google 계정이 연결되어 있지 않아 Google Drive 백업을 실행할 수 없어요. 환경설정 › 연동 관리에서 Google 계정을 연결해 주세요.',
    };
  }

  if (!driveState.initialized) {
    deps.initializeDrive();
  }

  try {
    const ok = await deps.performManualDriveBackup();
    const after = deps.getDriveState();
    if (ok && after.lastBackupFileId && !after.lastError) {
      return {
        ok: true,
        tone: 'success',
        message: after.lastBackupFileName
          ? `Google Drive 백업 완료 (${after.lastBackupFileName})`
          : 'Google Drive 백업이 완료되었어요.',
      };
    }
    return {
      ok: false,
      tone: 'error',
      message:
        after.lastError ||
        'Google Drive 백업을 완료하지 못했어요. 계정 권한과 네트워크 상태를 확인해 주세요.',
    };
  } catch (err: any) {
    return {
      ok: false,
      tone: 'error',
      message:
        err?.message ||
        'Google Drive 백업 중 오류가 발생했어요. 잠시 후 다시 시도해 주세요.',
    };
  }
}

export interface TrayLocalFolderBackupDeps {
  getLocalState: () => Pick<
    LocalBackupState,
    'initialized' | 'supportsAutoSave' | 'status' | 'target' | 'isBusy' | 'isRestoring' | 'lastError'
  >;
  initializeLocal: () => Promise<unknown>;
  flushConfiguredBackup: (requireExisting?: boolean) => Promise<boolean>;
  requestWebPermissionAndSync?: () => Promise<boolean>;
}

async function getDefaultLocalBackupDeps(): Promise<TrayLocalFolderBackupDeps> {
  const { getLocalBackupManager } = await import('./localBackupManager');
  const localManager = getLocalBackupManager();
  return {
    getLocalState: () => localManager.getState(),
    initializeLocal: () => localManager.initialize(),
    flushConfiguredBackup: (requireExisting = true) =>
      localManager.flushAutoSaveNow(requireExisting),
    requestWebPermissionAndSync: () => localManager.requestWebPermissionAndSync(),
  };
}

/**
 * Triggers an immediate manual backup to the already-configured local/built-in backup path.
 * Reuses `LocalBackupManager` without modifying auto-backup settings or creating duplicate storage.
 */
export async function runTrayLocalFolderBackup(
  providedDeps?: TrayLocalFolderBackupDeps
): Promise<TrayBackupActionResult> {
  const deps = providedDeps ?? (await getDefaultLocalBackupDeps());
  let current = deps.getLocalState();

  if (current.isBusy || current.status === 'saving' || current.isRestoring) {
    return {
      ok: false,
      skipped: true,
      tone: 'info',
      message: '내장 폴더 백업 또는 복원이 이미 진행 중이에요.',
    };
  }

  if (!current.initialized) {
    await deps.initializeLocal();
    current = deps.getLocalState();
  }

  if (!current.supportsAutoSave || current.status === 'unsupported') {
    return {
      ok: false,
      tone: 'error',
      message:
        '현재 환경에서는 지정된 내장 폴더 경로 백업을 지원하지 않아요. 환경설정 › 로컬 백업에서 수동 백업을 이용해 주세요.',
    };
  }

  if (!current.target?.configured) {
    return {
      ok: false,
      tone: 'error',
      message:
        '지정된 내장 폴더 백업 경로가 없어요. 환경설정 › 로컬 백업에서 백업 파일 경로를 먼저 지정해 주세요.',
    };
  }

  try {
    if (current.status === 'access-lost' || !current.target.accessible) {
      if (current.target.needsPermissionPrompt && deps.requestWebPermissionAndSync) {
        const recovered = await deps.requestWebPermissionAndSync();
        const after = deps.getLocalState();
        if (recovered && after.status === 'saved' && !after.lastError) {
          return {
            ok: true,
            tone: 'success',
            message: after.target?.fileName
              ? `내장 폴더 백업 완료 (${after.target.fileName})`
              : '내장 폴더 백업이 완료되었어요.',
          };
        }
        return {
          ok: false,
          tone: 'error',
          message:
            after.lastError ||
            '지정된 내장 폴더 백업 경로의 접근 권한을 확인하지 못했어요. 환경설정 › 로컬 백업에서 다시 지정해 주세요.',
        };
      }

      return {
        ok: false,
        tone: 'error',
        message:
          current.lastError ||
          '지정된 내장 폴더 백업 경로에 접근할 수 없어요. 환경설정 › 로컬 백업에서 백업 경로를 다시 지정해 주세요.',
      };
    }

    const saved = await deps.flushConfiguredBackup(true);
    const after = deps.getLocalState();
    if (saved && after.status === 'saved' && !after.lastError) {
      return {
        ok: true,
        tone: 'success',
        message: after.target?.fileName
          ? `내장 폴더 백업 완료 (${after.target.fileName})`
          : '내장 폴더 백업이 완료되었어요.',
      };
    }

    return {
      ok: false,
      tone: 'error',
      message:
        after.lastError ||
        '내장 폴더 백업을 완료하지 못했어요. 지정된 백업 경로와 접근 권한을 확인해 주세요.',
    };
  } catch (err: any) {
    return {
      ok: false,
      tone: 'error',
      message:
        err?.message ||
        '내장 폴더 백업 중 오류가 발생했어요. 잠시 후 다시 시도해 주세요.',
    };
  }
}
