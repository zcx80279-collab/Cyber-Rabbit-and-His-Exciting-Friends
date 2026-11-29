import React, { useEffect, useRef, useState } from 'react';
import { Maximize2, Minus, RotateCcw, Settings, X } from 'lucide-react';
import { useWindowManager } from '../context/WindowManagerContext';
import { useDraggableWindow } from '../hooks/useDraggableWindow';
import { useResizableWindow } from '../hooks/useResizableWindow';
import {
  executeMacroActions,
  loadStreamDeckState,
  saveStreamDeckState,
  type StreamDeckState,
} from '../utils/streamDeckState';
import { CyberRabbitDeckSettingsModal } from './CyberRabbitDeckSettingsModal';
import { RabbitDeckLogoSvg, StreamDeckButtonIcon } from './StreamDeckIcons';
import { detectAppPlatform } from '../utils/crossPlatformStorage';
import './streamDeck.css';

const THEME_STORAGE_KEY = 'cyber-rabbit-stream-deck-theme-v1';
const THEME_COUNT = 3;

function loadTheme(): number {
  if (typeof localStorage === 'undefined') return 0;
  const value = Number(localStorage.getItem(THEME_STORAGE_KEY));
  return Number.isInteger(value) && value >= 0 && value < THEME_COUNT ? value : 0;
}

