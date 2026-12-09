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

  const [webUrlInput, setWebUrlInput] = useState(DEFAULT_WEB_URL);
  const [isWebActive, setIsWebActive] = useState(false);
  const [webError, setWebError] = useState('');
  // 모드 전환은 CSS 배치만 바꾼다. 웹 뷰를 다시 열지 않아야 재생 상태가 유지된다.
  const [isFocusMode, setIsFocusMode] = useState(false);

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

  return (
    <div
      className={`cyber-stream-shell ${isFocusMode ? 'is-focus-mode' : ''}`}
      data-focused={isFocused}
      data-focus-mode={isFocusMode}
      aria-label="CYBER RABBIT OS 스트리밍 페이지"
      style={{
        backgroundImage: `url('${isFocusMode ? streamFocusBg : STREAM_PNG_BACKGROUND_URL}')`,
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

      {/* Web Viewer Viewport (full-width player frame) */}
      <div ref={videoAreaRef} className="cyber-stream-video-area">
        {webError && (
          <div
            className="cyber-stream-overlay-msg cyber-stream-overlay-msg--error"
            role="alert"
          >
            <p>{webError}</p>
          </div>
        )}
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
          onClick={() => setIsFocusMode((prev) => !prev)}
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
