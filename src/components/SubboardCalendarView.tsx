import React, { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { CalendarDays, ChevronLeft, ChevronRight, RefreshCw, Upload, X } from 'lucide-react';
import {
  CALENDAR_SYNC_V2_STATUS_EVENT,
  getCalendarBidirectionalSyncManager,
  type CalendarSyncStatusSnapshot,
} from '../utils/calendarBidirectionalSync';
import { buildCalendarCellDisplay, groupMonthEntriesByDate } from '../utils/calendarCellDisplay';
import {
  DIARY_CATEGORY_META,
  getEntriesForDate,
  getTodayDateKey,
  readDiaryEntriesSync,
  refreshDiaryFromStorage,
  type DiaryEntry,
} from '../utils/diaryStorage';
import {
  OS_DIARY_RECORDS_UPDATED_EVENT,
  readOsDiaryRecords,
  type OsDiaryRecord,
} from '../utils/osDiaryStorage';
import {
  buildCalendarMonthGrid,
  clearManualSubboardCalendarEntries,
  mergeSubboardCalendarEntries,
  parseManualCalendarImportJson,
  readManualSubboardCalendarEntries,
  saveManualSubboardCalendarEntries,
} from '../utils/subboardCalendar';

const WEEKDAYS = ['일', '월', '화', '수', '목', '금', '토'] as const;

export const SubboardCalendarView = memo(function SubboardCalendarView({
  active,
}: {
  active: boolean;
}) {
  const todayKey = getTodayDateKey();
  const [viewMonth, setViewMonth] = useState(() => {
    const now = new Date();
    return { year: now.getFullYear(), month: now.getMonth() + 1 };
  });
  const [selectedDateKey, setSelectedDateKey] = useState<string>(() => todayKey);
  const [diaryEntries, setDiaryEntries] = useState<DiaryEntry[]>(() => readDiaryEntriesSync());
  const [osDiaryRecords, setOsDiaryRecords] = useState<OsDiaryRecord[]>([]);
  const [manualEntries, setManualEntries] = useState<DiaryEntry[]>(() =>
    readManualSubboardCalendarEntries()
  );
  const [syncStatus, setSyncStatus] = useState<CalendarSyncStatusSnapshot>(() =>
    getCalendarBidirectionalSyncManager().getStatus()
  );
  const [isSyncing, setIsSyncing] = useState(false);
  const [fallbackNotice, setFallbackNotice] = useState('');
  const fileInputRef = useRef<HTMLInputElement>(null);
  const autoSyncedOnOpenRef = useRef(false);

  const reloadLocalData = useCallback(() => {
    setDiaryEntries(readDiaryEntriesSync());
    void readOsDiaryRecords()
      .then((records) => setOsDiaryRecords(records))
      .catch(() => {});
  }, []);

  const runDiarySync = useCallback(async () => {
    const manager = getCalendarBidirectionalSyncManager();
    const status = manager.getStatus();
    setSyncStatus(status);

    if (!status.authorized) {
      setFallbackNotice('다이어리 연동 안 됨 · 파일 불러오기로 일정을 가져올 수 있어요.');
      return;
    }

    setIsSyncing(true);
    try {
      const result = await manager.syncNow();
      setSyncStatus(manager.getStatus());
      await refreshDiaryFromStorage().catch(() => {});
      reloadLocalData();
      if (result.ok) {
        setFallbackNotice('');
      } else {
        setFallbackNotice(
          `${result.message || '자동 동기화에 실패했습니다.'} · 파일 불러오기로 수동 반영할 수 있어요.`
        );
      }
    } catch {
      setFallbackNotice('다이어리 동기화 중 오류가 발생했습니다. 파일 불러오기를 이용해 주세요.');
    } finally {
      setIsSyncing(false);
    }
  }, [reloadLocalData]);

  useEffect(() => {
    reloadLocalData();
    void refreshDiaryFromStorage()
      .then((entries) => setDiaryEntries(entries))
      .catch(() => {});
  }, [reloadLocalData]);

  useEffect(() => {
    if (!active) {
      autoSyncedOnOpenRef.current = false;
      return;
    }
    if (!autoSyncedOnOpenRef.current) {
      autoSyncedOnOpenRef.current = true;
      void runDiarySync();
    }
  }, [active, runDiarySync]);

  useEffect(() => {
    const handleDiaryUpdated = () => {
      setDiaryEntries(readDiaryEntriesSync());
    };
    const handleOsDiaryUpdated = () => {
      void readOsDiaryRecords()
        .then((records) => setOsDiaryRecords(records))
        .catch(() => {});
    };
    const handleSyncStatus = (event: Event) => {
      const detail = (event as CustomEvent<CalendarSyncStatusSnapshot>).detail;
      if (detail) {
        setSyncStatus(detail);
      } else {
        setSyncStatus(getCalendarBidirectionalSyncManager().getStatus());
      }
    };

    window.addEventListener('omnis-diary-updated', handleDiaryUpdated);
    window.addEventListener(OS_DIARY_RECORDS_UPDATED_EVENT, handleOsDiaryUpdated);
    window.addEventListener(CALENDAR_SYNC_V2_STATUS_EVENT, handleSyncStatus);
    return () => {
      window.removeEventListener('omnis-diary-updated', handleDiaryUpdated);
      window.removeEventListener(OS_DIARY_RECORDS_UPDATED_EVENT, handleOsDiaryUpdated);
      window.removeEventListener(CALENDAR_SYNC_V2_STATUS_EVENT, handleSyncStatus);
    };
  }, []);

  const allEntries = useMemo(
    () =>
      mergeSubboardCalendarEntries({
        diaryEntries,
        osDiaryRecords,
        manualEntries,
      }),
    [diaryEntries, osDiaryRecords, manualEntries]
  );

  const monthEntriesByDate = useMemo(
    () => groupMonthEntriesByDate(allEntries, viewMonth.year, viewMonth.month),
    [allEntries, viewMonth.year, viewMonth.month]
  );

  const selectedDayEntries = useMemo(
    () => getEntriesForDate(allEntries, selectedDateKey),
    [allEntries, selectedDateKey]
  );

  const gridCells = useMemo(
    () => buildCalendarMonthGrid(viewMonth.year, viewMonth.month),
    [viewMonth.year, viewMonth.month]
  );

  const moveMonth = (delta: number) => {
    setViewMonth((prev) => {
      let nextMonth = prev.month + delta;
      let nextYear = prev.year;
      if (nextMonth < 1) {
        nextMonth = 12;
        nextYear -= 1;
      } else if (nextMonth > 12) {
        nextMonth = 1;
        nextYear += 1;
      }
      return { year: nextYear, month: nextMonth };
    });
  };

  const jumpToToday = () => {
    const now = new Date();
    setViewMonth({ year: now.getFullYear(), month: now.getMonth() + 1 });
    setSelectedDateKey(getTodayDateKey());
  };

  const handleManualFileImport = async (files: FileList | null) => {
    const file = files?.[0];
    if (!file) return;
    try {
      const text = await file.text();
      const parsed = parseManualCalendarImportJson(text);
      if (!parsed.ok) {
        setFallbackNotice(parsed.error || '일정 파일을 불러오지 못했습니다.');
        return;
      }
      const saved = saveManualSubboardCalendarEntries(parsed.entries);
      setManualEntries(saved);
      setFallbackNotice(`수동 파일에서 일정 ${saved.length}건을 불러왔습니다.`);
    } catch {
      setFallbackNotice('일정 파일을 읽는 중 오류가 발생했습니다.');
    }
  };

  const handleClearManualEntries = () => {
    clearManualSubboardCalendarEntries();
    setManualEntries([]);
    setFallbackNotice('');
  };

  const syncLabel = syncStatus.authorized
    ? syncStatus.status === 'synced'
      ? `다이어리 연동됨${syncStatus.targetDeviceName ? ` (${syncStatus.targetDeviceName})` : ''}`
      : syncStatus.status === 'offline-queued'
        ? '오프라인 · 수동 불러오기 가능'
        : syncStatus.message || '다이어리 연동 대기'
    : '다이어리 미연동 · 수동 불러오기';

  return (
    <div className="subboard-calendar-stage" data-testid="subboard-calendar-view">
      {/* 상단 월 이동 및 연동 상태/수동 불러오기 바 */}
      <div className="subboard-calendar-toolbar">
        <div className="subboard-calendar-nav">
          <button
            type="button"
            title="이전 달"
            aria-label="이전 달"
            onClick={() => moveMonth(-1)}
          >
            <ChevronLeft size={14} />
          </button>
          <strong>
            {viewMonth.year}.{String(viewMonth.month).padStart(2, '0')}
          </strong>
          <button
            type="button"
            title="다음 달"
            aria-label="다음 달"
            onClick={() => moveMonth(1)}
          >
            <ChevronRight size={14} />
          </button>
          <button
            type="button"
            className="subboard-calendar-today-btn"
            onClick={jumpToToday}
            title="오늘 날짜로 이동"
          >
            오늘
          </button>
        </div>

        <div className="subboard-calendar-sync-actions">
          <button
            type="button"
            title="설정 다이어리 연동에서 다시 받아오기"
            disabled={isSyncing}
            onClick={() => void runDiarySync()}
          >
            <RefreshCw size={11} className={isSyncing ? 'animate-spin' : ''} />
            <span>동기화</span>
          </button>
          <button
            type="button"
            title="일정 JSON 파일 수동 불러오기"
            onClick={() => fileInputRef.current?.click()}
          >
            <Upload size={11} />
            <span>불러오기</span>
          </button>
        </div>
      </div>

      <div className="subboard-calendar-status-bar">
        <span className="truncate" title={fallbackNotice || syncLabel}>
          <CalendarDays size={11} />
          {fallbackNotice || syncLabel}
        </span>
        {manualEntries.length > 0 && (
          <button
            type="button"
            className="subboard-calendar-manual-badge"
            title="수동 불러온 일정 지우기"
            onClick={handleClearManualEntries}
          >
            수동 {manualEntries.length}건 <X size={10} />
          </button>
        )}
      </div>

      {/* 요일 헤더 */}
      <div className="subboard-calendar-weekdays" aria-hidden="true">
        {WEEKDAYS.map((day, idx) => (
          <span
            key={day}
            data-weekend={idx === 0 ? 'sun' : idx === 6 ? 'sat' : undefined}
          >
            {day}
          </span>
        ))}
      </div>

      {/* 달력 그리드 (읽기 전용) */}
      <div
        className="subboard-calendar-grid"
        role="grid"
        aria-label={`${viewMonth.year}년 ${viewMonth.month}월 일정 달력`}
      >
        {gridCells.map((cell) => {
          const dayEntries = monthEntriesByDate[cell.dateKey] || [];
          const display = buildCalendarCellDisplay(dayEntries, 2);
          const isToday = cell.dateKey === todayKey;
          const isSelected = cell.dateKey === selectedDateKey;

          return (
            <button
              key={cell.dateKey}
              type="button"
              role="gridcell"
              aria-selected={isSelected}
              data-outside={!cell.inCurrentMonth || undefined}
              data-today={isToday || undefined}
              data-selected={isSelected || undefined}
              data-weekend={
                cell.dayOfWeek === 0 ? 'sun' : cell.dayOfWeek === 6 ? 'sat' : undefined
              }
              className="subboard-calendar-cell"
              onClick={() => setSelectedDateKey(cell.dateKey)}
            >
              <span className="subboard-calendar-day-num">{cell.day}</span>
              <div className="subboard-calendar-cell-items">
                {display.visible.map((entry) => {
                  const meta = DIARY_CATEGORY_META[entry.category] || DIARY_CATEGORY_META.schedule;
                  return (
                    <span
                      key={entry.id}
                      className="subboard-calendar-pill"
                      style={{
                        borderColor: `${meta.color}66`,
                        color: meta.color,
                      }}
                      title={`${entry.time ? `${entry.time} ` : ''}${entry.title}`}
                    >
                      {entry.time ? `${entry.time} ` : ''}
                      {entry.title}
                    </span>
                  );
                })}
                {display.overflowCount > 0 && (
                  <span className="subboard-calendar-overflow">{display.overflowLabel}</span>
                )}
              </div>
            </button>
          );
        })}
      </div>

      {/* 선택한 날짜 일정 표시 (수정/삭제 기능 없는 순수 읽기 전용) */}
      <div className="subboard-calendar-detail" aria-label="선택한 날짜 일정">
        <div className="subboard-calendar-detail-head">
          <span>{selectedDateKey}</span>
          <small>{selectedDayEntries.length}건</small>
        </div>
        {selectedDayEntries.length === 0 ? (
          <p className="subboard-calendar-empty">등록된 일정이 없습니다.</p>
        ) : (
          <ul className="subboard-calendar-detail-list">
            {selectedDayEntries.map((entry) => {
              const meta = DIARY_CATEGORY_META[entry.category] || DIARY_CATEGORY_META.schedule;
              return (
                <li key={entry.id}>
                  <i style={{ backgroundColor: meta.dotColor }} aria-hidden="true" />
                  {entry.time && <time>{entry.time}</time>}
                  <span className="truncate">{entry.title}</span>
                </li>
              );
            })}
          </ul>
        )}
      </div>

      <input
        ref={fileInputRef}
        type="file"
        accept=".json,application/json"
        hidden
        onChange={(e) => {
          void handleManualFileImport(e.target.files);
          e.target.value = '';
        }}
      />
    </div>
  );
});
