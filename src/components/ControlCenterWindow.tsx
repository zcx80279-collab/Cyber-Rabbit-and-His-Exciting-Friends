import React, { useRef } from 'react';
import { useWindowManager, createDefaultFolderWindowState } from '../context/WindowManagerContext';
import { useDraggableWindow } from '../hooks/useDraggableWindow';
import { useResizableWindow } from '../hooks/useResizableWindow';
import { CyberWindowControls } from './CyberWindowFrame';
import { CyberRabbitControlModule } from '../modules/controlCenter/CyberRabbitControlModule';

const CONTROL_CENTER_WINDOW_ID = 'control_center';

export const ControlCenterWindow: React.FC = () => {
  const { windows, bringToFront, getZIndex, isWindowFocused } = useWindowManager();
  const win = windows[CONTROL_CENTER_WINDOW_ID] ?? createDefaultFolderWindowState(CONTROL_CENTER_WINDOW_ID, 'AI 중앙통제실');
  const containerRef = useRef<HTMLDivElement>(null);
  const { titleBarProps, windowStyle } = useDraggableWindow(CONTROL_CENTER_WINDOW_ID);
  const { resizeHandles } = useResizableWindow(CONTROL_CENTER_WINDOW_ID, containerRef);

  if (!win.isOpen || win.isMinimized) {
    return null;
  }

  return (
    <div
      ref={containerRef}
      style={{
        ...windowStyle,
        position: 'fixed',
        width: win.isMaximized ? '100vw' : win.size.width,
        height: win.isMaximized ? 'calc(100vh - 52px)' : win.size.height,
        zIndex: getZIndex(CONTROL_CENTER_WINDOW_ID),
      }}
      onMouseDown={() => bringToFront(CONTROL_CENTER_WINDOW_ID)}
      className={`cyber-window flex flex-col overflow-hidden rounded-xl border ${
        isWindowFocused(CONTROL_CENTER_WINDOW_ID)
          ? 'border-cyan-400/60 shadow-[0_0_30px_rgba(34,211,238,0.2)]'
          : 'border-slate-700/70'
      } bg-slate-950/95 backdrop-blur-md`}
    >
      <div
        {...titleBarProps}
        className="flex h-10 shrink-0 cursor-move items-center justify-between border-b border-slate-800 bg-slate-900/90 px-3 select-none"
      >
        <div className="flex items-center gap-2 text-xs font-semibold tracking-wider text-cyan-300">
          <span>AI 중앙통제실</span>
          <span className="text-[10px] text-slate-500">CENTRAL_AI_COMMAND</span>
        </div>
        <CyberWindowControls windowId={CONTROL_CENTER_WINDOW_ID} windowLabel="AI 중앙통제실" />
      </div>
      <div className="relative flex-1 overflow-auto">
        <CyberRabbitControlModule windowTitle="AI 중앙통제실" />
      </div>
      {!win.isMaximized && resizeHandles}
    </div>
  );
};

export default ControlCenterWindow;
