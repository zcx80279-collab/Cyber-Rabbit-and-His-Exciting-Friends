export type AIServiceId = 'gpt' | 'gemini' | 'antigravity' | 'gemini_work' | 'tosuni' | 'claude';

/**
 * 화면에 표시하지 않는 내부 데이터 전용 모듈 번호 체계:
 * 00: 우체통(mailbox), 01: 토순이(tosuni), 02: 안티그라비티(antigravity),
 * 03: 클로드(claude), 04: 제미나이 일반(gemini), 05: 제미나이 워크(gemini_work), 06: 지피티(gpt)
 */
export type PipelineNodeCode = '00' | '01' | '02' | '03' | '04' | '05' | '06';

export type PipelineParticipantId = 'mailbox' | AIServiceId;

export type DepartmentId = 'general_chat' | 'development' | 'shared_support';

export type JobTrack = 'general' | 'development' | 'multi';

/**
 * Organization rank hierarchy:
 * 관리자 (human user, highest priority) > 부장 > 팀장 > 일반사원 > 신입사원
 * Note: '신입' is retained strictly for backwards compatibility with previously stored JSON.
 */
export type Rank = '부장' | '팀장' | '일반사원' | '신입사원' | '신입';

export type ConnectionStatus = '연결됨' | '미연결' | '오류';

export type WorkStatus =
  | '미연결'
  | '근무 중'
  | '업무 진행 중'
  | '한도 임박'
  | '퇴근'
  | '오류';

export type RuntimeKind = 'web-preview' | 'electron-desktop';

export interface RuntimeInfo {
  runtimeKind: RuntimeKind;
  platform: string;
  desktopBridgeAvailable: boolean;
  serverApiAvailable: boolean;
  appVersion: string;
}

export interface OfficialMethodSpec {
  method: string;
  type: 'SDK' | 'REST_API' | 'CLI' | 'MCP';
  authMode: string;
  supportedInCurrentRuntime: boolean;
  availableNow: boolean;
  note: string;
}

export interface QuotaInfo {
  remainingQuotaLabel: string;
  resetTimeLabel: string;
  isExhausted: boolean;
  isApproachingLimit: boolean;
  source: 'not_exposed' | 'http_headers' | 'error_429' | 'cli_status';
  sessionCallCount: number;
  lastUpdatedAt: string | null;
  /** Optional official usage/quota page URL populated ONLY when verified by integration layer. */
  officialQuotaPageUrl?: string | null;
}

export type ChatMode = 'chat' | 'meeting' | 'work_order';

export type AccountBillingTier = 'paid' | 'free' | 'unknown';

export interface AIModelOption {
  id: string;
  label: string;
}

export type ModelCatalogSource = 'live' | 'configured' | 'unavailable';

export interface AgentModelCatalog {
  source: ModelCatalogSource;
  models: AIModelOption[];
  defaultModelId: string | null;
  supportsRuntimeSelection: boolean;
  note?: string;
}

export interface ConnectorProbeResult {
  serviceId: AIServiceId;
  connectionStatus: ConnectionStatus;
  activeChannel: string | null;
  officialMethods: OfficialMethodSpec[];
  subscriptionSupportNote: string;
  requiresPaidApproval: boolean;
  reason: string;
  quota: QuotaInfo;
  probedAt: string;
  accountTier?: AccountBillingTier;
  accountTierLabel?: string;
  modelCatalog?: AgentModelCatalog;
}

export interface AgentWorkPermissions {
  webSearch: boolean;
  imageGeneration: boolean;
  coding: boolean;
  programExecution: boolean;
  fileRead: boolean;
  fileWrite: boolean;
  agentCollaboration: boolean;
  noSmallTalk: boolean;
}

export interface AgentExternalAccessPermissions {
  github: boolean;
  googleDrive: boolean;
  driveC: boolean;
  driveD: boolean;
}

export interface AgentDetailedSettings {
  workPermissions: AgentWorkPermissions;
  externalAccess: AgentExternalAccessPermissions;
  updatedAt: string;
}

