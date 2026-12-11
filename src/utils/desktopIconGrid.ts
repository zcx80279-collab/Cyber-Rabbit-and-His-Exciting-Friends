export interface DesktopIconPoint {
  x: number;
  y: number;
}

export interface DesktopIconBounds {
  width: number;
  height: number;
  bottomInset?: number;
}

export interface DesktopIconGridItem {
  id: string;
  preferredPosition: DesktopIconPoint;
  order: number;
}

export interface DesktopIconGridDimensions {
  cols: number;
  rows: number;
  maxX: number;
  maxY: number;
  usableHeight: number;
}

export const DESKTOP_ICON_GRID_CONFIG = {
  originX: 18,
  originY: 18,
  iconWidth: 90,
  iconHeight: 96,
  cellWidth: 94,
  cellHeight: 104,
  edgePadding: 8,
  bottomClearance: 62,
} as const;

export function sanitizeIconPosition(
  raw: unknown,
  fallback: DesktopIconPoint = {
    x: DESKTOP_ICON_GRID_CONFIG.originX,
    y: DESKTOP_ICON_GRID_CONFIG.originY,
  }
): DesktopIconPoint {
  if (raw && typeof raw === 'object') {
    const rec = raw as { x?: unknown; y?: unknown };
    if (
      typeof rec.x === 'number' &&
      Number.isFinite(rec.x) &&
      typeof rec.y === 'number' &&
      Number.isFinite(rec.y)
    ) {
      return { x: Math.round(rec.x), y: Math.round(rec.y) };
    }
  }
  return {
    x: Number.isFinite(fallback.x) ? Math.round(fallback.x) : DESKTOP_ICON_GRID_CONFIG.originX,
    y: Number.isFinite(fallback.y) ? Math.round(fallback.y) : DESKTOP_ICON_GRID_CONFIG.originY,
  };
}

export function computeDesktopIconGridDimensions(
  bounds: DesktopIconBounds
): DesktopIconGridDimensions {
  const {
    originX,
    originY,
    iconWidth,
    iconHeight,
    cellWidth,
    cellHeight,
    edgePadding,
    bottomClearance,
  } = DESKTOP_ICON_GRID_CONFIG;

  const safeWidth = Number.isFinite(bounds.width) && bounds.width > 0 ? bounds.width : iconWidth + originX * 2;
  const safeHeight = Number.isFinite(bounds.height) && bounds.height > 0 ? bounds.height : iconHeight + originY * 2 + bottomClearance;
  const bottomInset =
    typeof bounds.bottomInset === 'number' && Number.isFinite(bounds.bottomInset)
      ? Math.max(0, bounds.bottomInset)
      : bottomClearance;

  const usableHeight = Math.max(iconHeight + originY, safeHeight - bottomInset);
  const cols = Math.max(
    1,
    Math.floor((safeWidth - edgePadding - originX - iconWidth) / cellWidth) + 1
  );
  const rows = Math.max(
    1,
    Math.floor((usableHeight - originY - iconHeight) / cellHeight) + 1
  );
  const maxX = Math.max(0, Math.round(safeWidth - iconWidth - edgePadding));
  const maxY = Math.max(0, Math.round(usableHeight - iconHeight));

  return { cols, rows, maxX, maxY, usableHeight };
}

export function cellToPosition(
  col: number,
  row: number,
  dims?: DesktopIconGridDimensions
): DesktopIconPoint {
  const { originX, originY, cellWidth, cellHeight } = DESKTOP_ICON_GRID_CONFIG;
  const rawX = originX + Math.max(0, col) * cellWidth;
  const rawY = originY + Math.max(0, row) * cellHeight;
  if (!dims) {
    return { x: rawX, y: rawY };
  }
  return {
    x: col < dims.cols ? Math.max(0, Math.min(dims.maxX, rawX)) : rawX,
    y: row < dims.rows ? Math.max(0, Math.min(dims.maxY, rawY)) : rawY,
  };
}

