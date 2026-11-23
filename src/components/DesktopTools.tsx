import React, {useState, useRef} from 'react';
export function logActivity(text: string) {
  let items: Array<{text: string; time: number}> = [];
  try { const raw = JSON.parse(localStorage.getItem('desktop_activity') || '[]'); if (Array.isArray(raw)) items = raw.filter(item => item && typeof item.text === 'string' && Number.isFinite(item.time)); } catch {}
  const latest = items[0];
  if (latest?.text === text && Date.now() - latest.time < 1000) return;
  items = [{text, time: Date.now()}, ...items].slice(0, 60);
  try { localStorage.setItem('desktop_activity', JSON.stringify(items)); } catch {}
  window.dispatchEvent(new Event('desktop_activity'));
}
export function DesktopIcon({ id, title, onOpen, children, defaultPosition }: React.PropsWithChildren<{
  id: string;
  title: string;
  onOpen: () => void;
  defaultPosition?: { x: number; y: number };
}>) {
  const [pos, setPos] = useState(() => {
    try {
      return JSON.parse(localStorage.getItem(`${id}_position`) || 'null') || defaultPosition || { x: 20, y: 20 };
    } catch {
      return defaultPosition || { x: 20, y: 20 };
    }
  });
  const drag = useRef<any>(null);
  const moved = useRef(false);

  return (
    <button
      type="button"
      style={{ position: 'absolute', left: pos.x, top: pos.y, width: 90, touchAction: 'none' }}
      data-desktop-icon={id}
      className="desktop-icon flex flex-col items-center rounded p-2 text-white hover:bg-white/10 focus:bg-white/10 cyber-interactive"
      onPointerDown={e => {
        if (e.button !== 0) return;
        e.stopPropagation();
        moved.current = false;
        drag.current = { x: e.clientX, y: e.clientY, pos };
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
        const bounds = e.currentTarget.parentElement!.getBoundingClientRect();
        setPos({ x: Math.max(0, Math.min(bounds.width - 90, d.pos.x + dx)), y: Math.max(0, Math.min(bounds.height - 100, d.pos.y + dy)) });
      }}
      onPointerUp={() => {
        drag.current = null;
        try { localStorage.setItem(`${id}_position`, JSON.stringify(pos)); } catch {}
      }}
      onPointerCancel={() => { drag.current = null; }}
      onClick={e => { e.stopPropagation(); if (!moved.current) onOpen(); }}
      onDoubleClick={e => e.stopPropagation()}
    >
      {children}
      <span className="text-[11px] text-center drop-shadow">{title}</span>
    </button>
  );
}
