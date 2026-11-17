import React, { memo } from 'react';
import type { LucideIcon } from 'lucide-react';

export interface InteriorNavItem { id: string; label: string; icon: LucideIcon; count?: number; }
export const InteriorNav = memo(function InteriorNav({ items, active, onSelect, label }: {
  items: InteriorNavItem[]; active: string; onSelect: (id: string) => void; label: string;
}) {
  return <nav className="interior-nav" aria-label={label}>{items.map(item => <button key={item.id} type="button" className="cyber-interactive"
    aria-current={active === item.id ? 'page' : undefined} onClick={() => onSelect(item.id)}>
    <item.icon size={15} /><span>{item.label}</span>{item.count !== undefined && <small>{item.count}</small>}
  </button>)}</nav>;
});

export const NeonFolderIllustration = memo(function NeonFolderIllustration() {
  return <svg className="interior-folder-art" viewBox="0 0 360 225" fill="none" aria-hidden="true">
    <path d="M12 190H348M40 205H320M55 164L180 99L311 164L180 220Z" stroke="currentColor" opacity=".12" />
    <ellipse cx="182" cy="172" rx="127" ry="23" stroke="currentColor" opacity=".45" transform="rotate(-12 182 172)" />
    <ellipse cx="182" cy="170" rx="100" ry="16" stroke="var(--frame-secondary)" opacity=".6" transform="rotate(13 182 170)" />
    <path d="M110 72V59L158 68L173 83L248 98V170L110 145Z" fill="#9d47b12e" stroke="currentColor" strokeWidth="2" />
    <path d="M108 93L144 99L157 90L250 109L237 175L103 148Z" fill="#c865e540" stroke="currentColor" strokeWidth="2" />
    <path d="M115 104L234 123" stroke="#ffe1fa" opacity=".6" />
    <path d="M174 117C178 108 196 112 194 122C193 128 184 127 183 133" stroke="#fff0fb" strokeWidth="4" strokeLinecap="round" />
    <circle cx="182" cy="142" r="2.5" fill="#fff0fb" />
    <g stroke="var(--frame-secondary)" opacity=".75"><path d="M51 85L90 75V102L51 112Z" /><path d="M58 88L83 82M58 94L77 88M58 101L80 95" />
    <path d="M275 62L310 72V96L275 86Z" /><path d="M281 72L302 78M281 79L296 83" /></g>
    <path d="M70 153V162M65 158H75M288 135V143M284 139H292M233 43V51M229 47H237" stroke="currentColor" />
    <circle cx="94" cy="52" r="2" fill="currentColor" /><circle cx="303" cy="118" r="2" fill="currentColor" />
  </svg>;
});
