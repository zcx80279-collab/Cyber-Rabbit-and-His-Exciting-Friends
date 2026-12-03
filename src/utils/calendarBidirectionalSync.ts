import { getGoogleAuthManager } from './googleAuthManager';
import {
  subscribeGoogleDriveAuth,
  withGoogleDriveTokenRetry,
} from './googleDriveAuth';
import {
  DriveFileNotFoundError,
  downloadDriveBackupFileContent,
  ensureCyberDiaryBackupFolder,
  listDriveBackupFiles,
  updateDriveJsonFile,
  uploadBackupJsonMultipart,
} from './googleDriveClient';
import {
  CURRENT_PROGRAM_ID,
  GoogleProgramLinkV2Manager,
  PROGRAM_LINK_V2_CHANGED_EVENT,
  PROGRAM_LINK_V2_DRIVE_FOLDER_NAME,
  type RabbitProgramId,
  getGoogleProgramLinkV2Manager,
} from './googleProgramLinkV2';
import {
  type DiaryEntry,
  normalizeDateKey,
  readDiaryEntriesSync,
  saveDiaryEntries,
  subscribeDiaryScheduleMutations,
  withoutDiarySyncNotification,
} from './diaryStorage';
import {
  deleteOsDiarySchedule,
  readOsDiaryRecords,
  toCalendarEntry,
  updateOsDiarySchedule,
} from './osDiaryStorage';

export const CALENDAR_SYNC_V2_FORMAT = 'cyberrabbit-calendar-sync-v2' as const;
export const CALENDAR_SYNC_V2_VERSION = 2 as const;
export const CALENDAR_SYNC_V2_STORAGE_KEY = 'cyberrabbit_calendar_sync_v2_state' as const;
export const CALENDAR_SYNC_V2_IDB_KEY = 'cyberrabbit_calendar_sync_v2_state' as const;
export const CALENDAR_SYNC_V2_STATUS_EVENT = 'cyberrabbit-calendar-sync-v2-status' as const;

export interface CalendarScheduleSyncRecord {
  id: string;
  date: string;
  time?: string;
  title: string;
  content?: string;
  summary?: string;
  tag?: string;
  mood?: string;
  icon?: string;
  completed?: boolean;
  createdAt: string;
  updatedAt: string;
  updatedByProgram?: RabbitProgramId;
  updatedByDeviceId?: string;
}

export interface CalendarScheduleTombstone {
  id: string;
  deletedAt: string;
  deletedByProgram?: RabbitProgramId;
  deletedByDeviceId?: string;
}

export interface CalendarSyncStateSnapshot {
  entries: Record<string, CalendarScheduleSyncRecord>;
  tombstones: Record<string, CalendarScheduleTombstone>;
}

export interface CalendarSyncDocumentV2 {
  format: typeof CALENDAR_SYNC_V2_FORMAT;
  version: typeof CALENDAR_SYNC_V2_VERSION;
  accountEmail: string;
  pairKey: string;
  osUniqueCode: string;
  diaryUniqueCode: string;
  revision: number;
  updatedAt: string;
  lastWriterProgramId: RabbitProgramId;
  lastWriterDeviceId: string;
  checksum: string;
  entries: Record<string, CalendarScheduleSyncRecord>;
  tombstones: Record<string, CalendarScheduleTombstone>;
}

export interface CalendarSyncLocalMetaStore {
  version: typeof CALENDAR_SYNC_V2_VERSION;
  tombstones: Record<string, CalendarScheduleTombstone>;
  pendingLocalChanges: boolean;
  pendingChangeCount: number;
  lastSyncedChecksumByPair: Record<string, string>;
  lastSyncedAt?: string;
  lastError?: string | null;
}

export type CalendarSyncStatusKind =
  | 'idle'
  | 'syncing'
  | 'synced'
  | 'offline-queued'
  | 'unlinked'
  | 'error';

export interface CalendarSyncStatusSnapshot {
  status: CalendarSyncStatusKind;
  authorized: boolean;
  pendingLocalChanges: boolean;
  pendingChangeCount: number;
  pairKey?: string;
  targetDeviceName?: string;
  targetUniqueCode?: string;
  lastSyncedAt?: string;
  lastError?: string | null;
  message: string;
}

export interface CalendarSyncRunResult {
  ok: boolean;
  status: CalendarSyncStatusKind;
  appliedLocalChanges: boolean;
  uploadedRemoteChanges: boolean;
  mergedEntryCount: number;
  tombstoneCount: number;
  checksum?: string;
  message: string;
}

export interface CalendarSyncDriveTransport {
  readDocument(params: {
    accountEmail: string;
    fileName: string;
  }): Promise<{ fileId: string; document: CalendarSyncDocumentV2 } | null>;
  writeDocument(params: {
    accountEmail: string;
    fileName: string;
    existingFileId?: string;
    document: CalendarSyncDocumentV2;
  }): Promise<{ fileId: string }>;
}

export interface CalendarSyncLocalAdapter {
  readSchedules(): Promise<DiaryEntry[]>;
  applyMergedSchedules(params: {
    activeSchedules: DiaryEntry[];
    tombstonedIds: string[];
  }): Promise<void>;
}

export function buildCalendarSyncPairKey(osUniqueCode: string, diaryUniqueCode: string): string {
  return `os_${osUniqueCode.trim()}__diary_${diaryUniqueCode.trim()}`;
}

export function buildCalendarSyncFileName(osUniqueCode: string, diaryUniqueCode: string): string {
  return `CyberRabbit_CalendarSync_v2_${osUniqueCode.trim()}_${diaryUniqueCode.trim()}.json`;
}

function parseUtcMs(iso: string | undefined): number {
  if (!iso || typeof iso !== 'string') return 0;
  const parsed = Date.parse(iso);
  return Number.isFinite(parsed) ? parsed : 0;
}

function normalizeTimeString(value: unknown): string | undefined {
  if (typeof value !== 'string') return undefined;
  const trimmed = value.trim();
  const match = trimmed.match(/^(\d{1,2}):(\d{2})$/);
  if (!match) return undefined;
  const hh = Number(match[1]);
  const mm = Number(match[2]);
  if (hh < 0 || hh > 23 || mm < 0 || mm > 59) return undefined;
  return `${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}`;
}

