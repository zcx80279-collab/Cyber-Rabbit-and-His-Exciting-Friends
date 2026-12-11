import { loadAppState, saveAppState } from './idbStorage';
import {
  clearCrossPlatformMemoryCache,
  hasIndexedDb,
  hasLocalStorage,
  readIdbAppData,
  safeReadLocalJson,
  safeWriteLocalJson,
  writeIdbAppData,
} from './crossPlatformStorage';
import {
  loadNativeTabletShortcuts,
  saveNativeTabletShortcuts,
  type NativeTabletAppLauncherPlugin,
} from './tabletAppLauncher';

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
export const CONVENIENCE_TABLET_V2_KEY = 'omnis_convenience_tablet_v2';
export const CONVENIENCE_TABLET_IDB_KEY = 'convenience_tablet_shortcuts_v2';

export interface ConvenienceShortcutSnapshot {
  version: 2;
  updatedAt: string;
  items: ConvenienceShortcut[];
}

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

export type DiaryScheduleMutationEvent =
  | { kind: 'upsert'; entry: DiaryEntry; timestamp: string }
  | { kind: 'delete'; id: string; timestamp: string };

type DiaryScheduleMutationListener = (event: DiaryScheduleMutationEvent) => void;
const diaryScheduleMutationListeners = new Set<DiaryScheduleMutationListener>();
let diarySyncNotificationSuppressionDepth = 0;

export function isSuppressingDiarySyncNotification(): boolean {
  return diarySyncNotificationSuppressionDepth > 0;
}

export async function withoutDiarySyncNotification<T>(fn: () => Promise<T> | T): Promise<T> {
  diarySyncNotificationSuppressionDepth += 1;
  try {
    return await fn();
  } finally {
    diarySyncNotificationSuppressionDepth = Math.max(0, diarySyncNotificationSuppressionDepth - 1);
  }
}

export function subscribeDiaryScheduleMutations(
  listener: DiaryScheduleMutationListener
): () => void {
  diaryScheduleMutationListeners.add(listener);
  return () => {
    diaryScheduleMutationListeners.delete(listener);
  };
}

function notifyScheduleMutation(event: DiaryScheduleMutationEvent): void {
  if (diarySyncNotificationSuppressionDepth > 0) return;
  for (const listener of diaryScheduleMutationListeners) {
    try {
      listener(event);
    } catch {}
  }
}

