import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  CalendarDays,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Circle,
  Clock,
  ListTodo,
  Pencil,
  Play,
  RefreshCw,
  Trash2,
  X,
} from 'lucide-react';
import {
  DIARY_CATEGORY_META,
  type DiaryEntry,
  deleteDiaryEntry,
  formatDateKey,
  getMonthScheduleSummary,
  getTodayDateKey,
  readDiaryEntriesSync,
  readSelectedDiaryDate,
  setSelectedDiaryDate,
  toggleDiaryEntryComplete,
} from '../utils/diaryStorage';
import {
  CALENDAR_SYNC_V2_STATUS_EVENT,
  getCalendarBidirectionalSyncManager,
} from '../utils/calendarBidirectionalSync';
import { notionApi, type NotionScheduledJobDto } from '../utils/notionClient';

const WEEKDAYS = ['일', '월', '화', '수', '목', '금', '토'] as const;

interface NotionSchedulePaneProps {
  scheduledJobs: NotionScheduledJobDto[];
  onJobsChanged: () => void;
}

// 달력 일정(일정·기념일)만 연동한다. 일기·아이디어(메모)는 표시하지 않는다.
const readCalendarEntries = (): DiaryEntry[] =>
  readDiaryEntriesSync().filter((e) => e.category === 'schedule' || e.category === 'milestone');

const JOB_STATUS_META: Record<
  NotionScheduledJobDto['status'],
  { label: string; color: string; bg: string }
> = {
  pending: { label: '예약 대기', color: '#6ef0ff', bg: 'rgba(110,240,255,0.14)' },
  running: { label: '업로드 중', color: '#fbbf24', bg: 'rgba(251,191,36,0.16)' },
  completed: { label: '완료', color: '#4ade80', bg: 'rgba(74,222,128,0.16)' },
  failed: { label: '실패', color: '#fb7185', bg: 'rgba(251,113,133,0.18)' },
  canceled: { label: '취소됨', color: '#94a3b8', bg: 'rgba(148,163,184,0.14)' },
};

