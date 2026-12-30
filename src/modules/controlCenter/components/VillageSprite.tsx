import { memo, useEffect, useRef, useState } from 'react';
import type { AIServiceId } from '../types/controlCenter.ts';
import {
  MAX_CONCURRENT_MOVING,
  PLACE_ANIMATION_CLASS,
  PLACE_PLAY_MS,
  PLACE_SPOTS,
  getAvailablePlacesForCharacter,
  getPlacePoseUrl,
  type PlaceId,
  type PlaceReservation,
} from './placeMotion.ts';

const ILLUSTRATION_DIR = '/assets/dev-village/illustrations';

export type VillagePhase = 'idle' | 'working' | 'awaiting_ack' | 'error';

export type OfficeCharacterId = AIServiceId | 'muse';

export type IllustrationPoseKind = 'idle' | 'working' | 'awaiting_ack' | 'error' | 'celebrate';

export interface PixelCharacterItem {
  id: OfficeCharacterId;
  name: string;
  phase: VillagePhase;
  statusLabel: string;
  statusTone: string;
  speechBubble?: string | null;
}

const CHARACTER_FOLDER: Record<OfficeCharacterId, string> = {
  tosuni: 'tosuni',
  gemini: 'gemini',
  gemini_work: 'gemini-work',
  claude: 'claude',
  antigravity: 'antigravity',
  muse: 'muse',
  gpt: 'gpt',
};

// 1차 구현 포즈 매핑 (안 A: 기존 5개 상태 연결, '고민' 보류)
export const CHARACTER_POSE_MAP: Record<OfficeCharacterId, Record<IllustrationPoseKind, string>> = {
  tosuni: { idle: '17', working: '16', awaiting_ack: '02', error: '09', celebrate: '06' },
  gemini: { idle: '17', working: '08', awaiting_ack: '01', error: '22', celebrate: '06' },
  gemini_work: { idle: '17', working: '13', awaiting_ack: '01', error: '16', celebrate: '06' },
  claude: { idle: '17', working: '15', awaiting_ack: '02', error: '22', celebrate: '06' },
  antigravity: { idle: '17', working: '15', awaiting_ack: '09', error: '22', celebrate: '24' },
  muse: { idle: '16', working: '13', awaiting_ack: '02', error: '07', celebrate: '06' },
  gpt: { idle: '17', working: '13', awaiting_ack: '15', error: '05', celebrate: '06' },
};

const POSE_ANIMATION_CLASS: Record<IllustrationPoseKind, string> = {
  idle: '',
  working: 'cc-pose-working',
  awaiting_ack: 'cc-pose-alert',
  error: 'cc-pose-error',
  celebrate: 'cc-pose-celebrate',
};

export function resolvePoseKind(phase: VillagePhase, isCelebrating: boolean): IllustrationPoseKind {
  if (isCelebrating) return 'celebrate';
  if (phase === 'working') return 'working';
  if (phase === 'awaiting_ack') return 'awaiting_ack';
  if (phase === 'error') return 'error';
  return 'idle';
}

export function getIllustrationPoseUrl(id: OfficeCharacterId, poseKind: IllustrationPoseKind): string {
  const folder = CHARACTER_FOLDER[id];
  const poseNumber = CHARACTER_POSE_MAP[id][poseKind];
  return `${ILLUSTRATION_DIR}/${folder}/${folder}-${poseNumber}.webp`;
}

// 자리 좌표는 1600x900 배경 기준 % (x = 가로 중심, y = 발끝).
type Spot = { x: number; y: number };

// 일할 때: 창가 쪽 자기 자리로 간다. 왼쪽부터 토순이·제미나이·클로드·안티·제미나이 워크·지피티.
const DESK_SPOTS: Partial<Record<AIServiceId, Spot>> = {
  tosuni: { x: 24, y: 61 },
  gemini: { x: 34, y: 66 },
  claude: { x: 44, y: 61 },
  antigravity: { x: 54, y: 66 },
  gemini_work: { x: 64, y: 61 },
  gpt: { x: 74, y: 66 },
};

