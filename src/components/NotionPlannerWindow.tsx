import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  CheckCircle2,
  Clock,
  ExternalLink,
  FileUp,
  History,
  Image as ImageIcon,
  Plus,
  RefreshCw,
  Send,
  Settings,
  ShieldCheck,
  Trash2,
  X,
} from 'lucide-react';
import { createDefaultFolderWindowState, useWindowManager } from '../context/WindowManagerContext';
import { useDraggableWindow } from '../hooks/useDraggableWindow';
import { useResizableWindow } from '../hooks/useResizableWindow';
import { CyberFrameFooter, CyberFrameOrnaments, CyberWindowControls } from './CyberWindowFrame';
import { OSIcon } from './OSIconV4';
import { NotionSchedulePane } from './NotionSchedulePane';
import {
  fileToBase64,
  notionApi,
  type NotionConnectionStatusDto,
  type NotionDatabaseInspectDto,
  type NotionScheduledJobDto,
  type NotionSettingsDto,
  type NotionTargetPageDto,
  type NotionUploadFilePayload,
  type NotionUploadHistoryDto,
} from '../utils/notionClient';

const NOTION_PLANNER_STYLES = `
.notion-planner-window {
  position: fixed;
  pointer-events: auto;
  display: flex;
  flex-direction: column;
  min-width: min(760px, calc(100vw - 12px));
  min-height: min(460px, calc(100dvh - 64px));
  max-width: calc(100vw - 12px);
  max-height: calc(100dvh - 64px);
  border: 1px solid #cb7efa;
  border-radius: 10px;
  background: radial-gradient(circle at 88% 12%, rgba(217, 70, 239, 0.14), transparent 36%),
              radial-gradient(circle at 12% 90%, rgba(0, 243, 255, 0.11), transparent 40%),
              #12082b;
  color: #f8e9ff;
  box-shadow: 0 0 24px rgba(156, 75, 246, 0.35);
  overflow: hidden;
  font-family: 'Noto Sans KR', system-ui, sans-serif;
  --frame-accent: #f19bff;
  --frame-secondary: #6ef0ff;
}
.np-titlebar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  padding: 6px 10px;
  border-bottom: 1px solid rgba(203, 126, 250, 0.28);
  background: rgba(18, 8, 43, 0.92);
  flex-shrink: 0;
  cursor: grab;
  user-select: none;
}
.np-titlebar:active { cursor: grabbing; }
.np-title-left {
  display: flex;
  align-items: center;
  gap: 8px;
  min-width: 0;
}
.np-title-left > .os-icon-glyph {
  width: 26px;
  height: 26px;
}
.np-title-text {
  font-size: 13px;
  font-weight: 700;
  letter-spacing: 0.04em;
  color: #fae8ff;
  white-space: nowrap;
}
.np-conn-pill {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  padding: 2px 8px;
  border-radius: 999px;
  font-size: 11px;
  border: 1px solid rgba(203, 126, 250, 0.3);
  background: rgba(10, 5, 24, 0.6);
  color: #d8c8f0;
}
.np-conn-dot {
  width: 7px;
  height: 7px;
  border-radius: 50%;
}
.np-conn-dot.is-ok { background: #4ade80; box-shadow: 0 0 6px #4ade80; }
.np-conn-dot.is-warn { background: #fbbf24; box-shadow: 0 0 6px #fbbf24; }
.np-conn-dot.is-off { background: #94a3b8; }

/* Strict 70:30 independent split */
.np-split-body {
  flex: 1;
  min-height: 0;
  display: grid;
  grid-template-columns: minmax(0, 7fr) minmax(0, 3fr);
  overflow: hidden;
}
.np-left-pane, .np-right-pane {
  display: flex;
  flex-direction: column;
  min-width: 0;
  min-height: 0;
  overflow: hidden;
  position: relative;
}
.np-left-pane {
  border-right: 1px solid rgba(203, 126, 250, 0.3);
}
.np-pane-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 6px;
  padding: 6px 8px;
  border-bottom: 1px solid rgba(203, 126, 250, 0.22);
  background: rgba(15, 7, 36, 0.85);
  flex-shrink: 0;
}
.np-view-tabs {
  display: flex;
  align-items: center;
  gap: 4px;
  overflow-x: auto;
  min-width: 0;
}
.np-tab-btn {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  padding: 5px 10px;
  border-radius: 6px;
  border: 1px solid rgba(203, 126, 250, 0.28);
  background: rgba(25, 13, 56, 0.7);
  color: #d7c5ef;
  font-size: 12px;
  font-weight: 600;
  white-space: nowrap;
  cursor: pointer;
  transition: all 0.15s ease;
}
.np-tab-btn:hover {
  border-color: rgba(110, 240, 255, 0.65);
  color: #fff;
}
.np-tab-btn.is-active {
  background: linear-gradient(135deg, rgba(217, 70, 239, 0.35), rgba(0, 243, 255, 0.24));
  border-color: #6ef0ff;
  color: #fff;
  box-shadow: 0 0 10px rgba(110, 240, 255, 0.25);
}
.np-header-actions {
  display: flex;
  align-items: center;
  gap: 4px;
  flex-shrink: 0;
}
.np-icon-btn, .np-mini-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 4px;
  padding: 4px 8px;
  border-radius: 6px;
  border: 1px solid rgba(203, 126, 250, 0.3);
  background: rgba(24, 12, 54, 0.8);
  color: #e9d8ff;
  font-size: 11px;
  font-weight: 600;
  cursor: pointer;
  white-space: nowrap;
}
.np-icon-btn { padding: 5px; }
.np-icon-btn:hover, .np-mini-btn:hover {
  border-color: #6ef0ff;
  color: #fff;
}
.np-mini-btn.is-accent {
  background: linear-gradient(135deg, rgba(217, 70, 239, 0.42), rgba(110, 240, 255, 0.28));
  border-color: #f19bff;
  color: #fff;
}
.np-mini-btn:disabled, .np-icon-btn:disabled {
  opacity: 0.5;
  cursor: not-allowed;
}
.np-notion-stage {
  flex: 1;
  min-height: 0;
  position: relative;
  background: #0d0720;
  overflow: hidden;
}
.np-webview-placeholder {
  width: 100%;
  height: 100%;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 10px;
  padding: 20px;
  text-align: center;
  color: #cbb8e8;
  font-size: 12px;
}
.np-drawer {
  position: absolute;
  inset: 0;
  z-index: 20;
  background: rgba(16, 8, 38, 0.98);
  display: flex;
  flex-direction: column;
  overflow: hidden;
}
.np-drawer-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 8px 12px;
  border-bottom: 1px solid rgba(203, 126, 250, 0.28);
  font-size: 13px;
  font-weight: 700;
}
.np-drawer-body {
  flex: 1;
  min-height: 0;
  overflow-y: auto;
  padding: 12px;
  display: flex;
  flex-direction: column;
  gap: 10px;
}
.np-field {
  display: flex;
  flex-direction: column;
  gap: 4px;
  font-size: 12px;
}
.np-field label {
  color: #d8c2f8;
  font-weight: 600;
  font-size: 11px;
}
.np-field input, .np-field textarea, .np-field select {
  background: rgba(10, 5, 24, 0.85);
  border: 1px solid rgba(203, 126, 250, 0.35);
  border-radius: 6px;
  padding: 6px 8px;
  color: #fff;
  font-size: 12px;
  outline: none;
}
.np-field input:focus, .np-field textarea:focus, .np-field select:focus {
  border-color: #6ef0ff;
}
.np-row-2 {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 8px;
}
.np-chip-list {
  display: flex;
  flex-wrap: wrap;
  gap: 5px;
}
.np-chip {
  padding: 3px 9px;
  border-radius: 999px;
  border: 1px solid rgba(203, 126, 250, 0.35);
  background: rgba(25, 13, 56, 0.7);
  color: #dfc8ff;
  font-size: 11px;
  cursor: pointer;
}
.np-chip.is-selected {
  border-color: #6ef0ff;
  background: rgba(110, 240, 255, 0.2);
  color: #fff;
}
.np-file-box {
  border: 1px dashed rgba(203, 126, 250, 0.45);
  border-radius: 8px;
  padding: 8px 10px;
  background: rgba(12, 6, 28, 0.65);
  display: flex;
  flex-direction: column;
  gap: 6px;
}
.np-file-item {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 6px;
  font-size: 11px;
  padding: 3px 6px;
  border-radius: 5px;
  background: rgba(203, 126, 250, 0.12);
}
.np-info-box {
  padding: 8px 10px;
  border-radius: 7px;
  border: 1px solid rgba(110, 240, 255, 0.32);
  background: rgba(110, 240, 255, 0.08);
  font-size: 11px;
  color: #d6f7ff;
  line-height: 1.45;
}
.np-inline-alert {
  display: flex;
  align-items: center;
  gap: 6px;
  padding: 6px 10px;
  background: rgba(251, 113, 133, 0.16);
  border-bottom: 1px solid rgba(251, 113, 133, 0.4);
  color: #fecdd3;
  font-size: 11px;
}
.np-inline-alert > span { flex: 1; }
.np-inline-alert > button { background: none; border: none; color: inherit; cursor: pointer; }
.np-inline-ok {
  display: flex;
  align-items: center;
  gap: 6px;
  padding: 7px 10px;
  border-radius: 6px;
  background: rgba(74, 222, 128, 0.14);
  border: 1px solid rgba(74, 222, 128, 0.4);
  color: #bbf7d0;
  font-size: 11px;
}

/* Right 30% Calendar & Synced Schedule List */
.np-sync-badge {
  font-size: 10px;
  color: #9ceeff;
  padding: 2px 6px;
  border-radius: 999px;
  background: rgba(110, 240, 255, 0.12);
  border: 1px solid rgba(110, 240, 255, 0.3);
  max-width: 150px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.np-calendar-full {
  flex: 1;
  min-height: 0;
  display: flex;
  flex-direction: column;
  padding: 8px;
  gap: 6px;
  overflow: hidden;
}
.np-month-nav {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}
.np-month-label {
  font-size: 14px;
  font-weight: 700;
  color: #fae8ff;
}
.np-weekdays {
  display: grid;
  grid-template-columns: repeat(7, minmax(0, 1fr));
  gap: 3px;
  text-align: center;
  font-size: 11px;
  color: #c2addf;
}
.np-weekday.is-sun { color: #fb7185; }
.np-weekday.is-sat { color: #6ef0ff; }
.np-cal-grid {
  flex: 1;
  min-height: 0;
  display: grid;
  grid-template-columns: repeat(7, minmax(0, 1fr));
  grid-auto-rows: minmax(38px, 1fr);
  gap: 4px;
}
.np-cal-cell {
  min-width: 0;
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  justify-content: space-between;
  padding: 4px 5px;
  border-radius: 7px;
  border: 1px solid rgba(203, 126, 250, 0.18);
  background: rgba(20, 10, 44, 0.65);
  color: #f3e8ff;
  cursor: pointer;
  min-height: 0;
}
.np-cal-cell.is-empty {
  background: transparent;
  border-color: transparent;
  cursor: default;
}
.np-cal-cell:not(.is-empty):hover {
  border-color: rgba(110, 240, 255, 0.65);
}
.np-cal-cell.is-today {
  border-color: rgba(241, 155, 255, 0.75);
}
.np-cal-cell.is-selected {
  background: linear-gradient(135deg, rgba(217, 70, 239, 0.34), rgba(0, 243, 255, 0.22));
  border-color: #6ef0ff;
}
.np-cal-day { font-size: 11px; font-weight: 700; }
.np-cal-dots {
  display: flex;
  flex-wrap: wrap;
  gap: 3px;
}
.np-dot {
  font-size: 9px;
  font-weight: 700;
  padding: 0 4px;
  border-radius: 999px;
  line-height: 14px;
}
.np-dot-diary { background: rgba(241, 155, 255, 0.28); color: #f5d0fe; }
.np-dot-notion { background: rgba(110, 240, 255, 0.24); color: #a5f3fc; }
.np-dot.is-done { background: rgba(148, 163, 184, 0.18); color: #94a3b8; }
.np-cal-preview-item.is-done { text-decoration: line-through; filter: grayscale(1); opacity: 0.55; }
.np-schedule-card.is-done { filter: grayscale(0.85); opacity: 0.65; }
.np-schedule-card.is-done .np-card-title { text-decoration: line-through; }

.np-selected-day-bar {
  border-top: 1px solid rgba(203, 126, 250, 0.25);
  padding-top: 7px;
  display: flex;
  flex-direction: column;
  gap: 6px;
  flex-shrink: 0;
}
.np-selected-day-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 6px;
  font-size: 12px;
}
.np-selected-day-counts {
  display: flex;
  align-items: center;
  gap: 8px;
  font-size: 11px;
  color: #cbb8e8;
}
.np-quick-diary-form {
  display: grid;
  grid-template-columns: 76px 86px 1fr auto;
  gap: 4px;
}
.np-quick-diary-form input, .np-quick-diary-form select {
  background: rgba(10, 5, 24, 0.85);
  border: 1px solid rgba(203, 126, 250, 0.3);
  border-radius: 5px;
  padding: 4px 6px;
  color: #fff;
  font-size: 11px;
}
.np-selected-day-items {
  display: flex;
  flex-wrap: wrap;
  gap: 5px;
  max-height: 62px;
  overflow-y: auto;
}
.np-day-chip {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  padding: 2px 7px;
  border-radius: 999px;
  background: rgba(203, 126, 250, 0.16);
  border: 1px solid rgba(203, 126, 250, 0.3);
  font-size: 11px;
}
.np-check-btn, .np-del-btn {
  background: none;
  border: none;
  color: #e2ccf9;
  cursor: pointer;
  padding: 0;
  display: inline-flex;
  align-items: center;
}
.np-synced-list-full {
  flex: 1;
  min-height: 0;
  overflow-y: auto;
  padding: 10px;
  display: flex;
  flex-direction: column;
  gap: 10px;
}
.np-empty-state {
  flex: 1;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 10px;
  color: #bba6db;
  font-size: 12px;
}
.np-cal-cell-head {
  width: 100%;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 3px;
}
.np-cal-previews {
  width: 100%;
  display: flex;
  flex-direction: column;
  gap: 2px;
  overflow: hidden;
}
.np-cal-preview-item {
  font-size: 9px;
  color: #e9d5ff;
  background: rgba(203, 126, 250, 0.16);
  border-radius: 3px;
  padding: 1px 3px;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
  text-align: left;
}
.np-date-group {
  flex-shrink: 0;
  border: 1px solid rgba(203, 126, 250, 0.25);
  border-radius: 8px;
  background: rgba(18, 9, 40, 0.72);
}
.np-date-group-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 6px 10px;
  background: rgba(203, 126, 250, 0.12);
  border-bottom: 1px solid rgba(203, 126, 250, 0.18);
}
.np-date-group-title {
  font-size: 12px;
  font-weight: 700;
  color: #f5d0fe;
}
.np-date-group-body {
  padding: 7px;
  display: flex;
  flex-direction: column;
  gap: 6px;
}
.np-schedule-card {
  display: flex;
  align-items: flex-start;
  gap: 8px;
  padding: 7px 9px;
  border-radius: 7px;
  border: 1px solid rgba(203, 126, 250, 0.2);
  background: rgba(12, 6, 28, 0.75);
}
.np-schedule-card.is-notion {
  border-color: rgba(110, 240, 255, 0.3);
}
.np-card-main {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 3px;
}
.np-card-top {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 5px;
}
.np-pill {
  font-size: 10px;
  font-weight: 700;
  padding: 1px 6px;
  border-radius: 999px;
  border: 1px solid rgba(203, 126, 250, 0.35);
}
.np-pill.is-target {
  color: #f5d0fe;
  background: rgba(217, 70, 239, 0.15);
}
.np-card-time {
  display: inline-flex;
  align-items: center;
  gap: 3px;
  font-size: 10px;
  color: #b7a3d8;
}
.np-card-title {
  font-size: 12px;
  font-weight: 700;
  color: #fff;
}
.np-card-desc {
  font-size: 11px;
  color: #c9b7e6;
  white-space: pre-wrap;
}
.np-card-files {
  font-size: 10px;
  color: #9ceeff;
}
.np-card-error {
  display: flex;
  align-items: center;
  gap: 4px;
  font-size: 11px;
  color: #fda4af;
}
.np-card-actions {
  display: flex;
  align-items: center;
  gap: 4px;
}
.np-edit-job-box {
  display: flex;
  flex-direction: column;
  gap: 5px;
  margin-top: 4px;
}
.np-edit-job-box input {
  background: rgba(10, 5, 24, 0.9);
  border: 1px solid rgba(110, 240, 255, 0.45);
  border-radius: 5px;
  padding: 4px 6px;
  color: #fff;
  font-size: 11px;
}
.np-edit-job-actions {
  display: flex;
  gap: 5px;
}
.np-history-item {
  padding: 8px 10px;
  border-radius: 7px;
  border: 1px solid rgba(203, 126, 250, 0.25);
  background: rgba(10, 5, 24, 0.72);
  font-size: 11px;
  display: flex;
  flex-direction: column;
  gap: 3px;
}
`;

