import React, { useRef } from 'react';
import { createDefaultFolderWindowState, useWindowManager } from '../context/WindowManagerContext';
import { useDraggableWindow } from '../hooks/useDraggableWindow';
import { useResizableWindow } from '../hooks/useResizableWindow';
import { CyberWindowControls } from './CyberWindowFrame';
import CommunityApp from '../modules/community/CommunityApp';

const COMMUNITY_WINDOW_ID = 'community';

/** AI 커뮤니티 창. 창 틀(드래그·크기조절·최소화)은 중앙통제실 창과 같은 방식이다. */
export const CommunityWindow: React.FC = () => {
  const { windows, bringToFront, getZIndex, isWindowFocused } = useWindowManager();
  const win = windows[COMMUNITY_WINDOW_ID] ?? createDefaultFolderWindowState(COMMUNITY_WINDOW_ID, 'AI 커뮤니티');
  const containerRef = useRef<HTMLDivElement>(null);
  const { titleBarProps, windowStyle } = useDraggableWindow(COMMUNITY_WINDOW_ID, containerRef);
  const { resizeHandles } = useResizableWindow(COMMUNITY_WINDOW_ID, containerRef);

  if (!win.isOpen) return null;
  // 최소화해도 마운트는 유지해서 진행 중인 토론과 화면 상태가 사라지지 않게 한다.
  const hiddenStyle = win.isMinimized ? { display: 'none' } : undefined;
  const focused = isWindowFocused(COMMUNITY_WINDOW_ID);

  return (
    <div
      ref={containerRef}
      style={{
        ...windowStyle,
        position: 'fixed',
        left: win.isMaximized ? '4px' : (windowStyle.left ?? '50%'),
        top: win.isMaximized ? '4px' : (windowStyle.top ?? 'calc(50% - 26px)'),
        transform: !win.isMaximized && windowStyle.left === undefined ? 'translate(-50%, -50%)' : undefined,
        width: win.isMaximized ? 'calc(100vw - 8px)' : win.size.width,
        height: win.isMaximized ? 'calc(100dvh - 60px)' : win.size.height,
        maxWidth: win.isMaximized ? 'calc(100vw - 8px)' : 'calc(100vw - 16px)',
        maxHeight: win.isMaximized ? 'calc(100dvh - 60px)' : 'calc(100dvh - 68px)',
        zIndex: getZIndex(COMMUNITY_WINDOW_ID),
        ...hiddenStyle,
      }}
      onMouseDown={() => bringToFront(COMMUNITY_WINDOW_ID)}
      className={`cyber-window flex flex-col overflow-hidden rounded-xl border-2 ${
        focused ? 'border-fuchsia-400/80 shadow-[0_0_24px_rgba(217,70,239,0.45)]' : 'border-fuchsia-500/30'
      } bg-[#0d0919]/95`}
    >
      <div
        {...titleBarProps}
        className="flex h-12 shrink-0 cursor-move select-none items-center justify-between border-b border-fuchsia-400/30 bg-[#1b0a30]/95 px-3"
      >
        <div className="flex items-center gap-3">
          <img src="/community/room-icons/icon-01.webp" alt="" className="h-9 w-9 object-contain" draggable={false} />
          <div className="leading-tight">
            <div className="text-lg font-extrabold text-[#fae8ff]">AI 커뮤니티</div>
            <div className="text-[11px] font-semibold text-[#e9b5f7]">Cyber Rabbit Community</div>
          </div>
        </div>
        <CyberWindowControls windowId={COMMUNITY_WINDOW_ID} windowLabel="AI 커뮤니티" />
      </div>
      <div className="relative min-h-0 flex-1 overflow-hidden">
        <CommunityApp />
      </div>
      {!win.isMaximized && resizeHandles}
    </div>
  );
};

export default CommunityWindow;
