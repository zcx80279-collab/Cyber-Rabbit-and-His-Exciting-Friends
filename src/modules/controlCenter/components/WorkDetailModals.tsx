import { memo, useEffect, useMemo, useState } from 'react';
import {
  ArrowRightLeft,
  BookOpen,
  CheckCircle2,
  ClipboardList,
  FileCode2,
  FolderArchive,
  Link2,
  Paperclip,
  Plus,
  RotateCcw,
  SearchCheck,
  Send,
  ShieldAlert,
  ShieldCheck,
  Trash2,
  X,
  XCircle,
} from 'lucide-react';
import { readFileAsAttachment } from '../engine/attachmentHelper.ts';
import { IndependentReviewPanel } from './IndependentReviewPanel.tsx';
import { isAwaitingPermissionApproval } from './MailReportActions.tsx';
import {
  deriveTaskTitle,
  isOpenWorkOrderStatus,
} from '../engine/chatModePolicy.ts';
import {
  resolveCommandAuthority,
} from '../engine/governancePolicy.ts';
import type {
  AIAgentConfig,
  AIServiceId,
  ChatAttachment,
  HandoffRecord,
  ReferenceDocumentFormat,
  ReferenceProject,
  SavedDeliverable,
  TaskRecord,
  TaskStatus,
  WorkLogEntry,
} from '../types/controlCenter.ts';
import {
  getTaskStatusBarMeta,
  getTaskStatusMeta,
} from './controlCenterAssets.ts';

export function formatDateTimeCompact(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  const hh = String(date.getHours()).padStart(2, '0');
  const mm = String(date.getMinutes()).padStart(2, '0');
  return `${y}.${m}.${d} ${hh}:${mm}`;
}

export function formatAgentNames(
  agentIds: ReadonlyArray<AIServiceId> | undefined,
  agents: ReadonlyArray<AIAgentConfig>,
  fallbackId?: AIServiceId
): string {
  const ids =
    agentIds && agentIds.length > 0
      ? agentIds
      : fallbackId
        ? [fallbackId]
        : [];
  if (ids.length === 0) return '미지정';
  const nameMap = new Map(agents.map((a) => [a.id, `${a.name} ${a.rank}`]));
  return ids.map((id) => nameMap.get(id) ?? id.toUpperCase()).join(', ');
}

function parseListInput(raw: string): string[] {
  return raw
    .split(/[\n,]/)
    .map((item) => item.trim())
    .filter((item) => item.length > 0);
}


export interface WorkOrderDetailModalProps {
  task: TaskRecord | null;
  agents: AIAgentConfig[];
  workLogs: WorkLogEntry[];
  handoffRecords: HandoffRecord[];
  isLinked: boolean;
  onClose: () => void;
  onLinkTaskForFollowUp: (taskId: string) => void;
  onUpdateTaskStatus: (taskId: string, nextStatus: TaskStatus) => void;
  onAddWorkLog: (params: {
    taskId: string;
    agentIds?: AIServiceId[];
    receivedInstruction?: string;
    workSummary: string;
    modifiedFiles: string[];
    testVerificationResult: string;
    unresolvedErrors: string;
    handoffNoteForNextAgent: string;
    artifactPath: string;
    sourceVersion?: string;
  }) => void;
  onAddHandoffRecord: (params: {
    taskId: string;
    fromAgentId: AIServiceId | 'USER';
    toAgentId?: AIServiceId;
    orderedBy?: AIServiceId | 'USER';
    reason?: string;
    workLogId?: string;
    acknowledgedByNextAgent?: boolean;
    summary: string;
    nextAction: string;
    artifactPath?: string;
    markHandoffWaiting?: boolean;
  }) => void;
  onCompleteAndArchiveTask: (params: {
    taskId: string;
    finalReport?: string;
    artifactReferences?: string[];
  }) => void;
  onSignAndArchiveTask?: (params: {
    taskId: string;
    finalReport?: string;
    artifactReferences?: string[];
    projectId?: string;
    format?: ReferenceDocumentFormat;
  }) => void;
  onDiscardTask?: (taskId: string) => void;
  onRequestDeleteTask?: (task: TaskRecord) => void;
  onRestartTask?: (params: {
    taskId: string;
    nextAgentId?: AIServiceId;
    additionalInstruction?: string;
    attachments?: ChatAttachment[];
  }) => Promise<{ ok: boolean; error?: string; queued?: boolean }>;
  onAttachFilesToTask?: (params: {
    taskId: string;
    attachments: ChatAttachment[];
    note?: string;
  }) => Promise<{ ok: boolean; error?: string }>;
  onSubmitWorkConfirmation?: (params: {
    taskId: string;
    note?: string;
    attachments?: ChatAttachment[];
    permissionGranted?: boolean;
    resumeAfter?: boolean;
    nextAgentId?: AIServiceId;
  }) => Promise<{ ok: boolean; error?: string }>;
  onRunIndependentReview?: (taskId: string) => Promise<{
    ok: boolean;
    error?: string;
    review?: {
      reviewerId: AIServiceId;
      reviewerSelectionReason: string;
      reviewerChangedFromDefault: boolean;
      needsFollowUp: boolean;
    };
  }>;
  onResolveReviewDecision?: (params: {
    taskId: string;
    reviewId: string;
    decision: 'PROCEED_FOLLOWUP' | 'MODIFY_REVISION' | 'CLOSE_WITHOUT_FOLLOWUP';
    modifiedInstruction?: string;
  }) => Promise<{ ok: boolean; error?: string }>;
  onForwardToTosuni?: (taskId: string) => Promise<{ ok: boolean; error?: string }>;
  referenceProjects?: ReferenceProject[];
  defaultReportProjectId?: string | null;
  referenceStorageDir?: string | null;
  referenceReportFormat?: ReferenceDocumentFormat;
}

type DetailTab = 'overview' | 'worklog' | 'handoff' | 'complete';

