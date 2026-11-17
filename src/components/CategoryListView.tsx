import {readStoredList, persistStoredList} from '../utils/storedList';
import React, { useState } from 'react';
import { ArrowLeft, Search, Tag, FileText, ChevronRight, Sparkles, Filter, Edit3, Feather } from 'lucide-react';
import { ArchiveAiReviewTool } from './ArchiveAiReviewTool';

interface CategoryListViewProps {
  category: 'STORY' | 'WORLD' | 'CHARACTER' | 'SCRAP' | 'GALLERY' | 'EVENTS' | 'PERSONA';
  onBack: () => void;
  onNavigateView?: (view: any) => void;
  onPlaySound?: (freq: number, duration?: number) => void;
  isDocEditMode: boolean;
}

const CATEGORY_META: Record<string, { title: string; subtitle: string; icon: string; badgeColor: string }> = {
  STORY: { title: '메인 스토리 (STORY LOG)', subtitle: '에피소드 및 챕터 데이터', icon: '📖', badgeColor: 'border-emerald-500 text-emerald-300' },
  WORLD: { title: '세계관 아카이브 (WORLD DATA)', subtitle: '엘리시움 & 에메랄드 섹터 세계관', icon: '🌐', badgeColor: 'border-cyan-500 text-cyan-300' },
  CHARACTER: { title: '인물 사전 (CHARACTER PROFILES)', subtitle: '주요 인물 및 캐릭터 프로필', icon: '👤', badgeColor: 'border-[#00ff9d] text-[#00ff9d]' },
  SCRAP: { title: '미분류 스크랩 (UNCLASSIFIED)', subtitle: '임시 아카이브 & 노트', icon: '📁', badgeColor: 'border-amber-500 text-amber-300' },
  GALLERY: { title: '비주얼 갤러리 (VISUAL ARCHIVE)', subtitle: '일러스트 & 아트 레퍼런스', icon: '🖼️', badgeColor: 'border-purple-500 text-purple-300' },
  EVENTS: { title: '타임라인 이벤트 (TIMELINE EVENTS)', subtitle: '역사적 주요 사건 기록', icon: '⚡', badgeColor: 'border-yellow-500 text-yellow-300' },
  PERSONA: { title: '페르소나 셋업 (PERSONA SETTINGS)', subtitle: 'AI 오퍼레이터 설정 파라미터', icon: '🤖', badgeColor: 'border-rose-500 text-rose-300' },
};

