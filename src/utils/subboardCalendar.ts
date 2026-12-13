import {
  parseCalendarSyncDocumentV2,
  syncRecordToDiaryEntry,
} from './calendarBidirectionalSync';
import {
  extractAndSanitizeDiaryEntries,
  formatDateKey,
  sortDiaryEntries,
  type DiaryEntry,
} from './diaryStorage';
import { safeReadLocalJson, safeWriteLocalJson } from './crossPlatformStorage';
import type { OsDiaryRecord, OsDiarySchedule } from './osDiaryStorage';

export const SUBBOARD_MANUAL_CALENDAR_KEY = 'cyberrabbit_subboard_manual_calendar_v1';

export interface SubboardCalendarCell {
  dateKey: string;
  day: number;
  inCurrentMonth: boolean;
  dayOfWeek: number; // 0 = Sun ... 6 = Sat
}

export interface ManualCalendarImportResult {
  ok: boolean;
  entries: DiaryEntry[];
  count: number;
  error?: string;
}

/**
 * Builds a 7-column calendar grid (35 or 42 cells) for the given year and 1-based month.
 */
export function buildCalendarMonthGrid(year: number, month1To12: number): SubboardCalendarCell[] {
  const safeYear = Math.max(1970, Math.min(9999, Math.trunc(year)));
  const safeMonth = Math.max(1, Math.min(12, Math.trunc(month1To12)));
  const firstDayOfWeek = new Date(safeYear, safeMonth - 1, 1).getDay();
  const daysInMonth = new Date(safeYear, safeMonth, 0).getDate();
  const prevMonthDays = new Date(safeYear, safeMonth - 1, 0).getDate();

  const totalCells = firstDayOfWeek + daysInMonth > 35 ? 42 : 35;
  const cells: SubboardCalendarCell[] = [];

  for (let i = 0; i < totalCells; i += 1) {
    const offset = i - firstDayOfWeek + 1;
    let cellYear = safeYear;
    let cellMonth = safeMonth;
    let cellDay = offset;
    let inCurrentMonth = true;

    if (offset < 1) {
      inCurrentMonth = false;
      cellMonth = safeMonth - 1;
      if (cellMonth < 1) {
        cellMonth = 12;
        cellYear -= 1;
      }
      cellDay = prevMonthDays + offset;
    } else if (offset > daysInMonth) {
      inCurrentMonth = false;
      cellMonth = safeMonth + 1;
      if (cellMonth > 12) {
        cellMonth = 1;
        cellYear += 1;
      }
      cellDay = offset - daysInMonth;
    }

    cells.push({
      dateKey: formatDateKey(cellYear, cellMonth, cellDay),
      day: cellDay,
      inCurrentMonth,
      dayOfWeek: i % 7,
    });
  }

  return cells;
}

/**
 * Converts an OS diary schedule record to a read-only DiaryEntry for calendar display.
 */
export function osScheduleRecordToDiaryEntry(record: OsDiarySchedule): DiaryEntry {
  return {
    id: record.id,
    date: record.date,
    time: record.time || undefined,
    title: record.title,
    content: '',
    category: 'schedule',
    createdAt: record.createdAt,
    updatedAt: record.updatedAt || record.createdAt,
  };
}

/**
 * Merges synced diary entries, OS schedule records, and optional manual fallback entries
 * into a deduplicated, sorted list for read-only subboard calendar display.
 */
