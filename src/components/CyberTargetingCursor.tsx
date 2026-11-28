import React, { useState, useEffect, useRef } from 'react';

interface ClickTargetPulse {
  id: number;
  x: number;
  y: number;
}

export const CyberTargetingCursor: React.FC = () => {
  const [pulses, setPulses] = useState<ClickTargetPulse[]>([]);
  const [isPointer, setIsPointer] = useState<boolean>(false);
  const [isDown, setIsDown] = useState<boolean>(false);
  const reticleRef = useRef<HTMLDivElement | null>(null);
  const posRef = useRef<{ x: number; y: number; visible: boolean }>({
    x: -100,
    y: -100,
    visible: false,
  });
  const nextId = useRef<number>(1);
  const pulseTimersRef = useRef<Set<ReturnType<typeof setTimeout>>>(new Set());

  useEffect(() => {
    const timers = pulseTimersRef.current;
    let rafId = 0;
    let lastTarget: EventTarget | null = null;
    let lastInteractive = false;

    const flushPosition = () => {
      rafId = 0;
      const el = reticleRef.current;
      if (!el) return;
      const { x, y, visible } = posRef.current;
      el.style.visibility = visible ? 'visible' : 'hidden';
      el.style.transform = `translate3d(${x}px, ${y}px, 0)`;
    };

    const handlePointerMove = (e: PointerEvent) => {
      posRef.current.x = e.clientX;
      posRef.current.y = e.clientY;
      posRef.current.visible = e.clientX >= 0 && e.clientY >= 0;
      if (!rafId) {
        rafId = window.requestAnimationFrame(flushPosition);
      }

      // Detect clickable elements under cursor (skip DOM traversal if target unchanged)
      if (e.target !== lastTarget) {
        lastTarget = e.target;
        const target = e.target as HTMLElement | null;
        const nextInteractive = Boolean(
          target &&
            (target.tagName === 'BUTTON' ||
              target.tagName === 'A' ||
              target.tagName === 'INPUT' ||
              target.tagName === 'SELECT' ||
              target.tagName === 'TEXTAREA' ||
              target.onclick !== null ||
              target.classList.contains('cursor-pointer') ||
              target.closest('button, a, select, input, [role="button"]'))
        );
        if (nextInteractive !== lastInteractive) {
          lastInteractive = nextInteractive;
          setIsPointer(nextInteractive);
        }
      }
    };

    const handlePointerDown = (e: MouseEvent) => {
      setIsDown(true);
      if (document.documentElement.classList.contains('cyber-animations-off')) return;
      const id = nextId.current++;
      setPulses((prev) => [...prev.slice(-8), { id, x: e.clientX, y: e.clientY }]);

      const timer = setTimeout(() => {
        timers.delete(timer);
        setPulses((prev) => prev.filter((p) => p.id !== id));
      }, 550);
      timers.add(timer);
    };

    const handlePointerUp = () => {
      setIsDown(false);
    };

    window.addEventListener('pointermove', handlePointerMove, { passive: true });
    window.addEventListener('mousedown', handlePointerDown);
    window.addEventListener('mouseup', handlePointerUp);

    return () => {
      if (rafId) {
        window.cancelAnimationFrame(rafId);
      }
      window.removeEventListener('pointermove', handlePointerMove);
      window.removeEventListener('mousedown', handlePointerDown);
      window.removeEventListener('mouseup', handlePointerUp);
      timers.forEach((timer) => clearTimeout(timer));
      timers.clear();
    };
  }, []);

  return (
    <div className="pointer-events-none fixed inset-0 z-[99999] overflow-hidden">
      {/* Active Cursor Reticle Follower */}
      <div
        ref={reticleRef}
        className="fixed top-0 left-0 -translate-x-1/2 -translate-y-1/2"
        style={{
          transform: `translate3d(${posRef.current.x}px, ${posRef.current.y}px, 0)`,
          visibility: posRef.current.visible ? 'visible' : 'hidden',
        }}
      >
        <svg
          width="32"
          height="32"
          viewBox="0 0 32 32"
          fill="none"
          className={`overflow-visible transition-transform duration-75 ease-out ${
            isDown ? 'scale-75' : isPointer ? 'scale-110' : 'scale-100'
          }`}
        >
          {/* Outer Rotating Crosshair Ring */}
          <circle
            cx="16"
            cy="16"
            r="10"
            stroke={isPointer ? '#ff7af6' : '#00f3ff'}
            strokeWidth="1.2"
            strokeDasharray="12 6"
            className="animate-spin-slow opacity-80"
            style={{ filter: `drop-shadow(0 0 4px ${isPointer ? '#ff7af6' : '#00f3ff'})` }}
          />
          {/* Corner Bracket Locks */}
          <path
            d="M 8 12 V 8 H 12 M 20 8 H 24 V 12 M 24 20 V 24 H 20 M 12 24 H 8 V 20"
            stroke={isPointer ? '#ff7af6' : '#00f3ff'}
            strokeWidth="1.5"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
          {/* Center Target Dot */}
          <circle
            cx="16"
            cy="16"
            r="2"
            fill={isDown ? '#ffffff' : isPointer ? '#ff7af6' : '#00f3ff'}
            style={{ filter: 'drop-shadow(0 0 5px #ffffff)' }}
          />
        </svg>
      </div>

      {/* Click Targeting Contract-Expand Pulses */}
      {pulses.map((p) => (
        <div
          key={p.id}
          className="absolute top-0 left-0 -translate-x-1/2 -translate-y-1/2 animate-cyber-target-pulse"
          style={{ left: `${p.x}px`, top: `${p.y}px` }}
        >
          <svg
            width="64"
            height="64"
            viewBox="0 0 64 64"
            fill="none"
            className="overflow-visible"
          >
            {/* Outer Contracting / Expanding Cyan Reticle */}
            <circle
              cx="32"
              cy="32"
              r="22"
              stroke="#00f3ff"
              strokeWidth="2"
              className="animate-cyber-target-ring"
              style={{ filter: 'drop-shadow(0 0 8px #00f3ff) drop-shadow(0 0 14px #d946ef)' }}
            />
            {/* Inner Pink Pulsing Reticle */}
            <circle
              cx="32"
              cy="32"
              r="12"
              stroke="#f472b6"
              strokeWidth="1.8"
              strokeDasharray="8 6"
              className="animate-spin-fast"
            />
            {/* Crosshair Ticks */}
            <line x1="32" y1="4" x2="32" y2="14" stroke="#ffffff" strokeWidth="2" strokeLinecap="round" />
            <line x1="32" y1="50" x2="32" y2="60" stroke="#ffffff" strokeWidth="2" strokeLinecap="round" />
            <line x1="4" y1="32" x2="14" y2="32" stroke="#ffffff" strokeWidth="2" strokeLinecap="round" />
            <line x1="50" y1="32" x2="60" y2="32" stroke="#ffffff" strokeWidth="2" strokeLinecap="round" />
            
            {/* Corner Locks */}
            <path
              d="M 12 20 V 12 H 20 M 44 12 H 52 V 20 M 52 44 V 52 H 44 M 20 52 H 12 V 44"
              stroke="#00f3ff"
              strokeWidth="2"
              strokeLinecap="round"
            />
          </svg>
          <span className="absolute top-full left-1/2 -translate-x-1/2 mt-1 text-[9px] font-mono font-extrabold text-[#00f3ff] tracking-widest whitespace-nowrap drop-shadow-[0_0_6px_#00f3ff] animate-fade-out">
            TARGET LOCK
          </span>
        </div>
      ))}
    </div>
  );
};
