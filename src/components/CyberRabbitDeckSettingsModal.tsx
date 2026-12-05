import React, { useEffect, useRef, useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  Check,
  ChevronLeft,
  ChevronRight,
  FolderArchive,
  GripVertical,
  ImagePlus,
  LayoutTemplate,
  Minus,
  PackagePlus,
  Palette,
  Pencil,
  Play,
  Plus,
  RefreshCw,
  RotateCcw,
  SlidersHorizontal,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import {
  addCustomPage,
  createDefaultPage,
  createMacroAction,
  deleteCustomPage,
  executeMacroActions,
  getActiveInternalPageIndex,
  getCustomPageInternalPages,
  resizeInternalPagesForCustomPage,
  setCustomPageInternalIndex,
  updateCustomPageButton,
  validateMacroAction,
  DEFAULT_BUTTON_PRESETS,
  MACRO_ACTION_CATALOG,
  MAX_CUSTOM_PAGES,
  MAX_INTERNAL_PAGES,
  MIN_CUSTOM_PAGES,
  MIN_INTERNAL_PAGES,
  type DeckThemeId,
  type MacroActionItem,
  type MacroActionType,
  type StreamDeckIconId,
  type StreamDeckPageCustomConfig,
  type StreamDeckState,
} from '../utils/streamDeckState';
import {
  MacroActionTypeIcon,
  RabbitDeckLogoSvg,
  StreamDeckButtonIcon,
} from './StreamDeckIcons';
import { STREAM_DECK_OFFICIAL_LAYOUTS } from '../utils/streamDeckLayouts';
import {
  parseStreamDeckIconZip,
  type ParsedZipIconPackage,
} from '../utils/streamDeckIconZip';
import {
  applyIconThemeToPage,
  base64ToUint8Array,
  clearIconThemeFromPage,
  deleteIconTheme,
  importZipIconPackage,
  loadIconThemes,
  registerStreamDeckIconFile,
  renameIconTheme,
  STREAM_DECK_THEMES_CHANGED_EVENT,
  type StreamDeckIconTheme,
  type ZipThemeConflictPolicy,
} from '../utils/streamDeckIconLibrary';
import { HotkeyRecorderDialog } from './HotkeyRecorderDialog';

interface CyberRabbitDeckSettingsModalProps {
  isOpen: boolean;
  state: StreamDeckState;
  onClose: () => void;
  onApply: (nextState: StreamDeckState) => string | null;
  /** 설정창을 닫지 않고 저장한다. */
  onSave: (nextState: StreamDeckState) => string | null;
}

export function CyberRabbitDeckSettingsModal({
  isOpen,
  state,
  onClose,
  onApply,
  onSave,
}: CyberRabbitDeckSettingsModalProps) {
  const [draft, setDraft] = useState<StreamDeckState>(() => structuredClone(state));
  const [pageIndex, setPageIndex] = useState(state.activePageIndex);
  const [internalPageIndex, setInternalPageIndex] = useState(() => {
    const initialCustom = state.pages[state.activePageIndex] || state.pages[0];
    return initialCustom ? getActiveInternalPageIndex(initialCustom) : 0;
  });
  const [selectedSlot, setSelectedSlot] = useState(0);
  const [showIconPicker, setShowIconPicker] = useState(false);
  const [showExtraPrefs, setShowExtraPrefs] = useState(false);
  const [showPageCustom, setShowPageCustom] = useState(false);
  const [showIconLibrary, setShowIconLibrary] = useState(false);
  const [activeActionType, setActiveActionType] = useState<MacroActionType | null>(null);
  const [actionFields, setActionFields] = useState<Record<string, string>>({});
  const [editingMacroId, setEditingMacroId] = useState<string | null>(null);
  const [isRecordingHotkey, setIsRecordingHotkey] = useState(false);
  const [draggedMacroId, setDraggedMacroId] = useState<string | null>(null);
  const [uiFeedback, setUiFeedback] = useState<string>('');
  const [iconThemes, setIconThemes] = useState<StreamDeckIconTheme[]>(() => loadIconThemes());
  const [selectedLibraryThemeFilter, setSelectedLibraryThemeFilter] = useState<string>('all');
  const [isImportingZip, setIsImportingZip] = useState(false);
  const [isConvertingIcon, setIsConvertingIcon] = useState(false);
  const [isDragOverZip, setIsDragOverZip] = useState(false);
  const [zipError, setZipError] = useState<string>('');
  const [zipWarnings, setZipWarnings] = useState<string[]>([]);
  const [pendingZipConflict, setPendingZipConflict] = useState<{
    parsed: ParsedZipIconPackage;
    fileName: string;
    conflictingNames: string[];
  } | null>(null);
  const [renamingThemeId, setRenamingThemeId] = useState<string | null>(null);
  const [renamingThemeName, setRenamingThemeName] = useState<string>('');
  const [confirmDeleteThemeId, setConfirmDeleteThemeId] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const bgFileInputRef = useRef<HTMLInputElement | null>(null);
  const zipInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (isOpen) {
      const cloned = structuredClone(state);
      const safeCustomIdx = Math.max(0, Math.min(cloned.pages.length - 1, cloned.activePageIndex));
      const initialCustom = cloned.pages[safeCustomIdx] || cloned.pages[0];
      setDraft(cloned);
      setPageIndex(safeCustomIdx);
      setInternalPageIndex(initialCustom ? getActiveInternalPageIndex(initialCustom) : 0);
      setSelectedSlot(0);
      setShowIconPicker(false);
      setShowExtraPrefs(false);
      setShowPageCustom(false);
      setShowIconLibrary(false);
      setActiveActionType(null);
      setIsRecordingHotkey(false);
      setEditingMacroId(null);
      setUiFeedback('');
      setIconThemes(loadIconThemes());
      setZipError('');
      setZipWarnings([]);
      setPendingZipConflict(null);
      setRenamingThemeId(null);
      setConfirmDeleteThemeId(null);
    }
  }, [isOpen, state]);

  useEffect(() => {
    if (!isOpen) return;
    const syncThemes = () => setIconThemes(loadIconThemes());
    window.addEventListener(STREAM_DECK_THEMES_CHANGED_EVENT, syncThemes);
    return () => window.removeEventListener(STREAM_DECK_THEMES_CHANGED_EVENT, syncThemes);
  }, [isOpen]);

  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen, onClose]);

  useEffect(() => {
    setActiveActionType(null);
    setIsRecordingHotkey(false);
    setEditingMacroId(null);
  }, [pageIndex, internalPageIndex, selectedSlot]);

  if (!isOpen) return null;

  const currentPage = draft.pages[pageIndex] || draft.pages[0];
  const internalPages = getCustomPageInternalPages(currentPage);
  const safeInternalIndex = Math.max(0, Math.min(internalPages.length - 1, internalPageIndex));
  const currentInternalPage = internalPages[safeInternalIndex] || internalPages[0];
  const selectedButton =
    currentInternalPage.buttons[selectedSlot] || currentInternalPage.buttons[0];

  const selectCustomPage = (nextIdx: number, sourcePages = draft.pages) => {
    const clamped = Math.max(0, Math.min(sourcePages.length - 1, nextIdx));
    const target = sourcePages[clamped];
    setPageIndex(clamped);
    setInternalPageIndex(target ? getActiveInternalPageIndex(target) : 0);
    setSelectedSlot(0);
  };

  const selectInternalPage = (nextInternalIdx: number) => {
    const clamped = Math.max(0, Math.min(internalPages.length - 1, nextInternalIdx));
    setInternalPageIndex(clamped);
    setSelectedSlot(0);
    setDraft((prev) => ({
      ...prev,
      pages: prev.pages.map((p, idx) =>
        idx === pageIndex ? setCustomPageInternalIndex(p, clamped) : p
      ),
    }));
  };

  const updateSelectedButton = (
    updater: (btn: typeof selectedButton) => typeof selectedButton
  ) => {
    setDraft((prev) => {
      const pages = prev.pages.map((p, idx) =>
        idx === pageIndex
          ? updateCustomPageButton(p, selectedSlot, updater, safeInternalIndex)
          : p
      );
      return { ...prev, pages };
    });
  };

  const updateCurrentPageCustom = (
    updater: (custom: StreamDeckPageCustomConfig) => StreamDeckPageCustomConfig | undefined
  ) => {
    setDraft((prev) => {
      const pages = prev.pages.map((p, idx) => {
        if (idx !== pageIndex) return p;
        const nextCustom = updater(p.custom ?? {});
        return {
          ...p,
          custom: nextCustom,
        };
      });
      return { ...prev, pages };
    });
  };

  const updateCurrentPageName = (name: string) => {
    setDraft((prev) => {
      const pages = prev.pages.map((p, idx) =>
        idx === pageIndex ? { ...p, name } : p
      );
      return { ...prev, pages };
    });
  };

  const handleCustomBgUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        const dataUrl = reader.result;
        updateCurrentPageCustom((c) => ({ ...c, customBgDataUrl: dataUrl }));
        setUiFeedback('페이지 커스텀 배경 이미지를 적용했습니다.');
      }
    };
    reader.readAsDataURL(file);
    e.target.value = '';
  };

  const handleSetInternalPageCount = (rawCount: number, focusLastAdded = false) => {
    const nextCount = Math.max(
      MIN_INTERNAL_PAGES,
      Math.min(MAX_INTERNAL_PAGES, Math.round(rawCount))
    );
    const prevCount = internalPages.length;
    const targetInternalIdx =
      focusLastAdded && nextCount > prevCount
        ? nextCount - 1
        : Math.min(safeInternalIndex, nextCount - 1);
    setDraft((prev) => ({
      ...prev,
      pages: prev.pages.map((p, idx) => {
        if (idx !== pageIndex) return p;
        const resized = resizeInternalPagesForCustomPage(p, nextCount);
        return setCustomPageInternalIndex(resized, targetInternalIdx);
      }),
    }));
    setInternalPageIndex(targetInternalIdx);
    setSelectedSlot(0);
    setUiFeedback(`${currentPage.name} 내부 페이지를 ${nextCount}장으로 설정했습니다.`);
  };

  const handleAddInternalPage = () => {
    if (internalPages.length >= MAX_INTERNAL_PAGES) {
      setUiFeedback(`내부 페이지는 최대 ${MAX_INTERNAL_PAGES}장까지 설정할 수 있습니다.`);
      return;
    }
    handleSetInternalPageCount(internalPages.length + 1, true);
  };

  const handleDeleteCurrentInternalPage = () => {
    if (internalPages.length <= MIN_INTERNAL_PAGES) {
      setUiFeedback('최소 1장의 내부 페이지는 유지해야 합니다.');
      return;
    }
    const nextInternalIdx = Math.max(0, safeInternalIndex - 1);
    setDraft((prev) => ({
      ...prev,
      pages: prev.pages.map((p, idx) => {
        if (idx !== pageIndex) return p;
        const list = getCustomPageInternalPages(p).filter((_, i) => i !== safeInternalIndex);
        return setCustomPageInternalIndex({ ...p, internalPages: list }, nextInternalIdx);
      }),
    }));
    setInternalPageIndex(nextInternalIdx);
    setSelectedSlot(0);
    setUiFeedback(`${currentPage.name}의 내부 페이지를 삭제했습니다.`);
  };

  const handleAddCustomPage = () => {
    if (draft.pages.length >= MAX_CUSTOM_PAGES) {
      setUiFeedback(`커스텀 페이지는 최대 ${MAX_CUSTOM_PAGES}개까지 생성할 수 있습니다.`);
      return;
    }
    const nextPages = addCustomPage(draft.pages);
    setDraft((prev) => ({
      ...prev,
      pages: nextPages,
    }));
    selectCustomPage(nextPages.length - 1, nextPages);
    setUiFeedback(`새 커스텀 페이지(${nextPages[nextPages.length - 1].name})를 추가했습니다.`);
  };

  const handleDeleteCustomPage = () => {
    if (draft.pages.length <= MIN_CUSTOM_PAGES) {
      setUiFeedback('최소 1개의 커스텀 페이지는 유지해야 합니다.');
      return;
    }
    const nextPages = deleteCustomPage(draft.pages, pageIndex);
    const nextCustomIdx = Math.max(0, Math.min(nextPages.length - 1, pageIndex - 1));
    setDraft((prev) => ({
      ...prev,
      pages: nextPages,
      activePageIndex: Math.min(prev.activePageIndex, nextPages.length - 1),
    }));
    selectCustomPage(nextCustomIdx, nextPages);
    setUiFeedback('선택한 커스텀 페이지를 삭제했습니다.');
  };

  const handleCustomIconUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setIsConvertingIcon(true);
    try {
      const registered = await registerStreamDeckIconFile(file);
      updateSelectedButton((btn) => ({
        ...btn,
        customIconDataUrl: registered.imageRef,
      }));
      setUiFeedback(
        registered.convertedFromPng
          ? 'PNG 아이콘을 WebP로 자동 변환하여 적용했습니다.'
          : registered.mimeType === 'image/webp'
            ? 'WebP 아이콘을 적용했습니다.'
            : '사용자 지정 이미지 아이콘을 적용했습니다.'
      );
    } catch (error) {
      setUiFeedback(
        error instanceof Error ? error.message : '아이콘 이미지를 변환·등록하지 못했습니다.'
      );
    } finally {
      setIsConvertingIcon(false);
    }
  };

  const applyImportResultToState = (
    themesImported: StreamDeckIconTheme[],
    allThemes: StreamDeckIconTheme[],
    overwrittenCount: number,
    addedCount: number,
    renamedCount: number,
    skippedCount: number,
    totalIconsStored: number,
    matchedIconsCount: number,
    convertedPngToWebpCount: number,
    failedConversionCount: number
  ) => {
    setIconThemes(allThemes);
    if (overwrittenCount > 0) {
      const overwrittenIds = new Map(themesImported.map((t) => [t.id, t]));
      setDraft((prev) => ({
        ...prev,
        pages: prev.pages.map((p) => {
          const themeId = p.custom?.iconThemeId;
          const updatedTheme = themeId ? overwrittenIds.get(themeId) : undefined;
          if (!updatedTheme) return p;
          return applyIconThemeToPage(p, updatedTheme).page;
        }),
      }));
    }
    if (failedConversionCount > 0) {
      setZipWarnings((prev) => [
        ...prev,
        `WebP로 변환하지 못한 PNG 항목 ${failedConversionCount}개를 건너뛰었습니다.`,
      ]);
    }
    const parts: string[] = [];
    if (addedCount > 0) parts.push(`신규 ${addedCount}개`);
    if (overwrittenCount > 0) parts.push(`덮어쓰기 ${overwrittenCount}개`);
    if (renamedCount > 0) parts.push(`이름변경 ${renamedCount}개`);
    if (skippedCount > 0) parts.push(`건너뜀 ${skippedCount}개`);
    const summaryText = parts.length > 0 ? parts.join(' · ') : '변경 없음';
    const convertNotice =
      convertedPngToWebpCount > 0
        ? ` · PNG→WebP ${convertedPngToWebpCount}개 자동 변환`
        : '';
    setUiFeedback(
      `ZIP 등록 완료 (${summaryText}, WebP ${totalIconsStored}개 저장${convertNotice} · ${matchedIconsCount}개 자동 매칭)`
    );
  };

  const processZipBytes = async (bytes: Uint8Array, fileName: string) => {
    setIsImportingZip(true);
    setZipError('');
    setZipWarnings([]);
    setPendingZipConflict(null);
    try {
      const parsed = await parseStreamDeckIconZip(bytes, fileName);
      const notices: string[] = [];
      if (parsed.skippedUnsupportedCount > 0) {
        notices.push(`지원하지 않는 형식 또는 암호화 파일 ${parsed.skippedUnsupportedCount}개를 건너뛰었습니다.`);
      }
      if (parsed.skippedInvalidCount > 0) {
        notices.push(`손상되었거나 유효하지 않은 이미지 항목 ${parsed.skippedInvalidCount}개를 건너뛰었습니다.`);
      }
      if (notices.length > 0) {
        setZipWarnings(notices);
      }
      const res = await importZipIconPackage(parsed, 'ask', draft);
      if (res.status === 'conflict') {
        setPendingZipConflict({
          parsed,
          fileName,
          conflictingNames: res.conflictingNames,
        });
        setUiFeedback('동일한 이름의 테마가 있어 확인이 필요합니다.');
        return;
      }
      applyImportResultToState(
        res.importedThemes,
        res.themes,
        res.overwrittenCount,
        res.addedCount,
        res.renamedCount,
        res.skippedCount,
        res.totalIconsStored,
        res.matchedIconsCount,
        res.convertedPngToWebpCount,
        res.failedConversionCount
      );
    } catch (error) {
      const message =
        error instanceof Error ? error.message : 'ZIP 패키지를 불러오지 못했습니다.';
      setZipError(message);
      setUiFeedback(message);
    } finally {
      setIsImportingZip(false);
    }
  };

  const handleResolveZipConflict = async (policy: ZipThemeConflictPolicy) => {
    if (!pendingZipConflict) return;
    setIsImportingZip(true);
    setZipError('');
    try {
      const res = await importZipIconPackage(pendingZipConflict.parsed, policy, draft);
      setPendingZipConflict(null);
      if (res.status === 'imported') {
        applyImportResultToState(
          res.importedThemes,
          res.themes,
          res.overwrittenCount,
          res.addedCount,
          res.renamedCount,
          res.skippedCount,
          res.totalIconsStored,
          res.matchedIconsCount,
          res.convertedPngToWebpCount,
          res.failedConversionCount
        );
      }
    } catch (error) {
      setZipError(error instanceof Error ? error.message : '테마 등록에 실패했습니다.');
    } finally {
      setIsImportingZip(false);
    }
  };

  const handleZipFileInputChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    if (!/\.zip$/i.test(file.name)) {
      setZipError('ZIP 확장자(.zip) 파일만 등록할 수 있습니다.');
      return;
    }
    const buf = await file.arrayBuffer();
    await processZipBytes(new Uint8Array(buf), file.name);
  };

  const handleTriggerZipSelect = async () => {
    setZipError('');
    const desktopPicker = window.cyberRabbitDesktop?.streamDeck?.pickZip;
    if (desktopPicker) {
      try {
        const picked = await desktopPicker();
        if (!picked) return;
        await processZipBytes(base64ToUint8Array(picked.base64), picked.fileName);
        return;
      } catch (error) {
        setZipError(
          error instanceof Error ? error.message : 'ZIP 파일을 열지 못했습니다.'
        );
        return;
      }
    }
    zipInputRef.current?.click();
  };

  const handleZipDrop = async (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setIsDragOverZip(false);
    const file = e.dataTransfer.files?.[0];
    if (!file) return;
    if (!/\.zip$/i.test(file.name)) {
      setZipError('ZIP 확장자(.zip) 파일만 등록할 수 있습니다.');
      return;
    }
    const buf = await file.arrayBuffer();
    await processZipBytes(new Uint8Array(buf), file.name);
  };

  const handleApplyThemePresetToPage = (theme: StreamDeckIconTheme) => {
    const applied = applyIconThemeToPage(currentPage, theme);
    setDraft((prev) => ({
      ...prev,
      pages: prev.pages.map((p, idx) => (idx === pageIndex ? applied.page : p)),
    }));
    setUiFeedback(
      `테마 "${theme.name}" 적용 완료 (${applied.matchedButtonCount}/${currentInternalPage.buttons.length}개 매크로 자동 매칭)`
    );
  };

  const handleClearThemePresetFromPage = () => {
    setDraft((prev) => ({
      ...prev,
      pages: prev.pages.map((p, idx) =>
        idx === pageIndex ? clearIconThemeFromPage(p) : p
      ),
    }));
    setUiFeedback(`${currentPage.name} 페이지에 기본 벡터 아이콘을 적용했습니다.`);
  };

  const handleStartRenameTheme = (theme: StreamDeckIconTheme) => {
    setRenamingThemeId(theme.id);
    setRenamingThemeName(theme.name);
    setConfirmDeleteThemeId(null);
  };

  const handleCommitRenameTheme = () => {
    if (!renamingThemeId) return;
    try {
      const next = renameIconTheme(renamingThemeId, renamingThemeName);
      setIconThemes(next);
      setRenamingThemeId(null);
      setRenamingThemeName('');
      setZipError('');
      setUiFeedback('테마 이름을 변경했습니다.');
    } catch (error) {
      setZipError(error instanceof Error ? error.message : '테마 이름 변경 실패');
    }
  };

  const handleDeleteThemeConfirm = async (themeId: string) => {
    try {
      const { themes, nextDeckState } = await deleteIconTheme(themeId, draft);
      setIconThemes(themes);
      if (nextDeckState) {
        setDraft(nextDeckState);
      }
      if (selectedLibraryThemeFilter === themeId) {
        setSelectedLibraryThemeFilter('all');
      }
      setConfirmDeleteThemeId(null);
      setUiFeedback('아이콘 테마를 삭제했습니다.');
    } catch (error) {
      setZipError(error instanceof Error ? error.message : '테마 삭제 실패');
    }
  };

  const openActionEditor = (type: MacroActionType, existing?: MacroActionItem) => {
    const catalogItem = MACRO_ACTION_CATALOG.find((item) => item.type === type)!;
    const initialFields: Record<string, string> = {};
    for (const f of catalogItem.fields) {
      initialFields[f.key] = existing?.config[f.key] ?? f.defaultValue;
    }
    Object.assign(initialFields, existing?.config);
    if (type === 'keyboard') { initialFields.mode ||= 'press'; if (!existing) initialFields.keys = ''; }
    setIsRecordingHotkey(false);
    if (type === 'mouse') { initialFields.action = ['left','right','double','scroll'].includes(initialFields.action) ? initialFields.action : 'left'; initialFields.direction ||= 'up'; initialFields.amount ||= '1'; }
    if (type === 'system') { initialFields.command = ['volume-up','volume-down','set-volume','mute','unmute','play-pause','previous','next'].includes(initialFields.command) ? initialFields.command : 'play-pause'; initialFields.volume ||= '50'; }
    if (type === 'delay') { const old = initialFields.duration.match(/^([\d.]+)\s*(초|ms)$/); if (old) { initialFields.duration = old[1]; initialFields.unit = old[2] === '초' ? 's' : 'ms'; } else { initialFields.duration = existing ? initialFields.duration : '500'; initialFields.unit ||= 'ms'; } }
    if (type === 'file' && !existing) initialFields.target = '';
    if (type === 'program' && !existing) initialFields.path = '';
    if (type === 'multi' && !existing) initialFields.commands = 'Ctrl + C\nCtrl + V';
    setActiveActionType(type);
    setActionFields(initialFields);
    setEditingMacroId(existing?.id ?? null);
  };

  const handleConfirmAction = () => {
    if (!activeActionType) return;
    const validation = validateMacroAction(createMacroAction(activeActionType, actionFields));
    if (validation) { setUiFeedback(validation); return; }
    if (editingMacroId) {
      const updatedItem = createMacroAction(activeActionType, actionFields);
      updateSelectedButton((btn) => ({
        ...btn,
        macros: btn.macros.map((m) =>
          m.id === editingMacroId ? { ...updatedItem, id: editingMacroId } : m
        ),
      }));
      setUiFeedback('매크로 동작을 수정했습니다.');
    } else {
      const newItem = createMacroAction(activeActionType, actionFields);
      updateSelectedButton((btn) => ({
        ...btn,
        macros: [...btn.macros, newItem],
      }));
      setUiFeedback(`"${newItem.label}" 동작을 추가했습니다.`);
    }
    setActiveActionType(null);
    setEditingMacroId(null);
  };

  // 단축키 확인: 매크로 목록에 반영하고 바로 저장한 뒤 입력창만 닫는다.
  const handleConfirmHotkey = (keys: string) => {
    const created = createMacroAction('keyboard', { ...actionFields, keys });
    const validation = validateMacroAction(created);
    if (validation) { setUiFeedback(validation); return; }
    const nextDraft: StreamDeckState = {
      ...draft,
      pages: draft.pages.map((p, idx) =>
        idx === pageIndex
          ? updateCustomPageButton(p, selectedSlot, (btn) => ({
              ...btn,
              macros: editingMacroId
                ? btn.macros.map((m) => (m.id === editingMacroId ? { ...created, id: editingMacroId } : m))
                : [...btn.macros, created],
            }), safeInternalIndex)
          : p
      ),
    };
    setDraft(nextDraft);
    const error = onSave({ ...nextDraft, activePageIndex: Math.min(pageIndex, nextDraft.pages.length - 1) });
    setUiFeedback(error ? `저장 실패: ${error}` : `단축키 "${keys}" 매크로를 저장했습니다.`);
    setIsRecordingHotkey(false);
    setActiveActionType(null);
    setEditingMacroId(null);
  };

  const runTest = async () => {
    setUiFeedback('매크로를 실행하는 중입니다…');
    try { await executeMacroActions(selectedButton.macros); setUiFeedback(`${selectedButton.macros.length}개 동작 실행 완료`); }
    catch (error) { setUiFeedback(`실행 실패: ${error instanceof Error ? error.message : String(error)}`); }
  };

  const field = (key: string, label: string, kind: 'text' | 'number' | 'textarea' = 'text') => (
    <label key={key} className="block text-[11px] text-[#bfe7f5]">{label}
      {kind === 'textarea' ? <textarea value={actionFields[key] ?? ''} onChange={e => setActionFields(prev => ({...prev,[key]:e.target.value}))} className="mt-1 w-full rounded border border-[#80e5ee66] bg-[#0b0e1e] px-2.5 py-1.5 text-xs text-white" /> :
        <input type={kind} min={kind === 'number' ? 0 : undefined} value={actionFields[key] ?? ''} onChange={e => setActionFields(prev => ({...prev,[key]:e.target.value}))} className="mt-1 w-full rounded border border-[#80e5ee66] bg-[#0b0e1e] px-2.5 py-1.5 text-xs text-white focus:border-[#00f3ff] focus:outline-none" />}
    </label>
  );
  const choice = (key: string, label: string, options: [string,string][]) => (
    <label key={key} className="block text-[11px] text-[#bfe7f5]">{label}
      <select value={actionFields[key] ?? options[0][0]} onChange={e => setActionFields(prev => ({...prev,[key]:e.target.value}))} className="mt-1 w-full rounded border border-[#80e5ee66] bg-[#0b0e1e] px-2.5 py-1.5 text-xs text-white">{options.map(([value,name]) => <option key={value} value={value}>{name}</option>)}</select>
    </label>
  );
  const pickPath = async (kind: 'program' | 'file') => {
    try {
      const selected = await window.cyberRabbitDesktop?.streamDeck?.pick(kind);
      if (selected) setActionFields(prev => ({...prev,[kind === 'program' ? 'path' : 'target']:selected}));
      else if (!window.cyberRabbitDesktop?.streamDeck) setUiFeedback('경로 선택은 데스크톱 앱에서 사용할 수 있습니다.');
    } catch (error) { setUiFeedback(error instanceof Error ? error.message : String(error)); }
  };

  const handleMoveMacro = (index: number, direction: -1 | 1) => {
    const target = index + direction;
    if (target < 0 || target >= selectedButton.macros.length) return;
    updateSelectedButton((btn) => {
      const next = [...btn.macros];
      const [moved] = next.splice(index, 1);
      next.splice(target, 0, moved);
      return { ...btn, macros: next };
    });
  };

  const handleDropMacro = (targetId: string) => {
    if (!draggedMacroId || draggedMacroId === targetId) return;
    updateSelectedButton((btn) => {
      const fromIdx = btn.macros.findIndex((m) => m.id === draggedMacroId);
      const toIdx = btn.macros.findIndex((m) => m.id === targetId);
      if (fromIdx < 0 || toIdx < 0) return btn;
      const next = [...btn.macros];
      const [moved] = next.splice(fromIdx, 1);
      next.splice(toIdx, 0, moved);
      return { ...btn, macros: next };
    });
    setDraggedMacroId(null);
  };

  return (
    <div
      className="cyber-deck-settings-backdrop"
      role="presentation"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="CYBER RABBIT DECK SETTINGS"
        className="cyber-deck-settings-modal"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Top Header */}
        <div className="flex items-center justify-between gap-3 border-b border-[#63d3f244] bg-[#131029]/95 px-4 py-2.5 shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <RabbitDeckLogoSvg className="w-6 h-6 shrink-0" />
            <span className="font-mono text-sm font-extrabold tracking-widest text-[#effbff] truncate">
              CYBER RABBIT DECK SETTINGS
            </span>
            <div className="cyber-deck-slashes" aria-hidden="true">
              <span />
              <span />
              <span />
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => {
                setShowIconLibrary((v) => !v);
                setShowPageCustom(false);
              }}
              className={`inline-flex items-center gap-1.5 rounded border px-2.5 py-1 text-[11px] font-semibold whitespace-nowrap cursor-pointer transition-colors ${
                showIconLibrary
                  ? 'border-[#00f3ff] bg-[#143448] text-white'
                  : 'border-[#00f3ff55] bg-[#16132e] text-[#c7f5ff] hover:border-[#00f3ff]'
              }`}
            >
              <FolderArchive className="w-3.5 h-3.5 shrink-0" />
              아이콘 라이브러리
            </button>
            <button
              type="button"
              onClick={() => {
                setShowPageCustom((v) => !v);
                setShowIconLibrary(false);
              }}
              className={`inline-flex items-center gap-1.5 rounded border px-2.5 py-1 text-[11px] font-semibold whitespace-nowrap cursor-pointer transition-colors ${
                showPageCustom
                  ? 'border-[#e5a2ff] bg-[#2a1742] text-[#f7e8ff]'
                  : 'border-[#e5a2ff55] bg-[#16132e] text-[#e6ccf5] hover:border-[#e5a2ff]'
              }`}
            >
              <LayoutTemplate className="w-3.5 h-3.5 shrink-0" />
              페이지 커스텀
            </button>
            <button
              type="button"
              onClick={() => setShowExtraPrefs((v) => !v)}
              className={`inline-flex items-center gap-1.5 rounded border px-2.5 py-1 text-[11px] font-semibold whitespace-nowrap cursor-pointer transition-colors ${
                showExtraPrefs
                  ? 'border-[#80e5ee] bg-[#173245] text-[#d9f9ff]'
                  : 'border-[#80e5ee55] bg-[#16132e] text-[#c4e8f5] hover:border-[#80e5ee]'
              }`}
            >
              <SlidersHorizontal className="w-3.5 h-3.5 shrink-0" />
              조명 · 전환 설정
            </button>
            <button
              type="button"
              onClick={onClose}
              aria-label="설정창 닫기"
              className="cyber-deck-win-btn"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Collapsible Extra Preferences Drawer */}
        {showExtraPrefs && (
          <div className="border-b border-[#80e5ee44] bg-[#0e0c20] px-4 py-2.5 text-xs grid grid-cols-1 md:grid-cols-4 gap-3 shrink-0">
            <div className="space-y-1">
              <div className="text-[10px] font-mono text-[#80e5ee]">조명 모드</div>
              <div className="flex gap-1.5">
                {(
                  [
                    { id: 'rgb-wave', label: 'RGB 웨이브' },
                    { id: 'static', label: '단일 색상' },
                    { id: 'off', label: '끄기' },
                  ] as const
                ).map((mode) => (
                  <button
                    key={mode.id}
                    type="button"
                    onClick={() =>
                      setDraft((prev) => ({
                        ...prev,
                        settings: { ...prev.settings, lightingMode: mode.id },
                      }))
                    }
                    className={`px-2 py-1 rounded border text-[11px] whitespace-nowrap cursor-pointer ${
                      draft.settings.lightingMode === mode.id
                        ? 'border-[#80e5ee] bg-[#173647] text-white'
                        : 'border-[#b085cd44] bg-[#17122b] text-[#cbb4da]'
                    }`}
                  >
                    {mode.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="space-y-1">
              <div className="text-[10px] font-mono text-[#80e5ee] tabular-nums">
                단일 색상 / 조명 밝기 ({draft.settings.brightness}%)
              </div>
              <div className="flex items-center gap-2">
                <input
                  type="color"
                  aria-label="단일 고정 색상"
                  value={draft.settings.staticColor}
                  disabled={draft.settings.lightingMode !== 'static'}
                  onChange={(e) =>
                    setDraft((prev) => ({
                      ...prev,
                      settings: { ...prev.settings, staticColor: e.target.value },
                    }))
                  }
                  className="h-6 w-8 rounded border border-[#80e5ee55] bg-transparent cursor-pointer disabled:opacity-40"
                />
                <input
                  type="range"
                  min={20}
                  max={100}
                  value={draft.settings.brightness}
                  aria-label="조명 밝기"
                  onChange={(e) =>
                    setDraft((prev) => ({
                      ...prev,
                      settings: { ...prev.settings, brightness: Number(e.target.value) },
                    }))
                  }
                  className="flex-1 accent-[#80e5ee]"
                />
              </div>
            </div>

            <div className="space-y-1">
              <div className="text-[10px] font-mono text-[#80e5ee] tabular-nums">
                색상 전환 속도 ({draft.settings.speed})
              </div>
              <input
                type="range"
                min={1}
                max={10}
                value={draft.settings.speed}
                aria-label="색상 전환 속도"
                onChange={(e) =>
                  setDraft((prev) => ({
                    ...prev,
                    settings: { ...prev.settings, speed: Number(e.target.value) },
                  }))
                }
                className="w-full accent-[#e5a2ff]"
              />
            </div>

            <div className="space-y-1">
              <div className="text-[10px] font-mono text-[#80e5ee]">페이지 전환 방식</div>
              <div className="flex gap-1.5">
                {(
                  [
                    { id: 'standard', label: '일반 전환' },
                    { id: 'slide', label: '슬라이드' },
                  ] as const
                ).map((mode) => (
                  <button
                    key={mode.id}
                    type="button"
                    onClick={() =>
                      setDraft((prev) => ({
                        ...prev,
                        settings: { ...prev.settings, pageTransitionMode: mode.id },
                      }))
                    }
                    className={`flex-1 px-2 py-1 rounded border text-[11px] whitespace-nowrap cursor-pointer ${
                      draft.settings.pageTransitionMode === mode.id
                        ? 'border-[#e5a2ff] bg-[#2c1945] text-white'
                        : 'border-[#b085cd44] bg-[#17122b] text-[#cbb4da]'
                    }`}
                  >
                    {mode.label}
                  </button>
                ))}
              </div>
            </div>
            <div className="col-span-1 md:col-span-2 mt-1">
              <div className="text-[11px] text-[#cbb4da] mb-1">스트림덱 테마 (시안 3종)</div>
              <div className="flex gap-1.5">
                {(
                  [
                    { id: 'theme1', label: '테마 1 (디지털 가든)' },
                    { id: 'theme2', label: '테마 2 (커스텀 페이지 2)' },
                    { id: 'theme3', label: '테마 3 (커스텀 페이지 3)' },
                  ] as const
                ).map((t) => (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() =>
                      setDraft((prev) => ({
                        ...prev,
                        settings: { ...prev.settings, theme: t.id },
                      }))
                    }
                    className={`flex-1 px-2 py-1 rounded border text-[11px] whitespace-nowrap cursor-pointer ${
                      (draft.settings.theme ?? 'theme1') === t.id
                        ? 'border-[#e5a2ff] bg-[#2c1945] text-white'
                        : 'border-[#b085cd44] bg-[#17122b] text-[#cbb4da]'
                    }`}
                  >
                    {t.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="col-span-1 md:col-span-2 mt-1">
              <div className="flex items-center justify-between text-[11px] text-[#80e5ee] mb-1">
                <span>{currentPage.name} 내부 페이지 장수 (1~{MAX_INTERNAL_PAGES}장)</span>
                <span className="font-mono font-bold text-[#effbff] tabular-nums">
                  {internalPages.length}장
                </span>
              </div>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  aria-label="내부 페이지 장수 줄이기"
                  disabled={internalPages.length <= MIN_INTERNAL_PAGES}
                  onClick={() => handleSetInternalPageCount(internalPages.length - 1)}
                  className="cyber-deck-page-btn !w-6 !h-6 shrink-0"
                >
                  <Minus className="w-3 h-3" />
                </button>
                <div className="flex flex-1 gap-1">
                  {[1, 2, 3, 4, 5, 6, 8, 10].map((count) => (
                    <button
                      key={count}
                      type="button"
                      onClick={() => handleSetInternalPageCount(count)}
                      className={`flex-1 py-1 rounded border font-mono text-[10.5px] font-bold tabular-nums cursor-pointer transition-colors ${
                        internalPages.length === count
                          ? 'border-[#00f3ff] bg-[#143448] text-white'
                          : 'border-[#80e5ee33] bg-[#131026] text-[#b4a7d6] hover:border-[#80e5ee88]'
                      }`}
                    >
                      {count}
                    </button>
                  ))}
                </div>
                <button
                  type="button"
                  aria-label="내부 페이지 장수 늘리기"
                  disabled={internalPages.length >= MAX_INTERNAL_PAGES}
                  onClick={() => handleSetInternalPageCount(internalPages.length + 1, true)}
                  className="cyber-deck-page-btn !w-6 !h-6 shrink-0"
                >
                  <Plus className="w-3 h-3" />
                </button>
              </div>
            </div>
          </div>
        )}

        {showIconLibrary ? (
          <div className="cyber-deck-settings-body">
            {/* Left 50%: ZIP Icon Package Import & Theme Presets */}
            <div className="cyber-deck-settings-left">
              <section className="cyber-deck-panel">
                <div className="flex items-start justify-between gap-2 shrink-0">
                  <div>
                    <div className="cyber-deck-panel-title">
                      <FolderArchive className="w-3.5 h-3.5 text-[#00f3ff]" />
                      아이콘 라이브러리 · ZIP 패키지
                    </div>
                    <div className="cyber-deck-panel-sub">
                      ZIP 내부 폴더별로 아이콘 테마를 자동 등록하며, PNG는 WebP로 자동 변환 후 파일명으로 매크로에 매칭합니다.
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => setShowIconLibrary(false)}
                    className="inline-flex items-center gap-1 rounded border border-[#80e5ee55] bg-[#142033] px-2 py-1 text-[10.5px] font-semibold text-[#c7f3ff] hover:border-[#00f3ff] whitespace-nowrap cursor-pointer shrink-0"
                  >
                    <ChevronLeft className="w-3 h-3" /> 버튼 · 매크로 설정
                  </button>
                </div>

                {/* ZIP Upload / Drag & Drop Zone */}
                <div
                  onDragOver={(e) => {
                    e.preventDefault();
                    setIsDragOverZip(true);
                  }}
                  onDragLeave={() => setIsDragOverZip(false)}
                  onDrop={(e) => void handleZipDrop(e)}
                  className={`mt-2.5 rounded-lg border border-dashed p-3 transition-colors shrink-0 ${
                    isDragOverZip
                      ? 'border-[#00f3ff] bg-[#133246]'
                      : 'border-[#80e5ee55] bg-[#0e1124]'
                  }`}
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="min-w-0 flex-1">
                      <div className="text-[11.5px] font-bold text-[#effbff]">
                        ZIP 아이콘 패키지 일괄 등록
                      </div>
                      <div className="text-[10px] text-[#9ec7d8] mt-0.5">
                        폴더명 = 테마 프리셋 이름 · 등록 시 압축 해제 후 PNG → WebP 자동 변환 저장
                      </div>
                    </div>
                    <button
                      type="button"
                      disabled={isImportingZip}
                      onClick={() => void handleTriggerZipSelect()}
                      className="inline-flex items-center gap-1.5 rounded border border-[#00f3ff88] bg-[#143448] px-3 py-1.5 text-[11px] font-bold text-white hover:border-[#00f3ff] hover:bg-[#19445e] disabled:opacity-50 whitespace-nowrap cursor-pointer shrink-0"
                    >
                      <PackagePlus className="w-3.5 h-3.5 text-[#00f3ff]" />
                      {isImportingZip ? '압축 해제 · WebP 변환 중…' : 'ZIP 파일 선택 및 불러오기'}
                    </button>
                  </div>
                  <input
                    ref={zipInputRef}
                    type="file"
                    accept=".zip,application/zip,application/x-zip-compressed"
                    className="hidden"
                    onChange={(e) => void handleZipFileInputChange(e)}
                  />
                </div>

                {/* Duplicate Theme Overwrite Confirmation Banner */}
                {pendingZipConflict && (
                  <div className="mt-2 rounded-lg border border-[#e5a2ff88] bg-[#241335] p-2.5 space-y-2 shrink-0">
                    <div className="text-[11px] font-bold text-[#f7e8ff]">
                      동일한 이름의 테마가 이미 존재합니다 ({pendingZipConflict.conflictingNames.join(', ')})
                    </div>
                    <div className="text-[10px] text-[#dec4f2]">
                      기존 테마를 덮어쓸지, 새 이름으로 추가할지 선택해 주세요.
                    </div>
                    <div className="flex flex-wrap items-center gap-1.5">
                      <button
                        type="button"
                        disabled={isImportingZip}
                        onClick={() => void handleResolveZipConflict('overwrite')}
                        className="rounded border border-[#00f3ff] bg-[#143448] px-2.5 py-1 text-[10.5px] font-bold text-white hover:bg-[#1b4661] cursor-pointer"
                      >
                        덮어쓰기
                      </button>
                      <button
                        type="button"
                        disabled={isImportingZip}
                        onClick={() => void handleResolveZipConflict('rename')}
                        className="rounded border border-[#e5a2ff88] bg-[#301947] px-2.5 py-1 text-[10.5px] font-semibold text-[#f3dcff] hover:border-[#e5a2ff] cursor-pointer"
                      >
                        새 이름으로 추가
                      </button>
                      <button
                        type="button"
                        disabled={isImportingZip}
                        onClick={() => void handleResolveZipConflict('skip')}
                        className="rounded border border-[#80e5ee44] bg-[#151a30] px-2.5 py-1 text-[10.5px] font-semibold text-[#bfe7f5] hover:border-[#80e5ee] cursor-pointer"
                      >
                        중복 건너뛰기
                      </button>
                      <button
                        type="button"
                        disabled={isImportingZip}
                        onClick={() => setPendingZipConflict(null)}
                        className="ml-auto rounded border border-[#ffffff22] px-2 py-1 text-[10.5px] text-[#c7b9e8] hover:text-white cursor-pointer"
                      >
                        취소
                      </button>
                    </div>
                  </div>
                )}

                {/* Safe Error / Unsupported File Notice */}
                {zipError && (
                  <div className="mt-2 rounded border border-[#ff7aa888] bg-[#351324] px-2.5 py-1.5 text-[10.5px] text-[#ffd4e3] shrink-0">
                    {zipError}
                  </div>
                )}
                {zipWarnings.length > 0 && (
                  <div className="mt-2 rounded border border-[#fbbf2466] bg-[#2a1f0e] px-2.5 py-1.5 text-[10px] text-[#fde68a] max-h-16 overflow-y-auto shrink-0">
                    <div className="font-bold">일부 지원되지 않는 항목을 안전하게 건너뛰었습니다:</div>
                    {zipWarnings.slice(0, 5).map((w, i) => (
                      <div key={i} className="truncate">
                        • {w}
                      </div>
                    ))}
                    {zipWarnings.length > 5 && <div>외 {zipWarnings.length - 5}건</div>}
                  </div>
                )}

                {/* Registered Theme List */}
                <div className="mt-2.5 flex items-center justify-between gap-2 shrink-0">
                  <span className="text-[11px] font-bold text-[#bfe7f5]">
                    등록된 아이콘 테마 ({iconThemes.length})
                  </span>
                  {(currentPage.custom?.iconThemeId ||
                    currentInternalPage.buttons.some((b) => b.customIconDataUrl)) && (
                    <button
                      type="button"
                      onClick={handleClearThemePresetFromPage}
                      className="inline-flex items-center gap-1 rounded border border-[#e5a2ff55] bg-[#241335] px-2 py-0.5 text-[10px] font-semibold text-[#f0ccff] hover:border-[#e5a2ff] cursor-pointer"
                    >
                      <RotateCcw className="w-2.5 h-2.5" /> 현재 페이지 기본 아이콘 복원
                    </button>
                  )}
                </div>

                <div className="mt-1.5 flex-1 min-h-0 overflow-y-auto space-y-2 pr-1">
                  {iconThemes.length === 0 ? (
                    <div className="h-full min-h-[120px] flex flex-col items-center justify-center rounded border border-dashed border-[#80e5ee33] px-4 text-center text-[11px] text-[#8e82b5]">
                      <div>등록된 ZIP 아이콘 테마가 없습니다.</div>
                      <div className="mt-1 text-[10px] text-[#746b99]">
                        위 버튼으로 폴더가 포함된 ZIP 패키지를 불러오면 테마가 자동 생성됩니다.
                      </div>
                    </div>
                  ) : (
                    iconThemes.map((theme) => {
                      const isPageTheme = currentPage.custom?.iconThemeId === theme.id;
                      const matchedCount = theme.icons.filter(
                        (ic) => typeof ic.matchedSlotIndex === 'number'
                      ).length;
                      const isRenaming = renamingThemeId === theme.id;
                      const isConfirmingDelete = confirmDeleteThemeId === theme.id;
                      return (
                        <div
                          key={theme.id}
                          className={`rounded-lg border p-2.5 transition-colors ${
                            isPageTheme
                              ? 'border-[#00f3ff] bg-[#11293c]'
                              : 'border-[#80e5ee38] bg-[#110f24]'
                          }`}
                        >
                          <div className="flex items-center justify-between gap-2">
                            {isRenaming ? (
                              <div className="flex items-center gap-1.5 flex-1 min-w-0">
                                <input
                                  type="text"
                                  value={renamingThemeName}
                                  maxLength={64}
                                  autoFocus
                                  onChange={(e) => setRenamingThemeName(e.target.value)}
                                  onKeyDown={(e) => {
                                    if (e.key === 'Enter') handleCommitRenameTheme();
                                    if (e.key === 'Escape') {
                                      setRenamingThemeId(null);
                                      setRenamingThemeName('');
                                    }
                                  }}
                                  className="flex-1 min-w-0 rounded border border-[#00f3ff] bg-[#0b0e1e] px-2 py-0.5 text-xs text-white focus:outline-none"
                                />
                                <button
                                  type="button"
                                  onClick={handleCommitRenameTheme}
                                  className="rounded border border-[#00f3ff] bg-[#143448] px-2 py-0.5 text-[10px] font-bold text-white cursor-pointer"
                                >
                                  저장
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setRenamingThemeId(null)}
                                  className="rounded border border-[#80e5ee33] px-2 py-0.5 text-[10px] text-[#cbb4da] cursor-pointer"
                                >
                                  취소
                                </button>
                              </div>
                            ) : (
                              <div className="min-w-0 flex-1">
                                <div className="flex items-center gap-1.5">
                                  <span className="text-xs font-bold text-[#effbff] truncate">
                                    {theme.name}
                                  </span>
                                  {isPageTheme && (
                                    <span className="rounded border border-[#00f3ff88] bg-[#0f384d] px-1.5 py-0.5 font-mono text-[9px] font-bold text-[#9cf7ff] shrink-0">
                                      현재 페이지
                                    </span>
                                  )}
                                </div>
                                <div className="text-[10px] text-[#9eb5cc] mt-0.5">
                                  WebP 아이콘 {theme.icons.length}개 · 매크로 자동 매칭 {matchedCount}개
                                </div>
                              </div>
                            )}
                          </div>

                          {/* Preview Strip */}
                          <div className="mt-2 flex items-center gap-1.5 overflow-hidden">
                            {theme.icons.slice(0, 6).map((ic) => (
                              <div
                                key={ic.id}
                                className="w-7 h-7 rounded border border-[#80e5ee33] bg-[#0c1020] flex items-center justify-center p-0.5 shrink-0"
                                title={ic.fileName}
                              >
                                <StreamDeckButtonIcon
                                  iconId={ic.matchedIconId ?? 'browser'}
                                  customIconDataUrl={ic.imageRef}
                                  className="w-5 h-5"
                                />
                              </div>
                            ))}
                            {theme.icons.length > 6 && (
                              <span className="text-[10px] font-mono text-[#80e5ee] pl-1">
                                +{theme.icons.length - 6}
                              </span>
                            )}
                          </div>

                          {/* Actions */}
                          <div className="mt-2 pt-2 border-t border-[#80e5ee22] flex flex-wrap items-center justify-between gap-1.5">
                            <button
                              type="button"
                              onClick={() => handleApplyThemePresetToPage(theme)}
                              className="inline-flex items-center gap-1 rounded border border-[#00f3ff66] bg-[#133246] px-2.5 py-1 text-[10.5px] font-bold text-[#dcf9ff] hover:border-[#00f3ff] cursor-pointer"
                            >
                              <Check className="w-3 h-3 text-[#00f3ff]" />
                              {currentPage.name}에 테마 적용
                            </button>

                            <div className="flex items-center gap-1">
                              {!isRenaming && (
                                <button
                                  type="button"
                                  onClick={() => handleStartRenameTheme(theme)}
                                  className="inline-flex items-center gap-1 rounded border border-[#80e5ee44] bg-[#141a30] px-2 py-1 text-[10px] font-semibold text-[#c4e8f5] hover:border-[#00f3ff] cursor-pointer"
                                >
                                  <Pencil className="w-2.5 h-2.5" /> 이름 변경
                                </button>
                              )}
                              {isConfirmingDelete ? (
                                <>
                                  <button
                                    type="button"
                                    onClick={() => void handleDeleteThemeConfirm(theme.id)}
                                    className="rounded border border-[#ff7aa8] bg-[#45152b] px-2 py-1 text-[10px] font-bold text-[#ffd6e6] cursor-pointer"
                                  >
                                    삭제 확인
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => setConfirmDeleteThemeId(null)}
                                    className="rounded border border-[#80e5ee33] px-2 py-1 text-[10px] text-[#cbb4da] cursor-pointer"
                                  >
                                    취소
                                  </button>
                                </>
                              ) : (
                                <button
                                  type="button"
                                  onClick={() => setConfirmDeleteThemeId(theme.id)}
                                  className="inline-flex items-center gap-1 rounded border border-[#e5a2ff44] bg-[#241335] px-2 py-1 text-[10px] font-semibold text-[#f0ccff] hover:border-[#e5a2ff] cursor-pointer"
                                >
                                  <Trash2 className="w-2.5 h-2.5" /> 삭제
                                </button>
                              )}
                            </div>
                          </div>
                        </div>
                      );
                    })
                  )}
                </div>
              </section>
            </div>

            {/* Right 50%: Individual Icon Picker across Registered Themes & Single PNG Upload */}
            <section className="cyber-deck-panel">
              <div className="flex items-start justify-between gap-2 shrink-0">
                <div>
                  <div className="cyber-deck-panel-title">
                    <ImagePlus className="w-3.5 h-3.5 text-[#e5a2ff]" />
                    개별 아이콘 선택 · 버튼 {String(selectedSlot + 1).padStart(2, '0')} ({selectedButton.name})
                  </div>
                  <div className="cyber-deck-panel-sub">
                    등록된 아이콘 중 원하는 아이콘을 버튼에 지정하거나 개별 이미지를 업로드하세요 (PNG → WebP 자동 변환).
                  </div>
                </div>
                {uiFeedback && (
                  <span className="text-[10px] font-mono text-[#80e5ee] truncate max-w-[200px]">
                    {uiFeedback}
                  </span>
                )}
              </div>

              {/* Target Button Quick Selector + Individual Image Upload (PNG -> WebP) */}
              <div className="mt-2 rounded border border-[#80e5ee33] bg-[#0e1124] p-2 space-y-2 shrink-0">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2 min-w-0">
                    <div className="w-8 h-8 rounded border border-[#e5a2ff88] bg-[#141028] flex items-center justify-center shrink-0">
                      <StreamDeckButtonIcon
                        iconId={selectedButton.iconId}
                        customIconDataUrl={selectedButton.customIconDataUrl}
                        className="w-5 h-5"
                      />
                    </div>
                    <span className="text-[11px] font-bold text-white truncate">
                      대상 슬롯: {String(selectedSlot + 1).padStart(2, '0')} · {selectedButton.name}
                    </span>
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    <button
                      type="button"
                      disabled={isConvertingIcon}
                      onClick={() => fileInputRef.current?.click()}
                      title="PNG 선택 시 WebP로 자동 변환하여 등록합니다"
                      className="inline-flex items-center gap-1 rounded border border-[#80e5ee66] bg-[#142238] px-2.5 py-1 text-[10.5px] font-semibold text-[#d9f7ff] hover:border-[#00f3ff] disabled:opacity-50 cursor-pointer"
                    >
                      <Upload className="w-3 h-3" /> {isConvertingIcon ? '변환 중…' : '개별 이미지 (WebP)'}
                    </button>
                    {selectedButton.customIconDataUrl && (
                      <button
                        type="button"
                        onClick={() => {
                          updateSelectedButton((btn) => ({
                            ...btn,
                            customIconDataUrl: undefined,
                          }));
                          setUiFeedback('선택한 버튼의 기본 아이콘을 복원했습니다.');
                        }}
                        className="inline-flex items-center gap-1 rounded border border-[#e5a2ff55] bg-[#241335] px-2 py-1 text-[10.5px] font-semibold text-[#f0ccff] hover:border-[#e5a2ff] cursor-pointer"
                      >
                        <RotateCcw className="w-3 h-3" /> 기본 아이콘
                      </button>
                    )}
                  </div>
                </div>

                {/* Quick 15-Slot Strip */}
                <div className="grid grid-cols-5 sm:grid-cols-15 gap-1">
                  {currentInternalPage.buttons.slice(0, 15).map((btn, idx) => (
                    <button
                      key={btn.id}
                      type="button"
                      onClick={() => setSelectedSlot(idx)}
                      title={`슬롯 ${idx + 1}: ${btn.name}`}
                      className={`py-0.5 rounded border font-mono text-[9.5px] font-bold tabular-nums cursor-pointer ${
                        idx === selectedSlot
                          ? 'border-[#00f3ff] bg-[#143448] text-white'
                          : 'border-[#80e5ee28] bg-[#110f24] text-[#9eb5cc] hover:border-[#80e5ee77]'
                      }`}
                    >
                      {String(idx + 1).padStart(2, '0')}
                    </button>
                  ))}
                </div>
              </div>

              {/* Theme Filter Bar */}
              <div className="mt-2 flex flex-wrap items-center gap-1 shrink-0">
                <button
                  type="button"
                  onClick={() => setSelectedLibraryThemeFilter('all')}
                  className={`px-2 py-0.5 rounded border text-[10px] font-semibold cursor-pointer ${
                    selectedLibraryThemeFilter === 'all'
                      ? 'border-[#00f3ff] bg-[#143448] text-white'
                      : 'border-[#80e5ee33] bg-[#110f24] text-[#b4a7d6]'
                  }`}
                >
                  전체 ({iconThemes.reduce((acc, t) => acc + t.icons.length, 0)})
                </button>
                {iconThemes.map((t) => (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() => setSelectedLibraryThemeFilter(t.id)}
                    className={`px-2 py-0.5 rounded border text-[10px] font-semibold truncate max-w-[140px] cursor-pointer ${
                      selectedLibraryThemeFilter === t.id
                        ? 'border-[#00f3ff] bg-[#143448] text-white'
                        : 'border-[#80e5ee33] bg-[#110f24] text-[#b4a7d6]'
                    }`}
                  >
                    {t.name} ({t.icons.length})
                  </button>
                ))}
              </div>

              {/* Registered Icons Grid */}
              <div className="mt-2 flex-1 min-h-0 overflow-y-auto pr-1">
                {(() => {
                  const visibleIcons = iconThemes
                    .filter(
                      (t) =>
                        selectedLibraryThemeFilter === 'all' ||
                        t.id === selectedLibraryThemeFilter
                    )
                    .flatMap((t) =>
                      t.icons.map((ic) => ({ ...ic, themeName: t.name }))
                    );
                  if (visibleIcons.length === 0) {
                    return (
                      <div className="h-full min-h-[120px] flex items-center justify-center rounded border border-dashed border-[#80e5ee33] text-[11px] text-[#8e82b5]">
                        표시할 등록 아이콘이 없습니다. 왼쪽에서 ZIP 패키지를 등록하거나 개별 이미지를 업로드하세요.
                      </div>
                    );
                  }
                  return (
                    <div className="grid grid-cols-4 sm:grid-cols-5 gap-2 content-start">
                      {visibleIcons.map((ic) => {
                        const isAssigned = selectedButton.customIconDataUrl === ic.imageRef;
                        return (
                          <button
                            key={ic.id}
                            type="button"
                            onClick={() => {
                              updateSelectedButton((btn) => ({
                                ...btn,
                                customIconDataUrl: ic.imageRef,
                              }));
                              setUiFeedback(
                                `슬롯 ${String(selectedSlot + 1).padStart(2, '0')}에 "${ic.fileName}" 아이콘을 적용했습니다.`
                              );
                            }}
                            title={`${ic.themeName} / ${ic.fileName}${
                              typeof ic.matchedSlotIndex === 'number'
                                ? ` (자동매칭 #${String(ic.matchedSlotIndex + 1).padStart(2, '0')})`
                                : ''
                            }`}
                            className={`relative rounded-lg border p-1.5 flex flex-col items-center justify-center gap-1 cursor-pointer transition-all ${
                              isAssigned
                                ? 'border-[#00f3ff] bg-[#143448] shadow-[0_0_10px_rgba(0,243,255,0.35)]'
                                : 'border-[#80e5ee33] bg-[#100d22] hover:border-[#00f3ff88] hover:bg-[#151230]'
                            }`}
                          >
                            {typeof ic.matchedSlotIndex === 'number' && (
                              <span className="absolute top-0.5 right-1 font-mono text-[8px] font-bold text-[#80e5ee]/90 tabular-nums">
                                #{String(ic.matchedSlotIndex + 1).padStart(2, '0')}
                              </span>
                            )}
                            <div className="w-8 h-8 flex items-center justify-center">
                              <StreamDeckButtonIcon
                                iconId={ic.matchedIconId ?? 'browser'}
                                customIconDataUrl={ic.imageRef}
                                className="w-7 h-7"
                              />
                            </div>
                            <span className="w-full truncate text-center text-[9px] font-semibold text-[#e6f6ff]">
                              {ic.baseName}
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  );
                })()}
              </div>

              <div className="mt-3 pt-2.5 border-t border-[#80e5ee22] shrink-0">
                <button
                  type="button"
                  onClick={() => {
                    const error = onApply({
                      ...draft,
                      activePageIndex: Math.min(pageIndex, draft.pages.length - 1),
                    });
                    if (error) setUiFeedback(`저장 실패: ${error}`);
                  }}
                  className="w-full inline-flex items-center justify-center gap-2 rounded-lg border-2 border-[#00f3ff] bg-gradient-to-r from-[#0e3245] via-[#154560] to-[#0e3245] py-2.5 text-xs font-extrabold tracking-wide text-[#f2fdff] shadow-[0_0_20px_rgba(0,243,255,0.45),inset_0_0_12px_rgba(0,243,255,0.22)] hover:shadow-[0_0_26px_rgba(0,243,255,0.68)] hover:brightness-110 transition-all whitespace-nowrap cursor-pointer"
                >
                  <Check className="w-4 h-4 text-[#00f3ff] shrink-0" /> 저장 및 적용
                </button>
              </div>
            </section>
          </div>
        ) : showPageCustom ? (
          <div className="cyber-deck-settings-body">
            {/* Left 50%: Custom Page Target & Independent Internal Page Count */}
            <div className="cyber-deck-settings-left">
              <section className="cyber-deck-panel">
                <div className="flex items-start justify-between gap-2 shrink-0">
                  <div>
                    <div className="cyber-deck-panel-title">
                      <span className="text-[#e5a2ff] font-mono">//</span> 페이지 커스텀 · 커스텀 페이지
                    </div>
                    <div className="cyber-deck-panel-sub">
                      최대 {MAX_CUSTOM_PAGES}개 커스텀 페이지와 각 페이지의 내부 장수를 독립 관리합니다.
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => setShowPageCustom(false)}
                    className="inline-flex items-center gap-1 rounded border border-[#80e5ee55] bg-[#142033] px-2 py-1 text-[10.5px] font-semibold text-[#c7f3ff] hover:border-[#00f3ff] whitespace-nowrap cursor-pointer shrink-0"
                  >
                    <ChevronLeft className="w-3 h-3" /> 버튼 · 매크로 설정
                  </button>
                </div>

                {/* Top Custom Page Tabs (max 3) */}
                <div className="mt-2.5 flex flex-wrap items-center justify-between gap-1.5 shrink-0">
                  <div className="flex flex-wrap items-center gap-1.5">
                    {draft.pages.map((p, idx) => (
                      <button
                        key={p.id}
                        type="button"
                        onClick={() => selectCustomPage(idx)}
                        className={`px-2.5 py-1 rounded border text-[11px] font-bold whitespace-nowrap cursor-pointer transition-colors ${
                          idx === pageIndex
                            ? 'border-[#00f3ff] bg-[#143448] text-white shadow-[0_0_10px_rgba(0,243,255,0.28)]'
                            : 'border-[#80e5ee33] bg-[#110f24] text-[#b4a7d6] hover:border-[#80e5ee88]'
                        }`}
                      >
                        {p.name || `PAGE ${idx + 1}`}
                      </button>
                    ))}
                    {draft.pages.length < MAX_CUSTOM_PAGES && (
                      <button
                        type="button"
                        onClick={handleAddCustomPage}
                        className="inline-flex items-center gap-1 px-2 py-1 rounded border border-dashed border-[#80e5ee55] text-[10.5px] text-[#80e5ee] hover:border-[#00f3ff] cursor-pointer"
                      >
                        <Plus className="w-3 h-3" /> ADD PAGE
                      </button>
                    )}
                  </div>
                  {draft.pages.length > MIN_CUSTOM_PAGES && (
                    <button
                      type="button"
                      onClick={handleDeleteCustomPage}
                      className="inline-flex items-center gap-1 rounded border border-[#e5a2ff55] bg-[#241335] px-2 py-1 text-[10.5px] font-semibold text-[#f0ccff] hover:border-[#e5a2ff] whitespace-nowrap cursor-pointer"
                    >
                      <Trash2 className="w-3 h-3" /> 커스텀 삭제
                    </button>
                  )}
                </div>

                {/* Independent Internal Page Count for Selected Custom Page */}
                <div className="mt-2 flex items-center justify-between gap-2 rounded border border-[#80e5ee33] bg-[#0e1124] px-2.5 py-1.5 shrink-0">
                  <span className="text-[11px] font-semibold text-[#bfe7f5] whitespace-nowrap">
                    {currentPage.name} 내부 페이지 장수
                  </span>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      aria-label="내부 페이지 장수 감소"
                      disabled={internalPages.length <= MIN_INTERNAL_PAGES}
                      onClick={() => handleSetInternalPageCount(internalPages.length - 1)}
                      className="cyber-deck-page-btn !w-6 !h-6 shrink-0"
                    >
                      <Minus className="w-3 h-3" />
                    </button>
                    <select
                      aria-label="선택한 커스텀 페이지의 내부 페이지 장수"
                      value={internalPages.length}
                      onChange={(e) => handleSetInternalPageCount(Number(e.target.value))}
                      className="h-6 rounded border border-[#80e5ee55] bg-[#110e24] px-2 font-mono text-[11px] font-bold text-[#effbff] tabular-nums focus:border-[#00f3ff] focus:outline-none cursor-pointer"
                    >
                      {Array.from(
                        { length: MAX_INTERNAL_PAGES - MIN_INTERNAL_PAGES + 1 },
                        (_, idx) => MIN_INTERNAL_PAGES + idx
                      ).map((count) => (
                        <option key={count} value={count}>
                          {count}장
                        </option>
                      ))}
                    </select>
                    <button
                      type="button"
                      aria-label="내부 페이지 장수 증가"
                      disabled={internalPages.length >= MAX_INTERNAL_PAGES}
                      onClick={() => handleSetInternalPageCount(internalPages.length + 1, true)}
                      className="cyber-deck-page-btn !w-6 !h-6 shrink-0"
                    >
                      <Plus className="w-3 h-3" />
                    </button>
                  </div>
                </div>

                {/* Page Name + Per-Page Theme Override */}
                <div className="mt-3 space-y-3 flex-1 min-h-0 overflow-y-auto pr-1">
                  <label className="block text-[11px] text-[#bfe7f5]">
                    커스텀 페이지 이름
                    <input
                      type="text"
                      maxLength={16}
                      value={currentPage.name}
                      onChange={(e) => updateCurrentPageName(e.target.value)}
                      className="mt-1 w-full rounded border border-[#80e5ee55] bg-[#0b0e1e] px-2.5 py-1.5 text-xs text-white focus:border-[#00f3ff] focus:outline-none"
                    />
                  </label>

                  <div>
                    <div className="text-[11px] text-[#bfe7f5] mb-1.5">페이지 전용 테마</div>
                    <div className="grid grid-cols-2 gap-1.5">
                      {(
                        [
                          { id: undefined, label: '기본 테마 따름' },
                          { id: 'theme1', label: '테마 1 (디지털 가든)' },
                          { id: 'theme2', label: '테마 2 (커스텀 페이지 2)' },
                          { id: 'theme3', label: '테마 3 (커스텀 페이지 3)' },
                        ] as ReadonlyArray<{ id: DeckThemeId | undefined; label: string }>
                      ).map((opt) => {
                        const isSelected = (currentPage.custom?.themeOverride ?? undefined) === opt.id;
                        return (
                          <button
                            key={opt.id ?? 'inherit'}
                            type="button"
                            onClick={() =>
                              updateCurrentPageCustom((c) => ({ ...c, themeOverride: opt.id }))
                            }
                            className={`px-2.5 py-1.5 rounded border text-[11px] font-semibold text-left cursor-pointer transition-colors ${
                              isSelected
                                ? 'border-[#e5a2ff] bg-[#2c1945] text-white'
                                : 'border-[#b085cd44] bg-[#141028] text-[#cbb4da] hover:border-[#e5a2ff88]'
                            }`}
                          >
                            {opt.label}
                          </button>
                        );
                      })}
                    </div>
                    <div className="mt-2 grid grid-cols-1 gap-1.5">
                      <button
                        type="button"
                        onClick={() => {
                          const official2 = STREAM_DECK_OFFICIAL_LAYOUTS['custom-page-2'];
                          const nextPages = [...draft.pages];
                          while (nextPages.length < 2 && nextPages.length < MAX_CUSTOM_PAGES) {
                            nextPages.push(createDefaultPage(nextPages.length + 1, false));
                          }
                          nextPages[1] = {
                            ...nextPages[1],
                            custom: {
                              ...nextPages[1].custom,
                              themeOverride: official2.themeId,
                              customBgDataUrl: undefined,
                            },
                          };
                          setDraft((prev) => ({
                            ...prev,
                            pages: nextPages,
                          }));
                          selectCustomPage(1, nextPages);
                          setUiFeedback(`${official2.label} 레이아웃을 페이지 2에 적용했습니다.`);
                        }}
                        className="w-full inline-flex items-center justify-center gap-1.5 rounded border border-[#00f3ff66] bg-[#10283b] py-1.5 text-[11px] font-bold text-[#c7f5ff] hover:border-[#00f3ff] hover:bg-[#163852] cursor-pointer transition-colors"
                      >
                        <LayoutTemplate className="w-3.5 h-3.5 text-[#00f3ff]" />
                        공식 커스텀 페이지 2 레이아웃 등록 · 적용
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          const official3 = STREAM_DECK_OFFICIAL_LAYOUTS['custom-page-3'];
                          const nextPages = [...draft.pages];
                          while (nextPages.length < 3 && nextPages.length < MAX_CUSTOM_PAGES) {
                            nextPages.push(createDefaultPage(nextPages.length + 1, false));
                          }
                          nextPages[2] = {
                            ...nextPages[2],
                            custom: {
                              ...nextPages[2].custom,
                              themeOverride: official3.themeId,
                              customBgDataUrl: undefined,
                            },
                          };
                          setDraft((prev) => ({
                            ...prev,
                            pages: nextPages,
                          }));
                          selectCustomPage(2, nextPages);
                          setUiFeedback(`${official3.label} 레이아웃을 페이지 3에 적용했습니다.`);
                        }}
                        className="w-full inline-flex items-center justify-center gap-1.5 rounded border border-[#e5a2ff66] bg-[#241338] py-1.5 text-[11px] font-bold text-[#f4d9ff] hover:border-[#e5a2ff] hover:bg-[#321b4d] cursor-pointer transition-colors"
                      >
                        <LayoutTemplate className="w-3.5 h-3.5 text-[#e5a2ff]" />
                        공식 커스텀 페이지 3 레이아웃 등록 · 적용
                      </button>
                    </div>
                  </div>

                  {/* Per-Page Icon Theme Preset Selection */}
                  <div>
                    <div className="flex items-center justify-between text-[11px] text-[#bfe7f5] mb-1.5">
                      <span>페이지 아이콘 테마 프리셋</span>
                      <button
                        type="button"
                        onClick={() => {
                          setShowPageCustom(false);
                          setShowIconLibrary(true);
                        }}
                        className="text-[10.5px] text-[#80e5ee] hover:underline cursor-pointer"
                      >
                        ZIP 라이브러리 관리 →
                      </button>
                    </div>
                    <div className="grid grid-cols-2 gap-1.5">
                      <button
                        type="button"
                        onClick={handleClearThemePresetFromPage}
                        className={`px-2.5 py-1.5 rounded border text-[11px] font-semibold text-left cursor-pointer transition-colors ${
                          !currentPage.custom?.iconThemeId
                            ? 'border-[#00f3ff] bg-[#143448] text-white'
                            : 'border-[#80e5ee33] bg-[#141028] text-[#cbb4da] hover:border-[#80e5ee88]'
                        }`}
                      >
                        기본 벡터 아이콘
                      </button>
                      {iconThemes.map((theme) => {
                        const isSelected = currentPage.custom?.iconThemeId === theme.id;
                        return (
                          <button
                            key={theme.id}
                            type="button"
                            onClick={() => handleApplyThemePresetToPage(theme)}
                            title={`${theme.name} (${theme.icons.length}개 아이콘)`}
                            className={`px-2.5 py-1.5 rounded border text-[11px] font-semibold text-left truncate cursor-pointer transition-colors ${
                              isSelected
                                ? 'border-[#00f3ff] bg-[#143448] text-white'
                                : 'border-[#80e5ee33] bg-[#141028] text-[#cbb4da] hover:border-[#80e5ee88]'
                            }`}
                          >
                            {theme.name} ({theme.icons.length})
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  <div>
                    <div className="flex items-center justify-between text-[11px] text-[#bfe7f5] mb-1.5">
                      <span>페이지 전용 배경 이미지</span>
                      {currentPage.custom?.customBgDataUrl && (
                        <button
                          type="button"
                          onClick={() => {
                            updateCurrentPageCustom((c) => ({ ...c, customBgDataUrl: undefined }));
                            setUiFeedback('기본 배경으로 복원했습니다.');
                          }}
                          className="text-[10.5px] text-[#f0b4ff] hover:underline cursor-pointer"
                        >
                          배경 초기화
                        </button>
                      )}
                    </div>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => bgFileInputRef.current?.click()}
                        className="flex-1 inline-flex items-center justify-center gap-1.5 rounded border border-[#80e5ee66] bg-[#142238] py-2 text-[11px] font-semibold text-[#d9f7ff] hover:border-[#00f3ff] cursor-pointer"
                      >
                        <ImagePlus className="w-3.5 h-3.5" />
                        {currentPage.custom?.customBgDataUrl ? '배경 이미지 변경' : '배경 이미지 업로드'}
                      </button>
                      <input
                        ref={bgFileInputRef}
                        type="file"
                        accept="image/png,image/jpeg,image/webp,image/*"
                        className="hidden"
                        onChange={handleCustomBgUpload}
                      />
                    </div>
                    {currentPage.custom?.customBgDataUrl && (
                      <div
                        className="mt-2 h-20 w-full rounded border border-[#80e5ee55] bg-cover bg-center"
                        style={{ backgroundImage: `url('${currentPage.custom.customBgDataUrl}')` }}
                      />
                    )}
                  </div>
                </div>
              </section>
            </div>

            {/* Right 50%: Button Display Styling & Live Preview */}
            <section className="cyber-deck-panel">
              <div className="flex items-start justify-between gap-2 shrink-0">
                <div>
                  <div className="cyber-deck-panel-title">
                    <Palette className="w-3.5 h-3.5 text-[#00f3ff]" />
                    페이지 스타일 · 미리보기
                  </div>
                  <div className="cyber-deck-panel-sub">
                    버튼 투명도, 아이콘 크기, 라벨 표시 방식을 세부 조정합니다.
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    updateCurrentPageCustom(() => undefined);
                    setUiFeedback('현재 페이지 커스텀 스타일을 초기화했습니다.');
                  }}
                  className="inline-flex items-center gap-1 rounded border border-[#e5a2ff55] bg-[#241335] px-2 py-1 text-[10.5px] font-semibold text-[#f0ccff] hover:border-[#e5a2ff] whitespace-nowrap cursor-pointer shrink-0"
                >
                  <RotateCcw className="w-3 h-3" /> 초기화
                </button>
              </div>

              <div className="mt-3 space-y-3 flex-1 min-h-0 overflow-y-auto pr-1">
                {/* Mini Preview Card */}
                <div
                  className="relative rounded-lg border border-[#80e5ee55] p-3 overflow-hidden"
                  style={{
                    backgroundImage: currentPage.custom?.customBgDataUrl
                      ? `url('${currentPage.custom.customBgDataUrl}')`
                      : `url('/streamdeck/backgrounds/${
                          currentPage.custom?.themeOverride ?? draft.settings.theme ?? 'theme1'
                        }_approx.png?v=5')`,
                    backgroundSize: 'cover',
                    backgroundPosition: 'center',
                  }}
                >
                  <div className="grid grid-cols-5 gap-1.5">
                    {currentInternalPage.buttons.slice(0, 5).map((btn) => (
                      <div
                        key={btn.id}
                        className="rounded-md border border-white/60 bg-[#3a6c8e]/75 px-1 py-1.5 flex flex-col items-center justify-center gap-0.5"
                        style={{
                          opacity: (currentPage.custom?.cardOpacity ?? draft.settings.brightness) / 100,
                        }}
                      >
                        <span
                          className="inline-flex items-center justify-center"
                          style={{
                            transform: `scale(${(currentPage.custom?.iconScale ?? 100) / 100})`,
                          }}
                        >
                          <StreamDeckButtonIcon
                            iconId={btn.iconId}
                            customIconDataUrl={btn.customIconDataUrl}
                            className="w-4 h-4"
                            variant={
                              ['theme1', 'theme2', 'theme3'].includes(
                                currentPage.custom?.themeOverride ?? draft.settings.theme ?? 'theme1'
                              )
                                ? 'crisp-white'
                                : 'neon'
                            }
                          />
                        </span>
                      </div>
                    ))}
                  </div>
                </div>

                <label className="block text-[11px] text-[#bfe7f5] tabular-nums">
                  버튼 불투명도 ({currentPage.custom?.cardOpacity ?? draft.settings.brightness}%)
                  <input
                    type="range"
                    min={40}
                    max={100}
                    value={currentPage.custom?.cardOpacity ?? draft.settings.brightness}
                    onChange={(e) =>
                      updateCurrentPageCustom((c) => ({
                        ...c,
                        cardOpacity: Number(e.target.value),
                      }))
                    }
                    className="mt-1 w-full accent-[#80e5ee]"
                  />
                </label>

                <label className="block text-[11px] text-[#bfe7f5] tabular-nums">
                  아이콘 크기 배율 ({currentPage.custom?.iconScale ?? 100}%)
                  <input
                    type="range"
                    min={80}
                    max={200}
                    value={currentPage.custom?.iconScale ?? 100}
                    onChange={(e) =>
                      updateCurrentPageCustom((c) => ({
                        ...c,
                        iconScale: Number(e.target.value),
                      }))
                    }
                    className="mt-1 w-full accent-[#e5a2ff]"
                  />
                </label>

                <div className="grid grid-cols-2 gap-2.5 items-center">
                  <div>
                    <div className="text-[11px] text-[#bfe7f5] mb-1">버튼 이름(라벨) 표시</div>
                    <button
                      type="button"
                      onClick={() =>
                        updateCurrentPageCustom((c) => ({
                          ...c,
                          showLabels: c.showLabels === false ? true : false,
                        }))
                      }
                      className={`w-full px-2.5 py-1.5 rounded border text-[11px] font-semibold cursor-pointer ${
                        currentPage.custom?.showLabels !== false
                          ? 'border-[#00f3ff] bg-[#143448] text-white'
                          : 'border-[#b085cd44] bg-[#141028] text-[#cbb4da]'
                      }`}
                    >
                      {currentPage.custom?.showLabels !== false ? '라벨 표시 ON' : '라벨 숨김 OFF'}
                    </button>
                  </div>

                  <label className="block text-[11px] text-[#bfe7f5]">
                    라벨 색상
                    <div className="mt-1 flex items-center gap-2">
                      <input
                        type="color"
                        value={currentPage.custom?.labelColor || '#ffffff'}
                        onChange={(e) =>
                          updateCurrentPageCustom((c) => ({
                            ...c,
                            labelColor: e.target.value,
                          }))
                        }
                        className="h-7 w-10 rounded border border-[#80e5ee55] bg-transparent cursor-pointer"
                      />
                      <span className="font-mono text-[11px] text-[#d6f5ff]">
                        {(currentPage.custom?.labelColor || '#ffffff').toUpperCase()}
                      </span>
                    </div>
                  </label>
                </div>
              </div>

              <div className="mt-3 pt-2.5 border-t border-[#80e5ee22] shrink-0">
                <button
                  type="button"
                  onClick={() => {
                    const error = onApply({
                      ...draft,
                      activePageIndex: Math.min(pageIndex, draft.pages.length - 1),
                    });
                    if (error) setUiFeedback(`저장 실패: ${error}`);
                  }}
                  className="w-full inline-flex items-center justify-center gap-2 rounded-lg border-2 border-[#00f3ff] bg-gradient-to-r from-[#0e3245] via-[#154560] to-[#0e3245] py-2.5 text-xs font-extrabold tracking-wide text-[#f2fdff] shadow-[0_0_20px_rgba(0,243,255,0.45),inset_0_0_12px_rgba(0,243,255,0.22)] hover:shadow-[0_0_26px_rgba(0,243,255,0.68)] hover:brightness-110 transition-all whitespace-nowrap cursor-pointer"
                >
                  <Check className="w-4 h-4 text-[#00f3ff] shrink-0" /> 저장 및 적용
                </button>
              </div>
            </section>
          </div>
        ) : (
        <div className="cyber-deck-settings-body">
          {/* Left 50%: Top 50% + Bottom 50% */}
          <div className="cyber-deck-settings-left">
            {/* Top-Left: Button Selection & Icon Settings */}
            <section className="cyber-deck-panel">
              <div className="flex items-start justify-between gap-2 shrink-0">
                <div>
                  <div className="cyber-deck-panel-title">
                    <span className="text-[#80e5ee] font-mono">//</span> 버튼 선택 및 아이콘 설정
                  </div>
                  <div className="cyber-deck-panel-sub">
                    커스텀 페이지와 내부 매크로 페이지를 독립 관리합니다.
                  </div>
                </div>
                {uiFeedback && (
                  <span className="text-[10px] font-mono text-[#80e5ee] truncate max-w-[180px]">
                    {uiFeedback}
                  </span>
                )}
              </div>

              {/* Independent Custom Page Selector (Max 3) */}
              <div className="mt-1.5 flex flex-wrap items-center justify-between gap-1 rounded border border-[#80e5ee22] bg-[#0d1022] px-2 py-1 shrink-0">
                <div className="flex items-center gap-1 flex-wrap">
                  <span className="text-[9.5px] font-semibold text-[#80e5ee] whitespace-nowrap mr-0.5">
                    커스텀
                  </span>
                  {draft.pages.map((p, idx) => (
                    <button
                      key={p.id}
                      type="button"
                      onClick={() => selectCustomPage(idx)}
                      className={`px-1.5 py-0.5 rounded border text-[9.5px] font-bold whitespace-nowrap cursor-pointer transition-colors ${
                        idx === pageIndex
                          ? 'border-[#00f3ff] bg-[#143448] text-white'
                          : 'border-[#80e5ee33] bg-[#110f24] text-[#b4a7d6] hover:border-[#80e5ee88]'
                      }`}
                    >
                      {p.name || `PAGE ${idx + 1}`}
                    </button>
                  ))}
                  {draft.pages.length < MAX_CUSTOM_PAGES && (
                    <button
                      type="button"
                      onClick={handleAddCustomPage}
                      title="커스텀 페이지 추가 (최대 3개)"
                      className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded border border-dashed border-[#80e5ee55] text-[9.5px] font-semibold text-[#80e5ee] hover:border-[#00f3ff] cursor-pointer"
                    >
                      <Plus className="w-2.5 h-2.5" /> ADD
                    </button>
                  )}
                </div>
                {draft.pages.length > MIN_CUSTOM_PAGES && (
                  <button
                    type="button"
                    onClick={handleDeleteCustomPage}
                    title="선택한 커스텀 페이지 삭제"
                    className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded border border-[#e5a2ff44] bg-[#241335] text-[9.5px] font-semibold text-[#f0ccff] hover:border-[#e5a2ff] cursor-pointer shrink-0"
                  >
                    <Trash2 className="w-2.5 h-2.5" /> 삭제
                  </button>
                )}
              </div>

              <div className="mt-2 flex-1 min-h-0 grid grid-cols-1 md:grid-cols-[1.4fr_1fr] gap-2.5 items-stretch overflow-hidden">
                {/* 5x3 Responsive Grid System with High Readability */}
                <div className="min-h-0 overflow-y-auto pr-0.5 flex items-center">
                  <div className="grid grid-cols-3 sm:grid-cols-5 gap-1.5 w-full content-start">
                    {currentInternalPage.buttons.map((btn, idx) => {
                      const isSelected = idx === selectedSlot;
                      return (
                        <button
                          key={btn.id}
                          type="button"
                          onClick={() => setSelectedSlot(idx)}
                          className={`relative min-h-[46px] rounded-md border flex flex-col items-center justify-center pt-3 pb-1 px-1 cursor-pointer transition-all ${
                            isSelected
                              ? 'border-[#00f3ff] bg-[#163448] shadow-[0_0_12px_rgba(0,243,255,0.42)] text-white z-10'
                              : 'border-[#80e5ee33] bg-[#100d22] text-[#cbb8e6] hover:border-[#00f3ff88] hover:bg-[#151230]'
                          }`}
                          title={`슬롯 ${idx + 1}: ${btn.name}`}
                        >
                          <span className="absolute top-0.5 left-1 font-mono text-[8px] font-bold text-[#80e5ee]/90 tabular-nums leading-none pointer-events-none">
                            {String(idx + 1).padStart(2, '0')}
                          </span>
                          <StreamDeckButtonIcon
                            iconId={btn.iconId}
                            customIconDataUrl={btn.customIconDataUrl}
                            className="w-4 h-4 text-[#d5f6ff] shrink-0"
                          />
                          <span className="mt-0.5 text-[8.5px] font-bold tracking-tight text-[#f0eeff] truncate max-w-full leading-tight">
                            {btn.name}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* Selected Button Inspector (Compact Non-Overlapping Layout) */}
                <div className="flex flex-col justify-between gap-2 min-h-0 overflow-y-auto border-t md:border-t-0 md:border-l border-[#80e5ee22] pt-2 md:pt-0 md:pl-2.5">
                  <div className="flex items-center gap-2.5 shrink-0">
                    <div className="w-12 h-12 shrink-0 rounded-lg border-2 border-[#e5a2ff]/85 bg-[#141028] flex flex-col items-center justify-center shadow-[0_0_12px_rgba(229,162,255,0.25)]">
                      <StreamDeckButtonIcon
                        iconId={selectedButton.iconId}
                        customIconDataUrl={selectedButton.customIconDataUrl}
                        className="w-6 h-6 text-[#d9f7ff]"
                      />
                      <span className="text-[8.5px] font-mono tabular-nums text-[#e9d8ff] leading-none mt-0.5">
                        {String(selectedSlot + 1).padStart(2, '0')}
                      </span>
                    </div>
                    <label className="block flex-1 min-w-0 text-[10px] text-[#b4a7d6]">
                      버튼 이름
                      <input
                        type="text"
                        value={selectedButton.name}
                        maxLength={16}
                        onChange={(e) =>
                          updateSelectedButton((btn) => ({ ...btn, name: e.target.value }))
                        }
                        className="mt-1 w-full rounded border border-[#80e5ee55] bg-[#0e0b1f] px-2 py-1 text-xs text-white focus:border-[#00f3ff] focus:outline-none"
                      />
                    </label>
                  </div>

                  <div className="shrink-0">
                    <div className="text-[10px] text-[#b4a7d6] mb-1">아이콘 변경</div>
                    <div className="grid grid-cols-2 gap-1.5">
                      <button
                        type="button"
                        disabled={isConvertingIcon}
                        onClick={() => fileInputRef.current?.click()}
                        title="PNG 선택 시 WebP로 자동 변환하여 등록합니다"
                        className="inline-flex items-center justify-center gap-1 rounded border border-[#80e5ee55] bg-[#141d33] py-1.5 text-[10.5px] font-semibold text-[#d5f6ff] hover:border-[#00f3ff] disabled:opacity-50 whitespace-nowrap cursor-pointer"
                      >
                        <ImagePlus className="w-3.5 h-3.5 shrink-0" /> {isConvertingIcon ? '변환 중…' : '이미지'}
                      </button>
                      <button
                        type="button"
                        onClick={() => setShowIconPicker((v) => !v)}
                        title="기본 아이콘 선택"
                        className="inline-flex items-center justify-center gap-1 rounded border border-[#e5a2ff55] bg-[#211333] py-1.5 text-[10.5px] font-semibold text-[#f0d3ff] hover:border-[#e5a2ff] whitespace-nowrap cursor-pointer"
                      >
                        <RefreshCw className="w-3.5 h-3.5 shrink-0" /> 기본
                      </button>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        setShowIconLibrary(true);
                        setShowPageCustom(false);
                      }}
                      title="ZIP 아이콘 패키지 일괄 등록 및 아이콘 라이브러리 열기"
                      className="mt-1.5 w-full inline-flex items-center justify-center gap-1 rounded border border-[#00f3ff55] bg-[#102438] py-1 text-[10.5px] font-semibold text-[#c7f5ff] hover:border-[#00f3ff] whitespace-nowrap cursor-pointer"
                    >
                      <FolderArchive className="w-3 h-3 shrink-0 text-[#00f3ff]" /> 아이콘 라이브러리 · ZIP
                    </button>
                  </div>
                </div>
              </div>

              {/* Full-Width Compact Internal Page Controls Bar (per Custom Page) */}
              <div className="mt-2 pt-2 border-t border-[#80e5ee22] flex flex-wrap items-center justify-between gap-1.5 shrink-0">
                <div className="flex items-center gap-1 shrink-0">
                  <button
                    type="button"
                    disabled={safeInternalIndex === 0}
                    onClick={() => selectInternalPage(safeInternalIndex - 1)}
                    aria-label="이전 내부 페이지"
                    className="cyber-deck-page-btn !w-5 !h-5 shrink-0"
                  >
                    <ChevronLeft className="w-3 h-3" />
                  </button>
                  <span className="px-1.5 py-0.5 rounded border border-[#80e5ee44] bg-[#110e24] font-mono text-[10px] font-bold tabular-nums whitespace-nowrap shrink-0">
                    내부 {safeInternalIndex + 1} / {internalPages.length}
                  </span>
                  <button
                    type="button"
                    disabled={safeInternalIndex >= internalPages.length - 1}
                    onClick={() => selectInternalPage(safeInternalIndex + 1)}
                    aria-label="다음 내부 페이지"
                    className="cyber-deck-page-btn !w-5 !h-5 shrink-0"
                  >
                    <ChevronRight className="w-3 h-3" />
                  </button>
                </div>

                <div className="flex items-center gap-1 shrink-0">
                  <span className="text-[10px] font-semibold text-[#9ed9eb] whitespace-nowrap">
                    내부 장수
                  </span>
                  <button
                    type="button"
                    aria-label="내부 페이지 장수 줄이기"
                    disabled={internalPages.length <= MIN_INTERNAL_PAGES}
                    onClick={() => handleSetInternalPageCount(internalPages.length - 1)}
                    className="cyber-deck-page-btn !w-5 !h-5 shrink-0"
                  >
                    <Minus className="w-2.5 h-2.5" />
                  </button>
                  <select
                    aria-label="현재 커스텀 페이지 내부 장수"
                    value={internalPages.length}
                    onChange={(e) => handleSetInternalPageCount(Number(e.target.value))}
                    className="h-5 rounded border border-[#80e5ee55] bg-[#110e24] px-1 font-mono text-[10px] font-bold text-[#effbff] tabular-nums focus:border-[#00f3ff] focus:outline-none cursor-pointer"
                  >
                    {Array.from(
                      { length: MAX_INTERNAL_PAGES - MIN_INTERNAL_PAGES + 1 },
                      (_, idx) => MIN_INTERNAL_PAGES + idx
                    ).map((count) => (
                      <option key={count} value={count}>
                        {count}장
                      </option>
                    ))}
                  </select>
                  <button
                    type="button"
                    aria-label="내부 페이지 장수 늘리기"
                    disabled={internalPages.length >= MAX_INTERNAL_PAGES}
                    onClick={handleAddInternalPage}
                    className="cyber-deck-page-btn !w-5 !h-5 shrink-0"
                  >
                    <Plus className="w-2.5 h-2.5" />
                  </button>
                  <button
                    type="button"
                    disabled={internalPages.length <= MIN_INTERNAL_PAGES}
                    onClick={handleDeleteCurrentInternalPage}
                    title="현재 내부 페이지 삭제"
                    aria-label="현재 내부 페이지 삭제"
                    className="inline-flex items-center gap-0.5 rounded border border-[#e5a2ff55] bg-[#241335] px-1.5 py-0.5 text-[10px] font-semibold text-[#f0ccff] hover:border-[#e5a2ff] disabled:opacity-40 whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    <Trash2 className="w-2.5 h-2.5 shrink-0" /> 삭제
                  </button>
                </div>
              </div>

              {showIconPicker && (
                <div className="mt-2 pt-2 border-t border-[#80e5ee33] flex flex-wrap gap-1 shrink-0">
                  {DEFAULT_BUTTON_PRESETS.map((preset) => (
                    <button
                      key={preset.iconId}
                      type="button"
                      title={preset.name}
                      onClick={() => {
                        updateSelectedButton((btn) => ({
                          ...btn,
                          iconId: preset.iconId as StreamDeckIconId,
                          customIconDataUrl: undefined,
                        }));
                        setShowIconPicker(false);
                      }}
                      className={`p-1.5 rounded border cursor-pointer ${
                        !selectedButton.customIconDataUrl && selectedButton.iconId === preset.iconId
                          ? 'border-[#00f3ff] bg-[#163447]'
                          : 'border-[#b085cd33] bg-[#120f24] hover:border-[#80e5ee88]'
                      }`}
                    >
                      <StreamDeckButtonIcon iconId={preset.iconId} className="w-4 h-4 text-[#d5f6ff]" />
                    </button>
                  ))}
                </div>
              )}
            </section>

            {/* Bottom-Left: Registered Macros */}
            <section className="cyber-deck-panel">
              <div className="cyber-deck-panel-title">
                <span className="text-[#80e5ee] font-mono">//</span> 등록된 매크로 (버튼{' '}
                {String(selectedSlot + 1).padStart(2, '0')})
              </div>
              <div className="cyber-deck-panel-sub">
                선택한 버튼에 등록된 동작을 순서대로 관리합니다.
              </div>

              <div className="mt-2 flex-1 min-h-0 overflow-y-auto space-y-1.5 pr-1">
                {selectedButton.macros.length === 0 ? (
                  <div className="h-full flex items-center justify-center rounded border border-dashed border-[#80e5ee33] text-[11px] text-[#8e82b5]">
                    등록된 매크로가 없습니다. 오른쪽에서 동작을 추가하세요.
                  </div>
                ) : (
                  selectedButton.macros.map((macro, index) => (
                    <div
                      key={macro.id}
                      draggable
                      onDragStart={() => setDraggedMacroId(macro.id)}
                      onDragOver={(e) => e.preventDefault()}
                      onDrop={() => handleDropMacro(macro.id)}
                      className="flex items-center gap-2 min-h-[38px] rounded border border-[#80e5ee44] bg-[#121026] px-2.5 py-1.5 text-xs"
                    >
                      <GripVertical className="w-3.5 h-3.5 text-[#7c71a6] shrink-0 cursor-grab" />
                      <span className="w-5 h-5 rounded border border-[#80e5ee55] bg-[#152438] text-[10px] font-mono tabular-nums flex items-center justify-center text-[#d2f5ff] shrink-0">
                        {index + 1}
                      </span>
                      <span className="text-[#38e8ff] shrink-0 flex items-center justify-center">
                        <MacroActionTypeIcon type={macro.type} className="w-4 h-4" />
                      </span>
                      <span className="w-[72px] shrink-0 truncate font-semibold text-[#efe6ff] text-[11px]">
                        {macro.label === '단축기 입력' ? '단축키 입력' : macro.label}
                      </span>
                      <span className="flex-1 min-w-0 h-6 flex items-center truncate rounded border border-[#b085cd33] bg-[#0b0918] px-2 font-mono text-[10.5px] text-[#c7b9e8]">
                        {macro.summary}
                      </span>
                      <div className="flex items-center gap-1 shrink-0">
                        <button
                          type="button"
                          aria-label="동작 순서 위로"
                          disabled={index === 0}
                          onClick={() => handleMoveMacro(index, -1)}
                          className="w-6 h-6 inline-flex items-center justify-center rounded border border-[#80e5ee33] text-[#c8e7f5] hover:border-[#00f3ff] disabled:opacity-30 cursor-pointer"
                        >
                          <ArrowUp className="w-3 h-3" />
                        </button>
                        <button
                          type="button"
                          aria-label="동작 순서 아래로"
                          disabled={index === selectedButton.macros.length - 1}
                          onClick={() => handleMoveMacro(index, 1)}
                          className="w-6 h-6 inline-flex items-center justify-center rounded border border-[#80e5ee33] text-[#c8e7f5] hover:border-[#00f3ff] disabled:opacity-30 cursor-pointer"
                        >
                          <ArrowDown className="w-3 h-3" />
                        </button>
                        <button
                          type="button"
                          aria-label="동작 수정"
                          onClick={() => openActionEditor(macro.type, macro)}
                          className="w-6 h-6 inline-flex items-center justify-center rounded border border-[#80e5ee33] text-[#80e5ee] hover:border-[#00f3ff] cursor-pointer"
                        >
                          <Pencil className="w-3 h-3" />
                        </button>
                        <button
                          type="button"
                          aria-label="동작 삭제"
                          onClick={() =>
                            updateSelectedButton((btn) => ({
                              ...btn,
                              macros: btn.macros.filter((m) => m.id !== macro.id),
                            }))
                          }
                          className="w-6 h-6 inline-flex items-center justify-center rounded border border-[#e5a2ff33] text-[#f0b4ff] hover:border-[#e5a2ff] cursor-pointer"
                        >
                          <Trash2 className="w-3 h-3" />
                        </button>
                      </div>
                    </div>
                  ))
                )}
              </div>

              <div className="mt-2 pt-2 border-t border-[#80e5ee22] flex items-center justify-between gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => openActionEditor('keyboard')}
                  className="inline-flex items-center gap-1 rounded border border-[#80e5ee55] bg-[#142033] px-2.5 py-1 text-[11px] font-semibold text-[#d6f5ff] hover:border-[#00f3ff] whitespace-nowrap cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5 shrink-0" /> 동작 추가
                </button>
                <button
                  type="button"
                  onClick={() => void runTest()}
                  className="inline-flex items-center gap-1.5 rounded border border-[#80e5ee88] bg-[#173247] px-3.5 py-1 text-[11px] font-bold text-[#effbff] hover:bg-[#1f425c] whitespace-nowrap cursor-pointer"
                >
                  <Play className="w-3.5 h-3.5 shrink-0" /> 실행 테스트
                </button>
              </div>
            </section>
          </div>

          {/* Right 50%: Macro Action Catalog & Detail Editor */}
          <section className="cyber-deck-panel">
            <div className="cyber-deck-panel-title">
              <span className="text-[#80e5ee] font-mono">//</span> 매크로 설정
            </div>
            <div className="cyber-deck-panel-sub">
              추가할 동작의 종류를 선택하고 세부 내용을 설정하세요.
            </div>

            {activeActionType && (
              <div className="mt-2 rounded-lg border border-[#80e5ee88] bg-[#122034] p-2.5 space-y-2 shrink-0">
                <div className="flex items-center justify-between text-xs font-bold text-[#d8f8ff]">
                  <span>
                    {MACRO_ACTION_CATALOG.find((c) => c.type === activeActionType)?.title}{' '}
                    {editingMacroId ? '수정' : '세부 설정'}
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      setActiveActionType(null);
                      setEditingMacroId(null);
                    }}
                    className="text-[#a5c6d6] hover:text-white cursor-pointer"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>
                {activeActionType === 'keyboard' && <><button type="button" onClick={(e) => { e.currentTarget.blur(); setIsRecordingHotkey(true); }} className="w-full rounded border border-dashed border-[#00f3ff] bg-[#0b0e1e] px-2.5 py-2 text-xs font-semibold text-[#d9f7ff] hover:bg-[#142033] cursor-pointer">{actionFields.keys ? `${actionFields.keys} (눌러서 변경)` : '여기를 누르고 단축키를 등록하세요'}</button>{choice('mode','입력 방식',[['press','누름 후 해제'],['down','키 누름'],['up','키 해제']])}</>}
                {activeActionType === 'mouse' && <>{choice('action','마우스 동작',[['left','좌클릭'],['right','우클릭'],['double','더블클릭'],['scroll','스크롤']])}{actionFields.action === 'scroll' && <>{choice('direction','방향',[['up','위'],['down','아래']])}{field('amount','스크롤 이동량 (칸)','number')}</>}</>}
                {activeActionType === 'program' && <>{field('path','실행 파일 (.exe)')}{field('cwd','실행 경로 (비우면 실행 파일 폴더)')}<button type="button" onClick={() => void pickPath('program')} className="text-xs text-[#80e5ee]">실행 파일 선택…</button></>}
                {activeActionType === 'file' && <>{field('target','파일 또는 폴더 경로')}<button type="button" onClick={() => void pickPath('file')} className="text-xs text-[#80e5ee]">파일 또는 폴더 선택…</button></>}
                {activeActionType === 'website' && field('url','웹사이트 URL')}
                {activeActionType === 'text' && field('text','입력할 문장','textarea')}
                {activeActionType === 'system' && <>{choice('command','시스템 명령',[['volume-up','음량 증가'],['volume-down','음량 감소'],['set-volume','지정 음량'],['mute','음소거'],['unmute','음소거 해제'],['play-pause','재생 / 일시정지'],['previous','이전 곡'],['next','다음 곡']])}{actionFields.command === 'set-volume' && field('volume','음량 (0~100%)','number')}</>}
                {activeActionType === 'delay' && <>{field('duration','대기 시간','number')}{choice('unit','단위',[['ms','밀리초'],['s','초']])}</>}
                {activeActionType === 'multi' && field('commands','단축키 및 명령 시퀀스 (줄바꿈 구분)','textarea')}
                <div className={`flex justify-end gap-1.5 ${activeActionType === 'keyboard' && !editingMacroId ? 'hidden' : ''}`}>
                  <button
                    type="button"
                    onClick={handleConfirmAction}
                    className="rounded border border-[#80e5ee] bg-[#1a4359] px-3 py-1 text-[11px] font-semibold text-white hover:bg-[#225673] cursor-pointer"
                  >
                    {editingMacroId ? '수정 반영' : '목록에 추가'}
                  </button>
                </div>
              </div>
            )}

            <div className="mt-2.5 flex-1 min-h-0 overflow-y-auto space-y-1.5 pr-1">
              {MACRO_ACTION_CATALOG.map((item) => (
                <div
                  key={item.type}
                  className="flex items-center justify-between gap-3 rounded-lg border border-[#80e5ee38] bg-[#110f24] px-3 py-2 hover:border-[#00f3ff77] transition-colors"
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <span className="w-9 h-9 rounded-lg border border-[#00f3ff]/55 bg-[#0c1d33] text-[#38f3ff] shadow-[0_0_12px_rgba(0,243,255,0.2)] flex items-center justify-center shrink-0">
                      <MacroActionTypeIcon
                        type={item.type}
                        className="w-5 h-5 drop-shadow-[0_0_5px_rgba(56,243,255,0.65)]"
                      />
                    </span>
                    <div className="min-w-0">
                      <div className="text-xs font-bold text-[#f3ebff]">{item.title}</div>
                      <div className="text-[10.5px] text-[#9e94c7] truncate">{item.description}</div>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => openActionEditor(item.type)}
                    className="shrink-0 inline-flex items-center gap-1 rounded border border-[#80e5ee55] bg-[#161a36] px-2.5 py-1 text-[11px] font-semibold text-[#d9f7ff] hover:border-[#00f3ff] hover:bg-[#1c2b4a] whitespace-nowrap cursor-pointer"
                  >
                    <Plus className="w-3 h-3 shrink-0" /> 추가
                  </button>
                </div>
              ))}
            </div>

            <div className="mt-3 pt-2.5 border-t border-[#80e5ee22] shrink-0">
              <button
                type="button"
                onClick={() => {
                  const error = onApply({
                    ...draft,
                    activePageIndex: Math.min(pageIndex, draft.pages.length - 1),
                  });
                  if (error) setUiFeedback(`저장 실패: ${error}`);
                }}
                className="w-full inline-flex items-center justify-center gap-2 rounded-lg border-2 border-[#00f3ff] bg-gradient-to-r from-[#0e3245] via-[#154560] to-[#0e3245] py-2.5 text-xs font-extrabold tracking-wide text-[#f2fdff] shadow-[0_0_20px_rgba(0,243,255,0.45),inset_0_0_12px_rgba(0,243,255,0.22)] hover:shadow-[0_0_26px_rgba(0,243,255,0.68)] hover:brightness-110 transition-all whitespace-nowrap cursor-pointer"
              >
                <Check className="w-4 h-4 text-[#00f3ff] shrink-0" /> 저장 및 적용
              </button>
            </div>
          </section>
        </div>
        )}
        <input
          ref={fileInputRef}
          type="file"
          accept="image/png,image/webp,image/*"
          className="hidden"
          onChange={(e) => void handleCustomIconUpload(e)}
        />
      </div>
      {isRecordingHotkey && activeActionType === 'keyboard' && (
        <HotkeyRecorderDialog
          initialKeys={actionFields.keys ?? ''}
          onConfirm={handleConfirmHotkey}
          onCancel={() => setIsRecordingHotkey(false)}
        />
      )}
    </div>
  );
}
