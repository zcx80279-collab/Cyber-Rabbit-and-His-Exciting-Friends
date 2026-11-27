import React, {useCallback, useEffect, useState} from 'react';
import {getGoogleAuthManager, type GoogleAuthState} from '../utils/googleAuthManager';
import {withGoogleDriveTokenRetry} from '../utils/googleDriveAuth';
import {
  listSharedDriveFolders,
  listSharedDriveJsonFiles,
  SHARED_DEFAULT_FOLDER_NAME,
  SHARED_WORK_OS_FOLDER_PATH,
  type SharedDriveFileEntry,
  type SharedDriveFolder,
} from '../utils/googleDriveClient';
import {
  inspectSharedProgramTarget,
  loadOsSharedArchiveFromDrive,
  saveOsSharedArchiveNow,
  type SharedTargetInspection,
} from '../utils/sharedData';
import {
  changeSharedFolder,
  createSharedStorageFolder,
  EXTERNAL_PROGRAMS,
  readSharedFolders,
  SHARED_FOLDERS_CHANGED,
  SHARED_PROGRAMS,
  sharedAccount,
  type SharedFolder,
  type SharedFolders,
  type SharedProgram,
} from '../utils/sharedStorageConfig';
import {emitOsBackupToast} from '../utils/trayQuickBackup';
import {DriveStorageManagerModal} from './DriveStorageManagerModal';
import {HardDrive} from 'lucide-react';


type SelectableDriveOption = {
  id: string;
  name: string;
  kind: 'folder' | 'file';
  disabled: boolean;
  detail: string;
};

function formatTargetTimestamp(iso?: string | null): string {
  if (!iso) return '없음';
  const time = Date.parse(iso);
  if (!Number.isFinite(time)) return iso;
  return new Date(time).toLocaleString('ko-KR');
}

function defaultFolderNameFor(program: SharedProgram): string {
  return program === 'os'
    ? SHARED_WORK_OS_FOLDER_PATH
    : `${SHARED_DEFAULT_FOLDER_NAME} (${SHARED_PROGRAMS[program]})`;
}

type ManualBackupUiStatus = {
  state: 'idle' | 'running' | 'success' | 'error';
  message: string;
};

