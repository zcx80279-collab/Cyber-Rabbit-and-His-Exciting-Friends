import {
  isOpenWorkOrderStatus,
  resolveAgentSelectedModel,
} from './chatModePolicy.ts';
import type {
  AIAgentConfig,
  AIServiceId,
  AgentDetailedSettings,
  AgentExternalAccessPermissions,
  AgentPersonalGuideline,
  AgentWorkPermissions,
  CodingTeamLockState,
  ConnectionStatus,
  ControlCenterLayoutPreferences,
  DepartmentId,
  GeneralTeamPolicy,
  JobTrack,
  ProjectAdditionalRecordsSection,
  ProjectStoragePaths,
  QuotaInfo,
  Rank,
  ReferenceDocument,
  ReferenceProject,
  SharedControlStore,
  StorageDriveKey,
  StorageVaultEntry,
  StorageVaultKind,
  StorageVaultRegistry,
  TaskAssignment,
  TaskRecord,
  TeamPromptDoc,
  TeamPromptId,
  TeamPromptsMap,
  UnifiedGuidelinesDoc,
  WorkLogEntry,
  WorkPlanRecord,
  WorkStatus,
} from '../types/controlCenter.ts';
import type {
  EmployeeUsageLimitStatus,
  EmployeeUsageLimitsMap,
} from '../types/usageLimits.ts';


/**
 * Organization rank hierarchy (Section 5):
 * 관리자(사용자, 최우선 명령권) > 부장 > 팀장 > 일반사원 > 신입사원
 */
export const USER_ADMIN_RANK = '관리자' as const;

export const AI_ASSIGNABLE_RANKS: ReadonlyArray<Exclude<Rank, '신입'>> = [
  '부장',
  '팀장',
  '일반사원',
  '신입사원',
];

export const FULL_RANK_HIERARCHY = [
  USER_ADMIN_RANK,
  ...AI_ASSIGNABLE_RANKS,
] as const;

export function normalizeRank(rank: Rank): Exclude<Rank, '신입'> {
  return rank === '신입' ? '신입사원' : rank;
}

/**
 * Command authority is explicitly decoupled from rank order.
 * Only 관리자 (user) and 부장 may hold command authority.
 * 팀장 / 일반사원 / 신입사원 NEVER hold command authority regardless of rank order.
 */
export function canRankHoldCommandAuthority(
  rank: Rank | typeof USER_ADMIN_RANK
): boolean {
  return rank === USER_ADMIN_RANK || rank === '부장';
}

export function resolveCommandAuthority(agent: {
  rank: Rank;
  hasCommandAuthority?: boolean;
}): boolean {
  if (!canRankHoldCommandAuthority(agent.rank)) {
    return false;
  }
  return agent.hasCommandAuthority ?? agent.rank === '부장';
}

export function checkCommandAuthorityForAssignment(params: {
  actorId: AIServiceId | 'USER';
  agents: ReadonlyArray<AIAgentConfig>;
}): { allowed: boolean; reason?: string } {
  if (params.actorId === 'USER') {
    return { allowed: true };
  }
  const actor = params.agents.find((a) => a.id === params.actorId);
  if (!actor) {
    return {
      allowed: false,
      reason: '명령권자 정보를 찾을 수 없습니다.',
    };
  }
  if (!resolveCommandAuthority(actor)) {
    return {
      allowed: false,
      reason: `${actor.name}(${normalizeRank(actor.rank)})은(는) 명령권이 없습니다. 업무 배정 및 인수인계 명령은 관리자와 부장만 수행할 수 있습니다.`,
    };
  }
  return { allowed: true };
}

export const DEFAULT_LAYOUT_PREFERENCES: ControlCenterLayoutPreferences = {
  leftWidth: 256,
  rightWidth: 300,
  leftCollapsed: false,
  rightCollapsed: false,
};

export const LAYOUT_BOUNDS = {
  minLeftWidth: 196,
  maxLeftWidth: 380,
  minRightWidth: 240,
  maxRightWidth: 460,
} as const;

export function clampLayoutPreferences(
  raw?: Partial<ControlCenterLayoutPreferences> | null
): ControlCenterLayoutPreferences {
  const leftWidth =
    typeof raw?.leftWidth === 'number' && Number.isFinite(raw.leftWidth)
      ? Math.max(
          LAYOUT_BOUNDS.minLeftWidth,
          Math.min(LAYOUT_BOUNDS.maxLeftWidth, Math.round(raw.leftWidth))
        )
      : DEFAULT_LAYOUT_PREFERENCES.leftWidth;

  const rightWidth =
    typeof raw?.rightWidth === 'number' && Number.isFinite(raw.rightWidth)
      ? Math.max(
          LAYOUT_BOUNDS.minRightWidth,
          Math.min(LAYOUT_BOUNDS.maxRightWidth, Math.round(raw.rightWidth))
        )
      : DEFAULT_LAYOUT_PREFERENCES.rightWidth;

  return {
    leftWidth,
    rightWidth,
    leftCollapsed: Boolean(raw?.leftCollapsed),
    rightCollapsed: Boolean(raw?.rightCollapsed),
  };
}

