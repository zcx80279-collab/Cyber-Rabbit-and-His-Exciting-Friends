import { loadAppState, saveAppState } from './idbStorage';
import {
  clearCrossPlatformMemoryCache,
  hasIndexedDb,
  readIdbAppData,
  safeReadLocalJson,
  safeWriteLocalJson,
  writeIdbAppData,
} from './crossPlatformStorage';

export type DiaryCategory = 'schedule' | 'diary' | 'idea' | 'milestone';

export interface DiaryEntry {
  id: string;
  date: string; // 'YYYY-MM-DD'
  time?: string; // 'HH:mm'
  title: string;
  content: string;
  summary?: string;
  category: DiaryCategory;
  tag?: string;
  mood?: string;
  icon?: string;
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
  badges: string[];
  previewTitles: string[];
}

export interface ConvenienceShortcut {
  name: string;
  target: string;
}

export const DIARY_STORAGE_KEY = 'omnis_diary_entries_v1';
export const DIARY_IDB_KEY = 'diary_entries_v1';
export const DIARY_SELECTED_DATE_KEY = 'omnis_diary_selected_date_v1';

export const CONVENIENCE_PC_KEY = 'omnis_convenience_pc';
export const CONVENIENCE_TABLET_KEY = 'omnis_convenience_tablet';

export const DEFAULT_CONVENIENCE_PC: ConvenienceShortcut[] = ['main_os', 'subboard', 'archive', 'settings'].map(
  (target, i) => ({ name: `PC ${i + 1}`, target })
);

export const DEFAULT_CONVENIENCE_TABLET: ConvenienceShortcut[] = [
  { name: '태블릿 1', target: '' },
  { name: '폴더', target: '' },
];

export const DIARY_CATEGORY_META: Record<
  DiaryCategory,
  { label: string; color: string; dotColor: string; badge: string }
