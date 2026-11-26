import {createDatabaseConnection, readDatabaseValue} from './databaseConnection';
import {getCurrentGoogleAccountInfo} from './googleDriveAuth';
import {
  checkSharedDriveTarget,
  createSharedDriveFolder,
  SHARED_DEFAULT_FOLDER_NAME,
  type SharedDriveTargetKind,
} from './googleDriveClient';

export const SHARED_PROGRAMS = {os: 'Cyber Rabbit OS', diary: '다이어리', talk: '러비러비톡', lavi: '라비'} as const;
export type SharedProgram = keyof typeof SHARED_PROGRAMS;
export const EXTERNAL_PROGRAMS = ['diary', 'talk', 'lavi'] as const;
export type SharedFolder = {
  id: string;
  name: string;
  kind?: SharedDriveTargetKind;
  parentFolderId?: string;
  parentFolderName?: string;
  updatedAt?: string;
};
export type SharedFolders = Partial<Record<SharedProgram, SharedFolder>>;

const STORE = 'state';
const connect = createDatabaseConnection('CyberRabbitSharedStorage', STORE, 1);
export const SHARED_FOLDERS_CHANGED = 'cyberrabbit-shared-folders-changed';

export function sharedAccount(): string {
  return getCurrentGoogleAccountInfo()?.email.trim().toLowerCase() ?? '';
}

export function resolveSharedStorageFolderId(target?: SharedFolder | null): string | null {
  if (!target?.id) return null;
  if (target.kind === 'file') {
    return target.parentFolderId ?? null;
  }
  return target.id;
}

export async function readSharedState<T>(key: string): Promise<T | null> {
  return readDatabaseValue<T>(await connect(), STORE, key);
}

export async function updateSharedState<T>(key: string, update: (previous: T | null) => T): Promise<T> {
  const db = await connect();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE, 'readwrite');
    const store = tx.objectStore(STORE);
    const request = store.get(key);
    let result: T;
    let error: unknown;
    request.onsuccess = () => {
      try {
        result = update(request.result ?? null);
        store.put(result, key);
      } catch (cause) {
        error = cause;
        tx.abort();
      }
    };
    tx.oncomplete = () => resolve(result);
    tx.onabort = () => reject(error ?? tx.error ?? new Error('공동 저장소 설정을 저장하지 못했어요.'));
  });
}

export async function readSharedFolders(account: string): Promise<SharedFolders> {
  const normalized = String(account || '').trim().toLowerCase();
  return normalized ? (await readSharedState<SharedFolders>(`folders:${normalized}`)) ?? {} : {};
}

async function saveSharedTargetEntry(
  account: string,
  program: SharedProgram,
  entry: SharedFolder | null
): Promise<SharedFolders> {
  const normalized = account.trim().toLowerCase();
  const folders = await updateSharedState<SharedFolders>(`folders:${normalized}`, previous => {
    const next: SharedFolders = {...(previous ?? {})};
    if (entry) {
      if (Object.entries(next).some(([key, value]) => key !== program && value?.id === entry.id)) {
        throw new Error('다른 프로그램에 이미 지정된 위치예요.');
      }
      next[program] = entry;
    } else {
      delete next[program];
    }
    return next;
  });
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new Event(SHARED_FOLDERS_CHANGED));
  }
  return folders;
}

export async function changeSharedFolder(
  account: string,
  program: SharedProgram,
  token: string | null,
  idOrUrl: string | null
): Promise<SharedFolders> {
  const normalized = String(account || '').trim().toLowerCase();
  if (!normalized || normalized !== sharedAccount()) {
    throw new Error('Google 계정이 바뀌었어요. 다시 시도해 주세요.');
  }
  if (idOrUrl && !token) {
    throw new Error('Google Drive에 먼저 연결해 주세요.');
  }
  const target =
    idOrUrl && token ? await checkSharedDriveTarget(token, idOrUrl, program === 'os') : null;
  if (normalized !== sharedAccount()) {
    throw new Error('Google 계정이 바뀌었어요. 다시 시도해 주세요.');
  }
  const entry: SharedFolder | null = target
    ? {
        id: target.id,
        name: target.name,
        kind: target.kind,
        ...(target.parentFolderId ? {parentFolderId: target.parentFolderId} : {}),
        ...(target.parentFolderName ? {parentFolderName: target.parentFolderName} : {}),
        updatedAt: new Date().toISOString(),
      }
    : null;
  return saveSharedTargetEntry(normalized, program, entry);
}

export async function createSharedStorageFolder(
  account: string,
  program: SharedProgram,
  token: string | null,
  folderName: string = `${SHARED_DEFAULT_FOLDER_NAME} (${SHARED_PROGRAMS[program]})`
): Promise<SharedFolders> {
  const normalized = String(account || '').trim().toLowerCase();
  if (!normalized || normalized !== sharedAccount()) {
    throw new Error('Google 계정이 바뀌었어요. 다시 시도해 주세요.');
  }
  if (!token) {
    throw new Error('Google Drive에 먼저 연결해 주세요.');
  }
  const created = await createSharedDriveFolder(token, folderName);
  if (normalized !== sharedAccount()) {
    throw new Error('Google 계정이 바뀌었어요. 다시 시도해 주세요.');
  }
  return saveSharedTargetEntry(normalized, program, {
    id: created.id,
    name: created.name,
    kind: 'folder',
    updatedAt: new Date().toISOString(),
  });
}
