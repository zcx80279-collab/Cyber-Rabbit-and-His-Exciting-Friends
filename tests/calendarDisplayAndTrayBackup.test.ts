import test from 'node:test';
import assert from 'node:assert/strict';
import type { DiaryEntry } from '../src/utils/diaryStorage';
import {
  buildCalendarCellDisplay,
  computeCalendarCellMaxSlots,
  groupMonthEntriesByDate,
} from '../src/utils/calendarCellDisplay';
import {
  runTrayGoogleDriveBackup,
  runTrayLocalFolderBackup,
} from '../src/utils/trayQuickBackup';

function makeEntry(overrides: Partial<DiaryEntry> & { id: string; title: string }): DiaryEntry {
  return {
    id: overrides.id,
    date: overrides.date ?? '2026-05-14',
    title: overrides.title,
    category: overrides.category ?? 'schedule',
    time: overrides.time,
    memo: overrides.memo ?? '',
    completed: overrides.completed ?? false,
    createdAt: overrides.createdAt ?? '2026-05-01T00:00:00.000Z',
    updatedAt: overrides.updatedAt ?? '2026-05-01T00:00:00.000Z',
  };
}

test('buildCalendarCellDisplay returns empty display when date has no schedules', () => {
  const result = buildCalendarCellDisplay([], 2);
  assert.deepEqual(result, { visible: [], overflowCount: 0, overflowLabel: '' });
});

test('buildCalendarCellDisplay shows 1 or 2 schedules without +N건 when maxSlots is 2', () => {
  const one = [makeEntry({ id: '1', title: '팀 회의' })];
  const res1 = buildCalendarCellDisplay(one, 2);
  assert.equal(res1.visible.length, 1);
  assert.equal(res1.visible[0].title, '팀 회의');
  assert.equal(res1.overflowCount, 0);
  assert.equal(res1.overflowLabel, '');

  const two = [
    makeEntry({ id: '1', title: '팀 회의' }),
    makeEntry({ id: '2', title: '아주 긴 일정 제목이라서 셀에서 말줄임표로 잘려야 합니다' }),
  ];
  const res2 = buildCalendarCellDisplay(two, 2);
  assert.equal(res2.visible.length, 2);
  assert.equal(res2.overflowCount, 0);
  assert.equal(res2.overflowLabel, '');
});

test('buildCalendarCellDisplay formats overflow as +N건 when schedules exceed cell slots', () => {
  const entries = [
    makeEntry({ id: '1', title: '오전 미팅' }),
    makeEntry({ id: '2', title: '점심 약속' }),
    makeEntry({ id: '3', title: '병원 예약' }),
    makeEntry({ id: '4', title: '저녁 운동' }),
  ];

  const compact = buildCalendarCellDisplay(entries, computeCalendarCellMaxSlots(56));
  assert.equal(compact.visible.length, 1);
  assert.equal(compact.visible[0].title, '오전 미팅');
  assert.equal(compact.overflowCount, 3);
  assert.equal(compact.overflowLabel, '+3건');

  const spacious = buildCalendarCellDisplay(entries, computeCalendarCellMaxSlots(84));
  assert.equal(spacious.visible.length, 2);
  assert.deepEqual(
    spacious.visible.map((e) => e.title),
    ['오전 미팅', '점심 약속']
  );
  assert.equal(spacious.overflowCount, 2);
  assert.equal(spacious.overflowLabel, '+2건');
});

test('groupMonthEntriesByDate filters by month and keeps time-ascending order', () => {
  const entries = [
    makeEntry({ id: 'late', date: '2026-05-14', time: '18:00', title: '저녁 약속' }),
    makeEntry({ id: 'early', date: '2026-05-14', time: '09:00', title: '아침 체크' }),
    makeEntry({ id: 'other-month', date: '2026-06-01', time: '10:00', title: '다음 달 일정' }),
  ];

  const grouped = groupMonthEntriesByDate(entries, 2026, 5);
  assert.deepEqual(Object.keys(grouped), ['2026-05-14']);
  assert.deepEqual(
    grouped['2026-05-14'].map((e) => e.id),
    ['early', 'late']
  );
});

test('runTrayGoogleDriveBackup fails cleanly when Google account is disconnected', async () => {
  let called = false;
  const result = await runTrayGoogleDriveBackup({
    getAuthState: () => ({ account: null, status: 'disconnected' }),
    getDriveState: () => ({
      initialized: true,
      isBusy: false,
      isRestoring: false,
      lastBackupFileId: null,
      lastBackupFileName: null,
      lastError: null,
    }),
    initializeDrive: () => {},
    performManualDriveBackup: async () => {
      called = true;
      return true;
    },
  });

  assert.equal(called, false);
  assert.equal(result.ok, false);
  assert.equal(result.tone, 'error');
  assert.match(result.message, /Google 계정이 연결되어 있지 않아/);
});

