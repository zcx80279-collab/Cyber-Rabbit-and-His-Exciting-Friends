import {
  ensureGoogleDriveAccessToken,
  getCurrentGoogleAccountInfo,
  withGoogleDriveTokenRetry,
} from './googleDriveAuth';
import {
  listDriveStorageFoldersAndFiles,
  SHARED_DEFAULT_FOLDER_NAME,
  type DriveStorageRawEntry,
} from './googleDriveClient';
import { CYBER_DIARY_DRIVE_FOLDER_NAME } from './googleDriveBackupSchema';
import { PROGRAM_LINK_V2_DRIVE_FOLDER_NAME } from './googleProgramLinkV2';
import {
  readSharedFolders,
  resolveSharedStorageFolderId,
  SHARED_PROGRAMS,
  type SharedProgram,
} from './sharedStorageConfig';

export type StoragePeriodFilter = 'all' | '7d' | '30d' | '90d';
export type StorageSortKey = 'size' | 'fileCount' | 'lastViewedAt' | 'name';
export type StorageSortDirection = 'desc' | 'asc';
export type DriveFolderCategory = 'backup' | 'shared' | 'program-link' | 'records';

export const DRIVE_ROOT_VIRTUAL_FOLDER_ID = '__drive_root_records__';

export interface DriveRecordFileStat {
  id: string;
  name: string;
  mimeType: string;
  sizeBytes: number;
  createdAt: string | null;
  modifiedAt: string | null;
  viewedAt: string | null;
  lastViewedAt: string | null;
  lastViewedMs: number;
  activityMs: number;
  webViewLink?: string;
}

export interface DriveRecordFolderStat {
  id: string;
  name: string;
  category: DriveFolderCategory;
  categoryLabel: string;
  totalBytes: number;
  fileCount: number;
  totalFileCountAllTime: number;
  lastViewedAt: string | null;
  lastViewedMs: number;
  sharePercent: number;
  webViewLink?: string;
  files: DriveRecordFileStat[];
}

export interface DriveStorageSnapshot {
  accountEmail: string;
  queriedAt: string;
  folders: DriveStorageRawEntry[];
  files: DriveStorageRawEntry[];
  sharedProgramByFolderId: Record<string, SharedProgram>;
}

export interface DriveStorageComputedStats {
  period: StoragePeriodFilter;
  sortKey: StorageSortKey;
  sortDir: StorageSortDirection;
  totalBytes: number;
  totalFiles: number;
  activeFolderCount: number;
  totalFolderCount: number;
  latestViewedAt: string | null;
  folders: DriveRecordFolderStat[];
}

export interface ComputeDriveStorageOptions {
  period: StoragePeriodFilter;
  sortKey: StorageSortKey;
  sortDir: StorageSortDirection;
  searchQuery?: string;
  nowMs?: number;
}

const PERIOD_DAYS_MAP: Record<Exclude<StoragePeriodFilter, 'all'>, number> = {
  '7d': 7,
  '30d': 30,
  '90d': 90,
};

const DAY_MS = 24 * 60 * 60 * 1000;

let cachedSnapshotByAccount = new Map<string, DriveStorageSnapshot>();

function parseIsoMs(value?: string | null): number {
  if (!value || typeof value !== 'string') return 0;
  const parsed = Date.parse(value);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : 0;
}

function normalizeIso(value?: string | null): string | null {
  const ms = parseIsoMs(value);
  return ms > 0 ? new Date(ms).toISOString() : null;
}

function parseSizeBytes(raw?: string | number | null): number {
  if (typeof raw === 'number') {
    return Number.isFinite(raw) && raw > 0 ? Math.floor(raw) : 0;
  }
  if (typeof raw === 'string' && raw.trim()) {
    const parsed = Number(raw);
    return Number.isFinite(parsed) && parsed > 0 ? Math.floor(parsed) : 0;
  }
  return 0;
}

