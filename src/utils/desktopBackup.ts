type Directory = {id: string; name: string};
type FileInfo = {name: string; size: number; lastModified: number};
interface DesktopBackup {
  current(): Promise<Directory | null>;
  select(): Promise<Directory | null>;
  stat(id: string, name: string): Promise<FileInfo>;
  list(id: string): Promise<FileInfo[]>;
  read(id: string, name: string): Promise<{name: string; content: string; lastModified: number}>;
  write(id: string, name: string, content: string): Promise<void>;
}
declare global { interface Window { cyberRabbitBackup?: DesktopBackup; } }
const nativeFiles = new WeakMap<object, {id: string; name: string}>();

export function desktopBackup(): DesktopBackup | undefined { return typeof window !== 'undefined' ? window.cyberRabbitBackup : undefined; }
export function nativeBackupDirectory(directory: Directory): FileSystemDirectoryHandle {
  const api = desktopBackup()!;
  const permission = async () => (await api.current())?.id === directory.id ? 'granted' : 'denied';
  const fileHandle = (name: string): FileSystemFileHandle => {
    const value = {
      kind: 'file', name, queryPermission: permission, requestPermission: permission,
      async getFile() {
        const result = await api.read(directory.id, name);
        return new File([result.content], result.name, {type: 'application/json', lastModified: result.lastModified});
      },
      async createWritable() {
        let content = ''; let closed = false;
        return {
          async write(data: Blob | string) {
            if (closed) throw new Error('이미 종료된 저장 작업이에요.');
            content = typeof data === 'string' ? data : await data.text();
          },
          async close() {
            if (closed) throw new Error('이미 종료된 저장 작업이에요.');
            closed = true;
            await api.write(directory.id, name, content);
          },
          async abort() { closed = true; content = ''; },
        };
      },
    };
    nativeFiles.set(value, {id: directory.id, name});
    return value as unknown as FileSystemFileHandle;
  };
  return {
    kind: 'directory', name: directory.name, queryPermission: permission, requestPermission: permission,
    async getFileHandle(name: string, options?: {create?: boolean}) {
      if (!options?.create) await api.stat(directory.id, name);
      return fileHandle(name);
    },
    async *values() { for (const entry of await api.list(directory.id)) yield fileHandle(entry.name); },
  } as unknown as FileSystemDirectoryHandle;
}
export async function backupFileInfo(handle: FileSystemFileHandle): Promise<Pick<File, 'size' | 'lastModified'>> {
  const native = nativeFiles.get(handle);
  if (native) return desktopBackup()!.stat(native.id, native.name);
  return handle.getFile();
}
