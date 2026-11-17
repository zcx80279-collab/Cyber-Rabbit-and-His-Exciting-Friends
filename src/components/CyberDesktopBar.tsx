import React, { memo, useEffect, useState } from 'react';
import { useWindowManager } from '../context/WindowManagerContext';
import { OSIcon, OSIconKind } from './OSIconV4';
import { NeonSakuraFlower } from './CyberDashboardHud';

export interface StartMenuEntry { id: string; label: string; description?: string; icon: OSIconKind; onOpen: () => void; }
interface CyberDesktopBarProps {
  menuOpen: boolean; onMenuOpenChange: (open: boolean) => void;
  menuRef: React.RefObject<HTMLDivElement | null>; entries: StartMenuEntry[];
  onPlaySound?: (frequency?:number, duration?:number) => void;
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
  return <svg className="desktop-chrome-outline" viewBox={bar?'0 0 1400 54':'0 0 340 420'} preserveAspectRatio="none" fill="none" aria-hidden="true">
    <path d={bar?'M19 2H1381L1398 19V36L1381 52H19L2 36V19Z':'M20 2H308L338 31V389L309 418H24L2 394V23Z'} stroke="#eab2f5" strokeWidth="1.5" vectorEffect="non-scaling-stroke"/>
    <path d={bar?'M22 7H1378L1393 21V33L1378 47H22L7 33V21Z':'M23 8H305L332 34V386L306 412H27L8 391V26Z'} stroke="#ab6ec4" strokeWidth=".8" vectorEffect="non-scaling-stroke"/>
    <path d={bar?'M31 3H155M1200 51H1366':'M25 3H143M337 84V161M2 254V334M210 418H303'} stroke="#ffcaff" strokeWidth="3" vectorEffect="non-scaling-stroke"/>
  </svg>;
}
export const CyberDesktopBar: React.FC<CyberDesktopBarProps> = ({menuOpen,onMenuOpenChange,menuRef,entries,onPlaySound}) => {
  const {windows,isWindowFocused,toggleWindow}=useWindowManager();
  const tabs: Array<{id:string;name:string;icon:OSIconKind}> = [];
  if(windows.main_os.isOpen)tabs.push({id:'main_os',name:'사이버토끼OS',icon:'main'});
  if(windows.settings.isOpen)tabs.push({id:'settings',name:'환경설정',icon:'settings'});
  return <>
    {menuOpen&&<div ref={menuRef} className="cyber-start-menu" role="navigation" aria-label="시작 메뉴">
      <ChromeOutline/>
      <div className="cyber-start-heading"><OSIcon kind="start"/><div><strong>사이버토끼OS <small>2.5</small></strong><span>CYBER MULTI-WINDOW SYSTEM</span></div><NeonSakuraFlower className="start-menu-flower"/></div>
      <div className="cyber-start-entries">{entries.map(entry=><button key={entry.id} type="button" data-start-entry={entry.id} onClick={()=>{entry.onOpen();onMenuOpenChange(false);onPlaySound?.(720,.06);}}><OSIcon kind={entry.icon}/><span><strong>{entry.label}</strong>{entry.description&&<small>{entry.description}</small>}</span></button>)}</div>
      <div className="cyber-start-stripes" aria-hidden="true"/>
    </div>}
    <footer className="cyber-taskbar" aria-label="작업표시줄">
      <ChromeOutline bar/>
      <button type="button" data-os-start-toggle="true" className="cyber-start-button cyber-start-button-always-active" aria-label="시작 메뉴" aria-expanded={menuOpen} onClick={()=>{onMenuOpenChange(!menuOpen);onPlaySound?.(menuOpen?320:720,.06);}}><OSIcon kind="start"/><span>START</span></button>
      <div className="cyber-taskbar-tabs">{tabs.map(tab=><button key={tab.id} type="button" data-taskbar-window={tab.id} data-focused={isWindowFocused(tab.id)} data-minimized={windows[tab.id].isMinimized} title={windows[tab.id].isMinimized?`${tab.name} 창 복원`:`${tab.name} 창 최소화 / 포커스`} onClick={()=>{toggleWindow(tab.id);onPlaySound?.(550,.06);}}><OSIcon kind={tab.icon}/><span>{tab.name}</span></button>)}</div>
      <div className="cyber-system-tray">
        <button type="button" title="환경설정 열기/닫기" aria-label="환경설정" onClick={()=>{toggleWindow('settings');onPlaySound?.(550,.06);}}><OSIcon kind="settings"/></button>
        <DesktopClock/>
      </div>
    </footer>
  </>;
};
