import type { AIAgentConfig, AIServiceId, TaskRecord } from '../types/controlCenter.ts';

const BUDGET_STORAGE_KEY = 'cyber_rabbit_agent_call_budgets_v1';

export const OFFICIAL_QUOTA_PAGE_URLS: Record<AIServiceId, { label: string; url: string }> = {
  gpt: {
    label: 'ChatGPT / OpenAI 사용량 페이지',
    url: 'https://platform.openai.com/usage',
  },
  codex: {
    label: 'OpenAI Codex / API 사용량 페이지',
    url: 'https://platform.openai.com/usage',
  },
  gemini: {
    label: 'Google AI Studio 사용량·한도 페이지',
    url: 'https://aistudio.google.com/usage',
  },
  gemini_work: {
    label: 'Google AI Studio 사용량·한도 페이지',
    url: 'https://aistudio.google.com/usage',
  },
  antigravity: {
    label: 'Google AI / Antigravity 계정 페이지',
    url: 'https://aistudio.google.com/usage',
  },
  aider: {
    label: 'Aider CLI (로컬 실행)',
    url: 'https://aider.chat',
  },
  claude: {
    label: 'Claude 사용량 페이지',
    url: 'https://claude.ai/settings/usage',
  },
  cezar: {
    label: 'Cezar 로컬 대시보드 (Cockpit)',
    url: 'http://127.0.0.1:4321',
  },
};

export function getOfficialQuotaPageInfo(
  agentId: AIServiceId,
  probeUrl?: string | null
): { label: string; url: string } {
  const fallback = OFFICIAL_QUOTA_PAGE_URLS[agentId] ?? {
    label: '공식 한도 확인 페이지',
    url: 'https://aistudio.google.com/usage',
  };
  if (probeUrl && /^https?:\/\//i.test(probeUrl)) {
    return { label: fallback.label, url: probeUrl };
  }
  return fallback;
}

export type AgentCallBudgetMap = Partial<Record<AIServiceId, number>>;

export function readAgentCallBudgets(): AgentCallBudgetMap {
  if (typeof window === 'undefined') return {};
  try {
    const raw = window.localStorage.getItem(BUDGET_STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as Record<string, unknown>;
    const next: AgentCallBudgetMap = {};
    for (const [k, v] of Object.entries(parsed)) {
      const n = Number(v);
      if (Number.isFinite(n) && n >= 0) {
        next[k as AIServiceId] = Math.floor(n);
      }
    }
    return next;
  } catch {
    return {};
  }
}

export function writeAgentCallBudget(agentId: AIServiceId, maxCalls: number): AgentCallBudgetMap {
  const next = readAgentCallBudgets();
  const safe = Number.isFinite(maxCalls) && maxCalls > 0 ? Math.floor(maxCalls) : 0;
  if (safe <= 0) {
    delete next[agentId];
  } else {
    next[agentId] = safe;
  }
  if (typeof window !== 'undefined') {
    try {
      window.localStorage.setItem(BUDGET_STORAGE_KEY, JSON.stringify(next));
    } catch {
      // ignore storage quota errors
    }
  }
  return next;
}

export interface AutoClockOutEvaluation {
  shouldClockOut: boolean;
  reason: 'budget_90_percent' | 'quota_429' | null;
  reportContent: string;
}

export function evaluateAutoClockOut(params: {
  agent: AIAgentConfig;
  sessionCallCount: number;
  isExhausted429: boolean;
  tasks: ReadonlyArray<TaskRecord>;
}): AutoClockOutEvaluation {
  const { agent, sessionCallCount, isExhausted429, tasks } = params;
  if (agent.workStatus === '퇴근') {
    return { shouldClockOut: false, reason: null, reportContent: '' };
  }

  const budgets = readAgentCallBudgets();
  const maxCalls = budgets[agent.id] ?? 0;
  const threshold90 = maxCalls > 0 ? Math.max(1, Math.ceil(maxCalls * 0.9)) : 0;
  const hit90 = maxCalls > 0 && sessionCallCount >= threshold90;

  if (!isExhausted429 && !hit90) {
    return { shouldClockOut: false, reason: null, reportContent: '' };
  }

  const reason: 'budget_90_percent' | 'quota_429' = isExhausted429
    ? 'quota_429'
    : 'budget_90_percent';

  const agentTasks = tasks.filter(
    (t) => t.targetAiId === agent.id || t.assignedAgentIds?.includes(agent.id)
  );
  const completedTitles = agentTasks
    .filter((t) => t.status === 'COMPLETED')
    .slice(-3)
    .map((t) => `- [완료] ${t.title}`);
  const activeTitles = agentTasks
    .filter((t) => t.status !== 'COMPLETED' && t.status !== 'ERROR' && t.status !== 'STOPPED')
    .slice(-3)
    .map((t) => `- [진행 중/대기] ${t.title} (${t.status})`);

  const header =
    reason === 'quota_429'
      ? `[자동 작업보고서 · 한도 소진(429) 긴급 마감]`
      : `[자동 작업보고서 · 설정 한도 90% 도달 (${sessionCallCount}/${maxCalls}회, 10% 여유분 확보)]`;

  const lines = [
    header,
    `담당 직원: ${agent.name} (${agent.rank})`,
    `세션 호출 횟수: ${sessionCallCount}회`,
    '',
    '■ 최근 완료 업무',
    ...(completedTitles.length > 0 ? completedTitles : ['- 기록된 완료 업무 없음']),
    '',
    '■ 인계/진행 중 업무',
    ...(activeTitles.length > 0 ? activeTitles : ['- 현재 진행 중인 잔여 업무 없음']),
    '',
    '→ 한도 보호 정책에 따라 작업을 안전하게 중단하고 자동 퇴근 처리되었습니다. 필요 시 상단 [복귀] 버튼으로 다시 근무를 재개할 수 있습니다.',
  ];

  return {
    shouldClockOut: true,
    reason,
    reportContent: lines.join('\n'),
  };
}
