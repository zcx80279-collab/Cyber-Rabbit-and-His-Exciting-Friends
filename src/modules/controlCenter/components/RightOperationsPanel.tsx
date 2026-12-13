import { memo, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Archive,
  CheckCircle2,
  ClipboardList,
  Download,
  Link2,
  PanelRightClose,
  Paperclip,
  Play,
  Plus,
  Trash2,
  X,
  XCircle,
} from 'lucide-react';
import { readFileAsAttachment } from '../engine/attachmentHelper.ts';
import {
  formatPipelinePreview,
  hydratePipelineConfigs,
  resolvePipelineTrackForTask,
} from '../engine/pipelineEngine.ts';
import {
  deriveTaskTitle,
  isOpenWorkOrderStatus,
} from '../engine/chatModePolicy.ts';
import type {
  AIAgentConfig,
  AIServiceId,
  ChatAttachment,
  ErrorRecord,
  HandoffRecord,
  PipelineConfigMap,
  ReferenceDocumentFormat,
  ReferenceProject,
  SavedDeliverable,
  TaskRecord,
  TaskStatus,
  WorkLogEntry,
} from '../types/controlCenter.ts';
import type { PendingApprovalAction } from './ApprovalModal.tsx';
import {
  getTaskDisplayGroup,
  getTaskStatusBarMeta,
  getTaskStatusMeta,
  type TaskDisplayGroup,
} from './controlCenterAssets.ts';
import {
  formatAgentNames,
  formatDateTimeCompact,
  SavedDeliverableDetailModal,
  WorkOrderDetailModal,
} from './WorkDetailModals.tsx';

interface RightOperationsPanelProps {
  agents: AIAgentConfig[];
  tasks: TaskRecord[];
  savedDeliverables: SavedDeliverable[];
  workLogs: WorkLogEntry[];
  handoffRecords: HandoffRecord[];
  errors: ErrorRecord[];
  lastSavedAt: string;
  linkedTaskId: string | null;
  pendingApproval: PendingApprovalAction | null;
  sessionApproved: boolean;
  onToggleSessionApproved: (next: boolean) => void;
  onApprovePending: () => void;
  onRejectPending: () => void;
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
  onDeleteTask: (taskId: string) => void;
  onDeleteSavedDeliverable: (deliverableId: string) => void;
  onClearAllSavedDeliverables?: () => void;
  onClearErrors?: () => void;
  onBackupWorkArchive: () => void;
  onCreateManualTask?: (params: {
    project: string;
    title: string;
    workerItems: Array<{ agentId: AIServiceId; instruction: string; model?: string }>;
    /** 작업자 미지정 시: 우체통 접수 → 자동 배정 → 즉시 실행 */
    autoDispatchInstruction?: string;
    priority?: 'urgent' | 'normal' | 'low';
    attachments?: ChatAttachment[];
  }) => Promise<void>;
  onExecuteManualTask?: (taskId: string) => void;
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
  onCollapseRight?: () => void;
  referenceProjects?: ReferenceProject[];
  defaultReportProjectId?: string | null;
  referenceStorageDir?: string | null;
  referenceReportFormat?: ReferenceDocumentFormat;
  pipelineConfigs?: PipelineConfigMap;
}

type TaskFilter = 'all' | TaskDisplayGroup;

const DISPLAY_GROUP_FILTER_META: ReadonlyArray<{
  id: TaskDisplayGroup;
  label: string;
  valueColor: string;
}> = [
  { id: 'waiting', label: '대기', valueColor: 'text-slate-200' },
  { id: 'in_progress', label: '진행', valueColor: 'text-cyan-300' },
  { id: 'review', label: '검토', valueColor: 'text-amber-300' },
];

