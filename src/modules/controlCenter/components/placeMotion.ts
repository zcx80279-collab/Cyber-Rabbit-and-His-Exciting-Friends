import type { OfficeCharacterId } from './VillageSprite.tsx';

export type PlaceId = 'mailbox' | 'board' | 'plant' | 'bookshelf' | 'sofa' | 'center_circle';

export type PlaceSpot = { x: number; y: number };

export const PLACE_SPOTS: Record<PlaceId, readonly PlaceSpot[]> = {
  mailbox: [{ x: 10, y: 74 }],
  board: [{ x: 14, y: 60 }],
  plant: [{ x: 39, y: 58 }],
  bookshelf: [{ x: 90, y: 71 }],
  sofa: [{ x: 79, y: 80 }],
  center_circle: [
    { x: 45, y: 78 },
    { x: 55, y: 78 },
  ],
};

// 2차 장소 모션 포즈 매핑 (맞는 포즈가 없는 캐릭터·장소는 비워 두고 해당 장소로 보내지 않는다)
export const CHARACTER_PLACE_POSES: Record<OfficeCharacterId, Partial<Record<PlaceId, string>>> = {
  tosuni: { board: '04', sofa: '05', center_circle: '12' },
  gemini: { mailbox: '07', board: '10', plant: '09', sofa: '05', center_circle: '12' },
  gemini_work: { mailbox: '15', board: '10', bookshelf: '03', sofa: '05', center_circle: '12' },
  claude: { board: '04', sofa: '05', center_circle: '12' },
  antigravity: { board: '14', center_circle: '08' },
  muse: { mailbox: '01', board: '08', plant: '03', bookshelf: '10', sofa: '05', center_circle: '12' },
  gpt: { board: '21', bookshelf: '02', center_circle: '12' },
};

export const PLACE_ANIMATION_CLASS: Record<PlaceId, string> = {
  mailbox: 'cc-pose-place-tilt',
  board: 'cc-pose-place-tilt',
  plant: 'cc-pose-place-tilt',
  bookshelf: 'cc-pose-place-bounce',
  sofa: 'cc-pose-place-tilt',
  center_circle: 'cc-pose-place-bicker',
};

const FOLDER_BY_CHAR: Record<OfficeCharacterId, string> = {
  tosuni: 'tosuni',
  gemini: 'gemini',
  gemini_work: 'gemini-work',
  claude: 'claude',
  antigravity: 'antigravity',
  muse: 'muse',
  gpt: 'gpt',
};

export function getPlacePoseUrl(id: OfficeCharacterId, placeId: PlaceId): string | null {
  const pose = CHARACTER_PLACE_POSES[id]?.[placeId];
  if (!pose) return null;
  const folder = FOLDER_BY_CHAR[id];
  return `/assets/dev-village/illustrations/${folder}/${folder}-${pose}.webp`;
}

export interface PlaceReservation {
  placeId: PlaceId;
  slotIndex: number;
  spot: PlaceSpot;
  arrived: boolean;
  playUntil: number;
  partnerId?: OfficeCharacterId;
}

export const MAX_CONCURRENT_MOVING = 2;
export const PLACE_PLAY_MS = 7000;

export function getAvailablePlacesForCharacter(
  id: OfficeCharacterId,
  occupiedPlaces: Set<PlaceId>
): PlaceId[] {
  const poses = CHARACTER_PLACE_POSES[id];
  return (Object.keys(poses) as PlaceId[]).filter(
    (placeId) => placeId !== 'center_circle' && !occupiedPlaces.has(placeId) && Boolean(poses[placeId])
  );
}
