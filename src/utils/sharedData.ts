import {
  ensureGoogleDriveAccessToken,
  subscribeGoogleDriveAuth,
  withGoogleDriveTokenRetry,
} from './googleDriveAuth';
import {getGoogleAuthManager} from './googleAuthManager';
import {
  checkSharedDriveTarget,
  downloadDriveBackupFileContent,
  DriveFileNotFoundError,
  reserveSharedDriveFileId,
  uploadBackupJsonMultipart,
} from './googleDriveClient';
import {isBackupDirtyNotificationSuppressed, LOCAL_BACKUP_DATA_CHANGED_EVENT} from './localBackupEvents';
import {subscribeLocalStorageChanges} from './localBackupManager';
import {
  applySharedArchiveSnapshot,
  collectSharedArchive,
  isSharedArchiveCommit,
  isSharedArchiveImage,
  isSharedArchiveNotificationSuppressed,
  withoutSharedArchiveNotification,
} from './sharedArchiveSnapshots';
import {
  ensureDefaultSharedOsFolder,
  EXTERNAL_PROGRAMS,
  readSharedFolders,
  readSharedState,
  resolveSharedStorageFolderId,
  SHARED_FOLDERS_CHANGED,
  SHARED_PROGRAMS,
  sharedAccount,
  updateSharedState,
  type SharedFolder,
  type SharedProgram,
} from './sharedStorageConfig';
import {
  latestSharedSnapshot,
  sharedCandidates,
  sharedChecksum,
  sharedFileName,
  sharedFileProperties,
  sharedTime,
  SHARED_FORMAT,
  verifySharedSnapshot,
  type SharedCandidate,
  type SharedSnapshot,
} from './sharedSnapshotProtocol';
import {emitOsBackupToast} from './trayQuickBackup';

export {withoutSharedArchiveNotification};

const ARCHIVE_SCHEMA = 'cyberrabbit-os-archive-v1';
type Pending = {fileId: string; snapshot: SharedSnapshot; revision: number};
type SaveState = {revision: number; syncedRevision: number; head: string | null; checksum: string | null; pending?: Pending};
const EMPTY: SaveState = {revision: 0, syncedRevision: 0, head: null, checksum: null};

let queue: Promise<unknown> = Promise.resolve();
let saveExecuting = false;
let timer: ReturnType<typeof setTimeout> | undefined;
let manualSave: Promise<SharedSnapshot | null> | null = null;
let loadInFlight: Promise<void> | null = null;
let initialLoadStarted = false;
let startupBackupAccount: string | null = null;
const reported = new Map<string, string>();

export function resetSharedStartupStateForTest(): void {
  initialLoadStarted = false;
  startupBackupAccount = null;
  reported.clear();
}

function serializeSave<T>(job: () => Promise<T>): Promise<T> {
  const run = async () => {
    saveExecuting = true;
    try { return await job(); } finally { saveExecuting = false; }
  };
  const execute = () => typeof navigator !== 'undefined' && navigator.locks?.request
    ? navigator.locks.request('cyberrabbit-shared-archive-save', run)
    : run();
  const result = queue.then(execute);
  queue = result.catch(() => {});
  return result;
}

function notifyFailure(key: string, error: unknown, automatic: boolean) {
  const message = error instanceof Error ? error.message : String(error);
  if (!automatic || reported.get(key) !== message) emitOsBackupToast(`${key} · ${message}`, 'error');
  reported.set(key, message);
}

const saveKey = (account: string, folder: string) => `archive:${account}:${folder}`;

async function archiveTarget() {
  const account = sharedAccount();
  const target = (await readSharedFolders(account)).os;
  const folder = resolveSharedStorageFolderId(target);
  return account && target && folder ? {account, target, folder, key: saveKey(account, folder)} : null;
}

async function deviceId(): Promise<string> {
  return updateSharedState<string>('device', previous => previous ?? crypto.randomUUID());
}

function assertNoBranches(candidates: SharedCandidate[]) {
  const children = new Map<string, SharedCandidate>();
  for (const current of candidates) {
    const sibling = children.get(current.parentId);
    if (sibling && sibling.id !== current.id && sibling.checksum !== current.checksum) {
      throw new Error('여러 기기의 공동 저장본이 충돌했어요. 로컬 아카이브와 Drive 저장본을 유지했어요.');
    }
    children.set(current.parentId, current);
  }
}

