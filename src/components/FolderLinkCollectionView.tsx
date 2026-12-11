import React, { useMemo, useRef, useState } from 'react';
import { Bookmark, Check, Copy, ExternalLink, Globe, Link2, Plus, Search, Tag, Trash2, X } from 'lucide-react';
import type { BookmarkLink } from '../utils/idbStorage';
import { InteriorNav } from './CyberInterior';

interface FolderLinkCollectionViewProps {
  folderId: string; folderName: string; bookmarks: BookmarkLink[];
  onAddBookmark: (data: { title: string; url: string; description?: string; tags?: string[] }) => void;
  onDeleteBookmark: (id: string) => void;
  onPlaySound?: (freq: number, duration?: number) => void;
}
export const FolderLinkCollectionView: React.FC<FolderLinkCollectionViewProps> = ({folderId, folderName, bookmarks, onAddBookmark, onDeleteBookmark, onPlaySound}) => {
  const [query, setQuery] = useState('');
  const [tag, setTag] = useState('all');
  const [adding, setAdding] = useState(false);
  const [copied, setCopied] = useState<string | null>(null);
  const [notice, setNotice] = useState('');
  const formRef = useRef<HTMLFormElement>(null);
  const own = useMemo(() => bookmarks.filter(item => item.folderId === folderId), [bookmarks, folderId]);
  const tags = useMemo(() => Array.from(new Set(own.flatMap(item => item.tags || []))), [own]);
  const nav = useMemo(() => [{id:'all', label:'전체', icon:Bookmark, count:own.length}, ...tags.map(t => ({id:t, label:t, icon:Tag, count:own.filter(item => item.tags?.includes(t)).length}))], [own,tags]);
  const selectedTag = tags.includes(tag) ? tag : 'all';
  const filtered = useMemo(() => own.filter(item => (selectedTag === 'all' || item.tags?.includes(selectedTag)) &&
    [item.title,item.url,item.description,...(item.tags || [])].filter(Boolean).join(' ').toLowerCase().includes(query.trim().toLowerCase())), [own, selectedTag, query]);
  const submit = (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault(); const data = new FormData(e.currentTarget);
    let url = String(data.get('url') || '').trim();
    if (!/^https?:\/\//i.test(url)) url = `https://${url}`;
    try { const parsed = new URL(url); if (!['http:','https:'].includes(parsed.protocol)) throw new Error(); }
    catch { setNotice('올바른 웹 주소를 입력해 주세요.'); return; }
    onAddBookmark({title:String(data.get('title') || '').trim() || new URL(url).hostname, url,
      description:String(data.get('description') || '').trim() || undefined,
      tags:String(data.get('tags') || '').split(',').map(t=>t.trim()).filter(Boolean)});
    setAdding(false); setNotice('링크를 추가했어요.'); onPlaySound?.(720,.06);
  };
  const hostname = (url: string) => {try {return new URL(url).hostname.replace(/^www\./,'');} catch{return url;}};
  return <div className="cyber-interior link-interior" data-interior="link">
    <aside className="interior-sidebar">
      <label className="interior-search"><Search size={14}/><input aria-label="링크 검색" placeholder="링크 검색…" value={query} onChange={e=>setQuery(e.target.value)}/></label>
      <InteriorNav label="링크 태그" items={nav} active={selectedTag} onSelect={setTag}/>
      <div className="interior-sidebar-note"><Link2 size={23}/><span>나의 자료 수집함</span><small>{own.length}개의 링크</small></div>
    </aside>
    <section className="interior-main">
      <div className="interior-section-heading"><span><Link2 size={15}/>{folderName}</span><button type="button" className="interior-button" onClick={()=>setAdding(true)}><Plus size={14}/>링크 추가</button></div>
      {notice && <p className="interior-notice" role="status">{notice}<button type="button" aria-label="알림 닫기" onClick={()=>setNotice('')}><X size={12}/></button></p>}
      <div className="interior-scroll">
        <div className="link-card-grid">
          {filtered.map(item=><article key={item.id} className="interior-link-card">
            <div className="link-card-symbol"><Globe size={26}/><span>{hostname(item.url)}</span><a href={item.url} target="_blank" rel="noopener noreferrer" title={`${item.title} 열기`} aria-label={`${item.title} 열기`}><ExternalLink size={15}/></a></div>
            <h3>{item.title}</h3>{item.description && <p className="link-card-description">{item.description}</p>}
            <a className="link-card-url" href={item.url} target="_blank" rel="noopener noreferrer">{item.url}</a>
            <footer><div className="link-card-tags">{item.tags?.map(t=><span key={t}>{t}</span>)}</div><button type="button" title="URL 클립보드 복사" aria-label={`${item.title} 주소 복사`} onClick={async()=>{try{await navigator.clipboard.writeText(item.url);setCopied(item.id);setNotice('주소를 복사했어요.');}catch{setNotice('주소를 복사하지 못했어요. 링크 주소를 직접 선택해 주세요.');}}}>{copied===item.id?<Check size={14}/>:<Copy size={14}/>}</button><button type="button" title="링크 삭제" aria-label={`${item.title} 삭제`} className="interior-danger" onClick={()=>onDeleteBookmark(item.id)}><Trash2 size={14}/></button></footer>
          </article>)}
          <button type="button" className="interior-link-add" onClick={()=>setAdding(true)}><Plus size={28}/><span>링크 추가</span><small>주소와 설명을 간단히 남겨요</small></button>
        </div>
        {!filtered.length && own.length>0 && <p className="interior-empty-note">검색 조건에 맞는 링크가 없어요.</p>}
      </div>
    </section>
    {adding && <div className="interior-modal-overlay" role="dialog" aria-modal="true" aria-label="링크 추가"><form ref={formRef} className="interior-modal" onSubmit={submit}>
      <div className="interior-section-heading"><span><Link2 size={16}/>링크 추가</span><button type="button" aria-label="링크 추가 닫기" onClick={()=>setAdding(false)}><X size={18}/></button></div>
      <label>웹 주소<input name="url" placeholder="https://…" required autoFocus/></label>
      <label>이름<input name="title" placeholder="비워두면 사이트 이름을 사용해요"/></label>
      <label>설명<textarea name="description" rows={3} placeholder="참고할 내용을 적어 주세요"/></label>
      <label>태그<input name="tags" placeholder="학습, 작업, 자료 (쉼표로 구분)"/></label>
      {notice && <p role="status">{notice}</p>}
      <div className="interior-form-actions"><button type="button" onClick={()=>setAdding(false)}>취소</button><button type="submit" className="interior-button">저장</button></div>
    </form></div>}
  </div>;
};
