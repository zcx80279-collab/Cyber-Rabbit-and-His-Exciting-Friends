import {
  listDriveFolderFilesForStats,
  listSharedDriveFolders,
  type DriveStorageStatFileEntry,
  type SharedDriveFolder,
} from './googleDriveClient';
import {
  CYBER_DIARY_DRIVE_FOLDER_NAME,
  RECOVERY_BACKUP_FOLDER_SEGMENTS,
} from './googleDriveBackupSchema';
import {PROGRAM_LINK_V2_DRIVE_FOLDER_NAME} from './googleProgramLinkV2';
import {SHARED_PROGRAMS, type SharedFolders, type SharedProgram} from './sharedStorageConfig';

export type DriveStoragePeriodFilter = 'all' | '7d' | '30d' | '90d';
export type DriveStorageSortKey = 'size' | 'fileCount' | 'lastViewedAt' | 'name';
export type DriveStorageSortDirection = 'desc' | 'asc';

export type DriveFolderCategory =
  | 'shared-os'
  | 'shared-diary'
  | 'shared-talk'
  | 'shared-lavi'
  | 'backup'
  | 'program-link'
  | 'other';

export type DriveRecordFolderStat = {
  folderId: string;
  folderName: string;
  category: DriveFolderCategory;
  categoryLabel: string;
  programKey?: SharedProgram;
  fileCount: number;
  totalFileCount: number;
  totalBytes: number;
  overallTotalBytes: number;
  lastViewedAt: string | null;
  lastModifiedAt: string | null;
  lastQueriedAt: string | null;
  files: DriveStorageStatFileEntry[];
  error?: string;
};

export type DriveStorageAnalyticsSummary = {
  totalBytes: number;
  totalFileCount: number;
  folderCount: number;
  activeFolderCount: number;
  lastQueriedAt: string | null;
};

export type RawDriveRecordFolder = {
  folderId: string;
  folderName: string;
  files: DriveStorageStatFileEntry[];
  lastInspectedAt?: string | null;
  error?: string;
};

const STORAGE_INSPECTIONS_KEY = 'cyberrabbit_drive_storage_inspections_v1';

export function formatStorageBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  if (bytes < 1024) return `${Math.round(bytes)} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`;
}

export function isFileWithinPeriod(
  file: DriveStorageStatFileEntry,
  period: DriveStoragePeriodFilter,
  nowMs: number = Date.now()
): boolean {
  if (period === 'all') return true;
  const days = period === '7d' ? 7 : period === '30d' ? 30 : 90;
  const cutoff = nowMs - days * 24 * 60 * 60 * 1000;
  const timestampStr = file.modifiedTime || file.createdTime;
  if (!timestampStr) return false;
  const time = Date.parse(timestampStr);
  return Number.isFinite(time) && time >= cutoff;
}

export function classifyDriveRecordFolder(
  folder: { id: string; name?: string },
  configuredFolders: SharedFolders
): { category: DriveFolderCategory; categoryLabel: string; programKey?: SharedProgram } {
  const folderId = folder.id;
  const name = String(folder.name || '').trim();

  // Check if configured in shared storage
  for (const [progKey, conf] of Object.entries(configuredFolders) as Array<[SharedProgram, SharedFolders[SharedProgram]]>) {
    if (!conf) continue;
    if (conf.id === folderId || conf.parentFolderId === folderId) {
      if (progKey === 'os') {
        return { category: 'shared-os', categoryLabel: 'OS 공동 저장소', programKey: 'os' };
      }
      if (progKey === 'diary') {
        return { category: 'shared-diary', categoryLabel: '다이어리 공동 저장소', programKey: 'diary' };
      }
      if (progKey === 'talk') {
        return { category: 'shared-talk', categoryLabel: '러비러비톡 공동 저장소', programKey: 'talk' };
      }
      if (progKey === 'lavi') {
        return { category: 'shared-lavi', categoryLabel: '라비 공동 저장소', programKey: 'lavi' };
      }
    }
  }

  if (
    name === CYBER_DIARY_DRIVE_FOLDER_NAME ||
    name === 'CyberDiary Backup' ||
    (RECOVERY_BACKUP_FOLDER_SEGMENTS as readonly string[]).includes(name)
  ) {
    return { category: 'backup', categoryLabel: '다이어리 백업 폴더' };
  }
  if (name === PROGRAM_LINK_V2_DRIVE_FOLDER_NAME) {
    return { category: 'program-link', categoryLabel: '프로그램 연동 V2' };
  }
  if (name.includes('Shared') || name.includes('공동') || name.includes('CyberRabbit')) {
    return { category: 'other', categoryLabel: '사이버토끼 공유 폴더' };
  }

  return { category: 'other', categoryLabel: 'Drive 기록 폴더' };
}

