import { initDB, loadAppState, saveAppState } from './idbStorage';
import {
  clearCrossPlatformMemoryCache,
  hasIndexedDb,
  readIdbAppData,
  safeReadLocalJson,
  safeWriteLocalJson,
  writeIdbAppData,
} from './crossPlatformStorage';
import {
  DIARY_CALENDAR_SYNC_FILE_NAME,
  downloadGoogleDriveBackup,
  findDriveFileByName,
} from './googleDriveBackup';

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

export interface DiaryCalendarSyncMeta {
  source: 'google-drive' | 'local' | 'none';
  autoSyncDrive: boolean;
  fileName: string;
  syncedAt: string | null;
  itemCount: number;
  driveFileId?: string;
  lastError?: string | null;
}

export interface ConvenienceShortcut {
  name: string;
  target: string;
}

export interface ConvenienceDriveLink {
  id?: string;
  name: string;
  url?: string;
}

export const DIARY_STORAGE_KEY = 'omnis_diary_entries_v1';
export const DIARY_IDB_KEY = 'diary_entries_v1';
export const DIARY_CALENDAR_SYNC_META_KEY = 'omnis_diary_calendar_sync_meta_v1';
export const DIARY_CALENDAR_LOCAL_HANDLE_IDB_KEY = 'diary_calendar_local_handle_v1';

export const CONVENIENCE_PC_KEY = 'omnis_convenience_pc';
export const CONVENIENCE_TABLET_KEY = 'omnis_convenience_tablet';
export const CONVENIENCE_DRIVE_KEY = 'omnis_convenience_drive';

export const DEFAULT_DIARY_CALENDAR_SYNC_META: DiaryCalendarSyncMeta = {
  source: 'none',
  autoSyncDrive: true,
  fileName: DIARY_CALENDAR_SYNC_FILE_NAME,
  syncedAt: null,
  itemCount: 0,
  lastError: null,
};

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
let syncMetaMemoryCache: DiaryCalendarSyncMeta | null = null;
let inFlightDriveCalendarSync: Promise<{
  ok: boolean;
  found: boolean;
  count: number;
  message: string;
  meta: DiaryCalendarSyncMeta;
}> | null = null;

export function formatDiarySyncTime(isoString: string | null | undefined, now = new Date()): string {
  if (!isoString || typeof isoString !== 'string') return '';
  const date = new Date(isoString);
  if (Number.isNaN(date.getTime())) return '';
  const hh = String(date.getHours()).padStart(2, '0');
  const min = String(date.getMinutes()).padStart(2, '0');
  const isSameDay =
    date.getFullYear() === now.getFullYear() &&
    date.getMonth() === now.getMonth() &&
    date.getDate() === now.getDate();
  if (isSameDay) {
    return `오늘 ${hh}:${min}`;
  }
  const mm = String(date.getMonth() + 1).padStart(2, '0');
  const dd = String(date.getDate()).padStart(2, '0');
  return `${mm}.${dd} ${hh}:${min}`;
}

export type CalendarHudTone = 'syncing' | 'ok' | 'error' | 'idle';

export interface CalendarHudState {
  tone: CalendarHudTone;
  statusLabel: string;
  lastSyncedLabel: string;
  detailLabel: string;
}

export function buildCalendarHudState(params: {
  syncing: boolean;
  meta: DiaryCalendarSyncMeta;
  entryCount: number;
  errorMessage?: string | null;
  lastAction?: 'none' | 'manual-success' | 'manual-error';
  now?: Date;
}): CalendarHudState {
  const safeCount = Math.max(0, Math.trunc(Number.isFinite(params.entryCount) ? params.entryCount : 0));
  const formattedTime = formatDiarySyncTime(params.meta.syncedAt, params.now);
  const lastSyncedLabel = formattedTime ? `동기화 ${formattedTime}` : '동기화 기록 없음';
  const detailLabel = `읽기 전용 · ${safeCount}건`;

  if (params.syncing) {
    return {
      tone: 'syncing',
      statusLabel: '동기화 중…',
      lastSyncedLabel,
      detailLabel,
    };
  }

  if (params.errorMessage || params.lastAction === 'manual-error') {
    return {
      tone: 'error',
      statusLabel: safeCount > 0 ? '오류 · 기존 유지' : '동기화 실패',
      lastSyncedLabel,
      detailLabel,
    };
  }

  if (params.lastAction === 'manual-success') {
    return {
      tone: 'ok',
      statusLabel: '최신 동기화',
      lastSyncedLabel,
      detailLabel,
    };
  }

  if (params.meta.syncedAt) {
    return {
      tone: 'ok',
      statusLabel: params.meta.source === 'google-drive' ? 'Drive 연동됨' : '동기화됨',
      lastSyncedLabel,
      detailLabel,
    };
  }

  return {
    tone: 'idle',
    statusLabel: safeCount > 0 ? '로컬 캐시' : '미연동',
    lastSyncedLabel,
    detailLabel,
  };
}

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

