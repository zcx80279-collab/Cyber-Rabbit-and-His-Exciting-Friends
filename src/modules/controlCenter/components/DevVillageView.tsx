import { memo, useCallback, useEffect, useState } from 'react';
import { Check, Mail, RefreshCw, Send, X } from 'lucide-react';
import { getGeminiApiKey } from '../../../utils/geminiApiKeyStorage.ts';
import type {
  AIAgentConfig,
  AIServiceId,
  CommonAIMessage,
} from '../types/controlCenter.ts';

export interface DevVillageRuntimeState {
  serviceId: AIServiceId;
  workPhase: 'idle' | 'working' | 'awaiting_ack' | 'error';
  activeTaskCount: number;
  lastActivityAt: string | null;
  lastMessageId: string | null;
  lastAckAt: string | null;
}

export interface DevVillageMailItem {
  id: string;
  from: AIServiceId | 'admin';
  to: AIServiceId | 'admin';
  kind: 'qa' | 'share' | 'result' | 'task_assign' | 'file_op';
  subject: string;
  body: string;
  requiresAdminApproval: boolean;
  status: 'delivered' | 'pending_approval' | 'approved' | 'rejected' | 'acked';
  createdAt: string;
}

interface DevVillageViewProps {
  agents: AIAgentConfig[];
  messages?: CommonAIMessage[];
  isRunning?: boolean;
  uiNotice?: string | null;
  onDispatchToAgent: (agentId: AIServiceId, text: string) => void;
}

const RABBIT_SLOTS: Array<{
  slot: string;
  left: string;
  top: string;
  widthPct: string;
  heightPct: string;
  fullCanvasOverlay?: boolean;
}> = [
  { slot: '01', left: '20.5%', top: '31%', widthPct: '16%', heightPct: '24%', fullCanvasOverlay: true },
  { slot: '02', left: '52.3%', top: '26.1%', widthPct: '10%', heightPct: '17%', fullCanvasOverlay: true },
  { slot: '03', left: '84.6%', top: '29.1%', widthPct: '12.2%', heightPct: '20%', fullCanvasOverlay: true },
  { slot: '04', left: '14.0%', top: '60.6%', widthPct: '11%', heightPct: '24%', fullCanvasOverlay: true },
  { slot: '05', left: '63.8%', top: '70.4%', widthPct: '11%', heightPct: '26%', fullCanvasOverlay: true },
  { slot: '06', left: '84.5%', top: '61.5%', widthPct: '13.8%', heightPct: '23%', fullCanvasOverlay: true },
];

function getRabbitSprite(
  agent: AIAgentConfig,
  slot: string,
  runtime?: DevVillageRuntimeState
): { src: string; label: string; tone: string } {
  if (agent.connectionStatus !== '연결됨') {
    return {
      src: `/assets/dev-village/idle_${slot}.webp`,
      label: '휴식 중 (미연결)',
      tone: 'bg-slate-700/90 text-slate-200',
    };
  }
  const phase = runtime?.workPhase ?? 'idle';
  if (phase === 'working') {
    return {
      src: `/assets/dev-village/working_${slot}.webp`,
      label: '작업 중',
      tone: 'bg-emerald-600/90 text-white',
    };
  }
  if (phase === 'awaiting_ack') {
    return {
      src: `/assets/dev-village/error_${slot}.webp`,
      label: '확인 필요',
      tone: 'bg-amber-500/95 text-slate-950',
    };
  }
  if (phase === 'error') {
    return {
      src: `/assets/dev-village/error_${slot}.webp`,
      label: '오류 확인',
      tone: 'bg-rose-600/90 text-white',
    };
  }
  return {
    src: `/assets/dev-village/idle_${slot}.webp`,
    label: '대기 중',
    tone: 'bg-sky-600/90 text-white',
  };
}

