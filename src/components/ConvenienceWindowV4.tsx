import React, {useCallback, useEffect, useMemo, useRef, useState} from 'react';
import {AlertTriangle, ArrowUp, BookOpen, Box, Calendar, ChevronLeft, ChevronRight, Download, ExternalLink, FileText, Folder, FolderInput, FolderOpen, FolderPlus, Globe, HardDrive, Image, MessageCircle, Monitor, Pencil, Play, RefreshCw, RotateCcw, Settings, Smartphone, Sparkles, Trash2, UploadCloud, X} from 'lucide-react';
import {useWindowManager, createDefaultFolderWindowState} from '../context/WindowManagerContext';
import {useDraggableWindow} from '../hooks/useDraggableWindow';
import {useResizableWindow} from '../hooks/useResizableWindow';
import {CyberWindowControls} from './CyberWindowFrame';
import {dropDirectory} from './DesktopTools';
import {
  addHiddenEntryKey,
  clearHiddenEntryKeys,
  deleteBrowserFile,
  deleteDeviceEntry,
  ensureDirectoryReadWritePermission,
  isSameOrDescendantPath,
  listDeviceFolders,
  moveDeviceEntry,
  moveStoredFile,
  readBrowserFiles,
  readDeviceFiles,
  readHiddenEntryKeys,
  saveConvenienceFiles,
  type DeviceFolderTarget,
  type FileRow,
} from '../utils/convenienceFiles';
import {downloadBlob} from '../utils/backup';
import {GoogleDriveBackupPanel} from './GoogleDriveBackupPanelV4';
import {
  clearCachedAccessToken,
  consumeConvenienceDriveRedirectFlag,
  getAccessToken,
  getGoogleAuthSnapshot,
  googleSignIn,
  markDrivePermissionDenied,
  subscribeGoogleAuthToken,
} from '../utils/googleIdentity';
import {
  downloadDriveFileBlob,
  extractDriveFolderIdFromUrl,
  isDrivePermissionDeniedError,
  listDriveDestinationFolders,
  listDriveFolderContents,
  moveDriveItem,
  trashDriveItem,
  type DriveBrowseItem,
  type DriveFolderOption,
} from '../utils/googleDriveBackup';
import {
  APP_SHORTCUT_TARGETS,
  TABLET_APP_PRESETS,
  type TabletPresetIconKey,
  classifyShortcutTarget,
  findMatchingTabletPreset,
  getShortcutSubtitle,
  isValidShortcutTarget,
  launchTabletOrPcShortcut,
} from '../utils/tabletAppLauncher';
import {
  DEFAULT_CONVENIENCE_PC,
  DEFAULT_CONVENIENCE_TABLET,
  DIARY_CATEGORY_META,
  type DiaryCalendarSyncMeta,
  type DiaryEntry,
  buildCalendarHudState,
  formatDateKey,
  getEntriesForDate,
  getMonthScheduleSummary,
  getTodayDateKey,
  normalizeDateKey,
  readConvenienceDriveSync,
  readConvenienceShortcutsSync,
  readDiaryCalendarSyncMetaSync,
  readDiaryEntriesSync,
  saveConvenienceDrive,
  saveConvenienceShortcuts,
  syncDiaryCalendarFromDrive,
} from '../utils/diaryStorage';
const CONVENIENCE_STYLES_V4 = ".convenience-window.conv-reference{position:fixed;display:flex;flex-direction:column;overflow:visible;color:#f8e9ff;z-index:100;container-type:inline-size;min-width:340px;min-height:400px;border:1px solid #cb7efa;border-radius:9px;background:#12082b;box-shadow:0 0 22px #9c4bf655;isolation:isolate;font-family:'Noto Sans KR',system-ui,sans-serif;}\n.conv-ambient-bg{position:absolute;inset:0;border-radius:8px;overflow:hidden;pointer-events:none;z-index:0;background:radial-gradient(ellipse at 86% 18%,rgba(255,112,216,0.38),transparent 46%),radial-gradient(ellipse at 18% 24%,rgba(46,224,255,0.24),transparent 48%),radial-gradient(ellipse at 54% 66%,rgba(164,74,255,0.34),transparent 56%),linear-gradient(180deg,#160c38 0%,#25124f 38%,#34165e 70%,#170b30 100%);}\n.conv-cityscape{position:absolute;left:0;right:0;top:48px;bottom:0;width:100%;height:calc(100% - 48px);opacity:.96;}\n.conv-sakura-glow{position:absolute;top:42px;right:-24px;width:320px;height:240px;border-radius:50%;background:radial-gradient(circle,rgba(255,134,224,0.36),rgba(196,82,238,0.16) 55%,transparent 76%);filter:blur(22px);}\n.conv-sakura-glow-left{position:absolute;bottom:32px;left:-36px;width:280px;height:210px;border-radius:50%;background:radial-gradient(circle,rgba(56,226,255,0.22),rgba(168,78,242,0.12) 55%,transparent 76%);filter:blur(22px);}\n.conv-fg-petals{position:absolute;inset:0;border-radius:8px;overflow:hidden;pointer-events:none;z-index:3;}\n.conv-petal{position:absolute;top:-20px;border-radius:84% 14% 80% 18% / 78% 18% 84% 14%;background:linear-gradient(135deg,#ffe9f8 0%,#ff8ae2 52%,#e445f5 100%);box-shadow:0 0 10px rgba(255,116,220,0.78),0 0 4px rgba(255,214,244,0.65);will-change:transform,opacity;animation:convPetalDrift var(--petal-d,16s) linear var(--petal-delay,0s) infinite;}\n.conv-petal.conv-petal-fg{background:linear-gradient(135deg,#fff0fa 0%,#ff9ce6 56%,#ea5af7 100%);box-shadow:0 0 12px rgba(255,126,224,0.72);}\n@keyframes convPetalDrift{0%{transform:translate3d(0,-24px,0) rotate(0deg);opacity:0;}10%{opacity:var(--petal-o,0.78);}50%{transform:translate3d(var(--petal-x,36px),340px,0) rotate(calc(var(--petal-r,160deg) * 0.5));opacity:var(--petal-o,0.78);}88%{opacity:var(--petal-o,0.62);}100%{transform:translate3d(calc(var(--petal-x,36px) * 1.45),780px,0) rotate(var(--petal-r,160deg));opacity:0;}}\n@keyframes convSpin{from{transform:rotate(0deg);}to{transform:rotate(360deg);}}\n@keyframes convHudPulse{0%{box-shadow:0 0 0 0 rgba(72,229,255,0.55);}60%{box-shadow:0 0 12px 1px rgba(72,229,255,0.34);}100%{box-shadow:0 0 0 0 rgba(72,229,255,0);}}\n@keyframes convDotBlink{0%,100%{opacity:1;}50%{opacity:.38;}}\n.conv-spin{animation:convSpin 0.9s linear infinite;}\n@media (prefers-reduced-motion:reduce){.conv-petal{animation:none;top:auto;opacity:.45;}.conv-spin,.conv-cal-hud[data-pulse='true'],.conv-cal-hud[data-tone='syncing'] .conv-cal-hud-dot{animation:none;}}\n.conv-reference button{cursor:pointer;}.conv-reference button:disabled{cursor:default;opacity:.42;}.conv-reference button:focus-visible,.conv-reference input:focus-visible,.conv-reference select:focus-visible{outline:2px solid #7be7ff;outline-offset:2px;}\n.conv-reference svg{flex-shrink:0;}.conv-sr-only{position:absolute;width:1px;height:1px;overflow:hidden;clip-path:inset(50%);}\n.conv-art-header{position:relative;z-index:1;height:6.6cqw;min-height:58px;max-height:150px;flex-shrink:0;overflow:hidden;border-radius:8px 8px 0 0;cursor:grab;touch-action:none;user-select:none;border-bottom:1px solid #7a49a8;background:#0d091b;}\n.conv-art-header>img{position:absolute;left:0;top:-5.53cqw;max-width:none;width:100%;pointer-events:none;user-select:none;}\n.conv-art-header nav{position:absolute;right:0;top:0;z-index:48;height:auto;min-height:0;width:auto;min-width:0;display:flex;align-items:center;justify-content:flex-end;gap:5px;background:transparent;border:0;border-radius:0;padding:8px 10px 4px;}\n.conv-art-header nav .cyber-window-controls-group .cyber-window-control{background:rgba(16,8,28,0.52);backdrop-filter:blur(6px);-webkit-backdrop-filter:blur(6px);border:1px solid rgba(232,145,248,0.58);color:#f7d5ee;box-shadow:0 2px 8px rgba(8,3,18,0.45),0 0 7px rgba(217,70,239,0.22),inset 0 0 5px rgba(235,161,236,0.14);}\n.conv-art-header nav .cyber-window-controls-group .cyber-window-control:hover{background:rgba(61,29,79,0.72);border-color:#f598ff;color:#ffffff;box-shadow:0 0 10px rgba(235,161,236,0.45),inset 0 0 7px rgba(244,114,182,0.25);}\n.conv-art-header nav .cyber-window-controls-group .cyber-window-control.cyber-window-close{border-color:rgba(232,145,248,0.58);color:#f7d5ee;}\n.conv-art-header nav .cyber-window-controls-group .cyber-window-control.cyber-window-close:hover{background:rgba(154,40,88,0.82);border-color:#ff8fb5;color:#ffffff;box-shadow:0 0 10px rgba(255,143,181,0.5),inset 0 0 7px rgba(255,143,181,0.25);}\n.conv-art-header nav button:not(.cyber-window-control){display:inline-flex;align-items:center;justify-content:center;gap:4px;height:30px;padding:0 8px;border-radius:5px;color:#70e2f8;background:transparent;border:0;font:700 11px 'JetBrains Mono',monospace;}.conv-art-header nav button.conv-save-btn{background:#00ff9d;color:#081611;border:1px solid #7affcb;}.conv-art-header nav button.conv-save-btn:hover{background:#6effc7;}.conv-art-header nav button:not(.conv-save-btn):not(.cyber-window-control):hover{background:#d575ed44;}.conv-art-header nav button:not(.cyber-window-control) svg{width:17px;height:17px;filter:drop-shadow(0 0 4px #00d5ff88);}\n.conv-reference-body{position:relative;z-index:1;flex:1;min-height:0;overflow:auto;display:grid;grid-template-columns:1.15fr 1.45fr 1.08fr;grid-template-rows:1fr .67fr 1fr;grid-template-areas:'programs programs calendar' 'drop files calendar' 'drop files tablet';gap:12px;padding:14px 18px 8px;background:transparent;}\n.conv-reference .conv-panel{position:relative;min-width:0;min-height:0;padding:12px;border:1px solid rgba(176,105,235,0.86);border-radius:4px 15px 4px 15px;background:linear-gradient(125deg,rgba(22,13,44,0.56),rgba(13,10,30,0.54) 70%);backdrop-filter:blur(8px);-webkit-backdrop-filter:blur(8px);box-shadow:inset 0 0 0 1px rgba(190,136,236,0.22),0 4px 18px rgba(8,4,20,0.34),0 0 10px rgba(142,68,214,0.2);}\n.conv-reference .conv-panel:before,.conv-reference .conv-panel:after{content:'';position:absolute;width:34px;height:3px;border-radius:6px;pointer-events:none;}.conv-reference .conv-panel:before{top:0;left:11px;background:linear-gradient(90deg,#e880f1,#923aff);box-shadow:0 0 10px #b651f5;}.conv-reference .conv-panel:after{right:12px;bottom:0;background:#0de1f0;box-shadow:0 0 10px #24cfff;}\n.conv-reference .conv-panel h2{margin:0;display:flex;align-items:center;gap:7px;color:#fbf2ff;font-size:clamp(12px,1.25cqw,22px);font-weight:750;line-height:1.4;text-shadow:0 1px 4px rgba(8,3,20,0.88);}.conv-reference .conv-panel h2 svg{width:18px;height:18px;color:#dab8f8;filter:drop-shadow(0 0 4px rgba(182,110,245,0.5));}\n.conv-reference .conv-programs{grid-area:programs;display:flex;flex-direction:column;gap:14px;}\n.conv-reference .conv-pc-grid{flex:1;min-height:84px;height:auto;display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:10px;}\n.conv-shortcut{position:relative;border:1px solid rgba(35,202,230,0.84);border-radius:4px 13px 4px 13px;box-shadow:inset 0 0 15px rgba(35,179,210,0.16),0 0 13px rgba(22,189,213,0.16);background:linear-gradient(130deg,rgba(12,38,60,0.52),rgba(14,20,44,0.55) 70%);min-height:80px;overflow:hidden;}\n.conv-shortcut-open{display:flex;flex-direction:column;align-items:center;justify-content:center;gap:6px;color:#f7f2ff;width:100%;height:100%;min-height:80px;padding:10px 6px;border:0;background:transparent;text-shadow:0 1px 5px rgba(5,3,18,0.92);}.conv-shortcut-open:hover{background:#48dff924;}.conv-shortcut-open>svg{width:clamp(26px,3.1cqw,58px);height:clamp(26px,3.1cqw,58px);color:#6ef0ff;filter:drop-shadow(0 0 10px rgba(5,214,255,0.75));}.conv-shortcut-open strong{font-size:clamp(12px,1.12cqw,20px);max-width:95%;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;}\n.conv-shortcut-sub{font:500 9.5px 'JetBrains Mono',monospace;color:#dfb9ff;opacity:.88;max-width:92%;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;line-height:1.2;}\n.conv-edit{position:absolute;top:4px;right:4px;width:26px;height:26px;display:grid;place-items:center;border:1px solid #27839b88;border-radius:5px;color:#d6daef;background:rgba(10,24,40,0.68);}.conv-edit svg{width:13px;height:13px;}.conv-edit:hover{color:white;background:#337a8f;}\n.conv-reference .conv-calendar{grid-area:calendar;display:flex;flex-direction:column;gap:6px;overflow:hidden;}.conv-reference .conv-month{display:flex;align-items:center;justify-content:space-between;gap:4px;margin:0;}.conv-month-nav{display:inline-flex;align-items:center;gap:2px;min-width:0;}.conv-reference .conv-month h2{margin:0;font-size:clamp(12px,1.18cqw,20px);white-space:nowrap;}.conv-reference .conv-month-nav button{border:0;background:transparent;color:#efd2ff;padding:4px 4px;display:inline-flex;align-items:center;justify-content:center;}.conv-month-nav svg{width:15px;height:15px;}\n.conv-cal-refresh-btn{display:inline-flex;align-items:center;gap:4px;padding:3px 7px;border:1px solid rgba(154,100,214,0.78);border-radius:5px;background:rgba(28,16,52,0.78);color:#eedbff;font-size:10px;font-weight:600;white-space:nowrap;flex-shrink:0;transition:border-color .15s,background .15s,color .15s;}\n.conv-cal-refresh-btn:hover:not(:disabled){border-color:#7deaff;background:rgba(36,24,68,0.94);color:#ffffff;}\n.conv-cal-refresh-btn svg{width:12px;height:12px;color:#7deaff;}\n.conv-cal-sync-error{display:flex;align-items:flex-start;justify-content:space-between;gap:6px;padding:4px 7px;border:1px solid rgba(255,132,184,0.68);border-radius:5px;background:rgba(52,14,34,0.82);color:#ffd2e4;font-size:9.5px;line-height:1.35;flex-shrink:0;}\n.conv-cal-sync-error span{min-width:0;overflow-wrap:anywhere;}\n.conv-cal-sync-error button{border:0;background:transparent;color:#ffb4d2;padding:1px;display:inline-flex;align-items:center;justify-content:center;flex-shrink:0;}\n.conv-cal-sync-error button svg{width:11px;height:11px;}\n.conv-reference .conv-days{display:grid;grid-template-columns:repeat(7,minmax(0,1fr));grid-template-rows:20px repeat(6,minmax(16px,1fr));gap:3px 2px;flex:1;min-height:0;margin:0;text-align:center;}.conv-reference .conv-days>*{min-width:0;min-height:0;font-size:clamp(10px,1cqw,17px);display:flex;flex-direction:column;align-items:center;justify-content:center;gap:1px;line-height:1.05;color:#f7f0ff;text-shadow:0 1px 4px rgba(6,3,18,0.92);border:1px solid transparent;background:transparent;padding:1px;border-radius:5px;}.conv-reference .conv-days [data-weekday='0']{color:#ff84c8;}.conv-reference .conv-days [data-weekday='6']{color:#4ae0ff;}.conv-reference .conv-days [data-today='true']{color:white;background:linear-gradient(120deg,#a544f0,#8a27dc);border-color:#edc8ff;box-shadow:0 0 10px #af51f777;font-weight:800;}.conv-reference .conv-days [aria-pressed='true']:not([data-today='true']){color:#7deaff;border-color:#04bedc;background:rgba(7,55,75,0.75);}.conv-reference .conv-days button:not(:disabled):hover{border-color:#c06dec;}\n.conv-day-dots{display:inline-flex;align-items:center;justify-content:center;gap:2px;height:4px;}.conv-day-dots i{display:block;width:4px;height:4px;border-radius:50%;}.conv-day-dots i.is-schedule{background:#48e5ff;box-shadow:0 0 4px #48e5ff;}.conv-day-dots i.is-diary{background:#ff8ae2;box-shadow:0 0 4px #ff8ae2;}.conv-day-dots i.is-other{background:#c88bff;box-shadow:0 0 4px #c88bff;}\n.conv-calendar-preview{display:flex;flex-direction:column;gap:4px;padding:6px 8px;border:1px solid rgba(192,110,245,0.48);border-radius:4px 10px 4px 10px;background:rgba(14,8,34,0.68);flex-shrink:0;}\n.conv-preview-head{display:flex;align-items:center;justify-content:space-between;gap:6px;font-size:10px;color:#e7cfff;}.conv-preview-head strong{color:#7deaff;font-weight:700;white-space:nowrap;}\n.conv-preview-list{display:flex;flex-direction:column;gap:2px;max-height:48px;overflow:auto;}\n.conv-preview-item{display:flex;align-items:center;gap:5px;font-size:10px;line-height:1.3;color:#f5ebff;padding:1px 0;width:100%;}\n.conv-preview-dot{width:6px;height:6px;border-radius:50%;flex-shrink:0;}.conv-preview-time{color:#8be9ff;font-family:'JetBrains Mono',monospace;font-size:9px;flex-shrink:0;}.conv-preview-title{min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;}.conv-preview-title.is-done{text-decoration:line-through;opacity:.62;}\n.conv-preview-empty{font-size:10px;color:#bba3dc;margin:0;line-height:1.35;}\n.conv-cal-hud{display:flex;align-items:center;justify-content:space-between;gap:6px;padding:4px 8px;border:1px solid rgba(110,214,255,0.36);border-radius:5px;background:linear-gradient(90deg,rgba(12,10,32,0.82),rgba(22,12,46,0.78));font-size:9.5px;line-height:1.25;color:#d8c8f4;flex-shrink:0;transition:border-color .2s,background .2s;}\n.conv-cal-hud[data-tone='syncing']{border-color:rgba(72,229,255,0.75);}\n.conv-cal-hud[data-tone='ok']{border-color:rgba(125,255,190,0.46);}\n.conv-cal-hud[data-tone='error']{border-color:rgba(255,132,184,0.72);background:linear-gradient(90deg,rgba(42,12,30,0.82),rgba(24,10,36,0.82));}\n.conv-cal-hud[data-pulse='true']{animation:convHudPulse 0.85s ease-out;}\n.conv-cal-hud-status{display:inline-flex;align-items:center;gap:5px;min-width:0;}\n.conv-cal-hud-dot{width:6px;height:6px;border-radius:50%;flex-shrink:0;background:#b99de0;}\n.conv-cal-hud[data-tone='syncing'] .conv-cal-hud-dot{background:#48e5ff;box-shadow:0 0 6px #48e5ff;animation:convDotBlink 0.9s ease-in-out infinite;}\n.conv-cal-hud[data-tone='ok'] .conv-cal-hud-dot{background:#7dffbe;box-shadow:0 0 6px #56f5a8;}\n.conv-cal-hud[data-tone='error'] .conv-cal-hud-dot{background:#ff7ab8;box-shadow:0 0 6px #ff7ab8;}\n.conv-cal-hud-label{font-weight:700;color:#f4ecff;white-space:nowrap;}\n.conv-cal-hud[data-tone='syncing'] .conv-cal-hud-label{color:#7deaff;}\n.conv-cal-hud[data-tone='ok'] .conv-cal-hud-label{color:#8dffcb;}\n.conv-cal-hud[data-tone='error'] .conv-cal-hud-label{color:#ffb4d2;}\n.conv-cal-hud-detail{color:#bfa8df;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;}\n.conv-cal-hud-time{font-family:'JetBrains Mono',monospace;font-size:9px;color:#9eeaff;white-space:nowrap;flex-shrink:0;}\n.conv-reference .conv-drop{grid-area:drop;display:flex;flex-direction:column;align-items:stretch;gap:9px;border-color:rgba(32,204,234,0.85);background:linear-gradient(130deg,rgba(16,28,54,0.55),rgba(13,12,34,0.54) 80%);}.conv-reference .conv-drop:before{background:#27e8f1;}.conv-reference .conv-drop[data-dragging='true']{background:rgba(17,59,80,0.78);box-shadow:0 0 15px #26cce4;}.conv-drop-target{flex:1;min-height:100px;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:16px;width:100%;border:1px dashed rgba(68,196,245,0.85);border-radius:3px 12px 3px 12px;background:linear-gradient(130deg,rgba(16,38,62,0.44),rgba(10,20,42,0.48));color:#f4f8ff;text-shadow:0 1px 5px rgba(5,3,18,0.92);}.conv-drop-target>svg{width:clamp(40px,4cqw,80px);height:clamp(40px,4cqw,80px);color:#6ef0ff;filter:drop-shadow(0 0 12px rgba(0,202,255,0.55));}.conv-drop-target strong{font-size:clamp(16px,1.6cqw,28px);}.conv-drop-target>span{color:#e2efff;font-size:clamp(11px,.9cqw,16px);line-height:1.7;}.conv-reference .conv-drop>small{font-size:10px;color:#d6ecff;line-height:1.6;text-shadow:0 1px 4px rgba(5,3,18,0.9);}.conv-drop>small b{display:block;color:white;overflow-wrap:anywhere;}\n.conv-reference .conv-files{grid-area:files;display:flex;flex-direction:column;gap:8px;overflow:hidden;}.conv-files-heading{display:flex;align-items:center;justify-content:space-between;gap:4px;}.conv-reference .conv-files button:not(.conv-file-row>button){display:inline-flex;align-items:center;justify-content:center;gap:4px;min-height:28px;padding:4px 7px;border:1px solid #8a52b6;border-radius:5px;color:#f7f0ff;background:rgba(28,16,48,0.72);font-size:10px;}.conv-files button:hover:not(:disabled){border-color:#ec99ef!important;}.conv-files button svg{width:14px;height:14px;}.conv-reference .conv-actions{display:flex;flex-wrap:wrap;gap:5px;margin:0;}.conv-drive-hint{margin:0;color:#d4c0ee;font-size:9px;line-height:1.5;}.conv-files select{width:100%;min-height:30px;border:1px solid #9660c8;border-radius:5px;background:rgba(14,10,30,0.74);color:#f9edff;font-size:11px;padding:5px;}.conv-file-tools{display:flex;gap:4px;align-items:center;flex-wrap:wrap;}.conv-file-tools>span{margin-left:auto;font-size:10px;color:#d6c6ee;text-shadow:0 1px 3px rgba(6,3,18,0.88);}.conv-file-list{min-height:0;flex:1;overflow:auto;}.conv-file-labels,.conv-file-row{display:grid;grid-template-columns:minmax(0,1fr) 72px 86px;align-items:center;gap:5px;padding:7px 0;border-bottom:1px solid #753e9866;color:#d8c4f4;font-size:10px;text-shadow:0 1px 3px rgba(6,3,18,0.88);}.conv-file-row>button{display:flex;align-items:center;gap:5px;min-width:0;text-align:left;color:#f4ebff;background:transparent;border:0;font-size:11px;padding:4px 0;text-shadow:0 1px 4px rgba(6,3,18,0.92);}.conv-file-row>button span{white-space:nowrap;overflow:hidden;text-overflow:ellipsis;}.conv-file-row small{font-size:9px;}.conv-file-row>div{display:flex;justify-content:flex-end;gap:4px;}.conv-reference .conv-file-row>div button{padding:3px 5px!important;min-height:24px!important;font-size:9.5px!important;white-space:nowrap;}.conv-file-row>div svg{width:11px;height:11px;}.conv-drive-section-divider{margin:10px 0 6px;padding-top:8px;border-top:1px solid #753e9866;}.conv-drive-path{font-size:9.5px;color:#9ee8ff;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;margin:0 0 4px;}.conv-reference .conv-empty-files{display:flex;flex:1;flex-direction:column;align-items:center;justify-content:center;gap:8px;min-height:80px;padding:12px 0;margin:0;text-align:center;color:#e0d0f6;font-size:11px;text-shadow:0 1px 4px rgba(6,3,18,0.9);}.conv-empty-files>svg{align-self:flex-start;width:25px;height:25px;color:#a88fd4;}.conv-empty-files p{margin:4px 0;}.conv-empty-files small{font-size:9px;line-height:1.5;color:#cbb2ea;}\n.conv-reference .conv-tablet{grid-area:tablet;display:flex;flex-direction:column;gap:12px;}.conv-reference .conv-tablet-grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:10px;flex:1;height:auto;}.conv-tablet .conv-shortcut{border-color:rgba(212,102,232,0.85);background:linear-gradient(130deg,rgba(62,18,74,0.52),rgba(32,14,48,0.55));box-shadow:inset 0 0 20px rgba(221,104,239,0.12),0 0 10px rgba(202,76,204,0.2);}.conv-tablet .conv-shortcut-open>svg{color:#f5b4ff;filter:drop-shadow(0 0 9px rgba(239,86,247,0.65));}.conv-tablet .conv-edit{border-color:#9a50b988;background:rgba(40,17,50,0.72);}\n.conv-launch-toast{position:absolute;left:18px;right:18px;bottom:38px;z-index:95;display:flex;align-items:center;justify-content:space-between;gap:10px;padding:10px 13px;border-radius:8px;border:1px solid #48e5ff;background:rgba(14,9,34,0.94);backdrop-filter:blur(10px);-webkit-backdrop-filter:blur(10px);color:#f3f9ff;font-size:11.5px;line-height:1.45;box-shadow:0 6px 22px rgba(4,2,14,0.68),0 0 14px rgba(72,229,255,0.28);}\n.conv-launch-toast.is-warn{border-color:#ff84c8;box-shadow:0 6px 22px rgba(4,2,14,0.68),0 0 14px rgba(255,132,200,0.28);}\n.conv-launch-toast button{display:grid;place-items:center;width:24px;height:24px;border:1px solid rgba(214,180,252,0.38);border-radius:5px;background:rgba(38,18,62,0.7);color:#f4e6ff;flex-shrink:0;}\n.conv-launch-toast button svg{width:13px;height:13px;}\n.conv-notice{position:relative;z-index:1;min-height:28px;flex-shrink:0;max-height:52px;overflow:hidden;display:flex;align-items:center;padding:6px 18px 11px;border-top:0;border-radius:0 0 8px 8px;background:rgba(12,6,26,0.42);backdrop-filter:blur(6px);-webkit-backdrop-filter:blur(6px);color:#cabae6;font-size:10px;line-height:1.45;white-space:nowrap;text-overflow:ellipsis;text-shadow:0 1px 3px rgba(6,3,18,0.9);}\n.conv-dialog-backdrop{position:absolute;inset:0;border-radius:8px;background:#03010acb;z-index:100;display:flex;align-items:center;justify-content:center;padding:15px;}.conv-dialog{display:flex;flex-direction:column;gap:12px;background:#160d24;color:#efdff9;border:1px solid #c779ea;border-radius:10px;box-shadow:0 0 25px #c055e344;padding:20px;width:460px;max-width:100%;max-height:100%;overflow:auto;font-size:12px;}.conv-dialog h2{font-size:16px;margin:0;display:flex;align-items:center;gap:7px;}.conv-dialog label{display:flex;flex-direction:column;gap:5px;}.conv-dialog input:not([type='radio']):not([type='checkbox']),.conv-dialog select{border:1px solid #8a58ac;background:#0c0817;color:#f8e6ff;padding:8px 10px;border-radius:5px;min-width:0;}.conv-dialog input.conv-mono-input{font-family:'JetBrains Mono',monospace;font-size:11.5px;}.conv-dialog p{color:#bba3d2;line-height:1.55;margin:0;font-size:11px;}.conv-dialog .conv-pkg-hint{color:#7be7ff;font-size:11px;line-height:1.45;margin:-4px 0 0;}.conv-dialog-summary{display:flex;flex-direction:column;gap:6px;padding:10px 12px;border:1px solid #6b3d96;border-radius:7px;background:#0f081e;font-size:11px;}.conv-dialog-summary-row{display:flex;justify-content:space-between;gap:10px;align-items:baseline;}.conv-dialog-summary-row span{color:#b495d1;flex-shrink:0;}.conv-dialog-summary-row strong{color:#f8ebff;text-align:right;overflow-wrap:anywhere;}.conv-choice-group{display:flex;flex-direction:column;gap:8px;}.conv-choice-card{display:flex;flex-direction:row!important;align-items:flex-start;gap:9px;padding:9px 11px;border:1px solid #6a3d94;border-radius:7px;background:#120a24;cursor:pointer;}.conv-choice-card[data-selected='true']{border-color:#7be7ff;background:#1b1236;}.conv-choice-card[data-danger='true'][data-selected='true']{border-color:#ff7aa8;background:#2b1026;}.conv-choice-card[data-disabled='true']{opacity:.55;cursor:not-allowed;}.conv-choice-card input{margin-top:2px;flex-shrink:0;}.conv-choice-card div{display:flex;flex-direction:column;gap:3px;min-width:0;}.conv-choice-card strong{font-size:11.5px;color:#faf0ff;}.conv-choice-card small{font-size:10px;line-height:1.45;color:#bfa8da;}.conv-confirm-check{display:flex!important;flex-direction:row!important;align-items:flex-start;gap:8px;padding:8px 10px;border:1px solid #ff7aa866;border-radius:6px;background:#271022;color:#ffd8e7;font-size:11px;cursor:pointer;}.conv-confirm-check input{margin-top:2px;flex-shrink:0;}.conv-mode-tabs{display:grid;grid-template-columns:1fr 1fr;gap:6px;padding:3px;border-radius:7px;background:#0d0719;border:1px solid #59337a;}.conv-mode-tab{padding:6px 10px;border:1px solid transparent;border-radius:5px;background:transparent;color:#cbb4e4;font-size:11.5px;font-weight:600;}.conv-mode-tab.is-active{background:linear-gradient(125deg,#5a258c,#3a1866);border-color:#d888f8;color:#ffffff;box-shadow:0 0 10px rgba(216,136,248,0.28);}\n.conv-preset-block{display:flex;flex-direction:column;gap:7px;}.conv-preset-block>span{font-size:11px;color:#d6b8f2;font-weight:600;}.conv-preset-grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:6px;max-height:198px;overflow:auto;padding-right:2px;}.conv-preset-btn{display:flex;align-items:center;gap:8px;padding:7px 9px;border:1px solid #6e3e96;border-radius:6px;background:#211136;color:#f4e6ff;text-align:left;transition:background .15s,border-color .15s,box-shadow .15s;min-width:0;}.conv-preset-btn svg{width:15px;height:15px;color:#e7a8ff;flex-shrink:0;}.conv-preset-btn span{display:flex;flex-direction:column;min-width:0;gap:1px;}.conv-preset-btn strong{font-size:11.5px;font-weight:700;color:#fbf2ff;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;}.conv-preset-btn small{font:500 9.5px 'JetBrains Mono',monospace;color:#bda2dc;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;}.conv-preset-btn.is-featured{border-color:#eb7af5;background:linear-gradient(125deg,#33134f,#221138);}.conv-preset-btn.is-featured svg{color:#79eeff;}.conv-preset-btn:hover{background:#381c59;border-color:#df94ff;}.conv-preset-btn.is-active{background:linear-gradient(125deg,#5e2791,#3c1b6e);border-color:#7be7ff;color:#ffffff;box-shadow:0 0 10px rgba(123,231,255,0.35);}.conv-preset-btn.is-active small{color:#9cefff;}.conv-dialog .conv-form-error{color:#ff9bb7;line-height:1.45;}.conv-dialog-actions{display:flex;justify-content:flex-end;gap:8px;}.conv-dialog-actions button{padding:8px 17px;background:#321447;color:#f9e5ff;border:1px solid #9e58c5;border-radius:5px;}.conv-dialog-actions button[type='submit']{background:#773393;}.conv-dialog-actions button[data-danger='true']{background:#8c244f;border-color:#ff7aa8;color:#fff;}\n@container (max-width:720px){.conv-reference-body{grid-template-columns:1fr 1fr;grid-template-rows:160px minmax(280px,auto) minmax(190px,auto);grid-template-areas:'programs programs' 'drop calendar' 'files tablet';gap:10px;padding:12px;}.conv-reference .conv-panel h2{font-size:12px;}.conv-reference .conv-files{overflow:auto;}.conv-reference .conv-days{font-size:12px;}.conv-files-heading{gap:2px;}.conv-shortcut-open strong{font-size:12px;}.conv-shortcut-open>svg{width:30px;height:30px;}}\n@container (max-width:450px){.conv-reference-body{grid-template-columns:1fr;grid-template-rows:200px minmax(300px,auto) minmax(240px,auto) minmax(280px,auto) 190px;grid-template-areas:'programs' 'calendar' 'drop' 'files' 'tablet';}.conv-reference .conv-pc-grid{grid-template-columns:repeat(2,minmax(0,1fr));gap:6px;}.conv-shortcut-open{min-height:64px;gap:4px;padding:8px;}.conv-shortcut{min-height:64px;}.conv-art-header>img{height:130px;object-fit:cover;object-position:left center;top:-15px;width:630px;}.conv-art-header nav{height:auto;padding:6px 8px;}.conv-notice{font-size:10px;}.conv-preset-grid{grid-template-columns:1fr;}}\n";

