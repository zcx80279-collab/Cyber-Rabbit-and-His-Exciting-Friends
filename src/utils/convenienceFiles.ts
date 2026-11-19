import {initDB} from './idbStorage';
import {dropDirectory, saveDroppedFiles} from '../components/DesktopTools';

export type StoredDestination = 'browser' | 'mobile-device';
export type SavedFile = {id: string; name: string; blob: Blob; modified: number};
export type FileRow = {
  name: string;
  kind: 'file' | 'directory';
  modified?: number;
  size?: number;
  file?: SavedFile;
  handle?: any;
  pathKey?: string;
};

export interface DeviceFolderTarget {
  pathKey: string;
  label: string;
  handle: any;
}

const BROWSER_STORE = 'convenience_files_v1';
const MOBILE_DEVICE_STORE = 'convenience_mobile_device_files_v1';
const HIDDEN_LIST_KEY_PREFIX = 'cyber_rabbit_conv_hidden_v1_';

function resolveIdbStoreKey(destination: StoredDestination): string {
  return destination === 'mobile-device' ? MOBILE_DEVICE_STORE : BROWSER_STORE;
}

async function filesTransaction<T>(
  storeKey: string,
  change: (files: SavedFile[]) => {files: SavedFile[]; value: T}
): Promise<T> {
  const db = await initDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction('appData', 'readwrite');
    const store = tx.objectStore('appData');
    const req = store.get(storeKey);
    let value: T;
    req.onsuccess = () => {
      try {
        const result = change(req.result || []);
        value = result.value;
        store.put(result.files, storeKey);
      } catch (error) {
        tx.abort();
        reject(error);
      }
    };
    tx.oncomplete = () => resolve(value);
    tx.onabort = tx.onerror = () => reject(tx.error || new Error('파일을 저장하지 못했어요.'));
  });
}

export function readHiddenEntryKeys(scope: 'device' | 'drive'): Set<string> {
  if (typeof window === 'undefined') return new Set();
  try {
    const raw = window.localStorage.getItem(`${HIDDEN_LIST_KEY_PREFIX}${scope}`);
    if (!raw) return new Set();
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return new Set();
    return new Set(parsed.filter((item): item is string => typeof item === 'string' && item.length > 0));
  } catch {
    return new Set();
  }
}

export function addHiddenEntryKey(scope: 'device' | 'drive', key: string): void {
  if (typeof window === 'undefined' || !key) return;
  const set = readHiddenEntryKeys(scope);
  set.add(key);
  try {
    window.localStorage.setItem(`${HIDDEN_LIST_KEY_PREFIX}${scope}`, JSON.stringify(Array.from(set)));
  } catch {
    // Ignore storage quota restrictions.
  }
}

export function clearHiddenEntryKeys(scope: 'device' | 'drive'): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.removeItem(`${HIDDEN_LIST_KEY_PREFIX}${scope}`);
  } catch {
    // Ignore storage restrictions.
  }
}

export async function readBrowserFiles(destination: StoredDestination = 'browser'): Promise<FileRow[]> {
  const storeKey = resolveIdbStoreKey(destination);
  const db = await initDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction('appData', 'readonly');
    const req = tx.objectStore('appData').get(storeKey);
    tx.oncomplete = () =>
      resolve(
        (req.result || []).map((file: SavedFile) => ({
          name: file.name,
          kind: 'file' as const,
          size: file.blob?.size ?? 0,
          modified: file.modified,
          file,
          pathKey: `${destination}:${file.id}`,
        }))
      );
    tx.onerror = tx.onabort = () => reject(tx.error);
  });
}

export function uniqueName(name: string, existing: Set<string>): string {
  let next = name;
  let n = 1;
  const dot = name.lastIndexOf('.');
  while (existing.has(next)) {
    next = dot > 0 ? `${name.slice(0, dot)} (${n++})${name.slice(dot)}` : `${name} (${n++})`;
  }
  return next;
}

export async function ensureDirectoryReadWritePermission(
  handle: any,
  requestIfNeeded = true
): Promise<boolean> {
  if (!handle) return false;
  if (typeof handle.queryPermission === 'function') {
    const currentState = await handle.queryPermission({mode: 'readwrite'});
    if (currentState === 'granted') return true;
  }
  if (requestIfNeeded && typeof handle.requestPermission === 'function') {
    const requested = await handle.requestPermission({mode: 'readwrite'});
    return requested === 'granted';
  }
  return typeof handle.queryPermission !== 'function';
}

