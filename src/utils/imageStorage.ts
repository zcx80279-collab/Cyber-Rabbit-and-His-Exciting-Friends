import {createDatabaseConnection, readDatabaseValue} from './databaseConnection';
import {notifyLocalBackupDataChanged} from './localBackupEvents';
const DB_NAME = 'OmnisImageDB';
const STORE_NAME = 'images';
const DB_VERSION = 3;

export const initImageDB = createDatabaseConnection(DB_NAME, STORE_NAME, DB_VERSION);

export const saveImage = async (id: string, imageBlob: Blob): Promise<void> => {
  const db = await initImageDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readwrite');
    tx.objectStore(STORE_NAME).put(imageBlob, id);
    tx.oncomplete = () => {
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
      notifyLocalBackupDataChanged(`idb:image:delete:${id}`);
      resolve();
    };
    tx.onerror = tx.onabort = () => reject(tx.error || new Error('이미지 저장이 중단됐어요.'));
  });
};
export const dataUrlToBlob = (dataUrl: string): Blob => {
  const arr = dataUrl.split(',');
  const mime = arr[0].match(/:(.*?);/)![1];
  const bstr = atob(arr[1]);
  let n = bstr.length;
  const u8arr = new Uint8Array(n);
  while (n--) {
    u8arr[n] = bstr.charCodeAt(n);
  }
  return new Blob([u8arr], { type: mime });
};

export const persistImageToIdb = async (dataUrl: string, prefix: string): Promise<string> => {
  if (!dataUrl.startsWith('data:image/')) return dataUrl;
  const blob = dataUrlToBlob(dataUrl);
  const imageKey = `${prefix}_${Date.now()}`;
  await saveImage(imageKey, blob);
  return `idb://${imageKey}`;
};

