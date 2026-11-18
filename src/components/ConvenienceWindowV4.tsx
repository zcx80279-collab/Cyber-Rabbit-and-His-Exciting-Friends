import React, {useEffect, useMemo, useRef, useState} from 'react';
import {ArrowUp, BookHeart, Box, ChevronLeft, ChevronRight, Download, ExternalLink, Folder, FolderOpen, FolderPlus, HardDrive, Link2, Monitor, Pencil, RefreshCw, Settings, Smartphone, Trash2, UploadCloud} from 'lucide-react';
import {useWindowManager, createDefaultFolderWindowState} from '../context/WindowManagerContext';
import {useDraggableWindow} from '../hooks/useDraggableWindow';
import {useResizableWindow} from '../hooks/useResizableWindow';
import {CyberWindowControls} from './CyberWindowFrame';
import {dropDirectory} from './DesktopTools';
import {deleteBrowserFile, readBrowserFiles, readDeviceFiles, renameBrowserFile, saveConvenienceFiles, type FileRow} from '../utils/convenienceFiles';
import {downloadBlob} from '../utils/backup';
import {GoogleDriveBackupPanel} from './GoogleDriveBackupPanelV4';
import {consumeConvenienceDriveRedirectFlag} from '../utils/googleIdentity';
import {
  DEFAULT_CONVENIENCE_PC,
  DEFAULT_CONVENIENCE_TABLET,
  DIARY_CATEGORY_META,
  type DiaryEntry,
  formatDateKey,
  getEntriesForDate,
  getMonthScheduleSummary,
  getTodayDateKey,
  normalizeDateKey,
  readConvenienceDriveSync,
  readConvenienceShortcutsSync,
  readDiaryEntriesSync,
  saveConvenienceDrive,
  saveConvenienceShortcuts,
  setSelectedDiaryDate,
} from '../utils/diaryStorage';
const CONVENIENCE_STYLES_V4 = ".convenience-window.conv-reference{position:fixed;display:flex;flex-direction:column;overflow:visible;color:#f8e9ff;z-index:100;container-type:inline-size;min-width:340px;min-height:400px;border:1px solid #cb7efa;border-radius:9px;background:#12082b;box-shadow:0 0 22px #9c4bf655;isolation:isolate;font-family:'Noto Sans KR',system-ui,sans-serif;}\n.conv-ambient-bg{position:absolute;inset:0;border-radius:8px;overflow:hidden;pointer-events:none;z-index:0;background:radial-gradient(ellipse at 86% 18%,rgba(255,112,216,0.38),transparent 46%),radial-gradient(ellipse at 18% 24%,rgba(46,224,255,0.24),transparent 48%),radial-gradient(ellipse at 54% 66%,rgba(164,74,255,0.34),transparent 56%),linear-gradient(180deg,#160c38 0%,#25124f 38%,#34165e 70%,#170b30 100%);}\n.conv-cityscape{position:absolute;left:0;right:0;top:48px;bottom:0;width:100%;height:calc(100% - 48px);opacity:.96;}\n.conv-sakura-glow{position:absolute;top:42px;right:-24px;width:320px;height:240px;border-radius:50%;background:radial-gradient(circle,rgba(255,134,224,0.36),rgba(196,82,238,0.16) 55%,transparent 76%);filter:blur(22px);}\n.conv-sakura-glow-left{position:absolute;bottom:32px;left:-36px;width:280px;height:210px;border-radius:50%;background:radial-gradient(circle,rgba(56,226,255,0.22),rgba(168,78,242,0.12) 55%,transparent 76%);filter:blur(22px);}\n.conv-fg-petals{position:absolute;inset:0;border-radius:8px;overflow:hidden;pointer-events:none;z-index:3;}\n.conv-petal{position:absolute;top:-20px;border-radius:84% 14% 80% 18% / 78% 18% 84% 14%;background:linear-gradient(135deg,#ffe9f8 0%,#ff8ae2 52%,#e445f5 100%);box-shadow:0 0 10px rgba(255,116,220,0.78),0 0 4px rgba(255,214,244,0.65);will-change:transform,opacity;animation:convPetalDrift var(--petal-d,16s) linear var(--petal-delay,0s) infinite;}\n.conv-petal.conv-petal-fg{background:linear-gradient(135deg,#fff0fa 0%,#ff9ce6 56%,#ea5af7 100%);box-shadow:0 0 12px rgba(255,126,224,0.72);}\n@keyframes convPetalDrift{0%{transform:translate3d(0,-24px,0) rotate(0deg);opacity:0;}10%{opacity:var(--petal-o,0.78);}50%{transform:translate3d(var(--petal-x,36px),340px,0) rotate(calc(var(--petal-r,160deg) * 0.5));opacity:var(--petal-o,0.78);}88%{opacity:var(--petal-o,0.62);}100%{transform:translate3d(calc(var(--petal-x,36px) * 1.45),780px,0) rotate(var(--petal-r,160deg));opacity:0;}}\n@media (prefers-reduced-motion:reduce){.conv-petal{animation:none;top:auto;opacity:.45;}}\n.conv-reference button{cursor:pointer;}.conv-reference button:disabled{cursor:default;opacity:.42;}.conv-reference button:focus-visible,.conv-reference input:focus-visible,.conv-reference select:focus-visible{outline:2px solid #7be7ff;outline-offset:2px;}\n.conv-reference svg{flex-shrink:0;}.conv-sr-only{position:absolute;width:1px;height:1px;overflow:hidden;clip-path:inset(50%);}\n.conv-art-header{position:relative;z-index:1;height:6.6cqw;min-height:58px;max-height:150px;flex-shrink:0;overflow:hidden;border-radius:8px 8px 0 0;cursor:grab;touch-action:none;user-select:none;border-bottom:1px solid #7a49a8;background:#0d091b;}\n.conv-art-header>img{position:absolute;left:0;top:-5.53cqw;max-width:none;width:100%;pointer-events:none;user-select:none;}\n.conv-art-header nav{position:absolute;right:0;top:0;z-index:48;height:auto;min-height:0;width:auto;min-width:0;display:flex;align-items:center;justify-content:flex-end;gap:5px;background:transparent;border:0;border-radius:0;padding:8px 10px 4px;}\n.conv-art-header nav .cyber-window-controls-group .cyber-window-control{background:rgba(16,8,28,0.52);backdrop-filter:blur(6px);-webkit-backdrop-filter:blur(6px);border:1px solid rgba(232,145,248,0.58);color:#f7d5ee;box-shadow:0 2px 8px rgba(8,3,18,0.45),0 0 7px rgba(217,70,239,0.22),inset 0 0 5px rgba(235,161,236,0.14);}\n.conv-art-header nav .cyber-window-controls-group .cyber-window-control:hover{background:rgba(61,29,79,0.72);border-color:#f598ff;color:#ffffff;box-shadow:0 0 10px rgba(235,161,236,0.45),inset 0 0 7px rgba(244,114,182,0.25);}\n.conv-art-header nav .cyber-window-controls-group .cyber-window-control.cyber-window-close{border-color:rgba(232,145,248,0.58);color:#f7d5ee;}\n.conv-art-header nav .cyber-window-controls-group .cyber-window-control.cyber-window-close:hover{background:rgba(154,40,88,0.82);border-color:#ff8fb5;color:#ffffff;box-shadow:0 0 10px rgba(255,143,181,0.5),inset 0 0 7px rgba(255,143,181,0.25);}\n.conv-art-header nav button:not(.cyber-window-control){display:inline-flex;align-items:center;justify-content:center;gap:4px;height:30px;padding:0 8px;border-radius:5px;color:#70e2f8;background:transparent;border:0;font:700 11px 'JetBrains Mono',monospace;}.conv-art-header nav button.conv-save-btn{background:#00ff9d;color:#081611;border:1px solid #7affcb;}.conv-art-header nav button.conv-save-btn:hover{background:#6effc7;}.conv-art-header nav button:not(.conv-save-btn):not(.cyber-window-control):hover{background:#d575ed44;}.conv-art-header nav button:not(.cyber-window-control) svg{width:17px;height:17px;filter:drop-shadow(0 0 4px #00d5ff88);}\n.conv-reference-body{position:relative;z-index:1;flex:1;min-height:0;overflow:auto;display:grid;grid-template-columns:1.15fr 1.45fr 1.08fr;grid-template-rows:1fr .67fr 1fr;grid-template-areas:'programs programs calendar' 'drop files calendar' 'drop files tablet';gap:12px;padding:14px 18px 8px;background:transparent;}\n.conv-reference .conv-panel{position:relative;min-width:0;min-height:0;padding:12px;border:1px solid rgba(176,105,235,0.86);border-radius:4px 15px 4px 15px;background:linear-gradient(125deg,rgba(22,13,44,0.56),rgba(13,10,30,0.54) 70%);backdrop-filter:blur(8px);-webkit-backdrop-filter:blur(8px);box-shadow:inset 0 0 0 1px rgba(190,136,236,0.22),0 4px 18px rgba(8,4,20,0.34),0 0 10px rgba(142,68,214,0.2);}\n.conv-reference .conv-panel:before,.conv-reference .conv-panel:after{content:'';position:absolute;width:34px;height:3px;border-radius:6px;pointer-events:none;}.conv-reference .conv-panel:before{top:0;left:11px;background:linear-gradient(90deg,#e880f1,#923aff);box-shadow:0 0 10px #b651f5;}.conv-reference .conv-panel:after{right:12px;bottom:0;background:#0de1f0;box-shadow:0 0 10px #24cfff;}\n.conv-reference .conv-panel h2{margin:0;display:flex;align-items:center;gap:7px;color:#fbf2ff;font-size:clamp(12px,1.25cqw,22px);font-weight:750;line-height:1.4;text-shadow:0 1px 4px rgba(8,3,20,0.88);}.conv-reference .conv-panel h2 svg{width:18px;height:18px;color:#dab8f8;filter:drop-shadow(0 0 4px rgba(182,110,245,0.5));}\n.conv-reference .conv-programs{grid-area:programs;display:flex;flex-direction:column;gap:14px;}\n.conv-reference .conv-pc-grid{flex:1;min-height:84px;height:auto;display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:10px;}\n.conv-shortcut{position:relative;border:1px solid rgba(35,202,230,0.84);border-radius:4px 13px 4px 13px;box-shadow:inset 0 0 15px rgba(35,179,210,0.16),0 0 13px rgba(22,189,213,0.16);background:linear-gradient(130deg,rgba(12,38,60,0.52),rgba(14,20,44,0.55) 70%);min-height:80px;overflow:hidden;}\n.conv-shortcut-open{display:flex;flex-direction:column;align-items:center;justify-content:center;gap:9px;color:#f7f2ff;width:100%;height:100%;min-height:80px;padding:12px 5px;border:0;background:transparent;text-shadow:0 1px 5px rgba(5,3,18,0.92);}.conv-shortcut-open:hover{background:#48dff924;}.conv-shortcut-open>svg{width:clamp(28px,3.4cqw,66px);height:clamp(28px,3.4cqw,66px);color:#6ef0ff;filter:drop-shadow(0 0 10px rgba(5,214,255,0.75));}.conv-shortcut-open strong{font-size:clamp(12px,1.12cqw,21px);max-width:95%;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;}\n.conv-edit{position:absolute;top:4px;right:4px;width:26px;height:26px;display:grid;place-items:center;border:1px solid #27839b88;border-radius:5px;color:#d6daef;background:rgba(10,24,40,0.68);}.conv-edit svg{width:13px;height:13px;}.conv-edit:hover{color:white;background:#337a8f;}\n.conv-reference .conv-calendar{grid-area:calendar;display:flex;flex-direction:column;gap:8px;overflow:hidden;}.conv-reference .conv-month{display:flex;align-items:center;justify-content:space-between;gap:3px;margin:0;}.conv-reference .conv-month h2{margin:0;font-size:clamp(12px,1.28cqw,22px);white-space:nowrap;}.conv-reference .conv-month button:not(.conv-diary-link){border:0;background:transparent;color:#efd2ff;padding:4px 5px;}.conv-month svg{width:16px;height:16px;}\n.conv-diary-link{display:inline-flex;align-items:center;gap:4px;padding:3px 7px;border:1px solid rgba(244,114,182,0.74);border-radius:4px;background:rgba(48,14,68,0.7);color:#ffd6f5;font-size:10px;font-weight:700;white-space:nowrap;transition:background .15s,border-color .15s,box-shadow .15s;}.conv-diary-link:hover{background:rgba(108,28,136,0.86);border-color:#7deaff;color:#fff;box-shadow:0 0 8px rgba(244,114,182,0.45);}\n.conv-reference .conv-days{display:grid;grid-template-columns:repeat(7,minmax(0,1fr));grid-template-rows:20px repeat(6,minmax(16px,1fr));gap:3px 2px;flex:1;min-height:0;margin:0;text-align:center;}.conv-reference .conv-days>*{min-width:0;min-height:0;font-size:clamp(10px,1cqw,17px);display:flex;flex-direction:column;align-items:center;justify-content:center;gap:1px;line-height:1.05;color:#f7f0ff;text-shadow:0 1px 4px rgba(6,3,18,0.92);border:1px solid transparent;background:transparent;padding:1px;border-radius:5px;}.conv-reference .conv-days [data-weekday='0']{color:#ff84c8;}.conv-reference .conv-days [data-weekday='6']{color:#4ae0ff;}.conv-reference .conv-days [data-today='true']{color:white;background:linear-gradient(120deg,#a544f0,#8a27dc);border-color:#edc8ff;box-shadow:0 0 10px #af51f777;font-weight:800;}.conv-reference .conv-days [aria-pressed='true']:not([data-today='true']){color:#7deaff;border-color:#04bedc;background:rgba(7,55,75,0.75);}.conv-reference .conv-days button:not(:disabled):hover{border-color:#c06dec;}\n.conv-day-dots{display:inline-flex;align-items:center;justify-content:center;gap:2px;height:4px;}.conv-day-dots i{display:block;width:4px;height:4px;border-radius:50%;}.conv-day-dots i.is-schedule{background:#48e5ff;box-shadow:0 0 4px #48e5ff;}.conv-day-dots i.is-diary{background:#ff8ae2;box-shadow:0 0 4px #ff8ae2;}.conv-day-dots i.is-other{background:#c88bff;box-shadow:0 0 4px #c88bff;}\n.conv-calendar-preview{display:flex;flex-direction:column;gap:4px;padding:6px 8px;border:1px solid rgba(192,110,245,0.48);border-radius:4px 10px 4px 10px;background:rgba(14,8,34,0.68);flex-shrink:0;}\n.conv-preview-head{display:flex;align-items:center;justify-content:space-between;gap:6px;font-size:10px;color:#e7cfff;}.conv-preview-head strong{color:#7deaff;font-weight:700;white-space:nowrap;}\n.conv-preview-open{display:inline-flex;align-items:center;gap:4px;padding:2px 7px;border:1px solid rgba(72,229,255,0.62);border-radius:4px;background:rgba(12,42,66,0.72);color:#9bf3ff;font-size:10px;font-weight:700;white-space:nowrap;}.conv-preview-open:hover{border-color:#ff94e8;color:#fff;background:rgba(66,22,92,0.85);}\n.conv-preview-list{display:flex;flex-direction:column;gap:2px;max-height:48px;overflow:auto;}\n.conv-preview-item{display:flex;align-items:center;gap:5px;font-size:10px;line-height:1.3;color:#f5ebff;text-align:left;background:transparent;border:0;padding:1px 0;width:100%;}.conv-preview-item:hover{color:#7deaff;}\n.conv-preview-dot{width:6px;height:6px;border-radius:50%;flex-shrink:0;}.conv-preview-time{color:#8be9ff;font-family:'JetBrains Mono',monospace;font-size:9px;flex-shrink:0;}.conv-preview-title{min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;}.conv-preview-title.is-done{text-decoration:line-through;opacity:.62;}\n.conv-preview-empty{font-size:10px;color:#bba3dc;margin:0;line-height:1.35;}\n.conv-reference .conv-drop{grid-area:drop;display:flex;flex-direction:column;align-items:stretch;gap:9px;border-color:rgba(32,204,234,0.85);background:linear-gradient(130deg,rgba(16,28,54,0.55),rgba(13,12,34,0.54) 80%);}.conv-reference .conv-drop:before{background:#27e8f1;}.conv-reference .conv-drop[data-dragging='true']{background:rgba(17,59,80,0.78);box-shadow:0 0 15px #26cce4;}.conv-drop-target{flex:1;min-height:100px;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:16px;width:100%;border:1px dashed rgba(68,196,245,0.85);border-radius:3px 12px 3px 12px;background:linear-gradient(130deg,rgba(16,38,62,0.44),rgba(10,20,42,0.48));color:#f4f8ff;text-shadow:0 1px 5px rgba(5,3,18,0.92);}.conv-drop-target>svg{width:clamp(40px,4cqw,80px);height:clamp(40px,4cqw,80px);color:#6ef0ff;filter:drop-shadow(0 0 12px rgba(0,202,255,0.55));}.conv-drop-target strong{font-size:clamp(16px,1.6cqw,28px);}.conv-drop-target>span{color:#e2efff;font-size:clamp(11px,.9cqw,16px);line-height:1.7;}.conv-reference .conv-drop>small{font-size:10px;color:#d6ecff;line-height:1.6;text-shadow:0 1px 4px rgba(5,3,18,0.9);}.conv-drop>small b{display:block;color:white;overflow-wrap:anywhere;}\n.conv-reference .conv-files{grid-area:files;display:flex;flex-direction:column;gap:8px;overflow:hidden;}.conv-files-heading{display:flex;align-items:center;justify-content:space-between;gap:4px;}.conv-reference .conv-files button:not(.conv-file-row>button){display:inline-flex;align-items:center;justify-content:center;gap:4px;min-height:28px;padding:4px 7px;border:1px solid #8a52b6;border-radius:5px;color:#f7f0ff;background:rgba(28,16,48,0.72);font-size:10px;}.conv-files button:hover{border-color:#ec99ef!important;}.conv-files button svg{width:14px;height:14px;}.conv-reference .conv-actions{display:flex;flex-wrap:wrap;gap:5px;margin:0;}.conv-drive-hint{margin:0;color:#d4c0ee;font-size:9px;line-height:1.5;}.conv-files select{width:100%;min-height:30px;border:1px solid #9660c8;border-radius:5px;background:rgba(14,10,30,0.74);color:#f9edff;font-size:11px;padding:5px;}.conv-file-tools{display:flex;gap:4px;align-items:center;}.conv-file-tools>span{margin-left:auto;font-size:10px;color:#d6c6ee;text-shadow:0 1px 3px rgba(6,3,18,0.88);}.conv-file-list{min-height:0;flex:1;overflow:auto;}.conv-file-labels,.conv-file-row{display:grid;grid-template-columns:minmax(0,1fr) 75px 50px;align-items:center;gap:5px;padding:8px 0;border-bottom:1px solid #753e9866;color:#d8c4f4;font-size:10px;text-shadow:0 1px 3px rgba(6,3,18,0.88);}.conv-file-row>button{display:flex;align-items:center;gap:5px;min-width:0;text-align:left;color:#f4ebff;background:transparent;border:0;font-size:11px;padding:5px 0;text-shadow:0 1px 4px rgba(6,3,18,0.92);}.conv-file-row>button span{white-space:nowrap;overflow:hidden;text-overflow:ellipsis;}.conv-file-row small{font-size:9px;}.conv-file-row>div{display:flex;justify-content:flex-end;gap:3px;}.conv-reference .conv-file-row>div button{padding:3px!important;min-height:24px!important;}.conv-file-row>div svg{width:11px;height:11px;}.conv-reference .conv-empty-files{display:flex;flex:1;flex-direction:column;align-items:center;justify-content:center;gap:8px;min-height:100px;padding:15px 0;margin:0;text-align:center;color:#e0d0f6;font-size:11px;text-shadow:0 1px 4px rgba(6,3,18,0.9);}.conv-empty-files>svg{align-self:flex-start;width:25px;height:25px;color:#a88fd4;}.conv-empty-files p{margin:4px 0;}.conv-empty-files small{font-size:9px;line-height:1.5;color:#cbb2ea;}\n.conv-reference .conv-tablet{grid-area:tablet;display:flex;flex-direction:column;gap:12px;}.conv-reference .conv-tablet-grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:10px;flex:1;height:auto;}.conv-tablet .conv-shortcut{border-color:rgba(212,102,232,0.85);background:linear-gradient(130deg,rgba(62,18,74,0.52),rgba(32,14,48,0.55));box-shadow:inset 0 0 20px rgba(221,104,239,0.12),0 0 10px rgba(202,76,204,0.2);}.conv-tablet .conv-shortcut-open>svg{color:#f5b4ff;filter:drop-shadow(0 0 9px rgba(239,86,247,0.65));}.conv-tablet .conv-edit{border-color:#9a50b988;background:rgba(40,17,50,0.72);}\n.conv-notice{position:relative;z-index:1;min-height:28px;flex-shrink:0;max-height:52px;overflow:hidden;display:flex;align-items:center;padding:6px 18px 11px;border-top:0;border-radius:0 0 8px 8px;background:rgba(12,6,26,0.42);backdrop-filter:blur(6px);-webkit-backdrop-filter:blur(6px);color:#cabae6;font-size:10px;line-height:1.45;white-space:nowrap;text-overflow:ellipsis;text-shadow:0 1px 3px rgba(6,3,18,0.9);}\n.conv-dialog-backdrop{position:absolute;inset:0;border-radius:8px;background:#03010acb;z-index:100;display:flex;align-items:center;justify-content:center;padding:15px;}.conv-dialog{display:flex;flex-direction:column;gap:14px;background:#160d24;color:#efdff9;border:1px solid #c779ea;border-radius:10px;box-shadow:0 0 25px #c055e344;padding:22px;width:410px;max-width:100%;max-height:100%;overflow:auto;font-size:12px;}.conv-dialog h2{font-size:17px;margin:0;}.conv-dialog label{display:flex;flex-direction:column;gap:6px;}.conv-dialog input,.conv-dialog select{border:1px solid #8a58ac;background:#0c0817;color:#f8e6ff;padding:9px;border-radius:5px;min-width:0;}.conv-dialog p{color:#bba3d2;line-height:1.6;margin:0;font-size:11px;}.conv-dialog .conv-pkg-hint{color:#7be7ff;font-size:11px;line-height:1.45;margin:-6px 0 0;}.conv-preset-block{display:flex;flex-direction:column;gap:8px;}.conv-preset-block>span{font-size:11px;color:#d6b8f2;font-weight:600;}.conv-preset-grid{display:flex;flex-wrap:wrap;gap:6px;}.conv-preset-btn{padding:6px 10px;border:1px solid #7e49a8;border-radius:5px;background:#231238;color:#f4e6ff;font-size:11px;line-height:1.2;transition:background .15s,border-color .15s,box-shadow .15s;}.conv-preset-btn:hover{background:#3a1d5c;border-color:#d888f8;}.conv-preset-btn.is-active{background:#59268a;border-color:#f2a6ff;color:#ffffff;box-shadow:0 0 8px rgba(226,120,255,0.45);}.conv-dialog .conv-form-error{color:#ff9bb7;}.conv-dialog-actions{display:flex;justify-content:flex-end;gap:8px;}.conv-dialog-actions button{padding:8px 17px;background:#321447;color:#f9e5ff;border:1px solid #9e58c5;border-radius:5px;}.conv-dialog-actions button[type='submit']{background:#773393;}\n@container (max-width:720px){.conv-reference-body{grid-template-columns:1fr 1fr;grid-template-rows:160px minmax(280px,auto) minmax(190px,auto);grid-template-areas:'programs programs' 'drop calendar' 'files tablet';gap:10px;padding:12px;}.conv-reference .conv-panel h2{font-size:12px;}.conv-reference .conv-files{overflow:auto;}.conv-reference .conv-days{font-size:12px;}.conv-files-heading{gap:2px;}.conv-shortcut-open strong{font-size:12px;}.conv-shortcut-open>svg{width:32px;height:32px;}}\n@container (max-width:450px){.conv-reference-body{grid-template-columns:1fr;grid-template-rows:200px minmax(300px,auto) minmax(240px,auto) minmax(280px,auto) 190px;grid-template-areas:'programs' 'calendar' 'drop' 'files' 'tablet';}.conv-reference .conv-pc-grid{grid-template-columns:repeat(2,minmax(0,1fr));gap:6px;}.conv-shortcut-open{min-height:64px;gap:4px;padding:8px;}.conv-shortcut{min-height:64px;}.conv-art-header>img{height:130px;object-fit:cover;object-position:left center;top:-15px;width:630px;}.conv-art-header nav{height:auto;padding:6px 8px;}.conv-notice{font-size:10px;}}\n.conv-reference .conv-shortcut-open{border:0;background:transparent;}\n.conv-reference .conv-edit{border:1px solid #27839b88;background:rgba(10,24,40,0.68);}\n";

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
const APP_TARGETS = [{id:'main_os',name:'사이버토끼OS'},{id:'diary',name:'다이어리'},{id:'subboard',name:'서브보드'},{id:'archive',name:'아카이브'},{id:'creative_ai',name:'창작 AI'},{id:'settings',name:'OS 환경설정'}];
type TabletAppPreset = {label:string;packageName:string;playUrl:string};
const TABLET_APP_PRESETS:TabletAppPreset[] = [
  {label:'유튜브',packageName:'com.google.android.youtube',playUrl:'https://play.google.com/store/apps/details?id=com.google.android.youtube'},
  {label:'노션',packageName:'notion.id',playUrl:'https://play.google.com/store/apps/details?id=notion.id'},
  {label:'구글 드라이브',packageName:'com.google.android.apps.docs',playUrl:'https://play.google.com/store/apps/details?id=com.google.android.apps.docs'},
  {label:'노트북LM',packageName:'com.google.android.apps.labs.language.tailwind',playUrl:'https://play.google.com/store/apps/details?id=com.google.android.apps.labs.language.tailwind'},
  {label:'크롬',packageName:'com.android.chrome',playUrl:'https://play.google.com/store/apps/details?id=com.android.chrome'},
  {label:'카카오톡',packageName:'com.kakao.talk',playUrl:'https://play.google.com/store/apps/details?id=com.kakao.talk'},
  {label:'디스코드',packageName:'com.discord',playUrl:'https://play.google.com/store/apps/details?id=com.discord'},
  {label:'구글 Keep',packageName:'com.google.android.keep',playUrl:'https://play.google.com/store/apps/details?id=com.google.android.keep'},
];
const ANDROID_PKG_RE = /^[a-zA-Z][a-zA-Z0-9_]*(\.[a-zA-Z0-9_]+)+$/;
const RAW_PKG_PREFIX_RE = /^(com|org|net|kr|jp|tv|io|me|de|ru|app)\.[a-zA-Z0-9_]+(\.[a-zA-Z0-9_]+)*$/;
const RAW_PKG_3SEG_RE = /^[a-zA-Z][a-zA-Z0-9_]*(\.[a-zA-Z0-9_]+){2,}$/;
function extractPlayPackage(raw:string):{packageName:string;fallbackUrl:string}|null {
  const trimmed = raw.trim();
  if(!trimmed || /\s/.test(trimmed)) return null;
  if(trimmed==='notion.id' || RAW_PKG_PREFIX_RE.test(trimmed) || RAW_PKG_3SEG_RE.test(trimmed)) {
    return {packageName:trimmed,fallbackUrl:`https://play.google.com/store/apps/details?id=${encodeURIComponent(trimmed)}`};
  }
  try {
    const url = new URL(trimmed);
    const isPlayStore = (url.protocol==='https:' || url.protocol==='http:') && url.hostname==='play.google.com' && url.pathname.includes('/store/apps/details');
    const isMarket = url.protocol==='market:';
    if(isPlayStore || isMarket) {
      const pkg = url.searchParams.get('id')?.trim() || '';
      if(ANDROID_PKG_RE.test(pkg)) {
        return {packageName:pkg,fallbackUrl:isMarket?`https://play.google.com/store/apps/details?id=${encodeURIComponent(pkg)}`:trimmed};
      }
    }
  } catch {
    return null;
  }
  return null;
}
function buildAndroidIntentUrl(packageName:string, fallbackUrl:string):string {
  return `intent://#Intent;package=${packageName};S.browser_fallback_url=${encodeURIComponent(fallbackUrl)};end`;
}
function extractIntentFallbackUrl(intentUrl:string):string|null {
  const match = intentUrl.match(/S\.browser_fallback_url=([^;]+)/);
  if(!match) return null;
  try {
    const decoded = decodeURIComponent(match[1]);
    const url = new URL(decoded);
    return ['https:','http:'].includes(url.protocol)?url.href:null;
  } catch {
    return null;
  }
}
function validTarget(value:string):boolean {const trimmed=value.trim();if(!trimmed)return false;if(APP_TARGETS.some(a=>a.id===trimmed))return true;if(extractPlayPackage(trimmed))return true;try {const url=new URL(trimmed);return ['https:','http:','intent:','android-app:','market:'].includes(url.protocol);}catch{return false;}}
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
  const [pc,setPc]=useState(()=>readConvenienceShortcutsSync('pc',DEFAULT_PC));
  const [tablet,setTablet]=useState(()=>readConvenienceShortcutsSync('tablet',DEFAULT_TABLET));
  const [notice,setNotice]=useState('');
  const [dragging,setDragging]=useState(false);
  const [busy,setBusy]=useState(false);
  const [rows,setRows]=useState<FileRow[]>([]);
  const [directory,setDirectory]=useState<any>(null);
  const [trail,setTrail]=useState<any[]>([]);
  const openedForDriveRedirect=useRef(consumeConvenienceDriveRedirectFlag());
  const [destination,setDestination]=useState<'browser'|'device'|'drive'>(()=>openedForDriveRedirect.current?'drive':'browser');
  const [drive,setDrive]=useState(()=>readConvenienceDriveSync());
  const [dialog,setDialog]=useState<null|{kind:'shortcut';group:'pc'|'tablet';index:number}|{kind:'drive'}|{kind:'rename'|'delete';row:FileRow}|{kind:'folder'}>(null);
  const [formName,setFormName]=useState('');
  const [formTarget,setFormTarget]=useState('');
  const [formError,setFormError]=useState('');
  const dialogRef=useRef<HTMLFormElement>(null);
  const latestRead=useRef(0);
  const fileInput=useRef<HTMLInputElement>(null);
  const current=trail[trail.length-1]||directory;
  const location=destination==='device'?`기기 · ${[directory?.name,...trail.map(h=>h.name)].filter(Boolean).join(' / ')}`:destination==='drive'?`Drive · ${drive?.name||'클라우드 백업'}`:'이 브라우저 · 저장한 파일';
  const days=useMemo(()=>{const first=month.getDay();const total=new Date(month.getFullYear(),month.getMonth()+1,0).getDate();return Array.from({length:Math.ceil((first+total)/7)*7},(_,i)=>i>=first&&i<first+total?i-first+1:0);},[month]);
  const selectedDateKey=useMemo(()=>normalizeDateKey(selected||getTodayDateKey()),[selected]);
  const monthSummary=useMemo(()=>getMonthScheduleSummary(diaryEntries,month.getFullYear(),month.getMonth()+1),[diaryEntries,month]);
  const selectedEntries=useMemo(()=>getEntriesForDate(diaryEntries,selectedDateKey),[diaryEntries,selectedDateKey]);
  const refresh=async()=>{const request=++latestRead.current;try {const files=destination==='device'?(current?await readDeviceFiles(current):[]):destination==='browser'?await readBrowserFiles():[];if(request===latestRead.current)setRows(files);}catch(error:any){if(request===latestRead.current){setRows([]);setNotice(error.message||'파일 목록을 불러오지 못했어요.');}}};
  useEffect(()=>{void refresh();return()=>{latestRead.current++;};},[destination,current]);
  useEffect(()=>{let alive=true;const load=()=>dropDirectory().then(handle=>{if(alive&&handle){setDirectory(handle);setTrail([]);if(!openedForDriveRedirect.current){setDestination('device');}}}).catch(()=>{});void load();window.addEventListener('desktop_drop_directory_changed',load);return()=>{alive=false;window.removeEventListener('desktop_drop_directory_changed',load);};},[]);
  useEffect(()=>{const syncDiary=()=>setDiaryEntries(readDiaryEntriesSync());const syncDate=(e:Event)=>{if(e instanceof CustomEvent&&typeof e.detail==='string')setSelected(normalizeDateKey(e.detail));};const syncConv=()=>{setPc(readConvenienceShortcutsSync('pc',DEFAULT_PC));setTablet(readConvenienceShortcutsSync('tablet',DEFAULT_TABLET));setDrive(readConvenienceDriveSync());};const syncAll=()=>{syncDiary();syncConv();};window.addEventListener('omnis-diary-updated',syncDiary);window.addEventListener('omnis-diary-date-select',syncDate);window.addEventListener('omnis-convenience-updated',syncConv);window.addEventListener('omnis-backup-restored',syncAll);return()=>{window.removeEventListener('omnis-diary-updated',syncDiary);window.removeEventListener('omnis-diary-date-select',syncDate);window.removeEventListener('omnis-convenience-updated',syncConv);window.removeEventListener('omnis-backup-restored',syncAll);};},[]);
  useEffect(()=>{if(!dialog)return;setFormError('');const previous=document.activeElement as HTMLElement|null;dialogRef.current?.querySelector<HTMLInputElement>('input')?.focus();const escape=(e:KeyboardEvent)=>{if(e.key==='Escape')setDialog(null);};window.addEventListener('keydown',escape);return()=>{window.removeEventListener('keydown',escape);previous?.focus();};},[dialog]);
  if(!state.isOpen||state.isMinimized)return null;
  const now=new Date();
  const openDiaryForDate=(dateKey:string)=>{const normalized=normalizeDateKey(dateKey);setSelected(normalized);setSelectedDiaryDate(normalized);onOpenShortcut('diary');};
  const saveFiles=async(files:FileList|File[]|null)=>{if(!files?.length||busy)return;setBusy(true);try {if(destination==='drive')throw new Error('Drive는 오른쪽 패널의 Google Drive 백업 버튼을 이용해 주세요.');const count=await saveConvenienceFiles(files,destination,current);setNotice(`${count}개 파일을 ${location}에 저장했어요.`);await refresh();}catch(error:any){setNotice(error.message||'파일을 저장하지 못했어요.');}finally{setBusy(false);}};
  const editShortcut=(group:'pc'|'tablet',index:number)=>{const item=(group==='pc'?pc:tablet)[index];setFormName(item.name);setFormTarget(item.target);setDialog({kind:'shortcut',group,index});};
  const openShortcut=(item:Shortcut,group:'pc'|'tablet',index:number)=>{
    if(!item.target){editShortcut(group,index);return;}
    const target=item.target.trim();
    if(!validTarget(target)){setNotice('바로가기 주소를 확인해 주세요.');return;}
    if(APP_TARGETS.some(a=>a.id===target)){onOpenShortcut(target);return;}
    const playPkg=extractPlayPackage(target);
    const isAndroid=/Android/i.test(navigator.userAgent);
    const triggerExternal=(launchUrl:string,fallbackUrl:string|null)=>{
      if(!isAndroid){
        if(fallbackUrl){
          window.open(fallbackUrl,'_blank','noopener,noreferrer');
          setNotice(`${item.name} · 안드로이드에서 앱으로 실행되며, 현재 환경에서는 Play 스토어/웹 페이지를 새 창으로 열었어요.`);
        }else{
          setNotice(`${item.name} · 앱 실행 인텐트는 안드로이드 기기에서 동작해요.`);
        }
        return;
      }
      try{
        if(window.self!==window.top){
          window.open(launchUrl,'_blank','noopener,noreferrer');
        }else{
          const anchor=document.createElement('a');
          anchor.href=launchUrl;
          anchor.rel='noopener noreferrer';
          anchor.style.display='none';
          document.body.appendChild(anchor);
          anchor.click();
          anchor.remove();
        }
        setNotice(`${item.name} 앱 실행을 요청했어요.`);
      }catch{
        if(fallbackUrl)window.open(fallbackUrl,'_blank','noopener,noreferrer');
      }
    };
    if(playPkg){
      triggerExternal(buildAndroidIntentUrl(playPkg.packageName,playPkg.fallbackUrl),playPkg.fallbackUrl);
      return;
    }
    if(/^(intent:|android-app:|market:)/i.test(target)){
      triggerExternal(target,extractIntentFallbackUrl(target));
      return;
    }
    window.open(target,'_blank','noopener,noreferrer');
  };
  const connectDirectory=async()=>{try {if(!(window as any).showDirectoryPicker){setDestination('browser');setNotice('이 브라우저는 기기 폴더 연결을 지원하지 않아요. 파일 선택으로 업로드하면 이 브라우저에 저장돼요.');return;}const handle=await (window as any).showDirectoryPicker({mode:'readwrite'});await dropDirectory(handle);setDirectory(handle);setTrail([]);setDestination('device');setNotice(`${handle.name} 폴더를 연결했어요.`);window.dispatchEvent(new Event('desktop_drop_directory_changed'));}catch(error:any){if(error.name!=='AbortError')setNotice(error.message||'폴더를 연결하지 못했어요.');}};
  const mutateFile=(kind:'rename'|'delete',row:FileRow)=>{setFormName(row.name);setDialog({kind,row});};
  const submit=async(e:React.FormEvent)=>{e.preventDefault();if(!dialog||busy)return;setFormError('');setBusy(true);try {
    if(dialog.kind==='shortcut'){if(!formName.trim()||!validTarget(formTarget.trim()))throw new Error('이름과 유효한 바로가기 주소를 입력해 주세요.');const list=[...(dialog.group==='pc'?pc:tablet)];list[dialog.index]={name:formName.trim(),target:formTarget.trim()};const saved=await saveConvenienceShortcuts(dialog.group,list);(dialog.group==='pc'?setPc:setTablet)(saved);}
    else if(dialog.kind==='drive'){const url=new URL(formTarget.trim());if(url.protocol!=='https:'||url.hostname!=='drive.google.com')throw new Error('Google Drive 폴더 주소를 입력해 주세요.');const folder={name:formName.trim()||'내 Drive',url:url.href};const saved=await saveConvenienceDrive(folder);setDrive(saved);setDestination('drive');setNotice('Drive 폴더 링크를 등록했어요.');}
    else if(dialog.kind==='folder'){if(!safeName(formName))throw new Error('폴더 이름을 확인해 주세요.');await current.getDirectoryHandle(formName.trim(),{create:true});}
    else if(dialog.kind==='delete'){if(dialog.row.file)await deleteBrowserFile(dialog.row.file.id);else await current.removeEntry(dialog.row.name);setNotice(`${dialog.row.name} 파일을 삭제했어요.`);}
    else {if(!safeName(formName))throw new Error('파일 이름을 확인해 주세요.');if(dialog.row.file)await renameBrowserFile(dialog.row.file.id,formName.trim());else throw new Error('기기 파일의 이름 변경은 기기 파일 관리자에서 해 주세요.');}
    setDialog(null);await refresh();
  }catch(error:any){setFormError(error.message||'작업을 완료하지 못했어요.');}finally{setBusy(false);}};
  const openFile=async(row:FileRow)=>{if(row.kind==='directory'){setTrail(previous=>[...previous,row.handle]);return;}try {const file=row.file?.blob||await row.handle.getFile();downloadBlob(file,row.name);}catch(error:any){setNotice(error.message||'파일을 열지 못했어요.');}};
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
      <section className="conv-panel conv-programs"><h2><Monitor/> 프로그램 바로가기</h2><div className="conv-pc-grid">{pc.map((item,i)=>{const Icon=iconComponents[i];return <div className="conv-shortcut" key={i}><button type="button" className="conv-shortcut-open" onClick={()=>openShortcut(item,'pc',i)}><Icon/><strong>{item.name}</strong></button><button type="button" className="conv-edit" aria-label={`${item.name} 편집`} onClick={()=>editShortcut('pc',i)}><Pencil/></button></div>;})}</div></section>
      <section className="conv-panel conv-calendar">
        <div className="conv-month">
          <button type="button" onClick={()=>setMonth(v=>new Date(v.getFullYear(),v.getMonth()-1,1))} aria-label="이전 달"><ChevronLeft/></button>
          <h2>{month.getFullYear()}년 {month.getMonth()+1}월</h2>
          <button type="button" onClick={()=>setMonth(v=>new Date(v.getFullYear(),v.getMonth()+1,1))} aria-label="다음 달"><ChevronRight/></button>
          <button type="button" className="conv-diary-link" onClick={()=>openDiaryForDate(selectedDateKey)} title="다이어리 창 열기"><BookHeart size={12}/><span>다이어리</span></button>
        </div>
        <div className="conv-days">
          {WEEK.map((d,i)=><b key={d} data-weekday={i}>{d}</b>)}
          {days.map((day,i)=>{
            const key=day?formatDateKey(month.getFullYear(),month.getMonth()+1,day):'';
            const summary=key?monthSummary[key]:undefined;
            return <button type="button" disabled={!day} key={i} data-weekday={i%7} data-today={day===now.getDate()&&month.getMonth()===now.getMonth()&&month.getFullYear()===now.getFullYear()} data-has-entry={summary?'true':undefined} aria-pressed={!!day&&selectedDateKey===key} onClick={()=>{if(!key)return;setSelected(key);setSelectedDiaryDate(key);}} aria-label={day?`${month.getFullYear()}년 ${month.getMonth()+1}월 ${day}일${summary?` (일정·기록 ${summary.total}건)`:''}`:undefined}><span>{day||''}</span>{summary&&<span className="conv-day-dots" aria-hidden="true">{summary.hasSchedule&&<i className="is-schedule"/>}{summary.hasDiary&&<i className="is-diary"/>}{!summary.hasSchedule&&!summary.hasDiary&&<i className="is-other"/>}</span>}</button>;
          })}
        </div>
        <div className="conv-calendar-preview" aria-label="선택한 날짜 일정 프리뷰">
          <div className="conv-preview-head">
            <strong>{selectedDateKey.slice(5).replace('-','.')} ({selectedEntries.length}건)</strong>
            <button type="button" className="conv-preview-open" onClick={()=>openDiaryForDate(selectedDateKey)}>
              <BookHeart size={11}/>
              <span>{selectedEntries.length?'다이어리에서 보기':'일정·기록 추가'}</span>
            </button>
          </div>
          {selectedEntries.length>0?<div className="conv-preview-list">{selectedEntries.slice(0,3).map(entry=><button key={entry.id} type="button" className="conv-preview-item" onClick={()=>openDiaryForDate(selectedDateKey)}><span className="conv-preview-dot" style={{backgroundColor:DIARY_CATEGORY_META[entry.category].dotColor}}/>{entry.time&&<span className="conv-preview-time">{entry.time}</span>}<span className={`conv-preview-title${entry.completed?' is-done':''}`}>{entry.title}</span></button>)}</div>:<p className="conv-preview-empty">등록된 일정·다이어리가 없어요.</p>}
        </div>
      </section>
      <section className="conv-panel conv-drop" data-dragging={dragging} onDragOver={e=>{e.preventDefault();setDragging(true);}} onDragLeave={e=>{if(!e.currentTarget.contains(e.relatedTarget as Node))setDragging(false);}} onDrop={e=>{e.preventDefault();setDragging(false);void saveFiles(e.dataTransfer.files);}}><button type="button" disabled={busy||destination==='drive'} className="conv-drop-target" onClick={()=>fileInput.current?.click()}><UploadCloud/><strong>{busy?'파일 저장 중…':'파일 드롭'}</strong><span>여기에 파일을 드래그하거나<br/>클릭하여 업로드하세요.</span></button><input ref={fileInput} disabled={busy||destination==='drive'} type="file" multiple aria-label="업로드할 파일 선택" hidden onChange={e=>{void saveFiles(e.target.files);e.currentTarget.value='';}}/><small>저장 위치 (파일 보기와 동일)<b>{location}</b></small></section>
      <section className="conv-panel conv-files"><div className="conv-files-heading"><h2><FolderOpen/> 저장한 파일 보기 &amp; 관리</h2><button type="button" aria-label="파일 목록 새로고침" onClick={()=>{void refresh();}}><RefreshCw/></button></div><div className="conv-actions"><button type="button" onClick={()=>{setFormName('');setFormTarget('');setDialog({kind:'drive'});}}><FolderPlus/> Drive 폴더 링크 등록</button><button type="button" onClick={()=>{void connectDirectory();}}><HardDrive/> 기기 폴더 연결</button></div><select aria-label="파일 저장 위치" value={destination} onChange={e=>{setDestination(e.target.value as typeof destination);setTrail([]);setNotice('');}}><option value="browser">이 브라우저 · 저장한 파일</option>{directory&&<option value="device">기기 · {directory.name}</option>}<option value="drive">Google Drive · {drive?.name||'클라우드 백업'}</option></select><div className="conv-file-tools"><button type="button" aria-label="상위 폴더" disabled={!trail.length} onClick={()=>setTrail(v=>v.slice(0,-1))}><ArrowUp/></button><button type="button" disabled={destination!=='device'||busy} onClick={()=>{setFormName('');setDialog({kind:'folder'});}}>새 폴더</button><span>{destination==='drive'?'':`${rows.length}개 항목`}</span></div>{destination==='drive'?<div className="conv-file-list" style={{paddingTop:4}}><GoogleDriveBackupPanel compact createBackupBlob={createBackupBlob} onRestoreBlob={onRestoreBlob} onNotice={setNotice}/>{drive?.url&&<div style={{marginTop:8,display:'flex',justifyContent:'flex-end'}}><button type="button" onClick={()=>window.open(drive.url,'_blank','noopener,noreferrer')}><ExternalLink/> 등록된 Drive 폴더 열기 ({drive.name})</button></div>}</div>:<div className="conv-file-list"><div className="conv-file-labels"><span>파일명</span><span>유형 / 수정일</span><span>관리</span></div>{rows.length?rows.map((row,i)=><div className="conv-file-row" key={row.file?.id||`${row.name}-${i}`}><button type="button" title={row.name} onClick={()=>{void openFile(row);}}>{row.kind==='directory'?<Folder/>:<Download/>}<span>{row.name}</span></button><small>{row.kind==='directory'?'폴더':new Date(row.modified||0).toLocaleDateString('ko-KR')}</small><div>{row.kind==='file'&&<>{row.file&&<button type="button" aria-label={`${row.name} 이름 변경`} onClick={()=>mutateFile('rename',row)}><Pencil/></button>}<button type="button" aria-label={`${row.name} 삭제`} onClick={()=>mutateFile('delete',row)}><Trash2/></button></>}</div></div>):<div className="conv-empty-files"><FolderOpen/><p>이 폴더에는 파일이 없어요.</p><small>왼쪽 파일 드롭에서 업로드하면 여기에 표시돼요.</small></div>}</div>}</section>
      <section className="conv-panel conv-tablet"><h2><Smartphone/> 태블릿용 바로가기</h2><div className="conv-tablet-grid">{tablet.map((item,i)=><div className="conv-shortcut" key={i}><button type="button" className="conv-shortcut-open" onClick={()=>openShortcut(item,'tablet',i)}>{i===0?<Smartphone/>:<Folder/>}<strong>{item.name}</strong></button><button type="button" className="conv-edit" aria-label={`${item.name} 편집`} onClick={()=>editShortcut('tablet',i)}><Pencil/></button></div>)}</div></section>
    </div>
    <footer className="conv-notice" role="status">{notice||`저장 위치 · ${location}`}</footer>
    <div className="conv-fg-petals" aria-hidden="true">
      {FG_SAKURA_PETALS.map((p,i)=><span key={i} className="conv-petal conv-petal-fg" style={{left:p.left,width:p.w,height:p.h,'--petal-d':p.d,'--petal-delay':p.delay,'--petal-x':p.x,'--petal-r':p.r,'--petal-o':p.o} as React.CSSProperties} />)}
    </div>
    {dialog&&(()=>{const detectedPkg=dialog.kind==='shortcut'&&!APP_TARGETS.some(a=>a.id===formTarget)?extractPlayPackage(formTarget):null;return <div className="conv-dialog-backdrop"><form ref={dialogRef} className="conv-dialog" role="dialog" aria-modal="true" aria-labelledby="conv-dialog-title" onSubmit={submit} onKeyDown={e=>{if(e.key!=='Tab')return;const list=Array.from(e.currentTarget.querySelectorAll<HTMLElement>('button:not(:disabled), input, select'));const first=list[0],last=list[list.length-1];if(e.shiftKey&&document.activeElement===first){e.preventDefault();last?.focus();}else if(!e.shiftKey&&document.activeElement===last){e.preventDefault();first?.focus();}}}><h2 id="conv-dialog-title">{dialog.kind==='shortcut'?'바로가기 편집':dialog.kind==='drive'?'Drive 폴더 등록':dialog.kind==='folder'?'새 폴더':dialog.kind==='delete'?'파일 삭제':'파일 이름 변경'}</h2>{dialog.kind==='delete'?<p>「{dialog.row.name}」 파일을 {destination==='device'?'연결한 기기 폴더에서':'이 브라우저에서'} 삭제할까요?</p>:<label>이름<input value={formName} required maxLength={120} onChange={e=>setFormName(e.target.value)}/></label>}{dialog.kind==='shortcut'&&<><label>OS 기능<select value={APP_TARGETS.some(a=>a.id===formTarget)?formTarget:'__url'} onChange={e=>setFormTarget(e.target.value==='__url'?'':e.target.value)}>{APP_TARGETS.map(a=><option key={a.id} value={a.id}>{a.name}</option>)}<option value="__url">웹 주소 / 앱 링크 직접 입력</option></select></label>{!APP_TARGETS.some(a=>a.id===formTarget)&&<><label>주소<input value={formTarget} placeholder="Play 스토어 링크, 패키지명(com.xxx), https://… 또는 intent://…" required onChange={e=>setFormTarget(e.target.value)}/></label>{detectedPkg&&<p className="conv-pkg-hint">앱 패키지 감지됨: <b>{detectedPkg.packageName}</b> (실행 시 Android 앱 인텐트로 자동 실행)</p>}<div className="conv-preset-block"><span>자주 쓰는 태블릿 앱 프리셋</span><div className="conv-preset-grid">{TABLET_APP_PRESETS.map(preset=><button key={preset.packageName} type="button" className={`conv-preset-btn${detectedPkg?.packageName===preset.packageName?' is-active':''}`} onClick={()=>{setFormTarget(preset.playUrl);setFormName(prev=>{const trimmed=prev.trim();const replaceable=!trimmed||/^태블릿\s*\d+$/.test(trimmed)||/^PC\s*\d+$/.test(trimmed)||trimmed==='폴더'||TABLET_APP_PRESETS.some(p=>p.label===trimmed);return replaceable?preset.label:prev;});setFormError('');}}>{preset.label}</button>)}</div></div></>}<p>Play 스토어 링크나 패키지명(예: com.kakao.talk)을 넣으면 안드로이드 앱으로 실행되며, 일반 웹 주소는 새 창으로 열립니다.</p></>}{dialog.kind==='drive'&&<><label>Drive 폴더 주소<input type="url" value={formTarget} placeholder="https://drive.google.com/drive/folders/…" required onChange={e=>setFormTarget(e.target.value)}/></label><p>등록한 폴더를 새 창에서 열어요.</p></>}{formError&&<p role="alert" className="conv-form-error">{formError}</p>}<div className="conv-dialog-actions"><button type="button" disabled={busy} onClick={()=>setDialog(null)}>취소</button><button type="submit" disabled={busy}>{busy?'처리 중…':dialog.kind==='delete'?'삭제':'저장'}</button></div></form></div>;})()}
    {!state.isMaximized&&!state.isPinned&&resize.resizeHandles}
  </section>;
}
