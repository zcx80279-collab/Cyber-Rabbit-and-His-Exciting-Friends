import { memo, useEffect, useMemo, useRef, useState } from 'react';
import { ArrowRightLeft, Cpu, Link2, Send, Square, X } from 'lucide-react';
import {
  CHAT_MODE_OPTIONS,
  DEFAULT_CHAT_MODE,
  getChatModeMeta,
  isAgentPaidConnected,
  resolveAgentSelectedModel,
  shouldSubmitOnEnterKeyDown,
} from '../engine/chatModePolicy.ts';
import type {
  AIAgentConfig,
  AIServiceId,
  ChatMode,
  CommandTargetMode,
} from '../types/controlCenter.ts';
import type { ControlCenterSelection } from './controlCenterAssets.ts';

interface CentralCommandPanelProps {
  agents: AIAgentConfig[];
  selection: ControlCenterSelection;
  isRunning: boolean;
  sessionApproved: boolean;
  selectedModelsByAgent?: Partial<Record<AIServiceId, string>>;
  linkedTask?: { id: string; title: string } | null;
  onClearLinkedTask?: () => void;
  onSelectAgentModel: (agentId: AIServiceId, modelId: string) => void;
  onToggleSessionApproved: (next: boolean) => void;
  onDispatch: (params: {
    commandText: string;
    targetMode: CommandTargetMode;
    targetAiId?: AIServiceId;
    chatMode: ChatMode;
    linkedTaskId?: string | null;
    maxHops: number;
  }) => void;
  onAbort: () => void;
}

const IME_POST_COMPOSITION_GUARD_MS = 40;

