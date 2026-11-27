import { useEffect, useState } from 'react';
import { ArrowRightLeft, Send, Square, X } from 'lucide-react';
import type {
  AIAgentConfig,
  AIServiceId,
  CommandTargetMode,
} from '../types/controlCenter.ts';
import type { ControlCenterSelection } from './controlCenterAssets.ts';

interface CentralCommandPanelProps {
  agents: AIAgentConfig[];
  selection: ControlCenterSelection;
  isRunning: boolean;
  sessionApproved: boolean;
  onToggleSessionApproved: (next: boolean) => void;
  onDispatch: (params: {
    commandText: string;
    targetMode: CommandTargetMode;
    targetAiId?: AIServiceId;
    maxHops: number;
  }) => void;
  onAbort: () => void;
}

export function CentralCommandPanel({
  agents,
  selection,
  isRunning,
  sessionApproved,
  onToggleSessionApproved,
  onDispatch,
  onAbort,
}: CentralCommandPanelProps) {
  const [commandText, setCommandText] = useState('');
  const [targetMode, setTargetMode] =
    useState<CommandTargetMode>('central_lead_auto');
  const [individualAi, setIndividualAi] = useState<AIServiceId>('gpt');
  const [maxHops, setMaxHops] = useState<number>(4);

  const centralLead = agents.find((a) => a.isCentralLead) ?? agents[0];

  // Sync convenient call target when clicking a department or employee in the left roster
  useEffect(() => {
    if (selection.scope === 'department') {
      setTargetMode(
        selection.department === 'general_chat'
          ? 'department_general'
          : 'department_dev'
      );
    } else if (selection.scope === 'agent') {
      setTargetMode('individual');
      setIndividualAi(selection.agentId);
    }
  }, [selection]);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = commandText.trim();
    if (!trimmed || isRunning) return;
    onDispatch({
      commandText: trimmed,
      targetMode,
      targetAiId: targetMode === 'individual' ? individualAi : undefined,
      maxHops,
    });
    setCommandText('');
  };

  const targetOptions: Array<{ mode: CommandTargetMode; label: string }> = [
    { mode: 'central_lead_auto', label: `중앙 자동 (${centralLead.name})` },
    { mode: 'broadcast_all', label: '전체 호출' },
    { mode: 'department_general', label: '일반 업무팀' },
    { mode: 'department_dev', label: '개발팀' },
    { mode: 'individual', label: '개별 직원' },
  ];

  return (
    <section
      className="cc-panel shrink-0 p-2.5"
      aria-label="관리자 명령 입력"
    >
      <form onSubmit={handleSubmit} className="space-y-2">
        {/* Call Target Selector Strip */}
        <div className="flex flex-wrap items-center justify-between gap-1.5">
          <div className="flex flex-wrap items-center gap-1">
            {targetOptions.map((opt) => (
              <button
                key={opt.mode}
                type="button"
                disabled={isRunning}
                onClick={() => setTargetMode(opt.mode)}
                className={`rounded-md border px-2 py-1 text-[10.5px] font-medium transition-colors whitespace-nowrap cursor-pointer disabled:opacity-50 ${
                  targetMode === opt.mode
                    ? 'border-purple-400 bg-purple-500/25 text-white'
                    : 'border-purple-400/20 bg-[#141028] text-slate-300 hover:border-purple-400/45 hover:text-white'
                }`}
              >
                {opt.label}
              </button>
            ))}

            {targetMode === 'individual' && (
              <select
                aria-label="개별 호출 직원 선택"
                value={individualAi}
                onChange={(e) => setIndividualAi(e.target.value as AIServiceId)}
                disabled={isRunning}
                className="rounded-md border border-purple-400/45 bg-[#120d24] px-2 py-1 text-[10.5px] text-purple-100 focus:border-purple-400 focus:outline-none"
              >
                {agents.map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.name} {a.rank} ({a.connectionStatus})
                  </option>
                ))}
              </select>
            )}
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
                disabled={isRunning}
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

        {/* Command Input & Actions */}
        <div className="flex items-end gap-2">
          <textarea
            rows={2}
            value={commandText}
            onChange={(e) => setCommandText(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
                e.preventDefault();
                handleSubmit(e);
              }
            }}
            placeholder="AI 직원에게 업무 명령을 입력하세요... (Enter 전송, Shift+Enter 줄바꿈)"
            disabled={isRunning}
            className="min-h-[44px] max-h-28 flex-1 resize-none rounded-lg border border-purple-400/30 bg-[#110d22] px-3 py-2 text-xs leading-relaxed text-white placeholder:text-slate-500 focus:border-purple-400 focus:outline-none disabled:opacity-60"
          />

          <div className="flex shrink-0 items-center gap-1.5">
            {isRunning && (
              <button
                type="button"
                onClick={onAbort}
                className="inline-flex h-10 items-center gap-1 rounded-lg border border-rose-500/60 bg-rose-500/20 px-3 text-xs font-semibold text-rose-200 hover:bg-rose-500/30 whitespace-nowrap cursor-pointer"
              >
                <Square className="h-3.5 w-3.5" />
                <span>중지</span>
              </button>
            )}
            <button
              type="submit"
              disabled={isRunning || commandText.trim().length === 0}
              className="inline-flex h-10 items-center gap-1.5 rounded-lg border border-purple-400/70 bg-purple-600/85 px-3.5 text-xs font-semibold text-white hover:bg-purple-500 disabled:border-purple-400/20 disabled:bg-purple-900/40 disabled:text-slate-400 whitespace-nowrap cursor-pointer"
            >
              <Send className="h-3.5 w-3.5 shrink-0" />
              <span>{isRunning ? '처리 중' : '명령 전송'}</span>
            </button>
          </div>
        </div>
      </form>
    </section>
  );
}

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