export function sanitizeCalendarScheduleRecord(
  raw: unknown
): CalendarScheduleSyncRecord | null {
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as Record<string, unknown>;
  const id = typeof obj.id === 'string' ? obj.id.trim() : '';
  const title = typeof obj.title === 'string' ? obj.title.trim() : '';
  if (!id || !title) return null;

  const date = normalizeDateKey(typeof obj.date === 'string' ? obj.date : undefined);
  const createdAt =
    typeof obj.createdAt === 'string' && parseUtcMs(obj.createdAt) > 0
      ? obj.createdAt
      : typeof obj.updatedAt === 'string' && parseUtcMs(obj.updatedAt) > 0
      ? obj.updatedAt
      : new Date().toISOString();
  const updatedAt =
    typeof obj.updatedAt === 'string' && parseUtcMs(obj.updatedAt) > 0
      ? obj.updatedAt
      : createdAt;

  return {
    id,
    date,
    time: normalizeTimeString(obj.time),
    title,
    content: typeof obj.content === 'string' ? obj.content : '',
    summary: typeof obj.summary === 'string' && obj.summary.trim() ? obj.summary.trim() : undefined,
    tag: typeof obj.tag === 'string' && obj.tag.trim() ? obj.tag.trim() : undefined,
    mood: typeof obj.mood === 'string' && obj.mood.trim() ? obj.mood.trim() : undefined,
    icon: typeof obj.icon === 'string' && obj.icon.trim() ? obj.icon.trim() : undefined,
    completed: Boolean(obj.completed),
    createdAt,
    updatedAt,
    updatedByProgram:
      obj.updatedByProgram === 'cyberrabbit_os' ||
      obj.updatedByProgram === 'cyber_diary' ||
      obj.updatedByProgram === 'lovey_dovey_talk'
        ? obj.updatedByProgram
        : undefined,
    updatedByDeviceId:
      typeof obj.updatedByDeviceId === 'string' && obj.updatedByDeviceId.trim()
        ? obj.updatedByDeviceId.trim()
        : undefined,
  };
}

export function sanitizeCalendarTombstone(raw: unknown): CalendarScheduleTombstone | null {
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as Record<string, unknown>;
  const id = typeof obj.id === 'string' ? obj.id.trim() : '';
  const deletedAt = typeof obj.deletedAt === 'string' ? obj.deletedAt.trim() : '';
  if (!id || parseUtcMs(deletedAt) <= 0) return null;
  return {
    id,
    deletedAt,
    deletedByProgram:
      obj.deletedByProgram === 'cyberrabbit_os' ||
      obj.deletedByProgram === 'cyber_diary' ||
      obj.deletedByProgram === 'lovey_dovey_talk'
        ? obj.deletedByProgram
        : undefined,
    deletedByDeviceId:
      typeof obj.deletedByDeviceId === 'string' && obj.deletedByDeviceId.trim()
        ? obj.deletedByDeviceId.trim()
        : undefined,
  };
}

export function diaryEntryToSyncRecord(
  entry: DiaryEntry,
  actor?: { programId?: RabbitProgramId; deviceId?: string }
): CalendarScheduleSyncRecord {
  const createdAt =
    typeof entry.createdAt === 'string' && parseUtcMs(entry.createdAt) > 0
      ? entry.createdAt
      : entry.updatedAt || new Date().toISOString();
  const updatedAt =
    typeof entry.updatedAt === 'string' && parseUtcMs(entry.updatedAt) > 0
      ? entry.updatedAt
      : createdAt;
  return {
    id: entry.id,
    date: normalizeDateKey(entry.date),
    time: normalizeTimeString(entry.time),
    title: (entry.title || '').trim(),
    content: entry.content || '',
    summary: entry.summary,
    tag: entry.tag,
    mood: entry.mood,
    icon: entry.icon,
    completed: Boolean(entry.completed),
    createdAt,
    updatedAt,
    updatedByProgram: actor?.programId,
    updatedByDeviceId: actor?.deviceId,
  };
}

export function syncRecordToDiaryEntry(record: CalendarScheduleSyncRecord): DiaryEntry {
  return {
    id: record.id,
    date: normalizeDateKey(record.date),
    time: normalizeTimeString(record.time),
    title: record.title,
    content: record.content || '',
    summary: record.summary,
    category: 'schedule',
    tag: record.tag,
    mood: record.mood,
    icon: record.icon,
    completed: Boolean(record.completed),
    createdAt: record.createdAt,
    updatedAt: record.updatedAt,
  };
}

function canonicalEntryTieKey(record: CalendarScheduleSyncRecord): string {
  return JSON.stringify([
    record.id,
    record.date,
    record.time || '',
    record.title,
    record.content || '',
    record.summary || '',
    record.tag || '',
    record.mood || '',
    record.icon || '',
    Boolean(record.completed),
    record.createdAt,
    record.updatedAt,
  ]);
}

/**
 * Deterministic hash of canonical calendar sync state (entries + tombstones).
 * Used to skip redundant local writes and Drive uploads — preventing infinite sync loops.
 */
export function computeCalendarStateChecksum(state: CalendarSyncStateSnapshot): string {
  const entryLines = Object.keys(state.entries)
    .sort()
    .map((id) => canonicalEntryTieKey(state.entries[id]));
  const tombstoneLines = Object.keys(state.tombstones)
    .sort()
    .map((id) => `${id}::${state.tombstones[id].deletedAt}`);

  const serialized = JSON.stringify({ e: entryLines, t: tombstoneLines });
  // Fast deterministic FNV-1a 64-bit-like dual 32-bit hash
  let h1 = 0x811c9dc5;
  let h2 = 0x01000193;
  for (let i = 0; i < serialized.length; i++) {
    const ch = serialized.charCodeAt(i);
    h1 ^= ch;
    h1 = Math.imul(h1, 0x01000193);
    h2 ^= ch + (i & 0xff);
    h2 = Math.imul(h2, 0x85ebca6b);
  }
  return `cs2-${(h1 >>> 0).toString(16).padStart(8, '0')}${(h2 >>> 0).toString(16).padStart(8, '0')}`;
}

