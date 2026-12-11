import { formatDateKey, getEntriesForDate, type DiaryEntry } from './diaryStorage';

export interface CalendarCellDisplay {
  visible: DiaryEntry[];
  overflowCount: number;
  overflowLabel: string;
}

/**
 * Determines how many text rows fit below the day number in a calendar cell.
 * Reserves 2 rows by default (fits compact desktop/mobile cells cleanly)
 * and upgrades to 3 rows when vertical cell space is generous.
 */
export function computeCalendarCellMaxSlots(cellHeightPx: number): number {
  if (!Number.isFinite(cellHeightPx) || cellHeightPx <= 0) return 2;
  return cellHeightPx >= 76 ? 3 : 2;
}

/**
 * Selects schedule entries to display inside a single calendar day cell.
 * - Shows all entries directly when `entries.length <= maxSlots` (never wastes a slot on "+1건").
 * - Otherwise reserves the final slot for "+N건" so titles never overflow the cell height.
 */
export function buildCalendarCellDisplay(
  entries: DiaryEntry[],
  maxSlots: number = 2
): CalendarCellDisplay {
  if (!Array.isArray(entries) || entries.length === 0) {
    return { visible: [], overflowCount: 0, overflowLabel: '' };
  }

  const safeSlots = Math.max(1, Math.floor(Number.isFinite(maxSlots) ? maxSlots : 2));
  if (entries.length <= safeSlots) {
    return {
      visible: entries,
      overflowCount: 0,
      overflowLabel: '',
    };
  }

  const visibleCount = safeSlots >= 2 ? safeSlots - 1 : 1;
  const visible = entries.slice(0, visibleCount);
  const overflowCount = entries.length - visible.length;

  return {
    visible,
    overflowCount,
    overflowLabel: `+${overflowCount}건`,
  };
}

/**
 * Groups diary entries for a specific year/month by `YYYY-MM-DD`,
 * keeping the exact ordering produced by `getEntriesForDate`.
 */
export function groupMonthEntriesByDate(
  entries: DiaryEntry[],
  year: number,
  month: number
): Record<string, DiaryEntry[]> {
  const prefix = `${year}-${String(month).padStart(2, '0')}-`;
  const dates = new Set<string>();

  for (const entry of entries) {
    if (entry?.date && entry.date.startsWith(prefix)) {
      dates.add(entry.date);
    }
  }

  const grouped: Record<string, DiaryEntry[]> = {};
  for (const dateKey of dates) {
    grouped[dateKey] = getEntriesForDate(entries, dateKey);
  }
  return grouped;
}

export function buildCalendarDateKey(year: number, month: number, day: number): string {
  return formatDateKey(year, month, day);
}
