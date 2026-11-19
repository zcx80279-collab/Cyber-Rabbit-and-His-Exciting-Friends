import {OSIcon} from './OSIconV4';
import React, {useRef, useState, useEffect} from 'react';
import {Download, FolderOpen, Image as ImageIcon, KeyRound, RefreshCw, Save, Upload} from 'lucide-react';
import type {ZoneImages} from '../utils/idbStorage';
import {useWindowManager} from '../context/WindowManagerContext';
import {CyberFrameFooter, CyberFrameOrnaments, CyberWindowControls} from './CyberWindowFrame';
import {GeminiApiSettings} from './GeminiApiSettings';
import {StoredImage} from './StoredImage';
import { BackupList } from './BackupList';
import { GoogleDriveBackupPanel } from './GoogleDriveBackupPanelV4';
import {getPlatformDisplayLabel, type UpdateCheckResult, type UpdatePlatform} from '../utils/appUpdater';

const SETTINGS_STYLES_V4 = "/* Restored settings window, sharing the existing neon OS frame. */\n.cyber-settings-window {position:fixed;left:16px;top:12px;width:min(1024px,calc(100vw - 32px));height:min(680px,calc(100dvh - 76px));max-width:calc(100vw - 16px);max-height:calc(100dvh - 66px);min-width:min(340px,calc(100vw - 16px));min-height:min(300px,calc(100dvh - 66px));pointer-events:auto;z-index:60;}\n.cyber-settings-shell {height:100%;display:flex;flex-direction:column;padding:8px;min-height:0;overflow:hidden;background:#11091c;color:#ead8f6;border:1px solid #b16be0;border-radius:9px;--frame-accent:#e5a2ff;--frame-secondary:#80e5ee;}\n.cyber-settings-titlebar {display:flex;align-items:center;justify-content:space-between;gap:8px;position:relative;z-index:40;flex-shrink:0;}\n.cyber-settings-title {display:flex;align-items:center;gap:9px;min-width:0;color:var(--frame-accent);}\n.cyber-settings-window-controls {display:flex;align-items:center;gap:6px;flex-shrink:0;position:relative;z-index:48;}\n.cyber-settings-window-controls .cyber-window-control {display:flex;align-items:center;justify-content:center;}\n.cyber-settings-window-controls .cyber-window-save {width:auto;padding:0 10px;gap:5px;font:700 11px 'JetBrains Mono',monospace;color:#081611;background:#00ff9d;border-color:#7affcb;box-shadow:0 0 10px rgba(0,255,157,0.35);}\n.cyber-settings-window-controls .cyber-window-save:hover {background:#6effc7;color:#05100c;border-color:#ffffff;}\n.cyber-settings-window-controls .cyber-window-save:disabled {opacity:.45;cursor:default;}\n.cyber-settings-body {display:flex;flex:1;min-height:0;gap:10px;margin-top:10px;position:relative;z-index:1;container-type:inline-size;}\n.cyber-settings-navigation {width:148px;flex-shrink:0;display:flex;flex-direction:column;border-right:1px solid #b085cd33;padding:10px 10px 0 2px;gap:15px;}\n.cyber-settings-navigation>span {color:#9d80b3;font:8px monospace;letter-spacing:.1em;}\n.cyber-settings-navigation nav {display:flex;flex-direction:column;gap:6px;}\n.cyber-settings-navigation nav button {display:flex;align-items:center;gap:8px;border:1px solid #b085cd33;border-radius:7px 2px;background:#1b1027;color:#cbb4da;padding:10px 8px;font-size:11px;text-align:left;cursor:pointer;}\n.cyber-settings-navigation nav button:hover,.cyber-settings-navigation nav button[aria-current] {border-color:#e5a2ff;color:#f7d9ff;background:#3c1f4d;}\n.cyber-settings-navigation>small {margin-top:auto;color:#90729f;font:8px/1.8 monospace;padding:12px 0;}\n.cyber-settings-content {flex:1;min-width:0;min-height:0;overflow-y:auto;padding:2px 8px 8px 2px;scroll-behavior:auto;}\n.cyber-settings-card {border:1px solid #b085cd55;border-radius:9px 3px;background:#140d20;padding:14px;margin-bottom:12px;scroll-margin-top:4px;color:#e4d4ee;}\n.cyber-settings-card>header {display:flex;align-items:center;gap:8px;border-bottom:1px solid #b085cd33;padding-bottom:9px;margin-bottom:10px;color:#e5a2ff;}\n.cyber-settings-card h3 {font-size:13px;font-weight:700;}\n.cyber-settings-card>header small {margin-left:auto;font:8px monospace;color:#a28bb4;}\n.cyber-settings-card>p {font-size:11px;line-height:1.8;color:#b39bc6;margin:9px 0;}\n.cyber-settings-actions {display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:7px;}\n.cyber-settings-actions button {display:flex;align-items:center;justify-content:center;gap:6px;min-height:34px;padding:7px 9px;border:1px solid #b085cd66;border-radius:5px;background:#241532;color:#ecd6f5;font-size:11px;cursor:pointer;overflow-wrap:anywhere;}\n.cyber-settings-actions button:hover {background:#3c224e;border-color:#e5a2ff;}\n.cyber-settings-actions button:disabled {opacity:.4;cursor:default;}\n.cyber-settings-actions .cyber-settings-primary {background:#50305e;border-color:#e5a2ff;color:#fff0ff;}\n.cyber-settings-toggle {display:flex;align-items:center;justify-content:space-between;gap:10px;border-top:1px solid #b085cd33;padding-top:10px;margin-top:12px;font-size:11px;cursor:pointer;}\n.cyber-settings-toggle input {width:17px;height:17px;accent-color:#e5a2ff;}\n.cyber-settings-shortcut-only {display:flex;align-items:center;gap:8px;flex-wrap:wrap;border-top:1px solid #b085cd33;padding-top:10px;margin-top:12px;font-size:11px;color:#d9b6eb;}\n.cyber-settings-shortcut-only kbd {padding:2px 7px;border:1px solid #00ff9d80;border-radius:4px;background:#0a1c15;color:#00ff9d;font:700 10px 'JetBrains Mono',monospace;}\n.cyber-settings-shortcut-only small {color:#a48bb9;font-size:10px;}\n.cyber-settings-notice {position:relative;z-index:2;padding:9px 11px;margin-bottom:10px;border:1px solid #80e5ee70;border-radius:5px;background:#172532;color:#b8ecf1;font-size:11px;line-height:1.7;white-space:pre-wrap;}\n.cyber-settings-image-grid {display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:10px;}\n.cyber-settings-image-grid article {min-width:0;border:1px solid #b085cd33;padding:8px;border-radius:5px;background:#0e0917;}\n.cyber-settings-image-grid h4 {display:flex;justify-content:space-between;gap:5px;font-size:11px;margin-bottom:7px;}\n.cyber-settings-image-grid h4 small {font-size:9px;color:#9a82ae;}\n.cyber-settings-image-preview {height:110px;display:flex;align-items:center;justify-content:center;border:1px solid #b085cd33;border-radius:4px;overflow:hidden;background:#090610;color:#997ea9;font-size:10px;margin-bottom:8px;}\n.cyber-settings-image-preview img,.cyber-settings-image-preview video {width:100%;height:100%;object-fit:cover;}\n.cyber-settings-image-grid .cyber-settings-actions {grid-template-columns:minmax(0,1fr);}\n.cyber-settings-content .ai-api-panel {width:100%;max-width:none;border:0;padding:0;background:transparent;}\n.cyber-settings-content .ai-api-panel>header {display:none;}\n.cyber-settings-version-grid {display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:8px;margin-bottom:10px;}\n.cyber-settings-version-item {border:1px solid #b085cd33;border-radius:5px;background:#0e0917;padding:8px 10px;display:flex;flex-direction:column;gap:3px;min-width:0;}\n.cyber-settings-version-item span {font-size:10px;color:#9c84b2;}\n.cyber-settings-version-item strong {font-size:12px;color:#f5e9ff;font-family:'JetBrains Mono',monospace;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;}\n.cyber-settings-update-status {margin-top:9px;padding:8px 10px;border:1px solid #80e5ee55;border-radius:5px;background:#101c2a;color:#c3f2f8;font-size:11px;line-height:1.55;}\n.cyber-settings-content-footer {font:8px monospace;color:#987aab;text-align:center;padding:8px;}\n.cyber-settings-window :focus-visible {outline:2px solid #80e5ee;outline-offset:2px;}\n@container (max-width:600px) {\n .cyber-settings-navigation {width:98px;padding-right:7px;}\n .cyber-settings-navigation nav button {font-size:10px;padding:9px 5px;gap:4px;}\n .cyber-settings-navigation>span {font-size:7px;}\n .cyber-settings-image-grid,.cyber-settings-version-grid {grid-template-columns:minmax(0,1fr);}\n .cyber-settings-card {padding:10px;}\n .cyber-settings-card>header small {display:none;}\n}\n@container (max-width:400px) {\n .cyber-settings-body {gap:6px;}\n .cyber-settings-actions {grid-template-columns:minmax(0,1fr);}\n .cyber-settings-navigation {width:86px;}\n}\n.cyber-settings-card[data-active=\"true\"] > header {\n  border-bottom: 1px solid #00ff9d;\n  box-shadow: 0 4px 10px -5px rgba(0, 255, 157, 0.4);\n  transition: all 0.3s ease;\n}\n.cyber-settings-title>.os-icon-glyph{width:40px;height:40px;}\n";

