import { memo, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowRight,
  Check,
  CheckCircle2,
  Cpu,
  MessageSquare,
  RotateCcw,
  User,
  UserPlus,
  Users,
  X,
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
  getConnectionTone,
  getMessageTypeLabel,
  type ControlCenterSelection,
} from './controlCenterAssets.ts';

interface MessageFlowLogPanelProps {
  agents: AIAgentConfig[];
  messages: CommonAIMessage[];
  selection: ControlCenterSelection;
  primaryTargetAgent?: AIAgentConfig;
  chiefAgentId?: AIServiceId;
  participantAgentIds?: AIServiceId[];
  reviewPendingTaskIds?: ReadonlySet<string>;
  signedTaskIds?: ReadonlySet<string>;
  onSelect: (next: ControlCenterSelection) => void;
  onResetRecords: () => void;
  onInviteParticipant?: (agentId: AIServiceId) => void;
  onExcludeParticipant?: (agentId: AIServiceId) => void;
  onFocusParticipant?: (agentId: AIServiceId) => void;
  onSignTask?: (taskId: string) => void;
  onDiscardTask?: (taskId: string) => void;
  onToggleManualWorkStatus?: (
    agentId: AIServiceId,
    nextStatus: '근무 중' | '퇴근'
  ) => void;
  debugMode?: boolean;
}

const DEFAULT_VISIBLE_MESSAGES = 120;
const LOAD_MORE_STEP = 100;

function isAgentId(value: string): value is AIServiceId {
  return (
    value === 'gpt' ||
    value === 'gemini' ||
    value === 'codex' ||
    value === 'antigravity' ||
    value === 'aider' ||
    value === 'gemini_work'
  );
}

function matchesSelection(
  msg: CommonAIMessage,
  selection: ControlCenterSelection,
  agentMap: Map<AIServiceId, AIAgentConfig>,
  participantSet?: ReadonlySet<AIServiceId>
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
  if (participantSet && participantSet.size > 1) {
    if (
      msg.participantIds?.some((id) => participantSet.has(id)) ||
      (isAgentId(msg.fromId) && participantSet.has(msg.fromId)) ||
      (isAgentId(msg.toId) && participantSet.has(msg.toId)) ||
      (msg.conversationOwnerId && participantSet.has(msg.conversationOwnerId))
    ) {
      return true;
    }
  }
  return (
    msg.fromId === agentId ||
    msg.toId === agentId ||
    msg.conversationOwnerId === agentId
  );
}

