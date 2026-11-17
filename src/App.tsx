import {BUILD_LABEL} from './buildInfo';
import {StartupScreen} from './components/StartupScreen';
import {clearRetiredBrowserStorage, withoutRetiredFeatures, isRetiredFolder} from './utils/retiredFeatures';
import {sanitizeSlides, sanitizeTracks, sanitizeDashboard, storeAudioFile} from './utils/mediaState';
import {useStoredMediaUrl} from './hooks/useStoredMediaUrl';
import {GeminiApiSettings} from './components/GeminiApiSettings';
import {BACKUP_FILE_NAME, loadBackupDirectory, pickBackupDirectory, ensureDirectoryPermission} from './utils/backupDirectory';
import {createBackupBlob, downloadBlob, exportImageAssets, restoreImageAssets, isAppStorageKey} from './utils/backup';
import { CyberRabbitSettingsModal } from './components/SettingsWindowV4';
import {getStoredCharacters, saveStoredCharacters, hydrateCharacterStorage, persistCharacterRecords} from './utils/characterArchiveStorage';
import {DesktopIcon, DropDirectorySettings} from './components/DesktopTools';
import { StorageCleanerControl } from './components/StorageCleanerControl';
import { MemoryCleanupToast } from './components/MemoryCleanupToast';
import { CyberFrameMark } from './components/CyberWindowFrame';
import { OSIcon, getFolderIconKind, type OSIconKind } from './components/OSIconV4';
import { CyberDesktopBar, StartMenuEntry } from './components/CyberDesktopBar';
import { RabbitCheckbox } from './components/RabbitCheckbox';
import { NeonParticleEngine } from './components/NeonParticleEngine';
import {
  initGlobalClickSoundListener,
  playGlobalClickSound,
  setGlobalSoundMuted,
} from './utils/cyberSoundManager';
/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useEffect, useRef } from 'react';
import {
  Search,
  SkipBack,
  SkipForward,
  Minus,
  Square,
  Copy,
  Minimize2,
  X,
  Plus,
  FolderOpen,
  EyeOff,
  Volume2,
  VolumeX,
  Settings,
  BookOpen,
  FileText,
  Pencil,
  Trash2,
  Music,
  Download,
  Upload,
  Camera,
  FolderPlus,
  Pin,
  Image as ImageIcon,
  GripHorizontal,
  Play,
  Pause,
  Link2,
  Layers,
  Bookmark,
  Maximize,
  LayoutGrid,
  Folder,
} from 'lucide-react';
import {
  CarrotSliderThumb,
  NeonCarrotControlIcon,
  NeonSproutControlIcon,
} from './components/CyberFrameArt';
import {
  NeonBunnyHudCenter,
  NeonMiniBunnyCorner,
  NeonEcgWaveform,
  NeonSakuraFlower,
} from './components/CyberDashboardHud';
import { FolderLinkCollectionView } from './components/FolderLinkCollectionView';
import { FolderEmptySlateView } from './components/FolderEmptySlateView';
import { FolderPhotoAlbumView } from './components/FolderPhotoAlbumView';
import { FolderMediaDashboardView } from './components/FolderMediaDashboardView';
import { FolderWindowModal } from './components/FolderWindowModal';
import { CyberTargetingCursor } from './components/CyberTargetingCursor';
import {
  DEFAULT_SIRIANA_PROFILE,
  DEFAULT_SIRIANA_QUOTES,
  DEFAULT_SIRIANA_SUBTABS,
  sanitizeSirianaProfile,
  sanitizeSirianaQuotes,
  sanitizeSirianaSubTabs,
} from './data/characterDefaults';
import {
  DEFAULT_UNCLASSIFIED_ITEMS,
  sanitizeUnclassifiedItems,
} from './components/FolderUnclassifiedScrapView';
import {
  MUSIC_TRACKS,
  INITIAL_LORE_ENTRIES,
  LoreEntry,
} from './data/loreData';
import { saveAppState, loadAppState, ZoneImages, FolderType, BookmarkLink, MediaDashboardState } from './utils/idbStorage';
import {
  writeToFileHandleSilently,
  generateDatedBackupFileName,
} from './utils/fileSync';
import { useImageGallery } from './context/ImageGalleryContext';
import { useWindowManager } from './context/WindowManagerContext';
import { useDraggableWindow } from './hooks/useDraggableWindow';
import { useResizableWindow } from './hooks/useResizableWindow';
import { MechanicalImageViewerModal } from './components/MechanicalImageViewerModal';
import { ConvenienceWindow } from './components/ConvenienceWindowV4';
import { CreativeAiWindow } from './components/CreativeAiWindow';
import { StoredImage } from './components/StoredImage';
import { persistImageToIdb } from './utils/imageStorage';