const SAMPLE_DATA: Record<string, Array<{ id: string; title: string; date: string; summary: string; tag: string }>> = {
  STORY: [
    { id: 'st-01', title: '메인 챕터 01 : 방화벽 너머의 첫 걸음', date: '2026.10.31', summary: '시리아나가 네오 에메랄드 섹터의 0번 디렉터리를 돌파하여 OMNIS 코어를 기동하는 순간.', tag: 'CH.01' },
    { id: 'st-02', title: '메인 챕터 02 : 네온 사인 아래의 계약', date: '2026.10.30', summary: '크로노스 아카이브 기록원과의 무선 암호 거래.', tag: 'CH.02' },
    { id: 'st-03', title: '메인 챕터 03 : 접속자 (Story Writing)', date: '2026.10.28', summary: '섹터 07 보안망을 따돌리고 희귀 레퍼런스 데이터를 집필하고 백업한다.', tag: 'CH.03' },
  ],
  WORLD: [
    { id: 'wd-01', title: '엘리시움 (Elysium World)', date: '2026.10.31', summary: '기술과 마법이 공존하는 인류 재건 3차 시대의 중심 도시.', tag: 'LOCATION' },
    { id: 'wd-02', title: '네오 에메랄드 섹터', date: '2026.10.29', summary: '고밀도 네온 에너지와 백그라운드 서버 팜이 밀집된 하이테크 지구.', tag: 'SECTOR' },
    { id: 'wd-03', title: '프로스트 대지 & 하늘의 섬들', date: '2026.10.25', summary: '끝없는 얼음 평원과 구름 위 신비한 공중 부유 대륙.', tag: 'REGION' },
  ],
  CHARACTER: [
    { id: 'ch-01', title: 'SIRIANA (시리아나)', date: '2026.10.31', summary: '라임 헤어와 보라색 눈동자, 토끼귀 듀얼 수신기를 착용한 엘리트 러너.', tag: 'OPERATIVE' },
    { id: 'ch-02', title: 'OMNIS_CORE (파트너 AI)', date: '2026.10.30', summary: '시리아나의 센서 및 바이오 하이퍼바이저 시스템.', tag: 'AI_SYSTEM' },
    { id: 'ch-03', title: '크로노스 기록원 (Chronos Archivist)', date: '2026.10.27', summary: '구세계 비밀 아카이브 복원 네트워크 소속 오퍼레이터.', tag: 'NPC' },
  ],
  SCRAP: [
    { id: 'sc-01', title: '유저 맞춤 메모 #1', date: '2026.10.31', summary: '새로운 설정 파라미터 및 프롬프트 조합 테스트용 스크랩.', tag: 'NOTE' },
    { id: 'sc-02', title: '컬러 팔레트 프리셋', date: '2026.10.29', summary: '#00ff9d (Neon Green), #a855f7 (Purple), #071310 (Cyber Dark)', tag: 'DESIGN' },
  ],
  GALLERY: [
    { id: 'gl-01', title: '시리아나 공식 메인 스탠딩 아트', date: '2026.10.31', summary: '화이트 테크웨어 자켓과 토끼귀 헤드셋 실루엣.', tag: 'ILLUST' },
    { id: 'gl-02', title: '네오 에메랄드 전경 컨셉트 아트', date: '2026.10.28', summary: '네온 시그널이 흐르는 야경 비주얼.', tag: 'CONCEPT' },
  ],
  EVENTS: [
    { id: 'ev-01', title: '제1차 대붕괴 (3,000년 전)', date: '2026.10.31', summary: '구세계 구동 인프라 대규모 손실 및 아카이브 봉인.', tag: 'TIMELINE' },
    { id: 'ev-02', title: '제3차 재건 시대 (현재)', date: '2026.10.31', summary: 'OMNIS_CORE 시스템 온라인 전환.', tag: 'PRESENT' },
  ],
  PERSONA: [
    { id: 'ps-01', title: '말투 & 반응 규칙 (SPEECH SYNTAX)', date: '2026.10.31', summary: '쿨하고 침착한 넷러너 어조 + 친근한 여유감.', tag: 'BEHAVIOR' },
  ],
};

