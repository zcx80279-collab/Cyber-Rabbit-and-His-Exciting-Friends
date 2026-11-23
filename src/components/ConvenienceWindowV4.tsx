import React, {useEffect, useMemo, useRef, useState} from 'react';
import {BookOpen, Box, Calendar, ChevronLeft, ChevronRight, FileText, Folder, Globe, HardDrive, Image, MessageCircle, Monitor, Pencil, Play, Settings, Smartphone, Sparkles, X} from 'lucide-react';
import {useWindowManager, createDefaultFolderWindowState} from '../context/WindowManagerContext';
import {useDraggableWindow} from '../hooks/useDraggableWindow';
import {useResizableWindow} from '../hooks/useResizableWindow';
import {CyberWindowControls} from './CyberWindowFrame';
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
  type DiaryEntry,
  formatDateKey,
  getEntriesForDate,
  getMonthScheduleSummary,
  getTodayDateKey,
  normalizeDateKey,
  readConvenienceShortcutsSync,
  readDiaryEntriesSync,
  saveConvenienceShortcuts,
} from '../utils/diaryStorage';

const CONVENIENCE_STYLES_V4 = ".convenience-window.conv-reference{position:fixed;display:flex;flex-direction:column;overflow:visible;color:#f8e9ff;z-index:100;container:conv-window / size;min-width:min(300px,calc(100vw - 12px));min-height:min(280px,calc(100dvh - 68px));border:1px solid #cb7efa;border-radius:9px;background:#12082b;box-shadow:0 0 22px #9c4bf655;isolation:isolate;font-family:'Noto Sans KR',system-ui,sans-serif;}\n.conv-ambient-bg{position:absolute;inset:0;border-radius:8px;overflow:hidden;pointer-events:none;z-index:0;background:radial-gradient(ellipse at 86% 18%,rgba(255,112,216,0.38),transparent 46%),radial-gradient(ellipse at 18% 24%,rgba(46,224,255,0.24),transparent 48%),radial-gradient(ellipse at 54% 66%,rgba(164,74,255,0.34),transparent 56%),linear-gradient(180deg,#160c38 0%,#25124f 38%,#34165e 70%,#170b30 100%);}\n.conv-cityscape{position:absolute;left:0;right:0;top:48px;bottom:0;width:100%;height:calc(100% - 48px);opacity:.96;}\n.conv-sakura-glow{position:absolute;top:42px;right:-24px;width:320px;height:240px;border-radius:50%;background:radial-gradient(circle,rgba(255,134,224,0.36),rgba(196,82,238,0.16) 55%,transparent 76%);filter:blur(22px);}\n.conv-sakura-glow-left{position:absolute;bottom:32px;left:-36px;width:280px;height:210px;border-radius:50%;background:radial-gradient(circle,rgba(56,226,255,0.22),rgba(168,78,242,0.12) 55%,transparent 76%);filter:blur(22px);}\n.conv-fg-petals{position:absolute;inset:0;border-radius:8px;overflow:hidden;pointer-events:none;z-index:3;}\n.conv-petal{position:absolute;top:-20px;border-radius:84% 14% 80% 18% / 78% 18% 84% 14%;background:linear-gradient(135deg,#ffe9f8 0%,#ff8ae2 52%,#e445f5 100%);box-shadow:0 0 10px rgba(255,116,220,0.78),0 0 4px rgba(255,214,244,0.65);will-change:transform,opacity;animation:convPetalDrift var(--petal-d,16s) linear var(--petal-delay,0s) infinite;}\n.conv-petal.conv-petal-fg{background:linear-gradient(135deg,#fff0fa 0%,#ff9ce6 56%,#ea5af7 100%);box-shadow:0 0 12px rgba(255,126,224,0.72);}\n@keyframes convPetalDrift{0%{transform:translate3d(0,-24px,0) rotate(0deg);opacity:0;}10%{opacity:var(--petal-o,0.78);}50%{transform:translate3d(var(--petal-x,36px),340px,0) rotate(calc(var(--petal-r,160deg) * 0.5));opacity:var(--petal-o,0.78);}88%{opacity:var(--petal-o,0.62);}100%{transform:translate3d(calc(var(--petal-x,36px) * 1.45),780px,0) rotate(var(--petal-r,160deg));opacity:0;}}\n@media (prefers-reduced-motion:reduce){.conv-petal{animation:none;top:auto;opacity:.45;}}\n.conv-reference button{cursor:pointer;}.conv-reference button:disabled{cursor:default;opacity:.42;}.conv-reference button:focus-visible,.conv-reference input:focus-visible,.conv-reference select:focus-visible{outline:2px solid #7be7ff;outline-offset:2px;}\n.conv-reference svg{flex-shrink:0;}.conv-sr-only{position:absolute;width:1px;height:1px;overflow:hidden;clip-path:inset(50%);}\n.conv-art-header{position:relative;z-index:1;height:clamp(48px,6.6cqw,138px);flex-shrink:0;overflow:hidden;border-radius:8px 8px 0 0;cursor:grab;touch-action:none;user-select:none;border-bottom:1px solid #7a49a8;background:#0d091b;}\n.conv-art-header>img{position:absolute;left:0;top:-5.53cqw;max-width:none;width:100%;pointer-events:none;user-select:none;}\n.conv-art-header nav{position:absolute;right:0;top:0;z-index:48;height:auto;min-height:0;width:auto;min-width:0;display:flex;align-items:center;justify-content:flex-end;gap:5px;background:transparent;border:0;border-radius:0;padding:8px 10px 4px;}\n.conv-art-header nav .cyber-window-controls-group .cyber-window-control{background:rgba(16,8,28,0.52);backdrop-filter:blur(6px);-webkit-backdrop-filter:blur(6px);border:1px solid rgba(232,145,248,0.58);color:#f7d5ee;box-shadow:0 2px 8px rgba(8,3,18,0.45),0 0 7px rgba(217,70,239,0.22),inset 0 0 5px rgba(235,161,236,0.14);}\n.conv-art-header nav .cyber-window-controls-group .cyber-window-control:hover{background:rgba(61,29,79,0.72);border-color:#f598ff;color:#ffffff;box-shadow:0 0 10px rgba(235,161,236,0.45),inset 0 0 7px rgba(244,114,182,0.25);}\n.conv-art-header nav .cyber-window-controls-group .cyber-window-control.cyber-window-close{border-color:rgba(232,145,248,0.58);color:#f7d5ee;}\n.conv-art-header nav .cyber-window-controls-group .cyber-window-control.cyber-window-close:hover{background:rgba(154,40,88,0.82);border-color:#ff8fb5;color:#ffffff;box-shadow:0 0 10px rgba(255,143,181,0.5),inset 0 0 7px rgba(255,143,181,0.25);}\n.conv-reference-body{position:relative;z-index:1;flex:1;min-height:0;overflow:auto;display:grid;grid-template-columns:minmax(0,1.28fr) minmax(0,1.22fr);grid-template-rows:minmax(0,1fr) minmax(0,1fr);grid-template-areas:'programs calendar' 'tablet calendar';gap:clamp(8px,1.2cqw,14px);padding:clamp(8px,1.4cqw,14px) clamp(10px,1.6cqw,18px) 8px;background:transparent;}\n.conv-reference .conv-panel{position:relative;min-width:0;min-height:0;padding:clamp(8px,1.2cqw,13px);border:1px solid rgba(176,105,235,0.86);border-radius:4px 15px 4px 15px;background:linear-gradient(125deg,rgba(22,13,44,0.56),rgba(13,10,30,0.54) 70%);backdrop-filter:blur(8px);-webkit-backdrop-filter:blur(8px);box-shadow:inset 0 0 0 1px rgba(190,136,236,0.22),0 4px 18px rgba(8,4,20,0.34),0 0 10px rgba(142,68,214,0.2);}\n.conv-reference .conv-panel:before,.conv-reference .conv-panel:after{content:'';position:absolute;width:34px;height:3px;border-radius:6px;pointer-events:none;}.conv-reference .conv-panel:before{top:0;left:11px;background:linear-gradient(90deg,#e880f1,#923aff);box-shadow:0 0 10px #b651f5;}.conv-reference .conv-panel:after{right:12px;bottom:0;background:#0de1f0;box-shadow:0 0 10px #24cfff;}\n.conv-reference .conv-panel h2{margin:0;display:flex;align-items:center;gap:7px;color:#fbf2ff;font-size:clamp(12px,1.25cqw,20px);font-weight:750;line-height:1.35;text-shadow:0 1px 4px rgba(8,3,20,0.88);}.conv-reference .conv-panel h2 svg{width:18px;height:18px;color:#dab8f8;filter:drop-shadow(0 0 4px rgba(182,110,245,0.5));}\n.conv-reference .conv-programs{grid-area:programs;display:flex;flex-direction:column;gap:clamp(6px,1.1cqh,14px);}\n.conv-reference .conv-pc-grid{flex:1;min-height:66px;height:auto;display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:clamp(6px,1cqw,10px);}\n.conv-shortcut{position:relative;border:1px solid rgba(35,202,230,0.84);border-radius:4px 13px 4px 13px;box-shadow:inset 0 0 15px rgba(35,179,210,0.16),0 0 13px rgba(22,189,213,0.16);background:linear-gradient(130deg,rgba(12,38,60,0.52),rgba(14,20,44,0.55) 70%);min-height:62px;overflow:hidden;}\n.conv-shortcut-open{display:flex;flex-direction:column;align-items:center;justify-content:center;gap:5px;color:#f7f2ff;width:100%;height:100%;min-height:62px;padding:8px 6px;border:0;background:transparent;text-shadow:0 1px 5px rgba(5,3,18,0.92);}.conv-shortcut-open:hover{background:#48dff924;}.conv-shortcut-open>svg{width:clamp(22px,2.8cqw,50px);height:clamp(22px,2.8cqw,50px);color:#6ef0ff;filter:drop-shadow(0 0 10px rgba(5,214,255,0.75));}.conv-shortcut-open strong{font-size:clamp(11px,1.1cqw,18px);max-width:95%;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;}\n.conv-shortcut-sub{font:500 9.5px 'JetBrains Mono',monospace;color:#dfb9ff;opacity:.88;max-width:92%;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;line-height:1.2;}\n.conv-edit{position:absolute;top:4px;right:4px;width:26px;height:26px;display:grid;place-items:center;border:1px solid #27839b88;border-radius:5px;color:#d6daef;background:rgba(10,24,40,0.68);}.conv-edit svg{width:13px;height:13px;}.conv-edit:hover{color:white;background:#337a8f;}\n.conv-reference .conv-calendar{grid-area:calendar;container:conv-cal / size;display:flex;flex-direction:column;gap:clamp(4px,1.2cqh,9px);overflow:hidden;min-width:0;min-height:0;}\n.conv-reference .conv-month{display:flex;align-items:center;justify-content:space-between;gap:6px;margin:0;flex-shrink:0;}.conv-month-nav{display:inline-flex;align-items:center;gap:2px;min-width:0;}.conv-reference .conv-month h2{margin:0;font-size:clamp(12px,3.2cqw,19px);white-space:nowrap;}.conv-reference .conv-month-nav button{border:0;background:transparent;color:#efd2ff;padding:4px;display:inline-flex;align-items:center;justify-content:center;border-radius:5px;}.conv-reference .conv-month-nav button:hover{background:rgba(199,126,250,0.18);}.conv-month-nav svg{width:15px;height:15px;}\n.conv-reference .conv-days{display:grid;grid-template-columns:repeat(7,minmax(0,1fr));grid-template-rows:clamp(16px,4cqh,22px) repeat(var(--conv-weeks,6),minmax(0,1fr));gap:clamp(2px,0.7cqh,5px) clamp(2px,0.7cqw,5px);flex:1 1 0%;min-height:0;margin:0;text-align:center;}\n.conv-reference .conv-days>b{min-width:0;min-height:0;display:flex;align-items:center;justify-content:center;font-size:clamp(10px,2.3cqw,13px);font-weight:700;color:#e9d6ff;text-shadow:0 1px 4px rgba(6,3,18,0.92);}\n.conv-reference .conv-days>button{min-width:0;min-height:0;width:100%;height:100%;font-size:clamp(10.5px,2.5cqw,15px);display:flex;flex-direction:column;align-items:center;justify-content:center;gap:2px;line-height:1.05;color:#f7f0ff;text-shadow:0 1px 4px rgba(6,3,18,0.92);border:1px solid transparent;background:transparent;padding:2px;border-radius:6px;overflow:hidden;transition:border-color .15s,background .15s;}\n.conv-reference .conv-days [data-weekday='0']{color:#ff84c8;}.conv-reference .conv-days [data-weekday='6']{color:#4ae0ff;}\n.conv-reference .conv-days [data-today='true']{color:white;background:linear-gradient(120deg,#a544f0,#8a27dc);border-color:#edc8ff;box-shadow:0 0 10px #af51f777;font-weight:800;}\n.conv-reference .conv-days [aria-pressed='true']:not([data-today='true']){color:#7deaff;border-color:#04bedc;background:rgba(7,55,75,0.75);}\n.conv-reference .conv-days button:not(:disabled):hover{border-color:#c06dec;background:rgba(164,86,238,0.16);}\n.conv-day-top{display:flex;align-items:center;justify-content:center;gap:3px;width:100%;min-width:0;flex-shrink:0;}.conv-day-num{font-weight:650;line-height:1.1;}\n.conv-day-count{display:none;align-items:center;justify-content:center;font:700 9px/1 'JetBrains Mono',monospace;padding:1px 4px;border-radius:999px;background:rgba(72,229,255,0.18);border:1px solid rgba(72,229,255,0.42);color:#97f0ff;flex-shrink:0;}\n.conv-day-dots{display:inline-flex;align-items:center;justify-content:center;gap:2px;height:4px;flex-shrink:0;}.conv-day-dots i{display:block;width:4px;height:4px;border-radius:50%;}.conv-day-dots i.is-schedule{background:#48e5ff;box-shadow:0 0 4px #48e5ff;}.conv-day-dots i.is-diary{background:#ff8ae2;box-shadow:0 0 4px #ff8ae2;}.conv-day-dots i.is-other{background:#c88bff;box-shadow:0 0 4px #c88bff;}\n.conv-day-items{display:none;flex-direction:column;gap:2px;width:100%;min-width:0;flex:1;min-height:0;overflow:hidden;}\n.conv-day-chip{display:block;width:100%;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;text-align:left;font-size:clamp(8.5px,1.85cqw,10.5px);line-height:1.25;padding:1px 4px;border-radius:3px;background:rgba(72,229,255,0.14);border-left:2px solid #48e5ff;color:#eef9ff;}\n.conv-calendar-preview{display:flex;flex-direction:column;gap:4px;padding:6px 8px;border:1px solid rgba(192,110,245,0.48);border-radius:4px 10px 4px 10px;background:rgba(14,8,34,0.68);flex:0 1 auto;min-height:50px;max-height:clamp(62px,24cqh,210px);overflow:hidden;}\n.conv-preview-head{display:flex;align-items:center;justify-content:space-between;gap:6px;font-size:10px;color:#e7cfff;flex-shrink:0;}.conv-preview-head strong{color:#7deaff;font-weight:700;white-space:nowrap;}\n.conv-preview-list{display:grid;grid-template-columns:minmax(0,1fr);gap:3px;flex:1;min-height:0;overflow-y:auto;align-content:start;padding-right:2px;}\n.conv-preview-item{display:flex;align-items:center;gap:5px;font-size:clamp(10px,2cqw,11.5px);line-height:1.3;color:#f5ebff;padding:1px 0;width:100%;min-width:0;}\n.conv-preview-dot{width:6px;height:6px;border-radius:50%;flex-shrink:0;}.conv-preview-time{color:#8be9ff;font-family:'JetBrains Mono',monospace;font-size:9px;flex-shrink:0;}.conv-preview-title{min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;}.conv-preview-title.is-done{text-decoration:line-through;opacity:.62;}\n.conv-preview-empty{font-size:10px;color:#bba3dc;margin:0;line-height:1.35;}\n.conv-reference .conv-tablet{grid-area:tablet;display:flex;flex-direction:column;gap:clamp(6px,1.1cqh,12px);}.conv-reference .conv-tablet-grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:clamp(6px,1cqw,10px);flex:1;height:auto;min-height:66px;}.conv-tablet .conv-shortcut{border-color:rgba(212,102,232,0.85);background:linear-gradient(130deg,rgba(62,18,74,0.52),rgba(32,14,48,0.55));box-shadow:inset 0 0 20px rgba(221,104,239,0.12),0 0 10px rgba(202,76,204,0.2);}.conv-tablet .conv-shortcut-open>svg{color:#f5b4ff;filter:drop-shadow(0 0 9px rgba(239,86,247,0.65));}.conv-tablet .conv-edit{border-color:#9a50b988;background:rgba(40,17,50,0.72);}\n.conv-launch-toast{position:absolute;left:18px;right:18px;bottom:38px;z-index:95;display:flex;align-items:center;justify-content:space-between;gap:10px;padding:10px 13px;border-radius:8px;border:1px solid #48e5ff;background:rgba(14,9,34,0.94);backdrop-filter:blur(10px);-webkit-backdrop-filter:blur(10px);color:#f3f9ff;font-size:11.5px;line-height:1.45;box-shadow:0 6px 22px rgba(4,2,14,0.68),0 0 14px rgba(72,229,255,0.28);}\n.conv-launch-toast.is-warn{border-color:#ff84c8;box-shadow:0 6px 22px rgba(4,2,14,0.68),0 0 14px rgba(255,132,200,0.28);}\n.conv-launch-toast button{display:grid;place-items:center;width:24px;height:24px;border:1px solid rgba(214,180,252,0.38);border-radius:5px;background:rgba(38,18,62,0.7);color:#f4e6ff;flex-shrink:0;}\n.conv-launch-toast button svg{width:13px;height:13px;}\n.conv-notice{position:relative;z-index:1;min-height:28px;flex-shrink:0;max-height:52px;overflow:hidden;display:flex;align-items:center;padding:6px 18px 11px;border-top:0;border-radius:0 0 8px 8px;background:rgba(12,6,26,0.42);backdrop-filter:blur(6px);-webkit-backdrop-filter:blur(6px);color:#cabae6;font-size:10px;line-height:1.45;white-space:nowrap;text-overflow:ellipsis;text-shadow:0 1px 3px rgba(6,3,18,0.9);}\n.conv-dialog-backdrop{position:absolute;inset:0;border-radius:8px;background:#03010acb;z-index:100;display:flex;align-items:center;justify-content:center;padding:15px;}.conv-dialog{display:flex;flex-direction:column;gap:12px;background:#160d24;color:#efdff9;border:1px solid #c779ea;border-radius:10px;box-shadow:0 0 25px #c055e344;padding:20px;width:460px;max-width:100%;max-height:100%;overflow:auto;font-size:12px;}.conv-dialog h2{font-size:16px;margin:0;display:flex;align-items:center;gap:7px;}.conv-dialog label{display:flex;flex-direction:column;gap:5px;}.conv-dialog input:not([type='radio']):not([type='checkbox']),.conv-dialog select{border:1px solid #8a58ac;background:#0c0817;color:#f8e6ff;padding:8px 10px;border-radius:5px;min-width:0;}.conv-dialog input.conv-mono-input{font-family:'JetBrains Mono',monospace;font-size:11.5px;}.conv-dialog p{color:#bba3d2;line-height:1.55;margin:0;font-size:11px;}.conv-dialog .conv-pkg-hint{color:#7be7ff;font-size:11px;line-height:1.45;margin:-4px 0 0;}.conv-mode-tabs{display:grid;grid-template-columns:1fr 1fr;gap:6px;padding:3px;border-radius:7px;background:#0d0719;border:1px solid #59337a;}.conv-mode-tab{padding:6px 10px;border:1px solid transparent;border-radius:5px;background:transparent;color:#cbb4e4;font-size:11.5px;font-weight:600;}.conv-mode-tab.is-active{background:linear-gradient(125deg,#5a258c,#3a1866);border-color:#d888f8;color:#ffffff;box-shadow:0 0 10px rgba(216,136,248,0.28);}\n.conv-preset-block{display:flex;flex-direction:column;gap:7px;}.conv-preset-block>span{font-size:11px;color:#d6b8f2;font-weight:600;}.conv-preset-grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:6px;max-height:198px;overflow:auto;padding-right:2px;}.conv-preset-btn{display:flex;align-items:center;gap:8px;padding:7px 9px;border:1px solid #6e3e96;border-radius:6px;background:#211136;color:#f4e6ff;text-align:left;transition:background .15s,border-color .15s,box-shadow .15s;min-width:0;}.conv-preset-btn svg{width:15px;height:15px;color:#e7a8ff;flex-shrink:0;}.conv-preset-btn span{display:flex;flex-direction:column;min-width:0;gap:1px;}.conv-preset-btn strong{font-size:11.5px;font-weight:700;color:#fbf2ff;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;}.conv-preset-btn small{font:500 9.5px 'JetBrains Mono',monospace;color:#bda2dc;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;}.conv-preset-btn.is-featured{border-color:#eb7af5;background:linear-gradient(125deg,#33134f,#221138);}.conv-preset-btn.is-featured svg{color:#79eeff;}.conv-preset-btn:hover{background:#381c59;border-color:#df94ff;}.conv-preset-btn.is-active{background:linear-gradient(125deg,#5e2791,#3c1b6e);border-color:#7be7ff;color:#ffffff;box-shadow:0 0 10px rgba(123,231,255,0.35);}.conv-preset-btn.is-active small{color:#9cefff;}.conv-dialog .conv-form-error{color:#ff9bb7;line-height:1.45;}.conv-dialog-actions{display:flex;justify-content:flex-end;gap:8px;}.conv-dialog-actions button{padding:8px 17px;background:#321447;color:#f9e5ff;border:1px solid #9e58c5;border-radius:5px;}.conv-dialog-actions button[type='submit']{background:#773393;}\n@container conv-cal (min-width:300px) and (min-height:320px){.conv-day-count{display:inline-flex;}}\n@container conv-cal (min-width:390px) and (min-height:390px){.conv-reference .conv-days>button:not(:disabled){align-items:stretch;justify-content:flex-start;padding:clamp(3px,0.8cqh,5px) clamp(3px,0.9cqw,6px);border-color:rgba(168,108,238,0.24);background:rgba(16,9,38,0.44);}.conv-day-top{justify-content:space-between;}.conv-day-dots{justify-content:flex-start;}.conv-day-items{display:flex;}}\n@container conv-cal (min-width:440px) and (min-height:311px){.conv-preview-list{grid-template-columns:repeat(2,minmax(0,1fr));column-gap:10px;}}\n@container conv-cal (min-width:420px) and (max-height:310px){.conv-reference .conv-calendar{display:grid;grid-template-columns:minmax(220px,1.4fr) minmax(150px,0.9fr);grid-template-rows:auto minmax(0,1fr);grid-template-areas:'month month' 'days preview';column-gap:10px;row-gap:6px;}.conv-reference .conv-month{grid-area:month;}.conv-reference .conv-days{grid-area:days;}.conv-calendar-preview{grid-area:preview;max-height:none;height:100%;}}\n@container conv-window (max-height:500px){.conv-art-header{height:46px;}.conv-reference-body{gap:8px;padding:8px 12px 6px;}.conv-reference .conv-panel{padding:8px 10px;}.conv-shortcut,.conv-shortcut-open{min-height:52px;padding:6px 4px;gap:3px;}.conv-notice{min-height:24px;padding:4px 12px 6px;}}\n@container conv-window (max-width:720px){.conv-reference-body{grid-template-columns:1fr;grid-template-rows:auto minmax(230px,1fr) auto;grid-template-areas:'programs' 'calendar' 'tablet';gap:10px;padding:10px 12px 8px;}.conv-reference .conv-panel h2{font-size:12px;}.conv-shortcut-open strong{font-size:12px;}.conv-shortcut-open>svg{width:clamp(24px,4.5cqw,34px);height:clamp(24px,4.5cqw,34px);}}\n@container conv-window (max-width:450px){.conv-reference-body{grid-template-columns:1fr;grid-template-rows:auto minmax(240px,1fr) auto;grid-template-areas:'programs' 'calendar' 'tablet';}.conv-reference .conv-pc-grid{grid-template-columns:repeat(2,minmax(0,1fr));gap:6px;}.conv-shortcut-open{min-height:58px;gap:4px;padding:6px;}.conv-shortcut{min-height:58px;}.conv-art-header>img{height:130px;object-fit:cover;object-position:left center;top:-15px;width:630px;}.conv-art-header nav{height:auto;padding:6px 8px;}.conv-notice{font-size:10px;}.conv-preset-grid{grid-template-columns:1fr;}}\n";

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

