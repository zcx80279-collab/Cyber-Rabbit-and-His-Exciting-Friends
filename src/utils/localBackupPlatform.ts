import { Capacitor, registerPlugin } from '@capacitor/core';

export type LocalBackupPlatformKind = 'windows-electron' | 'android-saf' | 'web';

export interface AutoSaveTargetInfo {
  configured: boolean;
  accessible: boolean;
  needsPermissionPrompt?: boolean;
  fileName?: string;
  filePath?: string;
  uri?: string;
  updatedAt?: string;
  errorCode?: string;
  error?: string;
}

export interface SelectAutoSaveTargetResult extends AutoSaveTargetInfo {
  canceled?: boolean;
}

export interface WriteAutoSaveResult {
  ok: boolean;
  accessLost?: boolean;
  needsPermissionPrompt?: boolean;
  bytesWritten?: number;
  fileName?: string;
  filePath?: string;
  uri?: string;
  savedAt?: string;
  errorCode?: string;
  error?: string;
}

export interface ManualBackupResult {
  ok: boolean;
  canceled?: boolean;
  fileName?: string;
  filePath?: string;
  uri?: string;
  bytesWritten?: number;
  savedAt?: string;
  error?: string;
}

export interface OpenRestoreFileResult {
  ok: boolean;
  canceled?: boolean;
  fileName?: string;
  filePath?: string;
  uri?: string;
  content?: string;
  byteLength?: number;
  error?: string;
}

export interface RestoreReadProgressInfo {
  stage: 'picking' | 'reading';
  percent?: number;
  detail?: string;
}

export interface LocalBackupPlatformDriver {
  readonly kind: LocalBackupPlatformKind;
  readonly supportsPersistentAutoSave: boolean;
  getAutoSaveTarget: () => Promise<AutoSaveTargetInfo>;
  selectAutoSaveTarget: (options?: {
    defaultFileName?: string;
    mode?: 'create' | 'open';
  }) => Promise<SelectAutoSaveTargetResult>;
  writeAutoSave: (payload: {
    content: string | string[];
    requireExisting?: boolean;
  }) => Promise<WriteAutoSaveResult>;
  clearAutoSaveTarget: () => Promise<{ ok: boolean }>;
  manualBackupSave: (payload: {
    content: string | string[];
    defaultFileName: string;
  }) => Promise<ManualBackupResult>;
  openRestoreFile: (
    onProgress?: (info: RestoreReadProgressInfo) => void
  ) => Promise<OpenRestoreFileResult>;
  requestAutoSavePermission?: () => Promise<AutoSaveTargetInfo>;
}

interface AndroidOpenRestoreNativeResult extends OpenRestoreFileResult {
  tempPath?: string;
  byteLength?: number;
}

interface AndroidReadChunkResult {
  ok: boolean;
  dataBase64?: string;
  bytesRead?: number;
  eof?: boolean;
  error?: string;
}

interface CapacitorLocalBackupPlugin {
  getAutoSaveTarget(): Promise<AutoSaveTargetInfo>;
  selectAutoSaveTarget(options?: {
    defaultFileName?: string;
    mode?: 'create' | 'open';
  }): Promise<SelectAutoSaveTargetResult>;
  writeAutoSave(options: { content: string }): Promise<WriteAutoSaveResult>;
  clearAutoSaveTarget(): Promise<{ ok: boolean }>;
  manualBackupSave(options: {
    content: string;
    defaultFileName: string;
  }): Promise<ManualBackupResult>;
  openRestoreFile(): Promise<AndroidOpenRestoreNativeResult>;
  readRestoreFileChunk?(options: {
    tempPath: string;
    offset: number;
    length: number;
  }): Promise<AndroidReadChunkResult>;
  cleanupRestoreTempFile?(options: { tempPath?: string }): Promise<{ ok: boolean }>;
}

const AndroidLocalBackup = registerPlugin<CapacitorLocalBackupPlugin>('LocalBackup');