const SAKURA_PETALS = [
  {left:'5%',w:13,h:8,d:'17s',delay:'-2s',x:'34px',r:'165deg',o:'0.82'},
  {left:'12%',w:15,h:9,d:'21s',delay:'-11s',x:'42px',r:'195deg',o:'0.72'},
  {left:'19%',w:12,h:8,d:'15s',delay:'-6s',x:'-28px',r:'-140deg',o:'0.86'},
  {left:'26%',w:14,h:9,d:'19s',delay:'-15s',x:'32px',r:'175deg',o:'0.74'},
  {left:'33%',w:11,h:7,d:'16s',delay:'-4s',x:'26px',r:'130deg',o:'0.80'},
  {left:'40%',w:16,h:10,d:'22s',delay:'-9s',x:'-36px',r:'-185deg',o:'0.68'},
  {left:'48%',w:13,h:8,d:'17s',delay:'-13s',x:'30px',r:'155deg',o:'0.84'},
  {left:'55%',w:12,h:8,d:'19s',delay:'-3s',x:'-24px',r:'-125deg',o:'0.76'},
  {left:'62%',w:15,h:9,d:'14s',delay:'-8s',x:'38px',r:'180deg',o:'0.88'},
  {left:'69%',w:12,h:7,d:'20s',delay:'-17s',x:'-32px',r:'-165deg',o:'0.72'},
  {left:'76%',w:17,h:10,d:'18s',delay:'-5s',x:'-38px',r:'-150deg',o:'0.84'},
  {left:'83%',w:14,h:9,d:'16s',delay:'-12s',x:'-28px',r:'145deg',o:'0.80'},
  {left:'89%',w:15,h:9,d:'19s',delay:'-7s',x:'-34px',r:'-160deg',o:'0.86'},
  {left:'95%',w:12,h:8,d:'15s',delay:'-14s',x:'-22px',r:'135deg',o:'0.78'},
  {left:'23%',w:13,h:8,d:'20s',delay:'-18s',x:'28px',r:'120deg',o:'0.70'},
  {left:'59%',w:14,h:9,d:'18s',delay:'-10s',x:'-30px',r:'-150deg',o:'0.80'},
  {left:'73%',w:16,h:10,d:'16s',delay:'-1s',x:'-26px',r:'170deg',o:'0.85'},
  {left:'44%',w:12,h:7,d:'19s',delay:'-16s',x:'24px',r:'140deg',o:'0.75'},
];