async function readPending(token: string, pending: Pending): Promise<boolean> {
  try {
    const remote = await verifySharedSnapshot(await downloadDriveBackupFileContent(token, pending.fileId, true), 'os');
    const {snapshot} = pending;
    if (remote.id !== snapshot.id || remote.savedAt !== snapshot.savedAt || remote.checksum !== snapshot.checksum ||
      remote.deviceId !== snapshot.deviceId || remote.parentId !== snapshot.parentId) {
      throw new Error('재시도할 Drive 파일과 저장본이 일치하지 않아요.');
    }
    return true;
  } catch (error) {
    if (error instanceof DriveFileNotFoundError) return false;
    throw error;
  }
}

async function verifyTarget(account: string, folder: string) {
  const current = (await readSharedFolders(account)).os;
  if (account !== sharedAccount() || resolveSharedStorageFolderId(current) !== folder) {
    throw new Error('Google 계정 또는 OS 공동 저장소 지정이 바뀌었어요.');
  }
}

async function finishPending(key: string, pending: Pending) {
  await updateSharedState<SaveState>(key, previous => ({
    ...(previous ?? EMPTY), pending: undefined, head: pending.snapshot.id, checksum: pending.snapshot.checksum,
    syncedRevision: pending.revision,
  }));
}

async function resolveLatestTargetSnapshot(
  token: string,
  target: SharedFolder,
  program: SharedProgram,
  writable = false
): Promise<{
  folderId: string | null;
  writable: boolean;
  totalSnapshots: number;
  candidates: SharedCandidate[];
  latest: SharedSnapshot | null;
}> {
  const info = await checkSharedDriveTarget(token, target.id, writable);
  const folderId = info.kind === 'folder' ? info.id : info.parentFolderId ?? target.parentFolderId ?? null;

  if (folderId) {
    const candidates = await sharedCandidates(token, folderId, program);
    if (info.kind === 'folder' || candidates.some(c => c.file.id === info.id)) {
      const latest = await latestSharedSnapshot(token, program, candidates);
      return {folderId, writable: info.canWrite, totalSnapshots: candidates.length, candidates, latest};
    }
    // Designated JSON file might be a valid snapshot without Drive custom properties indexed
    const raw = await downloadDriveBackupFileContent(token, info.id, true);
    const directSnapshot = await verifySharedSnapshot(raw, program);
    const directTime = sharedTime(directSnapshot.savedAt)!;
    const mergedCandidates: SharedCandidate[] = [
      ...candidates,
      {
        file: {id: info.id, name: info.name, properties: sharedFileProperties(directSnapshot)},
        time: directTime,
        id: directSnapshot.id,
        checksum: directSnapshot.checksum,
        parentId: directSnapshot.parentId ?? '',
        deviceId: directSnapshot.deviceId,
      },
    ].sort((a, b) => b.time - a.time || a.id.localeCompare(b.id) || a.file.id.localeCompare(b.file.id));
    const latest =
      mergedCandidates[0]?.file.id === info.id
        ? (() => {
            const tied = mergedCandidates.filter(c => c.time === directTime);
            if (tied.some(c => c.checksum !== directSnapshot.checksum)) {
              throw new Error('저장 시간이 같은 공동 저장본의 내용이 달라 충돌이 발생했어요.');
            }
            return directSnapshot;
          })()
        : await latestSharedSnapshot(token, program, mergedCandidates);
    return {folderId, writable: info.canWrite, totalSnapshots: mergedCandidates.length, candidates: mergedCandidates, latest};
  }

  // Standalone readable file with no accessible parent folder
  const raw = await downloadDriveBackupFileContent(token, info.id, true);
  const directSnapshot = await verifySharedSnapshot(raw, program);
  return {
    folderId: null,
    writable: false,
    totalSnapshots: 1,
    candidates: [],
    latest: directSnapshot,
  };
}

