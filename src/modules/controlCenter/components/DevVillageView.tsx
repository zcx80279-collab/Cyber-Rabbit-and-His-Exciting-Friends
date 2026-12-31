import { memo, useCallback, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { Check, CheckCircle2, Mail, RefreshCw, RotateCcw, Send, Trash2, X } from 'lucide-react';
import { getGeminiApiKey } from '../../../utils/geminiApiKeyStorage.ts';
import type {
  AIAgentConfig,
  AIServiceId,
  CommonAIMessage,
  TaskRecord,
} from '../types/controlCenter.ts';
import {
  findReportTask,
  isAwaitingPlanApproval,
  MailReportActions,
  type MailReportActionHandlers,
} from './MailReportActions.tsx';
import {
  PixelOfficeLayer,
  type OfficeCharacterId,
  type PixelCharacterItem,
  type VillagePhase,
} from './VillageSprite.tsx';
import { EmployeeProfileBook, type ProfileBookSubject } from './EmployeeProfileBook.tsx';
import { EMPLOYEE_PROFILES } from './employeeProfiles.ts';
import { ReportGeneratedImages } from './ReportGeneratedImages.tsx';
import { ProposalTab } from './ProposalTab.tsx';
import { boardItems, type BoardCategory } from '../engine/boardItems.ts';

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
  workOrderId?: string;
  dedupeKey?: string;
}

interface DevVillageViewProps extends Partial<MailReportActionHandlers> {
  /** 결과물로 저장된 업무는 보드에서 뺍니다. */
  archivedTaskIds?: ReadonlySet<string>;
  /** 화면 업무의 승인 대기 */
  boardAlert?: boolean;
  onOpenBoard: () => void;
  renderComposer: (done: () => void) => ReactNode;
  onPostProposal: (title: string, body: string, category: BoardCategory) => Promise<boolean>;
  tasks?: TaskRecord[];
  agents: AIAgentConfig[];
  messages?: CommonAIMessage[];
  isRunning?: boolean;
  uiNotice?: string | null;
  onDispatchToAgent: (agentId: AIServiceId, text: string) => void;
}

// 픽셀 사무실에 등장하는 직원. 자리 배치는 VillageSprite.tsx의 DESK_SPOTS/REST_SPOTS가 담당한다.
const CHARACTER_IDS: AIServiceId[] = ['tosuni', 'gemini', 'claude', 'antigravity', 'gemini_work', 'gpt'];

function getAgentStatus(
  agent: AIAgentConfig,
  runtime?: DevVillageRuntimeState
): { label: string; tone: string; working: boolean } {
  if (agent.connectionStatus !== '연결됨') {
    return { label: '휴식 중 (미연결)', tone: 'bg-slate-700/90 text-slate-200', working: false };
  }
  const phase = runtime?.workPhase ?? 'idle';
  if (phase === 'working') return { label: '작업 중', tone: 'bg-emerald-600/90 text-white', working: true };
  if (phase === 'awaiting_ack') return { label: '확인 필요', tone: 'bg-amber-500/95 text-slate-950', working: false };
  if (phase === 'error') return { label: '오류 확인', tone: 'bg-rose-600/90 text-white', working: false };
  return { label: '대기 중', tone: 'bg-sky-600/90 text-white', working: false };
}