const FG_SAKURA_PETALS = [
  {left:'16%',w:12,h:7,d:'18s',delay:'-4s',x:'44px',r:'170deg',o:'0.52'},
  {left:'37%',w:14,h:8,d:'21s',delay:'-12s',x:'-36px',r:'-155deg',o:'0.46'},
  {left:'58%',w:11,h:7,d:'16s',delay:'-7s',x:'32px',r:'145deg',o:'0.54'},
  {left:'78%',w:15,h:9,d:'19s',delay:'-15s',x:'-40px',r:'-175deg',o:'0.50'},
  {left:'91%',w:13,h:8,d:'17s',delay:'-2s',x:'-30px',r:'160deg',o:'0.56'},
];

const WEEK = ['일','월','화','수','목','금','토'];
type Shortcut = {name:string;target:string};
const DEFAULT_PC = DEFAULT_CONVENIENCE_PC;
const DEFAULT_TABLET = DEFAULT_CONVENIENCE_TABLET;
const APP_TARGETS = APP_SHORTCUT_TARGETS;

function renderPresetIcon(iconKey: TabletPresetIconKey) {
  switch (iconKey) {
    case 'diary': return <BookOpen />;
    case 'chrome': return <Globe />;
    case 'youtube': return <Play />;
    case 'kakao': return <MessageCircle />;
    case 'gallery': return <Image />;
    case 'settings': return <Settings />;
    case 'calendar': return <Calendar />;
    case 'notion':
    case 'notes': return <FileText />;
    case 'drive': return <HardDrive />;
    case 'notebooklm': return <Sparkles />;
  }
}

function renderTabletShortcutIcon(target: string, index: number) {
  const preset = findMatchingTabletPreset(target);
  if (preset) return renderPresetIcon(preset.iconKey);
  const classified = classifyShortcutTarget(target);
  if (classified.kind === 'web-url') return <Globe />;
  if (classified.kind === 'deep-link' || classified.kind === 'android-package') return <Smartphone />;
  return index === 0 ? <Smartphone /> : <Folder />;
}

function openExternalWebAnchor(url: string) {
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.target = '_blank';
  anchor.rel = 'noopener noreferrer';
  anchor.style.display = 'none';
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
}

function safeName(value:string) {return value.trim() && !/[\\/\x00-\x1f]/.test(value) && !['.','..'].includes(value.trim());}