async function saveArchive(
  automatic: boolean,
  options?: { startup?: boolean; preparedToken?: string }
): Promise<SharedSnapshot | null> {
  const isStartup = Boolean(options?.startup);
  const osTarget = (await readSharedFolders(sharedAccount())).os;
  if (!osTarget) {
    if (!automatic) emitOsBackupToast('환경설정 > 공동 저장소에서 OS 공동 저장 위치를 먼저 지정해 주세요.', 'info');
    return null;
  }
  const target = await archiveTarget();
  if (!target) {
    if (!automatic) {
      emitOsBackupToast(
        '지정한 파일이 있는 폴더에 누적 저장 권한이 없어요. 공동 저장 폴더를 지정해 주세요.',
        'error'
      );
    }
    return null;
  }
  const {account, folder, key} = target;
  // A manual request is durable too, even if token acquisition or the network fails.
  if (!automatic) {
    await updateSharedState<SaveState>(key, previous => ({
      ...(previous ?? EMPTY),
      revision: (previous?.revision ?? 0) + 1,
    }));
  }
  const initialState = (await readSharedState<SaveState>(key)) ?? EMPTY;
  if (automatic && !isStartup && !initialState.pending && initialState.revision <= initialState.syncedRevision) {
    return null;
  }

  const executeUpload = async (token: string) => {
    let state = (await readSharedState<SaveState>(key)) ?? EMPTY;
    await checkSharedDriveTarget(token, target.target.id, true);
    let done: SharedSnapshot | null = null;
    const retrying = Boolean(state.pending);
    if (state.pending && (await readPending(token, state.pending))) {
      done = state.pending.snapshot;
      await finishPending(key, state.pending);
      state = (await readSharedState<SaveState>(key)) ?? EMPTY;
    }

    const candidates = await sharedCandidates(token, folder, 'os');
    assertNoBranches(candidates);
    const latest = await latestSharedSnapshot(token, 'os', candidates);
    if ((latest?.id ?? null) !== state.head) {
      // A just-verified upload can briefly be absent from Drive's folder listing.
      if (!done || (latest?.id ?? null) !== done.parentId) {
        // A device whose local archive already equals the verified head may adopt it safely.
        const matchingHead =
          latest &&
          !state.pending &&
          latest.schema === ARCHIVE_SCHEMA &&
          (await sharedChecksum(ARCHIVE_SCHEMA, await collectSharedArchive(!automatic))) === latest.checksum;
        if (!matchingHead || !latest) {
          throw new Error('Drive의 최신 저장본과 이 기기의 변경 내용이 충돌했어요. 기존 데이터는 유지했어요.');
        }
        state = await updateSharedState<SaveState>(key, previous => ({
          ...(previous ?? EMPTY),
          head: latest.id,
          checksum: latest.checksum,
        }));
      }
    }
    if (state.pending && state.pending.snapshot.parentId !== state.head) {
      throw new Error('대기 중인 공동 저장본의 기준이 바뀌었어요.');
    }

    const shouldUploadForStartup =
      isStartup &&
      !state.pending &&
      (!latest ||
        (await sharedChecksum(ARCHIVE_SCHEMA, await collectSharedArchive(false))) !== latest.checksum);

    if (state.revision > state.syncedRevision || state.pending || shouldUploadForStartup) {
      const data = await collectSharedArchive(!automatic);
      const checksum = await sharedChecksum(ARCHIVE_SCHEMA, data);
      const sameRetry = retrying && !state.pending && done?.checksum === checksum;
      if (!state.pending && (sameRetry || (automatic && state.checksum === checksum && latest?.checksum === checksum))) {
        await updateSharedState<SaveState>(key, previous => ({
          ...(previous ?? EMPTY),
          syncedRevision: state.revision,
        }));
      } else {
        let pending = state.pending;
        if (!pending) {
          const id = await reserveSharedDriveFileId(token);
          if (latest && Date.now() === Date.parse(latest.savedAt)) {
            await new Promise(resolve => setTimeout(resolve, 2));
          }
          const savedAt = new Date().toISOString();
          if (latest && Date.parse(savedAt) <= Date.parse(latest.savedAt)) {
            throw new Error('기기 시각이 Drive 최신 저장 시각보다 늦지 않아요. 기기 시각을 확인해 주세요.');
          }
          const snapshot: SharedSnapshot = {
            format: SHARED_FORMAT,
            program: 'os',
            deviceId: await deviceId(),
            id: crypto.randomUUID(),
            savedAt,
            parentId: state.head,
            schema: ARCHIVE_SCHEMA,
            checksum,
            data,
          };
          pending = {fileId: id, snapshot, revision: state.revision};
          const nextPending = pending;
          await updateSharedState<SaveState>(key, previous => ({
            ...(previous ?? EMPTY),
            pending: nextPending,
          }));
        }
        await verifyTarget(account, folder);
        const {snapshot, fileId} = pending;
        let uploadError: unknown;
        try {
          const uploaded = await uploadBackupJsonMultipart({
            accessToken: token,
            folderId: folder,
            fileId,
            fileName: sharedFileName(snapshot),
            properties: sharedFileProperties(snapshot),
            jsonContent: JSON.stringify(snapshot),
          });
          if (uploaded.id !== fileId) throw new Error('Drive 파일 ID가 예약된 ID와 일치하지 않아요.');
        } catch (error) {
          uploadError = error;
        }
        if (!(await readPending(token, pending))) {
          throw uploadError ?? new Error('업로드한 공동 저장본을 아직 검증할 수 없어요. 다음 저장에서 다시 확인해요.');
        }
        await finishPending(key, pending);
        done = snapshot;
        const remoteAfterSave = await sharedCandidates(token, folder, 'os').catch(() => null);
        if (remoteAfterSave) assertNoBranches(remoteAfterSave);
        const after = (await readSharedState<SaveState>(key)) ?? EMPTY;
        if (after.revision > after.syncedRevision) scheduleAutomaticSave();
      }
    }
    return {done};
  };

  const retryResult = options?.preparedToken
    ? await executeUpload(options.preparedToken)
    : await withGoogleDriveTokenRetry(
        {interactive: !automatic, account, verifyAccount: () => sharedAccount() === account},
        executeUpload
      );

  if (retryResult === null) {
    throw new Error('Google Drive 연결을 확인해 주세요. 변경 내용은 기기에 남아 있어요.');
  }

  const completed = retryResult.done;
  reported.delete('OS 공동 데이터 저장');
  if (completed) {
    emitOsBackupToast(
      `OS 공동 데이터 저장이 완료되었습니다. ${new Date(completed.savedAt).toLocaleString('ko-KR')}`,
      'success'
    );
  }
  return completed;
}

