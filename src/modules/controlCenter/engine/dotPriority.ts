import type { AIServiceId } from '../types/controlCenter.ts';

/** Dot 자동 배정 분야 */
export type DotWorkCategory = 'development' | 'search_review_image' | 'google';

export type DotPriorityOrder = Record<DotWorkCategory, AIServiceId[]>;

export const DOT_ASSIGNABLE_AIS: ReadonlyArray<{ id: AIServiceId; label: string }> = [
  { id: 'claude', label: 'Claude Code' },
  { id: 'antigravity', label: 'Antigravity' },
  { id: 'gpt', label: 'GPT' },
  { id: 'gemini_work', label: 'Gemini Task' },
];

export const DOT_CATEGORY_LABELS: Record<DotWorkCategory, string> = {
  development: '개발 업무',
  search_review_image: '검색 · 검수 · 이미지',
  google: '구글 관련 업무',
};

export const DEFAULT_DOT_PRIORITY_ORDER: DotPriorityOrder = {
  development: ['claude', 'antigravity', 'gpt'],
  search_review_image: ['gpt', 'gemini_work', 'claude', 'antigravity'],
  google: ['gemini_work', 'gpt', 'claude', 'antigravity'],
};

const ASSIGNABLE_IDS = new Set<string>(DOT_ASSIGNABLE_AIS.map((a) => a.id));
const DEV_EXCLUDED_IDS = new Set<string>(['gemini', 'gemini_work']);
const CATEGORIES: DotWorkCategory[] = ['development', 'search_review_image', 'google'];

/**
 * 외부(설정/요청 본문)에서 들어온 우선순위를 검증한다.
 * 잘못된 값은 버리고, 개발 업무에서는 Gemini 계열을 자동 배정 대상에서 제외한다.
 */
export function normalizeDotPriorityOrder(raw: unknown): DotPriorityOrder {
  const src = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const out = {} as DotPriorityOrder;
  for (const cat of CATEGORIES) {
    const list = Array.isArray(src[cat]) ? (src[cat] as unknown[]) : [];
    const picked: AIServiceId[] = [];
    for (const id of list) {
      if (
        typeof id === 'string' &&
        ASSIGNABLE_IDS.has(id) &&
        !(cat === 'development' && DEV_EXCLUDED_IDS.has(id)) &&
        !picked.includes(id as AIServiceId)
      ) {
        picked.push(id as AIServiceId);
      }
    }
    for (const id of DEFAULT_DOT_PRIORITY_ORDER[cat]) {
      if (!picked.includes(id)) picked.push(id);
    }
    out[cat] = picked;
  }
  return out;
}

const STORAGE_KEY = 'cc-dot-priority-order';

export function loadDotPriorityOrder(): DotPriorityOrder {
  try {
    const raw = globalThis.localStorage?.getItem(STORAGE_KEY);
    return normalizeDotPriorityOrder(raw ? JSON.parse(raw) : null);
  } catch {
    return normalizeDotPriorityOrder(null);
  }
}

export function saveDotPriorityOrder(order: DotPriorityOrder): void {
  try {
    globalThis.localStorage?.setItem(STORAGE_KEY, JSON.stringify(normalizeDotPriorityOrder(order)));
  } catch {
    // storage unavailable — keep in-memory only
  }
}
