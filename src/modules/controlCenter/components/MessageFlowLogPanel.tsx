import { useEffect, useRef } from 'react';
import { ArrowRight, Cpu, MessageSquare, RotateCcw, User } from 'lucide-react';
import type {
  AIAgentConfig,
  AIServiceId,
  CommonAIMessage,
  SharedControlStore,
} from '../types/controlCenter.ts';
import {
  AGENT_ICONS,
  DEPARTMENT_DISPLAY_NAMES,
  DEPARTMENT_ICONS,
  formatRecipientLabel,
  getMessageTypeLabel,
  type ControlCenterSelection,
} from './controlCenterAssets.ts';

interface MessageFlowLogPanelProps {
  store: SharedControlStore;
  selection: ControlCenterSelection;
  onSelect: (next: ControlCenterSelection) => void;
  onResetRecords: () => void;
}

function isAgentId(value: string): value is AIServiceId {
  return (
    value === 'gpt' ||
    value === 'gemini' ||
    value === 'codex' ||
    value === 'antigravity'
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

export function MessageFlowLogPanel({
  store,
  selection,
  onSelect,
  onResetRecords,
}: MessageFlowLogPanelProps) {
  const scrollEndRef = useRef<HTMLDivElement | null>(null);
  const agentMap = new Map<AIServiceId, AIAgentConfig>(
    store.agents.map((a) => [a.id, a])
  );

  const filteredMessages = store.messages.filter((m) =>
    matchesSelection(m, selection, agentMap)
  );

  useEffect(() => {
    scrollEndRef.current?.scrollIntoView({ behavior: 'auto', block: 'end' });
  }, [filteredMessages.length, selection.scope]);

  const channelTitle = (() => {
    if (selection.scope === 'all') return '전체 협업 대화';
    if (selection.scope === 'department') {
      return `${DEPARTMENT_DISPLAY_NAMES[selection.department]} 협업 대화`;
    }
    const agent = agentMap.get(selection.agentId);
    return agent ? `${agent.name} ${agent.rank} 개별 대화` : '개별 직원 대화';
  })();

  const channelSubtitle = (() => {
    if (selection.scope === 'all') {
      return '관리자 업무 지시 · AI 직원 보고 · 부서 간 전달 기록';
    }
    if (selection.scope === 'department') {
      return `${DEPARTMENT_DISPLAY_NAMES[selection.department]} 소속 AI 직원의 지시 및 보고 흐름`;
    }
    return '선택한 AI 직원과의 직접 명령 및 업무 보고 내역';
  })();

  return (
    <section
      className="cc-panel flex-1 min-h-0"
      aria-label="협업 및 업무 대화"
    >
      {/* Channel Header */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-purple-400/20 px-3.5 py-2.5 shrink-0">
        <div className="flex items-center gap-2.5 min-w-0">
          {selection.scope === 'department' && (
            <img
              src={DEPARTMENT_ICONS[selection.department]}
              alt={`${DEPARTMENT_DISPLAY_NAMES[selection.department]} 아이콘`}
              className="h-7 w-7 shrink-0 object-contain"
              draggable={false}
            />
          )}
          {selection.scope === 'agent' && (
            <img
              src={AGENT_ICONS[selection.agentId]}
              alt={`${selection.agentId} 아이콘`}
              className="h-7 w-7 shrink-0 object-contain"
              draggable={false}
            />
          )}
          <div className="min-w-0">
            <h2 className="truncate text-xs font-bold text-white">
              {channelTitle}
            </h2>
            <p className="truncate text-[10.5px] text-slate-400">
              {channelSubtitle}
            </p>
          </div>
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
              일반 업무팀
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
              개발팀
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
      <div className="cc-scroll flex-1 min-h-0 space-y-3 p-3.5">
        {filteredMessages.length === 0 ? (
          <div className="flex h-full min-h-[180px] flex-col items-center justify-center rounded-xl border border-dashed border-purple-400/20 bg-[#130f25]/60 p-6 text-center">
            <MessageSquare className="h-7 w-7 text-purple-400/60" />
            <div className="mt-2 text-xs font-semibold text-purple-100">
              표시할 협업 대화 기록이 없습니다.
            </div>
            <p className="mt-1 max-w-sm text-[11px] leading-relaxed text-slate-400">
              하단 관리자 명령 입력창에서 전체, 부서 또는 개별 AI 직원에게 실제 업무를
              지시하면 지시 내용과 보고 흐름이 이곳에 기록됩니다.
            </p>
          </div>
        ) : (
          filteredMessages.map((msg) => {
            const isUser = msg.fromId === 'USER';
            const isEngine = msg.fromId === 'CENTRAL_ENGINE';
            const senderAgent = isAgentId(msg.fromId)
              ? agentMap.get(msg.fromId)
              : undefined;
            const typeMeta = getMessageTypeLabel(msg.messageType);
            const timeLabel = new Date(msg.timestamp).toLocaleTimeString('ko-KR', {
              hour: '2-digit',
              minute: '2-digit',
              second: '2-digit',
            });

            if (isUser) {
              return (
                <div key={msg.id} className="flex justify-end gap-2.5">
                  <div className="max-w-[82%] space-y-1">
                    <div className="flex items-center justify-end gap-1.5 text-[10.5px] text-slate-400">
                      <span className="font-mono tabular-nums">{timeLabel}</span>
                      <span>·</span>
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

            const bubbleBorder =
              msg.messageType === 'ERROR'
                ? 'border-rose-500/45 bg-rose-950/35'
                : msg.messageType === 'BLOCKED'
                  ? 'border-amber-400/45 bg-amber-950/25'
                  : msg.messageType === 'INTER_AI_HANDOFF' ||
                      msg.messageType === 'DELEGATION_PLAN'
                    ? 'border-cyan-400/40 bg-cyan-950/25'
                    : 'border-purple-400/25 bg-[#1b1633]/90';

            return (
              <div key={msg.id} className="flex items-start gap-2.5">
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
                    {msg.hopCount > 0 && (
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
                    {msg.structuredPayload && (
                      <pre className="mt-2 overflow-x-auto rounded-lg border border-purple-400/20 bg-[#0f0b1e] p-2 font-mono text-[10.5px] text-purple-100">
                        {JSON.stringify(msg.structuredPayload, null, 2)}
                      </pre>
                    )}
                  </div>
                </div>
              </div>
            );
          })
        )}
        <div ref={scrollEndRef} />
      </div>
    </section>
  );
}
