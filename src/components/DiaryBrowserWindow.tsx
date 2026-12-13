import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  Columns2,
  Copy,
  ExternalLink,
  LayoutGrid,
  Moon,
  Pause,
  Play,
  Plug,
  Plus,
  RefreshCw,
  Shield,
  Sparkles,
  Square,
  Star,
  X,
} from 'lucide-react';
import { createDefaultFolderWindowState, useWindowManager } from '../context/WindowManagerContext';
import { useDraggableWindow } from '../hooks/useDraggableWindow';
import { useResizableWindow } from '../hooks/useResizableWindow';
import { defaultRuntimeBridge } from '../modules/controlCenter/runtime/runtimeBridge';
import type { AIServiceId, ConnectorProbeResult } from '../modules/controlCenter/types/controlCenter';
import {
  buildDiaryAgentSystemInstruction,
  buildAgentFollowUpPrompt,
  MAX_AGENT_STEPS,
  MAX_FAILED_STEPS,
  buildMcpConfigForAgent,
  DIARY_AGENT_LIST,
  parseBrowserActions,
  type ParsedBrowserAction,
} from '../utils/diaryAgent';
import { createNotionEntry, listNotionTargets, lookNotion } from '../utils/diaryNotion';
import {
  addBookmark,
  BOOKMARKS_KEY,
  isBookmarked,
  parseBookmarks,
  removeBookmark,
  removeBookmarkByUrl,
  type DiaryBookmark,
} from '../utils/diaryBookmarks';
import {
  createSchedule,
  getDueSchedules,
  markScheduleRan,
  parseSchedules,
  SCHEDULES_KEY,
  type DiaryScheduleItem,
  type ScheduleKind,
  type ScheduleRepeat,
} from '../utils/diaryScheduler';
import { clipBoundsForDomOverlays } from '../utils/nativeViewOverlay';
import { CyberFrameOrnaments, CyberWindowControls } from './CyberWindowFrame';
import { DiaryAiSummonPanel, type DiaryChatMessage } from './DiaryAiSummonPanel';
import { OSIcon } from './OSIconV4';

const WINDOW_ID = 'notion_planner';
const START_URL = 'https://www.notion.so/';
const MCP_CHANGED_EVENT = 'cyber-browser-mcp-changed';

type LayoutMode = 'single' | 'split73' | 'quad';
type DrawerTab = 'security' | 'agents';

