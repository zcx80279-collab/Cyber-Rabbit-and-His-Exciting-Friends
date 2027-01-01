import type { OfficeCharacterId } from './VillageSprite.tsx';

const INTERACTION_DIR = '/assets/dev-village/interactions';

export interface InteractionSequence {
  id: string;
  label: string;
  /** 이미지 내 왼쪽→오른쪽 배치 순서와 일치하는 참여 캐릭터 ID 목록 */
  participants: readonly OfficeCharacterId[];
  /** 순서대로 재생할 프레임 WebP 경로 (모든 프레임 포함) */
  frames: readonly string[];
  /** 프레임당 표시 시간(ms) */
  frameMs: number;
  /** 전체 시퀀스 반복 횟수 */
  loops: number;
}

const framesOf = (prefix: string, count: number): readonly string[] =>
  Array.from({ length: count }, (_, i) => `${INTERACTION_DIR}/${prefix}-${i + 1}.webp`);

/**
 * 중앙통제실 2인·3인 상호작용 포즈 시퀀스 목록 (총 9종 · 32프레임 전체 사용).
 * 캐릭터 외형 대조 매핑:
 * - glasses: antigravity (안경 + 민트 머리핀 + 초록/흰 코트)
 * - muse: muse (보라 긴머리 + 금색 방울)
 * - goggles: claude (주황 고글 + 주황 헤드셋)
 * - pink: tosuni (연분홍 긴머리 + 붉은 제복)
 * - blackgreen: gpt (검은 토끼귀 + 검정/초록 머리 + 초록 코트)
 * - bluewhite: gemini_work (은빛 긴머리 + 파란 리본 + 파랑/흰 드레스)
 * - fin: gemini (지느러미 귀 + 파랑/금빛 코트)
 */
export const INTERACTION_SEQUENCES: readonly InteractionSequence[] = [
  {
    id: 'glasses-muse-highfive',
    label: '하이파이브',
    participants: ['antigravity', 'muse'],
    frames: framesOf('glasses-muse-highfive', 4),
    frameMs: 420,
    loops: 2,
  },
  {
    id: 'glasses-muse-dance',
    label: '함께 춤추기',
    participants: ['antigravity', 'muse'],
    frames: framesOf('glasses-muse-dance', 3),
    frameMs: 420,
    loops: 2,
  },
  {
    id: 'goggles-pink-bread',
    label: '빵 나눠 먹기',
    participants: ['claude', 'tosuni'],
    frames: framesOf('goggles-pink-bread', 4),
    frameMs: 450,
    loops: 2,
  },
  {
    id: 'blackgreen-bluewhite-highfive',
    label: '하이파이브',
    participants: ['gpt', 'gemini_work'],
    frames: framesOf('blackgreen-bluewhite-highfive', 4),
    frameMs: 420,
    loops: 2,
  },
  {
    id: 'fin-muse',
    label: '반갑게 인사',
    participants: ['gemini', 'muse'],
    frames: framesOf('fin-muse', 1),
    frameMs: 2400,
    loops: 1,
  },
  {
    id: 'muse-goggles',
    label: '수다 떨기',
    participants: ['muse', 'claude'],
    frames: framesOf('muse-goggles', 4),
    frameMs: 450,
    loops: 2,
  },
  {
    id: 'glasses-bluewhite',
    label: '으쌰으쌰 응원',
    participants: ['antigravity', 'gemini_work'],
    frames: framesOf('glasses-bluewhite', 4),
    frameMs: 420,
    loops: 2,
  },
  {
    id: 'trio-selfie',
    label: '셋이서 셀카',
    participants: ['gpt', 'tosuni', 'gemini'],
    frames: framesOf('trio-selfie', 4),
    frameMs: 480,
    loops: 2,
  },
  {
    id: 'trio-muse-goggles-pink',
    label: '셋이서 손잡기',
    participants: ['muse', 'claude', 'tosuni'],
    frames: framesOf('trio-muse-goggles-pink', 4),
    frameMs: 450,
    loops: 2,
  },
];

/** 약속 장소 기본 중심 좌표 (중앙 원형 마크, 1600x900 기준 %) */
export const INTERACTION_MEETING_SPOT = { x: 50, y: 78 } as const;

export function getInteractionArrivalSpots(count: number): readonly { x: number; y: number }[] {
  if (count === 3) {
    return [
      { x: 44, y: INTERACTION_MEETING_SPOT.y },
      { x: 50, y: INTERACTION_MEETING_SPOT.y },
      { x: 56, y: INTERACTION_MEETING_SPOT.y },
    ];
  }
  return [
    { x: 46, y: INTERACTION_MEETING_SPOT.y },
    { x: 54, y: INTERACTION_MEETING_SPOT.y },
  ];
}

export function getInteractionDurationMs(sequence: InteractionSequence): number {
  return sequence.frames.length * sequence.frameMs * sequence.loops;
}

export function getInteractionFrameIndex(sequence: InteractionSequence, elapsedMs: number): number {
  if (sequence.frames.length <= 1) return 0;
  const safeElapsed = Math.max(0, elapsedMs);
  return Math.floor(safeElapsed / sequence.frameMs) % sequence.frames.length;
}

/**
 * 현재 대기(idle) 중인 캐릭터 집합에서 참여 가능한 상호작용 시퀀스 중 하나를 고른다.
 * 맞는 짝 포즈가 없는 조합은 절대 선택하지 않는다.
 */
export function pickInteractionForIdleCharacters(
  readyIds: readonly OfficeCharacterId[],
  random: () => number = Math.random
): InteractionSequence | null {
  const readySet = new Set<OfficeCharacterId>(readyIds);
  const candidates = INTERACTION_SEQUENCES.filter((seq) =>
    seq.participants.every((id) => readySet.has(id))
  );
  if (candidates.length === 0) return null;
  const idx = Math.min(candidates.length - 1, Math.floor(random() * candidates.length));
  return candidates[idx];
}

/** 전체 2인 조합 중 전용 2인 상호작용 에셋이 없어 제외된 짝 목록을 반환한다. */
export function getExcludedPairCombinations(
  allIds: readonly OfficeCharacterId[]
): Array<readonly [OfficeCharacterId, OfficeCharacterId]> {
  const supportedPairs = new Set<string>();
  for (const seq of INTERACTION_SEQUENCES) {
    if (seq.participants.length === 2) {
      const [a, b] = [...seq.participants].sort();
      supportedPairs.add(`${a}:${b}`);
    }
  }
  const excluded: Array<readonly [OfficeCharacterId, OfficeCharacterId]> = [];
  for (let i = 0; i < allIds.length; i += 1) {
    for (let j = i + 1; j < allIds.length; j += 1) {
      const [a, b] = [allIds[i], allIds[j]].sort() as [OfficeCharacterId, OfficeCharacterId];
      if (!supportedPairs.has(`${a}:${b}`)) {
        excluded.push([a, b]);
      }
    }
  }
  return excluded;
}
