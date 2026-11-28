import { memo, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowRight,
  CheckCircle2,
  Cpu,
  MessageSquare,
  RotateCcw,
  User,
  XCircle,
} from 'lucide-react';
import type {
  AIAgentConfig,
  AIServiceId,
  CommonAIMessage,
} from '../types/controlCenter.ts';
import {
  AGENT_ICONS,
  DEPARTMENT_DISPLAY_NAMES,
  DEPARTMENT_ICONS,
  formatRecipientLabel,
  getChatModeBadge,
  getMessageTypeLabel,
  type ControlCenterSelection,
} from './controlCenterAssets.ts';

interface MessageFlowLogPanelProps {
  agents: AIAgentConfig[];
  messages: CommonAIMessage[];
  selection: ControlCenterSelection;
  reviewPendingTaskIds?: ReadonlySet<string>;
  signedTaskIds?: ReadonlySet<string>;
  onSelect: (next: ControlCenterSelection) => void;
  onResetRecords: () => void;
  onSignTask?: (taskId: string) => void;
  onDiscardTask?: (taskId: string) => void;
}

const DEFAULT_VISIBLE_MESSAGES = 120;
const LOAD_MORE_STEP = 100;

function isAgentId(value: string): value is AIServiceId {
  return (
    value === 'gpt' ||
    value === 'gemini' ||
    value === 'codex' ||
    value === 'antigravity' ||
    value === 'gemini_work'
  );
}

function matchesSelection(
  msg: CommonAIMessage,
  selection: ControlCenterSelection,
  agentMap: Map<AIServiceId, AIAgentConfig>
): boolean {
  if (selection.scope === 'all') return true;
  if (selection.scope === 'department') {
    const targetDept = selection.department;
    if (msg.department === targetDept) return true;
    if (targetDept === 'general_chat' && msg.toId === 'GENERAL_CHAT') return true;
    if (targetDept === 'development' && msg.toId === 'DEVELOPMENT') return true;
    if (isAgentId(msg.fromId) && agentMap.get(msg.fromId)?.department === targetDept) {
      return true;
    }
    if (isAgentId(msg.toId) && agentMap.get(msg.toId)?.department === targetDept) {
      return true;
    }
    return false;
  }
  const agentId = selection.agentId;
  return msg.fromId === agentId || msg.toId === agentId;
}

interface MessageRowProps {
  msg: CommonAIMessage;
  senderAgent?: AIAgentConfig;
  canAdminReview?: boolean;
  isTaskSigned?: boolean;
  onSignTask?: (taskId: string) => void;
  onDiscardTask?: (taskId: string) => void;
}

