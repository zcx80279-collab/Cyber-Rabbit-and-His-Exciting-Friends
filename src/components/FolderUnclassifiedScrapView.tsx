import React, { useState, useRef, useEffect } from 'react';
import { InteriorNav, NeonFolderIllustration } from './CyberInterior';
import {
  FolderOpen,
  Link2,
  FileText,
  Image as ImageIcon,
  Plus,
  Trash2,
  ExternalLink,
  ChevronDown,
  Check,
  Tag,
  Clock,
  Sparkles,
  ArrowRight,
  Bookmark,
  BookOpen,
  Camera,
  X,
  AlertCircle,
} from 'lucide-react';
import { BookmarkLink, FolderType } from '../utils/idbStorage';
import { useImageGallery } from '../context/ImageGalleryContext';

export type ScrapType = 'link' | 'note' | 'image';
export type DestinationCategory = string;

export interface UnclassifiedScrapItem {
  id: string;
  type: ScrapType;
  title: string;
  content: string; // URL, text body, or image path/dataUrl
  description?: string;
  tags: string[];
  createdAt: string;
  assignedCategory?: DestinationCategory;
  assignedFolderId?: string;
  folderId?: string;
}

interface FolderUnclassifiedScrapViewProps {
  folderId?: string;
  folderName?: string;
  folders?: any[];
  minimal?: boolean;
  onChangeFolderType?: (newType: FolderType) => void;
  onAddBookmark?: (data: {
    title: string;
    url: string;
    description?: string;
    tags?: string[];
    folderId?: string;
  }) => void;
  onAddLore?: (data: {
    title: string;
    summary: string;
    folderId?: string;
    tags?: string[];
  }) => void;
  onPlaySound?: (freq: number, duration?: number) => void;
}

export const DEFAULT_UNCLASSIFIED_ITEMS: UnclassifiedScrapItem[] = [
  {
    id: 'scrap-01',
    type: 'link',
    title: 'OMNIS 신경망 미분류 백업 레퍼런스',
    content: 'https://omnis-network.io/raw-data/scrap-09',
    description: '구세계 방화벽 우회 래퍼 및 시리아나 백업 주파수 연동 레퍼런스 주소',
    tags: ['#임시링크', '#네트워크', '#미정리'],
    createdAt: '2026.10.31 00:15',
  },
  {
    id: 'scrap-02',
    type: 'note',
    title: '시리아나 토끼귀 수신기 노이즈 튜닝 로그',
    content: `[LOG_89.4MHz] 토끼귀 센서 v2.4 튜닝 중 미확인 패킷 수신.
89.4MHz 주파수 대역에서 암호화된 시그널 감지.
추후 자캐 설정집의 [EQUIPMENT] 또는 [LORE] 항목으로 분류 필요.`,
    description: '신경망 동기화 모듈 임시 메모 노트',
    tags: ['#노이즈로그', '#튜닝', '#시리아나'],
    createdAt: '2026.10.30 23:42',
  },
  {
    id: 'scrap-03',
    type: 'image',
    title: '네온 에메랄드 테크웨어 키 비주얼 스크랩',
    content: '/assets/aistudio/1793230512950_1__1__1d7eec28.png',
    description: '사진첩 갤러리 또는 대표 일러스트로 분류 예정인 미지정 원화 카드',
    tags: ['#테크웨어', '#키비주얼', '#원화'],
    createdAt: '2026.10.30 22:10',
  },
  {
    id: 'scrap-04',
    type: 'link',
    title: 'Cyberpunk Bunny Headset 3D Design Reference',
    content: 'https://artstation.com/search?q=cyberpunk+bunny+headset',
    description: '시리아나 토끼귀 장비 모듈 디자인 아티클 수집본',
    tags: ['#3D레퍼런스', '#헤드셋'],
    createdAt: '2026.10.30 20:30',
  },
];

