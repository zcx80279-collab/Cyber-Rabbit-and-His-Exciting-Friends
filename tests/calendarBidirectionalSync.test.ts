import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  CalendarBidirectionalSyncManager,
  type CalendarSyncDocumentV2,
  type CalendarSyncDriveTransport,
  type CalendarSyncLocalAdapter,
  computeCalendarStateChecksum,
  mergeCalendarSyncStates,
} from '../src/utils/calendarBidirectionalSync';
import type { DiaryEntry } from '../src/utils/diaryStorage';
import { GoogleProgramLinkV2Manager } from '../src/utils/googleProgramLinkV2';

class MemoryStorage implements Storage {
  private map = new Map<string, string>();
  get length(): number {
    return this.map.size;
  }
  clear(): void {
    this.map.clear();
  }
  getItem(key: string): string | null {
    return this.map.has(key) ? this.map.get(key)! : null;
  }
  key(index: number): string | null {
    return Array.from(this.map.keys())[index] ?? null;
  }
  removeItem(key: string): void {
    this.map.delete(key);
  }
  setItem(key: string, value: string): void {
    this.map.set(key, String(value));
  }
}

class InMemoryDriveCalendarServer {
  files = new Map<string, { fileId: string; document: CalendarSyncDocumentV2 }>();
  writeCount = 0;
  readCount = 0;

  createTransport(): CalendarSyncDriveTransport {
    return {
      readDocument: async ({ fileName }) => {
        this.readCount += 1;
        const found = this.files.get(fileName);
        if (!found) return null;
        return {
          fileId: found.fileId,
          document: JSON.parse(JSON.stringify(found.document)),
        };
      },
      writeDocument: async ({ fileName, existingFileId, document }) => {
        this.writeCount += 1;
        const fileId = existingFileId || `drive-file-${this.files.size + 1}`;
        this.files.set(fileName, {
          fileId,
          document: JSON.parse(JSON.stringify(document)),
        });
        return { fileId };
      },
    };
  }
}

function createInMemoryPeerCalendarStore(initialEntries: DiaryEntry[] = []) {
  let entries: DiaryEntry[] = [...initialEntries];
  let applyCount = 0;

  const adapter: CalendarSyncLocalAdapter = {
    readSchedules: async () => entries.filter((e) => e.category === 'schedule'),
    applyMergedSchedules: async ({ activeSchedules }) => {
      applyCount += 1;
      const nonSchedules = entries.filter((e) => e.category !== 'schedule');
      entries = [...activeSchedules, ...nonSchedules];
    },
  };

  return {
    adapter,
    getAllEntries: () => [...entries],
    getSchedules: () => entries.filter((e) => e.category === 'schedule'),
    getApplyCount: () => applyCount,
    upsertLocal(entry: DiaryEntry) {
      const idx = entries.findIndex((e) => e.id === entry.id);
      if (idx >= 0) entries[idx] = entry;
      else entries.push(entry);
    },
    deleteLocal(id: string) {
      entries = entries.filter((e) => e.id !== id);
    },
  };
}

function makeSchedule(
  overrides: Partial<DiaryEntry> & { id: string; title: string; date?: string }
): DiaryEntry {
  const createdAt = overrides.createdAt || '2026-11-20T09:00:00.000Z';
  const updatedAt = overrides.updatedAt || createdAt;
  return {
    id: overrides.id,
    date: overrides.date || '2026-11-26',
    time: overrides.time,
    title: overrides.title,
    content: overrides.content || '',
    category: overrides.category || 'schedule',
    completed: overrides.completed ?? false,
    createdAt,
    updatedAt,
  };
}

