import { useState } from 'react';
import { ArrowDown, ArrowUp, RotateCcw } from 'lucide-react';
import type { AIServiceId } from '../types/controlCenter.ts';
import {
  DEFAULT_DOT_PRIORITY_ORDER,
  DOT_ASSIGNABLE_AIS,
  DOT_CATEGORY_LABELS,
  loadDotPriorityOrder,
  saveDotPriorityOrder,
  type DotPriorityOrder,
  type DotWorkCategory,
} from '../engine/dotPriority.ts';

const CATEGORIES: DotWorkCategory[] = ['development', 'search_review_image', 'google'];

const CATEGORY_HINTS: Record<DotWorkCategory, string> = {
  development: '코드·버그·빌드·수정 등 (다른 분야에 해당하지 않으면 개발로 분류)',
  search_review_image: '검색·자료 조사·이미지 / 개발 키워드 없는 검수·리뷰',
  google: '구글 드라이브·문서·시트, Gmail, 캘린더, 슬라이드',
};

const labelOf = (id: AIServiceId) => DOT_ASSIGNABLE_AIS.find((a) => a.id === id)?.label ?? id;

/** 설정 > Dot 배정 우선순위: 분야별 자동 배정 순서를 바꾼다. */
export function DotPrioritySettings() {
  const [order, setOrder] = useState<DotPriorityOrder>(() => loadDotPriorityOrder());
  const [saved, setSaved] = useState(false);

  const update = (next: DotPriorityOrder) => {
    setOrder(next);
    saveDotPriorityOrder(next);
    setSaved(true);
    window.setTimeout(() => setSaved(false), 1500);
  };

  const move = (cat: DotWorkCategory, idx: number, dir: -1 | 1) => {
    const list = [...order[cat]];
    const target = idx + dir;
    if (target < 0 || target >= list.length) return;
    [list[idx], list[target]] = [list[target], list[idx]];
    update({ ...order, [cat]: list });
  };

  return (
    <section className="space-y-4">
      <div className="flex items-start justify-between gap-2 border-b border-purple-400/20 pb-2.5">
        <div>
          <h3 className="text-sm font-semibold text-purple-100">Dot 자동 배정 우선순위</h3>
          <p className="mt-1 text-[11px] leading-relaxed text-slate-300">
            업무 지시서에 작업자를 지정하지 않으면 Dot이 분야를 판단해 아래 순서대로 배정합니다.
            연결되지 않았거나 한도가 소진된 AI는 건너뜁니다. 변경 즉시 저장됩니다.
          </p>
        </div>
        <button
          type="button"
          onClick={() => update(DEFAULT_DOT_PRIORITY_ORDER)}
          className="flex shrink-0 cursor-pointer items-center gap-1 rounded border border-slate-500/40 px-2 py-1 text-[11px] text-slate-300 hover:text-white"
        >
          <RotateCcw className="h-3 w-3" /> 기본값
        </button>
      </div>

      {saved && <div className="text-[11px] text-emerald-300">저장되었습니다.</div>}

      <div className="grid gap-3 md:grid-cols-3">
        {CATEGORIES.map((cat) => (
          <div key={cat} className="rounded-lg border border-purple-400/25 bg-[#0f0b20] p-3">
            <div className="text-xs font-semibold text-cyan-200">{DOT_CATEGORY_LABELS[cat]}</div>
            <div className="mb-2 mt-0.5 text-[10px] text-slate-400">{CATEGORY_HINTS[cat]}</div>
            <ol className="space-y-1">
              {order[cat].map((id, idx) => (
                <li
                  key={id}
                  className="flex items-center justify-between rounded border border-slate-700/70 bg-slate-950/70 px-2 py-1 text-xs text-slate-100"
                >
                  <span>
                    <span className="mr-1.5 text-amber-300">{idx + 1}.</span>
                    {labelOf(id)}
                  </span>
                  <span className="flex gap-0.5">
                    <button
                      type="button"
                      aria-label={`${labelOf(id)} 순위 올리기`}
                      disabled={idx === 0}
                      onClick={() => move(cat, idx, -1)}
                      className="cursor-pointer rounded p-0.5 text-slate-300 hover:bg-slate-800 disabled:opacity-30"
                    >
                      <ArrowUp className="h-3.5 w-3.5" />
                    </button>
                    <button
                      type="button"
                      aria-label={`${labelOf(id)} 순위 내리기`}
                      disabled={idx === order[cat].length - 1}
                      onClick={() => move(cat, idx, 1)}
                      className="cursor-pointer rounded p-0.5 text-slate-300 hover:bg-slate-800 disabled:opacity-30"
                    >
                      <ArrowDown className="h-3.5 w-3.5" />
                    </button>
                  </span>
                </li>
              ))}
            </ol>
          </div>
        ))}
      </div>
    </section>
  );
}