export function ConvenienceWindow({
  onOpenShortcut,
  createBackupBlob,
  onRestoreBlob,
}:{
  onOpenShortcut:(id:string)=>void;
  createBackupBlob?:()=>Promise<Blob>;
  onRestoreBlob?:(blob:Blob)=>Promise<boolean|void>;
}) {
  const ref=useRef<HTMLElement|null>(null);
  const {windows,bringToFront,getZIndex}=useWindowManager();
  const state=windows.convenience||createDefaultFolderWindowState('convenience','편의성');
  const drag=useDraggableWindow('convenience',ref);
  const resize=useResizableWindow('convenience',ref,{width:360,height:420});
  const [month,setMonth]=useState(()=>{const now=new Date();return new Date(now.getFullYear(),now.getMonth(),1);});
  const [selected,setSelected]=useState(()=>getTodayDateKey());
  const [diaryEntries,setDiaryEntries]=useState<DiaryEntry[]>(()=>readDiaryEntriesSync());
  const [calendarSyncMeta,setCalendarSyncMeta]=useState<DiaryCalendarSyncMeta>(()=>readDiaryCalendarSyncMetaSync());
  const [calendarSyncing,setCalendarSyncing]=useState(false);
  const [calendarSyncError,setCalendarSyncError]=useState<string>(()=>readDiaryCalendarSyncMetaSync().lastError||'');
  const [calendarHudAction,setCalendarHudAction]=useState<'none'|'manual-success'|'manual-error'>('none');
  const [calendarHudPulse,setCalendarHudPulse]=useState(false);
  const calendarHudTimerRef=useRef<ReturnType<typeof setTimeout>|null>(null);
  const [pc,setPc]=useState(()=>readConvenienceShortcutsSync('pc',DEFAULT_PC));
  const [tablet,setTablet]=useState(()=>readConvenienceShortcutsSync('tablet',DEFAULT_TABLET));
  const [notice,setNotice]=useState('');
  const [dragging,setDragging]=useState(false);
  const [busy,setBusy]=useState(false);
  const [rows,setRows]=useState<FileRow[]>([]);
  const [directory,setDirectory]=useState<any>(null);
  const [deviceWritable,setDeviceWritable]=useState(false);
  const [trail,setTrail]=useState<any[]>([]);
  const openedForDriveRedirect=useRef(consumeConvenienceDriveRedirectFlag());
  const [destination,setDestination]=useState<'browser'|'device'|'mobile-device'|'drive'>(()=>openedForDriveRedirect.current?'drive':'browser');
  const [drive,setDrive]=useState(()=>readConvenienceDriveSync());
  const [driveToken,setDriveToken]=useState<string|null>(()=>getGoogleAuthSnapshot().accessToken);
  const [driveTrail,setDriveTrail]=useState<Array<{id:string;name:string}>>([]);
  const [driveRows,setDriveRows]=useState<DriveBrowseItem[]>([]);
  const [driveLoading,setDriveLoading]=useState(false);
  const [driveBrowseError,setDriveBrowseError]=useState('');
  const [hiddenDeviceCount,setHiddenDeviceCount]=useState(()=>readHiddenEntryKeys('device').size);
  const [hiddenDriveCount,setHiddenDriveCount]=useState(()=>readHiddenEntryKeys('drive').size);

  type MoveTargetOption = {
    key: string;
    label: string;
    kind: 'stored' | 'device' | 'drive';
    storedDestination?: 'browser' | 'mobile-device';
    deviceTarget?: DeviceFolderTarget;
    driveFolderId?: string;
  };

  type ConvenienceDialog =
    | null
    | {kind:'shortcut';group:'pc'|'tablet';index:number}
    | {kind:'drive'}
    | {kind:'folder'}
    | {kind:'move';source:'browser'|'mobile-device'|'device';row:FileRow;originLabel:string}
    | {kind:'move';source:'drive';driveItem:DriveBrowseItem;originLabel:string}
    | {kind:'delete';source:'browser'|'mobile-device'|'device';row:FileRow;originLabel:string}
    | {kind:'delete';source:'drive';driveItem:DriveBrowseItem;originLabel:string};

  const [dialog,setDialog]=useState<ConvenienceDialog>(null);
  const [moveTargets,setMoveTargets]=useState<MoveTargetOption[]>([]);
  const [moveTargetsLoading,setMoveTargetsLoading]=useState(false);
  const [selectedMoveKey,setSelectedMoveKey]=useState('');
  const [deleteScope,setDeleteScope]=useState<'list-only'|'real-delete'>('list-only');
  const [realDeleteConfirmed,setRealDeleteConfirmed]=useState(false);
  const [formName,setFormName]=useState('');
  const [formTarget,setFormTarget]=useState('');
  const [shortcutMode,setShortcutMode]=useState<'external'|'os'>('external');
  const [nameTouched,setNameTouched]=useState(false);
  const [formError,setFormError]=useState('');
  const [launchToast,setLaunchToast]=useState<null|{tone:'info'|'warn';text:string}>(null);
  const toastTimerRef=useRef<ReturnType<typeof setTimeout>|null>(null);
  const dialogRef=useRef<HTMLFormElement>(null);
  const latestRead=useRef(0);
  const fileInput=useRef<HTMLInputElement>(null);
  const deviceFileInputRef=useRef<HTMLInputElement>(null);
  const current=trail[trail.length-1]||directory;
  const currentDevicePathKey=useMemo(()=>trail.map(h=>h.name).filter(Boolean).join('/'),[trail]);
  const driveRootId=useMemo(()=>extractDriveFolderIdFromUrl(drive?.url)||'root',[drive?.url]);
  const driveRootName=useMemo(()=>extractDriveFolderIdFromUrl(drive?.url)?(drive?.name||'등록된 Drive 폴더'):'내 드라이브',[drive?.name,drive?.url]);
  const activeDriveFolderId=driveTrail.length?driveTrail[driveTrail.length-1].id:driveRootId;
  const activeDrivePathLabel=useMemo(
    ()=>`Google Drive · ${[driveRootName,...driveTrail.map(t=>t.name)].join(' / ')}`,
    [driveRootName,driveTrail]
  );
  const location=destination==='device'
    ?`기기 · ${[directory?.name,...trail.map(h=>h.name)].filter(Boolean).join(' / ')}`
    :destination==='mobile-device'
      ?'태블릿 기기 파일 · 저장한 파일'
      :destination==='drive'
        ?activeDrivePathLabel
        :'이 브라우저 · 저장한 파일';
  const days=useMemo(()=>{const first=month.getDay();const total=new Date(month.getFullYear(),month.getMonth()+1,0).getDate();return Array.from({length:Math.ceil((first+total)/7)*7},(_,i)=>i>=first&&i<first+total?i-first+1:0);},[month]);
  const selectedDateKey=useMemo(()=>normalizeDateKey(selected||getTodayDateKey()),[selected]);
  const monthSummary=useMemo(()=>getMonthScheduleSummary(diaryEntries,month.getFullYear(),month.getMonth()+1),[diaryEntries,month]);
  const selectedEntries=useMemo(()=>getEntriesForDate(diaryEntries,selectedDateKey),[diaryEntries,selectedDateKey]);
  const calendarHud=useMemo(
    ()=>buildCalendarHudState({
      syncing:calendarSyncing,
      meta:calendarSyncMeta,
      entryCount:diaryEntries.length,
      errorMessage:calendarSyncError,
      lastAction:calendarHudAction,
    }),
    [calendarSyncing,calendarSyncMeta,diaryEntries.length,calendarSyncError,calendarHudAction]
  );
  const triggerCalendarHudPulse=useCallback(()=>{
    if(calendarHudTimerRef.current)clearTimeout(calendarHudTimerRef.current);
    setCalendarHudPulse(false);
    requestAnimationFrame(()=>setCalendarHudPulse(true));
    calendarHudTimerRef.current=setTimeout(()=>setCalendarHudPulse(false),950);
  },[]);
  const showLaunchToast=(text:string,tone:'info'|'warn'='info')=>{
    if(toastTimerRef.current)clearTimeout(toastTimerRef.current);
    setLaunchToast({tone,text});
    toastTimerRef.current=setTimeout(()=>setLaunchToast(null),4500);
  };
  useEffect(()=>()=>{
    if(toastTimerRef.current)clearTimeout(toastTimerRef.current);
    if(calendarHudTimerRef.current)clearTimeout(calendarHudTimerRef.current);
  },[]);
  useEffect(()=>{
    const unsub=subscribeGoogleAuthToken((_user,token)=>{setDriveToken(token);});
    void getAccessToken().then(token=>{if(token)setDriveToken(token);});
    return unsub;
  },[]);
  useEffect(()=>{
    setDriveTrail([]);
  },[driveRootId]);

  const refresh=useCallback(async()=>{
    const request=++latestRead.current;
    setHiddenDeviceCount(readHiddenEntryKeys('device').size);
    setHiddenDriveCount(readHiddenEntryKeys('drive').size);

    if(destination==='drive'){
      const token=driveToken||(await getAccessToken());
      if(!token){
        if(request===latestRead.current){
          setDriveRows([]);
          setDriveBrowseError('');
          setDriveLoading(false);
        }
        return;
      }
      setDriveLoading(true);
      setDriveBrowseError('');
      try{
        const items=await listDriveFolderContents(token,activeDriveFolderId);
        const hidden=readHiddenEntryKeys('drive');
        if(request===latestRead.current){
          setDriveRows(items.filter(item=>!hidden.has(item.id)));
        }
      }catch(error:any){
        if(request===latestRead.current){
          const msg=error?.message||'Google Drive 폴더 목록을 불러오지 못했어요.';
          if(isDrivePermissionDeniedError(msg)){
            markDrivePermissionDenied();
            clearCachedAccessToken();
          }else if(/401|UNAUTHENTICATED/i.test(msg)){
            clearCachedAccessToken();
          }
          setDriveRows([]);
          setDriveBrowseError(msg);
        }
      }finally{
        if(request===latestRead.current)setDriveLoading(false);
      }
      return;
    }

    try{
      if(destination==='device'){
        if(!current){
          if(request===latestRead.current){setRows([]);setDeviceWritable(false);}
          return;
        }
        const writable=await ensureDirectoryReadWritePermission(current,false);
        if(request===latestRead.current)setDeviceWritable(writable);
        const files=await readDeviceFiles(current,currentDevicePathKey);
        if(request===latestRead.current)setRows(files);
        return;
      }
      const files=await readBrowserFiles(destination);
      if(request===latestRead.current)setRows(files);
    }catch(error:any){
      if(request===latestRead.current){
        setRows([]);
        if(destination==='device')setDeviceWritable(false);
        setNotice(error?.message||'파일 목록을 불러오지 못했어요.');
      }
    }
  },[activeDriveFolderId,current,currentDevicePathKey,destination,driveToken]);

  useEffect(()=>{void refresh();return()=>{latestRead.current++;};},[refresh]);
  useEffect(()=>{let alive=true;const load=()=>dropDirectory().then(async handle=>{if(alive&&handle){setDirectory(handle);setTrail([]);const writable=await ensureDirectoryReadWritePermission(handle,false);if(alive)setDeviceWritable(writable);if(!openedForDriveRedirect.current){setDestination('device');}}}).catch(()=>{});void load();window.addEventListener('desktop_drop_directory_changed',load);return()=>{alive=false;window.removeEventListener('desktop_drop_directory_changed',load);};},[]);
  useEffect(()=>{const syncDiary=()=>{setDiaryEntries(readDiaryEntriesSync());const nextMeta=readDiaryCalendarSyncMetaSync();setCalendarSyncMeta(nextMeta);setCalendarSyncError(nextMeta.lastError||'');};const syncConv=()=>{setPc(readConvenienceShortcutsSync('pc',DEFAULT_PC));setTablet(readConvenienceShortcutsSync('tablet',DEFAULT_TABLET));setDrive(readConvenienceDriveSync());};const syncAll=()=>{syncDiary();syncConv();};window.addEventListener('omnis-diary-updated',syncDiary);window.addEventListener('omnis-convenience-updated',syncConv);window.addEventListener('omnis-backup-restored',syncAll);return()=>{window.removeEventListener('omnis-diary-updated',syncDiary);window.removeEventListener('omnis-convenience-updated',syncConv);window.removeEventListener('omnis-backup-restored',syncAll);};},[]);

  const handleManualCalendarRefresh=useCallback(async()=>{
    if(calendarSyncing)return;
    setCalendarSyncing(true);
    setCalendarHudAction('none');
    setCalendarSyncError('');
    triggerCalendarHudPulse();
    try{
      let token=driveToken||(await getAccessToken());
      if(!token){
        const authResult=await googleSignIn('convenience',{forceSelectAccount:false});
        if(!authResult){
          setCalendarHudAction('manual-error');
          setCalendarSyncError('Google Drive 연결이 취소되어 달력을 새로고침하지 못했어요. 기존 달력 데이터를 유지합니다.');
          triggerCalendarHudPulse();
          return;
        }
        if('redirected' in authResult){
          setNotice('Google 계정 인증 페이지로 이동합니다…');
          return;
        }
        token=authResult.accessToken;
      }
      const res=await syncDiaryCalendarFromDrive(token);
      setDiaryEntries(readDiaryEntriesSync());
      setCalendarSyncMeta(res.meta);
      if(res.ok){
        setCalendarHudAction('manual-success');
        setCalendarSyncError('');
        setNotice(res.message);
      }else{
        if(isDrivePermissionDeniedError(res.message)){
          markDrivePermissionDenied();
          clearCachedAccessToken();
        }else if(/401|UNAUTHENTICATED/i.test(res.message)){
          clearCachedAccessToken();
        }
        setCalendarHudAction('manual-error');
        setCalendarSyncError(res.message);
        setNotice(res.message);
      }
      triggerCalendarHudPulse();
    }catch(err:unknown){
      const msg=err instanceof Error?err.message:String(err);
      const formatted=`달력 불러오기 실패: ${msg}`;
      setCalendarHudAction('manual-error');
      setCalendarSyncError(formatted);
      setNotice(formatted);
      triggerCalendarHudPulse();
    }finally{
      setCalendarSyncing(false);
    }
  },[calendarSyncing,driveToken,triggerCalendarHudPulse]);
  useEffect(()=>{if(!dialog)return;setFormError('');const previous=document.activeElement as HTMLElement|null;dialogRef.current?.querySelector<HTMLElement>('input:not([disabled]), select:not([disabled]), button:not([disabled])')?.focus();const escape=(e:KeyboardEvent)=>{if(e.key==='Escape')setDialog(null);};window.addEventListener('keydown',escape);return()=>{window.removeEventListener('keydown',escape);previous?.focus();};},[dialog]);
  if(!state.isOpen||state.isMinimized)return null;
  const now=new Date();
  const saveFiles=async(files:FileList|File[]|null)=>{if(!files?.length||busy)return;setBusy(true);try {if(destination==='drive')throw new Error('Drive는 오른쪽 패널의 Google Drive 백업 버튼을 이용해 주세요.');const count=await saveConvenienceFiles(files,destination,current);setNotice(`${count}개 파일을 ${location}에 저장했어요.`);await refresh();}catch(error:any){setNotice(error.message||'파일을 저장하지 못했어요.');}finally{setBusy(false);}};
  const editShortcut=(group:'pc'|'tablet',index:number)=>{
    const item=(group==='pc'?pc:tablet)[index];
    const isOs=APP_TARGETS.some(a=>a.id===item.target);
    const classified=classifyShortcutTarget(item.target);
    setFormName(item.name);
    setFormTarget(classified.kind==='android-package'?classified.packageName:item.target);
    setShortcutMode(isOs?'os':'external');
    setNameTouched(false);
    setDialog({kind:'shortcut',group,index});
  };
  const openShortcut=async(item:Shortcut,group:'pc'|'tablet',index:number)=>{
    if(!item.target.trim()){editShortcut(group,index);return;}
    const outcome=await launchTabletOrPcShortcut({
      name:item.name,
      target:item.target,
      onOpenInternalShortcut:onOpenShortcut,
    });
    if(outcome.message){
      setNotice(outcome.message);
      if(outcome.mode==='web-blocked'||outcome.mode==='not-installed'||outcome.mode==='invalid'){
        showLaunchToast(outcome.message,outcome.mode==='web-blocked'?'info':'warn');
      }
    }
  };

  const openMoveDialog=async(params:{source:'browser'|'mobile-device'|'device';row:FileRow}|{source:'drive';driveItem:DriveBrowseItem})=>{
    setFormError('');
    setMoveTargets([]);
    setSelectedMoveKey('');
    setMoveTargetsLoading(true);

    if(params.source==='drive'){
      const item=params.driveItem;
      setDialog({kind:'move',source:'drive',driveItem:item,originLabel:activeDrivePathLabel});
      try{
        const token=driveToken||(await getAccessToken());
        if(!token){
          throw new Error('Google Drive 접근 토큰이 없습니다. 먼저 Google 로그인 또는 Drive 목록 불러오기를 진행해 주세요.');
        }
        const folders:DriveFolderOption[]=await listDriveDestinationFolders(token,{
          excludeFolderId:item.isFolder?item.id:undefined,
        });
        const currentParents=new Set(item.parents||[]);
        if(activeDriveFolderId)currentParents.add(activeDriveFolderId);
        const options:MoveTargetOption[]=folders
          .filter(folder=>!currentParents.has(folder.id))
          .map(folder=>({
            key:`drive:${folder.id}`,
            label:`Google Drive · ${folder.name}`,
            kind:'drive' as const,
            driveFolderId:folder.id,
          }));
        setMoveTargets(options);
        if(options.length>0)setSelectedMoveKey(options[0].key);
      }catch(err:any){
        setFormError(err?.message||'이동할 Google Drive 폴더 목록을 불러오지 못했어요.');
      }finally{
        setMoveTargetsLoading(false);
      }
      return;
    }

    const row=params.row;
    const originLabel=location;
    setDialog({kind:'move',source:params.source,row,originLabel});
    try{
      const options:MoveTargetOption[]=[];
      if(params.source==='browser'||params.source==='mobile-device'){
        if(params.source!=='browser'){
          options.push({key:'stored:browser',label:'이 브라우저 · 저장한 파일',kind:'stored',storedDestination:'browser'});
        }
        if(params.source!=='mobile-device'){
          options.push({key:'stored:mobile-device',label:'태블릿 기기 파일 · 저장한 파일',kind:'stored',storedDestination:'mobile-device'});
        }
        if(directory){
          const permittedFolders=await listDeviceFolders(directory);
          for(const folder of permittedFolders){
            options.push({
              key:`device:${folder.pathKey}`,
              label:`기기 · ${folder.label}`,
              kind:'device',
              deviceTarget:folder,
            });
          }
        }
      }else if(params.source==='device'){
        if(!directory){
          throw new Error('연결된 기기 폴더를 찾지 못했습니다.');
        }
        const permittedFolders=await listDeviceFolders(directory);
        const sourcePath=row.pathKey||(currentDevicePathKey?`${currentDevicePathKey}/${row.name}`:row.name);
        for(const folder of permittedFolders){
          if(folder.pathKey===currentDevicePathKey)continue;
          if(row.kind==='directory'&&isSameOrDescendantPath(sourcePath,folder.pathKey))continue;
          options.push({
            key:`device:${folder.pathKey}`,
            label:`기기 · ${folder.label}`,
            kind:'device',
            deviceTarget:folder,
          });
        }
      }
      setMoveTargets(options);
      if(options.length>0)setSelectedMoveKey(options[0].key);
    }catch(err:any){
      setFormError(err?.message||'이동 가능한 대상 폴더 목록을 불러오지 못했어요.');
    }finally{
      setMoveTargetsLoading(false);
    }
  };

  const openDeleteDialog=(params:{source:'browser'|'mobile-device'|'device';row:FileRow}|{source:'drive';driveItem:DriveBrowseItem})=>{
    setFormError('');
    setDeleteScope('list-only');
    setRealDeleteConfirmed(false);
    if(params.source==='drive'){
      setDialog({kind:'delete',source:'drive',driveItem:params.driveItem,originLabel:activeDrivePathLabel});
    }else{
      setDialog({kind:'delete',source:params.source,row:params.row,originLabel:location});
    }
  };

  const submit=async(e:React.FormEvent)=>{e.preventDefault();if(!dialog||busy)return;setFormError('');setBusy(true);try {
    if(dialog.kind==='shortcut'){
      const trimmedTarget=formTarget.trim();
      if(!formName.trim()||!isValidShortcutTarget(trimmedTarget)){
        const classified=classifyShortcutTarget(trimmedTarget);
        throw new Error(classified.kind==='invalid'&&classified.reason?classified.reason:'이름과 유효한 패키지명(com.xxx.xxx)·딥링크·웹 주소를 입력해 주세요.');
      }
      const classified=classifyShortcutTarget(trimmedTarget);
      const normalizedTarget=classified.kind==='android-package'?classified.packageName:trimmedTarget;
      const list=[...(dialog.group==='pc'?pc:tablet)];
      list[dialog.index]={name:formName.trim(),target:normalizedTarget};
      const saved=await saveConvenienceShortcuts(dialog.group,list);
      (dialog.group==='pc'?setPc:setTablet)(saved);
      setNotice(`「${formName.trim()}」 바로가기를 저장했어요.`);
    }
    else if(dialog.kind==='drive'){const url=new URL(formTarget.trim());if(url.protocol!=='https:'||url.hostname!=='drive.google.com')throw new Error('Google Drive 폴더 주소를 입력해 주세요.');const folder={name:formName.trim()||'내 Drive',url:url.href};const saved=await saveConvenienceDrive(folder);setDrive(saved);setDestination('drive');setNotice('Drive 폴더 링크를 등록했어요.');}
    else if(dialog.kind==='folder'){if(!safeName(formName))throw new Error('폴더 이름을 확인해 주세요.');await current.getDirectoryHandle(formName.trim(),{create:true});setNotice(`「${formName.trim()}」 폴더를 만들었어요.`);}
    else if(dialog.kind==='move'){
      const chosen=moveTargets.find(t=>t.key===selectedMoveKey);
      if(!chosen){
        throw new Error('이동할 대상 폴더를 선택해 주세요.');
      }
      if(dialog.source==='drive'){
        const token=driveToken||(await getAccessToken());
        if(!token)throw new Error('Google Drive 인증 토큰이 만료되었습니다. 다시 로그인 후 시도해 주세요.');
        await moveDriveItem(token,dialog.driveItem,chosen.driveFolderId!);
        setNotice(`「${dialog.driveItem.name}」을(를) ${chosen.label}(으)로 이동했어요.`);
      }else if(dialog.source==='device'){
        if(!chosen.deviceTarget?.handle)throw new Error('이동할 대상 기기 폴더 핸들을 찾지 못했습니다.');
        const sourcePath=dialog.row.pathKey||(currentDevicePathKey?`${currentDevicePathKey}/${dialog.row.name}`:dialog.row.name);
        await moveDeviceEntry({
          sourceParentHandle:current,
          targetParentHandle:chosen.deviceTarget.handle,
          entry:dialog.row,
          sourcePathKey:sourcePath,
          targetPathKey:chosen.deviceTarget.pathKey,
        });
        setNotice(`「${dialog.row.name}」을(를) ${chosen.label}(으)로 이동했어요.`);
      }else{
        if(!dialog.row.file)throw new Error('이동할 파일 데이터를 찾지 못했습니다.');
        const result=await moveStoredFile({
          file:dialog.row.file,
          fromDestination:dialog.source,
          toDestination:chosen.kind==='device'?'device':chosen.storedDestination!,
          targetDeviceHandle:chosen.deviceTarget?.handle,
        });
        setNotice(`「${result.finalName}」 파일을 ${chosen.label}(으)로 이동했어요.`);
      }
    }
    else if(dialog.kind==='delete'){
      if(deleteScope==='real-delete'&&!realDeleteConfirmed){
        throw new Error('실제 파일 삭제 확인란에 체크해 주세요.');
      }
      if(dialog.source==='drive'){
        if(deleteScope==='list-only'){
          addHiddenEntryKey('drive',dialog.driveItem.id);
          setNotice(`「${dialog.driveItem.name}」을(를) 사이버 토끼 OS 목록에서만 제거했어요. Google Drive 실제 파일은 보존됩니다.`);
        }else{
          const token=driveToken||(await getAccessToken());
          if(!token)throw new Error('Google Drive 인증 토큰이 만료되었습니다. 다시 로그인 후 시도해 주세요.');
          await trashDriveItem(token,dialog.driveItem);
          setNotice(`「${dialog.driveItem.name}」을(를) Google Drive 휴지통으로 이동했어요.`);
        }
      }else if(dialog.source==='device'){
        if(deleteScope==='list-only'){
          const key=dialog.row.pathKey||(currentDevicePathKey?`${currentDevicePathKey}/${dialog.row.name}`:dialog.row.name);
          addHiddenEntryKey('device',key);
          setNotice(`「${dialog.row.name}」을(를) 사이버 토끼 OS 목록에서만 제거했어요. 기기 실제 파일은 보존됩니다.`);
        }else{
          await deleteDeviceEntry(current,dialog.row);
          setNotice(`「${dialog.row.name}」 실제 ${dialog.row.kind==='directory'?'폴더':'파일'}을 기기 폴더에서 삭제했어요.`);
        }
      }else{
        if(deleteScope==='real-delete'){
          throw new Error('웹/Android 환경에서 파일 선택으로 등록한 기기 원본 파일은 앱에서 직접 삭제할 수 없습니다.');
        }
        if(!dialog.row.file)throw new Error('삭제할 파일 정보를 찾지 못했습니다.');
        await deleteBrowserFile(dialog.row.file.id,dialog.source);
        setNotice(`「${dialog.row.name}」을(를) 사이버 토끼 OS 목록에서 제거했어요. 기기 원본 파일은 보존됩니다.`);
      }
    }
    setDialog(null);await refresh();
  }catch(error:any){setFormError(error.message||'작업을 완료하지 못했어요.');}finally{setBusy(false);}};
  const openFile=async(row:FileRow)=>{if(row.kind==='directory'){setTrail(previous=>[...previous,row.handle]);return;}try {const file=row.file?.blob||await row.handle.getFile();downloadBlob(file,row.name);}catch(error:any){setNotice(error.message||'파일을 열지 못했어요.');}};
  const openDriveItem=async(item:DriveBrowseItem)=>{
    if(item.isFolder){
      setDriveTrail(prev=>[...prev,{id:item.id,name:item.name}]);
      return;
    }
    try{
      const token=driveToken||(await getAccessToken());
      if(!token)throw new Error('Google Drive 인증 토큰이 필요합니다.');
      const result=await downloadDriveFileBlob(token,item);
      if(result.openedExternalUrl){
        openExternalWebAnchor(result.openedExternalUrl);
      }else{
        downloadBlob(result.blob,result.fileName);
      }
    }catch(error:any){
      setNotice(error?.message||'Google Drive 파일을 열지 못했어요.');
    }
  };
  const iconComponents=[Monitor,Folder,Box,Settings];
  const topPos = state.position.y || 12;
  return <section ref={ref} data-window-id="convenience" data-feature-version="1116-FIX06" role="dialog" aria-label="편의성" onPointerDownCapture={()=>bringToFront('convenience')} className="convenience-window conv-reference" style={{...drag.windowStyle,left:state.isMaximized?6:state.position.x||'max(8px, calc((100vw - 1180px) / 2))',top:state.isMaximized?6:topPos,width:state.isMaximized?'auto':state.size.width,height:state.isMaximized?'auto':state.size.height,maxWidth:state.isMaximized?'none':'calc(100vw - 12px)',maxHeight:state.isMaximized?'none':`calc(100dvh - ${Math.max(66,topPos+62)}px)`,right:state.isMaximized?6:undefined,bottom:state.isMaximized?'calc(58px + env(safe-area-inset-bottom, 0px))':undefined,zIndex:getZIndex('convenience')}}>
    <style data-cyber-feature-style="convenience-v4">{CONVENIENCE_STYLES_V4}</style>
    <div className="conv-ambient-bg" aria-hidden="true">
      <div className="conv-sakura-glow" />
      <div className="conv-sakura-glow-left" />
      <svg className="conv-cityscape" viewBox="0 0 1200 540" preserveAspectRatio="none" fill="none">
        <defs>
          <linearGradient id="convSkyNeon" x1="0" y1="0" x2="1" y2="1">
            <stop offset="0%" stopColor="#1b1448" stopOpacity="0.85" />
            <stop offset="52%" stopColor="#35186b" stopOpacity="0.72" />
            <stop offset="100%" stopColor="#4c1b6f" stopOpacity="0.82" />
          </linearGradient>
          <linearGradient id="convCityFar" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#2c195c" stopOpacity="0.92" />
            <stop offset="100%" stopColor="#140b30" stopOpacity="0.96" />
          </linearGradient>
          <linearGradient id="convCityNear" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#1c0f40" stopOpacity="0.95" />
            <stop offset="100%" stopColor="#0d0720" stopOpacity="0.98" />
          </linearGradient>
          <radialGradient id="convHorizonGlow" cx="50%" cy="62%" r="52%">
            <stop offset="0%" stopColor="#c458ff" stopOpacity="0.34" />
            <stop offset="55%" stopColor="#2ee2ff" stopOpacity="0.16" />
            <stop offset="100%" stopColor="#12082b" stopOpacity="0" />
          </radialGradient>
          <radialGradient id="convBlossomGlow" cx="50%" cy="50%" r="50%">
            <stop offset="0%" stopColor="#ffeaf8" stopOpacity="0.98" />
            <stop offset="48%" stopColor="#ff88df" stopOpacity="0.88" />
            <stop offset="100%" stopColor="#ff4ac8" stopOpacity="0" />
          </radialGradient>
        </defs>
        <rect width="1200" height="540" fill="url(#convSkyNeon)" />
        <rect width="1200" height="540" fill="url(#convHorizonGlow)" />
        <path d="M0 540V195H48V135H104V215H148V86H212V190H256V118H318V238H360V72H422V178H470V114H528V224H576V96H638V198H688V64H748V205H796V128H858V228H906V88H968V186H1016V120H1076V214H1124V108H1176V192H1200V540Z" fill="url(#convCityFar)" />
        <g fill="#42ecff" opacity="0.58">
          <rect x="160" y="102" width="4" height="44" /><rect x="172" y="114" width="3" height="56" /><rect x="184" y="106" width="4" height="38" />
          <rect x="374" y="90" width="4" height="68" /><rect x="388" y="84" width="3" height="80" /><rect x="402" y="98" width="4" height="54" />
          <rect x="702" y="80" width="4" height="72" /><rect x="716" y="94" width="3" height="60" /><rect x="728" y="88" width="4" height="48" />
          <rect x="920" y="104" width="4" height="64" /><rect x="934" y="116" width="3" height="54" /><rect x="1138" y="122" width="4" height="52" />
          <rect x="148" y="84" width="64" height="2" /><rect x="360" y="70" width="62" height="2" /><rect x="688" y="62" width="60" height="2" /><rect x="906" y="86" width="62" height="2" />
        </g>
        <g fill="#ff74dc" opacity="0.56">
          <rect x="62" y="152" width="4" height="46" /><rect x="76" y="164" width="4" height="38" />
          <rect x="272" y="136" width="4" height="54" /><rect x="288" y="148" width="3" height="44" />
          <rect x="484" y="132" width="4" height="52" /><rect x="590" y="114" width="4" height="62" /><rect x="604" y="124" width="3" height="54" />
          <rect x="812" y="146" width="4" height="50" /><rect x="1032" y="138" width="4" height="56" /><rect x="1046" y="150" width="3" height="46" />
          <rect x="576" y="94" width="62" height="2" /><rect x="1016" y="118" width="60" height="2" />
        </g>
        <path d="M0 540V275H66V218H132V300H184V178H254V286H306V230H380V318H434V168H504V272H560V220H638V304H696V186H766V292H824V212H896V308H956V162H1026V274H1084V222H1152V294H1200V540Z" fill="url(#convCityNear)" />
        <g fill="#5ef0ff" opacity="0.62">
          <rect x="198" y="198" width="5" height="78" /><rect x="212" y="212" width="3" height="64" /><rect x="226" y="204" width="4" height="72" />
          <rect x="450" y="190" width="5" height="90" /><rect x="466" y="206" width="3" height="74" /><rect x="480" y="196" width="4" height="82" />
          <rect x="712" y="208" width="5" height="80" /><rect x="728" y="220" width="3" height="68" /><rect x="742" y="212" width="4" height="74" />
          <rect x="972" y="184" width="5" height="94" /><rect x="988" y="200" width="3" height="78" /><rect x="1002" y="192" width="4" height="84" />
        </g>
        <g fill="#ff8ce4" opacity="0.55">
          <rect x="80" y="236" width="32" height="3" /><rect x="80" y="248" width="24" height="2" />
          <rect x="320" y="246" width="42" height="3" /><rect x="326" y="258" width="30" height="2" />
          <rect x="574" y="240" width="40" height="3" /><rect x="580" y="252" width="28" height="2" />
          <rect x="838" y="232" width="42" height="3" /><rect x="844" y="244" width="28" height="2" />
          <rect x="1096" y="242" width="40" height="3" /><rect x="1102" y="254" width="28" height="2" />
          <rect x="12" y="346" width="1176" height="2" opacity="0.32" />
        </g>
        <g fill="#c97aff" opacity="0.45">
          <rect x="148" y="314" width="22" height="4" /><rect x="266" y="302" width="28" height="4" />
          <rect x="518" y="294" width="26" height="4" /><rect x="652" y="318" width="24" height="4" />
          <rect x="782" y="304" width="30" height="4" /><rect x="912" y="318" width="24" height="4" />
          <rect x="1040" y="298" width="26" height="4" />
        </g>
        {/* Sakura branches extending down from top-right & left edge matching the banner */}
        <g className="conv-sakura-branches">
          <path d="M1210 10C1110 28 1030 62 945 112C890 144 845 166 785 186" stroke="#361442" strokeWidth="7" strokeLinecap="round" />
          <path d="M1210 10C1110 28 1030 62 945 112C890 144 845 166 785 186" stroke="#c85ce2" strokeWidth="1.4" strokeOpacity="0.65" strokeLinecap="round" />
          <path d="M1070 46C1050 86 1020 116 978 148" stroke="#361442" strokeWidth="4.5" strokeLinecap="round" />
          <path d="M1156 32C1132 76 1104 114 1068 146" stroke="#361442" strokeWidth="4" strokeLinecap="round" />
          <path d="M-10 38C48 56 96 84 148 126" stroke="#361442" strokeWidth="5.5" strokeLinecap="round" />
          <path d="M-10 38C48 56 96 84 148 126" stroke="#c85ce2" strokeWidth="1.2" strokeOpacity="0.55" strokeLinecap="round" />
          <g>
            {[
              [1160,26,22],[1112,48,26],[1062,62,20],[1014,88,24],[964,116,22],[910,142,19],[846,166,18],[792,184,14],
              [1038,110,18],[984,146,16],[1132,76,20],[1088,124,17],[1178,64,21],[1146,112,16],
              [42,58,20],[88,82,18],[132,114,16],[22,94,15]
            ].map(([cx,cy,r],idx)=>(
              <g key={idx}>
                <circle cx={cx} cy={cy} r={r * 1.45} fill="url(#convBlossomGlow)" opacity="0.52" />
                <circle cx={cx - r * 0.36} cy={cy - r * 0.22} r={r * 0.38} fill="#ffb8eb" opacity="0.92" />
                <circle cx={cx + r * 0.36} cy={cy - r * 0.22} r={r * 0.38} fill="#ff9ee3" opacity="0.92" />
                <circle cx={cx - r * 0.24} cy={cy + r * 0.32} r={r * 0.38} fill="#ffcbf1" opacity="0.90" />
                <circle cx={cx + r * 0.24} cy={cy + r * 0.32} r={r * 0.38} fill="#ff8ad9" opacity="0.92" />
                <circle cx={cx} cy={cy - r * 0.42} r={r * 0.36} fill="#ffe0f7" opacity="0.95" />
                <circle cx={cx} cy={cy} r={r * 0.2} fill="#fff3fc" />
              </g>
            ))}
          </g>
        </g>
      </svg>
      {SAKURA_PETALS.map((p,i)=><span key={i} className="conv-petal" style={{left:p.left,width:p.w,height:p.h,'--petal-d':p.d,'--petal-delay':p.delay,'--petal-x':p.x,'--petal-r':p.r,'--petal-o':p.o} as React.CSSProperties} />)}
    </div>
    <header {...drag.titleBarProps} className={`conv-art-header ${drag.titleBarProps.className || ''}`}><img src="/assets/aistudio/Screenshot_20261116-182053_17554013.png" alt="" draggable={false}/><h1 className="conv-sr-only">편의성 · Cyber Rabbit OS</h1><nav aria-label="편의성 창 제어" data-no-drag="true" onPointerDown={e=>e.stopPropagation()} onMouseDown={e=>e.stopPropagation()} onTouchStart={e=>e.stopPropagation()}><CyberWindowControls windowId="convenience" windowLabel="편의성"/></nav></header>
    <div className="conv-reference-body">
      <section className="conv-panel conv-programs"><h2><Monitor/> 프로그램 바로가기</h2><div className="conv-pc-grid">{pc.map((item,i)=>{const Icon=iconComponents[i];return <div className="conv-shortcut" key={i}><button type="button" className="conv-shortcut-open" onClick={()=>{void openShortcut(item,'pc',i);}}><Icon/><strong>{item.name}</strong></button><button type="button" className="conv-edit" aria-label={`${item.name} 편집`} onClick={()=>editShortcut('pc',i)}><Pencil/></button></div>;})}</div></section>
      <section className="conv-panel conv-calendar">
        <div className="conv-month">
          <div className="conv-month-nav">
            <button type="button" onClick={()=>setMonth(v=>new Date(v.getFullYear(),v.getMonth()-1,1))} aria-label="이전 달"><ChevronLeft/></button>
            <h2>{month.getFullYear()}년 {month.getMonth()+1}월</h2>
            <button type="button" onClick={()=>setMonth(v=>new Date(v.getFullYear(),v.getMonth()+1,1))} aria-label="다음 달"><ChevronRight/></button>
          </div>
          <button
            type="button"
            className="conv-cal-refresh-btn"
            disabled={calendarSyncing}
            aria-label="Google Drive 달력 세이브 새로고침"
            title="Google Drive에서 최신 다이어리 달력 세이브를 다시 불러옵니다 (읽기 전용)"
            onClick={()=>{void handleManualCalendarRefresh();}}
          >
            <RefreshCw className={calendarSyncing?'conv-spin':undefined}/>
            <span>{calendarSyncing?'불러오는 중…':'새로고침'}</span>
          </button>
        </div>
        {calendarSyncError&&(
          <div className="conv-cal-sync-error" role="alert">
            <span>{calendarSyncError}</span>
            <button type="button" aria-label="달력 오류 안내 닫기" onClick={()=>setCalendarSyncError('')}><X/></button>
          </div>
        )}
        <div className="conv-days">
          {WEEK.map((d,i)=><b key={d} data-weekday={i}>{d}</b>)}
          {days.map((day,i)=>{
            const key=day?formatDateKey(month.getFullYear(),month.getMonth()+1,day):'';
            const summary=key?monthSummary[key]:undefined;
            return <button type="button" disabled={!day} key={i} data-weekday={i%7} data-today={day===now.getDate()&&month.getMonth()===now.getMonth()&&month.getFullYear()===now.getFullYear()} data-has-entry={summary?'true':undefined} aria-pressed={!!day&&selectedDateKey===key} onClick={()=>{if(key)setSelected(key);}} aria-label={day?`${month.getFullYear()}년 ${month.getMonth()+1}월 ${day}일${summary?` (일정·기록 ${summary.total}건)`:''}`:undefined}><span>{day||''}</span>{summary&&<span className="conv-day-dots" aria-hidden="true">{summary.hasSchedule&&<i className="is-schedule"/>}{summary.hasDiary&&<i className="is-diary"/>}{!summary.hasSchedule&&!summary.hasDiary&&<i className="is-other"/>}</span>}</button>;
          })}
        </div>
        <div className="conv-calendar-preview" aria-label="선택한 날짜 일정 프리뷰">
          <div className="conv-preview-head">
            <strong>{selectedDateKey.slice(5).replace('-','.')} ({selectedEntries.length}건)</strong>
          </div>
          {selectedEntries.length>0?<div className="conv-preview-list">{selectedEntries.slice(0,3).map(entry=><div key={entry.id} className="conv-preview-item"><span className="conv-preview-dot" style={{backgroundColor:DIARY_CATEGORY_META[entry.category].dotColor}}/>{entry.time&&<span className="conv-preview-time">{entry.time}</span>}<span className={`conv-preview-title${entry.completed?' is-done':''}`}>{entry.title}</span></div>)}</div>:<p className="conv-preview-empty">등록된 일정·다이어리가 없어요.</p>}
        </div>
        <div
          className="conv-cal-hud"
          data-tone={calendarHud.tone}
          data-pulse={calendarHudPulse?'true':undefined}
          role="status"
          aria-live="polite"
          title={`${calendarHud.statusLabel} · ${calendarHud.detailLabel} · ${calendarHud.lastSyncedLabel}`}
        >
          <span className="conv-cal-hud-status">
            <i className="conv-cal-hud-dot" aria-hidden="true"/>
            <span className="conv-cal-hud-label">{calendarHud.statusLabel}</span>
            <span className="conv-cal-hud-detail">{calendarHud.detailLabel}</span>
          </span>
          <span className="conv-cal-hud-time">{calendarHud.lastSyncedLabel}</span>
        </div>
      </section>
      <section className="conv-panel conv-drop" data-dragging={dragging} onDragOver={e=>{e.preventDefault();setDragging(true);}} onDragLeave={e=>{if(!e.currentTarget.contains(e.relatedTarget as Node))setDragging(false);}} onDrop={e=>{e.preventDefault();setDragging(false);void saveFiles(e.dataTransfer.files);}}><button type="button" disabled={busy||destination==='drive'} className="conv-drop-target" onClick={()=>fileInput.current?.click()}><UploadCloud/><strong>{busy?'파일 저장 중…':'파일 드롭'}</strong><span>여기에 파일을 드래그하거나<br/>클릭하여 업로드하세요.</span></button><input ref={fileInput} disabled={busy||destination==='drive'} type="file" multiple aria-label="업로드할 파일 선택" hidden onChange={e=>{void saveFiles(e.target.files);e.currentTarget.value='';}}/><small>저장 위치 (파일 보기와 동일)<b>{location}</b></small></section>
      <section className="conv-panel conv-files">
        <div className="conv-files-heading">
          <h2><FolderOpen/> 저장한 파일 보기 &amp; 관리</h2>
          <button type="button" aria-label="파일 목록 새로고침" onClick={()=>{void refresh();}}><RefreshCw/></button>
        </div>
        <div className="conv-actions">
          <button type="button" onClick={()=>{setFormName('');setFormTarget('');setDialog({kind:'drive'});}}><FolderPlus/> Drive 폴더 링크 등록</button>
          <button type="button" onClick={()=>{deviceFileInputRef.current?.click();}}><HardDrive/> 기기 파일 선택</button>
        </div>
        <input ref={deviceFileInputRef} type="file" multiple style={{display:'none'}} aria-hidden="true" onChange={async (e) => { const files = e.target.files; if (files?.length) { try { const count = await saveConvenienceFiles(files, 'mobile-device'); setDestination('mobile-device'); await refresh(); setNotice(`선택한 파일 ${count}개를 태블릿 기기 파일 목록에 추가했어요.`); } catch (err: any) { setNotice(err.message || '파일을 추가하지 못했어요.'); } e.currentTarget.value = ''; } }} />
        <select aria-label="파일 저장 위치" value={destination} onChange={e=>{setDestination(e.target.value as typeof destination);setTrail([]);setDriveTrail([]);setNotice('');}}>
          <option value="browser">이 브라우저 · 저장한 파일</option>
          <option value="mobile-device">태블릿 기기 파일</option>
          {directory&&<option value="device">기기 · {directory.name}</option>}
          <option value="drive">Google Drive · {drive?.name||'클라우드 백업'}</option>
        </select>
        <div className="conv-file-tools">
          <button
            type="button"
            aria-label="상위 폴더"
            disabled={destination==='drive'?!driveTrail.length:!trail.length}
            onClick={()=>{
              if(destination==='drive')setDriveTrail(v=>v.slice(0,-1));
              else setTrail(v=>v.slice(0,-1));
            }}
          >
            <ArrowUp/>
          </button>
          <button type="button" disabled={destination!=='device'||busy||!deviceWritable} onClick={()=>{setFormName('');setDialog({kind:'folder'});}}>새 폴더</button>
          {destination==='device'&&hiddenDeviceCount>0&&(
            <button
              type="button"
              title="목록에서 제거했던 기기 항목 다시 표시"
              onClick={()=>{clearHiddenEntryKeys('device');void refresh();setNotice('목록에서 제거했던 기기 항목을 다시 표시했어요.');}}
            >
              <RotateCcw/> 숨김 복구 ({hiddenDeviceCount})
            </button>
          )}
          {destination==='drive'&&hiddenDriveCount>0&&(
            <button
              type="button"
              title="목록에서 제거했던 Google Drive 항목 다시 표시"
              onClick={()=>{clearHiddenEntryKeys('drive');void refresh();setNotice('목록에서 제거했던 Google Drive 항목을 다시 표시했어요.');}}
            >
              <RotateCcw/> 숨김 복구 ({hiddenDriveCount})
            </button>
          )}
          <span>{destination==='drive'?(driveToken?`${driveRows.length}개 항목`:''):`${rows.length}개 항목`}</span>
        </div>
        {destination==='drive'?(
          <div className="conv-file-list" style={{paddingTop:4}}>
            {driveToken&&(
              <>
                <p className="conv-drive-path" title={activeDrivePathLabel}>{activeDrivePathLabel}</p>
                {driveBrowseError&&(
                  <p className="conv-drive-hint" style={{color:'#ff9bb7',marginBottom:6}} role="alert">{driveBrowseError}</p>
                )}
                <div className="conv-file-labels"><span>파일·폴더명</span><span>유형 / 수정일</span><span>관리</span></div>
                {driveLoading?(
                  <div className="conv-empty-files"><p>Google Drive 항목을 불러오는 중…</p></div>
                ):driveRows.length?(
                  driveRows.map(item=>(
                    <div className="conv-file-row" key={item.id}>
                      <button type="button" title={item.name} onClick={()=>{void openDriveItem(item);}}>
                        {item.isFolder?<Folder/>:<Download/>}
                        <span>{item.name}</span>
                      </button>
                      <small>{item.isFolder?'폴더':item.modifiedTime?new Date(item.modifiedTime).toLocaleDateString('ko-KR'):''}</small>
                      <div>
                        <button
                          type="button"
                          disabled={item.canMove===false}
                          title={item.canMove===false?'권한이 없어 이동할 수 없는 항목입니다':`${item.name} 이동`}
                          aria-label={`${item.name} 이동`}
                          onClick={()=>{void openMoveDialog({source:'drive',driveItem:item});}}
                        >
                          <FolderInput/> 이동
                        </button>
                        <button
                          type="button"
                          title={`${item.name} 삭제`}
                          aria-label={`${item.name} 삭제`}
                          onClick={()=>openDeleteDialog({source:'drive',driveItem:item})}
                        >
                          <Trash2/>
                        </button>
                      </div>
                    </div>
                  ))
                ):(
                  <div className="conv-empty-files">
                    <FolderOpen/>
                    <p>이 Google Drive 폴더에 표시할 항목이 없어요.</p>
                  </div>
                )}
              </>
            )}
            <div className={driveToken?'conv-drive-section-divider':undefined}>
              <GoogleDriveBackupPanel compact createBackupBlob={createBackupBlob} onRestoreBlob={onRestoreBlob} onNotice={setNotice}/>
              {drive?.url&&<div style={{marginTop:8,display:'flex',justifyContent:'flex-end'}}><button type="button" onClick={()=>openExternalWebAnchor(drive.url!)}><ExternalLink/> 등록된 Drive 폴더 열기 ({drive.name})</button></div>}
            </div>
          </div>
        ):(
          <div className="conv-file-list">
            <div className="conv-file-labels"><span>파일·폴더명</span><span>유형 / 수정일</span><span>관리</span></div>
            {rows.length?rows.map((row,i)=>{
              const canMoveRow=destination==='device'?deviceWritable:Boolean(row.file);
              return (
                <div className="conv-file-row" key={row.file?.id||row.pathKey||`${row.name}-${i}`}>
                  <button type="button" title={row.name} onClick={()=>{void openFile(row);}}>
                    {row.kind==='directory'?<Folder/>:<Download/>}
                    <span>{row.name}</span>
                  </button>
                  <small>{row.kind==='directory'?'폴더':new Date(row.modified||0).toLocaleDateString('ko-KR')}</small>
                  <div>
                    <button
                      type="button"
                      disabled={!canMoveRow}
                      title={canMoveRow?`${row.name} 이동`:'접근 권한이 없어 이동할 수 없습니다'}
                      aria-label={`${row.name} 이동`}
                      onClick={()=>{void openMoveDialog({source:destination,row});}}
                    >
                      <FolderInput/> 이동
                    </button>
                    <button
                      type="button"
                      title={`${row.name} 삭제`}
                      aria-label={`${row.name} 삭제`}
                      onClick={()=>openDeleteDialog({source:destination,row})}
                    >
                      <Trash2/>
                    </button>
                  </div>
                </div>
              );
            }):(
              <div className="conv-empty-files">
                <FolderOpen/>
                <p>이 폴더에는 파일이 없어요.</p>
                <small>왼쪽 파일 드롭에서 업로드하면 여기에 표시돼요.</small>
              </div>
            )}
          </div>
        )}
      </section>
      <section className="conv-panel conv-tablet">
        <h2><Smartphone/> 태블릿용 바로가기</h2>
        <div className="conv-tablet-grid">
          {tablet.map((item,i)=>(
            <div className="conv-shortcut" key={i}>
              <button type="button" className="conv-shortcut-open" title={item.target?`${item.name} (${getShortcutSubtitle(item.target)})`:`${item.name} (앱 지정하기)`} onClick={()=>{void openShortcut(item,'tablet',i);}}>
                {renderTabletShortcutIcon(item.target,i)}
                <strong>{item.name}</strong>
                <small className="conv-shortcut-sub">{getShortcutSubtitle(item.target)}</small>
              </button>
              <button type="button" className="conv-edit" aria-label={`${item.name} 편집`} onClick={()=>editShortcut('tablet',i)}>
                <Pencil/>
              </button>
            </div>
          ))}
        </div>
      </section>
    </div>
    {launchToast&&(
      <div className={`conv-launch-toast${launchToast.tone==='warn'?' is-warn':''}`} role="status">
        <span>{launchToast.text}</span>
        <button type="button" aria-label="안내 닫기" onClick={()=>setLaunchToast(null)}><X/></button>
      </div>
    )}
    <footer className="conv-notice" role="status">{notice||`저장 위치 · ${location}`}</footer>
    <div className="conv-fg-petals" aria-hidden="true">
      {FG_SAKURA_PETALS.map((p,i)=><span key={i} className="conv-petal conv-petal-fg" style={{left:p.left,width:p.w,height:p.h,'--petal-d':p.d,'--petal-delay':p.delay,'--petal-x':p.x,'--petal-r':p.r,'--petal-o':p.o} as React.CSSProperties} />)}
    </div>
    {dialog&&(()=>{
      const classifiedTarget=dialog.kind==='shortcut'?classifyShortcutTarget(formTarget):null;
      const matchedPreset=dialog.kind==='shortcut'?findMatchingTabletPreset(formTarget):null;
      return (
        <div className="conv-dialog-backdrop">
          <form
            ref={dialogRef}
            className="conv-dialog"
            role="dialog"
            aria-modal="true"
            aria-labelledby="conv-dialog-title"
            onSubmit={submit}
            onKeyDown={e=>{
              if(e.key!=='Tab')return;
              const list=Array.from(e.currentTarget.querySelectorAll<HTMLElement>('button:not(:disabled), input, select'));
              const first=list[0],last=list[list.length-1];
              if(e.shiftKey&&document.activeElement===first){e.preventDefault();last?.focus();}
              else if(!e.shiftKey&&document.activeElement===last){e.preventDefault();first?.focus();}
            }}
          >
            <h2 id="conv-dialog-title">
              {dialog.kind==='shortcut'
                ?(dialog.group==='tablet'?'태블릿 앱 바로가기 설정':'프로그램 바로가기 편집')
                :dialog.kind==='drive'
                  ?'Drive 폴더 등록'
                  :dialog.kind==='folder'
                    ?'새 폴더'
                    :dialog.kind==='move'
                      ?`${(dialog.source==='drive'?dialog.driveItem.isFolder:dialog.row.kind==='directory')?'폴더':'파일'} 이동 확인`
                      :`${(dialog.source==='drive'?dialog.driveItem.isFolder:dialog.row.kind==='directory')?'폴더':'파일'} 삭제 확인`}
            </h2>
            {dialog.kind==='move'?(()=>{
              const targetName=dialog.source==='drive'?dialog.driveItem.name:dialog.row.name;
              const isDir=dialog.source==='drive'?dialog.driveItem.isFolder:dialog.row.kind==='directory';
              const selectedTarget=moveTargets.find(t=>t.key===selectedMoveKey);
              return (
                <>
                  <div className="conv-dialog-summary">
                    <div className="conv-dialog-summary-row">
                      <span>이동 대상</span>
                      <strong>「{targetName}」 ({isDir?'폴더':'파일'})</strong>
                    </div>
                    <div className="conv-dialog-summary-row">
                      <span>원본 위치</span>
                      <strong>{dialog.originLabel}</strong>
                    </div>
                    <div className="conv-dialog-summary-row">
                      <span>이동할 위치</span>
                      <strong style={{color:'#7be7ff'}}>{selectedTarget?selectedTarget.label:'대상 폴더 선택 필요'}</strong>
                    </div>
                  </div>
                  <label>
                    이동할 대상 폴더 선택
                    <select
                      value={selectedMoveKey}
                      disabled={moveTargetsLoading||moveTargets.length===0||busy}
                      onChange={e=>{setSelectedMoveKey(e.target.value);setFormError('');}}
                    >
                      {moveTargetsLoading?(
                        <option value="">대상 폴더 목록을 불러오는 중…</option>
                      ):moveTargets.length===0?(
                        <option value="">이동 가능한 다른 폴더가 없습니다</option>
                      ):(
                        moveTargets.map(target=>(
                          <option key={target.key} value={target.key}>{target.label}</option>
                        ))
                      )}
                    </select>
                  </label>
                  {dialog.source==='drive'?(
                    <p>
                      현재 Google Drive 권한(<code>drive.file</code>)으로 허용되는 항목만 Drive 내 다른 폴더로 이동할 수 있습니다. 이동에 실패하면 원본은 그대로 유지됩니다.
                    </p>
                  ):dialog.source==='device'?(
                    <p>
                      사용자가 접근을 허용한 연결 폴더 내에서 안전하게 복사·검증 후 이동합니다. 실패 시 원본은 유지됩니다.
                      {!moveTargetsLoading&&moveTargets.length===0&&' 먼저 「새 폴더」로 이동할 대상 폴더를 만들어 주세요.'}
                    </p>
                  ):(
                    <p>
                      사이버 토끼 OS에 등록된 저장 공간 사이(또는 접근이 허용된 연결 폴더)로 안전하게 이동합니다. 실패 시 원본은 유지됩니다.
                    </p>
                  )}
                </>
              );
            })():dialog.kind==='delete'?(()=>{
              const targetName=dialog.source==='drive'?dialog.driveItem.name:dialog.row.name;
              const isDir=dialog.source==='drive'?dialog.driveItem.isFolder:dialog.row.kind==='directory';
              const canRealDelete=
                dialog.source==='drive'
                  ?dialog.driveItem.canTrash!==false
                  :dialog.source==='device'
                    ?deviceWritable
                    :false;
              const realDeleteDisabledReason=
                dialog.source==='drive'
                  ?'이 Google Drive 항목은 읽기 전용이거나 휴지통 이동 권한이 없어 실제 삭제할 수 없습니다.'
                  :dialog.source==='device'
                    ?'연결된 기기 폴더의 쓰기 권한이 없어 실제 파일을 삭제할 수 없습니다.'
                    :'웹/Android WebView 보안 정책상 파일 선택으로 불러온 기기 원본 파일은 앱에서 직접 삭제할 수 없습니다. 원본 삭제는 기기의 파일 앱에서 진행해 주세요.';
              return (
                <>
                  <div className="conv-dialog-summary">
                    <div className="conv-dialog-summary-row">
                      <span>삭제 대상</span>
                      <strong>「{targetName}」 ({isDir?'폴더':'파일'})</strong>
                    </div>
                    <div className="conv-dialog-summary-row">
                      <span>현재 위치</span>
                      <strong>{dialog.originLabel}</strong>
                    </div>
                    <div className="conv-dialog-summary-row">
                      <span>선택한 삭제 범위</span>
                      <strong style={{color:deleteScope==='real-delete'?'#ff8fb5':'#7be7ff'}}>
                        {deleteScope==='list-only'
                          ?'목록에서 제거 (실제 파일 보존)'
                          :dialog.source==='drive'
                            ?'실제 파일 삭제 (Google Drive 휴지통 이동)'
                            :'실제 파일 삭제 (연결된 기기 폴더에서 삭제)'}
                      </strong>
                    </div>
                  </div>
                  <div className="conv-choice-group" role="radiogroup" aria-label="삭제 범위 선택">
                    <label className="conv-choice-card" data-selected={deleteScope==='list-only'}>
                      <input
                        type="radio"
                        name="conv-delete-scope"
                        checked={deleteScope==='list-only'}
                        onChange={()=>{setDeleteScope('list-only');setRealDeleteConfirmed(false);setFormError('');}}
                      />
                      <div>
                        <strong>목록에서 제거 (권장 · 실제 파일 보존)</strong>
                        <small>
                          사이버 토끼 OS의 등록 목록에서만 제외합니다. {dialog.source==='drive'?'Google Drive의 실제 파일은 그대로 보존됩니다.':'기기 내부의 실제 원본 파일은 그대로 보존됩니다.'}
                        </small>
                      </div>
                    </label>
                    <label
                      className="conv-choice-card"
                      data-selected={deleteScope==='real-delete'}
                      data-danger="true"
                      data-disabled={!canRealDelete}
                    >
                      <input
                        type="radio"
                        name="conv-delete-scope"
                        disabled={!canRealDelete}
                        checked={deleteScope==='real-delete'}
                        onChange={()=>{if(canRealDelete){setDeleteScope('real-delete');setRealDeleteConfirmed(false);setFormError('');}}}
                      />
                      <div>
                        <strong>
                          {dialog.source==='drive'
                            ?'실제 파일 삭제 (Google Drive 휴지통으로 이동)'
                            :'실제 파일 삭제'}
                        </strong>
                        <small>
                          {!canRealDelete
                            ?realDeleteDisabledReason
                            :dialog.source==='drive'
                              ?'영구 삭제 대신 Google Drive 휴지통으로 먼저 이동합니다. 권한이 부족한 항목은 삭제되지 않고 오류가 표시됩니다.'
                              :`연결된 기기 폴더에서 실제 ${isDir?'폴더와 하위 항목을':'파일을'} 삭제합니다. 실행 시 시스템/브라우저의 폴더 권한 확인 절차를 거칩니다.`}
                        </small>
                      </div>
                    </label>
                  </div>
                  {deleteScope==='real-delete'&&canRealDelete&&(
                    <label className="conv-confirm-check">
                      <input
                        type="checkbox"
                        checked={realDeleteConfirmed}
                        onChange={e=>{setRealDeleteConfirmed(e.target.checked);setFormError('');}}
                      />
                      <span>
                        <AlertTriangle size={12} style={{display:'inline',verticalAlign:'-2px',marginRight:4}}/>
                        「{targetName}」의 {dialog.source==='drive'?'Google Drive 휴지통 이동':'실제 파일 삭제'}를 직접 확인했습니다.
                      </span>
                    </label>
                  )}
                </>
              );
            })():(
              <>
                {dialog.kind==='shortcut'&&(
                  <div className="conv-mode-tabs" role="tablist" aria-label="바로가기 실행 방식">
                    <button
                      type="button"
                      role="tab"
                      aria-selected={shortcutMode==='external'}
                      className={`conv-mode-tab${shortcutMode==='external'?' is-active':''}`}
                      onClick={()=>{
                        setShortcutMode('external');
                        if(APP_TARGETS.some(a=>a.id===formTarget))setFormTarget('');
                        setFormError('');
                      }}
                    >
                      {dialog.group==='tablet'?'설치된 앱 / 딥링크':'외부 앱 / 웹 주소'}
                    </button>
                    <button
                      type="button"
                      role="tab"
                      aria-selected={shortcutMode==='os'}
                      className={`conv-mode-tab${shortcutMode==='os'?' is-active':''}`}
                      onClick={()=>{
                        setShortcutMode('os');
                        if(!APP_TARGETS.some(a=>a.id===formTarget))setFormTarget(APP_TARGETS[0].id);
                        setFormError('');
                      }}
                    >
                      OS 내부 창 열기
                    </button>
                  </div>
                )}
                {dialog.kind==='shortcut'&&shortcutMode==='external'&&(
                  <div className="conv-preset-block">
                    <span>자주 쓰는 앱 프리셋 (클릭하여 선택)</span>
                    <div className="conv-preset-grid">
                      {TABLET_APP_PRESETS.map(preset=>{
                        const active=matchedPreset?.id===preset.id;
                        return (
                          <button
                            key={preset.id}
                            type="button"
                            className={`conv-preset-btn${preset.featured?' is-featured':''}${active?' is-active':''}`}
                            onClick={()=>{
                              setFormTarget(preset.packageName);
                              if(!nameTouched){
                                setFormName(preset.label);
                              }
                              setFormError('');
                            }}
                          >
                            {renderPresetIcon(preset.iconKey)}
                            <span>
                              <strong>{preset.label}</strong>
                              <small>{preset.packageName}</small>
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}
                <label>
                  이름
                  <input
                    value={formName}
                    required
                    maxLength={120}
                    onChange={e=>{
                      setFormName(e.target.value);
                      setNameTouched(true);
                    }}
                  />
                </label>
                {dialog.kind==='shortcut'&&(
                  shortcutMode==='os'?(
                    <label>
                      실행할 OS 창
                      <select
                        value={APP_TARGETS.some(a=>a.id===formTarget)?formTarget:APP_TARGETS[0].id}
                        onChange={e=>setFormTarget(e.target.value)}
                      >
                        {APP_TARGETS.map(a=><option key={a.id} value={a.id}>{a.name}</option>)}
                      </select>
                    </label>
                  ):(
                    <>
                      <label>
                        앱 패키지명 (com.xxx.xxx) 또는 딥링크 / 웹 URL
                        <input
                          className="conv-mono-input"
                          value={formTarget}
                          placeholder="예: com.cyberrabbit.diary, com.kakao.talk, youtube://"
                          required
                          onChange={e=>setFormTarget(e.target.value)}
                        />
                      </label>
                      {classifiedTarget?.kind==='android-package'&&(
                        <p className="conv-pkg-hint">
                          패키지 실행 대상: <b>{classifiedTarget.packageName}</b> (Android에서 설치된 앱 즉시 실행)
                        </p>
                      )}
                      {classifiedTarget?.kind==='deep-link'&&(
                        <p className="conv-pkg-hint">
                          딥링크 실행 대상: <b>{classifiedTarget.url}</b>
                        </p>
                      )}
                      {classifiedTarget?.kind==='web-url'&&(
                        <p className="conv-pkg-hint">
                          웹 주소 열기: <b>{classifiedTarget.url}</b>
                        </p>
                      )}
                      <p>
                        Android 태블릿(APK)에서는 Capacitor AppLauncher로 설치된 앱을 바로 실행하며, 웹 브라우저 테스트 시에는 안내 메시지가 표시됩니다.
                      </p>
                    </>
                  )
                )}
                {dialog.kind==='drive'&&(
                  <>
                    <label>
                      Drive 폴더 주소
                      <input
                        type="url"
                        value={formTarget}
                        placeholder="https://drive.google.com/drive/folders/…"
                        required
                        onChange={e=>setFormTarget(e.target.value)}
                      />
                    </label>
                    <p>등록한 폴더를 새 창에서 열어요.</p>
                  </>
                )}
              </>
            )}
            {formError&&<p role="alert" className="conv-form-error">{formError}</p>}
            <div className="conv-dialog-actions">
              <button type="button" disabled={busy} onClick={()=>setDialog(null)}>취소</button>
              <button
                type="submit"
                data-danger={dialog.kind==='delete'&&deleteScope==='real-delete'?'true':undefined}
                disabled={
                  busy
                  ||(dialog.kind==='move'&&(moveTargetsLoading||!selectedMoveKey))
                  ||(dialog.kind==='delete'&&deleteScope==='real-delete'&&!realDeleteConfirmed)
                }
              >
                {busy
                  ?'처리 중…'
                  :dialog.kind==='move'
                    ?'이 위치로 이동 확인'
                    :dialog.kind==='delete'
                      ?(deleteScope==='list-only'
                        ?'목록에서 제거'
                        :dialog.source==='drive'
                          ?'휴지통으로 이동'
                          :'실제 파일 삭제')
                      :'저장'}
              </button>
            </div>
          </form>
        </div>
      );
    })()}
    {!state.isMaximized&&!state.isPinned&&resize.resizeHandles}
  </section>;
}
