export interface ViewportBounds {
  width: number;
  height: number;
}

export interface WindowGeometryOptions {
  margin?: number;
  taskbarClearance?: number;
  minWidth?: number;
  minHeight?: number;
  isAspectRatioLocked?: boolean;
}

export const WINDOW_MARGIN = 6;
export const TASKBAR_CLEARANCE = 58;
export const DEFAULT_MIN_WINDOW_WIDTH = 320;
export const DEFAULT_MIN_WINDOW_HEIGHT = 240;

export function getViewportBounds(): ViewportBounds {
  if (typeof window === 'undefined') {
    return { width: 1280, height: 800 };
  }
  const vv = window.visualViewport;
  const rawW = vv && Number.isFinite(vv.width) && vv.width > 0 ? vv.width : window.innerWidth;
  const rawH = vv && Number.isFinite(vv.height) && vv.height > 0 ? vv.height : window.innerHeight;
  return {
    width: Math.max(240, Math.round(rawW || 1280)),
    height: Math.max(240, Math.round(rawH || 800)),
  };
}

function getUsableArea(
  viewport: ViewportBounds,
  options?: WindowGeometryOptions
): {
  margin: number;
  taskbarClearance: number;
  maxWidth: number;
  maxHeight: number;
  minWidth: number;
  minHeight: number;
} {
  const margin = options?.margin ?? WINDOW_MARGIN;
  const taskbarClearance = options?.taskbarClearance ?? TASKBAR_CLEARANCE;
  const safeVw = Number.isFinite(viewport.width) && viewport.width > 0 ? viewport.width : 1280;
  const safeVh = Number.isFinite(viewport.height) && viewport.height > 0 ? viewport.height : 800;

  const maxWidth = Math.max(200, Math.round(safeVw - margin * 2));
  const maxHeight = Math.max(180, Math.round(safeVh - taskbarClearance - margin));

  const requestedMinW = options?.minWidth ?? DEFAULT_MIN_WINDOW_WIDTH;
  const requestedMinH = options?.minHeight ?? DEFAULT_MIN_WINDOW_HEIGHT;

  return {
    margin,
    taskbarClearance,
    maxWidth,
    maxHeight,
    minWidth: Math.min(Math.max(160, requestedMinW), maxWidth),
    minHeight: Math.min(Math.max(140, requestedMinH), maxHeight),
  };
}

export function fitWindowSize(
  size: { width: number; height: number },
  viewport: ViewportBounds = getViewportBounds(),
  options?: WindowGeometryOptions
): { width: number; height: number } {
  const area = getUsableArea(viewport, options);
  const rawW = Number.isFinite(size.width) && size.width > 0 ? size.width : area.maxWidth;
  const rawH = Number.isFinite(size.height) && size.height > 0 ? size.height : area.maxHeight;

  if (options?.isAspectRatioLocked && rawW > 0 && rawH > 0) {
    const shrinkScale = Math.min(1, area.maxWidth / rawW, area.maxHeight / rawH);
    const minScale = Math.max(area.minWidth / rawW, area.minHeight / rawH);
    const scale = shrinkScale < 1 ? shrinkScale : Math.max(1, minScale);
    const scaledW = Math.round(rawW * scale);
    const scaledH = Math.round(rawH * scale);
    return {
      width: Math.max(area.minWidth, Math.min(area.maxWidth, scaledW)),
      height: Math.max(area.minHeight, Math.min(area.maxHeight, scaledH)),
    };
  }

  return {
    width: Math.round(Math.max(area.minWidth, Math.min(area.maxWidth, rawW))),
    height: Math.round(Math.max(area.minHeight, Math.min(area.maxHeight, rawH))),
  };
}

export function fitWindowPosition(
  position: { x: number; y: number },
  size: { width: number; height: number },
  viewport: ViewportBounds = getViewportBounds(),
  options?: WindowGeometryOptions
): { x: number; y: number } {
  const area = getUsableArea(viewport, options);
  const fittedSize = fitWindowSize(size, viewport, options);

  const minX = area.margin;
  const maxX = Math.max(minX, Math.round(viewport.width - fittedSize.width - area.margin));
  const minY = area.margin;
  const maxY = Math.max(minY, Math.round(viewport.height - fittedSize.height - area.taskbarClearance));

  const rawX = Number.isFinite(position.x) ? position.x : minX;
  const rawY = Number.isFinite(position.y) ? position.y : minY;

  return {
    x: Math.round(Math.max(minX, Math.min(maxX, rawX))),
    y: Math.round(Math.max(minY, Math.min(maxY, rawY))),
  };
}

export function fitWindowBounds(
  position: { x: number; y: number },
  size: { width: number; height: number },
  viewport: ViewportBounds = getViewportBounds(),
  options?: WindowGeometryOptions
): { position: { x: number; y: number }; size: { width: number; height: number } } {
  const fittedSize = fitWindowSize(size, viewport, options);
  const fittedPosition = fitWindowPosition(position, fittedSize, viewport, options);
  return {
    position: fittedPosition,
    size: fittedSize,
  };
}

export function computeCenteredWindowPosition(
  size: { width: number; height: number },
  viewport: ViewportBounds = getViewportBounds(),
  cascadeIndex = 0,
  options?: WindowGeometryOptions
): { x: number; y: number } {
  const area = getUsableArea(viewport, options);
  const fittedSize = fitWindowSize(size, viewport, options);
  const usableHeight = Math.max(fittedSize.height, viewport.height - area.taskbarClearance - area.margin);

  const baseLeft = Math.max(area.margin, Math.round((viewport.width - fittedSize.width) / 2));
  const baseTop = Math.max(area.margin, Math.round(area.margin + (usableHeight - fittedSize.height) / 2));

  const step = 22;
  const slackX = Math.max(0, viewport.width - fittedSize.width - area.margin - baseLeft);
  const slackY = Math.max(0, viewport.height - fittedSize.height - area.taskbarClearance - baseTop);
  const maxCascade = Math.min(132, Math.max(0, Math.min(slackX, slackY)));
  const offset = maxCascade > 0 ? ((Math.max(0, cascadeIndex) * step) % (maxCascade + step)) : 0;

  return fitWindowPosition(
    { x: baseLeft + Math.min(offset, maxCascade), y: baseTop + Math.min(offset, maxCascade) },
    fittedSize,
    viewport,
    options
  );
}
