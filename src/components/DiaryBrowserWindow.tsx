import React, { useCallback, useEffect, useRef, useState } from 'react';
import { ArrowLeft, ArrowRight, Copy, ExternalLink, Plug, Plus, RefreshCw, X } from 'lucide-react';
import { createDefaultFolderWindowState, useWindowManager } from '../context/WindowManagerContext';
import { useDraggableWindow } from '../hooks/useDraggableWindow';
import { useResizableWindow } from '../hooks/useResizableWindow';
import { CyberFrameOrnaments, CyberWindowControls } from './CyberWindowFrame';
import { OSIcon } from './OSIconV4';

const WINDOW_ID = 'notion_planner';
const START_URL = 'https://www.notion.so/';

const STYLES = `
.diary-browser-window {
  position: fixed; pointer-events: auto; display: flex; flex-direction: column;
  min-width: min(760px, calc(100vw - 12px)); min-height: min(460px, calc(100dvh - 64px));
  max-width: calc(100vw - 12px); max-height: calc(100dvh - 64px);
  border: 1px solid #cb7efa; border-radius: 10px;
  background: radial-gradient(circle at 88% 12%, rgba(217, 70, 239, 0.14), transparent 36%),
              radial-gradient(circle at 12% 90%, rgba(0, 243, 255, 0.11), transparent 40%), #12082b;
  color: #f8e9ff; box-shadow: 0 0 24px rgba(156, 75, 246, 0.35); overflow: hidden;
  font-family: 'Noto Sans KR', system-ui, sans-serif;
  --frame-accent: #f19bff; --frame-secondary: #6ef0ff;
}
.db-titlebar { display: flex; align-items: center; justify-content: space-between; gap: 8px; padding: 6px 10px;
  border-bottom: 1px solid rgba(203, 126, 250, 0.28); background: rgba(18, 8, 43, 0.92); flex-shrink: 0; cursor: grab; user-select: none; }
.db-titlebar:active { cursor: grabbing; }
.db-title-left { display: flex; align-items: center; gap: 8px; min-width: 0; }
.db-title-left > .os-icon-glyph { width: 26px; height: 26px; }
.db-title-text { font-size: 13px; font-weight: 700; letter-spacing: 0.04em; color: #fae8ff; white-space: nowrap; }
.db-pill { display: inline-flex; align-items: center; gap: 5px; padding: 2px 8px; border-radius: 999px; font-size: 11px;
  border: 1px solid rgba(203, 126, 250, 0.3); background: rgba(10, 5, 24, 0.6); color: #d8c8f0; }
.db-dot { width: 7px; height: 7px; border-radius: 50%; background: #94a3b8; }
.db-dot.is-on { background: #4ade80; box-shadow: 0 0 6px #4ade80; }
.db-tabs { display: flex; align-items: center; gap: 4px; padding: 5px 8px 0; flex-shrink: 0; overflow-x: auto; }
.db-tab { display: inline-flex; align-items: center; gap: 6px; max-width: 190px; padding: 4px 8px; font-size: 12px;
  color: #d8c8f0; background: rgba(10, 5, 24, 0.55); border: 1px solid rgba(203, 126, 250, 0.25); border-bottom: none;
  border-radius: 6px 6px 0 0; cursor: pointer; }
.db-tab.is-active { color: #fff; background: rgba(120, 60, 200, 0.45); border-color: #cb7efa; }
.db-tab-label { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.db-toolbar { display: flex; align-items: center; gap: 6px; padding: 6px 8px; flex-shrink: 0;
  border-bottom: 1px solid rgba(203, 126, 250, 0.22); background: rgba(18, 8, 43, 0.7); }
.db-btn { display: inline-flex; align-items: center; justify-content: center; gap: 4px; min-width: 26px; height: 26px; padding: 0 6px;
  color: #f4eaf9; background: rgba(10, 5, 24, 0.6); border: 1px solid rgba(203, 126, 250, 0.35); border-radius: 6px; cursor: pointer; font-size: 12px; }
.db-btn:hover:not(:disabled) { border-color: #f19bff; }
.db-btn:disabled { opacity: 0.4; cursor: default; }
.db-btn.is-on { border-color: #4ade80; color: #bbf7d0; }
.db-address { flex: 1; min-width: 0; height: 26px; padding: 0 10px; color: #fff; font-size: 12px;
  background: rgba(10, 5, 24, 0.8); border: 1px solid rgba(203, 126, 250, 0.35); border-radius: 6px; outline: none; }
.db-address:focus { border-color: #6ef0ff; }
.db-body { position: relative; display: flex; flex: 1; min-height: 0; }
.db-stage { flex: 1; min-width: 0; min-height: 0; background: #12082b; }
.db-placeholder { display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 10px; height: 100%;
  padding: 24px; text-align: center; color: #d8c8f0; font-size: 13px; }
.db-drawer { width: 330px; flex-shrink: 0; padding: 12px; overflow-y: auto; font-size: 12px; line-height: 1.5;
  border-left: 1px solid rgba(203, 126, 250, 0.3); background: rgba(14, 6, 34, 0.96); }
.db-drawer h3 { margin: 0 0 8px; font-size: 13px; color: #fae8ff; }
.db-drawer code, .db-drawer pre { display: block; margin: 4px 0 8px; padding: 6px 8px; overflow-x: auto; white-space: pre-wrap;
  word-break: break-all; font-size: 11px; color: #d6f9ff; background: rgba(0, 0, 0, 0.45); border-radius: 6px; }
.db-error { color: #fca5a5; }
`;

