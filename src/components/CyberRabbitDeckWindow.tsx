import React, { useRef, useState } from 'react';
import { ChevronLeft, ChevronRight, Minus, X } from 'lucide-react';
import { useWindowManager } from '../context/WindowManagerContext';
import { useDraggableWindow } from '../hooks/useDraggableWindow';
import { useResizableWindow } from '../hooks/useResizableWindow';
import {
  loadStreamDeckState,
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
  const pointerStartXRef = useRef<number | null>(null);

  const { titleBarProps } = useDraggableWindow('stream_deck', windowRef);

  const { resizeHandles } = useResizableWindow('stream_deck', windowRef, {
    width: 520,
    height: 360,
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
      saveStreamDeckState(next);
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
          {/* Title Bar: Click title to open settings; minimize & close only (no gear button) */}
          <div {...titleBarProps} className="cyber-deck-titlebar">
            <button
              type="button"
              onClick={() => setIsSettingsOpen(true)}
              title="클릭하여 매크로 스트림덱 설정 열기"
              className="cyber-deck-title-trigger"
            >
              <RabbitDeckLogoSvg className="w-6 h-6 text-[#80e5ee]" />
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
              style={gridStyle}
            >
              {currentPage.buttons.map((btn, idx) => {
                const col = idx % 5;
                const row = Math.floor(idx / 5);
                return (
                  <div key={btn.id} className="cyber-deck-key-wrap">
                    <button
                      type="button"
                      className="cyber-deck-key"
                      style={
                        {
                          '--col-index': col,
                          '--row-index': row,
                        } as React.CSSProperties
                      }
                      aria-label={btn.name || `버튼 ${idx + 1}`}
                    >
                      <div className="cyber-deck-key-border">
                        <div className="cyber-deck-key-inner">
                          <span className="cyber-deck-key-icon">
                            <StreamDeckButtonIcon
                              iconId={btn.iconId}
                              customIconDataUrl={btn.customIconDataUrl}
                              className="w-8 h-8 sm:w-9 sm:h-9"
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

          {/* Page Navigation Footer */}
          <div className="cyber-deck-footer">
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
        </div>
        {resizeHandles}
      </div>

      <CyberRabbitDeckSettingsModal
        isOpen={isSettingsOpen}
        state={deckState}
        onClose={() => setIsSettingsOpen(false)}
        onApply={(nextState) => {
          setDeckState(nextState);
          saveStreamDeckState(nextState);
          setIsSettingsOpen(false);
        }}
      />
    </>
  );
}
