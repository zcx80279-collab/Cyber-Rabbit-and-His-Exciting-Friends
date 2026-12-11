/**
 * ============================================================================
 * [ControlCenterWindow 데이터 참조 모듈]
 * AI 직원 한도 조회(Quota / Usage Limits), 업무 배정 자격(Assignment Eligibility),
 * 진행·검토 업무, 보관소·계획서 경로를 정규화하여 제공하는 모듈입니다.
 * ============================================================================
 */

import {
  isOpenWorkOrderStatus,
  resolveAgentSelectedModel,
} from './chatModePolicy.ts';
import {
  canCodingAgentStartWork,
  createDefaultCodingTeamLock,
  normalizeRank,
  resolveCommandAuthority,
  resolveProjectStorageEntry,
  resolveStorageVaultPath,
} from './governancePolicy.ts';
import type {
  AIAgentConfig,
  AIServiceId,
  CodingTeamLockState,
  ConnectionStatus,
  DepartmentId,
  JobTrack,
  QuotaInfo,
  Rank,
  SharedControlStore,
  StorageDriveKey,
  StorageVaultKind,
  TaskAssignment,
  TaskRecord,
  WorkLogEntry,
  WorkPlanRecord,
  WorkStatus,
} from '../types/controlCenter.ts';
import type {
  EmployeeUsageLimitStatus,
  EmployeeUsageLimitsMap,
} from '../types/usageLimits.ts';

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
  /** 5분 주기 백그라운드 스케줄러 + 30초 UI 폴링 기반 한도 정보 (현재 claude 연동, 타 직원 확장 가능) */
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

export interface TaskDataReferenceSummary {
  /** 현재 진행 중(열려 있는) 업무 지시 목록 */
  activeTasks: TaskRecord[];
  /** 관리자 서명/폐기 검토 대기 중인 완료 보고 업무 목록 */
  reviewPendingTasks: TaskRecord[];
  /** 업무 ID(`taskId`)별 세부 AI 배정 이력 맵 */
  assignmentsByTaskId: Record<string, TaskAssignment[]>;
}

