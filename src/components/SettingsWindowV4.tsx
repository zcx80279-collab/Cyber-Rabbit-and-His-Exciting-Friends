import {SharedStoragePage} from './SharedStoragePage';
import {OSIcon} from './OSIconV4';
import React, {useRef, useState, useEffect} from 'react';
import {ArrowLeft, Download, HardDrive, Image as ImageIcon, KeyRound, Link2, RefreshCw, Sparkles, Upload} from 'lucide-react';
import type {ZoneImages} from '../utils/idbStorage';
import {useWindowManager} from '../context/WindowManagerContext';
import {CyberFrameFooter, CyberFrameOrnaments, CyberWindowControls} from './CyberWindowFrame';
import {GeminiApiSettings} from './GeminiApiSettings';
import {GoogleAccountSection} from './GoogleAccountSection';
import {LocalBackupSection} from './LocalBackupSection';
import {GoogleProgramLinkSection} from './GoogleProgramLinkSection';
import {StoredImage} from './StoredImage';
import {compareVersions, getPlatformDisplayLabel, type UpdateCheckResult, type UpdatePlatform} from '../utils/appUpdater';

const SETTINGS_STYLES_V4 = "/* Restored settings window, sharing the existing neon OS frame. */\n.cyber-settings-window {position:fixed;left:16px;top:12px;width:min(1024px,calc(100vw - 32px));height:min(680px,calc(100dvh - 76px));max-width:calc(100vw - 16px);max-height:calc(100dvh - 66px);min-width:min(340px,calc(100vw - 16px));min-height:min(300px,calc(100dvh - 66px));pointer-events:auto;z-index:60;}\n.cyber-settings-shell {height:100%;display:flex;flex-direction:column;padding:8px;min-height:0;overflow:hidden;background:#11091c;color:#ead8f6;border:1px solid #b16be0;border-radius:9px;--frame-accent:#e5a2ff;--frame-secondary:#80e5ee;}\n.cyber-settings-titlebar {display:flex;align-items:center;justify-content:space-between;gap:8px;position:relative;z-index:40;flex-shrink:0;}\n.cyber-settings-title {display:flex;align-items:center;gap:9px;min-width:0;color:var(--frame-accent);}\n.cyber-settings-window-controls {display:flex;align-items:center;gap:6px;flex-shrink:0;position:relative;z-index:48;}\n.cyber-settings-window-controls .cyber-window-control {display:flex;align-items:center;justify-content:center;}\n.cyber-settings-body {display:flex;flex:1;min-height:0;gap:10px;margin-top:10px;position:relative;z-index:1;container-type:inline-size;}\n.cyber-settings-navigation {width:148px;flex-shrink:0;display:flex;flex-direction:column;border-right:1px solid #b085cd33;padding:10px 10px 0 2px;gap:15px;}\n.cyber-settings-navigation>span {color:#9d80b3;font:8px monospace;letter-spacing:.1em;}\n.cyber-settings-navigation nav {display:flex;flex-direction:column;gap:6px;}\n.cyber-settings-navigation nav button {display:flex;align-items:center;gap:8px;border:1px solid #b085cd33;border-radius:7px 2px;background:#1b1027;color:#cbb4da;padding:10px 8px;font-size:11px;text-align:left;cursor:pointer;}\n.cyber-settings-navigation nav button:hover,.cyber-settings-navigation nav button[aria-current] {border-color:#e5a2ff;color:#f7d9ff;background:#3c1f4d;}\n.cyber-settings-navigation>small {margin-top:auto;color:#90729f;font:8px/1.8 monospace;padding:12px 0;}\n.cyber-settings-content {flex:1;min-width:0;min-height:0;overflow-y:auto;padding:2px 8px 8px 2px;scroll-behavior:auto;}\n.cyber-settings-card {border:1px solid #b085cd55;border-radius:9px 3px;background:#140d20;padding:14px;margin-bottom:12px;scroll-margin-top:4px;color:#e4d4ee;}\n.cyber-settings-card>header {display:flex;align-items:center;gap:8px;border-bottom:1px solid #b085cd33;padding-bottom:9px;margin-bottom:10px;color:#e5a2ff;}\n.cyber-settings-card h3 {font-size:13px;font-weight:700;}\n.cyber-settings-card>header small {margin-left:auto;font:8px monospace;color:#a28bb4;}\n.cyber-settings-card>p {font-size:11px;line-height:1.8;color:#b39bc6;margin:9px 0;}\n.cyber-settings-actions {display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:7px;}\n.cyber-settings-actions button {display:flex;align-items:center;justify-content:center;gap:6px;min-height:34px;padding:7px 9px;border:1px solid #b085cd66;border-radius:5px;background:#241532;color:#ecd6f5;font-size:11px;cursor:pointer;overflow-wrap:anywhere;}\n.cyber-settings-actions button:hover {background:#3c224e;border-color:#e5a2ff;}\n.cyber-settings-actions button:disabled {opacity:.4;cursor:default;}\n.cyber-settings-actions .cyber-settings-primary {background:#50305e;border-color:#e5a2ff;color:#fff0ff;}\n.cyber-settings-motion-row {display:flex;align-items:center;justify-content:space-between;gap:12px;padding:10px 12px;margin-bottom:12px;border:1px solid #b085cd4d;border-radius:6px;background:#0e0917;}\n.cyber-settings-motion-copy {display:flex;align-items:flex-start;gap:9px;min-width:0;}\n.cyber-settings-motion-copy svg {color:#80e5ee;flex-shrink:0;margin-top:2px;}\n.cyber-settings-motion-copy strong {display:block;font-size:12px;font-weight:700;color:#f4e3ff;}\n.cyber-settings-motion-copy span {display:block;margin-top:2px;font-size:10.5px;line-height:1.45;color:#a990bc;}\n.cyber-settings-switch {display:inline-flex;align-items:center;gap:8px;flex-shrink:0;padding:4px 8px 4px 10px;border:1px solid #b085cd66;border-radius:999px;background:#221330;color:#d6bfe6;font:700 10px/1 'JetBrains Mono',monospace;letter-spacing:.06em;cursor:pointer;transition:border-color .18s ease,background-color .18s ease,box-shadow .18s ease,color .18s ease;}\n.cyber-settings-switch:hover {border-color:#e5a2ff;}\n.cyber-settings-switch[aria-checked=\"true\"] {border-color:#80e5ee;background:linear-gradient(120deg,#1a3b47,#3d1f57);color:#dffcff;box-shadow:0 0 12px rgba(128,229,238,0.28);}\n.cyber-settings-switch-track {position:relative;width:30px;height:16px;border-radius:999px;background:#3a274c;border:1px solid #9672b366;display:inline-flex;align-items:center;transition:background-color .18s ease,border-color .18s ease;}\n.cyber-settings-switch[aria-checked=\"true\"] .cyber-settings-switch-track {background:#237589;border-color:#80e5ee;}\n.cyber-settings-switch-thumb {width:12px;height:12px;border-radius:50%;background:#c9b1dc;transform:translateX(1px);transition:transform .18s ease,background-color .18s ease,box-shadow .18s ease;}\n.cyber-settings-switch[aria-checked=\"true\"] .cyber-settings-switch-thumb {background:#ffffff;transform:translateX(15px);box-shadow:0 0 8px #80e5ee;}\n.cyber-settings-notice {position:relative;z-index:2;padding:9px 11px;margin-bottom:10px;border:1px solid #80e5ee70;border-radius:5px;background:#172532;color:#b8ecf1;font-size:11px;line-height:1.7;white-space:pre-wrap;}\n.cyber-settings-image-grid {display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:10px;}\n.cyber-settings-image-grid article {min-width:0;border:1px solid #b085cd33;padding:8px;border-radius:5px;background:#0e0917;}\n.cyber-settings-image-grid h4 {display:flex;justify-content:space-between;gap:5px;font-size:11px;margin-bottom:7px;}\n.cyber-settings-image-grid h4 small {font-size:9px;color:#9a82ae;}\n.cyber-settings-image-preview {height:110px;display:flex;align-items:center;justify-content:center;border:1px solid #b085cd33;border-radius:4px;overflow:hidden;background:#090610;color:#997ea9;font-size:10px;margin-bottom:8px;}\n.cyber-settings-image-preview img,.cyber-settings-image-preview video {width:100%;height:100%;object-fit:cover;}\n.cyber-settings-image-grid .cyber-settings-actions {grid-template-columns:minmax(0,1fr);}\n.cyber-settings-content .ai-api-panel {width:100%;max-width:none;border:0;padding:0;background:transparent;}\n.cyber-settings-content .ai-api-panel>header {display:none;}\n.cyber-settings-version-grid {display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:8px;margin-bottom:10px;}\n.cyber-settings-version-item {border:1px solid #b085cd33;border-radius:5px;background:#0e0917;padding:8px 10px;display:flex;flex-direction:column;gap:3px;min-width:0;}\n.cyber-settings-version-item span {font-size:10px;color:#9c84b2;}\n.cyber-settings-version-item strong {font-size:12px;color:#f5e9ff;font-family:'JetBrains Mono',monospace;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;}\n.cyber-settings-update-status {margin-top:9px;padding:8px 10px;border:1px solid #80e5ee55;border-radius:5px;background:#101c2a;color:#c3f2f8;font-size:11px;line-height:1.55;}\n.cyber-settings-content-footer {font:8px monospace;color:#987aab;text-align:center;padding:8px;}\n.cyber-settings-window :focus-visible {outline:2px solid #80e5ee;outline-offset:2px;}\n@container (max-width:600px) {\n .cyber-settings-navigation {width:98px;padding-right:7px;}\n .cyber-settings-navigation nav button {font-size:10px;padding:9px 5px;gap:4px;}\n .cyber-settings-navigation>span {font-size:7px;}\n .cyber-settings-image-grid,.cyber-settings-version-grid {grid-template-columns:minmax(0,1fr);}\n .cyber-settings-card {padding:10px;}\n .cyber-settings-card>header small {display:none;}\n .cyber-settings-motion-row {flex-direction:column;align-items:flex-start;}\n}\n@container (max-width:400px) {\n .cyber-settings-body {gap:6px;}\n .cyber-settings-actions {grid-template-columns:minmax(0,1fr);}\n .cyber-settings-navigation {width:86px;}\n}\n.cyber-settings-card[data-active=\"true\"] > header {\n  border-bottom: 1px solid #00ff9d;\n  box-shadow: 0 4px 10px -5px rgba(0, 255, 157, 0.4);\n  transition: all 0.3s ease;\n}\n.cyber-settings-title>.os-icon-glyph{width:40px;height:40px;}\n";