export async function saveConvenienceFiles(
  files: FileList | File[],
  destination: 'browser' | 'device' | 'mobile-device',
  current?: any
): Promise<number> {
  const incoming = Array.from(files);
  if (destination === 'device') {
    const root = await dropDirectory();
    if (!root) throw new Error('기기 폴더를 먼저 연결해 주세요.');
    if (!current || current === root) return saveDroppedFiles(incoming);
    if (!(await ensureDirectoryReadWritePermission(root, true))) {
      throw new Error('파일 저장 권한이 필요해요. 연결된 기기 폴더 접근을 허용해 주세요.');
    }
    const existing = new Set<string>();
    for await (const [name] of current.entries()) existing.add(name);
    let count = 0;
    for (const file of incoming) {
      const name = uniqueName(file.name, existing);
      const handle = await current.getFileHandle(name, {create: true});
      const writer = await handle.createWritable();
      try {
        await writer.write(file);
        await writer.close();
      } catch (error) {
        await writer.abort().catch(() => {});
        throw error;
      }
      existing.add(name);
      count++;
    }
    return count;
  }
  const storeKey = resolveIdbStoreKey(destination);
  return filesTransaction(storeKey, old => {
    const names = new Set(old.map(f => f.name));
    const saved = incoming.map(file => {
      const name = uniqueName(file.name, names);
      names.add(name);
      return {id: crypto.randomUUID(), name, blob: file, modified: file.lastModified || Date.now()};
    });
    return {files: [...old, ...saved], value: saved.length};
  });
}

export function renameBrowserFile(
  id: string,
  name: string,
  destination: StoredDestination = 'browser'
): Promise<void> {
  return filesTransaction(resolveIdbStoreKey(destination), files => {
    if (files.some(f => f.id !== id && f.name === name)) throw new Error('같은 이름의 파일이 있어요.');
    return {files: files.map(f => (f.id === id ? {...f, name} : f)), value: undefined};
  });
}

export async function deleteBrowserFile(
  id: string,
  destination: StoredDestination = 'browser'
): Promise<{removed: boolean; remainingCount: number}> {
  if (!id) {
    throw new Error('삭제할 파일 식별자가 없습니다.');
  }
  return filesTransaction(resolveIdbStoreKey(destination), files => {
    const next = files.filter(f => f.id !== id);
    if (next.length === files.length) {
      throw new Error('목록에서 해당 파일을 찾지 못했습니다. 목록을 새로고침한 뒤 다시 시도해 주세요.');
    }
    return {
      files: next,
      value: {removed: true, remainingCount: next.length},
    };
  });
}

export async function moveStoredFile(options: {
  file: SavedFile;
  fromDestination: StoredDestination;
  toDestination: StoredDestination | 'device';
  targetDeviceHandle?: any;
}): Promise<{finalName: string}> {
  const {file, fromDestination, toDestination, targetDeviceHandle} = options;
  if (fromDestination === toDestination) {
    throw new Error('원본 위치와 이동할 위치가 같습니다.');
  }

  if (toDestination === 'device') {
    if (!targetDeviceHandle) {
      throw new Error('이동할 대상 기기 폴더를 찾지 못했습니다.');
    }
    if (!(await ensureDirectoryReadWritePermission(targetDeviceHandle, true))) {
      throw new Error('대상 기기 폴더에 대한 쓰기 권한이 허용되지 않았습니다.');
    }
    const existing = new Set<string>();
    for await (const [name] of targetDeviceHandle.entries()) existing.add(name);
    const finalName = uniqueName(file.name, existing);
    const createdHandle = await targetDeviceHandle.getFileHandle(finalName, {create: true});
    const writer = await createdHandle.createWritable();
    try {
      await writer.write(file.blob);
      await writer.close();
    } catch (error) {
      await writer.abort().catch(() => {});
      await targetDeviceHandle.removeEntry(finalName).catch(() => {});
      throw new Error(
        `대상 기기 폴더에 파일을 쓰지 못해 이동을 취소했습니다. 원본 파일은 유지되었습니다. (${error instanceof Error ? error.message : String(error)})`
      );
    }

    // Verify file exists in destination before removing from source.
    try {
      const verifiedFile = await (await targetDeviceHandle.getFileHandle(finalName)).getFile();
      if (verifiedFile.size !== file.blob.size) {
        throw new Error('복사된 파일 크기가 원본과 일치하지 않습니다.');
      }
    } catch (verifyError) {
      await targetDeviceHandle.removeEntry(finalName).catch(() => {});
      throw new Error(
        `이동 후 파일 검증에 실패해 원본 파일을 유지했습니다. (${verifyError instanceof Error ? verifyError.message : String(verifyError)})`
      );
    }

    await deleteBrowserFile(file.id, fromDestination);
    return {finalName};
  }

  // Move between 'browser' and 'mobile-device' IDB stores: write target first, verify, then remove source.
  const targetStoreKey = resolveIdbStoreKey(toDestination);
  const newId = crypto.randomUUID();
  const finalName = await filesTransaction(targetStoreKey, old => {
    const names = new Set(old.map(f => f.name));
    const resolvedName = uniqueName(file.name, names);
    const movedEntry: SavedFile = {
      id: newId,
      name: resolvedName,
      blob: file.blob,
      modified: file.modified || Date.now(),
    };
    return {files: [...old, movedEntry], value: resolvedName};
  });

  try {
    await deleteBrowserFile(file.id, fromDestination);
  } catch (sourceDeleteError) {
    // Rollback the duplicate in target store so nothing becomes inconsistent.
    await deleteBrowserFile(newId, toDestination).catch(() => {});
    throw new Error(
      `원본 목록 정리에 실패해 이동을 되돌렸습니다. (${sourceDeleteError instanceof Error ? sourceDeleteError.message : String(sourceDeleteError)})`
    );
  }

  return {finalName};
}

