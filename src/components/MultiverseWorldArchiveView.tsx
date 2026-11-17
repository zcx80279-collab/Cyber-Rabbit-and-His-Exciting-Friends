import React, { useState, useMemo, useEffect } from 'react';
import { Orbit, Globe, Sparkles, Search, Plus, ChevronLeft, ChevronRight, LayoutGrid, List, FileText, Clock, Users, MapPin, Scale, UserCheck, BookOpen, FolderOpen, ArrowRight, X, Share2, Crown, Settings, Layers, Network, Trash2 } from 'lucide-react';
import type { ArchiveViewType } from './CharacterLoreArchiveView';
import { playGlobalClickSound } from '../utils/cyberSoundManager';
import { readStoredList, persistStoredList } from '../utils/storedList';
import { INITIAL_DIMENSIONS, type DimensionRealm } from '../data/dimensionRealms';
import './multiverse.css';
export { INITIAL_DIMENSIONS, type DimensionRealm } from '../data/dimensionRealms';
const KEY='omnis_multiverse_dimensions_v1';
const labels={main:'메인',primary:'주요',special:'특수',unknown:'기타/미지'};
type Category=keyof typeof labels;
const normalise=(v:any):DimensionRealm|null=> v && typeof v.id==='string' && typeof v.name==='string' && typeof v.nameEn==='string' && v.category in labels &&
  ['tagline','description','grade','properties','image','categoryLabel'].every(k=>typeof v[k]==='string') &&
  ['icons','linkedRealmIds'].every(k=>Array.isArray(v[k])&&v[k].every((x:any)=>typeof x==='string')) ? v : null;