function scheduleAutomaticSave() {
  clearTimeout(timer);
  timer = setTimeout(() => {
    timer = undefined;
    void serializeSave(() => saveArchive(true)).catch(error => notifyFailure('OS 공동 데이터 저장', error, true));
  }, 900);
}

export async function saveOsSharedArchiveNow(): Promise<SharedSnapshot | null> {
  if (!manualSave) {
    manualSave = serializeSave(() => saveArchive(false)).finally(() => {
      manualSave = null;
    });
  }
  return manualSave;
}

export function saveSharedDataManually(): Promise<void> {
  return saveOsSharedArchiveNow()
    .then(() => undefined)
    .catch(error => notifyFailure('OS 공동 데이터 저장', error, false));
}

export type OsSharedLoadResult = {
  applied: boolean;
  reason: 'applied' | 'up-to-date' | 'empty' | 'local-changes' | 'no-target';
  snapshot?: SharedSnapshot;
  totalSnapshots?: number;
};

export async function loadOsSharedArchiveFromDrive(options?: {
  interactive?: boolean;
  forceOverwriteLocal?: boolean;
  preparedToken?: string;
  preparedAccount?: string;
}): Promise<OsSharedLoadResult> {
  return serializeSave(async () => {
    const account = options?.preparedAccount ?? sharedAccount();
    const osTarget = account ? (await readSharedFolders(account)).os : undefined;
    if (!account || !osTarget) {
      return {applied: false, reason: 'no-target'};
    }
    const runWithToken = async (token: string): Promise<OsSharedLoadResult> => {
      const resolved = await resolveLatestTargetSnapshot(token, osTarget, 'os', false);
      const latest = resolved.latest;
      if (!latest) {
        return {applied: false, reason: 'empty', totalSnapshots: resolved.totalSnapshots};
      }
      if (latest.schema !== ARCHIVE_SCHEMA) {
        throw new Error('지원하지 않는 OS 공동 아카이브 스키마예요.');
      }

      const stateScope = resolved.folderId ?? osTarget.id;
      const key = saveKey(account, stateScope);
      const state = (await readSharedState<SaveState>(key)) ?? EMPTY;
      const localChecksum = await sharedChecksum(ARCHIVE_SCHEMA, await collectSharedArchive(true));

      if (latest.id === state.head && localChecksum === latest.checksum && !state.pending) {
        return {
          applied: false,
          reason: 'up-to-date',
          snapshot: latest,
          totalSnapshots: resolved.totalSnapshots,
        };
      }

      if (localChecksum === latest.checksum && !state.pending) {
        await updateSharedState<SaveState>(key, previous => ({
          ...(previous ?? EMPTY),
          head: latest.id,
          checksum: latest.checksum,
          syncedRevision: (previous ?? EMPTY).revision,
          pending: undefined,
        }));
        return {
          applied: false,
          reason: 'up-to-date',
          snapshot: latest,
          totalSnapshots: resolved.totalSnapshots,
        };
      }

      const hasUnpushedLocal =
        Boolean(state.pending) ||
        state.revision > state.syncedRevision ||
        (state.head !== null && state.checksum !== null && localChecksum !== state.checksum);

      if (hasUnpushedLocal && !options?.forceOverwriteLocal) {
        return {
          applied: false,
          reason: 'local-changes',
          snapshot: latest,
          totalSnapshots: resolved.totalSnapshots,
        };
      }

      if (sharedAccount() !== account || (await readSharedFolders(account)).os?.id !== osTarget.id) {
        throw new Error('Google 계정 또는 OS 공동 저장소 지정이 바뀌었어요.');
      }

      await applySharedArchiveSnapshot(latest.data);
      const appliedChecksum = await sharedChecksum(ARCHIVE_SCHEMA, await collectSharedArchive(true));
      await updateSharedState<SaveState>(key, previous => {
        const rev = previous?.revision ?? 0;
        return {
          revision: rev,
          syncedRevision: rev,
          head: latest.id,
          checksum: appliedChecksum,
          pending: undefined,
        };
      });

      return {
        applied: true,
        reason: 'applied',
        snapshot: latest,
        totalSnapshots: resolved.totalSnapshots,
      };
    };

    if (options?.preparedToken) {
      return runWithToken(options.preparedToken);
    }

    const result = await withGoogleDriveTokenRetry(
      {interactive: options?.interactive ?? true, account, verifyAccount: () => sharedAccount() === account},
      runWithToken
    );
    if (!result) {
      throw new Error('Google Drive에 먼저 연결해 주세요.');
    }
    return result;
  });
}