interface SettingsModalProps {
  isOpen: boolean;
  isFocused: boolean;
  onClose: () => void;
  windowRef: React.RefObject<HTMLDivElement | null>;
  titleBarProps: React.HTMLAttributes<HTMLDivElement>;
  windowStyle: React.CSSProperties;
  resizeHandles: React.ReactNode;
  autoSaveEnabled: boolean;
  setAutoSaveEnabled: React.Dispatch<React.SetStateAction<boolean>>;
  onRestore: (handle: FileSystemFileHandle) => void;
  createBackupBlob?: () => Promise<Blob>;
  onRestoreBlob?: (blob: Blob) => Promise<boolean | void>;
  backupBusy: boolean;
  backupDirectoryHandle: FileSystemDirectoryHandle | null;
  handleDirectSave: () => void | Promise<void>;
  handleManualExport: () => void | Promise<void>;
  onSyncCalendarFile?: (file: File) => void;
  importInputRef: React.RefObject<HTMLInputElement | null>;
  mainDisplayImage: string;
  zoneImages: ZoneImages;
  triggerZoneUpload: (zone: keyof ZoneImages) => void;
  clearZoneImage: (zone: keyof ZoneImages) => void;
  settingsNotice: string | null;
  isMaximized: boolean;
  bringToFront: () => void;
  appVersion: string;
  updatePlatform: UpdatePlatform;
  updateChecking: boolean;
  updateStatusText: string;
  availableUpdate: UpdateCheckResult | null;
  onCheckUpdate: () => void | Promise<void>;
  onOpenUpdateModal: () => void;
}

