import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  Bookmark,
  ExternalLink,
  Home,
  Link2,
  Maximize2,
  Minimize2,
  RotateCw,
  Star,
  X,
} from 'lucide-react';
import { useWindowManager } from '../context/WindowManagerContext';
import { CyberWindowControls } from './CyberWindowFrame';
import lakeStreamTopFill from '../assets/images/lake_stream_filled_1796231905013.jpg';
import streamFocusBg from '../assets/images/stream_focus_bg.png';
import streamIconFocus from '../assets/images/stream_icon_focus.png';
import streamIconNormal from '../assets/images/stream_icon_normal.png';
import streamIconSplit from '../assets/images/stream_icon_split.png';

interface CyberRabbitStreamingViewProps {
  titleBarProps: React.HTMLAttributes<HTMLDivElement>;
  isFocused: boolean;
  onBack: () => void;
}

interface StreamBookmark {
  id: string;
  title: string;
  url: string;
}

const DEFAULT_WEB_URL = 'https://www.youtube.com/';
const DEFAULT_LEFT_WEB_URL = 'https://www.google.com/';
const STREAM_BOOKMARKS_STORAGE_KEY = 'cyber_rabbit_stream_bookmarks_v1';
// Wide jade-lake frame (lotus, koi, lily pads, lantern, water) without the old AI chat panel.
const STREAM_PNG_BACKGROUND_URL = '/assets/aistudio/stream_lake_wide_frame.webp';

function normalizeBookmarkUrl(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) return DEFAULT_WEB_URL;
  return /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
}

function getBookmarkLabel(url: string): string {
  try {
    const parsed = new URL(url);
    return parsed.hostname.replace(/^www\./i, '') || url;
  } catch {
    return url;
  }
}

function loadSavedBookmarks(): StreamBookmark[] {
  try {
    const raw = localStorage.getItem(STREAM_BOOKMARKS_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (item): item is StreamBookmark =>
        Boolean(item) &&
        typeof item.id === 'string' &&
        typeof item.title === 'string' &&
        typeof item.url === 'string'
    );
  } catch {
    return [];
  }
}

