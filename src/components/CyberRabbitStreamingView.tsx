import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  ArrowLeft,
  Globe,
  Monitor,
  Play,
  RefreshCw,
  RotateCcw,
  Square,
  X,
} from 'lucide-react';

export interface DesktopWindowSource {
  id: string;
  name: string;
  thumbnailDataUrl: string;
  appIconDataUrl: string;
}

type MirrorFps = 15 | 30;
type MirrorStatus = 'idle' | 'starting' | 'active' | 'paused' | 'ended' | 'error';
type StreamMode = 'mirror' | 'web';

interface CyberRabbitStreamingViewProps {
  titleBarProps: React.HTMLAttributes<HTMLDivElement>;
  isFocused: boolean;
  onBack: () => void;
}

export function CyberRabbitStreamingView({
  titleBarProps,
  isFocused,
  onBack,
}: CyberRabbitStreamingViewProps) {
  const videoAreaRef = useRef<HTMLDivElement | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const activeSourceIdRef = useRef<string | null>(null);

  const [streamMode, setStreamMode] = useState<StreamMode>('mirror');
  const [webUrlInput, setWebUrlInput] = useState('https://www.youtube.com');
  const [isWebActive, setIsWebActive] = useState(false);
  const [webError, setWebError] = useState('');
  const [fps, setFps] = useState<MirrorFps>(30);
  const [mirrorStatus, setMirrorStatus] = useState<MirrorStatus>('idle');
  const [statusMessage, setStatusMessage] = useState<string>('');
  const [selectedSource, setSelectedSource] = useState<DesktopWindowSource | null>(null);
  const [isPickerOpen, setIsPickerOpen] = useState(false);
  const [isLoadingWindows, setIsLoadingWindows] = useState(false);
  const [windowSources, setWindowSources] = useState<DesktopWindowSource[]>([]);

  const releaseStream = useCallback(() => {
    const stream = streamRef.current;
    if (stream) {
      for (const track of stream.getTracks()) {
        track.onended = null;
        track.onmute = null;
        track.onunmute = null;
        try {
          track.stop();
        } catch {
          // ignore track stop errors
        }
      }
      streamRef.current = null;
    }
    if (videoRef.current) {
      videoRef.current.pause();
      videoRef.current.srcObject = null;
    }
    activeSourceIdRef.current = null;
  }, []);

  const closeWebView = useCallback(() => {
    setIsWebActive(false);
    setWebError('');
    const webView = window.cyberRabbitDesktop?.streamDeck?.webView;
    if (webView) {
      void webView.close().catch(() => {});
    }
  }, []);

  useEffect(() => {
    return () => {
      releaseStream();
      closeWebView();
    };
  }, [closeWebView, releaseStream]);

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

  useEffect(() => {
    if (streamMode !== 'web' || !isWebActive) return;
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
  }, [getVideoAreaBounds, isWebActive, streamMode]);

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

  const handleSwitchMode = useCallback(
    (nextMode: StreamMode) => {
      if (nextMode === streamMode) return;
      if (nextMode === 'web') {
        releaseStream();
        setMirrorStatus('idle');
        setIsPickerOpen(false);
        setStreamMode('web');
        void openWebUrl(webUrlInput);
      } else {
        closeWebView();
        setStreamMode('mirror');
      }
    },
    [closeWebView, openWebUrl, releaseStream, streamMode, webUrlInput]
  );

  const loadWindowSources = useCallback(async () => {
    const listWindows = window.cyberRabbitDesktop?.streamDeck?.listWindows;
    if (!listWindows) {
      setWindowSources([]);
      setStatusMessage('Windows Electron 데스크톱 앱에서만 창 미러링을 지원합니다.');
      return;
    }
    setIsLoadingWindows(true);
    try {
      const list = await listWindows();
      setWindowSources(Array.isArray(list) ? list : []);
    } catch (error) {
      setStatusMessage(
        error instanceof Error ? error.message : '창 목록을 불러오지 못했습니다.'
      );
    } finally {
      setIsLoadingWindows(false);
    }
  }, []);

  const startMirroring = useCallback(
    async (source: DesktopWindowSource, targetFps: MirrorFps) => {
      releaseStream();
      setSelectedSource(source);
      setMirrorStatus('starting');
      setStatusMessage('');

      try {
        const constraints = {
          audio: false,
          video: {
            mandatory: {
              chromeMediaSource: 'desktop',
              chromeMediaSourceId: source.id,
              maxFrameRate: targetFps,
            },
          },
        } as unknown as MediaStreamConstraints;

        const stream = await navigator.mediaDevices.getUserMedia(constraints);
        const videoTrack = stream.getVideoTracks()[0];
        if (!videoTrack) {
          for (const track of stream.getTracks()) track.stop();
          throw new Error('비디오 트랙을 가져오지 못했습니다.');
        }

        streamRef.current = stream;
        activeSourceIdRef.current = source.id;

        videoTrack.onended = () => {
          if (streamRef.current !== stream) return;
          releaseStream();
          setMirrorStatus('ended');
          setStatusMessage('대상 창이 종료되어 미러링이 중단되었습니다.');
        };

        videoTrack.onmute = () => {
          if (streamRef.current !== stream) return;
          setMirrorStatus('paused');
          setStatusMessage('대상 창이 최소화되었거나 화면 갱신이 일시 중지되었습니다.');
        };

        videoTrack.onunmute = () => {
          if (streamRef.current !== stream) return;
          setMirrorStatus('active');
          setStatusMessage('');
        };

        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          await videoRef.current.play().catch(() => {});
        }

        setMirrorStatus(videoTrack.muted ? 'paused' : 'active');
        setIsPickerOpen(false);
      } catch (error) {
        releaseStream();
        setMirrorStatus('error');
        setStatusMessage(
          error instanceof Error
            ? `미러링 시작 실패: ${error.message}`
            : '선택한 창을 미러링하지 못했습니다.'
        );
      }
    },
    [releaseStream]
  );

  const handleStopMirroring = useCallback(() => {
    releaseStream();
    setMirrorStatus('idle');
    setStatusMessage('');
  }, [releaseStream]);

  const handleOpenPicker = useCallback(() => {
    setIsPickerOpen(true);
    void loadWindowSources();
  }, [loadWindowSources]);

  const handleToggleMirroring = useCallback(() => {
    if (mirrorStatus === 'active' || mirrorStatus === 'paused' || mirrorStatus === 'starting') {
      handleStopMirroring();
      return;
    }
    if (selectedSource) {
      void startMirroring(selectedSource, fps);
    } else {
      handleOpenPicker();
    }
  }, [fps, handleOpenPicker, handleStopMirroring, mirrorStatus, selectedSource, startMirroring]);

  const handleChangeFps = useCallback(
    async (nextFps: MirrorFps) => {
      if (nextFps === fps) return;
      setFps(nextFps);

      const stream = streamRef.current;
      const videoTrack = stream?.getVideoTracks()[0];
      if (!stream || !videoTrack || !selectedSource) return;

      try {
        await videoTrack.applyConstraints({
          frameRate: { ideal: nextFps, max: nextFps },
        });
      } catch {
        // Fallback: restart capture with the new FPS constraint
        await startMirroring(selectedSource, nextFps);
      }
    },
    [fps, selectedSource, startMirroring]
  );

  const handleBack = useCallback(() => {
    releaseStream();
    closeWebView();
    onBack();
  }, [closeWebView, onBack, releaseStream]);

  const isMirroringRunning =
    mirrorStatus === 'active' || mirrorStatus === 'paused' || mirrorStatus === 'starting';

  return (
    <div
      className="cyber-stream-shell"
      data-focused={isFocused}
      aria-label="CYBER RABBIT OS 스트리밍 페이지"
    >
      {/* Subtle top drag handle so the window remains draggable */}
      <div {...titleBarProps} className="cyber-stream-drag-strip" />

      <div className="cyber-stream-layout">
        {/* Left 80% Area: Video Mirroring + Right Icon Strip (5~10%) + Bottom Control Strip (5~10%) */}
        <div className="cyber-stream-left">
          <div className="cyber-stream-left-main">
            {/* Video Mirroring / Web Viewer Viewport */}
            <div ref={videoAreaRef} className="cyber-stream-video-area">
              <video
                ref={videoRef}
                autoPlay
                muted
                playsInline
                className={`cyber-stream-video ${
                  streamMode === 'mirror' && isMirroringRunning ? 'is-visible' : ''
                }`}
              />

              {streamMode === 'web' && webError && (
                <div className="cyber-stream-overlay-msg cyber-stream-overlay-msg--error" role="alert">
                  <p>{webError}</p>
                </div>
              )}

              {mirrorStatus === 'paused' && (
                <div className="cyber-stream-overlay-msg" role="status">
                  <p>대상 창이 최소화되었거나 일시 중지되었습니다.</p>
                  <span>원본 창을 복원하면 미러링이 자동으로 재개됩니다.</span>
                </div>
              )}

              {mirrorStatus === 'ended' && (
                <div className="cyber-stream-overlay-msg" role="status">
                  <p>대상 창이 종료되어 미러링이 중단되었습니다.</p>
                  <span>하단의 창 선택 버튼으로 다른 창을 선택할 수 있습니다.</span>
                </div>
              )}

              {mirrorStatus === 'error' && statusMessage && (
                <div className="cyber-stream-overlay-msg cyber-stream-overlay-msg--error" role="alert">
                  <p>{statusMessage}</p>
                </div>
              )}

              {/* Window Picker Popover (contained strictly inside video area) */}
              {isPickerOpen && (
                <div
                  className="cyber-stream-picker"
                  role="dialog"
                  aria-label="미러링할 프로그램 창 선택"
                >
                  <div className="cyber-stream-picker-header">
                    <span className="cyber-stream-picker-title">열려 있는 프로그램 창 선택</span>
                    <div className="cyber-stream-picker-actions">
                      <button
                        type="button"
                        onClick={() => void loadWindowSources()}
                        disabled={isLoadingWindows}
                        className="cyber-stream-picker-icon-btn"
                        title="창 목록 새로고침"
                        aria-label="창 목록 새로고침"
                      >
                        <RefreshCw className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => setIsPickerOpen(false)}
                        className="cyber-stream-picker-icon-btn"
                        title="닫기"
                        aria-label="창 선택 닫기"
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>

                  <div className="cyber-stream-picker-body">
                    {isLoadingWindows ? (
                      <div className="cyber-stream-picker-empty">창 목록을 불러오는 중...</div>
                    ) : windowSources.length === 0 ? (
                      <div className="cyber-stream-picker-empty">
                        {statusMessage || '선택 가능한 프로그램 창이 없습니다.'}
                      </div>
                    ) : (
                      <div className="cyber-stream-picker-grid">
                        {windowSources.map((source) => {
                          const isCurrent = selectedSource?.id === source.id && isMirroringRunning;
                          return (
                            <button
                              key={source.id}
                              type="button"
                              onClick={() => void startMirroring(source, fps)}
                              className={`cyber-stream-picker-item ${isCurrent ? 'is-selected' : ''}`}
                              title={source.name}
                            >
                              <div className="cyber-stream-picker-thumb">
                                {source.thumbnailDataUrl ? (
                                  <img
                                    src={source.thumbnailDataUrl}
                                    alt=""
                                    draggable={false}
                                  />
                                ) : (
                                  <Monitor className="w-5 h-5 opacity-60" />
                                )}
                              </div>
                              <div className="cyber-stream-picker-meta">
                                {source.appIconDataUrl && (
                                  <img
                                    src={source.appIconDataUrl}
                                    alt=""
                                    draggable={false}
                                    className="cyber-stream-picker-app-icon"
                                  />
                                )}
                                <span className="cyber-stream-picker-name">{source.name}</span>
                              </div>
                            </button>
                          );
                        })}
                      </div>
                    )}
                  </div>
                </div>
              )}
            </div>

            {/* Right Feature Icon Strip (5~10% of left area): Back button at top, rest reserved */}
            <div className="cyber-stream-right-strip" aria-label="기능 아이콘 영역">
              <button
                type="button"
                onClick={handleBack}
                className="cyber-stream-back-btn"
                title="이전 매크로 페이지로 돌아가기"
                aria-label="뒤로 가기"
              >
                <ArrowLeft className="w-4 h-4" />
              </button>
            </div>
          </div>

          {/* Bottom Control Strip (5~10% of left area) */}
          <div className="cyber-stream-bottom-strip" aria-label="영상 제어 영역">
            <div className="cyber-stream-fps-group" role="group" aria-label="재생 모드 선택">
              <button
                type="button"
                onClick={() => handleSwitchMode('mirror')}
                className={`cyber-stream-fps-btn ${streamMode === 'mirror' ? 'is-active' : ''}`}
                aria-pressed={streamMode === 'mirror'}
              >
                창 미러링
              </button>
              <button
                type="button"
                onClick={() => handleSwitchMode('web')}
                className={`cyber-stream-fps-btn ${streamMode === 'web' ? 'is-active' : ''}`}
                aria-pressed={streamMode === 'web'}
              >
                웹 뷰어
              </button>
            </div>

            {streamMode === 'mirror' ? (
              <>
                <button
                  type="button"
                  onClick={handleOpenPicker}
                  className="cyber-stream-ctrl-btn"
                  title="미러링할 프로그램 창 선택 또는 변경"
                >
                  <Monitor className="w-3.5 h-3.5" />
                  <span>{selectedSource ? '창 변경' : '창 선택'}</span>
                </button>

                <button
                  type="button"
                  onClick={handleToggleMirroring}
                  className={`cyber-stream-ctrl-btn ${
                    isMirroringRunning ? 'cyber-stream-ctrl-btn--stop' : 'cyber-stream-ctrl-btn--start'
                  }`}
                  title={isMirroringRunning ? '미러링 종료' : '미러링 시작'}
                >
                  {isMirroringRunning ? (
                    <>
                      <Square className="w-3 h-3" />
                      <span>종료</span>
                    </>
                  ) : (
                    <>
                      <Play className="w-3 h-3" />
                      <span>시작</span>
                    </>
                  )}
                </button>

                <div className="cyber-stream-fps-group" role="group" aria-label="프레임 속도 선택">
                  <button
                    type="button"
                    onClick={() => void handleChangeFps(15)}
                    className={`cyber-stream-fps-btn ${fps === 15 ? 'is-active' : ''}`}
                    aria-pressed={fps === 15}
                  >
                    15FPS
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleChangeFps(30)}
                    className={`cyber-stream-fps-btn ${fps === 30 ? 'is-active' : ''}`}
                    aria-pressed={fps === 30}
                  >
                    30FPS
                  </button>
                </div>

                {selectedSource && (
                  <span className="cyber-stream-target-label" title={selectedSource.name}>
                    {selectedSource.name}
                  </span>
                )}
              </>
            ) : (
              <>
                <button
                  type="button"
                  onClick={() => void window.cyberRabbitDesktop?.streamDeck?.webView?.navigate('back')}
                  className="cyber-stream-ctrl-btn"
                  title="뒤로"
                  aria-label="웹 뷰어 뒤로"
                >
                  <RotateCcw className="w-3 h-3" />
                </button>
                <button
                  type="button"
                  onClick={() => void window.cyberRabbitDesktop?.streamDeck?.webView?.navigate('reload')}
                  className="cyber-stream-ctrl-btn"
                  title="새로고침"
                  aria-label="웹 뷰어 새로고침"
                >
                  <RefreshCw className="w-3 h-3" />
                </button>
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
                    aria-label="웹 뷰어 URL"
                  />
                  <button type="submit" className="cyber-stream-ctrl-btn cyber-stream-ctrl-btn--start">
                    <Globe className="w-3 h-3" />
                    <span>이동</span>
                  </button>
                </form>
              </>
            )}
          </div>
        </div>

        {/* Right 20% Area: Reserved for future character & chat (empty, background visible) */}
        <div className="cyber-stream-right" aria-hidden="true" />
      </div>
    </div>
  );
}
