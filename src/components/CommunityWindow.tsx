import React, { useRef } from 'react';
import { createDefaultFolderWindowState, useWindowManager } from '../context/WindowManagerContext';
import { useDraggableWindow } from '../hooks/useDraggableWindow';
import { useResizableWindow } from '../hooks/useResizableWindow';
import { CyberWindowControls } from './CyberWindowFrame';
import CommunityApp from '../modules/community/CommunityApp';
import '../modules/community/community.css';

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
      className="cyber-window cm-window cm-font flex flex-col overflow-hidden"
      data-focused={focused}
    >
      <div
        {...titleBarProps}
        className="cm-titlebar flex h-12 shrink-0 cursor-move select-none items-center justify-between px-3"
      >
        <div className="flex items-center gap-3">
          <img src="/community/room-icons/icon-01.webp" alt="" className="h-9 w-9 object-contain [image-rendering:pixelated]" draggable={false} />
          <div className="leading-tight">
            <div className="text-lg font-bold text-[#fae8ff]">AI 커뮤니티</div>
            <div className="text-[11px] text-[#e9b5f7]">Cyber Rabbit Community</div>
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
