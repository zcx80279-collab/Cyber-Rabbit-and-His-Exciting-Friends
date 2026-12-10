import { memo, useState } from 'react';
import { ArrowRight, ChevronDown, ChevronUp, Handshake } from 'lucide-react';
import type { CollaborationBarRow, CollaborationTone } from './collaborationBar.ts';

const TONE_CLASS: Record<CollaborationTone, string> = {
  active: 'border-cyan-400/45 bg-cyan-500/12 text-cyan-200',
  done: 'border-emerald-400/40 bg-emerald-500/10 text-emerald-200',
  failed: 'border-rose-400/45 bg-rose-500/12 text-rose-200',
  waiting: 'border-amber-400/45 bg-amber-500/12 text-amber-200',
};

interface CollaborationFlowBarProps {
  rows: CollaborationBarRow[];
}

/** AI끼리 서로 도운 과정을 한눈에 보여 주는 막대. 협업 기록이 없으면 보이지 않습니다. */
export const CollaborationFlowBar = memo(function CollaborationFlowBar({
  rows,
}: CollaborationFlowBarProps) {
  const [open, setOpen] = useState(true);
  if (rows.length === 0) return null;
  const activeCount = rows.filter((row) => row.isActive).length;

  return (
    <section
      className="mx-2 mt-1.5 shrink-0 rounded-lg border border-purple-400/30 bg-[#18132e] px-3 py-1.5 text-xs text-slate-200"
      aria-label="AI 협업 현황"
    >
      <button
        type="button"
        className="flex w-full items-center justify-between gap-2"
        onClick={() => setOpen((v) => !v)}
      >
        <span className="inline-flex items-center gap-1.5 font-semibold text-purple-200">
          <Handshake size={14} />
          AI 협업 {activeCount > 0 ? `· 진행 중 ${activeCount}건` : '· 최근 기록'}
        </span>
        {open ? <ChevronUp size={14} /> : <ChevronDown size={14} />}
      </button>
      {open && (
        <ul className="mt-1.5 space-y-1">
          {rows.map((row) => (
            <li
              key={row.id}
              className="flex flex-wrap items-center gap-x-2 gap-y-1 rounded-md border border-purple-400/20 bg-[#120e24] px-2 py-1"
            >
              <span className="inline-flex items-center gap-1 whitespace-nowrap font-medium">
                {row.requesterName}
                <ArrowRight size={12} className="text-purple-300" />
                {row.responderName}
              </span>
              <span className="min-w-0 flex-1 truncate text-slate-300" title={row.requestSummary}>
                {row.requestSummary}
              </span>
              <span
                className={`inline-flex items-center rounded-md border px-2 py-0.5 text-[11px] whitespace-nowrap ${TONE_CLASS[row.tone]}`}
              >
                {row.statusLabel}
              </span>
              <span className="whitespace-nowrap text-[11px] text-slate-400">
                결과 {row.resultLabel}
                {row.reviewLabel ? ` · ${row.reviewLabel}` : ''} · 업무 {row.resumeLabel}
              </span>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
});
