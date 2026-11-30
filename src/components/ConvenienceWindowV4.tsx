import React, {useCallback, useEffect, useMemo, useRef, useState} from 'react';
import {
  ArrowUp,
  BookOpen,
  Calendar,
  ChevronLeft,
  ChevronRight,
  Download,
  ExternalLink,
  File as FileIcon,
  FilePlus,
  FileText,
  Folder,
  FolderInput,
  FolderOpen,
  FolderPlus,
  Gamepad2,
  Globe,
  HardDrive,
  Image,
  Link2,
  MessageCircle,
  Pencil,
  Play,
  RefreshCw,
  Settings,
  Smartphone,
  Sparkles,
  Trash2,
  UploadCloud,
  X,
} from 'lucide-react';
import {useWindowManager, createDefaultFolderWindowState} from '../context/WindowManagerContext';
import {useDraggableWindow} from '../hooks/useDraggableWindow';
import {useResizableWindow} from '../hooks/useResizableWindow';
import {CyberWindowControls} from './CyberWindowFrame';
import {OsDiaryRecords} from './OsDiaryRecords';
import {
  OS_DIARY_RECORDS_UPDATED_EVENT,
  appendOsDiaryRecord,
  deleteOsDiarySchedule,
  readOsDiaryRecords,
  toCalendarEntry,
  updateOsDiarySchedule,
  type DiaryRecordInput,
  type OsDiaryRecord,
} from '../utils/osDiaryStorage';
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
  DEFAULT_CONVENIENCE_TABLET,
  DIARY_CATEGORY_META,
  type DiaryEntry,
  deleteDiaryEntry,
  formatDateKey,
  getEntriesForDate,
  getMonthScheduleSummary,
  getTodayDateKey,
  hydrateConvenienceStorage,
  normalizeDateKey,
  readConvenienceShortcutsSync,
  readDiaryEntriesSync,
  saveConvenienceShortcuts,
  upsertDiaryEntry,
} from '../utils/diaryStorage';
import {
  buildCalendarCellDisplay,
  computeCalendarCellMaxSlots,
  groupMonthEntriesByDate,
} from '../utils/calendarCellDisplay';
import {
  getAccessToken,
  googleSignIn,
  subscribeGoogleDriveAuth,
  type GoogleDriveAuthStateSnapshot,
} from '../utils/googleDriveAuth';
import {
  AndroidDevicePermissionError,
  CONVENIENCE_DROP_HANDLE_KEY,
  type ConvenienceBrowserItem,
  type ConvenienceDropTarget,
  ConvenienceDriveError,
  type ConvenienceLocation,
  type ConvenienceRegisteredFile,
  DEFAULT_VAULT_LOCATION_ID,
  addFilesToVault,
  applyMovedFileRegistrationUpdate,
  base64ToFile,
  blobToBase64,
  canUseNativeDirectoryPicker,
  canUseNativeOpenFilePicker,
  checkAndroidDeviceEntryExists,
  checkDeviceDirectoryEntryExists,
  checkHandlePermission,
  createAndroidDeviceSubfolder,
  createDeviceSubfolder,
  createDriveFolder,
  createVaultSubfolder,
  deleteAndroidDeviceEntry,
  deleteConvenienceBlob,
  deleteConvenienceHandle,
  deleteDeviceEntry,
  deleteVaultEntry,
  downloadDriveFileAsFile,
  formatFileTypeAndDate,
  hydrateConvenienceFileStorage,
  hydrateDropTarget,
  importFallbackDeviceFolderFiles,
  isAndroidDeviceFolderRuntime,
  isElectronDesktopFilesRuntime,
  isUsableDirectoryHandle,
  isUsableFileHandle,
  listAndroidDeviceDirectoryItems,
  listDesktopDeviceDirectoryItems,
  listDeviceDirectoryItems,
  listDriveFolderItems,
  listVaultItems,
  openConvenienceBrowserItem,
  pickAndroidDeviceFolder,
  readActiveLocationIdSync,
  readAndroidDeviceFileAsBlob,
  readConvenienceBlob,
  readConvenienceFilesSync,
  readConvenienceHandle,
  readConvenienceLocationsSync,
  readDeviceFileAsFile,
  readDropTargetSync,
  releaseAndroidDeviceFolderPermission,
  renameAndroidDeviceEntry,
  renameDeviceEntry,
  renameDriveItem,
  renameVaultEntry,
  resolveDeviceDirectory,
  saveActiveLocationId,
  saveConvenienceFiles,
  saveConvenienceHandle,
  saveConvenienceLocations,
  saveDropTarget,
  supportsDirectoryPicker,
  trashDriveItem,
  uploadFilesToDriveFolder,
  writeFilesToAndroidDeviceDirectory,
  writeFilesToDeviceDirectory,
} from '../utils/convenienceFiles';
import type {FolderType} from '../utils/idbStorage';

