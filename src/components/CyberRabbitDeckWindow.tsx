import React, { Suspense, useEffect, useRef, useState } from 'react';
import {
  Check,
  ChevronLeft,
  ChevronRight,
  MonitorPlay,
  Pencil,
  Plus,
} from 'lucide-react';
import { useWindowManager } from '../context/WindowManagerContext';
import { useDraggableWindow } from '../hooks/useDraggableWindow';
import { useResizableWindow } from '../hooks/useResizableWindow';
import {
  addCustomPage,
  executeMacroActions,
  getActiveInternalPageIndex,
  getCustomPageInternalPages,
  loadStreamDeckState,
  MAX_CUSTOM_PAGES,
  saveStreamDeckState,
  setCustomPageInternalIndex,
  STREAM_DECK_OPEN_PAGE_EVENT,
  type DeckThemeId,
  type StreamDeckState,
} from '../utils/streamDeckState';
import { STREAM_DECK_THEMES_CHANGED_EVENT } from '../utils/streamDeckIconLibrary';
import {
  STREAM_DECK_THEME_LAYOUTS,
  STREAM_DECK_WINDOW_CONTROL_LAYOUTS,
} from '../utils/streamDeckLayouts';
import { CyberRabbitDeckSettingsModal } from './CyberRabbitDeckSettingsModal';
import { CyberRabbitStreamingView } from './CyberRabbitStreamingView';
import { StreamDeckButtonIcon } from './StreamDeckIcons';
import { detectAppPlatform } from '../utils/crossPlatformStorage';
import './streamDeck.css';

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
  const [viewMode, setViewMode] = useState<'macro' | 'streaming'>('macro');
  const [isSettingsOpen, setIsSettingsOpen] = useState(false);
  const [slideOffset, setSlideOffset] = useState(0);
  const [executionStatus, setExecutionStatus] = useState('');
  const [isExecuting, setIsExecuting] = useState(false);
  const [editingPageIdx, setEditingPageIdx] = useState<number | null>(null);
  const [editingPageName, setEditingPageName] = useState('');
  const [transitionDir, setTransitionDir] = useState<'none' | 'standard' | 'slide-next' | 'slide-prev'>('none');
  const currentCustomForRef = deckState.pages[deckState.activePageIndex] || deckState.pages[0];
  const activeInternalForRef = currentCustomForRef
    ? getActiveInternalPageIndex(currentCustomForRef)
    : 0;
  const prevNavRef = useRef<{ custom: number; internal: number } | null>(null);
  if (prevNavRef.current === null) {
    prevNavRef.current = {
      custom: deckState.activePageIndex,
      internal: activeInternalForRef,
    };
  }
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
    const handleThemesChanged = () => {
      if (!isSettingsOpen) {
        setDeckState(loadStreamDeckState());
      }
    };
    window.addEventListener(STREAM_DECK_THEMES_CHANGED_EVENT, handleThemesChanged);
    return () => window.removeEventListener(STREAM_DECK_THEMES_CHANGED_EVENT, handleThemesChanged);
  }, [isSettingsOpen]);

  useEffect(() => {
    const prev = prevNavRef.current;
    if (!prev) return;
    if (prev.custom !== deckState.activePageIndex) {
      if (deckState.settings.pageTransitionMode === 'slide') {
        setTransitionDir(deckState.activePageIndex > prev.custom ? 'slide-next' : 'slide-prev');
      } else {
        setTransitionDir('standard');
      }
      prevNavRef.current = { custom: deckState.activePageIndex, internal: activeInternalForRef };
    } else if (prev.internal !== activeInternalForRef) {
      if (deckState.settings.pageTransitionMode === 'slide') {
        setTransitionDir(activeInternalForRef > prev.internal ? 'slide-next' : 'slide-prev');
      } else {
        setTransitionDir('standard');
      }
      prevNavRef.current = { custom: deckState.activePageIndex, internal: activeInternalForRef };
    }
  }, [deckState.activePageIndex, activeInternalForRef, deckState.settings.pageTransitionMode]);

  const { titleBarProps } = useDraggableWindow('stream_deck', windowRef);

  const { resizeHandles } = useResizableWindow('stream_deck', windowRef, {
    width: 824,
    height: 447,
  });

  if (!winState?.isOpen || (isAndroid && winState.isMinimized)) {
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
  const internalPages = getCustomPageInternalPages(currentPage);
  const activeInternalIndex = getActiveInternalPageIndex(currentPage);
  const currentInternalPage = internalPages[activeInternalIndex] || internalPages[0];
  const { lightingMode, staticColor, brightness, speed, pageTransitionMode } =
    deckState.settings;
  const pageCustom = currentPage.custom;
  const activeTheme: DeckThemeId =
    pageCustom?.themeOverride ?? deckState.settings.theme ?? 'theme1';
  const themeLayouts = STREAM_DECK_THEME_LAYOUTS[activeTheme];
  const windowControlsLayout = STREAM_DECK_WINDOW_CONTROL_LAYOUTS[activeTheme];
  const effectiveOpacity =
    typeof pageCustom?.cardOpacity === 'number'
      ? Math.max(0.4, Math.min(1, pageCustom.cardOpacity / 100))
      : brightness / 100;
  const effectiveIconScale =
    typeof pageCustom?.iconScale === 'number'
      ? Math.max(0.8, Math.min(2.0, pageCustom.iconScale / 100))
      : 1;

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

  const selectInternalPage = (nextInternalIdx: number) => {
    persistState((prev) => {
      const targetCustomIdx = prev.activePageIndex;
      const targetCustom = prev.pages[targetCustomIdx];
      if (!targetCustom) return prev;
      const list = getCustomPageInternalPages(targetCustom);
      const clamped = Math.max(0, Math.min(list.length - 1, nextInternalIdx));
      if (clamped === getActiveInternalPageIndex(targetCustom)) return prev;
      return {
        ...prev,
        pages: prev.pages.map((p, idx) =>
          idx === targetCustomIdx ? setCustomPageInternalIndex(p, clamped) : p
        ),
      };
    });
  };

  const goInternalPage = (delta: -1 | 1) => {
    selectInternalPage(activeInternalIndex + delta);
  };

  const handleAddPage = () => {
    if (deckState.pages.length >= MAX_CUSTOM_PAGES) return;
    persistState((prev) => {
      if (prev.pages.length >= MAX_CUSTOM_PAGES) return prev;
      const nextPages = addCustomPage(prev.pages);
      if (nextPages === prev.pages) return prev;
      return {
        ...prev,
        pages: nextPages,
        activePageIndex: nextPages.length - 1,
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
    if (slideOffset <= -45) goInternalPage(1);
    else if (slideOffset >= 45) goInternalPage(-1);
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

  const windowStyle: React.CSSProperties = winState.isMaximized
    ? {
        position: 'fixed',
        left: 4,
        top: 4,
        right: 4,
        bottom: 'calc(56px + env(safe-area-inset-bottom, 0px))',
        width: 'auto',
        height: 'auto',
        maxWidth: 'none',
        maxHeight: 'none',
        zIndex: getZIndex('stream_deck'),
        ...(winState.isMinimized ? { display: 'none' } : {}),
      }
    : {
        left: winState.position.x,
        top: winState.position.y,
        width: winState.size.width,
        height: winState.size.height,
        maxWidth: 'calc(100vw - 8px)',
        maxHeight: 'calc(100dvh - 60px - env(safe-area-inset-bottom, 0px))',
        zIndex: getZIndex('stream_deck'),
        ...(winState.isMinimized ? { display: 'none' } : {}),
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
        aria-hidden={winState.isMinimized}
        onPointerDownCapture={() => bringToFront('stream_deck')}
        aria-label="CYBER RABBIT OS STREAM DECK"
      >
        {viewMode === 'streaming' ? (
          <Suspense fallback={null}>
            <CyberRabbitStreamingView
              titleBarProps={titleBarProps}
              isFocused={isWindowFocused('stream_deck')}
              isMinimized={Boolean(winState.isMinimized)}
              onBack={() => setViewMode('macro')}
            />
          </Suspense>
        ) : (
        <div
          className={`cyber-deck-shell cyber-deck-shell--${activeTheme}`}
          data-theme={activeTheme}
          data-focused={isWindowFocused('stream_deck')}
          style={{
            backgroundImage: shellBackgroundUrl,
          }}
        >
          {/* Top Title Bar (drag handle + Top-Left Rabbit Logo Settings Trigger) */}
          <div {...titleBarProps} className="cyber-deck-titlebar">
            <button
              type="button"
              aria-label="환경설정"
              title="환경설정"
              onPointerDown={(e) => e.stopPropagation()}
              onMouseDown={(e) => e.stopPropagation()}
              onClick={() => setIsSettingsOpen(true)}
              className="cyber-deck-logo-trigger"
            />
          </div>

          {/* Transparent Artwork-Matched Window Controls (- □ ×) */}
          <div className="cyber-deck-window-controls-overlay">
            <button
              type="button"
              aria-label="CYBER RABBIT DECK 최소화"
              title="최소화"
              onPointerDown={(e) => e.stopPropagation()}
              onMouseDown={(e) => e.stopPropagation()}
              onClick={() => minimizeWindow('stream_deck')}
              className="cyber-deck-bg-win-btn"
              style={{
                left: `${windowControlsLayout.minimize.x}%`,
                top: `${windowControlsLayout.minimize.y}%`,
                width: `${windowControlsLayout.minimize.w}%`,
                height: `${windowControlsLayout.minimize.h}%`,
              }}
            />
            <button
              type="button"
              aria-label={winState.isMaximized ? 'CYBER RABBIT DECK 복원' : 'CYBER RABBIT DECK 최대화'}
              title={winState.isMaximized ? '복원' : '최대화'}
              onPointerDown={(e) => e.stopPropagation()}
              onMouseDown={(e) => e.stopPropagation()}
              onClick={() => toggleMaximizeWindow('stream_deck')}
              className="cyber-deck-bg-win-btn"
              style={{
                left: `${windowControlsLayout.maximize.x}%`,
                top: `${windowControlsLayout.maximize.y}%`,
                width: `${windowControlsLayout.maximize.w}%`,
                height: `${windowControlsLayout.maximize.h}%`,
              }}
            />
            <button
              type="button"
              aria-label="CYBER RABBIT DECK 닫기"
              title="닫기"
              onPointerDown={(e) => e.stopPropagation()}
              onMouseDown={(e) => e.stopPropagation()}
              onClick={() => closeWindow('stream_deck')}
              className="cyber-deck-bg-win-btn cyber-deck-bg-win-btn--close"
              style={{
                left: `${windowControlsLayout.close.x}%`,
                top: `${windowControlsLayout.close.y}%`,
                width: `${windowControlsLayout.close.w}%`,
                height: `${windowControlsLayout.close.h}%`,
              }}
            />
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
                              e.preventDefault();
                              e.stopPropagation();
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

              {deckState.pages.length < MAX_CUSTOM_PAGES && (
                <button
                  type="button"
                  onClick={handleAddPage}
                  className="cyber-deck-sidebar-add"
                  title="새 커스텀 페이지 추가 (최대 3개)"
                >
                  <Plus className="w-3 h-3" />
                  <span>ADD PAGE</span>
                </button>
              )}

              <button
                type="button"
                onClick={() => setViewMode('streaming')}
                className="cyber-deck-sidebar-stream"
                title="영상 감상용 스트리밍 페이지로 이동"
              >
                <MonitorPlay className="w-3 h-3" />
                <span>STREAM</span>
              </button>
            </div>

            <div className="cyber-deck-sidebar-pager">
              <button
                type="button"
                aria-label="이전 내부 페이지"
                disabled={activeInternalIndex === 0}
                onClick={() => goInternalPage(-1)}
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
                title={`${currentPage.name} 내부 페이지 ${activeInternalIndex + 1} / ${internalPages.length} (클릭하여 설정에서 내부 페이지 장수 변경)`}
              >
                {activeInternalIndex + 1}/{internalPages.length}
              </span>
              <button
                type="button"
                aria-label="다음 내부 페이지"
                disabled={activeInternalIndex >= internalPages.length - 1}
                onClick={() => goInternalPage(1)}
                className="cyber-deck-page-btn"
              >
                <ChevronRight className="w-3.5 h-3.5" />
              </button>
            </div>
          </aside>

          {/* 15-Slot Folder-Style Macro Buttons Canvas */}
          <div
            key={`${currentPage.id}-${currentInternalPage.id}`}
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
            {currentInternalPage.buttons.slice(0, 15).map((btn, idx) => {
              const layout = themeLayouts[idx] ?? themeLayouts[0];
              const frameUrl = `/streamdeck/buttons/${activeTheme}_${layout.slot}.webp?v=4`;
              const isPowerSlot =
                (activeTheme === 'theme1' || activeTheme === 'theme2') &&
                layout.slot === 'power';
              const isBottomRow = idx >= 10;
              const isRightEdge = idx % 5 === 4;
              const macroSummaries = btn.macros
                .map((m) => {
                  const label = m.label || m.type;
                  const detail =
                    m.summary ||
                    m.config?.command ||
                    m.config?.path ||
                    m.config?.target ||
                    m.config?.url ||
                    m.config?.keys ||
                    '';
                  return detail ? `${label}: ${detail}` : label;
                })
                .filter(Boolean);
              const tooltipTitle = btn.name || `버튼 ${idx + 1}`;
              const btnClass = [
                'cyber-deck-folder-btn',
                isPowerSlot ? 'cyber-deck-folder-btn--circle' : '',
                'cyber-deck-folder-btn--with-tooltip',
                isBottomRow ? 'cyber-deck-folder-btn--tooltip-top' : '',
                isRightEdge ? 'cyber-deck-folder-btn--tooltip-right' : '',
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
                  </div>
                  <span className="cyber-deck-btn-tooltip" role="tooltip">
                    <span className="cyber-deck-btn-tooltip-title">
                      {tooltipTitle}
                      {macroSummaries.length > 1 ? ` (${macroSummaries.length}개 매크로)` : ''}
                    </span>
                    {macroSummaries.length === 0 ? (
                      <span className="cyber-deck-btn-tooltip-desc">
                        설정된 매크로 동작 없음
                      </span>
                    ) : macroSummaries.length === 1 ? (
                      <span className="cyber-deck-btn-tooltip-desc">
                        {macroSummaries[0]}
                      </span>
                    ) : (
                      <span className="cyber-deck-btn-tooltip-list">
                        {macroSummaries.map((item, mIdx) => (
                          <span key={mIdx} className="cyber-deck-btn-tooltip-item">
                            {mIdx + 1}. {item}
                          </span>
                        ))}
                      </span>
                    )}
                  </span>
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
        )}
        {!winState.isMaximized && resizeHandles}
      </div>

      {isSettingsOpen && !winState.isMinimized && (
        <Suspense fallback={null}>
          <CyberRabbitDeckSettingsModal
            isOpen={isSettingsOpen}
            state={deckState}
            onClose={() => {
              setIsSettingsOpen(false);
              setDeckState(loadStreamDeckState());
            }}
            onSave={(nextState) => {
              // deckState 는 설정창을 닫을 때 다시 읽는다. 여기서 바꾸면 편집 위치가 초기화된다.
              try {
                saveStreamDeckState(nextState);
                return null;
              } catch (error) {
                return error instanceof Error ? error.message : String(error);
              }
            }}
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
        </Suspense>
      )}
    </>
  );
}