test('mergeCalendarSyncStates resolves edit conflicts by latest updatedAt (LWW) and prevents deleted schedule resurrection via tombstones', () => {
  const local = {
    entries: {
      'sched-edit': {
        id: 'sched-edit',
        date: '2026-11-26',
        title: 'OS에서 먼저 수정한 제목',
        content: '',
        completed: false,
        createdAt: '2026-11-20T00:00:00.000Z',
        updatedAt: '2026-11-25T10:00:00.000Z',
      },
      'sched-deleted': {
        id: 'sched-deleted',
        date: '2026-11-27',
        title: '다이어리에서 삭제된 일정',
        content: '',
        completed: false,
        createdAt: '2026-11-20T00:00:00.000Z',
        updatedAt: '2026-11-25T08:00:00.000Z',
      },
      'sched-os-only': {
        id: 'sched-os-only',
        date: '2026-11-28',
        title: 'OS 기존 일정',
        content: '',
        completed: false,
        createdAt: '2026-11-20T00:00:00.000Z',
        updatedAt: '2026-11-20T00:00:00.000Z',
      },
    },
    tombstones: {},
  };

  const remote = {
    entries: {
      'sched-edit': {
        id: 'sched-edit',
        date: '2026-11-26',
        title: '다이어리에서 더 늦게 수정한 제목',
        content: '',
        completed: false,
        createdAt: '2026-11-20T00:00:00.000Z',
        updatedAt: '2026-11-25T12:30:00.000Z',
      },
      'sched-diary-only': {
        id: 'sched-diary-only',
        date: '2026-11-29',
        title: '다이어리 기존 일정',
        content: '',
        completed: false,
        createdAt: '2026-11-21T00:00:00.000Z',
        updatedAt: '2026-11-21T00:00:00.000Z',
      },
    },
    tombstones: {
      'sched-deleted': {
        id: 'sched-deleted',
        deletedAt: '2026-11-25T09:00:00.000Z',
        deletedByProgram: 'cyber_diary' as const,
      },
    },
  };

  const mergedA = mergeCalendarSyncStates(local, remote);
  const mergedB = mergeCalendarSyncStates(remote, local);

  // Commutative & identical checksum from either side
  assert.equal(computeCalendarStateChecksum(mergedA), computeCalendarStateChecksum(mergedB));

  // Initial schedules from both sides preserved
  assert.equal(mergedA.entries['sched-os-only']?.title, 'OS 기존 일정');
  assert.equal(mergedA.entries['sched-diary-only']?.title, '다이어리 기존 일정');

  // LWW edit conflict winner
  assert.equal(mergedA.entries['sched-edit']?.title, '다이어리에서 더 늦게 수정한 제목');

  // Deleted schedule NOT resurrected and tombstone retained
  assert.equal(mergedA.entries['sched-deleted'], undefined);
  assert.equal(mergedA.tombstones['sched-deleted']?.deletedAt, '2026-11-25T09:00:00.000Z');
});

