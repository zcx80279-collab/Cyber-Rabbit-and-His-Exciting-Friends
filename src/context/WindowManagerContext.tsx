import {isRetiredWindow} from '../utils/retiredFeatures';
import {
  computeCenteredWindowPosition,
  fitWindowBounds,
  fitWindowSize,
  getViewportBounds,
} from '../utils/windowGeometry';
import React, { createContext, useContext, useState, useCallback, useEffect, useMemo } from 'react';
import { loadAppState, saveAppState } from '../utils/idbStorage';

export type WindowId =
  | 'main_os'
  | 'lore_archive'
  | 'image_viewer'
  | 'settings'
  | 'convenience'
  | 'creative_ai'
  | 'control_center'
  | 'stream_deck'
  | 'folder-1'
  | 'folder-2'
  | 'folder-3'
  | 'folder-4'
  | 'folder-5'
  | 'folder-6'
  | string;

export interface WindowPosition {
  x: number;
  y: number;
}

export interface WindowSize {
  width: number;
  height: number;
}

export interface WindowState {
  id: WindowId;
  title: string;
  isOpen: boolean;
  isMinimized: boolean;
  isMaximized: boolean;
  isPinned: boolean;
  isAspectRatioLocked: boolean;
  position: WindowPosition;
  size: WindowSize;
}

interface WindowManagerContextType {
  windows: Record<string, WindowState>;
  openWindows: WindowId[];
  windowOrder: WindowId[];
  openWindow: (id: WindowId) => void;
  closeWindow: (id: WindowId) => void;
  minimizeWindow: (id: WindowId) => void;
  toggleWindow: (id: WindowId) => void;
  toggleMaximizeWindow: (id: WindowId) => void;
  setMaximizeWindow: (id: WindowId, isMaximized: boolean) => void;
  togglePinWindow: (id: WindowId) => void;
  toggleAspectRatioLock: (id: WindowId) => void;
  bringToFront: (id: WindowId) => void;
  updateWindowPosition: (id: WindowId, position: WindowPosition) => void;
  updateWindowSize: (id: WindowId, size: WindowSize) => void;
  resetWindowPosition: (id: WindowId) => void;
  getZIndex: (id: WindowId) => number;
  isWindowFocused: (id: WindowId) => boolean;
}

function getWindowMinBounds(id: WindowId): { minWidth: number; minHeight: number } {
  if (id === 'main_os') {
    return { minWidth: 520, minHeight: 420 };
  }
  if (id === 'settings') {
    return { minWidth: 340, minHeight: 300 };
  }
  return { minWidth: 320, minHeight: 240 };
}

export const createDefaultFolderWindowState = (id: string, title = 'LORE_ARCHIVE'): WindowState => ({
  id,
  title,
  isOpen: false,
  isMinimized: false,
  isMaximized: false,
  isPinned: false,
  isAspectRatioLocked: false,
  position: { x: 0, y: 0 },
  size: { width: 1024, height: 680 },
});