export function createDefaultUnifiedGuidelines(): UnifiedGuidelinesDoc {
  return {
    content: '',
    version: 1,
    updatedAt: new Date().toISOString(),
    updatedBy: '관리자',
  };
}

export function createDefaultTeamPromptDoc(
  now = new Date().toISOString()
): TeamPromptDoc {
  return {
    content: '',
    version: 0,
    updatedAt: now,
    updatedBy: '관리자',
  };
}

export function createDefaultTeamPrompts(): TeamPromptsMap {
  const now = new Date().toISOString();
  return {
    general: createDefaultTeamPromptDoc(now),
    coding: createDefaultTeamPromptDoc(now),
    unified: createDefaultTeamPromptDoc(now),
  };
}

export function hydrateTeamPromptsMap(
  raw?: Partial<Record<TeamPromptId, Partial<TeamPromptDoc>>> | null
): TeamPromptsMap {
  const defaults = createDefaultTeamPrompts();
  const hydrateOne = (id: TeamPromptId): TeamPromptDoc => {
    const candidate = raw?.[id];
    if (!candidate || typeof candidate !== 'object') {
      return defaults[id];
    }
    return {
      content: typeof candidate.content === 'string' ? candidate.content : '',
      version:
        typeof candidate.version === 'number' && Number.isFinite(candidate.version)
          ? candidate.version
          : 0,
      updatedAt:
        typeof candidate.updatedAt === 'string' && candidate.updatedAt
          ? candidate.updatedAt
          : defaults[id].updatedAt,
      updatedBy: '관리자',
    };
  };
  return {
    general: hydrateOne('general'),
    coding: hydrateOne('coding'),
    unified: hydrateOne('unified'),
  };
}

export function createDefaultGeneralTeamPolicy(): GeneralTeamPolicy {
  return {
    allowConcurrentCollaboration: true,
    crossCheckEnabled: true,
  };
}

export function createDefaultCodingTeamLock(): CodingTeamLockState {
  return {
    activeAgentId: null,
    activeTaskId: null,
    lockedAt: null,
    waitingAgentIds: [],
    lastCompletedWorkLogId: null,
    lastHandedOffBy: null,
  };
}

export type CapabilitySupportStatus = 'not_integrated' | 'policy_only';

export interface CapabilityDescriptor<K extends string> {
  key: K;
  label: string;
  description: string;
  actualSupport: CapabilitySupportStatus;
  actualSupportLabel: string;
}

/**
 * Section 4-5: Separates actual runtime support from administrator permission toggles.
 * Enabling an admin toggle NEVER falsely marks an unintegrated capability as executable.
 */
export const WORK_PERMISSION_DESCRIPTORS: ReadonlyArray<
  CapabilityDescriptor<keyof AgentWorkPermissions>
> = [
  {
    key: 'webSearch',
    label: '인터넷 검색',
    description: '외부 웹 검색 도구 호출 권한',
    actualSupport: 'not_integrated',
    actualSupportLabel: '미연동 (후속 연동)',
  },
  {
    key: 'imageGeneration',
    label: '사진 및 이미지 생성',
    description: '이미지 생성 도구 호출 권한',
    actualSupport: 'not_integrated',
    actualSupportLabel: '미연동 (후속 연동)',
  },
  {
    key: 'coding',
    label: '코딩',
    description: '소스 코드 작성 및 수정 업무 수행 권한',
    actualSupport: 'not_integrated',
    actualSupportLabel: '미연동 (후속 연동)',
  },
  {
    key: 'programExecution',
    label: '프로그램 실행',
    description: '로컬 터미널·스크립트·외부 프로그램 실행 권한',
    actualSupport: 'not_integrated',
    actualSupportLabel: '미연동 (후속 연동)',
  },
  {
    key: 'fileRead',
    label: '파일 읽기',
    description: '로컬·저장소 파일 열람 권한',
    actualSupport: 'not_integrated',
    actualSupportLabel: '미연동 (후속 연동)',
  },
  {
    key: 'fileWrite',
    label: '파일 생성 및 수정',
    description: '로컬·저장소 파일 생성·수정 권한',
    actualSupport: 'not_integrated',
    actualSupportLabel: '미연동 (후속 연동)',
  },
  {
    key: 'agentCollaboration',
    label: '직원 간 협업',
    description: '의견 교환 및 교차 검증 참여 권한 (명령권과 별도)',
    actualSupport: 'not_integrated',
    actualSupportLabel: '미연동 (후속 연동)',
  },
  {
    key: 'noSmallTalk',
    label: '잡담 금지',
    description: '일반 대화 차단 및 실무 응답 집중 규칙',
    actualSupport: 'policy_only',
    actualSupportLabel: '정책 설정 저장됨',
  },
];

export const EXTERNAL_ACCESS_DESCRIPTORS: ReadonlyArray<
  CapabilityDescriptor<keyof AgentExternalAccessPermissions>