export interface AgentPersonalGuideline {
  assignedWork: string;
  personalRole: string;
  workRules: string;
  content?: string;
  updatedAt: string;
}

export interface UnifiedGuidelinesDoc {
  content: string;
  version: number;
  updatedAt: string;
  updatedBy: '관리자';
}

export type TeamPromptId = 'general' | 'coding' | 'unified';

export interface TeamPromptDoc {
  content: string;
  version: number;
  updatedAt: string;
  updatedBy: '관리자';
}

export type TeamPromptsMap = Record<TeamPromptId, TeamPromptDoc>;

export type WorkPlanStatus =
  | 'DRAFT'
  | 'SAVED'
  | 'ON_HOLD'
  | 'PENDING_APPROVAL'
  | 'APPROVED'
  | 'DISCARDED';

export interface WorkPlanRecord {
  id: string;
  title: string;
  content: string;
  status: WorkPlanStatus;
  assigneeIds?: AIServiceId[];
  createdAt: string;
  updatedAt: string;
  approvedAt?: string | null;
  discardedAt?: string | null;
  lastRevisionRequest?: string | null;
  lastRevisionError?: string | null;
  lastRevisedAt?: string | null;
  revisionCount?: number;
}

export interface WorkPlanRevisionResult {
  ok: boolean;
  plan: WorkPlanRecord | null;
  error?: string;
  errorCode?: string;
}

export type ReferenceDocumentFormat = 'md' | 'txt';

export interface ReferenceDocument {
  id: string;
  title: string;
  format: ReferenceDocumentFormat;
  content: string;
  fileName?: string;
  filePath?: string;
  sourceTaskId?: string;
  storageKind?: 'inline' | 'filesystem';
  createdAt: string;
  updatedAt: string;
}

export type StorageDriveKey = 'driveD' | 'driveG';

export type StorageVaultKind =
  | 'backup'
  | 'project_hub'
  | 'central_db'
  | 'plan_room'
  | 'work_reports'
  | 'handoff'
  | 'progress_reports'
  | 'review';

export interface StorageVaultEntry {
  kind: StorageVaultKind;
  driveD: string | null;
  driveG: string | null;
  updatedAt: string | null;
}

export type StorageVaultRegistry = Record<StorageVaultKind, StorageVaultEntry>;

export interface ProjectStoragePaths {
  driveD: string | null;
  driveG: string | null;
}

export interface ProjectAdditionalRecordSlot {
  id: string;
  category: 'work_log' | 'memo' | 'other';
  title: string;
  createdAt: string;
}

export interface ProjectAdditionalRecordsSection {
  workLogIds: string[];
  extraItems: ProjectAdditionalRecordSlot[];
}

export interface ReferenceProject {
  id: string;
  name: string;
  summary: string;
  folderName?: string;
  documents: ReferenceDocument[];
  /** Linked WorkPlanRecord IDs from store.workPlans (single source of truth) */
  linkedWorkPlanIds?: string[];
  /** Independent D-drive (primary) and G-drive (backup) paths per project */
  storagePaths?: ProjectStoragePaths;
  /** Reserved extension container for future work logs and project records */
  additionalRecords?: ProjectAdditionalRecordsSection;
  createdAt: string;
  updatedAt: string;
}

export interface ControlCenterLayoutPreferences {
  leftWidth: number;
  rightWidth: number;
  leftCollapsed: boolean;
  rightCollapsed: boolean;
}

export interface GeneralTeamPolicy {
  allowConcurrentCollaboration: boolean;
  crossCheckEnabled: boolean;
}

export interface CodingTeamLockState {
  activeAgentId: AIServiceId | null;
  activeTaskId: string | null;
  lockedAt: string | null;
  waitingAgentIds: AIServiceId[];
  lastCompletedWorkLogId: string | null;
  lastHandedOffBy: AIServiceId | null;
}

