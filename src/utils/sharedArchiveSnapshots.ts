import {getStoredCharacters, hydrateCharacterStorage, persistCharacterRecords, type CharacterRecord} from './characterArchiveStorage';
import {DriveFileNotFoundError, downloadDriveBackupFileContent, listDriveJsonFiles, resolveDriveFolderPath, uploadBackupJsonMultipart} from './googleDriveClient';
import {deleteImage, getImage, saveImage} from './imageStorage';
import {runWithoutBackupDirtyNotification} from './localBackupEvents';
import {blobToDataUrlSafe, dataUrlToBlobSafe} from './localBackupStorage';

const PATH = ['매직토끼의 두근두근 데이터', '사이버토끼 OS'];
const PREFIX = 'CyberRabbit_Archive_';
const SNAPSHOT_NAME = /^CyberRabbit_Archive_\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z_[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}\.json$/i;
const CHARACTERS = 'omnis_characters_list_v2';
const INITIALIZED = 'omnis_characters_initialized_v2';
const COVER_IMAGES = ['index_hero_image', 'world_main_image'];
const KEYS = new Set([
  CHARACTERS, INITIALIZED,
  'omnis_index_hero_image', 'omnis_world_setting_image', 'omnis_lore_categories',
  'omnis_multiverse_dimensions_v1', 'omnis_world_planets', 'omnis_world_setting_records_v1',
  'omnis_unclassified_scraps', 'omnis_story_library_items', 'omnis_story_setting_notes',
  'omnis_story_writing_chapters', 'omnis_ai_workspace_world', 'omnis_ai_workspace_substory',
]);
const PROFILE_PREFIXES = ['omnis_profile_document_', 'omnis_subtabs_'];
const PREFIXES = ['omnis_lore_items_', ...PROFILE_PREFIXES];

export function isSharedArchiveKey(key: string): boolean {
  return KEYS.has(key) || PREFIXES.some(prefix => key.startsWith(prefix));
}