type ExternalCandidate = {folderId: string; snapshot: SharedSnapshot};

async function verifyAndStoreExternalSnapshot(
  token: string,
  account: string,
  program: (typeof EXTERNAL_PROGRAMS)[number],
  target: SharedFolder
): Promise<{
  changed: boolean;
  snapshot: SharedSnapshot | null;
  totalSnapshots: number;
}> {
  const resolved = await resolveLatestTargetSnapshot(token, target, program, false);
  const snapshot = resolved.latest;
  if (!snapshot) {
    return {changed: false, snapshot: null, totalSnapshots: resolved.totalSnapshots};
  }
  if (sharedAccount() !== account || (await readSharedFolders(account))[program]?.id !== target.id) {
    throw new Error('Google 계정 또는 공동 저장소 지정이 바뀌었어요.');
  }
  let changed = false;
  await updateSharedState<ExternalCandidate>(`external:${account}:${program}`, previous => {
    const before = previous?.snapshot;
    if (before) {
      const delta = sharedTime(snapshot.savedAt)! - sharedTime(before.savedAt)!;
      if (before.id === snapshot.id && (delta !== 0 || before.checksum !== snapshot.checksum)) {
        throw new Error('동일한 저장본 ID의 내용이 바뀌어 충돌이 발생했어요.');
      }
      if (delta < 0 || (delta === 0 && before.checksum === snapshot.checksum)) return previous;
      if (delta === 0) throw new Error('저장 시간이 같은 공동 저장본의 내용이 달라 충돌이 발생했어요.');
    }
    changed = true;
    return {folderId: resolved.folderId ?? target.id, snapshot};
  });
  return {changed, snapshot, totalSnapshots: resolved.totalSnapshots};
}