export interface AIAgentConfig {
  id: AIServiceId;
  /** 화면에 표시하지 않는 데이터 전용 AI 모듈 번호 ('01'~'06') */
  moduleCode?: PipelineNodeCode;
  name: string;
  department: DepartmentId;
  /** Optional explicit job track (general / development / multi). */
  jobTrack?: JobTrack;
  rank: Rank;
  /** Command authority is strictly separated from rank and collaboration permissions. */
  hasCommandAuthority?: boolean;
  /** Human-readable label of who may assign tasks to this agent. */
  assignableBy?: string;
  isCentralLead: boolean;
  workStatus: WorkStatus;
  /** '퇴근'이 된 이유. 관리자가 직접 퇴근시킨 경우만 자동으로 복귀하지 않는다. */
  offDutyReason?: 'manual' | 'quota';
  connectionStatus: ConnectionStatus;
  responsibilities: string[];
  probe: ConnectorProbeResult | null;
}

export interface DepartmentDefinition {
  id: DepartmentId;
  name: string;
  responsibilities: string[];
}

export type CommandTargetMode =
  | 'central_lead_auto'
  | 'broadcast_all'
  | 'department_general'
  | 'department_dev'
  | 'individual';

export type CommonMessageType =
  | 'USER_COMMAND'
  | 'DELEGATION_PLAN'
  | 'AI_RESPONSE'
  | 'INTER_AI_HANDOFF'
  | 'REVIEW'
  | 'BLOCKED'
  | 'ERROR'
  | 'SYSTEM';

export interface CommonAIMessage {
  id: string;
  taskId: string;
  fromId: 'USER' | 'CENTRAL_ENGINE' | AIServiceId;
  toId: 'ALL' | 'GENERAL_CHAT' | 'DEVELOPMENT' | 'CENTRAL_ENGINE' | AIServiceId;
  fromRank?: Rank;
  department?: DepartmentId;
  messageType: CommonMessageType;
  chatMode?: ChatMode;
  modelUsed?: string;
  content: string;
  structuredPayload?: Record<string, unknown>;
  /** 단독 직원 대화 또는 초대 세션의 주 대화 소유자 ID (직원 초대/제외 시에도 기존 대화 기록 보존용) */
  conversationOwnerId?: AIServiceId;
  /** 해당 발화 시점의 대화 참여 직원 목록 */
  participantIds?: AIServiceId[];
  /** `@직원명`으로 명시 호출된 대상 직원 목록 */
  mentionedAgentIds?: AIServiceId[];
  /** 채팅 첨부 자료 (화면 캡처, 사진, 문서/코드 파일) */
  attachments?: ChatAttachment[];
  hopCount: number;
  timestamp: string;
}

export type TaskStatus =
  | 'QUEUED'
  | 'ANALYZING'
  | 'DELEGATED'
  | 'IN_PROGRESS'
  | 'PAUSED'
  | 'WORK_CONFIRMATION_REQUESTED'
  | 'NEEDS_USER_CONFIRMATION'
  | 'HANDOFF_WAITING'
  | 'COMPLETED'
  | 'PARTIAL'
  | 'BLOCKED'
  | 'STOPPED'
  | 'ERROR';

export type TaskStepStatus = 'PENDING' | 'IN_PROGRESS' | 'COMPLETED' | 'PAUSED';

export interface TaskStepItem {
  stepNumber: number;
  title: string;
  description: string;
  completionCriteria: string;
  status: TaskStepStatus;
  assignedAgentId?: AIServiceId;
  reportId?: string;
  backupPath?: string;
  backedUpAt?: string;
  completedAt?: string;
}

export interface ChatAttachment {
  id: string;
  kind: 'image' | 'file' | 'screenshot';
  name: string;
  mimeType: string;
  sizeBytes: number;
  /** Base64 data URL for images/screenshots */
  dataUrl?: string;
  /** UTF-8 text content for code/docs/reports so AI can inspect actual content */
  textContent?: string;
  createdAt: string;
}

export type NotificationEventType =
  | 'PLAN_APPROVAL_REQUEST'
  | 'TASK_HANDOFF'
  | 'TASK_ALL_COMPLETED'
  | 'ADHOC_APPROVAL_REQUEST'
  | 'ANOMALY_OR_ERROR'
  | 'TASK_PAUSED'
  | 'SYSTEM_SHUTDOWN';

