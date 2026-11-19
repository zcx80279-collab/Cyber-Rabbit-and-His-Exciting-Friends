import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_CONVENIENCE_PC,
  DEFAULT_CONVENIENCE_TABLET,
  buildCalendarHudState,
  formatDateKey,
  formatDiarySyncTime,
  getEntriesForDate,
  getMonthScheduleSummary,
  hydrateDiaryStorage,
  normalizeDateKey,
  parseDiaryCalendarSyncJson,
  readConvenienceDriveSync,
  readConvenienceShortcutsSync,
  readDiaryCalendarSyncMetaSync,
  readDiaryEntriesSync,
  resetDiaryMemoryCacheForTests,
  sanitizeConvenienceDrive,
  sanitizeConvenienceShortcuts,
  sanitizeDiaryEntries,
  saveConvenienceDrive,
  saveConvenienceShortcuts,
  saveDiaryEntries,
  syncDiaryCalendarFromDrive,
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

test('diary calendar sync json parsing and hydration merge preloaded appState with localStorage across platforms', async () => {
  await withMockBrowserEnv(async ({ storage, events }) => {
    assert.equal(detectAppPlatform(), 'android');

    const parsed = parseDiaryCalendarSyncJson([
      {
        date: '2026-11-18',
        title: '외부 동기화 일정',
        summary: '요약 내용',
        category: 'schedule',
      },
    ]);
    assert.equal(parsed.length, 1);
    assert.equal(parsed[0].title, '외부 동기화 일정');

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

    const hydrated = await hydrateDiaryStorage(
      [
        {
          id: 'backup-2',
          date: '2026-11-18',
          time: '10:00',
          title: '백업 일정',
          content: '동기화됨',
          category: 'schedule',
          updatedAt: '2026-11-17T09:00:00.000Z',
        },
      ],
      {
        source: 'google-drive',
        autoSyncDrive: true,
        fileName: 'diary_calendar_sync.json',
        syncedAt: '2026-11-18T05:30:00.000Z',
        itemCount: 2,
        lastError: null,
      }
    );

    assert.equal(hydrated.length, 2);
    assert.equal(readDiaryEntriesSync().length, 2);
    assert.equal(readDiaryCalendarSyncMetaSync().syncedAt, '2026-11-18T05:30:00.000Z');
    assert.equal(readDiaryCalendarSyncMetaSync().source, 'google-drive');

    await saveDiaryEntries([]);
    assert.equal(readDiaryEntriesSync().length, 0);
    assert.ok(events.some((e) => e.type === 'omnis-diary-updated'));
  }, { Capacitor: { isNativePlatform: () => true, getPlatform: () => 'android' } });
});

test('formatDiarySyncTime formats same-day, prior-day, and invalid timestamps', () => {
  const now = new Date(2026, 10, 19, 14, 30, 0);
  const sameDay = new Date(2026, 10, 19, 9, 5, 0).toISOString();
  const prevDay = new Date(2026, 10, 18, 21, 45, 0).toISOString();

  assert.equal(formatDiarySyncTime(sameDay, now), '오늘 09:05');
  assert.equal(formatDiarySyncTime(prevDay, now), '11.18 21:45');
  assert.equal(formatDiarySyncTime(null, now), '');
  assert.equal(formatDiarySyncTime('not-a-date', now), '');
});

test('buildCalendarHudState reflects syncing, manual refresh success, failure preservation, and idle states', () => {
  const now = new Date(2026, 10, 19, 14, 30, 0);
  const syncedAt = new Date(2026, 10, 19, 14, 15, 0).toISOString();
  const baseMeta = {
    source: 'google-drive' as const,
    autoSyncDrive: true,
    fileName: 'diary_calendar_sync.json',
    syncedAt,
    itemCount: 4,
    lastError: null,
  };

  const syncing = buildCalendarHudState({ syncing: true, meta: baseMeta, entryCount: 4, now });
  assert.equal(syncing.tone, 'syncing');
  assert.equal(syncing.statusLabel, '동기화 중…');
  assert.equal(syncing.lastSyncedLabel, '동기화 오늘 14:15');
  assert.equal(syncing.detailLabel, '읽기 전용 · 4건');

  const refreshed = buildCalendarHudState({
    syncing: false,
    meta: baseMeta,
    entryCount: 4,
    lastAction: 'manual-success',
    now,
  });
  assert.equal(refreshed.tone, 'ok');
  assert.equal(refreshed.statusLabel, '최신 동기화');
  assert.equal(refreshed.lastSyncedLabel, '동기화 오늘 14:15');

  const failedWithCache = buildCalendarHudState({
    syncing: false,
    meta: baseMeta,
    entryCount: 4,
    errorMessage: '네트워크 오류',
    lastAction: 'manual-error',
    now,
  });
  assert.equal(failedWithCache.tone, 'error');
  assert.equal(failedWithCache.statusLabel, '오류 · 기존 유지');
  assert.equal(failedWithCache.lastSyncedLabel, '동기화 오늘 14:15');

  const idleEmpty = buildCalendarHudState({
    syncing: false,
    meta: { ...baseMeta, source: 'none', syncedAt: null, itemCount: 0 },
    entryCount: 0,
    now,
  });
  assert.equal(idleEmpty.tone, 'idle');
  assert.equal(idleEmpty.statusLabel, '미연동');
  assert.equal(idleEmpty.lastSyncedLabel, '동기화 기록 없음');
});