/**
 * Pure deterministic bidirectional calendar merge (LWW + Tombstones):
 * - Initial link: disjoint IDs from OS and Diary are unioned without loss.
 * - Same ID edit conflict: strictly newer `updatedAt` wins (Last-Write-Wins).
 * - Deleted schedule: tombstone `deletedAt >= updatedAt` wins, preventing resurrection.
 * - Commutative & idempotent: merge(A, B) === merge(B, A), merge(M, M) === M.
 */
export function mergeCalendarSyncStates(
  local: CalendarSyncStateSnapshot,
  remote: CalendarSyncStateSnapshot
): CalendarSyncStateSnapshot {
  const allIds = new Set<string>([
    ...Object.keys(local.entries || {}),
    ...Object.keys(remote.entries || {}),
    ...Object.keys(local.tombstones || {}),
    ...Object.keys(remote.tombstones || {}),
  ]);

  const mergedEntries: Record<string, CalendarScheduleSyncRecord> = {};
  const mergedTombstones: Record<string, CalendarScheduleTombstone> = {};

  for (const id of allIds) {
    const localEntry = sanitizeCalendarScheduleRecord(local.entries?.[id]);
    const remoteEntry = sanitizeCalendarScheduleRecord(remote.entries?.[id]);
    const localTomb = sanitizeCalendarTombstone(local.tombstones?.[id]);
    const remoteTomb = sanitizeCalendarTombstone(remote.tombstones?.[id]);

    let bestEntry: CalendarScheduleSyncRecord | null = null;
    if (localEntry && remoteEntry) {
      const localMs = parseUtcMs(localEntry.updatedAt);
      const remoteMs = parseUtcMs(remoteEntry.updatedAt);
      if (localMs > remoteMs) {
        bestEntry = localEntry;
      } else if (remoteMs > localMs) {
        bestEntry = remoteEntry;
      } else {
        bestEntry =
          canonicalEntryTieKey(localEntry) >= canonicalEntryTieKey(remoteEntry)
            ? localEntry
            : remoteEntry;
      }
    } else {
      bestEntry = localEntry || remoteEntry;
    }

    let bestTomb: CalendarScheduleTombstone | null = null;
    if (localTomb && remoteTomb) {
      bestTomb =
        parseUtcMs(localTomb.deletedAt) >= parseUtcMs(remoteTomb.deletedAt)
          ? localTomb
          : remoteTomb;
    } else {
      bestTomb = localTomb || remoteTomb;
    }

    if (bestTomb && (!bestEntry || parseUtcMs(bestTomb.deletedAt) >= parseUtcMs(bestEntry.updatedAt))) {
      mergedTombstones[id] = bestTomb;
    } else if (bestEntry) {
      mergedEntries[id] = bestEntry;
    }
  }

  return {
    entries: mergedEntries,
    tombstones: mergedTombstones,
  };
}

export function parseCalendarSyncDocumentV2(rawJson: string | null | undefined): CalendarSyncDocumentV2 | null {
  if (!rawJson || typeof rawJson !== 'string') return null;
  try {
    const parsed = JSON.parse(rawJson) as Partial<CalendarSyncDocumentV2>;
    if (
      !parsed ||
      typeof parsed !== 'object' ||
      parsed.format !== CALENDAR_SYNC_V2_FORMAT ||
      typeof parsed.accountEmail !== 'string' ||
      typeof parsed.osUniqueCode !== 'string' ||
      typeof parsed.diaryUniqueCode !== 'string'
    ) {
      return null;
    }

    const entries: Record<string, CalendarScheduleSyncRecord> = {};
    if (parsed.entries && typeof parsed.entries === 'object') {
      for (const rawEntry of Object.values(parsed.entries)) {
        const clean = sanitizeCalendarScheduleRecord(rawEntry);
        if (clean) entries[clean.id] = clean;
      }
    }

    const tombstones: Record<string, CalendarScheduleTombstone> = {};
    if (parsed.tombstones && typeof parsed.tombstones === 'object') {
      for (const rawTomb of Object.values(parsed.tombstones)) {
        const clean = sanitizeCalendarTombstone(rawTomb);
        if (clean) tombstones[clean.id] = clean;
      }
    }

    const state: CalendarSyncStateSnapshot = { entries, tombstones };
    return {
      format: CALENDAR_SYNC_V2_FORMAT,
      version: CALENDAR_SYNC_V2_VERSION,
      accountEmail: parsed.accountEmail.trim(),
      pairKey:
        typeof parsed.pairKey === 'string' && parsed.pairKey.trim()
          ? parsed.pairKey.trim()
          : buildCalendarSyncPairKey(parsed.osUniqueCode, parsed.diaryUniqueCode),
      osUniqueCode: parsed.osUniqueCode.trim(),
      diaryUniqueCode: parsed.diaryUniqueCode.trim(),
      revision: typeof parsed.revision === 'number' && Number.isFinite(parsed.revision) ? parsed.revision : 1,
      updatedAt:
        typeof parsed.updatedAt === 'string' && parseUtcMs(parsed.updatedAt) > 0
          ? parsed.updatedAt
          : new Date().toISOString(),
      lastWriterProgramId:
        parsed.lastWriterProgramId === 'cyberrabbit_os' ||
        parsed.lastWriterProgramId === 'cyber_diary' ||
        parsed.lastWriterProgramId === 'lovey_dovey_talk'
          ? parsed.lastWriterProgramId
          : 'cyberrabbit_os',
      lastWriterDeviceId:
        typeof parsed.lastWriterDeviceId === 'string' ? parsed.lastWriterDeviceId : '',
      checksum: computeCalendarStateChecksum(state),
      entries,
      tombstones,
    };
  } catch {
    return null;
  }
}

function createEmptyMetaStore(): CalendarSyncLocalMetaStore {
  return {
    version: CALENDAR_SYNC_V2_VERSION,
    tombstones: {},
    pendingLocalChanges: false,
    pendingChangeCount: 0,
    lastSyncedChecksumByPair: {},
    lastSyncedAt: undefined,
    lastError: null,
  };
}

