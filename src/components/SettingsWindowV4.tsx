import {OSIcon} from './OSIconV4';
import React, {useRef, useState, useEffect} from 'react';
import {ArrowUpRight, Database, Download, FolderOpen, Image as ImageIcon, KeyRound, LockKeyhole, Maximize2, Minimize2, Minus, Pin, Settings, UnlockKeyhole, Upload, X} from 'lucide-react';
import type {ZoneImages, FolderType} from '../utils/idbStorage';
import {useWindowManager} from '../context/WindowManagerContext';
import {CyberFrameFooter, CyberFrameOrnaments} from './CyberWindowFrame';
import {GeminiApiSettings} from './GeminiApiSettings';
import {DropDirectorySettings} from './DesktopTools';
import {StorageCleanerControl} from './StorageCleanerControl';
import {StoredImage} from './StoredImage';

interface SettingsModalProps {
  isOpen: boolean;
  isFocused: boolean;
  onClose: () => void;
  windowRef: React.RefObject<HTMLDivElement | null>;
  titleBarProps: React.HTMLAttributes<HTMLDivElement>;
  windowStyle: React.CSSProperties;
  resizeHandles: React.ReactNode;
  playCyberBlip: (frequency?: number, duration?: number) => void;
  folders: Array<{id: string; name: string; category: string; type: FolderType}>;
  backupBusy: boolean;
  handleExportFolders: () => void;
  folderImportInputRef: React.RefObject<HTMLInputElement | null>;
  handleImportFolders: React.ChangeEventHandler<HTMLInputElement>;
  mainDisplayImage: string;
  zoneImages: ZoneImages;
  triggerZoneUpload: (zone: keyof ZoneImages) => void;
  clearZoneImage: (zone: keyof ZoneImages) => void;
  settingsNotice: string | null;
  isMaximized: boolean;
  isPinned: boolean;
  isAspectRatioLocked: boolean;
  toggleAspectRatioLock: () => void;
  togglePinWindow: () => void;
  minimizeWindow: () => void;
  toggleMaximizeWindow: () => void;
  bringToFront: () => void;
  openFolder: (id: string) => void;
}

const SECTIONS = [
  {id: 'images', label: '화면 이미지', icon: ImageIcon},
  {id: 'api', label: 'Gemini API', icon: KeyRound},
  {id: 'drop', label: '드롭 파일', icon: FolderOpen},
  {id: 'storage', label: '저장 공간', icon: Database},
  {id: 'folders', label: '폴더 · 단축키', icon: Settings},
] as const;

