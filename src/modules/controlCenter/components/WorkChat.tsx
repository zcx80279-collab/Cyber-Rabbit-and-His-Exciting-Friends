import { useEffect, useRef, useState } from 'react';
import { Send } from 'lucide-react';
import type { BoardOrder } from '../engine/boardItems.ts';
import type { AIAgentConfig, TaskRecord } from '../types/controlCenter.ts';
import { MailReportActions, type MailReportActionHandlers } from './MailReportActions.tsx';
import { ReportGeneratedImages } from './ReportGeneratedImages.tsx';

interface Bubble {
  who: string;
  text: string;
  mine?: boolean;
  taskId?: string;
}

const agentName = (agents: AIAgentConfig[], id: string | null | undefined) =>
  agents.find((a) => a.id === id)?.name ?? id ?? '담당 AI';

function taskBubbles(task: TaskRecord, agents: AIAgentConfig[]): Bubble[] {
  const bubbles: Bubble[] = [{ who: '나', text: task.commandText, mine: true }];
  for (const item of task.workerItems ?? []) {
    if (item.output?.trim()) bubbles.push({ who: agentName(agents, item.agentId), text: item.output, taskId: task.id });
  }
  for (const note of task.followUpNotes ?? []) bubbles.push({ who: '나', text: note.content, mine: true });
  const asked = task.confirmationRequest;
  if (asked?.userResponse) bubbles.push({ who: '나', text: asked.userResponse, mine: true });
  const report = task.finalReport || task.latestOutput;
  if (report && !bubbles.some((b) => b.text === report)) {
    bubbles.push({ who: agentName(agents, task.assignedAgentIds?.[0]), text: report, taskId: task.id });
  }
  if (asked && !asked.resolvedAt) bubbles.push({ who: '확인 요청', text: asked.reason });
  if (task.status === 'ERROR' && task.lastErrorMessage) bubbles.push({ who: '오류', text: task.lastErrorMessage });
  if (task.status === 'IN_PROGRESS' || task.status === 'QUEUED') {
    bubbles.push({ who: '진행', text: task.finalSummary || '작업 중입니다.' });
  }
  return bubbles;
}

function orderBubbles(order: BoardOrder, agents: AIAgentConfig[]): Bubble[] {
  const who = agentName(agents, order.currentAssignee);
  const bubbles: Bubble[] = [{ who: '나', text: order.instruction, mine: true }];
  if (order.initialReport) bubbles.push({ who, text: order.initialReport, taskId: order.id });
  for (const request of order.revisionRequests ?? []) bubbles.push({ who: '나', text: request, mine: true });
  if (order.latestOutput && order.latestOutput !== order.initialReport) {
    bubbles.push({ who, text: order.latestOutput, taskId: order.id });
  }
  if (order.pendingPermission) {
    bubbles.push({ who: order.pendingPermission.kind === 'question' ? `${who}의 질문` : '권한 요청', text: order.pendingPermission.reason });
  }
  if (order.failureReason) bubbles.push({ who: '오류', text: order.failureReason });
  return bubbles;
}

function Bubbles({ bubbles }: { bubbles: Bubble[] }) {
  const endRef = useRef<HTMLDivElement>(null);
  const last = bubbles[bubbles.length - 1]?.text;
  useEffect(() => {
    endRef.current?.scrollIntoView({ block: 'end' });
  }, [bubbles.length, last]);
  return (
    <div className="min-h-0 flex-1 space-y-2 overflow-y-auto px-4 py-3">
      {bubbles.map((b, i) => (
        <div key={i} className={`flex ${b.mine ? 'justify-end' : 'justify-start'}`}>
          <div className={`max-w-[85%] select-text rounded-xl px-3 py-2 text-sm leading-relaxed ${b.mine ? 'bg-cyan-600/30 text-cyan-50' : 'bg-slate-800 text-slate-100'}`}>
            <div className="mb-0.5 text-[10px] font-semibold text-slate-400">{b.who}</div>
            <div className="whitespace-pre-wrap break-words">{b.text}</div>
            {b.taskId && <ReportGeneratedImages reportText={b.text} taskId={b.taskId} />}
          </div>
        </div>
      ))}
      <div ref={endRef} />
    </div>
  );
}