// Dedicated IndexedDB store for Web FileSystemFileHandle persistence (separate from OS user data)
const WEB_HANDLE_DB_NAME = 'CyberRabbitLocalBackupHandleDB';
const WEB_HANDLE_STORE = 'handles';
const WEB_HANDLE_KEY = 'auto_save_handle';

interface WebFileHandleLike {
  name: string;
  queryPermission?: (descriptor: { mode: 'read' | 'readwrite' }) => Promise<'granted' | 'denied' | 'prompt'>;
  requestPermission?: (descriptor: { mode: 'read' | 'readwrite' }) => Promise<'granted' | 'denied' | 'prompt'>;
  createWritable: () => Promise<{
    write: (data: string | Blob) => Promise<void>;
    close: () => Promise<void>;
  }>;
  getFile: () => Promise<File>;
}

function openWebHandleDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(WEB_HANDLE_DB_NAME, 1);
    req.onupgradeneeded = () => {
      if (!req.result.objectStoreNames.contains(WEB_HANDLE_STORE)) {
        req.result.createObjectStore(WEB_HANDLE_STORE);
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error || new Error('로컬 백업 핸들 저장소를 열지 못했어요.'));
  });
}

async function readWebStoredHandle(): Promise<WebFileHandleLike | null> {
  if (typeof indexedDB === 'undefined') return null;
  try {
    const db = await openWebHandleDb();
    try {
      return await new Promise<WebFileHandleLike | null>((resolve, reject) => {
        const tx = db.transaction(WEB_HANDLE_STORE, 'readonly');
        const req = tx.objectStore(WEB_HANDLE_STORE).get(WEB_HANDLE_KEY);
        tx.oncomplete = () => resolve((req.result as WebFileHandleLike | undefined) ?? null);
        tx.onerror = tx.onabort = () => reject(tx.error || req.error);
      });
    } finally {
      db.close();
    }
  } catch {
    return null;
  }
}

async function writeWebStoredHandle(handle: WebFileHandleLike | null): Promise<void> {
  if (typeof indexedDB === 'undefined') return;
  const db = await openWebHandleDb();
  try {
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(WEB_HANDLE_STORE, 'readwrite');
      const store = tx.objectStore(WEB_HANDLE_STORE);
      if (handle) store.put(handle, WEB_HANDLE_KEY);
      else store.delete(WEB_HANDLE_KEY);
      tx.oncomplete = () => resolve();
      tx.onerror = tx.onabort = () => reject(tx.error);
    });
  } finally {
    db.close();
  }
}

function canUseWebFileSystemAccess(): boolean {
  if (typeof window === 'undefined') return false;
  if (typeof (window as any).showSaveFilePicker !== 'function') return false;
  try {
    if (window.self !== window.top) return false;
  } catch {
    return false;
  }
  return true;
}

function triggerJsonDownloadFallback(content: string | string[], fileName: string): void {
  const blob = new Blob(Array.isArray(content) ? content : [content], {
    type: 'application/json;charset=utf-8',
  });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = fileName;
  anchor.style.display = 'none';
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  setTimeout(() => URL.revokeObjectURL(url), 5000);
}

function openJsonViaFileInput(): Promise<OpenRestoreFileResult> {
  return new Promise((resolve) => {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = '.json,application/json';
    input.style.display = 'none';
    let settled = false;
    const finish = (res: OpenRestoreFileResult) => {
      if (settled) return;
      settled = true;
      input.remove();
      resolve(res);
    };
    input.addEventListener('change', async () => {
      const file = input.files?.[0];
      if (!file) {
        finish({ ok: true, canceled: true });
        return;
      }
      try {
        const content = await file.text();
        finish({ ok: true, canceled: false, fileName: file.name, content });
      } catch (err: any) {
        finish({ ok: false, canceled: false, error: err?.message || '파일을 읽지 못했어요.' });
      }
    });
    input.addEventListener('cancel', () => finish({ ok: true, canceled: true }));
    document.body.appendChild(input);
    input.click();
  });
}

