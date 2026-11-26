import {createDatabaseConnection, readDatabaseValue} from './databaseConnection';
import {getCurrentGoogleAccountInfo} from './googleDriveAuth';
import {
  checkSharedDriveTarget,
  createSharedDriveFolder,
  SHARED_DEFAULT_FOLDER_NAME,
  SHARED_WORK_OS_FOLDER_PATH,
  type SharedDriveTargetKind,
} from './googleDriveClient';
import {runWithoutBackupDirtyNotification} from './localBackupEvents';

export const SHARED_PROGRAMS = {os: 'Cyber Rabbit OS', diary: '다이어리', talk: '러비러비톡', lavi: '라비'} as const;
export type SharedProgram = keyof typeof SHARED_PROGRAMS;
export const EXTERNAL_PROGRAMS = ['diary', 'talk', 'lavi'] as const;
export type SharedFolder = {
  id: string;
  name: string;
  path?: string;
  kind?: SharedDriveTargetKind;
  parentFolderId?: string;
  parentFolderName?: string;
  updatedAt?: string;
};
export type SharedFolders = Partial<Record<SharedProgram, SharedFolder>>;

const STORE = 'state';
const connect = createDatabaseConnection('CyberRabbitSharedStorage', STORE, 1);
export const SHARED_FOLDERS_CHANGED = 'cyberrabbit-shared-folders-changed';
const LOCAL_MIRROR_PREFIX = 'cyberrabbit_shared_folders_v1:';

function localMirrorKey(normalizedAccount: string): string {
  return `${LOCAL_MIRROR_PREFIX}${normalizedAccount}`;
}

function readLocalFoldersMirror(normalizedAccount: string): SharedFolders | null {
  if (!normalizedAccount || typeof localStorage === 'undefined') return null;
  try {
    const raw = localStorage.getItem(localMirrorKey(normalizedAccount));
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return null;
    return parsed as SharedFolders;
  } catch {
    return null;
  }
}

function writeLocalFoldersMirror(normalizedAccount: string, folders: SharedFolders): void {
  if (!normalizedAccount || typeof localStorage === 'undefined') return;
  runWithoutBackupDirtyNotification(() => {
    try {
      localStorage.setItem(localMirrorKey(normalizedAccount), JSON.stringify(folders));
    } catch {
      // Ignore storage quota / private mode failures
    }
  });
}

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
  if (!normalized) return {};
  const fromIdb = await readSharedState<SharedFolders>(`folders:${normalized}`).catch(() => null);
  const mirror = readLocalFoldersMirror(normalized);
  if (fromIdb && Object.keys(fromIdb).length > 0) {
    if (!mirror || JSON.stringify(mirror) !== JSON.stringify(fromIdb)) {
      writeLocalFoldersMirror(normalized, fromIdb);
    }
    return fromIdb;
  }
  if (mirror && Object.keys(mirror).length > 0) {
    await updateSharedState<SharedFolders>(`folders:${normalized}`, () => ({...mirror})).catch(() => {});
    return mirror;
  }
  return fromIdb ?? {};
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
  writeLocalFoldersMirror(normalized, folders);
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
        path: target.path || target.name,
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
  folderName: string = program === 'os'
    ? SHARED_WORK_OS_FOLDER_PATH
    : `${SHARED_DEFAULT_FOLDER_NAME} (${SHARED_PROGRAMS[program]})`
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
    path: created.path || created.name,
    kind: 'folder',
    ...(created.parentFolderId ? {parentFolderId: created.parentFolderId} : {}),
    ...(created.parentFolderName ? {parentFolderName: created.parentFolderName} : {}),
    updatedAt: new Date().toISOString(),
  });
}

/**
 * Ensures the default Ravi/shared OS folder (`매직토끼의 두근두근 데이터 > 사이버 토끼 OS`)
 * is designated for the active account without creating duplicate folders.
 * If the user has already designated an OS folder, returns the existing configuration untouched.
 */
export async function ensureDefaultSharedOsFolder(
  account: string,
  token: string
): Promise<SharedFolders> {
  const normalized = String(account || '').trim().toLowerCase();
  if (!normalized || normalized !== sharedAccount()) {
    throw new Error('Google 계정이 바뀌었어요. 다시 시도해 주세요.');
  }
  const existing = await readSharedFolders(normalized);
  if (existing.os?.id) {
    return existing;
  }
  return createSharedStorageFolder(normalized, 'os', token, SHARED_WORK_OS_FOLDER_PATH);
}
