import {getStoredCharacters, replaceStoredCharactersFromSnapshot, type CharacterRecord} from './characterArchiveStorage';
import {initImageDB} from './imageStorage';
import {runWithoutBackupDirtyNotification} from './localBackupEvents';
import {readSharedState, updateSharedState} from './sharedStorageConfig';
import {blobToDataUrlSafe, dataUrlToBlobSafe} from './localBackupStorage';

export const ARCHIVE_MANUSCRIPT_KEY = 'omnis_story_writing_chapters';
const MANUSCRIPT_DRAFT_STATE = 'archive-manuscript-draft';
type DraftBase = {value: string | null};
let draftBase: DraftBase | null | undefined;
let draftQueue: Promise<unknown> = Promise.resolve();
let draftWriteDepth = 0;

export function isSharedArchiveNotificationSuppressed(): boolean {
  return draftWriteDepth > 0;
}

export function withoutSharedArchiveNotification<T>(write: () => T): T {
  draftWriteDepth++;
  try {
    const result = write();
    if (result && typeof (result as {finally?: unknown}).finally === 'function') {
      return (result as unknown as Promise<unknown>).finally(() => {
        draftWriteDepth = Math.max(0, draftWriteDepth - 1);
      }) as unknown as T;
    }
    draftWriteDepth = Math.max(0, draftWriteDepth - 1);
    return result;
  } catch (error) {
    draftWriteDepth = Math.max(0, draftWriteDepth - 1);
    throw error;
  }
}

function trackDraft(work: () => Promise<unknown>) {
  draftQueue = draftQueue.then(work).catch(error => console.warn('Archive draft checkpoint:', error));
}

export function rememberArchiveManuscriptDraft() {
  if (draftBase) return;
  const prior = {value: localStorage.getItem(ARCHIVE_MANUSCRIPT_KEY)};
  draftBase = prior;
  trackDraft(async () => {
    const saved = await updateSharedState<DraftBase>(MANUSCRIPT_DRAFT_STATE, previous => previous ?? prior);
    if (draftBase === prior) draftBase = saved;
  });
}

export function finishArchiveManuscriptDraft() {
  draftBase = null;
  trackDraft(() => updateSharedState<null>(MANUSCRIPT_DRAFT_STATE, () => null));
}

const SCRAPS = 'omnis_unclassified_scraps';
const CHARACTERS = 'omnis_characters_list_v2';
const COVER_IMAGES = ['index_hero_image', 'world_main_image'];
const KEYS = new Set([
  CHARACTERS,
  'omnis_index_hero_image', 'omnis_world_setting_image', 'omnis_lore_categories',
  'omnis_multiverse_dimensions_v1', 'omnis_world_planets', 'omnis_world_setting_records_v1',
  SCRAPS, 'omnis_story_library_items', 'omnis_story_setting_notes',
  ARCHIVE_MANUSCRIPT_KEY,
]);
const PROFILE_PREFIXES = ['omnis_profile_document_', 'omnis_subtabs_'];
const PREFIXES = ['omnis_lore_items_', ...PROFILE_PREFIXES];

const EXCLUDED_OS_DIARY_KEYS = new Set([
  'omnis_diary_entries_v1',
  'omnis_diary_selected_date_v1',
  'diary_entries_v1',
  'diary_canvas_pages',
  'CyberRabbitOsDiary',
]);

/**
 * Strictly excludes OS internal diary data from Ravi / shared work backups.
 */
export function isExcludedOsDiaryKey(key: string): boolean {
  if (!key || typeof key !== 'string') return true;
  if (EXCLUDED_OS_DIARY_KEYS.has(key)) return true;
  return /(^|[_.-])diary($|[_.-])|os_diary|osdiary/i.test(key);
}

export function isSharedArchiveKey(key: string): boolean {
  if (isExcludedOsDiaryKey(key)) return false;
  if (key.startsWith('omnis_lore_items_migrated_')) return false;
  return KEYS.has(key) || PREFIXES.some(prefix => key.startsWith(prefix));
}

function archiveScraps(raw: string | null): string {
  const all: unknown = JSON.parse(raw ?? '[]');
  if (!Array.isArray(all)) throw new Error('스크랩의 형식을 확인해 주세요.');
  return JSON.stringify(all.filter(item => Array.isArray(item?.tags) && item.tags.includes('#아카이브')));
}

