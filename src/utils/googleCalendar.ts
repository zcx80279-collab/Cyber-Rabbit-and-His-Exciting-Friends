/** 구글 캘린더(기본 캘린더) 읽기 전용 연동. */
export const GOOGLE_CALENDAR_SCOPE = 'https://www.googleapis.com/auth/calendar.readonly';

const EVENTS_URL = 'https://www.googleapis.com/calendar/v3/calendars/primary/events';

export interface CalendarEvent {
  id: string;
  dateKey: string;
  time: string;
  title: string;
}

export interface CalendarCell {
  dateKey: string;
  day: number;
  dayOfWeek: number;
  inCurrentMonth: boolean;
}

interface GoogleEventTime {
  date?: string;
  dateTime?: string;
}

interface GoogleEvent {
  id?: string;
  status?: string;
  summary?: string;
  start?: GoogleEventTime;
  end?: GoogleEventTime;
}

export class CalendarAuthError extends Error {}

const pad = (value: number) => String(value).padStart(2, '0');

export function toDateKey(date: Date): string {
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

/** 일요일부터 시작하는 6주(42칸) 달력. month는 1~12. */
export function buildCalendarMonthGrid(year: number, month: number): CalendarCell[] {
  const first = new Date(year, month - 1, 1);
  return Array.from({ length: 42 }, (_, index) => {
    const date = new Date(year, month - 1, 1 - first.getDay() + index);
    return {
      dateKey: toDateKey(date),
      day: date.getDate(),
      dayOfWeek: date.getDay(),
      inCurrentMonth: date.getMonth() === first.getMonth(),
    };
  });
}

/** 여러 날에 걸친 일정은 날짜마다 하나씩 펼친다. 종일 일정의 end.date는 마지막 날의 다음 날이다. */
export function expandGoogleEvent(event: GoogleEvent): CalendarEvent[] {
  if (event.status === 'cancelled') return [];
  const startRaw = event.start?.dateTime || event.start?.date;
  if (!startRaw) return [];
  const allDay = !event.start?.dateTime;
  const parse = (raw: string) => (allDay ? new Date(`${raw}T00:00:00`) : new Date(raw));
  const start = parse(startRaw);
  if (Number.isNaN(start.getTime())) return [];
  const endRaw = event.end?.dateTime || event.end?.date;
  // 끝 시각은 포함하지 않는다.
  const last = endRaw ? new Date(Math.max(start.getTime(), parse(endRaw).getTime() - 1)) : start;
  const title = event.summary?.trim() || '(제목 없음)';
  const firstKey = toDateKey(start);
  const lastKey = toDateKey(last);
  const result: CalendarEvent[] = [];
  const cursor = new Date(start.getFullYear(), start.getMonth(), start.getDate());
  for (let guard = 0; guard < 366 && toDateKey(cursor) <= lastKey; guard += 1) {
    const dateKey = toDateKey(cursor);
    result.push({
      id: `${event.id || title}-${dateKey}`,
      dateKey,
      time: !allDay && dateKey === firstKey ? `${pad(start.getHours())}:${pad(start.getMinutes())}` : '',
      title,
    });
    cursor.setDate(cursor.getDate() + 1);
  }
  return result;
}

/** 달력에 보이는 42칸 범위의 일정을 날짜별로 묶어 돌려준다. */
export async function fetchCalendarMonth(
  token: string,
  year: number,
  month: number,
  fetchImpl: typeof fetch = fetch,
): Promise<Record<string, CalendarEvent[]>> {
  const grid = buildCalendarMonthGrid(year, month);
  const timeMin = new Date(`${grid[0].dateKey}T00:00:00`);
  const timeMax = new Date(`${grid[grid.length - 1].dateKey}T23:59:59`);
  const byDate: Record<string, CalendarEvent[]> = {};
  let pageToken = '';

  do {
    const params = new URLSearchParams({
      singleEvents: 'true',
      orderBy: 'startTime',
      maxResults: '2500',
      timeMin: timeMin.toISOString(),
      timeMax: timeMax.toISOString(),
    });
    if (pageToken) params.set('pageToken', pageToken);
    const response = await fetchImpl(`${EVENTS_URL}?${params}`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    if (response.status === 401 || response.status === 403) {
      throw new CalendarAuthError('구글 캘린더 권한이 없어요. 설정에서 Google 계정을 다시 연결해 주세요.');
    }
    if (!response.ok) throw new Error(`구글 캘린더를 불러오지 못했어요. (${response.status})`);
    const body = (await response.json()) as { items?: GoogleEvent[]; nextPageToken?: string };
    for (const event of body.items || []) {
      for (const item of expandGoogleEvent(event)) {
        (byDate[item.dateKey] ||= []).push(item);
      }
    }
    pageToken = body.nextPageToken || '';
  } while (pageToken);

  for (const items of Object.values(byDate)) items.sort((a, b) => a.time.localeCompare(b.time));
  return byDate;
}
