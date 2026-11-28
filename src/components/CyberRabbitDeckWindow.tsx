import React, { useId, useRef, useState } from 'react';
import { ChevronLeft, ChevronRight, Minus, Settings, X } from 'lucide-react';
import { useWindowManager } from '../context/WindowManagerContext';
import { useDraggableWindow } from '../hooks/useDraggableWindow';
import { useResizableWindow } from '../hooks/useResizableWindow';
import {
  loadStreamDeckState,
  executeMacroActions,
  saveStreamDeckState,
  type StreamDeckState,
} from '../utils/streamDeckState';
import { CyberRabbitDeckSettingsModal } from './CyberRabbitDeckSettingsModal';
import { RabbitDeckLogoSvg, StreamDeckButtonIcon } from './StreamDeckIcons';
import { detectAppPlatform } from '../utils/crossPlatformStorage';
import './streamDeck.css';

function KeyOctagonFrameSvg({ gradId }: { gradId: string }) {
  return (
    <svg
      className="cyber-deck-key-frame-svg"
      viewBox="0 0 100 100"
      preserveAspectRatio="none"
      fill="none"
      aria-hidden="true"
    >
      <defs>
        <linearGradient id={gradId} x1="0%" y1="0%" x2="100%" y2="100%">
          <stop offset="0%" stopColor="var(--key-accent-a)" />
          <stop offset="100%" stopColor="var(--key-accent-b)" />
        </linearGradient>
      </defs>

      {/* Outer symmetric 8-sided chamfered neon border */}
      <polygon
        className="cyber-deck-key-outer-poly"
        points="13,2 87,2 98,13 98,87 87,98 13,98 2,87 2,13"
        stroke={`url(#${gradId})`}
        strokeWidth="2.3"
        strokeLinejoin="round"
        vectorEffect="non-scaling-stroke"
      />

      {/* Inner segmented HUD brackets: 4 chamfered corner chevrons */}
      <path
        className="cyber-deck-key-inner-brackets"
        d="M 27,7 L 15.5,7 L 7,15.5 L 7,27 M 73,7 L 84.5,7 L 93,15.5 L 93,27 M 93,73 L 93,84.5 L 84.5,93 L 73,93 M 27,93 L 15.5,93 L 7,84.5 L 7,73"
        stroke={`url(#${gradId})`}
        strokeWidth="1.6"
        strokeLinecap="square"
        strokeLinejoin="round"
        vectorEffect="non-scaling-stroke"
      />

      {/* Midpoint edge accent ticks (Top, Bottom, Left, Right) */}
      <path
        className="cyber-deck-key-edge-ticks"
        d="M 41,7 L 59,7 M 41,93 L 59,93 M 7,41 L 7,59 M 93,41 L 93,59"
        stroke={`url(#${gradId})`}
        strokeWidth="1.4"
        strokeLinecap="round"
        vectorEffect="non-scaling-stroke"
      />
    </svg>
  );
}

