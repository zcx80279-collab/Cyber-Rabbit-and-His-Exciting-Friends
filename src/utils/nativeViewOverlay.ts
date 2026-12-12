export interface NativeViewBounds {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface OverlayRect {
  left: number;
  top: number;
  right: number;
  bottom: number;
  width: number;
  height: number;
}

export const GLOBAL_OVERLAY_SELECTOR =
  '[data-os-popover-open="true"], [data-os-modal-open="true"], [role="dialog"][aria-modal="true"], .cyber-start-menu';

const DEFAULT_MIN_WIDTH = 160;
const DEFAULT_MIN_HEIGHT = 120;
const DEFAULT_MARGIN = 4;

/**
 * Clips native WebContentsView bounds around overlapping DOM overlays (e.g. tray popovers, start menu)
 * so the native view stays visible in the remaining area instead of disappearing completely.
 * Returns null when no usable region remains (e.g. a centered modal covers the stage).
 */
export function clipBoundsForRects(
  bounds: NativeViewBounds,
  overlayRects: readonly OverlayRect[],
  options?: { minWidth?: number; minHeight?: number; margin?: number }
): NativeViewBounds | null {
  const minWidth = options?.minWidth ?? DEFAULT_MIN_WIDTH;
  const minHeight = options?.minHeight ?? DEFAULT_MIN_HEIGHT;
  const margin = options?.margin ?? DEFAULT_MARGIN;

  let current: NativeViewBounds = { ...bounds };

  for (const rect of overlayRects) {
    if (rect.width <= 0 || rect.height <= 0) continue;

    const ox1 = Math.floor(rect.left) - margin;
    const oy1 = Math.floor(rect.top) - margin;
    const ox2 = Math.ceil(rect.right) + margin;
    const oy2 = Math.ceil(rect.bottom) + margin;

    const bx1 = current.x;
    const by1 = current.y;
    const bx2 = current.x + current.width;
    const by2 = current.y + current.height;

    if (ox2 <= bx1 || ox1 >= bx2 || oy2 <= by1 || oy1 >= by2) {
      continue;
    }

    const candidates: NativeViewBounds[] = [
      // Above the overlay
      { x: bx1, y: by1, width: bx2 - bx1, height: Math.max(0, oy1 - by1) },
      // Below the overlay
      { x: bx1, y: oy2, width: bx2 - bx1, height: Math.max(0, by2 - oy2) },
      // Left of the overlay
      { x: bx1, y: by1, width: Math.max(0, ox1 - bx1), height: by2 - by1 },
      // Right of the overlay
      { x: ox2, y: by1, width: Math.max(0, bx2 - ox2), height: by2 - by1 },
    ].filter((c) => c.width >= minWidth && c.height >= minHeight);

    if (candidates.length === 0) {
      return null;
    }

    current = candidates.reduce((best, candidate) =>
      candidate.width * candidate.height > best.width * best.height ? candidate : best
    );
  }

  return current;
}

export function getVisibleOverlayRects(): OverlayRect[] {
  if (typeof document === 'undefined') return [];
  const elements = document.querySelectorAll(GLOBAL_OVERLAY_SELECTOR);
  const rects: OverlayRect[] = [];
  for (const el of elements) {
    const rect = el.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) continue;
    rects.push({
      left: rect.left,
      top: rect.top,
      right: rect.right,
      bottom: rect.bottom,
      width: rect.width,
      height: rect.height,
    });
  }
  return rects;
}

export function clipBoundsForDomOverlays(bounds: NativeViewBounds): NativeViewBounds | null {
  return clipBoundsForRects(bounds, getVisibleOverlayRects());
}
