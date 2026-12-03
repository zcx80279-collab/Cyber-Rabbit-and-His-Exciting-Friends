import type { LocalBackupState } from './localBackupManager';
import {
  emitOsBackupToast,
  runTrayLocalFolderBackup,
  type OsBackupToastTone,
  type TrayBackupActionResult,
} from './trayQuickBackup';

export interface SaveShortcutKeyEventLike {
  ctrlKey?: boolean;
  metaKey?: boolean;
  altKey?: boolean;
  shiftKey?: boolean;
  key?: string;
  code?: string;
}

export interface WindowStateLike {
  id?: string;
  isOpen?: boolean;
  isMinimized?: boolean;
}

export interface KeyboardBackupResult {
  ok: boolean;
  skipped?: boolean;
  canceled?: boolean;
  tone?: OsBackupToastTone;
  message?: string;
}

export interface KeyboardBackupDeps {
  getLocalState: () => Pick<
    LocalBackupState,
    | 'initialized'
    | 'supportsAutoSave'
    | 'status'
    | 'target'
    | 'isBusy'
    | 'isRestoring'
    | 'lastError'
    | 'lastNotice'
  >;
  initializeLocal: () => Promise<unknown>;
  runConfiguredBackup: () => Promise<TrayBackupActionResult>;
  performManualBackup: () => Promise<boolean>;
  notify?: (message: string, tone: OsBackupToastTone) => void;
}

export function isSaveShortcutEvent(event: SaveShortcutKeyEventLike): boolean {
  const hasPrimaryModifier = Boolean(event.ctrlKey) || Boolean(event.metaKey);
  if (!hasPrimaryModifier || event.altKey || event.shiftKey) {
    return false;
  }
  const codeMatch = event.code === 'KeyS';
  const keyMatch = typeof event.key === 'string' && event.key.toLowerCase() === 's';
  return codeMatch || keyMatch;
}

export function hasOpenBlockingDomModal(doc: Pick<Document, 'querySelector'> | null | undefined): boolean {
  if (!doc || typeof doc.querySelector !== 'function') return false;
  return Boolean(
    doc.querySelector(
      '[role="dialog"][aria-modal="true"], [data-os-modal-open="true"], [data-os-popover-open="true"]'
    )
  );
}

export function resolveTopmostClosableWindowId(
  windows: Record<string, WindowStateLike | undefined>,
  windowOrder: readonly string[],
  openWindows: readonly string[] = []
): string | null {
  const seen = new Set<string>();
  const candidates: string[] = [];

  for (let i = windowOrder.length - 1; i >= 0; i--) {
    const id = windowOrder[i];
    if (!id || seen.has(id)) continue;
    seen.add(id);
    candidates.push(id);
  }

  for (let i = openWindows.length - 1; i >= 0; i--) {
    const id = openWindows[i];
    if (!id || seen.has(id)) continue;
    seen.add(id);
    candidates.push(id);
  }

  for (const id of candidates) {
    if (id === 'main_os') continue;
    const win = windows[id];
    if (win?.isOpen && !win.isMinimized) {
      return id;
    }
  }

  return null;
}

let activeShortcutBackupPromise: Promise<KeyboardBackupResult> | null = null;

async function getDefaultKeyboardBackupDeps(): Promise<KeyboardBackupDeps> {
  const { getLocalBackupManager } = await import('./localBackupManager');
  const manager = getLocalBackupManager();
  return {
    getLocalState: () => manager.getState(),
    initializeLocal: () => manager.initialize(),
    runConfiguredBackup: () => runTrayLocalFolderBackup(),
    performManualBackup: () => manager.performManualBackup(),
    notify: (message, tone) => emitOsBackupToast(message, tone),
  };
}

/**
 * Runs the existing backup mechanism from Ctrl+S with single-flight protection
 * so repeated keypresses cannot trigger overlapping saves or false success alerts.
 */
export async function runKeyboardBackupShortcut(
  providedDeps?: KeyboardBackupDeps
): Promise<KeyboardBackupResult> {
  if (activeShortcutBackupPromise) {
    return {
      ok: false,
      skipped: true,
      tone: 'info',
      message: '백업이 이미 진행 중이에요.',
    };
  }

  const execute = async (): Promise<KeyboardBackupResult> => {
    const deps = providedDeps ?? (await getDefaultKeyboardBackupDeps());
    const notify = deps.notify ?? ((message, tone) => emitOsBackupToast(message, tone));
    let state = deps.getLocalState();

    if (state.isBusy || state.status === 'saving' || state.isRestoring) {
      return {
        ok: false,
        skipped: true,
        tone: 'info',
        message: '백업 또는 복원이 이미 진행 중이에요.',
      };
    }

    if (!state.initialized) {
      await deps.initializeLocal();
      state = deps.getLocalState();
    }

    if (state.isBusy || state.status === 'saving' || state.isRestoring) {
      return {
        ok: false,
        skipped: true,
        tone: 'info',
        message: '백업 또는 복원이 이미 진행 중이에요.',
      };
    }

    if (state.supportsAutoSave && state.target?.configured) {
      const result = await deps.runConfiguredBackup();
      if (!result.skipped) {
        notify(result.message, result.tone);
      }
      return {
        ok: result.ok,
        skipped: result.skipped,
        tone: result.tone,
        message: result.message,
      };
    }

    const manualOk = await deps.performManualBackup();
    const after = deps.getLocalState();

    if (manualOk && !after.lastError) {
      const msg = after.lastNotice || '수동 백업 파일 저장을 완료했어요.';
      notify(msg, 'success');
      return { ok: true, tone: 'success', message: msg };
    }

    if (after.lastError) {
      notify(after.lastError, 'error');
      return { ok: false, tone: 'error', message: after.lastError };
    }

    return { ok: false, canceled: true };
  };

  activeShortcutBackupPromise = execute().finally(() => {
    activeShortcutBackupPromise = null;
  });

  return activeShortcutBackupPromise;
}