const DEFAULT_WINDOWS: Record<string, WindowState> = {
  main_os: {
    id: 'main_os',
    title: '사이버토끼OS',
    isOpen: true,
    isMinimized: false,
    isMaximized: true,
    isPinned: true,
    isAspectRatioLocked: false,
    position: { x: 0, y: 0 },
    size: { width: 1160, height: 730 },
  },
  lore_archive: {
    id: 'lore_archive',
    title: '자캐 설정집 // LORE_ARCHIVE',
    isOpen: false,
    isMinimized: false,
    isMaximized: false,
    isPinned: false,
    isAspectRatioLocked: false,
    position: { x: 0, y: 0 },
    size: { width: 1020, height: 680 },
  },
  image_viewer: {
    id: 'image_viewer',
    title: '사진첩',
    isOpen: false,
    isMinimized: false,
    isMaximized: false,
    isPinned: false,
    isAspectRatioLocked: false,
    position: { x: 0, y: 0 },
    size: { width: 1024, height: 700 },
  },
  settings: {
    id: 'settings',
    title: 'OS 환경설정',
    isOpen: false,
    isMinimized: false,
    isMaximized: false,
    isPinned: false,
    isAspectRatioLocked: false,
    position: { x: 0, y: 0 },
    size: { width: 1024, height: 680 },
  },
  convenience: {
    ...createDefaultFolderWindowState('convenience', '다이어리'),
    size: { width: 1180, height: 740 },
    position: { x: 0, y: 0 },
  },
  creative_ai: {
    ...createDefaultFolderWindowState('creative_ai', '창작 AI'),
    size: { width: 1080, height: 720 },
    position: { x: 0, y: 0 },
  },
  control_center: {
    ...createDefaultFolderWindowState('control_center', 'AI 중앙통제실'),
    size: { width: 1180, height: 740 },
    position: { x: 0, y: 0 },
  },
  stream_deck: {
    ...createDefaultFolderWindowState('stream_deck', 'CYBER RABBIT DECK'),
    size: { width: 820, height: 560 },
    position: { x: 80, y: 40 },
  },
  'folder-1': createDefaultFolderWindowState('folder-1', '세계관 설정집'),
  'folder-2': createDefaultFolderWindowState('folder-2', '메인 스토리'),
  'folder-3': createDefaultFolderWindowState('folder-3', '서브 모니터'),
  'folder-4': {
    ...createDefaultFolderWindowState('folder-4', '아카이브'),
    size: { width: 1200, height: 780 },
    position: { x: 40, y: 15 },
  },
  'folder-5': createDefaultFolderWindowState('folder-5', '사진첩'),
  'folder-6': createDefaultFolderWindowState('folder-6', '자캐 설정집 // LORE_ARCHIVE'),
};

function sanitizeWindowsRecord(
  raw?: Partial<Record<string, Partial<WindowState>>>,
  forceMainOsOpen = false
): Record<string, WindowState> {
  const viewport = getViewportBounds();
  if (!raw || typeof raw !== 'object') return { ...DEFAULT_WINDOWS };
  const next: Record<string, WindowState> = { ...DEFAULT_WINDOWS };

  for (const id of Object.keys(raw)) {
    if (isRetiredWindow(id) || id === 'diary') continue;
    const item = raw[id];
    const def = DEFAULT_WINDOWS[id] || createDefaultFolderWindowState(id);
    if (item && typeof item === 'object') {
      const { minWidth, minHeight } = getWindowMinBounds(id);
      const rawW = item.size && typeof item.size.width === 'number' && Number.isFinite(item.size.width) ? item.size.width : def.size.width;
      const rawH = item.size && typeof item.size.height === 'number' && Number.isFinite(item.size.height) ? item.size.height : def.size.height;
      const clampedRawW = Math.max(minWidth, Math.min(2560, rawW));
      const clampedRawH = Math.max(minHeight, Math.min(1600, rawH));

      const rawX = item.position && typeof item.position.x === 'number' && Number.isFinite(item.position.x) ? item.position.x : def.position.x;
      const rawY = item.position && typeof item.position.y === 'number' && Number.isFinite(item.position.y) ? item.position.y : def.position.y;
      const isAspectRatioLocked =
        typeof item.isAspectRatioLocked === 'boolean'
          ? item.isAspectRatioLocked
          : def.isAspectRatioLocked;
      const fitted = fitWindowBounds(
        { x: rawX, y: rawY },
        { width: clampedRawW, height: clampedRawH },
        viewport,
        { minWidth, minHeight, isAspectRatioLocked }
      );
      const safeX = id === 'main_os' ? 0 : fitted.position.x;
      const safeY = id === 'main_os' ? 0 : fitted.position.y;

      const rawTitle = typeof item.title === 'string' && item.title.trim() ? item.title.trim() : def.title;
      const normalizedTitle =
        id === 'folder-3' && /^(인물\s*사전|서브\s*보드)$/.test(rawTitle)
          ? '서브 모니터'
          : id === 'convenience' && rawTitle === '편의성' ? def.title : rawTitle;
      next[id] = {
        id,
        title: normalizedTitle,
        isOpen: id === 'main_os' && forceMainOsOpen ? true : typeof item.isOpen === 'boolean' ? item.isOpen : def.isOpen,
        isMinimized: id === 'main_os' && forceMainOsOpen ? false : typeof item.isMinimized === 'boolean' ? item.isMinimized : def.isMinimized,
        isMaximized: id === 'main_os' && forceMainOsOpen ? true : typeof item.isMaximized === 'boolean' ? item.isMaximized : def.isMaximized,
        isPinned: typeof item.isPinned === 'boolean' ? item.isPinned : def.isPinned,
        isAspectRatioLocked,
        position: { x: safeX, y: safeY },
        size: fitted.size,
      };
    }
  }

  // Always guarantee main_os is open and not minimized if no other window is visibly open
  const anyVisible = Object.values(next).some((w) => w && w.isOpen && !w.isMinimized);
  if (!anyVisible || forceMainOsOpen) {
    next.main_os = {
      ...next.main_os,
      isOpen: true,
      isMinimized: false,
      position: { x: 0, y: 0 },
    };
  }

  return next;
}