export function readDiaryEntriesSync(): DiaryEntry[] {
  if (diaryMemoryCache !== null) {
    return diaryMemoryCache;
  }
  const localRaw = safeReadLocalJson<unknown>(DIARY_STORAGE_KEY);
  const sanitized = extractAndSanitizeDiaryEntries(localRaw);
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
  const nowIso =
    typeof input.updatedAt === 'string' && input.updatedAt.trim()
      ? input.updatedAt.trim()
      : new Date().toISOString();
  const date = normalizeDateKey(input.date ?? getTodayDateKey());
  const generatedId =
    typeof globalThis.crypto !== 'undefined' && typeof globalThis.crypto.randomUUID === 'function'
      ? globalThis.crypto.randomUUID()
      : `diary-${date}-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
  const id =
    typeof input.id === 'string' && input.id.trim()
      ? input.id.trim()
      : generatedId;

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
  const saved = await saveDiaryEntries(nextList);
  if (nextEntry.category === 'schedule') {
    notifyScheduleMutation({ kind: 'upsert', entry: nextEntry, timestamp: nowIso });
  }
  return saved;
}

export async function toggleDiaryEntryComplete(id: string): Promise<DiaryEntry[]> {
  const existing = readDiaryEntriesSync();
  const nowIso = new Date().toISOString();
  let toggledEntry: DiaryEntry | null = null;
  const nextList = existing.map((item) => {
    if (item.id !== id) return item;
    toggledEntry = { ...item, completed: !item.completed, updatedAt: nowIso };
    return toggledEntry;
  });
  const saved = await saveDiaryEntries(nextList);
  if (toggledEntry && (toggledEntry as DiaryEntry).category === 'schedule') {
    notifyScheduleMutation({ kind: 'upsert', entry: toggledEntry, timestamp: nowIso });
  }
  return saved;
}

export async function deleteDiaryEntry(id: string): Promise<DiaryEntry[]> {
  const existing = readDiaryEntriesSync();
  const target = existing.find((item) => item.id === id);
  const nextList = existing.filter((item) => item.id !== id);
  const saved = await saveDiaryEntries(nextList);
  if (!target || target.category === 'schedule') {
    notifyScheduleMutation({ kind: 'delete', id, timestamp: new Date().toISOString() });
  }
  return saved;
}

function parseSafeDiaryEntries(raw: unknown): DiaryEntry[] {
  try {
    let parsed: unknown = raw;
    if (typeof parsed === 'string') {
      const trimmed = parsed.trim();
      if (!trimmed) return [];
      parsed = JSON.parse(trimmed);
    }

    // Verify parsed value is an object (or array); primitives/null initialize to []
    if (parsed === null || typeof parsed !== 'object') {
      return [];
    }

    // If an explicit `entries` property exists on a plain object, ensure it is an array
    if (!Array.isArray(parsed)) {
      const rec = parsed as Record<string, unknown>;
      if ('entries' in rec && rec.entries !== undefined && !Array.isArray(rec.entries)) {
        return [];
      }
    }

    const container = ensureDiaryEntriesContainer(parsed);
    const entries = Array.isArray(container.entries) ? container.entries : [];
    return sanitizeDiaryEntries(entries);
  } catch {
    return [];
  }
}

export async function hydrateDiaryStorage(preloadedFromAppState?: unknown): Promise<DiaryEntry[]> {
  let idbList = parseSafeDiaryEntries(preloadedFromAppState);

  if (idbList.length === 0 && hasIndexedDb()) {
    try {
      const dedicated = await readIdbAppData<unknown>(DIARY_IDB_KEY);
      idbList = parseSafeDiaryEntries(dedicated);
    } catch {
      idbList = [];
    }

    if (idbList.length === 0 && preloadedFromAppState === undefined) {
      try {
        const appState = await loadAppState();
        if (appState && typeof appState === 'object' && 'diaryEntries' in appState) {
          idbList = parseSafeDiaryEntries(appState.diaryEntries);
        }
      } catch {
        idbList = [];
      }
    }
  }

  let localList: DiaryEntry[] = [];
  try {
    const rawLocal =
      hasLocalStorage() && localStorage.getItem(DIARY_STORAGE_KEY) !== null
        ? localStorage.getItem(DIARY_STORAGE_KEY)
        : safeReadLocalJson<unknown>(DIARY_STORAGE_KEY);
    localList = parseSafeDiaryEntries(rawLocal);
  } catch {
    localList = [];
  }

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

export async function refreshDiaryFromStorage(): Promise<DiaryEntry[]> {
  let localRaw: unknown = null;
  if (hasLocalStorage()) {
    try {
      const rawText = localStorage.getItem(DIARY_STORAGE_KEY);
      if (rawText !== null) {
        localRaw = JSON.parse(rawText);
      }
    } catch {
      localRaw = null;
    }
  } else {
    localRaw = safeReadLocalJson<unknown>(DIARY_STORAGE_KEY);
  }
  const localList = extractAndSanitizeDiaryEntries(localRaw);

  let dedicatedIdbList: DiaryEntry[] = [];
  let appStateIdbList: DiaryEntry[] = [];
  if (hasIndexedDb()) {
    try {
      dedicatedIdbList = extractAndSanitizeDiaryEntries(await readIdbAppData<unknown>(DIARY_IDB_KEY));
    } catch {}
    try {
      const appState = await loadAppState();
      if (appState?.diaryEntries) {
        appStateIdbList = extractAndSanitizeDiaryEntries(appState.diaryEntries);
      }
    } catch {}
  }

  const byId = new Map<string, DiaryEntry>();
  for (const list of [localList, appStateIdbList, dedicatedIdbList]) {
    for (const item of list) {
      const existing = byId.get(item.id);
      if (!existing || item.updatedAt >= existing.updatedAt) {
        byId.set(item.id, item);
      }
    }
  }

  const merged = sortDiaryEntries(Array.from(byId.values()));
  diaryMemoryCache = merged;
  safeWriteLocalJson(DIARY_STORAGE_KEY, merged);
  emitDiaryEvent('omnis-diary-updated', merged);
  return merged;
}

function extractShortcutArrayAndMeta(raw: unknown): {
  items: unknown;
  updatedAt: string;
} {
  if (Array.isArray(raw)) {
    return { items: raw, updatedAt: '' };
  }
  if (raw && typeof raw === 'object') {
    const rec = raw as Record<string, unknown>;
    if (Array.isArray(rec.items)) {
      return {
        items: rec.items,
        updatedAt: typeof rec.updatedAt === 'string' ? rec.updatedAt : '',
      };
    }
    if (Array.isArray(rec.shortcuts)) {
      return {
        items: rec.shortcuts,
        updatedAt: typeof rec.updatedAt === 'string' ? rec.updatedAt : '',
      };
    }
  }
  return { items: null, updatedAt: '' };
}

function isConfiguredShortcutSlot(slot: ConvenienceShortcut, def?: ConvenienceShortcut): boolean {
  const target = (slot.target || '').trim();
  if (target.length > 0) return true;
  if (def && (slot.name || '').trim() && slot.name.trim() !== def.name.trim()) {
    return true;
  }
  return false;
}

function hasAnyConfiguredShortcut(
  list: ConvenienceShortcut[],
  defaults: ConvenienceShortcut[]
): boolean {
  return list.some((item, i) => isConfiguredShortcutSlot(item, defaults[i]));
}

export function sanitizeConvenienceShortcuts(
  raw: unknown,
  defaults: ConvenienceShortcut[]
): ConvenienceShortcut[] {
  const { items } = extractShortcutArrayAndMeta(raw);
  if (!Array.isArray(items)) return defaults.map((d) => ({ ...d }));

  const targetLen = Math.max(defaults.length, items.length);
  const result: ConvenienceShortcut[] = [];
  for (let i = 0; i < targetLen; i++) {
    const def = defaults[i] || { name: `태블릿 ${i + 1}`, target: '' };
    const candidate = items[i];
    if (
      candidate &&
      typeof candidate === 'object' &&
      typeof (candidate as any).name === 'string' &&
      typeof (candidate as any).target === 'string'
    ) {
      const cleanedName = (candidate as any).name.trim() || def.name;
      const cleanedTarget = (candidate as any).target.trim();
      result.push({
        name: cleanedName,
        target: cleanedTarget,
      });
    } else if (i < defaults.length) {
      result.push({ ...def });
    }
  }
  return result.length >= defaults.length ? result : defaults.map((d) => ({ ...d }));
}

function mergeShortcutSnapshots(
  candidates: Array<{ raw: unknown; sourcePriority: number }>,
  defaults: ConvenienceShortcut[]
): { items: ConvenienceShortcut[]; updatedAt: string; hadConfiguredSource: boolean } {
  const parsed = candidates
    .map((entry) => {
      const { items, updatedAt } = extractShortcutArrayAndMeta(entry.raw);
      if (!Array.isArray(items) || items.length === 0) return null;
      const sanitized = sanitizeConvenienceShortcuts(items, defaults);
      return {
        items: sanitized,
        updatedAt,
        configured: hasAnyConfiguredShortcut(sanitized, defaults),
        sourcePriority: entry.sourcePriority,
      };
    })
    .filter((v): v is NonNullable<typeof v> => Boolean(v));

  if (parsed.length === 0) {
    return {
      items: defaults.map((d) => ({ ...d })),
      updatedAt: '',
      hadConfiguredSource: false,
    };
  }

  // Never let an empty/default snapshot overwrite a user-configured snapshot after an OS/APK update.
  const configuredOnes = parsed.filter((p) => p.configured);
  const pool = configuredOnes.length > 0 ? configuredOnes : parsed;

  pool.sort((a, b) => {
    if (a.updatedAt !== b.updatedAt) {
      return b.updatedAt.localeCompare(a.updatedAt);
    }
    return b.sourcePriority - a.sourcePriority;
  });

  const primary = pool[0];
  const mergedLen = Math.max(defaults.length, ...pool.map((p) => p.items.length));
  const merged: ConvenienceShortcut[] = [];
  for (let i = 0; i < mergedLen; i++) {
    const def = defaults[i] || { name: `태블릿 ${i + 1}`, target: '' };
    const primarySlot = primary.items[i];
    if (primarySlot && isConfiguredShortcutSlot(primarySlot, def)) {
      merged.push({ ...primarySlot });
      continue;
    }
    const fallbackConfigured = pool.find(
      (p) => p.items[i] && isConfiguredShortcutSlot(p.items[i], def)
    );
    if (fallbackConfigured) {
      merged.push({ ...fallbackConfigured.items[i] });
    } else if (primarySlot) {
      merged.push({ ...primarySlot });
    } else {
      merged.push({ ...def });
    }
  }

  return {
    items: merged,
    updatedAt: primary.updatedAt || new Date().toISOString(),
    hadConfiguredSource: configuredOnes.length > 0,
  };
}

export function readConvenienceShortcutsSync(
  group: 'pc' | 'tablet',
  defaults = group === 'pc' ? DEFAULT_CONVENIENCE_PC : DEFAULT_CONVENIENCE_TABLET
): ConvenienceShortcut[] {
  if (group === 'pc') {
    return sanitizeConvenienceShortcuts(safeReadLocalJson<unknown>(CONVENIENCE_PC_KEY), defaults);
  }
  const v2Raw = safeReadLocalJson<unknown>(CONVENIENCE_TABLET_V2_KEY);
  const legacyRaw = safeReadLocalJson<unknown>(CONVENIENCE_TABLET_KEY);
  return mergeShortcutSnapshots(
    [
      { raw: v2Raw, sourcePriority: 2 },
      { raw: legacyRaw, sourcePriority: 1 },
    ],
    defaults
  ).items;
}

export async function saveConvenienceShortcuts(
  group: 'pc' | 'tablet',
  list: ConvenienceShortcut[],
  options?: { nativePlugin?: NativeTabletAppLauncherPlugin | null }
): Promise<ConvenienceShortcut[]> {
  const defaults = group === 'pc' ? DEFAULT_CONVENIENCE_PC : DEFAULT_CONVENIENCE_TABLET;
  const sanitized = sanitizeConvenienceShortcuts(list, defaults);
  const nowIso = new Date().toISOString();

  if (group === 'pc') {
    safeWriteLocalJson(CONVENIENCE_PC_KEY, sanitized);
    emitDiaryEvent('omnis-convenience-updated', { group, list: sanitized });
    if (hasIndexedDb()) {
      await saveAppState({ conveniencePc: sanitized }).catch(() => {});
    }
    return sanitized;
  }

  const snapshot: ConvenienceShortcutSnapshot = {
    version: 2,
    updatedAt: nowIso,
    items: sanitized,
  };

  safeWriteLocalJson(CONVENIENCE_TABLET_KEY, sanitized);
  safeWriteLocalJson(CONVENIENCE_TABLET_V2_KEY, snapshot);
  emitDiaryEvent('omnis-convenience-updated', { group, list: sanitized, updatedAt: nowIso });

  const tasks: Promise<unknown>[] = [];
  if (hasIndexedDb()) {
    tasks.push(
      writeIdbAppData(CONVENIENCE_TABLET_IDB_KEY, snapshot).catch(() => {}),
      saveAppState({ convenienceTablet: sanitized }).catch(() => {})
    );
  }
  tasks.push(
    saveNativeTabletShortcuts(JSON.stringify(snapshot), options?.nativePlugin).catch(() => false)
  );
  await Promise.all(tasks);
  return sanitized;
}

export async function hydrateConvenienceStorage(
  savedAppState?: {
    conveniencePc?: unknown;
    convenienceTablet?: unknown;
  } | null,
  options?: { nativePlugin?: NativeTabletAppLauncherPlugin | null }
): Promise<{ pc: ConvenienceShortcut[]; tablet: ConvenienceShortcut[] }> {
  const pcLocal = safeReadLocalJson<unknown>(CONVENIENCE_PC_KEY);
  const tabletLocalLegacy = safeReadLocalJson<unknown>(CONVENIENCE_TABLET_KEY);
  const tabletLocalV2 = safeReadLocalJson<unknown>(CONVENIENCE_TABLET_V2_KEY);

  let resolvedAppState = savedAppState;
  let tabletIdbV2: unknown = null;

  if (hasIndexedDb()) {
    const [dedicatedV2, loadedState] = await Promise.all([
      readIdbAppData<unknown>(CONVENIENCE_TABLET_IDB_KEY).catch(() => null),
      resolvedAppState === undefined ? loadAppState().catch(() => null) : Promise.resolve(resolvedAppState),
    ]);
    tabletIdbV2 = dedicatedV2;
    resolvedAppState = loadedState;
  }

  let nativeRaw: unknown = null;
  const nativeJson = await loadNativeTabletShortcuts(options?.nativePlugin).catch(() => null);
  if (nativeJson) {
    try {
      nativeRaw = JSON.parse(nativeJson);
    } catch {
      nativeRaw = null;
    }
  }

  const pcResolved = mergeShortcutSnapshots(
    [
      { raw: resolvedAppState?.conveniencePc, sourcePriority: 2 },
      { raw: pcLocal, sourcePriority: 1 },
    ],
    DEFAULT_CONVENIENCE_PC
  ).items;

  const tabletMerged = mergeShortcutSnapshots(
    [
      { raw: nativeRaw, sourcePriority: 5 },
      { raw: tabletIdbV2, sourcePriority: 4 },
      { raw: tabletLocalV2, sourcePriority: 3 },
      { raw: resolvedAppState?.convenienceTablet, sourcePriority: 2 },
      { raw: tabletLocalLegacy, sourcePriority: 1 },
    ],
    DEFAULT_CONVENIENCE_TABLET
  );
  const tabletResolved = tabletMerged.items;
  const snapshot: ConvenienceShortcutSnapshot = {
    version: 2,
    updatedAt: tabletMerged.updatedAt || new Date().toISOString(),
    items: tabletResolved,
  };

  safeWriteLocalJson(CONVENIENCE_PC_KEY, pcResolved);
  safeWriteLocalJson(CONVENIENCE_TABLET_KEY, tabletResolved);
  safeWriteLocalJson(CONVENIENCE_TABLET_V2_KEY, snapshot);

  const syncTasks: Promise<unknown>[] = [];
  if (hasIndexedDb()) {
    const patch: Record<string, unknown> = {};
    if (!resolvedAppState?.conveniencePc && pcLocal) patch.conveniencePc = pcResolved;
    if (tabletMerged.hadConfiguredSource) {
      patch.convenienceTablet = tabletResolved;
      syncTasks.push(writeIdbAppData(CONVENIENCE_TABLET_IDB_KEY, snapshot).catch(() => {}));
    }
    if (Object.keys(patch).length > 0) {
      syncTasks.push(saveAppState(patch).catch(() => {}));
    }
  }
  if (tabletMerged.hadConfiguredSource) {
    syncTasks.push(
      saveNativeTabletShortcuts(JSON.stringify(snapshot), options?.nativePlugin).catch(() => false)
    );
  }
  if (syncTasks.length > 0) {
    await Promise.all(syncTasks);
  }

  emitDiaryEvent('omnis-convenience-updated', { hydrated: true, tablet: tabletResolved });
  return { pc: pcResolved, tablet: tabletResolved };
}

export function resetDiaryMemoryCacheForTests(): void {
  diaryMemoryCache = null;
  clearCrossPlatformMemoryCache();
}

export function ensureDiaryEntriesContainer(raw: unknown): { entries: unknown[] } {
  let data: unknown = raw;
  if (typeof data === 'string') {
    const trimmed = data.trim();
    if (!trimmed) return { entries: [] };
    try {
      data = JSON.parse(trimmed);
    } catch {
      return { entries: [] };
    }
  }

  if (Array.isArray(data)) {
    return { entries: data };
  }

  if (data && typeof data === 'object') {
    const rec = data as Record<string, unknown>;
    const candidateKeys = ['entries', 'diaryEntries', 'schedules', 'items', 'list', 'records'] as const;
    for (const key of candidateKeys) {
      if (Array.isArray(rec[key])) {
        return { entries: rec[key] as unknown[] };
      }
    }

    if (rec.data !== undefined) {
      if (Array.isArray(rec.data)) {
        return { entries: rec.data };
      }
      if (rec.data && typeof rec.data === 'object') {
        const dataRec = rec.data as Record<string, unknown>;
        for (const subKey of ['entries', 'diaryEntries', 'schedules', 'items', 'list', 'records', 'diary_entries_v1']) {
          if (Array.isArray(dataRec[subKey])) {
            return { entries: dataRec[subKey] as unknown[] };
          }
        }
        if (dataRec.localStorage && typeof dataRec.localStorage === 'object') {
          const lsRec = dataRec.localStorage as Record<string, unknown>;
          for (const lsKey of [DIARY_STORAGE_KEY, 'omnis_diary_entries_v1']) {
            if (typeof lsRec[lsKey] === 'string') {
              const nested = ensureDiaryEntriesContainer(lsRec[lsKey]);
              if (nested.entries.length > 0) return nested;
            }
          }
        }
      }
    }

    // Legacy date-keyed map: { "2026-11-24": [ ... ] }
    const dateEntries: unknown[] = [];
    for (const [k, v] of Object.entries(rec)) {
      if (/^\d{4}[-./]\d{1,2}[-./]\d{1,2}$/.test(k)) {
        if (Array.isArray(v)) {
          for (const item of v) {
            if (item && typeof item === 'object') {
              dateEntries.push({ date: k, ...(item as Record<string, unknown>) });
            }
          }
        } else if (v && typeof v === 'object') {
          dateEntries.push({ date: k, ...(v as Record<string, unknown>) });
        }
      }
    }
    if (dateEntries.length > 0) {
      return { entries: dateEntries };
    }

    // Single legacy entry object wrapped into an array
    if (
      typeof rec.title === 'string' ||
      typeof rec.content === 'string' ||
      typeof rec.summary === 'string' ||
      typeof rec.name === 'string'
    ) {
      return { entries: [rec] };
    }

    // Required field ('entries') missing -> initialize to empty array
    return { entries: [] };
  }

  return { entries: [] };
}

export function extractAndSanitizeDiaryEntries(raw: unknown): DiaryEntry[] {
  try {
    const normalized = ensureDiaryEntriesContainer(raw);
    const entries = Array.isArray(normalized.entries) ? normalized.entries : [];
    return sanitizeDiaryEntries(entries);
  } catch {
    return [];
  }
}