test('syncDiaryCalendarFromDrive updates entries on success and preserves existing data & syncedAt on failure', async () => {
  const prevFetch = globalThis.fetch;
  try {
    await withMockBrowserEnv(async () => {
      let mode: 'success' | 'http-error' | 'not-found' | 'invalid-json' = 'success';

      globalThis.fetch = (async (input: RequestInfo | URL) => {
        const url = String(input);
        if (url.includes('/drive/v3/files?')) {
          if (mode === 'http-error') {
            return new Response('Internal Server Error', { status: 500 });
          }
          if (mode === 'not-found') {
            return new Response(JSON.stringify({ files: [] }), {
              status: 200,
              headers: { 'Content-Type': 'application/json' },
            });
          }
          return new Response(
            JSON.stringify({
              files: [{ id: 'drive-cal-1', name: 'diary_calendar_sync.json' }],
            }),
            { status: 200, headers: { 'Content-Type': 'application/json' } }
          );
        }
        if (url.includes('/drive/v3/files/drive-cal-1?alt=media')) {
          if (mode === 'invalid-json') {
            return new Response('{broken-json', { status: 200 });
          }
          return new Response(
            JSON.stringify({
              entries: [
                {
                  id: 'cal-1',
                  date: '2026-11-19',
                  time: '15:00',
                  title: '드라이브 달력 일정',
                  summary: '자동 불러오기 검증',
                  category: 'schedule',
                },
              ],
            }),
            { status: 200, headers: { 'Content-Type': 'application/json' } }
          );
        }
        throw new Error(`Unexpected fetch URL: ${url}`);
      }) as typeof fetch;

      // 1. Successful sync populates entries and syncedAt
      const first = await syncDiaryCalendarFromDrive('valid-token');
      assert.equal(first.ok, true);
      assert.equal(first.count, 1);
      assert.equal(readDiaryEntriesSync().length, 1);
      assert.equal(readDiaryEntriesSync()[0].title, '드라이브 달력 일정');
      const goodSyncedAt = first.meta.syncedAt;
      assert.ok(goodSyncedAt, 'syncedAt should be recorded on success');
      assert.equal(first.meta.lastError, null);

      // 2. Subsequent HTTP error preserves existing entries and previous syncedAt
      mode = 'http-error';
      const failedHttp = await syncDiaryCalendarFromDrive('valid-token');
      assert.equal(failedHttp.ok, false);
      assert.equal(readDiaryEntriesSync().length, 1);
      assert.equal(readDiaryEntriesSync()[0].title, '드라이브 달력 일정');
      assert.equal(readDiaryCalendarSyncMetaSync().syncedAt, goodSyncedAt);
      assert.ok(readDiaryCalendarSyncMetaSync().lastError);

      // 3. Missing file on Drive preserves existing entries and previous syncedAt
      mode = 'not-found';
      const failedMissing = await syncDiaryCalendarFromDrive('valid-token');
      assert.equal(failedMissing.ok, false);
      assert.equal(failedMissing.found, false);
      assert.equal(readDiaryEntriesSync().length, 1);
      assert.equal(readDiaryCalendarSyncMetaSync().syncedAt, goodSyncedAt);

      // 4. Invalid JSON payload preserves existing entries and previous syncedAt
      mode = 'invalid-json';
      const failedJson = await syncDiaryCalendarFromDrive('valid-token');
      assert.equal(failedJson.ok, false);
      assert.equal(readDiaryEntriesSync().length, 1);
      assert.equal(readDiaryCalendarSyncMetaSync().syncedAt, goodSyncedAt);
    });
  } finally {
    globalThis.fetch = prevFetch;
  }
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