function sanitizeWindowOrder(raw?: WindowId[]): WindowId[] {
  const defaultOrder = Object.keys(DEFAULT_WINDOWS);
  if (!Array.isArray(raw)) return defaultOrder;
  const valid = raw.filter((id): id is WindowId => typeof id === 'string' && id.length > 0 && !isRetiredWindow(id) && id !== 'diary');
  for (const id of defaultOrder) {
    if (!valid.includes(id)) {
      valid.unshift(id);
    }
  }
  return valid;
}

const WindowManagerContext = createContext<WindowManagerContextType | undefined>(undefined);

export const WindowManagerProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [windows, setWindows] = useState<Record<string, WindowState>>(() => ({
    ...DEFAULT_WINDOWS,
  }));
  const [openWindows, setOpenWindows] = useState<WindowId[]>(['main_os']);
  const [windowOrder, setWindowOrder] = useState<WindowId[]>(() => Object.keys(DEFAULT_WINDOWS));
  const [isHydrated, setIsHydrated] = useState<boolean>(false);

  // 초기 로드 시 IndexedDB에서 창 위치/상태/z-index 순서 복원
  useEffect(() => {
    let mounted = true;
    let loaded = false;
    loadAppState()
      .then((saved) => {
        if (!mounted) return;
        loaded = true;
        if (saved?.windows && typeof saved.windows === 'object') {
          const loadedWindows = sanitizeWindowsRecord(saved.windows, true);
          setWindows(loadedWindows);
          const loadedOpenIds = Object.keys(loadedWindows).filter(
            (id) => loadedWindows[id]?.isOpen
          );
          setOpenWindows(loadedOpenIds.length > 0 ? loadedOpenIds : ['main_os']);
        }
        if (saved?.windowOrder && Array.isArray(saved.windowOrder)) {
          setWindowOrder(sanitizeWindowOrder(saved.windowOrder));
        }
      })
      .catch(() => {
        if (!mounted) return;
        setWindows(DEFAULT_WINDOWS);
        setOpenWindows(['main_os']);
      })
      .finally(() => {
        if (mounted && loaded) setIsHydrated(true);
      });
    return () => {
      mounted = false;
    };
  }, []);

  useEffect(() => {
    let rafId = 0;
    const recalibrateWindowsForViewport = () => {
      if (rafId) return;
      rafId = window.requestAnimationFrame(() => {
        rafId = 0;
        const viewport = getViewportBounds();
        setWindows(previous => {
          let next = previous;
          for (const [id, item] of Object.entries(previous)) {
            if (item.isMaximized) continue;
            if (id === 'main_os' && item.position.x === 0 && item.position.y === 0) {
              const { minWidth, minHeight } = getWindowMinBounds(id);
              const fittedSize = fitWindowSize(item.size, viewport, {
                minWidth,
                minHeight,
                isAspectRatioLocked: item.isAspectRatioLocked,
              });
              if (fittedSize.width === item.size.width && fittedSize.height === item.size.height) continue;
              if (next === previous) next = { ...previous };
              next[id] = { ...item, size: fittedSize };
              continue;
            }
            const { minWidth, minHeight } = getWindowMinBounds(id);
            const fitted = fitWindowBounds(item.position, item.size, viewport, {
              minWidth,
              minHeight,
              isAspectRatioLocked: item.isAspectRatioLocked,
            });
            if (
              fitted.position.x === item.position.x &&
              fitted.position.y === item.position.y &&
              fitted.size.width === item.size.width &&
              fitted.size.height === item.size.height
            ) {
              continue;
            }
            if (next === previous) next = { ...previous };
            next[id] = {
              ...item,
              position: fitted.position,
              size: fitted.size,
            };
          }
          return next;
        });
      });
    };
    window.addEventListener('resize', recalibrateWindowsForViewport, { passive: true });
    window.addEventListener('orientationchange', recalibrateWindowsForViewport, { passive: true });
    window.visualViewport?.addEventListener('resize', recalibrateWindowsForViewport, { passive: true });
    return () => {
      if (rafId) window.cancelAnimationFrame(rafId);
      window.removeEventListener('resize', recalibrateWindowsForViewport);
      window.removeEventListener('orientationchange', recalibrateWindowsForViewport);
      window.visualViewport?.removeEventListener('resize', recalibrateWindowsForViewport);
    };
  }, []);

  // 창 상태나 z-index 순서 변경 시 IndexedDB에 실시간 자동 동기화 (유휴 시간 우선 처리로 입력 지연 방지)
  const hasPersistedInitialRef = React.useRef(false);
  useEffect(() => {
    if (!isHydrated) return;
    if (!hasPersistedInitialRef.current) {
      hasPersistedInitialRef.current = true;
      return;
    }
    let idleId: number | null = null;
    const persist = () => {
      void saveAppState({ windows: windows as any, windowOrder: windowOrder as any });
    };
    const schedulePersist = () => {
      if (typeof window !== 'undefined' && 'requestIdleCallback' in window) {
        idleId = (window as any).requestIdleCallback(persist, { timeout: 1000 });
      } else {
        persist();
      }
    };
    const timer = window.setTimeout(schedulePersist, 400);
    window.addEventListener('pagehide', persist);
    return () => {
      window.clearTimeout(timer);
      if (idleId !== null && typeof window !== 'undefined' && 'cancelIdleCallback' in window) {
        (window as any).cancelIdleCallback(idleId);
      }
      window.removeEventListener('pagehide', persist);
    };
  }, [windows, windowOrder, isHydrated]);

  const bringToFront = useCallback((id: WindowId) => {
    setWindowOrder((prev) => {
      if (prev[prev.length - 1] === id) return prev;
      return [...prev.filter((wId) => wId !== id), id];
    });
  }, []);

  const openWindow = useCallback(
    (id: WindowId) => {
      if (isRetiredWindow(id) || id === 'diary') return;
      setOpenWindows((prev) => {
        if (prev.includes(id)) return prev;
        return [...prev, id];
      });

      setWindows((prev) => {
        const target = prev[id] || createDefaultFolderWindowState(id);
        const viewport = getViewportBounds();
        const { minWidth, minHeight } = getWindowMinBounds(id);
        const fittedSize = fitWindowSize(target.size, viewport, {
          minWidth,
          minHeight,
          isAspectRatioLocked: target.isAspectRatioLocked,
        });

        // 현재 열려 있는 다른 모달 창 개수 계산 (main_os 제외)
        const activeSubWindowsCount = Object.values(prev).filter(
          (w) => w.id !== 'main_os' && w.id !== id && w.isOpen && !w.isMinimized
        ).length;

        let nextPos = target.position;
        if (id !== 'main_os' && !target.isMaximized) {
          if (!target.isOpen || (target.position.x === 0 && target.position.y === 0)) {
            nextPos = computeCenteredWindowPosition(fittedSize, viewport, activeSubWindowsCount, {
              minWidth,
              minHeight,
              isAspectRatioLocked: target.isAspectRatioLocked,
            });
          } else {
            nextPos = fitWindowBounds(target.position, fittedSize, viewport, {
              minWidth,
              minHeight,
              isAspectRatioLocked: target.isAspectRatioLocked,
            }).position;
          }
        }

        return {
          ...prev,
          [id]: {
            ...target,
            isOpen: true,
            isMinimized: false,
            size: target.isMaximized ? target.size : fittedSize,
            position: nextPos,
          },
        };
      });
      bringToFront(id);
    },
    [bringToFront]
  );

  const closeWindow = useCallback((id: WindowId) => {
    setOpenWindows((prev) => prev.includes(id) ? prev.filter((wId) => wId !== id) : prev);
    setWindows((prev) => {
      const target = prev[id];
      if (!target?.isOpen) return prev;
      return {
        ...prev,
        [id]: {
          ...target,
          isOpen: false,
          isMinimized: false,
        },
      };
    });
  }, []);

  const minimizeWindow = useCallback((id: WindowId) => {
    setWindows((prev) => {
      const target = prev[id] || createDefaultFolderWindowState(id);
      if (target.isMinimized) return prev;
      return {
        ...prev,
        [id]: {
          ...target,
          isMinimized: true,
        },
      };
    });
  }, []);

  const toggleMaximizeWindow = useCallback(
    (id: WindowId) => {
      setWindows((prev) => {
        const target = prev[id] || createDefaultFolderWindowState(id);
        const nextMaximized = !target.isMaximized;
        if (nextMaximized) {
          return {
            ...prev,
            [id]: {
              ...target,
              isMaximized: true,
            },
          };
        }
        const viewport = getViewportBounds();
        const { minWidth, minHeight } = getWindowMinBounds(id);
        const fitted = fitWindowBounds(target.position, target.size, viewport, {
          minWidth,
          minHeight,
          isAspectRatioLocked: target.isAspectRatioLocked,
        });
        return {
          ...prev,
          [id]: {
            ...target,
            isMaximized: false,
            size: fitted.size,
            position:
              id !== 'main_os' && target.position.x === 0 && target.position.y === 0
                ? computeCenteredWindowPosition(fitted.size, viewport, 0, { minWidth, minHeight })
                : fitted.position,
          },
        };
      });
      bringToFront(id);
    },
    [bringToFront]
  );

  const setMaximizeWindow = useCallback(
    (id: WindowId, isMaximized: boolean) => {
      setWindows((prev) => {
        const target = prev[id] || createDefaultFolderWindowState(id);
        if (target.isMaximized === isMaximized) return prev;
        if (isMaximized) {
          return {
            ...prev,
            [id]: {
              ...target,
              isMaximized: true,
            },
          };
        }
        const viewport = getViewportBounds();
        const { minWidth, minHeight } = getWindowMinBounds(id);
        const fitted = fitWindowBounds(target.position, target.size, viewport, {
          minWidth,
          minHeight,
          isAspectRatioLocked: target.isAspectRatioLocked,
        });
        return {
          ...prev,
          [id]: {
            ...target,
            isMaximized: false,
            size: fitted.size,
            position:
              id !== 'main_os' && target.position.x === 0 && target.position.y === 0
                ? computeCenteredWindowPosition(fitted.size, viewport, 0, { minWidth, minHeight })
                : fitted.position,
          },
        };
      });
      bringToFront(id);
    },
    [bringToFront]
  );

  const togglePinWindow = useCallback((id: WindowId) => {
    setWindows((prev) => {
      const target = prev[id] || createDefaultFolderWindowState(id);
      const nextPinned = !target.isPinned;
      return {
        ...prev,
        [id]: {
          ...target,
          isPinned: nextPinned,
          position: id === 'main_os' && nextPinned ? { x: 0, y: 0 } : target.position,
        },
      };
    });
  }, []);

  const toggleAspectRatioLock = useCallback((id: WindowId) => {
    setWindows((prev) => {
      const target = prev[id] || createDefaultFolderWindowState(id);
      return {
        ...prev,
        [id]: {
          ...target,
          isAspectRatioLocked: !target.isAspectRatioLocked,
        },
      };
    });
  }, []);

  const updateWindowPosition = useCallback((id: WindowId, position: WindowPosition) => {
    setWindows((prev) => {
      const target = prev[id] || createDefaultFolderWindowState(id);
      if (target.isPinned || (target.position.x === position.x && target.position.y === position.y)) return prev;
      return {
        ...prev,
        [id]: {
          ...target,
          position,
        },
      };
    });
  }, []);

  const updateWindowSize = useCallback((id: WindowId, size: WindowSize) => {
    setWindows((prev) => {
      const target = prev[id] || createDefaultFolderWindowState(id);
      if (target.size.width === size.width && target.size.height === size.height) return prev;
      return {
        ...prev,
        [id]: {
          ...target,
          size,
        },
      };
    });
  }, []);

  const resetWindowPosition = useCallback((id: WindowId) => {
    setWindows((prev) => {
      const target = prev[id] || createDefaultFolderWindowState(id);
      if (target.position.x === 0 && target.position.y === 0) return prev;
      return {
        ...prev,
        [id]: {
          ...target,
          position: { x: 0, y: 0 },
        },
      };
    });
  }, []);

  const isWindowFocused = useCallback(
    (id: WindowId) => {
      const activeWindows = windowOrder.filter(
        (wId) => windows[wId]?.isOpen && !windows[wId]?.isMinimized
      );
      return activeWindows.length > 0 && activeWindows[activeWindows.length - 1] === id;
    },
    [windowOrder, windows]
  );

  const toggleWindow = useCallback(
    (id: WindowId) => {
      if (isRetiredWindow(id) || id === 'diary') return;
      const target = windows[id] || createDefaultFolderWindowState(id);
      if (!target.isOpen) {
        openWindow(id);
        return;
      }
      if (target.isMinimized) {
        openWindow(id);
        return;
      }
      if (isWindowFocused(id)) {
        minimizeWindow(id);
      } else {
        bringToFront(id);
      }
    },
    [windows, openWindow, minimizeWindow, bringToFront, isWindowFocused]
  );

  const getZIndex = useCallback(
    (id: WindowId) => {
      const idx = windowOrder.indexOf(id);
      return 20 + (idx === -1 ? 0 : idx * 2);
    },
    [windowOrder]
  );

  const contextValue = useMemo(
    () => ({
      windows,
      openWindows,
      windowOrder,
      openWindow,
      closeWindow,
      minimizeWindow,
      toggleWindow,
      toggleMaximizeWindow,
      setMaximizeWindow,
      togglePinWindow,
      toggleAspectRatioLock,
      bringToFront,
      updateWindowPosition,
      updateWindowSize,
      resetWindowPosition,
      getZIndex,
      isWindowFocused,
    }),
    [
      windows,
      openWindows,
      windowOrder,
      openWindow,
      closeWindow,
      minimizeWindow,
      toggleWindow,
      toggleMaximizeWindow,
      setMaximizeWindow,
      togglePinWindow,
      toggleAspectRatioLock,
      bringToFront,
      updateWindowPosition,
      updateWindowSize,
      resetWindowPosition,
      getZIndex,
      isWindowFocused,
    ]
  );

  return (
    <WindowManagerContext.Provider value={contextValue}>
      {children}
    </WindowManagerContext.Provider>
  );
};

export const useWindowManager = (): WindowManagerContextType => {
  const context = useContext(WindowManagerContext);
  if (!context) {
    throw new Error('useWindowManager must be used within a WindowManagerProvider');
  }
  return context;
};
