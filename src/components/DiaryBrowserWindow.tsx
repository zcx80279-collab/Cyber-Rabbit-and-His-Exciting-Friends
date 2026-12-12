import React, { useCallback, useEffect, useRef, useState } from 'react';
import { ArrowLeft, ArrowRight, Copy, ExternalLink, Home, Plug, Plus, RefreshCw, Star, X } from 'lucide-react';
import { createDefaultFolderWindowState, useWindowManager } from '../context/WindowManagerContext';
import { useDraggableWindow } from '../hooks/useDraggableWindow';
import { useResizableWindow } from '../hooks/useResizableWindow';
import { CyberFrameOrnaments, CyberWindowControls } from './CyberWindowFrame';
import { OSIcon } from './OSIconV4';
import { BOOKMARKS_KEY, addBookmark, parseBookmarks, removeBookmark, type DiaryBookmark } from '../utils/diaryBookmarks';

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
button.db-pill { cursor: pointer; font-family: inherit; }
button.db-pill:hover { border-color: #f19bff; }
.db-bookmarks { display: flex; align-items: center; gap: 4px; padding: 4px 8px; flex-shrink: 0; overflow-x: auto;
  border-bottom: 1px solid rgba(203, 126, 250, 0.18); background: rgba(18, 8, 43, 0.55); }
.db-chip { max-width: 160px; height: 22px; padding: 0 9px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: 11px;
  color: #ead9ff; background: rgba(10, 5, 24, 0.6); border: 1px solid rgba(203, 126, 250, 0.3); border-radius: 999px; cursor: pointer; }
.db-chip:hover { border-color: #6ef0ff; }
.db-home { height: 100%; padding: 22px 28px; overflow-y: auto; }
.db-home h2 { margin: 0 0 4px; font-size: 16px; color: #fae8ff; }
.db-sub { margin: 0 0 16px; font-size: 12px; color: #b9a6d6; }
.db-home-grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(110px, 1fr)); gap: 12px; }
.db-open { display: flex; gap: 6px; margin-top: 20px; }
.db-open input { flex: 1; min-width: 0; height: 28px; padding: 0 10px; color: #fff; font-size: 12px; background: rgba(10, 5, 24, 0.8); border: 1px solid rgba(203, 126, 250, 0.35); border-radius: 6px; outline: none; }
.db-link { margin-top: 18px; padding: 0; font-size: 11px; color: #b9a6d6; background: none; border: none; text-decoration: underline; cursor: pointer; }
.db-tile { position: relative; padding: 18px 10px 14px; text-align: center; color: #f4eaf9; cursor: pointer;
  background: rgba(10, 5, 24, 0.6); border: 1px solid rgba(203, 126, 250, 0.35); border-radius: 10px; }
.db-tile:hover { border-color: #6ef0ff; }
.db-tile strong { display: block; margin-bottom: 4px; font-size: 13px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.db-tile small { display: block; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; color: #b9a6d6; font-size: 10px; }
.db-tile-x { position: absolute; top: 4px; right: 4px; padding: 2px; color: #b9a6d6; background: none; border: none; cursor: pointer; }
.db-tile-x:hover { color: #fca5a5; }
.db-add { display: flex; gap: 6px; margin-top: 16px; flex-wrap: wrap; }
.db-security { margin-top: 12px; padding-top: 10px; border-top: 1px solid rgba(203, 126, 250, 0.3); }
.db-switch { display: flex; align-items: center; gap: 8px; margin: 6px 0; cursor: pointer; }
.db-switch span { flex: 1; }
.db-switch b { min-width: 58px; text-align: right; font-weight: 600; color: #fca5a5; }
.db-switch input:checked + b { color: #bbf7d0; }
.db-site-add { display: flex; gap: 6px; margin: 8px 0; }
.db-site-add input { flex: 1; min-width: 0; height: 26px; padding: 0 8px; color: #fff; font-size: 12px; background: rgba(10, 5, 24, 0.8);
  border: 1px solid rgba(203, 126, 250, 0.35); border-radius: 6px; outline: none; }
.db-site-list { margin: 0; padding: 0; list-style: none; }
.db-site-list li { display: flex; align-items: center; justify-content: space-between; gap: 6px; padding: 3px 8px; margin-bottom: 4px;
  background: rgba(10, 5, 24, 0.6); border: 1px solid rgba(203, 126, 250, 0.25); border-radius: 6px; word-break: break-all; }
.db-site-list .db-tile-x { position: static; flex-shrink: 0; }
.db-site-empty { color: #b9a6d6; }
.db-add input { height: 26px; padding: 0 8px; color: #fff; font-size: 12px; background: rgba(10, 5, 24, 0.8);
  border: 1px solid rgba(203, 126, 250, 0.35); border-radius: 6px; outline: none; }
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
  const [home, setHome] = useState(true);
  // 기본은 로그인된 실제 크롬으로 연다. 내장 브라우저는 에이전트(MCP)용으로만 켠다.
  const [embedded, setEmbedded] = useState(false);
  const homeDecided = useRef(false);
  const pendingUrl = useRef<string | null>(null);
  const [bookmarks, setBookmarks] = useState<DiaryBookmark[]>(() => {
    try { return parseBookmarks(window.localStorage.getItem(BOOKMARKS_KEY)); } catch { return parseBookmarks(null); }
  });
  const [newTitle, setNewTitle] = useState('');
  const [newUrl, setNewUrl] = useState('');
  const [siteInput, setSiteInput] = useState('');

  const activeTab = browser.tabs.find((tab) => tab.active);
  const shouldShow = Boolean(bridge) && state.isOpen && !state.isMinimized && focused && !drawerOpen && !home && embedded;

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
    void bridge.getState().then((next) => {
      if (cancelled) return;
      setBrowser(next);
      // 이미 열린 탭이 있으면(에이전트가 쓰던 중 등) 시작 페이지 대신 그 탭을 보여 준다.
      if (!homeDecided.current) { homeDecided.current = true; if (next.tabs.length) setHome(false); }
    }).catch(() => {});
    void bridge.mcpInfo().then((info) => { if (!cancelled) setMcp(info); }).catch(() => {});
    // 자동 꺼짐 등 바깥에서 바뀐 연결 상태를 반영한다.
    const poll = window.setInterval(() => { void bridge.mcpInfo().then((info) => { if (!cancelled) setMcp(info); }).catch(() => {}); }, 5000);
    return () => { cancelled = true; off(); window.clearInterval(poll); };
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
    const firstUrl = pendingUrl.current || START_URL;
    pendingUrl.current = null;
    void bridge.open({ url: browser.tabs.length ? undefined : firstUrl, bounds }).catch((error) => setNotice(String(error?.message || error)));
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
    if (!embedded) { const text = address.trim(); if (text) openSite(/^[a-z]+:\/\//i.test(text) ? text : `https://${text}`); return; }
    if (!bridge || !address.trim()) return;
    run(bridge.goto(address.trim()));
    (document.activeElement as HTMLElement | null)?.blur?.();
  };
  const persist = (next: DiaryBookmark[]) => {
    setBookmarks(next);
    try { window.localStorage.setItem(BOOKMARKS_KEY, JSON.stringify(next)); } catch { /* 저장 실패는 무시 */ }
  };
  const openSite = (url: string) => {
    if (!embedded) {
      if (bridge) run(bridge.openInChrome(url)); else window.open(url, '_blank', 'noopener');
      return;
    }
    if (!bridge) return;
    setHome(false);
    if (browser.tabs.length) run(bridge.goto(url)); else pendingUrl.current = url;
  };
  const pinCurrent = () => {
    if (!activeTab?.url) return;
    const next = addBookmark(bookmarks, activeTab.title, activeTab.url);
    if (next === bookmarks) { setNotice('이미 고정했거나 추가할 수 없는 주소예요.'); return; }
    persist(next);
    setNotice('고정했어요.');
  };
  const submitNewBookmark = (event: React.FormEvent) => {
    event.preventDefault();
    const next = addBookmark(bookmarks, newTitle, newUrl);
    if (next === bookmarks) { setNotice('주소를 확인해 주세요(http/https만 가능, 이미 있으면 추가되지 않아요).'); return; }
    persist(next);
    setNewTitle(''); setNewUrl(''); setNotice('');
  };
  const toggleMcp = () => bridge && run(bridge.setMcpEnabled(!mcp?.enabled).then(setMcp));
  const updatePolicy = (patch: CyberRabbitBrowserPolicyPatch) => bridge && run(bridge.setMcpPolicy(patch).then(setMcp));
  const submitSite = (event: React.FormEvent) => {
    event.preventDefault();
    if (!bridge || !siteInput.trim()) return;
    run(bridge.setMcpPolicy({ addSite: siteInput.trim() }).then((info) => { setMcp(info); setSiteInput(''); }));
  };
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
          {bridge && embedded && (
            <button type="button" className="db-pill" onClick={toggleMcp} onPointerDown={(e) => e.stopPropagation()}
              title={mcp?.running ? `눌러서 끄기 (${mcp.idleMinutes || 0}분 안 쓰면 자동으로 꺼져요)` : '눌러서 에이전트 연결 켜기'}>
              <span className={`db-dot ${mcp?.running ? 'is-on' : ''}`} />
              <span>{mcp?.running ? '에이전트 연결 켜짐' : '에이전트 연결 꺼짐'}</span>
            </button>
          )}
        </div>
        <div onPointerDown={(e) => e.stopPropagation()}>
          <CyberWindowControls windowId={WINDOW_ID} windowLabel="다이어리" onClose={() => closeWindow(WINDOW_ID)} />
        </div>
      </header>

      {bridge && embedded && (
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
            <button type="button" className="db-btn" title="새 탭" onClick={() => { setHome(false); run(bridge.newTab(START_URL)); }}><Plus size={13} /></button>
          </div>
          <form className="db-toolbar" onSubmit={submitAddress}>
            <button type="button" className={`db-btn ${home ? 'is-on' : ''}`} title="시작 페이지" onClick={() => setHome(true)}><Home size={13} /></button>
            <button type="button" className="db-btn" title="뒤로" disabled={!activeTab?.canGoBack} onClick={() => run(bridge.navigate('back'))}><ArrowLeft size={13} /></button>
            <button type="button" className="db-btn" title="앞으로" disabled={!activeTab?.canGoForward} onClick={() => run(bridge.navigate('forward'))}><ArrowRight size={13} /></button>
            <button type="button" className="db-btn" title="새로고침" onClick={() => run(bridge.navigate('reload'))}><RefreshCw size={13} /></button>
            <input className="db-address" value={address} spellCheck={false} aria-label="주소"
              placeholder="주소 또는 검색어를 입력하세요"
              onFocus={(e) => { setAddressFocused(true); e.currentTarget.select(); }}
              onBlur={() => setAddressFocused(false)}
              onChange={(e) => setAddress(e.target.value)} />
            <button type="button" className="db-btn" title="이 페이지를 시작 페이지에 고정" disabled={!activeTab?.url || home} onClick={pinCurrent}><Star size={13} /></button>
            <button type="button" className={`db-btn ${mcp?.running ? 'is-on' : ''}`} title="에이전트(MCP) 연결 설정"
              onClick={() => setDrawerOpen((open) => !open)}><Plug size={13} /> 에이전트</button>
          </form>
          {bookmarks.length > 0 && (
            <div className="db-bookmarks" aria-label="고정한 사이트">
              {bookmarks.map((item) => (
                <button key={item.id} type="button" className="db-chip" title={item.url} onClick={() => openSite(item.url)}>{item.title}</button>
              ))}
            </div>
          )}
        </>
      )}

      <div className="db-body">
        <div className="db-stage" ref={stageRef}>
          {(!embedded || (bridge && home)) && (
            <div className="db-home">
              <h2>{embedded ? '시작 페이지' : '바로가기'}</h2>
              {!embedded && <p className="db-sub">누르면 로그인된 내 크롬에서 열려요.</p>}
              <div className="db-home-grid">
                {bookmarks.map((item) => (
                  <div key={item.id} className="db-tile" role="button" tabIndex={0} title={item.url}
                    onClick={() => openSite(item.url)} onKeyDown={(e) => { if (e.key === 'Enter') openSite(item.url); }}>
                    <strong>{item.title}</strong><small>{item.url.replace(/^https?:\/\//, '')}</small>
                    <button type="button" className="db-tile-x" title="고정 해제" onClick={(e) => { e.stopPropagation(); persist(removeBookmark(bookmarks, item.id)); }}><X size={12} /></button>
                  </div>
                ))}
              </div>
              {!embedded && (
                <form className="db-open" onSubmit={submitAddress}>
                  <input value={address} placeholder="주소를 입력하면 크롬에서 열어요" aria-label="크롬에서 열 주소" onChange={(e) => setAddress(e.target.value)} />
                  <button type="submit" className="db-btn"><ExternalLink size={12} /> 크롬에서 열기</button>
                </form>
              )}
              <form className="db-add" onSubmit={submitNewBookmark}>
                <input value={newTitle} placeholder="이름" aria-label="이름" onChange={(e) => setNewTitle(e.target.value)} />
                <input value={newUrl} placeholder="주소 (예: github.com)" aria-label="주소" style={{ minWidth: 220 }} onChange={(e) => setNewUrl(e.target.value)} />
                <button type="submit" className="db-btn"><Plus size={12} /> 고정 추가</button>
              </form>
              {bridge && (
                <button type="button" className="db-link" onClick={() => { setEmbedded(!embedded); setHome(true); }}>
                  {embedded ? '← 크롬 바로가기로 돌아가기' : '에이전트용 내장 브라우저 사용'}
                </button>
              )}
            </div>
          )}
          {!bridge && embedded && (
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
                <p style={{ marginTop: 10 }}>GPT 등 다른 AI도 같은 주소와 토큰으로 연결할 수 있어요(내 PC의 MCP 연결을 지원하는 앱만 가능).</p>
                {mcp.policy && (
                  <div className="db-security">
                    <h3>보안 설정</h3>
                    <p>끄면 에이전트가 그 행동을 할 수 없어요. 버튼 이름으로 판단하므로 완벽하지는 않아요.</p>
                    {([
                      ['allowDelete', '글·파일 삭제'],
                      ['allowSend', '보내기·제출'],
                      ['allowAccount', '로그아웃·계정 변경'],
                      ['allowUpload', '파일 올리기'],
                      ['allowPassword', '비밀번호 칸 입력'],
                    ] as const).map(([key, label]) => (
                      <label key={key} className="db-switch">
                        <span>{label}</span>
                        <input type="checkbox" checked={mcp.policy[key]} onChange={(e) => updatePolicy({ [key]: e.target.checked })} />
                        <b>{mcp.policy[key] ? '허용' : '차단'}</b>
                      </label>
                    ))}
                    <label className="db-switch">
                      <span>허용한 사이트만 이동</span>
                      <input type="checkbox" checked={mcp.policy.restrictSites} onChange={(e) => updatePolicy({ restrictSites: e.target.checked })} />
                      <b>{mcp.policy.restrictSites ? '제한 켜짐' : '제한 꺼짐'}</b>
                    </label>
                    <p>{mcp.policy.restrictSites ? '아래 목록에 있는 사이트(하위 주소 포함)만 열 수 있어요. 검색을 쓰려면 검색 사이트도 넣어 주세요.' : '꺼져 있으면 검색을 포함해 어디든 이동할 수 있어요.'}</p>
                    <form className="db-site-add" onSubmit={submitSite}>
                      <input value={siteInput} placeholder="예: notion.so" aria-label="허용할 사이트" onChange={(e) => setSiteInput(e.target.value)} />
                      <button type="submit" className="db-btn"><Plus size={12} /> 추가</button>
                    </form>
                    <ul className="db-site-list" aria-label="허용한 사이트 목록">
                      {mcp.policy.allowedSites.length === 0 && <li className="db-site-empty">아직 없어요.</li>}
                      {mcp.policy.allowedSites.map((site) => (
                        <li key={site}>
                          <span>{site}</span>
                          <button type="button" className="db-tile-x" title="목록에서 빼기" aria-label={`${site} 빼기`} onClick={() => updatePolicy({ removeSite: site })}><X size={12} /></button>
                        </li>
                      ))}
                    </ul>
                  </div>
                )}
              </>
            )}
          </aside>
        )}
      </div>
      {notice && <div className="db-error" style={{ padding: '4px 10px', fontSize: 12 }}>{notice}</div>}
    </section>
  );
};
