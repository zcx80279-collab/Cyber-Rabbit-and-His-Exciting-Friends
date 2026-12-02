import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  Bookmark,
  Home,
  RotateCw,
  Sparkles,
  Star,
  X,
} from 'lucide-react';
import { useWindowManager } from '../context/WindowManagerContext';
import { defaultRuntimeBridge } from '../modules/controlCenter/runtime/runtimeBridge';
import type { AgentPersonalGuideline } from '../modules/controlCenter/types/controlCenter';
import { CyberWindowControls } from './CyberWindowFrame';
import lakeStreamTopFill from '../assets/images/lake_stream_filled_1796231905013.jpg';

interface CyberRabbitStreamingViewProps {
  titleBarProps: React.HTMLAttributes<HTMLDivElement>;
  isFocused: boolean;
  onBack: () => void;
}

interface StreamChatMessage {
  id: string;
  role: 'user' | 'assistant' | 'error';
  text: string;
}

interface StreamBookmark {
  id: string;
  title: string;
  url: string;
}

const DEFAULT_WEB_URL = 'https://www.youtube.com/';
const STREAM_BOOKMARKS_STORAGE_KEY = 'cyber_rabbit_stream_bookmarks_v1';
const STREAM_PNG_BACKGROUND_URL =
  '/assets/aistudio/______________AI__has_watermark___2f8fd46e.png';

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

function buildRookieSystemInstruction(personal?: AgentPersonalGuideline | null): string | undefined {
  if (!personal) return undefined;
  const blocks: Array<[string, string | undefined]> = [
    ['Assigned work', personal.assignedWork],
    ['Personal role', personal.personalRole],
    ['Work rules', personal.workRules],
    ['Personal prompt', personal.content],
  ];
  const formatted = blocks
    .filter((block): block is [string, string] => Boolean(block[1]?.trim()))
    .map(([label, content]) => `[${label}]\n${content.trim()}`);
  return formatted.length > 0 ? formatted.join('\n\n') : undefined;
}