function classifyFolder(
  folderId: string,
  folderName: string,
  sharedProgramByFolderId: Record<string, SharedProgram>
): { category: DriveFolderCategory; categoryLabel: string } {
  const designatedProgram = sharedProgramByFolderId[folderId];
  if (designatedProgram) {
    return {
      category: 'shared',
      categoryLabel: `공동 저장소 · ${SHARED_PROGRAMS[designatedProgram]}`,
    };
  }

  const normalized = folderName.trim().toLowerCase();
  if (
    normalized === CYBER_DIARY_DRIVE_FOLDER_NAME.toLowerCase() ||
    normalized.includes('backup') ||
    normalized.includes('백업')
  ) {
    return { category: 'backup', categoryLabel: '백업 폴더' };
  }

  if (
    normalized === PROGRAM_LINK_V2_DRIVE_FOLDER_NAME.toLowerCase() ||
    normalized.includes('programlink') ||
    normalized.includes('연동')
  ) {
    return { category: 'program-link', categoryLabel: '프로그램 연동' };
  }

  if (
    normalized === SHARED_DEFAULT_FOLDER_NAME.toLowerCase() ||
    normalized.startsWith(SHARED_DEFAULT_FOLDER_NAME.toLowerCase()) ||
    normalized.includes('shared') ||
    normalized.includes('공동')
  ) {
    return { category: 'shared', categoryLabel: '공동 저장소' };
  }

  return { category: 'records', categoryLabel: '기록 폴더' };
}

function buildFileStat(entry: DriveStorageRawEntry): DriveRecordFileStat {
  const viewedAt = normalizeIso(entry.viewedByMeTime);
  const modifiedAt = normalizeIso(entry.modifiedTime);
  const createdAt = normalizeIso(entry.createdTime);

  // Prefer viewedByMeTime for "마지막 조회 시간", falling back to modifiedTime then createdTime
  const lastViewedAt = viewedAt ?? modifiedAt ?? createdAt;
  const lastViewedMs = parseIsoMs(lastViewedAt);
  const activityMs = Math.max(
    parseIsoMs(viewedAt),
    parseIsoMs(modifiedAt),
    parseIsoMs(createdAt)
  );

  return {
    id: entry.id,
    name: entry.name || '이름 없는 파일',
    mimeType: entry.mimeType || 'application/octet-stream',
    sizeBytes: parseSizeBytes(entry.size),
    createdAt,
    modifiedAt,
    viewedAt,
    lastViewedAt,
    lastViewedMs,
    activityMs,
    webViewLink: entry.webViewLink,
  };
}

export function formatStorageBytes(bytes: number): string {
  const safe = Number.isFinite(bytes) && bytes > 0 ? bytes : 0;
  if (safe < 1024) return `${Math.round(safe)} B`;
  const kb = safe / 1024;
  if (kb < 1024) return `${kb >= 100 ? kb.toFixed(0) : kb.toFixed(1)} KB`;
  const mb = kb / 1024;
  if (mb < 1024) return `${mb >= 100 ? mb.toFixed(1) : mb.toFixed(2)} MB`;
  const gb = mb / 1024;
  return `${gb.toFixed(2)} GB`;
}