// 쉴 때: 가운데 원·라운지·책장·우체통 근처에 자리한다.
const REST_SPOTS: Partial<Record<AIServiceId, Spot>> = {
  tosuni: { x: 50, y: 80 },
  gemini: { x: 83, y: 74 },
  claude: { x: 92, y: 85 },
  antigravity: { x: 38, y: 84 },
  gemini_work: { x: 74, y: 86 },
  gpt: { x: 16, y: 78 },
};

// Muse(알림 담당): 기존 6명의 자리·동선과 겹치지 않는 휴식 자리, 가벼운 산책 자리, 알림 시 앞으로 나오는 자리.
export const MUSE_REST_SPOT: Spot = { x: 27, y: 76 };
export const MUSE_STROLL_SPOTS: readonly Spot[] = [
  MUSE_REST_SPOT,
  { x: 31, y: 74 },
  { x: 24, y: 78 },
];
export const MUSE_ALERT_SPOT: Spot = { x: 50, y: 70 };

type Mode = 'typing' | 'read' | 'alert';

interface CharState {
  pos: Spot;
  mode: Mode;
  celebrateUntil: number;
  place: PlaceReservation | null;
  nextPlaceAt: number;
}

const TICK_MS = 120; // 약 8fps. 이동 중일 때만 좌표를 갱신해 CPU 부담을 줄인다.
const STEP_PX = 15; // 한 틱에 이동하는 거리(1600x900 기준 px)
const MUSE_STROLL_TICKS = 125; // 약 15초마다 한 번씩만 가볍게 자리 이동 (계속 흔들리는 모션 없음)

export function targetFor(
  id: OfficeCharacterId,
  phase: VillagePhase,
  tick = 0,
  reduced = false
): { spot: Spot | null; mode: Mode } {
  if (id === 'muse') {
    if (phase === 'awaiting_ack' || phase === 'error') {
      return { spot: MUSE_ALERT_SPOT, mode: 'alert' };
    }
    const spot = reduced
      ? MUSE_REST_SPOT
      : MUSE_STROLL_SPOTS[Math.floor(tick / MUSE_STROLL_TICKS) % MUSE_STROLL_SPOTS.length];
    return { spot, mode: 'read' };
  }
  if (phase === 'working') return { spot: DESK_SPOTS[id] ?? null, mode: 'typing' };
  if (phase === 'awaiting_ack' || phase === 'error') return { spot: null, mode: 'alert' };
  return { spot: REST_SPOTS[id] ?? null, mode: 'read' };
}

function initialState(items: PixelCharacterItem[]): Record<string, CharState> {
  const state: Record<string, CharState> = {};
  const now = Date.now();
  items.forEach((item, idx) => {
    const { spot, mode } = targetFor(item.id, item.phase);
    const fallbackSpot = item.id === 'muse' ? MUSE_REST_SPOT : (REST_SPOTS[item.id] ?? { x: 50, y: 80 });
    state[item.id] = {
      pos: spot ?? fallbackSpot,
      mode,
      celebrateUntil: 0,
      place: null,
      nextPlaceAt: now + 1200 + idx * 2400,
    };
  });
  return state;
}

function isAtSpot(pos: Spot, spot: Spot | null): boolean {
  if (!spot) return true;
  return Math.abs(spot.x - pos.x) <= 0.05 && Math.abs(spot.y - pos.y) <= 0.05;
}

/**
 * 중앙통제실 일러스트 캐릭터 층.
 * 상태가 바뀌면 목표 자리로 이동하고, 상태에 맞는 일러스트 포즈와 CSS transform 모션을 표시한다.
 * 쉬는 캐릭터는 빈 장소를 예약해 놀다가 돌아온다(동시 이동 최대 2명).
 */
