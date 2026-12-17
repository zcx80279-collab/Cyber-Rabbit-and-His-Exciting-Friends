import { useEffect, useRef, useState } from 'react';
import type { AIServiceId } from '../types/controlCenter.ts';
import { startVillageMotion } from '../engine/villageMotion.ts';

const ASSET_DIR = '/assets/dev-village';
const moveBlobs = new Map<string, Promise<Blob>>();

function loadMoveBlob(id: AIServiceId): Promise<Blob> {
  let blob = moveBlobs.get(id);
  if (!blob) {
    blob = fetch(`${ASSET_DIR}/${id}_move.webp`).then((res) => {
      if (!res.ok) throw new Error(`${id} ${res.status}`);
      return res.blob();
    });
    blob.catch(() => moveBlobs.delete(id));
    moveBlobs.set(id, blob);
  }
  return blob;
}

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

/** 평소에는 정지 그림, moving일 때만 움직이는 그림을 올린다. 둘은 같은 크기라 바뀔 때 밀리지 않는다. */
export function VillageSprite({ id, name, moving }: { id: AIServiceId; name: string; moving: boolean }) {
  const [src, setSrc] = useState<string | null>(null);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    if (!moving) return;
    let cancelled = false;
    let url: string | null = null;
    loadMoveBlob(id).then(
      (blob) => {
        if (cancelled) return;
        // 새 주소를 쓰면 움직임이 항상 첫 프레임(=정지 그림)부터 시작한다.
        url = URL.createObjectURL(blob);
        setSrc(url);
      },
      () => {},
    );
    return () => {
      cancelled = true;
      setSrc(null);
      setReady(false);
      if (url) URL.revokeObjectURL(url);
    };
  }, [id, moving]);

  const imageClass = 'pointer-events-none absolute inset-0 h-full w-full select-none';
  return (
    <>
      <img
        src={`${ASSET_DIR}/${id}_still.webp`}
        alt={name}
        draggable={false}
        className={`${imageClass} ${ready ? 'opacity-0' : ''}`}
      />
      {src && (
        <img
          src={src}
          alt=""
          draggable={false}
          data-moving={id}
          onLoad={() => setReady(true)}
          className={`${imageClass} ${ready ? '' : 'opacity-0'}`}
        />
      )}
    </>
  );
}