> = [
  {
    key: 'github',
    label: 'GitHub',
    description: 'GitHub 저장소 조회 및 작업 접근 권한',
    actualSupport: 'not_integrated',
    actualSupportLabel: '미연동 (후속 연동)',
  },
  {
    key: 'googleDrive',
    label: 'Google Drive',
    description: 'Google Drive 자료 접근 권한',
    actualSupport: 'not_integrated',
    actualSupportLabel: '미연동 (후속 연동)',
  },
  {
    key: 'driveC',
    label: 'C드라이브',
    description: '로컬 C드라이브 경로 접근 권한',
    actualSupport: 'not_integrated',
    actualSupportLabel: '미연동 (후속 연동)',
  },
  {
    key: 'driveD',
    label: 'D드라이브',
    description: '로컬 D드라이브 경로 접근 권한',
    actualSupport: 'not_integrated',
    actualSupportLabel: '미연동 (후속 연동)',
  },
];

export function createDefaultAgentDetailedSettings(
  agent: Pick<AIAgentConfig, 'id' | 'department'>
): AgentDetailedSettings {
  if (agent.department === 'shared_support') {
    return {
      workPermissions: {
        webSearch: false,
        imageGeneration: false,
        coding: false,
        programExecution: false,
        fileRead: false,
        fileWrite: false,
        agentCollaboration: true,
        noSmallTalk: false,
      },
      externalAccess: {
        github: false,
        googleDrive: false,
        driveC: false,
        driveD: false,
      },
      updatedAt: new Date().toISOString(),
    };
  }
  const isDev = agent.department === 'development';
  return {
    workPermissions: {
      webSearch: !isDev,
      imageGeneration: false,
      coding: isDev,
      programExecution: false,
      fileRead: isDev,
      fileWrite: isDev,
      agentCollaboration: true,
      noSmallTalk: isDev,
    },
    externalAccess: {
      github: false,
      googleDrive: false,
      driveC: false,
      driveD: false,
    },
    updatedAt: new Date().toISOString(),
  };
}

export function createDefaultPersonalGuideline(
  agent: Pick<AIAgentConfig, 'id' | 'department' | 'responsibilities'>
): AgentPersonalGuideline {
  return {
    assignedWork: agent.responsibilities.join(', '),
    personalRole: '',
    workRules: '',
    updatedAt: new Date().toISOString(),
  };
}

/**
 * Section 4-4: Selective Reference Library Contract.
 * Exposes ONLY project names, brief descriptions, and document metadata (NOT full bodies)
 * so future AI integration never injects all reference contents on every request.
 */
export interface ReferenceIndexEntry {
  projectId: string;
  projectName: string;
  folderName?: string;
  summary: string;
  documents: Array<{
    docId: string;
    title: string;
    fileName?: string;
    format: ReferenceDocument['format'];
    updatedAt: string;
  }>;
}

export function buildReferenceIndexCatalog(
  projects: ReadonlyArray<ReferenceProject> | undefined
): ReferenceIndexEntry[] {
  if (!projects || projects.length === 0) return [];
  return projects.map((project: ReferenceProject) => ({
    projectId: project.id,
    projectName: project.name,
    folderName: project.folderName,
    summary: project.summary,
    documents: project.documents.map((doc: ReferenceDocument) => ({
      docId: doc.id,
      title: doc.title,
      fileName: doc.fileName,
      format: doc.format,
      updatedAt: doc.updatedAt,
    })),
  }));
}

export const STORAGE_VAULT_DEFINITIONS: ReadonlyArray<{
  kind: StorageVaultKind;
  order: number;
  label: string;
  description: string;
}> = [
  {
    kind: 'backup',
    order: 1,
    label: '백업',
    description: '시스템 및 작업 데이터 백업 보관 경로',
  },
  {
    kind: 'project_hub',
    order: 2,
    label: '프로젝트 모음실',
    description: '전체 프로젝트 통합 보관 경로',
  },
  {
    kind: 'central_db',
    order: 3,
    label: '중앙 데이터베이스',
    description: '전사 공통 기준 자료 및 데이터베이스 보관 경로',
  },
  {
    kind: 'plan_room',
    order: 4,
    label: '계획소',
    description: '작업 계획서 문서 보관 경로',
  },
  {
    kind: 'work_reports',
    order: 5,
    label: '작업완료보고서',
    description: '완료 및 서명된 업무 보고서 보관 경로',
  },
  {
    kind: 'handoff',
    order: 6,
    label: '인수인계',
    description: '직원 간 작업 인수인계 기록 보관 경로',
  },
];

export function createDefaultStorageVaultRegistry(): StorageVaultRegistry {
  return {
    backup: { kind: 'backup', driveD: null, driveG: null, updatedAt: null },
    project_hub: {
      kind: 'project_hub',
      driveD: null,
      driveG: null,
      updatedAt: null,
    },
    central_db: {
      kind: 'central_db',
      driveD: null,
      driveG: null,
      updatedAt: null,
    },
    plan_room: {
      kind: 'plan_room',
      driveD: null,
      driveG: null,
      updatedAt: null,
    },
    work_reports: {
      kind: 'work_reports',
      driveD: null,
      driveG: null,
      updatedAt: null,
    },
    handoff: { kind: 'handoff', driveD: null, driveG: null, updatedAt: null },
  };
}