export const DevVillageView = memo(function DevVillageView({
  agents,
  messages = [],
  isRunning = false,
  uiNotice = null,
  onDispatchToAgent,
}: DevVillageViewProps) {
  const [selectedAgentId, setSelectedAgentId] = useState<AIServiceId | null>(null);
  const [commandInput, setCommandInput] = useState('');
  const [runtimeStates, setRuntimeStates] = useState<Record<string, DevVillageRuntimeState>>({});
  const [mailbox, setMailbox] = useState<DevVillageMailItem[]>([]);
  const [workOrders, setWorkOrders] = useState<Array<{
    id: string;
    title: string;
    instruction: string;
    currentAssignee: AIServiceId | null;
    status: string;
    latestOutput?: string;
    failureReason?: string;
    reviewQueue?: Array<{ order: number; assignedAi: AIServiceId; replacedByAi?: AIServiceId; status: string }>;
    handoffRecords?: Array<{ fromAi: AIServiceId; toAi: AIServiceId; reason: string }>;
    savedToArchive?: boolean;
  }>>([]);
  const [isMailboxOpen, setIsMailboxOpen] = useState(false);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [orderTitle, setOrderTitle] = useState('');
  const [orderInstruction, setOrderInstruction] = useState('');
  const [orderAssignee, setOrderAssignee] = useState<AIServiceId | 'auto'>('auto');
  const [orderSubmitting, setOrderSubmitting] = useState(false);
  const [revisingOrderId, setRevisingOrderId] = useState<string | null>(null);
  const [revisionText, setRevisionText] = useState('');
  const [selectedReviewers, setSelectedReviewers] = useState<AIServiceId[]>([]);
  const [dotNotice, setDotNotice] = useState<string | null>(null);

  const WORK_STATUS_LABEL: Record<string, string> = {
    pending_delivery: '배달 대기',
    in_progress: '작업 중',
    interrupted: '작업 중단',
    failed: '작업 실패',
    restarting: '재시작 및 인계 중',
    pending_approval: '승인 대기',
    revising: '수정 중',
    cross_reviewing: '교차 검증 중',
    approved: '최종 승인 · 종료',
  };

  const CROSS_REVIEW_OPTIONS: Array<{ id: AIServiceId; label: string }> = [
    { id: 'gpt', label: 'GPT' },
    { id: 'gemini_work', label: 'Gemini Task' },
    { id: 'antigravity', label: 'Antigravity' },
    { id: 'claude', label: 'Claude Code' },
  ];

  const refreshVillage = useCallback(async () => {
    setIsRefreshing(true);
    try {
      const geminiKey = getGeminiApiKey();
      const headers = geminiKey ? { 'x-gemini-api-key': geminiKey } : undefined;
      const [statusRes, mailRes, ordersRes] = await Promise.all([
        fetch('/api/control-center/connectors/status', { credentials: 'same-origin', headers }),
        fetch('/api/control-center/mailbox', { credentials: 'same-origin' }),
        fetch('/api/control-center/dot-workflow/orders', { credentials: 'same-origin' }),
      ]);
      if (statusRes.ok) {
        const data = await statusRes.json();
        if (data?.runtimeStates) {
          setRuntimeStates(data.runtimeStates);
        }
      }
      if (mailRes.ok) {
        const data = await mailRes.json();
        if (Array.isArray(data?.messages)) {
          setMailbox(data.messages);
        }
      }
      if (ordersRes.ok) {
        const data = await ordersRes.json();
        if (Array.isArray(data?.orders)) {
          setWorkOrders(data.orders);
        }
      }
    } catch {
      // Offline / preview safe
    } finally {
      setIsRefreshing(false);
    }
  }, []);

  // Initial load + immediate refresh when execution finishes or notice/messages update
  useEffect(() => {
    void refreshVillage();
  }, [refreshVillage, isRunning, uiNotice]);

  // Lightweight polling ONLY while an AI task is actively running
  useEffect(() => {
    if (!isRunning) return;
    const timer = window.setInterval(() => {
      void refreshVillage();
    }, 2000);
    return () => window.clearInterval(timer);
  }, [isRunning, refreshVillage]);

  const pendingCount = mailbox.filter((m) => m.status === 'pending_approval').length;
  const selectedAgent = agents.find((a) => a.id === selectedAgentId) ?? null;

  const selectedAgentRecentMessages = selectedAgent
    ? messages
        .filter((m) => m.fromId === selectedAgent.id || m.toId === selectedAgent.id)
        .slice(-3)
    : [];

  const handleSend = () => {
    if (!selectedAgent || !commandInput.trim()) return;
    onDispatchToAgent(selectedAgent.id, commandInput.trim());
    setCommandInput('');
  };

  const handleMailboxAction = async (id: string, action: 'approve' | 'reject' | 'ack') => {
    try {
      await fetch(`/api/control-center/mailbox/${id}/${action}`, {
        method: 'POST',
        credentials: 'same-origin',
      });
      await refreshVillage();
    } catch {
      // Ignore network errors
    }
  };

  const handleCreateWorkOrder = async () => {
    if (!orderTitle.trim() && !orderInstruction.trim()) return;
    setOrderSubmitting(true);
    setDotNotice(null);
    try {
      const res = await fetch('/api/control-center/dot-workflow/orders', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify({
          title: orderTitle.trim(),
          instruction: orderInstruction.trim(),
          manualAssignee: orderAssignee === 'auto' ? null : orderAssignee,
        }),
      });
      const data = await res.json().catch(() => null);
      if (data?.ok) {
        setDotNotice(`Dot가 업무를 배달·처리했습니다 (${WORK_STATUS_LABEL[data.order?.status] ?? data.order?.status}).`);
        setOrderTitle('');
        setOrderInstruction('');
      } else {
        setDotNotice(data?.error || '업무 처리 중 중단/오류가 발생했습니다.');
      }
      await refreshVillage();
    } catch {
      setDotNotice('서버 통신 중 오류가 발생했습니다.');
    } finally {
      setOrderSubmitting(false);
    }
  };

  const handleWorkOrderAction = async (id: string, action: 'cancel' | 'restart' | 'approve') => {
    setOrderSubmitting(true);
    try {
      const res = await fetch(`/api/control-center/dot-workflow/orders/${id}/${action}`, {
        method: 'POST',
        credentials: 'same-origin',
      });
      const data = await res.json().catch(() => null);
      setDotNotice(
        data?.ok
          ? action === 'approve'
            ? '최종 승인 완료 — 업무 저장 페이지에 등록되었습니다.'
            : action === 'restart'
              ? '다른 AI에게 업무를 인계하여 재시작했습니다.'
              : '배달이 취소되었습니다.'
          : data?.error || '요청 처리에 실패했습니다.'
      );
      await refreshVillage();
    } catch {
      setDotNotice('요청 처리 중 오류가 발생했습니다.');
    } finally {
      setOrderSubmitting(false);
    }
  };

  const toggleReviewerOrder = (aiId: AIServiceId) => {
    setSelectedReviewers((prev) =>
      prev.includes(aiId) ? prev.filter((id) => id !== aiId) : prev.length < 4 ? [...prev, aiId] : prev
    );
  };

  const handleSubmitCrossReview = async (id: string) => {
    if (!revisionText.trim() || selectedReviewers.length === 0) return;
    setOrderSubmitting(true);
    try {
      const res = await fetch(`/api/control-center/dot-workflow/orders/${id}/revise`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify({
          revisionRequest: revisionText.trim(),
          reviewers: selectedReviewers,
        }),
      });
      const data = await res.json().catch(() => null);
      setDotNotice(
        data?.ok
          ? '순차 교차 검증이 완료되어 승인 대기 상태로 등록되었습니다.'
          : data?.error || '교차 검증 중 중단/오류가 발생했습니다.'
      );
      setRevisingOrderId(null);
      setRevisionText('');
      setSelectedReviewers([]);
      await refreshVillage();
    } catch {
      setDotNotice('교차 검증 요청 중 오류가 발생했습니다.');
    } finally {
      setOrderSubmitting(false);
    }
  };

  const handleDotDeliver = async () => {
    try {
      const res = await fetch('/api/control-center/mailbox/dot-deliver', {
        method: 'POST',
        credentials: 'same-origin',
      });
      if (res.ok) {
        const data = await res.json();
        setDotNotice(data?.summary ?? 'Dot 우체부가 편지를 배달했습니다.');
      }
      await refreshVillage();
    } catch {
      // Ignore network errors
    }
  };

  return (
    <div className="relative flex h-full min-h-[420px] w-full flex-col overflow-hidden rounded-xl border border-cyan-500/30 bg-slate-950">
      {/* Top toolbar */}
      <div className="z-20 flex items-center justify-between border-b border-cyan-500/20 bg-slate-900/90 px-3 py-2 text-xs text-slate-200">
        <div className="flex items-center gap-2">
          <span className="font-semibold text-cyan-300">사이버 토끼 개발실</span>
          <span className="rounded bg-slate-800 px-2 py-0.5 text-[11px] text-slate-400">
            동시 코딩 1명 제한 · 백그라운드 실행 유지
          </span>
          {isRunning && (
            <span className="rounded bg-emerald-500/20 px-2 py-0.5 text-[11px] font-semibold text-emerald-300">
              업무 실행 중...
            </span>
          )}
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setIsMailboxOpen((v) => !v)}
            className="flex items-center gap-1 rounded-md border border-amber-400/40 bg-amber-500/15 px-2.5 py-1 text-amber-200 hover:bg-amber-500/25 cursor-pointer"
          >
            <Mail className="h-3.5 w-3.5" />
            <span>우체통</span>
            {pendingCount > 0 && (
              <span className="ml-1 rounded-full bg-amber-400 px-1.5 text-[10px] font-bold text-slate-950">
                {pendingCount}
              </span>
            )}
          </button>
          <button
            type="button"
            onClick={() => void refreshVillage()}
            disabled={isRefreshing}
            className="flex items-center gap-1 rounded-md border border-cyan-500/30 bg-slate-800 px-2 py-1 text-cyan-200 hover:bg-slate-700 disabled:opacity-50 cursor-pointer"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${isRefreshing ? 'animate-spin' : ''}`} />
            <span>새로고침</span>
          </button>
        </div>
      </div>

      {uiNotice && (
        <div className="z-20 select-text cursor-text border-b border-amber-400/30 bg-amber-500/15 px-3 py-1.5 text-xs text-amber-200">
          {uiNotice}
        </div>
      )}

      {/* Village Canvas (16:9 aspect-locked so sprites always align with background furniture) */}
      <div className="relative flex flex-1 items-center justify-center overflow-hidden bg-slate-950">
        <div
          className="relative aspect-video w-full max-h-full bg-contain bg-center bg-no-repeat"
          style={{ backgroundImage: "url('/assets/dev-village/background.webp')" }}
        >
          <div className="absolute inset-0 bg-slate-950/15" />

          {/* Interactive Mailbox Hotspot (Monitor on the upper-left wooden desk) */}
          <button
            type="button"
            onClick={() => setIsMailboxOpen((v) => !v)}
            title="공용 우체통 열기"
            style={{ left: '26%', top: '10%', width: '10%', height: '16%' }}
            className="group absolute z-20 flex flex-col items-center justify-end rounded-xl border border-transparent transition hover:border-cyan-300/80 hover:bg-cyan-400/15 focus:outline-none cursor-pointer"
          >
            <span className="mb-1 flex items-center gap-1 rounded-full bg-slate-950/85 px-2 py-0.5 text-[10px] font-semibold text-cyan-200 opacity-85 ring-1 ring-cyan-400/50 transition group-hover:opacity-100">
              <Mail className="h-3 w-3 text-amber-300" />
              <span>우체통</span>
              {pendingCount > 0 && (
                <span className="rounded-full bg-amber-400 px-1 text-[9px] font-bold text-slate-950">
                  {pendingCount}
                </span>
              )}
            </span>
          </button>

          {(() => {
            // Slot 01: GPT, Slot 02: Dot (우체통), Slot 03: Antigravity, Slot 04: Gemini Work, Slot 05: Aider
            const gptAgent = agents.find((a) => a.id === 'gpt');
            const otherAgents = agents.filter((a) => a.id !== 'gpt' && a.id !== 'codex');
            const orderedBySlot: Array<
              { kind: 'agent'; agent: AIAgentConfig; slotIdx: number } | { kind: 'dot'; slotIdx: number }
            > = [];
            if (gptAgent) orderedBySlot.push({ kind: 'agent', agent: gptAgent, slotIdx: 0 });
            orderedBySlot.push({ kind: 'dot', slotIdx: 1 });
            otherAgents.slice(0, 4).forEach((agent, i) => {
              orderedBySlot.push({ kind: 'agent', agent, slotIdx: i + 2 });
            });

            return orderedBySlot.map((entry) => {
              const pos = RABBIT_SLOTS[entry.slotIdx];
              if (!pos) return null;

              if (entry.kind === 'dot') {
                const dotSrc =
                  pendingCount > 0
                    ? `/assets/dev-village/working_${pos.slot}.webp`
                    : `/assets/dev-village/idle_${pos.slot}.webp`;
                return (
                  <div key="dot-mailbox" className="pointer-events-none absolute inset-0">
                    <img
                      src={dotSrc}
                      alt="Dot"
                      loading="lazy"
                      className="pointer-events-none absolute inset-0 z-10 h-full w-full object-contain"
                    />
                    <button
                      type="button"
                      onClick={() => setIsMailboxOpen((v: boolean) => !v)}
                      title="Dot (우체통 열기)"
                      style={{ left: pos.left, top: pos.top, width: pos.widthPct, height: pos.heightPct }}
                      className="group pointer-events-auto absolute -translate-x-1/2 -translate-y-1/2 z-30 flex flex-col items-center justify-between py-1 focus:outline-none cursor-pointer"
                    >
                      <span
                        className={`pointer-events-none whitespace-nowrap rounded-full px-2 py-0.5 text-[10px] font-semibold shadow opacity-0 transition-opacity duration-150 group-hover:opacity-100 ${
                          pendingCount > 0
                            ? 'bg-amber-500/95 text-slate-950'
                            : 'bg-amber-600/90 text-white'
                        }`}
                      >
                        {pendingCount > 0 ? `배달 ${pendingCount}건` : '우편 대기'}
                      </span>
                      <span className="pointer-events-none whitespace-nowrap rounded bg-slate-950/85 px-2 py-0.5 text-[11px] font-medium text-amber-200 ring-1 ring-amber-400/40 opacity-0 transition-opacity duration-150 group-hover:opacity-100">
                        Dot
                      </span>
                    </button>
                  </div>
                );
              }

              const { agent } = entry;
              const sprite = getRabbitSprite(agent, pos.slot, runtimeStates[agent.id]);
              const isSelected = selectedAgentId === agent.id;
              const useFullOverlay =
                Boolean(pos.fullCanvasOverlay) && agent.connectionStatus === '연결됨';

              if (useFullOverlay) {
                return (
                  <div key={agent.id} className="pointer-events-none absolute inset-0">
                    <img
                      src={sprite.src}
                      alt={agent.name}
                      loading="lazy"
                      className={`pointer-events-none absolute inset-0 h-full w-full object-contain ${
                        isSelected ? 'z-20' : 'z-10'
                      }`}
                    />
                    <button
                      type="button"
                      onClick={() => setSelectedAgentId(isSelected ? null : agent.id)}
                      style={{ left: pos.left, top: pos.top, width: pos.widthPct, height: pos.heightPct }}
                      className="group pointer-events-auto absolute -translate-x-1/2 -translate-y-1/2 z-30 flex flex-col items-center justify-between py-1 focus:outline-none cursor-pointer"
                    >
                      <span className={`pointer-events-none whitespace-nowrap rounded-full px-2 py-0.5 text-[10px] font-semibold shadow opacity-0 transition-opacity duration-150 group-hover:opacity-100 ${sprite.tone}`}>
                        {sprite.label}
                      </span>
                      <span className="pointer-events-none whitespace-nowrap rounded bg-slate-950/85 px-2 py-0.5 text-[11px] font-medium text-cyan-100 ring-1 ring-cyan-500/40 opacity-0 transition-opacity duration-150 group-hover:opacity-100">
                        {agent.name}
                      </span>
                    </button>
                  </div>
                );
              }

              return (
                <button
                  key={agent.id}
                  type="button"
                  onClick={() => setSelectedAgentId(isSelected ? null : agent.id)}
                  style={{ left: pos.left, top: pos.top, width: pos.widthPct }}
                  className={`group absolute -translate-x-1/2 -translate-y-1/2 flex flex-col items-center transition-transform hover:scale-105 focus:outline-none cursor-pointer ${
                    isSelected ? 'z-30 scale-105' : 'z-10'
                  }`}
                >
                  <span className={`pointer-events-none mb-0.5 whitespace-nowrap rounded-full px-2 py-0.5 text-[10px] font-semibold shadow opacity-0 transition-opacity duration-150 group-hover:opacity-100 ${sprite.tone}`}>
                    {sprite.label}
                  </span>
                  <img
                    src={sprite.src}
                    alt={agent.name}
                    loading="lazy"
                    className="h-auto w-full rounded-xl object-contain drop-shadow-[0_4px_10px_rgba(0,0,0,0.65)]"
                  />
                  <span className="pointer-events-none mt-0.5 whitespace-nowrap rounded bg-slate-950/85 px-2 py-0.5 text-[11px] font-medium text-cyan-100 ring-1 ring-cyan-500/40 opacity-0 transition-opacity duration-150 group-hover:opacity-100">
                    {agent.name}
                  </span>
                </button>
              );
            });
          })()}
        </div>

        {/* Direct Task Command & Reply Popover */}
        {selectedAgent && (
          <div className="absolute bottom-3 left-3 right-3 z-30 rounded-xl border border-cyan-400/50 bg-slate-900/95 p-3 shadow-2xl">
            <div className="mb-2 flex items-center justify-between text-xs">
              <div className="flex items-center gap-2">
                <span className="font-semibold text-cyan-200">
                  {selectedAgent.name}에게 개별 업무 지시
                </span>
                {selectedAgent.connectionStatus !== '연결됨' && (
                  <span className="rounded bg-rose-500/20 px-1.5 py-0.5 text-[11px] text-rose-300">
                    현재 미연결 상태
                  </span>
                )}
              </div>
              <button
                type="button"
                onClick={() => setSelectedAgentId(null)}
                className="text-slate-400 hover:text-white cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {selectedAgentRecentMessages.length > 0 && (
              <div className="mb-2 max-h-28 space-y-1 overflow-y-auto rounded-lg border border-slate-800 bg-slate-950/80 p-2 text-[11px] select-text cursor-text">
                {selectedAgentRecentMessages.map((msg) => (
                  <div key={msg.id} className="select-text text-slate-300">
                    <span className="font-semibold text-cyan-300">
                      {msg.fromId === 'USER' ? '관리자' : msg.fromId}:
                    </span>{' '}
                    <span className="select-text whitespace-pre-wrap break-words">{msg.content}</span>
                  </div>
                ))}
              </div>
            )}

            <div className="flex gap-2">
              <input
                type="text"
                value={commandInput}
                onChange={(e) => setCommandInput(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && !e.nativeEvent.isComposing) handleSend();
                }}
                placeholder={`${selectedAgent.name}에게 지시할 내용을 입력하세요...`}
                className="flex-1 rounded-lg border border-slate-700 bg-slate-950 px-3 py-1.5 text-xs text-slate-100 focus:border-cyan-400 focus:outline-none"
              />
              <button
                type="button"
                onClick={handleSend}
                disabled={isRunning || !commandInput.trim()}
                className="flex items-center gap-1 rounded-lg bg-cyan-500 px-3 py-1.5 text-xs font-semibold text-slate-950 hover:bg-cyan-400 disabled:opacity-50 cursor-pointer"
              >
                <Send className="h-3.5 w-3.5" />
                <span>{isRunning ? '실행 중' : '지시'}</span>
              </button>
            </div>
          </div>
        )}

        {/* Dot Automated Mailbox Drawer (Work Assignment, Recovery, Cross-Review & Approval) */}
        {isMailboxOpen && (
          <div className="absolute bottom-3 right-3 top-3 z-30 flex w-96 flex-col rounded-xl border border-amber-400/40 bg-slate-900/95 p-3 shadow-2xl">
            <div className="mb-2 flex items-center justify-between border-b border-slate-800 pb-2 text-xs">
              <span className="font-semibold text-amber-200">업무 우체통 (Dot 자동 배달 · 검증)</span>
              <button
                type="button"
                onClick={() => setIsMailboxOpen(false)}
                className="text-slate-400 hover:text-white cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {/* Work Order Form (Auto / Manual Assignment) */}
            <div className="mb-2 space-y-1.5 rounded-lg border border-slate-800 bg-slate-950/90 p-2 text-[11px]">
              <div className="flex items-center gap-1.5">
                <select
                  value={orderAssignee}
                  onChange={(e) => setOrderAssignee(e.target.value as AIServiceId | 'auto')}
                  className="flex-1 rounded border border-slate-700 bg-slate-900 px-1.5 py-1 text-slate-200"
                >
                  <option value="auto">담당 AI: 자동 배정 (분야별 우선순위)</option>
                  <option value="claude">수동 지정: Claude Code (개발 1순위)</option>
                  <option value="antigravity">수동 지정: Antigravity (개발 2순위)</option>
                  <option value="gpt">수동 지정: GPT (검색·검수·이미지)</option>
                  <option value="gemini_work">수동 지정: Gemini Task (구글 업무)</option>
                </select>
              </div>
              <input
                type="text"
                value={orderTitle}
                onChange={(e) => setOrderTitle(e.target.value)}
                placeholder="업무 지시서 제목..."
                className="w-full rounded border border-slate-700 bg-slate-900 px-2 py-1 text-slate-100 focus:border-cyan-400 focus:outline-none"
              />
              <textarea
                rows={2}
                value={orderInstruction}
                onChange={(e) => setOrderInstruction(e.target.value)}
                placeholder="업무 지시 내용 입력..."
                className="w-full resize-none rounded border border-slate-700 bg-slate-900 px-2 py-1 text-slate-100 focus:border-cyan-400 focus:outline-none"
              />
              <button
                type="button"
                disabled={orderSubmitting || (!orderTitle.trim() && !orderInstruction.trim())}
                onClick={() => void handleCreateWorkOrder()}
                className="w-full rounded bg-cyan-500 px-2 py-1 font-semibold text-slate-950 hover:bg-cyan-400 disabled:opacity-50 cursor-pointer"
              >
                {orderSubmitting ? 'Dot 처리 중...' : '업무 지시서 등록 · Dot 배달'}
              </button>
            </div>

            {dotNotice && (
              <div className="mb-2 select-text rounded border border-cyan-500/30 bg-cyan-500/10 px-2 py-1 text-[11px] text-cyan-200">
                {dotNotice}
              </div>
            )}

            <div className="flex-1 space-y-2 overflow-y-auto pr-1 text-xs">
              {workOrders.map((order) => (
                <div
                  key={order.id}
                  className="rounded-lg border border-slate-700/80 bg-slate-950/90 p-2"
                >
                  <div className="flex items-center justify-between text-[11px] text-slate-400">
                    <span>담당: {order.currentAssignee ?? '미배정'}</span>
                    <span className="rounded bg-slate-800 px-1.5 py-0.5 text-[10px] font-semibold text-amber-300">
                      {WORK_STATUS_LABEL[order.status] ?? order.status}
                    </span>
                  </div>
                  <div className="mt-1 font-semibold text-slate-100">{order.title}</div>
                  {order.failureReason && (
                    <div className="mt-0.5 text-[11px] text-rose-300">{order.failureReason}</div>
                  )}
                  {order.latestOutput && (
                    <div className="mt-1 line-clamp-3 whitespace-pre-wrap rounded bg-slate-900 p-1.5 text-[11px] text-slate-300">
                      {order.latestOutput}
                    </div>
                  )}

                  {/* Status-based action buttons */}
                  <div className="mt-2 flex flex-wrap gap-1.5">
                    {order.status === 'pending_delivery' && (
                      <button
                        type="button"
                        disabled={orderSubmitting}
                        onClick={() => void handleWorkOrderAction(order.id, 'cancel')}
                        className="rounded bg-slate-700 px-2 py-0.5 text-[11px] text-slate-200 hover:bg-slate-600 cursor-pointer"
                      >
                        배달 취소
                      </button>
                    )}
                    {(order.status === 'interrupted' || order.status === 'failed') && (
                      <button
                        type="button"
                        disabled={orderSubmitting}
                        onClick={() => void handleWorkOrderAction(order.id, 'restart')}
                        className="rounded bg-amber-500 px-2 py-0.5 text-[11px] font-semibold text-slate-950 hover:bg-amber-400 cursor-pointer"
                      >
                        재시작 (타 AI 인계)
                      </button>
                    )}
                    {order.status === 'pending_approval' && (
                      <>
                        <button
                          type="button"
                          disabled={orderSubmitting}
                          onClick={() => void handleWorkOrderAction(order.id, 'approve')}
                          className="flex items-center gap-1 rounded bg-emerald-600 px-2 py-0.5 text-[11px] text-white hover:bg-emerald-500 cursor-pointer"
                        >
                          <Check className="h-3 w-3" /> 승인 (업무 저장)
                        </button>
                        <button
                          type="button"
                          disabled={orderSubmitting}
                          onClick={() => {
                            setRevisingOrderId(revisingOrderId === order.id ? null : order.id);
                            setRevisionText('');
                            setSelectedReviewers([]);
                          }}
                          className="rounded bg-violet-600 px-2 py-0.5 text-[11px] text-white hover:bg-violet-500 cursor-pointer"
                        >
                          수정 · 교차 검증
                        </button>
                      </>
                    )}
                  </div>

                  {/* Cross-Review Selection Panel */}
                  {revisingOrderId === order.id && (
                    <div className="mt-2 space-y-1.5 rounded border border-violet-500/40 bg-slate-900 p-2 text-[11px]">
                      <textarea
                        rows={2}
                        value={revisionText}
                        onChange={(e) => setRevisionText(e.target.value)}
                        placeholder="추가 수정 요청 내용..."
                        className="w-full resize-none rounded border border-slate-700 bg-slate-950 px-2 py-1 text-slate-100"
                      />
                      <div className="text-[10px] text-slate-400">
                        검증 AI 선택 (클릭 순서대로 1~4명 순차 실행):
                      </div>
                      <div className="flex flex-wrap gap-1">
                        {CROSS_REVIEW_OPTIONS.map((opt) => {
                          const idx = selectedReviewers.indexOf(opt.id);
                          return (
                            <button
                              key={opt.id}
                              type="button"
                              onClick={() => toggleReviewerOrder(opt.id)}
                              className={`rounded px-2 py-0.5 text-[10px] font-semibold cursor-pointer ${
                                idx >= 0
                                  ? 'bg-violet-500 text-white'
                                  : 'border border-slate-700 bg-slate-950 text-slate-300'
                              }`}
                            >
                              {idx >= 0 ? `${idx + 1}. ` : ''}
                              {opt.label}
                            </button>
                          );
                        })}
                      </div>
                      <button
                        type="button"
                        disabled={orderSubmitting || !revisionText.trim() || selectedReviewers.length === 0}
                        onClick={() => void handleSubmitCrossReview(order.id)}
                        className="w-full rounded bg-violet-500 px-2 py-1 font-semibold text-white hover:bg-violet-400 disabled:opacity-50 cursor-pointer"
                      >
                        선택 순서대로 교차 검증 시작
                      </button>
                    </div>
                  )}
                </div>
              ))}

              {/* Internal Dot Delivery / Collection Log */}
              {mailbox.length > 0 && (
                <div className="pt-2 border-t border-slate-800 space-y-1.5">
                  <div className="text-[10px] font-semibold text-slate-400">Dot 배달 · 수거 기록</div>
                  {mailbox.slice(0, 15).map((mail) => (
                    <div
                      key={mail.id}
                      className="rounded-lg border border-slate-800 bg-slate-950/70 p-2"
                    >
                      <div className="flex items-center justify-between text-[10px] text-slate-400">
                        <span>
                          {mail.from} → {mail.to}
                        </span>
                        <span className="rounded bg-slate-800 px-1.5 py-0.5 text-cyan-300">
                          {mail.status}
                        </span>
                      </div>
                      <div className="mt-0.5 font-medium text-slate-200">{mail.subject}</div>
                    </div>
                  ))}
                </div>
              )}

              {workOrders.length === 0 && mailbox.length === 0 && (
                <p className="py-6 text-center text-slate-400">등록된 업무 지시서가 없습니다.</p>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
});
