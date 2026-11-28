import React, { useRef } from 'react';
import {
  useWindowManager,
  createDefaultFolderWindowState,
} from '../context/WindowManagerContext';
import { useDraggableWindow } from '../hooks/useDraggableWindow';
import { useResizableWindow } from '../hooks/useResizableWindow';
import { CyberWindowControls } from './CyberWindowFrame';
import { CyberRabbitControlModule } from '../modules/controlCenter/CyberRabbitControlModule';
import { detectAppPlatform } from '../utils/crossPlatformStorage';

const CONTROL_CENTER_WINDOW_ID = 'control_center';

export const ControlCenterWindow: React.FC = () => {
  const { windows, bringToFront, closeWindow, getZIndex, isWindowFocused } =
    useWindowManager();
  const isAndroid = detectAppPlatform() === 'android';
  const win =
    windows[CONTROL_CENTER_WINDOW_ID] ??
    createDefaultFolderWindowState(CONTROL_CENTER_WINDOW_ID, 'AI 중앙통제실');
  const containerRef = useRef<HTMLDivElement>(null);
  const { titleBarProps, windowStyle } = useDraggableWindow(
    CONTROL_CENTER_WINDOW_ID,
    containerRef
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
        left: win.isMaximized ? '4px' : (windowStyle.left ?? '50%'),
        top: win.isMaximized ? '4px' : (windowStyle.top ?? 'calc(50% - 26px)'),
        transform: !win.isMaximized && windowStyle.left === undefined ? 'translate(-50%, -50%)' : undefined,
        width: win.isMaximized ? 'calc(100vw - 8px)' : win.size.width,
        height: win.isMaximized ? 'calc(100dvh - 60px)' : win.size.height,
        maxWidth: win.isMaximized ? 'calc(100vw - 8px)' : 'calc(100vw - 16px)',
        maxHeight: win.isMaximized ? 'calc(100dvh - 60px)' : 'calc(100dvh - 68px)',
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
        {isAndroid ? (
          <div className="flex h-full w-full flex-col items-center justify-center gap-4 p-6 text-center">
            <div className="rounded-xl border border-purple-400/35 bg-[#161029]/90 px-6 py-5 shadow-lg">
              <p className="text-base font-semibold text-purple-100">
                PC전용 컨텐츠 입니다
              </p>
              <p className="mt-2 text-xs text-slate-300">
                AI 중앙통제실은 안드로이드에서 임시로 제한되어 있습니다.
              </p>
              <button
                type="button"
                onClick={() => closeWindow(CONTROL_CENTER_WINDOW_ID)}
                className="mt-4 rounded-lg border border-purple-400/50 bg-purple-500/20 px-4 py-1.5 text-xs font-medium text-purple-100 hover:bg-purple-500/30"
              >
                확인
              </button>
            </div>
          </div>
        ) : (
          <CyberRabbitControlModule windowTitle="AI 중앙통제실" />
        )}
      </div>
      {!win.isMaximized && resizeHandles}
    </div>
  );
};

export default ControlCenterWindow;