/** Restores the settings component referenced by App, using its existing handlers. */
export function CyberRabbitSettingsModal(props: SettingsModalProps) {
  const {windows} = useWindowManager();
  const contentRef = useRef<HTMLDivElement>(null);
  const [selected, setSelected] = useState<string>('images');
  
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
        root: null, // Viewport
        rootMargin: '-20% 0px -50% 0px', // Trigger when section hits middle of screen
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
  const windowStyle: React.CSSProperties = {
    ...props.windowStyle,
    ...(props.isMaximized ? {left: 8, top: 8, right: 8, bottom: 58, width: 'auto', height: 'auto'} : {}),
  };
  return <div ref={props.windowRef} data-window-id="settings" data-feature-version="1116-FIX06" className="cyber-settings-window" style={windowStyle} onPointerDownCapture={props.bringToFront} aria-label="환경설정 창">
    <div className="cyber-window-shell cyber-settings-shell" data-frame="settings" data-focused={props.isFocused}>
      <CyberFrameOrnaments kind="dashboard"/>
      <div {...props.titleBarProps} className={`cyber-window-titlebar cyber-settings-titlebar ${props.titleBarProps.className || ''}`}>
        <div className="cyber-settings-title"><OSIcon kind="settings"/><div><div className="cyber-window-eyebrow">OMNIS_CORE <span>// SYSTEM SETTINGS</span></div><h2 className="cyber-window-name">환경설정</h2></div></div>
        <div className="cyber-settings-window-controls" data-no-drag="true" onPointerDown={e => e.stopPropagation()} onMouseDown={e => e.stopPropagation()} onTouchStart={e => e.stopPropagation()} onDoubleClick={e => e.stopPropagation()}>
          <button type="button" className="cyber-window-control" title="창 비율 고정" aria-label="설정 창 비율 고정" aria-pressed={props.isAspectRatioLocked} onClick={props.toggleAspectRatioLock}>{props.isAspectRatioLocked ? <LockKeyhole size={14}/> : <UnlockKeyhole size={14}/>}</button>
          <button type="button" className="cyber-window-control cyber-window-pin" title="창 위치 고정" aria-label="설정 창 위치 고정" aria-pressed={props.isPinned} onClick={props.togglePinWindow}><Pin size={14}/></button>
          <button type="button" className="cyber-window-control" title="설정 창 최소화" aria-label="설정 창 최소화" onClick={props.minimizeWindow}><Minus size={16}/></button>
          <button type="button" className="cyber-window-control" title={props.isMaximized ? '설정 창 크기 복원' : '설정 창 최대화'} aria-label={props.isMaximized ? '설정 창 크기 복원' : '설정 창 최대화'} onClick={props.toggleMaximizeWindow}>{props.isMaximized ? <Minimize2 size={15}/> : <Maximize2 size={15}/>}</button>
          <button type="button" className="cyber-window-control cyber-window-close" title="환경설정 닫기" aria-label="환경설정 닫기" onClick={props.onClose}><X size={17}/></button>
        </div>
      </div>
      <div className="cyber-settings-body">
            <aside className="cyber-settings-navigation"><span>SYSTEM CONTROL</span><nav aria-label="환경설정 메뉴">{SECTIONS.map(({id, label, icon: Icon}) => <button key={id} type="button" aria-current={selected === id ? 'location' : undefined} onClick={() => jump(id)}><Icon size={16}/><span>{label}</span></button>)}</nav><small>CYBER RABBIT OS<br/>SETTINGS · 1116 FIX 06</small></aside>
        <div ref={contentRef} className="cyber-settings-content cyber-themed-content">
          {props.settingsNotice && <p className="cyber-settings-notice" role="status">{props.settingsNotice}</p>}
          <section data-settings-section="images" data-active={selected === 'images'} className="cyber-settings-card">
            <header><ImageIcon size={18}/><h3>메인 화면 · 전체 배경 이미지</h3></header>
            <div className="cyber-settings-image-grid">{([{key: 'main', label: '메인 화면', src: props.mainDisplayImage, custom: !!props.zoneImages.main}, {key: 'background', label: '전체 배경', src: props.zoneImages.background, custom: !!props.zoneImages.background}] as const).map(slot => <article key={slot.key}>
              <h4>{slot.label}<small>{slot.custom ? '사용자 이미지' : '기본 이미지'}</small></h4>
              <div className="cyber-settings-image-preview">{slot.src ? /^(data:video)|\.(mp4|webm)(\?|$)/i.test(slot.src) ? <video src={slot.src} muted playsInline controls preload="metadata" aria-label={`${slot.label} 영상 미리보기`}/> : <StoredImage src={slot.src} alt={`${slot.label} 미리보기`}/> : <span>기본 배경 사용 중</span>}</div>
              <div className="cyber-settings-actions"><button type="button" aria-label={`${slot.label} 이미지 선택`} onClick={() => props.triggerZoneUpload(slot.key)}><Upload size={14}/>이미지 / 영상 선택</button><button type="button" aria-label={`${slot.label} 이미지 삭제`} disabled={!slot.custom} onClick={() => props.clearZoneImage(slot.key)}>기본값 복원</button></div>
            </article>)}</div>
          </section>
          <section data-settings-section="api" data-active={selected === 'api'} className="cyber-settings-card"><header><KeyRound size={18}/><h3>AI 연결</h3></header><GeminiApiSettings inline/></section>
          <section data-settings-section="drop" data-active={selected === 'drop'} className="cyber-settings-card"><header><FolderOpen size={18}/><h3>서브보드 파일 드롭</h3></header><DropDirectorySettings/></section>
          <section data-settings-section="storage" data-active={selected === 'storage'} className="cyber-settings-card"><header><Database size={18}/><h3>저장 공간 관리</h3></header><StorageCleanerControl onPlaySound={props.playCyberBlip}/></section>
          <section data-settings-section="folders" data-active={selected === 'folders'} className="cyber-settings-card"><header><FolderOpen size={18}/><h3>폴더 구조 · 단축키</h3><small>{props.folders.length} FOLDERS</small></header>
            <div className="cyber-settings-actions"><button type="button" disabled={props.backupBusy} onClick={props.handleExportFolders}><Download size={15}/>폴더 구조 내보내기</button><button type="button" disabled={props.backupBusy} onClick={() => props.folderImportInputRef.current?.click()}><Upload size={15}/>폴더 구조 가져오기</button></div>
            <input type="file" ref={props.folderImportInputRef} onChange={props.handleImportFolders} accept=".json,application/json" hidden aria-label="폴더 구조 JSON 파일"/>
            <p>폴더 구조 공유에는 원고나 사진을 포함하지 않습니다.</p>
            <div className="cyber-settings-folder-list">{props.folders.map(folder => <button type="button" key={folder.id} onClick={() => props.openFolder(folder.id)}><FolderOpen size={14}/><span>{folder.name}</span><ArrowUpRight size={13}/></button>)}</div>
            <dl className="cyber-settings-shortcuts"><div><dt>Ctrl + S</dt><dd>현재 작업 빠른 저장</dd></div><div><dt>Esc</dt><dd>활성 창 닫기</dd></div><div><dt>Alt + Tab</dt><dd>창 전환 (PC와 동일한 기능)</dd></div></dl>
          </section>
          <footer className="cyber-settings-content-footer">CYBER RABBIT OS · SYSTEM SETTINGS</footer>
        </div>
      </div>
      <CyberFrameFooter kind="dashboard"/>
    </div>
    {!props.isPinned && props.resizeHandles}
  </div>;
}