export const DevVillageView = memo(function DevVillageView({
  agents,
  messages = [],
  isRunning = false,
  uiNotice = null,
  onDispatchToAgent,
  tasks = [],
  onRestartTask,
  onAttachFiles,
  onSubmitWorkConfirmation,
  onRunIndependentReview,
  onResolveReviewDecision,
  onForwardToTosuni,
  onCompleteTask,
  archivedTaskIds,
  boardAlert,
  onOpenBoard,
  renderComposer,
  onPostProposal,
}: DevVillageViewProps) {
  const [selectedAgentId, setSelectedAgentId] = useState<AIServiceId | null>(null);
  const [commandInput, setCommandInput] = useState('');
  const [profileAgentId, setProfileAgentId] = useState<OfficeCharacterId | null>(null);
  const [runtimeStates, setRuntimeStates] = useState<Record<string, DevVillageRuntimeState>>({});
  const [mailbox, setMailbox] = useState<DevVillageMailItem[]>([]);
  const [proposals, setProposals] = useState<Array<{ id: string; posted?: unknown }>>([]);
  const [workOrders, setWorkOrders] = useState<Array<{
    id: string;
    title: string;
    instruction: string;
    currentAssignee: AIServiceId | null;
    status: string;
    latestOutput?: string;
    failureReason?: string;
    pendingPermission?: { reason: string; requestedAction?: string; requestedAt: string };
    reviewQueue?: Array<{ order: number; assignedAi: AIServiceId; replacedByAi?: AIServiceId; status: string }>;
    handoffRecords?: Array<{ fromAi: AIServiceId; toAi: AIServiceId; reason: string }>;
    savedToArchive?: boolean;
  }>>([]);
  const [isMailboxOpen, setIsMailboxOpen] = useState(false);
  const [mailTab, setMailTab] = useState<'letters' | 'proposals' | 'order'>('letters');
  // Background natural aspect ratio (1600x900 pixel office); refined from the loaded image.
  const [bgAspect, setBgAspect] = useState(1600 / 900);
  const canvasRef = useRef<HTMLDivElement>(null);
  const [stageSize, setStageSize] = useState({ width: 0, height: 0 });
  useLayoutEffect(() => {
    const el = canvasRef.current;
    if (!el) return;
    const measure = () => {
      const { width, height } = el.getBoundingClientRect();
      if (width <= 0 || height <= 0) return;
      // object-fit: contain — the largest rect with the image's ratio that fits.
      const w = Math.min(width, height * bgAspect);
      const next = { width: Math.floor(w), height: Math.floor(w / bgAspect) };
      setStageSize((prev) =>
        prev.width === next.width && prev.height === next.height ? prev : next,
      );
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    window.addEventListener('resize', measure);
    return () => {
      ro.disconnect();
      window.removeEventListener('resize', measure);
    };
  }, [bgAspect]);
  const [openedMail, setOpenedMail] = useState<DevVillageMailItem | null>(null);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [orderSubmitting, setOrderSubmitting] = useState(false);
  const [revisingOrderId, setRevisingOrderId] = useState<string | null>(null);
  const [revisionText, setRevisionText] = useState('');
  const [selectedReviewers, setSelectedReviewers] = useState<AIServiceId[]>([]);
  const [mailboxNotice, setMailboxNotice] = useState<string | null>(null);

  const WORK_STATUS_LABEL: Record<string, string> = {
    pending_delivery: '배달 대기',
    in_progress: '작업 중',
    interrupted: '작업 중단',
    failed: '작업 실패',
    restarting: '재시작 및 인계 중',
    pending_permission: '권한 승인 대기',
    pending_approval: '승인 대기',
    revising: '수정 중',
    cross_reviewing: '교차 검증 중',
    approved: '최종 승인 · 종료',
  };

  const CROSS_REVIEW_OPTIONS: Array<{ id: AIServiceId; label: string }> = [
    { id: 'gpt', label: 'GPT' },
    { id: 'gemini_work', label: '제미나이 워크' },
    { id: 'antigravity', label: 'Antigravity' },
    { id: 'claude', label: 'Claude Code' },
  ];

  const refreshInFlightRef = useRef(false);
  const refreshVillage = useCallback(async () => {
    if (refreshInFlightRef.current) return;
    refreshInFlightRef.current = true;
    setIsRefreshing(true);
    try {
      const geminiKey = getGeminiApiKey();
      const headers = geminiKey ? { 'x-gemini-api-key': geminiKey } : undefined;
      const [statusRes, mailRes, ordersRes, proposalsRes] = await Promise.all([
        fetch('/api/control-center/connectors/status', { credentials: 'same-origin', headers }),
        fetch('/api/control-center/mailbox', { credentials: 'same-origin' }),
        fetch('/api/control-center/work-orders', { credentials: 'same-origin' }),
        fetch('/api/control-center/proposals', { credentials: 'same-origin' }),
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
      if (proposalsRes.ok) {
        const data = await proposalsRes.json();
        if (Array.isArray(data?.proposals)) {
          setProposals(data.proposals);
        }
      }
    } catch {
      // Offline / preview safe
    } finally {
      refreshInFlightRef.current = false;
      setIsRefreshing(false);
    }
  }, []);

  // Initial load + immediate refresh when execution finishes or notice/messages update
  useEffect(() => {
    void refreshVillage();
  }, [refreshVillage, isRunning, uiNotice]);

  // 업무 지시서 접수 시 즉시 우체통 갱신
  useEffect(() => {
    const onUpdated = () => void refreshVillage();
    window.addEventListener('cc-mailbox-updated', onUpdated);
    return () => window.removeEventListener('cc-mailbox-updated', onUpdated);
  }, [refreshVillage]);

  // 폴링은 타이머 하나로 통합한다. 간격은 작업 중 2초 > 우체통 열림 3초 > 기본 5초.
  // 휴대폰 등 다른 기기에서 만든 지시서도 보이도록 화면이 보이는 동안 갱신하고,
  // 다시 보이게 되면 즉시 한 번 갱신한다.
  useEffect(() => {
    const intervalMs = isRunning ? 2000 : isMailboxOpen ? 3000 : 5000;
    const timer = window.setInterval(() => {
      if (document.visibilityState === 'visible') void refreshVillage();
    }, intervalMs);
    const onVisible = () => {
      if (document.visibilityState === 'visible') void refreshVillage();
    };
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [isRunning, isMailboxOpen, refreshVillage]);

  // 열어 둔 편지는 열 때의 복사본이라 굳어 버리므로, 우체통이 갱신되면 최신 내용으로 바꿔 준다.
  useEffect(() => {
    setOpenedMail((current) => {
      if (!current) return current;
      const fresh = mailbox.find((m) => m.id === current.id);
      if (!fresh) return current;
      return fresh.status === current.status && fresh.body === current.body
        ? current
        : fresh;
    });
  }, [mailbox]);

  const letters = mailbox.filter((m) => m.kind === 'task_assign' || m.kind === 'result');
  const MAIL_STATUS_LABEL: Record<string, string> = {
    delivered: '배달 완료',
    pending_approval: '승인 대기',
    approved: '승인됨',
    rejected: '반려',
    acked: '수신 확인 · 저장',
  };
  const pendingCount = mailbox.filter((m) => m.status === 'pending_approval').length;
  const handleRestartMail = async (mail: DevVillageMailItem) => {
    if (!mail.workOrderId) {
      setMailboxNotice('재시작할 수 있는 작업 지시 ID가 없습니다.');
      return;
    }
    try {
      const res = await fetch(`/api/control-center/work-orders/${mail.workOrderId}/restart`, {
        method: 'POST',
      });
      const data = await res.json();
      if (res.ok && data.ok) {
        setMailboxNotice('작업을 다른 AI에게 인계하여 재시작했습니다.');
        setOpenedMail(null);
        await refreshVillage();
      } else {
        setMailboxNotice(data.error || '작업 재시작에 실패했습니다.');
      }
    } catch {
      setMailboxNotice('작업 재시작 요청 중 오류가 발생했습니다.');
    }
  };

  const handleCompleteMail = async (mail: DevVillageMailItem) => {
    try {
      if (mail.workOrderId) {
        await fetch(`/api/control-center/work-orders/${mail.workOrderId}/approve`, {
          method: 'POST',
        });
      }
      const res = await fetch(`/api/control-center/mailbox/${mail.id}/ack`, {
        method: 'POST',
      });
      const data = await res.json();
      if (res.ok && data.ok) {
        setMailboxNotice('업무를 완료 처리했습니다.');
        setOpenedMail(null);
        await refreshVillage();
      } else {
        setMailboxNotice(data.error || '완료 처리에 실패했습니다.');
      }
    } catch {
      setMailboxNotice('완료 처리 요청 중 오류가 발생했습니다.');
    }
  };

  const handleDeleteMail = async (mailId: string) => {
    try {
      const res = await fetch(`/api/control-center/mailbox/${mailId}`, {
        method: 'DELETE',
      });
      const data = await res.json();
      if (res.ok && data.ok) {
        if (openedMail?.id === mailId) {
          setOpenedMail(null);
        }
        setMailbox((prev) => prev.filter((m) => m.id !== mailId));
      } else {
        setMailboxNotice(data.error || '메시지 삭제에 실패했습니다.');
      }
    } catch {
      setMailboxNotice('메시지 삭제 요청 중 오류가 발생했습니다.');
    }
  };

  const boardList = boardItems(tasks, workOrders, archivedTaskIds);
  const boardNeedsAnswer = boardAlert || boardList.some((i) => i.needsAnswer);

  const openedReportTask = findReportTask(openedMail, tasks);
  const reportHandlers =
    onRestartTask && onAttachFiles && onSubmitWorkConfirmation && onRunIndependentReview && onResolveReviewDecision
      ? {
          onRestartTask,
          onAttachFiles,
          onSubmitWorkConfirmation,
          onRunIndependentReview,
          onResolveReviewDecision,
          onForwardToTosuni,
          onCompleteTask,
        }
      : null;
  const planApprovalPending = openedReportTask ? isAwaitingPlanApproval(openedReportTask) : false;

  const selectedAgent = agents.find((a) => a.id === selectedAgentId) ?? null;

  const selectedAgentRecentMessages = selectedAgent
    ? messages
        .filter((m) => m.fromId === selectedAgent.id || m.toId === selectedAgent.id)
        .slice(-3)
    : [];

  const hasPendingProposal = proposals.some((p) => !p.posted);

  // 프로필이 있는 직원은 책을 먼저 열고, 나머지는 지금처럼 지시 창을 엽니다.
  const openAgent = (id: OfficeCharacterId, isSelected: boolean) => {
    if (EMPLOYEE_PROFILES[id]) {
      setSelectedAgentId(null);
      setProfileAgentId(id);
    } else if (id !== 'muse') {
      setSelectedAgentId(isSelected ? null : id);
    }
  };
  const closeProfile = useCallback(() => setProfileAgentId(null), []);
  const profileAgent: ProfileBookSubject | undefined =
    profileAgentId === 'muse'
      ? {
          id: 'muse',
          name: '뮤즈',
          connectionStatus: '연결됨',
          workStatus: hasPendingProposal ? '업무 진행 중' : '근무 중',
          statusLabelOverride: hasPendingProposal ? '작업 중' : '대기 중',
        }
      : agents.find((a) => a.id === profileAgentId);
  const profile = profileAgentId ? EMPLOYEE_PROFILES[profileAgentId] : undefined;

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

  const handleGrantPermission = async (workOrderId: string) => {
    setMailboxNotice('관리자 권한을 허락했습니다. 중단된 작업을 재개합니다...');
    try {
      const res = await fetch(`/api/control-center/work-orders/${workOrderId}/permission/grant`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'same-origin',
      });
      const data = await res.json().catch(() => null);
      if (data?.ok) {
        setMailboxNotice(`권한 허락 후 작업이 재개되었습니다 (${WORK_STATUS_LABEL[data.order?.status] ?? data.order?.status}).`);
      } else {
        setMailboxNotice(data?.error || '권한 허락 처리 중 오류가 발생했습니다.');
      }
      await refreshVillage();
    } catch {
      setMailboxNotice('서버 통신 중 오류가 발생했습니다.');
    }
  };

  const handleDenyPermission = async (workOrderId: string) => {
    try {
      const res = await fetch(`/api/control-center/work-orders/${workOrderId}/permission/deny`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify({ reason: '관리자가 권한 요청을 거부했습니다.' }),
      });
      const data = await res.json().catch(() => null);
      if (data?.ok) {
        setMailboxNotice('권한 요청을 거부하여 작업을 중단했습니다.');
      } else {
        setMailboxNotice(data?.error || '권한 거부 처리 중 오류가 발생했습니다.');
      }
      await refreshVillage();
    } catch {
      setMailboxNotice('서버 통신 중 오류가 발생했습니다.');
    }
  };

  const handleWorkOrderAction = async (id: string, action: 'cancel' | 'restart' | 'approve') => {
    setOrderSubmitting(true);
    try {
      const res = await fetch(`/api/control-center/work-orders/${id}/${action}`, {
        method: 'POST',
        credentials: 'same-origin',
      });
      const data = await res.json().catch(() => null);
      setMailboxNotice(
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
      setMailboxNotice('요청 처리 중 오류가 발생했습니다.');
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
      const res = await fetch(`/api/control-center/work-orders/${id}/revise`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify({
          revisionRequest: revisionText.trim(),
          reviewers: selectedReviewers,
        }),
      });
      const data = await res.json().catch(() => null);
      setMailboxNotice(
        data?.ok
          ? '순차 교차 검증이 완료되어 승인 대기 상태로 등록되었습니다.'
          : data?.error || '교차 검증 중 중단/오류가 발생했습니다.'
      );
      setRevisingOrderId(null);
      setRevisionText('');
      setSelectedReviewers([]);
      await refreshVillage();
    } catch {
      setMailboxNotice('교차 검증 요청 중 오류가 발생했습니다.');
    } finally {
      setOrderSubmitting(false);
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
      <div
        ref={canvasRef}
        className="relative flex flex-1 items-center justify-center overflow-hidden bg-slate-950"
      >
        {/* Stage = the background image's actual rendered rect. Background, hotspots,
            name tags and status badges all position in this one coordinate system. */}
        <div
          className="relative shrink-0"
          style={{
            width: stageSize.width,
            height: stageSize.height,
            visibility: stageSize.width > 0 ? 'visible' : 'hidden',
          }}
        >
          <img
            src="/assets/dev-village/pixel-office.webp"
            alt=""
            draggable={false}
            onLoad={(e) => {
              const img = e.currentTarget;
              if (img.naturalWidth > 0 && img.naturalHeight > 0) {
                setBgAspect(img.naturalWidth / img.naturalHeight);
              }
            }}
            className="pointer-events-none absolute inset-0 h-full w-full select-none"
            style={{ imageRendering: 'pixelated' }}
          />
          <div className="absolute inset-0 bg-slate-950/15" />

          {/* Interactive Mailbox Hotspot (pink mailbox on the left) */}
          <button
            type="button"
            onClick={() => setIsMailboxOpen((v) => !v)}
            title="공용 우체통 열기"
            style={{ left: '0.5%', top: '52%', width: '9%', height: '26%' }}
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

          {/* 벽의 토끼 간판 = 업무 보드 */}
          <button
            type="button"
            onClick={onOpenBoard}
            title="업무 보드 열기"
            aria-label="업무 보드 열기"
            style={{ left: '4%', top: '24.5%', width: '13.5%', height: '17%' }}
            className="group absolute z-20 flex cursor-pointer items-end justify-center rounded-lg border border-transparent transition hover:border-cyan-300/80 hover:bg-cyan-400/15 focus:outline-none focus-visible:border-cyan-300"
          >
            <span
              className={`mb-0.5 rounded-full px-2 py-0.5 text-[10px] font-semibold ring-1 ${
                boardNeedsAnswer
                  ? 'animate-pulse bg-amber-400 text-slate-950 ring-amber-200'
                  : 'bg-slate-950/85 text-cyan-200 ring-cyan-400/50'
              }`}
            >
              업무 {boardList.length}{boardNeedsAnswer ? ' · 답 필요' : ''}
            </span>
          </button>

          {workOrders.some((o) => o.status === 'pending_permission') && (
            <div className="absolute left-1/2 top-3 z-40 w-[min(92%,460px)] -translate-x-1/2 space-y-2">
              {workOrders
                .filter((o) => o.status === 'pending_permission')
                .map((order) => (
                  <div
                    key={order.id}
                    className="rounded-xl border border-amber-400/70 bg-slate-950/92 p-3 text-xs text-slate-100 shadow-[0_10px_30px_rgba(245,158,11,0.35)] backdrop-blur-md"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-bold text-amber-300">
                        🔔 권한 승인 알람 ·{order.title}
                      </span>
                      <span className="rounded bg-amber-500/20 px-1.5 py-0.5 text-[10px] font-semibold text-amber-200">
                        {order.currentAssignee || '담당 AI'} 일시 정지
                      </span>
                    </div>
                    <p className="mt-1.5 text-[11px] leading-relaxed text-slate-200">
                      {order.pendingPermission?.reason || '관리자의 허락이 필요한 작업이 감지되어 승인될 때까지 멈춰 있습니다.'}
                    </p>
                    <div className="mt-2.5 flex items-center justify-end gap-2">
                      <button
                        type="button"
                        onClick={() => handleDenyPermission(order.id)}
                        className="rounded-lg border border-rose-400/50 bg-rose-500/20 px-3 py-1 text-[11px] font-semibold text-rose-200 transition hover:bg-rose-500/35"
                      >
                        거부
                      </button>
                      <button
                        type="button"
                        onClick={() => handleGrantPermission(order.id)}
                        className="rounded-lg border border-emerald-400/60 bg-emerald-500/25 px-3 py-1 text-[11px] font-semibold text-emerald-200 transition hover:bg-emerald-500/40"
                      >
                        허락
                      </button>
                    </div>
                  </div>
                ))}
            </div>
          )}

          {/* 캐릭터 층: 픽셀 사무실. 상태에 따라 자리로 걸어가 타이핑/독서한다 */}
          <PixelOfficeLayer
            items={[
              ...agents
                .filter((agent) => CHARACTER_IDS.includes(agent.id))
                .map((agent): PixelCharacterItem => {
                  const status = getAgentStatus(agent, runtimeStates[agent.id]);
                  const phase: VillagePhase =
                    agent.connectionStatus === '연결됨'
                      ? (runtimeStates[agent.id]?.workPhase ?? 'idle')
                      : 'idle';
                  return {
                    id: agent.id,
                    name: agent.name,
                    phase,
                    statusLabel: status.label,
                    statusTone: status.tone,
                  };
                }),
              {
                id: 'muse',
                name: '뮤즈',
                phase: hasPendingProposal ? 'working' : 'idle',
                statusLabel: hasPendingProposal ? '기획안 작업 중' : '대기 중',
                statusTone: hasPendingProposal ? 'bg-emerald-600/90 text-white' : 'bg-sky-600/90 text-white',
              },
            ]}
            onOpen={(id: OfficeCharacterId) => {
              openAgent(id, selectedAgentId === id);
            }}
          />
        </div>

        {profile && profileAgent && (
          <EmployeeProfileBook
            profile={profile}
            agent={profileAgent}
            agents={agents}
            isRunning={isRunning}
            onClose={closeProfile}
            onSendOrder={(text) => {
              if (profileAgent.id !== 'muse') onDispatchToAgent(profileAgent.id, text);
            }}
            onUseSkill={onDispatchToAgent}
          />
        )}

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

        {/* Mailbox Drawer */}
        {isMailboxOpen && (
          <div className="absolute bottom-3 right-3 top-3 z-30 flex w-[28rem] max-w-[calc(100%-1.5rem)] flex-col rounded-xl border border-amber-400/40 bg-slate-900/95 p-3 shadow-2xl">
            <div className="mb-2 flex items-center justify-between border-b border-slate-800 pb-2 text-xs">
              <span className="font-semibold text-amber-200">업무 우체통</span>
              <button
                type="button"
                onClick={() => setIsMailboxOpen(false)}
                className="text-slate-400 hover:text-white cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="mb-2 flex gap-1" role="tablist">
              {([['letters', '편지함'], ['proposals', '기획안'], ['order', '작업 지시서']] as const).map(([id, label]) => (
                <button
                  key={id}
                  type="button"
                  role="tab"
                  aria-selected={mailTab === id}
                  onClick={() => setMailTab(id)}
                  className={`flex-1 cursor-pointer rounded-md px-2 py-1 text-[11px] font-semibold ${mailTab === id ? 'bg-amber-500/25 text-amber-100' : 'text-slate-400 hover:text-white'}`}
                >
                  {label}
                </button>
              ))}
            </div>

            {mailTab === 'proposals' && <ProposalTab onPost={onPostProposal} />}
            {mailTab === 'order' && (
              <div className="min-h-0 flex-1 overflow-y-auto pr-1 text-xs">
                {renderComposer(() => setMailTab('letters'))}
              </div>
            )}

            {mailboxNotice && (
              <div className="mb-2 select-text rounded border border-cyan-500/30 bg-cyan-500/10 px-2 py-1 text-[11px] text-cyan-200">
                {mailboxNotice}
              </div>
            )}

            {mailTab === 'letters' && (
            <div className="flex-1 space-y-2 overflow-y-auto pr-1 text-xs">
              {/* 우체통: 업무 지시서 · 보고서만 보관 (관리는 업무 지시 패널에서) */}
              {letters.length > 0 ? (
                <div className="space-y-1.5">
                  <div className="text-[10px] font-semibold text-slate-400">
                    업무 지시서 · 보고서 보관함 ({letters.length})
                  </div>
                  {letters.map((mail) => (
                    <div
                      key={mail.id}
                      className="group relative flex items-stretch rounded-lg border border-slate-800 bg-slate-950/70 hover:border-amber-400/60"
                    >
                      <button
                        type="button"
                        onClick={() => setOpenedMail(mail)}
                        className="flex-1 cursor-pointer p-2 text-left"
                      >
                        <div className="flex items-center justify-between text-[10px] text-slate-400">
                          <span>
                            {mail.kind === 'task_assign' ? '📋 지시서' : '📨 보고서'} · {mail.from} → {mail.to}
                          </span>
                          <span className="rounded bg-slate-800 px-1.5 py-0.5 text-cyan-300">
                            {MAIL_STATUS_LABEL[mail.status] ?? mail.status}
                          </span>
                        </div>
                        <div className="mt-0.5 font-medium text-slate-200">{mail.subject}</div>
                        <div className="mt-0.5 text-[10px] text-slate-500">
                          {new Date(mail.createdAt).toLocaleString()}
                        </div>
                      </button>
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          void handleDeleteMail(mail.id);
                        }}
                        title="메시지 삭제"
                        aria-label="메시지 삭제"
                        className="flex items-center justify-center px-2 text-slate-500 hover:text-rose-400 cursor-pointer"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  ))}
                </div>
              ) : (
                <p className="py-6 text-center text-slate-400">배달된 업무 지시서가 없습니다.</p>
              )}
            </div>
            )}
          </div>
        )}

        {openedMail && (
          <div
            className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-sm"
            role="dialog"
            aria-modal="true"
            aria-label="우체통 문서 보기"
            onClick={() => setOpenedMail(null)}
          >
            <div
              className="flex max-h-[85vh] w-full max-w-3xl flex-col overflow-hidden rounded-xl border border-amber-400/45 bg-slate-900 shadow-2xl"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="flex items-center justify-between border-b border-slate-800 px-4 py-3">
                <div className="min-w-0">
                  <div className="text-[11px] text-slate-400">
                    {openedMail.kind === 'task_assign' ? '업무 지시서' : '업무 보고서'} · {openedMail.from} → {openedMail.to} ·{' '}
                    {new Date(openedMail.createdAt).toLocaleString()}
                  </div>
                  <div className="truncate text-sm font-bold text-amber-100">{openedMail.subject}</div>
                </div>
                <button
                  type="button"
                  onClick={() => setOpenedMail(null)}
                  className="cursor-pointer text-slate-400 hover:text-white"
                  aria-label="닫기"
                >
                  <X className="h-5 w-5" />
                </button>
              </div>
              <div className="flex-1 select-text overflow-y-auto whitespace-pre-wrap break-words px-4 py-3 text-sm leading-relaxed text-slate-200">
                {openedMail.body || '(내용 없음)'}
                <ReportGeneratedImages
                  reportText={openedMail.body || ''}
                  taskId={openedMail.workOrderId}
                />
              </div>
              {openedReportTask && reportHandlers && (
                <MailReportActions
                  key={openedMail.id}
                  task={openedReportTask}
                  agents={agents}
                  {...reportHandlers}
                />
              )}
              <div className="flex items-center justify-end gap-2 border-t border-slate-800 px-4 py-2.5">
                {openedMail.workOrderId &&
                  (openedMail.subject.startsWith('[작업 실패]') || openedMail.subject.startsWith('[작업 중단]')) && (
                    <button
                      type="button"
                      onClick={() => void handleRestartMail(openedMail)}
                      className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg bg-amber-500/20 px-3 py-1.5 text-xs font-semibold text-amber-200 ring-1 ring-amber-400/40 hover:bg-amber-500/30"
                    >
                      <RotateCcw className="h-3.5 w-3.5" />
                      <span>재시작</span>
                    </button>
                  )}
                {openedMail.status !== 'acked' && !planApprovalPending && (
                  <button
                    type="button"
                    onClick={() => void handleCompleteMail(openedMail)}
                    className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg bg-emerald-500/20 px-3 py-1.5 text-xs font-semibold text-emerald-200 ring-1 ring-emerald-400/40 hover:bg-emerald-500/30"
                  >
                    <CheckCircle2 className="h-3.5 w-3.5" />
                    <span>완료</span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => void handleDeleteMail(openedMail.id)}
                  className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg bg-rose-500/15 px-3 py-1.5 text-xs font-semibold text-rose-200 ring-1 ring-rose-400/35 hover:bg-rose-500/25"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                  <span>삭제</span>
                </button>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
});
