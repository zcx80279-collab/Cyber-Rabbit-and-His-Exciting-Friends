import React, { useRef, useState } from 'react';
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
import './streamDeck.css';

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
  const windowRef = useRef<HTMLDivElement>(null);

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
          '--key-glow-color': `${staticColor}44`,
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
          {/* Outer Corner Neon Brackets */}
          <span className="cyber-deck-corner cyber-deck-corner--tl" aria-hidden="true" />
          <span className="cyber-deck-corner cyber-deck-corner--tr" aria-hidden="true" />
          <span className="cyber-deck-corner cyber-deck-corner--bl" aria-hidden="true" />
          <span className="cyber-deck-corner cyber-deck-corner--br" aria-hidden="true" />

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
              <span className="cyber-deck-slashes" aria-hidden="true">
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
              <button
                type="button"
                aria-label="CYBER RABBIT DECK 최소화"
                onClick={() => minimizeWindow('stream_deck')}
                className="cyber-deck-win-btn"
              >
                <Minus className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                aria-label="CYBER RABBIT DECK 닫기"
                onClick={() => closeWindow('stream_deck')}
                className="cyber-deck-win-btn"
              >
                <X className="w-3.5 h-3.5" />
              </button>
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
                      <span className="cyber-deck-key-notch cyber-deck-key-notch--tl" aria-hidden="true" />
                      <span className="cyber-deck-key-notch cyber-deck-key-notch--tr" aria-hidden="true" />
                      <span className="cyber-deck-key-notch cyber-deck-key-notch--bl" aria-hidden="true" />
                      <span className="cyber-deck-key-notch cyber-deck-key-notch--br" aria-hidden="true" />
                      <div className="cyber-deck-key-border">
                        <div className="cyber-deck-key-inner">
                          <div className="cyber-deck-key-double-frame" aria-hidden="true" />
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
                      </div>
                    </button>
                  </div>
                );
              })}
            </div>
          </div>

          {/* Page Navigation Footer with Cyberpunk Slash Decorations */}
          <div className="cyber-deck-footer">
            {executionStatus && <span role="status" title={executionStatus} className="absolute left-3 max-w-[35%] truncate text-[10px] text-[#d6f5ff]">{executionStatus}</span>}
            <span className="cyber-deck-slashes cyber-deck-footer-slashes" aria-hidden="true">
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
            <span className="cyber-deck-slashes cyber-deck-footer-slashes" aria-hidden="true">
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