export function computeFolderStatsForPeriod(
  rawFolders: RawDriveRecordFolder[],
  configuredFolders: SharedFolders,
  period: DriveStoragePeriodFilter,
  nowMs: number = Date.now()
): { stats: DriveRecordFolderStat[]; summary: DriveStorageAnalyticsSummary } {
  let overallBytes = 0;
  let overallFiles = 0;
  let activeFolders = 0;
  let latestQuery: string | null = null;

  const stats: DriveRecordFolderStat[] = rawFolders.map(raw => {
    const classification = classifyDriveRecordFolder({ id: raw.folderId, name: raw.folderName }, configuredFolders);
    const allFiles = raw.files || [];
    const totalFileCount = allFiles.length;
    const overallTotalBytes = allFiles.reduce((sum, f) => sum + (Number(f.size) || 0), 0);

    const filteredFiles = allFiles.filter(f => isFileWithinPeriod(f, period, nowMs));
    const fileCount = filteredFiles.length;
    const totalBytes = filteredFiles.reduce((sum, f) => sum + (Number(f.size) || 0), 0);

    if (totalFileCount > 0 || totalBytes > 0) {
      activeFolders++;
    }
    if (fileCount > 0 || totalBytes > 0 || period === 'all') {
      overallBytes += totalBytes;
      overallFiles += fileCount;
    }

    if (raw.lastInspectedAt) {
      if (!latestQuery || raw.lastInspectedAt > latestQuery) {
        latestQuery = raw.lastInspectedAt;
      }
    }

    // Compute last viewed and modified
    let maxViewedMs = 0;
    let maxModifiedMs = 0;
    for (const f of (period === 'all' ? allFiles : filteredFiles)) {
      if (f.viewedByMeTime) {
        const v = Date.parse(f.viewedByMeTime);
        if (Number.isFinite(v) && v > maxViewedMs) maxViewedMs = v;
      }
      const m = Date.parse(f.modifiedTime || f.createdTime || '');
      if (Number.isFinite(m) && m > maxModifiedMs) maxModifiedMs = m;
    }

    if (raw.lastInspectedAt) {
      const ins = Date.parse(raw.lastInspectedAt);
      if (Number.isFinite(ins) && ins > maxViewedMs) maxViewedMs = ins;
    }

    const lastViewedAt = maxViewedMs > 0 ? new Date(maxViewedMs).toISOString() : (raw.lastInspectedAt || null);
    const lastModifiedAt = maxModifiedMs > 0 ? new Date(maxModifiedMs).toISOString() : null;

    return {
      folderId: raw.folderId,
      folderName: raw.folderName,
      category: classification.category,
      categoryLabel: classification.categoryLabel,
      programKey: classification.programKey,
      fileCount,
      totalFileCount,
      totalBytes,
      overallTotalBytes,
      lastViewedAt,
      lastModifiedAt,
      lastQueriedAt: raw.lastInspectedAt || null,
      files: filteredFiles.sort((a, b) => {
        const ta = Date.parse(b.modifiedTime || b.createdTime || '');
        const tb = Date.parse(a.modifiedTime || a.createdTime || '');
        return (Number.isFinite(ta) ? ta : 0) - (Number.isFinite(tb) ? tb : 0);
      }),
      error: raw.error,
    };
  });

  return {
    stats,
    summary: {
      totalBytes: overallBytes,
      totalFileCount: overallFiles,
      folderCount: rawFolders.length,
      activeFolderCount: activeFolders,
      lastQueriedAt: latestQuery,
    },
  };
}