export function CyberRabbitStreamingView({
  titleBarProps,
  isFocused,
  onBack,
}: CyberRabbitStreamingViewProps) {
  const { closeWindow } = useWindowManager();
  const videoAreaRef = useRef<HTMLDivElement | null>(null);
  const splitContainerRef = useRef<HTMLDivElement | null>(null);
  const leftIframeRef = useRef<HTMLIFrameElement | null>(null);

  const [webUrlInput, setWebUrlInput] = useState(DEFAULT_WEB_URL);
  const [isWebActive, setIsWebActive] = useState(false);
  const [webError, setWebError] = useState('');
  // 모드 전환은 CSS 배치만 바꾼다. 웹 뷰를 다시 열지 않아야 재생 상태가 유지된다.
  const [viewMode, setViewMode] = useState<'normal' | 'focus' | 'split'>('normal');
  const isFocusMode = viewMode === 'focus';
  const isSplitMode = viewMode === 'split';
  const isExtendedFrame = isFocusMode || isSplitMode;

  const [splitRatio, setSplitRatio] = useState(50);
  const [isDraggingSplit, setIsDraggingSplit] = useState(false);

  const [leftUrlInput, setLeftUrlInput] = useState(DEFAULT_LEFT_WEB_URL);
  const [leftHistory, setLeftHistory] = useState<string[]>([DEFAULT_LEFT_WEB_URL]);
  const [leftHistoryIndex, setLeftHistoryIndex] = useState(0);
  const [leftReloadKey, setLeftReloadKey] = useState(0);

  const [bookmarks, setBookmarks] = useState<StreamBookmark[]>(() => loadSavedBookmarks());
  const [isBookmarkListOpen, setIsBookmarkListOpen] = useState(false);

  useEffect(() => {
    try {
      localStorage.setItem(STREAM_BOOKMARKS_STORAGE_KEY, JSON.stringify(bookmarks));
    } catch {
      // ignore storage errors
    }
  }, [bookmarks]);

  const normalizedCurrentUrl = useMemo(
    () => normalizeBookmarkUrl(webUrlInput),
    [webUrlInput]
  );

  const isCurrentBookmarked = useMemo(
    () => bookmarks.some((item) => item.url === normalizedCurrentUrl),
    [bookmarks, normalizedCurrentUrl]
  );

  const closeWebView = useCallback(() => {
    setIsWebActive(false);
    setWebError('');
    const webView = window.cyberRabbitDesktop?.streamDeck?.webView;
    if (webView) {
      void webView.close().catch(() => {});
    }
  }, []);

  const getVideoAreaBounds = useCallback(() => {
    const el = videoAreaRef.current;
    if (!el) return null;
    const rect = el.getBoundingClientRect();
    return {
      x: Math.round(rect.left),
      y: Math.round(rect.top),
      width: Math.max(1, Math.round(rect.width)),
      height: Math.max(1, Math.round(rect.height)),
    };
  }, []);

  const openWebUrl = useCallback(
    async (rawUrl: string) => {
      const webView = window.cyberRabbitDesktop?.streamDeck?.webView;
      if (!webView) {
        setWebError('Windows Electron 데스크톱 앱에서만 웹 뷰어를 지원합니다.');
        return;
      }
      const bounds = getVideoAreaBounds();
      if (!bounds) return;
      setWebError('');
      try {
        const res = await webView.open({ url: rawUrl, bounds });
        if (res?.url) setWebUrlInput(res.url);
        setIsWebActive(true);
      } catch (error) {
        setIsWebActive(false);
        setWebError(
          error instanceof Error ? error.message : '웹 페이지를 열지 못했습니다.'
        );
      }
    },
    [getVideoAreaBounds]
  );

  // Open web viewer automatically on mount and clean up on unmount
  useEffect(() => {
    const frameId = window.requestAnimationFrame(() => {
      void openWebUrl(DEFAULT_WEB_URL);
    });
    return () => {
      window.cancelAnimationFrame(frameId);
      closeWebView();
    };
  }, [closeWebView, openWebUrl]);

  // Keep WebContentsView strictly bounded to the web viewer viewport
  useEffect(() => {
    if (!isWebActive) return;
    const webView = window.cyberRabbitDesktop?.streamDeck?.webView;
    const el = videoAreaRef.current;
    if (!webView || !el) return;

    const syncBounds = () => {
      const bounds = getVideoAreaBounds();
      if (bounds) {
        void webView.setBounds(bounds).catch(() => {});
      }
    };

    syncBounds();
    const observer = new ResizeObserver(syncBounds);
    observer.observe(el);
    window.addEventListener('resize', syncBounds);
    return () => {
      observer.disconnect();
      window.removeEventListener('resize', syncBounds);
    };
  }, [getVideoAreaBounds, isWebActive]);

  const handleBackToMacro = useCallback(() => {
    closeWebView();
    onBack();
  }, [closeWebView, onBack]);

  const handleCloseStreamWindow = useCallback(() => {
    closeWebView();
    closeWindow('stream_deck');
  }, [closeWebView, closeWindow]);

  const handleWebBack = useCallback(() => {
    void window.cyberRabbitDesktop?.streamDeck?.webView?.navigate('back');
  }, []);

  const handleWebReload = useCallback(() => {
    void window.cyberRabbitDesktop?.streamDeck?.webView?.navigate('reload');
  }, []);

  const handleToggleBookmark = useCallback(() => {
    const targetUrl = normalizeBookmarkUrl(webUrlInput);
    setBookmarks((prev) => {
      const exists = prev.some((item) => item.url === targetUrl);
      if (exists) {
        return prev.filter((item) => item.url !== targetUrl);
      }
      return [
        {
          id: `bm-${Date.now()}`,
          title: getBookmarkLabel(targetUrl),
          url: targetUrl,
        },
        ...prev,
      ];
    });
  }, [webUrlInput]);

  const handleOpenBookmark = useCallback(
    (url: string) => {
      setWebUrlInput(url);
      setIsBookmarkListOpen(false);
      void openWebUrl(url);
    },
    [openWebUrl]
  );

  const handleRemoveBookmark = useCallback((id: string) => {
    setBookmarks((prev) => prev.filter((item) => item.id !== id));
  }, []);

  const currentLeftUrl = leftHistory[leftHistoryIndex] ?? DEFAULT_LEFT_WEB_URL;

  const handleLeftNavigate = useCallback(
    (rawUrl: string) => {
      const normalized = normalizeBookmarkUrl(rawUrl);
      setLeftUrlInput(normalized);
      setLeftHistory((prev) => {
        const next = prev.slice(0, leftHistoryIndex + 1);
        next.push(normalized);
        return next;
      });
      setLeftHistoryIndex((prev) => prev + 1);
    },
    [leftHistoryIndex]
  );

  const handleLeftBack = useCallback(() => {
    if (leftHistoryIndex > 0) {
      const nextIdx = leftHistoryIndex - 1;
      setLeftHistoryIndex(nextIdx);
      setLeftUrlInput(leftHistory[nextIdx] ?? DEFAULT_LEFT_WEB_URL);
    }
  }, [leftHistory, leftHistoryIndex]);

  const handleLeftHome = useCallback(() => {
    handleLeftNavigate(DEFAULT_LEFT_WEB_URL);
  }, [handleLeftNavigate]);

  const handleLeftReload = useCallback(() => {
    setLeftReloadKey((prev) => prev + 1);
  }, []);

  const handleSplitPointerDown = useCallback((e: React.PointerEvent<HTMLDivElement>) => {
    e.preventDefault();
    e.stopPropagation();
    setIsDraggingSplit(true);
  }, []);

  useEffect(() => {
    if (!isDraggingSplit) return;
    const handlePointerMove = (e: PointerEvent) => {
      const container = splitContainerRef.current;
      if (!container) return;
      const rect = container.getBoundingClientRect();
      if (rect.width <= 0) return;
      const rawRatio = ((e.clientX - rect.left) / rect.width) * 100;
      const clamped = Math.min(80, Math.max(20, rawRatio));
      setSplitRatio(Math.round(clamped * 10) / 10);
    };
    const handlePointerUp = () => {
      setIsDraggingSplit(false);
    };
    window.addEventListener('pointermove', handlePointerMove);
    window.addEventListener('pointerup', handlePointerUp);
    window.addEventListener('pointercancel', handlePointerUp);
    return () => {
      window.removeEventListener('pointermove', handlePointerMove);
      window.removeEventListener('pointerup', handlePointerUp);
      window.removeEventListener('pointercancel', handlePointerUp);
    };
  }, [isDraggingSplit]);

  return (
    <div
      className={`cyber-stream-shell ${isExtendedFrame ? 'is-focus-mode' : ''} ${isSplitMode ? 'is-split-mode' : ''} ${isDraggingSplit ? 'is-dragging-split' : ''}`}
      data-focused={isFocused}
      data-focus-mode={isFocusMode}
      data-split-mode={isSplitMode}
      aria-label="CYBER RABBIT OS 스트리밍 페이지"
      style={{
        backgroundImage: `url('${isExtendedFrame ? streamFocusBg : STREAM_PNG_BACKGROUND_URL}')`,
      }}
    >
      {/* Seamless lake water top-band extension connecting naturally into the frame below */}
      <div
        className="cyber-stream-top-fill"
        aria-hidden="true"
        style={{
          backgroundImage: `url('${lakeStreamTopFill}')`,
        }}
      />

      {/* Top drag handle so the window remains draggable */}
      <div {...titleBarProps} className="cyber-stream-drag-strip" />

      {/* Split & Video Viewport Container */}
      <div ref={splitContainerRef} className="cyber-stream-viewport-container">
        {/* Left Browser Pane (kept mounted when in split mode; hidden otherwise to preserve state) */}
        <div
          className="cyber-stream-split-left"
          style={isSplitMode ? { width: `calc(${splitRatio}% - 5px)` } : { display: 'none' }}
          aria-hidden={!isSplitMode}
        >
          <div className="cyber-stream-split-toolbar" data-no-drag="true">
            <div className="cyber-stream-split-nav">
              <button
                type="button"
                onClick={handleLeftBack}
                disabled={leftHistoryIndex <= 0}
                className="cyber-stream-split-nav-btn"
                title="뒤로 가기"
                aria-label="왼쪽 브라우저 뒤로 가기"
              >
                <ArrowLeft className="w-3.5 h-3.5" aria-hidden="true" />
              </button>
              <button
                type="button"
                onClick={handleLeftReload}
                className="cyber-stream-split-nav-btn"
                title="새로고침"
                aria-label="왼쪽 브라우저 새로고침"
              >
                <RotateCw className="w-3.5 h-3.5" aria-hidden="true" />
              </button>
              <button
                type="button"
                onClick={handleLeftHome}
                className="cyber-stream-split-nav-btn"
                title="홈으로"
                aria-label="왼쪽 브라우저 홈"
              >
                <Home className="w-3.5 h-3.5" aria-hidden="true" />
              </button>
            </div>
            <form
              className="cyber-stream-split-url-form"
              onSubmit={(e) => {
                e.preventDefault();
                handleLeftNavigate(leftUrlInput);
              }}
            >
              <input
                type="text"
                value={leftUrlInput}
                onChange={(e) => setLeftUrlInput(e.target.value)}
                placeholder="https://www.google.com/"
                className="cyber-stream-split-url-input"
                aria-label="왼쪽 브라우저 URL 입력"
              />
              <button
                type="submit"
                className="cyber-stream-split-go-btn"
                title="이동"
                aria-label="왼쪽 브라우저 이동"
              >
                이동
              </button>
            </form>
          </div>
          <iframe
            ref={leftIframeRef}
            key={leftReloadKey}
            src={currentLeftUrl}
            title="왼쪽 웹 브라우저"
            className="cyber-stream-split-iframe"
            sandbox="allow-same-origin allow-scripts allow-forms allow-popups allow-popups-to-escape-sandbox"
          />
        </div>

        {/* Center Draggable Divider */}
        {isSplitMode && (
          <div
            className="cyber-stream-split-divider"
            role="separator"
            aria-orientation="vertical"
            aria-label="화면 분할 비율 조절"
            aria-valuenow={Math.round(splitRatio)}
            aria-valuemin={20}
            aria-valuemax={80}
            data-no-drag="true"
            onPointerDown={handleSplitPointerDown}
          >
            <div className="cyber-stream-split-divider-handle" />
          </div>
        )}

        {/* Right / Main Web Viewer Viewport (YouTube WebContentsView) */}
        <div
          ref={videoAreaRef}
          className="cyber-stream-video-area"
          style={isSplitMode ? { width: `calc(${100 - splitRatio}% - 5px)` } : undefined}
        >
          {webError && (
            <div
              className="cyber-stream-overlay-msg cyber-stream-overlay-msg--error"
              role="alert"
            >
              <p>{webError}</p>
            </div>
          )}
        </div>
      </div>

      {/* Top/Bottom Control Bar & Feature Icon Strip */}
      <div className="cyber-stream-top-bar">
        {/* Bottom Control Bar: URL Input + Go + Bookmarks spanning the full player width */}
        <div className="cyber-stream-control-bar" data-no-drag="true">
        <form
          className="cyber-stream-url-form"
          aria-label="웹 뷰어 제어 영역"
          onSubmit={(e) => {
            e.preventDefault();
            void openWebUrl(webUrlInput);
          }}
        >
          <div className="cyber-stream-url-input-wrap">
            <Link2 className="cyber-stream-url-icon" aria-hidden="true" />
            <input
              type="text"
              value={webUrlInput}
              onChange={(e) => setWebUrlInput(e.target.value)}
              placeholder="https://www.youtube.com/"
              className="cyber-stream-url-input"
              aria-label="웹사이트 URL 입력"
            />
          </div>
          <button
            type="submit"
            className="cyber-stream-ctrl-btn--start"
            title="이동"
            aria-label="이동"
          >
            <ExternalLink className="cyber-stream-btn-icon" aria-hidden="true" />
            <span>이동</span>
          </button>
        </form>

        <div className="cyber-stream-bookmarks-slot" aria-label="즐겨찾기 영역">
          <button
            type="button"
            onClick={handleToggleBookmark}
            className={`cyber-stream-bookmark-btn ${isCurrentBookmarked ? 'is-bookmarked' : ''}`}
            title={isCurrentBookmarked ? '즐겨찾기에서 제거' : '현재 주소를 즐겨찾기에 추가'}
            aria-label={isCurrentBookmarked ? '즐겨찾기에서 제거' : '현재 주소를 즐겨찾기에 추가'}
          >
            <Star
              className="cyber-stream-bookmark-star shrink-0"
              fill={isCurrentBookmarked ? 'currentColor' : 'none'}
            />
            <span>{isCurrentBookmarked ? '즐겨찾기됨' : '즐겨찾기에 추가'}</span>
          </button>

          {bookmarks.length > 0 && (
            <button
              type="button"
              onClick={() => setIsBookmarkListOpen((prev) => !prev)}
              className={`cyber-stream-bookmark-list-btn ${
                isBookmarkListOpen ? 'is-active' : ''
              }`}
              title="저장된 즐겨찾기 목록"
              aria-label="저장된 즐겨찾기 목록"
              aria-expanded={isBookmarkListOpen}
            >
              <Bookmark className="cyber-stream-bookmark-list-icon" />
              <span>{bookmarks.length}</span>
            </button>
          )}

          {isBookmarkListOpen && bookmarks.length > 0 && (
            <div className="cyber-stream-bookmark-popover" role="menu" aria-label="즐겨찾기 목록">
              {bookmarks.map((bm) => (
                <div key={bm.id} className="cyber-stream-bookmark-item">
                  <button
                    type="button"
                    onClick={() => handleOpenBookmark(bm.url)}
                    className="cyber-stream-bookmark-link"
                    title={bm.url}
                  >
                    <Star className="w-3 h-3 shrink-0" fill="currentColor" />
                    <span>{bm.title}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => handleRemoveBookmark(bm.id)}
                    className="cyber-stream-bookmark-del"
                    aria-label={`${bm.title} 즐겨찾기 삭제`}
                    title="삭제"
                  >
                    <X className="w-3 h-3" />
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Top Feature Icon Strip (moved into the upper water band) */}
      <div
        className="cyber-stream-right-strip"
        aria-label="기능 아이콘 영역"
        data-no-drag="true"
        onPointerDown={(e) => e.stopPropagation()}
        onMouseDown={(e) => e.stopPropagation()}
        onTouchStart={(e) => e.stopPropagation()}
      >
        <button
          type="button"
          onClick={handleBackToMacro}
          className="cyber-stream-back-btn"
          title="매크로 페이지로 복귀"
          aria-label="매크로 페이지 복귀"
        >
          <Home className="cyber-stream-nav-svg" aria-hidden="true" />
        </button>
        <button
          type="button"
          onClick={handleWebBack}
          className="cyber-stream-icon-btn cyber-stream-icon-btn--back"
          title="웹페이지 뒤로 가기"
          aria-label="웹페이지 뒤로 가기"
        >
          <ArrowLeft className="cyber-stream-nav-svg" aria-hidden="true" />
        </button>
        <button
          type="button"
          onClick={handleWebReload}
          className="cyber-stream-icon-btn cyber-stream-icon-btn--reload"
          title="웹페이지 새로고침"
          aria-label="웹페이지 새로고침"
        >
          <RotateCw className="cyber-stream-nav-svg" aria-hidden="true" />
        </button>
        <button
          type="button"
          onClick={() => setViewMode((prev) => (prev === 'focus' ? 'normal' : 'focus'))}
          className={`cyber-stream-icon-btn cyber-stream-icon-btn--focus ${isFocusMode ? 'is-active' : ''}`}
          title={isFocusMode ? '일반 모드로 복귀' : '집중 모드 전환'}
          aria-label={isFocusMode ? '일반 모드로 복귀' : '집중 모드 전환'}
          aria-pressed={isFocusMode}
        >
          <img
            src={isFocusMode ? streamIconNormal : streamIconFocus}
            alt=""
            className="cyber-stream-png-icon"
            aria-hidden="true"
          />
        </button>
        <button
          type="button"
          onClick={() => setViewMode((prev) => (prev === 'split' ? 'normal' : 'split'))}
          className={`cyber-stream-icon-btn cyber-stream-icon-btn--split ${isSplitMode ? 'is-active' : ''}`}
          title={isSplitMode ? '일반 모드로 복귀' : '반반 무많이 모드 전환'}
          aria-label={isSplitMode ? '일반 모드로 복귀' : '반반 무많이 모드 전환'}
          aria-pressed={isSplitMode}
        >
          <img
            src={streamIconSplit}
            alt=""
            className="cyber-stream-png-icon"
            aria-hidden="true"
          />
        </button>
      </div>

      {/* Top-right Window Controls (Minimize / Maximize-Restore / Close) */}
      <CyberWindowControls
        windowId="stream_deck"
        windowLabel="CYBER RABBIT DECK"
        onClose={handleCloseStreamWindow}
        className="cyber-stream-win-controls"
      />
      </div>
    </div>
  );
}