> = {
  schedule: { label: '일정', color: '#48e5ff', dotColor: '#38e8ff', badge: '📅' },
  diary: { label: '다이어리', color: '#ff8ae2', dotColor: '#ff82df', badge: '📓' },
  idea: { label: '아이디어', color: '#c88bff', dotColor: '#c88bff', badge: '✨' },
  milestone: { label: '기념일', color: '#7dffbe', dotColor: '#56f5a8', badge: '🎉' },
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

function normalizeCategory(raw: unknown, tagHint?: string): DiaryCategory {
  if (raw === 'schedule' || raw === 'diary' || raw === 'idea' || raw === 'milestone') {
    return raw;
  }
  const hint = `${typeof raw === 'string' ? raw : ''} ${tagHint || ''}`.trim();
  if (/일정|할일|예약|schedule|todo|task/i.test(hint)) return 'schedule';
  if (/기념|생일|중요|milestone|event/i.test(hint)) return 'milestone';
  if (/아이디어|메모|노트|idea|note/i.test(hint)) return 'idea';
  return 'diary';
}

function normalizeTag(rawTag: unknown, rawTags: unknown): string | undefined {
  if (typeof rawTag === 'string' && rawTag.trim()) {
    return rawTag.trim().slice(0, 48);
  }
  if (Array.isArray(rawTags)) {
    const joined = rawTags
      .map((item) => (typeof item === 'string' ? item.trim() : ''))
      .filter(Boolean)
      .slice(0, 3)
      .join(', ');
    if (joined) return joined.slice(0, 48);
  }
  if (typeof rawTags === 'string' && rawTags.trim()) {
    return rawTags.trim().slice(0, 48);
  }
  return undefined;
}

export function sanitizeDiaryEntries(raw: unknown): DiaryEntry[] {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<string>();
  const result: DiaryEntry[] = [];
  for (let i = 0; i < raw.length; i++) {
    const item = raw[i];
    if (!item || typeof item !== 'object') continue;
    const rec = item as Record<string, unknown>;
    const summaryText =
      typeof rec.summary === 'string'
        ? rec.summary.trim()
        : typeof rec.oneLineSummary === 'string'
        ? rec.oneLineSummary.trim()
        : typeof rec.excerpt === 'string'
        ? rec.excerpt.trim()
        : typeof rec.content === 'string'
        ? rec.content.trim()
        : typeof rec.description === 'string'
        ? rec.description.trim()
        : '';
    const title =
      typeof rec.title === 'string' && rec.title.trim()
        ? rec.title.trim()
        : typeof rec.name === 'string' && rec.name.trim()
        ? rec.name.trim()
        : '';
    if (!title && !summaryText) continue;

    let id =
      typeof rec.id === 'string' && rec.id.trim()
        ? rec.id.trim()
        : `diary-${normalizeDateKey(rec.date ?? rec.day ?? rec.dateKey)}-${i}`;
    if (seen.has(id)) {
      id = `${id}-${i}`;
    }
    seen.add(id);

    const tag = normalizeTag(rec.tag ?? rec.label, rec.tags);
    const mood =
      typeof rec.mood === 'string' && rec.mood.trim()
        ? rec.mood.trim().slice(0, 24)
        : typeof rec.emotion === 'string' && rec.emotion.trim()
        ? rec.emotion.trim().slice(0, 24)
        : typeof rec.feeling === 'string' && rec.feeling.trim()
        ? rec.feeling.trim().slice(0, 24)
        : undefined;
    const icon =
      typeof rec.icon === 'string' && rec.icon.trim()
        ? rec.icon.trim().slice(0, 12)
        : typeof rec.emoji === 'string' && rec.emoji.trim()
        ? rec.emoji.trim().slice(0, 12)
        : undefined;

    const nowIso = new Date().toISOString();
    const resolvedContent = typeof rec.content === 'string' ? rec.content : summaryText;
    result.push({
      id,
      date: normalizeDateKey(rec.date ?? rec.day ?? rec.dateKey),
      time: normalizeTime(rec.time),
      title: title || summaryText.split('\n')[0].slice(0, 40) || '제목 없는 기록',
      content: resolvedContent,
      summary: summaryText || resolvedContent.trim(),
      category: normalizeCategory(rec.category ?? rec.type, tag),
      tag,
      mood,
      icon,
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

function extractEntryBadge(entry: DiaryEntry): string {
  if (entry.icon) return entry.icon;
  if (entry.mood) {
    const firstCluster = entry.mood.trim();
    if (/^[\p{Emoji_Presentation}\p{Extended_Pictographic}]/u.test(firstCluster)) {
      return Array.from(firstCluster)[0] || DIARY_CATEGORY_META[entry.category].badge;
    }
  }
  return DIARY_CATEGORY_META[entry.category].badge;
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
    const badgeSet: string[] = [];
    for (const item of sorted) {
      const badge = extractEntryBadge(item);
      if (badge && !badgeSet.includes(badge)) {
        badgeSet.push(badge);
      }
      if (badgeSet.length >= 2) break;
    }
    summary[dateKey] = {
      total: sorted.length,
      schedules,
      diaries,
      completed,
      hasSchedule: schedules > 0,
      hasDiary: diaries > 0,
      badges: badgeSet,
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

export function readSelectedDiaryDate(): string {
  const saved = safeReadLocalJson<unknown>(DIARY_SELECTED_DATE_KEY);
  if (typeof saved === 'string' && saved.trim()) {
    return normalizeDateKey(saved);
  }
  return getTodayDateKey();
}

export function setSelectedDiaryDate(dateKey: string | Date): string {
  const normalized = normalizeDateKey(dateKey);
  safeWriteLocalJson(DIARY_SELECTED_DATE_KEY, normalized);
  emitDiaryEvent('omnis-diary-date-selected', normalized);
  return normalized;
}

export async function upsertDiaryEntry(
  input: Partial<DiaryEntry> & { date?: string; title?: string; content?: string }
): Promise<DiaryEntry[]> {
  const existing = readDiaryEntriesSync();
  const nowIso = new Date().toISOString();
  const date = normalizeDateKey(input.date ?? getTodayDateKey());
  const id =
    typeof input.id === 'string' && input.id.trim()
      ? input.id.trim()
      : `diary-${date}-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;

  const prev = existing.find((item) => item.id === id);
  const nextEntry: DiaryEntry = {
    id,
    date,
    time: input.time !== undefined ? normalizeTime(input.time) : prev?.time,
    title:
      typeof input.title === 'string'
        ? input.title.trim()
        : prev?.title ?? '',
    content:
      typeof input.content === 'string'
        ? input.content
        : prev?.content ?? '',
    summary:
      typeof input.summary === 'string'
        ? input.summary.trim()
        : prev?.summary,
    category: normalizeCategory(input.category ?? prev?.category, input.tag ?? prev?.tag),
    tag: input.tag !== undefined ? normalizeTag(input.tag, undefined) : prev?.tag,
    mood: input.mood !== undefined ? (input.mood?.trim().slice(0, 24) || undefined) : prev?.mood,
    icon: input.icon !== undefined ? (input.icon?.trim().slice(0, 12) || undefined) : prev?.icon,
    completed: input.completed !== undefined ? Boolean(input.completed) : Boolean(prev?.completed),
    createdAt: prev?.createdAt || input.createdAt || nowIso,
    updatedAt: nowIso,
  };

  const nextList = prev
    ? existing.map((item) => (item.id === id ? nextEntry : item))
    : [nextEntry, ...existing];
  return saveDiaryEntries(nextList);
}

export async function toggleDiaryEntryComplete(id: string): Promise<DiaryEntry[]> {
  const existing = readDiaryEntriesSync();
  const nowIso = new Date().toISOString();
  const nextList = existing.map((item) =>
    item.id === id ? { ...item, completed: !item.completed, updatedAt: nowIso } : item
  );
  return saveDiaryEntries(nextList);
}

export async function deleteDiaryEntry(id: string): Promise<DiaryEntry[]> {
  const existing = readDiaryEntriesSync();
  const nextList = existing.filter((item) => item.id !== id);
  return saveDiaryEntries(nextList);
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

export async function hydrateConvenienceStorage(savedAppState?: {
  conveniencePc?: unknown;
  convenienceTablet?: unknown;
} | null): Promise<void> {
  const pcLocal = safeReadLocalJson<unknown>(CONVENIENCE_PC_KEY);
  const tabletLocal = safeReadLocalJson<unknown>(CONVENIENCE_TABLET_KEY);

  const pcResolved = savedAppState?.conveniencePc
    ? sanitizeConvenienceShortcuts(savedAppState.conveniencePc, DEFAULT_CONVENIENCE_PC)
    : sanitizeConvenienceShortcuts(pcLocal, DEFAULT_CONVENIENCE_PC);

  const tabletResolved = savedAppState?.convenienceTablet
    ? sanitizeConvenienceShortcuts(savedAppState.convenienceTablet, DEFAULT_CONVENIENCE_TABLET)
    : sanitizeConvenienceShortcuts(tabletLocal, DEFAULT_CONVENIENCE_TABLET);

  safeWriteLocalJson(CONVENIENCE_PC_KEY, pcResolved);
  safeWriteLocalJson(CONVENIENCE_TABLET_KEY, tabletResolved);

  if (hasIndexedDb()) {
    const patch: Record<string, unknown> = {};
    if (!savedAppState?.conveniencePc && pcLocal) patch.conveniencePc = pcResolved;
    if (!savedAppState?.convenienceTablet && tabletLocal) patch.convenienceTablet = tabletResolved;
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