export function CyberRabbitStreamingView({
  titleBarProps,
  isFocused,
  onBack,
}: CyberRabbitStreamingViewProps) {
  const { closeWindow } = useWindowManager();
  const videoAreaRef = useRef<HTMLDivElement | null>(null);
  const chatScrollRef = useRef<HTMLDivElement | null>(null);
  const chatAbortRef = useRef<AbortController | null>(null);

  const [webUrlInput, setWebUrlInput] = useState(DEFAULT_WEB_URL);
  const [isWebActive, setIsWebActive] = useState(false);
  const [webError, setWebError] = useState('');

  const [bookmarks, setBookmarks] = useState<StreamBookmark[]>(() => loadSavedBookmarks());
  const [isBookmarkListOpen, setIsBookmarkListOpen] = useState(false);

  const [chatMessages, setChatMessages] = useState<StreamChatMessage[]>([]);
  const [chatInput, setChatInput] = useState('');
  const [isSendingChat, setIsSendingChat] = useState(false);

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
      chatAbortRef.current?.abort();
      chatAbortRef.current = null;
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

  // Scroll chat to bottom when messages update
  useEffect(() => {
    const el = chatScrollRef.current;
    if (el) {
      el.scrollTop = el.scrollHeight;
    }
  }, [chatMessages, isSendingChat]);

  const handleBackToMacro = useCallback(() => {
    chatAbortRef.current?.abort();
    chatAbortRef.current = null;
    closeWebView();
    onBack();
  }, [closeWebView, onBack]);

  const handleCloseStreamWindow = useCallback(() => {
    chatAbortRef.current?.abort();
    chatAbortRef.current = null;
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

  const handleSendChat = useCallback(
    async (e: React.FormEvent) => {
      e.preventDefault();
      const prompt = chatInput.trim();
      if (!prompt || isSendingChat) return;

      const userMsg: StreamChatMessage = {
        id: `u-${Date.now()}`,
        role: 'user',
        text: prompt,
      };
      const nextHistory = [...chatMessages, userMsg];
      setChatMessages(nextHistory);
      setChatInput('');
      setIsSendingChat(true);

      const controller = new AbortController();
      chatAbortRef.current = controller;

      try {
        // Read existing Control Center settings for Rookie (Ollama) without mutating Control Center state
        let systemInstruction: string | undefined;
        let selectedModel: string | undefined;
        try {
          const store = await defaultRuntimeBridge.loadStore();
          if (store) {
            systemInstruction = buildRookieSystemInstruction(
              store.personalGuidelinesById?.ollama
            );
            selectedModel = store.selectedModelsByAgent?.ollama?.trim() || undefined;
          }
        } catch {
          // Proceed with default Ollama settings if store read fails
        }

        const contextMessages = nextHistory
          .filter((m) => m.role === 'user' || m.role === 'assistant')
          .slice(-10, -1)
          .map((m) => ({
            from: m.role === 'user' ? '관리자' : '신입',
            content: m.text,
          }));

        const response = await defaultRuntimeBridge.executeConnector(
          {
            serviceId: 'ollama',
            prompt,
            systemInstruction,
            model: selectedModel,
            userApprovedExecution: true,
            contextMessages,
          },
          controller.signal
        );

        if (controller.signal.aborted) return;

        if (response.ok && response.text.trim()) {
          setChatMessages((prev) => [
            ...prev,
            {
              id: `a-${Date.now()}`,
              role: 'assistant',
              text: response.text.trim(),
            },
          ]);
        } else {
          setChatMessages((prev) => [
            ...prev,
            {
              id: `e-${Date.now()}`,
              role: 'error',
              text: response.errorMessage || '신입 AI 응답을 가져오지 못했습니다.',
            },
          ]);
        }
      } catch (error) {
        if (controller.signal.aborted) return;
        setChatMessages((prev) => [
          ...prev,
          {
            id: `e-${Date.now()}`,
            role: 'error',
            text:
              error instanceof Error
                ? error.message
                : '신입 AI 연결 중 오류가 발생했습니다.',
          },
        ]);
      } finally {
        if (chatAbortRef.current === controller) {
          chatAbortRef.current = null;
        }
        setIsSendingChat(false);
      }
    },
    [chatInput, chatMessages, isSendingChat]
  );

  const hasDynamicBookmarkUi = isCurrentBookmarked || bookmarks.length > 0;

  return (
    <div
      className="cyber-stream-shell"
      data-focused={isFocused}
      aria-label="CYBER RABBIT OS 스트리밍 페이지"
      style={{
        backgroundImage: `url('${STREAM_PNG_BACKGROUND_URL}')`,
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

      {/* Web Viewer Viewport (opaque area replacing the sample YouTube screen in PNG) */}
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

      {/* Bottom Control Strip: URL Input + Go + Bookmarks aligned directly over PNG */}
      <form
        className="cyber-stream-url-form"
        aria-label="웹 뷰어 제어 영역"
        onSubmit={(e) => {
          e.preventDefault();
          void openWebUrl(webUrlInput);
        }}
      >
        <div className="cyber-stream-url-input-wrap">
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
          className="cyber-stream-ctrl-btn cyber-stream-ctrl-btn--start"
          title="이동"
          aria-label="이동"
        >
          <span className="sr-only">이동</span>
        </button>
      </form>

      {/* Bookmarks Bar aligned over PNG */}
      <div
        className={`cyber-stream-bookmarks-slot ${hasDynamicBookmarkUi ? 'is-masked' : ''}`}
        aria-label="즐겨찾기 영역"
      >
        <button
          type="button"
          onClick={handleToggleBookmark}
          className={`cyber-stream-bookmark-btn ${
            isCurrentBookmarked ? 'is-bookmarked' : ''
          } ${hasDynamicBookmarkUi ? 'is-masked' : ''}`}
          title={isCurrentBookmarked ? '즐겨찾기에서 제거' : '현재 주소를 즐겨찾기에 추가'}
          aria-label={isCurrentBookmarked ? '즐겨찾기에서 제거' : '현재 주소를 즐겨찾기에 추가'}
        >
          {hasDynamicBookmarkUi ? (
            <>
              <Star
                className="cyber-stream-bookmark-star shrink-0"
                fill={isCurrentBookmarked ? 'currentColor' : 'none'}
              />
              <span>{isCurrentBookmarked ? '즐겨찾기됨' : '즐겨찾기에 추가'}</span>
            </>
          ) : (
            <span className="sr-only">즐겨찾기에 추가</span>
          )}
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
      </div>

      {/* Subtle water mask over the old baked-in middle-channel icon art */}
      <div className="cyber-stream-old-icons-mask" aria-hidden="true" />

      {/* Top-right Window Controls (Minimize / Maximize-Restore / Close) */}
      <CyberWindowControls
        windowId="stream_deck"
        windowLabel="CYBER RABBIT DECK"
        onClose={handleCloseStreamWindow}
        className="cyber-stream-win-controls"
      />

      {/* Right Area: Rookie AI (Ollama) Chat aligned over PNG */}
      <aside className="cyber-stream-right" aria-label="신입 AI 채팅 영역">
        <div ref={chatScrollRef} className="cyber-stream-chat-messages">
          {chatMessages.length === 0 ? (
            <div className="cyber-stream-chat-empty">
              신입 AI와 자유롭게 대화해 보세요.
            </div>
          ) : (
            chatMessages.map((msg) => (
              <div
                key={msg.id}
                className={`cyber-stream-chat-row cyber-stream-chat-row--${msg.role}`}
              >
                {msg.role !== 'user' && (
                  <span className="cyber-stream-chat-avatar" aria-hidden="true">
                    <Sparkles className="w-3.5 h-3.5" />
                  </span>
                )}
                <div className={`cyber-stream-chat-bubble cyber-stream-chat-bubble--${msg.role}`}>
                  {msg.text}
                </div>
              </div>
            ))
          )}
          {isSendingChat && (
            <div className="cyber-stream-chat-row cyber-stream-chat-row--assistant">
              <span className="cyber-stream-chat-avatar" aria-hidden="true">
                <Sparkles className="w-3.5 h-3.5" />
              </span>
              <div className="cyber-stream-chat-bubble cyber-stream-chat-bubble--pending">
                응답 작성 중...
              </div>
            </div>
          )}
        </div>

        <form className="cyber-stream-chat-form" onSubmit={(e) => void handleSendChat(e)}>
          <input
            type="text"
            value={chatInput}
            onChange={(e) => setChatInput(e.target.value)}
            placeholder="메시지 입력..."
            className="cyber-stream-chat-input"
            aria-label="신입 AI 메시지 입력"
            disabled={isSendingChat}
          />
          <button
            type="submit"
            className="cyber-stream-chat-send-btn"
            disabled={isSendingChat || !chatInput.trim()}
            title="메시지 전송"
            aria-label="메시지 전송"
          >
            <span className="sr-only">메시지 전송</span>
          </button>
        </form>
      </aside>
    </div>
  );
}