export interface StorageAndPlanReference {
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

export interface ControlCenterDataReferenceSnapshot
  extends TaskDataReferenceSummary,
    StorageAndPlanReference {
  /** 현재 지정된 중앙 통제 담당자 ID (예: 'gpt') */
  centralLeadAgentId: AIServiceId | null;
  /** 명령 권한(부장 직급)을 보유한 직원 ID 목록 */
  commandAuthorityAgentIds: AIServiceId[];
  /** 직원별 한도 조회 정규화 맵 (`gpt`, `gemini`, `claude`, `antigravity`, `gemini_work`) */
  quotaByAgentId: Record<AIServiceId, AgentQuotaReferenceEntry>;
  /** 직원별 업무 배정 가능 여부 및 잠금·권한 상태 맵 */
  assignmentByAgentId: Record<AIServiceId, AgentAssignmentEligibility>;
  /** 코딩팀 순차 작업 잠금 상태 */
  codingTeamLock: CodingTeamLockState;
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

/**
 * ============================================================================
 * [후속 담당자 연동 가이드 — 미구현 항목 1: 실시간 및 백그라운드 한도 조회 확장]
 * ============================================================================
 * 대상 직원: `gpt`, `gemini`, `antigravity`, `gemini_work` (`claude`는 연동 완료)
 *
 * 연동 절차:
 * 1. 백엔드 한도 서비스 추가 (`server/controlCenter/`):
 *    - `claudeUsageService.ts`와 동일한 `EmployeeUsageLimitStatus` 규격
 *      (`src/modules/controlCenter/types/usageLimits.ts`)으로 각 직원의 조회·스케줄러 함수를 구현합니다.
 * 2. Express API 라우트 연결 (`server/controlCenter/router.ts`):
 *    - `GET /api/control-center/usage-limits`의 `employees` 객체에 직원 키(`gpt`, `gemini` 등)를 추가합니다.
 *    - `POST /api/control-center/usage-limits/:employeeId/start` 및 `/stop`의 `switch (employeeId)`에
 *      해당 직원의 5분 주기 스케줄러 제어 함수를 연결합니다.
 * 3. 실시간 커넥터 프로브 연동 (`server/controlCenter/adapters/*Adapter.ts`):
 *    - `probe*Connector()` 및 `execute*Connector()` 반환값의 `quota` / `quotaUpdate`
 *      (`remainingQuotaLabel`, `resetTimeLabel`, `isExhausted`, `isApproachingLimit`, `source`)를 채웁니다.
 * 4. 프런트엔드 자동 반영:
 *    - `useEmployeeUsageLimits()`가 30초 주기로 폴링하고, 본 함수 `resolveAgentQuotaReference()`가
 *      `probeQuota`와 `scheduledUsageLimit`를 병합하여 `isQuotaAvailableForDispatch`를 자동 계산합니다.
 * ============================================================================
 */
export function resolveAgentQuotaReference(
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

export function buildQuotaReferenceMap(
  agents: ReadonlyArray<AIAgentConfig>,
  usageLimits: EmployeeUsageLimitsMap = {}
): Record<AIServiceId, AgentQuotaReferenceEntry> {
  const quotaByAgentId = {} as Record<AIServiceId, AgentQuotaReferenceEntry>;
  for (const agent of agents) {
    quotaByAgentId[agent.id] = resolveAgentQuotaReference(
      agent,
      usageLimits[agent.id]
    );
  }
  return quotaByAgentId;
}

/**
 * ============================================================================
 * [후속 담당자 연동 가이드 — 미구현 항목 2: 통합팀 멀티(`gemini_work`) 및 세부 권한 게이트]
 * ============================================================================
 * 1. `gemini_work` 실제 실행 어댑터 연결 (`server/controlCenter/adapters/geminiWorkAdapter.ts`):
 *    - 현재 `probeGeminiWorkConnector()`가 `미연결` 상태를 반환합니다.
 *    - OAuth / CLI 인증 연동 후 `connectionStatus: '연결됨'`을 반환하면 본 셀렉터가
 *      일반 업무(`canAssignGeneralWork`) 및 코딩 순차 잠금(`canAssignCodingWork`) 자격을 자동 판정합니다.
 * 2. 직원별 세부 작업 권한(`store.agentSettingsById[agentId].workPermissions`) 및
 *    외부 접근 권한(`externalAccess`) 런타임 강제:
 *    - 현재 UI 설정 저장 및 `noSmallTalk`(잡담 금지)만 엔진에 반영되어 있습니다.
 *    - 후속 연동 시 `CentralControlEngine.executeSingleAgent()`(`centralEngine.ts`)에서
 *      `webSearch`, `coding`, `fileRead`, `fileWrite`, `github`, `googleDrive`, `driveC`, `driveD`
 *      값을 읽어 외부 AI 커넥터의 도구 실행 권한을 제한하세요.
 * 3. 일반팀 교차 검증(`store.generalTeamPolicy.crossCheckEnabled`) 런타임 적용:
 *    - `CentralControlEngine.dispatchCommand()`에서 일반팀 업무 완료 후 타 일반팀 직원의
 *      검토 단계를 추가할 때 `store.generalTeamPolicy`를 참조하세요.
 * ============================================================================
 */
export function buildAssignmentEligibilityMap(params: {
  agents: ReadonlyArray<AIAgentConfig>;
  quotaByAgentId: Record<AIServiceId, AgentQuotaReferenceEntry>;
  codingTeamLock: CodingTeamLockState;
  workLogs: ReadonlyArray<WorkLogEntry>;
  selectedModelsByAgent?: Partial<Record<AIServiceId, string>>;
  activeTaskId?: string;
}): {
  centralLeadAgentId: AIServiceId | null;
  commandAuthorityAgentIds: AIServiceId[];
  assignmentByAgentId: Record<AIServiceId, AgentAssignmentEligibility>;
} {
  const assignmentByAgentId = {} as Record<
    AIServiceId,
    AgentAssignmentEligibility
  >;
  const commandAuthorityAgentIds: AIServiceId[] = [];
  let centralLeadAgentId: AIServiceId | null = null;

  for (const agent of params.agents) {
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

    const quotaEntry =
      params.quotaByAgentId[agent.id] ?? resolveAgentQuotaReference(agent);
    const canAssignGeneralWork = quotaEntry.isQuotaAvailableForDispatch;
    const codingLockCheck = canCodingAgentStartWork({
      agents: params.agents,
      codingTeamLock: params.codingTeamLock,
      agentId: agent.id,
      taskId: params.activeTaskId,
      workLogs: params.workLogs,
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
        resolveAgentSelectedModel(agent, params.selectedModelsByAgent) ?? null,
    };
  }

  return {
    centralLeadAgentId,
    commandAuthorityAgentIds,
    assignmentByAgentId,
  };
}

export function buildTaskDataReference(
  store: Pick<SharedControlStore, 'tasks' | 'assignments' | 'savedDeliverables'>
): TaskDataReferenceSummary {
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

  return {
    activeTasks,
    reviewPendingTasks,
    assignmentsByTaskId,
  };
}

/**
 * ============================================================================
 * [후속 담당자 연동 가이드 — 미구현 항목 3: 승인된 작업 계획서 업무 배정 & D/G 보관소 라우팅]
 * ============================================================================
 * 1. 작업 계획서(`approvedWorkPlans`) -> 업무 지시 자동 전환:
 *    - 현재 작업 계획서 작성/수정/저장/승인/폐기 및 프로젝트 연동까지만 구현되어 있습니다.
 *    - 승인된 계획서(`status === 'APPROVED'`)를 버튼 또는 부장 위임으로 실행할 때는
 *      `CentralControlEngine.dispatchCommand({ commandText: plan.content, targetMode: 'central_lead_auto', chatMode: 'work_order', userApprovedExecution: true, maxHops: 4 })`를 호출하세요.
 * 2. D드라이브 원본 / G드라이브 백업 보관소(`resolveVaultPath`, `resolveProjectStorage`) 자동 저장·백업:
 *    - AI 직원이 저장 위치를 검색하느라 토큰을 낭비하지 않도록 사전 지정된 경로만 조회합니다.
 *    - `resolveVaultPath('work_reports', 'driveD')`, `resolveVaultPath('work_reports', 'driveG')` 또는
 *      `resolveProjectStorage(projectId).storagePaths` 값을 읽어 Electron IPC(`writeReferenceFile`)로
 *      보고서·인수인계·작업일지를 저장하고 G드라이브로 미러링하세요.
 * 3. 프롬프트(`unifiedGuidelines`, `teamPrompts`, `personalGuidelinesById`) 자동 조합·전달:
 *    - 현재 UI 입력/편집/저장까지만 구현되어 있습니다. `centralEngine.ts`의
 *      `buildReferenceAwareSystemInstruction()` 주석 가이드에 따라 시스템 프롬프트에 병합하세요.
 * ============================================================================
 */
export function buildStorageAndPlanReference(
  store: Pick<
    SharedControlStore,
    'workPlans' | 'storageVaults' | 'referenceLibrary'
  >
): StorageAndPlanReference {
  const approvedWorkPlans = (store.workPlans ?? []).filter(
    (plan) => plan.status === 'APPROVED'
  );

  return {
    approvedWorkPlans,
    resolveVaultPath: (kind, drive) =>
      resolveStorageVaultPath(store.storageVaults, kind, drive),
    resolveProjectStorage: (projectId) =>
      resolveProjectStorageEntry(store.referenceLibrary, projectId),
  };
}

/**
 * `SharedControlStore`와 `EmployeeUsageLimitsMap`으로부터
 * AI 직원 한도 조회 및 업무 배정 참조 스냅샷(`ControlCenterDataReferenceSnapshot`)을 생성합니다.
 *
 * `ControlCenterWindow`의 `onDataReferenceChange` 콜백 및 외부 연동 모듈이
 * 공통으로 사용하는 단일 정규화 엔트리입니다.
 */
export function buildControlCenterDataReference(
  store: SharedControlStore,
  usageLimits: EmployeeUsageLimitsMap = {},
  activeTaskId?: string
): ControlCenterDataReferenceSnapshot {
  const codingTeamLock =
    store.codingTeamLock ?? createDefaultCodingTeamLock();
  const workLogs = store.workLogs ?? [];

  const quotaByAgentId = buildQuotaReferenceMap(store.agents, usageLimits);
  const assignmentState = buildAssignmentEligibilityMap({
    agents: store.agents,
    quotaByAgentId,
    codingTeamLock,
    workLogs,
    selectedModelsByAgent: store.selectedModelsByAgent,
    activeTaskId,
  });
  const taskSummary = buildTaskDataReference(store);
  const storageAndPlan = buildStorageAndPlanReference(store);

  return {
    centralLeadAgentId: assignmentState.centralLeadAgentId,
    commandAuthorityAgentIds: assignmentState.commandAuthorityAgentIds,
    quotaByAgentId,
    assignmentByAgentId: assignmentState.assignmentByAgentId,
    codingTeamLock,
    ...taskSummary,
    ...storageAndPlan,
  };
}
