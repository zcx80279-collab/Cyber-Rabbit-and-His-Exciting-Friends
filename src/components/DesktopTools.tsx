import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import {
  DESKTOP_ICON_GRID_CONFIG,
  type DesktopIconBounds,
  type DesktopIconPoint,
  clampDragPosition,
  resolveDesktopIconGridLayout,
  sanitizeIconPosition,
} from '../utils/desktopIconGrid';

export function logActivity(text: string) {
  let items: Array<{text: string; time: number}> = [];
  try { const raw = JSON.parse(localStorage.getItem('desktop_activity') || '[]'); if (Array.isArray(raw)) items = raw.filter(item => item && typeof item.text === 'string' && Number.isFinite(item.time)); } catch {}
  const latest = items[0];
  if (latest?.text === text && Date.now() - latest.time < 1000) return;
  items = [{text, time: Date.now()}, ...items].slice(0, 60);
  try { localStorage.setItem('desktop_activity', JSON.stringify(items)); } catch {}
  window.dispatchEvent(new Event('desktop_activity'));
}

function readStoredIconPosition(id: string, fallback?: DesktopIconPoint): DesktopIconPoint {
  const defaultPoint = sanitizeIconPosition(fallback);
  try {
    const raw = localStorage.getItem(`${id}_position`);
    if (!raw) return defaultPoint;
    return sanitizeIconPosition(JSON.parse(raw), defaultPoint);
  } catch {
    return defaultPoint;
  }
}

function saveStoredIconPosition(id: string, pos: DesktopIconPoint): void {
  try {
    localStorage.setItem(`${id}_position`, JSON.stringify(pos));
  } catch {}
}

function measureLayerBounds(layerEl: HTMLElement | null): DesktopIconBounds {
  const fallbackWidth = typeof window !== 'undefined' ? window.innerWidth : 1280;
  const fallbackHeight = typeof window !== 'undefined' ? window.innerHeight : 800;
  const rect = layerEl?.getBoundingClientRect();
  const width = rect && rect.width > 0 ? rect.width : fallbackWidth;
  const height = rect && rect.height > 0 ? rect.height : fallbackHeight;

  let bottomInset: number = DESKTOP_ICON_GRID_CONFIG.bottomClearance;
  if (typeof document !== 'undefined') {
    const taskbar = document.querySelector('.cyber-taskbar') as HTMLElement | null;
    if (taskbar) {
      const tbRect = taskbar.getBoundingClientRect();
      const layerBottom = rect && rect.height > 0 ? rect.bottom : fallbackHeight;
      if (tbRect.height > 0 && tbRect.top < layerBottom) {
        bottomInset = Math.max(
          DESKTOP_ICON_GRID_CONFIG.bottomClearance,
          Math.ceil(layerBottom - tbRect.top + 8)
        );
      }
    }
  }

  return { width, height, bottomInset };
}

function arePositionMapsEqual(
  a: Record<string, DesktopIconPoint>,
  b: Record<string, DesktopIconPoint>
): boolean {
  const keysA = Object.keys(a);
  const keysB = Object.keys(b);
  if (keysA.length !== keysB.length) return false;
  for (const key of keysA) {
    const pa = a[key];
    const pb = b[key];
    if (!pa || !pb || pa.x !== pb.x || pa.y !== pb.y) return false;
  }
  return true;
}

interface RegisteredDesktopIcon {
  id: string;
  order: number;
  preferredPosition: DesktopIconPoint;
}

interface DesktopIconActionsContextValue {
  registerIcon: (id: string, preferredPosition: DesktopIconPoint) => () => void;
  commitIconDrop: (id: string, dropPosition: DesktopIconPoint) => DesktopIconPoint;
  getBounds: () => DesktopIconBounds;
}

const DesktopIconActionsContext = createContext<DesktopIconActionsContextValue | null>(null);
const DesktopIconPositionsContext = createContext<Record<string, DesktopIconPoint> | null>(null);