export function sortDriveFolderStats(
  stats: DriveRecordFolderStat[],
  sortKey: DriveStorageSortKey,
  sortDir: DriveStorageSortDirection
): DriveRecordFolderStat[] {
  const cloned = [...stats];
  cloned.sort((a, b) => {
    let cmp = 0;
    if (sortKey === 'size') {
      cmp = a.totalBytes - b.totalBytes;
    } else if (sortKey === 'fileCount') {
      cmp = a.fileCount - b.fileCount;
    } else if (sortKey === 'lastViewedAt') {
      const ta = Date.parse(a.lastViewedAt || '');
      const tb = Date.parse(b.lastViewedAt || '');
      cmp = ta - tb;
    } else if (sortKey === 'name') {
      cmp = a.folderName.localeCompare(b.folderName, 'ko');
    }
    return sortDir === 'desc' ? -cmp : cmp;
  });
  return cloned;
}

export function loadStoredInspections(account: string): Record<string, string> {
  if (typeof window === 'undefined') return {};
  try {
    const raw = localStorage.getItem(`${STORAGE_INSPECTIONS_KEY}:${account.trim().toLowerCase()}`);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return typeof parsed === 'object' && parsed !== null ? parsed : {};
  } catch {
    return {};
  }
}

export function saveStoredInspection(account: string, folderId: string, iso: string): void {
  if (typeof window === 'undefined') return;
  try {
    const key = `${STORAGE_INSPECTIONS_KEY}:${account.trim().toLowerCase()}`;
    const current = loadStoredInspections(account);
    current[folderId] = iso;
    localStorage.setItem(key, JSON.stringify(current));
  } catch {
    // ignore
  }
}

export async function fetchDriveRecordFolderStats(params: {
  token: string;
  account: string;
  configuredFolders: SharedFolders;
  nowMs?: number;
}): Promise<RawDriveRecordFolder[]> {
  const { token, account, configuredFolders } = params;
  const nowIso = new Date().toISOString();
  const storedInspections = loadStoredInspections(account);

  // 1. List visible folders from Drive
  const driveFolders = await listSharedDriveFolders(token).catch(() => [] as SharedDriveFolder[]);
  const folderMap = new Map<string, { id: string; name: string; lastInspectedAt?: string | null }>();

  for (const f of driveFolders) {
    folderMap.set(f.id, {
      id: f.id,
      name: f.name || 'Google Drive 폴더',
      lastInspectedAt: storedInspections[f.id] || null,
    });
  }

  // 2. Ensure configured shared storage folders and backup/program-link folders are included
  const foldersToInspect: Array<{ id: string; name: string }> = [];
  const addedIds = new Set<string>();

  for (const [progKey, target] of Object.entries(configuredFolders) as Array<[SharedProgram, SharedFolders[SharedProgram]]>) {
    if (!target?.id) continue;
    const resolvedId = target.kind === 'file' ? target.parentFolderId : target.id;
    if (resolvedId && !addedIds.has(resolvedId)) {
      addedIds.add(resolvedId);
      foldersToInspect.push({
        id: resolvedId,
        name: target.parentFolderName || target.name || `${SHARED_PROGRAMS[progKey]} 폴더`,
      });
    }
  }

  for (const f of folderMap.values()) {
    if (!addedIds.has(f.id)) {
      addedIds.add(f.id);
      foldersToInspect.push({ id: f.id, name: f.name });
    }
  }

  // If no folders found at all, return empty
  if (foldersToInspect.length === 0) {
    return [];
  }

  // 3. Fetch files for each folder in parallel (isolated with Promise.allSettled)
  const results = await Promise.allSettled(
    foldersToInspect.map(async folder => {
      const files = await listDriveFolderFilesForStats(token, folder.id);
      saveStoredInspection(account, folder.id, nowIso);
      return {
        folderId: folder.id,
        folderName: folder.name,
        files,
        lastInspectedAt: nowIso,
      } as RawDriveRecordFolder;
    })
  );

  const rawFolders: RawDriveRecordFolder[] = results.map((res, idx) => {
    const target = foldersToInspect[idx];
    if (res.status === 'fulfilled') {
      return res.value;
    }
    return {
      folderId: target.id,
      folderName: target.name,
      files: [],
      lastInspectedAt: storedInspections[target.id] || null,
      error: res.reason instanceof Error ? res.reason.message : String(res.reason),
    };
  });

  return rawFolders;
}
