/**
 * Neon Rabbit Pointer (네온 래빗 포인터) — 사이버 토끼 OS 전용 마우스 커서 리소스 정의
 *
 * - 모든 커서는 투명 배경 32x32 독립 SVG(`/assets/cursor/*.svg`)로 관리합니다.
 * - 브라우저 네이티브 CSS `cursor: url(...) x y, <fallback>`으로 동작하여
 *   마우스 이동 시 JS/React 상태 갱신 및 상시 DOM 추적을 제거했습니다.
 * - 리소스 로딩 실패 시 각 상태에 맞는 시스템 기본 커서로 자동 대체됩니다.
 * - 사이버 토끼 OS 내부 DOM에만 적용되며 OS 외부 Windows 시스템 커서는 변경하지 않습니다.
 */

export type NeonRabbitCursorState =
  | 'default'
  | 'pointer'
  | 'active'
  | 'wait'
  | 'progress'
  | 'text'
  | 'crosshair'
  | 'move'
  | 'resize-ew'
  | 'resize-ns'
  | 'resize-nwse'
  | 'resize-nesw'
  | 'not-allowed';

export interface NeonRabbitCursorSpec {
  readonly state: NeonRabbitCursorState;
  readonly assetPath: string;
  readonly hotspotX: number;
  readonly hotspotY: number;
  readonly fallback: string;
  readonly cssVar: string;
  readonly animationFrames?: readonly string[];
}

export const NEON_RABBIT_CURSOR_BASE_DIR = '/assets/cursor';
export const NEON_RABBIT_CURSOR_SIZE_PX = 32;

export const NEON_RABBIT_CURSORS: Readonly<Record<NeonRabbitCursorState, NeonRabbitCursorSpec>> = {
  default: {
    state: 'default',
    assetPath: `${NEON_RABBIT_CURSOR_BASE_DIR}/cursor-default.svg`,
    hotspotX: 2,
    hotspotY: 2,
    fallback: 'default',
    cssVar: '--nr-cursor-default',
  },
  pointer: {
    state: 'pointer',
    assetPath: `${NEON_RABBIT_CURSOR_BASE_DIR}/cursor-pointer.svg`,
    hotspotX: 2,
    hotspotY: 2,
    fallback: 'pointer',
    cssVar: '--nr-cursor-pointer',
  },
  active: {
    state: 'active',
    assetPath: `${NEON_RABBIT_CURSOR_BASE_DIR}/cursor-active.svg`,
    hotspotX: 2,
    hotspotY: 2,
    fallback: 'pointer',
    cssVar: '--nr-cursor-active',
  },
  wait: {
    state: 'wait',
    assetPath: `${NEON_RABBIT_CURSOR_BASE_DIR}/cursor-wait.svg`,
    hotspotX: 16,
    hotspotY: 16,
    fallback: 'wait',
    cssVar: '--nr-cursor-wait',
    animationFrames: [
      `${NEON_RABBIT_CURSOR_BASE_DIR}/cursor-wait.svg`,
      `${NEON_RABBIT_CURSOR_BASE_DIR}/cursor-wait-1.svg`,
      `${NEON_RABBIT_CURSOR_BASE_DIR}/cursor-wait-2.svg`,
      `${NEON_RABBIT_CURSOR_BASE_DIR}/cursor-wait-3.svg`,
    ],
  },
  progress: {
    state: 'progress',
    assetPath: `${NEON_RABBIT_CURSOR_BASE_DIR}/cursor-progress.svg`,
    hotspotX: 16,
    hotspotY: 16,
    fallback: 'progress',
    cssVar: '--nr-cursor-progress',
    animationFrames: [
      `${NEON_RABBIT_CURSOR_BASE_DIR}/cursor-progress.svg`,
      `${NEON_RABBIT_CURSOR_BASE_DIR}/cursor-progress-1.svg`,
      `${NEON_RABBIT_CURSOR_BASE_DIR}/cursor-progress-2.svg`,
      `${NEON_RABBIT_CURSOR_BASE_DIR}/cursor-progress-3.svg`,
    ],
  },
  text: {
    state: 'text',
    assetPath: `${NEON_RABBIT_CURSOR_BASE_DIR}/cursor-text.svg`,
    hotspotX: 16,
    hotspotY: 16,
    fallback: 'text',
    cssVar: '--nr-cursor-text',
  },
  crosshair: {
    state: 'crosshair',
    assetPath: `${NEON_RABBIT_CURSOR_BASE_DIR}/cursor-crosshair.svg`,
    hotspotX: 16,
    hotspotY: 16,
    fallback: 'crosshair',
    cssVar: '--nr-cursor-crosshair',
  },
  move: {
    state: 'move',
    assetPath: `${NEON_RABBIT_CURSOR_BASE_DIR}/cursor-move.svg`,
    hotspotX: 16,
    hotspotY: 16,
    fallback: 'move',
    cssVar: '--nr-cursor-move',
  },
  'resize-ew': {
    state: 'resize-ew',
    assetPath: `${NEON_RABBIT_CURSOR_BASE_DIR}/cursor-resize-ew.svg`,
    hotspotX: 16,
    hotspotY: 16,
    fallback: 'ew-resize',
    cssVar: '--nr-cursor-resize-ew',
  },
  'resize-ns': {
    state: 'resize-ns',
    assetPath: `${NEON_RABBIT_CURSOR_BASE_DIR}/cursor-resize-ns.svg`,
    hotspotX: 16,
    hotspotY: 16,
    fallback: 'ns-resize',
    cssVar: '--nr-cursor-resize-ns',
  },
  'resize-nwse': {
    state: 'resize-nwse',
    assetPath: `${NEON_RABBIT_CURSOR_BASE_DIR}/cursor-resize-nwse.svg`,
    hotspotX: 16,
    hotspotY: 16,
    fallback: 'nwse-resize',
    cssVar: '--nr-cursor-resize-nwse',
  },
  'resize-nesw': {
    state: 'resize-nesw',
    assetPath: `${NEON_RABBIT_CURSOR_BASE_DIR}/cursor-resize-nesw.svg`,
    hotspotX: 16,
    hotspotY: 16,
    fallback: 'nesw-resize',
    cssVar: '--nr-cursor-resize-nesw',
  },
  'not-allowed': {
    state: 'not-allowed',
    assetPath: `${NEON_RABBIT_CURSOR_BASE_DIR}/cursor-not-allowed.svg`,
    hotspotX: 16,
    hotspotY: 16,
    fallback: 'not-allowed',
    cssVar: '--nr-cursor-not-allowed',
  },
} as const;

export function buildCssCursorValue(spec: NeonRabbitCursorSpec): string {
  return `url('${spec.assetPath}') ${spec.hotspotX} ${spec.hotspotY}, ${spec.fallback}`;
}

export function getResizeCursorAxis(
  dir: 'n' | 's' | 'e' | 'w' | 'nw' | 'ne' | 'sw' | 'se'
): 'ns' | 'ew' | 'nwse' | 'nesw' {
  if (dir === 'n' || dir === 's') return 'ns';
  if (dir === 'e' || dir === 'w') return 'ew';
  if (dir === 'nw' || dir === 'se') return 'nwse';
  return 'nesw';
}