export function DesktopIconLayer({
  className = 'desktop-icon-layer absolute inset-0 z-10 pointer-events-none [&>button]:pointer-events-auto',
  children,
}: React.PropsWithChildren<{ className?: string }>) {
  const layerRef = useRef<HTMLDivElement | null>(null);
  const registryRef = useRef<Map<string, RegisteredDesktopIcon>>(new Map());
  const nextOrderRef = useRef(0);
  const [resolvedPositions, setResolvedPositions] = useState<Record<string, DesktopIconPoint>>({});

  const recomputeLayout = useCallback((priorityId?: string) => {
    const items = Array.from(registryRef.current.values());
    if (items.length === 0) {
      setResolvedPositions((prev) => (Object.keys(prev).length === 0 ? prev : {}));
      return {};
    }
    const bounds = measureLayerBounds(layerRef.current);
    const next = resolveDesktopIconGridLayout(items, bounds, priorityId ? { priorityId } : undefined);
    setResolvedPositions((prev) => (arePositionMapsEqual(prev, next) ? prev : next));
    return next;
  }, []);

  const registerIcon = useCallback(
    (id: string, preferredPosition: DesktopIconPoint) => {
      const existing = registryRef.current.get(id);
      const order = existing ? existing.order : nextOrderRef.current++;
      registryRef.current.set(id, {
        id,
        order,
        preferredPosition: sanitizeIconPosition(preferredPosition),
      });
      recomputeLayout();
      return () => {
        registryRef.current.delete(id);
        recomputeLayout();
      };
    },
    [recomputeLayout]
  );

  const commitIconDrop = useCallback(
    (id: string, dropPosition: DesktopIconPoint): DesktopIconPoint => {
      const existing = registryRef.current.get(id);
      const safeDrop = sanitizeIconPosition(dropPosition);
      if (existing) {
        existing.preferredPosition = safeDrop;
      } else {
        registryRef.current.set(id, {
          id,
          order: nextOrderRef.current++,
          preferredPosition: safeDrop,
        });
      }

      const bounds = measureLayerBounds(layerRef.current);
      const items = Array.from(registryRef.current.values());
      const next = resolveDesktopIconGridLayout(items, bounds, { priorityId: id });
      const resolvedSelf = next[id] || safeDrop;

      // Persist snapped position for the dropped icon and any displaced sibling so manual layout stays clean
      for (const item of items) {
        const nextPos = next[item.id];
        if (!nextPos) continue;
        if (item.id === id) {
          item.preferredPosition = nextPos;
          saveStoredIconPosition(item.id, nextPos);
        } else if (
          nextPos.x !== item.preferredPosition.x ||
          nextPos.y !== item.preferredPosition.y
        ) {
          item.preferredPosition = nextPos;
          saveStoredIconPosition(item.id, nextPos);
        }
      }

      setResolvedPositions((prev) => (arePositionMapsEqual(prev, next) ? prev : next));
      return resolvedSelf;
    },
    []
  );

  const getBounds = useCallback(() => measureLayerBounds(layerRef.current), []);

  useLayoutEffect(() => {
    recomputeLayout();
  }, [recomputeLayout]);

  useEffect(() => {
    let rafId = 0;
    const scheduleRecompute = () => {
      if (rafId) return;
      rafId = window.requestAnimationFrame(() => {
        rafId = 0;
        recomputeLayout();
      });
    };

    window.addEventListener('resize', scheduleRecompute, { passive: true });
    window.addEventListener('orientationchange', scheduleRecompute, { passive: true });
    window.visualViewport?.addEventListener('resize', scheduleRecompute, { passive: true });

    let observer: ResizeObserver | null = null;
    if (typeof ResizeObserver !== 'undefined' && layerRef.current) {
      observer = new ResizeObserver(() => {
        scheduleRecompute();
      });
      observer.observe(layerRef.current);
    }

    return () => {
      if (rafId) window.cancelAnimationFrame(rafId);
      window.removeEventListener('resize', scheduleRecompute);
      window.removeEventListener('orientationchange', scheduleRecompute);
      window.visualViewport?.removeEventListener('resize', scheduleRecompute);
      observer?.disconnect();
    };
  }, [recomputeLayout]);

  const actionsValue = useMemo<DesktopIconActionsContextValue>(
    () => ({ registerIcon, commitIconDrop, getBounds }),
    [registerIcon, commitIconDrop, getBounds]
  );

  return (
    <DesktopIconActionsContext.Provider value={actionsValue}>
      <DesktopIconPositionsContext.Provider value={resolvedPositions}>
        <div ref={layerRef} className={className}>
          {children}
        </div>
      </DesktopIconPositionsContext.Provider>
    </DesktopIconActionsContext.Provider>
  );
}

