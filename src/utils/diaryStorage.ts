import { loadAppState, saveAppState } from './idbStorage';
import {
  clearCrossPlatformMemoryCache,
  hasIndexedDb,
  readIdbAppData,
  safeReadLocalJson,
  safeReadLocalString,
  safeWriteLocalJson,
  safeWriteLocalString,
  writeIdbAppData,
} from './crossPlatformStorage';

export type DiaryCategory = 'schedule' | 'diary' | 'idea' | 'milestone';

export interface DiaryEntry {
  id: string;
  date: string; // 'YYYY-MM-DD'
  time?: string; // 'HH:mm'
  title: string;
  content: string;
  category: DiaryCategory;
  mood?: string;
  completed?: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface DateScheduleSummary {
  total: number;
  schedules: number;
  diaries: number;
  completed: number;
  hasSchedule: boolean;
  hasDiary: boolean;
  previewTitles: string[];
}

export interface ConvenienceShortcut {
  name: string;
  target: string;
}

export interface ConvenienceDriveLink {
  name: string;
  url: string;
}

export const DIARY_STORAGE_KEY = 'omnis_diary_entries_v1';
export const DIARY_IDB_KEY = 'diary_entries_v1';
export const DIARY_SELECTED_DATE_KEY = 'omnis_diary_selected_date_v1';

export const CONVENIENCE_PC_KEY = 'omnis_convenience_pc';
export const CONVENIENCE_TABLET_KEY = 'omnis_convenience_tablet';
export const CONVENIENCE_DRIVE_KEY = 'omnis_convenience_drive';

export const DEFAULT_CONVENIENCE_PC: ConvenienceShortcut[] = ['main_os', 'subboard', 'archive', 'settings'].map(
  (target, i) => ({ name: `PC ${i + 1}`, target })
);

export const DEFAULT_CONVENIENCE_TABLET: ConvenienceShortcut[] = [
  { name: '태블릿 1', target: '' },
  { name: '폴더', target: '' },
];

export const DIARY_CATEGORY_META: Record<
  DiaryCategory,
  { label: string; color: string; dotColor: string }
> = {
  schedule: { label: '일정', color: '#48e5ff', dotColor: '#38e8ff' },
  diary: { label: '다이어리', color: '#ff8ae2', dotColor: '#ff82df' },
  idea: { label: '아이디어', color: '#c88bff', dotColor: '#c88bff' },
  milestone: { label: '기념일', color: '#7dffbe', dotColor: '#56f5a8' },
};

let diaryMemoryCache: DiaryEntry[] | null = null;

export function formatDateKey(year: number, month1To12: number, day: number): string {
  const y = String(Math.max(1970, Math.min(9999, Math.trunc(year)))).padStart(4, '0');
  const m = String(Math.max(1, Math.min(12, Math.trunc(month1To12)))).padStart(2, '0');
  const d = String(Math.max(1, Math.min(31, Math.trunc(day)))).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function normalizeDateKey(raw: unknown): string {
  if (raw instanceof Date && !Number.isNaN(raw.getTime())) {
    return formatDateKey(raw.getFullYear(), raw.getMonth() + 1, raw.getDate());
  }
  if (typeof raw === 'string') {
    const trimmed = raw.trim();
    const match = trimmed.match(/^(\d{4})[-./](\d{1,2})[-./](\d{1,2})/);
    if (match) {
      return formatDateKey(Number(match[1]), Number(match[2]), Number(match[3]));
    }
  }
  const now = new Date();
  return formatDateKey(now.getFullYear(), now.getMonth() + 1, now.getDate());
}

export function getTodayDateKey(): string {
  const now = new Date();
  return formatDateKey(now.getFullYear(), now.getMonth() + 1, now.getDate());
}

function normalizeTime(raw: unknown): string | undefined {
  if (typeof raw !== 'string') return undefined;
  const trimmed = raw.trim();
  const match = trimmed.match(/^(\d{1,2}):(\d{2})$/);
  if (!match) return undefined;
  const h = Number(match[1]);
  const m = Number(match[2]);
  if (h < 0 || h > 23 || m < 0 || m > 59) return undefined;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
}

function normalizeCategory(raw: unknown): DiaryCategory {
  if (raw === 'schedule' || raw === 'diary' || raw === 'idea' || raw === 'milestone') {
    return raw;
  }
  return 'diary';
}

export function sanitizeDiaryEntries(raw: unknown): DiaryEntry[] {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<string>();
  const result: DiaryEntry[] = [];
  for (let i = 0; i < raw.length; i++) {
    const item = raw[i];
    if (!item || typeof item !== 'object') continue;
    const rec = item as Record<string, unknown>;
    const title = typeof rec.title === 'string' ? rec.title.trim() : '';
    const content = typeof rec.content === 'string' ? rec.content.trim() : '';
    if (!title && !content) continue;
    let id =
      typeof rec.id === 'string' && rec.id.trim()
        ? rec.id.trim()
        : `diary-${Date.now()}-${i}`;
    if (seen.has(id)) {
      id = `${id}-${i}`;
    }
    seen.add(id);
    const nowIso = new Date().toISOString();
    result.push({
      id,
      date: normalizeDateKey(rec.date),
      time: normalizeTime(rec.time),
      title: title || content.split('\n')[0].slice(0, 40) || '제목 없는 기록',
      content: typeof rec.content === 'string' ? rec.content : '',
      category: normalizeCategory(rec.category),
      mood: typeof rec.mood === 'string' && rec.mood.trim() ? rec.mood.trim().slice(0, 24) : undefined,
      completed: Boolean(rec.completed),
      createdAt: typeof rec.createdAt === 'string' && rec.createdAt ? rec.createdAt : nowIso,
      updatedAt: typeof rec.updatedAt === 'string' && rec.updatedAt ? rec.updatedAt : nowIso,
    });
  }
  return sortDiaryEntries(result);
}

export function sortDiaryEntries(entries: DiaryEntry[]): DiaryEntry[] {
  return [...entries].sort((a, b) => {
    if (a.date !== b.date) return b.date.localeCompare(a.date);
    if (Boolean(a.completed) !== Boolean(b.completed)) return a.completed ? 1 : -1;
    if ((a.time || '') !== (b.time || '')) {
      if (!a.time) return 1;
      if (!b.time) return -1;
      return a.time.localeCompare(b.time);
    }
    return b.updatedAt.localeCompare(a.updatedAt);
  });
}

export function getEntriesForDate(entries: DiaryEntry[], dateKey: string): DiaryEntry[] {
  const normalized = normalizeDateKey(dateKey);
  const filtered = entries.filter((entry) => entry.date === normalized);
  return [...filtered].sort((a, b) => {
    if (Boolean(a.completed) !== Boolean(b.completed)) return a.completed ? 1 : -1;
    if ((a.time || '') !== (b.time || '')) {
      if (!a.time) return 1;
      if (!b.time) return -1;
      return a.time.localeCompare(b.time);
    }
    return b.updatedAt.localeCompare(a.updatedAt);
  });
}

export function getMonthScheduleSummary(
  entries: DiaryEntry[],
  year: number,
  month1To12: number
): Record<string, DateScheduleSummary> {
  const prefix = `${String(Math.trunc(year)).padStart(4, '0')}-${String(Math.trunc(month1To12)).padStart(2, '0')}-`;
  const summary: Record<string, DateScheduleSummary> = {};
  const grouped = new Map<string, DiaryEntry[]>();
  for (const entry of entries) {
    if (!entry.date.startsWith(prefix)) continue;
    const list = grouped.get(entry.date);
    if (list) list.push(entry);
    else grouped.set(entry.date, [entry]);
  }
  for (const [dateKey, list] of grouped.entries()) {
    const sorted = getEntriesForDate(list, dateKey);
    const schedules = sorted.filter((e) => e.category === 'schedule' || e.category === 'milestone').length;
    const diaries = sorted.filter((e) => e.category === 'diary' || e.category === 'idea').length;
    const completed = sorted.filter((e) => e.completed).length;
    summary[dateKey] = {
      total: sorted.length,
      schedules,
      diaries,
      completed,
      hasSchedule: schedules > 0,
      hasDiary: diaries > 0,
      previewTitles: sorted.slice(0, 3).map((item) => (item.time ? `${item.time} ${item.title}` : item.title)),
    };
  }
  return summary;
}

function emitDiaryEvent(name: string, detail?: unknown): void {
  if (typeof window !== 'undefined' && typeof CustomEvent !== 'undefined') {
    window.dispatchEvent(new CustomEvent(name, { detail }));
  }
}

export function readDiaryEntriesSync(): DiaryEntry[] {
  if (diaryMemoryCache !== null) {
    return diaryMemoryCache;
  }
  const localRaw = safeReadLocalJson<unknown>(DIARY_STORAGE_KEY);
  const sanitized = sanitizeDiaryEntries(localRaw);
  diaryMemoryCache = sanitized;
  return sanitized;
}

export async function saveDiaryEntries(entries: DiaryEntry[]): Promise<DiaryEntry[]> {
  const sanitized = sanitizeDiaryEntries(entries);
  diaryMemoryCache = sanitized;
  safeWriteLocalJson(DIARY_STORAGE_KEY, sanitized);
  emitDiaryEvent('omnis-diary-updated', sanitized);

  if (hasIndexedDb()) {
    await Promise.all([
      writeIdbAppData(DIARY_IDB_KEY, sanitized),
      saveAppState({ diaryEntries: sanitized }).catch((error) => {
        console.warn('Failed to merge diaryEntries into app_state:', error);
      }),
    ]);
  }
  return sanitized;
}

export async function hydrateDiaryStorage(preloadedFromAppState?: unknown): Promise<DiaryEntry[]> {
  let idbList = sanitizeDiaryEntries(preloadedFromAppState);
  if (idbList.length === 0 && hasIndexedDb()) {
    const dedicated = await readIdbAppData<unknown>(DIARY_IDB_KEY);
    idbList = sanitizeDiaryEntries(dedicated);
    if (idbList.length === 0 && preloadedFromAppState === undefined) {
      try {
        const appState = await loadAppState();
        if (appState?.diaryEntries) {
          idbList = sanitizeDiaryEntries(appState.diaryEntries);
        }
      } catch {}
    }
  }

  const localList = sanitizeDiaryEntries(safeReadLocalJson<unknown>(DIARY_STORAGE_KEY));

  // Merge safely across IndexedDB and localStorage without dropping user entries.
  let merged: DiaryEntry[];
  if (idbList.length > 0 && localList.length === 0) {
    merged = idbList;
  } else if (idbList.length === 0 && localList.length > 0) {
    merged = localList;
  } else if (idbList.length > 0 && localList.length > 0) {
    const byId = new Map<string, DiaryEntry>();
    for (const item of localList) byId.set(item.id, item);
    for (const item of idbList) {
      const existing = byId.get(item.id);
      if (!existing || item.updatedAt >= existing.updatedAt) {
        byId.set(item.id, item);
      }
    }
    merged = sortDiaryEntries(Array.from(byId.values()));
  } else {
    merged = [];
  }

  diaryMemoryCache = merged;
  safeWriteLocalJson(DIARY_STORAGE_KEY, merged);

  if (hasIndexedDb() && merged.length > 0) {
    const needsIdbSync =
      idbList.length !== merged.length ||
      JSON.stringify(idbList.map((e) => `${e.id}:${e.updatedAt}`)) !==
        JSON.stringify(merged.map((e) => `${e.id}:${e.updatedAt}`));
    if (needsIdbSync) {
      await Promise.all([
        writeIdbAppData(DIARY_IDB_KEY, merged),
        saveAppState({ diaryEntries: merged }).catch(() => {}),
      ]);
    }
  }

  emitDiaryEvent('omnis-diary-updated', merged);
  return merged;
}

export async function upsertDiaryEntry(input: {
  id?: string;
  date: string;
  time?: string;
  title: string;
  content: string;
  category: DiaryCategory;
  mood?: string;
  completed?: boolean;
}): Promise<DiaryEntry[]> {
  const current = readDiaryEntriesSync();
  const nowIso = new Date().toISOString();
  const existing = input.id ? current.find((item) => item.id === input.id) : undefined;
  const nextEntry: DiaryEntry = {
    id: existing?.id || input.id || `diary-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    date: normalizeDateKey(input.date),
    time: normalizeTime(input.time),
    title: input.title.trim() || input.content.trim().split('\n')[0]?.slice(0, 40) || '새 기록',
    content: input.content,
    category: normalizeCategory(input.category),
    mood: input.mood?.trim() || undefined,
    completed: Boolean(input.completed ?? existing?.completed ?? false),
    createdAt: existing?.createdAt || nowIso,
    updatedAt: nowIso,
  };
  const nextList = existing
    ? current.map((item) => (item.id === existing.id ? nextEntry : item))
    : [nextEntry, ...current];
  return saveDiaryEntries(nextList);
}

export async function deleteDiaryEntry(id: string): Promise<DiaryEntry[]> {
  const current = readDiaryEntriesSync();
  return saveDiaryEntries(current.filter((item) => item.id !== id));
}

export async function toggleDiaryEntryComplete(id: string): Promise<DiaryEntry[]> {
  const current = readDiaryEntriesSync();
  const nowIso = new Date().toISOString();
  const next = current.map((item) =>
    item.id === id ? { ...item, completed: !item.completed, updatedAt: nowIso } : item
  );
  return saveDiaryEntries(next);
}

export function readSelectedDiaryDate(): string {
  const stored = safeReadLocalString(DIARY_SELECTED_DATE_KEY);
  return stored ? normalizeDateKey(stored) : getTodayDateKey();
}

export function setSelectedDiaryDate(dateKey: string): string {
  const normalized = normalizeDateKey(dateKey);
  safeWriteLocalString(DIARY_SELECTED_DATE_KEY, normalized);
  emitDiaryEvent('omnis-diary-date-select', normalized);
  return normalized;
}

export function sanitizeConvenienceShortcuts(
  raw: unknown,
  defaults: ConvenienceShortcut[]
): ConvenienceShortcut[] {
  if (!Array.isArray(raw)) return defaults;
  return defaults.map((def, i) => {
    const candidate = raw[i];
    if (
      candidate &&
      typeof candidate === 'object' &&
      typeof (candidate as any).name === 'string' &&
      typeof (candidate as any).target === 'string'
    ) {
      return {
        name: (candidate as any).name,
        target: (candidate as any).target,
      };
    }
    return def;
  });
}

export function sanitizeConvenienceDrive(raw: unknown): ConvenienceDriveLink | null {
  if (!raw || typeof raw !== 'object') return null;
  const candidate = raw as Record<string, unknown>;
  if (
    typeof candidate.name === 'string' &&
    typeof candidate.url === 'string' &&
    /^https:\/\/drive\.google\.com\//.test(candidate.url)
  ) {
    return { name: candidate.name, url: candidate.url };
  }
  return null;
}

export function readConvenienceShortcutsSync(
  group: 'pc' | 'tablet',
  defaults = group === 'pc' ? DEFAULT_CONVENIENCE_PC : DEFAULT_CONVENIENCE_TABLET
): ConvenienceShortcut[] {
  const key = group === 'pc' ? CONVENIENCE_PC_KEY : CONVENIENCE_TABLET_KEY;
  return sanitizeConvenienceShortcuts(safeReadLocalJson<unknown>(key), defaults);
}

export async function saveConvenienceShortcuts(
  group: 'pc' | 'tablet',
  list: ConvenienceShortcut[]
): Promise<ConvenienceShortcut[]> {
  const defaults = group === 'pc' ? DEFAULT_CONVENIENCE_PC : DEFAULT_CONVENIENCE_TABLET;
  const sanitized = sanitizeConvenienceShortcuts(list, defaults);
  const key = group === 'pc' ? CONVENIENCE_PC_KEY : CONVENIENCE_TABLET_KEY;
  safeWriteLocalJson(key, sanitized);
  emitDiaryEvent('omnis-convenience-updated', { group, list: sanitized });
  if (hasIndexedDb()) {
    await saveAppState(
      group === 'pc' ? { conveniencePc: sanitized } : { convenienceTablet: sanitized }
    ).catch(() => {});
  }
  return sanitized;
}

export function readConvenienceDriveSync(): ConvenienceDriveLink | null {
  return sanitizeConvenienceDrive(safeReadLocalJson<unknown>(CONVENIENCE_DRIVE_KEY));
}

export async function saveConvenienceDrive(
  drive: ConvenienceDriveLink | null
): Promise<ConvenienceDriveLink | null> {
  const sanitized = sanitizeConvenienceDrive(drive);
  if (sanitized) {
    safeWriteLocalJson(CONVENIENCE_DRIVE_KEY, sanitized);
  }
  emitDiaryEvent('omnis-convenience-updated', { group: 'drive', drive: sanitized });
  if (hasIndexedDb()) {
    await saveAppState({ convenienceDrive: sanitized }).catch(() => {});
  }
  return sanitized;
}

export async function hydrateConvenienceStorage(savedAppState?: {
  conveniencePc?: unknown;
  convenienceTablet?: unknown;
  convenienceDrive?: unknown;
} | null): Promise<void> {
  const pcLocal = safeReadLocalJson<unknown>(CONVENIENCE_PC_KEY);
  const tabletLocal = safeReadLocalJson<unknown>(CONVENIENCE_TABLET_KEY);
  const driveLocal = safeReadLocalJson<unknown>(CONVENIENCE_DRIVE_KEY);

  const pcResolved = savedAppState?.conveniencePc
    ? sanitizeConvenienceShortcuts(savedAppState.conveniencePc, DEFAULT_CONVENIENCE_PC)
    : sanitizeConvenienceShortcuts(pcLocal, DEFAULT_CONVENIENCE_PC);

  const tabletResolved = savedAppState?.convenienceTablet
    ? sanitizeConvenienceShortcuts(savedAppState.convenienceTablet, DEFAULT_CONVENIENCE_TABLET)
    : sanitizeConvenienceShortcuts(tabletLocal, DEFAULT_CONVENIENCE_TABLET);

  const driveResolved = savedAppState?.convenienceDrive
    ? sanitizeConvenienceDrive(savedAppState.convenienceDrive)
    : sanitizeConvenienceDrive(driveLocal);

  safeWriteLocalJson(CONVENIENCE_PC_KEY, pcResolved);
  safeWriteLocalJson(CONVENIENCE_TABLET_KEY, tabletResolved);
  if (driveResolved) safeWriteLocalJson(CONVENIENCE_DRIVE_KEY, driveResolved);

  if (hasIndexedDb()) {
    const patch: Record<string, unknown> = {};
    if (!savedAppState?.conveniencePc && pcLocal) patch.conveniencePc = pcResolved;
    if (!savedAppState?.convenienceTablet && tabletLocal) patch.convenienceTablet = tabletResolved;
    if (!savedAppState?.convenienceDrive && driveResolved) patch.convenienceDrive = driveResolved;
    if (Object.keys(patch).length > 0) {
      await saveAppState(patch).catch(() => {});
    }
  }
  emitDiaryEvent('omnis-convenience-updated', { hydrated: true });
}

export function resetDiaryMemoryCacheForTests(): void {
  diaryMemoryCache = null;
  clearCrossPlatformMemoryCache();
}
