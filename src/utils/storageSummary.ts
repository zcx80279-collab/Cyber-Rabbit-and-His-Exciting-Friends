import { getGoogleAuthManager } from './googleAuthManager';
import { getGoogleDriveBackupManager, type GoogleDriveAutoBackupInterval } from './googleDriveBackupManager';
import { getGoogleProgramLinkV2Manager } from './googleProgramLinkV2';
import { loadAppState } from './idbStorage';
import { inspectImageStorageStats, type ImageStorageStats } from './imageStorage';
import {
  readSharedFolders,
  readSharedState,
  resolveSharedStorageFolderId,
  SHARED_PROGRAMS,
  type SharedFolders,
  type SharedProgram,
} from './sharedStorageConfig';
import {
  collectAllActiveMediaRefs,
  formatBytes,
  formatMegabytes,
  getStorageUsageReport,
  isAutoMemoryOptimizationEnabled,
  type StorageUsageReport,
} from './storageCleaner';

export interface IndexedDbStoreSummary {
  id: 'omnis_lore_db' | 'omnis_image_db' | 'cyberrabbit_shared_storage';
  name: string;
  description: string;
  recordCount: number;
  sizeBytes: number;
  sizeFormatted: string;
  sizeMbFormatted: string;
  details: string[];
}

export interface SharedArchiveSyncStatus {
  accountEmail: string;
  osFolderId: string | null;
  osFolderName: string | null;
  revision: number;
  syncedRevision: number;
  hasPendingUpload: boolean;
  configuredTargets: Array<{
    program: SharedProgram;
    label: string;
    targetName: string;
    updatedAt?: string;
  }>;
}

export interface GoogleDriveSyncSummary {
  authStatus: 'connected' | 'reauth-needed' | 'disconnected';
  accountEmail: string | null;
  accountDisplayName: string | null;
  driveAccessVerified: boolean;
  needsReauth: boolean;
  backupFolderName: string;
  backupFolderId: string | null;
  autoBackupEnabled: boolean;
  autoBackupInterval: GoogleDriveAutoBackupInterval;
  lastBackupAt: string | null;
  lastBackupFormatted: string | null;
  lastBackupFileName: string | null;
  lastBackupSizeBytes: number | null;
  backupFileCount: number;
  lastError: string | null;
  sharedArchive: SharedArchiveSyncStatus;
  programLink: {
    registeredCount: number;
    linkedSlotsCount: number;
    currentProgramCode: string | null;
  };
}

export interface StorageSummarySnapshot {
  capturedAt: number;
  browserQuota: {
    supported: boolean;
    usageBytes: number | null;
    quotaBytes: number | null;
    usagePercent: number | null;
    usageMbFormatted: string;
    quotaMbFormatted: string;
  };
  localTotalBytes: number;
  localTotalMbFormatted: string;
  reclaimableBytes: number;
  reclaimableMbFormatted: string;
  autoOptimizationEnabled: boolean;
  indexedDbStores: IndexedDbStoreSummary[];
  imageStats: ImageStorageStats;
  localStorageReport: StorageUsageReport;
  googleDrive: GoogleDriveSyncSummary;
}

function estimateJsonUtf8Bytes(value: unknown): number {
  if (value == null) return 0;
  try {
    const serialized = JSON.stringify(value);
    if (typeof TextEncoder !== 'undefined') {
      return new TextEncoder().encode(serialized).byteLength;
    }
    return serialized.length * 2;
  } catch {
    return 0;
  }
}

export function formatDriveBackupIntervalLabel(interval: GoogleDriveAutoBackupInterval): string {
  switch (interval) {
    case '1hour':
      return '1시간마다 자동';
    case '6hours':
      return '6시간마다 자동';
    case '12hours':
      return '12시간마다 자동';
    case 'idle-5min':
      return '5분 유휴 시 자동';
    case 'daily':
      return '매일 (24시간)';
    case '3days':
      return '3일마다';
    case 'weekly':
      return '일주일마다';
    default:
      return interval;
  }
}