export interface NotificationSettings {
  windows: {
    enabled: boolean;
    soundEnabled: boolean;
    autoHideMs: number;
  };
  telegram: {
    enabled: boolean;
    botToken?: string;
    chatId?: string;
    connected: boolean;
    lastTestedAt?: string | null;
  };
  gotify: {
    enabled: boolean;
    serverUrl?: string;
    appToken?: string;
    connected: boolean;
    lastTestedAt?: string | null;
  };
  events: Record<NotificationEventType, boolean>;
  dedupeWindowMs: number;
  updatedAt: string;
}

export interface NotificationDeliveryLog {
  id: string;
  eventType: NotificationEventType;
  channel: 'windows' | 'telegram' | 'gotify';
  title: string;
  ok: boolean;
  errorMessage?: string;
  deduped?: boolean;
  sentAt: string;
}

export interface TaskFollowUpNote {
  id: string;
  content: string;
  createdAt: string;
}

export interface WorkLogEntry {
  id: string;
  taskId: string;
  taskTitle: string;
  agentIds: AIServiceId[];
  workedAt: string;
  /** Section 7 required field: 지시받은 내용 */
  receivedInstruction?: string;
  workSummary: string;
  modifiedFiles: string[];
  /** Section 7 required field: 테스트 및 빌드 결과 */
  testVerificationResult: string;
  unresolvedErrors: string;
  handoffNoteForNextAgent: string;
  /** Section 7 required field: 최종 저장 위치 */
  artifactPath: string;
  /** Section 7 required field: 소스 버전 */
  sourceVersion?: string;
  /** 단계별 보고서 번호 */
  stepNumber?: number;
  /** Git 커밋 해시 (해당하는 경우) */
  gitCommitHash?: string;
  /** 백업 저장 경로 */
  backupPath?: string;
  /** 보류 시 작성된 중간 작업보고서 여부 */
  isInterimReport?: boolean;
}

export type HandoffStage =
  | 'reported'
  | 'ordered'
  | 'logged'
  | 'transferred'
  | 'acknowledged';

export interface HandoffRecord {
  id: string;
  taskId: string;
  fromAgentId: AIServiceId | 'USER';
  toAgentId?: AIServiceId;
  /** Command authority who ordered the handoff (관리자 or 부장). */
  orderedBy?: AIServiceId | 'USER';
  /** Completion or inability reason (기능 부족 / 권한 부족 / 한도 소진 등). */
  reason?: string;
  /** Linked work log ID authored by the outgoing agent before handoff. */
  workLogId?: string;
  /** Whether the incoming agent has acknowledged the handoff package. */
  acknowledgedByNextAgent?: boolean;
  stage?: HandoffStage;
  summary: string;
  nextAction: string;
  artifactPath?: string;
  createdAt: string;
}

export interface TaskAssignment {
  id: string;
  taskId: string;
  assignedBy: AIServiceId | 'USER';
  targetAiId: AIServiceId;
  targetDepartment: DepartmentId;
  instruction: string;
  status:
    | 'PENDING'
    | 'EXECUTING'
    | 'COMPLETED'
    | 'BLOCKED_DISCONNECTED'
    | 'BLOCKED_OFF_DUTY'
    | 'STOPPED'
    | 'ERROR';
  reason?: string;
  resultSummary?: string;
  updatedAt: string;
}

export interface CommandRecord {
  id: string;
  taskId: string;
  rawCommand: string;
  targetMode: CommandTargetMode;
  targetAiId?: AIServiceId;
  chatMode?: ChatMode;
  maxHops: number;
  approvedPaidExecution: boolean;
  createdAt: string;
}

export type TaskWorkerItemStatus = 'WAITING' | 'WORKING' | 'DONE' | 'FAILED';

export interface TaskWorkerItem {
  agentId: AIServiceId;
  instruction: string;
  model?: string;
  status: TaskWorkerItemStatus;
  output?: string;
  updatedAt?: string;
}