export default function App() {
  const [showStartupVideo, setShowStartupVideo] = useState(true);
  const backupBusyRef = useRef(false);
  const restoringRef = useRef(false);
  const appSaveCacheRef = useRef<Record<string, unknown>>({});
  const localWriteCacheRef = useRef<Record<string, unknown>>({});
  const legacyLoreDepsRef = useRef<unknown[]>([]);
  const [backupBusy, setBackupBusy] = useState(false);
  const [backupDirectoryHandle, setBackupDirectoryHandle] = useState<FileSystemDirectoryHandle | null>(null);

  useEffect(() => {
    loadBackupDirectory().then((handle) => {
      if (handle) {
        setBackupDirectoryHandle(handle);
      }
    }).catch(error => console.warn('Backup directory unavailable:', error));
  }, []);

  useEffect(() => {
    const handleVisibility = () => {
      if (document.hidden) {
        document.documentElement.classList.add('page-hidden');
      } else {
        document.documentElement.classList.remove('page-hidden');
      }
    };
    document.addEventListener('visibilitychange', handleVisibility);
    return () => document.removeEventListener('visibilitychange', handleVisibility);
  }, []);

  // 사이버토끼OS 전역 UI 클릭 효과음 (cyber_ui_click_v2.wav) 리스너 초기화
  useEffect(() => {
    const cleanup = initGlobalClickSoundListener();
    return cleanup;
  }, []);
  const {
    windows,
    openWindows,
    windowOrder,
    openWindow,
    closeWindow,
    minimizeWindow,
    toggleMaximizeWindow,
    togglePinWindow,
    toggleAspectRatioLock,
    bringToFront,
    restoreWindowsState,
    getZIndex,
    isWindowFocused,
  } = useWindowManager();

  const [isStartMenuOpen, setIsStartMenuOpen] = useState<boolean>(false);
  const startMenuRef = useRef<HTMLDivElement | null>(null);

  // --- MUSIC PLAYER STATE & REFS ---
  const [tracks, setTracks] = useState<
    Array<{ id: string; title: string; artist: string; duration: number; url?: string }>
  >(() => {
    try {
      const saved = localStorage.getItem('omnis_custom_tracks');
      if (saved) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed)) return sanitizeTracks(parsed);
      }
    } catch {}
    return [
      { id: 'trk-01', title: 'Midnight Breeze', artist: 'Sora Aoi • Luminous', duration: 236 },
      { id: 'trk-02', title: 'Moonlit Drive', artist: 'Kuro • Night City', duration: 261 },
      { id: 'trk-03', title: 'Crystal Tears', artist: 'Luna • Echoes', duration: 227 },
      { id: 'trk-04', title: 'Neon Forest', artist: 'Miku • Cyberia', duration: 312 },
    ];
  });
  const [currentTrackIndex, setCurrentTrackIndex] = useState<number>(0);
  const [isPlaying, setIsPlaying] = useState<boolean>(false);
  const [volume, setVolume] = useState<number>(0.8);
  const [isMuted, setIsMuted] = useState<boolean>(false);
  const [currentTime, setCurrentTime] = useState<number>(0);
  const [duration, setDuration] = useState<number>(0);

  // OS 음소거 상태와 전역 UI 클릭 효과음 연동
  useEffect(() => {
    setGlobalSoundMuted(isMuted);
  }, [isMuted]);

  const audioRef = useRef<HTMLAudioElement | null>(null);
  const musicInputRef = useRef<HTMLInputElement | null>(null);
  const synthTimerRef = useRef<any>(null);

  const DEFAULT_MAIN_CANVAS_IMAGE = '/assets/aistudio/1793230512950_1__1__1d7eec28.png';

  const DEFAULT_FOLDERS: Array<{
    id: string;
    name: string;
    category: string;
    type: FolderType;
  }> = [
    { id: 'folder-1', name: '세계관 설정집', category: '기술', type: 'unclassified' },
    { id: 'folder-2', name: '자료수집', category: '세력', type: 'link' },
    { id: 'folder-3', name: '인물 사전', category: '인물', type: 'media_dashboard' },
    { id: 'folder-4', name: '아카이브', category: '세계관', type: 'archive' },
    { id: 'folder-5', name: '사진첩', category: '인물', type: 'gallery' },
    { id: 'folder-6', name: '자캐 설정집', category: '인물', type: 'unclassified' },
  ];

  const sanitizeFolders = (
    raw: any
  ): Array<{ id: string; name: string; category: string; type: FolderType }> => {
    if (!Array.isArray(raw) || raw.length === 0) return DEFAULT_FOLDERS;
    const seenIds = new Set<string>();
    const seenNames = new Set<string>();
    const result: Array<{ id: string; name: string; category: string; type: FolderType }> = [];
    for (const item of raw) {
      if (!item || typeof item !== 'object') continue;
      const id = String(item.id || '').trim();
      const name = String(item.name || '').trim();
      if (isRetiredFolder(item)) continue;
      if (!id || !name) continue;
      if (seenIds.has(id)) continue;
      seenIds.add(id);
      seenNames.add(name);
      let type: FolderType = 'media_dashboard';
      if (
        item.type === 'gallery' ||
        item.type === 'link' ||
        item.type === 'media_dashboard' ||
        item.type === 'unclassified' ||
        item.type === 'archive'
      ) {
        type = item.type;
      } else if (name === '사진첩' || id === 'folder-5') {
        type = 'gallery';
      } else if (id === 'folder-2' || ['메인 스토리', '자료수집', '자료화실', '자료실', '링크 수집'].includes(name)) {
        type = 'link';
      } else if (name.includes('설정') || id === 'folder-1' || id === 'folder-6') {
        type = 'archive';
      } else {
        type = 'media_dashboard';
      }
      result.push({ id, name, category: String(item.category || '기타'), type });
    }
    if (result.length > 0) {
      const targetIdx = result.findIndex((f) => f.id === 'folder-6' || f.name === '전체 아카이브');
      if (targetIdx !== -1 && result[targetIdx].name === '전체 아카이브') {
        result[targetIdx] = {
          ...result[targetIdx],
          name: '자캐 설정집',
          type: 'archive',
        };
      }
    }
    return result.length > 0 ? result : DEFAULT_FOLDERS;
  };

  const DEFAULT_BOOKMARKS: BookmarkLink[] = [
    {
      id: 'bm-1',
      folderId: 'folder-2',
      title: 'OMNIS 사이버펑크 세계관 공식 아카이브',
      url: 'https://omnis-lore.wiki/database',
      description: '세라핀과 메카닉 토끼 코어 시스템 관련 핵심 스토리 설정 문서',
      tags: ['스토리', '공식설정'],
      createdAt: '2026.10.29 09:00',
    },
    {
      id: 'bm-2',
      folderId: 'folder-2',
      title: '메카닉 콘셉트 아트 & 디자인 리서치 레퍼런스',
      url: 'https://artstation.com/search?q=cyberpunk+mech+rabbit',
      description: '토끼 귀 형태의 안테나 및 발광 네온 배색 디자인 자료',
      tags: ['디자인', '레퍼런스'],
      createdAt: '2026.10.29 09:15',
    },
    {
      id: 'bm-3',
      folderId: 'folder-6',
      title: '사이버토끼OS 개발 저장소 및 패치노트',
      url: 'https://github.com/omnis-core/loreos',
      description: '멀티 윈도우 OS 시스템 소스 코드 및 릴리즈 내역',
      tags: ['개발', '저장소'],
      createdAt: '2026.10.29 09:20',
    },
  ];

  const sanitizeBookmarks = (raw: any): BookmarkLink[] => {
    if (!Array.isArray(raw) || raw.length === 0) return DEFAULT_BOOKMARKS;
    const valid = raw
      .filter((item) => item && typeof item === 'object' && (item.title || item.url))
      .map((item, idx) => ({
        id: typeof item.id === 'string' && item.id.trim() ? item.id : `bm-${idx + 1}`,
        folderId: typeof item.folderId === 'string' && item.folderId.trim() ? item.folderId : 'folder-2',
        title: typeof item.title === 'string' && item.title.trim() ? item.title : '제목 없는 북마크',
        url: typeof item.url === 'string' && item.url.trim() ? item.url : 'https://',
        description: typeof item.description === 'string' ? item.description : '',
        tags: Array.isArray(item.tags) ? item.tags.map(String) : ['링크'],
        createdAt: typeof item.createdAt === 'string' ? item.createdAt : '2026.10.29',
      }));
    return valid.length > 0 ? valid : DEFAULT_BOOKMARKS;
  };

  const sanitizeLoreEntries = (raw: any): LoreEntry[] => {
    if (!Array.isArray(raw) || raw.length === 0) return INITIAL_LORE_ENTRIES;
    const valid = raw
      .filter((item) => item && typeof item === 'object' && item.title)
      .map((item, idx) => ({
        id: typeof item.id === 'string' && item.id.trim() ? item.id : `lore-${idx + 1}`,
        folderId: typeof item.folderId === 'string' ? item.folderId : 'folder-1',
        code: typeof item.code === 'string' ? item.code : `ARC-00${idx + 1}`,
        title: String(item.title),
        category:
          item.category === '기술' ||
          item.category === '세력' ||
          item.category === '인물' ||
          item.category === '세계관'
            ? item.category
            : '세계관',
        subCategory: typeof item.subCategory === 'string' ? item.subCategory : undefined,
        tagText: typeof item.tagText === 'string' ? item.tagText : '세계관',
        refCategory:
          item.refCategory === 'face' ||
          item.refCategory === 'outfit' ||
          item.refCategory === 'body' ||
          item.refCategory === 'illust'
            ? item.refCategory
            : 'illust',
        appModule: typeof item.appModule === 'string' ? item.appModule : 'LORE_ARCHIVE // 설정 모듈',
        summary: typeof item.summary === 'string' ? item.summary : '',
        details: typeof item.details === 'string' ? item.details : String(item.summary || ''),
        securityLevel:
          item.securityLevel === 'LEVEL 1' ||
          item.securityLevel === 'LEVEL 2' ||
          item.securityLevel === 'LEVEL 3' ||
          item.securityLevel === 'CLASSIFIED'
            ? item.securityLevel
            : 'LEVEL 3',
        updatedAt: typeof item.updatedAt === 'string' ? item.updatedAt : '2026.10.29',
        imageUrl: typeof item.imageUrl === 'string' ? item.imageUrl : undefined,
        palette: Array.isArray(item.palette) ? item.palette.map(String) : ['#10b981', '#34d399', '#064e3b', '#022c22'],
      }));
    return valid.length > 0 ? valid : INITIAL_LORE_ENTRIES;
  };

  const sanitizeZoneImages = (rawZone: any, fallbackMain?: string | null): ZoneImages => {
    const pickStr = (val: any): string | null => {
      if (typeof val !== 'string') return null;
      const trimmed = val.trim();
      if (!trimmed || trimmed === 'null' || trimmed === 'undefined' || trimmed.startsWith('blob:')) {
        return null;
      }
      return trimmed;
    };
    if (!rawZone || typeof rawZone !== 'object') {
      return {
        main: pickStr(fallbackMain),
        bgSlot: null,
        cardMain: null,
        cardLeft: null,
        cardRight: null,
        background: null,
        banner: null,
      };
    }
    return {
      main: pickStr(rawZone.main) ?? pickStr(fallbackMain),
      bgSlot: pickStr(rawZone.bgSlot),
      cardMain: pickStr(rawZone.cardMain),
      cardLeft: pickStr(rawZone.cardLeft),
      cardRight: pickStr(rawZone.cardRight),
      background: pickStr(rawZone.background),
      banner: pickStr(rawZone.banner),
    };
  };

  const [appSearchQuery, setAppSearchQuery] = useState<string>('');
  const [loreSearchQuery, setLoreSearchQuery] = useState<string>('');
  const [loreEntries, setLoreEntries] = useState<LoreEntry[]>(() => {
    try {
      const saved = localStorage.getItem('omnis_lore_data');
      if (saved) {
        const parsed = JSON.parse(saved);
        if (parsed && parsed.loreEntries) return sanitizeLoreEntries(parsed.loreEntries);
      }
    } catch {}
    return INITIAL_LORE_ENTRIES;
  });
  
  // 멀티 윈도우 동기화 헬퍼 (기존 호출부와 100% 호환)
  const showLoreArchive = windows.lore_archive.isOpen && !windows.lore_archive.isMinimized;
  const setShowLoreArchive = (val: boolean | ((prev: boolean) => boolean)) => {
    const next = typeof val === 'function' ? val(showLoreArchive) : val;
    if (next) openWindow('lore_archive');
    else closeWindow('lore_archive');
  };

  const [galleryFilter, setGalleryFilter] = useState<string>('all');
  const [isDraggingOver, setIsDraggingOver] = useState<boolean>(false);
  const [selectedLore, setSelectedLore] = useState<LoreEntry | null>(null);
  const [isAddingLore, setIsAddingLore] = useState<boolean>(false);
  const [isEditingLoreDetails, setIsEditingLoreDetails] = useState<boolean>(false);
  const [newLoreTitle, setNewLoreTitle] = useState<string>('');
  const [newLoreCategory, setNewLoreCategory] = useState<LoreEntry['category']>('기술');
  const [newLoreSummary, setNewLoreSummary] = useState<string>('');
  const [newLoreImage, setNewLoreImage] = useState<string | null>(null);
  const [newLoreSubCategory, setNewLoreSubCategory] = useState<string>('');
  const refImageInputRef = useRef<HTMLInputElement | null>(null);

  const [zoneImages, setZoneImages] = useState<ZoneImages>(() => {
    try {
      const saved = localStorage.getItem('omnis_zone_images');
      const savedBanner = localStorage.getItem('omnis_banner_image');
      if (saved || savedBanner) {
        const parsed = saved ? JSON.parse(saved) : {};
        const valid = sanitizeZoneImages(parsed);
        if (savedBanner) valid.banner = savedBanner;
        return valid;
      }
    } catch {}
    return {
      main: null,
      bgSlot: null,
      cardMain: null,
      cardLeft: null,
      cardRight: null,
      background: null,
      banner: null,
    };
  });

  const [loreImage, setLoreImage] = useState<string | null>(() => {
    try {
      const saved = localStorage.getItem('omnis_zone_images');
      if (saved) {
        const parsed = JSON.parse(saved);
        if (parsed?.main) return parsed.main;
      }
    } catch {}
    return null;
  });

  useEffect(() => {
    const handleZoneImagesChange = () => {
      try {
        const saved = localStorage.getItem('omnis_zone_images');
        if (saved) {
          const parsed = JSON.parse(saved);
          setZoneImages(sanitizeZoneImages(parsed));
          if (parsed.main) setLoreImage(parsed.main);
        }
      } catch {}
    };
    window.addEventListener('omnis_zone_images_changed', handleZoneImagesChange);
    return () => {
      window.removeEventListener('omnis_zone_images_changed', handleZoneImagesChange);
    };
  }, []);

  const {
    openViewer,
    closeViewer,
    toggleViewer,
    isViewerOpen,
    selectedImage: selectedGalleryImage,
    galleryImages,
    replaceAllImages,
    loadFromDataTransfer,
  } = useImageGallery();

  const [activeUploadZone, setActiveUploadZone] = useState<keyof ZoneImages>('main');
  const [currentFolderId, setCurrentFolderId] = useState<string>(() => {
    try {
      const saved = localStorage.getItem('omnis_lore_data');
      if (saved) {
        const parsed = JSON.parse(saved);
        if (parsed?.currentFolderId) return parsed.currentFolderId;
      }
    } catch {}
    return 'folder-1';
  });
  const [activeFolder, setActiveFolder] = useState<string>(() => {
    try {
      const saved = localStorage.getItem('omnis_lore_data');
      if (saved) {
        const parsed = JSON.parse(saved);
        if (parsed?.activeFolder) return parsed.activeFolder;
      }
    } catch {}
    return '세계관 설정집';
  });
  const [folders, setFolders] = useState(() => {
    try {
      const saved = localStorage.getItem('omnis_lore_data');
      if (saved) {
        const parsed = JSON.parse(saved);
        if (parsed?.folders) return sanitizeFolders(parsed.folders);
      }
    } catch {}
    return DEFAULT_FOLDERS;
  });
  const [editingFolderId, setEditingFolderId] = useState<string | null>(null);
  const [editingFolderSource, setEditingFolderSource] = useState<'dock' | 'window'>('dock');
  const [editingFolderName, setEditingFolderName] = useState<string>('');
  const [showImageAccordion, setShowImageAccordion] = useState<boolean>(false);
  const [settingsNotice, setSettingsNotice] = useState<string | null>(null);

  // 미디어 대시보드 상태
  const [mediaDashboardState, setMediaDashboardState] = useState<MediaDashboardState>(() => {
    try {
      const s1 = localStorage.getItem('omnis_media_dashboard');
      if (s1) {
        const parsed = JSON.parse(s1);
        if (parsed && typeof parsed === 'object') return sanitizeDashboard(parsed);
      }
      const s2 = localStorage.getItem('omnis_lore_data');
      if (s2) {
        const parsed = JSON.parse(s2);
        if (parsed?.mediaDashboard) return sanitizeDashboard(parsed.mediaDashboard);
      }
    } catch {}
    return {};
  });

  const [bookmarks, setBookmarks] = useState<BookmarkLink[]>(() => {
    try {
      const saved = localStorage.getItem('omnis_lore_data');
      if (saved) {
        const parsed = JSON.parse(saved);
        if (parsed?.bookmarks) return sanitizeBookmarks(parsed.bookmarks);
      }
    } catch {}
    return DEFAULT_BOOKMARKS;
  });

  // 미디어 슬라이드 쇼 및 뷰어 타이틀바 설정 상태
  const [autoSlideEnabled, setAutoSlideEnabled] = useState<boolean>(true);
  const [slideInterval, setSlideInterval] = useState<number>(5);
  const [showMediaSettingsPopup, setShowMediaSettingsPopup] = useState<boolean>(false);
  const [mediaSlides, setMediaSlides] = useState<string[]>(() => {
    try {
      const saved = localStorage.getItem('omnis_media_slides');
      if (saved) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed)) return sanitizeSlides(parsed);
      }
    } catch {}
    return [
      '/assets/aistudio/1793230512950_1__1__1d7eec28.png',
      '/assets/aistudio/1793250877272_856726df.png',
    ];
  });
  const mediaAddFileInputRef = useRef<HTMLInputElement | null>(null);

  const handleTriggerMediaAdd = () => {
    if (mediaAddFileInputRef.current) {
      mediaAddFileInputRef.current.click();
    }
  };

  const handleAddMediaFiles = async (files: FileList | File[]) => {
    const fileArray = Array.from(files);
    const imageFiles = fileArray.filter(
      (f) => f.type.startsWith('image/') || /\.(png|jpe?g|gif|webp|bmp|svg)$/i.test(f.name)
    );
    if (imageFiles.length === 0) return;

    const dataUrls: string[] = [];
    for (const f of imageFiles) {
      try {
        const dataUrl = await new Promise<string>((resolve, reject) => {
          const reader = new FileReader();
          reader.onloadend = () => resolve(reader.result as string);
          reader.onerror = () => reject(reader.error);
          reader.readAsDataURL(f);
        });
        dataUrls.push(dataUrl);
      } catch (err) {
        console.warn('Failed to convert image to Data URL:', err);
      }
    }

    if (dataUrls.length > 0) {
      setMediaSlides((prev) => {
        const next = [...dataUrls, ...prev];
        try {
          localStorage.setItem('omnis_media_slides', JSON.stringify(next));
        } catch {}
        return next;
      });
      playCyberBlip(880, 0.1);
    }
  };

  const handleAddTracks = async (files: FileList | File[]) => {
    const fileArray = Array.from(files);
    const audioFiles = fileArray.filter(
      (file) =>
        file.type.startsWith('audio/') ||
        /\.(mp3|wav|flac|ogg|m4a|aac|wma)$/i.test(file.name)
    );
    if (audioFiles.length === 0) return;

    try {
    const newTracks = await Promise.all(
      audioFiles.map(async (file) => {
        const audioUrl = await storeAudioFile(file);
        const folderPath = (file as any).webkitRelativePath
          ? (file as any).webkitRelativePath.split('/')[0]
          : '로컬 오디오';

        return {
          id: `user-trk-${Date.now()}-${Math.random().toString(36).substring(2, 7)}`,
          title: file.name.replace(/\.[^/.]+$/, ''),
          artist: folderPath,
          duration: 210,
          url: audioUrl,
        };
      })
    );

    if (newTracks.length > 0) {
      setTracks((prev) => {
        const next = [...newTracks, ...prev];
        try {
          localStorage.setItem('omnis_custom_tracks', JSON.stringify(next));
        } catch {}
        return next;
      });
      setCurrentTrackIndex(0);
      setCurrentTime(0);
      setIsPlaying(true);
      playCyberBlip(920, 0.12);
    }
    } catch (error) {showBackupToast(`오디오 저장 실패: ${error instanceof Error ? error.message : String(error)}`);}

  };

  // 신규 폴더 생성 모달 상태
  const [isCreateFolderModalOpen, setIsCreateFolderModalOpen] = useState<boolean>(false);
  const [newFolderNameInput, setNewFolderNameInput] = useState<string>('');
  const [newFolderTypeChoice, setNewFolderTypeChoice] = useState<FolderType>('media_dashboard');

  // 폴더 우클릭 컨텍스트 메뉴 상태
  const [folderContextMenu, setFolderContextMenu] = useState<{
    isOpen: boolean;
    x: number;
    y: number;
    folder: { id: string; name: string; category: string; type: FolderType } | null;
  }>({ isOpen: false, x: 0, y: 0, folder: null });

  // 우측 6개 세로 폴더 아이콘 호버/길게 누르기(Long-press) 툴팁 상태
  const [activeFolderTooltip, setActiveFolderTooltip] = useState<string | null>(null);
  const folderLongPressTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const isFolderLongPressedRef = useRef<boolean>(false);

  const DASHBOARD_APP_SLOTS: Array<{
    slotKey: string;
    label: string;
    iconKind: 'gallery' | 'collection' | 'subboard' | 'archive' | 'lorebook' | 'unclassified' | 'convenience';
    defaultId: string;
    defaultType: FolderType;
    legacyNames: string[];
  }> = [
    {
      slotKey: 'slot-gallery',
      label: '갤러리',
      iconKind: 'gallery',
      defaultId: 'folder-5',
      defaultType: 'gallery',
      legacyNames: ['사진첩', '갤러리'],
    },
    {
      slotKey: 'slot-convenience',
      label: '편의성',
      iconKind: 'convenience',
      defaultId: 'convenience',
      defaultType: 'media_dashboard',
      legacyNames: [],
    },
    {
      slotKey: 'slot-subboard',
      label: '서브보드',
      iconKind: 'subboard',
      defaultId: 'folder-3',
      defaultType: 'media_dashboard',
      legacyNames: ['인물 사전', '서브보드', '서브 보드'],
    },
    {
      slotKey: 'slot-archive',
      label: '아카이브',
      iconKind: 'archive',
      defaultId: 'folder-4',
      defaultType: 'archive',
      legacyNames: ['아카이브'],
    },
  ];

  const resolvedDashboardFolders = (() => {
    const usedIds = new Set<string>();
    return DASHBOARD_APP_SLOTS.map((slot) => {
      const reservedIds = new Set(DASHBOARD_APP_SLOTS.map(item => item.defaultId));
      const isConvenience = slot.slotKey === 'slot-convenience';
      let matched = isConvenience ? undefined : folders.find(f => f.id === slot.defaultId && !usedIds.has(f.id));
      if (!isConvenience && !matched) matched = folders.find(f => !usedIds.has(f.id) && !reservedIds.has(f.id) && slot.legacyNames.includes(f.name.trim()));
      if (!isConvenience && !matched) matched = folders.find(f => !usedIds.has(f.id) && !reservedIds.has(f.id) && f.type === slot.defaultType);
      if (matched) {
        usedIds.add(matched.id);
      }
      const folderObj = isConvenience ? { id: 'convenience', name: '편의성', category: '기본', type: 'media_dashboard' as FolderType } : matched || {
        id: slot.defaultId,
        name: slot.label,
        category: '기본',
        type: slot.defaultType,
      };
      const isDefaultLegacyName = slot.legacyNames.includes(folderObj.name.trim());
      const rawLabel = isDefaultLegacyName ? slot.label : folderObj.name || slot.label;
      const displayLabel = slot.slotKey === 'slot-gallery' ? '창작 AI' : rawLabel;
      return {
        ...slot,
        iconKind: isConvenience ? 'convenience' as const : getFolderIconKind(folderObj),
        folder: folderObj,
        displayLabel,
      };
    });
  })();

  const menuFolder = (slotKey: string) => resolvedDashboardFolders.find(slot => slot.slotKey === slotKey)?.folder;
  const openMenuFolder = (slotKey: string) => {
    if (slotKey === 'slot-convenience') { openWindow('convenience'); return; }
    const folder = menuFolder(slotKey);
    if (!folder) return;
    setFolders(prev => prev.some(item => item.id === folder.id) ? prev : [...prev, folder]);
    setCurrentFolderId(folder.id);
    setActiveFolder(folder.name);
    openWindow(folder.id);
  };
  const openConvenienceShortcut = (id: string) => {
    if (id === 'subboard') { openMenuFolder('slot-subboard'); return; }
    if (id === 'archive') { openMenuFolder('slot-archive'); return; }
    if (id === 'gallery') { openWindow('image_viewer'); return; }
    openWindow(id);
  };
  const sharedStartEntries: StartMenuEntry[] = [
    {id:'subboard', label:'서브보드', icon:getFolderIconKind(menuFolder('slot-subboard')!), onOpen:()=>openMenuFolder('slot-subboard')},
    {id:'main', label:'사이버토끼OS', description:'메인 대시보드 & 사운드 플레이어', icon:'main', onOpen:()=>openWindow('main_os')},
    {id:'archive', label:'월드 아카이브', description:'다중 차원 세계관 아카이브 및 인물 도감', icon:getFolderIconKind(menuFolder('slot-archive')!), onOpen:() => {
      try {
        localStorage.setItem('omnis_archive_initial_view', 'index');
      } catch {}
      openMenuFolder('slot-archive');
      window.dispatchEvent(new CustomEvent('omnis-archive-navigate', { detail: 'index' }));
    }},
    {id:'creative_ai', label:'창작 AI', description:'창작 AI 툴 · 키워드 / 캐릭터 / 차원 제작', icon:'creative_ai', onOpen:()=>openWindow('creative_ai')},
    {id:'convenience', label:'편의성', description:'프로그램 바로가기 · 달력 · 파일 관리', icon:'convenience', onOpen:()=>openWindow('convenience')},
    {id:'settings', label:'OS 환경설정', description:'메인 이미지 · 배경 · AI · 단축키 설정', icon:'settings', onOpen:()=>openWindow('settings')},
  ];

  // 전역 드래그 앤 드롭 상태 (화면 어디든 폴더/이미지 드롭 시 공용 로더 인식)
  const [isGlobalDragging, setIsGlobalDragging] = useState<boolean>(false);
  const dragCounter = useRef<number>(0);

  const handleGlobalDragEnter = (e: React.DragEvent) => {
    e.preventDefault();
    dragCounter.current += 1;
    if (e.dataTransfer.types && Array.from(e.dataTransfer.types).includes('Files')) {
      setIsGlobalDragging(true);
    }
  };

  const handleGlobalDragLeave = (e: React.DragEvent) => {
    e.preventDefault();
    dragCounter.current -= 1;
    if (dragCounter.current <= 0) {
      dragCounter.current = 0;
      setIsGlobalDragging(false);
    }
  };

  const handleGlobalDragOver = (e: React.DragEvent) => {
    e.preventDefault();
    e.dataTransfer.dropEffect = 'copy';
  };

  const handleDeleteMediaSlide = (index: number) => {
    setMediaSlides((prev) => {
      const next = prev.filter((_, i) => i !== index);
      try {
        localStorage.setItem('omnis_media_slides', JSON.stringify(next));
      } catch {}
      return next;
    });
    playCyberBlip(320, 0.08);
  };

  const handleGlobalDrop = async (e: React.DragEvent) => {
    e.preventDefault();
    dragCounter.current = 0;
    setIsGlobalDragging(false);
    playCyberBlip(800, 0.12);

    const files = Array.from(e.dataTransfer.files || []);
    const imageFiles = files.filter(
      (f) => f.type.startsWith('image/') || /\.(png|jpe?g|gif|webp|bmp|svg)$/i.test(f.name)
    );
    const audioFiles = files.filter(
      (f) => f.type.startsWith('audio/') || /\.(mp3|wav|flac|ogg|m4a|aac|wma)$/i.test(f.name)
    );
    const otherFiles = files.filter(
      (f) => !imageFiles.includes(f) && !audioFiles.includes(f)
    );

    // 1. 이미지 -> 갤러리 및 슬라이드
    if (imageFiles.length > 0) {
      handleAddMediaFiles(imageFiles);
      const loaded = await loadFromDataTransfer(e.dataTransfer);
      if (loaded && loaded.length > 0) {
        openWindow('image_viewer');
      }
    }

    // 2. 오디오 -> 플레이어
    if (audioFiles.length > 0) {
      handleAddTracks(audioFiles);
    }

    // 3. 그 외 파일 -> '미분류' 폴더 스크랩 (세계관 속성과 엄격히 분리)
    if (otherFiles.length > 0) {
      try {
        const raw = localStorage.getItem('omnis_unclassified_scraps');
        const scraps = raw ? JSON.parse(raw) : [];
        const additions = await Promise.all(
          otherFiles.map(async (file) => {
            let text = '';
            if (file.size < 1024 * 1024) {
              try {
                text = await new Promise<string>((res) => {
                  const r = new FileReader();
                  r.onloadend = () => res((r.result as string) || '');
                  r.onerror = () => res('');
                  r.readAsText(file);
                });
              } catch {
                text = '';
              }
            }
            return {
              id: `scrap-global-${Date.now()}-${Math.random().toString(36).substring(2, 7)}`,
              type: 'note' as const,
              title: file.name,
              content: text || `[미분류 업로드 파일] ${file.name} (${(file.size / 1024).toFixed(1)} KB)`,
              description: `전역 드롭존으로 자동 분류된 미분류 파일: ${file.name}`,
              tags: ['#미분류', '#자동분류'],
              createdAt: new Date().toLocaleString('ko-KR', {
                year: 'numeric',
                month: '2-digit',
                day: '2-digit',
                hour: '2-digit',
                minute: '2-digit',
              }),
            };
          })
        );
        localStorage.setItem(
          'omnis_unclassified_scraps',
          JSON.stringify([...additions, ...scraps])
        );
        window.dispatchEvent(new Event('omnis-backup-restored'));
      } catch (err) {
        console.warn('Failed to route global other files:', err);
      }
    }
  };

  const startEditingFolder = (folder: { id: string; name: string }, source: 'dock' | 'window' = 'dock') => {
    setEditingFolderSource(source);
    setEditingFolderId(folder.id);
    setEditingFolderName(folder.name);
  };

  const saveEditingFolder = () => {
    if (!editingFolderId) return;
    const newName = editingFolderName.trim();
    if (newName) {
      setFolders((prev) => {
        // 중복 이름 방지
        const isDuplicateName = prev.some(
          (f) => f.id !== editingFolderId && f.name.trim() === newName
        );
        if (isDuplicateName) return prev;
        return prev.map((f) => {
          if (f.id === editingFolderId) {
            if (activeFolder === f.name) {
              setActiveFolder(newName);
            }
            return { ...f, name: newName };
          }
          return f;
        });
      });
    }
    setEditingFolderId(null);
  };

  const handleDeleteFolder = (id: string) => {
    const target = folders.find((f) => f.id === id);
    setFolders((prev) => {
      const updated = prev.filter((f) => f.id !== id);
      if (currentFolderId === id) {
        const nextFolder = updated[0];
        if (nextFolder) {
          setCurrentFolderId(nextFolder.id);
          setActiveFolder(nextFolder.name);
        } else {
          setCurrentFolderId('');
          setActiveFolder('없음');
        }
      }
      return updated;
    });
    playCyberBlip(320, 0.12);
    if (target) {
      setSettingsNotice(`'${target.name}' 폴더가 정상적으로 삭제되었습니다.`);
      setTimeout(() => setSettingsNotice(null), 3000);
    }
  };

  const handleChangeFolderType = (id: string, newType: FolderType) => {
    setFolders((prev) =>
      prev.map((f) => (f.id === id ? { ...f, type: newType } : f))
    );
    const typeLabel =
      newType === 'archive'
        ? '설정집 아카이브'
        : newType === 'gallery'
        ? '사진첩'
        : newType === 'link'
        ? '링크 수집'
        : newType === 'media_dashboard'
        ? '미디어 대시보드'
        : '미분류';
    setSettingsNotice(`폴더 속성이 [${typeLabel} 타입]으로 전환되었습니다.`);
    setTimeout(() => setSettingsNotice(null), 2500);
    playCyberBlip(720, 0.08);
  };

  const handleOpenCreateFolderModal = () => {
    setNewFolderNameInput(`미디어 폴더 ${folders.length + 1}`);
    setNewFolderTypeChoice('media_dashboard');
    setIsCreateFolderModalOpen(true);
    playCyberBlip(720, 0.08);
  };

  const handleConfirmCreateFolder = (e: React.FormEvent) => {
    e.preventDefault();
    const name = newFolderNameInput.trim();
    if (!name) return;
    const newId = `folder-${Date.now()}`;
    const newFolder = {
      id: newId,
      name,
      category: '사용자 정의',
      type: newFolderTypeChoice,
    };
    setFolders((prev) => [...prev, newFolder]);
    setCurrentFolderId(newId);
    setActiveFolder(name);
    setIsCreateFolderModalOpen(false);
    openWindow(newId);
    playCyberBlip(820, 0.1);
    const typeLabel =
      newFolderTypeChoice === 'archive'
        ? '설정집 아카이브'
        : newFolderTypeChoice === 'gallery'
        ? '사진첩'
        : newFolderTypeChoice === 'link'
        ? '링크 수집'
        : newFolderTypeChoice === 'unclassified'
        ? '미분류 스크랩'
        : '미디어 대시보드';
    setSettingsNotice(`신규 폴더 [${name}] (${typeLabel} 타입)가 생성되었습니다.`);
    setTimeout(() => setSettingsNotice(null), 3000);
  };

  const openFolderContextMenu = (
    folder: { id: string; name: string; category: string; type: FolderType },
    x: number,
    y: number
  ) => {
    const safeX = Math.min(x, window.innerWidth - 240);
    const safeY = Math.min(y, window.innerHeight - 300);
    setFolderContextMenu({
      isOpen: true,
      x: safeX,
      y: safeY,
      folder,
    });
    playCyberBlip(650, 0.05);
  };

  const handleAddBookmark = (data: {
    title: string;
    url: string;
    description?: string;
    tags?: string[];
    folderId?: string;
  }) => {
    const newBm: BookmarkLink = {
      id: `bm-${Date.now()}`,
      folderId: data.folderId || currentFolderId,
      title: data.title,
      url: data.url,
      description: data.description,
      tags: data.tags,
      createdAt: new Date().toLocaleDateString('ko-KR', {
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
      }),
    };
    setBookmarks((prev) => [newBm, ...prev]);
  };

  const handleDeleteBookmark = (id: string) => {
    setBookmarks((prev) => prev.filter((b) => b.id !== id));
  };

  // 멀티 윈도우 메인/설정 상태 동기화
  const isMaximized = windows.main_os.isMaximized;
  const isWindowOpen = windows.main_os.isOpen && !windows.main_os.isMinimized;
  const showSettings = windows.settings.isOpen && !windows.settings.isMinimized;

  const setIsWindowOpen = (val: boolean | ((prev: boolean) => boolean)) => {
    const next = typeof val === 'function' ? val(isWindowOpen) : val;
    if (next) openWindow('main_os');
    else closeWindow('main_os');
  };
  const setIsMaximized = (_val?: boolean | ((prev: boolean) => boolean)) => {
    toggleMaximizeWindow('main_os');
  };
  const setShowSettings = (val: boolean | ((prev: boolean) => boolean)) => {
    const next = typeof val === 'function' ? val(showSettings) : val;
    if (next) openWindow('settings');
    else closeWindow('settings');
  };

  useEffect(() => {
    const handleOutsideClick = (e: MouseEvent) => {
      if ((e.target as Element | null)?.closest?.('[data-os-start-toggle]')) return;
      if (startMenuRef.current && !startMenuRef.current.contains(e.target as Node)) {
        setIsStartMenuOpen(false);
      }
      setFolderContextMenu((prev) => (prev.isOpen ? { ...prev, isOpen: false } : prev));
    };
    document.addEventListener('mousedown', handleOutsideClick);
    return () => document.removeEventListener('mousedown', handleOutsideClick);
  }, []);

  const [autoSaveEnabled] = useState<boolean>(() => {
    return localStorage.getItem('omnis_autosave') !== 'false';
  });
  useEffect(() => {
    try { clearRetiredBrowserStorage(); void saveAppState({}).catch(error => console.warn('사용 종료된 앱 자료 정리 실패:', error)); } catch (error) { console.warn('사용 종료된 자료 정리 실패:', error); }
  }, []);

  const [backupToastNotice, setBackupToastNotice] = useState<string | null>(null);
  const backupToastTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const showBackupToast = (message: string) => {
    setBackupToastNotice(message);
    if (backupToastTimerRef.current) {
      clearTimeout(backupToastTimerRef.current);
    }
    backupToastTimerRef.current = setTimeout(() => {
      setBackupToastNotice(null);
    }, 3500);
  };

  const fileInputRef = useRef<HTMLInputElement>(null);
  const importInputRef = useRef<HTMLInputElement>(null);
  const folderImportInputRef = useRef<HTMLInputElement>(null);
  const progressBarRef = useRef<HTMLDivElement | null>(null);
  const audioCtxRef = useRef<AudioContext | null>(null);

  // --- LOGIC ---
  const isSearching = appSearchQuery.trim().length > 0 || loreSearchQuery.trim().length > 0;
  const shouldDisplayLore = isSearching || showLoreArchive;

  // Current active folder object
  const currentFolder = folders.find((f) => f.id === currentFolderId) || folders[0] || null;

  const filteredLore = loreEntries.filter((entry) => {
    const isAllFolder = currentFolder?.category === '전체';
    const matchesFolder =
      isAllFolder ||
      entry.folderId === currentFolderId ||
      (!entry.folderId && currentFolderId === 'folder-1');

    const matchesGalleryFilter =
      galleryFilter === 'all' ||
      entry.refCategory === galleryFilter ||
      (galleryFilter === 'face' && (entry.tagText?.includes('얼굴') || entry.category === '인물')) ||
      (galleryFilter === 'outfit' && (entry.tagText?.includes('의상') || entry.category === '기술')) ||
      (galleryFilter === 'body' && (entry.tagText?.includes('전신') || entry.category === '기술')) ||
      (galleryFilter === 'illust' && (entry.tagText?.includes('일러스트') || entry.category === '지역' || entry.category === '사건'));

    const matchesLoreSearch =
      loreSearchQuery.trim() === '' ||
      entry.title.toLowerCase().includes(loreSearchQuery.toLowerCase()) ||
      entry.summary.toLowerCase().includes(loreSearchQuery.toLowerCase()) ||
      entry.details.toLowerCase().includes(loreSearchQuery.toLowerCase()) ||
      entry.category.toLowerCase().includes(loreSearchQuery.toLowerCase()) ||
      (entry.tagText && entry.tagText.toLowerCase().includes(loreSearchQuery.toLowerCase())) ||
      entry.code.toLowerCase().includes(loreSearchQuery.toLowerCase());

    return matchesFolder && matchesGalleryFilter && matchesLoreSearch;
  });

  const triggerZoneUpload = (
    zone: keyof ZoneImages
  ) => {
    setActiveUploadZone(zone);
    fileInputRef.current?.click();
  };

  const handleImageUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    const targetZone = activeUploadZone;
    if (file) {
      const reader = new FileReader();
      reader.onloadend = async () => {
        const result = reader.result as string;
        if (!result) return;
        let storedRef = result;
        if (result.startsWith('data:image/')) {
          try {
            storedRef = await persistImageToIdb(result, `zone_${targetZone}`);
          } catch {
            storedRef = result;
          }
        }
        setZoneImages((prev) => {
          const next = {
            ...prev,
            [targetZone]: storedRef,
          };
          try {
            localStorage.setItem('omnis_zone_images', JSON.stringify(next));
            if (targetZone === 'banner') {
              localStorage.setItem('omnis_banner_image', storedRef);
            }
          } catch {}
          return next;
        });
        if (targetZone === 'main') {
          setLoreImage(storedRef);
        }
        playCyberBlip(880, 0.08);
      };
      reader.readAsDataURL(file);
    }
    e.target.value = '';
  };

  const clearZoneImage = (
    zone: keyof ZoneImages
  ) => {
    setZoneImages((prev) => {
      const next = {
        ...prev,
        [zone]: null,
      };
      try {
        localStorage.setItem('omnis_zone_images', JSON.stringify(next));
        if (zone === 'banner') {
          localStorage.removeItem('omnis_banner_image');
        }
      } catch {}
      return next;
    });
    if (zone === 'main') {
      setLoreImage(null);
    }
    playCyberBlip(420, 0.08);
  };

  const currentTrack = tracks[currentTrackIndex] || tracks[0] || {...MUSIC_TRACKS[0], url: undefined};
  const media = useStoredMediaUrl(currentTrack.url);
  useEffect(() => {if (media.error) {setIsPlaying(false); setSettingsNotice(media.error); showBackupToast(media.error);}}, [media.error]);
  const progress = Math.min(100, Math.max(0, (currentTime / (currentTrack.duration || 1)) * 100));

  const playSynthTone = (freq: number, duration = 0.22) => {
    try {
      const AudioContextClass = window.AudioContext || (window as any).webkitAudioContext;
      if (!audioCtxRef.current) {
        audioCtxRef.current = new AudioContextClass();
      }
      const ctx = audioCtxRef.current;
      if (ctx.state === 'suspended') void ctx.resume().catch(() => {});
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(freq, ctx.currentTime);
      const effVol = isMuted ? 0 : volume * 0.06;
      gain.gain.setValueAtTime(effVol, ctx.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + duration);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.onended = () => {osc.disconnect(); gain.disconnect();};
      osc.start();
      osc.stop(ctx.currentTime + duration);
    } catch {}
  };

  const playCyberBlip = (_freq = 520, _duration = 0.07) => {
    playGlobalClickSound();
  };

  // 멀티 윈도우 드래그 앤 드롭 훅 (사용자가 타이틀바를 잡고 자유롭게 이동)
  const settingsWindowRef = useRef<HTMLDivElement | null>(null);
  const mainOsWindowRef = useRef<HTMLDivElement | null>(null);



  const {
    isDragging: isSettingsDragging,
    titleBarProps: settingsTitleBarProps,
    windowStyle: settingsWindowStyle,
  } = useDraggableWindow('settings', settingsWindowRef, { onPlaySound: playCyberBlip });

  const {
    isDragging: isMainOsDragging,
    titleBarProps: mainOsTitleBarProps,
    windowStyle: mainOsWindowStyle,
  } = useDraggableWindow('main_os', mainOsWindowRef, { onPlaySound: playCyberBlip });

  const { resizeHandles: mainOsResizeHandles } = useResizableWindow('main_os', mainOsWindowRef);

  const { resizeHandles: settingsResizeHandles } = useResizableWindow('settings', settingsWindowRef);

  // Playback timer & synth audio loop for presets
  useEffect(() => {
    if (!isPlaying) {
      if (synthTimerRef.current) clearInterval(synthTimerRef.current);
      if (audioRef.current) audioRef.current.pause();
      return;
    }

    if (currentTrack.url) {
      if (audioRef.current && media.url) audioRef.current.play().catch(() => {setIsPlaying(false); showBackupToast('오디오 재생을 시작하지 못했어요. 재생 버튼을 다시 누르거나 파일을 확인해 주세요.');});
    } else {
      const notes = [220, 261.63, 293.66, 329.63, 392, 440, 523.25];
      let noteIdx = 0;
      synthTimerRef.current = setInterval(() => {
        playSynthTone(notes[noteIdx % notes.length], 0.2);
        noteIdx++;
        setCurrentTime((prev) => {
          if (prev >= currentTrack.duration) {
            handleNextTrack();
            return 0;
          }
          return prev + 1;
        });
      }, 1000);
    }

    return () => {
      if (synthTimerRef.current) clearInterval(synthTimerRef.current);
    };
  }, [isPlaying, currentTrackIndex, currentTrack.url, media.url, volume, isMuted]);

  // Audio HTML5 event listener
  useEffect(() => {
    if (audioRef.current) {
      audioRef.current.volume = isMuted ? 0 : volume;
    }
  }, [volume, isMuted]);

  const handleTogglePlay = () => {
    setIsPlaying(!isPlaying);
  };

  const handlePrevTrack = () => {
    setCurrentTime(0);
    if (tracks.length) setCurrentTrackIndex((prev) => (prev - 1 + tracks.length) % tracks.length);
  };

  const handleNextTrack = () => {
    setCurrentTime(0);
    if (tracks.length) setCurrentTrackIndex((prev) => (prev + 1) % tracks.length);
  };

  const handleAudioUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    if (e.target.files?.length) void handleAddTracks(e.target.files);
    e.target.value = '';
  };

  const handleSeekClick = (e: React.MouseEvent<HTMLDivElement>) => {
    if (!progressBarRef.current) return;
    const rect = progressBarRef.current.getBoundingClientRect();
    const percentage = Math.max(0, Math.min(100, ((e.clientX - rect.left) / rect.width) * 100));
    const newTime = Math.round((percentage / 100) * currentTrack.duration);
    setCurrentTime(newTime);
    if (audioRef.current && currentTrack.url) {
      audioRef.current.currentTime = newTime;
    }
  };

  useEffect(() => {
    setIsEditingLoreDetails(false);
  }, [selectedLore]);

  const [isHydrated, setIsHydrated] = useState<boolean>(false);
  const migrateCollectionWindow = (items: typeof DEFAULT_FOLDERS) => items.map(folder =>
    folder.id === 'folder-2' ? {...folder, type: 'link' as FolderType, name: folder.name.trim() === '메인 스토리' ? '자료수집' : folder.name} : folder
  );

  useEffect(() => {
    const report = (event: Event) => {
      const message = (event as CustomEvent<string>).detail;
      setSettingsNotice(`저장 실패: ${message}`);
      showBackupToast(`저장 실패: ${message}`);
    };
    window.addEventListener('omnis-save-error', report);
    return () => window.removeEventListener('omnis-save-error', report);
  }, []);


  // Correct the old default only once; subsequent user-selected folder types are respected.
  const migrateLegacyArchiveWindow = (items: typeof DEFAULT_FOLDERS) => items.map(folder =>
    folder.type === 'media_dashboard' && /^(아카이브|archive)$/i.test(folder.name.trim())
      ? {...folder, type: 'archive' as FolderType} : folder);

  // Load saved OS state (Lore data, 5-zone Images, Folders, Bookmarks, Active Folder) on page load/refresh
  useEffect(() => {
    let isMounted = true;
    
    const initAppState = async () => {
      await hydrateCharacterStorage();
      const savedState = await loadAppState();
      if (!isMounted) return;

      if (savedState && typeof savedState === 'object' && Object.keys(savedState).length > 0) {
        if (savedState.loreEntries) {
          setLoreEntries(sanitizeLoreEntries(savedState.loreEntries));
        }
        const dockFolders = sanitizeFolders(savedState.folders);
        const archiveFolders = savedState.archiveWindowTypeVersion === 1 ? dockFolders : migrateLegacyArchiveWindow(dockFolders);
        const validFolders = savedState.collectionWindowTypeVersion === 1 ? archiveFolders : migrateCollectionWindow(archiveFolders);
        if (savedState.dashboardSlotTypesVersion !== 1 || savedState.archiveWindowTypeVersion !== 1 || savedState.collectionWindowTypeVersion !== 1) await saveAppState({folders: validFolders, dashboardSlotTypesVersion: 1, archiveWindowTypeVersion: 1, collectionWindowTypeVersion: 1});
        setFolders(validFolders);
        setBookmarks(sanitizeBookmarks(savedState.bookmarks));

        if (
          typeof savedState.currentFolderId === 'string' &&
          validFolders.some((f) => f.id === savedState.currentFolderId)
        ) {
          setCurrentFolderId(savedState.currentFolderId);
        } else {
          setCurrentFolderId(validFolders[0]?.id || 'folder-1');
        }

        if (typeof savedState.activeFolder === 'string' && savedState.activeFolder.trim()) {
          setActiveFolder(savedState.activeFolder);
        } else {
          setActiveFolder(validFolders[0]?.name || '세계관 설정집');
        }

        if (savedState.mediaDashboard && typeof savedState.mediaDashboard === 'object') {
          setMediaDashboardState(sanitizeDashboard(savedState.mediaDashboard));
        }
        if (Array.isArray(savedState.mediaSlides) && savedState.mediaSlides.length > 0) {
          setMediaSlides(sanitizeSlides(savedState.mediaSlides));
        }
        if (Array.isArray(savedState.tracks) && savedState.tracks.length > 0) {
          setTracks(sanitizeTracks(savedState.tracks));
        }
        
        if (savedState.loreImage) {
          setLoreImage(savedState.loreImage);
        }
        if (savedState.zoneImages) {
          setZoneImages(sanitizeZoneImages(savedState.zoneImages, savedState.loreImage));
        } else if (savedState.loreImage) {
          setZoneImages(sanitizeZoneImages({ main: savedState.loreImage }, savedState.loreImage));
        }
      } else {
        // No state found, initialize with defaults
        const defaults = {
          loreEntries: INITIAL_LORE_ENTRIES,
          folders: DEFAULT_FOLDERS,
          dashboardSlotTypesVersion: 1,
          archiveWindowTypeVersion: 1, collectionWindowTypeVersion: 1,
          bookmarks: DEFAULT_BOOKMARKS,
          zoneImages: {
            main: null,
            bgSlot: null,
            cardMain: null,
            cardLeft: null,
            cardRight: null,
            background: null,
            banner: null,
          },
        };
        await saveAppState(defaults);
      }
      setIsHydrated(true);
    };

    void initAppState().catch(error => { setSettingsNotice(`저장 데이터 읽기 실패: ${error.message}. 기존 데이터를 덮어쓰지 않도록 자동 저장을 중지했어요.`); });
    return () => { isMounted = false; };
  }, []);

  // Save changed fields; do not stringify every image/video when switching folders.
  useEffect(() => {
    if (!isHydrated || restoringRef.current || !autoSaveEnabled) return;
    const snapshot = {
      loreEntries, loreImage: zoneImages.main || loreImage, zoneImages,
      bannerImage: zoneImages.banner || null, folders, bookmarks,
      mediaDashboard: mediaDashboardState, mediaSlides, tracks, currentFolderId, activeFolder,
    };
    const partial: Record<string, unknown> = {};
    for (const [key, value] of Object.entries(snapshot)) {
      if (!Object.is(appSaveCacheRef.current[key], value)) {
        partial[key] = value;
      }
    }
    if (Object.keys(partial).length) void saveAppState(partial).then(() => Object.assign(appSaveCacheRef.current, partial)).catch(() => {});
    const writeJSON = (key: string, value: unknown) => {
      if (Object.is(localWriteCacheRef.current[key], value)) return;
      localWriteCacheRef.current[key] = value;
      try { localStorage.setItem(key, JSON.stringify(value)); }
      catch (error) { console.warn('Local cache unavailable; primary storage is IndexedDB:', error); }
    };
    const dependencies = [loreEntries, folders, bookmarks, mediaDashboardState];
    if (dependencies.some((value, index) => value !== legacyLoreDepsRef.current[index])) {
      legacyLoreDepsRef.current = dependencies;
      writeJSON('omnis_lore_data', {loreEntries, folders, bookmarks, mediaDashboard: mediaDashboardState, currentFolderId, activeFolder});
    }
    writeJSON('omnis_zone_images', zoneImages);
    writeJSON('omnis_media_slides', mediaSlides);
    writeJSON('omnis_custom_tracks', tracks);
    writeJSON('omnis_media_dashboard', mediaDashboardState);
    if ('bannerImage' in partial) {
      try {
        if (zoneImages.banner) localStorage.setItem('omnis_banner_image', zoneImages.banner);
        else localStorage.removeItem('omnis_banner_image');
      } catch (error) { console.warn('Banner cache unavailable:', error); }
    }
  }, [isHydrated, loreEntries, loreImage, zoneImages, folders, bookmarks, mediaDashboardState, mediaSlides, tracks, currentFolderId, activeFolder, autoSaveEnabled]);

  const handleUpdateLore = (updatedEntry: LoreEntry) => {
    setLoreEntries(loreEntries.map(entry => entry.id === updatedEntry.id ? updatedEntry : entry));
    setSelectedLore(updatedEntry);
  };

  const handleDeleteLore = (id: string) => {
    setLoreEntries(loreEntries.filter(entry => entry.id !== id));
    setSelectedLore(null);
  };

  const handleCreateLore = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newLoreTitle.trim()) return;
    const newEntry: LoreEntry = {
      id: `lore-${Date.now()}`,
      folderId: currentFolderId || 'folder-1',
      code: `ARC-00${loreEntries.length + 1}`,
      title: newLoreTitle.trim(),
      category: newLoreCategory,
      tagText:
        newLoreCategory === '기술'
          ? '메인 스토리'
          : newLoreCategory === '세력'
          ? '서브 스토리'
          : newLoreCategory === '인물'
          ? '인물'
          : '세계관',
      refCategory: newLoreCategory === '인물' ? 'face' : newLoreCategory === '기술' ? 'outfit' : 'illust',
      appModule: `${currentFolder?.name || '폴더'} // ${newLoreCategory} 모듈`,
      summary: newLoreSummary.trim() || '신규 등록된 세계관 설정 데이터입니다.',
      details: newLoreSummary.trim() || '사이버토끼OS 터미널을 통해 기록된 사용자 정의 세계관 아카이브 문서입니다.',
      securityLevel: 'LEVEL 3',
      updatedAt: new Date().toLocaleDateString('ko-KR'),
      imageUrl: newLoreImage || undefined,
      subCategory: newLoreCategory === '세계관' ? newLoreSubCategory : undefined,
      palette: ['#10b981', '#34d399', '#064e3b', '#022c22'],
    };
    setLoreEntries([newEntry, ...loreEntries]);
    setNewLoreTitle('');
    setNewLoreSummary('');
    setNewLoreImage(null);
    setNewLoreSubCategory('');
    setIsAddingLore(false);
    setShowLoreArchive(true);
  };

  const handleAddLore = (data: {
    title: string;
    summary: string;
    folderId?: string;
    tags?: string[];
  }) => {
    const newEntry: LoreEntry = {
      id: `lore-${Date.now()}`,
      folderId: data.folderId || currentFolderId || 'folder-1',
      code: `ARC-00${loreEntries.length + 1}`,
      title: data.title,
      category: '세계관',
      tagText: '미분류이동',
      refCategory: 'illust',
      appModule: 'LORE_ARCHIVE // 미분류 모듈',
      summary: data.summary,
      details: data.summary,
      securityLevel: 'LEVEL 3',
      updatedAt: new Date().toLocaleDateString('ko-KR'),
      palette: ['#10b981', '#34d399', '#064e3b', '#022c22'],
    };
    setLoreEntries((prev) => [newEntry, ...prev]);
  };

  const handleBatchImageUpload = (files: FileList | null) => {
    if (!files || files.length === 0) return;
    const categories: Array<'face' | 'outfit' | 'body' | 'illust'> = ['face', 'outfit', 'body', 'illust'];
    const catLabels: Record<string, string> = {
      face: '얼굴/표정',
      outfit: '의상/소품',
      body: '전신/포즈',
      illust: '일러스트',
    };
    const palettes = [
      ['#10b981', '#34d399', '#064e3b', '#022c22'],
      ['#059669', '#a7f3d0', '#111827', '#ffffff'],
      ['#047857', '#065f46', '#0f172a', '#10b981'],
      ['#10b981', '#064e3b', '#000000', '#6ee7b7'],
    ];

    Array.from(files).forEach((file, idx) => {
      const reader = new FileReader();
      reader.onload = (e) => {
        const randomCat = categories[(loreEntries.length + idx) % categories.length];
        const randomPalette = palettes[(loreEntries.length + idx) % palettes.length];
        const newEntry: LoreEntry = {
          id: `REF-00${loreEntries.length + idx + 1}`,
          folderId: currentFolderId || 'folder-1',
          code: `REF-00${loreEntries.length + idx + 1}`,
          title: file.name.replace(/\.[^/.]+$/, ''),
          category: '인물',
          refCategory: randomCat,
          tagText: catLabels[randomCat],
          appModule: `${currentFolder?.name || '설정집'} // 자동 분류 리소스`,
          summary: '새로 등록된 캐릭터 참조 리소스 파일',
          details: '사이버토끼OS 터미널을 통해 실시간 등록된 캐릭터 레퍼런스 및 세계관 자료입니다.',
          securityLevel: 'LEVEL 3',
          updatedAt: new Date().toLocaleDateString('ko-KR'),
          imageUrl: e.target?.result as string,
          palette: randomPalette,
        };
        setLoreEntries((prev) => [newEntry, ...prev]);
      };
      reader.readAsDataURL(file);
    });
    playCyberBlip(720, 0.1);
  };

  const handleNewLoreImageUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) {
      const reader = new FileReader();
      reader.onloadend = () => {
        setNewLoreImage(reader.result as string);
      };
      reader.readAsDataURL(file);
    }
  };

  // Full State Data Payload Builder (빈 껍데기 방지 및 1:1 스키마 보장)
  const buildFullStatePayload = () => {
    const flush = {errors: [] as string[]};
    window.dispatchEvent(new CustomEvent('omnis-before-backup', {detail: flush}));
    if (flush.errors.length) throw new Error(flush.errors.join(' · '));
    const parseSafe = (key: string, fallback: any) => {
      try {
        const raw = localStorage.getItem(key);
        return raw ? JSON.parse(raw) : fallback;
      } catch {
        return fallback;
      }
    };

    const safeFolders = sanitizeFolders(folders);
    const safeBookmarks = sanitizeBookmarks(bookmarks);
    const safeLoreEntries = sanitizeLoreEntries(loreEntries);
    const safeSirianaProfile = sanitizeSirianaProfile(
      parseSafe('omnis_siriana_profile', DEFAULT_SIRIANA_PROFILE)
    );
    const safeSirianaQuotes = sanitizeSirianaQuotes(
      parseSafe('omnis_siriana_quotes', DEFAULT_SIRIANA_QUOTES)
    );
    const safeSirianaSubTabs = sanitizeSirianaSubTabs(
      parseSafe('omnis_siriana_subtabs', DEFAULT_SIRIANA_SUBTABS)
    );
    const safeUnclassifiedScraps = sanitizeUnclassifiedItems(
      parseSafe('omnis_unclassified_scraps', DEFAULT_UNCLASSIFIED_ITEMS)
    );
    const safeZoneImages = sanitizeZoneImages(zoneImages, loreImage);

    const allLocalStorage: Record<string, any> = {};
    try {
      for (let i = 0; i < localStorage.length; i++) {
        const key = localStorage.key(i);
        if (key && isAppStorageKey(key) && !['omnis_lore_data','omnis_zone_images','omnis_banner_image','omnis_media_slides','omnis_custom_tracks','omnis_media_dashboard','omnis_characters_list_v2'].includes(key)) {
          const rawVal = localStorage.getItem(key);
          if (rawVal !== null) {
            try {
              allLocalStorage[key] = JSON.parse(rawVal);
            } catch {
              allLocalStorage[key] = rawVal;
            }
          }
        }
      }
    } catch {}

    return {
      type: 'SIRIANA_LOREOS_FULL_BACKUP',
      version: 4,
      dashboardSlotTypesVersion: 1,
      archiveWindowTypeVersion: 1, collectionWindowTypeVersion: 1,
      characterRecords: getStoredCharacters(),
      timestamp: new Date().toISOString(),
      linkedFileName: backupDirectoryHandle?.name || null,
      sirianaProfile: safeSirianaProfile,
      sirianaQuotes: safeSirianaQuotes,
      subTabArchives: safeSirianaSubTabs,
      unclassifiedScraps: safeUnclassifiedScraps,
      worldLoreSettings: {
        loreEntries: safeLoreEntries,
        folders: safeFolders,
        bookmarks: safeBookmarks,
      },
      folders: safeFolders,
      bookmarks: safeBookmarks,
      loreEntries: safeLoreEntries,
      loreImage: safeZoneImages.main || loreImage,
      zoneImages: safeZoneImages,
      bannerImage: safeZoneImages.banner || null,
      galleryImages: Array.isArray(galleryImages) ? galleryImages : [],
      windows,
      windowOrder,
      mediaDashboard: mediaDashboardState || {},
      mediaSlides: mediaSlides || [],
      tracks: tracks || [],
      currentFolderId: currentFolderId || 'folder-1',
      activeFolder: activeFolder || '세계관 설정집',
      localStorage: allLocalStorage,
    };
  };

  const runBackup = async (mode: 'link' | 'save' | 'export') => {
    if (backupBusyRef.current) return;
    if (!isHydrated) { showBackupToast('기존 데이터를 불러오는 중이에요. 잠시 후 저장해 주세요.'); return; }
    backupBusyRef.current = true;
    setBackupBusy(true);
    let fileDelivered = false;
    let savedToDirectory = false;
    setSettingsNotice('저장 준비 중…');
    try {
      const directory = mode === 'export' ? null : backupDirectoryHandle;
      if (mode === 'link') {
        const selected = await pickBackupDirectory();
        setBackupDirectoryHandle(selected);
        setSettingsNotice(`저장 폴더 지정 완료: ${selected.name}. ‘즉시 저장’을 누르면 ${BACKUP_FILE_NAME}에 저장돼요.`);
        showBackupToast(`저장 폴더 지정: ${selected.name}`);
        return;
      }
      const canWrite = directory ? await ensureDirectoryPermission(directory, 'readwrite') : false;
      const payload = buildFullStatePayload();
      await persistCharacterRecords(payload.characterRecords);
      const imageAssets = await exportImageAssets();
      const blob = createBackupBlob({...payload, imageAssets});
      if (directory && canWrite) {
        try {
          const handle = await directory.getFileHandle(BACKUP_FILE_NAME, {create: true});
          fileDelivered = await writeToFileHandleSilently(handle, blob);
          savedToDirectory = fileDelivered;
          if (fileDelivered) setSettingsNotice(`수동 저장 완료: ${directory.name}/${BACKUP_FILE_NAME}`);
        } catch (error) { console.warn('Directory write failed; offering download:', error); }
      }
      if (!fileDelivered) {
        const filename = generateDatedBackupFileName();
        downloadBlob(blob, filename);
        fileDelivered = true;
        setSettingsNotice(directory ? '지정 폴더에 쓰지 못해 백업 파일 다운로드로 전환했어요.' : `백업 다운로드 요청: ${filename}`);
      }
      await saveAppState(payload);
      playCyberBlip(880, 0.08);
      showBackupToast(savedToDirectory ? '지정 폴더에 수동 저장 완료' : '백업 다운로드 요청 및 내부 저장 완료');
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      setSettingsNotice(fileDelivered ? `백업 파일은 처리했지만 내부 저장 실패: ${message}` : `저장 실패: ${message}`);
      showBackupToast(error instanceof DOMException && error.name === 'AbortError' ? '폴더 선택을 취소했어요.' : `저장 실패: ${message}`);
    } finally {
      backupBusyRef.current = false;
      setBackupBusy(false);
    }
  };
  const handleDirectSave = () => runBackup('save');
  const createGoogleDriveBackupBlob = async (): Promise<Blob> => {
    const payload = buildFullStatePayload();
    await persistCharacterRecords(payload.characterRecords);
    const imageAssets = await exportImageAssets();
    const blob = createBackupBlob({ ...payload, imageAssets });
    await saveAppState(payload);
    playCyberBlip(880, 0.08);
    return blob;
  };

  const handleExportFolders = () => {
    const data = {
      type: 'OMNIS_FOLDER_STRUCTURE',
      version: 1,
      exportedAt: new Date().toISOString(),
      folders,
    };
    const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
    downloadBlob(blob, `omnis_folders_layout_${new Date().toISOString().slice(0, 10)}.json`);
    setSettingsNotice('폴더 구조 레이아웃 파일(JSON)을 성공적으로 내보냈습니다.');
  };

  const handleImportFolders = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) {
      const reader = new FileReader();
      reader.onload = (event) => {
        try {
          const parsed = JSON.parse(event.target?.result as string);
          let loadedFolders: any[] | null = null;
          if (Array.isArray(parsed)) {
            loadedFolders = parsed;
          } else if (parsed && Array.isArray(parsed.folders)) {
            loadedFolders = parsed.folders;
          }

          if (loadedFolders && loadedFolders.length > 0) {
            const validFolders = sanitizeFolders(
              loadedFolders.map((f: any, idx: number) => ({
                id: f.id ? String(f.id) : `folder-${idx + 1}`,
                name: String(f.name || `폴더 ${idx + 1}`).trim(),
                category: f.category || '기타',
                type: f.type,
              }))
            );

            setFolders(validFolders);
            if (!validFolders.some((f) => f.id === currentFolderId)) {
              setCurrentFolderId(validFolders[0].id);
              setActiveFolder(validFolders[0].name);
            }

            saveAppState({
              loreEntries,
              loreImage: zoneImages.main || loreImage,
              zoneImages,
              folders: validFolders,
            });
            setSettingsNotice(
              `폴더 구조 레이아웃(${validFolders.length}개)을 성공적으로 불러왔습니다.`
            );
          } else {
            setSettingsNotice('폴더 데이터 형식이 비어 있거나 올바르지 않습니다.');
          }
        } catch {
          setSettingsNotice('폴더 레이아웃 JSON 파일을 파싱할 수 없습니다.');
        }
      };
      reader.readAsText(file);
    }
    e.target.value = '';
  };

  // [백업 파일 복원 (Import) -> 1:1 스키마 검증, 기본 Fallback 보장 및 화면 즉시 재렌더링]
  const restoreBackupFile = async (file: Blob): Promise<boolean> => {
        if (backupBusyRef.current) { showBackupToast('다른 저장 작업이 끝난 뒤 복원해 주세요.'); return false; }
        backupBusyRef.current = true; restoringRef.current = true; setBackupBusy(true);
        try {
          const rawText = (await file.text()).trim();
          let parsedJson: any = {};
          if (rawText) {
            parsedJson = JSON.parse(rawText);
          }
          const config =
            parsedJson && typeof parsedJson === 'object' && !Array.isArray(parsedJson)
              ? withoutRetiredFeatures(parsedJson)
              : {};

          if (!rawText || !['folders','zoneImages','loreEntries','localStorage','worldLoreSettings'].some(key => key in config)) throw new Error('앱 백업 파일이 아니거나 내용이 비어 있어요.');
          if (config.characterRecords !== undefined && (!Array.isArray(config.characterRecords) || config.characterRecords.some((v: any) => !v || typeof v !== 'object' || typeof v.id !== 'string' || typeof v.name !== 'string'))) throw new Error('백업 인물 목록 형식이 올바르지 않아요.');
          await restoreImageAssets(config.imageAssets);
          const localRestoreErrors: string[] = [];
          if (config.localStorage && typeof config.localStorage === 'object' && !Array.isArray(config.localStorage)) {
            for (const [key, value] of Object.entries(config.localStorage)) {
              if (!isAppStorageKey(key)) continue;
              try { localStorage.setItem(key, typeof value === 'string' ? value : JSON.stringify(value)); }
              catch { localRestoreErrors.push(key); }
            }
          }
          if (Array.isArray(config.characterRecords)) { saveStoredCharacters(config.characterRecords); await persistCharacterRecords(config.characterRecords); }
          else if (Array.isArray(config.localStorage?.omnis_characters_list_v2)) saveStoredCharacters(config.localStorage.omnis_characters_list_v2);

          // 1) 캐릭터 프로필 / 대사 / 서브탭 아카이브 / 미분류 스크랩 1:1 검증 및 Fallback
          const rawProfile =
            config.sirianaProfile ?? config.localStorage?.omnis_siriana_profile ?? null;
          const nextSirianaProfile = sanitizeSirianaProfile(rawProfile);

          const rawQuotes =
            config.sirianaQuotes ?? config.localStorage?.omnis_siriana_quotes ?? null;
          const nextSirianaQuotes = sanitizeSirianaQuotes(rawQuotes);

          const rawSubTabs =
            config.subTabArchives ?? config.localStorage?.omnis_siriana_subtabs ?? null;
          const nextSirianaSubTabs = sanitizeSirianaSubTabs(rawSubTabs);

          const rawScraps =
            config.unclassifiedScraps ?? config.localStorage?.omnis_unclassified_scraps ?? null;
          const nextUnclassifiedScraps = sanitizeUnclassifiedItems(rawScraps);

          // 2) 폴더 6종 목록, 북마크 링크, 세계관 설정 아카이브 1:1 검증 및 Fallback
          const rawFolders =
            config.folders ??
            config.worldLoreSettings?.folders ??
            config.localStorage?.omnis_lore_data?.folders ??
            null;
          const dockFolders = sanitizeFolders(rawFolders);
          const archiveFolders = config.archiveWindowTypeVersion === 1 ? dockFolders : migrateLegacyArchiveWindow(dockFolders);
          const nextFolders = config.collectionWindowTypeVersion === 1 ? archiveFolders : migrateCollectionWindow(archiveFolders);
          setFolders(nextFolders);

          const rawBookmarks =
            config.bookmarks ??
            config.worldLoreSettings?.bookmarks ??
            config.localStorage?.omnis_lore_data?.bookmarks ??
            null;
          const nextBookmarks = sanitizeBookmarks(rawBookmarks);
          setBookmarks(nextBookmarks);

          const rawLoreEntries =
            config.loreEntries ??
            config.worldLoreSettings?.loreEntries ??
            config.localStorage?.omnis_lore_data?.loreEntries ??
            null;
          const nextLoreEntries = sanitizeLoreEntries(rawLoreEntries);
          setLoreEntries(nextLoreEntries);

          // 3) 활성 폴더 ID 및 이름 정합성 검증
          const requestedFolderId =
            typeof config.currentFolderId === 'string' &&
            nextFolders.some((f) => f.id === config.currentFolderId)
              ? config.currentFolderId
              : nextFolders[0]?.id || 'folder-1';
          const matchedFolder =
            nextFolders.find((f) => f.id === requestedFolderId) || nextFolders[0];
          const nextActiveFolder = matchedFolder ? matchedFolder.name : '세계관 설정집';
          setCurrentFolderId(requestedFolderId);
          setActiveFolder(nextActiveFolder);

          // 4) 사진 데이터 (갤러리 이미지 및 5-Zone 이미지) 복원
          const nextGalleryImages = Array.isArray(config.galleryImages)
            ? config.galleryImages.filter(
                (img: any) =>
                  img &&
                  typeof img === 'object' &&
                  typeof img.id === 'string' &&
                  typeof img.url === 'string'
              )
            : galleryImages;
          if (Array.isArray(config.galleryImages)) {
            replaceAllImages(nextGalleryImages);
          }

          const rawBanner =
            config.bannerImage ??
            config.zoneImages?.banner ??
            config.localStorage?.omnis_zone_images?.banner ??
            config.localStorage?.omnis_banner_image ??
            null;

          const newZoneImages = sanitizeZoneImages(
            config.zoneImages,
            typeof config.loreImage === 'string' ? config.loreImage : zoneImages.main || loreImage
          );
          if (rawBanner && typeof rawBanner === 'string') {
            newZoneImages.banner = rawBanner;
          }
          setZoneImages(newZoneImages);
          setLoreImage(newZoneImages.main);

          // 5) 미디어 대시보드 상태 복원
          const nextMediaDashboard =
            config.mediaDashboard &&
            typeof config.mediaDashboard === 'object' &&
            !Array.isArray(config.mediaDashboard)
              ? config.mediaDashboard
              : mediaDashboardState;
          setMediaDashboardState(sanitizeDashboard(nextMediaDashboard));

          // 5.5) 슬라이드 이미지 및 오디오 트랙 복원
          const nextMediaSlides = Array.isArray(config.mediaSlides)
            ? config.mediaSlides
            : Array.isArray(config.localStorage?.omnis_media_slides)
            ? config.localStorage.omnis_media_slides
            : mediaSlides;
          setMediaSlides(sanitizeSlides(nextMediaSlides));

          const nextTracks = Array.isArray(config.tracks)
            ? config.tracks
            : Array.isArray(config.localStorage?.omnis_custom_tracks)
            ? config.localStorage.omnis_custom_tracks
            : tracks;
          setTracks(sanitizeTracks(nextTracks));

          // 6) 멀티 윈도우 상태 복원 (main_os는 항상 화면에 정상 표시되도록 보장)
          restoreWindowsState(config.windows, config.windowOrder);
          openWindow('main_os');

          // 7) localStorage 안전 기록 (검증된 데이터로 덮어쓰기)
          try {
            if (
              config.localStorage &&
              typeof config.localStorage === 'object' &&
              !Array.isArray(config.localStorage)
            ) {
              const allowedActiveTabs = ['LORE', 'PHOTO', 'LINK', 'UNCLASSIFIED', 'SYSTEM'];
              if (
                typeof config.localStorage.active_window_tab === 'string' &&
                allowedActiveTabs.includes(config.localStorage.active_window_tab)
              ) {
                localStorage.setItem('active_window_tab', config.localStorage.active_window_tab);
              } else {
                localStorage.setItem('active_window_tab', 'LORE');
              }
            }
            localStorage.setItem('omnis_siriana_profile', JSON.stringify(nextSirianaProfile));
            localStorage.setItem('omnis_siriana_quotes', JSON.stringify(nextSirianaQuotes));
            localStorage.setItem('omnis_siriana_subtabs', JSON.stringify(nextSirianaSubTabs));
            localStorage.setItem(
              'omnis_unclassified_scraps',
              JSON.stringify(nextUnclassifiedScraps)
            );
            localStorage.setItem(
              'omnis_lore_data',
              JSON.stringify({
                loreEntries: nextLoreEntries,
                folders: nextFolders,
                bookmarks: nextBookmarks,
                mediaDashboard: nextMediaDashboard,
                currentFolderId: requestedFolderId,
                activeFolder: nextActiveFolder,
              })
            );
            localStorage.setItem('omnis_zone_images', JSON.stringify(newZoneImages));
            if (newZoneImages.banner) {
              localStorage.setItem('omnis_banner_image', newZoneImages.banner);
            } else {
              localStorage.removeItem('omnis_banner_image');
            }
            localStorage.setItem('omnis_media_slides', JSON.stringify(nextMediaSlides));
            localStorage.setItem('omnis_custom_tracks', JSON.stringify(nextTracks));
            localStorage.setItem('omnis_media_dashboard', JSON.stringify(nextMediaDashboard));
          } catch { localRestoreErrors.push('기본 설정'); }

          // 8) IndexedDB 즉시 영구 동기화
          await saveAppState({
            dashboardSlotTypesVersion: 1,
            archiveWindowTypeVersion: 1, collectionWindowTypeVersion: 1,
            loreEntries: nextLoreEntries,
            loreImage: newZoneImages.main,
            zoneImages: newZoneImages,
            bannerImage: newZoneImages.banner || null,
            folders: nextFolders,
            bookmarks: nextBookmarks,
            galleryImages: nextGalleryImages,
            windows: config.windows || windows,
            windowOrder: config.windowOrder || windowOrder,
            mediaDashboard: nextMediaDashboard,
            mediaSlides: nextMediaSlides,
            tracks: nextTracks,
            currentFolderId: requestedFolderId,
            activeFolder: nextActiveFolder,
          });

          appSaveCacheRef.current = {}; localWriteCacheRef.current = {}; legacyLoreDepsRef.current = [];

          // 9) 열려 있는 자캐 설정집(LORE_ARCHIVE) 및 미분류 스크랩 컴포넌트 즉시 재렌더링 이벤트 발송
          window.dispatchEvent(new Event('omnis-backup-restored'));

          playCyberBlip(820, 0.12);
          setSettingsNotice(localRestoreErrors.length ? `일부 보조 데이터 복원 실패 (${localRestoreErrors.length}개). 원본 백업을 보관해 주세요.` : '백업 데이터 검증 및 복원 완료');
          showBackupToast(localRestoreErrors.length ? '일부 데이터가 복원되지 않았어요. 설정 알림을 확인해 주세요.' : '백업 데이터 복원 및 화면 재렌더링 완료');
          return localRestoreErrors.length === 0;
        } catch (err) {
          console.error('Failed to parse or restore backup JSON:', err);
          setSettingsNotice(`백업 복원 실패: ${err instanceof Error ? err.message : String(err)}. 원본 백업을 보관해 주세요.`);
          showBackupToast('백업을 완전히 복원하지 못했어요.');
          return false;
        } finally {
          backupBusyRef.current = false; restoringRef.current = false; setBackupBusy(false);
        }
  };
  const handleImportConfig = (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (file) void restoreBackupFile(file);
  };


  const formatSeconds = (sec: number) => {
    const m = Math.floor(sec / 60);
    const s = Math.floor(sec % 60);
    return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
  };

  const currentElapsedSec = Math.floor((progress / 100) * currentTrack.duration);

  const getMainImage = () => {
    if (zoneImages.main && zoneImages.main.trim() !== '') return zoneImages.main.trim();
    if (loreImage && loreImage.trim() !== '') return loreImage.trim();
    return DEFAULT_MAIN_CANVAS_IMAGE;
  };
  const mainDisplayImage = getMainImage();

  const [altTabState, setAltTabState] = useState<{ order: string[]; index: number } | null>(null);
  const altTabStateRef = useRef<{ order: string[]; index: number } | null>(null);
  altTabStateRef.current = altTabState;

  const getWindowSwitchMeta = (winId: string): { title: string; icon: OSIconKind } => {
    if (winId === 'main_os') return { title: '사이버토끼OS', icon: 'main' };
    if (winId === 'settings') return { title: '환경 설정', icon: 'settings' };
    if (winId === 'convenience') return { title: '편의성', icon: 'convenience' };
    if (winId === 'creative_ai') return { title: '창작 AI', icon: 'creative_ai' };
    if (winId === 'image_viewer') return { title: '사진첩', icon: 'gallery' };
    if (winId === 'lore_archive') return { title: '자캐 설정집', icon: 'lorebook' };
    const folder = folders.find((f) => f.id === winId);
    if (folder) return { title: folder.name, icon: getFolderIconKind(folder) };
    return { title: windows[winId]?.title || winId, icon: 'archive' };
  };

  const commitAltTabSwitch = (explicitId?: string) => {
    const current = altTabStateRef.current;
    const targetId = explicitId || current?.order[current.index];
    altTabStateRef.current = null;
    setAltTabState(null);
    if (targetId) {
      openWindow(targetId);
      playCyberBlip(820, 0.08);
    }
  };

  const shortcutStateRef = useRef({
    handleDirectSave,
    closeWindow,
    openWindow,
    playCyberBlip,
    setIsStartMenuOpen,
    setIsCreateFolderModalOpen,
    setFolderContextMenu,
    setEditingFolderId,
    setSettingsNotice,
    windows,
    windowOrder,
    folders,
    showStartupVideo,
    isStartMenuOpen,
    isCreateFolderModalOpen,
    isFolderContextMenuOpen: folderContextMenu.isOpen,
    editingFolderId,
    hasSelectedGalleryImage: Boolean(selectedGalleryImage),
  });
  shortcutStateRef.current = {
    handleDirectSave,
    closeWindow,
    openWindow,
    playCyberBlip,
    setIsStartMenuOpen,
    setIsCreateFolderModalOpen,
    setFolderContextMenu,
    setEditingFolderId,
    setSettingsNotice,
    windows,
    windowOrder,
    folders,
    showStartupVideo,
    isStartMenuOpen,
    isCreateFolderModalOpen,
    isFolderContextMenuOpen: folderContextMenu.isOpen,
    editingFolderId,
    hasSelectedGalleryImage: Boolean(selectedGalleryImage),
  };

  // 전역 키보드 단축키 시스템 (Ctrl+S, Esc, Alt+Tab)
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      const state = shortcutStateRef.current;
      if (state.showStartupVideo) return;

      // 1. [Alt + Tab] : 창 전환 (PC와 동일한 MRU 순서 전환)
      if (e.altKey && (e.key === 'Tab' || e.code === 'Tab')) {
        e.preventDefault();
        e.stopPropagation();

        const currentAltTab = altTabStateRef.current;
        if (!currentAltTab) {
          const openIds = [...state.windowOrder]
            .reverse()
            .filter((id) => state.windows[id]?.isOpen);
          if (openIds.length === 0) return;
          const nextIdx =
            openIds.length > 1 ? (e.shiftKey ? openIds.length - 1 : 1) : 0;
          const nextState = { order: openIds, index: nextIdx };
          altTabStateRef.current = nextState;
          setAltTabState(nextState);
          state.playCyberBlip(680, 0.06);
        } else {
          const step = e.shiftKey ? -1 : 1;
          const nextIdx =
            (currentAltTab.index + step + currentAltTab.order.length) %
            currentAltTab.order.length;
          const nextState = { order: currentAltTab.order, index: nextIdx };
          altTabStateRef.current = nextState;
          setAltTabState(nextState);
          state.playCyberBlip(720, 0.05);
        }
        return;
      }

      if (altTabStateRef.current) {
        if (e.key === 'ArrowRight' || e.key === 'ArrowDown') {
          e.preventDefault();
          e.stopPropagation();
          const cur = altTabStateRef.current;
          const nextState = {
            order: cur.order,
            index: (cur.index + 1) % cur.order.length,
          };
          altTabStateRef.current = nextState;
          setAltTabState(nextState);
          return;
        }
        if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') {
          e.preventDefault();
          e.stopPropagation();
          const cur = altTabStateRef.current;
          const nextState = {
            order: cur.order,
            index: (cur.index - 1 + cur.order.length) % cur.order.length,
          };
          altTabStateRef.current = nextState;
          setAltTabState(nextState);
          return;
        }
        if (e.key === 'Enter') {
          e.preventDefault();
          e.stopPropagation();
          const cur = altTabStateRef.current;
          const targetId = cur.order[cur.index];
          altTabStateRef.current = null;
          setAltTabState(null);
          if (targetId) {
            state.openWindow(targetId);
            state.playCyberBlip(820, 0.08);
          }
          return;
        }
        if (e.key === 'Escape') {
          e.preventDefault();
          e.stopPropagation();
          altTabStateRef.current = null;
          setAltTabState(null);
          return;
        }
      }

      // 2. [Ctrl + S] (및 Cmd + S) : 현재 작업 빠른 저장
      if ((e.ctrlKey || e.metaKey) && !e.altKey && e.key.toLowerCase() === 's') {
        e.preventDefault();
        e.stopPropagation();
        state.handleDirectSave();
        return;
      }

      // 3. [Esc] : 활성 창 닫기 (열린 팝업/메뉴가 없을 때 최상단 활성 창 닫기)
      if (e.key === 'Escape' && !e.ctrlKey && !e.metaKey && !e.altKey) {
        if (state.isFolderContextMenuOpen) {
          e.preventDefault();
          state.setFolderContextMenu({ isOpen: false, x: 0, y: 0, folder: null });
          return;
        }
        if (state.isCreateFolderModalOpen) {
          e.preventDefault();
          state.setIsCreateFolderModalOpen(false);
          return;
        }
        if (state.isStartMenuOpen) {
          e.preventDefault();
          state.setIsStartMenuOpen(false);
          return;
        }
        if (state.editingFolderId) {
          e.preventDefault();
          state.setEditingFolderId(null);
          return;
        }
        if (
          document.querySelector(
            '[role="dialog"][aria-modal="true"], .realm-overlay, .ai-settings-overlay, .world-edit-overlay, .interior-modal-overlay, .conv-dialog-backdrop, .cai-modal-backdrop'
          )
        ) {
          return;
        }

        const activeWindowId = [...state.windowOrder]
          .reverse()
          .find(
            (id) => state.windows[id]?.isOpen && !state.windows[id]?.isMinimized
          );
        if (!activeWindowId) return;
        const activeFolderType = state.folders.find((f) => f.id === activeWindowId)?.type;
        if (
          state.hasSelectedGalleryImage &&
          (activeWindowId === 'image_viewer' || activeFolderType === 'gallery')
        ) {
          return;
        }

        e.preventDefault();
        state.closeWindow(activeWindowId);
        if (activeWindowId === 'settings') {
          state.setSettingsNotice(null);
        }
        state.playCyberBlip(480, 0.08);
      }
    };

    const handleKeyUp = (e: KeyboardEvent) => {
      if (!altTabStateRef.current) return;
      if (e.key === 'Alt' || !e.altKey) {
        e.preventDefault();
        const cur = altTabStateRef.current;
        const targetId = cur.order[cur.index];
        altTabStateRef.current = null;
        setAltTabState(null);
        if (targetId) {
          shortcutStateRef.current.openWindow(targetId);
          shortcutStateRef.current.playCyberBlip(820, 0.08);
        }
      }
    };

    const handleWindowBlur = () => {
      if (!altTabStateRef.current) return;
      const cur = altTabStateRef.current;
      const targetId = cur.order[cur.index];
      altTabStateRef.current = null;
      setAltTabState(null);
      if (targetId) {
        shortcutStateRef.current.openWindow(targetId);
      }
    };

    window.addEventListener('keydown', handleKeyDown, true);
    window.addEventListener('keyup', handleKeyUp, true);
    window.addEventListener('blur', handleWindowBlur);
    return () => {
      window.removeEventListener('keydown', handleKeyDown, true);
      window.removeEventListener('keyup', handleKeyUp, true);
      window.removeEventListener('blur', handleWindowBlur);
    };
  }, []);

  // --- RENDER ---
  return (
    <div
      onDragEnter={handleGlobalDragEnter}
      onDragOver={handleGlobalDragOver}
      onDragLeave={handleGlobalDragLeave}
      onDrop={handleGlobalDrop}
      className="app-container dashboard-container bg-[#0a0f14] text-[#e2f8ea] select-none overflow-hidden fixed inset-0 w-full h-full h-[100dvh] max-h-[100dvh] bg-gradient-to-br from-[#0a0f14] via-[#0d141b] to-[#0a0f14]"
    >
      <NeonParticleEngine />
      {showStartupVideo && <StartupScreen onComplete={() => setShowStartupVideo(false)}/>}

      {/* 백업/복원 완료 네온 알림 토스트 (Neon Feedback Toast) */}
      {backupToastNotice && (
        <div className="fixed top-4 right-4 z-[120] pointer-events-none animate-bounce">
          <div className="px-4 py-2.5 rounded-lg bg-[#071510]/95 border-2 border-[#00ff9d] text-[#00ff9d] font-mono text-xs sm:text-sm font-extrabold tracking-wider shadow-[0_0_25px_rgba(0,255,157,0.55)] flex items-center gap-2">
            <span className="w-2 h-2 rounded-full bg-[#00ff9d] animate-ping" />
            <span>{backupToastNotice}</span>
          </div>
        </div>
      )}

      {/* Shared hidden file input for 5-zone image upload */}
      <input
        type="file"
        ref={fileInputRef}
        onChange={handleImageUpload}
        accept="image/*,video/*"
        className="hidden"
      />

      {/* Global hidden JSON file input for [📂 RESTORE_DATA] */}
      <input
        type="file"
        ref={importInputRef}
        onChange={handleImportConfig}
        accept=".json"
        className="hidden"
      />

      <main
        onDoubleClick={() => {
          if (!isWindowOpen) {
            setIsWindowOpen(true);
            playCyberBlip(720, 0.09);
          }
        }}
        data-main-maximized={windows.main_os.isMaximized}
        className={`cyber-desktop-surface relative flex-1 flex items-center justify-center p-1.5 sm:p-3 md:p-3 lg:p-5 pb-[56px] sm:pb-[60px] overflow-hidden select-none ${
          !isWindowOpen ? 'cursor-pointer' : ''
        }`}
        title={!isWindowOpen ? '바탕화면 더블클릭하여 시스템 창 복원' : undefined}
      >
        <div className="absolute inset-0 z-0 overflow-hidden pointer-events-none w-full h-full">
          {(zoneImages.background || "/assets/aistudio/1793230512950_1__1__1d7eec28.png").startsWith('data:video') || (zoneImages.background || "/assets/aistudio/1793230512950_1__1__1d7eec28.png").endsWith('.mp4') || (zoneImages.background || "/assets/aistudio/1793230512950_1__1__1d7eec28.png").endsWith('.webm') ? (
            <video
              src={zoneImages.background || "/assets/aistudio/1793230512950_1__1__1d7eec28.png"}
              className="w-full h-full object-cover object-center opacity-90 transition-all duration-500"
              muted
              autoPlay
              loop
            />
          ) : (
            <StoredImage
              src={zoneImages.background || DEFAULT_MAIN_CANVAS_IMAGE}
              alt="Background"
              className="w-full h-full object-cover object-center opacity-90 transition-all duration-500"
            />
          )}
          <div className={`absolute inset-0 transition-colors duration-500 ${
            !isWindowOpen
              ? 'bg-gradient-to-b from-transparent via-[#0a0f14]/10 to-[#0a0f14]/25'
              : 'bg-gradient-to-b from-[#0a0f14]/25 to-[#0a0f14]/45'
          }`} />
        </div>

        <div className="desktop-icon-layer absolute inset-0 z-10 pointer-events-none [&>button]:pointer-events-auto">
          <DesktopIcon id="desktop-icon-main-os" title="사이버토끼OS" defaultPosition={{x:18,y:18}} onOpen={()=>openWindow('main_os')}>
            <span className="desktop-icon-frame"><OSIcon kind="main"/></span>
          </DesktopIcon>
          <DesktopIcon id="desktop-icon-settings" title="환경 설정" defaultPosition={{x:18,y:116}} onOpen={()=>openWindow('settings')}>
            <span className="desktop-icon-frame"><OSIcon kind="settings"/></span>
          </DesktopIcon>
        </div>

        <div
          ref={mainOsWindowRef}
          onMouseDown={() => {
            bringToFront('main_os');
          }}
          onTouchStart={() => {
            bringToFront('main_os');
          }}
          style={{
            ...mainOsWindowStyle,
            width: windows.main_os.isMaximized ? undefined : windows.main_os.size.width,
            height: windows.main_os.isMaximized ? undefined : windows.main_os.size.height,
            maxWidth: windows.main_os.isMaximized ? 'calc(100vw - 12px)' : 'var(--main-os-max-width, calc(100vw - 12px))',
            maxHeight: 'calc(100dvh - 66px)',
            resize: 'none',
            overflow: 'visible',
          }}
          className={`main-os-window relative flex flex-col transform transition-opacity duration-100 ease-out p-2 sm:p-3 md:p-3.5 rounded-2xl bg-[#090414]/95 border-2 border-[#d946ef] cyber-purple-glow ${
            isMainOsDragging ? 'transition-none select-none' : ''
          } ${
            windows.main_os.isMaximized
              ? 'w-[calc(100vw-16px)] h-[calc(100dvh-66px)]'
              : 'w-full max-w-[calc(100vw-12px)] sm:max-w-[calc(100vw-20px)] h-[calc(100dvh-68px)] sm:h-[min(720px,calc(100dvh-68px))]'
          } ${
            windows.main_os.isOpen && !windows.main_os.isMinimized
              ? 'translate-x-0 opacity-100 scale-100 pointer-events-auto'
              : '-translate-x-4 opacity-0 scale-95 pointer-events-none hidden'
          }`}
        >
          {/* HTML5 Hidden Audio Element (배경음악 재생 기능 보존) */}
          {media.url && (
            <audio
              ref={audioRef}
              src={media.url}
              onTimeUpdate={() => {
                if (audioRef.current) {
                  setCurrentTime(Math.floor(audioRef.current.currentTime));
                  if (audioRef.current.duration) {
                    setDuration(Math.floor(audioRef.current.duration));
                  }
                }
              }}
              onError={() => {setIsPlaying(false); showBackupToast('오디오를 읽지 못했어요. 로컬 파일을 다시 선택해 주세요.');}}
              onEnded={handleNextTrack}
            />
          )}

          {/* 외곽 SF HUD 프레임 장식 (회로 패턴, 모서리 기하학 브래킷, 벚꽃 장식) */}
          <div className="pointer-events-none absolute inset-0 rounded-2xl overflow-visible z-30">
            {/* 상단 네온 단차(Stepped) 회로 라인 */}
            <div className="absolute -top-[3px] left-12 right-12 h-[6px] flex items-center justify-between">
              <div className="w-1/4 h-[3px] bg-gradient-to-r from-[#f472b6] via-[#ffffff] to-[#d946ef] shadow-[0_0_12px_#f472b6]" />
              <div className="w-1/5 h-[2px] bg-[#00f3ff] shadow-[0_0_10px_#00f3ff]" />
              <div className="w-1/4 h-[3px] bg-gradient-to-r from-[#a855f7] via-[#f472b6] to-[#00f3ff] shadow-[0_0_12px_#d946ef]" />
            </div>

            {/* 좌측 상단 기하학 회로 코너 장식 */}
            <svg
              viewBox="0 0 90 90"
              fill="none"
              className="absolute -top-1.5 -left-1.5 w-16 h-16 sm:w-20 sm:h-20 drop-shadow-[0_0_8px_rgba(244,114,182,0.85)]"
            >
              <path
                d="M 4 56 L 4 28 L 28 4 L 68 4 L 54 18 L 24 18 L 18 24 L 18 46 Z"
                fill="#18072c"
                stroke="#f472b6"
                strokeWidth="2.5"
              />
              <polygon points="12,34 20,30 18,39" fill="#fae8ff" />
              <polygon points="32,12 40,8 38,16" fill="#00f3ff" />
              <line x1="2" y1="62" x2="2" y2="86" stroke="#00f3ff" strokeWidth="3" />
            </svg>

            {/* 우측 상단 코너 브래킷 */}
            <svg
              viewBox="0 0 80 80"
              fill="none"
              className="absolute -top-1.5 -right-1.5 w-14 h-14 sm:w-16 sm:h-16 drop-shadow-[0_0_8px_rgba(217,70,239,0.85)]"
            >
              <path
                d="M 12 4 L 56 4 L 76 24 L 76 58"
                stroke="#e879f9"
                strokeWidth="3"
                strokeLinecap="round"
              />
              <path d="M 24 9 L 52 9 L 68 25" stroke="#00f3ff" strokeWidth="1.5" />
            </svg>

            {/* 좌측 하단 코너 브래킷 + 네온 벚꽃 */}
            <NeonSakuraFlower className="absolute bottom-12 -left-3.5 w-7 h-7 sm:w-8 sm:h-8 z-30" />
            <svg
              viewBox="0 0 90 90"
              fill="none"
              className="absolute -bottom-1.5 -left-1.5 w-16 h-16 sm:w-20 sm:h-20 drop-shadow-[0_0_8px_rgba(217,70,239,0.85)]"
            >
              <path
                d="M 4 28 L 4 62 L 28 86 L 72 86 L 58 72 L 26 72 L 18 64 L 18 38 Z"
                fill="#18072c"
                stroke="#e879f9"
                strokeWidth="2.5"
              />
              <polygon points="16,58 26,62 20,68" fill="#f472b6" />
            </svg>

            {/* 하단 중앙~우측 HUD 네온 라인 및 사선 스트라이프 */}
            <div className="absolute -bottom-[3px] left-20 right-20 h-[6px] flex items-center justify-between">
              <div className="w-1/3 h-[3px] bg-gradient-to-r from-[#d946ef] via-[#fae8ff] to-[#a855f7] shadow-[0_0_12px_#e879f9]" />
              <div className="w-1/4 h-[2px] bg-[#00f3ff] shadow-[0_0_10px_#00f3ff]" />
              <div className="hidden sm:flex items-center gap-1 pr-6">
                {[0, 1, 2, 3, 4, 5].map((i) => (
                  <span
                    key={i}
                    className="w-2.5 h-2 bg-[#e879f9] -skew-x-[28deg] shadow-[0_0_6px_#e879f9]"
                  />
                ))}
              </div>
            </div>
          </div>

          {/* 상단 윈도우 스타일 타이틀바 (OMNIS_CORE // 대시보드 + 기존 창 제어 기능 유지) */}
          <div className="relative w-full shrink-0 select-none z-20 mb-1.5 sm:mb-2">
            <div
              onPointerDown={mainOsTitleBarProps.onPointerDown}
              onMouseDown={mainOsTitleBarProps.onMouseDown}
              onTouchStart={mainOsTitleBarProps.onTouchStart}
              onDoubleClick={mainOsTitleBarProps.onDoubleClick}
              style={mainOsTitleBarProps.style}
              title={mainOsTitleBarProps.title}
              data-frame="dashboard"
              className={`main-os-titlebar cyber-dashboard-titlebar w-full h-[36px] sm:h-[40px] bg-[#0e0720]/90 border border-[#a855f7]/60 rounded-lg flex items-center justify-between px-3 sm:px-4 relative overflow-hidden shadow-[inset_0_0_15px_rgba(168,85,247,0.2)] ${mainOsTitleBarProps.className}`}
            >
              {/* 좌측 타이틀: 시안 네온 도트 + OMNIS_CORE // 대시보드 */}
              <div className="flex items-center gap-2.5 pl-3 sm:pl-4 min-w-0">
                <CyberFrameMark kind="dashboard" className="cyber-dashboard-mark" />
                <span className="text-xs sm:text-sm md:text-[15px] font-mono font-extrabold text-[#00f3ff] cyber-text-cyan-glow tracking-wider truncate">
                  OMNIS_CORE // 대시보드
                  <span className="cyber-dashboard-subtitle">MAIN PANEL · 나의 작업 공간</span>
                </span>
              </div>

              <span className="text-[9px] text-cyan-300/70 shrink-0 ml-auto mr-3" title="편의성·시작 영상 업데이트">{BUILD_LABEL}</span>

              {/* 우측 기존 윈도우 컨트롤 버튼 (비율 고정 / 핀 고정 / 최소화 / 최대화 / 닫기) */}
              <div className="main-os-controls relative z-[48] flex items-center gap-1.5 sm:gap-2.5 shrink-0" data-no-drag="true">
                <button
                  type="button"
                  onMouseDown={(e) => e.stopPropagation()}
                  onClick={(e) => {
                    e.stopPropagation();
                    toggleAspectRatioLock('main_os');
                    playCyberBlip(600, 0.08);
                  }}
                  title={windows.main_os.isAspectRatioLocked ? '비율 고정 해제' : '비율 고정'}
                  className={`w-6 h-6 sm:w-7 sm:h-7 border rounded-md flex items-center justify-center transition-all cursor-pointer ${
                    windows.main_os.isAspectRatioLocked
                      ? 'bg-[#00f3ff]/25 text-[#00f3ff] border-[#00f3ff] shadow-[0_0_10px_rgba(0,243,255,0.5)]'
                      : 'bg-[#0a121e]/90 hover:bg-[#112236] border-[#00f3ff]/40 text-[#00f3ff]'
                  }`}
                >
                  <Maximize className="w-3 h-3 sm:w-3.5 sm:h-3.5" />
                </button>
                <button
                  type="button"
                  onMouseDown={(e) => e.stopPropagation()}
                  onClick={(e) => {
                    e.stopPropagation();
                    togglePinWindow('main_os');
                    playCyberBlip(400, 0.08);
                  }}
                  title={windows.main_os.isPinned ? '화면 중앙 고정됨' : '화면 위치 고정'}
                  className={`w-6 h-6 sm:w-7 sm:h-7 border rounded-md flex items-center justify-center transition-all cursor-pointer ${
                    windows.main_os.isPinned
                      ? 'bg-[#00f3ff] text-[#090414] border-[#00f3ff] shadow-[0_0_14px_rgba(0,243,255,0.85)]'
                      : 'bg-[#0a121e]/90 hover:bg-[#112236] border-[#00f3ff]/40 text-[#00f3ff]'
                  }`}
                >
                  <Pin className={`w-3 h-3 sm:w-3.5 sm:h-3.5 ${windows.main_os.isPinned ? 'fill-current' : ''}`} />
                </button>
                <button
                  type="button"
                  onMouseDown={(e) => e.stopPropagation()}
                  onClick={(e) => {
                    e.stopPropagation();
                    minimizeWindow('main_os');
                    playCyberBlip(320, 0.08);
                  }}
                  title="창 최소화"
                  className="text-[#f5d0fe] hover:text-[#00f3ff] p-1 cursor-pointer transition-colors"
                >
                  <Minus className="w-3.5 h-3.5 sm:w-4 sm:h-4" />
                </button>
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    toggleMaximizeWindow('main_os');
                    playCyberBlip(550, 0.08);
                  }}
                  title={windows.main_os.isMaximized ? '창 크기 복원' : '창 최대화'}
                  className="text-[#f5d0fe] hover:text-[#00f3ff] p-1 cursor-pointer transition-colors"
                >
                  <Square className="w-3 h-3 sm:w-3.5 sm:h-3.5" />
                </button>
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    closeWindow('main_os');
                    playCyberBlip(280, 0.1);
                  }}
                  title="창 닫기"
                  className="text-[#f5d0fe] hover:text-[#ff4da6] p-1 cursor-pointer transition-colors"
                >
                  <X className="w-3.5 h-3.5 sm:w-4 sm:h-4" />
                </button>
              </div>
            </div>

            {/* 우측 상단 컨트롤 바 하단 네온 이퀄라이저 바 장식 (시안 반영) */}
            <div className="hidden sm:flex flex-col items-end pr-2 pt-1 pointer-events-none">
              <div className="flex items-end gap-[2px] h-3">
                {[35, 65, 40, 85, 50, 75, 100, 55, 40, 80, 60, 35, 90, 50, 95, 45].map((h, i) => (
                  <span
                    key={i}
                    style={{ height: `${h}%` }}
                    className={`w-[2.5px] rounded-t-xs ${
                      i % 3 === 0
                        ? 'bg-[#00f3ff] shadow-[0_0_5px_#00f3ff]'
                        : 'bg-[#e879f9] shadow-[0_0_5px_#d946ef]'
                    } ${isPlaying ? 'animate-pulse' : ''}`}
                  />
                ))}
              </div>
              <div className="w-24 h-[2px] bg-gradient-to-r from-[#00f3ff] via-[#f472b6] to-[#d946ef] shadow-[0_0_8px_#e879f9]" />
            </div>
          </div>

          {/* 메인 대시보드 3단 본문: [왼쪽: OMNIS_CORE 패널] + [중앙: 시리아나 메인 일러스트] + [오른쪽: 6개 세로 폴더 아이콘] */}
          <div className="main-os-body relative flex-1 min-h-0 flex flex-row items-stretch gap-2 sm:gap-3 md:gap-3.5 overflow-visible px-1 pb-1">
            {/* 1. 왼쪽: OMNIS_CORE 시스템 패널 (장식용 HUD 패널) */}
            <aside className="w-[116px] sm:w-[185px] md:w-[220px] lg:w-[250px] xl:w-[270px] shrink-0 h-full relative flex flex-col">
              <div className="relative flex-1 w-full h-full bg-[#0d061a]/95 border-2 border-[#e879f9] cyber-panel-chamfer shadow-[0_0_22px_rgba(217,70,239,0.35),inset_0_0_24px_rgba(168,85,247,0.22)] flex flex-col items-center justify-between py-3 sm:py-5 px-2 sm:px-4 overflow-hidden">
                {/* 내부 이중 네온 챔퍼 테두리 장식 */}
                <div className="pointer-events-none absolute inset-1.5 border border-[#a855f7]/45 cyber-panel-chamfer" />

                {/* 상단 시안/퍼플 기하학 회로 헤더 장식 (지그재그 심장박동 파형 흐름 애니메이션 적용) */}
                <div className="w-full flex flex-col items-center gap-1 z-10">
                  <svg viewBox="0 0 180 18" fill="none" className="w-4/5 h-3.5 sm:h-4 overflow-visible">
                    {/* 기본 베이스 라인 (모양과 색상 유지) */}
                    <path
                      d="M 6 12 L 26 4 H 72 L 80 12 H 124 L 132 6 H 174"
                      stroke="#00f3ff"
                      strokeWidth="2"
                      strokeOpacity="0.45"
                      strokeLinecap="round"
                    />
                    {/* 심전도(ECG) 모니터처럼 왼쪽에서 오른쪽으로 흐르는 네온 펄스 오버레이 */}
                    <path
                      d="M 6 12 L 26 4 H 72 L 80 12 H 124 L 132 6 H 174"
                      stroke="#ffffff"
                      strokeWidth="2.4"
                      strokeLinecap="round"
                      className="cyber-zigzag-pulse pointer-events-none"
                      filter="drop-shadow(0 0 4px #00f3ff) drop-shadow(0 0 8px #00f3ff)"
                    />
                    <polygon points="16,14 48,14 54,8 22,8" fill="#e879f9" />
                    <polygon points="84,14 114,14 118,9 88,9" fill="#a855f7" />
                  </svg>
                </div>

                {/* OMNIS_CORE / SYSTEM ONLINE 문구 */}
                <div className="text-center z-10 space-y-0.5 sm:space-y-1 my-0.5">
                  <div className="text-[11px] sm:text-sm md:text-base lg:text-[17px] font-mono font-extrabold tracking-[0.12em] text-[#fae8ff] cyber-text-pink-glow">
                    OMNIS_CORE
                  </div>
                  <div className="text-[9px] sm:text-xs md:text-sm lg:text-[15px] font-mono font-extrabold tracking-[0.1em] text-[#f5d0fe] cyber-text-pink-glow">
                    SYSTEM ONLINE
                  </div>
                </div>

                {/* 심전도(ECG) 형태의 네온 파형 장식 */}
                <div className="w-full px-1 sm:px-2 z-10">
                  <NeonEcgWaveform className="w-full h-7 sm:h-10 md:h-12" />
                </div>

                {/* 중앙 네온 토끼 로고 & 원형 사이버펑크 HUD 타겟 링 */}
                <div className="relative flex items-center justify-center z-10 my-0.5">
                  <NeonBunnyHudCenter className="w-24 h-24 sm:w-36 sm:h-36 md:w-44 md:h-44 lg:w-48 lg:h-48" />
                </div>

                {/* 하단 사선 스트라이프 바 & HUD 브래킷 장식 (순차 점등 게이지 애니메이션 적용) */}
                <div className="w-full flex flex-col items-center gap-2 z-10">
                  <div className="flex items-center justify-center gap-1 sm:gap-1.5 w-4/5">
                    {[0, 1, 2, 3, 4, 5, 6, 7, 8].map((idx) => (
                      <span
                        key={idx}
                        className={`flex-1 h-2.5 sm:h-3.5 bg-gradient-to-b from-[#f472b6] to-[#c026d3] -skew-x-[25deg] shadow-[0_0_8px_rgba(244,114,182,0.65)] cyber-gauge-${idx}`}
                      />
                    ))}
                  </div>
                  <svg viewBox="0 0 180 14" fill="none" className="w-4/5 h-2.5 sm:h-3">
                    <path
                      d="M 8 4 L 68 4 L 76 10 H 104 L 112 4 L 172 4"
                      stroke="#d946ef"
                      strokeWidth="1.8"
                      strokeLinecap="round"
                    />
                  </svg>
                </div>
              </div>
            </aside>

            {/* 2. 중앙: 시리아나 메인 일러스트 (기존 이미지 리소스 그대로 사용, 원본 변형 금지, 넓은 영역 확보) */}
            <section className="main-os-canvas relative flex-1 min-w-0 h-full flex flex-col">
              <div className="relative w-full h-full bg-[#070410] border-2 border-[#e879f9] cyber-canvas-chamfer shadow-[0_0_25px_rgba(217,70,239,0.35)] overflow-hidden">
                {mainDisplayImage.startsWith('data:video') ||
                mainDisplayImage.endsWith('.mp4') ||
                mainDisplayImage.endsWith('.webm') ? (
                  <video
                    src={mainDisplayImage}
                    className="w-full h-full object-cover object-center block"
                    muted
                    autoPlay
                    loop
                    playsInline
                  />
                ) : (
                  <StoredImage
                    src={mainDisplayImage}
                    alt="Siriana Main Illustration"
                    className="relative w-full h-full object-cover object-center block z-10"
                  />
                )}

                <button
                  onClick={() => triggerZoneUpload('main')}
                  className="absolute top-2 right-2 p-1.5 bg-[#140824]/80 border border-[#e879f9]/50 rounded text-[#e879f9] hover:bg-[#35213f] hover:border-[#e879f9] z-20"
                  title="이미지 변경"
                >
                  <Upload size={14} />
                </button>


                {/* 중앙 프레임 내부 모서리 HUD 회로 장식 (좌상단 시안 회로, 우상/좌하/우하 핑크 브래킷) */}
                <svg
                  viewBox="0 0 140 80"
                  fill="none"
                  className="pointer-events-none absolute top-1.5 left-1.5 w-24 sm:w-32 h-14 sm:h-18 drop-shadow-[0_0_8px_#00f3ff]"
                >
                  <path
                    d="M 4 56 V 22 L 24 4 H 95"
                    stroke="#00f3ff"
                    strokeWidth="3"
                    strokeLinecap="round"
                  />
                  <circle cx="95" cy="4" r="2.5" fill="#00f3ff" />
                  <circle cx="106" cy="4" r="2" fill="#00f3ff" />
                  <circle cx="4" cy="65" r="2" fill="#00f3ff" />
                </svg>

                <svg
                  viewBox="0 0 80 80"
                  fill="none"
                  className="pointer-events-none absolute top-1.5 right-1.5 w-14 sm:w-16 h-14 sm:h-16 drop-shadow-[0_0_8px_#f472b6]"
                >
                  <path
                    d="M 24 4 H 56 L 76 24 V 52"
                    stroke="#f472b6"
                    strokeWidth="2.8"
                    strokeLinecap="round"
                  />
                </svg>

                <svg
                  viewBox="0 0 80 80"
                  fill="none"
                  className="pointer-events-none absolute bottom-1.5 left-1.5 w-14 sm:w-16 h-14 sm:h-16 drop-shadow-[0_0_8px_#f472b6]"
                >
                  <path
                    d="M 4 28 V 56 L 24 76 H 52"
                    stroke="#f472b6"
                    strokeWidth="2.8"
                    strokeLinecap="round"
                  />
                </svg>

                <svg
                  viewBox="0 0 80 80"
                  fill="none"
                  className="pointer-events-none absolute bottom-1.5 right-1.5 w-14 sm:w-16 h-14 sm:h-16 drop-shadow-[0_0_8px_#00f3ff]"
                >
                  <path
                    d="M 76 28 V 56 L 56 76 H 28"
                    stroke="#f472b6"
                    strokeWidth="2.8"
                    strokeLinecap="round"
                  />
                  <path d="M 68 20 V 48 L 48 68" stroke="#00f3ff" strokeWidth="1.8" />
                </svg>
              </div>
            </section>

            {/* 3. 오른쪽: 창작 AI, 편의성, 서브보드, 아카이브 바로가기 */}
            <aside className="w-[72px] sm:w-[80px] shrink-0 h-full flex flex-col items-center justify-between relative z-20">
              <div style={{'--dock-icon-count': resolvedDashboardFolders.length} as React.CSSProperties} className="os-right-dock-list w-full flex-1 min-h-0 bg-[#0d061a]/90 border-2 border-[#d946ef]/85 rounded-2xl py-2.5 px-2 shadow-[0_0_20px_rgba(217,70,239,0.32),inset_0_0_16px_rgba(168,85,247,0.2)] flex flex-col items-center justify-center gap-3">
                {resolvedDashboardFolders.map((slot) => {
                  const folder = slot.folder;
                  const isEditing = editingFolderId === folder.id && editingFolderSource === 'dock';
                  const isTooltipVisible = activeFolderTooltip === slot.slotKey;
                  const isCreativeAi = slot.slotKey === 'slot-gallery';
                  const isConvenience = slot.slotKey === 'slot-convenience';

                  return (
                    <div
                      key={slot.slotKey}
                      className="os-right-dock-slot relative w-full aspect-square shrink-0 flex items-center justify-center group"
                    >
                      <button
                        type="button"
                        aria-label={isCreativeAi ? '창작 AI' : slot.displayLabel}
                        title={`${isCreativeAi ? '창작 AI' : slot.displayLabel} (클릭하여 열기 / 우클릭 속성 변경)`}
                        onMouseEnter={() => setActiveFolderTooltip(slot.slotKey)}
                        onMouseLeave={() => {
                          if (activeFolderTooltip === slot.slotKey) {
                            setActiveFolderTooltip(null);
                          }
                        }}
                        onTouchStart={() => {
                          isFolderLongPressedRef.current = false;
                          if (folderLongPressTimerRef.current) {
                            clearTimeout(folderLongPressTimerRef.current);
                          }
                          folderLongPressTimerRef.current = setTimeout(() => {
                            isFolderLongPressedRef.current = true;
                            setActiveFolderTooltip(slot.slotKey);
                            playCyberBlip(640, 0.05);
                          }, 380);
                        }}
                        onTouchEnd={(e) => {
                          if (folderLongPressTimerRef.current) {
                            clearTimeout(folderLongPressTimerRef.current);
                            folderLongPressTimerRef.current = null;
                          }
                          if (isFolderLongPressedRef.current) {
                            e.preventDefault();
                            setTimeout(() => {
                              setActiveFolderTooltip((prev) =>
                                prev === slot.slotKey ? null : prev
                              );
                            }, 1400);
                          }
                        }}
                        onClick={() => {
                          if (isCreativeAi) {
                            openWindow('creative_ai');
                            playCyberBlip(760, 0.08);
                            return;
                          }
                          if (isConvenience) {
                            openWindow('convenience');
                            playCyberBlip();
                            return;
                          }
                          if (isEditing || isFolderLongPressedRef.current) {
                            isFolderLongPressedRef.current = false;
                            return;
                          }
                          if (!folders.some((f) => f.id === folder.id)) {
                            setFolders((prev) => [...prev, folder]);
                          }
                          setCurrentFolderId(folder.id);
                          setActiveFolder(folder.name);
                          openWindow(folder.id);
                          playCyberBlip(720, 0.08);
                        }}
                        onContextMenu={(e) => {
                          e.preventDefault();
                          e.stopPropagation();
                          if (isConvenience || isCreativeAi) return;
                          if (!folders.some((f) => f.id === folder.id)) {
                            setFolders((prev) => [...prev, folder]);
                          }
                          openFolderContextMenu(folder, e.clientX, e.clientY);
                        }}
                        className="os-right-dock-button w-full h-full shrink-0 aspect-square rounded-xl bg-[#130826]/90 hover:bg-[#240d42] border border-[#e879f9]/80 hover:border-[#00f3ff] shadow-[0_0_12px_rgba(217,70,239,0.35),inset_0_0_10px_rgba(217,70,239,0.2)] hover:shadow-[0_0_18px_rgba(0,243,255,0.65),inset_0_0_12px_rgba(244,114,182,0.4)] flex items-center justify-center transition-all duration-200 cursor-pointer active:scale-95 overflow-hidden"
                      >
                        <OSIcon fill
                          kind={isCreativeAi ? 'creative_ai' : isConvenience ? 'convenience' : slot.iconKind}
                          className="w-full h-full shrink-0 aspect-square flex items-center justify-center transition-transform duration-200 group-hover:scale-105"
                        />
                      </button>

                      {/* 마우스 오버(Hover) 또는 길게 누르기(Long-press) 시 폴더 이름 표시 툴팁 */}
                      {!isEditing && (
                        <div
                          className={`pointer-events-none absolute right-[calc(100%+10px)] top-1/2 -translate-y-1/2 z-50 px-3 py-1.5 rounded-lg bg-[#120624]/95 border border-[#00f3ff] text-[#fae8ff] font-mono text-xs font-extrabold tracking-wider whitespace-nowrap shadow-[0_0_18px_rgba(0,243,255,0.55),0_0_10px_rgba(217,70,239,0.5)] transition-all duration-150 flex items-center gap-1.5 ${
                            isTooltipVisible
                              ? 'opacity-100 translate-x-0 scale-100'
                              : 'opacity-0 translate-x-2 scale-95 group-hover:opacity-100 group-hover:translate-x-0 group-hover:scale-100'
                          }`}
                        >
                          <span className="w-1.5 h-1.5 rounded-full bg-[#00f3ff] shadow-[0_0_6px_#00f3ff]" />
                          <span>{isCreativeAi ? '창작 AI' : slot.displayLabel}</span>
                        </div>
                      )}

                      {/* 우클릭 메뉴에서 '이름 변경' 선택 시 인라인 팝오버 입력창 */}
                      {isEditing && (
                        <div
                          onClick={(e) => e.stopPropagation()}
                          className="absolute right-[calc(100%+10px)] top-1/2 -translate-y-1/2 z-50 bg-[#120624] border-2 border-[#00f3ff] rounded-lg p-1.5 shadow-[0_0_20px_rgba(0,243,255,0.5)] w-36"
                        >
                          <input
                            type="text"
                            autoFocus
                            value={editingFolderName}
                            onChange={(e) => setEditingFolderName(e.target.value)}
                            onKeyDown={(e) => {
                              if (e.nativeEvent.isComposing) return;
                              if (e.key === 'Enter') {
                                e.preventDefault();
                                saveEditingFolder();
                              } else if (e.key === 'Escape') {
                                setEditingFolderId(null);
                              }
                            }}
                            onBlur={() => saveEditingFolder()}
                            className="w-full text-xs font-mono font-bold text-[#00f3ff] text-center bg-[#090314] border border-[#d946ef] rounded px-1.5 py-1 focus:outline-none"
                          />
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>

              {/* 우측 하단 네온 토끼 엠블럼 & 벚꽃 장식 (시안 동일 배치) */}
              <div className="relative pt-1.5 pb-0.5 flex items-center justify-center shrink-0 pointer-events-none">
                <NeonSakuraFlower className="absolute -left-3.5 bottom-0 w-6 h-6 sm:w-7 sm:h-7 z-20" />
                <NeonMiniBunnyCorner className="w-10 h-10 sm:w-12 sm:h-12 md:w-14 md:h-14" />
              </div>
            </aside>
          </div>

          {!windows.main_os.isPinned && mainOsResizeHandles}
        </div>

        {/* Cyber Rabbit OS Settings Modal (멀티 윈도우 지원) */}
        <CyberRabbitSettingsModal
          isOpen={windows.settings.isOpen}
          isFocused={isWindowFocused('settings')}
          onClose={() => {
            closeWindow('settings');
            setSettingsNotice(null);
          }}
          windowRef={settingsWindowRef}
          titleBarProps={settingsTitleBarProps}
          windowStyle={settingsWindowStyle}
          resizeHandles={!windows.settings.isPinned && settingsResizeHandles}
          playCyberBlip={playCyberBlip}
          folders={folders}
          backupBusy={backupBusy}
          handleExportFolders={handleExportFolders}
          folderImportInputRef={folderImportInputRef}
          handleImportFolders={handleImportFolders}
          mainDisplayImage={mainDisplayImage}
          zoneImages={zoneImages}
          triggerZoneUpload={triggerZoneUpload}
          clearZoneImage={clearZoneImage}
          settingsNotice={settingsNotice}
          isMaximized={windows.settings.isMaximized}
          isPinned={windows.settings.isPinned}
          isAspectRatioLocked={windows.settings.isAspectRatioLocked}
          toggleAspectRatioLock={() => toggleAspectRatioLock('settings')}
          togglePinWindow={() => togglePinWindow('settings')}
          minimizeWindow={() => minimizeWindow('settings')}
          toggleMaximizeWindow={() => toggleMaximizeWindow('settings')}
          bringToFront={() => bringToFront('settings')}
          openFolder={(id) => openWindow(id)}
        />
        {windows.convenience?.isOpen && (
          <ConvenienceWindow
            onOpenShortcut={openConvenienceShortcut}
            createBackupBlob={createGoogleDriveBackupBlob}
            onRestoreBlob={restoreBackupFile}
          />
        )}
        {windows.creative_ai?.isOpen && <CreativeAiWindow />}
        {/* 다중 창(Multi-Window) 동시 렌더링: openWindows 배열을 순회하며 각 폴더/아카이브 창을 독립적으로 표시 */}
        {openWindows
          .filter(
            (winId) =>
              winId !== 'main_os' && winId !== 'settings' && winId !== 'image_viewer' && winId !== 'convenience' && winId !== 'creative_ai'
          )
          .map((winId) => {
            const matchedFolder =
              folders.find((f) => f.id === winId) ||
              (winId === 'lore_archive'
                ? {
                    id: 'lore_archive',
                    name: 'LORE_ARCHIVE',
                    category: '인물',
                    type: 'archive' as FolderType,
                  }
                : null);

            if (!matchedFolder) return null;

            return (
              <FolderWindowModal
                key={winId}
                windowId={winId}
                folder={matchedFolder}
                editingFolderId={editingFolderSource === 'window' ? editingFolderId : null}
                editingFolderName={editingFolderName}
                onStartEditingFolder={folder => startEditingFolder(folder, 'window')}
                onChangeEditingFolderName={setEditingFolderName}
                onSaveEditingFolder={saveEditingFolder}
                onChangeFolderType={handleChangeFolderType}
                onTriggerMediaAdd={() => {}}
                folders={folders}
                bookmarks={bookmarks}
                onAddBookmark={handleAddBookmark}
                onDeleteBookmark={handleDeleteBookmark}
                onAddLore={handleAddLore}
                mediaDashboardState={mediaDashboardState}
                onUpdateMediaDashboard={(updater) =>
                  setMediaDashboardState((prev) => updater(prev))
                }
                tracks={tracks}
                currentTrackIndex={currentTrackIndex}
                isPlaying={isPlaying}
                volume={volume}
                isMuted={isMuted}
                currentTime={currentTime}
                onTogglePlay={handleTogglePlay}
                onPrevTrack={handlePrevTrack}
                onNextTrack={handleNextTrack}
                onSelectTrack={(idx: number) => {
                  setCurrentTrackIndex(idx);
                  setCurrentTime(0);
                  setIsPlaying(true);
                }}
                onOpenSettings={() => setShowSettings(true)}
                bannerImageUrl={
                  zoneImages.banner ||
                  '/assets/aistudio/1793230512950_1__1__1d7eec28.png'
                }
                characterImageUrl={
                  zoneImages.cardMain ||
                  zoneImages.main ||
                  zoneImages.background ||
                  (galleryImages.length > 0 ? galleryImages[0].url : null)
                }
                onUpdateCharacterImage={(dataUrl) => {
                  setZoneImages((prev) => ({ ...prev, cardMain: dataUrl }));
                }}
                onSeek={(sec: number) => {
                  setCurrentTime(sec);
                  if (audioRef.current && currentTrack.url) {
                    audioRef.current.currentTime = sec;
                  }
                }}
                onVolumeChange={(vol: number) => {
                  setVolume(vol);
                  if (vol > 0) setIsMuted(false);
                }}
                onToggleMute={() => setIsMuted(!isMuted)}
                onAddTracks={handleAddTracks}
                onAddMediaFiles={handleAddMediaFiles}
                onDeleteMediaSlide={handleDeleteMediaSlide}
                onPlaySound={playCyberBlip}
                autoSlideEnabled={autoSlideEnabled}
                onToggleAutoSlide={() => setAutoSlideEnabled(!autoSlideEnabled)}
                slideInterval={slideInterval}
                onSelectSlideInterval={(sec: number) => setSlideInterval(sec)}
                mediaSlides={mediaSlides}
              />
            );
          })}

        <input
          type="file"
          ref={mediaAddFileInputRef}
          onChange={(e) => {
            if (e.target.files && e.target.files.length > 0) {
              handleAddMediaFiles(e.target.files);
            }
          }}
          multiple
          accept="image/*"
          className="hidden"
        />

      </main>

      {/* 사진첩 전용 사이버 메카닉 이미지 뷰어 모달 */}
      <MechanicalImageViewerModal onPlaySound={playCyberBlip} />

      {/* Alt + Tab PC 스타일 창 전환 HUD */}
      {altTabState && altTabState.order.length > 0 && (
        <div
          className="fixed inset-0 z-[130] flex items-center justify-center bg-black/50 backdrop-blur-sm p-4"
          role="dialog"
          aria-modal="true"
          aria-label="창 전환"
          onClick={() => setAltTabState(null)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-2xl rounded-xl border border-[#b16be0] bg-[#11091c]/95 p-4 shadow-[0_0_36px_rgba(177,107,224,0.45)]"
          >
            <div className="mb-3 flex items-center justify-between border-b border-[#b085cd33] pb-2 text-xs font-mono text-[#e5a2ff]">
              <span className="font-bold tracking-wider">WINDOW SWITCHER // ALT + TAB</span>
              <span className="text-[10px] text-[#80e5ee]">Alt 해제: 전환 · Esc: 취소</span>
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-2.5">
              {altTabState.order.map((winId, idx) => {
                const meta = getWindowSwitchMeta(winId);
                const isSelected = idx === altTabState.index;
                const isMinimized = Boolean(windows[winId]?.isMinimized);
                return (
                  <button
                    key={winId}
                    type="button"
                    onClick={() => commitAltTabSwitch(winId)}
                    className={`flex flex-col items-center gap-2 rounded-lg border p-3 text-center transition-all cursor-pointer ${
                      isSelected
                        ? 'border-[#80e5ee] bg-[#3c1f4d] text-white shadow-[0_0_16px_rgba(128,229,238,0.4)]'
                        : 'border-[#b085cd33] bg-[#1b1027]/90 text-[#cbb4da] hover:border-[#e5a2ff]'
                    }`}
                  >
                    <span className="flex h-10 w-10 items-center justify-center">
                      <OSIcon kind={meta.icon} fill />
                    </span>
                    <span className="w-full truncate text-xs font-semibold">{meta.title}</span>
                    {isMinimized && (
                      <span className="text-[10px] font-mono text-[#80e5ee]">최소화됨</span>
                    )}
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      )}

      {/* 로컬 스토리지 & 메모리 정리 실시간 알림 토스트 */}
      <MemoryCleanupToast />

      {/* [1] 신규 폴더 생성 모달 (3가지 속성 선택기) */}
      {isCreateFolderModalOpen && (
        <div
          style={{ zIndex: 80 }}
          className="fixed inset-0 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4 select-none animate-fade-in"
          onClick={() => setIsCreateFolderModalOpen(false)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-lg bg-[#071310] border-2 border-[#00ff9d] rounded-xl shadow-[0_0_35px_rgba(0,255,157,0.3)] p-5 sm:p-6 text-emerald-200 font-mono relative overflow-hidden"
          >
            {/* 상단 사이버 바 */}
            <div className="flex items-center justify-between pb-3 mb-4 border-b border-emerald-500/30">
              <div className="flex items-center gap-2">
                <span className="w-2 h-2 rounded-full bg-[#00ff9d] animate-pulse" />
                <h3 className="text-sm sm:text-base font-bold text-[#00ff9d] tracking-wider">
                  [신규 폴더 생성 // ATTRIBUTE SELECTOR]
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setIsCreateFolderModalOpen(false)}
                className="text-emerald-500 hover:text-white p-1 cursor-pointer transition-colors"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleConfirmCreateFolder} className="space-y-4">
              <div>
                <label className="block text-xs font-bold text-emerald-300 mb-1.5">
                  폴더 명칭 (FOLDER NAME)
                </label>
                <input
                  type="text"
                  required
                  autoFocus
                  value={newFolderNameInput}
                  onChange={(e) => setNewFolderNameInput(e.target.value)}
                  placeholder="예: 아카이브 2026, 레퍼런스 보관함"
                  className="w-full bg-[#0b1c17] border border-emerald-500/50 rounded-lg px-3 py-2 text-xs font-mono text-[#00ff9d] placeholder-emerald-700 focus:outline-none focus:border-[#00ff9d] shadow-inner"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-emerald-300 mb-2">
                  폴더 전용 속성 선택 (4가지 타입)
                </label>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  {/* 1) 사진첩 */}
                  <div
                    onClick={() => setNewFolderTypeChoice('gallery')}
                    className={`p-3 rounded-lg border-2 cursor-pointer transition-all flex flex-col justify-between ${
                      newFolderTypeChoice === 'gallery'
                        ? 'bg-emerald-950/70 border-[#00ff9d] shadow-[0_0_15px_rgba(0,255,157,0.3)]'
                        : 'bg-[#091714]/80 border-emerald-900/60 hover:border-emerald-500/50'
                    }`}
                  >
                    <div className="flex items-center justify-between mb-2">
                      <div className="p-1.5 rounded bg-emerald-900/50 text-[#00ff9d]">
                        <ImageIcon className="w-4 h-4" />
                      </div>
                      <span
                        className={`w-2.5 h-2.5 rounded-full border ${
                          newFolderTypeChoice === 'gallery'
                            ? 'bg-[#00ff9d] border-[#00ff9d]'
                            : 'border-emerald-700'
                        }`}
                      />
                    </div>
                    <div>
                      <div className="text-xs font-bold text-[#00ff9d]">1. 사진첩</div>
                      <div className="text-[10px] text-emerald-400/80 mt-1 leading-snug">
                        경량 AI 자동 분류 모듈, 이미지 그리드 & 풀스크린 슬라이드 뷰포트
                      </div>
                    </div>
                  </div>

                  {/* 2) 링크 수집 */}
                  <div
                    onClick={() => setNewFolderTypeChoice('link')}
                    className={`p-3 rounded-lg border-2 cursor-pointer transition-all flex flex-col justify-between ${
                      newFolderTypeChoice === 'link'
                        ? 'bg-teal-950/70 border-teal-400 shadow-[0_0_15px_rgba(45,212,191,0.3)]'
                        : 'bg-[#091714]/80 border-emerald-900/60 hover:border-teal-500/50'
                    }`}
                  >
                    <div className="flex items-center justify-between mb-2">
                      <div className="p-1.5 rounded bg-teal-900/50 text-teal-300">
                        <Link2 className="w-4 h-4" />
                      </div>
                      <span
                        className={`w-2.5 h-2.5 rounded-full border ${
                          newFolderTypeChoice === 'link'
                            ? 'bg-teal-400 border-teal-400'
                            : 'border-emerald-700'
                        }`}
                      />
                    </div>
                    <div>
                      <div className="text-xs font-bold text-teal-300">2. 링크 수집</div>
                      <div className="text-[10px] text-teal-400/80 mt-1 leading-snug">
                        사이버 북마크, 웹 URL 태그 아카이빙 및 원클릭 바로가기 시스템
                      </div>
                    </div>
                  </div>

                  {/* 3) 미디어 대시보드 */}
                  <div
                    onClick={() => setNewFolderTypeChoice('media_dashboard')}
                    className={`p-3 rounded-lg border-2 cursor-pointer transition-all flex flex-col justify-between ${
                      newFolderTypeChoice === 'media_dashboard'
                        ? 'bg-sky-950/70 border-sky-400 shadow-[0_0_15px_rgba(56,189,248,0.3)]'
                        : 'bg-[#091714]/80 border-emerald-900/60 hover:border-sky-500/50'
                    }`}
                  >
                    <div className="flex items-center justify-between mb-2">
                      <div className="p-1.5 rounded bg-sky-900/50 text-sky-300">
                        <LayoutGrid className="w-4 h-4" />
                      </div>
                      <span
                        className={`w-2.5 h-2.5 rounded-full border ${
                          newFolderTypeChoice === 'media_dashboard'
                            ? 'bg-sky-400 border-sky-400'
                            : 'border-emerald-700'
                        }`}
                      />
                    </div>
                    <div>
                      <div className="text-xs font-bold text-sky-300">3. 미디어 대시보드</div>
                      <div className="text-[10px] text-sky-400/80 mt-1 leading-snug">
                        Zero-Scroll 4분할 (시스템 허브 + 미디어 뷰어 + 실행기 + 오디오)
                      </div>
                    </div>
                  </div>

                  {/* 4) 미분류 */}
                  <div
                    onClick={() => setNewFolderTypeChoice('unclassified')}
                    className={`p-3 rounded-lg border-2 cursor-pointer transition-all flex flex-col justify-between ${
                      newFolderTypeChoice === 'unclassified'
                        ? 'bg-amber-950/70 border-amber-400 shadow-[0_0_15px_rgba(251,191,36,0.3)]'
                        : 'bg-[#091714]/80 border-emerald-900/60 hover:border-amber-500/50'
                    }`}
                  >
                    <div className="flex items-center justify-between mb-2">
                      <div className="p-1.5 rounded bg-amber-900/50 text-amber-300">
                        <FolderOpen className="w-4 h-4" />
                      </div>
                      <span
                        className={`w-2.5 h-2.5 rounded-full border ${
                          newFolderTypeChoice === 'unclassified'
                            ? 'bg-amber-400 border-amber-400'
                            : 'border-emerald-700'
                        }`}
                      />
                    </div>
                    <div>
                      <div className="text-xs font-bold text-amber-300">4. 미분류</div>
                      <div className="text-[10px] text-amber-400/80 mt-1 leading-snug">
                        상태바 + 분류 이동 전용 심플 레이아웃 (임시 데이터 보관 및 이동)
                      </div>
                    </div>
                  </div>
                </div>
              </div>

              <div className="flex items-center justify-end gap-2 pt-3 border-t border-emerald-500/20">
                <button
                  type="button"
                  onClick={() => setIsCreateFolderModalOpen(false)}
                  className="px-3.5 py-1.5 rounded bg-transparent hover:bg-emerald-950/60 text-emerald-400 text-xs font-mono transition-colors cursor-pointer"
                >
                  취소 (CANCEL)
                </button>
                <button
                  type="submit"
                  className="px-4 py-1.5 rounded bg-[#00ff9d] hover:bg-emerald-300 text-black font-bold text-xs font-mono transition-all cursor-pointer shadow-[0_0_15px_rgba(0,255,157,0.4)] active:scale-95 flex items-center gap-1.5"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>생성 완료 (CREATE)</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* [2] 폴더 우클릭 컨텍스트 메뉴 (Context Menu) */}
      {folderContextMenu.isOpen && folderContextMenu.folder && (
        <div
          style={{
            position: 'fixed',
            left: `${folderContextMenu.x}px`,
            top: `${folderContextMenu.y}px`,
            zIndex: 90,
          }}
          className="w-56 bg-[#071310]/95 backdrop-blur-md border border-[#00ff9d] rounded-lg shadow-[0_4px_24px_rgba(0,255,157,0.3)] py-1.5 text-xs font-mono select-none animate-fade-in"
          onClick={(e) => e.stopPropagation()}
        >
          {/* 폴더 명칭 헤더 */}
          <div className="px-3 py-1 text-[10px] text-emerald-400/70 border-b border-emerald-500/20 truncate flex items-center justify-between">
            <span className="truncate">{folderContextMenu.folder.name}</span>
            <span className="text-[9px] uppercase px-1 rounded bg-emerald-950 text-[#00ff9d]">
              {folderContextMenu.folder.type || '미디어'}
            </span>
          </div>

          {/* 1) 열기 */}
          <button
            type="button"
            onClick={() => {
              if (folderContextMenu.folder) {
                setCurrentFolderId(folderContextMenu.folder.id);
                setActiveFolder(folderContextMenu.folder.name);
                openWindow(folderContextMenu.folder.id);
                playCyberBlip(720, 0.08);
              }
              setFolderContextMenu({ isOpen: false, x: 0, y: 0, folder: null });
            }}
            className="w-full flex items-center gap-2 px-3 py-1.5 hover:bg-[#122e23] text-emerald-200 hover:text-[#00ff9d] cursor-pointer text-left transition-colors"
          >
            <FolderOpen className="w-3.5 h-3.5 text-[#00ff9d]" />
            <span>폴더 열기 (OPEN)</span>
          </button>

          {/* 2) 이름 변경 */}
          <button
            type="button"
            onClick={() => {
              if (folderContextMenu.folder) {
                startEditingFolder(folderContextMenu.folder);
              }
              setFolderContextMenu({ isOpen: false, x: 0, y: 0, folder: null });
            }}
            className="w-full flex items-center gap-2 px-3 py-1.5 hover:bg-[#122e23] text-emerald-200 hover:text-[#00ff9d] cursor-pointer text-left transition-colors"
          >
            <Pencil className="w-3.5 h-3.5 text-emerald-400" />
            <span>이름 변경 (RENAME)</span>
          </button>

          {/* 3) 속성 변경 서브메뉴 헤더 */}
          <div className="px-3 py-1 text-[9px] text-[#82ff72] uppercase font-bold tracking-wider mt-1 border-t border-emerald-500/20">
            폴더 속성 지정 (4가지 타입)
          </div>

          <button
            type="button"
            onClick={() => {
              if (folderContextMenu.folder) {
                handleChangeFolderType(folderContextMenu.folder.id, 'unclassified');
              }
              setFolderContextMenu({ isOpen: false, x: 0, y: 0, folder: null });
            }}
            className={`w-full flex items-center justify-between px-3 py-1.5 hover:bg-[#122e23] cursor-pointer text-left transition-colors ${
              !folderContextMenu.folder.type || folderContextMenu.folder.type === 'unclassified'
                ? 'text-[#00ff9d] font-bold bg-[#0a1e17]'
                : 'text-emerald-200'
            }`}
          >
            <div className="flex items-center gap-2">
              <Layers className="w-3.5 h-3.5 text-[#00ff9d]" />
              <span>[미분류] 타입</span>
            </div>
            {(!folderContextMenu.folder.type ||
              folderContextMenu.folder.type === 'unclassified') && (
              <span className="w-1.5 h-1.5 rounded-full bg-[#00ff9d]" />
            )}
          </button>

          <button
            type="button"
            onClick={() => {
              if (folderContextMenu.folder) {
                handleChangeFolderType(folderContextMenu.folder.id, 'gallery');
              }
              setFolderContextMenu({ isOpen: false, x: 0, y: 0, folder: null });
            }}
            className={`w-full flex items-center justify-between px-3 py-1.5 hover:bg-[#122e23] cursor-pointer text-left transition-colors ${
              folderContextMenu.folder.type === 'gallery'
                ? 'text-[#00ff9d] font-bold bg-[#0a1e17]'
                : 'text-emerald-200'
            }`}
          >
            <div className="flex items-center gap-2">
              <ImageIcon className="w-3.5 h-3.5 text-[#00ff9d]" />
              <span>[사진첩] 타입</span>
            </div>
            {folderContextMenu.folder.type === 'gallery' && (
              <span className="w-1.5 h-1.5 rounded-full bg-[#00ff9d]" />
            )}
          </button>

          <button
            type="button"
            onClick={() => {
              if (folderContextMenu.folder) {
                handleChangeFolderType(folderContextMenu.folder.id, 'link');
              }
              setFolderContextMenu({ isOpen: false, x: 0, y: 0, folder: null });
            }}
            className={`w-full flex items-center justify-between px-3 py-1.5 hover:bg-[#122e23] cursor-pointer text-left transition-colors ${
              folderContextMenu.folder.type === 'link'
                ? 'text-teal-300 font-bold bg-[#0a1e17]'
                : 'text-emerald-200'
            }`}
          >
            <div className="flex items-center gap-2">
              <Link2 className="w-3.5 h-3.5 text-teal-300" />
              <span>[링크 수집] 타입</span>
            </div>
            {folderContextMenu.folder.type === 'link' && (
              <span className="w-1.5 h-1.5 rounded-full bg-teal-400" />
            )}
          </button>

          <button
            type="button"
            onClick={() => {
              if (folderContextMenu.folder) {
                handleChangeFolderType(folderContextMenu.folder.id, 'media_dashboard');
              }
              setFolderContextMenu({ isOpen: false, x: 0, y: 0, folder: null });
            }}
            className={`w-full flex items-center justify-between px-3 py-1.5 hover:bg-[#122e23] cursor-pointer text-left transition-colors ${
              folderContextMenu.folder.type === 'media_dashboard'
                ? 'text-sky-300 font-bold bg-[#0a1e17]'
                : 'text-emerald-200'
            }`}
          >
            <div className="flex items-center gap-2">
              <LayoutGrid className="w-3.5 h-3.5 text-sky-300" />
              <span>[미디어 대시보드]</span>
            </div>
            {folderContextMenu.folder.type === 'media_dashboard' && (
              <span className="w-1.5 h-1.5 rounded-full bg-sky-400" />
            )}
          </button>

          {/* 4) 삭제 */}
          <div className="border-t border-emerald-500/20 my-1" />
          <button
            type="button"
            onClick={() => {
              if (folderContextMenu.folder) {
                handleDeleteFolder(folderContextMenu.folder.id);
              }
              setFolderContextMenu({ isOpen: false, x: 0, y: 0, folder: null });
            }}
            className="w-full flex items-center gap-2 px-3 py-1.5 hover:bg-red-950/80 text-red-400 hover:text-white cursor-pointer text-left transition-colors"
          >
            <Trash2 className="w-3.5 h-3.5" />
            <span>폴더 삭제 (DELETE)</span>
          </button>
        </div>
      )}

      <CyberDesktopBar
        menuOpen={isStartMenuOpen}
        onMenuOpenChange={setIsStartMenuOpen}
        menuRef={startMenuRef}
        entries={sharedStartEntries}
        onPlaySound={playCyberBlip}
      />
      <CyberTargetingCursor />
    </div>
  );
}