export function ConvenienceWindow({
  onOpenShortcut,
}:{
  onOpenShortcut:(id:string)=>void;
}) {
  const ref=useRef<HTMLElement|null>(null);
  const {windows,bringToFront,getZIndex}=useWindowManager();
  const state=windows.convenience||createDefaultFolderWindowState('convenience','편의성');
  const drag=useDraggableWindow('convenience',ref);
  const resize=useResizableWindow('convenience',ref,{width:300,height:280});
  const [month,setMonth]=useState(()=>{const now=new Date();return new Date(now.getFullYear(),now.getMonth(),1);});
  const [selected,setSelected]=useState(()=>getTodayDateKey());
  const [diaryEntries,setDiaryEntries]=useState<DiaryEntry[]>(()=>readDiaryEntriesSync());
  const [pc,setPc]=useState(()=>readConvenienceShortcutsSync('pc',DEFAULT_PC));
  const [tablet,setTablet]=useState(()=>readConvenienceShortcutsSync('tablet',DEFAULT_TABLET));
  const [notice,setNotice]=useState('');
  const [busy,setBusy]=useState(false);

  type ConvenienceDialog = null | {kind:'shortcut';group:'pc'|'tablet';index:number};

  const [dialog,setDialog]=useState<ConvenienceDialog>(null);
  const [formName,setFormName]=useState('');
  const [formTarget,setFormTarget]=useState('');
  const [shortcutMode,setShortcutMode]=useState<'external'|'os'>('external');
  const [nameTouched,setNameTouched]=useState(false);
  const [formError,setFormError]=useState('');
  const [launchToast,setLaunchToast]=useState<null|{tone:'info'|'warn';text:string}>(null);
  const toastTimerRef=useRef<ReturnType<typeof setTimeout>|null>(null);
  const dialogRef=useRef<HTMLFormElement>(null);

  const days=useMemo(()=>{const first=month.getDay();const total=new Date(month.getFullYear(),month.getMonth()+1,0).getDate();return Array.from({length:Math.ceil((first+total)/7)*7},(_,i)=>i>=first&&i<first+total?i-first+1:0);},[month]);
  const weekCount=Math.max(4,Math.ceil(days.length/7));
  const selectedDateKey=useMemo(()=>normalizeDateKey(selected||getTodayDateKey()),[selected]);
  const monthSummary=useMemo(()=>getMonthScheduleSummary(diaryEntries,month.getFullYear(),month.getMonth()+1),[diaryEntries,month]);
  const selectedEntries=useMemo(()=>getEntriesForDate(diaryEntries,selectedDateKey),[diaryEntries,selectedDateKey]);

  const showLaunchToast=(text:string,tone:'info'|'warn'='info')=>{
    if(toastTimerRef.current)clearTimeout(toastTimerRef.current);
    setLaunchToast({tone,text});
    toastTimerRef.current=setTimeout(()=>setLaunchToast(null),4500);
  };
  useEffect(()=>()=>{
    if(toastTimerRef.current)clearTimeout(toastTimerRef.current);
  },[]);

  useEffect(()=>{
    const syncDiary=()=>{setDiaryEntries(readDiaryEntriesSync());};
    const syncConv=()=>{setPc(readConvenienceShortcutsSync('pc',DEFAULT_PC));setTablet(readConvenienceShortcutsSync('tablet',DEFAULT_TABLET));};
    window.addEventListener('omnis-diary-updated',syncDiary);
    window.addEventListener('omnis-convenience-updated',syncConv);
    return()=>{
      window.removeEventListener('omnis-diary-updated',syncDiary);
      window.removeEventListener('omnis-convenience-updated',syncConv);
    };
  },[]);

  useEffect(()=>{if(!dialog)return;setFormError('');const previous=document.activeElement as HTMLElement|null;dialogRef.current?.querySelector<HTMLElement>('input:not([disabled]), select:not([disabled]), button:not([disabled])')?.focus();const escape=(e:KeyboardEvent)=>{if(e.key==='Escape')setDialog(null);};window.addEventListener('keydown',escape);return()=>{window.removeEventListener('keydown',escape);previous?.focus();};},[dialog]);
  if(!state.isOpen||state.isMinimized)return null;
  const now=new Date();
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

  const submit=async(e:React.FormEvent)=>{
    e.preventDefault();
    if(!dialog||busy)return;
    setFormError('');
    setBusy(true);
    try {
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
      setDialog(null);
    }catch(error:any){
      setFormError(error.message||'작업을 완료하지 못했어요.');
    }finally{
      setBusy(false);
    }
  };

  const iconComponents=[Monitor,Folder,Box,Settings];
  const topPos = state.position.y || 12;
  return <section ref={ref} data-window-id="convenience" data-feature-version="1116-FIX06" role="dialog" aria-label="편의성" onPointerDownCapture={()=>bringToFront('convenience')} className="convenience-window conv-reference" style={{...drag.windowStyle,left:state.isMaximized?6:state.position.x||'max(8px, calc((100vw - 1180px) / 2))',top:state.isMaximized?6:topPos,width:state.isMaximized?'auto':state.size.width,height:state.isMaximized?'auto':state.size.height,maxWidth:state.isMaximized?'none':'calc(100vw - 12px)',maxHeight:state.isMaximized?'none':'calc(100dvh - 60px)',right:state.isMaximized?6:undefined,bottom:state.isMaximized?'calc(58px + env(safe-area-inset-bottom, 0px))':undefined,zIndex:getZIndex('convenience')}}>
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
        </div>
        <div className="conv-days" style={{'--conv-weeks':String(weekCount)} as React.CSSProperties}>
          {WEEK.map((d,i)=><b key={d} data-weekday={i}>{d}</b>)}
          {days.map((day,i)=>{
            const key=day?formatDateKey(month.getFullYear(),month.getMonth()+1,day):'';
            const summary=key?monthSummary[key]:undefined;
            return <button type="button" disabled={!day} key={i} data-weekday={i%7} data-today={day===now.getDate()&&month.getMonth()===now.getMonth()&&month.getFullYear()===now.getFullYear()} data-has-entry={summary?'true':undefined} aria-pressed={!!day&&selectedDateKey===key} onClick={()=>{if(key)setSelected(key);}} aria-label={day?`${month.getFullYear()}년 ${month.getMonth()+1}월 ${day}일${summary?` (일정·기록 ${summary.total}건)`:''}`:undefined}>
              <span className="conv-day-top">
                <span className="conv-day-num">{day||''}</span>
                {summary&&summary.total>0&&<span className="conv-day-count" aria-hidden="true">{summary.total}</span>}
              </span>
              {summary&&<span className="conv-day-dots" aria-hidden="true">{summary.hasSchedule&&<i className="is-schedule"/>}{summary.hasDiary&&<i className="is-diary"/>}{!summary.hasSchedule&&!summary.hasDiary&&<i className="is-other"/>}</span>}
              {summary&&summary.previewTitles.length>0&&<span className="conv-day-items" aria-hidden="true">{summary.previewTitles.slice(0,2).map((titleText,idx)=><span key={idx} className="conv-day-chip">{titleText}</span>)}</span>}
            </button>;
          })}
        </div>
        <div className="conv-calendar-preview" aria-label="선택한 날짜 일정 프리뷰">
          <div className="conv-preview-head">
            <strong>{selectedDateKey.slice(5).replace('-','.')} ({selectedEntries.length}건)</strong>
          </div>
          {selectedEntries.length>0?<div className="conv-preview-list">{selectedEntries.map(entry=><div key={entry.id} className="conv-preview-item"><span className="conv-preview-dot" style={{backgroundColor:DIARY_CATEGORY_META[entry.category].dotColor}}/>{entry.time&&<span className="conv-preview-time">{entry.time}</span>}<span className={`conv-preview-title${entry.completed?' is-done':''}`}>{entry.title}</span></div>)}</div>:<p className="conv-preview-empty">등록된 일정·다이어리가 없어요.</p>}
        </div>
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
    <footer className="conv-notice" role="status">{notice||'편의성 · 프로그램 및 태블릿 바로가기'}</footer>
    <div className="conv-fg-petals" aria-hidden="true">
      {FG_SAKURA_PETALS.map((p,i)=><span key={i} className="conv-petal conv-petal-fg" style={{left:p.left,width:p.w,height:p.h,'--petal-d':p.d,'--petal-delay':p.delay,'--petal-x':p.x,'--petal-r':p.r,'--petal-o':p.o} as React.CSSProperties} />)}
    </div>
    {dialog&&(()=>{
      const classifiedTarget=classifyShortcutTarget(formTarget);
      const matchedPreset=findMatchingTabletPreset(formTarget);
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
              {dialog.group==='tablet'?'태블릿 앱 바로가기 설정':'프로그램 바로가기 편집'}
            </h2>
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
            {shortcutMode==='external'&&(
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
            {shortcutMode==='os'?(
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
                {classifiedTarget.kind==='android-package'&&(
                  <p className="conv-pkg-hint">
                    패키지 실행 대상: <b>{classifiedTarget.packageName}</b> (Android에서 설치된 앱 즉시 실행)
                  </p>
                )}
                {classifiedTarget.kind==='deep-link'&&(
                  <p className="conv-pkg-hint">
                    딥링크 실행 대상: <b>{classifiedTarget.url}</b>
                  </p>
                )}
                {classifiedTarget.kind==='web-url'&&(
                  <p className="conv-pkg-hint">
                    웹 주소 열기: <b>{classifiedTarget.url}</b>
                  </p>
                )}
                <p>
                  Android 태블릿(APK)에서는 Capacitor AppLauncher로 설치된 앱을 바로 실행하며, 웹 브라우저 테스트 시에는 안내 메시지가 표시됩니다.
                </p>
              </>
            )}
            {formError&&<p role="alert" className="conv-form-error">{formError}</p>}
            <div className="conv-dialog-actions">
              <button type="button" disabled={busy} onClick={()=>setDialog(null)}>취소</button>
              <button type="submit" disabled={busy}>
                {busy?'처리 중…':'저장'}
              </button>
            </div>
          </form>
        </div>
      );
    })()}
    {!state.isMaximized&&!state.isPinned&&resize.resizeHandles}
  </section>;
}
