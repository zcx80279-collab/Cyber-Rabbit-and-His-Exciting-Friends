import React, { useEffect, useRef, useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  Check,
  ChevronLeft,
  ChevronRight,
  GripVertical,
  ImagePlus,
  Pencil,
  Play,
  Plus,
  RefreshCw,
  SlidersHorizontal,
  Trash2,
  X,
} from 'lucide-react';
import {
  createDefaultPage,
  createMacroAction,
  DEFAULT_BUTTON_PRESETS,
  MACRO_ACTION_CATALOG,
  MAX_STREAM_DECK_PAGES,
  type MacroActionItem,
  type MacroActionType,
  type StreamDeckIconId,
  type StreamDeckState,
} from '../utils/streamDeckState';
import {
  MacroActionTypeIcon,
  RabbitDeckLogoSvg,
  StreamDeckButtonIcon,
} from './StreamDeckIcons';

interface CyberRabbitDeckSettingsModalProps {
  isOpen: boolean;
  state: StreamDeckState;
  onClose: () => void;
  onApply: (nextState: StreamDeckState) => void;
}

export function CyberRabbitDeckSettingsModal({
  isOpen,
  state,
  onClose,
  onApply,
}: CyberRabbitDeckSettingsModalProps) {
  const [draft, setDraft] = useState<StreamDeckState>(() => structuredClone(state));
  const [pageIndex, setPageIndex] = useState(state.activePageIndex);
  const [selectedSlot, setSelectedSlot] = useState(0);
  const [showIconPicker, setShowIconPicker] = useState(false);
  const [showExtraPrefs, setShowExtraPrefs] = useState(false);
  const [activeActionType, setActiveActionType] = useState<MacroActionType | null>(null);
  const [actionFields, setActionFields] = useState<Record<string, string>>({});
  const [editingMacroId, setEditingMacroId] = useState<string | null>(null);
  const [draggedMacroId, setDraggedMacroId] = useState<string | null>(null);
  const [uiFeedback, setUiFeedback] = useState<string>('');
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (isOpen) {
      setDraft(structuredClone(state));
      setPageIndex(Math.max(0, Math.min(state.pages.length - 1, state.activePageIndex)));
      setSelectedSlot(0);
      setShowIconPicker(false);
      setShowExtraPrefs(false);
      setActiveActionType(null);
      setEditingMacroId(null);
      setUiFeedback('');
    }
  }, [isOpen, state]);

  if (!isOpen) return null;

  const currentPage = draft.pages[pageIndex] || draft.pages[0];
  const selectedButton = currentPage.buttons[selectedSlot] || currentPage.buttons[0];

  const updateSelectedButton = (
    updater: (btn: typeof selectedButton) => typeof selectedButton
  ) => {
    setDraft((prev) => {
      const pages = prev.pages.map((p, idx) => {
        if (idx !== pageIndex) return p;
        return {
          ...p,
          buttons: p.buttons.map((b, bIdx) => (bIdx === selectedSlot ? updater(b) : b)),
        };
      });
      return { ...prev, pages };
    });
  };

  const handleAddPage = () => {
    if (draft.pages.length >= MAX_STREAM_DECK_PAGES) {
      setUiFeedback(`최대 ${MAX_STREAM_DECK_PAGES}페이지까지 추가할 수 있습니다.`);
      return;
    }
    const nextNum = draft.pages.length + 1;
    const newPage = createDefaultPage(nextNum, false);
    setDraft((prev) => ({
      ...prev,
      pages: [...prev.pages, newPage],
    }));
    setPageIndex(draft.pages.length);
    setSelectedSlot(0);
    setUiFeedback(`PAGE ${nextNum}이 추가되었습니다.`);
  };

  const handleDeletePage = () => {
    if (draft.pages.length <= 1) {
      setUiFeedback('최소 1개 페이지는 유지해야 합니다.');
      return;
    }
    setDraft((prev) => {
      const nextPages = prev.pages.filter((_, idx) => idx !== pageIndex);
      return {
        ...prev,
        pages: nextPages,
        activePageIndex: Math.min(prev.activePageIndex, nextPages.length - 1),
      };
    });
    setPageIndex((prev) => Math.max(0, prev - 1));
    setSelectedSlot(0);
    setUiFeedback('선택한 페이지를 삭제했습니다.');
  };

  const handleCustomPngUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        updateSelectedButton((btn) => ({
          ...btn,
          customIconDataUrl: reader.result as string,
        }));
        setUiFeedback('사용자 지정 PNG 아이콘을 적용했습니다.');
      }
    };
    reader.readAsDataURL(file);
    e.target.value = '';
  };

  const openActionEditor = (type: MacroActionType, existing?: MacroActionItem) => {
    const catalogItem = MACRO_ACTION_CATALOG.find((item) => item.type === type)!;
    const initialFields: Record<string, string> = {};
    for (const f of catalogItem.fields) {
      initialFields[f.key] = existing?.config[f.key] ?? f.defaultValue;
    }
    setActiveActionType(type);
    setActionFields(initialFields);
    setEditingMacroId(existing?.id ?? null);
  };

  const handleConfirmAction = () => {
    if (!activeActionType) return;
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
          <div className="flex items-center gap-2.5">
            <RabbitDeckLogoSvg className="w-6 h-6 text-[#80e5ee]" />
            <span className="font-mono text-sm font-extrabold tracking-widest text-[#effbff]">
              CYBER RABBIT DECK SETTINGS
            </span>
            <div className="cyber-deck-slashes" aria-hidden="true">
              <span />
              <span />
              <span />
            </div>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setShowExtraPrefs((v) => !v)}
              className={`inline-flex items-center gap-1.5 rounded border px-2.5 py-1 text-[11px] font-semibold cursor-pointer transition-colors ${
                showExtraPrefs
                  ? 'border-[#80e5ee] bg-[#173245] text-[#d9f9ff]'
                  : 'border-[#80e5ee55] bg-[#16132e] text-[#c4e8f5] hover:border-[#80e5ee]'
              }`}
            >
              <SlidersHorizontal className="w-3.5 h-3.5" />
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

        {/* Collapsible Extra Preferences Drawer (preserves 3-panel layout below) */}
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
                    className={`px-2 py-1 rounded border text-[11px] cursor-pointer ${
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
              <div className="text-[10px] font-mono text-[#80e5ee]">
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
              <div className="text-[10px] font-mono text-[#80e5ee]">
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
                    className={`flex-1 px-2 py-1 rounded border text-[11px] cursor-pointer ${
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
          </div>
        )}

        {/* 50:50 Left / Right Body */}
        <div className="cyber-deck-settings-body">
          {/* Left 50%: Top 50% + Bottom 50% */}
          <div className="cyber-deck-settings-left">
            {/* Top-Left: Button Selection & Icon Settings */}
            <section className="cyber-deck-panel">
              <div className="flex items-start justify-between gap-2">
                <div>
                  <div className="cyber-deck-panel-title">
                    <span className="text-[#80e5ee] font-mono">//</span> 버튼 선택 및 아이콘 설정
                  </div>
                  <div className="cyber-deck-panel-sub">
                    설정할 버튼을 선택하고 아이콘과 이름을 지정하세요.
                  </div>
                </div>
                {uiFeedback && (
                  <span className="text-[10px] font-mono text-[#80e5ee] truncate max-w-[180px]">
                    {uiFeedback}
                  </span>
                )}
              </div>

              <div className="mt-2.5 flex-1 min-h-0 grid grid-cols-[1.45fr_1fr] gap-3">
                {/* 5x3 Preview Grid */}
                <div className="flex flex-col justify-between min-h-0">
                  <div className="grid grid-cols-5 gap-1.5">
                    {currentPage.buttons.map((btn, idx) => {
                      const isSelected = idx === selectedSlot;
                      return (
                        <button
                          key={btn.id}
                          type="button"
                          onClick={() => setSelectedSlot(idx)}
                          className={`aspect-square rounded border flex flex-col items-center justify-center p-1 cursor-pointer transition-all ${
                            isSelected
                              ? 'border-[#80e5ee] bg-[#142e3d] shadow-[0_0_12px_rgba(128,229,238,0.4)] text-white'
                              : 'border-[#b085cd44] bg-[#120f24] text-[#cbb8e6] hover:border-[#e5a2ff88]'
                          }`}
                        >
                          <StreamDeckButtonIcon
                            iconId={btn.iconId}
                            customIconDataUrl={btn.customIconDataUrl}
                            className="w-4 h-4"
                          />
                          <span className="mt-0.5 text-[9px] font-mono leading-none">
                            {String(idx + 1).padStart(2, '0')}
                          </span>
                        </button>
                      );
                    })}
                  </div>

                  {/* Page Controls */}
                  <div className="mt-2 flex items-center justify-between gap-1.5">
                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        disabled={pageIndex === 0}
                        onClick={() => {
                          setPageIndex((p) => Math.max(0, p - 1));
                          setSelectedSlot(0);
                        }}
                        aria-label="이전 페이지"
                        className="cyber-deck-page-btn !w-6 !h-6"
                      >
                        <ChevronLeft className="w-3.5 h-3.5" />
                      </button>
                      <span className="px-2 py-0.5 rounded border border-[#80e5ee44] bg-[#110e24] font-mono text-[10px]">
                        PAGE {pageIndex + 1} / {draft.pages.length}
                      </span>
                      <button
                        type="button"
                        disabled={pageIndex >= draft.pages.length - 1}
                        onClick={() => {
                          setPageIndex((p) => Math.min(draft.pages.length - 1, p + 1));
                          setSelectedSlot(0);
                        }}
                        aria-label="다음 페이지"
                        className="cyber-deck-page-btn !w-6 !h-6"
                      >
                        <ChevronRight className="w-3.5 h-3.5" />
                      </button>
                    </div>
                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        onClick={handleAddPage}
                        className="inline-flex items-center gap-1 rounded border border-[#80e5ee55] bg-[#142033] px-2 py-1 text-[10px] text-[#c7f3ff] hover:border-[#80e5ee] cursor-pointer"
                      >
                        <Plus className="w-3 h-3" /> 페이지 추가
                      </button>
                      <button
                        type="button"
                        disabled={draft.pages.length <= 1}
                        onClick={handleDeletePage}
                        className="inline-flex items-center gap-1 rounded border border-[#e5a2ff55] bg-[#241335] px-2 py-1 text-[10px] text-[#f0ccff] hover:border-[#e5a2ff] disabled:opacity-40 cursor-pointer"
                      >
                        <Trash2 className="w-3 h-3" /> 삭제
                      </button>
                    </div>
                  </div>
                </div>

                {/* Selected Button Inspector */}
                <div className="flex flex-col justify-between min-h-0 border-l border-[#80e5ee22] pl-3">
                  <div className="flex flex-col items-center">
                    <span className="text-[10px] text-[#b4a7d6] mb-1">선택된 버튼</span>
                    <div className="w-16 h-16 rounded-lg border border-[#e5a2ff88] bg-[#141028] flex flex-col items-center justify-center shadow-[0_0_12px_rgba(229,162,255,0.2)]">
                      <StreamDeckButtonIcon
                        iconId={selectedButton.iconId}
                        customIconDataUrl={selectedButton.customIconDataUrl}
                        className="w-7 h-7 text-[#d9f7ff]"
                      />
                      <span className="text-[10px] font-mono text-[#e9d8ff] mt-0.5">
                        {String(selectedSlot + 1).padStart(2, '0')}
                      </span>
                    </div>
                  </div>

                  <div className="space-y-1.5 mt-2">
                    <label className="block text-[10px] text-[#b4a7d6]">
                      버튼 이름
                      <input
                        type="text"
                        value={selectedButton.name}
                        maxLength={16}
                        onChange={(e) =>
                          updateSelectedButton((btn) => ({ ...btn, name: e.target.value }))
                        }
                        className="mt-1 w-full rounded border border-[#80e5ee55] bg-[#0e0b1f] px-2 py-1 text-xs text-white focus:border-[#80e5ee] focus:outline-none"
                      />
                    </label>

                    <div>
                      <div className="text-[10px] text-[#b4a7d6] mb-1">아이콘</div>
                      <div className="grid grid-cols-2 gap-1.5">
                        <button
                          type="button"
                          onClick={() => fileInputRef.current?.click()}
                          title="사용자 지정 PNG 아이콘 선택"
                          className="inline-flex items-center justify-center gap-1 rounded border border-[#80e5ee55] bg-[#141d33] py-1 text-[10px] text-[#d5f6ff] hover:border-[#80e5ee] cursor-pointer"
                        >
                          <ImagePlus className="w-3.5 h-3.5" /> PNG
                        </button>
                        <button
                          type="button"
                          onClick={() => setShowIconPicker((v) => !v)}
                          title="기본 아이콘 선택"
                          className="inline-flex items-center justify-center gap-1 rounded border border-[#e5a2ff55] bg-[#211333] py-1 text-[10px] text-[#f0d3ff] hover:border-[#e5a2ff] cursor-pointer"
                        >
                          <RefreshCw className="w-3.5 h-3.5" /> 기본
                        </button>
                      </div>
                      <input
                        ref={fileInputRef}
                        type="file"
                        accept="image/png,image/*"
                        className="hidden"
                        onChange={handleCustomPngUpload}
                      />
                    </div>
                  </div>
                </div>
              </div>

              {showIconPicker && (
                <div className="mt-2 pt-2 border-t border-[#80e5ee33] flex flex-wrap gap-1">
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
                          ? 'border-[#80e5ee] bg-[#163447]'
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
                      className="flex items-center gap-2 rounded border border-[#80e5ee44] bg-[#121026] px-2 py-1.5 text-xs"
                    >
                      <GripVertical className="w-3.5 h-3.5 text-[#7c71a6] shrink-0 cursor-grab" />
                      <span className="w-5 h-5 rounded border border-[#80e5ee55] bg-[#152438] text-[10px] font-mono flex items-center justify-center text-[#d2f5ff] shrink-0">
                        {index + 1}
                      </span>
                      <span className="text-[#80e5ee] shrink-0">
                        <MacroActionTypeIcon type={macro.type} className="w-3.5 h-3.5" />
                      </span>
                      <span className="font-semibold text-[#efe6ff] shrink-0 text-[11px]">
                        {macro.label}
                      </span>
                      <span className="flex-1 min-w-0 truncate rounded border border-[#b085cd33] bg-[#0b0918] px-2 py-0.5 font-mono text-[10.5px] text-[#c7b9e8]">
                        {macro.summary}
                      </span>
                      <button
                        type="button"
                        aria-label="동작 순서 위로"
                        disabled={index === 0}
                        onClick={() => handleMoveMacro(index, -1)}
                        className="p-1 rounded border border-[#80e5ee33] text-[#c8e7f5] hover:border-[#80e5ee] disabled:opacity-30 cursor-pointer"
                      >
                        <ArrowUp className="w-3 h-3" />
                      </button>
                      <button
                        type="button"
                        aria-label="동작 순서 아래로"
                        disabled={index === selectedButton.macros.length - 1}
                        onClick={() => handleMoveMacro(index, 1)}
                        className="p-1 rounded border border-[#80e5ee33] text-[#c8e7f5] hover:border-[#80e5ee] disabled:opacity-30 cursor-pointer"
                      >
                        <ArrowDown className="w-3 h-3" />
                      </button>
                      <button
                        type="button"
                        aria-label="동작 수정"
                        onClick={() => openActionEditor(macro.type, macro)}
                        className="p-1 rounded border border-[#80e5ee33] text-[#80e5ee] hover:border-[#80e5ee] cursor-pointer"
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
                        className="p-1 rounded border border-[#e5a2ff33] text-[#f0b4ff] hover:border-[#e5a2ff] cursor-pointer"
                      >
                        <Trash2 className="w-3 h-3" />
                      </button>
                    </div>
                  ))
                )}
              </div>

              <div className="mt-2 pt-2 border-t border-[#80e5ee22] flex items-center justify-between gap-2">
                <button
                  type="button"
                  onClick={() => openActionEditor('keyboard')}
                  className="inline-flex items-center gap-1 rounded border border-[#80e5ee55] bg-[#142033] px-2.5 py-1 text-[11px] text-[#d6f5ff] hover:border-[#80e5ee] cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" /> 동작 추가
                </button>
                <button
                  type="button"
                  onClick={() =>
                    setUiFeedback(
                      `버튼 ${String(selectedSlot + 1).padStart(2, '0')} 실행 테스트 UI 확인 (${selectedButton.macros.length}개 동작)`
                    )
                  }
                  className="inline-flex items-center gap-1.5 rounded border border-[#80e5ee88] bg-[#173247] px-3.5 py-1 text-[11px] font-bold text-[#effbff] hover:bg-[#1f425c] cursor-pointer"
                >
                  <Play className="w-3.5 h-3.5" /> 실행 테스트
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
                {MACRO_ACTION_CATALOG.find((c) => c.type === activeActionType)?.fields.map(
                  (field) => (
                    <label key={field.key} className="block text-[11px] text-[#bfe7f5]">
                      {field.label}
                      <input
                        type="text"
                        value={actionFields[field.key] ?? ''}
                        placeholder={field.placeholder}
                        onChange={(e) =>
                          setActionFields((prev) => ({
                            ...prev,
                            [field.key]: e.target.value,
                          }))
                        }
                        className="mt-1 w-full rounded border border-[#80e5ee66] bg-[#0b0e1e] px-2.5 py-1.5 text-xs text-white focus:border-[#80e5ee] focus:outline-none"
                      />
                    </label>
                  )
                )}
                <div className="flex justify-end gap-1.5">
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
                  className="flex items-center justify-between gap-3 rounded-lg border border-[#80e5ee38] bg-[#110f24] px-3 py-2 hover:border-[#80e5ee77] transition-colors"
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <span className="w-7 h-7 rounded border border-[#80e5ee44] bg-[#141c33] text-[#80e5ee] flex items-center justify-center shrink-0">
                      <MacroActionTypeIcon type={item.type} className="w-4 h-4" />
                    </span>
                    <div className="min-w-0">
                      <div className="text-xs font-bold text-[#f3ebff]">{item.title}</div>
                      <div className="text-[10.5px] text-[#9e94c7] truncate">{item.description}</div>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => openActionEditor(item.type)}
                    className="shrink-0 inline-flex items-center gap-1 rounded border border-[#80e5ee55] bg-[#161a36] px-2.5 py-1 text-[11px] font-semibold text-[#d9f7ff] hover:border-[#80e5ee] hover:bg-[#1c2b4a] cursor-pointer"
                  >
                    <Plus className="w-3 h-3" /> 추가
                  </button>
                </div>
              ))}
            </div>

            <div className="mt-3 pt-2 border-t border-[#80e5ee22] shrink-0">
              <button
                type="button"
                onClick={() =>
                  onApply({
                    ...draft,
                    activePageIndex: pageIndex,
                  })
                }
                className="w-full inline-flex items-center justify-center gap-2 rounded-lg border border-[#80e5ee] bg-gradient-to-r from-[#18384d] via-[#27204d] to-[#18384d] py-2 text-xs font-bold text-[#effbff] shadow-[0_0_16px_rgba(128,229,238,0.22)] hover:brightness-110 cursor-pointer"
              >
                <Check className="w-4 h-4 text-[#80e5ee]" /> 저장 및 적용
              </button>
            </div>
          </section>
        </div>
      </div>
    </div>
  );
}
