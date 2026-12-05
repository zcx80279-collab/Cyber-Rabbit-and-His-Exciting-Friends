import { useState } from 'react';
import { SearchCheck } from 'lucide-react';
import type { TaskRecord } from '../types/controlCenter.ts';

export type ReviewDecisionHandler = (params: {
  taskId: string;
  reviewId: string;
  decision: 'PROCEED_FOLLOWUP' | 'MODIFY_REVISION' | 'CLOSE_WITHOUT_FOLLOWUP';
  modifiedInstruction?: string;
}) => Promise<{ ok: boolean; error?: string }>;

/** 독립 검수 보고서 목록과 추가 작업 3선택지 */
export function IndependentReviewPanel({
  task,
  onResolveReviewDecision,
}: {
  task: TaskRecord | null;
  onResolveReviewDecision?: ReviewDecisionHandler;
}) {
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const reviews = task?.independentReviews ?? [];
  if (!task || reviews.length === 0) return null;

  const resolve = async (
    reviewId: string,
    decision: Parameters<ReviewDecisionHandler>[0]['decision']
  ) => {
    if (!onResolveReviewDecision) return;
    setBusy(true);
    setError(null);
    try {
      const res = await onResolveReviewDecision({
        taskId: task.id,
        reviewId,
        decision,
        modifiedInstruction: decision === 'MODIFY_REVISION' ? note.trim() : undefined,
      });
      if (!res.ok) setError(res.error ?? '검수 결정 처리에 실패했습니다.');
      else setNote('');
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="space-y-2 rounded-lg border border-indigo-400/35 bg-[#12102b] p-3">
      <div className="flex items-center gap-1.5 text-[11px] font-semibold text-indigo-200">
        <SearchCheck className="h-3.5 w-3.5" />
        <span>독립 검수 보고서 ({reviews.length}건)</span>
      </div>
      {error && <div className="text-[11px] text-rose-300">{error}</div>}
      {reviews.map((rev) => (
        <div key={rev.id} className="space-y-2 rounded-md border border-indigo-400/25 bg-[#0d0b20] p-2.5">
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
            <p className="text-[10.5px] text-amber-200/90">담당자 변경 사유: {rev.reviewerSelectionReason}</p>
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
                value={note}
                onChange={(e) => setNote(e.target.value)}
                placeholder="수정 내용 변경 시 지시할 내용을 입력하세요..."
                className="w-full rounded border border-indigo-400/35 bg-[#14102b] px-2.5 py-1 text-[11px] text-white placeholder-slate-400 focus:border-indigo-300 focus:outline-none"
              />
              <div className="flex flex-wrap gap-1.5">
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void resolve(rev.id, 'PROCEED_FOLLOWUP')}
                  className="cursor-pointer rounded-md border border-cyan-400/55 bg-cyan-500/20 px-2.5 py-1 text-[11px] font-semibold text-cyan-100 hover:bg-cyan-500/35 disabled:opacity-50"
                >
                  추가 작업 진행
                </button>
                <button
                  type="button"
                  disabled={busy || !note.trim()}
                  onClick={() => void resolve(rev.id, 'MODIFY_REVISION')}
                  className="cursor-pointer rounded-md border border-amber-400/55 bg-amber-500/20 px-2.5 py-1 text-[11px] font-semibold text-amber-100 hover:bg-amber-500/35 disabled:opacity-50"
                >
                  수정 내용 변경
                </button>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void resolve(rev.id, 'CLOSE_WITHOUT_FOLLOWUP')}
                  className="cursor-pointer rounded-md border border-slate-500/55 bg-slate-500/15 px-2.5 py-1 text-[11px] font-semibold text-slate-200 hover:bg-slate-500/30 disabled:opacity-50"
                >
                  추가 작업 없이 종료
                </button>
              </div>
            </div>
          )}
        </div>
      ))}
    </section>
  );
}