test('runTrayGoogleDriveBackup succeeds only when upload completes and file ID is verified', async () => {
  let state = {
    initialized: false,
    isBusy: false,
    isRestoring: false,
    lastBackupFileId: null as string | null,
    lastBackupFileName: null as string | null,
    lastError: null as string | null,
  };
  let initCalled = false;

  const result = await runTrayGoogleDriveBackup({
    getAuthState: () => ({
      account: { uid: 'u1', email: 'rabbit@example.com', displayName: 'Rabbit' },
      status: 'connected',
    }),
    getDriveState: () => state,
    initializeDrive: () => {
      initCalled = true;
      state = { ...state, initialized: true };
    },
    performManualDriveBackup: async () => {
      state = {
        ...state,
        lastBackupFileId: 'drive-file-123',
        lastBackupFileName: 'CyberDiary_Backup_2026.json',
        lastError: null,
      };
      return true;
    },
  });

  assert.equal(initCalled, true);
  assert.equal(result.ok, true);
  assert.equal(result.tone, 'success');
  assert.match(result.message, /CyberDiary_Backup_2026\.json/);
});

test('runTrayGoogleDriveBackup prevents duplicate run while busy and never reports false success on failure', async () => {
  const skipped = await runTrayGoogleDriveBackup({
    getAuthState: () => ({
      account: { uid: 'u1', email: 'rabbit@example.com', displayName: 'Rabbit' },
      status: 'connected',
    }),
    getDriveState: () => ({
      initialized: true,
      isBusy: true,
      isRestoring: false,
      lastBackupFileId: null,
      lastBackupFileName: null,
      lastError: null,
    }),
    initializeDrive: () => {},
    performManualDriveBackup: async () => true,
  });
  assert.equal(skipped.ok, false);
  assert.equal(skipped.skipped, true);

  const failed = await runTrayGoogleDriveBackup({
    getAuthState: () => ({
      account: { uid: 'u1', email: 'rabbit@example.com', displayName: 'Rabbit' },
      status: 'connected',
    }),
    getDriveState: () => ({
      initialized: true,
      isBusy: false,
      isRestoring: false,
      lastBackupFileId: null,
      lastBackupFileName: null,
      lastError: '네트워크 연결이 끊어졌어요.',
    }),
    initializeDrive: () => {},
    performManualDriveBackup: async () => false,
  });
  assert.equal(failed.ok, false);
  assert.equal(failed.tone, 'error');
  assert.equal(failed.message, '네트워크 연결이 끊어졌어요.');
});

test('runTrayLocalFolderBackup reports error when no built-in backup path is configured', async () => {
  let flushed = false;
  const result = await runTrayLocalFolderBackup({
    getLocalState: () => ({
      initialized: true,
      supportsAutoSave: true,
      status: 'unconfigured',
      target: null,
      isBusy: false,
      isRestoring: false,
      lastError: null,
    }),
    initializeLocal: async () => {},
    flushConfiguredBackup: async () => {
      flushed = true;
      return true;
    },
  });

  assert.equal(flushed, false);
  assert.equal(result.ok, false);
  assert.equal(result.tone, 'error');
  assert.match(result.message, /지정된 내장 폴더 백업 경로가 없어요/);
});

test('runTrayLocalFolderBackup writes to configured path and verifies saved status', async () => {
  let state = {
    initialized: true,
    supportsAutoSave: true,
    status: 'ready' as const,
    target: {
      configured: true,
      accessible: true,
      fileName: 'cyberrabbit-os-backup.json',
      filePath: 'C:\\Backups\\cyberrabbit-os-backup.json',
    },
    isBusy: false,
    isRestoring: false,
    lastError: null as string | null,
  };

  let flushArg: boolean | undefined;
  const result = await runTrayLocalFolderBackup({
    getLocalState: () => state,
    initializeLocal: async () => {},
    flushConfiguredBackup: async (requireExisting) => {
      flushArg = requireExisting;
      state = { ...state, status: 'saved' as any };
      return true;
    },
  });

  assert.equal(flushArg, true);
  assert.equal(result.ok, true);
  assert.equal(result.tone, 'success');
  assert.match(result.message, /cyberrabbit-os-backup\.json/);
});

test('runTrayLocalFolderBackup blocks duplicate run while saving and handles access-lost cleanly', async () => {
  const skipped = await runTrayLocalFolderBackup({
    getLocalState: () => ({
      initialized: true,
      supportsAutoSave: true,
      status: 'saving',
      target: { configured: true, accessible: true, fileName: 'backup.json' },
      isBusy: false,
      isRestoring: false,
      lastError: null,
    }),
    initializeLocal: async () => {},
    flushConfiguredBackup: async () => true,
  });
  assert.equal(skipped.ok, false);
  assert.equal(skipped.skipped, true);

  const lost = await runTrayLocalFolderBackup({
    getLocalState: () => ({
      initialized: true,
      supportsAutoSave: true,
      status: 'access-lost',
      target: { configured: true, accessible: false, fileName: 'backup.json' },
      isBusy: false,
      isRestoring: false,
      lastError: '지정한 백업 파일에 접근할 수 없어요.',
    }),
    initializeLocal: async () => {},
    flushConfiguredBackup: async () => true,
  });
  assert.equal(lost.ok, false);
  assert.equal(lost.tone, 'error');
  assert.equal(lost.message, '지정한 백업 파일에 접근할 수 없어요.');
});