export const CentralCommandPanel = memo(function CentralCommandPanel({
  agents,
  selection,
  isRunning,
  sessionApproved,
  selectedModelsByAgent,
  linkedTask,
  onClearLinkedTask,
  onSelectAgentModel,
  onToggleSessionApproved,
  onDispatch,
  onAbort,
}: CentralCommandPanelProps) {
  const [commandText, setCommandText] = useState('');
  const [chatMode, setChatMode] = useState<ChatMode>(DEFAULT_CHAT_MODE);
  const [targetMode, setTargetMode] =
    useState<CommandTargetMode>('central_lead_auto');
  const [individualAi, setIndividualAi] = useState<AIServiceId>('gpt');
  const [maxHops, setMaxHops] = useState<number>(4);

  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const isComposingRef = useRef(false);
  const compositionJustEndedAtRef = useRef(0);

  const centralLead = useMemo(
    () => agents.find((a) => a.isCentralLead) ?? agents[0],
    [agents]
  );

  // Sync convenient call target when clicking a department or employee in the left roster or top filter
  useEffect(() => {
    if (selection.scope === 'all') {
      setTargetMode((prev) =>
        prev === 'department_general' || prev === 'department_dev'
          ? 'central_lead_auto'
          : prev
      );
    } else if (selection.scope === 'department') {
      if (selection.department === 'general_chat') {
        setTargetMode('department_general');
      } else if (selection.department === 'development') {
        setTargetMode('department_dev');
      } else {
        const supportAgent = agents.find(
          (a) => a.department === 'shared_support'
        );
        setTargetMode('individual');
        if (supportAgent) {
          setIndividualAi(supportAgent.id);
        }
      }
    } else if (selection.scope === 'agent') {
      setTargetMode('individual');
      setIndividualAi(selection.agentId);
    }
  }, [selection, agents]);

  // Identify paid-account connected agents in the active target scope for independent model selectors
  const paidTargetAgents = useMemo(() => {
    let scoped: AIAgentConfig[];
    switch (targetMode) {
      case 'individual':
        scoped = agents.filter((a) => a.id === individualAi);
        break;
      case 'central_lead_auto':
        scoped = centralLead ? [centralLead] : [];
        break;
      case 'department_general':
        scoped = agents.filter((a) => a.department === 'general_chat');
        break;
      case 'department_dev':
        scoped = agents.filter((a) => a.department === 'development');
        break;
      case 'broadcast_all':
        scoped = agents;
        break;
    }
    return scoped.filter((a) => isAgentPaidConnected(a));
  }, [agents, centralLead, individualAi, targetMode]);

  // Hide unimplemented placeholder selects when live model list is not yet connected
  const selectablePaidTargetAgents = useMemo(
    () =>
      paidTargetAgents.filter(
        (a) => (a.probe?.modelCatalog?.models?.length ?? 0) > 0
      ),
    [paidTargetAgents]
  );

  const activeModeMeta = getChatModeMeta(chatMode);

  const submitMessage = () => {
    if (isComposingRef.current) return;
    const trimmed = commandText.trim();
    if (!trimmed || isRunning) return;
    onDispatch({
      commandText: trimmed,
      targetMode,
      targetAiId: targetMode === 'individual' ? individualAi : undefined,
      chatMode,
      linkedTaskId: chatMode === 'work_order' ? linkedTask?.id ?? null : null,
      maxHops,
    });
    setCommandText('');
    // Preserve input focus across submits/responses when no approval modal interrupts
    if (sessionApproved) {
      requestAnimationFrame(() => {
        textareaRef.current?.focus();
      });
    }
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    submitMessage();
  };

  const targetOptions: Array<{ mode: CommandTargetMode; label: string }> =
    useMemo(
      () => [
        {
          mode: 'central_lead_auto',
          label: `중앙 자동 (${centralLead?.name ?? 'GPT'})`,
        },
        { mode: 'broadcast_all', label: '전체 호출' },
        { mode: 'individual', label: '개별 직원' },
      ],
      [centralLead?.name]
    );

  return (
    <section
      className="cc-panel shrink-0 p-2.5"
      aria-label="관리자 채팅 및 업무 지시 입력"
    >
      <form onSubmit={handleSubmit} className="space-y-2">
        {/* Chat Mode Selector Strip (일반 대화 / 회의 / 업무 지시) */}
        <div className="flex flex-wrap items-center justify-between gap-1.5 border-b border-purple-400/15 pb-1.5">
          <div
            className="inline-flex items-center gap-1 rounded-lg border border-purple-400/25 bg-[#120d24] p-0.5"
            role="radiogroup"
            aria-label="채팅 모드 선택"
          >
            {CHAT_MODE_OPTIONS.map((opt) => {
              const active = chatMode === opt.mode;
              const activeClass =
                opt.mode === 'work_order'
                  ? 'border-purple-400/80 bg-purple-600/35 text-white'
                  : opt.mode === 'meeting'
                    ? 'border-cyan-400/65 bg-cyan-500/20 text-cyan-100'
                    : 'border-purple-400/45 bg-purple-500/20 text-white';
              return (
                <button
                  key={opt.mode}
                  type="button"
                  role="radio"
                  aria-checked={active}
                  onMouseDown={(e) => {
                    // Prevent blurring the textarea when switching modes mid-composition
                    e.preventDefault();
                  }}
                  onClick={() => setChatMode(opt.mode)}
                  className={`rounded-md border px-2.5 py-1 text-[10.5px] font-semibold transition-colors whitespace-nowrap cursor-pointer ${
                    active
                      ? activeClass
                      : 'border-transparent text-slate-300 hover:border-purple-400/25 hover:text-white'
                  }`}
                >
                  {opt.label}
                </button>
              );
            })}
          </div>

          {/* Existing Limit & Session Approval Controls */}
          <div className="flex items-center gap-2 text-[10.5px] text-slate-300">
            <label className="inline-flex items-center gap-1 whitespace-nowrap">
              <span className="text-slate-400">상한</span>
              <input
                type="number"
                aria-label="호출 횟수 상한"
                min={1}
                max={10}
                value={maxHops}
                onChange={(e) => setMaxHops(Number(e.target.value) || 4)}
                className="w-11 rounded border border-purple-400/30 bg-[#120d24] px-1.5 py-0.5 text-center font-mono text-[10.5px] tabular-nums text-white focus:border-purple-400 focus:outline-none"
              />
            </label>

            <label className="inline-flex cursor-pointer items-center gap-1 whitespace-nowrap">
              <input
                type="checkbox"
                checked={sessionApproved}
                onChange={(e) => onToggleSessionApproved(e.target.checked)}
                className="h-3 w-3 accent-purple-500"
              />
              <span>세션 승인</span>
            </label>
          </div>
        </div>

        {/* Linked Work Order Indicator (for attaching follow-ups / revisions without duplicating tasks) */}
        {chatMode === 'work_order' && linkedTask && (
          <div className="flex items-center justify-between gap-2 rounded-lg border border-cyan-400/40 bg-cyan-500/10 px-2.5 py-1 text-[10.5px] text-cyan-100">
            <div className="flex min-w-0 items-center gap-1.5">
              <Link2 className="h-3 w-3 shrink-0 text-cyan-300" />
              <span className="truncate">
                연결 업무: <strong>{linkedTask.title}</strong>
              </span>
            </div>
            {onClearLinkedTask && (
              <button
                type="button"
                onMouseDown={(e) => e.preventDefault()}
                onClick={onClearLinkedTask}
                className="shrink-0 rounded border border-cyan-400/40 bg-[#0f172a] px-1.5 py-0.5 text-[9.5px] text-cyan-200 hover:bg-cyan-500/20 whitespace-nowrap cursor-pointer"
              >
                해제
              </button>
            )}
          </div>
        )}

        {/* Call Target Selector Strip (Department filters live in top bar & left roster) */}
        <div className="flex flex-wrap items-center gap-1">
          {targetOptions.map((opt) => (
            <button
              key={opt.mode}
              type="button"
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => setTargetMode(opt.mode)}
              className={`rounded-md border px-2 py-1 text-[10.5px] font-medium transition-colors whitespace-nowrap cursor-pointer ${
                targetMode === opt.mode
                  ? 'border-purple-400 bg-purple-500/25 text-white'
                  : 'border-purple-400/20 bg-[#141028] text-slate-300 hover:border-purple-400/45 hover:text-white'
              }`}
            >
              {opt.label}
            </button>
          ))}

          {(targetMode === 'department_general' ||
            targetMode === 'department_dev') && (
            <span className="rounded-md border border-purple-400/50 bg-purple-500/20 px-2 py-1 text-[10.5px] font-semibold text-purple-100 whitespace-nowrap">
              {targetMode === 'department_general'
                ? '일반팀 대상'
                : '코딩팀 대상'}
            </span>
          )}

          {targetMode === 'individual' && (
            <select
              aria-label="개별 호출 직원 선택"
              value={individualAi}
              onChange={(e) => setIndividualAi(e.target.value as AIServiceId)}
              className="rounded-md border border-purple-400/45 bg-[#120d24] px-2 py-1 text-[10.5px] text-purple-100 focus:border-purple-400 focus:outline-none"
            >
              {agents.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.name} {a.rank} ({a.connectionStatus}
                  {isAgentPaidConnected(a) ? ' · 유료' : ''})
                </option>
              ))}
            </select>
          )}
        </div>

        {/* Independent Per-Agent Model Selector for Paid-Account Connected AI Agents with live models */}
        {selectablePaidTargetAgents.length > 0 && (
          <div className="flex flex-wrap items-center gap-2 rounded-lg border border-amber-400/25 bg-[#151029]/90 px-2.5 py-1.5 text-[10.5px]">
            <span className="inline-flex items-center gap-1 font-semibold text-amber-200 whitespace-nowrap">
              <Cpu className="h-3 w-3 text-amber-300" />
              <span>유료 모델</span>
            </span>

            {selectablePaidTargetAgents.map((agent) => {
              const catalog = agent.probe?.modelCatalog;
              const models = catalog?.models ?? [];
              const resolvedModelId =
                resolveAgentSelectedModel(agent, selectedModelsByAgent) ?? '';
              const canSelectModel =
                Boolean(catalog?.supportsRuntimeSelection) && models.length > 0;

              return (
                <label
                  key={agent.id}
                  className="inline-flex items-center gap-1.5 text-slate-200"
                  title={catalog?.note ?? '직원별 독립 모델 설정'}
                >
                  <span className="text-[10px] font-medium text-purple-200 whitespace-nowrap">
                    {agent.name}
                  </span>
                  <select
                    aria-label={`${agent.name} 모델 선택`}
                    value={resolvedModelId}
                    disabled={!canSelectModel}
                    onChange={(e) =>
                      onSelectAgentModel(agent.id, e.target.value)
                    }
                    className="max-w-[220px] rounded border border-amber-400/35 bg-[#100c20] px-2 py-0.5 font-mono text-[10.5px] text-amber-100 focus:border-amber-400 focus:outline-none disabled:cursor-default disabled:opacity-80"
                  >
                    {models.map((opt) => (
                      <option key={opt.id} value={opt.id}>
                        {opt.label}
                      </option>
                    ))}
                  </select>
                </label>
              );
            })}
          </div>
        )}

        {/* Command Input & Actions (Never disabled during AI response to preserve Korean IME & focus) */}
        <div className="flex items-end gap-2">
          <textarea
            ref={textareaRef}
            rows={2}
            value={commandText}
            onChange={(e) => setCommandText(e.target.value)}
            onCompositionStart={() => {
              isComposingRef.current = true;
            }}
            onCompositionEnd={() => {
              isComposingRef.current = false;
              compositionJustEndedAtRef.current = Date.now();
            }}
            onKeyDown={(e) => {
              const compositionJustEnded =
                Date.now() - compositionJustEndedAtRef.current <
                IME_POST_COMPOSITION_GUARD_MS;
              if (
                shouldSubmitOnEnterKeyDown({
                  key: e.key,
                  shiftKey: e.shiftKey,
                  isComposing: e.nativeEvent.isComposing,
                  keyCode: e.keyCode,
                  composingRefActive: isComposingRef.current,
                  compositionJustEnded,
                })
              ) {
                e.preventDefault();
                submitMessage();
              }
            }}
            placeholder={
              isRunning
                ? 'AI 응답 중... 다음 메시지를 입력할 수 있습니다.'
                : activeModeMeta.placeholder
            }
            className="min-h-[44px] max-h-28 flex-1 resize-none rounded-lg border border-purple-400/30 bg-[#110d22] px-3 py-2 text-xs leading-relaxed text-white placeholder:text-slate-500 focus:border-purple-400 focus:outline-none"
          />

          <div className="flex shrink-0 items-center gap-1.5">
            {isRunning && (
              <button
                type="button"
                onMouseDown={(e) => e.preventDefault()}
                onClick={onAbort}
                className="inline-flex h-10 items-center gap-1 rounded-lg border border-rose-500/60 bg-rose-500/20 px-3 text-xs font-semibold text-rose-200 hover:bg-rose-500/30 whitespace-nowrap cursor-pointer"
              >
                <Square className="h-3.5 w-3.5" />
                <span>중지</span>
              </button>
            )}
            <button
              type="submit"
              onMouseDown={(e) => e.preventDefault()}
              disabled={isRunning || commandText.trim().length === 0}
              className="inline-flex h-10 items-center gap-1.5 rounded-lg border border-purple-400/70 bg-purple-600/85 px-3.5 text-xs font-semibold text-white hover:bg-purple-500 disabled:border-purple-400/20 disabled:bg-purple-900/40 disabled:text-slate-400 whitespace-nowrap cursor-pointer"
            >
              <Send className="h-3.5 w-3.5 shrink-0" />
              <span>{isRunning ? '처리 중' : activeModeMeta.submitLabel}</span>
            </button>
          </div>
        </div>
      </form>
    </section>
  );
});

