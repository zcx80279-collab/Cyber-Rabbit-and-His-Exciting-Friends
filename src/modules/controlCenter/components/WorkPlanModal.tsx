import { memo, useEffect, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  ClipboardList,
  Edit3,
  FilePlus2,
  Loader2,
  Save,
  Send,
  Trash2,
  X,
  XCircle,
} from 'lucide-react';
import type {
  AIAgentConfig,
  AIServiceId,
  WorkPlanRecord,
  WorkPlanRevisionResult,
} from '../types/controlCenter.ts';
import { getWorkPlanStatusMeta } from './controlCenterAssets.ts';
import { formatDateTimeCompact } from './WorkDetailModals.tsx';

export interface WorkPlanModalProps {
  isOpen: boolean;
  plan: WorkPlanRecord | null;
  agents?: AIAgentConfig[];
  sessionKey: number;
  onClose: () => void;
  onStartNewPlan: () => void;
  onSavePlan: (params: {
    id?: string;
    title: string;
    content: string;
    assigneeIds?: AIServiceId[];
  }) => Promise<WorkPlanRecord>;
  onApprovePlan: (params: {
    id?: string;
    title: string;
    content: string;
    assigneeIds?: AIServiceId[];
  }) => Promise<WorkPlanRecord | null>;
  onRequestRevision: (params: {
    planId: string;
    revisionRequest: string;
  }) => Promise<WorkPlanRevisionResult>;
  onDiscardPlan: (planId: string) => Promise<void>;
  onDeletePlan: (planId: string) => Promise<void>;
  onRequestReview?: (params: {
    reviewerId: 'gpt' | 'gemini';
    title: string;
    content: string;
    assigneeIds: AIServiceId[];
  }) => void;
}

