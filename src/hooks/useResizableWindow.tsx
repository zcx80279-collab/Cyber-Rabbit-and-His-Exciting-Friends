import { useState, useCallback, useRef, useEffect } from 'react';
import {
  useWindowManager,
  WindowId,
  WindowSize,
  createDefaultFolderWindowState,
} from '../context/WindowManagerContext';
import { getResizeCursorAxis } from '../utils/neonRabbitCursor';
import { getViewportBounds, TASKBAR_CLEARANCE, WINDOW_MARGIN } from '../utils/windowGeometry';

type ResizeDirection = 'n' | 's' | 'e' | 'w' | 'nw' | 'ne' | 'sw' | 'se';

export function useResizableWindow(
  windowId: WindowId,
  windowRef: React.RefObject<HTMLElement | null>,
  minSize: WindowSize = { width: 320, height: 240 }
) {
  const { windows, updateWindowSize, updateWindowPosition, setMaximizeWindow } = useWindowManager();
  const windowsRef = useRef(windows);
  windowsRef.current = windows;
  const [isResizing, setIsResizing] = useState<boolean>(false);
  const [, setDirection] = useState<ResizeDirection | null>(null);
  const cleanupRef = useRef<(() => void) | null>(null);
  useEffect(() => () => cleanupRef.current?.(), []);

  const startResize = useCallback((dir: ResizeDirection, e: React.PointerEvent | React.MouseEvent | React.TouchEvent) => {
    if (cleanupRef.current) return;
    const state = windowsRef.current[windowId] || createDefaultFolderWindowState(windowId);
    if (state.isPinned) return;
    if ('pointerType' in e) {
      if (e.pointerType === 'mouse' && e.button !== 0 && e.buttons !== 1) return;
    } else if ('button' in e && e.button !== 0) {
      return;
    }
    if ('touches' in e && e.touches.length !== 1) return;

    if (e.cancelable) e.preventDefault();
    e.stopPropagation();

    const targetEl = e.currentTarget as HTMLElement | null;
    const pointerId = 'pointerId' in e ? e.pointerId : null;
    if (pointerId !== null && targetEl && typeof targetEl.setPointerCapture === 'function') {
      try {
        targetEl.setPointerCapture(pointerId);
      } catch {
        // ignore fallback
      }
    }

    const point = 'touches' in e ? e.touches[0] : e;
    const startX = point.clientX;
    const startY = point.clientY;
    const el = windowRef.current;
    const rect = el?.getBoundingClientRect();
    const width = rect?.width || state.size.width;
    const height = rect?.height || state.size.height;
    const x = rect?.left ?? state.position.x;
    const y = rect?.top ?? state.position.y;

    if (state.isMaximized) {
      setMaximizeWindow(windowId, false);
      updateWindowSize(windowId, { width: Math.round(width), height: Math.round(height) });
      updateWindowPosition(windowId, { x: Math.round(x), y: Math.round(y) });
    }

    const { width: vw, height: vh } = getViewportBounds();
    const taskbarHeight = TASKBAR_CLEARANCE;
    const margin = WINDOW_MARGIN;
    const maxW = Math.max(120, vw - margin * 2);
    const maxH = Math.max(100, vh - taskbarHeight - margin);
    const minW = Math.min(minSize.width, maxW);
    const minH = Math.min(minSize.height, maxH);
    const clamp = (v: number, min: number, max: number) => Math.min(max, Math.max(min, v));

    const family = 'pointerId' in e ? 'pointer' : 'touches' in e ? 'touch' : 'mouse';
    const prevTransition = el ? el.style.transition : '';
    const prevUserSelect = document.body.style.userSelect;
    const prevTouchAction = document.body.style.touchAction;
    const prevCursor = document.body.style.cursor;

    if (el) {
      el.style.transition = 'none';
    }
    document.body.style.userSelect = 'none';
    document.body.style.touchAction = 'none';
    const resizeAxis = getResizeCursorAxis(dir);
    document.documentElement.dataset.cyberResize = resizeAxis;
    document.body.style.cursor =
      resizeAxis === 'ns'
        ? 'ns-resize'
        : resizeAxis === 'ew'
        ? 'ew-resize'
        : resizeAxis === 'nwse'
        ? 'nwse-resize'
        : 'nesw-resize';

    let frame = 0;
    let hasResized = false;
    let pending: { width: number; height: number; x: number; y: number } = {
      width: Math.round(width),
      height: Math.round(height),
      x: Math.round(x),
      y: Math.round(y),
    };

    const applyVisualSize = () => {
      frame = 0;
      if (el) {
        el.style.position = 'fixed';
        el.style.left = `${pending.x}px`;
        el.style.top = `${pending.y}px`;
        el.style.right = 'auto';
        el.style.bottom = 'auto';
        el.style.width = `${pending.width}px`;
        el.style.height = `${pending.height}px`;
      } else {
        updateWindowSize(windowId, { width: pending.width, height: pending.height });
        updateWindowPosition(windowId, { x: pending.x, y: pending.y });
      }
    };

    const move = (event: Event) => {
      if (pointerId !== null && (event as PointerEvent).pointerId !== pointerId) return;
      const touch = event as TouchEvent;
      if (family === 'touch') {
        if (touch.touches.length !== 1) return;
        if (event.cancelable) event.preventDefault();
      }
      const pt = family === 'touch' ? touch.touches[0] : (event as MouseEvent);
      const dx = pt.clientX - startX;
      const dy = pt.clientY - startY;
      if (Math.abs(dx) > 0 || Math.abs(dy) > 0) {
        hasResized = true;
      }

      const rightEdge = x + width;
      const bottomEdge = y + height;

      let wMax = maxW;
      let hMax = maxH;
      if (dir.includes('e')) wMax = Math.max(minW, vw - margin - x);
      if (dir.includes('w')) wMax = Math.max(minW, rightEdge - margin);
      if (dir.includes('s')) hMax = Math.max(minH, vh - taskbarHeight - y);
      if (dir.includes('n')) hMax = Math.max(minH, bottomEdge - margin);

      let w = clamp(width + (dir.includes('w') ? -dx : dir.includes('e') ? dx : 0), minW, wMax);
      let h = clamp(height + (dir.includes('n') ? -dy : dir.includes('s') ? dy : 0), minH, hMax);

      if (state.isAspectRatioLocked) {
        const horizontal =
          dir === 'e' ||
          dir === 'w' ||
          (dir.length === 2 && Math.abs(dx / width) >= Math.abs(dy / height));
        const factor = clamp(
          horizontal ? w / width : h / height,
          Math.max(minW / width, minH / height),
          Math.min(wMax / width, hMax / height)
        );
        w = width * factor;
        h = height * factor;
      }

      pending = {
        width: Math.round(w),
        height: Math.round(h),
        x: Math.round(dir.includes('w') ? rightEdge - w : x),
        y: Math.round(dir.includes('n') ? bottomEdge - h : y),
      };
      if (!frame) frame = requestAnimationFrame(applyVisualSize);
    };

    const finish = (event?: Event) => {
      if (event && pointerId !== null && 'pointerId' in event && (event as PointerEvent).pointerId !== pointerId) return;
      if (pointerId !== null && targetEl && typeof targetEl.releasePointerCapture === 'function') {
        try {
          if (targetEl.hasPointerCapture(pointerId)) {
            targetEl.releasePointerCapture(pointerId);
          }
        } catch {
          // ignore
        }
      }
      if (frame) {
        cancelAnimationFrame(frame);
        frame = 0;
      }
      window.removeEventListener(family + 'move', move);
      window.removeEventListener(
        family === 'mouse' ? 'mouseup' : family === 'touch' ? 'touchend' : 'pointerup',
        finish
      );
      window.removeEventListener(family + 'cancel', finish);
      window.removeEventListener('blur', finish);
      if (targetEl) {
        targetEl.removeEventListener('lostpointercapture', finish);
      }

      if (el) {
        el.style.transition = prevTransition;
      }
      delete document.documentElement.dataset.cyberResize;
      document.body.style.cursor = prevCursor;
      document.body.style.userSelect = prevUserSelect;
      document.body.style.touchAction = prevTouchAction;
      cleanupRef.current = null;

      if (hasResized) {
        updateWindowSize(windowId, { width: pending.width, height: pending.height });
        updateWindowPosition(windowId, { x: pending.x, y: pending.y });
      }
      document.documentElement.classList.remove('cyber-window-interacting');
      setIsResizing(false);
      setDirection(null);
    };

    cleanupRef.current = () => finish();
    setIsResizing(true);
    document.documentElement.classList.add('cyber-window-interacting');
    setDirection(dir);
    window.addEventListener(family + 'move', move, { passive: family !== 'touch' });
    window.addEventListener(
      family === 'mouse' ? 'mouseup' : family === 'touch' ? 'touchend' : 'pointerup',
      finish
    );
    window.addEventListener(family + 'cancel', finish);
    window.addEventListener('blur', finish);
    if (targetEl) {
      targetEl.addEventListener('lostpointercapture', finish);
    }
  }, [windowId, windowRef, minSize.width, minSize.height, updateWindowSize, updateWindowPosition, setMaximizeWindow]);

  const createHandle = (dir: ResizeDirection, className: string) => ({
    onPointerDown: (e: React.PointerEvent) => startResize(dir, e),
    onMouseDown: (e: React.MouseEvent) => startResize(dir, e),
    onTouchStart: (e: React.TouchEvent) => startResize(dir, e),
    'data-resize-handle': 'true',
    'data-resize-dir': dir,
    className: `absolute ${className} z-[45] select-none touch-none`,
  });

  return {
    isResizing,
    resizeHandles: (
      <>
        {/* Edges: wide hit targets extending cleanly across border for PC mouse & tablet touch */}
        <div {...createHandle('n', '-top-3 left-10 right-32 h-5 cursor-ns-resize')} />
        <div {...createHandle('s', '-bottom-3 left-10 right-10 h-6 cursor-ns-resize')} />
        <div {...createHandle('e', '-right-3 top-12 bottom-10 w-6 cursor-ew-resize')} />
        <div {...createHandle('w', '-left-3 top-10 bottom-10 w-6 cursor-ew-resize')} />

        {/* Corners */}
        <div {...createHandle('nw', '-top-3 -left-3 w-10 h-10 cursor-nwse-resize')} />
        <div {...createHandle('ne', '-top-3.5 -right-3.5 w-6 h-6 cursor-nesw-resize')} />
        <div {...createHandle('sw', '-bottom-3 -left-3 w-10 h-10 cursor-nesw-resize')} />
        <div {...createHandle('se', '-bottom-3.5 -right-3.5 w-11 h-11 cursor-nwse-resize flex items-end justify-end p-3.5')}>
          <div className="w-2.5 h-2.5 border-r-2 border-b-2 border-[#00ff9d] pointer-events-none" />
        </div>
      </>
    ),
    resizeHandleProps: {
      onPointerDown: (e: React.PointerEvent) => startResize('se', e),
      onMouseDown: (e: React.MouseEvent) => startResize('se', e),
      onTouchStart: (e: React.TouchEvent) => startResize('se', e),
      'data-resize-handle': 'true',
      'data-resize-dir': 'se',
      className:
        'absolute -bottom-3.5 -right-3.5 w-11 h-11 cursor-nwse-resize flex items-end justify-end p-3.5 z-[45] select-none touch-none',
      children: <div className="w-2.5 h-2.5 border-r-2 border-b-2 border-[#00ff9d] pointer-events-none" />,
    },
  };
}
