@ -0,0 +1,32 @@
export const LOCAL_BACKUP_DATA_CHANGED_EVENT = 'cyberrabbit-local-backup-data-changed';

let suppressDepth = 0;

export function runWithoutBackupDirtyNotification<T>(fn: () => Promise<T>): Promise<T>;
export function runWithoutBackupDirtyNotification<T>(fn: () => T): T;
export function runWithoutBackupDirtyNotification<T>(fn: () => T | Promise<T>): T | Promise<T> {
  suppressDepth += 1;
  try {
    const result = fn();
    if (result && typeof (result as Promise<T>).finally === 'function') {
      return (result as Promise<T>).finally(() => {
        suppressDepth = Math.max(0, suppressDepth - 1);
      });
    }
    suppressDepth = Math.max(0, suppressDepth - 1);
    return result;
  } catch (err) {
    suppressDepth = Math.max(0, suppressDepth - 1);
    throw err;
  }
}

export function isBackupDirtyNotificationSuppressed(): boolean {
  return suppressDepth > 0;
}

export function notifyLocalBackupDataChanged(source: string): void {
  if (suppressDepth > 0) return;
  if (typeof window === 'undefined' || typeof CustomEvent === 'undefined') return;
  window.dispatchEvent(new CustomEvent(LOCAL_BACKUP_DATA_CHANGED_EVENT, { detail: { source } }));
}
