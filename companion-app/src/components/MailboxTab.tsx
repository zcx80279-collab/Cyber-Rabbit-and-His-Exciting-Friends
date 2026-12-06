import { useState } from 'react';
import { Check, CheckCheck, CheckCircle2, Mail, PenSquare, RotateCcw, Trash2, XCircle } from 'lucide-react';
import type { MailboxMessage, WorkOrder } from '../types/companion';
import { WORK_STATUS_LABELS } from '../types/companion';

interface MailboxTabProps {
  messages: MailboxMessage[];
  workOrders: WorkOrder[];
  isConnected: boolean;
  busy: boolean;
  autoApprove: boolean | null;
  onToggleAutoApprove: (next: boolean) => Promise<void>;
  onCompose: () => void;
  onOpenOrder: (order: WorkOrder) => void;
  onAck: (id: string) => Promise<void>;
  onApprove: (id: string) => Promise<void>;
  onReject: (id: string) => Promise<void>;
  onDelete: (id: string) => Promise<void>;
  onRestart: (orderId: string) => Promise<void>;
  onComplete: (msg: MailboxMessage) => Promise<void>;
}

const STATUS_LABEL: Record<MailboxMessage['status'], string> = {
  delivered: '수신됨',
  pending_approval: '승인 대기',
  approved: '승인됨',
  rejected: '반려됨',
  acked: '확인·저장됨',
};

const KIND_LABEL: Record<MailboxMessage['kind'], string> = {
  qa: '질문',
  share: '공유',
  result: '보고',
  task_assign: '업무 지시',
  file_op: '권한·파일',
};

type Filter = 'all' | 'pending' | 'task' | 'report';
const FILTERS: Array<{ id: Filter; label: string }> = [
  { id: 'all', label: '전체' },
  { id: 'pending', label: '승인 대기' },
  { id: 'task', label: '업무 지시' },
  { id: 'report', label: '보고' },
];

function matches(msg: MailboxMessage, filter: Filter): boolean {
  if (filter === 'pending') return msg.status === 'pending_approval';
  if (filter === 'task') return msg.kind === 'task_assign';
  if (filter === 'report') return msg.kind === 'result';
  return true;
}

