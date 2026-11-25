import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_CONVENIENCE_PC,
  DEFAULT_CONVENIENCE_TABLET,
  deleteDiaryEntry,
  formatDateKey,
  getEntriesForDate,
  getMonthScheduleSummary,
  hydrateConvenienceStorage,
  hydrateDiaryStorage,
  normalizeDateKey,
  readConvenienceShortcutsSync,
  readDiaryEntriesSync,
  readSelectedDiaryDate,
  refreshDiaryFromStorage,
  resetDiaryMemoryCacheForTests,
  sanitizeConvenienceShortcuts,
  sanitizeDiaryEntries,
  saveConvenienceShortcuts,
  saveDiaryEntries,
  setSelectedDiaryDate,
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

test('diary hydration merges preloaded appState with localStorage across platforms', async () => {
  await withMockBrowserEnv(async ({ storage, events }) => {
    assert.equal(detectAppPlatform(), 'android');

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

    const hydrated = await hydrateDiaryStorage([
      {
        id: 'entry-2',
        date: '2026-11-18',
        time: '10:00',
        title: '일정 기록',
        content: '메모',
        category: 'schedule',
        updatedAt: '2026-11-17T09:00:00.000Z',
      },
    ]);

    assert.equal(hydrated.length, 2);
    assert.equal(readDiaryEntriesSync().length, 2);

    await saveDiaryEntries([]);
    assert.equal(readDiaryEntriesSync().length, 0);
    assert.ok(events.some((e) => e.type === 'omnis-diary-updated'));
  }, { Capacitor: { isNativePlatform: () => true, getPlatform: () => 'android' } });
});

test('convenience shortcuts sanitizers persist safely', async () => {
  await withMockBrowserEnv(async () => {
    const pcSanitized = sanitizeConvenienceShortcuts(
      [{ name: '내 다이어리', target: 'diary' }],
      DEFAULT_CONVENIENCE_PC
    );
    assert.equal(pcSanitized[0].target, 'diary');
    assert.equal(pcSanitized.length, DEFAULT_CONVENIENCE_PC.length);

    await saveConvenienceShortcuts('tablet', [
      { name: '유튜브', target: 'https://play.google.com/store/apps/details?id=com.google.android.youtube' },
      ...DEFAULT_CONVENIENCE_TABLET.slice(1),
    ]);
    assert.equal(readConvenienceShortcutsSync('tablet')[0].name, '유튜브');
  });
});

test('upsertDiaryEntry, toggleDiaryEntryComplete, deleteDiaryEntry, and selected-date helpers work cleanly', async () => {
  await withMockBrowserEnv(async ({ events }) => {
    assert.equal(setSelectedDiaryDate('2026-6-4'), '2026-06-04');
    assert.equal(readSelectedDiaryDate(), '2026-06-04');
    assert.ok(events.some((e) => e.type === 'omnis-diary-date-selected'));

    const created = await upsertDiaryEntry({
      id: 'entry-1',
      date: '2026-06-04',
      time: '11:30',
      title: '초안 작성',
      content: '내용',
      category: 'schedule',
    });
    assert.equal(created.length, 1);
    assert.equal(created[0].completed, false);

    const toggled = await toggleDiaryEntryComplete('entry-1');
    assert.equal(toggled[0].completed, true);

    const updated = await upsertDiaryEntry({
      id: 'entry-1',
      title: '수정된 제목',
    });
    assert.equal(updated.length, 1);
    assert.equal(updated[0].title, '수정된 제목');
    assert.equal(updated[0].completed, true);

    const afterDelete = await deleteDiaryEntry('entry-1');
    assert.equal(afterDelete.length, 0);
  });
});

test('tablet shortcuts persist across OS updates via native SharedPreferences and never get overwritten by empty defaults', async () => {
  await withMockBrowserEnv(async ({ storage }) => {
    let nativeStoredPayload = '';
    const mockNativePlugin = {
      launchApp: async () => ({ completed: true }),
      canLaunchApp: async () => ({ value: true }),
      saveShortcuts: async ({ payload }: { payload: string }) => {
        nativeStoredPayload = payload;
        return { saved: true };
      },
      loadShortcuts: async () => ({ payload: nativeStoredPayload }),
    };

    // 1. User configures DroidDeck & Cyber Diary on tablet shortcuts
    await saveConvenienceShortcuts(
      'tablet',
      [
        { name: '드로이드덱', target: 'com.droiddeck.launcher' },
        { name: '사이버 다이어리', target: 'com.cyberrabbit.diary' },
      ],
      { nativePlugin: mockNativePlugin }
    );
    assert.ok(nativeStoredPayload.includes('com.droiddeck.launcher'));

    // 2. Simulate an OS / WebView update wiping localStorage and returning empty default appState
    storage.clear();
    resetDiaryMemoryCacheForTests();
    assert.equal(readConvenienceShortcutsSync('tablet')[0].target, '');

    // 3. Hydration recovers configured shortcuts from native SharedPreferences and re-mirrors localStorage
    const hydrated = await hydrateConvenienceStorage(
      { convenienceTablet: DEFAULT_CONVENIENCE_TABLET },
      { nativePlugin: mockNativePlugin }
    );
    assert.equal(hydrated.tablet[0].name, '드로이드덱');
    assert.equal(hydrated.tablet[0].target, 'com.droiddeck.launcher');
    assert.equal(hydrated.tablet[1].name, '사이버 다이어리');
    assert.equal(hydrated.tablet[1].target, 'com.cyberrabbit.diary');
    assert.equal(readConvenienceShortcutsSync('tablet')[0].target, 'com.droiddeck.launcher');
  });
});

