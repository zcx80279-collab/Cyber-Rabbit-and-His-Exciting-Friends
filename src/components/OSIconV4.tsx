import React,{memo} from 'react';
import {FolderNeonIcon} from './CyberDashboardHud';
import type {FolderType} from '../utils/idbStorage';
export type FolderIconKind='gallery'|'collection'|'subboard'|'archive'|'lorebook'|'unclassified';
export type OSIconKind=FolderIconKind|'main'|'settings'|'start'|'convenience'|'creative_ai'|'diary'|'diary_dock'|'stream_deck'|'control_center';
export const FOLDER_ICON_KINDS:Record<FolderType,FolderIconKind>={gallery:'gallery',link:'collection',media_dashboard:'subboard',archive:'archive',unclassified:'unclassified'};
export function getFolderIconKind(folder:{type:FolderType;name?:string}):FolderIconKind{if(folder.type==='archive'&&/설정집|프로필|profile/i.test(folder.name||''))return 'lorebook';return FOLDER_ICON_KINDS[folder.type]||'unclassified';}
// Measured bright outer outlines in the existing 720px artwork. The source canvases
// have unequal transparent margins, so centering their image elements is insufficient.
const DOCK_ART_BOUNDS:Partial<Record<OSIconKind,readonly [number,number,number,number]>>={
 convenience:[35,70,574,554],
 creative_ai:[35,70,574,554],
 subboard:[53,50,618,614],
 archive:[12,50,627,614],
 diary:[60,61,600,601],
 diary_dock:[0,0,720,720],
};
export const OSIcon=memo(function OSIcon({kind,className='',fill=false}:{kind:OSIconKind;className?:string;fill?:boolean}){
 const assets:Partial<Record<OSIconKind,string>>={main:'/os-icons/main.webp',start:'/os-icons/start.webp',settings:'/os-icons/settings-v3.png',convenience:'/os-icons/convenience.webp',creative_ai:'/os-icons/convenience.webp',subboard:'/os-icons/submonitor.webp',archive:'/os-icons/archive.webp',diary:'/assets/aistudio/12445-Photoroom_82ba2a88.png',diary_dock:'/os-icons/diary-dock.png',control_center:'/assets/aistudio/___________________d3bfbcb2.png'};
 const shell:React.CSSProperties={position:'relative',display:'inline-flex',alignItems:'center',justifyContent:'center',flexShrink:0,aspectRatio:'1 / 1',lineHeight:0,overflow:'hidden',...(fill?{width:'100%',height:'100%'}:{})};
 const picture:React.CSSProperties={display:'block',objectFit:'contain',objectPosition:'center',maxWidth:'100%',maxHeight:'100%',margin:'auto',flexShrink:0,width:'100%',height:'100%'};
 const bounds=fill?DOCK_ART_BOUNDS[kind]:undefined;
 const side=bounds?Math.max(bounds[2],bounds[3])/.88:0;
 const viewBox=bounds?`${bounds[0]+bounds[2]/2-side/2} ${bounds[1]+bounds[3]/2-side/2} ${side} ${side}`:undefined;
 return <span className={`os-icon-glyph ${kind==='creative_ai'?'os-icon-creative ':''}${className}`.trim()} data-os-icon={kind} style={shell} aria-hidden="true">{kind==='stream_deck'?<img src="/icons/cyber-rabbit-deck.png" alt="" draggable={false} style={{...picture,filter:'brightness(.82) saturate(.86)',mixBlendMode:'screen'}}/>:assets[kind]?(bounds?<svg xmlns="http://www.w3.org/2000/svg" viewBox={viewBox} preserveAspectRatio="xMidYMid meet" data-dock-art-centered="true" focusable="false" style={picture}><image href={assets[kind]} x="0" y="0" width="720" height="720"/></svg>:<img src={assets[kind]} alt="" draggable={false} style={picture}/>):<FolderNeonIcon kind={kind as FolderIconKind} className="os-folder-icon w-full h-full block shrink-0"/>}</span>;
});

