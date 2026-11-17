import React, { createContext, useContext, useState, useEffect, useCallback, useMemo, useRef } from 'react';
import {
  LoadedImageRecord,
  extractImageFilesFromFileList,
  extractImageFilesFromDataTransfer,
  convertFilesToImageRecords,
  normalizeLoadedImageRecord,
} from '../utils/imageFileLoader';
import {
  PhotoCategory,
  PHOTO_CATEGORY_LABELS,
  classifySingleImage,
  getLightweightMobileNet,
} from '../utils/aiImageClassifier';
import { loadAppState, saveAppState } from '../utils/idbStorage';
import { useWindowManager } from './WindowManagerContext';

export type GalleryFilterType = 'all' | PhotoCategory;

export interface AiScanProgressState {
  current: number;
  total: number;
  percent: number;
  fileName: string;
  stageText: string;
}

export interface BatchScanResult {
  processedCount: number;
  remainingCount: number;
  summary: Record<PhotoCategory, number>;
  processedItems: Array<{ name: string; categoryLabel: string; confidence: number }>;
  promptText: string;
}

interface ImageGalleryContextType {
  galleryImages: LoadedImageRecord[];
  isViewerOpen: boolean;
  selectedImage: LoadedImageRecord | null;
  activeFilter: GalleryFilterType;
  searchQuery: string;
  isLoading: boolean;
  loadingProgress: { current: number; total: number; fileName: string } | null;
  isAiScanning: boolean;
  aiScanProgress: AiScanProgressState | null;
  batchScanResult: BatchScanResult | null;
  notification: string | null;
  openViewer: () => void;
  closeViewer: () => void;
  toggleViewer: () => void;
  setSelectedImage: (img: LoadedImageRecord | null) => void;
  setActiveFilter: (filter: GalleryFilterType) => void;
  setSearchQuery: (query: string) => void;
  setNotification: (msg: string | null) => void;
  addImageRecords: (records: LoadedImageRecord[]) => void;
  replaceAllImages: (records: LoadedImageRecord[]) => void;
  updateImageCategory: (id: string, category: PhotoCategory) => void;
  removeImage: (id: string) => void;
  clearAllImages: () => void;
  loadFromFiles: (files: FileList | File[]) => Promise<LoadedImageRecord[]>;
  loadFromDataTransfer: (dataTransfer: DataTransfer) => Promise<LoadedImageRecord[]>;
  runAiAutoScan: () => Promise<void>;
  continueNextBatch: () => Promise<void>;
  dismissBatchPrompt: () => void;
}

const DEFAULT_GALLERY_IMAGES: LoadedImageRecord[] = [
  {
    id: 'IMG-DEFAULT-01',
    name: 'SERAPHINE_MECH_UNIT_01',
    originalName: 'seraphine_mech_bunny_profile.png',
    url: '/assets/aistudio/1793250877272_856726df.png',
    size: 428190,
    formattedSize: '418.2 KB',
    type: 'image/png',
    path: 'presets/characters/seraphine_mech_bunny_profile.png',
    refCategory: 'character',
    categoryLabel: PHOTO_CATEGORY_LABELS.character,
    tagText: '캐릭터 (96%)',
    palette: ['#00ff9d', '#10b981', '#064e3b', '#0a0f14'],
    createdAt: '2026. 10. 29. 오전 09:00',
    aiConfidence: 96,
    aiScanned: true,
  },
  {
    id: 'IMG-DEFAULT-02',
    name: 'OMNIS_SECTOR_07_WALLPAPER',
    originalName: 'sector_07_neon_horizon_bg.png',
    url: '/assets/aistudio/1793230512950_1__1__1d7eec28.png',
    size: 1248512,
    formattedSize: '1.19 MB',
    type: 'image/png',
    path: 'presets/backgrounds/sector_07_neon_horizon_bg.png',
    refCategory: 'background',
    categoryLabel: PHOTO_CATEGORY_LABELS.background,
    tagText: '배경 (94%)',
    palette: ['#10b981', '#047857', '#0f172a', '#34d399'],
    createdAt: '2026. 10. 29. 오전 09:05',
    aiConfidence: 94,
    aiScanned: true,
  },
];

const ImageGalleryContext = createContext<ImageGalleryContextType | undefined>(undefined);

