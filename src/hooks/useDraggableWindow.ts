import React, { useState, useRef, useEffect, useCallback } from 'react';
import {
  WindowId,
  useWindowManager,
  createDefaultFolderWindowState,
} from '../context/WindowManagerContext';

import { getViewportBounds, TASKBAR_CLEARANCE, WINDOW_MARGIN } from '../utils/windowGeometry';

interface UseDraggableWindowOptions {
  onPlaySound?: (freq: number, duration?: number) => void;
}

export function useDraggableWindow(
  windowId: WindowId,
  windowRef?: React.RefObject<HTMLElement | null>,
  options?: UseDraggableWindowOptions
) {
  const {
    windows,
    bringToFront,
    updateWindowPosition,
    resetWindowPosition,
    getZIndex,
  } = useWindowManager();

  const windowState = windows[windowId] || createDefaultFolderWindowState(windowId);
  const { position, isMaximized, isPinned } = windowState;

  const [isDragging, setIsDragging] = useState(false);
  const cleanupRef = useRef<(() => void) | null>(null);
  const lastPointerDownAtRef = useRef<number>(0);
  useEffect(() => () => cleanupRef.current?.(), []);

  // 최신 상태를 ref로 보관하여 이벤트 리스너 내부에서 최신값 참조
  const stateRef = useRef({ position, isMaximized, isPinned });
  useEffect(() => {
    stateRef.current = { position, isMaximized, isPinned };
  }, [position, isMaximized, isPinned]);

  const isInteractiveTarget = (target: EventTarget | null): boolean => {
    if (!(target instanceof HTMLElement)) return false;
    return Boolean(
      target.closest(
        'button, input, textarea, select, a, label, [role="button"], [data-no-drag="true"], [data-resize-handle="true"]'
      )
    );
  };

  const handlePointerDown = useCallback(
    (
      e: React.PointerEvent<HTMLElement> | React.MouseEvent<HTMLElement> | React.TouchEvent<HTMLElement>
    ) => {
      if (cleanupRef.current) return;
      const now = Date.now();
      if ('pointerId' in e) {
        lastPointerDownAtRef.current = now;
      } else if (now - lastPointerDownAtRef.current < 350) {
        return;
      }
      bringToFront(windowId);
      const particleX = (e as any).clientX;
      const particleY = (e as any).clientY;
      if (Number.isFinite(particleX) && Number.isFinite(particleY)) {
        window.requestAnimationFrame(() => {
          window.dispatchEvent(new CustomEvent('trigger-neon-particle', {
            detail: { x: particleX, y: particleY }
          }));
        });
      }

      const { position: currentPos, isMaximized: max, isPinned: pin } = stateRef.current;
      // Maximized windows keep their viewport size until explicitly restored.
      if (pin || max) return;

      let clientX = 0;
      let clientY = 0;
      let pointerId: number | null = null;
      let targetEl: HTMLElement | null = null;

      if ('pointerId' in e) {
        if (e.pointerType === 'mouse' && e.button !== 0 && e.buttons !== 1) return;
        clientX = e.clientX;
        clientY = e.clientY;
        pointerId = e.pointerId;
        targetEl = e.currentTarget as HTMLElement;
      } else if ('touches' in e) {
        if (e.touches.length !== 1) return;
        clientX = e.touches[0].clientX;
        clientY = e.touches[0].clientY;
      } else {
        if (e.button !== 0) return;
        clientX = e.clientX;
        clientY = e.clientY;
      }

      if (isInteractiveTarget(e.target)) return;

      if (e.cancelable) {
        e.preventDefault();
      }
      e.stopPropagation();

      if (pointerId !== null && targetEl && typeof targetEl.setPointerCapture === 'function') {
        try {
          targetEl.setPointerCapture(pointerId);
        } catch {
          // ignore fallback
        }
      }

      const el = windowRef?.current || null;
      let startPosX = currentPos.x;
      let startPosY = currentPos.y;
      let startRectLeft = currentPos.x;
      let startRectTop = currentPos.y;
      let width = 400;
      let height = 300;

      if (el) {
        const rect = el.getBoundingClientRect();
        width = rect.width;
        height = rect.height;
        startRectLeft = Math.round(rect.left);
        startRectTop = Math.round(rect.top);
        if (currentPos.x === 0 && currentPos.y === 0) {
          startPosX = startRectLeft;
          startPosY = startRectTop;
        }
      }

      const startPointerX = clientX;
      const startPointerY = clientY;

      const prevUserSelect = document.body.style.userSelect;
      const prevTouchAction = document.body.style.touchAction;
      const prevTransform = el ? el.style.transform : '';
      const prevTransition = el ? el.style.transition : '';
      const prevWillChange = el ? el.style.willChange : '';

      document.body.style.userSelect = 'none';
      document.body.style.touchAction = 'none';
      if (el) {
        el.style.transition = 'none';
        el.style.willChange = 'transform';
      }
      setIsDragging(true);
      document.documentElement.classList.add('cyber-window-interacting');

      const clampDelta = (targetLeft: number, targetTop: number) => {
        let nextX = targetLeft;
        let nextY = targetTop;

        if (width > 0) {
          const { width: vw, height: vh } = getViewportBounds();
          const minTop = WINDOW_MARGIN;
          const maxTop =
            height > 0 && height <= vh - TASKBAR_CLEARANCE - WINDOW_MARGIN
              ? Math.max(minTop, vh - height - TASKBAR_CLEARANCE)
              : Math.max(minTop, vh - TASKBAR_CLEARANCE - 48);

          const minLeft =
            width <= vw - WINDOW_MARGIN * 2 ? WINDOW_MARGIN : Math.min(WINDOW_MARGIN, -(width - 180));
          const maxLeft =
            width <= vw - WINDOW_MARGIN * 2 ? vw - width - WINDOW_MARGIN : Math.max(WINDOW_MARGIN, vw - 180);

          nextX = Math.round(Math.min(Math.max(targetLeft, minLeft), maxLeft));
          nextY = Math.round(Math.min(Math.max(targetTop, minTop), maxTop));
        }

        return { x: nextX, y: nextY };
      };

      let frame = 0;
      let hasMoved = false;
      let latestPos: { x: number; y: number } = { x: startRectLeft, y: startRectTop };

      const applyVisualPosition = () => {
        frame = 0;
        if (el) {
          const offsetX = latestPos.x - startRectLeft;
          const offsetY = latestPos.y - startRectTop;
          el.style.transform = `translate3d(${offsetX}px, ${offsetY}px, 0)`;
        } else {
          updateWindowPosition(windowId, latestPos);
        }
      };

      const handlePointerMove = (moveEvent: PointerEvent | MouseEvent | TouchEvent) => {
        let moveX = 0;
        let moveY = 0;

        if ('pointerId' in moveEvent && pointerId !== null) {
          if ((moveEvent as PointerEvent).pointerId !== pointerId) return;
          moveX = (moveEvent as PointerEvent).clientX;
          moveY = (moveEvent as PointerEvent).clientY;
        } else if ('touches' in moveEvent) {
          if ((moveEvent as TouchEvent).touches.length !== 1) return;
          if (moveEvent.cancelable) moveEvent.preventDefault();
          moveX = (moveEvent as TouchEvent).touches[0].clientX;
          moveY = (moveEvent as TouchEvent).touches[0].clientY;
        } else if ('clientX' in moveEvent) {
          moveX = (moveEvent as MouseEvent).clientX;
          moveY = (moveEvent as MouseEvent).clientY;
        }

        const dx = moveX - startPointerX;
        const dy = moveY - startPointerY;
        if (Math.abs(dx) > 0 || Math.abs(dy) > 0) {
          hasMoved = true;
        }
        latestPos = clampDelta(startPosX + dx, startPosY + dy);
        if (!frame) frame = window.requestAnimationFrame(applyVisualPosition);
      };

      const handlePointerEnd = (endEvent: Event) => {
        if ('pointerId' in endEvent && pointerId !== null) {
          if ((endEvent as PointerEvent).pointerId !== pointerId) return;
          if (targetEl && typeof targetEl.releasePointerCapture === 'function') {
            try {
              if (targetEl.hasPointerCapture(pointerId)) {
                targetEl.releasePointerCapture(pointerId);
              }
            } catch {
              // ignore
            }
          }
        }

        if (frame) {
          window.cancelAnimationFrame(frame);
          frame = 0;
        }

        cleanupRef.current = null;
        window.removeEventListener('pointermove', handlePointerMove as EventListener);
        window.removeEventListener('pointerup', handlePointerEnd);
        window.removeEventListener('pointercancel', handlePointerEnd);
        window.removeEventListener('mousemove', handlePointerMove as EventListener);
        window.removeEventListener('mouseup', handlePointerEnd);
        window.removeEventListener('touchmove', handlePointerMove as EventListener);
        window.removeEventListener('touchend', handlePointerEnd);
        window.removeEventListener('touchcancel', handlePointerEnd);
        window.removeEventListener('blur', handlePointerEnd);
        if (targetEl) {
          targetEl.removeEventListener('lostpointercapture', handlePointerEnd);
        }

        if (el) {
          el.style.transform = prevTransform;
          el.style.transition = prevTransition;
          el.style.willChange = prevWillChange;
        }
        document.body.style.userSelect = prevUserSelect;
        document.body.style.touchAction = prevTouchAction;

        if (hasMoved) {
          updateWindowPosition(windowId, latestPos);
        }
        document.documentElement.classList.remove('cyber-window-interacting');
        setIsDragging(false);
      };

      cleanupRef.current = () => handlePointerEnd(new Event('cancel'));
      window.addEventListener('blur', handlePointerEnd);

      if ('pointerId' in e) {
        window.addEventListener('pointermove', handlePointerMove as EventListener, { passive: true });
        window.addEventListener('pointerup', handlePointerEnd);
        window.addEventListener('pointercancel', handlePointerEnd);
        if (targetEl) {
          targetEl.addEventListener('lostpointercapture', handlePointerEnd);
        }
      } else if (!('touches' in e)) {
        window.addEventListener('mousemove', handlePointerMove as EventListener);
        window.addEventListener('mouseup', handlePointerEnd);
      } else {
        window.addEventListener('touchmove', handlePointerMove as EventListener, { passive: false });
        window.addEventListener('touchend', handlePointerEnd);
        window.addEventListener('touchcancel', handlePointerEnd);
      }
    },
    [windowId, bringToFront, windowRef, updateWindowPosition]
  );

  const handleDoubleClick = useCallback(
    (e: React.MouseEvent<HTMLElement>) => {
      if (isInteractiveTarget(e.target) || isPinned) return;
      resetWindowPosition(windowId);
      if (options?.onPlaySound) {
        options.onPlaySound(660, 0.08);
      }
    },
    [windowId, isPinned, resetWindowPosition, options]
  );

  const hasOffset = position.x !== 0 || position.y !== 0;

  return {
    isDragging,
    position,
    titleBarProps: {
      onPointerDown: handlePointerDown,
      onMouseDown: handlePointerDown,
      onTouchStart: handlePointerDown,
      onDoubleClick: handleDoubleClick,
      className: isPinned || isMaximized
        ? 'cursor-default select-none'
        : isDragging
        ? 'cursor-grabbing select-none'
        : 'cursor-grab select-none',
      style: {
        touchAction: isPinned || isMaximized ? 'auto' : ('none' as const),
        userSelect: 'none' as const,
      },
      title: isPinned
        ? '창 위치가 고정되어 있습니다 (우측 상단 핀 아이콘으로 해제 가능)'
        : isMaximized
        ? '확대 상태 유지 (크기 복원 버튼으로 해제)'
        : '드래그하여 창 이동 (더블클릭 시 중앙 위치로 초기화)',
    },
    windowStyle: {
      position: isMaximized ? undefined : hasOffset ? 'fixed' : undefined,
      left: isMaximized ? undefined : hasOffset ? `${position.x}px` : undefined,
      top: isMaximized ? undefined : hasOffset ? `${position.y}px` : undefined,
      right: isMaximized ? undefined : hasOffset ? 'auto' : undefined,
      bottom: isMaximized ? undefined : hasOffset ? 'auto' : undefined,
      width: isMaximized ? undefined : windowState.size?.width ? `${windowState.size.width}px` : undefined,
      height: isMaximized ? undefined : windowState.size?.height ? `${windowState.size.height}px` : undefined,
      zIndex: getZIndex(windowId),
      transition: isDragging ? 'none' : undefined,
      userSelect: isDragging ? ('none' as const) : undefined,
    } as React.CSSProperties,
  };
}
