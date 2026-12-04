/**
 * ============================================================================
 * [중앙통제실 직원 호출 및 대화 참여 라우팅 정책]
 * ----------------------------------------------------------------------------
 * 1. 기본 호출 대상은 GPT 부장('부장 호출')입니다.
 * 2. 왼쪽 조직도에서 직원 프로필을 클릭하면 해당 직원과 단독 대화를 시작합니다.
 * 3. 대화창 상단 '직원 초대' 또는 채팅 입력창 `@직원명`으로 기존 참여자를 유지한 채
 *    다른 직원을 대화에 추가(또는 제외)할 수 있으며, 기존 대화 기록은 삭제하지 않습니다.
 * 4. [핵심 규칙]
 *    - 대화 참여(초대)와 실제 업무 배정(명령권)은 엄격히 분리됩니다.
 *    - 일반 직원도 협업에 필요한 다른 직원의 참여를 요청할 수 있으나, 초대로 업무지시 권한이
 *      부여되지는 않습니다. (업무지시 권한은 관리자 · 부장 전용)
 *    - 대화에 참여한 모든 직원을 매번 자동 호출하지 않으며, 지정된 대화 대상 또는 `@직원명`으로
 *      호출된 필요한 직원만 응답하여 불필요한 토큰 소모를 방지합니다.
 * ============================================================================
 */

import type {
  AIAgentConfig,
  AIServiceId,
  ChatMode,
  CommandTargetMode,
} from '../types/controlCenter.ts';
import { normalizeRank } from './governancePolicy.ts';
import type { ControlCenterSelection } from '../components/controlCenterAssets.ts';

interface MentionAliasRule {
  agentId: AIServiceId;
  pattern: RegExp;
}

/**
 * Longest/most-specific patterns come first so `@Gemini Work` never collides with `@Gemini`.
 */
