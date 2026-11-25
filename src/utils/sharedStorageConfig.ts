import {createDatabaseConnection, readDatabaseValue} from './databaseConnection';
import {getCurrentGoogleAccountInfo} from './googleDriveAuth';
import {checkSharedDriveFolder} from './googleDriveClient';

export const SHARED_PROGRAMS = {os: 'Cyber Rabbit OS', diary: '다이어리', talk: '러비러비톡', lavi: '라비'} as const;
export type SharedProgram = keyof typeof SHARED_PROGRAMS;
export const EXTERNAL_PROGRAMS = ['diary', 'talk', 'lavi'] as const;
export type SharedFolder = {id: string; name: string};
export type SharedFolders = Partial<Record<SharedProgram, SharedFolder>>;

const STORE = 'state';
const connect = createDatabaseConnection('CyberRabbitSharedStorage', STORE, 1);
export const SHARED_FOLDERS_CHANGED = 'cyberrabbit-shared-folders-changed';

export function sharedAccount(): string {
  return getCurrentGoogleAccountInfo()?.email.trim().toLowerCase() ?? '';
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
  return account ? (await readSharedState<SharedFolders>(`folders:${account}`)) ?? {} : {};
}

export async function changeSharedFolder(account: string, program: SharedProgram, token: string | null, id: string | null): Promise<SharedFolders> {
  if (!account || account !== sharedAccount()) throw new Error('Google 계정이 바뀌었어요. 다시 시도해 주세요.');
  if (id && !token) throw new Error('Google Drive에 먼저 연결해 주세요.');
  const folder = id && token ? await checkSharedDriveFolder(token, id, program === 'os') : null;
  if (account !== sharedAccount()) throw new Error('Google 계정이 바뀌었어요. 다시 시도해 주세요.');
  const folders = await updateSharedState<SharedFolders>(`folders:${account}`, previous => {
    const next = {...previous};
    if (folder) {
      if (Object.entries(next).some(([key, value]) => key !== program && value.id === folder.id)) {
        throw new Error('다른 프로그램에 이미 지정된 폴더예요.');
      }
      next[program] = {id: folder.id, name: folder.name};
    } else delete next[program];
    return next;
  });
  window.dispatchEvent(new Event(SHARED_FOLDERS_CHANGED));
  return folders;
}
