import { initDB } from './idbStorage';
import { saveImage, deleteImage, persistImageToIdb, dataUrlToBlob } from './imageStorage';
import { notifyLocalBackupDataChanged } from './localBackupEvents';

export type CharacterCategory = 'MAIN' | 'SUB' | 'ETC' | 'UNCLASSIFIED';

export interface CharacterRecord {
  id: string;
  name: string;
  title?: string;
  description?: string;
  category: CharacterCategory;
  isPrivate: boolean;
  role: string;
  image: string; // Now acts as an identifier/key for IndexedDB or base64 fallback
  status?: string;
  race?: string;
  age?: string;
  affiliation?: string;
  origin?: string;
  tags: string[];
  quote?: string;
  personality?: string;
  idCode?: string;
  version?: string;
  syncRate?: string;
  createdAt?: string;
}

export const CATEGORY_LABELS: Record<CharacterCategory, string> = {
  MAIN: '메인 캐릭터',
  SUB: '서브 캐릭터',
  ETC: '기타 / 외전',
  UNCLASSIFIED: '미분류',
};

const STORAGE_KEY_CHARACTERS = 'omnis_characters_list_v2';
const STORAGE_KEY_INITIALIZED = 'omnis_characters_initialized_v2';

export const INITIAL_DEFAULT_CHARACTERS: CharacterRecord[] = [
  {
    id: 'siriana',
    name: '시리아나 (SIRIANA)',
    title: 'ELITE RUNNER',
    category: 'MAIN',
    isPrivate: false,
    role: '러너 / 테크웨어',
    image: '/assets/aistudio/1793230512950_1__1__1d7eec28.png',
    status: '활성',
    tags: ['#라임헤어', '#보라눈동자', '#토끼귀', '#테크웨어'],
    quote: '“방화벽 너머의 세계는 생각보다 조용해. 네온 그린 시그널만 놓치지 마—내가 길을 열어줄 테니까.”',
    personality: '침착하고 직관적인 판단력을 지닌 독립 넷러너(Runner). 평소에는 군더더기 없는 간결하고 쿨한 반말 위주의 구어체를 사용하지만, 신뢰하는 파트너 앞에서는 은근한 장난기와 다정한 여유를 내비친다.',
    idCode: 'CHR-01 // SIRIANA',
    version: 'WHITE TECHWEAR VER.',
    syncRate: '99.8%',
  },
  {
    id: 'jade',
    name: '제이드 (JADE)',
    title: '빙결 넷러너',
    category: 'SUB',
    isPrivate: false,
    role: '사이버 스페셜리스트 / 프로스트',
    image: '/assets/aistudio/1793250877272_856726df.png',
    status: '활성',
    tags: ['#민트헤어', '#서브캐릭터', '#빙결넷러너', '#방탄파카'],
    quote: '“네트워크의 온도가 영하로 떨어질 때, 가장 순수한 데이터가 얼어붙어 결정이 돼.”',
    personality: '냉정하고 분석적이지만 팀원들의 안전에 민감한 서브 오퍼레이터. 데이터 구조 해석의 달인.',
    idCode: 'CHR-02 // JADE',
    version: 'FROST HOOD VER.',
    syncRate: '98.5%',
  },
  {
    id: 'sakune',
    name: '사쿠네 (SAKUNE)',
    title: '블라썸 위버',
    category: 'ETC',
    isPrivate: false,
    role: '블라썸 위버 / 외전',
    image: '/assets/aistudio/1793230512950_1__1__1d7eec28.png',
    status: '활성',
    tags: ['#핑크헤어', '#외전캐릭터', '#신호증폭사', '#벚꽃기어'],
    quote: '“흐드러지는 꽃잎 사이로 숨겨둔 시크릿 패킷, 찾을 수 있을까?”',
    personality: '장난기 가득하고 화사한 성격. 심층 네트워크에 숨겨진 비밀 아카이브를 탐색하는 스카우트.',
    idCode: 'CHR-03 // SAKUNE',
    version: 'PINK BLOSSOM VER.',
    syncRate: '97.2%',
  },
];

let inMemoryCharacters: CharacterRecord[] | null = null;
let characterRevision = 0;

