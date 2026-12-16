import React, { memo, useEffect, useRef, useState } from 'react';
import { useWindowManager } from '../context/WindowManagerContext';
import { getFolderIconKind, OSIcon, OSIconKind } from './OSIconV4';
import type { FolderType } from '../utils/idbStorage';
import { NeonSakuraFlower } from './CyberDashboardHud';
import {
  TaskbarDeviceHudPopover,
  TaskbarDeviceHudTrigger,
  useDeviceHud,
} from './TaskbarDeviceHud';
import {
  OsStartAccountCard,
  OsTrayAccountPopover,
  OsTrayAccountTrigger,
  openGoogleAccountSettings,
  useGoogleAuthState,
} from './OsAccountWidget';

export interface StartMenuEntry { id: string; label: string; description?: string; icon: OSIconKind; onOpen: () => void; }
interface CyberDesktopBarProps {
  menuOpen: boolean; onMenuOpenChange: (open: boolean) => void;
  menuRef: React.RefObject<HTMLDivElement | null>; entries: StartMenuEntry[];
  folders?: Array<{ id: string; name: string; type: FolderType }>;
  onPlaySound?: (frequency?:number, duration?:number) => void;
  isPowerSaving?: boolean;
  onTogglePowerSaving?: () => void;
}
const DesktopClock = memo(function DesktopClock() {
  const [date,setDate] = useState(()=>new Date());
  useEffect(()=>{let timer: ReturnType<typeof setInterval> | undefined;
    const refresh=()=>{if(timer)clearInterval(timer);timer=undefined;if(!document.hidden){setDate(new Date());timer=setInterval(()=>setDate(new Date()),15000);}};
    refresh();document.addEventListener('visibilitychange',refresh);return()=>{if(timer)clearInterval(timer);document.removeEventListener('visibilitychange',refresh);};
  },[]);
  return <time className="desktop-tray-clock" dateTime={date.toISOString()}>{date.toLocaleTimeString('ko-KR',{hour:'2-digit',minute:'2-digit'})}</time>;
});
function ChromeOutline({bar=false}: {bar?:boolean}) {
  if (bar) {
    return <div className="desktop-taskbar-chrome" aria-hidden="true"><i className="desktop-taskbar-accent-top"/><i className="desktop-taskbar-accent-bottom"/></div>;
  }
  return <svg className="desktop-chrome-outline" viewBox="0 0 340 420" preserveAspectRatio="none" fill="none" aria-hidden="true">
    <path d="M20 2H308L338 31V389L309 418H24L2 394V23Z" stroke="#eab2f5" strokeWidth="1.5" vectorEffect="non-scaling-stroke"/>
    <path d="M23 8H305L332 34V386L306 412H27L8 391V26Z" stroke="#ab6ec4" strokeWidth=".8" vectorEffect="non-scaling-stroke"/>
    <path d="M25 3H143M337 84V161M2 254V334M210 418H303" stroke="#ffcaff" strokeWidth="3" vectorEffect="non-scaling-stroke"/>
  </svg>;
}
export const CyberDesktopBar: React.FC<CyberDesktopBarProps> = ({menuOpen,onMenuOpenChange,menuRef,entries,folders,onPlaySound,isPowerSaving,onTogglePowerSaving}) => {
  const {windows,openWindows,isWindowFocused,toggleWindow}=useWindowManager();
  const deviceHud = useDeviceHud();
  const authState = useGoogleAuthState();
  const [hudOpen, setHudOpen] = useState(false);
  const [accountPopoverOpen, setAccountPopoverOpen] = useState(false);
  const hudPopoverRef = useRef<HTMLDivElement | null>(null);
  const accountPopoverRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (menuOpen) {
      if (hudOpen) setHudOpen(false);
      if (accountPopoverOpen) setAccountPopoverOpen(false);
    }
  }, [menuOpen, hudOpen, accountPopoverOpen]);

  useEffect(() => {
    if (!hudOpen) return;
    const handlePointerDown = (event: PointerEvent) => {
      const target = event.target as HTMLElement | null;
      if (target?.closest('.tray-device-hud')) return;
      if (hudPopoverRef.current?.contains(target)) return;
      setHudOpen(false);
    };
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        event.stopPropagation();
        setHudOpen(false);
      }
    };
    document.addEventListener('pointerdown', handlePointerDown);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('pointerdown', handlePointerDown);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [hudOpen]);

  useEffect(() => {
    if (!accountPopoverOpen) return;
    const handlePointerDown = (event: PointerEvent) => {
      const target = event.target as HTMLElement | null;
      if (target?.closest('.tray-account-hud')) return;
      if (accountPopoverRef.current?.contains(target)) return;
      setAccountPopoverOpen(false);
    };
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        event.stopPropagation();
        setAccountPopoverOpen(false);
      }
    };
    document.addEventListener('pointerdown', handlePointerDown);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('pointerdown', handlePointerDown);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [accountPopoverOpen]);

  const handleOpenGoogleSettingsFromStart = () => {
    openGoogleAccountSettings();
    onMenuOpenChange(false);
    onPlaySound?.(680, 0.06);
  };

  const resolveTabMeta = (id: string): {id:string;name:string;icon:OSIconKind} => {
    if (id === 'main_os') return {id, name: '사이버토끼OS', icon: 'main'};
    if (id === 'settings') return {id, name: '환경설정', icon: 'settings'};
    if (id === 'convenience') return {id, name: '작업실', icon: 'convenience'};
    if (id === 'creative_ai') return {id, name: '창작 AI', icon: 'creative_ai'};
    if (id === 'control_center') return {id, name: 'AI 중앙통제실', icon: 'control_center'};
    if (id === 'community') return {id, name: 'AI 커뮤니티', icon: 'community'};
    if (id === 'stream_deck') return {id, name: '매크로 스트림덱', icon: 'stream_deck'};
    if (id === 'lore_archive') return {id, name: '자캐 설정집', icon: 'lorebook'};
    const matched = folders?.find(f => f.id === id);
    if (id === 'folder-3') {
      const candidate = (matched?.name || windows[id]?.title || '').trim();
      const resolvedName =
        !candidate || /^(인물\s*사전|서브\s*보드|서브\s*모니터)$/.test(candidate)
          ? '서브 모니터'
          : candidate;
      return {id, name: resolvedName, icon: matched ? getFolderIconKind(matched) : 'subboard'};
    }
    if (matched) return {id, name: matched.name, icon: getFolderIconKind(matched)};
    return {id, name: windows[id]?.title || id, icon: 'subboard'};
  };
  const openIds = Array.from(new Set([
    ...openWindows.filter(id => id !== 'diary' && windows[id]?.isOpen),
    ...Object.keys(windows).filter(id => id !== 'diary' && windows[id]?.isOpen),
  ]));
  const tabs = openIds.map(resolveTabMeta);
  return <>
    {menuOpen&&<div ref={menuRef} className="cyber-start-menu" role="navigation" aria-label="시작 메뉴">
      <ChromeOutline/>
      <div className="cyber-start-heading"><OSIcon kind="start"/><div><strong>사이버토끼OS <small>2.5</small></strong><span>CYBER MULTI-WINDOW SYSTEM</span></div><NeonSakuraFlower className="start-menu-flower"/></div>
      <OsStartAccountCard authState={authState} onOpenAccountSettings={handleOpenGoogleSettingsFromStart}/>
      <div className="cyber-start-entries">{entries.map(entry=><button key={entry.id} type="button" data-start-entry={entry.id} onClick={()=>{entry.onOpen();onMenuOpenChange(false);onPlaySound?.(720,.06);}}><OSIcon kind={entry.icon}/><span><strong>{entry.label}</strong>{entry.description&&<small>{entry.description}</small>}</span></button>)}</div>
      <div className="cyber-start-stripes" aria-hidden="true"/>
    </div>}
    {accountPopoverOpen&&<OsTrayAccountPopover authState={authState} popoverRef={accountPopoverRef} onClose={()=>setAccountPopoverOpen(false)} onOpenAccountSettings={openGoogleAccountSettings} onPlaySound={onPlaySound}/>}
    {hudOpen&&<TaskbarDeviceHudPopover hud={deviceHud} popoverRef={hudPopoverRef} isPowerSaving={isPowerSaving} onTogglePowerSaving={onTogglePowerSaving}/>}
    <footer className="cyber-taskbar" aria-label="작업표시줄">
      <ChromeOutline bar/>
      <button type="button" data-os-start-toggle="true" className="cyber-start-button cyber-start-button-always-active" aria-label="시작 메뉴" aria-expanded={menuOpen} onClick={()=>{onMenuOpenChange(!menuOpen);onPlaySound?.(menuOpen?320:720,.06);}}><OSIcon kind="start"/><span>START</span></button>
      <div className="cyber-taskbar-tabs">{tabs.map(tab=><button key={tab.id} type="button" data-taskbar-window={tab.id} data-focused={isWindowFocused(tab.id)} data-minimized={windows[tab.id].isMinimized} title={windows[tab.id].isMinimized?`${tab.name} 창 복원`:`${tab.name} 창 최소화 / 포커스`} onClick={()=>{toggleWindow(tab.id);onPlaySound?.(550,.06);}}><OSIcon kind={tab.icon}/><span>{tab.name}</span></button>)}</div>
      <div className="cyber-system-tray">
        <OsTrayAccountTrigger
          authState={authState}
          open={accountPopoverOpen}
          onToggle={() => {
            if (menuOpen) onMenuOpenChange(false);
            if (hudOpen) setHudOpen(false);
            setAccountPopoverOpen((prev) => !prev);
            onPlaySound?.(accountPopoverOpen ? 380 : 620, 0.05);
          }}
        />
        <TaskbarDeviceHudTrigger
          hud={deviceHud}
          open={hudOpen}
          onToggle={() => {
            if (menuOpen) onMenuOpenChange(false);
            if (accountPopoverOpen) setAccountPopoverOpen(false);
            setHudOpen((prev) => !prev);
            onPlaySound?.(hudOpen ? 380 : 620, 0.05);
          }}
        />
        <button type="button" title="환경설정 열기/닫기" aria-label="환경설정" onClick={()=>{toggleWindow('settings');onPlaySound?.(550,.06);}}><OSIcon kind="settings"/></button>
        <DesktopClock/>
      </div>
    </footer>
  </>;
};