export interface TaskIndependentReviewRecord {
  id: string;
  taskId: string;
  originalAssigneeId: AIServiceId;
  reviewerId: AIServiceId;
  reviewerSelectionReason: string;
  reviewerChangedFromDefault: boolean;
  status: 'IN_PROGRESS' | 'PASSED' | 'NEEDS_REVISION' | 'FAILED';
  reportText: string;
  needsFollowUp: boolean;
  userDecision?: 'PROCEED_FOLLOWUP' | 'MODIFY_REVISION' | 'CLOSE_WITHOUT_FOLLOWUP';
  userDecisionNote?: string;
  userDecidedAt?: string;
  createdAt: string;
  completedAt?: string;
}

export type TaskPriority = 'urgent' | 'normal' | 'low';

export type TaskProject = 'os' | 'diary' | 'lovey' | 'etc';

export interface TaskRecord {
  /** 업무 지시서에서 고른 작업 대상 */
  project?: TaskProject;
  id: string;
  /** 대기열 실행 순서. 없으면 보통. */
  priority?: TaskPriority;
  /** 업무 확인 요청에서 '추가 권한 허락 승인'을 체크한 업무 */
  permissionGranted?: boolean;
  title?: string;
  commandText: string;
  targetMode: CommandTargetMode;
  targetAiId?: AIServiceId;
  assignedAgentIds?: AIServiceId[];
  /** 작업자별 개별 지시 및 순차 실행 상태 */
  workerItems?: TaskWorkerItem[];
  chatMode?: ChatMode;
  dedupeKey?: string;
  centralLeadAtCreation: AIServiceId;
  status: TaskStatus;
  finalSummary: string;
  latestOutput?: string;
  finalReport?: string;
  followUpNotes?: TaskFollowUpNote[];
  artifactReferences?: string[];
  totalAiCalls: number;
  maxHops: number;
  createdAt: string;
  updatedAt: string;
  completedAt?: string;
  signedBy?: '관리자';
  signedAt?: string;
  projectId?: string;
  /** 번호별 작업 목록 (단계별 진행 및 보고/백업 추적) */
  steps?: TaskStepItem[];
  /** 업무 보류 및 잠금 상태 (보류 시 자동 작업/인계/재시도/수정 금지) */
  isPaused?: boolean;
  isLocked?: boolean;
  pausedAt?: string;
  pauseReason?: string;
  lastBackupPath?: string;
  lastBackupAt?: string;
  /** 업무에 연결된 첨부파일 목록 (실제 텍스트/이미지 데이터 포함) */
  attachments?: ChatAttachment[];
  /** 업무 확인 요청 상태 상세 (추가 설명, 첨부파일, 수정 지시, 권한 허락, 사용자 판단 등) */
  confirmationRequest?: {
    kind: 'clarification' | 'attachment' | 'revision' | 'permission' | 'decision';
    reason: string;
    requestedBy?: AIServiceId;
    requestedAt: string;
    resolvedAt?: string;
    userResponse?: string;
    permissionGranted?: boolean;
  };
  /** 업무 재시작 횟수 및 최근 재시작 시각 */
  restartCount?: number;
  lastRestartedAt?: string;
  /** 최근 오류 코드 및 메시지 */
  lastErrorCode?: string;
  lastErrorMessage?: string;
  /** 완료 보고서 독립 검수 이력 */
  independentReviews?: TaskIndependentReviewRecord[];
  /** 접수 시점의 모듈형 파이프라인 스냅샷 */
  pipelineExecution?: TaskPipelineExecution;
  /** 기본 파이프라인 4단계 실시간 상태 (AI 명령 수신·실행 → 토순이 검수 → 커밋·빌드 명령 → 빌드 확인) */
  pipelineTracker?: TaskPipelineTracker;
  /** AI끼리 서로 도운 기록. 업무 담당자(assignedAgentIds)는 바뀌지 않습니다. */
  collaborations?: AiCollaborationRecord[];
}

export type PipelineTrackerStepState =
  | 'pending'
  | 'running'
  | 'done'
  | 'hold'
  | 'failed'
  | 'skipped';