export const hydrateCharacterStorage = async (): Promise<void> => {
  const revision = characterRevision;
  const db = await initDB();
  const stored = await new Promise<unknown>((resolve, reject) => {
    const tx = db.transaction('appData', 'readonly');
    const req = tx.objectStore('appData').get('character_records');
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
  if (revision !== characterRevision || !Array.isArray(stored)) return;
  inMemoryCharacters = stored;
  try {
    localStorage.setItem(STORAGE_KEY_CHARACTERS, JSON.stringify(stored));
    localStorage.setItem(STORAGE_KEY_INITIALIZED, 'true');
  } catch {}
  window.dispatchEvent(new Event('omnis_characters_changed'));
};

export const persistCharacterRecords = async (records: CharacterRecord[]): Promise<void> => {
  const db = await initDB();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction('appData', 'readwrite');
    tx.objectStore('appData').put(records, 'character_records');
    tx.oncomplete = () => {
      notifyLocalBackupDataChanged('idb:character_records');
      resolve();
    };
    tx.onerror = tx.onabort = () => reject(tx.error || new Error('캐릭터 저장에 실패했어요.'));
  });
};

export const replaceStoredCharactersFromSnapshot = async (
  characters: CharacterRecord[]
): Promise<CharacterRecord[]> => {
  const seenIds = new Set<string>();
  const sanitized = (Array.isArray(characters) ? characters : []).map((c, index) => {
    let charId = c?.id && typeof c.id === 'string' ? c.id.trim() : `char_${Date.now()}_${index}`;
    if (seenIds.has(charId)) {
      charId = `${charId}_dup_${index}_${Math.random().toString(36).substring(2, 6)}`;
    }
    seenIds.add(charId);
    return {
      ...c,
      id: charId,
      name: String(c?.name || '이름 없음'),
      role: String(c?.role || ''),
      tags: Array.isArray(c?.tags) ? c.tags.map(String) : [],
    };
  });

  inMemoryCharacters = sanitized;
  characterRevision++;
  try {
    localStorage.setItem(STORAGE_KEY_CHARACTERS, JSON.stringify(sanitized));
    localStorage.setItem(STORAGE_KEY_INITIALIZED, 'true');
  } catch (error) {
    console.warn('Character local cache full; using IndexedDB:', error);
  }
  await persistCharacterRecords(sanitized);
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('omnis_characters_changed', { detail: sanitized }));
  }
  return sanitized;
};

export const blobToDataUrl = (blob: Blob): Promise<string> => {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result as string);
    reader.onerror = () => reject(reader.error || new Error('이미지 읽기에 실패했어요.'));
    reader.readAsDataURL(blob);
  });
};

export { dataUrlToBlob };

export const getStoredCharacters = (): CharacterRecord[] => {
  if (inMemoryCharacters !== null) {
    return inMemoryCharacters;
  }

  try {
    const isInitialized = localStorage.getItem(STORAGE_KEY_INITIALIZED);
    if (isInitialized === 'true') {
      const saved = localStorage.getItem(STORAGE_KEY_CHARACTERS);
      if (saved !== null) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed)) {
          const seenIds = new Set<string>();
          const sanitized: CharacterRecord[] = [];
          let needsResave = false;

          parsed.forEach((item: any, index: number) => {
            if (!item || typeof item !== 'object') return;
            let charId = typeof item.id === 'string' && item.id.trim() ? item.id.trim() : `char_${Date.now()}_${index}`;
            if (seenIds.has(charId)) {
              charId = `${charId}_dup_${index}_${Math.random().toString(36).substring(2, 6)}`;
              needsResave = true;
            }
            seenIds.add(charId);
            sanitized.push({ ...item, id: charId, name: String(item.name || '이름 없음'), role: String(item.role || ''), tags: Array.isArray(item.tags) ? item.tags.map(String) : [] });
          });

          inMemoryCharacters = sanitized;
          if (needsResave) {
            localStorage.setItem(STORAGE_KEY_CHARACTERS, JSON.stringify(sanitized));
          }
          return sanitized;
        }
      }
      inMemoryCharacters = [];
      return [];
    }

    // First time initialization
    const initialList = [...INITIAL_DEFAULT_CHARACTERS];
    inMemoryCharacters = initialList;
    localStorage.setItem(STORAGE_KEY_CHARACTERS, JSON.stringify(initialList));
    localStorage.setItem(STORAGE_KEY_INITIALIZED, 'true');
    return initialList;
  } catch (err) {
    console.warn('[Storage] Error loading characters, using fallback defaults:', err);
    inMemoryCharacters = INITIAL_DEFAULT_CHARACTERS;
    return INITIAL_DEFAULT_CHARACTERS;
  }
};

