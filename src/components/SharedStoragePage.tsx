import React, {useEffect, useState} from 'react';
import {getGoogleAuthManager} from '../utils/googleAuthManager';
import {ensureGoogleDriveAccessToken} from '../utils/googleDriveAuth';
import {checkSharedDriveFolder, listSharedDriveFolders, type SharedDriveFolder} from '../utils/googleDriveClient';
import {changeSharedFolder, EXTERNAL_PROGRAMS, readSharedFolders, SHARED_PROGRAMS, sharedAccount, type SharedFolders, type SharedProgram} from '../utils/sharedStorageConfig';
import {emitOsBackupToast} from '../utils/trayQuickBackup';

export function SharedStoragePage() {
  const [account, setAccount] = useState(sharedAccount);
  const [folders, setFolders] = useState<SharedFolders>({});
  const [status, setStatus] = useState<Partial<Record<SharedProgram, string>>>({});
  const [editing, setEditing] = useState<SharedProgram | null>(null);
  const [options, setOptions] = useState<SharedDriveFolder[]>([]);
  const [selected, setSelected] = useState('');
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState('');

  useEffect(() => getGoogleAuthManager().subscribe(() => setAccount(sharedAccount())), []);
  useEffect(() => {
    let active = true;
    setFolders({});
    setStatus({});
    setEditing(null);
    void (async () => {
      const configured = await readSharedFolders(account);
      if (!active) return;
      setFolders(configured);
      if (!account) return;
      const token = await ensureGoogleDriveAccessToken({interactive: false});
      if (!token || !active || account !== sharedAccount()) return;
      await Promise.all(Object.entries(configured).map(async ([key, folder]) => {
        const program = key as SharedProgram;
        let label = program === 'os' ? '읽기·쓰기 가능' : '읽기 가능';
        try { await checkSharedDriveFolder(token, folder.id, program === 'os'); }
        catch { label = '접근 확인 실패'; }
        if (active) setStatus(previous => ({...previous, [program]: label}));
      }));
    })().catch(error => { if (active) setNotice(String(error)); });
    return () => {active = false;};
  }, [account]);

  async function run(action: () => Promise<void>) {
    setBusy(true);
    setNotice('');
    try { await action(); }
    catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      setNotice(message);
      emitOsBackupToast(message, 'error');
    } finally {setBusy(false);}
  }

  async function choose(program: SharedProgram) {
    const token = await ensureGoogleDriveAccessToken();
    if (!token) throw new Error('Google Drive에 먼저 연결해 주세요.');
    const visible = await listSharedDriveFolders(token);
    if (sharedAccount() !== account) throw new Error('계정이 바뀌었어요. 폴더 지정을 다시 열어 주세요.');
    setOptions(visible.sort((a, b) => a.name.localeCompare(b.name, 'ko')));
    setSelected(folders[program]?.id ?? '');
    setEditing(program);
  }

  function group(title: string, programs: readonly SharedProgram[]) {
    return <section className="cyber-settings-card">
      <header><h3>{title}</h3></header>
      {programs.map(program => {
        const folder = folders[program];
        return <div key={program} className="mb-2 rounded border border-[#b085cd44] p-3 text-xs">
          <strong>{SHARED_PROGRAMS[program]}</strong>
          <p className="my-2 text-[#cbb4da]">{folder ? `${folder.name} · ${status[program] ?? '접근 확인 필요'}` : '지정되지 않음'}</p>
          <div className="cyber-settings-actions">
            <button disabled={busy || !account} onClick={() => void run(() => choose(program))}>{folder ? '폴더 변경' : '폴더 지정'}</button>
            <button disabled={busy || !folder} onClick={() => void run(async () => {
              setFolders(await changeSharedFolder(account, program, null, null));
              setEditing(null);
            })}>지정 해제</button>
          </div>
          {editing === program && <div className="mt-2 grid gap-2">
            <select aria-label={`${SHARED_PROGRAMS[program]} Drive 폴더`} className="min-w-0 rounded bg-[#1c112b] p-2" value={selected} onChange={event => setSelected(event.target.value)}>
              <option value="">Google Drive 폴더 선택</option>
              {options.map(option => <option key={option.id} value={option.id} disabled={!option.capabilities?.canListChildren || (program === 'os' && !option.capabilities.canAddChildren)}>{option.name} ({option.id})</option>)}
            </select>
            <div className="cyber-settings-actions">
              <button disabled={busy || !selected} onClick={() => void run(async () => {
                const token = await ensureGoogleDriveAccessToken();
                setFolders(await changeSharedFolder(account, program, token, selected));
                setStatus(previous => ({...previous, [program]: program === 'os' ? '읽기·쓰기 가능' : '읽기 가능'}));
                setEditing(null);
              })}>선택한 폴더 지정</button>
              <button disabled={busy} onClick={() => setEditing(null)}>취소</button>
            </div>
          </div>}
        </div>;
      })}
    </section>;
  }

  return <>
    <p className="cyber-settings-notice">{account ? '현재 Drive 권한으로 접근할 수 있는 기존 폴더를 선택하세요.' : '공동 저장소를 지정하려면 Google 계정을 먼저 연결하세요.'}</p>
    {notice && <p className="cyber-settings-notice" role="status">{notice}</p>}
    {group('자체 공동 저장소', ['os'])}
    {group('외부 프로그램 공동 저장소', EXTERNAL_PROGRAMS)}
  </>;
}