export const NotionSchedulePane: React.FC<NotionSchedulePaneProps> = ({
  scheduledJobs,
  onJobsChanged,
}) => {
  const [viewMode, setViewMode] = useState<'calendar' | 'synced_list'>('calendar');
  const [entries, setEntries] = useState<DiaryEntry[]>(readCalendarEntries);
  const [selectedDate, setSelectedDate] = useState<string>(
    () => readSelectedDiaryDate() || getTodayDateKey()
  );
  const [viewMonth, setViewMonth] = useState<{ year: number; month: number }>(() => {
    const initial = readSelectedDiaryDate() || getTodayDateKey();
    const [y, m] = initial.split('-').map(Number);
    const now = new Date();
    return {
      year: Number.isFinite(y) ? y : now.getFullYear(),
      month: Number.isFinite(m) ? m - 1 : now.getMonth(),
    };
  });
  const [syncing, setSyncing] = useState(false);

  // Inline edit state for scheduled Notion job
  const [editingJobId, setEditingJobId] = useState<string | null>(null);
  const [editTitle, setEditTitle] = useState('');
  const [editScheduledFor, setEditScheduledFor] = useState('');
  const [jobBusyId, setJobBusyId] = useState<string | null>(null);
  const [jobNotice, setJobNotice] = useState<string | null>(null);

  useEffect(() => {
    const refreshEntries = () => setEntries(readCalendarEntries());
    window.addEventListener('omnis-diary-updated', refreshEntries);
    window.addEventListener('storage', refreshEntries);
    window.addEventListener(CALENDAR_SYNC_V2_STATUS_EVENT, refreshEntries);
    return () => {
      window.removeEventListener('omnis-diary-updated', refreshEntries);
      window.removeEventListener('storage', refreshEntries);
      window.removeEventListener(CALENDAR_SYNC_V2_STATUS_EVENT, refreshEntries);
    };
  }, []);

  const handleSelectDate = (dateKey: string) => {
    setSelectedDate(dateKey);
    setSelectedDiaryDate(dateKey);
  };

  const handleManualSync = async () => {
    setSyncing(true);
    try {
      const manager = getCalendarBidirectionalSyncManager();
      if (manager.getStatus().authorized) {
        await manager.syncNow();
      }
      setEntries(readCalendarEntries());
      onJobsChanged();
    } catch {
      // Ignore unlinked sync errors
    } finally {
      setSyncing(false);
    }
  };

  // NOTE: diaryStorage month helpers take 1-indexed month (1..12)
  const monthSummary = useMemo(
    () => getMonthScheduleSummary(entries, viewMonth.year, viewMonth.month + 1),
    [entries, viewMonth]
  );

  const monthEntriesByDate = useMemo(() => {
    const prefix = `${viewMonth.year}-${String(viewMonth.month + 1).padStart(2, '0')}-`;
    const map: Record<string, DiaryEntry[]> = {};
    for (const entry of entries) {
      if (!entry.date.startsWith(prefix)) continue;
      if (!map[entry.date]) map[entry.date] = [];
      map[entry.date].push(entry);
    }
    return map;
  }, [entries, viewMonth]);

  const jobsByDate = useMemo(() => {
    const map: Record<string, NotionScheduledJobDto[]> = {};
    for (const job of scheduledJobs) {
      if (job.status === 'canceled') continue;
      const key = job.scheduledDateKey;
      if (!map[key]) map[key] = [];
      map[key].push(job);
    }
    return map;
  }, [scheduledJobs]);

  const calendarCells = useMemo(() => {
    const firstDay = new Date(viewMonth.year, viewMonth.month, 1).getDay();
    const daysInMonth = new Date(viewMonth.year, viewMonth.month + 1, 0).getDate();
    const cells: Array<{ dateKey: string; day: number } | null> = [];
    for (let i = 0; i < firstDay; i += 1) cells.push(null);
    for (let day = 1; day <= daysInMonth; day += 1) {
      cells.push({
        dateKey: formatDateKey(viewMonth.year, viewMonth.month + 1, day),
        day,
      });
    }
    return cells;
  }, [viewMonth]);

  // Date-grouped unified list for '연동 일정' full-pane mode
  const groupedSyncedDates = useMemo(() => {
    const dateSet = new Set<string>();
    const diaryByDate: Record<string, DiaryEntry[]> = {};
    const notionByDate: Record<string, NotionScheduledJobDto[]> = {};

    for (const e of entries) {
      dateSet.add(e.date);
      if (!diaryByDate[e.date]) diaryByDate[e.date] = [];
      diaryByDate[e.date].push(e);
    }
    for (const j of scheduledJobs) {
      dateSet.add(j.scheduledDateKey);
      if (!notionByDate[j.scheduledDateKey]) notionByDate[j.scheduledDateKey] = [];
      notionByDate[j.scheduledDateKey].push(j);
    }

    return Array.from(dateSet)
      .sort((a, b) => b.localeCompare(a))
      .map((dateKey) => ({
        dateKey,
        diaryEntries: diaryByDate[dateKey] || [],
        notionJobs: notionByDate[dateKey] || [],
      }));
  }, [entries, scheduledJobs]);

  const handleStartEditJob = (job: NotionScheduledJobDto) => {
    setEditingJobId(job.id);
    setEditTitle(job.title);
    const dt = new Date(job.scheduledFor);
    if (!Number.isNaN(dt.getTime())) {
      const pad = (n: number) => String(n).padStart(2, '0');
      setEditScheduledFor(
        `${dt.getFullYear()}-${pad(dt.getMonth() + 1)}-${pad(dt.getDate())}T${pad(dt.getHours())}:${pad(dt.getMinutes())}`
      );
    } else {
      setEditScheduledFor(job.scheduledFor.slice(0, 16));
    }
  };

  const handleSaveJobEdit = async (jobId: string) => {
    setJobBusyId(jobId);
    setJobNotice(null);
    try {
      const iso = editScheduledFor ? new Date(editScheduledFor).toISOString() : undefined;
      await notionApi.updateSchedule(jobId, {
        title: editTitle.trim(),
        scheduledFor: iso,
      });
      setEditingJobId(null);
      onJobsChanged();
    } catch (err) {
      setJobNotice(err instanceof Error ? err.message : '예약 수정에 실패했습니다.');
    } finally {
      setJobBusyId(null);
    }
  };

  const handleCancelJob = async (jobId: string) => {
    setJobBusyId(jobId);
    setJobNotice(null);
    try {
      await notionApi.cancelSchedule(jobId);
      onJobsChanged();
    } catch (err) {
      setJobNotice(err instanceof Error ? err.message : '예약 취소에 실패했습니다.');
    } finally {
      setJobBusyId(null);
    }
  };

  const handleRunJobNow = async (jobId: string) => {
    setJobBusyId(jobId);
    setJobNotice(null);
    try {
      const res = await notionApi.runScheduleNow(jobId);
      if (!res.ok && res.job.errorMessage) {
        setJobNotice(`실행 실패: ${res.job.errorMessage}`);
      }
      onJobsChanged();
    } catch (err) {
      setJobNotice(err instanceof Error ? err.message : '예약 실행에 실패했습니다.');
    } finally {
      setJobBusyId(null);
    }
  };

  const todayKey = getTodayDateKey();

  return (
    <div className="np-right-pane" data-schedule-view={viewMode}>
      {/* Top View Switcher: 달력 ↔ 연동 일정 (switches ENTIRE right 30% pane) */}
      <div className="np-pane-header">
        <div className="np-view-tabs" role="tablist" aria-label="달력 및 일정 화면 전환">
          <button
            type="button"
            role="tab"
            aria-selected={viewMode === 'calendar'}
            className={`np-tab-btn ${viewMode === 'calendar' ? 'is-active' : ''}`}
            onClick={() => setViewMode('calendar')}
          >
            <CalendarDays size={14} />
            <span>달력</span>
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={viewMode === 'synced_list'}
            className={`np-tab-btn ${viewMode === 'synced_list' ? 'is-active' : ''}`}
            onClick={() => setViewMode('synced_list')}
          >
            <ListTodo size={14} />
            <span>연동 일정</span>
          </button>
        </div>

        <div className="np-header-actions">
          <button
            type="button"
            className="np-icon-btn"
            title="연동 일정 새로고침"
            onClick={handleManualSync}
            disabled={syncing}
          >
            <RefreshCw size={13} className={syncing ? 'animate-spin' : ''} />
          </button>
        </div>
      </div>

      {jobNotice && (
        <div className="np-inline-alert">
          <AlertTriangle size={13} />
          <span>{jobNotice}</span>
          <button type="button" onClick={() => setJobNotice(null)} aria-label="닫기">
            <X size={12} />
          </button>
        </div>
      )}

      {/* FULL RIGHT 30% SWITCH: Calendar View vs Synced Schedule List View */}
      {viewMode === 'calendar' ? (
        <div className="np-calendar-full">
          <div className="np-month-nav">
            <button
              type="button"
              className="np-icon-btn"
              onClick={() =>
                setViewMonth((prev) =>
                  prev.month === 0
                    ? { year: prev.year - 1, month: 11 }
                    : { year: prev.year, month: prev.month - 1 }
                )
              }
              aria-label="이전 달"
            >
              <ChevronLeft size={15} />
            </button>
            <span className="np-month-label">
              {viewMonth.year}년 {viewMonth.month + 1}월
            </span>
            <button
              type="button"
              className="np-icon-btn"
              onClick={() =>
                setViewMonth((prev) =>
                  prev.month === 11
                    ? { year: prev.year + 1, month: 0 }
                    : { year: prev.year, month: prev.month + 1 }
                )
              }
              aria-label="다음 달"
            >
              <ChevronRight size={15} />
            </button>
            <button
              type="button"
              className="np-mini-btn"
              onClick={() => {
                const now = new Date();
                setViewMonth({ year: now.getFullYear(), month: now.getMonth() });
                handleSelectDate(todayKey);
              }}
            >
              오늘
            </button>
          </div>

          <div className="np-weekdays">
            {WEEKDAYS.map((day, idx) => (
              <div
                key={day}
                className={`np-weekday ${idx === 0 ? 'is-sun' : idx === 6 ? 'is-sat' : ''}`}
              >
                {day}
              </div>
            ))}
          </div>

          <div className="np-cal-grid">
            {calendarCells.map((cell, idx) => {
              if (!cell) return <div key={`empty-${idx}`} className="np-cal-cell is-empty" />;
              const summary = monthSummary[cell.dateKey];
              const dayEntries = monthEntriesByDate[cell.dateKey] || [];
              const dayJobs = jobsByDate[cell.dateKey] || [];
              const isSelected = cell.dateKey === selectedDate;
              const isToday = cell.dateKey === todayKey;

              return (
                <button
                  key={cell.dateKey}
                  type="button"
                  className={`np-cal-cell ${isSelected ? 'is-selected' : ''} ${isToday ? 'is-today' : ''}`}
                  onClick={() => handleSelectDate(cell.dateKey)}
                >
                  <div className="np-cal-cell-head">
                    <span className="np-cal-day">{cell.day}</span>
                    <div className="np-cal-dots">
                      {summary && summary.total > 0 && (
                        <span
                          className={`np-dot np-dot-diary ${summary.completed === summary.total ? 'is-done' : ''}`}
                          title={`일정 ${summary.total}건 · 완료 ${summary.completed}건`}
                        >
                          {summary.completed === summary.total ? '✓' : ''}
                          {summary.total}
                        </span>
                      )}
                      {dayJobs.length > 0 && (
                        <span
                          className={`np-dot np-dot-notion ${dayJobs.every((j) => j.status === 'completed') ? 'is-done' : ''}`}
                          title={`노션 예약 ${dayJobs.length}건`}
                        >
                          {dayJobs.every((j) => j.status === 'completed') ? '✓' : ''}N{dayJobs.length}
                        </span>
                      )}
                    </div>
                  </div>
                  {dayEntries.length > 0 && (
                    <div className="np-cal-previews">
                      {dayEntries.slice(0, 2).map((item) => (
                        <span
                          key={item.id}
                          className={`np-cal-preview-item ${item.completed ? 'is-done' : ''}`}
                        >
                          {item.completed ? '✓ ' : ''}
                          {item.title}
                        </span>
                      ))}
                    </div>
                  )}
                </button>
              );
            })}
          </div>
        </div>
      ) : (
        /* FULL RIGHT 30%: Synced Schedule List View (연동 일정) */
        <div className="np-synced-list-full">
          {groupedSyncedDates.length === 0 ? (
            <div className="np-empty-state">
              <ListTodo size={28} />
              <p>연동된 일정이 없습니다.</p>
            </div>
          ) : (
            groupedSyncedDates.map(({ dateKey, diaryEntries, notionJobs }) => (
              <section key={dateKey} className="np-date-group">
                <header className="np-date-group-header">
                  <span className="np-date-group-title">
                    {dateKey}
                    {dateKey === todayKey ? ' (오늘)' : ''}
                  </span>
                  <span className="np-card-time">
                    {diaryEntries.length + notionJobs.length}건
                  </span>
                </header>

                <div className="np-date-group-body">
                  {/* Synced Cyber Diary entries */}
                  {diaryEntries.map((entry) => {
                    const meta = DIARY_CATEGORY_META[entry.category] || DIARY_CATEGORY_META.schedule;
                    return (
                      <div key={entry.id} className={`np-schedule-card is-diary ${entry.completed ? 'is-done' : ''}`}>
                        <button
                          type="button"
                          className="np-check-btn"
                          onClick={() => {
                            toggleDiaryEntryComplete(entry.id);
                            setEntries(readCalendarEntries());
                          }}
                          aria-label="완료 전환"
                        >
                          {entry.completed ? <CheckCircle2 size={15} /> : <Circle size={15} />}
                        </button>
                        <div className="np-card-main">
                          <div className="np-card-top">
                            <span
                              className="np-pill"
                              style={{ color: meta.color, borderColor: `${meta.color}55` }}
                            >
                              다이어리 · {meta.label}
                            </span>
                            {entry.time && (
                              <span className="np-card-time">
                                <Clock size={11} /> {entry.time}
                              </span>
                            )}
                          </div>
                          <div className="np-card-title">
                            {entry.title}
                          </div>
                          {entry.content && <div className="np-card-desc">{entry.content}</div>}
                        </div>
                        <button
                          type="button"
                          className="np-icon-btn"
                          onClick={() => {
                            deleteDiaryEntry(entry.id);
                            setEntries(readCalendarEntries());
                          }}
                          title="일정 삭제"
                        >
                          <Trash2 size={13} />
                        </button>
                      </div>
                    );
                  })}

                  {/* Notion Scheduled Uploads */}
                  {notionJobs.map((job) => {
                    const st = JOB_STATUS_META[job.status];
                    const isEditing = editingJobId === job.id;
                    const busy = jobBusyId === job.id;

                    return (
                      <div key={job.id} className={`np-schedule-card is-notion status-${job.status} ${job.status === 'completed' ? 'is-done' : ''}`}>
                        <div className="np-card-main">
                          <div className="np-card-top">
                            <span
                              className="np-pill"
                              style={{ color: st.color, backgroundColor: st.bg, borderColor: `${st.color}55` }}
                            >
                              노션 예약 · {st.label}
                            </span>
                            <span className="np-pill is-target">
                              {job.targetLabel}
                              {job.dataSourceName ? ` / ${job.dataSourceName}` : ''}
                            </span>
                            <span className="np-card-time">
                              <Clock size={11} /> {job.scheduledFor.slice(11, 16) || '예약'}
                            </span>
                          </div>

                          {isEditing ? (
                            <div className="np-edit-job-box">
                              <input
                                type="text"
                                value={editTitle}
                                onChange={(e) => setEditTitle(e.target.value)}
                                placeholder="제목"
                              />
                              <input
                                type="datetime-local"
                                value={editScheduledFor}
                                onChange={(e) => setEditScheduledFor(e.target.value)}
                              />
                              <div className="np-edit-job-actions">
                                <button
                                  type="button"
                                  className="np-mini-btn is-accent"
                                  disabled={busy}
                                  onClick={() => handleSaveJobEdit(job.id)}
                                >
                                  저장
                                </button>
                                <button
                                  type="button"
                                  className="np-mini-btn"
                                  onClick={() => setEditingJobId(null)}
                                >
                                  취소
                                </button>
                              </div>
                            </div>
                          ) : (
                            <>
                              <div className="np-card-title">
                                {job.status === 'completed' ? '✓ ' : ''}
                                {job.title}
                              </div>
                              {job.description && <div className="np-card-desc">{job.description}</div>}
                              {job.files.length > 0 && (
                                <div className="np-card-files">
                                  첨부 {job.files.length}개:{' '}
                                  {job.files.map((f) => f.fileName).join(', ')}
                                </div>
                              )}
                              {job.errorMessage && (
                                <div className="np-card-error">
                                  <AlertTriangle size={12} /> {job.errorMessage}
                                </div>
                              )}
                            </>
                          )}
                        </div>

                        {!isEditing && (job.status === 'pending' || job.status === 'failed') && (
                          <div className="np-card-actions">
                            <button
                              type="button"
                              className="np-icon-btn"
                              title="지금 즉시 업로드"
                              disabled={busy}
                              onClick={() => handleRunJobNow(job.id)}
                            >
                              <Play size={12} />
                            </button>
                            <button
                              type="button"
                              className="np-icon-btn"
                              title="예약 수정"
                              disabled={busy}
                              onClick={() => handleStartEditJob(job)}
                            >
                              <Pencil size={12} />
                            </button>
                            <button
                              type="button"
                              className="np-icon-btn"
                              title="예약 취소"
                              disabled={busy}
                              onClick={() => handleCancelJob(job.id)}
                            >
                              <Trash2 size={12} />
                            </button>
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              </section>
            ))
          )}
        </div>
      )}
    </div>
  );
};