const STYLES = `
.diary-browser-window {
  position: fixed; pointer-events: auto; display: flex; flex-direction: column;
  min-width: min(820px, calc(100vw - 12px)); min-height: min(500px, calc(100dvh - 64px));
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
.db-title-left > .os-icon-glyph { width: 24px; height: 24px; }
.db-title-text { font-size: 13px; font-weight: 700; letter-spacing: 0.04em; color: #fae8ff; white-space: nowrap; }
.db-pill { display: inline-flex; align-items: center; gap: 5px; padding: 2px 8px; border-radius: 999px; font-size: 11px;
  border: 1px solid rgba(203, 126, 250, 0.3); background: rgba(10, 5, 24, 0.6); color: #d8c8f0; cursor: pointer; }
.db-pill:hover { border-color: #f19bff; }
.db-dot { width: 7px; height: 7px; border-radius: 50%; background: #94a3b8; flex-shrink: 0; }
.db-dot.is-on { background: #4ade80; box-shadow: 0 0 6px #4ade80; }
.db-tabs { display: flex; align-items: center; gap: 4px; padding: 5px 8px 0; flex-shrink: 0; overflow-x: auto; }
.db-tab { display: inline-flex; align-items: center; gap: 5px; max-width: 210px; padding: 4px 7px; font-size: 12px;
  color: #d8c8f0; background: rgba(10, 5, 24, 0.55); border: 1px solid rgba(203, 126, 250, 0.25); border-bottom: none;
  border-radius: 6px 6px 0 0; cursor: pointer; flex-shrink: 0; }
.db-tab.is-active { color: #fff; background: rgba(120, 60, 200, 0.48); border-color: #cb7efa; }
.db-tab.is-suspended { opacity: 0.72; border-style: dashed; color: #a5b4fc; }
.db-tab-label { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; max-width: 120px; }
.db-tab-badge { font-size: 10px; padding: 0 4px; border-radius: 4px; background: rgba(148, 163, 184, 0.22); color: #cbd5e1; }
.db-tab-icon { display: inline-flex; align-items: center; justify-content: center; width: 16px; height: 16px; border-radius: 4px; color: #d8c8f0; }
.db-tab-icon:hover { background: rgba(255, 255, 255, 0.14); color: #fff; }
.db-toolbar { display: flex; align-items: center; gap: 5px; padding: 5px 8px; flex-shrink: 0;
  border-bottom: 1px solid rgba(203, 126, 250, 0.22); background: rgba(18, 8, 43, 0.75); flex-wrap: nowrap; }
.db-btn { display: inline-flex; align-items: center; justify-content: center; gap: 4px; min-width: 26px; height: 26px; padding: 0 7px;
  color: #f4eaf9; background: rgba(10, 5, 24, 0.65); border: 1px solid rgba(203, 126, 250, 0.35); border-radius: 6px;
  cursor: pointer; font-size: 11px; white-space: nowrap; flex-shrink: 0; }
.db-btn:hover:not(:disabled) { border-color: #f19bff; background: rgba(120, 60, 200, 0.28); }
.db-btn:disabled { opacity: 0.4; cursor: default; }
.db-btn.is-on { border-color: #4ade80; color: #bbf7d0; background: rgba(22, 101, 52, 0.35); }
.db-btn.is-active { border-color: #6ef0ff; color: #d6f9ff; background: rgba(6, 182, 212, 0.22); }
.db-btn.is-star-on { border-color: #facc15; color: #fef08a; background: rgba(202, 138, 4, 0.25); }
.db-btn-xs { display: inline-flex; align-items: center; justify-content: center; width: 20px; height: 20px; padding: 0;
  color: #e9d5ff; background: rgba(10, 5, 24, 0.65); border: 1px solid rgba(203, 126, 250, 0.3); border-radius: 5px; cursor: pointer; }
.db-btn-xs:hover { border-color: #f19bff; color: #fff; }
.db-address { flex: 1; min-width: 100px; height: 26px; padding: 0 9px; color: #fff; font-size: 12px;
  background: rgba(10, 5, 24, 0.85); border: 1px solid rgba(203, 126, 250, 0.35); border-radius: 6px; outline: none; }
.db-address:focus { border-color: #6ef0ff; }
.db-bookmarks { display: flex; align-items: center; gap: 5px; padding: 4px 8px; flex-shrink: 0; overflow-x: auto;
  border-bottom: 1px solid rgba(203, 126, 250, 0.18); background: rgba(12, 5, 30, 0.72); }
.db-bm-item { display: inline-flex; align-items: center; gap: 4px; padding: 2px 7px; border-radius: 999px; font-size: 11px;
  color: #f3e8ff; background: rgba(120, 60, 200, 0.22); border: 1px solid rgba(203, 126, 250, 0.28); cursor: pointer; flex-shrink: 0; }
.db-bm-item:hover { border-color: #6ef0ff; background: rgba(120, 60, 200, 0.38); }
.db-bm-x { display: inline-flex; align-items: center; opacity: 0.65; }
.db-bm-x:hover { opacity: 1; color: #fca5a5; }
.db-bm-form { display: inline-flex; align-items: center; gap: 4px; flex-shrink: 0; }
.db-bm-input { height: 22px; width: 110px; padding: 0 6px; font-size: 11px; color: #fff;
  background: rgba(10, 5, 24, 0.85); border: 1px solid rgba(203, 126, 250, 0.35); border-radius: 5px; outline: none; }
.db-body { position: relative; display: flex; flex: 1; min-height: 0; overflow: hidden; }
.db-main-area { display: flex; flex: 1; min-width: 0; min-height: 0; }
.db-stage { position: relative; flex: 1; min-width: 0; min-height: 0; background: #12082b; }
.db-split73 { display: flex; flex: 1; min-width: 0; min-height: 0; }
.db-split73-left { flex: 7; min-width: 0; min-height: 0; display: flex; }
.db-split73-right { flex: 3; min-width: 260px; max-width: 440px; min-height: 0; display: flex;
  border-left: 1px solid rgba(203, 126, 250, 0.32); }
.db-quad-grid { display: grid; grid-template-columns: 1fr 1fr; grid-template-rows: 1fr 1fr; gap: 6px; padding: 6px;
  flex: 1; min-width: 0; min-height: 0; background: rgba(8, 4, 20, 0.78); }
.db-quad-cell { display: flex; flex-direction: column; min-width: 0; min-height: 0; border-radius: 8px; overflow: hidden;
  border: 1px solid rgba(203, 126, 250, 0.3); background: #12082b; }
.db-quad-cell.is-active { border-color: #6ef0ff; box-shadow: 0 0 10px rgba(110, 240, 255, 0.18); }
.db-quad-bar { display: flex; align-items: center; gap: 4px; padding: 3px 6px; flex-shrink: 0;
  background: rgba(18, 8, 43, 0.94); border-bottom: 1px solid rgba(203, 126, 250, 0.22); font-size: 11px; }
.db-quad-num { display: inline-flex; align-items: center; justify-content: center; width: 16px; height: 16px; border-radius: 4px;
  font-size: 10px; font-weight: 700; background: rgba(203, 126, 250, 0.28); color: #fae8ff; flex-shrink: 0; }
.db-quad-select { flex: 1; min-width: 0; height: 20px; padding: 0 4px; font-size: 11px; color: #f8e9ff;
  background: rgba(10, 5, 24, 0.85); border: 1px solid rgba(203, 126, 250, 0.28); border-radius: 4px; }
.db-quad-stage { position: relative; flex: 1; min-width: 0; min-height: 0; background: #12082b; }
.db-placeholder { display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 8px; height: 100%;
  padding: 16px; text-align: center; color: #d8c8f0; font-size: 12px; }
.db-placeholder-actions { display: flex; flex-wrap: wrap; justify-content: center; gap: 6px; margin-top: 4px; }
/* AI 소환 패널 */
.db-ai-panel { display: flex; flex-direction: column; flex: 1; min-width: 0; min-height: 0;
  background: rgba(14, 6, 34, 0.96); color: #f8e9ff; font-size: 12px; }
.db-ai-header { display: flex; flex-direction: column; gap: 5px; padding: 7px 9px; flex-shrink: 0;
  border-bottom: 1px solid rgba(203, 126, 250, 0.24); background: rgba(24, 10, 54, 0.9); }
.db-ai-header-top { display: flex; align-items: center; justify-content: space-between; gap: 6px; }
.db-ai-title { display: inline-flex; align-items: center; gap: 5px; font-weight: 700; font-size: 12px; color: #6ef0ff; }
.db-ai-subtabs { display: inline-flex; gap: 4px; }
.db-ai-subtab { display: inline-flex; align-items: center; gap: 3px; padding: 2px 7px; border-radius: 5px; font-size: 11px;
  color: #d8c8f0; background: rgba(10, 5, 24, 0.55); border: 1px solid rgba(203, 126, 250, 0.25); cursor: pointer; }
.db-ai-subtab.is-active { color: #fff; border-color: #6ef0ff; background: rgba(6, 182, 212, 0.25); }
.db-ai-agent-row { display: flex; align-items: center; gap: 6px; }
.db-ai-select { flex: 1; min-width: 0; height: 24px; padding: 0 6px; font-size: 11px; color: #fff;
  background: rgba(10, 5, 24, 0.85); border: 1px solid rgba(203, 126, 250, 0.35); border-radius: 5px; }
.db-ai-chips { display: flex; flex-wrap: wrap; gap: 4px; padding: 5px 8px; flex-shrink: 0;
  border-bottom: 1px solid rgba(203, 126, 250, 0.16); }
.db-chip { padding: 2px 7px; border-radius: 999px; font-size: 10px; color: #e9d5ff;
  background: rgba(120, 60, 200, 0.24); border: 1px solid rgba(203, 126, 250, 0.3); cursor: pointer; }
.db-chip:hover:not(:disabled) { border-color: #6ef0ff; color: #fff; }
.db-ai-messages { flex: 1; min-height: 0; overflow-y: auto; padding: 8px; display: flex; flex-direction: column; gap: 7px; }
.db-ai-empty { color: #b9a6d6; font-size: 11px; text-align: center; padding: 14px 8px; line-height: 1.5; }
.db-ai-hint { color: #93c5fd; margin-top: 4px; }
.db-ai-msg { padding: 7px 9px; border-radius: 8px; font-size: 11.5px; line-height: 1.45; white-space: pre-wrap; word-break: break-word; }
.db-ai-msg.is-user { align-self: flex-end; max-width: 90%; background: rgba(120, 60, 200, 0.42); border: 1px solid rgba(203, 126, 250, 0.4); }
.db-ai-msg.is-assistant { align-self: flex-start; max-width: 94%; background: rgba(20, 12, 48, 0.9); border: 1px solid rgba(110, 240, 255, 0.25); }
.db-ai-msg.is-system { align-self: center; font-size: 11px; color: #cbd5e1; background: rgba(30, 41, 59, 0.55); padding: 4px 9px; }
.db-ai-msg-meta { display: flex; justify-content: space-between; gap: 8px; font-size: 10px; color: #a78bfa; margin-bottom: 3px; }
.db-ai-actions { margin-top: 5px; display: flex; flex-direction: column; gap: 3px; }
.db-ai-action-log { font-size: 10.5px; padding: 3px 6px; border-radius: 5px; }
.db-ai-action-log.is-ok { background: rgba(22, 101, 52, 0.35); color: #bbf7d0; }
.db-ai-action-log.is-err { background: rgba(153, 27, 27, 0.4); color: #fecaca; }
.db-ai-input-bar { display: flex; gap: 5px; padding: 6px 8px; flex-shrink: 0;
  border-top: 1px solid rgba(203, 126, 250, 0.22); background: rgba(12, 5, 30, 0.9); }
.db-ai-textarea { flex: 1; min-width: 0; resize: none; padding: 5px 8px; font-size: 11.5px; color: #fff; font-family: inherit;
  background: rgba(10, 5, 24, 0.9); border: 1px solid rgba(203, 126, 250, 0.35); border-radius: 6px; outline: none; }
.db-ai-textarea:focus { border-color: #6ef0ff; }
.db-ai-send { height: auto; padding: 0 10px; }
/* 예약 탭 */
.db-sch-wrap { display: flex; flex-direction: column; flex: 1; min-height: 0; overflow-y: auto; padding: 8px; gap: 8px; }
.db-sch-form { display: flex; flex-direction: column; gap: 5px; padding: 8px; border-radius: 7px;
  background: rgba(24, 10, 54, 0.65); border: 1px solid rgba(203, 126, 250, 0.25); }
.db-sch-row { display: flex; gap: 4px; align-items: center; }
.db-sch-input { height: 24px; padding: 0 7px; font-size: 11px; color: #fff;
  background: rgba(10, 5, 24, 0.85); border: 1px solid rgba(203, 126, 250, 0.35); border-radius: 5px; outline: none; }
.db-sch-list { display: flex; flex-direction: column; gap: 6px; }
.db-sch-card { padding: 7px 8px; border-radius: 7px; background: rgba(20, 10, 44, 0.85);
  border: 1px solid rgba(203, 126, 250, 0.25); display: flex; flex-direction: column; gap: 3px; }
.db-sch-card.is-off { opacity: 0.55; }
.db-sch-card-top { display: flex; align-items: center; justify-content: space-between; gap: 6px; }
.db-sch-check { display: inline-flex; align-items: center; gap: 5px; font-size: 11.5px; cursor: pointer; }
.db-sch-card-btns { display: inline-flex; gap: 4px; }
.db-sch-meta { display: flex; justify-content: space-between; font-size: 10.5px; color: #93c5fd; }
.db-sch-target { font-size: 11px; color: #e2e8f0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.db-sch-status { font-size: 10px; color: #86efac; }
/* 보안 & 에이전트 서랍 */
.db-drawer { width: 340px; flex-shrink: 0; padding: 10px 12px; overflow-y: auto; font-size: 12px; line-height: 1.5;
  border-left: 1px solid rgba(203, 126, 250, 0.32); background: rgba(14, 6, 34, 0.98); }
.db-drawer h3 { margin: 8px 0 6px; font-size: 12.5px; color: #fae8ff; }
.db-drawer code, .db-drawer pre { display: block; margin: 4px 0 8px; padding: 6px 8px; overflow-x: auto; white-space: pre-wrap;
  word-break: break-all; font-size: 10.5px; color: #d6f9ff; background: rgba(0, 0, 0, 0.48); border-radius: 6px; }
.db-drawer-tabs { display: flex; gap: 6px; margin-bottom: 10px; }
.db-switch { display: flex; align-items: center; justify-content: space-between; gap: 8px; padding: 6px 8px; margin-bottom: 5px;
  border-radius: 6px; background: rgba(25, 12, 54, 0.72); border: 1px solid rgba(203, 126, 250, 0.22); cursor: pointer; font-size: 11.5px; }
.db-switch-right { display: inline-flex; align-items: center; gap: 6px; }
.db-switch b { font-size: 11px; min-width: 28px; text-align: right; }
.db-switch b.is-allow { color: #86efac; }
.db-switch b.is-block { color: #fca5a5; }
.db-site-add { display: flex; gap: 5px; margin: 6px 0; }
.db-site-add input { flex: 1; height: 26px; padding: 0 8px; font-size: 11.5px; color: #fff;
  background: rgba(10, 5, 24, 0.85); border: 1px solid rgba(203, 126, 250, 0.35); border-radius: 6px; outline: none; }
.db-site-list { list-style: none; margin: 4px 0 0; padding: 0; display: flex; flex-direction: column; gap: 4px; }
.db-site-list li { display: flex; align-items: center; justify-content: space-between; padding: 4px 8px; border-radius: 6px;
  background: rgba(10, 5, 24, 0.65); border: 1px solid rgba(203, 126, 250, 0.2); font-size: 11.5px; }
.db-agent-card { display: flex; align-items: center; justify-content: space-between; gap: 8px; padding: 6px 8px; margin-bottom: 5px;
  border-radius: 7px; background: rgba(24, 10, 54, 0.75); border: 1px solid rgba(203, 126, 250, 0.25); }
.db-agent-card-left { display: flex; flex-direction: column; min-width: 0; }
.db-agent-card-name { display: inline-flex; align-items: center; gap: 6px; font-weight: 700; font-size: 12px; }
.db-agent-card-desc { font-size: 10.5px; color: #b9a6d6; }
.db-error { color: #fca5a5; font-size: 11.5px; }
.db-notice { padding: 4px 10px; font-size: 11.5px; color: #fde68a; background: rgba(18, 8, 43, 0.92);
  border-top: 1px solid rgba(203, 126, 250, 0.2); flex-shrink: 0; }
`;

