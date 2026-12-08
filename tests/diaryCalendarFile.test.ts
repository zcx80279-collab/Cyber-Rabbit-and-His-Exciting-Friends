import test from 'node:test';
import assert from 'node:assert/strict';
import { parseDiaryCalendar } from '../server/notion/diaryCalendarFile.ts';

test('다이어리 달력 파일: 일정·완료만 읽고 일기는 제외한다', () => {
  const items = parseDiaryCalendar(
    JSON.stringify({
      items: [
        { date: '2026-12-06', title: '시험', tag: '완료', summary: '종일' },
        { date: '2027-02-27', title: '필터 교환', tag: '일정' },
        { date: '2026-12-06', title: '일기글', tag: '일기' },
      ],
    })
  );
  assert.deepEqual(
    items.map((i) => [i.title, i.completed]),
    [['시험', true], ['필터 교환', false]]
  );
});
