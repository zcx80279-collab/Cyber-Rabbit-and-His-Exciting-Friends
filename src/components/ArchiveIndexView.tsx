import React, { useState, useEffect, useRef } from 'react';
import { InteriorNav } from './CyberInterior';
import {
  Users,
  Globe,
  BookOpen,
  MessageSquare,
  FileText,
  Image as ImageIcon,
  Ticket,
  Plus,
  FolderOpen,
  Settings,
  Star,
  Pin,
  Sparkles,
  ChevronRight,
  ExternalLink,
  Upload,
  RotateCcw,
  ArrowLeft,
  LayoutGrid,
  Wand2,
} from 'lucide-react';
import { INITIAL_LORE_ENTRIES, LoreEntry } from '../data/loreData';
import { compressImageFile, dataUrlToBlob, blobToDataUrl } from '../utils/characterArchiveStorage';
import { getImage, saveImage, deleteImage } from '../utils/imageStorage';

import { playGlobalClickSound } from '../utils/cyberSoundManager';

export const DEFAULT_ARCHIVE_HERO_IMAGE = '/assets/aistudio/file_000000008fa48206be610601eaafcb9c_ea5625b2.png';

export interface RecentArchiveItem {
  id: string;
  category: 'CHARACTER' | 'WORLD' | 'STORY' | 'SCRAP' | 'SYSTEM';
  title: string;
  updatedAt: string;
  imageUrl?: string;
  targetView?: 'multiverse' | 'world_documents' | 'index' | 'profile' | 'profile_detail' | 'world' | 'STORY' | 'WORLD' | 'CHARACTER' | 'SCRAP' | 'GALLERY' | 'EVENTS' | 'PERSONA';
}

interface ArchiveIndexViewProps {
  onNavigateView: (view: 'multiverse' | 'world_documents' | 'world_ai' | 'sub_story_ai' | 'writing_studio' | 'dual_mode' | 'index' | 'profile' | 'profile_detail' | 'world' | 'STORY' | 'WORLD' | 'CHARACTER' | 'SCRAP' | 'GALLERY' | 'EVENTS' | 'PERSONA') => void;
  onPlaySound?: (freq: number, duration?: number) => void;
  onAddLore?: (data: { title: string; summary: string; folderId?: string; tags?: string[] }) => void;
}

