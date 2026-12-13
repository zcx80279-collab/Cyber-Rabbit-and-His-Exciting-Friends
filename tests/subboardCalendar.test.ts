import assert from 'node:assert/strict';
import test from 'node:test';
import {
  buildCalendarMonthGrid,
  mergeSubboardCalendarEntries,
  parseManualCalendarImportJson,
} from '../src/utils/subboardCalendar';
import { CALENDAR_SYNC_V2_FORMAT } from '../src/utils/calendarBidirectionalSync';
import type { DiaryEntry } from '../src/utils/diaryStorage';
import type { OsDiaryRecord } from '../src/utils/osDiaryStorage';

test('buildCalendarMonthGrid builds 35 or 42 cells aligned to weekdays', () => {
  // 2026-12 starts on Tuesday (dayOfWeek = 2), 31 days -> 2 + 31 = 33 <= 35 -> 35 cells
  const dec2026 = buildCalendarMonthGrid(2026, 12);
  assert.equal(dec2026.length, 35);
  assert.equal(dec2026[0]?.dateKey, '2026-11-29');
  assert.equal(dec2026[0]?.inCurrentMonth, false);
  assert.equal(dec2026[2]?.dateKey, '2026-12-01');
  assert.equal(dec2026[2]?.inCurrentMonth, true);
  assert.equal(dec2026[32]?.dateKey, '2026-12-31');
  assert.equal(dec2026[32]?.inCurrentMonth, true);

  // 2026-08 starts on Saturday (dayOfWeek = 6), 31 days -> 6 + 31 = 37 > 35 -> 42 cells
  const aug2026 = buildCalendarMonthGrid(2026, 8);
  assert.equal(aug2026.length, 42);
  assert.equal(aug2026[6]?.dateKey, '2026-08-01');
  assert.equal(aug2026[6]?.dayOfWeek, 6);
});

test('mergeSubboardCalendarEntries merges diary, OS schedule records, and manual entries without duplicates', () => {
  const diaryEntries: DiaryEntry[] = [
    {
      id: 'sched-1',
      date: '2026-12-13',
      time: '09:00',
      title: '다이어리 일정',
      content: '',
      category: 'schedule',
      createdAt: '2026-12-01T00:00:00.000Z',
      updatedAt: '2026-12-10T00:00:00.000Z',
    },
  ];
  const osDiaryRecords: OsDiaryRecord[] = [
    {
      id: 'sched-1',
      kind: 'schedule',
      date: '2026-12-13',
      time: '09:00',
      title: 'OS 구버전 일정',
      localDate: '2026-12-13',
      createdAt: '2026-12-01T00:00:00.000Z',
      updatedAt: '2026-12-05T00:00:00.000Z',
    },
    {
      id: 'note-1',
      kind: 'diary',
      text: '일반 일기',
      mood: 'calm',
      localDate: '2026-12-13',
      createdAt: '2026-12-01T00:00:00.000Z',
      updatedAt: '2026-12-10T00:00:00.000Z',
    },
    {
      id: 'os-sched-2',
      kind: 'schedule',
      date: '2026-12-14',
      time: '15:00',
      title: 'OS 일정 2',
      localDate: '2026-12-14',
      createdAt: '2026-12-01T00:00:00.000Z',
      updatedAt: '2026-12-10T00:00:00.000Z',
    },
  ];
  const manualEntries: DiaryEntry[] = [
    {
      id: 'manual-1',
      date: '2026-12-15',
      time: '18:00',
      title: '수동 일정',
      content: '',
      category: 'schedule',
      createdAt: '2026-12-01T00:00:00.000Z',
      updatedAt: '2026-12-11T00:00:00.000Z',
    },
  ];

  const merged = mergeSubboardCalendarEntries({
    diaryEntries,
    osDiaryRecords,
    manualEntries,
  });

  assert.equal(merged.length, 3);
  assert.equal(merged.find((e) => e.id === 'sched-1')?.title, '다이어리 일정');
  assert.ok(merged.some((e) => e.id === 'os-sched-2'));
  assert.ok(merged.some((e) => e.id === 'manual-1'));
  assert.equal(merged.some((e) => e.id === 'note-1'), false);
});

test('parseManualCalendarImportJson supports CalendarSync v2, DiaryEntry[], and OS backup JSON', () => {
  const syncDocJson = JSON.stringify({
    format: CALENDAR_SYNC_V2_FORMAT,
    version: 2,
    accountEmail: 'user@example.com',
    pairKey: 'os_123456__diary_654321',
    osUniqueCode: '123456',
    diaryUniqueCode: '654321',
    revision: 1,
    updatedAt: '2026-12-13T00:00:00.000Z',
    lastWriterProgramId: 'cyber_diary',
    lastWriterDeviceId: 'dev-1',
    checksum: 'chk-1',
    entries: {
      'sync-1': {
        id: 'sync-1',
        date: '2026-12-20',
        time: '14:00',
        title: '동기화 파일 일정',
        content: '메모',
        category: 'schedule',
        createdAt: '2026-12-13T00:00:00.000Z',
        updatedAt: '2026-12-13T00:00:00.000Z',
        updatedByProgram: 'cyber_diary',
      },
    },
    tombstones: {},
  });
  const res1 = parseManualCalendarImportJson(syncDocJson);
  assert.equal(res1.ok, true);
  assert.equal(res1.count, 1);
  assert.equal(res1.entries[0]?.title, '동기화 파일 일정');

  const backupJson = JSON.stringify({
    data: {
      localStorage: {
        omnis_diary_entries_v1: JSON.stringify([
          {
            id: 'bak-1',
            date: '2026-12-25',
            title: '백업 일정',
            content: '',
            category: 'schedule',
            createdAt: '2026-12-13T00:00:00.000Z',
            updatedAt: '2026-12-13T00:00:00.000Z',
          },
        ]),
      },
    },
  });
  const res2 = parseManualCalendarImportJson(backupJson);
  assert.equal(res2.ok, true);
  assert.equal(res2.count, 1);
  assert.equal(res2.entries[0]?.title, '백업 일정');

  const badRes = parseManualCalendarImportJson('{bad json');
  assert.equal(badRes.ok, false);
  assert.equal(badRes.count, 0);
});