export function positionToNearestCell(
  pos: DesktopIconPoint,
  dims: DesktopIconGridDimensions
): { col: number; row: number } {
  const { originX, originY, cellWidth, cellHeight } = DESKTOP_ICON_GRID_CONFIG;
  const safe = sanitizeIconPosition(pos);
  const rawCol = Math.round((safe.x - originX) / cellWidth);
  const rawRow = Math.round((safe.y - originY) / cellHeight);
  return {
    col: Math.max(0, Math.min(dims.cols - 1, rawCol)),
    row: Math.max(0, Math.min(dims.rows - 1, rawRow)),
  };
}

export function clampDragPosition(
  pos: DesktopIconPoint,
  bounds: DesktopIconBounds
): DesktopIconPoint {
  const dims = computeDesktopIconGridDimensions(bounds);
  const safe = sanitizeIconPosition(pos);
  return {
    x: Math.max(0, Math.min(dims.maxX, safe.x)),
    y: Math.max(0, Math.min(dims.maxY, safe.y)),
  };
}

export function doIconBoxesOverlap(a: DesktopIconPoint, b: DesktopIconPoint): boolean {
  const { iconWidth, iconHeight } = DESKTOP_ICON_GRID_CONFIG;
  return (
    a.x < b.x + iconWidth &&
    a.x + iconWidth > b.x &&
    a.y < b.y + iconHeight &&
    a.y + iconHeight > b.y
  );
}

export function resolveDesktopIconGridLayout(
  items: DesktopIconGridItem[],
  bounds: DesktopIconBounds,
  options?: { priorityId?: string }
): Record<string, DesktopIconPoint> {
  if (items.length === 0) return {};

  const dims = computeDesktopIconGridDimensions(bounds);
  const priorityId = options?.priorityId;
  const sorted = [...items].sort((a, b) => {
    if (priorityId) {
      if (a.id === priorityId && b.id !== priorityId) return -1;
      if (b.id === priorityId && a.id !== priorityId) return 1;
    }
    if (a.order !== b.order) return a.order - b.order;
    return a.id.localeCompare(b.id);
  });

  const occupied = new Set<string>();
  const resolved: Record<string, DesktopIconPoint> = {};

  for (const item of sorted) {
    const desired = positionToNearestCell(item.preferredPosition, dims);
    let chosenCol = desired.col;
    let chosenRow = desired.row;
    const desiredKey = `${desired.col},${desired.row}`;

    if (occupied.has(desiredKey)) {
      let bestDist = Number.POSITIVE_INFINITY;
      let found = false;

      for (let r = 0; r < dims.rows; r++) {
        for (let c = 0; c < dims.cols; c++) {
          const key = `${c},${r}`;
          if (occupied.has(key)) continue;
          const dist = (c - desired.col) ** 2 + (r - desired.row) ** 2;
          if (
            !found ||
            dist < bestDist ||
            (dist === bestDist && (r < chosenRow || (r === chosenRow && c < chosenCol)))
          ) {
            bestDist = dist;
            chosenCol = c;
            chosenRow = r;
            found = true;
          }
        }
      }

      if (!found) {
        // Fallback when container is smaller than total icon count: step along larger axis so icons never stack identically
        const expandHorizontal = bounds.width >= bounds.height;
        let offset = 1;
        while (true) {
          const c = expandHorizontal ? dims.cols - 1 + offset : 0;
          const r = expandHorizontal ? 0 : dims.rows - 1 + offset;
          const key = `${c},${r}`;
          if (!occupied.has(key)) {
            chosenCol = c;
            chosenRow = r;
            break;
          }
          offset++;
        }
      }
    }

    occupied.add(`${chosenCol},${chosenRow}`);
    resolved[item.id] = cellToPosition(chosenCol, chosenRow, dims);
  }

  return resolved;
}
