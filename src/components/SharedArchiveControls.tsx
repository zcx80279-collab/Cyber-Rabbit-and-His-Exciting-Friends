import React, {useCallback, useEffect, useRef, useState} from 'react';
import {ensureGoogleDriveAccessToken, getCurrentGoogleAccountInfo} from '../utils/googleDriveAuth';
import {LOCAL_BACKUP_DATA_CHANGED_EVENT} from '../utils/localBackupEvents';
import {subscribeLocalStorageChanges} from '../utils/localBackupManager';
import {
  appendSharedArchiveSnapshot, applySharedArchiveSnapshot, isSharedArchiveImage,
  isSharedArchiveKey, readLatestSharedArchiveSnapshot,
} from '../utils/sharedArchiveSnapshots';

type Operation = 'save' | 'auto' | 'load';

export function SharedArchiveControls({onApplying, onLoaded}: {
  onApplying: (loading: boolean) => void;
  onLoaded: () => void;
}) {
  const [automaticAccount, setAutomaticAccount] = useState<string | null>(null);
  const [busy, setBusy] = useState<Operation | null>(null);
  const [notice, setNotice] = useState('');
  const running = useRef<Operation | null>(null);

  const execute = useCallback(async (operation: Operation) => {
    if (running.current) return;
    running.current = operation;
    setBusy(operation);
    setNotice('');
    if (operation === 'load') onApplying(true);
    try {
      const token = await ensureGoogleDriveAccessToken({interactive: operation !== 'auto'});
      if (!token) throw new Error('Google Drive에 연결해 주세요.');
      if (operation === 'auto' && automaticAccount !== getCurrentGoogleAccountInfo()?.email) {
        setAutomaticAccount(null);
        throw new Error('Google 계정이 바뀌었어요. 자동 저장을 다시 켜 주세요.');
      }
      if (operation === 'load') {
        const snapshot = await readLatestSharedArchiveSnapshot(token);
        if (!snapshot) {
          setNotice('불러올 유효한 아카이브 저장본이 없어요.');
          return;
        }
        await applySharedArchiveSnapshot(snapshot);
        onLoaded();
        setNotice(`최신 공동 저장본을 불러왔어요. ${new Date(snapshot.savedAt).toLocaleString('ko-KR')}`);
      } else {
        const snapshot = await appendSharedArchiveSnapshot(token);
        setNotice(`공동 저장본을 추가했어요. ${new Date(snapshot.savedAt).toLocaleString('ko-KR')}`);
      }
    } catch (error) {
      setNotice(error instanceof Error ? error.message : '아카이브 공동 저장 작업에 실패했어요.');
    } finally {
      if (operation === 'load') onApplying(false);
      running.current = null;
      setBusy(null);
    }
  }, [automaticAccount, onApplying, onLoaded]);

  useEffect(() => {
    if (!automaticAccount) return;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const flush = () => {
      if (running.current) {
        timer = setTimeout(flush, 1000);
        return;
      }
      void execute('auto');
    };
    const schedule = () => {
      clearTimeout(timer);
      timer = setTimeout(flush, 2000);
    };
    const unsubscribe = subscribeLocalStorageChanges(key => {
      if (key === '*' || isSharedArchiveKey(key)) schedule();
    });
    const handleImage = (event: Event) => {
      const source: string = (event as CustomEvent).detail?.source ?? '';
      const match = /^idb:image:(?:save|delete):(.+)$/.exec(source);
      if (source === 'idb:character_records' || (match && isSharedArchiveImage(match[1]))) schedule();
    };
    window.addEventListener(LOCAL_BACKUP_DATA_CHANGED_EVENT, handleImage);
    return () => {
      clearTimeout(timer);
      unsubscribe();
      window.removeEventListener(LOCAL_BACKUP_DATA_CHANGED_EVENT, handleImage);
    };
  }, [automaticAccount, execute]);

  return (
    <div className="flex shrink-0 flex-wrap items-center gap-2 border-b border-[#8245ab] bg-[#1a0b2a] px-3 py-2 text-xs text-[#eed9ff]">
      <strong>아카이브 공동 저장</strong>
      <button type="button" className="rounded border border-[#a873cb] px-2 py-1 disabled:opacity-50" disabled={Boolean(busy)} onClick={() => void execute('save')}>새 저장본 만들기</button>
      <button type="button" className="rounded border border-[#a873cb] px-2 py-1 disabled:opacity-50" disabled={Boolean(busy)} onClick={() => {
        if (window.confirm('최신 공동 저장본으로 이 기기의 아카이브를 교체할까요?')) void execute('load');
      }}>최신 저장본 불러오기</button>
      <label className="flex items-center gap-1">
        <input type="checkbox" checked={Boolean(automaticAccount)} disabled={Boolean(busy)} onChange={event => {
          if (!event.target.checked) {
            setAutomaticAccount(null);
            return;
          }
          const account = getCurrentGoogleAccountInfo()?.email;
          if (account) setAutomaticAccount(account);
          else setNotice('Google 계정을 먼저 연결해 주세요.');
        }}/>자동 저장
      </label>
      {(busy || notice) && <span role="status">{busy ? 'Google Drive 작업 중…' : notice}</span>}
    </div>
  );
}