interface HandoffVerifyModalProps {
  isOpen: boolean;
  agents: AIAgentConfig[];
  isRunning: boolean;
  onClose: () => void;
  onVerifyHandoff: (params: {
    fromAiId: AIServiceId;
    toAiId: AIServiceId;
    messageText: string;
  }) => void;
}

export function HandoffVerifyModal({
  isOpen,
  agents,
  isRunning,
  onClose,
  onVerifyHandoff,
}: HandoffVerifyModalProps) {
  const [handoffFrom, setHandoffFrom] = useState<AIServiceId>('gemini');
  const [handoffTo, setHandoffTo] = useState<AIServiceId>('codex');
  const [handoffText, setHandoffText] = useState(
    '중앙 명령 분석 결과를 전달합니다. 개발팀 검토를 진행해 주세요.'
  );

  if (!isOpen) return null;

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = handoffText.trim();
    if (!trimmed || isRunning) return;
    onVerifyHandoff({
      fromAiId: handoffFrom,
      toAiId: handoffTo,
      messageText: trimmed,
    });
    onClose();
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-[#06040e]/75 p-4 backdrop-blur-sm"
      role="presentation"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="AI 간 메시지 전달 검증"
        className="w-full max-w-lg overflow-hidden rounded-xl border border-purple-400/45 bg-[#151028] text-[#ede9fe] shadow-[0_12px_40px_rgba(0,0,0,0.6)]"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between border-b border-purple-400/25 bg-[#1c1535] px-4 py-3">
          <div className="flex items-center gap-2 text-sm font-semibold text-purple-100">
            <ArrowRightLeft className="h-4 w-4 text-purple-300" />
            <span>AI 간 메시지 전달 검증</span>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="전달 검증 창 닫기"
            className="rounded-md p-1 text-slate-300 hover:bg-purple-500/20 hover:text-white cursor-pointer"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="space-y-3 p-4 text-xs">
          <div className="grid grid-cols-2 gap-2.5">
            <label className="block space-y-1">
              <span className="text-[11px] text-slate-300">송신 AI</span>
              <select
                value={handoffFrom}
                onChange={(e) => setHandoffFrom(e.target.value as AIServiceId)}
                disabled={isRunning}
                className="w-full rounded-lg border border-purple-400/30 bg-[#100c20] px-2.5 py-1.5 text-xs text-white"
              >
                {agents.map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.name} ({a.rank})
                  </option>
                ))}
              </select>
            </label>
            <label className="block space-y-1">
              <span className="text-[11px] text-slate-300">수신 AI</span>
              <select
                value={handoffTo}
                onChange={(e) => setHandoffTo(e.target.value as AIServiceId)}
                disabled={isRunning}
                className="w-full rounded-lg border border-purple-400/30 bg-[#100c20] px-2.5 py-1.5 text-xs text-white"
              >
                {agents.map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.name} ({a.rank})
                  </option>
                ))}
              </select>
            </label>
          </div>

          <label className="block space-y-1">
            <span className="text-[11px] text-slate-300">전달할 메시지 내용</span>
            <textarea
              rows={3}
              value={handoffText}
              onChange={(e) => setHandoffText(e.target.value)}
              disabled={isRunning}
              className="w-full rounded-lg border border-purple-400/30 bg-[#100c20] p-2.5 text-xs text-white focus:border-purple-400 focus:outline-none"
            />
          </label>

          <div className="flex justify-end gap-2 pt-1">
            <button
              type="button"
              onClick={onClose}
              className="rounded-lg border border-purple-400/30 bg-[#1b1533] px-3 py-1.5 text-xs text-slate-200 hover:bg-[#241c44] cursor-pointer"
            >
              취소
            </button>
            <button
              type="submit"
              disabled={isRunning || handoffText.trim().length === 0}
              className="rounded-lg border border-purple-400 bg-purple-600/90 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-purple-500 disabled:opacity-40 cursor-pointer"
            >
              전달 검증 실행
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