/**
 * Parses external diary_calendar_sync.json payloads across array, wrapped-object,
 * or YYYY-MM-DD map formats into normalized read-only calendar summary entries.
 */
export function parseDiaryCalendarSyncJson(raw: unknown): DiaryEntry[] {
  let parsed = raw;
  if (typeof raw === 'string') {
    const trimmed = raw.trim();
    if (!trimmed) return [];
    parsed = JSON.parse(trimmed);
  }
  if (!parsed || typeof parsed !== 'object') {
    throw new Error('유효한 diary_calendar_sync.json 형식이 아닙니다.');
  }

  if (Array.isArray(parsed)) {
    return sanitizeDiaryEntries(parsed);
  }

  const obj = parsed as Record<string, unknown>;
  const arrayCandidateKeys = [
    'entries',
    'items',
    'calendar',
    'summaries',
    'records',
    'data',
    'diaryEntries',
    'events',
  ];
  for (const key of arrayCandidateKeys) {
    if (Array.isArray(obj[key])) {
      return sanitizeDiaryEntries(obj[key]);
    }
  }

  // Date-keyed object: { "2026-11-18": [...] } or { "2026-11-18": { title, summary, ... } }
  const flattened: Array<Record<string, unknown>> = [];
  let matchedDateKeys = 0;
  for (const [key, val] of Object.entries(obj)) {
    if (!/^\d{4}[-./]\d{1,2}[-./]\d{1,2}$/.test(key.trim())) continue;
    matchedDateKeys++;
    if (Array.isArray(val)) {
      for (const sub of val) {
        if (sub && typeof sub === 'object') {
          flattened.push({ date: key, ...(sub as Record<string, unknown>) });
        }
      }
    } else if (val && typeof val === 'object') {
      flattened.push({ date: key, ...(val as Record<string, unknown>) });
    }
  }
  if (matchedDateKeys > 0) {
    return sanitizeDiaryEntries(flattened);
  }

  throw new Error('diary_calendar_sync.json에서 달력 요약 배열을 찾지 못했습니다.');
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
    // Prefer emoji / short glyph if mood starts with a symbol/emoji, otherwise category badge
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

export function sanitizeDiaryCalendarSyncMeta(raw: unknown): DiaryCalendarSyncMeta {
  if (!raw || typeof raw !== 'object') return { ...DEFAULT_DIARY_CALENDAR_SYNC_META };
  const rec = raw as Record<string, unknown>;
  const source: DiaryCalendarSyncMeta['source'] =
    rec.source === 'google-drive' || rec.source === 'local' ? rec.source : 'none';
  return {
    source,
    autoSyncDrive: rec.autoSyncDrive !== false,
    fileName:
      typeof rec.fileName === 'string' && rec.fileName.trim()
        ? rec.fileName.trim()
        : DIARY_CALENDAR_SYNC_FILE_NAME,
    syncedAt: typeof rec.syncedAt === 'string' && rec.syncedAt ? rec.syncedAt : null,
    itemCount: typeof rec.itemCount === 'number' && Number.isFinite(rec.itemCount) ? rec.itemCount : 0,
    driveFileId: typeof rec.driveFileId === 'string' && rec.driveFileId ? rec.driveFileId : undefined,
    lastError: typeof rec.lastError === 'string' ? rec.lastError : null,
  };
}

export function readDiaryCalendarSyncMetaSync(): DiaryCalendarSyncMeta {
  if (syncMetaMemoryCache) return syncMetaMemoryCache;
  const raw = safeReadLocalJson<unknown>(DIARY_CALENDAR_SYNC_META_KEY);
  const meta = sanitizeDiaryCalendarSyncMeta(raw);
  syncMetaMemoryCache = meta;
  return meta;
}

export async function saveDiaryCalendarSyncMeta(
  patch: Partial<DiaryCalendarSyncMeta>
): Promise<DiaryCalendarSyncMeta> {
  const next = sanitizeDiaryCalendarSyncMeta({
    ...readDiaryCalendarSyncMetaSync(),
    ...patch,
  });
  syncMetaMemoryCache = next;
  safeWriteLocalJson(DIARY_CALENDAR_SYNC_META_KEY, next);
  emitDiaryEvent('omnis-diary-updated', { meta: next });
  if (hasIndexedDb()) {
    await saveAppState({ diaryCalendarSyncMeta: next }).catch(() => {});
  }
  return next;
}

export async function applyDiaryCalendarSyncPayload(
  rawJson: unknown,
  metaPatch: Partial<DiaryCalendarSyncMeta>
): Promise<{ entries: DiaryEntry[]; meta: DiaryCalendarSyncMeta }> {
  const entries = parseDiaryCalendarSyncJson(rawJson);
  await saveDiaryEntries(entries);
  const meta = await saveDiaryCalendarSyncMeta({
    fileName: DIARY_CALENDAR_SYNC_FILE_NAME,
    syncedAt: new Date().toISOString(),
    itemCount: entries.length,
    lastError: null,
    ...metaPatch,
  });
  return { entries, meta };
}

export async function syncDiaryCalendarFromDrive(
  accessToken: string
): Promise<{ ok: boolean; found: boolean; count: number; message: string; meta: DiaryCalendarSyncMeta }> {
  if (inFlightDriveCalendarSync) {
    return inFlightDriveCalendarSync;
  }

  const run = (async () => {
    try {
      const file = await findDriveFileByName(accessToken, DIARY_CALENDAR_SYNC_FILE_NAME);
      if (!file) {
        const meta = await saveDiaryCalendarSyncMeta({
          lastError: `Google Drive에서 ${DIARY_CALENDAR_SYNC_FILE_NAME} 파일을 찾지 못했어요.`,
        });
        return {
          ok: false,
          found: false,
          count: 0,
          message: `Google Drive에서 ${DIARY_CALENDAR_SYNC_FILE_NAME} 파일을 찾지 못했어요. 다이어리 앱에서 Google Drive 백업을 먼저 실행해 주세요.`,
          meta,
        };
      }

      const blob = await downloadGoogleDriveBackup(accessToken, file.id);
      const text = await blob.text();
      const { entries, meta } = await applyDiaryCalendarSyncPayload(text, {
        source: 'google-drive',
        fileName: file.name || DIARY_CALENDAR_SYNC_FILE_NAME,
        driveFileId: file.id,
      });
      return {
        ok: true,
        found: true,
        count: entries.length,
        message: `Google Drive(${file.name})에서 달력 요약 ${entries.length}건을 불러왔어요.`,
        meta,
      };
    } catch (err: unknown) {
      const errMsg = err instanceof Error ? err.message : String(err);
      const meta = await saveDiaryCalendarSyncMeta({ lastError: errMsg });
      return {
        ok: false,
        found: false,
        count: 0,
        message: `달력 불러오기 실패: ${errMsg}`,
        meta,
      };
    }
  })();

  inFlightDriveCalendarSync = run;
  try {
    return await run;
  } finally {
    if (inFlightDriveCalendarSync === run) {
      inFlightDriveCalendarSync = null;
    }
  }
}

export async function saveLocalCalendarSyncHandle(handle: FileSystemFileHandle): Promise<void> {
  if (!hasIndexedDb()) return;
  const db = await initDB();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction('appData', 'readwrite');
    tx.objectStore('appData').put(handle, DIARY_CALENDAR_LOCAL_HANDLE_IDB_KEY);
    tx.oncomplete = () => resolve();
    tx.onerror = tx.onabort = () => reject(tx.error || new Error('로컬 달력 연동 파일을 저장하지 못했어요.'));
  });
}