export function formatStorageDateTime(iso: string | null | undefined): string {
  const ms = parseIsoMs(iso);
  if (!ms) return '조회 기록 없음';
  const date = new Date(ms);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${date.getFullYear()}.${pad(date.getMonth() + 1)}.${pad(date.getDate())} ${pad(
    date.getHours()
  )}:${pad(date.getMinutes())}`;
}

export function formatRelativeTimeKo(
  iso: string | null | undefined,
  nowMs: number = Date.now()
): string {
  const ms = parseIsoMs(iso);
  if (!ms) return '';
  const diffMs = Math.max(0, nowMs - ms);
  const minute = 60 * 1000;
  const hour = 60 * minute;

  if (diffMs < minute) return '방금 전';
  if (diffMs < hour) return `${Math.floor(diffMs / minute)}분 전`;
  if (diffMs < DAY_MS) return `${Math.floor(diffMs / hour)}시간 전`;
  const days = Math.floor(diffMs / DAY_MS);
  if (days < 30) return `${days}일 전`;
  const months = Math.floor(days / 30);
  if (months < 12) return `${months}개월 전`;
  return `${Math.floor(months / 12)}년 전`;
}

export function computeDriveStorageStats(
  snapshot: DriveStorageSnapshot,
  options: ComputeDriveStorageOptions
): DriveStorageComputedStats {
  const nowMs = options.nowMs ?? Date.now();
  const cutoffMs =
    options.period === 'all' ? 0 : nowMs - PERIOD_DAYS_MAP[options.period] * DAY_MS;
  const searchTerm = (options.searchQuery ?? '').trim().toLowerCase();

  const folderMetaMap = new Map<string, DriveStorageRawEntry>();
  for (const folder of snapshot.folders) {
    if (folder?.id) folderMetaMap.set(folder.id, folder);
  }

  const allFilesByFolder = new Map<string, DriveRecordFileStat[]>();
  for (const folderId of folderMetaMap.keys()) {
    allFilesByFolder.set(folderId, []);
  }

  const rootFiles: DriveRecordFileStat[] = [];
  for (const rawFile of snapshot.files) {
    if (!rawFile?.id) continue;
    const fileStat = buildFileStat(rawFile);
    const matchedParents = (rawFile.parents ?? []).filter((pid) => folderMetaMap.has(pid));

    if (matchedParents.length > 0) {
      for (const pid of matchedParents) {
        allFilesByFolder.get(pid)!.push(fileStat);
      }
    } else {
      rootFiles.push(fileStat);
    }
  }

  const rawFolderStats: DriveRecordFolderStat[] = [];

  for (const [folderId, folderEntry] of folderMetaMap.entries()) {
    const allFiles = allFilesByFolder.get(folderId) ?? [];
    const filteredFiles =
      cutoffMs > 0
        ? allFiles.filter((file) => file.activityMs >= cutoffMs)
        : [...allFiles];

    const folderViewedIso =
      normalizeIso(folderEntry.viewedByMeTime) ??
      normalizeIso(folderEntry.modifiedTime) ??
      normalizeIso(folderEntry.createdTime);
    const folderViewedMs = parseIsoMs(folderViewedIso);

    if (cutoffMs > 0 && filteredFiles.length === 0) {
      continue;
    }

    const totalBytes = filteredFiles.reduce((acc, f) => acc + f.sizeBytes, 0);
    let bestViewedMs = 0;
    let bestViewedAt: string | null = null;
    for (const file of filteredFiles) {
      if (file.lastViewedMs > bestViewedMs && file.lastViewedAt) {
        bestViewedMs = file.lastViewedMs;
        bestViewedAt = file.lastViewedAt;
      }
    }
    if (options.period === 'all' && folderViewedMs > bestViewedMs && folderViewedIso) {
      bestViewedMs = folderViewedMs;
      bestViewedAt = folderViewedIso;
    } else if (!bestViewedAt && folderViewedIso) {
      bestViewedMs = folderViewedMs;
      bestViewedAt = folderViewedIso;
    }

    const { category, categoryLabel } = classifyFolder(
      folderId,
      folderEntry.name || '이름 없는 폴더',
      snapshot.sharedProgramByFolderId
    );

    const sortedFiles = [...filteredFiles].sort(
      (a, b) => b.lastViewedMs - a.lastViewedMs || b.sizeBytes - a.sizeBytes || a.name.localeCompare(b.name, 'ko-KR')
    );

    rawFolderStats.push({
      id: folderId,
      name: folderEntry.name || '이름 없는 폴더',
      category,
      categoryLabel,
      totalBytes,
      fileCount: filteredFiles.length,
      totalFileCountAllTime: allFiles.length,
      lastViewedAt: bestViewedAt,
      lastViewedMs: bestViewedMs,
      sharePercent: 0,
      webViewLink: folderEntry.webViewLink,
      files: sortedFiles,
    });
  }

  if (rootFiles.length > 0) {
    const filteredRootFiles =
      cutoffMs > 0
        ? rootFiles.filter((file) => file.activityMs >= cutoffMs)
        : [...rootFiles];

    if (filteredRootFiles.length > 0 || options.period === 'all') {
      const totalBytes = filteredRootFiles.reduce((acc, f) => acc + f.sizeBytes, 0);
      let bestViewedMs = 0;
      let bestViewedAt: string | null = null;
      for (const file of filteredRootFiles) {
        if (file.lastViewedMs > bestViewedMs && file.lastViewedAt) {
          bestViewedMs = file.lastViewedMs;
          bestViewedAt = file.lastViewedAt;
        }
      }
      const sortedRoot = [...filteredRootFiles].sort(
        (a, b) => b.lastViewedMs - a.lastViewedMs || b.sizeBytes - a.sizeBytes || a.name.localeCompare(b.name, 'ko-KR')
      );
      rawFolderStats.push({
        id: DRIVE_ROOT_VIRTUAL_FOLDER_ID,
        name: 'Google Drive 최상위 기록',
        category: 'records',
        categoryLabel: '최상위 기록',
        totalBytes,
        fileCount: filteredRootFiles.length,
        totalFileCountAllTime: rootFiles.length,
        lastViewedAt: bestViewedAt,
        lastViewedMs: bestViewedMs,
        sharePercent: 0,
        files: sortedRoot,
      });
    }
  }

  const searchedFolders = searchTerm
    ? rawFolderStats.filter(
        (folder) =>
          folder.name.toLowerCase().includes(searchTerm) ||
          folder.categoryLabel.toLowerCase().includes(searchTerm) ||
          folder.files.some((file) => file.name.toLowerCase().includes(searchTerm))
      )
    : rawFolderStats;

  const totalBytes = searchedFolders.reduce((acc, folder) => acc + folder.totalBytes, 0);
  const totalFiles = searchedFolders.reduce((acc, folder) => acc + folder.fileCount, 0);
  const totalFolderCount = folderMetaMap.size + (rootFiles.length > 0 ? 1 : 0);

  let latestViewedMs = 0;
  let latestViewedAt: string | null = null;
  for (const folder of searchedFolders) {
    if (folder.lastViewedMs > latestViewedMs && folder.lastViewedAt) {
      latestViewedMs = folder.lastViewedMs;
      latestViewedAt = folder.lastViewedAt;
    }
  }

  const withShare = searchedFolders.map((folder) => ({
    ...folder,
    sharePercent: totalBytes > 0 ? Number(((folder.totalBytes / totalBytes) * 100).toFixed(1)) : 0,
  }));

  const dirMultiplier = options.sortDir === 'asc' ? 1 : -1;
  withShare.sort((a, b) => {
    let cmp = 0;
    switch (options.sortKey) {
      case 'size':
        cmp = a.totalBytes - b.totalBytes;
        if (cmp === 0) cmp = a.fileCount - b.fileCount;
        break;
      case 'fileCount':
        cmp = a.fileCount - b.fileCount;
        if (cmp === 0) cmp = a.totalBytes - b.totalBytes;
        break;
      case 'lastViewedAt':
        cmp = a.lastViewedMs - b.lastViewedMs;
        if (cmp === 0) cmp = a.totalBytes - b.totalBytes;
        break;
      case 'name':
        cmp = a.name.localeCompare(b.name, 'ko-KR');
        break;
    }
    if (cmp !== 0) return cmp * dirMultiplier;
    return a.name.localeCompare(b.name, 'ko-KR');
  });

  return {
    period: options.period,
    sortKey: options.sortKey,
    sortDir: options.sortDir,
    totalBytes,
    totalFiles,
    activeFolderCount: withShare.length,
    totalFolderCount,
    latestViewedAt,
    folders: withShare,
  };
}

export function getCachedDriveStorageSnapshot(accountEmail?: string | null): DriveStorageSnapshot | null {
  const normalized = String(accountEmail ?? getCurrentGoogleAccountInfo()?.email ?? '')
    .trim()
    .toLowerCase();
  if (!normalized) return null;
  return cachedSnapshotByAccount.get(normalized) ?? null;
}

export function clearCachedDriveStorageSnapshots(): void {
  cachedSnapshotByAccount.clear();
}

export async function fetchGoogleDriveStorageSnapshot(options?: {
  interactive?: boolean;
}): Promise<DriveStorageSnapshot> {
  const interactive = options?.interactive ?? false;
  const accountBefore = getCurrentGoogleAccountInfo()?.email?.trim().toLowerCase() ?? '';

  if (interactive) {
    const token = await ensureGoogleDriveAccessToken({ interactive: true });
    if (!token) {
      throw new Error('Google Drive 연결이 완료되지 않았어요. 계정을 확인해 주세요.');
    }
  }

  const activeAccount =
    getCurrentGoogleAccountInfo()?.email?.trim().toLowerCase() || accountBefore;

  const configuredSharedFolders = activeAccount
    ? await readSharedFolders(activeAccount).catch(() => ({}))
    : {};

  const sharedProgramByFolderId: Record<string, SharedProgram> = {};
  const extraFolderIds: string[] = [];

  for (const [program, target] of Object.entries(configuredSharedFolders) as Array<
    [SharedProgram, { id: string; kind?: 'folder' | 'file'; parentFolderId?: string } | undefined]
  >) {
    const resolvedId = resolveSharedStorageFolderId(target);
    if (resolvedId) {
      sharedProgramByFolderId[resolvedId] = program;
      extraFolderIds.push(resolvedId);
    }
  }

  const result = await withGoogleDriveTokenRetry(
    { interactive, account: activeAccount || undefined },
    async (token) => listDriveStorageFoldersAndFiles(token, extraFolderIds)
  );

  if (!result) {
    throw new Error('Google Drive에 연결되어 있지 않아요. 먼저 Google 계정을 연결해 주세요.');
  }

  const finalAccount =
    getCurrentGoogleAccountInfo()?.email?.trim().toLowerCase() || activeAccount;
  const snapshot: DriveStorageSnapshot = {
    accountEmail: finalAccount,
    queriedAt: new Date().toISOString(),
    folders: result.folders,
    files: result.files,
    sharedProgramByFolderId,
  };

  if (finalAccount) {
    cachedSnapshotByAccount.set(finalAccount, snapshot);
  }

  return snapshot;
}