export const PixelOfficeLayer = memo(function PixelOfficeLayer({
  items,
  onOpen,
}: {
  items: PixelCharacterItem[];
  onOpen: (id: OfficeCharacterId) => void;
}) {
  const [chars, setChars] = useState<Record<string, CharState>>(() => initialState(items));
  const itemsRef = useRef(items);
  itemsRef.current = items;
  const tickRef = useRef(0);

  useEffect(() => {
    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const timer = window.setInterval(() => {
      if (document.visibilityState !== 'visible') return;
      tickRef.current += 1;
      const tick = tickRef.current;
      const now = Date.now();
      setChars((prev) => {
        let changed = false;
        const next: Record<string, CharState> = { ...prev };
        const currentItems = itemsRef.current;

        // 1단계: 새 캐릭터 초기화 + 비-idle 상태 또는 reduced-motion 시 장소 예약 즉시 해제
        for (let idx = 0; idx < currentItems.length; idx += 1) {
          const item = currentItems[idx];
          if (!next[item.id]) {
            next[item.id] = initialState([item])[item.id];
            next[item.id].nextPlaceAt = now + 1200 + idx * 2400;
            changed = true;
          }
          const cur = next[item.id];
          if ((item.phase !== 'idle' || reduced) && cur.place) {
            const partnerId = cur.place.partnerId;
            next[item.id] = { ...cur, place: null, nextPlaceAt: now + 8000 };
            changed = true;
            if (partnerId && next[partnerId]?.place?.placeId === 'center_circle') {
              next[partnerId] = { ...next[partnerId], place: null, nextPlaceAt: now + 8000 };
            }
          }
        }

        // 2단계: 현재 이동 중인 인원 수 계산 (동시 이동 최대 2명 제한)
        let movingCount = 0;
        const occupiedPlaces = new Set<PlaceId>();
        for (const item of currentItems) {
          const cur = next[item.id];
          const base = targetFor(item.id, item.phase, tick, reduced);
          const targetSpot = item.phase === 'idle' && cur.place ? cur.place.spot : base.spot;
          if (!isAtSpot(cur.pos, targetSpot)) {
            movingCount += 1;
          }
          if (cur.place) {
            occupiedPlaces.add(cur.place.placeId);
          }
        }

        // 3단계: 쉬는(idle) 캐릭터의 장소 예약 (동시 이동 2명 미만일 때만 출발)
        if (!reduced && movingCount < MAX_CONCURRENT_MOVING) {
          // 중앙 원형 마크는 2명이 동시에 모일 수 있고 현재 이동 인원이 0명일 때만 예약
          if (!occupiedPlaces.has('center_circle') && movingCount === 0) {
            const readyPair = currentItems.filter((item) => {
              const cur = next[item.id];
              const base = targetFor(item.id, item.phase, tick, reduced);
              return (
                item.phase === 'idle' &&
                !cur.place &&
                cur.celebrateUntil === 0 &&
                now >= cur.nextPlaceAt &&
                isAtSpot(cur.pos, base.spot)
              );
            });
            if (readyPair.length >= 2 && Math.random() < 0.35) {
              const [a, b] = readyPair;
              const [spotA, spotB] = PLACE_SPOTS.center_circle;
              next[a.id] = {
                ...next[a.id],
                place: { placeId: 'center_circle', slotIndex: 0, spot: spotA, arrived: false, playUntil: 0, partnerId: b.id },
              };
              next[b.id] = {
                ...next[b.id],
                place: { placeId: 'center_circle', slotIndex: 1, spot: spotB, arrived: false, playUntil: 0, partnerId: a.id },
              };
              occupiedPlaces.add('center_circle');
              movingCount += 2;
              changed = true;
            }
          }

          if (movingCount < MAX_CONCURRENT_MOVING) {
            for (const item of currentItems) {
              if (movingCount >= MAX_CONCURRENT_MOVING) break;
              const cur = next[item.id];
              const base = targetFor(item.id, item.phase, tick, reduced);
              if (
                item.phase === 'idle' &&
                !cur.place &&
                cur.celebrateUntil === 0 &&
                now >= cur.nextPlaceAt &&
                isAtSpot(cur.pos, base.spot)
              ) {
                const candidates = getAvailablePlacesForCharacter(item.id, occupiedPlaces);
                if (candidates.length > 0) {
                  const chosen = candidates[Math.floor(Math.random() * candidates.length)];
                  const spot = PLACE_SPOTS[chosen][0];
                  next[item.id] = {
                    ...cur,
                    place: { placeId: chosen, slotIndex: 0, spot, arrived: false, playUntil: 0 },
                  };
                  occupiedPlaces.add(chosen);
                  movingCount += 1;
                  changed = true;
                }
              }
            }
          }
        }

        // 4단계: 이동 · 도착 · 놀기 종료 처리
        for (const item of currentItems) {
          const cur = next[item.id];
          const { spot: baseSpot, mode } = targetFor(item.id, item.phase, tick, reduced);
          let { pos, celebrateUntil, place, nextPlaceAt } = cur;

          // 일을 마치고 쉬러 가기 전, 잠깐 축하 포즈를 표시한다.
          if (cur.mode === 'typing' && mode === 'read' && baseSpot) {
            celebrateUntil = now + 1200;
          } else if (celebrateUntil > 0 && now >= celebrateUntil) {
            celebrateUntil = 0;
          }

          const targetSpot = item.phase === 'idle' && place ? place.spot : baseSpot;

          if (targetSpot && !isAtSpot(pos, targetSpot)) {
            if (reduced) {
              pos = targetSpot;
            } else if (now >= celebrateUntil) {
              const dxPx = (targetSpot.x - pos.x) * 16;
              const dyPx = (targetSpot.y - pos.y) * 9;
              const dist = Math.hypot(dxPx, dyPx);
              const step = Math.min(STEP_PX, dist);
              pos = {
                x: pos.x + ((dxPx / dist) * step) / 16,
                y: pos.y + ((dyPx / dist) * step) / 9,
              };
            }
          } else if (item.phase === 'idle' && place) {
            if (!place.arrived) {
              place = { ...place, arrived: true };
            }
            if (place.placeId === 'center_circle') {
              const partner = place.partnerId ? next[place.partnerId] : undefined;
              const partnerArrived = Boolean(partner?.place?.placeId === 'center_circle' && partner.place.arrived);
              if (partnerArrived && place.playUntil === 0) {
                place = { ...place, playUntil: now + PLACE_PLAY_MS };
              }
            } else if (place.playUntil === 0) {
              place = { ...place, playUntil: now + PLACE_PLAY_MS };
            }

            if (place.playUntil > 0 && now >= place.playUntil) {
              place = null;
              nextPlaceAt = now + 9000 + Math.floor(Math.random() * 9000);
            }
          }

          if (
            pos.x !== cur.pos.x ||
            pos.y !== cur.pos.y ||
            mode !== cur.mode ||
            celebrateUntil !== cur.celebrateUntil ||
            place !== cur.place ||
            nextPlaceAt !== cur.nextPlaceAt
          ) {
            changed = true;
            next[item.id] = { pos, mode, celebrateUntil, place, nextPlaceAt };
          }
        }
        return changed ? next : prev;
      });
    }, TICK_MS);
    return () => window.clearInterval(timer);
  }, []);

  const now = Date.now();

  return (
    <div className="pointer-events-none absolute inset-0 isolate z-10">
      {items.map((item, idx) => {
        const char = chars[item.id];
        if (!char) return null;
        const { pos, celebrateUntil, place } = char;
        const dy = Math.max(0, pos.y - 55);
        // 제미나이 워크는 기존 크기(10.2 + dy*0.14)%를 유지하고, 나머지 6명은 (12.6 + dy*0.17)%로 확대한다.
        const widthPct = item.id === 'gemini_work' ? 10.2 + dy * 0.14 : 12.6 + dy * 0.17;
        const alert = item.phase === 'awaiting_ack' || item.phase === 'error';
        const isCelebrating = celebrateUntil > now;
        const poseKind = resolvePoseKind(item.phase, isCelebrating);

        const partner = place?.partnerId ? chars[place.partnerId] : undefined;
        const isAtPlace = Boolean(
          item.phase === 'idle' &&
            place &&
            place.arrived &&
            (place.placeId !== 'center_circle' ||
              (partner?.place?.placeId === 'center_circle' && partner.place.arrived))
        );

        const placeUrl = isAtPlace && place ? getPlacePoseUrl(item.id, place.placeId) : null;
        const poseUrl = placeUrl ?? getIllustrationPoseUrl(item.id, poseKind);
        const animClass = isAtPlace && place ? PLACE_ANIMATION_CLASS[place.placeId] : POSE_ANIMATION_CLASS[poseKind];
        return (
          <button
            key={item.id}
            type="button"
            onClick={() => onOpen(item.id)}
            style={{
              left: `${pos.x - widthPct / 2}%`,
              top: `${pos.y - widthPct * (16 / 9)}%`,
              width: `${widthPct}%`,
              aspectRatio: '1 / 1',
              zIndex: alert && item.id === 'muse' ? Math.round(pos.y * 10) + 50 : Math.round(pos.y * 10),
            }}
            className="group pointer-events-auto absolute focus:outline-none cursor-pointer"
          >
            <img
              src={poseUrl}
              alt={item.name}
              draggable={false}
              data-phase={item.phase}
              data-pose={isAtPlace && place ? `place:${place.placeId}` : poseKind}
              style={{ animationDelay: `${idx * 170}ms` }}
              className={`pointer-events-none absolute inset-0 h-full w-full select-none object-contain ${animClass}`}
            />
            {item.phase === 'working' && (
              <span className="pointer-events-none absolute left-1/2 top-[6%] h-2 w-2 -translate-x-1/2 rounded-full bg-emerald-400 shadow-[0_0_6px_rgba(52,211,153,0.9)]" />
            )}
            {alert && (
              <span
                className={`pointer-events-none absolute left-1/2 top-[2%] flex h-6 w-6 -translate-x-1/2 items-center justify-center rounded-full text-sm font-black shadow ring-2 ring-white/80 ${
                  item.phase === 'error' ? 'bg-rose-600 text-white' : 'bg-amber-400 text-slate-950'
                }`}
              >
                !
              </span>
            )}
            {alert && item.speechBubble && (
              <span
                role="status"
                className={`pointer-events-none absolute bottom-[102%] left-1/2 -translate-x-1/2 whitespace-nowrap rounded-xl px-2.5 py-1 text-[11px] font-bold shadow-lg ring-2 ${
                  item.phase === 'error'
                    ? 'bg-rose-50 text-rose-950 ring-rose-400'
                    : 'bg-amber-50 text-slate-950 ring-amber-400'
                }`}
              >
                {item.speechBubble}
              </span>
            )}
            <span className={`pointer-events-none absolute bottom-full left-1/2 -translate-x-1/2 whitespace-nowrap rounded-full px-2 py-0.5 text-[10px] font-semibold shadow opacity-0 transition-opacity duration-150 group-hover:opacity-100 ${item.statusTone}`}>
              {item.statusLabel}
            </span>
            <span className="pointer-events-none absolute left-1/2 top-full -translate-x-1/2 whitespace-nowrap rounded bg-slate-950/85 px-2 py-0.5 text-[11px] font-medium text-cyan-100 ring-1 ring-cyan-500/40 opacity-0 transition-opacity duration-150 group-hover:opacity-100">
              {item.name}
            </span>
          </button>
        );
      })}
    </div>
  );
});