export function CyberRabbitDeckWindow() {
  const {
    windows,
    closeWindow,
    minimizeWindow,
    toggleMaximizeWindow,
    bringToFront,
    getZIndex,
    isWindowFocused,
  } = useWindowManager();
  const winState = windows.stream_deck;
  const isAndroid = detectAppPlatform() === 'android';
  const windowRef = useRef<HTMLDivElement>(null);
  const pointerStartXRef = useRef<number | null>(null);
  const [deckState, setDeckState] = useState<StreamDeckState>(() => loadStreamDeckState());
  const [themeIndex, setThemeIndex] = useState(loadTheme);
  const [isSettingsOpen, setIsSettingsOpen] = useState(false);
  const [slideOffset, setSlideOffset] = useState(0);
  const [executionStatus, setExecutionStatus] = useState('');
  const [isExecuting, setIsExecuting] = useState(false);
  const { titleBarProps } = useDraggableWindow('stream_deck', windowRef);
  const { resizeHandles } = useResizableWindow('stream_deck', windowRef, { width: 903, height: 560 });

  useEffect(() => {
    try { localStorage.setItem(THEME_STORAGE_KEY, String(themeIndex)); } catch { /* visual preference only */ }
  }, [themeIndex]);

  if (!winState?.isOpen || winState.isMinimized) return null;

  if (isAndroid) {
    return (
      <div ref={windowRef} data-window-id="stream_deck" style={{position:'fixed',inset:0,zIndex:getZIndex('stream_deck')}} className="flex items-center justify-center bg-black/50 p-4 backdrop-blur-sm">
        <div className="w-full max-w-xs rounded-xl border border-cyan-400/40 bg-[#0d1122]/95 p-6 text-center shadow-2xl">
          <p className="text-base font-semibold text-cyan-100">PC전용 컨텐츠 입니다</p>
          <p className="mt-2 text-xs text-slate-300">스트림덱은 안드로이드에서 임시로 제한되어 있습니다.</p>
          <button type="button" onClick={() => closeWindow('stream_deck')} className="mt-4 rounded-lg border border-cyan-400/50 bg-cyan-500/20 px-4 py-1.5 text-xs font-medium text-cyan-100">확인</button>
        </div>
      </div>
    );
  }

  const currentPage = deckState.pages[deckState.activePageIndex] || deckState.pages[0];
  const { brightness, pageTransitionMode } = deckState.settings;

  const selectPage = (nextIndex: number) => {
    setDeckState(prev => {
      const safeIndex = Math.max(0, Math.min(prev.pages.length - 1, nextIndex));
      if (safeIndex === prev.activePageIndex) return prev;
      const next = {...prev, activePageIndex: safeIndex};
      try { saveStreamDeckState(next); } catch (error) {
        setExecutionStatus(`저장 실패: ${error instanceof Error ? error.message : String(error)}`);
        return prev;
      }
      return next;
    });
  };

  const handlePointerDown = (event: React.PointerEvent<HTMLDivElement>) => {
    if (pageTransitionMode === 'slide') pointerStartXRef.current = event.clientX;
  };
  const handlePointerMove = (event: React.PointerEvent<HTMLDivElement>) => {
    if (pageTransitionMode !== 'slide' || pointerStartXRef.current === null) return;
    setSlideOffset(Math.max(-90, Math.min(90, event.clientX - pointerStartXRef.current)));
  };
  const handlePointerEnd = () => {
    if (pageTransitionMode !== 'slide' || pointerStartXRef.current === null) return;
    if (slideOffset <= -45) selectPage(deckState.activePageIndex + 1);
    else if (slideOffset >= 45) selectPage(deckState.activePageIndex - 1);
    pointerStartXRef.current = null;
    setSlideOffset(0);
  };

  const runButton = async (macros: typeof currentPage.buttons[number]['macros']) => {
    if (isExecuting) return;
    setIsExecuting(true);
    setExecutionStatus('매크로 실행 중…');
    try { await executeMacroActions(macros); setExecutionStatus(`${macros.length}개 동작 실행 완료`); }
    catch (error) { setExecutionStatus(`실행 실패: ${error instanceof Error ? error.message : String(error)}`); }
    finally { setIsExecuting(false); }
  };

  const windowStyle: React.CSSProperties = winState.isMaximized
    ? {inset: 0, width: '100vw', height: '100vh', zIndex: getZIndex('stream_deck')}
    : {left: winState.position.x, top: winState.position.y, width: winState.size.width, height: winState.size.height, zIndex: getZIndex('stream_deck')};

  return (
    <>
      <div ref={windowRef} data-window-id="stream_deck" className="cyber-deck-window" style={windowStyle} onPointerDownCapture={() => bringToFront('stream_deck')} aria-label="CYBER RABBIT OS STREAM DECK">
        <div className="cyber-deck-shell" data-focused={isWindowFocused('stream_deck')} data-theme={themeIndex + 1}>
          <div {...titleBarProps} className="cyber-deck-titlebar">
            <button type="button" onClick={() => setIsSettingsOpen(true)} className="cyber-deck-title-trigger" title="스트림덱 설정 열기">
              <RabbitDeckLogoSvg className="cyber-deck-rabbit-logo" />
              <span><b>CYBER RABBIT OS</b><small>{themeIndex === 0 ? 'DIGITAL GARDEN' : themeIndex === 1 ? 'DIGITAL GARDEN INTERFACE' : 'STREAM DECK'}</small></span>
            </button>
            <div className="cyber-deck-theme-switch" aria-label="디자인 테마 선택">
              {[0,1,2].map(index => <button key={index} type="button" aria-label={`테마 ${index + 1}`} aria-pressed={themeIndex === index} onClick={() => setThemeIndex(index)}>{index + 1}</button>)}
            </div>
            <div className="cyber-deck-win-controls">
              <button type="button" aria-label="설정" onClick={() => setIsSettingsOpen(true)}><Settings /></button>
              <button type="button" aria-label="최소화" onClick={() => minimizeWindow('stream_deck')}><Minus /></button>
              <button type="button" aria-label={winState.isMaximized ? '복원' : '최대화'} onClick={() => toggleMaximizeWindow('stream_deck')}>{winState.isMaximized ? <RotateCcw /> : <Maximize2 />}</button>
              <button type="button" aria-label="닫기" onClick={() => closeWindow('stream_deck')}><X /></button>
            </div>
          </div>

          <aside className="cyber-deck-page-menu" aria-label="스트림덱 페이지">
            {deckState.pages.slice(0,5).map((page,index) => (
              <button key={page.id} type="button" className={index === deckState.activePageIndex ? 'is-active' : ''} onClick={() => selectPage(index)} title={page.name}>
                <span>{page.name || `PAGE ${index + 1}`}</span><b>+</b>
              </button>
            ))}
          </aside>

          <div className="cyber-deck-grid-viewport" onPointerDown={handlePointerDown} onPointerMove={handlePointerMove} onPointerUp={handlePointerEnd} onPointerCancel={handlePointerEnd}>
            <div className="cyber-deck-grid" style={{'--deck-alpha':String(brightness / 100), transform: slideOffset ? `translateX(${slideOffset}px)` : undefined} as React.CSSProperties}>
              {currentPage.buttons.map((button,index) => (
                <button key={button.id} type="button" className="cyber-deck-key" aria-label={button.name || `버튼 ${index + 1}`} onClick={() => void runButton(button.macros)} disabled={isExecuting}>
                  <span className="cyber-deck-key-icon"><StreamDeckButtonIcon iconId={button.iconId} customIconDataUrl={button.customIconDataUrl} className="cyber-deck-key-svg" /></span>
                  <span className="cyber-deck-key-label">{button.name}</span>
                </button>
              ))}
            </div>
          </div>

          <footer className="cyber-deck-footer">
            <span className="cyber-deck-build-mark">CR-OS / SD-15</span>
            <span role="status" title={executionStatus}>{executionStatus}</span>
            <button type="button" onClick={() => setIsSettingsOpen(true)}>SYSTEM STATUS <b>{brightness}%</b></button>
          </footer>
        </div>
        {!winState.isMaximized && resizeHandles}
      </div>
      <CyberRabbitDeckSettingsModal isOpen={isSettingsOpen} state={deckState} onClose={() => setIsSettingsOpen(false)} onApply={(nextState) => {
        try { saveStreamDeckState(nextState); setDeckState(nextState); setIsSettingsOpen(false); return null; }
        catch (error) { return error instanceof Error ? error.message : String(error); }
      }} />
    </>
  );
}