async function loadExternal(
  automatic: boolean,
  preparedToken?: string,
  preparedAccount?: string,
  includeOs = false
): Promise<void> {
  const account = preparedAccount ?? sharedAccount();
  const folders = await readSharedFolders(account);
  const externalTargets = EXTERNAL_PROGRAMS.filter(program => folders[program]);
  const hasOsTarget = includeOs && Boolean(folders.os);

  if (!hasOsTarget && !externalTargets.length) {
    if (!automatic) {
      emitOsBackupToast('환경설정 > 공동 저장소에서 공동 저장 위치를 먼저 지정해 주세요.', 'info');
    }
    return;
  }

  const messages: string[] = [];
  let failed = false;

  const executeWithToken = async (token: string) => {
    if (hasOsTarget) {
      try {
        const osResult = await loadOsSharedArchiveFromDrive({
          interactive: !automatic,
          preparedToken: token,
          preparedAccount: account,
        });
        reported.delete('OS 공동 데이터 불러오기');
        if (osResult.reason === 'applied' && osResult.snapshot) {
          messages.push(
            `Cyber Rabbit OS · 최신 아카이브 불러오기 완료 (${new Date(osResult.snapshot.savedAt).toLocaleString('ko-KR')})`
          );
        } else if (osResult.reason === 'up-to-date') {
          messages.push('Cyber Rabbit OS · 이미 최신 아카이브 상태예요.');
        } else if (osResult.reason === 'empty') {
          messages.push('Cyber Rabbit OS · 아직 저장된 공동 아카이브가 없어요.');
        } else if (osResult.reason === 'local-changes') {
          messages.push('Cyber Rabbit OS · 기기에 미저장 아카이브 변경 사항이 있어 자동 덮어쓰기를 건너뛰었어요. 설정 > 공동 저장소에서 확인해 주세요.');
        }
      } catch (error) {
        failed = true;
        const detail = error instanceof Error ? error.message : String(error);
        if (!automatic || reported.get('OS 공동 데이터 불러오기') !== detail) {
          messages.push(`Cyber Rabbit OS · ${detail}`);
        }
        reported.set('OS 공동 데이터 불러오기', detail);
      }
    }

    for (const program of externalTargets) {
      const target = folders[program]!;
      const label = SHARED_PROGRAMS[program];
      const noticeKey = `${label} 공동 데이터`;
      try {
        const {changed, snapshot} = await verifyAndStoreExternalSnapshot(token, account, program, target);
        if (!snapshot) {
          if (!automatic) messages.push(`${label} · 공통 규격 저장본이 없어요.`);
          continue;
        }
        reported.delete(noticeKey);
        if (changed) {
          messages.push(`${label} · 최신 저장본 검증 완료 (적용 대기)`);
        }
      } catch (error) {
        failed = true;
        const detail = error instanceof Error ? error.message : String(error);
        if (!automatic || reported.get(noticeKey) !== detail) messages.push(`${noticeKey} · ${detail}`);
        reported.set(noticeKey, detail);
      }
    }
  };

  if (preparedToken) {
    await executeWithToken(preparedToken);
  } else {
    const ok = await withGoogleDriveTokenRetry(
      {interactive: !automatic, account, verifyAccount: () => sharedAccount() === account},
      async token => {
        await executeWithToken(token);
        return true;
      }
    );
    if (!ok) throw new Error('Google Drive에 먼저 연결해 주세요.');
  }

  if (messages.length) {
    emitOsBackupToast(messages.join(' / '), failed ? 'error' : 'info');
  } else if (!automatic) {
    emitOsBackupToast('새로 확인할 공동 데이터가 없어요.', 'info');
  }
}

export function loadSharedDataManually(): Promise<void> {
  return (loadInFlight ??= loadExternal(false, undefined, undefined, true)
    .catch(error => notifyFailure('공동 데이터 불러오기', error, false))
    .finally(() => {
      loadInFlight = null;
    }));
}

