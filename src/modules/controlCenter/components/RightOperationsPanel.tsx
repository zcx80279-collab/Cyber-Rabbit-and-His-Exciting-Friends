import { useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  ClipboardList,
  Database,
  FileText,
  FolderArchive,
  ShieldCheck,
} from 'lucide-react';
import type { SharedControlStore } from '../types/controlCenter.ts';
import type { PendingApprovalAction } from './ApprovalModal.tsx';
import { getTaskStatusMeta } from './controlCenterAssets.ts';

interface RightOperationsPanelProps {
  store: SharedControlStore;
  pendingApproval: PendingApprovalAction | null;
  sessionApproved: boolean;
  onToggleSessionApproved: (next: boolean) => void;
  onApprovePending: () => void;
  onRejectPending: () => void;
}

type TaskFilter = 'all' | 'pending' | 'active' | 'completed' | 'error';

export function RightOperationsPanel({
  store,
  pendingApproval,
  sessionApproved,
  onToggleSessionApproved,
  onApprovePending,
  onRejectPending,
}: RightOperationsPanelProps) {
  const [taskFilter, setTaskFilter] = useState<TaskFilter>('all');

  const taskCounts = store.tasks.reduce(
    (acc, task) => {
      const cat = getTaskStatusMeta(task.status).category;
      acc[cat] += 1;
      return acc;
    },
    { pending: 0, active: 0, completed: 0, error: 0 }
  );

  const filteredTasks = store.tasks.filter((task) => {
    if (taskFilter === 'all') return true;
    return getTaskStatusMeta(task.status).category === taskFilter;
  });

  const completedReports = store.tasks.filter(
    (task) =>
      (task.status === 'COMPLETED' || task.status === 'PARTIAL') &&
      Boolean(task.finalSummary)
  );

  return (
    <aside
      className="cc-panel cc-right-col"
      aria-label="업무 관리 및 공동 저장소"
    >
      <div className="flex items-center justify-between border-b border-purple-400/20 px-3 py-2.5 shrink-0">
        <div className="flex items-center gap-1.5 min-w-0">
          <ClipboardList className="h-3.5 w-3.5 shrink-0 text-purple-300" />
          <h2 className="truncate text-xs font-bold tracking-wide text-purple-100">
            업무 관리 및 공동 저장소
          </h2>
        </div>
      </div>

      <div className="cc-scroll flex-1 min-h-0 divide-y divide-purple-400/20">
        {/* 1. 업무 현황 */}
        <section className="space-y-2.5 p-3">
          <div className="flex items-center justify-between">
            <h3 className="text-[11.5px] font-bold text-purple-100">업무 현황</h3>
            <span className="font-mono text-[10px] tabular-nums text-slate-400">
              총 {store.tasks.length}건
            </span>
          </div>

          <div className="grid grid-cols-4 gap-1 text-center">
            {(
              [
                ['pending', '대기', taskCounts.pending, 'text-slate-200'],
                ['active', '진행', taskCounts.active, 'text-cyan-300'],
                ['completed', '완료', taskCounts.completed, 'text-emerald-300'],
                ['error', '오류', taskCounts.error, 'text-rose-300'],
              ] as Array<[TaskFilter, string, number, string]>
            ).map(([id, label, count, valueColor]) => (
              <button
                key={id}
                type="button"
                onClick={() =>
                  setTaskFilter((prev) => (prev === id ? 'all' : id))
                }
                className={`rounded-lg border px-1 py-1.5 transition-colors cursor-pointer ${
                  taskFilter === id
                    ? 'border-purple-400 bg-purple-500/20'
                    : 'border-purple-400/15 bg-[#141028] hover:border-purple-400/40'
                }`}
              >
                <div className="text-[10px] text-slate-400">{label}</div>
                <div
                  className={`font-mono text-xs font-bold tabular-nums ${valueColor}`}
                >
                  {count}
                </div>
              </button>
            ))}
          </div>

          {filteredTasks.length === 0 ? (
            <div className="rounded-lg border border-dashed border-purple-400/20 bg-[#130f25]/60 px-2.5 py-3 text-center text-[11px] text-slate-400">
              {store.tasks.length === 0
                ? '등록된 업무가 없습니다.'
                : '해당 상태의 업무가 없습니다.'}
            </div>
          ) : (
            <div className="space-y-1.5">
              {filteredTasks.slice(0, 8).map((task) => {
                const meta = getTaskStatusMeta(task.status);
                return (
                  <div
                    key={task.id}
                    className="rounded-lg border border-purple-400/20 bg-[#141028] p-2 text-[11px]"
                  >
                    <div className="flex items-center justify-between gap-1.5">
                      <span
                        className={`rounded border px-1.5 py-0.5 text-[9.5px] font-semibold whitespace-nowrap ${meta.badge}`}
                      >
                        {meta.label}
                      </span>
                      <span className="font-mono text-[10px] tabular-nums text-slate-400">
                        호출 {task.totalAiCalls}/{task.maxHops}
                      </span>
                    </div>
                    <div className="mt-1 line-clamp-2 font-medium text-slate-100">
                      {task.commandText}
                    </div>
                    {task.finalSummary && (
                      <div className="mt-1 line-clamp-2 text-[10.5px] text-slate-400">
                        {task.finalSummary}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}

          {store.errors.length > 0 && (
            <div className="rounded-lg border border-rose-500/35 bg-rose-950/25 p-2 text-[10.5px] text-rose-200">
              <div className="flex items-center gap-1.5 font-semibold">
                <AlertTriangle className="h-3.5 w-3.5 shrink-0 text-rose-400" />
                <span>최근 오류 기록 ({store.errors.length}건)</span>
              </div>
              <div className="mt-1 line-clamp-2 text-rose-200/85">
                [{store.errors[0].code}] {store.errors[0].message}
              </div>
            </div>
          )}
        </section>

        {/* 2. 승인 관리 */}
        <section className="space-y-2 p-3">
          <div className="flex items-center justify-between gap-2">
            <h3 className="flex items-center gap-1.5 text-[11.5px] font-bold text-purple-100">
              <ShieldCheck className="h-3.5 w-3.5 text-amber-300" />
              <span>승인 관리</span>
            </h3>
            <button
              type="button"
              onClick={() => onToggleSessionApproved(!sessionApproved)}
              className={`rounded border px-1.5 py-0.5 text-[10px] font-medium whitespace-nowrap cursor-pointer ${
                sessionApproved
                  ? 'border-emerald-500/40 bg-emerald-500/15 text-emerald-300'
                  : 'border-amber-400/40 bg-amber-500/12 text-amber-200'
              }`}
            >
              {sessionApproved ? '세션 자동 승인' : '매 실행 확인'}
            </button>
          </div>

          {pendingApproval ? (
            <div className="space-y-2 rounded-lg border border-amber-400/50 bg-amber-500/10 p-2.5 text-[11px]">
              <div className="font-semibold text-amber-200">
                승인 대기: {pendingApproval.title}
              </div>
              <div className="line-clamp-2 font-mono text-[10.5px] text-slate-200">
                {pendingApproval.promptPreview}
              </div>
              <div className="flex items-center gap-1.5 pt-0.5">
                <button
                  type="button"
                  onClick={onApprovePending}
                  className="flex-1 rounded-md border border-purple-400 bg-purple-600/85 py-1 text-[10.5px] font-semibold text-white hover:bg-purple-500 cursor-pointer"
                >
                  승인
                </button>
                <button
                  type="button"
                  onClick={onRejectPending}
                  className="flex-1 rounded-md border border-purple-400/30 bg-[#1b1533] py-1 text-[10.5px] font-medium text-slate-200 hover:bg-[#251d44] cursor-pointer"
                >
                  거절
                </button>
              </div>
            </div>
          ) : (
            <div className="rounded-lg border border-purple-400/20 bg-[#141028] px-2.5 py-2 text-[11px] text-slate-400">
              현재 승인 대기 중인 요청이 없습니다.
            </div>
          )}
        </section>

        {/* 3. 공동 저장소 */}
        <section className="space-y-2 p-3">
          <div className="flex items-center justify-between gap-2">
            <h3 className="flex items-center gap-1.5 text-[11.5px] font-bold text-purple-100">
              <Database className="h-3.5 w-3.5 text-purple-300" />
              <span>공동 저장소</span>
            </h3>
            <span className="font-mono text-[10px] tabular-nums text-slate-400">
              기록 {store.commands.length + store.tasks.length + store.messages.length}
            </span>
          </div>

          <div className="rounded-lg border border-purple-400/20 bg-[#141028] p-2.5 text-[10.5px] text-slate-300">
            <div className="flex items-center justify-between gap-2">
              <span className="text-slate-400">마지막 동기화</span>
              <span className="font-mono tabular-nums text-purple-100">
                {new Date(store.lastSavedAt).toLocaleTimeString('ko-KR')}
              </span>
            </div>
            <div className="mt-1 flex flex-wrap gap-x-2.5 gap-y-0.5 font-mono text-[10px] tabular-nums text-slate-400">
              <span>명령 {store.commands.length}</span>
              <span>작업 {store.tasks.length}</span>
              <span>배정 {store.assignments.length}</span>
              <span>메시지 {store.messages.length}</span>
            </div>
          </div>

          {/* Completed Task Results / Reports (real data only) */}
          <div className="space-y-1.5">
            <div className="flex items-center gap-1 text-[10.5px] font-semibold text-slate-300">
              <FileText className="h-3 w-3 text-purple-300" />
              <span>결과물 및 보고서</span>
            </div>
            {completedReports.length === 0 ? (
              <div className="rounded-lg border border-dashed border-purple-400/20 bg-[#130f25]/60 px-2.5 py-2 text-[10.5px] text-slate-400">
                저장된 완료 보고서가 아직 없습니다.
              </div>
            ) : (
              completedReports.slice(0, 4).map((report) => (
                <div
                  key={report.id}
                  className="rounded-lg border border-purple-400/20 bg-[#141028] p-2 text-[10.5px]"
                >
                  <div className="flex items-center gap-1.5 text-emerald-300">
                    <CheckCircle2 className="h-3 w-3 shrink-0" />
                    <span className="truncate font-semibold text-slate-100">
                      {report.commandText}
                    </span>
                  </div>
                  <p className="mt-1 line-clamp-2 text-slate-400">
                    {report.finalSummary}
                  </p>
                </div>
              ))
            )}
          </div>

          {/* Honest Unimplemented State Notice per Section 5-4 */}
          <div className="rounded-lg border border-purple-400/20 bg-[#110d21] p-2 text-[10.5px] text-slate-400">
            <div className="flex items-center justify-between gap-2">
              <span className="inline-flex items-center gap-1 font-medium text-slate-300">
                <FolderArchive className="h-3 w-3 text-purple-300" />
                <span>공유 파일 첨부 · 탐색</span>
              </span>
              <span className="rounded border border-slate-500/40 bg-slate-500/15 px-1.5 py-0.5 font-mono text-[9.5px] text-slate-300">
                미구현
              </span>
            </div>
            <p className="mt-1 leading-relaxed text-[10px] text-slate-400">
              외부 파일 첨부 및 결과물 파일 내보내기 기능은 기존 백엔드에 미구현되어
              있어 현재 공용 저장소 작업·보고 기록만 표시합니다.
            </p>
          </div>
        </section>
      </div>
    </aside>
  );
}