type Bridge = NonNullable<Window['cyberRabbitDesktop']>['browser'];

function nowTimeLabel(): string {
  const d = new Date();
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
}

export const DiaryBrowserWindow: React.FC = () => {
  const { windows, closeWindow, bringToFront, getZIndex, isWindowFocused } = useWindowManager();
  const ref = useRef<HTMLElement>(null);
  const stageRef = useRef<HTMLDivElement>(null);
  const quadStageRefs = useRef<Array<HTMLDivElement | null>>([null, null, null]);
  const state = windows[WINDOW_ID] || createDefaultFolderWindowState(WINDOW_ID, '다이어리');
  const drag = useDraggableWindow(WINDOW_ID, ref);
  useResizableWindow(WINDOW_ID, ref, { width: 820, height: 500 });
  const focused = isWindowFocused(WINDOW_ID);

  const bridge: Bridge | undefined = window.cyberRabbitDesktop?.browser;
  const [browser, setBrowser] = useState<CyberRabbitBrowserState>({ activeId: null, visible: false, tabs: [] });
  const [address, setAddress] = useState('');
  const [addressFocused, setAddressFocused] = useState(false);
  const [layoutMode, setLayoutMode] = useState<LayoutMode>('single');
  const [quadTabIds, setQuadTabIds] = useState<Array<number | null>>([null, null, null]);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [drawerTab, setDrawerTab] = useState<DrawerTab>('security');
  const [mcp, setMcp] = useState<CyberRabbitBrowserMcpInfo | null>(null);
  const [mcpSnippetAgent, setMcpSnippetAgent] = useState<AIServiceId>('gpt');
  const [siteInput, setSiteInput] = useState('');
  const [notice, setNotice] = useState('');
  const [overlayRevision, setOverlayRevision] = useState(0);

  // 북마크 상태
  const [bookmarks, setBookmarks] = useState<DiaryBookmark[]>(() => {
    try {
      return parseBookmarks(window.localStorage.getItem(BOOKMARKS_KEY));
    } catch {
      return parseBookmarks(null);
    }
  });
  const [addingBm, setAddingBm] = useState(false);
  const [bmTitle, setBmTitle] = useState('');
  const [bmUrl, setBmUrl] = useState('');

  // AI 소환 & 예약 상태
  const [selectedAgent, setSelectedAgent] = useState<AIServiceId>('gpt');
  const [connectorMap, setConnectorMap] = useState<Partial<Record<AIServiceId, ConnectorProbeResult>>>({});
  const [messages, setMessages] = useState<DiaryChatMessage[]>([]);
  const [aiBusy, setAiBusy] = useState(false);
  const stopAiRef = useRef(false);
  const notionMadeRef = useRef(new Set<string>());
  const [folderInput, setFolderInput] = useState('');
  const [schedules, setSchedules] = useState<DiaryScheduleItem[]>(() => {
    try {
      return parseSchedules(window.localStorage.getItem(SCHEDULES_KEY));
    } catch {
      return [];
    }
  });

  const activeTab = useMemo(() => browser.tabs.find((tab) => tab.active), [browser.tabs]);
  const currentUrlBookmarked = useMemo(() => isBookmarked(bookmarks, activeTab?.url || ''), [bookmarks, activeTab?.url]);

  // 북마크·예약 영구 저장
  useEffect(() => {
    try { window.localStorage.setItem(BOOKMARKS_KEY, JSON.stringify(bookmarks)); } catch {}
  }, [bookmarks]);

  useEffect(() => {
    try { window.localStorage.setItem(SCHEDULES_KEY, JSON.stringify(schedules)); } catch {}
  }, [schedules]);

  // 에이전트 연결 상태 조회 (GPT 포함)
  useEffect(() => {
    if (!state.isOpen || state.isMinimized) return;
    let cancelled = false;
    void defaultRuntimeBridge
      .probeConnectors()
      .then((res) => {
        if (!cancelled && res?.connectors) setConnectorMap(res.connectors);
      })
      .catch(() => {});
    return () => { cancelled = true; };
  }, [state.isOpen, state.isMinimized, layoutMode, drawerOpen]);

  // 4분할 슬롯 자동 보정 (닫힌 탭 정리 + 빈 슬롯에 기존 탭 자동 배치)
  useEffect(() => {
    const validIds = new Set(browser.tabs.map((t) => t.id));
    setQuadTabIds((prev) => {
      const cleaned = prev.map((id) => (id != null && validIds.has(id) ? id : null));
      const used = new Set(cleaned.filter((id): id is number => id != null));
      const next = [...cleaned];
      for (let i = 0; i < 3; i += 1) {
        if (next[i] == null) {
          const candidate = browser.tabs.find((t) => !used.has(t.id));
          if (candidate) {
            next[i] = candidate.id;
            used.add(candidate.id);
          }
        }
      }
      if (next[0] === prev[0] && next[1] === prev[1] && next[2] === prev[2]) return prev;
      return next;
    });
  }, [browser.tabs]);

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
    observer.observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ['data-os-popover-open', 'data-os-modal-open', 'aria-modal'] });
    return () => {
      if (rafId) cancelAnimationFrame(rafId);
      observer.disconnect();
    };
  }, []);

  // 메인 프로세스 탭 상태 구독 및 트레이 에이전트 토글 동기화
  useEffect(() => {
    if (!bridge) return;
    let cancelled = false;
    const off = bridge.onState((next) => { if (!cancelled) setBrowser(next); });
    const refreshMcp = () => {
      void bridge.mcpInfo().then((info) => { if (!cancelled) setMcp(info); }).catch(() => {});
    };
    void bridge.getState().then((next) => { if (!cancelled) setBrowser(next); }).catch(() => {});
    refreshMcp();
    const onMcpChanged = (ev: Event) => {
      const detail = (ev as CustomEvent<CyberRabbitBrowserMcpInfo | undefined>).detail;
      if (detail && !cancelled) setMcp(detail);
      else refreshMcp();
    };
    window.addEventListener(MCP_CHANGED_EVENT, onMcpChanged);
    return () => {
      cancelled = true;
      off();
      window.removeEventListener(MCP_CHANGED_EVENT, onMcpChanged);
    };
  }, [bridge]);

  useEffect(() => {
    if (!addressFocused) setAddress(activeTab?.url || '');
  }, [activeTab?.url, addressFocused]);

  const measureRect = (el: HTMLDivElement | null) => {
    if (!el) return null;
    const rect = el.getBoundingClientRect();
    if (rect.width < 10 || rect.height < 10) return null;
    return {
      x: Math.round(rect.left),
      y: Math.round(rect.top),
      width: Math.round(rect.width),
      height: Math.round(rect.height),
    };
  };

  const canDisplayNative = Boolean(bridge) && state.isOpen && !state.isMinimized && focused;

  // 네이티브 WebContentsView 보이기/숨기기 및 단일·7:3·4분할 좌표 동기화
  const syncNativeViews = useCallback(() => {
    if (!bridge) return;
    if (!canDisplayNative) {
      void bridge.setVisible(false).catch(() => {});
      return;
    }

    if (layoutMode === 'quad') {
      const slots: Array<{ tabId: number; bounds: { x: number; y: number; width: number; height: number } }> = [];
      for (let i = 0; i < 3; i += 1) {
        const tabId = quadTabIds[i];
        if (tabId == null) continue;
        const tab = browser.tabs.find((t) => t.id === tabId);
        if (!tab || tab.suspended) continue;
        const rawBounds = measureRect(quadStageRefs.current[i]);
        const clipped = rawBounds ? clipBoundsForDomOverlays(rawBounds) : null;
        if (clipped) slots.push({ tabId, bounds: clipped });
      }
      if (slots.length === 0) {
        void bridge.setVisible(false).catch(() => {});
        return;
      }
      void bridge
        .setLayout(slots)
        .then(() => bridge.setVisible(true))
        .catch(() => {});
      return;
    }

    // single 또는 split73 모드
    if (activeTab?.suspended) {
      void bridge.setVisible(false).catch(() => {});
      return;
    }
    const rawBounds = measureRect(stageRef.current);
    if (!rawBounds) return;
    const b = clipBoundsForDomOverlays(rawBounds);
    if (!b) {
      void bridge.setVisible(false).catch(() => {});
      return;
    }
    if (browser.tabs.length === 0) {
      void bridge.open({ url: START_URL, bounds: b }).catch((error) => setNotice(String(error?.message || error)));
    } else {
      void bridge
        .setBounds(b)
        .then(() => bridge.setVisible(true))
        .catch(() => {});
    }
  }, [bridge, canDisplayNative, layoutMode, quadTabIds, browser.tabs, activeTab?.suspended, overlayRevision]);

  useEffect(() => {
    syncNativeViews();
  }, [syncNativeViews, state.position.x, state.position.y, state.size.width, state.size.height, state.isMaximized, drawerOpen]);

  useEffect(() => {
    if (!bridge || !canDisplayNative) return;
    const observer = new ResizeObserver(() => syncNativeViews());
    if (stageRef.current) observer.observe(stageRef.current);
    for (const el of quadStageRefs.current) {
      if (el) observer.observe(el);
    }
    window.addEventListener('resize', syncNativeViews);
    const raf = requestAnimationFrame(syncNativeViews);
    return () => {
      cancelAnimationFrame(raf);
      observer.disconnect();
      window.removeEventListener('resize', syncNativeViews);
    };
  }, [bridge, canDisplayNative, syncNativeViews, layoutMode, drawerOpen]);

  useEffect(() => () => { void bridge?.setVisible(false).catch(() => {}); }, [bridge]);

  // 브라우저 액션 실행기 (보안 정책 자동 적용)
  const executeParsedActions = useCallback(
    async (actions: ParsedBrowserAction[], agentId: AIServiceId): Promise<Array<{ ok: boolean; text: string; data?: string }>> => {
      const logs: Array<{ ok: boolean; text: string; data?: string }> = [];
      for (const act of actions) {
        if (act.action === 'schedule') {
          const item = createSchedule({
            title: String(act.args.title || 'AI 예약 작업'),
            kind: act.args.kind === 'open_url' ? 'open_url' : 'ai_prompt',
            url: typeof act.args.url === 'string' ? act.args.url : undefined,
            prompt: typeof act.args.prompt === 'string' ? act.args.prompt : undefined,
            agentId,
            scheduleType:
              act.args.scheduleType === 'daily' || act.args.scheduleType === 'interval' ? act.args.scheduleType : 'once',
            time: typeof act.args.time === 'string' ? act.args.time : undefined,
            intervalMinutes: act.args.intervalMinutes != null ? Number(act.args.intervalMinutes) : undefined,
          });
          setSchedules((prev) => [item, ...prev]);
          logs.push({ ok: true, text: `예약 추가: ${item.title} (${item.scheduleType === 'interval' ? `매 ${item.intervalMinutes}분` : item.time})` });
          continue;
        }
        if (!bridge) {
          logs.push({ ok: false, text: `${act.action}: 데스크톱 앱(Electron)에서만 브라우저를 조작할 수 있어요.` });
          continue;
        }
        try {
          let data: string | undefined;
          if (act.action === 'notionLook') {
            data = await lookNotion(act.args);
          } else if (act.action === 'notionCreate') {
            const key = `${String(act.args.database)}|${String(act.args.title)}`;
            if (notionMadeRef.current.has(key)) throw new Error('같은 제목의 글을 이미 만들었습니다.');
            const images = Array.isArray(act.args.images) ? act.args.images : [];
            const allowed = (await bridge.agentExec('authorizeNotionWrite', { paths: images })) as { paths: string[] };
            const made = await createNotionEntry(act.args, allowed.paths);
            notionMadeRef.current.add(key);
            data = JSON.stringify(made);
          } else {
            const value = await bridge.agentExec(act.action, act.args);
            if (act.action === 'listFiles' || act.action === 'readFile') data = JSON.stringify(value);
          }
          logs.push({ ok: true, text: `실행 완료: ${act.action}`, data });
        } catch (error) {
          logs.push({ ok: false, text: `${act.action} 차단/실패: ${String((error as Error)?.message || error)}` });
          // 앞 동작이 실패하면 뒤 동작(Enter 등)이 엉뚱한 곳에 실행될 수 있어 멈춘다.
          break;
        }
      }
      return logs;
    },
    [bridge]
  );

  // AI 소환 프롬프트 전송
  const sendAiPrompt = useCallback(
    async (promptText: string, overrideAgent?: AIServiceId) => {
      const agentId = overrideAgent || selectedAgent;
      const userMsg: DiaryChatMessage = {
        id: `u-${Date.now().toString(36)}`,
        role: 'user',
        text: promptText,
        timestamp: nowTimeLabel(),
      };
      setMessages((prev) => [...prev.slice(-40), userMsg]);
      setAiBusy(true);
      stopAiRef.current = false;
      notionMadeRef.current.clear();
      try {
        const contextMessages = messages.slice(-6).map((m) => ({
          from: m.role === 'user' ? '사용자' : 'AI',
          content: m.text,
        }));
        let prompt = promptText;
        const notionTargets = bridge ? await listNotionTargets().then((list) => list.map((t) => t.label)).catch(() => []) : [];
        const done: string[] = [];
        const fileData: string[] = [];
        let failedSteps = 0;
        for (let step = 1; step <= MAX_AGENT_STEPS && !stopAiRef.current; step += 1) {
          let snapshotText = '';
          let tabs = browser.tabs;
          let fileFolders: string[] = [];
          if (bridge) {
            try {
              fileFolders = (await bridge.mcpInfo()).policy?.fileFolders ?? [];
              tabs = (await bridge.getState()).tabs;
              if (tabs.some((t) => t.active && !t.suspended)) {
                const snap = (await bridge.agentExec('snapshot', {})) as { text?: string };
                snapshotText = snap?.text || '';
              }
            } catch {
              // 스냅샷 실패는 무시하고 대화만 진행
            }
          }
          const tabsSummary = tabs
            .map((t) => `[#${t.id}] ${t.active ? '(현재)' : ''} ${t.suspended ? '[일시정지]' : ''} ${t.title || t.url} (${t.url})`)
            .join('\n');
          const res = await defaultRuntimeBridge.executeConnector({
            serviceId: agentId,
            prompt,
            systemInstruction: buildDiaryAgentSystemInstruction({ tabsSummary, snapshotText, fileFolders, notionTargets }),
            userApprovedExecution: true,
            contextMessages,
          });
          if (!res.ok) {
            const errMsg = res.errorMessage || `${agentId} 에이전트 연결을 확인해 주세요.`;
            setMessages((prev) => [
              ...prev,
              { id: `e-${Date.now().toString(36)}`, role: 'system', text: `응답 실패: ${errMsg}`, timestamp: nowTimeLabel() },
            ]);
            return;
          }
          const { displayText, actions } = parseBrowserActions(res.text || '');
          // 멈춤을 누른 뒤 도착한 동작은 실행하지 않는다.
          const actionLogs = actions.length > 0 && !stopAiRef.current ? await executeParsedActions(actions, agentId) : [];
          setMessages((prev) => [
            ...prev,
            {
              id: `a-${Date.now().toString(36)}-${step}`,
              role: 'assistant',
              agentId,
              text: displayText || (actionLogs.length ? '요청하신 브라우저 작업을 처리하고 있어요.' : '(응답 없음)'),
              actionLogs: actionLogs.map(({ ok, text }) => ({ ok, text })),
              timestamp: nowTimeLabel(),
            },
          ]);
          // 예약 추가만 했다면 이어서 물어볼 것이 없다.
          if (!actionLogs.length || actions.every((a) => a.action === 'schedule')) return;
          done.push(...actionLogs.map((log) => log.text));
          failedSteps = actionLogs.every((log) => !log.ok) ? failedSteps + 1 : 0;
          if (failedSteps >= MAX_FAILED_STEPS) {
            setMessages((prev) => [
              ...prev,
              { id: `f-${Date.now().toString(36)}`, role: 'system', text: '같은 작업이 계속 실패해서 멈췄어요. 화면을 확인하고 다시 지시해 주세요.', timestamp: nowTimeLabel() },
            ]);
            return;
          }
          fileData.push(...actionLogs.flatMap((log) => (log.data ? [`${log.text}\n${log.data}`] : [])));
          prompt = buildAgentFollowUpPrompt(promptText, [...fileData.slice(-6), ...actionLogs.map((log) => log.text)]);
          contextMessages.splice(0, contextMessages.length, { from: 'AI', content: `지금까지 실행: ${done.join(', ')}` });
          if (step === MAX_AGENT_STEPS) {
            setMessages((prev) => [
              ...prev,
              { id: `l-${Date.now().toString(36)}`, role: 'system', text: `${MAX_AGENT_STEPS}단계까지 작업하고 멈췄어요. 이어서 하려면 다시 지시해 주세요.`, timestamp: nowTimeLabel() },
            ]);
          }
        }
      } catch (error) {
        setMessages((prev) => [
          ...prev,
          {
            id: `e-${Date.now().toString(36)}`,
            role: 'system',
            text: `AI 실행 오류: ${String((error as Error)?.message || error)}`,
            timestamp: nowTimeLabel(),
          },
        ]);
      } finally {
        setAiBusy(false);
      }
    },
    [selectedAgent, bridge, activeTab, browser.tabs, messages, executeParsedActions]
  );

  // 예약 작업 실행
  const runScheduleItem = useCallback(
    async (item: DiaryScheduleItem) => {
      const now = new Date();
      try {
        if (item.kind === 'open_url' && item.url) {
          if (bridge) {
            await bridge.agentExec('openTab', { url: item.url });
          } else {
            window.open(item.url, '_blank', 'noreferrer');
          }
          setSchedules((prev) => markScheduleRan(prev, item.id, now, '사이트 열기 완료'));
          setMessages((prev) => [
            ...prev.slice(-40),
            { id: `s-${Date.now().toString(36)}`, role: 'system', text: `[예약 실행] ${item.title} → ${item.url}`, timestamp: nowTimeLabel() },
          ]);
        } else if (item.kind === 'ai_prompt' && item.prompt) {
          setSchedules((prev) => markScheduleRan(prev, item.id, now, 'AI 실행됨'));
          await sendAiPrompt(`[예약: ${item.title}] ${item.prompt}`, item.agentId);
        }
        void window.cyberRabbitDesktop?.feed?.post({
          level: 'info',
          source: '다이어리 예약',
          title: `예약 실행: ${item.title}`,
          body: item.kind === 'open_url' ? item.url : item.prompt,
        }).catch(() => {});
      } catch (error) {
        setSchedules((prev) => markScheduleRan(prev, item.id, now, `오류: ${String((error as Error)?.message || error)}`));
      }
    },
    [bridge, sendAiPrompt]
  );

  // 15초마다 예약 확인
  const schedulesRef = useRef(schedules);
  schedulesRef.current = schedules;
  const runScheduleRef = useRef(runScheduleItem);
  runScheduleRef.current = runScheduleItem;

  useEffect(() => {
    const timer = window.setInterval(() => {
      const due = getDueSchedules(schedulesRef.current, new Date());
      for (const item of due) {
        void runScheduleRef.current(item);
      }
    }, 15_000);
    return () => window.clearInterval(timer);
  }, []);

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

  const toggleStarBookmark = () => {
    const url = activeTab?.url || address.trim();
    if (!url) return;
    if (isBookmarked(bookmarks, url)) {
      setBookmarks((prev) => removeBookmarkByUrl(prev, url));
      setNotice('북마크에서 뺐어요.');
    } else {
      setBookmarks((prev) => addBookmark(prev, activeTab?.title || url, url));
      setNotice('북마크에 저장했어요.');
    }
  };

  const submitCustomBookmark = (event: React.FormEvent) => {
    event.preventDefault();
    if (!bmUrl.trim()) return;
    setBookmarks((prev) => addBookmark(prev, bmTitle.trim() || bmUrl.trim(), bmUrl.trim()));
    setBmTitle('');
    setBmUrl('');
    setAddingBm(false);
  };

  const openBookmark = (url: string, inNewTab = false) => {
    if (!bridge) {
      window.open(url, '_blank', 'noreferrer');
      return;
    }
    if (inNewTab || browser.tabs.length === 0) run(bridge.newTab(url));
    else run(bridge.goto(url));
  };

  const handleSuspendInactive = () => {
    if (!bridge) return;
    run(
      bridge.suspendInactive().then((res) => {
        setNotice(res.suspendedCount > 0 ? `안 쓰는 사이트 ${res.suspendedCount}개를 멈췄어요(삭제되지 않음).` : '멈출 비활성 탭이 없어요.');
      })
    );
  };

  const handleQuickAction = (kind: 'summarize' | 'notion' | 'scroll_down' | 'suspend_inactive') => {
    if (kind === 'summarize') {
      void sendAiPrompt('현재 열려 있는 페이지 내용을 핵심만 3줄로 요약해 줘.');
    } else if (kind === 'notion') {
      openBookmark(START_URL);
    } else if (kind === 'scroll_down') {
      if (bridge) run(bridge.agentExec('scroll', { direction: 'down', amount: 650 }));
    } else if (kind === 'suspend_inactive') {
      handleSuspendInactive();
    }
  };

  const toggleMcp = () =>
    bridge &&
    run(
      bridge.setMcpEnabled(!mcp?.enabled).then((next) => {
        setMcp(next);
        window.dispatchEvent(new CustomEvent(MCP_CHANGED_EVENT, { detail: next }));
      })
    );
  const updatePolicy = (patch: CyberRabbitBrowserPolicyPatch) => bridge && run(bridge.setMcpPolicy(patch).then(setMcp));
  const submitAllowedSite = (event: React.FormEvent) => {
    event.preventDefault();
    if (!bridge || !siteInput.trim()) return;
    run(
      bridge.setMcpPolicy({ addSite: siteInput.trim() }).then((info) => {
        setMcp(info);
        setSiteInput('');
      })
    );
  };
  const copy = (value: string) => {
    void navigator.clipboard?.writeText(value).then(() => setNotice('복사했어요.')).catch(() => {});
  };

  const mcpSnippet = mcp ? buildMcpConfigForAgent(mcpSnippetAgent, mcp) : null;

  const aiPanelNode = (compact: boolean) => (
    <DiaryAiSummonPanel
      onStop={() => { stopAiRef.current = true; }}
      selectedAgent={selectedAgent}
      onSelectAgent={setSelectedAgent}
      connectorMap={connectorMap}
      messages={messages}
      busy={aiBusy}
      onSendPrompt={(text) => void sendAiPrompt(text)}
      onQuickAction={handleQuickAction}
      schedules={schedules}
      onAddSchedule={(input) => setSchedules((prev) => [createSchedule(input), ...prev])}
      onToggleSchedule={(id) => setSchedules((prev) => prev.map((s) => (s.id === id ? { ...s, enabled: !s.enabled } : s)))}
      onRunScheduleNow={(item) => void runScheduleItem(item)}
      onDeleteSchedule={(id) => setSchedules((prev) => prev.filter((s) => s.id !== id))}
      compact={compact}
    />
  );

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
          <span className="db-title-text">다이어리 브라우저</span>
          {bridge && (
            <button
              type="button"
              className="db-pill"
              title="클릭하여 에이전트(MCP) 연결 켜기/끄기"
              onPointerDown={(e) => e.stopPropagation()}
              onClick={toggleMcp}
            >
              <span className={`db-dot ${mcp?.running ? 'is-on' : ''}`} />
              <span>{mcp?.running ? '에이전트 켜짐' : '에이전트 꺼짐'}</span>
            </button>
          )}
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: 5 }} onPointerDown={(e) => e.stopPropagation()}>
          <button
            type="button"
            className={`db-btn ${layoutMode === 'single' ? 'is-active' : ''}`}
            title="단일 브라우저 화면"
            onClick={() => setLayoutMode('single')}
          >
            <Square size={12} /> 단일
          </button>
          <button
            type="button"
            className={`db-btn ${layoutMode === 'split73' ? 'is-active' : ''}`}
            title="7:3 분할 (웹 7 : AI 소환 3)"
            onClick={() => setLayoutMode((m) => (m === 'split73' ? 'single' : 'split73'))}
          >
            <Columns2 size={12} /> <Sparkles size={11} /> 7:3 AI소환
          </button>
          <button
            type="button"
            className={`db-btn ${layoutMode === 'quad' ? 'is-active' : ''}`}
            title="4분할 (웹 3 + AI 대화 1)"
            onClick={() => setLayoutMode((m) => (m === 'quad' ? 'single' : 'quad'))}
          >
            <LayoutGrid size={12} /> 4분할
          </button>
          <CyberWindowControls windowId={WINDOW_ID} windowLabel="다이어리" onClose={() => closeWindow(WINDOW_ID)} />
        </div>
      </header>

      {bridge && (
        <div className="db-tabs" role="tablist" aria-label="브라우저 탭">
          {browser.tabs.map((tab) => (
            <div
              key={tab.id}
              role="tab"
              aria-selected={tab.active}
              tabIndex={0}
              className={`db-tab ${tab.active ? 'is-active' : ''} ${tab.suspended ? 'is-suspended' : ''}`}
              onClick={() => run(bridge.selectTab(tab.id))}
              onKeyDown={(e) => { if (e.key === 'Enter') run(bridge.selectTab(tab.id)); }}
            >
              <span className="db-tab-label">{tab.loading ? '불러오는 중…' : tab.title || tab.url || '새 탭'}</span>
              {tab.suspended && <span className="db-tab-badge">멈춤</span>}
              <span
                role="button"
                tabIndex={0}
                className="db-tab-icon"
                title={tab.suspended ? '다시 켜기' : '삭제하지 않고 일시정지(멈추기)'}
                onClick={(e) => {
                  e.stopPropagation();
                  run(tab.suspended ? bridge.resumeTab(tab.id) : bridge.suspendTab(tab.id));
                }}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.stopPropagation();
                    run(tab.suspended ? bridge.resumeTab(tab.id) : bridge.suspendTab(tab.id));
                  }
                }}
              >
                {tab.suspended ? <Play size={10} /> : <Pause size={10} />}
              </span>
              <span
                role="button"
                tabIndex={0}
                className="db-tab-icon"
                title="탭 닫기"
                onClick={(e) => { e.stopPropagation(); run(bridge.closeTab(tab.id)); }}
                onKeyDown={(e) => { if (e.key === 'Enter') { e.stopPropagation(); run(bridge.closeTab(tab.id)); } }}
              >
                <X size={11} />
              </span>
            </div>
          ))}
          <button type="button" className="db-btn" title="새 탭" onClick={() => run(bridge.newTab(START_URL))}>
            <Plus size={13} />
          </button>
          <button
            type="button"
            className="db-btn"
            title="보고 있지 않은 탭들을 삭제하지 않고 모두 멈춥니다"
            onClick={handleSuspendInactive}
          >
            <Moon size={12} /> 안 쓰는 탭 멈춤
          </button>
        </div>
      )}

      <form className="db-toolbar" onSubmit={submitAddress}>
        {bridge && (
          <>
            <button type="button" className="db-btn" title="뒤로" disabled={!activeTab?.canGoBack} onClick={() => run(bridge.navigate('back'))}>
              <ArrowLeft size={13} />
            </button>
            <button type="button" className="db-btn" title="앞으로" disabled={!activeTab?.canGoForward} onClick={() => run(bridge.navigate('forward'))}>
              <ArrowRight size={13} />
            </button>
            <button type="button" className="db-btn" title="새로고침" onClick={() => run(bridge.navigate('reload'))}>
              <RefreshCw size={13} />
            </button>
          </>
        )}
        <input
          className="db-address"
          value={address}
          spellCheck={false}
          aria-label="주소"
          placeholder="주소 또는 검색어를 입력하세요"
          onFocus={(e) => { setAddressFocused(true); e.currentTarget.select(); }}
          onBlur={() => setAddressFocused(false)}
          onChange={(e) => setAddress(e.target.value)}
        />
        <button
          type="button"
          className={`db-btn ${currentUrlBookmarked ? 'is-star-on' : ''}`}
          title={currentUrlBookmarked ? '북마크에서 빼기' : '현재 사이트 북마크 저장'}
          onClick={toggleStarBookmark}
        >
          <Star size={13} fill={currentUrlBookmarked ? 'currentColor' : 'none'} /> 저장
        </button>
        <button
          type="button"
          className={`db-btn ${drawerOpen && drawerTab === 'security' ? 'is-active' : ''}`}
          title="보안 설정 (삭제/수정 등 허용·차단)"
          onClick={() => {
            if (drawerOpen && drawerTab === 'security') setDrawerOpen(false);
            else { setDrawerTab('security'); setDrawerOpen(true); }
          }}
        >
          <Shield size={13} /> 보안
        </button>
        <button
          type="button"
          className={`db-btn ${drawerOpen && drawerTab === 'agents' ? 'is-active' : mcp?.running ? 'is-on' : ''}`}
          title="에이전트 목록(GPT 포함) 및 MCP 설정"
          onClick={() => {
            if (drawerOpen && drawerTab === 'agents') setDrawerOpen(false);
            else { setDrawerTab('agents'); setDrawerOpen(true); }
          }}
        >
          <Plug size={13} /> 에이전트
        </button>
      </form>

      {/* 북마크 바 */}
      <div className="db-bookmarks" aria-label="저장된 사이트 북마크">
        {bookmarks.map((bm) => (
          <div key={bm.id} className="db-bm-item" onClick={() => openBookmark(bm.url)}>
            <Star size={10} fill="#facc15" color="#facc15" />
            <span>{bm.title}</span>
            <span
              role="button"
              tabIndex={0}
              className="db-bm-x"
              title="북마크 삭제"
              onClick={(e) => { e.stopPropagation(); setBookmarks((prev) => removeBookmark(prev, bm.id)); }}
              onKeyDown={(e) => { if (e.key === 'Enter') { e.stopPropagation(); setBookmarks((prev) => removeBookmark(prev, bm.id)); } }}
            >
              <X size={10} />
            </span>
          </div>
        ))}
        {addingBm ? (
          <form className="db-bm-form" onSubmit={submitCustomBookmark}>
            <input className="db-bm-input" placeholder="이름" value={bmTitle} onChange={(e) => setBmTitle(e.target.value)} />
            <input className="db-bm-input" style={{ width: 150 }} placeholder="https://..." value={bmUrl} onChange={(e) => setBmUrl(e.target.value)} />
            <button type="submit" className="db-btn-xs" title="저장"><Plus size={11} /></button>
            <button type="button" className="db-btn-xs" title="취소" onClick={() => setAddingBm(false)}><X size={11} /></button>
          </form>
        ) : (
          <button type="button" className="db-btn-xs" title="사이트 직접 추가" onClick={() => setAddingBm(true)}>
            <Plus size={11} />
          </button>
        )}
      </div>

      {/* 본문 영역: 단일 / 7:3 AI소환 / 4분할 + 보안/에이전트 서랍 */}
      <div className="db-body">
        <div className="db-main-area">
          {layoutMode === 'quad' ? (
            <div className="db-quad-grid">
              {[0, 1, 2].map((slotIdx) => {
                const assignedId = quadTabIds[slotIdx];
                const assignedTab = browser.tabs.find((t) => t.id === assignedId) || null;
                return (
                  <div
                    key={slotIdx}
                    className={`db-quad-cell ${assignedTab?.active ? 'is-active' : ''}`}
                    onMouseDown={() => {
                      if (bridge && assignedTab && !assignedTab.active) {
                        run(bridge.selectTab(assignedTab.id));
                      }
                    }}
                  >
                    <div className="db-quad-bar">
                      <span className="db-quad-num">{slotIdx + 1}</span>
                      <select
                        className="db-quad-select"
                        aria-label={`${slotIdx + 1}번 창 탭 선택`}
                        value={assignedId ?? ''}
                        onChange={(e) => {
                          const val = e.target.value;
                          if (val === '__new__') {
                            if (bridge) {
                              void bridge.newTab(START_URL).then((nextState) => {
                                const created = nextState.tabs[nextState.tabs.length - 1];
                                if (created) {
                                  setQuadTabIds((prev) => prev.map((id, idx) => (idx === slotIdx ? created.id : id)));
                                }
                              });
                            }
                            return;
                          }
                          const num = val ? Number(val) : null;
                          setQuadTabIds((prev) => prev.map((id, idx) => (idx === slotIdx ? num : id)));
                        }}
                      >
                        <option value="">(비어 있음)</option>
                        {browser.tabs.map((t) => (
                          <option key={t.id} value={t.id}>
                            {t.suspended ? '[멈춤] ' : ''}
                            {t.title || t.url || `탭 #${t.id}`}
                          </option>
                        ))}
                        <option value="__new__">+ 새 탭 열기</option>
                      </select>
                      {bridge && assignedTab && (
                        <>
                          <button
                            type="button"
                            className="db-btn-xs"
                            title={assignedTab.suspended ? '다시 켜기' : '일시정지(멈추기)'}
                            onClick={() => run(assignedTab.suspended ? bridge.resumeTab(assignedTab.id) : bridge.suspendTab(assignedTab.id))}
                          >
                            {assignedTab.suspended ? <Play size={10} /> : <Pause size={10} />}
                          </button>
                          <button
                            type="button"
                            className="db-btn-xs"
                            title="새로고침"
                            disabled={assignedTab.suspended}
                            onClick={() => run(bridge.navigate('reload', assignedTab.id))}
                          >
                            <RefreshCw size={10} />
                          </button>
                        </>
                      )}
                    </div>
                    <div
                      className="db-quad-stage"
                      ref={(el) => { quadStageRefs.current[slotIdx] = el; }}
                    >
                      {!bridge ? (
                        <div className="db-placeholder">
                          <span>브라우저 창 #{slotIdx + 1} (Electron 앱에서 표시)</span>
                        </div>
                      ) : !assignedTab ? (
                        <div className="db-placeholder">
                          <span>열린 사이트가 없어요</span>
                          <div className="db-placeholder-actions">
                            <button
                              type="button"
                              className="db-btn"
                              onClick={() => {
                                void bridge.newTab(START_URL).then((nextState) => {
                                  const created = nextState.tabs[nextState.tabs.length - 1];
                                  if (created) {
                                    setQuadTabIds((prev) => prev.map((id, idx) => (idx === slotIdx ? created.id : id)));
                                  }
                                });
                              }}
                            >
                              <Plus size={11} /> 새 탭
                            </button>
                            {bookmarks.slice(0, 3).map((bm) => (
                              <button
                                key={bm.id}
                                type="button"
                                className="db-btn"
                                onClick={() => {
                                  void bridge.newTab(bm.url).then((nextState) => {
                                    const created = nextState.tabs[nextState.tabs.length - 1];
                                    if (created) {
                                      setQuadTabIds((prev) => prev.map((id, idx) => (idx === slotIdx ? created.id : id)));
                                    }
                                  });
                                }}
                              >
                                {bm.title}
                              </button>
                            ))}
                          </div>
                        </div>
                      ) : assignedTab.suspended ? (
                        <div className="db-placeholder">
                          <strong>{assignedTab.title || assignedTab.url}</strong>
                          <span>메모리 절약을 위해 멈춰 둔 사이트예요.</span>
                          <button type="button" className="db-btn is-on" onClick={() => run(bridge.resumeTab(assignedTab.id))}>
                            <Play size={12} /> 다시 켜기
                          </button>
                        </div>
                      ) : null}
                    </div>
                  </div>
                );
              })}
              {/* 4번째 칸: AI 대화 전용 할당 */}
              <div className="db-quad-cell is-active">{aiPanelNode(true)}</div>
            </div>
          ) : layoutMode === 'split73' ? (
            <div className="db-split73">
              <div className="db-split73-left">
                <div className="db-stage" ref={stageRef}>
                  {!bridge ? (
                    <div className="db-placeholder">
                      <strong>내장 브라우저 (70%)</strong>
                      <p>Windows 설치 앱(Electron)에서 실행하면 이 영역에 브라우저가 표시됩니다.</p>
                      <a className="db-btn" href={START_URL} target="_blank" rel="noreferrer">
                        <ExternalLink size={12} /> 새 창에서 노션 열기
                      </a>
                    </div>
                  ) : activeTab?.suspended ? (
                    <div className="db-placeholder">
                      <strong>{activeTab.title || activeTab.url}</strong>
                      <p>삭제하지 않고 일시정지(멈춤) 상태예요. 원할 때 다시 켤 수 있어요.</p>
                      <button type="button" className="db-btn is-on" onClick={() => run(bridge.resumeTab(activeTab.id))}>
                        <Play size={13} /> 사이트 다시 켜기
                      </button>
                    </div>
                  ) : null}
                </div>
              </div>
              <div className="db-split73-right">{aiPanelNode(false)}</div>
            </div>
          ) : (
            <div className="db-stage" ref={stageRef}>
              {!bridge ? (
                <div className="db-placeholder">
                  <strong>내장 브라우저</strong>
                  <p>Windows 설치 앱(Electron)에서 실행하면 이 영역에 브라우저가 표시됩니다.</p>
                  <a className="db-btn" href={START_URL} target="_blank" rel="noreferrer">
                    <ExternalLink size={12} /> 새 창에서 노션 열기
                  </a>
                </div>
              ) : activeTab?.suspended ? (
                <div className="db-placeholder">
                  <strong>{activeTab.title || activeTab.url}</strong>
                  <p>삭제하지 않고 일시정지(멈춤) 상태예요. 원할 때 다시 켤 수 있어요.</p>
                  <button type="button" className="db-btn is-on" onClick={() => run(bridge.resumeTab(activeTab.id))}>
                    <Play size={13} /> 사이트 다시 켜기
                  </button>
                </div>
              ) : null}
            </div>
          )}
        </div>

        {/* 보안 설정 & 에이전트 목록(GPT 포함) 서랍 */}
        {drawerOpen && (
          <aside className="db-drawer" aria-label="보안 및 에이전트 설정">
            <div className="db-drawer-tabs">
              <button
                type="button"
                className={`db-btn ${drawerTab === 'security' ? 'is-active' : ''}`}
                onClick={() => setDrawerTab('security')}
              >
                <Shield size={12} /> 보안 설정
              </button>
              <button
                type="button"
                className={`db-btn ${drawerTab === 'agents' ? 'is-active' : ''}`}
                onClick={() => setDrawerTab('agents')}
              >
                <Plug size={12} /> 에이전트 목록
              </button>
              <button type="button" className="db-btn" style={{ marginLeft: 'auto' }} onClick={() => setDrawerOpen(false)} title="닫기">
                <X size={12} />
              </button>
            </div>

            {drawerTab === 'security' ? (
              <div>
                <h3>에이전트 보안 스위치</h3>
                <p style={{ fontSize: 11, color: '#c4b5fd', margin: '0 0 8px' }}>
                  꺼 둔 항목은 AI 소환 대화와 외부 MCP 에이전트 모두 실행할 수 없어요.
                </p>
                {mcp?.policy ? (
                  <>
                    {(
                      [
                        ['allowDelete', '글·파일 삭제'],
                        ['allowEdit', '글·내용 수정 및 입력'],
                        ['allowSend', '보내기·제출·저장'],
                        ['allowAccount', '로그아웃·계정 변경'],
                        ['allowUpload', '파일 올리기'],
                        ['allowPassword', '비밀번호 칸 입력'],
                      ] as const
                    ).map(([key, label]) => (
                      <label key={key} className="db-switch">
                        <span>{label}</span>
                        <span className="db-switch-right">
                          <input
                            type="checkbox"
                            checked={mcp.policy![key]}
                            onChange={(e) => updatePolicy({ [key]: e.target.checked })}
                          />
                          <b className={mcp.policy![key] ? 'is-allow' : 'is-block'}>
                            {mcp.policy![key] ? '허용' : '차단'}
                          </b>
                        </span>
                      </label>
                    ))}

                    <h3>자료 폴더</h3>
                    <p style={{ fontSize: 11, color: '#c4b5fd', margin: '0 0 6px' }}>
                      AI 소환 대화가 파일을 읽고 올릴 수 있는 폴더예요. 읽은 내용은 선택한 AI에게 전달돼요.
                    </p>
                    <form
                      className="db-site-add"
                      onSubmit={(event) => {
                        event.preventDefault();
                        if (!bridge || !folderInput.trim()) return;
                        run(
                          bridge.setMcpPolicy({ addFolder: folderInput.trim() }).then((info) => {
                            setMcp(info);
                            setFolderInput('');
                          })
                        );
                      }}
                    >
                      <input
                        value={folderInput}
                        placeholder="예: G:\내 드라이브\자료"
                        aria-label="자료 폴더 경로"
                        onChange={(e) => setFolderInput(e.target.value)}
                      />
                      <button type="submit" className="db-btn">
                        <Plus size={12} /> 추가
                      </button>
                    </form>
                    <ul className="db-site-list" aria-label="자료 폴더 목록">
                      {(mcp.policy.fileFolders ?? []).map((folder) => (
                        <li key={folder}>
                          <span>{folder}</span>
                          <button
                            type="button"
                            className="db-btn-xs"
                            title="목록에서 빼기"
                            onClick={() => updatePolicy({ removeFolder: folder })}
                          >
                            <X size={11} />
                          </button>
                        </li>
                      ))}
                    </ul>

                    <h3>허용 사이트 제한</h3>
                    <label className="db-switch">
                      <span>허용한 사이트만 이동</span>
                      <span className="db-switch-right">
                        <input
                          type="checkbox"
                          checked={mcp.policy.restrictSites}
                          onChange={(e) => updatePolicy({ restrictSites: e.target.checked })}
                        />
                        <b className={mcp.policy.restrictSites ? 'is-block' : 'is-allow'}>
                          {mcp.policy.restrictSites ? '제한' : '자유'}
                        </b>
                      </span>
                    </label>
                    <form className="db-site-add" onSubmit={submitAllowedSite}>
                      <input
                        value={siteInput}
                        placeholder="예: notion.so"
                        aria-label="허용할 사이트 주소"
                        onChange={(e) => setSiteInput(e.target.value)}
                      />
                      <button type="submit" className="db-btn">
                        <Plus size={12} /> 추가
                      </button>
                    </form>
                    <ul className="db-site-list" aria-label="허용된 사이트 목록">
                      {mcp.policy.allowedSites.length === 0 && (
                        <li style={{ color: '#94a3b8' }}>등록된 사이트가 없어요.</li>
                      )}
                      {mcp.policy.allowedSites.map((site) => (
                        <li key={site}>
                          <span>{site}</span>
                          <button
                            type="button"
                            className="db-btn-xs"
                            title="목록에서 빼기"
                            onClick={() => updatePolicy({ removeSite: site })}
                          >
                            <X size={11} />
                          </button>
                        </li>
                      ))}
                    </ul>
                  </>
                ) : (
                  <p style={{ color: '#b9a6d6' }}>Electron 데스크톱 앱에서 보안 정책을 조절할 수 있어요.</p>
                )}
              </div>
            ) : (
              <div>
                <h3>에이전트 목록 (GPT 포함)</h3>
                {DIARY_AGENT_LIST.map((agent) => {
                  const probe = connectorMap[agent.id];
                  const connected = probe?.connectionStatus === '연결됨';
                  return (
                    <div key={agent.id} className="db-agent-card">
                      <div className="db-agent-card-left">
                        <span className="db-agent-card-name">
                          <span className={`db-dot ${connected ? 'is-on' : ''}`} />
                          {agent.name}
                        </span>
                        <span className="db-agent-card-desc">
                          {probe?.connectionStatus || '상태 확인 중'} · {agent.description}
                        </span>
                      </div>
                      <button
                        type="button"
                        className={`db-btn ${selectedAgent === agent.id && layoutMode !== 'single' ? 'is-active' : ''}`}
                        onClick={() => {
                          setSelectedAgent(agent.id);
                          if (layoutMode === 'single') setLayoutMode('split73');
                          setDrawerOpen(false);
                        }}
                      >
                        소환
                      </button>
                    </div>
                  );
                })}

                {bridge && (
                  <>
                    <h3>외부 MCP 연결</h3>
                    <p style={{ fontSize: 11, color: '#c4b5fd', margin: '0 0 6px' }}>
                      켜면 이 PC 안에서만(127.0.0.1) GPT·Claude·Antigravity가 브라우저를 조작할 수 있어요.
                    </p>
                    <div style={{ display: 'flex', gap: 6, marginBottom: 8 }}>
                      <button type="button" className={`db-btn ${mcp?.enabled ? 'is-on' : ''}`} onClick={toggleMcp}>
                        {mcp?.enabled ? 'MCP 연결 끄기' : 'MCP 연결 켜기'}
                      </button>
                      {mcp && (
                        <button type="button" className="db-btn" onClick={() => run(bridge.rotateMcpToken().then(setMcp))}>
                          토큰 재발급
                        </button>
                      )}
                    </div>
                    {mcp?.error && <p className="db-error">{mcp.error}</p>}
                    {mcp && mcpSnippet && (
                      <>
                        <div style={{ display: 'flex', gap: 4, marginBottom: 4 }}>
                          <button
                            type="button"
                            className={`db-btn ${mcpSnippetAgent === 'gpt' ? 'is-active' : ''}`}
                            onClick={() => setMcpSnippetAgent('gpt')}
                          >
                            GPT / Codex
                          </button>
                          <button
                            type="button"
                            className={`db-btn ${mcpSnippetAgent !== 'gpt' ? 'is-active' : ''}`}
                            onClick={() => setMcpSnippetAgent('claude')}
                          >
                            Claude / 표준 JSON
                          </button>
                        </div>
                        <div style={{ fontSize: 10.5, color: '#93c5fd' }}>{mcpSnippet.label}</div>
                        <pre>{mcpSnippet.snippet}</pre>
                        <button type="button" className="db-btn" onClick={() => copy(mcpSnippet.snippet)}>
                          <Copy size={12} /> 설정 복사
                        </button>
                      </>
                    )}
                  </>
                )}
              </div>
            )}
          </aside>
        )}
      </div>

      {notice && <div className="db-notice">{notice}</div>}
    </section>
  );
};