export function DesktopIcon({ id, title, onOpen, children, defaultPosition }: React.PropsWithChildren<{
  id: string;
  title: string;
  onOpen: () => void;
  defaultPosition?: DesktopIconPoint;
}>) {
  const grid = useContext(DesktopIconActionsContext);
  const gridPositions = useContext(DesktopIconPositionsContext);
  const initialPos = useMemo(
    () => readStoredIconPosition(id, defaultPosition),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [id]
  );
  const [standalonePos, setStandalonePos] = useState<DesktopIconPoint>(initialPos);
  const [dragPos, setDragPos] = useState<DesktopIconPoint | null>(null);
  const buttonRef = useRef<HTMLButtonElement | null>(null);
  const drag = useRef<{ x: number; y: number; pos: DesktopIconPoint } | null>(null);
  const moved = useRef(false);
  const latestDragPosRef = useRef<DesktopIconPoint | null>(null);

  useEffect(() => {
    if (!grid) return;
    return grid.registerIcon(id, initialPos);
  }, [grid, id, initialPos]);

  useEffect(() => {
    if (grid) return;
    const handleResize = () => {
      const bounds = measureLayerBounds(buttonRef.current?.parentElement || null);
      const next = resolveDesktopIconGridLayout(
        [{ id, preferredPosition: initialPos, order: 0 }],
        bounds
      );
      if (next[id]) setStandalonePos(next[id]);
    };
    handleResize();
    window.addEventListener('resize', handleResize);
    return () => window.removeEventListener('resize', handleResize);
  }, [grid, id, initialPos]);

  const resolvedPos = grid ? gridPositions?.[id] ?? initialPos : standalonePos;
  const activePos = dragPos ?? resolvedPos;

  return (
    <button
      ref={buttonRef}
      type="button"
      style={{ position: 'absolute', left: activePos.x, top: activePos.y, width: 90, touchAction: 'none' }}
      data-desktop-icon={id}
      className={`desktop-icon flex flex-col items-center rounded p-2 text-white hover:bg-white/10 focus:bg-white/10 cyber-interactive ${
        dragPos ? 'transition-none' : 'transition-[left,top] duration-200 ease-out'
      }`}
      onPointerDown={e => {
        if (e.button !== 0) return;
        e.stopPropagation();
        moved.current = false;
        latestDragPosRef.current = null;
        drag.current = { x: e.clientX, y: e.clientY, pos: resolvedPos };
        e.currentTarget.setPointerCapture(e.pointerId);
        window.dispatchEvent(new CustomEvent('trigger-neon-particle', { detail: { x: e.clientX, y: e.clientY } }));
      }}
      onPointerMove={e => {
        if (!drag.current) return;
        const d = drag.current;
        const dx = e.clientX - d.x;
        const dy = e.clientY - d.y;
        if (Math.hypot(dx, dy) < 5 && !moved.current) return;
        moved.current = true;
        const bounds = grid
          ? grid.getBounds()
          : measureLayerBounds(e.currentTarget.parentElement);
        const clamped = clampDragPosition({ x: d.pos.x + dx, y: d.pos.y + dy }, bounds);
        latestDragPosRef.current = clamped;
        setDragPos(clamped);
      }}
      onPointerUp={() => {
        const dropTarget = latestDragPosRef.current;
        const didMove = moved.current;
        drag.current = null;
        latestDragPosRef.current = null;
        setDragPos(null);
        if (didMove && dropTarget) {
          if (grid) {
            grid.commitIconDrop(id, dropTarget);
          } else {
            const bounds = measureLayerBounds(buttonRef.current?.parentElement || null);
            const snapped =
              resolveDesktopIconGridLayout([{ id, preferredPosition: dropTarget, order: 0 }], bounds)[
                id
              ] || dropTarget;
            setStandalonePos(snapped);
            saveStoredIconPosition(id, snapped);
          }
        }
      }}
      onPointerCancel={() => {
        drag.current = null;
        latestDragPosRef.current = null;
        setDragPos(null);
      }}
      onClick={e => { e.stopPropagation(); if (!moved.current) onOpen(); }}
      onDoubleClick={e => e.stopPropagation()}
    >
      {children}
      <span className="text-[11px] text-center drop-shadow">{title}</span>
    </button>
  );
}
