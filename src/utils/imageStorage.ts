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

/**
 * Safely deletes unreferenced orphaned blobs (`zone_*`, `char_*`, `img_*`, `media_audio_*`)
 * from `OmnisImageDB` while strictly preserving all actively referenced keys and singleton keys.
 */
export const pruneOrphanedImages = async (activeRefs: Iterable<string | null | undefined>): Promise<number> => {
  try {
    const referencedKeys = new Set<string>(PROTECTED_SINGLETON_IMAGE_KEYS);
    for (const ref of activeRefs) {
      if (typeof ref !== 'string') continue;
      const trimmed = ref.trim();
      if (trimmed.startsWith('idb://')) {
        referencedKeys.add(trimmed.slice(6));
      } else if (trimmed) {
        referencedKeys.add(trimmed);
      }
    }

    const db = await initImageDB();
    const allKeys = await new Promise<string[]>((resolve, reject) => {
      const keys: string[] = [];
      const tx = db.transaction(STORE_NAME, 'readonly');
      const req = tx.objectStore(STORE_NAME).openKeyCursor();
      req.onsuccess = () => {
        const cursor = req.result;
        if (!cursor) return;
        keys.push(String(cursor.key));
        cursor.continue();
      };
      tx.oncomplete = () => resolve(keys);
      tx.onerror = tx.onabort = () => reject(tx.error || req.error);
    });

    const orphanKeys = allKeys.filter(
      (k) =>
        !referencedKeys.has(k) &&
        /^(zone_|char_|img_|media_audio_)/.test(k)
    );
    if (orphanKeys.length === 0) return 0;

    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      const store = tx.objectStore(STORE_NAME);
      for (const key of orphanKeys) {
        store.delete(key);
      }
      tx.oncomplete = () => resolve();
      tx.onerror = tx.onabort = () => reject(tx.error);
    });

    return orphanKeys.length;
  } catch (err) {
    console.warn('[ImageStorage] Orphan image cleanup skipped:', err);
    return 0;
  }
};