const MENTION_ALIAS_RULES: ReadonlyArray<MentionAliasRule> = [
  {
    agentId: 'gemini_work',
    pattern: /(?:^|[\s(])@(gemini[_\s-]?work(?:\s*(?:신입사원|신입))?|제미니\s*워크)/gi,
  },
  {
    agentId: 'claude',
    pattern: /(?:^|[\s(])@(claude(?:\s*팀장)?|클로드(?:\s*팀장)?)/gi,
  },
  {
    agentId: 'cezar',
    pattern: /(?:^|[\s(])@(cezar(?:\s*팀장)?|시저(?:\s*팀장)?|세자르(?:\s*팀장)?)/gi,
  },
  {
    agentId: 'antigravity',
    pattern: /(?:^|[\s(])@(antigravity(?:\s*(?:신입사원|신입))?|안티그래비티)/gi,
  },
  {
    agentId: 'aider',
    pattern: /(?:^|[\s(])@(aider(?:\s*(?:신입사원|신입))?|에이더)/gi,
  },
  {
    agentId: 'codex',
    pattern: /(?:^|[\s(])@(codex(?:\s*팀장)?|코덱스(?:\s*팀장)?)/gi,
  },
  {
    agentId: 'gemini',
    pattern: /(?:^|[\s(])@(gemini(?:\s*팀장)?|제미니(?:\s*팀장)?)(?![_\s-]?work)/gi,
  },
  {
    agentId: 'gpt',
    pattern: /(?:^|[\s(])@(gpt(?:\s*부장)?|지피티(?:\s*부장)?)/gi,
  },
];

export interface ParsedAgentMentions {
  mentionedAgentIds: AIServiceId[];
}

export function getChiefAgent(
  agents: ReadonlyArray<AIAgentConfig>
): AIAgentConfig | undefined {
  return (
    agents.find((a) => a.isCentralLead) ??
    agents.find((a) => a.id === 'gpt') ??
    agents[0]
  );
}

export function resolvePrimaryConversationAgent(
  agents: ReadonlyArray<AIAgentConfig>,
  selection: ControlCenterSelection,
  overrideSpeakerId?: AIServiceId | null
): AIAgentConfig | undefined {
  if (overrideSpeakerId) {
    const matched = agents.find((a) => a.id === overrideSpeakerId);
    if (matched) return matched;
  }
  if (selection.scope === 'agent') {
    const selected = agents.find((a) => a.id === selection.agentId);
    if (selected) return selected;
  }
  return getChiefAgent(agents);
}

/**
 * Extracts explicit `@직원명` mentions from a chat input string in order of appearance.
 */
export function parseAgentMentions(
  text: string,
  agents: ReadonlyArray<AIAgentConfig>
): ParsedAgentMentions {
  const validIds = new Set(agents.map((a) => a.id));
  const hits: Array<{ index: number; agentId: AIServiceId }> = [];

  for (const rule of MENTION_ALIAS_RULES) {
    if (!validIds.has(rule.agentId)) continue;
    rule.pattern.lastIndex = 0;
    let match: RegExpExecArray | null;
    while ((match = rule.pattern.exec(text)) !== null) {
      const atOffset = match[0].indexOf('@');
      const matchIndex = match.index + Math.max(0, atOffset);
      // Skip if this '@' position was already claimed by a more specific pattern (e.g. @Gemini Work)
      if (!hits.some((h) => h.index === matchIndex)) {
        hits.push({ index: matchIndex, agentId: rule.agentId });
      }
    }
  }

  hits.sort((a, b) => a.index - b.index);
  const mentionedAgentIds: AIServiceId[] = [];
  for (const hit of hits) {
    if (!mentionedAgentIds.includes(hit.agentId)) {
      mentionedAgentIds.push(hit.agentId);
    }
  }

  return { mentionedAgentIds };
}

/**
 * Detects an active `@query` token right before the textarea cursor for autocomplete suggestions.
 */
export function extractActiveMentionQuery(
  text: string,
  cursorPos: number
): { startIndex: number; query: string } | null {
  const beforeCursor = text.slice(0, Math.max(0, cursorPos));
  const match = beforeCursor.match(/(?:^|[\s(])@([^\s@]{0,24})$/);
  if (!match) return null;
  const full = match[0];
  const atOffset = full.lastIndexOf('@');
  const startIndex = beforeCursor.length - full.length + atOffset;
  return {
    startIndex,
    query: match[1] ?? '',
  };
}

export function filterMentionCandidates(
  agents: ReadonlyArray<AIAgentConfig>,
  query: string
): AIAgentConfig[] {
  const q = query.trim().toLowerCase().replace(/[\s_-]/g, '');
  if (!q) return [...agents];

  const aliasMap: Record<AIServiceId, string[]> = {
    gpt: ['gpt', 'gpt부장', '지피티', '부장'],
    gemini: ['gemini', 'gemini팀장', '제미니', '팀장'],
    codex: ['codex', 'codex팀장', '코덱스', '팀장'],
    antigravity: ['antigravity', 'antigravity신입사원', '안티그래비티', '신입'],
    aider: ['aider', 'aider신입사원', '에이더', '신입'],
    gemini_work: ['geminiwork', 'gemini_work', '제미니워크', '통합팀', '멀티'],
    claude: ['claude', 'claude팀장', '클로드', '팀장'],
    cezar: ['cezar', 'cezar팀장', '시저', '세자르', '오케스트레이터'],
  };

  return agents.filter((agent) => {
    const normalizedName = agent.name.toLowerCase().replace(/[\s_-]/g, '');
    const normalizedRank = normalizeRank(agent.rank).toLowerCase();
    if (normalizedName.includes(q) || normalizedRank.includes(q)) return true;
    return (aliasMap[agent.id] ?? []).some((alias) => alias.includes(q));
  });
}

export function formatMentionToken(agent: AIAgentConfig): string {
  return `@${agent.name}`;
}

export function mergeConversationParticipants(
  primaryId: AIServiceId | undefined,
  invitedIds: ReadonlyArray<AIServiceId>,
  additions: ReadonlyArray<AIServiceId> = []
): AIServiceId[] {
  const ordered: AIServiceId[] = [];
  if (primaryId) ordered.push(primaryId);
  for (const id of invitedIds) {
    if (!ordered.includes(id)) ordered.push(id);
  }
  for (const id of additions) {
    if (!ordered.includes(id)) ordered.push(id);
  }
  return ordered;
}

export function excludeConversationParticipant(params: {
  targetToExclude: AIServiceId;
  primaryId: AIServiceId | undefined;
  invitedIds: ReadonlyArray<AIServiceId>;
  chiefId: AIServiceId | undefined;
}): {
  nextPrimaryId: AIServiceId | undefined;
  nextInvitedIds: AIServiceId[];
} {
  const nextInvitedIds = params.invitedIds.filter(
    (id) => id !== params.targetToExclude
  );

  if (params.primaryId !== params.targetToExclude) {
    return {
      nextPrimaryId: params.primaryId,
      nextInvitedIds,
    };
  }

  // If the primary speaker itself is excluded, fall back to the first remaining invited agent or chief
  if (nextInvitedIds.length > 0) {
    const [promoted, ...rest] = nextInvitedIds;
    return {
      nextPrimaryId: promoted,
      nextInvitedIds: rest,
    };
  }

  return {
    nextPrimaryId: params.chiefId,
    nextInvitedIds: [],
  };
}

export interface ConversationDispatchPlan {
  targetMode: CommandTargetMode;
  targetAiId?: AIServiceId;
  /** Exact agent ID(s) that will consume tokens & respond to this message */
  explicitTargetAgentIds: AIServiceId[];
  /** Updated participant list (preserves existing participants + newly @-mentioned employees) */
  nextParticipantIds: AIServiceId[];
  /** Extracted `@직원명` targets from the message */
  mentionedAgentIds: AIServiceId[];
  /** Agent IDs actually shown in approval / preview */
  previewTargetAgents: AIAgentConfig[];
}

/**
 * Resolves WHO actually gets called on submit:
 * - If `@직원명` mentions exist -> ONLY the mentioned employee(s) are called (plus added to participants).
 * - Otherwise -> ONLY the active primary conversation target responds (default: GPT 부장, or clicked roster employee).
 * - Never auto-calls all invited participants to prevent unnecessary token waste.
 */
export function resolveConversationDispatchPlan(params: {
  agents: ReadonlyArray<AIAgentConfig>;
  chatMode: ChatMode;
  primaryTargetId: AIServiceId | undefined;
  invitedAgentIds: ReadonlyArray<AIServiceId>;
  commandText: string;
}): ConversationDispatchPlan {
  const chief = getChiefAgent(params.agents);
  const resolvedPrimaryId = params.primaryTargetId ?? chief?.id;
  const { mentionedAgentIds } = parseAgentMentions(
    params.commandText,
    params.agents
  );

  const nextParticipantIds = mergeConversationParticipants(
    resolvedPrimaryId,
    params.invitedAgentIds,
    mentionedAgentIds
  );

  // Case 1: Explicit `@직원명` call -> respond ONLY with the mentioned employee(s)
  if (mentionedAgentIds.length > 0) {
    const previewTargetAgents = mentionedAgentIds
      .map((id) => params.agents.find((a) => a.id === id))
      .filter((a): a is AIAgentConfig => Boolean(a));

    return {
      targetMode: 'individual',
      targetAiId: mentionedAgentIds[0],
      explicitTargetAgentIds: mentionedAgentIds,
      nextParticipantIds,
      mentionedAgentIds,
      previewTargetAgents,
    };
  }

  // Case 2: No `@직원명` in a group chat (2+ participants, chat/meeting) -> all participants respond
  if (
    nextParticipantIds.length > 1 &&
    (params.chatMode === 'chat' || params.chatMode === 'meeting')
  ) {
    const groupAgents = nextParticipantIds
      .map((id) => params.agents.find((a) => a.id === id))
      .filter((a): a is AIAgentConfig => Boolean(a));

    return {
      targetMode: 'individual',
      targetAiId: nextParticipantIds[0],
      explicitTargetAgentIds: nextParticipantIds,
      nextParticipantIds,
      mentionedAgentIds: [],
      previewTargetAgents: groupAgents,
    };
  }

  // Case 3: Single-agent chat or work_order -> call ONLY the designated primary target
  const primaryAgent = resolvedPrimaryId
    ? params.agents.find((a) => a.id === resolvedPrimaryId)
    : chief;

  const isChiefTarget = Boolean(chief && primaryAgent?.id === chief.id);

  if (isChiefTarget && chief) {
    const targetMode: CommandTargetMode = 'central_lead_auto';
    const previewTargetAgents =
      params.chatMode === 'work_order'
        ? [chief, ...params.agents.filter((a) => a.id !== chief.id)]
        : [chief];
    return {
      targetMode,
      targetAiId: undefined,
      explicitTargetAgentIds: [chief.id],
      nextParticipantIds,
      mentionedAgentIds: [],
      previewTargetAgents,
    };
  }

  return {
    targetMode: 'individual',
    targetAiId: primaryAgent?.id,
    explicitTargetAgentIds: primaryAgent ? [primaryAgent.id] : [],
    nextParticipantIds,
    mentionedAgentIds: [],
    previewTargetAgents: primaryAgent ? [primaryAgent] : [],
  };
}