export const RightOperationsPanel = memo(function RightOperationsPanel({
  agents,
  tasks,
  savedDeliverables,
  workLogs,
  handoffRecords,
  errors,
  lastSavedAt,
  linkedTaskId,
  pendingApproval,
  onApprovePending,
  onRejectPending,
  onLinkTaskForFollowUp,
  onUpdateTaskStatus,
  onAddWorkLog,
  onAddHandoffRecord,
  onCompleteAndArchiveTask,
  onSignAndArchiveTask,
  onDiscardTask,
  onDeleteTask,
  onDeleteSavedDeliverable,
  onClearAllSavedDeliverables,
  onClearErrors,
  onBackupWorkArchive,
  onCreateManualTask,
  onExecuteManualTask,
  onRestartTask,
  onAttachFilesToTask,
  onSubmitWorkConfirmation,
  onRunIndependentReview,
  onResolveReviewDecision,
  onForwardToTosuni,
  onCollapseRight,
  referenceProjects = [],
  defaultReportProjectId = null,
  referenceStorageDir = null,
  referenceReportFormat = 'md',
  pipelineConfigs,
}: RightOperationsPanelProps) {
  const [taskFilter, setTaskFilter] = useState<TaskFilter>('all');
  const [selectedTaskId, setSelectedTaskId] = useState<string | null>(null);
  const [showComposer, setShowComposer] = useState(false);
  const [composerTitle, setComposerTitle] = useState('');
  const [composerProject, setComposerProject] = useState('');
  const [composerDirective, setComposerDirective] = useState('');
  const [composerPriority, setComposerPriority] = useState<'auto' | 'urgent' | 'normal' | 'low'>('auto');
  const [selectedWorkerIds, setSelectedWorkerIds] = useState<AIServiceId[]>([]);
  const [workerInstructions, setWorkerInstructions] = useState<
    Partial<Record<AIServiceId, string>>
  >({});
  const [workerModels, setWorkerModels] = useState<
    Partial<Record<AIServiceId, string>>
  >({});
  const [composerBusy, setComposerBusy] = useState(false);
  const [composerAttachments, setComposerAttachments] = useState<ChatAttachment[]>([]);
  const [composerAttachmentError, setComposerAttachmentError] = useState<string | null>(null);
  const [selectedDeliverableId, setSelectedDeliverableId] = useState<
    string | null
  >(null);
  const [showErrorsModal, setShowErrorsModal] = useState(false);
  const [pendingDeleteTarget, setPendingDeleteTarget] = useState<
    | { kind: 'task'; id: string; title: string }
    | { kind: 'deliverable'; id: string; title: string }
    | { kind: 'all_deliverables'; title: string }
    | null
  >(null);

  const archivedTaskIds = useMemo(
    () => new Set(savedDeliverables.map((d) => d.taskId)),
    [savedDeliverables]
  );

  // Signed/archived tasks move out of the active Work Orders list into Work Archive
  const visibleTasks = useMemo(
    () =>
      tasks.filter((task) => !task.signedAt && !archivedTaskIds.has(task.id)),
    [tasks, archivedTaskIds]
  );

  const taskCounts = useMemo(
    () =>
      visibleTasks.reduce<Record<TaskDisplayGroup, number>>(
        (acc, task) => {
          const group = getTaskDisplayGroup(task.status);
          acc[group] += 1;
          return acc;
        },
        {
          waiting: 0,
          in_progress: 0,
          review: 0,
        }
      ),
    [visibleTasks]
  );

  const filteredTasks = useMemo(
    () =>
      visibleTasks.filter((task) => {
        if (taskFilter === 'all') return true;
        return getTaskDisplayGroup(task.status) === taskFilter;
      }),
    [visibleTasks, taskFilter]
  );

  const selectedTask = useMemo(
    () =>
      selectedTaskId
        ? visibleTasks.find((t) => t.id === selectedTaskId) ?? null
        : null,
    [selectedTaskId, visibleTasks]
  );

  const selectedDeliverable = useMemo(
    () =>
      selectedDeliverableId
        ? savedDeliverables.find((d) => d.id === selectedDeliverableId) ?? null
        : null,
    [selectedDeliverableId, savedDeliverables]
  );

  const workLogCountByTask = useMemo(() => {
    const map = new Map<string, number>();
    for (const entry of workLogs) {
      map.set(entry.taskId, (map.get(entry.taskId) ?? 0) + 1);
    }
    return map;
  }, [workLogs]);

  const handoffCountByTask = useMemo(() => {
    const map = new Map<string, number>();
    for (const rec of handoffRecords) {
      map.set(rec.taskId, (map.get(rec.taskId) ?? 0) + 1);
    }
    return map;
  }, [handoffRecords]);

  const selectedDeliverableWorkLogs = useMemo(
    () =>
      selectedDeliverable
        ? workLogs.filter((w) => w.taskId === selectedDeliverable.taskId)
        : [],
    [selectedDeliverable, workLogs]
  );

  const selectedDeliverableHandoffs = useMemo(
    () =>
      selectedDeliverable
        ? handoffRecords.filter((h) => h.taskId === selectedDeliverable.taskId)
        : [],
    [selectedDeliverable, handoffRecords]
  );

  const formattedLastSavedAt = useMemo(
    () => new Date(lastSavedAt).toLocaleTimeString('ko-KR'),
    [lastSavedAt]
  );

  return (
    <>
      <aside
        className="cc-right-column cc-right-col"
        aria-label="업무 지시 및 업무 저장 패널"
      >
        {/* TOP PANEL: 업무 지시 (Work Orders) */}
        <section
          className="cc-panel cc-right-panel-orders"
          aria-label="업무 지시 목록"
        >
          <div className="flex items-center justify-between gap-2 border-b border-purple-400/25 bg-[#1b1433]/85 px-3 py-2 shrink-0">
            <div className="flex items-center gap-1.5 min-w-0">
              <ClipboardList className="h-3.5 w-3.5 shrink-0 text-purple-300" />
              <h2 className="truncate text-xs font-bold tracking-wide text-purple-100">
                업무 지시
              </h2>
              <span className="font-mono text-[10px] tabular-nums text-purple-300/80">
                {visibleTasks.length}
              </span>
            </div>

            <div className="flex items-center gap-1 shrink-0">
              {onCreateManualTask && (
                <button
                  type="button"
                  onClick={() => setShowComposer((prev) => !prev)}
                  className="inline-flex items-center gap-1 rounded-md border border-purple-400/50 bg-purple-600/30 px-2 py-0.5 text-[10.5px] font-semibold text-purple-100 hover:bg-purple-500/45 cursor-pointer"
                >
                  <Plus className="h-3 w-3" />
                  <span>{showComposer ? '닫기' : '업무 작성'}</span>
                </button>
              )}
              {onCollapseRight && (
                <button
                  type="button"
                  onClick={onCollapseRight}
                  title="우측 패널 접기"
                  aria-label="우측 패널 접기"
                  className="rounded-md border border-purple-400/25 bg-[#17122b] p-1 text-slate-300 hover:border-purple-400/55 hover:text-white cursor-pointer"
                >
                  <PanelRightClose className="h-3 w-3" />
                </button>
              )}
            </div>
          </div>

          {/* 관리자 직접 업무 지시서 작성 모달 (예약 등록) */}
          {showComposer && onCreateManualTask && (
            <div
              className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 backdrop-blur-sm p-4"
              role="dialog"
              aria-modal="true"
              aria-label="업무 지시서 작성"
            >
              <div className="w-full max-w-2xl max-h-[85vh] flex flex-col rounded-xl border border-purple-400/45 bg-[#120d26] shadow-2xl overflow-hidden">
                <div className="flex items-center justify-between border-b border-purple-400/25 px-4 py-3 bg-[#181233]">
                  <div className="text-sm font-bold text-purple-100">📋 새 업무 지시서 작성</div>
                  <button
                    type="button"
                    onClick={() => setShowComposer(false)}
                    className="rounded border border-slate-500/40 px-2 py-0.5 text-xs text-slate-300 hover:text-white cursor-pointer"
                  >
                    닫기
                  </button>
                </div>

                <div className="p-4 space-y-4 overflow-y-auto cc-scroll flex-1">
                  <div className="space-y-1.5">
                    <span className="block text-xs font-semibold text-purple-200">작업 대상 (필수)</span>
                    <div className="flex flex-wrap gap-1.5">
                      {[['os', 'OS'], ['diary', '다이어리'], ['lovey', '러비러비톡'], ['etc', '검색/조사']].map(([id, label]) => (
                        <button
                          key={id}
                          type="button"
                          aria-pressed={composerProject === id}
                          onClick={() => setComposerProject(id)}
                          className={`rounded-md border px-3 py-1 text-xs font-medium cursor-pointer ${
                            composerProject === id
                              ? 'border-cyan-400/70 bg-cyan-500/25 text-cyan-100'
                              : 'border-purple-400/25 bg-[#17122d] text-slate-300 hover:border-purple-400/50'
                          }`}
                        >
                          {label}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div className="space-y-1.5">
                    <label className="block text-xs font-semibold text-purple-200">
                      업무 지시서 제목
                    </label>
                    <input
                      type="text"
                      value={composerTitle}
                      onChange={(e) => setComposerTitle(e.target.value)}
                      placeholder="업무 지시서 제목을 입력하세요"
                      className="w-full rounded-lg border border-purple-400/35 bg-[#0c091a] px-3 py-2 text-sm text-white placeholder:text-slate-500 focus:border-purple-400 focus:outline-none"
                    />
                  </div>

                  <div className="space-y-1.5">
                    <label className="block text-xs font-semibold text-purple-200">
                      지시사항 내용
                    </label>
                    <textarea
                      rows={6}
                      value={composerDirective}
                      onChange={(e) => setComposerDirective(e.target.value)}
                      placeholder="모든 작업자에게 공통으로 전달할 지시사항을 자세히 입력하세요..."
                      className="w-full resize-y rounded-lg border border-purple-400/35 bg-[#0c091a] px-3 py-2 text-sm text-white placeholder:text-slate-500 focus:border-purple-400 focus:outline-none"
                    />
                  </div>

                  <div className="space-y-2">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-semibold text-purple-200">
                        첨부파일 ({composerAttachments.length}건)
                      </span>
                      <label className="inline-flex items-center gap-1 rounded border border-purple-400/40 bg-purple-500/15 px-2.5 py-1 text-[11px] font-medium text-purple-100 hover:bg-purple-500/25 cursor-pointer">
                        <Paperclip className="h-3 w-3" />
                        <span>파일 첨부</span>
                        <input
                          type="file"
                          multiple
                          className="hidden"
                          onChange={async (e) => {
                            const files = Array.from(e.target.files ?? []);
                            if (files.length === 0) return;
                            setComposerAttachmentError(null);
                            try {
                              const read = await Promise.all(files.map(readFileAsAttachment));
                              setComposerAttachments((prev) => [...prev, ...read]);
                            } catch (err) {
                              setComposerAttachmentError(
                                err instanceof Error ? err.message : '첨부파일 읽기에 실패했습니다.'
                              );
                            } finally {
                              e.target.value = '';
                            }
                          }}
                        />
                      </label>
                    </div>
                    {composerAttachmentError && (
                      <div className="text-[11px] text-rose-300">{composerAttachmentError}</div>
                    )}
                    {composerAttachments.length > 0 && (
                      <div className="flex flex-wrap gap-1.5">
                        {composerAttachments.map((att) => (
                          <span
                            key={att.id}
                            className="inline-flex items-center gap-1.5 rounded border border-purple-400/35 bg-[#1a1330] px-2 py-0.5 text-[11px] text-purple-100"
                          >
                            <span className="max-w-[180px] truncate">{att.name}</span>
                            <span className="text-slate-400">({att.sizeBytes}B)</span>
                            <button
                              type="button"
                              aria-label={`${att.name} 첨부 제거`}
                              onClick={() =>
                                setComposerAttachments((prev) =>
                                  prev.filter((item) => item.id !== att.id)
                                )
                              }
                              className="text-slate-400 hover:text-rose-300 cursor-pointer"
                            >
                              <X className="h-3 w-3" />
                            </button>
                          </span>
                        ))}
                      </div>
                    )}
                  </div>

                  <label className="flex items-center gap-2 text-xs font-semibold text-purple-200">
                    우선순위
                    <select
                      value={composerPriority}
                      onChange={(e) => setComposerPriority(e.target.value as 'auto' | 'urgent' | 'normal' | 'low')}
                      className="rounded border border-purple-400/35 bg-[#0c091a] px-2 py-1 text-xs text-purple-100 focus:border-purple-400 focus:outline-none"
                    >
                      <option value="auto">자동 (구글 AI 분류)</option>
                      <option value="urgent">긴급</option>
                      <option value="normal">보통</option>
                      <option value="low">낮음</option>
                    </select>
                    <span className="font-normal text-slate-400">대기 중인 업무는 이 순서대로 전달됩니다.</span>
                  </label>

                  <div className="space-y-2">
                    <div className="text-xs font-semibold text-purple-200">
                      작업자 선택 (선택 안 하면 우체통으로 접수 → 자동 배정 ·2명 이상 선택 시 작업자별 개별 업무 입력)
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                      {agents.map((agent) => {
                        const selected = selectedWorkerIds.includes(agent.id);
                        return (
                          <button
                            key={agent.id}
                            type="button"
                            onClick={() =>
                              setSelectedWorkerIds((prev) =>
                                prev.includes(agent.id)
                                  ? prev.filter((id) => id !== agent.id)
                                  : [...prev, agent.id]
                              )
                            }
                            className={`rounded-md border px-3 py-1 text-xs font-medium cursor-pointer ${
                              selected
                                ? 'border-cyan-400/70 bg-cyan-500/25 text-cyan-100'
                                : 'border-purple-400/25 bg-[#17122d] text-slate-300 hover:border-purple-400/50'
                            }`}
                          >
                            {agent.name}
                          </button>
                        );
                      })}
                    </div>
                    {selectedWorkerIds.length === 0 && (() => {
                      const hydrated = hydratePipelineConfigs(pipelineConfigs);
                      const trackId = resolvePipelineTrackForTask({
                        project: composerProject,
                        title: composerTitle,
                        instruction: composerDirective,
                      });
                      const active = hydrated[trackId];
                      if (!active.enabled || active.stages.length === 0) return null;
                      return (
                        <div className="rounded-lg border border-cyan-400/30 bg-[#0d1424] px-2.5 py-1.5 text-[11px] text-cyan-100">
                          <span className="font-semibold text-cyan-300">
                            적용 파이프라인 ({active.name}):
                          </span>{' '}
                          {formatPipelinePreview(active, agents)}
                        </div>
                      );
                    })()}
                  </div>

                  {selectedWorkerIds.length > 0 && (
                    <div className="space-y-3">
                      {selectedWorkerIds.map((workerId, idx) => {
                        const worker = agents.find((a) => a.id === workerId);
                        const models = worker?.probe?.modelCatalog?.models ?? [];
                        return (
                          <div key={workerId} className="space-y-1.5 rounded-lg border border-purple-400/20 bg-[#0f0b20] p-3">
                            <div className="flex items-center justify-between gap-2">
                              <div className="text-xs font-semibold text-cyan-200">
                                {selectedWorkerIds.length > 1
                                  ? `${idx + 1}순위 · ${worker?.name ?? workerId} 업무 내용`
                                  : `${worker?.name ?? workerId} 업무 내용`}
                              </div>
                              {models.length > 0 && (
                                <select
                                  aria-label={`${worker?.name ?? workerId} 모델 선택`}
                                  value={workerModels[workerId] ?? ''}
                                  onChange={(e) =>
                                    setWorkerModels((prev) => ({
                                      ...prev,
                                      [workerId]: e.target.value,
                                    }))
                                  }
                                  className="rounded border border-purple-400/35 bg-[#0c091a] px-2 py-1 text-xs text-purple-100 focus:border-purple-400 focus:outline-none"
                                >
                                  <option value="">기본 모델</option>
                                  {models.map((m) => (
                                    <option key={m.id} value={m.id}>
                                      {m.label}
                                    </option>
                                  ))}
                                </select>
                              )}
                            </div>
                            <textarea
                              rows={5}
                              value={workerInstructions[workerId] ?? ''}
                              onChange={(e) =>
                                setWorkerInstructions((prev) => ({
                                  ...prev,
                                  [workerId]: e.target.value,
                                }))
                              }
                              placeholder={`${worker?.name ?? workerId}에게 맡길 업무 내용을 자세히 입력하세요...`}
                              className="w-full resize-y rounded-md border border-purple-400/30 bg-[#0c091a] px-3 py-2 text-xs text-slate-100 placeholder:text-slate-500 focus:border-purple-400 focus:outline-none"
                            />
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>

                <div className="flex items-center justify-end gap-2 border-t border-purple-400/25 px-4 py-3 bg-[#181233]">
                  <button
                    type="button"
                    onClick={() => setShowComposer(false)}
                    className="rounded-md border border-slate-500/40 bg-slate-700/25 px-3.5 py-1.5 text-xs text-slate-300 hover:text-white cursor-pointer"
                  >
                    취소
                  </button>
                  <button
                    type="button"
                    disabled={
                      composerBusy ||
                      !composerProject ||
                      (selectedWorkerIds.length === 0 && !composerDirective.trim()) ||
                      (selectedWorkerIds.length > 0 &&
                        !composerDirective.trim() &&
                        selectedWorkerIds.every(
                          (id) => !(workerInstructions[id] ?? '').trim()
                        ))
                    }
                  onClick={async () => {
                    setComposerBusy(true);
                    try {
                      if (selectedWorkerIds.length === 0) {
                        // 지정 AI 없음 → 우체통 접수 후 자동 배정·배달
                        void onCreateManualTask({
                          project: composerProject,
                          title: composerTitle.trim(),
                          workerItems: [],
                          autoDispatchInstruction: composerDirective.trim(),
                          priority: composerPriority === 'auto' ? undefined : composerPriority,
                          attachments: composerAttachments.length > 0 ? composerAttachments : undefined,
                        });
                        setComposerProject('');
                        setComposerTitle('');
                        setComposerDirective('');
                        setComposerPriority('auto');
                        setComposerAttachments([]);
                        setComposerAttachmentError(null);
                        setShowComposer(false);
                        return;
                      }
                      await onCreateManualTask({
                        project: composerProject,
                        title: composerTitle.trim() || '업무 지시서',
                        workerItems: selectedWorkerIds
                          .map((id) => ({
                            agentId: id,
                            instruction: [
                              composerDirective.trim()
                                ? `[지시사항]\n${composerDirective.trim()}`
                                : '',
                              (workerInstructions[id] ?? '').trim(),
                            ]
                              .filter(Boolean)
                              .join('\n\n'),
                            model: workerModels[id] || undefined,
                          }))
                          .filter((w) => w.instruction.length > 0),
                        priority: composerPriority === 'auto' ? undefined : composerPriority,
                        attachments: composerAttachments.length > 0 ? composerAttachments : undefined,
                      });
                      setComposerAttachments([]);
                      setComposerAttachmentError(null);
                      setComposerProject('');
                      setComposerTitle('');
                      setComposerDirective('');
                        setComposerPriority('auto');
                      setSelectedWorkerIds([]);
                      setWorkerInstructions({});
                      setWorkerModels({});
                      setShowComposer(false);
                    } finally {
                      setComposerBusy(false);
                    }
                  }}
                  className="rounded border border-emerald-400/60 bg-emerald-600/75 px-3 py-1 text-[10.5px] font-semibold text-white hover:bg-emerald-500 disabled:opacity-40 cursor-pointer"
                >
                  {selectedWorkerIds.length === 0 ? '우체통 접수 (자동 배정)' : '예약 등록'}
                </button>
              </div>
            </div>
            </div>
          )}

          {/* Inline Approval Box (only rendered when an approval is actually pending) */}
          {pendingApproval && (
            <div className="mx-2.5 mt-2 shrink-0 space-y-1.5 rounded-lg border border-amber-400/50 bg-amber-500/12 p-2 text-[10.5px]">
              <div className="truncate font-semibold text-amber-200">
                승인 대기: {pendingApproval.title}
              </div>
              <div className="line-clamp-1 font-mono text-[10px] text-slate-200">
                {pendingApproval.promptPreview}
              </div>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={onApprovePending}
                  className="flex-1 rounded border border-purple-400 bg-purple-600/85 py-0.5 text-[10px] font-semibold text-white hover:bg-purple-500 cursor-pointer"
                >
                  승인
                </button>
                <button
                  type="button"
                  onClick={onRejectPending}
                  className="flex-1 rounded border border-purple-400/30 bg-[#1b1533] py-0.5 text-[10px] font-medium text-slate-200 hover:bg-[#251d44] cursor-pointer"
                >
                  거절
                </button>
              </div>
            </div>
          )}

          {/* 3-Group Simplified Status Filter Bar (대기 / 진행 / 검토) */}
          <div className="grid grid-cols-3 gap-1 border-b border-purple-400/15 px-2.5 py-2 text-center shrink-0">
            {DISPLAY_GROUP_FILTER_META.map((item) => {
              const active = taskFilter === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() =>
                    setTaskFilter((prev) => (prev === item.id ? 'all' : item.id))
                  }
                  className={`flex items-center justify-between rounded-md border px-2 py-1 transition-colors cursor-pointer ${
                    active
                      ? 'border-purple-400 bg-purple-500/25'
                      : 'border-purple-400/15 bg-[#141028] hover:border-purple-400/40'
                  }`}
                >
                  <span className="truncate text-[10px] font-medium text-slate-200">
                    {item.label}
                  </span>
                  <span
                    className={`font-mono text-[10.5px] font-bold tabular-nums ${item.valueColor}`}
                  >
                    {taskCounts[item.id]}
                  </span>
                </button>
              );
            })}
          </div>

          {/* Independent Scroll Task List */}
          <div className="cc-scroll flex-1 min-h-0 space-y-1.5 p-2.5">
            {filteredTasks.length === 0 ? (
              <div className="rounded-lg border border-dashed border-purple-400/20 bg-[#130f25]/60 px-2.5 py-4 text-center text-[11px] text-slate-400">
                {visibleTasks.length === 0
                  ? '등록된 업무가 없습니다.'
                  : '해당 상태의 업무가 없습니다.'}
              </div>
            ) : (
              filteredTasks.map((task) => {
                const meta = getTaskStatusMeta(task.status);
                const displayGroup = getTaskDisplayGroup(task.status);
                const title = task.title ?? deriveTaskTitle(task.commandText);
                const assignedLabel = formatAgentNames(
                  task.assignedAgentIds,
                  agents,
                  task.targetAiId ?? task.centralLeadAtCreation
                );
                const followUpCount = task.followUpNotes?.length ?? 0;
                const isLinked = linkedTaskId === task.id;
                const canLink = isOpenWorkOrderStatus(task.status);
                const isReviewPending = displayGroup === 'review';

                return (
                  <div
                    key={task.id}
                    role="button"
                    tabIndex={0}
                    onClick={() => setSelectedTaskId(task.id)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault();
                        setSelectedTaskId(task.id);
                      }
                    }}
                    className={`rounded-lg border p-2 text-[11px] transition-colors cursor-pointer ${
                      isLinked
                        ? 'border-cyan-400/65 bg-[#161a34]'
                        : 'border-purple-400/20 bg-[#141028] hover:border-purple-400/50 hover:bg-[#191433]'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-1.5">
                      <span className="min-w-0 truncate font-semibold text-slate-100">
                        {title}
                      </span>
                      <span
                        key={task.status}
                        className={`shrink-0 rounded border px-1.5 py-0.5 text-[9px] font-semibold whitespace-nowrap cc-status-transition ${meta.badge}`}
                      >
                        {meta.shortLabel}
                      </span>
                    </div>

                    <div className="mt-1 flex items-center justify-between gap-1.5 text-[10px] text-slate-400">
                      <span className="truncate">{assignedLabel}</span>
                      <span className="shrink-0 font-mono tabular-nums text-[9.5px]">
                        {formatDateTimeCompact(task.createdAt)}
                      </span>
                    </div>

                    <div className="mt-1 flex items-center justify-between gap-1.5">
                      <p className="min-w-0 flex-1 truncate text-[10.5px] text-slate-300/90">
                        {task.commandText}
                      </p>

                      <div className="flex shrink-0 items-center gap-1">
                        {onExecuteManualTask &&
                          (task.status === 'QUEUED' ||
                            task.status === 'BLOCKED' ||
                            task.status === 'STOPPED') && (
                            <button
                              type="button"
                              title="업무 지시서 실행 (다른 업무가 진행 중이면 대기열에 추가됨)"
                              onClick={(e) => {
                                e.stopPropagation();
                                onExecuteManualTask(task.id);
                              }}
                              className="inline-flex items-center gap-0.5 rounded border border-emerald-400/60 bg-emerald-600/30 px-1.5 py-0.5 text-[9.5px] font-semibold text-emerald-100 hover:bg-emerald-500/45 whitespace-nowrap cursor-pointer"
                            >
                              <Play className="h-2.5 w-2.5" />
                              <span>실행</span>
                            </button>
                          )}
                        {followUpCount > 0 && (
                          <span className="rounded border border-cyan-400/35 bg-cyan-500/12 px-1 py-0.2 font-mono text-[9px] text-cyan-200 whitespace-nowrap">
                            추가 {followUpCount}
                          </span>
                        )}
                        {canLink && (
                          <button
                            type="button"
                            title="이 업무에 추가 설명/수정 요청 연결"
                            onClick={(e) => {
                              e.stopPropagation();
                              onLinkTaskForFollowUp(task.id);
                            }}
                            className={`inline-flex items-center gap-0.5 rounded border px-1 py-0.2 text-[9px] font-medium whitespace-nowrap cursor-pointer ${
                              isLinked
                                ? 'border-cyan-400/60 bg-cyan-500/20 text-cyan-200'
                                : 'border-purple-400/30 bg-purple-500/10 text-purple-200 hover:border-purple-400/60'
                            }`}
                          >
                            <Link2 className="h-2.5 w-2.5" />
                            <span>{isLinked ? '연결됨' : '연결'}</span>
                          </button>
                        )}
                        <button
                          type="button"
                          title="업무 지시 삭제"
                          aria-label={`${title} 업무 지시 삭제`}
                          onClick={(e) => {
                            e.stopPropagation();
                            setPendingDeleteTarget({ kind: 'task', id: task.id, title });
                          }}
                          className="inline-flex items-center justify-center rounded border border-rose-400/25 bg-rose-500/10 p-0.5 text-rose-300/85 hover:border-rose-400/65 hover:bg-rose-500/25 hover:text-rose-100 cursor-pointer"
                        >
                          <Trash2 className="h-2.5 w-2.5" />
                        </button>
                      </div>
                    </div>

                    {/* Administrator Sign / Discard Controls for Review-Pending Tasks */}
                    {isReviewPending &&
                      onSignAndArchiveTask &&
                      onDiscardTask && (
                        <div className="mt-1.5 flex items-center justify-end gap-1 border-t border-purple-400/15 pt-1.5">
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              onSignAndArchiveTask({ taskId: task.id });
                              if (selectedTaskId === task.id) {
                                setSelectedTaskId(null);
                              }
                            }}
                            className="inline-flex items-center gap-0.5 rounded border border-emerald-400/55 bg-emerald-600/25 px-2 py-0.5 text-[9.5px] font-semibold text-emerald-100 hover:bg-emerald-500/35 whitespace-nowrap cursor-pointer"
                          >
                            <CheckCircle2 className="h-2.5 w-2.5" />
                            <span>서명</span>
                          </button>
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              onDiscardTask(task.id);
                              if (selectedTaskId === task.id) {
                                setSelectedTaskId(null);
                              }
                            }}
                            className="inline-flex items-center gap-0.5 rounded border border-rose-400/50 bg-rose-500/20 px-2 py-0.5 text-[9.5px] font-semibold text-rose-100 hover:bg-rose-500/30 whitespace-nowrap cursor-pointer"
                          >
                            <XCircle className="h-2.5 w-2.5" />
                            <span>폐기</span>
                          </button>
                        </div>
                      )}

                    {/* Visual Status Bar / Progress Indicator with smooth color & fade transition */}
                    {(() => {
                      const barMeta = getTaskStatusBarMeta(meta.category);
                      return (
                        <div className="mt-1.5">
                          <div className="h-1.5 w-full overflow-hidden rounded-full bg-[#0d091a]">
                            <div
                              key={meta.category}
                              className={`h-full cc-status-transition ${barMeta.barColor}`}
                              style={{ width: barMeta.widthPercent }}
                            />
                          </div>
                        </div>
                      );
                    })()}
                  </div>
                );
              })
            )}

            {errors.length > 0 && (
              <div
                role="button"
                tabIndex={0}
                onClick={() => setShowErrorsModal(true)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    setShowErrorsModal(true);
                  }
                }}
                title="클릭하여 오류 상세 내용 보기"
                className="rounded-lg border border-rose-500/35 bg-rose-950/25 p-2 text-[10px] text-rose-200 transition-colors hover:border-rose-400/65 hover:bg-rose-950/40 cursor-pointer"
              >
                <div className="flex items-center justify-between gap-1.5 font-semibold">
                  <div className="flex items-center gap-1 min-w-0">
                    <AlertTriangle className="h-3 w-3 shrink-0 text-rose-400" />
                    <span>최근 오류 ({errors.length}건)</span>
                  </div>
                  <div className="flex items-center gap-1 shrink-0">
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        setShowErrorsModal(true);
                      }}
                      title="오류 상세 내용 보기"
                      className="inline-flex items-center gap-0.5 rounded border border-rose-400/40 bg-rose-500/15 px-1.5 py-0.5 text-[9.5px] font-semibold text-rose-100 hover:border-rose-300/75 hover:bg-rose-500/25 cursor-pointer"
                    >
                      <span>내용 보기</span>
                    </button>
                    {onClearErrors && (
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          setShowErrorsModal(false);
                          onClearErrors();
                        }}
                        title="최근 오류 기록 삭제"
                        className="inline-flex items-center gap-0.5 rounded border border-rose-400/40 bg-rose-500/15 px-1.5 py-0.5 text-[9.5px] font-semibold text-rose-100 hover:border-rose-300/75 hover:bg-rose-500/25 cursor-pointer"
                      >
                        <Trash2 className="h-2.5 w-2.5" />
                        <span>삭제</span>
                      </button>
                    )}
                  </div>
                </div>
                <div className="mt-1 line-clamp-2 break-words text-rose-200/90">
                  [{errors[0].code}] {errors[0].message}
                </div>
                <div className="mt-1 text-[9.5px] text-rose-300/75">
                  클릭하여 전체 내용 확인
                </div>
              </div>
            )}
          </div>
        </section>

        {/* BOTTOM PANEL: 업무 저장 (Work Archive — Completed Tasks Only, 1 Card Per Task) */}
        <section
          className="cc-panel cc-right-panel-archive"
          aria-label="업무 저장 목록"
        >
          <div className="flex items-center justify-between gap-2 border-b border-emerald-400/25 bg-[#112030]/90 px-3 py-2 shrink-0">
            <div className="flex items-center gap-1.5 min-w-0">
              <Archive className="h-3.5 w-3.5 shrink-0 text-emerald-300" />
              <h2 className="truncate text-xs font-bold tracking-wide text-emerald-100">
                업무 저장
              </h2>
              <span className="font-mono text-[10px] tabular-nums text-emerald-300/80">
                {savedDeliverables.length}
              </span>
            </div>
            <div className="flex items-center gap-1.5 shrink-0">
              <button
                type="button"
                onClick={onBackupWorkArchive}
                title="업무 기록, 작업일지, 결과물, 인수인계 기록 백업 (저장 위치 선택)"
                className="inline-flex items-center gap-1 rounded border border-emerald-400/45 bg-emerald-500/15 px-1.5 py-0.5 text-[9.5px] font-semibold text-emerald-100 hover:border-emerald-300/75 hover:bg-emerald-500/25 whitespace-nowrap cursor-pointer"
              >
                <Download className="h-2.5 w-2.5" />
                <span>백업</span>
              </button>
              {onClearAllSavedDeliverables && (
                <button
                  type="button"
                  disabled={savedDeliverables.length === 0}
                  onClick={() =>
                    setPendingDeleteTarget({
                      kind: 'all_deliverables',
                      title: `업무 저장 전체 (${savedDeliverables.length}건)`,
                    })
                  }
                  title="저장된 업무 기록 전체 삭제"
                  className="inline-flex items-center gap-1 rounded border border-rose-400/45 bg-rose-500/15 px-1.5 py-0.5 text-[9.5px] font-semibold text-rose-100 hover:border-rose-300/75 hover:bg-rose-500/25 disabled:opacity-40 disabled:cursor-not-allowed whitespace-nowrap cursor-pointer"
                >
                  <Trash2 className="h-2.5 w-2.5" />
                  <span>전체 삭제</span>
                </button>
              )}
              <span
                className="shrink-0 font-mono text-[9.5px] tabular-nums text-slate-400"
                title="마지막 저장 동기화 시각"
              >
                {formattedLastSavedAt}
              </span>
            </div>
          </div>

          {/* Independent Scroll Archive List */}
          <div className="cc-scroll flex-1 min-h-0 space-y-1.5 p-2.5">
            {savedDeliverables.length === 0 ? (
              <div className="rounded-lg border border-dashed border-emerald-400/20 bg-[#0d1624]/70 px-2.5 py-4 text-center text-[11px] text-slate-400">
                서명된 업무 기록이 없습니다.
              </div>
            ) : (
              savedDeliverables.map((item) => {
                const assignedLabel = formatAgentNames(item.agentIds, agents);
                const wlCount = Math.max(
                  item.workLogs?.length ?? 0,
                  workLogCountByTask.get(item.taskId) ?? 0
                );
                const hoCount = Math.max(
                  item.handoffRecords?.length ?? 0,
                  handoffCountByTask.get(item.taskId) ?? 0
                );
                const refCount = item.artifactReferences?.length ?? 0;

                return (
                  <div
                    key={item.id}
                    role="button"
                    tabIndex={0}
                    onClick={() => setSelectedDeliverableId(item.id)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault();
                        setSelectedDeliverableId(item.id);
                      }
                    }}
                    className="rounded-lg border border-emerald-400/20 bg-[#0e1928] p-2 text-[11px] transition-colors hover:border-emerald-400/50 hover:bg-[#132236] cursor-pointer"
                  >
                    <div className="flex items-center justify-between gap-1.5">
                      <div className="flex min-w-0 items-center gap-1.5">
                        <CheckCircle2 className="h-3 w-3 shrink-0 text-emerald-300" />
                        <span className="truncate font-semibold text-emerald-50">
                          {item.title}
                        </span>
                      </div>
                      <div className="flex shrink-0 items-center gap-1">
                        <span className="rounded border border-emerald-400/35 bg-emerald-500/12 px-1 py-0.2 text-[9px] text-emerald-200 whitespace-nowrap">
                          {item.kind === 'final_report'
                            ? '최종 보고서'
                            : '완료 결과물'}
                        </span>
                        <button
                          type="button"
                          title="저장된 업무 기록 삭제"
                          aria-label={`${item.title} 저장된 업무 기록 삭제`}
                          onClick={(e) => {
                            e.stopPropagation();
                            setPendingDeleteTarget({
                              kind: 'deliverable',
                              id: item.id,
                              title: item.title,
                            });
                          }}
                          className="inline-flex items-center justify-center rounded border border-rose-400/25 bg-rose-500/10 p-0.5 text-rose-300/85 hover:border-rose-400/65 hover:bg-rose-500/25 hover:text-rose-100 cursor-pointer"
                        >
                          <Trash2 className="h-2.5 w-2.5" />
                        </button>
                      </div>
                    </div>

                    <div className="mt-1 flex items-center justify-between gap-1.5 text-[10px] text-slate-400">
                      <span className="truncate">{assignedLabel}</span>
                      <span className="shrink-0 font-mono tabular-nums text-[9.5px]">
                        {formatDateTimeCompact(item.updatedAt ?? item.savedAt)}
                      </span>
                    </div>

                    <p className="mt-1 truncate text-[10.5px] text-slate-300/90">
                      {item.finalReport || item.content}
                    </p>

                    {(wlCount > 0 || hoCount > 0 || refCount > 0) && (
                      <div className="mt-1 flex flex-wrap items-center gap-1 font-mono text-[9px] text-slate-300">
                        {wlCount > 0 && (
                          <span className="rounded border border-purple-400/30 bg-purple-500/12 px-1 py-0.2 text-purple-200">
                            작업일지 {wlCount}
                          </span>
                        )}
                        {hoCount > 0 && (
                          <span className="rounded border border-fuchsia-400/30 bg-fuchsia-500/12 px-1 py-0.2 text-fuchsia-200">
                            인수인계 {hoCount}
                          </span>
                        )}
                        {refCount > 0 && (
                          <span className="rounded border border-emerald-400/30 bg-emerald-500/12 px-1 py-0.2 text-emerald-200">
                            참조 {refCount}
                          </span>
                        )}
                      </div>
                    )}
                  </div>
                );
              })
            )}
          </div>
        </section>
      </aside>

      {/* Work Order Detail Modal */}
      <WorkOrderDetailModal
        task={selectedTask}
        agents={agents}
        workLogs={workLogs}
        handoffRecords={handoffRecords}
        isLinked={Boolean(selectedTask && linkedTaskId === selectedTask.id)}
        onClose={() => setSelectedTaskId(null)}
        onLinkTaskForFollowUp={onLinkTaskForFollowUp}
        onUpdateTaskStatus={onUpdateTaskStatus}
        onAddWorkLog={onAddWorkLog}
        onAddHandoffRecord={onAddHandoffRecord}
        onCompleteAndArchiveTask={onCompleteAndArchiveTask}
        onSignAndArchiveTask={onSignAndArchiveTask}
        onDiscardTask={onDiscardTask}
        onRestartTask={onRestartTask}
        onAttachFilesToTask={onAttachFilesToTask}
        onSubmitWorkConfirmation={onSubmitWorkConfirmation}
        onRunIndependentReview={onRunIndependentReview}
        onResolveReviewDecision={onResolveReviewDecision}
        onForwardToTosuni={onForwardToTosuni}
        referenceProjects={referenceProjects}
        defaultReportProjectId={defaultReportProjectId}
        referenceStorageDir={referenceStorageDir}
        referenceReportFormat={referenceReportFormat}
        onRequestDeleteTask={(task) =>
          setPendingDeleteTarget({
            kind: 'task',
            id: task.id,
            title: task.title ?? deriveTaskTitle(task.commandText),
          })
        }
      />

      {/* Saved Deliverable Detail Modal */}
      <SavedDeliverableDetailModal
        deliverable={selectedDeliverable}
        relatedTask={
          selectedDeliverable
            ? tasks.find((t) => t.id === selectedDeliverable.taskId) ?? null
            : null
        }
        agents={agents}
        relatedWorkLogs={selectedDeliverableWorkLogs}
        relatedHandoffs={selectedDeliverableHandoffs}
        onClose={() => setSelectedDeliverableId(null)}
        onRunIndependentReview={onRunIndependentReview}
        onResolveReviewDecision={onResolveReviewDecision}
        onRequestDeleteDeliverable={(deliverable) =>
          setPendingDeleteTarget({
            kind: 'deliverable',
            id: deliverable.id,
            title: deliverable.title,
          })
        }
      />

      {/* Recent Errors Detail Modal */}
      {showErrorsModal && errors.length > 0 && (
        <div
          className="fixed inset-0 z-[60] flex items-center justify-center bg-[#06040e]/80 p-4 backdrop-blur-sm"
          role="presentation"
          onClick={() => setShowErrorsModal(false)}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-label="최근 오류 상세 내용"
            className="flex max-h-[82vh] w-full max-w-lg flex-col overflow-hidden rounded-xl border border-rose-400/50 bg-[#161026] text-[#ede9fe] shadow-[0_12px_40px_rgba(0,0,0,0.7)]"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between gap-2 border-b border-rose-400/25 bg-[#22132b] px-4 py-3 shrink-0">
              <div className="flex items-center gap-2 min-w-0">
                <AlertTriangle className="h-4 w-4 shrink-0 text-rose-400" />
                <h3 className="truncate text-sm font-bold text-rose-100">
                  최근 오류 상세 ({errors.length}건)
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setShowErrorsModal(false)}
                aria-label="닫기"
                className="rounded-md p-1 text-slate-300 hover:bg-rose-500/20 hover:text-white cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="cc-scroll flex-1 min-h-0 space-y-2.5 overflow-y-auto p-4 text-xs">
              {errors.map((err) => {
                const agentName = err.serviceId
                  ? agents.find((a) => a.id === err.serviceId)?.name ?? err.serviceId
                  : null;
                const linkedTask = err.taskId
                  ? tasks.find((t) => t.id === err.taskId) ?? null
                  : null;
                return (
                  <div
                    key={err.id}
                    className="rounded-lg border border-rose-400/30 bg-[#1e1227]/90 p-3 space-y-1.5"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-1.5">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="rounded border border-rose-400/45 bg-rose-500/20 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-rose-100">
                          {err.code}
                        </span>
                        {agentName && (
                          <span className="rounded border border-purple-400/35 bg-purple-500/15 px-1.5 py-0.5 text-[10px] text-purple-200">
                            {agentName}
                          </span>
                        )}
                      </div>
                      <span className="font-mono text-[10px] tabular-nums text-rose-200/70">
                        {formatDateTimeCompact(err.timestamp)}
                      </span>
                    </div>
                    <p className="whitespace-pre-wrap break-words select-text text-[11.5px] leading-relaxed text-rose-50">
                      {err.message}
                    </p>
                    {linkedTask && (
                      <div className="flex items-center justify-between gap-2 border-t border-rose-400/15 pt-1.5 text-[10.5px]">
                        <span className="min-w-0 truncate text-slate-300">
                          관련 업무: {linkedTask.title ?? deriveTaskTitle(linkedTask.commandText)}
                        </span>
                        <button
                          type="button"
                          onClick={() => {
                            setShowErrorsModal(false);
                            setSelectedTaskId(linkedTask.id);
                          }}
                          className="shrink-0 rounded border border-cyan-400/45 bg-cyan-500/15 px-2 py-0.5 text-[10px] font-semibold text-cyan-200 hover:bg-cyan-500/25 cursor-pointer"
                        >
                          해당 업무 보기
                        </button>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
            <div className="flex justify-end gap-2 border-t border-purple-400/15 bg-[#120d20] px-4 py-2.5 shrink-0">
              {onClearErrors && (
                <button
                  type="button"
                  onClick={() => {
                    onClearErrors();
                    setShowErrorsModal(false);
                  }}
                  className="inline-flex items-center gap-1 rounded-lg border border-rose-400/50 bg-rose-600/25 px-3 py-1.5 text-xs font-semibold text-rose-100 hover:bg-rose-500/35 cursor-pointer"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                  <span>오류 기록 삭제</span>
                </button>
              )}
              <button
                type="button"
                onClick={() => setShowErrorsModal(false)}
                className="rounded-lg border border-purple-400/30 bg-[#1b1533] px-3.5 py-1.5 text-xs font-semibold text-slate-200 hover:bg-[#241c44] cursor-pointer"
              >
                닫기
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Delete Confirmation Modal */}
      {pendingDeleteTarget && (
        <div
          className="fixed inset-0 z-[60] flex items-center justify-center bg-[#06040e]/80 p-4 backdrop-blur-sm"
          role="presentation"
          onClick={() => setPendingDeleteTarget(null)}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-label="삭제 확인"
            className="w-full max-w-sm overflow-hidden rounded-xl border border-rose-400/50 bg-[#161026] text-[#ede9fe] shadow-[0_12px_40px_rgba(0,0,0,0.7)]"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center gap-2 border-b border-rose-400/25 bg-[#22132b] px-4 py-3">
              <AlertTriangle className="h-4 w-4 shrink-0 text-rose-400" />
              <h3 className="text-sm font-bold text-rose-100">
                {pendingDeleteTarget.kind === 'task'
                  ? '업무 지시 삭제 확인'
                  : pendingDeleteTarget.kind === 'all_deliverables'
                    ? '업무 저장 전체 삭제 확인'
                    : '저장된 업무 기록 삭제 확인'}
              </h3>
            </div>
            <div className="space-y-2 p-4 text-xs leading-relaxed text-slate-200">
              <p>
                <strong className="text-white">{pendingDeleteTarget.title}</strong>
                {pendingDeleteTarget.kind === 'task'
                  ? ' 업무 지시를 삭제하시겠습니까?'
                  : pendingDeleteTarget.kind === 'all_deliverables'
                    ? ' 목록을 모두 삭제하시겠습니까?'
                    : ' 저장된 업무 기록을 삭제하시겠습니까?'}
              </p>
              <p className="text-[11px] text-rose-200/80">
                삭제된 항목은 복구할 수 없습니다.
              </p>
            </div>
            <div className="flex justify-end gap-2 border-t border-purple-400/15 bg-[#120d20] px-4 py-2.5">
              <button
                type="button"
                onClick={() => setPendingDeleteTarget(null)}
                className="rounded-lg border border-purple-400/30 bg-[#1b1533] px-3 py-1.5 text-xs text-slate-200 hover:bg-[#241c44] cursor-pointer"
              >
                취소
              </button>
              <button
                type="button"
                onClick={() => {
                  const target = pendingDeleteTarget;
                  setPendingDeleteTarget(null);
                  if (target.kind === 'task') {
                    onDeleteTask(target.id);
                    if (selectedTaskId === target.id) setSelectedTaskId(null);
                  } else if (target.kind === 'all_deliverables') {
                    onClearAllSavedDeliverables?.();
                    setSelectedDeliverableId(null);
                  } else {
                    onDeleteSavedDeliverable(target.id);
                    if (selectedDeliverableId === target.id) {
                      setSelectedDeliverableId(null);
                    }
                  }
                }}
                className="rounded-lg border border-rose-400/70 bg-rose-600/85 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-rose-500 cursor-pointer"
              >
                삭제
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
});
