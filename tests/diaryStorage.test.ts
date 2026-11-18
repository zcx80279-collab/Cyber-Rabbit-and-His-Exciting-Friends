import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_CONVENIENCE_PC,
  DEFAULT_CONVENIENCE_TABLET,
  deleteDiaryEntry,
  formatDateKey,
  getEntriesForDate,
  getMonthScheduleSummary,
  hydrateDiaryStorage,
  normalizeDateKey,
  readConvenienceDriveSync,
  readConvenienceShortcutsSync,
  readDiaryEntriesSync,
  resetDiaryMemoryCacheForTests,
  sanitizeConvenienceDrive,
  sanitizeConvenienceShortcuts,
  sanitizeDiaryEntries,
  saveConvenienceDrive,
  saveConvenienceShortcuts,
  saveDiaryEntries,
  toggleDiaryEntryComplete,
  upsertDiaryEntry,
} from '../src/utils/diaryStorage';
import { detectAppPlatform } from '../src/utils/crossPlatformStorage';

function withMockBrowserEnv(
  fn: (ctx: { storage: Map<string, string>; events: Array<{ type: string; detail: unknown }> }) => Promise<void> | void,
  extraWindow?: Record<string, unknown>
) {
  const storage = new Map<string, string>();
  const events: Array<{ type: string; detail: unknown }> = [];
  const prevWindow = Object.getOwnPropertyDescriptor(globalThis, 'window');
  const prevStorage = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
  const prevIndexedDb = Object.getOwnPropertyDescriptor(globalThis, 'indexedDB');

  const store = {
    get length() {
      return storage.size;
    },
    key: (i: number) => Array.from(storage.keys())[i] ?? null,
    getItem: (key: string) => storage.get(key) ?? null,
    setItem: (key: string, value: string) => {
      storage.set(key, String(value));
    },
    removeItem: (key: string) => {
      storage.delete(key);
    },
  };

  Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: store });
  Object.defineProperty(globalThis, 'window', {
    configurable: true,
    value: {
      dispatchEvent: (event: any) => {
        events.push({ type: event?.type || '', detail: event?.detail });
        return true;
      },
      ...(extraWindow || {}),
    },
  });
  Object.defineProperty(globalThis, 'indexedDB', { configurable: true, value: undefined });
  resetDiaryMemoryCacheForTests();

  const cleanup = () => {
    resetDiaryMemoryCacheForTests();
    if (prevWindow) Object.defineProperty(globalThis, 'window', prevWindow);
    else delete (globalThis as any).window;
    if (prevStorage) Object.defineProperty(globalThis, 'localStorage', prevStorage);
    else delete (globalThis as any).localStorage;
    if (prevIndexedDb) Object.defineProperty(globalThis, 'indexedDB', prevIndexedDb);
    else delete (globalThis as any).indexedDB;
  };

  return Promise.resolve()
    .then(() => fn({ storage, events }))
    .finally(cleanup);
}

test('formatDateKey and normalizeDateKey enforce zero-padded YYYY-MM-DD', () => {
  assert.equal(formatDateKey(2026, 3, 7), '2026-03-07');
  assert.equal(normalizeDateKey('2026-3-7'), '2026-03-07');
  assert.equal(normalizeDateKey('2026.11.09'), '2026-11-09');
  assert.equal(normalizeDateKey(new Date(2026, 0, 5)), '2026-01-05');
});

test('sanitizeDiaryEntries filters invalid rows and getEntriesForDate sorts pending timed items first', () => {
  const entries = sanitizeDiaryEntries([
    null,
    { id: 'empty', date: '2026-05-10', title: '', content: '' },
    {
      id: 'done-early',
      date: '2026-5-10',
      time: '08:00',
      title: '완료된 아침 일정',
      content: '메모',
      category: 'schedule',
      completed: true,
      updatedAt: '2026-05-10T01:00:00.000Z',
    },
    {
      id: 'pending-later',
      date: '2026-05-10',
      time: '14:30',
      title: '오후 회의',
      content: '자료 준비',
      category: 'schedule',
      completed: false,
      updatedAt: '2026-05-10T02:00:00.000Z',
    },
    {
      id: 'pending-sooner',
      date: '2026-05-10',
      time: '09:15',
      title: '오전 스케치',
      content: '러프 작업',
      category: 'diary',
      completed: false,
      updatedAt: '2026-05-10T03:00:00.000Z',
    },
  ]);

  assert.equal(entries.length, 3);
  const forDay = getEntriesForDate(entries, '2026-05-10');
  assert.deepEqual(
    forDay.map((e) => e.id),
    ['pending-sooner', 'pending-later', 'done-early']
  );

  const summary = getMonthScheduleSummary(entries, 2026, 5);
  assert.equal(summary['2026-05-10'].total, 3);
  assert.equal(summary['2026-05-10'].schedules, 2);
  assert.equal(summary['2026-05-10'].diaries, 1);
  assert.equal(summary['2026-05-10'].completed, 1);
  assert.equal(summary['2026-05-10'].hasSchedule, true);
  assert.equal(summary['2026-05-10'].hasDiary, true);
  assert.deepEqual(summary['2026-05-10'].previewTitles, [
    '09:15 오전 스케치',
    '14:30 오후 회의',
    '08:00 완료된 아침 일정',
  ]);
});

