import { memo, useEffect, useRef, useState } from 'react';
import type { AIServiceId } from '../types/controlCenter.ts';

const ASSET_DIR = '/assets/dev-village';

export type VillagePhase = 'idle' | 'working' | 'awaiting_ack' | 'error';

export type OfficeCharacterId = AIServiceId | 'muse';

export interface PixelCharacterItem {
  id: OfficeCharacterId;
  name: string;
  phase: VillagePhase;
  statusLabel: string;
  statusTone: string;
  speechBubble?: string | null;
}

// 자리 좌표는 1600x900 배경 기준 % (x = 가로 중심, y = 발끝).
type Spot = { x: number; y: number };

// 일할 때: 창가 쪽 자기 자리로 가서 타이핑한다. 왼쪽부터 토순이·제미나이·클로드·안티·제미나이 워크·지피티.
const DESK_SPOTS: Partial<Record<AIServiceId, Spot>> = {
  tosuni: { x: 24, y: 61 },
  gemini: { x: 34, y: 66 },
  claude: { x: 44, y: 61 },
  antigravity: { x: 54, y: 66 },
  gemini_work: { x: 64, y: 61 },
  gpt: { x: 74, y: 66 },
};

// 쉴 때: 가운데 원·라운지·책장·우체통 근처에서 책을 읽는다.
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
  row: number;
  col: number;
  mode: Mode;
  celebrateUntil: number;
}

const TICK_MS = 120; // 약 8fps. 프레임 갱신을 낮춰 CPU 부담을 줄인다.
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
  for (const item of items) {
    const { spot, mode } = targetFor(item.id, item.phase);
    const fallbackSpot = item.id === 'muse' ? MUSE_REST_SPOT : (REST_SPOTS[item.id] ?? { x: 50, y: 80 });
    state[item.id] = {
      pos: spot ?? fallbackSpot,
      row: mode === 'alert' ? 0 : 4,
      col: mode === 'read' ? 2 : 0,
      mode,
      celebrateUntil: 0,
    };
  }
  return state;
}

/**
 * 픽셀 사무실 캐릭터 층.
 * 상태가 바뀌면 목표 자리로 걸어가고, 도착하면 타이핑/책 읽기를 한다.
 * 확인 필요·오류면 그 자리에서 말풍선을 띄운다.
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
        for (const item of itemsRef.current) {
          const cur = prev[item.id] ?? initialState([item])[item.id];
          const { spot, mode } = targetFor(item.id, item.phase, tick, reduced);
          let { pos, row, col, celebrateUntil } = cur;

          // 일을 마치고 쉬러 가기 전, 잠깐 축하한다.
          if (cur.mode === 'typing' && mode === 'read' && spot) {
            celebrateUntil = now + 1200;
          }

          if (spot && (Math.abs(spot.x - pos.x) > 0.05 || Math.abs(spot.y - pos.y) > 0.05)) {
            if (now < celebrateUntil && !reduced) {
              row = 4;
              col = 3;
            } else if (reduced) {
              pos = spot;
              row = mode === 'alert' ? 0 : 4;
              col = mode === 'read' ? 2 : 0;
            } else {
              const dxPx = (spot.x - pos.x) * 16;
              const dyPx = (spot.y - pos.y) * 9;
              const dist = Math.hypot(dxPx, dyPx);
              const step = Math.min(STEP_PX, dist);
              pos = {
                x: pos.x + ((dxPx / dist) * step) / 16,
                y: pos.y + ((dyPx / dist) * step) / 9,
              };
              if (Math.abs(dxPx) >= Math.abs(dyPx)) row = dxPx >= 0 ? 3 : 2;
              else row = dyPx >= 0 ? 0 : 1;
              col = Math.floor(tick / 2) % 4;
            }
          } else if (mode === 'typing') {
            row = 4;
            col = reduced ? 0 : Math.floor(tick / 3) % 2;
          } else if (mode === 'read') {
            row = 4;
            col = 2;
          } else {
            row = 0;
            col = 0;
          }

          if (
            !prev[item.id] ||
            pos.x !== cur.pos.x || pos.y !== cur.pos.y ||
            row !== cur.row || col !== cur.col || mode !== cur.mode ||
            celebrateUntil !== cur.celebrateUntil
          ) {
            changed = true;
            next[item.id] = { pos, row, col, mode, celebrateUntil };
          }
        }
        return changed ? next : prev;
      });
    }, TICK_MS);
    return () => window.clearInterval(timer);
  }, []);

  return (
    <div className="pointer-events-none absolute inset-0 isolate z-10">
      {items.map((item) => {
        const char = chars[item.id];
        if (!char) return null;
        const { pos, row, col } = char;
        // 깊이(발 y)에 따라 크기 조절. 셀은 정사각형이라 너비 %로 높이가 정해진다.
        const widthPct = 12 + Math.max(0, pos.y - 55) * 0.18;
        const alert = item.phase === 'awaiting_ack' || item.phase === 'error';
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
            <span
              role="img"
              aria-label={item.name}
              data-phase={item.phase}
              style={{
                backgroundImage: `url(${ASSET_DIR}/${item.id}_pixel.webp)`,
                backgroundSize: '400% 500%',
                backgroundPosition: `${(col / 3) * 100}% ${(row / 4) * 100}%`,
                imageRendering: 'pixelated',
              }}
              className="pointer-events-none absolute inset-0 select-none"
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