const CONVENIENCE_STYLES_V4 = `.convenience-window.conv-reference{position:fixed;display:flex;flex-direction:column;overflow:visible;color:#f8e9ff;z-index:100;container:conv-window / size;min-width:min(300px,calc(100vw - 12px));min-height:min(280px,calc(100dvh - 64px - env(safe-area-inset-bottom, 0px)));border:1px solid #cb7efa;border-radius:9px;background:#12082b;box-shadow:0 0 22px #9c4bf655;isolation:isolate;font-family:'Noto Sans KR',system-ui,sans-serif;}
.conv-ambient-bg{position:absolute;inset:0;border-radius:8px;overflow:hidden;pointer-events:none;z-index:0;background:radial-gradient(ellipse at 86% 18%,rgba(255,112,216,0.38),transparent 46%),radial-gradient(ellipse at 18% 24%,rgba(46,224,255,0.24),transparent 48%),radial-gradient(ellipse at 54% 66%,rgba(164,74,255,0.34),transparent 56%),linear-gradient(180deg,#160c38 0%,#25124f 38%,#34165e 70%,#170b30 100%);}
.conv-cityscape{position:absolute;left:0;right:0;top:48px;bottom:0;width:100%;height:calc(100% - 48px);opacity:.96;}
.conv-sakura-glow{position:absolute;top:42px;right:-24px;width:320px;height:240px;border-radius:50%;background:radial-gradient(circle,rgba(255,134,224,0.36),rgba(196,82,238,0.16) 55%,transparent 76%);filter:blur(22px);}
.conv-sakura-glow-left{position:absolute;bottom:32px;left:-36px;width:280px;height:210px;border-radius:50%;background:radial-gradient(circle,rgba(56,226,255,0.22),rgba(168,78,242,0.12) 55%,transparent 76%);filter:blur(22px);}
.conv-fg-petals{position:absolute;inset:0;border-radius:8px;overflow:hidden;pointer-events:none;z-index:3;}
.conv-petal{position:absolute;top:-20px;border-radius:84% 14% 80% 18% / 78% 18% 84% 14%;background:linear-gradient(135deg,#ffe9f8 0%,#ff8ae2 52%,#e445f5 100%);box-shadow:0 0 10px rgba(255,116,220,0.78),0 0 4px rgba(255,214,244,0.65);will-change:transform,opacity;animation:convPetalDrift var(--petal-d,16s) linear var(--petal-delay,0s) infinite;}
.conv-petal.conv-petal-fg{background:linear-gradient(135deg,#fff0fa 0%,#ff9ce6 56%,#ea5af7 100%);box-shadow:0 0 12px rgba(255,126,224,0.72);}
@keyframes convPetalDrift{0%{transform:translate3d(0,-24px,0) rotate(0deg);opacity:0;}10%{opacity:var(--petal-o,0.78);}50%{transform:translate3d(var(--petal-x,36px),340px,0) rotate(calc(var(--petal-r,160deg) * 0.5));opacity:var(--petal-o,0.78);}88%{opacity:var(--petal-o,0.62);}100%{transform:translate3d(calc(var(--petal-x,36px) * 1.45),780px,0) rotate(var(--petal-r,160deg));opacity:0;}}
@keyframes convSpin{from{transform:rotate(0deg);}to{transform:rotate(360deg);}}
.cyber-animations-off .conv-petal{animation:none !important;top:auto;opacity:.45;}
.conv-reference button{cursor:pointer;}.conv-reference button:disabled{cursor:default;opacity:.42;}.conv-reference button:focus-visible,.conv-reference input:focus-visible,.conv-reference select:focus-visible{outline:2px solid #7be7ff;outline-offset:2px;}
.conv-reference svg{flex-shrink:0;}.conv-sr-only{position:absolute;width:1px;height:1px;overflow:hidden;clip-path:inset(50%);}
.conv-art-header{position:relative;z-index:1;height:clamp(48px,6.6cqw,138px);flex-shrink:0;overflow:hidden;border-radius:8px 8px 0 0;cursor:grab;touch-action:none;user-select:none;border-bottom:1px solid #7a49a8;background:#0d091b;}
.conv-art-header>img{position:absolute;left:0;top:-5.53cqw;max-width:none;width:100%;pointer-events:none;user-select:none;}
.conv-art-header nav{position:absolute;right:0;top:0;z-index:48;height:auto;min-height:0;width:auto;min-width:0;display:flex;align-items:center;justify-content:flex-end;gap:5px;background:transparent;border:0;border-radius:0;padding:8px 10px 4px;}
.conv-art-header nav .cyber-window-controls-group .cyber-window-control{background:rgba(16,8,28,0.52);backdrop-filter:blur(6px);-webkit-backdrop-filter:blur(6px);border:1px solid rgba(232,145,248,0.58);color:#f7d5ee;box-shadow:0 2px 8px rgba(8,3,18,0.45),0 0 7px rgba(217,70,239,0.22),inset 0 0 5px rgba(235,161,236,0.14);}
.conv-art-header nav .cyber-window-controls-group .cyber-window-control:hover{background:rgba(61,29,79,0.72);border-color:#f598ff;color:#ffffff;box-shadow:0 0 10px rgba(235,161,236,0.45),inset 0 0 7px rgba(244,114,182,0.25);}
.conv-art-header nav .cyber-window-controls-group .cyber-window-control.cyber-window-close{border-color:rgba(232,145,248,0.58);color:#f7d5ee;}
.conv-art-header nav .cyber-window-controls-group .cyber-window-control.cyber-window-close:hover{background:rgba(154,40,88,0.82);border-color:#ff8fb5;color:#ffffff;box-shadow:0 0 10px rgba(255,143,181,0.5),inset 0 0 7px rgba(255,143,181,0.25);}
.conv-reference-body{position:relative;z-index:1;flex:1;min-height:0;overflow:auto;display:grid;grid-template-columns:minmax(0,0.90fr) minmax(0,1.32fr) minmax(0,1.08fr);grid-template-rows:minmax(130px,.30fr) minmax(210px,.70fr);grid-template-areas:'tablet files calendar' 'drop files calendar';gap:clamp(8px,1.1cqw,13px);padding:clamp(8px,1.3cqw,13px) clamp(10px,1.5cqw,17px) 8px;background:transparent;}
.conv-reference .conv-panel{position:relative;min-width:0;min-height:0;padding:clamp(8px,1.1cqw,12px);border:1px solid rgba(176,105,235,0.86);border-radius:4px 15px 4px 15px;background:linear-gradient(125deg,rgba(22,13,44,0.56),rgba(13,10,30,0.54) 70%);backdrop-filter:blur(8px);-webkit-backdrop-filter:blur(8px);box-shadow:inset 0 0 0 1px rgba(190,136,236,0.22),0 4px 18px rgba(8,4,20,0.34),0 0 10px rgba(142,68,214,0.2);}
.conv-reference .conv-panel:before,.conv-reference .conv-panel:after{content:'';position:absolute;width:34px;height:3px;border-radius:6px;pointer-events:none;}.conv-reference .conv-panel:before{top:0;left:11px;background:linear-gradient(90deg,#e880f1,#923aff);box-shadow:0 0 10px #b651f5;}.conv-reference .conv-panel:after{right:12px;bottom:0;background:#0de1f0;box-shadow:0 0 10px #24cfff;}
.conv-reference .conv-panel h2{margin:0;display:flex;align-items:center;gap:7px;color:#fbf2ff;font-size:clamp(12px,1.15cqw,17px);font-weight:750;line-height:1.3;text-shadow:0 1px 4px rgba(8,3,20,0.88);}.conv-reference .conv-panel h2 svg{width:17px;height:17px;color:#dab8f8;filter:drop-shadow(0 0 4px rgba(182,110,245,0.5));}
.conv-shortcut{position:relative;border:1px solid rgba(35,202,230,0.84);border-radius:4px 13px 4px 13px;box-shadow:inset 0 0 15px rgba(35,179,210,0.16),0 0 13px rgba(22,189,213,0.16);background:linear-gradient(130deg,rgba(12,38,60,0.52),rgba(14,20,44,0.55) 70%);min-height:66px;overflow:hidden;}
.conv-shortcut-open{display:flex;flex-direction:column;align-items:center;justify-content:center;gap:4px;color:#f7f2ff;width:100%;height:100%;min-height:66px;padding:8px 6px 7px;border:0;background:transparent;text-shadow:0 1px 5px rgba(5,3,18,0.92);}.conv-shortcut-open:hover{background:#48dff924;}.conv-shortcut-open>svg{width:clamp(22px,2.2cqw,34px);height:clamp(22px,2.2cqw,34px);color:#6ef0ff;filter:drop-shadow(0 0 10px rgba(5,214,255,0.75));}.conv-shortcut-open strong{font-size:clamp(11px,1.02cqw,14.5px);max-width:94%;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;}
.conv-shortcut-sub{font:500 9.5px 'JetBrains Mono',monospace;color:#dfb9ff;opacity:.88;max-width:92%;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;line-height:1.2;}
.conv-edit{position:absolute;top:4px;right:4px;width:24px;height:24px;display:grid;place-items:center;border:1px solid #27839b88;border-radius:5px;color:#d6daef;background:rgba(10,24,40,0.68);}.conv-edit svg{width:12px;height:12px;}.conv-edit:hover{color:white;background:#337a8f;}
.conv-reference .conv-drop{grid-area:drop;overflow:auto;display:flex;flex-direction:column;gap:8px;border-color:rgba(36,207,242,0.88);box-shadow:inset 0 0 0 1px rgba(48,218,248,0.22),0 4px 18px rgba(8,4,20,0.34),0 0 12px rgba(24,195,232,0.22);}
.conv-reference .conv-drop:before{background:linear-gradient(90deg,#25e2ff,#4a8dff);box-shadow:0 0 10px #25e2ff;}
.conv-drop-zone{position:relative;flex:1;min-height:118px;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:6px;padding:12px 10px;border:1.5px dashed rgba(56,214,244,0.52);border-radius:6px 12px 6px 12px;background:radial-gradient(ellipse at 50% 42%,rgba(15,62,92,0.44),rgba(10,18,40,0.52) 72%);color:#f3f9ff;text-align:center;transition:border-color .16s,background .16s,box-shadow .16s;cursor:pointer;}
.conv-drop-zone:hover,.conv-drop-zone.is-dragover{border-color:#69f0ff;background:radial-gradient(ellipse at 50% 42%,rgba(22,96,134,0.58),rgba(14,24,52,0.62) 72%);box-shadow:inset 0 0 22px rgba(56,226,255,0.24),0 0 14px rgba(56,226,255,0.24);}
.conv-drop-icon{width:clamp(30px,2.9cqw,44px);height:clamp(30px,2.9cqw,44px);color:#4ee6ff;filter:drop-shadow(0 0 12px rgba(45,224,255,0.75));}
.conv-drop-zone h3{margin:2px 0 0;font-size:clamp(13.5px,1.35cqw,19px);font-weight:800;color:#ffffff;text-shadow:0 1px 6px rgba(5,12,28,0.92);}
.conv-drop-zone p{margin:0;max-width:210px;font-size:clamp(10px,0.92cqw,12px);line-height:1.4;color:#cde4f8;}
.conv-drop-target-bar{display:flex;flex-direction:column;gap:5px;padding:7px 8px;border:1px solid rgba(56,214,244,0.42);border-radius:6px 10px 6px 10px;background:rgba(8,20,44,0.76);flex-shrink:0;}
.conv-drop-target-bar.is-unset{border-color:rgba(255,142,208,0.56);background:rgba(36,12,48,0.72);}
.conv-drop-target-head{display:flex;align-items:center;justify-content:space-between;gap:6px;}
.conv-drop-target-head span{font-size:10px;font-weight:700;color:#8be9ff;letter-spacing:0.01em;}
.conv-drop-target-btns{display:inline-flex;align-items:center;gap:4px;}
.conv-drop-pick-btn{display:inline-flex;align-items:center;gap:4px;height:23px;padding:0 7px;border:1px solid rgba(72,222,255,0.68);border-radius:5px;background:rgba(12,50,74,0.82);color:#e2faff;font-size:10px;font-weight:700;transition:background .15s,border-color .15s;}
.conv-drop-pick-btn svg{width:11.5px;height:11.5px;color:#6ef0ff;}
.conv-drop-pick-btn:hover{background:rgba(20,80,112,0.92);border-color:#8ef4ff;color:#ffffff;}
.conv-drop-clear-btn{width:23px;height:23px;display:grid;place-items:center;border:1px solid rgba(228,136,248,0.48);border-radius:5px;background:rgba(34,14,56,0.76);color:#e7c8ff;}
.conv-drop-clear-btn svg{width:11.5px;height:11.5px;}
.conv-drop-clear-btn:hover{background:rgba(136,28,70,0.84);border-color:#ff8fb5;color:#fff;}
.conv-drop-target-name{width:100%;min-width:0;height:27px;display:flex;align-items:center;padding:0 8px;border:1px solid rgba(72,202,235,0.62);border-radius:5px;background:rgba(9,15,34,0.94);color:#e4f9ff;font-size:11px;font-weight:600;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;}
.conv-drop-target-bar.is-unset .conv-drop-target-name{color:#bfa6de;border-color:rgba(255,142,208,0.42);}
.conv-reference .conv-files{display:flex;flex-direction:column;gap:4px;min-height:0;overflow:auto;}
.conv-files-head{display:flex;align-items:center;justify-content:space-between;gap:6px;flex-shrink:0;}
.conv-icon-btn{width:26px;height:26px;display:grid;place-items:center;border:1px solid rgba(176,115,235,0.58);border-radius:6px;background:rgba(24,13,46,0.72);color:#e9d3ff;transition:background .15s,border-color .15s;}
.conv-icon-btn:hover{background:rgba(66,28,108,0.82);border-color:#e2a2ff;color:#ffffff;}
.conv-icon-btn svg{width:13px;height:13px;}
.conv-icon-btn.is-spinning svg{animation:convSpin 1s linear infinite;}
.conv-file-actions{display:flex;flex-wrap:wrap;align-items:center;gap:4px;flex-shrink:0;}
.conv-action-btn{display:inline-flex;align-items:center;gap:4px;padding:3px 7px;border:1px solid rgba(174,114,232,0.58);border-radius:5px;background:rgba(28,14,52,0.76);color:#f2e4ff;font-size:10.5px;font-weight:600;line-height:1.2;transition:background .15s,border-color .15s,box-shadow .15s;}
.conv-action-btn svg{width:12px;height:12px;color:#d9a6ff;}
.conv-action-btn:hover{background:rgba(72,30,118,0.84);border-color:#e89eff;color:#ffffff;box-shadow:0 0 9px rgba(212,118,255,0.28);}
.conv-action-btn.is-connected{border-color:rgba(64,226,255,0.78);background:rgba(12,48,68,0.76);color:#dffaff;}
.conv-action-btn.is-connected svg{color:#62eeff;}
.conv-file-hint{margin:0;font-size:9.5px;line-height:1.3;color:#bfa6de;flex-shrink:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;}
.conv-dropdown-row{display:flex;align-items:center;gap:4px;flex-shrink:0;}
.conv-location-name-bar{flex:1;min-width:0;height:28px;display:flex;align-items:center;padding:0 9px;border:1px solid rgba(164,108,228,0.68);border-radius:5px;background:rgba(14,8,30,0.88);color:#f7edff;font-size:11px;font-weight:600;overflow:hidden;}
.conv-location-name-bar span{min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;}
.conv-file-subbar{display:flex;align-items:center;gap:4px;flex-wrap:wrap;flex-shrink:0;}
.conv-sub-btn{display:inline-flex;align-items:center;justify-content:center;gap:3px;height:23px;padding:0 6px;border:1px solid rgba(154,104,218,0.48);border-radius:4px;background:rgba(22,12,42,0.76);color:#e7d4fb;font-size:10px;font-weight:600;}
.conv-sub-btn svg{width:11px;height:11px;}
.conv-sub-btn:hover:not(:disabled){background:rgba(64,28,104,0.82);border-color:#de98ff;color:#fff;}
.conv-sub-btn.is-accent{border-color:rgba(62,226,255,0.78);background:rgba(12,52,74,0.82);color:#9bf3ff;}
.conv-path-crumb{font-size:9.5px;color:#8be9ff;font-family:'JetBrains Mono',monospace;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;flex-shrink:0;}
.conv-file-table{flex:1;min-height:165px;display:flex;flex-direction:column;border-top:1px solid rgba(164,108,228,0.34);overflow:hidden;}
.conv-file-table-head{display:grid;grid-template-columns:minmax(0,1.45fr) minmax(76px,0.85fr) auto;gap:5px;padding:4px 3px;border-bottom:1px solid rgba(164,108,228,0.28);font-size:10px;font-weight:700;color:#cbb5e8;flex-shrink:0;}
.conv-file-table-body{flex:1;min-height:0;overflow-y:auto;display:flex;flex-direction:column;gap:1px;padding:2px 0;}
.conv-file-row{display:grid;grid-template-columns:minmax(0,1.45fr) minmax(76px,0.85fr) auto;gap:5px;align-items:center;padding:3px 3px;border-radius:4px;border:1px solid transparent;transition:background .14s,border-color .14s;}
.conv-file-row:hover{background:rgba(146,84,232,0.16);border-color:rgba(186,124,248,0.32);}
.conv-file-row.is-highlighted{background:rgba(46,216,255,0.16);border-color:rgba(76,228,255,0.58);}
.conv-file-name-btn{display:flex;align-items:flex-start;gap:6px;min-width:0;border:0;background:transparent;color:#f7f0ff;text-align:left;padding:0;font-size:11.5px;cursor:pointer;}
.conv-file-name-btn svg{width:14px;height:14px;color:#73eaff;flex-shrink:0;margin-top:2px;}
.conv-file-name-btn.is-folder svg{color:#f2a8ff;}
.conv-file-name-btn span{min-width:0;word-break:break-all;white-space:normal;line-height:1.35;}
.conv-file-meta{font-size:10px;color:#b8a0d6;font-family:'JetBrains Mono',monospace;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;}
.conv-file-row-actions{display:inline-flex;align-items:center;gap:3px;}
.conv-row-btn{width:22px;height:22px;display:grid;place-items:center;border:1px solid rgba(154,104,218,0.42);border-radius:4px;background:rgba(20,10,38,0.72);color:#e4d0fa;}
.conv-row-btn svg{width:11.5px;height:11.5px;}
.conv-row-btn:hover{background:rgba(70,30,112,0.88);border-color:#e69eff;color:#fff;}
.conv-row-btn.is-danger:hover{background:rgba(140,28,68,0.88);border-color:#ff8cb8;color:#fff;}
.conv-file-empty{flex:1;min-height:110px;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:5px;padding:12px 8px;text-align:center;color:#c9b4e6;}
.conv-file-empty svg{width:24px;height:24px;color:#9d82c6;opacity:.85;margin-bottom:2px;}
.conv-file-empty strong{font-size:11.5px;font-weight:700;color:#ebdcff;}
.conv-file-empty small{font-size:10px;line-height:1.4;color:#aa93cb;}
.conv-reference .conv-calendar{grid-area:calendar;display:flex;flex-direction:column;gap:10px;min-width:0;min-height:0;overflow:auto;background:#1a1030;}
.conv-reference .conv-calendar:before,.conv-reference .conv-calendar:after{display:none;}
.conv-diary-center{grid-area:files;display:grid;grid-template-rows:minmax(0,7fr) minmax(0,3fr);min-width:0;min-height:0;gap:10px;}
.conv-diary-group{display:grid;gap:6px;min-width:0;font-size:12px;}
.conv-reference .conv-diary-records{display:grid;grid-template-rows:auto minmax(0,1fr);gap:4px;padding:6px 8px;}
.conv-diary-form{display:grid;grid-template-columns:minmax(0,1fr) auto;align-items:end;gap:4px 6px;font-size:11px;}
.conv-diary-form label{display:grid;grid-template-columns:auto minmax(0,1fr);align-items:center;gap:4px;min-width:0;}
.conv-diary-form:has(input[type="file"]) label:first-child,.conv-diary-form label:has(input[type="date"]),.conv-diary-form [role="status"]{grid-column:1 / -1;}
.conv-diary-tabs{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:4px;}
.conv-diary-tabs button{min-width:0;min-height:26px;padding:4px 2px;border:1px solid #8053a3;border-radius:5px;background:#201536;color:#e9d6ff;font-size:11px;}
.conv-diary-tabs [aria-selected="true"]{border-color:#d3a1fa;background:#503068;color:white;}
.conv-diary-tab-panel{min-height:0;overflow:auto;padding:2px;scrollbar-gutter:stable;}
.conv-diary-tab-panel .conv-diary-group{margin-top:10px;}
.conv-diary-form input,.conv-diary-form textarea{min-width:0;width:100%;padding:3px 5px;border:1px solid #8053a3;border-radius:5px;background:#130b25;color:#f8e9ff;}
.conv-diary-form textarea{resize:vertical;}
.conv-diary-form button{justify-self:start;min-height:26px;}
.conv-diary-group h3{font-weight:700;color:#ede0fc;}
.conv-diary-group ul{display:grid;gap:6px;}
.conv-diary-group li{padding:8px;border:1px solid #8053a366;border-radius:5px;background:#130b25;overflow-wrap:anywhere;}
.conv-diary-group time{color:#d0b9e7;font-size:11px;}
.conv-diary-group p{white-space:pre-wrap;}
.conv-diary-group img{max-height:180px;max-width:100%;object-fit:contain;margin-top:5px;}
.conv-reference .conv-month{display:flex;align-items:center;justify-content:space-between;gap:6px;margin:0;flex-shrink:0;}.conv-month-nav{display:inline-flex;align-items:center;gap:2px;min-width:0;width:100%;justify-content:space-between;}.conv-reference .conv-month h2{margin:0;font-size:clamp(13px,3.6cqw,19px);white-space:nowrap;}.conv-reference .conv-month-nav button{border:0;background:transparent;color:#efd2ff;padding:4px;display:inline-flex;align-items:center;justify-content:center;border-radius:5px;}.conv-reference .conv-month-nav button:hover{background:rgba(199,126,250,0.18);}.conv-month-nav svg{width:16px;height:16px;}
.conv-reference .conv-days{display:grid;grid-template-columns:repeat(7,minmax(0,1fr));grid-template-rows:auto;grid-auto-rows:minmax(52px,1fr);flex:1;gap:2px;text-align:center;}
.conv-reference .conv-days>b{padding:4px 0;font-size:11px;color:#e9d6ff;}
.conv-reference .conv-days>button{min-width:0;max-width:100%;min-height:52px;padding:3px 4px;display:flex;flex-direction:column;align-items:stretch;justify-content:flex-start;gap:2px;text-align:left;overflow:hidden;font-size:11px;line-height:1.2;color:#f7f0ff;border:1px solid #8053a355;border-radius:4px;background:#201536;}
.conv-reference .conv-days>b[data-weekday='0'],.conv-reference .conv-days>button[data-weekday='0'] .conv-day-num{color:#ff84c8;}.conv-reference .conv-days>b[data-weekday='6'],.conv-reference .conv-days>button[data-weekday='6'] .conv-day-num{color:#4ae0ff;}
.conv-reference .conv-days [aria-current='date']{font-weight:800;background:#503068;color:white;}
.conv-reference .conv-days [aria-current='date'] .conv-day-num{color:white;font-weight:800;}
.conv-reference .conv-days [aria-pressed='true']{border-color:#7deaff;box-shadow:inset 0 0 0 1px rgba(125,234,255,0.35);}
.conv-reference .conv-days button:not(:disabled):hover{border-color:#c06dec;background:rgba(164,86,238,0.16);}
.conv-day-num{align-self:flex-start;text-align:left;font-size:11px;font-weight:700;line-height:1.15;flex-shrink:0;}
.conv-day-list{display:flex;flex-direction:column;gap:2px;min-width:0;width:100%;overflow:hidden;}
.conv-day-item{display:block;width:100%;min-width:0;max-width:100%;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-size:9.5px;font-weight:500;line-height:1.25;padding:1px 3px;border-radius:3px;background:rgba(130,72,216,0.28);border-left:2px solid var(--entry-dot,#7deaff);color:#f5ebff;}
.conv-day-item.is-done{text-decoration:line-through;opacity:.62;}
.conv-day-more{display:block;width:100%;min-width:0;max-width:100%;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-size:9px;font-weight:700;line-height:1.15;padding:0 2px;color:#9aeafa;}
.conv-calendar-preview{display:flex;flex-direction:column;gap:5px;padding:7px 9px;border:1px solid rgba(192,110,245,0.52);border-radius:4px 10px 4px 10px;background:rgba(14,8,34,0.72);flex:0 0 clamp(66px,22cqh,170px);overflow:hidden;}
.conv-preview-head{display:flex;align-items:center;justify-content:space-between;gap:6px;font-size:10.5px;color:#e7cfff;flex-shrink:0;padding-bottom:3px;border-bottom:1px solid rgba(182,118,242,0.24);}.conv-preview-head strong{color:#7deaff;font-weight:700;white-space:nowrap;}
.conv-preview-list{display:grid;grid-template-columns:minmax(0,1fr);gap:4px;flex:1;min-height:0;overflow-y:auto;align-content:start;padding-right:2px;}
.conv-preview-item{display:flex;align-items:center;gap:6px;font-size:clamp(10px,2.1cqw,11.5px);line-height:1.35;color:#f5ebff;padding:3px 5px;border-radius:4px;background:rgba(130,72,216,0.12);width:100%;min-width:0;}
.conv-preview-dot{width:6px;height:6px;border-radius:50%;flex-shrink:0;}.conv-preview-time{color:#8be9ff;font-family:'JetBrains Mono',monospace;font-size:9.5px;flex-shrink:0;}.conv-preview-title{min-width:0;flex:1;overflow-wrap:anywhere;}.conv-preview-title.is-done{text-decoration:line-through;opacity:.62;}.conv-preview-actions{display:inline-flex;align-items:center;gap:3px;flex-shrink:0;}
.conv-preview-empty{font-size:10px;color:#bba3dc;margin:4px 0 0;line-height:1.4;}
.conv-reference .conv-tablet{grid-area:tablet;overflow:auto;display:flex;flex-direction:column;gap:clamp(5px,0.8cqh,9px);}.conv-reference .conv-tablet-grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:clamp(6px,0.85cqw,10px);flex:1;height:auto;min-height:70px;}.conv-tablet .conv-shortcut{border-color:rgba(212,102,232,0.85);background:linear-gradient(130deg,rgba(62,18,74,0.52),rgba(32,14,48,0.55));box-shadow:inset 0 0 20px rgba(221,104,239,0.12),0 0 10px rgba(202,76,204,0.2);}.conv-tablet .conv-shortcut-open>svg{color:#f5b4ff;filter:drop-shadow(0 0 9px rgba(239,86,247,0.65));}.conv-tablet .conv-edit{border-color:#9a50b988;background:rgba(40,17,50,0.72);}
.conv-launch-toast{position:absolute;left:18px;right:18px;bottom:38px;z-index:95;display:flex;align-items:center;justify-content:space-between;gap:10px;padding:10px 13px;border-radius:8px;border:1px solid #48e5ff;background:rgba(14,9,34,0.94);backdrop-filter:blur(10px);-webkit-backdrop-filter:blur(10px);color:#f3f9ff;font-size:11.5px;line-height:1.45;box-shadow:0 6px 22px rgba(4,2,14,0.68),0 0 14px rgba(72,229,255,0.28);}
.conv-launch-toast.is-warn{border-color:#ff84c8;box-shadow:0 6px 22px rgba(4,2,14,0.68),0 0 14px rgba(255,132,200,0.28);}
.conv-launch-toast button{display:grid;place-items:center;width:24px;height:24px;border:1px solid rgba(214,180,252,0.38);border-radius:5px;background:rgba(38,18,62,0.7);color:#f4e6ff;flex-shrink:0;}
.conv-launch-toast button svg{width:13px;height:13px;}
.conv-notice{position:relative;z-index:1;min-height:28px;flex-shrink:0;max-height:52px;overflow:hidden;display:flex;align-items:center;padding:6px 18px 11px;border-top:0;border-radius:0 0 8px 8px;background:rgba(12,6,26,0.42);backdrop-filter:blur(6px);-webkit-backdrop-filter:blur(6px);color:#cabae6;font-size:10px;line-height:1.45;white-space:nowrap;text-overflow:ellipsis;text-shadow:0 1px 3px rgba(6,3,18,0.9);}
.conv-dialog-backdrop{position:absolute;inset:0;border-radius:8px;background:#03010acb;z-index:100;display:flex;align-items:center;justify-content:center;padding:15px;}.conv-dialog{display:flex;flex-direction:column;gap:12px;background:#160d24;color:#efdff9;border:1px solid #c779ea;border-radius:10px;box-shadow:0 0 25px #c055e344;padding:20px;width:460px;max-width:100%;max-height:100%;overflow:auto;font-size:12px;}.conv-dialog h2{font-size:16px;margin:0;display:flex;align-items:center;gap:7px;}.conv-dialog label{display:flex;flex-direction:column;gap:5px;}.conv-dialog label.conv-check-inline{flex-direction:row;align-items:center;gap:8px;font-size:11.5px;color:#e5d2fb;cursor:pointer;}.conv-dialog input:not([type='radio']):not([type='checkbox']),.conv-dialog select{border:1px solid #8a58ac;background:#0c0817;color:#f8e6ff;padding:8px 10px;border-radius:5px;min-width:0;}.conv-dialog input.conv-mono-input{font-family:'JetBrains Mono',monospace;font-size:11.5px;}.conv-dialog p{color:#bba3d2;line-height:1.55;margin:0;font-size:11px;}.conv-dialog .conv-pkg-hint{color:#7be7ff;font-size:11px;line-height:1.45;margin:-4px 0 0;}.conv-mode-tabs{display:grid;grid-template-columns:1fr 1fr;gap:6px;padding:3px;border-radius:7px;background:#0d0719;border:1px solid #59337a;}.conv-mode-tab{padding:6px 10px;border:1px solid transparent;border-radius:5px;background:transparent;color:#cbb4e4;font-size:11.5px;font-weight:600;}.conv-mode-tab.is-active{background:linear-gradient(125deg,#5a258c,#3a1866);border-color:#d888f8;color:#ffffff;box-shadow:0 0 10px rgba(216,136,248,0.28);}
.conv-preset-block{display:flex;flex-direction:column;gap:7px;}.conv-preset-block>span{font-size:11px;color:#d6b8f2;font-weight:600;}.conv-preset-grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:6px;max-height:198px;overflow:auto;padding-right:2px;}.conv-preset-btn{display:flex;align-items:center;gap:8px;padding:7px 9px;border:1px solid #6e3e96;border-radius:6px;background:#211136;color:#f4e6ff;text-align:left;transition:background .15s,border-color .15s,box-shadow .15s;min-width:0;}.conv-preset-btn svg{width:15px;height:15px;color:#e7a8ff;flex-shrink:0;}.conv-preset-btn span{display:flex;flex-direction:column;min-width:0;gap:1px;}.conv-preset-btn strong{font-size:11.5px;font-weight:700;color:#fbf2ff;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;}.conv-preset-btn small{font:500 9.5px 'JetBrains Mono',monospace;color:#bda2dc;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;}.conv-preset-btn.is-featured{border-color:#eb7af5;background:linear-gradient(125deg,#33134f,#221138);}.conv-preset-btn.is-featured svg{color:#79eeff;}.conv-preset-btn:hover{background:#381c59;border-color:#df94ff;}.conv-preset-btn.is-active{background:linear-gradient(125deg,#5e2791,#3c1b6e);border-color:#7be7ff;color:#ffffff;box-shadow:0 0 10px rgba(123,231,255,0.35);}.conv-preset-btn.is-active small{color:#9cefff;}.conv-dialog .conv-form-error{color:#ff9bb7;line-height:1.45;}.conv-dialog-actions{display:flex;justify-content:flex-end;gap:8px;}.conv-dialog-actions button{padding:8px 17px;background:#321447;color:#f9e5ff;border:1px solid #9e58c5;border-radius:5px;}.conv-dialog-actions button[type='submit']{background:#773393;}.conv-dialog-actions button.is-danger{background:#8b224a;border-color:#ff7eaa;}
@container conv-window (max-height:520px){.conv-art-header{height:46px;}.conv-reference-body{grid-template-rows:minmax(112px,.30fr) minmax(180px,.70fr);gap:7px;padding:7px 11px 6px;}.conv-reference .conv-panel{padding:7px 9px;}.conv-shortcut,.conv-shortcut-open{min-height:52px;padding:5px 4px;gap:3px;}.conv-notice{min-height:24px;padding:4px 12px 6px;}}
@container conv-window (max-width:860px){.conv-reference-body{grid-template-columns:minmax(0,0.92fr) minmax(0,1.28fr);grid-template-rows:minmax(124px,.30fr) minmax(220px,.70fr) 310px;grid-template-areas:'tablet files' 'drop files' 'calendar calendar';gap:10px;padding:10px 12px 8px;}.conv-reference .conv-panel h2{font-size:12.5px;}.conv-shortcut-open strong{font-size:12px;}.conv-shortcut-open>svg{width:clamp(22px,3.6cqw,32px);height:clamp(22px,3.6cqw,32px);}}
@container conv-window (max-width:580px){.conv-reference-body{grid-template-columns:minmax(0,1fr);grid-template-rows:auto 280px 230px 310px;grid-template-areas:'tablet' 'files' 'drop' 'calendar';}.conv-shortcut-open{min-height:60px;gap:4px;padding:6px;}.conv-shortcut{min-height:60px;}.conv-art-header>img{height:130px;object-fit:cover;object-position:left center;top:-15px;width:630px;}.conv-art-header nav{height:auto;padding:6px 8px;}.conv-notice{font-size:10px;}.conv-preset-grid{grid-template-columns:1fr;}}
`;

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
const DEFAULT_TABLET = DEFAULT_CONVENIENCE_TABLET;
const APP_TARGETS = APP_SHORTCUT_TARGETS;

