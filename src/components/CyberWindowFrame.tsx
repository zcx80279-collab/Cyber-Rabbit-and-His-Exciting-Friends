import React, { memo, useState, useEffect, useRef } from 'react';
import { Minus, Square, X } from 'lucide-react';
import { useWindowManager } from '../context/WindowManagerContext';
import { OSIcon, OSIconKind } from './OSIconV4';
import type { FolderType } from '../utils/idbStorage';

export type CyberFrameKind = 'dashboard' | 'gallery' | 'link' | 'subboard' | 'archive' | 'profile' | 'unclassified';

export const CYBER_FRAMES = {
  dashboard: { english: 'MAIN PANEL', caption: '나의 작업 공간', accent: '#ec9af3', secondary: '#6ee7f5' },
  gallery: { english: 'PHOTO ALBUM', caption: '이미지 · 앨범 · 컬렉션', accent: '#e5a2ff', secondary: '#f9add2' },
  link: { english: 'LINK BOARD', caption: '링크 · 태그 · 레퍼런스', accent: '#80e5ee', secondary: '#d59bfa' },
  subboard: { english: 'SUB BOARD', caption: '미디어 · 음악 · 작업 기록', accent: '#9caeff', secondary: '#f1a1ec' },
  archive: { english: 'WORLD ARCHIVE', caption: '세계관 · 이야기 · 기록', accent: '#c6a0ff', secondary: '#f4a3dc' },
  profile: { english: 'PROFILE / LORE', caption: '인물 · 프로필 · 설정', accent: '#92ddd2', secondary: '#d5b1ff' },
  unclassified: { english: 'UNCLASSIFIED', caption: '임시 자료 · 메모 · 스크랩', accent: '#f5a6d9', secondary: '#c1a6ff' },
} as const;

// The actual type wins over an old name: unclassified folders stay unclassified.
export function getFolderFrame(type: FolderType, name: string): CyberFrameKind {
  if (type === 'unclassified') return 'unclassified';
  if (type === 'gallery') return 'gallery';
  if (type === 'link') return 'link';
  if (type === 'archive') return /설정집|프로필|profile/i.test(name) ? 'profile' : 'archive';
  return 'subboard';
}

export function cyberFrameStyle(kind: CyberFrameKind): React.CSSProperties {
  const frame = CYBER_FRAMES[kind];
  return { '--frame-accent': frame.accent, '--frame-secondary': frame.secondary } as React.CSSProperties;
}

const frameIconKind = (kind: CyberFrameKind): OSIconKind => kind === 'dashboard' ? 'main' : kind === 'link' ? 'collection' : kind === 'profile' ? 'lorebook' : kind;

export const CyberFrameMark = memo(function CyberFrameMark({ kind, className = '' }: { kind: CyberFrameKind; className?: string }) {
  return <span className={`cyber-frame-mark ${className}`} aria-hidden="true"><OSIcon kind={frameIconKind(kind)}/></span>;
});

export const CyberFrameOrnaments = memo(function CyberFrameOrnaments({ kind }: { kind: CyberFrameKind }) {
  return (
    <div className="cyber-frame-ornaments" aria-hidden="true">
      {['tl', 'tr', 'bl', 'br'].map(corner => (
        <svg key={corner} className={`cyber-frame-corner cyber-frame-corner-${corner}`} viewBox="0 0 40 40" fill="none">
          <path d="M2 37V14L14 2H37" stroke="currentColor" strokeWidth="2" />
          <path d="M7 31V16L16 7H31" stroke="var(--frame-secondary)" strokeWidth=".7" opacity=".7" />
          <path d="M4 18L18 4H24L4 24Z" fill="currentColor" opacity=".3" />
        </svg>
      ))}
      <span className="cyber-frame-side cyber-frame-side-left" />
      <span className="cyber-frame-side cyber-frame-side-right" />
      <span className="cyber-frame-insignia"><OSIcon kind={frameIconKind(kind)}/></span>
      <svg className="cyber-frame-blossom" viewBox="0 0 40 40" fill="none">
        <g fill="currentColor" fillOpacity=".65" stroke="currentColor" strokeWidth=".6">
          {[0, 72, 144, 216, 288].map(angle => <path key={angle} transform={`rotate(${angle} 20 20)`} d="M20 20C11 14 13 4 18 5L20 8L22 5C28 4 29 14 20 20Z" />)}
        </g>
        <circle cx="20" cy="20" r="2" fill="#fff3ff" />
      </svg>
      {/* 서브모니터 프레임 4면 전체 순환 전류 오버레이 */}
      {kind === 'subboard' && (
        <svg
          className="subboard-perimeter-svg"
          style={{
            position: 'absolute',
            top: 1,
            left: 1,
            width: 'calc(100% - 2px)',
            height: 'calc(100% - 2px)',
            pointerEvents: 'none',
            zIndex: 38,
            overflow: 'visible',
          }}
          aria-hidden="true"
        >
          {/* 외부 네온 글로우 트레일 (하늘색/분홍빛) */}
          <rect
            className="subboard-perimeter-aura"
            x="0"
            y="0"
            width="100%"
            height="100%"
            rx="8"
            ry="8"
            pathLength="100"
          />
          {/* 내부 코어 백색 전류 스파크 */}
          <rect
            className="subboard-perimeter-core"
            x="0"
            y="0"
            width="100%"
            height="100%"
            rx="8"
            ry="8"
            pathLength="100"
          />
        </svg>
      )}
    </div>
  );
});