const MessageRow = memo(function MessageRow({
  msg,
  senderAgent,
  canAdminReview,
  isTaskSigned,
  onSignTask,
  onDiscardTask,
}: MessageRowProps) {
  const isUser = msg.fromId === 'USER';
  const isEngine = msg.fromId === 'CENTRAL_ENGINE';
  const modeBadge = getChatModeBadge(msg.chatMode);
  const timeLabel = useMemo(
    () =>
      new Date(msg.timestamp).toLocaleTimeString('ko-KR', {
        hour: '2-digit',
        minute: '2-digit',
        second: '2-digit',
      }),
    [msg.timestamp]
  );

  const structuredPayloadText = useMemo(
    () =>
      msg.structuredPayload
        ? JSON.stringify(msg.structuredPayload, null, 2)
        : null,
    [msg.structuredPayload]
  );

  if (isUser) {
    return (
      <div className="flex justify-end gap-2.5">
        <div className="max-w-[82%] space-y-1">
          <div className="flex flex-wrap items-center justify-end gap-1.5 text-[10.5px] text-slate-400">
            <span className="font-mono tabular-nums">{timeLabel}</span>
            <span>·</span>
            {modeBadge && (
              <span
                className={`rounded border px-1.5 py-0.2 text-[9.5px] font-medium ${modeBadge.tone}`}
              >
                {modeBadge.label}
              </span>
            )}
            <span className="inline-flex items-center gap-1 text-purple-200">
              <ArrowRight className="h-3 w-3" />
              {formatRecipientLabel(msg.toId)}
            </span>
            <span className="font-semibold text-purple-100">관리자</span>
          </div>
          <div className="rounded-xl rounded-tr-sm border border-purple-400/45 bg-purple-600/25 px-3.5 py-2.5 text-xs leading-relaxed text-white whitespace-pre-wrap break-words">
            {msg.content}
          </div>
        </div>
        <div
          className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full border border-purple-400/40 bg-[#241b44] text-purple-200"
          aria-hidden="true"
        >
          <User className="h-4 w-4" />
        </div>
      </div>
    );
  }

  const typeMeta =
    msg.messageType === 'AI_RESPONSE' && msg.chatMode === 'chat'
      ? {
          label: '일반 응답',
          tone: 'text-slate-200 border-slate-400/35 bg-slate-500/15',
        }
      : msg.messageType === 'AI_RESPONSE' && msg.chatMode === 'meeting'
        ? {
            label: '회의 의견',
            tone: 'text-cyan-200 border-cyan-400/40 bg-cyan-500/15',
          }
        : getMessageTypeLabel(msg.messageType);

  const bubbleBorder =
    msg.messageType === 'ERROR'
      ? 'border-rose-500/45 bg-rose-950/35'
      : msg.messageType === 'BLOCKED'
        ? 'border-amber-400/45 bg-amber-950/25'
        : msg.messageType === 'INTER_AI_HANDOFF' ||
            msg.messageType === 'DELEGATION_PLAN' ||
            msg.chatMode === 'meeting'
          ? 'border-cyan-400/40 bg-cyan-950/25'
          : 'border-purple-400/25 bg-[#1b1633]/90';

  return (
    <div className="flex items-start gap-2.5">
      {senderAgent ? (
        <img
          src={AGENT_ICONS[senderAgent.id]}
          alt={`${senderAgent.name} ${senderAgent.rank} 아이콘`}
          className="h-9 w-9 shrink-0 object-contain select-none"
          draggable={false}
        />
      ) : (
        <div
          className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full border border-purple-400/30 bg-[#1a1533] text-purple-300"
          aria-hidden="true"
        >
          <Cpu className="h-4 w-4" />
        </div>
      )}

      <div className="min-w-0 max-w-[85%] flex-1 space-y-1">
        <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[10.5px]">
          <span className="font-bold text-white">
            {senderAgent
              ? senderAgent.name
              : isEngine
                ? '중앙 통제 엔진'
                : msg.fromId}
          </span>
          {(senderAgent?.rank || msg.fromRank) && (
            <span className="text-purple-300">
              {senderAgent?.rank ?? msg.fromRank}
            </span>
          )}
          <span className="inline-flex items-center gap-1 text-slate-400">
            <ArrowRight className="h-3 w-3" />
            <span>{formatRecipientLabel(msg.toId)}</span>
          </span>
          <span
            className={`rounded border px-1.5 py-0.2 text-[9.5px] font-medium ${typeMeta.tone}`}
          >
            {typeMeta.label}
          </span>
          {msg.modelUsed && (
            <span className="rounded border border-amber-400/30 bg-amber-500/10 px-1.5 py-0.2 font-mono text-[9.5px] text-amber-200">
              {msg.modelUsed}
            </span>
          )}
          {msg.hopCount > 0 && msg.chatMode === 'work_order' && (
            <span className="font-mono text-[10px] tabular-nums text-slate-400">
              hop {msg.hopCount}
            </span>
          )}
          <span className="ml-auto font-mono text-[10px] tabular-nums text-slate-400">
            {timeLabel}
          </span>
        </div>

        <div
          className={`rounded-xl rounded-tl-sm border px-3.5 py-2.5 text-xs leading-relaxed text-slate-100 whitespace-pre-wrap break-words ${bubbleBorder}`}
        >
          {msg.content}
          {structuredPayloadText && (
            <pre className="mt-2 overflow-x-auto rounded-lg border border-purple-400/20 bg-[#0f0b1e] p-2 font-mono text-[10.5px] text-purple-100">
              {structuredPayloadText}
            </pre>
          )}

          {canAdminReview && onSignTask && onDiscardTask && (
            <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2 border-t border-purple-400/20 pt-2">
              <span className="text-[10.5px] font-medium text-amber-200">
                관리자 검토 대기
              </span>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => onSignTask(msg.taskId)}
                  className="inline-flex items-center gap-1 rounded-md border border-emerald-400/60 bg-emerald-600/25 px-2.5 py-1 text-[10.5px] font-semibold text-emerald-100 hover:bg-emerald-500/35 whitespace-nowrap cursor-pointer"
                >
                  <CheckCircle2 className="h-3 w-3" />
                  <span>서명</span>
                </button>
                <button
                  type="button"
                  onClick={() => onDiscardTask(msg.taskId)}
                  className="inline-flex items-center gap-1 rounded-md border border-rose-400/55 bg-rose-500/20 px-2.5 py-1 text-[10.5px] font-semibold text-rose-100 hover:bg-rose-500/30 whitespace-nowrap cursor-pointer"
                >
                  <XCircle className="h-3 w-3" />
                  <span>폐기</span>
                </button>
              </div>
            </div>
          )}

          {!canAdminReview && isTaskSigned && (
            <div className="mt-2 flex items-center gap-1 border-t border-emerald-400/20 pt-1.5 text-[10px] font-medium text-emerald-300">
              <CheckCircle2 className="h-3 w-3 shrink-0" />
              <span>관리자 서명 완료 · 업무 저장됨</span>
            </div>
          )}
        </div>
      </div>
    </div>
  );
});

export const MessageFlowLogPanel = memo(function MessageFlowLogPanel({
  agents,
  messages,
  selection,
  reviewPendingTaskIds,
  signedTaskIds,
  onSelect,
  onResetRecords,
  onSignTask,
  onDiscardTask,
}: MessageFlowLogPanelProps) {
  const scrollContainerRef = useRef<HTMLDivElement | null>(null);
  const stickToBottomRef = useRef(true);
  const [visibleLimit, setVisibleLimit] = useState(DEFAULT_VISIBLE_MESSAGES);

  const agentMap = useMemo(
    () => new Map<AIServiceId, AIAgentConfig>(agents.map((a) => [a.id, a])),
    [agents]
  );

  const filteredMessages = useMemo(
    () => messages.filter((m) => matchesSelection(m, selection, agentMap)),
    [messages, selection, agentMap]
  );

  const selectionKey =
    selection.scope === 'all'
      ? 'all'
      : selection.scope === 'department'
        ? `dept:${selection.department}`
        : `agent:${selection.agentId}`;

  useEffect(() => {
    setVisibleLimit(DEFAULT_VISIBLE_MESSAGES);
    stickToBottomRef.current = true;
  }, [selectionKey]);

  const hiddenCount = Math.max(0, filteredMessages.length - visibleLimit);
  const visibleMessages = useMemo(
    () =>
      hiddenCount > 0
        ? filteredMessages.slice(filteredMessages.length - visibleLimit)
        : filteredMessages,
    [filteredMessages, hiddenCount, visibleLimit]
  );

  useEffect(() => {
    const container = scrollContainerRef.current;
    if (!container || !stickToBottomRef.current) return;
    container.scrollTop = container.scrollHeight;
  }, [filteredMessages.length, selectionKey]);

  const handleScroll = () => {
    const container = scrollContainerRef.current;
    if (!container) return;
    const distanceFromBottom =
      container.scrollHeight - container.scrollTop - container.clientHeight;
    stickToBottomRef.current = distanceFromBottom < 80;
  };

  const channelTitle = useMemo(() => {
    if (selection.scope === 'all') return '전체 협업 대화';
    if (selection.scope === 'department') {
      return `${DEPARTMENT_DISPLAY_NAMES[selection.department]} 협업 대화`;
    }
    const agent = agentMap.get(selection.agentId);
    return agent ? `${agent.name} ${agent.rank} 개별 대화` : '개별 직원 대화';
  }, [selection, agentMap]);

  const latestWorkReportMessageIdByTask = useMemo(() => {
    const map = new Map<string, string>();
    for (const msg of filteredMessages) {
      if (
        msg.chatMode === 'work_order' &&
        (msg.messageType === 'AI_RESPONSE' ||
          msg.messageType === 'ERROR' ||
          msg.messageType === 'BLOCKED')
      ) {
        map.set(msg.taskId, msg.id);
      }
    }
    return map;
  }, [filteredMessages]);

  return (
    <section
      className="cc-panel flex-1 min-h-0"
      aria-label="협업 및 업무 대화"
    >
      {/* Channel Header */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-purple-400/20 px-3.5 py-2 shrink-0">
        <div className="flex items-center gap-2 min-w-0">
          {selection.scope === 'department' && (
            <img
              src={DEPARTMENT_ICONS[selection.department]}
              alt={`${DEPARTMENT_DISPLAY_NAMES[selection.department]} 아이콘`}
              className="h-6 w-6 shrink-0 object-contain"
              draggable={false}
            />
          )}
          {selection.scope === 'agent' && (
            <img
              src={AGENT_ICONS[selection.agentId]}
              alt={`${selection.agentId} 아이콘`}
              className="h-6 w-6 shrink-0 object-contain"
              draggable={false}
            />
          )}
          <h2 className="truncate text-xs font-bold text-white">
            {channelTitle}
          </h2>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          {/* Quick Scope Switcher */}
          <div className="flex items-center gap-1 rounded-lg border border-purple-400/20 bg-[#120e24] p-0.5 text-[10.5px]">
            <button
              type="button"
              onClick={() => onSelect({ scope: 'all' })}
              className={`rounded-md px-2 py-0.5 font-medium whitespace-nowrap cursor-pointer ${
                selection.scope === 'all'
                  ? 'bg-purple-500/30 text-white'
                  : 'text-slate-300 hover:text-white'
              }`}
            >
              전체
            </button>
            <button
              type="button"
              onClick={() =>
                onSelect({ scope: 'department', department: 'general_chat' })
              }
              className={`rounded-md px-2 py-0.5 font-medium whitespace-nowrap cursor-pointer ${
                selection.scope === 'department' &&
                selection.department === 'general_chat'
                  ? 'bg-purple-500/30 text-white'
                  : 'text-slate-300 hover:text-white'
              }`}
            >
              일반팀
            </button>
            <button
              type="button"
              onClick={() =>
                onSelect({ scope: 'department', department: 'development' })
              }
              className={`rounded-md px-2 py-0.5 font-medium whitespace-nowrap cursor-pointer ${
                selection.scope === 'department' &&
                selection.department === 'development'
                  ? 'bg-purple-500/30 text-white'
                  : 'text-slate-300 hover:text-white'
              }`}
            >
              코딩팀
            </button>
          </div>

          <button
            type="button"
            onClick={onResetRecords}
            title="공용 저장소의 대화 및 작업 기록 초기화"
            className="inline-flex items-center gap-1 rounded-lg border border-purple-400/25 bg-[#191430] px-2 py-1 text-[10.5px] font-medium text-slate-300 hover:border-purple-400/55 hover:text-white whitespace-nowrap cursor-pointer"
          >
            <RotateCcw className="h-3 w-3 shrink-0" />
            <span>기록 초기화</span>
          </button>
        </div>
      </div>

      {/* Scrollable Message Thread */}
      <div
        ref={scrollContainerRef}
        onScroll={handleScroll}
        className="cc-scroll flex-1 min-h-0 space-y-3 p-3.5"
      >
        {filteredMessages.length === 0 ? (
          <div className="flex h-full min-h-[180px] flex-col items-center justify-center rounded-xl border border-dashed border-purple-400/20 bg-[#130f25]/60 p-6 text-center">
            <MessageSquare className="h-6 w-6 text-purple-400/60" />
            <div className="mt-2 text-xs font-medium text-slate-300">
              협업 대화 기록이 없습니다.
            </div>
          </div>
        ) : (
          <>
            {hiddenCount > 0 && (
              <div className="flex justify-center pb-1">
                <button
                  type="button"
                  onClick={() =>
                    setVisibleLimit((prev) => prev + LOAD_MORE_STEP)
                  }
                  className="rounded-lg border border-purple-400/30 bg-[#181230] px-3 py-1 text-[11px] font-medium text-purple-200 hover:border-purple-400/60 hover:bg-[#221a42] cursor-pointer"
                >
                  이전 대화 {hiddenCount}건 더 보기
                </button>
              </div>
            )}
            {visibleMessages.map((msg) => {
              const isLatestWorkReport =
                msg.chatMode === 'work_order' &&
                latestWorkReportMessageIdByTask.get(msg.taskId) === msg.id;
              const canAdminReview =
                isLatestWorkReport &&
                Boolean(reviewPendingTaskIds?.has(msg.taskId));
              const isTaskSigned =
                isLatestWorkReport && Boolean(signedTaskIds?.has(msg.taskId));

              return (
                <MessageRow
                  key={msg.id}
                  msg={msg}
                  senderAgent={
                    isAgentId(msg.fromId) ? agentMap.get(msg.fromId) : undefined
                  }
                  canAdminReview={canAdminReview}
                  isTaskSigned={isTaskSigned}
                  onSignTask={onSignTask}
                  onDiscardTask={onDiscardTask}
                />
              );
            })}
          </>
        )}
      </div>
    </section>
  );
});
