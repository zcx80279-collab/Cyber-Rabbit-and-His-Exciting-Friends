import { useEffect, useRef, useState } from 'react';
import type { AIServiceId } from '../types/controlCenter.ts';
import { startVillageMotion } from '../engine/villageMotion.ts';

const ASSET_DIR = '/assets/dev-village';
/** 지금 움직여야 하는 캐릭터 목록. 일하는 목록이 바뀌거나 화면이 닫히면 예약을 모두 취소한다. */
export function useVillageMotion(
  ids: AIServiceId[],
  working: AIServiceId[],
  cycleMs: (id: AIServiceId) => number,
): AIServiceId[] {
  const [moving, setMoving] = useState<AIServiceId[]>([]);
  const latest = useRef({ ids, working, cycleMs });
  latest.current = { ids, working, cycleMs };
  const key = `${ids.join(',')}|${working.join(',')}`;
  useEffect(() => startVillageMotion({ ...latest.current, onChange: setMoving }), [key]);
  return moving;
}

/**
 * 평소에는 정지 그림, moving일 때만 투명 영상을 읽어 재생한다(읽어 둔 영상이 쌓이지 않게 멈추면 바로 놓는다).
 * 영상의 첫 장면이 정지 그림과 같은 크기라 바뀔 때 밀리지 않는다.
 */
export function VillageSprite({ id, name, moving }: { id: AIServiceId; name: string; moving: boolean }) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const [playing, setPlaying] = useState(false);

  useEffect(() => {
    const video = videoRef.current;
    if (!moving || !video) return;
    video.src = `${ASSET_DIR}/${id}_move.webm`;
    video.play().catch(() => {});
    return () => {
      video.pause();
      video.removeAttribute('src');
      video.load();
      setPlaying(false);
    };
  }, [id, moving]);

  const layerClass = 'pointer-events-none absolute inset-0 h-full w-full select-none';
  return (
    <>
      <img
        src={`${ASSET_DIR}/${id}_still.webp`}
        alt={name}
        draggable={false}
        className={`${layerClass} ${playing ? 'opacity-0' : ''}`}
      />
      <video
        ref={videoRef}
        muted
        loop
        playsInline
        preload="none"
        data-moving={moving ? id : undefined}
        onPlaying={() => setPlaying(true)}
        className={`${layerClass} ${playing ? '' : 'opacity-0'}`}
      />
    </>
  );
}
