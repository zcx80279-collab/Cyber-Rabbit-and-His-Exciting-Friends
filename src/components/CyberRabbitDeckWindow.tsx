import React, { useEffect, useRef, useState } from 'react';
import {
  Check,
  ChevronLeft,
  ChevronRight,
  Copy,
  Minus,
  Pencil,
  Plus,
  Settings,
  Square,
  X,
} from 'lucide-react';
import { useWindowManager } from '../context/WindowManagerContext';
import { useDraggableWindow } from '../hooks/useDraggableWindow';
import { useResizableWindow } from '../hooks/useResizableWindow';
import {
  createDefaultPage,
  executeMacroActions,
  loadStreamDeckState,
  MAX_STREAM_DECK_PAGES,
  saveStreamDeckState,
  STREAM_DECK_OPEN_PAGE_EVENT,
  type DeckThemeId,
  type StreamDeckState,
} from '../utils/streamDeckState';
import { STREAM_DECK_THEME_LAYOUTS } from '../utils/streamDeckLayouts';
import { CyberRabbitDeckSettingsModal } from './CyberRabbitDeckSettingsModal';
import { RabbitDeckLogoSvg, StreamDeckButtonIcon } from './StreamDeckIcons';
import { detectAppPlatform } from '../utils/crossPlatformStorage';
import './streamDeck.css';