const defaults=()=>{
  const order=['elysium','earth','divine','abyss','cyber','unknown','aether','frost'];
  return [...INITIAL_DIMENSIONS].sort((a,b)=>(order.includes(a.id)?order.indexOf(a.id):100)-(order.includes(b.id)?order.indexOf(b.id):100))
    .map(d=>d.id==='aether'?{...d,image:'/assets/aistudio/multiverse/aether_card.png'}:d.id==='frost'?{...d,image:'/assets/aistudio/multiverse/glacies_card.png'}:d);
};
const detailTabs=[{id:'overview',label:'개요',icon:FileText},{id:'history',label:'역사 / 연표',icon:Clock},{id:'factions',label:'주요 세력',icon:Users},{id:'locations',label:'지역 정보',icon:MapPin},{id:'rules',label:'규칙 & 법칙',icon:Scale},{id:'characters',label:'관련 인물',icon:UserCheck}] as const;
type Detail=typeof detailTabs[number]['id'];
interface Props { onNavigateView:(view:ArchiveViewType)=>void; onPlaySound?:(freq:number,duration?:number)=>void; onAddLore?:(data:{title:string;summary:string;folderId?:string;tags?:string[]})=>void }
function Modal({title,close,children}:{title:string;close:()=>void;children:React.ReactNode}){
  const ref=React.useRef<HTMLElement>(null);
  useEffect(()=>{
    const previous=document.activeElement as HTMLElement|null;
    const panel=ref.current;panel?.focus();
    const key=(e:KeyboardEvent)=>{
      if(e.key==='Escape'){e.preventDefault();close();}
      if(e.key==='Tab'&&panel){
        const nodes=Array.from(panel.querySelectorAll<HTMLElement>('button,input,select,textarea,[tabindex="0"]')).filter(n=>!n.hasAttribute('disabled'));
        const first=nodes[0],last=nodes.at(-1);
        if(e.shiftKey&&document.activeElement===first){e.preventDefault();last?.focus();}
        else if(!e.shiftKey&&document.activeElement===last){e.preventDefault();first?.focus();}
      }
    };
    document.addEventListener('keydown',key);return()=>{document.removeEventListener('keydown',key);previous?.focus();};
  },[]);
  return <div className="realm-overlay" onPointerDown={e=>{if(e.target===e.currentTarget)close();}}><section ref={ref} tabIndex={-1} className="realm-modal" role="dialog" aria-modal="true" aria-label={title}><header><h2>{title}</h2><button aria-label="닫기" onClick={close}><X size={19}/></button></header>{children}</section></div>;
}
export function MultiverseWorldArchiveView({onNavigateView,onPlaySound,onAddLore}:Props){
  const [stored,setStored]=useState(()=>readStoredList(KEY,defaults(),normalise));
  const dimensions=stored.items;
  const [selectedId,setSelectedId]=useState('elysium');
  const [filter,setFilter]=useState<Category|'all'>('all');
  const [query,setQuery]=useState('');const [page,setPage]=useState(1);
  const [sort,setSort]=useState('default');const [view,setView]=useState<'grid'|'list'>('grid');
  const [modal,setModal]=useState<'add'|'graph'|'rules'|'detail'|null>(null);
  const [tab,setTab]=useState<Detail>('overview');const [notice,setNotice]=useState('');
  const [draft,setDraft]=useState({name:'',nameEn:'',category:'special' as Category,tagline:'',properties:'',description:''});
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const blip=()=>{playGlobalClickSound();onPlaySound?.(620,.06);};
  useEffect(()=>{const restore=()=>setStored(readStoredList(KEY,defaults(),normalise));window.addEventListener('omnis-backup-restored',restore);return()=>window.removeEventListener('omnis-backup-restored',restore);},[]);
  const requestDelete=(realmId:string)=>{
    if(dimensions.length<=1){
      setNotice('최소 1개의 차원은 유지되어야 합니다.');
      return;
    }
    setConfirmDeleteId(realmId);
  };
  const executeDelete=(realmId:string)=>{
    if(dimensions.length<=1){
      setNotice('최소 1개의 차원은 유지되어야 합니다.');
      return;
    }
    const updated=dimensions.filter(d=>d.id!==realmId);
    try{
      persistStoredList(KEY,updated,stored.issue);
      setStored({items:updated,issue:''});
      if(selectedId===realmId){
        setSelectedId(updated[0]?.id||'elysium');
      }
      setNotice('');
      blip();
    }catch{
      setNotice('차원을 삭제하지 못했어요.');
    }
  };
  const filtered=useMemo(()=>{
    const q=query.trim().toLowerCase();const list=dimensions.filter(d=>(filter==='all'||d.category===filter)&&(!q||`${d.name} ${d.nameEn} ${d.tagline} ${d.description}`.toLowerCase().includes(q)));
    if(sort==='name')list.sort((a,b)=>a.name.localeCompare(b.name,'ko'));
    if(sort==='grade')list.sort((a,b)=>Object.keys(labels).indexOf(a.category)-Object.keys(labels).indexOf(b.category));
    return list;
  },[dimensions,filter,query,sort]);
  const pages=Math.max(1,Math.ceil(filtered.length/8));const safePage=Math.min(page,pages);
  const cards=filtered.slice((safePage-1)*8,safePage*8);
  const selected=dimensions.find(d=>d.id===selectedId)||dimensions[0];
  const show=(d:DimensionRealm)=>{setSelectedId(d.id);setTab('overview');setModal('detail');blip();};
  const create=(e:React.FormEvent)=>{
    e.preventDefault();if(!draft.name.trim())return;
    const d:DimensionRealm={...draft,id:`dim-${crypto.randomUUID()}`,name:draft.name.trim(),nameEn:draft.nameEn.trim()||'New Realm',categoryLabel:labels[draft.category],
      grade:labels[draft.category],image:'/assets/aistudio/multiverse/unknown_card.png',icons:['✧','◇','✦'],linkedRealmIds:['elysium']};
    try{const items=[d,...dimensions];persistStoredList(KEY,items,stored.issue);setStored({items,issue:''});setSelectedId(d.id);setFilter('all');setQuery('');setPage(1);setModal(null);
      setDraft({name:'',nameEn:'',category:'special',tagline:'',properties:'',description:''});blip();
      onAddLore?.({title:`[신규 차원] ${d.name}`,summary:d.description,tags:['멀티버스','차원',d.categoryLabel]});
    }catch{setNotice('차원을 저장하지 못했어요. 기존 자료는 유지했어요.');}
  };
  const navigate=(v:ArchiveViewType)=>{blip();onNavigateView(v);};
  return <div className="multiverse-archive" data-world-archive="true">
    <section className="realm-window">
      <header className="realm-heading"><div><Orbit className="realm-orbit"/><h1>다중 차원 아카이브<small>MULTIVERSE ARCHIVE</small></h1><p>서로 다른 법칙과 시간이 흐르는,<br/>여러 세계가 공존하는 시리아나의 멀티버스</p></div>
        <div className="realm-actions"><button onClick={()=>navigate('index')}><ChevronLeft size={16}/>메인 인덱스로 나가기</button><button onClick={()=>{setModal('add');blip();}}><Settings size={16}/>차원 관리</button><button onClick={()=>{setModal('graph');blip();}}><Share2 size={16}/>차원 관계도</button><button onClick={()=>{setModal('rules');blip();}}><Scale size={16}/>차원 이동 규칙</button><button onClick={()=>navigate('world_ai')}><Sparkles size={16}/>AI 검수 도구</button></div>
      </header>
      <div className="realm-body">
      <main className="realm-main">
      <div className="realm-filters"><div role="group" aria-label="차원 분류">{(['all',...Object.keys(labels)] as const).map(k=>{
        const key=k as Category|'all';const Icon=key==='all'?LayoutGrid:key==='main'?Crown:key==='primary'?Sparkles:key==='special'?Layers:Orbit;
        return <button key={key} aria-pressed={filter===key} className={filter===key?'is-active':''} onClick={()=>{setFilter(key);setPage(1);blip();}}><Icon size={16}/>{key==='all'?'전체 차원':labels[key]+(key==='unknown'?'':' 차원')} ({key==='all'?dimensions.length:dimensions.filter(d=>d.category===key).length})</button>;
      })}</div><div className="realm-view-toggle"><button aria-label="목록 보기" aria-pressed={view==='list'} onClick={()=>setView('list')}><List size={19}/></button><button aria-label="격자 보기" aria-pressed={view==='grid'} onClick={()=>setView('grid')}><LayoutGrid size={19}/></button></div></div>
      {(stored.issue||notice)&&<p className="realm-notice" role="status">{stored.issue||notice}</p>}
      <div className="realm-card-scroll"><div className={`realm-cards ${view==='list'?'is-list':''}`}>
        {cards.map(d=><div key={d.id} role="button" tabIndex={0} className={`realm-card ${d.id===selectedId?'is-selected':''}`} onClick={()=>{setSelectedId(d.id);blip();}} onDoubleClick={()=>show(d)} onKeyDown={(e)=>{if(e.key==='Enter'||e.key===' '){setSelectedId(d.id);blip();}}} aria-pressed={d.id===selectedId} aria-label={`${d.name} 차원 선택`}>
          <div className="realm-landscape">
            <button
              type="button"
              onClick={(e)=>{
                e.stopPropagation();
                e.preventDefault();
                requestDelete(d.id);
              }}
              className="absolute top-1.5 left-1.5 z-20 opacity-80 hover:opacity-100 p-1 rounded bg-[#11081fcd] border border-red-400/50 text-red-300 hover:text-white hover:bg-red-900 transition-all shadow-md cursor-pointer flex items-center justify-center"
              title={`${d.name} 차원 삭제`}
              aria-label={`${d.name} 차원 삭제`}
            >
              <Trash2 size={12} />
            </button>
            <img loading="lazy" src={d.image} alt=""/><span className={`realm-badge ${d.category}`}>{d.category==='main'?<Crown size={14}/>:<Sparkles size={13}/>} {d.categoryLabel}</span>
          </div>
          <div className="realm-card-copy"><h2>{d.name} <span>({d.nameEn})</span></h2><p>{d.tagline||'새롭게 기록된 차원'}</p><div className="realm-card-icons">{d.icons.slice(0,3).map((ic,i)=><span key={i}>{ic}</span>)}<ArrowRight size={15}/></div></div>
        </div>)}
        <button className="realm-add-card" onClick={()=>{setModal('add');blip();}}><Plus size={45}/><strong>새로운 차원 추가</strong><small>새로운 세계를 기록하세요</small></button>
      </div>{!cards.length&&<p className="realm-empty">검색 결과가 없어요. 다른 이름으로 찾아보세요.</p>}</div>
      <footer className="realm-pagination"><button aria-label="이전 페이지" disabled={safePage===1} onClick={()=>{setPage(safePage-1);blip();}}><ChevronLeft size={20}/></button><div>{Array.from({length:pages},(_,i)=><button key={i} aria-label={`${i+1}페이지`} aria-current={safePage===i+1?'page':undefined} onClick={()=>{setPage(i+1);blip();}}/>)}</div><button aria-label="다음 페이지" disabled={safePage===pages} onClick={()=>{setPage(safePage+1);blip();}}><ChevronRight size={20}/></button><span>{safePage} / {pages}</span></footer>
      <button className="realm-mobile-open realm-primary" onClick={()=>{if(selected){localStorage.setItem('selected_dimension_id',selected.id);navigate('world_detail');}}}>{selected?.name} 차원 열기<ArrowRight size={16}/></button>
      </main>
      {selected && <aside className="realm-info" aria-label="선택된 차원 정보">
        <header className="flex items-center justify-between">
          <div className="flex items-center gap-1.5">
            <Globe size={18}/>
            <h2>선택된 차원 정보</h2>
          </div>
          <div className="flex items-center gap-2">
            <small>WORLD INFO</small>
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                requestDelete(selected.id);
              }}
              className="flex items-center gap-1 text-[11px] text-red-300 hover:text-white bg-red-950/70 hover:bg-red-900 border border-red-500/50 px-2 py-0.5 rounded transition-colors cursor-pointer"
              title={`${selected.name} 차원 삭제`}
            >
              <Trash2 size={13}/>
              <span>삭제</span>
            </button>
          </div>
        </header>
        <div className="realm-info-scroll">
          <div className="realm-info-landscape"><img src={selected.image} alt={selected.name}/><span><Crown size={14}/>{selected.categoryLabel} 차원</span></div>
          <h3>{selected.name} <span>({selected.nameEn})</span></h3>
          <p className="realm-info-meta">✧ 차원 등급 : {selected.grade}　 |　 성질 : {selected.properties}</p>
          <p className="realm-info-description">{selected.description||selected.tagline||'아직 기록된 설명이 없어요.'}</p>
          <section className="realm-info-section"><h4>✧ 주요 기능</h4><div className="realm-info-quick">{detailTabs.map(t=><button key={t.id} onClick={()=>{setTab(t.id);setModal('detail');blip();}}><t.icon size={17}/>{t.label}</button>)}</div></section>
          <section className="realm-info-section realm-info-links"><h4>✧ 연관 차원 / 연결 관계 <small>LINKED REALMS</small></h4><div>{selected.linkedRealmIds.map((id,index)=>{const d=dimensions.find(v=>v.id===id);return d?<React.Fragment key={id}>{index>0&&<ArrowRight size={15}/>}<button title={`${d.name} 선택`} onClick={()=>{setSelectedId(d.id);blip();}}><img src={d.image} alt={d.name}/></button></React.Fragment>:null;})}<button className="realm-link-add" aria-label="차원 연결 관계 보기" onClick={()=>setModal('graph')}><Plus size={22}/></button></div></section>
        </div>
        <button className="realm-info-open" onClick={()=>{if(selected){localStorage.setItem('selected_dimension_id',selected.id);navigate('world_detail');}}}>이 차원 열기<ArrowRight size={23}/></button>
      </aside>}
      </div>
    </section>
    {modal==='add'&&<Modal title="차원 관리 및 신규 추가" close={()=>setModal(null)}>
      <div className="flex flex-col gap-5 text-xs">
        <div className="border-b border-[#a667b755] pb-4">
          <div className="flex items-center justify-between mb-2">
            <h3 className="font-bold text-sm text-[#f1bcff] flex items-center gap-1.5">
              <Settings size={15}/>
              <span>등록된 차원 목록 ({dimensions.length}개)</span>
            </h3>
            <small className="text-[10px] text-[#c89bd8]">마지막 1개는 보존됨</small>
          </div>
          <div className="max-h-44 overflow-y-auto space-y-1.5 pr-1">
            {dimensions.map(d => (
              <div key={d.id} className="flex items-center justify-between p-2 bg-[#120720] border border-[#a873b344] rounded-lg hover:border-[#e0abea] transition-colors">
                <div className="flex items-center gap-2 min-w-0">
                  <span className="text-xs font-bold text-purple-100 truncate">{d.name} <small className="text-purple-300/70 font-normal">({d.nameEn})</small></span>
                  <span className="text-[10px] px-1.5 py-0.5 rounded border border-purple-400/40 bg-purple-950/60 text-purple-300 flex-shrink-0">{d.categoryLabel}</span>
                </div>
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    requestDelete(d.id);
                  }}
                  className="flex items-center gap-1 text-xs text-red-300 hover:text-white bg-red-950/60 hover:bg-red-900 border border-red-500/40 px-2.5 py-1 rounded transition-colors cursor-pointer flex-shrink-0"
                  title={`${d.name} 차원 삭제`}
                >
                  <Trash2 size={13}/>
                  <span>삭제</span>
                </button>
              </div>
            ))}
          </div>
        </div>

        <form className="realm-form" onSubmit={create}>
          <h3 className="font-bold text-sm text-[#f1bcff] flex items-center gap-1.5">
            <Plus size={15}/>
            <span>새로운 차원 추가</span>
          </h3>
          <div className="realm-form-pair"><label>차원 이름<input required maxLength={100} value={draft.name} onChange={e=>setDraft({...draft,name:e.target.value})}/></label><label>영문 이름<input maxLength={100} value={draft.nameEn} onChange={e=>setDraft({...draft,nameEn:e.target.value})}/></label></div>
          <div className="realm-form-pair"><label>차원 분류<select value={draft.category} onChange={e=>setDraft({...draft,category:e.target.value as Category})}>{Object.entries(labels).map(([k,v])=><option key={k} value={k}>{v}</option>)}</select></label><label>차원 성질<input value={draft.properties} onChange={e=>setDraft({...draft,properties:e.target.value})}/></label></div>
          <label>한 줄 소개<input maxLength={180} value={draft.tagline} onChange={e=>setDraft({...draft,tagline:e.target.value})}/></label><label>상세 설정<textarea rows={3} value={draft.description} onChange={e=>setDraft({...draft,description:e.target.value})}/></label><p role="status">{notice||stored.issue}</p><button className="realm-primary" type="submit" disabled={!!stored.issue}>차원 저장</button>
        </form>
      </div>
    </Modal>}
    {modal==='detail'&&selected&&<Modal title={`${selected.name} · ${selected.nameEn}`} close={()=>setModal(null)}>
      <img className="realm-detail-image" src={selected.image} alt={selected.name}/><div className="realm-detail-meta">{selected.grade} 차원　·　{selected.properties}</div>
      <nav className="realm-detail-tabs" aria-label="차원 상세 항목">{detailTabs.map(t=><button key={t.id} className={tab===t.id?'is-active':''} onClick={()=>setTab(t.id)}><t.icon size={15}/>{t.label}</button>)}</nav>
      <div className="realm-detail-text">{tab==='overview'?<p>{selected.overview||selected.description||'아직 기록된 개요가 없어요.'}</p>:Array.isArray(selected[tab])?<ul>{(selected[tab] as string[]).map((v,i)=><li key={i}>{v}</li>)}</ul>:<p>{selected[tab]||'아직 기록된 설정이 없어요.'}</p>}</div>
      <div className="realm-links"><strong>연관 차원 / 연결 관계</strong><div>{selected.linkedRealmIds.map(id=>{const d=dimensions.find(x=>x.id===id);return d?<button key={id} onClick={()=>show(d)}><img src={d.image} alt=""/>{d.name}<ArrowRight size={14}/></button>:null;})}</div></div>
      <button className="realm-primary" onClick={()=>navigate('world_editor')}>세계관 설정 편집<ArrowRight size={16}/></button>
    </Modal>}
    {modal==='graph'&&<Modal title="차원 관계도" close={()=>setModal(null)}><p className="realm-detail-text">차원을 선택하면 해당 차원에 기록된 연결 관계를 확인할 수 있어요.</p><div className="realm-graph">{dimensions.map(d=><div key={d.id}><button onClick={()=>show(d)}>{d.name}</button><ArrowRight size={16}/><span>{d.linkedRealmIds.map(id=><button key={id} onClick={()=>{const target=dimensions.find(x=>x.id===id);if(target)show(target);}}>{dimensions.find(x=>x.id===id)?.name||id}</button>)}</span></div>)}</div></Modal>}
    {modal==='rules'&&<Modal title="차원 이동 규칙" close={()=>setModal(null)}><div className="realm-detail-text"><h3>각 차원의 법칙</h3><p>서로 다른 법칙과 시간이 흐르는 세계를 이동할 때는 도착할 차원의 규칙을 확인하세요.</p>{dimensions.filter(d=>d.rules).map(d=><section key={d.id}><h3>{d.name}</h3><p>{d.rules}</p></section>)}</div></Modal>}
    {confirmDeleteId && (
      <div
        className="fixed inset-0 z-50 bg-black/75 backdrop-blur-xs flex items-center justify-center p-4"
        onClick={() => setConfirmDeleteId(null)}
      >
        <div
          className="w-full max-w-xs bg-[#180a29] border-2 border-[#d49bf3] rounded-xl p-4 shadow-[0_0_30px_rgba(212,155,243,0.4)] text-purple-100 font-sans space-y-3 relative text-center"
          onClick={e => e.stopPropagation()}
        >
          <div className="flex justify-center text-pink-400">
            <Trash2 size={28} />
          </div>
          <div>
            <h4 className="font-bold text-sm text-[#f1bcff]">차원 삭제 확인</h4>
            <p className="text-xs text-purple-200/80 mt-1">
              <strong className="text-white">'{dimensions.find(d => d.id === confirmDeleteId)?.name}'</strong> 차원을 정말 삭제할까요?
            </p>
          </div>
          <div className="flex justify-center gap-2 pt-1">
            <button
              type="button"
              onClick={() => setConfirmDeleteId(null)}
              className="px-3 py-1.5 rounded-lg bg-[#2b173d] text-purple-200 border border-[#a873b344] hover:bg-[#3d2057] text-xs font-medium cursor-pointer transition-colors"
            >
              취소
            </button>
            <button
              type="button"
              onClick={() => {
                const id = confirmDeleteId;
                setConfirmDeleteId(null);
                executeDelete(id);
              }}
              className="px-3.5 py-1.5 rounded-lg bg-gradient-to-r from-pink-600 to-purple-600 hover:from-pink-500 hover:to-purple-500 text-white font-bold text-xs shadow-[0_0_12px_rgba(217,70,239,0.5)] cursor-pointer transition-all"
            >
              삭제 확인
            </button>
          </div>
        </div>
      </div>
    )}
  </div>;
}
