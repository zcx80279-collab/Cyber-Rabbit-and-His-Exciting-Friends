import {ensureGoogleDriveAccessToken, subscribeGoogleDriveAuth} from './googleDriveAuth';
import {getGoogleAuthManager} from './googleAuthManager';
import {checkSharedDriveFolder, downloadDriveBackupFileContent, DriveFileNotFoundError, reserveSharedDriveFileId, uploadBackupJsonMultipart} from './googleDriveClient';
import {isBackupDirtyNotificationSuppressed, LOCAL_BACKUP_DATA_CHANGED_EVENT} from './localBackupEvents';
import {subscribeLocalStorageChanges} from './localBackupManager';
import {collectSharedArchive, isSharedArchiveCommit, isSharedArchiveImage} from './sharedArchiveSnapshots';
import {EXTERNAL_PROGRAMS, readSharedFolders, readSharedState, SHARED_FOLDERS_CHANGED, SHARED_PROGRAMS, sharedAccount, updateSharedState} from './sharedStorageConfig';
import {latestSharedSnapshot, sharedCandidates, sharedChecksum, sharedFileName, sharedFileProperties, sharedTime, SHARED_FORMAT, verifySharedSnapshot, type SharedCandidate, type SharedSnapshot} from './sharedSnapshotProtocol';
import {emitOsBackupToast} from './trayQuickBackup';

const ARCHIVE_SCHEMA = 'cyberrabbit-os-archive-v1';
type Pending = {fileId: string; snapshot: SharedSnapshot; revision: number};
type SaveState = {revision: number; syncedRevision: number; head: string | null; checksum: string | null; pending?: Pending};
const EMPTY: SaveState = {revision: 0, syncedRevision: 0, head: null, checksum: null};

let queue: Promise<unknown> = Promise.resolve();
let saveExecuting = false;
let timer: ReturnType<typeof setTimeout> | undefined;
let manualSave: Promise<void> | null = null;
let loadInFlight: Promise<void> | null = null;
let initialLoadStarted = false;
const reported = new Map<string, string>();
let draftWriteDepth = 0;

export function withoutSharedArchiveNotification<T>(write: () => T): T {
  draftWriteDepth++;
  try { return write(); } finally { draftWriteDepth--; }
}

