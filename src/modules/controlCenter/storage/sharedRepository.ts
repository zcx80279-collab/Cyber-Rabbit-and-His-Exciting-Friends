import {
  clampLayoutPreferences,
  createDefaultAgentDetailedSettings,
  createDefaultCodingTeamLock,
  createDefaultGeneralTeamPolicy,
  createDefaultPersonalGuideline,
  createDefaultStorageVaultRegistry,
  createDefaultTeamPrompts,
  createDefaultUnifiedGuidelines,
  hydrateReferenceProject,
  hydrateStorageVaultRegistry,
  hydrateTeamPromptsMap,
  normalizeRank,
  resolveCommandAuthority,
} from '../engine/governancePolicy.ts';
import {
  createDefaultCodingWorkspacePolicy,
  createDefaultPipelineConfigs,
  getPipelineNodeCode,
  hydrateCodingWorkspacePolicy,
  hydratePipelineConfigs,
} from '../engine/pipelineEngine.ts';
import { defaultRuntimeBridge, type RuntimeBridge } from '../runtime/runtimeBridge.ts';
import type {
  AIAgentConfig,
  AIServiceId,
  AgentDetailedSettings,
  AgentPersonalGuideline,
  DepartmentDefinition,
  SharedControlStore,
  WorkPlanRecord,
} from '../types/controlCenter.ts';

export const DEPARTMENTS: Record<
  'general_chat' | 'development' | 'shared_support',
  DepartmentDefinition
> = {
  general_chat: {
    id: 'general_chat',
    name: '일반팀',
    responsibilities: [
      '일반 대화 및 회의',
      '인터넷 검색 및 자료 조사',
      '기획 및 업무 분배',
      '공동 조사 및 교차 검증',
      '작업 결과 검토 및 보고',
    ],
  },
  development: {
    id: 'development',
    name: '코딩팀',
    responsibilities: [
      '코드 분석',
      '코드 작성 및 수정',
      '기능 구현 및 오류 수정',
      '테스트 및 빌드 검증',
      '순차 작업 및 작업일지 인수인계',
    ],
  },
  shared_support: {
    id: 'shared_support',
    name: '통합팀',
    responsibilities: [
      '일반 업무 지원 (일반팀 규칙 적용)',
      '개발 업무 지원 (코딩팀 순차 작업 및 인수인계 규칙 적용)',
      '자료 조사 및 교차 검증',
      '코드 보조 및 테스트 검증 지원',
    ],
  },
};

// 삭제된 직원: 저장된 데이터에 남아 있어도 불러올 때 제외한다
const RETIRED_AGENT_IDS = new Set(['ollama', 'codex', 'aider', 'cezar']);

// 이름이 바뀐 직원: 저장된 이름이 남아 있어도 불러올 때 새 이름으로 덮어쓴다
const RENAMED_AGENT_NAMES: Partial<Record<string, string>> = { gemini_work: '제미나이 워크' };

export function createInitialAgents(): AIAgentConfig[] {
  return [
    {
      id: 'gpt',
      moduleCode: getPipelineNodeCode('gpt'),
      name: 'GPT',
      department: 'general_chat',
      rank: '부장',
      hasCommandAuthority: true,
      isCentralLead: true,
      workStatus: '미연결',
      connectionStatus: '미연결',
      responsibilities: DEPARTMENTS.general_chat.responsibilities,
      probe: null,
    },
    {
      id: 'gemini',
      moduleCode: getPipelineNodeCode('gemini'),
      name: 'Gemini',
      department: 'general_chat',
      rank: '팀장',
      hasCommandAuthority: false,
      isCentralLead: false,
      workStatus: '미연결',
      connectionStatus: '미연결',
      responsibilities: DEPARTMENTS.general_chat.responsibilities,
      probe: null,
    },
    {
      id: 'antigravity',
      moduleCode: getPipelineNodeCode('antigravity'),
      name: 'Antigravity',
      department: 'development',
      jobTrack: 'development',
      rank: '신입사원',
      hasCommandAuthority: false,
      isCentralLead: false,
      workStatus: '미연결',
      connectionStatus: '미연결',
      responsibilities: DEPARTMENTS.development.responsibilities,
      probe: null,
    },
    {
      id: 'gemini_work',
      moduleCode: getPipelineNodeCode('gemini_work'),
      name: '제미나이 워크',
      department: 'shared_support',
      jobTrack: 'multi',
      rank: '신입사원',
      hasCommandAuthority: false,
      assignableBy: '관리자 및 GPT 부장',
      isCentralLead: false,
      workStatus: '미연결',
      connectionStatus: '미연결',
      responsibilities: DEPARTMENTS.shared_support.responsibilities,
      probe: null,
    },
    {
      id: 'tosuni',
      moduleCode: getPipelineNodeCode('tosuni'),
      name: '토순이',
      department: 'shared_support',
      jobTrack: 'multi',
      rank: '신입사원',
      hasCommandAuthority: false,
      assignableBy: '관리자 및 GPT 부장',
      isCentralLead: false,
      workStatus: '미연결',
      connectionStatus: '미연결',
      responsibilities: DEPARTMENTS.shared_support.responsibilities,
      probe: null,
    },
    {
      id: 'claude',
      moduleCode: getPipelineNodeCode('claude'),
      name: 'Claude',
      department: 'development',
      jobTrack: 'development',
      rank: '팀장',
      hasCommandAuthority: false,
      assignableBy: '관리자 및 GPT 부장',
      isCentralLead: false,
      workStatus: '미연결',
      connectionStatus: '미연결',
      responsibilities: DEPARTMENTS.development.responsibilities,
      probe: null,
    },
  ];
}

