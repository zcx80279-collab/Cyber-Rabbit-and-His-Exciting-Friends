import { AlertTriangle, CheckCircle2, FileText, Lock, RefreshCw } from 'lucide-react';
import { WORK_STATUS_LABELS, type CompanionSummary, type WorkOrder } from '../types/companion';

interface OverviewTabProps {
  summary: CompanionSummary | null;
  isConnected: boolean;
  refreshingUsageId: string | null;
  onRefreshUsage: (employeeId: string) => void;
  onSelectWorkOrder: (order: WorkOrder) => void;
}

export function OverviewTab({
  summary,
  isConnected,
  refreshingUsageId,
  onRefreshUsage,
  onSelectWorkOrder,
}: OverviewTabProps) {
  const counts = summary?.counts ?? { inProgress: 0, pendingApproval: 0, error: 0, completed: 0, total: 0 };
  const employees = summary?.employees ?? [];
  const attentionOrders = (summary?.workOrders ?? []).filter(
    (o) => o.status === 'pending_approval' || o.status === 'pending_permission'
  );

  return (
    <div className="space-y-5">
      {/* 3 요약 카운트 카드 */}
      <section className="grid grid-cols-3 gap-2.5">
        <div className="rounded-2xl border border-indigo-500/30 bg-indigo-950/30 p-3.5 text-center">
          <div className="text-xs font-medium text-indigo-300">작업 중</div>
          <div className="mt-1 text-2xl font-bold text-white">{counts.inProgress}</div>
        </div>
        <div className="rounded-2xl border border-amber-500/35 bg-amber-950/30 p-3.5 text-center">
          <div className="text-xs font-medium text-amber-300">승인 대기</div>
          <div className="mt-1 text-2xl font-bold text-amber-200">{counts.pendingApproval}</div>
        </div>
        <div className="rounded-2xl border border-rose-500/35 bg-rose-950/30 p-3.5 text-center">
          <div className="text-xs font-medium text-rose-300">오류</div>
          <div className="mt-1 text-2xl font-bold text-rose-200">{counts.error}</div>
        </div>
      </section>

      {/* 개발팀 현황 (PC 등록 직원 동적 표시) */}
      <section className="space-y-2.5">
        <div className="flex items-center justify-between">
          <h2 className="text-sm font-semibold tracking-tight text-slate-200">개발팀 현황</h2>
          {summary?.activeCodingService && (
            <span className="inline-flex items-center gap-1 rounded-full bg-fuchsia-500/20 px-2.5 py-0.5 text-[11px] font-medium text-fuchsia-200">
              <Lock className="h-3 w-3" />
              코딩 잠금: {summary.activeCodingService}
            </span>
          )}
        </div>

        {employees.length === 0 ? (
          <div className="rounded-2xl border border-white/10 bg-white/5 p-4 text-center text-xs text-slate-400">
            연결된 PC에서 직원 정보를 불러오는 중입니다.
          </div>
        ) : (
          <div className="space-y-2.5">
            {employees.map((emp) => {
              const weeklyPercent = emp.usageLimit?.data?.weekly?.usedPercent ?? null;
              const shortPercent = emp.usageLimit?.data?.shortTerm?.usedPercent ?? null;
              const canRefreshUsage = emp.id === 'claude' || emp.id === 'antigravity';
              const statusBadge =
                emp.status === 'working'
                  ? { label: '작업 중', cls: 'bg-emerald-500/20 text-emerald-300 border-emerald-500/30' }
                  : emp.status === 'error'
                    ? { label: '오류', cls: 'bg-rose-500/20 text-rose-300 border-rose-500/30' }
                    : { label: '대기 중', cls: 'bg-slate-500/20 text-slate-300 border-slate-500/30' };

              return (
                <div
                  key={emp.id}
                  className="rounded-2xl border border-white/10 bg-white/[0.04] p-3.5 space-y-2.5"
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2 min-w-0">
                      <span className="font-semibold text-white truncate">{emp.displayName}</span>
                      <span className="text-[11px] text-slate-400">{emp.rank}</span>
                      {emp.isCodingLocked && (
                        <span className="inline-flex items-center gap-0.5 rounded bg-fuchsia-500/25 px-1.5 py-0.5 text-[10px] text-fuchsia-200">
                          <Lock className="h-2.5 w-2.5" /> 코딩
                        </span>
                      )}
                    </div>
                    <span className={`shrink-0 rounded-full border px-2 py-0.5 text-[11px] font-medium ${statusBadge.cls}`}>
                      {statusBadge.label}
                    </span>
                  </div>

                  {(weeklyPercent !== null || shortPercent !== null) && (
                    <div className="space-y-1.5">
                      {weeklyPercent !== null && (
                        <div>
                          <div className="flex items-center justify-between text-xs text-slate-300">
                            <span>주간 사용량</span>
                            <span className="font-semibold text-white">{weeklyPercent}%</span>
                          </div>
                          <div className="mt-1 h-1.5 w-full overflow-hidden rounded-full bg-white/10">
                            <div
                              className={`h-full rounded-full ${
                                weeklyPercent >= 85
                                  ? 'bg-rose-400'
                                  : weeklyPercent >= 65
                                    ? 'bg-amber-400'
                                    : 'bg-fuchsia-400'
                              }`}
                              style={{ width: `${Math.min(100, Math.max(0, weeklyPercent))}%` }}
                            />
                          </div>
                        </div>
                      )}
                      {shortPercent !== null && (
                        <div className="flex items-center justify-between text-[11px] text-slate-400">
                          <span>단기 사용량: {shortPercent}%</span>
                          <span>초기화: {emp.usageLimit?.data?.shortTerm?.resetsAtKST || '-'}</span>
                        </div>
                      )}
                    </div>
                  )}

                  {canRefreshUsage && (
                    <div className="flex justify-end">
                      <button
                        type="button"
                        disabled={!isConnected || refreshingUsageId === emp.id}
                        onClick={() => onRefreshUsage(emp.id)}
                        className="inline-flex items-center gap-1 rounded-lg border border-white/10 bg-white/5 px-2.5 py-1 text-[11px] text-slate-300 active:scale-95 disabled:opacity-40"
                      >
                        <RefreshCw
                          className={`h-3 w-3 ${refreshingUsageId === emp.id ? 'animate-spin' : ''}`}
                        />
                        사용량 수동 갱신
                      </button>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </section>

      {/* 확인이 필요한 업무 */}
      <section className="space-y-2.5">
        <h2 className="text-sm font-semibold tracking-tight text-slate-200">확인이 필요한 업무</h2>
        {attentionOrders.length === 0 ? (
          <div className="flex items-center gap-2 rounded-2xl border border-white/10 bg-white/[0.03] p-4 text-xs text-slate-400">
            <CheckCircle2 className="h-4 w-4 text-emerald-400 shrink-0" />
            현재 승인이나 권한 확인이 필요한 업무가 없습니다.
          </div>
        ) : (
          <div className="space-y-2.5">
            {attentionOrders.map((order) => (
              <div
                key={order.id}
                className="rounded-2xl border border-amber-500/30 bg-amber-950/20 p-3.5 space-y-2.5"
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="font-semibold text-white truncate">{order.title}</div>
                    <div className="mt-0.5 text-xs text-amber-200/80">
                      담당: {order.currentAssignee || '미배정'} · {WORK_STATUS_LABELS[order.status]}
                    </div>
                  </div>
                  <AlertTriangle className="h-4 w-4 text-amber-400 shrink-0 mt-0.5" />
                </div>
                <button
                  type="button"
                  onClick={() => onSelectWorkOrder(order)}
                  className="flex w-full items-center justify-center gap-1.5 rounded-xl bg-amber-500/20 border border-amber-400/40 py-2 text-xs font-semibold text-amber-100 active:scale-[0.98]"
                >
                  <FileText className="h-3.5 w-3.5" />
                  보고서 확인
                </button>
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