export const ImageGalleryProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { windows, openWindow, closeWindow, toggleWindow } = useWindowManager();

  const [galleryImages, setGalleryImages] = useState<LoadedImageRecord[]>(DEFAULT_GALLERY_IMAGES);
  const [isHydrated, setIsHydrated] = useState<boolean>(false);

  const isViewerOpen = windows.image_viewer.isOpen && !windows.image_viewer.isMinimized;

  const [selectedImage, setSelectedImage] = useState<LoadedImageRecord | null>(null);
  const [activeFilter, setActiveFilter] = useState<GalleryFilterType>('all');
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [isLoading, setIsLoading] = useState<boolean>(false);
  const [loadingProgress, setLoadingProgress] = useState<{
    current: number;
    total: number;
    fileName: string;
  } | null>(null);
  const [isAiScanning, setIsAiScanning] = useState<boolean>(false);
  const [aiScanProgress, setAiScanProgress] = useState<AiScanProgressState | null>(null);
  const [batchScanResult, setBatchScanResult] = useState<BatchScanResult | null>(null);
  const [notification, setNotification] = useState<string | null>(null);

  const noticeTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const scanLock = useRef(false), scanEpoch = useRef(0);
  useEffect(() => () => {scanEpoch.current++; if (noticeTimer.current) clearTimeout(noticeTimer.current);}, []);

  // 초기 부팅 시 IndexedDB에서 사진첩 데이터 로드
  useEffect(() => {
    let mounted = true;
    let loaded = false;
    loadAppState()
      .then((saved) => {
        if (!mounted) return;
        loaded = true;
        if (saved?.galleryImages && Array.isArray(saved.galleryImages)) {
          setGalleryImages(saved.galleryImages.map(normalizeLoadedImageRecord));
        }
      })
      .catch(error => { if (mounted) setNotification(`사진첩 읽기 실패: ${error.message}`); })
      .finally(() => {
        if (mounted && loaded) setIsHydrated(true);
      });
    return () => {
      mounted = false;
    };
  }, []);

  // Persist one completed scan batch, rather than serializing the entire album per image.
  useEffect(() => {
    if (!isHydrated || isAiScanning) return;
    let enabled = true; try {enabled = localStorage.getItem('omnis_autosave') !== 'false';} catch {}
    if (!enabled) return;
    const persist = () => {void saveAppState({galleryImages});};
    const timer = window.setTimeout(persist, 300);
    window.addEventListener('pagehide', persist);
    return () => {clearTimeout(timer); window.removeEventListener('pagehide', persist);};
  }, [galleryImages, isHydrated, isAiScanning]);

  const showTempNotice = useCallback((msg: string) => {
    setNotification(msg);
    if (noticeTimer.current) clearTimeout(noticeTimer.current);
    noticeTimer.current = setTimeout(() => setNotification(null), 4500);
  }, []);

  const openViewer = useCallback(() => openWindow('image_viewer'), [openWindow]);
  const closeViewer = useCallback(() => closeWindow('image_viewer'), [closeWindow]);
  const toggleViewer = useCallback(() => toggleWindow('image_viewer'), [toggleWindow]);

  const addImageRecords = useCallback((records: LoadedImageRecord[]) => {
    if (!records || records.length === 0) return;
    setGalleryImages((prev) => [...records.map(normalizeLoadedImageRecord), ...prev]);
  }, []);

  const replaceAllImages = useCallback((records: LoadedImageRecord[]) => {
    if (!Array.isArray(records)) return;
    scanEpoch.current++;
    setGalleryImages(records.map(normalizeLoadedImageRecord));
    setSelectedImage(null);
  }, []);

  const updateImageCategory = useCallback((id: string, category: PhotoCategory) => {
    const label = PHOTO_CATEGORY_LABELS[category];
    setGalleryImages((prev) =>
      prev.map((item) =>
        item.id === id
          ? {
              ...item,
              refCategory: category,
              categoryLabel: label,
              tagText: label,
              aiScanned: true,
            }
          : item
      )
    );
    setSelectedImage((prev) =>
      prev && prev.id === id
        ? {
            ...prev,
            refCategory: category,
            categoryLabel: label,
            tagText: label,
            aiScanned: true,
          }
        : prev
    );
  }, []);

  const removeImage = useCallback((id: string) => {
    setGalleryImages((prev) => prev.filter((item) => item.id !== id));
    setSelectedImage((prev) => (prev?.id === id ? null : prev));
  }, []);

  const clearAllImages = useCallback(() => {
    scanEpoch.current++;
    setGalleryImages([]);
    setSelectedImage(null);
    showTempNotice('사진첩의 모든 이미지가 초기화되었습니다.');
  }, [showTempNotice]);

  const loadFromFiles = useCallback(
    async (files: FileList | File[]) => {
      const extracted = extractImageFilesFromFileList(files);
      if (extracted.length === 0) {
        showTempNotice('인식 가능한 이미지 파일이 없습니다.');
        return [];
      }

      setIsLoading(true);
      try {
        const records = await convertFilesToImageRecords(
          extracted,
          galleryImages.length,
          (current, total, fileName) => {
            setLoadingProgress({ current, total, fileName });
          }
        );
        addImageRecords(records);
        showTempNotice(
          `총 ${records.length}개의 이미지를 로드했습니다. 상단 [AI 자동 스캔] 버튼으로 카테고리를 자동 분류해 보세요.`
        );
        return records;
      } catch (error) {
        showTempNotice(`이미지를 불러오지 못했어요: ${error instanceof Error ? error.message : String(error)}`);
        return [];
      } finally {
        setIsLoading(false);
        setLoadingProgress(null);
      }
    },
    [galleryImages.length, addImageRecords, showTempNotice]
  );

  const loadFromDataTransfer = useCallback(
    async (dataTransfer: DataTransfer) => {
      setIsLoading(true);
      setLoadingProgress({ current: 0, total: 1, fileName: '폴더 및 파일 구조 탐색 중...' });

      try {
        const extracted = await extractImageFilesFromDataTransfer(dataTransfer);
        if (extracted.length === 0) {
          showTempNotice('드롭된 항목에서 이미지 파일을 찾지 못했습니다.');
          return [];
        }

        const records = await convertFilesToImageRecords(
          extracted,
          galleryImages.length,
          (current, total, fileName) => {
            setLoadingProgress({ current, total, fileName });
          }
        );
        addImageRecords(records);
        showTempNotice(
          `폴더/파일 스캔 완료: ${records.length}개의 이미지가 등록되었습니다. [AI 자동 스캔]을 눌러 분류할 수 있습니다.`
        );
        return records;
      } catch (error) {
        showTempNotice(`이미지를 불러오지 못했어요: ${error instanceof Error ? error.message : String(error)}`);
        return [];
      } finally {
        setIsLoading(false);
        setLoadingProgress(null);
      }
    },
    [galleryImages.length, addImageRecords, showTempNotice]
  );

  /**
   * 경량 AI 자동 스캔 모듈 (20개 단위 배치 처리 + 미분류 우선 필터링)
   * 규칙:
   * 1. 이미 분류됨 상태인 항목은 건너뛰고, 아직 분류가 안 묻어 있는(미분류) 항목만 골라서 처리
   * 2. 이번 회차에 20개씩 처리 후 결과를 정리
   * 3. '다음 20개를 이어서 진행할까요?' 프롬프트 제공 및 '계속해' 연동
   */
  const runAiAutoScan = useCallback(async () => {
    if (scanLock.current) return;
    if (galleryImages.length === 0) {
      showTempNotice('스캔할 이미지가 사진첩에 없습니다. 먼저 사진이나 폴더를 추가해 주세요.');
      return;
    }

    // 규칙 1: 이미 분류됨 상태인 항목은 건너뛰고, 아직 분류가 안 묻어 있는(미분류) 항목만 골라서 처리
    const unclassifiedIndices: number[] = [];
    galleryImages.forEach((img, idx) => {
      const isUnclassified = !img.aiScanned || img.refCategory === 'unclassified' || !img.refCategory;
      if (isUnclassified) {
        unclassifiedIndices.push(idx);
      }
    });

    if (unclassifiedIndices.length === 0) {
      showTempNotice('모든 이미지가 이미 분류 완료된 상태입니다. (미분류 항목 없음)');
      setBatchScanResult(null);
      return;
    }

    // 규칙 2: 20개 단위 배치 추출
    const BATCH_SIZE = 20;
    const currentBatchIndices = unclassifiedIndices.slice(0, BATCH_SIZE);
    const remainingCount = unclassifiedIndices.length - currentBatchIndices.length;

    scanLock.current = true;
    const epoch = scanEpoch.current;
    setIsAiScanning(true);
    setBatchScanResult(null);
    const total = currentBatchIndices.length;

    setAiScanProgress({
      current: 0,
      total,
      percent: 3,
      fileName: 'CDN 경량 AI 비전 모델(MobileNetV2) 초기화 중...',
      stageText: `BATCH PROCESSING [0/${total}] (미분류 우선 선별)`,
    });

    try {
      // CDN 모델 워밍업 시도
      await getLightweightMobileNet();
      if (epoch !== scanEpoch.current) return;

      const updatedList: LoadedImageRecord[] = [...galleryImages];
      const summaryCounts: Record<PhotoCategory, number> = {
        character: 0,
        background: 0,
        screenshot: 0,
        unclassified: 0,
      };
      const processedDetails: Array<{ name: string; categoryLabel: string; confidence: number }> = [];

      for (let step = 0; step < total; step++) {
        const itemIdx = currentBatchIndices[step];
        const target = updatedList[itemIdx];
        const pct = Math.max(5, Math.min(99, Math.round(((step + 0.4) / total) * 100)));

        setAiScanProgress({
          current: step + 1,
          total,
          percent: pct,
          fileName: target.originalName || target.name,
          stageText: `ANALYZING UNCLASSIFIED [${step + 1}/${total}]`,
        });

        // UI 프로그레스 바가 부드럽게 렌더링되도록 프레임 양보
        await new Promise((r) => setTimeout(r, 80));

        const result = await classifySingleImage(
          target.url,
          target.originalName || target.name,
          target.path
        );

        if (epoch !== scanEpoch.current) return;
        summaryCounts[result.category] += 1;
        processedDetails.push({
          name: target.originalName || target.name,
          categoryLabel: result.categoryLabel,
          confidence: result.confidence,
        });

        const updatedItem: LoadedImageRecord = {
          ...target,
          refCategory: result.category,
          categoryLabel: result.categoryLabel,
          tagText:
            result.category === 'unclassified'
              ? '미분류'
              : `${result.categoryLabel} (${result.confidence}%)`,
          aiConfidence: result.confidence,
          aiScanned: true,
        };

        updatedList[itemIdx] = updatedItem;

        // 실시간으로 그리드에 분류 태그 반영
        setGalleryImages(previous => previous.map(item => item.id === target.id && item.url === target.url && item.refCategory === target.refCategory && item.aiScanned === target.aiScanned
          ? {...item, refCategory: updatedItem.refCategory, categoryLabel: updatedItem.categoryLabel, tagText: updatedItem.tagText, aiConfidence: updatedItem.aiConfidence, aiScanned: true} : item));

        const donePct = Math.round(((step + 1) / total) * 100);
        setAiScanProgress({
          current: step + 1,
          total,
          percent: donePct,
          fileName: target.originalName || target.name,
          stageText: `CLASSIFIED → [${result.categoryLabel}] (${result.confidence}%)`,
        });
      }

      // 선택된 이미지가 있으면 최신 상태로 동기화
      setSelectedImage((prev) => {
        if (!prev) return null;
        return updatedList.find((item) => item.id === prev.id) || prev;
      });

      // 규칙 3: 이번 회차에 처리한 20개의 결과를 정리한 뒤, 마지막에 '다음 20개를 이어서 진행할까요?'라고 물어봄
      const promptText =
        remainingCount > 0
          ? '다음 20개를 이어서 진행할까요?'
          : '모든 미분류 항목의 분류가 완료되었습니다!';

      setBatchScanResult({
        processedCount: total,
        remainingCount,
        summary: summaryCounts,
        processedItems: processedDetails,
        promptText,
      });

      await new Promise((r) => setTimeout(r, 200));
      showTempNotice(
        `이번 회차 ${total}개 분류 완료: 캐릭터 ${summaryCounts.character} · 배경 ${summaryCounts.background} · 스크린샷 ${summaryCounts.screenshot} · 미분류 ${summaryCounts.unclassified} (잔여 미분류: ${remainingCount}개)`
      );
    } catch (error) {
      if (epoch === scanEpoch.current) showTempNotice(`사진 분류를 완료하지 못했어요: ${error instanceof Error ? error.message : String(error)}`);
    } finally {
      scanLock.current = false;
      setIsAiScanning(false);
      setAiScanProgress(null);
    }
  }, [isAiScanning, galleryImages, showTempNotice]);

  const continueNextBatch = useCallback(async () => {
    setBatchScanResult(null);
    await runAiAutoScan();
  }, [runAiAutoScan]);

  const dismissBatchPrompt = useCallback(() => {
    setBatchScanResult(null);
  }, []);

  const value = useMemo(() => ({
        galleryImages,
        isViewerOpen,
        selectedImage,
        activeFilter,
        searchQuery,
        isLoading,
        loadingProgress,
        isAiScanning,
        aiScanProgress,
        batchScanResult,
        notification,
        openViewer,
        closeViewer,
        toggleViewer,
        setSelectedImage,
        setActiveFilter,
        setSearchQuery,
        setNotification,
        addImageRecords,
        replaceAllImages,
        updateImageCategory,
        removeImage,
        clearAllImages,
        loadFromFiles,
        loadFromDataTransfer,
        runAiAutoScan,
        continueNextBatch,
        dismissBatchPrompt,

  }), [galleryImages, isViewerOpen, selectedImage, activeFilter, searchQuery, isLoading, loadingProgress, isAiScanning, aiScanProgress, batchScanResult, notification, openViewer, closeViewer, toggleViewer, setSelectedImage, setActiveFilter, setSearchQuery, setNotification, addImageRecords, replaceAllImages, updateImageCategory, removeImage, clearAllImages, loadFromFiles, loadFromDataTransfer, runAiAutoScan, continueNextBatch, dismissBatchPrompt]);

  return (
    <ImageGalleryContext.Provider value={value}>
      {children}
    </ImageGalleryContext.Provider>
  );
};

export const useImageGallery = (): ImageGalleryContextType => {
  const context = useContext(ImageGalleryContext);
  if (!context) {
    throw new Error('useImageGallery must be used within an ImageGalleryProvider');
  }
  return context;
};
