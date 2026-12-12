import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  BookHeart,
  CalendarDays,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Circle,
  Clock,
  Pencil,
  Plus,
  Save,
  Search,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import { createDefaultFolderWindowState, useWindowManager } from '../context/WindowManagerContext';
import { useDraggableWindow } from '../hooks/useDraggableWindow';
import { useResizableWindow } from '../hooks/useResizableWindow';
import { CyberFrameFooter, CyberFrameOrnaments, CyberWindowControls } from './CyberWindowFrame';
import { OSIcon } from './OSIconV4';
import { detectAppPlatform, getPlatformLabel, registerStorageFlush } from '../utils/crossPlatformStorage';
import {
  DIARY_CATEGORY_META,
  type DiaryCategory,
  type DiaryEntry,
  deleteDiaryEntry,
  formatDateKey,
  getEntriesForDate,
  getMonthScheduleSummary,
  getTodayDateKey,
  normalizeDateKey,
  readDiaryEntriesSync,
  readSelectedDiaryDate,
  setSelectedDiaryDate,
  toggleDiaryEntryComplete,
  upsertDiaryEntry,
} from '../utils/diaryStorage';

const DIARY_STYLES_V4 = `
.cyber-diary-window {
  position: fixed;
  pointer-events: auto;
  display: flex;
  flex-direction: column;
  min-width: min(340px, calc(100vw - 12px));
  min-height: min(380px, calc(100dvh - 68px));
  max-width: calc(100vw - 12px);
  max-height: calc(100dvh - 66px);
  z-index: 62;
}
.cyber-diary-shell {
  height: 100%;
  display: flex;
  flex-direction: column;
  padding: 8px;
  min-height: 0;
  overflow: hidden;
  background: radial-gradient(circle at 86% 12%, rgba(232, 121, 249, 0.16), transparent 40%),
              radial-gradient(circle at 12% 88%, rgba(56, 232, 255, 0.12), transparent 44%),
              #10081c;
  color: #f4eaf9;
  border: 1px solid #c679ea;
  border-radius: 10px;
  --frame-accent: #f19bff;
  --frame-secondary: #6ef0ff;
}
.cyber-diary-titlebar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  position: relative;
  z-index: 40;
  flex-shrink: 0;
}
.cyber-diary-title {
  display: flex;
  align-items: center;
  gap: 9px;
  min-width: 0;
  color: var(--frame-accent);
}
.cyber-diary-title > .os-icon-glyph {
  width: 34px;
  height: 34px;
}
.cyber-diary-body {
  display: grid;
  grid-template-columns: minmax(250px, 315px) minmax(0, 1fr);
  gap: 12px;
  flex: 1;
  min-height: 0;
  margin-top: 8px;
  position: relative;
  z-index: 2;
  container-type: inline-size;
}
.cyber-diary-sidebar {
  display: flex;
  flex-direction: column;
  gap: 10px;
  min-height: 0;
  overflow-y: auto;
  padding-right: 2px;
}
.cyber-diary-card {
  border: 1px solid rgba(196, 125, 240, 0.45);
  border-radius: 8px 3px 8px 3px;
  background: linear-gradient(145deg, rgba(28, 15, 48, 0.86), rgba(14, 9, 28, 0.92));
  padding: 10px;
  box-shadow: inset 0 0 12px rgba(176, 102, 235, 0.1);
}
.cyber-diary-cal-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 6px;
  margin-bottom: 8px;
}
.cyber-diary-cal-head h3 {
  margin: 0;
  font-size: 13px;
  font-weight: 700;
  color: #fae8ff;
}
.cyber-diary-cal-nav {
  display: flex;
  align-items: center;
  gap: 4px;
}
.cyber-diary-icon-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  min-width: 26px;
  min-height: 26px;
  padding: 3px 6px;
  border: 1px solid rgba(196, 125, 240, 0.45);
  border-radius: 5px;
  background: rgba(34, 17, 56, 0.8);
  color: #f2d5ff;
  font-size: 10px;
  cursor: pointer;
}
.cyber-diary-icon-btn:hover {
  border-color: #6ef0ff;
  color: #ffffff;
  background: rgba(54, 24, 82, 0.95);
}
.cyber-diary-cal-grid {
  display: grid;
  grid-template-columns: repeat(7, minmax(0, 1fr));
  gap: 3px;
  text-align: center;
}
.cyber-diary-cal-week {
  font-size: 10px;
  font-weight: 700;
  color: #b79bd0;
  padding-bottom: 3px;
}
.cyber-diary-cal-week[data-weekday='0'] { color: #ff8ac8; }
.cyber-diary-cal-week[data-weekday='6'] { color: #5ce6ff; }
.cyber-diary-day {
  position: relative;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 2px;
  min-height: 33px;
  border: 1px solid transparent;
  border-radius: 6px;
  background: rgba(18, 10, 32, 0.52);
  color: #efe2fa;
  font-size: 11px;
  cursor: pointer;
  padding: 2px;
}
.cyber-diary-day:disabled {
  background: transparent;
  cursor: default;
  opacity: 0.2;
}
.cyber-diary-day[data-weekday='0']:not(:disabled) { color: #ff99d3; }
.cyber-diary-day[data-weekday='6']:not(:disabled) { color: #6be8ff; }
.cyber-diary-day:not(:disabled):hover {
  border-color: rgba(232, 121, 249, 0.72);
  background: rgba(58, 25, 88, 0.65);
}
.cyber-diary-day[data-today='true'] {
  border-color: #f0b6ff;
  background: linear-gradient(135deg, rgba(166, 68, 240, 0.55), rgba(114, 34, 196, 0.6));
  font-weight: 800;
  color: #ffffff;
}
.cyber-diary-day[data-selected='true'] {
  border-color: #5ee9ff;
  box-shadow: 0 0 10px rgba(94, 233, 255, 0.42), inset 0 0 6px rgba(94, 233, 255, 0.24);
  background: rgba(12, 54, 78, 0.78);
  color: #ffffff;
}
.cyber-diary-dots {
  display: inline-flex;
  align-items: center;
  gap: 2px;
  min-height: 5px;
}
.cyber-diary-dot {
  width: 5px;
  height: 5px;
  border-radius: 50%;
}
.cyber-diary-dot-schedule { background: #48e5ff; box-shadow: 0 0 5px #48e5ff; }
.cyber-diary-dot-diary { background: #ff8ae2; box-shadow: 0 0 5px #ff8ae2; }
.cyber-diary-stats {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 6px;
  margin-top: 8px;
}
.cyber-diary-stat {
  border: 1px solid rgba(180, 122, 230, 0.3);
  border-radius: 5px;
  background: rgba(14, 8, 26, 0.7);
  padding: 5px 6px;
  text-align: center;
}
.cyber-diary-stat strong {
  display: block;
  font-size: 13px;
  color: #6ef0ff;
  font-family: 'JetBrains Mono', monospace;
}
.cyber-diary-stat span {
  font-size: 9px;
  color: #c2a7d9;
}
.cyber-diary-filter-box {
  display: flex;
  flex-direction: column;
  gap: 8px;
}
.cyber-diary-search {
  display: flex;
  align-items: center;
  gap: 6px;
  border: 1px solid rgba(178, 120, 224, 0.45);
  border-radius: 5px;
  background: #0d0719;
  padding: 5px 8px;
  color: #c8aadf;
}
.cyber-diary-search input {
  flex: 1;
  min-width: 0;
  background: transparent;
  border: 0;
  color: #f8edff;
  font-size: 11px;
  outline: none;
}
.cyber-diary-cat-row {
  display: flex;
  flex-wrap: wrap;
  gap: 5px;
}
.cyber-diary-cat-btn {
  padding: 4px 8px;
  border: 1px solid rgba(176, 122, 224, 0.4);
  border-radius: 5px;
  background: rgba(24, 13, 42, 0.85);
  color: #d6bee8;
  font-size: 10px;
  cursor: pointer;
}
.cyber-diary-cat-btn[aria-pressed='true'] {
  border-color: #6ef0ff;
  background: rgba(18, 62, 86, 0.72);
  color: #ffffff;
  box-shadow: 0 0 8px rgba(110, 240, 255, 0.25);
}
.cyber-diary-sync-card {
  display: flex;
  flex-direction: column;
  gap: 6px;
  font-size: 10px;
  color: #ceb4e2;
  line-height: 1.5;
}
.cyber-diary-sync-badge {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  color: #7dffbe;
  font-weight: 700;
  font-size: 10px;
}
.cyber-diary-save-now {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 6px;
  min-height: 30px;
  border: 1px solid rgba(0, 255, 157, 0.65);
  border-radius: 5px;
  background: rgba(10, 46, 34, 0.82);
  color: #9cffd4;
  font-size: 11px;
  font-weight: 700;
  cursor: pointer;
}
.cyber-diary-save-now:hover {
  background: rgba(18, 74, 54, 0.95);
  border-color: #8dffcf;
  color: #ffffff;
}
.cyber-diary-main {
  display: flex;
  flex-direction: column;
  gap: 10px;
  min-width: 0;
  min-height: 0;
}
.cyber-diary-main-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  flex-wrap: wrap;
  gap: 8px;
  padding: 10px 12px;
  border: 1px solid rgba(196, 125, 240, 0.45);
  border-radius: 8px 3px 8px 3px;
  background: linear-gradient(120deg, rgba(38, 18, 64, 0.82), rgba(14, 10, 32, 0.9));
}
.cyber-diary-date-nav {
  display: flex;
  align-items: center;
  gap: 8px;
  min-width: 0;
}
.cyber-diary-date-nav h3 {
  margin: 0;
  font-size: 15px;
  font-weight: 800;
  color: #fff0ff;
}
.cyber-diary-date-sub {
  font-size: 10px;
  color: #9cecff;
  font-family: 'JetBrains Mono', monospace;
}
.cyber-diary-header-actions {
  display: flex;
  align-items: center;
  gap: 6px;
  flex-wrap: wrap;
}
.cyber-diary-primary-btn {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  min-height: 30px;
  padding: 5px 11px;
  border: 1px solid #f09dff;
  border-radius: 6px 2px;
  background: linear-gradient(120deg, #742b96, #3d1858);
  color: #ffffff;
  font-size: 11px;
  font-weight: 700;
  cursor: pointer;
  box-shadow: 0 0 10px rgba(217, 70, 239, 0.28);
}
.cyber-diary-primary-btn:hover {
  border-color: #8bf0ff;
  background: linear-gradient(120deg, #8e36b5, #4d1e70);
}
.cyber-diary-composer {
  display: flex;
  flex-direction: column;
  gap: 8px;
  padding: 11px;
  border: 1px solid #6ef0ff88;
  border-radius: 8px;
  background: linear-gradient(145deg, rgba(16, 26, 48, 0.94), rgba(22, 11, 38, 0.96));
  box-shadow: 0 0 16px rgba(94, 233, 255, 0.16);
}
.cyber-diary-composer-grid {
  display: grid;
  grid-template-columns: 110px minmax(0, 1fr) 105px;
  gap: 7px;
}
.cyber-diary-composer input,
.cyber-diary-composer select,
.cyber-diary-composer textarea {
  border: 1px solid rgba(178, 122, 224, 0.52);
  border-radius: 5px;
  background: #0c0716;
  color: #fbf2ff;
  font-size: 12px;
  padding: 7px 8px;
  min-width: 0;
}
.cyber-diary-composer textarea {
  min-height: 76px;
  resize: vertical;
  line-height: 1.55;
}
.cyber-diary-moods {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 5px;
}
.cyber-diary-mood-btn {
  padding: 3px 8px;
  border: 1px solid rgba(180, 130, 224, 0.35);
  border-radius: 5px;
  background: rgba(24, 14, 42, 0.85);
  color: #dfc9f0;
  font-size: 10px;
  cursor: pointer;
}
.cyber-diary-mood-btn[aria-pressed='true'] {
  border-color: #ff94e6;
  background: rgba(94, 30, 108, 0.85);
  color: #ffffff;
}
.cyber-diary-composer-footer {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  flex-wrap: wrap;
}
.cyber-diary-list {
  flex: 1;
  min-height: 0;
  overflow-y: auto;
  display: flex;
  flex-direction: column;
  gap: 8px;
  padding-right: 3px;
}
.cyber-diary-entry {
  border: 1px solid rgba(188, 120, 238, 0.4);
  border-radius: 8px 3px 8px 3px;
  background: linear-gradient(135deg, rgba(24, 13, 44, 0.82), rgba(14, 9, 28, 0.9));
  padding: 10px 12px;
  display: flex;
  flex-direction: column;
  gap: 6px;
}
.cyber-diary-entry[data-completed='true'] {
  opacity: 0.72;
  border-color: rgba(125, 255, 190, 0.32);
}
.cyber-diary-entry-top {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 8px;
}
.cyber-diary-entry-title {
  display: flex;
  align-items: center;
  gap: 7px;
  min-width: 0;
  flex: 1;
}
.cyber-diary-check-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  color: #70e5ff;
  background: transparent;
  border: 0;
  padding: 0;
  cursor: pointer;
  flex-shrink: 0;
}
.cyber-diary-entry-title strong {
  font-size: 13px;
  color: #fff2ff;
  overflow-wrap: anywhere;
}
.cyber-diary-entry[data-completed='true'] .cyber-diary-entry-title strong {
  text-decoration: line-through;
  color: #bca6cf;
}
.cyber-diary-badges {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 5px;
  font-size: 10px;
}
.cyber-diary-badge {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  padding: 2px 6px;
  border-radius: 4px;
  border: 1px solid currentColor;
  background: rgba(16, 10, 30, 0.75);
  font-size: 10px;
  font-weight: 600;
}
.cyber-diary-entry-content {
  margin: 0;
  font-size: 12px;
  line-height: 1.6;
  color: #e5d5f4;
  white-space: pre-wrap;
  overflow-wrap: anywhere;
}
.cyber-diary-entry-actions {
  display: flex;
  align-items: center;
  gap: 4px;
  flex-shrink: 0;
}
.cyber-diary-empty {
  flex: 1;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 10px;
  min-height: 180px;
  border: 1px dashed rgba(188, 120, 238, 0.4);
  border-radius: 8px;
  background: rgba(16, 9, 30, 0.55);
  color: #cfb7e4;
  text-align: center;
  padding: 20px;
}
.cyber-diary-empty p {
  margin: 0;
  font-size: 12px;
  line-height: 1.6;
}
.cyber-diary-notice {
  padding: 6px 10px;
  border-radius: 5px;
  border: 1px solid rgba(110, 240, 255, 0.55);
  background: rgba(14, 42, 58, 0.78);
  color: #bef7ff;
  font-size: 11px;
}
@container (max-width: 720px) {
  .cyber-diary-body {
    grid-template-columns: minmax(0, 1fr);
    grid-template-rows: auto minmax(0, 1fr);
    overflow-y: auto;
  }
  .cyber-diary-sidebar {
    overflow: visible;
  }
  .cyber-diary-composer-grid {
    grid-template-columns: minmax(0, 1fr);
  }
}
@media (max-width: 720px) {
  .cyber-diary-body {
    grid-template-columns: minmax(0, 1fr);
    grid-template-rows: auto minmax(0, 1fr);
    overflow-y: auto;
  }
  .cyber-diary-sidebar {
    overflow: visible;
  }
  .cyber-diary-composer-grid {
    grid-template-columns: minmax(0, 1fr);
  }
}
`;