export async function loadLocalCalendarSyncHandle(): Promise<FileSystemFileHandle | null> {
  if (!hasIndexedDb()) return null;
  return readIdbAppData<FileSystemFileHandle>(DIARY_CALENDAR_LOCAL_HANDLE_IDB_KEY);
}

export async function syncDiaryCalendarFromLocalHandle(
  handle: FileSystemFileHandle
): Promise<{ ok: boolean; count: number; message: string; meta: DiaryCalendarSyncMeta }> {
  const permHandle = handle as FileSystemFileHandle & {
    queryPermission?: (opts: { mode: string }) => Promise<PermissionState>;
    requestPermission?: (opts: { mode: string }) => Promise<PermissionState>;
  };
  if (typeof permHandle.queryPermission === 'function') {
    let status = await permHandle.queryPermission({ mode: 'read' });
    if (status !== 'granted' && typeof permHandle.requestPermission === 'function') {
      status = await permHandle.requestPermission({ mode: 'read' });
    }
    if (status !== 'granted') {
      throw new Error('지정한 로컬 파일의 읽기 권한이 필요해요. 파일을 다시 지정해 주세요.');
    }
  }
  const file = await handle.getFile();
  const text = await file.text();
  const { entries, meta } = await applyDiaryCalendarSyncPayload(text, {
    source: 'local',
    fileName: file.name || DIARY_CALENDAR_SYNC_FILE_NAME,
    driveFileId: undefined,
  });
  return {
    ok: true,
    count: entries.length,
    message: `로컬 파일(${file.name})에서 달력 요약 ${entries.length}건을 불러왔어요.`,
    meta,
  };
}