export const CyberFrameFooter = memo(function CyberFrameFooter({ kind }: { kind: CyberFrameKind }) {
  const frame = CYBER_FRAMES[kind];
  const [isVisible, setIsVisible] = useState(true);
  const containerRef = useRef<HTMLSpanElement>(null);

  useEffect(() => {
    const observer = new IntersectionObserver(
      ([entry]) => setIsVisible(entry.isIntersecting),
      { threshold: 0.1 }
    );
    if (containerRef.current) observer.observe(containerRef.current);
    return () => observer.disconnect();
  }, []);

  return (
    <div className="cyber-frame-footer">
      <span className="cyber-frame-footer-caption">{frame.caption}</span>
      <span
        ref={containerRef}
        className={`cyber-frame-signal cyber-frame-signal-${kind}`}
        style={{ animationPlayState: isVisible ? 'running' : 'paused' }}
        aria-hidden="true"
      >
        {[0, 1, 2, 3, 4, 5, 6].map(i => (
          <i
            key={i}
            style={{
              animation: 'subboardBarBounce 1.5s infinite ease-in-out',
              animationDelay: `${i * 0.2}s`,
              animationPlayState: isVisible ? 'running' : 'paused'
            }}
          />
        ))}
      </span>
      <span className="cyber-frame-footer-wordmark" aria-hidden="true">CYBER RABBIT OS</span>
    </div>
  );
});

interface CyberWindowControlsProps {
  windowId: string;
  windowLabel: string;
  onClose?: () => void;
  onPlaySound?: (freq: number, duration?: number) => void;
  closeDisabled?: boolean;
  className?: string;
}

export const CyberWindowControls: React.FC<CyberWindowControlsProps> = ({
  windowId,
  windowLabel,
  onClose,
  onPlaySound,
  closeDisabled = false,
  className = '',
}) => {
  const { windows, minimizeWindow, toggleMaximizeWindow, closeWindow } = useWindowManager();
  const isMaximized = Boolean(windows[windowId]?.isMaximized);

  return (
    <div
      className={`cyber-window-controls cyber-window-controls-group ${className}`.trim()}
      data-no-drag="true"
      onPointerDown={e => e.stopPropagation()}
      onMouseDown={e => e.stopPropagation()}
      onTouchStart={e => e.stopPropagation()}
      onDoubleClick={e => e.stopPropagation()}
    >
      <button
        type="button"
        onClick={e => {
          e.stopPropagation();
          minimizeWindow(windowId);
          onPlaySound?.(360, 0.06);
        }}
        title="최소화 (—)"
        aria-label={`${windowLabel} 창 최소화`}
        className="cyber-window-control cyber-window-minimize"
      >
        <Minus size={15} strokeWidth={2.3} />
      </button>
      <button
        type="button"
        onClick={e => {
          e.stopPropagation();
          toggleMaximizeWindow(windowId);
          onPlaySound?.(isMaximized ? 440 : 640, 0.07);
        }}
        title={isMaximized ? '원래 크기로 복원' : '최대화 (□)'}
        aria-label={isMaximized ? `${windowLabel} 원래 크기로 복원` : `${windowLabel} 창 최대화`}
        aria-pressed={isMaximized}
        className="cyber-window-control cyber-window-maximize"
      >
        {isMaximized ? (
          <svg width="13" height="13" viewBox="0 0 14 14" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <rect x="2" y="4.5" width="7.5" height="7.5" rx="1" />
            <path d="M4.5 4.5V2.5C4.5 2.22 4.72 2 5 2H11.5C11.78 2 12 2.22 12 2.5V9C12 9.28 11.78 9.5 11.5 9.5H9.5" />
          </svg>
        ) : (
          <Square size={13} strokeWidth={2.2} />
        )}
      </button>
      <button
        type="button"
        disabled={closeDisabled}
        onClick={e => {
          e.stopPropagation();
          if (onClose) onClose();
          else closeWindow(windowId);
          onPlaySound?.(280, 0.08);
        }}
        title="닫기 (✕)"
        aria-label={`${windowLabel} 창 닫기`}
        className="cyber-window-control cyber-window-close"
      >
        <X size={16} strokeWidth={2.2} />
      </button>
    </div>
  );
};