function createElectronDriver(): LocalBackupPlatformDriver {
  const bridge = window.cyberRabbitDesktop!.localBackup!;
  return {
    kind: 'windows-electron',
    supportsPersistentAutoSave: true,
    getAutoSaveTarget: () => bridge.getAutoSaveTarget(),
    selectAutoSaveTarget: (options) => bridge.selectAutoSaveTarget(options),
    writeAutoSave: (payload) => bridge.writeAutoSave(payload),
    clearAutoSaveTarget: () => bridge.clearAutoSaveTarget(),
    manualBackupSave: (payload) => bridge.manualBackupSave(payload),
    openRestoreFile: async (onProgress) => {
      onProgress?.({
        stage: 'picking',
        percent: 8,
        detail: 'PC에서 JSON 백업 파일을 선택해 주세요…',
      });
      const result = await bridge.openRestoreFile();
      if (result?.ok && !result.canceled) {
        onProgress?.({
          stage: 'reading',
          percent: 38,
          detail: '선택한 백업 파일 데이터를 읽어왔어요.',
        });
      }
      return result;
    },
  };
}

function decodeBase64ChunkToBytes(b64: string): Uint8Array {
  const binary = atob(b64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

async function readStagedAndroidRestoreViaChunks(
  tempPath: string,
  plugin: CapacitorLocalBackupPlugin,
  totalBytes?: number,
  onProgress?: (info: RestoreReadProgressInfo) => void
): Promise<string> {
  if (typeof plugin.readRestoreFileChunk !== 'function') {
    throw new Error('분할 읽기 인터페이스를 사용할 수 없어요.');
  }
  const chunkSize = 512 * 1024;
  const decoder = new TextDecoder('utf-8');
  const textParts: string[] = [];
  let offset = 0;

  while (true) {
    const chunk = await plugin.readRestoreFileChunk({
      tempPath,
      offset,
      length: chunkSize,
    });
    if (!chunk.ok) {
      throw new Error(chunk.error || '백업 파일 조각을 읽지 못했어요.');
    }
    const b64 = chunk.dataBase64 || '';
    const bytesRead = Number(chunk.bytesRead || 0);
    if (b64.length > 0) {
      const bytes = decodeBase64ChunkToBytes(b64);
      textParts.push(decoder.decode(bytes, { stream: !chunk.eof }));
    }
    offset += bytesRead;
    if (totalBytes && totalBytes > 0) {
      const ratio = Math.min(1, offset / totalBytes);
      onProgress?.({
        stage: 'reading',
        percent: Math.round(18 + ratio * 24),
        detail: '백업 파일 본문을 순차적으로 읽어오는 중…',
      });
    }
    if (chunk.eof || bytesRead <= 0) {
      const tail = decoder.decode();
      if (tail) textParts.push(tail);
      break;
    }
  }

  return textParts.join('');
}

async function readStagedAndroidRestoreFile(
  tempPath: string,
  plugin: CapacitorLocalBackupPlugin,
  convertFileSrcFn: (path: string) => string,
  totalBytes?: number,
  onProgress?: (info: RestoreReadProgressInfo) => void
): Promise<string> {
  onProgress?.({
    stage: 'reading',
    percent: 22,
    detail: '선택한 백업 파일 데이터를 읽어오는 중…',
  });
  try {
    if (typeof convertFileSrcFn === 'function' && typeof fetch === 'function') {
      const localUrl = convertFileSrcFn(tempPath);
      if (localUrl && localUrl !== tempPath) {
        const response = await fetch(localUrl, { cache: 'no-store' });
        if (response.ok) {
          return await response.text();
        }
      }
    }
  } catch {
    // Fall back to safe chunked reader below
  }

  return readStagedAndroidRestoreViaChunks(tempPath, plugin, totalBytes, onProgress);
}

export function createAndroidSafDriver(
  plugin: CapacitorLocalBackupPlugin = AndroidLocalBackup,
  convertFileSrcFn: (path: string) => string = (p) => Capacitor.convertFileSrc(p)
): LocalBackupPlatformDriver {
  return {
    kind: 'android-saf',
    supportsPersistentAutoSave: true,
    getAutoSaveTarget: () => plugin.getAutoSaveTarget(),
    selectAutoSaveTarget: (options) => plugin.selectAutoSaveTarget(options),
    writeAutoSave: ({ content }) =>
      plugin.writeAutoSave({
        content: Array.isArray(content) ? content.join('') : content,
      }),
    clearAutoSaveTarget: () => plugin.clearAutoSaveTarget(),
    manualBackupSave: (payload) =>
      plugin.manualBackupSave({
        ...payload,
        content: Array.isArray(payload.content)
          ? payload.content.join('')
          : payload.content,
      }),
    openRestoreFile: async (onProgress) => {
      let tempPath: string | undefined;
      try {
        onProgress?.({
          stage: 'picking',
          percent: 6,
          detail: '기기에서 JSON 백업 파일을 선택해 주세요…',
        });
        const res = await plugin.openRestoreFile();
        if (!res || res.canceled || !res.ok) {
          return res || { ok: false, canceled: false, error: '백업 파일을 열지 못했어요.' };
        }
        if (typeof res.content === 'string') {
          onProgress?.({
            stage: 'reading',
            percent: 38,
            detail: '백업 파일 읽기가 완료되었어요.',
          });
          return res;
        }
        tempPath = res.tempPath;
        if (!tempPath) {
          return {
            ok: false,
            canceled: false,
            error: '안드로이드 임시 백업 파일 경로를 확인하지 못했어요.',
          };
        }
        const content = await readStagedAndroidRestoreFile(
          tempPath,
          plugin,
          convertFileSrcFn,
          res.byteLength,
          onProgress
        );
        return {
          ok: true,
          canceled: false,
          fileName: res.fileName,
          uri: res.uri,
          byteLength: res.byteLength,
          content,
        };
      } catch (err: any) {
        return {
          ok: false,
          canceled: false,
          error: err?.message || '백업 파일을 읽는 중 오류가 발생했어요.',
        };
      } finally {
        if (tempPath && typeof plugin.cleanupRestoreTempFile === 'function') {
          void plugin.cleanupRestoreTempFile({ tempPath }).catch(() => {});
        }
      }
    },
  };
}

function createWebDriver(): LocalBackupPlatformDriver {
  const supportsFs = canUseWebFileSystemAccess();

  return {
    kind: 'web',
    supportsPersistentAutoSave: supportsFs,
    getAutoSaveTarget: async () => {
      if (!supportsFs) return { configured: false, accessible: false };
      const handle = await readWebStoredHandle();
      if (!handle) return { configured: false, accessible: false };
      try {
        const perm = handle.queryPermission
          ? await handle.queryPermission({ mode: 'readwrite' })
          : 'granted';
        if (perm === 'granted') {
          await handle.getFile();
          return {
            configured: true,
            accessible: true,
            fileName: handle.name,
          };
        }
        if (perm === 'prompt') {
          return {
            configured: true,
            accessible: false,
            needsPermissionPrompt: true,
            fileName: handle.name,
            errorCode: 'PERMISSION_PROMPT',
            error: '브라우저를 다시 시작해 파일 쓰기 권한을 다시 허용하거나 파일을 재지정해야 해요.',
          };
        }
        return {
          configured: true,
          accessible: false,
          fileName: handle.name,
          errorCode: 'PERMISSION_REVOKED',
          error: '백업 파일 접근 권한이 거부되었어요. 파일을 다시 지정해 주세요.',
        };
      } catch {
        return {
          configured: true,
          accessible: false,
          fileName: handle.name,
          errorCode: 'FILE_NOT_FOUND',
          error: '지정한 백업 파일에 접근할 수 없어요. 파일을 다시 지정해 주세요.',
        };
      }
    },
    requestAutoSavePermission: async () => {
      const handle = await readWebStoredHandle();
      if (!handle) return { configured: false, accessible: false };
      try {
        const perm = handle.requestPermission
          ? await handle.requestPermission({ mode: 'readwrite' })
          : 'denied';
        if (perm === 'granted') {
          await handle.getFile();
          return { configured: true, accessible: true, fileName: handle.name };
        }
        return {
          configured: true,
          accessible: false,
          fileName: handle.name,
          errorCode: 'PERMISSION_REVOKED',
          error: '파일 쓰기 권한이 허용되지 않았어요. 백업 파일을 다시 지정해 주세요.',
        };
      } catch {
        return {
          configured: true,
          accessible: false,
          fileName: handle.name,
          errorCode: 'FILE_NOT_FOUND',
          error: '지정한 백업 파일에 접근할 수 없어요. 백업 파일을 다시 지정해 주세요.',
        };
      }
    },
    selectAutoSaveTarget: async (options) => {
      if (!supportsFs) {
        return {
          canceled: false,
          configured: false,
          accessible: false,
          error:
            '현재 브라우저 환경에서는 로컬 파일 자동 덮어쓰기를 지원하지 않아요. Windows PC 앱 또는 Android 앱에서 사용해 주세요.',
        };
      }
      try {
        const handle: WebFileHandleLike = await (window as any).showSaveFilePicker({
          suggestedName: options?.defaultFileName || 'cyberrabbit-os-backup.json',
          types: [
            {
              description: 'JSON 백업 파일',
              accept: { 'application/json': ['.json'] },
            },
          ],
        });
        await writeWebStoredHandle(handle);
        return {
          canceled: false,
          configured: true,
          accessible: true,
          fileName: handle.name,
          updatedAt: new Date().toISOString(),
        };
      } catch (err: any) {
        if (err?.name === 'AbortError') {
          return { canceled: true, configured: false, accessible: false };
        }
        return {
          canceled: false,
          configured: false,
          accessible: false,
          error: err?.message || '백업 파일을 지정하지 못했어요.',
        };
      }
    },
    writeAutoSave: async ({ content }) => {
      const handle = await readWebStoredHandle();
      if (!handle) {
        return {
          ok: false,
          accessLost: true,
          errorCode: 'NOT_CONFIGURED',
          error: '지정된 자동 저장 파일이 없어요.',
        };
      }
      try {
        const perm = handle.queryPermission
          ? await handle.queryPermission({ mode: 'readwrite' })
          : 'granted';
        if (perm !== 'granted') {
          return {
            ok: false,
            accessLost: true,
            needsPermissionPrompt: perm === 'prompt',
            fileName: handle.name,
            errorCode: 'PERMISSION_REVOKED',
            error: '백업 파일 쓰기 권한을 다시 허용하거나 파일을 재지정해 주세요.',
          };
        }
        const contentBlob = Array.isArray(content)
          ? new Blob(content, { type: 'application/json' })
          : new Blob([content], { type: 'application/json' });
        const expectedBytes = contentBlob.size;
        if (expectedBytes <= 0) {
          return {
            ok: false,
            accessLost: false,
            fileName: handle.name,
            errorCode: 'INVALID_CONTENT',
            error: '저장할 백업 데이터가 비어 있어요.',
          };
        }
        const writable = await handle.createWritable();
        await writable.write(contentBlob);
        await writable.close();
        if (typeof handle.getFile === 'function') {
          const verifiedFile = await handle.getFile();
          if (!verifiedFile || verifiedFile.size !== expectedBytes || verifiedFile.size === 0) {
            return {
              ok: false,
              accessLost: true,
              fileName: handle.name,
              errorCode: 'IO_ERROR',
              error: '지정한 위치에 실제 백업 파일이 저장되지 않았어요. 권한과 경로를 확인해 주세요.',
            };
          }
        }
        return {
          ok: true,
          bytesWritten: expectedBytes,
          fileName: handle.name,
          savedAt: new Date().toISOString(),
        };
      } catch (err: any) {
        return {
          ok: false,
          accessLost: true,
          fileName: handle.name,
          errorCode: 'IO_ERROR',
          error: err?.message || '지정한 백업 파일에 저장할 수 없어요. 파일을 다시 지정해 주세요.',
        };
      }
    },
    clearAutoSaveTarget: async () => {
      await writeWebStoredHandle(null);
      return { ok: true };
    },
    manualBackupSave: async ({ content, defaultFileName }) => {
      const contentBlob = Array.isArray(content)
        ? new Blob(content, { type: 'application/json' })
        : new Blob([content], { type: 'application/json' });
      const expectedBytes = contentBlob.size;
      if (expectedBytes <= 0) {
        return { ok: false, canceled: false, error: '저장할 백업 데이터가 비어 있어요.' };
      }
      if (supportsFs) {
        try {
          const handle: WebFileHandleLike = await (window as any).showSaveFilePicker({
            suggestedName: defaultFileName,
            types: [
              {
                description: 'JSON 백업 파일',
                accept: { 'application/json': ['.json'] },
              },
            ],
          });
          const writable = await handle.createWritable();
          await writable.write(contentBlob);
          await writable.close();
          if (typeof handle.getFile === 'function') {
            const verifiedFile = await handle.getFile();
            if (!verifiedFile || verifiedFile.size !== expectedBytes || verifiedFile.size === 0) {
              return {
                ok: false,
                canceled: false,
                error: '선택한 위치에 실제 백업 파일이 저장되지 않았어요.',
              };
            }
          }
          return {
            ok: true,
            canceled: false,
            fileName: handle.name,
            bytesWritten: expectedBytes,
            savedAt: new Date().toISOString(),
          };
        } catch (err: any) {
          if (err?.name === 'AbortError') return { ok: true, canceled: true };
          return { ok: false, canceled: false, error: err?.message || '수동 백업에 실패했어요.' };
        }
      }
      triggerJsonDownloadFallback(content, defaultFileName);
      return {
        ok: true,
        canceled: false,
        fileName: defaultFileName,
        bytesWritten: expectedBytes,
        savedAt: new Date().toISOString(),
      };
    },
    openRestoreFile: async () => {
      if (supportsFs && typeof (window as any).showOpenFilePicker === 'function') {
        try {
          const [handle] = await (window as any).showOpenFilePicker({
            multiple: false,
            types: [
              {
                description: 'JSON 백업 파일',
                accept: { 'application/json': ['.json'] },
              },
            ],
          });
          if (!handle) return { ok: true, canceled: true };
          const file: File = await handle.getFile();
          const content = await file.text();
          return { ok: true, canceled: false, fileName: file.name, content };
        } catch (err: any) {
          if (err?.name === 'AbortError') return { ok: true, canceled: true };
          return { ok: false, canceled: false, error: err?.message || '백업 파일을 열지 못했어요.' };
        }
      }
      return openJsonViaFileInput();
    },
  };
}

export function detectLocalBackupDriver(): LocalBackupPlatformDriver {
  if (typeof window !== 'undefined' && window.cyberRabbitDesktop?.localBackup) {
    return createElectronDriver();
  }
  try {
    if (Capacitor.isNativePlatform() && Capacitor.getPlatform() === 'android') {
      return createAndroidSafDriver();
    }
  } catch {
    // Non-Capacitor environment
  }
  return createWebDriver();
}

export function getBackupPlatformLabel(kind: LocalBackupPlatformKind): string {
  if (kind === 'windows-electron') return 'Windows (Electron 파일 시스템)';
  if (kind === 'android-saf') return 'Android (SAF 지속 접근 권한)';
  return '웹 브라우저';
}
