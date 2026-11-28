import { memo, useEffect, useState } from 'react';
import {
  CheckCircle2,
  ClipboardList,
  Edit3,
  FilePlus2,
  Save,
  Trash2,
  X,
  XCircle,
} from 'lucide-react';
import type { WorkPlanRecord } from '../types/controlCenter.ts';
import { getWorkPlanStatusMeta } from './controlCenterAssets.ts';
import { formatDateTimeCompact } from './WorkDetailModals.tsx';

export interface WorkPlanModalProps {
  isOpen: boolean;
  plan: WorkPlanRecord | null;
  sessionKey: number;
  onClose: () => void;
  onStartNewPlan: () => void;
  onSavePlan: (params: {
    id?: string;
    title: string;
    content: string;
  }) => Promise<WorkPlanRecord>;
  onApprovePlan: (params: {
    id?: string;
    title: string;
    content: string;
  }) => Promise<WorkPlanRecord | null>;
  onDiscardPlan: (planId: string) => Promise<void>;
  onDeletePlan: (planId: string) => Promise<void>;
}

export const WorkPlanModal = memo(function WorkPlanModal({
  isOpen,
  plan,
  sessionKey,
  onClose,
  onStartNewPlan,
  onSavePlan,
  onApprovePlan,
  onDiscardPlan,
  onDeletePlan,
}: WorkPlanModalProps) {
  const [isEditing, setIsEditing] = useState(false);
  const [titleDraft, setTitleDraft] = useState('');
  const [contentDraft, setContentDraft] = useState('');
  const [feedback, setFeedback] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!isOpen) return;
    if (!plan) {
      setIsEditing(true);
      setTitleDraft('');
      setContentDraft('');
    } else {
      setIsEditing(false);
      setTitleDraft(plan.title);
      setContentDraft(plan.content);
    }
    setFeedback(null);
    setErrorMessage(null);
  }, [isOpen, plan?.id, sessionKey]);

  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  const statusMeta = getWorkPlanStatusMeta(plan?.status ?? 'DRAFT');
  const hasUnsavedChanges = plan
    ? titleDraft !== plan.title || contentDraft !== plan.content
    : titleDraft.trim().length > 0 || contentDraft.trim().length > 0;

  const handleStartEdit = () => {
    setErrorMessage(null);
    setFeedback(null);
    setIsEditing(true);
  };

  const handleCancelEdit = () => {
    if (!plan) {
      onClose();
      return;
    }
    setTitleDraft(plan.title);
    setContentDraft(plan.content);
    setErrorMessage(null);
    setIsEditing(false);
  };

  const handleSaveClick = async () => {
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
      });
      setTitleDraft(saved.title);
      setContentDraft(saved.content);
      setIsEditing(false);
      setFeedback('작업 계획서가 저장되었습니다.');
    } finally {
      setBusy(false);
    }
  };

  const handleApproveClick = async () => {
    const cleanTitle = (isEditing ? titleDraft : plan?.title ?? titleDraft).trim();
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
        content: isEditing ? contentDraft : plan?.content ?? contentDraft,
      });
      if (approved) {
        setTitleDraft(approved.title);
        setContentDraft(approved.content);
      }
      setIsEditing(false);
      setFeedback('작업 계획서가 승인되었습니다.');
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
      setIsEditing(false);
      setFeedback('작업 계획서를 폐기 상태로 변경했습니다.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-[#06040e]/80 p-3 backdrop-blur-sm sm:p-4"
      role="presentation"
      onClick={onClose}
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
            onClick={onClose}
            aria-label="작업 계획서 창 닫기"
            className="rounded-md border border-purple-400/30 p-1 text-slate-300 hover:border-purple-400/60 hover:text-white cursor-pointer"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Notices */}
        {(feedback || errorMessage) && (
          <div className="px-4 pt-3 shrink-0 space-y-1.5">
            {errorMessage && (
              <div className="rounded-lg border border-rose-400/45 bg-rose-500/12 px-3 py-1.5 text-xs text-rose-200">
                {errorMessage}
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

        {/* Main Content: Title + Scrollable Body */}
        <div className="flex flex-1 min-h-0 flex-col gap-3 p-4 overflow-hidden">
          <div className="shrink-0 space-y-1">
            <label
              htmlFor="work-plan-title-input"
              className="block text-[11px] font-semibold text-purple-200"
            >
              계획서 제목
            </label>
            {isEditing ? (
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

          <div className="flex flex-1 min-h-0 flex-col space-y-1">
            <div className="flex items-center justify-between gap-2 shrink-0">
              <label
                htmlFor="work-plan-content-input"
                className="text-[11px] font-semibold text-purple-200"
              >
                계획서 본문
              </label>
              <span className="font-mono text-[10.5px] text-slate-400 tabular-nums">
                {(isEditing ? contentDraft : plan?.content ?? '').length.toLocaleString()}자
              </span>
            </div>

            {isEditing ? (
              <textarea
                id="work-plan-content-input"
                value={contentDraft}
                onChange={(e) => setContentDraft(e.target.value)}
                placeholder="목표, 작업 범위, 단계별 세부 계획, 참고 사항 등을 자유롭게 작성하세요..."
                className="cc-scroll flex-1 min-h-[140px] w-full resize-none overflow-y-auto rounded-xl border border-purple-400/35 bg-[#0e0a1c] p-3.5 text-xs leading-relaxed text-slate-100 placeholder:text-slate-500 focus:border-purple-400 focus:outline-none"
              />
            ) : (
              <div className="cc-scroll flex-1 min-h-[140px] w-full overflow-y-auto rounded-xl border border-purple-400/25 bg-[#0e0a1c]/85 p-3.5 text-xs leading-relaxed text-slate-100 whitespace-pre-wrap break-words">
                {plan?.content.trim() ? (
                  plan.content
                ) : (
                  <span className="text-slate-500">
                    작성된 본문 내용이 없습니다. 아래 &apos;수정&apos; 버튼을 눌러
                    내용을 입력하세요.
                  </span>
                )}
              </div>
            )}
          </div>
        </div>

        {/* Action Footer: 작성, 수정, 저장, 승인, 폐기 */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-purple-400/20 bg-[#18122e] px-4 py-2.5 shrink-0">
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={busy}
              onClick={() => {
                setErrorMessage(null);
                setFeedback(null);
                onStartNewPlan();
                setIsEditing(true);
                setTitleDraft('');
                setContentDraft('');
              }}
              className="inline-flex items-center gap-1 rounded-lg border border-purple-400/40 bg-[#221942] px-2.5 py-1.5 text-xs font-semibold text-purple-100 hover:border-purple-300 hover:bg-purple-600/30 disabled:opacity-40 cursor-pointer"
            >
              <FilePlus2 className="h-3.5 w-3.5" />
              <span>작성</span>
            </button>

            {plan && !isEditing && (
              <button
                type="button"
                disabled={busy}
                onClick={handleStartEdit}
                className="inline-flex items-center gap-1 rounded-lg border border-cyan-400/45 bg-cyan-600/20 px-2.5 py-1.5 text-xs font-semibold text-cyan-100 hover:bg-cyan-500/30 disabled:opacity-40 cursor-pointer"
              >
                <Edit3 className="h-3.5 w-3.5" />
                <span>수정</span>
              </button>
            )}

            {plan && isEditing && (
              <button
                type="button"
                disabled={busy}
                onClick={handleCancelEdit}
                className="rounded-lg border border-slate-500/40 bg-slate-700/25 px-2.5 py-1.5 text-xs font-medium text-slate-200 hover:bg-slate-700/45 disabled:opacity-40 cursor-pointer"
              >
                수정 취소
              </button>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={busy || (!isEditing && Boolean(plan))}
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
                (Boolean(plan) &&
                  plan?.status === 'APPROVED' &&
                  !hasUnsavedChanges)
              }
              onClick={() => void handleApproveClick()}
              className="inline-flex items-center gap-1 rounded-lg border border-emerald-400/60 bg-emerald-600/75 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-500 disabled:opacity-40 cursor-pointer"
            >
              <CheckCircle2 className="h-3.5 w-3.5" />
              <span>승인</span>
            </button>

            <button
              type="button"
              disabled={busy}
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
