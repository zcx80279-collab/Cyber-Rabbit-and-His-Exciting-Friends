import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  ArrowLeft,
  Globe,
  Home,
  RotateCw,
  Send,
} from 'lucide-react';
import { defaultRuntimeBridge } from '../modules/controlCenter/runtime/runtimeBridge';
import type { AgentPersonalGuideline } from '../modules/controlCenter/types/controlCenter';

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

const DEFAULT_WEB_URL = 'https://www.youtube.com';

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
  const videoAreaRef = useRef<HTMLDivElement | null>(null);
  const chatScrollRef = useRef<HTMLDivElement | null>(null);
  const chatAbortRef = useRef<AbortController | null>(null);

  const [webUrlInput, setWebUrlInput] = useState(DEFAULT_WEB_URL);
  const [isWebActive, setIsWebActive] = useState(false);
  const [webError, setWebError] = useState('');

  const [chatMessages, setChatMessages] = useState<StreamChatMessage[]>([]);
  const [chatInput, setChatInput] = useState('');
  const [isSendingChat, setIsSendingChat] = useState(false);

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

  const handleWebBack = useCallback(() => {
    void window.cyberRabbitDesktop?.streamDeck?.webView?.navigate('back');
  }, []);

  const handleWebReload = useCallback(() => {
    void window.cyberRabbitDesktop?.streamDeck?.webView?.navigate('reload');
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

  return (
    <div
      className="cyber-stream-shell"
      data-focused={isFocused}
      aria-label="CYBER RABBIT OS 스트리밍 페이지"
    >
      {/* Subtle top drag handle so the window remains draggable */}
      <div {...titleBarProps} className="cyber-stream-drag-strip" />

      <div className="cyber-stream-layout">
        {/* Left 80% Area: Web Viewer + Right Icon Strip (5~10%) + Bottom Control Strip (5~10%) */}
        <div className="cyber-stream-left">
          <div className="cyber-stream-left-main">
            {/* Web Viewer Viewport */}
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

            {/* Right Feature Icon Strip (8% of left area, within 5~10% spec) */}
            <div className="cyber-stream-right-strip" aria-label="기능 아이콘 영역">
              <button
                type="button"
                onClick={handleBackToMacro}
                className="cyber-stream-back-btn"
                title="매크로 페이지로 복귀"
                aria-label="매크로 페이지 복귀"
              >
                <Home className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={handleWebBack}
                className="cyber-stream-icon-btn"
                title="웹페이지 뒤로 가기"
                aria-label="웹페이지 뒤로 가기"
              >
                <ArrowLeft className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={handleWebReload}
                className="cyber-stream-icon-btn"
                title="웹페이지 새로고침"
                aria-label="웹페이지 새로고침"
              >
                <RotateCw className="w-4 h-4" />
              </button>
            </div>
          </div>

          {/* Bottom Control Strip (9% of left area, within 5~10% spec) */}
          <div className="cyber-stream-bottom-strip" aria-label="웹 뷰어 제어 영역">
            <form
              className="cyber-stream-url-form"
              onSubmit={(e) => {
                e.preventDefault();
                void openWebUrl(webUrlInput);
              }}
            >
              <input
                type="text"
                value={webUrlInput}
                onChange={(e) => setWebUrlInput(e.target.value)}
                placeholder="https://www.youtube.com"
                className="cyber-stream-url-input"
                aria-label="웹사이트 URL 입력"
              />
              <button type="submit" className="cyber-stream-ctrl-btn cyber-stream-ctrl-btn--start">
                <Globe className="w-3 h-3" />
                <span>이동</span>
              </button>
            </form>

            {/* Reserved space for future bookmark icons */}
            <div className="cyber-stream-bookmarks-slot" aria-label="추후 즐겨찾기 공간" />
          </div>
        </div>

        {/* Right 20% Area: Rookie AI (Ollama) Chat */}
        <aside className="cyber-stream-right" aria-label="신입 AI 채팅 영역">
          <div className="cyber-stream-chat-panel">
            <div className="cyber-stream-chat-header">
              <span className="cyber-stream-chat-title">신입 AI</span>
              <span className="cyber-stream-chat-badge">Ollama</span>
            </div>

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
                    <div className={`cyber-stream-chat-bubble cyber-stream-chat-bubble--${msg.role}`}>
                      {msg.text}
                    </div>
                  </div>
                ))
              )}
              {isSendingChat && (
                <div className="cyber-stream-chat-row cyber-stream-chat-row--assistant">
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
                <Send className="w-3.5 h-3.5" />
              </button>
            </form>
          </div>
        </aside>
      </div>
    </div>
  );
}