const CategoryListContent: React.FC<CategoryListViewProps> = ({ category, onBack, onNavigateView, onPlaySound, isDocEditMode }) => {
  const [search, setSearch] = useState('');
  const searchInputRef = React.useRef<HTMLInputElement>(null);

  const [loadedItems] = useState(() => readStoredList<any>(`omnis_lore_items_${category}`, SAMPLE_DATA[category] || [], item =>
    item && typeof item === 'object' && typeof item.id === 'string' && typeof item.title === 'string'
      ? {...item, summary: typeof item.summary === 'string' ? item.summary : typeof item.content === 'string' ? item.content : '', tag: typeof item.tag === 'string' ? item.tag : '', content: typeof item.content === 'string' ? item.content : item.summary || ''} : null));
  const [loadedCategories] = useState(() => readStoredList<string>('omnis_lore_categories', Object.keys(CATEGORY_META), v => typeof v === 'string' ? v : null));
  const [items, setItems] = useState(loadedItems.items);
  const [categories, setCategories] = useState(loadedCategories.items);
  const [notice, setNotice] = useState<string>(loadedItems.issue || loadedCategories.issue);
  const initialItems = React.useRef(items), initialCategories = React.useRef(categories);
  const [showAiReviewPanel, setShowAiReviewPanel] = useState<boolean>(false);
  const [modalMode, setModalMode] = useState<
    | { type: 'add'; value: string }
    | { type: 'rename'; target: string; value: string }
    | { type: 'delete'; target: string }
    | { type: 'add_doc'; value: string; content: string }
    | { type: 'rename_doc'; target: string; value: string }
    | { type: 'delete_doc'; target: string }
    | { type: 'delete_all' }
    | null
  >(null);

  const handleAddCategory = () => {
    setModalMode({ type: 'add', value: '' });
  };
  const handleRenameCategory = (name: string) => {
    setModalMode({ type: 'rename', target: name, value: name });
  };
  const handleDeleteCategory = (name: string) => {
    if (SAMPLE_DATA[name] && SAMPLE_DATA[name].length > 0) {
      setNotice('해당 분류에 문서가 존재하여 삭제할 수 없습니다. 먼저 문서를 이동해 주세요.');
      return;
    }
    setModalMode({ type: 'delete', target: name });
  };

  const submitCategoryModal = (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    if (!modalMode) return;
    if (loadedItems.issue || loadedCategories.issue) {setNotice(loadedItems.issue || loadedCategories.issue); return;}
    if (modalMode.type === 'add') {
      const trimmed = modalMode.value.trim();
      if (trimmed && !categories.includes(trimmed)) {
        setCategories([...categories, trimmed]);
      }
    } else if (modalMode.type === 'rename') {
      const trimmed = modalMode.value.trim();
      if (trimmed) {
        setCategories(categories.map((c: string) => (c === modalMode.target ? trimmed : c)));
      }
    } else if (modalMode.type === 'delete') {
      setCategories(categories.filter((c: string) => c !== modalMode.target));
    }
    setModalMode(null);
  };

  React.useEffect(() => {
    if (initialCategories.current === categories) return;
    try {persistStoredList('omnis_lore_categories', categories, loadedCategories.issue);}
    catch (error) {setNotice(error instanceof Error ? error.message : '분류 저장에 실패했어요.');}
  }, [categories, loadedCategories.issue]);

  React.useEffect(() => {
    if (initialItems.current === items) return;
    try {persistStoredList(`omnis_lore_items_${category}`, items, loadedItems.issue);}
    catch (error) {setNotice(error instanceof Error ? error.message : '문서 저장에 실패했어요.');}
  }, [items, category, loadedItems.issue]);

  React.useEffect(() => {
    const handleFocusEvent = () => {
      if (searchInputRef.current) {
        searchInputRef.current.focus();
        searchInputRef.current.select();
      }
    };
    window.addEventListener('omnis-focus-search', handleFocusEvent);
    return () => window.removeEventListener('omnis-focus-search', handleFocusEvent);
  }, []);

  const meta = CATEGORY_META[category] || {
    title: `${category} 목록`,
    subtitle: '아카이브 데이터',
    icon: '📂',
    badgeColor: 'border-[#00ff9d] text-[#00ff9d]',
  };

  const filteredItems = items.filter(
    (item: any) =>
      item.title.toLowerCase().includes(search.toLowerCase()) ||
      item.summary.toLowerCase().includes(search.toLowerCase()) ||
      item.tag.toLowerCase().includes(search.toLowerCase())
  );

  const [viewerDoc, setViewerDoc] = useState<any | null>(null);

  const handleAddDocument = () => {
    setModalMode({ type: 'add_doc', value: '', content: '' });
  };
  const handleRenameDocument = (id: string, name: string) => {
    setModalMode({ type: 'rename_doc', target: id, value: name });
  };
  const handleDeleteDocument = (id: string) => {
    setModalMode({ type: 'delete_doc', target: id });
  };

  const submitModal = (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    if (!modalMode) return;
    if (loadedItems.issue || loadedCategories.issue) {setNotice(loadedItems.issue || loadedCategories.issue); return;}

    if (modalMode.type === 'add_doc') {
      const trimmed = modalMode.value.trim();
      if (trimmed) {
        const bodyText = modalMode.content.trim() || '새로 작성된 문서입니다.';
        const newItem = {
          id: `doc-${Date.now()}`,
          title: trimmed,
          date: new Date().toLocaleDateString('ko-KR'),
          summary: bodyText,
          content: bodyText,
          tag: 'DOC',
        };
        setItems([...items, newItem]);
      }
    } else if (modalMode.type === 'rename_doc') {
      const trimmed = modalMode.value.trim();
      if (trimmed) {
        setItems(items.map((i: any) => (i.id === modalMode.target ? { ...i, title: trimmed } : i)));
      }
    } else if (modalMode.type === 'delete_doc') {
      setItems(items.filter((i: any) => i.id !== modalMode.target));
    } else if (modalMode.type === 'delete_all') {
      setItems([]);
    } else if (modalMode.type === 'add') {
      const trimmed = modalMode.value.trim();
      if (trimmed && !categories.includes(trimmed)) {
        setCategories([...categories, trimmed]);
      }
    } else if (modalMode.type === 'rename') {
      const trimmed = modalMode.value.trim();
      if (trimmed) {
        setCategories(categories.map((c: string) => (c === modalMode.target ? trimmed : c)));
      }
    } else if (modalMode.type === 'delete') {
      setCategories(categories.filter((c: string) => c !== modalMode.target));
    }
    setModalMode(null);
  };

  return (
    <div className="w-full h-full flex flex-col bg-[#050d0a] text-emerald-100 font-mono p-3 sm:p-5 overflow-hidden select-none">
      {/* Top Header */}
      <div className="flex items-center justify-between pb-3 mb-4 border-b border-[#00ff9d]/30 shrink-0">
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={() => {
              if (onPlaySound) onPlaySound(520, 0.08);
              onBack();
            }}
            className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#0a1e17] hover:bg-[#00ff9d] border border-[#00ff9d]/60 text-[#00ff9d] hover:text-black font-bold text-xs transition-all cursor-pointer shadow-[0_0_12px_rgba(0,255,157,0.2)] active:scale-95"
          >
            <ArrowLeft className="w-4 h-4" />
            <span>돌아가기 (INDEX)</span>
          </button>

          {category === 'STORY' && onNavigateView && (
            <button
              type="button"
              onClick={() => {
                if (onPlaySound) onPlaySound(880, 0.1);
                onNavigateView('writing_studio');
              }}
              className="flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-[#093323] hover:bg-[#00ff9d] border border-[#00ff9d] text-[#00ff9d] hover:text-black font-extrabold text-xs transition-all cursor-pointer shadow-[0_0_15px_rgba(0,255,157,0.4)] active:scale-95"
            >
              <Feather className="w-4 h-4" />
              <span>✍️ 집필실</span>
            </button>
          )}

          <div className="flex items-center gap-2">
            <span className="text-xl">{meta.icon}</span>
            <div>
              <h2 className="text-sm sm:text-base font-extrabold text-[#00ff9d] tracking-wider">
                {meta.title}
              </h2>
              <p className="text-[10px] text-emerald-400/70">{meta.subtitle}</p>
            </div>
          </div>
        </div>

        <div className="flex items-center gap-2">
          {category === 'WORLD' && (
            <button
              type="button"
              onClick={() => {
                if (onPlaySound) onPlaySound(760, 0.08);
                setShowAiReviewPanel(!showAiReviewPanel);
              }}
              className={`px-3 py-1 rounded font-extrabold text-xs border flex items-center gap-1.5 transition-all cursor-pointer ${
                showAiReviewPanel
                  ? 'bg-[#00ff9d] text-black border-[#00ff9d] shadow-[0_0_12px_rgba(0,255,157,0.4)]'
                  : 'bg-[#082b1f] text-[#00ff9d] border-[#00ff9d] hover:bg-[#00ff9d] hover:text-black'
              }`}
            >
              <Sparkles className="w-3.5 h-3.5" />
              <span>{showAiReviewPanel ? '세계관 문서 목록 보기' : 'AI 검수 도구'}</span>
            </button>
          )}
          <button onClick={handleAddDocument} className="px-3 py-1 bg-[#00ff9d]/20 text-[#00ff9d] border border-[#00ff9d] font-bold text-xs rounded hover:bg-[#00ff9d] hover:text-black cursor-pointer">새 글 추가 +</button>
          {isDocEditMode && (
            <>
              <button
                onClick={() => setModalMode({ type: 'delete_all' })}
                className="px-3 py-1 bg-rose-900/40 text-rose-300 border border-rose-500/50 font-bold text-xs rounded hover:bg-rose-700 cursor-pointer"
              >
                전체 삭제
              </button>
              <button onClick={handleAddCategory} className="px-3 py-1 bg-[#00ff9d] text-black font-bold text-xs rounded cursor-pointer">분류 추가 +</button>
            </>
          )}
          <span className={`px-2.5 py-1 rounded text-[10px] font-bold border bg-[#061712] ${meta.badgeColor}`}>
            TOTAL {filteredItems.length} RECORDS
          </span>
        </div>
      </div>

      {category === 'WORLD' && showAiReviewPanel ? (
        <ArchiveAiReviewTool onPlaySound={onPlaySound} />
      ) : (
        <>
          {/* Search Bar */}
          <div className="mb-4 relative shrink-0 max-w-xl">
            <Search className="w-4 h-4 absolute left-3 top-2.5 text-emerald-500" />
            <input
              ref={searchInputRef}
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="항목 제목, 내용 또는 태그 검색..."
              className="archive-search-input w-full bg-[#071713] border border-emerald-500/40 rounded-lg pl-9 pr-4 py-2 text-xs text-[#00ff9d] placeholder-emerald-700 focus:outline-none focus:border-[#00ff9d] shadow-inner"
            />
          </div>

          {/* Content List */}
          <div className="flex-1 min-h-0 overflow-y-auto space-y-2.5 pr-1 scrollbar-thin scrollbar-thumb-emerald-800">
            {filteredItems.length === 0 ? (
              <div className="p-8 text-center border border-dashed border-emerald-900 rounded-lg text-xs text-emerald-600">
                검색 결과가 없거나 등록된 항목이 없습니다.
              </div>
            ) : (
          filteredItems.map((item: any) => (
            <div
              key={item.id}
              onClick={() => {
                if (onPlaySound) onPlaySound(720, 0.08);
                if (category === 'STORY' && onNavigateView) {
                    onNavigateView('writing_studio');
                } else {
                    setViewerDoc(item);
                }
              }}
              className="p-3.5 rounded-lg bg-[#071612]/90 border border-emerald-900/80 transition-all cursor-pointer flex flex-col sm:flex-row sm:items-center justify-between gap-2 group shadow-[0_2px_10px_rgba(0,0,0,0.4)] cyber-interactive"
            >
              <div className="flex-1 space-y-1">
                <div className="flex items-center gap-2">
                  <span className="px-1.5 py-0.5 rounded text-[9px] font-bold bg-[#0f2e24] border border-[#00ff9d]/40 text-[#00ff9d]">
                    {item.tag}
                  </span>
                  <h3 className="text-xs sm:text-sm font-bold text-[#e2f8ea] group-hover:text-[#00ff9d] transition-colors">
                    {item.title}
                  </h3>
                </div>
                <p className="text-[11px] text-emerald-400/80 leading-relaxed">
                  {item.summary}
                </p>
              </div>
              <div className="flex items-center gap-2 shrink-0 self-end sm:self-center">
                {category === 'STORY' && onNavigateView && (
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      if (onPlaySound) onPlaySound(880, 0.09);
                      onNavigateView('writing_studio');
                    }}
                    className="px-3 py-1 rounded bg-[#093323] hover:bg-[#00ff9d] border border-[#00ff9d] text-[#00ff9d] hover:text-black font-extrabold text-xs transition-all shadow-md flex items-center gap-1 active:scale-95 cursor-pointer"
                  >
                    <Edit3 className="w-3.5 h-3.5" />
                    <span>집필</span>
                  </button>
                )}
                {isDocEditMode && (
                    <div className="flex gap-1 ml-2">
                        <button onClick={(e) => { e.stopPropagation(); handleRenameDocument(item.id, item.title); }} className="p-1 hover:text-white">✏️</button>
                        <button onClick={(e) => { e.stopPropagation(); handleDeleteDocument(item.id); }} className="p-1 hover:text-red-500">🗑️</button>
                    </div>
                )}
                <span className="text-[10px] text-emerald-600 font-mono ml-1">{item.date}</span>
                <ChevronRight className="w-4 h-4 text-emerald-600 group-hover:text-[#00ff9d] transition-transform group-hover:translate-x-0.5" />
              </div>
              </div>
            ))
          )}
          </div>
        </>
      )}

      {viewerDoc && (
          <div className="fixed inset-0 z-50 bg-black/80 flex items-center justify-center p-4" onClick={() => setViewerDoc(null)}>
              <div className="bg-[#071612] border border-[#00ff9d] rounded-lg p-6 w-full max-w-lg text-emerald-100" onClick={e => e.stopPropagation()}>
                  <h3 className="text-lg font-bold text-[#00ff9d] mb-2">{viewerDoc.title}</h3>
                  <p className="text-sm text-emerald-200/90 leading-relaxed whitespace-pre-wrap">{viewerDoc.content || viewerDoc.summary}</p>
                  <button className="mt-4 px-3 py-1 bg-[#00ff9d]/20 text-[#00ff9d] border border-[#00ff9d] rounded cursor-pointer" onClick={() => setViewerDoc(null)}>닫기</button>
              </div>
          </div>
      )}

      {notice && (
        <div className="mt-2 px-3 py-2 rounded bg-amber-950/80 border border-amber-500/60 text-amber-200 text-xs flex items-center justify-between">
          <span>{notice}</span>
          <button type="button" onClick={() => setNotice('')} className="text-amber-300 hover:text-white ml-2 font-bold">✕</button>
        </div>
      )}

      {modalMode && (
        <div
          onClick={() => setModalMode(null)}
          className="fixed inset-0 z-50 bg-black/75 flex items-center justify-center p-4"
        >
          <form
            onSubmit={submitModal}
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-md bg-[#071612] border border-[#00ff9d] rounded-lg p-4 text-xs text-emerald-100 space-y-3 shadow-[0_0_25px_rgba(0,255,157,0.3)]"
          >
            <h4 className="font-bold text-[#00ff9d]">
              {modalMode.type === 'add'
                ? '새 분류 추가'
                : modalMode.type === 'add_doc'
                ? '새 글 추가'
                : modalMode.type === 'rename' || modalMode.type === 'rename_doc'
                ? '이름 변경'
                : '삭제 확인'}
            </h4>
              {modalMode.type === 'delete' || modalMode.type === 'delete_doc' || modalMode.type === 'delete_all' ? (
              <p className="text-emerald-200/90">
                {modalMode.type === 'delete_all'
                  ? '현재 목록의 모든 항목을 정말로 삭제하시겠습니까?'
                  : `‘${modalMode.type === 'delete_doc' ? items.find((i:any)=>i.id===modalMode.target)?.title : modalMode.target}’ 항목을 정말로 삭제하시겠습니까?`}
              </p>
            ) : modalMode.type === 'add_doc' ? (
              <div className="space-y-2">
                <input
                  type="text"
                  autoFocus
                  value={modalMode.value}
                  onChange={(e) => setModalMode({ ...modalMode, value: e.target.value })}
                  placeholder="문서 제목을 입력하세요"
                  className="w-full bg-[#030d0a] border border-emerald-500/50 rounded px-2.5 py-1.5 text-emerald-100 focus:outline-none focus:border-[#00ff9d]"
                />
                <textarea
                  rows={4}
                  value={modalMode.content}
                  onChange={(e) => setModalMode({ ...modalMode, content: e.target.value })}
                  placeholder="문서 본문 내용을 입력하세요"
                  className="w-full bg-[#030d0a] border border-emerald-500/50 rounded px-2.5 py-1.5 text-emerald-100 focus:outline-none focus:border-[#00ff9d] resize-none"
                />
              </div>
            ) : (
              <input
                type="text"
                autoFocus
                value={modalMode.value}
                onChange={(e) => setModalMode({ ...modalMode, value: e.target.value })}
                placeholder="이름을 입력하세요"
                className="w-full bg-[#030d0a] border border-emerald-500/50 rounded px-2.5 py-1.5 text-emerald-100 focus:outline-none focus:border-[#00ff9d]"
              />
            )}
            <div className="flex justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={() => setModalMode(null)}
                className="px-3 py-1 rounded bg-emerald-950 border border-emerald-500/40 text-emerald-300 cursor-pointer"
              >
                취소
              </button>
              <button
                type="submit"
                className="px-3 py-1 rounded bg-[#00ff9d] text-black font-bold cursor-pointer"
              >
                확인
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};

// Switching categories must not write the previous category into the next one.
export const CategoryListView: React.FC<CategoryListViewProps> = props => <CategoryListContent key={props.category} {...props}/>;
