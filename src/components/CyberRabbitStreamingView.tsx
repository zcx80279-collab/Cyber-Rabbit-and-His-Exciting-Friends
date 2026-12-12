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
import { clipBoundsForDomOverlays } from '../utils/nativeViewOverlay';
import { CyberWindowControls } from './CyberWindowFrame';
import frameStreamingPng from '../assets/images/streaming_ui/frame_streaming.png';
import frameStreamingSplitPng from '../assets/images/streaming_split_ui/frame_streaming_split.png';
import addressLeftPng from '../assets/images/streaming_split_ui/address_left.png';
import btnLeftBackPng from '../assets/images/streaming_split_ui/btn_left_back.png';
import btnLeftRefreshPng from '../assets/images/streaming_split_ui/btn_left_refresh.png';
import btnLeftHomePng from '../assets/images/streaming_split_ui/btn_left_home.png';
import btnLeftGoPng from '../assets/images/streaming_split_ui/btn_left_go.png';
import addressBarPng from '../assets/images/streaming_ui/address_bar.png';
import btnHomePng from '../assets/images/streaming_ui/btn_home.png';
import btnBackPng from '../assets/images/streaming_ui/btn_back.png';
import btnRefreshPng from '../assets/images/streaming_ui/btn_refresh.png';
import btnTabPng from '../assets/images/streaming_ui/btn_tab.png';
import btnSplitPng from '../assets/images/streaming_ui/btn_split.png';
import btnGoPng from '../assets/images/streaming_ui/btn_go.png';
import btnFavoritePng from '../assets/images/streaming_ui/btn_favorite.png';
import btnMinPng from '../assets/images/streaming_ui/btn_min.png';
import btnMaxPng from '../assets/images/streaming_ui/btn_max.png';
import btnClosePng from '../assets/images/streaming_ui/btn_close.png';