export type SharedTargetInspection = {
  program: SharedProgram;
  target: SharedFolder;
  accessible: boolean;
  writable: boolean;
  totalSnapshots: number;
  latestSnapshot: {
    id: string;
    savedAt: string;
    deviceId: string;
    schema: string;
    checksum: string;
  } | null;
  localHeadId: string | null;
  hasUnpushedLocalChanges: boolean;
  isSyncedWithLatest: boolean;
  error?: string;
};

export async function inspectSharedProgramTarget(
  program: SharedProgram,
  options?: {interactive?: boolean}
): Promise<SharedTargetInspection | null> {
  const account = sharedAccount();
  if (!account) return null;
  const target = (await readSharedFolders(account))[program];
  if (!target) return null;

  try {
    const inspected = await withGoogleDriveTokenRetry(
      {
        interactive: options?.interactive ?? false,
        account,
        verifyAccount: () => sharedAccount() === account,
      },
      async token => {
        const resolved = await resolveLatestTargetSnapshot(token, target, program, false);
        const latest = resolved.latest;

        if (program === 'os') {
          const stateScope = resolved.folderId ?? target.id;
          const state = (await readSharedState<SaveState>(saveKey(account, stateScope))) ?? EMPTY;
          const localChecksum = await sharedChecksum(ARCHIVE_SCHEMA, await collectSharedArchive(true)).catch(() => null);
          const hasUnpushedLocalChanges =
            Boolean(state.pending) ||
            state.revision > state.syncedRevision ||
            (state.head !== null && state.checksum !== null && localChecksum !== null && localChecksum !== state.checksum);
          const isSyncedWithLatest = Boolean(
            latest &&
              !hasUnpushedLocalChanges &&
              ((state.head === latest.id && localChecksum === latest.checksum) ||
                localChecksum === latest.checksum)
          );
          return {
            program,
            target,
            accessible: true,
            writable: resolved.writable,
            totalSnapshots: resolved.totalSnapshots,
            latestSnapshot: latest
              ? {
                  id: latest.id,
                  savedAt: latest.savedAt,
                  deviceId: latest.deviceId,
                  schema: latest.schema,
                  checksum: latest.checksum,
                }
              : null,
            localHeadId: state.head,
            hasUnpushedLocalChanges,
            isSyncedWithLatest,
          };
        }

        if (latest) {
          await updateSharedState<ExternalCandidate>(`external:${account}:${program}`, previous => {
            const before = previous?.snapshot;
            if (before) {
              const delta = sharedTime(latest.savedAt)! - sharedTime(before.savedAt)!;
              if (delta < 0 || (delta === 0 && before.checksum === latest.checksum)) return previous;
            }
            return {folderId: resolved.folderId ?? target.id, snapshot: latest};
          }).catch(() => {});
        }
        const savedExternal = await readSharedState<ExternalCandidate>(`external:${account}:${program}`);
        return {
          program,
          target,
          accessible: true,
          writable: resolved.writable,
          totalSnapshots: resolved.totalSnapshots,
          latestSnapshot: latest
            ? {
                id: latest.id,
                savedAt: latest.savedAt,
                deviceId: latest.deviceId,
                schema: latest.schema,
                checksum: latest.checksum,
              }
            : null,
          localHeadId: savedExternal?.snapshot.id ?? null,
          hasUnpushedLocalChanges: false,
          isSyncedWithLatest: Boolean(latest && savedExternal?.snapshot.id === latest.id),
        };
      }
    );

    if (!inspected) {
      return {
        program,
        target,
        accessible: false,
        writable: false,
        totalSnapshots: 0,
        latestSnapshot: null,
        localHeadId: null,
        hasUnpushedLocalChanges: false,
        isSyncedWithLatest: false,
        error: 'Google Drive 토큰을 확인할 수 없어요.',
      };
    }
    return inspected;
  } catch (error) {
    return {
      program,
      target,
      accessible: false,
      writable: false,
      totalSnapshots: 0,
      latestSnapshot: null,
      localHeadId: null,
      hasUnpushedLocalChanges: false,
      isSyncedWithLatest: false,
      error: error instanceof Error ? error.message : String(error),
    };
  }
}