function localEntries(): Record<string, string> {
  const entries: Record<string, string> = {};
  for (let i = 0; i < localStorage.length; i++) {
    const key = localStorage.key(i);
    if (!key || !isSharedArchiveKey(key)) continue;
    const value = localStorage.getItem(key);
    if (value !== null) entries[key] = value;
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

type ArchiveData = {records: Record<string, string>; images: Record<string, string>};
export type ArchiveSnapshot = {format: 'cyberrabbit-shared-archive-v1'; id: string; savedAt: string; data: ArchiveData};

function filename(snapshot: Pick<ArchiveSnapshot, 'id' | 'savedAt'>): string {
  return `${PREFIX}${snapshot.savedAt}_${snapshot.id}.json`;
}

function stringMap(value: unknown): value is Record<string, string> {
  return Boolean(value && typeof value === 'object' && !Array.isArray(value)
    && Object.values(value).every(item => typeof item === 'string'));
}

function readCharacters(entries: Record<string, string>): CharacterRecord[] {
  const parsed: unknown = JSON.parse(entries[CHARACTERS] ?? '[]');
  if (!Array.isArray(parsed) || parsed.some(item => !item || typeof item.id !== 'string' || typeof item.name !== 'string')) {
    throw new Error('아카이브 캐릭터 데이터 형식이 올바르지 않아요.');
  }
  return parsed;
}

function decodeSnapshot(raw: string, name: string): ArchiveSnapshot | null {
  try {
    const snapshot = JSON.parse(raw) as ArchiveSnapshot;
    if (snapshot?.format !== 'cyberrabbit-shared-archive-v1' ||
        typeof snapshot.id !== 'string' || !SNAPSHOT_NAME.test(name) ||
        typeof snapshot.savedAt !== 'string' || new Date(snapshot.savedAt).toISOString() !== snapshot.savedAt ||
        filename(snapshot) !== name || !stringMap(snapshot.data?.records) || !stringMap(snapshot.data?.images)) return null;
    const {records, images} = snapshot.data;
    if (!Object.keys(records).every(isSharedArchiveKey)) return null;
    for (const [key, value] of Object.entries(records)) {
      if (key === INITIALIZED || key === 'omnis_index_hero_image' || key === 'omnis_world_setting_image') continue;
      const parsed: unknown = JSON.parse(value);
      const objectKey = key.startsWith('omnis_profile_document_') || key.startsWith('omnis_subtabs_') || key.startsWith('omnis_ai_workspace_');
      if (objectKey ? (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) : !Array.isArray(parsed)) return null;
    }
    readCharacters(records);
    const allowed = imageKeys(records);
    for (const [id, value] of Object.entries(images)) {
      if (!allowed.has(id) || !value.startsWith('data:')) return null;
      dataUrlToBlobSafe(value);
    }
    return snapshot;
  } catch {
    return null;
  }
}

export async function appendSharedArchiveSnapshot(token: string): Promise<ArchiveSnapshot> {
  const characters = getStoredCharacters();
  const records = localEntries();
  const characterIds = new Set(characters.map(character => character.id));
  for (const key of Object.keys(records)) {
    const prefix = PROFILE_PREFIXES.find(value => key.startsWith(value));
    if (prefix && !characterIds.has(key.slice(prefix.length))) delete records[key];
  }
  records[CHARACTERS] = JSON.stringify(characters);
  const snapshot: ArchiveSnapshot = {
    format: 'cyberrabbit-shared-archive-v1', id: crypto.randomUUID(),
    savedAt: new Date().toISOString(), data: {records, images: {}},
  };
  for (const id of imageKeys(records)) {
    const blob = await getImage(id);
    if (blob) snapshot.data.images[id] = await blobToDataUrlSafe(blob);
  }
  if (!decodeSnapshot(JSON.stringify(snapshot), filename(snapshot))) throw new Error('저장할 아카이브 데이터 형식이 올바르지 않아요.');
  const folderId = await resolveDriveFolderPath(token, PATH, true);
  if (!folderId) throw new Error('아카이브 공유 폴더를 찾을 수 없어요.');
  await uploadBackupJsonMultipart({accessToken: token, folderId, fileName: filename(snapshot), jsonContent: JSON.stringify(snapshot)});
  return snapshot;
}

export async function readLatestSharedArchiveSnapshot(token: string): Promise<ArchiveSnapshot | null> {
  const folder = await resolveDriveFolderPath(token, PATH, false);
  if (!folder) return null;
  const files = await listDriveJsonFiles(token, folder, PREFIX);
  for (const file of files.filter(file => SNAPSHOT_NAME.test(file.name))
    .sort((a, b) => b.name.localeCompare(a.name) || b.id.localeCompare(a.id))) {
    try {
      const snapshot = decodeSnapshot(await downloadDriveBackupFileContent(token, file.id), file.name);
      if (snapshot) return snapshot;
    } catch (error) {
      if (!(error instanceof DriveFileNotFoundError)) throw error;
    }
  }
  return null;
}

function replaceRecords(records: Record<string, string>) {
  for (const key of Object.keys(localEntries())) {
    if (!(key in records)) localStorage.removeItem(key);
  }
  for (const [key, value] of Object.entries(records)) localStorage.setItem(key, value);
}

export async function applySharedArchiveSnapshot(snapshot: ArchiveSnapshot): Promise<void> {
  const {records, images} = snapshot.data;
  const nextCharacters = readCharacters(records);
  const previousCharacters = getStoredCharacters();
  const previousRecords = localEntries();
  const nextRecords = {...records, [CHARACTERS]: JSON.stringify(nextCharacters), [INITIALIZED]: 'true'};
  const nextBlobs = new Map(Object.entries(images).map(([id, url]) => [id, dataUrlToBlobSafe(url)]));
  const affectedImages = new Set([...imageKeys(previousRecords), ...imageKeys(nextRecords)]);
  const previousBlobs = new Map(await Promise.all(
    Array.from(affectedImages, async id => [id, await getImage(id)] as const)
  ));
  await runWithoutBackupDirtyNotification(async () => {
    try {
      for (const id of affectedImages) {
        const blob = nextBlobs.get(id);
        if (blob) await saveImage(id, blob);
        else if (previousBlobs.get(id)) await deleteImage(id);
      }
      await persistCharacterRecords(nextCharacters);
      replaceRecords(nextRecords);
      await hydrateCharacterStorage();
    } catch (error) {
      for (const [id, blob] of previousBlobs) {
        if (blob) await saveImage(id, blob);
        else if (nextBlobs.has(id)) await deleteImage(id);
      }
      await persistCharacterRecords(previousCharacters);
      replaceRecords(previousRecords);
      await hydrateCharacterStorage();
      throw error;
    }
  });
}