export function SharedStoragePage() {
  const manager = getGoogleAuthManager();
  const [authState, setAuthState] = useState<GoogleAuthState>(() => manager.getState());
  const [account, setAccount] = useState(sharedAccount);
  const [folders, setFolders] = useState<SharedFolders>({});
  const [inspections, setInspections] = useState<Partial<Record<SharedProgram, SharedTargetInspection>>>({});
  const [editing, setEditing] = useState<SharedProgram | null>(null);
  const [options, setOptions] = useState<SelectableDriveOption[]>([]);
  const [loadingTargets, setLoadingTargets] = useState(false);
  const [selected, setSelected] = useState('');
  const [manualInput, setManualInput] = useState('');
  const [newFolderName, setNewFolderName] = useState('');
  const [pendingOverwriteNotice, setPendingOverwriteNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [backingUpOs, setBackingUpOs] = useState(false);
  const [backupStatus, setBackupStatus] = useState<ManualBackupUiStatus>({state: 'idle', message: ''});
  const [notice, setNotice] = useState('');
  const [isStorageManagerOpen, setIsStorageManagerOpen] = useState(false);


  useEffect(() => {
    const unsubscribe = manager.subscribe(next => {
      setAuthState(next);
      setAccount(sharedAccount());
    });
    if (!manager.getState().initialized) {
      void manager.initialize({verifyDrive: false});
    }
    return unsubscribe;
  }, [manager]);

  const refreshInspections = useCallback(
    async (
      targetAccount: string,
      configured: SharedFolders,
      interactive = false
    ) => {
      const entries = Object.entries(configured) as Array<[SharedProgram, SharedFolder]>;
      if (!targetAccount || entries.length === 0) return;
      const results = await Promise.all(
        entries.map(async ([program]) => {
          const result = await inspectSharedProgramTarget(program, {interactive});
          return [program, result] as const;
        })
      );
      if (targetAccount !== sharedAccount()) return;
      setInspections(previous => {
        const next = {...previous};
        for (const [program, result] of results) {
          if (result) next[program] = result;
        }
        return next;
      });
    },
    []
  );

  const reloadConfigured = useCallback(
    async (interactive = false) => {
      const currentAccount = sharedAccount();
      const configured = await readSharedFolders(currentAccount);
      setFolders(configured);
      if (!currentAccount) {
        setInspections({});
        return;
      }
      await refreshInspections(currentAccount, configured, interactive);
    },
    [refreshInspections]
  );

  useEffect(() => {
    let active = true;
    setFolders({});
    setInspections({});
    setEditing(null);
    setPendingOverwriteNotice(null);

    void (async () => {
      const configured = await readSharedFolders(account);
      if (!active) return;
      setFolders(configured);
      if (!account) return;
      await refreshInspections(account, configured, false);
    })().catch(error => {
      if (active) setNotice(error instanceof Error ? error.message : String(error));
    });

    const handleChanged = () => {
      if (!active) return;
      void reloadConfigured(false);
    };
    window.addEventListener(SHARED_FOLDERS_CHANGED, handleChanged);
    return () => {
      active = false;
      window.removeEventListener(SHARED_FOLDERS_CHANGED, handleChanged);
    };
  }, [account, refreshInspections, reloadConfigured]);

  async function run(action: () => Promise<void>) {
    setBusy(true);
    setNotice('');
    try {
      await action();
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      setNotice(message);
      emitOsBackupToast(message, 'error');
    } finally {
      setBusy(false);
    }
  }

  async function requireDriveAction<T>(
    work: (token: string) => Promise<T>
  ): Promise<T> {
    const result = await withGoogleDriveTokenRetry(
      {
        interactive: true,
        account,
        verifyAccount: () => sharedAccount() === account,
      },
      work
    );
    if (result === null) {
      throw new Error('Google Drive에 먼저 연결해 주세요.');
    }
    return result;
  }

  async function loadSelectableTargets(program: SharedProgram) {
    setLoadingTargets(true);
    try {
      const {visibleFolders, visibleFiles} = await requireDriveAction(async token => {
        const [driveFolders, driveFiles] = await Promise.all([
          listSharedDriveFolders(token),
          listSharedDriveJsonFiles(token).catch(() => [] as SharedDriveFileEntry[]),
        ]);
        return {visibleFolders: driveFolders, visibleFiles: driveFiles};
      });

      if (sharedAccount() !== account) {
        throw new Error('계정이 바뀌었어요. 지정 화면을 다시 열어 주세요.');
      }

      const folderMap = new Map<string, SharedDriveFolder>();
      for (const f of visibleFolders) {
        folderMap.set(f.id, f);
      }

      const resolveVisibleFolderPath = (folder: SharedDriveFolder): string => {
        const parts: string[] = [folder.name];
        const seen = new Set<string>([folder.id]);
        let parentId = folder.parents?.[0];
        let depth = 0;
        while (parentId && depth < 8 && !seen.has(parentId)) {
          seen.add(parentId);
          const parent = folderMap.get(parentId);
          if (!parent) break;
          parts.unshift(parent.name);
          parentId = parent.parents?.[0];
          depth += 1;
        }
        return parts.join(' > ');
      };

      const folderOptions: SelectableDriveOption[] = visibleFolders
        .slice()
        .sort((a, b) => resolveVisibleFolderPath(a).localeCompare(resolveVisibleFolderPath(b), 'ko'))
        .map(option => {
          const readable = option.capabilities ? option.capabilities.canListChildren !== false : true;
          const writable = option.capabilities ? option.capabilities.canAddChildren !== false : true;
          const disabled = !readable || (program === 'os' && !writable);
          const fullPath = resolveVisibleFolderPath(option);
          const detail = !readable
            ? '읽기 권한 없음'
            : program === 'os' && !writable
              ? '쓰기 권한 없음'
              : `${option.id}`;
          return {
            id: option.id,
            name: fullPath,
            kind: 'folder',
            disabled,
            detail,
          };
        });

      const fileOptions: SelectableDriveOption[] = visibleFiles
        .slice()
        .sort((a, b) => a.name.localeCompare(b.name, 'ko'))
        .map(file => {
          const parent = file.parents?.[0] ? folderMap.get(file.parents[0]) : undefined;
          const parentBlocked =
            program === 'os' && parent?.capabilities && parent.capabilities.canAddChildren === false;
          const parentPath = parent ? resolveVisibleFolderPath(parent) : undefined;
          return {
            id: file.id,
            name: file.name,
            kind: 'file',
            disabled: Boolean(parentBlocked),
            detail: parentPath ? `${parentPath} · ${file.id}` : file.id,
          };
        });

      setOptions([...folderOptions, ...fileOptions]);
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      setNotice(message);
      emitOsBackupToast(message, 'error');
    } finally {
      setLoadingTargets(false);
    }
  }

  function choose(program: SharedProgram) {
    setNewFolderName(defaultFolderNameFor(program));
    setManualInput('');
    setSelected(folders[program]?.id ?? '');
    setOptions([]);
    setNotice('');
    setEditing(program);
    void loadSelectableTargets(program);
  }

  async function assignTarget(program: SharedProgram, idOrUrl: string) {
    const activeAccount = sharedAccount() || account;
    const nextFolders = await requireDriveAction(token =>
      changeSharedFolder(activeAccount, program, token, idOrUrl)
    );
    setFolders(nextFolders);
    setEditing(null);
    setPendingOverwriteNotice(null);
    const chosen = nextFolders[program];
    if (chosen) {
      const displayPath = chosen.path || chosen.name;
      setNotice(
        `${SHARED_PROGRAMS[program]} 공동 저장 위치가「${displayPath}」(${chosen.kind === 'file' ? '파일' : '폴더'})로 지정되었어요.`
      );
      emitOsBackupToast(`${SHARED_PROGRAMS[program]} 공동 저장 위치가 저장되었어요.`, 'success');
      await refreshInspections(activeAccount, nextFolders, false);
    }
  }

  async function createAndAssignFolder(program: SharedProgram) {
    const activeAccount = sharedAccount() || account;
    const targetName = newFolderName.trim() || defaultFolderNameFor(program);
    const nextFolders = await requireDriveAction(token =>
      createSharedStorageFolder(activeAccount, program, token, targetName)
    );
    setFolders(nextFolders);
    setEditing(null);
    setPendingOverwriteNotice(null);
    const created = nextFolders[program];
    if (created) {
      const displayPath = created.path || created.name;
      setNotice(
        `Google Drive 공동 폴더「${displayPath}」을 ${SHARED_PROGRAMS[program]}에 지정했어요.`
      );
      emitOsBackupToast(`공동 폴더「${displayPath}」지정 완료`, 'success');
      await refreshInspections(activeAccount, nextFolders, false);
    }
  }

  async function handleOsSaveNow() {
    const currentTarget = folders.os;
    if (!currentTarget) {
      const msg = '공동 저장 폴더를 먼저 지정해 주세요.';
      setBackupStatus({state: 'error', message: msg});
      setNotice(msg);
      return;
    }
    const targetLabel = currentTarget.path || currentTarget.name;
    setBackingUpOs(true);
    setBackupStatus({
      state: 'running',
      message: `「${targetLabel}」공동 저장소에 수동 백업을 진행하고 있어요…`,
    });
    try {
      const saved = await saveOsSharedArchiveNow();
      const successMsg = saved
        ? `백업 완료 ·「${targetLabel}」(${formatTargetTimestamp(saved.savedAt)})`
        : `백업 완료 ·「${targetLabel}」에 이미 최신 작업 데이터가 저장되어 있어요.`;
      setBackupStatus({state: 'success', message: successMsg});
      setNotice(successMsg);
      setPendingOverwriteNotice(null);
      const activeAccount = sharedAccount() || account;
      const configured = await readSharedFolders(activeAccount);
      setFolders(configured);
      void refreshInspections(activeAccount, configured, false);
    } catch (error) {
      const detail = error instanceof Error ? error.message : String(error);
      const failMsg = `백업 실패 (기존 정상 백업본은 유지됨): ${detail}`;
      setBackupStatus({state: 'error', message: failMsg});
      setNotice(failMsg);
      emitOsBackupToast(failMsg, 'error');
    } finally {
      setBackingUpOs(false);
    }
  }

  async function handleOsLoadNow(forceOverwriteLocal = false) {
    const result = await loadOsSharedArchiveFromDrive({
      interactive: true,
      forceOverwriteLocal,
    });
    if (result.reason === 'no-target') {
      setNotice('OS 공동 저장 위치를 먼저 지정해 주세요.');
      return;
    }
    if (result.reason === 'empty') {
      setNotice('지정한 공동 저장 위치에 아직 저장된 OS 아카이브가 없어요.');
      emitOsBackupToast('저장된 공동 아카이브가 없어요.', 'info');
      return;
    }
    if (result.reason === 'local-changes' && result.snapshot) {
      setPendingOverwriteNotice(
        `이 기기에 아직 공동 저장하지 않은 아카이브 변경 사항이 있어요. Drive 최신 저장본(${formatTargetTimestamp(result.snapshot.savedAt)})으로 덮어써서 불러올까요?`
      );
      return;
    }
    setPendingOverwriteNotice(null);
    if (result.reason === 'up-to-date') {
      setNotice('현재 기기의 아카이브가 이미 Drive 최신 저장본과 일치해요.');
      emitOsBackupToast('이미 최신 아카이브 상태예요.', 'info');
    } else if (result.reason === 'applied' && result.snapshot) {
      const msg = `Drive 최신 아카이브를 불러와 적용했어요. (${formatTargetTimestamp(result.snapshot.savedAt)})`;
      setNotice(msg);
      emitOsBackupToast(msg, 'success');
    }
    const configured = await readSharedFolders(account);
    setFolders(configured);
    await refreshInspections(account, configured, false);
  }

  function renderAccessLabel(program: SharedProgram, target: SharedFolder): string {
    const inspected = inspections[program];
    if (!inspected) return '접근 상태 확인 중…';
    if (!inspected.accessible) return inspected.error ? `접근 실패 (${inspected.error})` : '접근 확인 실패';
    if (program === 'os') {
      return inspected.writable ? '읽기·쓰기(누적 저장) 가능' : '읽기만 가능 (쓰기 폴더 필요)';
    }
    return '읽기·검증 가능';
  }

  function group(title: string, subtitle: string, programs: readonly SharedProgram[]) {
    return (
      <section className="cyber-settings-card">
        <header>
          <h3>{title}</h3>
          <small>{subtitle}</small>
        </header>
        {programs.map(program => {
          const target = folders[program];
          const inspected = inspections[program];
          const latest = inspected?.latestSnapshot ?? null;
          const isOs = program === 'os';

          return (
            <div key={program} className="mb-3 rounded border border-[#b085cd44] bg-[#0e0917]/70 p-3 text-xs">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <strong className="text-[#f7e6fe]">{SHARED_PROGRAMS[program]}</strong>
                <span className="rounded border border-[#80e5ee44] bg-[#142030] px-2 py-0.5 font-mono text-[10px] text-[#80e5ee]">
                  {isOs ? '아카이브 전용 · 누적 저장' : '공통 규격 확인'}
                </span>
              </div>

              {target ? (
                <div className="my-2 space-y-1 text-[#cbb4da]">
                  <p className="flex flex-wrap items-center gap-1.5 text-[#eeddff]">
                    <span className="rounded border border-[#e5a2ff55] bg-[#2c1740] px-1.5 py-0.5 font-mono text-[10px] text-[#e5a2ff]">
                      {target.kind === 'file' ? '파일' : '폴더'}
                    </span>
                    <span className="font-semibold">{target.path || target.name}</span>
                  </p>
                  <p className="break-all font-mono text-[10px] text-[#9c84b2]">
                    ID: {target.id}
                    {target.kind === 'file' && target.parentFolderName
                      ? ` · 상위 폴더: ${target.parentFolderName}`
                      : ''}
                  </p>
                  <p className={inspected && !inspected.accessible ? 'text-[#ff9bb5]' : 'text-[#80e5ee]'}>
                    {renderAccessLabel(program, target)}
                  </p>
                  {inspected?.accessible && (
                    <div className="mt-1.5 rounded border border-[#b085cd33] bg-[#160f24] p-2 text-[11px] text-[#d9c4eb]">
                      {latest ? (
                        <>
                          <div>
                            누적 저장본 <strong>{inspected.totalSnapshots}</strong>건 · 최신 저장:{' '}
                            <strong>{formatTargetTimestamp(latest.savedAt)}</strong>
                          </div>
                          <div className="mt-0.5 font-mono text-[10px] text-[#a78fc0]">
                            기기 {latest.deviceId.slice(0, 8)} ·{' '}
                            {isOs
                              ? inspected.isSyncedWithLatest
                                ? '현재 기기 아카이브와 일치'
                                : inspected.hasUnpushedLocalChanges
                                  ? '이 기기에 미저장 변경 사항 있음'
                                  : '새 공동 저장본 불러오기 가능'
                              : inspected.isSyncedWithLatest
                                ? '최신 저장본 검증 완료'
                                : '새 저장본 확인됨'}
                          </div>
                        </>
                      ) : (
                        <div className="text-[#a78fc0]">
                          지정된 위치에 아직 저장된 공통 규격 데이터가 없어요.
                        </div>
                      )}
                    </div>
                  )}
                </div>
              ) : (
                <p className="my-2 text-[#9c84b2]">지정되지 않음</p>
              )}

              <div className="cyber-settings-actions">
                <button
                  type="button"
                  disabled={busy || backingUpOs || !account}
                  onClick={() => choose(program)}
                >
                  {target ? '파일·위치 변경' : '파일·폴더 지정'}
                </button>
                {isOs && (
                  <button
                    type="button"
                    className="cyber-settings-primary"
                    data-testid="shared-storage-manual-backup-button"
                    disabled={busy || backingUpOs || !account || !target}
                    onClick={() => void handleOsSaveNow()}
                  >
                    {backingUpOs ? '백업 중…' : '백업하기'}
                  </button>
                )}
                {target && (
                  <button
                    type="button"
                    disabled={busy || backingUpOs || !account}
                    onClick={() =>
                      void run(async () => {
                        const result = await inspectSharedProgramTarget(program, {interactive: true});
                        if (result) {
                          setInspections(previous => ({...previous, [program]: result}));
                          setNotice(
                            result.accessible
                              ? `${SHARED_PROGRAMS[program]} 공동 저장소 상태를 확인했어요.`
                              : `${SHARED_PROGRAMS[program]} 접근 확인에 실패했어요: ${result.error || ''}`
                          );
                        }
                      })
                    }
                  >
                    {isOs ? '최신 상태 확인' : '저장본 확인 · 새로고침'}
                  </button>
                )}
                {isOs && target && (
                  <button
                    type="button"
                    disabled={busy || backingUpOs || !account}
                    onClick={() => void run(() => handleOsLoadNow(false))}
                  >
                    최신 아카이브 불러오기
                  </button>
                )}
              </div>

              {isOs && backupStatus.state !== 'idle' && (
                <div
                  role="status"
                  data-testid="shared-storage-backup-status"
                  className={`mt-2 rounded border px-2.5 py-2 text-[11px] leading-relaxed ${
                    backupStatus.state === 'error'
                      ? 'border-[#ff9bb566] bg-[#2a1324] text-[#ffdce6]'
                      : backupStatus.state === 'success'
                        ? 'border-[#00ff9d66] bg-[#09241b] text-[#aefce0]'
                        : 'border-[#80e5ee66] bg-[#101e2b] text-[#c3f2f8]'
                  }`}
                >
                  {backupStatus.message}
                </div>
              )}

              {isOs && pendingOverwriteNotice && (
                <div className="mt-2 rounded border border-[#ff9bb566] bg-[#2a1324] p-2.5 text-[11px] text-[#ffdce6]">
                  <p className="mb-2 leading-relaxed">{pendingOverwriteNotice}</p>
                  <div className="cyber-settings-actions">
                    <button
                      type="button"
                      className="cyber-settings-primary"
                      disabled={busy}
                      onClick={() => void run(() => handleOsLoadNow(true))}
                    >
                      기존 변경 덮어쓰고 불러오기
                    </button>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => setPendingOverwriteNotice(null)}
                    >
                      취소
                    </button>
                  </div>
                </div>
              )}

              {editing === program && (
                <div className="mt-3 space-y-3 rounded border border-[#80e5ee55] bg-[#130d20] p-3">
                  <div className="space-y-1.5">
                    <label
                      htmlFor={`shared-new-folder-${program}`}
                      className="block text-[11px] font-semibold text-[#80e5ee]"
                    >
                      1. 새 Google Drive 공동 폴더 만들기 (권장)
                    </label>
                    <input
                      id={`shared-new-folder-${program}`}
                      type="text"
                      value={newFolderName}
                      onChange={event => setNewFolderName(event.target.value)}
                      placeholder={defaultFolderNameFor(program)}
                      className="w-full min-w-0 rounded border border-[#b085cd55] bg-[#1c112b] p-2 text-xs text-[#f7e6fe]"
                    />
                    <div className="cyber-settings-actions">
                      <button
                        type="button"
                        className="cyber-settings-primary"
                        disabled={busy}
                        onClick={() => void run(() => createAndAssignFolder(program))}
                      >
                        새 폴더 만들어 지정
                      </button>
                    </div>
                  </div>

                  <div className="space-y-1.5 border-t border-[#b085cd26] pt-2.5">
                    <label
                      htmlFor={`shared-select-${program}`}
                      className="block text-[11px] font-semibold text-[#e5a2ff]"
                    >
                      2. 접근 가능한 기존 Drive 폴더 또는 JSON 파일 선택
                    </label>
                    <select
                      id={`shared-select-${program}`}
                      aria-label={`${SHARED_PROGRAMS[program]} Drive 폴더 또는 파일`}
                      disabled={busy || loadingTargets}
                      className="w-full min-w-0 rounded border border-[#b085cd55] bg-[#1c112b] p-2 text-xs text-[#f7e6fe] disabled:opacity-60"
                      value={selected}
                      onChange={event => setSelected(event.target.value)}
                    >
                      <option value="">
                        {loadingTargets
                          ? 'Google Drive 목록 불러오는 중…'
                          : options.length > 0
                            ? 'Google Drive 폴더 또는 파일 선택'
                            : '표시할 기존 폴더/파일이 없어요 — 위에서 새 폴더를 만들거나 아래에 링크·ID를 입력하세요'}
                      </option>
                      {options.map(option => (
                        <option key={`${option.kind}:${option.id}`} value={option.id} disabled={option.disabled}>
                          [{option.kind === 'folder' ? '폴더' : '파일'}] {option.name} ({option.detail})
                        </option>
                      ))}
                    </select>
                    <div className="cyber-settings-actions">
                      <button
                        type="button"
                        disabled={busy || !selected}
                        onClick={() => void run(() => assignTarget(program, selected))}
                      >
                        선택한 위치 지정
                      </button>
                      <button
                        type="button"
                        disabled={busy || loadingTargets}
                        onClick={() => void loadSelectableTargets(program)}
                      >
                        {loadingTargets ? '불러오는 중…' : '목록 새로고침'}
                      </button>
                    </div>
                  </div>

                  <div className="space-y-1.5 border-t border-[#b085cd26] pt-2.5">
                    <label
                      htmlFor={`shared-manual-${program}`}
                      className="block text-[11px] font-semibold text-[#cbb4da]"
                    >
                      3. Google Drive 파일·폴더 링크 또는 ID 직접 지정
                    </label>
                    <input
                      id={`shared-manual-${program}`}
                      type="text"
                      value={manualInput}
                      onChange={event => setManualInput(event.target.value)}
                      placeholder="https://drive.google.com/drive/folders/... 또는 파일·폴더 ID"
                      className="w-full min-w-0 rounded border border-[#b085cd55] bg-[#1c112b] p-2 text-xs text-[#f7e6fe]"
                    />
                    <div className="cyber-settings-actions">
                      <button
                        type="button"
                        disabled={busy || !manualInput.trim()}
                        onClick={() => void run(() => assignTarget(program, manualInput))}
                      >
                        입력한 위치 지정
                      </button>
                      <button type="button" disabled={busy} onClick={() => setEditing(null)}>
                        닫기
                      </button>
                    </div>
                  </div>
                </div>
              )}
            </div>
          );
        })}
      </section>
    );
  }

  return (
    <>
      <p className="cyber-settings-notice">
        {account
          ? `연결된 계정(${account})의 Google Drive 폴더 또는 파일을 지정해 기기 간 OS 아카이브(누적 저장)를 공유하고 외부 프로그램 데이터를 확인할 수 있어요.`
          : '공동 저장 위치를 지정하려면 먼저 Google 계정을 연결해 주세요.'}
      </p>

      {!account && (
        <section className="cyber-settings-card">
          <header>
            <h3>Google 계정 연결 필요</h3>
            <small>GOOGLE DRIVE</small>
          </header>
          <p>Windows와 Android 모두 동일한 Google 계정으로 로그인하면 같은 공동 저장 위치를 지정하고 데이터를 확인할 수 있어요.</p>
          <div className="cyber-settings-actions">
            <button
              type="button"
              className="cyber-settings-primary"
              disabled={busy || authState.isBusy}
              onClick={() =>
                void run(async () => {
                  const ok = await manager.signIn();
                  if (!ok) {
                    const msg = manager.getState().lastError || manager.getState().lastNotice;
                    if (msg) setNotice(msg);
                  }
                })
              }
            >
              Google 계정 연결하기
            </button>
          </div>
        </section>
      )}

      {account && (authState.needsReauth || authState.status === 'reauth-required') && (
        <section className="cyber-settings-card">
          <header>
            <h3>Google Drive 권한 재확인 필요</h3>
            <small>REAUTH</small>
          </header>
          <p>Google Drive 접근 토큰이 만료되었거나 재확인이 필요해요. 아래 버튼을 눌러 권한을 다시 확인해 주세요.</p>
          <div className="cyber-settings-actions">
            <button
              type="button"
              className="cyber-settings-primary"
              disabled={busy || authState.isBusy}
              onClick={() =>
                void run(async () => {
                  const ok = await manager.verifyDriveAccess();
                  if (ok) {
                    await reloadConfigured(false);
                  } else {
                    const msg = manager.getState().lastError || manager.getState().lastNotice;
                    if (msg) setNotice(msg);
                  }
                })
              }
            >
              Drive 권한 다시 확인
            </button>
          </div>
        </section>
      )}

      {notice && (
        <p className="cyber-settings-notice" role="status">
          {notice}
        </p>
      )}

      {account && (
        <div className="flex flex-wrap items-center justify-between gap-3 mb-4 rounded-xl border border-[#e5a2ff55] bg-[#140d20] p-4 shadow-[0_0_20px_rgba(229,162,255,0.1)]">
          <div>
            <h3 className="text-xs font-bold text-[#f7e6fe] sm:text-sm">구글 드라이브 저장소 분석 및 관리</h3>
            <p className="text-[11px] text-[#b39bc6] mt-0.5">기록 폴더의 사용 용량, 파일 개수 및 마지막 조회 시간을 확인하세요.</p>
          </div>
          <button
            type="button"
            disabled={!account}
            onClick={() => setIsStorageManagerOpen(true)}
            className="flex items-center gap-2 rounded-lg border border-[#e5a2ff66] bg-[#2c1740] px-4 py-2 text-xs font-semibold text-[#f7e6fe] shadow-[0_0_15px_rgba(229,162,255,0.25)] transition-all hover:bg-[#3d2059] disabled:opacity-50"
          >
            <HardDrive className="h-4 w-4 text-[#e5a2ff]" />
            <span>저장소 관리</span>
          </button>
        </div>
      )}

      {group('자체 공동 저장소', 'ARCHIVE ONLY · APPEND', ['os'])}
      {group('외부 프로그램 공동 저장소', 'READ · VERIFY', EXTERNAL_PROGRAMS)}

      <DriveStorageManagerModal
        account={account}
        isOpen={isStorageManagerOpen}
        onClose={() => setIsStorageManagerOpen(false)}
      />
    </>
  );
}
