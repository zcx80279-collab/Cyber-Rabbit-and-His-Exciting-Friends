import { AI_PROFILE_COUNT, DEFAULT_LIMITS, DEFAULT_MODELS, DEFAULT_SETTINGS, LEGACY_COMMON_GUIDELINES, ROOM_ICON_COUNT } from './defaults.ts';
import type {
  CommunityAi,
  CommunityMessage,
  CommunityProvider,
  CommunityRoom,
  CommunitySettings,
  RoomMember,
} from './types.ts';

/**
 * 방마다 대화 기록을 따로 저장한다(키가 방 id로 갈린다). 한 방의 대화를 읽는 함수는 그 방 id만 받으므로
 * 다른 방 기록이 AI 문맥에 섞일 수 없다. API 키는 여기에 두지 않는다(서버 비밀 저장소).
 */
const SETTINGS_KEY = 'cr-community-settings-v1';
const ROOMS_KEY = 'cr-community-rooms-v1';
const msgKey = (roomId: string) => `cr-community-room-${roomId}-messages-v1`;

type KV = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;
const mem = (): KV => {
  const m = new Map<string, string>();
  return { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => void m.set(k, v), removeItem: (k) => void m.delete(k) };
};
let kv: KV | null = null;
const store = (): KV => (kv ??= typeof localStorage !== 'undefined' ? localStorage : mem());
/** 테스트용: 저장소 교체 */
export function __setStoreForTest(next: KV | null) { kv = next; }

function readJson<T>(key: string, fallback: T): T {
  try {
    const raw = store().getItem(key);
    return raw ? (JSON.parse(raw) as T) : fallback;
  } catch {
    return fallback;
  }
}
function writeJson(key: string, value: unknown) {
  store().setItem(key, JSON.stringify(value));
}

export const newId = (p: string) => `${p}_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 7)}`;

export function loadSettings(): CommunitySettings {
  const s = readJson<Partial<CommunitySettings>>(SETTINGS_KEY, {});
  return {
    commonGuideline:
      s.commonGuideline === undefined || LEGACY_COMMON_GUIDELINES.includes(s.commonGuideline)
        ? DEFAULT_SETTINGS.commonGuideline
        : s.commonGuideline,
    ais: Array.isArray(s.ais) ? s.ais : [],
    limits: { ...DEFAULT_LIMITS, ...(s.limits ?? {}) },
  };
}
export const saveSettings = (s: CommunitySettings) => writeJson(SETTINGS_KEY, s);

export function loadRooms(): CommunityRoom[] {
  const r = readJson<CommunityRoom[]>(ROOMS_KEY, []);
  return Array.isArray(r) ? r : [];
}
export const saveRooms = (rooms: CommunityRoom[]) => writeJson(ROOMS_KEY, rooms);

export function loadMessages(roomId: string): CommunityMessage[] {
  const m = readJson<CommunityMessage[]>(msgKey(roomId), []);
  return Array.isArray(m) ? m : [];
}
export const saveMessages = (roomId: string, msgs: CommunityMessage[]) => writeJson(msgKey(roomId), msgs);

export function createAi(provider: CommunityProvider, name: string, profileIndex: number): CommunityAi {
  return {
    id: newId('ai'),
    name,
    provider,
    model: DEFAULT_MODELS[provider],
    profileIndex: ((profileIndex % AI_PROFILE_COUNT) + AI_PROFILE_COUNT) % AI_PROFILE_COUNT,
    persona: '',
  };
}

/** 새 방은 지금 설정된 AI 전원을 빈 역할로 데리고 시작한다. 역할은 이후 방 설정에서 방별로 바꾼다. */
export function createRoom(
  name: string,
  description: string,
  ais: CommunityAi[],
  random: () => number = Math.random,
): CommunityRoom {
  return {
    id: newId('room'),
    name: name.trim(),
    description: description.trim(),
    iconIndex: Math.floor(random() * ROOM_ICON_COUNT),
    createdAt: Date.now(),
    favorite: false,
    members: ais.map<RoomMember>((a) => ({ aiId: a.id, role: '' })),
    messageCount: 0,
  };
}

export function deleteRoomData(roomId: string) {
  store().removeItem(msgKey(roomId));
}

export const roomIconSrc = (i: number) => `/community/room-icons/icon-${String(i + 1).padStart(2, '0')}.webp`;
export const aiProfileSrc = (i: number) => `/community/ai-profiles/profile-${String(i + 1).padStart(2, '0')}.webp`;