export const sanitizeUnclassifiedItems = (raw: any): UnclassifiedScrapItem[] => {
  if (!Array.isArray(raw)) return DEFAULT_UNCLASSIFIED_ITEMS;
  const valid = raw
    .filter(
      (item: any) =>
        item &&
        typeof item === 'object' &&
        typeof item.title === 'string' &&
        item.title.trim() &&
        typeof item.content === 'string'
    )
    .map((item: any, idx: number) => ({
      id: typeof item.id === 'string' && item.id.trim() ? item.id : `scrap-restored-${idx + 1}`,
      type: (item.type === 'link' || item.type === 'note' || item.type === 'image'
        ? item.type
        : 'note') as ScrapType,
      title: String(item.title).trim(),
      content: String(item.content),
      description: typeof item.description === 'string' ? item.description : undefined,
      tags: Array.isArray(item.tags)
        ? item.tags.map((t: any) => String(t || '').trim()).filter(Boolean)
        : ['#미분류'],
      createdAt: typeof item.createdAt === 'string' ? item.createdAt : '2026.10.31',
      assignedCategory: typeof item.assignedCategory === 'string' ? item.assignedCategory : undefined,
      assignedFolderId: typeof item.assignedFolderId === 'string' ? item.assignedFolderId : undefined,
      folderId: typeof item.folderId === 'string' ? item.folderId : undefined,
    }));
  return valid;
};

