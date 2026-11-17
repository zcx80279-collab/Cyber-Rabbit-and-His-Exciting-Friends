import React, {useCallback, useEffect, useRef, useState} from 'react';
import {RefreshCw, RotateCcw} from 'lucide-react';
import {backupFileInfo} from '../utils/desktopBackup';

type Backup = {handle: FileSystemFileHandle; modified: number; size: number};

export function BackupList({directoryHandle, onRestore}: {
  directoryHandle: FileSystemDirectoryHandle | null;
  onRestore: (handle: FileSystemFileHandle) => void | Promise<void>;
}) {
  const [files, setFiles] = useState<Backup[]>([]);
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState(false);
  const generation = useRef(0);
  const refresh = useCallback(async (requestPermission = false) => {
    const current = ++generation.current;
    setFiles([]);
    setNotice('');
    if (!directoryHandle) return;
    setBusy(true);
    try {
      const handle = directoryHandle as FileSystemDirectoryHandle & {
        queryPermission: (options: {mode: string}) => Promise<PermissionState>;
        requestPermission: (options: {mode: string}) => Promise<PermissionState>;
        values: () => AsyncIterable<FileSystemHandle>;
      };
      let permission = await handle.queryPermission({mode: 'read'});
      if (permission !== 'granted' && requestPermission) permission = await handle.requestPermission({mode: 'read'});
      if (permission !== 'granted') {
        if (current === generation.current) setNotice('새로고침을 눌러 저장 폴더의 백업 목록을 불러오세요.');
        return;
      }
      const rows: Backup[] = [];
      for await (const entry of handle.values()) {
        if (entry.kind !== 'file' || !/^siriana_.*\.json$/i.test(entry.name)) continue;
        const fileHandle = entry as FileSystemFileHandle;
        const file = await backupFileInfo(fileHandle);
        rows.push({handle: fileHandle, modified: file.lastModified, size: file.size});
      }
      if (current === generation.current) setFiles(rows.sort((a, b) => b.modified - a.modified));
    } catch {
      if (current === generation.current) setNotice('백업 목록을 불러오지 못했어요. 저장 폴더 연결을 확인해 주세요.');
    } finally {
      if (current === generation.current) setBusy(false);
    }
  }, [directoryHandle]);
  useEffect(() => { void refresh(); return () => { generation.current++; }; }, [refresh]);
  if (!directoryHandle) return null;
  return <section aria-label="저장 폴더의 백업 목록" style={{marginTop: 12, borderTop: '1px solid #b085cd55', paddingTop: 10}}>
    <div style={{display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8}}>
      <h4 style={{fontSize: 12}}>저장된 백업</h4>
      <button type="button" disabled={busy} onClick={() => void refresh(true)} style={{display: 'flex', alignItems: 'center', gap: 4, fontSize: 11}}><RefreshCw size={13}/>새로고침</button>
    </div>
    {notice && <p role="status" style={{fontSize: 11, marginTop: 8}}>{notice}</p>}
    {!busy && !notice && !files.length && <p style={{fontSize: 11, marginTop: 8}}>이 폴더에 저장된 백업이 없어요.</p>}
    <div style={{maxHeight: 180, overflowY: 'auto'}}>{files.map(row => <div key={row.handle.name} style={{display: 'flex', alignItems: 'center', gap: 8, padding: '8px 0', borderBottom: '1px solid #b085cd22'}}>
      <div style={{flex: 1, minWidth: 0, fontSize: 11, overflowWrap: 'anywhere'}}>{row.handle.name}<small style={{display: 'block', color: '#b39bc6'}}>{new Date(row.modified).toLocaleString('ko-KR')} · {Math.ceil(row.size / 1024).toLocaleString()} KB</small></div>
      <button type="button" disabled={busy} onClick={async () => {
        setBusy(true);
        try { await onRestore(row.handle); } catch { setNotice('백업을 복원하지 못했어요. 파일을 확인해 주세요.'); }
        finally { setBusy(false); }
      }} style={{display: 'flex', alignItems: 'center', gap: 4, fontSize: 11}}><RotateCcw size={13}/>복원</button>
    </div>)}</div>
  </section>;
}