export function CyberRabbitDeckWindow() {
  const {
    windows,
    closeWindow,
    minimizeWindow,
    bringToFront,
    getZIndex,
    isWindowFocused,
  } = useWindowManager();

  const winState = windows.stream_deck;
  const isAndroid = detectAppPlatform() === 'android';
  const windowRef = useRef<HTMLDivElement>(null);
  const baseGradId = useId().replace(/:/g, '');

  const [deckState, setDeckState] = useState<StreamDeckState>(() => loadStreamDeckState());
  const [isSettingsOpen, setIsSettingsOpen] = useState(false);
  const [slideOffset, setSlideOffset] = useState(0);
  const [executionStatus, setExecutionStatus] = useState('');
  const [isExecuting, setIsExecuting] = useState(false);
  const pointerStartXRef = useRef<number | null>(null);

  const { titleBarProps } = useDraggableWindow('stream_deck', windowRef);

  const { resizeHandles } = useResizableWindow('stream_deck', windowRef, {
    width: 820,
    height: 560,
  });

  if (!winState?.isOpen || winState.isMinimized) {
    return null;
  }

  if (isAndroid) {
    return (
      <div
        ref={windowRef}
        data-window-id="stream_deck"
        style={{
          position: 'fixed',
          inset: 0,
          zIndex: getZIndex('stream_deck'),
        }}
        onMouseDown={() => bringToFront('stream_deck')}
        className="flex items-center justify-center bg-black/50 p-4 backdrop-blur-sm"
      >
        <div className="w-full max-w-xs rounded-xl border border-cyan-400/40 bg-[#0d1122]/95 p-6 text-center shadow-2xl">
          <p className="text-base font-semibold text-cyan-100">
            PC전용 컨텐츠 입니다
          </p>
          <p className="mt-2 text-xs text-slate-300">
            스트림덱은 안드로이드에서 임시로 제한되어 있습니다.
          </p>
          <button
            type="button"
            onClick={() => closeWindow('stream_deck')}
            className="mt-4 rounded-lg border border-cyan-400/50 bg-cyan-500/20 px-4 py-1.5 text-xs font-medium text-cyan-100 hover:bg-cyan-500/30"
          >
            확인
          </button>
        </div>
      </div>
    );
  }

  const currentPage =
    deckState.pages[deckState.activePageIndex] || deckState.pages[0];
  const { lightingMode, staticColor, brightness, speed, pageTransitionMode } =
    deckState.settings;

  const goPage = (delta: -1 | 1) => {
    setDeckState((prev) => {
      const nextIndex = Math.max(
        0,
        Math.min(prev.pages.length - 1, prev.activePageIndex + delta)
      );
      if (nextIndex === prev.activePageIndex) return prev;
      const next = { ...prev, activePageIndex: nextIndex };
      try { saveStreamDeckState(next); }
      catch (error) { setExecutionStatus(`저장 실패: ${error instanceof Error ? error.message : String(error)}`); return prev; }
      return next;
    });
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (pageTransitionMode !== 'slide') return;
    pointerStartXRef.current = e.clientX;
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (pageTransitionMode !== 'slide' || pointerStartXRef.current === null) return;
    const dx = e.clientX - pointerStartXRef.current;
    setSlideOffset(Math.max(-90, Math.min(90, dx)));
  };

  const handlePointerEnd = () => {
    if (pageTransitionMode !== 'slide' || pointerStartXRef.current === null) return;
    if (slideOffset <= -45) goPage(1);
    else if (slideOffset >= 45) goPage(-1);
    pointerStartXRef.current = null;
    setSlideOffset(0);
  };

  const gridStyle = {
    '--deck-speed': String(speed),
    '--deck-alpha': String(brightness / 100),
    ...(lightingMode === 'static'
      ? {
          '--key-outline-color': staticColor,
          '--key-glow-color': `${staticColor}55`,
        }
      : lightingMode === 'off'
        ? {
            '--key-outline-color': 'rgba(130, 140, 175, 0.28)',
            '--key-glow-color': 'transparent',
          }
        : {}),
    ...(pageTransitionMode === 'slide' && slideOffset !== 0
      ? { transform: `translateX(${slideOffset}px)` }
      : {}),
  } as React.CSSProperties;

  const runButton = async (macros: typeof currentPage.buttons[number]['macros']) => {
    if (isExecuting) return;
    setIsExecuting(true);
    setExecutionStatus('매크로 실행 중…');
    try { await executeMacroActions(macros); setExecutionStatus(`${macros.length}개 동작 실행 완료`); }
    catch (error) { setExecutionStatus(`실행 실패: ${error instanceof Error ? error.message : String(error)}`); }
    finally { setIsExecuting(false); }
  };

  return (
    <>
      <div
        ref={windowRef}
        data-window-id="stream_deck"
        className="cyber-deck-window"
        style={{
          left: winState.position.x,
          top: winState.position.y,
          width: winState.size.width,
          height: winState.size.height,
          zIndex: getZIndex('stream_deck'),
        }}
        onPointerDownCapture={() => bringToFront('stream_deck')}
        aria-label="CYBER RABBIT DECK"
      >
        <div
          className="cyber-deck-shell"
          data-focused={isWindowFocused('stream_deck')}
        >
          {/* Outer Corner Neon Brackets & Side HUD Accents */}
          <span className="cyber-deck-corner cyber-deck-corner--tl" aria-hidden="true" />
          <span className="cyber-deck-corner cyber-deck-corner--tr" aria-hidden="true" />
          <span className="cyber-deck-corner cyber-deck-corner--bl" aria-hidden="true" />
          <span className="cyber-deck-corner cyber-deck-corner--br" aria-hidden="true" />
          <span className="cyber-deck-side-bar cyber-deck-side-bar--left" aria-hidden="true" />
          <span className="cyber-deck-side-bar cyber-deck-side-bar--right" aria-hidden="true" />

          {/* Title Bar */}
          <div {...titleBarProps} className="cyber-deck-titlebar">
            <button
              type="button"
              onClick={() => setIsSettingsOpen(true)}
              title="클릭하여 매크로 스트림덱 설정 열기"
              className="cyber-deck-title-trigger"
            >
              <RabbitDeckLogoSvg className="w-6 h-6 shrink-0" />
              <span className="cyber-deck-title-text">CYBER RABBIT DECK</span>
              <span className="cyber-deck-slashes cyber-deck-title-slashes" aria-hidden="true">
                <span />
                <span />
                <span />
                <span />
              </span>
            </button>

            <div className="cyber-deck-win-controls">
              <button
                type="button"
                aria-label="CYBER RABBIT DECK 설정"
                title="CYBER RABBIT DECK 설정"
                onClick={() => setIsSettingsOpen(true)}
                className="cyber-deck-win-btn cyber-deck-win-btn--settings"
              >
                <Settings className="w-3.5 h-3.5" />
              </button>
              <div className="cyber-deck-win-group">
                <button
                  type="button"
                  aria-label="CYBER RABBIT DECK 최소화"
                  onClick={() => minimizeWindow('stream_deck')}
                  className="cyber-deck-win-btn cyber-deck-win-btn--grouped"
                >
                  <Minus className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  aria-label="CYBER RABBIT DECK 닫기"
                  onClick={() => closeWindow('stream_deck')}
                  className="cyber-deck-win-btn cyber-deck-win-btn--grouped"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          </div>

          {/* 5x3 Macro Key Grid */}
          <div
            className="cyber-deck-grid-viewport"
            onPointerDown={handlePointerDown}
            onPointerMove={handlePointerMove}
            onPointerUp={handlePointerEnd}
            onPointerCancel={handlePointerEnd}
          >
            <div
              className={`cyber-deck-grid ${
                lightingMode === 'rgb-wave' ? 'is-rgb-wave' : ''
              }`}
              data-lighting={lightingMode}
              style={gridStyle}
            >
              {currentPage.buttons.map((btn, idx) => {
                const col = idx % 5;
                const row = Math.floor(idx / 5);
                return (
                  <div key={btn.id} className="cyber-deck-key-wrap" data-col={col}>
                    <button
                      type="button"
                      className="cyber-deck-key"
                      data-col={col}
                      style={
                        {
                          '--col-index': col,
                          '--row-index': row,
                        } as React.CSSProperties
                      }
                      aria-label={btn.name || `버튼 ${idx + 1}`}
                      onClick={() => void runButton(btn.macros)}
                      disabled={isExecuting}
                    >
                      <div className="cyber-deck-key-inner">
                        <KeyOctagonFrameSvg gradId={`${baseGradId}-k-${idx}`} />
                        <div className="cyber-deck-key-content-group">
                          <span className="cyber-deck-key-icon">
                            <StreamDeckButtonIcon
                              iconId={btn.iconId}
                              customIconDataUrl={btn.customIconDataUrl}
                              className="cyber-deck-key-svg"
                            />
                          </span>
                          <span className="cyber-deck-key-label">{btn.name}</span>
                        </div>
                      </div>
                    </button>
                  </div>
                );
              })}
            </div>
          </div>

          {/* Page Navigation Footer with Cyberpunk Slash Decorations */}
          <div className="cyber-deck-footer">
            {executionStatus && (
              <span
                role="status"
                title={executionStatus}
                className="absolute left-3 max-w-[30%] truncate text-[10px] text-[#d6f5ff]"
              >
                {executionStatus}
              </span>
            )}
            <span className="cyber-deck-slashes cyber-deck-footer-slashes cyber-deck-footer-slashes--left" aria-hidden="true">
              <span />
              <span />
              <span />
              <span />
            </span>
            <div className="cyber-deck-footer-nav">
              <button
                type="button"
                aria-label="이전 페이지"
                disabled={deckState.activePageIndex === 0}
                onClick={() => goPage(-1)}
                className="cyber-deck-page-btn"
              >
                <ChevronLeft className="w-4 h-4" />
              </button>
              <div className="cyber-deck-page-indicator">
                PAGE {deckState.activePageIndex + 1} / {deckState.pages.length}
              </div>
              <button
                type="button"
                aria-label="다음 페이지"
                disabled={deckState.activePageIndex >= deckState.pages.length - 1}
                onClick={() => goPage(1)}
                className="cyber-deck-page-btn"
              >
                <ChevronRight className="w-4 h-4" />
              </button>
            </div>
            <span className="cyber-deck-slashes cyber-deck-footer-slashes cyber-deck-footer-slashes--right" aria-hidden="true">
              <span />
              <span />
              <span />
              <span />
            </span>
          </div>
        </div>
        {resizeHandles}
      </div>

      <CyberRabbitDeckSettingsModal
        isOpen={isSettingsOpen}
        state={deckState}
        onClose={() => setIsSettingsOpen(false)}
        onApply={(nextState) => {
          try {
            saveStreamDeckState(nextState);
            setDeckState(nextState);
            setIsSettingsOpen(false);
            return null;
          } catch (error) {
            return error instanceof Error ? error.message : String(error);
          }
        }}
      />
    </>
  );
}