export interface PipelineTrackerStep {
  state: PipelineTrackerStepState;
  label: string;
  updatedAt: string;
}

export interface TaskPipelineTracker {
  aiWork: PipelineTrackerStep;
  tosuniReview: PipelineTrackerStep;
  buildCommand: PipelineTrackerStep;
  buildVerify: PipelineTrackerStep;
}

/** 협업(도움 요청) 진행 상태 */
export type AiCollaborationStatus =
  | 'REQUESTED'
  | 'IN_PROGRESS'
  | 'RESULT_RETURNED'
  | 'REVIEWING'
  | 'RESUMING'
  | 'RESUMED'
  | 'FAILED'
  | 'NEEDS_APPROVAL';

export type AiCollaborationRequestType =
  | 'code_review'
  | 'image_generation'
  | 'research'
  | 'tech_advice'
  | 'general_support';

export interface AiCollaborationRecord {
  id: string;
  taskId: string;
  /** 한 업무 안에서 몇 번째 도움 요청인지 (1부터) */
  round: number;
  requesterId: AIServiceId;
  responderId: AIServiceId;
  requestType: AiCollaborationRequestType;
  /** 화면에 보이는 한 줄 요약 */
  requestSummary: string;
  /** 도와주는 AI에게 실제로 전달한 요청 */
  instruction: string;
  status: AiCollaborationStatus;
  resultReturned: boolean;
  resultSummary?: string;
  /** 도와준 결과물을 한 번 더 확인한 검수 담당(토순이, 안 되면 GPT) */
  reviewerId?: AIServiceId;
  reviewVerdict?: 'pass' | 'revise' | 'failed';
  reviewSummary?: string;
  errorMessage?: string;
  resumedOriginalTask: boolean;
  /** 중단 시점까지 담당 AI가 낸 내용 */
  checkpointSummary?: string;
  createdAt: string;
  completedAt?: string;
  resumedAt?: string;
}

export type PipelineTrackId = 'general' | 'coding';

export type PipelineStageMode = 'relay_step' | 'fallback_chain' | 'parallel_group';

export interface PipelineAgentBlock {
  id: string;
  agentId: AIServiceId;
  /** 화면에 표시하지 않는 데이터 전용 AI 모듈 번호 ('01'~'06') */
  nodeCode?: PipelineNodeCode;
  /** 파이프라인 내 움직이는 순서 번호 (1, 2, 3...) */
  orderNumber?: number;
  rolePrompt?: string;
  model?: string;
}

export interface PipelineStageConfig {
  id: string;
  label: string;
  mode: PipelineStageMode;
  blocks: PipelineAgentBlock[];
}

export interface TeamPipelineConfig {
  trackId: PipelineTrackId;
  name: string;
  enabled: boolean;
  /** 파이프라인 시작 노드 코드 (항상 '00' 우체통) */
  entryNodeCode?: '00';
  stages: PipelineStageConfig[];
  /** 하위 호환용 파생 플래그 (stages 내 토순이 '01' 모듈 포함 여부와 자동 동기화) */
  tosuniGateEnabled: boolean;
  updatedAt: string;
}

export type PipelineConfigMap = Record<PipelineTrackId, TeamPipelineConfig>;

export interface TaskPipelineExecution {
  trackId: PipelineTrackId;
  entryNodeCode?: '00';
  stages: PipelineStageConfig[];
  tosuniGateEnabled: boolean;
}

export interface CodingWorkspacePolicy {
  /** 사용자 지정 작업 폴더 (비어 있으면 외장하드 J:의 프로젝트 모음실, J:가 없으면 통합 자료실의 프로젝트 모음실(D:\OS 중앙통제실\프로젝트 모음실), 없으면 OS 임시 경로 사용) */
  customWorkspaceDir?: string | null;
  updatedAt: string;
}

