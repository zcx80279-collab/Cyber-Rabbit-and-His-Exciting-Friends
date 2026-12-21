import {withoutRetiredFeatures} from './retiredFeatures';
import {createDatabaseConnection, readDatabaseValue} from './databaseConnection';
import {notifyLocalBackupDataChanged} from './localBackupEvents';
import { LoadedImageRecord } from './imageFileLoader';
import type { ConvenienceShortcut } from './convenienceShortcuts';

export interface LoreEntry {
  id: string;
  folderId?: string;
  code: string;
  title: string;
  category: '기술' | '세력' | '인물' | '세계관' | '지역' | '사건';
  subCategory?: string;
  tagText?: string;
  refCategory?: 'face' | 'outfit' | 'body' | 'illust';
  appModule: string;
  summary: string;
  details: string;
  securityLevel: 'LEVEL 1' | 'LEVEL 2' | 'LEVEL 3' | 'CLASSIFIED';
  updatedAt: string;
  imageUrl?: string;
  palette?: string[];
}

const DB_NAME = 'OmnisLoreDB';
const STORE_NAME = 'appData';
const DB_VERSION = 3;

export interface ZoneImages {
  main: string | null;
  bgSlot: string | null;
  cardMain: string | null;
  cardLeft: string | null;
  cardRight: string | null;
  background?: string | null;
  banner?: string | null;
}

export type FolderType = 'gallery' | 'link' | 'media_dashboard' | 'unclassified' | 'archive';

export interface MediaDashboardState {
  mediaItems?: Array<{
    id: string;
    name: string;
    url: string;
    type: 'video' | 'image';
    size?: string;
    date?: string;
  }>;
  activeMediaId?: string;
}

export interface BookmarkLink {
  id: string;
  folderId: string;
  title: string;
  url: string;
  description?: string;
  tags?: string[];
  createdAt: string;
}

export interface PersistedWindowState {
  id: string;
  title: string;
  isOpen: boolean;
  isMinimized: boolean;
  isMaximized: boolean;
  isPinned: boolean;
  position: { x: number; y: number };
  size?: { width: number; height: number };
}

export interface SavedAppState {
  loreEntries: LoreEntry[];
  loreImage: string | null;
  zoneImages?: ZoneImages;
  folders?: Array<{ id: string; name: string; category: string; type?: FolderType }>;
  galleryImages?: LoadedImageRecord[];
  bookmarks?: BookmarkLink[];
  mediaDashboard?: MediaDashboardState;
  mediaSlides?: string[];
  tracks?: Array<{ id: string; title: string; artist: string; duration: number; url?: string }>;
  bannerImage?: string | null;
  windows?: Record<string, PersistedWindowState>;
  windowOrder?: string[];
  currentFolderId?: string;
  activeFolder?: string;
  updatedAt?: string;
  dashboardSlotTypesVersion?: number;
  archiveWindowTypeVersion?: number;
  collectionWindowTypeVersion?: number;
  /** 삭제된 다이어리의 남은 값. purgeDiaryData 가 비운다. */
  diaryEntries?: unknown[];
  conveniencePc?: ConvenienceShortcut[];
  convenienceTablet?: ConvenienceShortcut[];
}

export const initDB = createDatabaseConnection(DB_NAME, STORE_NAME, DB_VERSION);

let saveQueue: Promise<void> = Promise.resolve();

/**
 * IndexedDB에 OS 상태를 실시간 병합 저장합니다.
 * 부분 상태(Partial<SavedAppState>)만 전달해도 기존 저장된 다른 필드(예: galleryImages, windows 등)가 유지됩니다.
 */
export const saveAppState = (partialState: Partial<SavedAppState>): Promise<void> => {
  const operation = saveQueue.then(async () => {
    const db = await initDB();
    // Read and merge in one transaction so another tab cannot overwrite fields.
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      const store = tx.objectStore(STORE_NAME);
      const req = store.get('app_state');
      req.onsuccess = () => {
        try {
        const merged = { ...(req.result || {loreEntries: [], loreImage: null}) };
        for (const [key, value] of Object.entries(partialState)) if (value !== undefined) merged[key] = value;
        merged.updatedAt = new Date().toISOString();
        store.put(withoutRetiredFeatures(merged), 'app_state');
        } catch (error) {tx.abort(); reject(error);}
      };
      tx.oncomplete = () => {
        // Window layout (position/size/z-order) changes are not user data; skip full-backup cascades.
        const keys = Object.keys(partialState);
        const layoutOnly = keys.every((key) => key === 'windows' || key === 'windowOrder');
        if (keys.length > 0 && !layoutOnly) {
          notifyLocalBackupDataChanged('idb:app_state');
        }
        resolve();
      };
      tx.onerror = tx.onabort = () => reject(tx.error || new Error('저장 트랜잭션이 중단됐어요.'));
    });
  });
  // Keep background saves handled, but let explicit callers await the real error.
  saveQueue = operation.catch((error) => {
    console.error('Failed to save state to IndexedDB:', error);
    window.dispatchEvent(new CustomEvent('omnis-save-error', {detail: String(error?.message || error)}));
  });
  return operation;
};

export const loadAppState = async (): Promise<SavedAppState | null> => {
  try {
    const db = await initDB();
    const saved = await readDatabaseValue<SavedAppState>(db, STORE_NAME, 'app_state');
    if (!saved) return null;
    return withoutRetiredFeatures(saved);
  } catch (err) {
    console.error('Failed to load state from IndexedDB:', err);
    throw err;
  }
};
