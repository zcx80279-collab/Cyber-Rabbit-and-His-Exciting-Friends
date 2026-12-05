import { useState } from 'react';
import { FileText, Plus } from 'lucide-react';
import { WORK_STATUS_LABELS, type WorkOrder } from '../types/companion';

type FilterKey = 'all' | 'attention' | 'active' | 'error' | 'completed';

interface WorkOrdersTabProps {
  workOrders: WorkOrder[];
  isConnected: boolean;
  onSelectWorkOrder: (order: WorkOrder) => void;
  onOpenNewModal: () => void;
}

const FILTERS: Array<{ key: FilterKey; label: string }> = [
  { key: 'all', label: '전체' },
  { key: 'attention', label: '확인 필요' },
  { key: 'active', label: '진행 중' },
  { key: 'error', label: '오류·중단' },
  { key: 'completed', label: '완료' },
];

export function WorkOrdersTab({
  workOrders,
  isConnected,
  onSelectWorkOrder,
  onOpenNewModal,
}: WorkOrdersTabProps) {
  const [filter, setFilter] = useState<FilterKey>('all');

  const filtered = workOrders.filter((order) => {
    if (filter === 'attention') {
      return order.status === 'pending_approval' || order.status === 'pending_permission';
    }
    if (filter === 'active') {
      return (
        order.status === 'in_progress' ||
        order.status === 'restarting' ||
        order.status === 'revising' ||
        order.status === 'cross_reviewing' ||
        order.status === 'pending_delivery'
      );
    }
    if (filter === 'error') {
      return order.status === 'failed' || order.status === 'interrupted';
    }
    if (filter === 'completed') {
      return order.status === 'approved';
    }
    return true;
  });

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between gap-2">
        <div className="flex gap-1.5 overflow-x-auto pb-1">
          {FILTERS.map((f) => (
            <button
              key={f.key}
              type="button"
              onClick={() => setFilter(f.key)}
              className={`shrink-0 rounded-full px-3 py-1 text-xs font-medium transition ${
                filter === f.key
                  ? 'bg-fuchsia-500 text-white'
                  : 'bg-white/5 text-slate-300 border border-white/10'
              }`}
            >
              {f.label}
            </button>
          ))}
        </div>
        <button
          type="button"
          disabled={!isConnected}
          onClick={onOpenNewModal}
          className="shrink-0 inline-flex items-center gap-1 rounded-xl bg-fuchsia-600 px-3 py-1.5 text-xs font-semibold text-white active:scale-95 disabled:opacity-40"
        >
          <Plus className="h-3.5 w-3.5" />
          신규
        </button>
      </div>

      {filtered.length === 0 ? (
        <div className="rounded-2xl border border-white/10 bg-white/[0.03] p-6 text-center text-xs text-slate-400">
          해당 조건의 업무가 없습니다.
        </div>
      ) : (
        <div className="space-y-2.5">
          {filtered.map((order) => {
            const isAttention =
              order.status === 'pending_approval' || order.status === 'pending_permission';
            const isError = order.status === 'failed' || order.status === 'interrupted';
            return (
              <button
                key={order.id}
                type="button"
                onClick={() => onSelectWorkOrder(order)}
                className={`w-full text-left rounded-2xl border p-3.5 transition active:scale-[0.99] ${
                  isAttention
                    ? 'border-amber-500/35 bg-amber-950/20'
                    : isError
                      ? 'border-rose-500/35 bg-rose-950/20'
                      : 'border-white/10 bg-white/[0.04]'
                }`}
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="font-semibold text-white text-sm line-clamp-1">
                    {order.title}
                  </div>
                  <span className="shrink-0 rounded-full bg-white/10 px-2 py-0.5 text-[10px] font-medium text-slate-200">
                    {WORK_STATUS_LABELS[order.status]}
                  </span>
                </div>
                <p className="mt-1 text-xs text-slate-400 line-clamp-2">{order.instruction}</p>
                <div className="mt-2.5 flex items-center justify-between text-[11px] text-slate-400">
                  <span>담당: {order.currentAssignee || '미배정'}</span>
                  <span className="inline-flex items-center gap-1 text-fuchsia-300">
                    <FileText className="h-3 w-3" /> 보고서/제어 열기
                  </span>
                </div>
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}