export function isSharedArchiveCommit(key: string, before: string | null, after: string | null): boolean {
  if (!isSharedArchiveKey(key) || key === CHARACTERS) return false;
  if (key !== SCRAPS) return true;
  try { return archiveScraps(before) !== archiveScraps(after); }
  catch { return false; }
}

function localEntries(): Record<string, string> {
  const entries: Record<string, string> = {};
  for (let i = 0; i < localStorage.length; i++) {
    const key = localStorage.key(i);
    if (!key || !isSharedArchiveKey(key)) continue;
    const value = localStorage.getItem(key);
    if (value !== null) entries[key] = key === SCRAPS ? archiveScraps(value) : value;
  }
  return entries;
}

function imageKeys(entries: Record<string, string>): Set<string> {
  const ids = new Set(COVER_IMAGES);
  const visit = (value: unknown) => {
    if (typeof value === 'string' && /^idb:\/\/(?:char_|img_)/.test(value)) ids.add(value.slice(6));
    else if (value && typeof value === 'object') Object.values(value).forEach(visit);
  };
  for (const value of Object.values(entries)) {
    try { visit(JSON.parse(value)); } catch {}
  }
  return ids;
}

export function isSharedArchiveImage(id: string): boolean {
  return imageKeys(localEntries()).has(id);
}

export type ArchiveData = {records: Record<string, string>; images: Record<string, string>};

export async function collectSharedArchive(includeDraft = false): Promise<ArchiveData> {
  const characters = getStoredCharacters();
  const records = localEntries();
  if (!includeDraft) {
    await draftQueue;
    const beforeDraft = draftBase === undefined
      ? await readSharedState<DraftBase>(MANUSCRIPT_DRAFT_STATE) : draftBase;
    if (beforeDraft?.value != null) records[ARCHIVE_MANUSCRIPT_KEY] = beforeDraft.value;
    else if (beforeDraft) delete records[ARCHIVE_MANUSCRIPT_KEY];
  }
  const characterIds = new Set(characters.map(character => character.id));
  for (const key of Object.keys(records)) {
    const prefix = PROFILE_PREFIXES.find(value => key.startsWith(value));
    if (prefix && !characterIds.has(key.slice(prefix.length))) delete records[key];
  }
  records[CHARACTERS] = JSON.stringify(characters);
  for (const [key, raw] of Object.entries(records)) {
    if (key === 'omnis_index_hero_image' || key === 'omnis_world_setting_image') continue;
    const parsed: unknown = JSON.parse(raw);
    if (PROFILE_PREFIXES.some(prefix => key.startsWith(prefix))
      ? (!parsed || typeof parsed !== 'object' || Array.isArray(parsed))
      : !Array.isArray(parsed)) throw new Error(`아카이브 자료의 형식을 확인해 주세요: ${key}`);
  }
  const db = await initImageDB();
  const blobs = await new Promise<Map<string, Blob>>((resolve, reject) => {
    const transaction = db.transaction('images', 'readonly');
    const store = transaction.objectStore('images');
    const found = new Map<string, Blob>();
    for (const id of imageKeys(records)) {
      const request = store.get(id);
      request.onsuccess = () => {
        if (request.result instanceof Blob) found.set(id, request.result);
        else if (!COVER_IMAGES.includes(id)) transaction.abort();
      };
    }
    transaction.oncomplete = () => resolve(found);
    transaction.onabort = () => reject(transaction.error ?? new Error('아카이브 첨부 이미지가 누락되었어요.'));
  });
  const images = Object.fromEntries(await Promise.all(
    Array.from(blobs, async ([id, blob]) => [id, await blobToDataUrlSafe(blob)])
  ));
  return {records, images};
}

