import { useCallback, useEffect, useState, type ReactNode } from 'react';
import { ArrowLeft, X } from 'lucide-react';
import { boardItems, type BoardCategory, type BoardOrder } from '../engine/boardItems.ts';
import type { AIAgentConfig, TaskRecord } from '../types/controlCenter.ts';
import { getTaskStatusMeta } from './controlCenterAssets.ts';
import type { MailReportActionHandlers } from './MailReportActions.tsx';
import { OrderChat, TaskChat } from './WorkChat.tsx';

const ORDER_STATUS_LABEL: Record<string, string> = {
  queued: '예약 대기',
  pending_delivery: '배달 대기',
  in_progress: '작업 중',
  interrupted: '작업 중단',
  failed: '작업 실패',
  restarting: '재시작 중',
  pending_permission: '답·권한 대기',
  pending_approval: '승인 대기',
  revising: '수정 중',
  cross_reviewing: '교차 검증 중',
};

/** 벽 보드: 목록만 보여주고, 하나를 누르면 대화창이 열립니다. 나머지 관리 기능은 '더보기'에 있습니다. */
export function BoardModal({
  tasks,
  archivedTaskIds,
  agents,
  handlers,
  collaboration,
  management,
  onClose,
}: {
  tasks: TaskRecord[];
  archivedTaskIds: ReadonlySet<string>;
  agents: AIAgentConfig[];
  handlers: MailReportActionHandlers;
  collaboration: ReactNode;
  management: ReactNode;
  onClose: () => void;
}) {
  const [orders, setOrders] = useState<BoardOrder[]>([]);
  const [openId, setOpenId] = useState<string | null>(null);
  const [more, setMore] = useState(false);

  const load = useCallback(async () => {
    try {
      const res = await fetch('/api/control-center/work-orders', { credentials: 'same-origin' });
      const data = await res.json();
      if (Array.isArray(data?.orders)) setOrders(data.orders);
    } catch {
      // 서버가 없으면 화면 업무만 보여줍니다.
    }
  }, []);
  useEffect(() => {
    void load();
    const timer = window.setInterval(() => void load(), 3000);
    return () => window.clearInterval(timer);
  }, [load]);

  const items = boardItems(tasks, orders, archivedTaskIds);
  const open = items.find((i) => i.id === openId) ?? null;
  const agentNames = (ids: string[]) => ids.map((id) => agents.find((a) => a.id === id)?.name ?? id).join(', ') || '담당 미정';

  return (
    <div className="fixed inset-0 z-40 flex items-center justify-center bg-black/70 p-4" role="dialog" aria-modal="true" aria-label="업무 보드">
      <div className={`flex h-[85vh] w-full flex-col overflow-hidden rounded-xl border border-cyan-400/45 bg-slate-900 shadow-2xl ${more ? 'max-w-xl' : 'max-w-3xl'}`}>
        <div className="flex items-center gap-2 border-b border-slate-800 px-4 py-3">
          {(open || more) && (
            <button type="button" onClick={() => { setOpenId(null); setMore(false); }} aria-label="목록으로" className="cursor-pointer text-slate-400 hover:text-white">
              <ArrowLeft className="h-4 w-4" />
            </button>
          )}
          <h2 className="min-w-0 flex-1 truncate text-sm font-bold text-cyan-100">{open ? open.title : more ? '전체 관리' : '업무 보드'}</h2>
          {!open && !more && (
            <button type="button" onClick={() => setMore(true)} className="cursor-pointer rounded-md px-2 py-1 text-xs text-slate-300 ring-1 ring-slate-600 hover:text-white">
              더보기
            </button>
          )}
          <button type="button" onClick={onClose} aria-label="닫기" className="cursor-pointer text-slate-400 hover:text-white">
            <X className="h-5 w-5" />
          </button>
        </div>

        {more ? (
          <div className="flex min-h-0 flex-1 flex-col">
            {collaboration}
            <div className="flex min-h-0 flex-1 flex-col p-2 [&>aside]:min-h-0 [&>aside]:flex-1">{management}</div>
          </div>
        ) : open ? (
          open.source === 'task' ? (
            <TaskChat task={tasks.find((t) => t.id === open.id)!} agents={agents} handlers={handlers} />
          ) : (
            <OrderChat order={orders.find((o) => o.id === open.id)!} agents={agents} onChanged={load} />
          )
        ) : (
          <div className="min-h-0 flex-1 space-y-4 overflow-y-auto p-4">
            {(['dev', 'general'] as BoardCategory[]).map((category) => {
              const list = items.filter((i) => i.category === category);
              return (
                <section key={category} className="space-y-1.5">
                  <h3 className="text-xs font-bold text-slate-400">{category === 'dev' ? '개발' : '일상'} ({list.length})</h3>
                  {list.length === 0 && <p className="text-xs text-slate-500">올라온 업무가 없습니다.</p>}
                  {list.map((item) => (
                    <button key={item.id} type="button" onClick={() => setOpenId(item.id)} className="flex w-full cursor-pointer items-center gap-3 rounded-lg border border-slate-800 bg-slate-950/70 px-3 py-2 text-left hover:border-cyan-400/60">
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-sm font-medium text-slate-100">{item.title}</span>
                        <span className="block truncate text-[11px] text-slate-400">{agentNames(item.assignees)}</span>
                      </span>
                      {item.needsAnswer && <span className="rounded-full bg-amber-400 px-2 py-0.5 text-[10px] font-bold text-slate-950">답 필요</span>}
                      <span className="shrink-0 text-[11px] text-cyan-300">
                        {item.source === 'order'
                          ? ORDER_STATUS_LABEL[item.status] ?? item.status
                          : getTaskStatusMeta(item.status as TaskRecord['status']).label}
                      </span>
                    </button>
                  ))}
                </section>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