test('refreshDiaryFromStorage reads latest diary schedule data without overwriting external records', async () => {
  await withMockBrowserEnv(async ({ storage, events }) => {
    await upsertDiaryEntry({
      id: 'initial-1',
      date: '2026-11-24',
      time: '09:00',
      title: '기존 일정',
      content: '초기 캐시',
      category: 'schedule',
    });
    assert.equal(readDiaryEntriesSync().length, 1);

    // Simulate external diary update persisted directly into localStorage while memory cache holds old entries
    const externalEntries = [
      {
        id: 'initial-1',
        date: '2026-11-24',
        time: '09:00',
        title: '기존 일정',
        content: '초기 캐시',
        category: 'schedule',
        completed: false,
        updatedAt: '2026-11-24T01:00:00.000Z',
      },
      {
        id: 'diary-latest-2',
        date: '2026-11-25',
        time: '15:30',
        title: '다이어리 최신 일정',
        content: '편의성 달력 갱신 확인',
        category: 'schedule',
        completed: false,
        updatedAt: '2026-11-24T05:00:00.000Z',
      },
    ];
    storage.set('omnis_diary_entries_v1', JSON.stringify(externalEntries));
    events.length = 0;

    const refreshed = await refreshDiaryFromStorage();
    assert.equal(refreshed.length, 2);
    assert.ok(refreshed.some((entry) => entry.id === 'diary-latest-2' && entry.title === '다이어리 최신 일정'));
    assert.equal(readDiaryEntriesSync().length, 2);
    assert.ok(events.some((e) => e.type === 'omnis-diary-updated'));
  });
});

test('hydrateDiaryStorage defensively handles missing entries field and legacy JSON formats while preserving array storage format', async () => {
  await withMockBrowserEnv(async ({ storage }) => {
    // 1. Object missing required `entries` field or invalid non-array `entries` initializes safely to []
    storage.set('omnis_diary_entries_v1', JSON.stringify({ version: 1 }));
    const emptyHydrated = await hydrateDiaryStorage({ version: 1, entries: undefined });
    assert.deepEqual(emptyHydrated, []);
    assert.deepEqual(JSON.parse(storage.get('omnis_diary_entries_v1') || 'null'), []);

    resetDiaryMemoryCacheForTests();
    storage.set('omnis_diary_entries_v1', JSON.stringify({ entries: 'invalid-string' }));
    const invalidEntriesHydrated = await hydrateDiaryStorage({ entries: 42 });
    assert.deepEqual(invalidEntriesHydrated, []);
    assert.deepEqual(JSON.parse(storage.get('omnis_diary_entries_v1') || 'null'), []);

    // 2. JSON primitives / null / malformed JSON strings do not throw and initialize safely to []
    for (const badRaw of ['123', 'true', 'null', '"hello"', '{broken-json']) {
      resetDiaryMemoryCacheForTests();
      storage.set('omnis_diary_entries_v1', badRaw);
      const safeHydrated = await hydrateDiaryStorage(badRaw);
      assert.deepEqual(safeHydrated, []);
      assert.deepEqual(JSON.parse(storage.get('omnis_diary_entries_v1') || 'null'), []);
    }

    // 3. Legacy `{ entries: [...] }` wrapper and date-keyed legacy map hydrate and merge while saving as standard array
    resetDiaryMemoryCacheForTests();
    storage.set(
      'omnis_diary_entries_v1',
      JSON.stringify({
        '2026-11-20': [{ title: '과거 날짜별 기록', content: '레거시 맵' }],
      })
    );
    const legacyHydrated = await hydrateDiaryStorage({
      entries: [
        {
          id: 'legacy-wrapper-1',
          date: '2026-11-21',
          title: '과거 entries 래퍼 일정',
          content: '래퍼 형식',
          category: 'schedule',
        },
      ],
    });
    assert.equal(legacyHydrated.length, 2);
    assert.ok(legacyHydrated.some((e) => e.title === '과거 날짜별 기록' && e.date === '2026-11-20'));
    assert.ok(legacyHydrated.some((e) => e.id === 'legacy-wrapper-1' && e.title === '과거 entries 래퍼 일정'));

    // Saved JSON format remains standard DiaryEntry[] array
    const persisted = JSON.parse(storage.get('omnis_diary_entries_v1') || 'null');
    assert.equal(Array.isArray(persisted), true);
    assert.equal(persisted.length, 2);
  });
});