export const saveStoredCharacters = (characters: CharacterRecord[]): void => {
  const seenIds = new Set<string>();
  const sanitized = characters.map((c, index) => {
    let charId = c.id && typeof c.id === 'string' ? c.id.trim() : `char_${Date.now()}_${index}`;
    if (seenIds.has(charId)) {
      charId = `${charId}_dup_${index}_${Math.random().toString(36).substring(2, 6)}`;
    }
    seenIds.add(charId);
    return { ...c, id: charId };
  });

  inMemoryCharacters = sanitized;
  characterRevision++;
  try {
    localStorage.setItem(STORAGE_KEY_CHARACTERS, JSON.stringify(sanitized));
    localStorage.setItem(STORAGE_KEY_INITIALIZED, 'true');
  } catch (error) { console.warn('Character local cache full; using IndexedDB:', error); }
  void persistCharacterRecords(sanitized).catch(error => {
    window.dispatchEvent(new CustomEvent('omnis-save-error', {detail: error.message}));
  });

  window.dispatchEvent(
    new CustomEvent('omnis_characters_changed', { detail: sanitized })
  );
};

export const getCharacterById = (id: string): CharacterRecord | undefined => {
  const characters = getStoredCharacters();
  return characters.find((c) => c.id === id);
};

export const updateCharacterImageInStorage = async (
  id: string,
  imageUrl: string
): Promise<void> => {
  try {
    const characters = getStoredCharacters();
    const prevChar = characters.find((c) => c.id === id);
    const prevImageRef = prevChar?.image;
    const persistedUrl = await persistImageToIdb(imageUrl, `char_${id}`);
    const updated = characters.map((c) =>
      c.id === id ? { ...c, image: persistedUrl } : c
    );
    saveStoredCharacters(updated);

    if (
      prevImageRef &&
      prevImageRef !== persistedUrl &&
      prevImageRef.startsWith('idb://') &&
      !updated.some((c) => c.image === prevImageRef)
    ) {
      await deleteImage(prevImageRef.slice(6)).catch(() => {});
    }

    window.dispatchEvent(
      new CustomEvent('omnis_character_image_changed', { detail: { id } })
    );
  } catch (err) {
    console.warn('[Storage] Failed to update character image:', err);
  }
};

export const updateCharacterCategoryInStorage = (
  id: string,
  category: CharacterCategory
): void => {
  const characters = getStoredCharacters();
  const updated = characters.map((c) =>
    c.id === id ? { ...c, category } : c
  );
  saveStoredCharacters(updated);
};

export const updateCharacterPrivacyInStorage = (
  id: string,
  isPrivate: boolean
): void => {
  const characters = getStoredCharacters();
  const updated = characters.map((c) =>
    c.id === id ? { ...c, isPrivate } : c
  );
  saveStoredCharacters(updated);
};

export const updateCharacterInStorage = (
  id: string,
  updates: Partial<CharacterRecord>
): void => {
  const characters = getStoredCharacters();
  const updated = characters.map((c) =>
    c.id === id ? { ...c, ...updates } : c
  );
  saveStoredCharacters(updated);
};

export const deleteCharacterFromStorage = async (id: string): Promise<void> => {
  const characters = getStoredCharacters();
  const charToDelete = characters.find(c => c.id === id);
  if (charToDelete && charToDelete.image.startsWith('idb://')) {
    const imageKey = charToDelete.image.replace('idb://', '');
    await deleteImage(imageKey);
  }
  
  const updated = getStoredCharacters().filter((c) => c.id !== id);
  saveStoredCharacters(updated);
};

export const createCharacterInStorage = async (
  newChar: Omit<CharacterRecord, 'id'> & { id?: string }
): Promise<CharacterRecord> => {
  const id = newChar.id || `char_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`;
  let finalImage = newChar.image;
  
  if (finalImage.startsWith('data:image/')) {
    const blob = dataUrlToBlob(finalImage);
    const imageKey = `img_${id}_${Date.now()}`;
    await saveImage(imageKey, blob);
    finalImage = `idb://${imageKey}`;
  }

  const record: CharacterRecord = {
    ...newChar,
    image: finalImage,
    id,
    createdAt: new Date().toISOString(),
  };
  const updated = [...getStoredCharacters(), record];
  saveStoredCharacters(updated);
  return record;
};

export const compressImageFile = async (
  file: File,
  maxWidth: number,
  maxHeight: number,
  quality: number
): Promise<string | null> => {
  return new Promise((resolve) => {
    const reader = new FileReader();
    reader.onload = (e) => {
      const img = new Image();
      img.onload = () => {
        const canvas = document.createElement('canvas');
        let width = img.width;
        let height = img.height;

        if (width > height) {
          if (width > maxWidth) {
            height *= maxWidth / width;
            width = maxWidth;
          }
        } else {
          if (height > maxHeight) {
            width *= maxHeight / height;
            height = maxHeight;
          }
        }

        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext('2d');
        if (ctx) {
          ctx.drawImage(img, 0, 0, width, height);
          resolve(canvas.toDataURL('image/jpeg', quality));
        } else {
          resolve(null);
        }
      };
      img.src = e.target?.result as string;
    };
    reader.readAsDataURL(file);
  });
};