export async function syncDiaryCalendarFromFile(
  file: File
): Promise<{ ok: boolean; count: number; message: string; meta: DiaryCalendarSyncMeta }> {
  const text = await file.text();
  const { entries, meta } = await applyDiaryCalendarSyncPayload(text, {
    source: 'local',
    fileName: file.name || DIARY_CALENDAR_SYNC_FILE_NAME,
    driveFileId: undefined,
  });
  return {
    ok: true,
    count: entries.length,
    message: `로컬 파일(${file.name})에서 달력 요약 ${entries.length}건을 불러왔어요.`,
    meta,
  };
}

export async function hydrateDiaryStorage(
  preloadedFromAppState?: unknown,
  preloadedSyncMeta?: unknown
): Promise<DiaryEntry[]> {
  if (preloadedSyncMeta && typeof preloadedSyncMeta === 'object') {
    const preloadedMeta = sanitizeDiaryCalendarSyncMeta(preloadedSyncMeta);
    const localMeta = sanitizeDiaryCalendarSyncMeta(safeReadLocalJson<unknown>(DIARY_CALENDAR_SYNC_META_KEY));
    const resolvedMeta =
      !localMeta.syncedAt || (preloadedMeta.syncedAt && preloadedMeta.syncedAt >= localMeta.syncedAt)
        ? preloadedMeta
        : localMeta;
    syncMetaMemoryCache = resolvedMeta;
    safeWriteLocalJson(DIARY_CALENDAR_SYNC_META_KEY, resolvedMeta);
  }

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
        if (appState?.diaryCalendarSyncMeta) {
          const meta = sanitizeDiaryCalendarSyncMeta(appState.diaryCalendarSyncMeta);
          syncMetaMemoryCache = meta;
          safeWriteLocalJson(DIARY_CALENDAR_SYNC_META_KEY, meta);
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

export function sanitizeConvenienceDrive(raw: unknown): ConvenienceDriveLink | null {
  if (!raw || typeof raw !== 'object') return null;
  const candidate = raw as Record<string, unknown>;
  const name = typeof candidate.name === 'string' ? candidate.name.trim() : '';
  const id = typeof candidate.id === 'string' ? candidate.id.trim() : '';
  const url = typeof candidate.url === 'string' ? candidate.url.trim() : '';

  if (id) {
    const validDriveUrl = url && /^https:\/\/drive\.google\.com\//.test(url) ? url : undefined;
    return {
      id,
      name: name || '내 드라이브',
      ...(validDriveUrl ? { url: validDriveUrl } : {}),
    };
  }
  if (name && url && /^https:\/\/drive\.google\.com\//.test(url)) {
    return { name, url };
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
  syncMetaMemoryCache = null;
  inFlightDriveCalendarSync = null;
  clearCrossPlatformMemoryCache();
}