export function MailboxTab(props: MailboxTabProps) {
  const {
    messages,
    workOrders,
    isConnected,
    busy,
    autoApprove,
    onToggleAutoApprove,
    onCompose,
    onOpenOrder,
    onAck,
    onApprove,
    onReject,
    onDelete,
    onRestart,
    onComplete,
  } = props;
  const [filter, setFilter] = useState<Filter>('all');
  const disabled = !isConnected || busy;
  const pendingCount = messages.filter((m) => m.status === 'pending_approval').length;
  const shown = messages.filter((m) => matches(m, filter));

  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between gap-2">
        <div className="flex gap-1.5 overflow-x-auto">
          {FILTERS.map((f) => (
            <button
              key={f.id}
              type="button"
              onClick={() => setFilter(f.id)}
              className={`shrink-0 rounded-full border px-3 py-1 text-[11px] font-medium ${
                filter === f.id
                  ? 'border-fuchsia-400 bg-fuchsia-500/25 text-white'
                  : 'border-white/10 bg-white/5 text-slate-300'
              }`}
            >
              {f.label}
              {f.id === 'pending' && pendingCount > 0 ? ` ${pendingCount}` : ''}
            </button>
          ))}
        </div>
        <button
          type="button"
          disabled={!isConnected}
          onClick={onCompose}
          className="inline-flex shrink-0 items-center gap-1 rounded-xl bg-fuchsia-600 px-3 py-1.5 text-[11px] font-semibold text-white disabled:opacity-40"
        >
          <PenSquare className="h-3.5 w-3.5" /> 편지 쓰기
        </button>
      </div>

      <label className="flex items-center justify-between gap-3 rounded-xl border border-white/10 bg-white/[0.04] px-3 py-2 text-[11px] text-slate-300">
        <span>
          <span className="font-semibold text-slate-100">우체통 AI 자동 승인</span>
          <span className="block text-slate-500">켜면 AI의 요청을 우체통 AI가 검토해 자동으로 처리합니다.</span>
        </span>
        <input
          type="checkbox"
          disabled={disabled || autoApprove === null}
          checked={autoApprove === true}
          onChange={(e) => void onToggleAutoApprove(e.target.checked)}
          className="h-5 w-5 shrink-0 accent-fuchsia-500"
        />
      </label>

      {shown.length === 0 && (
        <div className="space-y-2 rounded-2xl border border-white/10 bg-white/[0.03] p-6 text-center text-xs text-slate-400">
          <Mail className="mx-auto h-5 w-5 text-slate-500" />
          <div>{messages.length === 0 ? '우체통이 비어 있습니다.' : '조건에 맞는 편지가 없습니다.'}</div>
        </div>
      )}

      {shown.map((msg) => {
        const order = msg.workOrderId ? workOrders.find((o) => o.id === msg.workOrderId) : undefined;
        const failed = msg.subject.startsWith('[작업 실패]') || msg.subject.startsWith('[작업 중단]');
        const canComplete = msg.kind === 'result' && order?.status === 'pending_approval';
        return (
          <div
            key={msg.id}
            className={`space-y-2.5 rounded-2xl border p-3.5 ${
              msg.status === 'pending_approval'
                ? 'border-amber-500/35 bg-amber-950/20'
                : 'border-white/10 bg-white/[0.04]'
            }`}
          >
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0">
                <div className="text-[11px] text-fuchsia-300">
                  {msg.from} → {msg.to} · {KIND_LABEL[msg.kind]}
                </div>
                <div className="break-words text-sm font-semibold text-white">{msg.subject}</div>
              </div>
              <span className="shrink-0 rounded-full bg-white/10 px-2 py-0.5 text-[10px] text-slate-200">
                {STATUS_LABEL[msg.status]}
              </span>
            </div>

            {msg.workOrderId &&
              (order ? (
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
              ))}

            <pre className="max-h-60 overflow-y-auto whitespace-pre-wrap break-words rounded-xl bg-black/35 p-2.5 font-sans text-xs leading-relaxed text-slate-200">
              {msg.body}
            </pre>

            <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
              <span className="text-[10px] text-slate-500">{new Date(msg.createdAt).toLocaleString('ko-KR')}</span>

              <div className="flex flex-wrap justify-end gap-1.5">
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

                {msg.workOrderId && failed && order && (
                  <button
                    type="button"
                    disabled={disabled}
                    onClick={() => onRestart(order.id)}
                    className="inline-flex items-center gap-1 rounded-lg bg-amber-600 px-2.5 py-1.5 text-[11px] font-semibold text-white disabled:opacity-40"
                  >
                    <RotateCcw className="h-3 w-3" /> 재시작
                  </button>
                )}

                {canComplete && (
                  <button
                    type="button"
                    disabled={disabled}
                    onClick={() => onComplete(msg)}
                    className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 px-2.5 py-1.5 text-[11px] font-semibold text-white disabled:opacity-40"
                  >
                    <CheckCircle2 className="h-3 w-3" /> 완료 처리
                  </button>
                )}

                {msg.status !== 'acked' && msg.status !== 'pending_approval' && !canComplete && (
                  <button
                    type="button"
                    disabled={disabled}
                    onClick={() => onAck(msg.id)}
                    className="inline-flex items-center gap-1 rounded-lg border border-white/15 bg-white/5 px-2.5 py-1.5 text-[11px] font-medium text-slate-200 disabled:opacity-40"
                  >
                    <CheckCheck className="h-3 w-3" /> 확인
                  </button>
                )}

                <button
                  type="button"
                  disabled={disabled}
                  aria-label="편지 삭제"
                  onClick={() => {
                    if (window.confirm('이 편지를 삭제할까요?')) void onDelete(msg.id);
                  }}
                  className="inline-flex items-center rounded-lg border border-white/15 bg-white/5 p-1.5 text-slate-300 disabled:opacity-40"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>
          </div>
        );
      })}
    </div>
  );
}