interface PathSegmentEntry {
  id: string;
  name: string;
}

interface PendingRealFolderMove {
  item: ConvenienceBrowserItem;
  sourceLocation: ResolvedConvenienceLocation | null;
  sourcePathSegments: string[];
  destKind: 'desktop' | 'android' | 'fsa';
  destDirPath?: string;
  destTreeUri?: string;
  destDirHandle?: FileSystemDirectoryHandle;
  destDirName: string;
}

type ConvenienceDialog =
  | null
  | {kind:'shortcut';index:number}
  | {kind:'new-folder'}
  | {kind:'rename-item';item:ConvenienceBrowserItem}
  | {kind:'confirm-move-overwrite';pending:PendingRealFolderMove}
  | {kind:'delete-item';item:ConvenienceBrowserItem}
  | {kind:'remove-location';location:ConvenienceLocation}
  | {kind:'edit-schedule';entry:DiaryEntry}
  | {kind:'delete-schedule';entry:DiaryEntry};

export interface ConvenienceOsFolder {
  id: string;
  name: string;
  category: string;
  type: FolderType;
}

type ResolvedConvenienceLocation = ConvenienceLocation & {
  isOsFolder?: boolean;
  osCategory?: string;
  osFolderType?: FolderType;
};

function renderPresetIcon(iconKey: TabletPresetIconKey) {
  switch (iconKey) {
    case 'diary': return <BookOpen />;
    case 'gamepad': return <Gamepad2 />;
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

function renderBrowserItemIcon(item: ConvenienceBrowserItem) {
  if (item.kind === 'folder') return <Folder />;
  if (item.mimeType.startsWith('image/')) return <Image />;
  if (
    item.mimeType.startsWith('text/') ||
    item.mimeType === 'application/pdf' ||
    /\.(txt|md|json|pdf|docx?|hwp)$/i.test(item.name)
  ) {
    return <FileText />;
  }
  return <FileIcon />;
}

export function ConvenienceWindow({
  onOpenShortcut,
  folders=[],
  onOpenFolder,
}:{
  onOpenShortcut:(id:string)=>void;
  folders?:ConvenienceOsFolder[];
  onOpenFolder?:(folderId:string)=>void;
}) {
  const ref=useRef<HTMLElement|null>(null);
  const {windows,bringToFront,getZIndex}=useWindowManager();
  const state=windows.convenience||createDefaultFolderWindowState('convenience','다이어리');
  const drag=useDraggableWindow('convenience',ref);
  const resize=useResizableWindow('convenience',ref,{width:300,height:280});

  // Calendar & Shortcuts state
  const [month,setMonth]=useState(()=>{const now=new Date();return new Date(now.getFullYear(),now.getMonth(),1);});
  const [selected,setSelected]=useState(()=>getTodayDateKey());
  const [legacyEntries,setLegacyEntries]=useState<DiaryEntry[]>(()=>readDiaryEntriesSync());
  const [osDiaryRecords,setOsDiaryRecords]=useState<OsDiaryRecord[]>([]);
  const [diaryLoadError,setDiaryLoadError]=useState(false);
  useEffect(()=>{
    let active=true;
    // Merge by ID so a save during the initial read cannot be lost from the UI.
    void readOsDiaryRecords().then(records=>{
      if(active)setOsDiaryRecords(current=>{
        const byId=new Map(records.map(record=>[record.id,record]));
        current.forEach(record=>byId.set(record.id,record));
        return Array.from(byId.values());
      });
    }).catch(()=>{if(active)setDiaryLoadError(true);});
    return()=>{active=false;};
  },[]);

  async function saveOsDiaryRecord(input: DiaryRecordInput) {
    const record=await appendOsDiaryRecord(input);
    setOsDiaryRecords(current=>current.some(item=>item.id===record.id)?current:[...current,record]);
    if(record.kind==='schedule'){
      // Mirror schedule into diaryStorage with the same unique ID so bidirectional calendar sync picks it up immediately.
      await upsertDiaryEntry({
        id: record.id,
        date: record.date,
        time: record.time || undefined,
        title: record.title,
        content: '',
        category: 'schedule',
        createdAt: record.createdAt,
        updatedAt: record.updatedAt || record.createdAt,
      });
      const [year,monthNumber]=record.date.split('-').map(Number);
      const view=new Date();
      view.setFullYear(year,monthNumber-1,1);
      setMonth(view);
      setSelected(record.date);
    }
  }

  const [tablet,setTablet]=useState(()=>readConvenienceShortcutsSync('tablet',DEFAULT_TABLET));
  const [notice,setNotice]=useState('');
  const [busy,setBusy]=useState(false);

  // File & Folder Designation / Dropdown state
  const [locations,setLocations]=useState<ConvenienceLocation[]>(()=>readConvenienceLocationsSync());
  const [registeredFiles,setRegisteredFiles]=useState<ConvenienceRegisteredFile[]>(()=>readConvenienceFilesSync());
  const [activeLocationId,setActiveLocationId]=useState<string>(()=>{
    const saved=readActiveLocationIdSync();
    return saved||readConvenienceLocationsSync()[0]?.id||DEFAULT_VAULT_LOCATION_ID;
  });
  const [pathStack,setPathStack]=useState<PathSegmentEntry[]>([]);
  const [browserItems,setBrowserItems]=useState<ConvenienceBrowserItem[]>([]);
  const [filesLoading,setFilesLoading]=useState(false);
  const [deviceNeedsPermission,setDeviceNeedsPermission]=useState(false);
  const [isDragOver,setIsDragOver]=useState(false);
  const [highlightedItemId,setHighlightedItemId]=useState<string|null>(null);
  const [driveAuth,setDriveAuth]=useState<GoogleDriveAuthStateSnapshot>({
    user:null,
    account:null,
    hasValidToken:false,
    platform:'web-firebase',
  });

  // Independent File Drop target location state (decoupled from Saved Files viewer)
  const [dropTarget,setDropTarget]=useState<ConvenienceDropTarget|null>(()=>readDropTargetSync());

  // Dialog states
  const [dialog,setDialog]=useState<ConvenienceDialog>(null);
  const [formName,setFormName]=useState('');
  const [formTarget,setFormTarget]=useState('');
  const [formDate,setFormDate]=useState('');
  const [formTime,setFormTime]=useState('');
  const [shortcutMode,setShortcutMode]=useState<'external'|'os'>('external');
  const [nameTouched,setNameTouched]=useState(false);
  const [formError,setFormError]=useState('');
  const [launchToast,setLaunchToast]=useState<null|{tone:'info'|'warn';text:string}>(null);

  const toastTimerRef=useRef<ReturnType<typeof setTimeout>|null>(null);
  const dialogRef=useRef<HTMLFormElement>(null);
  const dropInputRef=useRef<HTMLInputElement>(null);
  const dropDeviceFallbackInputRef=useRef<HTMLInputElement>(null);
  const designateInputRef=useRef<HTMLInputElement>(null);
  const deviceFallbackInputRef=useRef<HTMLInputElement>(null);
  const deviceHandlesRef=useRef<Map<string,FileSystemDirectoryHandle>>(new Map());
  const dropDeviceHandleRef=useRef<FileSystemDirectoryHandle|null>(null);
  const loadSeqRef=useRef(0);

  // Synced OS folders from App.tsx data structure
  const osFolderLocations=useMemo<ResolvedConvenienceLocation[]>(
    ()=>folders.map(folder=>({
      id:folder.id,
      kind:'vault',
      name:folder.name,
      createdAt:'',
      isOsFolder:true,
      osCategory:folder.category,
      osFolderType:folder.type,
    })),
    [folders]
  );

  // Ensure Drive root is available when authenticated even without manual folder registration
  const effectiveLocations=useMemo<ResolvedConvenienceLocation[]>(()=>{
    const base:ResolvedConvenienceLocation[]=[...locations];
    if(driveAuth.hasValidToken&&!base.some(l=>l.kind==='drive')){
      base.push({
        id:'drive-root',
        kind:'drive',
        name:'내 드라이브',
        driveFolderId:'root',
        createdAt:'',
      });
    }
    return [...base,...osFolderLocations];
  },[locations,driveAuth.hasValidToken,osFolderLocations]);

  const activeLocation=useMemo<ResolvedConvenienceLocation|null>(
    ()=>effectiveLocations.find(l=>l.id===activeLocationId)||effectiveLocations[0]||null,
    [effectiveLocations,activeLocationId]
  );

  const calendarGridRef=useRef<HTMLDivElement>(null);
  const [calendarMaxSlots,setCalendarMaxSlots]=useState<number>(2);
  const days=useMemo(()=>{const first=month.getDay();const total=new Date(month.getFullYear(),month.getMonth()+1,0).getDate();return Array.from({length:Math.ceil((first+total)/7)*7},(_,i)=>i>=first&&i<first+total?i-first+1:0);},[month]);
  const weekRowCount=Math.max(1,Math.ceil(days.length/7));
  const diaryEntries=useMemo(()=>{
    const byId=new Map<string,DiaryEntry>();
    for(const record of osDiaryRecords){
      if(record.kind==='schedule'){
        byId.set(record.id,toCalendarEntry(record));
      }
    }
    for(const entry of legacyEntries){
      const existing=byId.get(entry.id);
      if(!existing||(entry.updatedAt||'')>=(existing.updatedAt||'')){
        byId.set(entry.id,entry);
      }
    }
    return Array.from(byId.values());
  },[legacyEntries,osDiaryRecords]);
  const selectedDateKey=useMemo(()=>normalizeDateKey(selected||getTodayDateKey()),[selected]);
  const monthSummary=useMemo(()=>getMonthScheduleSummary(diaryEntries,month.getFullYear(),month.getMonth()+1),[diaryEntries,month]);
  const monthEntriesByDate=useMemo(()=>groupMonthEntriesByDate(diaryEntries,month.getFullYear(),month.getMonth()+1),[diaryEntries,month]);
  const selectedEntries=useMemo(()=>getEntriesForDate(diaryEntries,selectedDateKey),[diaryEntries,selectedDateKey]);

  useEffect(()=>{
    const gridEl=calendarGridRef.current;
    if(!gridEl)return;
    const measure=()=>{
      const headerCell=gridEl.querySelector('b');
      const headerHeight=headerCell?headerCell.getBoundingClientRect().height:22;
      const availableHeight=Math.max(0,gridEl.clientHeight-headerHeight-(weekRowCount*2));
      const approxCellHeight=availableHeight/weekRowCount;
      setCalendarMaxSlots(computeCalendarCellMaxSlots(approxCellHeight));
    };
    measure();
    if(typeof ResizeObserver==='undefined')return;
    const observer=new ResizeObserver(measure);
    observer.observe(gridEl);
    return()=>observer.disconnect();
  },[weekRowCount]);

  const showLaunchToast=useCallback((text:string,tone:'info'|'warn'='info')=>{
    if(toastTimerRef.current)clearTimeout(toastTimerRef.current);
    setLaunchToast({tone,text});
    toastTimerRef.current=setTimeout(()=>setLaunchToast(null),4500);
  },[]);

  useEffect(()=>()=>{
    if(toastTimerRef.current)clearTimeout(toastTimerRef.current);
  },[]);

  // Subscribe to shared Google Drive Auth state (initialized once at app level; no repeated initAuth on window open/close)
  useEffect(()=>{
    const unsubState=subscribeGoogleDriveAuth(snap=>{
      setDriveAuth(prev=>{
        if(
          prev.hasValidToken===snap.hasValidToken&&
          prev.platform===snap.platform&&
          prev.user?.uid===snap.user?.uid&&
          prev.account?.email===snap.account?.email
        ){
          return prev;
        }
        return snap;
      });
    });
    return()=>{
      unsubState();
    };
  },[]);

  // Hydrate convenience shortcuts (update-safe across native/IDB/localStorage), file/folder storage & independent drop target
  useEffect(()=>{
    let active=true;
    void Promise.all([
      hydrateConvenienceStorage(),
      hydrateConvenienceFileStorage(),
      hydrateDropTarget(),
    ]).then(([hydratedShortcuts,hydrated,hydratedDrop])=>{
      if(!active)return;
      setTablet(hydratedShortcuts.tablet);
      setLocations(hydrated.locations);
      setRegisteredFiles(hydrated.files);
      setDropTarget(hydratedDrop);
      setActiveLocationId(prev=>{
        if(hydrated.locations.some(l=>l.id===prev)||folders.some(f=>f.id===prev)){
          return prev;
        }
        return hydrated.activeLocationId;
      });
    });
    return()=>{active=false;};
  },[folders]);

  // Sync diary & convenience shortcuts/files across windows/restores
  useEffect(()=>{
    const syncDiary=()=>{setLegacyEntries(readDiaryEntriesSync());};
    const syncOsDiary=()=>{
      void readOsDiaryRecords().then(records=>{
        setOsDiaryRecords(records);
      }).catch(()=>{});
    };
    const syncConv=()=>{
      setTablet(readConvenienceShortcutsSync('tablet',DEFAULT_TABLET));
      const nextLocs=readConvenienceLocationsSync();
      setLocations(nextLocs);
      setRegisteredFiles(readConvenienceFilesSync());
      setDropTarget(readDropTargetSync());
      setActiveLocationId(prev=>{
        if(nextLocs.some(l=>l.id===prev)||folders.some(f=>f.id===prev)){
          return prev;
        }
        return nextLocs[0]?.id||DEFAULT_VAULT_LOCATION_ID;
      });
    };
    window.addEventListener('omnis-diary-updated',syncDiary);
    window.addEventListener(OS_DIARY_RECORDS_UPDATED_EVENT,syncOsDiary);
    window.addEventListener('omnis-convenience-updated',syncConv);
    return()=>{
      window.removeEventListener('omnis-diary-updated',syncDiary);
      window.removeEventListener(OS_DIARY_RECORDS_UPDATED_EVENT,syncOsDiary);
      window.removeEventListener('omnis-convenience-updated',syncConv);
    };
  },[folders]);

  // Resolve active device directory handle (for Saved Files viewer)
  const getDeviceHandle=useCallback(async(loc:ConvenienceLocation):Promise<FileSystemDirectoryHandle|null>=>{
    if(loc.kind!=='device'||!loc.handleKey)return null;
    const cached=deviceHandlesRef.current.get(loc.handleKey);
    if(cached&&isUsableDirectoryHandle(cached))return cached;
    const stored=await readConvenienceHandle(loc.handleKey);
    if(stored&&isUsableDirectoryHandle(stored)){
      deviceHandlesRef.current.set(loc.handleKey,stored);
      return stored;
    }
    return null;
  },[]);

  // Resolve independent File Drop device directory handle
  const getDropDeviceHandle=useCallback(async(target:ConvenienceDropTarget):Promise<FileSystemDirectoryHandle|null>=>{
    if(target.kind!=='device'||!target.handleKey)return null;
    if(dropDeviceHandleRef.current&&isUsableDirectoryHandle(dropDeviceHandleRef.current)){
      return dropDeviceHandleRef.current;
    }
    const stored=await readConvenienceHandle(target.handleKey);
    if(stored&&isUsableDirectoryHandle(stored)){
      dropDeviceHandleRef.current=stored;
      return stored;
    }
    return null;
  },[]);

  // Load items for the currently selected location & pathStack
  const refreshCurrentLocation=useCallback(async(options?:{
    locationOverride?:ConvenienceLocation|null;
    pathOverride?:PathSegmentEntry[];
    vaultFilesOverride?:ConvenienceRegisteredFile[];
    requestPermission?:boolean;
    silentNotice?:boolean;
  })=>{
    const loc=options?.locationOverride!==undefined?options.locationOverride:activeLocation;
    const stack=options?.pathOverride!==undefined?options.pathOverride:pathStack;
    const vaultSource=options?.vaultFilesOverride!==undefined?options.vaultFilesOverride:registeredFiles;
    const seq=++loadSeqRef.current;

    if(!loc){
      setBrowserItems([]);
      setDeviceNeedsPermission(false);
      return;
    }

    setFilesLoading(true);
    setDeviceNeedsPermission(false);
    try {
      if(loc.kind==='vault'){
        const items=listVaultItems(vaultSource,loc.id,stack.map(s=>s.name));
        if(seq===loadSeqRef.current){
          setBrowserItems(items);
        }
        return;
      }

      if(loc.kind==='device'){
        // Native Android SAF DocumentTree internal folder
        if(loc.treeUri){
          try {
            const items=await listAndroidDeviceDirectoryItems(loc.treeUri,stack.map(s=>s.name));
            if(seq===loadSeqRef.current){
              setBrowserItems(items);
              setDeviceNeedsPermission(false);
            }
          }catch(androidErr:any){
            if(seq===loadSeqRef.current){
              setBrowserItems([]);
              if(androidErr instanceof AndroidDevicePermissionError){
                setDeviceNeedsPermission(true);
              }
              if(!options?.silentNotice){
                setNotice(androidErr?.message||'핸드폰 내부 폴더를 불러오지 못했어요.');
              }
            }
          }
          return;
        }
        // Windows Electron desktop filesystem folder
        if(loc.desktopPath&&isElectronDesktopFilesRuntime()){
          const items=await listDesktopDeviceDirectoryItems(loc.desktopPath,stack.map(s=>s.name));
          if(seq===loadSeqRef.current){
            setBrowserItems(items);
            setDeviceNeedsPermission(false);
          }
          return;
        }
        // Fallback IndexedDB device folder (non-Chromium web)
        if(!loc.handleKey){
          const items=listVaultItems(vaultSource,loc.id,stack.map(s=>s.name));
          if(seq===loadSeqRef.current){
            setBrowserItems(items);
          }
          return;
        }
        const handle=await getDeviceHandle(loc);
        if(!handle){
          if(seq===loadSeqRef.current){
            setBrowserItems([]);
            setDeviceNeedsPermission(true);
            if(!options?.silentNotice){
              setNotice('기기 폴더 접근 권한이 필요해요. 「기기 폴더 연결」을 눌러 다시 선택해 주세요.');
            }
          }
          return;
        }
        const perm=await checkHandlePermission(handle,'readwrite',Boolean(options?.requestPermission));
        if(perm!=='granted'){
          if(seq===loadSeqRef.current){
            setBrowserItems([]);
            setDeviceNeedsPermission(true);
            if(!options?.silentNotice){
              setNotice('기기 폴더 접근 권한이 필요해요. 「권한 허용」 또는 「기기 폴더 연결」을 눌러 주세요.');
            }
          }
          return;
        }
        const items=await listDeviceDirectoryItems(handle,stack.map(s=>s.name));
        if(seq===loadSeqRef.current){
          setBrowserItems(items);
          setDeviceNeedsPermission(false);
        }
        return;
      }

      // Google Drive folder
      const token=await getAccessToken();
      if(!token){
        if(seq===loadSeqRef.current){
          setBrowserItems([]);
          if(!options?.silentNotice){
            setNotice('Google Drive 폴더를 보려면 「Drive 연결」을 눌러 계정을 연결해 주세요.');
          }
        }
        return;
      }

      const targetFolderId=stack.length>0?stack[stack.length-1].id:(loc.driveFolderId||'root');
      const items=await listDriveFolderItems(token,targetFolderId);
      if(seq===loadSeqRef.current){
        setBrowserItems(items);
      }
    }catch(error:any){
      if(seq===loadSeqRef.current){
        setBrowserItems([]);
        if(error instanceof ConvenienceDriveError&&(error.status===403||error.status===404)){
          setNotice('이 Drive 폴더는 현재 앱 권한으로 조회할 수 없어요. Drive 연결 권한을 확인해 주세요.');
        }else{
          setNotice(error?.message||'파일 목록을 불러오지 못했어요.');
        }
      }
    }finally{
      if(seq===loadSeqRef.current){
        setFilesLoading(false);
      }
    }
  },[activeLocation,getDeviceHandle,pathStack,registeredFiles]);

  // Reload whenever active location, pathStack, or Drive auth token changes while window is open
  useEffect(()=>{
    if(!state.isOpen||state.isMinimized)return;
    void refreshCurrentLocation({silentNotice:false});
  },[state.isOpen,state.isMinimized,activeLocationId,pathStack,driveAuth.hasValidToken,refreshCurrentLocation]);

  useEffect(()=>{
    if(!dialog)return;
    setFormError('');
    const previous=document.activeElement as HTMLElement|null;
    dialogRef.current?.querySelector<HTMLElement>('input:not([disabled]), select:not([disabled]), button:not([disabled])')?.focus();
    const escape=(e:KeyboardEvent)=>{if(e.key==='Escape'){e.preventDefault();e.stopPropagation();setDialog(null);}};
    window.addEventListener('keydown',escape);
    return()=>{window.removeEventListener('keydown',escape);previous?.focus();};
  },[dialog]);

  if(!state.isOpen||state.isMinimized)return null;
  const today=getTodayDateKey();
  function moveMonth(offset: number) {
    const next=new Date(month.getFullYear(),month.getMonth()+offset,1);
    if(next.getFullYear()<1970||next.getFullYear()>9999)return;
    setMonth(next);
    setSelected(formatDateKey(next.getFullYear(),next.getMonth()+1,1));
  }

  const handleConnectDrive=async()=>{
    if(busy)return;
    setBusy(true);
    try {
      const session=await googleSignIn();
      if(!session?.accessToken){
        throw new Error('Google Drive 연결이 완료되지 않았어요.');
      }
      setNotice(`Google Drive 연결됨 (${session.account?.email||'연결 완료'})`);
      await refreshCurrentLocation({silentNotice:true});
    }catch(error:any){
      setNotice(error?.message||'Google Drive 연결에 실패했어요.');
      showLaunchToast(error?.message||'Google Drive 연결에 실패했어요.','warn');
    }finally{
      setBusy(false);
    }
  };

  const handleConnectDeviceFolder=async()=>{
    if(busy)return;
    // 1. Native Android phone/tablet internal storage via Storage Access Framework (ACTION_OPEN_DOCUMENT_TREE)
    if(isAndroidDeviceFolderRuntime()){
      setBusy(true);
      try {
        const picked=await pickAndroidDeviceFolder();
        if(picked.canceled||!picked.treeUri)return;
        const folderName=picked.name||'내부 폴더';
        const existingSame=locations.find(l=>l.kind==='device'&&l.treeUri===picked.treeUri);
        const nextLoc:ConvenienceLocation=existingSame
          ? {...existingSame,name:folderName}
          : {
              id:`device-android-${Date.now()}`,
              kind:'device',
              name:folderName,
              treeUri:picked.treeUri,
              createdAt:new Date().toISOString(),
            };
        const nextList=existingSame
          ? locations.map(l=>l.id===existingSame.id?nextLoc:l)
          : [nextLoc,...locations];
        const saved=await saveConvenienceLocations(nextList);
        setLocations(saved);
        setActiveLocationId(nextLoc.id);
        saveActiveLocationId(nextLoc.id);
        setPathStack([]);
        setDeviceNeedsPermission(false);
        setNotice(`핸드폰 내부 폴더 「${nextLoc.name}」을(를) 열었어요.`);
        showLaunchToast(`[기기 폴더] "${nextLoc.name}" 목록을 불러왔습니다.`,'info');
        await refreshCurrentLocation({locationOverride:nextLoc,pathOverride:[],silentNotice:true});
      }catch(error:any){
        setNotice(error?.message||'핸드폰 내부 폴더를 연결하지 못했어요.');
        showLaunchToast(error?.message||'핸드폰 내부 폴더를 연결하지 못했어요.','warn');
      }finally{
        setBusy(false);
      }
      return;
    }

    // 2. Native Electron Windows Desktop folder picker (supports C:, D:, external drives)
    if(isElectronDesktopFilesRuntime()){
      setBusy(true);
      try {
        const bridge=window.cyberRabbitDesktop!.convenienceFiles!;
        const picked=await bridge.pickDirectory({title:'연결할 기기 폴더 선택'});
        if(picked.canceled)return;
        const folderName=picked.name||'기기 폴더';
        const existingSame=locations.find(l=>l.kind==='device'&&l.desktopPath===picked.dirPath);
        const nextLoc:ConvenienceLocation=existingSame
          ? {...existingSame,name:folderName}
          : {
              id:`device-desktop-${Date.now()}`,
              kind:'device',
              name:folderName,
              desktopPath:picked.dirPath,
              createdAt:new Date().toISOString(),
            };
        const nextList=existingSame
          ? locations.map(l=>l.id===existingSame.id?nextLoc:l)
          : [nextLoc,...locations];
        const saved=await saveConvenienceLocations(nextList);
        setLocations(saved);
        setActiveLocationId(nextLoc.id);
        saveActiveLocationId(nextLoc.id);
        setPathStack([]);
        setDeviceNeedsPermission(false);
        setNotice(`기기 폴더 「${nextLoc.name}」을(를) 열었어요.`);
        showLaunchToast(`[기기 폴더] "${nextLoc.name}" 목록을 불러왔습니다.`,'info');
        await refreshCurrentLocation({locationOverride:nextLoc,pathOverride:[],silentNotice:true});
      }catch(error:any){
        setNotice(error?.message||'기기 폴더를 연결하지 못했어요.');
        showLaunchToast(error?.message||'기기 폴더를 연결하지 못했어요.','warn');
      }finally{
        setBusy(false);
      }
      return;
    }

    // 3. Web browsers without File System Access API or inside cross-origin iframe -> webkitdirectory fallback
    if(!canUseNativeDirectoryPicker()){
      deviceFallbackInputRef.current?.click();
      return;
    }

    // 4. Desktop Chromium File System Access API
    setBusy(true);
    try {
      const dirHandle=await (window as any).showDirectoryPicker({mode:'readwrite'}) as FileSystemDirectoryHandle;
      const existingSame=locations.find(l=>l.kind==='device'&&l.name===dirHandle.name&&l.handleKey);
      const handleKey=existingSame?.handleKey||`device-dir-${Date.now()}`;
      await saveConvenienceHandle(handleKey,dirHandle);
      deviceHandlesRef.current.set(handleKey,dirHandle);

      const nextLoc:ConvenienceLocation=existingSame
        ? {...existingSame,name:dirHandle.name}
        : {
            id:`device-${Date.now()}`,
            kind:'device',
            name:dirHandle.name||'새 폴더',
            handleKey,
            createdAt:new Date().toISOString(),
          };
      const nextList=existingSame
        ? locations.map(l=>l.id===existingSame.id?nextLoc:l)
        : [nextLoc,...locations];
      const saved=await saveConvenienceLocations(nextList);
      setLocations(saved);
      setActiveLocationId(nextLoc.id);
      saveActiveLocationId(nextLoc.id);
      setPathStack([]);
      setDeviceNeedsPermission(false);
      setNotice(`기기 폴더 「${nextLoc.name}」을(를) 열었어요.`);
      showLaunchToast(`[기기 폴더] "${nextLoc.name}" 목록을 불러왔습니다.`,'info');
      await refreshCurrentLocation({locationOverride:nextLoc,pathOverride:[],requestPermission:true,silentNotice:true});
    }catch(error:any){
      if(error?.name==='AbortError')return;
      if(error?.name==='SecurityError'||error?.name==='NotAllowedError'){
        deviceFallbackInputRef.current?.click();
        return;
      }
      setNotice(error?.message||'기기 폴더를 연결하지 못했어요.');
      showLaunchToast(error?.message||'기기 폴더를 연결하지 못했어요.','warn');
    }finally{
      setBusy(false);
    }
  };

  const handleDeviceFallbackFilesSelected=async(e:React.ChangeEvent<HTMLInputElement>)=>{
    const fileList=Array.from(e.target.files||[]);
    e.target.value='';
    if(fileList.length===0)return;
    setBusy(true);
    try {
      const firstRel=(fileList[0] as any).webkitRelativePath as string|undefined;
      const folderName=firstRel&&firstRel.includes('/')?firstRel.split('/')[0]:`기기 폴더 ${new Date().toLocaleDateString('ko-KR')}`;
      const existingSame=locations.find(l=>l.kind==='device'&&!l.handleKey&&!l.treeUri&&l.name===folderName);
      const targetLoc:ConvenienceLocation=existingSame||{
        id:`device-local-${Date.now()}`,
        kind:'device',
        name:folderName,
        createdAt:new Date().toISOString(),
      };
      const nextLocList=existingSame?locations:[targetLoc,...locations];
      const savedLocs=await saveConvenienceLocations(nextLocList);
      const savedFiles=await importFallbackDeviceFolderFiles({
        existingFiles:registeredFiles,
        locationId:targetLoc.id,
        files:fileList,
      });
      setLocations(savedLocs);
      setRegisteredFiles(savedFiles);
      setActiveLocationId(targetLoc.id);
      saveActiveLocationId(targetLoc.id);
      setPathStack([]);
      setNotice(`「${folderName}」 기기 폴더에서 파일 ${fileList.length}개를 불러왔어요.`);
      showLaunchToast(`[기기 폴더] "${folderName}" 목록을 불러왔습니다. (${fileList.length}개)`,'info');
      await refreshCurrentLocation({locationOverride:targetLoc,pathOverride:[],vaultFilesOverride:savedFiles,silentNotice:true});
    }catch(error:any){
      setNotice(error?.message||'기기 폴더 파일을 불러오지 못했어요.');
      showLaunchToast(error?.message||'기기 폴더 파일을 불러오지 못했어요.','warn');
    }finally{
      setBusy(false);
    }
  };

  // --- Independent File Drop Target Designation & Upload (decoupled from Saved Files viewer) ---

  const handlePickDropDeviceFolder=async()=>{
    if(busy)return;
    if(isAndroidDeviceFolderRuntime()){
      setBusy(true);
      try {
        const picked=await pickAndroidDeviceFolder();
        if(picked.canceled||!picked.treeUri)return;
        const folderName=picked.name||'내부 폴더';
        const nextTarget:ConvenienceDropTarget={
          kind:'device',
          id:`drop-android-${Date.now()}`,
          name:folderName,
          treeUri:picked.treeUri,
          updatedAt:new Date().toISOString(),
        };
        const saved=await saveDropTarget(nextTarget);
        setDropTarget(saved);
        setNotice(`파일 드롭 저장 위치를 「기기 · ${folderName}」(으)로 지정했어요.`);
        showLaunchToast(`[파일 드롭 위치] "기기 · ${folderName}"으로 독립 지정했습니다.`,'info');
      }catch(error:any){
        setNotice(error?.message||'파일 드롭용 기기 폴더를 지정하지 못했어요.');
        showLaunchToast(error?.message||'파일 드롭용 기기 폴더를 지정하지 못했어요.','warn');
      }finally{
        setBusy(false);
      }
      return;
    }

    if(isElectronDesktopFilesRuntime()){
      setBusy(true);
      try {
        const bridge=window.cyberRabbitDesktop!.convenienceFiles!;
        const picked=await bridge.pickDirectory({title:'파일 드롭 저장 위치 선택'});
        if(picked.canceled)return;
        const folderName=picked.name||'기기 폴더';
        const nextTarget:ConvenienceDropTarget={
          kind:'device',
          id:`drop-desktop-${Date.now()}`,
          name:folderName,
          desktopPath:picked.dirPath,
          updatedAt:new Date().toISOString(),
        };
        const saved=await saveDropTarget(nextTarget);
        setDropTarget(saved);
        setNotice(`파일 드롭 저장 위치를 「${folderName}」(으)로 지정했어요.`);
        showLaunchToast(`[파일 드롭 위치] "${folderName}"으로 지정했습니다.`,'info');
      }catch(error:any){
        setNotice(error?.message||'파일 드롭 위치를 지정하지 못했어요.');
        showLaunchToast(error?.message||'파일 드롭 위치를 지정하지 못했어요.','warn');
      }finally{
        setBusy(false);
      }
      return;
    }

    if(!canUseNativeDirectoryPicker()){
      dropDeviceFallbackInputRef.current?.click();
      return;
    }

    setBusy(true);
    try {
      const dirHandle=await (window as any).showDirectoryPicker({mode:'readwrite'}) as FileSystemDirectoryHandle;
      await saveConvenienceHandle(CONVENIENCE_DROP_HANDLE_KEY,dirHandle);
      dropDeviceHandleRef.current=dirHandle;
      const folderName=dirHandle.name||'기기 폴더';
      const nextTarget:ConvenienceDropTarget={
        kind:'device',
        id:`drop-device-${Date.now()}`,
        name:folderName,
        handleKey:CONVENIENCE_DROP_HANDLE_KEY,
        updatedAt:new Date().toISOString(),
      };
      const saved=await saveDropTarget(nextTarget);
      setDropTarget(saved);
      setNotice(`파일 드롭 저장 위치를 「${folderName}」(으)로 지정했어요.`);
      showLaunchToast(`[파일 드롭 위치] "${folderName}"으로 지정했습니다.`,'info');
    }catch(error:any){
      if(error?.name==='AbortError')return;
      if(error?.name==='SecurityError'||error?.name==='NotAllowedError'){
        dropDeviceFallbackInputRef.current?.click();
        return;
      }
      setNotice(error?.message||'파일 드롭 위치를 지정하지 못했어요.');
      showLaunchToast(error?.message||'파일 드롭 위치를 지정하지 못했어요.','warn');
    }finally{
      setBusy(false);
    }
  };

  const handleDropDeviceFallbackSelected=async(e:React.ChangeEvent<HTMLInputElement>)=>{
    const fileList=Array.from(e.target.files||[]);
    e.target.value='';
    if(fileList.length===0)return;
    setBusy(true);
    try {
      const firstRel=(fileList[0] as any).webkitRelativePath as string|undefined;
      const folderName=firstRel&&firstRel.includes('/')?firstRel.split('/')[0]:`드롭 폴더 ${new Date().toLocaleDateString('ko-KR')}`;
      const nextTarget:ConvenienceDropTarget={
        kind:'device',
        id:`drop-local-${Date.now()}`,
        name:folderName,
        updatedAt:new Date().toISOString(),
      };
      const saved=await saveDropTarget(nextTarget);
      setDropTarget(saved);
      setNotice(`파일 드롭 저장 위치를 「${folderName}」(으)로 지정했어요.`);
      showLaunchToast(`[파일 드롭 위치] "${folderName}"으로 지정했습니다.`,'info');
    }catch(error:any){
      setNotice(error?.message||'파일 드롭 위치를 지정하지 못했어요.');
      showLaunchToast(error?.message||'파일 드롭 위치를 지정하지 못했어요.','warn');
    }finally{
      setBusy(false);
    }
  };

  const handleClearDropTarget=async()=>{
    if(dropTarget?.handleKey){
      await deleteConvenienceHandle(dropTarget.handleKey);
      dropDeviceHandleRef.current=null;
    }
    if(dropTarget?.treeUri&&!locations.some(l=>l.treeUri===dropTarget.treeUri)){
      await releaseAndroidDeviceFolderPermission(dropTarget.treeUri);
    }
    await saveDropTarget(null);
    setDropTarget(null);
    setNotice('파일 드롭의 독립 저장 위치 지정을 해제했어요.');
    showLaunchToast('[파일 드롭] 독립 저장 위치 지정을 해제했습니다.','info');
  };

  const handleDropZoneUpload=async(files:File[])=>{
    if(files.length===0||busy)return;
    if(!dropTarget){
      const msg='파일 드롭 저장 위치를 먼저 지정해 주세요. 아래 「위치 지정」 버튼으로 폴더를 선택할 수 있어요.';
      setNotice(msg);
      showLaunchToast(msg,'warn');
      return;
    }

    const label=dropTarget.name;
    setBusy(true);
    try {
      if(dropTarget.kind==='device'&&dropTarget.treeUri){
        const count=await writeFilesToAndroidDeviceDirectory(dropTarget.treeUri,[],files);
        setNotice(`파일 드롭 · 「${label}」에 파일 ${count}개를 저장했어요.`);
        showLaunchToast(`[파일 드롭 완료] "${label}"에 파일 ${count}개를 저장했습니다.`,'info');
        if(activeLocation?.kind==='device'&&activeLocation.treeUri===dropTarget.treeUri){
          await refreshCurrentLocation({silentNotice:true});
        }
        return;
      }

      if(dropTarget.kind==='device'&&dropTarget.desktopPath&&isElectronDesktopFilesRuntime()){
        const bridge=window.cyberRabbitDesktop!.convenienceFiles!;
        const payloadFiles=await Promise.all(
          files.map(async file=>({name:file.name,dataBase64:await blobToBase64(file)}))
        );
        const {count}=await bridge.writeFiles({
          destDirPath:dropTarget.desktopPath,
          pathSegments:[],
          files:payloadFiles,
        });
        setNotice(`파일 드롭 · 「${label}」에 파일 ${count}개를 저장했어요.`);
        showLaunchToast(`[파일 드롭 완료] "${label}"에 파일 ${count}개를 저장했습니다.`,'info');
        if(activeLocation?.kind==='device'&&activeLocation.desktopPath===dropTarget.desktopPath){
          await refreshCurrentLocation({silentNotice:true});
        }
        return;
      }

      if(dropTarget.kind==='device'&&dropTarget.handleKey){
        const handle=await getDropDeviceHandle(dropTarget);
        if(!handle){
          throw new Error('파일 드롭 기기 폴더 권한이 필요해요. 「위치 지정」 버튼으로 폴더를 다시 선택해 주세요.');
        }
        const perm=await checkHandlePermission(handle,'readwrite',true);
        if(perm!=='granted'){
          throw new Error('파일 드롭 기기 폴더 쓰기 권한이 허용되지 않았어요.');
        }
        const count=await writeFilesToDeviceDirectory(handle,[],files);
        setNotice(`파일 드롭 · 「${label}」에 파일 ${count}개를 저장했어요.`);
        showLaunchToast(`[파일 드롭 완료] "${label}"에 파일 ${count}개를 저장했습니다.`,'info');
        if(activeLocation?.kind==='device'&&activeLocation.name===dropTarget.name){
          await refreshCurrentLocation({silentNotice:true});
        }
        return;
      }

      if(dropTarget.kind==='drive'){
        let token=await getAccessToken();
        if(!token){
          const session=await googleSignIn();
          token=session?.accessToken||null;
        }
        if(!token){
          throw new Error('Google Drive에 저장하려면 먼저 Drive를 연결해 주세요.');
        }
        const targetFolderId=dropTarget.driveFolderId||'root';
        const count=await uploadFilesToDriveFolder(token,targetFolderId,files);
        setNotice(`파일 드롭 · 「${label}」에 파일 ${count}개를 업로드했어요.`);
        showLaunchToast(`[파일 드롭 완료] "${label}"에 파일 ${count}개를 저장했습니다.`,'info');
        if(activeLocation?.kind==='drive'&&(activeLocation.driveFolderId||'root')===targetFolderId){
          await refreshCurrentLocation({silentNotice:true});
        }
        return;
      }

      // OS folder, Vault, or web-fallback independent drop folder
      const savedFiles=await addFilesToVault({
        existingFiles:registeredFiles,
        locationId:dropTarget.id,
        pathSegments:[],
        files,
      });
      setRegisteredFiles(savedFiles);
      setNotice(`파일 드롭 · 「${label}」에 파일 ${files.length}개를 저장했어요.`);
      showLaunchToast(`[파일 드롭 완료] "${label}"에 파일 ${files.length}개를 저장했습니다.`,'info');
      if(activeLocation?.id===dropTarget.id){
        await refreshCurrentLocation({vaultFilesOverride:savedFiles,silentNotice:true});
      }
    }catch(error:any){
      setNotice(error?.message||'파일 드롭 저장에 실패했어요.');
      showLaunchToast(error?.message||'파일 드롭 저장에 실패했어요.','warn');
    }finally{
      setBusy(false);
    }
  };

  const handleDesignateFiles=async()=>{
    if(busy)return;
    if(canUseNativeOpenFilePicker()){
      setBusy(true);
      try {
        const pickedHandles=await (window as any).showOpenFilePicker({multiple:true}) as FileSystemFileHandle[];
        if(!pickedHandles||pickedHandles.length===0)return;
        const pickedFiles:File[]=[];
        for(const h of pickedHandles){
          pickedFiles.push(await h.getFile());
        }
        const canRegisterInActive=activeLocation?.kind==='vault';
        const targetLocId=canRegisterInActive&&activeLocation?activeLocation.id:DEFAULT_VAULT_LOCATION_ID;
        const targetPath=canRegisterInActive?pathStack:[];
        const savedFiles=await addFilesToVault({
          existingFiles:registeredFiles,
          locationId:targetLocId,
          pathSegments:targetPath.map(s=>s.name),
          files:pickedFiles,
          handles:pickedHandles,
        });
        setRegisteredFiles(savedFiles);
        if(activeLocationId!==targetLocId){
          setActiveLocationId(targetLocId);
          saveActiveLocationId(targetLocId);
          setPathStack([]);
        }
        const targetLoc=effectiveLocations.find(l=>l.id===targetLocId)||null;
        setNotice(`파일 ${pickedFiles.length}개를 등록했어요.`);
        await refreshCurrentLocation({
          locationOverride:targetLoc,
          pathOverride:activeLocationId===targetLocId?targetPath:[],
          vaultFilesOverride:savedFiles,
          silentNotice:true,
        });
      }catch(error:any){
        if(error?.name==='AbortError')return;
        if(error?.name==='SecurityError'||error?.name==='NotAllowedError'){
          designateInputRef.current?.click();
          return;
        }
        setNotice(error?.message||'파일 등록 중 오류가 발생했어요.');
      }finally{
        setBusy(false);
      }
      return;
    }
    designateInputRef.current?.click();
  };

  const handleUploadFiles=async(files:File[],options?:{forceVault?:boolean})=>{
    if(files.length===0||busy)return;
    const targetForVault=activeLocation?.kind==='vault'?activeLocation:(effectiveLocations.find(l=>l.id===DEFAULT_VAULT_LOCATION_ID)||activeLocation);
    const loc=options?.forceVault?targetForVault:activeLocation;
    if(!loc)return;

    setBusy(true);
    try {
      if(loc.kind==='vault'||(loc.kind==='device'&&!loc.handleKey&&!loc.treeUri&&!loc.desktopPath)){
        const targetPath=options?.forceVault&&activeLocation?.kind!=='vault'?[]:pathStack;
        const savedFiles=await addFilesToVault({
          existingFiles:registeredFiles,
          locationId:loc.id,
          pathSegments:targetPath.map(s=>s.name),
          files,
        });
        setRegisteredFiles(savedFiles);
        if(activeLocationId!==loc.id){
          setActiveLocationId(loc.id);
          saveActiveLocationId(loc.id);
          setPathStack([]);
        }
        setNotice(`「${loc.name}」에 파일 ${files.length}개를 등록했어요.`);
        await refreshCurrentLocation({
          locationOverride:loc,
          pathOverride:targetPath,
          vaultFilesOverride:savedFiles,
          silentNotice:true,
        });
        return;
      }

      if(loc.kind==='device'&&loc.treeUri){
        const count=await writeFilesToAndroidDeviceDirectory(loc.treeUri,pathStack.map(s=>s.name),files);
        setNotice(`핸드폰 내부 폴더 「${loc.name}」에 파일 ${count}개를 저장했어요.`);
        await refreshCurrentLocation({silentNotice:true});
        return;
      }

      if(loc.kind==='device'&&loc.desktopPath&&isElectronDesktopFilesRuntime()){
        const bridge=window.cyberRabbitDesktop!.convenienceFiles!;
        const payloadFiles=await Promise.all(
          files.map(async file=>({name:file.name,dataBase64:await blobToBase64(file)}))
        );
        const {count}=await bridge.writeFiles({
          destDirPath:loc.desktopPath,
          pathSegments:pathStack.map(s=>s.name),
          files:payloadFiles,
        });
        setNotice(`기기 폴더 「${loc.name}」에 파일 ${count}개를 저장했어요.`);
        await refreshCurrentLocation({silentNotice:true});
        return;
      }

      if(loc.kind==='device'){
        const handle=await getDeviceHandle(loc);
        if(!handle){
          setDeviceNeedsPermission(true);
          throw new Error('기기 폴더 접근 권한이 필요해요. 「기기 폴더」를 눌러 다시 선택해 주세요.');
        }
        const perm=await checkHandlePermission(handle,'readwrite',true);
        if(perm!=='granted'){
          setDeviceNeedsPermission(true);
          throw new Error('기기 폴더 쓰기 권한이 허용되지 않았어요.');
        }
        const count=await writeFilesToDeviceDirectory(handle,pathStack.map(s=>s.name),files);
        setNotice(`기기 폴더 「${loc.name}」에 파일 ${count}개를 저장했어요.`);
        await refreshCurrentLocation({silentNotice:true});
        return;
      }

      // Google Drive upload
      let token=await getAccessToken();
      if(!token){
        const session=await googleSignIn();
        token=session?.accessToken||null;
      }
      if(!token){
        throw new Error('Google Drive에 업로드하려면 먼저 계정을 연결해 주세요.');
      }
      const targetFolderId=pathStack.length>0?pathStack[pathStack.length-1].id:(loc.driveFolderId||'root');
      const count=await uploadFilesToDriveFolder(token,targetFolderId,files);
      setNotice(`Drive 폴더 「${loc.name}」에 파일 ${count}개를 업로드했어요.`);
      await refreshCurrentLocation({silentNotice:true});
    }catch(error:any){
      setNotice(error?.message||'파일 업로드에 실패했어요.');
      showLaunchToast(error?.message||'파일 업로드에 실패했어요.','warn');
    }finally{
      setBusy(false);
    }
  };

  const handleOpenItem=async(item:ConvenienceBrowserItem)=>{
    if(item.kind==='folder'){
      setPathStack(prev=>[...prev,{id:item.refId,name:item.name}]);
      setHighlightedItemId(null);
      return;
    }
    try {
      const msg=await openConvenienceBrowserItem(item);
      setNotice(msg);
    }catch(error:any){
      setNotice(error?.message||'파일을 열지 못했어요.');
      showLaunchToast(error?.message||'파일을 열지 못했어요.','warn');
    }
  };

  const openNewFolderDialog=()=>{
    setFormName('');
    setFormError('');
    setDialog({kind:'new-folder'});
  };

  const openRenameDialog=(item:ConvenienceBrowserItem)=>{
    setFormName(item.name);
    setFormError('');
    setDialog({kind:'rename-item',item});
  };

  const normalizeOsDirPath=(raw:string)=>raw.replace(/[\\/]+$/,'').toLowerCase();
  const extractParentOsDirPath=(raw:string)=>raw.replace(/[\\/][^\\/]+$/,'');

  const readSourceFileForRealMove=async(pending:PendingRealFolderMove):Promise<File>=>{
    const {item,sourceLocation,sourcePathSegments}=pending;
    if(item.source==='device'&&item.desktopPath&&isElectronDesktopFilesRuntime()){
      const res=await window.cyberRabbitDesktop!.convenienceFiles!.readFile({filePath:item.desktopPath});
      return base64ToFile(res.dataBase64,item.name,item.mimeType||'application/octet-stream');
    }
    if(item.source==='device'&&sourceLocation?.desktopPath&&isElectronDesktopFilesRuntime()){
      const res=await window.cyberRabbitDesktop!.convenienceFiles!.readFile({
        rootDir:sourceLocation.desktopPath,
        pathSegments:sourcePathSegments,
        fileName:item.name,
      });
      return base64ToFile(res.dataBase64,item.name,item.mimeType||'application/octet-stream');
    }
    if(item.source==='device'&&sourceLocation?.treeUri){
      const blob=await readAndroidDeviceFileAsBlob(
        sourceLocation.treeUri,
        item.androidDocId||item.refId,
        item.mimeType
      );
      return new File([blob],item.name,{type:item.mimeType||'application/octet-stream'});
    }
    if(item.source==='device'){
      if(item.deviceHandle&&isUsableFileHandle(item.deviceHandle)){
        return item.deviceHandle.getFile();
      }
      if(!sourceLocation)throw new Error('원본 폴더 정보를 찾을 수 없어요.');
      const handle=await getDeviceHandle(sourceLocation);
      if(!handle)throw new Error('원본 기기 폴더 접근 권한이 필요해요.');
      const perm=await checkHandlePermission(handle,'readwrite',true);
      if(perm!=='granted')throw new Error('원본 기기 폴더 권한이 필요해요.');
      return readDeviceFileAsFile(handle,sourcePathSegments,item.name);
    }
    if(item.source==='drive'){
      const token=await getAccessToken();
      if(!token)throw new Error('Google Drive 인증이 필요해요.');
      return downloadDriveFileAsFile(token,item.refId,item.name,item.mimeType);
    }
    if(item.vaultRecord){
      if(item.vaultRecord.desktopPath&&isElectronDesktopFilesRuntime()){
        const res=await window.cyberRabbitDesktop!.convenienceFiles!.readFile({
          filePath:item.vaultRecord.desktopPath,
        });
        return base64ToFile(res.dataBase64,item.name,item.mimeType||'application/octet-stream');
      }
      if(item.vaultRecord.storageKind==='handle'&&item.vaultRecord.storageRef){
        const handle=await readConvenienceHandle(item.vaultRecord.storageRef);
        if(handle&&isUsableFileHandle(handle)){
          const perm=await checkHandlePermission(handle,'read',true);
          if(perm==='granted'){
            return handle.getFile();
          }
        }
      }
      if(item.vaultRecord.storageRef){
        const blob=await readConvenienceBlob(item.vaultRecord.storageRef);
        if(blob){
          return new File([blob],item.name,{type:item.mimeType||'application/octet-stream'});
        }
      }
    }
    throw new Error('이동할 원본 파일 데이터를 읽을 수 없어요.');
  };

  const deleteSourceAfterRealMove=async(pending:PendingRealFolderMove)=>{
    const {item,sourceLocation,sourcePathSegments}=pending;
    if(item.source==='device'&&sourceLocation?.treeUri){
      await deleteAndroidDeviceEntry(sourceLocation.treeUri,item.androidDocId||item.refId);
      return;
    }
    if(item.source==='device'&&sourceLocation?.desktopPath&&isElectronDesktopFilesRuntime()){
      await window.cyberRabbitDesktop!.convenienceFiles!.deleteEntry({
        rootDir:sourceLocation.desktopPath,
        pathSegments:sourcePathSegments,
        entryName:item.name,
        isFolder:false,
      });
      return;
    }
    if(item.source==='device'){
      if(!sourceLocation)return;
      const handle=await getDeviceHandle(sourceLocation);
      if(!handle)throw new Error('원본 기기 폴더 쓰기 권한이 필요해요.');
      await deleteDeviceEntry(handle,sourcePathSegments,item.name,false);
      return;
    }
    if(item.source==='drive'){
      const token=await getAccessToken();
      if(!token)throw new Error('Google Drive 인증이 필요해요.');
      await trashDriveItem(token,item.refId);
      return;
    }
    if(item.vaultRecord?.storageRef){
      if(item.vaultRecord.storageKind==='handle'){
        const oldHandle=await readConvenienceHandle(item.vaultRecord.storageRef);
        if(oldHandle&&typeof (oldHandle as any).remove==='function'){
          try {
            const perm=await checkHandlePermission(oldHandle,'readwrite',false);
            if(perm==='granted'){
              await (oldHandle as any).remove();
            }
          }catch{
            // Browser may disallow FileSystemFileHandle.remove(); registration still updates cleanly
          }
        }
        await deleteConvenienceHandle(item.vaultRecord.storageRef);
      }
      await deleteConvenienceBlob(item.vaultRecord.storageRef);
    }
  };

  const upsertDestinationDeviceLocation=async(params:{
    destKind:'desktop'|'android'|'fsa';
    destDirPath?:string;
    destTreeUri?:string;
    destDirHandle?:FileSystemDirectoryHandle;
    destDirName:string;
  }):Promise<{location:ConvenienceLocation;locationsList:ConvenienceLocation[]}>=>{
    if(params.destKind==='desktop'&&params.destDirPath){
      const normalizedDest=normalizeOsDirPath(params.destDirPath);
      const existing=locations.find(
        l=>l.kind==='device'&&l.desktopPath&&normalizeOsDirPath(l.desktopPath)===normalizedDest
      );
      if(existing){
        return {location:existing,locationsList:locations};
      }
      const nextLoc:ConvenienceLocation={
        id:`device-desktop-${Date.now()}`,
        kind:'device',
        name:params.destDirName||'기기 폴더',
        desktopPath:params.destDirPath,
        createdAt:new Date().toISOString(),
      };
      const saved=await saveConvenienceLocations([nextLoc,...locations]);
      setLocations(saved);
      return {location:nextLoc,locationsList:saved};
    }

    if(params.destKind==='android'&&params.destTreeUri){
      const existing=locations.find(l=>l.kind==='device'&&l.treeUri===params.destTreeUri);
      if(existing){
        return {location:existing,locationsList:locations};
      }
      const nextLoc:ConvenienceLocation={
        id:`device-android-${Date.now()}`,
        kind:'device',
        name:params.destDirName||'내부 폴더',
        treeUri:params.destTreeUri,
        createdAt:new Date().toISOString(),
      };
      const saved=await saveConvenienceLocations([nextLoc,...locations]);
      setLocations(saved);
      return {location:nextLoc,locationsList:saved};
    }

    if(params.destKind==='fsa'&&params.destDirHandle){
      for(const loc of locations){
        if(loc.kind==='device'&&loc.handleKey){
          const h=await getDeviceHandle(loc);
          if(h&&typeof (h as any).isSameEntry==='function'){
            try {
              if(await (h as any).isSameEntry(params.destDirHandle)){
                return {location:loc,locationsList:locations};
              }
            }catch{
              // Ignore comparison errors
            }
          }
        }
      }
      const handleKey=`device-dir-${Date.now()}`;
      await saveConvenienceHandle(handleKey,params.destDirHandle);
      deviceHandlesRef.current.set(handleKey,params.destDirHandle);
      const nextLoc:ConvenienceLocation={
        id:`device-${Date.now()}`,
        kind:'device',
        name:params.destDirName||params.destDirHandle.name||'선택한 폴더',
        handleKey,
        createdAt:new Date().toISOString(),
      };
      const saved=await saveConvenienceLocations([nextLoc,...locations]);
      setLocations(saved);
      return {location:nextLoc,locationsList:saved};
    }

    throw new Error('이동 대상 폴더 정보를 확인할 수 없어요.');
  };

  const executeRealFolderMove=async(pending:PendingRealFolderMove,overwrite:boolean)=>{
    const {item,sourceLocation,sourcePathSegments}=pending;
    let movedSize=item.size;
    let movedModifiedAt=new Date().toISOString();
    let destDesktopPath:string|undefined;
    let newStorageRef:string|undefined;
    let newStorageKind:'handle'|'idb'='handle';

    if(pending.destKind==='desktop'&&pending.destDirPath){
      const bridge=window.cyberRabbitDesktop?.convenienceFiles;
      if(!bridge)throw new Error('데스크톱 파일 시스템을 사용할 수 없어요.');
      const directSourceFilePath=
        item.desktopPath||
        (item.source==='vault'?item.vaultRecord?.desktopPath:undefined);

      if(sourceLocation?.kind==='device'&&sourceLocation.desktopPath){
        const moveRes=await bridge.moveFile({
          sourceRootDir:sourceLocation.desktopPath,
          sourcePathSegments,
          sourceFileName:item.name,
          destDirPath:pending.destDirPath,
          fileName:item.name,
          overwrite,
        });
        destDesktopPath=moveRes.destFilePath;
        movedSize=moveRes.size;
        movedModifiedAt=moveRes.modifiedAt;
      }else if(directSourceFilePath){
        const moveRes=await bridge.moveFile({
          sourceFilePath:directSourceFilePath,
          destDirPath:pending.destDirPath,
          fileName:item.name,
          overwrite,
        });
        destDesktopPath=moveRes.destFilePath;
        movedSize=moveRes.size;
        movedModifiedAt=moveRes.modifiedAt;
        if(item.vaultRecord?.storageRef){
          await deleteConvenienceHandle(item.vaultRecord.storageRef);
          await deleteConvenienceBlob(item.vaultRecord.storageRef);
        }
      }else{
        const file=await readSourceFileForRealMove(pending);
        const dataBase64=await blobToBase64(file);
        const moveRes=await bridge.moveFile({
          dataBase64,
          destDirPath:pending.destDirPath,
          fileName:item.name,
          overwrite,
        });
        destDesktopPath=moveRes.destFilePath;
        movedSize=moveRes.size;
        movedModifiedAt=moveRes.modifiedAt;
        await deleteSourceAfterRealMove(pending);
      }
    }else if(pending.destKind==='fsa'&&pending.destDirHandle){
      if(!overwrite){
        const conflict=await checkDeviceDirectoryEntryExists(pending.destDirHandle,item.name);
        if(conflict.exists){
          if(conflict.isDirectory){
            throw new Error('대상 폴더에 같은 이름의 하위 폴더가 있어 이동할 수 없어요.');
          }
          throw new Error('대상 폴더에 같은 이름의 파일이 이미 존재해요.');
        }
      }
      const file=await readSourceFileForRealMove(pending);
      const dstFileHandle=await pending.destDirHandle.getFileHandle(item.name,{create:true});
      const writable=await dstFileHandle.createWritable();
      await writable.write(file);
      await writable.close();
      movedSize=file.size;

      await deleteSourceAfterRealMove(pending);

      if(item.source==='vault'&&item.vaultRecord){
        newStorageRef=`moved-${item.vaultRecord.id}-${Date.now()}`;
        await saveConvenienceHandle(newStorageRef,dstFileHandle);
        newStorageKind='handle';
      }
    }else if(pending.destKind==='android'&&pending.destTreeUri){
      if(!overwrite){
        const conflict=await checkAndroidDeviceEntryExists(pending.destTreeUri,[],item.name);
        if(conflict.exists){
          if(conflict.isDirectory){
            throw new Error('대상 폴더에 같은 이름의 하위 폴더가 있어 이동할 수 없어요.');
          }
          throw new Error('대상 폴더에 같은 이름의 파일이 이미 존재해요.');
        }
      }
      const file=await readSourceFileForRealMove(pending);
      await writeFilesToAndroidDeviceDirectory(pending.destTreeUri,[],[file]);
      movedSize=file.size;
      await deleteSourceAfterRealMove(pending);
      newStorageKind='idb';
    }

    const {location:destLoc}=await upsertDestinationDeviceLocation({
      destKind:pending.destKind,
      destDirPath:pending.destDirPath,
      destTreeUri:pending.destTreeUri,
      destDirHandle:pending.destDirHandle,
      destDirName:pending.destDirName,
    });

    const regUpdate=applyMovedFileRegistrationUpdate({
      existingFiles:registeredFiles,
      movedItem:item,
      sourceLocationId:sourceLocation?.id,
      destLocationId:destLoc.id,
      destFolderPath:'',
      destFileName:item.name,
      destDesktopPath,
      destStorageKind:newStorageKind,
      destStorageRef:newStorageRef!==undefined?newStorageRef:(destDesktopPath?'':undefined),
      size:movedSize,
      modifiedAt:movedModifiedAt,
    });

    let latestFiles=registeredFiles;
    if(regUpdate.updated){
      latestFiles=await saveConvenienceFiles(regUpdate.nextFiles);
      setRegisteredFiles(latestFiles);
    }

    setNotice(`「${item.name}」을(를) 「${destLoc.name}」 폴더로 이동했어요.`);
    showLaunchToast(`[이동 완료] "${item.name}"을(를) "${destLoc.name}"(으)로 이동했습니다.`,'info');
    await refreshCurrentLocation({vaultFilesOverride:latestFiles,silentNotice:true});
  };

  const handleRequestRealFolderMove=async(item:ConvenienceBrowserItem)=>{
    if(busy||item.kind!=='file')return;
    if(item.source==='drive'&&item.mimeType.startsWith('application/vnd.google-apps.')){
      const msg='Google 문서·스프레드시트 등 온라인 전용 파일은 일반 폴더로 직접 이동할 수 없어요.';
      setNotice(msg);
      showLaunchToast(msg,'warn');
      return;
    }

    // 1. Electron Desktop: native OS folder dialog supporting C:, D:, external drives
    if(isElectronDesktopFilesRuntime()){
      setBusy(true);
      try {
        const bridge=window.cyberRabbitDesktop!.convenienceFiles!;
        const picked=await bridge.pickDirectory({title:`「${item.name}」 이동할 폴더 선택`});
        if(picked.canceled)return;

        const sourceKnownFilePath=
          item.desktopPath||(item.source==='vault'?item.vaultRecord?.desktopPath:undefined);
        if(sourceKnownFilePath){
          const parentDir=normalizeOsDirPath(extractParentOsDirPath(sourceKnownFilePath));
          if(parentDir&&parentDir===normalizeOsDirPath(picked.dirPath)){
            const sameMsg='이미 같은 폴더에 있는 파일이에요.';
            setNotice(sameMsg);
            showLaunchToast(sameMsg,'warn');
            return;
          }
        }

        const conflict=await bridge.checkConflict({
          destDirPath:picked.dirPath,
          fileName:item.name,
        });
        if(conflict.exists&&conflict.isDirectory){
          const dirMsg='대상 폴더에 같은 이름의 하위 폴더가 있어 이동할 수 없어요.';
          setNotice(dirMsg);
          showLaunchToast(dirMsg,'warn');
          return;
        }

        const pending:PendingRealFolderMove={
          item,
          sourceLocation:activeLocation,
          sourcePathSegments:pathStack.map(s=>s.name),
          destKind:'desktop',
          destDirPath:picked.dirPath,
          destDirName:picked.name||conflict.dirName||'선택한 폴더',
        };

        if(conflict.exists){
          setFormError('');
          setDialog({kind:'confirm-move-overwrite',pending});
          return;
        }

        await executeRealFolderMove(pending,false);
      }catch(error:any){
        setNotice(error?.message||'파일을 이동하지 못했어요.');
        showLaunchToast(error?.message||'파일을 이동하지 못했어요.','warn');
      }finally{
        setBusy(false);
      }
      return;
    }

    // 2. Android Native SAF folder picker
    if(isAndroidDeviceFolderRuntime()){
      setBusy(true);
      try {
        const picked=await pickAndroidDeviceFolder();
        if(picked.canceled||!picked.treeUri)return;

        if(item.source==='device'&&item.androidTreeUri===picked.treeUri&&pathStack.length===0){
          const sameMsg='이미 같은 폴더에 있는 파일이에요.';
          setNotice(sameMsg);
          showLaunchToast(sameMsg,'warn');
          return;
        }

        const conflict=await checkAndroidDeviceEntryExists(picked.treeUri,[],item.name);
        if(conflict.exists&&conflict.isDirectory){
          const dirMsg='대상 폴더에 같은 이름의 하위 폴더가 있어 이동할 수 없어요.';
          setNotice(dirMsg);
          showLaunchToast(dirMsg,'warn');
          return;
        }

        const pending:PendingRealFolderMove={
          item,
          sourceLocation:activeLocation,
          sourcePathSegments:pathStack.map(s=>s.name),
          destKind:'android',
          destTreeUri:picked.treeUri,
          destDirName:picked.name||'내부 폴더',
        };

        if(conflict.exists){
          setFormError('');
          setDialog({kind:'confirm-move-overwrite',pending});
          return;
        }

        await executeRealFolderMove(pending,false);
      }catch(error:any){
        setNotice(error?.message||'파일을 이동하지 못했어요.');
        showLaunchToast(error?.message||'파일을 이동하지 못했어요.','warn');
      }finally{
        setBusy(false);
      }
      return;
    }

    // 3. Chromium Browser File System Access API
    if(canUseNativeDirectoryPicker()){
      setBusy(true);
      try {
        const destHandle=await (window as any).showDirectoryPicker({mode:'readwrite'}) as FileSystemDirectoryHandle;
        const perm=await checkHandlePermission(destHandle,'readwrite',true);
        if(perm!=='granted'){
          throw new Error('선택한 폴더의 쓰기 권한이 허용되지 않았어요.');
        }

        if(activeLocation?.kind==='device'&&activeLocation.handleKey){
          const srcRoot=await getDeviceHandle(activeLocation);
          if(srcRoot){
            const srcDir=await resolveDeviceDirectory(srcRoot,pathStack.map(s=>s.name));
            if(typeof (srcDir as any).isSameEntry==='function'&&await (srcDir as any).isSameEntry(destHandle)){
              const sameMsg='이미 같은 폴더에 있는 파일이에요.';
              setNotice(sameMsg);
              showLaunchToast(sameMsg,'warn');
              return;
            }
          }
        }

        const conflict=await checkDeviceDirectoryEntryExists(destHandle,item.name);
        if(conflict.exists&&conflict.isDirectory){
          const dirMsg='대상 폴더에 같은 이름의 하위 폴더가 있어 이동할 수 없어요.';
          setNotice(dirMsg);
          showLaunchToast(dirMsg,'warn');
          return;
        }

        const pending:PendingRealFolderMove={
          item,
          sourceLocation:activeLocation,
          sourcePathSegments:pathStack.map(s=>s.name),
          destKind:'fsa',
          destDirHandle:destHandle,
          destDirName:destHandle.name||'선택한 폴더',
        };

        if(conflict.exists){
          setFormError('');
          setDialog({kind:'confirm-move-overwrite',pending});
          return;
        }

        await executeRealFolderMove(pending,false);
      }catch(error:any){
        if(error?.name==='AbortError')return;
        setNotice(error?.message||'파일을 이동하지 못했어요.');
        showLaunchToast(error?.message||'파일을 이동하지 못했어요.','warn');
      }finally{
        setBusy(false);
      }
      return;
    }

    // 4. Environment cannot open real OS folder picker -> explain honestly instead of faking internal-only move
    const unsupportedMsg=supportsDirectoryPicker()
      ? '보안상 현재 iframe 환경에서는 컴퓨터의 실제 폴더 선택 창을 열 수 없어요. 데스크톱 앱이나 독립 브라우저 창에서 이용해 주세요.'
      : '현재 브라우저에서는 컴퓨터의 실제 폴더 선택(File System Access API)을 지원하지 않아 실제 저장 위치로 이동할 수 없어요. 데스크톱 앱 또는 Chrome/Edge에서 이용해 주세요.';
    setNotice(unsupportedMsg);
    showLaunchToast(unsupportedMsg,'warn');
  };

  const editShortcut=(index:number)=>{
    const item=tablet[index]||DEFAULT_TABLET[index]||{name:`태블릿 ${index+1}`,target:''};
    const isOs=APP_TARGETS.some(a=>a.id===item.target);
    const classified=classifyShortcutTarget(item.target);
    setFormName(item.name);
    setFormTarget(classified.kind==='android-package'?classified.packageName:item.target);
    setShortcutMode(isOs?'os':'external');
    setNameTouched(false);
    setFormError('');
    setDialog({kind:'shortcut',index});
  };

  const openShortcut=async(item:Shortcut,index:number)=>{
    if(!item.target.trim()){editShortcut(index);return;}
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
      if(dialog.kind==='shortcut'){
        const trimmedTarget=formTarget.trim();
        if(!formName.trim()||!isValidShortcutTarget(trimmedTarget)){
          const classified=classifyShortcutTarget(trimmedTarget);
          throw new Error(classified.kind==='invalid'&&classified.reason?classified.reason:'이름과 유효한 패키지명(com.droiddeck.launcher 등)·딥링크·웹 주소를 입력해 주세요.');
        }
        const classified=classifyShortcutTarget(trimmedTarget);
        const normalizedTarget=classified.kind==='android-package'?classified.packageName:trimmedTarget;
        const list=[...tablet];
        list[dialog.index]={name:formName.trim(),target:normalizedTarget};
        const saved=await saveConvenienceShortcuts('tablet',list);
        setTablet(saved);
        const msg=`「${formName.trim()}」 태블릿 바로가기를 저장했어요.`;
        setNotice(msg);
        showLaunchToast(msg,'info');
        setDialog(null);
        return;
      }

      if(dialog.kind==='new-folder'&&activeLocation){
        const name=formName.trim();
        if(!name)throw new Error('새 폴더 이름을 입력해 주세요.');
        if(activeLocation.kind==='vault'||(activeLocation.kind==='device'&&!activeLocation.handleKey&&!activeLocation.treeUri&&!activeLocation.desktopPath)){
          const saved=await createVaultSubfolder(registeredFiles,activeLocation.id,pathStack.map(s=>s.name),name);
          setRegisteredFiles(saved);
          setNotice(`「${name}」 폴더를 만들었어요.`);
          setDialog(null);
          await refreshCurrentLocation({vaultFilesOverride:saved,silentNotice:true});
          return;
        }
        if(activeLocation.kind==='device'&&activeLocation.treeUri){
          await createAndroidDeviceSubfolder(activeLocation.treeUri,pathStack.map(s=>s.name),name);
          setNotice(`핸드폰 내부 폴더에 「${name}」을(를) 만들었어요.`);
          setDialog(null);
          await refreshCurrentLocation({silentNotice:true});
          return;
        }
        if(activeLocation.kind==='device'&&activeLocation.desktopPath&&isElectronDesktopFilesRuntime()){
          await window.cyberRabbitDesktop!.convenienceFiles!.createDirectory({
            rootDir:activeLocation.desktopPath,
            pathSegments:pathStack.map(s=>s.name),
            folderName:name,
          });
          setNotice(`기기 폴더에 「${name}」을(를) 만들었어요.`);
          setDialog(null);
          await refreshCurrentLocation({silentNotice:true});
          return;
        }
        if(activeLocation.kind==='device'){
          const handle=await getDeviceHandle(activeLocation);
          if(!handle)throw new Error('기기 폴더 접근 권한이 필요해요.');
          const perm=await checkHandlePermission(handle,'readwrite',true);
          if(perm!=='granted')throw new Error('기기 폴더 쓰기 권한이 필요해요.');
          await createDeviceSubfolder(handle,pathStack.map(s=>s.name),name);
          setNotice(`기기 폴더에 「${name}」을(를) 만들었어요.`);
          setDialog(null);
          await refreshCurrentLocation({silentNotice:true});
          return;
        }
        let token=await getAccessToken();
        if(!token){
          const session=await googleSignIn();
          token=session?.accessToken||null;
        }
        if(!token)throw new Error('Google Drive에 연결한 뒤 폴더를 만들 수 있어요.');
        const parentId=pathStack.length>0?pathStack[pathStack.length-1].id:(activeLocation.driveFolderId||'root');
        await createDriveFolder(token,parentId,name);
        setNotice(`Drive에 「${name}」 폴더를 만들었어요.`);
        setDialog(null);
        await refreshCurrentLocation({silentNotice:true});
        return;
      }

      if(dialog.kind==='rename-item'&&activeLocation){
        const newName=formName.trim();
        if(!newName)throw new Error('새 이름을 입력해 주세요.');
        const target=dialog.item;
        if(target.source==='vault'||(activeLocation.kind==='device'&&!activeLocation.handleKey&&!activeLocation.treeUri&&!activeLocation.desktopPath)){
          const saved=await renameVaultEntry(registeredFiles,target.refId,newName);
          setRegisteredFiles(saved);
          setNotice(`이름을 「${newName}」(으)로 변경했어요.`);
          setDialog(null);
          await refreshCurrentLocation({vaultFilesOverride:saved,silentNotice:true});
          return;
        }
        if(target.source==='device'&&activeLocation.treeUri){
          await renameAndroidDeviceEntry(activeLocation.treeUri,target.androidDocId||target.refId,newName);
          setNotice(`이름을 「${newName}」(으)로 변경했어요.`);
          setDialog(null);
          await refreshCurrentLocation({silentNotice:true});
          return;
        }
        if(target.source==='device'&&activeLocation.desktopPath&&isElectronDesktopFilesRuntime()){
          await window.cyberRabbitDesktop!.convenienceFiles!.renameEntry({
            rootDir:activeLocation.desktopPath,
            pathSegments:pathStack.map(s=>s.name),
            oldName:target.name,
            newName,
          });
          setNotice(`이름을 「${newName}」(으)로 변경했어요.`);
          setDialog(null);
          await refreshCurrentLocation({silentNotice:true});
          return;
        }
        if(target.source==='device'){
          const handle=await getDeviceHandle(activeLocation);
          if(!handle)throw new Error('기기 폴더 접근 권한이 필요해요.');
          const perm=await checkHandlePermission(handle,'readwrite',true);
          if(perm!=='granted')throw new Error('기기 폴더 쓰기 권한이 필요해요.');
          await renameDeviceEntry(handle,pathStack.map(s=>s.name),target,newName);
          setNotice(`이름을 「${newName}」(으)로 변경했어요.`);
          setDialog(null);
          await refreshCurrentLocation({silentNotice:true});
          return;
        }
        const token=await getAccessToken();
        if(!token)throw new Error('Google Drive 인증이 필요해요.');
        await renameDriveItem(token,target.refId,newName);
        setNotice(`Drive 항목 이름을 「${newName}」(으)로 변경했어요.`);
        setDialog(null);
        await refreshCurrentLocation({silentNotice:true});
        return;
      }

      if(dialog.kind==='confirm-move-overwrite'){
        await executeRealFolderMove(dialog.pending,true);
        setDialog(null);
        return;
      }

      if(dialog.kind==='delete-item'&&activeLocation){
        const target=dialog.item;
        if(target.source==='vault'||(activeLocation.kind==='device'&&!activeLocation.handleKey&&!activeLocation.treeUri&&!activeLocation.desktopPath)){
          const saved=await deleteVaultEntry(registeredFiles,target.refId);
          setRegisteredFiles(saved);
          setNotice(`「${target.name}」을(를) 삭제했어요.`);
          showLaunchToast(`[삭제 완료] "${target.name}"을(를) 삭제했습니다.`,'info');
          setDialog(null);
          await refreshCurrentLocation({vaultFilesOverride:saved,silentNotice:true});
          return;
        }
        if(target.source==='device'&&activeLocation.treeUri){
          await deleteAndroidDeviceEntry(activeLocation.treeUri,target.androidDocId||target.refId);
          setNotice(`핸드폰 내부 폴더에서 「${target.name}」을(를) 삭제했어요.`);
          showLaunchToast(`[삭제 완료] "${target.name}"을(를) 삭제했습니다.`,'info');
          setDialog(null);
          await refreshCurrentLocation({silentNotice:true});
          return;
        }
        if(target.source==='device'&&activeLocation.desktopPath&&isElectronDesktopFilesRuntime()){
          await window.cyberRabbitDesktop!.convenienceFiles!.deleteEntry({
            rootDir:activeLocation.desktopPath,
            pathSegments:pathStack.map(s=>s.name),
            entryName:target.name,
            isFolder:target.kind==='folder',
          });
          setNotice(`기기 폴더에서 「${target.name}」을(를) 삭제했어요.`);
          showLaunchToast(`[삭제 완료] "${target.name}"을(를) 삭제했습니다.`,'info');
          setDialog(null);
          await refreshCurrentLocation({silentNotice:true});
          return;
        }
        if(target.source==='device'){
          const handle=await getDeviceHandle(activeLocation);
          if(!handle)throw new Error('기기 폴더 접근 권한이 필요해요.');
          const perm=await checkHandlePermission(handle,'readwrite',true);
          if(perm!=='granted')throw new Error('기기 폴더 쓰기 권한이 필요해요.');
          await deleteDeviceEntry(handle,pathStack.map(s=>s.name),target.name,target.kind==='folder');
          setNotice(`기기 폴더에서 「${target.name}」을(를) 삭제했어요.`);
          showLaunchToast(`[삭제 완료] "${target.name}"을(를) 삭제했습니다.`,'info');
          setDialog(null);
          await refreshCurrentLocation({silentNotice:true});
          return;
        }
        const token=await getAccessToken();
        if(!token)throw new Error('Google Drive 인증이 필요해요.');
        await trashDriveItem(token,target.refId);
        setNotice(`「${target.name}」을(를) Google Drive 휴지통으로 이동했어요.`);
        showLaunchToast(`[휴지통 이동] "${target.name}"을(를) 이동했습니다.`,'info');
        setDialog(null);
        await refreshCurrentLocation({silentNotice:true});
        return;
      }

      if(dialog.kind==='remove-location'){
        const targetLoc=dialog.location;
        if(targetLoc.handleKey){
          await deleteConvenienceHandle(targetLoc.handleKey);
          deviceHandlesRef.current.delete(targetLoc.handleKey);
        }
        if(targetLoc.treeUri&&dropTarget?.treeUri!==targetLoc.treeUri){
          await releaseAndroidDeviceFolderPermission(targetLoc.treeUri);
        }
        const nextLocs=locations.filter(l=>l.id!==targetLoc.id);
        const saved=await saveConvenienceLocations(nextLocs);
        setLocations(saved);
        const fallbackId=saved[0]?.id||osFolderLocations[0]?.id||DEFAULT_VAULT_LOCATION_ID;
        setActiveLocationId(fallbackId);
        saveActiveLocationId(fallbackId);
        setPathStack([]);
        setNotice(`「${targetLoc.name}」 폴더 연결을 해제했어요.`);
        setDialog(null);
        return;
      }

      if(dialog.kind==='edit-schedule'){
        const nextTitle=formName.trim();
        if(!nextTitle){setFormError('일정 제목을 입력해 주세요.');return;}
        const nextDate=normalizeDateKey(formDate||dialog.entry.date);
        const nextTime=formTime.trim();
        const nowIso=new Date().toISOString();
        await upsertDiaryEntry({
          ...dialog.entry,
          date:nextDate,
          time:nextTime||undefined,
          title:nextTitle,
          category:'schedule',
          updatedAt:nowIso,
        });
        await updateOsDiarySchedule(dialog.entry.id,{
          title:nextTitle,
          date:nextDate,
          time:nextTime,
          updatedAt:nowIso,
        }).catch(()=>{});
        setSelected(nextDate);
        setNotice(`일정 「${nextTitle}」을(를) 수정했어요.`);
        setDialog(null);
        return;
      }

      if(dialog.kind==='delete-schedule'){
        await deleteDiaryEntry(dialog.entry.id);
        await deleteOsDiarySchedule(dialog.entry.id).catch(()=>{});
        setOsDiaryRecords(current=>current.filter(item=>item.id!==dialog.entry.id));
        setNotice(`일정 「${dialog.entry.title}」을(를) 삭제했어요.`);
        setDialog(null);
        return;
      }
    }catch(error:any){
      setFormError(error?.message||'작업을 완료하지 못했어요.');
    }finally{
      setBusy(false);
    }
  };

  const bottomClearance = 'calc(58px + env(safe-area-inset-bottom, 0px))';
  const maxWindowHeight = `calc(100dvh - 6px - ${bottomClearance})`;
  const fittedTop = `clamp(6px, ${state.position.y || 12}px, calc(100dvh - ${bottomClearance} - min(${state.size.height}px, ${maxWindowHeight})))`;
  const preferredLeft = state.position.x ? `${state.position.x}px` : 'max(6px, calc((100vw - 1180px) / 2))';
  const fittedLeft = `clamp(6px, ${preferredLeft}, calc(100vw - 6px - min(${state.size.width}px, 100vw - 12px)))`;
  const activeLocationLabel=activeLocation ? activeLocation.name : '등록 파일 보관함';
  const currentSubpathLabel=pathStack.length>0?` / ${pathStack.map(s=>s.name).join(' / ')}`:'';

  const handleDropZoneClick=()=>{
    if(!dropTarget){
      const msg='파일 드롭의 저장 위치를 먼저 지정해 주세요. 아래 「위치 지정」 버튼으로 폴더를 선택할 수 있어요.';
      setNotice(msg);
      showLaunchToast(msg,'warn');
      return;
    }
    dropInputRef.current?.click();
  };

  return <section ref={ref} data-window-id="convenience" data-feature-version="1116-FIX06" role="dialog" aria-label="다이어리" onPointerDownCapture={()=>bringToFront('convenience')} className="convenience-window conv-reference" style={{...drag.windowStyle,left:state.isMaximized?6:fittedLeft,top:state.isMaximized?6:fittedTop,width:state.isMaximized?'auto':state.size.width,height:state.isMaximized?'auto':state.size.height,maxWidth:state.isMaximized?'none':'calc(100vw - 12px)',maxHeight:state.isMaximized?'none':maxWindowHeight,right:state.isMaximized?6:undefined,bottom:state.isMaximized?bottomClearance:undefined,zIndex:getZIndex('convenience')}}>
    <style data-cyber-feature-style="convenience-v4">{CONVENIENCE_STYLES_V4}</style>
    <input
      ref={dropInputRef}
      type="file"
      multiple
      className="conv-sr-only"
      aria-label="파일 드롭 업로드 선택"
      onChange={e=>{
        const picked=Array.from(e.target.files||[]);
        e.target.value='';
        void handleDropZoneUpload(picked);
      }}
    />
    <input
      ref={dropDeviceFallbackInputRef}
      type="file"
      multiple
      {...({webkitdirectory:'',directory:''} as any)}
      className="conv-sr-only"
      aria-label="파일 드롭용 독립 기기 폴더 선택"
      onChange={handleDropDeviceFallbackSelected}
    />
    <input
      ref={designateInputRef}
      type="file"
      multiple
      className="conv-sr-only"
      aria-label="등록할 파일 선택"
      onChange={e=>{
        const picked=Array.from(e.target.files||[]);
        e.target.value='';
        void handleUploadFiles(picked,{forceVault:activeLocation?.kind!=='vault'});
      }}
    />
    <input
      ref={deviceFallbackInputRef}
      type="file"
      multiple
      {...({webkitdirectory:'',directory:''} as any)}
      className="conv-sr-only"
      aria-label="기기 폴더 선택"
      onChange={handleDeviceFallbackFilesSelected}
    />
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
    <header {...drag.titleBarProps} className={`conv-art-header ${drag.titleBarProps.className || ''}`}><img src="/assets/aistudio/Screenshot_20261116-182053_17554013.png" alt="" draggable={false}/><h1 className="conv-sr-only">다이어리 · Cyber Rabbit OS</h1><nav aria-label="다이어리 창 제어" data-no-drag="true" onPointerDown={e=>e.stopPropagation()} onMouseDown={e=>e.stopPropagation()} onTouchStart={e=>e.stopPropagation()}><CyberWindowControls windowId="convenience" windowLabel="다이어리"/></nav></header>
    <div className="conv-reference-body">
      <section className="conv-panel conv-tablet" aria-label="태블릿용 바로가기">
        <h2><Smartphone/> 태블릿용 바로가기</h2>
        <div className="conv-tablet-grid">
          {tablet.map((item,i)=>(
            <div className="conv-shortcut" key={i}>
              <button type="button" className="conv-shortcut-open" title={item.target?`${item.name} (${getShortcutSubtitle(item.target)})`:`${item.name} (앱 지정하기)`} onClick={()=>{void openShortcut(item,i);}}>
                {renderTabletShortcutIcon(item.target,i)}
                <strong>{item.name}</strong>
                <small className="conv-shortcut-sub">{getShortcutSubtitle(item.target)}</small>
              </button>
              <button type="button" className="conv-edit" aria-label={`${item.name} 편집`} onClick={()=>editShortcut(i)}>
                <Pencil/>
              </button>
            </div>
          ))}
        </div>
      </section>

      <section className="conv-panel conv-drop" aria-label="파일 드롭">
        <div
          role="button"
          tabIndex={0}
          className={`conv-drop-zone${isDragOver?' is-dragover':''}`}
          onClick={handleDropZoneClick}
          onKeyDown={e=>{if(e.key==='Enter'||e.key===' '){e.preventDefault();handleDropZoneClick();}}}
          onDragEnter={e=>{e.preventDefault();e.stopPropagation();setIsDragOver(true);}}
          onDragOver={e=>{e.preventDefault();e.stopPropagation();setIsDragOver(true);}}
          onDragLeave={e=>{e.preventDefault();e.stopPropagation();if(!e.currentTarget.contains(e.relatedTarget as Node|null))setIsDragOver(false);}}
          onDrop={e=>{
            e.preventDefault();
            e.stopPropagation();
            setIsDragOver(false);
            const dropped=Array.from(e.dataTransfer?.files||[]);
            void handleDropZoneUpload(dropped);
          }}
        >
          <UploadCloud className="conv-drop-icon" />
          <h3>파일 드롭</h3>
          <p>
            {dropTarget
              ? '여기에 파일을 드래그하거나 클릭하여 지정 위치로 바로 저장하세요.'
              : '아래에서 독립 저장 위치를 지정한 뒤 파일을 드롭하세요.'}
          </p>
        </div>

        <div className={`conv-drop-target-bar${dropTarget?'':' is-unset'}`}>
          <div className="conv-drop-target-head">
            <span>독립 저장 위치</span>
            <div className="conv-drop-target-btns">
              <button
                type="button"
                className="conv-drop-pick-btn"
                disabled={busy}
                title="파일 드롭 저장 위치 지정"
                onClick={()=>{void handlePickDropDeviceFolder();}}
              >
                <FolderOpen />
                <span>위치 지정</span>
              </button>
              {dropTarget&&(
                <button
                  type="button"
                  className="conv-drop-clear-btn"
                  disabled={busy}
                  title="파일 드롭 위치 지정 해제"
                  aria-label="파일 드롭 위치 지정 해제"
                  onClick={()=>{void handleClearDropTarget();}}
                >
                  <X />
                </button>
              )}
            </div>
          </div>
          <div
            className="conv-drop-target-name"
            title={dropTarget ? dropTarget.name : '위치 미지정'}
          >
            {dropTarget ? dropTarget.name : '위치 미지정'}
          </div>
        </div>
      </section>

      <div className="conv-diary-center">
      <section className="conv-panel conv-files" aria-label="저장한 파일 보기 & 관리">
        <div className="conv-files-head">
          <h2><Folder/> 저장한 파일 보기 &amp; 관리</h2>
          <button
            type="button"
            className={`conv-icon-btn${filesLoading?' is-spinning':''}`}
            aria-label="파일 목록 새로고침"
            disabled={filesLoading}
            onClick={()=>{void refreshCurrentLocation({silentNotice:false});}}
          >
            <RefreshCw />
          </button>
        </div>

        <div className="conv-file-actions">
          <button
            type="button"
            className={`conv-action-btn${driveAuth.hasValidToken?' is-connected':''}`}
            disabled={busy}
            onClick={()=>{void handleConnectDrive();}}
          >
            <Link2 />
            <span>{driveAuth.hasValidToken?'Drive 연결됨':'Drive 연결'}</span>
          </button>
          <button
            type="button"
            className="conv-action-btn"
            disabled={busy}
            title="기기 폴더를 선택해 목록을 보고 삭제·이동할 수 있어요"
            onClick={()=>{void handleConnectDeviceFolder();}}
          >
            <HardDrive />
            <span>기기 폴더</span>
          </button>
          <button
            type="button"
            className="conv-action-btn"
            disabled={busy}
            onClick={()=>{void handleDesignateFiles();}}
          >
            <FilePlus />
            <span>파일 등록하기</span>
          </button>
        </div>

        <p className="conv-file-hint">
          {driveAuth.hasValidToken&&driveAuth.account?.email
            ? `Drive 연결됨 (${driveAuth.account.email}) · 연결된 폴더와 등록된 파일을 확인하고 관리하세요.`
            : '기기 폴더 연결 또는 파일 등록으로 저장된 파일을 확인하고 관리할 수 있어요.'}
        </p>

        <div className="conv-dropdown-row">
          <div
            className="conv-location-name-bar"
            aria-label="현재 파일 보관 위치"
            title={activeLocation?activeLocation.name:'등록 파일 보관함'}
          >
            <span>{activeLocation?activeLocation.name:'등록 파일 보관함'}</span>
          </div>
          {activeLocation?.isOsFolder&&onOpenFolder&&(
            <button
              type="button"
              className="conv-icon-btn"
              title={`${activeLocation.name} 창 열기`}
              aria-label={`${activeLocation.name} 창 열기`}
              onClick={()=>onOpenFolder(activeLocation.id)}
            >
              <FolderOpen />
            </button>
          )}
          {activeLocation&&!activeLocation.isOsFolder&&activeLocation.id!==DEFAULT_VAULT_LOCATION_ID&&activeLocation.id!=='drive-root'&&(
            <button
              type="button"
              className="conv-icon-btn"
              title="선택한 폴더 연결 해제"
              aria-label="선택한 폴더 연결 해제"
              onClick={()=>setDialog({kind:'remove-location',location:activeLocation})}
            >
              <Trash2 />
            </button>
          )}
        </div>

        <div className="conv-file-subbar">
          <button
            type="button"
            className="conv-sub-btn"
            aria-label="상위 폴더로 이동"
            disabled={pathStack.length===0||filesLoading}
            onClick={()=>setPathStack(prev=>prev.slice(0,-1))}
          >
            <ArrowUp />
          </button>
          <button
            type="button"
            className="conv-sub-btn"
            disabled={busy||filesLoading||deviceNeedsPermission}
            onClick={openNewFolderDialog}
          >
            <span>새 폴더</span>
          </button>
          {deviceNeedsPermission&&activeLocation?.kind==='device'&&(
            <button
              type="button"
              className="conv-sub-btn is-accent"
              disabled={busy}
              onClick={()=>{void refreshCurrentLocation({requestPermission:true,silentNotice:false});}}
            >
              <span>권한 허용</span>
            </button>
          )}
        </div>

        {pathStack.length>0&&(
          <div className="conv-path-crumb" title={pathStack.map(s=>s.name).join(' / ')}>
            / {pathStack.map(s=>s.name).join(' / ')}
          </div>
        )}

        <div className="conv-file-table">
          <div className="conv-file-table-head">
            <span>파일명</span>
            <span>유형 / 수정일</span>
            <span>관리</span>
          </div>
          <div className="conv-file-table-body">
            {browserItems.length>0?(
              browserItems.map(item=>{
                const isLocalComputerFile=
                  item.kind==='file'&&
                  ((item.source==='device'&&
                    !item.androidTreeUri&&
                    Boolean(item.deviceHandle||item.desktopPath||activeLocation?.desktopPath))||
                    (item.source==='vault'&&
                      (item.vaultRecord?.storageKind==='handle'||Boolean(item.vaultRecord?.desktopPath))));
                return (
                <div
                  key={item.id}
                  className={`conv-file-row${highlightedItemId===item.id?' is-highlighted':''}`}
                >
                  <button
                    type="button"
                    className={`conv-file-name-btn${item.kind==='folder'?' is-folder':''}`}
                    title={item.name}
                    onClick={()=>{
                      const infoMsg = item.kind==='folder'
                        ? `[폴더 정보] 이름: ${item.name} (${formatFileTypeAndDate(item)})`
                        : `[파일 정보] 이름: ${item.name} | ${formatFileTypeAndDate(item)}`;
                      setNotice(infoMsg);
                      showLaunchToast(infoMsg,'info');
                    }}
                  >
                    {renderBrowserItemIcon(item)}
                    <span>{item.name}</span>
                  </button>
                  <span className="conv-file-meta" title={formatFileTypeAndDate(item)}>
                    {formatFileTypeAndDate(item)}
                  </span>
                  <div className="conv-file-row-actions">
                    {!isLocalComputerFile&&(
                      <button
                        type="button"
                        className="conv-row-btn"
                        title={item.kind==='folder'?'폴더 열기':item.source==='drive'?'Drive에서 열기':'파일 다운로드'}
                        aria-label={`${item.name} 열기`}
                        onClick={()=>{void handleOpenItem(item);}}
                      >
                        {item.kind==='folder'?<FolderOpen/>:item.source==='drive'?<ExternalLink/>:<Download/>}
                      </button>
                    )}
                    <button
                      type="button"
                      className="conv-row-btn"
                      title="이름 변경"
                      aria-label={`${item.name} 이름 변경`}
                      onClick={()=>openRenameDialog(item)}
                    >
                      <Pencil />
                    </button>
                    {item.kind==='file'&&(
                      <button
                        type="button"
                        className="conv-row-btn"
                        title="실제 폴더로 이동"
                        aria-label={`${item.name} 이동`}
                        onClick={()=>{void handleRequestRealFolderMove(item);}}
                      >
                        <FolderInput />
                      </button>
                    )}
                    <button
                      type="button"
                      className="conv-row-btn is-danger"
                      title={item.source==='drive'?'휴지통으로 이동':'삭제'}
                      aria-label={`${item.name} 삭제`}
                      onClick={()=>setDialog({kind:'delete-item',item})}
                    >
                      <Trash2 />
                    </button>
                  </div>
                </div>
                );
              })
            ):(
              <div className="conv-file-empty">
                <Folder />
                <strong>
                  {filesLoading
                    ? '파일 목록을 불러오는 중이에요…'
                    : deviceNeedsPermission
                      ? '기기 폴더 접근 권한이 필요해요.'
                      : '이 폴더에는 파일이 없어요.'}
                </strong>
                <small>
                  {deviceNeedsPermission
                    ? '「권한 허용」 또는 「기기 폴더」를 눌러 다시 선택해 주세요.'
                    : 'Drive 파일은 Google Drive에서 열 수 있고, 로컬 컴퓨터 파일은 바로 이동·관리할 수 있어요.'}
                </small>
              </div>
            )}
          </div>
        </div>
      </section>

      <OsDiaryRecords records={osDiaryRecords} selectedDate={selectedDateKey} onSave={saveOsDiaryRecord}/>
      </div>

      <section className="conv-panel conv-calendar" aria-label="월간 달력">
        <div className="conv-month">
          <div className="conv-month-nav">
            <button type="button" onClick={()=>moveMonth(-1)} aria-label="이전 달"><ChevronLeft/></button>
            <h2>{month.getFullYear()}년 {month.getMonth()+1}월</h2>
            <button type="button" onClick={()=>moveMonth(1)} aria-label="다음 달"><ChevronRight/></button>
          </div>
        </div>
        <div className="conv-days" ref={calendarGridRef}>
          {WEEK.map((d,i)=><b key={d} data-weekday={i}>{d}</b>)}
          {days.map((day,i)=>{
            if(!day)return <span key={i} aria-hidden="true"/>;
            const key=formatDateKey(month.getFullYear(),month.getMonth()+1,day);
            const summary=monthSummary[key];
            const dayEntries=monthEntriesByDate[key]||[];
            const cellDisplay=buildCalendarCellDisplay(dayEntries,calendarMaxSlots);
            return (
              <button
                type="button" key={i} data-weekday={i%7}
                aria-current={key===today?'date':undefined}
                aria-pressed={selectedDateKey===key}
                onClick={()=>setSelected(key)}
                aria-label={`${month.getFullYear()}년 ${month.getMonth()+1}월 ${day}일${summary?` (일정·기록 ${summary.total}건)`:''}`}
              >
                <span className="conv-day-num">{day}</span>
                {cellDisplay.visible.length>0&&(
                  <div className="conv-day-list" aria-hidden="true">
                    {cellDisplay.visible.map(entry=>(
                      <span
                        key={entry.id}
                        className={`conv-day-item${entry.completed?' is-done':''}`}
                        style={{'--entry-dot':DIARY_CATEGORY_META[entry.category].dotColor} as React.CSSProperties}
                        title={entry.time?`${entry.time} ${entry.title}`:entry.title}
                      >
                        {entry.title}
                      </span>
                    ))}
                    {cellDisplay.overflowCount>0&&(
                      <span className="conv-day-more">{cellDisplay.overflowLabel}</span>
                    )}
                  </div>
                )}
              </button>
            );
          })}
        </div>
        <div className="conv-calendar-preview" aria-label="선택한 날짜 일정 프리뷰">
          <div className="conv-preview-head">
            <strong>{selectedDateKey} ({selectedEntries.length}건)</strong>
          </div>
          {selectedEntries.length>0?<div className="conv-preview-list">{selectedEntries.map(entry=><div key={entry.id} className="conv-preview-item"><span className="conv-preview-dot" style={{backgroundColor:DIARY_CATEGORY_META[entry.category].dotColor}}/>{entry.time&&<span className="conv-preview-time">{entry.time}</span>}<span className={`conv-preview-title${entry.completed?' is-done':''}`}>{entry.title}</span>{entry.category==='schedule'&&<span className="conv-preview-actions"><button type="button" className="conv-row-btn" title="일정 수정" aria-label={`${entry.title} 일정 수정`} onClick={()=>{setFormName(entry.title);setFormDate(entry.date);setFormTime(entry.time||'');setFormError('');setDialog({kind:'edit-schedule',entry});}}><Pencil/></button><button type="button" className="conv-row-btn is-danger" title="일정 삭제" aria-label={`${entry.title} 일정 삭제`} onClick={()=>{setFormError('');setDialog({kind:'delete-schedule',entry});}}><Trash2/></button></span>}</div>)}</div>:<p className="conv-preview-empty">등록된 일정·다이어리가 없어요.</p>}
        </div>
      </section>
    </div>

    {launchToast&&(
      <div className={`conv-launch-toast${launchToast.tone==='warn'?' is-warn':''}`} role="status">
        <span>{launchToast.text}</span>
        <button type="button" aria-label="안내 닫기" onClick={()=>setLaunchToast(null)}><X/></button>
      </div>
    )}
    <footer className="conv-notice" role="status">{notice || (diaryLoadError ? '저장된 다이어리를 불러오지 못했어요. 창을 다시 열어 주세요.' : '다이어리 · 태블릿 바로가기 · 파일 드롭 & 관리 · 달력')}</footer>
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
            {dialog.kind==='shortcut'&&(
              <>
                <h2 id="conv-dialog-title">
                  태블릿 앱 바로가기 설정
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
                    설치된 앱 / 딥링크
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
                        placeholder="예: com.droiddeck.launcher, com.cyberrabbit.diary, youtube://"
                        required
                        onChange={e=>setFormTarget(e.target.value)}
                      />
                    </label>
                    {classifiedTarget?.kind==='android-package'&&(
                      <p className="conv-pkg-hint">
                        패키지 실행 대상: <b>{classifiedTarget.packageName}</b> (Android 일반·PC 모드 즉시 실행)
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
                      Android 태블릿(일반·PC 모드)에서 드로이드덱 등 설치된 앱을 새 창으로 바로 실행하며, 저장된 바로가기는 OS 업데이트 이후에도 유지됩니다.
                    </p>
                  </>
                )}
              </>
            )}

            {dialog.kind==='new-folder'&&(
              <>
                <h2 id="conv-dialog-title"><FolderPlus size={18}/> 새 폴더 만들기</h2>
                <label>
                  폴더 이름
                  <input
                    value={formName}
                    required
                    maxLength={120}
                    placeholder="새 폴더 이름 입력"
                    onChange={e=>setFormName(e.target.value)}
                  />
                </label>
                <p>현재 선택된 위치 ({activeLocationLabel}{currentSubpathLabel}) 안에 하위 폴더를 만들어요.</p>
              </>
            )}

            {dialog.kind==='rename-item'&&(
              <>
                <h2 id="conv-dialog-title"><Pencil size={18}/> 이름 변경</h2>
                <label>
                  새 이름
                  <input
                    value={formName}
                    required
                    maxLength={240}
                    onChange={e=>setFormName(e.target.value)}
                  />
                </label>
              </>
            )}

            {dialog.kind==='confirm-move-overwrite'&&(
              <>
                <h2 id="conv-dialog-title"><FolderInput size={18}/> 같은 이름의 파일이 이미 존재해요</h2>
                <p>
                  대상 폴더 「{dialog.pending.destDirName}」에 이미 <b>{dialog.pending.item.name}</b> 파일이 있어요.
                  기존 파일을 덮어쓰고 이동할까요? 취소를 누르면 원본 파일과 기존 등록 정보가 그대로 유지됩니다.
                </p>
              </>
            )}

            {dialog.kind==='delete-item'&&(
              <>
                <h2 id="conv-dialog-title"><Trash2 size={18}/> {dialog.item.source==='drive'?'휴지통으로 이동':'항목 삭제'}</h2>
                <p>
                  「{dialog.item.name}」을(를) {dialog.item.source==='drive'?'Google Drive 휴지통으로 이동할까요?':'삭제할까요? 이 작업은 되돌릴 수 없어요.'}
                </p>
              </>
            )}

            {dialog.kind==='remove-location'&&(
              <>
                <h2 id="conv-dialog-title"><Trash2 size={18}/> 폴더 등록 해제</h2>
                <p>
                  「{dialog.location.name}」 연결을 목록에서 해제할까요? 실제 기기나 Google Drive의 원본 파일은 삭제되지 않아요.
                </p>
              </>
            )}

            {dialog.kind==='edit-schedule'&&(
              <>
                <h2 id="conv-dialog-title"><Pencil size={18}/> 일정 수정</h2>
                <label>
                  날짜
                  <input
                    type="date"
                    required
                    min="1970-01-01"
                    max="9999-12-31"
                    value={formDate}
                    onChange={e=>setFormDate(e.target.value)}
                  />
                </label>
                <label>
                  시간 (선택)
                  <input
                    type="time"
                    value={formTime}
                    onChange={e=>setFormTime(e.target.value)}
                  />
                </label>
                <label>
                  일정 제목
                  <input
                    value={formName}
                    required
                    maxLength={120}
                    onChange={e=>setFormName(e.target.value)}
                  />
                </label>
              </>
            )}

            {dialog.kind==='delete-schedule'&&(
              <>
                <h2 id="conv-dialog-title"><Trash2 size={18}/> 일정 삭제</h2>
                <p>
                  「{dialog.entry.title}」 ({dialog.entry.date}) 일정을 삭제할까요? 연동된 다이어리에도 삭제 상태가 함께 반영됩니다.
                </p>
              </>
            )}

            {formError&&<p role="alert" className="conv-form-error">{formError}</p>}
            <div className="conv-dialog-actions">
              <button type="button" disabled={busy} onClick={()=>setDialog(null)}>취소</button>
              <button
                type="submit"
                disabled={busy}
                className={dialog.kind==='delete-item'||dialog.kind==='remove-location'||dialog.kind==='confirm-move-overwrite'||dialog.kind==='delete-schedule'?'is-danger':undefined}
              >
                {busy
                  ? '처리 중…'
                  : dialog.kind==='delete-item'
                    ? (dialog.item.source==='drive'?'휴지통 이동':'삭제')
                    : dialog.kind==='delete-schedule'
                      ? '일정 삭제'
                      : dialog.kind==='remove-location'
                        ? '등록 해제'
                        : dialog.kind==='confirm-move-overwrite'
                          ? '덮어쓰고 이동'
                          : '저장'}
              </button>
            </div>
          </form>
        </div>
      );
    })()}
    {!state.isMaximized&&!state.isPinned&&resize.resizeHandles}
  </section>;
}
