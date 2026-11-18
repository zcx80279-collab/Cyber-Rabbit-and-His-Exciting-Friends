import {initDB} from './idbStorage';
import {dropDirectory, saveDroppedFiles} from '../components/DesktopTools';
export type SavedFile = {id: string; name: string; blob: Blob; modified: number};
export type FileRow = {name: string; kind: 'file' | 'directory'; modified?: number; size?: number; file?: SavedFile; handle?: any};
const BROWSER_STORE = 'convenience_files_v1';
const MOBILE_DEVICE_STORE = 'convenience_mobile_device_files_v1';

function resolveIdbStoreKey(destination: 'browser' | 'mobile-device'): string {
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
    const req = store.get(storeKey); let value: T;
    req.onsuccess = () => {try {const result = change(req.result || []); value = result.value; store.put(result.files, storeKey);} catch(error) {tx.abort(); reject(error);}};
    tx.oncomplete = () => resolve(value);
    tx.onabort = tx.onerror = () => reject(tx.error || new Error('파일을 저장하지 못했어요.'));
  });
}

export async function readBrowserFiles(destination: 'browser' | 'mobile-device' = 'browser'): Promise<FileRow[]> {
  const storeKey = resolveIdbStoreKey(destination);
  const db = await initDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction('appData', 'readonly');
    const req = tx.objectStore('appData').get(storeKey);
    tx.oncomplete = () => resolve((req.result || []).map((file: SavedFile) => ({name: file.name, kind: 'file', size: file.blob.size, modified: file.modified, file})));
    tx.onerror = tx.onabort = () => reject(tx.error);
  });
}

export function uniqueName(name: string, existing: Set<string>) {
  let next = name, n = 1; const dot = name.lastIndexOf('.');
  while(existing.has(next)) next = dot > 0 ? `${name.slice(0,dot)} (${n++})${name.slice(dot)}` : `${name} (${n++})`;
  return next;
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
    if (await root.queryPermission({mode:'readwrite'}) !== 'granted' && await root.requestPermission({mode:'readwrite'}) !== 'granted') throw new Error('파일 저장 권한이 필요해요. 기기 폴더 연결을 눌러 주세요.');
    const existing = new Set<string>();for await (const [name] of current.entries()) existing.add(name);
    let count = 0;
    for (const file of incoming) {const name = uniqueName(file.name,existing);const handle = await current.getFileHandle(name,{create:true});const writer = await handle.createWritable();try {await writer.write(file);await writer.close();} catch(error) {await writer.abort().catch(()=>{});throw error;} existing.add(name);count++;}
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
  destination: 'browser' | 'mobile-device' = 'browser'
): Promise<void> {
  return filesTransaction(resolveIdbStoreKey(destination), files => {
    if (files.some(f => f.id !== id && f.name === name)) throw new Error('같은 이름의 파일이 있어요.');
    return {files: files.map(f => f.id === id ? {...f, name} : f), value: undefined};
  });
}

export function deleteBrowserFile(
  id: string,
  destination: 'browser' | 'mobile-device' = 'browser'
): Promise<void> {
  return filesTransaction(resolveIdbStoreKey(destination), files => ({
    files: files.filter(f => f.id !== id),
    value: undefined,
  }));
}

export async function readDeviceFiles(handle: any): Promise<FileRow[]> {
  if(await handle.queryPermission({mode:'readwrite'})!=='granted')throw new Error('기기 폴더 접근 권한이 필요해요. 「기기 폴더 연결」을 눌러 다시 선택해 주세요.');
  const rows:FileRow[]=[];
  for await(const [name,entry] of handle.entries()) {if(entry.kind==='directory')rows.push({name,kind:'directory',handle:entry});else {const file=await entry.getFile();rows.push({name,kind:'file',modified:file.lastModified,size:file.size,handle:entry});}}
  return rows.sort((a,b)=>a.kind===b.kind?a.name.localeCompare(b.name,'ko'):a.kind==='directory'?-1:1);
}