test('full bidirectional calendar sync lifecycle between CyberRabbit OS and Cyber Diary covers add/edit/delete, initial merge, offline reconnect, unlink/delete preservation, 6-digit re-link, and zero infinite loops', async () => {
  const email = 'rabbit-pair@gmail.com';
  const driveServer = new InMemoryDriveCalendarServer();
  const osStorage = new MemoryStorage();
  const diaryStorage = new MemoryStorage();
  const linkStorage = new MemoryStorage();

  // Setup Program Link V2 linking CyberRabbit OS (#039104) <-> Cyber Diary (#007312)
  const linkManager = new GoogleProgramLinkV2Manager({
    storage: linkStorage,
    enableDriveSync: false,
    randomFn: () => 0.039104,
  });
  await linkManager.registerCurrentProgram(
    { email, uid: 'uid-pair' },
    { customDeviceName: '메인 PC', syncDrive: false }
  );
  const diaryProgram = linkManager.registerCompanionProgramByCode({
    accountEmail: email,
    programId: 'cyber_diary',
    uniqueCode: '007312',
    deviceName: '갤럭시 탭 다이어리',
    osPlatform: 'Android',
    deviceId: 'dev-and-diary-tab',
  });
  linkManager.selectLinkTarget({
    accountEmail: email,
    slot: 'diary',
    targetUniqueCode: '007312',
  });

  // Pre-existing schedules + non-schedule diary note on BOTH sides before initial link sync
  const osStore = createInMemoryPeerCalendarStore([
    makeSchedule({ id: 'os-init-1', date: '2026-11-25', title: 'OS 기존 회의' }),
    makeSchedule({
      id: 'os-journal-note',
      date: '2026-11-25',
      title: 'OS 개인 일기 (비동기화 대상)',
      category: 'diary',
    }),
  ]);
  const diaryStore = createInMemoryPeerCalendarStore([
    makeSchedule({ id: 'diary-init-1', date: '2026-11-26', title: '다이어리 기존 약속' }),
  ]);

  let osOnline = true;
  let diaryOnline = true;

  const osSync = new CalendarBidirectionalSyncManager({
    programId: 'cyberrabbit_os',
    storage: osStorage,
    linkManager,
    driveTransport: driveServer.createTransport(),
    localAdapter: osStore.adapter,
    getAccountEmail: () => email,
    isOnline: () => osOnline,
    verifyRegistryBeforeSync: false,
  });

  // Companion Cyber Diary peer shares the exact same authorization & Drive file
  const diarySync = new CalendarBidirectionalSyncManager({
    programId: 'cyber_diary',
    storage: diaryStorage,
    linkManager,
    driveTransport: driveServer.createTransport(),
    localAdapter: diaryStore.adapter,
    getAccountEmail: () => email,
    isOnline: () => diaryOnline,
    verifyRegistryBeforeSync: false,
    resolvePeerCodes: (acc) => {
      const auth = linkManager.isFeatureLinkAuthorized(acc, 'diary');
      return {
        authorized: auth.authorized,
        osUniqueCode: auth.currentRegistration?.uniqueCode || '',
        diaryUniqueCode: auth.target?.targetUniqueCode || '',
        targetDeviceName: '메인 PC',
        targetUniqueCode: auth.currentRegistration?.uniqueCode,
        reason: auth.reason,
      };
    },
  });

  // [CHECK 3] Initial link: BOTH sides preserve & merge existing schedules without duplicates
  const initOsRes = await osSync.syncNow();
  assert.equal(initOsRes.ok, true);
  assert.equal(initOsRes.uploadedRemoteChanges, true);

  const initDiaryRes = await diarySync.syncNow();
  assert.equal(initDiaryRes.ok, true);
  assert.equal(initDiaryRes.mergedEntryCount, 2);

  const osAfterInit = await osSync.syncNow();
  assert.equal(osAfterInit.ok, true);
  assert.equal(osAfterInit.mergedEntryCount, 2);

  assert.deepEqual(
    osStore.getSchedules().map((e) => e.id).sort(),
    ['diary-init-1', 'os-init-1']
  );
  assert.deepEqual(
    diaryStore.getSchedules().map((e) => e.id).sort(),
    ['diary-init-1', 'os-init-1']
  );
  // Non-schedule OS diary note stays completely untouched!
  assert.equal(osStore.getAllEntries().some((e) => e.id === 'os-journal-note'), true);

  // [CHECK 7b] Infinite sync loop prevention: steady-state re-sync does 0 local writes and 0 Drive uploads
  const writesBeforeIdle = driveServer.writeCount;
  const osAppliesBeforeIdle = osStore.getApplyCount();
  const diaryAppliesBeforeIdle = diaryStore.getApplyCount();

  const idleOs = await osSync.syncNow();
  const idleDiary = await diarySync.syncNow();
  assert.equal(idleOs.appliedLocalChanges, false);
  assert.equal(idleOs.uploadedRemoteChanges, false);
  assert.equal(idleDiary.appliedLocalChanges, false);
  assert.equal(idleDiary.uploadedRemoteChanges, false);
  assert.equal(driveServer.writeCount, writesBeforeIdle);
  assert.equal(osStore.getApplyCount(), osAppliesBeforeIdle);
  assert.equal(diaryStore.getApplyCount(), diaryAppliesBeforeIdle);

  // [CHECK 1] OS add -> edit -> delete reflected in Diary
  const osNew = makeSchedule({
    id: 'uuid-os-added',
    date: '2026-11-27',
    time: '14:00',
    title: 'OS에서 추가한 일정',
    updatedAt: '2026-11-25T10:00:00.000Z',
  });
  osStore.upsertLocal(osNew);
  osSync.recordLocalUpsert(osNew);
  await osSync.syncNow();
  await diarySync.syncNow();
  assert.equal(
    diaryStore.getSchedules().find((e) => e.id === 'uuid-os-added')?.title,
    'OS에서 추가한 일정'
  );

  // Edit on OS
  const osEdited = {
    ...osNew,
    title: 'OS에서 수정한 일정',
    updatedAt: '2026-11-25T11:00:00.000Z',
  };
  osStore.upsertLocal(osEdited);
  osSync.recordLocalUpsert(osEdited);
  await osSync.syncNow();
  await diarySync.syncNow();
  assert.equal(
    diaryStore.getSchedules().find((e) => e.id === 'uuid-os-added')?.title,
    'OS에서 수정한 일정'
  );

  // Delete on OS -> tombstone prevents resurrection in Diary
  osStore.deleteLocal('uuid-os-added');
  osSync.recordLocalDelete('uuid-os-added', '2026-11-25T12:00:00.000Z');
  await osSync.syncNow();
  await diarySync.syncNow();
  assert.equal(diaryStore.getSchedules().some((e) => e.id === 'uuid-os-added'), false);
  // Re-syncing OS again must NOT resurrect deleted schedule
  await osSync.syncNow();
  assert.equal(osStore.getSchedules().some((e) => e.id === 'uuid-os-added'), false);

  // [CHECK 2] Diary add -> edit -> delete reflected in OS
  const diaryNew = makeSchedule({
    id: 'uuid-diary-added',
    date: '2026-11-28',
    time: '19:30',
    title: '다이어리에서 추가한 일정',
    updatedAt: '2026-11-25T13:00:00.000Z',
  });
  diaryStore.upsertLocal(diaryNew);
  diarySync.recordLocalUpsert(diaryNew);
  await diarySync.syncNow();
  await osSync.syncNow();
  assert.equal(
    osStore.getSchedules().find((e) => e.id === 'uuid-diary-added')?.title,
    '다이어리에서 추가한 일정'
  );

  const diaryEdited = {
    ...diaryNew,
    title: '다이어리에서 수정한 일정',
    updatedAt: '2026-11-25T14:00:00.000Z',
  };
  diaryStore.upsertLocal(diaryEdited);
  diarySync.recordLocalUpsert(diaryEdited);
  await diarySync.syncNow();
  await osSync.syncNow();
  assert.equal(
    osStore.getSchedules().find((e) => e.id === 'uuid-diary-added')?.title,
    '다이어리에서 수정한 일정'
  );

  diaryStore.deleteLocal('uuid-diary-added');
  diarySync.recordLocalDelete('uuid-diary-added', '2026-11-25T15:00:00.000Z');
  await diarySync.syncNow();
  await osSync.syncNow();
  assert.equal(osStore.getSchedules().some((e) => e.id === 'uuid-diary-added'), false);

  // [CHECK 5] Offline add, edit, and delete on OS -> queued and synced upon reconnection
  osOnline = false;
  const offlineAdded = makeSchedule({
    id: 'uuid-offline-add',
    date: '2026-11-29',
    title: '오프라인 일정',
    updatedAt: '2026-11-25T16:00:00.000Z',
  });
  osStore.upsertLocal(offlineAdded);
  osSync.recordLocalUpsert(offlineAdded);

  osStore.deleteLocal('os-init-1');
  osSync.recordLocalDelete('os-init-1', '2026-11-25T16:05:00.000Z');

  const offlineAttempt = await osSync.syncNow();
  assert.equal(offlineAttempt.ok, false);
  assert.equal(offlineAttempt.status, 'offline-queued');
  assert.equal(osSync.getStatus().pendingLocalChanges, true);

  // Reconnect online -> flushes queued offline add + delete to Diary!
  osOnline = true;
  const reconnectOs = await osSync.syncNow();
  assert.equal(reconnectOs.ok, true);
  assert.equal(reconnectOs.uploadedRemoteChanges, true);
  assert.equal(osSync.getStatus().pendingLocalChanges, false);

  await diarySync.syncNow();
  assert.equal(
    diaryStore.getSchedules().some((e) => e.id === 'uuid-offline-add'),
    true
  );
  assert.equal(
    diaryStore.getSchedules().some((e) => e.id === 'os-init-1'),
    false
  );

  // [CHECK 6] Delete connected device -> BOTH sides unlink, sync stops, existing schedules PRESERVED!
  const deleteDeviceRes = await linkManager.removeConnectedDevice({
    accountEmail: email,
    registrationKey: diaryProgram.registrationKey,
    syncDrive: false,
  });
  assert.equal(deleteDeviceRes.ok, true);

  const writesAfterDelete = driveServer.writeCount;
  const osAfterDeleteEntry = makeSchedule({
    id: 'uuid-after-unlink-os',
    date: '2026-11-30',
    title: '연결 해제 후 OS 단독 일정',
    updatedAt: '2026-11-25T17:00:00.000Z',
  });
  osStore.upsertLocal(osAfterDeleteEntry);
  osSync.recordLocalUpsert(osAfterDeleteEntry);

  const blockedOsSync = await osSync.syncNow();
  const blockedDiarySync = await diarySync.syncNow();
  assert.equal(blockedOsSync.ok, false);
  assert.equal(blockedOsSync.status, 'unlinked');
  assert.equal(blockedDiarySync.ok, false);
  assert.equal(blockedDiarySync.status, 'unlinked');
  assert.equal(driveServer.writeCount, writesAfterDelete); // Zero Drive writes while unlinked!

  // Existing schedules remain intact on BOTH sides
  assert.equal(osStore.getSchedules().some((e) => e.id === 'diary-init-1'), true);
  assert.equal(osStore.getSchedules().some((e) => e.id === 'uuid-offline-add'), true);
  assert.equal(diaryStore.getSchedules().some((e) => e.id === 'diary-init-1'), true);
  assert.equal(diaryStore.getSchedules().some((e) => e.id === 'uuid-offline-add'), true);
  // Schedule added while unlinked is NOT pushed to Diary yet
  assert.equal(diaryStore.getSchedules().some((e) => e.id === 'uuid-after-unlink-os'), false);

  // [CHECK 7a] Re-link via existing 6-digit code -> resumes sync & merges schedules added during unlink!
  linkManager.registerCompanionProgramByCode({
    accountEmail: email,
    programId: 'cyber_diary',
    uniqueCode: '007312',
    deviceName: '갤럭시 탭 다이어리',
    osPlatform: 'Android',
    deviceId: 'dev-and-diary-tab',
  });
  linkManager.selectLinkTarget({
    accountEmail: email,
    slot: 'diary',
    targetUniqueCode: '007312',
  });

  const relinkOsRes = await osSync.syncNow();
  assert.equal(relinkOsRes.ok, true);
  const relinkDiaryRes = await diarySync.syncNow();
  assert.equal(relinkDiaryRes.ok, true);
  assert.equal(
    diaryStore.getSchedules().some((e) => e.id === 'uuid-after-unlink-os'),
    true
  );
});
