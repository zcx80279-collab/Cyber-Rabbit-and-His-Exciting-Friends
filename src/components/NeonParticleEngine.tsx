import React, { useState, useEffect, useCallback, useRef } from 'react';

// 간단한 파티클 인터페이스
interface Particle {
  id: number;
  x: number;
  y: number;
  color: string;
  angle: number;
  speed: number;
}

const MAX_ACTIVE_PARTICLES = 48;

export const NeonParticleEngine: React.FC = () => {
  const [particles, setParticles] = useState<Particle[]>([]);
  const timersRef = useRef<Set<ReturnType<typeof setTimeout>>>(new Set());

  const trigger = useCallback((e: CustomEvent) => {
    if (document.documentElement.classList.contains('cyber-animations-off')) return;
    const detail = e.detail;
    if (!detail || !Number.isFinite(detail.x) || !Number.isFinite(detail.y)) return;
    const { x, y } = detail;
    const newParticles: Particle[] = [];
    const newIds = new Set<number>();
    const colors = ['#00ff9d', '#ff00ff', '#00f3ff', '#ff4da6'];
    
    for (let i = 0; i < 8; i++) {
      const id = Date.now() + Math.random();
      newIds.add(id);
      newParticles.push({
        id,
        x,
        y,
        color: colors[Math.floor(Math.random() * colors.length)],
        angle: Math.random() * Math.PI * 2,
        speed: Math.random() * 5 + 2,
      });
    }

    setParticles((prev) => [...prev.slice(-(MAX_ACTIVE_PARTICLES - newParticles.length)), ...newParticles]);
    const timer = setTimeout(() => {
      timersRef.current.delete(timer);
      setParticles((prev) => prev.filter((p) => !newIds.has(p.id)));
    }, 600);
    timersRef.current.add(timer);
  }, []);

  useEffect(() => {
    const timers = timersRef.current;
    window.addEventListener('trigger-neon-particle', trigger as EventListener);
    return () => {
      window.removeEventListener('trigger-neon-particle', trigger as EventListener);
      timers.forEach((timer) => clearTimeout(timer));
      timers.clear();
    };
  }, [trigger]);

  if (particles.length === 0) return null;

  return (
    <div className="fixed inset-0 pointer-events-none z-[99999] overflow-hidden">
      {particles.map((p) => (
        <div
          key={p.id}
          className="absolute w-2 h-2 rounded-full animate-neon-particle"
          style={{
            left: p.x,
            top: p.y,
            backgroundColor: p.color,
            boxShadow: `0 0 8px 2px ${p.color}`,
            ['--particle-dx' as string]: `${Math.cos(p.angle) * p.speed * 18}px`,
            ['--particle-dy' as string]: `${Math.sin(p.angle) * p.speed * 18}px`,
          }}
        />
      ))}
    </div>
  );
};