function parseMetaStore(raw: string | null | undefined): CalendarSyncLocalMetaStore {
  if (!raw || typeof raw !== 'string') return createEmptyMetaStore();
  try {
    const parsed = JSON.parse(raw) as Partial<CalendarSyncLocalMetaStore>;
    if (!parsed || typeof parsed !== 'object') return createEmptyMetaStore();
    const tombstones: Record<string, CalendarScheduleTombstone> = {};
    if (parsed.tombstones && typeof parsed.tombstones === 'object') {
      for (const rawTomb of Object.values(parsed.tombstones)) {
        const clean = sanitizeCalendarTombstone(rawTomb);
        if (clean) tombstones[clean.id] = clean;
      }
    }
    const lastSyncedChecksumByPair: Record<string, string> = {};
    if (parsed.lastSyncedChecksumByPair && typeof parsed.lastSyncedChecksumByPair === 'object') {
      for (const [k, v] of Object.entries(parsed.lastSyncedChecksumByPair)) {
        if (typeof v === 'string' && v.trim()) {
          lastSyncedChecksumByPair[k] = v.trim();
        }
      }
    }
    return {
      version: CALENDAR_SYNC_V2_VERSION,
      tombstones,
      pendingLocalChanges: Boolean(parsed.pendingLocalChanges),
      pendingChangeCount:
        typeof parsed.pendingChangeCount === 'number' && parsed.pendingChangeCount >= 0
          ? parsed.pendingChangeCount
          : parsed.pendingLocalChanges
          ? 1
          : 0,
      lastSyncedChecksumByPair,
      lastSyncedAt: typeof parsed.lastSyncedAt === 'string' ? parsed.lastSyncedAt : undefined,
      lastError: typeof parsed.lastError === 'string' ? parsed.lastError : null,
    };
  } catch {
    return createEmptyMetaStore();
  }
}

async function saveMetaToIndexedDb(meta: CalendarSyncLocalMetaStore): Promise<void> {
  if (typeof indexedDB === 'undefined') return;
  return new Promise((resolve) => {
    try {
      const req = indexedDB.open('OmnisLoreDB', 2);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains('images')) db.createObjectStore('images');
        if (!db.objectStoreNames.contains('appData')) db.createObjectStore('appData');
      };
      req.onsuccess = () => {
        const db = req.result;
        try {
          if (!db.objectStoreNames.contains('appData')) {
            db.close();
            resolve();
            return;
          }
          const tx = db.transaction('appData', 'readwrite');
          tx.objectStore('appData').put(meta, CALENDAR_SYNC_V2_IDB_KEY);
          tx.oncomplete = () => {
            db.close();
            resolve();
          };
          tx.onerror = () => {
            db.close();
            resolve();
          };
        } catch {
          db.close();
          resolve();
        }
      };
      req.onerror = () => resolve();
    } catch {
      resolve();
    }
  });
}