export async function collectStorageSummarySnapshot(): Promise<StorageSummarySnapshot> {
  const localStorageReport = getStorageUsageReport();
  const activeRefs = await collectAllActiveMediaRefs();
  const [appState, imageStats] = await Promise.all([
    loadAppState().catch(() => null),
    inspectImageStorageStats(activeRefs),
  ]);

  const appStateBytes = appState ? estimateJsonUtf8Bytes(appState) : 0;
  const loreCount = appState?.loreEntries?.length ?? 0;
  const galleryCount = appState?.galleryImages?.length ?? 0;
  const diaryCount = appState?.diaryEntries?.length ?? 0;
  const bookmarkCount = appState?.bookmarks?.length ?? 0;
  const appRecordCount = appState ? 1 : 0;

  const authState = getGoogleAuthManager().getState();
  const backupState = getGoogleDriveBackupManager().getState();
  const accountEmail =
    authState.account?.email?.trim() ||
    backupState.userEmail?.trim() ||
    null;
  const normalizedAccount = accountEmail ? accountEmail.toLowerCase() : '';

  let sharedFolders: SharedFolders = {};
  let sharedSyncState: {
    revision?: number;
    syncedRevision?: number;
    pending?: unknown;
  } | null = null;

  if (normalizedAccount) {
    sharedFolders = await readSharedFolders(normalizedAccount).catch(() => ({}));
    const osTarget = sharedFolders.os;
    const osFolderId = resolveSharedStorageFolderId(osTarget);
    if (osFolderId) {
      sharedSyncState = await readSharedState<{
        revision?: number;
        syncedRevision?: number;
        pending?: unknown;
      }>(`archive:${normalizedAccount}:${osFolderId}`).catch(() => null);
    }
  }

  const sharedBytes = estimateJsonUtf8Bytes({ sharedFolders, sharedSyncState });
  const sharedConfiguredTargets = (Object.entries(sharedFolders) as Array<[SharedProgram, NonNullable<SharedFolders[SharedProgram]>]>)
    .filter(([, target]) => Boolean(target?.id))
    .map(([program, target]) => ({
      program,
      label: SHARED_PROGRAMS[program],
      targetName: target.name || target.id,
      updatedAt: target.updatedAt,
    }));

  const indexedDbStores: IndexedDbStoreSummary[] = [
    {
      id: 'omnis_lore_db',
      name: 'OmnisLoreDB',
      description: '세계관·아카이브·다이어리·창 레이아웃 상태',
      recordCount: appRecordCount,
      sizeBytes: appStateBytes,
      sizeFormatted: formatBytes(appStateBytes),
      sizeMbFormatted: formatMegabytes(appStateBytes),
      details: [
        `아카이브 ${loreCount}건`,
        `사진첩 ${galleryCount}건`,
        `다이어리 ${diaryCount}건`,
        `북마크 ${bookmarkCount}건`,
      ],
    },
    {
      id: 'omnis_image_db',
      name: 'OmnisImageDB',
      description: '로컬 이미지·오디오·배경 미디어 캐시',
      recordCount: imageStats.totalCount,
      sizeBytes: imageStats.totalBytes,
      sizeFormatted: formatBytes(imageStats.totalBytes),
      sizeMbFormatted: formatMegabytes(imageStats.totalBytes),
      details: [
        `보관 미디어 ${imageStats.totalCount}개`,
        `중복 캐시 ${imageStats.duplicateCount}개`,
        `임시·미참조 ${imageStats.tempCacheCount + imageStats.orphanCount}개`,
      ],
    },
    {
      id: 'cyberrabbit_shared_storage',
      name: 'CyberRabbitSharedStorage',
      description: '공동 저장소 폴더 매핑 및 동기화 리비전',
      recordCount: sharedConfiguredTargets.length,
      sizeBytes: sharedBytes,
      sizeFormatted: formatBytes(sharedBytes),
      sizeMbFormatted: formatMegabytes(sharedBytes),
      details: [
        `공동 대상 ${sharedConfiguredTargets.length}개`,
        sharedSyncState ? `리비전 r${sharedSyncState.revision ?? 0}` : '리비전 기록 없음',
      ],
    },
  ];

  let browserQuota: StorageSummarySnapshot['browserQuota'] = {
    supported: false,
    usageBytes: null,
    quotaBytes: null,
    usagePercent: null,
    usageMbFormatted: '확인 불가',
    quotaMbFormatted: '확인 불가',
  };

  if (typeof navigator !== 'undefined' && typeof navigator.storage?.estimate === 'function') {
    try {
      const estimate = await navigator.storage.estimate();
      const usageBytes = typeof estimate.usage === 'number' ? estimate.usage : null;
      const quotaBytes = typeof estimate.quota === 'number' ? estimate.quota : null;
      const usagePercent =
        usageBytes !== null && quotaBytes !== null && quotaBytes > 0
          ? Math.min(100, Number(((usageBytes / quotaBytes) * 100).toFixed(2)))
          : null;
      browserQuota = {
        supported: true,
        usageBytes,
        quotaBytes,
        usagePercent,
        usageMbFormatted: usageBytes !== null ? formatMegabytes(usageBytes) : '확인 불가',
        quotaMbFormatted: quotaBytes !== null ? formatMegabytes(quotaBytes) : '확인 불가',
      };
    } catch {
      // Leave unsupported fallback
    }
  }

  const programLinkManager = getGoogleProgramLinkV2Manager();
  const registeredPrograms = accountEmail
    ? programLinkManager.getRegisteredPrograms(accountEmail)
    : [];
  const linkedTargets = accountEmail
    ? programLinkManager.getLinkedTargets(accountEmail)
    : {};
  const currentProgram = accountEmail
    ? programLinkManager.getCurrentProgramRegistration(accountEmail)
    : null;

  const idbTotalBytes = indexedDbStores.reduce((sum, s) => sum + s.sizeBytes, 0);
  const localTotalBytes = idbTotalBytes + localStorageReport.totalBytes;
  const reclaimableBytes =
    imageStats.reclaimableBytes + localStorageReport.estimatedCleanupBytes;

  const authStatus: GoogleDriveSyncSummary['authStatus'] =
    authState.status === 'connected' && !authState.needsReauth
      ? 'connected'
      : authState.needsReauth || backupState.needsAuthForAutoBackup
      ? 'reauth-needed'
      : backupState.isConnected
      ? 'connected'
      : 'disconnected';

  const osTarget = sharedFolders.os;
  const osFolderId = resolveSharedStorageFolderId(osTarget);

  return {
    capturedAt: Date.now(),
    browserQuota,
    localTotalBytes,
    localTotalMbFormatted: formatMegabytes(localTotalBytes),
    reclaimableBytes,
    reclaimableMbFormatted: formatMegabytes(reclaimableBytes),
    autoOptimizationEnabled: isAutoMemoryOptimizationEnabled(),
    indexedDbStores,
    imageStats,
    localStorageReport,
    googleDrive: {
      authStatus,
      accountEmail,
      accountDisplayName: authState.account?.displayName || backupState.userDisplayName || null,
      driveAccessVerified: Boolean(authState.driveAccess?.verified || backupState.hasValidToken),
      needsReauth: Boolean(authState.needsReauth || backupState.needsAuthForAutoBackup),
      backupFolderName: backupState.folderName,
      backupFolderId: backupState.folderId,
      autoBackupEnabled: backupState.autoBackupEnabled,
      autoBackupInterval: backupState.autoBackupInterval,
      lastBackupAt: backupState.lastBackupAt,
      lastBackupFormatted: backupState.lastBackupFormatted,
      lastBackupFileName: backupState.lastBackupFileName,
      lastBackupSizeBytes: backupState.lastBackupSize,
      backupFileCount: backupState.backupFiles.length,
      lastError: backupState.lastError || authState.lastError || null,
      sharedArchive: {
        accountEmail: normalizedAccount,
        osFolderId,
        osFolderName: osTarget?.name || osTarget?.path || null,
        revision: Number(sharedSyncState?.revision ?? 0),
        syncedRevision: Number(sharedSyncState?.syncedRevision ?? 0),
        hasPendingUpload: Boolean(sharedSyncState?.pending),
        configuredTargets: sharedConfiguredTargets,
      },
      programLink: {
        registeredCount: registeredPrograms.length,
        linkedSlotsCount: Object.values(linkedTargets).filter(Boolean).length,
        currentProgramCode: currentProgram?.uniqueCode || null,
      },
    },
  };
}