const SECTIONS = [
  {id: 'backup', label: '저장 · 백업', icon: Save},
  {id: 'images', label: '화면 이미지', icon: ImageIcon},
  {id: 'api', label: 'Gemini API', icon: KeyRound},
  {id: 'update', label: '버전 · 업데이트', icon: RefreshCw},
] as const;

/** Streamlined settings window focusing on backup/save, images, and API connection. */
export function CyberRabbitSettingsModal(props: SettingsModalProps) {
  const {windows} = useWindowManager();
  const contentRef = useRef<HTMLDivElement>(null);
  const calendarFileInputRef = useRef<HTMLInputElement>(null);
  const [selected, setSelected] = useState<string>('backup');
  const [localNotice, setLocalNotice] = useState(props.settingsNotice || '');
  useEffect(() => { setLocalNotice(props.settingsNotice || ''); }, [props.settingsNotice]);

  useEffect(() => {
    const observer = new IntersectionObserver(
      (entries) => {
        entries.forEach((entry) => {
          if (entry.isIntersecting) {
            setSelected(entry.target.getAttribute('data-settings-section') || '');
          }
        });
      },
      {
        root: null,
        rootMargin: '-20% 0px -50% 0px',
        threshold: 0,
      }
    );

    const sections = contentRef.current?.querySelectorAll('[data-settings-section]');
    sections?.forEach((section) => observer.observe(section));

    return () => observer.disconnect();
  }, []);

  if (!props.isOpen || windows.settings?.isMinimized) return null;

  const jump = (id: string) => {
    setSelected(id);
    contentRef.current?.querySelector(`[data-settings-section="${id}"]`)?.scrollIntoView?.({behavior: 'smooth', block: 'start'});
  };
  const setAutoSave = (enabled: boolean) => {
    try {
      localStorage.setItem('omnis_autosave', String(enabled));
      props.setAutoSaveEnabled(enabled);
      setLocalNotice(enabled ? '브라우저 내부 자동 저장을 켰어요.' : '브라우저 내부 자동 저장을 껐어요. 작업 후 저장 버튼을 눌러 주세요.');
    } catch {setLocalNotice('자동 저장 설정을 기록하지 못했어요. 브라우저 저장 공간을 확인해 주세요.');}
  };
  const windowStyle: React.CSSProperties = {
    ...props.windowStyle,
    ...(props.isMaximized ? {position: 'fixed', left: 6, top: 6, right: 6, bottom: 'calc(56px + env(safe-area-inset-bottom, 0px))', width: 'auto', height: 'auto', maxWidth: 'none', maxHeight: 'none'} : {}),
  };
  return <div ref={props.windowRef} data-window-id="settings" data-feature-version="1116-FIX06" className="cyber-settings-window" style={windowStyle} onPointerDownCapture={props.bringToFront} aria-label="환경설정 창">
    <style data-cyber-feature-style="settings-v4">{SETTINGS_STYLES_V4}</style>
    <div className="cyber-window-shell cyber-settings-shell" data-frame="settings" data-focused={props.isFocused}>
      <CyberFrameOrnaments kind="dashboard"/>
      <div {...props.titleBarProps} className={`cyber-window-titlebar cyber-settings-titlebar ${props.titleBarProps.className || ''}`}>
        <div className="cyber-settings-title"><OSIcon kind="settings"/><div><div className="cyber-window-eyebrow">OMNIS_CORE <span>// SYSTEM SETTINGS</span></div><h2 className="cyber-window-name">환경설정</h2></div></div>
        <CyberWindowControls windowId="settings" windowLabel="환경설정" onClose={props.onClose} className="cyber-settings-window-controls" />
      </div>
      <div className="cyber-settings-body">
        <aside className="cyber-settings-navigation"><span>SYSTEM CONTROL</span><nav aria-label="환경설정 메뉴">{SECTIONS.map(({id, label, icon: Icon}) => <button key={id} type="button" aria-current={selected === id ? 'location' : undefined} onClick={() => jump(id)}><Icon size={16}/><span>{label}</span></button>)}</nav><small>CYBER RABBIT OS<br/>v{props.appVersion}</small></aside>
        <div ref={contentRef} className="cyber-settings-content cyber-themed-content">
          {localNotice && <p className="cyber-settings-notice" role="status">{localNotice}</p>}

          <section data-settings-section="backup" data-active={selected === 'backup'} className="cyber-settings-card">
            <header><Save size={18}/><h3>저장 · 백업</h3><small>DATA MANAGEMENT</small></header>
            <p>현재 원고와 아카이브, 사진, 폴더 구성을 저장하고 불러옵니다.</p>
            <div className="cyber-settings-actions">
              <button type="button" className="cyber-settings-primary" disabled={props.backupBusy} aria-busy={props.backupBusy} onClick={props.handleDirectSave}><Save size={15}/>{props.backupBusy ? '저장 처리 중…' : '즉시 저장'}</button>
              <button type="button" disabled={props.backupBusy} onClick={() => calendarFileInputRef.current?.click()}><FolderOpen size={15}/>달력 연동 파일 지정(JSON 선택)</button>
              <input ref={calendarFileInputRef} type="file" accept=".json,application/json" style={{display:'none'}} aria-hidden="true" onChange={(e) => { const file = e.target.files?.[0]; if (file && props.onSyncCalendarFile) { props.onSyncCalendarFile(file); } e.currentTarget.value = ''; }} />
              <button type="button" disabled={props.backupBusy} onClick={props.handleManualExport}><Download size={15}/>수동 백업 EXPORT</button>
              <button type="button" disabled={props.backupBusy} onClick={() => props.importInputRef.current?.click()}><Upload size={15}/>RESTORE_DATA</button>
            </div>
            <label className="cyber-settings-toggle"><span>브라우저 내부 자동 저장</span><input type="checkbox" aria-label="브라우저 내부 자동 저장" checked={props.autoSaveEnabled} onChange={e => setAutoSave(e.target.checked)}/></label>
            <div className="cyber-settings-shortcut-only"><span>단축키</span><kbd>Ctrl / ⌘ + S</kbd><small>현재 상태 즉시 저장</small></div>
            <BackupList directoryHandle={props.backupDirectoryHandle} onRestore={props.onRestore} />
            <GoogleDriveBackupPanel
              disabled={props.backupBusy}
              createBackupBlob={props.createBackupBlob}
              onRestoreBlob={props.onRestoreBlob}
              onNotice={setLocalNotice}
            />
          </section>
          <section data-settings-section="images" data-active={selected === 'images'} className="cyber-settings-card">
            <header><ImageIcon size={18}/><h3>메인 화면 · 전체 배경 이미지</h3></header>
            <div className="cyber-settings-image-grid">{([{key: 'main', label: '메인 화면', src: props.mainDisplayImage, custom: !!props.zoneImages.main}, {key: 'background', label: '전체 배경', src: props.zoneImages.background, custom: !!props.zoneImages.background}] as const).map(slot => <article key={slot.key}>
              <h4>{slot.label}<small>{slot.custom ? '사용자 이미지' : '기본 이미지'}</small></h4>
              <div className="cyber-settings-image-preview">{slot.src ? /^(data:video)|\.(mp4|webm)(\?|$)/i.test(slot.src) ? <video src={slot.src} muted playsInline controls preload="metadata" aria-label={`${slot.label} 영상 미리보기`}/> : <StoredImage src={slot.src} alt={`${slot.label} 미리보기`}/> : <span>기본 배경 사용 중</span>}</div>
              <div className="cyber-settings-actions"><button type="button" aria-label={`${slot.label} 이미지 선택`} onClick={() => props.triggerZoneUpload(slot.key)}><Upload size={14}/>이미지 / 영상 선택</button><button type="button" aria-label={`${slot.label} 이미지 삭제`} disabled={!slot.custom} onClick={() => props.clearZoneImage(slot.key)}>기본값 복원</button></div>
            </article>)}</div>
          </section>
          <section data-settings-section="api" data-active={selected === 'api'} className="cyber-settings-card"><header><KeyRound size={18}/><h3>AI 연결</h3></header><GeminiApiSettings inline/></section>
          <section data-settings-section="update" data-active={selected === 'update'} className="cyber-settings-card">
            <header><RefreshCw size={18}/><h3>앱 버전 · 자동 업데이트</h3><small>AUTO UPDATE</small></header>
            <p>GitHub 저장소(zcx80279-collab/Magic-Rabbit)의 최신 릴리스를 확인해 기기 환경에 맞는 업데이트를 진행합니다.</p>
            <div className="cyber-settings-version-grid">
              <div className="cyber-settings-version-item"><span>현재 설치 버전</span><strong>v{props.appVersion}</strong></div>
              <div className="cyber-settings-version-item"><span>실행 환경</span><strong>{getPlatformDisplayLabel(props.updatePlatform)}</strong></div>
              <div className="cyber-settings-version-item"><span>릴리스 채널</span><strong>Magic-Rabbit</strong></div>
            </div>
            <div className="cyber-settings-actions">
              <button type="button" className="cyber-settings-primary" disabled={props.updateChecking} aria-busy={props.updateChecking} onClick={props.onCheckUpdate}>
                <RefreshCw size={15} className={props.updateChecking ? 'animate-spin' : ''}/>{props.updateChecking ? '최신 버전 확인 중…' : '업데이트 확인'}
              </button>
              {props.availableUpdate?.status === 'update-available' && props.availableUpdate.release && (
                <button type="button" onClick={props.onOpenUpdateModal}>
                  <Download size={15}/>새 버전 v{props.availableUpdate.release.version} 받기
                </button>
              )}
            </div>
            {props.updateStatusText && <div className="cyber-settings-update-status" role="status">{props.updateStatusText}</div>}
          </section>
          <footer className="cyber-settings-content-footer">CYBER RABBIT OS · v{props.appVersion}</footer>
        </div>
      </div>
      <CyberFrameFooter kind="dashboard"/>
    </div>
    {props.resizeHandles}
  </div>;
}
