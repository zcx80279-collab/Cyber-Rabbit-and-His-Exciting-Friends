import { readFile } from 'node:fs/promises';

// 사이버 다이어리가 Google Drive에 내보내는 달력 파일 (읽기 전용)
export const DIARY_CALENDAR_FILE =
  process.env.DIARY_CALENDAR_FILE ||
  'G:\\내 드라이브\\사이버토끼OS 백업\\다이어리 본체\\diary_calendar_sync.json';

export interface DiaryCalendarItem {
  id: string;
  date: string;
  title: string;
  content: string;
  completed: boolean;
}

/** 일정·완료 항목만 가져온다. 일기·메모는 제외한다. */
export function parseDiaryCalendar(text: string): DiaryCalendarItem[] {
  const data = JSON.parse(text.replace(/^\uFEFF/, ''));
  if (!Array.isArray(data?.items)) throw new Error('items 목록이 없습니다.');
  return data.items.flatMap((raw: any, index: number) => {
    const { date, title, tag, summary } = raw || {};
    if (tag !== '일정' && tag !== '완료') return [];
    if (typeof date !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(date) || typeof title !== 'string') {
      return [];
    }
    return [
      {
        id: `diary-file-${index}`,
        date,
        title,
        content: typeof summary === 'string' ? summary : '',
        completed: tag === '완료',
      },
    ];
  });
}

export async function readDiaryCalendar(filePath = DIARY_CALENDAR_FILE) {
  return parseDiaryCalendar(await readFile(filePath, 'utf8'));
}