interface CyberRabbitStreamingViewProps {
  titleBarProps: React.HTMLAttributes<HTMLDivElement>;
  isFocused: boolean;
  isMinimized?: boolean;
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
  isMinimized = false,
  onBack,
}: CyberRabbitStreamingViewProps) {
  const { closeWindow, minimizeWindow, toggleMaximizeWindow } = useWindowManager();
  const videoAreaRef = useRef<HTMLDivElement | null>(null);
  const splitContainerRef = useRef<HTMLDivElement | null>(null);
  const leftAreaRef = useRef<HTMLDivElement | null>(null);

  const [webUrlInput, setWebUrlInput] = useState(DEFAULT_WEB_URL);
  const [isWebActive, setIsWebActive] = useState(false);
  const [webError, setWebError] = useState('');
  // 모드 전환은 CSS 배치만 바꾼다. 웹 뷰를 다시 열지 않아야 재생 상태가 유지된다.
  const [viewMode, setViewMode] = useState<'focus' | 'split'>('focus');
  const isFocusMode = true;
  const isSplitMode = viewMode === 'split';
  const isExtendedFrame = true;

  const [splitRatio, setSplitRatio] = useState(50);
  const [isDraggingSplit, setIsDraggingSplit] = useState(false);

  const [leftUrlInput, setLeftUrlInput] = useState(DEFAULT_LEFT_WEB_URL);
  const [isLeftWebActive, setIsLeftWebActive] = useState(false);
  const [leftWebError, setLeftWebError] = useState('');

  const [bookmarks, setBookmarks] = useState<StreamBookmark[]>(() => loadSavedBookmarks());
  const [isBookmarkListOpen, setIsBookmarkListOpen] = useState(false);
  const [overlayRevision, setOverlayRevision] = useState(0);

  // 전역 트레이 팝업(계정/설정/시작 메뉴/모달)이 열리면 겹치는 영역만 피해 네이티브 WebContentsView를 유지한다
  useEffect(() => {
    let rafId = 0;
    const scheduleSync = () => {
      if (rafId) cancelAnimationFrame(rafId);
      rafId = requestAnimationFrame(() => {
        rafId = 0;
        setOverlayRevision((n) => n + 1);
      });
    };
    const observer = new MutationObserver(scheduleSync);
    observer.observe(document.body, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: ['data-os-popover-open', 'data-os-modal-open', 'aria-modal'],
    });
    return () => {
      if (rafId) cancelAnimationFrame(rafId);
      observer.disconnect();
    };
  }, []);

  const canDisplayNative = !isMinimized && isFocused && !isBookmarkListOpen;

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
    if (rect.width < 10 || rect.height < 10) return null;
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

  // Keep WebContentsView visibility synced with minimized/focus/overlay state without destroying playback
  useEffect(() => {
    const webView = window.cyberRabbitDesktop?.streamDeck?.webView;
    if (!webView?.setVisible) return;
    void webView.setVisible(canDisplayNative).catch(() => {});
  }, [canDisplayNative]);

  // Keep WebContentsView strictly bounded to the web viewer viewport
  useEffect(() => {
    if (!isWebActive || !canDisplayNative) return;
    const webView = window.cyberRabbitDesktop?.streamDeck?.webView;
    const el = videoAreaRef.current;
    if (!webView || !el) return;

    const syncBounds = () => {
      const rawBounds = getVideoAreaBounds();
      if (!rawBounds) return;
      const clipped = clipBoundsForDomOverlays(rawBounds);
      if (!clipped) {
        void webView.setVisible?.(false).catch(() => {});
        return;
      }
      void webView.setVisible?.(true).catch(() => {});
      void webView.setBounds(clipped).catch(() => {});
    };

    syncBounds();
    const frameId = window.requestAnimationFrame(syncBounds);
    const observer = new ResizeObserver(syncBounds);
    observer.observe(el);
    window.addEventListener('resize', syncBounds);
    return () => {
      window.cancelAnimationFrame(frameId);
      observer.disconnect();
      window.removeEventListener('resize', syncBounds);
    };
  }, [getVideoAreaBounds, isWebActive, isSplitMode, canDisplayNative, overlayRevision]);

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

  const getLeftAreaBounds = useCallback(() => {
    const el = leftAreaRef.current;
    if (!el) return null;
    const rect = el.getBoundingClientRect();
    if (rect.width < 10 || rect.height < 10) return null;
    return {
      x: Math.round(rect.left),
      y: Math.round(rect.top),
      width: Math.max(1, Math.round(rect.width)),
      height: Math.max(1, Math.round(rect.height)),
    };
  }, []);

  const closeLeftWebView = useCallback(() => {
    setIsLeftWebActive(false);
    setLeftWebError('');
    const webView = window.cyberRabbitDesktop?.streamDeck?.webView as any;
    if (webView) {
      void webView.close('left').catch(() => {});
    }
  }, []);

  const openLeftWebUrl = useCallback(
    async (rawUrl: string) => {
      const webView = window.cyberRabbitDesktop?.streamDeck?.webView as any;
      if (!webView) {
        setLeftWebError('Windows Electron 데스크톱 앱에서만 웹 뷰어를 지원합니다.');
        return;
      }
      const bounds = getLeftAreaBounds();
      if (!bounds) return;
      setLeftWebError('');
      try {
        const res = await webView.open({ url: rawUrl, bounds, slot: 'left' });
        if (res?.url) setLeftUrlInput(res.url);
        setIsLeftWebActive(true);
      } catch (error) {
        setIsLeftWebActive(false);
        setLeftWebError(
          error instanceof Error ? error.message : '웹 페이지를 열지 못했습니다.'
        );
      }
    },
    [getLeftAreaBounds]
  );

  // Open/close left WebContentsView when split mode toggles
  useEffect(() => {
    if (!isSplitMode) {
      closeLeftWebView();
      return;
    }
    const frameId = window.requestAnimationFrame(() => {
      void openLeftWebUrl(leftUrlInput || DEFAULT_LEFT_WEB_URL);
    });
    return () => {
      window.cancelAnimationFrame(frameId);
      closeLeftWebView();
    };
  }, [isSplitMode, closeLeftWebView, openLeftWebUrl]);

  // Keep left WebContentsView strictly bounded to leftAreaRef
  useEffect(() => {
    if (!isSplitMode || !isLeftWebActive || !canDisplayNative) return;
    const webView = window.cyberRabbitDesktop?.streamDeck?.webView as any;
    const el = leftAreaRef.current;
    if (!webView || !el) return;

    const syncBounds = () => {
      const rawBounds = getLeftAreaBounds();
      if (!rawBounds) return;
      const clipped = clipBoundsForDomOverlays(rawBounds);
      if (clipped) {
        void webView.setBounds(clipped, 'left').catch(() => {});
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
  }, [getLeftAreaBounds, isLeftWebActive, isSplitMode, canDisplayNative, overlayRevision]);

  const handleLeftNavigate = useCallback(
    (rawUrl: string) => {
      const normalized = normalizeBookmarkUrl(rawUrl);
      setLeftUrlInput(normalized);
      void openLeftWebUrl(normalized);
    },
    [openLeftWebUrl]
  );

  const handleLeftBack = useCallback(() => {
    const webView = window.cyberRabbitDesktop?.streamDeck?.webView as any;
    void webView?.navigate('back', 'left');
  }, []);

  const handleLeftHome = useCallback(() => {
    handleLeftNavigate(DEFAULT_LEFT_WEB_URL);
  }, [handleLeftNavigate]);

  const handleLeftReload = useCallback(() => {
    const webView = window.cyberRabbitDesktop?.streamDeck?.webView as any;
    void webView?.navigate('reload', 'left');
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
      aria-label="스트리밍"
      style={{
        backgroundImage: `url('${isSplitMode ? frameStreamingSplitPng : frameStreamingPng}')`,
      }}
    >
      {/* Top drag handle */}
      <div {...titleBarProps} className="cyber-stream-drag-strip" />
      <div className="cyber-stream-title-badge" aria-hidden="true">
        <span>스트리밍</span>
      </div>

      {/* Split & Video Viewport Container */}
      <div ref={splitContainerRef} className="cyber-stream-viewport-container">
        {isSplitMode && (
          <div className="cyber-stream-split-exact-toolbar" data-no-drag="true">
            <button
              type="button"
              onClick={handleLeftBack}
              className="cyber-stream-exact-btn cyber-stream-split-btn--back"
              title="뒤로 가기"
              aria-label="왼쪽 브라우저 뒤로 가기"
            >
              <img src={btnLeftBackPng} alt="" draggable={false} />
            </button>
            <button
              type="button"
              onClick={handleLeftReload}
              className="cyber-stream-exact-btn cyber-stream-split-btn--refresh"
              title="새로고침"
              aria-label="왼쪽 브라우저 새로고침"
            >
              <img src={btnLeftRefreshPng} alt="" draggable={false} />
            </button>
            <button
              type="button"
              onClick={handleLeftHome}
              className="cyber-stream-exact-btn cyber-stream-split-btn--home"
              title="홈으로"
              aria-label="왼쪽 브라우저 홈"
            >
              <img src={btnLeftHomePng} alt="" draggable={false} />
            </button>
            <div
              className="cyber-stream-split-exact-address"
              style={{ backgroundImage: `url('${addressLeftPng}')` }}
              aria-hidden="true"
            />
            <form
              className="cyber-stream-exact-address-form"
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
                className="cyber-stream-split-exact-input"
                aria-label="왼쪽 브라우저 URL 입력"
              />
              <button
                type="submit"
                className="cyber-stream-exact-btn cyber-stream-split-btn--go"
                title="이동"
                aria-label="왼쪽 브라우저 이동"
              >
                <img src={btnLeftGoPng} alt="" draggable={false} />
              </button>
            </form>
          </div>
        )}

        {/* Left Browser Pane (WebContentsView slot: 'left') */}
        <div
          ref={leftAreaRef}
          className="cyber-stream-split-left-exact"
          style={isSplitMode ? undefined : { display: 'none' }}
          aria-hidden={!isSplitMode}
        >
          {leftWebError && (
            <div
              className="cyber-stream-overlay-msg cyber-stream-overlay-msg--error"
              role="alert"
            >
              <p>{leftWebError}</p>
            </div>
          )}
        </div>

        {/* Right / Main Web Viewer Viewport (YouTube WebContentsView) */}
        <div
          ref={videoAreaRef}
          className="cyber-stream-video-area"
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

      {/* Exact 1536x809 Top Bar Controls */}
      <div className="cyber-stream-exact-bar" data-no-drag="true">
        <button
          type="button"
          onClick={handleBackToMacro}
          className="cyber-stream-exact-btn cyber-stream-exact-btn--home"
          title="매크로 페이지로 복귀"
          aria-label="매크로 페이지 복귀"
        >
          <img src={btnHomePng} alt="" draggable={false} />
        </button>

        <button
          type="button"
          onClick={handleWebBack}
          className="cyber-stream-exact-btn cyber-stream-exact-btn--back"
          title="웹페이지 뒤로 가기"
          aria-label="웹페이지 뒤로 가기"
        >
          <img src={btnBackPng} alt="" draggable={false} />
        </button>

        <button
          type="button"
          onClick={handleWebReload}
          className="cyber-stream-exact-btn cyber-stream-exact-btn--refresh"
          title="웹페이지 새로고침"
          aria-label="웹페이지 새로고침"
        >
          <img src={btnRefreshPng} alt="" draggable={false} />
        </button>

        {bookmarks.length > 0 ? (
          <button
            type="button"
            onClick={() => setIsBookmarkListOpen((prev) => !prev)}
            className={`cyber-stream-exact-btn cyber-stream-exact-btn--tab ${isBookmarkListOpen ? 'is-active' : ''}`}
            title="저장된 즐겨찾기 목록"
            aria-label="저장된 즐겨찾기 목록"
            aria-expanded={isBookmarkListOpen}
          >
            <img src={btnTabPng} alt="" draggable={false} />
          </button>
        ) : (
          <div className="cyber-stream-exact-btn cyber-stream-exact-btn--tab" aria-hidden="true">
            <img src={btnTabPng} alt="" draggable={false} />
          </div>
        )}

        <button
          type="button"
          onClick={() => setViewMode((prev) => (prev === 'split' ? 'focus' : 'split'))}
          className={`cyber-stream-exact-btn cyber-stream-exact-btn--split ${isSplitMode ? 'is-active' : ''}`}
          title={isSplitMode ? '전체화면 모드로 복귀' : '반반 모드 전환'}
          aria-label={isSplitMode ? '전체화면 모드로 복귀' : '반반 모드 전환'}
          aria-pressed={isSplitMode}
        >
          <img src={btnSplitPng} alt="" draggable={false} />
        </button>

        <div
          className="cyber-stream-exact-address-bar"
          style={{ backgroundImage: `url('${addressBarPng}')` }}
          aria-hidden="true"
        />

        <form
          className="cyber-stream-exact-address-form"
          aria-label="웹 뷰어 제어 영역"
          onSubmit={(e) => {
            e.preventDefault();
            void openWebUrl(webUrlInput);
          }}
        >
          <input
            type="text"
            value={webUrlInput}
            onChange={(e) => setWebUrlInput(e.target.value)}
            placeholder="https://www.youtube.com/"
            className="cyber-stream-exact-address-input"
            aria-label="웹사이트 URL 입력"
          />
          <button
            type="submit"
            className="cyber-stream-exact-btn cyber-stream-exact-btn--go"
            title="이동"
            aria-label="이동"
          >
            <img src={btnGoPng} alt="" draggable={false} />
          </button>
        </form>

        <button
          type="button"
          onClick={handleToggleBookmark}
          className={`cyber-stream-exact-btn cyber-stream-exact-btn--favorite ${isCurrentBookmarked ? 'is-active' : ''}`}
          title={isCurrentBookmarked ? '즐겨찾기에서 제거' : '현재 주소를 즐겨찾기에 추가'}
          aria-label={isCurrentBookmarked ? '즐겨찾기에서 제거' : '현재 주소를 즐겨찾기에 추가'}
        >
          <img src={btnFavoritePng} alt="" draggable={false} />
        </button>

        {isBookmarkListOpen && bookmarks.length > 0 && (
          <div className="cyber-stream-bookmark-popover cyber-stream-exact-popover" role="menu" aria-label="즐겨찾기 목록">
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

        <button
          type="button"
          onClick={() => minimizeWindow('stream_deck')}
          className="cyber-stream-exact-btn cyber-stream-exact-btn--min"
          title="최소화"
          aria-label="최소화"
        >
          <img src={btnMinPng} alt="" draggable={false} />
        </button>

        <button
          type="button"
          onClick={() => toggleMaximizeWindow('stream_deck')}
          className="cyber-stream-exact-btn cyber-stream-exact-btn--max"
          title="최대화/복원"
          aria-label="최대화/복원"
        >
          <img src={btnMaxPng} alt="" draggable={false} />
        </button>

        <button
          type="button"
          onClick={handleCloseStreamWindow}
          className="cyber-stream-exact-btn cyber-stream-exact-btn--close"
          title="닫기"
          aria-label="닫기"
        >
          <img src={btnClosePng} alt="" draggable={false} />
        </button>
      </div>
    </div>
  );
}