interface MessageRowProps {
  msg: CommonAIMessage;
  senderAgent?: AIAgentConfig;
  canAdminReview?: boolean;
  isTaskSigned?: boolean;
  onSignTask?: (taskId: string) => void;
  onDiscardTask?: (taskId: string) => void;
  onToggleManualWorkStatus?: (
    agentId: AIServiceId,
    nextStatus: '근무 중' | '퇴근'
  ) => void;
  debugMode?: boolean;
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
          <div className="rounded-xl rounded-tr-sm border border-purple-400/45 bg-purple-600/25 px-3.5 py-2.5 text-xs leading-relaxed text-white whitespace-pre-wrap break-words select-text">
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
          className={`rounded-xl rounded-tl-sm border px-3.5 py-2.5 text-xs leading-relaxed text-slate-100 whitespace-pre-wrap break-words select-text ${bubbleBorder}`}
        >
          {msg.content}
          {structuredPayloadText && (
            <details className="mt-2 rounded-lg border border-purple-400/20 bg-[#0f0b1e] px-2 py-1 font-mono text-[10.5px] text-purple-100">
              <summary className="cursor-pointer truncate whitespace-nowrap">
                연결 정보{typeof msg.structuredPayload?.channelUsed === 'string'
                  ? ` · ${msg.structuredPayload.channelUsed}`
                  : ''}
              </summary>
              <pre className="mt-2 overflow-x-auto border-t border-purple-400/20 pt-2 select-text">
                {structuredPayloadText}
              </pre>
            </details>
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
  primaryTargetAgent,
  chiefAgentId,
  participantAgentIds,
  reviewPendingTaskIds,
  signedTaskIds,
  onSelect,
  onResetRecords,
  onInviteParticipant,
  onExcludeParticipant,
  onFocusParticipant,
  onSignTask,
  onDiscardTask,
  onToggleManualWorkStatus,
  debugMode = false,
}: MessageFlowLogPanelProps) {
  const scrollContainerRef = useRef<HTMLDivElement | null>(null);
  const invitePopoverRef = useRef<HTMLDivElement | null>(null);
  const stickToBottomRef = useRef(true);
  const [visibleLimit, setVisibleLimit] = useState(DEFAULT_VISIBLE_MESSAGES);
  const [inviteOpen, setInviteOpen] = useState(false);

  useEffect(() => {
    if (!inviteOpen) return;
    const handleOutsideClick = (event: MouseEvent) => {
      if (
        invitePopoverRef.current &&
        !invitePopoverRef.current.contains(event.target as Node)
      ) {
        setInviteOpen(false);
      }
    };
    window.addEventListener('mousedown', handleOutsideClick);
    return () => window.removeEventListener('mousedown', handleOutsideClick);
  }, [inviteOpen]);

  const agentMap = useMemo(
    () => new Map<AIServiceId, AIAgentConfig>(agents.map((a) => [a.id, a])),
    [agents]
  );

  const resolvedParticipantIds = useMemo(() => {
    if (participantAgentIds && participantAgentIds.length > 0) {
      return participantAgentIds;
    }
    return primaryTargetAgent ? [primaryTargetAgent.id] : [];
  }, [participantAgentIds, primaryTargetAgent]);

  const participantAgents = useMemo(
    () =>
      resolvedParticipantIds
        .map((id) => agentMap.get(id))
        .filter((a): a is AIAgentConfig => Boolean(a)),
    [agentMap, resolvedParticipantIds]
  );

  const participantSet = useMemo(
    () => new Set(resolvedParticipantIds),
    [resolvedParticipantIds]
  );

  const filteredMessages = useMemo(
    () => messages.filter((m) => matchesSelection(m, selection, agentMap, participantSet)),
    [messages, selection, agentMap, participantSet]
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
    if (participantAgents.length > 1) {
      return `${participantAgents.map((a) => a.name).join(' · ')} 단체 대화 (${participantAgents.length}명)`;
    }
    if (selection.scope === 'all') return '전체 협업 대화';
    if (selection.scope === 'department') {
      return `${DEPARTMENT_DISPLAY_NAMES[selection.department]} 협업 대화`;
    }
    const agent = agentMap.get(selection.agentId);
    return agent ? `${agent.name} ${agent.rank} 개별 대화` : '개별 직원 대화';
  }, [selection, agentMap, participantAgents]);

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
          {selection.scope === 'agent' && (() => {
            const activeAgent = agentMap.get(selection.agentId);
            if (!activeAgent) return null;
            const callCount = activeAgent.probe?.quota.sessionCallCount ?? 0;
            return (
              <div className="flex items-center gap-1.5 shrink-0 text-[10px]">
                <span className="inline-flex items-center gap-1 rounded border border-purple-400/25 bg-[#120e24] px-1.5 py-0.5 text-slate-300">
                  <span
                    className={`h-1.5 w-1.5 rounded-full ${
                      activeAgent.workStatus === '근무 중'
                        ? 'bg-emerald-400'
                        : activeAgent.workStatus === '한도 임박'
                          ? 'bg-amber-400'
                          : 'bg-slate-400'
                    }`}
                  />
                  <span>{activeAgent.workStatus}</span>
                  <span className="text-slate-500">·</span>
                  <span className="text-slate-400">{activeAgent.connectionStatus}</span>
                </span>
                {debugMode && (
                  <span className="font-mono tabular-nums text-slate-400">
                    호출 {callCount}회
                  </span>
                )}
                {activeAgent.connectionStatus === '연결됨' && onToggleManualWorkStatus && (
                  <button
                    type="button"
                    onClick={() =>
                      onToggleManualWorkStatus(
                        activeAgent.id,
                        activeAgent.workStatus === '퇴근' ? '근무 중' : '퇴근'
                      )
                    }
                    className="rounded border border-purple-400/30 bg-[#221942] px-1.5 py-0.5 text-[9.5px] font-medium text-purple-200 hover:border-purple-400 hover:bg-purple-600/30 whitespace-nowrap cursor-pointer"
                  >
                    {activeAgent.workStatus === '퇴근' ? '복귀' : '퇴근'}
                  </button>
                )}
              </div>
            );
          })()}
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