export function hydrateStorageVaultRegistry(
  raw?: Partial<Record<StorageVaultKind, Partial<StorageVaultEntry>>> | null
): StorageVaultRegistry {
  const defaults = createDefaultStorageVaultRegistry();
  const hydrateEntry = (kind: StorageVaultKind): StorageVaultEntry => {
    const candidate = raw?.[kind];
    if (!candidate || typeof candidate !== 'object') {
      return defaults[kind];
    }
    const driveD =
      typeof candidate.driveD === 'string' && candidate.driveD.trim()
        ? candidate.driveD.trim()
        : null;
    const driveG =
      typeof candidate.driveG === 'string' && candidate.driveG.trim()
        ? candidate.driveG.trim()
        : null;
    return {
      kind,
      driveD,
      driveG,
      updatedAt:
        typeof candidate.updatedAt === 'string' && candidate.updatedAt
          ? candidate.updatedAt
          : null,
    };
  };

  return {
    backup: hydrateEntry('backup'),
    project_hub: hydrateEntry('project_hub'),
    central_db: hydrateEntry('central_db'),
    plan_room: hydrateEntry('plan_room'),
    work_reports: hydrateEntry('work_reports'),
    handoff: hydrateEntry('handoff'),
  };
}

export function createDefaultProjectStoragePaths(): ProjectStoragePaths {
  return { driveD: null, driveG: null };
}

export function createDefaultProjectAdditionalRecords(): ProjectAdditionalRecordsSection {
  return { workLogIds: [], extraItems: [] };
}

export function hydrateReferenceProject(
  project: ReferenceProject
): ReferenceProject {
  const rawPaths = project.storagePaths;
  const storagePaths: ProjectStoragePaths = {
    driveD:
      typeof rawPaths?.driveD === 'string' && rawPaths.driveD.trim()
        ? rawPaths.driveD.trim()
        : null,
    driveG:
      typeof rawPaths?.driveG === 'string' && rawPaths.driveG.trim()
        ? rawPaths.driveG.trim()
        : null,
  };
  const linkedWorkPlanIds = Array.isArray(project.linkedWorkPlanIds)
    ? Array.from(
        new Set(
          project.linkedWorkPlanIds.filter(
            (id): id is string => typeof id === 'string' && id.trim().length > 0
          )
        )
      )
    : [];
  const rawExtra = project.additionalRecords;
  const additionalRecords: ProjectAdditionalRecordsSection = {
    workLogIds: Array.isArray(rawExtra?.workLogIds)
      ? rawExtra.workLogIds.filter((id): id is string => typeof id === 'string')
      : [],
    extraItems: Array.isArray(rawExtra?.extraItems)
      ? rawExtra.extraItems.filter(
          (item) =>
            Boolean(item) &&
            typeof item === 'object' &&
            typeof item.id === 'string' &&
            typeof item.title === 'string'
        )
      : [],
  };

  return {
    ...project,
    documents: Array.isArray(project.documents) ? project.documents : [],
    linkedWorkPlanIds,
    storagePaths,
    additionalRecords,
  };
}

/**
 * Structured lookup helper: resolves a single vault path by kind and drive
 * so future Control Center dispatch can retrieve only the required path without broadcasting all storage configs.
 */
export function resolveStorageVaultPath(
  registry:
    | Partial<Record<StorageVaultKind, Partial<StorageVaultEntry>>>
    | undefined
    | null,
  kind: StorageVaultKind,
  drive: StorageDriveKey
): string | null {
  const hydrated = hydrateStorageVaultRegistry(registry);
  return hydrated[kind][drive];
}

/**
 * Structured lookup helper: resolves a single project's storage & plan metadata by project ID.
 */
export function resolveProjectStorageEntry(
  projects: ReadonlyArray<ReferenceProject> | undefined,
  projectId: string
): {
  projectId: string;
  projectName: string;
  storagePaths: ProjectStoragePaths;
  linkedWorkPlanIds: string[];
  additionalRecords: ProjectAdditionalRecordsSection;
} | null {
  const found = (projects ?? []).find((p) => p.id === projectId);
  if (!found) return null;
  const hydrated = hydrateReferenceProject(found);
  return {
    projectId: hydrated.id,
    projectName: hydrated.name,
    storagePaths: hydrated.storagePaths ?? createDefaultProjectStoragePaths(),
    linkedWorkPlanIds: hydrated.linkedWorkPlanIds ?? [],
    additionalRecords:
      hydrated.additionalRecords ?? createDefaultProjectAdditionalRecords(),
  };
}