const THEME_SUBTITLES: Record<DeckThemeId, string> = {
  theme1: 'DIGITAL GARDEN',
  theme2: 'DIGITAL GARDEN INTERFACE',
  theme3: 'STREAM DECK',
};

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

  const [deckState, setDeckState] = useState<StreamDeckState>(() => loadStreamDeckState());
  const [isSettingsOpen, setIsSettingsOpen] = useState(false);
  const [slideOffset, setSlideOffset] = useState(0);
  const [executionStatus, setExecutionStatus] = useState('');
  const [isExecuting, setIsExecuting] = useState(false);
  const [editingPageIdx, setEditingPageIdx] = useState<number | null>(null);
  const [editingPageName, setEditingPageName] = useState('');
  const [transitionDir, setTransitionDir] = useState<'none' | 'standard' | 'slide-next' | 'slide-prev'>('none');
  const prevPageIndexRef = useRef<number>(deckState.activePageIndex);
  const pointerStartXRef = useRef<number | null>(null);

  useEffect(() => {
    const handleOpenPage = (event: Event) => {
      const detail = (event as CustomEvent<{ pageIndex?: number; state?: StreamDeckState }>).detail;
      if (detail?.state) {
        setDeckState(detail.state);
      } else {
        setDeckState(loadStreamDeckState());
      }
    };
    window.addEventListener(STREAM_DECK_OPEN_PAGE_EVENT, handleOpenPage);
    return () => window.removeEventListener(STREAM_DECK_OPEN_PAGE_EVENT, handleOpenPage);
  }, []);

  useEffect(() => {
    const prevIdx = prevPageIndexRef.current;
    if (prevIdx !== deckState.activePageIndex) {
      if (deckState.settings.pageTransitionMode === 'slide') {
        setTransitionDir(deckState.activePageIndex > prevIdx ? 'slide-next' : 'slide-prev');
      } else {
        setTransitionDir('standard');
      }
      prevPageIndexRef.current = deckState.activePageIndex;
    }
  }, [deckState.activePageIndex, deckState.settings.pageTransitionMode]);

  const { titleBarProps } = useDraggableWindow('stream_deck', windowRef);

  const { resizeHandles } = useResizableWindow('stream_deck', windowRef, {
    width: 824,
    height: 447,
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
        className="flex items-center justify-center bg-black/50 p-4"
      >
        <div className="w-full max-w-xs rounded-xl border border-cyan-400/40 bg-[#0d1122] p-6 text-center shadow-2xl">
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
  const pageCustom = currentPage.custom;
  const activeTheme: DeckThemeId =
    pageCustom?.themeOverride ?? deckState.settings.theme ?? 'theme1';
  const themeLayouts = STREAM_DECK_THEME_LAYOUTS[activeTheme];
  const effectiveOpacity =
    typeof pageCustom?.cardOpacity === 'number'
      ? Math.max(0.4, Math.min(1, pageCustom.cardOpacity / 100))
      : brightness / 100;
  const effectiveIconScale =
    typeof pageCustom?.iconScale === 'number'
      ? Math.max(0.8, Math.min(1.3, pageCustom.iconScale / 100))
      : 1;
  const showButtonLabels = pageCustom?.showLabels !== false;

  const persistState = (updater: (prev: StreamDeckState) => StreamDeckState) => {
    setDeckState((prev) => {
      const next = updater(prev);
      if (next === prev) return prev;
      try {
        saveStreamDeckState(next);
        return next;
      } catch (error) {
        setExecutionStatus(
          `저장 실패: ${error instanceof Error ? error.message : String(error)}`
        );
        return prev;
      }
    });
  };

  const selectPage = (index: number) => {
    persistState((prev) => {
      const nextIndex = Math.max(0, Math.min(prev.pages.length - 1, index));
      if (nextIndex === prev.activePageIndex) return prev;
      return { ...prev, activePageIndex: nextIndex };
    });
  };

  const goPage = (delta: -1 | 1) => {
    selectPage(deckState.activePageIndex + delta);
  };

  const handleAddPage = () => {
    if (deckState.pages.length >= MAX_STREAM_DECK_PAGES) return;
    persistState((prev) => {
      if (prev.pages.length >= MAX_STREAM_DECK_PAGES) return prev;
      const nextPages = [
        ...prev.pages,
        createDefaultPage(prev.pages.length + 1, false),
      ];
      return {
        ...prev,
        pages: nextPages,
        activePageIndex: nextPages.length - 1,
        settings: {
          ...prev.settings,
          pageCount: nextPages.length,
        },
      };
    });
  };

  const startEditPageName = (idx: number, currentName: string) => {
    setEditingPageIdx(idx);
    setEditingPageName(currentName);
  };

  const commitEditPageName = () => {
    if (editingPageIdx === null) return;
    const trimmed = editingPageName.trim();
    if (trimmed) {
      const targetIdx = editingPageIdx;
      persistState((prev) => ({
        ...prev,
        pages: prev.pages.map((p, i) =>
          i === targetIdx ? { ...p, name: trimmed } : p
        ),
      }));
    }
    setEditingPageIdx(null);
    setEditingPageName('');
  };

  const selectTheme = (theme: DeckThemeId) => {
    persistState((prev) => {
      if ((prev.settings.theme ?? 'theme1') === theme) return prev;
      return {
        ...prev,
        settings: { ...prev.settings, theme },
      };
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

  const runButton = async (macros: typeof currentPage.buttons[number]['macros']) => {
    if (isExecuting) return;
    setIsExecuting(true);
    setExecutionStatus('매크로 실행 중…');
    try {
      await executeMacroActions(macros);
      setExecutionStatus(`${macros.length}개 동작 실행 완료`);
    } catch (error) {
      setExecutionStatus(
        `실행 실패: ${error instanceof Error ? error.message : String(error)}`
      );
    } finally {
      setIsExecuting(false);
    }
  };

  const workWidth =
    typeof window !== 'undefined'
      ? Math.min(window.innerWidth, window.screen?.availWidth || window.innerWidth)
      : 824;
  const workHeight =
    typeof window !== 'undefined'
      ? Math.min(window.innerHeight, window.screen?.availHeight || window.innerHeight)
      : 447;

  const windowStyle: React.CSSProperties = winState.isMaximized
    ? {
        left: 0,
        top: 0,
        width: workWidth,
        height: workHeight,
        zIndex: getZIndex('stream_deck'),
      }
    : {
        left: winState.position.x,
        top: winState.position.y,
        width: winState.size.width,
        height: winState.size.height,
        zIndex: getZIndex('stream_deck'),
      };

  const canvasStyle = {
    '--deck-alpha': String(effectiveOpacity),
    '--deck-icon-scale': String(effectiveIconScale),
    '--deck-wave-duration': `${Math.max(2.2, 10 - (speed ?? 5) * 0.75).toFixed(2)}s`,
    ...(pageCustom?.labelColor ? { '--deck-label-color': pageCustom.labelColor } : {}),
    ...(lightingMode === 'static'
      ? { '--key-static-tint': `${staticColor}66` }
      : {}),
    ...(pageTransitionMode === 'slide' && slideOffset !== 0
      ? { transform: `translateX(${slideOffset}px)` }
      : {}),
  } as React.CSSProperties;

  const shellBackgroundUrl = pageCustom?.customBgDataUrl
    ? `url('${pageCustom.customBgDataUrl}')`
    : `url('/streamdeck/backgrounds/${activeTheme}_approx.png?v=5')`;

  return (
    <>
      <div
        ref={windowRef}
        data-window-id="stream_deck"
        className="cyber-deck-window"
        style={windowStyle}
        onPointerDownCapture={() => bringToFront('stream_deck')}
        aria-label="CYBER RABBIT OS STREAM DECK"
      >
        <div
          className={`cyber-deck-shell cyber-deck-shell--${activeTheme}`}
          data-theme={activeTheme}
          data-focused={isWindowFocused('stream_deck')}
          style={{
            backgroundImage: shellBackgroundUrl,
          }}
        >
          {/* Top Title Bar (drag handle + window controls only) */}
          <div {...titleBarProps} className="cyber-deck-titlebar">
            <div className="cyber-deck-win-controls">
              <button
                type="button"
                aria-label="CYBER RABBIT DECK 설정"
                title="CYBER RABBIT DECK 설정"
                onClick={() => setIsSettingsOpen(true)}
                className="cyber-deck-win-btn"
              >
                <Settings className="w-3.5 h-3.5" />
              </button>

              <button
                type="button"
                aria-label="CYBER RABBIT DECK 최소화"
                title="최소화"
                onClick={() => minimizeWindow('stream_deck')}
                className="cyber-deck-win-btn"
              >
                <Minus className="w-3.5 h-3.5" />
              </button>

              <button
                type="button"
                aria-label={winState.isMaximized ? 'CYBER RABBIT DECK 복원' : 'CYBER RABBIT DECK 최대화'}
                title={winState.isMaximized ? '복원' : '최대화'}
                onClick={() => toggleMaximizeWindow('stream_deck')}
                className="cyber-deck-win-btn"
              >
                {winState.isMaximized ? (
                  <Copy className="w-3 h-3" />
                ) : (
                  <Square className="w-3 h-3" />
                )}
              </button>

              <button
                type="button"
                aria-label="CYBER RABBIT DECK 닫기"
                title="닫기"
                onClick={() => closeWindow('stream_deck')}
                className="cyber-deck-win-btn cyber-deck-win-btn--close"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>

          {/* Left Sidebar: 5 Pages Navigation & Inline Rename */}
          <aside className="cyber-deck-sidebar" aria-label="페이지 목록">
            <div className="cyber-deck-sidebar-list">
              {deckState.pages.map((page, idx) => {
                const isActive = idx === deckState.activePageIndex;
                const isEditing = editingPageIdx === idx;
                return (
                  <div
                    key={page.id}
                    className={`cyber-deck-sidebar-item ${isActive ? 'is-active' : ''}`}
                  >
                    {isEditing ? (
                      <div className="cyber-deck-sidebar-edit">
                        <input
                          type="text"
                          value={editingPageName}
                          onChange={(e) => setEditingPageName(e.target.value)}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter') commitEditPageName();
                            if (e.key === 'Escape') {
                              setEditingPageIdx(null);
                              setEditingPageName('');
                            }
                          }}
                          onBlur={commitEditPageName}
                          autoFocus
                          maxLength={16}
                          className="cyber-deck-sidebar-input"
                        />
                        <button
                          type="button"
                          onMouseDown={(e) => e.preventDefault()}
                          onClick={commitEditPageName}
                          className="cyber-deck-sidebar-icon-btn"
                          aria-label="페이지 이름 저장"
                        >
                          <Check className="w-3 h-3" />
                        </button>
                      </div>
                    ) : (
                      <>
                        <button
                          type="button"
                          onClick={() => selectPage(idx)}
                          onDoubleClick={() => startEditPageName(idx, page.name)}
                          className="cyber-deck-sidebar-btn"
                          title={`${page.name} (더블클릭하여 이름 편집)`}
                        >
                          <span className="cyber-deck-sidebar-label">{page.name}</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => startEditPageName(idx, page.name)}
                          className="cyber-deck-sidebar-icon-btn"
                          aria-label={`${page.name} 이름 편집`}
                          title="페이지 이름 편집"
                        >
                          <Pencil className="w-2.5 h-2.5" />
                        </button>
                      </>
                    )}
                  </div>
                );
              })}

              {deckState.pages.length < MAX_STREAM_DECK_PAGES && (
                <button
                  type="button"
                  onClick={handleAddPage}
                  className="cyber-deck-sidebar-add"
                  title="새 페이지 추가"
                >
                  <Plus className="w-3 h-3" />
                  <span>ADD PAGE</span>
                </button>
              )}
            </div>

            <div className="cyber-deck-sidebar-pager">
              <button
                type="button"
                aria-label="이전 페이지"
                disabled={deckState.activePageIndex === 0}
                onClick={() => goPage(-1)}
                className="cyber-deck-page-btn"
              >
                <ChevronLeft className="w-3.5 h-3.5" />
              </button>
              <span
                className="cyber-deck-page-text"
                role="button"
                tabIndex={0}
                onClick={() => setIsSettingsOpen(true)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    setIsSettingsOpen(true);
                  }
                }}
                title={`현재 ${deckState.activePageIndex + 1} / 총 ${deckState.pages.length}페이지 (클릭하여 설정에서 페이지 장수 변경)`}
              >
                {deckState.activePageIndex + 1}/{deckState.pages.length}
              </span>
              <button
                type="button"
                aria-label="다음 페이지"
                disabled={deckState.activePageIndex >= deckState.pages.length - 1}
                onClick={() => goPage(1)}
                className="cyber-deck-page-btn"
              >
                <ChevronRight className="w-3.5 h-3.5" />
              </button>
            </div>
          </aside>

          {/* 15-Slot Folder-Style Macro Buttons Canvas */}
          <div
            key={currentPage.id}
            data-lighting={lightingMode}
            data-transition={pageTransitionMode}
            className={`cyber-deck-canvas ${
              transitionDir !== 'none' ? `cyber-deck-canvas--enter-${transitionDir}` : ''
            }`}
            style={canvasStyle}
            onPointerDown={handlePointerDown}
            onPointerMove={handlePointerMove}
            onPointerUp={handlePointerEnd}
            onPointerCancel={handlePointerEnd}
          >
            {currentPage.buttons.slice(0, 15).map((btn, idx) => {
              const layout = themeLayouts[idx] ?? themeLayouts[0];
              const frameUrl = `/streamdeck/buttons/${activeTheme}_${layout.slot}.png?v=4`;
              const isTooltipTarget = idx === 2;
              const isPowerSlot =
                (activeTheme === 'theme1' || activeTheme === 'theme2') &&
                layout.slot === 'power';
              const tooltipDesc = isTooltipTarget
                ? btn.macros.length > 0
                  ? btn.macros.map((m) => `${m.label}: ${m.summary}`).join(' → ')
                  : '매크로 스트림덱 단축 실행 (앱 런처 · 단축키)'
                : undefined;
              const tooltipText = isTooltipTarget
                ? `${btn.name || '3D'} · ${tooltipDesc}`
                : undefined;
              const btnClass = [
                'cyber-deck-folder-btn',
                isPowerSlot ? 'cyber-deck-folder-btn--circle' : '',
                isTooltipTarget ? 'cyber-deck-folder-btn--with-tooltip' : '',
              ]
                .filter(Boolean)
                .join(' ');
              return (
                <button
                  key={btn.id}
                  type="button"
                  data-slot={layout.slot}
                  className={btnClass}
                  style={
                    {
                      left: `${layout.x}%`,
                      top: `${layout.y}%`,
                      width: `${layout.w}%`,
                      height: `${layout.h}%`,
                      '--slot-index': idx,
                    } as React.CSSProperties
                  }
                  title={tooltipText}
                  aria-label={btn.name || `버튼 ${idx + 1}`}
                  onClick={() => void runButton(btn.macros)}
                  disabled={isExecuting}
                >
                  <img
                    src={frameUrl}
                    alt=""
                    aria-hidden="true"
                    draggable={false}
                    className="cyber-deck-folder-frame"
                  />
                  <div className="cyber-deck-folder-content">
                    <span className="cyber-deck-key-icon">
                      <StreamDeckButtonIcon
                        iconId={btn.iconId}
                        customIconDataUrl={btn.customIconDataUrl}
                        className="cyber-deck-key-svg"
                        variant={
                          activeTheme === 'theme1' ||
                          activeTheme === 'theme2' ||
                          activeTheme === 'theme3'
                            ? 'crisp-white'
                            : 'neon'
                        }
                      />
                    </span>
                    {showButtonLabels && (
                      <span className="cyber-deck-key-label">{btn.name}</span>
                    )}
                  </div>
                  {isTooltipTarget && (
                    <span className="cyber-deck-btn-tooltip" role="tooltip">
                      <span className="cyber-deck-btn-tooltip-title">
                        매크로 스트림덱 · {btn.name || '버튼 3'}
                      </span>
                      <span className="cyber-deck-btn-tooltip-desc">{tooltipDesc}</span>
                    </span>
                  )}
                </button>
              );
            })}
          </div>

          {/* Bottom Execution Status (only shown when active) */}
          {executionStatus && (
            <div className="cyber-deck-status-bar" role="status" title={executionStatus}>
              {executionStatus}
            </div>
          )}
        </div>
        {!winState.isMaximized && resizeHandles}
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