const buttonClass =
  'cursor-pointer rounded-lg px-3 py-1.5 text-xs font-semibold ring-1 disabled:cursor-not-allowed disabled:opacity-40';

export function TaskChat({ task, agents, handlers }: { task: TaskRecord; agents: AIAgentConfig[]; handlers: MailReportActionHandlers }) {
  return (
    <>
      <Bubbles bubbles={taskBubbles(task, agents)} />
      <MailReportActions key={task.id} task={task} agents={agents} {...handlers} />
    </>
  );
}

/** 서버 작업 지시: 답변·수정 요청은 입력창, 권한은 허용/거절 단추. */
export function OrderChat({ order, agents, onChanged }: { order: BoardOrder; agents: AIAgentConfig[]; onChanged: () => unknown }) {
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const asking = order.status === 'pending_permission' && order.pendingPermission?.kind === 'question';
  const permission = order.status === 'pending_permission' && !asking;
  const canType = asking || order.status === 'pending_approval';

  const act = async (action: string, body: unknown = {}) => {
    setBusy(true);
    setError(null);
    try {
      const res = await fetch(`/api/control-center/work-orders/${order.id}/${action}`, {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok || !data?.ok) throw new Error(data?.error || data?.reason || '요청을 처리하지 못했습니다.');
      setText('');
      await onChanged();
    } catch (e) {
      setError(e instanceof Error ? e.message : '요청을 처리하지 못했습니다.');
    } finally {
      setBusy(false);
    }
  };

  const send = () => {
    const value = text.trim();
    if (!value || busy) return;
    void act(asking ? 'answer' : 'revise', asking ? { answer: value } : { revisionRequest: value, reviewers: [] });
  };

  return (
    <>
      <Bubbles bubbles={orderBubbles(order, agents)} />
      <div className="space-y-2 border-t border-slate-800 px-4 py-2.5">
        {error && <div className="text-xs text-rose-300">{error}</div>}
        <div className="flex flex-wrap justify-end gap-2">
          {permission && (
            <>
              <button type="button" disabled={busy} onClick={() => void act('permission/grant')} className={`${buttonClass} bg-emerald-500/25 text-emerald-100 ring-emerald-400/50`}>허용</button>
              <button type="button" disabled={busy} onClick={() => void act('permission/deny')} className={`${buttonClass} bg-rose-500/20 text-rose-100 ring-rose-400/50`}>거절</button>
            </>
          )}
          {order.status === 'pending_approval' && (
            <button type="button" disabled={busy} onClick={() => void act('approve')} className={`${buttonClass} bg-emerald-500/25 text-emerald-100 ring-emerald-400/50`}>완료 승인</button>
          )}
          {(order.status === 'failed' || order.status === 'interrupted') && (
            <button type="button" disabled={busy} onClick={() => void act('restart')} className={`${buttonClass} bg-amber-500/20 text-amber-100 ring-amber-400/50`}>다시 시작</button>
          )}
          {(order.status === 'queued' || order.status === 'pending_delivery') && (
            <button type="button" disabled={busy} onClick={() => void act('cancel')} className={`${buttonClass} text-slate-200 ring-slate-600`}>취소</button>
          )}
        </div>
        <div className="flex gap-2">
          <input
            value={text}
            onChange={(e) => setText(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.nativeEvent.isComposing) send();
            }}
            disabled={!canType}
            aria-label="답변 또는 수정 요청"
            placeholder={asking ? '질문에 답해 주세요' : canType ? '수정할 점을 말씀해 주세요' : '지금은 담당이 작업 중이거나 답이 필요 없습니다'}
            className="flex-1 rounded-lg border border-slate-700 bg-slate-950 px-3 py-1.5 text-sm text-slate-100 focus:border-cyan-400 focus:outline-none disabled:opacity-50"
          />
          <button type="button" disabled={busy || !canType || !text.trim()} onClick={send} aria-label="보내기" className={`${buttonClass} bg-cyan-500 text-slate-950 ring-cyan-300`}>
            <Send className="h-4 w-4" />
          </button>
        </div>
      </div>
    </>
  );
}