function serializeSave<T>(job: () => Promise<T>): Promise<T> {
  const run = async () => {
    saveExecuting = true;
    try { return await job(); } finally { saveExecuting = false; }
  };
  const execute = () => navigator.locks?.request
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

async function requireToken(account: string, interactive: boolean): Promise<string | null> {
  const token = await ensureGoogleDriveAccessToken({interactive});
  if (account !== sharedAccount()) throw new Error('Google 계정이 바뀌었어요.');
  return token;
}

const saveKey = (account: string, folder: string) => `archive:${account}:${folder}`;

async function archiveTarget() {
  const account = sharedAccount();
  const folder = (await readSharedFolders(account)).os;
  return account && folder ? {account, folder: folder.id, key: saveKey(account, folder.id)} : null;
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
  if (account !== sharedAccount() || (await readSharedFolders(account)).os?.id !== folder) {
    throw new Error('Google 계정 또는 OS 공동 저장소 지정이 바뀌었어요.');
  }
}

async function finishPending(key: string, pending: Pending) {
  await updateSharedState<SaveState>(key, previous => ({
    ...(previous ?? EMPTY), pending: undefined, head: pending.snapshot.id, checksum: pending.snapshot.checksum,
    syncedRevision: pending.revision,
  }));
}

async function saveArchive(automatic: boolean) {
  const target = await archiveTarget();
  if (!target) {
    if (!automatic) emitOsBackupToast('환경설정에서 OS 공동 저장소를 먼저 지정해 주세요.', 'info');
    return;
  }
  const {account, folder, key} = target;
  // A manual request is durable too, even if token acquisition or the network fails.
  if (!automatic) await updateSharedState<SaveState>(key, previous => ({...(previous ?? EMPTY), revision: (previous?.revision ?? 0) + 1}));
  let state = (await readSharedState<SaveState>(key)) ?? EMPTY;
  if (automatic && !state.pending && state.revision <= state.syncedRevision) return;

  const token = await requireToken(account, !automatic);
  if (!token) throw new Error('Google Drive 연결을 확인해 주세요. 변경 내용은 기기에 남아 있어요.');
  await checkSharedDriveFolder(token, folder, true);
  let completed: SharedSnapshot | null = null;
  const retrying = Boolean(state.pending);
  if (state.pending && await readPending(token, state.pending)) {
    completed = state.pending.snapshot;
    await finishPending(key, state.pending);
    state = (await readSharedState<SaveState>(key)) ?? EMPTY;
  }

  const candidates = await sharedCandidates(token, folder, 'os');
  assertNoBranches(candidates);
  const latest = await latestSharedSnapshot(token, 'os', candidates);
  if ((latest?.id ?? null) !== state.head) {
    // A just-verified upload can briefly be absent from Drive's folder listing.
    if (!completed || (latest?.id ?? null) !== completed.parentId) {
      // A device whose local archive already equals the verified head may adopt it safely.
      const matchingHead = latest && !state.pending && latest.schema === ARCHIVE_SCHEMA
        && await sharedChecksum(ARCHIVE_SCHEMA, await collectSharedArchive(!automatic)) === latest.checksum;
      if (!matchingHead || !latest) throw new Error('Drive의 최신 저장본과 이 기기의 변경 내용이 충돌했어요. 기존 데이터는 유지했어요.');
      state = await updateSharedState<SaveState>(key, previous => ({
        ...(previous ?? EMPTY), head: latest.id, checksum: latest.checksum,
      }));
    }
  }
  if (state.pending && state.pending.snapshot.parentId !== state.head) throw new Error('대기 중인 공동 저장본의 기준이 바뀌었어요.');

  if (state.revision > state.syncedRevision || state.pending) {
    const data = await collectSharedArchive(!automatic);
    const checksum = await sharedChecksum(ARCHIVE_SCHEMA, data);
    const sameRetry = retrying && !state.pending && completed?.checksum === checksum;
    if (!state.pending && (sameRetry || (automatic && state.checksum === checksum))) {
      await updateSharedState<SaveState>(key, previous => ({...(previous ?? EMPTY), syncedRevision: state.revision}));
    } else {
      let pending = state.pending;
      if (!pending) {
        const id = await reserveSharedDriveFileId(token);
        if (latest && Date.now() === Date.parse(latest.savedAt)) await new Promise(resolve => setTimeout(resolve, 2));
        const savedAt = new Date().toISOString();
        if (latest && Date.parse(savedAt) <= Date.parse(latest.savedAt)) throw new Error('기기 시각이 Drive 최신 저장 시각보다 늦지 않아요. 기기 시각을 확인해 주세요.');
        const snapshot: SharedSnapshot = {format: SHARED_FORMAT, program: 'os', deviceId: await deviceId(), id: crypto.randomUUID(),
          savedAt, parentId: state.head, schema: ARCHIVE_SCHEMA, checksum, data};
        pending = {fileId: id, snapshot, revision: state.revision};
        const nextPending = pending;
        await updateSharedState<SaveState>(key, previous => ({...(previous ?? EMPTY), pending: nextPending}));
      }
      await verifyTarget(account, folder);
      const {snapshot, fileId} = pending;
      let uploadError: unknown;
      try {
        const uploaded = await uploadBackupJsonMultipart({accessToken: token, folderId: folder, fileId,
          fileName: sharedFileName(snapshot), properties: sharedFileProperties(snapshot), jsonContent: JSON.stringify(snapshot)});
        if (uploaded.id !== fileId) throw new Error('Drive 파일 ID가 예약된 ID와 일치하지 않아요.');
      } catch (error) {
        uploadError = error;
      }
      if (!await readPending(token, pending)) {
        throw uploadError ?? new Error('업로드한 공동 저장본을 아직 검증할 수 없어요. 다음 저장에서 다시 확인해요.');
      }
      await finishPending(key, pending);
      completed = snapshot;
      const remoteAfterSave = await sharedCandidates(token, folder, 'os').catch(() => null);
      if (remoteAfterSave) assertNoBranches(remoteAfterSave);
      // Keep newer local changes dirty if this attempt completed a previously captured snapshot.
      const after = (await readSharedState<SaveState>(key)) ?? EMPTY;
      if (after.revision > after.syncedRevision) scheduleAutomaticSave();
    }
  }
  reported.delete('OS 공동 데이터 저장');
  if (completed) emitOsBackupToast(`OS 공동 데이터 저장이 완료되었습니다. ${new Date(completed.savedAt).toLocaleString('ko-KR')}`, 'success');
}

function scheduleAutomaticSave() {
  clearTimeout(timer);
  timer = setTimeout(() => {
    timer = undefined;
    void serializeSave(() => saveArchive(true)).catch(error => notifyFailure('OS 공동 데이터 저장', error, true));
  }, 900);
}

export function saveSharedDataManually(): Promise<void> {
  return manualSave ??= serializeSave(() => saveArchive(false))
    .catch(error => notifyFailure('OS 공동 데이터 저장', error, false))
    .finally(() => {manualSave = null;});
}

type ExternalCandidate = {folderId: string; snapshot: SharedSnapshot};

async function loadExternal(automatic: boolean, preparedToken?: string, preparedAccount?: string): Promise<void> {
  const account = preparedAccount ?? sharedAccount();
  const folders = await readSharedFolders(account);
  const targets = EXTERNAL_PROGRAMS.filter(program => folders[program]);
  if (!targets.length) {
    if (!automatic) emitOsBackupToast('환경설정에서 외부 프로그램 공동 저장소를 먼저 지정해 주세요.', 'info');
    return;
  }
  const token = preparedToken ?? await requireToken(account, !automatic);
  if (!token) throw new Error('Google Drive에 먼저 연결해 주세요.');
  const messages: string[] = [];
  let failed = false;
  for (const program of targets) {
    const folderId = folders[program]!.id;
    const label = SHARED_PROGRAMS[program];
    const noticeKey = `${label} 공동 데이터`;
    try {
      await checkSharedDriveFolder(token, folderId, false);
      const candidates = await sharedCandidates(token, folderId, program);
      const snapshot = await latestSharedSnapshot(token, program, candidates);
      if (!snapshot) {
        if (!automatic) messages.push(`${label} · 공통 규격 저장본이 없어요.`);
        continue;
      }
      if (sharedAccount() !== account || (await readSharedFolders(account))[program]?.id !== folderId) {
        throw new Error('Google 계정 또는 공동 저장소 지정이 바뀌었어요.');
      }
      let changed = false;
      await updateSharedState<ExternalCandidate>(`external:${account}:${program}`, previous => {
        const before = previous?.snapshot;
        if (before) {
          const delta = sharedTime(snapshot.savedAt)! - sharedTime(before.savedAt)!;
          if (before.id === snapshot.id && (delta !== 0 || before.checksum !== snapshot.checksum)) throw new Error('동일한 저장본 ID의 내용이 바뀌어 충돌이 발생했어요.');
          if (delta < 0 || (delta === 0 && before.checksum === snapshot.checksum)) return previous;
          if (delta === 0) throw new Error('저장 시간이 같은 공동 저장본의 내용이 달라 충돌이 발생했어요.');
        }
        changed = true;
        return {folderId, snapshot};
      });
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
  if (messages.length) emitOsBackupToast(messages.join(' / '), failed ? 'error' : 'info');
  else if (!automatic) emitOsBackupToast('새로 확인할 외부 공동 데이터가 없어요.', 'info');
}

export function loadSharedDataManually(): Promise<void> {
  return loadInFlight ??= loadExternal(false)
    .catch(error => notifyFailure('공동 데이터 불러오기', error, false))
    .finally(() => {loadInFlight = null;});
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
      const folders = await readSharedFolders(account);
      if (!active || !account) return;
      if (folders.os && !saveExecuting) {
        const state = await readSharedState<SaveState>(saveKey(account, folders.os.id));
        if (state && (state.pending || state.revision > state.syncedRevision)) scheduleAutomaticSave();
      }
      if (initialLoadStarted || !EXTERNAL_PROGRAMS.some(program => folders[program])) return;
      const token = await requireToken(account, false);
      if (!active || !token || initialLoadStarted || loadInFlight) return;
      initialLoadStarted = true;
      loadInFlight = loadExternal(true, token, account)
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
    if (draftWriteDepth || isBackupDirtyNotificationSuppressed()) return;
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