export async function applySharedArchiveSnapshot(data: unknown): Promise<void> {
  if (!data || typeof data !== 'object' || Array.isArray(data)) {
    throw new Error('공동 아카이브 데이터의 형식이 올바르지 않아요.');
  }
  const candidate = data as Partial<ArchiveData>;
  if (!candidate.records || typeof candidate.records !== 'object' || Array.isArray(candidate.records)) {
    throw new Error('공동 아카이브의 기록 목록이 누락되었어요.');
  }
  if (!candidate.images || typeof candidate.images !== 'object' || Array.isArray(candidate.images)) {
    throw new Error('공동 아카이브의 이미지 목록이 누락되었어요.');
  }

  const sanitizedRecords: Record<string, string> = {};
  for (const [key, raw] of Object.entries(candidate.records)) {
    if (!isSharedArchiveKey(key) || typeof raw !== 'string') {
      throw new Error(`허용되지 않거나 손상된 아카이브 항목이에요: ${key}`);
    }
    if (key !== 'omnis_index_hero_image' && key !== 'omnis_world_setting_image') {
      const parsed: unknown = JSON.parse(raw);
      if (
        PROFILE_PREFIXES.some(prefix => key.startsWith(prefix))
          ? !parsed || typeof parsed !== 'object' || Array.isArray(parsed)
          : !Array.isArray(parsed)
      ) {
        throw new Error(`아카이브 자료의 형식을 확인해 주세요: ${key}`);
      }
    }
    sanitizedRecords[key] = raw;
  }

  const decodedImages = new Map<string, Blob>();
  for (const [id, dataUrl] of Object.entries(candidate.images)) {
    if (typeof dataUrl !== 'string' || (!COVER_IMAGES.includes(id) && !/^(?:char_|img_)/.test(id))) {
      throw new Error(`올바르지 않은 아카이브 이미지 항목이에요: ${id}`);
    }
    decodedImages.set(id, dataUrlToBlobSafe(dataUrl));
  }

  const parsedCharacters: CharacterRecord[] = sanitizedRecords[CHARACTERS]
    ? (JSON.parse(sanitizedRecords[CHARACTERS]) as CharacterRecord[])
    : [];

  const remoteArchiveScraps: unknown[] = sanitizedRecords[SCRAPS]
    ? (JSON.parse(sanitizedRecords[SCRAPS]) as unknown[]).filter(
        (item: any) => Array.isArray(item?.tags) && item.tags.includes('#아카이브')
      )
    : [];

  let existingNonArchiveScraps: unknown[] = [];
  try {
    const existingRaw = localStorage.getItem(SCRAPS);
    if (existingRaw) {
      const parsedExisting: unknown = JSON.parse(existingRaw);
      if (Array.isArray(parsedExisting)) {
        existingNonArchiveScraps = parsedExisting.filter(
          (item: any) => !Array.isArray(item?.tags) || !item.tags.includes('#아카이브')
        );
      }
    }
  } catch {
    existingNonArchiveScraps = [];
  }

  await withoutSharedArchiveNotification(() =>
    runWithoutBackupDirtyNotification(async () => {
      const imageDb = await initImageDB();
      await new Promise<void>((resolve, reject) => {
        const tx = imageDb.transaction('images', 'readwrite');
        const store = tx.objectStore('images');
        for (const [id, blob] of decodedImages) {
          store.put(blob, id);
        }
        for (const coverId of COVER_IMAGES) {
          if (!decodedImages.has(coverId)) {
            store.delete(coverId);
          }
        }
        tx.oncomplete = () => resolve();
        tx.onerror = tx.onabort = () =>
          reject(tx.error ?? new Error('아카이브 이미지를 저장소에 반영하지 못했어요.'));
      });

      const existingArchiveKeys: string[] = [];
      for (let i = 0; i < localStorage.length; i++) {
        const key = localStorage.key(i);
        if (key && isSharedArchiveKey(key) && key !== CHARACTERS && key !== SCRAPS) {
          existingArchiveKeys.push(key);
        }
      }
      for (const key of existingArchiveKeys) {
        if (!(key in sanitizedRecords)) {
          localStorage.removeItem(key);
        }
      }
      for (const [key, value] of Object.entries(sanitizedRecords)) {
        if (key === CHARACTERS || key === SCRAPS) continue;
        localStorage.setItem(key, value);
      }

      const mergedScraps = [...remoteArchiveScraps, ...existingNonArchiveScraps];
      if (mergedScraps.length > 0 || SCRAPS in sanitizedRecords || localStorage.getItem(SCRAPS) !== null) {
        localStorage.setItem(SCRAPS, JSON.stringify(mergedScraps));
      }

      await replaceStoredCharactersFromSnapshot(parsedCharacters);
      finishArchiveManuscriptDraft();
    })
  );

  if (typeof window !== 'undefined') {
    window.dispatchEvent(new Event('omnis-ai-data-changed'));
    window.dispatchEvent(new Event('omnis-scraps-changed'));
    window.dispatchEvent(new CustomEvent('omnis_character_image_changed', {detail: {source: 'shared-archive'}}));
  }
}