interface SettingsModalProps {
  isOpen: boolean;
  isFocused: boolean;
  onClose: () => void;
  windowRef: React.RefObject<HTMLDivElement | null>;
  titleBarProps: React.HTMLAttributes<HTMLDivElement>;
  windowStyle: React.CSSProperties;
  resizeHandles: React.ReactNode;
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
  animationsEnabled: boolean;
  onToggleAnimations: (enabled: boolean) => void;
}

const SECTIONS = [
  {id: 'images', label: '화면 이미지', icon: ImageIcon},
  {id: 'ai', label: 'AI API 설정', icon: KeyRound},
  {id: 'integrations', label: '연동 관리', icon: Link2},
  {id: 'shared', label: '공동 저장소', icon: HardDrive},
  {id: 'backup', label: '로컬 백업', icon: HardDrive},
  {id: 'update', label: '버전 · 업데이트', icon: RefreshCw},
] as const;


export function CyberRabbitSettingsModal(props: SettingsModalProps) {
  const {windows} = useWindowManager();
  const contentRef = useRef<HTMLDivElement>(null);
  const integrationsRef = useRef<HTMLElement>(null);
  const settingsMenuRef = useRef<HTMLElement>(null);
  const backButtonRef = useRef<HTMLButtonElement>(null);
  const returnFocusRef = useRef<'integrations' | 'shared' | null>(null);
  const [page, setPage] = useState<'integrations' | 'shared' | null>(null);
  const showIntegrations = page === 'integrations';
  const pendingSectionRef = useRef<string | null>(null);
  const [selected, setSelected] = useState<string>('images');
  const [localNotice, setLocalNotice] = useState(props.settingsNotice || '');
  useEffect(() => { setLocalNotice(props.settingsNotice || ''); }, [props.settingsNotice]);

  useEffect(() => {
    if (page) {
      backButtonRef.current?.focus({preventScroll: true});
    } else if (returnFocusRef.current) {
      settingsMenuRef.current?.querySelector<HTMLButtonElement>(`[data-settings-menu="${returnFocusRef.current}"]`)?.focus({preventScroll: true});
      returnFocusRef.current = null;
    }
  }, [page, props.isOpen, windows.settings?.isMinimized]);

  useEffect(() => {
    if (page) return;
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
  }, [props.isOpen, windows.settings?.isMinimized, page]);

  useEffect(() => {
    let scrollTimer: ReturnType<typeof setTimeout> | undefined;
    const scrollToSection = (sectionId: string) => {
      const isIntegration = sectionId === 'google' || sectionId === 'program_link';
      if (!isIntegration && !SECTIONS.some(({id}) => id === sectionId)) return;
      setPage(isIntegration || sectionId === 'integrations' ? 'integrations' : sectionId === 'shared' ? 'shared' : null);
      if (!isIntegration && sectionId !== 'integrations' && sectionId !== 'shared') setSelected(sectionId);
      if (scrollTimer) clearTimeout(scrollTimer);
      scrollTimer = setTimeout(() => {
        if (sectionId === 'integrations' || sectionId === 'shared') {
          integrationsRef.current?.scrollTo({top: 0});
          return;
        }
        const root = isIntegration ? integrationsRef.current : contentRef.current;
        root?.querySelector(`[data-settings-section="${sectionId}"]`)
          ?.scrollIntoView?.({behavior: 'smooth', block: 'start'});
      }, 60);
    };

    const handleOpenSection = (event: Event) => {
      const detail = (event as CustomEvent<unknown>).detail;
      const section =
        typeof detail === 'string'
          ? detail
          : detail && typeof detail === 'object' && typeof (detail as {section?: unknown}).section === 'string'
          ? (detail as {section: string}).section
          : '';
      if (!section) return;
      if (props.isOpen && !windows.settings?.isMinimized) {
        pendingSectionRef.current = null;
        scrollToSection(section);
      } else {
        pendingSectionRef.current = section;
      }
    };

    window.addEventListener('cyber-open-settings-section', handleOpenSection);
    if (props.isOpen && !windows.settings?.isMinimized && pendingSectionRef.current) {
      const target = pendingSectionRef.current;
      pendingSectionRef.current = null;
      scrollToSection(target);
    }

    return () => {
      window.removeEventListener('cyber-open-settings-section', handleOpenSection);
      if (scrollTimer) clearTimeout(scrollTimer);
    };
  }, [props.isOpen, windows.settings?.isMinimized]);

  if (!props.isOpen || windows.settings?.isMinimized) return null;

  const jump = (id: string) => {
    if (id === 'integrations' || id === 'shared') {
      setPage(id);
      return;
    }
    setSelected(id);
    contentRef.current?.querySelector(`[data-settings-section="${id}"]`)?.scrollIntoView?.({behavior: 'smooth', block: 'start'});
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
        <div className="cyber-settings-title"><OSIcon kind="settings"/><div><div className="cyber-window-eyebrow">OMNIS_CORE <span>// SYSTEM SETTINGS</span></div><h2 className="cyber-window-name" id="cyber-settings-heading">{page === 'shared' ? '공동 저장소' : showIntegrations ? '연동 관리' : '환경설정'}</h2></div></div>
        <CyberWindowControls windowId="settings" windowLabel="환경설정" onClose={props.onClose} className="cyber-settings-window-controls" />
      </div>
      <div className="cyber-settings-body">
        {!page && (
          <aside className="cyber-settings-navigation">
            <span>SYSTEM CONTROL</span>
            <nav ref={settingsMenuRef} aria-label="환경설정 메뉴">
              {SECTIONS.map(({id, label, icon: Icon}) => (
                <button key={id} type="button" data-settings-menu={id} aria-current={selected === id ? 'location' : undefined} onClick={() => jump(id)}>
                  <Icon size={16}/><span>{label}</span>
                </button>
              ))}
            </nav>
            <small>CYBER RABBIT OS<br/>v{props.appVersion}</small>
          </aside>
        )}
        <div ref={contentRef} hidden={Boolean(page)} className="cyber-settings-content cyber-themed-content">
          {localNotice && <p className="cyber-settings-notice" role="status">{localNotice}</p>}

          <section data-settings-section="images" data-active={selected === 'images'} className="cyber-settings-card">
            <header><ImageIcon size={18}/><h3>메인 화면 · 전체 배경 · 애니메이션</h3><small>DISPLAY & MOTION</small></header>
            <div className="cyber-settings-motion-row">
              <div className="cyber-settings-motion-copy">
                <Sparkles size={16} aria-hidden="true" />
                <div>
                  <strong>사이버토끼OS 애니메이션 효과</strong>
                  <span>
                    {props.animationsEnabled
                      ? '메인 HUD·네온 발광·서브보드·파티클 애니메이션이 활성화되어 있습니다.'
                      : '모든 장식 애니메이션이 정지된 절전·정적 모드입니다.'}
                  </span>
                </div>
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={props.animationsEnabled}
                aria-label="사이버토끼OS 애니메이션 효과 켜기 또는 끄기"
                className="cyber-settings-switch"
                onClick={() => props.onToggleAnimations(!props.animationsEnabled)}
              >
                <span>{props.animationsEnabled ? 'ON' : 'OFF'}</span>
                <span className="cyber-settings-switch-track" aria-hidden="true">
                  <span className="cyber-settings-switch-thumb" />
                </span>
              </button>
            </div>
            <div className="cyber-settings-image-grid">{([{key: 'main', label: '메인 화면', src: props.mainDisplayImage, custom: !!props.zoneImages.main}, {key: 'background', label: '전체 배경', src: props.zoneImages.background, custom: !!props.zoneImages.background}] as const).map(slot => <article key={slot.key}>
              <h4>{slot.label}<small>{slot.custom ? '사용자 이미지' : '기본 이미지'}</small></h4>
              <div className="cyber-settings-image-preview">{slot.src ? /^(data:video)|\.(mp4|webm)(\?|$)/i.test(slot.src) ? <video src={slot.src} muted playsInline controls preload="metadata" aria-label={`${slot.label} 영상 미리보기`}/> : <StoredImage src={slot.src} alt={`${slot.label} 미리보기`}/> : <span>기본 배경 사용 중</span>}</div>
              <div className="cyber-settings-actions"><button type="button" aria-label={`${slot.label} 이미지 선택`} onClick={() => props.triggerZoneUpload(slot.key)}><Upload size={14}/>이미지 / 영상 선택</button><button type="button" aria-label={`${slot.label} 이미지 삭제`} disabled={!slot.custom} onClick={() => props.clearZoneImage(slot.key)}>기본값 복원</button></div>
            </article>)}</div>
          </section>
          <section data-settings-section="ai" data-active={selected === 'ai'} className="cyber-settings-card">
            <header><KeyRound size={18}/><h3>AI API 키 · 모델 설정</h3><small>GEMINI API</small></header>
            <GeminiApiSettings inline />
          </section>
          <LocalBackupSection active={selected === 'backup'} onNotice={setLocalNotice} />
          <section data-settings-section="update" data-active={selected === 'update'} className="cyber-settings-card">
            <header><RefreshCw size={18}/><h3>앱 버전 · 자동 업데이트</h3><small>AUTO UPDATE</small></header>
            <p>GitHub 공동 저장소(zcx80279-collab/Cyber-Rabbit-and-His-Exciting-Friends)의 CyberRabbit OS 최신 릴리스를 확인해 기기 환경에 맞는 업데이트를 진행합니다.</p>
            <div className="cyber-settings-version-grid">
              <div className="cyber-settings-version-item"><span>{props.updatePlatform === 'web' ? '현재 웹 버전' : '현재 설치 버전'}</span><strong>v{props.appVersion}</strong></div>
              <div className="cyber-settings-version-item"><span>실행 환경</span><strong>{getPlatformDisplayLabel(props.updatePlatform)}</strong></div>
              <div className="cyber-settings-version-item"><span>릴리스 채널</span><strong>Magic-Rabbit</strong></div>
            </div>
            <div className="cyber-settings-actions">
              <button type="button" className="cyber-settings-primary" disabled={props.updateChecking} aria-busy={props.updateChecking} onClick={props.onCheckUpdate}>
                <RefreshCw size={15} className={props.updateChecking ? 'animate-spin' : ''}/>{props.updateChecking ? '최신 버전 확인 중…' : '업데이트 확인'}
              </button>
              {props.availableUpdate?.status === 'update-available' && props.availableUpdate.release ? (
                <button type="button" onClick={props.onOpenUpdateModal}>
                  {props.updatePlatform === 'web' ? <RefreshCw size={15}/> : <Download size={15}/>}
                  {props.updatePlatform === 'web' ? '새 웹 버전 적용하기' : `새 버전 v${props.availableUpdate.release.version} 받기`}
                </button>
              ) : props.updatePlatform === 'web' && props.availableUpdate?.release && compareVersions(props.availableUpdate.release.version, props.appVersion) > 0 ? (
                <button type="button" onClick={props.onOpenUpdateModal}>
                  <Download size={15}/>PC · Android 릴리스 (v{props.availableUpdate.release.version})
                </button>
              ) : null}
            </div>
            {props.updateStatusText && <div className="cyber-settings-update-status" role="status">{props.updateStatusText}</div>}
          </section>
          <footer className="cyber-settings-content-footer">CYBER RABBIT OS · v{props.appVersion}</footer>
        </div>
        <section ref={integrationsRef} hidden={!page} aria-labelledby="cyber-settings-heading" className="cyber-settings-content cyber-themed-content [overflow-wrap:anywhere] scroll-pt-11">
          <button
            ref={backButtonRef}
            type="button"
            className="sticky top-0 z-10 mb-3 inline-flex items-center gap-2 rounded border border-[#b085cd66] bg-[#241532] px-3 py-2 text-xs text-[#ecd6f5] hover:border-[#e5a2ff] hover:bg-[#3c224e]"
            onClick={() => {
              if (integrationsRef.current) integrationsRef.current.scrollTop = 0;
              returnFocusRef.current = page;
              setPage(null);
            }}
          >
            <ArrowLeft size={16} aria-hidden="true"/>환경설정으로 돌아가기
          </button>
          {showIntegrations && localNotice && <p className="cyber-settings-notice" role="status">{localNotice}</p>}
          <div hidden={!showIntegrations}>
            <GoogleAccountSection active={showIntegrations} onNotice={setLocalNotice} />
            <GoogleProgramLinkSection onNotice={setLocalNotice} />
          </div>
          {page === 'shared' && <SharedStoragePage/>}
        </section>
      </div>
      <CyberFrameFooter kind="dashboard"/>
    </div>
    {props.resizeHandles}
  </div>;
}