async function loadMetaFromIndexedDb(): Promise<CalendarSyncLocalMetaStore | null> {
  if (typeof indexedDB === 'undefined') return null;
  return new Promise((resolve) => {
    try {
      const req = indexedDB.open('OmnisLoreDB', 2);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains('images')) db.createObjectStore('images');
        if (!db.objectStoreNames.contains('appData')) db.createObjectStore('appData');
      };
      req.onsuccess = () => {
        const db = req.result;
        try {
          if (!db.objectStoreNames.contains('appData')) {
            db.close();
            resolve(null);
            return;
          }
          const tx = db.transaction('appData', 'readonly');
          const getReq = tx.objectStore('appData').get(CALENDAR_SYNC_V2_IDB_KEY);
          getReq.onsuccess = () => {
            const val = getReq.result;
            db.close();
            if (!val) {
              resolve(null);
              return;
            }
            const serialized = typeof val === 'string' ? val : JSON.stringify(val);
            resolve(parseMetaStore(serialized));
          };
          getReq.onerror = () => {
            db.close();
            resolve(null);
          };
        } catch {
          db.close();
          resolve(null);
        }
      };
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

export function createGoogleDriveCalendarTransport(): CalendarSyncDriveTransport {
  return {
    async readDocument({ accountEmail, fileName }) {
      const result = await withGoogleDriveTokenRetry(
        { interactive: false, account: accountEmail },
        async (accessToken) => {
          const folderId = await ensureCyberDiaryBackupFolder(
            accessToken,
            PROGRAM_LINK_V2_DRIVE_FOLDER_NAME
          );
          const listed = await listDriveBackupFiles(accessToken, folderId);
          const matching = listed.files
            .filter((f) => f.name === fileName)
            .sort((a, b) => parseUtcMs(b.modifiedTime) - parseUtcMs(a.modifiedTime));

          if (matching.length === 0) return { found: false as const };
          const latest = matching[0];
          const raw = await downloadDriveBackupFileContent(accessToken, latest.id);
          const doc = parseCalendarSyncDocumentV2(raw);
          if (!doc) return { found: false as const };
          return { found: true as const, fileId: latest.id, document: doc };
        }
      );

      if (result === null) {
        throw new Error('Google Drive 인증 토큰이 활성화되어 있지 않습니다.');
      }
      if (!result.found) return null;
      return { fileId: result.fileId, document: result.document };
    },

    async writeDocument({ accountEmail, fileName, existingFileId, document }) {
      const jsonContent = JSON.stringify(document, null, 2);
      const written = await withGoogleDriveTokenRetry(
        { interactive: false, account: accountEmail },
        async (accessToken) => {
          if (existingFileId) {
            try {
              const updated = await updateDriveJsonFile({
                accessToken,
                fileId: existingFileId,
                jsonContent,
              });
              return { fileId: updated.id };
            } catch (err) {
              if (!(err instanceof DriveFileNotFoundError)) {
                throw err;
              }
            }
          }

          const folderId = await ensureCyberDiaryBackupFolder(
            accessToken,
            PROGRAM_LINK_V2_DRIVE_FOLDER_NAME
          );
          const uploaded = await uploadBackupJsonMultipart({
            accessToken,
            folderId,
            fileName,
            jsonContent,
          });
          return { fileId: uploaded.id };
        }
      );

      if (!written) {
        throw new Error('Google Drive 인증 토큰이 활성화되어 있지 않습니다.');
      }
      return written;
    },
  };
}

export function createOsLocalCalendarAdapter(): CalendarSyncLocalAdapter {
  return {
    async readSchedules() {
      const byId = new Map<string, DiaryEntry>();

      // 1. Read existing schedules from CyberRabbitOsDiary IndexedDB store
      try {
        const osRecords = await readOsDiaryRecords();
        for (const rec of osRecords) {
          if (rec.kind === 'schedule') {
            byId.set(rec.id, toCalendarEntry(rec));
          }
        }
      } catch {
        // Ignore IDB read issues in restricted runtimes
      }

      // 2. Read schedules from omnis_diary_entries_v1 (taking newer updatedAt on same ID)
      const diaryEntries = readDiaryEntriesSync();
      for (const entry of diaryEntries) {
        if (entry.category !== 'schedule') continue;
        const existing = byId.get(entry.id);
        if (!existing || parseUtcMs(entry.updatedAt) >= parseUtcMs(existing.updatedAt)) {
          byId.set(entry.id, entry);
        }
      }

      return Array.from(byId.values());
    },

    async applyMergedSchedules({ activeSchedules, tombstonedIds }) {
      await withoutDiarySyncNotification(async () => {
        // Preserve ALL non-schedule entries untouched (diary / idea / milestone)
        const currentAll = readDiaryEntriesSync();
        const nonSchedules = currentAll.filter((entry) => entry.category !== 'schedule');
        await saveDiaryEntries([...activeSchedules, ...nonSchedules]);

        // Mirror updates & deletions to matching schedule records in CyberRabbitOsDiary (never touching journal/activity)
        try {
          const osRecords = await readOsDiaryRecords();
          const osScheduleIds = new Set(
            osRecords.filter((rec) => rec.kind === 'schedule').map((rec) => rec.id)
          );
          const tombstoneSet = new Set(tombstonedIds);

          for (const id of tombstoneSet) {
            if (osScheduleIds.has(id)) {
              await deleteOsDiarySchedule(id);
            }
          }

          for (const sched of activeSchedules) {
            if (osScheduleIds.has(sched.id)) {
              await updateOsDiarySchedule(sched.id, {
                title: sched.title,
                date: sched.date,
                time: sched.time || '',
                updatedAt: sched.updatedAt,
              });
            }
          }
        } catch {
          // Non-fatal if CyberRabbitOsDiary IDB is unavailable
        }
      });
    },
  };
}

export interface CalendarBidirectionalSyncManagerOptions {
  programId?: RabbitProgramId;
  storage?: Storage;
  linkManager?: GoogleProgramLinkV2Manager;
  driveTransport?: CalendarSyncDriveTransport;
  localAdapter?: CalendarSyncLocalAdapter;
  getAccountEmail?: () => string | null;
  isOnline?: () => boolean;
  resolvePeerCodes?: (accountEmail: string) => {
    authorized: boolean;
    osUniqueCode: string;
    diaryUniqueCode: string;
    targetDeviceName?: string;
    targetUniqueCode?: string;
    reason?: string;
  };
  verifyRegistryBeforeSync?: boolean;
}

export class CalendarBidirectionalSyncManager {
  private programId: RabbitProgramId;
  private storage?: Storage;
  private linkManager: GoogleProgramLinkV2Manager;
  private driveTransport: CalendarSyncDriveTransport;
  private localAdapter: CalendarSyncLocalAdapter;
  private getAccountEmail: () => string | null;
  private isOnlineFn: () => boolean;
  private resolvePeerCodesOverride?: CalendarBidirectionalSyncManagerOptions['resolvePeerCodes'];
  private verifyRegistryBeforeSync: boolean;
  private meta: CalendarSyncLocalMetaStore;
  private inFlightSync: Promise<CalendarSyncRunResult> | null = null;
  private listeners = new Set<(status: CalendarSyncStatusSnapshot) => void>();
  private currentStatus: CalendarSyncStatusSnapshot;

  constructor(options: CalendarBidirectionalSyncManagerOptions = {}) {
    this.programId = options.programId ?? CURRENT_PROGRAM_ID;
    this.storage =
      options.storage ?? (typeof window !== 'undefined' ? window.localStorage : undefined);
    this.linkManager = options.linkManager ?? getGoogleProgramLinkV2Manager();
    this.driveTransport = options.driveTransport ?? createGoogleDriveCalendarTransport();
    this.localAdapter = options.localAdapter ?? createOsLocalCalendarAdapter();
    this.getAccountEmail =
      options.getAccountEmail ?? (() => getGoogleAuthManager().getState().account?.email ?? null);
    this.isOnlineFn =
      options.isOnline ??
      (() => (typeof navigator === 'undefined' ? true : navigator.onLine !== false));
    this.resolvePeerCodesOverride = options.resolvePeerCodes;
    this.verifyRegistryBeforeSync = options.verifyRegistryBeforeSync ?? true;
    this.meta = this.readMetaFromLocalStorage();
    this.currentStatus = this.computeStatusSnapshot('idle', '양방향 달력 동기화 준비됨');
  }

  private readMetaFromLocalStorage(): CalendarSyncLocalMetaStore {
    if (!this.storage) return createEmptyMetaStore();
    try {
      return parseMetaStore(this.storage.getItem(CALENDAR_SYNC_V2_STORAGE_KEY));
    } catch {
      return createEmptyMetaStore();
    }
  }

  private persistMeta(): void {
    if (this.storage) {
      try {
        this.storage.setItem(CALENDAR_SYNC_V2_STORAGE_KEY, JSON.stringify(this.meta));
      } catch {}
    }
    void saveMetaToIndexedDb(this.meta);
  }

  async hydrateMeta(): Promise<void> {
    const idbMeta = await loadMetaFromIndexedDb();
    if (!idbMeta) return;
    // Merge tombstones from IDB + localStorage so offline deletions survive restart
    for (const [id, tomb] of Object.entries(idbMeta.tombstones)) {
      const existing = this.meta.tombstones[id];
      if (!existing || parseUtcMs(tomb.deletedAt) >= parseUtcMs(existing.deletedAt)) {
        this.meta.tombstones[id] = tomb;
      }
    }
    if (idbMeta.pendingLocalChanges) {
      this.meta.pendingLocalChanges = true;
      this.meta.pendingChangeCount = Math.max(
        this.meta.pendingChangeCount,
        idbMeta.pendingChangeCount
      );
    }
    this.meta.lastSyncedChecksumByPair = {
      ...idbMeta.lastSyncedChecksumByPair,
      ...this.meta.lastSyncedChecksumByPair,
    };
    this.persistMeta();
  }

  getMetaSnapshot(): CalendarSyncLocalMetaStore {
    return {
      ...this.meta,
      tombstones: { ...this.meta.tombstones },
      lastSyncedChecksumByPair: { ...this.meta.lastSyncedChecksumByPair },
    };
  }

  private resolveAuthorization(accountEmail: string | null) {
    if (!accountEmail || !accountEmail.trim()) {
      return {
        authorized: false,
        osUniqueCode: '',
        diaryUniqueCode: '',
        reason: 'Google 계정이 연결되어 있지 않습니다.',
      };
    }

    if (this.resolvePeerCodesOverride) {
      return this.resolvePeerCodesOverride(accountEmail.trim());
    }

    const auth = this.linkManager.isFeatureLinkAuthorized(accountEmail, 'diary');
    if (!auth.authorized || !auth.target) {
      return {
        authorized: false,
        osUniqueCode: auth.currentRegistration?.uniqueCode || '',
        diaryUniqueCode: '',
        reason: auth.reason || '다이어리 기기가 연결되어 있지 않습니다.',
      };
    }

    const osCode = auth.currentRegistration?.uniqueCode;
    if (!osCode) {
      return {
        authorized: false,
        osUniqueCode: '',
        diaryUniqueCode: auth.target.targetUniqueCode,
        reason: '현재 CyberRabbit OS 기기가 아직 6자리 고유번호로 등록되지 않았습니다.',
      };
    }

    return {
      authorized: true,
      osUniqueCode: osCode,
      diaryUniqueCode: auth.target.targetUniqueCode,
      targetDeviceName: auth.target.targetDeviceName,
      targetUniqueCode: auth.target.targetUniqueCode,
    };
  }

  private computeStatusSnapshot(
    status: CalendarSyncStatusKind,
    message: string
  ): CalendarSyncStatusSnapshot {
    const email = this.getAccountEmail();
    const auth = this.resolveAuthorization(email);
    const pairKey =
      auth.authorized && auth.osUniqueCode && auth.diaryUniqueCode
        ? buildCalendarSyncPairKey(auth.osUniqueCode, auth.diaryUniqueCode)
        : undefined;
    return {
      status: auth.authorized ? status : 'unlinked',
      authorized: auth.authorized,
      pendingLocalChanges: this.meta.pendingLocalChanges,
      pendingChangeCount: this.meta.pendingChangeCount,
      pairKey,
      targetDeviceName: auth.targetDeviceName,
      targetUniqueCode: auth.targetUniqueCode,
      lastSyncedAt: this.meta.lastSyncedAt,
      lastError: this.meta.lastError,
      message: auth.authorized ? message : auth.reason || '연결 해제됨 · 양방향 달력 동기화 중단됨',
    };
  }

  private emitStatus(status: CalendarSyncStatusKind, message: string): void {
    this.currentStatus = this.computeStatusSnapshot(status, message);
    for (const listener of this.listeners) {
      try {
        listener(this.currentStatus);
      } catch {}
    }
    if (typeof window !== 'undefined') {
      window.dispatchEvent(
        new CustomEvent(CALENDAR_SYNC_V2_STATUS_EVENT, { detail: this.currentStatus })
      );
    }
  }

  getStatus(): CalendarSyncStatusSnapshot {
    return this.computeStatusSnapshot(this.currentStatus.status, this.currentStatus.message);
  }

  subscribeStatus(listener: (status: CalendarSyncStatusSnapshot) => void): () => void {
    this.listeners.add(listener);
    listener(this.getStatus());
    return () => {
      this.listeners.delete(listener);
    };
  }

  /**
   * Records a local schedule addition or edit (works fully offline).
   * Clears any older tombstone for the same ID and queues pending sync.
   */
  recordLocalUpsert(entry: Pick<DiaryEntry, 'id' | 'updatedAt'>): void {
    const id = entry.id?.trim();
    if (!id) return;
    const existingTomb = this.meta.tombstones[id];
    if (existingTomb && parseUtcMs(entry.updatedAt) >= parseUtcMs(existingTomb.deletedAt)) {
      delete this.meta.tombstones[id];
    }
    this.meta.pendingLocalChanges = true;
    this.meta.pendingChangeCount += 1;
    this.persistMeta();

    const online = this.isOnlineFn();
    this.emitStatus(
      online ? 'idle' : 'offline-queued',
      online
        ? '로컬 일정 변경 감지됨 · 동기화 대기 중'
        : `오프라인 저장 완료 · 재연결 시 자동 동기화 예정 (${this.meta.pendingChangeCount}건)`
    );
  }

  /**
   * Records a durable tombstone for a locally deleted schedule (works fully offline).
   * Guarantees deleted schedules are NEVER resurrected on subsequent syncs.
   */
  recordLocalDelete(id: string, deletedAt?: string): CalendarScheduleTombstone | null {
    const cleanId = id?.trim();
    if (!cleanId) return null;
    const deviceId = this.linkManager.getDeviceIdentity().deviceId;
    const prevTomb = this.meta.tombstones[cleanId];
    const nowMs = Date.now();
    const requestedMs = parseUtcMs(deletedAt);
    const prevMs = parseUtcMs(prevTomb?.deletedAt);
    const finalIso = new Date(Math.max(nowMs, requestedMs, prevMs + 1)).toISOString();

    const tombstone: CalendarScheduleTombstone = {
      id: cleanId,
      deletedAt: finalIso,
      deletedByProgram: this.programId,
      deletedByDeviceId: deviceId,
    };
    this.meta.tombstones[cleanId] = tombstone;
    this.meta.pendingLocalChanges = true;
    this.meta.pendingChangeCount += 1;
    this.persistMeta();

    const online = this.isOnlineFn();
    this.emitStatus(
      online ? 'idle' : 'offline-queued',
      online
        ? '로컬 일정 삭제 기록됨 · 동기화 대기 중'
        : `오프라인 삭제 기록됨 · 재연결 시 자동 동기화 예정 (${this.meta.pendingChangeCount}건)`
    );
    return tombstone;
  }

  /**
   * Executes one single-flight bidirectional calendar sync cycle.
   * - Verifies active, non-revoked Program Link V2 authorization first.
   * - Merges local schedules + tombstones with remote Drive document (LWW + Tombstones).
   * - Skips local writes when merged checksum === local checksum (loop prevention).
   * - Skips remote uploads when merged checksum === remote checksum (loop prevention).
   */
  async syncNow(options?: { skipRegistryRefresh?: boolean }): Promise<CalendarSyncRunResult> {
    if (this.inFlightSync) {
      return this.inFlightSync;
    }

    this.inFlightSync = this.performSync(options).finally(() => {
      this.inFlightSync = null;
    });
    return this.inFlightSync;
  }

  private async performSync(options?: {
    skipRegistryRefresh?: boolean;
  }): Promise<CalendarSyncRunResult> {
    const accountEmail = this.getAccountEmail()?.trim() || null;

    // 1. Offline check — preserve local queue cleanly
    if (!this.isOnlineFn()) {
      const msg = this.meta.pendingLocalChanges
        ? `오프라인 상태입니다 · 대기 중인 일정 변경 ${this.meta.pendingChangeCount}건은 재연결 시 자동 동기화됩니다.`
        : '오프라인 상태입니다 · 연결 복구 시 자동으로 달력을 동기화합니다.';
      this.emitStatus('offline-queued', msg);
      return {
        ok: false,
        status: 'offline-queued',
        appliedLocalChanges: false,
        uploadedRemoteChanges: false,
        mergedEntryCount: 0,
        tombstoneCount: Object.keys(this.meta.tombstones).length,
        message: msg,
      };
    }

    // 2. Authorization gate (before touching Drive calendar file)
    let auth = this.resolveAuthorization(accountEmail);
    if (!auth.authorized || !accountEmail) {
      const msg = auth.reason || '연결된 다이어리가 없어 양방향 달력 동기화가 중단되었습니다.';
      this.emitStatus('unlinked', msg);
      return {
        ok: false,
        status: 'unlinked',
        appliedLocalChanges: false,
        uploadedRemoteChanges: false,
        mergedEntryCount: 0,
        tombstoneCount: Object.keys(this.meta.tombstones).length,
        message: msg,
      };
    }

    // 3. Optionally refresh ProgramLink V2 registry from Drive to catch remote revocations/deletions immediately
    if (
      this.verifyRegistryBeforeSync &&
      !options?.skipRegistryRefresh &&
      !this.resolvePeerCodesOverride
    ) {
      await this.linkManager.syncAccountRegistryWithGoogleDrive(accountEmail);
      auth = this.resolveAuthorization(accountEmail);
      if (!auth.authorized) {
        const msg =
          auth.reason || '상대 프로그램에서 연결이 해제되어 달력 동기화가 즉시 중단되었습니다.';
        this.emitStatus('unlinked', msg);
        return {
          ok: false,
          status: 'unlinked',
          appliedLocalChanges: false,
          uploadedRemoteChanges: false,
          mergedEntryCount: 0,
          tombstoneCount: Object.keys(this.meta.tombstones).length,
          message: msg,
        };
      }
    }

    const pairKey = buildCalendarSyncPairKey(auth.osUniqueCode, auth.diaryUniqueCode);
    const fileName = buildCalendarSyncFileName(auth.osUniqueCode, auth.diaryUniqueCode);
    const deviceId = this.linkManager.getDeviceIdentity().deviceId;

    this.emitStatus('syncing', '양방향 달력 일정을 동기화하는 중입니다…');

    try {
      // 4. Build canonical local snapshot (schedules only + durable tombstones)
      const localSchedules = await this.localAdapter.readSchedules();
      const localEntries: Record<string, CalendarScheduleSyncRecord> = {};
      for (const entry of localSchedules) {
        if (entry.category !== 'schedule') continue;
        const tomb = this.meta.tombstones[entry.id];
        if (tomb && parseUtcMs(tomb.deletedAt) >= parseUtcMs(entry.updatedAt)) {
          continue;
        }
        const rec = diaryEntryToSyncRecord(entry, {
          programId: this.programId,
          deviceId,
        });
        if (rec.id && rec.title) {
          localEntries[rec.id] = rec;
        }
      }

      const localState: CalendarSyncStateSnapshot = {
        entries: localEntries,
        tombstones: { ...this.meta.tombstones },
      };
      const localChecksum = computeCalendarStateChecksum(localState);

      // 5. Read remote Drive calendar sync document
      const remoteRead = await this.driveTransport.readDocument({
        accountEmail,
        fileName,
      });
      const remoteDoc = remoteRead?.document || null;
      const remoteState: CalendarSyncStateSnapshot = remoteDoc
        ? {
            entries: remoteDoc.entries,
            tombstones: remoteDoc.tombstones,
          }
        : { entries: {}, tombstones: {} };
      const remoteChecksum = remoteDoc ? computeCalendarStateChecksum(remoteState) : null;

      // 6. Deterministic LWW + Tombstone merge
      const mergedState = mergeCalendarSyncStates(localState, remoteState);
      const mergedChecksum = computeCalendarStateChecksum(mergedState);

      let appliedLocalChanges = false;
      let uploadedRemoteChanges = false;

      // 7. Apply locally ONLY when merged state actually differs from local state (loop prevention!)
      if (mergedChecksum !== localChecksum) {
        const mergedDiaryEntries = Object.values(mergedState.entries).map(syncRecordToDiaryEntry);
        const tombstonedIds = Object.keys(mergedState.tombstones);
        await this.localAdapter.applyMergedSchedules({
          activeSchedules: mergedDiaryEntries,
          tombstonedIds,
        });
        appliedLocalChanges = true;
      }

      // Always keep merged tombstones locally so future local hydrations respect remote deletions
      this.meta.tombstones = { ...mergedState.tombstones };

      // 8. Upload to Drive ONLY when remote doc is missing or differs from merged state (loop prevention!)
      if (!remoteDoc || mergedChecksum !== remoteChecksum) {
        const nextRevision = (remoteDoc?.revision ?? 0) + 1;
        const nextDoc: CalendarSyncDocumentV2 = {
          format: CALENDAR_SYNC_V2_FORMAT,
          version: CALENDAR_SYNC_V2_VERSION,
          accountEmail,
          pairKey,
          osUniqueCode: auth.osUniqueCode,
          diaryUniqueCode: auth.diaryUniqueCode,
          revision: nextRevision,
          updatedAt: new Date().toISOString(),
          lastWriterProgramId: this.programId,
          lastWriterDeviceId: deviceId,
          checksum: mergedChecksum,
          entries: mergedState.entries,
          tombstones: mergedState.tombstones,
        };
        await this.driveTransport.writeDocument({
          accountEmail,
          fileName,
          existingFileId: remoteRead?.fileId,
          document: nextDoc,
        });
        uploadedRemoteChanges = true;
      }

      const syncedAt = new Date().toISOString();
      this.meta.pendingLocalChanges = false;
      this.meta.pendingChangeCount = 0;
      this.meta.lastSyncedChecksumByPair[pairKey] = mergedChecksum;
      this.meta.lastSyncedAt = syncedAt;
      this.meta.lastError = null;
      this.persistMeta();

      const mergedEntryCount = Object.keys(mergedState.entries).length;
      const tombstoneCount = Object.keys(mergedState.tombstones).length;
      const msg =
        appliedLocalChanges || uploadedRemoteChanges
          ? `양방향 달력 동기화 완료 (${mergedEntryCount}건 반영)`
          : `달력 일정이 이미 최신 상태입니다 (${mergedEntryCount}건)`;

      this.emitStatus('synced', msg);
      return {
        ok: true,
        status: 'synced',
        appliedLocalChanges,
        uploadedRemoteChanges,
        mergedEntryCount,
        tombstoneCount,
        checksum: mergedChecksum,
        message: msg,
      };
    } catch (err: any) {
      const errMsg = err?.message || '양방향 달력 동기화 중 오류가 발생했습니다.';
      const looksOffline =
        !this.isOnlineFn() ||
        /network|failed to fetch|offline|timeout/i.test(String(errMsg));

      this.meta.lastError = errMsg;
      this.persistMeta();

      const nextStatus: CalendarSyncStatusKind = looksOffline ? 'offline-queued' : 'error';
      const displayMsg = looksOffline
        ? '오프라인 또는 네트워크 지연 · 재연결 시 자동 동기화됩니다.'
        : `달력 동기화 대기: ${errMsg}`;
      this.emitStatus(nextStatus, displayMsg);

      return {
        ok: false,
        status: nextStatus,
        appliedLocalChanges: false,
        uploadedRemoteChanges: false,
        mergedEntryCount: 0,
        tombstoneCount: Object.keys(this.meta.tombstones).length,
        message: displayMsg,
      };
    }
  }
}

let singletonCalendarSyncManager: CalendarBidirectionalSyncManager | null = null;

export function getCalendarBidirectionalSyncManager(): CalendarBidirectionalSyncManager {
  if (!singletonCalendarSyncManager) {
    singletonCalendarSyncManager = new CalendarBidirectionalSyncManager();
    void singletonCalendarSyncManager.hydrateMeta();
  }
  return singletonCalendarSyncManager;
}

const DEBOUNCE_SYNC_MS = 1200;
const PERIODIC_POLL_MS = 25000;

/**
 * Starts the app-wide bidirectional calendar sync lifecycle for CyberRabbit OS.
 * - Subscribes to local schedule mutations (add / edit / delete) with loop suppression.
 * - Immediately stops syncing when the linked Diary device is deleted or unlinked.
 * - Flushes queued offline changes automatically on reconnection (`online` event).
 */
export function startCalendarBidirectionalSync(): () => void {
  const manager = getCalendarBidirectionalSyncManager();
  let debounceTimer: ReturnType<typeof setTimeout> | null = null;
  let pollTimer: ReturnType<typeof setInterval> | null = null;
  let stopped = false;

  const clearDebounce = () => {
    if (debounceTimer) {
      clearTimeout(debounceTimer);
      debounceTimer = null;
    }
  };

  const scheduleSync = (delayMs: number) => {
    if (stopped) return;
    clearDebounce();
    debounceTimer = setTimeout(() => {
      debounceTimer = null;
      if (!stopped) {
        void manager.syncNow();
      }
    }, delayMs);
  };

  const unsubMutations = subscribeDiaryScheduleMutations((event) => {
    if (event.kind === 'upsert') {
      manager.recordLocalUpsert(event.entry);
    } else {
      manager.recordLocalDelete(event.id, event.timestamp);
    }
    const status = manager.getStatus();
    if (status.authorized) {
      scheduleSync(DEBOUNCE_SYNC_MS);
    }
  });

  const handleLinkOrAuthChange = () => {
    const status = manager.getStatus();
    if (!status.authorized) {
      clearDebounce();
      return;
    }
    scheduleSync(500);
  };

  const handleOnline = () => {
    const status = manager.getStatus();
    if (status.authorized) {
      scheduleSync(400);
    }
  };

  const handleFocus = () => {
    const status = manager.getStatus();
    if (status.authorized && typeof navigator !== 'undefined' && navigator.onLine !== false) {
      scheduleSync(600);
    }
  };

  const unsubAuth = subscribeGoogleDriveAuth(() => {
    handleLinkOrAuthChange();
  });

  const handleVisibilityChange = () => {
    if (typeof document !== 'undefined' && !document.hidden) {
      handleFocus();
    }
  };

  if (typeof window !== 'undefined') {
    window.addEventListener(PROGRAM_LINK_V2_CHANGED_EVENT, handleLinkOrAuthChange);
    window.addEventListener('online', handleOnline);
    window.addEventListener('focus', handleFocus);
  }
  if (typeof document !== 'undefined') {
    document.addEventListener('visibilitychange', handleVisibilityChange);
  }

  pollTimer = setInterval(() => {
    if (stopped) return;
    if (typeof document !== 'undefined' && document.hidden) return;
    const status = manager.getStatus();
    if (status.authorized && typeof navigator !== 'undefined' && navigator.onLine !== false) {
      void manager.syncNow();
    }
  }, PERIODIC_POLL_MS);

  // Initial sync on startup once hydrated
  void manager.hydrateMeta().then(() => {
    if (!stopped && manager.getStatus().authorized) {
      scheduleSync(800);
    }
  });

  return () => {
    stopped = true;
    clearDebounce();
    if (pollTimer) {
      clearInterval(pollTimer);
      pollTimer = null;
    }
    unsubMutations();
    unsubAuth();
    if (typeof window !== 'undefined') {
      window.removeEventListener(PROGRAM_LINK_V2_CHANGED_EVENT, handleLinkOrAuthChange);
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('focus', handleFocus);
    }
    if (typeof document !== 'undefined') {
      document.removeEventListener('visibilitychange', handleVisibilityChange);
    }
  };
}