export interface SavedDeliverable {
  id: string;
  taskId: string;
  title: string;
  content: string;
  finalReport?: string;
  kind: 'final_report' | 'deliverable';
  agentIds: AIServiceId[];
  workLogs?: WorkLogEntry[];
  handoffRecords?: HandoffRecord[];
  artifactReferences?: string[];
  savedAt: string;
  updatedAt?: string;
  signedBy?: '관리자';
  signedAt?: string;
  projectId?: string;
  exportedFilePath?: string;
  exportedFormat?: ReferenceDocumentFormat;
}

export interface ErrorRecord {
  id: string;
  taskId?: string;
  serviceId?: AIServiceId;
  code: string;
  message: string;
  timestamp: string;
}

export interface SharedControlStore {
  version: string;
  agents: AIAgentConfig[];
  commands: CommandRecord[];
  tasks: TaskRecord[];
  assignments: TaskAssignment[];
  messages: CommonAIMessage[];
  errors: ErrorRecord[];
  savedDeliverables?: SavedDeliverable[];
  workLogs?: WorkLogEntry[];
  handoffRecords?: HandoffRecord[];
  selectedModelsByAgent?: Partial<Record<AIServiceId, string>>;
  /** Independent Control Center settings & governance structures */
  layoutPreferences?: ControlCenterLayoutPreferences;
  unifiedGuidelines?: UnifiedGuidelinesDoc;
  teamPrompts?: Partial<Record<TeamPromptId, TeamPromptDoc>>;
  workPlans?: WorkPlanRecord[];
  storageVaults?: Partial<Record<StorageVaultKind, Partial<StorageVaultEntry>>>;
  referenceLibrary?: ReferenceProject[];
  referenceStorageDir?: string | null;
  referenceReportFormat?: ReferenceDocumentFormat;
  defaultReportProjectId?: string | null;
  agentSettingsById?: Partial<Record<AIServiceId, AgentDetailedSettings>>;
  personalGuidelinesById?: Partial<Record<AIServiceId, AgentPersonalGuideline>>;
  generalTeamPolicy?: GeneralTeamPolicy;
  codingTeamLock?: CodingTeamLockState;
  pipelineConfigs?: PipelineConfigMap;
  codingWorkspacePolicy?: CodingWorkspacePolicy;
  lastChatCleanupAt?: string;
  lastSavedAt: string;
}

export interface ExecuteConnectorRequest {
  serviceId: AIServiceId;
  prompt: string;
  systemInstruction?: string;
  model?: string;
  userApprovedExecution: boolean;
  /** 관리자가 [허락]하거나 '추가 권한 허락 승인'을 체크한 업무에만 설정합니다. */
  permissionGranted?: boolean;
  /** 코딩 업무 지시: 허락 전에도 파일 수정·검증만 엽니다. 서버 안에서만 설정합니다. */
  editAllowed?: boolean;
  /** 명령창의 작업 지시 원문. 서버가 코딩 업무인지 판단해 editAllowed를 정합니다. */
  codingOrderText?: string;
  /** 다른 AI의 협업/지원 요청으로 실행될 때만 true (제미나이의 토순이 공유 키 이미지 생성 허용 조건) */
  isCollaborationRequest?: boolean;
  /** 연관 업무 ID (협업 결과물 및 생성 이미지 추적용) */
  taskId?: string;
  contextMessages?: Array<{
    from: string;
    content: string;
  }>;
  /** 실제 AI 인식을 위한 첨부 자료 목록 */
  attachments?: ChatAttachment[];
}

export interface ExecuteConnectorResponse {
  ok: boolean;
  serviceId: AIServiceId;
  channelUsed: string | null;
  modelUsed?: string | null;
  text: string;
  quotaUpdate?: Partial<QuotaInfo>;
  errorCode?:
    | 'NOT_CONNECTED'
    | 'APPROVAL_REQUIRED'
    | 'PERMISSION_DENIED'
    | 'QUOTA_EXHAUSTED'
    | 'RATE_LIMITED'
    | 'AUTH_ERROR'
    | 'CLI_NOT_AVAILABLE'
    | 'ABORTED'
    | 'EXECUTION_FAILED';
  errorMessage?: string;
  executedAt: string;
}
