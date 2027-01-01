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
import {
  INTERACTION_MEETING_SPOT,
  getInteractionArrivalSpots,
  getInteractionDurationMs,
  getInteractionFrameIndex,
  pickInteractionForIdleCharacters,
  type InteractionSequence,
} from './pairInteraction.ts';
import { MotionFrameLoop } from './motionFrames.tsx';

const ASSET_DIR = '/assets/dev-village';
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
  gpt: 'gpt',
  muse: 'muse',
};

// 상태별 동작. 번호가 속한 시트의 세로 한 열(4장)이 차례로 재생된다.
export const CHARACTER_POSE_MAP: Record<OfficeCharacterId, Record<IllustrationPoseKind, string>> = {
  tosuni: { idle: '17', working: '16', awaiting_ack: '02', error: '09', celebrate: '06' },
  gemini: { idle: '17', working: '08', awaiting_ack: '01', error: '22', celebrate: '06' },
  gemini_work: { idle: '17', working: '13', awaiting_ack: '02', error: '16', celebrate: '06' },
  claude: { idle: '17', working: '15', awaiting_ack: '02', error: '22', celebrate: '06' },
  antigravity: { idle: '17', working: '01', awaiting_ack: '03', error: '22', celebrate: '24' },
  gpt: { idle: '17', working: '13', awaiting_ack: '15', error: '04', celebrate: '06' },
  muse: { idle: '02', working: '01', awaiting_ack: '03', error: '05', celebrate: '12' },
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

// 일할 때: 창가 쪽 자기 자리로 간다. 왼쪽부터 토순이·제미나이·클로드·안티·제미나이 워크·지피티·뮤즈.
const DESK_SPOTS: Partial<Record<OfficeCharacterId, Spot>> = {
  tosuni: { x: 24, y: 61 },
  gemini: { x: 34, y: 66 },
  claude: { x: 44, y: 61 },
  antigravity: { x: 54, y: 66 },
  gemini_work: { x: 64, y: 61 },
  gpt: { x: 74, y: 66 },
  muse: { x: 84, y: 61 },
};

// 쉴 때: 가운데 원·라운지·책장·우체통 근처에 자리한다.
const REST_SPOTS: Partial<Record<OfficeCharacterId, Spot>> = {
  tosuni: { x: 50, y: 80 },
  gemini: { x: 83, y: 74 },
  claude: { x: 92, y: 85 },
  antigravity: { x: 38, y: 84 },
  gemini_work: { x: 74, y: 86 },
  gpt: { x: 16, y: 78 },
  muse: { x: 26, y: 82 },
};

type Mode = 'typing' | 'read' | 'alert';

interface CharState {
  pos: Spot;
  mode: Mode;
  celebrateUntil: number;
  place: PlaceReservation | null;
  nextPlaceAt: number;
  /** 걷는 중이면 걷기 그림의 줄(0 앞, 1 뒤, 2 왼쪽, 3 오른쪽), 도착했으면 null */
  walkRow: number | null;
  col: number;
}

const TICK_MS = 120; // 약 8fps. 이동 중일 때만 좌표를 갱신해 CPU 부담을 줄인다.
const STEP_PX = 15; // 한 틱에 이동하는 거리(1600x900 기준 px)

export function targetFor(
  id: OfficeCharacterId,
  phase: VillagePhase,
  _tick = 0,
  _reduced = false
): { spot: Spot | null; mode: Mode } {
  if (phase === 'working') return { spot: DESK_SPOTS[id] ?? null, mode: 'typing' };
  if (phase === 'awaiting_ack' || phase === 'error') return { spot: null, mode: 'alert' };
  return { spot: REST_SPOTS[id] ?? null, mode: 'read' };
}

function initialState(items: PixelCharacterItem[]): Record<string, CharState> {
  const state: Record<string, CharState> = {};
  const now = Date.now();
  items.forEach((item, idx) => {
    const { spot, mode } = targetFor(item.id, item.phase);
    const fallbackSpot = REST_SPOTS[item.id] ?? { x: 50, y: 80 };
    state[item.id] = {
      pos: spot ?? fallbackSpot,
      mode,
      celebrateUntil: 0,
      place: null,
      nextPlaceAt: now + 1200 + idx * 2400,
      walkRow: null,
      col: mode === 'read' ? 2 : 0,
    };
  });
  return state;
}

function isAtSpot(pos: Spot, spot: Spot | null): boolean {
  if (!spot) return true;
  return Math.abs(spot.x - pos.x) <= 0.05 && Math.abs(spot.y - pos.y) <= 0.05;
}

/** 가는 방향에 맞는 걷기 그림의 줄. 거리는 1600x900 화면 기준으로 비교한다. */
export function walkRowFor(dxPx: number, dyPx: number): number {
  if (Math.abs(dxPx) >= Math.abs(dyPx)) return dxPx >= 0 ? 3 : 2;
  return dyPx >= 0 ? 0 : 1;
}

/**
 * 화면에 무엇을 보여줄지 정한다. 걷는 동안에는 작업·장소·상태 모션보다 걷기가 우선이고,
 * 도착한 뒤에만 다음 모션이 시작된다.
 */
export function resolveMotion(walkRow: number | null, atPlace: boolean): 'walk' | 'place' | 'pose' {
  if (walkRow !== null) return 'walk';
  return atPlace ? 'place' : 'pose';
}

// 걷기 그림(4칸x5줄)은 일러스트보다 캐릭터가 조금 크고 발이 낮아, 바뀔 때 튀지 않게 맞춘다.
const WALK_SHEET_STYLE = {
  backgroundSize: '400% 500%',
  transform: 'translateY(-1.8%) scale(0.93)',
  transformOrigin: '50% 98.7%',
} as const;

// 장소 일러스트는 걷기 그림보다 머리가 크게 그려진 캐릭터가 있어, 머리 크기를 걷기 그림에 맞춘다.
export const PLACE_ART_SCALE: Record<OfficeCharacterId, number> = {
  tosuni: 0.98,
  gemini: 0.9,
  gemini_work: 0.9,
  claude: 0.93,
  antigravity: 1,
  gpt: 0.89,
  muse: 0.96,
};

// 3인 합동 그림은 캐릭터가 2인 그림보다 작게 그려져 있어 키운다.
export const INTERACTION_ART_SCALE: Record<string, number> = {
  'trio-selfie': 1.1,
  'trio-muse-goggles-pink': 1.18,
};

/** 발끝(그림 높이의 footRatio 지점)과 가로 중심을 고정한 채 그림만 scale배 한다. CSS 모션의 transform과 겹치지 않는다. */
export function scaledArtStyle(scale: number, footRatio: number) {
  return {
    left: `${(1 - scale) * 50}%`,
    top: `${(1 - scale) * footRatio * 100}%`,
    width: `${scale * 100}%`,
    height: `${scale * 100}%`,
  };
}

/** 사무실 캐릭터 한 명의 칸 너비(%). 아래쪽(앞쪽)에 설수록 커지며 모든 캐릭터가 같은 기준을 쓴다. */
export function characterWidthPct(y: number): number {
  return 12.6 + Math.max(0, y - 55) * 0.17;
}

const walkSheetUrl = (id: OfficeCharacterId) => `${ASSET_DIR}/${id}_pixel.webp`;

interface ActiveInteraction {
  sequence: InteractionSequence;
  spot: Spot;
  arrived: Record<string, boolean>;
  startedAt: number | null;
  playUntil: number;
  frameIndex: number;
}

interface OfficeState {
  chars: Record<string, CharState>;
  interaction: ActiveInteraction | null;
}

/**
 * 중앙통제실 일러스트 캐릭터 층.
 * 상태가 바뀌면 목표 자리로 이동하고, 상태에 맞는 일러스트 포즈와 CSS transform 모션을 표시한다.
 * 쉬는 캐릭터는 빈 장소를 예약해 놀거나, 짝/트리오 상호작용을 위해 중앙 원형 마크로 걸어와 만난 뒤 돌아온다.
 */
export const PixelOfficeLayer = memo(function PixelOfficeLayer({
  items,
  onOpen,
}: {
  items: PixelCharacterItem[];
  onOpen: (id: OfficeCharacterId) => void;
}) {
  const [office, setOffice] = useState<OfficeState>(() => ({
    chars: initialState(items),
    interaction: null,
  }));
  const itemsRef = useRef(items);
  itemsRef.current = items;
  const tickRef = useRef(0);

  // 걷기 그림과 도착 뒤 그림을 미리 불러와, 바뀔 때 빈칸이 보이지 않게 한다.
  const ids = items.map((item) => item.id).join(',');
  useEffect(() => {
    for (const id of ids.split(',').filter(Boolean) as OfficeCharacterId[]) {
      const urls = [
        walkSheetUrl(id),
        ...(['idle', 'working', 'awaiting_ack', 'error', 'celebrate'] as const).map((k) => getIllustrationPoseUrl(id, k)),
      ];
      for (const url of urls) new Image().src = url;
    }
  }, [ids]);

  // 진행 예정인 상호작용 시퀀스의 프레임만 걸어오는 동안 미리 불러온다(저사양·메모리 절약).
  const activeInteractionId = office.interaction?.sequence.id ?? null;
  useEffect(() => {
    if (!office.interaction) return;
    for (const url of office.interaction.sequence.frames) {
      new Image().src = url;
    }
  }, [activeInteractionId]);

  useEffect(() => {
    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const timer = window.setInterval(() => {
      if (document.visibilityState !== 'visible') return;
      tickRef.current += 1;
      const tick = tickRef.current;
      const now = Date.now();
      setOffice((prev) => {
        let changed = false;
        const next: Record<string, CharState> = { ...prev.chars };
        let interaction: ActiveInteraction | null = prev.interaction;
        const currentItems = itemsRef.current;
        const itemById = new Map<string, PixelCharacterItem>(currentItems.map((it) => [it.id, it]));

        // 1단계: 새 캐릭터 초기화 + 비-idle 상태 또는 reduced-motion 시 장소/상호작용 예약 즉시 해제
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

        if (interaction) {
          const invalid =
            reduced ||
            interaction.sequence.participants.some((pid) => {
              const it = itemById.get(pid);
              return !it || it.phase !== 'idle';
            });
          if (invalid) {
            for (const pid of interaction.sequence.participants) {
              if (next[pid]) {
                next[pid] = { ...next[pid], nextPlaceAt: now + 8000 };
              }
            }
            interaction = null;
            changed = true;
          }
        }

        const participantSpotFor = (id: OfficeCharacterId): Spot | null => {
          if (!interaction) return null;
          const idx = interaction.sequence.participants.indexOf(id);
          if (idx < 0) return null;
          const spots = getInteractionArrivalSpots(interaction.sequence.participants.length);
          return spots[idx] ?? interaction.spot;
        };

        // 2단계: 현재 이동 중인 인원 수 계산 (동시 이동 최대 2명 제한, 상호작용은 1짝/1트리오 단독 실행)
        let movingCount = 0;
        const occupiedPlaces = new Set<PlaceId>();
        if (interaction) {
          occupiedPlaces.add('center_circle');
        }
        for (const item of currentItems) {
          const cur = next[item.id];
          const base = targetFor(item.id, item.phase, tick, reduced);
          const interSpot = participantSpotFor(item.id);
          const targetSpot = interSpot ?? (item.phase === 'idle' && cur.place ? cur.place.spot : base.spot);
          if (!isAtSpot(cur.pos, targetSpot)) {
            movingCount += 1;
          }
          if (cur.place) {
            occupiedPlaces.add(cur.place.placeId);
          }
        }

        // 3단계: 쉬는(idle) 캐릭터의 2인·3인 상호작용 또는 단독 장소 예약
        if (!reduced && movingCount < MAX_CONCURRENT_MOVING) {
          // 중앙 원형 마크: 동시 상호작용 1짝만 허용, 다른 이동 인원이 없을 때만 출발
          if (!interaction && !occupiedPlaces.has('center_circle') && movingCount === 0) {
            const readyChars = currentItems.filter((item) => {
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
            if (readyChars.length >= 2 && Math.random() < 0.45) {
              const chosen = pickInteractionForIdleCharacters(readyChars.map((item) => item.id));
              if (chosen) {
                interaction = {
                  sequence: chosen,
                  spot: { ...INTERACTION_MEETING_SPOT },
                  arrived: {},
                  startedAt: null,
                  playUntil: 0,
                  frameIndex: 0,
                };
                occupiedPlaces.add('center_circle');
                movingCount += chosen.participants.length;
                changed = true;
              }
            }
          }

          if (movingCount < MAX_CONCURRENT_MOVING) {
            for (const item of currentItems) {
              if (movingCount >= MAX_CONCURRENT_MOVING) break;
              if (interaction?.sequence.participants.includes(item.id)) continue;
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

        // 4단계: 이동 · 도착 · 상호작용 프레임 재생 · 놀기 종료 처리
        for (const item of currentItems) {
          const cur = next[item.id];
          const { spot: baseSpot, mode } = targetFor(item.id, item.phase, tick, reduced);
          let { pos, celebrateUntil, place, nextPlaceAt } = cur;
          let walkRow: number | null = null;
          let col = cur.col;

          // 일을 마치고 쉬러 가기 전, 잠깐 축하 포즈를 표시한다.
          if (cur.mode === 'typing' && mode === 'read' && baseSpot) {
            celebrateUntil = now + 1200;
          } else if (celebrateUntil > 0 && now >= celebrateUntil) {
            celebrateUntil = 0;
          }

          const interSpot = participantSpotFor(item.id);
          const targetSpot = interSpot ?? (item.phase === 'idle' && place ? place.spot : baseSpot);

          if (targetSpot && !isAtSpot(pos, targetSpot)) {
            if (reduced) {
              pos = targetSpot;
              col = mode === 'read' ? 2 : 0;
            } else if (now >= celebrateUntil) {
              const dxPx = (targetSpot.x - pos.x) * 16;
              const dyPx = (targetSpot.y - pos.y) * 9;
              const dist = Math.hypot(dxPx, dyPx);
              const step = Math.min(STEP_PX, dist);
              pos = {
                x: pos.x + ((dxPx / dist) * step) / 16,
                y: pos.y + ((dyPx / dist) * step) / 9,
              };
              // 이번 걸음으로 도착했으면 걷기를 끝낸다.
              if (!isAtSpot(pos, targetSpot)) {
                walkRow = walkRowFor(dxPx, dyPx);
                col = tick % 4;
              } else {
                col = mode === 'read' ? 2 : 0;
              }
            } else {
              col = 3;
            }
          } else {
            if (interSpot && interaction && !interaction.arrived[item.id]) {
              interaction = {
                ...interaction,
                arrived: { ...interaction.arrived, [item.id]: true },
              };
              changed = true;
            }

            if (item.phase === 'idle' && place) {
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

            if (now < celebrateUntil && !reduced) {
              col = 3;
            } else if (mode === 'typing') {
              col = reduced ? 0 : Math.floor(tick / 3) % 2;
            } else if (mode === 'read') {
              col = 2;
            } else {
              col = 0;
            }
          }

          if (
            pos.x !== cur.pos.x ||
            pos.y !== cur.pos.y ||
            mode !== cur.mode ||
            celebrateUntil !== cur.celebrateUntil ||
            place !== cur.place ||
            nextPlaceAt !== cur.nextPlaceAt ||
            walkRow !== cur.walkRow ||
            col !== cur.col
          ) {
            changed = true;
            next[item.id] = { pos, mode, celebrateUntil, place, nextPlaceAt, walkRow, col };
          }
        }

        // 5단계: 상호작용 전원 도착 시 프레임 순서대로 재생 및 종료 후 각자 자리로 복귀
        if (interaction) {
          const allArrived = interaction.sequence.participants.every((pid) => interaction!.arrived[pid]);
          if (allArrived) {
            if (interaction.startedAt === null) {
              interaction = {
                ...interaction,
                startedAt: now,
                playUntil: now + getInteractionDurationMs(interaction.sequence),
                frameIndex: 0,
              };
              changed = true;
            } else if (now >= interaction.playUntil) {
              for (const pid of interaction.sequence.participants) {
                if (next[pid]) {
                  next[pid] = {
                    ...next[pid],
                    nextPlaceAt: now + 9000 + Math.floor(Math.random() * 9000),
                  };
                }
              }
              interaction = null;
              changed = true;
            } else {
              const nextFrame = getInteractionFrameIndex(interaction.sequence, now - interaction.startedAt);
              if (nextFrame !== interaction.frameIndex) {
                interaction = { ...interaction, frameIndex: nextFrame };
                changed = true;
              }
            }
          }
        }

        return changed ? { chars: next, interaction } : prev;
      });
    }, TICK_MS);
    return () => window.clearInterval(timer);
  }, []);

  const now = Date.now();
  const { chars, interaction } = office;
  const isPlayingInteraction = Boolean(interaction && interaction.startedAt !== null);
  const playingParticipants = isPlayingInteraction
    ? new Set<OfficeCharacterId>(interaction!.sequence.participants)
    : null;
  const nameById = new Map<OfficeCharacterId, string>(items.map((it) => [it.id, it.name]));

  return (
    <div className="pointer-events-none absolute inset-0 isolate z-10">
      {items.map((item, idx) => {
        if (playingParticipants?.has(item.id)) return null;
        const char = chars[item.id];
        if (!char) return null;
        const { pos, celebrateUntil, place, walkRow, col } = char;
        const widthPct = characterWidthPct(pos.y);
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

        const motion = resolveMotion(walkRow, isAtPlace);
        const placeUrl = isAtPlace && place ? getPlacePoseUrl(item.id, place.placeId) : null;
        const animClass =
          motion === 'place' && place
            ? PLACE_ANIMATION_CLASS[place.placeId]
            : motion === 'walk'
              ? ''
              : POSE_ANIMATION_CLASS[poseKind];
        const spriteRow = walkRow ?? 0;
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
              zIndex: Math.round(pos.y * 10),
              // 다음 걸음까지 끊기지 않고 미끄러지듯 이동한다.
              transition: walkRow === null ? undefined : `left ${TICK_MS}ms linear, top ${TICK_MS}ms linear`,
            }}
            className="group pointer-events-auto absolute focus:outline-none cursor-pointer"
          >
            {motion !== 'walk' ? (
              <MotionFrameLoop
                url={motion === 'place' && placeUrl ? placeUrl : getIllustrationPoseUrl(item.id, poseKind)}
                baseScale={PLACE_ART_SCALE[item.id]}
                alt={item.name}
                phase={item.phase}
                pose={motion === 'place' ? `place:${place!.placeId}` : poseKind}
                style={{ animationDelay: `${idx * 170}ms` }}
                className={`pointer-events-none absolute max-w-none select-none object-contain ${animClass}`}
              />
            ) : (
              <span
                role="img"
                aria-label={item.name}
                data-phase={item.phase}
                data-pose="walk"
                style={{
                  ...WALK_SHEET_STYLE,
                  backgroundImage: `url(${walkSheetUrl(item.id)})`,
                  backgroundPosition: `${(col / 3) * 100}% ${(spriteRow / 4) * 100}%`,
                  imageRendering: 'pixelated',
                  animationDelay: `${idx * 170}ms`,
                }}
                className={`pointer-events-none absolute inset-0 select-none ${animClass}`}
              />
            )}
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

      {isPlayingInteraction && interaction && (() => {
        const { sequence, spot, frameIndex } = interaction;
        const dy = Math.max(0, spot.y - 55);
        // 256×288(8:9) 합동 포즈: heightPct = widthPct * (16/9) * (288/256) = widthPct * 2
        const widthPct = 11.4 + dy * 0.165;
        const frameUrl = sequence.frames[frameIndex] ?? sequence.frames[0];
        const namesLabel = sequence.participants.map((pid) => nameById.get(pid) ?? pid).join(' · ');
        return (
          <button
            key={`interaction-${sequence.id}`}
            type="button"
            onClick={(e) => {
              const rect = e.currentTarget.getBoundingClientRect();
              const relX = rect.width > 0 ? Math.max(0, Math.min(0.999, (e.clientX - rect.left) / rect.width)) : 0;
              const targetIdx = Math.floor(relX * sequence.participants.length);
              onOpen(sequence.participants[targetIdx] ?? sequence.participants[0]);
            }}
            style={{
              left: `${spot.x - widthPct / 2}%`,
              top: `${spot.y - widthPct * 2}%`,
              width: `${widthPct}%`,
              aspectRatio: '256 / 288',
              zIndex: Math.round(spot.y * 10),
            }}
            className="group pointer-events-auto absolute focus:outline-none cursor-pointer"
          >
            <img
              src={frameUrl}
              alt={`${namesLabel} ${sequence.label}`}
              draggable={false}
              data-interaction-id={sequence.id}
              data-interaction-frame={frameIndex + 1}
              data-interaction-total={sequence.frames.length}
              style={scaledArtStyle(INTERACTION_ART_SCALE[sequence.id] ?? 1, 0.979)}
              className="pointer-events-none absolute max-w-none select-none object-contain"
            />
            <span className="pointer-events-none absolute bottom-full left-1/2 -translate-x-1/2 whitespace-nowrap rounded-full bg-fuchsia-600/90 px-2 py-0.5 text-[10px] font-semibold text-white shadow opacity-0 transition-opacity duration-150 group-hover:opacity-100">
              {sequence.label}
            </span>
            <span className="pointer-events-none absolute left-1/2 top-full -translate-x-1/2 whitespace-nowrap rounded bg-slate-950/85 px-2 py-0.5 text-[11px] font-medium text-cyan-100 ring-1 ring-cyan-500/40 opacity-0 transition-opacity duration-150 group-hover:opacity-100">
              {namesLabel}
            </span>
          </button>
        );
      })()}
    </div>
  );
});

