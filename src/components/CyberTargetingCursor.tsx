import React, { useEffect, useRef } from 'react';

const MAX_ACTIVE_PULSES = 2;
const CLICK_PULSE_CLEANUP_MS = 230;

/**
 * CyberTargetingCursor (Neon Rabbit Pointer Click Feedback Layer)
 *
 * 성능 최적화 설계:
 * - 모든 커서 모양은 CSS 네이티브 `cursor: url('/assets/cursor/*.svg')`로 처리합니다.
 * - `pointermove` 리스너, `requestAnimationFrame` 루프, 상시 마우스 추적 DOM,
 *   React 상태 갱신(`useState`), 잔상/파티클/지속 발광 애니메이션을 일절 사용하지 않습니다.
 * - 마우스 주 클릭(pointerdown) 시에만 190ms짜리 짧은 원형 발광 링을 일시 생성한 뒤
 *   애니메이션 종료 즉시 DOM에서 제거합니다.
 */
export const CyberTargetingCursor: React.FC = () => {
  const layerRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const timers = new Set<ReturnType<typeof setTimeout>>();
    const reducedMotionQuery =
      typeof window.matchMedia === 'function'
        ? window.matchMedia('(prefers-reduced-motion: reduce)')
        : null;

    const handlePointerDown = (e: PointerEvent) => {
      if (e.button !== 0 || e.pointerType === 'touch') return;
      if (document.documentElement.classList.contains('cyber-animations-off')) return;
      if (reducedMotionQuery?.matches) return;

      const layer = layerRef.current;
      if (!layer) return;

      while (layer.childElementCount >= MAX_ACTIVE_PULSES) {
        layer.firstElementChild?.remove();
      }

      const ring = document.createElement('span');
      ring.className = 'nr-click-pulse';
      ring.style.left = `${e.clientX}px`;
      ring.style.top = `${e.clientY}px`;

      let removed = false;
      const cleanup = () => {
        if (removed) return;
        removed = true;
        clearTimeout(fallbackTimer);
        timers.delete(fallbackTimer);
        ring.remove();
      };

      const fallbackTimer = setTimeout(cleanup, CLICK_PULSE_CLEANUP_MS);
      timers.add(fallbackTimer);

      ring.addEventListener('animationend', cleanup, { once: true });
      layer.appendChild(ring);
    };

    window.addEventListener('pointerdown', handlePointerDown, { passive: true });

    return () => {
      window.removeEventListener('pointerdown', handlePointerDown);
      timers.forEach((timer) => clearTimeout(timer));
      timers.clear();
      if (layerRef.current) {
        layerRef.current.replaceChildren();
      }
    };
  }, []);

  return (
    <div
      ref={layerRef}
      aria-hidden="true"
      className="pointer-events-none fixed inset-0 z-[99999] overflow-hidden"
    />
  );
};