function hydrateAgentSettingsMap(
  agents: AIAgentConfig[],
  existing?: Partial<Record<AIServiceId, AgentDetailedSettings>>
): Partial<Record<AIServiceId, AgentDetailedSettings>> {
  const result: Partial<Record<AIServiceId, AgentDetailedSettings>> = {};
  for (const agent of agents) {
    const defaults = createDefaultAgentDetailedSettings(agent);
    const saved = existing?.[agent.id];
    result[agent.id] = saved
      ? {
          workPermissions: {
            ...defaults.workPermissions,
            ...(saved.workPermissions ?? {}),
          },
          externalAccess: {
            ...defaults.externalAccess,
            ...(saved.externalAccess ?? {}),
          },
          updatedAt: saved.updatedAt ?? defaults.updatedAt,
        }
      : defaults;
  }
  return result;
}

function hydratePersonalGuidelinesMap(
  agents: AIAgentConfig[],
  existing?: Partial<Record<AIServiceId, AgentPersonalGuideline>>
): Partial<Record<AIServiceId, AgentPersonalGuideline>> {
  const result: Partial<Record<AIServiceId, AgentPersonalGuideline>> = {};
  for (const agent of agents) {
    const defaults = createDefaultPersonalGuideline(agent);
    const saved = existing?.[agent.id];
    result[agent.id] = saved
      ? {
          assignedWork: saved.assignedWork ?? defaults.assignedWork,
          personalRole: saved.personalRole ?? defaults.personalRole,
          workRules: saved.workRules ?? defaults.workRules,
          content: saved.content ?? defaults.content,
          updatedAt: saved.updatedAt ?? defaults.updatedAt,
        }
      : defaults;
  }
  return result;
}

export function createInitialStore(): SharedControlStore {
  const agents = createInitialAgents();
  return {
    version: '0.2.0',
    agents,
    commands: [],
    tasks: [],
    assignments: [],
    messages: [],
    errors: [],
    savedDeliverables: [],
    workLogs: [],
    handoffRecords: [],
    selectedModelsByAgent: {},
    layoutPreferences: clampLayoutPreferences(undefined),
    unifiedGuidelines: createDefaultUnifiedGuidelines(),
    teamPrompts: createDefaultTeamPrompts(),
    workPlans: [],
    storageVaults: createDefaultStorageVaultRegistry(),
    referenceLibrary: [],
    agentSettingsById: hydrateAgentSettingsMap(agents),
    personalGuidelinesById: hydratePersonalGuidelinesMap(agents),
    generalTeamPolicy: createDefaultGeneralTeamPolicy(),
    codingTeamLock: createDefaultCodingTeamLock(),
    pipelineConfigs: createDefaultPipelineConfigs(),
    codingWorkspacePolicy: createDefaultCodingWorkspacePolicy(),
    lastChatCleanupAt: new Date().toISOString(),
    lastSavedAt: new Date().toISOString(),
  };
}

export interface SharedStorageProvider {
  load: () => Promise<SharedControlStore>;
  save: (store: SharedControlStore) => Promise<SharedControlStore>;
  reset: () => Promise<SharedControlStore>;
}