          {onInviteParticipant && (
            <div ref={invitePopoverRef} className="relative">
              <button
                type="button"
                onClick={() => setInviteOpen((prev) => !prev)}
                aria-expanded={inviteOpen}
                aria-haspopup="menu"
                title="현재 대화에 다른 직원을 추가로 초대합니다 (기존 대화 유지)"
                className={`inline-flex items-center gap-1 rounded-lg border px-2 py-1 text-[10.5px] font-medium whitespace-nowrap cursor-pointer ${
                  inviteOpen
                    ? 'border-purple-400 bg-purple-600/35 text-white'
                    : 'border-purple-400/35 bg-[#1b1536] text-purple-100 hover:border-purple-400/65 hover:text-white'
                }`}
              >
                <UserPlus className="h-3 w-3 shrink-0 text-purple-300" />
                <span>직원 초대</span>
              </button>

              {inviteOpen && (
                <div
                  role="menu"
                  aria-label="대화 참여 직원 초대 목록"
                  className="absolute right-0 top-full z-30 mt-1.5 w-60 rounded-xl border border-purple-400/40 bg-[#15102b] p-1.5 shadow-[0_12px_32px_rgba(0,0,0,0.65)]"
                >
                  <div className="border-b border-purple-400/20 px-2 py-1 text-[10px] font-semibold text-purple-200">
                    현재 대화에 직원 추가 초대
                  </div>
                  <div className="mt-1 space-y-0.5">
                    {agents.map((agent) => {
                      const alreadyIn = participantSet.has(agent.id);
                      const connTone = getConnectionTone(agent.connectionStatus);
                      return (
                        <button
                          key={agent.id}
                          type="button"
                          role="menuitem"
                          disabled={alreadyIn}
                          onClick={() => {
                            onInviteParticipant(agent.id);
                            setInviteOpen(false);
                          }}
                          className={`flex w-full items-center justify-between gap-2 rounded-lg px-2 py-1.5 text-left text-[11px] transition-colors ${
                            alreadyIn
                              ? 'cursor-default bg-purple-500/10 text-slate-400'
                              : 'cursor-pointer text-slate-100 hover:bg-purple-500/25 hover:text-white'
                          }`}
                        >
                          <span className="flex min-w-0 items-center gap-2">
                            <img
                              src={AGENT_ICONS[agent.id]}
                              alt={`${agent.name} 프로필`}
                              className="h-5 w-5 shrink-0 object-contain"
                              draggable={false}
                            />
                            <span className="truncate font-medium">
                              {agent.name}
                            </span>
                            <span className="shrink-0 text-[10px] text-purple-300">
                              {agent.rank}
                            </span>
                          </span>
                          <span className="flex shrink-0 items-center gap-1.5 text-[10px]">
                            <span
                              className={`h-1.5 w-1.5 rounded-full ${connTone.dot}`}
                              title={agent.connectionStatus}
                            />
                            {alreadyIn ? (
                              <span className="inline-flex items-center gap-0.5 text-emerald-300">
                                <Check className="h-3 w-3" />
                                참여 중
                              </span>
                            ) : (
                              <span className="text-purple-200">초대</span>
                            )}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}
            </div>
          )}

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

      {/* Active Conversation Participants Strip (preserves existing participants & history) */}
      {participantAgents.length > 0 && (
        <div
          className="flex flex-wrap items-center gap-1.5 border-b border-purple-400/15 bg-[#120e24]/85 px-3.5 py-1.5 text-[10.5px] shrink-0"
          aria-label="현재 참여 중인 직원 목록"
        >
          <span className="inline-flex items-center gap-1 text-[10px] font-semibold text-slate-400 whitespace-nowrap">
            <Users className="h-3 w-3 text-purple-300" />
            <span>참여 직원 ({participantAgents.length})</span>
          </span>

          {participantAgents.map((agent) => {
            const isPrimary = primaryTargetAgent?.id === agent.id;
            const connTone = getConnectionTone(agent.connectionStatus);
            const canExclude =
              Boolean(onExcludeParticipant) &&
              (participantAgents.length > 1 ||
                (chiefAgentId !== undefined && agent.id !== chiefAgentId));

            return (
              <div
                key={agent.id}
                className={`inline-flex items-center gap-1 rounded-md border px-1.5 py-0.5 transition-colors ${
                  isPrimary
                    ? 'border-purple-400/70 bg-purple-600/25 text-white'
                    : 'border-purple-400/25 bg-[#1a1533] text-slate-200'
                }`}
              >
                <button
                  type="button"
                  onClick={() => onFocusParticipant?.(agent.id)}
                  title={
                    isPrimary
                      ? `현재 기본 대화 대상: ${agent.name} ${agent.rank}`
                      : `${agent.name} ${agent.rank}을(를) 기본 대화 대상으로 전환`
                  }
                  className="inline-flex items-center gap-1 cursor-pointer"
                >
                  <img
                    src={AGENT_ICONS[agent.id]}
                    alt={`${agent.name} 프로필`}
                    className="h-4 w-4 shrink-0 object-contain"
                    draggable={false}
                  />
                  <span
                    className={`h-1.5 w-1.5 rounded-full ${connTone.dot}`}
                    aria-hidden="true"
                  />
                  <span className="font-medium whitespace-nowrap">
                    {agent.name}
                  </span>
                  <span className="text-[9.5px] text-purple-300 whitespace-nowrap">
                    {agent.rank}
                  </span>
                  {isPrimary && (
                    <span className="rounded bg-purple-500/35 px-1 text-[9px] font-semibold text-purple-100 whitespace-nowrap">
                      응답 대상
                    </span>
                  )}
                </button>

                {canExclude && onExcludeParticipant && (
                  <button
                    type="button"
                    onClick={() => onExcludeParticipant(agent.id)}
                    aria-label={`${agent.name} 대화에서 제외`}
                    title={`${agent.name}을(를) 현재 대화 참여에서 제외 (대화 기록 유지)`}
                    className="ml-0.5 rounded p-0.5 text-slate-400 hover:bg-rose-500/25 hover:text-rose-200 cursor-pointer"
                  >
                    <X className="h-2.5 w-2.5" />
                  </button>
                )}
              </div>
            );
          })}
        </div>
      )}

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