export const FolderUnclassifiedScrapView: React.FC<FolderUnclassifiedScrapViewProps> = ({
  folderId,
  folderName = '미분류',
  folders = [],
  minimal = false,
  onChangeFolderType,
  onAddBookmark,
  onAddLore,
  onPlaySound,
}) => {
  const { addImageRecords } = useImageGallery();

  const [items, setItemsState] = useState<UnclassifiedScrapItem[]>(() => {
    try {
      const saved = localStorage.getItem('omnis_unclassified_scraps');
      if (saved) {
        return sanitizeUnclassifiedItems(JSON.parse(saved));
      }
    } catch {}
    return DEFAULT_UNCLASSIFIED_ITEMS;
  });

  const [activeFilter, setActiveFilter] = useState<'all' | ScrapType>('all');
  const [openDropdownId, setOpenDropdownId] = useState<string | null>(null);
  const [isFolderAttrMenuOpen, setIsFolderAttrMenuOpen] = useState<boolean>(false);
  const [showAddModal, setShowAddModal] = useState<boolean>(false);
  const [toastMessage, setToastMessage] = useState<string | null>(null);
  const [scrapBatchResult, setScrapBatchResult] = useState<{
    processedCount: number;
    remainingCount: number;
    summary: Record<string, number>;
    promptText: string;
  } | null>(null);

  // Form states for adding new scrap
  const [newType, setNewType] = useState<ScrapType>('note');
  const [newTitle, setNewTitle] = useState<string>('');
  const [newContent, setNewContent] = useState<string>('');
  const [newDescription, setNewDescription] = useState<string>('');
  const [newTags, setNewTags] = useState<string>('');

  const imageInputRef = useRef<HTMLInputElement>(null);

  // Commit against the latest shared list, so two open scrap folders cannot overwrite each other.
  const setItems = (action: React.SetStateAction<UnclassifiedScrapItem[]>) => {
    try {
      const raw = localStorage.getItem('omnis_unclassified_scraps');
      const latest = raw ? sanitizeUnclassifiedItems(JSON.parse(raw)) : items;
      const next = typeof action === 'function' ? action(latest) : action;
      localStorage.setItem('omnis_unclassified_scraps', JSON.stringify(next));
      setItemsState(next);
      window.dispatchEvent(new Event('omnis-scraps-changed'));
    } catch { setToastMessage('저장하지 못했어요. 저장 공간을 확인해 주세요.'); }
  };

  // Listen for backup restoration to immediately refresh unclassified items
  useEffect(() => {
    const handleRestored = () => {
      try {
        const saved = localStorage.getItem('omnis_unclassified_scraps');
        if (saved) {
          setItemsState(sanitizeUnclassifiedItems(JSON.parse(saved)));
        } else {
          setItemsState(DEFAULT_UNCLASSIFIED_ITEMS);
        }
      } catch {
        setItemsState(DEFAULT_UNCLASSIFIED_ITEMS);
      }
    };
    window.addEventListener('omnis-backup-restored', handleRestored);
    window.addEventListener('omnis-scraps-changed', handleRestored);
    return () => {window.removeEventListener('omnis-backup-restored', handleRestored);window.removeEventListener('omnis-scraps-changed', handleRestored);};
  }, []);

  const playBlip = (freq = 640, dur = 0.07) => {
    if (onPlaySound) onPlaySound(freq, dur);
  };

  const showToast = (msg: string) => {
    setToastMessage(msg);
    setTimeout(() => {
      setToastMessage(null);
    }, 3000);
  };

  const filteredItems = items.filter((item) => {
    if (folderId && item.folderId && item.folderId !== folderId) {
      return false;
    }
    if (activeFilter === 'all') return true;
    return item.type === activeFilter;
  });

  const handleAddNewScrap = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newTitle.trim() || !newContent.trim()) return;

    const newItem: UnclassifiedScrapItem = {
      id: `scrap-${Date.now()}`,
      type: newType,
      title: newTitle.trim(),
      content: newContent.trim(),
      description: newDescription.trim() || undefined,
      tags: newTags
        .split(',')
        .map((t) => t.trim())
        .filter(Boolean)
        .map((t) => (t.startsWith('#') ? t : `#${t}`)),
      createdAt: new Date().toLocaleString('ko-KR', {
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
        hour: '2-digit',
        minute: '2-digit',
        hour12: false,
      }),
      folderId,
    };

    setItems((prev) => [newItem, ...prev]);
    setShowAddModal(false);
    setNewTitle('');
    setNewContent('');
    setNewDescription('');
    setNewTags('');
    playBlip(880, 0.1);
    showToast(`신규 임시 데이터 '${newItem.title}' 적재 완료`);
  };

  const handleImageFileSelect = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onloadend = () => {
      setNewContent(reader.result as string);
    };
    reader.readAsDataURL(file);
  };

  const handleDeleteItem = (id: string) => {
    const target = items.find((i) => i.id === id);
    setItems((prev) => prev.filter((i) => i.id !== id));
    playBlip(320, 0.08);
    if (target) {
      showToast(`'${target.title}' 삭제 완료`);
    }
  };

  // 규칙: 이미 분류됨 상태인 항목은 건너뛰고, 아직 분류가 안 묻어 있는(미분류) 항목만 골라서 20개씩 처리
  const handleBatchAutoTag = () => {
    const unclassified = items.filter((item) => !item.assignedCategory);

    if (unclassified.length === 0) {
      showToast('모든 항목이 이미 분류 지정 완료되었습니다.');
      setScrapBatchResult(null);
      return;
    }

    const BATCH_SIZE = 20;
    const batch = unclassified.slice(0, BATCH_SIZE);
    const remainingCount = unclassified.length - batch.length;

    const summary: Record<string, number> = {};
    const updated = items.map((item) => {
      if (batch.some((b) => b.id === item.id)) {
        let dest = '세계관 설정집';
        if (item.type === 'link' || item.content.startsWith('http')) {
          dest = '링크 수집';
        } else if (item.type === 'image') {
          dest = '사진첩';
        } else if (
          item.tags.some((t) => t.includes('시리아나') || t.includes('인물') || t.includes('캐릭터')) ||
          item.title.includes('시리아나') ||
          item.title.includes('캐릭터')
        ) {
          dest = '자캐 설정집';
        }
        summary[dest] = (summary[dest] || 0) + 1;
        return { ...item, assignedCategory: dest };
      }
      return item;
    });

    setItems(updated);
    playBlip(880, 0.1);

    const promptText =
      remainingCount > 0
        ? '다음 20개를 이어서 진행할까요?'
        : '모든 미분류 항목의 분류가 완료되었습니다!';

    setScrapBatchResult({
      processedCount: batch.length,
      remainingCount,
      summary,
      promptText,
    });

    showToast(`20개 일괄 분류 완료 (잔여 미분류: ${remainingCount}개)`);
  };

  // Reassign data to target folder (Tagging & Folder Movement system)
  const handleReassignCategory = (item: UnclassifiedScrapItem, destLabel: string, destFolderId?: string) => {
    playBlip(920, 0.1);
    setOpenDropdownId(null);

    const targetFolder = folders.find((f) => f.id === destFolderId);
    const targetType: FolderType | undefined = targetFolder?.type;

    if (targetType === 'link' || destLabel === '링크수집') {
      let finalUrl = item.content;
      if (!finalUrl.startsWith('http://') && !finalUrl.startsWith('https://')) {
        finalUrl = `https://${finalUrl}`;
      }
      if (onAddBookmark) {
        onAddBookmark({
          title: item.title,
          url: finalUrl,
          description: item.description || `미분류 보관소에서 [${destLabel}]으로 이동됨`,
          tags: item.tags.length > 0 ? item.tags.map((t) => t.replace('#', '')) : ['미분류이동'],
          folderId: destFolderId,
        });
      }
    } else if (targetType === 'gallery' || destLabel === '사진첩') {
      const imgUrl = item.type === 'image' ? item.content : '/assets/aistudio/1793230512950_1__1__1d7eec28.png';
      addImageRecords([
        {
          id: `IMG-SCRAP-${Date.now()}`,
          name: item.title.toUpperCase().replace(/\s+/g, '_'),
          originalName: `${item.title}.png`,
          url: imgUrl,
          size: 512000,
          formattedSize: '500 KB',
          type: 'image/png',
          path: 'unclassified/relocated',
          refCategory: 'unclassified',
          categoryLabel: `이동: ${destLabel}`,
          tagText: '미분류이동 (100%)',
          palette: ['#00ff9d', '#0d1117', '#10b981'],
          createdAt: new Date().toLocaleDateString('ko-KR'),
          aiConfidence: 100,
          aiScanned: true,
        },
      ]);
    } else if (targetType === 'unclassified' && destFolderId && destFolderId !== folderId) {
      // Update item's folderId and assignedCategory in state and re-render
      setItems((prev) =>
        prev.map((i) =>
          i.id === item.id
            ? {
                ...i,
                folderId: destFolderId,
                assignedFolderId: destFolderId,
                assignedCategory: destLabel,
              }
            : i
        )
      );
      showToast(`'${item.title}' 항목이 [${destLabel}] 미분류 폴더로 지정되었습니다.`);
      return;
    } else {
      // Default: Move to lore entries (Notes/Lore Archive / Media Dashboard)
      if (onAddLore) {
        onAddLore({
          title: item.title,
          summary: `${item.content}\n\n${item.description || ''}`,
          folderId: destFolderId,
          tags: item.tags,
        });
      } else {
        try {
          const existingNotes = JSON.parse(localStorage.getItem('omnis_siriana_user_notes') || '[]');
          const newNote = {
            id: `note-${Date.now()}`,
            title: item.title,
            content: `${item.content}\n\n${item.description || ''}`,
            tags: item.tags,
            date: new Date().toLocaleDateString('ko-KR'),
            folderId: destFolderId,
          };
          localStorage.setItem('omnis_siriana_user_notes', JSON.stringify([newNote, ...existingNotes]));
        } catch {}
      }
    }

    // Remove the moved item from the unclassified list so UI updates immediately
    setItems((prev) => prev.filter((i) => i.id !== item.id));

    showToast(`'${item.title}' 항목이 [${destLabel}] 폴더로 이동되었습니다.`);
  };

  return (
    <div className="cyber-interior scrap-interior" data-interior="unclassified">
      <aside className="interior-sidebar">
        <div className="interior-sidebar-label"><FolderOpen size={20}/><span>미분류<br/><small>임시 보관함</small></span></div>
        <InteriorNav label="미분류 자료 종류" active={activeFilter} onSelect={id=>setActiveFilter(id as any)} items={[
          {id:'all',label:'임시 보관',icon:FolderOpen}, {id:'note',label:'메모',icon:FileText},
          {id:'link',label:'링크',icon:Link2},{id:'image',label:'이미지',icon:ImageIcon},
        ].map(item=>({...item,count:items.filter(value=>(!folderId||!value.folderId||value.folderId===folderId)&&(item.id==='all'||value.type===item.id)).length}))}/>
        <div className="interior-sidebar-note"><span>나중에 정리해도 괜찮아요</span><small>필요한 자료를 모아 두세요</small></div>
      </aside>
      <section className="interior-main">
        <div className="interior-section-heading"><span>{folderName}<small>{filteredItems.length}개</small></span><button type="button" className="interior-button" onClick={()=>setShowAddModal(true)}><Plus size={14}/>자료 추가</button></div>
        {toastMessage && <p className="interior-notice" role="status">{toastMessage}</p>}
      {/* 20개 일괄 처리 결과 리포트 및 '다음 20개를 이어서 진행할까요?' 프롬프트 */}
      {scrapBatchResult && (
        <div className="p-3 bg-[#061811] border-2 border-[#00ff9d] rounded-lg shrink-0 mb-3 shadow-[0_0_20px_rgba(0,255,157,0.3)]">
          <div className="flex items-center justify-between pb-1.5 mb-2 border-b border-emerald-500/30">
            <div className="flex items-center gap-1.5 text-xs font-bold text-[#00ff9d]">
              <Sparkles className="w-3.5 h-3.5" />
              <span>[이번 회차 {scrapBatchResult.processedCount}개 분류 처리 완료]</span>
            </div>
            <span className="text-[10px] text-emerald-400 font-mono">
              남은 미분류: {scrapBatchResult.remainingCount}개
            </span>
          </div>

          <div className="flex flex-wrap gap-2 mb-2.5 text-xs">
            {Object.entries(scrapBatchResult.summary).map(([category, count]) => (
              <span key={category} className="px-2 py-0.5 rounded bg-black/50 border border-emerald-500/40 text-emerald-200">
                {category}: <strong className="text-[#00ff9d]">{count}건</strong>
              </span>
            ))}
          </div>

          <div className="flex flex-col sm:flex-row items-center justify-between gap-2 pt-2 border-t border-emerald-500/20">
            <span className="text-xs font-bold text-emerald-100 flex items-center gap-1.5">
              <span className="w-2 h-2 rounded-full bg-[#00ff9d] animate-ping" />
              <span>{scrapBatchResult.promptText}</span>
            </span>

            <div className="flex items-center gap-2">
              {scrapBatchResult.remainingCount > 0 ? (
                <>
                  <button
                    type="button"
                    onClick={() => setScrapBatchResult(null)}
                    className="px-2.5 py-1 rounded bg-zinc-800 text-zinc-300 text-xs font-bold"
                  >
                    중단
                  </button>
                  <button
                    type="button"
                    onClick={handleBatchAutoTag}
                    className="px-3 py-1 rounded bg-[#00ff9d] hover:bg-emerald-300 text-black font-extrabold text-xs shadow-[0_0_12px_#00ff9d] cursor-pointer"
                  >
                    계속해 (다음 20개 처리) ▷
                  </button>
                </>
              ) : (
                <button
                  type="button"
                  onClick={() => setScrapBatchResult(null)}
                  className="px-3 py-1 rounded bg-[#00ff9d] text-black font-bold text-xs"
                >
                  확인 완료
                </button>
              )}
            </div>
          </div>
        </div>
      )}

      {/* [3] 스크랩 아이템 그리드 카드 목록 */}
      <div className="scrap-grid-scroll interior-scroll">
        <div className={`scrap-hero ${filteredItems.length ? 'scrap-hero-compact' : ''}`}><NeonFolderIllustration/><div><h2>UNCLASSIFIED</h2><p>분류되지 않은 파일이나 임시 자료를 보관하는 공간입니다.</p></div></div>
        {filteredItems.length === 0 ? (
          <button type="button" className="interior-button scrap-empty-add" onClick={()=>setShowAddModal(true)}><Plus size={14}/>첫 자료 추가하기</button>
        ) : (
          <div className="scrap-card-grid">
            {filteredItems.map((item) => {
              const isDropdownOpen = openDropdownId === item.id;
              const isAssigned = !!item.assignedCategory;

              return (
                <div
                  key={item.id}
                  className={`relative rounded-lg border p-3.5 transition-all flex flex-col justify-between ${
                    isAssigned
                      ? 'bg-[#071310]/80 border-emerald-500/30 opacity-70'
                      : 'bg-[#080c12] border-[#00ff9d]/40 hover:border-[#00ff9d] shadow-[0_0_15px_rgba(0,255,157,0.06)]'
                  }`}
                >
                  <div>
                    {/* 카드 헤더: 타입 배지 + 분류태그 + 삭제 버튼 */}
                    <div className="flex items-center justify-between mb-2">
                      <div className="flex items-center gap-2">
                        {item.type === 'link' && (
                          <span className="px-2 py-0.5 rounded bg-sky-950 border border-sky-400/60 text-sky-300 text-[10px] font-bold flex items-center gap-1">
                            <Link2 className="w-3 h-3" />
                            <span>링크</span>
                          </span>
                        )}
                        {item.type === 'note' && (
                          <span className="px-2 py-0.5 rounded bg-emerald-950 border border-[#00ff9d]/60 text-[#00ff9d] text-[10px] font-bold flex items-center gap-1">
                            <FileText className="w-3 h-3" />
                            <span>메모</span>
                          </span>
                        )}
                        {item.type === 'image' && (
                          <span className="px-2 py-0.5 rounded bg-rose-950 border border-rose-400/60 text-rose-300 text-[10px] font-bold flex items-center gap-1">
                            <ImageIcon className="w-3 h-3" />
                            <span>이미지</span>
                          </span>
                        )}

                        {isAssigned ? (
                          <span className="px-2 py-0.5 rounded bg-[#00ff9d] text-black text-[10px] font-extrabold flex items-center gap-1">
                            <Check className="w-3 h-3" />
                            <span>[{item.assignedCategory}] 지정 완료</span>
                          </span>
                        ) : (
                          <span className="px-2 py-0.5 rounded bg-amber-950/60 border border-amber-400/40 text-amber-300 text-[10px]">
                            분류 미지정
                          </span>
                        )}
                      </div>

                      <div className="flex items-center gap-1">
                        <div className="relative">
                          <button
                            type="button"
                            onClick={() => setOpenDropdownId(isDropdownOpen ? null : item.id)}
                            className="px-2 py-0.5 rounded bg-[#072418] border border-[#00ff9d]/50 text-[#00ff9d] text-[9px] font-bold flex items-center gap-1 cursor-pointer hover:bg-[#00ff9d] hover:text-black transition-colors"
                          >
                            <span>[분류 이동 ▾]</span>
                          </button>
                          {isDropdownOpen && (
                            <div className="absolute right-0 top-full mt-1 w-36 bg-[#0d1c1a] border border-[#00ff9d]/50 rounded-lg shadow-xl z-50 overflow-hidden">
                              {folders.map((f) => (
                                <button
                                  key={f.id}
                                  type="button"
                                  onClick={() => handleReassignCategory(item, f.name, f.id)}
                                  className="w-full text-left px-3 py-1.5 text-[10px] text-emerald-200 hover:bg-[#00ff9d] hover:text-black transition-colors cursor-pointer"
                                >
                                  {f.name}
                                </button>
                              ))}
                            </div>
                          )}
                        </div>
                        <span className="text-[10px] text-emerald-400/70 font-mono">
                          {item.createdAt}
                        </span>
                        <button
                          type="button"
                          onClick={() => handleDeleteItem(item.id)}
                          title="스크랩 데이터 삭제"
                          className="p-1 text-emerald-500/70 hover:text-rose-400 transition-colors cursor-pointer ml-1"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>

                    {/* 제목 */}
                    <h4 className="text-xs sm:text-sm font-bold text-[#e2f8ea] mb-1.5 flex items-start gap-1">
                      <span className="text-[#00ff9d]">▪</span>
                      <span>{item.title}</span>
                    </h4>

                    {/* 본문 콘텐츠 (타입별) */}
                    <div className="mb-2.5">
                      {item.type === 'link' && (
                        <div className="bg-[#05080c] border border-sky-500/20 rounded p-2 text-xs flex items-center justify-between gap-2">
                          <span className="text-sky-300 truncate font-mono underline select-all">
                            {item.content}
                          </span>
                          <a
                            href={item.content}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="p-1 bg-sky-900/50 hover:bg-sky-500 hover:text-black text-sky-200 rounded transition-colors"
                            title="새 탭에서 바로가기"
                          >
                            <ExternalLink className="w-3.5 h-3.5" />
                          </a>
                        </div>
                      )}

                      {item.type === 'note' && (
                        <div className="bg-[#05080c] border border-emerald-500/20 rounded p-2 text-xs text-emerald-200 font-mono leading-relaxed max-h-28 overflow-y-auto whitespace-pre-wrap">
                          {item.content}
                        </div>
                      )}

                      {item.type === 'image' && (
                        <div className="relative rounded overflow-hidden bg-black h-32 border border-rose-500/30 flex items-center justify-center">
                          <img
                            src={item.content}
                            alt={item.title}
                            className="w-full h-full object-cover"
                          />
                        </div>
                      )}
                    </div>

                    {/* 설명 & 태그 */}
                    {item.description && (
                      <p className="text-[11px] text-emerald-300/80 mb-2 leading-tight">
                        {item.description}
                      </p>
                    )}

                    <div className="flex flex-wrap gap-1 mb-3">
                      {item.tags.map((tag) => (
                        <span
                          key={tag}
                          className="px-1.5 py-0.2 rounded bg-[#0d1814] border border-emerald-500/30 text-[10px] text-emerald-400"
                        >
                          {tag}
                        </span>
                      ))}
                    </div>
                  </div>

                  {/* 하단: 데이터 분류 이동 (Tagging) Dropdown (REQUIREMENT) */}
                  <div className="relative pt-2 border-t border-emerald-500/20 flex items-center justify-between">
                    <span className="text-[10px] text-emerald-400/80">
                      이동 대상 태그:
                    </span>

                    <div className="relative">
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          setOpenDropdownId(isDropdownOpen ? null : item.id);
                          playBlip(680, 0.05);
                        }}
                        className="px-2.5 py-1 rounded bg-[#00ff9d] hover:bg-emerald-300 text-[#0d1117] font-extrabold text-[11px] flex items-center gap-1 cursor-pointer shadow-[0_0_10px_rgba(0,255,157,0.3)] transition-all"
                      >
                        <span>[분류 지정 ▾]</span>
                        <ChevronDown className="w-3.5 h-3.5" />
                      </button>

                      {/* Dropdown Menu */}
                      {isDropdownOpen && (
                        <div
                          onMouseDown={(e) => e.stopPropagation()}
                          className="absolute right-0 bottom-8 z-40 w-44 bg-[#071310] border-2 border-[#00ff9d] rounded-lg p-1.5 shadow-[0_4px_20px_rgba(0,255,157,0.4)] text-xs font-mono space-y-1"
                        >
                          <div className="px-2 py-1 text-[9px] font-bold text-[#00ff9d] border-b border-emerald-500/30 uppercase tracking-tighter">
                            보낼 대상 폴더 선택
                          </div>
                          
                          {/* Folder-based movement (Dynamic) */}
                          <div className="max-h-40 overflow-y-auto custom-scrollbar pr-1">
                            {folders.length > 0 ? (
                              folders.map((f) => {
                                let Icon = FolderOpen;
                                if (f.type === 'gallery') Icon = Camera;
                                if (f.type === 'link') Icon = Bookmark;
                                if (f.type === 'unclassified') Icon = BookOpen;
                                
                                return (
                                  <button
                                    key={f.id}
                                    type="button"
                                    onClick={() => handleReassignCategory(item, f.name, f.id)}
                                    className="w-full px-2 py-1.5 rounded text-left hover:bg-[#00ff9d] hover:text-black text-emerald-200 text-[11px] font-bold flex items-center gap-1.5 transition-colors cursor-pointer group"
                                  >
                                    <Icon className="w-3.5 h-3.5 shrink-0 group-hover:text-black" />
                                    <span className="truncate">{f.name}</span>
                                  </button>
                                );
                              })
                            ) : (
                              /* Fallback to generic types if no folders provided */
                              [
                                { label: '자캐설정집', icon: BookOpen, id: undefined },
                                { label: '사진첩', icon: Camera, id: undefined },
                                { label: '링크수집', icon: Bookmark, id: undefined },
                              ].map((cat) => {
                                const Icon = cat.icon;
                                return (
                                  <button
                                    key={cat.label}
                                    type="button"
                                    onClick={() => handleReassignCategory(item, cat.label)}
                                    className="w-full px-2 py-1.5 rounded text-left hover:bg-[#00ff9d] hover:text-black text-emerald-200 text-[11px] font-bold flex items-center gap-1.5 transition-colors cursor-pointer"
                                  >
                                    <Icon className="w-3.5 h-3.5" />
                                    <span>{cat.label}</span>
                                  </button>
                                );
                              })
                            )}
                          </div>
                        </div>
                      )}
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      </section>
      {/* [4] 신규 임시 데이터 추가 모달 */}
      {showAddModal && (
        <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="w-full max-w-md bg-[#090d13] border-2 border-[#00ff9d] rounded-lg p-4 shadow-[0_0_30px_rgba(0,255,157,0.3)] font-mono">
            <div className="flex items-center justify-between border-b border-[#00ff9d]/40 pb-2 mb-3">
              <div className="flex items-center gap-2 text-sm font-extrabold text-[#00ff9d]">
                <Plus className="w-4 h-4" />
                <span>[신규 임시 스크랩 적재]</span>
              </div>
              <button
                type="button"
                onClick={() => setShowAddModal(false)}
                className="text-emerald-500 hover:text-white p-0.5 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleAddNewScrap} className="space-y-3 text-xs">
              <div>
                <label className="block text-emerald-400 text-[11px] mb-1">
                  데이터 유형 (TYPE)
                </label>
                <div className="grid grid-cols-3 gap-1.5">
                  {[
                    { id: 'note' as const, label: '텍스트 메모' },
                    { id: 'link' as const, label: '인터넷 링크' },
                    { id: 'image' as const, label: '이미지 스크랩' },
                  ].map((t) => (
                    <button
                      key={t.id}
                      type="button"
                      onClick={() => setNewType(t.id)}
                      className={`py-1.5 rounded border text-[11px] font-bold transition-all cursor-pointer ${
                        newType === t.id
                          ? 'bg-[#00ff9d] text-black border-[#00ff9d]'
                          : 'bg-[#05080c] text-emerald-300 border-emerald-500/30'
                      }`}
                    >
                      {t.label}
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <label className="block text-emerald-400 text-[11px] mb-1">
                  제목 (TITLE) *
                </label>
                <input
                  type="text"
                  required
                  value={newTitle}
                  onChange={(e) => setNewTitle(e.target.value)}
                  placeholder="예: 시리아나 서치 자료, 미정리 메모"
                  className="w-full bg-[#05080c] border border-[#00ff9d]/50 rounded px-2.5 py-1.5 text-xs text-[#e2f8ea] focus:border-[#00ff9d] focus:outline-none"
                />
              </div>

              <div>
                <label className="block text-emerald-400 text-[11px] mb-1">
                  {newType === 'link'
                    ? '인터넷 URL *'
                    : newType === 'image'
                    ? '이미지 URL 또는 업로드 *'
                    : '메모 내용 *'}
                </label>
                {newType === 'note' ? (
                  <textarea
                    required
                    rows={3}
                    value={newContent}
                    onChange={(e) => setNewContent(e.target.value)}
                    placeholder="임시 메모 텍스트를 입력하세요..."
                    className="w-full bg-[#05080c] border border-[#00ff9d]/50 rounded px-2.5 py-1.5 text-xs text-[#e2f8ea] focus:border-[#00ff9d] focus:outline-none"
                  />
                ) : (
                  <div className="flex gap-2">
                    <input
                      type="text"
                      required
                      value={newContent}
                      onChange={(e) => setNewContent(e.target.value)}
                      placeholder={
                        newType === 'link'
                          ? 'https://example.com/article'
                          : '이미지 URL 입력 또는 오른쪽 버튼 클릭'
                      }
                      className="flex-1 bg-[#05080c] border border-[#00ff9d]/50 rounded px-2.5 py-1.5 text-xs text-[#e2f8ea] focus:border-[#00ff9d] focus:outline-none"
                    />
                    {newType === 'image' && (
                      <button
                        type="button"
                        onClick={() => imageInputRef.current?.click()}
                        className="px-2.5 py-1 bg-[#00ff9d]/20 border border-[#00ff9d] text-[#00ff9d] rounded hover:bg-[#00ff9d] hover:text-black text-xs font-bold transition-colors cursor-pointer shrink-0"
                      >
                        파일 선택
                      </button>
                    )}
                  </div>
                )}
                {newType === 'image' && (
                  <input
                    type="file"
                    ref={imageInputRef}
                    accept="image/*"
                    onChange={handleImageFileSelect}
                    className="hidden"
                  />
                )}
              </div>

              <div>
                <label className="block text-emerald-400 text-[11px] mb-1">
                  설명 / 메지 비고 (선택)
                </label>
                <input
                  type="text"
                  value={newDescription}
                  onChange={(e) => setNewDescription(e.target.value)}
                  placeholder="추후 어느 폴더로 넘길 것인지 참고 메모"
                  className="w-full bg-[#05080c] border border-[#00ff9d]/50 rounded px-2.5 py-1.5 text-xs text-[#e2f8ea] focus:border-[#00ff9d] focus:outline-none"
                />
              </div>

              <div>
                <label className="block text-emerald-400 text-[11px] mb-1">
                  해시 태그 (쉼표로 구분)
                </label>
                <input
                  type="text"
                  value={newTags}
                  onChange={(e) => setNewTags(e.target.value)}
                  placeholder="예: 스크랩, 시리아나, 메모"
                  className="w-full bg-[#05080c] border border-[#00ff9d]/50 rounded px-2.5 py-1.5 text-xs text-[#e2f8ea] focus:border-[#00ff9d] focus:outline-none"
                />
              </div>

              <div className="pt-2 flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setShowAddModal(false)}
                  className="px-3 py-1.5 rounded bg-zinc-800 text-zinc-300 font-bold hover:bg-zinc-700 cursor-pointer"
                >
                  취소
                </button>
                <button
                  type="submit"
                  className="px-4 py-1.5 rounded bg-[#00ff9d] text-[#0d1117] font-extrabold hover:bg-emerald-300 cursor-pointer shadow-[0_0_10px_rgba(0,255,157,0.3)]"
                >
                  저장하기
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