export function createSharedRepository(
  bridge: RuntimeBridge = defaultRuntimeBridge
): SharedStorageProvider {
  return {
    async load() {
      const existing = await bridge.loadStore();
      if (existing) {
        const normalizedAgents: AIAgentConfig[] = existing.agents
          .filter((agent) => !RETIRED_AGENT_IDS.has(agent.id as string))
          .map((agent) => {
          const normalizedRank = normalizeRank(agent.rank);
          return {
            ...agent,
            moduleCode: getPipelineNodeCode(agent.id),
            name: RENAMED_AGENT_NAMES[agent.id] ?? agent.name,
            rank: normalizedRank,
            hasCommandAuthority: resolveCommandAuthority({
              rank: normalizedRank,
              hasCommandAuthority: agent.hasCommandAuthority,
            }),
          };
        });
        const existingIds = new Set(normalizedAgents.map((a) => a.id));
        for (const defaultAgent of createInitialAgents()) {
          if (!existingIds.has(defaultAgent.id)) {
            normalizedAgents.push(defaultAgent);
          }
        }
        const defaultGuidelines = createDefaultUnifiedGuidelines();
        const defaultGeneralPolicy = createDefaultGeneralTeamPolicy();
        const defaultCodingLock = createDefaultCodingTeamLock();

        // 삭제된 직원이 코딩 잠금을 쥔 채로 남지 않도록 해제
        const savedLock = existing.codingTeamLock;
        const usableLock =
          savedLock && RETIRED_AGENT_IDS.has(savedLock.activeAgentId as string)
            ? undefined
            : savedLock;

        return {
          ...existing,
          agents: normalizedAgents,
          savedDeliverables: Array.isArray(existing.savedDeliverables)
            ? existing.savedDeliverables
            : [],
          workLogs: Array.isArray(existing.workLogs) ? existing.workLogs : [],
          handoffRecords: Array.isArray(existing.handoffRecords)
            ? existing.handoffRecords
            : [],
          selectedModelsByAgent:
            existing.selectedModelsByAgent &&
            typeof existing.selectedModelsByAgent === 'object'
              ? existing.selectedModelsByAgent
              : {},
          layoutPreferences: clampLayoutPreferences(existing.layoutPreferences),
          unifiedGuidelines:
            existing.unifiedGuidelines &&
            typeof existing.unifiedGuidelines === 'object'
              ? {
                  ...defaultGuidelines,
                  ...existing.unifiedGuidelines,
                  updatedBy: '관리자',
                }
              : defaultGuidelines,
          teamPrompts: hydrateTeamPromptsMap(existing.teamPrompts),
          workPlans: Array.isArray(existing.workPlans)
            ? existing.workPlans.filter(
                (item): item is WorkPlanRecord =>
                  Boolean(item) &&
                  typeof item === 'object' &&
                  typeof item.id === 'string' &&
                  typeof item.title === 'string' &&
                  typeof item.content === 'string'
              )
            : [],
          storageVaults: hydrateStorageVaultRegistry(existing.storageVaults),
          referenceLibrary: Array.isArray(existing.referenceLibrary)
            ? existing.referenceLibrary.map(hydrateReferenceProject)
            : [],
          agentSettingsById: hydrateAgentSettingsMap(
            normalizedAgents,
            existing.agentSettingsById
          ),
          personalGuidelinesById: hydratePersonalGuidelinesMap(
            normalizedAgents,
            existing.personalGuidelinesById
          ),
          generalTeamPolicy:
            existing.generalTeamPolicy &&
            typeof existing.generalTeamPolicy === 'object'
              ? {
                  ...defaultGeneralPolicy,
                  ...existing.generalTeamPolicy,
                }
              : defaultGeneralPolicy,
          codingTeamLock:
            usableLock &&
            typeof usableLock === 'object'
              ? {
                  ...defaultCodingLock,
                  ...usableLock,
                  waitingAgentIds: Array.isArray(
                    usableLock.waitingAgentIds
                  )
                    ? usableLock.waitingAgentIds
                    : [],
                }
              : defaultCodingLock,
          pipelineConfigs: hydratePipelineConfigs(existing.pipelineConfigs),
          codingWorkspacePolicy: hydrateCodingWorkspacePolicy(
            existing.codingWorkspacePolicy
          ),
        };
      }
      const initial = createInitialStore();
      return bridge.saveStore(initial);
    },
    async save(store) {
      return bridge.saveStore(store);
    },
    async reset() {
      await bridge.clearStore();
      const fresh = createInitialStore();
      return bridge.saveStore(fresh);
    },
  };
}