export function getProjectLinkedWorkPlans(
  project: Pick<ReferenceProject, 'linkedWorkPlanIds'> | null | undefined,
  workPlans: ReadonlyArray<WorkPlanRecord> | undefined
): WorkPlanRecord[] {
  if (!project?.linkedWorkPlanIds?.length || !workPlans?.length) return [];
  const planById = new Map(workPlans.map((p) => [p.id, p]));
  const linked: WorkPlanRecord[] = [];
  for (const id of project.linkedWorkPlanIds) {
    const plan = planById.get(id);
    if (plan) linked.push(plan);
  }
  return linked;
}

export function getReferenceDocumentBody(
  projects: ReadonlyArray<ReferenceProject> | undefined,
  projectId: string,
  docId: string
): ReferenceDocument | null {
  const project = (projects ?? []).find((p) => p.id === projectId);
  if (!project) return null;
  return project.documents.find((d) => d.id === docId) ?? null;
}

export interface SelectiveReferenceMatch {
  projectId: string;
  projectName: string;
  doc: ReferenceDocument;
}

/**
 * Selects ONLY documents explicitly referenced by title/filename in the active instruction
 * so AI employees stay aware of the catalog without loading unrelated full documents.
 */
export function findRelevantReferenceMatches(
  projects: ReadonlyArray<ReferenceProject> | undefined,
  queryText: string,
  maxMatches = 2
): SelectiveReferenceMatch[] {
  if (!projects || projects.length === 0) return [];
  const normalizedQuery = queryText.trim().toLowerCase();
  if (!normalizedQuery) return [];

  const matches: SelectiveReferenceMatch[] = [];
  for (const project of projects) {
    for (const doc of project.documents) {
      const titleKey = doc.title.trim().toLowerCase();
      const fileKey = doc.fileName?.trim().toLowerCase() ?? '';
      const matchedTitle = titleKey.length >= 2 && normalizedQuery.includes(titleKey);
      const matchedFile = fileKey.length >= 3 && normalizedQuery.includes(fileKey);
      if (matchedTitle || matchedFile) {
        matches.push({
          projectId: project.id,
          projectName: project.name,
          doc,
        });
        if (matches.length >= maxMatches) {
          return matches;
        }
      }
    }
  }
  return matches;
}

export function buildSelectiveReferencePromptBlock(params: {
  projects: ReadonlyArray<ReferenceProject> | undefined;
  queryText?: string;
  resolvedBodies?: ReadonlyArray<{
    projectName: string;
    title: string;
    format: ReferenceDocument['format'];
    content: string;
  }>;
}): string {
  const catalog = buildReferenceIndexCatalog(params.projects);
  if (catalog.length === 0) return '';

  const lines: string[] = [
    '[통합 자료실 인덱스 — 프로젝트명 및 자료 목록만 기본 제공, 필요한 자료만 선택 열람]',
  ];
  for (const entry of catalog) {
    const docList =
      entry.documents.length > 0
        ? entry.documents
            .map((d) => `${d.title}.${d.format}`)
            .slice(0, 12)
            .join(', ')
        : '(등록된 자료 없음)';
    lines.push(
      `- ${entry.projectName}${entry.summary ? ` (${entry.summary})` : ''}: ${docList}`
    );
  }

  const bodies = params.resolvedBodies ?? [];
  if (bodies.length > 0) {
    lines.push('', '[선택 열람된 참조 자료 본문]');
    for (const body of bodies) {
      const snippet = body.content.trim().slice(0, 2000);
      lines.push(
        `--- ${body.projectName} / ${body.title}.${body.format} ---`,
        snippet || '(내용 없음)'
      );
    }
  }

  return lines.join('\n');
}

/**
 * Section 4-3 & 4-6: Future integration hook for attaching unified + personal guidelines
 * to outgoing AI requests (not auto-injected in this phase per Section 9).
 */
export function buildGuidelineInjectionContract(params: {
  unifiedGuidelines?: UnifiedGuidelinesDoc;
  personalGuideline?: AgentPersonalGuideline;
  referenceIndex?: ReferenceIndexEntry[];
}) {
  return {
    integrationStatus: 'ready_for_downstream_binding' as const,
    unifiedGuidelinesVersion: params.unifiedGuidelines?.version ?? 0,
    hasUnifiedGuidelines: Boolean(params.unifiedGuidelines?.content.trim()),
    hasPersonalGuideline: Boolean(
      params.personalGuideline?.assignedWork.trim() ||
        params.personalGuideline?.personalRole.trim() ||
        params.personalGuideline?.workRules.trim()
    ),
    referenceProjectCount: params.referenceIndex?.length ?? 0,
  };
}

/**
 * Section 6-2: Coding Team Sequential Execution & Lock Validation.
 * - Coding team agents NEVER work concurrently.
 * - Next coding agent cannot start until the previous coding agent has completed and written a work log.
 */