export const WorkPlanModal = memo(function WorkPlanModal({
  isOpen,
  plan,
  agents = [],
  sessionKey,
  onClose,
  onStartNewPlan,
  onSavePlan,
  onApprovePlan,
  onRequestRevision,
  onDiscardPlan,
  onDeletePlan,
  onRequestReview,
}: WorkPlanModalProps) {
  const [isCreatingNew, setIsCreatingNew] = useState(false);
  const [titleDraft, setTitleDraft] = useState('');
  const [contentDraft, setContentDraft] = useState('');
  const [isRevisionPromptOpen, setIsRevisionPromptOpen] = useState(false);
  const [revisionRequestDraft, setRevisionRequestDraft] = useState('');
  const [isRevising, setIsRevising] = useState(false);
  const [assigneeIdsDraft, setAssigneeIdsDraft] = useState<AIServiceId[]>([]);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!isOpen) return;
    if (!plan) {
      setIsCreatingNew(true);
      setTitleDraft('');
      setContentDraft('');
      setAssigneeIdsDraft([]);
    } else {
      setIsCreatingNew(false);
      setTitleDraft(plan.title);
      setContentDraft(plan.content);
      setAssigneeIdsDraft(plan.assigneeIds ?? []);
    }
    setIsRevisionPromptOpen(false);
    setRevisionRequestDraft('');
    setIsRevising(false);
    setFeedback(null);
    setErrorMessage(
      plan?.status === 'ON_HOLD' && plan.lastRevisionError
        ? plan.lastRevisionError
        : null
    );
  }, [isOpen, plan?.id, sessionKey]);

  // Keep draft synced when existing plan is updated externally (e.g. GPT revision applied)
  useEffect(() => {
    if (!isOpen || !plan || isCreatingNew) return;
    setTitleDraft(plan.title);
    setContentDraft(plan.content);
  }, [isOpen, plan?.title, plan?.content, plan?.updatedAt, isCreatingNew]);

  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      if (isRevising) return;
      if (isRevisionPromptOpen) {
        setIsRevisionPromptOpen(false);
        setRevisionRequestDraft('');
        setErrorMessage(
          plan?.status === 'ON_HOLD' && plan.lastRevisionError
            ? plan.lastRevisionError
            : null
        );
        return;
      }
      onClose();
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, isRevising, isRevisionPromptOpen, onClose, plan]);

  if (!isOpen) return null;

  const isOnHold = plan?.status === 'ON_HOLD';
  const statusMeta = getWorkPlanStatusMeta(plan?.status ?? 'DRAFT');
  const hasUnsavedNewDraft =
    !plan && (titleDraft.trim().length > 0 || contentDraft.trim().length > 0);
  const effectiveErrorMessage =
    errorMessage ?? (isOnHold ? plan?.lastRevisionError ?? null : null);

  const handleOpenRevisionPrompt = () => {
    if (!plan || busy || isRevising) return;
    setErrorMessage(null);
    setFeedback(null);
    setRevisionRequestDraft('');
    setIsRevisionPromptOpen(true);
  };

  const handleCancelRevisionPrompt = () => {
    if (isRevising) return;
    setIsRevisionPromptOpen(false);
    setRevisionRequestDraft('');
    setErrorMessage(
      plan?.status === 'ON_HOLD' && plan.lastRevisionError
        ? plan.lastRevisionError
        : null
    );
  };

  const handleSubmitRevision = async () => {
    if (!plan || isRevising || busy) return;
    const cleanRequest = revisionRequestDraft.trim();
    if (!cleanRequest) {
      setErrorMessage('GPT에게 전달할 수정 요청사항을 입력하세요.');
      return;
    }

    setIsRevising(true);
    setErrorMessage(null);
    setFeedback(null);

    try {
      const result = await onRequestRevision({
        planId: plan.id,
        revisionRequest: cleanRequest,
      });

      if (!result.ok) {
        setErrorMessage(
          result.error ??
            '작업 계획서 수정 처리에 실패했습니다. 보류 상태가 유지됩니다.'
        );
        return;
      }

      if (result.plan) {
        setTitleDraft(result.plan.title);
        setContentDraft(result.plan.content);
      }
      setRevisionRequestDraft('');
      setIsRevisionPromptOpen(false);
      setFeedback(
        "GPT가 수정사항을 반영해 작업 계획서를 저장했으며 상태가 '승인 대기'로 변경되었습니다."
      );
    } catch (err: unknown) {
      setErrorMessage(
        err instanceof Error
          ? err.message
          : '작업 계획서 수정 요청 중 오류가 발생했습니다.'
      );
    } finally {
      setIsRevising(false);
    }
  };

  const handleSaveClick = async () => {
    if (!isCreatingNew) return;
    const cleanTitle = titleDraft.trim();
    if (!cleanTitle) {
      setErrorMessage('작업 계획서 제목을 입력하세요.');
      return;
    }
    setBusy(true);
    setErrorMessage(null);
    try {
      const saved = await onSavePlan({
        id: plan?.id,
        title: cleanTitle,
        content: contentDraft,
        assigneeIds: assigneeIdsDraft,
      });
      setTitleDraft(saved.title);
      setContentDraft(saved.content);
      setIsCreatingNew(false);
      setFeedback('작업 계획서가 저장되었습니다.');
    } catch (err: unknown) {
      setErrorMessage(
        err instanceof Error
          ? err.message
          : '작업 계획서 저장 중 오류가 발생했습니다.'
      );
    } finally {
      setBusy(false);
    }
  };

  const handleApproveClick = async () => {
    if (isOnHold) {
      setErrorMessage('보류 상태의 작업 계획서는 승인할 수 없습니다.');
      return;
    }
    const cleanTitle = (
      isCreatingNew ? titleDraft : plan?.title ?? titleDraft
    ).trim();
    if (!cleanTitle) {
      setErrorMessage('승인하려면 작업 계획서 제목을 입력하세요.');
      return;
    }
    setBusy(true);
    setErrorMessage(null);
    try {
      const approved = await onApprovePlan({
        id: plan?.id,
        title: cleanTitle,
        content: isCreatingNew ? contentDraft : plan?.content ?? contentDraft,
        assigneeIds: assigneeIdsDraft,
      });
      if (approved) {
        setTitleDraft(approved.title);
        setContentDraft(approved.content);
      }
      setIsCreatingNew(false);
      setIsRevisionPromptOpen(false);
      setFeedback('작업 계획서가 승인되었습니다.');
    } catch (err: unknown) {
      setErrorMessage(
        err instanceof Error
          ? err.message
          : '작업 계획서 승인 중 오류가 발생했습니다.'
      );
    } finally {
      setBusy(false);
    }
  };

  const handleDiscardClick = async () => {
    if (!plan) {
      onClose();
      return;
    }
    setBusy(true);
    setErrorMessage(null);
    try {
      if (plan.status === 'DISCARDED') {
        await onDeletePlan(plan.id);
        onClose();
        return;
      }
      await onDiscardPlan(plan.id);
      setIsCreatingNew(false);
      setIsRevisionPromptOpen(false);
      setFeedback('작업 계획서를 폐기 상태로 변경했습니다.');
    } catch (err: unknown) {
      setErrorMessage(
        err instanceof Error
          ? err.message
          : '작업 계획서 폐기 중 오류가 발생했습니다.'
      );
    } finally {
      setBusy(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-[#06040e]/80 p-3 backdrop-blur-sm sm:p-4"
      role="presentation"
      onClick={() => {
        if (!isRevising) onClose();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="작업 계획서 상세 편집 창"
        className="flex h-[88vh] max-h-[820px] w-full max-w-4xl flex-col overflow-hidden rounded-xl border border-purple-400/45 bg-[#130e24] text-[#ede9fe] shadow-[0_18px_52px_rgba(0,0,0,0.75)]"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Top Header */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-purple-400/25 bg-[#1b1433] px-4 py-2.5 shrink-0">
          <div className="flex flex-wrap items-center gap-2 min-w-0">
            <ClipboardList className="h-4 w-4 shrink-0 text-cyan-300" />
            <h2 className="text-sm font-bold text-purple-50">작업 계획서</h2>
            <span
              className={`rounded border px-2 py-0.5 text-[10px] font-semibold ${statusMeta.badge}`}
            >
              {statusMeta.label}
            </span>
            {plan && (
              <span className="font-mono text-[10.5px] text-slate-400">
                수정 {formatDateTimeCompact(plan.updatedAt)}
              </span>
            )}
          </div>
          <button
            type="button"
            disabled={isRevising}
            onClick={onClose}
            aria-label="작업 계획서 창 닫기"
            className="rounded-md border border-purple-400/30 p-1 text-slate-300 hover:border-purple-400/60 hover:text-white disabled:opacity-40 cursor-pointer"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Notices */}
        {(feedback || effectiveErrorMessage || isRevising || isOnHold) && (
          <div className="px-4 pt-3 shrink-0 space-y-1.5">
            {isRevising && (
              <div className="flex items-center gap-2 rounded-lg border border-cyan-400/45 bg-cyan-500/12 px-3 py-1.5 text-xs text-cyan-100">
                <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin text-cyan-300" />
                <span>
                  작업 계획서를 &apos;보류&apos; 상태로 전환하고 GPT에게 수정
                  요청을 전달하여 반영 중입니다...
                </span>
              </div>
            )}
            {isOnHold && !isRevising && (
              <div className="flex items-center gap-2 rounded-lg border border-orange-400/45 bg-orange-500/12 px-3 py-1.5 text-xs text-orange-200">
                <AlertTriangle className="h-3.5 w-3.5 shrink-0 text-orange-300" />
                <span>
                  현재 보류 상태입니다. 보류 상태에서는 계획서 승인 및 업무
                  실행이 차단됩니다. &apos;수정&apos; 버튼으로 GPT 수정 요청을
                  다시 제출할 수 있습니다.
                </span>
              </div>
            )}
            {effectiveErrorMessage && (
              <div className="rounded-lg border border-rose-400/45 bg-rose-500/12 px-3 py-1.5 text-xs text-rose-200">
                {effectiveErrorMessage}
              </div>
            )}
            {feedback && (
              <div className="flex items-center justify-between gap-2 rounded-lg border border-emerald-400/40 bg-emerald-500/12 px-3 py-1.5 text-xs text-emerald-200">
                <span>{feedback}</span>
                <button
                  type="button"
                  onClick={() => setFeedback(null)}
                  className="text-emerald-300 hover:text-white cursor-pointer"
                >
                  닫기
                </button>
              </div>
            )}
          </div>
        )}

        {/* Main Content: Title + Scrollable Body (+ GPT Revision Request Panel) */}
        <div className="flex flex-1 min-h-0 flex-col gap-3 p-4 overflow-hidden">
          <div className="shrink-0 space-y-1">
            <label
              htmlFor="work-plan-title-input"
              className="block text-[11px] font-semibold text-purple-200"
            >
              계획서 제목
            </label>
            {isCreatingNew ? (
              <input
                id="work-plan-title-input"
                type="text"
                value={titleDraft}
                onChange={(e) => setTitleDraft(e.target.value)}
                placeholder="작업 계획서 제목을 입력하세요..."
                className="w-full rounded-lg border border-purple-400/35 bg-[#0e0a1c] px-3 py-2 text-sm font-semibold text-white placeholder:text-slate-500 focus:border-purple-400 focus:outline-none"
              />
            ) : (
              <div className="rounded-lg border border-purple-400/25 bg-[#0e0a1c]/85 px-3 py-2 text-sm font-semibold text-purple-50 break-words">
                {plan?.title ?? '제목 없음'}
              </div>
            )}
          </div>

          {/* 담당자 지정 */}
          {agents.length > 0 && (
            <div className="space-y-1 shrink-0">
              <div className="text-[11px] font-semibold text-purple-200">
                담당자 지정 (선택)
              </div>
              <div className="flex flex-wrap items-center gap-1.5">
                {agents.map((agent) => {
                  const selected = assigneeIdsDraft.includes(agent.id);
                  return (
                    <button
                      key={agent.id}
                      type="button"
                      disabled={plan?.status === 'APPROVED'}
                      onClick={() =>
                        setAssigneeIdsDraft((prev) =>
                          prev.includes(agent.id)
                            ? prev.filter((id) => id !== agent.id)
                            : [...prev, agent.id]
                        )
                      }
                      className={`rounded-md border px-2 py-0.5 text-[11px] font-medium transition-colors ${
                        selected
                          ? 'border-cyan-400/70 bg-cyan-500/25 text-cyan-100'
                          : 'border-purple-400/25 bg-[#0e0a1c]/80 text-slate-300'
                      } ${plan?.status === 'APPROVED' ? 'opacity-80 cursor-default' : 'cursor-pointer hover:border-cyan-400/50'}`}
                    >
                      {agent.name}
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          <div className="flex flex-1 min-h-0 flex-col space-y-1">
            <div className="flex items-center justify-between gap-2 shrink-0">
              <label
                htmlFor="work-plan-content-input"
                className="text-[11px] font-semibold text-purple-200"
              >
                계획서 본문
              </label>
              <span className="font-mono text-[10.5px] text-slate-400 tabular-nums">
                {(isCreatingNew
                  ? contentDraft
                  : plan?.content ?? ''
                ).length.toLocaleString()}
                자
              </span>
            </div>

            {isCreatingNew ? (
              <textarea
                id="work-plan-content-input"
                value={contentDraft}
                onChange={(e) => setContentDraft(e.target.value)}
                placeholder="목표, 작업 범위, 단계별 세부 계획, 참고 사항 등을 자유롭게 작성하세요..."
                className="cc-scroll flex-1 min-h-[140px] w-full resize-none overflow-y-auto rounded-xl border border-purple-400/35 bg-[#0e0a1c] p-3.5 text-xs leading-relaxed text-slate-100 placeholder:text-slate-500 focus:border-purple-400 focus:outline-none"
              />
            ) : (
              <div className="cc-scroll flex-1 min-h-[120px] w-full overflow-y-auto rounded-xl border border-purple-400/25 bg-[#0e0a1c]/85 p-3.5 text-xs leading-relaxed text-slate-100 whitespace-pre-wrap break-words">
                {plan?.content.trim() ? (
                  plan.content
                ) : (
                  <span className="text-slate-500">
                    작성된 본문 내용이 없습니다. 아래 &apos;수정&apos; 버튼을
                    눌러 GPT에게 수정 요청을 전달하세요.
                  </span>
                )}
              </div>
            )}
          </div>

          {/* GPT Revision Request Panel (shown when user clicks '수정' on an existing plan) */}
          {plan && !isCreatingNew && isRevisionPromptOpen && (
            <div
              className="shrink-0 rounded-xl border border-cyan-400/45 bg-[#16102c] p-3 space-y-2 shadow-[0_6px_24px_rgba(0,0,0,0.35)]"
              role="region"
              aria-label="GPT 작업 계획서 수정 요청 입력"
            >
              <div className="flex items-center justify-between gap-2">
                <label
                  htmlFor="work-plan-revision-request-input"
                  className="text-xs font-semibold text-cyan-200"
                >
                  GPT 수정 요청사항 입력
                </label>
                <span className="text-[10.5px] text-slate-400">
                  제출 시 보류 전환 → GPT 자동 반영·저장 → 승인 대기 전환
                </span>
              </div>
              <textarea
                id="work-plan-revision-request-input"
                rows={3}
                disabled={isRevising}
                value={revisionRequestDraft}
                onChange={(e) => setRevisionRequestDraft(e.target.value)}
                placeholder="수정하고 싶은 내용을 입력하세요. (예: 2단계 일정에 보안 점검 항목을 추가하고 목표 문구를 더 구체적으로 보완해 주세요)"
                className="cc-scroll w-full resize-none rounded-lg border border-cyan-400/35 bg-[#0e0a1c] p-2.5 text-xs leading-relaxed text-slate-100 placeholder:text-slate-500 focus:border-cyan-300 focus:outline-none disabled:opacity-60"
              />
              <div className="flex items-center justify-end gap-2">
                <button
                  type="button"
                  disabled={isRevising}
                  onClick={handleCancelRevisionPrompt}
                  className="rounded-lg border border-slate-500/40 bg-slate-700/25 px-3 py-1.5 text-xs font-medium text-slate-200 hover:bg-slate-700/45 disabled:opacity-40 cursor-pointer"
                >
                  취소
                </button>
                <button
                  type="button"
                  disabled={isRevising || !revisionRequestDraft.trim()}
                  onClick={() => void handleSubmitRevision()}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-cyan-400/60 bg-cyan-600/80 px-3 py-1.5 text-xs font-semibold text-white hover:bg-cyan-500 disabled:opacity-40 cursor-pointer"
                >
                  {isRevising ? (
                    <>
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      <span>GPT 수정 반영 중...</span>
                    </>
                  ) : (
                    <>
                      <Send className="h-3.5 w-3.5" />
                      <span>수정 요청 제출</span>
                    </>
                  )}
                </button>
              </div>
            </div>
          )}
        </div>

        {/* Action Footer: 작성, 수정, 저장, 승인, 폐기 */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-purple-400/20 bg-[#18122e] px-4 py-2.5 shrink-0">
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={busy || isRevising}
              onClick={() => {
                setErrorMessage(null);
                setFeedback(null);
                setIsRevisionPromptOpen(false);
                setRevisionRequestDraft('');
                onStartNewPlan();
                setIsCreatingNew(true);
                setTitleDraft('');
                setContentDraft('');
              }}
              className="inline-flex items-center gap-1 rounded-lg border border-purple-400/40 bg-[#221942] px-2.5 py-1.5 text-xs font-semibold text-purple-100 hover:border-purple-300 hover:bg-purple-600/30 disabled:opacity-40 cursor-pointer"
            >
              <FilePlus2 className="h-3.5 w-3.5" />
              <span>작성</span>
            </button>

            {plan && !isCreatingNew && !isRevisionPromptOpen && (
              <button
                type="button"
                disabled={busy || isRevising}
                onClick={handleOpenRevisionPrompt}
                className="inline-flex items-center gap-1 rounded-lg border border-cyan-400/45 bg-cyan-600/20 px-2.5 py-1.5 text-xs font-semibold text-cyan-100 hover:bg-cyan-500/30 disabled:opacity-40 cursor-pointer"
              >
                <Edit3 className="h-3.5 w-3.5" />
                <span>수정</span>
              </button>
            )}

            {plan && !isCreatingNew && isRevisionPromptOpen && (
              <button
                type="button"
                disabled={isRevising}
                onClick={handleCancelRevisionPrompt}
                className="rounded-lg border border-slate-500/40 bg-slate-700/25 px-2.5 py-1.5 text-xs font-medium text-slate-200 hover:bg-slate-700/45 disabled:opacity-40 cursor-pointer"
              >
                수정 취소
              </button>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {onRequestReview && (
              <>
                <button
                  type="button"
                  disabled={
                    busy ||
                    !(isCreatingNew ? contentDraft : plan?.content ?? contentDraft).trim()
                  }
                  onClick={() => {
                    const revTitle = (isCreatingNew ? titleDraft : plan?.title ?? titleDraft).trim() || '제목 없는 계획서';
                    const revContent = isCreatingNew ? contentDraft : plan?.content ?? contentDraft;
                    onRequestReview({
                      reviewerId: 'gpt',
                      title: revTitle,
                      content: revContent,
                      assigneeIds: assigneeIdsDraft,
                    });
                    onClose();
                  }}
                  className="inline-flex items-center gap-1 rounded-lg border border-indigo-400/55 bg-indigo-600/30 px-2.5 py-1.5 text-xs font-semibold text-indigo-100 hover:bg-indigo-500/45 disabled:opacity-40 cursor-pointer"
                  title="채팅창에서 GPT에게 계획서 검수 요청"
                >
                  <span>GPT 검수</span>
                </button>
                <button
                  type="button"
                  disabled={
                    busy ||
                    !(isCreatingNew ? contentDraft : plan?.content ?? contentDraft).trim()
                  }
                  onClick={() => {
                    const revTitle = (isCreatingNew ? titleDraft : plan?.title ?? titleDraft).trim() || '제목 없는 계획서';
                    const revContent = isCreatingNew ? contentDraft : plan?.content ?? contentDraft;
                    onRequestReview({
                      reviewerId: 'gemini',
                      title: revTitle,
                      content: revContent,
                      assigneeIds: assigneeIdsDraft,
                    });
                    onClose();
                  }}
                  className="inline-flex items-center gap-1 rounded-lg border border-sky-400/55 bg-sky-600/30 px-2.5 py-1.5 text-xs font-semibold text-sky-100 hover:bg-sky-500/45 disabled:opacity-40 cursor-pointer"
                  title="채팅창에서 Gemini에게 계획서 검수 요청"
                >
                  <span>Gemini 검수</span>
                </button>
              </>
            )}

            <button
              type="button"
              disabled={busy || isRevising || (!isCreatingNew && Boolean(plan))}
              onClick={() => void handleSaveClick()}
              className="inline-flex items-center gap-1 rounded-lg border border-purple-400 bg-purple-600/85 px-3 py-1.5 text-xs font-semibold text-white hover:bg-purple-500 disabled:opacity-40 cursor-pointer"
            >
              <Save className="h-3.5 w-3.5" />
              <span>저장</span>
            </button>

            <button
              type="button"
              disabled={
                busy ||
                isRevising ||
                isOnHold ||
                (Boolean(plan) &&
                  plan?.status === 'APPROVED' &&
                  !hasUnsavedNewDraft)
              }
              title={
                isOnHold
                  ? '보류 상태에서는 작업 계획서를 승인할 수 없습니다.'
                  : undefined
              }
              onClick={() => void handleApproveClick()}
              className="inline-flex items-center gap-1 rounded-lg border border-emerald-400/60 bg-emerald-600/75 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-500 disabled:opacity-40 cursor-pointer"
            >
              <CheckCircle2 className="h-3.5 w-3.5" />
              <span>승인</span>
            </button>

            <button
              type="button"
              disabled={busy || isRevising}
              onClick={() => void handleDiscardClick()}
              className="inline-flex items-center gap-1 rounded-lg border border-rose-400/55 bg-rose-600/25 px-3 py-1.5 text-xs font-semibold text-rose-100 hover:bg-rose-500/40 disabled:opacity-40 cursor-pointer"
            >
              {plan?.status === 'DISCARDED' ? (
                <>
                  <Trash2 className="h-3.5 w-3.5" />
                  <span>폐기 삭제</span>
                </>
              ) : (
                <>
                  <XCircle className="h-3.5 w-3.5" />
                  <span>폐기</span>
                </>
              )}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
});
