import React, { useRef, useState } from 'react';
import {
  X,
  Search,
  Upload,
  FolderPlus,
  Image as ImageIcon,
  Trash2,
  Calendar,
  HardDrive,
  Tag,
  ExternalLink,
  Folder,
  GripHorizontal,
  Cpu,
  ChevronLeft,
  ChevronRight,
  Grid,
  Sparkles,
} from 'lucide-react';
import { useResizableWindow } from '../hooks/useResizableWindow';
import { useImageGallery, GalleryFilterType } from '../context/ImageGalleryContext';
import { useWindowManager } from '../context/WindowManagerContext';
import { useDraggableWindow } from '../hooks/useDraggableWindow';
import { PhotoCategory, PHOTO_CATEGORY_LABELS } from '../utils/aiImageClassifier';

interface MechanicalImageViewerModalProps {
  onPlaySound?: (freq: number, duration?: number) => void;
}

const FILTER_TABS: Array<{ key: GalleryFilterType; label: string }> = [
  { key: 'all', label: '전체' },
  { key: 'character', label: '캐릭터' },
  { key: 'background', label: '배경' },
  { key: 'screenshot', label: '스크린샷' },
  { key: 'unclassified', label: '미분류' },
];

const CATEGORY_BADGE_STYLES: Record<PhotoCategory, string> = {
  character: 'bg-emerald-950/90 border-[#00ff9d]/60 text-[#00ff9d]',
  background: 'bg-teal-950/90 border-teal-400/60 text-teal-300',
  screenshot: 'bg-cyan-950/90 border-cyan-400/60 text-cyan-300',
  unclassified: 'bg-zinc-900/90 border-zinc-500/50 text-zinc-300',
};