export async function readDeviceFiles(handle: any, parentPathKey = ''): Promise<FileRow[]> {
  if (!(await ensureDirectoryReadWritePermission(handle, false))) {
    throw new Error('기기 폴더 접근 권한이 필요해요. 연결된 폴더의 권한을 다시 허용해 주세요.');
  }
  const hiddenKeys = readHiddenEntryKeys('device');
  const rows: FileRow[] = [];
  for await (const [name, entry] of handle.entries()) {
    const pathKey = parentPathKey ? `${parentPathKey}/${name}` : name;
    if (hiddenKeys.has(pathKey)) continue;
    if (entry.kind === 'directory') {
      rows.push({name, kind: 'directory', handle: entry, pathKey});
    } else {
      const file = await entry.getFile();
      rows.push({
        name,
        kind: 'file',
        modified: file.lastModified,
        size: file.size,
        handle: entry,
        pathKey,
      });
    }
  }
  return rows.sort((a, b) =>
    a.kind === b.kind ? a.name.localeCompare(b.name, 'ko') : a.kind === 'directory' ? -1 : 1
  );
}

export async function listDeviceFolders(
  rootHandle: any,
  maxDepth = 4
): Promise<DeviceFolderTarget[]> {
  if (!rootHandle) return [];
  if (!(await ensureDirectoryReadWritePermission(rootHandle, false))) {
    return [];
  }

  const rootName = rootHandle.name || '연결된 기기 폴더';
  const targets: DeviceFolderTarget[] = [
    {pathKey: '', label: `${rootName} (최상위)`, handle: rootHandle},
  ];

  const walk = async (dirHandle: any, prefixPath: string, prefixLabel: string, depth: number) => {
    if (depth >= maxDepth) return;
    const subdirs: Array<{name: string; handle: any}> = [];
    for await (const [name, entry] of dirHandle.entries()) {
      if (entry.kind === 'directory') {
        subdirs.push({name, handle: entry});
      }
    }
    subdirs.sort((a, b) => a.name.localeCompare(b.name, 'ko'));
    for (const sub of subdirs) {
      const nextPath = prefixPath ? `${prefixPath}/${sub.name}` : sub.name;
      const nextLabel = `${prefixLabel} / ${sub.name}`;
      targets.push({pathKey: nextPath, label: nextLabel, handle: sub.handle});
      await walk(sub.handle, nextPath, nextLabel, depth + 1);
    }
  };

  await walk(rootHandle, '', rootName, 0);
  return targets;
}

export function isSameOrDescendantPath(sourcePath: string, candidatePath: string): boolean {
  const normalizedSource = sourcePath.replace(/^\/+|\/+$/g, '');
  const normalizedCandidate = candidatePath.replace(/^\/+|\/+$/g, '');
  if (!normalizedSource) return true;
  return (
    normalizedCandidate === normalizedSource ||
    normalizedCandidate.startsWith(`${normalizedSource}/`)
  );
}

async function entryExistsInDirectory(dirHandle: any, name: string): Promise<boolean> {
  try {
    await dirHandle.getFileHandle(name);
    return true;
  } catch (err: any) {
    if (err?.name && err.name !== 'NotFoundError' && err.name !== 'TypeMismatchError') {
      throw err;
    }
  }
  try {
    await dirHandle.getDirectoryHandle(name);
    return true;
  } catch (err: any) {
    if (err?.name && err.name !== 'NotFoundError' && err.name !== 'TypeMismatchError') {
      throw err;
    }
  }
  return false;
}

async function copyDeviceFileHandle(sourceFileHandle: any, targetDirHandle: any, targetName: string): Promise<void> {
  const sourceFile = await sourceFileHandle.getFile();
  const destHandle = await targetDirHandle.getFileHandle(targetName, {create: true});
  const writer = await destHandle.createWritable();
  try {
    await writer.write(sourceFile);
    await writer.close();
  } catch (error) {
    await writer.abort().catch(() => {});
    await targetDirHandle.removeEntry(targetName).catch(() => {});
    throw error;
  }
  const verified = await (await targetDirHandle.getFileHandle(targetName)).getFile();
  if (verified.size !== sourceFile.size) {
    await targetDirHandle.removeEntry(targetName).catch(() => {});
    throw new Error(`복사된 파일(${targetName})의 크기가 원본과 일치하지 않습니다.`);
  }
}

