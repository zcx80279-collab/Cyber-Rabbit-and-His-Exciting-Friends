import { useEffect, useState, type CSSProperties } from 'react';

// 직원별 원본은 6열 x 4행(24장)이고, 세로 한 열이 한 동작의 4프레임이다. 파일 번호는 가로 순서다.
const COLUMNS = 6;
const FRAMES_PER_MOTION = 4;
export const MOTION_FRAME_MS = 450;
const FOOT_LINE = 0.969;

// 직원별 시트는 같은 배율·같은 발끝으로 잘라 두었다. 먼저 넣은 뮤즈 그림만 장마다 잘라낸 크기가 달라서, 원본 시트와 같은 비율이 되도록 하는 [배율, 발끝 위치]. 순서는 muse-01..24.
const FRAME_FIT: ReadonlyArray<readonly [number, number]> = [
  [1.03, 0.961], [1, 0.964], [1.04, 0.958], [1.17, 0.969], [1.16, 0.966], [1.01, 0.964],
  [1, 0.964], [0.98, 0.961], [1.01, 0.964], [1.01, 0.964], [1, 0.964], [1.01, 0.966],
  [1, 0.948], [1, 0.969], [1.02, 0.961], [1.02, 0.969], [1.05, 0.964], [1.01, 0.964],
  [1, 0.966], [1, 0.966], [1.02, 0.958], [0.97, 0.93], [1.04, 0.951], [1, 0.958],
];

const FRAME_URL = /-(\d{2})\.webp$/;
const MUSE_URL = /muse-(\d{2})\.webp$/;

// 한 열 안에 서로 다른 동작이 섞인 경우는 나눠서 돌린다. 토순이 5열은 찻잔(05·11)과 머그컵(17·23) 두 동작이다.
const SPLIT_MOTIONS: Record<string, ReadonlyArray<readonly string[]>> = {
  tosuni: [['05', '11'], ['17', '23']],
};
const SPLIT_KEY = /([a-z-]+)-(\d{2})\.webp$/;

/** 그림 한 장이 속한 동작(열)의 4프레임 주소. */
export function motionFrames(url: string): string[] {
  const match = FRAME_URL.exec(url);
  if (!match) return [url];
  const column = (Number(match[1]) - 1) % COLUMNS;
  const [, character = '', current = ''] = SPLIT_KEY.exec(url) ?? [];
  const numbers =
    SPLIT_MOTIONS[character]?.find((group) => group.includes(current)) ??
    Array.from({ length: FRAMES_PER_MOTION }, (_, row) => String(row * COLUMNS + column + 1).padStart(2, '0'));
  return numbers.map((number) => url.replace(FRAME_URL, `-${number}.webp`));
}

/** 배율을 적용하면서 발끝과 가로 중심을 고정한다. */
export function motionFrameStyle(url: string, baseScale: number) {
  const [fit, foot] = FRAME_FIT[Number(MUSE_URL.exec(url)?.[1] ?? 0) - 1] ?? [1, FOOT_LINE];
  const scale = baseScale * fit;
  return {
    left: `${(1 - scale) * 50}%`,
    top: `${(FOOT_LINE - foot * scale) * 100}%`,
    width: `${scale * 100}%`,
    height: `${scale * 100}%`,
  };
}

interface MotionFrameLoopProps {
  url: string;
  baseScale: number;
  alt: string;
  phase: string;
  pose: string;
  className: string;
  style?: CSSProperties;
}

export function MotionFrameLoop({ url, baseScale, alt, phase, pose, className, style }: MotionFrameLoopProps) {
  const [tick, setTick] = useState(0);
  const frames = motionFrames(url);
  const motionKey = frames[0];

  useEffect(() => {
    setTick(0);
    if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return;
    for (const src of motionFrames(url)) new Image().src = src;
    const timer = window.setInterval(() => setTick((value) => value + 1), MOTION_FRAME_MS);
    return () => window.clearInterval(timer);
  }, [motionKey]);

  const frame = frames[tick % frames.length];
  return (
    <img
      src={frame}
      alt={alt}
      draggable={false}
      data-phase={phase}
      data-pose={pose}
      style={{ ...motionFrameStyle(frame, baseScale), ...style }}
      className={className}
    />
  );
}