export const WorkOrderDetailModal = memo(function WorkOrderDetailModal({
  task,
  agents,
  workLogs,
  handoffRecords,
  isLinked,
  onClose,
  onLinkTaskForFollowUp,
  onUpdateTaskStatus,
  onAddWorkLog,
  onAddHandoffRecord,
  onCompleteAndArchiveTask,
  onSignAndArchiveTask,
  onDiscardTask,
  onRequestDeleteTask,
  onRestartTask,
  onAttachFilesToTask,
  onSubmitWorkConfirmation,
  onRunIndependentReview,
  onResolveReviewDecision,
  onForwardToTosuni,
  referenceProjects = [],
  defaultReportProjectId = null,
  referenceStorageDir = null,
  referenceReportFormat = 'md',
}: WorkOrderDetailModalProps) {
  const [activeTab, setActiveTab] = useState<DetailTab>('overview');

  // Work log form state (10 required fields per Section 7; honest empty defaults)
  const [logAgentIds, setLogAgentIds] = useState<AIServiceId[]>([]);
  const [receivedInstruction, setReceivedInstruction] = useState('');
  const [workSummary, setWorkSummary] = useState('');
  const [modifiedFilesText, setModifiedFilesText] = useState('');
  const [testVerificationResult, setTestVerificationResult] = useState('');
  const [unresolvedErrors, setUnresolvedErrors] = useState('');
  const [handoffNoteForNextAgent, setHandoffNoteForNextAgent] = useState('');
  const [logArtifactPath, setLogArtifactPath] = useState('');
  const [logSourceVersion, setLogSourceVersion] = useState('');

  // Handoff record form state (7-step procedure)
  const [handoffFrom, setHandoffFrom] = useState<AIServiceId | 'USER'>('USER');
  const [handoffTo, setHandoffTo] = useState<AIServiceId | ''>('');
  const [handoffOrderedBy, setHandoffOrderedBy] = useState<
    AIServiceId | 'USER'
  >('USER');
  const [handoffReason, setHandoffReason] = useState('');
  const [handoffWorkLogId, setHandoffWorkLogId] = useState('');
  const [handoffAcknowledged, setHandoffAcknowledged] = useState(false);
  const [handoffSummary, setHandoffSummary] = useState('');
  const [handoffNextAction, setHandoffNextAction] = useState('');
  const [handoffArtifactPath, setHandoffArtifactPath] = useState('');
  const [markHandoffWaiting, setMarkHandoffWaiting] = useState(true);

  // Completion / archive form state
  const [finalReportText, setFinalReportText] = useState('');
  const [completeArtifactsText, setCompleteArtifactsText] = useState('');
  const [reportProjectId, setReportProjectId] = useState<string>('');
  const [reportFormat, setReportFormat] = useState<ReferenceDocumentFormat>(
    referenceReportFormat
  );
  const [actionFeedback, setActionFeedback] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);

  // Restart & Attachment & Work Confirmation state
  const [restartAgentId, setRestartAgentId] = useState<AIServiceId | ''>('');
  const [restartInstruction, setRestartInstruction] = useState('');
  const [isRestarting, setIsRestarting] = useState(false);

  const [pendingAttachments, setPendingAttachments] = useState<ChatAttachment[]>([]);
  const [attachmentNote, setAttachmentNote] = useState('');
  const [isAttaching, setIsAttaching] = useState(false);

  const [confirmNote, setConfirmNote] = useState('');
  const [confirmPermissionGranted, setConfirmPermissionGranted] = useState(false);
  const [confirmAttachments, setConfirmAttachments] = useState<ChatAttachment[]>([]);
  const [isSubmittingConfirm, setIsSubmittingConfirm] = useState(false);

  const [isRunningReview, setIsRunningReview] = useState(false);
  const [isForwardingToTosuni, setIsForwardingToTosuni] = useState(false);
  const [reviewModifyNote, setReviewModifyNote] = useState('');
  const [isResolvingReview, setIsResolvingReview] = useState(false);

  const triggerForwardToTosuni = async () => {
    if (!onForwardToTosuni || !task) return;
    setIsForwardingToTosuni(true);
    setActionError(null);
    try {
      const res = await onForwardToTosuni(task.id);
      if (!res.ok) {
        setActionError(res.error ?? '강제 커밋·워크 실행에 실패했습니다.');
      } else {
        setActionFeedback('강제 커밋·워크 명령을 완료했습니다.');
      }
    } finally {
      setIsForwardingToTosuni(false);
    }
  };

  const triggerIndependentReview = async () => {
    if (!onRunIndependentReview || !task) return;
    setIsRunningReview(true);
    setActionError(null);
    try {
      const res = await onRunIndependentReview(task.id);
      if (!res.ok) {
        setActionError(res.error ?? '독립 검수 실행에 실패했습니다.');
      } else if (res.review) {
        setActionFeedback(
          res.review.reviewerChangedFromDefault
            ? `검수 완료 (${res.review.reviewerSelectionReason})`
            : `독립 검수가 완료되었습니다. (담당: ${res.review.reviewerId})`
        );
      }
    } finally {
      setIsRunningReview(false);
    }
  };

  useEffect(() => {
    if (!task) return;
    setActiveTab('overview');
    setActionFeedback(null);
    setActionError(null);
    setRestartInstruction('');
    setPendingAttachments([]);
    setAttachmentNote('');
    setConfirmNote('');
    setConfirmPermissionGranted(false);
    setConfirmAttachments([]);
    const defaultAgents: AIServiceId[] =
      task.assignedAgentIds && task.assignedAgentIds.length > 0
        ? task.assignedAgentIds
        : task.targetAiId
          ? [task.targetAiId]
          : [task.centralLeadAtCreation];
    setRestartAgentId(defaultAgents[0] ?? '');
    setLogAgentIds(defaultAgents);
    setReceivedInstruction(task.commandText);
    setHandoffFrom(defaultAgents[0] ?? 'USER');
    setHandoffTo('');
    setHandoffOrderedBy('USER');
    setHandoffReason('');
    setHandoffWorkLogId('');
    setHandoffAcknowledged(false);
    setWorkSummary('');
    setModifiedFilesText('');
    setTestVerificationResult('');
    setUnresolvedErrors('');
    setHandoffNoteForNextAgent('');
    setLogArtifactPath('');
    setLogSourceVersion('');
    setHandoffSummary('');
    setHandoffNextAction('');
    setHandoffArtifactPath('');
    setMarkHandoffWaiting(true);
    setFinalReportText(
      task.finalReport ?? task.latestOutput ?? ''
    );
    setCompleteArtifactsText((task.artifactReferences ?? []).join('\n'));
    setReportProjectId(
      task.projectId ??
        defaultReportProjectId ??
        referenceProjects[0]?.id ??
        ''
    );
    setReportFormat(referenceReportFormat);
  }, [task?.id]);

  useEffect(() => {
    if (!task) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [task, onClose]);

  const taskWorkLogs = useMemo(
    () => (task ? workLogs.filter((w) => w.taskId === task.id) : []),
    [task, workLogs]
  );

  const taskHandoffs = useMemo(
    () => (task ? handoffRecords.filter((h) => h.taskId === task.id) : []),
    [task, handoffRecords]
  );

  const commandAuthorityAgents = useMemo(
    () => agents.filter((a) => resolveCommandAuthority(a)),
    [agents]
  );

  if (!task) return null;

  const taskTitle = task.title ?? deriveTaskTitle(task.commandText);
  const statusMeta = getTaskStatusMeta(task.status);
  const assignedLabel = formatAgentNames(
    task.assignedAgentIds,
    agents,
    task.targetAiId ?? task.centralLeadAtCreation
  );
  const canLinkFollowUp = isOpenWorkOrderStatus(task.status);

  const toggleLogAgent = (agentId: AIServiceId) => {
    setLogAgentIds((prev) =>
      prev.includes(agentId)
        ? prev.filter((id) => id !== agentId)
        : [...prev, agentId]
    );
  };

  const handleSaveWorkLog = (e: React.FormEvent) => {
    e.preventDefault();
    if (!workSummary.trim()) return;
    onAddWorkLog({
      taskId: task.id,
      agentIds: logAgentIds.length > 0 ? logAgentIds : undefined,
      receivedInstruction: receivedInstruction.trim() || task.commandText,
      workSummary: workSummary.trim(),
      modifiedFiles: parseListInput(modifiedFilesText),
      testVerificationResult: testVerificationResult.trim(),
      unresolvedErrors: unresolvedErrors.trim(),
      handoffNoteForNextAgent: handoffNoteForNextAgent.trim(),
      artifactPath: logArtifactPath.trim(),
      sourceVersion: logSourceVersion.trim() || undefined,
    });
    setWorkSummary('');
    setModifiedFilesText('');
    setTestVerificationResult('');
    setUnresolvedErrors('');
    setHandoffNoteForNextAgent('');
    setLogArtifactPath('');
    setLogSourceVersion('');
    setActionFeedback('작업일지(10개 필수 항목)가 이 업무에 저장되었습니다.');
  };

  const handleSaveHandoff = (e: React.FormEvent) => {
    e.preventDefault();
    if (!handoffSummary.trim() && !handoffNextAction.trim()) return;
    onAddHandoffRecord({
      taskId: task.id,
      fromAgentId: handoffFrom,
      toAgentId: handoffTo || undefined,
      orderedBy: handoffOrderedBy,
      reason: handoffReason.trim() || undefined,
      workLogId: handoffWorkLogId || undefined,
      acknowledgedByNextAgent: handoffAcknowledged,
      summary: handoffSummary.trim(),
      nextAction: handoffNextAction.trim(),
      artifactPath: handoffArtifactPath.trim() || undefined,
      markHandoffWaiting,
    });
    setHandoffReason('');
    setHandoffWorkLogId('');
    setHandoffAcknowledged(false);
    setHandoffSummary('');
    setHandoffNextAction('');
    setHandoffArtifactPath('');
    setActionFeedback(
      markHandoffWaiting
        ? '인수인계 기록을 저장하고 상태를 [인수인계 대기]로 전환했습니다.'
        : '인수인계 기록을 저장했습니다.'
    );
  };

  const handleCompleteSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const payload = {
      taskId: task.id,
      finalReport: finalReportText.trim() || undefined,
      artifactReferences: parseListInput(completeArtifactsText),
      projectId: reportProjectId || undefined,
      format: reportFormat,
    };
    if (onSignAndArchiveTask) {
      onSignAndArchiveTask(payload);
      onClose();
      return;
    }
    onCompleteAndArchiveTask(payload);
    setActionFeedback(
      '업무를 [완료] 확정하고 [업무 저장] 패널에 1건의 묶음 기록으로 저장했습니다.'
    );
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
        aria-label={`업무 상세: ${taskTitle}`}
        className="flex max-h-[86vh] w-full max-w-3xl flex-col overflow-hidden rounded-xl border border-purple-400/45 bg-[#140f26] text-[#ede9fe] shadow-[0_12px_40px_rgba(0,0,0,0.65)]"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-start justify-between gap-3 border-b border-purple-400/25 bg-[#1c1535] px-4 py-3 shrink-0">
          <div className="min-w-0 space-y-1">
            <div className="flex flex-wrap items-center gap-2">
              <ClipboardList className="h-4 w-4 shrink-0 text-purple-300" />
              <h3 className="truncate text-sm font-bold text-purple-50">
                {taskTitle}
              </h3>
              <span
                className={`rounded border px-1.5 py-0.5 text-[10px] font-semibold whitespace-nowrap ${statusMeta.badge}`}
              >
                {statusMeta.label}
              </span>
            </div>
            <div className="flex flex-wrap gap-x-3 gap-y-0.5 text-[11px] text-slate-300">
              <span>담당: {assignedLabel}</span>
              <span>등록: {formatDateTimeCompact(task.createdAt)}</span>
              <span>수정: {formatDateTimeCompact(task.updatedAt)}</span>
            </div>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            {onRunIndependentReview && (
              <button
                type="button"
                disabled={isRunningReview || task.status === 'IN_PROGRESS'}
                onClick={triggerIndependentReview}
                title="완료 보고서 독립 검수 실행"
                aria-label="완료 보고서 독립 검수 실행"
                className="inline-flex items-center gap-1 rounded-md border border-indigo-400/60 bg-indigo-500/25 px-2.5 py-1 text-[11px] font-semibold text-indigo-100 hover:bg-indigo-500/40 disabled:opacity-50 cursor-pointer"
              >
                <SearchCheck className="h-3.5 w-3.5" />
                <span>{isRunningReview ? '검수 중...' : '검수'}</span>
              </button>
            )}
            {onForwardToTosuni && task.project !== 'etc' && (
              <button
                type="button"
                disabled={isForwardingToTosuni || task.status === 'IN_PROGRESS' || task.status === 'QUEUED'}
                onClick={triggerForwardToTosuni}
                title="토순이 검수를 건너뛰고 강제로 커밋 및 워크플로 실행"
                aria-label="토순이 검수를 건너뛰고 강제로 커밋 및 워크플로 실행"
                className="inline-flex items-center gap-1 rounded-md border border-fuchsia-400/60 bg-fuchsia-500/25 px-2.5 py-1 text-[11px] font-semibold text-fuchsia-100 hover:bg-fuchsia-500/40 disabled:opacity-50 cursor-pointer"
              >
                <Send className="h-3.5 w-3.5" />
                <span>{isForwardingToTosuni ? '실행 중...' : '강제 커밋·워크'}</span>
              </button>
            )}
            {onRequestDeleteTask && (
              <button
                type="button"
                onClick={() => onRequestDeleteTask(task)}
                title="이 업무 지시 삭제"
                aria-label="이 업무 지시 삭제"
                className="inline-flex items-center gap-1 rounded-md border border-rose-400/35 bg-rose-500/15 px-2 py-1 text-[11px] font-medium text-rose-200 hover:border-rose-400/70 hover:bg-rose-500/25 cursor-pointer"
              >
                <Trash2 className="h-3.5 w-3.5" />
                <span>삭제</span>
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              aria-label="업무 상세 닫기"
              className="rounded-md border border-purple-400/25 p-1 text-slate-300 hover:border-purple-400/55 hover:text-white cursor-pointer"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        {/* Visual Progress / Status Bar Banner */}
        {(() => {
          const barMeta = getTaskStatusBarMeta(statusMeta.category);
          return (
            <div className="border-b border-purple-400/20 bg-[#16102c] px-4 py-2 shrink-0 space-y-1">
              <div className="flex items-center justify-between text-[10.5px] text-slate-300">
                <span className="inline-flex items-center gap-1.5 font-medium text-purple-200">
                  <span className={`h-2 w-2 rounded-full ${barMeta.barColor}`} />
                  <span>업무 진행 상황 인디케이터</span>
                </span>
                <span className="font-semibold text-white">
                  {statusMeta.label}
                </span>
              </div>
              <div className="h-2 w-full overflow-hidden rounded-full bg-[#0c0817]">
                <div
                  className={`h-full transition-all duration-300 ${barMeta.barColor}`}
                  style={{ width: barMeta.widthPercent }}
                />
              </div>
              {task.pipelineTracker && (
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5 pt-1.5">
                  {(
                    [
                      { key: 'aiWork', title: '1. AI 명령 수신·실행' },
                      { key: 'tosuniReview', title: '2. 토순이 검수' },
                      { key: 'buildCommand', title: '3. 커밋·빌드 명령' },
                      { key: 'buildVerify', title: '4. 빌드 결과 확인' },
                    ] as const
                  ).map(({ key, title }) => {
                    const step = task.pipelineTracker![key];
                    const badgeCls =
                      step.state === 'done'
                        ? 'border-emerald-400/45 bg-emerald-500/12 text-emerald-200'
                        : step.state === 'running'
                          ? 'border-cyan-400/50 bg-cyan-500/15 text-cyan-100'
                          : step.state === 'hold'
                            ? 'border-amber-400/45 bg-amber-500/12 text-amber-200'
                            : step.state === 'failed'
                              ? 'border-rose-400/45 bg-rose-500/15 text-rose-200'
                              : 'border-slate-600/40 bg-[#120d24] text-slate-400';
                    return (
                      <div key={key} className={`rounded-md border px-2 py-1 text-[10px] ${badgeCls}`}>
                        <div className="font-semibold truncate">{title}</div>
                        <div className="truncate opacity-90">{step.label}</div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          );
        })()}

        {/* Action & Tab Strip */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-purple-400/20 bg-[#17122c] px-4 py-2 shrink-0">
          <div className="flex flex-wrap items-center gap-1">
            <span className="rounded-md border border-purple-400/70 bg-purple-600/30 px-2.5 py-1 text-[11px] font-semibold text-white">
              업무 내용
            </span>
          </div>

          {canLinkFollowUp && (
            <button
              type="button"
              onClick={() => {
                onLinkTaskForFollowUp(task.id);
                onClose();
              }}
              className={`inline-flex items-center gap-1 rounded-md border px-2.5 py-1 text-[11px] font-semibold cursor-pointer ${
                isLinked
                  ? 'border-cyan-400/60 bg-cyan-500/20 text-cyan-200'
                  : 'border-purple-400/45 bg-purple-500/20 text-purple-100 hover:bg-purple-500/30'
              }`}
            >
              <Link2 className="h-3.5 w-3.5" />
              <span>{isLinked ? '현재 채팅 연결됨' : '추가 지시 연결'}</span>
            </button>
          )}
        </div>

        {/* Feedback Banner */}
        {actionFeedback && (
          <div className="mx-4 mt-3 flex items-center justify-between gap-2 rounded-lg border border-emerald-400/40 bg-emerald-500/12 px-3 py-1.5 text-[11px] text-emerald-200 shrink-0">
            <span>{actionFeedback}</span>
            <button
              type="button"
              onClick={() => setActionFeedback(null)}
              className="text-emerald-200/80 hover:text-white cursor-pointer"
            >
              닫기
            </button>
          </div>
        )}
        {actionError && (
          <div className="mx-4 mt-3 flex items-center justify-between gap-2 rounded-lg border border-rose-400/45 bg-rose-500/15 px-3 py-1.5 text-[11px] text-rose-200 shrink-0">
            <span>{actionError}</span>
            <button
              type="button"
              onClick={() => setActionError(null)}
              className="text-rose-200/80 hover:text-white cursor-pointer"
            >
              닫기
            </button>
          </div>
        )}

        {/* Body */}
        <div className="cc-scroll flex-1 min-h-0 space-y-3 p-4 text-xs">
          {activeTab === 'overview' && (
            <>
              <div className="rounded-lg border border-purple-400/25 bg-[#100c20] p-3 space-y-1.5">
                <div className="text-[11px] font-semibold text-purple-200">
                  초기 지시 내용
                </div>
                <p className="select-text whitespace-pre-wrap break-words text-sm leading-relaxed text-slate-100">
                  {task.commandText}
                </p>
              </div>

              {(task.followUpNotes?.length ?? 0) > 0 && (
                <div className="rounded-lg border border-cyan-400/25 bg-[#101426] p-3 space-y-2">
                  <div className="text-[11px] font-semibold text-cyan-200">
                    연결된 추가 설명 · 수정 요청 ({task.followUpNotes!.length}건)
                  </div>
                  <div className="space-y-1.5">
                    {task.followUpNotes!.map((note, idx) => (
                      <div
                        key={note.id}
                        className="rounded-md border border-cyan-400/15 bg-[#0d1020] p-2"
                      >
                        <div className="flex items-center justify-between text-[10px] text-slate-400">
                          <span>추가 요청 #{idx + 1}</span>
                          <span>{formatDateTimeCompact(note.createdAt)}</span>
                        </div>
                        <p className="mt-1 select-text whitespace-pre-wrap break-words text-sm leading-relaxed text-slate-200">
                          {note.content}
                        </p>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {task.latestOutput && (
                <div className="rounded-lg border border-purple-400/25 bg-[#120e24] p-3 space-y-1.5">
                  <div className="flex items-center justify-between">
                    <span className="text-[11px] font-semibold text-purple-200">
                      최근 AI 응답 (검토 대상 · 자동 완료되지 않음)
                    </span>
                  </div>
                  <p className="max-h-[45vh] select-text overflow-y-auto whitespace-pre-wrap break-words text-sm leading-relaxed text-slate-200">
                    {task.latestOutput}
                  </p>
                </div>
              )}

              {(task.artifactReferences?.length ?? 0) > 0 && (
                <div className="rounded-lg border border-purple-400/20 bg-[#100c20] p-3 space-y-1">
                  <div className="text-[11px] font-semibold text-purple-200">
                    결과물 저장 위치 · 참조 정보
                  </div>
                  <ul className="space-y-1 font-mono text-[11px] text-emerald-200">
                    {task.artifactReferences!.map((ref) => (
                      <li key={ref} className="break-all">
                        {ref}
                      </li>
                    ))}
                  </ul>
                </div>
              )}

              {/* 작업자별 배정 업무 및 자동 상태 표시 */}
              {task.workerItems && task.workerItems.length > 0 && (
                <div className="rounded-lg border border-purple-400/20 bg-[#110d22] p-3 space-y-2">
                  <div className="text-[11px] font-semibold text-purple-200">
                    작업자별 배정 업무 ({task.workerItems.length}명 · 순차 실행)
                  </div>
                  <div className="space-y-1.5">
                    {task.workerItems.map((item, idx) => {
                      const worker = agents.find((a) => a.id === item.agentId);
                      const badge =
                        item.status === 'WORKING'
                          ? { label: '작업 중', cls: 'border-cyan-400/50 bg-cyan-500/20 text-cyan-200' }
                          : item.status === 'DONE'
                            ? { label: '완료', cls: 'border-emerald-400/50 bg-emerald-500/20 text-emerald-200' }
                            : item.status === 'FAILED'
                              ? { label: '오류', cls: 'border-rose-400/50 bg-rose-500/20 text-rose-200' }
                              : { label: '대기', cls: 'border-slate-500/40 bg-slate-700/30 text-slate-300' };
                      return (
                        <div
                          key={`${item.agentId}-${idx}`}
                          className="rounded-md border border-purple-400/15 bg-[#17122d] p-2 space-y-1"
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-[11px] font-semibold text-white">
                              {idx + 1}. {worker?.name ?? item.agentId}
                            </span>
                            <span className={`rounded border px-1.5 py-0.5 text-[10px] font-semibold ${badge.cls}`}>
                              {badge.label}
                            </span>
                          </div>
                          <p className="text-[11px] text-slate-200 whitespace-pre-wrap break-words">
                            {item.instruction}
                          </p>
                          {item.output && (
                            <p className="mt-1 border-t border-purple-400/15 pt-1 text-[10.5px] text-slate-300 whitespace-pre-wrap break-words">
                              {item.output}
                            </p>
                          )}
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}

              {/* 권한 요청 수락 패널 (권한 요청/권한 오류 시 원클릭 수락 후 하던 작업 이어하기) */}
              {isAwaitingPermissionApproval(task) && onSubmitWorkConfirmation && (
                <div className="rounded-lg border border-emerald-400/55 bg-emerald-500/15 p-3 space-y-2">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-1.5 text-[11.5px] font-bold text-emerald-100">
                      <ShieldCheck className="h-4 w-4 shrink-0 text-emerald-300" />
                      <span>권한 요청 수락</span>
                    </div>
                    <button
                      type="button"
                      disabled={isSubmittingConfirm || task.status === 'IN_PROGRESS' || task.status === 'QUEUED'}
                      onClick={async () => {
                        setIsSubmittingConfirm(true);
                        setActionError(null);
                        try {
                          const res = await onSubmitWorkConfirmation({
                            taskId: task.id,
                            note: [
                              '관리자가 권한 요청을 수락했습니다. 중단된 작업을 이어서 진행하세요.',
                              confirmNote.trim(),
                            ]
                              .filter(Boolean)
                              .join('\n'),
                            attachments: confirmAttachments.length > 0 ? confirmAttachments : undefined,
                            permissionGranted: true,
                            resumeAfter: true,
                            nextAgentId: restartAgentId || undefined,
                          });
                          if (!res.ok) {
                            setActionError(res.error ?? '권한 수락 및 작업 재개에 실패했습니다.');
                          } else {
                            setConfirmNote('');
                            setConfirmAttachments([]);
                            setActionFeedback('권한을 수락하고 하던 작업을 이어서 진행합니다.');
                          }
                        } finally {
                          setIsSubmittingConfirm(false);
                        }
                      }}
                      className="inline-flex items-center gap-1.5 rounded-md border border-emerald-300/70 bg-emerald-500/30 px-3 py-1.5 text-[11.5px] font-bold text-emerald-50 hover:bg-emerald-500/45 disabled:opacity-50 cursor-pointer"
                    >
                      <ShieldCheck className="h-3.5 w-3.5" />
                      <span>{isSubmittingConfirm ? '권한 수락 중...' : '권한 수락 후 이어하기'}</span>
                    </button>
                  </div>
                  <p className="text-[11px] text-emerald-100/90">
                    {task.confirmationRequest?.reason ??
                      task.lastErrorMessage ??
                      'AI가 작업을 이어가기 위해 실행 권한 수락을 요청했습니다.'}
                  </p>
                </div>
              )}

              {/* 업무 확인 요청 응답 패널 (승인과 분리된 사용자 확인/자료/권한 전달) */}
              {task.status === 'WORK_CONFIRMATION_REQUESTED' && onSubmitWorkConfirmation && (
                <div className="rounded-lg border border-amber-400/45 bg-amber-500/10 p-3 space-y-2.5">
                  <div className="flex items-center gap-1.5 text-[11.5px] font-bold text-amber-200">
                    <ShieldAlert className="h-3.5 w-3.5 shrink-0" />
                    <span>업무 확인 요청 응답</span>
                  </div>
                  {task.confirmationRequest?.reason && (
                    <p className="text-[11px] text-amber-100/90">
                      요청 사유: {task.confirmationRequest.reason}
                    </p>
                  )}
                  <textarea
                    rows={2}
                    value={confirmNote}
                    onChange={(e) => setConfirmNote(e.target.value)}
                    placeholder="추가 설명, 수정 지시 또는 판단 내용을 입력하세요..."
                    className="w-full rounded-md border border-amber-400/35 bg-[#120d22] px-2.5 py-1.5 text-[11px] text-white placeholder-slate-400 focus:border-amber-300 focus:outline-none"
                  />
                  <div className="flex flex-wrap items-center gap-3 text-[11px] text-amber-100">
                    <label className="inline-flex items-center gap-1.5 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={confirmPermissionGranted}
                        onChange={(e) => setConfirmPermissionGranted(e.target.checked)}
                        className="rounded border-amber-400/50 bg-[#120d22]"
                      />
                      <span>추가 권한 허락 승인</span>
                    </label>
                    <label className="inline-flex items-center gap-1 rounded border border-amber-400/40 bg-amber-500/15 px-2 py-0.5 text-[10.5px] text-amber-100 hover:bg-amber-500/25 cursor-pointer">
                      <Paperclip className="h-3 w-3" />
                      <span>확인용 첨부파일 선택</span>
                      <input
                        type="file"
                        multiple
                        className="hidden"
                        onChange={async (e) => {
                          const files = Array.from(e.target.files ?? []);
                          if (files.length === 0) return;
                          setActionError(null);
                          try {
                            const read = await Promise.all(files.map(readFileAsAttachment));
                            setConfirmAttachments((prev) => [...prev, ...read]);
                          } catch (err) {
                            setActionError(err instanceof Error ? err.message : '첨부파일 읽기에 실패했습니다.');
                          } finally {
                            e.target.value = '';
                          }
                        }}
                      />
                    </label>
                  </div>
                  {confirmAttachments.length > 0 && (
                    <div className="flex flex-wrap gap-1">
                      {confirmAttachments.map((att) => (
                        <span
                          key={att.id}
                          className="inline-flex items-center gap-1 rounded border border-amber-400/35 bg-[#1a1330] px-2 py-0.5 text-[10px] text-amber-100"
                        >
                          {att.name} ({att.sizeBytes}B)
                        </span>
                      ))}
                    </div>
                  )}
                  <div className="flex flex-wrap gap-1.5">
                    <button
                      type="button"
                      disabled={isSubmittingConfirm}
                      onClick={async () => {
                        setIsSubmittingConfirm(true);
                        setActionError(null);
                        try {
                          const res = await onSubmitWorkConfirmation({
                            taskId: task.id,
                            note: confirmNote,
                            attachments: confirmAttachments,
                            permissionGranted: confirmPermissionGranted,
                            resumeAfter: false,
                          });
                          if (!res.ok) {
                            setActionError(res.error ?? '응답 저장에 실패했습니다.');
                          } else {
                            setConfirmNote('');
                            setConfirmAttachments([]);
                            setActionFeedback('업무 확인 응답이 저장되었습니다. (자동 완료되지 않음)');
                          }
                        } finally {
                          setIsSubmittingConfirm(false);
                        }
                      }}
                      className="inline-flex items-center gap-1 rounded-md border border-amber-400/50 bg-amber-500/20 px-2.5 py-1 text-[11px] font-semibold text-amber-100 hover:bg-amber-500/30 disabled:opacity-50 cursor-pointer"
                    >
                      응답 저장
                    </button>
                    <button
                      type="button"
                      disabled={isSubmittingConfirm}
                      onClick={async () => {
                        setIsSubmittingConfirm(true);
                        setActionError(null);
                        try {
                          const res = await onSubmitWorkConfirmation({
                            taskId: task.id,
                            note: confirmNote,
                            attachments: confirmAttachments,
                            permissionGranted: confirmPermissionGranted,
                            resumeAfter: true,
                            nextAgentId: restartAgentId || undefined,
                          });
                          if (!res.ok) {
                            setActionError(res.error ?? '응답 전달 및 재시작에 실패했습니다.');
                          } else {
                            setConfirmNote('');
                            setConfirmAttachments([]);
                            setActionFeedback('응답을 전달하고 업무를 재시작했습니다.');
                          }
                        } finally {
                          setIsSubmittingConfirm(false);
                        }
                      }}
                      className="inline-flex items-center gap-1 rounded-md border border-cyan-400/55 bg-cyan-500/20 px-2.5 py-1 text-[11px] font-semibold text-cyan-100 hover:bg-cyan-500/30 disabled:opacity-50 cursor-pointer"
                    >
                      <RotateCcw className="h-3.5 w-3.5" />
                      <span>응답 전달 후 다시 시작</span>
                    </button>
                  </div>
                </div>
              )}

              {/* 첨부파일 전달 패널 (기존 업무에 추가 자료 및 수정 지시 전달) */}
              {onAttachFilesToTask && (
                <div className="rounded-lg border border-cyan-400/25 bg-[#101426] p-3 space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-1.5 text-[11px] font-semibold text-cyan-200">
                      <Paperclip className="h-3.5 w-3.5" />
                      <span>첨부파일 전달 ({task.attachments?.length ?? 0}건 연결됨)</span>
                    </div>
                    <label className="inline-flex items-center gap-1 rounded border border-cyan-400/45 bg-cyan-500/15 px-2 py-0.5 text-[10.5px] font-semibold text-cyan-100 hover:bg-cyan-500/25 cursor-pointer">
                      <Plus className="h-3 w-3" />
                      <span>파일 선택</span>
                      <input
                        type="file"
                        multiple
                        className="hidden"
                        onChange={async (e) => {
                          const files = Array.from(e.target.files ?? []);
                          if (files.length === 0) return;
                          setActionError(null);
                          try {
                            const read = await Promise.all(files.map(readFileAsAttachment));
                            setPendingAttachments((prev) => [...prev, ...read]);
                          } catch (err) {
                            setActionError(err instanceof Error ? err.message : '파일 읽기에 실패했습니다.');
                          } finally {
                            e.target.value = '';
                          }
                        }}
                      />
                    </label>
                  </div>
                  {(task.attachments?.length ?? 0) > 0 && (
                    <div className="flex flex-wrap gap-1">
                      {task.attachments!.map((att) => (
                        <span
                          key={att.id}
                          className="rounded border border-cyan-400/30 bg-[#0d1020] px-2 py-0.5 text-[10px] text-cyan-100"
                        >
                          {att.name} ({att.sizeBytes}B)
                        </span>
                      ))}
                    </div>
                  )}
                  {pendingAttachments.length > 0 && (
                    <div className="space-y-1.5 rounded-md border border-cyan-400/30 bg-[#0d1122] p-2">
                      <div className="text-[10.5px] text-cyan-200">
                        전달 대기 파일 ({pendingAttachments.length}건):{' '}
                        {pendingAttachments.map((a) => a.name).join(', ')}
                      </div>
                      <textarea
                        rows={2}
                        value={attachmentNote}
                        onChange={(e) => setAttachmentNote(e.target.value)}
                        placeholder="첨부파일에 대한 추가 설명이나 수정 지시를 입력하세요 (선택)..."
                        className="w-full rounded border border-cyan-400/30 bg-[#120d22] px-2 py-1 text-[11px] text-white placeholder-slate-400 focus:border-cyan-300 focus:outline-none"
                      />
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          disabled={isAttaching}
                          onClick={async () => {
                            setIsAttaching(true);
                            setActionError(null);
                            try {
                              const res = await onAttachFilesToTask({
                                taskId: task.id,
                                attachments: pendingAttachments,
                                note: attachmentNote,
                              });
                              if (!res.ok) {
                                setActionError(res.error ?? '첨부파일 전달에 실패했습니다.');
                              } else {
                                setPendingAttachments([]);
                                setAttachmentNote('');
                                setActionFeedback('첨부파일이 실제 내용과 함께 업무에 연결되었습니다.');
                              }
                            } finally {
                              setIsAttaching(false);
                            }
                          }}
                          className="inline-flex items-center gap-1 rounded-md border border-cyan-400/55 bg-cyan-500/20 px-2.5 py-1 text-[11px] font-semibold text-cyan-100 hover:bg-cyan-500/30 disabled:opacity-50 cursor-pointer"
                        >
                          <Paperclip className="h-3 w-3" />
                          <span>첨부파일 전달</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => setPendingAttachments([])}
                          className="rounded-md border border-slate-500/40 px-2 py-1 text-[10.5px] text-slate-300 hover:text-white cursor-pointer"
                        >
                          취소
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              )}

              {/* 업무 다시 시작 패널 (중단/오류/확인요청 업무 재실행 · AI 변경 지원) */}
              {onRestartTask && (
                <div className="rounded-lg border border-purple-400/30 bg-[#140f28] p-3 space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-1.5 text-[11px] font-semibold text-purple-200">
                      <RotateCcw className="h-3.5 w-3.5" />
                      <span>업무 다시 시작</span>
                    </div>
                    {(task.restartCount ?? 0) > 0 && (
                      <span className="text-[10px] text-purple-300/80">
                        재시작 {task.restartCount}회
                      </span>
                    )}
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <label className="text-[10.5px] text-slate-300">담당 AI:</label>
                    <select
                      value={restartAgentId}
                      onChange={(e) => setRestartAgentId(e.target.value as AIServiceId)}
                      className="rounded border border-purple-400/40 bg-[#0f0b1d] px-2 py-1 text-[11px] text-white focus:border-purple-300 focus:outline-none"
                    >
                      {agents.map((a) => (
                        <option key={a.id} value={a.id}>
                          {a.name} ({a.connectionStatus})
                        </option>
                      ))}
                    </select>
                    <button
                      type="button"
                      disabled={isRestarting || task.status === 'IN_PROGRESS'}
                      onClick={async () => {
                        setIsRestarting(true);
                        setActionError(null);
                        try {
                          const res = await onRestartTask({
                            taskId: task.id,
                            nextAgentId: restartAgentId || undefined,
                            additionalInstruction: restartInstruction.trim() || undefined,
                          });
                          if (!res.ok) {
                            setActionError(res.error ?? '업무 재시작에 실패했습니다.');
                          } else {
                            setRestartInstruction('');
                            setActionFeedback(
                              res.queued
                                ? '재시작 대기열에 등록되었습니다.'
                                : '기존 지시·첨부파일·진행 상황을 유지한 채 업무를 다시 시작했습니다.'
                            );
                          }
                        } finally {
                          setIsRestarting(false);
                        }
                      }}
                      className="inline-flex items-center gap-1 rounded-md border border-purple-400/60 bg-purple-600/30 px-2.5 py-1 text-[11px] font-semibold text-purple-100 hover:bg-purple-500/45 disabled:opacity-50 cursor-pointer"
                    >
                      <RotateCcw className="h-3.5 w-3.5" />
                      <span>다시 시작</span>
                    </button>
                  </div>
                  <input
                    type="text"
                    value={restartInstruction}
                    onChange={(e) => setRestartInstruction(e.target.value)}
                    placeholder="재시작 시 추가 전달할 지시 사항 (선택)..."
                    className="w-full rounded border border-purple-400/30 bg-[#0f0b1d] px-2.5 py-1 text-[11px] text-white placeholder-slate-400 focus:border-purple-300 focus:outline-none"
                  />
                </div>
              )}

              {/* 완료 보고서 독립 검수 패널 (기본 1순위 GPT, 자기 검수 금지, 수정 필요 시 사용자 선택) */}
              {onRunIndependentReview && (
                <div className="rounded-lg border border-indigo-400/35 bg-[#12102b] p-3 space-y-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-1.5 text-[11px] font-semibold text-indigo-200">
                      <SearchCheck className="h-3.5 w-3.5" />
                      <span>완료 보고서 독립 검수 ({task.independentReviews?.length ?? 0}건)</span>
                    </div>
                    <button
                      type="button"
                      disabled={isRunningReview || task.status === 'IN_PROGRESS'}
                      onClick={async () => {
                        setIsRunningReview(true);
                        setActionError(null);
                        try {
                          const res = await onRunIndependentReview(task.id);
                          if (!res.ok) {
                            setActionError(res.error ?? '독립 검수 실행에 실패했습니다.');
                          } else if (res.review) {
                            setActionFeedback(
                              res.review.reviewerChangedFromDefault
                                ? `검수 완료 (${res.review.reviewerSelectionReason})`
                                : `독립 검수가 완료되었습니다. (담당: ${res.review.reviewerId})`
                            );
                          }
                        } finally {
                          setIsRunningReview(false);
                        }
                      }}
                      className="inline-flex items-center gap-1 rounded-md border border-indigo-400/60 bg-indigo-500/25 px-2.5 py-1 text-[11px] font-semibold text-indigo-100 hover:bg-indigo-500/40 disabled:opacity-50 cursor-pointer"
                    >
                      <SearchCheck className="h-3.5 w-3.5" />
                      <span>{isRunningReview ? '검수 중...' : '검수'}</span>
                    </button>
                  </div>

                  {(task.independentReviews?.length ?? 0) > 0 && (
                    <div className="space-y-2">
                      {task.independentReviews!.map((rev) => (
                        <div
                          key={rev.id}
                          className="rounded-md border border-indigo-400/25 bg-[#0d0b20] p-2.5 space-y-2"
                        >
                          <div className="flex flex-wrap items-center justify-between gap-1 text-[10.5px]">
                            <span className="font-semibold text-indigo-200">
                              최초 담당: {rev.originalAssigneeId} → 검수: {rev.reviewerId}
                            </span>
                            <span
                              className={`rounded border px-1.5 py-0.5 text-[10px] font-semibold ${
                                rev.status === 'PASSED'
                                  ? 'border-emerald-400/50 bg-emerald-500/15 text-emerald-200'
                                  : rev.status === 'NEEDS_REVISION'
                                    ? 'border-amber-400/55 bg-amber-500/15 text-amber-200'
                                    : 'border-rose-400/50 bg-rose-500/15 text-rose-200'
                              }`}
                            >
                              {rev.status === 'PASSED'
                                ? '검수 통과'
                                : rev.status === 'NEEDS_REVISION'
                                  ? '수정 필요 · 사용자 확인 대기'
                                  : '검수 실패'}
                            </span>
                          </div>
                          {rev.reviewerChangedFromDefault && (
                            <p className="text-[10.5px] text-amber-200/90">
                              담당자 변경 사유: {rev.reviewerSelectionReason}
                            </p>
                          )}
                          <p className="max-h-48 overflow-y-auto whitespace-pre-wrap text-[11px] leading-relaxed text-slate-200">
                            {rev.reportText}
                          </p>

                          {rev.needsFollowUp && !rev.userDecision && onResolveReviewDecision && (
                            <div className="space-y-2 border-t border-indigo-400/20 pt-2">
                              <div className="text-[11px] font-semibold text-amber-200">
                                수정이 필요한 항목이 발견되었습니다. 추가 작업을 진행할까요?
                              </div>
                              <input
                                type="text"
                                value={reviewModifyNote}
                                onChange={(e) => setReviewModifyNote(e.target.value)}
                                placeholder="수정 내용 변경 시 지시할 내용을 입력하세요..."
                                className="w-full rounded border border-indigo-400/35 bg-[#14102b] px-2.5 py-1 text-[11px] text-white placeholder-slate-400 focus:border-indigo-300 focus:outline-none"
                              />
                              <div className="flex flex-wrap gap-1.5">
                                <button
                                  type="button"
                                  disabled={isResolvingReview}
                                  onClick={async () => {
                                    setIsResolvingReview(true);
                                    setActionError(null);
                                    try {
                                      const res = await onResolveReviewDecision({
                                        taskId: task.id,
                                        reviewId: rev.id,
                                        decision: 'PROCEED_FOLLOWUP',
                                      });
                                      if (!res.ok) setActionError(res.error ?? '추가 작업 시작 실패');
                                      else setActionFeedback('검수 보고서를 반영하여 기존 업무에 연결된 추가 작업을 시작했습니다.');
                                    } finally {
                                      setIsResolvingReview(false);
                                    }
                                  }}
                                  className="rounded-md border border-cyan-400/55 bg-cyan-500/20 px-2.5 py-1 text-[11px] font-semibold text-cyan-100 hover:bg-cyan-500/35 disabled:opacity-50 cursor-pointer"
                                >
                                  추가 작업 진행
                                </button>
                                <button
                                  type="button"
                                  disabled={isResolvingReview || !reviewModifyNote.trim()}
                                  onClick={async () => {
                                    setIsResolvingReview(true);
                                    setActionError(null);
                                    try {
                                      const res = await onResolveReviewDecision({
                                        taskId: task.id,
                                        reviewId: rev.id,
                                        decision: 'MODIFY_REVISION',
                                        modifiedInstruction: reviewModifyNote.trim(),
                                      });
                                      if (!res.ok) setActionError(res.error ?? '수정 내용 변경 실패');
                                      else {
                                        setReviewModifyNote('');
                                        setActionFeedback('변경된 수정 지시로 기존 업무에 연결된 추가 작업을 시작했습니다.');
                                      }
                                    } finally {
                                      setIsResolvingReview(false);
                                    }
                                  }}
                                  className="rounded-md border border-amber-400/55 bg-amber-500/20 px-2.5 py-1 text-[11px] font-semibold text-amber-100 hover:bg-amber-500/35 disabled:opacity-50 cursor-pointer"
                                >
                                  수정 내용 변경
                                </button>
                                <button
                                  type="button"
                                  disabled={isResolvingReview}
                                  onClick={async () => {
                                    setIsResolvingReview(true);
                                    setActionError(null);
                                    try {
                                      const res = await onResolveReviewDecision({
                                        taskId: task.id,
                                        reviewId: rev.id,
                                        decision: 'CLOSE_WITHOUT_FOLLOWUP',
                                      });
                                      if (!res.ok) setActionError(res.error ?? '종료 처리 실패');
                                      else setActionFeedback('추가 작업 없이 검수 확인을 종료했습니다.');
                                    } finally {
                                      setIsResolvingReview(false);
                                    }
                                  }}
                                  className="rounded-md border border-slate-400/45 bg-slate-500/20 px-2.5 py-1 text-[11px] font-semibold text-slate-200 hover:bg-slate-500/35 disabled:opacity-50 cursor-pointer"
                                >
                                  추가 작업 없이 종료
                                </button>
                              </div>
                            </div>
                          )}

                          {rev.userDecision && (
                            <div className="border-t border-indigo-400/15 pt-1 text-[10.5px] text-emerald-200">
                              사용자 결정:{' '}
                              {rev.userDecision === 'PROCEED_FOLLOWUP'
                                ? '추가 작업 진행'
                                : rev.userDecision === 'MODIFY_REVISION'
                                  ? '수정 내용 변경 후 진행'
                                  : '추가 작업 없이 종료'}
                            </div>
                          )}
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}

              {/* 관리자 최종 처리: 서명 / 폐기만 유지 (상태는 시스템이 자동 표기) */}
              <div className="rounded-lg border border-purple-400/20 bg-[#110d22] p-3 space-y-2">
                <div className="text-[11px] font-semibold text-purple-200">
                  관리자 승인 처리
                </div>
                <div className="flex flex-wrap gap-1.5">
                  <button
                    type="button"
                    onClick={() => {
                      onCompleteAndArchiveTask({
                        taskId: task.id,
                        finalReport:
                          task.finalReport ||
                          task.latestOutput ||
                          task.finalSummary ||
                          task.commandText,
                      });
                      onClose();
                    }}
                    className="inline-flex items-center gap-1 rounded-md border border-emerald-400/50 bg-emerald-500/20 px-3 py-1.5 text-[11px] font-semibold text-emerald-100 hover:bg-emerald-500/30 cursor-pointer"
                  >
                    <CheckCircle2 className="h-3.5 w-3.5" />
                    <span>서명</span>
                  </button>
                  {onDiscardTask && (
                    <button
                      type="button"
                      onClick={() => {
                        onDiscardTask(task.id);
                        onClose();
                      }}
                      className="inline-flex items-center gap-1 rounded-md border border-rose-400/50 bg-rose-500/15 px-3 py-1.5 text-[11px] font-semibold text-rose-200 hover:bg-rose-500/25 cursor-pointer"
                    >
                      <XCircle className="h-3.5 w-3.5" />
                      <span>폐기</span>
                    </button>
                  )}
                </div>
                <p className="text-[10.5px] text-slate-400">
                  진행 상태(대기·작업 중·완료·오류)는 실행에 따라 자동으로 표기됩니다. 관리자는 최종 [서명] 또는 [폐기]만 선택합니다.
                </p>
              </div>
            </>
          )}

          {activeTab === 'worklog' && (
            <div className="space-y-3">
              <form
                onSubmit={handleSaveWorkLog}
                className="space-y-2.5 rounded-lg border border-purple-400/25 bg-[#110d22] p-3"
              >
                <div className="flex items-center gap-1.5 text-[11.5px] font-semibold text-purple-100">
                  <Plus className="h-3.5 w-3.5 text-purple-300" />
                  <span>작업일지 추가 (10개 필수 항목)</span>
                </div>

                <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                  <div className="space-y-1">
                    <span className="text-[10.5px] text-slate-400">업무명</span>
                    <div className="rounded-md border border-purple-400/20 bg-[#0d0a1a] px-2.5 py-1.5 text-[11px] text-slate-200">
                      {taskTitle}
                    </div>
                  </div>
                  <div className="space-y-1">
                    <span className="text-[10.5px] text-slate-400">
                      담당 직원
                    </span>
                    <div className="flex flex-wrap gap-1.5 rounded-md border border-purple-400/20 bg-[#0d0a1a] px-2 py-1">
                      {agents.map((agent) => {
                        const checked = logAgentIds.includes(agent.id);
                        return (
                          <label
                            key={agent.id}
                            className="inline-flex cursor-pointer items-center gap-1 text-[10.5px] text-slate-200"
                          >
                            <input
                              type="checkbox"
                              checked={checked}
                              onChange={() => toggleLogAgent(agent.id)}
                              className="h-3 w-3 accent-purple-500"
                            />
                            <span>{agent.name}</span>
                          </label>
                        );
                      })}
                    </div>
                  </div>
                </div>

                <label className="block space-y-1">
                  <span className="text-[10.5px] text-slate-300">
                    지시받은 내용
                  </span>
                  <textarea
                    rows={2}
                    value={receivedInstruction}
                    onChange={(e) => setReceivedInstruction(e.target.value)}
                    placeholder="담당 직원이 지시받은 업무 내용을 기록하세요."
                    className="w-full rounded-md border border-purple-400/30 bg-[#0d0a1a] p-2 text-[11.5px] text-white placeholder:text-slate-500 focus:border-purple-400 focus:outline-none"
                  />
                </label>

                <label className="block space-y-1">
                  <span className="text-[10.5px] text-slate-300">
                    실제 작업 내용 *
                  </span>
                  <textarea
                    rows={2}
                    required
                    value={workSummary}
                    onChange={(e) => setWorkSummary(e.target.value)}
                    placeholder="실제로 수행한 작업 내용을 기록하세요."
                    className="w-full rounded-md border border-purple-400/30 bg-[#0d0a1a] p-2 text-[11.5px] text-white placeholder:text-slate-500 focus:border-purple-400 focus:outline-none"
                  />
                </label>

                <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                  <label className="block space-y-1">
                    <span className="text-[10.5px] text-slate-300">
                      수정한 파일 (쉼표 또는 줄바꿈 구분)
                    </span>
                    <textarea
                      rows={2}
                      value={modifiedFilesText}
                      onChange={(e) => setModifiedFilesText(e.target.value)}
                      placeholder="예: src/modules/controlCenter/..."
                      className="w-full rounded-md border border-purple-400/30 bg-[#0d0a1a] p-2 font-mono text-[11px] text-white placeholder:text-slate-500 focus:border-purple-400 focus:outline-none"
                    />
                  </label>
                  <label className="block space-y-1">
                    <span className="text-[10.5px] text-slate-300">
                      테스트 및 빌드 결과
                    </span>
                    <textarea
                      rows={2}
                      value={testVerificationResult}
                      onChange={(e) => setTestVerificationResult(e.target.value)}
                      placeholder="실제 실행한 테스트/빌드 결과만 기록하세요."
                      className="w-full rounded-md border border-purple-400/30 bg-[#0d0a1a] p-2 text-[11.5px] text-white placeholder:text-slate-500 focus:border-purple-400 focus:outline-none"
                    />
                  </label>
                </div>

                <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                  <label className="block space-y-1">
                    <span className="text-[10.5px] text-slate-300">
                      미해결 오류
                    </span>
                    <input
                      type="text"
                      value={unresolvedErrors}
                      onChange={(e) => setUnresolvedErrors(e.target.value)}
                      placeholder="없으면 비워두세요."
                      className="w-full rounded-md border border-purple-400/30 bg-[#0d0a1a] px-2.5 py-1.5 text-[11.5px] text-white placeholder:text-slate-500 focus:border-purple-400 focus:outline-none"
                    />
                  </label>
                  <label className="block space-y-1">
                    <span className="text-[10.5px] text-slate-300">
                      최종 저장 위치
                    </span>
                    <input
                      type="text"
                      value={logArtifactPath}
                      onChange={(e) => setLogArtifactPath(e.target.value)}
                      placeholder="예: docs/report.md"
                      className="w-full rounded-md border border-purple-400/30 bg-[#0d0a1a] px-2.5 py-1.5 font-mono text-[11px] text-white placeholder:text-slate-500 focus:border-purple-400 focus:outline-none"
                    />
                  </label>
                  <label className="block space-y-1">
                    <span className="text-[10.5px] text-slate-300">
                      소스 버전 (커밋·태그)
                    </span>
                    <input
                      type="text"
                      value={logSourceVersion}
                      onChange={(e) => setLogSourceVersion(e.target.value)}
                      placeholder="예: v1.0 / commit hash"
                      className="w-full rounded-md border border-purple-400/30 bg-[#0d0a1a] px-2.5 py-1.5 font-mono text-[11px] text-white placeholder:text-slate-500 focus:border-purple-400 focus:outline-none"
                    />
                  </label>
                </div>

                <label className="block space-y-1">
                  <span className="text-[10.5px] text-slate-300">
                    다음 담당자에게 전달할 사항
                  </span>
                  <textarea
                    rows={2}
                    value={handoffNoteForNextAgent}
                    onChange={(e) => setHandoffNoteForNextAgent(e.target.value)}
                    placeholder="후속 작업을 맡을 직원에게 전달할 핵심 사항을 기록하세요."
                    className="w-full rounded-md border border-purple-400/30 bg-[#0d0a1a] p-2 text-[11.5px] text-white placeholder:text-slate-500 focus:border-purple-400 focus:outline-none"
                  />
                </label>

                <div className="flex justify-end">
                  <button
                    type="submit"
                    disabled={workSummary.trim().length === 0}
                    className="rounded-md border border-purple-400 bg-purple-600/85 px-3 py-1.5 text-[11px] font-semibold text-white hover:bg-purple-500 disabled:opacity-40 cursor-pointer"
                  >
                    작업일지 저장
                  </button>
                </div>
              </form>

              <WorkLogList entries={taskWorkLogs} agents={agents} />
            </div>
          )}

          {activeTab === 'handoff' && (
            <div className="space-y-3">
              <form
                onSubmit={handleSaveHandoff}
                className="space-y-2.5 rounded-lg border border-fuchsia-400/25 bg-[#150f27] p-3"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="inline-flex items-center gap-1.5 text-[11.5px] font-semibold text-fuchsia-200">
                    <ArrowRightLeft className="h-3.5 w-3.5" />
                    <span>인수인계 기록 추가 (7단계 순차 절차)</span>
                  </span>
                  <span className="text-[10px] text-slate-400">
                    관리자·부장 명령권 전용 · 자동 실행 안 함
                  </span>
                </div>

                <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                  <label className="block space-y-1">
                    <span className="text-[10.5px] text-slate-300">
                      인수인계 지시권자 (관리자·부장)
                    </span>
                    <select
                      value={handoffOrderedBy}
                      onChange={(e) =>
                        setHandoffOrderedBy(
                          e.target.value as AIServiceId | 'USER'
                        )
                      }
                      className="w-full rounded-md border border-amber-400/35 bg-[#0d0a1a] px-2 py-1.5 text-[11px] text-white"
                    >
                      <option value="USER">관리자 (최상위 명령권)</option>
                      {commandAuthorityAgents.map((a) => (
                        <option key={a.id} value={a.id}>
                          {a.name} ({a.rank} · 명령권)
                        </option>
                      ))}
                    </select>
                  </label>
                  <label className="block space-y-1">
                    <span className="text-[10.5px] text-slate-300">인계자</span>
                    <select
                      value={handoffFrom}
                      onChange={(e) =>
                        setHandoffFrom(e.target.value as AIServiceId | 'USER')
                      }
                      className="w-full rounded-md border border-purple-400/30 bg-[#0d0a1a] px-2 py-1.5 text-[11px] text-white"
                    >
                      <option value="USER">관리자</option>
                      {agents.map((a) => (
                        <option key={a.id} value={a.id}>
                          {a.name} ({a.rank})
                        </option>
                      ))}
                    </select>
                  </label>
                  <label className="block space-y-1">
                    <span className="text-[10.5px] text-slate-300">
                      다음 담당 직원 (선택)
                    </span>
                    <select
                      value={handoffTo}
                      onChange={(e) =>
                        setHandoffTo(e.target.value as AIServiceId | '')
                      }
                      className="w-full rounded-md border border-purple-400/30 bg-[#0d0a1a] px-2 py-1.5 text-[11px] text-white"
                    >
                      <option value="">미지정</option>
                      {agents.map((a) => (
                        <option key={a.id} value={a.id}>
                          {a.name} ({a.rank})
                        </option>
                      ))}
                    </select>
                  </label>
                </div>

                <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                  <label className="block space-y-1">
                    <span className="text-[10.5px] text-slate-300">
                      완료 · 수행 불가 사유 (인수인계 사유)
                    </span>
                    <input
                      type="text"
                      value={handoffReason}
                      onChange={(e) => setHandoffReason(e.target.value)}
                      placeholder="예: 1차 구현 완료 / 코딩 검증 이관 / 사용 한도 도달"
                      className="w-full rounded-md border border-purple-400/30 bg-[#0d0a1a] px-2.5 py-1.5 text-[11.5px] text-white placeholder:text-slate-500 focus:border-purple-400 focus:outline-none"
                    />
                  </label>
                  <label className="block space-y-1">
                    <span className="text-[10.5px] text-slate-300">
                      연결 작업일지 (이전 담당자 기록)
                    </span>
                    <select
                      value={handoffWorkLogId}
                      onChange={(e) => setHandoffWorkLogId(e.target.value)}
                      className="w-full rounded-md border border-purple-400/30 bg-[#0d0a1a] px-2 py-1.5 text-[11px] text-white"
                    >
                      <option value="">
                        {taskWorkLogs.length > 0
                          ? `선택 안 함 (총 ${taskWorkLogs.length}건 보유)`
                          : '연결할 작업일지 없음'}
                      </option>
                      {taskWorkLogs.map((wl) => (
                        <option key={wl.id} value={wl.id}>
                          [{formatDateTimeCompact(wl.workedAt)}]{' '}
                          {wl.workSummary.slice(0, 32)}
                        </option>
                      ))}
                    </select>
                  </label>
                </div>

                <label className="block space-y-1">
                  <span className="text-[10.5px] text-slate-300">
                    현재까지 진행 요약 *
                  </span>
                  <textarea
                    rows={2}
                    required
                    value={handoffSummary}
                    onChange={(e) => setHandoffSummary(e.target.value)}
                    placeholder="현재까지 완료된 범위와 상태를 요약하세요."
                    className="w-full rounded-md border border-purple-400/30 bg-[#0d0a1a] p-2 text-[11.5px] text-white placeholder:text-slate-500 focus:border-purple-400 focus:outline-none"
                  />
                </label>

                <label className="block space-y-1">
                  <span className="text-[10.5px] text-slate-300">
                    다음 담당자 수행 사항
                  </span>
                  <textarea
                    rows={2}
                    value={handoffNextAction}
                    onChange={(e) => setHandoffNextAction(e.target.value)}
                    placeholder="이어서 진행할 작업 또는 주의 사항을 입력하세요."
                    className="w-full rounded-md border border-purple-400/30 bg-[#0d0a1a] p-2 text-[11.5px] text-white placeholder:text-slate-500 focus:border-purple-400 focus:outline-none"
                  />
                </label>

                <label className="block space-y-1">
                  <span className="text-[10.5px] text-slate-300">
                    참조 경로 (선택)
                  </span>
                  <input
                    type="text"
                    value={handoffArtifactPath}
                    onChange={(e) => setHandoffArtifactPath(e.target.value)}
                    placeholder="관련 파일 또는 결과물 저장 위치"
                    className="w-full rounded-md border border-purple-400/30 bg-[#0d0a1a] px-2.5 py-1.5 font-mono text-[11px] text-white placeholder:text-slate-500 focus:border-purple-400 focus:outline-none"
                  />
                </label>

                <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                  <div className="flex flex-wrap items-center gap-3">
                    <label className="inline-flex cursor-pointer items-center gap-1.5 text-[11px] text-slate-300">
                      <input
                        type="checkbox"
                        checked={markHandoffWaiting}
                        onChange={(e) => setMarkHandoffWaiting(e.target.checked)}
                        className="h-3.5 w-3.5 accent-fuchsia-500"
                      />
                      <span>업무 상태를 [인수인계 대기]로 전환</span>
                    </label>
                    <label className="inline-flex cursor-pointer items-center gap-1.5 text-[11px] text-cyan-200">
                      <input
                        type="checkbox"
                        checked={handoffAcknowledged}
                        onChange={(e) =>
                          setHandoffAcknowledged(e.target.checked)
                        }
                        className="h-3.5 w-3.5 accent-cyan-500"
                      />
                      <span>다음 담당자 확인 완료 (6단계)</span>
                    </label>
                  </div>
                  <button
                    type="submit"
                    disabled={
                      handoffSummary.trim().length === 0 &&
                      handoffNextAction.trim().length === 0
                    }
                    className="rounded-md border border-fuchsia-400/60 bg-fuchsia-600/75 px-3 py-1.5 text-[11px] font-semibold text-white hover:bg-fuchsia-500 disabled:opacity-40 cursor-pointer"
                  >
                    인수인계 기록 저장
                  </button>
                </div>
              </form>

              <HandoffRecordList records={taskHandoffs} agents={agents} />
            </div>
          )}

          {activeTab === 'complete' && (
            <form onSubmit={handleCompleteSubmit} className="space-y-3">
              <div className="rounded-lg border border-emerald-400/30 bg-emerald-950/20 p-3 text-[11px] text-emerald-100/90 leading-relaxed">
                완료 확정 시 이 업무는 <strong>[완료]</strong> 상태로 전환되며,
                연결된 작업일지({taskWorkLogs.length}건)·인수인계 기록(
                {taskHandoffs.length}건)·최종 보고서·참조 경로가{' '}
                <strong>[업무 저장]</strong> 패널에 업무당 1건으로 묶여
                보관됩니다.
              </div>

              <label className="block space-y-1">
                <span className="text-[11px] font-semibold text-slate-200">
                  최종 완료 결과 및 결과 보고서 *
                </span>
                <textarea
                  rows={6}
                  required
                  value={finalReportText}
                  onChange={(e) => setFinalReportText(e.target.value)}
                  placeholder="완료된 업무의 최종 결과물 또는 최종 보고서를 작성하거나 AI 응답을 다듬어 저장하세요."
                  className="w-full rounded-lg border border-emerald-400/35 bg-[#0d1220] p-2.5 text-xs leading-relaxed text-white placeholder:text-slate-500 focus:border-emerald-400 focus:outline-none"
                />
              </label>

              <div className="rounded-lg border border-purple-400/25 bg-[#110d22] p-3 space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
                  <span className="font-semibold text-purple-100">
                    통합 자료실 보고서 폴더 저장
                  </span>
                  <span className="font-mono text-[10px] text-slate-400">
                    {referenceStorageDir ? '저장 폴더 지정됨' : '저장 폴더 미지정'}
                  </span>
                </div>
                {referenceStorageDir && referenceProjects.length > 0 ? (
                  <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                    <label className="block space-y-1 sm:col-span-2">
                      <span className="text-[10.5px] text-slate-300">
                        저장 대상 프로젝트 폴더
                      </span>
                      <select
                        value={reportProjectId}
                        onChange={(e) => setReportProjectId(e.target.value)}
                        className="w-full rounded-md border border-purple-400/30 bg-[#0d0a1a] px-2 py-1.5 text-[11px] text-white"
                      >
                        {referenceProjects.map((proj) => (
                          <option key={proj.id} value={proj.id}>
                            {proj.name}
                            {proj.folderName ? ` (/${proj.folderName})` : ''}
                          </option>
                        ))}
                      </select>
                    </label>
                    <label className="block space-y-1">
                      <span className="text-[10.5px] text-slate-300">
                        보고서 형식
                      </span>
                      <select
                        value={reportFormat}
                        onChange={(e) =>
                          setReportFormat(
                            e.target.value as ReferenceDocumentFormat
                          )
                        }
                        className="w-full rounded-md border border-purple-400/30 bg-[#0d0a1a] px-2 py-1.5 font-mono text-[11px] text-purple-100"
                      >
                        <option value="md">.md (Markdown)</option>
                        <option value="txt">.txt (TXT)</option>
                      </select>
                    </label>
                  </div>
                ) : (
                  <p className="text-[10.5px] text-slate-400">
                    {!referenceStorageDir
                      ? '통합 자료실 저장 폴더가 지정되지 않아 로컬 파일로는 저장하지 않고 업무 저장 목록에만 보관합니다.'
                      : '등록된 프로젝트가 없어 업무 저장 목록에만 보관합니다. 환경설정 > 통합 자료실에서 프로젝트를 등록하세요.'}
                  </p>
                )}
              </div>

              <label className="block space-y-1">
                <span className="text-[11px] font-semibold text-slate-200">
                  실제 결과물 저장 위치 및 참조 정보 (줄바꿈 또는 쉼표 구분)
                </span>
                <textarea
                  rows={2}
                  value={completeArtifactsText}
                  onChange={(e) => setCompleteArtifactsText(e.target.value)}
                  placeholder="예: src/modules/controlCenter/components/RightOperationsPanel.tsx"
                  className="w-full rounded-lg border border-purple-400/30 bg-[#0d0a1a] p-2 font-mono text-[11px] text-white placeholder:text-slate-500 focus:border-emerald-400 focus:outline-none"
                />
              </label>

              <div className="flex justify-end gap-2 pt-1">
                <button
                  type="button"
                  onClick={onClose}
                  className="rounded-lg border border-purple-400/30 bg-[#1b1533] px-3 py-1.5 text-xs text-slate-200 hover:bg-[#241c44] cursor-pointer"
                >
                  닫기
                </button>
                {onDiscardTask && (
                  <button
                    type="button"
                    onClick={() => {
                      onDiscardTask(task.id);
                      onClose();
                    }}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-rose-400/60 bg-rose-600/25 px-3 py-1.5 text-xs font-semibold text-rose-100 hover:bg-rose-500/35 cursor-pointer"
                  >
                    <XCircle className="h-3.5 w-3.5" />
                    <span>폐기</span>
                  </button>
                )}
                <button
                  type="submit"
                  disabled={finalReportText.trim().length === 0}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-400/70 bg-emerald-600/85 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-emerald-500 disabled:opacity-40 cursor-pointer"
                >
                  <CheckCircle2 className="h-3.5 w-3.5" />
                  <span>서명 · 업무 저장</span>
                </button>
              </div>
            </form>
          )}
        </div>
      </div>
    </div>
  );
});

export interface SavedDeliverableDetailModalProps {
  deliverable: SavedDeliverable | null;
  relatedTask?: TaskRecord | null;
  agents: AIAgentConfig[];
  relatedWorkLogs: WorkLogEntry[];
  relatedHandoffs: HandoffRecord[];
  onClose: () => void;
  onRequestDeleteDeliverable?: (deliverable: SavedDeliverable) => void;
  onRunIndependentReview?: (taskId: string) => Promise<{
    ok: boolean;
    error?: string;
    review?: {
      reviewerId: AIServiceId;
      reviewerSelectionReason: string;
      reviewerChangedFromDefault: boolean;
      needsFollowUp: boolean;
    };
  }>;
  onResolveReviewDecision?: (params: {
    taskId: string;
    reviewId: string;
    decision: 'PROCEED_FOLLOWUP' | 'MODIFY_REVISION' | 'CLOSE_WITHOUT_FOLLOWUP';
    modifiedInstruction?: string;
  }) => Promise<{ ok: boolean; error?: string }>;
}

export const SavedDeliverableDetailModal = memo(
  function SavedDeliverableDetailModal({
    deliverable,
    relatedTask = null,
    agents,
    relatedWorkLogs,
    relatedHandoffs,
    onClose,
    onRequestDeleteDeliverable,
    onRunIndependentReview,
    onResolveReviewDecision,
  }: SavedDeliverableDetailModalProps) {
    const [isRunningReview, setIsRunningReview] = useState(false);
    const [reviewFeedback, setReviewFeedback] = useState<string | null>(null);
    const [reviewError, setReviewError] = useState<string | null>(null);

    useEffect(() => {
      setReviewFeedback(null);
      setReviewError(null);
    }, [deliverable?.id]);

    useEffect(() => {
      if (!deliverable) return;
      const handleKeyDown = (e: KeyboardEvent) => {
        if (e.key === 'Escape') onClose();
      };
      window.addEventListener('keydown', handleKeyDown);
      return () => window.removeEventListener('keydown', handleKeyDown);
    }, [deliverable, onClose]);

    const mergedWorkLogs = useMemo(() => {
      if (!deliverable) return [];
      const map = new Map<string, WorkLogEntry>();
      for (const w of deliverable.workLogs ?? []) map.set(w.id, w);
      for (const w of relatedWorkLogs) map.set(w.id, w);
      return Array.from(map.values());
    }, [deliverable, relatedWorkLogs]);

    const mergedHandoffs = useMemo(() => {
      if (!deliverable) return [];
      const map = new Map<string, HandoffRecord>();
      for (const h of deliverable.handoffRecords ?? []) map.set(h.id, h);
      for (const h of relatedHandoffs) map.set(h.id, h);
      return Array.from(map.values());
    }, [deliverable, relatedHandoffs]);

    if (!deliverable) return null;

    const assignedLabel = formatAgentNames(deliverable.agentIds, agents);
    const reportBody = deliverable.finalReport || deliverable.content;

    return (
      <div
        className="fixed inset-0 z-50 flex items-center justify-center bg-[#06040e]/75 p-4 backdrop-blur-sm"
        role="presentation"
        onClick={onClose}
      >
        <div
          role="dialog"
          aria-modal="true"
          aria-label={`저장 업무 상세: ${deliverable.title}`}
          className="flex max-h-[86vh] w-full max-w-2xl flex-col overflow-hidden rounded-xl border border-emerald-400/45 bg-[#101828] text-[#ede9fe] shadow-[0_12px_40px_rgba(0,0,0,0.65)]"
          onClick={(e) => e.stopPropagation()}
        >
          {/* Header */}
          <div className="flex items-start justify-between gap-3 border-b border-emerald-400/25 bg-[#132033] px-4 py-3 shrink-0">
            <div className="min-w-0 space-y-1">
              <div className="flex flex-wrap items-center gap-2">
                <FolderArchive className="h-4 w-4 shrink-0 text-emerald-300" />
                <h3 className="truncate text-sm font-bold text-emerald-50">
                  {deliverable.title}
                </h3>
                <span className="rounded border border-emerald-400/45 bg-emerald-500/15 px-1.5 py-0.5 text-[10px] font-semibold text-emerald-200 whitespace-nowrap">
                  {deliverable.kind === 'final_report'
                    ? '최종 보고서'
                    : '완료 결과물'}
                </span>
              </div>
              <div className="flex flex-wrap gap-x-3 gap-y-0.5 text-[11px] text-slate-300">
                <span>담당: {assignedLabel}</span>
                <span>저장: {formatDateTimeCompact(deliverable.savedAt)}</span>
                {deliverable.signedAt && (
                  <span className="text-emerald-200">
                    서명: {deliverable.signedBy ?? '관리자'} (
                    {formatDateTimeCompact(deliverable.signedAt)})
                  </span>
                )}
                {deliverable.updatedAt &&
                  deliverable.updatedAt !== deliverable.savedAt && (
                    <span>
                      갱신: {formatDateTimeCompact(deliverable.updatedAt)}
                    </span>
                  )}
              </div>
            </div>
            <div className="flex items-center gap-1.5 shrink-0">
              {onRunIndependentReview && (
                <button
                  type="button"
                  disabled={isRunningReview}
                  onClick={async () => {
                    setIsRunningReview(true);
                    setReviewError(null);
                    setReviewFeedback(null);
                    try {
                      const res = await onRunIndependentReview(deliverable.taskId);
                      if (!res.ok) {
                        setReviewError(res.error ?? '독립 검수 실행에 실패했습니다.');
                      } else if (res.review) {
                        setReviewFeedback(
                          res.review.reviewerChangedFromDefault
                            ? `검수 완료 (${res.review.reviewerSelectionReason})`
                            : `독립 검수가 완료되었습니다. (담당: ${res.review.reviewerId})`
                        );
                      }
                    } finally {
                      setIsRunningReview(false);
                    }
                  }}
                  title="완료 보고서 독립 검수 실행"
                  aria-label="완료 보고서 독립 검수 실행"
                  className="inline-flex items-center gap-1 rounded-md border border-indigo-400/60 bg-indigo-500/25 px-2.5 py-1 text-[11px] font-semibold text-indigo-100 hover:bg-indigo-500/40 disabled:opacity-50 cursor-pointer"
                >
                  <SearchCheck className="h-3.5 w-3.5" />
                  <span>{isRunningReview ? '검수 중...' : '검수'}</span>
                </button>
              )}
              {onRequestDeleteDeliverable && (
                <button
                  type="button"
                  onClick={() => onRequestDeleteDeliverable(deliverable)}
                  title="이 저장 업무 기록 삭제"
                  aria-label="이 저장 업무 기록 삭제"
                  className="inline-flex items-center gap-1 rounded-md border border-rose-400/35 bg-rose-500/15 px-2 py-1 text-[11px] font-medium text-rose-200 hover:border-rose-400/70 hover:bg-rose-500/25 cursor-pointer"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                  <span>삭제</span>
                </button>
              )}
              <button
                type="button"
                onClick={onClose}
                aria-label="저장 업무 상세 닫기"
                className="rounded-md border border-emerald-400/25 p-1 text-slate-300 hover:border-emerald-400/55 hover:text-white cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
          </div>

          {/* Body */}
          <div className="cc-scroll flex-1 min-h-0 space-y-3 p-4 text-xs">
            {reviewFeedback && (
              <div className="rounded-lg border border-emerald-400/40 bg-emerald-500/12 px-3 py-1.5 text-[11px] text-emerald-200">
                {reviewFeedback}
              </div>
            )}
            {reviewError && (
              <div className="rounded-lg border border-rose-400/45 bg-rose-500/15 px-3 py-1.5 text-[11px] text-rose-200">
                {reviewError}
              </div>
            )}

            <IndependentReviewPanel
              task={relatedTask}
              onResolveReviewDecision={onResolveReviewDecision}
            />

            {/* 1. 최종 결과 / 최종 보고서 */}
            <section className="rounded-lg border border-emerald-400/25 bg-[#0c1322] p-3 space-y-1.5">
              <div className="flex items-center gap-1.5 text-[11px] font-semibold text-emerald-200">
                <CheckCircle2 className="h-3.5 w-3.5" />
                <span>완료 결과 및 최종 결과 보고서</span>
              </div>
              <p className="whitespace-pre-wrap leading-relaxed text-slate-100">
                {reportBody}
              </p>
            </section>

            {/* 2. 결과물 저장 위치 및 참조 정보 */}
            <section className="rounded-lg border border-emerald-400/20 bg-[#0d1424] p-3 space-y-1.5">
              <div className="flex items-center gap-1.5 text-[11px] font-semibold text-emerald-200">
                <FileCode2 className="h-3.5 w-3.5" />
                <span>
                  실제 결과물 저장 위치 및 참조 정보 (
                  {deliverable.artifactReferences?.length ?? 0}건)
                </span>
              </div>
              {deliverable.exportedFilePath && (
                <div className="rounded border border-cyan-400/35 bg-cyan-500/10 px-2.5 py-1.5 font-mono text-[10.5px] text-cyan-200 break-all">
                  자료실 저장 보고서 ({deliverable.exportedFormat?.toUpperCase() ?? 'MD'}):{' '}
                  {deliverable.exportedFilePath}
                </div>
              )}
              {(deliverable.artifactReferences?.length ?? 0) === 0 ? (
                <div className="text-[11px] text-slate-400">
                  등록된 결과물 경로가 없습니다.
                </div>
              ) : (
                <ul className="space-y-1 font-mono text-[11px] text-emerald-200">
                  {deliverable.artifactReferences!.map((ref) => (
                    <li key={ref} className="break-all">
                      {ref}
                    </li>
                  ))}
                </ul>
              )}
            </section>

            {/* 3. 연결된 작업일지 */}
            <section className="space-y-2">
              <div className="flex items-center gap-1.5 text-[11.5px] font-semibold text-purple-200">
                <BookOpen className="h-3.5 w-3.5" />
                <span>연결된 작업일지 ({mergedWorkLogs.length}건)</span>
              </div>
              <WorkLogList entries={mergedWorkLogs} agents={agents} />
            </section>

            {/* 4. 연결된 인수인계 기록 */}
            <section className="space-y-2">
              <div className="flex items-center gap-1.5 text-[11.5px] font-semibold text-fuchsia-200">
                <ArrowRightLeft className="h-3.5 w-3.5" />
                <span>인수인계 기록 ({mergedHandoffs.length}건)</span>
              </div>
              <HandoffRecordList records={mergedHandoffs} agents={agents} />
            </section>
          </div>
        </div>
      </div>
    );
  }
);

function WorkLogList({
  entries,
  agents,
}: {
  entries: WorkLogEntry[];
  agents: AIAgentConfig[];
}) {
  if (entries.length === 0) {
    return (
      <div className="rounded-lg border border-dashed border-purple-400/20 bg-[#0f0c1e]/70 px-3 py-3 text-center text-[11px] text-slate-400">
        기록된 작업일지가 없습니다.
      </div>
    );
  }

  return (
    <div className="space-y-2">
      {entries.map((entry) => (
        <article
          key={entry.id}
          className="rounded-lg border border-purple-400/25 bg-[#120e24] p-3 space-y-2 text-[11px]"
        >
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-purple-400/15 pb-1.5">
            <span className="font-semibold text-purple-100">
              {entry.taskTitle}
            </span>
            <span className="font-mono text-[10px] text-slate-400">
              {formatDateTimeCompact(entry.workedAt)}
            </span>
          </div>

          <dl className="grid grid-cols-1 gap-1.5 sm:grid-cols-2">
            <div>
              <dt className="text-[10px] text-slate-400">담당 직원</dt>
              <dd className="text-slate-200">
                {formatAgentNames(entry.agentIds, agents)}
              </dd>
            </div>
            <div>
              <dt className="text-[10px] text-slate-400">
                최종 저장 위치 및 소스 버전
              </dt>
              <dd className="break-all font-mono text-emerald-200">
                {entry.artifactPath || '없음'}
                {entry.sourceVersion ? ` (${entry.sourceVersion})` : ''}
              </dd>
            </div>
            {entry.receivedInstruction && (
              <div className="sm:col-span-2">
                <dt className="text-[10px] text-slate-400">지시받은 내용</dt>
                <dd className="whitespace-pre-wrap text-purple-100/90">
                  {entry.receivedInstruction}
                </dd>
              </div>
            )}
            <div className="sm:col-span-2">
              <dt className="text-[10px] text-slate-400">실제 작업 내용</dt>
              <dd className="whitespace-pre-wrap text-slate-100">
                {entry.workSummary || '기록 없음'}
              </dd>
            </div>
            <div>
              <dt className="text-[10px] text-slate-400">수정한 파일</dt>
              <dd className="break-all font-mono text-[10.5px] text-slate-200">
                {entry.modifiedFiles.length > 0
                  ? entry.modifiedFiles.join(', ')
                  : '없음'}
              </dd>
            </div>
            <div>
              <dt className="text-[10px] text-slate-400">테스트 및 빌드 결과</dt>
              <dd className="whitespace-pre-wrap text-slate-200">
                {entry.testVerificationResult || '기록 없음'}
              </dd>
            </div>
            <div>
              <dt className="text-[10px] text-slate-400">미해결 오류</dt>
              <dd className="whitespace-pre-wrap text-rose-200/90">
                {entry.unresolvedErrors || '없음'}
              </dd>
            </div>
            <div>
              <dt className="text-[10px] text-slate-400">
                다음 담당자에게 전달할 사항
              </dt>
              <dd className="whitespace-pre-wrap text-cyan-200/90">
                {entry.handoffNoteForNextAgent || '없음'}
              </dd>
            </div>
          </dl>
        </article>
      ))}
    </div>
  );
}

function HandoffRecordList({
  records,
  agents,
}: {
  records: HandoffRecord[];
  agents: AIAgentConfig[];
}) {
  if (records.length === 0) {
    return (
      <div className="rounded-lg border border-dashed border-fuchsia-400/20 bg-[#120d22]/70 px-3 py-3 text-center text-[11px] text-slate-400">
        등록된 인수인계 기록이 없습니다.
      </div>
    );
  }

  return (
    <div className="space-y-2">
      {records.map((rec) => {
        const fromName =
          rec.fromAgentId === 'USER'
            ? '관리자'
            : formatAgentNames([rec.fromAgentId], agents);
        const toName = rec.toAgentId
          ? formatAgentNames([rec.toAgentId], agents)
          : '다음 담당자 미지정';
        const orderedByName = rec.orderedBy
          ? rec.orderedBy === 'USER'
            ? '관리자'
            : formatAgentNames([rec.orderedBy], agents)
          : null;
        return (
          <article
            key={rec.id}
            className="rounded-lg border border-fuchsia-400/25 bg-[#150f27] p-2.5 space-y-1.5 text-[11px]"
          >
            <div className="flex flex-wrap items-center justify-between gap-2 text-[10.5px]">
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="font-semibold text-fuchsia-200">
                  {fromName} → {toName}
                </span>
                {orderedByName && (
                  <span className="rounded border border-amber-400/35 bg-amber-500/10 px-1.5 py-0.5 text-[9.5px] text-amber-200">
                    지시: {orderedByName}
                  </span>
                )}
                {rec.acknowledgedByNextAgent && (
                  <span className="rounded border border-cyan-400/35 bg-cyan-500/10 px-1.5 py-0.5 text-[9.5px] text-cyan-200">
                    다음 담당자 확인 완료
                  </span>
                )}
              </div>
              <span className="font-mono text-[10px] text-slate-400">
                {formatDateTimeCompact(rec.createdAt)}
              </span>
            </div>
            {rec.reason && (
              <p className="text-[10.5px] text-amber-100/90">
                <span className="text-slate-400">사유: </span>
                {rec.reason}
              </p>
            )}
            {rec.summary && (
              <p className="whitespace-pre-wrap text-slate-100">
                <span className="text-slate-400">진행 요약: </span>
                {rec.summary}
              </p>
            )}
            {rec.nextAction && (
              <p className="whitespace-pre-wrap text-cyan-200/90">
                <span className="text-slate-400">후속 전달: </span>
                {rec.nextAction}
              </p>
            )}
            <div className="flex flex-wrap gap-x-3 gap-y-0.5 text-[10px] text-slate-400">
              {rec.workLogId && (
                <span className="font-mono text-purple-300">
                  연결 작업일지: {rec.workLogId}
                </span>
              )}
              {rec.artifactPath && (
                <span className="break-all font-mono text-emerald-200">
                  경로: {rec.artifactPath}
                </span>
              )}
            </div>
          </article>
        );
      })}
    </div>
  );
}