export function canCodingAgentStartWork(params: {
  agents: ReadonlyArray<AIAgentConfig>;
  codingTeamLock: CodingTeamLockState;
  agentId: AIServiceId;
  taskId?: string | null;
  workLogs: ReadonlyArray<WorkLogEntry>;
}): { allowed: boolean; reason?: string } {
  const target = params.agents.find((a) => a.id === params.agentId);
  if (
    !target ||
    (target.department !== 'development' &&
      target.department !== 'shared_support' &&
      target.jobTrack !== 'multi')
  ) {
    return { allowed: true };
  }

  const { activeAgentId, activeTaskId, lastHandedOffBy, lastCompletedWorkLogId } =
    params.codingTeamLock;

  if (activeAgentId && activeAgentId !== params.agentId) {
    const holder = params.agents.find((a) => a.id === activeAgentId);
    return {
      allowed: false,
      reason: `코딩팀은 동시 작업이 금지되어 있습니다. 현재 담당자(${holder?.name ?? activeAgentId})의 작업 완료 및 인수인계까지 대기하세요.`,
    };
  }

  if (
    lastHandedOffBy &&
    lastHandedOffBy !== params.agentId &&
    activeTaskId &&
    params.taskId &&
    activeTaskId === params.taskId
  ) {
    const hasPriorLog =
      Boolean(lastCompletedWorkLogId) &&
      params.workLogs.some(
        (w) =>
          w.id === lastCompletedWorkLogId &&
          w.taskId === params.taskId &&
          w.agentIds.includes(lastHandedOffBy)
      );
    if (!hasPriorLog) {
      const prevAgent = params.agents.find((a) => a.id === lastHandedOffBy);
      return {
        allowed: false,
        reason: `다음 코딩팀 담당자가 시작하기 전에 이전 담당자(${prevAgent?.name ?? lastHandedOffBy})의 작업일지가 작성되어야 합니다.`,
      };
    }
  }

  return { allowed: true };
}

export const HANDOFF_PROCEDURE_STEPS: ReadonlyArray<{
  step: number;
  title: string;
  detail: string;
}> = [
  { step: 1, title: '업무 수행', detail: '배정된 담당 직원이 업무를 직접 수행합니다.' },
  {
    step: 2,
    title: '완료·불가 사유 보고',
    detail: '완료 결과 또는 기능·권한 부족, 한도 소진 등 수행 불가 사유를 부장에게 보고합니다.',
  },
  {
    step: 3,
    title: '다음 담당자 결정',
    detail: '부장(또는 관리자)이 후속 담당자를 결정합니다.',
  },
  {
    step: 4,
    title: '인수인계 명령',
    detail: '명령권자(관리자·부장)가 인수인계를 공식 명령합니다.',
  },
  {
    step: 5,
    title: '작업일지 작성',
    detail: '기존 담당자가 필수 10개 항목을 포함한 작업일지를 기록합니다.',
  },
  {
    step: 6,
    title: '자료 및 작업일지 전달',
    detail: '작업일지와 필요한 참조 자료를 다음 담당자에게 전달합니다.',
  },
  {
    step: 7,
    title: '확인 후 작업 착수',
    detail: '다음 담당자가 인계 내용을 확인한 뒤 작업을 시작합니다.',
  },
];

const APPROACHING_LIMIT_PERCENT_THRESHOLD = 15;

export interface AgentQuotaReferenceEntry {
  agentId: AIServiceId;
  agentName: string;
  department: DepartmentId;
  rank: Exclude<Rank, '신입'>;
  connectionStatus: ConnectionStatus;
  workStatus: WorkStatus;
  /** 커넥터 상태 점검(probe) 및 실행 응답 헤더 기반 실시간 한도 정보 */
  probeQuota: QuotaInfo | null;
  /** 5분 주기 백그라운드 스케줄러 + 30초 UI 폴링 기반 한도 정보 (현재 codex 연동, 타 직원 확장 가능) */
  scheduledUsageLimit: EmployeeUsageLimitStatus | null;
  /** 한도 소진 또는 퇴근 상태 여부 */
  isExhausted: boolean;
  /** 한도 임박 여부 (프로브 임박 플래그 또는 스케줄러 잔여 한도 15% 이하) */
  isApproachingLimit: boolean;
  /** 현재 업무 배정(호출) 가능 한도 상태인지 여부 */
  isQuotaAvailableForDispatch: boolean;
  /** 배정 불가 시 구체적 차단 사유 */
  quotaBlockReason: string | null;
}

export interface AgentAssignmentEligibility {
  agentId: AIServiceId;
  agentName: string;
  department: DepartmentId;
  rank: Exclude<Rank, '신입'>;
  jobTrack: JobTrack;
  isCentralLead: boolean;
  /** 부장 직급 명령 권한 보유 여부 (`resolveCommandAuthority`) */
  hasCommandAuthority: boolean;
  /** 일반 업무 배정 가능 여부 (연결됨 + 근무 중 + 한도 미소진) */
  canAssignGeneralWork: boolean;
  /** 코딩 업무 배정 가능 여부 (일반 조건 + 코딩팀 순차 작업 잠금 `canCodingAgentStartWork` 통과) */
  canAssignCodingWork: boolean;
  /** 직원의 기본 소속 부서 기준 즉시 업무 배정 가능 여부 */
  canAssign: boolean;
  /** 배정 불가 시 차단 사유 (미연결 / 퇴근·한도 소진 / 코딩팀 순차 대기 등) */
  blockReason: string | null;
  /** 해당 직원에 설정된 런타임 모델 ID (유료 연결 시) */
  selectedModelId: string | null;
}