export const MechanicalImageViewerModal: React.FC<MechanicalImageViewerModalProps> = ({
  onPlaySound,
}) => {
  const {
    galleryImages,
    selectedImage,
    setSelectedImage,
    activeFilter,
    setActiveFilter,
    searchQuery,
    setSearchQuery,
    isLoading,
    loadingProgress,
    isAiScanning,
    aiScanProgress,
    notification,
    setNotification,
    removeImage,
    clearAllImages,
    updateImageCategory,
    loadFromFiles,
    loadFromDataTransfer,
    runAiAutoScan,
  } = useImageGallery();

  const {
    windows,
    closeWindow,
    minimizeWindow,
    toggleMaximizeWindow,
    togglePinWindow,
    toggleAspectRatioLock,
    bringToFront,
    isWindowFocused,
  } = useWindowManager();

  const windowState = windows.image_viewer;
  const isFocused = isWindowFocused('image_viewer');

  const [isDropActive, setIsDropActive] = useState<boolean>(false);
  const [showClearConfirm, setShowClearConfirm] = useState<boolean>(false);
  const [thumbSize, setThumbSize] = useState<number>(100); // 썸네일 크기 슬라이더 (80 ~ 200)

  const folderInputRef = useRef<HTMLInputElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const windowContainerRef = useRef<HTMLDivElement | null>(null);

  const playBlip = (freq: number, duration = 0.08) => {
    if (onPlaySound) {
      onPlaySound(freq, duration);
    }
  };

  const { isDragging, titleBarProps, windowStyle: dragWindowStyle } = useDraggableWindow(
    'image_viewer',
    windowContainerRef,
    { onPlaySound: playBlip }
  );

  const { resizeHandleProps, isResizing } = useResizableWindow(
    'image_viewer',
    windowContainerRef
  );

  // 통합 윈도우 스타일 (드래그 + 리사이즈 + 크기 적용)
  const windowStyle = {
    ...dragWindowStyle,
    width: windowState.isMaximized ? undefined : windowState.size.width,
    height: windowState.isMaximized ? undefined : windowState.size.height,
    maxWidth: 'calc(100vw - 12px)',
    maxHeight: 'calc(100dvh - 60px)',
  };

  // 카테고리별 개수 집계
  const categoryCounts = React.useMemo(() => {
    const counts: Record<GalleryFilterType, number> = {
      all: galleryImages.length,
      character: 0,
      background: 0,
      screenshot: 0,
      unclassified: 0,
    };
    for (const img of galleryImages) {
      const cat = img.refCategory || 'unclassified';
      if (counts[cat] !== undefined) {
        counts[cat] += 1;
      } else {
        counts.unclassified += 1;
      }
    }
    return counts;
  }, [galleryImages]);

  // 필터링 및 검색 + 정렬 로직
  const filteredImages = React.useMemo(() => {
    const list = galleryImages.filter((item) => {
      const matchesFilter = activeFilter === 'all' || item.refCategory === activeFilter;

      const query = searchQuery.trim().toLowerCase();
      const matchesSearch =
        query === '' ||
        item.name.toLowerCase().includes(query) ||
        item.originalName.toLowerCase().includes(query) ||
        (item.path && item.path.toLowerCase().includes(query)) ||
        item.categoryLabel.toLowerCase().includes(query) ||
        item.tagText.toLowerCase().includes(query);

      return matchesFilter && matchesSearch;
    });

    if (activeFilter !== 'all') {
      return [...list].sort((a, b) => (b.aiConfidence || 0) - (a.aiConfidence || 0));
    }
    return list;
  }, [galleryImages, activeFilter, searchQuery]);

  // 키보드 내비게이션 (슬라이드)
  React.useEffect(() => {
    if (!selectedImage) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      const idx = filteredImages.findIndex((img) => img.id === selectedImage.id);
      if (e.key === 'ArrowLeft' && idx > 0) {
        setSelectedImage(filteredImages[idx - 1]);
        playBlip(450, 0.05);
      } else if (e.key === 'ArrowRight' && idx < filteredImages.length - 1) {
        setSelectedImage(filteredImages[idx + 1]);
        playBlip(450, 0.05);
      } else if (e.key === 'Escape') {
        setSelectedImage(null);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [selectedImage, filteredImages, setSelectedImage]);

  const handleFolderUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    if (e.target.files && e.target.files.length > 0) {
      playBlip(720, 0.1);
      loadFromFiles(e.target.files);
    }
    e.target.value = '';
  };

  const handleSingleMultiUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    if (e.target.files && e.target.files.length > 0) {
      playBlip(720, 0.1);
      loadFromFiles(e.target.files);
    }
    e.target.value = '';
  };

  const handleDrop = async (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setIsDropActive(false);
    playBlip(800, 0.12);
    await loadFromDataTransfer(e.dataTransfer);
  };

  if (!windowState.isOpen) return null;

  return (
    <div
      ref={windowContainerRef}
      onMouseDown={() => {
        bringToFront('image_viewer');
      }}
      onTouchStart={() => {
        bringToFront('image_viewer');
      }}
      style={windowStyle}
      className={`fixed pointer-events-auto select-none transform ${
        isDragging || isResizing ? '' : 'transition-all duration-200 ease-out'
      } ${
        windowState.isOpen && !windowState.isMinimized
          ? 'opacity-100 scale-100'
          : 'opacity-0 scale-95 pointer-events-none hidden'
      } ${
        windowState.isMaximized
          ? 'inset-2 sm:inset-4 bottom-14'
          : !dragWindowStyle.left && !dragWindowStyle.top
          ? 'top-4 sm:top-6 left-1.5 right-1.5 sm:left-3 sm:right-3 md:left-3 md:right-3 lg:left-4 lg:right-4 w-full max-w-[calc(100vw-12px)] sm:max-w-7xl mx-auto'
          : 'max-w-[calc(100vw-12px)]'
      }`}
    >
      {/* 윈도우 리사이즈 핸들 (Aspect Ratio Lock 지원) */}
      {!windowState.isPinned && (
        <div {...resizeHandleProps} />
      )}
      {/* Hidden inputs for folder and file selection */}
      <input
        type="file"
        ref={folderInputRef}
        onChange={handleFolderUpload}
        multiple
        {...({ webkitdirectory: '', directory: '' } as any)}
        className="hidden"
      />
      <input
        type="file"
        ref={fileInputRef}
        onChange={handleSingleMultiUpload}
        accept="image/*"
        multiple
        className="hidden"
      />

      {/* 메카닉 모달 창 메인 래퍼 */}
      <div
        id="imageViewerModalContainer"
        className={`relative w-full h-full flex flex-col transition-all duration-200 ${
          windowState.isMaximized ? 'h-[calc(100dvh-5.5rem)]' : 'max-h-[calc(100dvh-64px)]'
        }`}
      >
        {/* 외부 네온 테두리 & 메카닉 베벨 레이어 */}
        <div
          className={`mech-frame bg-[#06140e] p-[2px] transition-all duration-200 border relative h-full flex flex-col ${
            isFocused
              ? 'neon-border-glow border-[#00ff9d] shadow-[0_0_35px_rgba(0,255,157,0.35)]'
              : 'border-emerald-600/40 shadow-[0_10px_30px_rgba(0,0,0,0.8)] opacity-95 hover:opacity-100'
          }`}
        >
          {/* 내부 컨텐츠 프레임 */}
          <div className="bg-[#050e0a]/95 backdrop-blur-md relative overflow-hidden p-3 sm:p-5 flex flex-col flex-1 max-h-full">
            {/* 4곳 모서리 메카닉 볼트/리벳 장식 */}
            <div className="absolute top-2 left-2 w-3 h-3 rounded-full border border-emerald-400/80 bg-emerald-950 flex items-center justify-center pointer-events-none z-10">
              <div className="w-1 h-1 bg-emerald-400 rounded-full" />
            </div>
            <div className="absolute top-2 right-2 w-3 h-3 rounded-full border border-emerald-400/80 bg-emerald-950 flex items-center justify-center pointer-events-none z-10">
              <div className="w-1 h-1 bg-emerald-400 rounded-full" />
            </div>
            <div className="absolute bottom-2 left-2 w-3 h-3 rounded-full border border-emerald-400/80 bg-emerald-950 flex items-center justify-center pointer-events-none z-10">
              <div className="w-1 h-1 bg-emerald-400 rounded-full" />
            </div>
            <div className="absolute bottom-2 right-2 w-3 h-3 rounded-full border border-emerald-400/80 bg-emerald-950 flex items-center justify-center pointer-events-none z-10">
              <div className="w-1 h-1 bg-emerald-400 rounded-full" />
            </div>

            {/* [1] 상단 메카닉 타이틀바 (드래그 앤 드롭 지원) */}
            <div
              onPointerDown={titleBarProps.onPointerDown}
              onMouseDown={titleBarProps.onMouseDown}
              onTouchStart={titleBarProps.onTouchStart}
              onDoubleClick={titleBarProps.onDoubleClick}
              style={titleBarProps.style}
              title={titleBarProps.title}
              className={`flex items-center justify-between pb-3 border-b border-emerald-500/30 gap-2 shrink-0 ${titleBarProps.className}`}
            >
              {/* 좌측: 드래그 핸들 그립 + 유닛 인디케이터 + 타이틀 */}
              <div className="flex items-center space-x-2 sm:space-x-3 overflow-hidden">
                <div
                  className="opacity-50 hover:opacity-100 transition-opacity p-0.5 hidden sm:flex items-center"
                  title="드래그하여 이동"
                >
                  <GripHorizontal className="w-4 h-4 text-emerald-400" />
                </div>

                <div
                  className={`mech-header-badge px-3 py-1 flex items-center space-x-1.5 shadow-md shrink-0 transition-colors ${
                    isFocused
                      ? 'bg-gradient-to-r from-emerald-400 to-[#00ff9d] text-black shadow-emerald-900/50'
                      : 'bg-emerald-800/80 text-emerald-200 shadow-black'
                  }`}
                >
                  <span className="text-xs font-extrabold tracking-wider font-mono-tech">
                    OMNIS_CORE // GALLERY
                  </span>
                  <span
                    className={`w-1.5 h-1.5 rounded-full ${
                      isFocused ? 'bg-black animate-pulse' : 'bg-emerald-300'
                    }`}
                  />
                </div>

                <div className="flex items-baseline space-x-2 truncate">
                  <h2
                    className={`text-base sm:text-xl font-bold tracking-wider truncate flex items-center gap-1.5 font-rajdhani transition-colors ${
                      isFocused ? 'text-[#00ff9d] neon-text-glow' : 'text-emerald-300/80'
                    }`}
                  >
                    <Folder className="w-4 h-4 text-emerald-400 flex-shrink-0" />
                    [사진첩 : AI 스마트 그래픽 뷰어]
                  </h2>
                  <span className="text-[10px] font-mono-tech text-emerald-500/70 hidden md:inline">
                    TOTAL: {galleryImages.length} ITEMS
                  </span>
                </div>
              </div>

              {/* 우측: 창 닫기 버튼 */}
              <div className="flex items-center space-x-1.5 shrink-0" data-no-drag="true">
                <button
                  type="button"
                  onPointerDown={(e) => e.stopPropagation()}
                  onMouseDown={(e) => e.stopPropagation()}
                  onClick={(e) => {
                    e.stopPropagation();
                    closeWindow('image_viewer');
                    playBlip(280, 0.1);
                  }}
                  title="닫기 (✕)"
                  aria-label="사진첩 창 닫기"
                  className="w-7 h-6 bg-red-950/60 hover:bg-red-700/80 border border-red-500/50 rounded flex items-center justify-center text-red-300 hover:text-white transition-colors cursor-pointer"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>

            {/* [2] 서브 컨트롤바: 상단 탭 필터 ([전체] | [캐릭터] | [배경] | [스크린샷] | [일러스트] | [미분류]) + [AI 자동 스캔] + 로더 */}
            <div className="mt-3 flex flex-col xl:flex-row items-stretch xl:items-center justify-between gap-2.5 bg-emerald-950/25 p-2.5 rounded border border-emerald-500/20 shrink-0">
              {/* 상단 탭 필터 */}
              <div className="flex items-center gap-1.5 overflow-x-auto pb-1 xl:pb-0 scrollbar-none">
                {FILTER_TABS.map((tab) => {
                  const active = activeFilter === tab.key;
                  const count = categoryCounts[tab.key] ?? 0;
                  return (
                    <button
                      key={tab.key}
                      type="button"
                      onClick={() => {
                        setActiveFilter(tab.key);
                        setSelectedImage(null);
                        playBlip(620, 0.05);
                      }}
                      className={`cyber-btn-angled px-2.5 py-1 text-xs font-bold transition-all cursor-pointer whitespace-nowrap flex items-center gap-1.5 ${
                        active
                          ? 'bg-[#00ff9d] text-black shadow-[0_0_12px_rgba(0,255,157,0.5)]'
                          : 'bg-emerald-950/80 hover:bg-emerald-900 border border-emerald-500/30 text-emerald-300'
                      }`}
                    >
                      <span>{tab.label}</span>
                      <span
                        className={`text-[10px] px-1 rounded font-mono-tech ${
                          active ? 'bg-black/25 text-black font-extrabold' : 'bg-black/40 text-emerald-400'
                        }`}
                      >
                        {count}
                      </span>
                    </button>
                  );
                })}

                {/* 썸네일 크기 조절 슬라이더 (슬라이드 기능) */}
                <div className="flex items-center gap-2 px-3 border-l border-emerald-500/30 ml-1.5 shrink-0">
                  <Grid className="w-3.5 h-3.5 text-emerald-500" />
                  <input
                    type="range"
                    min="80"
                    max="220"
                    value={thumbSize}
                    onChange={(e) => setThumbSize(parseInt(e.target.value))}
                    onMouseDown={(e) => e.stopPropagation()}
                    className="w-20 h-1 bg-emerald-950 rounded-full accent-[#00ff9d] cursor-pointer"
                    title="썸네일 크기 조절 (슬라이더)"
                  />
                  <span className="text-[10px] font-mono-tech text-emerald-400 w-8">{thumbSize}%</span>
                </div>
              </div>

              {/* 우측: 검색창 + [AI 자동 스캔] + 폴더/사진 업로드 버튼 */}
              <div className="flex items-center gap-2 flex-wrap sm:flex-nowrap">
                {/* 검색창 */}
                <div className="flex items-center gap-1.5 bg-[#04110b] border border-emerald-500/40 rounded px-2.5 py-1 text-xs flex-1 sm:w-40 focus-within:border-emerald-400"
                  onMouseDown={(e) => e.stopPropagation()}>
                  <Search className="w-3 h-3 text-emerald-400 shrink-0" />
                  <input
                    type="text"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder="사진/경로 검색..."
                    className="w-full bg-transparent text-[11px] text-emerald-200 placeholder-emerald-600 focus:outline-none font-mono-tech"
                  />
                  {searchQuery && (
                    <button
                      type="button"
                      onClick={() => setSearchQuery('')}
                      className="text-[10px] text-emerald-500 hover:text-emerald-300 cursor-pointer"
                    >
                      ✕
                    </button>
                  )}
                </div>

                {/* [AI 자동 스캔] 수동 트리거 버튼 */}
                <button
                  type="button"
                  disabled={isAiScanning || galleryImages.length === 0}
                  onMouseDown={(e) => e.stopPropagation()}
                  onClick={() => {
                    playBlip(840, 0.12);
                    runAiAutoScan();
                  }}
                  title="브라우저 내장 경량 AI 모델(MobileNet + 비전 엔진)로 전체 사진을 [캐릭터/배경/스크린샷/일러스트/미분류]로 자동 분류합니다"
                  className={`cyber-btn-angled px-3 py-1 text-xs font-extrabold flex items-center space-x-1.5 transition-all shrink-0 cursor-pointer ${
                    isAiScanning
                      ? 'bg-amber-400 text-black animate-pulse cursor-wait shadow-[0_0_15px_rgba(251,191,36,0.6)]'
                      : 'bg-gradient-to-r from-[#00ff9d] via-emerald-400 to-teal-300 hover:from-[#39ff14] hover:to-[#00ff9d] text-black shadow-[0_0_14px_rgba(0,255,157,0.45)]'
                  } disabled:opacity-50`}
                >
                  <Sparkles className={`w-3.5 h-3.5 ${isAiScanning ? 'animate-spin' : ''}`} />
                  <span>{isAiScanning ? 'AI 스캔 중...' : 'AI 자동 스캔'}</span>
                </button>

                {/* 폴더 단위 불러오기 (webkitdirectory) */}
                <button
                  type="button"
                  onMouseDown={(e) => e.stopPropagation()}
                  onClick={() => folderInputRef.current?.click()}
                  title="폴더 선택 (하위 이미지 일괄 인식)"
                  className="cyber-btn-angled bg-emerald-950/90 hover:bg-emerald-800 border border-[#00ff9d]/50 text-[#00ff9d] font-bold px-2.5 py-1 text-xs flex items-center space-x-1 transition-all shrink-0 cursor-pointer"
                >
                  <FolderPlus className="w-3.5 h-3.5" />
                  <span>+ 폴더</span>
                </button>

                {/* 개별/다중 사진 선택 */}
                <button
                  type="button"
                  onMouseDown={(e) => e.stopPropagation()}
                  onClick={() => fileInputRef.current?.click()}
                  title="사진 파일 직접 선택 (다중 선택 가능)"
                  className="cyber-btn-angled bg-emerald-950/80 hover:bg-emerald-900 border border-emerald-500/40 text-emerald-300 px-2.5 py-1 text-xs font-bold flex items-center space-x-1 transition-all shrink-0 cursor-pointer"
                >
                  <ImageIcon className="w-3.5 h-3.5" />
                  <span>+ 사진</span>
                </button>

                {galleryImages.length > 0 &&
                  (showClearConfirm ? (
                    <div className="flex items-center gap-1 bg-[#241217] border border-red-500/80 px-2 py-0.5 rounded text-[10px] font-mono-tech shrink-0">
                      <span className="text-red-300">전체 삭제?</span>
                      <button
                        type="button"
                        onMouseDown={(e) => e.stopPropagation()}
                        onClick={() => {
                          clearAllImages();
                          setShowClearConfirm(false);
                          playBlip(300, 0.12);
                        }}
                        className="px-1.5 py-0.5 bg-red-600 hover:bg-red-500 text-white rounded font-bold cursor-pointer"
                      >
                        확인
                      </button>
                      <button
                        type="button"
                        onMouseDown={(e) => e.stopPropagation()}
                        onClick={() => setShowClearConfirm(false)}
                        className="px-1.5 py-0.5 bg-zinc-800 hover:bg-zinc-700 text-zinc-300 rounded cursor-pointer"
                      >
                        취소
                      </button>
                    </div>
                  ) : (
                    <button
                      type="button"
                      onMouseDown={(e) => e.stopPropagation()}
                      onClick={() => setShowClearConfirm(true)}
                      title="사진첩 전체 비우기"
                      className="p-1 rounded bg-[#241217] hover:bg-red-800 border border-red-500/40 text-red-400 hover:text-white transition-colors cursor-pointer shrink-0"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  ))}
              </div>
            </div>

            {/* 사이버틱 AI 자동 분류 진행률(%) 프로그레스 바 */}
            {isAiScanning && aiScanProgress && (
              <div className="mt-2.5 p-3 bg-[#061c14] border-2 border-[#00ff9d] rounded-md shrink-0 shadow-[0_0_20px_rgba(0,255,157,0.25)] relative overflow-hidden">
                <div className="flex items-center justify-between text-xs font-mono-tech text-[#00ff9d] mb-1.5">
                  <div className="flex items-center gap-2 truncate pr-2">
                    <Cpu className="w-4 h-4 text-[#00ff9d] animate-spin shrink-0" />
                    <span className="font-bold tracking-wider">{aiScanProgress.stageText}</span>
                    <span className="text-emerald-300/80 truncate hidden sm:inline">
                      // {aiScanProgress.fileName}
                    </span>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <span className="text-emerald-400 text-[11px]">
                      [{aiScanProgress.current}/{aiScanProgress.total}]
                    </span>
                    <span className="text-sm font-extrabold text-[#00ff9d] bg-black/60 px-2 py-0.5 rounded border border-[#00ff9d]/50">
                      {aiScanProgress.percent}%
                    </span>
                  </div>
                </div>
                <div className="w-full h-2.5 bg-[#030b08] rounded-full overflow-hidden border border-[#00ff9d]/50 p-[1px]">
                  <div
                    className="h-full bg-gradient-to-r from-emerald-500 via-[#00ff9d] to-[#39ff14] rounded-full shadow-[0_0_12px_rgba(0,255,157,0.9)] transition-all duration-150"
                    style={{ width: `${aiScanProgress.percent}%` }}
                  />
                </div>
              </div>
            )}

            {/* 알림 메시지 배너 */}
            {notification && (
              <div className="mt-2 p-2 bg-[#082218] border border-emerald-400/60 rounded flex items-center justify-between text-xs font-mono-tech text-emerald-300 shrink-0 shadow-[0_0_12px_rgba(0,255,157,0.15)]">
                <span className="truncate">{notification}</span>
                <button
                  type="button"
                  onClick={() => setNotification(null)}
                  className="text-emerald-500 hover:text-white text-xs ml-2 cursor-pointer"
                >
                  ✕
                </button>
              </div>
            )}

            {/* 파일 로딩 프로그레스 바 */}
            {isLoading && loadingProgress && (
              <div className="mt-2 p-2.5 bg-[#091f17] border border-emerald-400 rounded shrink-0">
                <div className="flex items-center justify-between text-xs font-mono-tech text-emerald-300 mb-1">
                  <span className="truncate">
                    파일 로드 중: {loadingProgress.fileName} ({loadingProgress.current}/
                    {loadingProgress.total})
                  </span>
                  <span className="font-bold">
                    {Math.round((loadingProgress.current / loadingProgress.total) * 100)}%
                  </span>
                </div>
                <div className="w-full h-1.5 bg-[#05110d] rounded-full overflow-hidden border border-emerald-500/40">
                  <div
                    className="h-full bg-gradient-to-r from-emerald-400 to-teal-300 transition-all duration-150"
                    style={{
                      width: `${(loadingProgress.current / loadingProgress.total) * 100}%`,
                    }}
                  />
                </div>
              </div>
            )}

            {/* [3] 공용 드래그 앤 드롭 업로드존 */}
            <div
              onDragOver={(e) => {
                e.preventDefault();
                setIsDropActive(true);
              }}
              onDragLeave={() => setIsDropActive(false)}
              onDrop={handleDrop}
              onClick={() => folderInputRef.current?.click()}
              className={`mt-2.5 border border-dashed rounded p-2.5 text-center transition-all cursor-pointer shrink-0 ${
                isDropActive
                  ? 'border-[#00ff9d] bg-emerald-900/40 shadow-[0_0_20px_rgba(0,255,157,0.3)] scale-[1.01]'
                  : 'border-emerald-500/40 bg-emerald-950/10 hover:bg-emerald-900/20'
              }`}
            >
              <p className="text-xs text-emerald-300 font-mono-tech tracking-wide flex items-center justify-center gap-2">
                <Upload className="w-4 h-4 text-emerald-400 animate-bounce" />
                <span>
                  📁 <strong>폴더</strong>나 <strong>이미지 파일</strong>을 드롭하여 등록한 뒤 상단{' '}
                  <strong className="text-[#00ff9d]">[AI 자동 스캔]</strong> 버튼을 클릭하면 브라우저 내장 AI가 카테고리를 자동 분류합니다.
                </span>
              </p>
            </div>

            {/* [4] 메인 이미지 그리드 / 디테일 뷰 영역 */}
            <div className="mt-3 overflow-y-auto flex-1 pr-1 min-h-[300px]">
              {selectedImage ? (
                /* 단일 이미지 상세 인스펙션 뷰 */
                <div className="space-y-4 bg-[#071911] p-4 rounded border border-emerald-500/40">
                  <div className="flex items-center justify-between border-b border-emerald-500/30 pb-3">
                    <button
                      type="button"
                      onClick={() => setSelectedImage(null)}
                      className="text-xs font-mono-tech text-emerald-400 hover:text-emerald-200 flex items-center gap-1.5 cursor-pointer cyber-btn-angled px-3 py-1 bg-emerald-950/60 border border-emerald-500/40"
                    >
                      ← 갤러리 그리드로 돌아가기
                    </button>

                    {/* 슬라이드 내비게이션 (이전/다음 이미지) */}
                    <div className="flex items-center gap-2 bg-[#05110d] px-2 py-1 rounded border border-emerald-500/30">
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          const idx = filteredImages.findIndex((img) => img.id === selectedImage.id);
                          if (idx > 0) {
                            setSelectedImage(filteredImages[idx - 1]);
                            playBlip(450, 0.05);
                          }
                        }}
                        disabled={filteredImages.findIndex((img) => img.id === selectedImage.id) <= 0}
                        className="p-1 text-emerald-400 hover:text-[#00ff9d] disabled:opacity-30 disabled:cursor-not-allowed transition-colors"
                        title="이전 이미지 (ArrowLeft)"
                      >
                        <ChevronLeft className="w-5 h-5" />
                      </button>
                      <span className="text-[10px] font-mono-tech text-emerald-500 min-w-[60px] text-center">
                        {filteredImages.findIndex((img) => img.id === selectedImage.id) + 1} / {filteredImages.length}
                      </span>
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          const idx = filteredImages.findIndex((img) => img.id === selectedImage.id);
                          if (idx < filteredImages.length - 1) {
                            setSelectedImage(filteredImages[idx + 1]);
                            playBlip(450, 0.05);
                          }
                        }}
                        disabled={filteredImages.findIndex((img) => img.id === selectedImage.id) >= filteredImages.length - 1}
                        className="p-1 text-emerald-400 hover:text-[#00ff9d] disabled:opacity-30 disabled:cursor-not-allowed transition-colors"
                        title="다음 이미지 (ArrowRight)"
                      >
                        <ChevronRight className="w-5 h-5" />
                      </button>
                    </div>

                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => {
                          const a = document.createElement('a');
                          a.href = selectedImage.url;
                          a.download = selectedImage.originalName || `${selectedImage.name}.png`;
                          a.click();
                        }}
                        className="text-xs font-mono-tech text-emerald-300 hover:text-white px-3 py-1 bg-emerald-900/50 border border-emerald-500/40 rounded flex items-center gap-1 cursor-pointer"
                      >
                        <ExternalLink className="w-3.5 h-3.5" />
                        <span>원본 다운로드</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          removeImage(selectedImage.id);
                          setSelectedImage(null);
                          playBlip(300, 0.1);
                        }}
                        className="text-xs font-mono-tech text-red-300 hover:text-white px-3 py-1 bg-red-950/70 hover:bg-red-800 border border-red-500/50 rounded flex items-center gap-1 cursor-pointer transition-colors"
                        title="사진 삭제"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                        <span>삭제</span>
                      </button>
                    </div>
                  </div>

                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    {/* 좌측: 고화질 이미지 미리보기 */}
                    <div className="relative rounded bg-black/80 border border-emerald-500/30 flex items-center justify-center p-2 min-h-[300px] max-h-[480px] overflow-hidden">
                      <img
                        src={selectedImage.url}
                        alt={selectedImage.name}
                        className="max-w-full max-h-[460px] object-contain rounded drop-shadow-[0_0_15px_rgba(0,255,157,0.2)]"
                      />
                    </div>

                    {/* 우측: 파일 메타데이터 상세 표 & 카테고리 수동 변경 */}
                    <div className="space-y-3 font-mono-tech text-xs">
                      <div>
                        <span className="text-[10px] text-emerald-500 uppercase tracking-widest block">
                          FILE TITLE
                        </span>
                        <h3 className="text-lg font-bold text-emerald-300 font-rajdhani">
                          {selectedImage.name}
                        </h3>
                      </div>

                      <div className="bg-[#05110d] p-3 rounded border border-emerald-500/20 space-y-2.5">
                        <div className="flex items-center justify-between text-emerald-400/80">
                          <span className="flex items-center gap-1.5">
                            <Tag className="w-3.5 h-3.5 text-emerald-400" /> AI 분류 태그:
                          </span>
                          <span
                            className={`font-bold px-2 py-0.5 rounded border text-xs ${
                              CATEGORY_BADGE_STYLES[selectedImage.refCategory || 'unclassified']
                            }`}
                          >
                            {selectedImage.tagText || selectedImage.categoryLabel}
                          </span>
                        </div>

                        {/* 태그 수동 변경 옵션 (원본 파일 무손실, 태그 속성만 변경) */}
                        <div className="pt-1 border-t border-emerald-500/15">
                          <span className="text-[10px] text-emerald-500 block mb-1.5">
                            카테고리 태그 직접 지정:
                          </span>
                          <div className="flex flex-wrap gap-1">
                            {(
                              [
                                'character',
                                'background',
                                'screenshot',
                                'illust',
                                'unclassified',
                              ] as PhotoCategory[]
                            ).map((cat) => (
                              <button
                                key={cat}
                                type="button"
                                onClick={() => {
                                  updateImageCategory(selectedImage.id, cat);
                                  playBlip(680, 0.06);
                                }}
                                className={`px-2 py-0.5 rounded text-[10px] border cursor-pointer transition-all ${
                                  selectedImage.refCategory === cat
                                    ? 'bg-[#00ff9d] text-black border-[#00ff9d] font-bold'
                                    : 'bg-emerald-950/60 text-emerald-300 border-emerald-500/30 hover:border-emerald-400'
                                }`}
                              >
                                {PHOTO_CATEGORY_LABELS[cat]}
                              </button>
                            ))}
                          </div>
                        </div>

                        <div className="flex items-center justify-between text-emerald-400/80 pt-1 border-t border-emerald-500/15">
                          <span className="flex items-center gap-1.5">
                            <HardDrive className="w-3.5 h-3.5 text-emerald-400" /> 파일 크기:
                          </span>
                          <span className="text-emerald-200">{selectedImage.formattedSize}</span>
                        </div>
                        <div className="flex items-center justify-between text-emerald-400/80">
                          <span className="flex items-center gap-1.5">
                            <Calendar className="w-3.5 h-3.5 text-emerald-400" /> 등록 일시:
                          </span>
                          <span className="text-emerald-200">{selectedImage.createdAt}</span>
                        </div>
                        {selectedImage.path && (
                          <div className="text-emerald-400/80 pt-1 border-t border-emerald-500/10">
                            <span className="text-[10px] text-emerald-500 block mb-0.5">
                              상대 경로 / 출처:
                            </span>
                            <span className="text-[11px] text-emerald-300 break-all">
                              {selectedImage.path}
                            </span>
                          </div>
                        )}
                      </div>

                      {/* 추출된 컬러 팔레트 */}
                      <div className="space-y-1">
                        <span className="text-[10px] text-emerald-500 uppercase tracking-widest block">
                          EXTRACTED COLOR PALETTE
                        </span>
                        <div className="flex items-center gap-2">
                          {selectedImage.palette.map((color, idx) => (
                            <div key={idx} className="flex flex-col items-center gap-1">
                              <div
                                className="w-8 h-8 rounded border border-black shadow-inner"
                                style={{ backgroundColor: color }}
                              />
                              <span className="text-[9px] text-emerald-400/80">{color}</span>
                            </div>
                          ))}
                        </div>
                      </div>
                    </div>
                  </div>
                </div>
              ) : filteredImages.length === 0 ? (
                /* 이미지가 없을 때의 안내 화면 */
                <div className="py-14 flex flex-col items-center justify-center text-center p-6 border border-emerald-500/20 rounded bg-[#06140e]">
                  <div className="w-16 h-16 rounded-full border border-emerald-400/40 bg-emerald-950/60 flex items-center justify-center mb-3">
                    <ImageIcon className="w-8 h-8 text-emerald-400/70" />
                  </div>
                  <h4 className="text-base font-bold text-emerald-300 font-rajdhani mb-1">
                    {activeFilter === 'all'
                      ? '사진첩에 등록된 이미지가 없습니다'
                      : `[${PHOTO_CATEGORY_LABELS[activeFilter as PhotoCategory]}] 카테고리에 해당하는 이미지가 없습니다`}
                  </h4>
                  <p className="text-xs text-emerald-500/80 font-mono-tech max-w-md mb-4">
                    {activeFilter === 'all'
                      ? "상단의 '+ 폴더' 또는 '+ 사진' 버튼으로 이미지를 추가한 후 [AI 자동 스캔]을 눌러보세요."
                      : "상단의 [AI 자동 스캔] 버튼을 클릭하여 미분류 이미지들을 자동 분류하거나 '전체' 탭을 확인해 보세요."}
                  </p>
                  <div className="flex items-center gap-2">
                    {galleryImages.length > 0 && activeFilter !== 'all' && (
                      <button
                        type="button"
                        onClick={() => {
                          playBlip(840, 0.12);
                          runAiAutoScan();
                        }}
                        className="cyber-btn-angled bg-[#00ff9d] text-black font-bold px-4 py-2 text-xs flex items-center gap-1.5 cursor-pointer shadow-lg"
                      >
                        <Sparkles className="w-4 h-4" />
                        <span>AI 자동 스캔 실행</span>
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => folderInputRef.current?.click()}
                      className="cyber-btn-angled bg-emerald-900/80 border border-emerald-400/50 text-emerald-200 font-bold px-4 py-2 text-xs flex items-center gap-1.5 cursor-pointer"
                    >
                      <FolderPlus className="w-4 h-4" />
                      <span>폴더 선택하여 불러오기</span>
                    </button>
                  </div>
                </div>
              ) : (
                /* 사진첩 메인 그리드 */
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                  {filteredImages.map((item) => {
                    const cat = item.refCategory || 'unclassified';
                    return (
                      <div
                        key={item.id}
                        onClick={() => {
                          setSelectedImage(item);
                          playBlip(620, 0.05);
                        }}
                        className="group relative bg-[#071911] border border-emerald-500/30 hover:border-[#00ff9d] p-2.5 rounded transition-all duration-200 hover:-translate-y-1 hover:shadow-lg hover:shadow-emerald-950 cursor-pointer flex flex-col justify-between"
                      >
                        <div>
                          {/* 상단 코드 ID 및 AI 카테고리 태그 */}
                          <div className="flex items-center justify-between text-[10px] font-mono-tech mb-1.5 gap-1">
                            <span className="text-emerald-400 font-bold tracking-wider truncate max-w-[55%]">
                              {item.name}
                            </span>
                            <span
                              className={`border px-1.5 py-0.5 rounded text-[10px] font-bold shrink-0 ${CATEGORY_BADGE_STYLES[cat]}`}
                            >
                              {item.tagText || item.categoryLabel}
                            </span>
                          </div>

                          {/* 썸네일 이미지 영역 */}
                          <div 
                            className="relative w-full bg-black/60 rounded overflow-hidden mb-2 border border-emerald-500/20 group-hover:border-emerald-400/50"
                            style={{ height: `${thumbSize * 1.4}px` }}
                          >
                            <img
                              src={item.url}
                              alt={item.name}
                              className="w-full h-full object-cover transition-transform duration-300 group-hover:scale-105"
                            />
                            <div className="absolute inset-0 bg-gradient-to-t from-black/80 via-transparent to-transparent opacity-60 pointer-events-none" />

                            {/* 썸네일 좌측 상단 빠른 [X] 삭제 버튼 */}
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                removeImage(item.id);
                                playBlip(300, 0.08);
                              }}
                              title="사진 즉시 삭제 [X]"
                              className="absolute top-1.5 left-1.5 z-20 w-5 h-5 rounded-full bg-red-950/90 hover:bg-red-600 border border-red-500/80 text-red-200 hover:text-white flex items-center justify-center text-[10px] font-bold shadow-md cursor-pointer transition-all hover:scale-110 active:scale-95"
                            >
                              ✕
                            </button>

                            {/* 썸네일 우측 상단 용량 뱃지 */}
                            <div className="absolute top-1.5 right-1.5 bg-black/70 border border-emerald-500/40 px-1.5 py-0.5 rounded text-[9px] text-emerald-300 font-mono-tech">
                              {item.formattedSize}
                            </div>
                          </div>

                          {/* 파일명 & 등록 일시 */}
                          <div className="space-y-0.5">
                            <h4 className="text-xs font-bold text-emerald-200 truncate group-hover:text-emerald-300 font-rajdhani">
                              {item.originalName}
                            </h4>
                            <p className="text-[10px] text-emerald-500/80 font-mono-tech truncate">
                              {item.path ? `📁 ${item.path}` : `🕒 ${item.createdAt}`}
                            </p>
                          </div>
                        </div>

                        {/* 하단: 자동 추출 컬러 도트 + 상세보기/삭제 버튼 */}
                        <div className="mt-2.5 pt-2 border-t border-emerald-500/20 flex items-center justify-between">
                          <div className="flex items-center space-x-1">
                            {item.palette.map((c, i) => (
                              <span
                                key={i}
                                className="w-2.5 h-2.5 rounded-full inline-block border border-black/40"
                                style={{ backgroundColor: c }}
                                title={c}
                              />
                            ))}
                          </div>
                          <div className="flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                setSelectedImage(item);
                                playBlip(620, 0.05);
                              }}
                              className="text-emerald-400 hover:text-white text-[10px] font-mono-tech px-2 py-0.5 rounded bg-emerald-950/80 border border-emerald-500/40 hover:bg-emerald-800 transition-colors cursor-pointer"
                            >
                              보기
                            </button>
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                removeImage(item.id);
                                playBlip(300, 0.08);
                              }}
                              className="text-red-300 hover:text-white text-[10px] font-mono-tech px-2 py-0.5 rounded bg-red-950/80 hover:bg-red-700 border border-red-500/60 transition-colors cursor-pointer flex items-center gap-0.5"
                              title="사진 삭제"
                            >
                              <X className="w-2.5 h-2.5" />
                              <span>[X] 삭제</span>
                            </button>
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>

            {/* [5] 최하단 상태바 */}
            <div className="mt-3 pt-2 border-t border-emerald-500/20 flex items-center justify-between text-[11px] font-mono-tech text-emerald-400/70 shrink-0">
              <div className="flex items-center gap-3">
                <span>ENGINE: BROWSER_LIGHTWEIGHT_AI (NO API KEY)</span>
                <span className="hidden sm:inline">|</span>
                <span className="hidden sm:inline">
                  FILTER: {FILTER_TABS.find((t) => t.key === activeFilter)?.label || '전체'}
                </span>
              </div>
              <div className="text-emerald-400 font-bold">
                SHOWING {filteredImages.length} OF {galleryImages.length}
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