export const ArchiveIndexView: React.FC<ArchiveIndexViewProps> = ({
  onNavigateView,
  onPlaySound,
  onAddLore,
}) => {
  const [recentItems, setRecentItems] = useState<RecentArchiveItem[]>([]);
  const [showAddModal, setShowAddModal] = useState<boolean>(false);
  const [newTitle, setNewTitle] = useState('');
  const [newCategory, setNewCategory] = useState<'STORY' | 'WORLD' | 'CHARACTER' | 'SCRAP'>('STORY');
  const [newSummary, setNewSummary] = useState('');

  const playBlip = (freq = 640, dur = 0.07) => {
    playGlobalClickSound();
    if (onPlaySound) {
      onPlaySound(freq, dur);
    }
  };

  const [heroImage, setHeroImage] = useState<string>(DEFAULT_ARCHIVE_HERO_IMAGE);
  const [hasCustomBg, setHasCustomBg] = useState<boolean>(false);

  useEffect(() => {
    let active = true;
    const loadHeroImage = async () => {
      try {
        const saved = await getImage('index_hero_image');
        if (saved && active) {
          const data = await blobToDataUrl(saved);
          if (active) {
            setHeroImage(data);
            setHasCustomBg(true);
            return;
          }
        }
      } catch (err) {
        console.warn('Archive image load from indexedDB failed:', err);
      }

      try {
        const savedLocal = localStorage.getItem('omnis_index_hero_image');
        if (savedLocal && active) {
          setHeroImage(savedLocal);
          setHasCustomBg(true);
          return;
        }
      } catch {}

      if (active) {
        setHeroImage(DEFAULT_ARCHIVE_HERO_IMAGE);
        setHasCustomBg(false);
      }
    };
    const refresh = () => { void loadHeroImage().catch(error => console.warn('Archive image load failed:', error)); };
    refresh();
    window.addEventListener('omnis-backup-restored', refresh);
    return () => { active = false; window.removeEventListener('omnis-backup-restored', refresh); };
  }, []);
  
  const heroInputRef = useRef<HTMLInputElement>(null);
  
  const handleHeroImageUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    try {
      const compressed = await compressImageFile(file, 1920, 1080, 0.85);
      if (compressed) {
        await saveImage('index_hero_image', dataUrlToBlob(compressed));
        try {
          localStorage.setItem('omnis_index_hero_image', compressed);
        } catch {}
        setHeroImage(compressed);
        setHasCustomBg(true);
        playBlip(880, 0.1);
      }
    } catch (err) {
      console.warn('[ArchiveIndex] Image compression warning:', err);
    }
    e.target.value = '';
  };

  const handleResetHeroImage = async () => {
    try {
      await deleteImage('index_hero_image');
    } catch (err) {
      console.warn('[ArchiveIndex] Image delete error:', err);
    }
    try {
      localStorage.removeItem('omnis_index_hero_image');
    } catch {}
    setHeroImage(DEFAULT_ARCHIVE_HERO_IMAGE);
    setHasCustomBg(false);
    playBlip(520, 0.1);
  };

  // 실시간 최신 글 3개 연동 로직
  const loadRecentArchives = () => {
    try {
      const resultItems: RecentArchiveItem[] = [];

      // 1. 시리아나 캐릭터 기본 프로필 (최우선 최신 갱신)
      resultItems.push({
        id: 'recent-siriana-profile',
        category: 'CHARACTER',
        title: 'SIRIANA (시리아나)',
        updatedAt: '2026.10.31',
        imageUrl: '/assets/aistudio/1793230512950_1__1__1d7eec28.png',
        targetView: 'profile',
      });

      // 2. 미분류 스크랩 및 사용자가 새로 등록한 글 수집
      const scrapsRaw = localStorage.getItem('omnis_unclassified_scraps');
      if (scrapsRaw) {
        const scraps = JSON.parse(scrapsRaw);
        if (Array.isArray(scraps)) {
          scraps.forEach((s: any) => {
            let cat: RecentArchiveItem['category'] = 'SCRAP';
            if (s.tags?.includes('#메인스토리') || s.tags?.includes('#스토리')) cat = 'STORY';
            else if (s.tags?.includes('#세계관') || s.tags?.includes('#지역')) cat = 'WORLD';
            else if (s.tags?.includes('#캐릭터') || s.tags?.includes('#인물')) cat = 'CHARACTER';

            resultItems.push({
              id: s.id || `scrap-${Math.random()}`,
              category: cat,
              title: s.title || '새 아카이브 기록',
              updatedAt: s.createdAt
                ? String(s.createdAt).substring(0, 10).replace(/-/g, '.')
                : new Date().toLocaleDateString('ko-KR', { year: 'numeric', month: '2-digit', day: '2-digit' }).replace(/\s/g, '').replace(/\.$/, ''),
              imageUrl: s.imageUrl || '/assets/aistudio/1793250877272_856726df.png',
            });
          });
        }
      }

      // 3. 기본 loreData entry 수집
      INITIAL_LORE_ENTRIES.forEach((entry: LoreEntry) => {
        let cat: RecentArchiveItem['category'] = 'STORY';
        if (entry.category === '인물') cat = 'CHARACTER';
        else if (entry.category === '지역' || entry.category === '세계관' || entry.category === '세력') cat = 'WORLD';
        else if (entry.category === '기술' || entry.category === '사건') cat = 'STORY';

        resultItems.push({
          id: entry.id,
          category: cat,
          title: entry.title,
          updatedAt: entry.updatedAt || '2026.10.29',
          imageUrl: entry.imageUrl || '/assets/aistudio/1793250877272_856726df.png',
        });
      });

      // 중복 제거 및 최신 날짜 순으로 정렬 후 딱 최신 3개만 추출
      const uniqueMap = new Map<string, RecentArchiveItem>();
      resultItems.forEach((item) => {
        if (!uniqueMap.has(item.title)) {
          uniqueMap.set(item.title, item);
        }
      });

      const sorted = Array.from(uniqueMap.values()).slice(0, 3);
      setRecentItems(sorted);
    } catch {
      // 폴백 3개
      setRecentItems([
        {
          id: 'rec-1',
          category: 'CHARACTER',
          title: 'SIRIANA (시리아나)',
          updatedAt: '2026.10.31',
          imageUrl: '/assets/aistudio/1793230512950_1__1__1d7eec28.png',
          targetView: 'profile',
        },
        {
          id: 'rec-2',
          category: 'WORLD',
          title: '신목의 나라 - 엘리시움',
          updatedAt: '2026.10.30',
          imageUrl: '/assets/aistudio/file_000000008fa48206be610601eaafcb9c_ea5625b2.png',
          targetView: 'world',
        },
        {
          id: 'rec-3',
          category: 'STORY',
          title: '메인 챕터 : 01 - 시작',
          updatedAt: '2026.10.29',
          imageUrl: '/assets/aistudio/1793230512950_1__1__1d7eec28.png',
          targetView: 'STORY',
        },
      ]);
    }
  };

  useEffect(() => {
    loadRecentArchives();
    const handleUpdate = () => {
      loadRecentArchives();
      try {
        const savedHero = localStorage.getItem('omnis_index_hero_image');
        if (savedHero) {
          setHeroImage(savedHero);
          setHasCustomBg(true);
        } else {
          void getImage('index_hero_image').then(async (saved) => {
            if (saved) {
              const data = await blobToDataUrl(saved);
              setHeroImage(data);
              setHasCustomBg(true);
            } else {
              setHeroImage(DEFAULT_ARCHIVE_HERO_IMAGE);
              setHasCustomBg(false);
            }
          });
        }
      } catch {}
    };
    window.addEventListener('omnis-backup-restored', handleUpdate);
    window.addEventListener('storage', handleUpdate);
    return () => {
      window.removeEventListener('omnis-backup-restored', handleUpdate);
      window.removeEventListener('storage', handleUpdate);
    };
  }, []);

  const handleAddNewEntry = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newTitle.trim()) return;

    playBlip(880, 0.1);
    const dateStr = new Date().toLocaleDateString('ko-KR', { year: 'numeric', month: '2-digit', day: '2-digit' }).replace(/\s/g, '').replace(/\.$/, '');

    const newScrapItem = {
      id: `user-lore-${Date.now()}`,
      title: newTitle.trim(),
      content: newSummary.trim() || `${newTitle}에 관한 새로운 기록이 작성되었습니다.`,
      description: `${newCategory} 분류의 신규 아카이브 엔트리`,
      tags: [`#${newCategory}`, '#아카이브', '#신규'],
      createdAt: dateStr,
      imageUrl: '/assets/aistudio/1793250877272_856726df.png',
    };

    try {
      const scrapsRaw = localStorage.getItem('omnis_unclassified_scraps');
      const scraps = scrapsRaw ? JSON.parse(scrapsRaw) : [];
      localStorage.setItem('omnis_unclassified_scraps', JSON.stringify([newScrapItem, ...scraps]));
      window.dispatchEvent(new Event('omnis-backup-restored'));
    } catch {}

    if (onAddLore) {
      onAddLore({
        title: newTitle.trim(),
        summary: newSummary.trim() || '새로운 아카이브 엔트리 기록',
        tags: [`#${newCategory}`, '#아카이브'],
      });
    }

    setNewTitle('');
    setNewSummary('');
    setShowAddModal(false);
    loadRecentArchives();
  };

  return (
    <div
      className="cyber-interior archive-interior"
      data-interior="archive"
      style={hasCustomBg ? {
        backgroundImage: `linear-gradient(rgba(16, 10, 26, 0.85), rgba(16, 10, 26, 0.92)), url(${heroImage})`,
        backgroundSize: 'cover',
        backgroundPosition: 'center',
        backgroundRepeat: 'no-repeat',
      } : undefined}
    >
      <aside className="interior-sidebar neon-border-glow" style={{ borderRight: '1px solid transparent', borderImage: 'linear-gradient(to bottom, #00f3ff, #f472b6) 1' }}>
        <div className="interior-sidebar-label"><FolderOpen size={18}/><span>ARCHIVE<br/><small>세계의 기록</small></span></div>
        <InteriorNav label="아카이브 메뉴" active="world" onSelect={id=>{playBlip();onNavigateView(id as any);}} items={[
          {id:'world',label:'세계관',icon:Globe}, {id:'multiverse',label:'차원 목록',icon:Globe}, {id:'profile',label:'인물',icon:Users},
          {id:'STORY',label:'메인 스토리',icon:BookOpen}, {id:'world_ai',label:'AI 도구',icon:Sparkles},
        ]}/>
        <button type="button" className="interior-button archive-add-button cyber-interactive" onClick={()=>setShowAddModal(true)}><Plus size={14}/>새 기록</button>
      </aside>
      <section className="interior-main archive-main">
        <div className="archive-hero interior-panel">
          <img src={heroImage} alt="아카이브 대표 배경 이미지" style={{ objectFit: 'cover' }} decoding="async"/>
          <div className="archive-hero-shade"/>
          <svg className="archive-orbits" viewBox="0 0 400 260" fill="none" aria-hidden="true"><ellipse cx="225" cy="130" rx="130" ry="46" transform="rotate(-24 225 130)"/><ellipse cx="225" cy="130" rx="96" ry="77" transform="rotate(30 225 130)"/><path d="M58 210L334 38M112 26L307 224"/><circle cx="225" cy="130" r="3"/></svg>
          <div className="archive-hero-title"><small>OMNIS_CORE // RECORDS</small><h2 style={{ fontFamily: "'Rajdhani', sans-serif", textShadow: '0 0 10px #ff00ff, 0 0 20px #ff00ff' }}>WORLD<br/>ARCHIVE</h2><p>세계가 쌓이는 곳</p></div>
          <button type="button" className="archive-hero-open cyber-interactive" onClick={()=>onNavigateView('multiverse')}>세계관 열기<ChevronRight size={15}/></button>
          <div className="absolute top-2 right-2 flex items-center gap-1.5 z-10">
            <button
              type="button"
              className="flex items-center gap-1 px-2 py-1 text-[11px] bg-[#130a20bd] hover:bg-[#2b173dbd] border border-[#c39ed345] hover:border-[#e5a2ff] text-[#e1b8f2] hover:text-white rounded transition-colors shadow-sm cursor-pointer cyber-interactive"
              title="아카이브 배경 이미지 업로드"
              aria-label="아카이브 배경 이미지 업로드"
              onClick={() => heroInputRef.current?.click()}
            >
              <Upload size={13} />
              <span className="text-[10px]">배경 변경</span>
            </button>
            <button
              type="button"
              disabled={!hasCustomBg}
              className={`flex items-center gap-1 px-2 py-1 text-[11px] bg-[#130a20bd] border border-[#c39ed345] rounded transition-colors shadow-sm cyber-interactive ${
                hasCustomBg
                  ? 'hover:bg-[#2b173dbd] hover:border-[#f4a3dc] text-[#d4b0e8] hover:text-white cursor-pointer'
                  : 'opacity-40 text-[#8c749c] cursor-not-allowed'
              }`}
              title={hasCustomBg ? '기본 배경으로 복원' : '현재 기본 배경입니다'}
              aria-label="기본 배경 복원"
              onClick={handleResetHeroImage}
            >
              <RotateCcw size={13} />
              <span className="text-[10px]">기본 복원</span>
            </button>
          </div>
          <input type="file" ref={heroInputRef} onChange={handleHeroImageUpload} accept="image/*" hidden/>
        </div>
        <div className="archive-quick-grid">{[
          {id:'multiverse',title:'세계관 개요',icon:Globe},
          {id:'profile',title:'인물 도감',icon:Users}, {id:'writing_studio',title:'이야기 쓰기',icon:BookOpen},
          {id:'sub_story_ai',title:'AI 서브 스토리',icon:Wand2},
        ].map(item=><button key={item.id} type="button" className="cyber-interactive" onClick={()=>onNavigateView(item.id as any)}><item.icon size={24}/><span>{item.title}</span></button>)}</div>
        <details className="archive-more"><summary className="cyber-interactive">최근 기록 <span>{recentItems.length}</span></summary><div>{recentItems.map(item=><button type="button" key={item.id} className="cyber-interactive" onClick={()=>onNavigateView(item.targetView || (item.category==='CHARACTER'?'profile':item.category==='WORLD'?'multiverse':item.category==='SCRAP'?'SCRAP':'STORY'))}><span>{item.title}</span><small>{item.updatedAt}</small><ChevronRight size={13}/></button>)}</div></details>
      </section>
      {/* 새 기록 작성 팝업 모달 */}
      {showAddModal && (
        <div
          onClick={() => setShowAddModal(false)}
          className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-4"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-md bg-[#071712] border-2 border-[#00ff9d] rounded-xl p-4 shadow-[0_0_35px_rgba(0,255,157,0.4)] text-emerald-100 font-mono relative animate-in zoom-in-95 duration-200"
          >
            <div className="flex items-center justify-between pb-2 mb-3 border-b border-[#00ff9d]/30 text-xs font-bold text-[#00ff9d]">
              <span className="flex items-center gap-1.5">
                <Plus className="w-4 h-4 text-[#00ff9d]" />
                새 아카이브 엔트리 작성
              </span>
              <button
                type="button"
                onClick={() => setShowAddModal(false)}
                className="text-emerald-400 hover:text-white text-xs px-2 py-0.5 rounded bg-emerald-950 border border-emerald-500/40 cursor-pointer"
              >
                닫기 ✕
              </button>
            </div>

            <form onSubmit={handleAddNewEntry} className="space-y-3 text-xs">
              <div>
                <label className="block text-[10px] text-[#00ff9d] font-bold mb-1">
                  제목 (TITLE)
                </label>
                <input
                  type="text"
                  required
                  placeholder="예: 메인 챕터 02 - 네온 그린의 각성"
                  value={newTitle}
                  onChange={(e) => setNewTitle(e.target.value)}
                  className="w-full bg-[#030d0a] border border-emerald-500/50 rounded px-3 py-1.5 text-emerald-100 focus:outline-none focus:border-[#00ff9d]"
                />
              </div>

              <div>
                <label className="block text-[10px] text-[#00ff9d] font-bold mb-1">
                  분류 (CATEGORY)
                </label>
                <select
                  value={newCategory}
                  onChange={(e) => setNewCategory(e.target.value as any)}
                  className="w-full bg-[#030d0a] border border-emerald-500/50 rounded px-3 py-1.5 text-emerald-100 focus:outline-none focus:border-[#00ff9d]"
                >
                  <option value="STORY">메인 스토리 (STORY)</option>
                  <option value="WORLD">세계관 설정 (WORLD)</option>
                  <option value="CHARACTER">캐릭터 프로필 (CHARACTER)</option>
                  <option value="SCRAP">시스템 스크랩 (SCRAP)</option>
                </select>
              </div>

              <div>
                <label className="block text-[10px] text-[#00ff9d] font-bold mb-1">
                  요약 및 내용 (SUMMARY)
                </label>
                <textarea
                  rows={3}
                  placeholder="아카이브 항목에 대한 요약 내용을 입력하세요..."
                  value={newSummary}
                  onChange={(e) => setNewSummary(e.target.value)}
                  className="w-full bg-[#030d0a] border border-emerald-500/50 rounded px-3 py-1.5 text-emerald-100 focus:outline-none focus:border-[#00ff9d] resize-none"
                />
              </div>

              <div className="pt-2 flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setShowAddModal(false)}
                  className="px-3 py-1.5 rounded bg-emerald-950 text-emerald-300 border border-emerald-500/40 text-xs font-bold"
                >
                  취소
                </button>
                <button
                  type="submit"
                  className="px-4 py-1.5 rounded bg-[#00ff9d] text-black font-extrabold text-xs shadow-[0_0_12px_#00ff9d] cursor-pointer hover:bg-emerald-300 transition-colors"
                >
                  기록 저장 및 RECENT 연동 ▷
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