type LeftDrawerMode = 'none' | 'compose' | 'history' | 'settings' | 'add_target';

export const NotionPlannerWindow: React.FC = () => {
  const {
    windows,
    closeWindow,
    minimizeWindow,
    toggleMaximizeWindow,
    bringToFront,
    getZIndex,
    isWindowFocused,
  } = useWindowManager();

  const ref = useRef<HTMLElement>(null);
  const webViewStageRef = useRef<HTMLDivElement>(null);

  const state =
    windows.notion_planner ||
    createDefaultFolderWindowState('notion_planner', '노션 · 일정');
  const drag = useDraggableWindow('notion_planner', ref);
  const resize = useResizableWindow('notion_planner', ref, { width: 760, height: 460 });
  const focused = isWindowFocused('notion_planner');

  // Left 50% Notion state
  const [targets, setTargets] = useState<NotionTargetPageDto[]>([]);
  const [activeTargetId, setActiveTargetId] = useState<string>('target-memories');
  const [drawer, setDrawer] = useState<LeftDrawerMode>('none');
  const [connStatus, setConnStatus] = useState<NotionConnectionStatusDto | null>(null);
  const [settings, setSettings] = useState<NotionSettingsDto>({
    overduePolicy: 'auto_run',
    requireApprovalForAiWrite: true,
  });

  // Schedules & History
  const [scheduledJobs, setScheduledJobs] = useState<NotionScheduledJobDto[]>([]);
  const [history, setHistory] = useState<NotionUploadHistoryDto[]>([]);

  // Compose / Schedule drawer state
  const [composeMode, setComposeMode] = useState<'now' | 'schedule'>('now');
  const [composeTargetId, setComposeTargetId] = useState<string>('target-memories');
  const [targetSchema, setTargetSchema] = useState<NotionDatabaseInspectDto | null>(null);
  const [schemaLoading, setSchemaLoading] = useState(false);
  const [selectedDataSourceId, setSelectedDataSourceId] = useState<string>('');
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [entryDate, setEntryDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [scheduledForLocal, setScheduledForLocal] = useState(() => {
    const d = new Date(Date.now() + 60 * 60 * 1000);
    const pad = (n: number) => String(n).padStart(2, '0');
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
  });
  const [selectedTags, setSelectedTags] = useState<string[]>([]);
  const [extraProps, setExtraProps] = useState<Record<string, string>>({});
  const [previewImages, setPreviewImages] = useState<File[]>([]);
  const [textureFiles, setTextureFiles] = useState<File[]>([]);
  const [submitting, setSubmitting] = useState(false);
  const [composeError, setComposeError] = useState<string | null>(null);
  const [composeSuccess, setComposeSuccess] = useState<string | null>(null);

  // Settings drawer state
  const [tokenInput, setTokenInput] = useState('');
  const [tokenBusy, setTokenBusy] = useState(false);
  const [settingsNotice, setSettingsNotice] = useState<string | null>(null);

  // Add custom target drawer state
  const [newTargetLabel, setNewTargetLabel] = useState('');
  const [newTargetUrl, setNewTargetUrl] = useState('');
  const [targetNotice, setTargetNotice] = useState<string | null>(null);

  const activeTarget = useMemo(
    () => targets.find((t) => t.id === activeTargetId) || targets[0] || null,
    [targets, activeTargetId]
  );

  const activeDataSource = useMemo(() => {
    if (!targetSchema) return null;
    return (
      targetSchema.dataSources.find((ds) => ds.id === selectedDataSourceId) ||
      targetSchema.dataSources[0] ||
      null
    );
  }, [targetSchema, selectedDataSourceId]);

  const loadInitialData = useCallback(async () => {
    try {
      const [tRes, jRes, tokRes] = await Promise.all([
        notionApi.listTargets(),
        notionApi.listSchedules(),
        notionApi.getTokenStatus(),
      ]);
      setTargets(tRes.targets);
      setScheduledJobs(jRes.jobs);
      setSettings(tokRes.settings);
      if (tokRes.status.configured) {
        notionApi
          .checkConnection()
          .then((res) => setConnStatus(res.status))
          .catch(() => {});
      } else {
        setConnStatus({
          configured: false,
          connected: false,
          storage: 'windows-dpapi',
          planFileLimitNote: 'Notion Free 요금제: 파일당 최대 5MB / Plus 이상: 최대 5GB',
          checkedAt: new Date().toISOString(),
        });
      }
    } catch {
      // Initial load best-effort
    }
  }, []);

  const refreshSchedules = useCallback(async () => {
    try {
      const res = await notionApi.listSchedules();
      setScheduledJobs(res.jobs);
    } catch {}
  }, []);

  const refreshHistory = useCallback(async () => {
    try {
      const res = await notionApi.listHistory(60);
      setHistory(res.history);
    } catch {}
  }, []);

  useEffect(() => {
    if (state.isOpen) {
      void loadInitialData();
    }
  }, [state.isOpen, loadInitialData]);

  // Poll scheduled jobs periodically while open so auto-executed status updates live
  useEffect(() => {
    if (!state.isOpen) return;
    const timer = setInterval(() => {
      void refreshSchedules();
    }, 20_000);
    return () => clearInterval(timer);
  }, [state.isOpen, refreshSchedules]);

  // Load live schema (including ALL semesters for 과제물!) whenever compose drawer opens or target changes
  useEffect(() => {
    if (drawer !== 'compose' || !composeTargetId) return;
    let cancelled = false;
    setSchemaLoading(true);
    setTargetSchema(null);
    notionApi
      .inspectTarget(composeTargetId)
      .then((res) => {
        if (cancelled) return;
        setTargetSchema(res.schema);
        const first = res.schema.dataSources[0];
        setSelectedDataSourceId(first?.id || '');
        setExtraProps({});
        setSelectedTags([]);
      })
      .catch(() => {
        if (!cancelled) setTargetSchema(null);
      })
      .finally(() => {
        if (!cancelled) setSchemaLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [drawer, composeTargetId]);

  // Electron Real Notion WebContentsView lifecycle & pixel-accurate bounds sync
  const hasDesktopWebView = Boolean(window.cyberRabbitDesktop?.notionWebView);
  const shouldShowWebView =
    hasDesktopWebView &&
    state.isOpen &&
    !state.isMinimized &&
    focused &&
    drawer === 'none' &&
    Boolean(activeTarget?.url);

  const syncWebViewBounds = useCallback(() => {
    const bridge = window.cyberRabbitDesktop?.notionWebView;
    const el = webViewStageRef.current;
    if (!bridge || !el || !shouldShowWebView) return;
    const rect = el.getBoundingClientRect();
    if (rect.width < 10 || rect.height < 10) return;
    void bridge.setBounds({
      x: Math.round(rect.left),
      y: Math.round(rect.top),
      width: Math.round(rect.width),
      height: Math.round(rect.height),
    });
  }, [shouldShowWebView]);

  useEffect(() => {
    const bridge = window.cyberRabbitDesktop?.notionWebView;
    if (!bridge) return;

    if (!state.isOpen) {
      void bridge.close();
      return;
    }

    if (!shouldShowWebView || !activeTarget?.url) {
      void bridge.setVisible(false);
      return;
    }

    const el = webViewStageRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    void bridge.open({
      url: activeTarget.url,
      bounds: {
        x: Math.round(rect.left),
        y: Math.round(rect.top),
        width: Math.max(10, Math.round(rect.width)),
        height: Math.max(10, Math.round(rect.height)),
      },
    });
  }, [state.isOpen, shouldShowWebView, activeTarget?.url]);

  useEffect(() => {
    if (!shouldShowWebView) return;
    const el = webViewStageRef.current;
    if (!el) return;
    const observer = new ResizeObserver(() => syncWebViewBounds());
    observer.observe(el);
    window.addEventListener('resize', syncWebViewBounds);
    const raf = requestAnimationFrame(syncWebViewBounds);
    return () => {
      cancelAnimationFrame(raf);
      observer.disconnect();
      window.removeEventListener('resize', syncWebViewBounds);
    };
  }, [
    shouldShowWebView,
    syncWebViewBounds,
    state.position.x,
    state.position.y,
    state.size.width,
    state.size.height,
    state.isMaximized,
    focused,
  ]);

  useEffect(() => {
    return () => {
      void window.cyberRabbitDesktop?.notionWebView?.close();
    };
  }, []);

  if (!state.isOpen || state.isMinimized) return null;

  const openComposeForDate = (dateKey?: string) => {
    setComposeTargetId(activeTarget?.id || 'target-memories');
    setComposeError(null);
    setComposeSuccess(null);
    if (dateKey) {
      setComposeMode('schedule');
      setEntryDate(dateKey);
      setScheduledForLocal(`${dateKey}T09:00`);
    } else {
      setComposeMode('now');
    }
    setDrawer('compose');
  };

  const handleSubmitCompose = async (e: React.FormEvent) => {
    e.preventDefault();
    setComposeError(null);
    setComposeSuccess(null);
    if (!title.trim()) {
      setComposeError('제목을 입력해 주세요.');
      return;
    }

    setSubmitting(true);
    try {
      const encodedImages: NotionUploadFilePayload[] = await Promise.all(
        previewImages.map(async (file) => ({
          fileName: file.name,
          mimeType: file.type || undefined,
          dataBase64: await fileToBase64(file),
          role: 'preview_image',
        }))
      );
      const encodedTextures: NotionUploadFilePayload[] = await Promise.all(
        textureFiles.map(async (file) => ({
          fileName: file.name,
          mimeType: file.type || undefined,
          dataBase64: await fileToBase64(file),
          role: 'texture_file',
        }))
      );

      const cleanProps: Record<string, unknown> = {};
      for (const [k, v] of Object.entries(extraProps)) {
        if (v !== '') cleanProps[k] = v;
      }

      if (composeMode === 'schedule') {
        const scheduledIso = new Date(scheduledForLocal).toISOString();
        await notionApi.createSchedule({
          targetId: composeTargetId,
          dataSourceId: selectedDataSourceId || undefined,
          dataSourceName: activeDataSource?.name,
          title: title.trim(),
          description: description || undefined,
          date: entryDate || undefined,
          tags: selectedTags.length > 0 ? selectedTags : undefined,
          properties: Object.keys(cleanProps).length > 0 ? cleanProps : undefined,
          previewImages: encodedImages,
          textureFiles: encodedTextures,
          scheduledFor: scheduledIso,
        });
        setComposeSuccess('예약 업로드가 등록되었습니다. 오른쪽 일정 관리에서 확인할 수 있습니다.');
        await refreshSchedules();
      } else {
        await notionApi.createEntry({
          targetId: composeTargetId,
          dataSourceId: selectedDataSourceId || undefined,
          title: title.trim(),
          description: description || undefined,
          date: entryDate || undefined,
          tags: selectedTags.length > 0 ? selectedTags : undefined,
          properties: Object.keys(cleanProps).length > 0 ? cleanProps : undefined,
          previewImages: encodedImages,
          textureFiles: encodedTextures,
        });
        setComposeSuccess('노션에 정상 등록되었습니다.');
        void window.cyberRabbitDesktop?.notionWebView?.navigate('reload');
      }

      setTitle('');
      setDescription('');
      setPreviewImages([]);
      setTextureFiles([]);
      setSelectedTags([]);
      setExtraProps({});
    } catch (err) {
      setComposeError(err instanceof Error ? err.message : '등록 중 오류가 발생했습니다.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleSaveToken = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!tokenInput.trim()) return;
    setTokenBusy(true);
    setSettingsNotice(null);
    try {
      const res = await notionApi.saveToken(tokenInput.trim());
      setTokenInput('');
      setConnStatus(res.connection);
      setSettingsNotice(
        res.connection.connected
          ? `Windows DPAPI 암호화 저장 및 연결 완료 (${res.connection.botName || 'Notion'})`
          : `토큰이 암호화 저장되었으나 연결 확인 실패: ${res.connection.error || ''}`
      );
    } catch (err) {
      setSettingsNotice(err instanceof Error ? err.message : '토큰 저장 실패');
    } finally {
      setTokenBusy(false);
    }
  };

  const handleCheckConnection = async () => {
    setTokenBusy(true);
    setSettingsNotice(null);
    try {
      const res = await notionApi.checkConnection();
      setConnStatus(res.status);
      setSettings(res.settings);
      setSettingsNotice(
        res.status.connected
          ? `연결 정상 (${res.status.botName || 'Notion'})`
          : `연결 실패: ${res.status.error || '토큰을 확인해 주세요.'}`
      );
    } catch (err) {
      setSettingsNotice(err instanceof Error ? err.message : '연결 확인 실패');
    } finally {
      setTokenBusy(false);
    }
  };

  const handleClearToken = async () => {
    setTokenBusy(true);
    try {
      await notionApi.clearToken();
      setConnStatus({
        configured: false,
        connected: false,
        storage: 'windows-dpapi',
        planFileLimitNote: 'Notion Free 요금제: 파일당 최대 5MB / Plus 이상: 최대 5GB',
        checkedAt: new Date().toISOString(),
      });
      setSettingsNotice('저장된 Notion 토큰을 삭제했습니다.');
    } finally {
      setTokenBusy(false);
    }
  };

  const handleAddTarget = async (e: React.FormEvent) => {
    e.preventDefault();
    setTargetNotice(null);
    try {
      const res = await notionApi.addTarget(newTargetLabel, newTargetUrl);
      setTargets((prev) => [...prev, res.target]);
      setActiveTargetId(res.target.id);
      setNewTargetLabel('');
      setNewTargetUrl('');
      setDrawer('none');
    } catch (err) {
      setTargetNotice(err instanceof Error ? err.message : '페이지 추가 실패');
    }
  };

  const handleRemoveTarget = async (id: string) => {
    try {
      await notionApi.removeTarget(id);
      setTargets((prev) => prev.filter((t) => t.id !== id));
      if (activeTargetId === id) setActiveTargetId('target-memories');
    } catch {}
  };

  const bottomClearance = 56;
  const maxWindowHeight = `calc(100dvh - ${bottomClearance + 10}px)`;

  return (
    <section
      ref={ref}
      data-window-id="notion_planner"
      role="dialog"
      aria-label="노션 · 일정"
      onPointerDownCapture={() => bringToFront('notion_planner')}
      className="notion-planner-window"
      style={{
        ...drag.windowStyle,
        left: state.isMaximized ? 6 : state.position.x,
        top: state.isMaximized ? 6 : state.position.y,
        width: state.isMaximized ? 'auto' : state.size.width,
        height: state.isMaximized ? 'auto' : state.size.height,
        right: state.isMaximized ? 6 : undefined,
        bottom: state.isMaximized ? bottomClearance : undefined,
        maxHeight: state.isMaximized ? 'none' : maxWindowHeight,
        zIndex: getZIndex('notion_planner'),
      }}
    >
      <style>{NOTION_PLANNER_STYLES}</style>
      <CyberFrameOrnaments kind="archive" />

      {/* Titlebar */}
      <header {...drag.titleBarProps} className={`np-titlebar ${drag.titleBarProps.className || ""}`.trim()}>
        <div className="np-title-left">
          <OSIcon kind="diary" />
          <span className="np-title-text">노션 · 일정 관리 공간</span>
          <span className="np-conn-pill" title={connStatus?.error || 'Notion API 상태'}>
            <span
              className={`np-conn-dot ${
                connStatus?.connected
                  ? 'is-ok'
                  : connStatus?.configured
                    ? 'is-warn'
                    : 'is-off'
              }`}
            />
            <span>
              {connStatus?.connected
                ? 'Notion API 연결됨'
                : connStatus?.configured
                  ? '토큰 확인 필요'
                  : 'API 미설정'}
            </span>
          </span>
        </div>
        <div onPointerDown={(e) => e.stopPropagation()}>
          <CyberWindowControls
            windowId="notion_planner"
            windowLabel="노션 · 일정"
            onClose={() => closeWindow('notion_planner')}
          />
        </div>
      </header>

      {/* 70:30 Independent Split Body */}
      <div className="np-split-body">
        {/* LEFT 70%: Real Notion Page + OS Common Upload/Schedule/Settings Drawers */}
        <div className="np-left-pane">
          <div className="np-pane-header">
            <div className="np-view-tabs" role="tablist" aria-label="노션 페이지 전환">
              {targets.map((target) => (
                <button
                  key={target.id}
                  type="button"
                  role="tab"
                  aria-selected={activeTarget?.id === target.id}
                  className={`np-tab-btn ${activeTarget?.id === target.id ? 'is-active' : ''}`}
                  onClick={() => {
                    setActiveTargetId(target.id);
                    if (drawer !== 'none') setDrawer('none');
                  }}
                >
                  <span>{target.label}</span>
                  {!target.builtIn && (
                    <span
                      role="button"
                      tabIndex={0}
                      title="연동 목록에서 제거"
                      onClick={(e) => {
                        e.stopPropagation();
                        void handleRemoveTarget(target.id);
                      }}
                    >
                      <X size={11} />
                    </span>
                  )}
                </button>
              ))}
              <button
                type="button"
                className="np-icon-btn"
                title="연동 노션 페이지 추가"
                onClick={() => setDrawer(drawer === 'add_target' ? 'none' : 'add_target')}
              >
                <Plus size={13} />
              </button>
            </div>

            <div className="np-header-actions">
              {hasDesktopWebView && (
                <>
                  <button
                    type="button"
                    className="np-icon-btn"
                    title="뒤로"
                    onClick={() => void window.cyberRabbitDesktop?.notionWebView?.navigate('back')}
                  >
                    <ArrowLeft size={13} />
                  </button>
                  <button
                    type="button"
                    className="np-icon-btn"
                    title="노션 페이지 새로고침"
                    onClick={() => void window.cyberRabbitDesktop?.notionWebView?.navigate('reload')}
                  >
                    <RefreshCw size={13} />
                  </button>
                </>
              )}
              <button
                type="button"
                className="np-mini-btn is-accent"
                onClick={() => (drawer === 'compose' ? setDrawer('none') : openComposeForDate())}
              >
                <FileUp size={12} /> 등록/예약
              </button>
              <button
                type="button"
                className="np-icon-btn"
                title="업로드 이력"
                onClick={() => {
                  if (drawer === 'history') {
                    setDrawer('none');
                  } else {
                    void refreshHistory();
                    setDrawer('history');
                  }
                }}
              >
                <History size={13} />
              </button>
              <button
                type="button"
                className="np-icon-btn"
                title="노션 API 설정 (Windows DPAPI)"
                onClick={() => setDrawer(drawer === 'settings' ? 'none' : 'settings')}
              >
                <Settings size={13} />
              </button>
            </div>
          </div>

          <div className="np-notion-stage" ref={webViewStageRef}>
            {/* Real Notion Page Host (Electron WebContentsView overlays this exact rect) */}
            {!hasDesktopWebView && (
              <div className="np-webview-placeholder">
                <p>
                  <strong>{activeTarget?.label || '노션 페이지'}</strong>
                </p>
                <p>
                  Windows 설치 앱(Electron) 실행 시 이 왼쪽 70% 영역에 실제 노션 페이지가 그대로
                  표시됩니다.
                </p>
                {activeTarget?.url && (
                  <a
                    href={activeTarget.url}
                    target="_blank"
                    rel="noreferrer"
                    className="np-mini-btn is-accent"
                  >
                    <ExternalLink size={12} /> 새 창에서 실제 노션 열기
                  </a>
                )}
              </div>
            )}

            {/* Drawer: Compose / Schedule Upload */}
            {drawer === 'compose' && (
              <div className="np-drawer">
                <div className="np-drawer-head">
                  <span>노션 글·이미지·텍스처 등록 / 예약 업로드</span>
                  <button type="button" className="np-icon-btn" onClick={() => setDrawer('none')}>
                    <X size={14} />
                  </button>
                </div>
                <form className="np-drawer-body" onSubmit={handleSubmitCompose}>
                  <div className="np-row-2">
                    <button
                      type="button"
                      className={`np-tab-btn ${composeMode === 'now' ? 'is-active' : ''}`}
                      onClick={() => setComposeMode('now')}
                    >
                      <Send size={12} /> 즉시 등록
                    </button>
                    <button
                      type="button"
                      className={`np-tab-btn ${composeMode === 'schedule' ? 'is-active' : ''}`}
                      onClick={() => setComposeMode('schedule')}
                    >
                      <Clock size={12} /> 날짜 지정 예약 업로드
                    </button>
                  </div>

                  <div className="np-row-2">
                    <div className="np-field">
                      <label>대상 노션 페이지</label>
                      <select
                        value={composeTargetId}
                        onChange={(e) => setComposeTargetId(e.target.value)}
                      >
                        {targets.map((t) => (
                          <option key={t.id} value={t.id}>
                            {t.label}
                          </option>
                        ))}
                      </select>
                    </div>

                    {targetSchema && targetSchema.dataSources.length > 1 && (
                      <div className="np-field">
                        <label>학기 / 데이터 소스 (자동 연동)</label>
                        <select
                          value={selectedDataSourceId}
                          onChange={(e) => setSelectedDataSourceId(e.target.value)}
                        >
                          {targetSchema.dataSources.map((ds) => (
                            <option key={ds.id} value={ds.id}>
                              {ds.name}
                            </option>
                          ))}
                        </select>
                      </div>
                    )}
                  </div>

                  {schemaLoading && (
                    <div className="np-info-box">데이터베이스 속성 및 학기 목록을 불러오는 중...</div>
                  )}

                  <div className="np-field">
                    <label>{activeDataSource?.titlePropertyName || '제목'} *</label>
                    <input
                      type="text"
                      value={title}
                      onChange={(e) => setTitle(e.target.value)}
                      placeholder="사용자가 작성한 제목 그대로 노션에 등록됩니다"
                      required
                    />
                  </div>

                  <div className="np-row-2">
                    <div className="np-field">
                      <label>날짜 속성</label>
                      <input
                        type="date"
                        value={entryDate}
                        onChange={(e) => setEntryDate(e.target.value)}
                      />
                    </div>
                    {composeMode === 'schedule' && (
                      <div className="np-field">
                        <label>예약 업로드 시각 *</label>
                        <input
                          type="datetime-local"
                          value={scheduledForLocal}
                          onChange={(e) => setScheduledForLocal(e.target.value)}
                          required
                        />
                      </div>
                    )}
                  </div>

                  {/* Dynamic live schema properties (tags, status, select) */}
                  {activeDataSource &&
                    Object.values(activeDataSource.properties)
                      .filter(
                        (p) =>
                          !p.readOnly &&
                          (p.type === 'multi_select' || p.type === 'status' || p.type === 'select')
                      )
                      .map((prop) =>
                        prop.type === 'multi_select' ? (
                          <div key={prop.name} className="np-field">
                            <label>{prop.name}</label>
                            <div className="np-chip-list">
                              {(prop.options || []).map((opt) => {
                                const picked = selectedTags.includes(opt.name);
                                return (
                                  <button
                                    key={opt.name}
                                    type="button"
                                    className={`np-chip ${picked ? 'is-selected' : ''}`}
                                    onClick={() =>
                                      setSelectedTags((prev) =>
                                        picked
                                          ? prev.filter((x) => x !== opt.name)
                                          : [...prev, opt.name]
                                      )
                                    }
                                  >
                                    {opt.name}
                                  </button>
                                );
                              })}
                            </div>
                          </div>
                        ) : (
                          <div key={prop.name} className="np-field">
                            <label>{prop.name}</label>
                            <select
                              value={extraProps[prop.name] || ''}
                              onChange={(e) =>
                                setExtraProps((prev) => ({ ...prev, [prop.name]: e.target.value }))
                              }
                            >
                              <option value="">(기본값 유지)</option>
                              {(prop.options || []).map((opt) => (
                                <option key={opt.name} value={opt.name}>
                                  {opt.name}
                                </option>
                              ))}
                            </select>
                          </div>
                        )
                      )}

                  <div className="np-field">
                    <label>본문 설명</label>
                    <textarea
                      rows={3}
                      value={description}
                      onChange={(e) => setDescription(e.target.value)}
                      placeholder="설명 내용을 그대로 유지해 본문에 기록합니다"
                    />
                  </div>

                  {/* Preview Image (TOP) */}
                  <div className="np-file-box">
                    <div className="np-selected-day-head">
                      <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}>
                        <ImageIcon size={13} /> <strong>미리보기 이미지</strong> (본문 최상단 · 갤러리 미리보기)
                      </span>
                      <label className="np-mini-btn" style={{ cursor: 'pointer' }}>
                        이미지 선택
                        <input
                          type="file"
                          accept="image/*"
                          multiple
                          hidden
                          onChange={(e) => {
                            const files = Array.from(e.target.files || []);
                            if (files.length) setPreviewImages((prev) => [...prev, ...files]);
                            e.target.value = '';
                          }}
                        />
                      </label>
                    </div>
                    {previewImages.map((f, idx) => (
                      <div key={`${f.name}-${idx}`} className="np-file-item">
                        <span>
                          {f.name} ({(f.size / 1024 / 1024).toFixed(2)} MB)
                        </span>
                        <button
                          type="button"
                          className="np-del-btn"
                          onClick={() =>
                            setPreviewImages((prev) => prev.filter((_, i) => i !== idx))
                          }
                        >
                          <Trash2 size={12} />
                        </button>
                      </div>
                    ))}
                  </div>

                  {/* Texture & General Files (BELOW IMAGE) */}
                  <div className="np-file-box">
                    <div className="np-selected-day-head">
                      <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}>
                        <FileUp size={13} /> <strong>텍스처 / 첨부 파일</strong> (이미지 아래 배치)
                      </span>
                      <label className="np-mini-btn" style={{ cursor: 'pointer' }}>
                        파일 선택
                        <input
                          type="file"
                          multiple
                          hidden
                          onChange={(e) => {
                            const files = Array.from(e.target.files || []);
                            if (files.length) setTextureFiles((prev) => [...prev, ...files]);
                            e.target.value = '';
                          }}
                        />
                      </label>
                    </div>
                    {textureFiles.map((f, idx) => (
                      <div key={`${f.name}-${idx}`} className="np-file-item">
                        <span>
                          {f.name} ({(f.size / 1024 / 1024).toFixed(2)} MB)
                        </span>
                        <button
                          type="button"
                          className="np-del-btn"
                          onClick={() =>
                            setTextureFiles((prev) => prev.filter((_, i) => i !== idx))
                          }
                        >
                          <Trash2 size={12} />
                        </button>
                      </div>
                    ))}
                  </div>

                  <div className="np-info-box">
                    Notion Free 요금제는 파일당 최대 5MB, 유료 요금제(Plus 이상)는 최대 5GB까지
                    지원됩니다. 유료 AI API를 호출하지 않고 Notion 공식 API로 직접 업로드합니다.
                  </div>

                  {composeError && (
                    <div className="np-inline-alert">
                      <AlertTriangle size={13} />
                      <span>{composeError}</span>
                    </div>
                  )}
                  {composeSuccess && (
                    <div className="np-inline-ok">
                      <CheckCircle2 size={13} />
                      <span>{composeSuccess}</span>
                    </div>
                  )}

                  <button
                    type="submit"
                    className="np-mini-btn is-accent"
                    style={{ padding: '8px 12px', fontSize: 12 }}
                    disabled={submitting}
                  >
                    {submitting
                      ? '처리 중...'
                      : composeMode === 'schedule'
                        ? '예약 업로드 등록'
                        : '노션에 즉시 등록'}
                  </button>
                </form>
              </div>
            )}

            {/* Drawer: Upload History */}
            {drawer === 'history' && (
              <div className="np-drawer">
                <div className="np-drawer-head">
                  <span>업로드 성공 · 실패 이력</span>
                  <div className="np-header-actions">
                    <button
                      type="button"
                      className="np-icon-btn"
                      onClick={() => void refreshHistory()}
                    >
                      <RefreshCw size={12} />
                    </button>
                    <button type="button" className="np-icon-btn" onClick={() => setDrawer('none')}>
                      <X size={14} />
                    </button>
                  </div>
                </div>
                <div className="np-drawer-body">
                  {history.length === 0 ? (
                    <div className="np-empty-state">아직 업로드 이력이 없습니다.</div>
                  ) : (
                    history.map((h) => (
                      <div key={h.id} className="np-history-item">
                        <div className="np-card-top">
                          <span
                            className="np-pill"
                            style={{
                              color: h.ok ? '#4ade80' : '#fb7185',
                              borderColor: h.ok ? '#4ade8066' : '#fb718566',
                            }}
                          >
                            {h.ok ? '성공' : '실패'} · {h.action}
                          </span>
                          {h.targetLabel && <span className="np-pill is-target">{h.targetLabel}</span>}
                          <span className="np-card-time">
                            {new Date(h.createdAt).toLocaleString('ko-KR')}
                          </span>
                        </div>
                        {h.title && <div className="np-card-title">{h.title}</div>}
                        <div className="np-card-time">
                          요청자: {h.requestedBy} · 첨부 {h.fileCount}개
                        </div>
                        {h.errorMessage && <div className="np-card-error">{h.errorMessage}</div>}
                      </div>
                    ))
                  )}
                </div>
              </div>
            )}

            {/* Drawer: Settings (Windows DPAPI Token & Scheduler Policy) */}
            {drawer === 'settings' && (
              <div className="np-drawer">
                <div className="np-drawer-head">
                  <span>노션 API 보안 설정 (Windows DPAPI)</span>
                  <button type="button" className="np-icon-btn" onClick={() => setDrawer('none')}>
                    <X size={14} />
                  </button>
                </div>
                <div className="np-drawer-body">
                  <div className="np-info-box">
                    <div style={{ display: 'flex', alignItems: 'center', gap: 5, marginBottom: 4 }}>
                      <ShieldCheck size={14} />
                      <strong>Windows DPAPI 암호화 저장</strong>
                    </div>
                    Notion Integration Token은 평문 JSON에 저장되지 않으며 Windows 현재 사용자
                    DPAPI로 암호화된 전용 파일(<code>notion-token.dpapi</code>)에만 보관됩니다.
                    개별 AI, 로그, GitHub 및 공개 빌드에는 절대 노출되지 않습니다.
                  </div>

                  <form className="np-field" onSubmit={handleSaveToken}>
                    <label>
                      Notion Integration Token{' '}
                      {connStatus?.maskedToken ? `(현재: ${connStatus.maskedToken})` : '(미등록)'}
                    </label>
                    <input
                      type="password"
                      value={tokenInput}
                      onChange={(e) => setTokenInput(e.target.value)}
                      placeholder="ntn_... 또는 secret_..."
                      autoComplete="off"
                    />
                    <div style={{ display: 'flex', gap: 6, marginTop: 6 }}>
                      <button type="submit" className="np-mini-btn is-accent" disabled={tokenBusy}>
                        암호화 저장 및 연결 테스트
                      </button>
                      <button
                        type="button"
                        className="np-mini-btn"
                        disabled={tokenBusy}
                        onClick={() => void handleCheckConnection()}
                      >
                        연결 확인
                      </button>
                      {connStatus?.configured && (
                        <button
                          type="button"
                          className="np-mini-btn"
                          disabled={tokenBusy}
                          onClick={() => void handleClearToken()}
                        >
                          토큰 삭제
                        </button>
                      )}
                    </div>
                  </form>

                  {settingsNotice && <div className="np-info-box">{settingsNotice}</div>}

                  <div className="np-field">
                    <label>OS/PC 종료 후 지난 예약 작업 처리 방식</label>
                    <select
                      value={settings.overduePolicy}
                      onChange={async (e) => {
                        const res = await notionApi.updateSettings({
                          overduePolicy: e.target.value as 'auto_run' | 'manual_confirm',
                        });
                        setSettings(res.settings);
                      }}
                    >
                      <option value="auto_run">OS 재실행 시 지난 예약 자동 업로드 (권장)</option>
                      <option value="manual_confirm">대기 유지 후 사용자가 수동 실행</option>
                    </select>
                  </div>

                  <div className="np-field">
                    <label style={{ display: 'flex', alignItems: 'center', gap: 6, cursor: 'pointer' }}>
                      <input
                        type="checkbox"
                        checked={settings.requireApprovalForAiWrite}
                        onChange={async (e) => {
                          const res = await notionApi.updateSettings({
                            requireApprovalForAiWrite: e.target.checked,
                          });
                          setSettings(res.settings);
                        }}
                      />
                      <span>중앙통제실 AI의 노션 쓰기·예약 요청 시 기존 승인 규칙 적용</span>
                    </label>
                  </div>
                </div>
              </div>
            )}

            {/* Drawer: Add Custom Notion Page (Extensible Registry) */}
            {drawer === 'add_target' && (
              <div className="np-drawer">
                <div className="np-drawer-head">
                  <span>연동 대상 노션 페이지 추가</span>
                  <button type="button" className="np-icon-btn" onClick={() => setDrawer('none')}>
                    <X size={14} />
                  </button>
                </div>
                <form className="np-drawer-body" onSubmit={handleAddTarget}>
                  <div className="np-info-box">
                    기존 노션 페이지나 데이터베이스 URL을 등록하면 탭과 공통 API 연동 대상에
                    추가됩니다. 노션 페이지를 새로 생성하거나 이동하지 않습니다.
                  </div>
                  <div className="np-field">
                    <label>탭 이름</label>
                    <input
                      type="text"
                      value={newTargetLabel}
                      onChange={(e) => setNewTargetLabel(e.target.value)}
                      placeholder="예: 3D 제작 영감"
                      required
                    />
                  </div>
                  <div className="np-field">
                    <label>노션 페이지 / 데이터베이스 URL</label>
                    <input
                      type="url"
                      value={newTargetUrl}
                      onChange={(e) => setNewTargetUrl(e.target.value)}
                      placeholder="https://app.notion.com/p/..."
                      required
                    />
                  </div>
                  {targetNotice && (
                    <div className="np-inline-alert">
                      <AlertTriangle size={13} />
                      <span>{targetNotice}</span>
                    </div>
                  )}
                  <button type="submit" className="np-mini-btn is-accent">
                    연동 대상 추가
                  </button>
                </form>
              </div>
            )}
          </div>
        </div>

        {/* RIGHT 30%: Existing Diary Synced Calendar ↔ Synced Schedule List */}
        <NotionSchedulePane
          scheduledJobs={scheduledJobs}
          onJobsChanged={() => void refreshSchedules()}
        />
      </div>

      <CyberFrameFooter kind="archive" />
      {!state.isMaximized && resize.resizeHandles}
    </section>
  );
};