type Bridge = NonNullable<Window['cyberRabbitDesktop']>['browser'];

export const DiaryBrowserWindow: React.FC = () => {
  const { windows, closeWindow, bringToFront, getZIndex, isWindowFocused } = useWindowManager();
  const ref = useRef<HTMLElement>(null);
  const stageRef = useRef<HTMLDivElement>(null);
  const state = windows[WINDOW_ID] || createDefaultFolderWindowState(WINDOW_ID, '다이어리');
  const drag = useDraggableWindow(WINDOW_ID, ref);
  useResizableWindow(WINDOW_ID, ref, { width: 760, height: 460 });
  const focused = isWindowFocused(WINDOW_ID);

  const bridge: Bridge | undefined = window.cyberRabbitDesktop?.browser;
  const [browser, setBrowser] = useState<CyberRabbitBrowserState>({ activeId: null, visible: false, tabs: [] });
  const [address, setAddress] = useState('');
  const [addressFocused, setAddressFocused] = useState(false);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [mcp, setMcp] = useState<CyberRabbitBrowserMcpInfo | null>(null);
  const [notice, setNotice] = useState('');

  const activeTab = browser.tabs.find((tab) => tab.active);
  const shouldShow = Boolean(bridge) && state.isOpen && !state.isMinimized && focused && !drawerOpen;

  const stageBounds = useCallback(() => {
    const el = stageRef.current;
    if (!el) return null;
    const rect = el.getBoundingClientRect();
    if (rect.width < 10 || rect.height < 10) return null;
    return { x: Math.round(rect.left), y: Math.round(rect.top), width: Math.round(rect.width), height: Math.round(rect.height) };
  }, []);

  // 메인 프로세스의 탭 상태 구독
  useEffect(() => {
    if (!bridge) return;
    let cancelled = false;
    const off = bridge.onState((next) => { if (!cancelled) setBrowser(next); });
    void bridge.getState().then((next) => { if (!cancelled) setBrowser(next); }).catch(() => {});
    void bridge.mcpInfo().then((info) => { if (!cancelled) setMcp(info); }).catch(() => {});
    return () => { cancelled = true; off(); };
  }, [bridge]);

  useEffect(() => {
    if (!addressFocused) setAddress(activeTab?.url || '');
  }, [activeTab?.url, addressFocused]);

  // 보이기/숨기기 (네이티브 뷰는 DOM 위에 덮이므로 다른 창이 앞에 오면 숨긴다)
  useEffect(() => {
    if (!bridge) return;
    if (!shouldShow) { void bridge.setVisible(false).catch(() => {}); return; }
    const bounds = stageBounds();
    if (!bounds) return;
    void bridge.open({ url: browser.tabs.length ? undefined : START_URL, bounds }).catch((error) => setNotice(String(error?.message || error)));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [bridge, shouldShow]);

  useEffect(() => {
    if (!bridge || !shouldShow) return;
    const el = stageRef.current;
    if (!el) return;
    const sync = () => { const bounds = stageBounds(); if (bounds) void bridge.setBounds(bounds).catch(() => {}); };
    const observer = new ResizeObserver(sync);
    observer.observe(el);
    window.addEventListener('resize', sync);
    const raf = requestAnimationFrame(sync);
    return () => { cancelAnimationFrame(raf); observer.disconnect(); window.removeEventListener('resize', sync); };
  }, [bridge, shouldShow, stageBounds, state.position.x, state.position.y, state.size.width, state.size.height, state.isMaximized]);

  // 창이 닫혀도 탭은 남겨 둔다(에이전트가 계속 쓸 수 있게). 화면에서만 숨긴다.
  useEffect(() => () => { void bridge?.setVisible(false).catch(() => {}); }, [bridge]);

  if (!state.isOpen || state.isMinimized) return null;

  const run = (task: Promise<unknown> | undefined) => {
    setNotice('');
    task?.catch((error: unknown) => setNotice(String((error as Error)?.message || error)));
  };
  const submitAddress = (event: React.FormEvent) => {
    event.preventDefault();
    if (!bridge || !address.trim()) return;
    run(bridge.goto(address.trim()));
    (document.activeElement as HTMLElement | null)?.blur?.();
  };
  const toggleMcp = () => bridge && run(bridge.setMcpEnabled(!mcp?.enabled).then(setMcp));
  const copy = (value: string) => { void navigator.clipboard?.writeText(value).then(() => setNotice('복사했어요.')).catch(() => {}); };
  const configSnippet = mcp
    ? JSON.stringify({ mcpServers: { 'cyber-rabbit-browser': { serverUrl: mcp.url, headers: { Authorization: `Bearer ${mcp.token}` } } } }, null, 2)
    : '';

  const bottomClearance = 56;
  return (
    <section
      ref={ref}
      data-window-id={WINDOW_ID}
      role="dialog"
      aria-label="다이어리"
      onPointerDownCapture={() => bringToFront(WINDOW_ID)}
      className="diary-browser-window"
      style={{
        ...drag.windowStyle,
        left: state.isMaximized ? 6 : state.position.x,
        top: state.isMaximized ? 6 : state.position.y,
        width: state.isMaximized ? 'auto' : state.size.width,
        height: state.isMaximized ? 'auto' : state.size.height,
        right: state.isMaximized ? 6 : undefined,
        bottom: state.isMaximized ? bottomClearance : undefined,
        maxHeight: state.isMaximized ? 'none' : `calc(100dvh - ${bottomClearance + 10}px)`,
        zIndex: getZIndex(WINDOW_ID),
      }}
    >
      <style>{STYLES}</style>
      <CyberFrameOrnaments kind="archive" />

      <header {...drag.titleBarProps} className={`db-titlebar ${drag.titleBarProps.className || ''}`.trim()}>
        <div className="db-title-left">
          <OSIcon kind="diary" />
          <span className="db-title-text">다이어리</span>
          {bridge && (
            <span className="db-pill" title="에이전트(MCP) 연결 상태">
              <span className={`db-dot ${mcp?.running ? 'is-on' : ''}`} />
              <span>{mcp?.running ? '에이전트 연결 켜짐' : '에이전트 연결 꺼짐'}</span>
            </span>
          )}
        </div>
        <div onPointerDown={(e) => e.stopPropagation()}>
          <CyberWindowControls windowId={WINDOW_ID} windowLabel="다이어리" onClose={() => closeWindow(WINDOW_ID)} />
        </div>
      </header>

      {bridge && (
        <>
          <div className="db-tabs" role="tablist" aria-label="브라우저 탭">
            {browser.tabs.map((tab) => (
              <div key={tab.id} role="tab" aria-selected={tab.active} tabIndex={0}
                className={`db-tab ${tab.active ? 'is-active' : ''}`}
                onClick={() => run(bridge.selectTab(tab.id))}
                onKeyDown={(e) => { if (e.key === 'Enter') run(bridge.selectTab(tab.id)); }}>
                <span className="db-tab-label">{tab.loading ? '불러오는 중…' : tab.title || tab.url || '새 탭'}</span>
                <span role="button" tabIndex={0} title="탭 닫기"
                  onClick={(e) => { e.stopPropagation(); run(bridge.closeTab(tab.id)); }}
                  onKeyDown={(e) => { if (e.key === 'Enter') { e.stopPropagation(); run(bridge.closeTab(tab.id)); } }}>
                  <X size={11} />
                </span>
              </div>
            ))}
            <button type="button" className="db-btn" title="새 탭" onClick={() => run(bridge.newTab(START_URL))}><Plus size={13} /></button>
          </div>
          <form className="db-toolbar" onSubmit={submitAddress}>
            <button type="button" className="db-btn" title="뒤로" disabled={!activeTab?.canGoBack} onClick={() => run(bridge.navigate('back'))}><ArrowLeft size={13} /></button>
            <button type="button" className="db-btn" title="앞으로" disabled={!activeTab?.canGoForward} onClick={() => run(bridge.navigate('forward'))}><ArrowRight size={13} /></button>
            <button type="button" className="db-btn" title="새로고침" onClick={() => run(bridge.navigate('reload'))}><RefreshCw size={13} /></button>
            <input className="db-address" value={address} spellCheck={false} aria-label="주소"
              placeholder="주소 또는 검색어를 입력하세요"
              onFocus={(e) => { setAddressFocused(true); e.currentTarget.select(); }}
              onBlur={() => setAddressFocused(false)}
              onChange={(e) => setAddress(e.target.value)} />
            <button type="button" className={`db-btn ${mcp?.running ? 'is-on' : ''}`} title="에이전트(MCP) 연결 설정"
              onClick={() => setDrawerOpen((open) => !open)}><Plug size={13} /> 에이전트</button>
          </form>
        </>
      )}

      <div className="db-body">
        <div className="db-stage" ref={stageRef}>
          {!bridge && (
            <div className="db-placeholder">
              <strong>내장 브라우저</strong>
              <p>Windows 설치 앱(Electron)에서 실행하면 이 영역에 브라우저가 표시됩니다.</p>
              <a className="db-btn" href={START_URL} target="_blank" rel="noreferrer"><ExternalLink size={12} /> 새 창에서 노션 열기</a>
            </div>
          )}
        </div>
        {bridge && drawerOpen && (
          <aside className="db-drawer" aria-label="에이전트 연결">
            <h3>에이전트(MCP) 연결</h3>
            <p>켜면 이 PC 안에서만(127.0.0.1) 에이전트가 이 브라우저를 조작할 수 있어요. 아래 토큰이 있어야 접속됩니다.</p>
            <button type="button" className={`db-btn ${mcp?.enabled ? 'is-on' : ''}`} onClick={toggleMcp}>
              {mcp?.enabled ? '연결 끄기' : '연결 켜기'}
            </button>
            {mcp?.error && <p className="db-error">{mcp.error}</p>}
            {mcp && (
              <>
                <p>주소</p>
                <code>{mcp.url}</code>
                <p>에이전트 설정 파일(mcp_config.json)에 넣을 내용</p>
                <pre>{configSnippet}</pre>
                <button type="button" className="db-btn" onClick={() => copy(configSnippet)}><Copy size={12} /> 설정 복사</button>{' '}
                <button type="button" className="db-btn" onClick={() => bridge && run(bridge.rotateMcpToken().then(setMcp))}>토큰 새로 만들기</button>
              </>
            )}
          </aside>
        )}
      </div>
      {notice && <div className="db-error" style={{ padding: '4px 10px', fontSize: 12 }}>{notice}</div>}
    </section>
  );
};