export function mergeSubboardCalendarEntries(params: {
  diaryEntries: DiaryEntry[];
  osDiaryRecords?: OsDiaryRecord[];
  manualEntries?: DiaryEntry[];
}): DiaryEntry[] {
  const byId = new Map<string, DiaryEntry>();

  for (const record of params.osDiaryRecords || []) {
    if (record && record.kind === 'schedule' && record.date) {
      byId.set(record.id, osScheduleRecordToDiaryEntry(record));
    }
  }

  for (const entry of params.diaryEntries || []) {
    if (!entry || !entry.id || !entry.date) continue;
    const existing = byId.get(entry.id);
    if (!existing || (entry.updatedAt || '') >= (existing.updatedAt || '')) {
      byId.set(entry.id, entry);
    }
  }

  for (const manual of params.manualEntries || []) {
    if (!manual || !manual.id || !manual.date) continue;
    const existing = byId.get(manual.id);
    if (!existing || (manual.updatedAt || '') >= (existing.updatedAt || '')) {
      byId.set(manual.id, manual);
    }
  }

  return sortDiaryEntries(Array.from(byId.values()));
}

/**
 * Parses a manually imported JSON file (CalendarSync v2, DiaryEntry array/object, or OS backup)
 * into sanitized DiaryEntry items for read-only display.
 */
export function parseManualCalendarImportJson(rawText: string): ManualCalendarImportResult {
  const trimmed = (rawText || '').trim();
  if (!trimmed) {
    return { ok: false, entries: [], count: 0, error: '빈 파일입니다.' };
  }

  // 1. Try CalendarSync v2 format (CyberRabbit_CalendarSync_v2_*.json)
  const syncDoc = parseCalendarSyncDocumentV2(trimmed);
  if (syncDoc) {
    const entries = sortDiaryEntries(Object.values(syncDoc.entries).map(syncRecordToDiaryEntry));
    if (entries.length === 0) {
      return { ok: false, entries: [], count: 0, error: '동기화 파일에 표시할 일정이 없습니다.' };
    }
    return { ok: true, entries, count: entries.length };
  }

  // 2. Try generic JSON parsing (DiaryEntry[], { entries }, or OS backup payload)
  let parsed: unknown;
  try {
    parsed = JSON.parse(trimmed);
  } catch {
    return { ok: false, entries: [], count: 0, error: '올바른 JSON 파일이 아닙니다.' };
  }

  // 2a. Backup payload: { data: { localStorage: { omnis_diary_entries_v1: ... } } }
  if (parsed && typeof parsed === 'object') {
    const obj = parsed as Record<string, unknown>;
    const dataObj = obj.data && typeof obj.data === 'object' ? (obj.data as Record<string, unknown>) : null;
    const lsObj =
      dataObj?.localStorage && typeof dataObj.localStorage === 'object'
        ? (dataObj.localStorage as Record<string, unknown>)
        : null;
    if (lsObj && 'omnis_diary_entries_v1' in lsObj) {
      const rawLs = lsObj.omnis_diary_entries_v1;
      const decoded = typeof rawLs === 'string' ? (() => { try { return JSON.parse(rawLs); } catch { return null; } })() : rawLs;
      const entries = extractAndSanitizeDiaryEntries(decoded);
      if (entries.length > 0) {
        return { ok: true, entries, count: entries.length };
      }
    }
  }

  // 2b. Direct DiaryEntry[] or { entries: [...] }
  const directEntries = extractAndSanitizeDiaryEntries(parsed);
  if (directEntries.length > 0) {
    return { ok: true, entries: directEntries, count: directEntries.length };
  }

  return { ok: false, entries: [], count: 0, error: '일정 데이터를 찾을 수 없는 파일입니다.' };
}

export function readManualSubboardCalendarEntries(): DiaryEntry[] {
  const raw = safeReadLocalJson<unknown>(SUBBOARD_MANUAL_CALENDAR_KEY);
  return extractAndSanitizeDiaryEntries(raw);
}

export function saveManualSubboardCalendarEntries(entries: DiaryEntry[]): DiaryEntry[] {
  const sanitized = extractAndSanitizeDiaryEntries(entries);
  safeWriteLocalJson(SUBBOARD_MANUAL_CALENDAR_KEY, sanitized);
  return sanitized;
}

export function clearManualSubboardCalendarEntries(): void {
  saveManualSubboardCalendarEntries([]);
}