export interface ControlCenterDataReferenceSnapshot {
  /** 현재 지정된 중앙 통제 담당자 ID (예: 'gpt') */
  centralLeadAgentId: AIServiceId | null;
  /** 명령 권한(부장 직급)을 보유한 직원 ID 목록 */
  commandAuthorityAgentIds: AIServiceId[];
  /** 직원별 한도 조회 정규화 맵 (`gpt`, `gemini`, `codex`, `antigravity`, `gemini_work`) */
  quotaByAgentId: Record<AIServiceId, AgentQuotaReferenceEntry>;
  /** 직원별 업무 배정 가능 여부 및 잠금·권한 상태 맵 */
  assignmentByAgentId: Record<AIServiceId, AgentAssignmentEligibility>;
  /** 코딩팀 순차 작업 잠금 상태 */
  codingTeamLock: CodingTeamLockState;
  /** 현재 진행 중(열려 있는) 업무 지시 목록 */
  activeTasks: TaskRecord[];
  /** 관리자 서명/폐기 검토 대기 중인 완료 보고 업무 목록 */
  reviewPendingTasks: TaskRecord[];
  /** 업무 ID(`taskId`)별 세부 AI 배정 이력 맵 */
  assignmentsByTaskId: Record<string, TaskAssignment[]>;
  /** 승인 완료(`APPROVED`)되어 즉시 업무 지시로 전환 가능한 작업 계획서 목록 */
  approvedWorkPlans: WorkPlanRecord[];
  /** 사전 지정된 6종 보관소(D 원본 / G 백업) 경로 조회 헬퍼 (토큰 소모 없는 즉시 참조) */
  resolveVaultPath: (
    kind: StorageVaultKind,
    drive: StorageDriveKey
  ) => string | null;
  /** 프로젝트 ID별 연동된 계획서 ID 및 D/G 저장 경로 조회 헬퍼 */
  resolveProjectStorage: (
    projectId: string
  ) => ReturnType<typeof resolveProjectStorageEntry>;
}

export function resolveAgentJobTrack(agent: {
  id: AIServiceId;
  department: DepartmentId;
  jobTrack?: JobTrack;
}): JobTrack {
  if (agent.jobTrack) return agent.jobTrack;
  if (agent.id === 'gemini_work' || agent.department === 'shared_support') {
    return 'multi';
  }
  return agent.department === 'development' ? 'development' : 'general';
}

function resolveAgentQuotaReference(
  agent: AIAgentConfig,
  scheduledLimit?: EmployeeUsageLimitStatus
): AgentQuotaReferenceEntry {
  const rank = normalizeRank(agent.rank);
  const probeQuota = agent.probe?.quota ?? null;
  const scheduled = scheduledLimit ?? null;

  const shortTermRemaining = scheduled?.data?.shortTerm?.remainingPercent;
  const weeklyRemaining = scheduled?.data?.weekly?.remainingPercent;

  const isScheduledExhausted =
    (typeof shortTermRemaining === 'number' && shortTermRemaining <= 0) ||
    (typeof weeklyRemaining === 'number' && weeklyRemaining <= 0);

  const isScheduledApproaching =
    !isScheduledExhausted &&
    ((typeof shortTermRemaining === 'number' &&
      shortTermRemaining <= APPROACHING_LIMIT_PERCENT_THRESHOLD) ||
      (typeof weeklyRemaining === 'number' &&
        weeklyRemaining <= APPROACHING_LIMIT_PERCENT_THRESHOLD));

  const isExhausted =
    Boolean(probeQuota?.isExhausted) ||
    isScheduledExhausted ||
    agent.workStatus === '퇴근';

  const isApproachingLimit =
    !isExhausted &&
    (Boolean(probeQuota?.isApproachingLimit) ||
      isScheduledApproaching ||
      agent.workStatus === '한도 임박');

  let quotaBlockReason: string | null = null;
  if (agent.connectionStatus !== '연결됨') {
    quotaBlockReason =
      agent.probe?.reason ?? `${agent.name} 서비스가 현재 미연결 상태입니다.`;
  } else if (Boolean(probeQuota?.isExhausted) || isScheduledExhausted) {
    quotaBlockReason = `${agent.name}의 사용 한도가 소진되었습니다.`;
  } else if (agent.workStatus === '퇴근') {
    quotaBlockReason = `${agent.name}이(가) 현재 퇴근(근무 종료 또는 한도 소진) 상태입니다.`;
  }

  return {
    agentId: agent.id,
    agentName: agent.name,
    department: agent.department,
    rank,
    connectionStatus: agent.connectionStatus,
    workStatus: agent.workStatus,
    probeQuota,
    scheduledUsageLimit: scheduled,
    isExhausted,
    isApproachingLimit,
    isQuotaAvailableForDispatch:
      agent.connectionStatus === '연결됨' && !isExhausted,
    quotaBlockReason,
  };
}

