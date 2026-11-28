import { memo } from 'react';
import { ClipboardList, Plus } from 'lucide-react';
import type { WorkPlanRecord } from '../types/controlCenter.ts';
import { getWorkPlanStatusMeta } from './controlCenterAssets.ts';
import { formatDateTimeCompact } from './WorkDetailModals.tsx';

export interface WorkPlanPanelProps {
  workPlans: WorkPlanRecord[];
  selectedPlanId?: string | null;
  onCreatePlan: () => void;
  onOpenPlan: (planId: string) => void;
}

export const WorkPlanPanel = memo(function WorkPlanPanel({
  workPlans,
  selectedPlanId = null,
  onCreatePlan,
  onOpenPlan,
}: WorkPlanPanelProps) {
  return (
    <section
      className="cc-panel cc-left-workplan-panel"
      aria-label="작업 계획서 목록"
    >
      <div className="flex items-center justify-between gap-1.5 border-b border-purple-400/20 px-2 py-1.5 shrink-0">
        <div className="flex items-center gap-1.5 min-w-0">
          <ClipboardList className="h-3.5 w-3.5 shrink-0 text-cyan-300" />
          <h2 className="truncate text-[11.5px] font-bold tracking-wide text-purple-100">
            작업 계획서
          </h2>
          <span className="shrink-0 rounded bg-purple-500/15 px-1.5 py-0.2 font-mono text-[9.5px] tabular-nums text-purple-200">
            {workPlans.length}
          </span>
        </div>

        <button
          type="button"
          onClick={onCreatePlan}
          className="inline-flex shrink-0 items-center gap-1 rounded-md border border-purple-400/45 bg-purple-600/35 px-2 py-0.5 text-[10px] font-semibold text-purple-100 hover:border-purple-300 hover:bg-purple-500/45 whitespace-nowrap cursor-pointer"
        >
          <Plus className="h-3 w-3" />
          <span>작성</span>
        </button>
      </div>

      <div className="cc-scroll flex-1 min-h-0 space-y-1 p-1.5">
        {workPlans.length === 0 ? (
          <div className="rounded-lg border border-dashed border-purple-400/20 px-2.5 py-3 text-center text-[10.5px] leading-relaxed text-slate-400">
            등록된 작업 계획서가 없습니다.
            <br />
            상단 <strong>작성</strong> 버튼으로 새 계획서를 추가하세요.
          </div>
        ) : (
          workPlans.map((plan) => {
            const statusMeta = getWorkPlanStatusMeta(plan.status);
            const isSelected = selectedPlanId === plan.id;
            return (
              <button
                key={plan.id}
                type="button"
                onClick={() => onOpenPlan(plan.id)}
                className={`w-full rounded-lg border px-2 py-1.5 text-left transition-colors cursor-pointer ${
                  isSelected
                    ? 'border-purple-400 bg-purple-500/20'
                    : 'border-purple-400/20 bg-[#141028]/90 hover:border-purple-400/45 hover:bg-[#1c1636]'
                }`}
              >
                <div className="flex items-start justify-between gap-1.5 min-w-0">
                  <span
                    className={`truncate text-[11px] font-semibold ${
                      plan.status === 'DISCARDED'
                        ? 'text-slate-400 line-through'
                        : 'text-purple-100'
                    }`}
                    title={plan.title}
                  >
                    {plan.title}
                  </span>
                  <span
                    className={`shrink-0 rounded border px-1.5 py-0.2 text-[9px] font-semibold whitespace-nowrap ${statusMeta.badge}`}
                  >
                    {statusMeta.label}
                  </span>
                </div>
                <div className="mt-0.5 flex items-center justify-between gap-1.5 text-[9.5px] text-slate-400">
                  <span className="truncate font-mono tabular-nums">
                    {formatDateTimeCompact(plan.updatedAt)}
                  </span>
                </div>
              </button>
            );
          })
        )}
      </div>
    </section>
  );
});
