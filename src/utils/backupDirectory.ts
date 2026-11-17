import {initDB} from './idbStorage';
import {desktopBackup, nativeBackupDirectory} from './desktopBackup';
export const BACKUP_FILE_NAME = 'siriana_main.json';
const KEY = 'siriana_backup_directory_v1';
export async function loadBackupDirectory(): Promise<FileSystemDirectoryHandle | null> {
  const native = desktopBackup();
  if (native) { const directory = await native.current(); return directory ? nativeBackupDirectory(directory) : null; }
  const db = await initDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction('appData', 'readonly');
    const req = tx.objectStore('appData').get(KEY);
    req.onsuccess = () => resolve(req.result || null);
    req.onerror = () => reject(req.error);
  });
}
export async function pickBackupDirectory(): Promise<FileSystemDirectoryHandle> {
  const native = desktopBackup();
  if (native) {
    const directory = await native.select();
    if (!directory) throw new DOMException('폴더 선택을 취소했어요.', 'AbortError');
    return nativeBackupDirectory(directory);
  }
  if (!('showDirectoryPicker' in window)) throw new Error('저장 폴더 지정은 PC Chrome·Edge에서 지원돼요. 여기서는 EXPORT와 RESTORE_DATA를 사용해 주세요.');
  const handle: FileSystemDirectoryHandle = await (window as any).showDirectoryPicker({mode: 'readwrite', id: 'siriana-backups'});
  const db = await initDB();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction('appData', 'readwrite');
    tx.objectStore('appData').put(handle, KEY);
    tx.oncomplete = () => resolve();
    tx.onerror = tx.onabort = () => reject(tx.error || new Error('선택한 폴더를 기억하지 못했어요.'));
  });
  return handle;
}
export function canPickBackupDirectory(): boolean {
  return !!desktopBackup() || 'showDirectoryPicker' in window;
}
export async function ensureDirectoryPermission(handle: FileSystemDirectoryHandle, mode: 'read' | 'readwrite'): Promise<boolean> {
  try {
    if (await (handle as any).queryPermission({mode}) === 'granted') return true;
    return await (handle as any).requestPermission({mode}) === 'granted';
  } catch { return false; }
}
export async function readDirectoryBackup(handle: FileSystemDirectoryHandle): Promise<File> {
  const file = await handle.getFileHandle(BACKUP_FILE_NAME);
  return file.getFile();
}
