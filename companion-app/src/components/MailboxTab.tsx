import { Check, CheckCheck, Mail, XCircle } from 'lucide-react';
import type { MailboxMessage, WorkOrder } from '../types/companion';
import { WORK_STATUS_LABELS } from '../types/companion';

interface MailboxTabProps {
  messages: MailboxMessage[];
  workOrders: WorkOrder[];
  onOpenOrder: (order: WorkOrder) => void;
  isConnected: boolean;
  busy: boolean;
  onAck: (id: string) => Promise<void>;
  onApprove: (id: string) => Promise<void>;
  onReject: (id: string) => Promise<void>;
}

const STATUS_LABEL: Record<MailboxMessage['status'], string> = {
  delivered: '수신됨',
  pending_approval: '승인 대기',
  approved: '승인됨',
  rejected: '반려됨',
  acked: '확인됨',
};

export function MailboxTab({
  messages,
  workOrders,
  onOpenOrder,
  isConnected,
  busy,
  onAck,
  onApprove,
  onReject,
}: MailboxTabProps) {
  const disabled = !isConnected || busy;

  if (messages.length === 0) {
    return (
      <div className="rounded-2xl border border-white/10 bg-white/[0.03] p-6 text-center text-xs text-slate-400 space-y-2">
        <Mail className="mx-auto h-5 w-5 text-slate-500" />
        <div>수신된 우체통 메시지가 없습니다.</div>
      </div>
    );
  }

  return (
    <div className="space-y-3">
      {messages.map((msg) => (
        <div
          key={msg.id}
          className={`rounded-2xl border p-3.5 space-y-2.5 ${
            msg.status === 'pending_approval'
              ? 'border-amber-500/35 bg-amber-950/20'
              : 'border-white/10 bg-white/[0.04]'
          }`}
        >
          <div className="flex items-start justify-between gap-2">
            <div className="min-w-0">
              <div className="text-[11px] text-fuchsia-300">
                {msg.from} → {msg.to} · {msg.kind}
              </div>
              <div className="font-semibold text-sm text-white break-words">{msg.subject}</div>
            </div>
            <span className="shrink-0 rounded-full bg-white/10 px-2 py-0.5 text-[10px] text-slate-200">
              {STATUS_LABEL[msg.status]}
            </span>
          </div>

          {msg.workOrderId && (() => {
            const order = workOrders.find((o) => o.id === msg.workOrderId);
            return order ? (
              <button
                type="button"
                onClick={() => onOpenOrder(order)}
                className="flex w-full items-center justify-between gap-2 rounded-xl border border-fuchsia-400/30 bg-fuchsia-500/10 px-3 py-2 text-left text-[11px] text-fuchsia-100"
              >
                <span className="min-w-0 break-words">연결된 업무: {order.title}</span>
                <span className="shrink-0 rounded-full bg-white/10 px-2 py-0.5">
                  {WORK_STATUS_LABELS[order.status] ?? order.status} ›
                </span>
              </button>
            ) : (
              <div className="rounded-xl border border-white/10 bg-black/30 px-3 py-2 text-[11px] text-slate-400">
                연결된 업무가 PC에 남아 있지 않습니다. (편지 상태만 바뀝니다)
              </div>
            );
          })()}

          <pre className="whitespace-pre-wrap break-words rounded-xl bg-black/35 p-2.5 font-sans text-xs leading-relaxed text-slate-200 max-h-60 overflow-y-auto">
            {msg.body}
          </pre>

          <div className="flex items-center justify-between gap-2 pt-1">
            <span className="text-[10px] text-slate-500">
              {new Date(msg.createdAt).toLocaleString('ko-KR')}
            </span>

            <div className="flex gap-1.5">
              {msg.status === 'pending_approval' && (
                <>
                  <button
                    type="button"
                    disabled={disabled}
                    onClick={() => onApprove(msg.id)}
                    className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 px-2.5 py-1.5 text-[11px] font-semibold text-white disabled:opacity-40"
                  >
                    <Check className="h-3 w-3" /> 승인
                  </button>
                  <button
                    type="button"
                    disabled={disabled}
                    onClick={() => onReject(msg.id)}
                    className="inline-flex items-center gap-1 rounded-lg bg-rose-600 px-2.5 py-1.5 text-[11px] font-semibold text-white disabled:opacity-40"
                  >
                    <XCircle className="h-3 w-3" /> 반려
                  </button>
                </>
              )}

              {msg.status === 'delivered' && !msg.ackedAt && (
                <button
                  type="button"
                  disabled={disabled}
                  onClick={() => onAck(msg.id)}
                  className="inline-flex items-center gap-1 rounded-lg border border-white/15 bg-white/5 px-2.5 py-1.5 text-[11px] font-medium text-slate-200 disabled:opacity-40"
                >
                  <CheckCheck className="h-3 w-3" /> 확인
                </button>
              )}
            </div>
          </div>
        </div>
      ))}
    </div>
  );
}
