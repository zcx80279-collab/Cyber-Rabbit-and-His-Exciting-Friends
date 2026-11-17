import {StoredImage} from './StoredImage';
import React, { useState, useEffect, useRef } from 'react';
import {
  Search,
  Users,
  Plus,
  LayoutGrid,
  List,
  ArrowLeft,
  MoreVertical,
  Trash2,
  Tag,
  Lock,
  Unlock,
  Check,
  X,
  Upload,
  Sparkles,
  AlertTriangle,
} from 'lucide-react';
import {
  CharacterRecord,
  CharacterCategory,
  CATEGORY_LABELS,
  getStoredCharacters,
  saveStoredCharacters,
  deleteCharacterFromStorage,
  updateCharacterCategoryInStorage,
  updateCharacterPrivacyInStorage,
  createCharacterInStorage,
  compressImageFile,
} from '../utils/characterArchiveStorage';

export interface CharacterProfileView2Props {
  onNavigateToProfile: () => void;
  onSelectCharacter?: (id: string) => void;
  onBackToIndex?: () => void;
  onPlaySound?: (freq: number, duration?: number) => void;
}

export const CharacterProfileView2: React.FC<CharacterProfileView2Props> = ({
  onNavigateToProfile,
  onSelectCharacter,
  onBackToIndex,
  onPlaySound,
}) => {
  const [characters, setCharacters] = useState<CharacterRecord[]>([]);
  const [activeCategory, setActiveCategory] = useState<
    'ALL' | CharacterCategory | 'PRIVATE'
  >('ALL');
  const [searchQuery, setSearchQuery] = useState('');
  const [openMenuCharId, setOpenMenuCharId] = useState<string | null>(null);

  // Modals state
  const [charToDelete, setCharToDelete] = useState<CharacterRecord | null>(null);
  const [categoryModalChar, setCategoryModalChar] =
    useState<CharacterRecord | null>(null);
  const [showCreateModal, setShowCreateModal] = useState<boolean>(false);

  // New Character Form State
  const [newName, setNewName] = useState('');
  const [newTitle, setNewTitle] = useState('');
  const [newCategory, setNewCategory] = useState<CharacterCategory>('MAIN');
  const [newRole, setNewRole] = useState('모험가 / 방랑자');
  const [newIsPrivate, setNewIsPrivate] = useState<boolean>(false);
  const [newImage, setNewImage] = useState<string>(
    '/assets/aistudio/1793230512950_1__1__1d7eec28.png'
  );
  const fileInputRef = useRef<HTMLInputElement>(null);

  const playBlip = (freq = 640, dur = 0.07) => {
    if (onPlaySound) onPlaySound(freq, dur);
  };

  // Sync with storage changes and image updates
  useEffect(() => {
    const handleSync = async () => {
      const chars = await getStoredCharacters();
      setCharacters(chars);
    };
    handleSync();

    window.addEventListener('omnis_characters_changed', handleSync);
    window.addEventListener('omnis_character_image_changed', handleSync);
    return () => {
      window.removeEventListener('omnis_characters_changed', handleSync);
      window.removeEventListener('omnis_character_image_changed', handleSync);
    };
  }, []);

  // Close card menus on outside click
  useEffect(() => {
    const handleDocClick = () => setOpenMenuCharId(null);
    document.addEventListener('click', handleDocClick);
    return () => document.removeEventListener('click', handleDocClick);
  }, []);

  // Filter calculations
  const totalCount = characters.length;
  const mainCount = characters.filter((c) => c.category === 'MAIN').length;
  const subCount = characters.filter((c) => c.category === 'SUB').length;
  const etcCount = characters.filter((c) => c.category === 'ETC').length;
  const unclassifiedCount = characters.filter(
    (c) => !c.category || c.category === 'UNCLASSIFIED'
  ).length;
  const privateCount = characters.filter((c) => c.isPrivate).length;

  const filteredCharacters = characters.filter((char) => {
    let matchesCat = true;
    if (activeCategory === 'ALL') {
      matchesCat = true;
    } else if (activeCategory === 'PRIVATE') {
      matchesCat = Boolean(char.isPrivate);
    } else if (activeCategory === 'UNCLASSIFIED') {
      matchesCat = !char.category || char.category === 'UNCLASSIFIED';
    } else {
      matchesCat = char.category === activeCategory;
    }

    const q = searchQuery.trim().toLowerCase();
    const matchesSearch =
      !q ||
      char.name.toLowerCase().includes(q) ||
      (char.title && char.title.toLowerCase().includes(q)) ||
      char.role.toLowerCase().includes(q) ||
      char.tags.some((t) => t.toLowerCase().includes(q));

    return matchesCat && matchesSearch;
  });

  const handleCardClick = (id: string) => {
    playBlip(760, 0.08);
    onSelectCharacter?.(id);
    onNavigateToProfile();
  };

  // Handle Deletion
  const handleConfirmDelete = async () => {
    if (!charToDelete) return;
    playBlip(440, 0.12);
    try {
      await deleteCharacterFromStorage(charToDelete.id);
    } catch (error) {
      console.warn('삭제 실패:', error);
      return;
    }
    setCharacters((prev) => prev.filter((c) => c.id !== charToDelete.id));
    setCharToDelete(null);
  };

  // Handle Category Change
  const handleChangeCategory = (category: CharacterCategory) => {
    if (!categoryModalChar) return;
    playBlip(720, 0.08);
    updateCharacterCategoryInStorage(categoryModalChar.id, category);
    setCharacters((prev) =>
      prev.map((c) => (c.id === categoryModalChar.id ? { ...c, category } : c))
    );
    setCategoryModalChar(null);
  };

  // Handle Privacy Toggle
  const handleTogglePrivacy = (char: CharacterRecord, e: React.MouseEvent) => {
    e.stopPropagation();
    playBlip(700, 0.06);
    const nextPrivacy = !char.isPrivate;
    updateCharacterPrivacyInStorage(char.id, nextPrivacy);
    setCharacters((prev) =>
      prev.map((c) =>
        c.id === char.id ? { ...c, isPrivate: nextPrivacy } : c
      )
    );
    setOpenMenuCharId(null);
  };

  // Handle New Character Creation
  const handleCreateSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newName.trim()) return;
    playBlip(880, 0.1);

    try {
      await createCharacterInStorage({
        name: newName.trim(),
        title: newTitle.trim() || undefined,
        category: newCategory,
        isPrivate: newIsPrivate,
        role: newRole.trim() || '모험가',
        image: newImage,
        tags: ['#신규캐릭터', '#판타지'],
        quote: '“새로운 모험이 기다리는 곳으로 발걸음을 옮긴다.”',
        personality: '모험심이 강하고 호기심 넘치는 성격.',
      });

      setCharacters(getStoredCharacters());
      setShowCreateModal(false);
      setNewName('');
      setNewTitle('');
      setNewRole('모험가 / 방랑자');
      setNewCategory('MAIN');
      setNewIsPrivate(false);
    } catch (error) {
      console.warn('캐릭터 추가 실패:', error);
    }
  };

  const handleImageUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    playBlip(800, 0.08);
    try {
      const compressed = await compressImageFile(file, 720, 720, 0.82);
      if (compressed) {
        setNewImage(compressed);
      }
    } catch (err) {
      console.warn('[Creation] Image compression warning:', err);
    }
    e.target.value = '';
  };

  return (
    <div className="w-full h-full bg-[#050d0a] text-[#00ff9d] font-mono p-4 flex flex-col gap-4 border border-[#00ff9d]/30 rounded-xl overflow-hidden relative select-none">
      {/* Top Header */}
      <div className="flex items-center justify-between border-b border-[#00ff9d]/30 pb-3 shrink-0">
        <div className="flex items-center gap-3">
          <h1 className="text-lg sm:text-xl font-extrabold tracking-widest text-[#00ff9d]">
            사이버토끼OS // ARKDIVE
          </h1>
          <span className="text-emerald-400 text-xs sm:text-sm">
            | [아카이브] 캐릭터 도감 (CHARACTER ARCHIVE)
          </span>
        </div>
        <div className="flex gap-2">
          {onBackToIndex && (
            <button
              type="button"
              onClick={() => {
                playBlip(520, 0.08);
                onBackToIndex();
              }}
              className="px-3.5 py-1.5 border border-[#00ff9d] rounded-lg hover:bg-[#00ff9d]/15 flex items-center gap-1.5 font-bold text-xs text-[#00ff9d] hover:text-white transition-all cursor-pointer"
            >
              <ArrowLeft className="w-4 h-4" />
              <span>메인 인덱스로</span>
            </button>
          )}
        </div>
      </div>

      {/* Hero Header */}
      <div className="flex items-center justify-between bg-[#071713] p-4 sm:p-5 rounded-xl border border-[#00ff9d]/40 shrink-0 shadow-md">
        <div className="flex items-center gap-4">
          <Users className="w-10 h-10 text-[#00ff9d]" />
          <div>
            <h2 className="text-xl font-black text-white tracking-wide">
              캐릭터 도감
            </h2>
            <p className="text-xs text-emerald-400 mt-0.5">
              CHARACTER ARCHIVE // 인물 프로필 관리
            </p>
          </div>
        </div>
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={() => {
              playBlip(800, 0.08);
              setShowCreateModal(true);
            }}
            className="px-3.5 py-2 bg-[#00ff9d] text-black rounded-lg font-black text-xs hover:bg-emerald-300 transition-colors flex items-center gap-1.5 cursor-pointer shadow-md"
          >
            <Plus className="w-4 h-4" />
            <span>새 캐릭터 추가</span>
          </button>
        </div>
      </div>

      {/* Main Content Area */}
      <div className="flex gap-4 flex-1 min-h-0 overflow-hidden">
        {/* Left Sidebar (Category Filter) */}
        <div className="w-60 flex flex-col gap-2 border border-[#00ff9d]/40 p-3 bg-[#061612]/90 rounded-xl h-full overflow-y-auto custom-scrollbar shrink-0 shadow-md">
          <div className="text-xs font-bold text-emerald-400 pb-2 border-b border-emerald-800/40 uppercase tracking-wider flex items-center gap-1.5">
            <Tag className="w-3.5 h-3.5 text-[#00ff9d]" />
            <span>등장 구분 분류</span>
          </div>

          <CategoryFilterButton
            label={`전체 (${totalCount})`}
            desc="모든 인물 열람"
            isActive={activeCategory === 'ALL'}
            onClick={() => {
              playBlip(600, 0.05);
              setActiveCategory('ALL');
            }}
          />

          <CategoryFilterButton
            label={`메인 캐릭터 (${mainCount})`}
            desc="주요 인물"
            badge="MAIN"
            badgeColor="bg-[#00ff9d]/20 text-[#00ff9d]"
            isActive={activeCategory === 'MAIN'}
            onClick={() => {
              playBlip(600, 0.05);
              setActiveCategory('MAIN');
            }}
          />

          <CategoryFilterButton
            label={`서브 캐릭터 (${subCount})`}
            desc="조연 인물"
            badge="SUB"
            badgeColor="bg-cyan-950/60 text-cyan-300"
            isActive={activeCategory === 'SUB'}
            onClick={() => {
              playBlip(600, 0.05);
              setActiveCategory('SUB');
            }}
          />

          <CategoryFilterButton
            label={`기타 / 외전 (${etcCount})`}
            desc="외전 및 조력자"
            badge="ETC"
            badgeColor="bg-purple-950/60 text-purple-300"
            isActive={activeCategory === 'ETC'}
            onClick={() => {
              playBlip(600, 0.05);
              setActiveCategory('ETC');
            }}
          />

          <CategoryFilterButton
            label={`미분류 (${unclassifiedCount})`}
            desc="구분 미지정"
            badge="NONE"
            badgeColor="bg-neutral-800 text-neutral-300"
            isActive={activeCategory === 'UNCLASSIFIED'}
            onClick={() => {
              playBlip(600, 0.05);
              setActiveCategory('UNCLASSIFIED');
            }}
          />

          <div className="pt-2 border-t border-emerald-800/40 mt-1">
            <CategoryFilterButton
              label={`비공개 (${privateCount})`}
              desc="비공개 인물 필터"
              badge="PRIVATE"
              badgeColor="bg-rose-950/70 text-rose-300"
              isActive={activeCategory === 'PRIVATE'}
              onClick={() => {
                playBlip(600, 0.05);
                setActiveCategory('PRIVATE');
              }}
            />
          </div>

          <div className="mt-auto pt-3 border-t border-[#00ff9d]/20">
            <button
              type="button"
              onClick={() => {
                playBlip(640, 0.06);
                setActiveCategory('ALL');
                setSearchQuery('');
              }}
              className="text-left py-2 px-3 hover:bg-[#00ff9d]/10 text-emerald-400 hover:text-[#00ff9d] text-xs font-bold rounded-lg w-full transition-colors cursor-pointer border border-transparent hover:border-[#00ff9d]/30"
            >
              🏷️ 필터 초기화
            </button>
          </div>
        </div>

        {/* Right Content */}
        <div className="flex-1 flex flex-col gap-3 min-w-0 h-full overflow-hidden">
          {/* Controls Bar */}
          <div className="flex items-center justify-between shrink-0 bg-[#061713] p-2.5 rounded-xl border border-emerald-800/40">
            <div className="flex items-center gap-2">
              <span className="text-xs font-bold text-white px-2.5 py-1 rounded bg-[#092b1f] border border-[#00ff9d]/40">
                표시 인원: {filteredCharacters.length}명
              </span>
            </div>
            <div className="flex gap-2 items-center max-w-xs w-full">
              <div className="relative w-full">
                <Search className="w-3.5 h-3.5 absolute left-2.5 top-2.5 text-emerald-500" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="캐릭터 이름, 이명, 태그 검색..."
                  className="bg-[#030d0a] border border-[#00ff9d]/40 pl-8 pr-3 py-1.5 rounded-lg text-xs text-[#00ff9d] placeholder-emerald-800 focus:outline-none focus:border-[#00ff9d] w-full"
                />
              </div>
            </div>
          </div>

          {/* Cards Grid */}
          <div className="flex-1 overflow-y-auto custom-scrollbar pr-1 min-h-0">
            {filteredCharacters.length === 0 ? (
              <div className="h-64 flex flex-col items-center justify-center border-2 border-dashed border-emerald-800/40 rounded-xl p-8 text-center bg-[#061410]/50">
                <Users className="w-12 h-12 text-emerald-600 mb-3" />
                <h3 className="text-sm font-bold text-emerald-300">
                  표시할 캐릭터가 없습니다.
                </h3>
                <p className="text-xs text-emerald-600 mt-1 mb-4">
                  선택한 분류에 해당하는 인물이 없거나 모두 삭제되었습니다.
                </p>
                <button
                  type="button"
                  onClick={() => setShowCreateModal(true)}
                  className="px-4 py-2 bg-[#00ff9d] text-black text-xs font-black rounded-lg hover:bg-emerald-300 transition-colors cursor-pointer"
                >
                  새 캐릭터 추가하기
                </button>
              </div>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-3.5 pb-4">
                {filteredCharacters.map((char, index) => {
                  const isMenuOpen = openMenuCharId === char.id;
                  const catLabel =
                    char.category === 'MAIN'
                      ? '메인'
                      : char.category === 'SUB'
                      ? '서브'
                      : char.category === 'ETC'
                      ? '기타'
                      : '미분류';

                  const badgeStyle =
                    char.category === 'MAIN'
                      ? 'bg-[#00ff9d]/20 text-[#00ff9d] border-[#00ff9d]/50'
                      : char.category === 'SUB'
                      ? 'bg-cyan-950/60 text-cyan-300 border-cyan-500/50'
                      : char.category === 'ETC'
                      ? 'bg-purple-950/60 text-purple-300 border-purple-500/50'
                      : 'bg-neutral-800 text-neutral-300 border-neutral-600';

                  return (
                    <div
                      key={`${char.id}_${index}`}
                      onClick={() => handleCardClick(char.id)}
                      className="border border-[#00ff9d]/40 hover:border-[#00ff9d] rounded-xl p-3.5 flex flex-col gap-2.5 cursor-pointer bg-[#061813] hover:bg-[#08221b] transition-all group relative shadow-md"
                    >
                      {/* Top Badges & More Button */}
                      <div className="flex items-center justify-between z-10">
                        <div className="flex items-center gap-1.5 flex-wrap">
                          <span
                            className={`text-[10px] font-black px-2 py-0.5 rounded border ${badgeStyle}`}
                          >
                            {catLabel}
                          </span>
                          {char.isPrivate && (
                            <span className="text-[10px] font-black px-1.5 py-0.5 rounded bg-rose-950/80 text-rose-300 border border-rose-500/50 flex items-center gap-0.5">
                              <Lock className="w-2.5 h-2.5" />
                              <span>비공개</span>
                            </span>
                          )}
                        </div>

                        {/* More Menu Trigger */}
                        <div className="relative">
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              playBlip(700, 0.05);
                              setOpenMenuCharId(isMenuOpen ? null : char.id);
                            }}
                            className="p-1 rounded-md text-emerald-400 hover:text-white hover:bg-black/40 border border-transparent hover:border-emerald-500/40 cursor-pointer"
                            title="옵션 더보기"
                          >
                            <MoreVertical className="w-4 h-4" />
                          </button>

                          {/* Dropdown Menu */}
                          {isMenuOpen && (
                            <div
                              onClick={(e) => e.stopPropagation()}
                              className="absolute right-0 top-full mt-1 w-36 bg-[#071d15] border border-[#00ff9d] rounded-lg shadow-2xl z-30 p-1 text-xs space-y-0.5 animate-in fade-in zoom-in-95 duration-150"
                            >
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  setOpenMenuCharId(null);
                                  setCategoryModalChar(char);
                                }}
                                className="w-full text-left px-2.5 py-1.5 rounded hover:bg-[#0d3b2a] text-emerald-200 hover:text-[#00ff9d] flex items-center gap-1.5 cursor-pointer"
                              >
                                <Tag className="w-3.5 h-3.5 text-emerald-400" />
                                <span>분류 변경</span>
                              </button>

                              <button
                                type="button"
                                onClick={(e) => handleTogglePrivacy(char, e)}
                                className="w-full text-left px-2.5 py-1.5 rounded hover:bg-[#0d3b2a] text-emerald-200 hover:text-[#00ff9d] flex items-center gap-1.5 cursor-pointer"
                              >
                                {char.isPrivate ? (
                                  <>
                                    <Unlock className="w-3.5 h-3.5 text-emerald-400" />
                                    <span>공개로 전환</span>
                                  </>
                                ) : (
                                  <>
                                    <Lock className="w-3.5 h-3.5 text-rose-400" />
                                    <span>비공개 설정</span>
                                  </>
                                )}
                              </button>

                              <div className="border-t border-emerald-900/60 my-1" />

                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  setOpenMenuCharId(null);
                                  setCharToDelete(char);
                                }}
                                className="w-full text-left px-2.5 py-1.5 rounded hover:bg-rose-950/80 text-rose-300 hover:text-white flex items-center gap-1.5 cursor-pointer"
                              >
                                <Trash2 className="w-3.5 h-3.5 text-rose-400" />
                                <span>캐릭터 삭제</span>
                              </button>
                            </div>
                          )}
                        </div>
                      </div>

                      {/* Card Illustration Frame (동일 원본 이미지 사용, 비율 유지) */}
                      <div className="h-44 bg-[#040e0b] rounded-lg overflow-hidden border border-emerald-800/40 flex items-center justify-center relative p-1.5">
                        <StoredImage
                          src={char.image}
                          alt={char.name}
                          className="w-full h-full object-contain glitch-zoom-bg"
                        />
                        <div className="absolute inset-0 bg-gradient-to-t from-black/60 via-transparent to-transparent pointer-events-none" />
                      </div>

                      {/* Info Text */}
                      <div className="space-y-0.5">
                        <h4 className="font-black text-sm text-white group-hover:text-[#00ff9d] transition-colors truncate">
                          {char.name}
                        </h4>
                        {char.title && (
                          <p className="text-[10px] text-emerald-400 font-bold truncate">
                            {char.title}
                          </p>
                        )}
                        <p className="text-xs text-emerald-300/80 truncate">
                          {char.role}
                        </p>
                      </div>
                    </div>
                  );
                })}

                {/* Add Character Slot Card */}
                <div
                  onClick={() => setShowCreateModal(true)}
                  className="border-2 border-dashed border-[#00ff9d]/40 rounded-xl p-4 min-h-[220px] flex flex-col items-center justify-center gap-2.5 cursor-pointer hover:border-[#00ff9d] hover:bg-[#00ff9d]/5 transition-all text-emerald-400 hover:text-[#00ff9d] group"
                >
                  <Plus className="w-10 h-10 group-hover:scale-110 transition-transform" />
                  <span className="font-bold text-xs tracking-wider">
                    새 캐릭터 추가
                  </span>
                </div>
              </div>
            )}
          </div>
        </div>
      </div>

      {/* MODAL 1: CONFIRM DELETE */}
      {charToDelete && (
        <div
          onClick={() => setCharToDelete(null)}
          className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-4 animate-in fade-in duration-200"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-md bg-[#071a14] border-2 border-rose-500/70 rounded-xl p-5 shadow-[0_0_30px_rgba(244,63,94,0.3)] text-emerald-100 font-mono space-y-4"
          >
            <div className="flex items-center gap-2 text-rose-400 font-bold text-sm border-b border-rose-500/30 pb-2">
              <AlertTriangle className="w-5 h-5 text-rose-400" />
              <span>캐릭터 삭제 확인</span>
            </div>

            <p className="text-xs text-emerald-200 leading-relaxed">
              정말로 <strong className="text-white">[{charToDelete.name}]</strong> 캐릭터를 도감에서 삭제하시겠습니까?
            </p>
            <p className="text-[11px] text-rose-400/90 leading-tight">
              * 삭제하면 해당 캐릭터의 목록 카드와 상세 데이터가 함께 제거되며 복구할 수 없습니다.
            </p>

            <div className="flex justify-end gap-2 pt-2 border-t border-emerald-800/40">
              <button
                type="button"
                onClick={() => setCharToDelete(null)}
                className="px-3.5 py-1.5 rounded-lg bg-emerald-950 text-emerald-300 border border-emerald-700/50 text-xs font-bold hover:bg-emerald-900 cursor-pointer"
              >
                취소
              </button>
              <button
                type="button"
                onClick={handleConfirmDelete}
                className="px-4 py-1.5 rounded-lg bg-rose-600 hover:bg-rose-500 text-white font-bold text-xs shadow cursor-pointer transition-colors"
              >
                삭제 확인
              </button>
            </div>
          </div>
        </div>
      )}

      {/* MODAL 2: CHANGE CATEGORY */}
      {categoryModalChar && (
        <div
          onClick={() => setCategoryModalChar(null)}
          className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-4 animate-in fade-in duration-200"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-sm bg-[#071a14] border-2 border-[#00ff9d] rounded-xl p-5 shadow-[0_0_30px_rgba(0,255,157,0.3)] text-emerald-100 font-mono space-y-4"
          >
            <div className="flex items-center justify-between border-b border-[#00ff9d]/30 pb-2">
              <div className="flex items-center gap-2 text-[#00ff9d] font-bold text-sm">
                <Tag className="w-4 h-4" />
                <span>등장 구분 분류 변경</span>
              </div>
              <button
                type="button"
                onClick={() => setCategoryModalChar(null)}
                className="text-emerald-400 hover:text-white text-xs cursor-pointer"
              >
                ✕
              </button>
            </div>

            <p className="text-xs text-emerald-200">
              <strong className="text-white">[{categoryModalChar.name}]</strong>의 등장 구분을 선택하세요:
            </p>

            <div className="space-y-2">
              {[
                { cat: 'MAIN', label: '메인 캐릭터', desc: '작품의 핵심 주역' },
                { cat: 'SUB', label: '서브 캐릭터', desc: '주요 조연 및 동료' },
                { cat: 'ETC', label: '기타 / 외전', desc: '외전 및 조력 인물' },
                { cat: 'UNCLASSIFIED', label: '미분류', desc: '구분 미지정 상태' },
              ].map((item) => (
                <button
                  key={item.cat}
                  type="button"
                  onClick={() => handleChangeCategory(item.cat as CharacterCategory)}
                  className={`w-full p-2.5 rounded-lg border text-left flex items-center justify-between transition-all cursor-pointer ${
                    categoryModalChar.category === item.cat
                      ? 'bg-[#00ff9d] text-black border-[#00ff9d] font-black'
                      : 'bg-[#040f0c] text-emerald-200 border-emerald-800/40 hover:border-[#00ff9d]/60'
                  }`}
                >
                  <div>
                    <span className="block text-xs font-bold">{item.label}</span>
                    <span className="block text-[10px] opacity-75">{item.desc}</span>
                  </div>
                  {categoryModalChar.category === item.cat && (
                    <Check className="w-4 h-4 text-black" />
                  )}
                </button>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* MODAL 3: CREATE CHARACTER */}
      {showCreateModal && (
        <div
          onClick={() => setShowCreateModal(false)}
          className="fixed inset-0 z-50 bg-black/85 backdrop-blur-sm flex items-center justify-center p-4 animate-in fade-in duration-200 overflow-y-auto"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-md bg-[#071a14] border-2 border-[#00ff9d] rounded-xl p-5 shadow-[0_0_35px_rgba(0,255,157,0.3)] text-emerald-100 font-mono space-y-4 my-6"
          >
            <div className="flex items-center justify-between border-b border-[#00ff9d]/30 pb-2">
              <div className="flex items-center gap-2 text-[#00ff9d] font-bold text-sm">
                <Sparkles className="w-4 h-4" />
                <span>새 캐릭터 등록</span>
              </div>
              <button
                type="button"
                onClick={() => setShowCreateModal(false)}
                className="text-emerald-400 hover:text-white text-xs cursor-pointer"
              >
                ✕
              </button>
            </div>

            <form onSubmit={handleCreateSubmit} className="space-y-3 text-xs">
              <div>
                <label className="block text-[10px] font-bold text-[#00ff9d] mb-1">
                  이름 (NAME) *
                </label>
                <input
                  type="text"
                  required
                  placeholder="예: 엘라 (ELLA)"
                  value={newName}
                  onChange={(e) => setNewName(e.target.value)}
                  className="w-full bg-[#030d0a] border border-emerald-700/50 rounded-lg px-3 py-2 text-emerald-100 focus:outline-none focus:border-[#00ff9d]"
                />
              </div>

              <div>
                <label className="block text-[10px] font-bold text-[#00ff9d] mb-1">
                  이명 (TITLE / ALIAS)
                </label>
                <input
                  type="text"
                  placeholder="예: 에메랄드의 마법사"
                  value={newTitle}
                  onChange={(e) => setNewTitle(e.target.value)}
                  className="w-full bg-[#030d0a] border border-emerald-700/50 rounded-lg px-3 py-2 text-emerald-100 focus:outline-none focus:border-[#00ff9d]"
                />
              </div>

              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="block text-[10px] font-bold text-[#00ff9d] mb-1">
                    등장 구분 *
                  </label>
                  <select
                    value={newCategory}
                    onChange={(e) =>
                      setNewCategory(e.target.value as CharacterCategory)
                    }
                    className="w-full bg-[#030d0a] border border-emerald-700/50 rounded-lg px-3 py-2 text-emerald-100 focus:outline-none focus:border-[#00ff9d]"
                  >
                    <option value="MAIN">메인 캐릭터</option>
                    <option value="SUB">서브 캐릭터</option>
                    <option value="ETC">기타 / 외전</option>
                    <option value="UNCLASSIFIED">미분류</option>
                  </select>
                </div>

                <div>
                  <label className="block text-[10px] font-bold text-[#00ff9d] mb-1">
                    공개 설정
                  </label>
                  <select
                    value={newIsPrivate ? 'private' : 'public'}
                    onChange={(e) => setNewIsPrivate(e.target.value === 'private')}
                    className="w-full bg-[#030d0a] border border-emerald-700/50 rounded-lg px-3 py-2 text-emerald-100 focus:outline-none focus:border-[#00ff9d]"
                  >
                    <option value="public">공개 (PUBLIC)</option>
                    <option value="private">비공개 (PRIVATE)</option>
                  </select>
                </div>
              </div>

              <div>
                <label className="block text-[10px] font-bold text-[#00ff9d] mb-1">
                  직업 / 역할
                </label>
                <input
                  type="text"
                  placeholder="예: 음유시인 / 스카우트"
                  value={newRole}
                  onChange={(e) => setNewRole(e.target.value)}
                  className="w-full bg-[#030d0a] border border-emerald-700/50 rounded-lg px-3 py-2 text-emerald-100 focus:outline-none focus:border-[#00ff9d]"
                />
              </div>

              {/* Image Preview & Upload */}
              <div>
                <label className="block text-[10px] font-bold text-[#00ff9d] mb-1">
                  대표 일러스트
                </label>
                <div className="flex items-center gap-3 bg-[#030d0a] p-2 rounded-lg border border-emerald-800/40">
                  <div className="w-14 h-14 rounded-lg bg-[#071a13] border border-emerald-600/40 overflow-hidden shrink-0 flex items-center justify-center">
                    <img
                      src={newImage}
                      alt="Preview"
                      className="w-full h-full object-contain"
                    />
                  </div>
                  <div className="flex-1 space-y-1">
                    <button
                      type="button"
                      onClick={() => fileInputRef.current?.click()}
                      className="px-2.5 py-1 rounded bg-[#092b1f] hover:bg-[#00ff9d] text-[#00ff9d] hover:text-black border border-[#00ff9d]/50 text-[10px] font-bold flex items-center gap-1 cursor-pointer transition-colors"
                    >
                      <Upload className="w-3 h-3" />
                      <span>이미지 파일 선택</span>
                    </button>
                    <span className="block text-[9px] text-emerald-500">
                      PNG, JPG 또는 WebP
                    </span>
                  </div>
                  <input
                    type="file"
                    ref={fileInputRef}
                    onChange={handleImageUpload}
                    accept="image/*"
                    className="hidden"
                  />
                </div>
              </div>

              <div className="flex justify-end gap-2 pt-3 border-t border-emerald-800/40">
                <button
                  type="button"
                  onClick={() => setShowCreateModal(false)}
                  className="px-3.5 py-1.5 rounded-lg bg-emerald-950 text-emerald-300 border border-emerald-700/50 text-xs font-bold hover:bg-emerald-900 cursor-pointer"
                >
                  취소
                </button>
                <button
                  type="submit"
                  className="px-4 py-1.5 rounded-lg bg-[#00ff9d] text-black font-extrabold text-xs hover:bg-emerald-300 cursor-pointer transition-colors shadow"
                >
                  생성 완료 ▷
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};

function CategoryFilterButton({
  label,
  desc,
  badge,
  badgeColor,
  isActive,
  onClick,
}: {
  label: string;
  desc: string;
  badge?: string;
  badgeColor?: string;
  isActive: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={`w-full text-left p-2.5 rounded-lg border transition-all cursor-pointer flex items-center justify-between group ${
        isActive
          ? 'bg-[#00ff9d] text-black border-[#00ff9d] font-black shadow-sm'
          : 'bg-[#040f0c] text-emerald-200 border-emerald-800/40 hover:border-emerald-600/60 hover:bg-[#082218]'
      }`}
    >
      <div>
        <span
          className={`block text-xs font-bold ${
            isActive ? 'text-black' : 'text-emerald-100 group-hover:text-white'
          }`}
        >
          {label}
        </span>
        <span
          className={`block text-[10px] ${
            isActive ? 'text-black/75' : 'text-emerald-500'
          }`}
        >
          {desc}
        </span>
      </div>
      {badge && (
        <span
          className={`text-[9px] font-black px-1.5 py-0.5 rounded border ${
            isActive
              ? 'bg-black text-[#00ff9d] border-black'
              : badgeColor || 'bg-black/50 text-emerald-300 border-emerald-700'
          }`}
        >
          {badge}
        </span>
      )}
    </button>
  );
}