export function startSharedData(): () => void {
  let active = true;
  let preparing = false;
  let checkAgain = false;

  const checkStartup = async () => {
    if (!active) return;
    if (preparing) { checkAgain = true; return; }
    preparing = true;
    try {
      const account = sharedAccount();
      let folders = await readSharedFolders(account);
      if (!active || !account) return;
      const osFolderId = resolveSharedStorageFolderId(folders.os);
      if (osFolderId && !saveExecuting) {
        const state = await readSharedState<SaveState>(saveKey(account, osFolderId));
        if (state && (state.pending || state.revision > state.syncedRevision)) scheduleAutomaticSave();
      }

      const needsStartupBackup = startupBackupAccount !== account;
      const needsExternalLoad = !initialLoadStarted && EXTERNAL_PROGRAMS.some(program => folders[program]);
      if (!needsStartupBackup && !needsExternalLoad) return;

      const token = await ensureGoogleDriveAccessToken({interactive: false});
      if (!active || !token) return;
      if (sharedAccount() !== account) return;

      // Run one-time startup backup of Ravi work data (excluding OS diary) into Path 2
      if (needsStartupBackup && !saveExecuting) {
        startupBackupAccount = account;
        try {
          if (!folders.os) {
            folders = await ensureDefaultSharedOsFolder(account, token);
          }
          if (active && sharedAccount() === account && resolveSharedStorageFolderId(folders.os)) {
            void serializeSave(() => saveArchive(true, {startup: true, preparedToken: token})).catch(error =>
              notifyFailure('OS 공동 데이터 실행 시 백업', error, true)
            );
          }
        } catch (error) {
          if (active) notifyFailure('OS 공동 데이터 실행 시 백업', error, true);
        }
      }

      if (initialLoadStarted || !EXTERNAL_PROGRAMS.some(program => folders[program]) || loadInFlight) return;
      initialLoadStarted = true;
      loadInFlight = loadExternal(true, token, account, false)
        .catch(error => notifyFailure('공동 데이터 불러오기', error, true))
        .finally(() => {loadInFlight = null;});
    } catch (error) {
      if (active) notifyFailure('공동 저장소', error, true);
    } finally {
      preparing = false;
      if (active && checkAgain) { checkAgain = false; void checkStartup(); }
    }
  };

  const markChanged = () => {
    if (isSharedArchiveNotificationSuppressed() || isBackupDirtyNotificationSuppressed()) return;
    void archiveTarget().then(async target => {
      if (!active || !target) return;
      await updateSharedState<SaveState>(target.key, previous => ({...(previous ?? EMPTY), revision: (previous?.revision ?? 0) + 1}));
      scheduleAutomaticSave();
    }).catch(error => notifyFailure('OS 공동 데이터 저장', error, true));
  };
  const local = subscribeLocalStorageChanges((key, before, after) => {
    if (isSharedArchiveCommit(key, before, after)) markChanged();
  });
  const onData = (event: Event) => {
    const source: string = (event as CustomEvent).detail?.source ?? '';
    const image = /^idb:image:(?:save|delete):(.+)$/.exec(source);
    if (source === 'idb:character_records' || (image && isSharedArchiveImage(image[1]))) markChanged();
  };
  const check = () => { void checkStartup(); };
  const auth = getGoogleAuthManager().subscribe(check);
  const drive = subscribeGoogleDriveAuth(check);
  window.addEventListener(LOCAL_BACKUP_DATA_CHANGED_EVENT, onData);
  window.addEventListener('cyberrabbit-archive-record-committed', markChanged);
  window.addEventListener(SHARED_FOLDERS_CHANGED, check);
  window.addEventListener('online', check);
  return () => {
    active = false;
    clearTimeout(timer);
    auth();
    drive();
    local();
    window.removeEventListener(LOCAL_BACKUP_DATA_CHANGED_EVENT, onData);
    window.removeEventListener('cyberrabbit-archive-record-committed', markChanged);
    window.removeEventListener(SHARED_FOLDERS_CHANGED, check);
    window.removeEventListener('online', check);
  };
}
