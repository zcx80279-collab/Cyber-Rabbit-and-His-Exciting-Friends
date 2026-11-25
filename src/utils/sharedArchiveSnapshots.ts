import {getStoredCharacters} from './characterArchiveStorage';
import {initImageDB} from './imageStorage';
import {readSharedState, updateSharedState} from './sharedStorageConfig';
import {blobToDataUrlSafe} from './localBackupStorage';

export const ARCHIVE_MANUSCRIPT_KEY = 'omnis_story_writing_chapters';
const MANUSCRIPT_DRAFT_STATE = 'archive-manuscript-draft';
type DraftBase = {value: string | null};
let draftBase: DraftBase | null | undefined;
let draftQueue: Promise<unknown> = Promise.resolve();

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

function isSharedArchiveKey(key: string): boolean {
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