/**
 * `SharedControlStore`와 `EmployeeUsageLimitsMap`으로부터
 * AI 직원별 한도 조회 및 업무 배정 가능 상태를 단일 스냅샷으로 계산합니다.
 */
export function buildControlCenterDataReference(
  store: SharedControlStore,
  usageLimits: EmployeeUsageLimitsMap = {},
  activeTaskId?: string
): ControlCenterDataReferenceSnapshot {
  const codingTeamLock =
    store.codingTeamLock ?? createDefaultCodingTeamLock();
  const workLogs = store.workLogs ?? [];

  const quotaByAgentId = {} as Record<AIServiceId, AgentQuotaReferenceEntry>;
  const assignmentByAgentId = {} as Record<
    AIServiceId,
    AgentAssignmentEligibility
  >;
  const commandAuthorityAgentIds: AIServiceId[] = [];
  let centralLeadAgentId: AIServiceId | null = null;

  for (const agent of store.agents) {
    const rank = normalizeRank(agent.rank);
    const jobTrack = resolveAgentJobTrack({
      id: agent.id,
      department: agent.department,
      jobTrack: agent.jobTrack,
    });
    const hasCommandAuthority = resolveCommandAuthority({
      rank,
      hasCommandAuthority: agent.hasCommandAuthority,
    });

    if (agent.isCentralLead) {
      centralLeadAgentId = agent.id;
    }
    if (hasCommandAuthority) {
      commandAuthorityAgentIds.push(agent.id);
    }

    const quotaEntry = resolveAgentQuotaReference(
      agent,
      usageLimits[agent.id]
    );
    quotaByAgentId[agent.id] = quotaEntry;

    const canAssignGeneralWork = quotaEntry.isQuotaAvailableForDispatch;
    const codingLockCheck = canCodingAgentStartWork({
      agents: store.agents,
      codingTeamLock,
      agentId: agent.id,
      taskId: activeTaskId,
      workLogs,
    });

    const canAssignCodingWork =
      quotaEntry.isQuotaAvailableForDispatch && codingLockCheck.allowed;

    const isCodingPrimary = agent.department === 'development';
    const canAssign = isCodingPrimary
      ? canAssignCodingWork
      : canAssignGeneralWork;

    const blockReason = !quotaEntry.isQuotaAvailableForDispatch
      ? quotaEntry.quotaBlockReason
      : isCodingPrimary && !codingLockCheck.allowed
        ? codingLockCheck.reason ??
          '코딩팀 순차 작업 규칙에 따라 현재 작업을 대기합니다.'
        : null;

    assignmentByAgentId[agent.id] = {
      agentId: agent.id,
      agentName: agent.name,
      department: agent.department,
      rank,
      jobTrack,
      isCentralLead: agent.isCentralLead,
      hasCommandAuthority,
      canAssignGeneralWork,
      canAssignCodingWork,
      canAssign,
      blockReason,
      selectedModelId:
        resolveAgentSelectedModel(agent, store.selectedModelsByAgent) ?? null,
    };
  }

  const signedTaskIdSet = new Set(
    (store.savedDeliverables ?? []).map((d) => d.taskId)
  );
  const activeTasks: TaskRecord[] = [];
  const reviewPendingTasks: TaskRecord[] = [];

  for (const task of store.tasks) {
    if (isOpenWorkOrderStatus(task.status)) {
      activeTasks.push(task);
    }
    if (
      !task.signedAt &&
      !signedTaskIdSet.has(task.id) &&
      (task.status === 'NEEDS_USER_CONFIRMATION' ||
        task.status === 'COMPLETED' ||
        task.status === 'PARTIAL')
    ) {
      reviewPendingTasks.push(task);
    }
  }

  const assignmentsByTaskId: Record<string, TaskAssignment[]> = {};
  for (const assign of store.assignments) {
    if (!assignmentsByTaskId[assign.taskId]) {
      assignmentsByTaskId[assign.taskId] = [];
    }
    assignmentsByTaskId[assign.taskId].push(assign);
  }

  const approvedWorkPlans = (store.workPlans ?? []).filter(
    (plan) => plan.status === 'APPROVED'
  );

  return {
    centralLeadAgentId,
    commandAuthorityAgentIds,
    quotaByAgentId,
    assignmentByAgentId,
    codingTeamLock,
    activeTasks,
    reviewPendingTasks,
    assignmentsByTaskId,
    approvedWorkPlans,
    resolveVaultPath: (kind, drive) =>
      resolveStorageVaultPath(store.storageVaults, kind, drive),
    resolveProjectStorage: (projectId) =>
      resolveProjectStorageEntry(store.referenceLibrary, projectId),
  };
}