async function copyDeviceDirectoryHandle(
  sourceDirHandle: any,
  targetParentHandle: any,
  targetName: string
): Promise<void> {
  const createdDir = await targetParentHandle.getDirectoryHandle(targetName, {create: true});
  try {
    for await (const [childName, childEntry] of sourceDirHandle.entries()) {
      if (childEntry.kind === 'directory') {
        await copyDeviceDirectoryHandle(childEntry, createdDir, childName);
      } else {
        await copyDeviceFileHandle(childEntry, createdDir, childName);
      }
    }
  } catch (error) {
    await targetParentHandle.removeEntry(targetName, {recursive: true}).catch(() => {});
    throw error;
  }
}

export async function moveDeviceEntry(options: {
  sourceParentHandle: any;
  targetParentHandle: any;
  entry: Pick<FileRow, 'name' | 'kind' | 'handle'>;
  sourcePathKey: string;
  targetPathKey: string;
}): Promise<void> {
  const {sourceParentHandle, targetParentHandle, entry, sourcePathKey, targetPathKey} = options;
  if (!sourceParentHandle || !targetParentHandle || !entry.handle) {
    throw new Error('이동할 파일 또는 폴더의 접근 핸들이 유효하지 않습니다.');
  }

  const currentParentPath = sourcePathKey.includes('/')
    ? sourcePathKey.slice(0, sourcePathKey.lastIndexOf('/'))
    : '';
  if (currentParentPath === targetPathKey) {
    throw new Error('원본 위치와 이동할 위치가 같습니다.');
  }
  if (entry.kind === 'directory' && isSameOrDescendantPath(sourcePathKey, targetPathKey)) {
    throw new Error('폴더를 자기 자신이나 하위 폴더 안으로 이동할 수 없습니다.');
  }

  const hasSourcePerm = await ensureDirectoryReadWritePermission(sourceParentHandle, true);
  const hasTargetPerm = await ensureDirectoryReadWritePermission(targetParentHandle, true);
  if (!hasSourcePerm || !hasTargetPerm) {
    throw new Error('원본 또는 대상 폴더의 쓰기 권한이 허용되지 않아 이동할 수 없습니다.');
  }

  if (await entryExistsInDirectory(targetParentHandle, entry.name)) {
    throw new Error(`대상 폴더에 이미 같은 이름(「${entry.name}」)의 항목이 있어 이동을 중단했습니다. 원본은 유지됩니다.`);
  }

  if (entry.kind === 'directory') {
    await copyDeviceDirectoryHandle(entry.handle, targetParentHandle, entry.name);
    try {
      await sourceParentHandle.removeEntry(entry.name, {recursive: true});
    } catch (removeErr) {
      // Remove copied folder if source could not be removed so user isn't misled.
      await targetParentHandle.removeEntry(entry.name, {recursive: true}).catch(() => {});
      throw new Error(
        `원본 폴더 정리에 실패해 이동을 취소하고 원본을 유지했습니다. (${removeErr instanceof Error ? removeErr.message : String(removeErr)})`
      );
    }
  } else {
    await copyDeviceFileHandle(entry.handle, targetParentHandle, entry.name);
    try {
      await sourceParentHandle.removeEntry(entry.name);
    } catch (removeErr) {
      await targetParentHandle.removeEntry(entry.name).catch(() => {});
      throw new Error(
        `원본 파일 정리에 실패해 이동을 취소하고 원본을 유지했습니다. (${removeErr instanceof Error ? removeErr.message : String(removeErr)})`
      );
    }
  }
}

export async function deleteDeviceEntry(
  parentHandle: any,
  entry: Pick<FileRow, 'name' | 'kind'>
): Promise<void> {
  if (!parentHandle) {
    throw new Error('연결된 기기 폴더 핸들을 찾지 못했습니다.');
  }
  const hasPerm = await ensureDirectoryReadWritePermission(parentHandle, true);
  if (!hasPerm) {
    throw new Error('기기 폴더의 삭제 권한이 허용되지 않았습니다.');
  }
  if (!(await entryExistsInDirectory(parentHandle, entry.name))) {
    throw new Error(`「${entry.name}」 항목이 이미 존재하지 않거나 접근할 수 없습니다.`);
  }
  await parentHandle.removeEntry(
    entry.name,
    entry.kind === 'directory' ? {recursive: true} : undefined
  );
  if (await entryExistsInDirectory(parentHandle, entry.name)) {
    throw new Error(`「${entry.name}」 항목 삭제가 완료되지 않았습니다.`);
  }
}
