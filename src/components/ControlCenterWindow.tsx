import React, { useRef } from 'react';
import {
  useWindowManager,
  createDefaultFolderWindowState,
} from '../context/WindowManagerContext';
import { useDraggableWindow } from '../hooks/useDraggableWindow';
import { useResizableWindow } from '../hooks/useResizableWindow';
import { CyberWindowControls } from './CyberWindowFrame';
import { CyberRabbitControlModule } from '../modules/controlCenter/CyberRabbitControlModule';

const CONTROL_CENTER_WINDOW_ID = 'control_center';

export const ControlCenterWindow: React.FC = () => {
  const { windows, bringToFront, getZIndex, isWindowFocused } =
    useWindowManager();
  const win =
    windows[CONTROL_CENTER_WINDOW_ID] ??
    createDefaultFolderWindowState(CONTROL_CENTER_WINDOW_ID, 'AI 중앙통제실');
  const containerRef = useRef<HTMLDivElement>(null);
  const { titleBarProps, windowStyle } = useDraggableWindow(
    CONTROL_CENTER_WINDOW_ID
  );
  const { resizeHandles } = useResizableWindow(
    CONTROL_CENTER_WINDOW_ID,
    containerRef
  );

  if (!win.isOpen || win.isMinimized) {
    return null;
  }

  const focused = isWindowFocused(CONTROL_CENTER_WINDOW_ID);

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
        focused
          ? 'border-purple-400/75 shadow-[0_0_24px_rgba(168,85,247,0.22)]'
          : 'border-purple-500/30'
      } bg-[#0d0919]/95 backdrop-blur-md`}
    >
      <div
        {...titleBarProps}
        className="flex h-10 shrink-0 cursor-move items-center justify-between border-b border-purple-400/25 bg-[#161029]/95 px-3 select-none"
      >
        <div className="flex items-center gap-2 text-xs font-semibold tracking-wider text-purple-200">
          <span className="inline-flex items-center gap-0.5 text-purple-400/80" aria-hidden="true">
            ///
          </span>
          <span>AI 중앙통제실</span>
          <span className="text-[10px] font-normal text-slate-400">
            CENTRAL_AI_COMMAND
          </span>
        </div>
        <CyberWindowControls
          windowId={CONTROL_CENTER_WINDOW_ID}
          windowLabel="AI 중앙통제실"
        />
      </div>
      <div className="relative flex-1 min-h-0 overflow-hidden">
        <CyberRabbitControlModule windowTitle="AI 중앙통제실" />
      </div>
      {!win.isMaximized && resizeHandles}
    </div>
  );
};

export default ControlCenterWindow;
