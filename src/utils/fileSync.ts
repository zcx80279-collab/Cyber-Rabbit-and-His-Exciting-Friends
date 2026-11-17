import { initDB } from './idbStorage';

const STORE_NAME = 'appData';
const HANDLE_KEY = 'siriana_file_handle';

export interface FileSyncStatus {
  isLinked: boolean;
  fileName: string | null;
}

/**
 * Stores FileSystemFileHandle directly into IndexedDB
 */
export const saveFileHandleToIDB = async (handle: FileSystemFileHandle): Promise<void> => {
  const db = await initDB();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readwrite');
    tx.objectStore(STORE_NAME).put(handle, HANDLE_KEY);
    tx.oncomplete = () => resolve();
    tx.onabort = tx.onerror = () => reject(tx.error || new Error('저장 경로를 기억하지 못했어요.'));
  });
};

/**
 * Loads stored FileSystemFileHandle from IndexedDB
 */
export const loadFileHandleFromIDB = async (): Promise<FileSystemFileHandle | null> => {
  try {
    const db = await initDB();
    return new Promise((resolve) => {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const store = tx.objectStore(STORE_NAME);
      const req = store.get(HANDLE_KEY);
      req.onsuccess = () => resolve(req.result || null);
      req.onerror = () => resolve(null);
    });
  } catch (err) {
    console.error('Failed to load FileHandle from IndexedDB:', err);
    return null;
  }
};

/**
 * Removes stored FileSystemFileHandle from IndexedDB
 */
export const clearFileHandleFromIDB = async (): Promise<void> => {
  try {
    const db = await initDB();
    const tx = db.transaction(STORE_NAME, 'readwrite');
    const store = tx.objectStore(STORE_NAME);
    store.delete(HANDLE_KEY);
  } catch {}
};

export interface PromptSaveFileResult {
  handle: FileSystemFileHandle | null;
  errorType: 'SecurityError' | 'AbortError' | 'NotSupported' | 'Unknown' | null;
}

/**
 * Opens browser file save picker to select or create target json file
 */
export const promptSelectSaveFileHandle = async (
  suggestedName = 'siriana_main.json'
): Promise<PromptSaveFileResult> => {
  if (!('showSaveFilePicker' in window)) {
    return { handle: null, errorType: 'NotSupported' };
  }
  try {
    const handle = await (window as any).showSaveFilePicker({
      suggestedName,
      types: [
        {
          description: 'JSON Data File',
          accept: {
            'application/json': ['.json'],
          },
        },
      ],
    });
    if (handle) {
      await saveFileHandleToIDB(handle).catch(error => console.warn('Could not remember file handle:', error));
    }
    return { handle, errorType: null };
  } catch (err: any) {
    if (err.name === 'SecurityError' || (err.message && err.message.includes('Cross origin sub frames'))) {
      console.warn('showSaveFilePicker is restricted in cross-origin subframes (preview iframe).', err);
      return { handle: null, errorType: 'SecurityError' };
    }
    if (err.name === 'AbortError') {
      return { handle: null, errorType: 'AbortError' };
    }
    console.warn('Error selecting file handle:', err);
    return { handle: null, errorType: 'Unknown' };
  }
};

export const ensureFileWritePermission = async (handle: FileSystemFileHandle): Promise<boolean> => {
  try {
    if (await (handle as any).queryPermission({mode: 'readwrite'}) === 'granted') return true;
    return await (handle as any).requestPermission({mode: 'readwrite'}) === 'granted';
  } catch { return false; }
};

/**
 * Overwrites data directly to the given FileSystemFileHandle without triggering a download
 */
export const writeToFileHandleSilently = async (
  handle: FileSystemFileHandle,
  content: Blob | string
): Promise<boolean> => {
  try {
    await writeToFileHandle(handle, content);
    return true;
  } catch (err) {
    console.error('Failed silent write to FileHandle:', err);
    return false;
  }
};

export async function writeToFileHandle(handle: FileSystemFileHandle, content: Blob | string): Promise<void> {
  if (!await ensureFileWritePermission(handle)) throw new Error('저장 폴더에 쓸 권한이 없어요. 폴더를 다시 지정해 주세요.');
  const writable = await (handle as any).createWritable();
  try { await writable.write(content); await writable.close(); }
  catch (error) { await writable.abort().catch(() => {}); throw error; }
}

/**
 * Generates a formatted date string for manual backup exports: siriana_backup_YYYYMMDD_HHMM.json
 */
export const generateDatedBackupFileName = (): string => {
  const now = new Date();
  const year = now.getFullYear();
  const month = String(now.getMonth() + 1).padStart(2, '0');
  const day = String(now.getDate()).padStart(2, '0');
  const hours = String(now.getHours()).padStart(2, '0');
  const mins = String(now.getMinutes()).padStart(2, '0');
  const seconds = String(now.getSeconds()).padStart(2, '0');
  const millis = String(now.getMilliseconds()).padStart(3, '0');
  return `siriana_backup_${year}${month}${day}_${hours}${mins}${seconds}_${millis}.json`;
};
