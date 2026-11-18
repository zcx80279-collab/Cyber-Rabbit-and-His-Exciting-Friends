import React,{memo} from 'react';
import {FolderNeonIcon} from './CyberDashboardHud';
import type {FolderType} from '../utils/idbStorage';
export type FolderIconKind='gallery'|'collection'|'subboard'|'archive'|'lorebook'|'unclassified';
export type OSIconKind=FolderIconKind|'main'|'settings'|'start'|'convenience'|'creative_ai'|'diary';
export const FOLDER_ICON_KINDS:Record<FolderType,FolderIconKind>={gallery:'gallery',link:'collection',media_dashboard:'subboard',archive:'archive',unclassified:'unclassified'};
export function getFolderIconKind(folder:{type:FolderType;name?:string}):FolderIconKind{if(folder.type==='archive'&&/설정집|프로필|profile/i.test(folder.name||''))return 'lorebook';return FOLDER_ICON_KINDS[folder.type]||'unclassified';}
// Measured bright outer outlines in the existing 720px artwork. The source canvases
// have unequal transparent margins, so centering their image elements is insufficient.
const DOCK_ART_BOUNDS:Partial<Record<OSIconKind,readonly [number,number,number,number]>>={
 convenience:[35,70,574,554],
 creative_ai:[35,70,574,554],
 subboard:[53,50,618,614],
 archive:[12,50,627,614],
};
const DiaryNeonGlyph=memo(function DiaryNeonGlyph(){
 return <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64" fill="none" focusable="false" style={{display:'block',width:'100%',height:'100%'}}>
  <defs>
   <linearGradient id="diaryCyberGrad" x1="10" y1="8" x2="54" y2="56" gradientUnits="userSpaceOnUse">
    <stop offset="0%" stopColor="#ff8ef4"/>
    <stop offset="55%" stopColor="#d946ef"/>
    <stop offset="100%" stopColor="#38e8ff"/>
   </linearGradient>
   <filter id="diaryCyberGlow" x="-25%" y="-25%" width="150%" height="150%">
    <feGaussianBlur stdDeviation="2.2" result="b"/>
    <feMerge><feMergeNode in="b"/><feMergeNode in="SourceGraphic"/></feMerge>
   </filter>
  </defs>
  <g filter="url(#diaryCyberGlow)">
   <rect x="14" y="10" width="38" height="44" rx="5" fill="#170a2b" fillOpacity="0.88" stroke="url(#diaryCyberGrad)" strokeWidth="2.8"/>
   <path d="M21 10V54" stroke="#e879f9" strokeWidth="2" strokeOpacity="0.78"/>
   <path d="M10 20H16M10 32H16M10 44H16" stroke="#6ef0ff" strokeWidth="2.6" strokeLinecap="round"/>
   <rect x="25" y="18" width="21" height="14" rx="2.5" stroke="#6ef0ff" strokeWidth="1.8" fill="#0d1e36" fillOpacity="0.7"/>
   <path d="M29 15V20M42 15V20M25 23H46" stroke="#fae8ff" strokeWidth="1.6" strokeLinecap="round"/>
   <circle cx="31" cy="27.5" r="1.4" fill="#ff8ae2"/>
   <circle cx="36" cy="27.5" r="1.4" fill="#6ef0ff"/>
   <circle cx="41" cy="27.5" r="1.4" fill="#fae8ff"/>
   <path d="M26 39H44M26 45H39" stroke="#f5c6ff" strokeWidth="2.1" strokeLinecap="round"/>
   <path d="M48 39L53 44L47 50" stroke="#6ef0ff" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"/>
  </g>
 </svg>;
});
export const OSIcon=memo(function OSIcon({kind,className='',fill=false}:{kind:OSIconKind;className?:string;fill?:boolean}){
 const assets:Partial<Record<OSIconKind,string>>={main:'/os-icons/main.webp',start:'/os-icons/start.webp',settings:'/os-icons/settings-v3.png',convenience:'/os-icons/convenience.webp',creative_ai:'/os-icons/convenience.webp',subboard:'/os-icons/submonitor.webp',archive:'/os-icons/archive.webp'};
 const shell:React.CSSProperties={position:'relative',display:'inline-flex',alignItems:'center',justifyContent:'center',flexShrink:0,aspectRatio:'1 / 1',lineHeight:0,overflow:'hidden',...(fill?{width:'100%',height:'100%'}:{})};
 const picture:React.CSSProperties={display:'block',objectFit:'contain',objectPosition:'center',maxWidth:'100%',maxHeight:'100%',margin:'auto',flexShrink:0,width:'100%',height:'100%'};
 const bounds=fill?DOCK_ART_BOUNDS[kind]:undefined;
 const side=bounds?Math.max(bounds[2],bounds[3])/.88:0;
 const viewBox=bounds?`${bounds[0]+bounds[2]/2-side/2} ${bounds[1]+bounds[3]/2-side/2} ${side} ${side}`:undefined;
 return <span className={`os-icon-glyph ${kind==='creative_ai'?'os-icon-creative ':''}${className}`.trim()} data-os-icon={kind} style={shell} aria-hidden="true">{kind==='diary'?<DiaryNeonGlyph/>:assets[kind]?(bounds?<svg xmlns="http://www.w3.org/2000/svg" viewBox={viewBox} preserveAspectRatio="xMidYMid meet" data-dock-art-centered="true" focusable="false" style={picture}><image href={assets[kind]} x="0" y="0" width="720" height="720"/></svg>:<img src={assets[kind]} alt="" draggable={false} style={picture}/>):<FolderNeonIcon kind={kind as FolderIconKind} className="os-folder-icon w-full h-full block shrink-0"/>}</span>;
});

