import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { CalendarDays, ChevronLeft, ChevronRight, RefreshCw } from 'lucide-react';
import { getAccessToken } from '../utils/googleDriveAuth';
import {
  buildCalendarMonthGrid,
  fetchCalendarMonth,
  toDateKey,
  type CalendarEvent,
} from '../utils/googleCalendar';

const WEEKDAYS = ['일', '월', '화', '수', '목', '금', '토'];
const REFRESH_MS = 5 * 60 * 1000;
const MAX_PILLS = 2;

export const SubboardCalendarView = React.memo(function SubboardCalendarView({
  active = true,
}: {
  active?: boolean;
}) {
  const [viewMonth, setViewMonth] = useState(() => {
    const now = new Date();
    return { year: now.getFullYear(), month: now.getMonth() + 1 };
  });
  const [selectedDateKey, setSelectedDateKey] = useState(() => toDateKey(new Date()));
  const [eventsByDate, setEventsByDate] = useState<Record<string, CalendarEvent[]>>({});
  const [isLoading, setIsLoading] = useState(false);
  const [status, setStatus] = useState('구글 캘린더 연결 확인 중');
  const [reload, setReload] = useState(0);

  useEffect(() => {
    if (!active) return;
    let alive = true;
    const load = async () => {
      setIsLoading(true);
      try {
        const token = await getAccessToken();
        if (!token) {
          if (alive) {
            setEventsByDate({});
            setStatus('설정에서 Google 계정을 연결해 주세요');
          }
          return;
        }
        const next = await fetchCalendarMonth(token, viewMonth.year, viewMonth.month);
        if (alive) {
          setEventsByDate(next);
          setStatus('구글 캘린더 (보기 전용)');
        }
      } catch (err) {
        if (alive) {
          setEventsByDate({});
          setStatus(err instanceof Error ? err.message : '구글 캘린더를 불러오지 못했어요.');
        }
      } finally {
        if (alive) setIsLoading(false);
      }
    };
    void load();
    const timer = window.setInterval(() => void load(), REFRESH_MS);
    return () => {
      alive = false;
      window.clearInterval(timer);
    };
  }, [active, viewMonth, reload]);

  const gridCells = useMemo(
    () => buildCalendarMonthGrid(viewMonth.year, viewMonth.month),
    [viewMonth],
  );
  const todayKey = toDateKey(new Date());
  const selectedEvents = eventsByDate[selectedDateKey] || [];

  const moveMonth = useCallback((delta: number) => {
    setViewMonth((prev) => {
      const next = new Date(prev.year, prev.month - 1 + delta, 1);
      return { year: next.getFullYear(), month: next.getMonth() + 1 };
    });
  }, []);

  const jumpToToday = () => {
    const now = new Date();
    setViewMonth({ year: now.getFullYear(), month: now.getMonth() + 1 });
    setSelectedDateKey(toDateKey(now));
  };

  return (
    <div className="subboard-calendar-stage" data-testid="subboard-calendar-view">
      <div className="subboard-calendar-toolbar">
        <div className="subboard-calendar-nav">
          <button type="button" title="이전 달" aria-label="이전 달" onClick={() => moveMonth(-1)}>
            <ChevronLeft size={14} />
          </button>
          <strong>
            {viewMonth.year}.{String(viewMonth.month).padStart(2, '0')}
          </strong>
          <button type="button" title="다음 달" aria-label="다음 달" onClick={() => moveMonth(1)}>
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
            title="구글 캘린더 다시 불러오기"
            disabled={isLoading}
            onClick={() => setReload((value) => value + 1)}
          >
            <RefreshCw size={11} className={isLoading ? 'animate-spin' : ''} />
            <span>새로고침</span>
          </button>
        </div>
      </div>

      <div className="subboard-calendar-status-bar">
        <span className="truncate" title={status}>
          <CalendarDays size={11} />
          {status}
        </span>
      </div>

      <div className="subboard-calendar-weekdays" aria-hidden="true">
        {WEEKDAYS.map((day, idx) => (
          <span key={day} data-weekend={idx === 0 ? 'sun' : idx === 6 ? 'sat' : undefined}>
            {day}
          </span>
        ))}
      </div>

      <div
        className="subboard-calendar-grid"
        role="grid"
        aria-label={`${viewMonth.year}년 ${viewMonth.month}월 일정 달력`}
      >
        {gridCells.map((cell) => {
          const dayEvents = eventsByDate[cell.dateKey] || [];
          const isSelected = cell.dateKey === selectedDateKey;
          return (
            <button
              key={cell.dateKey}
              type="button"
              role="gridcell"
              aria-selected={isSelected}
              data-outside={!cell.inCurrentMonth || undefined}
              data-today={cell.dateKey === todayKey || undefined}
              data-selected={isSelected || undefined}
              data-weekend={cell.dayOfWeek === 0 ? 'sun' : cell.dayOfWeek === 6 ? 'sat' : undefined}
              className="subboard-calendar-cell"
              onClick={() => setSelectedDateKey(cell.dateKey)}
            >
              <span className="subboard-calendar-day-num">{cell.day}</span>
              <div className="subboard-calendar-cell-items">
                {dayEvents.slice(0, MAX_PILLS).map((event) => (
                  <span
                    key={event.id}
                    className="subboard-calendar-pill"
                    title={`${event.time ? `${event.time} ` : ''}${event.title}`}
                  >
                    {event.time ? `${event.time} ` : ''}
                    {event.title}
                  </span>
                ))}
                {dayEvents.length > MAX_PILLS && (
                  <span className="subboard-calendar-overflow">+{dayEvents.length - MAX_PILLS}</span>
                )}
              </div>
            </button>
          );
        })}
      </div>

      <div className="subboard-calendar-detail" aria-label="선택한 날짜 일정">
        <div className="subboard-calendar-detail-head">
          <span>{selectedDateKey}</span>
          <small>{selectedEvents.length}건</small>
        </div>
        {selectedEvents.length === 0 ? (
          <p className="subboard-calendar-empty">등록된 일정이 없습니다.</p>
        ) : (
          <ul className="subboard-calendar-detail-list">
            {selectedEvents.map((event) => (
              <li key={event.id}>
                <i style={{ backgroundColor: '#c084fc' }} aria-hidden="true" />
                {event.time && <time>{event.time}</time>}
                <span className="truncate">{event.title}</span>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
});