const WEEKDAYS = ['일', '월', '화', '수', '목', '금', '토'];
const MOOD_PRESETS = ['✨ 맑음', '🌸 설렘', '⚡ 집중', '🌙 차분', '🎀 일상', '🔥 중요'];

function parseDateParts(dateKey: string): { year: number; month: number; day: number } {
  const normalized = normalizeDateKey(dateKey);
  const [y, m, d] = normalized.split('-').map(Number);
  return { year: y, month: m, day: d };
}

function shiftDateKey(dateKey: string, deltaDays: number): string {
  const { year, month, day } = parseDateParts(dateKey);
  const dt = new Date(year, month - 1, day + deltaDays);
  return formatDateKey(dt.getFullYear(), dt.getMonth() + 1, dt.getDate());
}

function formatKoreanDateLabel(dateKey: string): { main: string; weekday: string } {
  const { year, month, day } = parseDateParts(dateKey);
  const dt = new Date(year, month - 1, day);
  return {
    main: `${year}년 ${month}월 ${day}일`,
    weekday: `${WEEKDAYS[dt.getDay()]}요일`,
  };
}

export function DiaryWindow({
  onTriggerDirectSave,
}: {
  onTriggerDirectSave?: () => void;
}) {
  const windowRef = useRef<HTMLDivElement | null>(null);
  const { windows, bringToFront, isWindowFocused } = useWindowManager();
  const state = windows.diary || createDefaultFolderWindowState('diary', '다이어리 // 일정 관리');
  const drag = useDraggableWindow('diary', windowRef);
  const resize = useResizableWindow('diary', windowRef, { width: 340, height: 380 });

  const [entries, setEntries] = useState<DiaryEntry[]>(() => readDiaryEntriesSync());
  const [selectedDate, setSelectedDate] = useState<string>(() => readSelectedDiaryDate());
  const [viewMonth, setViewMonth] = useState<Date>(() => {
    const parts = parseDateParts(readSelectedDiaryDate());
    return new Date(parts.year, parts.month - 1, 1);
  });
  const [viewMode, setViewMode] = useState<'date' | 'timeline'>('date');
  const [categoryFilter, setCategoryFilter] = useState<'all' | DiaryCategory>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [notice, setNotice] = useState('');

  // Composer / Editor state
  const [isComposing, setIsComposing] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [draftCategory, setDraftCategory] = useState<DiaryCategory>('schedule');
  const [draftTitle, setDraftTitle] = useState('');
  const [draftTime, setDraftTime] = useState('');
  const [draftMood, setDraftMood] = useState('');
  const [draftContent, setDraftContent] = useState('');
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  const composerStateRef = useRef({
    isComposing: false,
    editingId: null as string | null,
    selectedDate: '',
    draftCategory: 'schedule' as DiaryCategory,
    draftTitle: '',
    draftTime: '',
    draftMood: '',
    draftContent: '',
  });
  composerStateRef.current = {
    isComposing,
    editingId,
    selectedDate,
    draftCategory,
    draftTitle,
    draftTime,
    draftMood,
    draftContent,
  };

  useEffect(() => {
    const syncEntries = () => setEntries(readDiaryEntriesSync());
    const syncSelectedDate = (e: Event) => {
      const nextDate = (e as CustomEvent<string>).detail || readSelectedDiaryDate();
      const normalized = normalizeDateKey(nextDate);
      setSelectedDate(normalized);
      const parts = parseDateParts(normalized);
      setViewMonth(new Date(parts.year, parts.month - 1, 1));
      setViewMode('date');
    };
    window.addEventListener('omnis-diary-updated', syncEntries);
    window.addEventListener('omnis-backup-restored', syncEntries);
    window.addEventListener('omnis-diary-date-select', syncSelectedDate);
    return () => {
      window.removeEventListener('omnis-diary-updated', syncEntries);
      window.removeEventListener('omnis-backup-restored', syncEntries);
      window.removeEventListener('omnis-diary-date-select', syncSelectedDate);
    };
  }, []);

  // Flush unsaved composer draft safely on Android app backgrounding or Ctrl+S backup
  useEffect(() => {
    return registerStorageFlush(async () => {
      const cur = composerStateRef.current;
      if (!cur.isComposing) return;
      if (!cur.draftTitle.trim() && !cur.draftContent.trim()) return;
      const saved = await upsertDiaryEntry({
        id: cur.editingId || undefined,
        date: cur.selectedDate,
        time: cur.draftTime,
        title: cur.draftTitle,
        content: cur.draftContent,
        category: cur.draftCategory,
        mood: cur.draftMood,
      });
      setEntries(saved);
      setIsComposing(false);
      setEditingId(null);
    });
  }, []);

  useEffect(() => {
    if (!state.isOpen || state.isMinimized) return;
    const handleEsc = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      if (confirmDeleteId) {
        setConfirmDeleteId(null);
      } else if (isComposing) {
        setIsComposing(false);
        setEditingId(null);
      }
    };
    window.addEventListener('keydown', handleEsc);
    return () => window.removeEventListener('keydown', handleEsc);
  }, [state.isOpen, state.isMinimized, confirmDeleteId, isComposing]);

  const monthYear = viewMonth.getFullYear();
  const monthNum = viewMonth.getMonth() + 1;
  const monthSummary = useMemo(
    () => getMonthScheduleSummary(entries, monthYear, monthNum),
    [entries, monthYear, monthNum]
  );

  const monthTotals = useMemo(() => {
    let total = 0;
    let schedules = 0;
    let completed = 0;
    for (const s of Object.values(monthSummary)) {
      total += s.total;
      schedules += s.schedules;
      completed += s.completed;
    }
    return { total, schedules, completed };
  }, [monthSummary]);

  const calendarDays = useMemo(() => {
    const firstDay = viewMonth.getDay();
    const totalDays = new Date(monthYear, monthNum, 0).getDate();
    return Array.from({ length: Math.ceil((firstDay + totalDays) / 7) * 7 }, (_, i) =>
      i >= firstDay && i < firstDay + totalDays ? i - firstDay + 1 : 0
    );
  }, [viewMonth, monthYear, monthNum]);

  const visibleEntries = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const base =
      q || viewMode === 'timeline'
        ? entries
        : getEntriesForDate(entries, selectedDate);
    return base.filter((item) => {
      if (categoryFilter !== 'all' && item.category !== categoryFilter) return false;
      if (!q) return true;
      return (
        item.title.toLowerCase().includes(q) ||
        item.content.toLowerCase().includes(q) ||
        item.date.includes(q) ||
        (item.mood || '').toLowerCase().includes(q)
      );
    });
  }, [entries, selectedDate, viewMode, categoryFilter, searchQuery]);

  if (!state.isOpen || state.isMinimized) return null;

  const todayKey = getTodayDateKey();
  const selectedLabel = formatKoreanDateLabel(selectedDate);
  const platformLabel = getPlatformLabel(detectAppPlatform());

  const selectDate = (dateKey: string) => {
    const normalized = setSelectedDiaryDate(dateKey);
    setSelectedDate(normalized);
    const parts = parseDateParts(normalized);
    if (parts.year !== monthYear || parts.month !== monthNum) {
      setViewMonth(new Date(parts.year, parts.month - 1, 1));
    }
    setViewMode('date');
  };

  const openNewComposer = (category: DiaryCategory = 'schedule') => {
    setEditingId(null);
    setDraftCategory(category);
    setDraftTitle('');
    setDraftTime('');
    setDraftMood('');
    setDraftContent('');
    setIsComposing(true);
  };

  const openEditComposer = (entry: DiaryEntry) => {
    setEditingId(entry.id);
    setDraftCategory(entry.category);
    setDraftTitle(entry.title);
    setDraftTime(entry.time || '');
    setDraftMood(entry.mood || '');
    setDraftContent(entry.content);
    setSelectedDate(entry.date);
    setIsComposing(true);
  };

  const handleSubmitEntry = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!draftTitle.trim() && !draftContent.trim()) {
      setNotice('제목이나 내용을 입력해 주세요.');
      return;
    }
    const next = await upsertDiaryEntry({
      id: editingId || undefined,
      date: selectedDate,
      time: draftTime,
      title: draftTitle,
      content: draftContent,
      category: draftCategory,
      mood: draftMood,
    });
    setEntries(next);
    setIsComposing(false);
    setEditingId(null);
    setNotice(editingId ? '기록을 수정하고 안전하게 저장했어요.' : '새 기록을 저장했어요. (웹 · 앱 공용 저장소 동기화 완료)');
  };

  const handleToggleComplete = async (id: string) => {
    const next = await toggleDiaryEntryComplete(id);
    setEntries(next);
  };

  const handleDelete = async (id: string) => {
    const next = await deleteDiaryEntry(id);
    setEntries(next);
    setConfirmDeleteId(null);
    setNotice('선택한 기록을 삭제했어요.');
  };

  const topPos = state.position.y || 24;

  return (
    <section
      ref={windowRef}
      data-window-id="diary"
      role="dialog"
      aria-label="다이어리"
      onPointerDownCapture={() => bringToFront('diary')}
      className="cyber-diary-window"
      style={{
        ...drag.windowStyle,
        left: state.isMaximized ? 6 : state.position.x || 'max(8px, calc((100vw - 1040px) / 2))',
        top: state.isMaximized ? 6 : topPos,
        width: state.isMaximized ? 'auto' : state.size.width,
        height: state.isMaximized ? 'auto' : state.size.height,
        right: state.isMaximized ? 6 : undefined,
        bottom: state.isMaximized ? 'calc(58px + env(safe-area-inset-bottom, 0px))' : undefined,
        maxWidth: state.isMaximized ? 'none' : 'calc(100vw - 12px)',
        maxHeight: state.isMaximized ? 'none' : `calc(100dvh - ${Math.max(66, topPos + 62)}px)`,
        zIndex: drag.windowStyle.zIndex,
      }}
    >
      <style data-cyber-feature-style="diary-v4">{DIARY_STYLES_V4}</style>
      <div
        className="cyber-window-shell cyber-diary-shell"
        data-frame="diary"
        data-focused={isWindowFocused('diary')}
      >
        <CyberFrameOrnaments kind="dashboard" />
        <div
          {...drag.titleBarProps}
          className={`cyber-window-titlebar cyber-diary-titlebar ${drag.titleBarProps.className || ''}`}
        >
          <div className="cyber-diary-title">
            <OSIcon kind="diary" />
            <div>
              <div className="cyber-window-eyebrow">
                OMNIS_CORE <span>// DIARY &amp; SCHEDULE</span>
              </div>
              <h2 className="cyber-window-name">다이어리 · 일정 관리</h2>
            </div>
          </div>
          <CyberWindowControls windowId="diary" windowLabel="다이어리" />
        </div>

        <div className="cyber-diary-body">
          <aside className="cyber-diary-sidebar">
            <div className="cyber-diary-card">
              <div className="cyber-diary-cal-head">
                <h3>
                  {monthYear}년 {monthNum}월
                </h3>
                <div className="cyber-diary-cal-nav">
                  <button
                    type="button"
                    className="cyber-diary-icon-btn"
                    aria-label="이전 달"
                    onClick={() => setViewMonth(new Date(monthYear, monthNum - 2, 1))}
                  >
                    <ChevronLeft size={14} />
                  </button>
                  <button
                    type="button"
                    className="cyber-diary-icon-btn"
                    onClick={() => selectDate(todayKey)}
                  >
                    오늘
                  </button>
                  <button
                    type="button"
                    className="cyber-diary-icon-btn"
                    aria-label="다음 달"
                    onClick={() => setViewMonth(new Date(monthYear, monthNum, 1))}
                  >
                    <ChevronRight size={14} />
                  </button>
                </div>
              </div>

              <div className="cyber-diary-cal-grid">
                {WEEKDAYS.map((d, i) => (
                  <b key={d} className="cyber-diary-cal-week" data-weekday={i}>
                    {d}
                  </b>
                ))}
                {calendarDays.map((day, i) => {
                  const dateKey = day ? formatDateKey(monthYear, monthNum, day) : '';
                  const summary = dateKey ? monthSummary[dateKey] : undefined;
                  return (
                    <button
                      key={i}
                      type="button"
                      disabled={!day}
                      className="cyber-diary-day"
                      data-weekday={i % 7}
                      data-today={dateKey === todayKey}
                      data-selected={!!day && selectedDate === dateKey}
                      onClick={() => day && selectDate(dateKey)}
                      aria-label={
                        day
                          ? `${monthYear}년 ${monthNum}월 ${day}일${summary ? ` · 기록 ${summary.total}건` : ''}`
                          : undefined
                      }
                    >
                      <span>{day || ''}</span>
                      {summary && (
                        <span className="cyber-diary-dots" aria-hidden="true">
                          {summary.hasSchedule && (
                            <i className="cyber-diary-dot cyber-diary-dot-schedule" />
                          )}
                          {summary.hasDiary && (
                            <i className="cyber-diary-dot cyber-diary-dot-diary" />
                          )}
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>

              <div className="cyber-diary-stats">
                <div className="cyber-diary-stat">
                  <strong>{monthTotals.total}</strong>
                  <span>월간 기록</span>
                </div>
                <div className="cyber-diary-stat">
                  <strong>{monthTotals.schedules}</strong>
                  <span>일정/기념</span>
                </div>
                <div className="cyber-diary-stat">
                  <strong>{monthTotals.completed}</strong>
                  <span>완료</span>
                </div>
              </div>
            </div>

            <div className="cyber-diary-card cyber-diary-filter-box">
              <div className="cyber-diary-search">
                <Search size={13} />
                <input
                  type="search"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="제목 · 내용 · 날짜 검색…"
                  aria-label="다이어리 기록 검색"
                />
              </div>
              <div className="cyber-diary-cat-row" role="group" aria-label="기록 분류 필터">
                <button
                  type="button"
                  className="cyber-diary-cat-btn"
                  aria-pressed={categoryFilter === 'all'}
                  onClick={() => setCategoryFilter('all')}
                >
                  전체
                </button>
                {(['schedule', 'diary', 'idea', 'milestone'] as DiaryCategory[]).map((cat) => (
                  <button
                    key={cat}
                    type="button"
                    className="cyber-diary-cat-btn"
                    aria-pressed={categoryFilter === cat}
                    onClick={() => setCategoryFilter(cat)}
                  >
                    {DIARY_CATEGORY_META[cat].label}
                  </button>
                ))}
              </div>
            </div>

            <div className="cyber-diary-card cyber-diary-sync-card">
              <div className="cyber-diary-sync-badge">
                <Sparkles size={13} />
                <span>크로스플랫폼 저장 연동</span>
              </div>
              <span>{platformLabel}</span>
              <span>다이어리 · 달력 데이터는 IndexedDB와 백업 JSON에 통합 저장됩니다.</span>
              {onTriggerDirectSave && (
                <button
                  type="button"
                  className="cyber-diary-save-now"
                  onClick={onTriggerDirectSave}
                >
                  <Save size={13} />
                  <span>지금 백업 저장 (Ctrl+S)</span>
                </button>
              )}
            </div>
          </aside>

          <div className="cyber-diary-main">
            <header className="cyber-diary-main-header">
              <div className="cyber-diary-date-nav">
                <button
                  type="button"
                  className="cyber-diary-icon-btn"
                  aria-label="이전 날짜"
                  onClick={() => selectDate(shiftDateKey(selectedDate, -1))}
                >
                  <ChevronLeft size={14} />
                </button>
                <div>
                  <h3>
                    {viewMode === 'timeline' && !searchQuery.trim()
                      ? '전체 일정 · 다이어리 타임라인'
                      : `${selectedLabel.main} (${selectedLabel.weekday})`}
                  </h3>
                  <span className="cyber-diary-date-sub">
                    {searchQuery.trim()
                      ? `검색 결과 ${visibleEntries.length}건`
                      : viewMode === 'timeline'
                        ? `전체 ${visibleEntries.length}건`
                        : `선택 날짜 기록 ${visibleEntries.length}건`}
                  </span>
                </div>
                <button
                  type="button"
                  className="cyber-diary-icon-btn"
                  aria-label="다음 날짜"
                  onClick={() => selectDate(shiftDateKey(selectedDate, 1))}
                >
                  <ChevronRight size={14} />
                </button>
              </div>

              <div className="cyber-diary-header-actions">
                <button
                  type="button"
                  className="cyber-diary-icon-btn"
                  onClick={() => setViewMode((v) => (v === 'date' ? 'timeline' : 'date'))}
                >
                  <CalendarDays size={13} />
                  <span>{viewMode === 'date' ? '전체 목록' : '선택 날짜'}</span>
                </button>
                <button
                  type="button"
                  className="cyber-diary-primary-btn"
                  onClick={() => openNewComposer('schedule')}
                >
                  <Plus size={14} />
                  <span>새 일정 · 다이어리</span>
                </button>
              </div>
            </header>

            {notice && (
              <div className="cyber-diary-notice" role="status">
                {notice}
              </div>
            )}

            {isComposing && (
              <form className="cyber-diary-composer" onSubmit={handleSubmitEntry}>
                <div className="cyber-diary-composer-grid">
                  <select
                    aria-label="기록 종류"
                    value={draftCategory}
                    onChange={(e) => setDraftCategory(e.target.value as DiaryCategory)}
                  >
                    <option value="schedule">일정</option>
                    <option value="diary">다이어리</option>
                    <option value="idea">아이디어</option>
                    <option value="milestone">기념일</option>
                  </select>
                  <input
                    type="text"
                    value={draftTitle}
                    onChange={(e) => setDraftTitle(e.target.value)}
                    placeholder="일정 제목 또는 오늘의 한 줄 제목"
                    maxLength={120}
                    autoFocus
                  />
                  <input
                    type="time"
                    aria-label="시간"
                    value={draftTime}
                    onChange={(e) => setDraftTime(e.target.value)}
                  />
                </div>
                <div className="cyber-diary-moods" role="group" aria-label="기분 태그">
                  {MOOD_PRESETS.map((mood) => (
                    <button
                      key={mood}
                      type="button"
                      className="cyber-diary-mood-btn"
                      aria-pressed={draftMood === mood}
                      onClick={() => setDraftMood((prev) => (prev === mood ? '' : mood))}
                    >
                      {mood}
                    </button>
                  ))}
                </div>
                <textarea
                  value={draftContent}
                  onChange={(e) => setDraftContent(e.target.value)}
                  placeholder="자세한 일정 메모나 오늘의 다이어리를 자유롭게 기록하세요…"
                />
                <div className="cyber-diary-composer-footer">
                  <span style={{ fontSize: 10, color: '#b79dd2' }}>
                    대상 날짜: {selectedDate} · Esc 취소 / Ctrl+S 전체 백업
                  </span>
                  <div style={{ display: 'flex', gap: 6 }}>
                    <button
                      type="button"
                      className="cyber-diary-icon-btn"
                      onClick={() => {
                        setIsComposing(false);
                        setEditingId(null);
                      }}
                    >
                      <X size={13} />
                      <span>취소</span>
                    </button>
                    <button type="submit" className="cyber-diary-primary-btn">
                      <Save size={13} />
                      <span>{editingId ? '수정 저장' : '기록 저장'}</span>
                    </button>
                  </div>
                </div>
              </form>
            )}

            <div className="cyber-diary-list">
              {visibleEntries.length === 0 ? (
                <div className="cyber-diary-empty">
                  <BookHeart size={30} color="#f19bff" />
                  <p>
                    {searchQuery.trim()
                      ? '검색 조건과 일치하는 일정/다이어리가 없습니다.'
                      : `${selectedLabel.main}에 등록된 일정이나 다이어리가 아직 없어요.`}
                  </p>
                  <button
                    type="button"
                    className="cyber-diary-primary-btn"
                    onClick={() => openNewComposer('schedule')}
                  >
                    <Plus size={14} />
                    <span>첫 일정 / 다이어리 남기기</span>
                  </button>
                </div>
              ) : (
                visibleEntries.map((entry) => {
                  const meta = DIARY_CATEGORY_META[entry.category];
                  return (
                    <article
                      key={entry.id}
                      className="cyber-diary-entry"
                      data-completed={Boolean(entry.completed)}
                    >
                      <div className="cyber-diary-entry-top">
                        <div className="cyber-diary-entry-title">
                          <button
                            type="button"
                            className="cyber-diary-check-btn"
                            aria-label={entry.completed ? '완료 해제' : '완료 표시'}
                            onClick={() => void handleToggleComplete(entry.id)}
                          >
                            {entry.completed ? <CheckCircle2 size={17} /> : <Circle size={17} />}
                          </button>
                          <strong>{entry.title}</strong>
                        </div>
                        <div className="cyber-diary-entry-actions">
                          <button
                            type="button"
                            className="cyber-diary-icon-btn"
                            aria-label={`${entry.title} 편집`}
                            onClick={() => openEditComposer(entry)}
                          >
                            <Pencil size={12} />
                          </button>
                          {confirmDeleteId === entry.id ? (
                            <>
                              <button
                                type="button"
                                className="cyber-diary-icon-btn"
                                style={{ borderColor: '#ff7fa6', color: '#ffb8ce' }}
                                onClick={() => void handleDelete(entry.id)}
                              >
                                삭제 확인
                              </button>
                              <button
                                type="button"
                                className="cyber-diary-icon-btn"
                                onClick={() => setConfirmDeleteId(null)}
                              >
                                취소
                              </button>
                            </>
                          ) : (
                            <button
                              type="button"
                              className="cyber-diary-icon-btn"
                              aria-label={`${entry.title} 삭제`}
                              onClick={() => setConfirmDeleteId(entry.id)}
                            >
                              <Trash2 size={12} />
                            </button>
                          )}
                        </div>
                      </div>

                      <div className="cyber-diary-badges">
                        <span className="cyber-diary-badge" style={{ color: meta.color }}>
                          {meta.label}
                        </span>
                        {(viewMode === 'timeline' || searchQuery.trim()) && (
                          <button
                            type="button"
                            className="cyber-diary-icon-btn"
                            style={{ minHeight: 20, padding: '1px 6px', fontSize: 10 }}
                            onClick={() => selectDate(entry.date)}
                          >
                            {entry.date}
                          </button>
                        )}
                        {entry.time && (
                          <span className="cyber-diary-badge" style={{ color: '#c4b0de' }}>
                            <Clock size={10} />
                            {entry.time}
                          </span>
                        )}
                        {entry.mood && (
                          <span className="cyber-diary-badge" style={{ color: '#ffb5ee' }}>
                            {entry.mood}
                          </span>
                        )}
                      </div>

                      {entry.content && (
                        <p className="cyber-diary-entry-content">{entry.content}</p>
                      )}
                    </article>
                  );
                })
              )}
            </div>
          </div>
        </div>
        <CyberFrameFooter kind="dashboard" />
      </div>
      {!state.isMaximized && !state.isPinned && resize.resizeHandles}
    </section>
  );
}