test('diary CRUD and hydration merge preloaded appState with localStorage across platforms', async () => {
  await withMockBrowserEnv(async ({ storage, events }) => {
    assert.equal(detectAppPlatform(), 'android');

    // Existing localStorage entry created while offline
    storage.set(
      'omnis_diary_entries_v1',
      JSON.stringify([
        {
          id: 'local-1',
          date: '2026-11-17',
          title: '오프라인 메모',
          content: '태블릿에서 작성',
          category: 'diary',
          updatedAt: '2026-11-17T08:00:00.000Z',
        },
      ])
    );

    // Preloaded IDB/backup entry with newer update for same or extra ID
    const hydrated = await hydrateDiaryStorage([
      {
        id: 'backup-2',
        date: '2026-11-18',
        time: '10:00',
        title: '백업 일정',
        content: '동기화됨',
        category: 'schedule',
        updatedAt: '2026-11-17T09:00:00.000Z',
      },
    ]);

    assert.equal(hydrated.length, 2);
    assert.equal(readDiaryEntriesSync().length, 2);

    await upsertDiaryEntry({
      date: '2026-11-17',
      time: '19:30',
      title: '다이어리 직통 테스트',
      content: '정상 저장 확인',
      category: 'schedule',
    });
    const afterAdd = readDiaryEntriesSync();
    assert.equal(afterAdd.length, 3);
    const added = afterAdd.find((e) => e.title === '다이어리 직통 테스트');
    assert.ok(added);

    await toggleDiaryEntryComplete(added!.id);
    assert.equal(readDiaryEntriesSync().find((e) => e.id === added!.id)?.completed, true);

    await deleteDiaryEntry(added!.id);
    assert.equal(readDiaryEntriesSync().length, 2);

    await saveDiaryEntries([]);
    assert.equal(readDiaryEntriesSync().length, 0);
    assert.ok(events.some((e) => e.type === 'omnis-diary-updated'));
  }, { Capacitor: { isNativePlatform: () => true, getPlatform: () => 'android' } });
});

test('convenience shortcuts and Drive URL sanitizers persist safely', async () => {
  await withMockBrowserEnv(async () => {
    const pcSanitized = sanitizeConvenienceShortcuts(
      [{ name: '내 다이어리', target: 'diary' }],
      DEFAULT_CONVENIENCE_PC
    );
    assert.equal(pcSanitized[0].target, 'diary');
    assert.equal(pcSanitized.length, DEFAULT_CONVENIENCE_PC.length);

    assert.equal(sanitizeConvenienceDrive({ name: 'bad', url: 'http://evil.example' }), null);
    assert.deepEqual(
      sanitizeConvenienceDrive({ name: '작업 폴더', url: 'https://drive.google.com/drive/folders/abc' }),
      { name: '작업 폴더', url: 'https://drive.google.com/drive/folders/abc' }
    );

    await saveConvenienceShortcuts('tablet', [
      { name: '유튜브', target: 'https://play.google.com/store/apps/details?id=com.google.android.youtube' },
      ...DEFAULT_CONVENIENCE_TABLET.slice(1),
    ]);
    assert.equal(readConvenienceShortcutsSync('tablet')[0].name, '유튜브');

    await saveConvenienceDrive({
      name: '클라우드 백업',
      url: 'https://drive.google.com/drive/folders/123',
    });
    assert.equal(readConvenienceDriveSync()?.name, '클라우드 백업');
  });
});
